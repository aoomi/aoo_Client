import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const readJson = relative => JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));

function toggleCheckMarks(relative, expectedPrefix) {
    const data = readJson(relative);
    const componentOwner = new Map();
    data.forEach((entry, index) => {
        if (entry?.__type__ !== 'cc.Node') return;
        for (const component of entry._components ?? []) componentOwner.set(component.__id__, index);
    });
    const nodePath = index => {
        const names = [];
        while (Number.isInteger(index)) {
            const node = data[index];
            if (node?.__type__ !== 'cc.Node') break;
            names.unshift(node._name);
            index = node._parent?.__id__;
        }
        return names.join('/');
    };
    const result = new Map();
    data.forEach((entry, componentIndex) => {
        if (entry?.__type__ !== 'cc.Toggle') return;
        const optionNodeIndex = componentOwner.get(componentIndex);
        const optionPath = nodePath(optionNodeIndex);
        if (!optionPath.startsWith(expectedPrefix) || !/\/Option_[0-3]$/.test(optionPath)) return;
        const mark = data[entry._checkMark?.__id__];
        assert.equal(mark?.__type__, 'cc.Sprite', `${optionPath} checkMark must be a Sprite`);
        const markNodeIndex = mark.node?.__id__;
        const markNode = data[markNodeIndex];
        assert.equal(markNode?._name, 'YesSelect', `${optionPath} must use its YesSelect`);
        assert.equal(markNode?._parent?.__id__, optionNodeIndex, `${optionPath} must not reference another color's selection mark`);
        result.set(Number(optionPath.at(-1)), { optionPath, x: data[optionNodeIndex]._lpos.x });
    });
    assert.deepEqual([...result.keys()].sort(), [0, 1, 2, 3]);
    assert.ok(result.get(0).x < result.get(1).x && result.get(1).x < result.get(2).x && result.get(2).x < result.get(3).x,
        `${expectedPrefix} visual order must remain green, blue, yellow, red`);
}

test('DeskSet four desk colors own their selection marks in 0 green, 1 blue, 2 yellow, 3 red order', () => {
    toggleCheckMarks('assets/Modules/CreateRoom/Prefab/DeskSet.prefab', 'DeskSet/DeskColor');
});

test('UnionRoomFee union and club desk colors each own their selection marks', () => {
    toggleCheckMarks('assets/Club/Prefab/UnionRoomFee.prefab', 'UnionRoomFee/Union/Rules/Base/DeskColor');
    toggleCheckMarks('assets/Club/Prefab/UnionRoomFee.prefab', 'UnionRoomFee/Club/DeskColor');
});

test('Desk atlas retains the authoritative long c_ and round y_ four-color resources', () => {
    const meta = readJson('assets/Club/Atlas/Desk.plist.meta');
    const expected = {
        c_0: '1e525', c_1: '5a92c', c_2: '7769a', c_3: '29f14',
        y_0: 'fc636', y_1: '40dac', y_2: '1c107', y_3: 'fb2e2',
    };
    for (const [name, suffix] of Object.entries(expected)) {
        assert.equal(meta.subMetas[suffix]?.name, name);
        assert.equal(meta.subMetas[suffix]?.uuid, `19845413-f5d5-401e-ac9d-9ce7eeb85976@${suffix}`);
    }
});
