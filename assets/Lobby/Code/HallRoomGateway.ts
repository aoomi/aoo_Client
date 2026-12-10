import {
    ProductionApiClient,
    ProductionApiError,
    type AccessTokenSource,
    type SessionRefresher,
    type SessionRefreshPolicy,
} from '../../Common/Code/Runtime/Activity/ProductionApiClient';
import { resolveRuntimeEndpoints } from '../../Common/Code/Runtime/config/RuntimeEndpoints';
import { resolvePublishedRoomBundle } from '../../Common/Code/Runtime/navigation/PublishedRoomResourceRoute';
import type { RoomLifecycleGateway } from '../../Common/Code/Runtime/room/RoomLifecycleGateway';

export interface HallPlayFilter {
    regionCode: string; parentRegionCode?: string; regionType: 'ALL' | 'GLOBAL' | 'PROVINCE' | 'CITY' | 'DISTRICT';
    displayName: string; path?: string; depth: number;
}
export interface HallCatalogGame {
    gameId: number; gameCode: string; displayName: string; categoryCode: string; familyCode: string;
    playVersion: string; classificationRegionCode: string; classificationName: string;
    regionType: string; parentRegionCode?: string; parentRegionName?: string;
}
export interface HallRoomBaseScoreInput {
    key: 'baseScoreDisplay';
    min: number;
    max: number;
    decimalPlaces: number;
    maxCharacters: number;
    defaultValue: number;
}
export interface HallRoomConfiguration {
    gameId: number; classificationRegionCode: string; playVersion: string;
    releaseId: number; indexGeneration: number;
    rules: Record<string, unknown>; ui: {
        configurationSource?: 'NEWSERVER_XML';
        fields?: HallRoomRuleField[];
        roomRuleSourceHash?: string;
        smallSettleTemplate?: string;
        bigSettleTemplate?: string;
        xmlGroupFormat?: 'chess-groups-v1';
        roomCardCosts?: Record<string, number>;
        roomCardKeyFormula?: string;
        baseScoreInput?: HallRoomBaseScoreInput;
    };
    xmlGroupData?: { definitions: Record<string, { array: number[] }> };
}
export interface HallRoomRuleOption {
    value: string | number | boolean;
    label: string;
    disabled?: boolean;
    helpText?: string;
    runtimeType?: number;
    parameters?: number[];
    ruleId?: number;
}
export interface HallRoomRuleField {
    readonly [key: string]: unknown;
    order?: number;
    helpText?: string;
    visible?: boolean;
    defaultCandidateIndexes?: number[];
    key: string; label: string; control?: string; required?: boolean; defaultValue?: unknown;
    options?: HallRoomRuleOption[]; disabled?: boolean; min?: number; max?: number; step?: number;
}
export interface HallRoomHandoff {
    roomId: number; gameId: number; gameCode: string; gameName: string; playVersion: string;
    authorityRoute: string; gameTicket: string; bundleName: string; sceneName: string;
    playFamily: string; smallSettleTemplate?: string; bigSettleTemplate?: string;
    ruleSnapshot?: Record<string, unknown>; ruleFields?: readonly HallRoomRuleField[];
    clubId?: number; state?: string; playerNum?: number; occupiedCount?: number; waitingFull?: boolean;
    roundNo?: number; roundLimit?: number;
}
interface HallRoomProjection {
    roomId: number; gameId: number; gameCode?: string; playVersion: string; route: string; bundleName: string; sceneName: string;
    rules?: Record<string, unknown>; classificationRegionCode?: string; configuration?: HallRoomConfiguration;
    clubId?: number; scopeType?: string; state?: string;
}
export interface HallRoomPreparation {
    room: HallRoomProjection;
    game: HallCatalogGame;
    configuration: HallRoomConfiguration;
}
interface HallClubTemplateReceipt extends Partial<HallRoomProjection> {
    roomKey?: unknown; resumed?: unknown;
    roomInstanceId?: unknown; lifecycleEpoch?: unknown; fencingToken?: unknown;
    runtimeIdentity?: unknown; roomLockMetadata?: unknown;
}

function hallRecord(value: unknown): Record<string, unknown> | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function hallPositiveWireId(value: unknown): string {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return String(value);
    return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value)
        && (value.length < 19 || value <= '9223372036854775807') ? value : '';
}
export interface HallActiveRoom {
    active: boolean; roomId?: number; gameId?: number; playVersion?: string; state?: string;
    route?: string; bundleName?: string; sceneName?: string; playFamily?: string;
    smallSettleTemplate?: string; bigSettleTemplate?: string;
    rules?: Record<string, unknown>;
    classificationRegionCode?: string;
    configuration?: HallRoomConfiguration;
    clubId?: number; playerNum?: number; occupiedCount?: number; waitingFull?: boolean;
    roundNo?: number; roundLimit?: number;
}
export interface HallQuickStartMembership {
    readonly roomId: number;
    readonly clubId: number;
    readonly gameId: number;
    readonly playVersion: string;
    readonly state: string;
    readonly scopeType: string;
}
export interface HallRoomConnectionTicket {
    authorityRoute: string;
    gameTicket: string;
}
export interface HallRoomScope {
    type: 'PERSONAL' | 'CLUB'; clubId?: number; templateCode?: string;
}
export interface HallAdmissionLocation { latitude: number; longitude: number; }
export interface HallHistoryPage { items: unknown[]; nextBeforeRoomId: number; hasMore: boolean; totalCount?: number; bigWinnerCount?: number; }
export interface HallHistoryDetail { roomId: number; rounds: unknown[]; }
export interface HallReplayChunk { roomId: number; setId: number; events: unknown[]; nextSequence: number; hasMore: boolean; contentHash: string; }
export interface HallReplayCodeResolution {
    type: 'SHORT' | 'LEGACY_11'; replayCode: string; roomId: number; setId: number;
    legacyGameType?: number;
}
export interface HallCurrentReplayCode { code: string; roomId: number; setId: number; status: 'ACTIVE' | 'EXPIRED'; }

export const CD299_ROOM_END_SELECTION_KEY = 'roomEndSelection';
const CD299_ROUND_COUNTS = new Set([10, 20, 30]);
const CD299_DURATION_MINUTES = new Set([30, 45, 60]);

/**
 * CD299 的结束条件是一个选择，而不是两个可同时存在的规则字段。发布仍保持
 * fail-closed 时，由共享建房页把旧的固定维度字段投影成同一个六选一控件。
 */
export function createRoomRuleFields(gameCode: string, fields: readonly HallRoomRuleField[], configurationSource?: string): HallRoomRuleField[] {
    if (configurationSource === 'NEWSERVER_XML') return fields.map(field => ({ ...field }));
    if (gameCode.trim().toLowerCase() !== 'chengdu2999') return fields.map(field => ({ ...field }));
    const endKeys = new Set([CD299_ROOM_END_SELECTION_KEY, 'roundCount', 'roomDurationMinutes']);
    const retained = fields.filter(field => !endKeys.has(field.key)).map(field => ({ ...field }));
    const replacedOrders = fields.filter(field => endKeys.has(field.key))
        .map(field => Number(field.order)).filter(Number.isFinite);
    retained.push({
        key: CD299_ROOM_END_SELECTION_KEY,
        label: '房间结束',
        control: 'radio',
        required: true,
        visible: true,
        disabled: false,
        order: replacedOrders.length ? Math.min(...replacedOrders) : 1,
        defaultValue: 'ROUND_COUNT:10',
        defaultCandidateIndexes: [4],
        options: [
            { value: 'DURATION_MINUTES:30', label: '30分钟' },
            { value: 'DURATION_MINUTES:45', label: '45分钟' },
            { value: 'DURATION_MINUTES:60', label: '60分钟' },
            { value: 'ROUND_COUNT:10', label: '10局' },
            { value: 'ROUND_COUNT:20', label: '20局' },
            { value: 'ROUND_COUNT:30', label: '30局' },
        ],
    });
    return retained.sort((left, right) => Number(left.order ?? 0) - Number(right.order ?? 0));
}

/** Convert the one CD299 selection into exactly one canonical request dimension. */
export function normalizeCreateRoomRules(gameCode: string, rules: Record<string, unknown>, configurationSource?: string): Record<string, unknown> {
    const normalized = { ...rules };
    if (configurationSource === 'NEWSERVER_XML') return normalized;
    if (gameCode.trim().toLowerCase() !== 'chengdu2999') return normalized;

    const selected = normalized[CD299_ROOM_END_SELECTION_KEY];
    const hasRoundCount = Object.prototype.hasOwnProperty.call(normalized, 'roundCount');
    const hasDuration = Object.prototype.hasOwnProperty.call(normalized, 'roomDurationMinutes');
    if (selected !== undefined && (hasRoundCount || hasDuration)) {
        throw new Error('扯旋房间结束条件只能选择一项');
    }
    delete normalized[CD299_ROOM_END_SELECTION_KEY];

    if (selected !== undefined) {
        if (typeof selected !== 'string') throw new Error('扯旋房间结束条件无效');
        const match = /^(ROUND_COUNT|DURATION_MINUTES):(\d+)$/.exec(selected);
        if (!match) throw new Error('扯旋房间结束条件无效');
        const value = Number(match[2]);
        if (match[1] === 'ROUND_COUNT') normalized.roundCount = value;
        else normalized.roomDurationMinutes = value;
    }

    const roundCount = normalized.roundCount;
    const duration = normalized.roomDurationMinutes;
    const hasCanonicalRound = Object.prototype.hasOwnProperty.call(normalized, 'roundCount');
    const hasCanonicalDuration = Object.prototype.hasOwnProperty.call(normalized, 'roomDurationMinutes');
    if (hasCanonicalRound === hasCanonicalDuration) throw new Error('扯旋房间结束条件必须且只能选择一项');
    if (hasCanonicalRound && (typeof roundCount !== 'number' || !Number.isInteger(roundCount)
        || !CD299_ROUND_COUNTS.has(roundCount))) {
        throw new Error('扯旋局数只能选择10局、20局或30局');
    }
    if (hasCanonicalDuration && (typeof duration !== 'number' || !Number.isInteger(duration)
        || !CD299_DURATION_MINUTES.has(duration))) {
        throw new Error('扯旋时长只能选择30分钟、45分钟或60分钟');
    }
    return normalized;
}

/** Canonical HTTPS boundary for room lifecycle before the realtime room connection exists. */
export class HallRoomGateway implements RoomLifecycleGateway {
    private static readonly joins = new Map<string, Promise<HallRoomHandoff>>();
    private static readonly leaves = new Map<string, Promise<unknown>>();
    private static readonly metadataCacheMs = 60_000;
    private readonly api: ProductionApiClient;
    private readonly gatewayInstanceId = ProductionApiClient.operationKey('hall-room-gateway');
    private readonly catalogCache = new Map<string, { expiresAt: number; value: Promise<HallCatalogGame[]> }>();
    private readonly configurationCache = new Map<string, { expiresAt: number; value: Promise<HallRoomConfiguration> }>();
    private readonly roomPreparationCache = new Map<number, { expiresAt: number; value: Promise<HallRoomPreparation> }>();
    private pending: Promise<HallRoomHandoff> | null = null;
    public constructor(token: AccessTokenSource, private readonly playerId: string, private readonly deviceFingerprint: () => string,
        refreshSession?: SessionRefresher, shouldRefreshSession?: SessionRefreshPolicy,
        private readonly authenticatedAccountId?: string,
    ) {
        this.api = new ProductionApiClient(token, playerId, undefined, undefined, refreshSession, shouldRefreshSession);
    }
    public create(gameCode: string, rules: Record<string, unknown>, scope: HallRoomScope = { type: 'PERSONAL' }, location?: HallAdmissionLocation,
        configurationRevision?: HallRoomConfiguration, jointDebugging = false): Promise<HallRoomHandoff> {
        if (this.pending) return this.pending;
        let normalizedRules: Record<string, unknown>;
        try {
            normalizedRules = normalizeCreateRoomRules(gameCode, rules, configurationRevision?.ui.configurationSource);
        } catch (error: unknown) {
            return Promise.reject(error);
        }
        this.pending = this.createOnce(gameCode, normalizedRules, scope, location, configurationRevision, jointDebugging).finally(() => { this.pending = null; });
        return this.pending;
    }
    public join(roomId: number): Promise<HallRoomHandoff>;
    public join(roomId: number, location: HallAdmissionLocation): Promise<HallRoomHandoff>;
    public join(roomId: number, location?: HallAdmissionLocation): Promise<HallRoomHandoff> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            return Promise.reject(new Error('请输入6位纯数字房间号'));
        }
        const joinKey = `${this.playerId}:${roomId}`;
        // An explicit admission starts a new membership lifecycle for this room.
        // Only this boundary may release a previously completed leave result.
        HallRoomGateway.leaves.delete(joinKey);
        const shared = HallRoomGateway.joins.get(joinKey);
        if (shared) return shared;
        if (this.pending) return this.pending;
        this.pending = this.joinOnce(roomId, location).finally(() => {
            this.pending = null;
            globalThis.setTimeout(() => HallRoomGateway.joins.delete(joinKey), 800);
        });
        HallRoomGateway.joins.set(joinKey, this.pending);
        return this.pending;
    }
    /** Read-only warmup; it never reserves a seat or issues a reusable game ticket. */
    public prepare(roomId: number, forceFresh = false): Promise<HallRoomPreparation> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            return Promise.reject(new Error('房间号无效，无法预热'));
        }
        const cached = this.roomPreparationCache.get(roomId);
        if (!forceFresh && cached && cached.expiresAt > Date.now()) return cached.value;
        const value = Promise.all([
            this.api.get<HallRoomPreparation['room']>(`/api/v2/hall/rooms/${roomId}`),
            this.catalog('ALL'),
        ]).then(async ([room, catalog]) => {
            const game = catalog.find(item => Number(item.gameId) === Number(room.gameId));
            if (!game) throw new Error('该房间玩法当前不可用，请联系房主重新创建');
            const configuration = room.configuration;
            if (!configuration || Number(configuration.gameId) !== Number(room.gameId)
                || configuration.playVersion !== room.playVersion
                || configuration.classificationRegionCode !== room.classificationRegionCode) {
                throw new Error('房间规则快照缺失或身份不匹配，无法恢复');
            }
            return {
                room: { ...room, bundleName: resolvePublishedRoomBundle(room.bundleName) },
                game,
                configuration,
            };
        }).catch((error: unknown) => {
            if (this.roomPreparationCache.get(roomId)?.value === value) this.roomPreparationCache.delete(roomId);
            throw error;
        });
        this.roomPreparationCache.set(roomId, { expiresAt: Date.now() + HallRoomGateway.metadataCacheMs, value });
        return value;
    }
    public leave(roomId: number): Promise<unknown> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            return Promise.reject(new Error('房间号无效'));
        }
        const leaveKey = `${this.playerId}:${roomId}`;
        const callId = ProductionApiClient.operationKey(`hall-room-leave-call:${roomId}`);
        const shared = HallRoomGateway.leaves.get(leaveKey);
        if (shared) {
            console.info('[HallRoomLifecycle] leave-request', {
                owner: 'HallRoomGateway.leave', stage: 'shared', callId,
                gatewayInstanceId: this.gatewayInstanceId, operationId: '', roomId, playerId: this.playerId,
            });
            return shared;
        }
        const leave = this.leaveOnce(roomId, callId);
        HallRoomGateway.leaves.set(leaveKey, leave);
        void leave.catch(() => {
            // A genuine failure is retryable. A successful leave remains the
            // page-wide authoritative result until an explicit join starts a new
            // membership lifecycle, covering delayed terminal recovery callbacks.
            if (HallRoomGateway.leaves.get(leaveKey) === leave) HallRoomGateway.leaves.delete(leaveKey);
        });
        return leave;
    }

    private async leaveOnce(roomId: number, callId: string): Promise<unknown> {
        const startedAt = Date.now();
        const identity = await this.leaveIdentity(roomId);
        const identityMs = Date.now() - startedAt;
        let result: unknown;
        let leaveError: unknown = null;
        const leaveOperationId = ProductionApiClient.operationKey(`hall-room-leave:${roomId}`);
        console.info('[HallRoomLifecycle] leave-request', {
            owner: 'HallRoomGateway.leave', stage: 'initial', callId,
            gatewayInstanceId: this.gatewayInstanceId, operationId: leaveOperationId,
            roomId, playerId: this.playerId,
        });
        try {
            result = await this.api.mutate('POST', `/api/v2/hall/rooms/${roomId}/leave`, identity,
                leaveOperationId);
        } catch (error: unknown) {
            leaveError = error;
        }
        // The successful Hall receipt is written only after Room Authority
        // confirms leaving and the authenticated account's Hall row is LEFT.
        // Keep the existing verification/reconciliation when evidence is missing.
        if (this.matchesAuthoritativeLeaveReceipt(roomId, result)) {
            console.info('[RoomExitTiming]', { stage: 'AUTHORITY_LEAVE_RECEIPT', identityMs, elapsedMs: Date.now() - startedAt });
            return result;
        }
        const active = await this.api.get<HallActiveRoom>('/api/v2/hall/rooms/active');
        if (active.active) throw new Error(`退出房间未完成，当前仍在房间 ${Number(active.roomId ?? 0)}`);
        // Hall 的成员状态不是牌桌座位是否已删除的证明。首个请求若在权威提交附近断线，
        // 不能只因 Hall 显示 inactive 就让客户端离场，否则其他玩家刷新仍会看见幽灵座位。
        // 使用新的幂等键重放一次；服务端会把“权威座位本就不存在”按已离房处理。
        if (leaveError && result === undefined) {
            const reconcileOperationId = ProductionApiClient.operationKey(`hall-room-leave-reconcile:${roomId}`);
            console.info('[HallRoomLifecycle] leave-request', {
                owner: 'HallRoomGateway.leave', stage: 'reconcile', callId,
                gatewayInstanceId: this.gatewayInstanceId, operationId: reconcileOperationId,
                roomId, playerId: this.playerId,
            });
            try {
                result = await this.api.mutate('POST', `/api/v2/hall/rooms/${roomId}/leave`, identity, reconcileOperationId);
            } catch (reconcileError: unknown) {
                // Recheck membership after the authority replay. This is stronger than
                // the first inactive read: it proves the rejected replay did not restore
                // or retain a recoverable Hall membership. The local runtime may only
                // exit on a known terminal room or the authority's explicit leave
                // rejection while Hall independently confirms no active membership.
                const reconciledActive = await this.api.get<HallActiveRoom>('/api/v2/hall/rooms/active');
                if (reconciledActive.active) throw reconcileError;
                const terminalRoom = await this.isAuthoritativelyTerminal(roomId);
                if (!terminalRoom && !this.isAuthorityLeaveRejection(reconcileError)) throw reconcileError;
                const production = reconcileError instanceof ProductionApiError ? reconcileError : null;
                console.info('[HallRoomLifecycle] terminal-leave-idempotent', {
                    roomId, playerId: this.playerId, operationId: reconcileOperationId,
                    stateVersion: 0, code: production?.code ?? '', status: production?.status ?? 0,
                    authorityEvidence: terminalRoom ? 'ROOM_TERMINAL' : 'INACTIVE_AFTER_AUTHORITY_REJECTION',
                    firstError: leaveError instanceof Error ? leaveError.message : String(leaveError),
                });
                return { left: true, alreadyTerminal: true };
            }
        }
        return result;
    }

    private matchesAuthoritativeLeaveReceipt(roomId: number, result: unknown): boolean {
        if (!this.authenticatedAccountId || !result || typeof result !== 'object' || Array.isArray(result)) return false;
        const receipt = result as { status?: unknown; roomId?: unknown; accountId?: unknown };
        if (receipt.status !== 'LEFT') return false;
        const wireId = (value: unknown): string => typeof value === 'string' ? value
            : typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : '';
        return wireId(receipt.roomId) === String(roomId) && wireId(receipt.accountId) === this.authenticatedAccountId;
    }

    private async isAuthoritativelyTerminal(roomId: number): Promise<boolean> {
        try {
            const room = await this.api.get<{ state?: unknown }>(`/api/v2/hall/rooms/${roomId}`);
            return /^(?:DISSOLVED|EXPIRED|CLOSED|FINISHED)$/.test(String(room.state ?? '').trim().toUpperCase());
        } catch (error: unknown) {
            if (!(error instanceof ProductionApiError)) throw error;
            return error.code === '3001' || error.code === 'ROOM_NOT_FOUND';
        }
    }

    private isAuthorityLeaveRejection(error: unknown): boolean {
        if (!(error instanceof ProductionApiError) || error.status !== 409) return false;
        return error.code === 'HALL_AUTHORITY_REJECTED' || error.code === 'ROOM_LEAVE_REJECTED';
    }
    public history(beforeRoomId = 0, limit = 20, startAt = 0, endAt = 0, clubId = 0): Promise<HallHistoryPage> {
        return this.api.get('/api/v2/hall/history', { beforeRoomId, limit, startAt, endAt, clubId });
    }
    public historyDetail(roomId: number): Promise<HallHistoryDetail> { return this.api.get(`/api/v2/hall/history/${roomId}`); }
    public replay(roomId: number, setId: number, afterSequence = 0, limit = 100): Promise<HallReplayChunk> { return this.api.get(`/api/v2/hall/replays/${roomId}/${setId}/chunks`, { afterSequence, limit }); }
    public resolveReplayCode(value: string): Promise<HallReplayCodeResolution> {
        return this.api.get('/api/v2/hall/replay-codes/resolve', { lookupType: 'REPLAY_CODE', value });
    }
    public currentReplayCode(roomId: number, setId: number): Promise<HallCurrentReplayCode> {
        return this.api.get('/api/v2/hall/replay-codes/current', { roomId, setId });
    }
    /** Read only the authenticated account's current membership; never issue a room ticket here. */
    public async readQuickStartMembership(): Promise<HallQuickStartMembership | null> {
        const active = await this.api.get<HallActiveRoom & { scopeType?: unknown }>('/api/v2/hall/rooms/active');
        if (active?.active === false) return null;
        const roomId = Number(active?.roomId ?? 0);
        const gameId = Number(active?.gameId ?? 0);
        if (active?.active !== true || !Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999
            || !Number.isSafeInteger(gameId) || gameId <= 0 || !active.playVersion?.trim()) {
            throw new Error('大厅未确认当前房间状态，请稍后重试');
        }
        return { roomId, gameId, clubId: Number(active.clubId ?? 0),
            playVersion: active.playVersion.trim(), state: String(active.state ?? ''),
            scopeType: String(active.scopeType ?? '') };
    }

    public async activeRoom(options: { readonly requireExplicitState?: boolean } = {}): Promise<HallRoomHandoff | null> {
        const room = await this.api.get<HallActiveRoom>('/api/v2/hall/rooms/active');
        if (options.requireExplicitState && (!room || (room.active !== false
            && (room.active !== true || !Number.isSafeInteger(Number(room.roomId)) || Number(room.roomId) <= 0)))) {
            throw new Error('大厅未确认活动房间状态，请稍后重试');
        }
        if (!room.active || !Number.isSafeInteger(Number(room.roomId))) return null;
        return this.handoffFromRoom({
            roomId: Number(room.roomId), gameId: Number(room.gameId), playVersion: String(room.playVersion ?? ''),
            route: String(room.route ?? ''), bundleName: String(room.bundleName ?? ''), sceneName: String(room.sceneName ?? ''),
            rules: room.rules, clubId: Number(room.clubId ?? 0), state: String(room.state ?? ''),
            classificationRegionCode: String(room.classificationRegionCode ?? ''), configuration: room.configuration,
            playerNum: Number(room.playerNum ?? 0), occupiedCount: Number(room.occupiedCount ?? 0),
            waitingFull: room.waitingFull === true, roundNo: Number(room.roundNo ?? 0),
            roundLimit: Number(room.roundLimit ?? 0),
        }, '活动房间玩法当前不可用，请联系房主重新创建');
    }
    /**
     * Complete a handoff after the Hall club-template transaction has already
     * created the room and committed this player's seat. Re-running join() would
     * first query membership that the same transaction just wrote, then fetch
     * metadata and finally issue a ticket. The room read and one-time ticket have
     * no ordering dependency, so keep only those two authoritative reads and run
     * them together on the click path.
     */
    public async resumeCommittedRoom(roomId: number): Promise<HallRoomHandoff> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            throw new Error('俱乐部房间号无效，请重新点击桌子');
        }
        const [prepared, ticket] = await Promise.all([
            this.prepare(roomId),
            this.issueRoomTicket(roomId, resolveRuntimeEndpoints().hallWebSocketUrl),
        ]);
        return this.handoff(prepared.room, prepared.game.gameCode, prepared.game.familyCode,
            prepared.configuration.ui, ticket);
    }
    /**
     * Materialize a visible Club template through Hall. Committed membership,
     * published metadata, one-time ticket and the final handoff all follow the
     * same lifecycle boundary as a personal or direct room entry.
     */
    public async createClubTemplateRoom(roomKey: string, clubId: number): Promise<number> {
        return (await this.commitClubTemplateRoom(roomKey, clubId)).roomId;
    }

    private async commitClubTemplateRoom(roomKey: string, clubId: number): Promise<{ roomId: number; receipt: HallClubTemplateReceipt }> {
        if (!roomKey.trim() || !Number.isSafeInteger(clubId) || clubId <= 0) {
            throw new Error('亲友圈桌信息无效，请刷新后重试');
        }
        const operationId = ProductionApiClient.operationKey(`hall-club-template:${clubId}:${roomKey}`);
        const receipt = await this.api.mutate<HallClubTemplateReceipt>(
            'POST', '/api/v2/hall/club-template-rooms', { roomKey, clubId }, operationId);
        const roomId = Number(receipt?.roomId ?? receipt?.roomKey ?? 0);
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            throw new Error('亲友圈房间创建失败，请重试');
        }
        return { roomId, receipt };
    }

    private committedTemplateProjection(receipt: HallClubTemplateReceipt, roomId: number, clubId: number): HallRoomProjection | null {
        if (receipt.resumed !== undefined && receipt.resumed !== false) return null;
        if (receipt.roomId !== roomId || (receipt.roomKey !== undefined && Number(receipt.roomKey) !== roomId)
            || receipt.scopeType !== 'CLUB' || Number(receipt.clubId) !== clubId
            || (receipt.state !== 'OPEN' && receipt.state !== 'ACTIVE')) return null;
        const { gameId, gameCode, playVersion, classificationRegionCode, bundleName, sceneName, route, configuration } = receipt;
        if (typeof gameId !== 'number' || !Number.isSafeInteger(gameId) || gameId <= 0
            || typeof gameCode !== 'string' || !gameCode.trim()
            || typeof playVersion !== 'string' || !playVersion.trim()
            || typeof classificationRegionCode !== 'string' || !classificationRegionCode.trim()
            || typeof bundleName !== 'string' || !bundleName.trim() || typeof sceneName !== 'string' || !sceneName.trim()
            || typeof route !== 'string' || !route.trim() || !hallRecord(receipt.rules)) return null;

        // Hall commits the immutable rules and authority lease in the same
        // response. Reuse it only if both are explicitly bound to this instance.
        const runtime = hallRecord(receipt.runtimeIdentity);
        const epoch = hallPositiveWireId(receipt.lifecycleEpoch);
        const fence = hallPositiveWireId(receipt.fencingToken);
        if (!runtime || runtime.lifecycleState !== 'ACTIVE' || typeof receipt.roomInstanceId !== 'string'
            || !receipt.roomInstanceId.trim() || receipt.roomInstanceId !== runtime.roomInstanceId
            || !epoch || epoch !== hallPositiveWireId(runtime.lifecycleEpoch)
            || !fence || fence !== hallPositiveWireId(runtime.fencingToken)) return null;
        const lock = hallRecord(receipt.roomLockMetadata);
        const release = hallPositiveWireId(configuration?.releaseId);
        const index = hallPositiveWireId(configuration?.indexGeneration);
        const ui = hallRecord(configuration?.ui);
        if (!configuration || Number(configuration.gameId) !== gameId || configuration.playVersion !== playVersion
            || configuration.classificationRegionCode !== classificationRegionCode || !ui
            || !lock || Number(lock.gameId) !== gameId || lock.playVersion !== playVersion
            || lock.regionCode !== classificationRegionCode || !release || release !== hallPositiveWireId(lock.releaseId)
            || !index || index !== hallPositiveWireId(lock.indexGeneration)
            || typeof lock.sourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(lock.sourceHash)
            || lock.sourceHash !== ui.roomRuleSourceHash) return null;
        // The Saga's authority lease says ACTIVE; its preceding Hall
        // confirmation already made the new room OPEN.
        return { roomId, clubId, gameId, gameCode, playVersion, classificationRegionCode, route,
            bundleName, sceneName, scopeType: 'CLUB', state: 'OPEN', rules: receipt.rules, configuration };
    }

    public async enterClubTemplateRoom(roomKey: string, clubId: number): Promise<HallRoomHandoff> {
        const startedAt = Date.now();
        const { roomId, receipt } = await this.commitClubTemplateRoom(roomKey, clubId);
        const committedAt = Date.now();
        const createdRoom = this.committedTemplateProjection(receipt, roomId, clubId);
        let metadataSource: 'create-receipt' | 'room-details' = 'room-details';
        let metadataMs = 0;
        let ticketMs = 0;
        const prepare = async (): Promise<HallRoomPreparation> => {
            if (createdRoom?.configuration) {
                const catalog = await this.catalog('ALL');
                const game = catalog.find(item => Number(item.gameId) === createdRoom.gameId
                    && item.gameCode?.trim().toLowerCase() === createdRoom.gameCode?.trim().toLowerCase()
                    && item.playVersion === createdRoom.playVersion
                    && item.classificationRegionCode === createdRoom.classificationRegionCode
                    && Boolean(item.familyCode?.trim()));
                if (game) {
                    metadataSource = 'create-receipt';
                    return { room: createdRoom, game, configuration: createdRoom.configuration };
                }
            }
            // Don't reuse stale room-instance metadata when a receipt is old,
            // partial or mismatched. This read remains authenticated.
            const prepared = await this.prepare(roomId, true);
            const actual = prepared.room;
            if (Number(actual.roomId) !== roomId || Number(actual.clubId) !== clubId || actual.scopeType !== 'CLUB'
                || (actual.gameCode && actual.gameCode.trim().toLowerCase() !== prepared.game.gameCode.trim().toLowerCase())) {
                throw new Error('房间或亲友圈信息不符，请返回后重试');
            }
            return prepared;
        };
        const [prepared, ticket] = await Promise.all([
            prepare().then(value => { metadataMs = Date.now() - committedAt; return value; }),
            this.issueRoomTicket(roomId, resolveRuntimeEndpoints().hallWebSocketUrl)
                .then(value => { ticketMs = Date.now() - committedAt; return value; }),
        ]);
        const handoff = await this.handoff(prepared.room, prepared.game.gameCode, prepared.game.familyCode,
            prepared.configuration.ui, ticket);
        console.info('[ClubHallEntryTiming]', {
            variant: receipt.resumed === true ? 'resumed-template' : 'new-template',
            metadataSource, commitMs: committedAt - startedAt, metadataMs, ticketMs, totalMs: Date.now() - startedAt,
        });
        return handoff;
    }
    public async refreshRoomConnection(roomId: number): Promise<HallRoomConnectionTicket> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) throw new Error('房间号无效，无法重连');
        const room = await this.api.get<{route:string}>(`/api/v2/hall/rooms/${roomId}`);
        return this.issueRoomTicket(roomId, room.route);
    }
    public roomDetails(roomId: number): Promise<Record<string, unknown>> {
        if (!Number.isSafeInteger(roomId) || roomId < 100000 || roomId > 999999) {
            return Promise.reject(new Error('房间号无效'));
        }
        return this.api.get<Record<string, unknown>>(`/api/v2/hall/rooms/${roomId}`);
    }
    public filters(): Promise<HallPlayFilter[]> {
        return this.api.get<HallPlayFilter[]>('/api/v2/hall/play-filters', { clientVersion: '3.8.8' });
    }
    public catalog(regionCode = 'ALL'): Promise<HallCatalogGame[]> {
        const key = regionCode.trim().toUpperCase() || 'ALL';
        const cached = this.catalogCache.get(key);
        if (cached && cached.expiresAt > Date.now()) return cached.value;
        const value = this.api.get<HallCatalogGame[]>('/api/v2/hall/catalog', {
            regionCode: key, clientVersion: '3.8.8',
        }).catch((error: unknown) => {
            this.catalogCache.delete(key);
            throw error;
        });
        this.catalogCache.set(key, { expiresAt: Date.now() + HallRoomGateway.metadataCacheMs, value });
        return value;
    }
    public configuration(game: HallCatalogGame, options: { readonly refresh?: boolean } = {}): Promise<HallRoomConfiguration> {
        const key = `${game.gameId}:${game.classificationRegionCode}:${game.playVersion}`;
        const cached = this.configurationCache.get(key);
        if (!options.refresh && cached && cached.expiresAt > Date.now()) {
            console.info('[HallRoomConfiguration]', {
                action: 'CACHE_HIT', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion,
            });
            return cached.value;
        }
        console.info('[HallRoomConfiguration]', {
            action: options.refresh ? 'REFRESH_REQUEST' : 'REQUEST', gameCode: game.gameCode, gameId: Number(game.gameId),
            playVersion: game.playVersion,
        });
        const value = this.api.get<HallRoomConfiguration>('/api/v2/hall/configuration', {
            gameId: game.gameId, classificationRegionCode: game.classificationRegionCode,
            playVersion: game.playVersion, clientVersion: '3.8.8',
        }).then(configuration => {
            console.info('[HallRoomConfiguration]', {
                action: 'RESPONSE', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion,
                fieldCount: Array.isArray(configuration.ui?.fields) ? configuration.ui.fields.length : 0,
            });
            return configuration;
        }).catch((error: unknown) => {
            this.configurationCache.delete(key);
            const production = error instanceof ProductionApiError ? error : null;
            console.error('[HallRoomConfiguration]', {
                action: 'FAILED', gameCode: game.gameCode, gameId: Number(game.gameId),
                playVersion: game.playVersion,
                message: error instanceof Error ? error.message : String(error),
                code: production?.code ?? '', status: production?.status ?? 0,
                traceId: production?.traceId ?? '',
            });
            throw error;
        });
        this.configurationCache.set(key, { expiresAt: Date.now() + HallRoomGateway.metadataCacheMs, value });
        return value;
    }
    public destroy(): void { this.api.destroy(); }
    private async createOnce(gameCode: string, rules: Record<string, unknown>, scope: HallRoomScope,
        location: HallAdmissionLocation | undefined, configurationRevision?: HallRoomConfiguration, jointDebugging = false): Promise<HallRoomHandoff> {
        const catalog = await this.catalog('ALL');
        const selected = catalog.find(item => String(item.gameCode).toLowerCase() === gameCode.toLowerCase());
        if (!selected) throw new Error('该玩法当前不可用，请重新选择');
        const configuration = configurationRevision;
        if (!configuration || Number(configuration.gameId) !== Number(selected.gameId)
            || configuration.playVersion !== selected.playVersion
            || configuration.classificationRegionCode !== selected.classificationRegionCode
            || !configuration.classificationRegionCode
            || !Number.isSafeInteger(Number(configuration.releaseId)) || Number(configuration.releaseId) <= 0
            || !Number.isSafeInteger(Number(configuration.indexGeneration)) || Number(configuration.indexGeneration) <= 0
            || !String(configuration.ui?.roomRuleSourceHash ?? '').trim()) {
            throw new Error('创建规则版本已失效，请等待规则刷新后重试');
        }
        const operation = ProductionApiClient.operationKey(`room-create:${selected.gameId}`);
        console.info('[HallRoomCreate] request', {
            operationId: operation,
            gameCode: selected.gameCode,
            gameId: Number(selected.gameId),
            playVersion: selected.playVersion,
            scope: scope.type,
            ruleKeys: Object.keys(rules).sort(),
        });
        const room = await this.api.mutate<{roomId:number;gameId:number;playVersion:string;route:string;bundleName:string;sceneName:string;rules?:Record<string,unknown>;configuration?:HallRoomConfiguration}>('POST', '/api/v2/hall/rooms', {
            requestId: operation, gameId: selected.gameId, playVersion: selected.playVersion,
            clientVersion: '3.8.8', rules, scope, jointDebugging,
            ruleRevision: {
                classificationRegionCode: configuration.classificationRegionCode,
                releaseId: Number(configuration.releaseId),
                indexGeneration: Number(configuration.indexGeneration),
                sourceHash: String(configuration.ui.roomRuleSourceHash),
            },
            ...this.locationBody(location),
        }, operation);
        if (!Number.isSafeInteger(Number(room.roomId)) || Number(room.roomId) <= 0 || !room.route
            || !room.bundleName?.trim() || !room.sceneName?.trim()) {
            throw new Error('房间服务返回的数据无效，请重试');
        }
        console.info('[HallRoomCreate] response', {
            operationId: operation,
            gameCode: selected.gameCode,
            gameId: Number(selected.gameId),
            roomId: Number(room.roomId),
            bundleName: room.bundleName,
            sceneName: room.sceneName,
        });
        if (!room.rules || !room.configuration) throw new Error('房间服务未返回规范化规则快照');
        return this.handoff({ ...room, rules: room.rules }, gameCode, selected.familyCode, room.configuration.ui);
    }
    private async joinOnce(roomId: number, location?: HallAdmissionLocation): Promise<HallRoomHandoff> {
        console.info('[HallRoomJoin] begin', { roomId, playerId: this.playerId });
        // A return to lobby presentation can complete just before every shared
        // desk projection observes the leave. If Hall still owns this player's
        // seat in the selected room, resume that exact membership instead of
        // issuing a second join that can be rejected as ROOM_FULL.
        const active = await this.api.get<HallActiveRoom>('/api/v2/hall/rooms/active');
        const activeRoomId = Number(active.roomId ?? 0);
        console.info('[HallRoomJoin] membership', {
            roomId, playerId: this.playerId, active: active.active === true, activeRoomId,
        });
        if (active.active) {
            if (activeRoomId !== roomId) {
                throw new Error(`当前仍在房间 ${activeRoomId}，请先退出`);
            }
            const resumed = await this.handoffFromRoom({
                roomId: activeRoomId,
                gameId: Number(active.gameId),
                playVersion: String(active.playVersion ?? ''),
                route: String(active.route ?? ''),
                bundleName: String(active.bundleName ?? ''),
                sceneName: String(active.sceneName ?? ''),
                rules: active.rules,
                clubId: Number(active.clubId ?? 0),
                classificationRegionCode: String(active.classificationRegionCode ?? ''),
                configuration: active.configuration,
            }, '活动房间玩法当前不可用，请联系房主重新创建');
            console.info('[HallRoomJoin] resumed', {
                roomId, playerId: this.playerId, gameCode: resumed.gameCode,
            });
            return resumed;
        }
        console.info('[HallRoomJoin] request', { roomId, playerId: this.playerId });
        await this.api.mutate('POST', `/api/v2/hall/rooms/${roomId}/join`, this.locationBody(location), ProductionApiClient.operationKey(`room-join:${roomId}`));
        // Warm metadata may already be ready before the click. Only seat mutation
        // and the one-time ticket are deliberately kept on the interaction path.
        const [prepared, ticket] = await Promise.all([
            this.prepare(roomId),
            this.issueRoomTicket(roomId, resolveRuntimeEndpoints().hallWebSocketUrl),
        ]);
        const handoff = await this.handoff(prepared.room, prepared.game.gameCode, prepared.game.familyCode,
            prepared.configuration.ui, ticket);
        console.info('[HallRoomJoin] response', {
            roomId, playerId: this.playerId, gameCode: handoff.gameCode,
            bundleName: handoff.bundleName, sceneName: handoff.sceneName,
        });
        return handoff;
    }
    /** Reserve a real seat while the player remains in the club lobby. */
    public async joinWaiting(roomId: number, location?: HallAdmissionLocation): Promise<void> {
        HallRoomGateway.leaves.delete(`${this.playerId}:${roomId}`);
        await this.api.mutate('POST', `/api/v2/hall/rooms/${roomId}/join`, this.locationBody(location),
            ProductionApiClient.operationKey(`room-waiting-join:${roomId}:${this.playerId}`));
    }

    /** Leave a waiting seat before returning to Hall or choosing another club desk. */
    public async leaveWaiting(roomId: number): Promise<void> {
        const identity = await this.leaveIdentity(roomId);
        const operationId = ProductionApiClient.operationKey(`room-waiting-leave:${roomId}:${this.playerId}:${Date.now()}`);
        console.info('[HallRoomLifecycle] leave-request', {
            owner: 'HallRoomGateway.leaveWaiting', stage: 'initial', callId: operationId,
            gatewayInstanceId: this.gatewayInstanceId, operationId, roomId, playerId: this.playerId,
        });
        await this.api.mutate('POST', `/api/v2/hall/rooms/${roomId}/leave`, identity, operationId);
    }
    /** A room-pinned projection supplies identity only; HTTP authentication supplies the actor. */
    private async leaveIdentity(roomId: number): Promise<Readonly<Record<string, string>>> {
        const room = await this.roomDetails(roomId);
        const raw = room.leaveAdmission;
        const fail = (): never => { throw new Error('HALL_LEAVE_IDENTITY_INVALID'); };
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail();
        const fields = ['roomId', 'gameId', 'gameCode', 'playVersion', 'roomInstanceId',
            'lifecycleEpoch', 'fencingToken', 'stateVersion', 'releaseId', 'indexGeneration',
            'regionCode', 'sourceHash', 'ruleContentHash', 'componentContentHash',
            'cardCodecVersion', 'eventInterpreterVersion', 'protocolVersion', 'snapshotSchemaVersion'];
        const source = raw as Record<string, unknown>;
        if (Object.keys(source).length !== fields.length || Object.keys(source).some(key => !fields.includes(key))) return fail();
        const identity: Record<string, string> = {};
        for (const key of fields) {
            const value = source[key];
            if (typeof value !== 'string' || !value.trim() || value !== value.trim()) return fail();
            identity[key] = value;
        }
        for (const key of ['roomId', 'gameId', 'lifecycleEpoch', 'fencingToken', 'stateVersion', 'releaseId', 'indexGeneration']) {
            const value = identity[key];
            if (!/^(0|[1-9][0-9]{0,18})$/.test(value)
                || value.length === 19 && value > '9223372036854775807'
                || key !== 'stateVersion' && value === '0') return fail();
        }
        if (identity.roomId !== String(roomId)) return fail();
        for (const key of ['sourceHash', 'ruleContentHash', 'componentContentHash']) {
            if (!/^[0-9a-f]{64}$/.test(identity[key])) return fail();
        }
        for (const key of ['playVersion', 'cardCodecVersion', 'eventInterpreterVersion', 'protocolVersion', 'snapshotSchemaVersion']) {
            if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(identity[key])) return fail();
        }
        return Object.freeze(identity);
    }
    private async handoffFromRoom(
        room: {roomId:number;gameId:number;playVersion:string;route:string;bundleName:string;sceneName:string;rules?:Record<string,unknown>;classificationRegionCode?:string;clubId?:number;state?:string;playerNum?:number;occupiedCount?:number;waitingFull?:boolean;roundNo?:number;roundLimit?:number;configuration?:HallRoomConfiguration},
        unavailableMessage: string,
        ticket?: HallRoomConnectionTicket,
    ): Promise<HallRoomHandoff> {
        const catalog = await this.catalog('ALL');
        const selected = catalog.find(item => Number(item.gameId) === Number(room.gameId));
        if (!selected) throw new Error(unavailableMessage);
        if (!room.configuration || Number(room.configuration.gameId) !== Number(room.gameId)
            || room.configuration.playVersion !== room.playVersion
            || room.configuration.classificationRegionCode !== room.classificationRegionCode) {
            throw new Error('房间规则快照缺失或身份不匹配，无法恢复');
        }
        return this.handoff(room, selected.gameCode, selected.familyCode, room.configuration.ui, ticket);
    }
    private async handoff(
        room: {roomId:number;gameId:number;playVersion:string;route:string;bundleName:string;sceneName:string;rules?:Record<string,unknown>;clubId?:number;state?:string;playerNum?:number;occupiedCount?:number;waitingFull?:boolean;roundNo?:number;roundLimit?:number;configuration?:HallRoomConfiguration},
        gameCode: string,
        playFamily: string,
        ui: HallRoomConfiguration['ui'],
        issuedTicket?: HallRoomConnectionTicket,
    ): Promise<HallRoomHandoff> {
        if (!Number.isSafeInteger(Number(room.roomId)) || Number(room.roomId) <= 0 || !room.route || !room.bundleName?.trim() || !room.sceneName?.trim()) throw new Error('房间服务返回的数据无效，请重试');
        const ticket = issuedTicket ?? await this.issueRoomTicket(Number(room.roomId), room.route);
        return { roomId: Number(room.roomId), gameId: Number(room.gameId), gameCode, gameName: gameCode,
            playVersion: room.playVersion, authorityRoute: ticket.authorityRoute, gameTicket: ticket.gameTicket,
            bundleName: resolvePublishedRoomBundle(room.bundleName), sceneName: room.sceneName.trim(), playFamily,
            ruleSnapshot: room.rules ? { ...room.rules } : undefined,
            ruleFields: Array.isArray(ui.fields) ? ui.fields.map((field) => ({ ...field })) : undefined,
            smallSettleTemplate: ui.smallSettleTemplate?.trim() || undefined,
            bigSettleTemplate: ui.bigSettleTemplate?.trim() || undefined,
            clubId: room.clubId || undefined, state: room.state,
            playerNum: room.playerNum, occupiedCount: room.occupiedCount, waitingFull: room.waitingFull,
            roundNo: room.roundNo, roundLimit: room.roundLimit };
    }
    private async issueRoomTicket(roomId: number, fallbackRoute: string): Promise<HallRoomConnectionTicket> {
        const ticket = await this.api.mutate<{ticket:string;route:string}>('POST', `/api/v2/hall/rooms/${roomId}/ticket`, {
            deviceFingerprint: this.deviceFingerprint(),
        }, ProductionApiClient.operationKey(`room-ticket:${roomId}:${Date.now()}:${Math.random().toString(16).slice(2)}`));
        if (!ticket.ticket) throw new Error('房间连接票据签发失败，请重试');
        const advertisedRoute = String(ticket.route || fallbackRoute).trim();
        if (!advertisedRoute) throw new Error('房间连接路由缺失，请重试');
        // Hall may advertise the Gateway's process-local loopback address. That
        // address happens to work in desktop Preview but points at the phone
        // itself in LAN Preview. All clients enter through the one canonical
        // edge resolved from the current page; the ticket remains authoritative.
        const canonicalRoute = resolveRuntimeEndpoints().hallWebSocketUrl;
        return { authorityRoute: canonicalRoute, gameTicket: ticket.ticket };
    }
    private locationBody(location?: HallAdmissionLocation): Record<string, number> {
        if (!location) return {};
        if (!Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90
            || !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180) {
            throw new Error('定位坐标无效，请重新授权定位');
        }
        return { latitude: location.latitude, longitude: location.longitude };
    }
}
