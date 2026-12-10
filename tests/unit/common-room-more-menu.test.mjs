import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const asset = path => readFileSync(new URL(`../../assets/Games/Common/${path}`, import.meta.url), 'utf8');

test('the shared More menu is outside the transparent card counter and keeps its actions', () => {
    const objects = JSON.parse(asset('Prefab/CommonRoom.prefab'));
    const get = ref => objects[ref.__id__];
    const resolve = (node, path) => path.split('/').reduce((parent, name) =>
        parent?._children.map(get).find(child => child._name === name), node);
    const room = get(objects[0].data);
    const btn = resolve(room, 'Btn/Btn_More');
    const more = resolve(room, 'Btn/MoreMenu');
    const items = resolve(room, 'Btn/MoreMenu/MoreItems');
    const counter = resolve(room, 'CardCounter');
    assert.equal(get(more._parent), get(btn._parent));
    assert.equal(resolve(room, 'CardCounter/MoreMenu'), undefined);
    assert.equal(counter._components.map(get).find(c => c.__type__ === 'cc.UIOpacity')._opacity, 0);
    assert.equal(items._active, false);
    for (const name of ['Btn_Settings', 'Btn_DissolveRoom', 'Btn_RoomRule']) assert.ok(resolve(items, name));
});

class Button { static EventType = { CLICK: 'click' }; interactable = true; }
class UITransform { constructor(width, height, anchorY) { Object.assign(this, { width, height, anchorY }); } }
class Widget { enabled = true; isAlignTop = true; isAlignRight = true; top = 32.5; right = 33; updateAlignment() { this.updated = true; } }
class Node {
    static EventType = { TOUCH_END: 'touchEnd', MOUSE_UP: 'mouseUp' };
    isValid = true; active = true; handlers = new Map(); components = new Map();
    constructor(parent = null) { this.parent = parent; this.position = { x: 0, y: 0, z: 0 }; }
    getComponent(type) { return this.components.get(type); }
    on(type, cb) { this.handlers.set(type, cb); }
    off(type) { this.handlers.delete(type); }
    emit(type) { this.handlers.get(type)?.(); }
    setPosition(x, y, z) { this.position = { x, y, z }; }
}
const built = { exports: {} };
const javascript = ts.transpileModule(asset('Code/Room/CommonRoomCapabilityController.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
let time = 1000;
vm.runInNewContext(javascript, { module: built, exports: built.exports,
    require: () => ({ Button, UITransform, Widget, Node }), Date: { now: () => time }, console: { info() {} } });
const { CommonRoomCapabilityController } = built.exports;
function fixture() {
    const parent = new Node();
    const moreButton = new Node(parent);
    const moreMenu = new Node(parent);
    const moreItems = new Node(moreMenu);
    const buttonWidget = new Widget();
    const menuWidget = new Widget();
    moreButton.components.set(Button, new Button());
    moreButton.components.set(Widget, buttonWidget);
    moreButton.components.set(UITransform, new UITransform(94, 95, 0.5));
    moreMenu.components.set(Widget, menuWidget);
    moreMenu.components.set(UITransform, new UITransform(120, 0, 1));
    const noop = { close() {}, destroy() {} };
    const capability = new CommonRoomCapabilityController({ moreButton, moreMenu, moreItems },
        { more: true, chat: false, voice: false, settlementHistory: false }, noop, noop, noop, e => { throw e; });
    capability.install();
    return { moreButton, moreMenu, moreItems, buttonWidget, menuWidget, capability };
}

test('touch opens the common menu once and keeps it below the anchored More button', () => {
    const { moreButton, moreItems, menuWidget, capability } = fixture();
    assert.equal(moreItems.active, false);
    moreButton.emit(Node.EventType.TOUCH_END);
    moreButton.emit(Button.EventType.CLICK);
    assert.equal(moreItems.active, true);
    assert.equal(menuWidget.top, 127.5);
    assert.equal(menuWidget.right, 20);
    assert.equal(menuWidget.updated, true);
    time += 200;
    moreButton.emit(Node.EventType.MOUSE_UP);
    assert.equal(moreItems.active, false);
    capability.destroy();
});

test('the public More menu follows a custom button position without hard-coding a game', () => {
    const { moreButton, moreMenu, moreItems, buttonWidget, menuWidget } = fixture();
    buttonWidget.enabled = false;
    moreButton.setPosition(-450, 280, 0);
    moreButton.emit(Node.EventType.MOUSE_UP);
    assert.equal(moreItems.active, true);
    assert.equal(menuWidget.enabled, false);
    assert.deepEqual(moreMenu.position, { x: -450, y: 232.5, z: 0 });
});
