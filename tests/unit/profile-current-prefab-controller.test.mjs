import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/Modules/Profile/Code/ProfileController.ts'), 'utf8');
const gateway = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/Profile/ProfileGateway.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts'), 'utf8');
const lobbyScreen = fs.readFileSync(path.join(root, 'assets/Lobby/Code/LobbyScreenController.ts'), 'utf8');
const identity = fs.readFileSync(path.join(root, 'assets/Modules/Profile/Code/IdentityController.ts'), 'utf8');
const identityClient = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/Identity/IdentityVerificationClient.ts'), 'utf8');
const nativeMap = fs.readFileSync(path.join(root, 'assets/Common/Config/NativeMaps/prefab-path-map.json'), 'utf8');
const popupScript = fs.readFileSync(path.join(root, 'scripts/ensure-popup-mask-buttons.mjs'), 'utf8');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Modules/Profile/Prefab/Profile.prefab'), 'utf8'));
const prefabNodes = prefab.filter(value => value?.__type__ === 'cc.Node');

function prefabNodeAt(value) {
    return value.split('/').reduce((parent, name, index) => {
        if (index === 0) return prefabNodes.find(node => node._name === name && !node._parent) ?? null;
        return parent?._children.map(reference => prefab[reference.__id__]).find(node => node?._name === name) ?? null;
    }, null);
}
function prefabComponent(value, type) {
    return value?._components.map(reference => prefab[reference.__id__]).find(component => component?.__type__ === type) ?? null;
}

test('current Profile prefab contract contains only the current profile fields and actions', () => {
    assert.ok(prefabNodeAt('Profile/Popup/Btn_Close'));
    assert.ok(prefabComponent(prefabNodeAt('Profile/Mask'), 'cc.Button'));
    assert.ok(prefabComponent(prefabNodeAt('Profile/Info/Btn_Save'), 'cc.Button'));
    assert.ok(prefabComponent(prefabNodeAt('Profile/Info/Name/EditBox'), 'cc.EditBox'));
    for (const value of ['Profile/Info/ID/Label', 'Profile/Info/IP/Label', 'Profile/Info/GPS/Label']) {
        assert.ok(prefabComponent(prefabNodeAt(value), 'cc.Label'), value);
    }
    assert.ok(prefabComponent(prefabNodeAt('Profile/Info/Head/icon'), 'cc.Sprite'));
    for (const removed of ['Gender', 'Sex', 'Diamond', 'Gold', 'Assets', 'Btn_Copy', 'Copy']) {
        assert.equal(prefabNodes.some(node => node._name === removed), false, `${removed} is not current Profile UI`);
    }
    assert.doesNotMatch(gateway, /region\??:/, 'gameplay region is not a player-profile patch field');
    assert.match(gateway, /authorizedResource\(`\/api\/v2\/media\/assets\/\$\{assetId\}\/content`\)/,
        'avatarAssetId resolves through the authenticated media route');
    assert.match(lobbyScreen, /publicDisplayId: \(\) => String\(this\.role\.playerId\)/,
        'Profile receives the exact public id already displayed by the lobby');
    assert.match(lobbyScreen, /avatarUrl: \(\) => this\.role\.headImageUrl/,
        'Profile receives the lobby current authoritative avatar URL');
});

test('retired RealName prefab has no runtime registration or dead Lobby action', () => {
    const runtime = [registry, lobbyScreen, identity, identityClient, nativeMap, popupScript].join('\n');
    assert.doesNotMatch(runtime, /UILobbyRealName|Prefab\/RealName|openRealName|submitRealName|real-name\/submissions/);
    assert.doesNotMatch(lobbyScreen, /case 'VerifyIdentity'/);
    assert.match(lobbyScreen, /MoreMenu', 'VerifyIdentity'\)\.active = false/,
        'the serialized legacy Lobby button is hidden without rewriting the user prefab');
    assert.match(identity, /openPhone/);
    assert.match(identityClient, /phone\/challenges/);
    assert.match(registry, /UILobbyProfile:\s*\{ bundle: 'profile-ui', asset: 'Prefab\/Profile' \}/);
});

test('Profile controller renders and saves through exact current prefab paths', async () => {
    class Component { constructor() { this.node = null; } }
    class Button extends Component { static EventType = { CLICK: 'click' }; constructor() { super(); this.interactable = true; } }
    class EditBox extends Component { constructor() { super(); this.string = ''; } }
    class Label extends Component { constructor() { super(); this.string = ''; } }
    class Sprite extends Component {}
    class Node {
        constructor(name) { this.name = name; this.parent = null; this.children = []; this.parts = new Map(); this.events = new Map(); this.isValid = true; this._eventProcessor = {}; }
        addChild(child) { child.parent = this; this.children.push(child); return child; }
        getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
        addComponent(Type) { const value = new Type(); value.node = this; this.parts.set(Type, value); return value; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        on(type, action) { this.events.set(type, [...(this.events.get(type) ?? []), action]); }
        off(type, action) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== action)); }
        emit(type, ...args) { for (const action of this.events.get(type) ?? []) action(...args); }
    }
    const avatarFrames = [];
    const cc = { Button, EditBox, isValid: value => value?.isValid !== false, Label, Node, Sprite };
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module,
        require(name) {
            if (name === 'cc') return cc;
            if (name.endsWith('/PlayerAvatarService')) return { PlayerAvatarService: { frame: async (playerId, url, headers) => { const frame = { playerId, url, headers }; avatarFrames.push(frame); return frame; } } };
            return {};
        },
        console,
    });
    const validWire = { playerId: 2634, displayId: '860532', ipAddress: '2001:db8:0:0:0:0:0:42', nickname: '玩家', avatarAssetId: 7, gender: 'FEMALE', version: 4 };
    assert.equal(module.exports.parseOwnProfile(validWire).ipAddress, validWire.ipAddress);
    assert.equal(module.exports.parseOwnProfile({ ...validWire, ipAddress: undefined }).ipAddress, '', 'missing IP is an explicit fallback state');
    assert.equal(module.exports.parseOwnProfile({ ...validWire, displayId: undefined }).displayId, '', 'old wire may omit public display id');
    assert.equal(module.exports.parseOwnProfile({ ...validWire, avatarAssetId: undefined }).avatarAssetId, null, 'old wire may omit avatar asset id');
    assert.equal(module.exports.parseOwnProfile({ ...validWire, avatarAssetId: '' }).avatarAssetId, null, 'old wire may return an empty avatar id');
    for (const ipAddress of ['::1', '2001:db8::42', '::', 'fe80::abcd:1', '::ffff:192.0.2.1']) {
        assert.equal(module.exports.parseOwnProfile({ ...validWire, ipAddress }).ipAddress, ipAddress);
    }
    for (const invalid of [
        { ...validWire, displayId: '0' },
        { ...validWire, displayId: 860532 },
        { ...validWire, ipAddress: '999.1.1.1' },
        { ...validWire, ipAddress: 'client.example' },
        { ...validWire, ipAddress: ':::1' },
        { ...validWire, ipAddress: '1:::2' },
        { ...validWire, ipAddress: '1::2::3' },
        { ...validWire, ipAddress: ':1:2:3:4:5:6:7' },
        { ...validWire, ipAddress: '1:2:3:4:5:6:7:' },
        { ...validWire, ipAddress: '1:2:3:4:5:6:7' },
        { ...validWire, ipAddress: '1:2:3:4:5:6:7:8:9' },
        { ...validWire, ipAddress: '::ffff:999.0.0.1' },
        { ...validWire, ipAddress: '::ffff:192.0.2' },
        { ...validWire, avatarAssetId: 0 },
        { ...validWire, avatarAssetId: '7' },
        { ...validWire, avatarAssetId: Number.MAX_SAFE_INTEGER + 1 },
    ]) assert.throws(() => module.exports.parseOwnProfile(invalid), /玩家资料响应无效/);

    const host = new Node('Host');
    const profileRoot = new Node('Profile');
    const add = (parent, name, Type) => { const node = parent.addChild(new Node(name)); if (Type) node.addComponent(Type); return node; };
    const mask = add(profileRoot, 'Mask', Button);
    const popup = add(profileRoot, 'Popup'); const close = add(popup, 'Btn_Close');
    const info = add(profileRoot, 'Info'); const save = add(info, 'Btn_Save', Button);
    const name = add(info, 'Name'), editNode = add(name, 'EditBox', EditBox);
    const id = add(info, 'ID'), idLabel = add(id, 'Label', Label);
    const ip = add(info, 'IP'), ipLabel = add(ip, 'Label', Label);
    const gps = add(info, 'GPS'), gpsLabel = add(gps, 'Label', Label);
    const head = add(info, 'Head'), avatar = add(head, 'icon', Sprite);
    const form = {
        node: profileRoot,
        shown: true,
        isShown() { return this.shown; },
        find(value) { return value.split('/').reduce((node, part) => node?.getChildByName(part) ?? null, profileRoot); },
    };
    const registrations = new Map(), closed = [], emitted = [];
    let showCalls = 0, created = false;
    const forms = {
        register(value, options) { registrations.set(value, options); },
        async show(value, data) { showCalls += 1; const lifecycle = registrations.get(value).lifecycle;
            if (!created) { created = true; lifecycle.onCreate?.(form); } lifecycle.onShow?.(form, data); return form; },
        closeAfterPointer(value) { closed.push(value); form.shown = false; registrations.get(value).lifecycle.onClose?.(form); },
    };
    const initial = { playerId: 2634, displayId: '860532', ipAddress: '203.0.113.27', nickname: '初始昵称', avatarAssetId: 7, gender: 'FEMALE', version: 4 };
    const updated = { ...initial, nickname: '新昵称', avatarAssetId: null, version: 5 };
    const patches = [];
    const avatarHeaders = { Authorization: 'Bearer test' };
    let ownCalls = 0;
    let ownValue = initial;
    const api = {
        own: async () => { ownCalls += 1; return ownValue; },
        update: async patch => { patches.push(patch); return updated; },
        avatar: assetId => ({ url: `https://test.invalid/api/v2/media/assets/${assetId}/content`, headers: avatarHeaders }),
    };
    const media = { destroyCalled: false, async replaceAvatar() {}, destroy() { this.destroyCalled = true; } };
    const errors = [];
    for (const event of ['legacy-profile-loaded', 'legacy-profile-updated']) host.on(event, value => emitted.push([event, value]));
    const lobbyAvatarUrl = 'https://lobby.test/avatar/current.jpg';
    const controller = new module.exports.ProfileController(forms, host, api, media, error => errors.push(error), {
        publicDisplayId: () => '860532', avatarUrl: () => lobbyAvatarUrl,
    });
    controller.install();
    await controller.open();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(editNode.getComponent(EditBox).string, '初始昵称');
    assert.equal(idLabel.getComponent(Label).string, '860532');
    assert.equal(ipLabel.getComponent(Label).string, '203.0.113.27');
    assert.equal(gpsLabel.getComponent(Label).string, '—');
    assert.equal(avatarFrames.length, 1);
    assert.equal(avatar.getComponent(Sprite).spriteFrame.playerId, 2634);
    assert.equal(avatar.getComponent(Sprite).spriteFrame.url, 'https://test.invalid/api/v2/media/assets/7/content');
    assert.equal(avatar.getComponent(Sprite).spriteFrame.headers, avatarHeaders);
    assert.ok(close.getComponent(Button), 'current close node is made interactive without changing the prefab');

    editNode.getComponent(EditBox).string = '  新昵称  ';
    registrations.get('UILobbyProfile').lifecycle.onLegacyEvent(form, {}, save, save.getComponent(Button));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(JSON.stringify(patches), JSON.stringify([{ expectedVersion: 4, nickname: '新昵称' }]));
    assert.equal(editNode.getComponent(EditBox).string, '新昵称');
    assert.equal(avatarFrames.at(-1).url, lobbyAvatarUrl, 'missing avatarAssetId reuses the lobby authoritative avatar');
    assert.equal(save.getComponent(Button).interactable, true);
    assert.equal(errors.length, 0);
    assert.ok(emitted.some(([event, value]) => event === 'legacy-profile-updated' && value.version === 5));

    ownValue = { playerId: 2634, nickname: '旧服玩家', gender: 'UNSPECIFIED', version: 6 };
    const callsBefore = ownCalls, showsBefore = showCalls;
    const firstOpen = controller.open(), secondOpen = controller.open();
    assert.equal(firstOpen, secondOpen, 'concurrent opens share one in-flight request');
    await Promise.all([firstOpen, secondOpen]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ownCalls, callsBefore + 1);
    assert.equal(showCalls, showsBefore + 1);
    assert.equal(idLabel.getComponent(Label).string, '860532', 'old wire uses the public id already displayed by the lobby');
    assert.equal(ipLabel.getComponent(Label).string, '—');
    assert.equal(avatar.getComponent(Sprite).spriteFrame.url, lobbyAvatarUrl);
    assert.equal(errors.length, 0, 'compatible old wire does not report an invalid-profile error');

    close.emit(Button.EventType.CLICK, close.getComponent(Button));
    assert.deepEqual(closed, ['UILobbyProfile']);
    form.shown = true;
    registrations.get('UILobbyProfile').lifecycle.onLegacyEvent(form, {}, mask, mask.getComponent(Button));
    assert.deepEqual(closed, ['UILobbyProfile', 'UILobbyProfile']);
    controller.destroy();
    assert.equal(media.destroyCalled, true);

    const noPublicIdApi = { ...api, own: async () => ({ playerId: 2634, nickname: '无公开ID', gender: 'UNSPECIFIED', version: 1 }) };
    const noPublicId = new module.exports.ProfileController(forms, host, noPublicIdApi, { ...media, destroy() {} }, errors.push.bind(errors));
    noPublicId.install();
    await noPublicId.open();
    assert.equal(idLabel.getComponent(Label).string, '—', 'internal playerId is never rendered as the public id');
    noPublicId.destroy();

    let failure = new Error('旧服暂时不可用'), failureCalls = 0;
    const reported = [];
    const failing = new module.exports.ProfileController(forms, host, {
        ...api, own: async () => { failureCalls += 1; throw failure; },
    }, { ...media, destroy() {} }, error => reported.push(error));
    failing.install();
    const failedOne = failing.open(), failedTwo = failing.open();
    assert.equal(failedOne, failedTwo);
    await Promise.all([failedOne, failedTwo]);
    assert.equal(failureCalls, 1, 'concurrent failures also share one HTTP request');
    await failing.open();
    assert.equal(reported.length, 1, 'the same failure is cooled down');
    failure = new Error('登录已失效');
    await failing.open();
    assert.deepEqual(reported.map(error => error.message), ['旧服暂时不可用', '登录已失效'], 'different real failures are not swallowed');
    failing.destroy();
});
