import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(
    new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url),
    'utf8',
);
assert.match(main, /private canOpenUnionEntry\(\): boolean \{[\s\S]*return this\.isClubOwner\(\) \|\| \(unionId > 0 && \(allianceRole === 2 \|\| allianceRole === 3\)\);/,
    'alliance entry must only be available to the alliance owner or alliance administrator');
assert.match(main, /private canManageRooms\(\): boolean \{[\s\S]*unionId <= 0\) return this\.clubMinister\(\) > 0;[\s\S]*this\.isClubOwner\(\) \|\| allianceRole === 2 \|\| allianceRole === 3;/,
    'ordinary club management must retain owner/admin access while alliance management uses alliance roles');
assert.match(main, /this\.active\(form, 'Btn_Event', this\.canOpenUnionEntry\(\)\);/);
assert.match(main, /this\.active\(form, 'Btn_Room', canManageRooms\);/);
assert.match(main, /this\.active\(form, 'Btn_Captain', this\.canOpenCaptainList\(\)\);/);
assert.match(main, /this\.active\(form, 'Btn_BanTable', this\.canManageAlliance\(\)\);/);
assert.doesNotMatch(main, /Btn_Manage|Btn_Skin|UIClubHuanPi/,
    'ClubMain retired management and skin entries must not return');
assert.match(main, /this\.club = \{ \.\.\.\(this\.club \?\? \{\}\), \.\.\.detail, id: clubId \};\s*this\.applyClubModeVisibility\(this\.activeForm\);/,
    'authoritative club role refresh must immediately recompute management visibility');
assert.match(main, /private openRoomManagement\(\): void \{\s*if \(!this\.canManageRooms\(\)\) return;/,
    'hidden room-management routes must also reject stale clicks');
assert.match(main, /private isCaptain\(\): boolean \{[\s\S]*isPromotionManage[\s\S]*levelPromotion/);
assert.match(main, /private isClubOwner\(\): boolean \{\s*return this\.clubMinister\(\) === 2;/,
    'the unchanged club owner must remain the alliance owner after alliance creation');
assert.match(main, /private clubMinister\(\): number \{\s*return Number\(this\.club\?\.minister \?\? this\.club\?\.myisminister \?\? 0\);/);
assert.match(main, /this\.active\(form, 'Btn_Member', minister !== 0 \|\| isCaptain\);/);
assert.match(main, /this\.active\(form, 'Btn_Invite', minister !== 0 \|\| isCaptain\);/);
assert.match(main, /forms\.show\('ui\/club\/ClubAddUser', \{ \.\.\.this\.currentClubContext\(\), mode: 'user', selfPid: this\.playerId \}\)/);
assert.match(main, /this\.active\(form, 'Btn_Msg', minister !== 0\);/);
assert.match(main, /this\.active\(form, 'Btn_Set', true\);/,
    'ClubSet must remain available because it also owns leave-club management');
assert.match(main, /mode: unionId > 0 \? 'union' : 'club'/);
assert.match(main, /unionPostType,/);

console.log('club management entry visibility passed');
