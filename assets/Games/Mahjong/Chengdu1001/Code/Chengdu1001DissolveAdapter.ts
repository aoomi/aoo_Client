import type {
    CommonRoomDissolveCallbacks, CommonRoomDissolvePort, CommonRoomDissolveSnapshot,
} from '../../../Common/Code/Room/CommonRoomDissolveController';
import type { Chengdu1001RoomSnapshot } from './Chengdu1001RoomView';

interface AuthorityBallot {
    readonly applicantId?: number | string;
    readonly deadlineEpochMillis?: number;
    readonly votes?: Readonly<Record<string, boolean>>;
}

export interface ChengduDissolveAuthority {
    readonly snapshot: () => Chengdu1001RoomSnapshot | null;
    readonly localSeat: () => number;
    readonly accept: (result: unknown) => boolean;
    readonly refresh: () => Promise<void>;
    readonly message: (message: string) => void;
    readonly presentFinal: (result: unknown) => boolean | Promise<boolean>;
    readonly leave: (result: unknown) => void | Promise<void>;
}

/** Adapts the Mahjong authority's account-keyed ballot to CommonRoom's seat UI. */
export class Chengdu1001DissolveAdapter {
    private readonly listeners = new Set<CommonRoomDissolveCallbacks>();
    private lastRefreshAt = 0;
    private refreshing = false;
    private generation = 0;

    public constructor(private readonly authority: ChengduDissolveAuthority) {}

    public port(): CommonRoomDissolvePort {
        return {
            read: () => this.read(),
            clear: () => undefined, // Only the server can clear its ballot.
            reconcile: () => this.reconcile(),
            acceptVoteResult: result => this.authority.accept(result),
            message: message => this.authority.message(message),
            presentTerminalSettlement: result => this.authority.presentFinal(result),
            terminal: result => this.authority.leave(result),
            subscribe: listener => {
                this.listeners.add(listener);
                // A player may reconnect after the ballot started.
                queueMicrotask(() => {
                    if (!this.listeners.has(listener)) return;
                    const snapshot = this.authority.snapshot();
                    if (snapshot?.dissolved === true) listener.onTerminal(snapshot);
                    else if (snapshot?.dissolveVote) listener.onStartVote();
                });
                return () => { this.listeners.delete(listener); };
            },
        };
    }

    public update(previous: Chengdu1001RoomSnapshot | null, next: Chengdu1001RoomSnapshot): void {
        const before = this.ballot(previous);
        const current = this.ballot(next);
        if (next.dissolved === true) {
            if (previous?.dissolved !== true) {
                for (const listener of this.listeners) listener.onTerminal(next);
            }
            return;
        }
        if (current && (!before || current.applicantId !== before.applicantId
                || current.deadlineEpochMillis !== before.deadlineEpochMillis)) {
            for (const listener of this.listeners) listener.onStartVote();
        } else if (current && JSON.stringify(current.votes) !== JSON.stringify(before?.votes)) {
            for (const listener of this.listeners) listener.onVote();
        } else if (before && !current) {
            // A rejected ballot is cleared by the server, which does not return
            // a rejector on that snapshot. Do not infer anyone's choice.
            for (const listener of this.listeners) listener.onRejected();
        }
    }

    public clear(): void {
        this.generation += 1;
        this.listeners.clear();
        this.lastRefreshAt = 0;
        this.refreshing = false;
    }

    private ballot(snapshot: Chengdu1001RoomSnapshot | null): AuthorityBallot | undefined {
        const ballot = snapshot?.dissolveVote;
        if (!ballot || typeof ballot !== 'object' || !Number.isSafeInteger(Number(ballot.applicantId))
                || Number(ballot.applicantId) <= 0
                || !Number.isFinite(ballot.deadlineEpochMillis) || Number(ballot.deadlineEpochMillis) <= 0) return undefined;
        return ballot;
    }

    private read(): CommonRoomDissolveSnapshot {
        const snapshot = this.authority.snapshot();
        const vote = this.ballot(snapshot);
        const players: Record<string, { name: string }> = {};
        const votes = Array<number>(4).fill(0);
        let createPos = -1;
        for (const [key, seat] of Object.entries(snapshot?.seats ?? {})) {
            const position = Number(key);
            if (!Number.isSafeInteger(position) || position < 0 || position >= votes.length
                    || !Number.isSafeInteger(Number(seat.playerId)) || Number(seat.playerId) <= 0) continue;
            const keyId = String(seat.playerId);
            players[key] = { name: seat.displayName?.trim() || `玩家${keyId}` };
            if (vote && String(vote.applicantId) === keyId) createPos = position;
            const choice = vote?.votes?.[keyId];
            votes[position] = choice === true ? 1 : choice === false ? 2 : 0;
        }
        return {
            roomId: Number(snapshot?.roomId ?? 0),
            clientSeat: this.authority.localSeat(),
            createPos,
            endSec: Number(vote?.deadlineEpochMillis ?? 0) / 1000,
            votes,
            players,
        };
    }

    private reconcile(): void {
        const snapshot = this.authority.snapshot();
        const now = Date.now();
        if (!snapshot || snapshot.dissolved === true || this.refreshing || now - this.lastRefreshAt < 2_000) return;
        this.lastRefreshAt = now;
        this.refreshing = true;
        const generation = this.generation;
        // Reconciliation is a read only. It must never re-send the vote or
        // approve on behalf of a player if a response or push was lost.
        void this.authority.refresh().catch(error => {
            if (this.generation === generation) console.warn('[chengdu1001] dissolve reconciliation', error);
        }).finally(() => {
            if (this.generation === generation) this.refreshing = false;
        });
    }
}
