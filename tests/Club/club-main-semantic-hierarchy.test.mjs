import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('ClubMain uses lobby-style positional folders and stable semantic node names', async () => {
    const prefab = JSON.parse(await read('assets/Club/Prefab/ClubMain.prefab'));
    const controller = await read('assets/Club/Code/Runtime/LegacyClubMainController.ts');
    const rootNode = prefab[prefab[0].data.__id__];
    const childNames = rootNode._children.map(({ __id__ }) => prefab[__id__]?._name);
    assert.deepEqual(childNames, ['Bg', 'Middle', 'Top', 'Bottom', 'Left', 'Right', 'ClubWaitRoom']);

    const nodes = prefab.filter((item) => item?.__type__ === 'cc.Node');
    const names = new Set(nodes.map((node) => node._name));
    for (const name of [
        'RoomList', 'RoomFilter', 'UserFilter', 'Btn_AllUser', 'UserNum', 'GameTabs', 'RoomTabs', 'LockTip',
        'Btn_Tabs', 'Btn_ClubList',
        'Btn_Back', 'Btn_QuickJoin', 'Btn_Join', 'Btn_Modify', 'Lb_RoomName',
        'Lab_ClubName', 'Lab_ClubId', 'HideRoomToggle',
    ]) assert.ok(names.has(name), `missing semantic node: ${name}`);
    assert.match(controller, /this\.setDescendantLabel\(form\.node, 'Lab_ClubName', String\(this\.club\.name \?\? ''\)\)/);
    assert.match(controller, /this\.setDescendantLabel\(form\.node, 'Lab_ClubId', `ID:\$\{this\.club\.clubsign \?\? ''\}`\)/);
    assert.doesNotMatch(controller, /Lb_ClubName|Lb_ClubId|\? 'Lab_ClubName'|\? 'Lab_ClubId'/);
    for (const removedName of ['ClubSwitcher', 'Btn_HideClubList']) {
        assert.ok(!names.has(removedName), `removed ClubMain control remains: ${removedName}`);
        assert.ok(!controller.includes(`'${removedName}'`), `controller still binds removed control: ${removedName}`);
    }
    const requiredMatch = controller.match(/const requiredControls = \[([\s\S]*?)\];/);
    assert.ok(requiredMatch, 'missing required ClubMain control declaration');
    const required = [...requiredMatch[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
    for (const name of required) {
        const matches = prefab
            .map((entry, index) => ({ entry, index }))
            .filter(({ entry }) => entry?.__type__ === 'cc.Node' && entry._name === name);
        assert.equal(matches.length, 1, `required control must be unique in current prefab: ${name}`);
        const button = matches[0].entry._components
            .map(({ __id__ }) => prefab[__id__])
            .find((component) => component?.__type__ === 'cc.Button');
        assert.ok(button, `required control must own cc.Button: ${name}`);
    }
    for (const legacyName of ['right_main', 'left_wanfa', 'left_main', 'Center']) {
        assert.ok(!names.has(legacyName), `legacy structural name remains: ${legacyName}`);
    }

    const middle = nodes.find((node) => node._name === 'Middle');
    assert.deepEqual(middle._children.map(({ __id__ }) => prefab[__id__]?._name), ['RoomList', 'LockTip']);
    const middleTransform = middle._components
        .map(({ __id__ }) => prefab[__id__])
        .find((component) => component?.__type__ === 'cc.UITransform');
    assert.deepEqual(
        [middleTransform?._contentSize?.width, middleTransform?._contentSize?.height],
        [1280, 720],
        'Middle must preserve the full design canvas so RoomList widgets are not clipped to 100px',
    );

    assert.match(controller, /findAllDescendants\(form\.node, name\)/);
    assert.match(controller, /onClick\(node\('Btn_Join'\), \(\) => \{ void this\.startQuickJoin\(\); \}\)/);
    assert.doesNotMatch(controller, /show\('Btn_Join', 'ui\/club\/UIJoinClub'\)/);
    assert.doesNotMatch(controller, /findOutsideContainer|clubSwitcher/);
    assert.match(controller, /onClick\(node\('Btn_Modify'\), \(\) => \{ void this\.openQuickJoinRoomNameEditor\(\); \}\)/);
    assert.doesNotMatch(controller, /onClick\(node\('Btn_Modify'\)[\s\S]{0,100}UIQuickJoinRoom/,
        'Btn_Modify must not route to the picker-only legacy form');
    assert.match(controller, /this\.emitQuickJoin\(config, clubId, unionId\)/);
    assert.match(controller, /this\.occupiedRoomSeats\(right\) - this\.occupiedRoomSeats\(left\)/);
    assert.match(controller, /if \(!entity\)[\s\S]{0,160}UIQuickJoinRoom/);
    assert.match(controller, /roomsForCurrentFilter\(\)/);
    assert.match(controller, /this\.active\(form, 'RoomFilter', false\)/);
    assert.doesNotMatch(controller, /'PlaySelect'/);
    assert.doesNotMatch(controller, /(?:activeForm\?\.|activeForm\.|form\.)find\('(right_main|left_main|left_wanfa|top|bottom)(?:\/|')/);
});

test('QuickJoinRoom keeps generated play cards inside the visible mask', async () => {
    const prefab = JSON.parse(await read('assets/Club/Prefab/QuickJoinRoom.prefab'));
    const nodes = prefab.filter((item) => item?.__type__ === 'cc.Node');
    const layoutNode = nodes.find((node) => node._name === 'layout');
    assert.ok(layoutNode, 'missing QuickJoinRoom layout');
    const layout = layoutNode._components
        .map(({ __id__ }) => prefab[__id__])
        .find((component) => component?.__type__ === 'cc.Layout');
    assert.ok(layout, 'missing QuickJoinRoom Layout component');
    assert.ok(layout._paddingTop >= 0, 'negative top padding pushes play cards outside the mask');
});
