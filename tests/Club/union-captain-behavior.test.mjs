import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js');

class Button { static EventType = { CLICK: 'click' }; constructor() { this.interactable = true; } }
class Toggle { static EventType = { TOGGLE: 'toggle' }; constructor() { this.isChecked = false; this.interactable = true; } }
class EditBox { constructor() { this.string = ''; this.enabled = true; } }
class Label { constructor() { this.string = ''; } }
class Layout { updateLayout() {} }
class UITransform { constructor() { this.contentSize = { width: 100, height: 40 }; } setContentSize(width, height) { this.contentSize = { width, height }; } }
class Node {
    static EventType = { TOUCH_END: 'touch-end', MOUSE_UP: 'mouse-up' };
    constructor(name, components = [], children = []) {
        this.name = name; this.children = children; this.active = true; this.isValid = true; this.listeners = new Map();
        this.components = new Map(components.map(component => [component.constructor, component]));
        for (const child of children) child.parent = this;
    }
    getComponent(type) { return this.components.get(type) ?? null; }
    getChildByPath(path) { return path.split('/').reduce((node, name) => node?.children.find(child => child.name === name) ?? null, this); }
    on(event, handler) { const items = this.listeners.get(event) ?? []; items.push(handler); this.listeners.set(event, items); }
    off(event, handler) { this.listeners.set(event, (this.listeners.get(event) ?? []).filter(item => item !== handler)); }
    emit(event) { for (const handler of [...(this.listeners.get(event) ?? [])]) handler(); }
    addChild(child) { child.parent = this; this.children.push(child); }
    removeFromParent() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
    destroy() { this.isValid = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
}

const cc = { Button, Toggle, EditBox, Label, Layout, UITransform, Node, RichText: Label, ScrollView: class {}, instantiate(node) {
    const clone = new Node(node.name, [...node.components.values()].map(component => new component.constructor()), node.children.map(child => cc.instantiate(child)));
    clone.active = node.active; return clone;
} };
const source = fs.readFileSync(new URL('../../assets/Club/Code/Runtime/UnionCaptainController.ts', import.meta.url), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const module = { exports: {} };
const dependency = name => {
    if (name === 'cc') return cc;
    if (name.endsWith('ClubDynamicLabel')) return { clubUserDisplayId: value => String(value?.displayId ?? value?.pid ?? ''), setClubDynamicLabel(label, _name, value) { if (label) label.string = value; } };
    if (name.endsWith('UnifiedScroll')) return { ScrollEvents: { onBottom: () => () => {} } };
    if (name.endsWith('RemarkController')) return { applyRemarkChange: (_row, value) => value, remarkUserContext: value => value };
    if (name.endsWith('NumKeyService')) return { NumKeyService: class { open() {} } };
    return {};
};
vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, { require: dependency, module, console, Map, Set, WeakMap, Promise, Date, Error, Number, String, Array, Object, Math });
const Controller = module.exports.UnionCaptainController;
const button = name => new Node(name, [new Button(), new UITransform()]);
const toggle = name => new Node(name, [new Toggle(), new UITransform()]);
const label = name => new Node(name, [new Label(), new UITransform()]);
const box = new EditBox();

function managerTree() {
    const playerInfo = new Node('UserInfo', [new UITransform()], [label('Name'), label('ID')]);
    const fields = ['UserNum', 'RoomNum', 'Commission', 'ContributionCent', 'BigWinNum', 'Record', 'TeamWarning', 'UserWarning', 'UserCent', 'TeamAllCent'].map(label);
    const actions = ['Btn_ModifyCent', 'Btn_SubordinateUser', 'Btn_SetCaptain', 'Btn_Record', 'Btn_Del', 'Btn_CancelCaptain', 'Btn_Dynamic', 'Btn_Commission', 'Btn_Belong', 'Btn_Permission', 'Btn_TeamWarning', 'Btn_UserWarning', 'Btn_MyCommission', 'Btn_Audit'].map(button);
    const demo = new Node('Demo', [new UITransform()], [new Node('Data', [new UITransform()], [playerInfo, ...fields]), new Node('Btns', [new UITransform()], actions), button('Btn_Show')]);
    const find = new Node('FindUser', [new UITransform()], [new Node('EditBox', [box, new UITransform()])]);
    const dates = ['Btn_Today', 'Btn_Yesterday', 'BtnBeforeYesterday', 'Btn_Day_0', 'Btn_Day_1', 'Btn_Day_2', 'Btn_Day_3'].map(toggle);
    return new Node('UnionCaptain', [new UITransform()], [
        new Node('Popup', [new UITransform()], [button('Btn_Back')]),
        new Node('Bottom', [new UITransform()], [find, button('Btn_Find'), button('Btn_AddCaptain'), button('Btn_ShowSet'), button('Btn_Report')]),
        new Node('Left', [new UITransform()], [new Node('Btns', [new UITransform()], dates)]),
        new Node('Right', [new UITransform()], [new Node('Msg', [new UITransform()], [new Node('View', [new UITransform()], [new Node('Content', [new UITransform()])]), demo])]),
        new Node('SecondaryPopup', [new UITransform()]),
    ]);
}

function savedManagerTree() {
    const serialized = JSON.parse(fs.readFileSync(new URL('../../assets/Club/Prefab/UnionCaptain.prefab', import.meta.url), 'utf8'));
    const nodes = new Map();
    serialized.forEach((item, index) => {
        if (item?.__type__ === 'cc.Node') {
            const node = new Node(item._name);
            node.active = item._active !== false;
            nodes.set(index, node);
        }
    });
    const componentTypes = {
        'cc.Button': Button, 'cc.Toggle': Toggle, 'cc.EditBox': EditBox, 'cc.Label': Label,
        'cc.RichText': Label, 'cc.Layout': Layout, 'cc.UITransform': UITransform,
    };
    for (const [index, node] of nodes) {
        const item = serialized[index];
        for (const child of item._children ?? []) node.addChild(nodes.get(child.__id__));
        for (const reference of item._components ?? []) {
            const raw = serialized[reference.__id__];
            const Type = componentTypes[raw?.__type__];
            if (!Type) continue;
            const component = new Type();
            if (component instanceof Label) component.string = raw._string ?? '';
            if (component instanceof Toggle) { component.isChecked = raw._isChecked === true; component.interactable = raw._interactable !== false; }
            component.enabled = raw._enabled !== false;
            if (component instanceof Button) component.interactable = raw._interactable !== false;
            node.components.set(Type, component);
        }
    }
    const rootIndex = serialized[0].data.__id__;
    return nodes.get(rootIndex);
}

function savedBelongTree() {
    const serialized = JSON.parse(fs.readFileSync(new URL('../../assets/Club/Prefab/ClubBelong.prefab', import.meta.url), 'utf8'));
    const nodes = new Map();
    serialized.forEach((item, index) => {
        if (item?.__type__ === 'cc.Node') {
            const node = new Node(item._name); node.active = item._active !== false; nodes.set(index, node);
        }
    });
    const componentTypes = { 'cc.Button': Button, 'cc.Toggle': Toggle, 'cc.EditBox': EditBox, 'cc.Label': Label, 'cc.UITransform': UITransform };
    for (const [index, node] of nodes) {
        const item = serialized[index];
        for (const child of item._children ?? []) node.addChild(nodes.get(child.__id__));
        for (const reference of item._components ?? []) {
            const raw = serialized[reference.__id__]; const Type = componentTypes[raw?.__type__]; if (!Type) continue;
            const value = new Type();
            if (value instanceof Label) value.string = raw._string ?? '';
            if (value instanceof Toggle) { value.isChecked = raw._isChecked === true; value.interactable = raw._interactable !== false; }
            value.enabled = raw._enabled !== false;
            if (value instanceof Button) value.interactable = raw._interactable !== false;
            node.components.set(Type, value);
        }
    }
    return nodes.get(serialized[0].data.__id__);
}

function confirmationTree() {
    const serialized = JSON.parse(fs.readFileSync(new URL('../../assets/Common/Prefab/Message.prefab', import.meta.url), 'utf8'));
    const nodes = new Map();
    serialized.forEach((item, index) => { if (item?.__type__ === 'cc.Node') nodes.set(index, new Node(item._name)); });
    for (const [index, node] of nodes) {
        const item = serialized[index];
        node.active = item._active !== false;
        for (const child of item._children ?? []) node.addChild(nodes.get(child.__id__));
        for (const reference of item._components ?? []) {
            const raw = serialized[reference.__id__];
            if (raw?.__type__ === 'cc.Button') node.components.set(Button, new Button());
            if (raw?.__type__ === 'cc.UITransform') node.components.set(UITransform, new UITransform());
        }
    }
    return { node: nodes.get(serialized[0].data.__id__) };
}

test('ClubBelong exact current controls search and save the selected ownership target', async () => {
    const requests = []; const closed = [];
    const confirm = confirmationTree();
    const forms = { close: path => closed.push(path), show: async route => route === 'UIMessage' ? confirm : null };
    const client = { request: async (protocol, packet) => {
        requests.push([protocol, packet]);
        if (protocol === 'club.CClubPromotionChangeBelongPidInfo') return { player: { pid: 22, displayId: 880022, name: 'Target' } };
        return { saved: true };
    } };
    const controller = new Controller(forms, client, 7, new Node('Lobby'));
    const root = savedBelongTree(); const form = { node: root };
    controller.bindBelong(form); controller.load = async () => {};
    assert.equal(root.getComponent(Button).interactable, false, 'authored root Button is explicitly disabled');
    assert.equal(root.getComponent(EditBox).enabled, false, 'authored root EditBox is explicitly disabled');
    assert.equal(root.getChildByPath('SearchUser/EditBox').getComponent(EditBox).enabled, true, 'real search EditBox is the only enabled input');
    assert.equal(root.getChildByPath('SearchUser/EditBox').getComponent(Button).interactable, false, 'decorative EditBox Button cannot emit an unowned action');
    assert.equal(root.getChildByPath('ToggleContainer/toggle1').getComponent(Toggle).interactable, false);
    assert.equal(root.getChildByPath('ToggleContainer/toggle2').getComponent(Toggle).interactable, false, 'selected target marker is display-only');
    controller.showBelong(form, { id: 8, pid: 11, player: { pid: 3, displayId: 880003, name: 'Current' } });
    assert.equal(root.getChildByPath('CurrentOwner/UserInfo').getComponent(Label).string, 'Current (ID:880003)');
    assert.equal(root.getChildByPath('Btn_Confirm/Label').getComponent(Label).string, '确认修改');
    assert.equal(root.getChildByPath('User').active, false);
    root.getChildByPath('SearchUser/EditBox').getComponent(EditBox).string = '880022';
    root.getChildByPath('SearchUser/Btn_Find').emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.equal(root.getChildByPath('User').active, true);
    assert.equal(root.getChildByPath('User/Name').getComponent(Label).string, 'Target');
    assert.equal(root.getChildByPath('User/ID').getComponent(Label).string, 'ID:880022');
    root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.equal((confirm.node.getChildByPath('Btn_Sure').listeners.get('click') ?? []).length, 1, 'confirmation Sure is bound');
    confirm.node.getChildByPath('Btn_Sure').emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(JSON.parse(JSON.stringify(requests)), [
        ['club.CClubPromotionChangeBelongPidInfo', { clubId: 8, query: '880022' }],
        ['club.CClubChangePromotionBelong', { clubId: 8, pid: 11, upLevelId: 22, type: 1 }],
    ]);
    assert.deepEqual(closed, ['UIMessage', 'ui/club/ClubBelong']);
    for (const path of ['Btn_Sure', 'Btn_Cancel', 'Btn_Close']) {
        assert.equal((confirm.node.getChildByPath(path).listeners.get('click') ?? []).length, 0, `${path} confirmation listener released`);
    }
    controller.dispose();
    for (const path of ['Popup/Btn_Close', 'SearchUser/Btn_Find', 'Btn_Confirm']) {
        assert.equal((root.getChildByPath(path).listeners.get('click') ?? []).length, 0, `${path} listener released`);
    }
});

test('ClubBelong search and save are single-flight and stale responses cannot cross cached reopen', async () => {
    const pending = []; const requests = []; const tips = []; const closed = []; const confirmations = [];
    const client = { request: (protocol, packet) => {
        requests.push([protocol, packet]);
        return new Promise((resolve, reject) => pending.push({ protocol, resolve, reject }));
    } };
    const controller = new Controller({ close: path => closed.push(path), show: async (...args) => {
        if (args[0] === 'UIMessage') { const confirm = confirmationTree(); confirmations.push(confirm); return confirm; }
        tips.push(args); return null;
    } }, client, 7, new Node('Lobby'));
    controller.load = async () => {};
    const root = savedBelongTree(); const form = { node: root }; controller.bindBelong(form);

    controller.showBelong(form, { id: 8, pid: 11, player: { displayId: 1, name: 'Old owner' } });
    root.getChildByPath('SearchUser/EditBox').getComponent(EditBox).string = '100';
    root.getChildByPath('SearchUser/Btn_Find').emit('click'); root.getChildByPath('SearchUser/Btn_Find').emit('click');
    assert.equal(requests.length, 1, 'double search emits one request');
    controller.releaseBelong();
    controller.showBelong(form, { id: 8, pid: 12, player: { displayId: 2, name: 'New owner' } });
    root.getChildByPath('SearchUser/EditBox').getComponent(EditBox).string = '200';
    root.getChildByPath('SearchUser/Btn_Find').emit('click');
    assert.equal(requests.length, 2, 'cached reopen starts an independent request');
    pending[0].resolve({ player: { pid: 100, displayId: 100, name: 'Late old target' } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(root.getChildByPath('User').active, false, 'old search cannot populate reopened form');
    pending[1].resolve({ player: { pid: 200, displayId: 200, name: 'Current target' } });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(root.getChildByPath('User/Name').getComponent(Label).string, 'Current target');

    root.getChildByPath('Btn_Confirm').emit('click'); root.getChildByPath('Btn_Confirm').emit('click');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(confirmations.length, 1, 'double confirm opens one confirmation');
    assert.equal((confirmations[0].node.getChildByPath('Btn_Sure').listeners.get('click') ?? []).length, 1);
    confirmations[0].node.getChildByPath('Btn_Sure').emit('click'); await Promise.resolve();
    assert.equal(requests.filter(([protocol]) => protocol === 'club.CClubChangePromotionBelong').length, 1, 'double confirm emits one mutation');
    const firstSave = pending[2]; firstSave.reject(new Error('retryable'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(root.getChildByPath('Btn_Confirm').getComponent(Button).interactable, true, 'failure releases the owned lock');
    root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve)); confirmations[1].node.getChildByPath('Btn_Sure').emit('click'); await Promise.resolve();
    assert.equal(requests.filter(([protocol]) => protocol === 'club.CClubChangePromotionBelong').length, 2, 'failed save can retry');

    const staleSave = pending[3]; controller.releaseBelong();
    controller.showBelong(form, { id: 8, pid: 13, player: { displayId: 3, name: 'Third owner' } });
    root.getChildByPath('SearchUser/EditBox').getComponent(EditBox).string = '300';
    root.getChildByPath('SearchUser/Btn_Find').emit('click'); pending[4].resolve({ player: { pid: 300, displayId: 300, name: 'Third target' } });
    await new Promise(resolve => setImmediate(resolve));
    root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve)); confirmations[2].node.getChildByPath('Btn_Sure').emit('click'); await Promise.resolve();
    assert.equal(requests.filter(([protocol]) => protocol === 'club.CClubChangePromotionBelong').length, 3, 'new session is not blocked by stale save');
    staleSave.resolve({ saved: true }); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(closed.filter(path => path === 'ui/club/ClubBelong'), [], 'late old save cannot close the reopened form');
    pending[5].resolve({ saved: true }); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(closed.filter(path => path === 'ui/club/ClubBelong'), ['ui/club/ClubBelong']);
});

test('ClubBelong confirmation callback cannot mutate after close and reopen for another player', async () => {
    const confirmations = []; const requests = [];
    const forms = { close() {}, show: async route => {
        if (route !== 'UIMessage') return null;
        const confirm = confirmationTree(); confirmations.push(confirm); return confirm;
    } };
    const controller = new Controller(forms, { request: async (protocol, packet) => { requests.push([protocol, packet]); return { saved: true }; } }, 7, new Node('Lobby'));
    controller.load = async () => {};
    const root = savedBelongTree(); const form = { node: root }; controller.bindBelong(form);
    controller.showBelong(form, { id: 8, pid: 11, player: { displayId: 1, name: 'Old owner' } });
    controller.searchParentPid = 22;
    root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.equal(confirmations.length, 1);
    assert.equal((confirmations[0].node.getChildByPath('Btn_Sure').listeners.get('click') ?? []).length, 1);

    controller.releaseBelong();
    controller.showBelong(form, { id: 9, pid: 33, player: { displayId: 2, name: 'New owner' } });
    controller.searchParentPid = 44;
    confirmations[0].node.getChildByPath('Btn_Sure').emit('click'); await Promise.resolve();
    assert.equal(requests.length, 0, 'old Sure callback is rejected before mutation');

    root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve));
    confirmations[1].node.getChildByPath('Btn_Sure').emit('click'); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(JSON.parse(JSON.stringify(requests)), [[
        'club.CClubChangePromotionBelong', { clubId: 9, pid: 33, upLevelId: 44, type: 1 },
    ]], 'new session saves only its frozen packet');
});

test('ClubBelong real Message Cancel and X send no mutation and release every listener', async () => {
    const requests = []; const confirmations = [];
    const controller = new Controller({ close() {}, show: async route => {
        if (route !== 'UIMessage') return null;
        const confirm = confirmationTree(); confirmations.push(confirm); return confirm;
    } }, { request: async (...args) => { requests.push(args); return {}; } }, 7, new Node('Lobby'));
    const root = savedBelongTree(); const form = { node: root }; controller.bindBelong(form);
    controller.showBelong(form, { id: 8, pid: 11, player: { displayId: 1, name: 'Owner' } });
    controller.searchParentPid = 22;

    for (const dismissPath of ['Btn_Cancel', 'Btn_Close']) {
        root.getChildByPath('Btn_Confirm').emit('click'); await new Promise(resolve => setImmediate(resolve));
        const confirm = confirmations.at(-1);
        for (const path of ['Btn_Sure', 'Btn_Cancel', 'Btn_Close']) {
            assert.equal((confirm.node.getChildByPath(path).listeners.get('click') ?? []).length, 1, `${path} bound`);
        }
        confirm.node.getChildByPath(dismissPath).emit('click'); await Promise.resolve();
        assert.equal(requests.length, 0, `${dismissPath} does not mutate`);
        assert.equal(root.getChildByPath('Btn_Confirm').getComponent(Button).interactable, true, `${dismissPath} releases save lock`);
        for (const path of ['Btn_Sure', 'Btn_Cancel', 'Btn_Close']) {
            assert.equal((confirm.node.getChildByPath(path).listeners.get('click') ?? []).length, 0, `${path} listener cleaned`);
        }
    }
});

test('saved UnionCaptain prefab initializes exact column paths and renders current rows across refresh and dispose', () => {
    const forms = { show: async () => null, close() {} };
    const controller = new Controller(forms, { request: async () => ({}) }, 7, new Node('Lobby'));
    const root = savedManagerTree();
    controller.bindManager({ node: root }, 'ui/club/UnionCaptain');
    controller.form = { node: root };
    controller.context = { id: 8, pid: 7, minister: 2 };
    controller.captainShowList = [0, 3, 4, 6, 7, 8, 9, 10];
    controller.captainShowSecond = [0, 1, 2];
    const row = { pid: 9, displayId: 600009, name: 'Saved Captain', number: 11, setCount: 12, shareValue: 13,
        scorePoint: 14, winner: 15, sportsPointConsume: -16, clubCent: 17, sumClubCent: 18,
        sportsPointWarning: 19, personalSportsPointWarning: 20 };
    controller.render([row]);
    const content = controller.captainPath(root, 'Right/Msg/View/Content');
    assert.equal(content.children.length, 1);
    assert.equal(controller.captainRowLabelNode(content.children[0], 'UserCent').getComponent(Label).string, '17');
    assert.equal(controller.captainRowLabelNode(content.children[0], 'TeamAllCent').getComponent(Label).string, '18');
    controller.render([{ ...row, clubCent: 27, sumClubCent: 28 }]);
    assert.equal(content.children.length, 1, 'refresh replaces the generated row');
    assert.equal(controller.captainRowLabelNode(content.children[0], 'UserCent').getComponent(Label).string, '27');
    controller.render([{ pid: 9, displayId: 600009, name: 'Missing aggregates', number: 0, setCount: 0,
        shareValue: 0, winner: 0, clubCent: 0, personalClubCentWarning: 0 }]);
    const truthful = content.children[0];
    for (const field of ['ContributionCent', 'Record', 'TeamAllCent', 'TeamWarning']) {
        assert.equal(controller.captainRowLabelNode(truthful, field).getComponent(Label).string, '—', `${field} remains unavailable`);
    }
    for (const field of ['RoomNum', 'Commission', 'BigWinNum', 'UserCent', 'UserWarning']) {
        const expected = field === 'Commission' ? '0%' : '0';
        assert.equal(controller.captainRowLabelNode(truthful, field).getComponent(Label).string, expected, `${field} preserves an authoritative zero`);
    }
    controller.dispose();
    assert.equal(content.children.length, 0, 'dispose clears generated rows');

    const brokenRoot = savedManagerTree();
    const brokenData = controller.captainPath(brokenRoot, 'Right/Msg/Demo/Data');
    const missing = controller.captainPath(brokenData, 'UserCent');
    missing.removeFromParent();
    assert.throws(() => controller.bindManager({ node: brokenRoot }, 'ui/club/UnionCaptain'), /Demo 缺少必需节点 UserCent/);
});

test('current row actions route correctly, enforce permission and suppress duplicate or late requests', async () => {
    const shown = []; const requests = []; const deferred = new Map();
    const forms = { show: async (route, value) => { shown.push([route, value]); return null; }, close() {} };
    const client = { request: async (protocol, packet) => {
        requests.push([protocol, packet]);
        if (protocol === 'club.CClubPromotionShareInfo' || protocol === 'club.CClubPromotionLevelPowerInfo') {
            return new Promise(resolve => deferred.set(protocol, resolve));
        }
        return {};
    } };
    const controller = new Controller(forms, client, 7, new Node('Lobby'));
    const root = savedManagerTree();
    controller.bindManager({ node: root }, 'ui/club/UnionCaptain');
    controller.form = { node: root }; controller.context = { id: 8, clubId: 8, unionId: 6, pid: 7, minister: 2 };
    controller.captainShowList = [0, 3, 4, 6, 7, 8, 9, 10]; controller.captainShowSecond = [0, 1, 2];
    controller.render([{ pid: 9, displayId: 600009, name: 'Member', level: 1 }]);
    const row = controller.captainPath(root, 'Right/Msg/View/Content').children[0];
    const actions = controller.captainPath(row, 'Btns');
    controller.captainPath(actions, 'Btn_Dynamic').emit('click');
    controller.captainPath(actions, 'Btn_Commission').emit('click');
    controller.captainPath(actions, 'Btn_Commission').emit('click');
    controller.captainPath(actions, 'Btn_Permission').emit('click');
    controller.captainPath(actions, 'Btn_Permission').emit('click');
    assert.deepEqual(shown.map(item => item[0]), ['ui/club/ClubDynamic']);
    assert.equal(shown[0][1].pid, 9);
    assert.equal(requests.filter(([protocol]) => protocol === 'club.CClubPromotionShareInfo').length, 1);
    assert.equal(requests.filter(([protocol]) => protocol === 'club.CClubPromotionLevelPowerInfo').length, 1);
    deferred.get('club.CClubPromotionShareInfo')({ shareValue: 12 });
    deferred.get('club.CClubPromotionLevelPowerInfo')({ invite: 1 });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(shown.map(item => item[0]), [
        'ui/club/ClubDynamic',
        'ui/club/UIUserSetBaoMingFei', 'ui/club/UIPromoterPowerOp',
    ]);

    controller.context = { id: 8, unionId: 6, pid: 7, minister: 0 };
    controller.render([{ pid: 10, name: 'No Permission', level: 1 }]);
    const deniedRow = controller.captainPath(root, 'Right/Msg/View/Content').children[0];
    assert.equal(controller.captainPath(deniedRow, 'Btns/Btn_Permission').active, false);

    let releaseLate; const lateShown = [];
    const lateController = new Controller({ show: async route => { lateShown.push(route); return null; }, close() {} }, {
        request: async () => new Promise(resolve => { releaseLate = resolve; }),
    }, 7, new Node('Lobby'));
    const lateRoot = savedManagerTree(); lateController.bindManager({ node: lateRoot }, 'ui/club/UnionCaptain');
    lateController.form = { node: lateRoot }; lateController.context = { id: 8, unionId: 6, pid: 7, minister: 2 };
    lateController.openShare({ pid: 11 }, false); lateController.dispose(); releaseLate({ shareValue: 30 });
    await Promise.resolve(); await Promise.resolve();
    assert.deepEqual(lateShown, [], 'disposed controller ignores late action responses');
});

test('current Demo renders every authored field and fails only when a current required field is absent', () => {
    const forms = { show: async () => null, close() {} }; const controller = new Controller(forms, { request: async () => ({}) }, 7, new Node('Lobby'));
    const root = managerTree(); controller.bindCaptainColumns = node => controller.captainColumns.set(node, { panel: new Node('ShowSet'), toggles: new Map(), secondary: new Map(), headers: new Map() }); controller.bindCaptainReport = () => {};
    controller.bindManager({ node: root }, 'ui/club/UnionCaptain'); controller.form = { node: root }; controller.context = { id: 8, pid: 7, minister: 2 }; controller.captainShowList = [0,3,4,6,7,8,9,10]; controller.captainShowSecond = [0,1,2];
    controller.render([{ pid:7, displayId:600007, name:'Captain', number:11, setCount:12, shareValue:13, scorePoint:14, winner:15, sportsPointConsume:-16, clubCent:17, sumClubCent:18, sportsPointWarning:19, personalSportsPointWarning:20 }]);
    const content=controller.desc(root,'content'), row=content.children[0]; const values={Name:'Captain',ID:'ID:600007',UserNum:'11',RoomNum:'12',Commission:'13%',ContributionCent:'14',BigWinNum:'15',Record:'-16',UserCent:'17',TeamAllCent:'18',TeamWarning:'19',UserWarning:'20'};
    for(const [name,value] of Object.entries(values)) assert.equal(controller.captainRowLabelNode(row,name).getComponent(Label).string,value,name);
    controller.dispose(); assert.equal(content.children.length,0);
    const broken=managerTree(), demo=controller.captainPath(broken,'Right/Msg/Demo'), data=controller.captainPath(demo,'Data'); data.children=data.children.filter(node=>node.name!=='UserCent');
    controller.bindCaptainColumns = node => controller.captainColumns.set(node, { panel:new Node('ShowSet'),toggles:new Map(),secondary:new Map(),headers:new Map() }); assert.throws(()=>controller.bindManager({node:broken},'ui/club/UnionCaptain'),/Demo 缺少必需节点 UserCent/);
    assert.equal(source.includes("lb_curSportPoint: 'ClubCent'"),false);
});

test('self row never expands and a direct subordinate appointment is single-flight, retryable and refreshes', async () => {
    const requests = []; const pending = [];
    const controller = new Controller({ show: async () => null, close() {} }, {
        request: (protocol, packet) => {
            requests.push([protocol, packet]);
            return new Promise((resolve, reject) => pending.push({ resolve, reject }));
        },
    }, 2634, new Node('Lobby'));
    const root = savedManagerTree();
    controller.bindManager({ node: root }, 'ui/club/UnionCaptain');
    controller.form = { node: root };
    controller.context = { id: 8, pid: 860532, minister: 2, promotionManagePid: 9, partnerPid: 9 };
    controller.captainShowList = [0,3,4,6,7,8,9,10]; controller.captainShowSecond = [0,1,2];
    let refreshes = 0; controller.load = async () => { refreshes += 1; };
    controller.render([
        { pid: 9, displayId: 600009, name: 'Direct child', level: 0 },
        { pid: 2634, displayId: 860532, name: 'Current account', level: 1 },
    ]);
    const content = controller.captainPath(root, 'Right/Msg/View/Content');
    const self = content.children[0], child = content.children[1];
    assert.equal(self.name, '2634', 'internal account 2634 is self even when public display id is 860532');
    assert.equal(controller.captainPath(self, 'Btn_Show').active, false);
    controller.captainPath(self, 'Btn_Show').emit('click');
    assert.equal(controller.captainPath(self, 'Btns').active, false, 'self cannot expand');
    assert.equal(controller.captainPath(child, 'Btn_Show').active, true,
        'hierarchy context ids must not make another account self');

    const appoint = controller.captainPath(child, 'Btns/Btn_SetCaptain');
    appoint.emit('click'); appoint.emit('click');
    assert.equal(requests.length, 1, 'double click sends one appointment mutation');
    assert.equal(requests[0][0], 'club.CClubSubordinateLevelAppoint');
    assert.equal(requests[0][1].clubId, 8); assert.equal(requests[0][1].pid, 9); assert.equal(requests[0][1].type, 0);
    pending[0].reject(new Error('temporary failure'));
    await new Promise(resolve => setImmediate(resolve));
    appoint.emit('click');
    assert.equal(requests.length, 2, 'failed appointment releases its owned lock for retry');
    pending[1].resolve({ saved: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshes, 1, 'successful appointment refreshes authoritative rows');

    appoint.emit('click');
    assert.equal(requests.length, 3);
    controller.managerRequest += 1; controller.captainActionRequests.clear(); controller.form = null;
    pending[2].resolve({ saved: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshes, 1, 'late completion after close cannot refresh the old form');
});

test('cancel captain sends type one with failure retry', async () => {
    const shown = [], requests = [], pending = [];
    const controller = new Controller({ show: async (...args) => shown.push(args), close() {} }, {
        request: (protocol, packet) => { requests.push([protocol, packet]); return new Promise((resolve, reject) => pending.push({ resolve, reject })); },
    }, 2634, new Node('Lobby'));
    const root = savedManagerTree(); controller.bindManager({ node: root }, 'ui/club/UnionCaptain');
    controller.form = { node: root }; controller.context = { id: 8, minister: 2 };
    controller.captainShowList = [0,3,4,6,7,8,9,10]; controller.captainShowSecond = [0,1,2];
    controller.confirmAction = async (_message, action) => action();
    let refreshes = 0; controller.load = async () => { refreshes += 1; };
    controller.render([{ pid: 9, displayId: 600009, name: 'Captain', level: 1 }]);
    const row = controller.captainPath(root, 'Right/Msg/View/Content').children[0];
    const cancel = controller.captainPath(row, 'Btns/Btn_CancelCaptain');
    cancel.emit('click'); cancel.emit('click');
    assert.equal(requests.length, 1);
    assert.equal(requests[0][0], 'club.CClubSubordinateLevelAppoint');
    assert.equal(requests[0][1].pid, 9); assert.equal(requests[0][1].type, 1);
    pending[0].reject(new Error('仍有直属下级，不能取消队长'));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(String(shown.at(-1)?.[3]), /仍有直属下级/);
    cancel.emit('click'); assert.equal(requests.length, 2, 'failure releases the cancellation lock');
    pending[1].resolve({ saved: true }); await new Promise(resolve => setImmediate(resolve));
    assert.equal(refreshes, 1, 'successful cancellation refreshes authoritative state');
});

test('current manager controls bind once and drive close, search, add and settings', () => {
    const shown = [], closed = []; const forms = { show: async path => shown.push(path), close: path => closed.push(path) };
    const controller = new Controller(forms, { request: async () => ({ clubPromotionLevelItemList: [] }) }, 7, new Node('Lobby'));
    const root = managerTree(); const panel = new Node('ShowSet'); panel.active = false;
    controller.bindCaptainColumns = node => controller.captainColumns.set(node, { panel, toggles: new Map(), secondary: new Map(), headers: new Map() });
    controller.bindCaptainReport = () => {};
    let loads = 0; const periods = []; controller.load = async () => { loads += 1; };
    controller.selectManagerPeriod = type => periods.push(type);
    controller.context = { minister: 2 };
    controller.bindManager({ node: root }, 'ui/club/UnionCaptain');
    controller.desc(root, 'btn_search').emit('click');
    controller.desc(root, 'btn_addPromoter').emit('click');
    controller.desc(root, 'btn_setShowData').emit('click');
    for (let index = 0; index <= 6; index += 1) { const date = controller.desc(root, `btn_tian${index}`); date.getComponent(Toggle).isChecked = true; date.emit('toggle'); }
    controller.captainPath(root, 'Popup/Btn_Back').emit('click');
    assert.equal(loads, 1); assert.deepEqual(shown, ['ui/club/ClubAddUser']);
    assert.equal(panel.active, true); assert.deepEqual(closed, ['ui/club/UnionCaptain']);
    assert.deepEqual(periods, [0, 1, 2, 3, 4, 5, 6]);
    assert.equal(controller.desc(root, 'btn_search').listeners.get('click').length, 1);
    panel.active = false; controller.context = { minister: 0 }; controller.desc(root, 'btn_setShowData').emit('click'); assert.equal(panel.active, false);
});

test('search fetches the complete authoritative projection and filters public ID or remark', async () => {
    const requests = []; let rendered = [];
    const controller = Object.create(Controller.prototype);
    const edit = new EditBox(); edit.string = 'VIP'; const search = new Node('FindUser', [], [new Node('EditBox', [edit])]);
    const root = new Node('UnionCaptain');
    Object.assign(controller, { form: { node: root }, context: { id: 88 }, type: 0, managerRequest: 0, captainColumns: new Map(),
        client: { request: async (protocol, packet) => { requests.push([protocol, packet]); return { clubPromotionLevelItemList: [
            { pid: 1, displayId: '600001', name: 'Alice', remarkName: 'VIP-East' },
            { pid: 2, displayId: '600002', name: 'Bob', remarkName: 'West' },
        ] }; } },
        desc: (_node, name) => name === 'searchInput' ? search : name === 'EditBox' ? search.children[0] : null,
        clubId: () => 88, render: rows => { rendered = rows; }, tip: async () => {},
    });
    await controller.load();
    assert.equal(requests[0][0], 'club.CClubPromotionLevelIncludeAll');
    assert.equal(JSON.stringify(requests[0][1]), JSON.stringify({ clubId: 88, query: '', type: 0 }));
    assert.deepEqual(rendered.map(row => row.pid), [1]);
    assert.equal(controller.matchesCaptainQuery({ displayId: '600002' }, '600002'), true);
    assert.equal(controller.matchesCaptainQuery({ pid: 9, name: 'Captain Nine' }, 'nine'), true);

    edit.string = ''; await controller.load();
    assert.equal(requests[1][0], 'club.CClubPromotionLevelList');
    assert.equal(requests[1][1].query, '');
});

test('display settings double click sends one mutation and exposes request errors', async () => {
    let resolve; let calls = 0; const tips = [];
    const controller = Object.create(Controller.prototype); const root = new Node('UnionCaptain'); const panel = new Node('ShowSet');
    const binding = { panel, toggles: new Map([[0, Object.assign(new Toggle(), { isChecked: true })]]), secondary: new Map(), headers: new Map() };
    Object.assign(controller, { form: { node: root }, context: { id: 5, minister: 2 }, activeContext: {}, managerRequest: 3, savingCaptainColumns: false,
        captainColumns: new Map([[root, binding]]), captainData: [], captainRows: new Map(), captainNodes: new WeakSet(),
        client: { request: async () => { calls += 1; return new Promise(done => { resolve = done; }); } },
        tip: async message => tips.push(message), applyCaptainColumns() {}, render() {},
    });
    const first = controller.saveCaptainColumns(root); const second = controller.saveCaptainColumns(root);
    assert.equal(calls, 1); resolve({}); await Promise.all([first, second]); assert.equal(calls, 1);

    controller.client = { request: async () => { throw new Error('保存被拒绝'); } };
    await controller.saveCaptainColumns(root); assert.deepEqual(tips, ['保存被拒绝']);
});

test('report renders all seven authoritative DTO columns and ignores a late response after dispose', async () => {
    let resolve; const pending = new Promise(done => { resolve = done; }); const labels = {};
    const controller = Object.create(Controller.prototype); const panel = new Node('Report');
    const root = new Node('UnionCaptain', [], [new Node('SecondaryPopup', [], [panel])]);
    const content = new Node('Layout', [new Layout()]); const demo = new Node('Demo', [], ['Date', 'RoomNum', 'BigWin', 'ScorePoint', 'Record', 'ClubAllCent', 'AllDeskNum'].map(label)); content.addChild(demo);
    Object.assign(controller, { captainReportRequest: 0, managerRequest: 0, form: { node: root }, context: { id: 9, pid: 17 }, playerId: 17,
        client: { request: async () => pending }, listRows: value => value, label: (node, key, value) => { labels[key] = value; }, tip: async () => {},
        forms: { close() {} }, disposers: [], captainColumns: new Map(), captainActionRequests: new Map(), captainData: [], rowDisposers: new Map(), clearRows() {},
    });
    panel.active = true;
    const task = controller.loadCaptainReport(root, panel, content, demo);
    resolve([{ dateTime: '2026-12-05', setCount: 8, winner: 3, promotionShareValue: 12.5, sportsPointConsume: -7, sumSportsPoint: 91, table: 4 }]);
    await task;
    assert.deepEqual(labels, { Date: '2026-12-05', RoomNum: '8', BigWin: '3', ScorePoint: '12.5', Record: '-7', ClubAllCent: '91', AllDeskNum: '4' });
    assert.equal(source.includes('clubCentConsume'), false);

    let lateResolve; controller.client = { request: async () => new Promise(done => { lateResolve = done; }) }; panel.active = true; controller.form = { node: root };
    const late = controller.loadCaptainReport(root, panel, content, demo); controller.dispose(); lateResolve([{ dateTime: 'late' }]); await late;
    assert.equal(controller.form, null); assert.equal(panel.active, false); assert.ok(controller.captainReportRequest > 1); assert.ok(controller.managerRequest > 0);
});

test('view report button opens the current embedded panel and close invalidates it', () => {
    const open = button('Btn_Report'); const close = button('Btn_Close'); const demo = new Node('Demo'); const layout = new Node('Layout', [new Layout()]);
    const mask = button('Mask');
    const panel = new Node('Report', [], [mask, new Node('Popup', [], [close]), new Node('Msg', [], [layout, demo])]); panel.active = false;
    const root = new Node('UnionCaptain', [], [new Node('Bottom', [], [open]), new Node('SecondaryPopup', [], [panel])]);
    const controller = Object.create(Controller.prototype); let loads = 0;
    Object.assign(controller, { captainReportRequest: 0, disposers: [], loadCaptainReport: async () => { loads += 1; } });
    controller.bindCaptainReport(root); open.emit('click'); assert.equal(panel.active, true); assert.equal(loads, 1);
    mask.emit('click'); assert.equal(panel.active, false); assert.equal(controller.captainReportRequest, 1);
    open.emit('click'); assert.equal(panel.active, true); assert.equal(loads, 2);
    close.emit('click'); assert.equal(panel.active, false); assert.equal(controller.captainReportRequest, 2);
    for (const dispose of controller.disposers) dispose(); assert.equal(open.listeners.get('click').length, 0); assert.equal(close.listeners.get('click').length, 0);
});
