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
  // a pec deck is the pec deck fly, sat on the machine, never the bench `fly`
  assert.equal(patternFor('Pec Deck Fly'), 'pec-deck');
  assert.equal(patternFor('Pec Deck Machine'), 'pec-deck');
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

// 20 Dec 2026: his "Pec Deck Machine" stood still, and his "Rear Delt Fly"
// drew a chest fly (it matched /fly/), the opposite motion.
test('the pec deck is a seated fly on the machine, his back to the pad', () => {
  for (const name of ['Pec Deck Machine', 'Pec Deck', 'Pec Deck Fly', 'Pec Dec']) {
    assert.equal(patternFor(name), 'pec-deck', name);
    assert.equal(equipmentFor(name, 'pec-deck'), 'machine-pecdeck-fly', `${name}: the machine, faced out`);
  }
  const p = PATTERNS['pec-deck'];
  assert.equal(p.stance, 'seated', 'sat up, never lying on a bench');
  assert.ok(!/bench|dumbbell/.test(p.equipment), 'no bench, no dumbbells');
  const end = endPhase('pec-deck');
  const a = poseAt('pec-deck', 0); const b = poseAt('pec-deck', end);
  // the open end is the reverse fly's T, and the squeeze is past straight ahead
  assert.ok(a.shoulderAbduct > 75, 'starts with the arms out wide');
  assert.ok(b.shoulder > 90 && b.shoulderAbduct < 0, 'ends with the arms in front, brought in past the shoulders');
  assert.equal(a.elbow, b.elbow, 'elbows soft and fixed');
  // the squeeze comes first: it starts open, at the machine's rest
  assert.ok(poseAt('pec-deck', end * 0.5).shoulderAbduct < a.shoulderAbduct);
  // the route sweeps through, not round: abduction falls the whole way in
  const ks = keyframes('pec-deck');
  for (let i = 1; i < ks.length && ks[i].at <= end; i++) {
    assert.ok(ks[i].shoulderAbduct <= ks[i - 1].shoulderAbduct, `abduction falls at ${ks[i].at}`);
  }
});

test('a rear-delt or reverse fly is the reverse pec deck, never the chest fly', () => {
  for (const name of ['Rear Delt Fly', 'Reverse Fly', 'Rear Delt Reverse Fly']) {
    assert.equal(patternFor(name), 'reverse-fly', name);
    assert.equal(equipmentFor(name, 'reverse-fly'), 'machine-pecdeck', name);
  }
  // bent over or with free weights it is a lift this figure has no shape
  // for, so it stands still rather than sit him at the machine
  for (const name of ['Bent Over Rear Delt Fly', 'Dumbbell Reverse Fly', 'Cable Rear Delt Fly']) {
    assert.equal(patternFor(name), null, name);
  }
});

test('the names around them do not move', () => {
  const same = [
    ['Dumbbell Flyes', null],
    ['Incline Dumbbell Flyes', null],
    ['Cable Flys Low Position (per arm weight)', null],
    ['Cable Flys High Position (per arm weight)', null],
    ['Reverse Pec Deck', 'reverse-fly'],
    ['Reverse Pec Dec', 'reverse-fly'],
    ['Reverse Single Arm Pec Deck Horizontal Grip', 'reverse-fly-single'],
    ['Reverse Single Arm Pec Deck Vertical Grip', 'reverse-fly-single'],
    ['Face Pull', 'face-pull'],
    ['Adductor Machine', 'hip-adduction'],
    ['Reverse Wrist Curl', 'curl'],
    ['EZ-Bar Reverse Curl', 'curl'],
    ['Reverse Tabletop', null],
    ['Dumbbell Fly', 'fly'],
    ['Cable Crossover', 'fly'],
  ];
  for (const [name, pat] of same) assert.equal(patternFor(name), pat, name);
  assert.equal(equipmentFor('Reverse Pec Deck', 'reverse-fly'), 'machine-pecdeck', 'the reverse keeps the machine faced in');
});
