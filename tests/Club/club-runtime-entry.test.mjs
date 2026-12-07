import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '../../assets');
const read = (relative) => fs.readFileSync(path.join(assets, relative), 'utf8');
const expectAll = (source, tokens, label) => {
    for (const token of tokens) assert.ok(source.includes(token), `${label}: missing ${token}`);
};

const authorityDirectory = path.join(assets, 'Club/Code/Runtime');
const authoritySources = fs.existsSync(authorityDirectory)
    ? fs.readdirSync(authorityDirectory).filter((name) => name.endsWith('Controller.ts')).sort()
    : [];
assert.deepEqual(authoritySources, [
    'ClubAddUserController.ts',
    'ClubDynamicController.ts',
    'ClubUsersController.ts',
    'ClubSelectController.ts',
    'ClubSetController.ts',
    'LegacyClubCentController.ts',
    'LegacyClubForbidController.ts',
    'LegacyClubMainController.ts',
    'LegacyClubUserRecordController.ts',
    'LegacyClubRecordListController.ts',
    'LegacyClubRecordUserController.ts',
    'LegacyClubRecordUserDayController.ts',
    'LegacyClubReportController.ts',
    'LegacyClubRoomManagementController.ts',
    'LegacyJoinClubController.ts',
    'LegacyJoinUnionController.ts',
    'LegacyRecordAllResultController.ts',
    'LegacyUnionClubReportController.ts',
    'LegacyUnionCreateController.ts',
    'LegacyUnionInfoPopupController.ts',
    'LegacyUnionInviteController.ts',
    'LegacyUnionZhongzhiManagerController.ts',
    'LegacyUnionZhongzhiRankController.ts',
    'UnionCaptainController.ts',
    'UnionMemberListController.ts',
    'UnionMgrController.ts',
    'UnionRoomController.ts',
    'UnionRoomFeeController.ts',
], 'Club must own exactly the current controller set');
assert.ok(!fs.existsSync(path.join(authorityDirectory, 'LegacyClubCreateRoomController.ts')),
    'retired Club room-create controller must not return beside the unified Hall flow');
const formerCommonDirectory = path.join(assets, 'Common/Code/Runtime/CompatibilityApp/club');
const commonBusinessSources = fs.existsSync(formerCommonDirectory)
    ? fs.readdirSync(formerCommonDirectory).filter((name) => name.endsWith('.ts'))
    : [];
assert.deepEqual(commonBusinessSources, [], 'Common must not retain Club business implementation');
for (const sourceName of authoritySources) {
    const source = read(`Club/Code/Runtime/${sourceName}`);
    assert.doesNotMatch(source, /Lobby\/Code|CompatibilityApp\/club/,
        `${sourceName} must not create a Club/Lobby or Common/Club cycle`);
}

const lobby = read('Lobby/Code/LobbyScreenController.ts');
expectAll(lobby, [
    "./ClubList/LobbyClubEntryController",
    'new LobbyClubEntryController(',
    'this.clubEntry.install()',
], 'production entry');

const entry = read('Lobby/Code/ClubList/LobbyClubEntryController.ts');
expectAll(entry, [
    "forms.register('UILobbyClubList'",
    "form.find('CreatecCub')",
    "CreatecCub/Create/Found/EditBox",
    "Popup/Close",
    "createPanel.getChildByPath('Create/Confirm')",
    'new LegacyJoinClubController(',
    "client.request<ClubDetail>('club.CClubCreate'",
    'this.top.setRoomCard(balance)',
    "forms.show('UIMessage_Drift'",
], 'create/join/entry feedback');
assert.match(entry, /new LegacyClubMainController\([\s\S]*Number\(this\.accountId\),/,
    'club runtime must inject authenticated accountId separately from the public display playerId');
assert.doesNotMatch(entry, /Popup\/Tag\/Close/, 'retired create-popup close hierarchy must not return');
assert.doesNotMatch(entry, /forms\.register\('ui\/club\/UIClubCreate'/,
    'create-club popup must use LobbyClubList/CreatecCub instead of the retired standalone form');
const lobbyList = read('Lobby/Code/ClubList/LobbyClubListController.ts');
expectAll(lobbyList, ['Body/List/View/Content', 'Body/Actions/Create', 'Body/Actions/Join'], 'lobby club-list prefab contract');
assert.doesNotMatch(entry, /getDiamond\(\)\s*<\s*100/, 'client must not pre-block club creation by local diamond balance');
assert.doesNotMatch(entry, /钻石不足100无法创建亲友圈/, 'server policy authority must own insufficient-balance feedback');

const formManager = read('Common/Code/Runtime/ui/LegacyFormManager.ts');
expectAll(formManager, [
    "{ bundle: 'club', asset: 'Prefab/' + canonicalName }",
    'loadBundleWithDependencies(candidate.bundle)',
], 'club native prefab root and dependency resolution');
const clubPrefabMeta = JSON.parse(read('Club/Prefab.meta'));
assert.notEqual(clubPrefabMeta.userData?.isBundle, true, 'Club/Prefab must remain in main instead of publishing a Bundle');
assert.equal(clubPrefabMeta.userData?.bundleName, undefined, 'Club/Prefab must not retain a Bundle name');
const clubAtlasMeta = JSON.parse(read('Club/Atlas.meta'));
assert.notEqual(clubAtlasMeta.userData?.isBundle, true, 'Club/Atlas must remain in main instead of publishing a Bundle');
assert.equal(clubAtlasMeta.userData?.bundleName, undefined, 'Club/Atlas must not retain a Bundle name');

const roleGateway = read('Common/Code/Runtime/role/LegacyRoleGateway.ts');
assert.doesNotMatch(roleGateway, /packet\.(?:diamond|diamondCount|crystal|roomCardCount)/,
    'role projection must not source retired balances or legacy aliases');
assert.doesNotMatch(roleGateway, /roomCard:\s*[^,\n}]*\b(?:diamond|gold)\b/,
    'gold and retired balances must not override roomCard');

const join = read('Club/Code/Runtime/LegacyJoinClubController.ts');
expectAll(join, ["forms.register('ui/club/UIJoinClub'", "'club.CClubJoin'", "'加入失败,当前俱乐部已满'"], 'join');

const main = read('Club/Code/Runtime/LegacyClubMainController.ts');
assert.match(main, /private readonly internalAccountId: number = playerId/);
assert.match(main, /new UnionCaptainController\(this\.forms, this\.client, this\.internalAccountId, this\.mainNode\)/,
    'UnionCaptain self identity must consume the authenticated internal account id');
expectAll(main, [
    "forms.show('ui/club/ClubUsers'",
    "if (path === 'ui/club/UIUnionNone') this.bindUnionNone(form);",
    "forms.show('ui/club/UIUnionCreate', {",
    "clubId: this.clubId()",
    "onCreated: async",
    "forms.show('ui/club/UIJoinUnion', this.clubId())",
    "'ui/club/ClubRooms'",
    "forms.show('ui/club/ClubMsg'",
    "forms.show('ui/club/ClubSet'",
    "this.openClubRecord()",
    "mainNode.emit('legacy-open-records'",
    "'SClub_RoomStatusChange'",
    "'SClub_RoomPlayerChange'",
    "'club.CClubRoomConfigItemList'",
    'hallRoomGateway.leave',
    "'legacy-club-rooms-refreshed'",
], 'club navigation, templates, tables, records and room exit');
assert.doesNotMatch(main, /UIYaoQing|CClubFindPIDAdd/,
    'retired Club invitation form must not return after Btn_Invite moved to ClubDynamic');
assert.doesNotMatch(main, /openClubRecord\(\): void \{[^}]*UIClubRecord(?:List|UserDay)/,
    'club record buttons must open the shared Records module prefab');

const member = read('Club/Code/Runtime/ClubUsersController.ts');
expectAll(member, [
    "'club.CClubSetMinister'",
    "'club.CClubSetPromotionMinister'",
    "'club.CClubChangePlayerStatus'",
    "'club.CClubKickOutNeedConfirm'",
    "'成员状态修改失败'",
], 'member permissions and feedback');

const management = read('Club/Code/Runtime/ClubSetController.ts');
expectAll(management, [
    "'club.CClubChangePlayerStatus'",
    "'club.CClubClose'",
], 'leave and dissolve club');

const unionManagement = read('Club/Code/Runtime/UnionMgrController.ts');
expectAll(unionManagement, [
    "'union.CUnionDissolve'",
    "'联盟解散失败'",
], 'dissolve union');

const records = read('Club/Code/Runtime/LegacyClubRecordListController.ts');
expectAll(records, ['hallRoomGateway.history', "'club.CClubRoomIdOperation'", "'战绩加载失败，请稍后重试'"], 'records');

console.log('club production-entry structural interaction checks passed');
