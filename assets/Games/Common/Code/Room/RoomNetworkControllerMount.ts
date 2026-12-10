import { assetManager, AudioClip, AudioSource, Button, Color, director, EditBox, isValid,
    instantiate, Label, Layout, Node, tween, UITransform, Vec3, view, Widget, type EventMouse, type EventTouch } from 'cc';
import { legacyLocalDataStore } from '../../../../Common/Code/Runtime/core/LegacyLocalDataStore';
import {
    RoomReconnectController, type RoomRecoveryEvent,
} from './RoomReconnectController';
import {
    AuthoritativeRoomStore, type AuthoritativeRoomState,
} from '../../../../Common/Code/Runtime/state/AuthoritativeRoomStore';
import { RoomVoiceController } from '../../../../Common/Code/Runtime/Voice/RoomVoiceController';
import { VoiceMediaClient, type VoiceRecorder } from '../../../../Common/Code/Runtime/Voice/VoiceMediaClient';
import type { ProtocolClient } from '../../../../Common/Code/Runtime/network/ProtocolClient';
import { resolveRuntimeEndpoints } from '../../../../Common/Code/Runtime/config/RuntimeEndpoints';
import type { VoiceClientContext } from '../../../../Common/Code/Runtime/Voice/VoiceMediaClient';
import type { CommonRoomChatActions, CommonRoomChatWindowPort } from './CommonRoomChatController';
import type { CommonRoomVoiceCapturePort, CommonRoomVoiceWindowPort } from './CommonRoomVoiceController';
import { CommonRoomHeadRenderer, type CommonRoomHeadPort } from './CommonRoomHeadMount';
import type { RoomReconnectRuntimeContext } from './RoomReconnectController';

export interface CommonRoomFormHost {
    readonly show: (path: string, ...args: readonly unknown[]) => Promise<CommonRoomFormHandle | null>;
    readonly close: (path: string) => void;
    /** Optional pointer-transaction close; Common falls back to close when absent. */
    readonly closeAfterPointer?: (path: string) => void;
}

/** Structural form handle exposed to Common without leaking LegacyForm ownership. */
export interface CommonRoomFormHandle {
    readonly node: Node;
    readonly find: (path: string) => Node | null;
}

export interface CommonRoomRuntimeDependencies {
    (): VoiceRecorder;
    readonly bearer: () => Promise<string>;
    readonly formHost: CommonRoomFormHost;
    readonly apiBaseUrl: string;
    readonly context: () => VoiceClientContext;
}

export interface CommonRoomDefaultSocialMediaPorts {
    readonly formHost: CommonRoomFormHost;
    /** Common-owned CommonHead resource/lifecycle port for settlement adapters. */
    readonly headRenderer: CommonRoomHeadPort;
    readonly chatWindow: CommonRoomChatWindowPort;
    readonly voiceCapture: CommonRoomVoiceCapturePort;
    readonly voiceWindow: CommonRoomVoiceWindowPort;
    readonly playQuickText?: (quickId: number) => Promise<void>;
    readonly playVoice: (assetId: number) => Promise<void>;
    readonly destroy: () => void;
}

interface LobbyRoomState extends AuthoritativeRoomState { readonly payload?: unknown }
interface RoomMountContext {
    readonly roomId: string;
    readonly seatId: number;
    readonly playVersion: string;
    readonly stateVersion: number;
    readonly runtime: RoomReconnectRuntimeContext | null;
}
interface RoomMountPayload extends Partial<Omit<RoomMountContext, 'runtime'>>, Partial<RoomReconnectRuntimeContext> {
    room?: unknown;
    ticket?: unknown;
    snapshotMetadata?: unknown;
    reconnectToken?: string;
    eventSeq?: number;
}

/** Production ownership boundary for common room network controllers entered from the lobby scene. */
export class RoomNetworkControllerMount {
    private static readonly installed = new WeakMap<Node, RoomNetworkControllerMount>();
    private reconnect: RoomReconnectController<LobbyRoomState> | null = null;
    private voice: RoomVoiceController | null = null;
    private readonly store = new AuthoritativeRoomStore<LobbyRoomState>();
    private readonly disposers: Array<() => void> = [];
    private readonly commonSessions = new Set<() => void>();
    private generation = 0;

    public constructor(
        private readonly lobby: Node,
        private readonly protocol: ProtocolClient,
        private readonly accessToken: () => Promise<string>,
        private readonly recorder: CommonRoomRuntimeDependencies,
    ) {}

    public static createCommonRoomDefaultPorts(host: Node,
        sceneDependencies?: CommonRoomRuntimeDependencies): CommonRoomDefaultSocialMediaPorts {
        if (sceneDependencies) return this.buildDefaultSocialMediaPorts(host, sceneDependencies);
        const owner = this.installed.get(host);
        if (!owner) throw new Error('COMMON_ROOM_DEFAULT_DEPENDENCIES_REQUIRED');
        return this.buildDefaultSocialMediaPorts(host, owner.recorder, owner.commonSessions);
    }

    public install(): void {
        if (RoomNetworkControllerMount.installed.has(this.lobby)) {
            throw new Error('COMMON_ROOM_DEFAULT_FACTORY_DUPLICATE');
        }
        RoomNetworkControllerMount.installed.set(this.lobby, this);
        this.on('common-pdk-room-ready', value => this.mount(value));
        this.on('aoo-room-network-mount', value => this.mount(value));
        this.disposers.push(this.protocol.on('common.room.auto_dissolved', value => {
            const payload = this.record(value);
            this.generation += 1;this.reconnect = null;this.store.clear();
            this.lobby.emit('aoo-room-auto-dissolved', { reasonCode: String(payload.reasonCode ?? 'WAITING_ROOM_EXPIRED'), message: String(payload.message ?? '房间超过300秒未开始，已自动解散') });
        }));
        this.disposers.push(this.store.subscribe(state => this.lobby.emit('aoo-room-authoritative-state', state)));
    }

    public destroy(): void {
        this.generation += 1;
        RoomNetworkControllerMount.installed.delete(this.lobby);
        for (const destroy of [...this.commonSessions]) destroy();
        this.commonSessions.clear();
        this.voice?.destroy();
        this.voice = null;
        this.reconnect = null;
        for (const dispose of this.disposers.splice(0)) dispose();
        this.store.clear();
    }

    private static buildDefaultSocialMediaPorts(host: Node, dependencies: CommonRoomRuntimeDependencies,
        sessions?: Set<() => void>): CommonRoomDefaultSocialMediaPorts {
        const apiBaseUrl = String(dependencies.apiBaseUrl ?? '').trim();
        if (!apiBaseUrl) throw new Error('COMMON_ROOM_MEDIA_ENDPOINT_REQUIRED');
        try { new URL(apiBaseUrl); } catch { throw new Error('COMMON_ROOM_MEDIA_ENDPOINT_INVALID'); }
        if (typeof dependencies.bearer !== 'function' || typeof dependencies.context !== 'function'
            || typeof dependencies.formHost?.show !== 'function' || typeof dependencies.formHost.close !== 'function') {
            throw new Error('COMMON_ROOM_DEFAULT_DEPENDENCIES_REQUIRED');
        }
        // Entering a room must not instantiate optional chat/voice media through
        // the lobby's already-disposed form host. Resolve it on the first media
        // action, where the capability has a live presentation owner.
        let media: VoiceMediaClient | null = null;
        const resolveMedia = (): VoiceMediaClient => {
            if (media) return media;
            const recorder = dependencies();
            if (!recorder || typeof recorder.record !== 'function' || typeof recorder.play !== 'function'
                || typeof recorder.cancel !== 'function') throw new Error('COMMON_ROOM_VOICE_RECORDER_REQUIRED');
            media = new VoiceMediaClient(apiBaseUrl, dependencies.bearer, dependencies.context, recorder);
            return media;
        };
        const listeners: Array<() => void> = [];
        let chatActions: CommonRoomChatActions | null = null;
        let chatRoot: Node | null = null;
        let finishChatClose: (() => void) | null = null;
        let quickAudio: AudioSource | null = null;
        let voiceWindowPending: Promise<void> | null = null;
        let destroyed = false;
        const headRenderer = new CommonRoomHeadRenderer();
        const trace = (stage: string, capability: string, error?: unknown): void => {
            console.info('[CommonRoomDefault]', Object.freeze({ stage, capability,
                errorCode: error instanceof Error ? error.message : error === undefined ? undefined : 'COMMON_ROOM_DEFAULT_FAILED' }));
        };
        const close = (path: string, capability: string): void => {
            try { dependencies.formHost.close(path); } catch (error) { trace('close-failed', capability, error); }
        };
        const find = (name: string): Node | null => {
            const visit = (node: Node): Node | null => {
                if (node.name === name && node.isValid) return node;
                for (const child of node.children) { const found = visit(child); if (found) return found; }
                return null;
            };
            // `host` owns the long-lived network session and can belong to the
            // lobby that initiated the room handoff. Forms are mounted in the
            // current gameplay scene, so resolve their live UI root here.
            const scene = director.getScene();
            return scene?.isValid ? visit(scene) : visit(host);
        };
        const chatPath = 'room/ChatPanel';
        const unbindChat = (): void => {
            for (const dispose of listeners.splice(0)) dispose();
        };
        const closeChat = (animate: boolean): void => {
            chatActions = null;
            const root = chatRoot;
            if (finishChatClose) {
                if (!animate) finishChatClose();
                return;
            }
            if (!animate || !root?.isValid || !root.activeInHierarchy) {
                chatRoot = null;
                unbindChat();
                close(chatPath, 'chat');
                return;
            }
            const original = root.position.clone();
            const widget = root.getComponent(Widget);
            const widgetEnabled = widget?.enabled ?? false;
            if (widget) widget.enabled = false;
            const movement = tween(root);
            const timer = globalThis.setTimeout(() => finishChatClose?.(), 300);
            const finish = (): void => {
                if (finishChatClose !== finish) return;
                finishChatClose = null;
                globalThis.clearTimeout(timer);
                movement.stop();
                chatRoot = null;
                unbindChat();
                try {
                    if (dependencies.formHost.closeAfterPointer) dependencies.formHost.closeAfterPointer(chatPath);
                    else close(chatPath, 'chat');
                } catch (error: unknown) {
                    trace('close-failed', 'chat', error);
                } finally {
                    if (root.isValid) root.setPosition(original);
                    if (widget?.isValid) widget.enabled = widgetEnabled;
                }
            };
            finishChatClose = finish;
            movement.to(0.18, { position: new Vec3(original.x + view.getVisibleSize().width, original.y, original.z) },
                { easing: 'quadIn' }).call(finish).start();
        };
        const bindChat = (root: Node, actions: CommonRoomChatActions): void => {
            unbindChat();
            const input = root.getChildByPath('Popup/MessageComposer/MessageInput')?.getComponent(EditBox);
            const sendButton = root.getChildByPath('Popup/SendButton');
            const sendTransform = sendButton?.getComponent(UITransform);
            if (!input || !sendButton || !sendTransform) throw new Error('COMMON_ROOM_CHAT_COMPOSER_REQUIRED');
            const makeLabel = (name: string, parent: Node, width: number, height: number): Label => {
                const node = new Node(name);
                node.layer = parent.layer;
                node.addComponent(UITransform).setContentSize(width, height);
                parent.addChild(node);
                const label = node.addComponent(Label);
                label.fontSize = 22;
                label.lineHeight = 26;
                listeners.push(() => { if (node.isValid) node.destroy(); });
                return label;
            };
            const caption = makeLabel('CommonChatSendCaption', sendButton, sendTransform.width, sendTransform.height);
            caption.string = '发送';
            const status = makeLabel('CommonChatStatus', root, 380, 30);
            status.string = '';
            status.node.setPosition(sendButton.position.x - 190, sendButton.position.y + 46);
            status.color = new Color(141, 42, 35, 255);
            let sending = false;
            const send = (action: () => Promise<unknown>, after?: () => void): void => {
                if (sending || chatActions !== actions) return;
                sending = true;
                status.string = '发送中…';
                void Promise.resolve().then(action).then(() => {
                    if (chatActions !== actions) return;
                    after?.();
                    status.string = '已发送';
                }).catch(error => {
                    if (chatActions !== actions) return;
                    trace('action-failed', 'chat', error);
                    const reason = error instanceof Error ? error.message : '';
                    status.string = /RATE_LIMITED/.test(reason) ? '操作过于频繁'
                        : /disabled|禁言/i.test(reason) ? '本房间已禁用聊天' : '发送失败，请重试';
                }).finally(() => { sending = false; });
            };
            const bind = (path: string, action: () => void): void => {
                const node = root.getChildByPath(path);
                const button = node?.getComponent(Button);
                if (!node?.isValid || !button) throw new Error(`COMMON_ROOM_CHAT_CONTROL_REQUIRED:${path}`);
                let last = -Infinity;
                const activate = (): void => {
                    if (chatActions !== actions || !node.activeInHierarchy || !button.interactable || Date.now() - last < 150) return;
                    last = Date.now();
                    action();
                };
                // Keep ScrollView (quick phrases) in charge of touch movement;
                // native CLICK handles touch, while mouse-up covers desktop preview.
                const onMouse = (event: EventMouse): void => { if (event.getButton() === 0) activate(); };
                node.on(Button.EventType.CLICK, activate);
                node.on(Node.EventType.MOUSE_UP, onMouse);
                listeners.push(() => { if (node.isValid) {
                    node.off(Button.EventType.CLICK, activate);
                    node.off(Node.EventType.MOUSE_UP, onMouse);
                } });
            };
            const sendText = (): void => {
                const value = input.string.trim();
                if (!value) { status.string = '请输入文字'; return; }
                if (value.length > 80) { status.string = '请不要超过 80 字'; return; }
                send(() => actions.sendText(value), () => {
                    if (input.isValid && input.string.trim() === value) input.string = '';
                });
            };
            bind('Popup/SendButton', sendText);
            input.node.on(EditBox.EventType.EDITING_RETURN, sendText);
            listeners.push(() => { if (input.node.isValid) input.node.off(EditBox.EventType.EDITING_RETURN, sendText); });
            for (let index = 1; index <= 20; index += 1) {
                const identity = String(index);
                bind(`EmojiGrid/Emoji${identity.padStart(2, '0')}`, () => send(() => actions.sendExpression(identity)));
            }
            const quickList = 'QuickTextPanel/Viewport/QuickTextList';
            const list = root.getChildByPath(quickList);
            if (actions.presets?.length && list?.isValid) {
                const authored = list.children.filter(node => /^QuickText\d{2}$/.test(node.name));
                const template = authored[0];
                if (!template) throw new Error('COMMON_ROOM_CHAT_PRESET_TEMPLATE_REQUIRED');
                for (const node of authored) {
                    const previousActive = node.active;
                    node.active = false;
                    listeners.push(() => { if (node.isValid) node.active = previousActive; });
                }
                for (const preset of actions.presets) {
                    const node = instantiate(template);
                    node.name = `MahjongQuick_${preset.id}`;
                    node.active = true;
                    list.addChild(node);
                    const label = node.getComponentInChildren(Label);
                    if (label) {
                        label.string = preset.text;
                        label.overflow = Label.Overflow.SHRINK;
                    }
                    bind(`${quickList}/${node.name}`, () => send(() => actions.sendQuick(String(preset.id))));
                    listeners.push(() => { if (node.isValid) node.destroy(); });
                }
                list.getComponent(Layout)?.updateLayout(true);
            } else {
                for (const node of list?.children ?? []) {
                    const match = /^QuickText(\d{2})$/.exec(node.name);
                    if (!match) continue;
                    bind(`${quickList}/${node.name}`, () => send(() => actions.sendQuick(String(Number(match[1])))));
                }
            }
            const shield = new Node('CommonChatOutside');
            shield.layer = root.layer;
            const visible = view.getVisibleSize();
            shield.addComponent(UITransform).setContentSize(visible.width * 2, visible.height * 2);
            root.addChild(shield);
            shield.setSiblingIndex(0);
            const inside = ['Popup/Background', 'Popup/MessageComposer', 'Popup/SendButton', 'EmojiGrid', 'QuickTextPanel']
                .map(path => root.getChildByPath(path)?.getComponent(UITransform))
                .filter((value): value is UITransform => Boolean(value));
            const dismiss = (event: EventTouch | EventMouse): void => {
                event.propagationStopped = true;
                if (chatActions !== actions) return;
                const point = event.getUILocation();
                if (inside.some(transform => {
                    const local = transform.convertToNodeSpaceAR(new Vec3(point.x, point.y, 0));
                    return local.x >= -transform.width * transform.anchorX
                        && local.x <= transform.width * (1 - transform.anchorX)
                        && local.y >= -transform.height * transform.anchorY
                        && local.y <= transform.height * (1 - transform.anchorY);
                })) return;
                actions.close();
            };
            shield.on(Node.EventType.TOUCH_START, (event: EventTouch) => { event.propagationStopped = true; });
            shield.on(Node.EventType.TOUCH_END, dismiss);
            shield.on(Node.EventType.MOUSE_UP, dismiss);
            listeners.push(() => { if (shield.isValid) shield.destroy(); });
        };
        const destroy = (): void => {
            if (destroyed) return;
            destroyed = true;
            media?.cancel();
            close('room/VoiceRecordingPanel', 'voice');
            closeChat(false);
            if (quickAudio?.node.isValid) quickAudio.node.destroy();
            quickAudio = null;
            voiceWindowPending = null;
            for (const dispose of listeners.splice(0)) dispose();
            headRenderer.destroy();
            sessions?.delete(destroy);
            trace('destroy', 'socialMedia');
        };
        sessions?.add(destroy);
        return Object.freeze({
            formHost: dependencies.formHost,
            headRenderer,
            playQuickText: async (quickId: number): Promise<void> => {
                // The current authored quick phrase is “快点吧…”, the Mandarin
                // sound catalog's 催促 clip (05), not the phrase's wire ID (02).
                if (quickId !== 2 || destroyed || legacyLocalDataStore.get('SysSetting', 'SpSound', 1) !== 1) return;
                const bundle = assetManager.getBundle('games-common')
                    ?? await new Promise<NonNullable<ReturnType<typeof assetManager.getBundle>>>((resolve, reject) =>
                        assetManager.loadBundle('games-common', (error, loaded) =>
                            error || !loaded ? reject(error ?? new Error('COMMON_ROOM_CHAT_AUDIO_REQUIRED')) : resolve(loaded)));
                const clip = await new Promise<AudioClip>((resolve, reject) =>
                    bundle.load('Audio/Chat/Mandarin/Boy/quick-text-05', AudioClip, (error, loaded) =>
                        error || !loaded ? reject(error ?? new Error('COMMON_ROOM_CHAT_AUDIO_REQUIRED')) : resolve(loaded)));
                const parent = director.getScene();
                if (destroyed || !parent?.isValid) return;
                if (!quickAudio?.isValid) {
                    const node = new Node('CommonQuickChatAudio');
                    parent.addChild(node);
                    quickAudio = node.addComponent(AudioSource);
                }
                quickAudio.playOneShot(clip, Number(legacyLocalDataStore.get('SysSetting', 'SpVolume', 1)));
            },
            playVoice: async (assetId: number): Promise<void> => {
                if (destroyed || !Number.isSafeInteger(assetId) || assetId <= 0) {
                    throw new Error('COMMON_ROOM_VOICE_ASSET_INVALID');
                }
                const client = resolveMedia();
                await client.play(await client.describe(assetId));
            },
            chatWindow: Object.freeze({
                open: async (actions: CommonRoomChatActions): Promise<void> => {
                    if (destroyed) throw new Error('COMMON_ROOM_DEFAULT_SESSION_DESTROYED');
                    finishChatClose?.();
                    chatActions = actions;
                    try {
                        const form = await dependencies.formHost.show(chatPath);
                        if (destroyed || chatActions !== actions) return;
                        chatRoot = form?.node ?? find('ChatPanel');
                        if (!chatRoot?.isValid) throw new Error('COMMON_ROOM_CHAT_FORM_REQUIRED');
                        bindChat(chatRoot, actions);
                        trace('open', 'chat');
                    } catch (error: unknown) {
                        if (chatActions === actions) closeChat(false);
                        throw error;
                    }
                },
                close: () => closeChat(true),
                destroy,
            }),
            voiceCapture: Object.freeze({
                capture: async () => {
                    if (destroyed) throw new Error('COMMON_ROOM_DEFAULT_SESSION_DESTROYED');
                    await voiceWindowPending;
                    if (!find('VoiceRecordingPanel')) throw new Error('COMMON_ROOM_VOICE_FORM_REQUIRED');
                    const client = resolveMedia();
                    const recorded = await client.record();
                    if (!recorded || destroyed) return null;
                    const ready = await client.upload(recorded);
                    return Object.freeze({ identity: String(ready.assetId), payload: Object.freeze({
                        durationMs: ready.durationMillis, codec: ready.mimeType,
                    }) });
                },
                finish: () => media?.stop(),
                cancel: () => media?.cancel(),
                destroy,
            }),
            voiceWindow: Object.freeze({
                open: () => {
                    if (destroyed) throw new Error('COMMON_ROOM_DEFAULT_SESSION_DESTROYED');
                    voiceWindowPending = dependencies.formHost.show('room/VoiceRecordingPanel')
                        .then(() => { trace('open', 'voice'); });
                },
                close: () => close('room/VoiceRecordingPanel', 'voice'),
                destroy,
            }),
            destroy,
        });
    }

    private mount(value: unknown): void {
        const payload = this.record(value) as RoomMountPayload;
        const room = this.record(payload.room);
        const ticket = this.record(payload.ticket);
        const context = this.context(payload, room, ticket);
        if (!context) {
            this.lobby.emit('aoo-room-network-state', { state: 'FAILED', code: 'ROOM_AUTHORITY_CONTEXT_REQUIRED' });
            return;
        }
        const generation = ++this.generation;
        this.voice?.destroy();
        const reconnectToken = String(payload.reconnectToken ?? ticket.reconnectToken ?? room.reconnectToken ?? '');
        const eventSeq = Number(payload.eventSeq ?? room.eventSeq ?? room.serverSeq ?? 0);
        this.store.replaceSnapshot({ roomId: Number(context.roomId), playVersion: context.playVersion,
            eventSeq: Number.isSafeInteger(eventSeq) && eventSeq >= 0 ? eventSeq : 0,
            stateVersion: context.stateVersion, payload: room });
        if (reconnectToken && !context.runtime) {
            this.lobby.emit('aoo-room-network-state', { state: 'FAILED', code: 'ROOM_RUNTIME_IDENTITY_REQUIRED' });
            return;
        }
        this.reconnect = reconnectToken && context.runtime ? new RoomReconnectController(this.protocol, this.store, {
            recovering: () => this.emitIfCurrent(generation, 'RECOVERING'),
            recovered: state => this.emitIfCurrent(generation, 'READY', state),
            recoveryFailed: error => this.emitIfCurrent(generation, 'FAILED', undefined, error.message),
        }, (state, event: RoomRecoveryEvent) => ({ ...state, eventSeq: event.sequence, payload: event.payload }), {
            roomId: Number(context.roomId), playVersion: context.playVersion, reconnectToken,
            ...context.runtime,
        }) : null;
        const voiceRecorder = this.recorder();
        this.voice = voiceRecorder ? new RoomVoiceController(context.roomId, context.seatId, this.protocol,
            new VoiceMediaClient(resolveRuntimeEndpoints().apiBaseUrl, this.accessToken,
                () => ({ deviceId: 'cocos-client', channel: 'lobby-room', clientVersion: '3.8.8' }), voiceRecorder), {
                recording: active => this.lobby.emit('aoo-room-voice-state', { state: active ? 'RECORDING' : 'IDLE' }),
                uploading: active => this.lobby.emit('aoo-room-voice-state', { state: active ? 'UPLOADING' : 'IDLE' }),
                playing: (assetId, active, durationMillis) => this.lobby.emit('aoo-room-voice-state', { state: active ? 'PLAYING' : 'IDLE', assetId, durationMillis }),
                error: code => this.lobby.emit('aoo-room-voice-state', { state: 'FAILED', code }),
            }) : null;
        this.emitIfCurrent(generation, 'READY', { reconnect: Boolean(this.reconnect), voice: Boolean(this.voice) });
    }

    private context(payload: RoomMountPayload, room: Record<string, unknown>, ticket: Record<string, unknown>): RoomMountContext | null {
        const roomId = String(payload.roomId ?? room.roomId ?? room.roomID ?? ticket.roomId ?? ticket.roomID ?? '');
        const seatId = Number(payload.seatId ?? room.seatId ?? room.posID ?? room.clientPos ?? -1);
        const playVersion = String(payload.playVersion ?? room.playVersion ?? ticket.playVersion ?? '');
        const stateVersion = Number(payload.stateVersion ?? room.stateVersion ?? 0);
        if (!roomId || !Number.isSafeInteger(seatId) || seatId < 0 || !playVersion
            || !Number.isSafeInteger(stateVersion) || stateVersion < 0) return null;
        const metadata = this.record(payload.snapshotMetadata ?? room.snapshotMetadata ?? ticket.snapshotMetadata);
        const runtimeValues = {
            gameId: Number(payload.gameId ?? room.gameId ?? ticket.gameId),
            gameCode: this.text(payload.gameCode ?? room.gameCode ?? ticket.gameCode),
            ownerId: this.decimal(payload.ownerId ?? room.ownerId ?? ticket.ownerId),
            roomInstanceId: this.text(payload.roomInstanceId ?? room.roomInstanceId ?? ticket.roomInstanceId),
            lifecycleEpoch: this.decimal(payload.lifecycleEpoch ?? room.lifecycleEpoch ?? ticket.lifecycleEpoch),
            fencingToken: this.decimal(payload.fencingToken ?? room.fencingToken ?? ticket.fencingToken),
            sessionId: this.text(payload.sessionId ?? room.sessionId ?? ticket.sessionId),
            stateVersion,
            eventSequence: this.decimal(payload.eventSequence ?? payload.eventSeq ?? room.eventSequence ?? room.eventSeq ?? ticket.eventSequence),
            eventId: this.text(payload.eventId ?? room.eventId ?? ticket.eventId),
            connectionGeneration: this.decimal(payload.connectionGeneration ?? room.connectionGeneration ?? ticket.connectionGeneration),
            releaseId: this.decimal(payload.releaseId ?? metadata.releaseId ?? room.releaseId ?? ticket.releaseId),
            indexGeneration: this.decimal(payload.indexGeneration ?? metadata.indexGeneration ?? room.indexGeneration ?? ticket.indexGeneration),
            regionCode: this.text(payload.regionCode ?? metadata.regionCode ?? room.regionCode ?? ticket.regionCode),
            sourceHash: this.text(payload.sourceHash ?? metadata.sourceHash ?? room.sourceHash ?? ticket.sourceHash),
            ruleContentHash: this.text(payload.ruleContentHash ?? metadata.ruleContentHash ?? room.ruleContentHash ?? ticket.ruleContentHash),
            componentContentHash: this.text(payload.componentContentHash ?? metadata.componentContentHash ?? room.componentContentHash ?? ticket.componentContentHash),
            cardCodecVersion: this.text(payload.cardCodecVersion ?? metadata.cardCodecVersion ?? room.cardCodecVersion ?? ticket.cardCodecVersion),
            eventInterpreterVersion: this.text(payload.eventInterpreterVersion ?? metadata.eventInterpreterVersion ?? room.eventInterpreterVersion ?? ticket.eventInterpreterVersion),
            protocolVersion: this.text(payload.protocolVersion ?? metadata.protocolVersion ?? room.protocolVersion ?? ticket.protocolVersion),
            snapshotSchemaVersion: this.text(payload.snapshotSchemaVersion ?? metadata.snapshotSchemaVersion ?? room.snapshotSchemaVersion ?? ticket.snapshotSchemaVersion),
        } satisfies RoomReconnectRuntimeContext;
        const runtimeKeys: ReadonlyArray<keyof RoomReconnectRuntimeContext> = [
            'gameId', 'gameCode', 'ownerId', 'roomInstanceId', 'lifecycleEpoch', 'fencingToken',
            'sessionId', 'eventSequence', 'eventId', 'connectionGeneration', 'releaseId',
            'indexGeneration', 'regionCode', 'sourceHash', 'ruleContentHash', 'componentContentHash',
            'cardCodecVersion', 'eventInterpreterVersion', 'protocolVersion', 'snapshotSchemaVersion',
        ];
        const runtime = runtimeKeys.every(key => {
            const value = runtimeValues[key];
            return key === 'gameId' ? typeof value === 'number' && Number.isSafeInteger(value) && value > 0 : Boolean(value);
        }) ? runtimeValues : null;
        return { roomId, seatId, playVersion, stateVersion, runtime };
    }

    private text(value: unknown): string {
        const result = String(value ?? '').trim();
        return result;
    }

    private decimal(value: unknown): string {
        // Runtime identity values may exceed JavaScript's safe integer range. A
        // numeric JSON value has already lost precision before this boundary, so
        // only canonical decimal strings are admissible; all other inputs fail
        // closed through the required runtime-key check above.
        if (typeof value !== 'string') return '';
        const result = value.trim();
        return /^(0|[1-9]\d*)$/.test(result) ? result : '';
    }

    private emitIfCurrent(generation: number, state: string, data?: unknown, code?: string): void {
        if (generation !== this.generation) return;
        this.lobby.emit('aoo-room-network-state', { state, data, code });
    }

    private on(name: string, listener: (value: unknown) => void): void {
        this.lobby.on(name, listener);
        this.disposers.push(() => {
            const eventProcessor = (this.lobby as unknown as { _eventProcessor?: unknown })._eventProcessor;
            if (isValid(this.lobby, true) && eventProcessor) this.lobby.off(name, listener);
        });
    }

    private record(value: unknown): Record<string, unknown> {
        return value && typeof value === 'object' ? value as Record<string, unknown> : {};
    }
}
