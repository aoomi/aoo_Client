import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/LegacyFormManager.ts'), 'utf8');

test('closeAfterPointer consumes only the closing event batch and is generation safe', () => {
    class Component { constructor() { this.node = null; } }
    class BlockInputEvents extends Component {}
    class UITransform extends Component { setContentSize() { return this; } }
    class Button extends Component { static EventType = { CLICK: 'click' }; }
    class EditBox extends Component { static InputMode = { NUMERIC: 1, PHONE_NUMBER: 2, DECIMAL: 3 }; static EventType = {}; }
    class Label extends Component {}
    class PageView extends Component { static EventType = { PAGE_TURNING: 'page-turning' }; }
    class ScrollView extends Component { static EventType = { SCROLL_ENDED: 'scroll-ended' }; }
    class Sprite extends Component {}
    class Toggle extends Component { static EventType = { TOGGLE: 'toggle' }; }
    class Widget extends Component {}
    class Vec3 {}
    class Prefab {}
    class Node {
        static EventType = { TOUCH_START: 'touch-start', TOUCH_END: 'touch-end', MOUSE_DOWN: 'mouse-down', MOUSE_UP: 'mouse-up' };
        constructor(name) { this.name = name; this.parent = null; this.children = []; this.events = new Map(); this.parts = new Map(); this.isValid = true; this.active = true; this.layer = 1; }
        addChild(child) { child.parent = this; this.children.push(child); }
        removeFromParent() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
        addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        on(type, listener) { this.events.set(type, [...(this.events.get(type) ?? []), listener]); }
        off(type, listener) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== listener)); }
        emit(type, event) { for (const listener of this.events.get(type) ?? []) listener(event); }
        dispatch(type, event = {}) {
            event.target ??= this;
            const ancestors = []; for (let node = this.parent; node; node = node.parent) ancestors.unshift(node);
            for (const node of ancestors) { node.emit(type, event); if (event.propagationStopped || event.propagationImmediateStopped) return; }
            this.emit(type, event);
        }
        setSiblingIndex() {}
        destroy() { this.isValid = false; this.removeFromParent(); }
    }
    const Tween = { stopAllByTarget() {} };
    const cc = { AssetManager: {}, assetManager: {}, BlockInputEvents, Button, EditBox, Label, Node, PageView, Prefab,
        ScrollView, Sprite, Toggle, Tween, instantiate: value => value, tween: () => ({ to() { return this; }, start() {} }), UITransform, Vec3, Widget };
    let timerSequence = 0;
    const timers = new Map();
    const fakeSetTimeout = callback => { const id = ++timerSequence; timers.set(id, { callback, cleared: false }); return id; };
    const fakeClearTimeout = id => { const timer = timers.get(id); if (timer) timer.cleared = true; };
    const runTimer = id => { const timer = timers.get(id); if (timer && !timer.cleared) timer.callback(); };
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module,
        require(name) {
            if (name === 'cc') return cc;
            if (name.endsWith('/CommonPrefabRegistry')) return { COMMON_ASSET_BUNDLE: 'common', listCommonPrefabForms: () => [], resolveCommonNumKeyAsset: () => null, resolveCommonPrefabAsset: () => null };
            if (name.endsWith('/GamePrefabRegistry')) return { listGamePrefabForms: () => [], resolveGamePrefabAsset: () => null };
            if (name.endsWith('/ModulePrefabRegistry')) return { listModulePrefabForms: () => [], resolveModulePrefabAsset: () => null };
            if (name.endsWith('/PresentationTransitionCoordinator')) return { NAVIGATION_REVEAL_DELAY_MS: 0, presentationTransition: { begin() { return { update() {}, cancel() {}, fail() {}, commitAfterPresentation: async () => {} }; } } };
            if (name.endsWith('/NumKeyService')) return { NumKeyService: class {} };
            return {};
        },
        console, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
    });

    const uiLayer = new Node('UiLayer');
    const recordsClose = new Node('RecordsClose'); recordsClose.addComponent(Button); uiLayer.addChild(recordsClose);
    const lobbyButton = new Node('LobbyButton'); uiLayer.addChild(lobbyButton);
    let lobbyActions = 0;
    for (const type of [Button.EventType.CLICK, Node.EventType.TOUCH_END, Node.EventType.MOUSE_UP]) lobbyButton.on(type, () => { lobbyActions += 1; });
    const manager = new module.exports.LegacyFormManager(uiLayer);
    recordsClose.on(Button.EventType.CLICK, () => manager.closeAfterPointer('UILobbyRecords'));

    // The close button's CLICK target handler runs after UiLayer capture. Closing
    // arms the manager before the physical gesture's later events reach Lobby.
    recordsClose.dispatch(Button.EventType.CLICK, recordsClose.getComponent(Button));
    const firstRelease = timerSequence;
    lobbyButton.dispatch(Node.EventType.TOUCH_END, {});
    lobbyButton.dispatch(Button.EventType.CLICK, {});
    assert.equal(lobbyActions, 0, 'closing TOUCH_END/CLICK cannot reach the restored Lobby');
    runTimer(firstRelease);
    lobbyButton.dispatch(Button.EventType.CLICK, {});
    assert.equal(lobbyActions, 1, 'next-task keyboard click is not retained by the close gate');

    manager.closeAfterPointer('UILobbyRecords');
    lobbyButton.dispatch(Node.EventType.MOUSE_DOWN, {});
    lobbyButton.dispatch(Node.EventType.MOUSE_UP, {});
    assert.equal(lobbyActions, 2, 'a new mouse press releases the gate immediately');
    manager.closeAfterPointer('UILobbyRecords');
    lobbyButton.dispatch(Node.EventType.TOUCH_START, {});
    lobbyButton.dispatch(Node.EventType.TOUCH_END, {});
    assert.equal(lobbyActions, 3, 'a new touch press releases the gate immediately');

    manager.closeAfterPointer('UILobbyRecords');
    const staleRelease = timerSequence;
    manager.closeAfterPointer('UILobbyRecords');
    const currentRelease = timerSequence;
    assert.equal(timers.get(staleRelease).cleared, true);
    runTimer(staleRelease);
    lobbyButton.dispatch(Button.EventType.CLICK, {});
    assert.equal(lobbyActions, 3, 'an old close generation cannot release a newer close gate');
    runTimer(currentRelease);
    lobbyButton.dispatch(Button.EventType.CLICK, {});
    assert.equal(lobbyActions, 4);

    manager.closeAfterPointer('UILobbyRecords');
    const destroyRelease = timerSequence;
    manager.destroy();
    assert.equal(timers.get(destroyRelease).cleared, true, 'destroy cancels the pending batch release');
    runTimer(destroyRelease);
    lobbyButton.dispatch(Button.EventType.CLICK, {});
    assert.equal(lobbyActions, 5, 'destroy removes the capture gate instead of leaving input blocked');
});
