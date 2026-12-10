import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { loadTypeScript } from '../helpers/load-typescript.mjs';

const sourcePath = '../../assets/Modules/CreateRoom/Code/';
const { DEFAULT_GAME_VISIBILITY, distinctPublishedGames, gamesInPublishedRegion, isGameVisible,
    migrateGameVisibility, readGameVisibility, withGameVisibility } = loadTypeScript(new URL(
    `${sourcePath}PlaySelectorGameVisibility.ts`, import.meta.url));
const game = (gameId, gameCode, classificationRegionCode, playVersion = `${gameCode}-v1`) =>
    ({ gameId, gameCode, classificationRegionCode, playVersion });
const catalog = [game(1001, 'chengdu1001', 'CN-51-01'), game(2001, 'chengdu2001', 'CN-51-01'),
    game(2997, 'quanguo2997', 'GLOBAL'), game(3000, 'jintang3000', 'CN-51-01-21')];
const ids = catalog.map(row => row.gameId);
const visible = (policy, candidates = ids) => candidates.filter(id => isGameVisible(policy, id));

test('default lists all authorized catalog categories, not the initial category', () => {
    assert.equal(migrateGameVisibility(null, ids), null);
    assert.deepEqual(visible(DEFAULT_GAME_VISIBILITY), ids);
    assert.deepEqual(visible(DEFAULT_GAME_VISIBILITY, [2001]), [2001]);
});

test('cold migration preserves genuine manual choices and an explicitly empty list', () => {
    const legacy = migrateGameVisibility('[1001,2001,9000]', ids);
    assert.deepEqual(visible(legacy), [1001, 2001]);
    assert.deepEqual(visible(legacy, [9000, 1001, 2001, 2997, 3999]), [9000, 1001, 2001, 3999]);
    const empty = migrateGameVisibility('[]', ids);
    assert.deepEqual(visible(empty, [...ids, 3999]), []);
    assert.deepEqual(visible(withGameVisibility(empty, 2997, true)), [2997]);
    assert.equal(migrateGameVisibility('["1001"]', ids), null);
});

test('v2 remembers only explicit removal and survives new games, restrictions, and reload', () => {
    const custom = withGameVisibility(DEFAULT_GAME_VISIBILITY, 2997, false);
    const restored = readGameVisibility(JSON.stringify(custom));
    assert.deepEqual(visible(restored, [2001]), [2001]);
    assert.deepEqual(visible(restored, [...ids, 3999]), [1001, 2001, 3000, 3999]);
    assert.deepEqual(visible(withGameVisibility(restored, 2997, true)), ids);
    assert.equal(readGameVisibility('{invalid'), null);
    assert.equal(readGameVisibility('{"defaultVisible":true,"overrides":[-2]}'), null);
});

test('duplicates cannot become a second row; regional results do not replace canonical rules', () => {
    const duplicate = game(1001, 'different-code', 'CN-51-02');
    const staleVersion = game(2001, 'chengdu2001', 'CN-51-01', 'chengdu2001-v0');
    const unique = Array.from(distinctPublishedGames([catalog[0], duplicate, ...catalog.slice(1)]));
    assert.deepEqual(unique, catalog);
    assert.deepEqual(Array.from(gamesInPublishedRegion(unique, [duplicate, staleVersion, catalog[2], catalog[2]])), [catalog[2]]);
    assert.deepEqual(Array.from(gamesInPublishedRegion(unique, [catalog[2], catalog[0]])), [catalog[0], catalog[2]]);
});

test('the same authorized catalog feeds the Hall/Club selector, and opening a specific game leaves preferences alone', () => {
    const selector = fs.readFileSync(new URL(`${sourcePath}PlaySelectorController.ts`, import.meta.url), 'utf8');
    const lobby = fs.readFileSync(new URL('../../assets/Lobby/Code/LobbyScreenController.ts', import.meta.url), 'utf8');
    assert.match(lobby, /game => this\.gameRuntimeEntries\?\.supportsPublishedConfiguration\(game\) === true/);
    assert.match(selector, /loadGameVisibility\(eligible\.map/);
    assert.match(selector, /this\.entryGameId = Number\(explicit\?\.gameId/);
    assert.match(selector, /this\.allowedGameKeys\.size === 1\s*&& orderedGames\.length === 1/);
    assert.match(selector, /preselectKey !== 'pdk'/);
    assert.match(selector, /const selected = item\.name === `Game_\$\{game\.gameId\}`/);
    assert.match(selector, /label\.string = '恢复默认'/);
    assert.match(selector, /CLUB_RULE_EDITOR|RULES_READY_SWAP/);
});

test('all 32 release-manifest rows match the client and its exact decorated runtime capability', () => {
    const ts = (path, deps) => loadTypeScript(new URL('../../assets/Games/' + path + '.ts', import.meta.url), deps);
    const contract = ts('Common/Code/Catalog/CanonicalRuntimeMetadataBindings');
    const entryContract = ts('Common/Code/Runtime/GameRuntimeEntry');
    const registryModule = ts('Common/Code/Runtime/GameRuntimeEntryRegistry', {
        './GameRuntimeEntry': entryContract, '../Catalog/CanonicalRuntimeMetadataBindings': contract,
    });
    const pdkCodes = ts('Poker/PDK/Common/Code/Regional/PdkBusinessCodes');
    const { PdkRuntimeEntry } = ts('Poker/PDK/Common/Code/Runtime/PdkRuntimeEntry', {
        '../Regional/PdkBusinessCodes': pdkCodes,
    });
    // Use the production adapters and decorators. Mounting, audio, protocol
    // and settlement dependencies are inert: this test never opens a room.
    const feed = { RoomSettlementHistoryFeed: class {} };
    const niuniu = ts('Poker/NN/Common/Code/NnRuntimeEntry', {
        './NnRules': ts('Poker/NN/Common/Code/NnRules'),
        '../../../../Common/Code/Room/RoomSettlementHistory': feed,
    });
    const jinhua = ts('Poker/ZJH/Common/Code/ZjhGameRuntimeEntry', {
        './ZjhRules': ts('Poker/ZJH/Common/Code/ZjhRules'),
        '../../../../Common/Code/Room/RoomSettlementHistory': feed,
    });
    const chengduMahjong = ts('Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry', {
        './Chengdu1001ProtocolAdapter': { Chengdu1001ProtocolAdapter: class {} },
        './Chengdu1001RuleAdapter': { Chengdu1001RuleAdapter: class {} },
        './Chengdu1001DissolveAdapter': { Chengdu1001DissolveAdapter: class {} },
        '../../../Common/Code/Room/RoomSettlementHistory': feed,
    });
    const generalMahjong = ts('Mahjong/Common/Code/MahjongCatalogRuntimeEntry', {
        '../../../Common/Code/Catalog/CatalogFamilyBindings': { CATALOG_FAMILY_BINDINGS: [] },
    });
    const composition = ts('Common/Code/Runtime/GameRuntimeEntries', {
        './GameRuntimeEntryRegistry': registryModule,
        './GameRuntimeEntry': entryContract,
        '../../../Poker/CX/Code/CxRules': ts('Poker/CX/Code/CxRules'),
        '../../../Poker/NN/Common/Code/NnRuntimeEntry': niuniu,
        '../../../Poker/ZJH/Common/Code/ZjhGameRuntimeEntry': jinhua,
        '../../../Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry': chengduMahjong,
        '../../../Mahjong/Common/Code/MahjongCatalogRuntimeEntry': generalMahjong,
    });
    const registry = composition.createProductionGameRuntimeEntryRegistry({
        pdk: new PdkRuntimeEntry({}, {}), lobbyNode: {}, playerId: 55, accountId: 66,
        requestRoomExit() { assert.fail('catalog check must not exit a room'); },
        returnFromDissolvedRoom() { assert.fail('catalog check must not enter a room'); },
        refreshRoomConnection() { assert.fail('catalog check must not connect to a room'); },
    });
    const manifestBytes = fs.readFileSync(new URL(
        '../../../Server/release-input/runtime-metadata-chengdu-xml-joint-20261210.json', import.meta.url));
    const manifest = JSON.parse(manifestBytes);
    assert.equal(createHash('sha256').update(manifestBytes).digest('hex'), contract.CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256);
    assert.equal(manifest.releaseEdition, contract.CANONICAL_RUNTIME_METADATA_RELEASE_EDITION);
    assert.equal(manifest.rows.length, 32);
    assert.equal(contract.CANONICAL_RUNTIME_METADATA_BINDINGS.length, 32);
    const signedRows = manifest.rows.map(row => ({
        gameId: row.gameId, gameCode: row.gameCode, familyCode: row.family, playVersion: row.playVersion,
        classificationRegionCode: row.regionCode,
    }));
    for (const row of signedRows) {
        assert.equal(registry.supportsPublishedConfiguration(row), true, `manifest game ${row.gameId}`);
        const handoff = { gameId: row.gameId, gameName: row.gameCode, playFamily: row.familyCode, playVersion: row.playVersion };
        const decorated = registry.resolveRequired(handoff);
        assert.equal(decorated.supportsPlayVersion?.(row.playVersion, handoff), true, `runtime game ${row.gameId}`);
        for (const field of ['gameCode', 'familyCode', 'playVersion', 'classificationRegionCode', 'gameId']) {
            assert.equal(registry.supportsPublishedConfiguration({ ...row, [field]: field === 'gameId' ? 516 : 'forged' }), false,
                `reject forged ${field} for ${row.gameId}`);
        }
    }
    for (const [gameId, obsolete] of [[5, 'cn298-v1.0.0'], [9, 'cn297-v1.0.0'], [2999, 'cd299-v1.0.0']]) {
        assert.equal(registry.supportsPublishedConfiguration({ ...signedRows.find(row => row.gameId === gameId), playVersion: obsolete }), false);
    }
    const pdk = signedRows.find(row => row.gameId === 2001);
    assert.equal(registry.resolveUnique({ gameName: pdk.gameCode }).id, 'common-pdk');
    const strict = new registryModule.GameRuntimeEntryRegistry().register({ id: 'strict',
        canonicalGameCodes: [pdk.gameCode], families: [pdk.familyCode], supportsPlayVersion: () => false,
        enter() { assert.fail('eligibility must not open a room'); }, destroy() {} });
    assert.equal(strict.supportsPublishedConfiguration(pdk), false, 'an explicit public capability veto must be respected');
    const noCapability = new registryModule.GameRuntimeEntryRegistry().register({ id: 'no-version-predicate',
        canonicalGameCodes: [pdk.gameCode], families: [pdk.familyCode],
        enter() { assert.fail('eligibility must not open a room'); }, destroy() {} });
    assert.equal(noCapability.supportsPublishedConfiguration(pdk), false, 'missing version support is not eligibility');
});
