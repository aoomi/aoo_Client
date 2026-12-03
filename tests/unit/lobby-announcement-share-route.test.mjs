import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const read = path => fs.readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
const lobby = read('assets/Lobby/Code/LobbyScreenController.ts');
const popupScript = read('scripts/ensure-popup-mask-buttons.mjs');

class Button { static EventType = { CLICK: 'click' }; }
class Label { constructor() { this.string = ''; } }
class Node {
    constructor(name) { this.name = name; this.children = []; this.parent = null; this.isValid = true; this.parts = new Map(); this.events = new Map(); }
    addChild(child) { child.parent = this; this.children.push(child); }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
    getComponent(Type) { return this.parts.get(Type) ?? null; }
    on(type, fn) { this.events.set(type, [...(this.events.get(type) ?? []), fn]); }
    off(type, fn) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== fn)); }
    emit(type, ...args) { for (const fn of [...(this.events.get(type) ?? [])]) fn(...args); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
}

function prefabTree(path) {
    const records = JSON.parse(read(path));
    const nodes = new Map();
    records.forEach((value, index) => {
        if (value?.__type__ !== 'cc.Node') return;
        const node = new Node(value._name);
        for (const ref of value._components ?? []) {
            const type = records[ref.__id__]?.__type__;
            if (type === 'cc.Button') node.addComponent(Button);
            if (type === 'cc.Label') node.addComponent(Label);
        }
        nodes.set(index, node);
    });
    for (const [index, node] of nodes) for (const ref of records[index]._children ?? []) node.addChild(nodes.get(ref.__id__));
    return [...nodes.values()].find(node => !node.parent);
}
function paths(root) {
    const values = [];
    const visit = (node, parent = '') => { const current = parent ? `${parent}/${node.name}` : node.name; values.push(current); for (const child of node.children) visit(child, current); };
    visit(root); return values;
}
function compile(path, exportName) {
    const output = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`)(name => name === 'cc' ? { Button, Label, Node } : {}, module, module.exports);
    return module.exports[exportName];
}
function host(root) {
    const registrations = new Map(), closes = [], shows = [];
    const form = { node: root, find(path) { return path.split('/').reduce((node, name) => node?.getChildByName(name) ?? null, root); } };
    return {
        registrations, closes, shows, form,
        register(name, options) { registrations.set(name, options); },
        async show(name) { shows.push(name); const lifecycle = registrations.get(name).lifecycle; lifecycle.onCreate?.(form); lifecycle.onShow?.(form); return form; },
        closeAfterPointer(name) { closes.push(name); registrations.get(name).lifecycle.onClose?.(form); },
    };
}

test('module registry has one authoritative Announcement and Share bundle route', () => {
    assert.match(registry, /Announcement:\s*\{ bundle: 'announcement-ui', asset: 'Prefab\/Announcement' \}/);
    assert.match(registry, /Share:\s*\{ bundle: 'share-ui', asset: 'Prefab\/Share' \}/);
    assert.doesNotMatch(registry, /UILobby(?:Notice|Share)\s*:|Social\/Prefab\/(?:Notice|Share)'/);
});

test('Lobby share uses ShareImage preview and the existing native social bridge', () => {
    assert.match(lobby, /performLobbyShare\(target/);
    assert.match(lobby, /this\.forms\?\.show\('UILobbyShareImage'\)/);
    assert.match(lobby, /legacySocialService\.share\('wechat'/);
    assert.match(lobby, /publicShareUrl/);
    assert.doesNotMatch(lobby, /url:\s*resolveRuntimeEndpoints\(\)\.apiBaseUrl/);
    assert.match(popupScript, /assets\/Modules\/Share\/Prefab\/Share\.prefab/);
    assert.match(popupScript, /assets\/Modules\/Announcement\/Prefab\/Announcement\.prefab/);
    assert.doesNotMatch(popupScript, /Activity\/Social\/Prefab\/(?:Share|Notice)\.prefab/);
});

test('real Lobby share callback validates payload and fails closed when native rejects', async () => {
    const perform = compile('assets/Modules/Share/Code/LobbyShareRuntime.ts', 'performLobbyShare');
    const calls = [];
    await perform('friend', async () => ({}), 'https://play.example.test/download', (url, target) => {
        calls.push({ url, target }); return true;
    });
    assert.deepEqual(calls, [{ url: 'https://play.example.test/download', target: 0 }]);
    await assert.rejects(perform('timeline', async () => ({}), 'https://play.example.test/download', (url, target) => {
        calls.push({ url, target }); return false;
    }), /未能启动分享/);
    assert.deepEqual(calls.at(-1), { url: 'https://play.example.test/download', target: 1 });
    let nativeCalls = 0;
    await assert.rejects(perform('friend', async () => ({}), undefined, () => { nativeCalls++; return true; }), /未配置/);
    await assert.rejects(perform('friend', async () => ({}), 'http://insecure.test', () => { nativeCalls++; return true; }), /HTTPS/);
    assert.equal(nativeCalls, 0, 'missing or insecure landing page never reaches the native bridge');
});

test('current module prefab trees remain the complete controller contract', () => {
    assert.deepEqual(paths(prefabTree('assets/Modules/Announcement/Prefab/Announcement.prefab')), [
        'Announcement', 'Announcement/Mask', 'Announcement/Popup', 'Announcement/Popup/Bg',
        'Announcement/Popup/Bg/nk', 'Announcement/Popup/Bg/Label', 'Announcement/Popup/gg',
        'Announcement/Popup/Title', 'Announcement/Popup/Title/Bg', 'Announcement/Popup/Title/Lab',
        'Announcement/Popup/Btn_Close', 'Announcement/Popup/Btn_Close/icon',
        'Announcement/Popup/logo_0', 'Announcement/Popup/logo_1', 'Announcement/Btn_Know',
    ]);
    assert.deepEqual(paths(prefabTree('assets/Modules/Share/Prefab/Share.prefab')), [
        'Share', 'Share/Mask', 'Share/Popup', 'Share/Popup/Bg', 'Share/Popup/Title',
        'Share/Popup/Title/Bg', 'Share/Popup/Title/Lab', 'Share/Popup/Btn_Close',
        'Share/Popup/Btn_Close/icon', 'Share/Btn_Friend', 'Share/Btn_Timeline',
        'Share/Tip', 'Share/Tip/logo', 'Share/Tip/Label',
    ]);
});

test('real Announcement prefab lifecycle renders and closes through the authored controls', async () => {
    const Controller = compile('assets/Modules/Announcement/Code/AnnouncementController.ts', 'AnnouncementController');
    const root = prefabTree('assets/Modules/Announcement/Prefab/Announcement.prefab');
    const forms = host(root), lobby = new Node('Lobby');
    const controller = new Controller(forms, lobby);
    lobby.emit('legacy-notices-updated', { items: [{ title: '系统公告', content: '维护完成' }] });
    await controller.open();
    assert.deepEqual(forms.shows, ['Announcement']);
    assert.equal(forms.registrations.get('Announcement').layoutPolicy, 'AUTHORED');
    assert.equal(forms.form.find('Popup/Bg/Label').getComponent(Label).string, '系统公告\n维护完成');
    for (const path of ['Popup/Btn_Close', 'Btn_Know']) assert.equal(forms.form.find(path).listenerCount('click'), 1);
    forms.form.find('Popup/Btn_Close').emit('click');
    assert.deepEqual(forms.closes, ['Announcement']);
    controller.destroy();
    for (const path of ['Popup/Btn_Close', 'Btn_Know']) assert.equal(forms.form.find(path).listenerCount('click'), 0);
});

test('real Share prefab lifecycle owns authored buttons, emits target and unbinds', async () => {
    const Controller = compile('assets/Modules/Share/Code/SharePanelController.ts', 'SharePanelController');
    const root = prefabTree('assets/Modules/Share/Prefab/Share.prefab');
    const forms = host(root), selected = [], failures = [];
    let release;
    const controller = new Controller(forms, target => {
        selected.push(target);
        return new Promise(resolve => { release = resolve; });
    }, error => failures.push(error));
    await controller.open();
    assert.deepEqual(forms.shows, ['Share']);
    assert.equal(forms.registrations.get('Share').layoutPolicy, 'AUTHORED');
    forms.form.find('Btn_Friend').emit('click'); forms.form.find('Btn_Timeline').emit('click');
    assert.deepEqual(selected, ['friend'], 'pending share guards a second target');
    release(); await Promise.resolve(); await Promise.resolve();
    forms.form.find('Btn_Timeline').emit('click');
    assert.deepEqual(selected, ['friend', 'timeline']);
    forms.form.find('Popup/Btn_Close').emit('click');
    assert.deepEqual(forms.closes, ['Share']);
    controller.destroy();
    release(); await Promise.resolve();
    forms.form.find('Btn_Friend').emit('click');
    assert.deepEqual(selected, ['friend', 'timeline'], 'destroyed controller cannot share');
    assert.deepEqual(failures, []);
    for (const path of ['Popup/Btn_Close', 'Btn_Friend', 'Btn_Timeline']) assert.equal(forms.form.find(path).listenerCount('click'), 0);
});

test('Share reports production-chain failure once and releases its guard', async () => {
    const Controller = compile('assets/Modules/Share/Code/SharePanelController.ts', 'SharePanelController');
    const root = prefabTree('assets/Modules/Share/Prefab/Share.prefab');
    const forms = host(root), failures = []; let calls = 0;
    const controller = new Controller(forms, async () => { calls++; throw new Error('native failed'); }, error => failures.push(error));
    await controller.open();
    forms.form.find('Btn_Friend').emit('click'); await Promise.resolve(); await Promise.resolve();
    assert.equal(calls, 1); assert.equal(failures.length, 1);
    forms.form.find('Btn_Friend').emit('click'); await Promise.resolve(); await Promise.resolve();
    assert.equal(calls, 2, 'failed attempt releases pending guard');
    controller.destroy();
});
