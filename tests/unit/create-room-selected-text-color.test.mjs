import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/resources/3d/engine/node_modules/typescript/lib/typescript.js';

class Color { constructor(r = 255, g = 255, b = 255, a = 255) { Object.assign(this, { r, g, b, a }); } }
class Vec3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } }
class Node {
    constructor(name) { this.name = name; this.active = true; this.isValid = true; this.parent = null; this.children = []; this.parts = new Map(); this.events = new Map(); this.position = new Vec3(); }
    addChild(node) { node.parent = this; this.children.push(node); }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    getComponent(type) { return this.parts.get(type) ?? null; }
    setPosition(x, y, z = 0) { this.position = new Vec3(x, y, z); }
    on(type, handler) { this.events.set(type, [...(this.events.get(type) ?? []), handler]); }
    emit(type) { for (const handler of this.events.get(type) ?? []) handler(); }
    destroy() { this.isValid = false; if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
}
class Label { constructor() { this.node = null; this.string = ''; this.fontSize = 30; this.color = new Color(); } }
class Layout { constructor() { this.node = null; this.spacingX = 0; this.paddingBottom = 0; } updateLayout() {} }
class ScrollView { constructor() { this.node = null; } }
class Toggle { static EventType = { TOGGLE: 'toggle' }; constructor() { this.node = null; this.isChecked = false; this.interactable = true; } }
class UITransform {
    constructor(width = 100, height = 40) { this.node = null; this.width = width; this.height = height; this.anchorX = 0.5; this.anchorY = 0.5; }
    setContentSize(width, height) { this.width = width; this.height = height; }
}
function component(node, value) { value.node = node; node.parts.set(value.constructor, value); return node; }
function cloneComponent(value) {
    const copy = new value.constructor(); Object.assign(copy, value);
    if (value.color) copy.color = new Color(value.color.r, value.color.g, value.color.b, value.color.a);
    return copy;
}
function instantiate(source) {
    const copy = new Node(source.name); copy.active = source.active; copy.position = new Vec3(source.position.x, source.position.y, source.position.z);
    for (const value of source.parts.values()) component(copy, cloneComponent(value));
    for (const child of source.children) copy.addChild(instantiate(child));
    return copy;
}

const cc = { Color, Label, Layout, Node, ScrollView, Toggle, UITransform, instantiate };
const source = fs.readFileSync(new URL('../../assets/Modules/CreateRoom/Code/CreateRoomRulePresenter.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const module = { exports: {} };
vm.runInNewContext(`(function(require,module,exports){${compiled.outputText}\n})(require,module,module.exports)`, {
    module, require: name => name === 'cc' ? cc : { UnifiedScroll: { ensure() {} } }, console,
});
const { CreateRoomRulePresenter } = module.exports;
const AUTHORED = Object.freeze({ r: 36, g: 52, b: 91, a: 93 });
const SELECTED = Object.freeze({ r: 208, g: 110, b: 22, a: AUTHORED.a });

function optionTemplate(name) {
    const option = component(new Node(name), new UITransform(180, 48)); component(option, new Toggle());
    const label = component(new Node('Label'), new UITransform(170, 40)); const value = new Label();
    value.color = new Color(AUTHORED.r, AUTHORED.g, AUTHORED.b, AUTHORED.a); component(label, value); option.addChild(label);
    option.addChild(new Node('Icon_Selected')); option.addChild(new Node('Icon_Unselected')); return option;
}
function setup(fields) {
    const rules = new Node('Rules'); const scroll = component(new Node('ScrollView'), new ScrollView()); rules.addChild(scroll);
    const viewport = component(new Node('Viewport'), new UITransform(1000, 600)); scroll.addChild(viewport);
    const content = component(new Node('Content'), new UITransform(1000, 600)); component(content, new Layout()); viewport.addChild(content);
    const template = component(new Node('TemplateRoot'), new UITransform(1000, 100)); component(template, new Layout()); rules.addChild(template);
    const category = component(new Node('Label'), new Label()); category.setPosition(-430, 0); template.addChild(category);
    const radio = optionTemplate('RadioOption'); radio.setPosition(-250, 0); template.addChild(radio);
    const checkbox = optionTemplate('CheckboxOption'); checkbox.setPosition(-250, 0); template.addChild(checkbox);
    const divider = new Node('Divider'); divider.setPosition(0, -48); template.addChild(divider);
    const presenter = new CreateRoomRulePresenter(rules); presenter.setSchema(fields); return { presenter, content };
}
function item(content, name) {
    for (const row of content.children) { const found = row.getChildByName(name); if (found) return found; }
    assert.fail(`missing runtime option ${name}`);
}
function color(node) {
    const value = node.getChildByName('Label').getComponent(Label).color;
    return { r: value.r, g: value.g, b: value.b, a: value.a };
}
function ruleTitle(content, key) {
    const row = content.getChildByName(`Rule_${key}`); assert.ok(row, `missing runtime row ${key}`);
    return row.getChildByName('Label').getComponent(Label).string;
}

test('rule titles normalize trailing whitespace and colons to one full-width colon', () => {
    const fields = [
        { key: 'rounds', label: '局数', control: 'radio', defaultValue: 10, options: [10] },
        { key: 'players', label: '最大人数:  ', control: 'radio', defaultValue: 8, options: [8] },
        { key: 'mode', label: '玩法模式：：', control: 'radio', defaultValue: 'classic', options: ['classic'] },
        { key: 'empty', label: '   ', control: 'radio', defaultValue: true, options: [true] },
    ];
    const { presenter, content } = setup(fields);
    const expected = { rounds: '局数：', players: '最大人数：', mode: '玩法模式：', empty: '' };
    for (const [key, value] of Object.entries(expected)) assert.equal(ruleTitle(content, key), value);
    presenter.reset();
    for (const [key, value] of Object.entries(expected)) assert.equal(ruleTitle(content, key), value);
});

test('radio selection moves D06E16 and restores the authored unselected color', () => {
    const { content } = setup([{ key: 'mode', label: '模式', control: 'radio', defaultValue: 'a', options: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }] }]);
    assert.notEqual(AUTHORED.a, 255, 'fixture alpha must exercise non-opaque labels');
    assert.deepEqual(color(item(content, 'Option_mode_a')), SELECTED); assert.deepEqual(color(item(content, 'Option_mode_b')), AUTHORED);
    item(content, 'Option_mode_b').emit(Toggle.EventType.TOGGLE);
    assert.deepEqual(color(item(content, 'Option_mode_a')), AUTHORED); assert.deepEqual(color(item(content, 'Option_mode_b')), SELECTED);
});

test('multi-select applies and removes selected color across repeated toggles', () => {
    const { content } = setup([{ key: 'rules', label: '规则', control: 'multi_select', defaultValue: [], options: [{ label: '甲', value: 'a' }, { label: '乙', value: 'b' }] }]);
    for (let cycle = 0; cycle < 2; cycle += 1) {
        item(content, 'Option_rules_a').emit(Toggle.EventType.TOGGLE); assert.deepEqual(color(item(content, 'Option_rules_a')), SELECTED); assert.deepEqual(color(item(content, 'Option_rules_b')), AUTHORED);
        item(content, 'Option_rules_a').emit(Toggle.EventType.TOGGLE); assert.deepEqual(color(item(content, 'Option_rules_a')), AUTHORED);
    }
});

test('disabled options stay unselected, uncolored, and have no toggle handler', () => {
    const { content, presenter } = setup([{ key: 'mode', label: '模式', control: 'radio', defaultValue: 'enabled', options: [{ label: '可选', value: 'enabled' }, { label: '禁用', value: 'disabled', disabled: true }] }]);
    const disabled = item(content, 'Option_mode_disabled'); assert.equal(disabled.getComponent(Toggle).interactable, false);
    assert.equal(disabled.events.get(Toggle.EventType.TOGGLE), undefined); assert.deepEqual(color(disabled), AUTHORED);
    disabled.emit(Toggle.EventType.TOGGLE); assert.equal(presenter.snapshot().mode, 'enabled');
});

test('number controls keep their authored text color', () => {
    const { content } = setup([{ key: 'count', label: '数量', control: 'number', defaultValue: 2, min: 1, max: 3, step: 1 }]);
    for (const index of [0, 1, 2]) assert.deepEqual(color(item(content, `Number_count_${index}`)), AUTHORED);
});
