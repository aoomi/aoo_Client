import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(import.meta.dirname, '../..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function prefabNodes(relative) {
    const serialized = JSON.parse(read(relative));
    const byRef = (ref) => ref && Number.isInteger(ref.__id__) ? serialized[ref.__id__] : null;
    const rootNode = serialized.find(item => item?.__type__ === 'cc.Node' && item._name === 'UnionCaptain');
    const paths = new Set();
    const visit = (node, parent = '') => {
        if (!node || node.__type__ !== 'cc.Node') return;
        const current = `${parent}/${node._name}`;
        paths.add(current);
        for (const child of node._children ?? []) visit(byRef(child), current);
    };
    visit(rootNode);
    return paths;
}

function unionCaptainPrefabContract() {
    const serialized = JSON.parse(read('assets/Club/Prefab/UnionCaptain.prefab'));
    const byRef = (ref) => ref && Number.isInteger(ref.__id__) ? serialized[ref.__id__] : null;
    const rootNode = serialized.find(item => item?.__type__ === 'cc.Node' && item._name === 'UnionCaptain');
    const records = [];
    const visit = (node, parent = '', parentActive = true) => {
        if (!node || node.__type__ !== 'cc.Node') return;
        const current = `${parent}/${node._name}`;
        const active = parentActive && node._active !== false;
        const components = (node._components ?? []).map(byRef).filter(Boolean);
        records.push({ node, path: current, active, components });
        for (const child of node._children ?? []) visit(byRef(child), current, active);
    };
    visit(rootNode);
    return records;
}

test('UnionCaptain rename preserves UUID and owns the current form route', () => {
    assert.equal(fs.existsSync(path.join(root, 'assets/Club/Prefab/ClubCaptain.prefab')), false);
    assert.equal(fs.existsSync(path.join(root, 'assets/Club/Code/Runtime/LegacyClubPromotionController.ts')), false);
    const meta = JSON.parse(read('assets/Club/Prefab/UnionCaptain.prefab.meta'));
    assert.equal(meta.uuid, 'ada52fbd-513c-45a4-8d48-c0582290a01e');
    assert.equal(meta.userData.syncNodeName, 'UnionCaptain');
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    assert.match(registry, /UnionCaptain:\s*\{ bundle: 'club', asset: 'Prefab\/UnionCaptain' \}/);
    const main = read('assets/Club/Code/Runtime/LegacyClubMainController.ts');
    assert.match(main, /import \{ UnionCaptainController \} from '\.\/UnionCaptainController'/);
    assert.match(main, /'ui\/club\/UnionCaptain'/);
});

test('current UnionCaptain controls and embedded report are bound by exact paths', () => {
    const paths = prefabNodes('assets/Club/Prefab/UnionCaptain.prefab');
    for (const expected of [
        '/UnionCaptain/Bottom/FindUser/EditBox',
        '/UnionCaptain/Bottom/Btn_Find',
        '/UnionCaptain/Bottom/Btn_AddCaptain',
        '/UnionCaptain/Bottom/Btn_ShowSet',
        '/UnionCaptain/Bottom/Btn_Report',
        '/UnionCaptain/Right/Msg/Demo/Data/UserInfo/Name',
        '/UnionCaptain/Right/Msg/Demo/Data/UserInfo/ID',
        '/UnionCaptain/Right/Msg/Demo/Data/UserCent',
        '/UnionCaptain/Right/Msg/Demo/Data/TeamAllCent',
        '/UnionCaptain/SecondaryPopup/Report/Popup/Btn_Close',
        '/UnionCaptain/SecondaryPopup/Report/Msg/Layout',
        '/UnionCaptain/SecondaryPopup/Report/Msg/Demo',
    ]) assert.ok(paths.has(expected), `missing ${expected}`);

    const source = read('assets/Club/Code/Runtime/UnionCaptainController.ts');
    assert.match(source, /this\.click\(form\.node, 'btn_search'/);
    assert.match(source, /this\.click\(form\.node, 'btn_addPromoter'/);
    assert.match(source, /this\.click\(form\.node, 'btn_setShowData'/);
    assert.match(source, /captainPath\(root, 'Bottom\/Btn_Report'\)/);
    assert.match(source, /'club\.CClubPromotionLevelReportForm'/);
    assert.match(source, /const protocol = query \? 'club\.CClubPromotionLevelIncludeAll'/);
    assert.match(source, /query: query \? '' : query, type: this\.type/);
    assert.match(source, /row\.displayId, row\.pid, row\.remarkName, row\.playerName, row\.name/);
    assert.doesNotMatch(source, /forms\.show\('ui\/club\/ClubCaptain'/);
    assert.doesNotMatch(source, /lb_curSportPoint:\s*'ClubCent'/);
    assert.doesNotMatch(source, /lb_sumSportPoint:\s*'ClubAllCent'/);
});

test('current Demo exposes only controller-owned interactive buttons and twelve data labels', () => {
    const prefix = '/UnionCaptain/Right/Msg/Demo';
    const records = unionCaptainPrefabContract().filter(record => record.path === prefix || record.path.startsWith(`${prefix}/`));
    const labels = records
        .filter(record => record.active && record.components.some(component => component.__type__ === 'cc.Label' && component._enabled !== false))
        .map(record => record.path)
        .sort();
    assert.deepEqual(labels, [
        '/UnionCaptain/Right/Msg/Demo/Data/BigWinNum',
        '/UnionCaptain/Right/Msg/Demo/Data/Commission',
        '/UnionCaptain/Right/Msg/Demo/Data/ContributionCent',
        '/UnionCaptain/Right/Msg/Demo/Data/Record',
        '/UnionCaptain/Right/Msg/Demo/Data/RoomNum',
        '/UnionCaptain/Right/Msg/Demo/Data/TeamAllCent',
        '/UnionCaptain/Right/Msg/Demo/Data/TeamWarning',
        '/UnionCaptain/Right/Msg/Demo/Data/UserCent',
        '/UnionCaptain/Right/Msg/Demo/Data/UserInfo/ID',
        '/UnionCaptain/Right/Msg/Demo/Data/UserInfo/Name',
        '/UnionCaptain/Right/Msg/Demo/Data/UserNum',
        '/UnionCaptain/Right/Msg/Demo/Data/UserWarning',
    ]);

    const activeButtons = records
        .filter(record => record.active && record.components.some(component => component.__type__ === 'cc.Button'
            && component._enabled !== false && component._interactable !== false))
        .map(record => record.node._name)
        .sort();
    const ownership = {
        Btn_Audit: 'btn_Examine', Btn_Belong: 'btn_changePromoter', Btn_CancelCaptain: 'btn_cancelPromoter',
        Btn_Commission: 'btn_bmffc', Btn_Del: 'btn_delPromoter', Btn_Dynamic: 'btn_jjdz',
        Btn_ModifyCent: 'btn_setClubCent', Btn_MyCommission: 'btn_selfFenCheng', Btn_Permission: 'btn_powerOp',
        Btn_UserWarning: 'btn_spWarningPersonal', Btn_Record: 'btn_record',
        Btn_SetCaptain: 'btn_setPromoter', Btn_Show: 'btn_ShowBtn', Btn_SubordinateUser: 'btn_xiaji',
        Btn_TeamWarning: 'btn_ClubCentWarning',
    };
    assert.deepEqual(activeButtons, Object.keys(ownership).sort());

    const source = read('assets/Club/Code/Runtime/UnionCaptainController.ts');
    for (const [nodeName, alias] of Object.entries(ownership)) {
        assert.match(source, new RegExp(`${alias}: '${nodeName}'`), `${nodeName} must have one exact alias`);
        assert.match(source, new RegExp(`(?:this\\.action\\(scope, control, '${alias}'|this\\.rowClick\\(scope, node, '${alias}')`), `${nodeName} must be bound`);
    }

    for (const nodeName of ['Btn_BaseShare', 'Btn_SetMgr', 'Btn_CancelMgr']) {
        const retired = records.find(record => record.node._name === nodeName);
        assert.ok(retired, `${nodeName} artwork node must remain in the prefab`);
        assert.equal(retired.node._active, false, `unowned ${nodeName} interaction must be inactive`);
        assert.ok(retired.components.some(component => component.__type__ === 'cc.Button'), `${nodeName} retains its authored Button component`);
    }
    assert.doesNotMatch(source, /BaseShare|基础分成|Btn_SetMgr|Btn_CancelMgr|setPromotionManager/);
});

test('display settings uses its authored toggle names while row and title fields use current semantic names', () => {
    const records = unionCaptainPrefabContract();
    const primary = '/UnionCaptain/SecondaryPopup/ShowSet/AllToggleNode';
    const secondary = '/UnionCaptain/SecondaryPopup/ShowSet/AecondToggleNode';
    const toggles = records
        .filter(record => record.components.some(component => component.__type__ === 'cc.Toggle' && component._enabled !== false))
        .map(record => record.path)
        .filter(path => path.startsWith(`${primary}/`) || path.startsWith(`${secondary}/`))
        .sort();
    assert.deepEqual(toggles, [
        `${secondary}/MyCommission`, `${secondary}/UserWarning`, `${secondary}/TeamWarning`,
        `${primary}/ClubAllCent`, `${primary}/ClubCent`, `${primary}/Commission`, `${primary}/ContributionCent`,
        `${primary}/UserWarning`, `${primary}/Record`, `${primary}/RoomNum`, `${primary}/TeamWarning`,
    ].sort());
    assert.equal(toggles.includes(`${primary}/UserCent`), false);
    assert.equal(toggles.includes(`${primary}/TeamAllCent`), false);

    const source = read('assets/Club/Code/Runtime/UnionCaptainController.ts');
    assert.match(source, /name: 'UserCent', row: 'UserCent', toggle: 'ClubCent'/);
    assert.match(source, /name: 'TeamAllCent', row: 'TeamAllCent', toggle: 'ClubAllCent'/);
    assert.match(source, /required\(`\$\{primaryPath\}\/\$\{column\.toggle\}`/);
    assert.match(source, /required\(`\$\{titlePath\}\/\$\{column\.name\}`/);
    assert.doesNotMatch(source, /captainRequired\(/);
});

test('four captain action routes resolve current prefabs and every attached EditBox owns valid label nodes', () => {
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    assert.match(registry, /ClubDynamic: \{ bundle: 'club', asset: 'Prefab\/ClubDynamic' \}/);
    assert.match(registry, /UIPromoterAllReport: \{ bundle: 'club', asset: 'Prefab\/x x x x x xPromoterAllReport' \}/);
    assert.match(registry, /UIPromoterPowerOp: \{ bundle: 'club', asset: 'Prefab\/PromoterPowerOp' \}/);
    assert.match(registry, /UIUserSetBaoMingFei: \{ bundle: 'club', asset: 'Prefab\/UserSelfBaoMingFei' \}/);

    for (const relative of [
        'assets/Club/Prefab/UnionCaptain.prefab',
        'assets/Club/Prefab/ClubDynamic.prefab',
        'assets/Club/Prefab/x x x x x xPromoterAllReport.prefab',
        'assets/Club/Prefab/PromoterPowerOp.prefab',
        'assets/Club/Prefab/UserSelfBaoMingFei.prefab',
    ]) {
        const serialized = JSON.parse(read(relative));
        const byRef = ref => ref && Number.isInteger(ref.__id__) ? serialized[ref.__id__] : null;
        const nodes = serialized.map((item, index) => item?.__type__ === 'cc.Node' ? [index, item] : null).filter(Boolean);
        const attached = new Set(nodes.flatMap(([, node]) => (node._components ?? []).map(ref => ref.__id__)));
        for (const componentId of attached) {
            const edit = serialized[componentId];
            if (edit?.__type__ !== 'cc.EditBox' || edit._enabled === false) continue;
            for (const key of ['_textLabel', '_placeholderLabel']) {
                const label = byRef(edit[key]);
                assert.equal(label?.__type__, 'cc.Label', `${relative} ${key} must reference a Label`);
                const labelNode = byRef(label?.node);
                assert.equal(labelNode?.__type__, 'cc.Node', `${relative} ${key} Label must own a Node`);
                assert.ok(labelNode?._parent, `${relative} ${key} Label node must be parented`);
                const components = (labelNode?._components ?? []).map(byRef);
                assert.ok(components.some(component => component?.__type__ === 'cc.UITransform' && component._enabled !== false), `${relative} ${key} Label node needs UITransform`);
            }
        }
    }

    const captain = JSON.parse(read('assets/Club/Prefab/UnionCaptain.prefab'));
    const rootNode = captain[captain[0].data.__id__];
    const rootTypes = rootNode._components.map(ref => captain[ref.__id__]?.__type__);
    assert.equal(rootTypes.includes('cc.EditBox'), false, 'UnionCaptain root must not carry an orphan EditBox');
});

test('display settings save is guarded and sends exactly one mutation', () => {
    const source = read('assets/Club/Code/Runtime/UnionCaptainController.ts');
    const method = source.slice(source.indexOf('private async saveCaptainColumns'), source.indexOf('private showManager'));
    assert.match(method, /savingCaptainColumns/);
    assert.equal((method.match(/CClubSavePromotionShowLits/g) ?? []).length, 1);
});
