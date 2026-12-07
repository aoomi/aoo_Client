import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');
const prefab = JSON.parse(read('assets/Club/Prefab/ClubBelong.prefab'));
const byId = (reference) => prefab[reference.__id__];

function nodePath(node) {
    const names = [];
    for (let current = node; current; current = current._parent ? byId(current._parent) : null) names.push(current._name);
    return names.reverse().join('/');
}

const nodes = new Map(prefab.filter((item) => item?.__type__ === 'cc.Node').map((node) => [nodePath(node), node]));
const component = (path, type) => (nodes.get(path)?._components ?? []).map(byId).find((item) => item?.__type__ === type);

test('ClubBelong current prefab exposes exactly the controls consumed by the ownership flow', () => {
    assert.equal(nodes.get('ClubBelong')?._name, 'ClubBelong');
    for (const path of ['Popup/Btn_Close', 'SearchUser/Btn_Find', 'Btn_Confirm']) {
        assert.ok(component(`ClubBelong/${path}`, 'cc.Button'), `${path} missing Button`);
    }
    assert.ok(component('ClubBelong/SearchUser/EditBox', 'cc.EditBox'));
    for (const path of ['User/Name', 'User/ID', 'CurrentOwner/UserInfo', 'Btn_Confirm/Label']) {
        assert.ok(component(`ClubBelong/${path}`, 'cc.Label'), `${path} missing Label`);
    }
});

test('every active ClubBelong interactive component has an explicit current owner', () => {
    const interactive = [];
    for (const [path, node] of nodes) {
        if (node._active === false) continue;
        for (const reference of node._components ?? []) {
            const value = byId(reference);
            if (['cc.Button', 'cc.EditBox', 'cc.Toggle'].includes(value?.__type__)) interactive.push(`${path}|${value.__type__}`);
        }
    }
    assert.deepEqual(interactive.sort(), [
        'ClubBelong/Btn_Confirm|cc.Button',
        'ClubBelong/Popup/Btn_Close|cc.Button',
        'ClubBelong/SearchUser/Btn_Find|cc.Button',
        'ClubBelong/SearchUser/EditBox|cc.Button',
        'ClubBelong/SearchUser/EditBox|cc.EditBox',
        'ClubBelong/ToggleContainer/toggle2|cc.Toggle',
        'ClubBelong|cc.Button',
        'ClubBelong|cc.EditBox',
    ].sort());
    // Controller events: close/find/confirm. Controller field: search EditBox.
    // Runtime-disabled authored residue: root Button/EditBox, EditBox Button and toggle2.
});

test('current ownership entry routes and bindings use ClubBelong without the retired default route', () => {
    const captain = read('assets/Club/Code/Runtime/UnionCaptainController.ts');
    const members = read('assets/Club/Code/Runtime/ClubUsersController.ts');
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    const nativeMap = JSON.parse(read('assets/Common/Config/NativeMaps/prefab-path-map.json'));
    for (const source of [captain, members]) assert.match(source, /ui\/club\/ClubBelong/);
    assert.doesNotMatch(captain, /ui\/club\/ClubPromoterSet/);
    assert.doesNotMatch(members, /ui\/club\/ClubPromoterSet/);
    for (const path of ['Popup/Btn_Close', 'SearchUser/EditBox', 'SearchUser/Btn_Find', 'User/Name', 'User/ID', 'CurrentOwner/UserInfo', 'Btn_Confirm']) {
        assert.match(captain, new RegExp(path.replace('/', '\\/')));
    }
    assert.match(registry, /ClubBelong:\s*\{ bundle: 'club', asset: 'Prefab\/ClubBelong' \}/);
    assert.equal(nativeMap['ui/club/ClubBelong.prefab'], 'native-ui/club/default/ClubBelong');
    assert.equal(nativeMap['ui/club/ClubPromoterSet.prefab'], undefined);
});
