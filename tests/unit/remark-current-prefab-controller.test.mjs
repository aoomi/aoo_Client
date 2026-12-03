import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/Modules/Profile/Code/RemarkController.ts'), 'utf8');
const memberSource = fs.readFileSync(path.join(root, 'assets/Club/Code/Runtime/LegacyClubMemberController.ts'), 'utf8');
const promotionSource = fs.readFileSync(path.join(root, 'assets/Club/Code/Runtime/LegacyClubPromotionController.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/Lobby/Code/LobbyScreenController.ts'), 'utf8');
const nativeMap = fs.readFileSync(path.join(root, 'assets/Common/Config/NativeMaps/prefab-path-map.json'), 'utf8');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Modules/Profile/Prefab/Remark.prefab'), 'utf8'));
const nodes = prefab.filter(value => value?.__type__ === 'cc.Node');
function nodeAt(value) { return value.split('/').reduce((parent, name, index) => index === 0
    ? nodes.find(node => node._name === name && !node._parent) ?? null
    : parent?._children.map(reference => prefab[reference.__id__]).find(node => node?._name === name) ?? null, null); }
function component(node, type) { return node?._components.map(reference => prefab[reference.__id__]).find(value => value?.__type__ === type) ?? null; }

test('current Remark prefab has one authoritative code path and current controls', () => {
    assert.ok(nodeAt('Remark/Popup/Btn_Close'));
    assert.ok(component(nodeAt('Remark/Mask'), 'cc.Button'));
    assert.ok(component(nodeAt('Remark/Info/Btn_Save'), 'cc.Button'));
    assert.ok(component(nodeAt('Remark/Info/Name/EditBox'), 'cc.EditBox'));
    assert.ok(component(nodeAt('Remark/Info/Remark/EditBox'), 'cc.EditBox'));
    assert.ok(component(nodeAt('Remark/Info/ID/Label'), 'cc.Label'));
    assert.ok(component(nodeAt('Remark/Info/Head/icon'), 'cc.Sprite'));
    assert.match(source, /layoutPolicy: 'AUTHORED'/);
    assert.doesNotMatch(source, /form\.find\('btn_close'\)|form\.find\('btn_save'\)|input\/EditBox|label_name|label_ID|saveRemark|bindRemark|showRemark/);
    assert.doesNotMatch(memberSource, /\b(?:saveRemark|bindRemark|showRemark|remarkPlayer)\b/);
    assert.match(memberSource, /remarkPlayerContext\(player\)/);
    assert.match(memberSource, /applyRemarkChange\(player, remarkName\)/);
    assert.match(promotionSource, /applyRemarkChange\(row, remarkName\)/);
    assert.match(registry, /UILobbyRemark:\s*\{ bundle: 'profile-ui', asset: 'Prefab\/Remark' \}/);
    assert.doesNotMatch(lobby, /['"]UILobbyRemark['"]/);
    assert.doesNotMatch(nativeMap, /UILobbyRemark|native-ui\/lobby\/Remark/);
});

test('Remark controller saves with generation safety, recovers failures and closes without penetration', async () => {
    class Component { constructor() { this.node = null; } }
    class Button extends Component { static EventType = { CLICK: 'click' }; constructor() { super(); this.interactable = true; } }
    class EditBox extends Component { constructor() { super(); this.string = ''; } }
    class Label extends Component { constructor() { super(); this.string = ''; } }
    class Sprite extends Component {}
    class Node {
        constructor(name) { this.name = name; this.children = []; this.parent = null; this.parts = new Map(); this.events = new Map(); this.isValid = true; }
        addChild(child) { child.parent = this; this.children.push(child); return child; }
        getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
        addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        on(type, fn) { this.events.set(type, [...(this.events.get(type) ?? []), fn]); }
        off(type, fn) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== fn)); }
        emit(type, ...args) { for (const fn of this.events.get(type) ?? []) fn(...args); }
    }
    const cc = { Button, EditBox, Label, Node, Sprite };
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module,
        require(name) {
            if (name === 'cc') return cc;
            if (name.endsWith('/PlayerAvatarService')) return { PlayerAvatarService: { frame: async playerId => ({ playerId }) } };
            return {};
        },
        console,
        Error,
    });
    const remark = new Node('Remark');
    const add = (parent, name, Type) => { const child = parent.addChild(new Node(name)); if (Type) child.addComponent(Type); return child; };
    const mask = add(remark, 'Mask', Button), popup = add(remark, 'Popup'), close = add(popup, 'Btn_Close');
    const info = add(remark, 'Info'), save = add(info, 'Btn_Save', Button), name = add(info, 'Name');
    const nameInput = add(name, 'EditBox', EditBox), remarkField = add(info, 'Remark');
    const remarkInput = add(remarkField, 'EditBox', EditBox), id = add(info, 'ID'), idLabel = add(id, 'Label', Label);
    const head = add(info, 'Head'), avatar = add(head, 'icon', Sprite);
    nameInput.getComponent(EditBox).string = '玩家名字七个字';
    remarkInput.getComponent(EditBox).string = '玩家名字七个字';
    const form = { node: remark, shown: true, isShown() { return this.shown; }, find(value) { return value.split('/').reduce((node, part) => node?.getChildByName(part) ?? null, remark); } };
    const registrations = new Map(), closed = [], messages = [];
    const forms = {
        register(value, options) { registrations.set(value, options); },
        closeAfterPointer(value) { closed.push(value); form.shown = false; registrations.get(value).lifecycle.onClose?.(form); },
        async show(value, ...args) { messages.push([value, ...args]); return null; },
    };
    const pending = [];
    const client = { request(command, body) { return new Promise((resolve, reject) => pending.push({ command, body, resolve, reject })); } };
    const changed = [];
    const controller = new module.exports.RemarkController(forms, client, () => 77);
    controller.install();
    const lifecycle = registrations.get('UILobbyRemark').lifecycle;
    lifecycle.onCreate(form);
    const wirePlayer = { pid: 635679, name: '兼容列表显示', playerName: '玩家昵称', remarkName: '旧备注' };
    const openWirePlayer = () => ({
        ...module.exports.remarkPlayerContext(wirePlayer),
        onChanged(value) { module.exports.applyRemarkChange(wirePlayer, value); changed.push(value); },
    });
    lifecycle.onShow(form, openWirePlayer());
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(nameInput.getComponent(EditBox).string, '玩家昵称');
    assert.equal(nameInput.getComponent(EditBox).enabled, false, 'the player name is display-only');
    assert.equal(remarkInput.getComponent(EditBox).string, '旧备注');
    assert.equal(idLabel.getComponent(Label).string, '635679');
    assert.equal(avatar.getComponent(Sprite).spriteFrame.playerId, 635679);
    assert.ok(close.getComponent(Button));

    nameInput.getComponent(EditBox).string = '不得提交的昵称';
    remarkInput.getComponent(EditBox).string = ' 第一版 ';
    lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    assert.equal(pending.length, 1, 'double-clicking save creates only one request');
    assert.equal(save.getComponent(Button).interactable, false);
    assert.equal(JSON.stringify(pending[0].body), JSON.stringify({ clubId: 77, remarkID: 635679, remarkName: '第一版' }));
    const secondPlayer = { pid: 8, name: '兼容备注显示', playerName: '第二位', remarkName: '第二位备注' };
    const openSecondPlayer = () => ({
        ...module.exports.remarkPlayerContext(secondPlayer),
        onChanged(value) { module.exports.applyRemarkChange(secondPlayer, value); changed.push(`new:${value}`); },
    });
    lifecycle.onShow(form, openSecondPlayer());
    pending[0].resolve({}); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(changed, [], 'an older open version cannot update or close the current player');
    assert.deepEqual(closed, []);

    remarkInput.getComponent(EditBox).string = '失败备注';
    lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    pending[1].reject(new Error('服务失败')); await new Promise(resolve => setImmediate(resolve));
    assert.equal(save.getComponent(Button).interactable, true, 'save recovers after failure');
    assert.equal(messages.at(-1)[0], 'UIMessage_Drift');
    assert.equal(messages.at(-1).at(-1), '服务失败');

    remarkInput.getComponent(EditBox).string = '成功备注';
    lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    pending[2].resolve({}); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(changed, ['new:成功备注']);
    assert.deepEqual(secondPlayer, { pid: 8, name: '成功备注', playerName: '第二位', remarkName: '成功备注' });
    assert.deepEqual(closed, ['UILobbyRemark']);
    form.shown = true;
    lifecycle.onShow(form, openSecondPlayer());
    assert.equal(nameInput.getComponent(EditBox).string, '第二位', 'reopen keeps the original player name');
    assert.equal(remarkInput.getComponent(EditBox).string, '成功备注', 'reopen uses the saved authoritative remark');

    remarkInput.getComponent(EditBox).string = '   ';
    lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    assert.equal(JSON.stringify(pending[3].body), JSON.stringify({ clubId: 77, remarkID: 8, remarkName: '' }));
    pending[3].resolve({}); await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(secondPlayer, { pid: 8, name: '第二位', playerName: '第二位', remarkName: '' },
        'clearing a remark restores the legacy display name without changing playerName');
    form.shown = true;
    lifecycle.onShow(form, openSecondPlayer());
    assert.equal(nameInput.getComponent(EditBox).string, '第二位');
    assert.equal(remarkInput.getComponent(EditBox).string, '', 'cleared remark remains empty after reopening');
    form.shown = true;
    lifecycle.onShow(form, { pid: 9, name: '' });
    assert.equal(nameInput.getComponent(EditBox).string, '');
    assert.equal(remarkInput.getComponent(EditBox).string, '', 'serialized example text never survives an open without a remark');
    lifecycle.onLegacyEvent(form, {}, mask, mask.getComponent(Button));
    assert.deepEqual(closed, ['UILobbyRemark', 'UILobbyRemark', 'UILobbyRemark']);
    form.shown = true;
    lifecycle.onShow(form, { pid: 10, name: '' });
    close.emit(Button.EventType.CLICK, close.getComponent(Button));
    assert.deepEqual(closed, ['UILobbyRemark', 'UILobbyRemark', 'UILobbyRemark', 'UILobbyRemark']);
    controller.destroy();
    assert.equal(close.events.get(Button.EventType.CLICK)?.length ?? 0, 0);
});
