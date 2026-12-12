// Coach progression engine — temp vault BEFORE imports (see healthData.test.js).
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const vault = await mkdtemp(path.join(tmpdir(), 'nova-coach-vault-'));
process.env.NOVA_VAULT_GRACE_MS = '0';
// its own data folder: computeProgressions reads the inbox for settled pain checks (13 Nov 2026)
process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-coach-data-'));

import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';

const { computeProgressions, WEIGHT_STEP_KG, normalizeQuickPlan, computeDeloadSignal } = await import('../lib/coach.js');

test.after(async () => {
  await rm(vault, { recursive: true, force: true });
});

const routines = [{
  id: 'push',
  exercises: [
    { exerciseId: 'bench', trackingType: 'weight_reps', targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 },
    { exerciseId: 'ohp', trackingType: 'weight_reps', targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 },
    { exerciseId: 'dips', trackingType: 'bodyweight_reps', targetSets: 3, targetRepsLow: 10, targetRepsHigh: 12 },
    { exerciseId: 'plank', trackingType: 'bodyweight_time', targetSets: 3, targetRepsLow: 45, targetRepsHigh: 60 },
  ],
}];

function session(date, exercises) {
  return matter.stringify('# Push\n', {
    type: 'workout-session', id: `s-${date}`, date, routineId: 'push', routineName: 'Push',
    finishedAt: `${date}T10:00:00.000Z`, exercises,
  });
}

test('progressions: earned after two topped-out sessions, withheld otherwise, typed by tracking', async () => {
  const dir = path.join(vault, 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });

  // bench: both sessions topped out (3 sets, all ≥ 10 reps) → +2.5kg
  // ohp: latest session has a set below target-high → no progression
  // dips: bodyweight, both topped out → +1 rep
  // plank: time-based → never suggested
  const sets = (weight, reps, n = 3) => Array.from({ length: n }, () => ({ weight, reps }));
  await writeFile(path.join(dir, '2026-07-10 push.md'), session('2026-07-10', [
    { exerciseId: 'bench', name: 'Bench Press', sets: sets(80, 10) },
    { exerciseId: 'ohp', name: 'Overhead Press', sets: sets(50, 10) },
    { exerciseId: 'dips', name: 'Dips', sets: sets(0, 12) },
    { exerciseId: 'plank', name: 'Plank', sets: sets(0, 60) },
  ]), 'utf8');
  await writeFile(path.join(dir, '2026-07-14 push.md'), session('2026-07-14', [
    { exerciseId: 'bench', name: 'Bench Press', sets: sets(80, 11) },
    { exerciseId: 'ohp', name: 'Overhead Press', sets: [...sets(50, 10, 2), { weight: 50, reps: 8 }] },
    { exerciseId: 'dips', name: 'Dips', sets: sets(0, 13) },
    { exerciseId: 'plank', name: 'Plank', sets: sets(0, 60) },
  ]), 'utf8');

  const prog = await computeProgressions(vault, routines);
  assert.deepEqual(Object.keys(prog).sort(), ['push:bench', 'push:dips']);
  assert.equal(prog['push:bench'].kind, 'weight');
  assert.equal(prog['push:bench'].delta, WEIGHT_STEP_KG);
  assert.match(prog['push:bench'].evidence, /at 80kg/);
  assert.deepEqual(prog['push:dips'], { kind: 'reps', delta: 1, evidence: prog['push:dips'].evidence });
  assert.match(prog['push:dips'].evidence, /topped 12 reps/);
});

test('quick-plan normalize: maps to library ids with last-weight prefill, ad-hoc for new movements', () => {
  const library = [
    { id: 'bench', name: 'Barbell Bench Press', muscleGroup: 'Chest', trackingType: 'weight_reps' },
    { id: 'row', name: 'Chest-Supported Dumbbell Row', muscleGroup: 'Back', trackingType: 'weight_reps' },
  ];
  const state = { bench: { lastSets: [{ weight: 80, reps: 8 }, { weight: 82.5, reps: 6 }] } };
  const plan = normalizeQuickPlan({
    name: '40-Minute Upper Pump',
    rationale: 'Fills the upper gap without stealing tomorrow’s legs.',
    exercises: [
      { name: 'barbell bench press', sets: 3, reps: 8, weightHint: '~80kg' }, // case-insensitive exact
      { name: 'Chest-Supported Row', sets: 3, reps: 12 }, // fuzzy contains
      { name: 'Hotel Band Pull-Apart', sets: 2, reps: 20 }, // genuinely new
    ],
  }, library, state);

  assert.equal(plan.exercises[0].exerciseId, 'bench');
  assert.equal(plan.exercises[0].sets[0].weight, 82.5, 'prefill = best logged weight');
  assert.equal(plan.exercises[0].sets[0].done, false);
  assert.equal(plan.exercises[1].exerciseId, 'row');
  assert.equal(plan.exercises[2].exerciseId, 'adhoc-hotel-band-pull-apart');
  assert.equal(plan.exercises[2].adhoc, true);
  assert.equal(plan.exercises[2].sets.length, 2);

  assert.throws(() => normalizeQuickPlan({ name: 'X', exercises: [] }, library), /incomplete/);
});

test('deload signal: a day\'s age is calendar days, across a daylight-saving change', () => {
  // 01:00 on 5 Oct 2026 in Melbourne, the first morning of AEDT: local
  // midnight minus local noon came out at x.46 for every day before the
  // switch and rounded a day short (the suite went red at this hour)
  const now = new Date(2026, 9, 5, 1, 0, 0);
  const iso = (daysAgo) => { const d = new Date(2026, 9, 5 - daysAgo, 12); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const day = (daysAgo, hrv) => ({ date: iso(daysAgo), hrv, sleepAsleepMinutes: 420 });
  // three steady baseline days just past the 3-day window, then a real drop
  const s = computeDeloadSignal([day(6, 90), day(5, 90), day(4, 90), day(3, 72), day(2, 72), day(1, 72), day(0, 72)], { now });
  assert.equal(s.advise, true);
  assert.match(s.reason, /HRV is down 20% on your baseline across the last 4 logged days/);
});

test('deload signal: date-aware — honest on thin/sparse data, fires on a real drop, quiet when steady', () => {
  // daysAgo → a dated health-day file; the signal must reason over CALENDAR
  // days, not file order (the sweep found sparse files masquerading as
  // "the last 3 days")
  const iso = (daysAgo) => {
    const d = new Date(); d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const day = (daysAgo, hrv, sleep = 420) => ({ date: iso(daysAgo), hrv, sleepAsleepMinutes: sleep });

  const thin = computeDeloadSignal([day(1, 80), day(2, 82)]);
  assert.equal(thin.advise, false);
  assert.match(thin.reason, /not enough recent recovery data/);

  const dropping = computeDeloadSignal([day(6, 90), day(5, 88), day(4, 91), day(3, 89), day(2, 75), day(1, 74), day(0, 73)]);
  assert.equal(dropping.advise, true);
  assert.match(dropping.reason, /HRV is down 1\d%/);

  const steady = computeDeloadSignal([day(6, 85), day(5, 86), day(4, 84), day(3, 85), day(2, 86), day(1, 85), day(0, 84)]);
  assert.equal(steady.advise, false);
  assert.match(steady.reason, /steady/);

  const sleepless = computeDeloadSignal([day(6, 85), day(5, 85), day(4, 85), day(3, 85), day(2, 85, 300), day(1, 85, 320), day(0, 85, 310)]);
  assert.equal(sleepless.advise, true);
  assert.match(sleepless.reason, /sleep/);

  // REGRESSION (the sweep's A5): seven files spanning five weeks — the three
  // newest are 12+ days old. File-order logic saw "a drop over the last 3
  // days"; date-aware logic must refuse rather than claim recency.
  const sparse = computeDeloadSignal([
    day(34, 90), day(30, 88), day(26, 91), day(22, 89), day(18, 75), day(15, 74), day(12, 73),
  ]);
  assert.equal(sparse.advise, false, 'stale files must not fire a "last 3 days" advisory');
  assert.match(sparse.reason, /not enough recent recovery data/);

  // gaps INSIDE the window are fine — 2 of the last 3 days present still reads
  const gappy = computeDeloadSignal([
    day(9, 90), day(8, 88), day(7, 91), day(6, 89), day(5, 90), day(3, 74), day(1, 73),
  ]);
  assert.equal(gappy.advise, true, 'two genuinely recent low days against a real baseline still advises');
});

test('progressions: a single session is never enough, and short set counts don\'t qualify', async () => {
  const dir = path.join(vault, 'Wiki/Health/Workouts');
  // squat appears in only one session; rows topped reps but only 2 of 3 sets
  await writeFile(path.join(dir, '2026-07-15 legs.md'), session('2026-07-15', [
    { exerciseId: 'squat', name: 'Squat', sets: [{ weight: 100, reps: 10 }, { weight: 100, reps: 10 }, { weight: 100, reps: 10 }] },
    { exerciseId: 'rows', name: 'Rows', sets: [{ weight: 60, reps: 12 }, { weight: 60, reps: 12 }] },
  ]), 'utf8');
  await writeFile(path.join(dir, '2026-07-11 legs.md'), session('2026-07-11', [
    { exerciseId: 'rows', name: 'Rows', sets: [{ weight: 60, reps: 12 }, { weight: 60, reps: 12 }] },
  ]), 'utf8');

  const legRoutines = [{
    id: 'legs',
    exercises: [
      { exerciseId: 'squat', trackingType: 'weight_reps', targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 },
      { exerciseId: 'rows', trackingType: 'weight_reps', targetSets: 3, targetRepsLow: 10, targetRepsHigh: 12 },
    ],
  }];
  const prog = await computeProgressions(vault, legRoutines);
  assert.equal(prog['legs:squat'], undefined, 'one session is not a trend');
  assert.equal(prog['legs:rows'], undefined, 'fewer sets than target does not top out');
});

test('skipped-exercise detection: real counts only, thin history stays quiet', async () => {
  const { detectSkippedExercises, skippedContext } = await import('../lib/coach.js');
  const routines = [{
    id: 'pull', name: 'Pull',
    exercises: [
      { exerciseId: 'row', name: 'Barbell Row' },
      { exerciseId: 'curl', name: 'Spider Curl' },
      { exerciseId: 'facepull', name: 'Face Pull' },
    ],
  }];
  const withSets = (id) => ({ exerciseId: id, sets: [{ weight: 20, reps: 10 }] });
  const sessions = [ // newest first
    { routineId: 'pull', date: '2026-07-28', exercises: [withSets('row'), withSets('facepull')] },
    { routineId: 'pull', date: '2026-07-21', exercises: [withSets('row')] },
    { routineId: 'pull', date: '2026-07-14', exercises: [withSets('row'), withSets('curl'), withSets('facepull')] },
    { routineId: 'push', date: '2026-07-27', exercises: [withSets('bench')] },
  ];

  const skipped = detectSkippedExercises(routines, sessions);
  const names = skipped.map((s) => s.name);
  assert.deepEqual(names, ['Spider Curl'], 'only the exercise missing twice is flagged');
  assert.equal(skipped[0].missed, 2);
  assert.equal(skipped[0].of, 3, 'counted against sessions of THAT routine only');
  assert.equal(skipped[0].lastDoneDate, '2026-07-14', 'says when it last actually happened');

  const ctx = skippedContext(skipped);
  assert.match(ctx, /Spider Curl in Pull — missing from 2 of the last 3 sessions \(last done 2026-07-14 — a real drop-off\)/);
  assert.match(ctx, /ask why/i);

  // one logged session is not a pattern
  assert.deepEqual(detectSkippedExercises(routines, sessions.slice(0, 1)), [], 'thin history claims nothing');
  assert.equal(skippedContext([]), '', 'nothing to say stays silent');
});

test('drop-offs rank above never-logged entries, which may just be new to the program', async () => {
  const { detectSkippedExercises, skippedContext } = await import('../lib/coach.js');
  const routines = [{ id: 'push', name: 'Push', exercises: [
    { exerciseId: 'new1', name: 'Face Pull' },
    { exerciseId: 'dropped', name: 'Dumbbell Bench Press' },
  ] }];
  const withSets = (id) => ({ exerciseId: id, sets: [{ weight: 20, reps: 10 }] });
  const sessions = [
    { routineId: 'push', date: '2026-07-28', exercises: [] },
    { routineId: 'push', date: '2026-07-21', exercises: [] },
    { routineId: 'push', date: '2026-07-14', exercises: [withSets('dropped')] },
  ];
  const skipped = detectSkippedExercises(routines, sessions);
  assert.equal(skipped[0].name, 'Dumbbell Bench Press', 'the real drop-off leads');
  const ctx = skippedContext(skipped);
  assert.match(ctx, /never logged at all — it may simply be newly added/);
  assert.match(ctx, /a real drop-off/);
});

test('outgrown: reps far past target stop earning +1 and flag a prescription change', async () => {
  const dir = path.join(vault, 'Wiki/Health/Workouts'); // the real sessions dir — mtime rescan picks these up
  await mkdir(dir, { recursive: true });
  // dips target 10-12: every set ≥ 14 (high+2) two sessions running → outgrown
  await writeFile(path.join(dir, '2026-08-10 push.md'), session('2026-08-10', [
    { exerciseId: 'dips', name: 'Dips', sets: [{ weight: 0, reps: 15 }, { weight: 0, reps: 14 }, { weight: 0, reps: 14 }] },
  ]));
  await writeFile(path.join(dir, '2026-08-13 push.md'), session('2026-08-13', [
    { exerciseId: 'dips', name: 'Dips', sets: [{ weight: 0, reps: 16 }, { weight: 0, reps: 15 }, { weight: 0, reps: 14 }] },
  ]));
  const prog = await computeProgressions(vault, routines);
  const dips = prog['push:dips'];
  assert.ok(dips, 'dips earns a signal');
  assert.equal(dips.kind, 'outgrown');
  assert.equal(dips.delta, 0, 'no more reps suggested');
  assert.match(dips.evidence, /no longer the stimulus/);
  // just past target but inside the margin → still an ordinary +1 rep.
  // NEW files with later dates: the session cache re-reads on dir-mtime
  // change (create), never on in-place rewrite — Nova only ever appends.
  await writeFile(path.join(dir, '2026-08-15 push.md'), session('2026-08-15', [
    { exerciseId: 'dips', name: 'Dips', sets: [{ weight: 0, reps: 12 }, { weight: 0, reps: 13 }, { weight: 0, reps: 12 }] },
  ]));
  await writeFile(path.join(dir, '2026-08-17 push.md'), session('2026-08-17', [
    { exerciseId: 'dips', name: 'Dips', sets: [{ weight: 0, reps: 13 }, { weight: 0, reps: 12 }, { weight: 0, reps: 12 }] },
  ]));
  const prog2 = await computeProgressions(vault, routines);
  assert.equal(prog2['push:dips']?.kind, 'reps');
  assert.equal(prog2['push:dips']?.delta, 1);
});

// ---------------------------------------------------------------------------
// EFFORT CALIBRATION (his scale). These paths shipped with no coverage at all,
// which is how a 9.5 cutoff came to hold 16/16 of his lifts unnoticed. The
// rule under test: effort alone never decides — the objective e1RM trend does,
// and effort only picks the prescription once the lift has stopped moving.
// ---------------------------------------------------------------------------

const effortRoutines = [{
  id: 'pull',
  exercises: [
    { exerciseId: 'row', trackingType: 'weight_reps', targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 },
  ],
}];

function pullSession(date, sets) {
  return matter.stringify('# Pull\n', {
    type: 'workout-session', id: `p-${date}`, date, routineId: 'pull', routineName: 'Pull',
    finishedAt: `${date}T10:00:00.000Z`,
    exercises: [{ exerciseId: 'row', name: 'Row', sets }],
  });
}

async function progFor(dirName, prev, now) {
  const dir = path.join(vault, dirName, 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, '2026-07-10 pull.md'), pullSession('2026-07-10', prev), 'utf8');
  await writeFile(path.join(dir, '2026-07-14 pull.md'), pullSession('2026-07-14', now), 'utf8');
  return computeProgressions(path.join(vault, dirName), effortRoutines);
}

test('effort: RPE 9 is his WORKING set — a climbing lift still earns load', async () => {
  // 60kg x10 -> 62.5kg x10, all at RPE 9. Under the old 9.5 cutoff this was
  // still allowed; under a naive "9 means grinding" reading it would be held.
  const prog = await progFor('rpe9-climbing',
    Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9 })),
    Array.from({ length: 3 }, () => ({ weight: 62.5, reps: 10, rpe: 9 })));
  assert.equal(prog['pull:row'].kind, 'weight', 'RPE 9 with a rising e1RM must not be held at quality');
  assert.equal(prog['pull:row'].delta, WEIGHT_STEP_KG);
});

test('effort: RPE 10 with a FLAT e1RM is a genuine sticking point → quality', async () => {
  const flat = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 10 }));
  const prog = await progFor('rpe10-flat', flat, flat);
  assert.equal(prog['pull:row'].kind, 'quality');
  assert.equal(prog['pull:row'].delta, 0);
  assert.match(prog['pull:row'].evidence, /est\. 1RM/);
  assert.ok(prog['pull:row'].focus, 'a quality prescription must carry a concrete focus');
});

test('effort: RPE 10 but still CLIMBING is not held — the work is moving', async () => {
  const prog = await progFor('rpe10-climbing',
    Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 10 })),
    Array.from({ length: 3 }, () => ({ weight: 65, reps: 10, rpe: 10 })));
  assert.notEqual(prog['pull:row']?.kind, 'quality', 'a lift at RPE 10 that is still adding load must not be held');
});

test('effort: trading reps for load never reads as a regression', async () => {
  // His real Wide-Grip Lat Pulldown: 73kg x8 -> 75kg x6. Volume-load scored
  // this 584 -> 450 and told him he had gone backwards and to check his sleep.
  const prog = await progFor('reps-for-load',
    Array.from({ length: 3 }, () => ({ weight: 73, reps: 8, rpe: 10 })),
    Array.from({ length: 3 }, () => ({ weight: 75, reps: 6, rpe: 10 })));
  const ev = prog['pull:row']?.evidence || '';
  assert.doesNotMatch(ev, /BACKWARDS/, 'adding weight at the cost of reps is progression, not regression');
});

test('effort: a real e1RM collapse asks about recovery, not tempo', async () => {
  const prog = await progFor('true-regression',
    Array.from({ length: 3 }, () => ({ weight: 80, reps: 10, rpe: 10 })),
    Array.from({ length: 3 }, () => ({ weight: 60, reps: 8, rpe: 10 })));
  assert.equal(prog['pull:row'].kind, 'quality');
  assert.match(prog['pull:row'].evidence, /BACKWARDS/);
  assert.match(prog['pull:row'].evidence, /recovery/i);
  assert.doesNotMatch(prog['pull:row'].evidence, /3s lowering/, 'a collapse is a recovery question, not a technique one');
});

// HIS OWN WORDS OUTRANK THE REP COUNT. He wrote that he was heaving a lateral
// raise up with body momentum; the engine could not see it and would have
// handed him +2.5kg on the strength of the reps.
test('a note reporting form breakdown HOLDS the load and quotes him', async () => {
  const dir = path.join(vault, 'note-form', 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });
  const sets = (w, r, n = 3) => Array.from({ length: n }, () => ({ weight: w, reps: r, rpe: 8 }));
  await writeFile(path.join(dir, '2026-07-10 pull.md'), pullSession('2026-07-10', sets(9.1, 12)), 'utf8');
  await writeFile(path.join(dir, '2026-07-14 pull.md'), matter.stringify('# Pull\n', {
    type: 'workout-session', id: 'p-2', date: '2026-07-14', routineId: 'pull', routineName: 'Pull',
    finishedAt: '2026-07-14T10:00:00.000Z',
    exercises: [{ exerciseId: 'row', name: 'Row', sets: sets(9.1, 12), note: 'struggling to move it without a nudge of body momentum' }],
  }), 'utf8');

  const prog = await computeProgressions(path.join(vault, 'note-form'), effortRoutines);
  const s = prog['pull:row'];
  assert.equal(s.kind, 'quality', 'topped-out reps at RPE 8 would otherwise have earned load');
  assert.equal(s.delta, 0);
  assert.match(s.evidence, /body momentum/, 'his sentence is the reason, not an inference');
  assert.match(s.evidence, /Holding/);
});

test('a note saying form was GOOD does not block progress', async () => {
  const dir = path.join(vault, 'note-good', 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });
  const sets = (w, r, n = 3) => Array.from({ length: n }, () => ({ weight: w, reps: r, rpe: 8 }));
  const mk = (date, note) => matter.stringify('# Pull\n', {
    type: 'workout-session', id: `g-${date}`, date, routineId: 'pull', routineName: 'Pull',
    finishedAt: `${date}T10:00:00.000Z`,
    exercises: [{ exerciseId: 'row', name: 'Row', sets: sets(60, 12), note }],
  });
  await writeFile(path.join(dir, '2026-07-10 pull.md'), mk('2026-07-10', 'form was good'), 'utf8');
  await writeFile(path.join(dir, '2026-07-14 pull.md'), mk('2026-07-14', 'clean reps, strict form'), 'utf8');

  const prog = await computeProgressions(path.join(vault, 'note-good'), effortRoutines);
  assert.notEqual(prog['pull:row']?.kind, 'quality', 'a positive form report must not read as a problem');
});

test('every suggestion carries his latest note for that lift', async () => {
  const dir = path.join(vault, 'note-carry', 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });
  const sets = (w, r, n = 3) => Array.from({ length: n }, () => ({ weight: w, reps: r, rpe: 8 }));
  const mk = (date, note) => matter.stringify('# Pull\n', {
    type: 'workout-session', id: `c-${date}`, date, routineId: 'pull', routineName: 'Pull',
    finishedAt: `${date}T10:00:00.000Z`,
    exercises: [{ exerciseId: 'row', name: 'Row', sets: sets(60, 12), ...(note ? { note } : {}) }],
  });
  await writeFile(path.join(dir, '2026-07-10 pull.md'), mk('2026-07-10', 'done first today'), 'utf8');
  await writeFile(path.join(dir, '2026-07-14 pull.md'), mk('2026-07-14'), 'utf8');

  const prog = await computeProgressions(path.join(vault, 'note-carry'), effortRoutines);
  assert.equal(prog['pull:row'].note, 'done first today', 'the number arrives beside what he said about the lift');
  assert.equal(prog['pull:row'].noteDate, '2026-07-10');
});

// ---- [01] plan 8: resting heart rate is the third overreach signal ----
test('deload: a resting heart rate 8%+ above baseline advises lighter; a smaller rise or thin RHR data does not', () => {
  const iso = (daysAgo) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const day = (daysAgo, hrv, rhr) => ({ date: iso(daysAgo), hrv, sleepAsleepMinutes: 420, restingHeartRate: rhr });
  // HRV steady, RHR up ~12% over the last three days
  const rising = computeDeloadSignal([day(7, 85, 56), day(6, 85, 55), day(5, 86, 57), day(4, 85, 56), day(3, 85, 63), day(2, 86, 62), day(1, 85, 64), day(0, 85, 63)]);
  assert.equal(rising.advise, true);
  assert.match(rising.reason, /resting heart rate is up 1\d%/);
  assert.match(rising.reason, /6[23] vs 56 bpm/);
  // a 4% rise is his day-to-day noise — no advisory
  const noise = computeDeloadSignal([day(7, 85, 56), day(6, 85, 55), day(5, 86, 57), day(4, 85, 56), day(3, 85, 58), day(2, 86, 58), day(1, 85, 59), day(0, 85, 58)]);
  assert.equal(noise.advise, false);
  // one recent RHR day is not a trend — the HRV verdict stands alone
  const thin = computeDeloadSignal([day(7, 85, 56), day(6, 85, 55), day(5, 86, 57), day(4, 85, 56), day(3, 85), day(2, 86), day(1, 85), day(0, 85, 70)]);
  assert.equal(thin.advise, false);
  assert.match(thin.reason, /steady/);
});

// ---- [01] plan 7: the auto receipt cannot double-file ----
test('auto receipt: write-then-flip; a failed flip after a successful write closes the record instead of leaving a re-fileable draft', async () => {
  const { settleAutoReceipt } = await import('../lib/coach.js');
  const record = { id: 'r1', status: 'pending' };
  // the write fails → nothing happened, the draft stays pending
  const a = await settleAutoReceipt(record, { file: async () => { throw new Error('journal locked'); }, update: async () => { throw new Error('should not be called'); } });
  assert.equal(a.filed, false);
  assert.equal(a.record.status, 'pending');
  // the happy path
  const patches = [];
  const b = await settleAutoReceipt(record, { file: async () => ({ destination: 'Journal — 2026-09-02 19:10 (training)', undo: { route: 'journal' } }), update: async (p) => { patches.push(p); return { ...record, ...p }; } });
  assert.equal(b.filed, true);
  assert.equal(b.record.status, 'filed');
  assert.equal(patches[0].undoData.route, 'journal');
  // the torn state: written, but the flip throws → 'error', never pending
  let calls = 0;
  const c = await settleAutoReceipt(record, {
    file: async () => ({ destination: 'Journal — 2026-09-02 19:10 (training)', undo: { route: 'journal' } }),
    update: async (p) => { calls++; if (p.status === 'filed') throw new Error('store hiccup'); return { ...record, ...p }; },
  });
  assert.equal(c.filed, true);
  assert.equal(c.torn, true);
  assert.equal(c.record.status, 'error', 'an approve later must find nothing to file');
  assert.match(c.record.error, /written .* but the receipt could not be marked filed — approving would write it twice/);
  assert.equal(calls, 2);
});

// ---- [01] plan 9: the morning card names an open injury ----
test('morning card: an open moderate/serious injury gets one line; niggles and resolved entries stay off the card', async () => {
  const { injuryLine } = await import('../lib/coachCadence.js');
  // 13 Nov 2026 ("old data" complaint): only a fresh entry, and the line says since when
  const now = new Date(2026, 10, 13, 8); // his local morning, whatever zone the suite runs in
  const at = { now };
  assert.equal(injuryLine([], at), null);
  assert.equal(injuryLine([{ area: 'left wrist', severity: 'niggle', startedAt: '2026-11-10' }], at), null, 'niggles are chat-only');
  assert.equal(injuryLine([{ area: 'right knee', severity: 'serious', startedAt: '2026-11-10', resolvedAt: '2026-11-12' }], at), null, 'resolved is resolved');
  assert.equal(injuryLine([{ area: 'right knee', severity: 'moderate', startedAt: '2026-11-03' }], at), 'Open injury on file: right knee (moderate, since Tue 3 Nov). Train around it.');
  assert.equal(injuryLine([{ area: 'right knee', severity: 'moderate', startedAt: '2026-11-12' }, { area: 'lower back', severity: 'serious', startedAt: '2026-11-13' }, { area: 'thumb', severity: 'niggle', startedAt: '2026-11-13' }], at),
    'Open injuries on file: right knee (moderate, since yesterday), lower back (serious, since today). Train around them.');
  assert.equal(injuryLine([{ area: 'right knee', severity: 'moderate', startedAt: '2026-09-01' }], at), null, 'an old entry nobody confirmed is asked about once, not repeated');
  assert.equal(injuryLine([{ id: 'k', area: 'right knee', severity: 'moderate', startedAt: '2026-09-01' }],
    { now, records: [{ kind: 'pain-check', injuryId: 'k', status: 'discarded', discardedAt: '2026-11-10T00:00:00Z' }] }),
  'Open injury on file: right knee (moderate, since Tue 1 Sep). Train around it.', 'his "not yet" keeps it current');
});

// ---- [01] plan 5: the quality path reaches RPE-tuned lifts ----
test('effort (autoregulated tune): grinding at RPE 10 with the work flat is held at quality, not silently skipped; headroom still earns the step', async () => {
  const { setTune } = await import('../lib/progressionTunes.js');
  const flat = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 10 }));
  const dir = path.join(vault, 'rpe-tuned-grind');
  await mkdir(path.join(dir, 'Wiki/Health/Workouts'), { recursive: true });
  await setTune(dir, { exerciseId: 'row', name: 'Row', model: 'rpe' });
  const prog = await progFor('rpe-tuned-grind', flat, flat);
  assert.equal(prog['pull:row'].kind, 'quality', 'an autoregulated lift at its ceiling with flat work gets the same hold-and-coach');
  assert.equal(prog['pull:row'].delta, 0);
  assert.match(prog['pull:row'].evidence, /autoregulated lift and the work is flat/);
  assert.ok(prog['pull:row'].focus);

  const dir2 = path.join(vault, 'rpe-tuned-headroom');
  await mkdir(path.join(dir2, 'Wiki/Health/Workouts'), { recursive: true });
  await setTune(dir2, { exerciseId: 'row', name: 'Row', model: 'rpe' });
  const easy = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 7 }));
  const prog2 = await progFor('rpe-tuned-headroom', easy, easy);
  assert.equal(prog2['pull:row'].kind, 'weight', 'RPE 7 at target still earns the step under the tune');
});

// ---- [03] plans 3 + 4: how long a fuel finding has been true, and the severity lift ----
test('consecutiveWeeklyRaises counts the weekly rhythm back from now; a fortnight of silence breaks it', async () => {
  const { consecutiveWeeklyRaises, liftSeverity } = await import('../lib/coachCadence.js');
  const now = Date.parse('2026-09-02T09:00:00Z');
  const daysAgo = (n) => new Date(now - n * 86_400_000).toISOString();
  assert.equal(consecutiveWeeklyRaises([], now), 0);
  assert.equal(consecutiveWeeklyRaises([daysAgo(1)], now), 1);
  assert.equal(consecutiveWeeklyRaises([daysAgo(1), daysAgo(8), daysAgo(15)], now), 3, 'three weekly raises');
  assert.equal(consecutiveWeeklyRaises([daysAgo(1), daysAgo(9), daysAgo(17)], now), 3, 'a raise every 8 days is still weekly');
  assert.equal(consecutiveWeeklyRaises([daysAgo(1), daysAgo(20)], now), 1, 'a two-week gap breaks the streak');
  assert.equal(consecutiveWeeklyRaises([daysAgo(10)], now), 0, 'nothing this week → no streak now');
  assert.equal(liftSeverity('medium'), 'high');
  assert.equal(liftSeverity('high'), 'high');
  assert.equal(liftSeverity('low'), 'medium');
  assert.equal(liftSeverity('odd'), 'odd');
});

// ---------------------------------------------------------------------------
// REPS LEFT COUNTS (13 Dec 2026, his answer: effort and reps left are two
// different things). Reps left is read as reps to failure in "is it moving?",
// opens the bank-a-rep gate at 2 or more, and is never claimed as headroom
// when he logged nothing left.
// ---------------------------------------------------------------------------

test('reps left: the same 7 reps with a rep more in the tank is moving, not a sticking point (his 21 and 29 Aug)', async () => {
  const prev = Array.from({ length: 3 }, () => ({ weight: 27.5, reps: 7, rpe: 9, rir: 0 }));
  const now = [{ weight: 27.5, reps: 7, rpe: 8, rir: 1 }, { weight: 27.5, reps: 7, rpe: 9, rir: 1 }, { weight: 27.5, reps: 7, rpe: 10, rir: 0 }];
  const prog = await progFor('left-moving', prev, now);
  assert.notEqual(prog['pull:row']?.kind, 'quality', 'flat reps with more left is a lift that is moving');
});

test('reps left: the same reps with less left is still held at effort 10, and the reason says reps left were counted', async () => {
  const prev = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 9.5, rir: 1 }));
  const now = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10, rir: 0 }));
  const prog = await progFor('left-less', prev, now);
  assert.equal(prog['pull:row'].kind, 'quality');
  assert.match(prog['pull:row'].evidence, /est\. 1RM counting reps left/);
  assert.match(prog['pull:row'].evidence, /^effort 10 on the top set/);
});

test('reps left: counted only when both sessions logged it', async () => {
  const prev = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10 }));
  const now = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10, rir: 1 }));
  const prog = await progFor('left-one-side', prev, now);
  assert.equal(prog['pull:row'].kind, 'quality', 'one logged session is never compared with one that was not');
  assert.doesNotMatch(prog['pull:row'].evidence, /counting reps left/);
});

test('reps left: nothing left on the hardest set is never called headroom', async () => {
  const sets = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9, rir: 0 }));
  const prog = await progFor('left-none-step', sets, sets);
  assert.equal(prog['pull:row'].kind, 'weight');
  assert.doesNotMatch(prog['pull:row'].evidence, /headroom|room for the step/);
  assert.match(prog['pull:row'].evidence, /effort 9, nothing left on the hardest set: the reps held twice running, so the load goes up/);
  assert.doesNotMatch(prog['pull:row'].evidence, /[—–]/, 'the new reason has no dash in it');
});

test('reps left: a rep or more left is room for the step, and 2 or more opens the bank-a-rep gate', async () => {
  const one = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9, rir: 1 }));
  const p1 = await progFor('left-one-step', one, one);
  assert.match(p1['pull:row'].evidence, /effort 9, 1 rep left on the hardest set: room for the step/);
  // effort 9.5 would bank a rep, but 2 left by his own count is room for load
  const roomy = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9.5, rir: 2 }));
  const p2 = await progFor('left-two-gate', roomy, roomy);
  assert.equal(p2['pull:row'].kind, 'weight');
  assert.match(p2['pull:row'].evidence, /2 reps left on the hardest set: room for the step/);
  // without reps left, effort 9.5 still banks a rep, as before
  const tight = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9.5 }));
  const p3 = await progFor('left-gate-shut', tight, tight);
  assert.equal(p3['pull:row'].kind, 'reps');
});

test('reps left (autoregulated tune): effort 8 with nothing left is no headroom; with a rep left it earns the step', async () => {
  const { setTune } = await import('../lib/progressionTunes.js');
  for (const name of ['rpe-tuned-left0', 'rpe-tuned-left1']) {
    await mkdir(path.join(vault, name, 'Wiki/Health/Workouts'), { recursive: true });
    await setTune(path.join(vault, name), { exerciseId: 'row', name: 'Row', model: 'rpe' });
  }
  const none = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 8, rir: 0 }));
  const p0 = await progFor('rpe-tuned-left0', none, none);
  assert.equal(p0['pull:row'], undefined, 'an 8 taken to nothing left does not earn the step');
  const one = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 8, rir: 1 }));
  const p1 = await progFor('rpe-tuned-left1', one, one);
  assert.equal(p1['pull:row'].kind, 'weight');
  assert.match(p1['pull:row'].evidence, /effort 8 with 1 rep left on the hardest set/);
});

// The server review (13 Dec): reps left came from whichever sets carried
// one, warm-ups included, so a warm-up's easy reps or an easier set could
// speak for the hardest set he left blank; half a rep turned a flat lift
// into a moving one; and a logged warm-up blocked the step for good.
test('reps left: a warm-up or an easier set never speaks for the hardest one', async () => {
  const warm = { weight: 40, reps: 10, rpe: 5, rir: 4, setType: 'warmup' };
  const hard = Array.from({ length: 3 }, () => ({ weight: 80, reps: 10, rpe: 9.5 }));
  const pw = await progFor('left-warmup', [warm, ...hard], [warm, ...hard]);
  assert.equal(pw['pull:row'].kind, 'reps', 'a warm-up says nothing about the working weight');
  assert.doesNotMatch(pw['pull:row'].evidence, /reps left/);
  const partial = [{ weight: 80, reps: 10, rpe: 9, rir: 2 }, { weight: 80, reps: 10, rpe: 9.5 }, { weight: 80, reps: 10, rpe: 9.5 }];
  const pp = await progFor('left-partial', partial, partial);
  assert.equal(pp['pull:row'].kind, 'reps', 'reps left count only when every working set carries one');
  assert.doesNotMatch(pp['pull:row'].evidence, /left on the hardest set/);
});

test('a logged warm-up does not block the step the working sets earned', async () => {
  const warm = { weight: 30, reps: 5, rpe: 4, setType: 'warmup' };
  const sets = Array.from({ length: 3 }, () => ({ weight: 60, reps: 10, rpe: 9 }));
  const p = await progFor('warmup-topped', [warm, ...sets], [warm, ...sets]);
  assert.equal(p['pull:row']?.kind, 'weight', 'three working sets at the top of the range, twice running');
  assert.equal(p['pull:row'].delta, WEIGHT_STEP_KG);
});

test('reps left: half a rep more in reserve does not turn a flat lift into a moving one', async () => {
  const prev = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10, rir: 0 }));
  const now = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10, rir: 0.5 }));
  const p = await progFor('left-half', prev, now);
  assert.equal(p['pull:row'].kind, 'quality', 'half a rep is a maybe, and a maybe is not progress');
  // a whole rep in reserve still is (the 21 and 29 Aug case above)
  const more = Array.from({ length: 3 }, () => ({ weight: 60, reps: 9, rpe: 10, rir: 1 }));
  const m = await progFor('left-whole', prev, more);
  assert.notEqual(m['pull:row']?.kind, 'quality');
});

test('reps left (autoregulated tune): read only when every working set logged it', async () => {
  const { setTune } = await import('../lib/progressionTunes.js');
  await mkdir(path.join(vault, 'rpe-tuned-partial', 'Wiki/Health/Workouts'), { recursive: true });
  await setTune(path.join(vault, 'rpe-tuned-partial'), { exerciseId: 'row', name: 'Row', model: 'rpe' });
  const sets = [{ weight: 60, reps: 10, rpe: 8, rir: 1 }, { weight: 60, reps: 10, rpe: 8 }, { weight: 60, reps: 10, rpe: 8 }];
  const p = await progFor('rpe-tuned-partial', sets, sets);
  assert.equal(p['pull:row'].kind, 'weight', 'the effort rule decides, as it did before reps left');
  assert.doesNotMatch(p['pull:row'].evidence, /left on the hardest set/, 'no claim from one set about the others');
});
