import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const json = relative => JSON.parse(read(relative));

test('ClubMain and UnionMgr enter current UnionRoom before unified CreateRoom', () => {
    const main = read('assets/Club/Code/Runtime/LegacyClubMainController.ts');
    const manager = read('assets/Club/Code/Runtime/UnionMgrController.ts');
    const legacyRooms = read('assets/Club/Code/Runtime/LegacyClubRoomManagementController.ts');
    const selector = read('assets/Club/Code/Runtime/UnionRoomController.ts');
    assert.match(main, /node\('Btn_Room'\), \(\) => \{ void this\.forms\.show\('ui\/club\/UnionRoom'/);
    assert.match(main, /mode: Number\(this\.club\?\.unionId \?\? 0\) > 0 \? 'union' : 'club'/);
    assert.match(manager, /forms\.show\('ui\/club\/UnionRoom'/);
    assert.match(manager, /mode: 'union', roomFeeMode: 'union'/);
    assert.match(legacyRooms, /if \(!room\) \{[\s\S]*forms\.show\('ui\/club\/UnionRoom'/);
    assert.match(selector, /forms\.show\('UICreateRoom'/);
    assert.match(selector, /mode, roomFeeMode: mode/);
    assert.doesNotMatch(main, /node\('Btn_Room'\), \(\) => this\.openRoomManagement\(\)/);
});

test('current UnionRoom physical asset and route are unique and loadable', () => {
    const prefab = json('assets/Club/Prefab/UnionRoom.prefab');
    const meta = json('assets/Club/Prefab/UnionRoom.prefab.meta');
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    const nativeMap = json('assets/Common/Config/NativeMaps/prefab-path-map.json');
    assert.equal(prefab.find(row => row?.__type__ === 'cc.Node' && row._name === 'UnionRoom')?._name, 'UnionRoom');
    assert.match(meta.uuid, /^[0-9a-f-]{36}$/);
    assert.match(registry, /UnionRoom: \{ bundle: 'club', asset: 'Prefab\/UnionRoom' \}/);
    assert.equal(nativeMap['ui/club/UnionRoom.prefab'], 'native-ui/club/default/UnionRoom');
});

test('UnionRoom delegates fee identity explicitly to current CreateRoom and UnionRoomFee chain', () => {
    const selector = read('assets/Club/Code/Runtime/UnionRoomController.ts');
    const create = read('assets/Modules/CreateRoom/Code/PlaySelectorController.ts');
    const fee = read('assets/Club/Code/Runtime/UnionRoomFeeController.ts');
    assert.match(selector, /templateRoomMode: true/);
    assert.match(selector, /clubId: Number\(this\.context\.clubId \?\? this\.context\.id\)/);
    assert.match(selector, /unionId: Number\(this\.context\.unionId \?\? 0\)/);
    assert.match(create, /forms\.show\('ui\/club\/UnionRoomFee'/);
    assert.match(fee, /protocol = 'club\.CClubCreateGameSet'/);
    assert.match(fee, /protocol = 'union\.CUnionCreateRoom'/);
});
