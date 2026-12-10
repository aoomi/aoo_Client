import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const source = readFileSync(new URL('../../assets/Games/Poker/PDK/Common/Code/Runtime/PdkPlayController.ts', import.meta.url), 'utf8');
const start = source.indexOf('    private async outCard(');
const end = source.indexOf('    private selectedIntrinsicType(', start);
const module = { exports: {} };
const js = ts.transpileModule(`export class Controller { ${source.slice(start, end)} }`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInNewContext(js, { module, exports: module.exports,
    console: { info() {} }, pdkSelectionMask: () => [] });

function createTurn() {
    const calls = [];
    const diagnostics = [];
    const setInfo = { opPos: 0, trickId: 4, operationDeadline: { operationId: 'test-op', seatId: 0 } };
    const controller = new module.exports.Controller();
    Object.assign(controller, {
        playInFlight: false, playRequestScope: null, visualMessages: [], cardNodes: [], cardValues: [],
        ownCardFlight: Promise.resolve(), tableActionPresentations: new Map(), ownLandingCards: [],
        remainingCards: new Map(),
        logic: { GetSelectCard: () => [3], GetHandCard: () => [3], GetLastCardType: () => 0 },
        runtime: { getRoom: () => ({ GetRoomProperty: () => 25 }),
            getRoomSet: () => ({ GetRoomSetInfo: () => setInfo }), getUserId: () => 111 },
        lifecycle: { play: async (...args) => { calls.push(args); return { opPos: 1 }; } },
        roomId: () => 654321, clientSeat: () => 0, record: value => typeof value === 'object' ? value : null,
        synchronizeAuthorityComparison() {}, obeysReportedSingleRule: () => true,
        missingRequiredFirstCard: () => 0, selectedIntrinsicType: () => 2,
        playOperationAnimationOnce() {}, refresh() {}, clearOwnLandingCards() {}, setRemainingCardCount() {},
        showMessage(msg) { this.visualMessages.push(msg); },
        hasUnretainedLatestAuthorityPlay: () => false, prepareOwnFlightCards: () => [],
        buildCanonicalHandCompactionPlan: () => new Map(), compactVisibleHand: async () => {},
        flyCardsToOwnAction: async () => {}, trackPresentation: promise => promise,
        traceOutCards() {}, renderHand: async () => {}, updateSelection() {},
        reportPresentationError(error, stage) { diagnostics.push([stage, error.message]); },
    });
    return { controller, calls, diagnostics, setInfo };
}

test('a visual setup failure neither blocks a valid authority request nor leaves subsequent clicks locked', async () => {
    const { controller, calls, diagnostics } = createTurn();
    let first = true;
    controller.refresh = () => { if (first) { first = false; throw new Error('missing visual node'); } };
    await controller.outCard();
    assert.equal(calls.length, 1);
    assert.equal(controller.playInFlight, false);
    assert.equal(controller.playRequestScope, null);
    assert.deepEqual(diagnostics, [['PLAY_PRESENTATION_PREPARE', 'missing visual node']]);
    await controller.outCard();
    assert.equal(calls.length, 2);
});

test('a delayed card animation cannot submit an intent from a turn already replaced by authority', async () => {
    const { controller, calls } = createTurn();
    let release;
    controller.ownCardFlight = new Promise(resolve => { release = resolve; });
    const playing = controller.outCard();
    assert.equal(controller.playInFlight, true);
    await controller.outCard();
    assert.equal(controller.visualMessages.length, 1);
    controller.playRequestScope = null;
    controller.playInFlight = false;
    controller.keepOperationsVisibleDuringPlay = false;
    release();
    await playing;
    assert.equal(calls.length, 0);
});

test('a rejected authority command stays rejected and releases the request lock', async () => {
    const { controller } = createTurn();
    const failure = new Error('invalid card type');
    controller.lifecycle.play = async () => { throw failure; };
    await assert.rejects(controller.outCard(), error => error === failure);
    assert.equal(controller.playInFlight, false);
    assert.equal(controller.keepOperationsVisibleDuringPlay, false);
    assert.equal(controller.playRequestScope, null);
});
