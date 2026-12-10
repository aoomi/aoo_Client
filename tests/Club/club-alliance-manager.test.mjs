import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
class Button { static EventType = { CLICK: 'click' }; }
class Toggle { static EventType = { TOGGLE: 'toggle' }; constructor() { this.isChecked = false; this.interactable = true; this.node = null; } setIsCheckedWithoutNotify(value) { this.isChecked = value; } }
class EditBox { constructor() { this.string = ''; this.enabled = true; this.maxLength = 20; } }
class ScrollView { constructor() { this.content = null; } }
class Label { constructor() { this.string = ''; } }
class Layout { updateLayout() {} }
class Node {
    static EventType = { TOUCH_START: 'touch-start', TOUCH_MOVE: 'touch-move', TOUCH_END: 'touch-end', TOUCH_CANCEL: 'touch-cancel', MOUSE_UP: 'mouse-up' };
    constructor(name) { this.name = name; this.children = []; this.parent = null; this.active = false; this.button = false; this.isValid = true; this.events = new Map(); }
    getComponent(type) { if (type === Button && this.button) return {}; if (type === Toggle) return this.toggle; if (type === EditBox) return this.edit; if (type === ScrollView) return this.scroll; if (type === Label) return this.label; if (type === Layout) return this.layout; return null; }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    getChildByPath(path) { return path.split('/').reduce((node, name) => node?.getChildByName(name), this) ?? null; }
    getPathInHierarchy() { return `${this.parent ? this.parent.getPathInHierarchy() + '/' : ''}${this.name}`; }
    add(child) { if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1); this.children.push(child); child.parent = this; return child; }
    addChild(child) { return this.add(child); }
    destroy() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; this.isValid = false; }
    setSiblingIndex() {}
    on(type, listener) { const listeners = this.events.get(type) ?? []; listeners.push(listener); this.events.set(type, listeners); }
    off(type, listener) { this.events.set(type, (this.events.get(type) ?? []).filter((entry) => entry !== listener)); }
    emit(type, ...args) { for (const listener of [...(this.events.get(type) ?? [])]) listener(...args); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
}
function cloneNode(source) {
    const clone = new Node(source.name); clone.active = source.active; clone.button = source.button;
    if (source.toggle) { clone.toggle = new Toggle(); clone.toggle.node = clone; clone.toggle.isChecked = source.toggle.isChecked; }
    if (source.edit) { clone.edit = new EditBox(); clone.edit.string = source.edit.string; }
    if (source.label) { clone.label = new Label(); clone.label.string = source.label.string; }
    if (source.layout) clone.layout = new Layout();
    if (source.scroll) clone.scroll = new ScrollView();
    for (const child of source.children) clone.add(cloneNode(child));
    if (clone.scroll) clone.scroll.content = clone.getChildByPath('View/Content');
    return clone;
}
const errors = [], warnings = [];
const localValues = new Map();
const sys = { localStorage: { getItem: key => localValues.has(key) ? localValues.get(key) : null, setItem: (key, value) => localValues.set(key, String(value)) } };
const canonicalBindings = [
    { gameId: 2001, gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' },
];
function load(path, cc = {}) {
    const result = ts.transpileModule(read(path), { reportDiagnostics: true, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    assert.equal(result.diagnostics?.length ?? 0, 0);
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${result.outputText}\n})(require,module,module.exports)`, {
        module, require: name => {
            if (name === 'cc') return cc;
            if (name.endsWith('CanonicalRuntimeMetadataBindings')) return {
                CANONICAL_RUNTIME_METADATA_BINDINGS: canonicalBindings,
                CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256: 'fixture-manifest',
                CANONICAL_RUNTIME_METADATA_RELEASE_EDITION: 'fixture-edition',
            };
            if (name.endsWith('CanonicalIdentityRuntimeGate')) return {
                requireCanonicalIdentityProjection: (_manifest, _edition, binding) => ({ client: binding }),
            };
            if (name.endsWith('CatalogFamilyBindings')) return {
                CATALOG_GAME_METADATA: { chengdu2001: { gameId: 2001 } },
                populateAuthoritativeGameNames: () => undefined,
            };
            if (name.endsWith('ClubDynamicLabel')) return { setClubDynamicLabel: (label, _semanticName, value) => { label.string = value; } };
            if (name.endsWith('UnifiedScroll')) return { ScrollEvents: { onBottom: view => { view.bottomBound = true; return () => { view.bottomBound = false; }; } } };
            return {};
        }, console: { error: (...args) => errors.push(args), warn: (...args) => warnings.push(args) },
    });
    return module.exports;
}
const Main = load('assets/Club/Code/Runtime/LegacyClubMainController.ts', { Node, Button, EditBox, sys }).LegacyClubMainController;
const UnionMgr = load('assets/Club/Code/Runtime/UnionMgrController.ts', { Node, Button, Toggle, EditBox, ScrollView, Label, Layout, RichText: Label, instantiate: cloneNode }).UnionMgrController;
const UnionInvite = load('assets/Club/Code/Runtime/LegacyUnionInviteController.ts', { Node, Button, EditBox }).LegacyUnionInviteController;
const RoomFee = load('assets/Club/Code/Runtime/UnionRoomFeeController.ts', { Node, Button, Toggle, EditBox }).UnionRoomFeeController;
function fixture() {
    const data = JSON.parse(read('assets/Club/Prefab/ClubMain.prefab'));
    const nodes = new Map(data.flatMap((row, index) => row?.__type__ === 'cc.Node' ? [[index, new Node(row._name)]] : []));
    for (const [index, node] of nodes) {
        for (const child of data[index]._children ?? []) node.add(nodes.get(child.__id__));
        node.button = (data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Button');
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Toggle')) { node.toggle = new Toggle(); node.toggle.node = node; }
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.EditBox')) node.edit = new EditBox();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Label')) node.label = new Label();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Layout')) node.layout = new Layout();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.ScrollView')) node.scroll = new ScrollView();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Label')) node.label = new Label();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Layout')) node.layout = new Layout();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.ScrollView')) node.scroll = new ScrollView();
    }
    return { node: [...nodes.values()].find(node => !node.parent), controller: Object.create(Main.prototype) };
}
function prefabFixture(relative) {
    const data = JSON.parse(read(relative));
    const nodes = new Map(data.flatMap((row, index) => row?.__type__ === 'cc.Node' ? [[index, new Node(row._name)]] : []));
    for (const [index, node] of nodes) {
        for (const child of data[index]._children ?? []) node.add(nodes.get(child.__id__));
        node.button = (data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Button');
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Toggle')) { node.toggle = new Toggle(); node.toggle.node = node; }
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.EditBox')) node.edit = new EditBox();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Label')) node.label = new Label();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.Layout')) node.layout = new Layout();
        if ((data[index]._components ?? []).some(ref => data[ref.__id__].__type__ === 'cc.ScrollView')) node.scroll = new ScrollView();
    }
    const root = [...nodes.values()].find(node => !node.parent);
    for (const node of nodes.values()) if (node.scroll) node.scroll.content = node.getChildByPath('View/Content');
    return { root, byName: name => [...nodes.values()].find(node => node.name === name) };
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function unionMgrHarness() {
    const { root } = prefabFixture('assets/Club/Prefab/UnionMgr.prefab');
    const controller = Object.create(UnionMgr.prototype), calls = [];
    Object.assign(controller, { form: { node: root }, context: { clubId: 7, unionId: 9 }, pages: ['Setting', 'Data', 'Member', 'Message', 'MemberCheck', 'ForbidTable', 'Management', 'ForbidGame'], settingSession: 1, page: 1, managementType: 0, managementRequest: 0, groupRequest: 0, groupMutation: false, modernRows: new WeakSet(), rowDisposers: [], disposers: [], boundForms: new WeakSet(), settingLoad: 0, messageRequest: 0, dissolveConfirmEpoch: 0, dissolveConfirming: false, messageLoading: false });
    controller.tip = async () => {}; return { root, controller, calls };
}
test('saved ClubMain buttons bind by name and Button after arbitrary nesting; duplicates list every path', () => {
    const { node, controller: c } = fixture(); const form = { node };
    for (const name of ['Btn_Event', 'Btn_Invite', 'Btn_More', 'Btn_Tabs', 'Btn_ClubList', 'Btn_Record', 'Btn_FindRoom', 'Btn_Member']) {
        const control = c.findMainNode(form, name); assert.ok(control, name);
        node.add(new Node(`moved_${name}`)).add(new Node('nested')).add(control);
        assert.equal(c.findMainNode(form, name), control);
    }
    const decoy = node.add(new Node('Btn_Event')); assert.equal(c.findMainNode(form, 'Btn_Event').button, true);
    decoy.button = true; errors.length = 0;
    assert.equal(c.findMainNode(form, 'Btn_Event'), null);
    assert.equal(errors[0][2].length, 2); assert.ok(errors[0][2].every(path => path.includes('Btn_Event')));
    assert.equal(c.findMainNode(form, 'Btn_Wechat'), null);
});
test('ClubMain role matrix exposes invite and captain only to owner or captain and recomputes cached role changes', () => {
    const { node, controller: c } = fixture(); const form = { node };
    c.refreshMoreMenuLayout = () => {};
    const check = (club, invite, captain) => {
        c.club = club; c.applyClubModeVisibility(form);
        assert.equal(c.findMainNode(form, 'Btn_Invite').active, invite);
        assert.equal(c.findMainNode(form, 'Btn_Captain').active, captain);
    };
    check({ id: 7, minister: 0, isPromotionManage: false, levelPromotion: 0 }, false, false);
    check({ id: 7, minister: 0, isPromotionManage: true, levelPromotion: 0 }, true, true);
    check({ id: 7, minister: 0, isPromotionManage: false, levelPromotion: 1 }, true, true);
    assert.equal(c.findMainNode(form, 'Btn_Room').active, false, 'captain visibility must not grant room management');
    assert.equal(c.findMainNode(form, 'Btn_BanTable').active, false, 'captain visibility must not grant alliance management');
    check({ id: 7, minister: 2, isPromotionManage: false, levelPromotion: 0 }, true, true);
    check({ id: 7, minister: 0, isPromotionManage: false, levelPromotion: 0 }, false, false);
});
test('Btn_Event route opens current manager for joined club and retains unjoined flow; registry resolves current manager', async () => {
    const c = Object.create(Main.prototype), calls = [];
    c.clubId = () => 7; c.refreshCurrentClub = async () => ({ id: 7 }); c.handleUnionDissolved = () => {};
    c.forms = { show: (...args) => calls.push(args) }; c.currentClubContext = () => ({ unionId: 9 });
    await c.openUnionEntry(); assert.equal(calls.at(-1)[0], 'ui/club/UnionMgr');
    c.currentClubContext = () => ({ unionId: 0 }); await c.openUnionEntry(); assert.equal(calls.at(-1)[0], 'ui/club/UIUnionNone');
    const registry = load('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    assert.equal(registry.resolveModulePrefabAsset('ui/club/UnionMgr').asset, 'Prefab/UnionMgr');
    assert.equal(registry.resolveModulePrefabAsset('ui/club_2/UIUnionManager_2').asset, 'Prefab/UnionMgr');
    assert.equal(registry.resolveModulePrefabAsset('ui/club/UIUnionManager').asset, 'Prefab/UnionMgr');
    assert.equal(registry.resolveModulePrefabAsset('ui/club/UIUnionManager').bundle, 'club');
    const inviteRoute = registry.resolveModulePrefabAsset('ui/club/UIUnionYaoQing');
    assert.equal(inviteRoute.bundle, 'club');
    assert.equal(inviteRoute.asset, 'Prefab/UnionYaoQing');
    const inviteMeta = JSON.parse(read('assets/Club/Prefab/UnionYaoQing.prefab.meta'));
    const invitePrefab = JSON.parse(read('assets/Club/Prefab/UnionYaoQing.prefab'));
    assert.equal(inviteMeta.uuid, '8ede09fc-89ad-496a-888f-0b94754fabc7');
    assert.equal(inviteMeta.userData.syncNodeName, 'UnionYaoQing');
    assert.equal(invitePrefab[0]._name, 'UnionYaoQing');
    assert.equal(invitePrefab[1]._name, 'UnionYaoQing');
});

test('UnionMgr current OperateData and LimitGroup controls use exact prefab paths and current request fields', async () => {
    const { root } = prefabFixture('assets/Club/Prefab/UnionMgr.prefab');
    const operate = root.getChildByPath('Right/OperateData');
    const limit = root.getChildByPath('Right/LimitGroup');
    assert.ok(operate.getChildByPath('Audit/Day_0')?.toggle);
    assert.ok(operate.getChildByPath('Data')?.scroll);
    assert.ok(operate.getChildByPath('SearchGame')?.edit);
    assert.ok(operate.getChildByPath('SearchGame/btn_search')?.button);
    assert.ok(limit.getChildByPath('Group')?.scroll);
    for (const path of ['EditBox_0', 'EditBox_1']) assert.ok(limit.getChildByPath(path)?.edit);
    const prefabSource = read('assets/Club/Prefab/UnionMgr.prefab');
    assert.equal((prefabSource.match(/"_string": "输入玩家数字ID"/g) ?? []).length, 2);
    for (const path of ['Btn_AddGroup', 'Btn_Search']) assert.ok(limit.getChildByPath(path)?.button);

    const source = read('assets/Club/Code/Runtime/UnionMgrController.ts');
    for (const stale of ['btn_day1', 'managementScrollView', "editValue(root, 'searchEditBox')", 'EditBoxForbid1', 'EditBoxForbid2'])
        assert.equal(source.includes(stale), false, `stale UnionMgr path remains: ${stale}`);

    const controller = Object.create(UnionMgr.prototype), requests = [];
    controller.form = { node: root }; controller.context = { clubId: 7, unionId: 9 };
    controller.pages = ['Setting', 'Data', 'Member', 'Message', 'MemberCheck', 'ForbidTable', 'Management', 'ForbidGame'];
    controller.settingSession = 1; controller.page = 1; controller.managementType = 0;
    controller.managementRequest = 0; controller.groupRequest = 0; controller.groupMutation = false;
    controller.modernRows = new WeakSet();
    controller.rowDisposers = []; controller.disposers = []; controller.roomCardFields = new WeakMap(); controller.boundSettingToggles = new WeakSet(); controller.boundForms = new WeakSet();
    controller.client = { request: async (action, packet) => { requests.push([action, packet]); if (action === 'union.CUnionRoomConfigPrizePoolList') return [{ roomName: '跑得快1分', setCount: 12, roomSize: 4, consumeValue: 30, prizePool: 8 }]; if (action === 'union.CUnionRoomConfigPrizePoolCount') return { setCount: 12, roomSize: 4, consumeValue: 30, prizePool: 8, unionAllMemberPointTotal: 66, finalAllMemberPointTotal: 55 }; if (action === 'union.CUnionGroupingList') return [{ groupingId: 3, groupingSize: 1, playerList: [{ pid: 101, name: '玩家甲' }] }]; return {}; } };
    const tips = []; controller.tip = async message => { tips.push(message); };
    controller.bind({ node: root }, 'ui/club/UnionMgr');
    for (let day = 0; day < 7; day += 1) assert.equal(operate.getChildByPath(`Audit/Day_${day}`).listenerCount('toggle'), 1);
    assert.equal(operate.getChildByPath('SearchGame/btn_search').listenerCount('click'), 1);
    assert.equal(limit.getChildByPath('Btn_AddGroup').listenerCount('click'), 1);
    assert.equal(limit.getChildByPath('Btn_Search').listenerCount('click'), 1);
    const dataPanel = root.getChildByPath('Right/Data');
    assert.equal(dataPanel.getChildByPath('Bottom/HideOtherToggle').toggle.interactable, false);
    assert.equal(dataPanel.getChildByPath('Bottom/SearchUsers/EditBox').edit.enabled, false);
    assert.equal(dataPanel.getChildByPath('Bottom/SearchUsers/EditBox').edit.string, '');
    const forbidGame = root.getChildByPath('Right/ForbidGame');
    assert.equal(forbidGame.getChildByPath('btn_last').active, false);
    assert.equal(forbidGame.getChildByPath('btn_next').active, false);
    assert.equal(forbidGame.getChildByPath('btn_last').listenerCount('click'), 0);
    assert.equal(forbidGame.getChildByPath('btn_next').listenerCount('click'), 0);
    assert.equal(forbidGame.getChildByPath('memberScrollView').scroll.bottomBound, true);
    operate.getChildByPath('SearchGame').edit.string = '跑得快';
    controller.selectManagementDay(3);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.ok(requests.some(([action, packet]) => action === 'union.CUnionRoomConfigPrizePoolList' && packet.type === 3 && packet.query === '跑得快'));
    assert.deepEqual(tips, []);
    assert.equal(operate.getChildByPath('Audit/Day_3').toggle.isChecked, true);
    assert.equal(operate.getChildByPath('Audit/Day_0').toggle.isChecked, false);
    const dataTemplate = operate.getChildByPath('Data/View/Demo');
    const dataContent = operate.getChildByPath('Data/View/Content');
    assert.equal(dataTemplate.parent.name, 'View'); assert.equal(dataTemplate.active, false);
    assert.equal(dataContent.children.length, 1); const dataRow = dataContent.children[0];
    assert.notEqual(dataRow, dataTemplate); assert.equal(dataRow.parent, dataContent);
    assert.equal(dataRow.getChildByPath('RoomName').label.string, '跑得快1分');
    assert.equal(dataRow.getChildByPath('GameNum').label.string, '12');
    assert.equal(dataRow.getChildByPath('RoomNum').label.string, '4');
    assert.equal(dataRow.getChildByPath('RoomCount').label.string, '30');
    assert.equal(dataRow.getChildByPath('Cost').label.string, '8');
    assert.equal(dataRow.getChildByPath('Sort/key').label.string, '1');
    assert.equal(operate.getChildByPath('GameNum').label.string, '总局数：12');
    assert.equal(operate.getChildByPath('AllRoomNum').label.string, '总开房数：4');
    assert.equal(operate.getChildByPath('AllRoomCount').label.string, '总消耗钻石：30');
    assert.equal(operate.getChildByPath('AllPrizePool').label.string, '总奖池：8');
    assert.equal(operate.getChildByPath('UserAllCent').label.string, '成员总积分总和：66');
    assert.equal(operate.getChildByPath('FinalAll').label.string, '最终积分总和：55');
    await controller.loadManagement(true);
    assert.equal(dataRow.isValid, false, 'refresh destroys the previous clone');
    assert.equal(dataTemplate.isValid, true, 'refresh never destroys the authored template');
    assert.equal(dataContent.children.length, 1, 'refresh replaces rather than appends rows');

    limit.getChildByPath('EditBox_0').edit.string = '101';
    limit.getChildByPath('EditBox_1').edit.string = '202';
    await controller.loadUnionGroups();
    assert.ok(requests.some(([action, packet]) => action === 'union.CUnionGroupingList' && packet.pidOne === '101' && packet.pidTwo === '202'));
    const groupTemplate = limit.getChildByPath('Group/View/Demo');
    const groupContent = limit.getChildByPath('Group/View/Content');
    assert.equal(groupTemplate.parent.name, 'View'); assert.equal(groupTemplate.active, false); assert.equal(groupContent.children.length, 1);
    const groupRow = groupContent.children[0]; assert.notEqual(groupRow, groupTemplate);
    assert.equal(groupRow.getChildByPath('renshu/lb').label.string, '1.限制人数：1/15');
    const renderedPlayer = groupRow.getChildByPath('Content').children.find(child => child.name === 'User' && child.active);
    assert.ok(renderedPlayer); assert.equal(renderedPlayer.getChildByPath('Name').label.string, '玩家甲');
    assert.equal(renderedPlayer.getChildByPath('UserID').label.string, 'ID:101');
    assert.equal(groupRow.getChildByPath('DelGroup').listenerCount('click'), 1);
    assert.equal(groupRow.getChildByPath('UsersMgr').listenerCount('click'), 1);
    const firstGroupRow = groupRow;
    await controller.loadUnionGroups();
    assert.equal(firstGroupRow.isValid, false); assert.equal(groupTemplate.isValid, true);
    assert.equal(groupContent.children.length, 1);
    controller.releaseBindings();
    for (let day = 0; day < 7; day += 1) assert.equal(operate.getChildByPath(`Audit/Day_${day}`).listenerCount('toggle'), 0);
    assert.equal(operate.getChildByPath('SearchGame/btn_search').listenerCount('click'), 0);
    assert.equal(limit.getChildByPath('Btn_AddGroup').listenerCount('click'), 0);
    assert.equal(limit.getChildByPath('Btn_Search').listenerCount('click'), 0);
    assert.equal(forbidGame.getChildByPath('memberScrollView').scroll.bottomBound, false);
});

test('every authored active UnionMgr interaction matches the reviewed absolute-path ownership snapshot', () => {
    const data = JSON.parse(read('assets/Club/Prefab/UnionMgr.prefab'));
    const ownership = JSON.parse(read('tests/Club/fixtures/union-mgr-interaction-ownership.json'));
    const nodes = new Map(data.flatMap((value, index) => value?.__type__ === 'cc.Node' ? [[index, value]] : []));
    const panels = new Set(['UnionSet', 'Data', 'UnionUser', 'Message', 'UnionAudit', 'LimitGroup', 'OperateData', 'ForbidGame']);
    const kinds = new Set(['cc.Button', 'cc.Toggle', 'cc.EditBox', 'cc.ScrollView']);
    const interactions = [];
    const root = [...nodes].find(([, node]) => node._name === 'UnionMgr');
    const visit = (id, path = '', ancestorsActive = true) => {
        const node = nodes.get(id); if (!node) return;
        const currentPath = path ? `${path}/${node._name}` : node._name;
        const active = panels.has(node._name) ? true : ancestorsActive && node._active !== false;
        for (const ref of node._components ?? []) {
            const component = data[ref.__id__];
            if (active && kinds.has(component?.__type__) && component._enabled !== false && component._interactable !== false)
                interactions.push({ path: currentPath, name: node._name, kind: component.__type__ });
        }
        for (const child of node._children ?? []) visit(child.__id__, currentPath, active);
    };
    visit(root[0]);
    const actual = interactions.map(control => `${control.path}|${control.kind}`).sort();
    const reviewed = Object.keys(ownership).sort();
    assert.deepEqual(actual, reviewed, 'every active interaction must have exactly one explicit absolute-path ownership entry');
    for (const key of reviewed) assert.match(ownership[key], /^(controller-event|controller-field|framework|explicit-disabled|runtime-disabled|dynamic-cloned):/);
    assert.equal(ownership['UnionMgr/Right/Data/Bottom/HideOtherToggle|cc.Toggle'], 'explicit-disabled:data-page');
    assert.equal(ownership['UnionMgr/Right/Data/Bottom/SearchUsers/EditBox|cc.EditBox'], 'explicit-disabled:data-page');
    assert.equal(ownership['UnionMgr/Right/ForbidGame/btn_last|cc.Button'], 'runtime-disabled:infinite-scroll-pagination');
    assert.equal(ownership['UnionMgr/Right/ForbidGame/btn_next|cc.Button'], 'runtime-disabled:infinite-scroll-pagination');
});

test('LimitGroup add is single-mutation and closed sessions ignore late completion', async () => {
    const { root } = prefabFixture('assets/Club/Prefab/UnionMgr.prefab');
    const controller = Object.create(UnionMgr.prototype), calls = [], tips = [];
    Object.assign(controller, { form: { node: root }, context: { clubId: 7, unionId: 9 }, settingSession: 1,
        settingLoad: 0, messageRequest: 0, managementRequest: 0, groupRequest: 0, dissolveConfirmEpoch: 0,
        dissolveConfirming: false, messageLoading: false, groupMutation: false, disposers: [], rowDisposers: [],
        boundForms: new WeakSet(), modernRows: new WeakSet(), client: { request: (...args) => { calls.push(args); return new Promise(resolve => { controller.resolveAdd = resolve; }); } } });
    controller.tip = async value => tips.push(value);
    controller.addUnionGroup(); controller.addUnionGroup();
    assert.equal(calls.length, 1, 'double click sends one mutation');
    controller.releaseBindings();
    controller.resolveAdd({}); await new Promise(resolve => setTimeout(resolve, 0));
    assert.deepEqual(tips, [], 'closed session receives no late success or error UI');
    assert.equal(controller.groupMutation, false, 'close releases only the local UI lock');
});

test('OperateData and LimitGroup latest request wins and closed sessions reject late rendering', async () => {
    const { root, controller, calls } = unionMgrHarness();
    const operate = root.getChildByPath('Right/OperateData'), limit = root.getChildByPath('Right/LimitGroup');
    const pending = [];
    controller.client = { request: (action, packet) => { const work = deferred(); pending.push({ action, packet, work }); calls.push([action, packet]); return work.promise; } };
    operate.getChildByPath('SearchGame').edit.string = '旧搜索'; controller.loadManagement(true);
    const olderList = pending.find(entry => entry.packet.query === '旧搜索' && entry.action.endsWith('List'));
    olderList.work.resolve([{ roomName: '旧结果', setCount: 1 }]); await new Promise(resolve => setTimeout(resolve, 0));
    const olderCount = pending.find(entry => entry.packet.query === '旧搜索' && entry.action.endsWith('Count'));
    assert.ok(olderCount, 'old count request must already be pending before the next search');
    operate.getChildByPath('SearchGame').edit.string = '新搜索'; controller.managementType = 1; controller.loadManagement(true);
    const newerList = pending.find(entry => entry.packet.query === '新搜索' && entry.action.endsWith('List'));
    newerList.work.resolve([{ roomName: '新结果', setCount: 2, roomSize: 3, consumeValue: 4, prizePool: 5 }]); await new Promise(resolve => setTimeout(resolve, 0));
    const newerCount = pending.find(entry => entry.packet.query === '新搜索' && entry.action.endsWith('Count'));
    newerCount.work.resolve({ setCount: 2, roomSize: 3, consumeValue: 4, prizePool: 5 }); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(operate.getChildByPath('Data/View/Content').children[0].getChildByPath('RoomName').label.string, '新结果');
    assert.equal(operate.getChildByPath('GameNum').label.string, '总局数：2');
    olderCount.work.resolve({ setCount: 999, roomSize: 999, consumeValue: 999, prizePool: 999 }); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(operate.getChildByPath('Data/View/Content').children[0].getChildByPath('RoomName').label.string, '新结果');
    assert.equal(operate.getChildByPath('GameNum').label.string, '总局数：2', 'old count cannot overwrite the new summary');
    operate.getChildByPath('SearchGame').edit.string = '关闭前'; controller.loadManagement(true);
    const closingList = pending.find(entry => entry.packet.query === '关闭前' && entry.action.endsWith('List'));
    closingList.work.resolve([{ roomName: '关闭前结果' }]); await new Promise(resolve => setTimeout(resolve, 0));
    const closingCount = pending.find(entry => entry.packet.query === '关闭前' && entry.action.endsWith('Count'));
    controller.releaseBindings(); closingCount.work.resolve({ setCount: 777 }); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(operate.getChildByPath('GameNum').label.string, '总局数：2', 'count resolving after close cannot write summary');

    limit.getChildByPath('EditBox_0').edit.string = '101'; controller.loadUnionGroups();
    limit.getChildByPath('EditBox_0').edit.string = '202'; controller.loadUnionGroups();
    const newerGroup = pending.find(entry => entry.action === 'union.CUnionGroupingList' && entry.packet.pidOne === '202');
    newerGroup.work.resolve([{ groupingId: 2, groupingSize: 0, playerList: [] }]); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(limit.getChildByPath('Group/View/Content').children[0].name, 'forbid_2');
    pending.find(entry => entry.action === 'union.CUnionGroupingList' && entry.packet.pidOne === '101').work.resolve([{ groupingId: 1 }]); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(limit.getChildByPath('Group/View/Content').children[0].name, 'forbid_2');
    controller.form = { node: root }; controller.settingSession += 1;
    const late = deferred(); controller.client = { request: () => late.promise }; controller.form = { node: root }; controller.loadUnionGroups(); controller.releaseBindings(); late.resolve([{ groupingId: 99 }]); await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(limit.getChildByPath('Group/View/Content').children[0].name, 'forbid_2');
});
test('ClubMain invite action opens current ClubDynamic with the active club context', () => {
    const controller = Object.create(Main.prototype), shown = [];
    controller.playerId = 7001;
    controller.currentClubContext = () => ({ clubId: 17, unionId: 19, name: '测试圈' });
    controller.forms = { show: (...args) => { shown.push(args); return Promise.resolve(null); } };
    controller.openClubDynamic();
    assert.equal(shown.length, 1);
    assert.equal(shown[0][0], 'ui/club/ClubDynamic');
    assert.equal(shown[0][1].clubId, 17);
    assert.equal(shown[0][1].unionId, 19);
    assert.equal(shown[0][1].name, '测试圈');
    assert.equal(shown[0][1].selfPid, 7001);
});
test('authoritative union background is independent of the table and not saved as a global club preference', () => {
    localValues.clear();
    const controller = Object.create(Main.prototype), applied = [];
    controller.club = { unionId: 9 };
    controller.restoreBackground = value => applied.push(['background', value]);
    controller.applyTable = value => applied.push(['table', value]);
    assert.equal(controller.applyAuthoritativeUnionSkin({ unionId: 9, skinTable: 2, skinBackColor: 3 }), true);
    assert.equal(controller.selectedTable, 2);
    assert.equal(controller.selectedBackground, 3);
    assert.equal(localValues.get('ClubNewTb'), '2');
    assert.equal(localValues.has('ClubNewBg'), false);
    assert.deepEqual(applied, [['background', 3], ['table', 2]]);
    assert.equal(controller.applyAuthoritativeUnionSkin({ unionId: 9, skinTable: -1, skinBackColor: 1 }), true);
    assert.equal(controller.applyAuthoritativeUnionSkin({ unionId: 0, skinTable: 1, skinBackColor: 1 }), false);
    assert.deepEqual(applied, [['background', 3], ['table', 2], ['background', 1]]);
});
test('a member background is scoped to their account and club, and does not replace the union table', async () => {
    localValues.clear();
    const controller = Object.create(Main.prototype), backgrounds = [];
    controller.backgroundAccountId = '9007199254740993';
    controller.playerId = 11;
    controller.club = { id: 7, unionId: 9, unionPostType: 2 };
    controller.applyBackground = async () => true;
    controller.restoreBackground = index => backgrounds.push(index);
    controller.applyTable = () => {};
    await controller.selectBackground(7, 9, 1, 'personal');
    assert.equal(localValues.get('aoo.club.background.v2.account.9007199254740993.7'), '1');
    const union = { skinTable: 2, skinBackColor: 3, unionId: 9, unionPostType: 2 };
    controller.applyAuthoritativeUnionSkin(union);
    assert.equal(backgrounds.at(-1), 1);
    assert.equal(controller.selectedTable, 2);
    controller.club.id = 8;
    controller.applyAuthoritativeUnionSkin(union);
    assert.equal(backgrounds.at(-1), 3);
    controller.club.id = 7;
    controller.backgroundAccountId = '9007199254740994';
    controller.applyAuthoritativeUnionSkin(union);
    assert.equal(backgrounds.at(-1), 3);
    controller.backgroundAccountId = '9007199254740993';
    controller.applyAuthoritativeUnionSkin({ ...union, unionPostType: 3 });
    assert.equal(backgrounds.at(-1), 3);
});
test('current UnionMgr add-member button opens the restored union invite route once and releases its listener', () => {
    const { root } = prefabFixture('assets/Club/Prefab/UnionMgr.prefab');
    const audit = root.getChildByPath('Right/UnionAudit');
    const button = audit.getChildByPath('Btn_AddUsers');
    const controller = Object.create(UnionMgr.prototype), shown = [];
    controller.disposers = [];
    controller.modernRows = new WeakSet();
    controller.forms = { show: (...args) => { shown.push(args); return Promise.resolve(null); } };
    controller.context = { clubId: 17, unionId: 23 };
    controller.click(audit, 'Btn_AddUsers', () => { void controller.forms.show('ui/club/UIUnionYaoQing', controller.packetBase()); });
    button.emit(Button.EventType.CLICK);
    assert.equal(shown.length, 1);
    assert.equal(shown[0][0], 'ui/club/UIUnionYaoQing');
    assert.equal(shown[0][1].clubId, 17);
    assert.equal(shown[0][1].unionId, 23);
    for (const dispose of controller.disposers.splice(0)) dispose();
    assert.equal(button.listenerCount(Button.EventType.CLICK), 0);
});
test('restored UnionYaoQing close button closes only its current route and disposes cleanly', () => {
    const { root, byName } = prefabFixture('assets/Club/Prefab/UnionYaoQing.prefab');
    const controller = Object.create(UnionInvite.prototype), closed = [];
    controller.disposers = [];
    controller.forms = { close: path => closed.push(path) };
    controller.bind({ node: root });
    const close = byName('btn_close');
    close.emit(Button.EventType.CLICK);
    assert.deepEqual(closed, ['ui/club/UIUnionYaoQing']);
    controller.dispose();
    assert.equal(close.listenerCount(Button.EventType.CLICK), 0);
    close.emit(Button.EventType.CLICK);
    assert.equal(closed.length, 1);
});
test('current ClubFindRoom queries authority by id or remark, closes only on a joinable result, and ignores late work', async () => {
    const { root } = prefabFixture('assets/Club/Prefab/ClubFindRoom.prefab');
    const controller = Object.create(Main.prototype), actions = [], emitted = [], packets = [];
    Object.assign(controller, {
        clubFindRoomBindings: new WeakSet(), clubFindRoomRevision: 0, clubFindRoomRequest: null, disposers: [],
        playerId: 61, blockInput: () => undefined, clubId: () => 17,
        currentClubContext: () => ({ unionId: 23 }),
        client: { request: async (route, packet) => { packets.push([route, packet]); return { roomId: 9911, roomKey: 7788, roomName: '备注桌', state: 'OPEN', playerNum: 4, posList: [] }; } },
        forms: {
            closeAfterPointer: path => actions.push(['close', path]),
            show: (...args) => { actions.push(['show', ...args]); return Promise.resolve(null); },
        },
        mainNode: { emit: (...args) => emitted.push(args) },
    });
    controller.bindClubFindRoom({ node: root });
    const input = root.getChildByPath('Room/EditBox').getComponent(EditBox);
    input.string = '备注桌';
    root.getChildByPath('Btn_Find').emit(Button.EventType.CLICK);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(packets[0][0], 'club.CClubFindRoom');
    assert.equal(packets[0][1].query, '备注桌');
    assert.equal(packets[0][1].unionId, 23);
    assert.equal(actions.at(-1)[0], 'close');
    assert.equal(actions.at(-1)[1], 'ui/club/ClubFindRoom');
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0][0], 'legacy-club-join-room');
    assert.equal(emitted[0][1].roomId, 9911);
    root.getChildByPath('Popup/Btn_Close').emit(Button.EventType.CLICK);
    assert.equal(actions.at(-1)[1], 'ui/club/ClubFindRoom');
    input.string = '';
    root.getChildByPath('Btn_Find').emit(Button.EventType.CLICK);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(actions.at(-1)[0], 'show');
    assert.match(actions.at(-1)[4], /ID或备注/);

    controller.client.request = async () => { throw new Error('网络失败'); };
    const closes = actions.filter(action => action[0] === 'close').length;
    await controller.findAuthoritativeClubRoom('7788');
    assert.equal(actions.filter(action => action[0] === 'close').length, closes);
    assert.match(actions.at(-1)[4], /网络失败/);

    let resolveLate;
    controller.client.request = () => new Promise(resolve => { resolveLate = resolve; });
    const late = controller.findAuthoritativeClubRoom('9911');
    controller.clubFindRoomRevision += 1; controller.clubFindRoomRequest = null;
    resolveLate({ roomId: 9911, state: 'OPEN' }); await late;
    assert.equal(emitted.length, 1);
});
test('current UnionNone prefab close/create/join buttons bind once and dispose without pointer leaks', () => {
    const { root, byName } = prefabFixture('assets/Club/Prefab/UnionNone.prefab');
    const controller = Object.create(Main.prototype);
    const calls = [];
    controller.disposers = [];
    controller.unionNoneBindings = new WeakSet();
    controller.club = { id: 17, minister: 2 };
    controller.clubId = () => 17;
    controller.forms = {
        closeAfterPointer: path => calls.push(['close', path]),
        show: (...args) => { calls.push(['show', ...args]); return Promise.resolve({}); },
    };
    const form = { node: root };
    controller.bindUnionNone(form);
    controller.bindUnionNone(form);
    const close = byName('Btn_Close');
    const create = byName('Btn_Create');
    const join = byName('Btn_Join');
    assert.equal(close.listenerCount(Node.EventType.TOUCH_END), 1);
    assert.equal(close.listenerCount(Node.EventType.MOUSE_UP), 1);
    assert.equal(close.listenerCount(Button.EventType.CLICK), 1);
    assert.equal(create.listenerCount(Button.EventType.CLICK), 1);
    assert.equal(join.listenerCount(Button.EventType.CLICK), 1);

    close.emit(Button.EventType.CLICK);
    assert.deepEqual(calls.splice(0), [['close', 'ui/club/UIUnionNone']]);
    create.emit(Button.EventType.CLICK);
    assert.deepEqual(calls.map(call => call.slice(0, 2)), [
        ['close', 'ui/club/UIUnionNone'], ['show', 'ui/club/UIUnionCreate'],
    ]);
    calls.length = 0;
    join.emit(Button.EventType.CLICK);
    assert.deepEqual(calls, [
        ['close', 'ui/club/UIUnionNone'], ['show', 'ui/club/UIJoinUnion', 17],
    ]);

    for (const dispose of controller.disposers.splice(0)) dispose();
    for (const node of [close, create, join]) {
        assert.equal(node.listenerCount(Node.EventType.TOUCH_END), 0);
        assert.equal(node.listenerCount(Node.EventType.MOUSE_UP), 0);
        assert.equal(node.listenerCount(Button.EventType.CLICK), 0);
    }
});
test('More toggles saved MoreMenu after moving it to a different parent', () => {
    const { node, controller: c } = fixture(), form = { node }; const menu = c.findMainNode(form, 'MoreMenu');
    node.add(new Node('moved')).add(menu); let refreshes = 0; c.refreshMoreMenuLayout = () => refreshes++;
    c.togglePanel(form, 'MoreMenu'); assert.equal(menu.active, true); assert.equal(refreshes, 1);
    c.togglePanel(form, 'MoreMenu'); assert.equal(menu.active, false);
});
test('More menu dismisses only outside, preserves its three actions, and releases the root capture listener', () => {
    const { node: root, controller: c } = fixture();
    const form = { node: root };
    c.disposers = [];
    c.moreMenuOutsideNode = null;
    c.moreMenuOutsideDispose = null;
    c.refreshMoreMenuLayout = () => {};
    const menu = c.findMainNode(form, 'MoreMenu');
    const more = c.findMainNode(form, 'Btn_More');
    const message = c.findMainNode(form, 'Btn_Msg');
    const findRoom = c.findMainNode(form, 'Btn_FindRoom');
    const safe = c.findMainNode(form, 'Btn_Safe');
    const banTable = c.findMainNode(form, 'Btn_BanTable');
    const otherTop = c.findMainNode(form, 'Btn_Invite');
    const deskBlank = c.findMainNode(form, 'RoomList');
    const bottom = c.findMainNode(form, 'Btn_Join');
    const actions = [];
    c.onClick(more, () => c.togglePanel(form, 'MoreMenu'));
    for (const [control, name] of [[message, 'message'], [findRoom, 'find-room'], [safe, 'safe'], [banTable, 'ban-table']]) {
        c.onClick(control, () => c.runMoreMenuAction(form, () => actions.push(name)));
    }
    c.bindMoreMenuOutsideDismiss(form);
    c.bindMoreMenuOutsideDismiss(form);
    assert.equal(root.listenerCount(Node.EventType.TOUCH_END), 1, 'repeat binding must keep one capture listener');

    root.emit(Node.EventType.TOUCH_END, { target: more }); more.emit('click');
    assert.equal(menu.active, true);
    root.emit(Node.EventType.TOUCH_END, { target: more }); more.emit('click');
    assert.equal(menu.active, false, 'Btn_More must still toggle closed');

    for (const [control, name] of [[message, 'message'], [findRoom, 'find-room'], [safe, 'safe'], [banTable, 'ban-table']]) {
        root.emit(Node.EventType.TOUCH_END, { target: more }); more.emit('click');
        root.emit(Node.EventType.TOUCH_END, { target: control });
        assert.equal(menu.active, true, `${name} must not be swallowed by outside dismissal`);
        control.emit('click');
        assert.equal(actions.at(-1), name);
        assert.equal(menu.active, false);
    }
    for (const outside of [otherTop, deskBlank, bottom]) {
        root.emit(Node.EventType.TOUCH_END, { target: more }); more.emit('click');
        root.emit(Node.EventType.TOUCH_END, { target: outside });
        assert.equal(menu.active, false, `${outside.name} must dismiss MoreMenu`);
    }

    c.releaseMoreMenuOutsideDismiss();
    assert.equal(root.listenerCount(Node.EventType.TOUCH_END), 0);
    for (const dispose of c.disposers.splice(0)) dispose();
});
test('missing required button stops initialization before listeners bind', () => {
    const { node, controller: c } = fixture(); c.blockInput = () => {};
    const invite = c.findMainNode({ node }, 'Btn_Invite'); invite.button = false;
    assert.throws(() => c.bind({ node }, 'ui/club/ClubMain'), /required controls missing.*Btn_Invite/);
});

test('Btn_Modify opens the authoritative name editor with the current template and refreshes only after save', async () => {
    const c = Object.create(Main.prototype), calls = [], savedSelections = [];
    const selected = { roomKey: 17, configId: 17, roomName: '旧房间名', gameId: 2001, gameCode: 'chengdu2001' };
    const template = {
        ...selected,
        gameIndex: 17,
        family: 'poker:pao-de-kuai',
        playVersion: 'chengdu2001-v1.0.0',
        roomSportsThreshold: 100,
        autoDismiss: 50,
        bRoomConfigure: { gameIndex: 17, roomName: '旧房间名', roomSportsThreshold: 100, autoDismiss: 50 },
    };
    const renamed = { ...template, roomName: '新房间名' };
    c.club = { id: 7, unionId: 0, minister: 2 };
    c.canManageRooms = () => true;
    c.clubId = () => 7;
    c.readQuickJoinSelection = () => selected;
    c.findSelectedTemplate = () => template;
    c.firstPositiveInteger = values => values.map(Number).find(value => Number.isSafeInteger(value) && value > 0) ?? null;
    c.roomGameCode = room => room.gameCode;
    c.roomDisplayName = room => room.roomName;
    c.restoreAuthoritativeTemplates = async (...args) => { calls.push(['restore', ...args]); c.findSelectedTemplate = () => renamed; return true; };
    c.saveQuickJoinSelection = room => savedSelections.push(room);
    c.refreshQuickJoinLabel = () => calls.push(['refresh-label']);
    c.forms = { show: async (...args) => { calls.push(['show', ...args]); return {}; } };

    await c.openQuickJoinRoomNameEditor();
    const editor = calls.find(call => call[0] === 'show' && call[1] === 'ui/club/UnionRoomFee');
    assert.ok(editor, `current editor form must open: ${JSON.stringify(calls)}`);
    assert.equal(editor[2].roomKey, 17);
    assert.equal(editor[2].cfgData.bRoomConfigure.roomName, '旧房间名');
    assert.equal(editor[2].cfgData.bRoomConfigure.roomSportsThreshold, 100);
    assert.equal(editor[2].cfgData.bRoomConfigure.autoDismiss, 50);
    assert.equal(editor[4].gameCode, 'chengdu2001');
    assert.equal(editor[4].family, 'poker:pao-de-kuai');
    assert.equal(editor[4].playVersion, 'chengdu2001-v1.0.0');
    assert.equal(editor[4].roomName, '旧房间名');
    assert.equal(calls.some(call => call[0] === 'restore'), false, 'opening must not save');

    await editor[2].onTemplateSaved({ configId: 17, roomName: '新房间名' });
    assert.equal(calls.filter(call => call[0] === 'restore').length, 1);
    assert.deepEqual(savedSelections, [renamed]);
    assert.equal(calls.filter(call => call[0] === 'refresh-label').length, 1);
});

test('Btn_Modify fails safely when selection or authoritative identity is missing', async () => {
    const c = Object.create(Main.prototype), calls = [];
    c.club = { id: 7, unionId: 0, minister: 2 };
    c.canManageRooms = () => true;
    c.clubId = () => 7;
    c.refreshQuickJoinLabel = () => calls.push(['refresh']);
    c.clearQuickJoinSelection = () => calls.push(['clear']);
    c.forms = { show: async (...args) => { calls.push(args); return {}; } };

    c.readQuickJoinSelection = () => null;
    await c.openQuickJoinRoomNameEditor();
    assert.equal(calls.at(-1)[3], '请先选择快速加入的房间配置');

    const selected = { roomKey: 17, roomName: '旧房间名' };
    c.readQuickJoinSelection = () => selected;
    c.findSelectedTemplate = () => null;
    await c.openQuickJoinRoomNameEditor();
    assert.deepEqual(calls.slice(-3).map(call => call[0]), ['clear', 'refresh', 'UIMessage_Drift']);

    c.findSelectedTemplate = () => ({ roomKey: 0, roomName: '坏数据' });
    c.firstPositiveInteger = () => null;
    await c.openQuickJoinRoomNameEditor();
    assert.equal(calls.at(-1)[3], '房间配置身份缺失，无法修改');
    assert.equal(calls.filter(call => call[0] === 'ui/club/UnionRoomFee').length, 0);
});

test('Btn_Modify rejects every non-canonical identity, invalid club and unauthorized caller', async () => {
    const canonical = {
        roomKey: 17, configId: 17, roomName: '房间名', gameId: 2001,
        gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0',
    };
    const rejected = [
        { ...canonical, game_code: 'quanguo2998' },
        { ...canonical, gameCode: 'unknown-code' },
        { ...canonical, gameId: 5 },
        { ...canonical, gameCode: undefined, gameName: 'chengdu2001' },
    ];
    for (const template of rejected) {
        const calls = [], c = Object.create(Main.prototype);
        c.club = { id: 7, unionId: 0, minister: 2 };
        c.canManageRooms = () => true;
        c.clubId = () => 7;
        c.readQuickJoinSelection = () => canonical;
        c.findSelectedTemplate = () => template;
        c.firstPositiveInteger = () => 17;
        c.forms = { show: async (...args) => { calls.push(args); return {}; } };
        await c.openQuickJoinRoomNameEditor();
        assert.equal(calls.at(-1)[3], '房间身份合同缺失或不匹配，无法修改');
        assert.equal(calls.some(call => call[0] === 'ui/club/UnionRoomFee'), false);
    }

    for (const scenario of ['club', 'permission']) {
        const calls = [], c = Object.create(Main.prototype);
        c.club = { id: scenario === 'club' ? 0 : 7, unionId: 0, minister: 2 };
        c.canManageRooms = () => scenario !== 'permission';
        c.clubId = () => scenario === 'club' ? 0 : 7;
        c.readQuickJoinSelection = () => canonical;
        c.findSelectedTemplate = () => canonical;
        c.forms = { show: async (...args) => { calls.push(args); return {}; } };
        await c.openQuickJoinRoomNameEditor();
        assert.equal(calls.at(-1)[3], scenario === 'club'
            ? '俱乐部身份缺失，无法修改房间配置'
            : '当前账号没有修改房间配置的权限');
        assert.equal(calls.some(call => call[0] === 'ui/club/UnionRoomFee'), false);
    }
});

test('Btn_Modify reports editor loading failure without pretending to save', async () => {
    const c = Object.create(Main.prototype), calls = [];
    const template = {
        roomKey: 17, configId: 17, roomName: '房间名', gameId: 2001,
        gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0',
    };
    c.club = { id: 7, unionId: 0, minister: 2 };
    c.canManageRooms = () => true;
    c.clubId = () => 7;
    c.readQuickJoinSelection = () => template;
    c.findSelectedTemplate = () => template;
    c.firstPositiveInteger = () => 17;
    c.roomDisplayName = room => room.roomName;
    c.forms = { show: async (...args) => {
        calls.push(args);
        if (args[0] === 'ui/club/UnionRoomFee') throw new Error('资源加载失败');
        return {};
    } };
    await c.openQuickJoinRoomNameEditor();
    assert.equal(calls.filter(call => call[0] === 'ui/club/UnionRoomFee').length, 1);
    assert.equal(calls.at(-1)[0], 'UIMessage_Drift');
    assert.equal(calls.at(-1)[3], '房间名称编辑界面打开失败');
    assert.equal(calls.some(call => typeof call[1]?.onTemplateSaved === 'function'
        && calls.indexOf(call) > 0), false);
});

test('current room-fee close and confirm controls bind once and release on dispose', () => {
    const { root } = prefabFixture('assets/Club/Prefab/UnionRoomFee.prefab');
    const union = root.getChildByName('Union');
    const close = union.getChildByName('Popup').getChildByName('Btn_Close');
    const confirm = union.getChildByName('Btn_Confirm');
    const closed = [];
    const c = Object.create(RoomFee.prototype);
    c.path = 'ui/club/UnionRoomFee';
    c.forms = { close: path => closed.push(path) };
    c.disposers = [];
    c.rowDisposers = [];
    c.numKey = null;
    c.numKeyGeneration = 0;
    let saves = 0;
    c.save = async () => { saves += 1; };

    c.bind(union, 'union');
    assert.equal(close.listenerCount(Button.EventType.CLICK), 1);
    assert.equal(confirm.listenerCount(Button.EventType.CLICK), 1);
    close.emit(Button.EventType.CLICK);
    assert.deepEqual(closed.splice(0), ['ui/club/UnionRoomFee', 'UICreateRoom']);
    confirm.emit(Button.EventType.CLICK);
    assert.equal(saves, 1);

    c.dispose();
    assert.equal(close.listenerCount(Button.EventType.CLICK), 0);
    assert.equal(confirm.listenerCount(Button.EventType.CLICK), 0);
});
