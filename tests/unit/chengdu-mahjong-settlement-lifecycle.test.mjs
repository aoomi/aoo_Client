import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTypeScript } from '../helpers/load-typescript.mjs';

const { Chengdu1001RuntimeEntry } = loadTypeScript(new URL(
    '../../assets/Games/Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry.ts', import.meta.url));
const plain = value => JSON.parse(JSON.stringify(value));
test('Chengdu entry accepts the canonical room identity used after room-number joining', () => {
    class Empty {}
    const { Chengdu1001RuntimeEntry: Entry } = loadTypeScript(new URL(
        '../../assets/Games/Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry.ts', import.meta.url), {
        './Chengdu1001ProtocolAdapter': { Chengdu1001ProtocolAdapter: Empty },
        './Chengdu1001RuleAdapter': { Chengdu1001RuleAdapter: Empty },
        '../../../Common/Code/Room/RoomSettlementHistory': { RoomSettlementHistoryFeed: Empty },
    });
    const { canonicalGameCode } = loadTypeScript(new URL(
        '../../assets/Games/Common/Code/Runtime/GameRuntimeEntry.ts', import.meta.url));
    const entry = new Entry({ parent: {}, accountId: 7 });
    assert.ok(entry.canonicalGameCodes.includes(canonicalGameCode({ gameName: 'chengdu1001' })));
    assert.ok(!entry.canonicalGameCodes.includes(canonicalGameCode({ gameName: 'chengdu2001' })));
    assert.equal(entry.supportsPlayVersion('chengdu1001-v1.0.0'), true);
    assert.equal(entry.supportsPlayVersion('chengdu1001-v2.0.0'), false);
});
function runtime() {
    const entry = Object.create(Chengdu1001RuntimeEntry.prototype);
    entry.options = { accountId: 7 };
    return entry;
}
function snapshot() {
    return { roomId: 123456, stateVersion: 8, roundNo: 1, completedRounds: 1,
        totalRounds: 8, roundScored: true, roomFinished: false, continueSeats: [0], scoreScale: 100,
        seats: { 0: { playerId: '7', displayName: 'Alice', avatarUrl: 'avatar-a' },
            1: { playerId: '8', displayName: 'Bob' } },
        roundScoreDelta: { 7: 125, 8: -125 }, totalScore: { 7: 125, 8: -125 },
        createRules: { referenceRuleSummary: ['8 rounds', '2 players'] } };
}
test('small settlement preserves authority scores, player profiles and continue acknowledgement', () => {
    const result = runtime().smallSettlementData(snapshot());
    assert.equal(result.canContinue, false);
    assert.equal(result.ruleText, '8 rounds · 2 players');
    assert.deepEqual(plain(result.players.map(p => [p.displayName, p.scoreDelta])), [['Alice', 1.25], ['Bob', -1.25]]);
    assert.equal(result.players[0].avatarUrl, 'avatar-a');
    const next = snapshot(); next.continueSeats = [];
    assert.equal(runtime().smallSettlementData(next).canContinue, true);
});
test('an older request response cannot replace a newer pushed Mahjong state', async () => {
    const entry = runtime(); entry.view = {};
    entry.snapshot = snapshot();
    await entry.applySnapshot({ ...snapshot(), stateVersion: 7 });
    assert.equal(entry.snapshot.stateVersion, 8);
});
test('public membership pushes retain private hands for the same player and clear them on seat replacement', () => {
    const entry = runtime(); entry.snapshot = { ...snapshot(), phase: 'PLAYING', seats: {
        0: { playerId: '7', cards: [11, 12, 13], cardCount: 3 },
        1: { playerId: '8', cards: [0, 0], cardCount: 2 },
    } };
    entry.parseSnapshot = value => value;
    const merged = entry.mergeCommonRoomSnapshot({ phase: 'WAITING', seats: {
        0: { playerId: '7', displayName: 'Alice' }, 1: { playerId: '9', displayName: 'New player' },
    } });
    assert.deepEqual(plain(merged.seats[0].cards), [11, 12, 13]);
    assert.equal(merged.seats[0].displayName, 'Alice');
    assert.deepEqual(plain(merged.seats[1].cards), []);
    assert.equal(merged.seats[1].cardCount, 0);
    assert.equal(merged.phase, 'PLAYING');
});
test('settlement history has one identity per round even when continue changes state version', async () => {
    const entry = runtime(); const identities = new Set();
    entry.view = { render() {} };
    entry.publishCommonRoomSeats = entry.renderCommonRoomChrome = () => {};
    entry.ensureAutomaticDraw = entry.ensureRoundStarted = async () => {};
    entry.recordCommonRoomHistory = e => identities.add(e.identity);
    await entry.applySnapshot(snapshot());
    await entry.applySnapshot({ ...snapshot(), stateVersion: 9 });
    assert.equal(identities.size, 1);
});
