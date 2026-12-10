import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const manifest = process.argv[2];
if (!manifest) throw new Error('Explicit server runtime manifest path is required');
const path = relative => fileURLToPath(new URL(relative, import.meta.url));
const result = spawnSync(process.execPath, [
    path('./generate-canonical-runtime-metadata-bindings.mjs'),
    '--input', path('../../Server/release-input/identity/canonical-identity-runtime-registry-r32-test-20261127-v4.json'),
    '--chengdu-runtime-manifest', manifest,
    '--output', path('../assets/Games/Common/Code/Catalog/CanonicalRuntimeMetadataBindings.ts'),
], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exitCode = result.status ?? 1;
