import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(new URL('../../', import.meta.url).pathname);
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const json = relative => JSON.parse(read(relative));
const allMetaUuids = directory => fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) return allMetaUuids(absolute);
    if (!entry.name.endsWith('.meta')) return [];
    return [JSON.parse(fs.readFileSync(absolute, 'utf8')).uuid].filter(Boolean);
});

const resources = [
    ['UnionMgr', '4497958a-c932-4f23-83e8-11d0eacad2e7', 'UnionMgrController', 'UnionMgrController.ts'],
    ['ClubDynamic', '01b1e77f-55fe-4f97-a8b5-8979f3d4d5d7', 'ClubDynamicController', 'ClubDynamicController.ts'],
    ['ClubUsers', 'caa18859-79c1-49ab-af39-c5c21d889b73', 'ClubUsersController', 'ClubUsersController.ts'],
    ['ClubSelect', '461ccdb2-9214-498b-bb03-863e532d9f46', 'ClubSelectController', 'ClubSelectController.ts'],
];

test('current club resource names, UUIDs, controllers and routes are unique', () => {
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    for (const [name, uuid, className, file] of resources) {
        assert.equal(json(`assets/Club/Prefab/${name}.prefab.meta`).uuid, uuid);
        const prefab = json(`assets/Club/Prefab/${name}.prefab`);
        const rootNode = prefab[prefab[0].data.__id__];
        assert.equal(rootNode._name, name);
        const controller = read(`assets/Club/Code/Runtime/${file}`);
        assert.match(controller, new RegExp(`export class ${className}\\b`));
        assert.match(registry, new RegExp(`${name}: \\{ bundle: 'club', asset: 'Prefab/${name}' \\}`));
    }
    for (const retired of ['ClubAllianceManager', 'UnionDynamic', 'ClubMembers', 'ClubSwitch']) {
        assert.equal(fs.existsSync(path.join(root, `assets/Club/Prefab/${retired}.prefab`)), false);
        assert.equal(fs.existsSync(path.join(root, `assets/Club/Prefab/${retired}.prefab.meta`)), false);
    }
    assert.equal(json('assets/Club/Code/Runtime/ClubDynamicController.ts.meta').uuid,
        'a4939594-e33e-4687-8bb1-1cf80d2a30e9');
    assert.equal(fs.existsSync(path.join(root, 'assets/Club/Code/Runtime/UnionDynamicController.ts')), false);
    assert.equal(fs.existsSync(path.join(root, 'assets/Club/Code/Runtime/UnionDynamicController.ts.meta')), false);
    const allMeta = allMetaUuids(path.join(root, 'assets'));
    assert.equal(allMeta.filter(uuid => uuid === '01b1e77f-55fe-4f97-a8b5-8979f3d4d5d7').length, 1);
    assert.equal(allMeta.filter(uuid => uuid === 'a4939594-e33e-4687-8bb1-1cf80d2a30e9').length, 1);
});

test('ClubMain has one Btn_Set entry and no retired management or skin entry', () => {
    const prefab = json('assets/Club/Prefab/ClubMain.prefab');
    const nodes = prefab.filter(row => row?.__type__ === 'cc.Node');
    assert.equal(nodes.filter(row => row._name === 'Btn_Set').length, 1);
    assert.equal(nodes.some(row => row._name === 'Btn_Manage' || row._name === 'Btn_Skin'), false);
    const main = read('assets/Club/Code/Runtime/LegacyClubMainController.ts');
    assert.match(main, /onClick\(node\('Btn_Set'\)/);
    assert.match(main, /forms\.show\('ui\/club\/ClubSet'/);
    assert.doesNotMatch(main, /Btn_Manage|Btn_Skin|UIClubHuanPi|ui\/club\/ClubAdmin/);
});

test('ClubSet prefab exposes exactly the current management and skin controls', () => {
    const prefab = json('assets/Club/Prefab/ClubSet.prefab');
    const buttons = [];
    for (const row of prefab) {
        if (row?.__type__ !== 'cc.Node') continue;
        if ((row._components ?? []).some(ref => prefab[ref.__id__]?.__type__ === 'cc.Button')) buttons.push(row._name);
    }
    assert.deepEqual(buttons.sort(), ['1', '2', '3', '4', 'Btn_Close', 'Btn_DissolveClub', 'Btn_OutClub'].sort());
    const controller = read('assets/Club/Code/Runtime/ClubSetController.ts');
    for (const name of buttons) assert.ok(controller.includes(`'${name}'`) || controller.includes('String(index + 1)'), name);
});
