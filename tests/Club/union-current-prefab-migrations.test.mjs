import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js');
const root = path.resolve(import.meta.dirname, '../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

class Button { static EventType = { CLICK: 'click' }; }
class EditBox { constructor(maxLength = 20) { this.string = ''; this.maxLength = maxLength; } }
class Toggle { static EventType = { TOGGLE: 'toggle' }; constructor() { this.isChecked = false; this.node = null; } setIsCheckedWithoutNotify(value) { this.isChecked = value; } }
class Label { constructor() { this.string = ''; } }
class Layout { updateLayout() {} }
class Node {
    constructor(name, components = [], children = []) { this.name = name; this.children = children; this.active = true; this.isValid = true; this.listeners = new Map(); this.components = new Map(); for (const component of components) { this.components.set(component.constructor, component); component.node = this; } for (const child of children) child.parent = this; }
    getComponent(type) { return this.components.get(type) ?? null; }
    getComponentInChildren(type) { const own = this.getComponent(type); if (own) return own; for (const child of this.children) { const found = child.getComponentInChildren(type); if (found) return found; } return null; }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    addChild(child) {
        if (child.parent) child.parent.children = child.parent.children.filter(current => current !== child);
        child.parent = this; this.children.push(child);
    }
    destroy() { this.isValid = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    on(event, fn) { const list = this.listeners.get(event) ?? []; list.push(fn); this.listeners.set(event, list); }
    off(event, fn) { this.listeners.set(event, (this.listeners.get(event) ?? []).filter(item => item !== fn)); }
    emit(event) { for (const fn of this.listeners.get(event) ?? []) fn(); }
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function cloneNode(source) {
    const components = [...source.components.values()].map(component => {
        const copy = Object.assign(Object.create(Object.getPrototypeOf(component)), component); copy.node = null; return copy;
    });
    const copy = new Node(source.name, components, source.children.map(cloneNode)); copy.active = source.active; return copy;
}

function load(relative, exported) {
    const source = read(relative);
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    const cc = { Button, EditBox, Toggle, Label, Layout, Node, RichText: Label, ScrollView: class {}, Color: class {}, instantiate: cloneNode };
    const dependency = name => name === 'cc' ? cc
        : name.endsWith('UnifiedScroll') ? { ScrollEvents: { onBottom: () => () => {} } }
        : name.endsWith('ClubDynamicLabel') ? { setClubDynamicLabel(label, _name, value) { if (label) label.string = value; } }
        : name.endsWith('NumKeyService') ? { NumKeyService: class {} }
        : name.endsWith('LegacyClubLandscapeAdapter') ? { adaptClubModalLandscape() {} }
        : {};
    vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, { require: dependency, module, console, Map, Set, WeakMap, Promise, Date, Error, Number, String, Array, Object, Math });
    return module.exports[exported];
}

function prefabPaths(name) {
    const data = JSON.parse(read(`assets/Club/Prefab/${name}.prefab`)); const object = ref => ref?.__id__ >= 0 ? data[ref.__id__] : null;
    const rootNode = data.find(item => item?.__type__ === 'cc.Node' && item._name === name); const paths = new Set();
    const visit = (node, parent = '') => { if (!node || node.__type__ !== 'cc.Node') return; const current = `${parent}/${node._name}`; paths.add(current); for (const child of node._children ?? []) visit(object(child), current); };
    visit(rootNode); return paths;
}

test('current prefab identities and routes are unique; retired UnionRoomFee0 is absent', () => {
    const expected = { UnionRoomFee: 'd7ee9480-ed25-47e3-8180-bdc12ed61098', UnionMemberList: '939de01f-cb4c-41d2-aafc-7ff0b865732e' };
    for (const [name, uuid] of Object.entries(expected)) { const meta = JSON.parse(read(`assets/Club/Prefab/${name}.prefab.meta`)); assert.equal(meta.uuid, uuid); assert.equal(meta.userData.syncNodeName, name); }
    for (const retired of ['ClubRoomFee.prefab', 'UnionClubUserList.prefab', 'UnionRoomFee0.prefab', 'UnionRoomFee0.prefab.meta']) assert.equal(fs.existsSync(path.join(root, 'assets/Club/Prefab', retired)), false);
    const controllerMeta = JSON.parse(read('assets/Club/Code/Runtime/UnionRoomFeeController.ts.meta')); assert.equal(controllerMeta.uuid, 'f7a05e78-da8e-47f8-bb09-d1b44c0702b0');
    const feePrefab = JSON.parse(read('assets/Club/Prefab/UnionRoomFee.prefab')); assert.deepEqual([...new Set(feePrefab.map(row => row?.__type__).filter(type => type && !type.startsWith('cc.')))], []);
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    for (const name of ['UIUnionCreate', 'UnionRoomFee', 'UnionMemberList']) assert.match(registry, new RegExp(`${name}: \\{ bundle: 'club', asset: 'Prefab/${name.replace(/^UI/, '')}'`));
    assert.match(read('assets/Club/Code/Runtime/UnionMgrController.ts'), /roomFeeMode: 'union'/);
    assert.match(read('assets/Club/Code/Runtime/LegacyClubRoomManagementController.ts'), /roomFeeMode: 'club'/);
    assert.match(read('assets/Modules/CreateRoom/Code/PlaySelectorController.ts'), /mode: this\.club\.roomFeeMode/);
    assert.match(read('assets/Club/Code/Runtime/LegacyClubMainController.ts'), /mode: unionId > 0 \? 'union' : 'club'/);
});

test('UnionCreate current close, name and confirm controls perform one verified create flow', async () => {
    const Controller = load('assets/Club/Code/Runtime/LegacyUnionCreateController.ts', 'LegacyUnionCreateController');
    const edit = new EditBox(); const close = new Node('Btn_Close', [new Button()]); const confirm = new Node('Btn_Confirm', [new Button()]);
    const node = new Node('UnionCreate', [], [close, new Node('EditBox', [edit]), confirm]);
    const calls = [], registrations = new Map();
    const forms = { register: (route, config) => registrations.set(route, config), close: route => calls.push(['close', route]), show: async (...args) => calls.push(['show', ...args]) };
    const client = { request: async (protocol, packet) => { calls.push(['request', protocol, packet]); return protocol === 'union.CUnionCreate' ? { unionId: 12 } : { unionId: 12 }; } };
    const controller = new Controller(forms, client); controller.install(); const lifecycle = registrations.get('ui/club/UIUnionCreate').lifecycle;
    lifecycle.onCreate({ node }); lifecycle.onShow({ node }, { clubId: 9 }); edit.string = '测试联盟'; confirm.emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.filter(call => call[0] === 'request').length, 2);
    assert.equal(calls[0][1], 'union.CUnionCreate');
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0][2])), { clubId: 9, unionName: '测试联盟', join: 0, quit: 0, unionTotalScore: 2000, matchRate: 0, outSports: 0, prizeType: 2, ranking: 0, value: 0 });
    assert.ok(calls.some(call => call[0] === 'close' && call[1] === 'ui/club/UIUnionCreate'));
    close.emit('click'); assert.equal(close.listeners.get('click').length, 1); controller.dispose(); assert.equal(close.listeners.get('click').length, 0);
});

test('UnionCreate double click, server error, missing union and close/dispose generations fail safely', async () => {
    const Controller = load('assets/Club/Code/Runtime/LegacyUnionCreateController.ts', 'LegacyUnionCreateController');
    const make = client => {
        const edit = new EditBox(); const close = new Node('Btn_Close', [new Button()]); const confirm = new Node('Btn_Confirm', [new Button()]);
        const node = new Node('UnionCreate', [], [new Node('Popup', [], [close]), new Node('EditBox', [edit]), confirm]);
        const calls = [], registrations = new Map();
        const forms = { register: (route, config) => registrations.set(route, config), close: route => calls.push(['close', route]), show: async (...args) => calls.push(['show', ...args]) };
        const controller = new Controller(forms, client); controller.install(); const lifecycle = registrations.get('ui/club/UIUnionCreate').lifecycle; lifecycle.onCreate({ node }); lifecycle.onShow({ node }, { clubId: 7 }); edit.string = '联盟A';
        return { controller, lifecycle, confirm, calls, node };
    };
    const gate = deferred(); let sends = 0; const pending = make({ request: async protocol => { sends += 1; if (protocol === 'union.CUnionCreate') return gate.promise; return { unionId: 8 }; } });
    pending.confirm.emit('click'); pending.confirm.emit('click'); assert.equal(sends, 1); pending.lifecycle.onClose(); gate.resolve({ unionId: 8 }); await tick(); await tick(); assert.equal(sends, 1); assert.equal(pending.calls.some(call => call[0] === 'close'), false);
    const failed = make({ request: async () => { throw new Error('服务拒绝'); } }); failed.confirm.emit('click'); await tick(); assert.ok(failed.calls.some(call => call[0] === 'show' && call.at(-1) === '服务拒绝'));
    const missing = make({ request: async protocol => protocol === 'union.CUnionCreate' ? { unionId: 0 } : {} }); missing.confirm.emit('click'); await tick(); await tick(); assert.equal(missing.calls.some(call => call[0] === 'close'), false); assert.ok(missing.calls.some(call => call[0] === 'show' && String(call.at(-1)).includes('未实际创建')));
    const late = deferred(); const disposed = make({ request: async () => late.promise }); disposed.confirm.emit('click'); disposed.controller.dispose(); late.resolve({ unionId: 9 }); await tick(); assert.equal(disposed.calls.some(call => call[0] === 'close'), false);
});

test('UnionMemberList latest filter wins, production render fills rows, and reopen/close generations are safe', async () => {
    const Controller = load('assets/Club/Code/Runtime/UnionMemberListController.ts', 'UnionMemberListController');
    const input = new EditBox(), online = new Toggle(), negative = new Toggle(), count = new Label();
    const close = new Node('btn_close', [new Button()]), search = new Node('btn_search', [new Button()]);
    const labelNode = name => new Node(name, [new Label()]);
    const demo = new Node('user_demo', [], [
        ...['name', 'id', 'promoterName', 'promoterId', 'ClubCent', 'taotaifen'].map(labelNode),
        ...['btn_jzyx', 'btn_qxjz', 'img_jzyx', 'btn_changeClubCent', 'btn_setClubCent', 'btn_jjdz'].map(name => new Node(name)),
    ]);
    demo.active = false;
    const oldRow = new Node('old-row'); const layout = new Node('layout', [new Layout()], [oldRow]); const mark = new Node('mark', [], [layout, demo]);
    const node = new Node('UnionMemberList', [], [close, search, new Node('EditBox', [input]), new Node('OnlineToggle', [online]), new Node('FuToggle', [negative]), new Node('lb_OnlineCount', [count]), mark]);
    const templateIdentity = demo; const templateFields = demo.children.map(child => child.name);
    const calls = [], listRequests = [], onlineRequests = [], registrations = new Map();
    const client = { request: (protocol, packet) => { calls.push([protocol, packet]); const pending = deferred(); (protocol === 'club.CClubOnlinePlayerCount' ? onlineRequests : listRequests).push(pending); return pending.promise; } };
    const forms = { register: (route, config) => registrations.set(route, config), close() {}, show: async () => {} };
    const controller = new Controller(forms, client); controller.install(); const lifecycle = registrations.get('ui/club/UnionMemberList').lifecycle; lifecycle.onCreate({ node });
    lifecycle.onShow({ node }, 11, 22, 33, '联盟', 1);
    input.string = '600001'; search.emit('click'); online.isChecked = true; online.node.emit('toggle'); negative.isChecked = true; negative.node.emit('toggle');
    assert.equal(listRequests.length, 4, 'initial, search, online and negative changes must each supersede the prior request');
    const listPackets = calls.filter(call => call[0] === 'union.CUnionClubMemberList').map(call => call[1]);
    assert.deepEqual(JSON.parse(JSON.stringify(listPackets.at(-1))), { clubId: 11, unionId: 33, opClubId: 22, pageNum: 1, query: '600001', type: 1, losePoint: 1 });
    listRequests[0].resolve([{ shortPlayer: { pid: 1, name: '旧1' } }]); listRequests[1].resolve([{ shortPlayer: { pid: 2, name: '旧2' } }]); listRequests[2].resolve([{ shortPlayer: { pid: 3, name: '旧3' } }]);
    onlineRequests[0].resolve(6); await tick(); assert.equal(layout.children.length, 1, 'stale responses must not render');
    listRequests[3].resolve([{ shortPlayer: { pid: 600001, name: '新成员' }, upShortUser: { pid: 9, name: '队长' }, clubCent: 88, eliminatePoint: -6 }]); await tick();
    assert.equal(count.string, '当前俱乐部在线人数：6人'); assert.equal(oldRow.isValid, false); assert.equal(layout.children.length, 1);
    const rendered = layout.children[0]; assert.equal(rendered.name, '600001');
    assert.notEqual(rendered, templateIdentity); assert.equal(rendered.parent, layout);
    assert.equal(demo.parent, mark); assert.equal(demo.active, false); assert.equal(demo.isValid, true); assert.deepEqual(demo.children.map(child => child.name), templateFields);
    const text = name => rendered.getChildByName(name).getComponent(Label).string;
    assert.equal(text('name'), '新成员'); assert.equal(text('id'), 'ID:600001'); assert.equal(text('ClubCent'), '88'); assert.equal(text('taotaifen'), '-6');

    input.string = 'refresh'; search.emit('click'); const refreshRequest = listRequests.at(-1);
    refreshRequest.resolve([{ shortPlayer: { pid: 600002, name: '刷新成员' }, clubCent: 9, eliminatePoint: 2 }]); await tick();
    assert.equal(rendered.isValid, false, 'refresh must destroy the prior clone'); assert.equal(layout.children.length, 1); assert.equal(layout.children[0].name, '600002');
    assert.equal(demo.parent, mark); assert.equal(demo.active, false); assert.equal(demo.isValid, true); assert.deepEqual(demo.children.map(child => child.name), templateFields);

    online.isChecked = true; negative.isChecked = true; input.string = '旧条件'; const beforeReopen = listRequests.length;
    lifecycle.onShow({ node }, 11, 22, 33, '联盟', 1);
    assert.equal(listRequests.length, beforeReopen + 1, 'cached reopen must issue exactly one initial list request');
    assert.equal(online.isChecked, false); assert.equal(negative.isChecked, false); assert.equal(input.string, '');
    assert.deepEqual(JSON.parse(JSON.stringify(calls.filter(call => call[0] === 'union.CUnionClubMemberList').at(-1)[1])), { clubId: 11, unionId: 33, opClubId: 22, pageNum: 1, query: '', type: 0, losePoint: 0 });
    const rowsBeforeClose = layout.children.length; lifecycle.onClose(); listRequests.at(-1).resolve([{ shortPlayer: { pid: 99, name: '迟到' } }]); onlineRequests.at(-1).resolve(99); await tick();
    assert.equal(layout.children.length, rowsBeforeClose); assert.equal(count.string, '当前俱乐部在线人数：6人'); assert.equal(controller.form, null);
    lifecycle.onShow({ node }, 11, 22, 33, '联盟', 1); const disposeList = listRequests.at(-1), disposeOnline = onlineRequests.at(-1); controller.dispose(); disposeList.resolve([{ shortPlayer: { pid: 100 } }]); disposeOnline.resolve(100); await tick(); assert.equal(layout.children.length, rowsBeforeClose);
    controller.dispose(); assert.equal(search.listeners.get('click').length, 0); assert.equal(online.node.listeners.get('toggle').length, 0);
});

function unionRoomFeeTree() {
    const button = name => new Node(name, [new Button()]);
    const valueButton = name => new Node(name, [new Button()], [new Node('Label', [new Label()])]);
    const field = (name, maxLength = 20) => new Node(name, [new EditBox(maxLength)]);
    const toggle = name => new Node(name, [new Toggle()]);
    const roomName = field('EditBox', 8), entry = field('EditBox'), exit = field('EditBox');
    const basic = new Node('Basic', [], [new Node('RoomName', [], [roomName]), new Node('EntryCent', [], [entry]), new Node('ExitCent', [], [exit])]);
    const desk = new Node('DeskColor', [], [0, 1, 2, 3].map(index => toggle(`Option_${index}`)));
    const base = new Node('Base', [], [basic, desk]);
    const feeOptions = new Node('Options', [], ['Stage', 'Ratio', 'AA'].map(name => toggle(`Option_${name}`)));
    const rowTemplate = new Node('RowTemplate', [], [
        new Node('Threshold', [], [valueButton('Btn_Value')]), new Node('Cost', [], [valueButton('Btn_Value')]), new Node('Guarantee', [], [valueButton('Btn_Value')]), button('Btn_Add'), button('Btn_Del'),
    ]);
    const stage = new Node('Stage', [], [rowTemplate]);
    const aa = new Node('AA', [], [new Node('Fee', [], [valueButton('Btn_Value')]), new Node('Guarantee', [], [valueButton('Btn_Value')])]); aa.active = false;
    const ratio = new Node('Ratio', [], [new Node('WinnerRate', [], [valueButton('Btn_Value')]), new Node('GuaranteeRate', [], [valueButton('Btn_Value')])]); ratio.active = false;
    const content = new Node('Content', [new Layout()]); const list = new Node('List', [], [new Node('View', [], [content])]);
    const roomFree = new Node('RoomFree', [], [new Node('FeeType', [], [feeOptions]), new Node('FeeValue', [], [stage, aa, ratio]), list, new Node('Help', [new Label()])]);
    const unionRoot = new Node('Union', [], [new Node('Popup', [], [button('Btn_Close')]), new Node('Rules', [], [base, roomFree]), button('Btn_Confirm')]); unionRoot.active = false;
    const clubRoomName = field('EditBox', 8), clubDesk = new Node('DeskColor', [], [0, 1, 2, 3].map(index => toggle(`Option_${index}`)));
    const clubRoot = new Node('Club', [], [new Node('Popup', [], [button('Btn_Close')]), clubDesk, new Node('RoomName', [], [clubRoomName]), button('Btn_Confirm')]); clubRoot.active = false;
    const root = new Node('UnionRoomFee', [], [unionRoot, clubRoot]);
    return { root, unionRoot, clubRoot, clubRoomName: clubRoomName.getComponent(EditBox), roomName: roomName.getComponent(EditBox), entry: entry.getComponent(EditBox), exit: exit.getComponent(EditBox), content, rowTemplate, aa, ratio, list, toggles: { stage: feeOptions.getChildByName('Option_Stage').getComponent(Toggle), aa: feeOptions.getChildByName('Option_AA').getComponent(Toggle) } };
}

test('UnionRoomFee current tree initializes, switches fee mode, adds/removes rows and submits once', async () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController');
    const ui = unionRoomFeeTree(), registrations = new Map(), closes = [], requests = [];
    const forms = { register: (route, config) => registrations.set(route, config), close: route => closes.push(route), show: async () => {}, loadCommonNumKey: async () => null };
    const controller = new Controller(forms, { request: async (protocol, packet) => { requests.push([protocol, packet]); return { roomKey: 9 }; } }); controller.install(); const lifecycle = registrations.get('ui/club/UnionRoomFee').lifecycle;
    lifecycle.onCreate({ node: ui.root });
    lifecycle.onShow({ node: ui.root }, { mode: 'union', clubId: 7, unionId: 8, roomKey: 9, cfgData: { bRoomConfigure: { roomName: '收费桌', JoinGamePoint: 100, autoDismiss: 20, deskColor: 2, rule: { type: 2, conditions: [{ minWin: 0, cost: 1, bd: 2 }, { minWin: 10, cost: 3, bd: 4 }] } } } }, 78, { gameId: 78, gameCode: 'aypdk', baseScore: 1 });
    assert.equal(ui.unionRoot.active, true); assert.equal(ui.clubRoot.active, false);
    assert.equal(ui.roomName.string, '收费桌'); assert.equal(ui.entry.string, '100'); assert.equal(ui.exit.string, '20'); assert.equal(ui.rowTemplate.active, false); assert.equal(ui.content.children.length, 2);
    const rowValue = (row, group) => row.getChildByName(group).getChildByName('Btn_Value').getComponentInChildren(Label).string;
    assert.equal(rowValue(ui.content.children[0], 'Threshold'), '0'); assert.equal(rowValue(ui.content.children[1], 'Guarantee'), '4');
    ui.content.children[0].getChildByName('Btn_Add').emit('click'); assert.equal(ui.content.children.length, 3);
    const added = ui.content.children[2]; added.getChildByName('Btn_Del').emit('click'); assert.equal(added.isValid, false); assert.equal(ui.content.children.length, 2);
    ui.toggles.aa.isChecked = true; ui.toggles.aa.node.emit('toggle'); assert.equal(ui.aa.active, true); assert.equal(ui.list.active, false); assert.equal(ui.toggles.stage.isChecked, false);
    ui.unionRoot.getChildByName('Btn_Confirm').emit('click'); ui.unionRoot.getChildByName('Btn_Confirm').emit('click'); assert.equal(requests.length, 1); await tick();
    assert.equal(requests[0][0], 'union.CUnionCreateRoom'); assert.equal(requests[0][1].roomName, '收费桌'); assert.equal(requests[0][1].roomSportsType, 1); assert.equal(requests[0][1].clubId, 7); assert.equal(requests[0][1].unionId, 8);
    ui.unionRoot.getChildByName('Popup').getChildByName('Btn_Close').emit('click'); assert.deepEqual(closes, ['ui/club/UnionRoomFee', 'UICreateRoom', 'ui/club/UnionRoomFee', 'UICreateRoom']);
    lifecycle.onShow({ node: ui.root }, { mode: 'club', clubId: 7, gameIndex: 12, cfgData: { bRoomConfigure: { roomName: '俱乐部桌', deskColor: 1 } } }, 78, { gameId: 78, gameCode: 'aypdk', baseScore: 1, roomSportsThreshold: 999, rule: { type: 2, conditions: [] }, unionId: 88 });
    assert.equal(ui.unionRoot.active, false); assert.equal(ui.clubRoot.active, true); assert.equal(ui.clubRoomName.string, '俱乐部桌');
    assert.equal(ui.unionRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 0); assert.equal(ui.clubRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 1);
    ui.clubRoot.getChildByName('Btn_Confirm').emit('click'); ui.clubRoot.getChildByName('Btn_Confirm').emit('click'); assert.equal(requests.length, 2); await tick(); assert.equal(requests[1][0], 'club.CClubCreateGameSet');
    assert.deepEqual(JSON.parse(JSON.stringify(requests[1][1])), { gameId: 78, gameCode: 'aypdk', baseScore: 1, clubId: 7, gameIndex: 12, roomName: '俱乐部桌', deskColor: 1 });
    for (const key of ['unionId', 'roomSportsThreshold', 'JoinGamePoint', 'autoDismiss', 'roomSportsType', 'bigWinnerConsumeList', 'rule']) assert.equal(key in requests[1][1], false);
    controller.dispose(); assert.equal(ui.unionRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 0); assert.equal(ui.toggles.aa.node.listeners.get('toggle').length, 0);
});

test('UnionRoomFee four authored desk-color options select and restore their exact 0..3 value', () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController');
    for (const mode of ['union', 'club']) {
        const ui = unionRoomFeeTree(), registrations = new Map();
        const controller = new Controller({ register: (route, config) => registrations.set(route, config), close() {}, show: async () => {} }, { request: async () => ({}) });
        controller.install();
        const lifecycle = registrations.get('ui/club/UnionRoomFee').lifecycle;
        lifecycle.onCreate({ node: ui.root });
        const context = { mode, clubId: 7, unionId: mode === 'union' ? 8 : 0, gameIndex: 12, cfgData: { bRoomConfigure: { deskColor: 2 } } };
        lifecycle.onShow({ node: ui.root }, context, 78, { gameId: 78, gameCode: 'aypdk', baseScore: 1 });
        const scope = mode === 'union'
            ? ui.unionRoot.getChildByName('Rules').getChildByName('Base').getChildByName('DeskColor')
            : ui.clubRoot.getChildByName('DeskColor');
        const toggles = [0, 1, 2, 3].map(index => scope.getChildByName(`Option_${index}`).getComponent(Toggle));
        assert.deepEqual(toggles.map(toggle => toggle.isChecked), [false, false, true, false], `${mode} restores yellow index 2`);
        for (let index = 0; index < toggles.length; index += 1) {
            toggles.forEach((toggle, toggleIndex) => { toggle.isChecked = toggleIndex === index; });
            toggles[index].node.emit('toggle');
            assert.equal(controller.context.deskColor, index, `${mode} Option_${index} must keep its own index`);
        }
        controller.dispose();
    }
});

test('UnionRoomFee union or club reopen without mode clears both trees, bindings, rows and NumKey', () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController'), ui = unionRoomFeeTree(), registrations = new Map();
    const controller = new Controller({ register: (route, config) => registrations.set(route, config), close() {}, show: async () => {} }, { request: async () => ({}) }); controller.install();
    const lifecycle = registrations.get('ui/club/UnionRoomFee').lifecycle; lifecycle.onCreate({ node: ui.root });
    lifecycle.onShow({ node: ui.root }, { mode: 'union', clubId: 7, unionId: 8 }, 78, {}); assert.ok(ui.content.children.length > 0);
    const unionHandle = { disposed: 0, dispose() { this.disposed += 1; } }; controller.numKey = unionHandle;
    assert.throws(() => lifecycle.onShow({ node: ui.root }, { clubId: 7 }, 78, {}), /缺少明确 mode/);
    assert.equal(ui.unionRoot.active, false); assert.equal(ui.clubRoot.active, false); assert.equal(ui.content.children.length, 0); assert.equal(unionHandle.disposed, 1); assert.equal(controller.numKey, null); assert.equal(controller.scopeRoot, null); assert.equal(controller.mode, null);
    assert.equal(ui.unionRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 0); assert.equal(ui.toggles.aa.node.listeners.get('toggle').length, 0);
    lifecycle.onShow({ node: ui.root }, { mode: 'club', clubId: 7 }, 78, {}); assert.equal(ui.clubRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 1);
    const clubHandle = { disposed: 0, dispose() { this.disposed += 1; } }; controller.numKey = clubHandle;
    assert.throws(() => lifecycle.onShow({ node: ui.root }, { clubId: 7 }, 78, {}), /缺少明确 mode/);
    assert.equal(ui.unionRoot.active, false); assert.equal(ui.clubRoot.active, false); assert.equal(clubHandle.disposed, 1); assert.equal(controller.numKey, null); assert.equal(controller.scopeRoot, null); assert.equal(controller.mode, null); assert.equal(ui.clubRoot.getChildByName('Btn_Confirm').listeners.get('click').length, 0); controller.dispose();
});

test('UnionRoomFee NumKey latest open owns the handle and stale handles dispose exactly once', async () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController'); const ui = unionRoomFeeTree(), registrations = new Map(), opens = [];
    const forms = { register: (route, config) => registrations.set(route, config), close() {}, show: async () => {}, loadCommonNumKey: async () => null };
    const controller = new Controller(forms, { request: async () => ({}) });
    controller.numKeyService = { open: (_parent, _load, callbacks) => { const pending = deferred(); opens.push({ pending, callbacks }); return pending.promise; } };
    controller.install(); const lifecycle = registrations.get('ui/club/UnionRoomFee').lifecycle; lifecycle.onCreate({ node: ui.root }); lifecycle.onShow({ node: ui.root }, { mode: 'union', clubId: 7, unionId: 8 }, 78, { gameId: 78, gameCode: 'aypdk' });
    const fee = ui.aa.getChildByName('Fee').getChildByName('Btn_Value'), guarantee = ui.aa.getChildByName('Guarantee').getChildByName('Btn_Value');
    fee.emit('click'); guarantee.emit('click'); assert.equal(opens.length, 2);
    const handle = name => ({ name, node: new Node(name), disposed: 0, refreshDigits() {}, refreshContext() {}, dispose() { this.disposed += 1; } });
    const a = handle('A'), b = handle('B'); opens[0].pending.resolve(a); await tick(); assert.equal(a.disposed, 1); assert.notEqual(controller.numKey, a);
    opens[1].pending.resolve(b); await tick(); assert.equal(b.disposed, 0); assert.equal(controller.numKey, b);
    opens[1].callbacks.close(); opens[1].callbacks.close(); assert.equal(b.disposed, 1); assert.equal(controller.numKey, null);
    fee.emit('click'); const c = handle('C'); assert.equal(opens.length, 3); controller.dispose(); opens[2].pending.resolve(c); await tick(); assert.equal(c.disposed, 1); assert.equal(controller.numKey, null);
    fee.emit('click'); guarantee.emit('click'); assert.equal(opens.length, 3, 'dispose must release all Btn_Value listeners');
});

test('UnionRoomFee rejects invalid identity, inputs and every fee mode without sending', async () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController'); const ui = unionRoomFeeTree(), registrations = new Map(), messages = []; let requests = 0;
    const forms = { register: (route, config) => registrations.set(route, config), close() {}, show: async (...args) => messages.push(String(args.at(-1))), loadCommonNumKey: async () => null };
    const controller = new Controller(forms, { request: async () => { requests += 1; return {}; } }); controller.install(); const lifecycle = registrations.get('ui/club/UnionRoomFee').lifecycle;
    lifecycle.onCreate({ node: ui.root }); lifecycle.onShow({ node: ui.root }, { mode: 'union', clubId: 7, unionId: 8, cfgData: { bRoomConfigure: { roomName: '收费桌', JoinGamePoint: 100, autoDismiss: 20, rule: { type: 2, conditions: [{ minWin: 0, cost: 1, bd: 2 }, { minWin: 10, cost: 3, bd: 4 }] } } } }, 78, { gameId: 78, gameCode: 'aypdk' });
    const confirm = ui.unionRoot.getChildByName('Btn_Confirm'); const click = async expected => { const before = messages.length; confirm.emit('click'); await tick(); assert.equal(requests, 0); assert.equal(messages.length, before + 1); assert.equal(messages.at(-1), expected); };
    controller.context.clubId = 0; await click('俱乐部身份无效，无法保存房间收费规则'); controller.context.clubId = 7;
    ui.entry.string = '0'; await click('入场分数必须大于0'); ui.entry.string = '100'; ui.exit.string = '100'; await click('离场分数必须大于等于0且小于入场分数'); ui.exit.string = '20';
    const setRow = (index, group, value) => { ui.content.children[index].getChildByName(group).getChildByName('Btn_Value').getComponentInChildren(Label).string = String(value); };
    setRow(1, 'Threshold', 0); await click('阶梯超过分数必须依次递增'); setRow(1, 'Threshold', 10); setRow(0, 'Cost', -1); await click('阶梯房费数值格式不正确'); setRow(0, 'Cost', 1); setRow(0, 'Guarantee', -1); await click('阶梯房费数值格式不正确'); setRow(0, 'Guarantee', 2);
    ui.toggles.aa.isChecked = true; ui.toggles.aa.node.emit('toggle'); ui.aa.getChildByName('Fee').getChildByName('Btn_Value').getComponentInChildren(Label).string = '-1'; await click('AA房费不能小于0');
    const ratioToggle = ui.unionRoot.getChildByName('Rules').getChildByName('RoomFree').getChildByName('FeeType').getChildByName('Options').getChildByName('Option_Ratio').getComponent(Toggle); ratioToggle.isChecked = true; ratioToggle.node.emit('toggle');
    ui.ratio.getChildByName('WinnerRate').getChildByName('Btn_Value').getComponentInChildren(Label).string = '101'; ui.ratio.getChildByName('GuaranteeRate').getChildByName('Btn_Value').getComponentInChildren(Label).string = '0'; await click('比例必须在0到100之间');
    ui.roomName.string = '123456789'; await click('房间名称不能超过8个字符'); controller.dispose();
});

test('UnionRoomFee save packet is exact, guarded, reports errors and ignores late completion', async () => {
    const Controller = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', 'UnionRoomFeeController');
    const make = request => {
        const controller = Object.create(Controller.prototype), edit = new EditBox(8); edit.string = '测试桌'; const rootNode = new Node('UnionRoomFee'); const form = { node: rootNode }; const calls = [];
        Object.assign(controller, { form, scopeRoot: rootNode, mode: 'union', context: { mode: 'union', clubId: 2, unionId: 3, roomKey: 4, deskColor: 1, onTemplateSaved: room => calls.push(['saved', room]) }, rulePacket: { gameId: 78, gameCode: 'aypdk', baseScore: 1 }, feeType: 1, saving: false, session: 5, disposers: [], rowDisposers: [], numKey: null,
            client: { request }, forms: { close: path => calls.push(['close', path]), show: async (...args) => calls.push(['show', ...args]) }, requiredEdit: (_root, path) => path.endsWith('RoomName/EditBox') ? edit : null,
            number: (_root, path) => ({ 'Rules/Base/Basic/EntryCent/EditBox': 100, 'Rules/Base/Basic/ExitCent/EditBox': 50 }[path] ?? 0), collectConditions: () => [{ minWin: -9999999, cost: 8, bd: 2 }], clearRows() {}, closeNumKey() {},
        }); return { controller, calls, edit };
    };
    const gate = deferred(), packets = []; const current = make(async (protocol, packet) => { packets.push([protocol, packet]); return gate.promise; }); current.controller.save(); current.controller.save(); assert.equal(packets.length, 1); gate.resolve({ roomKey: 4 }); await tick();
    assert.equal(packets[0][0], 'union.CUnionCreateRoom'); assert.deepEqual(JSON.parse(JSON.stringify(packets[0][1])), { gameId: 78, gameCode: 'aypdk', baseScore: 1, clubId: 2, unionId: 3, gameIndex: 4, roomName: '测试桌', deskColor: 1, roomSportsThreshold: 100, JoinGamePoint: 100, autoDismiss: 50, roomSportsType: 1, roomSportsEveryoneConsume: 8, percentage: 0, prizePool: 2, bigWinnerConsumeList: [], rule: { type: 5, conditions: [{ minWin: -9999999, cost: 8, bd: 2 }] } });
    assert.equal(current.calls.filter(call => call[0] === 'saved').length, 1); assert.equal(current.calls.filter(call => call[0] === 'close').length, 2);
    const stagePackets = []; const stage = make(async (protocol, packet) => { stagePackets.push([protocol, packet]); return {}; }); stage.controller.feeType = 0; stage.controller.collectConditions = () => [{ minWin: 0, cost: 3, bd: 4 }, { minWin: 10, cost: 5, bd: 6 }]; stage.controller.save(); await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(stagePackets[0][1].bigWinnerConsumeList)), [{ winScore: 0, sportsPoint: 3, sportsPointCost: 4 }, { winScore: 10, sportsPoint: 5, sportsPointCost: 6 }]);
    assert.equal('clubCent' in stagePackets[0][1].bigWinnerConsumeList[0], false); assert.equal('clubCentCost' in stagePackets[0][1].bigWinnerConsumeList[0], false);
    const failed = make(async () => { throw new Error('保存拒绝'); }); failed.controller.save(); await tick(); assert.ok(failed.calls.some(call => call[0] === 'show' && call.at(-1) === '保存拒绝'));
    let invalidRequests = 0; const invalid = make(async () => { invalidRequests += 1; return {}; }); invalid.edit.string = ''; invalid.controller.save(); await tick(); assert.equal(invalidRequests, 0); assert.ok(invalid.calls.some(call => call[0] === 'show' && call.at(-1) === '房间名称不能为空'));
    const lateGate = deferred(); const late = make(async () => lateGate.promise); late.controller.save(); late.controller.dispose(); lateGate.resolve({}); await tick(); assert.equal(late.calls.length, 0);
});

test('current prefab contracts expose only the controls used by the migrated forms', () => {
    const create = prefabPaths('UnionCreate'); for (const path of ['/UnionCreate/EditBox', '/UnionCreate/Popup/Btn_Close', '/UnionCreate/Btn_Confirm']) assert.ok(create.has(path));
    const fee = prefabPaths('UnionRoomFee'); for (const path of ['/UnionRoomFee/Union/Popup/Btn_Close', '/UnionRoomFee/Union/Rules/Base/Basic/RoomName/EditBox', '/UnionRoomFee/Union/Rules/Base/Basic/EntryCent/EditBox', '/UnionRoomFee/Union/Rules/Base/Basic/ExitCent/EditBox', '/UnionRoomFee/Union/Btn_Confirm', '/UnionRoomFee/Club/Popup/Btn_Close', '/UnionRoomFee/Club/RoomName/EditBox', '/UnionRoomFee/Club/Btn_Confirm']) assert.ok(fee.has(path));
    const members = prefabPaths('UnionMemberList'); for (const path of ['/UnionMemberList/btn_close', '/UnionMemberList/bottom/btn_search', '/UnionMemberList/mark/layout', '/UnionMemberList/mark/user_demo']) assert.ok(members.has(path));
});

test('UnionRoomFee has no attached interactive component outside the current controller/framework contract', () => {
    const data = JSON.parse(read('assets/Club/Prefab/UnionRoomFee.prefab')); const nodes = new Map(); data.forEach((item, index) => { if (item?.__type__ === 'cc.Node') nodes.set(index, item); });
    const nodePath = id => { const parts = []; while (nodes.has(id)) { const node = nodes.get(id); parts.unshift(node._name); id = node._parent?.__id__; } return parts.join('/'); };
    const attached = new Set(); const visit = id => { if (attached.has(id) || !nodes.has(id)) return; attached.add(id); for (const child of nodes.get(id)._children ?? []) visit(child.__id__); }; visit(1);
    const actual = data.filter(item => ['cc.Button', 'cc.EditBox', 'cc.Toggle', 'cc.ScrollView'].includes(item?.__type__) && item._enabled !== false && attached.has(item.node?.__id__)).map(item => `${item.__type__.slice(3)} ${nodePath(item.node.__id__)}`).sort();
    const expected = [
        'Button UnionRoomFee/Union/Btn_Confirm', 'Button UnionRoomFee/Union/Popup/Btn_Close',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Stage/RowTemplate/Threshold/Btn_Value',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Stage/RowTemplate/Cost/Btn_Value',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Stage/RowTemplate/Guarantee/Btn_Value',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Stage/RowTemplate/Btn_Add',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Stage/RowTemplate/Btn_Del',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/AA/Fee/Btn_Value', 'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/AA/Guarantee/Btn_Value',
        'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Ratio/WinnerRate/Btn_Value', 'Button UnionRoomFee/Union/Rules/RoomFree/FeeValue/Ratio/GuaranteeRate/Btn_Value',
        'EditBox UnionRoomFee/Union/Rules/Base/Basic/RoomName/EditBox', 'EditBox UnionRoomFee/Union/Rules/Base/Basic/EntryCent/EditBox', 'EditBox UnionRoomFee/Union/Rules/Base/Basic/ExitCent/EditBox',
        'ScrollView UnionRoomFee/Union/Rules/RoomFree/List',
        ...[0, 1, 2, 3].map(index => `Toggle UnionRoomFee/Union/Rules/Base/DeskColor/Option_${index}`),
        ...['AA', 'Ratio', 'Stage'].map(name => `Toggle UnionRoomFee/Union/Rules/RoomFree/FeeType/Options/Option_${name}`),
        'Button UnionRoomFee/Club/Btn_Confirm', 'Button UnionRoomFee/Club/Popup/Btn_Close', 'EditBox UnionRoomFee/Club/RoomName/EditBox',
        ...[0, 1, 2, 3].map(index => `Toggle UnionRoomFee/Club/DeskColor/Option_${index}`),
    ].sort();
    assert.deepEqual(actual, expected);
    const attachedRootNames = data[1]._children.map(child => data[child.__id__]?._name);
    assert.deepEqual(attachedRootNames, ['Mask', 'Union', 'Club']);
    for (const retired of ['bg', 'bg_create', 'pointScrollView', 'btn_last', 'btn_save', 'line_6']) assert.equal(attachedRootNames.includes(retired), false);
});
