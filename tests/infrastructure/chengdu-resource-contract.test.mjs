import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const assets = new URL('../../assets/', import.meta.url);
const json = name => JSON.parse(readFileSync(new URL(name, assets), 'utf8'));
test('dingque Spine contains each displayed suit animation', () => {
    const data = json('Games/Mahjong/Common/Spine/Btn_quepaixuanzhe/mj_dingque.json');
    for (const name of ['tong2', 'tiao2', 'wan2']) assert.ok(data.animations[name], name);
});
test('Chengdu action effects retain reference animations and complete local atlas pages', () => {
    for (const name of ['peng', 'gang', 'zimo', 'diaopao']) {
        const base = `Games/Mahjong/Chengdu1001/Reference/NewClient/Spine/Actions/${name}/${name}`;
        assert.ok(json(`${base}.json`).animations[name]);
        assert.ok(readFileSync(new URL(`${base}.png`, assets)).length > 0);
        assert.match(readFileSync(new URL(`${base}.atlas`, assets), 'utf8'), new RegExp(`${name}\\.png`));
    }
});
test('existing Mahjong atlas supplies all supported directional faces and hidden backs', () => {
    const data = json('Games/Mahjong/Common/Atlas/CDXZ_JDZ2D/mjAtlas.plist.meta');
    const names = new Set(Object.values(data.subMetas).map(value => value.name));
    for (const prefix of ['1/down', '2/out', '4/out']) {
        assert.ok(names.has(`${prefix}/0`), `${prefix}/0`);
        for (const suit of [1, 2, 3]) for (let rank = 1; rank <= 9; rank++) {
            assert.ok(names.has(`${prefix}/${suit * 10 + rank}`));
        }
    }
    for (const seat of [2, 3, 4]) assert.ok(names.has(`${seat}/hand/0`));
});
test('shared room popups reuse current frames and existing reference-style icons', () => {
    const current = json('Common/Atlas/AllCommon.plist.meta');
    const fallback = json('Games/Poker/Common/Atlas/AllCommonStatic.plist.meta');
    const ids = new Set([...Object.values(current.subMetas), ...Object.values(fallback.subMetas)].map(value => value.uuid));
    const originalMissing = /16a7fa49|221d47d7|70a183fa|8ab897fa|a746dd92|6320ca88|502c4c02|1844349f|d5ca0478|21fbe8cf|0e6ef8c0|d6320860/;
    for (const name of ['DissolveRoom', 'ChatPanel', 'AutoPlay', 'AddSubtract']) {
        const records = json(`Games/Common/Prefab/${name}.prefab`);
        assert.doesNotMatch(JSON.stringify(records), originalMissing);
        const frames = records.filter(record => record?.__type__ === 'cc.Sprite' && record._spriteFrame?.__uuid__)
            .map(record => record._spriteFrame.__uuid__);
        assert.ok(frames.some(uuid => ids.has(uuid)), name);
    }
    for (const name of ['icon_sqjs', 'icon_yty', 'icon__yjj']) {
        assert.ok(Object.values(fallback.subMetas).some(value => value.name === name), name);
    }
});
