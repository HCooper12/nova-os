// The dress kit's pure parts: the spec, the validator, the solemn rule, and
// the drawing builders (deterministic, inside their boxes, no snow).
// Run: node --test src/dress/dress.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLook, lookForDay, isSolemn, exampleLook, EXAMPLE_LOOKS, PARTS, PART_NAMES } from './spec.js';
import { lightsMarkup, garlandMarkup, topperMarkup, trimMarkup, backdropMarkup, paletteVars, stringPoints, twinkleCount } from './kit.js';
import { CHIME_KEYS } from './chimeScore.js';

test('nine parts, three options each except the one arrival', () => {
  assert.equal(PART_NAMES.length, 9);
  for (const p of PART_NAMES) assert.equal(PARTS[p].length, p === 'arrival' ? 1 : 3, p);
});

test('the three approved looks validate and come back frozen with only known fields', () => {
  for (const name of Object.keys(EXAMPLE_LOOKS)) {
    const r = validateLook(EXAMPLE_LOOKS[name]);
    assert.ok(r.look, `${name}: ${r.refused}`);
    assert.ok(Object.isFrozen(r.look));
    assert.deepEqual(Object.keys(r.look).sort(), ['id', 'occasion', ...PART_NAMES].sort());
    assert.deepEqual(exampleLook(name), r.look);
  }
});

test('the Christmas look is the mockup composition', () => {
  assert.deepEqual({ ...EXAMPLE_LOOKS.christmas }, {
    id: 'christmas', occasion: 'Christmas', lights: 'coloured-bulbs', topper: 'wreath', garland: 'pine',
    trim: 'gold-tinsel', backdrop: 'summer-night', palette: 'christmas', headline: 'gold-leaf',
    chime: 'christmas-bells', arrival: 'standard',
  });
});

test('unknown part, unknown key, missing part, bad meta are refused, all reasons listed', () => {
  const base = { ...EXAMPLE_LOOKS.christmas };
  assert.match(validateLook({ ...base, snow: 'heavy' }).refused.join(), /unknown part "snow"/);
  assert.match(validateLook({ ...base, backdrop: 'snowfall' }).refused.join(), /unknown backdrop "snowfall"/);
  const { topper: _t, ...noTopper } = base;
  assert.match(validateLook(noTopper).refused.join(), /missing part "topper"/);
  assert.match(validateLook({ ...base, id: 'Has Spaces' }).refused.join(), /id must be/);
  assert.match(validateLook({ ...base, occasion: '<b>x</b>' }).refused.join(), /occasion holds/);
  assert.match(validateLook({ ...base, occasion: 'a' + '\u2014' + 'b' }).refused.join(), /occasion holds/);
  const many = validateLook({ ...base, lights: 'lasers', chime: 'siren' });
  assert.equal(many.refused.length, 2);
  for (const bad of [null, undefined, 3, 'christmas', []]) assert.ok(validateLook(bad).refused);
});

test('a headline mixes with any palette (his call, 27 Dec 2026)', () => {
  for (const headline of PARTS.headline) for (const palette of PARTS.palette) {
    assert.deepEqual(validateLook({ ...EXAMPLE_LOOKS.christmas, headline, palette }).refused, undefined);
  }
});

test('other parts mix freely across looks', () => {
  const r = validateLook({ ...EXAMPLE_LOOKS.christmas, id: 'mixed', lights: 'fairy-lights', topper: 'sparkler-ring', backdrop: 'fireworks', chime: 'music-box' });
  assert.ok(r.look);
});

test('the solemn rule: no look on a solemn day, whatever is proposed', () => {
  assert.equal(isSolemn({ solemn: true }), true);
  assert.equal(isSolemn({ kind: 'a-hard-day' }), true);
  assert.equal(isSolemn({ signals: [{ id: 'h1', solemn: true }, { id: 'h2' }] }), true);
  assert.equal(isSolemn({ kind: 'celebration', signals: [{ id: 'h2' }] }), false);
  assert.equal(isSolemn(null), false);
  assert.deepEqual(lookForDay({ solemn: true }, EXAMPLE_LOOKS.christmas), { refused: ['a solemn day is never dressed'] });
  assert.ok(lookForDay({ kind: 'celebration' }, EXAMPLE_LOOKS.christmas).look);
});

test('builders are deterministic and draw no snow', () => {
  for (const name of Object.keys(EXAMPLE_LOOKS)) {
    const L = exampleLook(name);
    for (const f of [lightsMarkup, garlandMarkup, topperMarkup, backdropMarkup]) {
      const a = f(L), b = f(L);
      assert.equal(a, b, `${f.name} ${name}`);
      assert.ok(a.length > 200);
      assert.doesNotMatch(a, /snow/i);
      assert.doesNotMatch(a, /<script|<canvas|on[a-z]+=/i);
    }
    for (const kind of ['day', 'corner']) assert.ok(trimMarkup(L, kind, 1).length > 100);
  }
});

test('the light string stays in its 390 by 140 band and keeps the notch clear', () => {
  const pts = stringPoints(1);
  assert.equal(pts.length, 20);
  for (const p of pts) {
    assert.ok(p.x > 0 && p.x < 390 && p.y >= 0 && p.y < 140);
    // the notch is 162 wide, centred: no bulb sits inside it above its 33px foot
    assert.ok(!(p.x > 114 && p.x < 276 && p.y < 33), `bulb in the notch at ${p.x},${p.y}`);
  }
});

test('palette vars override house accents only; data colours are absent', () => {
  for (const name of Object.keys(EXAMPLE_LOOKS)) {
    const v = paletteVars(exampleLook(name));
    for (const k of Object.keys(v)) assert.match(k, /^--nv-dress-/);
    assert.ok(v['--nv-dress-d3']);
    assert.ok(!Object.keys(v).some((k) => /ring|bar|protein|steps|c1|c2/.test(k)));
  }
});

test('the continuously animating element count stays small', () => {
  assert.deepEqual(['christmas', 'birthday', 'new-year'].map((n) => twinkleCount(exampleLook(n))), [10, 11, 12]);
  for (const name of Object.keys(EXAMPLE_LOOKS)) assert.ok(twinkleCount(exampleLook(name)) <= 12, name);
});

test('one chime per approved key', () => {
  assert.deepEqual([...CHIME_KEYS].sort(), [...PARTS.chime].sort());
});
