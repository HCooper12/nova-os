// The dress kit's server door: the same closed sets as the client, and the
// only code that may accept a look a model proposes. Pure; no data dir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PARTS, PART_NAMES, EXAMPLE_LOOKS, validateLook, acceptProposedLook } from '../lib/dressSpec.js';
import * as clientSpec from '../../src/dress/spec.js';

test('the server and the client hold the very same closed sets and validator', () => {
  assert.equal(PARTS, clientSpec.PARTS);
  assert.equal(validateLook, clientSpec.validateLook);
  // and the server file does not carry a private copy of any key
  const src = readFileSync(new URL('../lib/dressSpec.js', import.meta.url), 'utf8');
  for (const p of PART_NAMES) for (const k of PARTS[p]) if (k !== 'standard') assert.ok(!src.includes(`'${k}'`), `copied key ${k}`);
});

test('the three approved looks are accepted from model text, fenced or bare', () => {
  for (const L of Object.values(EXAMPLE_LOOKS)) {
    assert.ok(acceptProposedLook(JSON.stringify(L)).look);
    assert.ok(acceptProposedLook('```json\n' + JSON.stringify(L) + '\n```').look);
    assert.ok(acceptProposedLook({ ...L }).look);
  }
});

test('a proposal outside the kit is refused whole, never repaired', () => {
  const r = acceptProposedLook(JSON.stringify({ ...EXAMPLE_LOOKS.christmas, backdrop: 'snowfall', sparkle: 'yes' }));
  assert.ok(r.refused);
  assert.equal(r.look, undefined);
  assert.ok(r.refused.some((x) => /snowfall/.test(x)));
  assert.ok(r.refused.some((x) => /unknown part "sparkle"/.test(x)));
  assert.deepEqual(acceptProposedLook('Sure! Here is a look: {').refused, ['proposal is not one JSON object']);
  assert.deepEqual(acceptProposedLook('x'.repeat(5000)).refused, ['proposal too long']);
  assert.ok(acceptProposedLook(JSON.stringify({ ...EXAMPLE_LOOKS.birthday, headline: 'bronze-leaf' })).refused);
  assert.ok(acceptProposedLook(JSON.stringify({ ...EXAMPLE_LOOKS.birthday, headline: 'gold-leaf' })).look, 'a leaf mixes with any palette');
});

test('a solemn day refuses even a perfect look', () => {
  const day = { date: '2027-04-25', signals: [{ id: 'hol:anzac', kind: 'holiday', solemn: true }] };
  assert.deepEqual(acceptProposedLook(EXAMPLE_LOOKS.christmas, day), { refused: ['a solemn day is never dressed'] });
  assert.ok(acceptProposedLook(EXAMPLE_LOOKS.christmas, { kind: 'celebration' }).look);
});
