import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require(existsSync(new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname)
    ? new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname
    : '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js');
class Button { static EventType = { CLICK: 'click' }; }
class Label { constructor() { this.string = ''; } }
class Layout { updateLayout() {} }
class UITransform { constructor() { this.width = 500; this.height = 75; this.contentSize = { width: 500, height: 75 }; } setContentSize(width, height) { this.width = width; this.height = height; this.contentSize = { width, height }; } }
class Sprite { constructor() { this.spriteFrame = null; } }
class ScrollView { constructor(node) { this.node = node; } scrollToTop() {} }
class Node {
    constructor(name) { this.name = name; this.children = []; this.parent = null; this.active = true; this.isValid = true; this.events = new Map(); this._eventProcessor = {}; this.components = new Map([[UITransform, new UITransform()]]); }
    add(child) { if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1); child.parent = this; this.children.push(child); return child; }
    addChild(child) { return this.add(child); }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    getChildByPath(path) { return path.split('/').reduce((node, name) => node?.getChildByName(name), this) ?? null; }
    getComponent(type) { return this.components.get(type) ?? null; }
    on(type, fn) { const list = this.events.get(type) ?? []; list.push(fn); this.events.set(type, list); }
    off(type, fn) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== fn)); }
    emit(type) { for (const fn of [...(this.events.get(type) ?? [])]) fn(); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
    destroy() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; this.isValid = false; }
}
const clone = source => { const target = new Node(source.name); target.active = source.active; for (const [type, value] of source.components) { if (type === Label) { const label = new Label(); label.string = value.string; target.components.set(type, label); } else if (type === Sprite) target.components.set(type, new Sprite()); else if (type === Layout) target.components.set(type, new Layout()); } for (const child of source.children) target.add(clone(child)); return target; };
const addPath = (root, path, component) => { let node = root; for (const name of path.split('/')) node = node.getChildByName(name) ?? node.add(new Node(name)); if (component) node.components.set(component, component === Label ? new Label() : component === Layout ? new Layout() : component === Sprite ? new Sprite() : new component(node)); return node; };
function tree() {
    const root = new Node('ClubSafeBox');
    for (const path of ['Panel/Header/Close', 'Body/Balance/Store', 'Body/Balance/Withdraw']) addPath(root, path);
    for (const path of ['Body/Balance/Summary/Carry/Value', 'Body/Balance/Summary/Vault/Value']) addPath(root, path, Label);
    const list = addPath(root, 'Body/History/List', ScrollView); const content = addPath(root, 'Body/History/List/View/Content', Layout); const item = content.add(new Node('Item'));
    for (const path of ['User/Profile/Id', 'User/Profile/Name', 'Amount/In', 'Amount/Out', 'Time']) addPath(item, path, Label);
    for (const path of ['Action/Store', 'Action/Withdraw']) addPath(item, path);
    addPath(item, 'User/Profile/AvatarBox/Mask/Avatar', Sprite); list.getComponent(ScrollView).node = list;
    return root;
}
const source = readFileSync(new URL('../../assets/Club/Code/Runtime/ClubBox/ClubSafeBoxController.ts', import.meta.url), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
vm.runInNewContext(`(function(require,module,exports){${output}})(require,module,module.exports)`, { module, require: name => {
    if (name === 'cc') return { Button, Label, Layout, Node, ScrollView, Sprite, UITransform, instantiate: clone };
    if (name.endsWith('UnifiedScroll')) return { UnifiedScroll: { ensure: node => node.getComponent(ScrollView) } };
    if (name.endsWith('UserAvatarService')) return { UserAvatarService: { frame: async () => null } };
    if (name.endsWith('ClubDynamicLabel')) return { setClubDynamicLabel: (label, _path, value) => { label.string = value; } };
    return {};
} });
const Controller = module.exports.ClubSafeBoxController;
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

test('ClubSafeBox renders authoritative balance/history, refreshes clones, and releases listeners', async () => {
    const root = tree(), reports = [], notices = [];
    let records = [{ operateCent: 20, time: 1 }];
    const source = { balance: async () => ({ carryCent: 100, bankCent: 40 }), records: async () => records, transfer: async delta => ({ carryCent: 100 - delta, bankCent: 40 + delta }) };
    const controller = new Controller(root, source, { id: 7, name: '玩家甲' }, { close() {}, requestAmount: async () => null, notify: value => notices.push(value), report: error => reports.push(error) });
    controller.install(); await tick();
    assert.equal(root.getChildByPath('Body/Balance/Summary/Carry/Value').getComponent(Label).string, '100');
    assert.equal(root.getChildByPath('Body/Balance/Summary/Vault/Value').getComponent(Label).string, '40');
    const content = root.getChildByPath('Body/History/List/View/Content'), template = content.getChildByName('Item'), first = content.children.find(node => node !== template);
    assert.equal(template.active, false); assert.notEqual(first, template); assert.equal(first.getChildByPath('User/Profile/Name').getComponent(Label).string, '玩家甲'); assert.equal(first.getChildByPath('Amount/In').getComponent(Label).string, '+20');
    records = [{ operateCent: -5, time: 2 }]; await controller.refresh(); const second = content.children.find(node => node !== template); assert.equal(first.isValid, false); assert.equal(template.isValid, true); assert.equal(second.getChildByPath('Amount/Out').getComponent(Label).string, '-5');
    assert.equal(root.getChildByPath('Panel/Header/Close').listenerCount('click'), 1); controller.dispose(); assert.equal(root.getChildByPath('Panel/Header/Close').listenerCount('click'), 0); assert.deepEqual(reports, []); assert.deepEqual(notices, []);
});

test('ClubSafeBox store/withdraw are single mutations and disposed late work cannot update or notify', async () => {
    const root = tree(), transfer = deferred(), amount = deferred(), notices = [], reports = [], deltas = [];
    const source = { balance: async () => ({ carryCent: 100, bankCent: 40 }), records: async () => [], transfer: delta => { deltas.push(delta); return transfer.promise; } };
    const controller = new Controller(root, source, { id: 7, name: '玩家甲' }, { close() {}, requestAmount: () => amount.promise, notify: value => notices.push(value), report: error => reports.push(error) });
    controller.install(); await tick(); const store = root.getChildByPath('Body/Balance/Store'); store.emit('click'); store.emit('click'); amount.resolve(30); await tick(); assert.deepEqual(deltas, [30]);
    controller.dispose(); transfer.resolve({ carryCent: 70, bankCent: 70 }); await tick(); await tick(); assert.deepEqual(notices, []); assert.deepEqual(reports, []); assert.equal(root.getChildByPath('Body/Balance/Summary/Vault/Value').getComponent(Label).string, '40');
});

test('ClubSafeBox rejects invalid amounts and reports service failure without fake balance', async () => {
    const root = tree(), reports = []; let transfers = 0;
    const source = { balance: async () => ({ carryCent: 10, bankCent: 2 }), records: async () => [], transfer: async () => { transfers += 1; throw new Error('服务失败'); } };
    let value = 11; const controller = new Controller(root, source, { id: 7, name: '玩家甲' }, { close() {}, requestAmount: async () => value, notify() {}, report: error => reports.push(error.message) });
    controller.install(); await tick(); root.getChildByPath('Body/Balance/Store').emit('click'); await tick(); assert.equal(transfers, 0); assert.equal(reports.at(-1), '携带积分不足'); value = 1; root.getChildByPath('Body/Balance/Withdraw').emit('click'); await tick(); assert.equal(transfers, 1); assert.equal(reports.at(-1), '服务失败'); assert.equal(root.getChildByPath('Body/Balance/Summary/Vault/Value').getComponent(Label).string, '2'); controller.dispose();
});

test('ClubSafeBox pending refresh cannot render or report after dispose', async () => {
    const root = tree(), balance = deferred(), records = deferred(), reports = [];
    const controller = new Controller(root, { balance: () => balance.promise, records: () => records.promise, transfer: async () => ({}) }, { id: 7, name: '玩家甲' }, { close() {}, requestAmount: async () => null, notify() {}, report: error => reports.push(error) });
    controller.install(); controller.dispose(); balance.resolve({ carryCent: 999, bankCent: 999 }); records.resolve([{ operateCent: 999, time: 1 }]); await tick();
    assert.equal(root.getChildByPath('Body/Balance/Summary/Carry/Value').getComponent(Label).string, '');
    assert.equal(root.getChildByPath('Body/History/List/View/Content').children.length, 1); assert.deepEqual(reports, []);
});
