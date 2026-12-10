import { ProtocolClient } from '../../../../../../Common/Code/Runtime/network/ProtocolClient';
import {
    PdkRoom,
    PdkRoomManager,
    PdkRoomPosManager,
    PdkRoomSet,
} from './model/index';
import {
    projectPdkAuthoritativeView,
    type PdkAuthoritativeRoomView,
} from './PdkAuthoritativeViewAdapter';
import type { PdkBusinessCode } from '../Regional/PdkBusinessCodes';
import { resolvePdkGameplayCapabilities } from '../Regional/PdkGameplayCapabilities';
import { isContinuableSettlementPhase } from './PdkAuthorityPhase';

export interface PdkRuntimeOptions {
    gameCode: PdkBusinessCode;
    playerId: number;
    /** Disabled by default; a future room mode must inject the authoritative action explicitly. */
    manualStart?: () => Promise<unknown>;
    onRoomReady?: (room: PdkRoom) => void;
    onEvent?: (event: string, body: unknown) => void;
    onMessage?: (message: string) => void;
    onExit?: (reason: string) => void;
    isActualGameScene?: () => boolean;
}

interface LegacyNetManagerFacade {
    RegNetPack(event: string, callback: (body: unknown) => void, target: unknown): void;
    requestV2(
        event: string,
        body: unknown,
        success?: (body: unknown) => void,
        failure?: (error: unknown) => void,
    ): void;
}

const shareDefine = {
    RoomState_Init: 0,
    RoomState_Playing: 1,
    RoomState_End: 2,
    RoomState_Waiting: 3,
    RoomState_WaitingEx: 4,
    RoomStateStringDict: { Init: 0, Playing: 1, End: 2, Waiting: 3, WaitingEx: 4 },
    SetState_Init: 0,
    SetState_Playing: 1,
    SetState_End: 2,
    SetState_Waiting: 3,
    SetState_WaitingEx: 4,
    SetStateStringDict: { Init: 0, Playing: 1, End: 2, Waiting: 3, WaitingEx: 4 },
    isCoinRoom: false,
};

const CANONICAL_ROOM_LIFECYCLE_COMMANDS = new Set([
    'common.room.ready_req',
    'common.room.play_req',
    'common.room.pass_req',
    'common.room.trusteeship_req',
    'common.room.continue_req',
]);

/** Connects the mechanically migrated 2.4.8 room layer to the 3.8 network client. */
export class PdkRuntime {
    private readonly disposers: Array<() => void> = [];
    private readonly roomPos: PdkRoomPosManager;
    private readonly roomSet: PdkRoomSet;
    private readonly room: PdkRoom;
    private readonly manager: PdkRoomManager;
    private authorityRoomId = 0;
    private authorityStateVersion = -1;
    private authorityStateFingerprint = '';
    private authorityPhase = '';
    private latestAuthorityView: PdkAuthoritativeRoomView | null = null;
    private readonly pendingActions = new Map<string, Promise<unknown>>();
    private activeDissolveApplicant = 0;
    private readonly appliedDissolveVotes = new Map<number, boolean>();
    private disposed = false;
    private terminalStateVersion = -1;
    private resumePending: Promise<void> | null = null;
    private roomRestoreRetryTimer = 0;
    private roomRestoreAttempt = 0;
    private authorityReconcilePending: Promise<void> | null = null;
    private authorityReconcileTimer = 0;
    /** Client intent identity; authority operationId identifies a turn, not one click. */
    private actionAttemptSequence = 0;

    public constructor(
        private readonly client: ProtocolClient,
        private readonly options: PdkRuntimeOptions,
    ) {
        let roomPos!: PdkRoomPosManager;
        let roomSet!: PdkRoomSet;
        let room!: PdkRoom;
        const netManager: LegacyNetManagerFacade = {
            RegNetPack: (event, callback, target) => {
                this.disposers.push(this.client.on(event, (body) => callback.call(target, body)));
            },
            requestV2: (event, body, success, failure) => {
                void this.request<unknown>(event, body).then(
                    (packet) => success?.(this.unwrapDispatchPayload(packet)),
                    (error) => failure?.(error),
                );
            },
        };
        const heroManager = {
            GetHeroID: () => this.options.playerId,
            GetHeroProperty: (property: string) => property === 'pid' ? this.options.playerId : undefined,
        };
        const runtimeClient = {
            OnEvent: (event: string, body: unknown) => this.options.onEvent?.(event, body),
            ExitGame: () => this.options.onExit?.('room-not-found'),
        };
        const context: Record<string, unknown> = {
            // Migrated model accessors are keyed by the shared runtime namespace;
            // the immutable business identity travels separately in the v2 envelope.
            subGameName: 'pdk',
            businessGameCode: this.options.gameCode,
            __isActualGameScene: () => this.options.isActualGameScene?.() ?? false,
            pdk_ComTool: () => ({}),
            pdk_ShareDefine: () => shareDefine,
            pdk_NetManager: () => netManager,
            pdk_SysNotifyManager: () => ({
                ShowSysMsg: (message: string) => this.options.onMessage?.(message),
            }),
            pdk_HeroManager: () => heroManager,
            pdk_WeChatManager: () => ({
                InitHeroHeadImageByDict: () => undefined,
                InitHeroHeadImage: () => undefined,
            }),
            pdk_SysDataManager: () => ({ GetTableDict: () => ({}) }),
            pdkClient: runtimeClient,
            PDKRoomPosMgr: () => roomPos,
            PDKRoomSet: () => roomSet,
            PDKRoom: () => room,
            PdkRoomPosMgr: () => roomPos,
            PdkRoomSet: () => roomSet,
            PdkRoom: () => room,
        };
        roomPos = new PdkRoomPosManager(context);
        roomSet = new PdkRoomSet(context);
        room = new PdkRoom(context);
        this.roomPos = roomPos;
        this.roomSet = roomSet;
        this.room = room;
        this.manager = new PdkRoomManager(context);
        this.registerCommonRoomEvents();
        this.disposers.push(this.client.on('common.room.state_push', (packet) => {
            try {
                this.applyAuthoritativePacket(packet, false);
            } catch (error: unknown) {
                this.options.onMessage?.(error instanceof Error ? error.message : '房间状态同步失败');
            }
        }));
        this.disposers.push(this.client.on(`poker.${this.options.gameCode}.state_push`, (packet) => {
            try {
                this.applyAuthoritativePacket(packet, false);
            } catch (error: unknown) {
                this.options.onMessage?.(error instanceof Error ? error.message : '房间状态同步失败');
            }
        }));
        this.disposers.push(this.client.on('common.room.auto_dissolved', (packet) => {
            const body = packet && typeof packet === 'object' ? packet as Record<string, unknown> : {};
            this.options.onMessage?.(String(body.message ?? '房间超过300秒未开始，已自动解散'));
            this.options.onExit?.('waiting-room-expired');
        }));
        this.disposers.push(this.client.onReconnect(() => this.restoreRoomAfterReconnect()));
        // Mutation responses and room pushes both carry the complete viewer-specific authority
        // view. Reconciliation is reserved for reconnect/resume; polling after every packet used
        // to turn one play into another state request and a room-wide duplicate broadcast.
        const resume = (): void => {
            if (globalThis.document?.visibilityState === 'hidden') return;
            void this.restoreRoomAfterReconnect();
        };
        globalThis.addEventListener?.('pageshow', resume);
        globalThis.document?.addEventListener?.('visibilitychange', resume);
        this.disposers.push(() => globalThis.removeEventListener?.('pageshow', resume));
        this.disposers.push(() => globalThis.document?.removeEventListener?.('visibilitychange', resume));
    }

    public async enterRoom(roomId: number): Promise<PdkRoom> {
        if (!Number.isSafeInteger(roomId) || roomId <= 0) throw new Error('CommonPdk 房间ID无效');
        const packet = await this.client.request<unknown>('common.room.state_req', { roomID: roomId });
        this.applyAuthoritativePacket(packet, true);
        if (Number(this.manager.GetEnterRoomID()) !== roomId) {
            throw new Error('CommonPdk 完整房间信息未初始化');
        }
        // CommonRoom owns the visual mount.  Announce readiness only after the
        // authoritative snapshot has committed to the gameplay model; no
        // legacy SceneManager/FormManager callback may mount a second shell.
        this.options.onRoomReady?.(this.room);
        return this.room;
    }

    public getRoom(): PdkRoom {
        return this.room;
    }

    public getUserId(): number {
        return this.options.playerId;
    }

    public getRoomManager(): PdkRoomManager {
        return this.manager;
    }

    public getRoomPosManager(): PdkRoomPosManager {
        return this.roomPos;
    }

    public getRoomSet(): PdkRoomSet {
        return this.roomSet;
    }

    public getGameCode(): PdkBusinessCode {
        return this.options.gameCode;
    }

    public arrangementEnabled(): boolean {
        if (resolvePdkGameplayCapabilities(this.options.gameCode).arrangementMode !== 'enabled') return false;
        const ruleOptions = this.room.GetRoomConfig()?.ruleOptions;
        if (!ruleOptions || typeof ruleOptions !== 'object') {
            throw new Error('CommonPdk 权威 ruleOptions 缺失');
        }
        const visibility = String(ruleOptions.playedCardVisibility ?? '');
        if (visibility !== 'LAST_ONLY' && visibility !== 'ALL_IN_ORDER') {
            throw new Error('CommonPdk 权威 playedCardVisibility 无效');
        }
        return visibility === 'ALL_IN_ORDER';
    }

    public currentPlayArrowEnabled(): boolean {
        return resolvePdkGameplayCapabilities(this.options.gameCode).currentPlayArrow === 'enabled';
    }

    public supportsManualStart(): boolean {
        return typeof this.options.manualStart === 'function';
    }

    public manualStart(): Promise<unknown> {
        return this.options.manualStart?.() ?? Promise.reject(new Error('当前玩法不支持手动开始'));
    }

    public request<T = unknown>(event: string, body: unknown): Promise<T> {
        if (event === 'common.room.continue_req') {
            const phase = String(this.roomSet.GetRoomSetProperty('authorityPhase') ?? '').toUpperCase();
            if (phase.length > 0 && !isContinuableSettlementPhase(phase)) {
                console.info('[CommonPdkContinueSuppressed]', { phase, reason: 'round-in-progress' });
                return Promise.resolve(undefined as T);
            }
        }
        const source = body && typeof body === 'object' && !Array.isArray(body)
            ? body as Record<string, unknown> : {};
        const currentRound = Number(this.roomSet.GetRoomSetProperty('roundNo')
            ?? this.room.GetRoomProperty('setID') ?? 0);
        const protocolSetId = Number.isSafeInteger(currentRound) && currentRound > 0 ? currentRound - 1 : 0;
        const authorityBody = {
            ...source,
            roundNo: source.roundNo ?? protocolSetId,
            playVersion: source.playVersion ?? this.room.GetRoomConfigByProperty('playVersion'),
        };
        const dispatchEvent = `poker.${this.options.gameCode}.dispatch`;
        if (event === 'common.room.dispatch') {
            const command = String(source.command ?? '').trim();
            if (!command) return Promise.reject(new Error('公共房间请求缺少 command'));
            return this.client.request<unknown>(event, { ...authorityBody, action: command })
                .then((packet) => this.unwrapDispatchPayload(packet) as T);
        }
        const canonicalLifecycleCommand = CANONICAL_ROOM_LIFECYCLE_COMMANDS.has(event);
        const requestEvent = canonicalLifecycleCommand ? event : dispatchEvent;
        const requestBody = canonicalLifecycleCommand || event === dispatchEvent ? authorityBody : {
            roundNo: authorityBody.roundNo,
            playVersion: authorityBody.playVersion,
            action: event,
            payload: source,
            ...(typeof source.idempotencyKey === 'string'
                ? { idempotencyKey: source.idempotencyKey } : {}),
        };
        return this.client.request<unknown>(requestEvent, requestBody)
            .then((packet) => {
                // Every successful canonical lifecycle mutation returns the
                // committed authoritative room view. Apply it before resolving
                // the user action; otherwise controls can re-enable against the
                // previous state and submit a second, now-stale mutation. The
                // existing projector validates identity/version/completeness and
                // throws before mutating when a response is not authoritative.
                if (canonicalLifecycleCommand) this.applyAuthoritativePacket(packet, false);
                return this.unwrapDispatchPayload(packet) as T;
            });
    }

    /** One in-flight request per user action; a rejected request is always released for retry. */
    public action<T = unknown>(key: string, event: string, body: unknown): Promise<T> {
        if (this.disposed || this.terminalStateVersion >= 0) return Promise.reject(new Error('房间会话已结束'));
        const pending = this.pendingActions.get(key);
        if (pending) return pending as Promise<T>;
        const requestBody = this.withActionIdempotency(body);
        console.info('[CommonPdkActionIntent]', {
            roomId: this.authorityRoomId,
            playerId: this.options.playerId,
            actionKey: key,
            event,
            operationId: String((body as Record<string, unknown> | null)?.operationId ?? ''),
            idempotencyKey: String(requestBody.idempotencyKey),
        });
        const request = this.request<T>(event, requestBody).finally(() => {
            if (this.pendingActions.get(key) === request) this.pendingActions.delete(key);
        });
        this.pendingActions.set(key, request);
        return request;
    }

    /**
     * Allocate one identity per user intent. StableTransportFacade keeps this key
     * unchanged only when replaying that same intent after a connection switch;
     * a later click always receives a new key even inside the same authority turn.
     */
    private withActionIdempotency(body: unknown): Record<string, unknown> {
        const source = body && typeof body === 'object' && !Array.isArray(body)
            ? body as Record<string, unknown> : {};
        const explicit = typeof source.idempotencyKey === 'string' ? source.idempotencyKey.trim() : '';
        if (explicit) return source;
        this.actionAttemptSequence = this.actionAttemptSequence >= Number.MAX_SAFE_INTEGER
            ? 1 : this.actionAttemptSequence + 1;
        const randomUuid = globalThis.crypto?.randomUUID?.();
        const nonce = randomUuid || `${Date.now().toString(36)}-${this.actionAttemptSequence.toString(36)}`;
        return {
            ...source,
            idempotencyKey: `pdk:${this.authorityRoomId}:${this.options.playerId}:${nonce}`.slice(0, 128),
        };
    }

    public reconcileAuthority(): void {
        this.scheduleAuthorityReconcile();
    }

    /** Consumes the authoritative terminal marker returned to the final dissolve voter. */
    public acceptDissolveVoteResult(result: unknown): boolean {
        if (this.disposed || !result || typeof result !== 'object' || Array.isArray(result)) return false;
        const body = this.unwrapDispatchPayload(result) as Record<string, unknown>;
        if (!body || typeof body !== 'object') return false;
        const phase = String(body.phase ?? '').toUpperCase();
        if (body.roomTerminal !== true && body.dissolved !== true && phase !== 'DISSOLVED') return false;
        const roomId = Number(body.roomId ?? this.authorityRoomId);
        if (roomId !== this.authorityRoomId || roomId <= 0) return false;
        const stateVersion = Number(body.stateVersion ?? this.authorityStateVersion + 1);
        if (Number.isSafeInteger(stateVersion) && stateVersion < this.authorityStateVersion) return false;
        if (body.seats && body.ownerId) {
            try {
                // The final ballot response can be the only full terminal
                // packet before the authority closes the game route.
                this.applyAuthoritativePacket({ ...body, dissolved: true, phase: 'DISSOLVED' }, false);
                return true;
            } catch (error: unknown) {
                console.warn('[PdkRuntime] terminal full view unavailable', error);
            }
        }
        this.signalDissolved(roomId, Number.isSafeInteger(stateVersion) ? stateVersion : this.authorityStateVersion + 1,
            String(body.roomTerminalReason ?? body.dissolveReason ?? 'ROOM_DISSOLVED'), String(body.operationId ?? ''));
        return true;
    }

    /** Display only the last validated authority totals, never the aborted hand's point list. */
    public dissolvedFinalSettlement(roomId: number): Record<string, unknown> | null {
        const view = this.latestAuthorityView;
        if (!view || view.roomId !== roomId) throw new Error('房间大结算的权威数据未就绪');
        if (view.roundNo === 0 && view.started !== true) return null;
        const completedRounds = Math.max(0, view.roundNo - (view.finished === true ? 0 : 1));
        const scoreScale = view.scoreScale === 100 ? 100 : 1;
        const players: Array<Record<string, unknown>> = [];
        const recordPosInfosList: Array<Record<string, unknown>> = [];
        for (const [key, raw] of Object.entries(view.seats)) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
            const seat = raw as Record<string, unknown>;
            const pos = Number(key), pid = Number(seat.playerId);
            if (!Number.isSafeInteger(pos) || pos < 0 || !Number.isSafeInteger(pid) || pid <= 0) continue;
            const known = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
            const point = known(seat.totalScore) ? seat.totalScore / scoreScale : completedRounds === 0 ? 0 : undefined;
            players.push({ pos, pid, name: String(seat.displayName ?? seat.name ?? ('玩家' + pid)),
                headImageUrl: String(seat.avatarUrl ?? seat.headImageUrl ?? '') });
            recordPosInfosList.push({ pos, pid, point,
                winCount: known(seat.winCount) ? seat.winCount : undefined,
                loseCount: known(seat.loseCount) ? seat.loseCount : undefined });
        }
        return {
            roomId, roomKey: roomId, setCnt: completedRounds, roundLimit: view.roundLimit, dissolved: true,
            endSec: view.dissolved === true ? view.serverEpochMillis : undefined,
            players, recordPosInfosList,
        };
    }

    private signalDissolved(roomId: number, stateVersion: number, reason: string, operationId = ''): void {
        if (this.disposed || this.terminalStateVersion >= stateVersion) return;
        this.terminalStateVersion = stateVersion;
        this.authorityPhase = 'DISSOLVED';
        this.room.ClearDissolve();
        this.activeDissolveApplicant = 0;
        this.appliedDissolveVotes.clear();
        this.options.onEvent?.('CommonPdk_DissolveRoom', { roomId, stateVersion, operationId, reason });
    }

    public competeDealer(compete: boolean): Promise<unknown> {
        return this.action(`competeDealer:${compete}`, `poker.${this.options.gameCode}.dispatch`, {
            action: 'robDealer',
            payload: { compete },
        });
    }

    public on(event: string, listener: (body: unknown) => void): () => void {
        return this.client.on(event, listener);
    }

    public destroy(): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.authorityReconcileTimer) globalThis.clearTimeout(this.authorityReconcileTimer);
        this.authorityReconcileTimer = 0;
        if (this.roomRestoreRetryTimer) globalThis.clearTimeout(this.roomRestoreRetryTimer);
        this.roomRestoreRetryTimer = 0;
        for (const dispose of this.disposers.splice(0)) dispose();
        this.manager.OnReload();
        this.pendingActions.clear();
    }

    private registerCommonRoomEvents(): void {
        const emit = (event: string, body: unknown) => this.options.onEvent?.(event, body);
        const listen = (packet: string, handler: (body: any) => void) => {
            this.disposers.push(this.client.on(packet, handler));
        };
        listen('CommonPdk_PosContinueGame', (body) => {
            this.room.OnPosContinueGame(body.pos);
            emit('CommonPdk_PosContinueGame', body);
        });
        listen('CommonPdk_PosReadyChg', (body) => {
            if (this.roomPos.OnPosReadyChg(body.pos, body.isReady)) emit('CommonPdk_PosReadyChg', body);
        });
        listen('CommonPdk_PosUpdate', (body) => {
            if (this.roomPos.OnPosUpdate(body.pos, body.posInfo)) emit('CommonPdk_PosUpdate', body);
        });
        listen('CommonPdk_PosLeave', (body) => {
            const clientPos = this.roomPos.GetClientPos();
            this.room.OnPosLeave(body.pos);
            if (Number(body.ownerID) > 0) this.room.UpdateOwnerID(body.ownerID);
            emit('CommonPdk_PosLeave', body);
            if (Number(body.pos) === Number(clientPos) && !body.beKick) this.options.onExit?.('authority-left');
        });
        listen('CommonPdk_Dissolve', (body) => {
            if (this.authorityRoomId > 0) {
                this.signalDissolved(this.authorityRoomId, this.authorityStateVersion + 1,
                    String(body?.reason ?? 'ROOM_DISSOLVED'));
            } else emit('CommonPdk_DissolveRoom', body);
        });
        listen('CommonPdk_StartVoteDissolve', (body) => {
            emit('CommonPdk_StartVoteDissolve', this.room.OnStartVoteDissolve(body.createPos, body.endSec));
        });
        listen('CommonPdk_PosDealVote', (body) => emit('PosDealVote', this.room.OnPosDealVote(body.pos, body.agreeDissolve)));
        listen('CommonPdk_LostConnect', (body) => {
            const players = this.roomPos.GetRoomAllUserInfo();
            for (const key of Object.keys(players)) {
                if (Number(players[key]?.pid) === Number(body.pid)) {
                    this.roomPos.SetUserOfflineState(key, body.isLostConnect, body.isShowLeave);
                    break;
                }
            }
            emit('PlayerOffline', body);
        });
        listen('CommonPdk_Trusteeship', (body) => {
            const players = this.roomPos.GetRoomAllUserInfo();
            const player = players[body.pos];
            if (player && (!body.pid || Number(player.pid) === Number(body.pid))) player.trusteeship = Boolean(body.trusteeship);
            emit('SPlayer_Trusteeship', body);
        });
        listen('CommonPdk_SendGift', (body) => emit('GameGift', body));
    }

    private async restoreRoomAfterReconnect(): Promise<void> {
        if (this.disposed || this.terminalStateVersion >= 0) return;
        if (this.resumePending) return this.resumePending;
        const pending = this.restoreRoomSnapshot();
        this.resumePending = pending;
        try { await pending; } finally { if (this.resumePending === pending) this.resumePending = null; }
    }

    private scheduleAuthorityReconcile(): void {
        if (this.disposed || this.authorityRoomId <= 0 || this.authorityReconcilePending || this.authorityReconcileTimer) return;
        this.authorityReconcileTimer = globalThis.setTimeout(() => {
            this.authorityReconcileTimer = 0;
            if (this.disposed || this.authorityRoomId <= 0 || this.authorityReconcilePending) return;
            const pending = this.reconcileAuthoritativeState();
            this.authorityReconcilePending = pending;
            void pending.finally(() => {
                if (this.authorityReconcilePending === pending) this.authorityReconcilePending = null;
            });
        }, 40);
    }

    private async reconcileAuthoritativeState(): Promise<void> {
        const roomId = this.authorityRoomId;
        try {
            const packet = await this.client.request('common.room.state_req', { roomID: roomId });
            if (this.disposed || roomId !== this.authorityRoomId) return;
            this.applyAuthoritativePacket(packet, false);
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error ?? '');
            const dissolve = this.room.GetRoomProperty('dissolve');
            const terminalRoom = /room (?:is )?dissolved|room (?:not found|does not exist)|room authority is not active|room route not found|request_not_found|\b3001\b/i.test(message);
            const revokedMember = /authentication required|player (?:is )?not (?:a room member|seated)|\b1002\b/i.test(message);
            if (!this.disposed && (terminalRoom || (dissolve && typeof dissolve === 'object' && revokedMember))) {
                // 2.2.2 used the server's Dissolve broadcast as the sole terminal
                // boundary. Protocol V2 may remove the room before the final push is
                // delivered. A definitive room terminal response remains authoritative
                // even after the local ballot payload has been cleared by an earlier ack.
                if (terminalRoom) this.signalDissolved(roomId, this.authorityStateVersion + 1, 'ROOM_DISSOLVED');
                else if (this.terminalStateVersion < 0) this.options.onExit?.('room-not-found');
                return;
            }
            // A failed opportunistic reconciliation must not eject a player. The normal
            // reconnect path remains responsible for visible connection failures.
            if (!this.disposed) console.warn('[PdkRuntime] 权威状态对账失败', error);
        }
    }

    private async restoreRoomSnapshot(): Promise<void> {
        const roomId = Number(this.manager.GetEnterRoomID());
        if (!Number.isSafeInteger(roomId) || roomId <= 0) return;
        try {
            const packet = await this.client.request('common.room.state_req', { roomID: roomId });
            if (this.disposed) return;
            this.applyAuthoritativePacket(packet, true);
            if (Number(this.manager.GetEnterRoomID()) !== roomId) throw new Error('重连房间信息不一致');
            this.roomRestoreAttempt = 0;
            if (this.roomRestoreRetryTimer) globalThis.clearTimeout(this.roomRestoreRetryTimer);
            this.roomRestoreRetryTimer = 0;
            this.options.onEvent?.('CommonPdk_Reconnected', { roomID: roomId });
            this.options.onRoomReady?.(this.room);
        } catch (error: unknown) {
            if (this.disposed) return;
            const message = error instanceof Error ? error.message : String(error ?? '');
            const terminalRoom = /room (?:is )?dissolved|room (?:not found|does not exist)|room authority is not active|room route not found|request_not_found|\b3001\b/i.test(message);
            if (terminalRoom) {
                console.info('[CommonPdkReconnect] authoritative-room-terminal', {
                    roomId,
                    playerId: this.options.playerId,
                    operationId: 'ROOM_SNAPSHOT_RESTORE',
                    stateVersion: this.authorityStateVersion,
                    reason: message,
                });
                if (this.terminalStateVersion < 0) {
                    if (this.activeDissolveApplicant > 0 && /dissolved|room (?:not found|does not exist)|room route not found/i.test(message)) {
                        this.signalDissolved(roomId, this.authorityStateVersion + 1, 'ROOM_DISSOLVED');
                    } else this.options.onExit?.('room-not-found');
                }
                return;
            }
            const attempt = ++this.roomRestoreAttempt;
            if (attempt === 1) this.options.onMessage?.('连接恢复失败，正在自动重试');
            if (attempt <= 3 || attempt % 12 === 0) {
                console.warn('[CommonPdkReconnect] transient-restore-failed', {
                    roomId,
                    playerId: this.options.playerId,
                    operationId: 'ROOM_SNAPSHOT_RESTORE',
                    stateVersion: this.authorityStateVersion,
                    attempt,
                    retryDelayMs: Math.min(5_000, 250 * (2 ** Math.min(attempt - 1, 5))),
                    error: message,
                });
            }
            if (this.roomRestoreRetryTimer) return;
            const retryDelayMs = Math.min(5_000, 250 * (2 ** Math.min(attempt - 1, 5)));
            this.roomRestoreRetryTimer = globalThis.setTimeout(() => {
                this.roomRestoreRetryTimer = 0;
                void this.restoreRoomAfterReconnect();
            }, retryDelayMs);
        }
    }

    private unwrapDispatchPayload(packet: unknown): unknown {
        if (!packet || typeof packet !== 'object' || !('payload' in packet)) return packet;
        return (packet as { payload: unknown }).payload;
    }

    private applyAuthoritativePacket(packet: unknown, force: boolean): void {
        if (this.disposed) return;
        const { view, snapshot } = projectPdkAuthoritativeView(packet, this.options.playerId);
        if (this.authorityRoomId === view.roomId && this.terminalStateVersion >= 0 && !view.dissolved) return;
        const deadlineForFingerprint = view.operationDeadline && typeof view.operationDeadline === 'object'
            ? view.operationDeadline as Record<string, unknown> : {};
        const latestActionForFingerprint = view.tableLastOperation;
        const latestActionRecord = latestActionForFingerprint && typeof latestActionForFingerprint === 'object'
            ? latestActionForFingerprint as Record<string, unknown> : {};
        const seatFingerprint = Object.entries(view.seats ?? {})
            .sort(([left], [right]) => Number(left) - Number(right))
            .map(([seatId, value]) => {
                const seat = value && typeof value === 'object' ? value as Record<string, unknown> : {};
                return [seatId, Number(seat.playerId ?? 0), Boolean(seat.ready), Boolean(seat.offline), Boolean(seat.hosting)].join(':');
            })
            .join(',');
        // Two delivery channels may carry the same stateVersion. The projected
        // comparison is the current response target, so it must take part in
        // de-duplication; otherwise a late 77 comparison can be discarded and
        // Hint will incorrectly keep its earlier empty response cache.
        const projectedSet = snapshot.set && typeof snapshot.set === 'object'
            ? snapshot.set as Record<string, unknown> : {};
        const projectedComparison = projectedSet.comparisonState && typeof projectedSet.comparisonState === 'object'
            ? projectedSet.comparisonState as Record<string, unknown> : {};
        const comparisonCards = Array.isArray(projectedComparison.cards)
            ? projectedComparison.cards.map(Number).filter(Number.isFinite) : [];
        const comparisonFingerprint = [
            Boolean(projectedSet.trickReset),
            Number(projectedComparison.trickId ?? 0),
            Number(projectedComparison.leadSeat ?? -1),
            String(projectedComparison.cardType ?? projectedComparison.type ?? 0),
            comparisonCards.join(','),
            String(projectedComparison.operationId ?? ''),
        ].join(':');
        const stateFingerprint = [
            view.phase,
            view.currentSeat,
            Number(view.trickId ?? 0),
            String(view.operationId || deadlineForFingerprint.operationId || latestActionRecord.operationId || ''),
            Array.isArray(view.tableOperations) ? view.tableOperations.length : 0,
            seatFingerprint,
            comparisonFingerprint,
        ].join('|');
        if (!force && view.roomId === this.authorityRoomId) {
            if (view.stateVersion < this.authorityStateVersion) return;
            // The common and game-specific push channels can legally deliver two
            // projections with the same committed version. Drop only an identical
            // projection; otherwise the second packet may contain the new turn seat
            // and operation id that the first envelope did not carry.
            if (view.stateVersion === this.authorityStateVersion
                && stateFingerprint === this.authorityStateFingerprint) return;
        }
        const firstView = Number(this.manager.GetEnterRoomID()) !== view.roomId;
        if (firstView) this.manager.applyAuthoritativeRoomSnapshot(snapshot);
        else this.room.OnInitRoomData(snapshot);
        this.publishCommonRoomSeats(view);
        const previousPhase = this.authorityPhase;
        this.authorityRoomId = view.roomId;
        this.authorityStateVersion = view.stateVersion;
        this.authorityStateFingerprint = stateFingerprint;
        this.authorityPhase = view.phase;
        this.latestAuthorityView = view;
        const deadline = view.operationDeadline && typeof view.operationDeadline === 'object'
            ? view.operationDeadline as Record<string, unknown> : {};
        const lastActionValue = view.tableLastOperation;
        const lastAction = lastActionValue && typeof lastActionValue === 'object'
            ? lastActionValue as Record<string, unknown> : {};
        const authorityOperationId = String(view.operationId || deadline.operationId || lastAction.operationId || '');
        console.info('[CommonRoomState]', {
            roomId: view.roomId,
            stateVersion: view.stateVersion,
            serverSeq: Number(view.serverSeq ?? 0),
            phase: view.phase, // Settlement recovery diagnostics are part of the authoritative envelope.
            operationId: authorityOperationId,
            turnSeat: view.currentSeat,
            trickId: Number(view.trickId ?? 0),
            tableOperationCount: Array.isArray(view.tableOperations) ? view.tableOperations.length : 0,
        });
        const liveDealBoundary = previousPhase !== view.phase
            && (Boolean(previousPhase) || !force)
            && (view.phase === 'PLAYING' || view.phase === 'COMPETE_DEALER');
        this.options.onEvent?.('CommonPdk_AuthoritativeState', {
            ...view,
            staticRestore: force,
            dealBoundary: liveDealBoundary,
        });
        if (Boolean(view.dissolved)) {
            this.signalDissolved(view.roomId, view.stateVersion,
                String(view.dissolveReason ?? 'ROOM_DISSOLVED'), authorityOperationId);
            return;
        }
        this.applyDissolveVote(view);
        const settlementPhase = isContinuableSettlementPhase(view.phase);
        if (settlementPhase && (force || !previousPhase || previousPhase !== view.phase)) {
            const rawSetEnd = this.roomSet.GetRoomSetProperty('setEnd') ?? {};
            const setEnd = {
                ...rawSetEnd,
                roomId: view.roomId,
                roundNo: view.roundNo,
                shuffleSequence: view.shuffleSequence,
                stateVersion: view.stateVersion,
                operationId: authorityOperationId,
                authorityPhase: view.phase,
                staticRestore: force,
            };
            console.info('[CommonRoomSetEnd]', {
                roomId: view.roomId, stateVersion: view.stateVersion,
                operationId: authorityOperationId, phase: view.phase,
                staticRestore: force, matchFinished: Boolean(setEnd.matchFinished),
            });
            this.options.onEvent?.('CommonPdkSetEnd', setEnd);
            const setInfo = (snapshot as Record<string, unknown>).set as Record<string, unknown> | undefined;
            if (Boolean(setInfo?.matchFinished)) {
                const roomEnd = { roomId: view.roomId, ...setEnd };
                this.room.OnRoomEnd(roomEnd);
                this.options.onEvent?.('RoomEnd', roomEnd);
            }
        }
        // A live create/join response may already be the first PLAYING snapshot.
        // It has no previous phase, but it is still the authoritative deal
        // boundary and must drive the shared deal animation once. A forced
        // restore is a static projection and must never replay that animation.
        if (previousPhase !== view.phase && (Boolean(previousPhase) || !force)) {
            this.options.onEvent?.('CommonPdk_AuthoritativePhaseChanged', {
                roomId: view.roomId,
                from: previousPhase,
                to: view.phase,
                stateVersion: view.stateVersion,
                staticRestore: force,
            });
        }
    }

    /** Projects PDK's already-authoritative room view into the shared seat contract. */
    private publishCommonRoomSeats(view: ReturnType<typeof projectPdkAuthoritativeView>['view']): void {
        const localSeatId = Number(this.roomPos.GetClientPos());
        if (!Number.isSafeInteger(localSeatId) || localSeatId < 0 || localSeatId >= view.playerCount) return;
        const seats = Array.from({ length: view.playerCount }, (_, seatId) => {
            const source = view.seats[String(seatId)];
            const seat = source && typeof source === 'object' && !Array.isArray(source)
                ? source as Record<string, unknown> : {};
            const playerId = Number(seat.playerId ?? 0);
            if (!Number.isSafeInteger(playerId) || playerId <= 0) {
                return Object.freeze({ seatId, occupied: false });
            }
            const displayName = String(seat.name ?? '').trim() || `玩家${playerId}`;
            const rawScore = Number(seat.totalScore ?? 0);
            const avatarUrl = String(seat.headImageUrl ?? '').trim();
            return Object.freeze({
                seatId,
                occupied: true,
                playerId,
                displayName,
                score: Number.isFinite(rawScore) ? rawScore : 0,
                ready: seat.ready === true,
                // The shared public-seat schema treats an absent avatar as
                // optional.  Do not publish an empty string: it makes the
                // entire seat snapshot invalid and prevents CommonHead render.
                ...(avatarUrl ? { avatarUrl } : {}),
            });
        });
        ProtocolClient.publishCommonRoomSnapshot(view.roomId, Object.freeze({
            seatCount: view.playerCount,
            localSeatId,
            seats: Object.freeze(seats),
            rounds: { current: view.roundNo, total: view.roundLimit },
        }), Object.freeze({ stateVersion: view.stateVersion, roundNo: view.roundNo }));
    }

    private applyDissolveVote(view: PdkAuthoritativeRoomView): void {
        const raw = view.dissolveVote;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Number.isSafeInteger(Number(raw.applicantId))) {
            if (this.activeDissolveApplicant > 0) this.room.ClearDissolve();
            this.activeDissolveApplicant = 0;
            this.appliedDissolveVotes.clear();
            return;
        }
        const applicantId = Number(raw.applicantId);
        const applicantSeat = Object.entries(view.seats).find(([, value]) =>
            Number((value as Record<string, unknown>)?.playerId) === applicantId)?.[0];
        if (applicantSeat === undefined) return;
        const votes = raw.votes && typeof raw.votes === 'object' && !Array.isArray(raw.votes)
            ? raw.votes as Record<string, unknown> : {};
        const rejected = String(view.dissolveReason ?? '') === 'VOTE_REJECTED';
        if (rejected) {
            const rejectedUser = Object.entries(votes).find(([, approved]) => !Boolean(approved));
            const rejectedSeat = rejectedUser && Object.entries(view.seats).find(([, value]) =>
                Number((value as Record<string, unknown>)?.playerId) === Number(rejectedUser[0]))?.[0];
            this.options.onEvent?.('CommonPdk_DissolveVoteRejected', {
                roomId: view.roomId,
                stateVersion: view.stateVersion,
                rejectedSeat: rejectedSeat === undefined ? undefined : Number(rejectedSeat),
            });
            this.activeDissolveApplicant = 0;
            this.appliedDissolveVotes.clear();
            return;
        }
        if (this.activeDissolveApplicant !== applicantId) {
            this.activeDissolveApplicant = applicantId;
            this.appliedDissolveVotes.clear();
            const endSec = Number(raw.deadlineEpochMillis ?? 0) / 1000;
            this.options.onEvent?.('CommonPdk_StartVoteDissolve',
                this.room.OnStartVoteDissolve(Number(applicantSeat), endSec));
        }
        for (const [playerId, approved] of Object.entries(votes)) {
            // Authority only exposes affirmative votes while the ballot is active.
            if (!Boolean(approved)) continue;
            const seat = Object.entries(view.seats).find(([, value]) =>
                Number((value as Record<string, unknown>)?.playerId) === Number(playerId))?.[0];
            if (seat === undefined || this.appliedDissolveVotes.get(Number(seat)) === Boolean(approved)) continue;
            this.appliedDissolveVotes.set(Number(seat), Boolean(approved));
            this.options.onEvent?.('PosDealVote', this.room.OnPosDealVote(Number(seat), Boolean(approved)));
        }
    }
}
