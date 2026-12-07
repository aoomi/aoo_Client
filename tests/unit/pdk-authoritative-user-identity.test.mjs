import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const sourcePath = new URL('../../assets/Games/Poker/PDK/Common/Code/Runtime/PdkSwitchCoordinator.ts', import.meta.url);

test('PDK room runtime uses authenticated accountId as the authoritative wire seat identity', () => {
  const source = fs.readFileSync(sourcePath, 'utf8');

  assert.match(source, /const authorityUserId = Number\(this\.account\.accountId \?\? this\.playerId\);/);
  assert.match(source, /playerId: Number\.isSafeInteger\(authorityUserId\).*authorityUserId/);
  assert.doesNotMatch(source, /const authorityUserId = this\.playerId;/);
});
