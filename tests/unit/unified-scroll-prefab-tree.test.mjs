import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const installed = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const bundled = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(installed) ? installed : bundled);
const source = readFileSync(new URL('../../assets/Common/Code/UI/UnifiedScroll.ts', import.meta.url), 'utf8');

test('bulk prefab setup wraps only existing, valid and unconfigured scroll views', () => {
    const result = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
    });
    assert.equal(result.diagnostics?.length ?? 0, 0);
    class Component {}
    class ScrollView {}
    class PageView extends ScrollView {}
    const decorate = (...args) => args.length === 2 ? undefined : () => {};
    const cc = { Component, ScrollView, PageView, Enum: x => x, isValid: x => x.valid,
        _decorator: { ccclass: () => id => id, property: decorate } };
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${result.outputText}\n})(require,module,module.exports)`,
        { module, require: name => name === 'cc' ? cc : {} });
    const { UnifiedScroll } = module.exports;
    function node(view, children = [], valid = true, policy) {
        return { view, children, valid, policy,
            getComponent(type) {
                if (type === UnifiedScroll) return this.policy;
                return this.view instanceof type ? this.view : null;
            } };
    }
    const child = node(new ScrollView()), page = node(new PageView());
    const prior = { authored: true };
    const configured = node(new ScrollView(), [], true, prior);
    const unused = node(undefined, [child, node(new ScrollView(), [], false), page, configured]);
    const root = node(new ScrollView(), [unused]);
    const applied = [];
    UnifiedScroll.ensure = n => { applied.push(n); n.policy = { new: true }; };
    UnifiedScroll.ensureTree(root);
    UnifiedScroll.ensureTree(root);
    assert.deepEqual(applied, [root, child]);
    assert.equal(configured.policy, prior);
    assert.equal(unused.policy, undefined);
    assert.equal(page.policy, undefined);
});
