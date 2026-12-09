import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require(process.env.AOO_TEST_TYPESCRIPT || 'typescript');
const root = path.resolve(import.meta.dirname, '../..');
function load(relative, bindings = {}) {
    const filename = path.join(root, relative);
    const result = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true,
    });
    assert.equal(result.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    const module = { exports: {} };
    vm.runInNewContext(result.outputText, { module, exports: module.exports,
        require: name => bindings[name] ?? {}, console, setTimeout, clearTimeout }, { filename });
    return module.exports;
}
const plain = value => JSON.parse(JSON.stringify(value));
const { PlaySelectorController } = load('assets/Modules/CreateRoom/Code/PlaySelectorController.ts');
const { CreateRoomRulePresenter } = load('assets/Modules/CreateRoom/Code/CreateRoomRulePresenter.ts');

test('both create entry points can use an XML draft without the legacy baseScore override', () => {
    const draft = Object.create(PlaySelectorController.prototype);
    draft.activeConfiguration = { ui: { configurationSource: 'NEWSERVER_XML' } };
    draft.presenter = { snapshot: () => ({ playerNum: 4, baseScoreDisplay: 1.25, referenceSelfDraw: 0 }) };
    draft.baseScore = 9;
    assert.deepEqual(plain(draft.roomDraftRules()), { playerNum: 4, baseScoreDisplay: 1.25, referenceSelfDraw: 0 });
    draft.activeConfiguration = { ui: {} };
    assert.equal(draft.roomDraftRules().baseScore, 9);
});

test('cut-deck selection switches a three-player reference PDK draft back to two players', () => {
    const presenter = Object.create(CreateRoomRulePresenter.prototype);
    presenter.fields = [{ referenceGameId: 2001 }];
    presenter.values = new Map([['playerCount', 3], ['cutPoker', [true]]]);
    presenter.reconcileDependencies('cutPoker');
    assert.equal(presenter.values.get('playerCount'), 2);
    presenter.values.set('playerCount', 3);
    presenter.reconcileDependencies('playerCount');
    assert.deepEqual(plain(presenter.values.get('cutPoker')), []);
});

test('one-suit thirteen-card Mahjong cannot retain a three-player selection', () => {
    const presenter = Object.create(CreateRoomRulePresenter.prototype);
    presenter.fields = [{ referenceGameId: 1001 }];
    presenter.values = new Map([['playerNum', 3], ['suitCount', 1], ['cardsPerPlayer', 13]]);
    presenter.reconcileDependencies('suitCount');
    assert.equal(presenter.values.get('playerNum'), 2);
});
