import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const input = process.argv[2];
if (!input) throw new Error('Explicit server runtime manifest path is required');
const bytes = readFileSync(input);
const manifest = JSON.parse(bytes);
if (manifest.manifestKind !== 'runtime-metadata-canonical' || manifest.manifestStatus !== 'SIGNED_CANONICAL_INPUT'
    || manifest.consumable !== true || manifest.rows?.length !== 32) throw new Error('Invalid release-owned runtime manifest');
const output = new URL('../assets/Games/Common/Code/Catalog/CanonicalRuntimeMetadataBindings.ts', import.meta.url);
let source = readFileSync(output, 'utf8');
for (const id of [1001, 2001]) {
    const rows = manifest.rows.filter(row => row.gameId === id);
    if (rows.length !== 1) throw new Error(`Ambiguous Chengdu identity ${id}`);
    const row = rows[0];
    for (const key of ['gameCode', 'family', 'playVersion', 'regionCode']) {
        const line = source.split('\n').find(line => line.includes(`gameId:${id},`));
        if (!line?.includes(`${key}:${JSON.stringify(row[key])}`)) throw new Error(`Client/server identity mismatch ${id}/${key}`);
    }
}
const digest = createHash('sha256').update(bytes).digest('hex');
source = source.replace(/(CANONICAL_RUNTIME_METADATA_MANIFEST_SHA256 = )"[a-f0-9]{64}"/, `$1"${digest}"`)
    .replace(/(CANONICAL_RUNTIME_METADATA_RELEASE_EDITION = )"[^"]+"/, `$1${JSON.stringify(manifest.releaseEdition)}`);
writeFileSync(output, source);
console.log(JSON.stringify({ output: fileURLToPath(output), digest, edition: manifest.releaseEdition, unchangedIdentityBindings: 32 }));
