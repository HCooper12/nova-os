// `ariaLabel` is the prop Nova's controls (Chip, Button, TextAction, Rail…)
// turn into aria-label. Interactive and plain elements take `aria-label`
// itself: handed `ariaLabel`, React writes an invalid attribute and the
// label never reaches VoiceOver. Four rows lost theirs this way until 13 Dec
// 2026 (the Landed rows on Home in both styles, the Inbox's landed rows and
// the Library's view switcher). This reads every screen's source and names
// any tag that still receives it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SRC = new URL('../../src/', import.meta.url).pathname;
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = path.join(dir, n);
  return statSync(p).isDirectory() ? files(p) : p.endsWith('.jsx') ? [p] : [];
});

test('no element or Interactive receives ariaLabel instead of aria-label', () => {
  const bad = [];
  for (const f of files(SRC)) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\bariaLabel=/g)) {
      // the tag this attribute belongs to: the nearest "<Name" before it
      let j = s.lastIndexOf('<', m.index);
      while (j > 0 && /[\s/=]/.test(s[j + 1])) j = s.lastIndexOf('<', j - 1);
      const name = (/^<([A-Za-z][\w.]*)/.exec(s.slice(j, j + 40)) || [])[1] || '?';
      if (name === 'Interactive' || /^[a-z]/.test(name)) bad.push(`${path.relative(SRC, f)}:${s.slice(0, m.index).split('\n').length} <${name}>`);
    }
  }
  assert.deepEqual(bad, []);
});
