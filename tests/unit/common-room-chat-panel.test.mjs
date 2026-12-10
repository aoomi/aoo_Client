import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const folder = new URL('../../assets/Games/Common/', import.meta.url);
const read = name => readFileSync(new URL(name, folder), 'utf8');
class Vec3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } clone() { return new Vec3(this.x, this.y, this.z); } }
class Node {
    static EventType = { TOUCH_START: 'touchStart', TOUCH_END: 'touchEnd', MOUSE_UP: 'mouseUp' };
    constructor(name) { Object.assign(this, { name, activeInHierarchy: true, isValid: true, children: [],
        position: new Vec3(), components: new Map(), events: new Map() }); }
    addChild(node) { node.parent = this; this.children.push(node); }
    addComponent(type) { const item = new type(); item.node = this; this.components.set(type, item); return item; }
    getComponent(type) { return this.components.get(type) ?? null; }
    getChildByName(name) { return this.children.find(node => node.name === name && node.isValid) ?? null; }
    getChildByPath(path) { return path.split('/').reduce((node, name) => node?.getChildByName(name), this); }
    setSiblingIndex() {}
    setPosition(x, y, z) { this.position = x instanceof Vec3 ? x : new Vec3(x, y, z); }
    on(name, handler) { this.events.set(name, handler); }
    off(name) { this.events.delete(name); }
    emit(name, event) { this.events.get(name)?.(event); }
    destroy() { this.isValid = false; }
}
class UITransform {
    anchorX = 0.5; anchorY = 0.5;
    setContentSize(width, height) { Object.assign(this, { width, height }); }
    convertToNodeSpaceAR(v) { return new Vec3(v.x - this.node.position.x, v.y - this.node.position.y); }
}
class Button { static EventType = { CLICK: 'click' }; interactable = true; }
class EditBox { static EventType = { EDITING_RETURN: 'return' }; string = ''; isValid = true; }
class Label { string = ''; }
class Widget { enabled = true; isValid = true; }
const animations = [];
const cc = { Node, Button, EditBox, Label, UITransform, Widget, Vec3, Color: class {},
    view: { getVisibleSize: () => ({ width: 1280, height: 720 }) },
    tween: (node) => {
        const animation = { to(seconds, target) { Object.assign(this, { seconds, target, node }); return this; },
            call(done) { this.done = done; return this; }, start() { animations.push(this); return this; }, stop() {} };
        return animation;
    },
};
function compile(name) {
    const module = { exports: {} };
    const code = ts.transpileModule(read(name), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(code, { module, exports: module.exports, URL,
        require: specifier => specifier === 'cc' ? cc : { CommonRoomHeadRenderer: class { destroy() {} } },
        console: { info() {}, warn() {} }, setTimeout, clearTimeout });
    return module.exports;
}
function createPrefab() {
    const data = JSON.parse(read('Prefab/ChatPanel.prefab'));
    const deref = ref => data[ref.__id__];
    const transform = raw => {
        const node = new Node(raw._name);
        node.setPosition(raw._lpos.x, raw._lpos.y, raw._lpos.z);
        for (const c of raw._components.map(deref)) {
            if (c.__type__ === 'cc.UITransform') node.addComponent(UITransform)
                .setContentSize(c._contentSize.width, c._contentSize.height);
            if (c.__type__ === 'cc.Button') node.addComponent(Button);
            if (c.__type__ === 'cc.EditBox') node.addComponent(EditBox);
            if (c.__type__ === 'cc.Widget') node.addComponent(Widget);
        }
        for (const child of raw._children.map(deref)) node.addChild(transform(child));
        return node;
    };
    return transform(deref(data[0].data));
}
function createSession(room = createPrefab()) {
    const close = [];
    const { RoomNetworkControllerMount } = compile('Code/Room/RoomNetworkControllerMount.ts');
    const dependencies = Object.assign(() => ({}), {
        bearer: async () => '', context: () => ({}), apiBaseUrl: 'https://example.invalid/',
        formHost: { show: async () => ({ node: room }), close: path => close.push(path),
            closeAfterPointer: path => close.push(path) },
    });
    const ports = RoomNetworkControllerMount.buildDefaultSocialMediaPorts(new Node('Irrelevant'), dependencies);
    return { room, close, ports };
}
const wait = () => new Promise(resolve => setImmediate(resolve));

test('the authored panel sends emoji, the correct phrase ID, and trim-validated text with no duplicate click', async () => {
    const { room, ports } = createSession();
    const calls = [];
    await ports.chatWindow.open({
        sendExpression: async id => { calls.push(['emoji', id]); },
        sendQuick: async id => { calls.push(['quick', id]); },
        sendText: async text => { calls.push(['text', text]); },
        close: () => ports.chatWindow.close(),
    });
    assert.equal(room.getChildByName('CommonChatStatus').getComponent(Label).string, '');
    const emoji = room.getChildByPath('EmojiGrid/Emoji01');
    emoji.emit(Button.EventType.CLICK);
    emoji.emit(Node.EventType.MOUSE_UP, { getButton: () => 0 });
    await wait();
    room.getChildByPath('QuickTextPanel/Viewport/QuickTextList/QuickText02').emit(Button.EventType.CLICK);
    await wait();
    const inputNode = room.getChildByPath('Popup/MessageComposer/MessageInput');
    const input = inputNode.getComponent(EditBox);
    input.string = '  本机模拟文字  ';
    inputNode.emit(EditBox.EventType.EDITING_RETURN);
    await wait();
    assert.deepEqual(calls, [['emoji', '1'], ['quick', '2'], ['text', '本机模拟文字']]);
    assert.equal(input.string, '');
    assert.equal(room.getChildByPath('Popup/SendButton/CommonChatSendCaption').getComponent(Label).string, '发送');
    ports.destroy();
});

test('outside clicks close once after a rightward slide; clicks inside do not dismiss', async () => {
    const { room, close, ports } = createSession();
    await ports.chatWindow.open({ sendExpression: async () => {}, sendQuick: async () => {},
        sendText: async () => {}, close: () => ports.chatWindow.close() });
    const outside = room.getChildByName('CommonChatOutside');
    const tap = (x, y) => ({ getUILocation: () => ({ x, y }) });
    const board = room.getChildByPath('Popup/Background').position;
    outside.emit(Node.EventType.TOUCH_END, tap(board.x, board.y));
    assert.equal(animations.length, 0);
    outside.emit(Node.EventType.MOUSE_UP, tap(-600, 0));
    assert.equal(close.length, 0);
    const movement = animations.pop();
    assert.ok(movement.target.position.x > room.position.x);
    movement.done();
    assert.deepEqual(close, ['room/ChatPanel']);
    assert.equal(room.position.x, 0);
    assert.equal(room.getComponent(Widget).enabled, true);
    assert.equal(outside.isValid, false);
    ports.destroy();
});

test('sender receives the accepted message once even if the room push also arrives', async () => {
    const { CommonRoomSocialController } = compile('Code/Room/CommonRoomSocialController.ts');
    const acknowledged = { messageId: 'synthetic-1', seatId: 0, quickId: 102, content: '' };
    const events = [];
    const social = new CommonRoomSocialController({ send: async () => acknowledged, subscribe: () => () => {} },
        { render: e => events.push(e), clear() {} });
    await social.send('chat.expression', { identity: '2' }, 'chat:1');
    social.receive('room.quick_text', acknowledged);
    assert.equal(events.length, 1);
    assert.equal(events[0].payload.quickId, 102);
    const failed = new CommonRoomSocialController({ send: async () => { throw new Error('disabled'); } },
        { render: e => events.push(e), clear() {} });
    await assert.rejects(failed.send('chat.quick', { identity: '2' }, 'chat:2'), /disabled/);
    assert.equal(events.length, 1);
});
