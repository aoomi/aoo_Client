export interface GameVisibility {
    readonly defaultVisible: boolean;
    readonly overrides: readonly number[];
}

// Overrides are the IDs opposite to the default: hidden in catalog mode,
// included in legacy manual-empty mode. Unavailable IDs remain remembered.
export const DEFAULT_GAME_VISIBILITY: GameVisibility = { defaultVisible: true, overrides: [] };

function validIds(value: unknown): value is number[] {
    return Array.isArray(value) && value.every(id => Number.isSafeInteger(id) && id > 0);
}

function parsed(raw: string | null): unknown {
    try { return raw === null ? null : JSON.parse(raw); } catch { return null; }
}

export function readGameVisibility(raw: string | null): GameVisibility | null {
    const value = parsed(raw) as Partial<GameVisibility> | null;
    return typeof value?.defaultVisible === 'boolean' && validIds(value.overrides)
        ? { defaultVisible: value.defaultVisible, overrides: Array.from(new Set(value.overrides)) } : null;
}

/** V1 was only written after a manual toggle, but never recorded the old catalog. */
export function migrateGameVisibility(raw: string | null, publishedGameIds: readonly number[]): GameVisibility | null {
    const chosen = parsed(raw);
    if (!validIds(chosen)) return null;
    if (!chosen.length) return { defaultVisible: false, overrides: [] };
    const included = new Set(chosen);
    // Retain the existing choice for known games as of migration. Later new
    // games default to visible; a temporary region / entry restriction is not a baseline.
    return { defaultVisible: true, overrides: Array.from(new Set(publishedGameIds.filter(id => !included.has(id)))) };
}

export function isGameVisible(visibility: GameVisibility, id: number): boolean {
    return visibility.overrides.includes(id) !== visibility.defaultVisible;
}

export function withGameVisibility(visibility: GameVisibility, id: number, visible: boolean): GameVisibility {
    if (isGameVisible(visibility, id) === visible) return visibility;
    return { ...visibility, overrides: visible === visibility.defaultVisible
        ? visibility.overrides.filter(value => value !== id) : [...visibility.overrides, id] };
}

export function distinctPublishedGames<T extends { gameId: number }>(games: readonly T[]): T[] {
    const seen = new Set<number>();
    return games.filter(({ gameId }) => {
        const id = Number(gameId);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

interface PublishedGameIdentity { gameId: number; gameCode: string; playVersion: string; classificationRegionCode: string; }

/** Scoped results only filter the canonical ALL view; they never replace its rule identity. */
export function gamesInPublishedRegion<T extends PublishedGameIdentity>(canonical: readonly T[], regional: readonly T[]): T[] {
    const identity = (row: T): string => JSON.stringify([
        Number(row.gameId), row.gameCode, row.playVersion, row.classificationRegionCode,
    ]);
    const regionalIdentities = new Set(regional.map(identity));
    return canonical.filter(row => regionalIdentities.has(identity(row)));
}
