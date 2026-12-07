import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Common/Prefab/Broadcast.prefab'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/BroadcastController.ts'), 'utf8');
const commonRegistry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/CommonPrefabRegistry.ts'), 'utf8');
const moduleRegistry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts'), 'utf8');
const nativeMap = fs.readFileSync(path.join(root, 'assets/Common/Config/NativeMaps/prefab-path-map.json'), 'utf8');
const coordinator = fs.readFileSync(path.join(root, 'assets/Lobby/Code/LobbyModuleCoordinator.ts'), 'utf8');
const formManager = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/LegacyFormManager.ts'), 'utf8');

const color = value => value ? [value.r, value.g, value.b, value.a] : null;

function prefabTree() {
    const components = node => (node._components ?? []).map(reference => {
        const value = prefab[reference.__id__];
        const result = { type: value.__type__, enabled: value._enabled, objFlags: value._objFlags };
        if (value.__type__ === 'cc.UITransform') {
            result.size = [value._contentSize.width, value._contentSize.height];
            result.anchor = [value._anchorPoint.x, value._anchorPoint.y];
        } else if (value.__type__ === 'cc.Sprite') {
            result.material = value._customMaterial;
            result.blend = [value._srcBlendFactor, value._dstBlendFactor];
            result.color = color(value._color);
            result.spriteFrame = [value._spriteFrame?.__uuid__ ?? null, value._spriteFrame?.__expectedType__ ?? null];
            result.spriteType = value._type;
            result.fillType = value._fillType;
            result.sizeMode = value._sizeMode;
            result.fillCenter = [value._fillCenter.x, value._fillCenter.y];
            result.fill = [value._fillStart, value._fillRange];
            result.trimmed = value._isTrimmedMode;
            result.grayscale = value._useGrayscale;
            result.atlas = value._atlas;
        } else if (value.__type__ === 'cc.Label') {
            result.material = value._customMaterial;
            result.blend = [value._srcBlendFactor, value._dstBlendFactor];
            result.color = color(value._color);
            result.string = value._string;
            result.align = [value._horizontalAlign, value._verticalAlign];
            result.actualFontSize = value._actualFontSize;
            result.fontSize = value._fontSize;
            result.fontFamily = value._fontFamily;
            result.lineHeight = value._lineHeight;
            result.overflow = value._overflow;
            result.wrap = value._enableWrapText;
            result.font = value._font;
            result.systemFont = value._isSystemFontUsed;
            result.spacingX = value._spacingX;
            result.style = [value._isItalic, value._isBold, value._isUnderline, value._underlineHeight];
            result.cacheMode = value._cacheMode;
            result.outline = [value._enableOutline, color(value._outlineColor), value._outlineWidth];
            result.shadow = [value._enableShadow, color(value._shadowColor), [value._shadowOffset.x, value._shadowOffset.y], value._shadowBlur];
        }
        return result;
    });
    const node = index => {
        const value = prefab[index];
        return {
            name: value._name,
            objFlags: value._objFlags,
            active: value._active,
            position: [value._lpos.x, value._lpos.y, value._lpos.z],
            rotation: [value._lrot.x, value._lrot.y, value._lrot.z, value._lrot.w],
            euler: [value._euler.x, value._euler.y, value._euler.z],
            scale: [value._lscale.x, value._lscale.y, value._lscale.z],
            mobility: value._mobility,
            layer: value._layer,
            components: components(value),
            children: (value._children ?? []).map(reference => node(reference.__id__)),
        };
    };
    return node(prefab.findIndex(value => value?.__type__ === 'cc.Node' && value._parent == null));
}

test('Broadcast uses the complete current authored tree and one physical route', () => {
    assert.deepEqual(prefabTree(), {
        name: 'Broadcast', objFlags: 0, active: true, position: [0, 200, 0], rotation: [0, 0, 0, 1],
        euler: [0, 0, 0], scale: [1, 1, 1], mobility: 0, layer: 33554432,
        components: [
            { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [784, 49], anchor: [0.5, 0.5] },
            { type: 'cc.Sprite', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                spriteFrame: ['29c44475-531a-423a-9f8d-8a8512d04180@f9941', 'cc.SpriteFrame'], spriteType: 0,
                fillType: 0, sizeMode: 1, fillCenter: [0, 0], fill: [0, 0], trimmed: true, grayscale: false, atlas: null },
        ],
        children: [
            {
                name: 'Bg', objFlags: 0, active: true, position: [0, 0, 0], rotation: [0, 0, 0, 1],
                euler: [0, 0, 0], scale: [1, 1, 1], mobility: 0, layer: 33554432,
                components: [
                    { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [650, 50], anchor: [0.5, 0.5] },
                    { type: 'cc.Sprite', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                        spriteFrame: ['df55d4d9-facb-4405-82a0-b8bad14c9234@c0750', 'cc.SpriteFrame'], spriteType: 0,
                        fillType: 0, sizeMode: 0, fillCenter: [0, 0], fill: [0, 0], trimmed: true, grayscale: false, atlas: null },
                ], children: [],
            },
            {
                name: 'icon', objFlags: 0, active: true, position: [-326, 0, 0], rotation: [0, 0, 0, 1],
                euler: [0, 0, 0], scale: [1, 1, 1], mobility: 0, layer: 33554432,
                components: [
                    { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [28, 30], anchor: [0.5, 0.5] },
                    { type: 'cc.Sprite', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                        spriteFrame: ['c3c946fd-30f9-4277-bdd2-f4cb9a675284@f9941', 'cc.SpriteFrame'], spriteType: 0,
                        fillType: 0, sizeMode: 1, fillCenter: [0, 0], fill: [0, 0], trimmed: true, grayscale: false, atlas: null },
                ], children: [],
            },
            {
                name: 'Label', objFlags: 0, active: true, position: [-231, 12, 0], rotation: [0, 0, 0, 1],
                euler: [0, 0, 0], scale: [1, 1, 1], mobility: 0, layer: 33554432,
                components: [
                    { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [0, 37.800000000000004], anchor: [0, 1] },
                    { type: 'cc.Label', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                        string: '', align: [0, 1], actualFontSize: 28.837500000000002, fontSize: 24, fontFamily: 'Arial',
                        lineHeight: 30, overflow: 0, wrap: true, font: null, systemFont: true, spacingX: 0,
                        style: [false, false, false, 2], cacheMode: 0, outline: [false, [0, 0, 0, 255], 0],
                        shadow: [false, [0, 0, 0, 255], [2, 2], 2] },
                ], children: [],
            },
        ],
    });
    assert.match(commonRegistry, /Broadcast:\s*\{ bundle: COMMON_ASSET_BUNDLE, asset: 'Prefab\/Broadcast' \}/);
    assert.doesNotMatch(moduleRegistry, /Broadcast/);
    assert.doesNotMatch(nativeMap, /Broadcast|UILobbyBroadcast|CommonBroadcast/);
    assert.match(formManager, /registeredCandidates\.length > 0\s*\? registeredCandidates/,
        'registered common forms must not fall through to stale legacy bundles');
    assert.match(source, /layoutPolicy: 'AUTHORED'/);
    assert.doesNotMatch(source, /img_laba|bg\/msg|LabelMessage|message|fallback|alias/i);
    assert.match(coordinator, /new BroadcastController\(forms, node\)/);
});

function formLoaderHarness({ registered = false, outcomes = {} } = {}) {
    class Component { constructor() { this.node = null; } }
    class UITransform extends Component { setContentSize() {} }
    class BlockInputEvents extends Component {}
    class Button extends Component { static EventType = { CLICK: 'click' }; }
    class EditBox extends Component { static InputMode = {}; static EventType = {}; }
    class Label extends Component {}
    class PageView extends Component { static EventType = {}; }
    class ScrollView extends Component { static EventType = {}; }
    class Sprite extends Component { static SizeMode = { CUSTOM: 0 }; }
    class Toggle extends Component { static EventType = {}; }
    class Tween { static stopAllByTarget() {} }
    class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } clone() { return new Vec3(this.x, this.y, this.z); } }
    class Node {
        static EventType = { TOUCH_START: 'touch-start', MOUSE_DOWN: 'mouse-down', TOUCH_END: 'touch-end', MOUSE_UP: 'mouse-up' };
        constructor(name) { this.name = name; this.layer = 1; this.active = true; this.isValid = true; this.children = []; this.parts = new Map(); this.position = new Vec3(); this.scale = new Vec3(1, 1, 1); }
        addComponent(Type) { const part = new Type(); part.node = this; this.parts.set(Type, part); return part; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        on() {} off() {} addChild(child) { child.parent = this; this.children.push(child); }
        removeFromParent() {} destroy() { this.isValid = false; } setSiblingIndex() {}
    }
    class Prefab {}
    const attempts = [];
    const bundles = new Map(Object.keys(outcomes).map(name => [name, {
        name, deps: [],
        load(asset, _Type, callback) {
            attempts.push(`${name}:${asset}`);
            const result = outcomes[name];
            callback(result === 'success' ? null : new Error('missing'), result === 'success' ? new Prefab() : null);
        },
    }]));
    const assetManager = {
        getBundle(name) { return bundles.get(name) ?? null; },
        loadBundle(name, callback) { const bundle = bundles.get(name) ?? null; callback(bundle ? null : new Error('missing bundle'), bundle); },
    };
    const cc = { AssetManager: {}, assetManager, BlockInputEvents, Button, EditBox, Label, Node, PageView, Prefab,
        ScrollView, Sprite, Toggle, Tween, UITransform, Vec3, Widget: class extends Component {}, instantiate: value => value,
        tween: () => ({ to() { return this; }, start() {} }) };
    const compiled = ts.transpileModule(formManager, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module, console, setTimeout, clearTimeout,
        require(name) {
            if (name === 'cc') return cc;
            if (name.endsWith('/CommonPrefabRegistry')) return {
                COMMON_ASSET_BUNDLE: 'common', listCommonPrefabForms: () => [], resolveCommonNumKeyAsset: () => null,
                resolveCommonPrefabAsset: path => registered && path.endsWith('/Broadcast') ? { bundle: 'common', asset: 'Prefab/Broadcast' } : null,
            };
            if (name.endsWith('/GamePrefabRegistry')) return { listGamePrefabForms: () => [], resolveGamePrefabAsset: () => null };
            if (name.endsWith('/ModulePrefabRegistry')) return { listModulePrefabForms: () => [], resolveModulePrefabAsset: () => null };
            if (name.endsWith('/PresentationTransitionCoordinator')) return { NAVIGATION_REVEAL_DELAY_MS: 0, presentationTransition: {} };
            if (name.endsWith('/NumKeyService')) return { NumKeyService: class {} };
            return {};
        },
    });
    const ui = new Node('UI');
    const manager = new module.exports.LegacyFormManager(ui);
    return { manager, attempts };
}

test('LegacyFormManager makes registered routes authoritative and preserves unregistered legacy fallback order', async () => {
    const success = formLoaderHarness({ registered: true, outcomes: { common: 'success', lobby: 'success', club: 'success', 'mahjong01-prefab': 'success' } });
    assert.ok(await success.manager.loadNativePrefabUncached('lobby/Broadcast'));
    assert.deepEqual(success.attempts, ['common:Prefab/Broadcast'], 'registered success tries only the authoritative candidate');
    success.manager.destroy();

    const failure = formLoaderHarness({ registered: true, outcomes: { common: 'failure', lobby: 'success', club: 'success', 'mahjong01-prefab': 'success' } });
    assert.equal(await failure.manager.loadNativePrefabUncached('lobby/Broadcast'), null);
    assert.deepEqual(failure.attempts, ['common:Prefab/Broadcast'], 'registered failure must not resurrect a stale legacy prefab');
    failure.manager.destroy();

    const legacy = formLoaderHarness({ registered: false, outcomes: { lobby: 'failure', club: 'failure', 'mahjong01-prefab': 'success' } });
    assert.ok(await legacy.manager.loadNativePrefabUncached('lobby/UnregisteredFixture'));
    assert.deepEqual(legacy.attempts, [
        'lobby:Prefab/UnregisteredFixture',
        'club:Prefab/UnregisteredFixture',
        'mahjong01-prefab:game/hzmj/UnregisteredFixture',
    ]);
    legacy.manager.destroy();
});

test('LegacyFormManager scopes the longer first-decode guard to ClubMain only', () => {
    const { manager } = formLoaderHarness();
    assert.equal(manager.formLoadTimeout('club/default/ClubMain'), 30_000);
    assert.equal(manager.formLoadTimeout('club/skin-1/UIClubMain_1'), 30_000);
    assert.equal(manager.formLoadTimeout('club/skin-2/UIClubMain_2'), 30_000);
    assert.equal(manager.formLoadTimeout('club/default/UnionMgr'), 15_000);
    assert.equal(manager.formLoadTimeout('lobby/LobbyMain'), 15_000);
    manager.destroy();
});

test('Broadcast queues authoritative notices once, scrolls, closes programmatically and destroys cleanly', async () => {
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
        clone() { return new Vec3(this.x, this.y, this.z); }
    }
    class Component { constructor() { this.node = null; } }
    class UITransform extends Component { constructor() { super(); this.contentSize = { width: 0, height: 0 }; } }
    class Label extends Component { constructor() { super(); this.string = ''; this.fontSize = 24; } }
    class Node {
        constructor(name) { this.name = name; this.parent = null; this.children = []; this.parts = new Map(); this.events = new Map(); this.isValid = true; this.position = new Vec3(); }
        addChild(child) { child.parent = this; this.children.push(child); return child; }
        getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
        addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        setPosition(value) { this.position = value.clone(); }
        on(type, action, target) { this.events.set(type, [...(this.events.get(type) ?? []), { action, target }]); }
        off(type, action, target) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value.action !== action || value.target !== target)); }
        emit(type, ...args) { for (const value of this.events.get(type) ?? []) value.action.apply(value.target, args); }
    }
    const pendingTweens = [];
    const stopped = [];
    const Tween = { stopAllByTarget(target) { stopped.push(target); } };
    const tween = target => {
        const state = { target, destination: null, complete: null };
        return {
            to(_seconds, properties) { state.destination = properties.position; return this; },
            call(action) { state.complete = action; return this; },
            start() { pendingTweens.push(state); return this; },
        };
    };
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module, console, require(name) { if (name === 'cc') return { Label, Node, Tween, UITransform, Vec3, tween }; return {}; },
    });

    const lobby = new Node('Lobby');
    const broadcast = new Node('Broadcast'); broadcast.position = new Vec3(0, 200, 0);
    broadcast.addComponent(UITransform).contentSize = { width: 784, height: 49 };
    broadcast.addChild(new Node('Bg'));
    broadcast.addChild(new Node('icon'));
    const labelNode = broadcast.addChild(new Node('Label')); labelNode.position = new Vec3(-231, 12, 0);
    labelNode.addComponent(UITransform).contentSize = { width: 0, height: 37.8 };
    const label = labelNode.addComponent(Label);
    const form = {
        node: broadcast, shown: false,
        isShown() { return this.shown; },
        find(value) { return value.split('/').reduce((node, part) => node?.getChildByName(part) ?? null, broadcast); },
    };
    const registrations = new Map(), shown = [], closed = [], closeAfterPointer = [];
    let created = false;
    const forms = {
        register(name, options) { registrations.set(name, options); },
        async show(name, value) {
            shown.push([name, value]); const lifecycle = registrations.get(name).lifecycle;
            if (!created) { created = true; lifecycle.onCreate(form); }
            form.shown = true; lifecycle.onShow(form, value); return form;
        },
        close(name) { closed.push(name); if (!form.shown) return; form.shown = false; registrations.get(name).lifecycle.onClose(form); },
        closeAfterPointer(name) { closeAfterPointer.push(name); },
    };
    const controller = new module.exports.BroadcastController(forms, lobby);
    controller.install();
    controller.install();
    assert.equal(lobby.events.get('legacy-notices-updated').length, 1, 'install is idempotent');
    assert.equal(registrations.get('Broadcast').layoutPolicy, 'AUTHORED');
    assert.equal(registrations.get('Broadcast').modal, false);

    const first = { id: 1, title: '系统公告', content: '第一条', updatedAt: '2026-12-03T00:00:00Z' };
    const second = { id: 2, title: '', content: '第二条', updatedAt: '2026-12-03T00:00:01Z' };
    lobby.emit('legacy-notices-updated', { items: [first, first, { id: 0, content: '无效', updatedAt: '' }, second] });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(shown.length, 1);
    assert.equal(label.string, '系统公告  第一条');
    assert.deepEqual([labelNode.position.x, labelNode.position.y], [-231, 12]);
    assert.ok(pendingTweens[0].destination.x < -392, 'the text scrolls fully beyond the authored bar');
    pendingTweens.shift().complete();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(shown.length, 2, 'the next queued notice starts after the first closes');
    assert.equal(label.string, '第二条');
    assert.deepEqual(closed, ['Broadcast']);
    assert.deepEqual(closeAfterPointer, [], 'automatic close does not synthesize a pointer close onto the lobby');
    pendingTweens.shift().complete();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(label.string, '', 'close restores the authored empty label');
    assert.deepEqual([labelNode.position.x, labelNode.position.y], [-231, 12]);

    lobby.emit('legacy-notices-updated', { items: [first, second] });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(shown.length, 2, 'an identical polled snapshot is not queued twice');
    lobby.emit('legacy-notices-updated', { items: [{ ...first, content: '已更新', updatedAt: '2026-12-03T00:00:02Z' }] });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(shown.length, 3, 'an authoritative update to the same id is a new announcement');
    assert.equal(label.string, '系统公告  已更新');

    const staleCompletion = pendingTweens.shift().complete;
    controller.destroy();
    assert.equal(lobby.events.get('legacy-notices-updated').length, 0);
    assert.equal(form.shown, false);
    assert.ok(stopped.includes(labelNode));
    staleCompletion();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(shown.length, 3, 'a stale tween cannot reopen after destroy');
    lobby.emit('legacy-notices-updated', { items: [{ id: 3, title: '', content: '销毁后', updatedAt: 'x' }] });
    assert.equal(shown.length, 3);
});
