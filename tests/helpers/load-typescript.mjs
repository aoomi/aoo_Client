import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);

/** Uses an existing compiler; does not download packages or start Creator. */
export function loadTypeScript(url, bindings = {}) {
    const ts = require(process.env.AOO_TEST_TYPESCRIPT || 'typescript');
    const compiled = ts.transpileModule(readFileSync(url, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
        reportDiagnostics: true,
    });
    assert.equal(compiled.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
    const module = { exports: {} };
    vm.runInNewContext(compiled.outputText, {
        module, exports: module.exports, console, setTimeout, clearTimeout,
        require: name => bindings[name] ?? {},
    }, { filename: String(url) });
    return module.exports;
}
