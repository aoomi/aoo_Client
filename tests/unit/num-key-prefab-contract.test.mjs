import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/Common/Prefab/NumKey.prefab'), 'utf8'));
const service = fs.readFileSync(path.join(root, 'assets/Common/Code/Runtime/ui/NumKeyService.ts'), 'utf8');
const numKeyAtlasPath = path.join(root, 'assets/Common/Atlas/Numkey.plist');
const numKeyAtlasMeta = JSON.parse(fs.readFileSync(`${numKeyAtlasPath}.meta`, 'utf8'));
const numKeyTexturePath = path.join(root, 'assets/Common/Atlas/Numkey.png');
const numKeyTextureMeta = JSON.parse(fs.readFileSync(`${numKeyTexturePath}.meta`, 'utf8'));

function parsePlistXml(xml) {
    assert.equal(typeof xml, 'string');
    const tokens = [];
    let cursor = 0;
    while (cursor < xml.length) {
        const rest = xml.slice(cursor);
        const ignored = rest.match(/^(?:\s+|<\?xml[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<!--[\s\S]*?-->)/);
        if (ignored) { cursor += ignored[0].length; continue; }
        const tag = rest.match(/^<\/?[A-Za-z][^>]*>/);
        if (tag) { tokens.push(tag[0]); cursor += tag[0].length; continue; }
        const text = rest.match(/^[^<]+/);
        if (text) { tokens.push(text[0]); cursor += text[0].length; continue; }
        throw new Error(`invalid plist XML at byte ${cursor}`);
    }
    let index = 0;
    const entity = value => value.replace(/&(lt|gt|amp|quot|apos);/g, (_, name) => ({
        lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
    })[name]);
    const take = expected => {
        const value = tokens[index++];
        if (expected && value !== expected) throw new Error(`expected ${expected}, received ${value ?? 'EOF'}`);
        return value;
    };
    const scalar = name => {
        const open = take();
        if (!new RegExp(`^<${name}(?:\\s[^>]*)?>$`).test(open)) throw new Error(`expected <${name}>`);
        let value = '';
        while (index < tokens.length && tokens[index] !== `</${name}>`) {
            if (tokens[index].startsWith('<')) throw new Error(`nested tag in <${name}>`);
            value += take();
        }
        take(`</${name}>`);
        return entity(value);
    };
    const value = () => {
        const token = tokens[index];
        if (token === '<dict>') {
            take('<dict>');
            const result = {};
            while (tokens[index] !== '</dict>') {
                if (index >= tokens.length) throw new Error('unterminated dict');
                const key = scalar('key');
                if (Object.hasOwn(result, key)) throw new Error(`duplicate plist key ${key}`);
                result[key] = value();
            }
            take('</dict>');
            return result;
        }
        if (token === '<array>') {
            take('<array>');
            const result = [];
            while (tokens[index] !== '</array>') {
                if (index >= tokens.length) throw new Error('unterminated array');
                result.push(value());
            }
            take('</array>');
            return result;
        }
        if (token === '<array/>') { take(); return []; }
        if (token === '<dict/>') { take(); return {}; }
        if (token === '<true/>') { take(); return true; }
        if (token === '<false/>') { take(); return false; }
        if (token?.startsWith('<string')) return scalar('string');
        if (token?.startsWith('<integer')) return Number(scalar('integer'));
        if (token?.startsWith('<real')) return Number(scalar('real'));
        throw new Error(`unsupported plist value ${token ?? 'EOF'}`);
    };
    const plistOpen = take();
    if (!/^<plist(?:\s[^>]*)?>$/.test(plistOpen)) throw new Error('plist root required');
    const result = value();
    take('</plist>');
    if (index !== tokens.length) throw new Error('trailing plist XML');
    return result;
}

function readAtlasPlist(file) {
    return parsePlistXml(fs.readFileSync(file, 'utf8'));
}

function pair(value, label) {
    const match = /^\{(-?\d+),(-?\d+)\}$/.exec(value);
    assert.ok(match, `${label} must be a plist integer pair`);
    return [Number(match[1]), Number(match[2])];
}

function rect(value, label) {
    const match = /^\{\{(-?\d+),(-?\d+)\},\{(-?\d+),(-?\d+)\}\}$/.exec(value);
    assert.ok(match, `${label} must be a plist rectangle`);
    return match.slice(1).map(Number);
}

function pngSize(file) {
    const bytes = fs.readFileSync(file);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'Numkey.png signature');
    assert.equal(bytes.subarray(12, 16).toString('ascii'), 'IHDR', 'Numkey.png IHDR');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

function validateAtlasPlist(plist, meta, textureFile) {
    assert.ok(plist && typeof plist === 'object');
    assert.ok(plist.frames && typeof plist.frames === 'object');
    assert.ok(plist.metadata && typeof plist.metadata === 'object');
    const frameKeys = Object.keys(plist.frames).sort();
    const metaFrames = Object.values(meta.subMetas ?? {});
    assert.equal(frameKeys.length, metaFrames.length, 'Numkey plist/meta frame count');
    assert.deepEqual(frameKeys, metaFrames.map(frame => `${frame.name}.png`).sort());
    for (const frame of metaFrames) {
        const authored = plist.frames[`${frame.name}.png`];
        assert.ok(authored, `${frame.name} must exist in plist XML`);
        const data = frame.userData;
        assert.deepEqual(rect(authored.textureRect, `${frame.name}.textureRect`),
            [data.trimX, data.trimY, data.width, data.height]);
        assert.deepEqual(pair(authored.spriteSize, `${frame.name}.spriteSize`), [data.width, data.height]);
        assert.deepEqual(pair(authored.spriteSourceSize, `${frame.name}.spriteSourceSize`),
            [data.rawWidth, data.rawHeight]);
        assert.deepEqual(pair(authored.spriteOffset, `${frame.name}.spriteOffset`),
            [data.offsetX, data.offsetY]);
        assert.equal(authored.textureRotated, data.rotated, `${frame.name}.textureRotated`);
    }
    assert.equal(plist.metadata.textureFileName, path.basename(textureFile));
    assert.equal(plist.metadata.realTextureFileName, path.basename(textureFile));
    assert.deepEqual(pair(plist.metadata.size, 'metadata.size'), pngSize(textureFile));
}

function nodePaths() {
    const result = new Set();
    const rootIndex = prefab.findIndex(item => item?.__type__ === 'cc.Node' && item._parent == null);
    assert.notEqual(rootIndex, -1, 'NumKey prefab must have one authored root');
    const visit = (index, parent = '') => {
        const node = prefab[index];
        const current = parent ? `${parent}/${node._name}` : node._name;
        result.add(current);
        for (const child of node._children ?? []) visit(child.__id__, current);
    };
    visit(rootIndex);
    return { rootName: prefab[rootIndex]._name, paths: result };
}

test('shared NumKey code follows the current Popup and Keypad hierarchy', () => {
    const { rootName, paths } = nodePaths();
    const required = [
        'Popup/Title',
        'Popup/Btn_Close',
        'Keypad/Btn_Confirm',
        'Keypad/Display/Value',
        'Keypad/Keys/Btn_Delete',
        'Keypad/Keys/Btn_Dot',
        ...Array.from({ length: 10 }, (_, digit) => `Keypad/Keys/Btn_${digit}`),
        'Head/AvatarClip/Mask/Icon_Avatar',
        'Head/Lb_Id',
        'Head/Lb_Name',
        'Give/Btn_GiftDetail',
        'GiftList/Popup/Btn_Close',
        'GiftList/View/Content',
        'GiftList/View/Dome/Bg_0',
        'GiftList/View/Dome/Bg_1',
    ];
    for (const relative of required) assert.ok(paths.has(`${rootName}/${relative}`), relative);
    for (const relative of ['Give/Btn_GiftDetail', 'GiftList/Popup/Btn_Close']) {
        const expected = `${rootName}/${relative}`;
        const index = prefab.findIndex((item, candidate) => item?.__type__ === 'cc.Node'
            && prefabNodePath(candidate) === expected);
        assert.notEqual(index, -1, expected);
        assert.ok(prefab[index]._components.some(({ __id__ }) => prefab[__id__]?.__type__ === 'cc.Button'),
            `${expected} must own cc.Button`);
    }

    assert.match(service, /title: 'Popup\/Title'/);
    assert.match(service, /close: 'Popup\/Btn_Close'/);
    assert.match(service, /display: 'Keypad\/Display\/Value'/);
    assert.match(service, /`\$\{NUM_KEY_NODE\.keys\}\/Btn_\$\{value\}`/);
    assert.doesNotMatch(service, /Panel\/Header/);
    assert.match(service, /mode === 'gift-room-card' \|\| mode === 'gift-points'/);
    assert.match(service, /this\.find\(list, 'View\/Dome'\)/);
    assert.doesNotMatch(service, /GiftList\/View\/(?:demo|Dome)\/Bg_[01].*children/);
});

function prefabNodePath(index) {
    const names = [];
    while (Number.isInteger(index)) {
        const node = prefab[index];
        names.push(node._name);
        index = node._parent?.__id__;
    }
    return names.reverse().join('/');
}

function metaUuidIndex(directory) {
    const uuids = new Set();
    const visit = current => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) visit(full);
            else if (entry.name.endsWith('.meta')) {
                let meta;
                try { meta = JSON.parse(fs.readFileSync(full, 'utf8')); } catch { continue; }
                if (typeof meta.uuid === 'string') uuids.add(meta.uuid);
                for (const sub of Object.values(meta.subMetas ?? {})) {
                    if (typeof sub?.uuid === 'string') uuids.add(sub.uuid);
                }
            }
        }
    };
    visit(directory);
    return uuids;
}

test('Numkey plist XML and imported meta describe the same 30 frames and real PNG', () => {
    assert.equal(Object.keys(numKeyAtlasMeta.subMetas ?? {}).length, 30, 'current Numkey atlas frame count');
    validateAtlasPlist(readAtlasPlist(numKeyAtlasPath), numKeyAtlasMeta, numKeyTexturePath);
});

test('Numkey atlas contract fails closed for a missing plist, malformed XML or malformed frame', () => {
    assert.throws(() => readAtlasPlist(path.join(root, 'assets/Common/Atlas/Numkey.missing.plist')), /ENOENT/);
    assert.throws(() => parsePlistXml('<plist><dict><key>frames</key><dict></plist>'),
        /expected|unterminated/);
    const badFrame = structuredClone(readAtlasPlist(numKeyAtlasPath));
    delete badFrame.frames['btn_0.png'].textureRect;
    assert.throws(() => validateAtlasPlist(badFrame, numKeyAtlasMeta, numKeyTexturePath),
        /textureRect/);
});

test('NumKey sprite references resolve through the current Numkey atlas without replacing unrelated art', () => {
    assert.ok(fs.statSync(numKeyTexturePath).size > 0, 'Numkey atlas texture must exist');
    assert.equal(numKeyAtlasMeta.userData.atlasTextureName, 'Numkey.png');
    const textureUuid = numKeyTextureMeta.subMetas['6c48a'].uuid;
    const atlasFrames = new Map(Object.values(numKeyAtlasMeta.subMetas)
        .map(frame => [frame.uuid, frame]));
    for (const frame of atlasFrames.values()) {
        assert.equal(frame.userData.atlasUuid, numKeyAtlasMeta.uuid, `${frame.name} atlas UUID`);
        assert.equal(frame.userData.imageUuidOrDatabaseUri, textureUuid, `${frame.name} texture UUID`);
    }

    const expected = new Map([
        ['NumKey/Popup/Bg_0', 'bg_tc'],
        ['NumKey/Popup/Bg_1', 'bg_nk1'],
        ['NumKey/Popup/Bg_2', 'bg_nk2'],
        ['NumKey/Popup/Btn_Close/Icon', 'btn_gb'],
        ['NumKey/Popup/Title/Title_Gift', 'lab_zsfk'],
        ['NumKey/Popup/Title/Title_JoinRoom', 'bt_jrfj'],
        ['NumKey/Popup/Title/Title_UserId', 'lab_jsrid'],
        ['NumKey/Popup/Title/Title_Amount', 'lab_zssl'],
        ['NumKey/Keypad/Btn_Confirm', 'btn_qd'],
        ['NumKey/Keypad/Display', 'bg_sz'],
        ...Array.from({ length: 10 }, (_, digit) => [`NumKey/Keypad/Keys/Btn_${digit}/Icon`, `btn_${digit}`]),
        ['NumKey/Keypad/Keys/Btn_Dot/Icon', 'btn_dot'],
        ['NumKey/Keypad/Keys/Btn_Delete/Icon', 'btn_sc'],
        ['NumKey/Give/Btn_GiftDetail/Icon', 'btn_zsmx'],
        ['NumKey/Give/Display', 'bg_sz'],
        ['NumKey/GiftList/Popup/Bg', 'bg_tc'],
        ['NumKey/GiftList/Popup/Btn_Close/Icon', 'btn_gb'],
        ['NumKey/GiftList/Popup/Title/Bg', 'zz_bt'],
        ['NumKey/GiftList/Popup/Title/Bg/lab_zsr', 'lab_zsr'],
        ['NumKey/GiftList/Popup/Title/Bg/lab_jsr', 'lab_jsr'],
        ['NumKey/GiftList/Popup/Title/Bg/lab_sl', 'lab_sl'],
        ['NumKey/GiftList/Popup/Title/Bg/lab_sj', 'lab_sj'],
        ['NumKey/GiftList/View/Dome/Bg_0', 'zz_xx_0'],
        ['NumKey/GiftList/View/Dome/Bg_1', 'zz_xx_1'],
    ]);
    const resolved = new Map();
    const allAssetUuids = metaUuidIndex(path.join(root, 'assets'));
    for (const component of prefab.filter(item => item?.__type__ === 'cc.Sprite')) {
        const uuid = component._spriteFrame?.__uuid__;
        if (!uuid) continue;
        const nodePath = prefabNodePath(component.node.__id__);
        if (nodePath === 'NumKey/Mask') {
            assert.ok(allAssetUuids.has(uuid), `${nodePath} has dangling SpriteFrame ${uuid}`);
        }
        const frame = atlasFrames.get(uuid);
        if (frame) {
            resolved.set(nodePath, frame.name);
            assert.equal(component._atlas?.__uuid__ ?? numKeyAtlasMeta.uuid, numKeyAtlasMeta.uuid,
                `${nodePath} must not retain the retired atlas UUID`);
        }
    }
    const rootMask = prefab.find(item => item?.__type__ === 'cc.Sprite'
        && prefabNodePath(item.node.__id__) === 'NumKey/Mask');
    assert.equal(rootMask?._spriteFrame ?? null, null,
        'transparent input shield must not retain the deleted White sprite UUID');
    assert.deepEqual(resolved, expected);
    assert.doesNotMatch(JSON.stringify(prefab), /9a99e839-d7c8-47df-847d-ce2a9d1d1bf9/);
});
