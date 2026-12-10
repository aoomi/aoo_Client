import { assetManager, AudioClip, AudioSource, instantiate, Node, Prefab, SpriteAtlas, sp } from 'cc';
import type { XqpSquareHeadArt } from '../../../../Common/Code/UI/CommonHeadController';
import type { LegacySubgameTicket } from '../../../../Common/Code/Runtime/subgame/AuthoritativeSubgameHandoff';
import { createOwnedGameClient } from '../../../../Common/Code/Runtime/network/ConnectionOwnership';
import { WebSocketOpenError } from '../../../../Common/Code/Runtime/network/LegacyWebSocketClient';
import { ProtocolClient } from '../../../../Common/Code/Runtime/network/ProtocolClient';
import type {
    CommonRoomFeaturePorts,
    CommonRoomMountedView,
    GameRuntimeEntry,
} from '../../../Common/Code/Runtime/GameRuntimeEntry';
import { legacyLocalDataStore } from '../../../../Common/Code/Runtime/core/LegacyLocalDataStore';
import type { CommonRoomSeatSlot } from '../../../../Common/Code/Runtime/state/SeatPerspective';
import type { CommonRoomVoiceCapture } from '../../../Common/Code/Room/CommonRoomVoiceController';
import { RoomSettlementHistoryFeed, type RoomSettlementHistoryEntry } from '../../../Common/Code/Room/RoomSettlementHistory';
import {
    Chengdu1001SmallSettlementAdapter,
    type Chengdu1001RoundSettlementData,
} from './Chengdu1001SmallSettlementAdapter';
import {
    Chengdu1001BigSettlementAdapter,
    type Chengdu1001BigSettlementData,
} from './Chengdu1001BigSettlementAdapter';
import { Chengdu1001RoomView, type Chengdu1001GangCandidate, type Chengdu1001RoomSnapshot } from './Chengdu1001RoomView';
import { Chengdu1001ProtocolAdapter } from './Chengdu1001ProtocolAdapter';
import { Chengdu1001RuleAdapter } from './Chengdu1001RuleAdapter';
import { Chengdu1001DissolveAdapter } from './Chengdu1001DissolveAdapter';
import { Chengdu1001TileArt } from './Chengdu1001TileArt';

// Creator assigns these nested Common assets to the parent Mahjong bundle.
const BUNDLE = 'games-mahjong';
const MAHJONG_ROOM_PRESENTATION = 'Common/Prefab/MJ_CommonRoom_2D';
const TILE_ATLAS = 'Common/Atlas/CDXZ_JDZ2D/mjAtlas';
const SMALL_SETTLEMENT = 'Common/Prefab/SmallSettlement';
const BIG_SETTLEMENT = 'Common/Prefab/BigSettlement_0';
const XQP_AUDIO = 'Chengdu1001/Reference/NewClient/Audio';
const XQP_CHAT_DURATION_MS = [3422, 1829, 2429, 2142, 1933, 3030, 2351, 2664] as const;
const XQP_CHAT_PRESETS = [
    '个又断网咯哟，你的网喃个囔个差哟', '不要走决战到天亮', '你这个牌打得嘿不错哟',
    '你是姑娘还是小伙子哦', '我们两个的合作很好哈', '不好意思各位，我有点事先出去一趟',
    '不要吵了 好好打牌', '快点儿嘛，我等到花儿都谢咯',
].map((text, index) => Object.freeze({ id: 201 + index, text, durationMs: XQP_CHAT_DURATION_MS[index] }));
const XQP_SEAT_LAYOUT = {
    self: { x: -550, y: -145, textX: 180, textY: 0, emojiX: 0, emojiY: 0 },
    right: { x: 550, y: 100, textX: -180, textY: 0, emojiX: 0, emojiY: 0 },
    opposite: { x: 360, y: 305, textX: 170, textY: -40.851, emojiX: 350, emojiY: -40.851 },
    left: { x: -550, y: 100, textX: 180, textY: 0, emojiX: 0, emojiY: 0 },
};
function referenceSeat(slot: CommonRoomSeatSlot) {
    return slot.startsWith('indexed:') ? XQP_SEAT_LAYOUT.self : XQP_SEAT_LAYOUT[slot as keyof typeof XQP_SEAT_LAYOUT];
}

export interface Chengdu1001VoicePort {
    capture(): Promise<CommonRoomVoiceCapture | null>;
    finish(): void;
    cancel(): void;
    destroy(): void;
    play?(payload: unknown): Promise<void> | void;
}

export interface Chengdu1001RuntimeEntryOptions {
    readonly parent: Node;
    /** Resolve the room-owned Canvas branch after the handoff and async asset loads. */
    readonly host?: () => Node;
    /** Gateway ticket identity; distinct from the public RoleSession.playerId. */
    readonly accountId: number;
    readonly requestRoomExit: (roomId: number) => Promise<void>;
    readonly returnFromDissolvedRoom: (roomId: number) => Promise<void>;
    readonly refreshRoomConnection: (roomId: number) => Promise<{ authorityRoute: string; gameTicket: string }>;
    /** Platform media stays outside Common; hosts may inject the authenticated Chengdu1001 adapter. */
    readonly voicePort?: Chengdu1001VoicePort;
}

interface ChengduRoomEntryAssets {
    readonly smallPrefab: Prefab;
    readonly bigPrefab: Prefab;
    readonly mahjongRoomPresentationPrefab: Prefab;
    readonly tileAtlas: SpriteAtlas;
    readonly referenceArt?: Chengdu1001TileArt;
    readonly squareHeadArt?: XqpSquareHeadArt;
    readonly actionSpines: ReadonlyMap<string, sp.SkeletonData>;
}

/** Dedicated Chengdu1001 runtime with only the catalog-authority protocol. */
export class Chengdu1001RuntimeEntry implements GameRuntimeEntry {
    public readonly id = 'chengdu1001';
    public readonly canonicalGameCodes = Object.freeze(['CHENGDU1001']);
    public readonly families = Object.freeze([] as string[]);
    public supportsPlayVersion(playVersion: string): boolean { return playVersion === 'chengdu1001-v1.0.0'; }
    private readonly protocol = new Chengdu1001ProtocolAdapter();
    private readonly rules = new Chengdu1001RuleAdapter();
    private client: ProtocolClient | null = null;
    private view: Chengdu1001RoomView | null = null;
    private smallSettlement: Chengdu1001SmallSettlementAdapter | null = null;
    private bigSettlement: Chengdu1001BigSettlementAdapter | null = null;
    private smallNode: Node | null = null;
    private bigNode: Node | null = null;
    private snapshot: Chengdu1001RoomSnapshot | null = null;
    private roomId = 0;
    private playVersion = '';
    private sequence = 0;
    private pending = false;
    private continueInFlightRound: number | null = null;
    private generation = 0;
    private voicePort: Chengdu1001VoicePort | null = null;
    private tableAudio: AudioSource | null = null;
    private squareHeadArt?: XqpSquareHeadArt;
    private entryAssets: ChengduRoomEntryAssets | null = null;
    private entryAssetLoad: Promise<ChengduRoomEntryAssets> | null = null;
    private readonly bundleLoads = new Map<string, Promise<NonNullable<ReturnType<typeof assetManager.getBundle>>>>();
    private entryPushSnapshot: Chengdu1001RoomSnapshot | null = null;
    private readonly audioLoads = new Map<string, Promise<AudioClip>>();
    private commonMountedView: CommonRoomMountedView | null = null;
    private roomRuleVisible = false;
    private autoStartPending = false;
    private autoDrawStateVersion = -1;
    private readonly commonRoomHistory = new RoomSettlementHistoryFeed();
    private terminalExitPending = false;
    private readonly dissolve = new Chengdu1001DissolveAdapter({
        snapshot: () => this.snapshot,
        localSeat: () => this.findLocalSeat(),
        accept: result => this.acceptDissolveResult(result),
        refresh: async () => {
            const snapshot = await this.dispatch('state', {}, this.requireLocalSeat());
            await this.applySnapshot(snapshot);
        },
        message: message => this.view?.showRoomNotice(message),
        presentFinal: () => this.presentDissolvedSettlement(),
        leave: () => this.leaveDissolvedRoom(),
    });

    public constructor(private readonly options: Chengdu1001RuntimeEntryOptions) {
        if (!options.parent || !Number.isSafeInteger(options.accountId) || options.accountId <= 0) {
            throw new Error('[chengdu1001] invalid runtime identity');
        }
    }

    public async preload(): Promise<void> {
        await this.loadEntryAssets();
    }

    private loadEntryAssets(): Promise<ChengduRoomEntryAssets> {
        const cached = this.entryAssets;
        if (cached?.smallPrefab.isValid && cached.bigPrefab.isValid
            && cached.mahjongRoomPresentationPrefab.isValid && cached.tileAtlas.isValid
            && [...cached.actionSpines.values()].every(asset => asset.isValid)) return Promise.resolve(cached);
        if (this.entryAssetLoad) return this.entryAssetLoad;
        const pending = Promise.all([
            this.loadPrefab(SMALL_SETTLEMENT), this.loadPrefab(BIG_SETTLEMENT), this.loadPrefab(MAHJONG_ROOM_PRESENTATION),
            this.loadTileAtlas(), this.loadReferenceTileArt(), this.loadReferenceHeadArt(), this.loadActionSpines(),
        ]).then(([smallPrefab, bigPrefab, mahjongRoomPresentationPrefab, tileAtlas, referenceArt, squareHeadArt, actionSpines]) => {
            const assets = { smallPrefab, bigPrefab, mahjongRoomPresentationPrefab, tileAtlas, referenceArt, squareHeadArt, actionSpines };
            this.entryAssets = assets;
            return assets;
        }).finally(() => {
            if (this.entryAssetLoad === pending) this.entryAssetLoad = null;
        });
        this.entryAssetLoad = pending;
        return pending;
    }

    public async enter(handoff: LegacySubgameTicket): Promise<void> {
        this.destroy();
        const generation = ++this.generation;
        const startedAt = Date.now();
        this.roomId = Number(handoff.roomId ?? handoff.roomID ?? 0);
        this.playVersion = String(handoff.playVersion ?? '').trim();
        const authorityRoute = String(handoff.authorityRoute ?? '').trim();
        const gameTicket = String(handoff.gameTicket ?? '').trim();
        if (!Number.isSafeInteger(this.roomId) || this.roomId <= 0 || !this.playVersion
            || !authorityRoute || !gameTicket) {
            throw new Error('[chengdu1001] authoritative handoff is incomplete');
        }
        const client = createOwnedGameClient();
        this.client = client;
        try {
            client.setWsTicket(gameTicket);
            client.bindRoomAuthority(this.roomId, this.playVersion);
            client.on(this.protocol.response, body => { void this.accept(body); });
            client.on(this.protocol.statePush, body => { void this.accept(body); });
            // CommonRoom broadcasts carry the same public seats/ready state but
            // deliberately omit gameplay identity fields.  Merge that projection
            // into the last Mahjong authority snapshot instead of rejecting it as
            // an incomplete gameplay response.
            client.on('common.room.state_push', body => { void this.accept(body, true); });
            // Resources are independent of the committed seat's one-time socket.
            // Start the authority state request as soon as that socket opens, not after decoding the board.
            let assetsReadyAt = startedAt;
            let socketReadyAt = startedAt;
            let firstStateAt = startedAt;
            const assetLoad = this.loadEntryAssets().then(assets => {
                assetsReadyAt = Date.now();
                return assets;
            });
            const stateLoad = (async () => {
                try {
                    await client.connect(authorityRoute);
                } catch (error: unknown) {
                    if (!(error instanceof WebSocketOpenError)) throw error;
                    this.assertCurrent(generation);
                    // Retry once with a fresh ticket for the same committed seat; never rejoin or open a table.
                    console.warn('[chengdu1001] room socket open failed; renewing ticket once', { roomId: this.roomId });
                    const fresh = await this.options.refreshRoomConnection(this.roomId);
                    this.assertCurrent(generation);
                    client.setWsTicket(fresh.gameTicket);
                    await client.connect(fresh.authorityRoute);
                }
                this.assertCurrent(generation);
                socketReadyAt = Date.now();
                const snapshot = await this.dispatch('state', {}, 0);
                firstStateAt = Date.now();
                return snapshot;
            })();
            const [assets, initial] = await Promise.all([assetLoad, stateLoad]);
            this.assertCurrent(generation);
            if (this.findLocalSeat(initial) < 0) throw new Error('[chengdu1001] Hall membership is absent from Mahjong authority');
            const pushed = this.entryPushSnapshot;
            this.entryPushSnapshot = null;
            const first = pushed && pushed.stateVersion > initial.stateVersion ? pushed : initial;
            if (this.findLocalSeat(first) < 0) throw new Error('[chengdu1001] Mahjong authority no longer owns the selected seat');
            this.squareHeadArt = assets.squareHeadArt;
            this.mountUi(assets.smallPrefab, assets.bigPrefab, assets.mahjongRoomPresentationPrefab,
                assets.tileAtlas, assets.actionSpines, assets.referenceArt);
            await this.applySnapshot(first);
            console.info('[ChengduRoomEntryTiming]', {
                socketMs: socketReadyAt - startedAt,
                firstStateMs: firstStateAt - socketReadyAt,
                assetsMs: assetsReadyAt - startedAt,
                mountMs: Date.now() - Math.max(firstStateAt, assetsReadyAt),
            });
        } catch (error: unknown) {
            console.error('[chengdu1001]', { action: 'enter-failed', roomId: this.roomId,
                reason: error instanceof Error ? error.message : String(error) });
            if (generation === this.generation) this.destroy();
            throw error;
        }
    }

    public commonRoomPorts(): CommonRoomFeaturePorts {
        if (!this.view?.root.isValid || !this.client || !this.smallSettlement) {
            throw new Error('[chengdu1001] room runtime is not mounted');
        }
        const ports: CommonRoomFeaturePorts = {
            seatLayout: ({ slots }) => slots.map(slot => {
                const { x, y } = referenceSeat(slot);
                return { slot, x, y };
            }),
            seatChatLayout: referenceSeat,
            configureHead: head => { if (this.squareHeadArt) head.useXqpSquareArt(this.squareHeadArt); },
            chatPresentation: { presets: XQP_CHAT_PRESETS, cooldownMs: 3000, closeOnSend: true },
            playRoomPreset: quickId => this.playTableAudio(`chat-${quickId - 200}`),
            playRoomVoice: this.voicePort?.play ? payload => this.voicePort?.play?.(payload) : undefined,
            settlementHistoryRenderer: {
                open: async (entries, closeHistory) => {
                    const latest = entries.at(-1)?.payload;
                    if (!this.smallSettlement || !this.isRoundSettlementData(latest)) {
                        throw new Error('[chengdu1001] authoritative round settlement is unavailable');
                    }
                    this.bigSettlement?.hide();
                    await this.smallSettlement.render(latest, { history: this.settlementPages(entries), closeHistory, startAtFirst: true });
                },
                close: () => this.smallSettlement?.hide(),
                destroy: () => this.smallSettlement?.hide(),
            },
            settlementHistoryFeed: this.commonRoomHistory,
            exit: {
                status: () => this.snapshot
                    ? this.snapshot.dissolved || this.snapshot.roomFinished ? 'finished'
                        : this.snapshot.started ? 'active' : 'waiting'
                    : 'unknown',
                request: async () => {
                    if (this.snapshot?.dissolved) return this.leaveDissolvedRoom();
                    await this.options.requestRoomExit(this.roomId);
                    this.destroy();
                },
            },
            openRoomRule: () => this.toggleRoomRule(),
            waitingActions: { ready: () => this.run('ready') },
            menuActions: {
                dissolve: this.supportsReferenceDissolve() ? this.dissolve.port() : undefined,
            },
            mounted: view => {
                this.commonMountedView = view;
                this.renderCommonRoomChrome();
                return () => {
                    if (this.commonMountedView === view) this.commonMountedView = null;
                };
            },
            report: error => this.view?.showError(error instanceof Error ? error.message : String(error)),
        };
        if (this.voicePort) {
            return {
                ...ports,
                voiceCapture: {
                    capture: () => this.requireVoicePort().capture(),
                    finish: () => this.voicePort?.finish(),
                    cancel: () => this.voicePort?.cancel(),
                    destroy: () => { this.voicePort?.destroy(); this.voicePort = null; },
                },
            };
        }
        return ports;
    }

    /** The common connection owner calls this after a fresh room ticket is connected. */
    public async restoreAfterReconnect(): Promise<void> {
        // Hall may already have removed the route; keep final totals visible
        // until the player explicitly returns.
        if (!this.client || !this.view || this.roomId <= 0 || this.snapshot?.dissolved) return;
        const generation = this.generation;
        const localSeat = this.findLocalSeat();
        const snapshot = await this.dispatch('state', {}, localSeat >= 0 ? localSeat : 0);
        this.assertCurrent(generation);
        await this.applySnapshot(snapshot, false);
    }

    public destroy(): void {
        this.autoStartPending = false;
        this.terminalExitPending = false;
        this.continueInFlightRound = null;
        this.dissolve.clear();
        this.generation += 1;
        this.tableAudio?.stop(); this.tableAudio = null;
        this.squareHeadArt = undefined;
        this.audioLoads.clear();
        this.view?.destroy(); this.view = null;
        this.voicePort?.destroy(); this.voicePort = null;
        this.commonMountedView = null; this.roomRuleVisible = false;
        this.smallSettlement?.dispose(); this.smallSettlement = null;
        this.bigSettlement?.dispose(); this.bigSettlement = null;
        this.smallNode?.destroy(); this.smallNode = null;
        this.bigNode?.destroy(); this.bigNode = null;
        this.client?.close(); this.client = null;
        this.commonRoomHistory.clear();
        this.entryPushSnapshot = null;
        this.snapshot = null; this.roomId = 0; this.playVersion = ''; this.sequence = 0; this.pending = false;
        this.autoDrawStateVersion = -1;
    }

    private mountUi(smallPrefab: Prefab, bigPrefab: Prefab,
        mahjongRoomPresentationPrefab: Prefab, tileAtlas: SpriteAtlas,
        actionSpines: ReadonlyMap<string, sp.SkeletonData>, referenceArt?: Chengdu1001TileArt): void {
        const host = this.options.host?.() ?? this.options.parent;
        const view = new Chengdu1001RoomView({
            draw: () => this.run('draw'),
            discard: tile => this.run('discard', { tile: this.requireTile(tile) }),
            playDiscardSound: tile => {
                this.playCue('discard');
                // AOO semantic tile IDs: 1x wan, 2x tiao, 3x tong.
                const suit = ['', 'wan', 'tiao', 'tong'][Math.floor(tile / 10)];
                const rank = tile % 10;
                if (suit && rank >= 1 && rank <= 9) this.playCue(`${suit}${rank}`);
            },
            playOperationSound: action => this.playCue(action),
            hu: () => this.run('hu'), pass: () => this.run('pass'),
            peng: tiles => this.run('peng', { consumedTiles: tiles }),
            gang: (candidate, stateVersion) => this.runGang(candidate, stateVersion),
            exchange: tiles => this.run('exchange', { tiles: this.requireExchange(tiles) }),
            dingque: suit => this.run('dingque', { suit }), refresh: () => this.run('state'),
        }, mahjongRoomPresentationPrefab, tileAtlas, actionSpines, referenceArt);
        this.view = view;
        view.mount(host);
        this.tableAudio = view.root.addComponent(AudioSource);

        this.smallNode = instantiate(smallPrefab);
        this.smallNode.active = false;
        view.root.addChild(this.smallNode);
        this.smallSettlement = new Chengdu1001SmallSettlementAdapter(this.smallNode, {
            continueGame: () => this.continueFromSmallSettlement(),
            exitRoom: async () => {
                if (this.snapshot?.dissolved) return this.leaveDissolvedRoom();
                await this.options.requestRoomExit(this.roomId);
                this.destroy();
            },
        }, tileAtlas, referenceArt);

        this.bigNode = instantiate(bigPrefab);
        this.bigNode.active = false;
        view.root.addChild(this.bigNode);
        this.bigSettlement = new Chengdu1001BigSettlementAdapter(this.bigNode, {
            returnLobby: async () => {
                if (this.snapshot?.dissolved) return this.leaveDissolvedRoom();
                await this.options.requestRoomExit(this.roomId);
                this.destroy();
            },
            continueGame: () => this.run('continue'),
            showDetails: () => this.openFinalDetails(),
        });
        this.voicePort = this.resolveVoicePort();
    }

    private playCue(name: string): void {
        void this.playTableAudio(name).catch(error => console.warn('[chengdu1001] audio unavailable', error));
    }

    private async playTableAudio(name: string): Promise<void> {
        const source = this.tableAudio;
        if (!source?.isValid) return;
        let clip = this.audioLoads.get(name);
        if (!clip) {
            clip = this.loadBundle(BUNDLE).then(bundle => new Promise<AudioClip>((resolve, reject) => bundle.load(
                `${XQP_AUDIO}/${name}`, AudioClip, (error, asset) =>
                    error || !asset ? reject(error ?? new Error(`麻将音效缺失: ${name}`)) : resolve(asset))));
            this.audioLoads.set(name, clip);
        }
        try {
            const loaded = await clip;
            if (source === this.tableAudio && source.isValid) {
                const volume = Number(legacyLocalDataStore.get('SysSetting', 'SpVolume', 1));
                if (volume > 0) source.playOneShot(loaded, Math.min(volume, 1));
            }
        } catch (error) {
            if (this.audioLoads.get(name) === clip) this.audioLoads.delete(name);
            throw error;
        }
    }

    private resolveVoicePort(): Chengdu1001VoicePort | null {
        const globals = globalThis as typeof globalThis & { aooChengdu1001VoicePort?: Chengdu1001VoicePort };
        return this.options.voicePort ?? globals.aooChengdu1001VoicePort ?? null;
    }

    private requireVoicePort(): Chengdu1001VoicePort {
        if (!this.voicePort) throw new Error('[chengdu1001] current platform does not provide the Mahjong voice port');
        return this.voicePort;
    }

    private isRoundSettlementData(value: unknown): value is Chengdu1001RoundSettlementData {
        if (!value || typeof value !== 'object') return false;
        const data = value as Partial<Chengdu1001RoundSettlementData>;
        return typeof data.roomId === 'string' && Number.isSafeInteger(data.stateVersion)
            && Array.isArray(data.players);
    }

    private localSeatContinued(snapshot: Chengdu1001RoomSnapshot): boolean {
        const seat = this.findLocalSeat(snapshot);
        return seat >= 0 && snapshot.continueSeats?.includes(seat) === true;
    }

    private skipLiveSmallSettlement(snapshot: Chengdu1001RoomSnapshot): boolean {
        return snapshot.roundScored && !snapshot.roomFinished && !snapshot.dissolved
            && (this.continueInFlightRound === snapshot.roundNo || this.localSeatContinued(snapshot));
    }

    private async continueFromSmallSettlement(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot?.roundScored || snapshot.roomFinished || snapshot.dissolved
            || this.pending || this.continueInFlightRound === snapshot.roundNo
            || this.findLocalSeat(snapshot) < 0 || this.localSeatContinued(snapshot)
            || !this.smallSettlement) return;
        const round = snapshot.roundNo;
        const generation = this.generation;
        this.continueInFlightRound = round;
        // Closing this client's window does not change the server's readiness
        // barrier. Other seats keep their own settlement until they continue.
        this.smallSettlement.hide();
        this.view?.showRoomNotice('正在确认继续…');
        let failure: unknown = null;
        try {
            await this.run('continue');
        } catch (error: unknown) {
            failure = error;
        } finally {
            if (generation === this.generation && this.continueInFlightRound === round) {
                this.continueInFlightRound = null;
            }
        }
        const current = this.snapshot;
        if (generation !== this.generation || !current?.roundScored || current.roundNo !== round
            || current.roomFinished || current.dissolved) return;
        // An authoritative push may have acknowledged the click even if the
        // original response was lost. Do not reopen a confirmed settlement.
        if (this.localSeatContinued(current)) {
            this.view?.showRoomNotice('已继续，等待其他玩家');
            return;
        }
        if (failure) console.warn('[chengdu1001] continue was not confirmed', failure);
        this.view?.showRoomNotice('继续未确认，请重试');
        await this.presentSmallSettlement(current, this.smallSettlementData(current));
    }

    private async run(action: string, payload: Readonly<Record<string, unknown>> = {}): Promise<void> {
        if (this.pending || this.snapshot?.dissolved === true) return;
        this.pending = true;
        try {
            const seat = this.requireLocalSeat();
            const snapshot = await this.dispatch(action, payload, seat);
            await this.applySnapshot(snapshot);
        } finally {
            this.pending = false;
            // A state received while the preceding intent was in flight may
            // expose the next server-authoritative DRAW transition.  The
            // render path intentionally does not submit while `pending` is
            // true; retry once the request has released the gate so a stale
            // action cannot strand the room between discard/pass and draw.
            const latest = this.snapshot;
            if (latest) void this.ensureAutomaticDraw(latest);
        }
    }

    private async runGang(candidate: Chengdu1001GangCandidate, stateVersion: number): Promise<void> {
        const current = this.snapshot;
        if (!current || current.stateVersion !== stateVersion
            || !current.gangCandidates.some(item => item.type === candidate.type
                && item.mahjongId === candidate.mahjongId)) {
            throw new Error('[chengdu1001] gang candidate expired; refresh the room state');
        }
        await this.run('gang', { type: candidate.type, mahjongId: candidate.mahjongId, stateVersion });
    }

    private async dispatch(action: string, payload: Readonly<Record<string, unknown>>, seatId: number): Promise<Chengdu1001RoomSnapshot> {
        if (!this.client) throw new Error('[chengdu1001] runtime is not connected');
        this.rules.validateAction(action);
        const sequence = ++this.sequence;
        const raw = await this.client.request<unknown>(this.protocol.dispatch, Object.freeze({
            roomId: this.roomId,
            playVersion: this.playVersion,
            roundNo: this.snapshot?.roundNo ?? 0,
            sequence,
            seatId,
            action,
            payload: Object.freeze({ ...payload }),
        }));
        const snapshot = this.parseSnapshot(raw);
        return snapshot;
    }

    private async accept(raw: unknown, commonProjection = false): Promise<void> {
        try {
            // A compact seat patch needs a full state to merge into. During
            // asset hydration the first state read is still the entry authority.
            if (!this.view && commonProjection) return;
            const snapshot = commonProjection
                ? this.mergeCommonRoomSnapshot(raw)
                : this.parseSnapshot(raw);
            if (!this.view) {
                if (!this.entryPushSnapshot || snapshot.stateVersion > this.entryPushSnapshot.stateVersion) {
                    this.entryPushSnapshot = snapshot;
                }
                return;
            }
            if (this.snapshot && snapshot.stateVersion < this.snapshot.stateVersion) return;
            await this.applySnapshot(snapshot);
        } catch (error: unknown) {
            // Pushes for other message shapes are ignored by design; the next
            // authoritative state response remains the source of truth.
            console.error('[chengdu1001] state-push-ignored', error instanceof Error ? error.message : String(error));
        }
    }

    private mergeCommonRoomSnapshot(raw: unknown): Chengdu1001RoomSnapshot {
        if (!this.snapshot) return this.parseSnapshot(raw);
        let value = raw;
        for (let depth = 0; depth < 3; depth += 1) {
            if (!value || typeof value !== 'object') break;
            const record = value as Record<string, unknown>;
            const nested = record.payload ?? record.body;
            if (!nested || typeof nested !== 'object') break;
            value = nested;
        }
        if (!value || typeof value !== 'object') {
            throw new Error('[chengdu1001] common room projection is missing');
        }
        const projection = value as Record<string, unknown>;
        const current = this.snapshot;
        const merged: Record<string, unknown> = { ...current, ...projection };
        // Full reference snapshots omit the ballot when it has ended. A
        // generic seat-only push can omit it while voting is still active.
        if (Number(projection.gameId) === current.gameId && projection.gameCode === current.gameCode
                && typeof projection.dissolved === 'boolean' && projection.dissolveVote === undefined) {
            delete merged.dissolveVote;
        }
        if (projection.seats && typeof projection.seats === 'object') {
            const seats: Record<string, unknown> = {};
            for (const [seatId, raw] of Object.entries(projection.seats)) {
                if (!raw || typeof raw !== 'object') continue;
                const incoming = raw as Record<string, unknown>;
                const previous = current.seats[seatId];
                const samePlayer = previous && String(previous.playerId) === String(incoming.playerId);
                // Membership/ready pushes may contain only public profiles.
                // Preserve private cards only while this exact player owns the seat.
                const cards = Array.isArray(incoming.cards) ? incoming.cards : samePlayer ? previous.cards : [];
                seats[seatId] = { ...(samePlayer ? previous : {}), ...incoming, cards,
                    cardCount: Number.isSafeInteger(incoming.cardCount) ? incoming.cardCount
                        : samePlayer ? previous.cardCount : cards.length };
            }
            merged.seats = seats;
        }
        if (projection.phase !== undefined && !['LOBBY', 'PLAYING', 'SETTLED'].includes(String(projection.phase))) {
            merged.phase = current.phase;
        }
        // CommonRoom owns only the public seat projection.  It must never be
        // allowed to erase gameplay fields that are intentionally private or
        // absent from a public broadcast.
        for (const key of ['gameId', 'gameCode', 'createRules', 'gangCandidates',
            'totalScore', 'roundScoreDelta', 'continueSeats']) {
            if (projection[key] === undefined) {
                merged[key] = (current as unknown as Record<string, unknown>)[key];
            }
        }
        return this.parseSnapshot(merged);
    }

    private supportsReferenceDissolve(): boolean {
        const rules = this.snapshot?.createRules?.chengduReferenceRules as { readonly source?: string } | undefined;
        return rules?.source === 'NEWSERVER_CHENGDU_V1';
    }

    private acceptDissolveResult(result: unknown): boolean {
        try {
            const snapshot = this.parseSnapshot(result);
            void this.applySnapshot(snapshot).catch(error => this.view?.showError(
                error instanceof Error ? error.message : String(error)));
            return true;
        } catch {
            return false;
        }
    }

    private async leaveDissolvedRoom(): Promise<void> {
        if (this.terminalExitPending || this.snapshot?.dissolved !== true || !this.roomId) return;
        const generation = this.generation;
        this.terminalExitPending = true;
        this.view?.showRoomNotice('房间已解散，正在返回…');
        try {
            // Voluntary leave preflights Hall's room-details route. Once the
            // authority has closed this room that route correctly denies access.
            // Do not re-read the closed room, mutate membership or retry dissolve.
            await this.options.returnFromDissolvedRoom(this.roomId);
            if (this.generation === generation) this.destroy();
        } catch (error: unknown) {
            if (this.generation === generation) {
                console.error('[chengdu1001] return after dissolve failed', error);
                this.view?.showRoomNotice('返回界面加载失败，请重试');
            }
        } finally {
            if (this.generation === generation) this.terminalExitPending = false;
        }
    }

    private async applySnapshot(snapshot: Chengdu1001RoomSnapshot, animateTransitions = true): Promise<void> {
        if (!this.view) return;
        const previous = this.snapshot;
        if (previous && (snapshot.stateVersion < previous.stateVersion
            || previous.dissolved === true && snapshot.dissolved !== true)) return;
        this.snapshot = snapshot;
        this.dissolve.update(previous, snapshot);
        if (snapshot.dissolved === true) {
            this.renderCommonRoomChrome();
            // A compact terminal notification can precede the full terminal
            // projection. Refresh a visible final, never reopen over details.
            if (previous?.dissolved && this.bigNode?.active && (
                previous.completedRounds !== snapshot.completedRounds
                || JSON.stringify(previous.totalScore) !== JSON.stringify(snapshot.totalScore))) {
                await this.showFinalSettlement();
            }
            return;
        }
        const localSeat = this.findLocalSeat(snapshot);
        if (localSeat < 0) console.error('[chengdu1001] local-seat-unresolved', {
            accountId: this.options.accountId, phase: snapshot.phase,
            roomId: snapshot.roomId, seatIds: Object.keys(snapshot.seats),
        });
        this.publishCommonRoomSeats(snapshot);
        this.view.render(snapshot, this.options.accountId, animateTransitions);
        this.renderCommonRoomChrome();
        void this.ensureAutomaticDraw(snapshot);
        void this.ensureRoundStarted(snapshot);
        const skipSmall = this.skipLiveSmallSettlement(snapshot);
        if (skipSmall) this.view.showRoomNotice(this.localSeatContinued(snapshot)
            ? '已继续，等待其他玩家' : '正在确认继续…');
        // A repeated authority push must not close a page the player is reading.
        if (previous?.stateVersion === snapshot.stateVersion && previous.roundScored === snapshot.roundScored
            && previous.roomFinished === snapshot.roomFinished && previous.roundNo === snapshot.roundNo
            && this.localSeatContinued(previous) === this.localSeatContinued(snapshot)) return;
        this.smallSettlement?.hide();
        this.bigSettlement?.hide();
        const roundSettlement = snapshot.roundScored ? this.smallSettlementData(snapshot) : null;
        if (roundSettlement) {
            this.recordCommonRoomHistory({
                identity: `${roundSettlement.roomId}:${roundSettlement.currentRound}`,
                payload: roundSettlement,
            });
        }
        if (roundSettlement) {
            if (!skipSmall) await this.presentSmallSettlement(snapshot, roundSettlement);
        } else if (snapshot.roomFinished) {
            await this.showFinalSettlement();
        }
    }

    private async presentSmallSettlement(snapshot: Chengdu1001RoomSnapshot,
        data: Chengdu1001RoundSettlementData): Promise<void> {
        await this.smallSettlement?.render(data, {
            history: this.settlementPages(),
            showFinal: snapshot.roomFinished ? () => this.showFinalSettlement() : undefined,
        });
    }

    private settlementPages(entries = this.commonRoomHistory.snapshot()): readonly Chengdu1001RoundSettlementData[] {
        return entries.map(entry => entry.payload).filter(
            (payload): payload is Chengdu1001RoundSettlementData => this.isRoundSettlementData(payload)
                && payload.roomId === String(this.roomId));
    }

    private async presentDissolvedSettlement(): Promise<boolean> {
        const snapshot = this.snapshot;
        if (!snapshot?.dissolved) throw new Error('[chengdu1001] 缺少已解散的权威结果');
        // An owner's cancellation before the first deal remains a simple exit.
        if (!snapshot.started && snapshot.roundNo <= 0 && snapshot.completedRounds <= 0) return false;
        if (!this.bigSettlement) throw new Error('[chengdu1001] 大结算界面未就绪');
        if (snapshot.roundScored && snapshot.roundNo > 0) {
            const round = this.smallSettlementData(snapshot);
            this.recordCommonRoomHistory({ identity: Number(snapshot.roomId) + ':' + snapshot.roundNo, payload: round });
        }
        await this.showFinalSettlement();
        return true;
    }

    private async showFinalSettlement(): Promise<void> {
        const snapshot = this.snapshot;
        if (!snapshot || (!snapshot.roomFinished && !snapshot.dissolved)) return;
        this.smallSettlement?.hide();
        await this.bigSettlement?.render(this.bigSettlementData(snapshot));
    }

    private async openFinalDetails(): Promise<void> {
        const current = this.snapshot;
        if (!current || (!current.roomFinished && !current.dissolved) || !this.smallSettlement) return;
        const history = this.settlementPages();
        const latest = current.roundScored ? this.smallSettlementData(current) : history.at(-1);
        if (!latest) return;
        this.bigSettlement?.hide();
        await this.smallSettlement.render(latest, {
            history, closeHistory: () => { void this.showFinalSettlement(); }, startAtFirst: true,
        });
    }

    /**
     * DRAW is a server-authoritative transition, not a user-facing room
     * operation.  Once the local seat is the current seat and the authority
     * exposes DRAW, consume it exactly once for that state version; otherwise
     * the shared operation bar has no valid control and the table deadlocks
     * after the previous player's discard/pass.
     */
    private async ensureAutomaticDraw(snapshot: Chengdu1001RoomSnapshot): Promise<void> {
        if (snapshot.dissolved === true || snapshot.phase !== 'PLAYING' || !snapshot.legalActions?.includes('DRAW')
            || this.autoDrawStateVersion === snapshot.stateVersion || this.pending) return;
        this.autoDrawStateVersion = snapshot.stateVersion;
        try {
            await this.run('draw');
        } catch (error: unknown) {
            this.view?.showError(error instanceof Error ? error.message : String(error));
        }
    }

    private renderCommonRoomChrome(): void {
        const view = this.commonMountedView;
        const snapshot = this.snapshot;
        if (!view || !snapshot) return;
        const localSeat = this.findLocalSeat(snapshot);
        const readySeats = new Set((snapshot.readySeats ?? []).filter(seat => Number.isSafeInteger(seat)));
        const canReady = localSeat >= 0 && !snapshot.started && !snapshot.dissolved && !readySeats.has(localSeat);
        view.setWaitingActions(canReady, false);
    }

    /** Mahjong starts from the authoritative room once all seats acknowledge. */
    private async ensureRoundStarted(snapshot: Chengdu1001RoomSnapshot): Promise<void> {
        if (this.autoStartPending || !this.client || snapshot.dissolved === true || snapshot.phase !== 'LOBBY' || snapshot.started) return;
        const configuredSeatCount = Number(snapshot.createRules?.playerCount
            ?? snapshot.createRules?.playerNum ?? 0);
        const seatCount = [2, 3, 4].includes(configuredSeatCount)
            ? configuredSeatCount : Object.keys(snapshot.seats).length;
        if (seatCount < 2) return;
        const localSeat = this.findLocalSeat(snapshot);
        if (localSeat < 0) return;
        const readySeats = new Set((snapshot.readySeats ?? []).filter(seat => Number.isSafeInteger(seat)));
        const occupiedSeatCount = Object.values(snapshot.seats).filter(seat => {
            const playerId = Number(seat?.playerId ?? 0);
            return Number.isSafeInteger(playerId) && playerId > 0;
        }).length;
        if (occupiedSeatCount < seatCount) return;
        // Every occupied seat acknowledges readiness independently.  The owner
        // follows the same path first; only its subsequent snapshot may pass the
        // all-ready gate and issue the start command.
        if (!readySeats.has(localSeat)) {
            // Reference type54=0 is manual ready; the CommonRoom ready button owns this action.
            if (snapshot.createRules?.chengduReferenceRules && snapshot.createRules.autoReady !== true) return;
            this.autoStartPending = true;
            try { await this.run('ready'); }
            catch (error: unknown) {
                this.view?.showError(error instanceof Error ? error.message : String(error));
            } finally { this.autoStartPending = false; }
            return;
        }
        if (localSeat !== 0) return;
        // The owner may start only after every configured seat is occupied and
        // every occupied seat has acknowledged ready.  A first-seat snapshot
        // must never issue start early; the following authoritative push will
        // re-enter this gate once the joining player has prepared.
        if (readySeats.size < seatCount) return;
        this.autoStartPending = true;
        try {
            await this.run('start');
        } catch (error: unknown) {
            this.view?.showError(error instanceof Error ? error.message : String(error));
        } finally {
            this.autoStartPending = false;
        }
    }

    /**
     * The room shell never reads Mahjong's private table model.  Chengdu1001 owns
     * that model, and publishes its already-authoritative public projection
     * here so every game reaches the same CommonHead lifecycle.
     */
    private publishCommonRoomSeats(snapshot: Chengdu1001RoomSnapshot): void {
        if (!this.client) return;
        const configuredSeatCount = Number(snapshot.createRules?.playerCount
            ?? snapshot.createRules?.playerNum ?? 0);
        const seatIds = Object.keys(snapshot.seats).map(Number)
            .filter(Number.isSafeInteger);
        const seatCount = [2, 3, 4].includes(configuredSeatCount)
            ? configuredSeatCount : Math.max(2, ...seatIds.map(seat => seat + 1));
        if (seatCount > 4) throw new Error('[chengdu1001] public seat count exceeds supported Mahjong room size');
        const localSeatId = this.findLocalSeat(snapshot);
        if (localSeatId < 0 || localSeatId >= seatCount) return;
        const seats = Array.from({ length: seatCount }, (_, seatId) => {
            const source = snapshot.seats[String(seatId)];
            const playerId = Number(source?.playerId ?? 0);
            if (!Number.isSafeInteger(playerId) || playerId <= 0) {
                return Object.freeze({ seatId, occupied: false });
            }
            const displayName = String(source.displayName ?? '').trim() || `玩家${playerId}`;
            const avatarUrl = String(source.avatarUrl ?? '').trim();
            const rawScore = Number(snapshot.totalScore[String(source.playerId)] ?? 0);
            return Object.freeze({
                seatId,
                occupied: true,
                playerId,
                displayName,
                ready: snapshot.phase === 'LOBBY' && Boolean(snapshot.readySeats?.includes(seatId)),
                score: Number.isFinite(rawScore) ? rawScore / (snapshot.scoreScale === 100 ? 100 : 1) : 0,
                ...(avatarUrl ? { avatarUrl } : {}),
            });
        });
        ProtocolClient.publishCommonRoomSnapshot(this.roomId, Object.freeze({
            seatCount,
            localSeatId,
            seats: Object.freeze(seats),
            rounds: { current: snapshot.roundNo, total: snapshot.totalRounds },
        }), Object.freeze({ stateVersion: snapshot.stateVersion, roundNo: snapshot.roundNo }));
    }

    private async toggleRoomRule(): Promise<void> {
        const view = this.commonMountedView;
        const rules = this.snapshot?.createRules;
        if (!view || !rules || Object.keys(rules).length === 0) {
            throw new Error('[chengdu1001] authoritative room rules are unavailable');
        }
        const nextVisible = !this.roomRuleVisible;
        if (nextVisible) {
            const description = Array.isArray(rules.referenceRuleSummary)
                ? rules.referenceRuleSummary.map(String).join('\n')
                : Object.entries(rules).map(([key, value]) =>
                    `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join('\n');
            view.setLabel('RulePanel/Label', description);
        }
        view.setVisible('RulePanel', nextVisible);
        this.roomRuleVisible = nextVisible;
    }

    private recordCommonRoomHistory(entry: RoomSettlementHistoryEntry): void {
        this.commonRoomHistory.record(entry);
    }

    private parseSnapshot(raw: unknown): Chengdu1001RoomSnapshot {
        let value = raw;
        for (let depth = 0; depth < 3; depth += 1) {
            if (!value || typeof value !== 'object') break;
            const record = value as Record<string, unknown>;
            const nested = record.payload ?? record.body;
            if (!nested || typeof nested !== 'object') break;
            value = nested;
        }
        if (!value || typeof value !== 'object') throw new Error('[chengdu1001] authority snapshot is missing');
        const record = value as Record<string, unknown>;
        const closed = record.dissolved === true || record.roomTerminal === true || record.phase === 'DISSOLVED';
        const snapshot = (closed ? { ...record, dissolved: true,
            ...(record.phase === 'DISSOLVED' ? { phase: this.snapshot?.phase ?? 'LOBBY' } : {}) } : record) as unknown as Chengdu1001RoomSnapshot;
        this.rules.validateSnapshot(snapshot);
        if (Number(snapshot.roomId) !== this.roomId
            || !Number.isSafeInteger(Number(snapshot.stateVersion))
            || !['LOBBY', 'PLAYING', 'SETTLED'].includes(String(snapshot.phase))
            || !snapshot.seats || typeof snapshot.seats !== 'object'
            || !Array.isArray(snapshot.gangCandidates)
            || snapshot.gangCandidates.some(candidate => ![2, 3, 4].includes(candidate.type)
                || !Number.isSafeInteger(candidate.mahjongId) || candidate.mahjongId <= 0)) {
            throw new Error('[chengdu1001] authority snapshot identity mismatch');
        }
        return snapshot;
    }

    private smallSettlementData(snapshot: Chengdu1001RoomSnapshot): Chengdu1001RoundSettlementData {
        const delta = snapshot.roundScoreDelta ?? {};
        const summary = snapshot.createRules?.referenceRuleSummary;
        return {
            roomId: String(snapshot.roomId), stateVersion: snapshot.stateVersion,
            currentRound: snapshot.roundNo, totalRounds: snapshot.totalRounds,
            settledAtText: '--', ruleText: Array.isArray(summary) ? summary.map(String).join(' · ') : '成都麻将',
            canContinue: !snapshot.roomFinished && this.findLocalSeat(snapshot) >= 0 && !this.localSeatContinued(snapshot),
            players: Object.entries(snapshot.seats).map(([seatId, seat]) => {
                const winningIndex = (snapshot.winningOrder ?? []).indexOf(Number(seatId));
                return {
                    playerId: String(seat.playerId), displayName: seat.displayName?.trim() || `玩家 ${seat.playerId}`,
                    avatarUrl: seat.avatarUrl, handTiles: seat.cards,
                    melds: (snapshot.melds?.[seatId] ?? []).map(meld => ({
                        tiles: meld.tiles, concealed: meld.operation === 'GANG' && meld.sourceSeat === Number(seatId),
                    })),
                    winningSequence: winningIndex < 0 ? undefined : winningIndex + 1,
                    scoreDelta: Number(delta[String(seat.playerId)] ?? 0) / (snapshot.scoreScale === 100 ? 100 : 1),
                    detailLines: [],
                };
            }),
        };
    }

    private bigSettlementData(snapshot: Chengdu1001RoomSnapshot): Chengdu1001BigSettlementData {
        const players = Object.values(snapshot.seats).map(seat => {
            const playerId = String(seat.playerId);
            const raw = snapshot.totalScore?.[playerId];
            const score = typeof raw === 'number' && Number.isFinite(raw) ? raw
                : snapshot.completedRounds === 0 ? 0 : undefined;
            return {
                playerId, displayName: seat.displayName?.trim() || '玩家 ' + playerId, avatarUrl: seat.avatarUrl,
                totalScore: score === undefined ? undefined : score / (snapshot.scoreScale === 100 ? 100 : 1),
            };
        });
        const winner = players.reduce<(typeof players)[number] | undefined>((best, player) =>
            player.totalScore !== undefined && (!best || player.totalScore > (best.totalScore ?? -Infinity))
                ? player : best, undefined);
        return {
            roomId: String(snapshot.roomId), stateVersion: snapshot.stateVersion,
            currentRound: snapshot.completedRounds, totalRounds: snapshot.totalRounds,
            endedAtText: snapshot.dissolved ? '房间已解散' : '--', roomFinished: snapshot.roomFinished || snapshot.dissolved === true,
            bestWinnerUserId: snapshot.dissolved && (snapshot.completedRounds === 0 || players.some(p => p.totalScore === undefined))
                ? undefined : winner?.playerId,
            hasRoundDetails: snapshot.roundScored || this.settlementPages().length > 0,
            players,
        };
    }

    private findLocalSeat(snapshot = this.snapshot): number {
        if (!snapshot) return -1;
        const entry = Object.entries(snapshot.seats).find(([, seat]) =>
            String(seat.playerId) === String(this.options.accountId));
        return entry ? Number(entry[0]) : -1;
    }

    private requireLocalSeat(): number {
        const seat = this.findLocalSeat();
        if (seat < 0) throw new Error('[chengdu1001] local player is not seated');
        return seat;
    }

    private requireTile(tile: number): number {
        if (!Number.isSafeInteger(tile) || tile <= 0) throw new Error('[chengdu1001] select one hand tile first');
        return tile;
    }

    private requireExchange(tiles: readonly number[]): readonly number[] {
        if (tiles.length !== 3 || tiles.some(tile => !Number.isSafeInteger(tile) || tile <= 0)) {
            throw new Error('[chengdu1001] exchange requires exactly three selected tiles');
        }
        return [...tiles];
    }

    private assertCurrent(generation: number): void {
        if (generation !== this.generation) throw new Error('[chengdu1001] runtime entry superseded');
    }

    private async loadPrefab(path: string, bundleName = BUNDLE): Promise<Prefab> {
        const bundle = await this.loadBundle(bundleName);
        return new Promise<Prefab>((resolve, reject) => bundle.load(path, Prefab, (error, loaded) =>
            error || !loaded ? reject(error ?? new Error(`[chengdu1001] prefab unavailable path=${path}`)) : resolve(loaded)));
    }

    private async loadTileAtlas(): Promise<SpriteAtlas> {
        const bundle = await this.loadBundle(BUNDLE);
        return new Promise<SpriteAtlas>((resolve, reject) => bundle.load(TILE_ATLAS, SpriteAtlas, (error, loaded) =>
            error || !loaded ? reject(error ?? new Error(`[chengdu1001] tile atlas unavailable path=${TILE_ATLAS}`)) : resolve(loaded)));
    }
    private async loadReferenceHeadArt(): Promise<XqpSquareHeadArt | undefined> {
        try {
            // These are the exact shared XQP frames, already present in AOO.
            const bundle = await this.loadBundle('poker-common');
            const atlas = await new Promise<SpriteAtlas>((resolve, reject) => bundle.load(
                'Atlas/AllCommonStatic', SpriteAtlas, (error, asset) =>
                    error || !asset ? reject(error ?? new Error('公共头像图集缺失')) : resolve(asset)));
            const frame = atlas.getSpriteFrame('txk_f_0');
            const background = atlas.getSpriteFrame('txkbg');
            const namePlate = atlas.getSpriteFrame('ncbg');
            return frame && background && namePlate ? { frame, background, namePlate } : undefined;
        } catch (error) {
            console.warn('[chengdu1001] reference head skin unavailable', error);
            return undefined;
        }
    }

    private async loadReferenceTileArt(): Promise<Chengdu1001TileArt | undefined> {
        try {
            const bundle = await this.loadBundle(BUNDLE);
            const load = (name: string): Promise<SpriteAtlas> => new Promise((resolve, reject) => bundle.load(
                `Chengdu1001/Reference/NewClient/Atlas/${name}`, SpriteAtlas,
                (error, asset) => error || !asset ? reject(error ?? new Error(`麻将牌面资源缺失: ${name}`)) : resolve(asset),
            ));
            const [backgrounds, marks] = await Promise.all([load('3D_MJBG_0Trends'), load('3D_MJPZTrends')]);
            return new Chengdu1001TileArt(backgrounds, marks);
        } catch (error) {
            console.warn('[chengdu1001] XQP tile art unavailable, keeping room usable', error);
            return undefined;
        }
    }

    private async loadActionSpines(): Promise<ReadonlyMap<string, sp.SkeletonData>> {
        const bundle = await this.loadBundle('games-mahjong');
        const assets = {
            peng: 'peng/peng', gang: 'gang/gang', zimo: 'zimo/zimo', diaopao: 'diaopao/diaopao',
            guafeng: 'guafeng/guafeng', exchange: 'huanpai/mj_game_effect_updown_ani',
        };
        const loaded = await Promise.all(Object.entries(assets).map(async ([name, path]) => {
            const data = await new Promise<sp.SkeletonData>((resolve, reject) => bundle.load(
                `Chengdu1001/Reference/NewClient/Spine/Actions/${path}`, sp.SkeletonData,
                (error, asset) => error || !asset ? reject(error ?? new Error(`麻将操作动画缺失: ${name}`)) : resolve(asset)));
            return [name, data] as const;
        }));
        return new Map(loaded);
    }

    private async loadBundle(name: string): Promise<NonNullable<ReturnType<typeof assetManager.getBundle>>> {
        const cached = assetManager.getBundle(name);
        if (cached) return cached;
        const existing = this.bundleLoads.get(name);
        if (existing) return existing;
        const pending = new Promise<NonNullable<ReturnType<typeof assetManager.getBundle>>>((resolve, reject) =>
            assetManager.loadBundle(name, (error, loaded) =>
                error || !loaded ? reject(error ?? new Error(`[chengdu1001] bundle unavailable name=${name}`)) : resolve(loaded)),
        ).finally(() => {
            if (this.bundleLoads.get(name) === pending) this.bundleLoads.delete(name);
        });
        this.bundleLoads.set(name, pending);
        return pending;
    }
}

export function createChengdu1001RuntimeEntry(options: Chengdu1001RuntimeEntryOptions): GameRuntimeEntry {
    return new Chengdu1001RuntimeEntry(options);
}
