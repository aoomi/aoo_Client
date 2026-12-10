import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const registryPath = new URL('../../../Server/release-input/identity/canonical-identity-runtime-registry-r32-test-20261127-v4.json', import.meta.url);
const manifestPath = new URL('../../../Server/release-input/runtime-metadata-chengdu-xml-joint-20261210.json', import.meta.url);
const generatorPath = new URL('../../scripts/generate-canonical-runtime-metadata-bindings.mjs', import.meta.url);
const generatedPath = new URL('../../assets/Games/Common/Code/Catalog/CanonicalRuntimeMetadataBindings.ts', import.meta.url);
const registryBytes = readFileSync(registryPath);
const registry = JSON.parse(registryBytes);
const manifestBytes = readFileSync(manifestPath);
const manifest = JSON.parse(manifestBytes);
const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
const generated = readFileSync(generatedPath, 'utf8');
const require = createRequire(import.meta.url);
let typescript;
for (const path of [process.env.AOO_TEST_TYPESCRIPT, 'typescript',
    '../../../Admin/node_modules/typescript/lib/typescript.js',
    '/Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/Resources/app.asar.unpacked/node_modules/typescript/lib/typescript.js']) {
    if (!path) continue;
    try {
        typescript = require(path);
        break;
    } catch (error) {
        if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
}
assert.ok(typescript, 'Set AOO_TEST_TYPESCRIPT to the local TypeScript compiler');
const NodeModule = require('node:module');
const gatePath = new URL('../../assets/Games/Common/Code/Catalog/CanonicalIdentityRuntimeGate.ts', import.meta.url);
const bindingsPath = new URL('../../assets/Games/Common/Code/Catalog/CanonicalRuntimeMetadataBindings.ts', import.meta.url);
const legacyClubMainPath = new URL('../../assets/Club/Code/Runtime/LegacyClubMainController.ts', import.meta.url);
const joinRoomPath = new URL('../../assets/Lobby/Code/JoinRoomController.ts', import.meta.url);

// Load the real TypeScript gate in-memory for direct behavior tests. No source
// or generated artifact is emitted by this loader; Cocos .meta files are
// produced separately by the official AssetDB importer.
NodeModule._extensions['.ts'] = (module, filename) => {
    const output = typescript.transpileModule(readFileSync(filename, 'utf8'), {
        compilerOptions: {
            module: typescript.ModuleKind.CommonJS,
            target: typescript.ScriptTarget.ES2020,
            esModuleInterop: true,
        },
    }).outputText;
    module._compile(output, filename);
};
const gate = require(gatePath.pathname);
const bindings = require(bindingsPath.pathname);
const canonicalRow = bindings.CANONICAL_RUNTIME_METADATA_BINDINGS.find(row => row.gameId === 9);
assert.ok(canonicalRow);

test('generated binding consumes every current signed runtime identity exactly', () => {
    assert.equal(bindings.CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256, manifestDigest);
    assert.equal(bindings.CANONICAL_RUNTIME_METADATA_RELEASE_EDITION, manifest.releaseEdition);
    assert.equal(manifest.rows.length, 32);
    assert.equal(new Set(manifest.rows.map(row => row.gameId)).size, 32);
    assert.equal(bindings.CANONICAL_RUNTIME_METADATA_BINDINGS.length, 32);
    for (const row of manifest.rows) {
        const projection = gate.requireCanonicalIdentityProjection(manifestDigest, manifest.releaseEdition, row);
        const registryRow = registry.rows.find(entry => entry.gameId === row.gameId);
        for (const field of ['gameId', 'gameCode', 'family', 'playVersion', 'regionCode', 'contractVersion']) {
            assert.equal(projection.client[field], row[field], `${row.gameId}/${field}`);
        }
        for (const field of ['providerKey', 'clientRuntimeEntry']) {
            assert.equal(projection.client[field], registryRow[field], `${row.gameId}/${field}`);
        }
    }
});

function rebuild(input, output) {
    return spawnSync(process.execPath, [
        fileURLToPath(generatorPath), '--input', fileURLToPath(registryPath),
        '--chengdu-runtime-manifest', input, '--output', output,
    ], { encoding: 'utf8' });
}

test('regeneration from the checked-in release input is byte-identical', context => {
    const scratch = mkdtempSync(join(tmpdir(), 'aoo-client-chengdu-metadata-'));
    context.after(() => rmSync(scratch, { recursive: true, force: true }));
    const output = join(scratch, 'generated.ts');
    const result = rebuild(fileURLToPath(manifestPath), output);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(output, 'utf8'), generated);
});

test('publication refuses stale tuples, unauthorized lock drift, and missing IDs before writing', context => {
    const scratch = mkdtempSync(join(tmpdir(), 'aoo-client-chengdu-metadata-reject-'));
    context.after(() => rmSync(scratch, { recursive: true, force: true }));
    const input = join(scratch, 'invalid.json');
    const output = join(scratch, 'generated.ts');
    writeFileSync(output, 'do not overwrite');
    for (const [change, expected] of [
        [rows => { rows.find(row => row.gameId === 5).playVersion = 'cn298-v1.0.0'; }, /CHENGDU_RUNTIME_IDENTITY_MISMATCH gameId=5/],
        [rows => { rows.find(row => row.gameId === 9).sourceHash = '0'.repeat(64); }, /CHENGDU_RUNTIME_LOCK_MISMATCH gameId=9/],
        [rows => { rows[0] = rows[1]; }, /CHENGDU_RUNTIME_IDENTITY_MISMATCH/],
    ]) {
        const invalid = structuredClone(manifest);
        change(invalid.rows);
        writeFileSync(input, JSON.stringify(invalid));
        const result = rebuild(input, output);
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, expected);
        assert.equal(readFileSync(output, 'utf8'), 'do not overwrite');
    }
});

test('generated projection consumes proven current contract rows and retains fail-closed guards', () => {
    assert.equal(registry.consumable, true);
    assert.equal(registry.rows.filter(row => row.status === 'CONSUMABLE').length, 32);
    assert.equal(registry.rows.filter(row => row.status === 'FAIL_CLOSED').length, 0);
    assert.ok(registry.rows.every(row => row.contractVersion === 'common-room-v1'));
    assert.equal(registry.rows.find(row => row.gameCode === 'quanguo2997').status, 'CONSUMABLE');
    assert.deepEqual(registry.rows.find(row => row.gameCode === 'quanguo2997').failureCodes, []);
    assert.match(generated, /IDENTITY_CONTRACT_PROJECTION_FAIL_CLOSED/);
    assert.match(generated, /IDENTITY_CONTRACT_COMPATIBILITY_IDENTITY/);
});

test('provider and client runtime evidence is complete wherever source-backed', () => {
    assert.equal(registry.rows.filter(row => row.providerKey !== null).length, 32);
    assert.equal(registry.rows.filter(row => row.clientRuntimeEntry !== null).length, 32);
    for (const [id, providerKey, runtimeEntry] of [[5, 'nn-native', 'nn'], [9, 'zjh-native', 'zjh'], [2999, 'cx-native', 'cx']]) {
        const row = bindings.CANONICAL_RUNTIME_METADATA_BINDINGS.find(row => row.gameId === id);
        assert.equal(row.providerKey, providerKey);
        assert.equal(row.clientRuntimeEntry, runtimeEntry);
    }
});

test('runtime gate rejects a tuple mismatch before any identity projection is returned', () => {
    for (const [id, staleVersion] of [[5, 'cn298-v1.0.0'], [9, 'cn297-v1.0.0'], [2999, 'cd299-v1.0.0']]) {
        const row = bindings.CANONICAL_RUNTIME_METADATA_BINDINGS.find(row => row.gameId === id);
        assert.throws(() => gate.requireCanonicalIdentityProjection(
            manifestDigest, manifest.releaseEdition, { ...row, playVersion: staleVersion },
        ), /IDENTITY_CONTRACT_PROJECTION_MISMATCH/);
    }
});

test('runtime gate rejects manifest/sourceHash drift closed', () => {
    assert.throws(() => gate.requireCanonicalIdentityProjection(
        'deadbeef', bindings.CANONICAL_RUNTIME_METADATA_RELEASE_EDITION, canonicalRow,
    ), /IDENTITY_CONTRACT_MANIFEST_SHA_MISMATCH/);
    assert.throws(() => gate.requireCanonicalIdentityProjection(
        bindings.CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256, 'r9-drift', canonicalRow,
    ), /IDENTITY_CONTRACT_MANIFEST_EDITION_MISMATCH/);
});

test('runtime gate rejects compatibility identity 516 closed', () => {
    assert.throws(() => gate.requireCanonicalIdentityProjection(
        bindings.CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256,
        bindings.CANONICAL_RUNTIME_METADATA_RELEASE_EDITION,
        { ...canonicalRow, gameId: 516 },
    ), /IDENTITY_CONTRACT_COMPATIBILITY_IDENTITY/);
});

test('controller room emits require canonical admission and never emit a bare handoff', () => {
    const legacyClubMain = readFileSync(legacyClubMainPath, 'utf8');
    const joinRoom = readFileSync(joinRoomPath, 'utf8');
    const clubEmitBlocks = [...legacyClubMain.matchAll(
        /this\.mainNode\.emit\('legacy-club-join-room', \{[\s\S]*?\n\s*\}\);/g,
    )].map(match => match[0]);
    assert.equal(clubEmitBlocks.length, 3);
    for (const block of clubEmitBlocks) {
        assert.match(block, /canonicalIdentity:\s*canonicalIdentity\.client/);
    }
    assert.match(legacyClubMain, /requireCanonicalClubRoomProjection\(config\)[\s\S]*legacy-club-join-room/);
    assert.match(legacyClubMain, /requireCanonicalClubRoomProjection\(room\)[\s\S]*legacy-club-join-room/);
    assert.match(joinRoom, /const canonicalIdentity = requireCanonicalHandoffProjection\(handoff\);[\s\S]*canonicalIdentity: canonicalIdentity\.client/);
});
