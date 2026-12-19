// Four of his lifts stood still on the 3D figure (19 Dec 2026, his yes): the
// Adductor Machine, Face Pull, Reverse Pec Deck and Reverse Single Arm Pec
// Deck Vertical Grip matched no rule, and a lift with no pattern is drawn as
// a hold. Each now has its own motion on its own machine. These pin the
// names to the right motion and the motions to their shape; the figure
// itself was measured and filmed (see the patterns' notes in exercise3d.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { patternFor, equipmentFor, poseAt, keyframes, PATTERNS } from '../../src/exercise3d.js';
import { sidePose } from '../../src/rig3d.js';

// the phase where a lift reaches its working end (u = 1 on the rep's shape)
const endPhase = (pat) => keyframes(pat).find((k) => k.u === 1).at;

test('each of the four names gets its own motion and its own machine', () => {
  const want = [
    ['Adductor Machine', 'hip-adduction', 'machine-adductor'],
    ['Face Pull', 'face-pull', 'cable-face-rope'],
    ['Reverse Pec Deck', 'reverse-fly', 'machine-pecdeck'],
    ['Reverse Single Arm Pec Deck Vertical Grip', 'reverse-fly-single', 'machine-pecdeck'],
  ];
  for (const [name, pat, eq] of want) {
    assert.equal(patternFor(name), pat, name);
    assert.ok(PATTERNS[pat], `${pat} is defined`);
    assert.equal(equipmentFor(name, pat), eq, `${name}: ${eq}`);
    const a = poseAt(pat, 0); const b = poseAt(pat, endPhase(pat));
    const moved = Object.keys({ ...a, ...b })
      .filter((k) => Math.abs((a[k] ?? 0) - (b[k] ?? 0)) > 10);
    assert.ok(moved.length > 0, `${name}: the start and the end differ`);
  }
});

test('the fly keeps the fly, and the reverse never borrows it', () => {
  assert.equal(patternFor('Pec Deck Fly'), 'fly');
  // his "Pec Deck Machine" stands still until he says where it belongs:
  // `fly` would lie him on a bench with dumbbells (19 Dec 2026)
  assert.equal(patternFor('Pec Deck Machine'), null);
  assert.equal(patternFor('Dumbbell Fly'), 'fly');
  assert.equal(patternFor('Cable Crossover'), 'fly');
  assert.equal(patternFor('Reverse Pec Dec'), 'reverse-fly');
  assert.equal(patternFor('Hip Abductor Machine'), null, 'the abductor is the opposite lift');
  // a face pull is a rope in front of him, never the high pulley behind
  assert.equal(equipmentFor('Cable Face Pull', 'face-pull'), 'cable-face-rope');
  assert.equal(equipmentFor('Rope Face Pull', 'face-pull'), 'cable-face-rope');
  assert.equal(equipmentFor('Cable Pushdown', 'pushdown'), 'cable-high', 'the high pulley is untouched');
});

test('the adductor: only the thighs move, wide to together', () => {
  const a = poseAt('hip-adduction', 0); const b = poseAt('hip-adduction', endPhase('hip-adduction'));
  assert.ok(a.hipAbduct - b.hipAbduct > 25, 'the thighs close by a long way');
  for (const k of ['hip', 'knee', 'shoulder', 'elbow']) assert.equal(a[k], b[k], `${k} holds still`);
  // it starts open, so the squeeze comes first
  assert.ok(poseAt('hip-adduction', 0.2).hipAbduct < a.hipAbduct);
});

test('the face pull: the elbows end out to the sides and bent, the arms start forward', () => {
  const a = poseAt('face-pull', 0); const b = poseAt('face-pull', endPhase('face-pull'));
  assert.ok(a.shoulder > 90 && a.elbow < 15, 'reaching to the rope, arms long');
  assert.ok(b.shoulderAbduct > 75 && b.elbow > 120, 'elbows wide and the hands brought in');
  // the route keeps the elbows up: halfway, the arm is already out to the side
  const mid = poseAt('face-pull', endPhase('face-pull') * 0.75);
  assert.ok(mid.shoulderAbduct > 30, 'the elbows flare on the way, not at the end');
});

test('the reverse pec deck sweeps to a T; the single-arm one sweeps ONE arm', () => {
  const end = endPhase('reverse-fly');
  const a = poseAt('reverse-fly', 0); const b = poseAt('reverse-fly', end);
  assert.ok(a.shoulder > 90 && b.shoulderAbduct > 75, 'from in front to out to the side');
  assert.equal(a.elbow, b.elbow, 'elbows soft and fixed');
  // the single-arm: the left goes as the two-arm one does, the right holds
  const s0 = poseAt('reverse-fly-single', 0); const s1 = poseAt('reverse-fly-single', end);
  assert.equal(sidePose(s1, 'L').shoulderAbduct, b.shoulderAbduct, 'the working arm sweeps');
  for (const k of ['shoulder', 'shoulderAbduct', 'shoulderRoll', 'elbow']) {
    assert.equal(sidePose(s1, 'R')[k], sidePose(s0, 'R')[k], `the braced arm holds: ${k}`);
  }
  assert.equal(sidePose(s1, 'R').shoulder, a.shoulder, 'held where the rep starts');
});
