import { readFile } from 'node:fs/promises';
// A WORKOUT FROM THE WRIST (mockup 149). The stakes: this app has lost his sets
// before, and now two devices write one workout. Nothing either of them logged may
// be put back, dropped or filed twice.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-wt-data-'));
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = await mkdtemp(path.join(tmpdir(), 'nova-wt-'));

import test from 'node:test';
import assert from 'node:assert/strict';
import { RECIPE_FILE } from './fixtures.js';
import { mergeWatch, applySetOp, applyPauseOp } from '../../src/sessionMerge.js';
import { liftTitle, liftTitles } from '../../src/liftTitle.js';
import { MUSCLE_HEX } from '../../src/muscleHue.js';
import { figureFor, FIGURES } from '../../src/watchFigures.js';
import { PATTERNS } from '../../src/exercise3d.js';

await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });
await writeFile(path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md'), RECIPE_FILE);
const { addCustomExercise, loadExerciseLibrary } = await import('../lib/exercises.js');
const { createRoutine, setScheduleDay } = await import('../lib/workouts.js');
const { completeSession, loadSessions } = await import('../lib/workoutSessions.js');
const { saveSessionDraft, getSessionDraft, clearSessionDraft, lastFinish, getDiscardedDraft } = await import('../lib/sessionDraft.js');
const { buildWristTrain, beginOnWrist, setOnWrist, finishOnWrist, pauseOnWrist, dayFor, recordsForWrist } = await import('../lib/wristTrain.js');
const { addCarryover, listCarryovers } = await import('../lib/workoutCarryover.js');

test.after(async () => { await rm(vault, { recursive: true, force: true }); await rm(process.env.NOVA_DATA_DIR, { recursive: true, force: true }); });

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const now = new Date(), today = DAYS[now.getDay()];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const row = await addCustomExercise(vault, 'Lying T Bar Close Grip Row', 'Back', 'weight_reps');
const curl = await addCustomExercise(vault, 'Alternate Incline Dumbbell Curl', 'Biceps', 'weight_reps');
const face = await addCustomExercise(vault, 'Face Pull Test', 'Shoulders', 'weight_reps');
const { exercises } = await loadExerciseLibrary(vault);
const pull = await createRoutine(vault, exercises, 'Pull', [{ exerciseId: row.id, targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 }, { exerciseId: curl.id, targetSets: 2, targetRepsLow: 8, targetRepsHigh: 12 }]);
await setScheduleDay(vault, exercises, today, pull.id);
const finish = async (v, body) => ({ session: await completeSession(v, body), prs: [] }); // no debrief, no messages
const deps = { finish };

test('what today asks for: the session, prefilled, in words short enough for a wrist', async () => {
  const t = await buildWristTrain(vault);
  assert.deepEqual([t.state, t.live, t.plan.name, t.plan.routineId, t.plan.line], ['planned', null, 'Pull', pull.id, '2 lifts, 4 sets, 20 min']);
  assert.deepEqual([t.plan.lifts[0].short, t.plan.lifts[0].target, t.plan.lifts[0].rest, t.plan.lifts[0].sets.length], ['T Bar Row', '2 × 6–12', 90, 2]);
});

test('begin, log, take back, finish: one workout, the phone sees each set, and it files once', async () => {
  const at = Date.now();
  const b = await beginOnWrist(vault, { routineId: pull.id, startedAt: at });
  assert.equal(b.live.lifts.length, 2);
  // begun twice (a retry, or Begin on the phone too): the same workout
  assert.equal((await beginOnWrist(vault, { routineId: pull.id, startedAt: at + 1000 })).live.startedAt, at);
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 60, reps: 12 });
  // the phone, still holding the copy from before that set, sends all of it
  const phone = structuredClone((await getSessionDraft()).workoutSession);
  delete phone.exercises[0].sets[0].w; phone.exercises[0].sets[0].done = false; phone.exercises[1].sets[0] = { weight: 15, reps: 9, done: true };
  const r = await saveSessionDraft({ workoutSession: phone });
  assert.deepEqual([r.workoutSession.exercises[0].sets[0].done, r.workoutSession.exercises[0].sets[0].weight, r.workoutSession.exercises[1].sets[0].done], [true, 60, true], 'both devices keep what they logged');
  // now it has seen it, so un-ticking it on the phone is his word
  const after = structuredClone(r.workoutSession); after.exercises[0].sets[0].done = false;
  assert.equal((await saveSessionDraft({ workoutSession: after })).workoutSession, undefined);
  assert.equal((await getSessionDraft()).workoutSession.exercises[0].sets[0].done, false);
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 62.5, reps: 10 });
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, weight: 62.5, reps: 9 });
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, done: false });

  const f = await finishOnWrist(vault, { startedAt: at }, { deps });
  assert.deepEqual([f.saved, f.sets, f.missed], [true, 2, 0]);
  assert.equal((await finishOnWrist(vault, { startedAt: at }, { deps })).already, true, 'finished again: said, not filed');
  const saved = (await loadSessions(vault)).filter((s) => s.routineId === pull.id);
  assert.equal(saved.length, 1);
  assert.deepEqual(saved[0].exercises.map((e) => e.sets.map((x) => `${x.weight}x${x.reps}`)), [['62.5x10'], ['15x9']]);
  assert.equal(await getSessionDraft(), null);
  assert.equal(await getDiscardedDraft(), null, 'a finish is never offered back as a discard');
  // the phone's copy, still open, cannot bring it back, and is told how it ended
  const late = await saveSessionDraft({ workoutSession: r.workoutSession });
  assert.deepEqual([late.saved, late.ended.by, late.ended.ticked, late.ended.sessionId], [false, 'watch', 2, saved[0].id]);
  await clearSessionDraft({ reason: 'finished' }); // the phone puts its copy down
  assert.equal((await lastFinish()).startedAt, at);
  const t = await buildWristTrain(vault);
  assert.deepEqual([t.state, t.done.name, t.done.sets, t.ended.startedAt], ['done', 'Pull', 2, at]);
  // a set lifted with no signal, arriving after the finish, joins the saved workout once
  assert.equal((await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, weight: 62.5, reps: 8 })).late, true);
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, weight: 62.5, reps: 8 });
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 99, reps: 9 });
  assert.deepEqual((await loadSessions(vault)).find((s) => s.id === saved[0].id).exercises[0].sets.map((x) => `${x.weight}x${x.reps}`), ['62.5x10', '62.5x8']);
});

test('another workout with sets in it is never written over from the wrist', async () => {
  await assert.rejects(setOnWrist(vault, { startedAt: 12, exerciseId: row.id, set: 0 }), /not open any more/);
  await saveSessionDraft({ workoutSession: { routineId: 'x', routineName: 'Push', startedAt: 5, exercises: [{ exerciseId: 'b', name: 'Bench', sets: [{ weight: 60, reps: 8, done: true }] }] } });
  await assert.rejects(beginOnWrist(vault, { routineId: pull.id, startedAt: Date.now() }), /Push is still open with 1 set logged/);
  await clearSessionDraft();
  await assert.rejects(beginOnWrist(vault, { routineId: pull.id, startedAt: Date.now() - 9 * 86400_000 }), /start time/);
});

test('a make-up begun on the wrist is cleared by finishing it, and nothing ticked is refused', async () => {
  const c = await addCarryover({ forDate: iso(now), sourceRoutineName: 'Upper', exercises: [{ exerciseId: face.id, name: 'Face Pull Test', targetSets: 2, targetRepsLow: 10, targetRepsHigh: 12 }], plannedAs: 'day' });
  const t = await buildWristTrain(vault);
  assert.deepEqual([t.state, t.plan.name, t.plan.carryoverId], ['planned', 'Upper make-up', c.id]);
  const at = Date.now();
  await beginOnWrist(vault, { carryoverId: c.id, startedAt: at });
  await assert.rejects(finishOnWrist(vault, { startedAt: at }, { deps }), /Nothing is ticked/);
  await setOnWrist(vault, { startedAt: at, exerciseId: face.id, set: 0, weight: 15, reps: 12 });
  await finishOnWrist(vault, { startedAt: at }, { deps });
  assert.equal((await listCarryovers()).length, 0);
});

test('a finish kept with no signal is filed at the time it happened', async () => {
  const at = Date.now() - 5 * 3600_000, end = at + 3600_000;
  await beginOnWrist(vault, { routineId: pull.id, startedAt: at });
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 60, reps: 9, at: at + 60_000 });
  const f = await finishOnWrist(vault, { startedAt: at, endedAt: end }, { deps });
  assert.equal(f.minutes, 60);
  assert.ok((await loadSessions(vault)).some((s) => s.finishedAt === new Date(end).toISOString()));
});

test('a rest day says so and names what is next; a two-workout day offers the second', () => {
  const A = { id: 'a', name: 'Push', exercises: [] }, B = { id: 'b', name: 'Pull', exercises: [] };
  const base = { today: iso(now), routines: [A, B], schedule: { [DAYS[(now.getDay() + 1) % 7]]: 'b' }, sessions: [], dayPlans: [], carryovers: [] };
  const rest = dayFor(base, now); assert.deepEqual([rest.state, rest.next], ['rest', { name: 'Pull', when: 'Tomorrow' }]);
  const two = dayFor({ ...base, dayPlans: [{ date: iso(now), routineIds: ['a', 'b'] }], sessions: [{ date: iso(now), routineId: 'a', routineName: 'Push', finishedAt: 'x', exercises: [] }] }, now);
  assert.deepEqual([two.state, two.routine.name], ['planned', 'Pull']);
  // the day's workout saved without the one-lift make-up riding on it: still owed, on its own
  const owed = { id: 'c', forDate: iso(now), sourceRoutineName: 'Legs', exercises: [{ exerciseId: 'x', name: 'Calf' }] };
  const left = dayFor({ ...base, schedule: { [today]: 'a' }, carryovers: [owed], sessions: [{ date: iso(now), routineId: 'a', routineName: 'Push', finishedAt: 'x', exercises: [] }] }, now);
  assert.deepEqual([left.state, left.makeup?.id, left.done.name], ['planned', 'c', 'Push']);
  assert.equal(dayFor({ ...base, schedule: { [today]: 'a' }, carryovers: [owed] }, now).makeup, null, 'before it, it rides along');
});

test('the merge: an older edit never undoes a newer one, and the same lift twice stays two', () => {
  const s = { startedAt: 1, exercises: [{ exerciseId: 'a', sets: [{ weight: 1, reps: 1 }] }, { exerciseId: 'a', sets: [{ weight: 2, reps: 2 }] }] };
  const w = applySetOp(s, { exerciseId: 'a', turn: 1, set: 0, weight: 5, reps: 5, at: 100 });
  assert.deepEqual([w.exercises[0].sets[0].done, w.exercises[1].sets[0].weight], [undefined, 5]);
  assert.equal(applySetOp(w, { exerciseId: 'a', turn: 1, set: 0, weight: 9, at: 50 }), w);
  assert.equal(mergeWatch(s, w).exercises[1].sets[0].w, 100); assert.equal(mergeWatch(w, s), w); assert.equal(mergeWatch({ ...s, startedAt: 2 }, w).startedAt, 2);
  assert.throws(() => applySetOp(s, { exerciseId: 'zz', set: 0 }), /not in this workout/);
  // he removed the lift on the phone: the wrist's set has nowhere to go and brings nothing back
  assert.equal(mergeWatch({ ...s, exercises: [s.exercises[0]] }, w).exercises.length, 1);
});

test('short names keep the words that make it another lift', () => {
  assert.deepEqual(['Alternate Incline Dumbbell Curl', 'Single-Arm Lat Pulldown', 'Triceps Pushdown - Straight Bar Attachment', 'Cable Hammer Curls'].map((n) => liftTitle(n)), ['Incline Curl', 'Single-Arm Lat Pulldown', 'Triceps Pushdown', 'Hammer Curls']);
  assert.deepEqual(liftTitles(['Seated Calf Raise', 'Standing Calf Raise']), ['Seated Calf Raise', 'Standing Calf Raise']);
});

test('how a set felt: said after it is logged, it joins that set, and a blank stays blank', async () => {
  await clearSessionDraft({ reason: 'discarded', by: 'test' }).catch(() => {});
  const at = Date.now();
  await beginOnWrist(vault, { routineId: pull.id, startedAt: at });
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 60, reps: 12 });
  const r = await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 60, reps: 12, left: 0, effort: 9.5 });
  assert.deepEqual([r.live.lifts[0].sets[0].left, r.live.lifts[0].sets[0].effort], [0, 9.5], 'none left is an answer, not a blank');
  const two = await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, weight: 60, reps: 10 });
  assert.ok(!('left' in two.live.lifts[0].sets[1]) && !('effort' in two.live.lifts[0].sets[1]), 'nothing is guessed');
  const kept = (await getSessionDraft()).workoutSession.exercises[0].sets[0];
  assert.deepEqual([kept.rir, kept.rpe], [0, 9.5], 'under the names the phone uses');
  for (const bad of [{ left: 7 }, { left: -1 }, { effort: 0 }, { effort: 11 }, { left: 'x' }]) await assert.rejects(setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, ...bad }), /do not make sense/);
  await finishOnWrist(vault, { startedAt: at }, { deps });
  const saved = async () => (await loadSessions(vault)).find((s) => s.clientKey?.endsWith(`-${at}`)).exercises[0].sets;
  assert.deepEqual([(await saved())[0].rir, (await saved())[0].rpe, (await saved())[1].rir], [0, 9.5, undefined]);
  // kept on the watch with no signal, and sent after the phone finished it
  assert.equal((await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 1, weight: 60, reps: 10, left: 2, effort: 8 })).late, true);
  assert.deepEqual([(await saved())[1].rir, (await saved())[1].rpe, (await saved()).length], [2, 8, 2]);
  await setOnWrist(vault, { startedAt: at, exerciseId: row.id, set: 0, weight: 60, reps: 12, left: 4, effort: 6 });
  assert.deepEqual([(await saved())[0].rir, (await saved())[0].rpe], [0, 9.5], 'what the record already says is not written over');
});

test('a lift gets the picture of its own movement, or none', () => {
  assert.equal(figureFor('Wide-Grip Lat Pulldown', 'Lats'), 'pulldown_lats');
  assert.equal(figureFor('EZ-Bar Reverse Curl', 'Forearms'), 'curl_forearms');
  assert.equal(figureFor('Cat-Cow', 'Mobility'), null);
  assert.equal(figureFor('Nordic Hamstring Curl', 'Hamstrings')?.startsWith('curl') ?? false, false, 'never an arm curl for a leg lift');
  for (const p of Object.keys(FIGURES)) assert.ok(PATTERNS[p], p);
});

test('a pause on the wrist pauses the phone, and the phone\'s next upload does not undo it', async () => {
  const s = { startedAt: 1, exercises: [{ exerciseId: 'a', sets: [{ weight: 1, reps: 1, done: true }, { weight: 1, reps: 1, done: false }] }] };
  const p = applyPauseOp(s, { paused: true, at: 1000 });
  assert.equal(mergeWatch(s, p).pausedAt, 1000, 'the phone has not seen it, so it takes it');
  const on = applyPauseOp(p, { paused: false, at: 4000 });
  assert.deepEqual([on.pausedAt, on.pausedMs], [undefined, 3000]);
  assert.equal(mergeWatch(p, on).pausedAt, undefined);
  const phoneOn = { ...p, pausedAt: undefined, pausedMs: 500 };
  assert.equal(mergeWatch(phoneOn, p), phoneOn, 'the phone saw the pause and carried on: its later word stands');
  assert.equal(applyPauseOp(on, { paused: true, at: 2000 }), on, 'an older tap arriving late changes nothing');
  assert.equal(applySetOp(p, { exerciseId: 'a', set: 0, rir: 2, at: 2000 }).pausedAt, 1000, 'saying how a set felt does not start the clock');
  assert.equal(applySetOp(p, { exerciseId: 'a', set: 1, at: 2000 }).pausedAt, undefined, 'a new set does');
  await clearSessionDraft({ reason: 'discarded', by: 'test' }).catch(() => {});
  const at = Date.now() - 60_000;
  await beginOnWrist(vault, { routineId: pull.id, startedAt: at });
  assert.equal((await pauseOnWrist(vault, { startedAt: at, paused: true })).live.paused, true);
  assert.equal((await pauseOnWrist(vault, { startedAt: at, paused: false })).live.paused, undefined);
  await assert.rejects(pauseOnWrist(vault, { startedAt: 5, paused: true }), /open now/);
  await assert.rejects(pauseOnWrist(vault, { startedAt: at }), /Pause, or carry on/);
  await clearSessionDraft({ reason: 'discarded', by: 'test' });
});

test('the watch colours each muscle as Train does', async () => {
  const swift = await readFile(new URL('../../watch/Shared/Muscles.swift', import.meta.url), 'utf8');
  const there = Object.fromEntries([...swift.matchAll(/"([^"]+)": RGB\(0x([0-9a-f]{6})\)/g)].map((m) => [m[1], `#${m[2]}`]));
  assert.deepEqual(there, MUSCLE_HEX);
});

test('a personal best reaches the wrist: the number to beat, then the moment the phone would play', async () => {
  const press = await addCustomExercise(vault, 'Cable Pulldown Test', 'Back', 'weight_reps');
  const lib = (await loadExerciseLibrary(vault)).exercises;
  const best = await createRoutine(vault, lib, 'Bests', [{ exerciseId: press.id, targetSets: 1, targetRepsLow: 6, targetRepsHigh: 12 }]);
  const old = Date.now() - 9 * 86400_000;
  await completeSession(vault, { routineId: best.id, routineName: 'Bests', startedAt: old, finishedAt: old + 60_000, date: iso(new Date(old)), exercises: [{ exerciseId: press.id, name: 'Cable Pulldown Test', sets: [{ weight: 50, reps: 8, done: true }] }] });
  const { prsInSession } = await import('../lib/trainingAnalytics.js');
  const real = async (v, body) => { const session = await completeSession(v, body); const all = await loadSessions(v); return { session, prs: prsInSession(all, all.find((s) => s.id === session.id)) }; };
  const at = Date.now() + 1;
  const b = await beginOnWrist(vault, { routineId: best.id, startedAt: at });
  assert.deepEqual(b.live.lifts[0].best, { weight: 50, e1rm: 63.3, history: [63.3] });
  // the answer to a set carries it too, or the watch would forget the number after one set
  assert.equal((await setOnWrist(vault, { startedAt: at, exerciseId: press.id, set: 0, weight: 55, reps: 8 })).live.lifts[0].best.weight, 50);
  const f = await finishOnWrist(vault, { startedAt: at }, { deps: { finish: real } });
  const [r] = f.records;
  assert.deepEqual([f.records.length, r.kind, r.value, r.previous, r.reps, r.moment], [1, 'weight', 55, 50, 8, 'stack']);
  assert.equal(r.plates[4], '55'); assert.equal(r.plates[4 - r.drop], '50');
  // finished on the phone instead: the watch learns the same records from how it ended
  assert.deepEqual((await buildWristTrain(vault)).ended.records.map((x) => [x.value, x.moment]), [[55, 'stack']]);
});

test('a first time has nothing to climb from, and the same number shown is no record', () => {
  const pr = (o) => ({ exerciseId: 'x', name: 'Barbell Bench Press', kind: 'weight', value: 60, reps: 5, previous: null, ...o });
  assert.deepEqual(recordsForWrist([pr({})]).map((r) => [r.moment, r.previous, r.old]), [['trophy', null, undefined]]);
  assert.deepEqual(recordsForWrist([pr({ previous: 57.5 })]).map((r) => [r.moment, r.side, r.sideLabel]), [['barbell', 1.25, '+1.25']]);
  assert.deepEqual(recordsForWrist([pr({ previous: 60 })]), []);
});
