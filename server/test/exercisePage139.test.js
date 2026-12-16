// The exercise page (mockup 139, approved 16 Dec 2026): cues as steps that
// light with the figure, each with the phase Coach marked for its exact
// wording; common mistakes as fault and fix from the form check's own list.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TMP = await mkdtemp(path.join(os.tmpdir(), 'nova-139-'));
process.env.NOVA_DATA_DIR = path.join(TMP, 'data');
const VAULT = path.join(TMP, 'vault');

const { splitCues, normalizePhases, phasesFor, needingPhases, buildPhasePrompt, parsePhaseAnswer, phasePass, isHold } = await import('../lib/cuePhases.js');
const { RUBRICS, rubricFor, mistakesFor, buildFormPrompt } = await import('../lib/formCheck.js');
const { normalizeEntry, buildResearchPrompt } = await import('../lib/exerciseResearch.js');
const { stepsView, liftHalf, tagFor } = await import('../../src/cueSteps.js');
const { PATTERN_IDS } = await import('../../src/exerciseMotion.js');

const INCLINE = 'Set the bench at about 30 degrees · Shoulder blades pinned back and down · Lower to the upper chest, below the collarbone · Press straight up without shrugging';

before(async () => { await mkdir(path.join(VAULT, 'Wiki/Health'), { recursive: true }); await mkdir(process.env.NOVA_DATA_DIR, { recursive: true }); });
after(async () => { await rm(TMP, { recursive: true, force: true }); });

test('cues split only where research put its separator; prose stays one step', () => {
  assert.deepEqual(splitCues(INCLINE), ['Set the bench at about 30 degrees', 'Shoulder blades pinned back and down', 'Lower to the upper chest, below the collarbone', 'Press straight up without shrugging']);
  assert.equal(splitCues('Bench at 30°, not 45°. Bar to the upper chest.').length, 1);
  assert.deepEqual(splitCues(''), []);
});

test('phases are checked by code: one per cue, each from the closed list', () => {
  const cues = splitCues(INCLINE);
  assert.deepEqual(normalizePhases(cues, ['setup', 'setup', 'lower', 'lift']), ['setup', 'setup', 'lower', 'lift']);
  assert.deepEqual(normalizePhases(cues, ['Setup', ' SETUP', 'lower', 'lift']), ['setup', 'setup', 'lower', 'lift']);
  assert.equal(normalizePhases(cues, ['setup', 'lower', 'lift']), null, 'one short');
  assert.equal(normalizePhases(cues, ['setup', 'setup', 'eccentric', 'lift']), null, 'outside the list');
  assert.equal(normalizePhases(cues, 'setup'), null);
});

test('a hold has no halves: a stretch may only take set-up and throughout', () => {
  const cues = ['Lie on your back', 'Pull the thigh toward your chest'];
  assert.equal(normalizePhases(cues, ['setup', 'lower'], { hold: true }), null);
  assert.deepEqual(normalizePhases(cues, ['setup', 'throughout'], { hold: true }), ['setup', 'throughout']);
  assert.equal(isHold({ trackingType: 'bodyweight_time' }), true);
  assert.equal(isHold({ muscleGroup: 'Mobility', trackingType: 'bodyweight_reps' }), true);
  assert.equal(isHold({ muscleGroup: 'Chest', trackingType: 'weight_reps' }), false);
  assert.match(buildPhasePrompt([{ id: 'g', name: 'Figure-Four Glute Stretch', trackingType: 'bodyweight_time', research: { cues: 'Lie down · Pull the thigh in' } }]), /id "g": Figure-Four Glute Stretch \(HOLD\)/);
});

test('phases belong to the wording they were written for, never to new research', () => {
  const research = { cues: INCLINE, cuePhases: { for: INCLINE, phases: ['setup', 'setup', 'lower', 'lift'] } };
  assert.deepEqual(phasesFor(research, INCLINE), ['setup', 'setup', 'lower', 'lift']);
  const newer = INCLINE.replace('30 degrees', '30-45 degrees');
  assert.equal(phasesFor({ ...research, cues: newer }, newer), null);
});

test('a pass asks only about lifts whose current cues were never marked, nor tried', () => {
  const lib = [
    { id: 'a', name: 'A', research: { cues: INCLINE } },
    { id: 'b', name: 'B', research: { cues: INCLINE, cuePhases: { for: INCLINE, phases: ['setup', 'setup', 'lower', 'lift'] } } },
    { id: 'c', name: 'C', research: { cues: 'one cue only' } },
    { id: 'd', name: 'D' },
    { id: 'e', name: 'E', research: { cues: INCLINE } },
  ];
  assert.deepEqual(needingPhases(lib, { e: INCLINE }).map((e) => e.id), ['a']);
  assert.deepEqual(needingPhases(lib, { e: 'older wording' }).map((e) => e.id), ['a', 'e']);
  const prompt = buildPhasePrompt([lib[0]]);
  assert.match(prompt, /id "a": A\n  1\. Set the bench at about 30 degrees\n  2\./);
  assert.deepEqual(parsePhaseAnswer('sure: {"a": ["setup"]} done'), { a: ['setup'] });
  assert.deepEqual(parsePhaseAnswer('no json'), {});
});

test('the pass writes checked phases in one go, files one record, and its Undo puts the library back', async () => {
  const { addCustomExercise, loadExerciseLibrary, applyExerciseResearch } = await import('../lib/exercises.js');
  await addCustomExercise(VAULT, 'Incline Barbell Bench Press', 'Chest', 'weight_reps');
  await addCustomExercise(VAULT, 'Machine Chest Press', 'Chest', 'weight_reps');
  let { exercises } = await loadExerciseLibrary(VAULT);
  const inc = exercises.find((e) => /incline/i.test(e.name));
  const mcp = exercises.find((e) => /machine chest/i.test(e.name));
  await applyExerciseResearch(VAULT, { updates: [
    { id: inc.id, research: { at: '2026-10-10T00:00:00Z', cues: INCLINE } },
    { id: mcp.id, research: { at: '2026-10-10T00:00:00Z', cues: 'Seat at mid-chest · Press until nearly straight' } },
  ] });
  const asked = [];
  const out = await phasePass(VAULT, { run: async (p) => { asked.push(p); return JSON.stringify({ [inc.id]: ['setup', 'setup', 'lower', 'lift'], [mcp.id]: ['setup', 'press'] }); } });
  assert.equal(asked.length, 2, 'the refused lift is asked once more, and only once');
  assert.doesNotMatch(asked[1], /Incline/);
  assert.equal(out.written, 1);
  assert.match(out.notes.join(' '), /Machine Chest Press: no usable phases/);
  ({ exercises } = await loadExerciseLibrary(VAULT));
  const after1 = exercises.find((e) => e.id === inc.id);
  assert.deepEqual(after1.research.cuePhases, { for: INCLINE, phases: ['setup', 'setup', 'lower', 'lift'] });
  assert.equal(after1.research.cues, INCLINE, 'the research itself is untouched');
  // tried once for this wording: the next pass asks nothing
  const again = await phasePass(VAULT, { run: async () => { throw new Error('should not be asked'); } });
  assert.equal(again.skipped, true);
  // the Undo of the filed record puts the record back exactly
  const { getRecord } = await import('../lib/inboxStore.js');
  const rec = await getRecord(out.recordId);
  assert.equal(rec.kind, 'exercise-research');
  assert.equal(rec.status, 'filed');
  const { undoResearch } = await import('../lib/exerciseResearch.js');
  await undoResearch(VAULT, rec.undoData);
  ({ exercises } = await loadExerciseLibrary(VAULT));
  assert.equal(exercises.find((e) => e.id === inc.id).research.cuePhases, undefined);
});

test('new research writes its phases with its cues, checked the same way', () => {
  const n = normalizeEntry({ cues: INCLINE, cuePhases: ['setup', 'setup', 'lower', 'lift'], primary: ['chest-upper'] }, { now: new Date('2026-12-16') });
  assert.deepEqual(n.research.cuePhases, { for: INCLINE, phases: ['setup', 'setup', 'lower', 'lift'] });
  const bad = normalizeEntry({ cues: INCLINE, cuePhases: ['setup'] }, { now: new Date('2026-12-16') });
  assert.equal(bad.research.cuePhases, undefined);
  // a timed stretch is a hold: research that gives it a lowering half is refused
  const STRETCH = 'Lie on your back, ankle across the knee · Pull the bottom thigh toward your chest';
  const held = normalizeEntry({ cues: STRETCH, cuePhases: ['setup', 'lower'], trackingType: 'bodyweight_time' }, { now: new Date('2026-12-16') });
  assert.equal(held.research.cuePhases, undefined);
  const heldOk = normalizeEntry({ cues: STRETCH, cuePhases: ['setup', 'throughout'], trackingType: 'bodyweight_time' }, { now: new Date('2026-12-16') });
  assert.deepEqual(heldOk.research.cuePhases.phases, ['setup', 'throughout']);
  assert.match(buildResearchPrompt({ targets: [{ id: 'x', name: 'X' }] }), /cuePhases: one per cue, in the same order/);
});

test('the form check asks exactly what it asked before; the page reads the same list as fault and fix', () => {
  const all = [rubricFor('a lift with no family'), ...RUBRICS];
  for (const r of all) {
    assert.equal(r.points.length, r.checks.length, r.key);
    r.checks.forEach((c, i) => {
      assert.equal(r.points[i], c.ask);
      assert.ok(c.fault.length > 8 && c.fix.length > 6, `${r.key} ${i}`);
    });
  }
  // the questions, unchanged: the bench list as it read before 139
  assert.deepEqual(rubricFor('Incline Barbell Bench Press').points, [
    'Touch point — does the bar meet the same spot on the chest each rep?',
    'Bar path — a slight J back over the shoulders, or straight up and forward?',
    'Elbows — tucked toward the ribs on the way down, or flared straight out toward the ears?',
    'Contact — do the shoulder blades stay set and the feet stay planted?',
    'Lockout — full extension without the bar drifting toward the face?',
    'Bounce — does the bar rest on the chest, or bounce off it?',
  ]);
  const prompt = buildFormPrompt({ exerciseName: 'Bench', rubric: rubricFor('Bench Press'), frames: ['f.jpg'], probe: { seconds: 1, fps: 60, width: 1, height: 1 } });
  assert.match(prompt, /1\. Touch point — does the bar meet the same spot on the chest each rep\?\n2\. Bar path/);
  // the approved mockup's six pairs, word for word
  assert.deepEqual(mistakesFor('Incline Barbell Bench Press'), {
    key: 'bench',
    pairs: [
      { fault: 'The bar meets a different spot on your chest each rep', fix: 'The same spot, every rep' },
      { fault: 'The bar drifts forward, toward your feet', fix: 'A slight J, back over your shoulders' },
      { fault: 'Elbows flare straight out toward your ears', fix: 'Tucked toward your ribs on the way down' },
      { fault: 'Shoulder blades come loose, or your feet move', fix: 'Blades set and feet planted the whole set' },
      { fault: 'Stopping short, or the bar drifting toward your face', fix: 'Full extension at the top' },
      { fault: 'The bar bounces off your chest', fix: 'Let it rest on your chest, then press' },
    ],
    source: "The form check's bench list: the six points it marks your film on.",
  });
  assert.equal(mistakesFor('Cable Lateral Raise').key, 'generic');
  assert.match(mistakesFor('Cable Lateral Raise').source, /general list: the five points/);
});

test('the incline bench draws as the mockup: two set-up steps, Lowering and Press, Press lit while the figure presses', () => {
  const v = stepsView({ pattern: 'press-horizontal', name: 'Incline Barbell Bench Press',
    steps: splitCues(INCLINE).map((text, i) => ({ text, phase: ['setup', 'setup', 'lower', 'lift'][i] })) });
  assert.equal(v.lights, true);
  assert.deepEqual(v.groups.map((g) => g.label), ['Before the first rep', 'Every rep']);
  assert.deepEqual(v.groups[0].items.map((i) => [i.n, i.tag, i.half]), [[1, null, null], [2, null, null]]);
  assert.deepEqual(v.groups[1].items.map((i) => [i.n, i.tag, i.half]), [[3, 'Lowering', 'second'], [4, 'Press', 'first']]);
});

test('a stretch reads as a hold: no "Every rep", no tag repeating its heading, nothing lit', () => {
  const v = stepsView({ steps: [{ text: 'Lie on your back', phase: 'setup' }, { text: 'Pull the thigh in', phase: 'throughout' }, { text: 'Breathe slowly', phase: 'throughout' }], pattern: null, name: 'Figure-Four Glute Stretch' });
  assert.deepEqual(v.groups.map((g) => g.label), ['Before you start', 'Throughout']);
  assert.deepEqual(v.groups.flatMap((g) => g.items.map((i) => i.tag)), [null, null, null]);
  assert.equal(v.lights, false);
  // a lift with one throughout rule keeps the rep words and its tag
  const lift = stepsView({ steps: [{ text: 'Elbows still', phase: 'throughout' }, { text: 'Curl up', phase: 'lift' }, { text: 'Lower slowly', phase: 'lower' }], pattern: 'curl', name: 'Cable Bicep Curl' });
  assert.deepEqual(lift.groups.map((g) => g.label), ['Every rep']);
  assert.equal(lift.groups[0].items[0].tag, 'Throughout');
});

test('every pattern knows which half is the lift; a still figure lights nothing; unmarked cues stay one plain list', () => {
  for (const p of PATTERN_IDS) {
    assert.ok(['first', 'second'].includes(liftHalf(p, 'x')), p);
    assert.ok(tagFor('lift', p, 'x'), p);
  }
  assert.equal(liftHalf('curl'), 'first');
  assert.equal(liftHalf('pulldown'), 'second');
  assert.equal(liftHalf('squat'), 'second');
  assert.equal(liftHalf('fly', 'Pec Deck Machine'), 'first');
  assert.equal(liftHalf('fly', 'Reverse Pec Deck'), 'second', 'a reverse fly works the other way');
  assert.equal(tagFor('lift', 'fly', 'Reverse Pec Deck'), 'Sweep out');
  assert.equal(tagFor('lower', 'pulldown'), 'Return');
  assert.equal(tagFor('throughout', 'curl'), 'Throughout');
  const still = stepsView({ pattern: null, name: 'Adductor Machine', steps: [{ text: 'Sit tall', phase: 'setup' }, { text: 'Squeeze', phase: 'lift' }] });
  assert.equal(still.lights, false);
  assert.equal(still.groups[1].items[0].tag, 'Lift');
  const plain = stepsView({ pattern: 'curl', steps: [{ text: 'Elbows still', phase: null }, { text: 'Curl', phase: null }] });
  assert.equal(plain.phased, false);
  assert.equal(plain.groups.length, 1);
  assert.equal(plain.groups[0].label, null);
  assert.equal(stepsView({ steps: [] }), null);
});

test('the card draws the steps and the mistakes, and keeps the old line only when there are no steps', () => {
  const src = readFileSync(new URL('../../src/VoicePanels.jsx', import.meta.url), 'utf8');
  assert.match(src, /<HowToDoIt view=\{steps\}/);
  assert.match(src, /<CommonMistakes m=\{d\.mistakes\} \/>/);
  assert.match(src, /lockToFigure\(figureRef\.current, stepsRef\.current\)/);
  const css = readFileSync(new URL('../../src/index.css', import.meta.url), 'utf8');
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\n {2}\.nv-steps\.live \.st\.a \.node \{ animation: nvStNodeA 5\.2s linear infinite; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.nv-steps \.gl em \{ display: none; \} \}/);
});

test('the panel hands the card its steps with their phases, and the mistakes', async () => {
  const src = readFileSync(new URL('../lib/panels.js', import.meta.url), 'utf8');
  assert.match(src, /const phases = !ex\.cues && r\?\.cues \? phasesFor\(r, r\.cues\) : null;/);
  assert.match(src, /mistakes: mistakesFor\(ex\.name\),/);
  // tidy: the state file the pass keeps lives in this test's data dir
  assert.ok(JSON.parse(await readFile(path.join(process.env.NOVA_DATA_DIR, 'cue-phases.json'), 'utf8')).tried);
});
