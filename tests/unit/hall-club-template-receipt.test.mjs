import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const projectTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8-aoo-verified/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(projectTypeScript) ? projectTypeScript : (existsSync(creatorTypeScript) ? creatorTypeScript : 'typescript'));
const source = readFileSync(new URL('../../assets/Lobby/Code/HallRoomGateway.ts', import.meta.url), 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;

const roomId = 901001;
const clubId = 7;
const sourceHash = 'a'.repeat(64);
const templatePath = '/api/v2/hall/club-template-rooms';
const detailPath = `/api/v2/hall/rooms/${roomId}`;
const ticketPath = `${detailPath}/ticket`;
const catalogPath = '/api/v2/hall/catalog';
const game = {
    gameId: 1001, gameCode: 'chengdu1001', familyCode: 'mahjong', playVersion: 'published-v1',
    classificationRegionCode: 'CN-51-01',
};
const confirmedRoom = (baseScore) => ({
    roomId, clubId, scopeType: 'CLUB', state: 'OPEN', route: 'wss://authority.test.invalid',
    bundleName: 'games-mahjong', sceneName: 'CommonRoom', rules: { baseScore },
    gameId: game.gameId, gameCode: game.gameCode, playVersion: game.playVersion,
    classificationRegionCode: game.classificationRegionCode,
    configuration: { gameId: game.gameId, playVersion: game.playVersion,
        classificationRegionCode: game.classificationRegionCode, releaseId: 1, indexGeneration: 2,
        ui: { roomRuleSourceHash: sourceHash, fields: [{ key: 'baseScore', label: '底分' }] } },
});
const createdReceipt = () => ({
    ...confirmedRoom(1), state: 'ACTIVE', roomKey: roomId, roomInstanceId: 'instance-a', lifecycleEpoch: '11', fencingToken: 12,
    runtimeIdentity: { lifecycleState: 'ACTIVE', roomInstanceId: 'instance-a', lifecycleEpoch: '11', fencingToken: '12' },
    roomLockMetadata: { gameId: game.gameId, playVersion: game.playVersion, regionCode: game.classificationRegionCode,
        releaseId: '1', indexGeneration: '2', sourceHash },
});

function fixture(receipt = createdReceipt(), rooms = [confirmedRoom(9)], ticket = 'once-only-ticket') {
    const requests = [];
    const timings = [];
    let sequence = 0;
    class ProductionApiClient {
        static operationKey(scope) { return `${scope}:${++sequence}`; }
        async get(path) {
            requests.push(['GET', path]);
            if (path === detailPath) return structuredClone(rooms.length > 1 ? rooms.shift() : rooms[0]);
            if (path === catalogPath) return [{ ...game }];
            assert.fail(`unexpected GET ${path}`);
        }
        async mutate(method, path, body) {
            requests.push([method, path]);
            if (path === templatePath) {
                assert.deepEqual(body, { clubId, roomKey: '4' });
                return structuredClone(receipt);
            }
            if (path === ticketPath) {
                assert.deepEqual(body, { deviceFingerprint: 'mock-device' });
                return { ticket, route: 'wss://authority.test.invalid' };
            }
            assert.fail(`unexpected mutation ${path}`);
        }
    }
    const dependencies = {
        '../../Common/Code/Runtime/Activity/ProductionApiClient': { ProductionApiClient, ProductionApiError: Error },
        '../../Common/Code/Runtime/config/RuntimeEndpoints': {
            resolveRuntimeEndpoints: () => ({ hallWebSocketUrl: 'wss://test.invalid' }),
        },
        '../../Common/Code/Runtime/navigation/PublishedRoomResourceRoute': { resolvePublishedRoomBundle: value => value.trim() },
    };
    const module = { exports: {} };
    const evaluate = vm.runInThisContext(`(function(require,module,exports,console){${output}\n})`);
    evaluate(name => { assert.ok(dependencies[name], name); return dependencies[name]; }, module, module.exports, {
        info: (marker, timing) => timings.push([marker, timing]),
    });
    return { gateway: new module.exports.HallRoomGateway('mock-access', '41', () => 'mock-device'), requests, timings };
}

test('new committed Club template reuses its checked instance and rules, then obtains exactly one ticket', async () => {
    const { gateway, requests, timings } = fixture();
    const handoff = await gateway.enterClubTemplateRoom('4', clubId);
    assert.equal(handoff.roomId, roomId);
    assert.equal(handoff.clubId, clubId);
    assert.equal(handoff.authorityRoute, 'wss://test.invalid');
    assert.equal(handoff.gameTicket, 'once-only-ticket');
    assert.deepEqual(handoff.ruleSnapshot, { baseScore: 1 });
    assert.equal(requests.filter(([method, path]) => method === 'POST' && path === ticketPath).length, 1);
    assert.equal(requests.some(([, path]) => path === detailPath || path.endsWith('/active')), false);
    assert.equal(timings.at(-1)[0], '[ClubHallEntryTiming]');
    assert.equal(timings.at(-1)[1].metadataSource, 'create-receipt');
});

for (const [name, staleReceipt] of [
    ['resumed seat', { roomId, roomKey: roomId, resumed: true }],
    ['mismatched runtime instance', { ...createdReceipt(), roomInstanceId: 'wrong-instance' }],
    ['mismatched rules release', { ...createdReceipt(), roomLockMetadata: { ...createdReceipt().roomLockMetadata, releaseId: '3' } }],
    ['mismatched published game code', { ...createdReceipt(), gameCode: 'some-other-game' }],
    ['mismatched created scope', { ...createdReceipt(), clubId: clubId + 1 }],
]) test(`${name} obtains fresh matching room rules and a single ticket without using a prior prepare cache`, async () => {
    const { gateway, requests, timings } = fixture(staleReceipt, [confirmedRoom(77), confirmedRoom(9)]);
    await gateway.prepare(roomId);
    requests.length = 0;
    const handoff = await gateway.enterClubTemplateRoom('4', clubId);
    assert.deepEqual(handoff.ruleSnapshot, { baseScore: 9 });
    assert.equal(requests.filter(([method, path]) => method === 'GET' && path === detailPath).length, 1);
    assert.equal(requests.filter(([method, path]) => method === 'POST' && path === ticketPath).length, 1);
    assert.equal(timings.at(-1)[1].metadataSource, 'room-details');
});

test('rejected scope or missing ticket never yields an enterable handoff', async () => {
    const denied = fixture({ roomId, resumed: true }, [{ ...confirmedRoom(9), clubId: clubId + 1 }]);
    await assert.rejects(denied.gateway.enterClubTemplateRoom('4', clubId), /房间或亲友圈信息不符/);
    assert.equal(denied.timings.length, 0);
    const noTicket = fixture(createdReceipt(), [], '');
    await assert.rejects(noTicket.gateway.enterClubTemplateRoom('4', clubId), /房间连接票据签发失败/);
    assert.equal(noTicket.timings.length, 0);
});

test('waiting table creation returns only its newly reserved room, without issuing a ticket', async () => {
    const { gateway, requests } = fixture();
    assert.equal(await gateway.createClubTemplateRoom('4', clubId), roomId);
    assert.deepEqual(requests, [['POST', templatePath]]);
});
