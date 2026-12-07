import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url), 'utf8');
const data = JSON.parse(readFileSync(new URL('../../assets/Club/Prefab/ClubMain.prefab', import.meta.url), 'utf8'));

const child = (node, name) => node._children.map(({ __id__ }) => data[__id__])
    .find(entry => entry?._name === name);
const root = data[data[0].data.__id__];
const eventInfo = child(child(child(root, 'Bottom'), 'Event'), 'Btn_EventInfo');

test('Btn_EventInfo groups each title and value under one semantic parent', () => {
    const expected = [
        ['Status', [['Lab_State', '比赛进行中'], ['Lab_Time', '30天12:12:12']]],
        ['Score', [['Lab_Title', '圈分：'], ['Lab_Value', '0']]],
        ['Knockout', [['Lab_Title', '淘汰分：'], ['Lab_Value', '0']]],
        ['Warning', [['Lab_Title', '预警值：'], ['Lab_Value', '0']]],
    ];
    const groups = eventInfo._children.map(({ __id__ }) => data[__id__]);
    assert.deepEqual(groups.map(group => [group._name, group._children.map(({ __id__ }) => {
        const node = data[__id__];
        const labelId = node._components.map(component => component.__id__)
            .find(id => data[id]?.__type__ === 'cc.Label');
        return [node._name, data[labelId]._string];
    })]), expected);
    const labels = groups.flatMap(group => group._children.map(({ __id__ }) => data[__id__]));
    for (const oldName of [
        'Lb_Title_1', 'Lb_Time', 'Lb_Title_2', 'Lb_Score',
        'Lb_Title_3', 'Lb_KnockoutScore', 'Lb_Title_4', 'Lb_Warning',
    ]) assert.equal(labels.some(node => node._name === oldName), false);
    const world = node => {
        const parent = node._parent ? data[node._parent.__id__] : null;
        const base = parent ? world(parent) : { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 };
        const quaternion = node._lrot;
        const localRotation = Math.atan2(
            2 * (quaternion.w * quaternion.z + quaternion.x * quaternion.y),
            1 - 2 * (quaternion.y ** 2 + quaternion.z ** 2),
        );
        const scaledX = node._lpos.x * base.scaleX;
        const scaledY = node._lpos.y * base.scaleY;
        const cosine = Math.cos(base.rotation); const sine = Math.sin(base.rotation);
        return {
            x: base.x + scaledX * cosine - scaledY * sine,
            y: base.y + scaledX * sine + scaledY * cosine,
            scaleX: base.scaleX * node._lscale.x,
            scaleY: base.scaleY * node._lscale.y,
            rotation: base.rotation + localRotation,
        };
    };
    const expectedWorld = new Map([
        ['Status/Lab_State', [-543.5883, 252.7349]],
        ['Status/Lab_Time', [-543.7062, 220.2413]],
        ['Score/Lab_Title', [-193.5531, 330.9188]],
        ['Score/Lab_Value', [-110.0268, 327.56]],
        ['Knockout/Lab_Title', [-394.6302, 218.9498]],
        ['Knockout/Lab_Value', [-307.7802, 218.9498]],
        ['Warning/Lab_Title', [-394.6302, 218.9498]],
        ['Warning/Lab_Value', [-307.7802, 218.9498]],
    ]);
    for (const group of groups) for (const { __id__ } of group._children) {
        const node = data[__id__]; const actual = world(node);
        const expectedPosition = expectedWorld.get(`${group._name}/${node._name}`);
        const transform = node._components.map(component => data[component.__id__])
            .find(component => component?.__type__ === 'cc.UITransform');
        const centerX = (0.5 - transform._anchorPoint.x) * transform._contentSize.width;
        const centerY = (0.5 - transform._anchorPoint.y) * transform._contentSize.height;
        const cosine = Math.cos(actual.rotation); const sine = Math.sin(actual.rotation);
        const visualCenter = {
            x: actual.x + centerX * actual.scaleX * cosine - centerY * actual.scaleY * sine,
            y: actual.y + centerX * actual.scaleX * sine + centerY * actual.scaleY * cosine,
        };
        assert.ok(Math.abs(visualCenter.x - expectedPosition[0]) < 1e-6);
        assert.ok(Math.abs(visualCenter.y - expectedPosition[1]) < 1e-6);
    }
    assert.match(source, /this\.find\(event, 'Btn_EventInfo\/Score\/Lab_Value'\)/);
    assert.doesNotMatch(source, /Lb_Title_[1-4]|Lb_KnockoutScore|Lb_Warning|Lb_Score|lb_ClubCent/);
});

test('ClubMain has finite editable local geometry without compensating extreme coordinates', () => {
    const nodes = data.filter(entry => entry?.__type__ === 'cc.Node');
    const transforms = data.filter(entry => entry?.__type__ === 'cc.UITransform');
    const belongsToEventInfo = node => {
        for (let current = node; current?._parent; current = data[current._parent.__id__]) {
            if (current === eventInfo) return true;
        }
        return node === eventInfo;
    };
    for (const node of nodes) {
        assert.ok([node._lpos.x, node._lpos.y, node._lpos.z, node._lscale.x, node._lscale.y, node._lscale.z]
            .every(Number.isFinite), `${node._name} contains non-finite transform data`);
        assert.ok(Math.abs(node._lpos.x) < 5000 && Math.abs(node._lpos.y) < 5000,
            `${node._name} has an editor-breaking local position`);
        if (belongsToEventInfo(node)) {
            assert.ok(Math.abs(node._lpos.x) < 1000 && Math.abs(node._lpos.y) < 1000,
                `${node._name} must stay locally editable inside Btn_EventInfo`);
        }
    }
    for (const transform of transforms) {
        assert.ok([transform._contentSize.width, transform._contentSize.height].every(Number.isFinite));
        assert.ok(Math.abs(transform._contentSize.width) < 5000 && Math.abs(transform._contentSize.height) < 5000);
    }
    const groups = eventInfo._children.map(({ __id__ }) => data[__id__]);
    for (const group of groups) for (const { __id__ } of group._children) {
        const label = data[__id__];
        assert.ok(Math.abs(label._lpos.x) < 100 && Math.abs(label._lpos.y) < 100,
            `${group._name}/${label._name} must use a small relative offset`);
    }
});

test('club score refresh writes Score/Lab_Value and fails safely without it', () => {
    class Label { constructor() { this.string = ''; } }
    class Node {
        constructor(name) { this.name = name; this.children = []; this.parts = new Map(); }
        addChild(node) { this.children.push(node); return node; }
        getChildByName(name) { return this.children.find(node => node.name === name) ?? null; }
        addComponent(type) { const value = new type(); this.parts.set(type, value); return value; }
        getComponent(type) { return this.parts.get(type) ?? null; }
    }
    class Button {}
    class Toggle {}
    class Color {}
    class UITransform {}
    const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
    const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
    const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);
    const transpiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const module = { exports: {} };
    const fakeRequire = name => {
        if (name === 'cc') return { Button, Color, Label, Node, Toggle, UITransform };
        if (name.endsWith('CatalogFamilyBindings')) return { CATALOG_GAME_METADATA: {} };
        if (name.endsWith('CanonicalRuntimeMetadataBindings')) return {
            CANONICAL_RUNTIME_METADATA_BINDINGS: [],
            CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256: 'fixture',
            CANONICAL_RUNTIME_METADATA_RELEASE_EDITION: 'fixture',
        };
        if (name.endsWith('CanonicalIdentityRuntimeGate')) return {
            requireCanonicalIdentityProjection: () => null,
        };
        return {};
    };
    vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports)`, {
        require: fakeRequire, module, console, globalThis,
    });
    const controller = Object.create(module.exports.LegacyClubMainController.prototype);
    const event = new Node('Event');
    const button = event.addChild(new Node('Btn_EventInfo'));
    const scoreGroup = button.addChild(new Node('Score'));
    const score = scoreGroup.addChild(new Node('Lab_Value'));
    const scoreLabel = score.addComponent(Label);
    controller.activeForm = {};
    controller.findMainNode = () => event;
    controller.setClubCent(88);
    assert.equal(scoreLabel.string, '88');
    button.children.length = 0;
    assert.doesNotThrow(() => controller.setClubCent(Number.NaN));
    assert.equal(scoreLabel.string, '88', 'a missing current node cannot mutate a detached legacy label');
});
