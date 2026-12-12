// Which movement each lift animates as.
//
// The rule that matters most here is the one about NOT animating. A wrong
// animation is a lie about form, and form is exactly what he would copy off
// the card — so an isometric hold and an unclassifiable lift both resolve to
// null and render a still diagram. "Shows nothing" is a correct answer;
// "shows a plausible wrong thing" is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import { patternFor, PATTERNS, PATTERN_IDS } from '../../src/exerciseMotion.js';
import { EXERCISE_ATLAS } from '../lib/data/exerciseAtlas.js';

test('isometric holds never animate', () => {
  for (const name of ['Plank', 'Side Plank', 'Dead Hang', "Farmer's Carry", 'Plate Pinch']) {
    assert.equal(patternFor(name, ['abs']), null, `${name} is a hold and must stand still`);
  }
});

test('the name decides the movement, not the muscle', () => {
  // same primary muscle, opposite movements — this is why the resolver reads
  // the name first and the anatomy only as a fallback
  assert.equal(patternFor('Tricep Pushdown', ['triceps']), 'pushdown');
  assert.equal(patternFor('Overhead Tricep Extension', ['triceps']), 'overhead-extension');
  assert.equal(patternFor('Skull Crushers', ['triceps']), 'overhead-extension');
});

test('the common shapes resolve', () => {
  const cases = [
    ['Barbell Curl', 'curl'], ['Hammer Curl', 'curl'],
    ['Barbell Row', 'row'], ['Seated Cable Row', 'row'],
    ['Lat Pulldown', 'pulldown'], ['Pull-Up', 'pulldown'], ['Chin-Up', 'pulldown'],
    ['Barbell Bench Press', 'press-horizontal'], ['Push-Up', 'press-horizontal'],
    ['Barbell Overhead Press', 'press-overhead'], ['Arnold Press', 'press-overhead'],
    ['Lateral Raise', 'raise-lateral'], ['Front Raise', 'raise-front'],
    ['Back Squat', 'squat'], ['Leg Press', 'squat'], ['Walking Lunge', 'squat'],
    ['Romanian Deadlift', 'hinge'], ['Hip Thrust', 'hinge'], ['Kettlebell Swing', 'hinge'],
    ['Standing Calf Raise', 'calf-raise'], ['Dumbbell Shrug', 'shrug'],
    ['Cable Crossover', 'fly'], ['Rear Delt Fly', 'fly'],
    ['Seated Leg Curl', 'leg-curl'], ['Leg Extension', 'leg-extension'],
  ];
  for (const [name, want] of cases) assert.equal(patternFor(name, []), want, name);
});

test('a leg curl is not read as a bicep curl', () => {
  // "curl" appears in both; the leg rule is ordered first for exactly this
  assert.equal(patternFor('Lying Leg Curl', ['hamstrings']), 'leg-curl');
  assert.equal(patternFor('Hamstring Lying Leg Curls', ['hamstrings']), 'leg-curl');
});

test('every pattern a lift can resolve to is actually defined', () => {
  for (const [id, a] of Object.entries(EXERCISE_ATLAS)) {
    const pattern = patternFor(id.replace(/-/g, ' '), a.primary);
    if (pattern === null) continue;
    assert.ok(PATTERN_IDS.includes(pattern), `${id} resolves to "${pattern}", which has no definition`);
  }
});

test('every pattern moves at least one limb group', () => {
  for (const [id, p] of Object.entries(PATTERNS)) {
    const groups = ['torso', 'armL', 'armR', 'legL', 'legR'].filter((g) => p[g]);
    assert.ok(groups.length > 0, `${id} animates nothing`);
    assert.ok(p.label, `${id} has no label`);
  }
});

test('most of his library gets a movement, and the rest fail honestly', () => {
  const names = Object.keys(EXERCISE_ATLAS).map((id) => id.replace(/-/g, ' '));
  const resolved = names.filter((n) => patternFor(n, []) !== null).length;
  // not a coverage target for its own sake — a floor that would catch the
  // rules being broken wholesale by an edit. 0.8 until 30 Nov 2026, when 20 of
  // his lifts joined the atlas: 11 of them (six mobility drills, JM Press,
  // Adductor Machine, Dumbbell Pullover, Cable Y-Raise, the behind-the-neck
  // press) already showed the static diagram, and listing them only counted
  // that gap (120/156). Giving them a movement is its own job, watched on the
  // figure per the motion check, not a test tweak.
  assert.ok(resolved / names.length > 0.75, `only ${resolved}/${names.length} lifts resolve to a movement`);
});

// 13 Dec 2026, his own library, both figures. Four names moved wrongly or not
// at all: a plural curl stood still, a bench named without "press" stood
// still, a held lunge stretch squatted (flat) and lunged (3D), and in 3D his
// planks did crunches. The flat and 3D rule lists are separate, so each is
// pinned here, along with the neighbours the new words must not capture.
test('his plural curls, a bench without "press", and stretches resolve as they move', async () => {
  const flat = patternFor;
  const { patternFor: solid } = await import('../../src/exercise3d.js');
  assert.equal(flat('Cable Hammer Curls', ['biceps', 'forearms']), 'curl');
  assert.equal(solid('Cable Hammer Curls'), 'curl');
  assert.equal(solid('Hamstring Lying Leg Curls'), 'leg-curl');
  assert.equal(flat('Incline Dumbbell Bench With Palms Facing In', ['chest']), 'press-horizontal');
  for (const n of ['Knee Behind the Glutes Lunge Stretch', 'Figure-Four Glute Stretch', 'Half-Kneeling Hip Flexor Stretch']) {
    assert.equal(flat(n, ['glutes']), null, n);
    assert.equal(solid(n), null, n);
  }
  assert.equal(solid('Plank'), null);
  assert.equal(solid('Side Plank'), null);
  // the neighbours stay where they were
  assert.equal(flat('Incline Dumbbell Curl'), 'curl');
  assert.equal(flat('Chest-Supported Dumbbell Row'), 'row');
  assert.equal(flat('Bench Dip'), 'press-horizontal');
  assert.equal(flat('Seated Leg Curl', ['hamstrings']), 'leg-curl');
  assert.equal(flat('Walking Lunge', ['quads']), 'squat');
  assert.equal(solid('Walking Lunge'), 'lunge');
  assert.equal(solid('Crunch'), 'crunch');
});

// 13 Dec 2026: the anatomy fallback guessed shapes for moves no pattern has.
// An assault bike squatted and an open-book rotation crunched. These stand
// still now; the rows, the jump rope's bounce and the name rules stay.
test('cardio machines, drills and poses stand still instead of borrowing a guessed shape', () => {
  const still = [
    ['Assault Bike', ['quads']], ['Rowing Machine', ['lats', 'quads']], ['Burpee', ['quads', 'chest']],
    ['Mountain Climber', ['abs']], ['Open Book Thoracic Rotation', ['obliques']],
    ['Founder Pose', ['lower-back', 'glutes']], ['Banded Hip Abduction', ['glutes']],
  ];
  for (const [n, prim] of still) assert.equal(patternFor(n, prim), null, n);
  assert.equal(patternFor('Seated Cable Row', ['lats']), 'row');
  assert.equal(patternFor('Jump Rope', ['calves']), 'calf-raise');
  assert.equal(patternFor('Bulgarian Split Squat', ['quads']), 'squat');
});
