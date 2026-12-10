import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const local = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creator = '/Applications/Cocos/Creator/3.8.8-aoo-verified/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(local) ? local : (existsSync(creator) ? creator : 'typescript'));
const sourcePath = 'ui/club/ClubRoom';
const editorPath = 'UICreateRoom';
const game = { gameId: 1001, gameCode: 'chengdu1001', displayName: '成都麻将', categoryCode: 'MAHJONG',
    familyCode: 'mahjong', playVersion: 'v1' };
const configuration = { ui: { fields: [{ key: 'rounds' }], roomRuleSourceHash: 'published-hash' } };

function readController(file, name, overrides) {
    const source = readFileSync(new URL(`../../assets/${file}.ts`, import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports,console){${code}\n})`)(
        key => overrides[key.split('/').at(-1)] ?? {}, module, module.exports,
        { info: () => {}, warn: () => {}, error: () => {} });
    return name === null ? module.exports : module.exports[name];
}

const ClubRooms = readController('Club/Code/Runtime/UnionRoomController', 'UnionRoomController', {});
const PlaySelector = readController('Modules/CreateRoom/Code/PlaySelectorController', 'PlaySelectorController', {
    Storage: { ScopedPreferenceStore: class { load() { return null; } }, BrowserKeyValueStorage: class { get() { return null; } } },
    NumKeyService: { NumKeyService: class {} },
    PlaySelectorGameVisibility: readController('Modules/CreateRoom/Code/PlaySelectorGameVisibility', null, {}),
    HallRoomGateway: { createRoomRuleFields: (_, fields) => fields },
    XmlRoomRuleGroups: { withJointDebuggingField: (_, fields) => fields },
    ProductionApiClient: { ProductionApiError: class extends Error {} },
    HostRouteStore: { hostRouteStore: { load: () => null } },
});
function deferred() {
    let resolve, reject;
    const promise = new Promise((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function legacyForm(shown) {
    return { shown, node: { active: shown, isValid: true }, isShown() { return this.shown; }, find: () => null };
}
async function fixture() {
    const events = [], lifecycle = new Map();
    const asset = deferred(), catalog = deferred(), rules = deferred();
    const source = legacyForm(true), editor = legacyForm(false);
    const host = { active: false };
    const forms = {
        register(path, options) { lifecycle.set(path, options.lifecycle); },
        isAlive: () => true,
        close(path) {
            const form = path === editorPath ? editor : source;
            events.push(['close', path, editor.node.active]);
            form.shown = false;
            form.node.active = false;
            lifecycle.get(path).onClose?.(form);
        },
        async show(path) {
            events.push(['ordinary-show', path]);
            return editor;
        },
        async mountForRecovery(path, ...args) {
            events.push(['staged-mount', path]);
            await asset.promise;
            editor.shown = true;
            editor.node.active = true;
            lifecycle.get(path).onShow(editor, ...args);
            return editor;
        },
    };
    const club = new ClubRooms(forms, {});
    club.install();
    club.form = source;
    club.context = { mode: 'club', clubId: 7, unionId: 0 };
    const hall = {
        catalog() { events.push(['catalog']); return catalog.promise; },
        configuration() { events.push(['configuration']); return rules.promise; },
        create() { assert.fail('opening rules must not create a room'); },
    };
    const selector = new PlaySelector(forms, host, {}, hall, () => {}, message => events.push(['notice', message]), '1',
        row => row.gameCode === game.gameCode && row.playVersion === game.playVersion);
    await selector.install();
    selector.renderGames = () => {};
    selector.applyRuleSchema = () => { events.push(['rendered-rules']); };
    selector.scheduleSchemaRefresh = () => {};
    return { asset, catalog, rules, club, source, editor, host, forms, events };
}

test('new room keeps native popup through prefab and schema loads, then swaps already-prepared rules once', async () => {
    const f = await fixture();
    const opening = f.club.openNext(null);
    await f.club.openNext(null);
    assert.deepEqual(f.events, [['staged-mount', editorPath]]);
    assert.equal(f.source.node.active, true);
    f.asset.resolve();
    await opening;
    assert.equal(f.editor.node.active, false);
    assert.equal(f.source.node.active, true);
    f.catalog.resolve([game]);
    await tick();
    assert.equal(f.editor.node.active, false);
    assert.equal(f.source.node.active, true);
    f.rules.resolve(configuration);
    await tick();
    assert.equal(f.editor.node.active, true);
    assert.equal(f.source.node.active, false);
    assert.deepEqual(f.events, [['staged-mount', editorPath], ['catalog'], ['configuration'], ['rendered-rules'],
        ['close', sourcePath, true]]);
    f.forms.close(editorPath);
    assert.equal(f.host.active, false, 'selector Back must not expose the ordinary lobby over the Club');
});

test('authority rule failure keeps the original Room Management popup and releases the opening guard', async () => {
    const f = await fixture();
    const opening = f.club.openNext(null);
    f.asset.resolve();
    await opening;
    f.catalog.resolve([game]);
    await tick();
    f.rules.reject(new Error('schema not available'));
    await tick();
    assert.equal(f.editor.shown, false);
    assert.equal(f.source.node.active, true);
    assert.equal(f.club.openingNewRuleEditor, null);
    assert.ok(f.events.some(event => event[0] === 'notice' && event[1] === 'schema not available'));
    assert.ok(!f.events.some(event => event[0] === 'close' && event[1] === sourcePath));
});

test('closing source before the prefab resolves never exposes a late selector or requests its catalog', async () => {
    const f = await fixture();
    const opening = f.club.openNext(null);
    f.forms.close(sourcePath);
    f.asset.resolve();
    await opening;
    await tick();
    assert.equal(f.editor.node.active, false);
    assert.equal(f.editor.shown, false);
    assert.ok(!f.events.some(event => event[0] === 'catalog'));
});

test('closing source during the schema read cannot resurrect the hidden target', async () => {
    const f = await fixture();
    const opening = f.club.openNext(null);
    f.asset.resolve();
    await opening;
    f.catalog.resolve([game]);
    await tick();
    f.forms.close(sourcePath);
    f.rules.resolve(configuration);
    await tick();
    assert.equal(f.editor.node.active, false);
    assert.equal(f.editor.shown, false);
    assert.deepEqual(f.events.filter(event => event[0] === 'close' && event[1] === sourcePath),
        [['close', sourcePath, false]]);
});

test('editing an existing template keeps the previous non-staged flow', async () => {
    const f = await fixture();
    await f.club.openNext({ gameCode: 'chengdu1001', gameIndex: 4 });
    assert.deepEqual(f.events, [['ordinary-show', editorPath], ['close', sourcePath, false]]);
});
