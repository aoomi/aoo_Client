import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = value => fs.readFileSync(path.join(project, value), 'utf8');

function compile(source, imports = {}) {
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${output}\n})(require,module,module.exports)`, {
        module, exports: module.exports, require: name => imports[name] ?? {}, console, setTimeout, clearTimeout,
    });
    return module.exports;
}

test('fullscreen input shield follows the UI host and does not mutate prefab masks', () => {
    const manager = read('assets/Common/Code/Runtime/ui/LegacyFormManager.ts');
    assert.match(manager, /this\.uiLayer\.on\(Node\.EventType\.SIZE_CHANGED, this\.syncModalInputShield, this\)/);
    assert.match(manager, /shield\.setContentSize\(host\.width, host\.height\)/);
    assert.match(manager, /this\.modalMask\.addComponent\(BlockInputEvents\)/);
    assert.match(manager, /if \(topModal\?\.path === entry\.path\) this\.modalMask\.setSiblingIndex\(sibling\+\+\)/);
    assert.doesNotMatch(manager, /addComponent\(Button\).*modalMask/);
});

test('infinite list loads twenty, prefetches near the end, and discards a stale reset page', async () => {
    const { InfinitePagedList } = compile(read('assets/Common/Code/UI/InfinitePagedList.ts'));
    const calls = [];
    const deferred = [];
    const renders = [];
    const list = new InfinitePagedList((cursor, limit) => {
        calls.push({ cursor, limit });
        return new Promise(resolve => deferred.push(resolve));
    }, values => renders.push([...values]));
    const first = list.reset();
    assert.deepEqual(calls, [{ cursor: undefined, limit: 20 }]);
    deferred.shift()({ items: Array.from({ length: 20 }, (_, index) => index), nextCursor: 'p2' });
    assert.equal(await first, true);
    list.onVisibleRange(14);
    assert.equal(calls.length, 1);
    list.onVisibleRange(15);
    assert.deepEqual(calls[1], { cursor: 'p2', limit: 20 });
    const staleResolve = deferred.shift();
    const reset = list.reset();
    assert.equal(calls.length, 3);
    staleResolve({ items: Array.from({ length: 20 }, (_, index) => 20 + index), nextCursor: 'p3' });
    deferred.shift()({ items: [100, 101], done: true });
    assert.equal(await reset, true);
    await Promise.resolve();
    assert.equal(JSON.stringify(list.snapshot()), '[100,101]');
    assert.equal(JSON.stringify(renders.at(-1)), '[100,101]');
    list.dispose();
});

test('production paged lists prefetch one viewport before bottom and retain twenty-row authority', () => {
    class UITransform { constructor(height = 300) { this.height = height; } }
    class Node {
        constructor() { this.isValid = true; this.listeners = new Map(); this.transform = new UITransform(); }
        getComponent(Type) { return Type === UITransform ? this.transform : null; }
        on(type, fn) { this.listeners.set(type, fn); }
        off(type) { this.listeners.delete(type); }
        emit(type) { this.listeners.get(type)?.(); }
    }
    class ScrollView {
        static EventType = { SCROLLING: 'scrolling', SCROLL_TO_BOTTOM: 'bottom' };
        constructor() { this.node = new Node(); this.current = 0; this.maximum = 1_000; }
        getScrollOffset() { return { y: this.current }; }
        getMaxScrollOffset() { return { y: this.maximum }; }
    }
    const { InfiniteScrollTrigger } = compile(read('assets/Common/Code/UI/InfiniteScrollTrigger.ts'), {
        cc: { ScrollView, UITransform },
    });
    const view = new ScrollView(); let loads = 0;
    const dispose = InfiniteScrollTrigger.bind(view, () => { loads += 1; });
    view.current = 600; view.node.emit('scrolling'); assert.equal(loads, 0);
    view.current = 701; view.node.emit('scrolling'); assert.equal(loads, 1);
    view.current = 800; view.node.emit('bottom'); assert.equal(loads, 1, 'same page must stay single-fire');
    view.maximum = 1_500; view.node.emit('scrolling');
    view.current = 1_201; view.node.emit('scrolling'); assert.equal(loads, 2);
    dispose(); assert.equal(view.node.listeners.size, 0);

    for (const file of [
        'assets/Club/Code/Runtime/ClubUsersController.ts',
        'assets/Club/Code/Runtime/LegacyClubRecordUserController.ts',
        'assets/Club/Code/Runtime/LegacyClubRecordListController.ts',
        'assets/Club/Code/Runtime/LegacyClubReportController.ts',
        'assets/Club/Code/Runtime/LegacyClubRecordUserDayController.ts',
        'assets/Club/Code/Runtime/UnionMemberListController.ts',
        'assets/Club/Code/Runtime/LegacyUnionZhongzhiManagerController.ts',
        'assets/Club/Code/Runtime/LegacyUnionZhongzhiRankController.ts',
    ]) assert.match(read(file), /InfiniteScrollTrigger\.bind/);
    assert.match(read('assets/Club/Code/Runtime/ClubUsersController.ts'), /rows\.length < 20/);
    assert.match(read('assets/Club/Code/Runtime/LegacyClubRecordUserController.ts'), /query \? 100 : 20/);
    assert.match(read('assets/Club/Code/Runtime/LegacyClubRecordListController.ts'), /query \? 100 : 20/);
    const day = read('assets/Club/Code/Runtime/LegacyClubRecordUserDayController.ts');
    assert.match(day, /historyCursors\.get\(requestedPage\) \?\? 0, 20/);
    assert.match(day, /this\.reachedEnd = !result\.hasMore/);
});

test('short legacy pages are buffered sequentially to twenty without crossing errors or duplicating rows', async () => {
    const { loadSequentialPageBuffer } = compile(read('assets/Common/Code/UI/SequentialPageBuffer.ts'));
    const calls = [];
    const result = await loadSequentialPageBuffer(1, 20, async page => {
        calls.push(page);
        const start = (page - 1) * 8;
        return { items: Array.from({ length: 8 }, (_, index) => ({ id: start + index })), done: page === 3 };
    }, row => String(row.id));
    assert.deepEqual(calls, [1, 2, 3], 'eight-row service pages must be fetched strictly in order');
    assert.equal(result.items.length, 24);
    assert.equal(result.lastPage, 3);
    assert.equal(result.reachedEnd, true);

    const duplicate = await loadSequentialPageBuffer(1, 20, async page => ({
        items: Array.from({ length: 10 }, (_, index) => ({ id: (page - 1) * 9 + index })),
        done: page === 3,
    }), row => String(row.id));
    assert.equal(duplicate.items.length, 28, 'overlapping pages must retain first occurrence order and remove duplicates');
    assert.equal(JSON.stringify(duplicate.items.slice(0, 12).map(row => row.id)),
        JSON.stringify(Array.from({ length: 12 }, (_, index) => index)));

    const errorCalls = [];
    await assert.rejects(loadSequentialPageBuffer(1, 20, async page => {
        errorCalls.push(page);
        if (page === 2) throw new Error('page failed');
        return { items: Array.from({ length: 8 }, (_, id) => ({ id })), done: false };
    }, row => String(row.id)), /page failed/);
    assert.deepEqual(errorCalls, [1, 2], 'a failed page must stop the chain without later requests');

    const repeated = [];
    await assert.rejects(loadSequentialPageBuffer(1, 20, async page => {
        repeated.push(page);
        return { items: [{ id: 1 }], done: false };
    }, row => String(row.id)), /没有新数据/);
    assert.deepEqual(repeated, [1, 2], 'a repeated non-empty page must stop after detecting no progress');

    const budgeted = [];
    await assert.rejects(loadSequentialPageBuffer(1, 20, async page => {
        budgeted.push(page);
        return { items: [{ id: page }], done: false };
    }, row => String(row.id), 3), /超过安全页数/);
    assert.deepEqual(budgeted, [1, 2, 3], 'page budget must stop a malformed endless service');

    const report = read('assets/Club/Code/Runtime/LegacyClubReportController.ts');
    const members = read('assets/Club/Code/Runtime/UnionMemberListController.ts');
    assert.match(report, /loadSequentialPageBuffer\(refresh \? 1 : this\.page \+ 1, 20/);
    assert.match(report, /done: page >= totalPages/);
    assert.match(report, /Number\.isInteger\(reportedPages\)/);
    assert.match(members, /loadSequentialPageBuffer\(refresh \? 1 : this\.page \+ 1, 20/);
    assert.match(members, /done: rows\.length === 0/);
});

test('all five Zhongzhi auxiliary scroll streams commit pages only after current successful responses', async () => {
    class Component {}
    class Node {}
    class Button { static EventType = { CLICK: 'click' }; }
    class Toggle { static EventType = { TOGGLE: 'toggle' }; }
    const sequential = compile(read('assets/Common/Code/UI/SequentialPageBuffer.ts'));
    const { LegacyUnionZhongzhiManagerController } = compile(
        read('assets/Club/Code/Runtime/LegacyUnionZhongzhiManagerController.ts'), {
            cc: { Button, EditBox: class {}, Label: class {}, Layout: class {}, Node, ScrollView: class {}, Toggle, instantiate: () => ({}), resources: {} },
            '../../../Common/Code/Runtime/network/ProtocolClient': {},
            '../../../Games/Common/Code/Catalog/CatalogFamilyBindings': { populateAuthoritativeGameNames() {} },
            '../../../Common/Code/Runtime/ui/LegacyFormManager': {},
            '../../../Common/Code/UI/InfiniteScrollTrigger': { InfiniteScrollTrigger: { bind: () => () => {} } },
            '../../../Common/Code/UI/SequentialPageBuffer': sequential,
            './ClubDynamicLabel': { setClubDynamicLabel() {} },
        });
    const controller = new LegacyUnionZhongzhiManagerController({}, {});
    for (const key of ['teamDetail', 'alive', 'audit', 'auxiliary', 'raceInfo']) {
        const first = controller.beginFlow(key, true);
        assert.equal(first.page, 1);
        assert.equal(controller.beginFlow(key, false), null, `${key} must be single-flight`);
        const refreshed = controller.beginFlow(key, true);
        assert.equal(refreshed.page, 1, `${key} refresh must replace an in-flight request`);
        assert.equal(controller.commitFlow(key, first.generation, 99, 1), false, `${key} replaced response must stay stale`);
        controller.finishFlow(key, refreshed.generation);
        const restarted = controller.beginFlow(key, true);
        assert.equal(controller.commitFlow(key, restarted.generation, restarted.page, 20), true);
        controller.finishFlow(key, restarted.generation);
        const second = controller.beginFlow(key, false);
        assert.equal(second.page, 2);
        controller.finishFlow(key, second.generation); // request failed: page 2 is not committed
        const retry = controller.beginFlow(key, false);
        assert.equal(retry.page, 2, `${key} must retry the failed page`);
        assert.equal(controller.commitFlow(key, retry.generation, retry.page, 0), true);
        controller.finishFlow(key, retry.generation);
        assert.equal(controller.beginFlow(key, false), null, `${key} must stay stopped at its empty last page`);
        controller.resetFlow(key);
        assert.equal(controller.commitFlow(key, retry.generation, 99, 1), false, `${key} must reject a stale response after reset`);

        const calls = [];
        const buffered = controller.beginFlow(key, true);
        const result = await controller.loadBufferedFlow(key, buffered, async page => {
            calls.push(page);
            return Array.from({ length: 10 }, (_, index) => ({ id: (page - 1) * 10 + index }));
        }, row => String(row.id));
        controller.finishFlow(key, buffered.generation);
        assert.deepEqual(calls, [1, 2], `${key} must serially buffer two ten-row pages`);
        assert.equal(result.rows.length, 20);

        controller.resetFlow(key);
        const repeated = controller.beginFlow(key, true);
        await assert.rejects(controller.loadBufferedFlow(key, repeated, async () =>
            Array.from({ length: 10 }, (_, id) => ({ id })), row => String(row.id)), /没有新数据/);
        controller.finishFlow(key, repeated.generation);
        assert.equal(controller.auxiliaryFlows[key].page, 0, `${key} repeated pages must not commit a cursor`);

        controller.resetFlow(key);
        const failed = controller.beginFlow(key, true);
        const failedCalls = [];
        await assert.rejects(controller.loadBufferedFlow(key, failed, async page => {
            failedCalls.push(page);
            if (page === 2) throw new Error('second page failed');
            return Array.from({ length: 10 }, (_, id) => ({ id }));
        }, row => String(row.id)), /second page failed/);
        controller.finishFlow(key, failed.generation);
        assert.deepEqual(failedCalls, [1, 2]);
        assert.equal(controller.auxiliaryFlows[key].page, 0, `${key} failed second page must roll back the cursor`);
    }
    const source = read('assets/Club/Code/Runtime/LegacyUnionZhongzhiManagerController.ts');
    for (const key of ['teamDetail', 'alive', 'audit', 'auxiliary', 'raceInfo']) {
        assert.match(source, new RegExp(`beginFlow\\('${key}', refresh\\)`));
        assert.match(source, new RegExp(`loadBufferedFlow[\\s\\S]{0,160}\\('${key}', token`));
        assert.match(source, new RegExp(`finishFlow\\('${key}', token\\.generation\\)`));
    }
    assert.doesNotMatch(source, /(?:teamPage|alivePage|auditPage|auxiliaryPage) \+= 1/,
        'scroll handlers must never advance a page before a response succeeds');

    const auditCalls = [];
    const auditClient = { request: async (_protocol, body) => {
        auditCalls.push(body.pageNum);
        return Array.from({ length: 10 }, (_, index) => ({
            shortPlayer: { pid: (body.pageNum - 1) * 10 + index + 1 },
        }));
    } };
    const auditController = new LegacyUnionZhongzhiManagerController({}, auditClient);
    const auditRoot = {};
    const content = { children: [], addChild(node) { this.children.push(node); }, getComponent() { return { updateLayout() {} }; } };
    const demo = {};
    auditController.form = { node: {} };
    auditController.context = { clubId: 7, unionId: 8 };
    auditController.desc = (root, name) => {
        if (name === 'memberExamineNode') return auditRoot;
        if (root === auditRoot && name === 'content') return content;
        if (root === auditRoot && name === 'demo') return demo;
        return null;
    };
    auditController.label = () => {};
    auditController.rowClick = () => {};
    await auditController.loadAudit(true);
    assert.deepEqual(auditCalls, [1, 2], 'the real audit loader must request ten plus ten in order');
    assert.equal(content.children.length, 20, 'the real audit loader must render the full preloaded buffer');
});

test('Zhongzhi time and league summary reject stale close/reopen and period responses', async () => {
    class Node {}
    class Button { static EventType = { CLICK: 'click' }; }
    class Toggle { static EventType = { TOGGLE: 'toggle' }; }
    const sequential = compile(read('assets/Common/Code/UI/SequentialPageBuffer.ts'));
    const pending = [];
    const { LegacyUnionZhongzhiManagerController } = compile(
        read('assets/Club/Code/Runtime/LegacyUnionZhongzhiManagerController.ts'), {
            cc: { Button, EditBox: class {}, Label: class {}, Layout: class {}, Node, ScrollView: class {}, Toggle, instantiate: () => ({}) },
            '../../../Common/Code/Runtime/network/ProtocolClient': {},
            '../../../Common/Code/Runtime/ui/LegacyFormManager': {},
            '../../../Common/Code/UI/InfiniteScrollTrigger': { InfiniteScrollTrigger: { bind: () => () => {} } },
            '../../../Common/Code/UI/SequentialPageBuffer': sequential,
            './ClubDynamicLabel': { setClubDynamicLabel() {} },
        });
    const client = { request: () => new Promise((resolve, reject) => pending.push({ resolve, reject })) };
    const tips = [];
    const controller = new LegacyUnionZhongzhiManagerController({ show: async (...args) => { tips.push(args); } }, client);
    const form = { node: {} };
    controller.form = form;
    controller.renderTimeOptions = () => {};
    controller.openRank = () => {};
    controller.loadTeams = async () => {};
    const oldTimes = controller.loadTimes();
    controller.invalidateMainLists();
    controller.form = form; // cached form object reused after close/reopen
    const newTimes = controller.loadTimes();
    pending[0].reject(new Error('old request failed'));
    await oldTimes;
    assert.equal(controller.times.length, 0, 'old cached-form response must not hydrate the reopened view');
    assert.equal(tips.length, 0, 'a stale rejected request must not show an error over the reopened view');
    pending[1].resolve([{ type: 2 }]);
    await newTimes;
    assert.equal(controller.periodType, 2);

    const labels = [];
    controller.desc = (_root, name) => name === 'buttomNode' ? {} : null;
    controller.label = (_root, name, value) => labels.push([name, value]);
    controller.context = { clubId: 7, unionId: 8 };
    controller.periodType = 3;
    const oldSum = controller.loadLeagueSum({});
    controller.periodType = 4;
    const newSum = controller.loadLeagueSum({});
    pending[2].resolve({ scorePointSum: 111 });
    await oldSum;
    assert.equal(labels.length, 0, 'old period summary must not overwrite the new period');
    pending[3].resolve({ scorePointSum: 222 });
    await newSum;
    assert.match(labels[0][1], /222/);
});

test('refresh restoration and login-to-lobby transition keep one authoritative presentation owner', () => {
    const route = read('assets/Login/Code/Navigation/SceneRouter.ts');
    const transition = read('assets/Common/Code/Runtime/ui/PresentationTransitionCoordinator.ts');
    assert.match(route, /hostRouteStore\.load\(String\(account\.accountId\)\)/);
    assert.match(route, /savedRoute\?\.name === 'club'/);
    assert.match(route, /restoreLastClubBeforeShow: true/);
    assert.ok(route.indexOf("await getOrLoadBundle('lobby')") < route.indexOf("await this.loadOwnedScene('MainScene')"));
    assert.match(route, /await this\.waitForTargetPresentation\(\);[\s\S]*await this\.releaseStartupTransition\(\)/);
    assert.match(route, /retainCurrentFrame: !showDuringProgress/);
    assert.match(transition, /visibleOwnerActive/);
    assert.match(transition, /silentHandoff/);
    assert.match(transition, /Director\.EVENT_AFTER_DRAW/);
});

test('presentation transitions isolate consecutive navigation, failure and timeout ownership', async () => {
    class Texture2D {}
    class RenderTexture {}
    class Camera {}
    const director = { getScene: () => null, once() {}, off() {} };
    const { PresentationTransitionCoordinator } = compile(
        read('assets/Common/Code/Runtime/ui/PresentationTransitionCoordinator.ts'), {
            cc: { Camera, Director: { EVENT_AFTER_DRAW: 'draw' }, director, RenderTexture, Texture2D },
            '../../UI/Infrastructure': { AssetLoader: class { async bundle() { throw new Error('no asset'); } } },
            './SceneTransitionAssetCatalog': { SceneTransitionAssetCatalog: { bundle: 'common', backgroundTexture: 'bg' } },
        });
    const coordinator = new PresentationTransitionCoordinator();
    const first = coordinator.begin({ name: 'first', message: 'first', showDuringProgress: false, timeoutMs: 100 });
    const second = coordinator.begin({ name: 'second', message: 'second', showDuringProgress: false, timeoutMs: 100 });
    assert.equal(first.isCurrent(), true);
    assert.equal(second.isCurrent(), true);
    first.cancel();
    assert.equal(first.isCurrent(), false);
    assert.equal(second.isCurrent(), true, 'finishing an older navigation must not release the newer owner');
    second.fail(new Error('failed'));
    assert.equal(second.isCurrent(), true, 'failure must retain ownership for retry/cancel');
    second.cancel();
    assert.equal(second.isCurrent(), false);

    const timed = coordinator.begin({ name: 'timed', message: 'timed', showDuringProgress: false, timeoutMs: 5 });
    await new Promise(resolve => setTimeout(resolve, 12));
    assert.equal(timed.isCurrent(), true, 'timeout becomes a visible failure transaction instead of disappearing');
    timed.cancel();
    assert.equal(timed.isCurrent(), false);
});

test('unified scrolling applies tuned inertia, damping and elastic rebound instead of Creator defaults', () => {
    const source = read('assets/Common/Code/UI/UnifiedScroll.ts');
    assert.match(source, /inertia: true,[\s\S]*brake: 0\.28,[\s\S]*elastic: true,[\s\S]*bounceDuration: 0\.5/);
    assert.match(source, /view\.inertia = DEFAULT_SCROLL_POLICY\.inertia/);
    assert.match(source, /view\.brake = this\.direction === UnifiedScrollDirection\.Horizontal/);
    assert.match(source, /view\.elastic = this\.elastic/);
    assert.match(source, /underfilledBounceDuration = 0\.5/);
});

test('overscroll resistance increases continuously with pull distance and rebounds without stealing taps', () => {
    const { resistedOverscroll } = compile(read('assets/Common/Code/UI/ScrollResistance.ts'));
    const viewport = 600;
    const values = [20, 80, 200, 500].map(distance => resistedOverscroll(distance, viewport, 50, 0.12, 1));
    assert.ok(values.every((value, index) => index === 0 || value > values[index - 1]), 'pull must remain monotonic');
    const slopes = [
        (values[1] - values[0]) / 60,
        (values[2] - values[1]) / 120,
        (values[3] - values[2]) / 300,
    ];
    assert.ok(slopes[0] > slopes[1] && slopes[1] > slopes[2], 'each additional pixel must contribute less');
    assert.ok(values[3] < 72, 'rubber band must remain inside its viewport-relative limit');
    assert.equal(resistedOverscroll(-200, viewport, 50, 0.12, 1), -values[2], 'curve must be symmetric');
    assert.equal(resistedOverscroll(200, 0, 50, 0.12, 1), 0, 'invalid geometry must fail closed');
    assert.equal(resistedOverscroll(200, viewport, Number.NaN, Number.NaN, Number.NaN), 0,
        'invalid tuning must fail closed');

    const source = read('assets/Common/Code/UI/UnifiedScroll.ts');
    assert.equal((source.match(/resistedOverscroll\(/g) ?? []).length, 2, 'touch and wheel must share one curve');
    assert.match(source, /\.to\(this\.underfilledBounceDuration, \{ position: this\.contentStart \}, \{ easing: 'sineInOut' \}\)/);
    assert.match(source, /if \(!this\.dragging && dx \* dx \+ dy \* dy <= threshold\) return/);
    assert.match(source, /this\.nestedTouchActive = this\.isNestedControlTarget\(event\.target\)/);
    assert.match(source, /this\.nativeScrollView\(\)\._onTouchMoved\(event\)/);
});
