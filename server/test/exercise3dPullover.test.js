// The 3D figure's pullovers (19 Dec 2026, his yes). His Dumbbell PJR Pullover
// and Dumbbell Pullover matched no rule, and a lift with no pattern is drawn
// as a hold: the figure stood still beside a Kelso shrug that moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { patternFor, equipmentFor, poseAt, PATTERNS } from '../../src/exercise3d.js';

test('both pullovers move, each its own way, on a bench with one dumbbell', () => {
  assert.equal(patternFor('Dumbbell PJR Pullover'), 'pullover-triceps');
  assert.equal(patternFor('Dumbbell Pullover'), 'pullover');
  assert.equal(patternFor('Cable Pull-Over'), 'pullover');
  for (const name of ['Dumbbell PJR Pullover', 'Dumbbell Pullover']) {
    const pat = patternFor(name);
    assert.ok(PATTERNS[pat], `${pat} is defined`);
    assert.equal(equipmentFor(name, pat), 'bench-flat-db-single', `${name}: one dumbbell, not a pair`);
    assert.equal(PATTERNS[pat].stance, 'supine');
  }
  // the PJR: the shoulder and the elbow both travel, a long way
  const top = poseAt('pullover-triceps', 0);
  const bottom = poseAt('pullover-triceps', 0.44);
  assert.ok(bottom.shoulder - top.shoulder > 50, 'the upper arms go back behind the head');
  assert.ok(bottom.elbow - top.elbow > 90, 'into a deep elbow bend: the triceps stretch');
  // the straight-arm pullover: the shoulder travels, the elbow barely
  const a = poseAt('pullover', 0); const b = poseAt('pullover', 0.44);
  assert.ok(b.shoulder - a.shoulder > 50);
  assert.ok(Math.abs(b.elbow - a.elbow) < 10, 'elbows soft and fixed');
  // it starts at the top, so the descent comes first
  assert.ok(poseAt('pullover-triceps', 0.2).elbow > top.elbow);
});

test('the rules around them hold, and two that stood still now move', () => {
  assert.equal(patternFor('Kelso Shrug'), 'shrug');
  assert.equal(patternFor('Skull Crusher'), 'overhead-extension');
  // fell through the singular rule and stood still until 19 Dec
  assert.equal(patternFor('Skull Crushers'), 'overhead-extension');
  assert.equal(patternFor('Carter Extension'), 'overhead-extension', 'as the flat figure draws it');
  assert.equal(equipmentFor('Carter Extension', 'overhead-extension'), 'cable-high', 'on a cable, not a dumbbell');
  assert.equal(patternFor('Plank'), null, 'a hold still stands still');
  assert.equal(equipmentFor('Dumbbell Bench Press', 'press-horizontal'), 'bench-flat-db');
});
