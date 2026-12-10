import type { ReplayGateway } from './ReplayGateway';

export interface ReplayTarget { readonly roomId: string; readonly setId: string }
export interface ArchiveEvent {
    readonly sequence: number;
    readonly payload: string;
    readonly playVersion?: string;
    readonly recordedAtEpochMillis?: number;
}
type ArchivedHands = Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
export interface ArchiveChunk {
    readonly events?: readonly ArchiveEvent[];
    readonly nextSequence?: number;
    readonly hasMore?: boolean;
    readonly perspectivePlayerId?: number;
    readonly completedRoundHands?: ArchivedHands;
}

export function archivePayload(event: ArchiveEvent): Record<string, unknown> | null {
    if (!event?.payload) return null;
    try {
        const bytes = Uint8Array.from(globalThis.atob(event.payload), ch => ch.charCodeAt(0));
        const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
        return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
    } catch { return null; }
}

export function replayKind(game: unknown, family: unknown, version?: unknown): 'chengdu1001' | 'pdk' | null {
    const code = String(game ?? '').toLowerCase();
    const group = String(family ?? '').toLowerCase();
    const play = String(version ?? '').toLowerCase();
    if (code === 'chengdu1001' || play.startsWith('chengdu1001-')) return 'chengdu1001';
    if (group === 'poker:pao-de-kuai' || /(^|[:_-])(paodekuai|pdk)([:_-]|$)/.test(code + ':' + play)) return 'pdk';
    return null;
}

export function archiveKind(chunk: ArchiveChunk): ReturnType<typeof replayKind> {
    for (const event of chunk.events ?? []) {
        const data = archivePayload(event);
        if (!data?.seats || !data.phase) continue;
        const kind = replayKind(data.gameCode, data.family, event.playVersion);
        if (kind) return kind;
    }
    return null;
}

export async function readArchive(api: ReplayGateway, target: ReplayTarget, first?: ArchiveChunk): Promise<ArchiveChunk> {
    const events: ArchiveEvent[] = [];
    let cursor = 0;
    let perspective: number | undefined;
    const completedRoundHands: Record<string, Readonly<Record<string, readonly number[]>>> = {};
    for (let page = 0; page < 10_000; page += 1) {
        const chunk = page === 0 && first ? first : await api.chunks(target.roomId, target.setId, cursor, 100) as ArchiveChunk;
        const next = Number(chunk.nextSequence);
        if (Array.isArray(chunk.events)) events.push(...chunk.events);
        perspective ??= chunk.perspectivePlayerId;
        if (chunk.completedRoundHands) Object.assign(completedRoundHands, chunk.completedRoundHands);
        if (!chunk.hasMore) return { events, perspectivePlayerId: perspective, completedRoundHands };
        if (!Number.isSafeInteger(next) || next <= cursor) throw new Error('回放分页数据无效');
        cursor = next;
    }
    throw new Error('回放分页超过安全上限');
}
