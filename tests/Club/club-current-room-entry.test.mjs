import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const main = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');
const prefab = readFileSync(new URL('../../assets/Club/Prefab/ClubMain.prefab', import.meta.url), 'utf8');
const serialized = JSON.parse(prefab);

function child(node, name) {
    return node?._children?.map((ref) => serialized[ref.__id__]).find((candidate) => candidate?._name === name) ?? null;
}

function at(root, path) {
    return path.split('/').reduce((node, name) => child(node, name), root);
}

function componentTypes(node) {
    return (node?._components ?? []).map((ref) => serialized[ref.__id__]?.__type__);
}

test('当前房间提示层仅供等待进入玩法使用', () => {
    const checkCurrentRoom = main.match(/private async checkCurrentRoom\(\): Promise<void> \{[\s\S]*?\n    \}/)?.[0] ?? '';
    assert.match(checkCurrentRoom, /this\.isWaitingEntry\(room\)/,
        '恢复亲友圈时只有等待进入房间才能显示 ClubWaitRoom');
    assert.match(checkCurrentRoom, /this\.openCurrentRoomDetails\(room\)/);
    assert.doesNotMatch(main, /forms\.register\('ui\/club\/UIClubInRoom'/,
        'ClubWaitRoom 内嵌后不得继续注册独立 ClubInRoom 表单');
    assert.match(main, /node\('ClubWaitRoom'\)/);
    assert.match(prefab, /"_name": "ClubWaitRoom"/);
    assert.match(main, /this\.find\(root, 'Btn_ExitRoom'\)/);
    assert.match(main, /this\.find\(root, 'Btn_RoRoom'\)/);
    assert.match(main, /this\.find\(root, 'BtnShowMore'\)/);
    assert.match(main, /this\.find\(root, 'Users'\)/);
    assert.match(main, /Table\/DeskInfo\/RoomName/);
    assert.match(main, /Users\/List\/user_\$\{index\}/);
    assert.doesNotMatch(main, /this\.find\(root, 'data\//,
        'ClubWaitRoom 已直接承载当前预制体子节点，不得保留旧 data 中间层路径');
});

test('ClubMain内嵌等待桌使用当前真实层级和交互组件', () => {
    const root = serialized.find((item) => item?.__type__ === 'cc.Node' && item._name === 'ClubMain');
    const right = child(root, 'Right');
    assert.deepEqual(right?._children ?? [], [], 'retired Right/RoomDetails tree must not remain reachable');
    const waitRoom = child(root, 'ClubWaitRoom');
    assert.ok(waitRoom, 'ClubWaitRoom must be embedded directly below ClubMain');
    for (const path of ['BtnShowMore', 'Btn_ExitRoom', 'Btn_RoRoom']) {
        assert.ok(componentTypes(at(waitRoom, path)).includes('cc.Button'), `${path} must remain clickable`);
    }
    for (const path of [
        'BtnShowMore/UserNum', 'Table/DeskInfo/RoomName', 'Table/DeskInfo/RoundInfo',
        'Table/DeskInfo/BaseScore/Ante', 'Table/DeskInfo/GameName', 'Users/List/user_0/lb_name',
        'Users/List/user_7/lb_name',
    ]) assert.ok(at(waitRoom, path), `missing current ClubWaitRoom node: ${path}`);
    assert.doesNotMatch(main, /node\('RoomDetails'\)|btn_exitroom|btn_goroom|mask\/userlist|table\/lb_roomName/,
        'removed RoomDetails hierarchy must not remain as a fallback');
});

test('已入座的俱乐部房间仍经大厅权威 join 取得完整游戏票据', () => {
    const goCurrentRoom = main.match(/private goCurrentRoom\(\): void \{[\s\S]*?\n    \}/)?.[0] ?? '';
    assert.match(goCurrentRoom, /legacy-club-join-room/);
    assert.doesNotMatch(goCurrentRoom, /open-authoritative-subgame/,
        '俱乐部当前房间信息不是完整 handoff，不得直接启动游戏');
    assert.match(goCurrentRoom, /room\.roomId \?\? room\.roomID/,
        '刷新恢复的旧协议房间号必须统一为 roomId');
    assert.match(goCurrentRoom, /unionId/);
    assert.match(goCurrentRoom, /entryOrigin/);
    assert.match(goCurrentRoom, /returnContext: \{ clubId, unionId \}/);
});
