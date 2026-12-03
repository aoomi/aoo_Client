import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const root = new URL('../../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');
function compile(path, dependencies = {}) {
    const output = ts.transpileModule(read(path), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
    } }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`, { filename: path })(
        specifier => {
            if (specifier in dependencies) return dependencies[specifier];
            throw new Error(`unexpected runtime import ${specifier}`);
        }, module, module.exports);
    return module.exports;
}

class FakeButton { static EventType = { CLICK: 'click' }; constructor() { this.interactable = true; } }
class FakeNode {
    static EventType = { TOUCH_END: 'touch-end', MOUSE_UP: 'mouse-up' };
    constructor(name) { this.name = name; this.isValid = true; this.active = true; this.children = []; this.events = new Map(); this.button = null; }
    add(child) { this.children.push(child); return child; }
    getChildByPath(path) {
        let node = this;
        for (const part of path.split('/')) node = node.children.find(child => child.name === part) ?? null;
        return node;
    }
    getComponent(Type) { return Type === FakeButton ? this.button : null; }
    on(event, listener, context) { const list = this.events.get(event) ?? []; list.push({ listener, context }); this.events.set(event, list); }
    off(event, listener, context) { this.events.set(event, (this.events.get(event) ?? []).filter(item => item.listener !== listener || item.context !== context)); }
    emit(event) { for (const item of [...(this.events.get(event) ?? [])]) item.listener.call(item.context); }
    listenerCount(event) { return (this.events.get(event) ?? []).length; }
    destroy() { this.isValid = false; }
}
function settingsTree() {
    const root = new FakeNode('CommonRoom');
    let node = root;
    for (const name of ['CardCounter', 'MoreMenu', 'MoreItems', 'Btn_Settings']) node = node.add(new FakeNode(name));
    node.button = new FakeButton();
    return { root, buttonNode: node };
}
function addPath(rootNode, path, withButton = true) {
    let node = rootNode;
    for (const name of path.split('/')) {
        let child = node.children.find(item => item.name === name);
        if (!child) child = node.add(new FakeNode(name));
        node = child;
    }
    if (withButton) node.button = new FakeButton();
    return node;
}
function prefabPaths(prefab) {
    const paths = new Set();
    for (let index = 0; index < prefab.length; index += 1) {
        let node = prefab[index];
        if (node?.__type__ !== 'cc.Node') continue;
        const names = [];
        while (node?.__type__ === 'cc.Node') {
            names.unshift(node._name);
            node = Number.isInteger(node._parent?.__id__) ? prefab[node._parent.__id__] : null;
        }
        paths.add(names.join('/'));
    }
    return paths;
}
function prefabNodeComponents(prefab) {
    const components = new Map();
    for (let index = 0; index < prefab.length; index += 1) {
        const node = prefab[index];
        if (node?.__type__ !== 'cc.Node') continue;
        const names = [];
        let current = node;
        while (current?.__type__ === 'cc.Node') {
            names.unshift(current._name);
            current = Number.isInteger(current._parent?.__id__) ? prefab[current._parent.__id__] : null;
        }
        components.set(names.join('/'), new Set((node._components ?? [])
            .map(reference => prefab[reference.__id__]?.__type__)
            .filter(Boolean)));
    }
    return components;
}

test('authored CommonRoom prefab is the single in-game settings button owner', () => {
    const prefab = JSON.parse(read('assets/Games/Common/Prefab/CommonRoom.prefab'));
    assert.ok(prefabPaths(prefab).has('CommonRoom/CardCounter/MoreMenu/MoreItems/Btn_Settings'));
    const entries = read('assets/Games/Common/Code/Runtime/GameRuntimeEntries.ts');
    assert.match(entries, /this\.settingsBinder\.install\(\)/);
    assert.match(entries, /settings: createCommonRoomSettingsAction\(formHost, prepared\.settingsCategory\)/);
});

test('actual CommonRoom settings binder dispatches one guarded click for every family category', async () => {
    const route = compile('assets/Games/Common/Code/Room/CommonRoomSettingsRoute.ts');
    const { CommonRoomSettingsButtonBinder } = compile(
        'assets/Games/Common/Code/Room/CommonRoomSettingsButtonBinder.ts',
        { cc: { Button: FakeButton, Node: FakeNode } });
    for (const [playFamily, expected] of [['mahjong:tui-dao-hu', 'mahjong'],
        ['poker:pao-de-kuai', 'poker'], ['long-card:aycp', 'longcard'], ['unknown', 'general']]) {
        const category = route.commonRoomSettingsCategory({ playFamily });
        assert.equal(category, expected);
        const calls = [];
        const action = route.createCommonRoomSettingsAction({
            async show(...args) { calls.push(args); return null; }, close() {},
        }, category);
        const { root: commonRoom, buttonNode } = settingsTree();
        let closed = 0;
        const binder = new CommonRoomSettingsButtonBinder({
            root: commonRoom, action, closeWindows: () => { closed += 1; },
            report(error) { throw error; },
        });
        binder.install();
        binder.install();
        buttonNode.emit(FakeButton.EventType.CLICK);
        buttonNode.emit(FakeButton.EventType.CLICK);
        await Promise.resolve();
        await Promise.resolve();
        assert.deepEqual(calls, [['UISettingsPanel', expected]]);
        assert.equal(closed, 1);
        binder.destroy();
        buttonNode.emit(FakeButton.EventType.CLICK);
        await Promise.resolve();
        assert.equal(calls.length, 1, 'destroyed binder must dispatch zero additional actions');
    }
});

test('production CommonRoomRuntimeLifecycle owns exactly one settings listener set', async () => {
    class StubCapability { install() {} destroy() {} closeWindows() {} setWaitingActions() {} }
    class StubSocial { listen() {} destroy() {} }
    class StubHistory { record() {} close() {} destroy() {} }
    class StubController { constructor() {} destroy() {} }
    const binder = compile('assets/Games/Common/Code/Room/CommonRoomSettingsButtonBinder.ts',
        { cc: { Button: FakeButton, Node: FakeNode } });
    const dependencies = new Proxy({
        cc: { assetManager: {}, Button: FakeButton, Camera: class {}, instantiate() {}, Label: class {},
            Node: FakeNode, Prefab: class {}, UITransform: class {}, Widget: class {} },
        '../Room/CommonRoomCapabilityController': { CommonRoomCapabilityController: StubCapability },
        '../Room/CommonRoomSocialController': { CommonRoomSocialController: StubSocial },
        '../Room/CommonRoomChatController': { CommonRoomChatController: StubController },
        '../Room/CommonRoomVoiceController': { CommonRoomVoiceController: StubController },
        '../Room/RoomSettlementHistory': { RoomSettlementHistory: StubHistory,
            CommonRoomSettlementWindowRenderer: StubController },
        '../Room/CommonRoomMagicPanelController': { CommonRoomMagicPanelController: StubController },
        '../Room/CommonRoomDissolveController': { CommonRoomDissolveController: StubController },
        '../Room/CommonRoomSettingsButtonBinder': binder,
        './GameRuntimeEntry': {
            normalizeCommonRoomSocialEvents: values => values,
            parseCommonRoomPublicView() { throw new Error('COMMON_ROOM_PUBLIC_VIEW_MISSING'); },
        },
    }, { get(target, key) { return key in target ? target[key] : {}; } });
    const output = ts.transpileModule(read('assets/Games/Common/Code/Runtime/GameRuntimeEntries.ts'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`,
        { filename: 'GameRuntimeEntries.ts' })(specifier => dependencies[specifier], module, module.exports);
    const rootNode = new FakeNode('CommonRoom');
    const settings = addPath(rootNode, 'CardCounter/MoreMenu/MoreItems/Btn_Settings');
    for (const path of ['Btn/Btn_Back', 'CardCounter/MoreMenu/MoreItems/Btn_RoomRule',
        'CardCounter/MoreMenu/MoreItems/Btn_DissolveRoom', 'WaitingActions/Btn_Ready',
        'WaitingActions/Btn_Start']) addPath(rootNode, path);
    let calls = 0;
    const lifecycle = new module.exports.CommonRoomRuntimeLifecycle('test', rootNode, {
        chatWindow: {}, voiceCapture: {}, voiceWindow: {},
        socialRenderer: { render() {}, clear() {} },
        settlementHistoryRenderer: {}, exit: { async request() {} },
        menuActions: { async settings() { calls += 1; } }, report(error) { throw error; },
    }, { dispatch() {}, subscribe() { return () => {}; }, snapshot() { return {}; } },
    () => {}, false, false, true, { async show() { return null; }, close() {} });
    await lifecycle.install();
    await lifecycle.install();
    for (const event of [FakeButton.EventType.CLICK, FakeNode.EventType.TOUCH_END, FakeNode.EventType.MOUSE_UP]) {
        assert.equal(settings.listenerCount(event), 1, `${event} must have one production listener`);
    }
    settings.emit(FakeButton.EventType.CLICK);
    settings.emit(FakeNode.EventType.TOUCH_END);
    settings.emit(FakeNode.EventType.MOUSE_UP);
    await Promise.resolve(); await Promise.resolve();
    assert.equal(calls, 1, 'click/pointer fan-out must dispatch one settings action');
    lifecycle.destroy();
    for (const event of [FakeButton.EventType.CLICK, FakeNode.EventType.TOUCH_END, FakeNode.EventType.MOUSE_UP]) {
        assert.equal(settings.listenerCount(event), 0, `${event} must be removed on destroy`);
    }
    settings.emit(FakeButton.EventType.CLICK);
    await Promise.resolve();
    assert.equal(calls, 1);
});

test('subgames have no unified SettingsPanel dependency or injection', () => {
    const directories = ['afmj','ahhbmj','ahhnmj','ahmj','ak159mj','aqmj','asmj','aymj','bamj','bdjhmj','scjymj','aycp','aydss']
        .map(game => `assets/Common/Code/Runtime/CompatibilityApp/${game}`)
        .concat(['assets/Games/Mahjong/Packs/Pack01/Code/Runtime/hzmj', 'assets/Games/Poker/PDK']);
    for (const directory of directories) {
        const files = fs.readdirSync(new URL(directory, root), { recursive: true })
            .filter(file => String(file).endsWith('.ts'));
        const source = files.map(file => read(`${directory}/${file}`)).join('\n');
        assert.doesNotMatch(source, /UISettingsPanel|SettingsPanelController|openSharedSettings/,
            `${directory} must not own unified settings`);
    }
});

test('legacy private UISetting02 mappings are restored', () => {
    const nativeMap = JSON.parse(read('assets/Common/Config/NativeMaps/prefab-path-map.json'));
    for (const key of ['NjpdkUiNjpdkUISetting02.prefab','ui/scjymj_UISetting02.prefab',
        'afmj:resources/ui/afmj_UISetting02.prefab','ahhbmj:resources/ui/ahhbmj_UISetting02.prefab',
        'ahhnmj:resources/ui/ahhnmj_UISetting02.prefab','ahmj:resources/ui/ahmj_UISetting02.prefab',
        'ak159mj:resources/ui/ak159mj_UISetting02.prefab','aqmj:resources/ui/aqmj_UISetting02.prefab',
        'asmj:resources/common/prefab/asmj_UISetting02.prefab','aycp:resources/ui/aycp_UISetting02.prefab',
        'aydss:resources/ui/aydss_UISetting02.prefab','aymj:resources/ui/aymj_UISetting02.prefab',
        'aypdk:resources/ui/aypdk_UISetting02.prefab','bamj:resources/ui/bamj_UISetting02.prefab',
        'bdjhmj:resources/common/prefab/bdjhmj_UISetting02.prefab','bdmj:resources/ui/bdmj_UISetting02.prefab']) {
        assert.equal(typeof nativeMap[key], 'string', `${key} compatibility map must be restored`);
    }
});

test('Lobby keeps general settings while CommonRoom supplies game categories', () => {
    const lobby = read('assets/Lobby/Code/LobbyScreenController.ts');
    assert.match(lobby, /register\('UISettingsPanel'/);
    assert.match(lobby, /show\('UISettingsPanel', 'general'\)/);
    assert.match(lobby, /onShow: \(_form, category\) => this\.lobbySettings\?\.onShow\(this\.settingsCategory\(category\)\)/);
});

test('unified settings route uses the exact case-sensitive Creator bundle name', () => {
    const meta = JSON.parse(read('assets/Modules/SettingsPanel.meta'));
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    assert.equal(meta.userData.bundleName, 'settings-panel-ui');
    assert.match(registry, /UISettingsPanel: \{ bundle: 'settings-panel-ui', asset: 'Prefab\/SettingsPanel' \}/);
    assert.doesNotMatch(registry, /SettingsPanel-ui/);
});

test('authored SettingsPanel prefab satisfies every required controller binding', () => {
    const prefab = JSON.parse(read('assets/Modules/SettingsPanel/Prefab/SettingsPanel.prefab'));
    const components = prefabNodeComponents(prefab);
    const requireComponent = (relativePath, type) => {
        const path = `SettingsPanel/${relativePath}`;
        assert.ok(components.has(path), `${path} must exist`);
        assert.ok(components.get(path).has(type), `${path} must own ${type}`);
    };
    requireComponent('Popup/Btn_Close', 'cc.Button');
    for (const tab of ['General', 'Mahjong', 'Poker', 'LongCard']) {
        requireComponent(`Btn/Btn_${tab}`, 'cc.Toggle');
    }
    requireComponent('GeneralSettings/MusicVolume/Slider', 'cc.Slider');
    requireComponent('GeneralSettings/EffectsVolume/Slider', 'cc.Slider');
    for (const toggle of ['ClassicalToggle', 'JoyfulToggle', 'ModernToggle']) {
        requireComponent(`GeneralSettings/MusicTheme/${toggle}`, 'cc.Toggle');
    }
    for (const family of ['Mahjong', 'Poker', 'LongCard']) {
        requireComponent(`${family}/LayoutOptions/Viewport/Options/1`, 'cc.Button');
        for (const group of ['CardFaceOptions', 'CardBackOptions']) {
            for (const option of ['1', '2', '3']) requireComponent(`${family}/${group}/${option}`, 'cc.Button');
        }
    }
});
