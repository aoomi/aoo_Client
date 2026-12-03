import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);

function loadTypeScript(path) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    const transpiled = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    assert.equal(transpiled.diagnostics?.length ?? 0, 0);
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports)`, {
        require: () => ({}), module, console, globalThis,
    });
    return module.exports;
}

const { ProductionApiError } = loadTypeScript('../../assets/Common/Code/Runtime/Activity/ProductionApiClient.ts');
const { roomEntryFailureMessage } = loadTypeScript('../../assets/Lobby/Code/RoomEntryFailureMessage.ts');

test('exact live Hall policy failure uses the test-server explanation', () => {
    const error = new ProductionApiError(
        'HALL_INTERNAL_ERROR', 'missing confirmed room-card policy', 500, true, 'trace-redacted');
    assert.equal(roomEntryFailureMessage(error),
        '测试服房卡规则尚未配置，暂时无法进入模板桌，请联系管理员');
    assert.equal(roomEntryFailureMessage({
        code: 'HALL_INTERNAL_ERROR', status: 500,
        data: { message: 'missing confirmed room-card policy' },
    }), '测试服房卡规则尚未配置，暂时无法进入模板桌，请联系管理员');
});

test('HALL_RULE_DISABLED code has priority over message substring classification', () => {
    const error = new ProductionApiError(
        'HALL_RULE_DISABLED', 'missing confirmed room-card policy', 409, false, 'trace-redacted');
    assert.equal(roomEntryFailureMessage(error), '该模板桌规则当前不可用，请联系管理员');
    assert.equal(roomEntryFailureMessage({ code: 'HALL_RULE_DISABLED', status: 409, message: 'disabled' }),
        '该模板桌规则当前不可用，请联系管理员');
});

test('near-miss and compound English policy messages do not receive the exact live mapping', () => {
    for (const message of [
        'upstream: missing confirmed room-card policy',
        'missing confirmed room-card policy; retry later',
        'missing confirmed room-card policies',
    ]) {
        assert.equal(roomEntryFailureMessage(new ProductionApiError(
            'HALL_INTERNAL_ERROR', message, 500, true)), '进入房间失败，请稍后重试');
    }
});

test('other codes and ordinary errors preserve safe Chinese detail or fail generically', () => {
    assert.equal(roomEntryFailureMessage(new ProductionApiError(
        'HALL_OTHER', '当前玩法维护中', 503, true)), '当前玩法维护中');
    assert.equal(roomEntryFailureMessage(new Error('房间线路维护中')), '房间线路维护中');
    assert.equal(roomEntryFailureMessage({ code: 'HALL_OTHER', status: 418, message: 'unknown upstream failure' }),
        '进入房间失败，请稍后重试');
    assert.equal(roomEntryFailureMessage({ code: 'SESSION_EXPIRED', status: 401, message: 'expired' }),
        '登录状态已失效，请重新登录');
});

test('every failure branch remains a non-empty failure message', () => {
    for (const reason of [undefined, null, '', {}, new Error('boom'),
        new ProductionApiError('HALL_RULE_DISABLED', 'disabled', 409, false)]) {
        const message = roomEntryFailureMessage(reason);
        assert.ok(message.length > 0);
        assert.doesNotMatch(message, /成功|已进入/);
    }
});
