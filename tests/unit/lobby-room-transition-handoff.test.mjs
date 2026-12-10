import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const projectTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(projectTypeScript) ? projectTypeScript : creatorTypeScript);
const routerPath = '../../assets/Login/Code/Navigation/SceneRouter.ts';
const controllerPath = '../../assets/Lobby/Code/LobbyScreenController.ts';

function load(source, imports = () => ({})) {
    const result = ts.transpileModule(source, {
        reportDiagnostics: true,
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    assert.equal(result.diagnostics?.length ?? 0, 0);
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${result.outputText}\n})(require,module,module.exports)`, {
        module, require: imports, console: { warn() {}, info() {} },
    });
    return module.exports;
}

const read = relative => readFileSync(new URL(relative, import.meta.url), 'utf8');
function harness() {
    const log = [], routes = [];
    let finishMount;
    class FakeLobby {
        constructor(_account, _role, _protocol, _logout, _recovery, opts) { this.opts = opts; }
        mount() { return new Promise(resolve => { finishMount = resolve; }); }
        destroy() {}
    }
    const { SceneRouter } = load(read(routerPath), path => path.includes('LobbyScreenController') ?
        { LobbyScreenController: FakeLobby } :
        path.includes('HostRouteStore') ? { hostRouteStore: { save: (...args) => routes.push(args) } } : {});
    const router = new SceneRouter({}, { protocol: {} }, {});
    router.started = true;
    const old = {
        pending: true, aborted: false,
        isCurrent: () => old.pending,
        update: () => log.push('rearm'),
        commitAfterPresentation: async () => { log.push('present'); old.pending = false; },
        cancel: () => { old.aborted = true; old.pending = false; },
    };
    router.startupTransition = old;
    const mounting = router.mountLobby({ accountId: 1 }, {}, { isValid: true });
    return { router, old, mounting, releaseMount: () => finishMount({ isValid: true }), log, routes };
}

test('a rendered room retires the older lobby cover before its delayed mount resolves', async () => {
    const h = harness();
    h.router.lobby.opts.onAuthoritativeRoomPresented();
    await Promise.resolve();
    assert.deepEqual(h.log, ['rearm', 'present']);
    assert.equal(h.old.pending, false);
    assert.equal(h.router.startupTransition, null);
    h.releaseMount();
    await h.mounting;
    assert.equal(h.routes.length, 0, 'late lobby initialization cannot overwrite the room route');
});

test('an old lobby callback never finishes a newer route and an ordinary lobby retains its save', async () => {
    const h = harness();
    const newer = { isCurrent: () => true };
    h.router.startupTransition = newer;
    h.router.navigationGeneration++;
    h.router.lobby.opts.onAuthoritativeRoomPresented();
    assert.equal(h.router.startupTransition, newer);
    assert.deepEqual(h.log, []);
    h.releaseMount();
    await h.mounting;
    assert.equal(h.routes.length, 0);
    const ordinary = harness();
    ordinary.releaseMount();
    await ordinary.mounting;
    assert.equal(ordinary.routes[0][1].name, 'lobby');
    assert.equal(ordinary.router.startupTransition, ordinary.old);
});

test('only a successfully resolved registered room entry notifies the lobby transition owner', async () => {
    const file = ts.createSourceFile('LobbyScreenController.ts', read(controllerPath), ts.ScriptTarget.Latest, true);
    const cls = file.statements.find(n => ts.isClassDeclaration(n) && n.name?.text === 'LobbyScreenController');
    const entry = cls.members.find(n => ts.isMethodDeclaration(n) && n.name?.getText(file) === 'enterAuthoritativeSubgame');
    assert.ok(entry);
    const { EntryHarness } = load(`export class EntryHarness { ${entry.getText(file)} }`);
    const target = new EntryHarness();
    const seen = [];
    target.startupOptions = { onAuthoritativeRoomPresented: () => seen.push('presented') };
    target.rememberRoomRecoveryIntent = () => { };
    target.runtimePreloads = new Map();
    target.gameRuntimeEntries = { resolveUnique: () => ({ id: 'fixture', enter: async () => { throw Error('entry failed'); } }) };
    await assert.rejects(target.enterAuthoritativeSubgame({}), /entry failed/);
    assert.deepEqual(seen, []);
    target.gameRuntimeEntries = { resolveUnique: () => ({ id: 'fixture', enter: async () => {} }) };
    await target.enterAuthoritativeSubgame({});
    assert.deepEqual(seen, ['presented']);
});
