import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const readGameFile = path => readFileSync(new URL(`../../assets/Games/${path}`, import.meta.url), 'utf8');
function compile(source, mocks) {
    const module = { exports: {} };
    const js = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    vm.runInNewContext(js, { module, exports: module.exports, ...mocks });
    return module.exports;
}
const lifecycle = readGameFile('Common/Code/Runtime/GameRuntimeEntries.ts');
const headerStart = lifecycle.indexOf('    private renderRoomHeader(');
const headerEnd = lifecycle.indexOf('    private async render(', headerStart);
test('the CommonRoom prefab shows the current room and updates its existing round label', () => {
    assert.ok(headerStart >= 0 && headerEnd > headerStart);
    class Label {}
    const { Header } = compile(`export class Header { ${lifecycle.slice(headerStart, headerEnd)} }`, { Label });
    const prefab = JSON.parse(readGameFile('Common/Prefab/CommonRoom.prefab'));
    const deref = ({ __id__ }) => prefab[__id__];
    function mockNode(data) {
        const children = (data._children ?? []).map(deref).map(mockNode);
        const label = (data._components ?? []).map(deref).find(c => c.__type__ === 'cc.Label');
        const node = { name: data._name, isValid: true, active: data._active,
            label: label ? { string: label._string } : null, getComponent: c => c === Label ? node.label : null,
            getChildByName: name => children.find(child => child.name === name) };
        return node;
    }
    // Mock only the two component operations used by the production method.
    const prefabRoot = deref(prefab[0].data);
    const prefabHeader = prefabRoot._children.map(deref).find(n => n._name === 'RoomInfo');
    const room = mockNode(prefabHeader);
    const roomId = room.getChildByName('Lb_RoomId');
    const rounds = room.getChildByName('Lb_Round');
    room.active = roomId.active = rounds.active = false;
    const header = new Header();
    header.roomId = 314159;
    header.root = { getChildByName: name => name === 'RoomInfo' ? room : null };
    header.renderRoomHeader();
    assert.equal(roomId.label.string, '房号:314159');
    assert.equal(rounds.label.string, '局数:—');
    assert.equal(room.active && roomId.active && rounds.active, true);
    header.renderRoomHeader({ current: 0, total: 8 });
    assert.equal(rounds.label.string, '局数:0/8');
    header.renderRoomHeader({ current: 2, total: 8 });
    assert.equal(rounds.label.string, '局数:2/8');
    header.renderRoomHeader({ current: 3, durationMinutes: 45 });
    assert.equal(rounds.label.string, '局数:3  时长:45分钟');
    assert.equal(room.getChildByName('Lb_ClubCent').active, false);
    assert.match(lifecycle, /if \(snapshot\.rounds\) this\.renderRoomHeader\(snapshot\.rounds\)/);
});

test('Chengdu draws only the opaque board below the common room shell and cleans it up', async () => {
    class UITransform { setContentSize() {} }
    class Widget {}
    class Node {
        constructor(name) { Object.assign(this, { name, children: [], position: { x: 0, y: 0 },
            layer: 1, isValid: true, activeInHierarchy: true, components: new Map() }); }
        addComponent(type) { const instance = new type(); this.components.set(type, instance); return instance; }
        getComponent(type) { return this.components.get(type); }
        addChild(child) { child.setParent(this); }
        setParent(parent) {
            if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this);
            this.parent = parent;
            parent.children.push(this);
        }
        getChildByPath(path) { return this.children.find(child => child.name === path); }
        setSiblingIndex(index) {
            this.parent.children = this.parent.children.filter(child => child !== this);
            this.parent.children.splice(index, 0, this);
        }
        destroy() { this.isValid = false; }
    }
    const scene = new Node('MainScene');
    const canvas = new Node('Canvas');
    canvas.addComponent(UITransform);
    scene.addChild(canvas);
    const cc = { Node, UITransform, Widget, Layers: { Enum: { UI_2D: 1 } },
        assetManager: { getBundle: () => ({ load: (_path, _type, callback) => callback(null, {}) }) },
        director: { getScene: () => scene }, instantiate: () => new Node('CommonRoom') };
    const mocks = { require: name => (assert.equal(name, 'cc'), cc) };
    const { Chengdu1001RoomView } = compile(readGameFile('Mahjong/Chengdu1001/Code/Chengdu1001RoomView.ts'), mocks);
    const { mountCommonRoomShell } = compile(readGameFile('Common/Code/Room/CommonRoomShellMount.ts'), mocks);
    const view = Object.create(Chengdu1001RoomView.prototype);
    view.root = new Node('Chengdu1001AuthoritativeRoom');
    view.backdrop = new Node('Chengdu1001TableBackdrop');
    view.tableView = new Node('MJ_CommonRoom_2D');
    const background = new Node('BG');
    const effects = new Node('Effect');
    const result = new Node('Settlement');
    view.root.addChild(view.tableView);
    view.root.addChild(result);
    view.tableView.addChild(background);
    view.tableView.addChild(effects);
    view.mount(canvas);
    const shell = await mountCommonRoomShell(canvas);
    assert.deepEqual(canvas.children, [view.backdrop, shell, view.root]);
    assert.equal(background.parent, view.backdrop);
    assert.equal(effects.parent, view.tableView);
    assert.equal(result.parent, view.root);
    view.destroy();
    assert.equal(view.backdrop.isValid, false);
});

test('all built-in game entry families publish rounds to the same shared header', () => {
    for (const path of [
        'Mahjong/Chengdu1001/Code/Chengdu1001RuntimeEntry.ts',
        'Mahjong/Common/Code/MahjongCatalogRuntimeEntry.ts',
        'Poker/PDK/Common/Code/Runtime/PdkRuntime.ts',
        'Poker/CX/Code/CxEntry.ts',
        'Poker/NN/Common/Code/NnRuntimeEntry.ts',
        'Poker/ZJH/Common/Code/ZjhGameRuntimeEntry.ts',
    ]) {
        assert.match(readGameFile(path), /rounds: (?:\{ current:|commonRoomRoundProgress\()/, path);
        assert.doesNotMatch(readGameFile(path), /setLabel\([^\n]*RoomInfo\/Lb_(?:RoomId|Round)/, path);
    }
});
