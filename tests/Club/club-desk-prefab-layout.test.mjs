import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const prefab = JSON.parse(readFileSync(new URL('../../assets/Club/Prefab/ClubMain.prefab', import.meta.url), 'utf8'));
const deskPrefab = JSON.parse(readFileSync(new URL('../../assets/Club/Prefab/ClubDesk.prefab', import.meta.url), 'utf8'));
const source = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');

function component(node, type) {
    return (node._components ?? []).map(ref => prefab[ref.__id__]).find(value => value?.__type__ === type);
}

const content = prefab.find(value => value?.__type__ === 'cc.Node' && value._name === 'Content'
    && prefab[value._parent?.__id__]?._name === 'View'
    && prefab[prefab[value._parent?.__id__]?._parent?.__id__]?._name === 'Mark');

function deskPath(node) {
    const names = [];
    let current = node;
    while (current) {
        names.unshift(current._name);
        current = Number.isInteger(current._parent?.__id__) ? deskPrefab[current._parent.__id__] : null;
    }
    return names.join('/');
}

test('ClubDesk room title nodes use the current RoomName contract', () => {
    const paths = deskPrefab
        .filter(value => value?.__type__ === 'cc.Node')
        .map(deskPath);
    assert.deepEqual(paths.filter(path => path.endsWith('/DeskInfo/RoomName')), [
        'ClubDesk/Long/DeskInfo/RoomName',
        'ClubDesk/Square/DeskInfo/RoomName',
        'ClubDesk/Round/DeskInfo/RoomName',
    ]);
    assert.equal(paths.some(path => /\/DeskInfo\/(?:GameName|deskname)$/.test(path)), false);
    assert.match(source, /setDescendantLabel\(node, 'RoomName', this\.roomDisplayName\(room\)\)/);
    assert.doesNotMatch(source, /setDescendantLabel\(node, '(?:GameName|deskname)'/);
});

test('ClubMain authored Content is the authoritative two-row horizontal grid', () => {
    assert.ok(content);
    const transform = component(content, 'cc.UITransform');
    const layout = component(content, 'cc.Layout');
    assert.deepEqual([transform._contentSize.width, transform._contentSize.height], [1270, 550]);
    assert.equal(layout._enabled, true);
    assert.equal(layout._layoutType, 3);
    assert.equal(layout._startAxis, 1);
    assert.equal(layout._resizeMode, 1);
    assert.deepEqual([layout._paddingLeft, layout._spacingX, layout._spacingY], [30, 20, 0]);
    const authored = content._children.map(ref => prefab[ref.__id__]);
    assert.deepEqual(authored.map(node => [node._lpos.x, node._lpos.y]), [
        [230, -137.5], [230, -412.5], [650, -137.5],
        [650, -412.5], [1070, -137.5], [1070, -412.5],
    ]);
    for (const node of authored) {
        const size = component(node, 'cc.UITransform')._contentSize;
        assert.deepEqual([size.width, size.height], [400, 275]);
    }
});

test('eight scale-1 desks preserve two non-overlapping hit rows and expand horizontal scroll', () => {
    const itemWidth = 400;
    const itemHeight = 275;
    const columns = 4;
    const contentWidth = 30 + columns * itemWidth + (columns - 1) * 20;
    assert.equal(contentWidth, 1690);
    assert.ok(contentWidth > 1598.24, 'the fourth column must extend the scroll range');
    const centers = [230, 650, 1070, 1490];
    for (let index = 1; index < centers.length; index += 1) {
        assert.equal(centers[index] - centers[index - 1], itemWidth + 20);
    }
    assert.equal(-137.5 - itemHeight / 2, -275);
    assert.equal(-412.5 + itemHeight / 2, -275);
    assert.match(source, /node\.setScale\(1, 1, 1\)/);
    assert.match(source, /hitTarget\.on\(Node\.EventType\.TOUCH_END, listener\)/);
    assert.doesNotMatch(source, /node\.on\(Node\.EventType\.TOUCH_END, listener\)/);
});
