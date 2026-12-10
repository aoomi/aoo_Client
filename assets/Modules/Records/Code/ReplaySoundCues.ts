import type { Chengdu1001RoomSnapshot } from '../../../Games/Mahjong/Chengdu1001/Code/Chengdu1001RoomView';
import { pdkGameAudioPath, pdkVoiceGender } from '../../../Games/Poker/PDK/Common/Code/Runtime/Room/PdkGameAudioPresenter';
import { isReplayTerminal, replayAction, replayCards, type ReplayFrame } from './PdkReplayTimeline';

const CHENGDU_AUDIO = 'Chengdu1001/Reference/NewClient/Audio/';
const PDK_ROOM_AUDIO = 'Audio/Room/';
const PDK_OPERATION_AUDIO_TYPES: Readonly<Record<string, number>> = {
    SINGLE: 2, PAIR: 3, STRAIGHT: 4, TRIPLE: 5,
    TRIPLE_WITH_ONE: 6, TRIPLE_WITH_TWO: 7, FOUR_WITH_TWO: 9,
    BOMB: 11, SPECIAL_TRIPLE_BOMB: 11, SPECIAL_TRIPLE_BOMB_WITH_ONE: 11, CONSECUTIVE_BOMB: 11,
    CONSECUTIVE_PAIRS: 14, TRIPLE_WITH_PAIR: 15, AIRPLANE_WITH_SINGLES: 16,
    AIRPLANE_WITH_PAIRS: 17, AIRPLANE_WITH_TWO: 18, AIRPLANE: 19, FOUR_WITH_TWO_PAIRS: 20,
};

export function chengduReplaySoundCues(before: Chengdu1001RoomSnapshot, next: Chengdu1001RoomSnapshot): readonly string[] {
    if (before.roundNo !== next.roundNo || before.stateVersion >= next.stateVersion) return [];
    const cues = new Set<string>();
    const seat = next.lastDiscardSeat;
    if (seat !== undefined && seat >= 0 && next.phase === 'PLAYING' && !next.finished) {
        const pile = next.discardedTiles?.[String(seat)] ?? [];
        const earlier = before.discardedTiles?.[String(seat)] ?? [];
        const tile = Number(pile.at(-1));
        // A repeated tile can still be a new discard; an old pile from a
        // refresh or a skip must not manufacture another discard.
        if (pile.length > earlier.length && tile > 0 && tile === next.lastDiscard) {
            cues.add('discard');
            const suit = ['', 'wan', 'tiao', 'tong'][Math.floor(tile / 10)];
            const rank = tile % 10;
            if (suit && rank >= 1 && rank <= 9) cues.add(suit + rank);
        }
    }
    for (const id of Object.keys(next.seats)) {
        const previous = before.melds?.[id] ?? [];
        (next.melds?.[id] ?? []).forEach((meld, index) => {
            const prior = previous[index];
            if (prior?.operation === meld.operation && prior.sourceSeat === meld.sourceSeat
                && prior.tiles.length === meld.tiles.length && prior.tiles.every((tile, i) => tile === meld.tiles[i])) return;
            if (meld.operation === 'PENG' || meld.operation === 'GANG') cues.add(meld.operation.toLowerCase());
        });
        const seatId = Number(id);
        if (next.winners.includes(seatId) && !before.winners.includes(seatId)) {
            cues.add(before.currentSeat === seatId && before.currentSeatHasDrawn ? 'zimo' : 'diaopao');
        }
    }
    return [...cues].map(name => CHENGDU_AUDIO + name);
}

export function pdkReplaySoundCues(before: ReplayFrame, next: ReplayFrame, playerId: string): readonly string[] {
    const cues: string[] = [];
    const s = next.snapshot;
    if (!next.inferred && !before.inferred && before.snapshot.cardsDealt === false && s.cardsDealt === true) {
        cues.push(PDK_ROOM_AUDIO + 'fapai');
    }
    const op = next.operation;
    const action = replayAction(op);
    // The timeline associates exactly one newly archived play/pass with its frame.
    // Don't infer sounds from the old table's visible cards or from a countdown.
    if (op && action) {
        const seat = s.seats?.[String(op.seat)];
        const cards = replayCards(op.cards);
        const raw = String(op.cardType ?? op.type ?? '').trim().toUpperCase();
        const type = action === 'pass' ? 1 : PDK_OPERATION_AUDIO_TYPES[raw] ?? (/^\d{1,2}$/.test(raw) ? Number(raw) : 0);
        const voice = pdkGameAudioPath(type, cards, pdkVoiceGender(seat as Record<string, unknown> | undefined));
        if (voice) cues.push(voice);
        else if (action === 'play' && cards.length) cues.push(PDK_ROOM_AUDIO + 'chupai');
    }
    if (!next.inferred && !isReplayTerminal(before.snapshot) && isReplayTerminal(s) && !s.dissolved && s.phase !== 'DISSOLVED') {
        const ownSeat = Object.values(s.seats ?? {}).find(seat => String(seat.playerId) === playerId);
        if (typeof ownSeat?.roundScore === 'number' && Number.isFinite(ownSeat.roundScore)) {
            cues.push(PDK_ROOM_AUDIO + (ownSeat.roundScore > 0 ? 'win' : 'lose'));
        }
    }
    return cues;
}
