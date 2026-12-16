// Each area in its own colour (mockup 133, approved at Soft on 11 Dec 2026).
// Pins the four areas, the root stamp, and the stylesheet's Soft values, so
// the build stays the approved mockup and never spreads past his look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AREA_OF, areaOf, stampArea } from '../../src/areaHue.js';
import { SCREEN_KEYS } from '../../src/screenKeys.js';

const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');

function fakeRoot() {
  const attrs = new Map();
  let writes = 0;
  return {
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => { writes += 1; attrs.set(k, String(v)); },
    removeAttribute: (k) => { writes += 1; attrs.delete(k); },
    get writes() { return writes; },
  };
}

test('the three areas are Train, Fuel and Practice, and each is a real screen', () => {
  assert.deepEqual(AREA_OF, { workouts: 'train', recipes: 'fuel', practice: 'practice' });
  for (const screen of Object.keys(AREA_OF)) assert.ok(SCREEN_KEYS.includes(screen), screen);
});

test('Home, the Leader and every other screen carry no area', () => {
  assert.equal(areaOf('leader'), null, 'the Leader keeps Nova\'s own colours (his pick, 16 Dec)');
  for (const screen of SCREEN_KEYS) {
    if (Object.hasOwn(AREA_OF, screen)) continue;
    assert.equal(areaOf(screen), null, screen);
  }
  assert.equal(areaOf('toString'), null);
  assert.equal(areaOf(undefined), null);
});

test('the root is stamped on entering an area and cleared on leaving it, writing only on a change', () => {
  const root = fakeRoot();
  assert.equal(stampArea('mission', root), null);
  assert.equal(root.writes, 0);
  assert.equal(stampArea('workouts', root), 'train');
  assert.equal(root.getAttribute('data-nv-area'), 'train');
  stampArea('workouts', root);
  assert.equal(root.writes, 1);
  stampArea('recipes', root);
  assert.equal(root.getAttribute('data-nv-area'), 'fuel');
  stampArea('inbox', root);
  assert.equal(root.getAttribute('data-nv-area'), null);
  assert.equal(root.writes, 3);
  assert.equal(stampArea('practice', null), null);
});

test('each area takes its own theme token, and the Leader none', () => {
  assert.match(css, /:root\[data-nv-area="train"\] \{ --nv-area: var\(--nv-cy\); \}/);
  assert.match(css, /:root\[data-nv-area="fuel"\] \{ --nv-area: var\(--nv-good\); \}/);
  assert.doesNotMatch(css, /data-nv-area="lead"/);
  assert.match(css, /:root\[data-nv-area="practice"\] \{ --nv-area: var\(--nv-or\); \}/);
});

test('the wash is the mockup Soft block, and only under Summary, Command, Glass, not Calm', () => {
  const scope = ':root[data-nv-style="summary"][data-nv-material="glass"]:not([data-nv-theme]):not([data-nv-calm="1"])[data-nv-area]';
  const soft = [
    '--nv-sky-a-c: color-mix(in srgb, var(--nv-area) 16%, transparent);',
    '--nv-sky-a-w: 120%; --nv-sky-a-h: 55%; --nv-sky-a-x: 40%; --nv-sky-a-y: 0%; --nv-sky-a-f: 75%;',
    '--nv-sky-b-c: color-mix(in srgb, var(--nv-area) 10%, transparent);',
    '--nv-sum-card: color-mix(in srgb, var(--nv-area) 8%, rgba(255,255,255,.09));',
    '--nv-sum-card-hi: color-mix(in srgb, var(--nv-area) 30%, rgba(255,255,255,.22));',
    '--nv-sum-tab-on: color-mix(in srgb, var(--nv-area) 85%, white);',
    '--nv-sum-tab-on-bg: color-mix(in srgb, var(--nv-area) 14%, transparent);',
    'color: color-mix(in srgb, var(--nv-area) 12%, var(--nv-ink));',
  ];
  for (const line of soft) assert.ok(css.includes(line), line);
  // every rule that reads --nv-area outside the four token rules sits inside the approved scope
  const rules = css.split('}').filter((r) => r.includes('var(--nv-area)'));
  assert.equal(rules.length, 3);
  for (const r of rules) assert.ok(r.includes(scope), r.slice(0, 120));
});
