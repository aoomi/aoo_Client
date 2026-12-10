/** Pure adapter for authorized replay records. It never evaluates game rules or requests private data. */
export interface ReplayEvent {
    readonly sequence?: number;
    readonly messageId?: string;
    readonly playVersion?: string;
    readonly payload?: string;
}
export interface ReplaySeat {
    readonly playerId?: number | string;
    readonly name?: string;
    readonly displayName?: string;
    readonly totalScore?: number;
    readonly roundScore?: number;
    readonly winCount?: number;
    readonly loseCount?: number;
    readonly cards?: readonly number[];
    readonly remainingCards?: readonly number[];
    readonly cardCount?: number;
    readonly headImageUrl?: string;
    readonly avatarUrl?: string;
    readonly ready?: boolean;
    readonly offline?: boolean;
    readonly hosting?: boolean;
}
export interface ReplayOperation {
    readonly action?: string;
    readonly seat?: number;
    readonly cards?: readonly number[];
    readonly type?: string;
    readonly cardType?: string;
    readonly operationId?: string;
    readonly stateVersion?: number;
    readonly trickId?: number;
    readonly playIndex?: number;
    readonly playedAtEpochMillis?: number;
    readonly occurredAtEpochMillis?: number;
}
export interface ReplaySnapshot {
    readonly family?: string;
    readonly roomId?: number | string;
    readonly roundNo?: number;
    readonly roundLimit?: number;
    readonly playerCount?: number;
    readonly seatLimit?: number;
    readonly stateVersion?: number;
    readonly shuffleSequence?: number;
    readonly phase?: string;
    readonly started?: boolean;
    readonly cardsDealt?: boolean;
    readonly finished?: boolean;
    readonly matchFinished?: boolean;
    readonly dissolved?: boolean;
    readonly dissolveReason?: string;
    readonly scoreScale?: number;
    readonly ownerId?: number;
    readonly currentSeat?: number;
    readonly winnerSeat?: number;
    readonly bankerSeat?: number;
    readonly competeDealerSeat?: number;
    readonly stockCount?: number;
    readonly serverEpochMillis?: number;
    readonly ruleOptions?: Readonly<Record<string, unknown>>;
    readonly currentTrick?: ReplayOperation;
    readonly playHistory?: readonly ReplayOperation[];
    readonly seats?: Readonly<Record<string, ReplaySeat>>;
    readonly operationDeadline?: { readonly seatId?: number; readonly deadlineEpochMillis?: number; readonly unlimited?: boolean };
    readonly tableSnapshot?: {
        readonly stateVersion?: number;
        readonly trickId?: number;
        readonly turnSeat?: number;
        readonly phase?: string;
        readonly displayMode?: string;
        readonly comparison?: ReplayOperation;
        readonly lastOperation?: ReplayOperation;
        readonly operations?: readonly ReplayOperation[];
        readonly trickOperations?: readonly ReplayOperation[];
        readonly passSeats?: readonly number[];
    };
}
export interface ReplayFrame {
    readonly sequence: number;
    readonly messageId: string;
    readonly snapshot: ReplaySnapshot;
    readonly operation?: ReplayOperation;
    readonly operationCount: number;
    readonly inferred: boolean;
    readonly at?: number;
    readonly elapsed: number;
}
export interface ReplayTimeline {
    readonly frames: readonly ReplayFrame[];
    readonly terminal: ReplaySnapshot | undefined;
    readonly operations: readonly ReplayOperation[];
    readonly missingDetails: boolean;
    readonly missingTiming: boolean;
}

type Unscheduled = Omit<ReplayFrame, 'elapsed'>;
const LEGACY_UNKNOWN_GAP_MS = 800;
const TERMINAL_PHASES = new Set(['FINISHED', 'ROUND_SETTLEMENT', 'SETTLED', 'DIRECT_WIN', 'DISSOLVED']);

export function isReplayTerminal(s: ReplaySnapshot): boolean {
    return Boolean(s.finished || s.dissolved || TERMINAL_PHASES.has(String(s.phase)));
}
export function replayCards(values: readonly number[] | undefined): number[] {
    return Array.isArray(values) ? values.filter(v => Number.isSafeInteger(v) && v > 0) : [];
}
export function replayTime(value: unknown): number | undefined {
    const time = Number(value);
    return Number.isSafeInteger(time) && time > 0 && time <= 8_640_000_000_000_000 ? time : undefined;
}
export function replayAction(value: ReplayOperation | undefined): 'play' | 'pass' | undefined {
    const action = String(value?.action ?? '').toLowerCase();
    if (action === 'play' || action === 'pass') return action;
    return replayCards(value?.cards).length ? 'play' : undefined;
}
function operationTime(op: ReplayOperation | undefined): number | undefined {
    return replayTime(op?.occurredAtEpochMillis) ?? replayTime(op?.playedAtEpochMillis);
}
function decodePayload(payload: string): ReplaySnapshot {
    try {
        const binary = globalThis.atob(payload);
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, v => v.charCodeAt(0)))) as ReplaySnapshot;
    } catch { throw new Error('回放事件内容损坏'); }
}
function sameOperation(a: ReplayOperation, b: ReplayOperation): boolean {
    return a.operationId && b.operationId && a.operationId !== 'restored' && b.operationId !== 'restored'
        ? a.operationId === b.operationId
        : a.stateVersion && b.stateVersion
            ? a.stateVersion === b.stateVersion && Number(a.seat) === Number(b.seat)
            : Boolean(a.playIndex && b.playIndex && a.playIndex === b.playIndex && Number(a.seat) === Number(b.seat));
}
function scheduled(raw: readonly Unscheduled[]): ReplayFrame[] {
    const offsets = new Array<number>(raw.length).fill(0);
    let anchor = raw.findIndex(f => f.at !== undefined);
    if (anchor < 0) return raw.map((f, i) => ({ ...f, elapsed: i * LEGACY_UNKNOWN_GAP_MS }));
    for (let i = 0; i <= anchor; i += 1) offsets[i] = i * LEGACY_UNKNOWN_GAP_MS;
    for (let i = anchor + 1; i < raw.length; i += 1) {
        if (raw[i].at === undefined) continue;
        const realGap = Math.max(0, raw[i].at! - raw[anchor].at!);
        for (let j = anchor + 1; j <= i; j += 1) {
            offsets[j] = offsets[anchor] + realGap * (j - anchor) / (i - anchor);
        }
        anchor = i;
    }
    for (let i = anchor + 1; i < raw.length; i += 1) offsets[i] = offsets[anchor] + (i - anchor) * LEGACY_UNKNOWN_GAP_MS;
    return raw.map((frame, i) => ({ ...frame, elapsed: offsets[i] }));
}

export function makeReplayTimeline(events: readonly ReplayEvent[], setId: string): ReplayTimeline {
    const archived: Array<Pick<ReplayFrame, 'sequence' | 'messageId' | 'snapshot'>> = [];
    const expectedRound = Number(setId) + 1;
    let previous = -1;
    for (const event of events) {
        const sequence = Number(event.sequence ?? -1);
        if (!Number.isSafeInteger(sequence) || sequence < previous) throw new Error('回放事件顺序无效');
        previous = sequence;
        if (!event.payload) continue;
        const snapshot = decodePayload(event.payload);
        // A public command or a chat response is not a private authority view. Never treat it as a frame.
        if (!snapshot || !snapshot.seats || !Object.keys(snapshot.seats).length || !snapshot.phase) continue;
        if (snapshot.family && snapshot.family !== 'poker:pao-de-kuai') continue;
        if (Number(snapshot.roundNo ?? expectedRound) !== expectedRound) continue;
        const frame = { sequence, messageId: String(event.messageId ?? ''), snapshot };
        if (archived.at(-1)?.sequence === sequence) continue;
        archived.push(frame);
        if (isReplayTerminal(snapshot)) break;
    }
    const last = archived.at(-1);
    if (!last || !isReplayTerminal(last.snapshot)) throw new Error('本小局回放数据不完整，暂不可播放');
    const terminal = last.snapshot;
    const played = (terminal.playHistory ?? []).filter(operation => replayAction(operation) === 'play');
    const ledger = terminal.tableSnapshot?.operations?.filter(operation => replayAction(operation));
    const operations = (ledger?.length ? ledger : played).map(op => {
        const play = op.playIndex ? played.find(item => item.playIndex === op.playIndex
            && Number(item.seat) === Number(op.seat)
            && replayCards(item.cards).join(':') === replayCards(op.cards).join(':')) : undefined;
        return play ? { ...play, ...op } : op;
    });
    const out: Unscheduled[] = [];
    let consumed = 0;
    let uncoveredPlay = 0;
    for (const frame of archived) {
        const s = frame.snapshot;
        const lastOp = s.tableSnapshot?.lastOperation;
        let upper = lastOp ? operations.findIndex(op => sameOperation(op, lastOp)) + 1 : 0;
        if (upper === 0 && operations.some(op => op.stateVersion)) {
            const version = Number(s.stateVersion ?? s.tableSnapshot?.stateVersion ?? frame.sequence);
            for (let i = operations.length - 1; i >= 0; i -= 1) {
                const opVersion = Number(operations[i].stateVersion);
                if (opVersion > 0 && opVersion <= version) { upper = i + 1; break; }
            }
        }
        const terminalFrame = isReplayTerminal(s);
        if (terminalFrame) upper = operations.length;
        // Replay the recorded state on either end of a compaction gap. Only the
        // recorded operation is restored between them, not an invented full room state.
        const matchesActual = upper > consumed && lastOp && sameOperation(operations[upper - 1], lastOp);
        const reconstructTo = matchesActual ? upper - 1 : upper;
        while (consumed < reconstructTo) {
            const operation = operations[consumed++];
            const previousSnapshot = out.at(-1)?.snapshot ?? s;
            out.push({ ...frame, operation, inferred: true, operationCount: consumed,
                snapshot: previousSnapshot, at: operationTime(operation) });
        }
        let operation = matchesActual ? operations[upper - 1]
            : upper === 0 && replayAction(lastOp) ? lastOp : undefined;
        if (operation && upper === 0) {
            const version = Number(operation.stateVersion ?? frame.sequence);
            if (version <= uncoveredPlay) operation = undefined;
            else uncoveredPlay = version;
        }
        consumed = Math.max(consumed, upper);
        out.push({ ...frame, operation, operationCount: consumed, inferred: false,
            at: replayTime(s.serverEpochMillis) ?? operationTime(operation) });
    }
    return {
        frames: scheduled(out), terminal, operations,
        missingDetails: out.some(frame => frame.inferred) || (!ledger?.length && played.length > 0)
            || archived.some((frame, i) => i > 0 && frame.sequence > archived[i - 1].sequence + 1),
        missingTiming: out.length > 1 && out.some(frame => frame.at === undefined),
    };
}

/** Never guesses a card. Historic opponent faces are restored only from final revealed cards plus recorded later plays. */
export function replayHand(timeline: ReplayTimeline, frame: ReplayFrame, seatId: number): { cards: number[]; count: number } {
    const seat = frame.snapshot.seats?.[String(seatId)];
    const terminalSeat = timeline.terminal?.seats?.[String(seatId)];
    const limit = (value: unknown): number | undefined => {
        const n = Number(value);
        return Number.isSafeInteger(n) && n >= 0 && n <= 54 ? n : undefined;
    };
    if (!frame.inferred && (frame.snapshot.cardsDealt === false || frame.snapshot.phase === 'WAITING')) {
        return { cards: [], count: 0 };
    }
    const raw = isReplayTerminal(frame.snapshot) && !frame.inferred
        && Array.isArray(seat?.remainingCards) && (seat.remainingCards.length || seat.cardCount === 0)
        ? seat.remainingCards : seat?.cards ?? seat?.remainingCards;
    const visible = replayCards(raw);
    const count = limit(seat?.cardCount) ?? limit(raw?.length);
    if (!frame.inferred && count !== undefined && visible.length === count) return { cards: visible, count };
    // Trust identity and card uniqueness as well as the card count. Archived
    // departures/rematches must not leak a different player's former hand.
    if (seat && terminalSeat && String(seat.playerId) === String(terminalSeat.playerId)) {
        const remaining = replayCards(terminalSeat.remainingCards);
        const finalFaces = remaining.length || terminalSeat.cardCount === 0 ? remaining : replayCards(terminalSeat.cards);
        const finalCount = limit(terminalSeat.cardCount) ?? finalFaces.length;
        if (finalFaces.length === finalCount) {
            const restored = [...finalFaces];
            for (const operation of timeline.operations.slice(frame.operationCount)) {
                if (replayAction(operation) === 'play' && Number(operation.seat) === seatId) {
                    restored.push(...replayCards(operation.cards));
                }
            }
            if ((frame.inferred || count === restored.length)
                && restored.length <= 54 && new Set(restored).size === restored.length) {
                return { cards: restored, count: restored.length };
            }
        }
    }
    // For compacted states an earlier/later count is not the current count.
    return { cards: [], count: frame.inferred ? -1 : count ?? -1 };
}
