import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const controllerPath = new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url);
const prefabPath = new URL('../../assets/Club/Prefab/ClubMain.prefab', import.meta.url);
const controller = fs.readFileSync(controllerPath, 'utf8');
const prefab = fs.readFileSync(prefabPath, 'utf8');

test('ClubMain uses the current two-level game and room tab hierarchy', () => {
    assert.match(prefab, /"_name": "GameTabs"/);
    assert.match(prefab, /"_name": "RoomTabs"/);
    assert.match(prefab, /"_name": "UserFilter"/);
    assert.match(controller, /this\.findMainNode\(form, 'GameTabs'\)/);
    assert.match(controller, /this\.findMainNode\(form, 'RoomTabs'\)/);
    assert.match(controller, /node\('UserFilter'\)/);
    assert.doesNotMatch(controller, /全部玩法/);
});

test('game tabs group templates by stable game and room tabs use configured room names', () => {
    assert.match(controller, /games\.set\(this\.gameFilterKey\(room\), room\)/);
    assert.match(controller, /this\.setGameTabLabel\(item, this\.gameDisplayName\(room\)\)/);
    assert.match(controller, /item\.name = `Btn_Game_\$\{key\.replace[\s\S]*?item\.active = true/);
    assert.match(controller, /this\.setGameTabLabel\(item, this\.roomDisplayName\(room\)\)/);
    assert.match(controller, /this\.setGameTabLabel\(allGame, '全部'\)/);
    assert.match(controller, /gameContent\.addChild\(allGame\)/);
    assert.match(controller, /this\.setGameTabLabel\(roomAll, '全部'\)/);
    assert.match(controller, /gameRooms\.filter\(\(room\) => this\.sameRoomTemplate/);
});

test('FavoriteList Dome owns the authored single-select component contract', () => {
    const data = JSON.parse(prefab);
    const root = data[data[0].data.__id__];
    const child = (node, name) => node._children.map(({ __id__ }) => data[__id__])
        .find(entry => entry?._name === name);
    const left = child(root, 'Left');
    const gameTabs = child(left, 'GameTabs');
    const favorite = child(gameTabs, 'FavoriteList');
    const scroll = child(favorite, 'ScrollView');
    const viewport = child(scroll, 'Viewport');
    const dome = child(viewport, 'Dome');
    const content = child(viewport, 'Content');
    assert.deepEqual(dome._children.map(({ __id__ }) => data[__id__]._name), ['NoSelect', 'YesSelect']);
    const toggle = dome._components.map(({ __id__ }) => data[__id__])
        .find(component => component?.__type__ === 'cc.Toggle');
    const container = content._components.map(({ __id__ }) => data[__id__])
        .find(component => component?.__type__ === 'cc.ToggleContainer');
    assert.ok(toggle, 'Dome must clone an authored Toggle');
    assert.ok(container, 'dynamic clones must share one ToggleContainer');
    assert.equal(container._allowSwitchOff, false);
    assert.equal(data[toggle._target.__id__]._name, 'NoSelect');
    const checkMarkNode = data[data[toggle._checkMark.__id__].node.__id__];
    assert.equal(checkMarkNode._name, 'Icon_Selected');
    assert.equal(data[checkMarkNode._parent.__id__]._name, 'YesSelect');
    assert.match(controller, /favoriteViewport\?\.getChildByName\('Dome'\)/);
    assert.match(controller, /allGame\.on\(Toggle\.EventType\.TOGGLE, selectAllGames\)/);
    assert.match(controller, /item\.on\(Toggle\.EventType\.TOGGLE, listener\)/);
    assert.match(controller, /setIsCheckedWithoutNotify\(selected\)/);
    assert.doesNotMatch(controller, /findDescendant\(gameTabs, 'Btn_Game'\)/);
});

test('RoomTabs keeps All fixed and owns dynamic plays under View/Games/Dome', () => {
    const data = JSON.parse(prefab);
    const roomTab = data.find((entry) => entry?._name === 'RoomTabs');
    const view = data[roomTab._children[0].__id__];
    const content = view._children.map(child => data[child.__id__]).find(entry => entry?._name === 'Content');
    const all = content._children.map(child => data[child.__id__]).find(entry => entry?._name === 'All');
    const gameViewport = view._children.map(child => data[child.__id__])
        .find(entry => entry?._name === 'GameViewport');
    const games = gameViewport._children.map(child => data[child.__id__]).find(entry => entry?._name === 'Games');
    const dome = games._children.map(child => data[child.__id__]).find(entry => entry?._name === 'Dome');
    const scroll = roomTab._components.map(component => data[component.__id__])
        .find(component => component?.__type__ === 'cc.ScrollView');
    assert.equal(data[scroll._content.__id__]._name, 'Games', 'horizontal scrolling must move only dynamic plays');
    assert.deepEqual(view._children.map(child => data[child.__id__]._name), ['Content', 'GameViewport']);
    assert.deepEqual(gameViewport._children.map(child => data[child.__id__]._name), ['Games']);
    assert.deepEqual(content._children.map(child => data[child.__id__]._name), ['All']);
    assert.equal(all._active, true, 'All must remain authored visible');
    const viewportComponents = gameViewport._components.map(component => data[component.__id__]);
    assert.ok(viewportComponents.some(component => component?.__type__ === 'cc.Mask'),
        'dynamic scrolling must be clipped to GameViewport');
    const viewportWidget = viewportComponents.find(component => component?.__type__ === 'cc.Widget');
    assert.equal(viewportWidget._left, 190);
    assert.equal(viewportWidget._right, 0);
    const gamesLayout = games._components.map(component => data[component.__id__])
        .find(component => component?.__type__ === 'cc.Layout');
    assert.ok(gamesLayout, 'Games must lay out dynamic clones');
    assert.equal(gamesLayout._layoutType, 1);
    assert.equal(gamesLayout._spacingX, 20);
    const transformOf = node => node._components.map(component => data[component.__id__])
        .find(component => component?.__type__ === 'cc.UITransform');
    const allTransform = transformOf(all);
    const domeTransform = transformOf(dome);
    const allRight = content._lpos.x + all._lpos.x
        + allTransform._contentSize.width * (1 - allTransform._anchorPoint.x);
    const firstDynamicLeft = gameViewport._lpos.x + games._lpos.x + dome._lpos.x
        - domeTransform._contentSize.width * domeTransform._anchorPoint.x;
    assert.equal(firstDynamicLeft - allRight, 20, 'first dynamic play starts after All with the authored gap');
    assert.deepEqual(all._children.map(child => data[child.__id__]._name), ['NoSelect', 'YesSelect']);
    assert.deepEqual(dome._children.map(child => data[child.__id__]._name), ['NoSelect', 'YesSelect']);
    const stateLabelColor = (node, state) => {
        const stateNode = node._children.map(child => data[child.__id__]).find(entry => entry?._name === state);
        const labelNode = stateNode._children.map(child => data[child.__id__]).find(entry => entry?._name === 'Label');
        return labelNode._components.map(component => data[component.__id__])
            .find(component => component?.__type__ === 'cc.Label')._color;
    };
    const white = { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 };
    const selected = { __type__: 'cc.Color', r: 146, g: 75, b: 33, a: 255 };
    assert.deepEqual(stateLabelColor(all, 'NoSelect'), white);
    assert.deepEqual(stateLabelColor(dome, 'NoSelect'), white);
    assert.deepEqual(stateLabelColor(all, 'YesSelect'), selected);
    assert.deepEqual(stateLabelColor(dome, 'YesSelect'), selected);
    for (const node of [all, dome]) {
        const interactive = node._components.map(component => data[component.__id__])
            .filter(component => component?.__type__ === 'cc.Button' || component?.__type__ === 'cc.Toggle');
        assert.ok(interactive.length >= 1);
        assert.ok(interactive.every(component => component._transition === 0),
            `${node._name} must not tint authored labels through COLOR transition`);
        for (const state of ['NoSelect', 'YesSelect']) {
            const stateNode = node._children.map(child => data[child.__id__]).find(entry => entry?._name === state);
            const labelNode = stateNode._children.map(child => data[child.__id__]).find(entry => entry?._name === 'Label');
            assert.deepEqual(labelNode._components.map(component => data[component.__id__].__type__),
                ['cc.UITransform', 'cc.Label'], `${node._name}/${state}/Label must have no tint or opacity component`);
        }
    }
    const toggle = all._components.map((component) => data[component.__id__])
        .find((component) => component?.__type__ === 'cc.Toggle');
    assert.ok(toggle);
    assert.match(controller, /const roomView = roomTabs\?\.getChildByName\('View'\)/);
    assert.match(controller, /const roomAll = roomContent\?\.getChildByName\('All'\)/);
    assert.match(controller, /const gameViewport = roomView\?\.getChildByName\('GameViewport'\)/);
    assert.match(controller, /const roomTemplate = roomGames\?\.getChildByName\('Dome'\)/);
    assert.match(controller, /this\.alignRoomGamesViewport\(roomView, roomAll, gameViewport\)/);
    assert.match(controller, /const allRight = this\.localXWithin\(roomAll, roomView\)/);
    assert.match(controller, /viewportTransform\.width = Math\.max\(0, viewTransform\.width - left\)/);
    assert.match(controller, /roomGames\.addChild\(item\)/);
    assert.doesNotMatch(controller, /roomContent\.addChild\(item\)/);
    assert.match(controller, /node\.name === 'All' \|\| node\.name\.startsWith\('Btn_Play_'\)/);
    assert.doesNotMatch(controller, /label\.color\s*=|new Color\(/);
    assert.match(controller, /private setGameTabLabel[\s\S]*?this\.setLabel\(node, 'NoSelect\/Label', value\)[\s\S]*?this\.setLabel\(node, 'YesSelect\/Label', value\)/);
    const selectionMethod = controller.slice(controller.indexOf('private setTabSelected'), controller.indexOf('private setGameTabLabel'));
    assert.doesNotMatch(selectionMethod, /\.color\s*=|getComponent\(Label\)/);
    assert.match(controller, /noSelect\.active = !selected/);
    assert.match(controller, /yesSelect\.active = selected/);
    assert.match(controller, /selectToggle\.setIsCheckedWithoutNotify\(selected\)/);
});

test('game tab selection is cached only for the current player and club session', () => {
    assert.match(controller, /const CLUB_GAME_TAB_SESSION_CACHE = new Map<string, string>\(\)/);
    assert.match(controller, /return `\$\{this\.playerId\}:\$\{this\.clubId\(\)\}`/);
    assert.match(controller, /this\.selectedGameFilter = this\.cachedGameTabSelection\(\)/);
    assert.match(controller, /this\.saveGameTabSelection\(''\)/);
    assert.match(controller, /this\.saveGameTabSelection\(key\)/);
    assert.doesNotMatch(controller, /localStorage[^\n]*GameTab|sys\.localStorage[^\n]*GameTab/);
    assert.match(controller, /\[ClubRoomTabs\] restore-game-selection/);
    assert.match(controller, /\[ClubRoomTabs\] cache-game-selection/);
});

test('Btn_Tabs toggles FavoriteList, shows dynamic RoomTabs plays and an outside tap closes it', () => {
    assert.match(prefab, /"_name": "Btn_Tabs"/);
    assert.match(prefab, /"_name": "FavoriteList"/);
    assert.match(controller, /this\.onClick\(tabsButton, \(\) => \{[\s\S]*?this\.showRoomTabs\(\);[\s\S]*?this\.setFavoriteTabsOpen\(!this\.favoriteTabsOpen\)/);
    assert.match(controller, /form\.node\.on\(Node\.EventType\.TOUCH_END, closeFavoriteTabs, this, true\)/);
    assert.match(controller, /form\.node\.off\(Node\.EventType\.TOUCH_END, closeFavoriteTabs, this, true\)/);
    assert.match(controller, /this\.nodeContains\(gameTabs, event\.target as Node\)/);
    assert.match(controller, /Tween\.stopAllByTarget\(favoriteList\)/);
    assert.match(controller, /tween\(favoriteList\)\.to\(0\.2/);
    assert.doesNotMatch(controller, /this\.roomTabsClosedX \+ \(open \? width : 0\)/);
    assert.match(controller, /private setRoomTabsVisible\(visible: boolean\)[\s\S]*?tween\(roomGames\)\.to\(0\.2/);
    assert.match(controller, /roomGames\.position\.clone\(\)\.set\(roomGames\.position\.x, targetY/);
    assert.doesNotMatch(controller, /tween\(roomTabs\)\.to/);
});

test('RoomTabs visibility routes All, play selection and room scrolling through one state machine', () => {
    assert.match(controller, /private bindRoomTabsVisibility[\s\S]*?const routePointer = \(event: EventTouch\)/);
    assert.match(controller, /const button = this\.closestButton\(target, form\.node\)/);
    assert.match(controller, /this\.nodeContains\(roomAll, button\)[\s\S]*?this\.nodeContains\(roomGames, button\)/);
    assert.match(controller, /if \(button\) \{[\s\S]*?this\.hideRoomTabs\(\)[\s\S]*?this\.hideRoomTabs\(\)/);
    assert.match(controller, /roomListMark\.on\(ScrollView\.EventType\.SCROLL_BEGAN, showWhileScrolling\)/);
    assert.match(controller, /roomListMark\.on\(ScrollView\.EventType\.SCROLLING, showWhileScrolling\)/);
    assert.match(controller, /roomListMark\.on\(ScrollView\.EventType\.SCROLL_ENDED, finishScrolling\)/);
    assert.match(controller, /roomListMark\.off\(ScrollView\.EventType\.SCROLL_BEGAN, showWhileScrolling\)/);
    assert.match(controller, /roomListMark\.off\(ScrollView\.EventType\.SCROLLING, showWhileScrolling\)/);
    assert.match(controller, /roomListMark\.off\(ScrollView\.EventType\.SCROLL_ENDED, finishScrolling\)/);
    assert.match(controller, /private showAllRoomsForSelectedGame\(\): void \{\s*this\.showRoomTabs\(\)/);
    assert.match(controller, /const listener = \(\) => \{\s*this\.showRoomTabs\(\);\s*this\.selectedRoomFilter = room/);
});

test('Btn_Tabs owns authored select and collapse hints synchronized at animation completion', () => {
    const data = JSON.parse(prefab);
    const tabs = data.find(entry => entry?._name === 'Btn_Tabs');
    const hints = Object.fromEntries(tabs._children.map(({ __id__ }) => {
        const node = data[__id__]; return [node._name, node];
    }));
    assert.equal(hints.Lab_Select._active, true);
    assert.equal(hints.Lab_Collapse._active, false);
    assert.match(controller, /this\.setFavoriteTabsHint\(tabsButton, false\)/);
    assert.match(controller, /\.call\(\(\) => \{[\s\S]*?epoch !== this\.favoriteTabsAnimationEpoch[\s\S]*?this\.setFavoriteTabsHint/);
    assert.match(controller, /if \(select\) select\.active = !open/);
    assert.match(controller, /if \(collapse\) collapse\.active = open/);
    assert.match(controller, /private readonly favoriteTabsClosedPositions = new WeakMap/);
    assert.match(controller, /this\.activeForm = form;[\s\S]*?this\.resetFavoriteTabsForShow\(form\)/);
    assert.match(controller, /private resetFavoriteTabsForShow\(form: LegacyForm\)[\s\S]*?Tween\.stopAllByTarget\(favoriteList\)/);
    assert.doesNotMatch(controller, /Lab_Collapse[^\n]*(?:string|文字|选择玩法)/);
});

test('the GameTabs container does not intercept RoomTabs child button clicks', () => {
    assert.match(controller, /const gameTabs = node\('GameTabs'\)/);
    assert.match(controller, /const gameTabsButton = gameTabs\?\.getComponent\(Button\) \?\? null/);
    assert.match(controller, /if \(gameTabsButton\) gameTabsButton\.enabled = false/);
});

test('the RoomTabs all button clears only the room filter and renders every desk in the selected game', () => {
    assert.match(controller, /roomAll\.on\(Button\.EventType\.CLICK, selectAllRooms\)/);
    assert.match(controller, /roomAll\.off\(Button\.EventType\.CLICK, selectAllRooms\)/);
    assert.match(controller, /private showAllRoomsForSelectedGame\(\): void \{[\s\S]*?this\.selectedRoomFilter = null/);
    assert.match(controller, /selectedGameFilter[\s\S]*?this\.renderRoomTabs\(\);[\s\S]*?this\.renderRooms\(\)/);
    assert.match(controller, /\[ClubRoomTabs\] select-all-rooms/);
});

test('active desks inherit the stable regional game code from their room template', () => {
    assert.match(controller, /Number\(room\.roomId \?\? room\.roomID \?\? 0\) > 0/);
    assert.match(controller, /Number\(candidate\.roomId \?\? candidate\.roomID \?\? 0\) <= 0/);
    assert.match(controller, /this\.sameRoomTemplate\(room, candidate\)/);
    assert.match(controller, /const templateGameCode = this\.resolveCatalogGameCode\(template\)/);
    assert.match(controller, /if \(templateGameCode\) return templateGameCode/);
});
