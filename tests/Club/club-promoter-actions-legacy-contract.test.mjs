import assert from 'node:assert/strict';
import fs from 'node:fs';

const controller = fs.readFileSync(
    new URL('../../assets/Club/Code/Runtime/UnionCaptainController.ts', import.meta.url),
    'utf8',
);
const main = fs.readFileSync(
    new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url),
    'utf8',
);

for (const button of [
    'btn_setClubCent', 'btn_xiaji', 'btn_setPromoter', 'btn_record', 'btn_baobiao',
    'btn_delPromoter', 'btn_cancelPromoter', 'btn_jjdz', 'btn_bmffc',
    'btn_changePromoter', 'btn_powerOp', 'btn_ClubCentWarning',
    'btn_spWarningPersonal', 'btn_selfFenCheng', 'btn_Examine',
]) {
    assert.match(controller, new RegExp(`this\\.action\\(scope, control, '${button}'`), `${button} must have an action`);
}

assert.match(controller, /expanded \? 230 : 80/,
    'expanded/collapsed row heights must match 2.22');
assert.match(controller, /for \(const sibling of row\.parent\?\.children \?\? \[\]\) if \(sibling !== row\) this\.setManagerRowExpanded\(sibling, false\)/,
    'opening a row must close all sibling rows');
assert.doesNotMatch(controller, /setManagerRowExpanded\(firstRow, true\)/,
    'manager rows must remain collapsed until the user clicks one');
assert.match(controller, /form\.node\.getComponent\(Button\)[\s\S]*inheritedRootButton\.enabled = false/,
    'promoter display settings must disable the legacy full-screen root button that steals Toggle input');
assert.match(controller, /bindShowToggleClicks\(this\.desc\(form\.node, 'allToggleNode'\)\)/,
    'promoter display toggles must bind their compatibility click targets');
assert.match(controller, /layout\?\.updateLayout\(\)[\s\S]*layout\.enabled = false/,
    'promoter display settings must preserve imported layout positions before changing hit boxes');
assert.match(controller, /toggle\.interactable = true[\s\S]*setContentSize\(200, 50\)/,
    'each native Toggle must receive a full-size clickable area');
assert.doesNotMatch(controller, /LegacyToggleClickArea/,
    'promoter display settings must not maintain a second synthetic toggle state');
assert.match(controller, /const isSelf = pid > 0 && pid === this\.playerId;[\s\S]*this\.active\(node, 'btn_ShowBtn', false\)[\s\S]*this\.active\(node, 'btn_control', false\)[\s\S]*continue/,
    'the authenticated internal account pid must remain display-only');
assert.doesNotMatch(controller, /const isSelf =[\s\S]{0,200}(promotionManagePid|partnerPid)/,
    'hierarchy context ids must not be treated as the authenticated account');
assert.match(controller, /club\.CClubSubordinateLevelSportsPoint/,
    'club-point action must load its authoritative limits');
assert.match(controller, /club\.CClubSportsPointExamine/,
    'review action must call the 2.22 review protocol');
assert.match(controller, /club\.CClubGetUplevelPromotion/,
    'change-parent action must load the current authoritative parent before opening');
assert.match(main, /forms\.show\(path, \{ \.\.\.\(this\.club \?\? \{\}\), pid: this\.playerId \}\)/,
    'promoter page must receive the current player id for self-action rules');
assert.doesNotMatch(controller, /replaceSectionNumberOnInput/,
    'retired private decimal keypad state must not return after the shared NumKey migration');

console.log('club promoter 2.22 action contract passed');
