import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const dir = new URL('../../assets/Club/Prefab/', import.meta.url);
const files = fs.readdirSync(dir).filter(name => name.endsWith('.prefab')).sort();
const component = (records, node, type) => (node._components ?? []).map(ref => records[ref.__id__]).find(item => item?.__type__ === type);
const intercepts = (records, node) => {
    const button = component(records, node, 'cc.Button');
    const blocker = component(records, node, 'cc.BlockInputEvents');
    if (button?._enabled && button?._interactable) return 'Button';
    if (blocker?._enabled) return 'BlockInputEvents';
    return '';
};
const EXPECTED_MASKS = [
    'ClubAddUser.prefab#2#Mask#1280#720#45', 'ClubBanDeskMate.prefab#2#Mask#1280#720#45',
    'ClubBelong.prefab#2#Mask#1080#720#45', 'ClubFindRoom.prefab#2#Mask#1480#720#45',
    'ClubMain.prefab#1754#mask#46#46#-', 'ClubMain.prefab#1790#mask#46#46#-',
    'ClubMain.prefab#1826#mask#46#46#-', 'ClubMain.prefab#1862#mask#46#46#-',
    'ClubMain.prefab#1937#mask#350#330#-', 'ClubMsg.prefab#2#Mask#1280#720#45',
    'ClubOwnerModify-001.prefab#3#Mask#100#100#-', 'ClubRoomJoin.prefab#2#Mask#1080#720#45',
    'ClubRule.prefab#3#Mask#1360#760#45', 'ClubSafeBox.prefab#2#Mask#1280#720#45',
    'ClubSafeBox.prefab#159#Mask#63#63#-', 'ClubSet.prefab#2#mask#1280#720#45',
    'DeskSet.prefab#2#Mask#1280#720#45', 'UnionCaptain.prefab#2#Mask#1600#720#45',
    'UnionCaptain.prefab#1245#Mask#1280#720#45', 'UnionCreate.prefab#2#mask#1280#720#45',
    'UnionNone.prefab#2#Mask#1670#760#45', 'UnionRoom.prefab#2#Mask#1280#720#45',
    'UnionRoomFee.prefab#2#Mask#1280#720#45',
    'x x x x x xClubRecordUserDay.prefab#61#mask#250#103#-',
    'x x x x x xClubRecordUserDay.prefab#118#mask#1200#480#-',
    'x x x xUserRecord.prefab#121#Mask#1600#720#45',
];
const EXPECTED_FULLSCREEN = new Map([
    ['ClubAddUser.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'Button']],
    ['ClubBanDeskMate.prefab#2', [true, 45, 0, 0, 0, 0, 2, 'Button']],
    ['ClubBelong.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'Button']],
    ['ClubFindRoom.prefab#2', [true, 45, 0, 0, 0, 0, 1, 'Button']],
    ['ClubMsg.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'Button']],
    ['ClubRoomJoin.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'Button']],
    ['ClubRule.prefab#3', [true, 45, 0, 0, 0, 0, 1, 'Button']],
    ['ClubSafeBox.prefab#2', [true, 45, 0, 0, 0, 0, 2, 'Button']],
    ['ClubSet.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'BlockInputEvents']],
    ['DeskSet.prefab#2', [true, 45, 0, 0, 0, 0, 1, 'BlockInputEvents']],
    ['UnionCaptain.prefab#2', [true, 45, -160, -160, 0, 0, 1, 'Button']],
    ['UnionCaptain.prefab#1245', [true, 45, -590, -590, -310, -310, 1245, 'Button']],
    ['UnionCreate.prefab#2', [true, 45, 100, 100, 0, 0, 1, 'Button']],
    ['UnionNone.prefab#2', [true, 45, -195, -195, -20, -20, 2, 'Button']],
    ['UnionRoom.prefab#2', [true, 45, 0, 0, 0, 0, 1, 'BlockInputEvents']],
    ['UnionRoomFee.prefab#2', [true, 45, 0, 0, 0, 0, 1, 'BlockInputEvents']],
    ['x x x xUserRecord.prefab#121', [true, 45, 0, 0, 0, 0, 121, 'Button']],
]);

test('all Club Mask nodes are classified and fullscreen masks have an interception owner', () => {
    const audit = [], manifest = [];
    for (const file of files) {
        const records = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));
        for (let index = 0; index < records.length; index += 1) {
            const node = records[index];
            if (node?.__type__ !== 'cc.Node' || !/mask/i.test(node._name)) continue;
            const transform = component(records, node, 'cc.UITransform');
            const widget = component(records, node, 'cc.Widget');
            const fullscreen = widget?._alignFlags === 45 && transform?._contentSize?.height >= 650;
            manifest.push(`${file}#${index}#${node._name}#${transform?._contentSize?.width ?? '-'}#${transform?._contentSize?.height ?? '-'}#${widget?._alignFlags ?? '-'}`);
            let owner = intercepts(records, node) ? 'self' : '';
            let ownerType = intercepts(records, node);
            let ownerIndex = owner ? index : -1;
            let parent = node;
            while (!owner && Number.isInteger(parent?._parent?.__id__)) {
                parent = records[parent._parent.__id__];
                if (intercepts(records, parent)) { owner = 'ancestor'; ownerType = intercepts(records, parent); ownerIndex = records.indexOf(parent); }
            }
            audit.push({ file, index, name: node._name, fullscreen, owner, ownerType });
            if (fullscreen) assert.ok(owner, `${file}#${index} fullscreen Mask has no input interception`);
            const expected = EXPECTED_FULLSCREEN.get(`${file}#${index}`);
            if (expected) {
                assert.deepEqual([widget._enabled, widget._alignFlags, widget._left, widget._right, widget._top, widget._bottom], expected.slice(0, 6));
                assert.equal(ownerIndex, expected[6], `${file}#${index} interceptor node changed`);
                assert.equal(ownerType, expected[7], `${file}#${index} interceptor type changed`);
            }
        }
    }
    assert.deepEqual(manifest, EXPECTED_MASKS);
    assert.equal(audit.filter(row => row.fullscreen).length, EXPECTED_FULLSCREEN.size);
    const report = audit.find(row => row.file === 'UnionCaptain.prefab' && row.index === 1245);
    assert.deepEqual(report && { fullscreen: report.fullscreen, owner: report.owner, ownerType: report.ownerType },
        { fullscreen: true, owner: 'self', ownerType: 'Button' });
});

test('all known fullscreen roots have an active local or authored background interceptor', () => {
    const expected = [
        ['ClubMain.prefab', 'Bg', 'Button'], ['ClubSelect.prefab', 'Bg', 'Button'],
        ['Skin2UserRaceRankInfo.prefab', 'img_black', 'Button'],
        ['UnionRoomCfgMsg.prefab', 'InputBlocker', 'Button'], ['x x x xClubBan.prefab', 'InputBlocker', 'Button'],
    ];
    for (const [file, name, type] of expected) {
        const records = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));
        const node = records.find(item => item?.__type__ === 'cc.Node' && item._name === name);
        assert.ok(node, `${file} missing interception node ${name}`);
        assert.equal(intercepts(records, node), type, `${file}/${name} interceptor inactive`);
    }
    const waitRoom = JSON.parse(fs.readFileSync(new URL('ClubWaitRoom.prefab', dir), 'utf8'));
    assert.equal(intercepts(waitRoom, waitRoom[1]), '', 'embedded ClubWaitRoom root must not steal child controls');
    const clubMain = JSON.parse(fs.readFileSync(new URL('ClubMain.prefab', dir), 'utf8'));
    const embedded = clubMain.find(item => item?.__type__ === 'cc.Node' && item._name === 'ClubWaitRoom');
    const background = clubMain.find(item => item?.__type__ === 'cc.Node' && item._name === 'Bg');
    assert.ok(embedded && background && intercepts(clubMain, background) === 'Button');
});

test('pointer hit model keeps child buttons usable and stops report background at its local mask', () => {
    const records = JSON.parse(fs.readFileSync(new URL('UnionCaptain.prefab', dir), 'utf8'));
    const reportMask = records[1245];
    const closeNode = records.find(item => item?.__type__ === 'cc.Node' && item._name === 'Btn_Close'
        && Number.isInteger(item._parent?.__id__) && records[item._parent.__id__]?._name === 'Popup');
    const root = records[1];
    const calls = { reportClose: 0, reportChild: 0, formClose: 0, lobby: 0 };
    const dispatch = (hitStack, handlers) => {
        for (const node of hitStack) {
            const button = component(records, node, 'cc.Button');
            const blocker = component(records, node, 'cc.BlockInputEvents');
            if (button?._enabled && button?._interactable) {
                handlers.get(node)?.();
                return;
            }
            if (blocker?._enabled) return;
        }
        calls.lobby += 1;
    };
    dispatch([reportMask, root], new Map([[reportMask, () => { calls.reportClose += 1; }], [root, () => { calls.formClose += 1; }]]));
    assert.deepEqual(calls, { reportClose: 1, reportChild: 0, formClose: 0, lobby: 0 });
    dispatch([closeNode, reportMask, root], new Map([[closeNode, () => { calls.reportChild += 1; }], [reportMask, () => { calls.reportClose += 1; }], [root, () => { calls.formClose += 1; }]]));
    assert.deepEqual(calls, { reportClose: 1, reportChild: 1, formClose: 0, lobby: 0 });
    dispatch([reportMask, root], new Map());
    assert.equal(calls.lobby, 0, 'background pointer must not reach the restored lobby');
});
