import type { LegacySubgameTicket } from '../subgame/AuthoritativeSubgameHandoff';

export type ClubHostRoute = { name: 'club'; clubId: number; unionId?: number };
export type RoomReturnRoute = { name: 'lobby' } | ClubHostRoute;
export type RoomEntrySource = {
    readonly entryOrigin?: unknown;
    readonly fromClub?: unknown;
    readonly returnContext?: unknown;
    readonly clubId?: unknown;
    readonly unionId?: unknown;
};

export type HostRoute =
    | { name: 'login' }
    | RoomReturnRoute
    | { name: 'game'; pluginId: string; roomId: number; returnTo: RoomReturnRoute };

/** A destination comes from the entry UI, never from room ownership alone. */
export function resolveRoomReturnRoute(source?: RoomEntrySource | null): RoomReturnRoute {
    const origin = source?.entryOrigin;
    if (origin === 'GAME_LOBBY' || (origin !== 'CLUB' && origin !== 'UNION' && source?.fromClub !== true)) {
        return { name: 'lobby' };
    }
    const context = source?.returnContext && typeof source.returnContext === 'object'
        ? source.returnContext as { clubId?: unknown; unionId?: unknown } : undefined;
    const clubId = positiveRouteId(context?.clubId ?? source?.clubId);
    if (!clubId) return { name: 'lobby' };
    const unionId = origin === 'CLUB' ? undefined : positiveRouteId(context?.unionId ?? source?.unionId);
    return unionId ? { name: 'club', clubId, unionId } : { name: 'club', clubId };
}

export function roomReturnOrigin(route: RoomReturnRoute): Pick<LegacySubgameTicket, 'entryOrigin' | 'fromClub' | 'returnContext'> {
    return route.name === 'club'
        ? { entryOrigin: route.unionId ? 'UNION' : 'CLUB', fromClub: true,
            returnContext: route.unionId ? { clubId: route.clubId, unionId: route.unionId } : { clubId: route.clubId } }
        : { entryOrigin: 'GAME_LOBBY', fromClub: false, returnContext: {} };
}

export function positiveRouteId(value: unknown): number | undefined {
    const id = Number(value);
    return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}
