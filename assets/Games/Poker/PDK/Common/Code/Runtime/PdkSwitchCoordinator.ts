import { Button, director, find, Node, UITransform } from 'cc';
import type { AuthenticatedAccount } from '../../../../../../Login/Code/Auth/AuthTypes';
import { ProtocolClient } from '../../../../../../Common/Code/Runtime/network/ProtocolClient';
import { createOwnedGameClient } from '../../../../../../Common/Code/Runtime/network/ConnectionOwnership';
import { LegacyRoleGateway } from '../../../../../../Common/Code/Runtime/role/LegacyRoleGateway';
import { LegacyFormManager, type LegacyForm } from '../../../../../../Common/Code/Runtime/ui/LegacyFormManager';
import { createMsgDriftLifecycle } from '../../../../../../Common/Code/Runtime/ui/MsgDriftLifecycle';
import { presentationTransition, type PresentationTransition } from '../../../../../../Common/Code/Runtime/ui/PresentationTransitionCoordinator';
import { resolveRuntimeEndpoints } from '../../../../../../Common/Code/Runtime/config/RuntimeEndpoints';
import { PdkRuntime } from './PdkRuntime';
import { isPdkBusinessCode, PDK_BUSINESS_CODE_LIST, type PdkBusinessCode } from '../Regional/PdkBusinessCodes';
import { PdkPlayController } from './PdkPlayController';
import {
    DEAL_QUALITY_FORM, PDK_ROOM_FORM, POKER_CARD_SELECTION_FORM,
} from './Room/PdkRoomNodePaths';
import { PdkResultController } from './PdkResultController';
import { PdkDissolveAdapter } from './PdkDissolveController';
import { PdkRecordController } from './PdkRecordController';
import { PdkShareController } from './PdkShareController';
import { settlementBundlePreloader } from '../../../../../Common/Code/Settlement/SettlementBundlePreloader';
import { settlementTemplateResolver } from '../../../../../Common/Code/Settlement/SettlementTemplateResolver';
import type { CommonRoomFeaturePorts } from '../../../../../Common/Code/Runtime/GameRuntimeEntry';
import type { CommonRoomDissolvePort } from '../../../../../Common/Code/Room/CommonRoomDissolveController';
import type { CommonRoomSeatSlot } from '../../../../../../Common/Code/Runtime/state/SeatPerspective';
import { RoomSettlementHistoryFeed } from '../../../../../Common/Code/Room/RoomSettlementHistory';
import type { CommonRoomHeadPort } from '../../../../../Common/Code/Room/CommonRoomHeadMount';
import { BrowserVoiceRecorder, type VoiceRecorder } from '../../../../../../Common/Code/Runtime/Voice/VoiceMediaClient';
import { RoomNetworkControllerMount, type CommonRoomRuntimeDependencies } from '../../../../../Common/Code/Room/RoomNetworkControllerMount';
import { getGameCapabilities } from '../../../../../Common/Code/Catalog/CatalogFamilyBindings';
import type { GameCapabilities } from '../../../../../Common/Code/Catalog/FamilyRuntimeRegistry';
import type {
    LegacyExternalSubgameHandoff,
    LegacySubgameTicket,
} from '../../../../../../Common/Code/Runtime/subgame/AuthoritativeSubgameHandoff';
import type { HallRoomConnectionTicket } from '../../../../../../Lobby/Code/HallRoomGateway';
import { Poker_Deck_Presenter, type PokerDeckSelectionSubmit } from '../../../../Common/Code/Card/Poker_Deck_Presenter';
import { PDK_BUSINESS_CODES } from '../Regional/PdkBusinessCodes';
import { Liangshan2003PlayedCardFlow } from '../../../LSPDK/Code/Liangshan2003PlayedCardFlow';
import {
    assertLegacyCompatibilityTicket,
    cleanLegacyCommonRoomShell,
    isLegacyCompatibilityTicket,
    markLegacyGameplayRoomRoot,
} from './PdkCompatibilityShellAdapter';
import { admitPdkCompatibilityTicket } from './PdkCompatibilityAdmission';

interface GameServerInfo {
    isStart?: boolean;
    webSocketUrl?: string;
    gameServerIP?: string;
    gameServerPort?: number;
}

const AUTO_PLAY_FORM = 'room/AutoPlay';
const HistoryFeed = RoomSettlementHistoryFeed;

export class PdkSwitchCoordinator {
    private gameClient: ProtocolClient | null = null;
    private runtime: PdkRuntime | null = null;
    private playController: PdkPlayController | null = null;
    private gameplayRoomRoot: Node | null = null;
    private resultController: PdkResultController | null = null;
    private dissolveAdapter: PdkDissolveAdapter | null = null;
    private recordController: PdkRecordController | null = null;
    private shareController: PdkShareController | null = null;
    private readonly commonRoomHistory = new HistoryFeed();
    private commonRoomHeadPort: CommonRoomHeadPort | null = null;
    private switching = false;
    private inGame = false;
    private sourceTicket: LegacySubgameTicket | null = null;
    private smallSettlementForm = 'settlement/poker/SmallSettlement';
    private bigSettlementForm = 'settlement/poker/BigSettlement';
    private externalSwitchGeneration = 0;
    private settlementPresentationGeneration = 0;
    private settlementPendingKey = '';
    private settlementShownKey = '';
    private settlementOpenCount = 0;
    private lastSmallSettlementPayload: Record<string, unknown> | null = null;
    private disposed = false;
    private leavePending: Promise<void> | null = null;
    private terminalStateVersion = -1;
    private dissolvedResultActive = false;
    private autoPlayVisible = false;
    private autoPlayCancelButton: Node | null = null;
    private readonly onCancelAutoPlay = (): void => { void this.cancelAutoPlay(); };
    private roomUiGeneration = 0;
    private roomCapabilities: GameCapabilities = getGameCapabilities('');
    private cardSelectionRoot: Node | null = null;
    private cardSelectionSubmitPending = false;
    private dealQualityRoot: Node | null = null;
    private dealQualityButtons: Node[] = [];
    private readonly onDealQualityAction = (): void => {
        const runtime = this.runtime;
        console.info('[DealQuality] action confirmed', {
            roomId: Number(runtime?.getRoomManager().GetEnterRoomID() ?? 0),
            playerId: runtime?.getUserId() ?? 0,
        });
        void this.showMessage('OK了');
        this.forms.closeAfterPointer(DEAL_QUALITY_FORM);
    };
    private readonly onDealQualityClose = (): void => {
        this.forms.closeAfterPointer(DEAL_QUALITY_FORM);
    };
    private readonly onCardSelectionSubmit = (detail: PokerDeckSelectionSubmit): void => {
        void this.submitCardSelection(detail);
    };
    private readonly onCardSelectionClose = (): void => {
        this.forms.closeAfterPointer(POKER_CARD_SELECTION_FORM);
    };
    private readonly onCardSelectionLimit = (detail: { handLimit: number }): void => {
        void this.showMessage(`最多选择${detail.handLimit}张牌`);
    };

    public isInGameSession(): boolean {
        return this.inGame;
    }

    public commonRoomPorts(): CommonRoomFeaturePorts | null {
        const play = this.playController;
        if (!this.runtime || !play) return null;
        const commonDefaults = RoomNetworkControllerMount.createCommonRoomDefaultPorts(
            this.lobbyNode, this.commonRoomRuntimeDependencies(),
        );
        this.commonRoomHeadPort = commonDefaults.headRenderer;
        this.resultController?.setCommonRoomPorts(
            commonDefaults.headRenderer,
            () => this.commonRoomHistory.requestClose(),
        );
        this.recordController?.setCommonRoomHeadPort(commonDefaults.headRenderer);
        return {
            mounted: view => {
                const disposePlayMount = play.bindCommonRoomMountedView(view);
                return () => {
                    disposePlayMount();
                };
            },
            voiceCapture: commonDefaults.voiceCapture,
            voiceWindow: commonDefaults.voiceWindow,
            exit: {
                status: () => this.dissolvedResultActive ? 'finished' : play.commonRoomExitStatus(),
                request: async () => {
                    if (!this.dissolvedResultActive) play.assertCommonRoomExitAllowed();
                    await this.leave(this.dissolvedResultActive ? 'pdk-room-dissolved' : 'user-exit');
                },
            },
            openRoomRule: () => play.openCommonRoomRule(),
            waitingActions: {
                ready: () => play.requestCommonRoomReady(),
                start: this.runtime.supportsManualStart()
                    ? () => play.requestCommonRoomStart() : undefined,
            },
            menuActions: {
                dissolve: this.roomCapabilities.supportsDissolve
                    ? this.commonDissolvePort() : undefined,
            },
            // PDK's instantiated Creator prefab is the sole layout authority.
            // Widget may adapt these authored nodes to the current viewport, so
            // Common reads the live Head positions instead of duplicating them.
            seatLayout: ({ slots }) => this.pdkCommonSeatLayout(slots),
            settlementHistoryWindow: {
                path: this.smallSettlementForm,
                prepare: (entries, context) => this.prepareSmallSettlementPayload(entries, context),
            },
            settlementHistoryFeed: this.commonRoomHistory,
            // Startup recovery can enter GameRoom2D directly, before the lobby
            // controller has had a chance to install its network mount. The
            // Common composition root still owns the social capability; supply
            // the same default factory from the live room form host so direct
            // recovery and lobby entry share one implementation.
            mountedRootDefaults: () => commonDefaults,
            report: error => { void this.showMessage(error instanceof Error ? error.message : '房间公共能力操作失败'); },
        };
    }

    private commonDissolvePort(): CommonRoomDissolvePort {
        this.dissolveAdapter ??= new PdkDissolveAdapter(
            () => this.runtime,
            message => { void this.showMessage(message); },
            () => this.requestLeave('pdk-room-dissolved'),
            result => this.presentDissolvedFinalSettlement(result),
        );
        return this.dissolveAdapter.port();
    }

    private pdkCommonSeatLayout(slots: readonly CommonRoomSeatSlot[]):
        readonly { readonly slot: CommonRoomSeatSlot; readonly x: number; readonly y: number }[] {
        const root = this.gameplayRoomRoot;
        const rootTransform = root?.getComponent(UITransform);
        if (!root?.isValid || !rootTransform) throw new Error('PDK_COMMON_SEAT_LAYOUT_ROOT_INVALID');
        const indexes: Readonly<Record<string, number>> = Object.freeze({
            self: 0, right: 1, opposite: 2, left: 3,
        });
        return slots.map(slot => {
            const index = indexes[slot];
            if (!Number.isInteger(index)) throw new Error(`PDK_COMMON_SEAT_LAYOUT_UNSUPPORTED:${slot}`);
            const head = root.getChildByName('Users')
                ?.getChildByName(`Seat_${index}`)?.getChildByName('Head');
            if (!head?.isValid) throw new Error(`PDK_COMMON_SEAT_LAYOUT_HEAD_MISSING:${index}`);
            const position = rootTransform.convertToNodeSpaceAR(head.worldPosition);
            if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
                throw new Error(`PDK_COMMON_SEAT_LAYOUT_POSITION_INVALID:${index}`);
            }
            return Object.freeze({ slot, x: position.x, y: position.y });
        });
    }

    private commonRoomRuntimeDependencies(): CommonRoomRuntimeDependencies {
        const endpoints = resolveRuntimeEndpoints();
        const apiBaseUrl = String(endpoints.apiBaseUrl ?? '').trim();
        const deviceId = String(endpoints.deviceId ?? this.account.deviceId ?? 'cocos-client').trim();
        const channel = String(endpoints.clientChannel ?? 'pdk-room').trim();
        const clientVersion = String(endpoints.clientVersion ?? '3.8.8').trim();
        const globals = globalThis as typeof globalThis & { aooVoiceRecorder?: VoiceRecorder };
        const browserRecorder = typeof window !== 'undefined' ? new BrowserVoiceRecorder() : null;
        const recorder = (): VoiceRecorder => {
            if (this.disposed) throw new Error('COMMON_ROOM_SESSION_INVALID');
            const selected = globals.aooVoiceRecorder ?? browserRecorder;
            if (!selected || typeof selected.record !== 'function'
                || typeof selected.play !== 'function' || typeof selected.cancel !== 'function') {
                throw new Error('COMMON_ROOM_VOICE_RECORDER_INVALID');
            }
            return selected;
        };
        return Object.assign(recorder, {
            bearer: async (): Promise<string> => {
                if (this.disposed) throw new Error('COMMON_ROOM_SESSION_INVALID');
                const value = String(this.account.accessToken || this.account.token || this.account.accountToken || '').trim();
                if (!value) throw new Error('COMMON_ROOM_ACCESS_TOKEN_REQUIRED');
                return value;
            },
            formHost: {
                show: async (path: string, ...args: readonly unknown[]): Promise<LegacyForm | null> => {
                    if (this.disposed) throw new Error('COMMON_ROOM_FORM_HOST_DESTROYED');
                    return this.showRoomForm(path, ...args);
                },
                close: (path: string): void => {
                    if (this.disposed) return;
                    this.forms.close(path);
                },
                closeAfterPointer: (path: string): void => {
                    if (this.disposed) return;
                    this.forms.closeAfterPointer(path);
                },
            },
            apiBaseUrl,
            context: () => ({ deviceId, channel, clientVersion }),
        });
    }

    private bindAutoPlay(root: Node): void {
        const button = root.getChildByName('btn_cancel');
        if (!button || this.autoPlayCancelButton === button) return;
        this.unbindAutoPlay();
        this.autoPlayCancelButton = button;
        button.on(Button.EventType.CLICK, this.onCancelAutoPlay, this);
    }

    private unbindAutoPlay(): void {
        this.autoPlayCancelButton?.off(Button.EventType.CLICK, this.onCancelAutoPlay, this);
        this.autoPlayCancelButton = null;
    }

    private syncAutoPlay(active: boolean): void {
        if (this.autoPlayVisible === active) return;
        this.autoPlayVisible = active;
        if (active) {
            void this.forms.show(AUTO_PLAY_FORM).catch((error: unknown) => {
                this.autoPlayVisible = false;
                console.error('[CommonPdkTrusteeship] 托管界面加载失败', error);
            });
            return;
        }
        this.forms.close(AUTO_PLAY_FORM);
    }

    private async cancelAutoPlay(): Promise<void> {
        const runtime = this.runtime;
        if (!runtime) return;
        const roomId = Number(runtime.getRoom().GetRoomProperty('key') ?? 0);
        const seat = runtime.getRoomPosManager().GetClientPos();
        await runtime.action('trusteeship', 'common.room.trusteeship_req', {
            roomID: roomId,
            pos: seat,
            trusteeship: false,
        }).catch((error: unknown) => {
            console.error('[CommonPdkTrusteeship] 取消托管失败', { roomId, seat, error });
            void this.showMessage(error instanceof Error ? error.message : '取消托管失败');
        });
    }

    private async openRoomForm(path: string, label: string): Promise<void> {
        try {
            await this.showRoomForm(path);
        } catch (error: unknown) {
            const detail = error instanceof Error ? error.message : String(error);
            console.error(`[PdkSwitchCoordinator] ${label}打开失败: ${detail}`);
            await this.showMessage(`${label}打开失败，请重试`);
        }
    }

    /**
     * Mount shared room forms after the shell. LegacyFormManager refreshes its
     * own form stack from index zero, so a direct Canvas CommonRoom sibling can
     * otherwise remain above ChatPanel/Voice/Settings and hide their content.
     */
    private async showRoomForm(path: string, ...args: unknown[]): Promise<LegacyForm | null> {
        if (this.disposed) throw new Error('COMMON_ROOM_FORM_HOST_DESTROYED');
        this.playController?.closeCommonRoomMoreMenu();
        const form = await this.forms.show(path, ...args);
        const parent = form?.node.parent;
        if (form?.node.isValid && parent?.isValid) {
            form.node.setSiblingIndex(Math.max(0, parent.children.length - 1));
        }
        return form;
    }

    /** Prepare the latest authoritative round for CommonRoom's shared window. */
    private async prepareSmallSettlementPayload(
        entries: readonly { identity: string; payload: unknown }[],
        context: Readonly<{ source: 'room-button' | 'terminal' }> = { source: 'room-button' },
    ): Promise<Record<string, unknown>> {
        let stored = this.lastSmallSettlementPayload;
        const latest = entries.at(-1)?.payload;
        if (!stored && latest && typeof latest === 'object' && !Array.isArray(latest)) {
            stored = latest as Record<string, unknown>;
        }
        if (!stored) {
            const roomId = Number(this.runtime?.getRoom().GetRoomProperty('roomId')
                ?? this.runtime?.getRoom().GetRoomProperty('key') ?? 0);
            const history = roomId > 0
                ? await this.settlementHistory(roomId).catch((error: unknown) => {
                    console.warn('[PdkSettlementHistory] latest completed round load failed', {
                        roomId,
                        reason: error instanceof Error ? error.message : String(error),
                    });
                    return {};
                }) : {};
            const envelope = history && typeof history === 'object' && !Array.isArray(history)
                ? history as Record<string, unknown> : {};
            const detail = envelope.data && typeof envelope.data === 'object' && !Array.isArray(envelope.data)
                ? envelope.data as Record<string, unknown> : envelope;
            const rounds = Array.isArray(detail.rounds) ? detail.rounds : [];
            const latest = rounds.at(-1);
            const round = latest && typeof latest === 'object' && !Array.isArray(latest)
                ? latest as Record<string, unknown> : null;
            if (round) {
                stored = {
                    roomId,
                    roundNo: Number(round.roundNo ?? 0),
                    roundLimit: Number(this.runtime?.getRoomSet().GetRoomSetProperty('roundLimit')
                        ?? this.runtime?.getRoom().GetRoomConfigByProperty('setCount') ?? 0),
                    replayCode: String(round.replayCode ?? ''),
                    startTime: round.settledAt,
                    ruleSnapshot: detail.ruleSnapshot,
                    ruleFields: detail.ruleFields,
                    authorityPhase: 'FINISHED',
                    openedFromRoomButton: true,
                };
            }
        }
        if (!stored || typeof stored !== 'object' || Array.isArray(stored)
            || Object.keys(stored as Record<string, unknown>).length === 0) {
            throw new Error('PDK_SMALL_SETTLEMENT_EMPTY');
        }
        const payload = stored as Record<string, unknown>;
        const roomId = Number(payload.roomId ?? this.runtime?.getRoom().GetRoomProperty('roomId')
            ?? this.runtime?.getRoom().GetRoomProperty('key') ?? 0);
        const roundNo = Number(payload.roundNo
            ?? this.runtime?.getRoomSet().GetRoomSetProperty('roundNo') ?? 0);
        const settlement = await this.withReplayCode(payload, roomId, roundNo);
        // A cached form can already be mounted when reconnecting at a round
        // boundary. Only an explicit room-button review disables the continue
        // command; terminal presentation must retain the gameplay action.
        if (context.source === 'room-button') this.resultController?.prepareRoomButtonReview();
        return context.source === 'room-button'
            ? { ...settlement, openedFromRoomButton: true }
            : settlement;
    }

    public enterExternalReplay(ticket: LegacySubgameTicket): void {
        const gameName = String(ticket.gameName ?? '').trim().toLowerCase();
        const gameIdByName: Record<string, number> = Object.fromEntries(
            PDK_BUSINESS_CODE_LIST.map((code, index) => [code, index + 2001]),
        );
        const gameId = Number(ticket.gameId ?? gameIdByName[gameName]);
        void this.prepareExternalHandoff(ticket, gameId, gameName);
    }

    public constructor(
        private readonly account: AuthenticatedAccount,
        private readonly playerId: number,
        private readonly hallClient: ProtocolClient,
        private readonly forms: LegacyFormManager,
        private readonly lobbyNode: Node,
        private readonly refreshRoomConnection: (roomId: number) => Promise<HallRoomConnectionTicket> = async () => {
            throw new Error('房间重连票据刷新器未配置');
        },
        private readonly leaveRoom: (roomId: number) => Promise<unknown> = async () => {
            throw new Error('房间退出接口未配置');
        },
        private readonly onExplicitLeave: () => void = () => undefined,
        private readonly currentReplayCode: (roomId: number, setId: number) => Promise<string> = async () => '',
        private readonly settlementHistory: (roomId: number) => Promise<unknown> = async () => ({}),
    ) {
        // PDK can be entered from lobby, club, reconnect, or replay recovery.
        // Own this logical registration here so every path resolves to the
        // authoritative Common/Prefab/MsgDrift prefab instead of depending on
        // a lobby lifecycle having registered it first.
        this.forms.register('UIMessage_Drift', {
            zOrder: 100,
            modal: false,
            presentationOwnedExternally: true,
            lifecycle: createMsgDriftLifecycle(() => this.forms.close('UIMessage_Drift')),
        });
        void this.forms.preload('UIMessage_Drift').catch((error: unknown) => {
            console.error('[PdkSwitchCoordinator] MsgDrift 预加载失败', error);
        });
        this.forms.register(AUTO_PLAY_FORM, {
            zOrder: 34,
            modal: false,
            presentationOwnedExternally: true,
            lifecycle: {
                onCreate: (form) => this.bindAutoPlay(form.node),
                onShow: (form) => this.bindAutoPlay(form.node),
                onDestroy: () => this.unbindAutoPlay(),
            },
        });
        this.forms.register(PDK_ROOM_FORM, {
            zOrder: 21,
            // PDK_CommonRoom 是桌面根容器，不是弹窗；若沿用 zOrder>0 的默认模态，
            // LegacyModalInputMask 会覆盖出牌/不要等真实按钮，导致用户点击无响应。
            modal: false,
            presentationOwnedExternally: true,
            lifecycle: {
                onCreate: (form) => {
                    this.markGameplayRoomRoot(form.node);
                    this.playController?.onCreate(form);
                },
                onShow: (form) => {
                    // onCreate does not run again for a cached room form.
                    this.markGameplayRoomRoot(form.node);
                    this.playController?.onCreate(form);
                    this.lobbyNode.active = false;
                    this.playController?.onShow();
                },
                onClose: () => { if (!this.inGame) this.lobbyNode.active = true; },
                onDestroy: () => this.playController?.destroy(),
            },
        });
        this.forms.register(POKER_CARD_SELECTION_FORM, {
            zOrder: 42,
            modal: true,
            lifecycle: {
                onCreate: (form) => this.bindCardSelectionForm(form),
                onShow: (form, context) => this.showCardSelectionForm(form, context),
                onClose: () => this.unbindCardSelectionForm(),
                onDestroy: () => this.unbindCardSelectionForm(),
            },
        });
        this.forms.register(DEAL_QUALITY_FORM, {
            zOrder: 42,
            modal: true,
            lifecycle: {
                onCreate: (form) => this.bindDealQualityForm(form),
                onShow: (form) => this.bindDealQualityForm(form),
                onClose: () => this.unbindDealQualityForm(),
                onDestroy: () => this.unbindDealQualityForm(),
            },
        });
        this.registerSmallSettlementForm('settlement/poker/SmallSettlement');
        this.registerBigSettlementForm('settlement/poker/BigSettlement');
    }

    public async enter(ticket: LegacySubgameTicket): Promise<void> {
        if (this.switching || this.inGame) return;
        const gameId = Number(ticket.gameId ?? 0);
        const gameName = String(ticket.gameName ?? '').trim();
        // 玩法归属只能使用服务端权威目录下发的 family。地区 gameId/简称会随
        // 运营发布扩展，若在公共房间判断这些值，新地区玩法必然再次污染公共层。
        const playFamily = String(ticket.playFamily ?? '').trim().toLowerCase().replace(/_/g, '-');
        console.info('[PdkRoomEntryContract]', {
            roomId: Number(ticket.roomId ?? ticket.roomID ?? 0),
            gameId,
            gameName,
            playFamily,
            playVersion: String(ticket.playVersion ?? ''),
            bundleName: String(ticket.bundleName ?? ''),
            sceneName: String(ticket.sceneName ?? ''),
            hasAuthorityRoute: Boolean(String(ticket.authorityRoute ?? '').trim()),
            hasGameTicket: Boolean(String(ticket.gameTicket ?? '').trim()),
        });
        // Catalog 的 familyCode 是“牌类:规则族”完整标识。这里只接受权威的 Poker
        // 跑得快族，不能丢掉牌类前缀，也不能用地区 gameId/简称猜测玩法归属。
        const isPaoDeKuaiFamily = playFamily === 'poker:pao-de-kuai' || playFamily === 'poker-pao-de-kuai';
        const admission = admitPdkCompatibilityTicket(ticket, isPdkBusinessCode);
        const compatibilityAdmission = admission.mode === 'compatibility';
        if (compatibilityAdmission) {
            assertLegacyCompatibilityTicket(ticket);
            console.warn('[PdkCompatibilityAdmission]', {
                mode: admission.mode,
                gameId,
                gameCode: admission.gameCode,
                roomId: Number(ticket.roomId ?? ticket.roomID ?? 0),
            });
        }
        if (!compatibilityAdmission && !isPaoDeKuaiFamily) {
            console.warn('[PdkRoomEntryContract] external-family', { playFamily, gameId, gameName });
            await this.prepareExternalHandoff(ticket, gameId, gameName.toLowerCase());
            return;
        }
        // Current production identities are lower-case region codes (for example
        // `chengdu2001`). Keep the authoritative catalog key unchanged; using
        // uppercase here made every valid recovery ticket fail the registry
        // lookup before the room socket was even opened.
        const gameCode = gameName.toLowerCase();
        if (admission.mode === 'rejected') {
            console.error('[PdkRoomEntryContract] invalid-business-code', { gameCode, gameId, gameName });
            await this.showMessage('跑得快业务编码无效，请刷新游戏目录后重试');
            return;
        }
        this.roomCapabilities = getGameCapabilities(gameCode);
        const roomId = Number(ticket.roomId ?? ticket.roomID ?? 0);
        if (!Number.isSafeInteger(roomId) || roomId <= 0) {
            await this.showMessage('房间数据无效，请重新进入');
            return;
        }
        const playVersion = String(ticket.playVersion ?? '').trim();
        const authorityRoute = String(ticket.authorityRoute ?? '').trim();
        const gameTicket = String(ticket.gameTicket ?? '').trim();
        if (!playVersion || !authorityRoute || !gameTicket) {
            console.error('[PdkRoomEntryContract] missing-credentials', {
                roomId, gameCode, playVersion, authorityRoutePresent: Boolean(authorityRoute),
                gameTicketPresent: Boolean(gameTicket),
            });
            await this.showMessage('房间连接凭据不完整，请重新创建或加入房间');
            return;
        }
        this.switching = true;
        this.terminalStateVersion = -1;
        this.dissolvedResultActive = false;
        this.sourceTicket = { ...ticket };
        const smallRoute = settlementTemplateResolver.resolve({
            gameId: gameCode,
            playFamily: ticket.playFamily,
            settlementType: 'SMALL',
            configuredTemplateId: ticket.smallSettleTemplate,
            playVersion,
        });
        const bigRoute = settlementTemplateResolver.resolve({
            gameId: gameCode,
            playFamily: ticket.playFamily,
            settlementType: 'BIG',
            configuredTemplateId: ticket.bigSettleTemplate,
            playVersion,
        });
        this.smallSettlementForm = `settlement/poker/${smallRoute.templateId}`;
        this.bigSettlementForm = `settlement/poker/${bigRoute.templateId}`;
        if (!smallRoute.isDefault) this.registerSmallSettlementForm(this.smallSettlementForm);
        if (!bigRoute.isDefault) this.registerBigSettlementForm(this.bigSettlementForm);
        try {
            // Decode the two mandatory room prefabs while the Game WebSocket is
            // connecting. They have no dependency on authoritative room data;
            // keeping them after connect/enter made CPU time add to network time.
            const roomFormsReady: Promise<unknown> = this.preloadRequiredRoomForms(roomId)
                .then(() => null)
                .catch((error: unknown) => error);
            const showRoomLayersWhenReady = async (): Promise<void> => {
                const preloadError = await roomFormsReady;
                if (preloadError) throw preloadError;
                await this.showRoomLayers();
            };
            let gameClient = createOwnedGameClient();
            this.gameClient = gameClient;
            gameClient.setWsTicket(gameTicket);
            gameClient.bindRoomAuthority(roomId, playVersion);
            try {
                await gameClient.connect(authorityRoute);
            } catch (firstConnectError: unknown) {
                // Game tickets are single-use. During a full-table fan-out, an old
                // recovery attempt can consume the ticket immediately before this
                // socket opens. Refresh only this player's committed membership and
                // retry once with a new client so other seats remain independent.
                gameClient.close();
                const refreshed = await this.refreshRoomConnectionWithRetry(roomId, 'AUTHORITY_TICKET_REFRESH');
                console.warn('[PdkRoomEntry] authority-ticket-refresh', {
                    roomId, playerId: Number(this.account.accountId ?? this.playerId),
                    reason: firstConnectError instanceof Error ? firstConnectError.message : String(firstConnectError),
                });
                gameClient = createOwnedGameClient();
                this.gameClient = gameClient;
                gameClient.setWsTicket(refreshed.gameTicket);
                gameClient.bindRoomAuthority(roomId, playVersion);
                await gameClient.connect(refreshed.authorityRoute || authorityRoute);
            }
            // Every seated member receives an independent ticket and connection. Once this
            // authority boundary succeeds, leave the club surface immediately for every
            // client; waiting until PDK_ROOM_FORM.onShow lets a slower prefab decode strand
            // an already-connected player visually in ClubMain while the last joiner enters.
            this.lobbyNode.active = false;
            console.info('[PdkRoomEntry] authority-connected', {
                roomId, playerId: Number(this.account.accountId ?? this.playerId), gameCode,
            });
            const authorityUserId = Number(this.account.accountId ?? this.playerId);
            let roomLayersPending: Promise<void> | null = null;
            let controllersReady = false;
            const runtime = new PdkRuntime(gameClient, {
                // Compatibility admission is deliberately allowed to retain
                // the historical wire code. It is never a current catalog
                // identity; the adapter gate above is the only path that can
                // reach this cast.
                gameCode: gameCode as PdkBusinessCode,
                playerId: Number.isSafeInteger(authorityUserId) && authorityUserId > 0 ? authorityUserId : this.playerId,
                isActualGameScene: () => this.inGame,
                // The migrated runtime can announce room readiness from its
                // constructor path. Do not show cached forms until their new
                // room controllers exist, otherwise onCreate/onShow binds the
                // previous (or no) controller and avatar social effects vanish.
                onRoomReady: () => {
                    if (controllersReady) {
                        roomLayersPending ??= showRoomLayersWhenReady();
                    }
                },
                onEvent: (event, body) => {
                    if (this.disposed) return;
                    if (event === 'CommonPdk_DissolveRoom') {
                        const terminal = body && typeof body === 'object' ? body as Record<string, unknown> : {};
                        const stateVersion = Number(terminal.stateVersion ?? -1);
                        if (stateVersion >= 0 && this.terminalStateVersion >= 0 && stateVersion <= this.terminalStateVersion) return;
                        this.terminalStateVersion = stateVersion >= 0 ? stateVersion : Number.MAX_SAFE_INTEGER;
                        if (this.dissolveAdapter) this.dissolveAdapter.notifyTerminal(body);
                        else this.requestLeave('pdk-room-dissolved');
                        return;
                    }
                    if (this.dissolvedResultActive) return;
                    this.playController?.onEvent(event, body);
                    const phasePacket = body && typeof body === 'object'
                        ? body as Record<string, unknown> : undefined;
                    const phaseChangedToPlaying = event === 'CommonPdk_AuthoritativePhaseChanged'
                        && String(phasePacket?.to ?? '').toUpperCase() === 'PLAYING';
                    if (event === 'CommonPdkSetStart' || phaseChangedToPlaying) {
                        // A reconnect or an already-acknowledged Continue can leave a cached
                        // settlement form mounted while Authority has started the next round.
                        // The playing boundary owns the screen and must release that modal mask.
                        this.settlementPresentationGeneration += 1;
                        this.settlementPendingKey = '';
                        this.commonRoomHistory.requestClose();
                    }
                    if (event === 'CommonPdkSetEnd') {
                        const setEnd = body && typeof body === 'object' ? body as Record<string, unknown>
                            : runtime.getRoomSet().GetRoomSetProperty('setEnd');
                        void this.showSettlementAfterPresentation(false, setEnd).catch((error: unknown) => {
                            console.error('[PdkSwitchCoordinator] 小结算展示失败', error);
                            void this.showMessage('小结算打开失败，请重试');
                        });
                    }
                    if (event === 'CommonPdk_PosContinueGame') {
                        this.settlementPresentationGeneration += 1;
                        this.commonRoomHistory.requestClose();
                        const current = runtime.getRoomSet().GetRoomSetInfo() ?? {};
                        const phase = String(current.authorityPhase ?? '').toUpperCase();
                        // A timely continue acknowledgement clears the completed
                        // round immediately. A delayed legacy acknowledgement may
                        // arrive after the next deal and must not erase that hand.
                        const presentationMutation = phase === 'COMPETE_DEALER' || phase === 'PLAYING'
                            ? 'SKIP_ACTIVE_ROUND' : 'CLEAR_COMPLETED_ROUND';
                        if (presentationMutation === 'CLEAR_COMPLETED_ROUND') {
                            this.playController?.clearCompletedRound();
                        }
                        console.info('[CommonRoomContinueAck]', {
                            roomId: Number(runtime.getRoom().GetRoomProperty('key') ?? 0),
                            stateVersion: Number(runtime.getRoom().GetRoomProperty('stateVersion') ?? -1),
                            operationId: String((current.operationDeadline as Record<string, unknown> | undefined)?.operationId ?? ''),
                            phase,
                            presentationMutation,
                        });
                    }
                    if (event === 'CommonPdk_StartVoteDissolve') {
                        if (!this.roomCapabilities.supportsDissolve) return;
                        this.dissolveAdapter?.notifyStartVote();
                    }
                    if (event === 'CommonPdk_DissolveVoteRejected') {
                        if (!this.roomCapabilities.supportsDissolve) return;
                        const rejected = body && typeof body === 'object'
                            ? body as { rejectedSeat?: number } : {};
                        this.dissolveAdapter?.notifyRejected(rejected.rejectedSeat);
                    }
                    if (event === 'PosDealVote') {
                        if (!this.roomCapabilities.supportsDissolve) return;
                        this.dissolveAdapter?.notifyVote();
                    }
                    if (event === 'RoomEnd') {
                        const latest = runtime.getRoomSet().GetRoomSetProperty('setEnd');
                        const terminal = body && typeof body === 'object' ? body as Record<string, unknown> : {};
                        void this.showSettlementAfterPresentation(false, { ...latest, ...terminal, matchFinished: true });
                    }
                    this.lobbyNode.emit('common-pdk-event', { event, body });
                },
                onMessage: (message) => { void this.showMessage(message); },
                // Runtime exits can race Hall recovery. Always use the guarded
                // path so a transient Hall failure cannot become an unhandled
                // rejection and open Creator's full-screen Error surface.
                onExit: reason => {
                    if (!this.dissolvedResultActive && this.terminalStateVersion < 0) {
                        this.requestLeave(reason === 'waiting-room-expired' ? reason : 'room-not-found');
                    }
                },
            });
            this.runtime = runtime;
            let play!: PdkPlayController;
            play = new PdkPlayController(
                runtime,
                (reason) => this.requestLeave(reason),
                (message) => { void this.showMessage(message); },
                this.roomCapabilities,
                ticket.entryOrigin === 'UNION' || Number(ticket.unionId ?? ticket.returnContext?.unionId ?? 0) > 0,
                ticket.ruleSnapshot,
                ticket.ruleFields,
                (active) => this.syncAutoPlay(active),
                (targetSeat) => { void this.openCardSelection(targetSeat); },
                (targetSeat) => { void this.openDealQuality(targetSeat); },
                runtime.getGameCode() === PDK_BUSINESS_CODES.LIANGSHAN
                    ? new Liangshan2003PlayedCardFlow() : undefined,
            );
            this.playController = play;
            this.resultController = new PdkResultController(
                runtime,
                this.forms,
                (reason) => this.requestLeave(reason),
                () => this.shareController?.shareLink(),
                this.smallSettlementForm,
                this.bigSettlementForm,
                (message) => { void this.showMessage(message); },
                this.currentReplayCode,
                this.settlementHistory,
                () => this.playController?.clearCompletedRound(),
            );
            if (this.roomCapabilities.supportsDissolve) this.commonDissolvePort();
            this.shareController = new PdkShareController(runtime, (request) => {
                this.lobbyNode.emit('legacy-share-request', request);
            });
            this.recordController = new PdkRecordController(
                runtime,
                (reason) => this.requestLeave(reason),
                (message) => { void this.showMessage(message); },
                this.shareController,
                () => this.shareController?.shareLink(),
                () => this.forms.close(this.bigSettlementForm),
            );
            if (this.commonRoomHeadPort) {
                this.resultController.setCommonRoomPorts(
                    this.commonRoomHeadPort,
                    () => this.commonRoomHistory.requestClose(),
                );
                this.recordController.setCommonRoomHeadPort(this.commonRoomHeadPort);
            }
            controllersReady = true;
            this.inGame = true;
            await runtime.enterRoom(roomId);
            await (roomLayersPending ??= showRoomLayersWhenReady());
            this.lobbyNode.emit('common-pdk-room-ready', {
                ticket, room: runtime.getRoom().GetRoomDataInfo(),
            });
            // The room's connected, painted base UI is the interaction barrier.
            // Optional panels and settlement assets warm only after that barrier;
            // putting their serial decode work before connect/show delayed every
            // lobby and club desk click by several seconds.
            globalThis.setTimeout(() => { void this.preloadDeferredRoomForms(gameCode, ticket.playFamily); }, 0);
        } catch (error: unknown) {
            this.inGame = false;
            this.sourceTicket = null;
            // The visual boundary above is optimistic only after authority connection. Any
            // later initialization failure must reveal the Hall again before recovery feedback.
            this.lobbyNode.active = true;
            console.error('[PdkRoomEntryFailed]', {
                roomId,
                playerId: Number(this.account.accountId ?? this.playerId),
                gameCode,
                playVersion,
                reason: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
            }, error);
            let message = this.roomEntryFailureMessage(error);
            try {
                await this.recoverHall();
            } catch (recoveryError: unknown) {
                const normalizedRecovery = this.roomEntryFailureMessage(recoveryError);
                const detail = normalizedRecovery === '进入游戏失败' ? '大厅恢复失败' : normalizedRecovery;
                message = `${message}；${detail}`;
            }
            await this.showMessage(message);
            throw error;
        } finally {
            this.switching = false;
        }
    }

    private async showRoomLayers(): Promise<void> {
        const roomForm = await this.forms.show(PDK_ROOM_FORM);
        if (roomForm) {
            this.markGameplayRoomRoot(roomForm.node);
            // Explicit post-show binding closes both cached-form and asynchronous
            // preload races; lifecycle callbacks alone may have run before the
            // current room controller was assigned.
            this.playController?.onCreate(roomForm);
            this.playController?.onShow();
        }
        await this.playController?.waitForInitialPresentation();
    }

    /**
     * The gameplay form and the shared CommonRoom are siblings on Canvas.
     * Older PDK prefabs used the generic root name `CommonRoom`, which made
     * the shared shell mount resolver reuse the gameplay form as its own root.
     * Keep the PDK form name unique at runtime; this is a runtime identity
     * fix and does not alter the authored prefab or any Common asset.
     */
    private markGameplayRoomRoot(node: Node): void {
        if (!node?.isValid) return;
        this.gameplayRoomRoot = node;
        if (isLegacyCompatibilityTicket(this.sourceTicket)) {
            assertLegacyCompatibilityTicket(this.sourceTicket);
            markLegacyGameplayRoomRoot(node, this.sourceTicket);
            cleanLegacyCommonRoomShell(this.sourceTicket);
            return;
        }
        // Current production rooms keep the authored gameplay identity. Any
        // shell repair here would reintroduce the old PDK-owned CommonRoom path.
        if (this.sourceTicket) {
            console.info('[PdkRoomRootIdentity]', JSON.stringify({
                action: 'production-path-no-shell-repair',
                gameplayRoot: node.name,
                roomId: Number(this.sourceTicket.roomId ?? this.sourceTicket.roomID ?? 0),
            }));
        }
        return;
    }

    /** A cold Safari preview can fail one bundle request while the next request succeeds. */
    private async preloadRequiredRoomForms(roomId: number): Promise<void> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
                await Promise.all([
                    this.forms.preload(PDK_ROOM_FORM),
                ]);
                if (attempt > 1) console.info('[PdkRoomLoadRecovered]', {
                    stage: 'REQUIRED_ROOM_FORMS', roomId, attempt,
                });
                return;
            } catch (error: unknown) {
                lastError = error;
                console.warn('[PdkRoomLoadRetry]', {
                    stage: 'REQUIRED_ROOM_FORMS', roomId, attempt,
                    reason: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
                }, error);
                if (attempt < 2) await this.roomLoadRetryDelay();
            }
        }
        throw lastError;
    }

    private async refreshRoomConnectionWithRetry(
        roomId: number,
        stage: string,
    ): Promise<HallRoomConnectionTicket> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= 2; attempt += 1) {
            try {
                const ticket = await this.refreshRoomConnection(roomId);
                if (attempt > 1) console.info('[PdkRoomLoadRecovered]', { stage, roomId, attempt });
                return ticket;
            } catch (error: unknown) {
                lastError = error;
                console.warn('[PdkRoomLoadRetry]', {
                    stage, roomId, attempt,
                    reason: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
                }, error);
                if (attempt < 2) await this.roomLoadRetryDelay();
            }
        }
        throw lastError;
    }

    private roomLoadRetryDelay(): Promise<void> {
        return new Promise<void>((resolve) => globalThis.setTimeout(resolve, 300));
    }

    private roomEntryFailureMessage(error: unknown): string {
        const message = error instanceof Error ? error.message.trim() : '';
        if (/load failed|failed to fetch|network(?:error| request failed)|fetch failed|aborterror/i.test(message)) {
            return '房间资源或网络加载失败，请重新进入房间';
        }
        return message || '进入游戏失败';
    }

    private async preloadDeferredRoomForms(gameCode: string, playFamily: string | undefined): Promise<void> {
        if (this.disposed || !this.inGame) return;
        try {
            settlementBundlePreloader.preloadForGame(gameCode, playFamily);
            await settlementBundlePreloader.preload('Poker');
            for (const form of [
                this.smallSettlementForm,
                this.bigSettlementForm,
                POKER_CARD_SELECTION_FORM,
                DEAL_QUALITY_FORM,
            ]) {
                if (this.disposed || !this.inGame) return;
                await this.forms.preload(form);
                // Yield between decodes so background warming cannot monopolize
                // the first interactive room frames.
                await new Promise<void>(resolve => globalThis.setTimeout(resolve, 0));
            }
        } catch (error: unknown) {
            console.warn('[PdkRoomWarmup] deferred preload failed', error);
        }
    }

    private registerSmallSettlementForm(formPath: string): void {
        this.forms.register(formPath, {
            zOrder: 24,
            lifecycle: {
                onCreate: (form) => this.resultController?.onCreate(form),
                onShow: (form, setEnd) => {
                    // The settlement prefab may be preloaded before the room controller exists.
                    // Rebind idempotently at show time so a cached form cannot expose an inert
                    // Continue button owned by the missing preload-time controller.
                    this.resultController?.onCreate(form);
                    this.resultController?.onShow(setEnd);
                },
                onClose: () => this.resultController?.onClose(),
                onDestroy: () => this.resultController?.destroy(),
            },
        });
    }

    private registerBigSettlementForm(formPath: string): void {
        this.forms.register(formPath, {
            zOrder: 25,
            lifecycle: {
                onCreate: (form) => this.recordController?.onCreate(form),
                onShow: (form, roomEnd) => {
                    // The settlement prefab may be preloaded before a room controller exists.
                    // Bind idempotently at show time so cached forms always receive live handlers.
                    this.recordController?.onCreate(form);
                    const result = roomEnd && typeof roomEnd === 'object'
                        ? roomEnd as Record<string, unknown> : undefined;
                    const latest = result?.dissolved === true && this.runtime
                        ? this.runtime.dissolvedFinalSettlement(Number(result.roomId)) : null;
                    this.recordController?.onShow(form, latest ?? roomEnd);
                },
                onDestroy: () => this.recordController?.destroy(),
            },
        });
    }

    public async enterReplay(playBackCode: string): Promise<void> {
        if (this.switching || this.inGame || !playBackCode) return;
        await this.showMessage('历史回放仅通过大厅战绩接口加载，不再建立旧游戏服会话');
    }

    private requestLeave(reason: string): void {
        void this.leave(reason).catch((error: unknown) => {
            const roomId = Number(this.sourceTicket?.roomId ?? this.sourceTicket?.roomID ?? 0);
            console.error('[AooRoomExit] navigation_failed', {
                reason,
                roomId: Number.isSafeInteger(roomId) && roomId > 0 ? roomId : undefined,
                message: error instanceof Error ? error.message : String(error),
            });
            void this.showMessage(error instanceof Error ? error.message : '退出房间失败，请重试');
        });
    }

    private async presentDissolvedFinalSettlement(result: unknown): Promise<boolean> {
        const marker = result && typeof result === 'object' ? result as Record<string, unknown> : {};
        const roomId = Number(marker.roomId ?? this.sourceTicket?.roomId ?? this.sourceTicket?.roomID);
        const runtime = this.runtime;
        if (!runtime || !Number.isSafeInteger(roomId) || roomId <= 0) throw new Error('房间大结算的权威数据未就绪');
        const payload = runtime.dissolvedFinalSettlement(roomId);
        if (!payload) return false;
        this.dissolvedResultActive = true;
        this.settlementPresentationGeneration += 1;
        this.settlementPendingKey = '';
        this.commonRoomHistory.requestClose();
        this.forms.close(this.smallSettlementForm);
        this.forms.close(AUTO_PLAY_FORM);
        if (!await this.forms.show(this.bigSettlementForm, payload)) {
            throw new Error('房间已解散，大结算打开失败');
        }
        return true;
    }

    private async showSettlementAfterPresentation(finalSettlement: boolean, setEnd?: unknown): Promise<void> {
        if (this.dissolvedResultActive) return;
        let payload = setEnd && typeof setEnd === 'object' && !Array.isArray(setEnd)
            ? setEnd as Record<string, unknown> : {};
        payload = {
            ...payload,
            ruleSnapshot: payload.ruleSnapshot ?? this.sourceTicket?.ruleSnapshot,
            ruleFields: payload.ruleFields ?? this.sourceTicket?.ruleFields,
            // SetEnd/RoomEnd 的精简事件体不保证重复携带开房选项；结算展示必须
            // 回读当前权威房间快照，不能因事件字段缺省退回默认弹窗模式。
            ruleOptions: payload.ruleOptions ?? this.runtime?.getRoom().GetRoomConfig()?.ruleOptions,
            settlementPresentation: payload.settlementPresentation
                ?? this.runtime?.getRoom().GetRoomProperty('settlementPresentation')
                ?? this.runtime?.getRoom().GetRoomConfig()?.ruleOptions?.settlementPresentation,
        };
        // History belongs to the connected room session, not to the modal. Record
        // the terminal payload before de-duplication or presentation delays can
        // skip opening SmallSettlement for this round.
        this.resultController?.recordSettlement(payload);
        if (!finalSettlement) {
            this.lastSmallSettlementPayload = this.cloneSettlementPayload(payload);
            const roomId = Number(payload.roomId ?? this.runtime?.getRoom().GetRoomProperty('roomId')
                ?? this.runtime?.getRoom().GetRoomProperty('key') ?? 0);
            const roundNo = Number(payload.roundNo
                ?? this.runtime?.getRoomSet().GetRoomSetProperty('roundNo') ?? 0);
            if (roomId > 0 && roundNo > 0) {
                const entry = Object.freeze({
                    identity: `${roomId}:${roundNo}`,
                    payload: this.lastSmallSettlementPayload,
                });
                this.commonRoomHistory.record(entry);
            }
        }
        const roomId = Number(payload.roomId ?? this.runtime?.getRoom().GetRoomProperty('roomId')
            ?? this.runtime?.getRoom().GetRoomProperty('key') ?? 0);
        const stateVersion = Number(payload.stateVersion
            ?? this.runtime?.getRoom().GetRoomProperty('stateVersion') ?? -1);
        const roundNo = Number(payload.roundNo
            ?? this.runtime?.getRoomSet().GetRoomSetProperty('roundNo') ?? 0);
        const operationId = String(payload.operationId ?? '');
        // A round may publish several terminal snapshots with newer versions or
        // operation ids. They are the same settlement and must not repeatedly
        // restart the terminal-card hold for the same completed round.
        const key = `${roomId}:${roundNo}:${finalSettlement ? 'FINAL' : 'ROUND'}`;
        if (key === this.settlementPendingKey || key === this.settlementShownKey) return;
        const generation = ++this.settlementPresentationGeneration;
        this.settlementPendingKey = key;
        const receivedAt = Date.now();
        const staticRestore = Boolean(payload.staticRestore);
        const settlementPresentation = String(payload.settlementPresentation
            ?? (payload.ruleOptions as Record<string, unknown> | undefined)?.settlementPresentation
            ?? this.runtime?.getRoom().GetRoomProperty('settlementPresentation')
            ?? this.runtime?.getRoom().GetRoomConfig()?.ruleOptions?.settlementPresentation
            ?? '').toUpperCase();
        const matchFinished = Boolean(payload.matchFinished
            ?? this.runtime?.getRoom().GetRoomProperty('matchFinished'));
        console.info('[CommonRoomSettlement]', {
            stage: 'received', key, roomId, roundNo, stateVersion, operationId,
            phase: String(payload.authorityPhase ?? ''), finalSettlement, staticRestore,
            settlementPresentation,
        });
        try {
            const terminalHold = staticRestore
                ? Promise.resolve(true)
                : this.playController?.waitForTerminalCardHold(1500) ?? Promise.resolve(true);
            // FLOATING owns no modal. Its only visual boundary is the final hand
            // landing in Out_Card plus the product-defined 1.5-second hold. Do not
            // clear here: the accepted next-deal boundary clears the old round and
            // starts hand projection in one transaction, so scheduler jitter cannot
            // create a blank table between those two actions.
            if (settlementPresentation === 'FLOATING' && !matchFinished && !finalSettlement) {
                if (generation !== this.settlementPresentationGeneration || !this.inGame) return;
                await terminalHold;
                if (generation !== this.settlementPresentationGeneration || !this.inGame) return;
                this.settlementShownKey = key;
                return;
            }
            const terminalRoundStillCurrent = await terminalHold;
            if (!terminalRoundStillCurrent
                || generation !== this.settlementPresentationGeneration || !this.inGame) return;
            await (this.playController?.truncateRoundEndPresentation() ?? Promise.resolve());
            if (generation !== this.settlementPresentationGeneration || !this.inGame) return;
            // A delayed/reconnect settlement task can finish after both players have
            // continued and Authority has already dealt the next round. Never mount
            // the old modal over a live table.
            if (Number(this.runtime?.getRoom().GetRoomProperty('state') ?? 0) === 1) return;
            // The terminal snapshot already owns complete settlement data. Re-read
            // immediately before opening without inserting a presentation timer.
            const latestSetEnd = this.runtime?.getRoomSet().GetRoomSetProperty('setEnd');
            if (latestSetEnd && typeof latestSetEnd === 'object' && !Array.isArray(latestSetEnd)) {
                payload = { ...payload, ...latestSetEnd as Record<string, unknown> };
                this.resultController?.recordSettlement(payload);
                this.lastSmallSettlementPayload = this.cloneSettlementPayload(payload);
            }
            // The terminal round is still a completed round and must be visible as
            // roundLimit/roundLimit in SmallSettlement. BigSettlement is opened by
            // its summary button afterwards; skipping this screen leaves history at
            // 7/8 and makes the final hand appear unrecorded.
            payload = await this.withReplayCode(payload, roomId, roundNo);
            if (generation !== this.settlementPresentationGeneration || !this.inGame) return;
            // Node cleanup is synchronous at method entry. Start it in the same
            // already-completed terminal hold that mounts the modal, while regional
            // animation drains remain detached from the settlement screen.
            // Common owns the shared settlement window lifecycle. Gameplay only
            // records the latest payload and requests the Common presentation.
            this.lastSmallSettlementPayload = this.cloneSettlementPayload(payload);
            this.commonRoomHistory.requestOpen('terminal');
            if (generation !== this.settlementPresentationGeneration || !this.inGame) return;
            this.settlementShownKey = key;
            this.settlementOpenCount += 1;
            console.info('[CommonRoomSettlement]', {
                stage: 'opened', key, roomId, roundNo, stateVersion, operationId,
                finalSettlement, staticRestore, delayMs: Date.now() - receivedAt,
                openCount: this.settlementOpenCount,
            });
        } finally {
            if (this.settlementPendingKey === key) this.settlementPendingKey = '';
        }
    }

    private async withReplayCode(payload: Record<string, unknown>, roomId: number,
                                 roundNo: number): Promise<Record<string, unknown>> {
        const direct = String(payload.replayCode ?? '');
        if (/^(?:\d{6}|\d{7}|\d{8}|\d{11})$/.test(direct)) return payload;
        const setId = Math.max(0, roundNo - 1);
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                const code = await this.currentReplayCode(roomId, setId);
                if (/^(?:\d{6}|\d{7}|\d{8}|\d{11})$/.test(code)) {
                    return { ...payload, replayCode: code, replaySetId: setId };
                }
            } catch (error: unknown) { lastError = error; }
            if (attempt < 2) await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 120));
        }
        // Settlement is authoritative even when the replay manifest is generated later or its
        // lookup is temporarily unavailable. Open the result first; ResultController continues
        // resolving the same round code and only enables sharing after a valid code arrives.
        console.warn('[CommonRoomSettlement] replay code unavailable', {
            roomId, roundNo, setId, staticRestore: payload.staticRestore === true,
            reason: lastError instanceof Error ? lastError.message : 'invalid-or-empty-code',
        });
        return { ...payload, replayCode: '', replaySetId: setId };
    }

    private cloneSettlementPayload(payload: Record<string, unknown>): Record<string, unknown> {
        if (typeof globalThis.structuredClone === 'function') {
            return globalThis.structuredClone(payload) as Record<string, unknown>;
        }
        return JSON.parse(JSON.stringify(payload)) as Record<string, unknown>;
    }

    public async leave(reason = 'user-exit'): Promise<void> {
        if (this.leavePending) return this.leavePending;
        if (this.disposed || this.switching) return;
        // Start retention before any leave request or form cleanup can mutate the room frame.
        const transition = presentationTransition.begin({
            name: 'game-return-lobby', message: '正在返回大厅...', progress: 0,
            progressKind: 'STAGE', showAfterMs: 0, showDuringProgress: false,
            retainCurrentFrame: true, timeoutMs: 15_000,
        });
        const retainedPresentation = transition.retainCurrentPresentation();
        const pending = this.performLeave(reason, transition, retainedPresentation);
        this.leavePending = pending;
        try {
            await pending;
        } catch (error: unknown) {
            transition.cancel();
            throw error;
        } finally {
            if (this.leavePending === pending) this.leavePending = null;
        }
    }

    private async performLeave(reason: string, transition: PresentationTransition, retainedPresentation: Promise<void>): Promise<void> {
        this.roomUiGeneration += 1;
        this.settlementPresentationGeneration += 1;
        this.settlementPendingKey = '';
        this.switching = true;
        const source = this.sourceTicket;
        const roomId = Number(source?.roomId ?? source?.roomID ?? 0);
        const authorityAlreadyExited = reason === 'authority-left' || reason === 'pdk-room-dissolved'
            || reason === 'waiting-room-expired';
        console.info('[AooRoomExit] begin', { reason, roomId, authorityAlreadyExited });
        if (Number.isSafeInteger(roomId) && roomId > 0) {
            try {
                // Hall owns the canonical room lifecycle and verifies the active-room state
                // after the mutation. When Authority has already reported that the room is
                // gone, another Hall leave can only race the removed route. A state lookup that
                // reports room-not-found is different: Hall may still contain the membership,
                // so its idempotent leave boundary must reconcile that stale row before lobby.
                if (!authorityAlreadyExited) await this.leaveRoom(roomId);
                this.onExplicitLeave();
            } catch (error: unknown) {
                this.switching = false;
                throw error;
            }
        }
        // Retaining the old frame can overlap Hall confirmation, but teardown
        // can happen only after both are complete.
        await retainedPresentation;
        let recoveryError: unknown = null;
        try {
            try {
                // SceneRouter owns the destination Hall login. A page-restored
                // room has no live Hall transport here, so waiting on a request
                // through that retired client only adds a full network timeout.
                await this.recoverHall(false);
            } catch (error: unknown) {
                recoveryError = error;
            }
        } finally {
            this.inGame = false;
            // Close every room-owned overlay before announcing navigation. The
            // launcher handles that announcement synchronously and may destroy
            // this manager before leave() unwinds.
            this.forms.onBeforeExitScene(true);
            this.lobbyNode.active = true;
            this.sourceTicket = null;
            this.lobbyNode.emit('subgame-returned', {
                reason,
                // Deliver terminal feedback through the destination startup
                // channel so room-overlay cleanup cannot erase it mid-transition.
                startupMessage: reason === 'pdk-room-dissolved' ? '房间已解散' : undefined,
                presentationTransition: transition,
                source,
                entryOrigin: source?.entryOrigin ?? (source?.unionId ? 'UNION' : source?.clubId || source?.fromClub ? 'CLUB' : 'GAME_LOBBY'),
                returnContext: source?.returnContext ?? { clubId: source?.clubId, unionId: source?.unionId },
                fromClub: source?.entryOrigin === 'CLUB' || source?.entryOrigin === 'UNION' || Boolean(source?.fromClub),
                hallRecovered: recoveryError === null,
                recoveryError: recoveryError instanceof Error ? recoveryError.message : recoveryError ? String(recoveryError) : '',
            });
            this.switching = false;
        }
        // Recovery failure is carried by subgame-returned. At this point the
        // navigation owner may already have destroyed every room form.
    }

    public destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        this.roomUiGeneration += 1;
        this.settlementPresentationGeneration += 1;
        this.settlementPendingKey = '';
        this.externalSwitchGeneration += 1;
        this.autoPlayVisible = false;
        this.unbindAutoPlay();
        this.forms.close(AUTO_PLAY_FORM);
        this.runtime?.destroy();
        this.runtime = null;
        this.playController?.destroy();
        this.playController = null;
        this.gameplayRoomRoot = null;
        this.resultController?.destroy();
        this.resultController = null;
        this.dissolveAdapter?.destroy();
        this.dissolveAdapter = null;
        this.recordController?.destroy();
        this.recordController = null;
        this.shareController = null;
        this.commonRoomHistory.clear();
        this.gameClient?.close();
        this.gameClient = null;
        this.sourceTicket = null;
        this.leavePending = null;
    }

    private async recoverHall(reconnect = true): Promise<void> {
        const game = this.gameClient;
        this.autoPlayVisible = false;
        this.forms.close(AUTO_PLAY_FORM);
        this.runtime?.destroy();
        this.runtime = null;
        this.playController?.destroy();
        this.playController = null;
        this.gameplayRoomRoot = null;
        this.resultController?.destroy();
        this.resultController = null;
        this.dissolveAdapter?.destroy();
        this.dissolveAdapter = null;
        this.recordController?.destroy();
        this.recordController = null;
        this.commonRoomHistory.clear();
        // Hall recovery is a fresh session transition. The room-scoped socket
        // must never request the retired C1110 handoff through hall.dispatch;
        // use the Account service's one-time wsTicket issuer instead.
        game?.close();
        this.gameClient = null;
        if (reconnect && !this.hallClient.isConnected()) {
            await this.hallClient.request('gateway.heartbeat', { clientTime: Date.now() });
        }
    }

    private gatewayEndpoint(): string {
        return resolveRuntimeEndpoints().hallWebSocketUrl;
    }

    private async prepareExternalHandoff(
        ticket: LegacySubgameTicket,
        gameId: number,
        gameName: string,
    ): Promise<void> {
        if (this.switching) return;
        if (!Number.isSafeInteger(gameId) || gameId < 0 || !gameName) {
            await this.showMessage('玩法数据无效，请重新进入');
            return;
        }
        this.switching = true;
        const generation = ++this.externalSwitchGeneration;
        try {
            const server = await this.hallClient.request<GameServerInfo>('room.CBaseGameTypeUrl', { gametype: gameId });
            if (generation !== this.externalSwitchGeneration) return;
            if (server.isStart === false) throw new Error('游戏维护中，请稍后重试');
            const roomId = Number(ticket.roomId ?? ticket.roomID ?? 0);
            if (!Number.isSafeInteger(roomId) || roomId <= 0) throw new Error('房间数据无效，请重新进入');
            const gameToken = (await this.refreshRoomConnection(roomId)).gameTicket;
            if (generation !== this.externalSwitchGeneration) return;
            let consumed = false;
            const consume = (): boolean => {
                if (consumed || generation !== this.externalSwitchGeneration) return false;
                consumed = true;
                return true;
            };
            const cancel = (): void => {
                if (consumed || generation !== this.externalSwitchGeneration) return;
                this.externalSwitchGeneration += 1;
                this.switching = false;
            };
            const handoff: LegacyExternalSubgameHandoff = {
                ...ticket,
                gameId,
                gameName,
                gameServerUrl: this.gatewayEndpoint(),
                gameToken,
                consume,
                cancel,
            };
            this.lobbyNode.emit(ticket.playBackCode ? 'authoritative-replay-handoff' : 'authoritative-subgame-handoff', handoff);
        } catch (error: unknown) {
            if (generation === this.externalSwitchGeneration) {
                await this.showMessage(error instanceof Error ? error.message : '进入游戏失败');
            }
        } finally {
            if (generation === this.externalSwitchGeneration) this.switching = false;
        }
    }

    private async openCardSelection(targetSeat: number): Promise<void> {
        const runtime = this.runtime;
        if (!runtime || !this.inGame) return;
        const player = runtime.getRoomPosManager().GetUserInfoByPos(targetSeat) as Record<string, unknown> | undefined;
        const targetUserId = Number(player?.pid ?? 0);
        if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
            await this.showMessage('该座位当前没有玩家');
            return;
        }
        const ruleOptions = runtime.getRoom().GetRoomConfig()?.ruleOptions;
        if (!ruleOptions || typeof ruleOptions !== 'object' || Array.isArray(ruleOptions)) {
            await this.showMessage('当前玩法牌堆配置缺失');
            return;
        }
        const deckCards = (ruleOptions as Record<string, unknown>).deckCards;
        if (!Array.isArray(deckCards)) {
            await this.showMessage('当前玩法牌堆配置缺失');
            return;
        }
        const handLimit = Number((ruleOptions as Record<string, unknown>).cardsPerPlayer);
        if (!Number.isInteger(handLimit) || handLimit <= 0 || handLimit > deckCards.length) {
            await this.showMessage('当前玩法权威手牌数量无效');
            return;
        }
        const configured = this.cardSelectionBySeat(runtime.getRoom().GetRoomProperty('selectedInitialHands'));
        const selectedCards = configured.get(targetSeat) ?? [];
        const unavailableCards = [...configured.entries()]
            .filter(([seat]) => seat !== targetSeat)
            .flatMap(([, cards]) => cards);
        await this.forms.show(POKER_CARD_SELECTION_FORM, {
            gameCode: runtime.getGameCode(), targetUserId, targetSeat,
            // PDK 属于整局一次发完类，因此不显示 CurrentRound / NextRound。
            dealFlow: 'DEAL_ONCE', deckCards: deckCards.map(Number), handLimit,
            selectedCards, unavailableCards,
        });
    }

    private async openDealQuality(targetSeat: number): Promise<void> {
        const runtime = this.runtime;
        if (!runtime || !this.inGame) return;
        const player = runtime.getRoomPosManager().GetUserInfoByPos(targetSeat) as Record<string, unknown> | undefined;
        const targetUserId = Number(player?.pid ?? 0);
        if (!Number.isSafeInteger(targetUserId) || targetUserId <= 0) {
            await this.showMessage('该座位当前没有玩家');
            return;
        }
        console.info('[DealQuality] opening', {
            roomId: Number(runtime.getRoomManager().GetEnterRoomID()),
            playerId: targetUserId,
            targetSeat,
        });
        try {
            await this.forms.show(DEAL_QUALITY_FORM, { targetUserId, targetSeat });
        } catch (error: unknown) {
            console.error('[DealQuality] open failed', {
                roomId: Number(runtime.getRoomManager().GetEnterRoomID()),
                playerId: targetUserId,
                targetSeat,
                error,
            });
            await this.showMessage(error instanceof Error ? error.message : '牌质调整界面打开失败');
        }
    }

    private bindCardSelectionForm(form: LegacyForm): void {
        if (this.cardSelectionRoot === form.node) return;
        this.unbindCardSelectionForm();
        this.cardSelectionRoot = form.node;
        form.node.on('poker-card-selection-submit', this.onCardSelectionSubmit, this);
        form.node.on('poker-card-selection-close', this.onCardSelectionClose, this);
        form.node.on('poker-card-selection-limit', this.onCardSelectionLimit, this);
    }

    private showCardSelectionForm(form: LegacyForm, context: unknown): void {
        this.bindCardSelectionForm(form);
        if (!context || typeof context !== 'object' || Array.isArray(context)) {
            throw new Error('扑克选牌上下文缺失');
        }
        const presenter = form.node.getComponent(Poker_Deck_Presenter);
        if (!presenter) throw new Error('PokerTest 缺少 Poker_Deck_Presenter');
        presenter.configure(context as Parameters<Poker_Deck_Presenter['configure']>[0]);
    }

    private unbindCardSelectionForm(): void {
        this.cardSelectionRoot?.off('poker-card-selection-submit', this.onCardSelectionSubmit, this);
        this.cardSelectionRoot?.off('poker-card-selection-close', this.onCardSelectionClose, this);
        this.cardSelectionRoot?.off('poker-card-selection-limit', this.onCardSelectionLimit, this);
        this.cardSelectionRoot = null;
    }

    private bindDealQualityForm(form: LegacyForm): void {
        if (this.dealQualityRoot === form.node && this.dealQualityButtons.length > 0) return;
        this.unbindDealQualityForm();
        this.dealQualityRoot = form.node;
        for (const name of ['Btn_Add', 'Btn_Subtract', 'Btn_Close']) {
            const node = form.node.getChildByName(name);
            if (!node?.getComponent(Button)) {
                console.error('[DealQuality] button binding failed', { name, reason: 'Button component missing' });
                continue;
            }
            node.on(Button.EventType.CLICK,
                name === 'Btn_Close' ? this.onDealQualityClose : this.onDealQualityAction, this);
            this.dealQualityButtons.push(node);
        }
        if (this.dealQualityButtons.length === 0) throw new Error('AddSubtract 没有可用按钮');
    }

    private unbindDealQualityForm(): void {
        for (const node of this.dealQualityButtons) {
            node.off(Button.EventType.CLICK, this.onDealQualityAction, this);
            node.off(Button.EventType.CLICK, this.onDealQualityClose, this);
        }
        this.dealQualityButtons = [];
        this.dealQualityRoot = null;
    }

    private async submitCardSelection(detail: PokerDeckSelectionSubmit): Promise<void> {
        const runtime = this.runtime;
        if (!runtime || !this.inGame) return;
        if (this.cardSelectionSubmitPending) return;
        this.cardSelectionSubmitPending = true;
        const roomId = Number(runtime.getRoomManager().GetEnterRoomID());
        console.info('[PokerCardSelection] submit', {
            roomId, gameCode: detail.gameCode, targetUserId: detail.targetUserId,
            targetSeat: detail.targetSeat, dealStage: detail.dealStage, cardCount: detail.cards.length,
        });
        try {
            await runtime.action(`cardSelection:${detail.targetSeat}`, `poker.${runtime.getGameCode()}.dispatch`, {
                action: 'selectCards',
                payload: {
                    roomId, targetUserId: detail.targetUserId, targetSeat: detail.targetSeat,
                    dealStage: detail.dealStage,
                    // Confirm submits the complete local selection once. REPLACE
                    // keeps repeated confirmations idempotent and supports clearing.
                    selectionMode: 'REPLACE',
                    cards: [...detail.cards],
                },
            });
            this.forms.closeAfterPointer(POKER_CARD_SELECTION_FORM);
            await this.showMessage('OK了');
        } catch (error: unknown) {
            console.error('[PokerCardSelection] submit failed', {
                roomId, targetUserId: detail.targetUserId, targetSeat: detail.targetSeat, error,
            });
            await this.showMessage(error instanceof Error ? error.message : '选牌设置失败');
        } finally {
            this.cardSelectionSubmitPending = false;
        }
    }

    private cardSelectionBySeat(raw: unknown): Map<number, number[]> {
        const result = new Map<number, number[]>();
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
        for (const [seatText, cards] of Object.entries(raw as Record<string, unknown>)) {
            const seat = Number(seatText);
            if (!Number.isInteger(seat) || seat < 0 || !Array.isArray(cards)) continue;
            const unique = [...new Set(cards.map(Number).filter(Number.isInteger))];
            result.set(seat, unique);
        }
        return result;
    }

    private async showMessage(message: string): Promise<void> {
        await this.forms.show('UIMessage_Drift', null, null, message);
    }
}
