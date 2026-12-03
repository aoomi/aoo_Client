import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const source = fs.readFileSync(new URL('../../assets/Common/Code/Runtime/ui/NumKeyService.ts', import.meta.url), 'utf8');
const formManagerSource = fs.readFileSync(new URL('../../assets/Common/Code/Runtime/ui/LegacyFormManager.ts', import.meta.url), 'utf8');
const clubSource = fs.readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');
const clubAvatarSource = fs.readFileSync(new URL('../../assets/Club/Code/Runtime/ClubInviteAvatarResource.ts', import.meta.url), 'utf8');
const lobbySource = fs.readFileSync(new URL('../../assets/Lobby/Code/LobbyScreenController.ts', import.meta.url), 'utf8');
class Button { static EventType = { CLICK: 'click' }; }
class Label { constructor() { this.string = ''; } }
class Sprite { constructor() { this.spriteFrame = null; this.color = null; } }
class Layout { updateLayout() {} }
class Color { static WHITE = new Color(); constructor() {} }
class Node {
    static EventType = { TOUCH_END: 'touch-end', MOUSE_UP: 'mouse-up' };
    constructor(name) { this.name = name; this.active = true; this.isValid = true; this.children = []; this.parts = new Map(); this.events = new Map(); this.parent = null; }
    addChild(child) { child.parent = this; this.children.push(child); }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
    getComponent(Type) { return this.parts.get(Type) ?? null; }
    on(type, listener) { this.events.set(type, [...(this.events.get(type) ?? []), listener]); }
    off(type, listener) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== listener)); }
    emit(type) { for (const listener of [...(this.events.get(type) ?? [])]) listener(); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
    destroy() { this.isValid = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
}
const add = (root, path, Type) => {
    let node = root;
    for (const name of path.split('/')) {
        let child = node.getChildByName(name);
        if (!child) { child = new Node(name); node.addChild(child); }
        node = child;
    }
    if (Type) node.addComponent(Type);
    return node;
};
function clone(node) {
    const result = new Node(node.name); result.active = node.active;
    for (const [Type, value] of node.parts) { const copy = result.addComponent(Type); Object.assign(copy, value); copy.node = result; }
    for (const child of node.children) result.addChild(clone(child));
    return result;
}
function tree() {
    const root = new Node('NumKey');
    add(root, 'Popup/Title', Label); add(root, 'Popup/Btn_Close', Button);
    add(root, 'Keypad/Btn_Confirm', Button); add(root, 'Keypad/Display', Sprite); add(root, 'Keypad/Display/Value', Label);
    for (let digit = 0; digit <= 9; digit += 1) add(root, `Keypad/Keys/Btn_${digit}`, Button);
    add(root, 'Keypad/Keys/Btn_Delete', Button); add(root, 'Keypad/Keys/Btn_Dot', Button);
    add(root, 'Head/AvatarClip/Mask/Icon_Avatar', Sprite); add(root, 'Head/Lb_Id', Label); add(root, 'Head/Lb_Name', Label);
    add(root, 'Give/Btn_GiftDetail', Button); add(root, 'Give/Display', Sprite); add(root, 'Give/Display/Value', Label);
    add(root, 'GiftList/Popup/Btn_Close', Button);
    const content = add(root, 'GiftList/View/Content', Layout), template = add(root, 'GiftList/View/Dome');
    add(template, 'Bg_0'); add(template, 'Bg_1');
    for (const party of ['Sender', 'Recipient']) {
        add(template, `History/${party}/Player/Lb_Id`, Label); add(template, `History/${party}/Player/Lb_Name`, Label);
        add(template, `History/${party}/Player/Head/AvatarClip/Mask/Icon_Avatar`, Sprite);
    }
    add(template, 'History/Amount/NumAdd', Label); add(template, 'History/Amount/NumDecrease', Label); add(template, 'History/Time', Label);
    return { root, content, template };
}
function compile(avatarFrame = async id => `avatar-${id}`) {
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const module = { exports: {} };
    const dependencies = {
        cc: { Button, Color, instantiate: clone, Label, Layout, Node, Prefab: class {}, Sprite },
        './CommonPrefabRegistry': { COMMON_ASSET_BUNDLE: 'common', NUM_KEY_ASSET: 'Prefab/NumKey' },
        './NumKeyDotBridge': { NumKeyDotBridge: class {}, NUM_KEY_DECIMAL_EVENT: 'decimal' },
        '../../UI/PlayerAvatarService': { PlayerAvatarService: { frame: avatarFrame } },
    };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`)(name => dependencies[name], module, module.exports);
    return module.exports.NumKeyService;
}
function compileClubAvatar() {
    const output = ts.transpileModule(clubAvatarSource, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`)(() => ({}), module, module.exports);
    return module.exports.resolveClubInviteAvatar;
}
const wait = () => new Promise(resolve => setTimeout(resolve, 5));

test('gift NumKey switches the authored recipient and quantity fields on pointer input', () => {
    const Service = compile();
    const sample = tree(); let recipient = '', quantity = '';
    const handle = new Service().attach(sample.root, { close() {}, confirm() {} }, {
        digitCount: 12, maxDigits: 12, value: () => recipient, setValue: value => { recipient = value; },
        alternate: {
            nodePath: 'Give/Display', valuePath: 'Give/Display/Value', digitCount: 8, maxDigits: 8,
            value: () => quantity, setValue: value => { quantity = value; },
        },
    }, { title: '赠送房卡' }, false, { mode: 'gift-room-card', lookupPlayer: false });
    const keys = sample.root.getChildByName('Keypad').getChildByName('Keys');
    const primary = sample.root.getChildByName('Keypad').getChildByName('Display');
    const alternate = sample.root.getChildByName('Give').getChildByName('Display');
    assert.equal(primary.getComponent(Sprite).color, Color.WHITE, 'recipient starts active white');
    assert.notEqual(alternate.getComponent(Sprite).color, Color.WHITE, 'quantity starts inactive gray');
    keys.getChildByName('Btn_1').emit(Button.EventType.CLICK);
    assert.equal(recipient, '1'); assert.equal(quantity, '');
    alternate.emit(Node.EventType.TOUCH_END);
    assert.notEqual(primary.getComponent(Sprite).color, Color.WHITE, 'recipient becomes inactive gray');
    assert.equal(alternate.getComponent(Sprite).color, Color.WHITE, 'quantity becomes active white');
    keys.getChildByName('Btn_2').emit(Button.EventType.CLICK);
    keys.getChildByName('Btn_3').emit(Button.EventType.CLICK);
    keys.getChildByName('Btn_Delete').emit(Button.EventType.CLICK);
    assert.equal(recipient, '1'); assert.equal(quantity, '2');
    primary.emit(Node.EventType.MOUSE_UP);
    assert.equal(primary.getComponent(Sprite).color, Color.WHITE, 'mouse-up restores recipient focus');
    assert.notEqual(alternate.getComponent(Sprite).color, Color.WHITE, 'quantity becomes inactive gray');
    keys.getChildByName('Btn_Delete').emit(Button.EventType.CLICK);
    assert.equal(recipient, ''); assert.equal(quantity, '2');
    handle.dispose();
    for (const field of [primary, alternate]) {
        assert.equal(field.listenerCount(Node.EventType.TOUCH_END), 0);
        assert.equal(field.listenerCount(Node.EventType.MOUSE_UP), 0);
    }
    for (let digit = 0; digit <= 9; digit += 1) assert.equal(keys.getChildByName(`Btn_${digit}`).listenerCount(Button.EventType.CLICK), 0);
    assert.equal(keys.getChildByName('Btn_Delete').listenerCount(Button.EventType.CLICK), 0);
});

test('NumKey mode gates Give and resolves only the current authoritative player', async () => {
    const Service = compile();
    const plain = tree(); let plainValue = '';
    const plainHandle = new Service().attach(plain.root, { close() {}, confirm() {} },
        { digitCount: 12, maxDigits: 12, value: () => plainValue, setValue: value => { plainValue = value; } },
        { title: '普通' });
    assert.equal(plain.root.getChildByName('Give').active, false);
    assert.equal(plain.root.getChildByName('Head').active, false);
    plainHandle.dispose();

    for (const [mode, giveVisible] of [['gift-points', true], ['invite-player', false]]) {
        const sample = tree(); let sampleValue = '';
        const sampleHandle = new Service().attach(sample.root, { close() {}, confirm() {} },
            { digitCount: 12, maxDigits: 12, value: () => sampleValue, setValue: next => { sampleValue = next; } },
            { title: mode }, false, { mode, debounceMs: 0, playerIdMinDigits: 1,
                resolvePlayer: async displayId => ({ displayId, nickname: `玩家${displayId}` }) });
        assert.equal(sample.root.getChildByName('Give').active, giveVisible, `${mode} Give visibility`);
        sample.root.getChildByName('Keypad').getChildByName('Keys').getChildByName('Btn_1').emit(Button.EventType.CLICK);
        await wait();
        assert.equal(sample.root.getChildByName('Head').active, true, `${mode} resolves player`);
        sampleHandle.dispose();
    }

    const gift = tree(); let value = ''; const pending = new Map(), resolvedCalls = new Map();
    const resolvePlayer = publicId => {
        resolvedCalls.set(publicId, (resolvedCalls.get(publicId) ?? 0) + 1);
        if (['101', '102'].includes(publicId)) return Promise.resolve({ displayId: publicId, nickname: `玩家${publicId}` });
        return new Promise((resolve, reject) => pending.set(publicId, { resolve, reject }));
    };
    const handle = new Service().attach(gift.root, { close() {}, confirm() {} },
        { digitCount: 12, maxDigits: 12, value: () => value, setValue: next => { value = next; } },
        { title: '赠送房卡' }, false, { mode: 'gift-room-card', debounceMs: 0, playerIdMinDigits: 1, resolvePlayer,
            loadGiftHistory: async () => [
                { sequence: 1, senderId: '101', recipientId: '102', quantity: 8, direction: 'OUT', createdAt: 't1' },
                { sequence: 2, senderId: '102', recipientId: '101', quantity: 3, direction: 'IN', createdAt: 't2' },
            ] });
    const give = gift.root.getChildByName('Give'), head = gift.root.getChildByName('Head');
    assert.equal(give.active, true); assert.equal(head.active, false);
    gift.root.getChildByName('Keypad').getChildByName('Keys').getChildByName('Btn_1').emit(Button.EventType.CLICK);
    await wait();
    gift.root.getChildByName('Keypad').getChildByName('Keys').getChildByName('Btn_2').emit(Button.EventType.CLICK);
    await wait();
    pending.get('1').resolve({ displayId: '1', nickname: '旧玩家' }); await wait();
    assert.equal(head.active, false, 'late lookup cannot reveal stale player');
    pending.get('12').resolve({ displayId: '12', nickname: '当前玩家' }); await wait();
    assert.equal(head.active, true); assert.equal(head.getChildByName('Lb_Id').getComponent(Label).string, '12');
    gift.root.getChildByName('Keypad').getChildByName('Keys').getChildByName('Btn_Delete').emit(Button.EventType.CLICK);
    assert.equal(head.active, false, 'editing hides confirmed player immediately');
    await wait(); pending.get('1').reject(new Error('not found')); await wait();
    assert.equal(head.active, false, 'invalid or failed lookup stays hidden');

    give.getChildByName('Btn_GiftDetail').emit(Button.EventType.CLICK); await wait(); await wait();
    const list = gift.root.getChildByName('GiftList'); assert.equal(list.active, true);
    const rows = gift.content.children.filter(child => child.name.startsWith('GiftHistory_'));
    assert.equal(rows.length, 2);
    assert.equal(resolvedCalls.get('101'), 1); assert.equal(resolvedCalls.get('102'), 1);
    assert.equal(rows[0].getChildByName('Bg_0').active, true); assert.equal(rows[0].getChildByName('Bg_1').active, false);
    assert.equal(rows[1].getChildByName('Bg_0').active, false); assert.equal(rows[1].getChildByName('Bg_1').active, true);
    list.getChildByName('Popup').getChildByName('Btn_Close').emit(Button.EventType.CLICK);
    assert.equal(list.active, false);
    handle.dispose();
    assert.equal(give.getChildByName('Btn_GiftDetail').listenerCount(Button.EventType.CLICK), 0);
    assert.equal(head.active, false);
});

test('closing, reopening and disposing GiftList reject late avatar commits', async () => {
    const avatars = [];
    const Service = compile(id => new Promise(resolve => avatars.push({ id, resolve })));
    const sample = tree(); let value = '';
    const handle = new Service().attach(sample.root, { close() {}, confirm() {} },
        { digitCount: 12, maxDigits: 12, value: () => value, setValue: next => { value = next; } },
        { title: '赠送房卡' }, false, {
            mode: 'gift-room-card', resolvePlayer: async displayId => ({ displayId, nickname: displayId, avatar: { url: `/${displayId}` } }),
            loadGiftHistory: async () => [{ sequence: 1, senderId: '101', recipientId: '102', quantity: 1, direction: 'OUT', createdAt: 't' }],
        });
    const list = sample.root.getChildByName('GiftList');
    const detail = sample.root.getChildByName('Give').getChildByName('Btn_GiftDetail');
    detail.emit(Button.EventType.CLICK); await wait(); await wait();
    const oldRow = sample.content.children.find(child => child.name === 'GiftHistory_1');
    const oldAvatar = oldRow.getChildByName('History').getChildByName('Sender').getChildByName('Player')
        .getChildByName('Head').getChildByName('AvatarClip').getChildByName('Mask').getChildByName('Icon_Avatar').getComponent(Sprite);
    list.getChildByName('Popup').getChildByName('Btn_Close').emit(Button.EventType.CLICK);
    avatars[0].resolve('late-after-close'); await wait();
    assert.equal(oldAvatar.spriteFrame, null, 'closed list rejects a late avatar');

    detail.emit(Button.EventType.CLICK); await wait(); await wait();
    const reopenedRow = sample.content.children.find(child => child.name === 'GiftHistory_1');
    const reopenedAvatar = reopenedRow.getChildByName('History').getChildByName('Sender').getChildByName('Player')
        .getChildByName('Head').getChildByName('AvatarClip').getChildByName('Mask').getChildByName('Icon_Avatar').getComponent(Sprite);
    detail.emit(Button.EventType.CLICK); await wait(); await wait();
    avatars[2].resolve('late-after-double-open'); await wait();
    assert.equal(reopenedAvatar.spriteFrame, null, 'superseded opening rejects a late avatar');
    handle.dispose();
    avatars.at(-1).resolve('late-after-dispose'); await wait();
    const currentRow = sample.content.children.find(child => child.name === 'GiftHistory_1');
    const currentAvatar = currentRow.getChildByName('History').getChildByName('Sender').getChildByName('Player')
        .getChildByName('Head').getChildByName('AvatarClip').getChildByName('Mask').getChildByName('Icon_Avatar').getComponent(Sprite);
    assert.equal(currentAvatar.spriteFrame, null, 'disposed NumKey rejects a late avatar');
});

test('club invitation injects the public-display-id resolver while preserving the invite command', () => {
    assert.match(formManagerSource, /registerNumericNumKeyContext\(formName: string, fieldName: string/);
    assert.match(formManagerSource, /numericContexts\.get\(`\$\{form\.name\}\/\$\{edit\.node\.name\}`\)/);
    assert.match(clubSource, /registerNumericNumKeyContext\('UIYaoQing', 'EditBox'/);
    assert.match(clubSource, /mode: 'invite-player'/);
    assert.match(clubSource, /String\(player\.displayId \?\? ''\) !== displayId/);
    assert.doesNotMatch(clubSource, /resolveClubInviteAvatar\([\s\S]{0,160}player\.accountId/,
        'internal account ID is never considered an avatar asset ID');
    assert.match(clubSource, /'club\.CClubFindPIDAdd'/);
    assert.match(clubSource, /const pid = Number\(value\)/,
        'invite command must retain the typed public display ID instead of response account pid');
    assert.match(lobbySource, /new ProfileGateway\(this\.socialApi!\)\.avatar\(assetId\)/,
        'numeric avatar assets must cross the authenticated media gateway');
});

test('club invitation avatar accepts only public URLs or authenticated positive asset IDs', () => {
    const resolve = compileClubAvatar();
    const calls = [];
    const authorized = assetId => {
        calls.push(assetId);
        return { url: `https://api.test/api/v2/media/assets/${assetId}/content`, headers: { Authorization: 'Bearer secret' } };
    };
    assert.deepEqual(resolve('7', authorized), {
        url: 'https://api.test/api/v2/media/assets/7/content', headers: { Authorization: 'Bearer secret' },
    });
    assert.deepEqual(calls, [7]);
    assert.deepEqual(resolve('https://cdn.test/avatar.png', authorized), { url: 'https://cdn.test/avatar.png' });
    assert.deepEqual(calls, [7], 'public HTTP avatar does not receive private authorization headers');
    for (const invalid of ['', '0', '-1', '7x', {}, Number.MAX_SAFE_INTEGER + 1]) {
        assert.equal(resolve(invalid, authorized), null);
    }
    assert.deepEqual(calls, [7], 'invalid values and account-like objects never become media asset IDs');
});
