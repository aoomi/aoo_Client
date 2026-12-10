import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('refresh queues every registered and module-routed form after the current surface is visible', () => {
    const manager = read('assets/Common/Code/Runtime/ui/LegacyFormManager.ts');
    const registry = read('assets/Common/Code/Runtime/ui/ModulePrefabRegistry.ts');
    const lobby = read('assets/Lobby/Code/LobbyScreenController.ts');
    const router = read('assets/Login/Code/Navigation/SceneRouter.ts');
    assert.match(registry, /export function listModulePrefabForms/);
    assert.match(manager, /const paths = Array\.from\(new Set<string>\(\[/);
    assert.match(manager, /\.\.\.Array\.from\(this\.options\.keys\(\)\)/);
    assert.doesNotMatch(manager, /const paths = \[\.\.\.new Set/);
    assert.doesNotMatch(manager, /\.\.\.this\.options\.keys\(\)/);
    assert.match(manager, /\.\.\.listCommonPrefabForms\(\)/);
    assert.match(manager, /\.\.\.listGamePrefabForms\(\)/);
    assert.ok(manager.indexOf('...listGamePrefabForms()') < manager.indexOf('...listCommonPrefabForms()'),
        'game-room forms must lead the background preload queue');
    assert.ok(manager.indexOf('...listCommonPrefabForms()') < manager.indexOf('...Array.from(this.options.keys())'),
        'shared room forms must load before optional registered pages');
    assert.match(manager, /includeModules \? listModulePrefabForms\(\) : \[\]/);
    assert.match(manager, /preloadRefreshSurface\(includeModules = true, concurrency = 1\)/);
    assert.match(manager, /await this\.waitForBackgroundWarmupSlot\(\)/);
    assert.match(manager, /requestIdleCallback/);
    assert.match(manager, /this\.deferBackgroundWarmup\(1_200\)/);
    assert.doesNotMatch(lobby, /await refreshSurfaceWarmup/);
    const mount = lobby.slice(lobby.indexOf('public async mount('), lobby.indexOf('public completeInitialPresentation('));
    assert.doesNotMatch(mount, /preloadRefreshSurface\(/);
    assert.match(lobby, /completeInitialPresentation\(\)[\s\S]*?setTimeout\([\s\S]*?preloadRefreshSurface\(true, 1\)/);
    assert.match(router, /await this\.releaseStartupTransition\(\)[\s\S]*?this\.lobby\?\.completeInitialPresentation\(\)/);
});

test('login uses public warmup while an active room warms only room-reachable panels', () => {
    const login = read('assets/Login/Code/Bootstrap/LoginScreenBootstrap.ts');
    const room = read('assets/Games/Poker/PDK/Common/Code/Runtime/PdkGameSceneLauncher.ts');
    assert.match(login, /forms\.preloadRefreshSurface\(false, 1\)/);
    assert.doesNotMatch(room, /forms\.preloadRefreshSurface/);
    assert.match(room, /Room-reachable panels are preloaded by PdkSwitchCoordinator/);
});

test('button and background warmup share prefab and bundle single-flight caches', () => {
    const manager = read('assets/Common/Code/Runtime/ui/LegacyFormManager.ts');
    assert.match(manager, /prefabLoading = new Map<string, Promise<Prefab \| null>>/);
    assert.match(manager, /const pending = this\.prefabLoading\.get\(normalizedPath\)/);
    assert.match(manager, /if \(pending\) return pending/);
    assert.match(manager, /bundleLoading = new Map<string, Promise<AssetManager\.Bundle \| null>>/);
});

test('lobby form loading never opens a second per-button loading presentation', () => {
    const manager = read('assets/Common/Code/Runtime/ui/LegacyFormManager.ts');
    assert.match(manager, /loading: !this\.externalLoadingPresentation/);
    assert.match(manager, /if \(!this\.externalLoadingPresentation\) this\.changeLoading\(1\)/);
});
