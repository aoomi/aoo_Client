import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);

class Button {}
class Toggle {}
class Label {}
class Color { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } }
class UITransform {}
class Node {
    constructor(name, active = true, transform = false) {
        this.name = name;
        this.active = active;
        this.children = [];
        this.parent = null;
        this.transform = transform;
    }
    addChild(child) { child.parent = this; this.children.push(child); }
    getComponent(type) { return type === UITransform && this.transform ? {} : null; }
    getPathInHierarchy() { return `${this.parent ? `${this.parent.getPathInHierarchy()}/` : ''}${this.name}`; }
}

const transpiled = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
assert.equal(transpiled.diagnostics?.length ?? 0, 0);
const module = { exports: {} };
const catalog = {
    pdk: { gameId: 1, displayName: '跑得快', category: 'POKER' },
    niuniu: { gameId: 2, displayName: '全国牛牛' },
    chengdu2001: { gameId: 2001, displayName: '成都跑得快', category: 'POKER' },
    quanguo2998: { gameId: 5, displayName: '全国牛牛', category: 'POKER' },
};
const canonicalBindings = [
    { gameId: 5, gameCode: 'quanguo2998', family: 'poker:betting', playVersion: 'cn298-v1.0.0' },
    { gameId: 2001, gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' },
];
const fakeRequire = (name) => {
    if (name === 'cc') return { Button, Color, Label, Node, Toggle, UITransform };
    if (name.endsWith('CatalogFamilyBindings')) return { CATALOG_GAME_METADATA: catalog };
    if (name.endsWith('CanonicalRuntimeMetadataBindings')) return {
        CANONICAL_RUNTIME_METADATA_BINDINGS: canonicalBindings,
        CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256: 'fixture-manifest',
        CANONICAL_RUNTIME_METADATA_RELEASE_EDITION: 'fixture-edition',
    };
    if (name.endsWith('CanonicalIdentityRuntimeGate')) return {
        requireCanonicalIdentityProjection: (_manifest, _edition, binding) => ({ client: binding }),
    };
    return {};
};
vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports)`, {
    require: fakeRequire, module, console, globalThis,
});
const Main = module.exports.LegacyClubMainController;
const requireCanonicalClubRoomProjection = module.exports.requireCanonicalClubRoomProjection;

const pdk = { roomKey: 0, configId: 101, tagId: 11, gameCode: 'pdk', gameId: 1, roomName: '跑得快1分' };
const niuniu = { roomKey: 0, configId: 202, tagId: 22, gameCode: 'niuniu', gameId: 2, roomName: '全国牛牛1分' };
const clubDeskPrefab = JSON.parse(readFileSync(new URL('../../assets/Club/Prefab/ClubDesk.prefab', import.meta.url), 'utf8'));
const buildClubDeskRoot = () => {
    const build = (id) => {
        const sourceNode = clubDeskPrefab[id];
        const transform = sourceNode._components.some(({ __id__ }) => clubDeskPrefab[__id__]?.__type__ === 'cc.UITransform');
        const node = new Node(sourceNode._name, sourceNode._active, transform);
        for (const child of sourceNode._children) node.addChild(build(child.__id__));
        return node;
    };
    return build(clubDeskPrefab[0].data.__id__);
};

test('roomKey zero is a placeholder and cannot collapse two configured template desks', () => {
    const controller = Object.create(Main.prototype);
    controller.resolveCatalogGameCode = (room) => room.gameCode;
    controller.roomDisplayName = (room) => room.roomName;
    const normalized = controller.templateRoomArray([pdk, niuniu]);
    assert.deepEqual(normalized.map((room) => room.roomKey), [101, 202]);
    assert.deepEqual(normalized.map((room) => controller.templateDeskIdentity(room)), ['101', '202']);
});

test('All renders both templates while each play filter renders exactly one', () => {
    const controller = Object.create(Main.prototype);
    controller.rooms = [pdk, niuniu];
    controller.selectedGameFilter = '';
    controller.gameFilterKey = (room) => room.gameCode;
    controller.sameRoomTemplate = (room, selected) => room.configId === selected.configId;
    controller.selectedRoomFilter = pdk;
    let tabRenders = 0;
    let deskRenders = 0;
    controller.renderRoomTabs = () => { tabRenders += 1; };
    controller.renderRooms = () => { deskRenders += 1; };

    assert.equal(controller.roomsForCurrentFilter().length, 1);
    controller.showAllRoomsForSelectedGame();
    assert.equal(controller.selectedRoomFilter, null);
    assert.equal(controller.roomsForCurrentFilter().length, 2);
    assert.deepEqual([tabRenders, deskRenders], [1, 1]);
    controller.selectedRoomFilter = niuniu;
    assert.deepEqual(controller.roomsForCurrentFilter(), [niuniu]);
});

test('All selected visual replaces the prior play selected visual', () => {
    const controller = Object.create(Main.prototype);
    const makeTab = (name) => {
        const children = new Map([
            ['NoSelect', { active: false }],
            ['YesSelect', { active: true }],
            ['Label', { getComponent: (type) => type === Label ? { color: null } : null }],
        ]);
        const toggle = { isChecked: false };
        return {
            name,
            children,
            toggle,
            getChildByName: (childName) => children.get(childName) ?? null,
            getComponent: (type) => type === Toggle ? toggle : null,
        };
    };
    const all = makeTab('Btn_Play');
    const prior = makeTab('Btn_Play_pdk');
    controller.setTabSelected(prior, false);
    controller.setTabSelected(all, true);
    assert.equal(all.children.get('NoSelect').active, false);
    assert.equal(all.children.get('YesSelect').active, true);
    assert.equal(all.toggle.isChecked, true);
    assert.equal(prior.children.get('NoSelect').active, true);
    assert.equal(prior.children.get('YesSelect').active, false);
    assert.equal(prior.toggle.isChecked, false);
});

test('current ClubDesk renders Niuniu from its authoritative maxPlayers rule', () => {
    catalog.quanguo2998 = { gameId: 5, displayName: '全国牛牛', category: 'POKER' };
    const controller = Object.create(Main.prototype);
    controller.resolveCatalogGameCode = (room) => room.gameCode;
    const [normalized] = controller.templateRoomArray([{
        roomKey: 0,
        configId: 202,
        gameCode: 'quanguo2998',
        playerNum: 0,
        size: 0,
        playerCount: 0,
        renshu: 0,
        rules: JSON.stringify({ gameCode: 'quanguo2998', maxPlayers: 8, startPlayers: 2 }),
    }]);
    assert.equal(normalized.playerNum, 8);
    const root = buildClubDeskRoot();
    assert.equal(controller.selectClubDeskVariant(root, normalized), true);
    const long = root.children.find((node) => node.name === 'Long');
    const players = long.children.find((node) => node.name === 'Players_8');
    assert.equal(long.active, true);
    assert.equal(players.active, true);
});

test('Niuniu maxPlayers 10 activates the authored Players_10 layout', () => {
    const controller = Object.create(Main.prototype);
    controller.resolveCatalogGameCode = (room) => room.gameCode;
    const [normalized] = controller.templateRoomArray([{
        configId: 203,
        gameCode: 'quanguo2998',
        playerNum: -1,
        size: Number.NaN,
        playerCount: '',
        rules: { maxPlayers: 10 },
    }]);
    assert.equal(normalized.playerNum, 10);
    const root = buildClubDeskRoot();
    assert.equal(controller.selectClubDeskVariant(root, normalized), true);
    assert.equal(root.children.find((node) => node.name === 'Long')
        .children.find((node) => node.name === 'Players_10').active, true);
});

test('invalid player counts fail closed while a normal four-player PDK desk still renders', () => {
    const controller = Object.create(Main.prototype);
    controller.resolveCatalogGameCode = (room) => room.gameCode;
    const [invalid] = controller.templateRoomArray([{
        configId: 204,
        gameCode: 'quanguo2998',
        playerNum: 0,
        size: -2,
        playerCount: 'NaN',
        rules: { maxPlayers: 0 },
    }]);
    assert.equal(invalid.playerNum, 0);
    assert.equal(controller.selectClubDeskVariant(buildClubDeskRoot(), invalid), false);
    const [normalPdk] = controller.templateRoomArray([{
        configId: 101,
        gameCode: 'pdk',
        playerNum: 4,
    }]);
    assert.equal(normalPdk.playerNum, 4);
    const pdkRoot = buildClubDeskRoot();
    assert.equal(controller.selectClubDeskVariant(pdkRoot, normalPdk), true);
    assert.equal(pdkRoot.children.find((node) => node.name === 'Round')
        .children.find((node) => node.name === 'Players_4').active, true);
});

test('PDK and Niuniu template identities are completed from the exact canonical pair before Hall entry', () => {
    const controller = Object.create(Main.prototype);
    const templates = controller.templateRoomArray([
        { roomKey: 0, configId: 101, gameCode: 'chengdu2001', playerNum: 4 },
        { roomKey: 0, configId: 202, gameCode: 'quanguo2998', rules: { maxPlayers: 8 } },
    ]);
    assert.deepEqual(templates.map(({ roomKey }) => roomKey), [101, 202],
        'placeholder roomKey=0 must never cross the Hall template boundary');
    assert.deepEqual(templates.map(({ gameId, gameCode, family, playVersion }) =>
        ({ gameId, gameCode, family, playVersion })), [
        { gameId: 2001, gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' },
        { gameId: 5, gameCode: 'quanguo2998', family: 'poker:betting', playVersion: 'cn298-v1.0.0' },
    ]);
    assert.equal(requireCanonicalClubRoomProjection(templates[0]).client.gameCode, 'chengdu2001');
    assert.equal(requireCanonicalClubRoomProjection(templates[1]).client.gameCode, 'quanguo2998');
});

test('an explicit template identity mismatch remains fail closed and entity joins stay strict', () => {
    const controller = Object.create(Main.prototype);
    const [mismatch] = controller.templateRoomArray([{
        configId: 202,
        gameCode: 'quanguo2998',
        family: 'poker:pao-de-kuai',
        playVersion: 'cn298-v1.0.0',
        rules: { maxPlayers: 8 },
    }]);
    assert.throws(() => requireCanonicalClubRoomProjection(mismatch), /房间身份合同缺失或不匹配/);
    assert.equal(requireCanonicalClubRoomProjection({
        roomId: 635679,
        roomKey: 635679,
        gameId: 5,
        gameCode: 'quanguo2998',
        family: 'poker:betting',
        playVersion: 'cn298-v1.0.0',
    }).client.gameCode, 'quanguo2998');
    assert.throws(() => requireCanonicalClubRoomProjection({
        roomId: 635679,
        roomKey: 635679,
        gameId: 5,
        gameCode: 'quanguo2998',
        family: 'poker:betting',
        playVersion: '',
    }), /房间身份合同缺失或不匹配/);
});

test('rendered PDK and Niuniu template desk clicks emit config identity, while an entity keeps its room id', () => {
    const controller = Object.create(Main.prototype);
    controller.club = { id: 77, unionId: 0 };
    controller.roomGameCode = (room) => room.gameCode.toUpperCase();
    controller.isWaitingEntry = () => false;
    controller.saveQuickJoinSelection = () => {};
    controller.refreshQuickJoinLabel = () => {};
    const emitted = [];
    const messages = [];
    controller.mainNode = { emit: (event, payload) => emitted.push({ event, payload }) };
    controller.forms = { show: (...args) => messages.push(args) };
    const templates = controller.templateRoomArray([
        { roomKey: 0, configId: 101, tagId: 11, gameCode: 'chengdu2001', playerNum: 4 },
        { roomKey: 0, configId: 202, tagId: 22, gameCode: 'quanguo2998', rules: { maxPlayers: 8 } },
    ]);
    assert.equal(controller.emitClubDeskEntry(templates[0]), true);
    assert.equal(controller.emitClubDeskEntry(templates[1]), true);
    assert.deepEqual(emitted.map(({ event, payload }) => ({
        event,
        roomKey: payload.roomKey,
        roomId: payload.roomId,
        configId: payload.configId,
        tagId: payload.tagId,
        gameId: payload.gameId,
        gameCode: payload.gameCode,
        identityCode: payload.canonicalIdentity.gameCode,
    })), [
        { event: 'legacy-club-join-room', roomKey: 101, roomId: undefined, configId: 101, tagId: 11,
            gameId: 2001, gameCode: 'chengdu2001', identityCode: 'chengdu2001' },
        { event: 'legacy-club-join-room', roomKey: 202, roomId: undefined, configId: 202, tagId: 22,
            gameId: 5, gameCode: 'quanguo2998', identityCode: 'quanguo2998' },
    ]);
    const entity = { ...templates[1], roomId: 635679, roomKey: 635679 };
    assert.equal(controller.emitClubDeskEntry(entity), true);
    assert.equal(emitted.at(-1).payload.roomId, 635679);
    assert.equal(emitted.at(-1).payload.roomKey, 635679);
    const mismatch = { ...templates[1], family: 'poker:pao-de-kuai' };
    assert.equal(controller.emitClubDeskEntry(mismatch), false);
    assert.equal(emitted.length, 3, 'mismatched identity must never cross the Hall event boundary');
    assert.match(messages.at(-1).at(-1), /房间身份合同缺失或不匹配/);
});

test('explicit gameId and code conflicts are preserved and never emitted', () => {
    const controller = Object.create(Main.prototype);
    controller.club = { id: 77, unionId: 0 };
    controller.roomGameCode = (room) => String(room.gameCode ?? room.game_code ?? '').toUpperCase();
    controller.isWaitingEntry = () => false;
    controller.saveQuickJoinSelection = () => {};
    controller.refreshQuickJoinLabel = () => {};
    const emitted = [];
    controller.mainNode = { emit: (...args) => emitted.push(args) };
    controller.forms = { show: () => {} };
    const [idMismatch] = controller.templateRoomArray([{
        configId: 301,
        gameId: 2001,
        gameCode: 'quanguo2998',
        rules: { maxPlayers: 8 },
    }]);
    assert.equal(idMismatch.gameId, 2001, 'explicit gameId must never be overwritten by catalog lookup');
    assert.equal(idMismatch.gameCode, 'quanguo2998');
    assert.equal(controller.emitClubDeskEntry(idMismatch), false);
    const [codeMismatch] = controller.templateRoomArray([{
        configId: 302,
        gameId: 5,
        gameCode: 'quanguo2998',
        game_code: 'chengdu2001',
        rules: { maxPlayers: 8 },
    }]);
    assert.equal(codeMismatch.gameCode, 'quanguo2998');
    assert.equal(codeMismatch.game_code, 'chengdu2001');
    assert.equal(controller.emitClubDeskEntry(codeMismatch), false);
    assert.equal(emitted.length, 0);
});

test('template identity completes only the genuinely missing id or uniquely reversible code', () => {
    const controller = Object.create(Main.prototype);
    const [missingRuntimeFields, missingId, missingCode] = controller.templateRoomArray([
        { configId: 401, gameId: 5, gameCode: 'quanguo2998', rules: { maxPlayers: 8 } },
        { configId: 402, gameCode: 'quanguo2998', rules: { maxPlayers: 8 } },
        { configId: 403, gameId: 2001, playerNum: 4 },
    ]);
    assert.deepEqual({
        gameId: missingRuntimeFields.gameId,
        gameCode: missingRuntimeFields.gameCode,
        family: missingRuntimeFields.family,
        playVersion: missingRuntimeFields.playVersion,
    }, { gameId: 5, gameCode: 'quanguo2998', family: 'poker:betting', playVersion: 'cn298-v1.0.0' });
    assert.equal(missingId.gameId, 5);
    assert.equal(missingId.gameCode, 'quanguo2998');
    assert.equal(missingCode.gameId, 2001);
    assert.equal(missingCode.gameCode, 'chengdu2001');

    catalog.chengdu2001Alias = { gameId: 2001, displayName: '重复编号', category: 'POKER' };
    try {
        const [ambiguous] = controller.templateRoomArray([{ configId: 404, gameId: 2001, playerNum: 4 }]);
        assert.equal(ambiguous.gameId, 2001);
        assert.equal(ambiguous.gameCode, undefined);
        assert.throws(() => requireCanonicalClubRoomProjection(ambiguous), /房间身份合同缺失或不匹配/);
    } finally {
        delete catalog.chengdu2001Alias;
    }
});

test('the live Hall room-card policy blocker is reported accurately without weakening identity gates', () => {
    const lobby = readFileSync(new URL('../../assets/Lobby/Code/LobbyScreenController.ts', import.meta.url), 'utf8');
    assert.match(lobby, /import \{ roomEntryFailureMessage \} from '\.\/RoomEntryFailureMessage'/);
    assert.match(lobby, /return roomEntryFailureMessage\(reason\)/);
    assert.match(source, /requireCanonicalClubRoomProjection\(room\)/);
    assert.match(source, /this\.emitClubDeskEntry\(room\)/);
});
