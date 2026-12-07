import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);
const read = relative => readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

class Button { static EventType = { CLICK: 'click' }; }
class EditBox {}
class JsonAsset {}
class Label {}
class Layout {}
class RichText {}
class ScrollView {}
class Toggle { static EventType = { TOGGLE: 'toggle' }; }
class UITransform {}
class Node {
    constructor(name) { this.name = name; this.children = []; this.parent = null; this.active = true; this.isValid = true; this.components = new Map(); this.listeners = new Map(); }
    add(child) { child.parent = this; this.children.push(child); return child; }
    getComponent(type) { return this.components.get(type) ?? null; }
    getChildByPath(path) { return path.split('/').reduce((node, name) => node?.children.find(child => child.name === name), this) ?? null; }
    on(type, listener) { const listeners = this.listeners.get(type) ?? new Set(); listeners.add(listener); this.listeners.set(type, listeners); }
    off(type, listener) { this.listeners.get(type)?.delete(listener); }
    emit(type) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener(); }
    listenerCount(type) { return this.listeners.get(type)?.size ?? 0; }
}

function prefab(relative) {
    const data = JSON.parse(read(relative));
    const nodes = new Map(data.flatMap((item, index) => item?.__type__ === 'cc.Node' ? [[index, new Node(item._name)]] : []));
    for (const [index, node] of nodes) {
        for (const child of data[index]._children ?? []) node.add(nodes.get(child.__id__));
        for (const ref of data[index]._components ?? []) {
            const types = { 'cc.Button': Button, 'cc.EditBox': EditBox, 'cc.Label': Label, 'cc.Toggle': Toggle };
            const Type = types[data[ref.__id__]?.__type__];
            if (Type) { const component = new Type(); component.node = node; node.components.set(Type, component); }
        }
    }
    return { root: [...nodes.values()].find(node => !node.parent), byName: name => [...nodes.values()].find(node => node.name === name) };
}

const source = read('assets/Club/Code/Runtime/UnionMgrController.ts');
const transpiled = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
assert.equal(transpiled.diagnostics?.length ?? 0, 0);
const module = { exports: {} };
const cc = { Button, EditBox, JsonAsset, Label, Layout, Node, RichText, ScrollView, Toggle, UITransform, instantiate: value => value, resources: {}, sys: {} };
vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports); module.exports.__RealmError = Error;`, {
    module,
    require: name => name === 'cc' ? cc : name.endsWith('UnionTotalScore')
        ? { UNION_TOTAL_SCORE_ERROR: '', parseUnionTotalScore: Number } : {},
    console,
});
const Controller = module.exports.UnionMgrController;

test('current UnionMgr production controller contains no retired page implementation', () => {
    for (const retired of [
        'btn_WanfaNode',
        'btn_RaceRankNode',
        'btn_SetSkinTypeNode',
        'btn_RaceRankZhongzhiNode',
        'selectRoomType',
        'loadRoomConfigs',
        'loadRank',
        'loadSkin',
        'changeSkin(type',
        'loadZhongzhiRank',
    ]) assert.equal(source.includes(retired), false, `retired production branch remains: ${retired}`);
    assert.match(source, /LegacyUnionZhongzhiRankController/,
        'the independent ranked-list route controller remains installed');
    assert.match(source, /LegacyUnionZhongzhiManagerController/,
        'the independent ranked-manager route controller remains installed');
    assert.match(source, /private async openRoomEditor\(/,
        'current UnionUser row editor remains available');
    assert.match(source, /private async loadRoomInfo\(/,
        'current UnionUser row detail loader remains available');
});
const tick = () => new Promise(resolve => setImmediate(resolve));

function harness(role = 3, clubId = 17, unionId = 23) {
    const alliance = prefab('assets/Club/Prefab/UnionMgr.prefab');
    const message = prefab('assets/Common/Prefab/Message.prefab');
    const calls = [];
    const controller = Object.create(Controller.prototype);
    Object.assign(controller, {
        form: { node: alliance.root }, path: 'ui/club/UnionMgr', settingSession: 7,
        pages: ['Setting', 'Data', 'Member', 'Message', 'MemberCheck', 'ForbidTable', 'Management', 'ForbidGame'],
        context: { clubId, unionId, unionPostType: role }, disposers: [], rowDisposers: [],
        boundForms: new WeakSet(), modernRows: new WeakSet(), dissolveConfirmEpoch: 0, dissolveConfirming: false,
        forms: {
            show: async (...args) => { calls.push(['show', ...args]); return { node: message.root }; },
            closeAfterPointer: path => calls.push(['closeAfterPointer', path]),
            close: path => calls.push(['close', path]),
        },
        client: { request: async (...args) => { calls.push(['request', ...args]); } },
        tip: async value => { calls.push(['tip', value]); },
    });
    return { controller, alliance, message, calls };
}

test('current alliance and confirmation prefabs expose the exact dissolve controls', () => {
    const { controller, alliance, message } = harness();
    const setting = controller.desc(alliance.root, 'btn_SettingNode');
    assert.equal(controller.desc(setting, 'btn_DissolveUnion'), alliance.byName('Btn_Dismiss'));
    for (const name of ['Btn_Dismiss', 'Btn_Cancel', 'Btn_Sure']) {
        const node = name === 'Btn_Dismiss' ? alliance.byName(name) : message.byName(name);
        assert.ok(node?.getComponent(Button), `${name} must be a real cc.Button`);
    }
});

test('non-owner cannot open or execute alliance dissolve', async () => {
    const { controller, calls } = harness(2);
    await controller.confirmDissolve();
    assert.deepEqual(calls, [['tip', '只有盟主可以解散联盟']]);
});

test('cancel closes confirmation safely and never sends a dissolve request', async () => {
    const { controller, message, calls } = harness();
    await controller.confirmDissolve();
    message.byName('Btn_Cancel').emit(Button.EventType.CLICK);
    assert.ok(calls.some(call => call[0] === 'closeAfterPointer' && call[1] === 'UIMessage'));
    assert.equal(calls.some(call => call[0] === 'request'), false);
});

test('confirm double-click sends union dissolve once, then closes and refreshes through callback', async () => {
    const { controller, message, calls } = harness();
    let resolveRequest;
    controller.client.request = (...args) => { calls.push(['request', ...args]); return new Promise(resolve => { resolveRequest = resolve; }); };
    controller.context.onDissolved = async () => { calls.push(['onDissolved']); };
    await controller.confirmDissolve();
    const sure = message.byName('Btn_Sure');
    sure.emit(Button.EventType.CLICK);
    sure.emit(Button.EventType.CLICK);
    assert.equal(calls.filter(call => call[0] === 'request').length, 1);
    const request = calls.find(call => call[0] === 'request');
    assert.equal(request[1], 'union.CUnionDissolve');
    assert.equal(request[2].clubId, 17);
    assert.equal(request[2].unionId, 23);
    resolveRequest();
    await tick(); await tick();
    assert.ok(calls.some(call => call[0] === 'tip' && call[1] === '联盟已解散'));
    assert.ok(calls.some(call => call[0] === 'close' && call[1] === 'ui/club/UnionMgr'));
    assert.equal(calls.filter(call => call[0] === 'onDissolved').length, 1);
});

test('server failure is reported without closing the alliance form or faking success', async () => {
    const { controller, message, calls } = harness();
    controller.client.request = async (...args) => { calls.push(['request', ...args]); throw new module.exports.__RealmError('测试服联盟服务不可用'); };
    await controller.confirmDissolve();
    message.byName('Btn_Sure').emit(Button.EventType.CLICK);
    await tick(); await tick();
    assert.ok(calls.some(call => call[0] === 'tip' && call[1] === '测试服联盟服务不可用'));
    assert.equal(calls.some(call => call[0] === 'close' && call[1] === 'ui/club/UnionMgr'), false);
    assert.equal(calls.some(call => call[0] === 'tip' && call[1] === '联盟已解散'), false);
});

test('binding release removes confirmation listeners and invalidates late actions', async () => {
    const { controller, message } = harness();
    await controller.confirmDissolve();
    const cancel = message.byName('Btn_Cancel');
    const sure = message.byName('Btn_Sure');
    assert.equal(cancel.listenerCount('click'), 1);
    assert.equal(sure.listenerCount('click'), 1);
    controller.releaseBindings();
    assert.equal(cancel.listenerCount('click'), 0);
    assert.equal(sure.listenerCount('click'), 0);
});

test('pending mutation survives close and a new controller cannot send the same union again', async () => {
    const first = harness();
    let resolveFirst;
    first.controller.client.request = (...args) => { first.calls.push(['request', ...args]); return new Promise(resolve => { resolveFirst = resolve; }); };
    await first.controller.confirmDissolve();
    first.message.byName('Btn_Sure').emit('click');
    assert.equal(first.calls.filter(call => call[0] === 'request').length, 1);
    first.controller.releaseBindings();

    const reopened = harness();
    await reopened.controller.confirmDissolve();
    assert.equal(reopened.calls.some(call => call[0] === 'show'), false);
    assert.ok(reopened.calls.some(call => call[0] === 'tip' && call[1] === '联盟解散请求处理中，请勿重复操作'));

    resolveFirst();
    await tick(); await tick();
    assert.equal(first.calls.some(call => call[0] === 'tip' && call[1] === '联盟已解散'), false,
        'closed owner must not receive late success UI');
    await reopened.controller.confirmDissolve();
    assert.equal(reopened.calls.filter(call => call[0] === 'show').length, 1,
        'completed request releases the business lock at a safe point');
    reopened.message.byName('Btn_Cancel').emit('click');
});

test('an older request finalizer cannot unlock another union request', async () => {
    const older = harness(3, 17, 23);
    const newer = harness(3, 18, 24);
    let resolveOlder;
    let rejectNewer;
    older.controller.client.request = (...args) => { older.calls.push(['request', ...args]); return new Promise(resolve => { resolveOlder = resolve; }); };
    newer.controller.client.request = (...args) => { newer.calls.push(['request', ...args]); return new Promise((_, reject) => { rejectNewer = reject; }); };
    await older.controller.confirmDissolve();
    older.message.byName('Btn_Sure').emit('click');
    await newer.controller.confirmDissolve();
    newer.message.byName('Btn_Sure').emit('click');
    resolveOlder();
    await tick(); await tick();

    const sameAsNewer = harness(3, 18, 24);
    await sameAsNewer.controller.confirmDissolve();
    assert.equal(sameAsNewer.calls.some(call => call[0] === 'show'), false,
        'older finalizer must not clear the newer scope lock');
    rejectNewer(new module.exports.__RealmError('联盟服务失败'));
    await tick(); await tick();
    await sameAsNewer.controller.confirmDissolve();
    assert.equal(sameAsNewer.calls.filter(call => call[0] === 'show').length, 1,
        'failed request releases only its own token and permits a later business attempt');
    sameAsNewer.message.byName('Btn_Cancel').emit('click');
});
