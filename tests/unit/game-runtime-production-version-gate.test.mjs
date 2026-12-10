import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTypeScript } from '../helpers/load-typescript.mjs';

const loadGameModule = (path, dependencies) => loadTypeScript(
    new URL(`../../assets/Games/${path}.ts`, import.meta.url), dependencies);
const entryContract = loadGameModule('Common/Code/Runtime/GameRuntimeEntry');
const runtimeRegistry = loadGameModule('Common/Code/Runtime/GameRuntimeEntryRegistry', {
    './GameRuntimeEntry': entryContract,
});
const pdkCodes = loadGameModule('Poker/PDK/Common/Code/Regional/PdkBusinessCodes');
const { PdkRuntimeEntry } = loadGameModule('Poker/PDK/Common/Code/Runtime/PdkRuntimeEntry', {
    '../Regional/PdkBusinessCodes': pdkCodes,
});
const cxRules = loadGameModule('Poker/CX/Code/CxRules');

function entry(id, code, families, supportsPlayVersion) {
    return {
        id, canonicalGameCodes: [code], families, supportsPlayVersion,
        enter() { assert.fail('eligibility must not open a room'); },
        destroy() {},
    };
}

function runtimeFixture() {
    const predicateCalls = [];
    const chengdu = entry('chengdu1001', 'CHENGDU1001', [], function(version, handoff) {
        predicateCalls.push({ entry: this, version, handoff });
        return this === chengdu && version === 'chengdu1001-v1.0.0';
    });
    const composition = loadGameModule('Common/Code/Runtime/GameRuntimeEntries', {
        './GameRuntimeEntry': entryContract,
        './GameRuntimeEntryRegistry': runtimeRegistry,
        '../../../Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry': {
            createChengdu1001RuntimeEntry: () => chengdu,
        },
        '../../../Mahjong/Common/Code/MahjongCatalogRuntimeEntry': {
            createMahjongCatalogRuntimeEntry: () => entry('other-mj', 'othermj', ['mahjong-standard'], () => false),
        },
        '../../../Poker/NN/Common/Code/NnRuntimeEntry': {
            createNnGameRuntimeEntry: () => entry('nn', 'quanguo2998', ['poker-betting'], () => false),
        },
        '../../../Poker/ZJH/Common/Code/ZjhGameRuntimeEntry': {
            createZjhGameRuntimeEntry: () => entry('zjh', 'quanguo2997', ['poker-compare-hand']),
        },
        '../../../Poker/CX/Code/CxRules': cxRules,
    });
    const registry = composition.createProductionGameRuntimeEntryRegistry({
        pdk: new PdkRuntimeEntry({}, {}), lobbyNode: {},
        requestRoomExit() {}, returnFromDissolvedRoom() {}, refreshRoomConnection() {},
    });
    return { registry, chengdu, predicateCalls };
}

test('presentation wrapper delegates the same handoff and preserves the owning adapter instance', () => {
    const { registry, chengdu, predicateCalls } = runtimeFixture();
    const handoff = Object.freeze({ gameName: 'chengdu1001', playVersion: 'chengdu1001-v1.0.0' });
    const wrapped = registry.resolveRequired(handoff);
    assert.equal(wrapped.supportsPlayVersion(handoff.playVersion, handoff), true);
    assert.equal(wrapped.supportsPlayVersion('other-release', handoff), false);
    assert.equal(predicateCalls[0].handoff, handoff);
    assert.equal(predicateCalls[0].entry, chengdu);
});

test('explicit rejection stays false; absence is not replaced with universal support', () => {
    const { registry } = runtimeFixture();
    const nn = { gameName: 'quanguo2998' };
    assert.equal(registry.resolveRequired(nn).supportsPlayVersion('nn-v1.0.0', nn), false);
    assert.equal(registry.resolveRequired({ gameName: 'quanguo2997' }).supportsPlayVersion, undefined);
});

test('all 28 PDK production versions still require the matching regional identity', () => {
    const { registry } = runtimeFixture();
    for (const [code, version] of Object.entries(pdkCodes.PDK_CANONICAL_PLAY_VERSIONS)) {
        const handoff = { gameName: code };
        const runtime = registry.resolveRequired(handoff);
        assert.equal(runtime.supportsPlayVersion(version, handoff), true, code);
        assert.equal(runtime.supportsPlayVersion('unknown-v1.0.0', handoff), false, code);
    }
});

test('lazy CX declares exactly the same version as the runtime transport', () => {
    const { registry } = runtimeFixture();
    const handoff = { gameName: 'chengdu2999' };
    const runtime = registry.resolveRequired(handoff);
    assert.equal(runtime.supportsPlayVersion(cxRules.Cx_PLAY_VERSION, handoff), true);
    for (const wrongVersion of ['', `${cxRules.Cx_PLAY_VERSION}-other`]) {
        assert.equal(runtime.supportsPlayVersion(wrongVersion, handoff), false);
    }
});

test('CX publishes the actual version, message and unmodified payload through the authority boundary', async () => {
    const { CD299ProtocolAdapter, CD299_MESSAGES } = loadGameModule('Poker/CX/Code/CxProtocol', {
        './CxRules': cxRules,
        '../../../../Common/Code/Runtime/network/GameRequestIdentity': loadTypeScript(new URL(
            '../../assets/Common/Code/Runtime/network/GameRequestIdentity.ts', import.meta.url)),
    });
    const { CD299ProtocolClientTransport } = loadGameModule('Poker/CX/Code/CxController', {
        './CxRules': cxRules,
    });
    const operations = [
        'state', 'sit', 'preset', 'bet', 'add_card', 'split', 'delay_split',
        'continue', 'restart', 'rebuy', 'stand', 'timeout',
    ];
    assert.deepEqual(Object.values(CD299_MESSAGES),
        operations.map(name => `poker.chengdu2999.${name}_req`));
    const written = [];
    const authorityReply = Object.freeze({ gameCode: 'chengdu2999', roomId: 8001, stateVersion: 4 });
    const client = { request: async (msgId, body) => { written.push({ msgId, body }); return authorityReply; } };
    const protocol = new CD299ProtocolAdapter(new CD299ProtocolClientTransport(client, () => 2),
        8001, () => 3, 'fixture');
    assert.equal(await protocol.sit(27), authorityReply);
    const [{ msgId, body }] = written;
    assert.equal(msgId, 'poker.chengdu2999.dispatch');
    assert.equal(body.action, 'poker.chengdu2999.sit_req');
    assert.equal(body.playVersion, 'cx-v1.0.0');
    assert.equal(body.roomId, 8001);
    assert.equal(body.roundNo, 2);
    assert.equal(body.expectedStateVersion, 3);
    assert.equal(body.payload.carryScore, 27);
    assert.match(body.operationId, /^fixture-8001-/);
    const create = protocol.createRoomBody(cxRules.Cx_DEFAULT_RULES);
    assert.equal(create.gameCode, 'chengdu2999');
    assert.equal(create.family, 'poker:cx');
    assert.equal(create.playVersion, 'cx-v1.0.0');
});
