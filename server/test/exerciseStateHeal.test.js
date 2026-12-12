// A save is its session file. On 11 Dec 2026 iCloud refused a read after
// Push B was written and before Exercise State was: the save answered 400,
// the outbox's retry came back as a replay that never touched the state, and
// six of seven lifts kept older numbers for the next prefill. Temp vault
// BEFORE imports; this file's caches are its own process's.
import { mkdtemp, rm, readdir, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const vault = await mkdtemp(path.join(tmpdir(), 'nova-state-heal-'));
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';

const { completeSession, healExerciseState } = await import('../lib/workoutSessions.js');
const { loadExerciseState } = await import('../lib/exerciseState.js');
const { localDateISO } = await import('../lib/localDate.js');

const health = path.join(vault, 'Wiki/Health');
const stateFile = path.join(health, 'Exercise State.md');
const workouts = path.join(health, 'Workouts');

test.after(async () => {
  await rm(vault, { recursive: true, force: true });
});

test('a save whose state write fails is still a save, and its replay brings the state up to date', async () => {
  await mkdir(health, { recursive: true });
  await writeFile(stateFile, matter.stringify('# Exercise State\n', {
    type: 'exercise-state',
    updated: '2026-01-05',
    state: {
      bench: { name: 'Bench Press', lastDate: '2026-01-05', lastSets: [{ weight: 70, reps: 8 }] },
      squat: { name: 'Squat', lastDate: '2026-01-04', lastSets: [{ weight: 100, reps: 5 }] },
    },
  }), 'utf8');
  // the state's write snapshots it first; a file where the snapshot folder
  // should be makes that write throw, after the session file is on disk
  await writeFile(path.join(health, '.nova-backups'), 'not a folder', 'utf8');

  const payload = {
    routineId: 'push', routineName: 'Push', clientKey: 'finish-1',
    exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 80, reps: 8, done: true }] }],
  };
  const saved = await completeSession(vault, payload);
  assert.equal(saved.replayed, undefined, 'answered as the save it is, so the route sends the summary, PR ping and debrief');
  assert.equal((await readdir(workouts)).filter((f) => f.endsWith('.md')).length, 1, 'the session is on disk');
  assert.equal((await loadExerciseState(vault)).bench.lastDate, '2026-01-05', 'the state write really failed');

  await rm(path.join(health, '.nova-backups'));
  const replay = await completeSession(vault, { ...payload });
  assert.equal(replay.replayed, true);
  assert.equal(replay.id, saved.id);
  const state = await loadExerciseState(vault);
  assert.equal(state.bench.lastDate, localDateISO());
  assert.deepEqual(state.bench.lastSets.map((s) => [s.weight, s.reps]), [[80, 8]]);
  assert.equal(state.squat.lastDate, '2026-01-04', 'a lift the sessions never overtook is left alone');
  assert.equal((await readdir(workouts)).filter((f) => f.endsWith('.md')).length, 1, 'the replay filed nothing new');
});

test('the heal brings forward only what the sessions overtook, and writes nothing when nothing is behind', async () => {
  // a squat session on disk whose state write never happened
  await writeFile(path.join(workouts, '2026-02-01 — Legs.md'), matter.stringify('# Legs — 2026-02-01\n', {
    type: 'workout-session', id: 'legs0201', date: '2026-02-01', routineId: 'legs', routineName: 'Legs',
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ weight: 105, reps: 5 }, { weight: 105, reps: 4 }] }],
    finishedAt: '2026-02-01T08:00:00.000Z',
  }), 'utf8');

  assert.equal(await healExerciseState(vault), 1);
  const state = await loadExerciseState(vault);
  assert.equal(state.squat.lastDate, '2026-02-01');
  assert.deepEqual(state.squat.lastSets.map((s) => [s.weight, s.reps]), [[105, 5], [105, 4]]);
  assert.equal(state.bench.lastDate, localDateISO(), 'the newer bench entry is not pulled back');

  const before = await readFile(stateFile, 'utf8');
  assert.equal(await healExerciseState(vault), 0);
  assert.equal(await readFile(stateFile, 'utf8'), before, 'nothing behind, nothing written');
});
