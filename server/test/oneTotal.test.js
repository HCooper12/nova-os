// ONE WAY TO TOTAL A DAY (23 Dec 2026). A ticked rotation meal is written into
// the food log, so a reader that adds the rotation's own eaten total on top
// counts every planned meal twice. Three did.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

test('nobody adds the rotation’s eaten total to the food log', () => {
  const dir = fileURLToPath(new URL('../lib/', import.meta.url));
  const guilty = readdirSync(dir).filter((f) => f.endsWith('.js')).flatMap((f) => readFileSync(path.join(dir, f), 'utf8').split('\n')
    .filter((l) => /consumedTotals/.test(l) && /\+/.test(l) && !/^\s*(\/\/|\*)/.test(l) && !/t\.p \+=|const add/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(guilty, []);
});
