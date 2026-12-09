import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const template = readFileSync(new URL('../../preview-template/index.ejs', import.meta.url), 'utf8');
const scripts = [...template.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const entry = scripts.find(script => script.includes('window.__aoo_LOCAL_PREVIEW_OPT_IN__ ='));
const engine = scripts.find(script => script.includes('document.createElement'))
    .replace(/<%-[\s\S]*?%>/g, JSON.stringify('COCOS_ENGINE'));

function preview(search, ready = false) {
    const writes = [], alerts = [];
    const context = {
        location: { origin: 'http://localhost:7456', hostname: 'localhost', search },
        URLSearchParams,
        __aoo_LOCAL_PREVIEW_BOOTSTRAP_READY__: ready,
        document: {
            write: value => writes.push(value),
            createElement: () => ({ setAttribute() {}, style: {} }),
            body: { appendChild: element => alerts.push(element) },
        },
    };
    context.window = context;
    vm.runInNewContext(entry, context);
    vm.runInNewContext(engine, context);
    return { writes, alerts };
}

test('ordinary Creator preview loads engine without requesting issuer', () => {
    for (const search of ['', '?aooPreviewBootstrap=0', '?aoopreviewbootstrap=1']) {
        const result = preview(search);
        assert.deepEqual(result.writes, ['COCOS_ENGINE']);
        assert.equal(result.alerts.length, 0);
    }
});

test('explicit special preview blocks engine when issuer is unavailable', () => {
    const result = preview('?aooPreviewBootstrap=1');
    assert.equal(result.writes.length, 1);
    assert.match(result.writes[0], /18662\/bootstrap.js/);
    assert.equal(result.alerts.length, 1);
    assert.match(result.alerts[0].textContent, /local-preview-login/);
});

test('explicit special preview loads engine after successful issuer handoff', () => {
    const result = preview('?aooPreviewBootstrap=1', true);
    assert.equal(result.writes.length, 2);
    assert.equal(result.writes[1], 'COCOS_ENGINE');
    assert.equal(result.alerts.length, 0);
});
