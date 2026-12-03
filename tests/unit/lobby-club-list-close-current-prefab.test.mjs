import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from '../../../Admin/node_modules/typescript/lib/typescript.js';

const root = new URL('../../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root), 'utf8');

class Button { static EventType = { CLICK: 'click' }; }
class Node {
    constructor(name) {
        this.name = name;
        this.active = true;
        this.isValid = true;
        this.children = [];
        this.parent = null;
        this.events = new Map();
        this._eventProcessor = {};
    }
    addChild(child) { child.parent = this; this.children.push(child); }
    getChildByName(name) { return this.children.find(child => child.name === name) ?? null; }
    getChildByPath(path) {
        let node = this;
        for (const segment of path.split('/')) node = node?.getChildByName(segment) ?? null;
        return node;
    }
    getComponent() { return null; }
    on(type, listener) { this.events.set(type, [...(this.events.get(type) ?? []), listener]); }
    off(type, listener) { this.events.set(type, (this.events.get(type) ?? []).filter(value => value !== listener)); }
    emit(type) { for (const listener of [...(this.events.get(type) ?? [])]) listener(); }
    listenerCount(type) { return (this.events.get(type) ?? []).length; }
    destroy() { this.isValid = false; }
}

function prefabNodes(prefab) {
    const nodes = new Map();
    for (let index = 0; index < prefab.length; index += 1) {
        const value = prefab[index];
        if (value?.__type__ === 'cc.Node') nodes.set(index, new Node(value._name));
    }
    for (const [index, node] of nodes) {
        const parentId = prefab[index]._parent?.__id__;
        if (Number.isInteger(parentId)) nodes.get(parentId)?.addChild(node);
    }
    return nodes.get(1);
}

function componentTypes(prefab, path) {
    let nodeIndex = 1;
    for (const segment of path.split('/').slice(1)) {
        const child = prefab[nodeIndex]._children
            .map(reference => reference.__id__)
            .find(index => prefab[index]?._name === segment);
        if (!Number.isInteger(child)) return [];
        nodeIndex = child;
    }
    return (prefab[nodeIndex]._components ?? []).map(reference => prefab[reference.__id__]?.__type__);
}

function controllerClass() {
    const output = ts.transpileModule(read('assets/Lobby/Code/ClubList/LobbyClubListController.ts'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    const dependencies = {
        cc: { Button, Label: class {}, Layout: class {}, Node, Sprite: class {}, instantiate: value => value },
        '../../../Common/Code/UI/UnifiedScroll': {
            UnifiedScroll: { ensure() {} }, UnifiedScrollDirection: { Horizontal: 'horizontal' },
        },
        '../../../Common/Code/UI/PlayerAvatarService': { PlayerAvatarService: { async frame() { return null; } } },
    };
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`)(
        specifier => dependencies[specifier] ?? {}, module, module.exports);
    return module.exports.LobbyClubListController;
}

function entryControllerClass() {
    const output = ts.transpileModule(read('assets/Lobby/Code/ClubList/LobbyClubEntryController.ts'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const module = { exports: {} };
    const dependencies = new Proxy({
        cc: { BlockInputEvents: class {}, Button, EditBox: class {}, Node, sys: { localStorage: {} } },
        '../../../Common/Code/Runtime/navigation/HostRouteStore': { hostRouteStore: {} },
    }, { get(target, key) { return key in target ? target[key] : {}; } });
    vm.runInThisContext(`(function(require,module,exports){${output}\n})`)(
        specifier => dependencies[specifier], module, module.exports);
    return module.exports.LobbyClubEntryController;
}

test('current ClubList prefab owns only the new close paths with Button components', () => {
    const prefab = JSON.parse(read('assets/Lobby/Prefab/ClubList.prefab'));
    assert.ok(componentTypes(prefab, 'ClubList/Popup/Back').includes('cc.Button'));
    assert.ok(componentTypes(prefab, 'ClubList/CreatecCub/Popup/Close').includes('cc.Button'));
    assert.deepEqual(componentTypes(prefab, 'ClubList/CreatecCub/Popup/Tag/Close'), []);
    const entry = read('assets/Lobby/Code/ClubList/LobbyClubEntryController.ts');
    assert.match(entry, /createPanel\.getChildByPath\('Popup\/Close'\)/);
    assert.doesNotMatch(entry, /Popup\/Tag\/Close/);
});

test('actual list close click uses one pointer-safe action and is removed on dispose', () => {
    const prefab = JSON.parse(read('assets/Lobby/Prefab/ClubList.prefab'));
    const prefabRoot = prefabNodes(prefab);
    const close = prefabRoot.getChildByPath('Popup/Back');
    const calls = [];
    const forms = { closeAfterPointer(path) { calls.push(path); } };
    const Controller = controllerClass();
    const controller = new Controller(prefabRoot, { async list() { return []; } }, {
        close: () => forms.closeAfterPointer('UILobbyClubList'),
        create() {}, join() {}, enter() {}, report(error) { throw error; },
    });
    controller.install();
    controller.install();
    assert.equal(close.listenerCount(Button.EventType.CLICK), 1, 'repeat install must not duplicate close');
    close.emit(Button.EventType.CLICK);
    assert.deepEqual(calls, ['UILobbyClubList']);
    controller.dispose();
    assert.equal(close.listenerCount(Button.EventType.CLICK), 0, 'dispose must remove close listener');
    close.emit(Button.EventType.CLICK);
    assert.deepEqual(calls, ['UILobbyClubList']);
});

test('actual create-popup close binds the new node once and hides only its panel', () => {
    const prefab = JSON.parse(read('assets/Lobby/Prefab/ClubList.prefab'));
    const prefabRoot = prefabNodes(prefab);
    const createPanel = prefabRoot.getChildByPath('CreatecCub');
    const close = createPanel.getChildByPath('Popup/Close');
    const EntryController = entryControllerClass();
    const entry = new EntryController({}, {}, {}, new Node('Lobby'), {}, 1, 'player', 'account');
    entry.bindCreateForm(prefabRoot);
    entry.bindCreateForm(prefabRoot);
    createPanel.active = true;
    assert.equal(close.listenerCount(Button.EventType.CLICK), 1, 'repeat bind must not duplicate create close');
    close.emit(Button.EventType.CLICK);
    assert.equal(createPanel.active, false);
    entry.dispose();
    assert.equal(close.listenerCount(Button.EventType.CLICK), 0, 'dispose must remove create close listener');
});
