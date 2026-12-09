import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require(process.env.AOO_TEST_TYPESCRIPT || 'typescript');
const root = path.resolve(import.meta.dirname, '../..');
const file = path.join(root, 'assets/Lobby/Code/HallRoomGateway.ts');
const source = fs.readFileSync(file, 'utf8');
const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true,
});
assert.equal(compiled.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
const module = { exports: {} };
vm.runInNewContext(compiled.outputText, {
    exports: module.exports, module,
    require: () => ({}), console, setTimeout, clearTimeout,
}, { filename: file });
const { createRoomRuleFields, normalizeCreateRoomRules } = module.exports;
const plain = value => JSON.parse(JSON.stringify(value));

test('XML controls preserve server option IDs and defaults for CD299 rather than injecting fixed options', () => {
    const fields = [{ key: 'xmlGroup1600003', control: 'radio', defaultValue: 510019,
        options: [{ value: 510019, label: 'XML option' }] }];
    assert.deepEqual(plain(createRoomRuleFields('chengdu2999', fields, 'NEWSERVER_XML')), fields);
    assert.deepEqual(plain(normalizeCreateRoomRules('chengdu2999', { xmlGroup1600003: 510019 }, 'NEWSERVER_XML')),
        { xmlGroup1600003: 510019 });
});

test('legacy database rules still validate room-end selections', () => {
    assert.deepEqual(plain(normalizeCreateRoomRules('chengdu2999', { roomEndSelection: 'ROUND_COUNT:10' })), { roundCount: 10 });
    assert.throws(() => normalizeCreateRoomRules('chengdu2999', { roundCount: 99 }));
});

test('XML selections are copied and survive normalization for ordinary games', () => {
    const input = { xmlGroup1500001: 500002 };
    const result = normalizeCreateRoomRules('chengdu2001', input, 'NEWSERVER_XML');
    assert.deepEqual(plain(result), input);
    assert.notEqual(result, input);
});
