import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const controller = fs.readFileSync('assets/Modules/GiftRoomCard/Code/GiftRoomCardController.ts', 'utf8');
const registry = fs.readFileSync('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts', 'utf8');
const lobby = fs.readFileSync('assets/Lobby/Code/LobbyScreenController.ts', 'utf8');
const clientSource = fs.readFileSync('assets/Common/Code/Runtime/Gifting/GiftingClient.ts', 'utf8');

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture() {
    const opens = [];
    class FakeNumKeyService {
        open(_parent, _load, callbacks, display, title, context) {
            const pending = deferred();
            opens.push({ callbacks, display, title, context, pending });
            return pending.promise;
        }
    }
    const output = ts.transpileModule(controller, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, {
        module,
        exports: module.exports,
        require: id => {
            if (id === 'cc') return {};
            if (id.endsWith('NumKeyService')) return { NumKeyService: FakeNumKeyService };
            if (id.endsWith('GiftingClient') || id.endsWith('LegacyFormManager')) return {};
            throw new Error(`unexpected dependency ${id}`);
        },
        console, Date, Number, Error, Promise,
    });
    const api = {
        calls: [], destroyed: 0, ledgerCalls: 0, ledgerRows: [], ledgerError: null,
        send(...args) { this.calls.push(args); return Promise.resolve({ quantity: args[2] }); },
        ledger() { this.ledgerCalls += 1; return this.ledgerError ? Promise.reject(this.ledgerError) : Promise.resolve(this.ledgerRows); },
        destroy() { this.destroyed += 1; },
    };
    const events = [];
    const node = { isValid: true, emit: (...args) => events.push(args) };
    const errors = [];
    const instance = new module.exports.GiftRoomCardController(
        { loadCommonNumKey: async () => ({}) }, node, api, 42, error => errors.push(error),
    );
    instance.install();
    return { instance, opens, api, node, events, errors };
}

test('lobby gift entry uses the current shared NumKey instead of the retired standalone form', () => {
    for (const token of [
        'GiftRoomCardController',
        "this.api.send(recipient, 'ROOM_CARD'",
        'this.sending || !this.active(generation)',
        'this.forms.loadCommonNumKey()',
        "mode: 'gift-room-card'",
        'legacy-gifting-sent',
    ]) assert.ok(controller.includes(token), token);
    assert.doesNotMatch(controller, /EventManager|CacheData|CommonHandler|HomeKeyboardWindow/);
    assert.doesNotMatch(controller, /forms\.show\(['"]UILobbyGift|watchInbox/);
    assert.match(controller, /loadGiftHistory: \(\) => this\.loadGiftHistory\(\)/);
    assert.doesNotMatch(registry, /UILobbyGift|gift-room-card-ui|Prefab\/GiftRoomCard/);
    assert.match(lobby, /case 'GiftRoomCard':[\s\S]*?this\.giftingController\?\.open\(\)/);
});

test('production gift detail context loads only real room-card ledger rows and reports service errors', async () => {
    const f = fixture();
    f.api.ledgerRows = [
        { sequence: 1, counterpartyId: 88, direction: 'OUT', asset: 'ROOM_CARD', quantity: 5, createdAt: 't1' },
        { sequence: 2, counterpartyId: 99, direction: 'IN', asset: 'POINTS', quantity: 6, createdAt: 't2' },
        { sequence: 3, counterpartyId: 77, direction: 'IN', asset: 'ROOM_CARD', quantity: 7, createdAt: 't3' },
    ];
    const opening = f.instance.open();
    f.opens[0].pending.resolve({ dispose() {} });
    await opening;
    const rows = await f.opens[0].context.loadGiftHistory();
    assert.equal(f.api.ledgerCalls, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
        { sequence: 1, senderId: '42', recipientId: '88', quantity: 5, direction: 'OUT', createdAt: 't1' },
        { sequence: 3, senderId: '77', recipientId: '42', quantity: 7, direction: 'IN', createdAt: 't3' },
    ]);
    const outage = new Error('测试服赠送服务当前不可用，请联系管理员检查后重试');
    f.opens[0].context.reportGiftHistoryError(outage);
    assert.equal(f.errors.at(-1), outage);
});

test('gift-room-card controller releases requests and the shared keyboard', () => {
    assert.match(controller, /public destroy\(\): void \{[\s\S]*this\.closeKeyboard\(\);[\s\S]*this\.api\.destroy\(\);/);
    assert.match(controller, /this\.keyboard\?\.dispose\(\);/);
});

test('opening makes zero service requests and a delayed handle cannot survive close or destroy', async () => {
    const closed = fixture();
    const opening = closed.instance.open();
    assert.equal(closed.api.calls.length, 0);
    assert.equal(closed.opens.length, 1);
    assert.equal(closed.opens[0].context.mode, 'gift-room-card');
    let disposed = 0;
    closed.opens[0].callbacks.close();
    closed.opens[0].pending.resolve({ dispose: () => { disposed += 1; } });
    await opening;
    assert.equal(disposed, 1, 'late handle is disposed after close');

    const destroyed = fixture();
    const late = destroyed.instance.open();
    destroyed.instance.destroy();
    let lateDisposed = 0;
    destroyed.opens[0].pending.resolve({ dispose: () => { lateDisposed += 1; } });
    await late;
    assert.equal(lateDisposed, 1, 'late handle is disposed after destroy');
    assert.equal(destroyed.api.destroyed, 1);
});

test('recipient and quantity share one handle and final confirm sends exactly once', async () => {
    const f = fixture();
    const firstOpen = f.instance.open();
    let disposed = 0;
    f.opens[0].pending.resolve({ dispose: () => { disposed += 1; } });
    await firstOpen;
    f.opens[0].display.setValue('123456');
    assert.ok(f.opens[0].display.alternate);
    f.opens[0].display.alternate.setValue('10');
    f.opens[0].callbacks.confirm();
    f.opens[0].callbacks.confirm();
    await settle();
    assert.equal(f.api.calls.length, 1);
    assert.deepEqual(Array.from(f.api.calls[0].slice(0, 3)), [123456, 'ROOM_CARD', 10]);
    assert.equal(disposed, 1);
    assert.equal(f.events.filter(([name]) => name === 'legacy-gifting-sent').length, 1);
    assert.equal(f.errors.length, 0);
});

test('confirm with an incomplete or invalid field is fail-closed', async () => {
    const f = fixture();
    const opening = f.instance.open();
    f.opens[0].pending.resolve({ dispose() {} });
    await opening;
    f.opens[0].display.setValue('123456');
    f.opens[0].callbacks.confirm();
    await settle();
    assert.equal(f.api.calls.length, 0);
    assert.match(String(f.errors.at(-1)?.message), /赠送数量/);
    f.opens[0].display.setValue('42');
    f.opens[0].display.alternate.setValue('10');
    f.opens[0].callbacks.confirm();
    await settle();
    assert.equal(f.api.calls.length, 0);
    assert.match(String(f.errors.at(-1)?.message), /不能赠送给自己/);
});

test('gateway gifting outage is reported accurately without pretending success', async () => {
    const output = ts.transpileModule(clientSource, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    let request;
    const response = {
        ok: false, status: 502,
        json: async () => ({ code: 'UPSTREAM_UNAVAILABLE', message: '业务服务暂时不可用，请稍后重试', data: { service: 'gifting' } }),
    };
    vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, {
        module, exports: module.exports,
        require: () => ({ ProtocolHttpClient: { fetch: async (url, init) => { request = { url: String(url), init }; return response; } } }),
        URL, AbortController, Set, Math, Promise, Error,
    });
    const api = new module.exports.GiftingClient('https://test.example/', async () => 'token', () => 'device');
    await assert.rejects(api.send(635679, 'ROOM_CARD', 1, 'client:gift:test'), error => {
        assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
        assert.equal(error.status, 502);
        assert.equal(error.message, '测试服赠送服务当前不可用，请联系管理员检查后重试');
        return true;
    });
    assert.equal(request.url, 'https://test.example/api/v2/gifts');
    assert.equal(request.init.method, 'POST');
    assert.deepEqual(JSON.parse(request.init.body), { recipientId: 635679, asset: 'ROOM_CARD', quantity: 1 });
    assert.equal(request.init.headers['X-Aoo-Api-Version'], '1');
    assert.equal(request.init.headers['Idempotency-Key'], 'client:gift:test');
    assert.equal(request.init.headers.Authorization, 'Bearer token');
    assert.equal(request.init.headers['X-Device-Id'], 'device');
    assert.equal(request.init.headers['X-Client-Channel'], 'creator-web');
    assert.equal(request.init.headers['X-Client-Version'], '1.0.0');
    assert.equal(request.init.headers['Content-Type'], 'application/json');
});

test('near-miss gateway failures preserve the server message', async () => {
    const output = ts.transpileModule(clientSource, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    for (const sample of [
        { status: 501, code: 'UPSTREAM_UNAVAILABLE', service: 'gifting', message: '501 original' },
        { status: 502, code: 'DEPENDENCY_TIMEOUT', service: 'gifting', message: 'code original' },
        { status: 502, code: 'UPSTREAM_UNAVAILABLE', service: 'hall', message: 'service original' },
    ]) {
        const module = { exports: {} };
        vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, {
            module, exports: module.exports,
            require: () => ({ ProtocolHttpClient: { fetch: async () => ({
                ok: false, status: sample.status,
                json: async () => ({ code: sample.code, message: sample.message, data: { service: sample.service } }),
            }) } }),
            URL, AbortController, Set, Math, Promise, Error,
        });
        const api = new module.exports.GiftingClient('https://test.example/', async () => 'token', () => 'device');
        await assert.rejects(api.send(2, 'ROOM_CARD', 1, 'client:gift:near-miss'), error => {
            assert.equal(error.message, sample.message);
            assert.equal(error.status, sample.status);
            return true;
        });
    }
});
