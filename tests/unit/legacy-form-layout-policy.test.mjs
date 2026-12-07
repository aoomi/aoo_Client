import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const managerSource = fs.readFileSync(path.join(project, 'assets/Common/Code/Runtime/ui/LegacyFormManager.ts'), 'utf8');
const profileSource = fs.readFileSync(path.join(project, 'assets/Modules/Profile/Code/ProfileController.ts'), 'utf8');

function loadManager() {
    class Component { constructor() { this.node = null; this.enabled = true; } }
    class UITransform extends Component {
        constructor(width = 0, height = 0) { super(); this.width = width; this.height = height; this.contentSize = { width, height }; this.anchorPoint = { x: 0.5, y: 0.5 }; }
        setContentSize(width, height) { this.width = width; this.height = height; this.contentSize = { width, height }; }
    }
    class Widget extends Component {}
    class Sprite extends Component { static SizeMode = { CUSTOM: 0 }; constructor() { super(); this.sizeMode = 1; } }
    class BlockInputEvents extends Component {}
    class Button extends Component { static EventType = { CLICK: 'click' }; }
    class EditBox extends Component { static InputMode = { NUMERIC: 1, PHONE_NUMBER: 2, DECIMAL: 3 }; static EventType = {}; }
    class Label extends Component {}
    class PageView extends Component { static EventType = { PAGE_TURNING: 'page-turning' }; }
    class ScrollView extends Component { static EventType = { SCROLL_ENDED: 'scroll-ended' }; }
    class Toggle extends Component { static EventType = { TOGGLE: 'toggle' }; }
    class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } }
    class Node {
        static EventType = { TOUCH_START: 'touch-start', TOUCH_END: 'touch-end', MOUSE_DOWN: 'mouse-down', MOUSE_UP: 'mouse-up' };
        constructor(name) { this.name = name; this.children = []; this.parent = null; this.parts = new Map(); this.events = new Map(); this.isValid = true; this.active = true; this.layer = 1; this.position = new Vec3(); this.scale = new Vec3(1, 1, 1); }
        addChild(child) { child.parent = this; this.children.push(child); }
        addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        on(type, fn) { this.events.set(type, [...(this.events.get(type) ?? []), fn]); }
        off(type, fn) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== fn)); }
        removeFromParent() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
        setPosition(x, y, z = 0) { this.position = x instanceof Vec3 ? x : new Vec3(x, y, z); }
        setScale(x, y, z = 1) { this.scale = x instanceof Vec3 ? x : new Vec3(x, y, z); }
        setSiblingIndex() {}
        destroy() { this.isValid = false; }
    }
    class Prefab {}
    const Tween = { stopAllByTarget() {} };
    const cc = { AssetManager: {}, assetManager: {}, BlockInputEvents, Button, EditBox, Label, Node, PageView, Prefab,
        ScrollView, Sprite, Toggle, Tween, instantiate: value => value, tween: () => ({ to() { return this; }, start() {} }), UITransform, Vec3, Widget };
    const compiled = ts.transpileModule(managerSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module,
        require(name) {
            if (name === 'cc') return cc;
            if (name.endsWith('/CommonPrefabRegistry')) return { COMMON_ASSET_BUNDLE: 'common', listCommonPrefabForms: () => [], resolveCommonNumKeyAsset: () => null, resolveCommonPrefabAsset: () => null };
            if (name.endsWith('/GamePrefabRegistry')) return { listGamePrefabForms: () => [], resolveGamePrefabAsset: () => null };
            if (name.endsWith('/ModulePrefabRegistry')) return { listModulePrefabForms: () => [], resolveModulePrefabAsset: () => null };
            if (name.endsWith('/PresentationTransitionCoordinator')) return { NAVIGATION_REVEAL_DELAY_MS: 0, presentationTransition: { begin: () => ({ update() {}, cancel() {}, fail() {}, commitAfterPresentation: async () => {} }) } };
            if (name.endsWith('/NumKeyService')) return { NumKeyService: class {} };
            return {};
        },
        console, setTimeout, clearTimeout,
    });
    return { LegacyFormManager: module.exports.LegacyFormManager, Node, UITransform, Widget, Sprite, Vec3 };
}

function instantiatePrefab(file, types) {
    const records = JSON.parse(fs.readFileSync(path.join(project, file), 'utf8'));
    const sourceNodes = records.filter(value => value?.__type__ === 'cc.Node');
    const rootSource = sourceNodes.find(node => !node._parent);
    const create = source => {
        const node = new types.Node(source._name);
        node.position = new types.Vec3(source._lpos?.x ?? 0, source._lpos?.y ?? 0, source._lpos?.z ?? 0);
        node.scale = new types.Vec3(source._lscale?.x ?? 1, source._lscale?.y ?? 1, source._lscale?.z ?? 1);
        for (const reference of source._components ?? []) {
            const component = records[reference.__id__];
            if (component?.__type__ === 'cc.UITransform') {
                const value = node.addComponent(types.UITransform);
                value.setContentSize(component._contentSize.width, component._contentSize.height);
                value.anchorPoint = { x: component._anchorPoint.x, y: component._anchorPoint.y };
            } else if (component?.__type__ === 'cc.Widget') {
                const value = node.addComponent(types.Widget); value.enabled = component._enabled;
            } else if (component?.__type__ === 'cc.Sprite') {
                const value = node.addComponent(types.Sprite); value.sizeMode = component._sizeMode;
            }
        }
        for (const reference of source._children ?? []) node.addChild(create(records[reference.__id__]));
        return node;
    };
    return create(rootSource);
}

function at(root, value) { return value.split('/').reduce((node, name) => node?.children.find(child => child.name === name) ?? null, root); }
function layout(node, types) {
    const transform = node.getComponent(types.UITransform);
    return { width: transform.width, height: transform.height, x: node.position.x, y: node.position.y,
        sx: node.scale.x, sy: node.scale.y, widget: node.getComponent(types.Widget)?.enabled ?? null };
}

function treeLayoutSnapshot(root, types) {
    const entries = [];
    const visit = (node, parentPath = '') => {
        const path = parentPath ? `${parentPath}/${node.name}` : node.name;
        const transform = node.getComponent(types.UITransform);
        const widget = node.getComponent(types.Widget);
        const sprite = node.getComponent(types.Sprite);
        entries.push({
            path,
            position: { x: node.position.x, y: node.position.y, z: node.position.z },
            scale: { x: node.scale.x, y: node.scale.y, z: node.scale.z },
            uiTransform: transform ? {
                contentSize: { width: transform.width, height: transform.height },
                anchor: { x: transform.anchorPoint.x, y: transform.anchorPoint.y },
            } : null,
            widget: widget ? { enabled: widget.enabled } : null,
            sprite: sprite ? { sizeMode: sprite.sizeMode } : null,
        });
        for (const child of node.children) visit(child, path);
    };
    visit(root);
    return entries;
}

test('authored Profile preserves the complete serialized layout tree', () => {
    const types = loadManager();
    const ui = new types.Node('UI'); ui.addComponent(types.UITransform).setContentSize(1280, 720);
    const manager = new types.LegacyFormManager(ui);
    manager.register('UILobbyProfile', { layoutPolicy: 'AUTHORED' });
    assert.match(profileSource, /layoutPolicy: 'AUTHORED'/);
    const profile = instantiatePrefab('assets/Modules/Profile/Prefab/Profile.prefab', types);
    const before = treeLayoutSnapshot(profile, types);
    manager.adaptLegacyFullscreenForm(profile, 'lobby/UILobbyProfile');
    assert.deepEqual(treeLayoutSnapshot(profile, types), before);
    assert.deepEqual([
        layout(profile, types),
        layout(at(profile, 'Popup/Bg'), types),
        layout(at(profile, 'Popup/Title/Bg'), types),
    ].map(value => [value.width, value.height]), [[1480, 720], [860, 520], [428, 99]]);
    manager.destroy();
});

test('real LegacyFormManager owns the current UIUnionYaoQing NumKey context key and unregisters it', () => {
    const types = loadManager();
    const ui = new types.Node('UI'); ui.addComponent(types.UITransform).setContentSize(1280, 720);
    const manager = new types.LegacyFormManager(ui);
    const expected = { mode: 'invite-player' };
    const dispose = manager.registerNumericNumKeyContext('UIUnionYaoQing', 'EditBox', () => expected);
    assert.equal(manager.numericContexts.get('UIUnionYaoQing/EditBox')(), expected);
    dispose();
    assert.equal(manager.numericContexts.has('UIUnionYaoQing/EditBox'), false);
});

test('authored Remark preserves the complete serialized layout tree', () => {
    const types = loadManager();
    const ui = new types.Node('UI'); ui.addComponent(types.UITransform).setContentSize(1280, 720);
    const manager = new types.LegacyFormManager(ui);
    manager.register('UILobbyRemark', { layoutPolicy: 'AUTHORED' });
    const remark = instantiatePrefab('assets/Modules/Profile/Prefab/Remark.prefab', types);
    const before = treeLayoutSnapshot(remark, types);
    manager.adaptLegacyFullscreenForm(remark, 'lobby/UILobbyRemark');
    assert.deepEqual(treeLayoutSnapshot(remark, types), before);
    assert.deepEqual([
        layout(remark, types),
        layout(at(remark, 'Popup/Bg'), types),
        layout(at(remark, 'Popup/Title/Bg'), types),
    ].map(value => [value.width, value.height]), [[1480, 720], [860, 520], [428, 99]]);
    manager.destroy();
});

test('authored MsgDrift preserves the complete serialized layout tree', () => {
    const types = loadManager();
    const ui = new types.Node('UI'); ui.addComponent(types.UITransform).setContentSize(1280, 720);
    const manager = new types.LegacyFormManager(ui);
    manager.register('UIMessage_Drift', { layoutPolicy: 'AUTHORED' });
    const drift = instantiatePrefab('assets/Common/Prefab/MsgDrift.prefab', types);
    const before = treeLayoutSnapshot(drift, types);
    manager.adaptLegacyFullscreenForm(drift, 'lobby/UIMessage_Drift');
    assert.deepEqual(treeLayoutSnapshot(drift, types), before);
    assert.deepEqual([layout(drift, types).width, layout(drift, types).height], [784, 49]);
    manager.destroy();
});

test('legacy fullscreen still scales while nested popup Bg remains authored', () => {
    const types = loadManager();
    const ui = new types.Node('UI'); ui.addComponent(types.UITransform).setContentSize(1280, 720);
    const manager = new types.LegacyFormManager(ui);
    const legacy = instantiatePrefab('assets/Modules/Ranking/Prefab/Leaderboard.prefab', types);
    const originalScale = legacy.scale.x;
    manager.adaptLegacyFullscreenForm(legacy, 'lobby/UILobbyLeaderboard');
    assert.ok(legacy.scale.x < originalScale, 'a real 1360x760 legacy form is still fitted to 1280x720');
    assert.equal(legacy.getComponent(types.Widget)?.enabled, false);

    const profileShape = instantiatePrefab('assets/Modules/Profile/Prefab/Profile.prefab', types);
    const popupBg = at(profileShape, 'Popup/Bg'), titleBg = at(profileShape, 'Popup/Title/Bg');
    manager.adaptLegacyFullscreenForm(profileShape, 'lobby/LegacyFullscreenFixture');
    assert.deepEqual([layout(popupBg, types).width, layout(popupBg, types).height], [860, 520]);
    assert.deepEqual([layout(titleBg, types).width, layout(titleBg, types).height], [428, 99]);
    manager.destroy();
});
