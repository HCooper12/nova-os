// Mockup 128 (29 Nov 2026): his rotation first, and a make-up beside a
// workout. The routine's own show/hide/order choice, "Keep it separate" on a
// carry-over, a make-up day demoted to plain debt, and the one line Nova and
// Coach brief the day with. The vault and the data dir are temp dirs.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-rotation-data-'));
process.env.NOVA_DATA_DIR = dataDir;
const vault = await mkdtemp(path.join(tmpdir(), 'nova-rotation-vault-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const W = await import('../lib/workouts.js');
const C = await import('../lib/workoutCarryover.js');

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

const lib = [{ id: 'squat', name: 'Squat', muscleGroup: 'Quads' }, { id: 'raise', name: 'Dumbbell Lateral Raise', muscleGroup: 'Side delts' }];
const lift = [{ exerciseId: 'squat', targetSets: 3, targetRepsLow: 6, targetRepsHigh: 8 }];
const byName = async () => new Map((await W.loadRoutines(vault, lib)).routines.map((r) => [r.name, r]));

test('a routine carries no rotation until he makes a call, then keeps it', async () => {
  const legs = await W.createRoutine(vault, lib, 'Legs A', lift);
  const upper = await W.createRoutine(vault, lib, 'Upper', lift);
  let r = await byName();
  assert.equal(r.get('Legs A').rotation, undefined, 'untouched: the plan decides');
  await W.setRoutineRotation(vault, lib, [{ id: upper.id, rotation: 'in' }, { id: legs.id, rotation: 'out', rank: 2 }]);
  r = await byName();
  assert.equal(r.get('Upper').rotation, 'in');
  assert.equal(r.get('Legs A').rotation, 'out');
  assert.equal(r.get('Legs A').rotationRank, 2);
  await W.setRoutineRotation(vault, lib, [{ id: legs.id, rotation: null, rank: null }]);
  r = await byName();
  assert.equal(r.get('Legs A').rotation, undefined, 'null hands it back to the plan');
  assert.equal(r.get('Legs A').rotationRank, undefined);
});

test('hiding is not archiving: the week keeps a hidden routine', async () => {
  const r = (await byName()).get('Legs A');
  await W.setScheduleDay(vault, lib, 'sunday', r.id);
  await W.setRoutineRotation(vault, lib, [{ id: r.id, rotation: 'out' }]);
  const { routines, schedule } = await W.loadRoutines(vault, lib);
  assert.equal(schedule.sunday, r.id);
  assert.ok(routines.some((x) => x.id === r.id), 'every reader still sees it');
});

test('a bad change writes nothing', async () => {
  const before = await byName();
  await assert.rejects(() => W.setRoutineRotation(vault, lib, [{ id: before.get('Upper').id, rotation: 'out' }, { id: 'nope', rotation: 'in' }]), /unknown routine id/);
  await assert.rejects(() => W.setRoutineRotation(vault, lib, [{ id: before.get('Upper').id, rotation: 'sideways' }]), /in, out or null/);
  assert.equal((await byName()).get('Upper').rotation, 'in');
});

const raise = [{ exerciseId: 'raise', name: 'Dumbbell Lateral Raise', targetSets: 2, targetRepsLow: 6, targetRepsHigh: 12 }];

test('Keep it separate sets and clears; a make-up day can be demoted', async () => {
  const c = await C.addCarryover({ forDate: '2026-11-29', sourceRoutineName: 'Push B', exercises: raise, plannedAs: 'day', sourceRoutineId: 'pb' });
  let out = await C.setCarryoverFlags(c.id, { separate: true });
  assert.equal(out.separate, true);
  assert.equal(out.plannedAs, 'day');
  out = await C.setCarryoverFlags(c.id, { separate: false, plannedAs: null });
  assert.equal(out.separate, undefined);
  assert.equal(out.plannedAs, undefined, 'plain debt now, so it joins a workout');
  assert.equal(out.exercises.length, 1, 'the lifts are untouched');
  await assert.rejects(() => C.setCarryoverFlags('missing', { separate: true }), /not found/);
});

test('the agents get today as one line from his plan', async () => {
  const now = new Date('2026-11-29T09:46:00');
  const line = await C.carryoverContext({ vaultPath: vault, now });
  assert.match(line, /TODAY, as one line: Legs A, plus 1 lift from Push B\. Say it that way\./);
  assert.match(line, /due TODAY, joins the end of today's session/);
  const bare = await C.carryoverContext({ now });
  assert.doesNotMatch(bare, /as one line/, 'without the vault it is the debt line alone');
});

test('his program is one rule: a routine he ordered into his rotation stays listed when it has no weekday', async () => {
  // 22 Dec 2026: Push A (rank 0, no weekday after three days became Active
  // rest) was missing from the day sheet he uses to schedule it.
  const { inRotation } = await import('../../src/rotationRule.js');
  assert.equal(inRotation({ id: 'a', rotationRank: 0 }, false), true, 'ranked, no weekday: in');
  assert.equal(inRotation({ id: 'a' }, true), true, 'on a weekday: in');
  assert.equal(inRotation({ id: 'a' }, false), false, 'never placed, no weekday: out');
  assert.equal(inRotation({ id: 'a', rotation: 'out', rotationRank: 0 }, true), false, 'he hid it: out, whatever else');
  assert.equal(inRotation({ id: 'a', rotation: 'in' }, false), true);
  assert.equal(inRotation({ id: 'a', rotationRank: 0, archived: true }, true), false);
  const { readFileSync } = await import('node:fs');
  for (const f of ['valsWorkouts.js', 'valsTrainSummary.js']) {
    assert.match(readFileSync(new URL(`../../src/vals/${f}`, import.meta.url), 'utf8'), /const inUse = \(r\) => inRotation\(/, `${f} uses the shared rule`);
  }
});
