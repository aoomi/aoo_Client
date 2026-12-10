import { ProductionApiClient } from '../Activity/ProductionApiClient';

export interface ClubMemberHistoryItem {
    readonly roomId: number;
    readonly lastSetId: number;
    readonly playedAt: string;
    readonly playVersion: string;
    readonly targetScore: number;
}

export interface ClubMemberHistoryPage {
    readonly scope: 'CLUB_MEMBER';
    readonly clubId: number;
    readonly targetAccountId: string;
    readonly player: { readonly displayId: string; readonly nickname: string };
    readonly items: readonly ClubMemberHistoryItem[];
    readonly nextBeforeRoomId: number;
    readonly hasMore: boolean;
    readonly totalCount: number;
    readonly bigWinnerCount: number;
    readonly totalTargetScore: number;
}

export class ReplayGateway {
    private readonly pendingChunks = new Map<string, Promise<unknown>>();
    public constructor(private readonly api: ProductionApiClient) {}
    public history(beforeRoomId = 0, limit = 20, startAt = 0, endAt = 0, clubId = 0): Promise<unknown> {
        return this.api.get('/api/v2/hall/history', { beforeRoomId, limit, startAt, endAt, clubId });
    }
    public clubMemberHistory(clubId: number, targetAccountId: string, beforeRoomId: number, limit: number,
        startAt: number, endAt: number): Promise<ClubMemberHistoryPage> {
        return this.api.get('/api/v2/hall/club-member-history', { clubId, targetAccountId, beforeRoomId, limit, startAt, endAt });
    }
    public room(roomId: string): Promise<unknown> { return this.api.get(`/api/v2/hall/history/${encodeURIComponent(roomId)}`); }
    public currentReplayCode(roomId: string, setId: string): Promise<unknown> {
        return this.api.get('/api/v2/hall/replay-codes/current', { roomId, setId });
    }
    public chunks(roomId: string, setId: string, afterSequence = 0, limit = 100): Promise<unknown> {
        const key = `${roomId}:${setId}:${afterSequence}:${limit}`;
        const existing = this.pendingChunks.get(key);
        if (existing) return existing;
        const request = this.api.get(`/api/v2/hall/replays/${encodeURIComponent(roomId)}/${encodeURIComponent(setId)}/chunks`, { afterSequence, limit });
        this.pendingChunks.set(key, request);
        const release = (): void => { globalThis.setTimeout(() => {
            if (this.pendingChunks.get(key) === request) this.pendingChunks.delete(key);
        }, 250); };
        void request.then(release, release);
        return request;
    }
}
