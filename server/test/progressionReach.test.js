// WHAT MOVES EACH LIFT UP (mockup 140). The reach is the progression rule run
// on what-if copies of his last session, never a second copy of the rule: the
// last test replays real sessions through computeProgressions and checks the
// reach called them. Temp data and vault, set before any import.
process.env.TZ = 'Australia/Brisbane';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-reach-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
process.env.NOVA_VAULT_GRACE_MS = '0';
await mkdir(process.env.NOVA_DATA_DIR, { recursive: true });

const { computeReach, REACH_RULE } = await import('../lib/progressionReach.js');
const { computeProgressions, WEIGHT_STEP_KG, READY_RPE, ROOM_LEFT } = await import('../lib/coach.js');
const { setTune } = await import('../lib/progressionTunes.js');

test.after(() => rm(root, { recursive: true, force: true }));

const NOW = new Date('2026-12-16T03:00:00Z');
const vaultOf = async () => { const v = await mkdtemp(path.join(root, 'vault-')); await mkdir(path.join(v, 'Wiki/Health'), { recursive: true }); return v; };
const BENCH = { exerciseId: 'incline', name: 'Incline Barbell Bench Press', trackingType: 'weight_reps', targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 };
const push = (...exercises) => [{ id: 'push-b', name: 'Push B', exercises: exercises.length ? exercises : [BENCH] }];
const set = (weight, reps, rpe, rir) => ({ weight, reps, ...(rpe != null ? { rpe } : {}), ...(rir != null ? { rir } : {}) });
const session = (date, ex) => ({ id: `s-${date}`, date, routineId: 'push-b', exercises: [ex] });
const bench = (sets, extra = {}) => ({ exerciseId: 'incline', name: 'Incline Barbell Bench Press', sets, ...extra });

// his Push B on 4 and 11 Dec: 65 kg x 9, 9 at effort 8.5 and 9
const HIS = [
  session('2026-12-11', bench([set(65, 9, 8.5, 0), set(65, 9, 9, 0)])),
  session('2026-12-04', bench([set(62.5, 10, 9, 0), set(62.5, 8, 9, 0)])),
];

test('his week: 9 and 9 at 65 kg, two sessions of 12 at effort 9 or easier move it to 67.5 kg', async () => {
  const reach = await computeReach(await vaultOf(), push(), { now: NOW, sessions: HIS });
  assert.deepEqual(reach['push-b:incline'], {
    top: 12, sets: [9, 9], weight: 65, to: 67.5, step: WEIGHT_STEP_KG, need: 2, done: 0,
    effort: READY_RPE, left: ROOM_LEFT, leastLeft: null, lastDate: '2026-12-11', lastEffort: [8.5, 9],
  });
  assert.deepEqual(REACH_RULE, { sessions: 2, effort: 9, left: 2, stepKg: 2.5 });
});

test('one session at 12 on every set fills the first of the two', async () => {
  const sessions = [session('2026-12-18', bench([set(65, 12, 10), set(65, 12, 10)])), ...HIS];
  const r = (await computeReach(await vaultOf(), push(), { now: NOW, sessions }))['push-b:incline'];
  assert.equal(r.done, 1);
  assert.deepEqual(r.sets, [12, 12]);
  assert.equal(r.to, 67.5);
});

test('ready now: both done, the step the rule already gives', async () => {
  const sessions = [session('2026-12-25', bench([set(65, 12, 9), set(65, 12, 9)])), session('2026-12-18', bench([set(65, 12, 9), set(65, 13, 9)])), ...HIS];
  const vault = await vaultOf();
  assert.equal((await computeProgressions(vault, push(), { now: NOW, sessions, settledPainKeys: [] }))['push-b:incline'].kind, 'weight');
  const r = (await computeReach(vault, push(), { now: NOW, sessions }))['push-b:incline'];
  assert.equal(r.done, 2);
  assert.equal(r.to, 67.5);
});

test('a tuned step moves it by his step, a hold says it is held', async () => {
  const vault = await vaultOf();
  await setTune(vault, { exerciseId: 'incline', name: 'Incline Barbell Bench Press', stepKg: 1.25 });
  assert.equal((await computeReach(vault, push(), { now: NOW, sessions: HIS }))['push-b:incline'].to, 66.3);
  await setTune(vault, { exerciseId: 'incline', name: 'Incline Barbell Bench Press', hold: true, note: 'shoulder niggle' });
  const held = (await computeReach(vault, push(), { now: NOW, sessions: HIS }))['push-b:incline'];
  assert.equal(held.held.by, 'asked');
  assert.equal(held.held.note, 'shoulder niggle');
  assert.equal(held.to, undefined, 'a held lift shows no target');
});

test('his note that the form went holds it, with the note and its day', async () => {
  const sessions = [session('2026-12-11', bench([set(65, 9, 9), set(65, 9, 9)], { note: 'form broke down on the last two reps' })), HIS[1]];
  const vault = await vaultOf();
  const now = await computeProgressions(vault, push(), { now: NOW, sessions, settledPainKeys: [] });
  assert.equal(now['push-b:incline'].heldBy, 'form');
  const r = (await computeReach(vault, push(), { now: NOW, sessions }))['push-b:incline'];
  assert.deepEqual(r.held, { by: 'form', note: 'form broke down on the last two reps', date: '2026-12-11' });
});

test('the what-if never carries his note forward, and never writes a file', async () => {
  const vault = await vaultOf();
  const before = await readdir(vault, { recursive: true });
  // a note that holds nothing (not form, not pain) on the last session
  const sessions = [session('2026-12-11', bench([set(65, 9, 9), set(65, 9, 9)], { note: 'longer rest before set 2' })), HIS[1]];
  assert.equal((await computeReach(vault, push(), { now: NOW, sessions }))['push-b:incline'].to, 67.5);
  assert.deepEqual(await readdir(vault, { recursive: true }), before);
});

test('a set he did not log is an empty bar, and the copy fills it to the sets that count', async () => {
  const sessions = [session('2026-12-11', bench([set(65, 10, 9)])), HIS[1]];
  const r = (await computeReach(await vaultOf(), push(), { now: NOW, sessions }))['push-b:incline'];
  assert.deepEqual(r.sets, [10, 0]);
  assert.equal(r.to, 67.5);
});

test('drop sets and warm-ups are not bars; the top sets are', async () => {
  const lift = { ...BENCH, targetSets: 3, dropSets: 1 };
  const sessions = [session('2026-12-11', bench([{ ...set(40, 6), setType: 'warmup' }, set(65, 9, 9), set(65, 8, 9), { ...set(50, 15, 9), setType: 'drop' }]))];
  const r = (await computeReach(await vaultOf(), push(lift), { now: NOW, sessions }))['push-b:incline'];
  assert.deepEqual(r.sets, [9, 8]);
  assert.equal(r.weight, 65);
});

test('the heavier weight is the one that steps: 12 at 12.5 kg and 6 at 15 kg moves to 17.5 kg', async () => {
  const lat = { exerciseId: 'db-lat', name: 'Dumbbell Lateral Raise', trackingType: 'weight_reps', targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 };
  const sessions = [{ id: 's', date: '2026-12-11', exercises: [{ exerciseId: 'db-lat', name: 'Dumbbell Lateral Raise', sets: [set(12.5, 12, 9), set(15, 6, 9)] }] }];
  const r = (await computeReach(await vaultOf(), push(lat), { now: NOW, sessions }))['push-b:db-lat'];
  assert.deepEqual(r.sets, [12, 6]);
  assert.equal(r.to, 17.5);
});

test('nothing to say: never done, bodyweight, or an off day only', async () => {
  const dips = { exerciseId: 'dips', name: 'Dips', trackingType: 'bodyweight_reps', targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 };
  const fly = { exerciseId: 'fly', name: 'Cable Fly', trackingType: 'weight_reps', targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 };
  const sessions = [
    { id: 'a', date: '2026-12-11', exercises: [{ exerciseId: 'dips', sets: [set(0, 10)] }, { exerciseId: 'fly', anomaly: true, sets: [set(20, 9)] }] },
  ];
  const reach = await computeReach(await vaultOf(), push(BENCH, dips, fly), { now: NOW, sessions });
  assert.deepEqual(reach, {});
});

test('an autoregulated lift needs one session, at effort 8 or easier', async () => {
  const vault = await vaultOf();
  await setTune(vault, { exerciseId: 'incline', name: 'Incline Barbell Bench Press', model: 'rpe' });
  const r = (await computeReach(vault, push(), { now: NOW, sessions: HIS }))['push-b:incline'];
  assert.equal(r.need, 1);
  assert.equal(r.done, 0);
  assert.equal(r.effort, 8);
  assert.equal(r.left, null);
  assert.equal(r.leastLeft, 1, 'nothing left is no headroom on this model');
});

// THE CONTRACT: whatever the reach says will move it, the rule really moves
// when he does it. Replay "12 on every set, effort 9 or easier" session by
// session through computeProgressions and compare with what the reach said.
test('the reach matches the rule on real sessions: two at the top earn exactly its weight, one does not', async () => {
  const vault = await vaultOf();
  const said = (await computeReach(vault, push(), { now: NOW, sessions: HIS }))['push-b:incline'];
  const top = (date) => session(date, bench(said.sets.map(() => set(said.weight, said.top, said.effort, 0))));
  const one = [top('2026-12-18'), ...HIS];
  const two = [top('2026-12-25'), ...one];
  assert.equal((await computeProgressions(vault, push(), { now: NOW, sessions: one, settledPainKeys: [] }))['push-b:incline'], undefined);
  const earned = (await computeProgressions(vault, push(), { now: NOW, sessions: two, settledPainKeys: [] }))['push-b:incline'];
  assert.equal(earned.kind, 'weight');
  assert.equal(said.weight + earned.delta, said.to);
  // and the reach reads each step back the same way
  assert.equal((await computeReach(vault, push(), { now: NOW, sessions: one }))['push-b:incline'].done, 1);
  assert.equal((await computeReach(vault, push(), { now: NOW, sessions: two }))['push-b:incline'].done, 2);
});
