/** Stable identity shared by the quick-join card and successful room records. */
export function clubQuickJoinConfigIdentity(value: unknown): string {
    if (!value || typeof value !== 'object') return '';
    const source = value as Record<string, unknown>;

    for (const field of ['tagId', 'configId', 'gameIndex']) {
        const id = Number(source[field] ?? 0);
        if (Number.isSafeInteger(id) && id > 0) return `${field}:${id}`;
    }

    const templateCode = String(source.templateCode ?? source.clubTemplateCode ?? '').trim();
    if (templateCode) return `template:${templateCode}`;

    const roomKey = String(source.roomKey ?? '').trim();
    return roomKey ? `roomKey:${roomKey}` : '';
}

export interface ClubQuickStartScope {
    readonly accountId: string;
    readonly clubId: number;
    readonly unionId: number;
}

export interface ClubQuickStartVisit extends ClubQuickStartScope {
    readonly roomId: number;
    readonly gameId: number;
    readonly gameCode: string;
    readonly playVersion: string;
    readonly templateCode?: string;
    readonly roomName?: string;
}

type StoragePort = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const positive = (value: unknown): number => {
    const n = typeof value === 'number' || typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
    return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const code = (value: unknown): string => text(value).toLowerCase();

/** Quick Start may follow only an immutable, explicit template key, not a desk label/index. */
export function authoritativeQuickStartTemplateCode(value: unknown): string {
    if (!value || typeof value !== 'object') return '';
    const row = value as Record<string, unknown>;
    // A rendered entity may borrow an unrelated same-game template for its
    // decoration. The controller explicitly pins its unmerged authority value.
    if (Object.prototype.hasOwnProperty.call(row, 'quickStartAuthorityTemplateCode')) {
        return text(row.quickStartAuthorityTemplateCode);
    }
    const first = text(row.templateCode);
    const second = text(row.clubTemplateCode);
    return first && second && first !== second ? '' : first || second;
}

function visitKey(scope: ClubQuickStartScope): string {
    if (!/^[1-9]\d*$/.test(scope.accountId) || !positive(scope.clubId)
        || !Number.isSafeInteger(scope.unionId) || scope.unionId < 0) return '';
    return `club_quick_start_visit_v2_${scope.accountId}_${scope.clubId}_${scope.unionId}`;
}

export function readClubQuickStartVisit(storage: StoragePort, scope: ClubQuickStartScope): ClubQuickStartVisit | null {
    const key = visitKey(scope);
    if (!key) return null;
    try {
        const raw = JSON.parse(storage.getItem(key) ?? 'null');
        if (!raw || raw.accountId !== scope.accountId || raw.clubId !== scope.clubId || raw.unionId !== scope.unionId
            || positive(raw.roomId) < 100000 || positive(raw.roomId) > 999999 || !positive(raw.gameId)
            || !code(raw.gameCode) || !text(raw.playVersion)) return null;
        return { ...scope, roomId: positive(raw.roomId), gameId: positive(raw.gameId),
            gameCode: code(raw.gameCode), playVersion: text(raw.playVersion),
            templateCode: text(raw.templateCode) || undefined, roomName: text(raw.roomName) || undefined };
    } catch { return null; }
}

/** Called only after the gameplay runtime accepted/presented the Hall handoff. */
export function rememberPresentedClubQuickStartVisit(storage: StoragePort, scope: ClubQuickStartScope,
    hallClubId: unknown, handoff: {
        roomId?: unknown; roomID?: unknown; gameId?: unknown; gameName?: unknown; playVersion?: unknown;
    }, selectedDesk?: Record<string, unknown>): void {
    const key = visitKey(scope);
    const roomId = positive(handoff.roomId ?? handoff.roomID);
    const gameId = positive(handoff.gameId);
    const gameCode = code(handoff.gameName);
    const playVersion = text(handoff.playVersion);
    if (!key || positive(hallClubId) !== scope.clubId || roomId < 100000 || roomId > 999999
        || !gameId || !gameCode || !playVersion) return;
    const selectedRoomId = positive(selectedDesk?.roomId ?? selectedDesk?.roomID);
    const sameDesk = positive(selectedDesk?.gameId) === gameId
        && code(selectedDesk?.gameCode ?? selectedDesk?.gameName) === gameCode
        && text(selectedDesk?.playVersion) === playVersion
        && (!selectedRoomId || selectedRoomId === roomId);
    const old = readClubQuickStartVisit(storage, scope);
    const sameVisit = old?.roomId === roomId && old.gameId === gameId
        && old.gameCode === gameCode && old.playVersion === playVersion;
    const templateCode = (sameDesk ? authoritativeQuickStartTemplateCode(selectedDesk) : '')
        || (sameVisit ? old?.templateCode : undefined);
    const roomName = (sameDesk ? text(selectedDesk?.roomName) : '')
        || (sameVisit ? old?.roomName : undefined);
    try {
        storage.setItem(key, JSON.stringify({ ...scope, roomId, gameId, gameCode, playVersion, templateCode, roomName }));
    } catch { /* An optional convenience record cannot break a successful entry. */ }
}

export function quickStartVisitMatchesGame(room: Record<string, unknown>, recent: ClubQuickStartVisit): boolean {
    return positive(room.gameId) === recent.gameId
        && code(room.gameCode ?? room.game_code) === recent.gameCode
        && text(room.playVersion) === recent.playVersion;
}

export function quickStartRoomMatchesVisit(room: Record<string, unknown>, recent: ClubQuickStartVisit): boolean {
    const clubId = positive(room.clubId);
    const unionId = positive(room.unionId);
    return positive(room.roomId ?? room.roomID) === recent.roomId
        && (!clubId || clubId === recent.clubId) && (!unionId || unionId === recent.unionId)
        && quickStartVisitMatchesGame(room, recent)
        && (!recent.templateCode || authoritativeQuickStartTemplateCode(room) === recent.templateCode);
}

export function uniqueEnabledQuickStartTemplate<T extends Record<string, unknown>>(
    rooms: readonly T[], recent: ClubQuickStartVisit): T | null {
    if (!recent.templateCode) return null;
    const exact = rooms.filter(room => authoritativeQuickStartTemplateCode(room) === recent.templateCode);
    if (exact.length !== 1) return null;
    const candidate = exact[0];
    const clubId = positive(candidate.clubId);
    const unionId = positive(candidate.unionId);
    if ((clubId && clubId !== recent.clubId) || (unionId && unionId !== recent.unionId)
        || positive(candidate.roomId ?? candidate.roomID) || candidate.disabled || candidate.isDisabled
        || candidate.isClose || candidate.hidden || candidate.isHidden || candidate.isHide
        || candidate.enabled === false || !quickStartVisitMatchesGame(candidate, recent)) return null;
    const indexes = [candidate.tagId, candidate.configId, candidate.gameIndex].filter(v => v !== undefined && v !== null).map(positive);
    return indexes.length > 0 && indexes.every(index => index > 0 && index === indexes[0])
        && positive(candidate.roomKey) === indexes[0] ? candidate : null;
}
