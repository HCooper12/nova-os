// React 19 reads `inert` as a boolean: inert="" means NOT inert. Until 13
// Dec 2026 the closed Journal sheet passed '' and stayed reachable by
// keyboard and VoiceOver while aria-hidden. This names any element that
// still passes an empty string.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SRC = new URL('../../src/', import.meta.url).pathname;
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(p).isDirectory() ? files(p) : /\.jsx?$/.test(p) ? [p] : [];
});

test('inert is never handed an empty string', () => {
  const bad = [];
  for (const f of files(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\binert(=\{[^}]*''[^}]*\}|=""|: '')/g)) bad.push(`${path.relative(SRC, f)}:${s.slice(0, m.index).split('\n').length}`);
  }
  assert.deepEqual(bad, []);
});
