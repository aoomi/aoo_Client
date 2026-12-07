import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const dynamic = readFileSync(new URL('../../assets/Club/Code/Runtime/ClubDynamicController.ts', import.meta.url), 'utf8');
const forbid = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubForbidController.ts', import.meta.url), 'utf8');
const manager = readFileSync(new URL('../../assets/Club/Code/Runtime/UnionMgrController.ts', import.meta.url), 'utf8');
const box = readFileSync(new URL('../../assets/Club/Code/Runtime/ClubBox/ClubBoxGateway.ts', import.meta.url), 'utf8');
const main = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');

test('current ClubDynamic binds the authored date menu and no retired page controls', () => {
    assert.match(dynamic, /'Btn_Back', 'Btn_More', 'Btn_Today', 'Btn_Yesterday'/);
    assert.match(dynamic, /'Btn_RecentThreeDays', 'Btn_RecentThirtyDays'/);
    assert.doesNotMatch(dynamic, /'Btn_Back', 'btn_next', 'btn_last'/);
});

test('safe-box gateway carries the current club identity and consumes the records envelope', () => {
    assert.match(main, /new ClubBoxGateway\(this\.client, this\.clubId\(\)\)/);
    assert.match(box, /constructor\(private readonly client: ProtocolClient, private readonly clubId: number\)/);
    assert.equal((box.match(/\{ clubId: this\.clubId \}/g) ?? []).length, 2);
    assert.match(box, /clubId: this\.clubId,\s*cent: String\(deltaCent\)/);
    assert.match(box, /\(packet\.records \?\? \[\]\)\.map/);
});

test('ClubBanDeskMate binds its two authored user slots by exact unique names', () => {
    assert.match(forbid, /this\.unique\(demo, `User_\$\{i\}`\)/);
    assert.match(forbid, /this\.unique\(node, `User_\$\{i\}`\)/);
    assert.doesNotMatch(forbid, /this\.unique\((?:demo|node), `User_`\)/);
});

test('union settings preserve authoritative state table-limit and diamond reminder routes', () => {
    assert.match(manager, /state: this\.checked\(root, 'StateToggle', 2\) - 1/);
    assert.match(manager, /tableNum: \[0, 5, 10, 20\]/);
    assert.match(manager, /union\.CUnionChangeDimondsAttention/);
    assert.match(manager, /unionDiamondsAttentionMinister/);
    assert.match(manager, /unionDiamondsAttentionAll/);
});
