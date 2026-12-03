import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/Modules/Records/Code/ReplayController.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts'), 'utf8');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Modules/Records/Prefab/Records.prefab'), 'utf8'));
const nodes = prefab.filter(item => item?.__type__ === 'cc.Node');

function nodeAtPath(value) {
    return value.split('/').reduce((parent, name, index) => {
        if (index === 0) return nodes.find(node => node._name === name) ?? null;
        return parent?._children.map(reference => prefab[reference.__id__])
            .find(node => node?._name === name) ?? null;
    }, null);
}
function hasComponent(node, type) {
    return Boolean(node?._components.some(reference => prefab[reference.__id__]?.__type__ === type));
}

test('current Records prefab exposes every interactive action node as a Button', () => {
    for (const value of [
        'Records/Top/Page/Date/Btn_Previous',
        'Records/Top/Page/Date/Btn_Next',
        'Records/Right/Btn_Stats',
        'Records/Right/Btn_Replay',
    ]) {
        const node = nodeAtPath(value);
        assert.ok(node, value);
        assert.equal(node._active, true, `${value} active`);
        assert.equal(hasComponent(node, 'cc.Button'), true, `${value} Button`);
    }
});

test('current record row template uses the authored View sibling path only', () => {
    const view = nodeAtPath('Records/Right/View');
    const content = nodeAtPath('Records/Right/View/Content');
    const template = nodeAtPath('Records/Right/View/Dome');
    assert.ok(view); assert.ok(content); assert.ok(template);
    assert.equal(nodeAtPath('Records/Right/Dome'), null);
    assert.equal(nodeAtPath('Records/Right/View/Content/Dome'), null);
    assert.ok(view._children.some(reference => reference.__id__ === prefab.indexOf(content)));
    assert.ok(view._children.some(reference => reference.__id__ === prefab.indexOf(template)));
    assert.match(source, /form\.find\('Right\/View\/Dome'\)/);
    assert.doesNotMatch(source, /Right\/Dome/);
    assert.doesNotMatch(source, /Right\/View\/Content\/Dome/);
});

test('current Records prefab keeps the all filter in non-switch-off single-select containers', () => {
    const left = nodeAtPath('Records/Left');
    const content = nodeAtPath('Records/Left/View/Content');
    const all = nodeAtPath('Records/Left/Dome');
    for (const node of [left, content]) {
        const container = node._components.map(reference => prefab[reference.__id__])
            .find(component => component?.__type__ === 'cc.ToggleContainer');
        assert.ok(container);
        assert.equal(container._allowSwitchOff, false);
    }
    const toggle = all._components.map(reference => prefab[reference.__id__])
        .find(component => component?.__type__ === 'cc.Toggle');
    assert.ok(toggle); assert.equal(toggle._isChecked, true);
    const checkMark = prefab[toggle._checkMark.__id__];
    assert.equal(prefab[checkMark.node.__id__]?._name, 'YesSelect');
    assert.equal(all._parent.__id__, prefab.indexOf(left), 'all filter remains outside dynamic Content');
    assert.equal(content._parent.__id__, prefab.indexOf(nodeAtPath('Records/Left/View')));
});

test('Records actions bind touch and mouse fallbacks without duplicate invocation', () => {
    assert.match(source, /onLegacyEvent: \(form, _payload, sourceNode, event\) => this\.onRecordsLegacyEvent\(form, sourceNode, event\)/);
    assert.match(source, /Btn_Previous'\)\) void this\.shiftDate\(form, 1\)/);
    assert.match(source, /Btn_Next'\)\) void this\.shiftDate\(form, -1\)/);
});

test('stats and other-player replay buttons route to their authoritative forms', () => {
    assert.match(source, /Popup\/Btn_Close'.*forms\.closeAfterPointer\('UILobbyRecords'\)/);
    assert.match(source, /Right\/Btn_Stats'.*forms\.show\('UIGameStats'\)/);
    assert.match(source, /Right\/Btn_Replay'.*forms\.show\('UIReplayCode'\)/);
    assert.doesNotMatch(source, /Right\/Btn_Replay'.*forms\.show\('UIMatchReplay'\)/);
    assert.match(registry, /UIGameStats:\s*\{ bundle: 'records-ui', asset: 'Prefab\/GameStats' \}/);
    assert.match(registry, /UIReplayCode:\s*\{ bundle: 'common', asset: 'Prefab\/NumKey' \}/);
});

test('legacy form events move through today, yesterday and day-before-yesterday with bounded refreshes', async () => {
    class Button { static EventType = { CLICK: 'click' }; constructor() { this.interactable = true; } }
    class Toggle {
        static EventType = { TOGGLE: 'toggle' };
        constructor() { this._isChecked = false; this.node = null; this.throwOnSet = false; }
        get isChecked() { return this._isChecked; }
        set isChecked(value) { if (this.throwOnSet) { this.throwOnSet = false; throw new Error('injected toggle callback failure'); } this._isChecked = value; }
    }
    class ToggleContainer {
        constructor() { this.allowSwitchOff = false; this.node = null; }
        items() { return this.node.children.map(child => child.getComponent(Toggle)).filter(Boolean); }
        ensureValidState() {
            const items = this.items(); const selected = items.filter(item => item.isChecked);
            if (!this.allowSwitchOff && selected.length === 0 && items[0]) {
                items[0].isChecked = true; items[0].node.emit(Toggle.EventType.TOGGLE, items[0]);
            }
            for (const item of selected.slice(1)) item.isChecked = false;
        }
        click(toggle) {
            if (toggle.isChecked && !this.allowSwitchOff) return;
            for (const item of this.items()) item.isChecked = item === toggle;
        }
    }
    class Label { static HorizontalAlign = { CENTER: 0 }; static VerticalAlign = { CENTER: 0 }; constructor() { this.string = ''; } }
    class Node {
        static EventType = { TOUCH_START: 'touch-start', TOUCH_END: 'touch-end', MOUSE_DOWN: 'mouse-down', MOUSE_UP: 'mouse-up', CHILD_ADDED: 'child-added', CHILD_REMOVED: 'child-removed' };
        constructor(name) { this.name = name; this.children = []; this.parent = null; this.parts = new Map(); this.isValid = true; this.active = true; this.events = new Map(); }
        addChild(child) { child.parent = this; this.children.push(child); this.getComponent(ToggleContainer)?.ensureValidState(); this.emit(Node.EventType.CHILD_ADDED, child); }
        removeChild(child) { this.children = this.children.filter(value => value !== child); child.parent = null; this.getComponent(ToggleContainer)?.ensureValidState(); this.emit(Node.EventType.CHILD_REMOVED, child); }
        getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
        getComponent(type) { return this.parts.get(type) ?? null; }
        addComponent(type) { const value = new type(); this.parts.set(type, value); value.node = this; return value; }
        on(type, action) { this.events.set(type, [...(this.events.get(type) ?? []), action]); }
        off(type, action) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== action)); }
        emit(type, ...args) { for (const action of this.events.get(type) ?? []) action(...args); }
        dispatch(type, ...args) {
            const ancestors = []; for (let node = this.parent; node; node = node.parent) ancestors.unshift(node);
            for (const node of ancestors) node.emit(type, ...args);
            this.emit(type, ...args);
        }
        listenerCount(type) { return (this.events.get(type) ?? []).length; }
    }
    class UITransform { setContentSize() {} }
    class Layout { updateLayout() {} }
    class Color { static WHITE = new Color(); }
    class Vec3 {}
    const cc = { Button, Color, instantiate: value => value, isValid: value => value?.isValid !== false,
        Label, Layout, Node, Toggle, ToggleContainer, UITransform, Vec3 };
    let timerSequence = 0;
    const timers = new Map();
    const fakeSetTimeout = callback => { const id = ++timerSequence; timers.set(id, { callback, cleared: false }); return id; };
    const fakeClearTimeout = id => { const timer = timers.get(id); if (timer) timer.cleared = true; };
    const runTimer = id => timers.get(id)?.callback();
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module,
        require: name => {
            if (name === 'cc') return cc;
            if (name.endsWith('/PdkReplayController')) return { PdkReplayController: class { install() {} destroy() {} } };
            if (name.endsWith('/PdkCardPresenter')) return { PdkCardPresenter: class {} };
            if (name.endsWith('/StaticList')) return { StaticList: class {} };
            if (name.endsWith('/PdkRuleSummaryFormatter')) return { formatPdkRuleSummary: () => '' };
            return {};
        },
        console: { error() {}, info: console.info, log: console.log, warn: console.warn },
        Date, queueMicrotask, setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
    });
    const registrations = new Map(); const shown = [], closed = []; let refreshes = 0;
    const forms = {
        register(name, options) { registrations.set(name, options); },
        show(name) { shown.push(name); return Promise.resolve(null); },
        close(name) { closed.push(name); }, isShown() { return false; },
        closeAfterPointer(name) { closed.push(name); },
    };
    const host = new Node('Host'); host._eventProcessor = {};
    const api = { history: async () => { refreshes += 1; throw new Error('fixture stop after refresh'); } };
    const controller = new module.exports.ReplayController(forms, host, api, '1', () => undefined);
    controller.install();
    const records = new Node('Records');
    const add = (parent, name, type) => { const child = new Node(name); parent.addChild(child); if (type) child.addComponent(type); return child; };
    const top = add(records, 'Top'), page = add(top, 'Page'), date = add(page, 'Date');
    const previous = add(date, 'Btn_Previous', Button), next = add(date, 'Btn_Next', Button), time = add(date, 'Time', Label);
    const right = add(records, 'Right'), stats = add(right, 'Btn_Stats', Button), replay = add(right, 'Btn_Replay', Button);
    const popup = add(records, 'Popup'); const close = add(popup, 'Btn_Close', Button);
    const left = add(records, 'Left'); left.addComponent(ToggleContainer);
    const all = add(left, 'Dome', Toggle); all.getComponent(Toggle).isChecked = true;
    const view = add(left, 'View'), filterContent = add(view, 'Content'); filterContent.addComponent(ToggleContainer);
    const form = { node: records, isShown: () => true, find(value) { return value.split('/').reduce((node, name) => node?.getChildByName(name) ?? null, records); } };
    const lifecycle = registrations.get('UILobbyRecords').lifecycle;
    lifecycle.onCreate(form); lifecycle.onShow(form);
    const pointerUp = { type: Node.EventType.MOUSE_UP, getUILocation() { return { x: 0, y: 0 }; }, getButton() { return 0; } };
    const touchEnd = { type: Node.EventType.TOUCH_END, getUILocation() { return { x: 0, y: 0 }; } };
    let bridgeNow = 1_000;
    const legacyGuard = new Map();
    const bridgeTrace = [];
    const installLegacyButtonBridge = node => {
        const guard = event => {
            const last = legacyGuard.get(node);
            bridgeTrace.push({ node: node.name, event, suppressed: last !== undefined && bridgeNow - last < 180 });
            if (last !== undefined && bridgeNow - last < 180) return;
            legacyGuard.set(node, bridgeNow);
            lifecycle.onLegacyEvent(form, {}, node, event);
        };
        node.on(Button.EventType.CLICK, guard);
        node.on(Node.EventType.TOUCH_END, guard);
        node.on(Node.EventType.MOUSE_UP, guard);
    };
    for (const node of [replay, stats, previous, next, close]) installLegacyButtonBridge(node);
    const dispatchButtonTouchEnd = (node, pointer = touchEnd) => {
        // Cocos Button._onTouchEnded synchronously emits CLICK(Button) before the
        // node's TOUCH_END fallback reaches the same Legacy bridge guard.
        node.emit(Button.EventType.CLICK, node.getComponent(Button));
        node.emit(Node.EventType.TOUCH_END, pointer);
    };
    const openingMouseBatch = timerSequence;
    for (const node of [replay, stats, previous, close]) dispatchButtonTouchEnd(node);
    assert.equal(bridgeTrace.length, 8);
    for (let index = 0; index < bridgeTrace.length; index += 2) {
        assert.equal(bridgeTrace[index].suppressed, false, 'the synchronous Button CLICK occupies the shared guard');
        assert.equal(bridgeTrace[index + 1].suppressed, true, 'the fallback TOUCH_END is suppressed by the 180ms guard');
    }
    assert.deepEqual(shown, [], 'the opening event batch cannot trigger replay or stats');
    assert.deepEqual(closed, [], 'the opening event batch cannot close Records');
    assert.equal(time.getComponent(Label).string, '今天', 'the opening event batch cannot change the date');
    assert.equal(refreshes, 0, 'the opening event batch cannot refresh records');
    bridgeNow += 181;
    for (const node of [replay, stats, previous, close]) node.emit(Node.EventType.TOUCH_END, touchEnd);
    assert.deepEqual(shown, [], 'all additional residual actions are swallowed before the batch timer releases');
    assert.deepEqual(closed, []);
    assert.equal(time.getComponent(Label).string, '今天');
    assert.equal(refreshes, 0);
    runTimer(openingMouseBatch);
    bridgeNow += 181;
    stats.emit(Button.EventType.CLICK, stats.getComponent(Button));
    lifecycle.onLegacyEvent(form, {}, replay, undefined);
    assert.deepEqual(shown, ['UIGameStats', 'UIReplayCode'], 'next-task keyboard and programmatic clicks work');
    shown.length = 0;
    lifecycle.onShow(form); bridgeNow += 181; replay.dispatch(Node.EventType.MOUSE_DOWN);
    dispatchButtonTouchEnd(replay, pointerUp);
    assert.deepEqual(shown, ['UIReplayCode'], 'a new mouse press unlocks Records actions immediately');
    shown.length = 0;
    lifecycle.onShow(form); bridgeNow += 181; stats.dispatch(Node.EventType.TOUCH_START);
    dispatchButtonTouchEnd(stats, touchEnd);
    assert.deepEqual(shown, ['UIGameStats'], 'a new touch press unlocks Records actions immediately');
    shown.length = 0;
    lifecycle.onShow(form); const staleRelease = timerSequence;
    lifecycle.onClose(form); lifecycle.onShow(form); const reopenedRelease = timerSequence;
    assert.equal(timers.get(staleRelease).cleared, true, 'close cancels the old opening release');
    runTimer(staleRelease);
    lifecycle.onLegacyEvent(form, {}, replay, undefined);
    assert.deepEqual(shown, [], 'an old opening batch cannot unlock a close-and-reopened gate');
    runTimer(reopenedRelease);
    lifecycle.onLegacyEvent(form, {}, replay, undefined);
    assert.deepEqual(shown, ['UIReplayCode'], 'the reopened gate releases in its own next task');
    shown.length = 0;
    lifecycle.onShow(form);
    lifecycle.onLegacyEvent(form, {}, replay, replay.getComponent(Button));
    assert.deepEqual(shown, [], 'opening touch CLICK(Button) cannot pass through into replay');
    replay.dispatch(Node.EventType.TOUCH_START); lifecycle.onLegacyEvent(form, {}, replay, pointerUp);
    assert.deepEqual(shown, ['UIReplayCode'], 'a new touch start unlocks Records actions immediately');
    shown.length = 0;
    const fire = async node => { node.dispatch(Node.EventType.TOUCH_START); lifecycle.onLegacyEvent(form, {}, node, pointerUp); await new Promise(resolve => setTimeout(resolve, 0)); };
    assert.equal(time.getComponent(Label).string, '今天'); assert.equal(next.getComponent(Button).interactable, false);
    await fire(previous); assert.equal(time.getComponent(Label).string, '昨天'); assert.equal(refreshes, 1);
    await fire(previous); assert.equal(time.getComponent(Label).string, '前天'); assert.equal(refreshes, 2); assert.equal(previous.getComponent(Button).interactable, false);
    await fire(previous); assert.equal(time.getComponent(Label).string, '前天'); assert.equal(refreshes, 2);
    await fire(next); assert.equal(time.getComponent(Label).string, '昨天'); assert.equal(refreshes, 3);
    await fire(next); assert.equal(time.getComponent(Label).string, '今天'); assert.equal(refreshes, 4); assert.equal(next.getComponent(Button).interactable, false);
    await fire(next); assert.equal(time.getComponent(Label).string, '今天'); assert.equal(refreshes, 4);
    await fire(stats); await fire(replay); assert.deepEqual(shown, ['UIGameStats', 'UIReplayCode']);
    await fire(close); assert.deepEqual(closed, ['UILobbyRecords']);
    const leftGroup = left.getComponent(ToggleContainer), allToggle = all.getComponent(Toggle);
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    const clickToggle = async (group, toggle) => { group.click(toggle); toggle.node.emit(Toggle.EventType.TOGGLE, toggle); await settle(); };
    const addDynamic = name => { const child = new Node(name); child.addComponent(Toggle); filterContent.addChild(child); return child; };
    assert.equal(allToggle.isChecked, true, 'initially only all is selected');
    await clickToggle(leftGroup, allToggle); assert.equal(allToggle.isChecked, true, 'repeating all cannot switch off');
    const first = addDynamic('First'), second = addDynamic('Second');
    const futureGroup = filterContent.getComponent(ToggleContainer);
    assert.equal(allToggle.isChecked, true); assert.equal(first.getComponent(Toggle).isChecked, false); assert.equal(second.getComponent(Toggle).isChecked, false);
    await clickToggle(futureGroup, first.getComponent(Toggle));
    assert.equal(allToggle.isChecked, false, 'dynamic selection cancels all');
    assert.equal(first.getComponent(Toggle).isChecked, true); assert.equal(second.getComponent(Toggle).isChecked, false);
    await clickToggle(futureGroup, first.getComponent(Toggle));
    assert.equal(first.getComponent(Toggle).isChecked, true, 'repeating current dynamic item cannot clear every selection');
    await clickToggle(futureGroup, second.getComponent(Toggle));
    assert.equal(first.getComponent(Toggle).isChecked, false); assert.equal(second.getComponent(Toggle).isChecked, true, 'dynamic items stay mutually exclusive');
    await clickToggle(leftGroup, allToggle);
    assert.equal(allToggle.isChecked, true, 'selecting all restores all');
    assert.equal(first.getComponent(Toggle).isChecked, false); assert.equal(second.getComponent(Toggle).isChecked, false, 'selecting all clears every dynamic item');
    await clickToggle(futureGroup, second.getComponent(Toggle)); filterContent.removeChild(second); await settle();
    assert.equal(allToggle.isChecked, true, 'removing the current dynamic selection falls back to all');
    const refreshed = addDynamic('Refreshed');
    assert.equal(allToggle.isChecked, true); assert.equal(refreshed.getComponent(Toggle).isChecked, false, 'refresh additions preserve one global selection');
    allToggle.throwOnSet = true;
    await clickToggle(futureGroup, refreshed.getComponent(Toggle));
    assert.equal(leftGroup.allowSwitchOff, false); assert.equal(futureGroup.allowSwitchOff, false, 'containers recover after a toggle callback throws');
    await clickToggle(futureGroup, refreshed.getComponent(Toggle));
    assert.equal(refreshed.getComponent(Toggle).isChecked, true, 'selection remains operable after the injected failure');
    const trackedTypes = [Toggle.EventType.TOGGLE, Node.EventType.CHILD_ADDED, Node.EventType.CHILD_REMOVED];
    assert.ok(trackedTypes.reduce((count, type) => count + all.listenerCount(type) + filterContent.listenerCount(type)
        + first.listenerCount(type) + refreshed.listenerCount(type), 0) > 0);
    const openingTypes = [Node.EventType.TOUCH_START, Node.EventType.MOUSE_DOWN];
    lifecycle.onShow(form); const destroyRelease = timerSequence; controller.destroy(); runTimer(destroyRelease);
    assert.equal(timers.get(destroyRelease).cleared, true, 'destroy cancels the pending opening release');
    assert.equal(openingTypes.reduce((count, type) => count + records.listenerCount(type), 0), 0, 'destroy removes opening gate listeners');
    assert.equal(trackedTypes.reduce((count, type) => count + all.listenerCount(type) + filterContent.listenerCount(type)
        + first.listenerCount(type) + refreshed.listenerCount(type), 0), 0, 'destroy removes every filter listener');
});
