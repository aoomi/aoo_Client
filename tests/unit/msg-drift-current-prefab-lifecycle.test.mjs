import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Common/Prefab/MsgDrift.prefab'), 'utf8'));
const source = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/MsgDriftLifecycle.ts'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/CommonPrefabRegistry.ts'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/Lobby/Code/LobbyScreenController.ts'), 'utf8');
const login = fs.readFileSync(path.join(root, 'assets/Login/Code/Bootstrap/LoginScreenBootstrap.ts'), 'utf8');
const pdk = fs.readFileSync(path.join(root, 'assets/Games/Poker/PDK/Common/Code/Runtime/PdkSwitchCoordinator.ts'), 'utf8');

function treeSnapshot() {
    const component = value => {
        const common = { type: value.__type__, enabled: value._enabled, objFlags: value._objFlags };
        if (value.__type__ === 'cc.UITransform') return { ...common,
            size: [value._contentSize.width, value._contentSize.height], anchor: [value._anchorPoint.x, value._anchorPoint.y] };
        if (value.__type__ === 'cc.Sprite') return { ...common, material: value._customMaterial,
            blend: [value._srcBlendFactor, value._dstBlendFactor], color: [value._color.r, value._color.g, value._color.b, value._color.a],
            frame: value._spriteFrame ? [value._spriteFrame.__uuid__, value._spriteFrame.__expectedType__] : null,
            spriteType: value._type, fillType: value._fillType, sizeMode: value._sizeMode,
            fillCenter: [value._fillCenter.x, value._fillCenter.y], fill: [value._fillStart, value._fillRange],
            trimmed: value._isTrimmedMode, grayscale: value._useGrayscale, atlas: value._atlas };
        if (value.__type__ === 'cc.Label') return { ...common, material: value._customMaterial,
            blend: [value._srcBlendFactor, value._dstBlendFactor], color: [value._color.r, value._color.g, value._color.b, value._color.a],
            string: value._string, align: [value._horizontalAlign, value._verticalAlign], actualFontSize: value._actualFontSize,
            fontSize: value._fontSize, fontFamily: value._fontFamily, lineHeight: value._lineHeight, overflow: value._overflow,
            wrap: value._enableWrapText, font: value._font, systemFont: value._isSystemFontUsed, spacingX: value._spacingX,
            style: [value._isItalic, value._isBold, value._isUnderline, value._underlineHeight], cacheMode: value._cacheMode,
            outline: [value._enableOutline, [value._outlineColor.r, value._outlineColor.g, value._outlineColor.b, value._outlineColor.a], value._outlineWidth],
            shadow: [value._enableShadow, [value._shadowColor.r, value._shadowColor.g, value._shadowColor.b, value._shadowColor.a],
                [value._shadowOffset.x, value._shadowOffset.y], value._shadowBlur] };
        return common;
    };
    const visit = index => {
        const value = prefab[index];
        return { name: value._name, objFlags: value._objFlags, active: value._active,
            position: [value._lpos.x, value._lpos.y, value._lpos.z], rotation: [value._lrot.x, value._lrot.y, value._lrot.z, value._lrot.w],
            euler: [value._euler.x, value._euler.y, value._euler.z], scale: [value._lscale.x, value._lscale.y, value._lscale.z],
            mobility: value._mobility, layer: value._layer,
            components: (value._components ?? []).map(ref => component(prefab[ref.__id__])),
            children: (value._children ?? []).map(ref => visit(ref.__id__)) };
    };
    return visit(prefab.findIndex(value => value?.__type__ === 'cc.Node' && value._parent == null));
}

test('MsgDrift contract is the complete current authored tree and all registrations preserve it', () => {
    assert.deepEqual(treeSnapshot(), {
        name: 'MsgDrift', objFlags: 0, active: true, position: [0, 0, 0], rotation: [0, 0, 0, 1], euler: [0, 0, 0],
        scale: [1, 1, 1], mobility: 0, layer: 33554432,
        components: [
            { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [784, 49], anchor: [0.5, 0.5] },
            { type: 'cc.Sprite', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                frame: null, spriteType: 0, fillType: 0, sizeMode: 1, fillCenter: [0, 0], fill: [0, 0], trimmed: true, grayscale: false, atlas: null },
        ], children: [
            { name: 'Bg', objFlags: 0, active: true, position: [0, 0, 0], rotation: [0, 0, 0, 1], euler: [0, 0, 0],
                scale: [1, 1, 1], mobility: 0, layer: 33554432,
                components: [
                    { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [650, 50], anchor: [0.5, 0.5] },
                    { type: 'cc.Sprite', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                        frame: ['df55d4d9-facb-4405-82a0-b8bad14c9234@c0750', 'cc.SpriteFrame'], spriteType: 0, fillType: 0,
                        sizeMode: 0, fillCenter: [0, 0], fill: [0, 0], trimmed: true, grayscale: false,
                        atlas: { __uuid__: 'df55d4d9-facb-4405-82a0-b8bad14c9234', __expectedType__: 'cc.SpriteAtlas' } },
                ], children: [] },
            { name: 'Label', objFlags: 0, active: true, position: [0, -2, 0], rotation: [0, 0, 0, 1], euler: [0, 0, 0],
                scale: [1, 1, 1], mobility: 0, layer: 33554432,
                components: [
                    { type: 'cc.UITransform', enabled: true, objFlags: 0, size: [67.37169314856958, 41.8], anchor: [0.5, 0.5] },
                    { type: 'cc.Label', enabled: true, objFlags: 0, material: null, blend: [2, 4], color: [255, 255, 255, 255],
                        string: 'label', align: [1, 1], actualFontSize: 36.046875, fontSize: 30, fontFamily: 'Arial', lineHeight: 30,
                        overflow: 0, wrap: true, font: null, systemFont: true, spacingX: 0, style: [false, false, false, 2],
                        cacheMode: 0, outline: [true, [0, 0, 0, 255], 2], shadow: [false, [0, 0, 0, 255], [2, 2], 2] },
                ], children: [] },
        ],
    });
    assert.match(registry, /UIMessage_Drift:\s*\{ bundle: COMMON_ASSET_BUNDLE, asset: 'Prefab\/MsgDrift' \}/);
    assert.match(source, /getChildByName\('Label'\)/);
    assert.doesNotMatch(source, /LabelMessage|Sprite\/|fallback/i);
    for (const registration of [lobby, login, pdk]) {
        assert.match(registration, /register\('UIMessage_Drift',[\s\S]{0,180}layoutPolicy: 'AUTHORED'/);
    }
});

test('MsgDrift displays concurrent messages, recycles visuals, and ignores expired callbacks after close/destroy', () => {
    class Vec3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } clone() { return new Vec3(this.x, this.y, this.z); } }
    class Component { constructor() { this.node = null; } }
    class Label extends Component { constructor() { super(); this.string = ''; } }
    class RichText extends Label {}
    class UIOpacity extends Component { constructor() { super(); this.opacity = 255; } }
    class Node {
        constructor(name) { this.name = name; this.children = []; this.parent = null; this.parts = new Map(); this.position = new Vec3(); this.active = true; this.isValid = true; }
        addChild(child) { child.parent = this; this.children.push(child); }
        getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
        addComponent(Type) { const part = new Type(); part.node = this; this.parts.set(Type, part); return part; }
        getComponent(Type) { return this.parts.get(Type) ?? null; }
        setPosition(value) { this.position = value.clone(); }
        destroy() { this.isValid = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    }
    const clone = sourceNode => { const result = new Node(sourceNode.name); result.position = sourceNode.position.clone();
        for (const [Type, part] of sourceNode.parts) { const copy = result.addComponent(Type); Object.assign(copy, part); copy.node = result; }
        for (const child of sourceNode.children) result.addChild(clone(child)); return result; };
    const animations = [];
    const stopped = [];
    const Tween = { stopAllByTarget(target) { stopped.push(target); } };
    const tween = target => { const state = { target, byDuration: null, by: null, delay: 0, toDuration: null, to: null, done: null }; animations.push(state); return {
        by(seconds, value) { state.byDuration = seconds; state.by = value.position; return this; }, delay(value) { state.delay = value; return this; },
        to(seconds, value) { state.toDuration = seconds; state.to = value; return this; },
        call(done) { state.done = () => { if (state.to) Object.assign(target, state.to); done(); }; return this; }, start() { return this; },
    }; };
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
        module, require(name) { if (name === 'cc') return { Label, Node, RichText, Tween, UIOpacity, Vec3, instantiate: clone, tween }; return {}; }, console,
    });
    const parent = new Node('UI');
    const template = new Node('MsgDrift'); template.position = new Vec3(12, 34, 0); parent.addChild(template);
    const authoredLabel = new Node('Label'); authoredLabel.addComponent(Label).string = 'label'; template.addChild(authoredLabel);
    const form = { node: template };
    let closes = 0;
    const lifecycle = module.exports.createMsgDriftLifecycle(() => { closes += 1; });
    lifecycle.onShow(form, null, null, '第一条');
    lifecycle.onShow(form, null, null, '第二条');
    assert.equal(template.active, false);
    const visuals = parent.children.filter(node => node !== template);
    assert.deepEqual(visuals.map(node => node.getChildByName('Label').getComponent(Label).string), ['第一条', '第二条']);
    assert.deepEqual(visuals.map(node => [node.position.x, node.position.y]), [[12, 34], [12, 34]]);
    assert.equal(animations.length, 4, 'each visual owns one motion and one opacity tween');
    assert.equal(animations[0].target, visuals[0]);
    assert.equal(animations[0].byDuration, 2);
    assert.deepEqual([animations[0].by.x, animations[0].by.y], [0, 90]);
    assert.equal(animations[1].target, visuals[0].getComponent(UIOpacity));
    assert.equal(animations[1].delay, 2.5);
    assert.equal(animations[1].toDuration, 0.15);
    assert.equal(animations[1].to.opacity, 0);

    animations[1].done();
    assert.equal(closes, 0, 'one remaining concurrent visual keeps the form alive');
    assert.equal(visuals[0].isValid, false);
    const stale = animations[3].done;
    lifecycle.onClose(form);
    assert.equal(visuals[1].isValid, false);
    assert.equal(template.active, false);
    stale();
    assert.equal(closes, 0, 'expired tween completion cannot close a later form generation');
    assert.ok(stopped.includes(visuals[1]));

    lifecycle.onShow(form, null, null, '唯一一条');
    const only = parent.children.find(node => node !== template && node.isValid);
    const onlyFade = animations.at(-1);
    assert.equal(onlyFade.target.opacity, 255);
    onlyFade.done();
    assert.equal(onlyFade.target.opacity, 0, 'fade tween applies the opacity target before completion');
    assert.equal(only.isValid, false, 'the last normally completed visual is recycled');
    assert.equal(closes, 1, 'the form closes exactly once when activeVisuals reaches zero');
    assert.equal(template.active, false, 'the authored template remains reset and hidden');
    assert.deepEqual([template.position.x, template.position.y], [12, 34]);
    onlyFade.done();
    assert.equal(closes, 1, 'a repeated completion callback cannot close twice');

    lifecycle.onShow(form, null, null, '销毁前');
    const last = parent.children.find(node => node !== template && node.isValid);
    const lastDone = animations.at(-1).done;
    lifecycle.onDestroy(form);
    assert.equal(last.isValid, false);
    lastDone();
    assert.equal(closes, 1, 'destroyed lifecycle ignores its expired completion');
});
