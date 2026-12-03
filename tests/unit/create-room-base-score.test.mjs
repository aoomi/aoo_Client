import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = fs.readFileSync(path.join(root, 'assets/Modules/CreateRoom/Code/PlaySelectorController.ts'), 'utf8');
const numKey = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/NumKeyService.ts'), 'utf8');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Modules/CreateRoom/Prefab/CreateRoom.prefab'), 'utf8'));
const numKeyPrefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Common/Prefab/NumKey.prefab'), 'utf8'));
const nodes = prefab.filter(item => item?.__type__ === 'cc.Node');
const nodeAtPath = value => value.split('/').reduce((parent, name, index) => {
    if (index === 0) return nodes.find(node => node._name === name) ?? null;
    return parent?._children.map(reference => prefab[reference.__id__])
        .find(node => node?._name === name) ?? null;
}, null);

test('base score uses the shared NumKey and enters the authoritative create rules', () => {
    assert.match(source, /new NumKeyService\(\)/);
    assert.match(source, /this\.forms\.loadCommonNumKey\(\)/);
    assert.match(source, /decimalPlaces: 2/);
    assert.match(source, /setValue: value => \{ this\.baseScoreDraft = value; \}/);
    assert.match(source, /\^\\d\+\(\?:\\\.\\d\{1,2\}\)\?\$/);
    assert.match(source, /Math\.round\(value \* 100\) === value \* 100/);
    assert.match(source, /baseScore: this\.baseScore/);
    assert.match(source, /this\.preferences\.save\(preferenceIdentity, submittedRules\)/);
});

test('base score delegates decimal editing to the single shared input state machine', () => {
    assert.match(source, /decimalPlaces: 2/);
    assert.match(source, /最多保留两位小数/);
    assert.doesNotMatch(source, /digit:\s*\(|backspace:|clear:|decimal:\s*\(/);
    assert.match(numKey, /private appendDigit\(/);
    assert.match(numKey, /private appendDecimal\(/);
    assert.match(numKey, /return current \? `\$\{current\}\.` : '0\.'/);
    assert.match(numKey, /dot\.getComponent\(NumKeyDotBridge\) \?\? dot\.addComponent\(NumKeyDotBridge\)/);
    assert.match(numKey, /contentRoot\.on\(NUM_KEY_DECIMAL_EVENT, invokeDecimal\)/);
});

test('renamed base score nodes keep the user-authored hierarchy', () => {
    const button = nodes.find(node => node._name === 'Btn_BaseScore');
    const label = nodes.find(node => node._name === 'Label' && prefab[node._parent?.__id__] === button);
    assert.ok(button && label);
    assert.equal(prefab[button._parent.__id__]?._name, 'Ante');
    assert.equal(label._parent.__id__, prefab.indexOf(button));
});

test('add-game close path follows the user-authored hierarchy without the removed Btn wrapper', () => {
    const close = nodes.find(node => node._name === 'Btn_Close' && prefab[node._parent?.__id__]?._name === 'AddGame');
    assert.ok(close);
    assert.match(source, /ADD_GAME_CLOSE_PATH = 'AddGame\/Btn_Close'/);
    assert.doesNotMatch(source, /AddGame\/Btn\/Btn_Close/);
});

test('add-game region paths match the current RegionList template and content hierarchy', () => {
    assert.ok(nodeAtPath('CreateRoom/AddGame/Region/RegionList/ScrollView/Viewport/Btn_Game'));
    assert.ok(nodeAtPath('CreateRoom/AddGame/Region/RegionList/ScrollView/Viewport/Content'));
    assert.match(source, /ADD_GAME_REGION_TEMPLATE_PATH = 'AddGame\/Region\/RegionList\/ScrollView\/Viewport\/Btn_Game'/);
    assert.match(source, /ADD_GAME_REGION_CONTENT_PATH = 'AddGame\/Region\/RegionList\/ScrollView\/Viewport\/Content'/);
});

test('CreateRoom prefab follows the node naming contract without legacy aliases', () => {
    assert.equal(prefab[0]._name, 'CreateRoom');
    assert.equal(nodes[0]._name, 'CreateRoom');
    for (const node of nodes) {
        const hasButton = node._components.some(reference => prefab[reference.__id__]?.__type__ === 'cc.Button');
        if (hasButton && node._name !== 'Bg') assert.match(node._name, /^Btn_[A-Z][A-Za-z0-9]*$/);
    }
    const names = new Set(nodes.map(node => node._name));
    for (const legacy of ['Create_Room', 'CloseButton', 'ResetButton', 'BaseScoreButton',
        'CreateButton', 'LoadGameplayButton', 'btn_next', 'left', 'ValueLabel']) {
        assert.equal(names.has(legacy), false, legacy);
    }
});

test('dot key uses the same button target contract as numeric keys', () => {
    const dot = numKeyPrefab.find(item => item?.__type__ === 'cc.Node' && item?._name === 'Btn_Dot');
    assert.ok(dot);
    const button = dot._components
        .map(reference => numKeyPrefab[reference.__id__])
        .find(component => component?.__type__ === 'cc.Button');
    assert.ok(button);
    assert.equal(button._target, null);
});
