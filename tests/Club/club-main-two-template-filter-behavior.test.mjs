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

class Button { static EventType = { CLICK: 'click' }; }
class Toggle {
    static EventType = { TOGGLE: 'toggle' };
    constructor() { this.isChecked = false; this.node = null; }
    setIsCheckedWithoutNotify(value) { this.isChecked = value; }
}
class ToggleContainer {
    constructor() { this.allowSwitchOff = true; this.node = null; }
    select(toggle) {
        for (const child of this.node.children) {
            const item = child.getComponent(Toggle);
            if (item) item.isChecked = item === toggle;
        }
        toggle.node.emit(Toggle.EventType.TOGGLE, toggle);
    }
}
class Label { constructor() { this.string = ''; this.color = null; this.node = null; } }
class Layout { updateLayout() {} }
class Color { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } }
class UITransform {}
class Widget { updateAlignment() {} }
class ScrollView {
    static EventType = { SCROLL_BEGAN: 'scroll-began', SCROLLING: 'scrolling', SCROLL_ENDED: 'scroll-ended' };
}
class Sprite { constructor() { this.node = null; this.spriteFrame = null; } }
class SpriteFrame { constructor(uuid = '') { this.uuid = uuid; } }
const tweenCallbacks = new Map();
const Tween = { stopAllByTarget(target) { tweenCallbacks.delete(target); } };
const position = (x = 0, y = 0, z = 0) => ({
    x, y, z,
    clone() { return position(this.x, this.y, this.z); },
    set(nextX, nextY, nextZ) { this.x = nextX; this.y = nextY; this.z = nextZ; return this; },
});
const tween = target => {
    let nextPosition = null; let completion = null;
    return {
        to(_duration, properties) { nextPosition = properties.position; return this; },
        call(action) { completion = action; return this; },
        start() { if (nextPosition) target.position = nextPosition; tweenCallbacks.set(target, completion); return this; },
    };
};
class Node {
    static EventType = { TOUCH_END: 'touch-end', MOUSE_UP: 'mouse-up' };
    constructor(name, active = true, transform = false) {
        this.name = name;
        this.active = active;
        this.children = [];
        this.parent = null;
        this.transform = transform;
        this.parts = new Map();
        this.events = new Map();
        this.isValid = true;
        this.position = position();
    }
    addChild(child) { child.parent = this; this.children.push(child); }
    setPosition(x, y, z) {
        this.position = typeof x === 'object' ? x : position(x, y, z);
    }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    addComponent(type) { const value = new type(); value.node = this; this.parts.set(type, value); return value; }
    getComponent(type) { return this.parts.get(type) ?? (type === UITransform && this.transform ? {} : null); }
    on(type, action) { this.events.set(type, [...(this.events.get(type) ?? []), action]); }
    off(type, action) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== action)); }
    emit(type, ...args) { for (const action of this.events.get(type) ?? []) action(...args); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
    destroy() { this.isValid = false; this.events.clear(); if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    clone() {
        const copy = new Node(this.name, this.active, this.transform);
        for (const [type, component] of this.parts) {
            const cloned = copy.addComponent(type);
            Object.assign(cloned, component, { node: copy });
        }
        for (const child of this.children) copy.addChild(child.clone());
        copy.position = position(this.position.x, this.position.y, this.position.z);
        return copy;
    }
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
    liangshan2003: { gameId: 2003, displayName: '凉山跑得快', category: 'POKER' },
    quanguo2998: { gameId: 5, displayName: '全国牛牛', category: 'POKER' },
};
const canonicalBindings = [
    { gameId: 5, gameCode: 'quanguo2998', family: 'poker:betting', playVersion: 'cn298-v1.0.0' },
    { gameId: 2001, gameCode: 'chengdu2001', family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' },
    { gameId: 2003, gameCode: 'liangshan2003', family: 'poker:pao-de-kuai', playVersion: 'liangshan2003-v1.0.0' },
];
const fakeRequire = (name) => {
    if (name === 'cc') return {
        Button, Color, instantiate: node => node.clone(), Label, Layout, Node, Toggle, ToggleContainer,
        ScrollView, Sprite, SpriteFrame, Tween, tween, UITransform, Widget,
    };
    if (name.endsWith('CatalogFamilyBindings')) return { CATALOG_GAME_METADATA: catalog };
    if (name.endsWith('CanonicalRuntimeMetadataBindings')) return {
        CANONICAL_RUNTIME_METADATA_BINDINGS: canonicalBindings,
        CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256: 'fixture-manifest',
        CANONICAL_RUNTIME_METADATA_RELEASE_EDITION: 'fixture-edition',
    };
    if (name.endsWith('CanonicalIdentityRuntimeGate')) return {
        requireCanonicalIdentityProjection: (_manifest, _edition, binding) => ({ client: binding }),
    };
    if (name.endsWith('ClubDynamicLabel')) return {
        setClubDynamicLabel: (label, _path, value) => { if (label) label.string = value; },
    };
    return {};
};
vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports)`, {
    require: fakeRequire, module, console, globalThis,
});
const Main = module.exports.LegacyClubMainController;
const requireCanonicalClubRoomProjection = module.exports.requireCanonicalClubRoomProjection;
const resolveClubDeskColorFrame = module.exports.resolveClubDeskColorFrame;
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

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

test('ClubDesk applies all four configured colors to long, round and Mahjong square desk sprites', async () => {
    const expected = {
        Long: ['1e525', '5a92c', '7769a', '29f14'],
        Round: ['fc636', '40dac', '1c107', 'fb2e2'],
        Square: ['72a6c', 'cd33b', '73a1f', '9eceb'],
    };
    for (const [shape, suffixes] of Object.entries(expected)) {
        for (let color = 0; color < 4; color += 1) {
            assert.equal(resolveClubDeskColorFrame(shape, color), `19845413-f5d5-401e-ac9d-9ce7eeb85976@${suffixes[color]}`);
            const players = new Node(`Users_${shape}`), desk = new Node('Desk');
            const sprite = desk.addComponent(Sprite); players.addChild(desk);
            const controller = Object.create(Main.prototype);
            controller.visualEpoch = 7;
            controller.loadSpriteFrameByUuid = async uuid => new SpriteFrame(uuid);
            controller.setSpriteFrame = (target, frame) => { target.spriteFrame = frame; };
            controller.applyClubDeskColor(players, shape, color);
            await new Promise(resolve => setImmediate(resolve));
            assert.equal(sprite.spriteFrame.uuid, `19845413-f5d5-401e-ac9d-9ce7eeb85976@${suffixes[color]}`);
        }
    }
    assert.equal(resolveClubDeskColorFrame('Long', -1), null);
    assert.equal(resolveClubDeskColorFrame('Round', 4), null);
});

test('late ClubDesk color load cannot overwrite a newer render epoch', async () => {
    const players = new Node('Users_6'), desk = new Node('Desk');
    const sprite = desk.addComponent(Sprite); players.addChild(desk);
    let resolveFrame;
    const controller = Object.create(Main.prototype);
    controller.visualEpoch = 3;
    controller.loadSpriteFrameByUuid = () => new Promise(resolve => { resolveFrame = resolve; });
    controller.setSpriteFrame = (target, frame) => { target.spriteFrame = frame; };
    controller.applyClubDeskColor(players, 'Long', 1);
    controller.visualEpoch = 4;
    resolveFrame(new SpriteFrame('stale'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(sprite.spriteFrame, null);
});

test('roomKey zero is a placeholder and cannot collapse two configured template desks', () => {
    const controller = Object.create(Main.prototype);
    controller.resolveCatalogGameCode = (room) => room.gameCode;
    controller.roomDisplayName = (room) => room.roomName;
    const normalized = controller.templateRoomArray([pdk, niuniu]);
    assert.deepEqual(normalized.map((room) => room.roomKey), [101, 202]);
    assert.deepEqual(normalized.map((room) => controller.templateDeskIdentity(room)), ['101', '202']);
});

test('template normalization preserves saved deskColor for ClubDesk rendering', () => {
    const controller = Object.create(Main.prototype);
    controller.isUsableTemplateKey = Main.prototype.isUsableTemplateKey;
    controller.firstNonEmptyString = Main.prototype.firstNonEmptyString;
    controller.firstPositiveInteger = Main.prototype.firstPositiveInteger;
    const normalized = controller.templateRoomArray([{ configId: 901, bRoomConfigure: {
        deskColor: 3, gameId: 5, gameCode: 'quanguo2998', playerNum: 4,
    } }]);
    assert.equal(normalized.length, 1);
    assert.equal(normalized[0].deskColor, 3);
});

test('active desks inherit color from their own template, never from another same-game desk', () => {
    const controller = Object.create(Main.prototype);
    const templates = [
        { templateCode: 'green', gameId: 5, gameIndex: 1, deskColor: 0 },
        { templateCode: 'red', gameId: 5, gameIndex: 2, deskColor: 3 },
    ];
    const [red, green, unmatched] = controller.mergeLobbyRooms(templates, [
        { roomId: 100, gameId: 5, templateCode: 'red', deskColor: 1 },
        { roomId: 101, gameId: 5, configId: 1 },
        { roomId: 102, gameId: 5, templateCode: 'other', configId: 1 },
    ]);
    assert.equal(red.deskColor, 3);
    assert.equal(green.deskColor, 0);
    assert.equal(unmatched.deskColor, undefined);
});

test('ClubDesk base score comes from the created template instead of the authored six placeholder', () => {
    const controller = Object.create(Main.prototype);
    const [room] = controller.templateRoomArray([{
        configId: 301,
        gameCode: 'chengdu2001',
        bRoomConfigure: { baseCreateRoom: { baseScore: 3, playerNum: 4 } },
    }]);
    assert.equal(room.baseScore, 3);
    assert.equal(controller.roomBaseScore(room), '3');
    assert.equal(controller.roomBaseScore({}), '', 'missing score clears the prefab placeholder instead of showing six');
    assert.match(source, /setDescendantLabel\(node, 'Ante', this\.roomBaseScore\(room\)\)/);
});

test('Liangshan PDK uses its canonical 2003 identity and waiting entry', () => {
    const controller = Object.create(Main.prototype);
    const [room] = controller.templateRoomArray([{
        configId: 302,
        gameCode: 'liangshan2003',
        playerNum: 4,
    }]);
    assert.deepEqual(JSON.parse(JSON.stringify({
        gameId: room.gameId, gameCode: room.gameCode, family: room.family, playVersion: room.playVersion,
    })), {
        gameId: 2003, gameCode: 'liangshan2003', family: 'poker:pao-de-kuai', playVersion: 'liangshan2003-v1.0.0',
    });
    controller.rooms = [room];
    assert.equal(controller.isWaitingEntry(room), true);
    assert.equal(requireCanonicalClubRoomProjection(room).client.gameCode, 'liangshan2003');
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
        const noLabel = { color: 'authored-white' };
        const yesLabel = { color: 'authored-selected' };
        const children = new Map([
            ['NoSelect', { active: false, label: noLabel }],
            ['YesSelect', { active: true, label: yesLabel }],
        ]);
        const toggle = new Toggle();
        return {
            name,
            children,
            labels: [noLabel, yesLabel],
            toggle,
            getChildByName: (childName) => children.get(childName) ?? null,
            getComponent: (type) => type === Toggle ? toggle : null,
        };
    };
    const all = makeTab('All');
    const prior = makeTab('Btn_Play_pdk');
    controller.setTabSelected(prior, false);
    controller.setTabSelected(all, true);
    assert.equal(all.children.get('NoSelect').active, false);
    assert.equal(all.children.get('YesSelect').active, true);
    assert.equal(all.toggle.isChecked, true);
    assert.equal(prior.children.get('NoSelect').active, true);
    assert.equal(prior.children.get('YesSelect').active, false);
    assert.equal(prior.toggle.isChecked, false);
    assert.deepEqual(all.labels.map(label => label.color), ['authored-white', 'authored-selected']);
    assert.deepEqual(prior.labels.map(label => label.color), ['authored-white', 'authored-selected']);
});

test('FavoriteList Dome clones stay single-select and dispose old toggle listeners on refresh', () => {
    const controller = Object.create(Main.prototype);
    const add = (parent, name, ...components) => {
        const child = new Node(name);
        parent.addChild(child);
        for (const component of components) child.addComponent(component);
        return child;
    };
    const visualTemplate = (name) => {
        const node = new Node(name);
        node.addComponent(Button);
        node.addComponent(Toggle);
        const noSelect = add(node, 'NoSelect');
        const noLabel = add(noSelect, 'Label', Label); noLabel.getComponent(Label).color = 'authored-white';
        const yesSelect = add(node, 'YesSelect');
        const yesLabel = add(yesSelect, 'Label', Label); yesLabel.getComponent(Label).color = 'authored-selected';
        return node;
    };
    const gameTabs = new Node('GameTabs');
    const favorite = add(gameTabs, 'FavoriteList');
    const scroll = add(favorite, 'ScrollView');
    const viewport = add(scroll, 'Viewport');
    viewport.addChild(visualTemplate('Dome'));
    const gameContent = add(viewport, 'Content', ToggleContainer, Layout);
    const roomTabs = new Node('RoomTabs');
    const roomView = add(roomTabs, 'View');
    const roomContent = add(roomView, 'Content', Layout);
    roomContent.addChild(visualTemplate('All'));
    const gameViewport = add(roomView, 'GameViewport');
    const roomGames = add(gameViewport, 'Games', Layout);
    roomGames.addChild(visualTemplate('Dome'));
    controller.activeForm = {};
    controller.rooms = [pdk, niuniu];
    controller.selectedGameFilter = '';
    controller.selectedRoomFilter = null;
    controller.roomFilterDisposers = [];
    controller.findMainNode = (_form, name) => name === 'GameTabs' ? gameTabs : roomTabs;
    controller.gameFilterKey = room => room.gameCode;
    controller.gameDisplayName = room => room.roomName;
    controller.roomFilterKey = room => String(room.configId);
    controller.roomDisplayName = room => room.roomName;
    controller.saveGameTabSelection = value => { controller.selectedGameFilter = value; };
    controller.renderRooms = () => {};

    controller.renderRoomTabs();
    assert.deepEqual(gameContent.children.map(node => node.name), ['Btn_Game_All', 'Btn_Game_pdk', 'Btn_Game_niuniu']);
    assert.equal(gameContent.getComponent(ToggleContainer).allowSwitchOff, false);
    const [all, pdkTab, niuniuTab] = gameContent.children;
    assert.deepEqual(gameContent.children.map(node => node.getComponent(Toggle).isChecked), [true, false, false]);
    assert.deepEqual([all.getChildByName('NoSelect').active, all.getChildByName('YesSelect').active], [false, true]);
    assert.deepEqual([pdkTab.getChildByName('NoSelect').active, pdkTab.getChildByName('YesSelect').active], [true, false]);
    assert.equal(niuniuTab.listenerCount(Toggle.EventType.TOGGLE), 1);
    assert.deepEqual(roomContent.children.map(node => node.name), ['All'], 'All stays in its fixed container');
    assert.deepEqual(roomGames.children.map(node => node.name), ['Dome', 'Btn_Play_101', 'Btn_Play_202']);

    gameContent.getComponent(ToggleContainer).select(niuniuTab.getComponent(Toggle));
    assert.equal(controller.selectedGameFilter, 'niuniu');
    assert.equal(niuniuTab.isValid, false, 'refresh destroys the previous clone');
    assert.equal(niuniuTab.listenerCount(Toggle.EventType.TOGGLE), 0, 'destroyed clones keep no selection listener');
    assert.deepEqual(gameContent.children.map(node => node.getComponent(Toggle).isChecked), [false, false, true]);
    assert.deepEqual(gameContent.children.map(node => [
        node.getChildByName('NoSelect').active,
        node.getChildByName('YesSelect').active,
    ]), [[true, false], [true, false], [false, true]]);
    assert.deepEqual(gameContent.children.map(node => [
        node.getChildByName('NoSelect').getChildByName('Label').getComponent(Label).color,
        node.getChildByName('YesSelect').getChildByName('Label').getComponent(Label).color,
    ]), [
        ['authored-white', 'authored-selected'],
        ['authored-white', 'authored-selected'],
        ['authored-white', 'authored-selected'],
    ], 'refresh and selection must preserve authored state colors');

    controller.clearRoomFilterListeners();
    assert.equal(gameContent.children.reduce((count, node) => count + node.listenerCount(Toggle.EventType.TOGGLE), 0), 0);
});

test('favorite drawer swaps authored hints only after the latest animation completes', () => {
    const controller = Object.create(Main.prototype);
    const button = new Node('Btn_Tabs');
    const select = new Node('Lab_Select'); select.active = true; button.addChild(select);
    const collapse = new Node('Lab_Collapse'); collapse.active = false; button.addChild(collapse);
    const favorite = new Node('FavoriteList'); const favoriteTransform = favorite.addComponent(UITransform); favoriteTransform.width = 250;
    const rooms = new Node('RoomTabs');
    const form = {};
    controller.activeForm = form;
    controller.favoriteTabsOpen = false;
    controller.favoriteTabsAnimationEpoch = 0;
    controller.favoriteListClosedX = 0;
    controller.closeMoreMenu = () => {};
    controller.findMainNode = (_form, name) => ({ Btn_Tabs: button, FavoriteList: favorite, RoomTabs: rooms })[name] ?? null;

    controller.setFavoriteTabsOpen(true);
    assert.deepEqual([select.active, collapse.active], [true, false], 'opening keeps the prior hint during motion');
    tweenCallbacks.get(favorite)?.();
    assert.deepEqual([select.active, collapse.active], [false, true], 'completed opening shows Lab_Collapse');

    controller.setFavoriteTabsOpen(false);
    const staleClose = tweenCallbacks.get(favorite);
    controller.setFavoriteTabsOpen(true);
    staleClose?.();
    assert.deepEqual([select.active, collapse.active], [false, true], 'a stale close cannot overwrite a newer opening');
    tweenCallbacks.get(favorite)?.();
    assert.deepEqual([select.active, collapse.active], [false, true]);

    controller.setFavoriteTabsOpen(false);
    assert.deepEqual([select.active, collapse.active], [false, true], 'closing keeps collapse visible during motion');
    tweenCallbacks.get(favorite)?.();
    assert.deepEqual([select.active, collapse.active], [true, false], 'completed closing restores Lab_Select');

    controller.setFavoriteTabsOpen(true);
    const disposedCompletion = tweenCallbacks.get(favorite);
    controller.activeForm = null;
    controller.favoriteTabsAnimationEpoch += 1;
    Tween.stopAllByTarget(favorite);
    disposedCompletion?.();
    assert.deepEqual([select.active, collapse.active], [true, false], 'disposed animation cannot mutate hints');
});

test('cached LegacyForm onShow resets completed and in-flight favorite drawers idempotently', () => {
    const controller = Object.create(Main.prototype);
    const formNode = new Node('ClubMain');
    const button = new Node('Btn_Tabs');
    const select = new Node('Lab_Select'); select.active = true; button.addChild(select);
    const collapse = new Node('Lab_Collapse'); collapse.active = false; button.addChild(collapse);
    const favorite = new Node('FavoriteList'); favorite.position = position(10, 20, 0);
    const favoriteTransform = favorite.addComponent(UITransform); favoriteTransform.width = 250;
    const rooms = new Node('RoomTabs'); rooms.position = position(30, 40, 0);
    const view = new Node('View'); rooms.addChild(view);
    const viewTransform = view.addComponent(UITransform); viewTransform.height = 100; viewTransform.anchorY = 0.5;
    const content = new Node('Content'); view.addChild(content);
    const all = new Node('All'); all.position = position(80, -23.962, 0); content.addChild(all);
    const gameViewport = new Node('GameViewport'); view.addChild(gameViewport);
    const gameViewportTransform = gameViewport.addComponent(UITransform);
    gameViewportTransform.height = 100; gameViewportTransform.anchorY = 0.5;
    const games = new Node('Games'); games.position = position(0, 0, 0); gameViewport.addChild(games);
    const dome = new Node('Dome'); dome.position = position(80, -23.962, 0);
    const domeTransform = dome.addComponent(UITransform); domeTransform.height = 50; domeTransform.anchorY = 0.5;
    games.addChild(dome);
    const form = { node: formNode };
    const named = { Btn_Tabs: button, FavoriteList: favorite, RoomTabs: rooms };
    controller.favoriteTabsAnimationEpoch = 0;
    controller.favoriteTabsOpen = false;
    controller.favoriteListClosedX = 10;
    controller.favoriteTabsClosedPositions = new WeakMap([[formNode, { favoriteX: 10 }]]);
    controller.roomGamesShownPositions = new WeakMap([[formNode, 0]]);
    controller.roomGamesVisible = false;
    controller.roomGamesAnimationEpoch = 0;
    controller.roomGamesShownY = 0;
    controller.roomGamesHiddenY = -61.038;
    controller.mainNode = { active: true };
    controller.findMainNode = (_form, name) => named[name] ?? null;
    controller.closeMoreMenu = () => {};
    controller.bindMoreMenuOutsideDismiss = () => {};
    controller.templateRoomArray = () => [];
    controller.readSkinSetting = () => 0;
    controller.applyBackground = () => {};
    controller.setDescendantLabel = () => {};
    controller.applyClubModeVisibility = () => {};
    controller.setClubCent = () => {};
    controller.startClubCentRefresh = () => {};
    controller.startActiveRoomRefresh = () => {};
    controller.applyTable = () => {};
    controller.refreshQuickJoinLabel = () => {};
    controller.cachedGameTabSelection = () => '';
    controller.renderRoomTabs = () => {};
    controller.renderRooms = () => {};
    controller.restoreAuthoritativeTemplates = async () => {};
    controller.checkCurrentRoom = async () => {};
    controller.clubId = () => 1;

    const showCached = () => controller.show(form, 'ui/club/ClubMain', { club: {}, rooms: [] });
    showCached();
    controller.setFavoriteTabsOpen(true); tweenCallbacks.get(favorite)?.();
    assert.deepEqual([favorite.position.x, rooms.position.x, rooms.position.y, games.position.y,
        all.position.y, select.active, collapse.active],
        [260, 30, 40, 0, -23.962, false, true], 'opening the select-play drawer shows only dynamic plays');
    controller.activeForm = null;
    showCached();
    assert.deepEqual([favorite.position.x, rooms.position.x, rooms.position.y, games.position.y,
        all.position.y, select.active, collapse.active],
        [10, 30, 40, -61.038, -23.962, true, false],
        'cached reopen resets a completed drawer');

    controller.setFavoriteTabsOpen(true);
    const staleCompletion = tweenCallbacks.get(favorite);
    favorite.position.x = 135; games.position.y = -20;
    controller.activeForm = null;
    showCached();
    staleCompletion?.();
    assert.deepEqual([favorite.position.x, rooms.position.x, rooms.position.y, games.position.y,
        all.position.y, select.active, collapse.active],
        [10, 30, 40, -61.038, -23.962, true, false],
        'cached reopen cancels a half-open drawer and rejects its old completion');
    showCached();
    assert.deepEqual([favorite.position.x, rooms.position.x, rooms.position.y, games.position.y,
        all.position.y, select.active, collapse.active],
        [10, 30, 40, -61.038, -23.962, true, false],
        'repeated cached shows are idempotent');
});

test('ClubMain show writes the current authored Lab_ClubName and Lab_ClubId nodes', () => {
    const controller = Object.create(Main.prototype);
    const root = new Node('ClubMain');
    const top = new Node('Top'); root.addChild(top);
    const clubName = new Node('Lab_ClubName'); const nameLabel = clubName.addComponent(Label); top.addChild(clubName);
    const clubId = new Node('Lab_ClubId'); const idLabel = clubId.addComponent(Label); top.addChild(clubId);
    const form = { node: root };
    controller.mainNode = { active: true };
    controller.resetFavoriteTabsForShow = () => {};
    controller.closeMoreMenu = () => {};
    controller.bindMoreMenuOutsideDismiss = () => {};
    controller.templateRoomArray = () => [];
    controller.readSkinSetting = () => 0;
    controller.applyBackground = () => {};
    controller.applyClubModeVisibility = () => {};
    controller.setClubCent = () => {};
    controller.startClubCentRefresh = () => {};
    controller.startActiveRoomRefresh = () => {};
    controller.applyTable = () => {};
    controller.refreshQuickJoinLabel = () => {};
    controller.cachedGameTabSelection = () => '';
    controller.renderRoomTabs = () => {};
    controller.renderRooms = () => {};
    controller.restoreAuthoritativeTemplates = async () => {};
    controller.checkCurrentRoom = async () => {};

    controller.show(form, 'ui/club/ClubMain', {
        club: { id: 37, clubsign: 880037, name: '当前亲友圈' }, rooms: [],
    });
    assert.equal(nameLabel.string, '当前亲友圈');
    assert.equal(idLabel.string, 'ID:880037');
    assert.equal(controller.findMainNode(form, 'Lab_ClubName'), clubName);
    assert.equal(controller.findMainNode(form, 'Lab_ClubId'), clubId);
});

test('only dynamic RoomTabs games slide vertically, reverse quickly and ignore stale completions', () => {
    const controller = Object.create(Main.prototype);
    const roomTabs = new Node('RoomTabs'); roomTabs.position = position(-3, -215, 0);
    const view = new Node('View'); roomTabs.addChild(view);
    const gameViewport = new Node('GameViewport'); view.addChild(gameViewport);
    const games = new Node('Games'); games.position = position(0, -61, 0); gameViewport.addChild(games);
    const content = new Node('Content'); view.addChild(content);
    const all = new Node('All'); all.position = position(80, -24, 0); content.addChild(all);
    const form = { node: new Node('ClubMain') };
    controller.activeForm = form;
    controller.roomGamesVisible = false;
    controller.roomGamesAnimationEpoch = 0;
    controller.roomGamesShownY = 0;
    controller.roomGamesHiddenY = -61;
    controller.findMainNode = (_form, name) => name === 'RoomTabs' ? roomTabs : null;

    controller.showRoomTabs();
    const staleShow = tweenCallbacks.get(games);
    assert.deepEqual([roomTabs.position.y, all.position.y, games.position.y], [-215, -24, 0]);
    controller.hideRoomTabs();
    const latestHide = tweenCallbacks.get(games);
    assert.deepEqual([roomTabs.position.y, all.position.y, games.position.y], [-215, -24, -61]);
    staleShow?.();
    assert.equal(controller.roomGamesVisible, false, 'an old show completion cannot restore visibility');
    latestHide?.();
    assert.equal(controller.roomGamesVisible, false);

    controller.showRoomTabs();
    assert.deepEqual([roomTabs.position.y, all.position.y, games.position.y], [-215, -24, 0]);
    const epoch = controller.roomGamesAnimationEpoch;
    games.position.y = -30;
    controller.showRoomTabs();
    assert.equal(controller.roomGamesAnimationEpoch, epoch, 'repeated show during the tween is idempotent');
});

test('dynamic RoomTabs bounds clear the View lower edge by at least ten pixels', () => {
    const controller = Object.create(Main.prototype);
    const gameViewport = new Node('GameViewport');
    const viewTransform = gameViewport.addComponent(UITransform);
    viewTransform.height = 100; viewTransform.anchorY = 0.5;
    const games = new Node('Games'); gameViewport.addChild(games);
    for (const [y, height] of [[-24, 50], [4, 64], [-8, 56]]) {
        const play = new Node('Btn_Play'); play.position = position(0, y, 0);
        const transform = play.addComponent(UITransform); transform.height = height; transform.anchorY = 0.5;
        games.addChild(play);
    }
    const hiddenY = controller.roomGamesHiddenPosition(games, 0);
    const highestTop = Math.max(...games.children.map(child => child.position.y
        + child.getComponent(UITransform).height * 0.5));
    const hiddenTop = hiddenY + highestTop;
    const visibleBottom = -viewTransform.height * viewTransform.anchorY;
    assert.equal(visibleBottom - hiddenTop, 10);
});

test('GameViewport starts after fixed All and adapts to normal and wide views', () => {
    const controller = Object.create(Main.prototype);
    for (const width of [1280, 1500, 1920]) {
        const view = new Node('View'); const viewTransform = view.addComponent(UITransform);
        viewTransform.width = width;
        const content = new Node('Content'); content.position = position(10, 0, 0); view.addChild(content);
        const all = new Node('All'); all.position = position(80, -24, 0); content.addChild(all);
        const allTransform = all.addComponent(UITransform); allTransform.width = 160; allTransform.anchorX = 0.5;
        const viewport = new Node('GameViewport'); view.addChild(viewport);
        const viewportTransform = viewport.addComponent(UITransform); viewportTransform.width = 1;
        const widget = viewport.addComponent(Widget);
        controller.alignRoomGamesViewport(view, all, viewport);
        const allRight = content.position.x + all.position.x + allTransform.width * 0.5;
        assert.equal(viewport.position.x - allRight, 20);
        assert.equal(viewportTransform.width, width - viewport.position.x);
        assert.deepEqual([widget.left, widget.right], [viewport.position.x, 0]);
        const centers = [80, 260, 440];
        const dynamicLefts = centers.map(center => viewport.position.x + center - 80);
        assert.equal(dynamicLefts[0] - allRight, 20);
        assert.deepEqual(dynamicLefts.map((left, index) => index ? left - dynamicLefts[index - 1] : 0), [0, 180, 180]);
    }
});

test('RoomTabs whitelist recognizes its play area while other business buttons are dismissible', () => {
    const controller = Object.create(Main.prototype);
    const root = new Node('ClubMain');
    const roomTabs = new Node('RoomTabs'); root.addChild(roomTabs);
    const play = new Node('Btn_Play_Pdk'); play.addComponent(Button); roomTabs.addChild(play);
    const playLabel = new Node('Label'); play.addChild(playLabel);
    const topButton = new Node('Btn_More'); topButton.addComponent(Button); root.addChild(topButton);
    const topIcon = new Node('Icon'); topButton.addChild(topIcon);
    assert.equal(controller.nodeContains(roomTabs, playLabel), true);
    assert.equal(controller.closestButton(playLabel, root), play);
    assert.equal(controller.nodeContains(roomTabs, topIcon), false);
    assert.equal(controller.closestButton(topIcon, root), topButton);
    assert.equal(controller.closestButton(root, root), null);
});

test('production RoomTabs binder keeps selection/scroll visible, hides buttons and blanks, then disposes', async () => {
    const controller = Object.create(Main.prototype);
    controller.disposers = [];
    let shows = 0; let hides = 0;
    controller.showRoomTabs = () => { shows += 1; };
    controller.hideRoomTabs = () => { hides += 1; };
    const root = new Node('ClubMain');
    const favorite = new Node('FavoriteList'); root.addChild(favorite);
    const favoritePlay = new Node('FavoritePlay'); favoritePlay.addComponent(Button); favorite.addChild(favoritePlay);
    const roomTabs = new Node('RoomTabs'); root.addChild(roomTabs);
    const view = new Node('View'); roomTabs.addChild(view);
    const content = new Node('Content'); view.addChild(content);
    const all = new Node('All'); all.addComponent(Button); content.addChild(all);
    const gameViewport = new Node('GameViewport'); view.addChild(gameViewport);
    const games = new Node('Games'); gameViewport.addChild(games);
    const play = new Node('Btn_Play_Pdk'); play.addComponent(Button); games.addChild(play);
    const handle = new Node('Btn_Tabs'); handle.addComponent(Button); root.addChild(handle);
    const top = new Node('Btn_More'); top.addComponent(Button); root.addChild(top);
    const bottom = new Node('Btn_Record'); bottom.addComponent(Button); root.addChild(bottom);
    const desk = new Node('ClubDesk'); desk.addComponent(Button); root.addChild(desk);
    const mark = new Node('Mark'); root.addChild(mark);
    const topBlank = new Node('TopBlank'); root.addChild(topBlank);
    const deskGap = new Node('DeskGap'); root.addChild(deskGap);
    const rightBlank = new Node('RightBlank'); root.addChild(rightBlank);

    controller.bindRoomTabsVisibility({ node: root }, roomTabs, favorite, handle, mark);
    for (const target of [favoritePlay, all, play, handle]) root.emit(Node.EventType.TOUCH_END, { target });
    mark.emit(ScrollView.EventType.SCROLL_BEGAN);
    mark.emit(ScrollView.EventType.SCROLLING);
    mark.emit(ScrollView.EventType.SCROLL_ENDED);
    root.emit(Node.EventType.TOUCH_END, { target: deskGap });
    assert.deepEqual([shows, hides], [8, 0], 'scroll release stays visible');
    await Promise.resolve();
    const topEvent = { target: top, propagationStopped: false };
    root.emit(Node.EventType.TOUCH_END, topEvent);
    assert.equal(topEvent.propagationStopped, false, 'capture classification must not swallow the business button');
    for (const target of [bottom, desk]) root.emit(Node.EventType.TOUCH_END, { target });
    for (const target of [topBlank, deskGap, rightBlank]) root.emit(Node.EventType.TOUCH_END, { target });
    root.emit(Node.EventType.MOUSE_UP, { target: rightBlank });
    assert.deepEqual([shows, hides], [8, 7]);
    assert.equal(root.listenerCount(Node.EventType.TOUCH_END), 1);
    assert.equal(root.listenerCount(Node.EventType.MOUSE_UP), 1);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLL_BEGAN), 1);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLLING), 1);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLL_ENDED), 1);

    for (const dispose of controller.disposers.splice(0)) dispose();
    assert.equal(root.listenerCount(Node.EventType.TOUCH_END), 0);
    assert.equal(root.listenerCount(Node.EventType.MOUSE_UP), 0);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLL_BEGAN), 0);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLLING), 0);
    assert.equal(mark.listenerCount(ScrollView.EventType.SCROLL_ENDED), 0);
    root.emit(Node.EventType.TOUCH_END, { target: top });
    mark.emit(ScrollView.EventType.SCROLLING);
    assert.deepEqual([shows, hides], [8, 7]);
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
    const players = long.children.find((node) => node.name === 'Users_8');
    assert.equal(long.active, true);
    assert.equal(players.active, true);
});

test('Niuniu maxPlayers 10 activates the authored Users_10 layout', () => {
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
        .children.find((node) => node.name === 'Users_10').active, true);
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
        .children.find((node) => node.name === 'Users_4').active, true);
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

test('quick start uses only a successful authoritative snapshot and filters every non-joinable candidate', async () => {
    const selected = { roomKey: 101, configId: 101, roomName: '跑得快', gameId: 2001, gameCode: 'chengdu2001' };
    const template = { ...selected, family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' };
    const entity = { ...template, roomId: 9001, roomKey: 9001, playerNum: 4, posList: [{ pid: 7 }] };
    const controller = Object.create(Main.prototype);
    const opened = [], emitted = [];
    controller.club = { id: 77, unionId: 88 };
    controller.readQuickJoinSelection = () => selected;
    controller.findSelectedTemplate = () => template;
    controller.clubId = () => 77;
    controller.saveQuickJoinSelection = () => {};
    controller.refreshQuickJoinLabel = () => {};
    controller.emitQuickJoin = (...args) => emitted.push(args);
    controller.rooms = [template];
    controller.quickStartEpoch = 0;
    controller.quickStartPending = false;
    controller.forms = { show: async (...args) => { opened.push(args); return null; } };
    let response = [entity];
    controller.client = { request: async () => response };
    await controller.startQuickJoin();
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0][0].roomId, 9001);
    assert.equal(opened.length, 0);
    response = [
        template,
        { ...entity, roomId: 9002, roomKey: 9002, posList: [{pid:1},{pid:2},{pid:3},{pid:4}] },
        { ...entity, roomId: 9003, roomKey: 9003, hidden: true },
        { ...entity, roomId: 9004, roomKey: 9004, isClose: true },
        { ...entity, roomId: 9005, roomKey: 9005, state: 'PLAYING' },
        { ...entity, roomId: 9006, roomKey: 9006, configId: 999, tagId: 999 },
    ];
    await controller.startQuickJoin();
    assert.equal(emitted.length, 1, 'a template placeholder must never be emitted as a joinable entity');
    assert.deepEqual(opened, [['ui/club/UIQuickJoinRoom', selected]]);
    controller.client.request = async () => { throw new Error('network down'); };
    await controller.startQuickJoin();
    assert.equal(opened.at(-1)[0], 'UIMessage_Drift');
    assert.match(opened.at(-1)[3], /network down/);
    assert.equal(opened.filter(call => call[0] === 'ui/club/UIQuickJoinRoom').length, 1,
        'request failures must never be converted into an empty-room fallback');
});

test('quick start coalesces double clicks and ignores a late snapshot after selection changes', async () => {
    const selected = { roomKey: 101, configId: 101, roomName: '跑得快', gameId: 2001, gameCode: 'chengdu2001' };
    const changed = { roomKey: 202, configId: 202, roomName: '牛牛', gameId: 5, gameCode: 'quanguo2998' };
    const template = { ...selected, family: 'poker:pao-de-kuai', playVersion: 'chengdu2001-v1.0.0' };
    let current = selected, release, requests = 0;
    const controller = Object.create(Main.prototype), emitted = [], opened = [];
    Object.assign(controller, {
        club: { id: 77, unionId: 0 }, rooms: [template], quickStartEpoch: 0, quickStartPending: false,
        readQuickJoinSelection: () => current, clubId: () => 77,
        saveQuickJoinSelection: () => {}, refreshQuickJoinLabel: () => {},
        emitQuickJoin: (...args) => emitted.push(args), forms: { show: async (...args) => { opened.push(args); return null; } },
        client: { request: () => { requests++; return new Promise(resolve => { release = resolve; }); } },
    });
    const first = controller.startQuickJoin();
    const second = controller.startQuickJoin();
    assert.equal(requests, 1);
    current = changed;
    release([{ ...template, roomId: 9001, roomKey: 9001, playerNum: 4 }]);
    await Promise.all([first, second]);
    assert.equal(emitted.length, 0);
    assert.equal(opened.length, 0);
});

test('the live Hall room-card policy blocker is reported accurately without weakening identity gates', () => {
    const lobby = readFileSync(new URL('../../assets/Lobby/Code/LobbyScreenController.ts', import.meta.url), 'utf8');
    assert.match(lobby, /import \{ roomEntryFailureMessage \} from '\.\/RoomEntryFailureMessage'/);
    assert.match(lobby, /return roomEntryFailureMessage\(reason\)/);
    assert.match(source, /requireCanonicalClubRoomProjection\(room\)/);
    assert.match(source, /this\.emitClubDeskEntry\(room\)/);
});

test('current waiting-room restore is latest-session-wins across close and club switches', async () => {
    const activeA = deferred(), activeB = deferred(), detailsB = deferred();
    const activeQueue = [activeA, activeB];
    const writes = [];
    const controller = Object.create(Main.prototype);
    Object.assign(controller, {
        activeForm: { name: 'A' }, club: { id: 1 }, visualEpoch: 1, currentRoomCheckGeneration: 0,
        hallRoomGateway: {
            activeRoom: () => activeQueue.shift().promise,
            roomDetails: roomId => { assert.equal(roomId, 202); return detailsB.promise; },
        },
        clubId() { return Number(this.club?.id ?? 0); },
        isWaitingEntry: () => true,
        mergeCurrentWaitingRoom: room => writes.push(['merge', room.roomId]),
        openCurrentRoomDetails: room => writes.push(['open', room.roomId]),
        closeCurrentRoomDetails: () => writes.push(['close']),
        mainNode: { emit: (_event, room) => writes.push(['emit', room.roomId]) },
    });
    const oldRequest = controller.checkCurrentRoom();
    controller.activeForm = { name: 'B' };
    controller.club = { id: 2 };
    controller.visualEpoch += 1;
    const newRequest = controller.checkCurrentRoom();
    activeB.resolve({ roomId: 202 });
    await new Promise(resolve => setImmediate(resolve));
    detailsB.resolve({ roomId: 202 });
    await newRequest;
    activeA.resolve({ roomId: 101 });
    await oldRequest;
    assert.deepEqual(writes, [['merge', 202], ['open', 202], ['emit', 202]]);

    const lateActive = deferred();
    controller.hallRoomGateway.activeRoom = () => lateActive.promise;
    const closing = controller.checkCurrentRoom();
    controller.activeForm = null;
    controller.club = null;
    controller.visualEpoch += 1;
    lateActive.resolve({ roomId: 303 });
    await closing;
    assert.deepEqual(writes, [['merge', 202], ['open', 202], ['emit', 202]],
        'a response completing after close must not touch the cached form');
});

test('current waiting-room checks close stale UI on an authoritative empty result and supersede older checks', async () => {
    const first = deferred(), second = deferred();
    const queue = [first, second];
    let closes = 0, detailCalls = 0;
    const controller = Object.create(Main.prototype);
    Object.assign(controller, {
        activeForm: {}, club: { id: 7 }, visualEpoch: 4, currentRoomCheckGeneration: 0,
        hallRoomGateway: { activeRoom: () => queue.shift().promise, roomDetails: async () => { detailCalls++; return {}; } },
        clubId: () => 7, closeCurrentRoomDetails: () => { closes++; },
    });
    const oldRequest = controller.checkCurrentRoom();
    const latestRequest = controller.checkCurrentRoom();
    second.resolve(null);
    await latestRequest;
    first.resolve({ roomId: 10 });
    await oldRequest;
    assert.equal(closes, 1);
    assert.equal(detailCalls, 0, 'superseded checks must stop before requesting room details');
});

test('embedded ClubWaitRoom buttons bind once and release every listener', () => {
    const controller = Object.create(Main.prototype);
    controller.disposers = [];
    controller.exitCurrentRoom = () => {};
    controller.goCurrentRoom = () => {};
    const root = new Node('ClubWaitRoom');
    const showMore = new Node('BtnShowMore'); showMore.addComponent(Button); root.addChild(showMore);
    const users = new Node('Users'); root.addChild(users);
    const exit = new Node('Btn_ExitRoom'); exit.addComponent(Button); root.addChild(exit);
    const enter = new Node('Btn_RoRoom'); enter.addComponent(Button); root.addChild(enter);
    controller.bindCurrentRoom(root);
    for (const node of [showMore, exit, enter]) assert.equal(node.listenerCount(Button.EventType.CLICK), 1);
    assert.equal(users.active, false);
    for (const dispose of controller.disposers.splice(0)) dispose();
    for (const node of [showMore, exit, enter]) assert.equal(node.listenerCount(Button.EventType.CLICK), 0);
});
