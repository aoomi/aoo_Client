import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const localTypeScript = new URL('../../node_modules/typescript/lib/typescript.js', import.meta.url).pathname;
const creatorTypeScript = '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js';
const ts = require(existsSync(localTypeScript) ? localTypeScript : creatorTypeScript);
const read = relative => readFileSync(new URL(`../../${relative}`, import.meta.url), 'utf8');

class UITransform {
    constructor(width, height) { this.width = width; this.height = height; this.contentSize = { width, height }; }
    setContentSize(width, height) { this.width = width; this.height = height; this.contentSize = { width, height }; }
}
class Widget {
    constructor(enabled = true) { this.enabled = enabled; this.alignments = 0; }
    updateAlignment() { this.alignments += 1; }
}
class Sprite { static SizeMode = { CUSTOM: 1 }; }
class Vec3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } }
class Node {
    constructor(name) { this.name = name; this.children = []; this.parent = null; this.position = new Vec3(); this.components = new Map(); }
    add(child) { child.parent = this; this.children.push(child); return child; }
    getComponent(type) { return this.components.get(type) ?? null; }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    setPosition(x, y, z) { this.position = new Vec3(x, y, z); }
    setScale(x, y, z) { this.scale = new Vec3(x, y, z); }
}

const source = read('assets/Club/Code/Runtime/LegacyClubLandscapeAdapter.ts');
const transpiled = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
assert.equal(transpiled.diagnostics?.length ?? 0, 0);
const module = { exports: {} };
const visibleSize = { width: 1280, height: 720 };
vm.runInNewContext(`(function(require,module,exports){${transpiled.outputText}\n})(require,module,module.exports)`, {
    module, require: name => name === 'cc'
        ? { Node, Sprite, UITransform, Vec3, Widget, view: { getVisibleSize: () => ({ ...visibleSize }) } }
        : {}, console,
});
const { adaptClubModalLandscape } = module.exports;

test('current UnionNone prefab authors an overscan Mask behind all popup controls', () => {
    const prefab = JSON.parse(read('assets/Club/Prefab/UnionNone.prefab'));
    const root = prefab[prefab[0].data.__id__];
    const children = root._children.map(ref => prefab[ref.__id__]._name);
    assert.equal(children[0], 'Mask');
    for (const control of ['Btn_Close', 'Btn_Create', 'Btn_Join']) {
        assert.ok(children.indexOf(control) > children.indexOf('Mask'), `${control} must render above Mask`);
    }
    const mask = prefab[root._children[0].__id__];
    const transform = prefab[mask._components.find(ref => prefab[ref.__id__].__type__ === 'cc.UITransform').__id__];
    const widget = prefab[mask._components.find(ref => prefab[ref.__id__].__type__ === 'cc.Widget').__id__];
    assert.ok(transform._contentSize.width > 1280 && transform._contentSize.height > 720);
    assert.ok(widget._left < 0 && widget._right < 0 && widget._top < 0 && widget._bottom < 0);
});

for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1600, height: 720 },
    { width: 1680, height: 720 },
    { width: 1920, height: 820 },
]) {
    test(`landscape adaptation covers ${viewport.width}x${viewport.height} viewport with overscan`, () => {
        Object.assign(visibleSize, viewport);
        const canvas = new Node('Canvas');
        canvas.components.set(UITransform, new UITransform(viewport.width, viewport.height));
        const root = canvas.add(new Node('UnionNone'));
        const rootTransform = new UITransform(1280, 720);
        const rootWidget = new Widget(true);
        root.components.set(UITransform, rootTransform);
        root.components.set(Widget, rootWidget);
        const mask = root.add(new Node('Mask'));
        const maskTransform = new UITransform(1670, 760);
        const maskWidget = new Widget(true);
        const maskSprite = new Sprite();
        mask.components.set(UITransform, maskTransform);
        mask.components.set(Widget, maskWidget);
        mask.components.set(Sprite, maskSprite);

        adaptClubModalLandscape(root);

        const maskBounds = {
            left: mask.position.x - maskTransform.width / 2,
            right: mask.position.x + maskTransform.width / 2,
            bottom: mask.position.y - maskTransform.height / 2,
            top: mask.position.y + maskTransform.height / 2,
        };
        const viewportBounds = {
            left: -viewport.width / 2, right: viewport.width / 2,
            bottom: -viewport.height / 2, top: viewport.height / 2,
        };
        assert.equal(rootWidget.enabled, false);
        assert.equal(maskWidget.enabled, false, 'fixed authored Widget must not overwrite runtime viewport geometry');
        assert.ok(maskBounds.left < viewportBounds.left);
        assert.ok(maskBounds.right > viewportBounds.right);
        assert.ok(maskBounds.bottom < viewportBounds.bottom);
        assert.ok(maskBounds.top > viewportBounds.top);
        assert.equal(maskTransform.width, viewport.width + 48);
        assert.equal(maskTransform.height, viewport.height + 48);
    });
}
