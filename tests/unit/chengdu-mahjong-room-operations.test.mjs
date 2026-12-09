import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require(process.env.AOO_TEST_TYPESCRIPT || 'typescript');
class Button { static EventType = { CLICK: 'click' }; interactable = true; clickEvents = []; }
class Node {
    static EventType = { TOUCH_END: 'touchend' };
    constructor(name = '') { this.name = name; this.children = []; this.active = false; this.button = new Button(); this.handlers = {}; }
    addChild(node) { node.parent = this; this.children.push(node); }
    removeFromParent() { this.parent.children = this.parent.children.filter(n => n !== this); }
    destroy() { this.destroyed = true; }
    getChildByName(name) { return this.children.find(n => n.name === name) ?? null; }
    getComponent(type) { return type === Button ? this.button : null; }
    off(event) { delete this.handlers[event]; }
    on(event, handler) { this.handlers[event] = handler; }
}
const instantiate = template => { const node = new Node(template.name); for (const child of template.children) node.addChild(instantiate(child)); return node; };
const file = path.resolve(import.meta.dirname, '../../assets/Games/Mahjong/Chengdu1001/Code/Chengdu1001RoomView.ts');
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
const module = { exports: {} };
vm.runInNewContext(compiled.outputText, { exports: module.exports, module, require: () => ({ Node, Button, instantiate, sp: { Skeleton: class Skeleton {} } }), console });
const { Chengdu1001RoomView } = module.exports;
const plain = v => JSON.parse(JSON.stringify(v));
function view(overrides = {}) {
    const v = Object.create(Chengdu1001RoomView.prototype);
    v.localSeat = 0; v.selectedTiles = new Set();
    v.snapshot = { roundNo: 1, phase: 'PLAYING', openingPhase: 'PLAYING', legalActions: ['DISCARD'], seats: { 0: { playerId: '7', cards: [11, 11, 12, 21] } }, ...overrides };
    return v;
}
test('normal discard selects exactly one tile, permits deselection and ignores invalid indices', () => {
    const v = view(); v.toggleTile(0); v.toggleTile(1);
    assert.deepEqual([...v.selectedTiles], [1]);
    v.toggleTile(1); assert.equal(v.selectedTiles.size, 0);
    v.toggleTile(-1); v.toggleTile(99); assert.equal(v.selectedTiles.size, 0);
});
test('opening exchange uses physical hand indices, including duplicate copies, and enforces same suit', () => {
    const v = view({ openingPhase: 'EXCHANGE', legalActions: [] });
    [0, 1, 2, 3].forEach(i => v.toggleTile(i));
    assert.deepEqual(plain(v.exchangeTiles(v.snapshot)), [11, 11, 12]);
    v.toggleTile(2); v.toggleTile(3); assert.throws(() => v.exchangeTiles(v.snapshot), /\u76f8\u540c\u82b1\u8272/);
    v.snapshot.createRules = { chengduReferenceRules: { valuesByType: { 3: { array: [3, 1] } } } };
    assert.deepEqual(plain(v.exchangeTiles(v.snapshot)), [11, 11, 21]);
});
test('submitted exchange, waiting and concealed cards do not accept selections', () => {
    const v = view({ openingPhase: 'EXCHANGE', legalActions: [], openingSelections: { exchanges: { 0: true } } });
    v.toggleTile(0); assert.equal(v.selectedTiles.size, 0);
    v.snapshot.openingPhase = 'DINGQUE'; v.toggleTile(0); assert.equal(v.selectedTiles.size, 0);
    v.snapshot.openingPhase = 'PLAYING'; v.snapshot.legalActions = ['DISCARD']; v.snapshot.seats[0].cards[0] = -1;
    v.toggleTile(0); assert.equal(v.selectedTiles.size, 0);
});
test('a public snapshot preserves hand selection while a new hand, seat or round clears it', () => {
    const v = view(); v.selectedTiles.add(1);
    v.renderSeats = v.renderHand = v.renderActions = () => {};
    v.render({ ...v.snapshot, stateVersion: 2 }, 7); assert.deepEqual([...v.selectedTiles], [1]);
    v.render({ ...v.snapshot, roundNo: 2 }, 7); assert.equal(v.selectedTiles.size, 0);
    v.selectedTiles.add(1); v.render({ ...v.snapshot, seats: { 0: { playerId: '7', cards: [11, 12] } } }, 7);
    assert.equal(v.selectedTiles.size, 0);
});
test('every authoritative gang candidate receives a distinct button and captured state version', async () => {
    const v = view({ legalActions: ['GANG'], gangCandidates: [{ type: 3, mahjongId: 11 }, { type: 4, mahjongId: 22 }], stateVersion: 19 });
    const bar = new Node('OperateBtn'); const gang = new Node('Gang'); gang.addChild(new Node('Mahjong')); bar.addChild(gang);
    v.requireTable = () => bar;
    v.requireNode = (root, name) => name === 'OperateBtn' ? bar : root.getChildByName(name);
    v.setTile = (node, tile) => { node.tile = tile; };
    const requests = []; v.actions = { gang: async (candidate, version) => requests.push([candidate.mahjongId, version]) };
    v.renderOperationButtons(v.snapshot);
    const choices = bar.children.filter(n => n.active); assert.equal(choices.length, 2);
    await choices[0].handlers.click(); await choices[1].handlers.click();
    assert.deepEqual(requests, [[11, 19], [22, 19]]);
    v.renderOperationButtons(v.snapshot); assert.equal(bar.children.length, 2);
});

test('dingque icons submit the matching tong, tiao and wan suit', async () => {
    const v = view({ openingPhase: 'DINGQUE', legalActions: [], openingSelections: { missingSuits: {} } });
    const bar = new Node('OperateBtn'); const lack = new Node('Lack'); bar.addChild(lack);
    [0, 1, 2].forEach(i => lack.addChild(new Node(String(i))));
    v.requireTable = () => bar; v.requireNode = (root, name) => name === 'OperateBtn' ? bar : root.getChildByName(name);
    const requests = []; v.actions = { dingque: async suit => requests.push(suit) };
    v.renderOperationButtons(v.snapshot);
    for (const node of lack.children) await node.handlers.click();
    assert.deepEqual(requests, ['TONG', 'TIAO', 'WAN']);
});
