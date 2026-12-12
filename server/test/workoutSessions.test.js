// Session completion honesty + history editing — temp vault BEFORE imports.
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const vault = await mkdtemp(path.join(tmpdir(), 'nova-sessions-vault-'));
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';

const { completeSession, updateSession, deleteSession, loadSessions } = await import('../lib/workoutSessions.js');
const { loadExerciseState } = await import('../lib/exerciseState.js');

test.after(async () => {
  await rm(vault, { recursive: true, force: true });
});

test('unticked sets and skipped exercises leave NO trace in the saved record', async () => {
  const session = await completeSession(vault, {
    routineId: 'push', routineName: 'Push',
    exercises: [
      { exerciseId: 'bench', name: 'Bench Press', sets: [
        { weight: 80, reps: 8, done: true },
        { weight: 80, reps: 8, done: true },
        { weight: 80, reps: 8, done: false }, // prefilled, never attempted
      ] },
      { exerciseId: 'ohp', name: 'Overhead Press', sets: [ // skipped for time
        { weight: 50, reps: 8, done: false },
        { weight: 50, reps: 8, done: false },
      ] },
      { exerciseId: 'dips', name: 'Dips', sets: [{ weight: 0, reps: 12, rpe: 8.5, done: true }] },
    ],
  });
  assert.deepEqual(session.exercises.map((e) => e.exerciseId), ['bench', 'dips'], 'skipped exercise absent');
  assert.equal(session.exercises[0].sets.length, 2, 'unticked set absent');
  assert.equal(session.exercises[1].sets[0].rpe, 8.5, 'optional RPE survives the save');
  assert.equal(session.exercises[0].sets[0].rpe, undefined, 'absent RPE stays absent, never invented');

  // exercise-state prefill only knows about what actually happened
  const state = await loadExerciseState(vault);
  assert.ok(state.bench);
  assert.equal(state.ohp, undefined);

  // an all-unticked session refuses to save at all
  await assert.rejects(() => completeSession(vault, {
    routineId: 'push', routineName: 'Push',
    exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 80, reps: 8, done: false }] }],
  }), /no logged sets/);
});

test('editing a session rewrites the record and rebuilds last-performed prefills', async () => {
  const [saved] = await loadSessions(vault);
  const updated = await updateSession(vault, saved.id, {
    exercises: [
      { exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 80, reps: 8, done: true }] }, // dropped a set
      // dips removed entirely — it turns out it never happened
    ],
  });
  assert.equal(updated.exercises.length, 1);
  assert.equal(updated.exercises[0].sets.length, 1);
  assert.equal(updated.id, saved.id, 'identity preserved');
  assert.equal(updated.date, saved.date, 'date preserved');

  const [reloaded] = await loadSessions(vault);
  assert.equal(reloaded.exercises.length, 1);

  const state = await loadExerciseState(vault);
  assert.equal(state.dips, undefined, 'prefill rebuilt from the edited history');
  assert.equal(state.bench.lastSets.length, 1);

  await assert.rejects(() => updateSession(vault, saved.id, { exercises: [] }), /at least one exercise|no sets left/);
  await assert.rejects(() => updateSession(vault, 'nope', { exercises: [{ exerciseId: 'x', name: 'X', sets: [{ weight: 1, reps: 1 }] }] }), /session not found/);
});

test('deleting a session removes the file and recomputes state from what remains', async () => {
  const second = await completeSession(vault, {
    routineId: 'push', routineName: 'Push',
    exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 82.5, reps: 8, done: true }] }],
  });
  assert.equal((await loadExerciseState(vault)).bench.lastSets[0].weight, 82.5);

  await deleteSession(vault, second.id);
  assert.equal((await loadSessions(vault)).length, 1);
  // prefill falls back to the older session's numbers
  assert.equal((await loadExerciseState(vault)).bench.lastSets[0].weight, 80);

  const files = await readdir(path.join(vault, 'Wiki/Health/Workouts'));
  assert.equal(files.filter((f) => f.endsWith('.md')).length, 1);
});

test('a discarded session cannot be resurrected by an in-flight draft echo', async () => {
  // drafts live in NOVA_DATA_DIR — point it at scratch so the test never
  // touches the real server/data (dataRoot() reads env at call time)
  const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-draft-data-'));
  const priorDataDir = process.env.NOVA_DATA_DIR;
  process.env.NOVA_DATA_DIR = dataDir;
  try {
  const { saveSessionDraft, getSessionDraft, clearSessionDraft } = await import('../lib/sessionDraft.js');
  const ws = { routineId: 'push', routineName: 'Push', exercises: [{ exerciseId: 'bench', sets: [] }] };
  const before = Date.now() - 5000;
  await saveSessionDraft({ workoutSession: ws, capturedAt: before });
  assert.ok(await getSessionDraft(), 'draft saved');
  await clearSessionDraft(); // he discarded — deliberate
  // the stale echo: an upload captured BEFORE the discard lands late
  const echo = await saveSessionDraft({ workoutSession: ws, capturedAt: before });
  assert.equal(echo.saved, false, 'stale echo dropped');
  assert.equal(await getSessionDraft(), null, 'no ghost session');
  // a genuinely NEW session after the clear still saves
  const fresh = await saveSessionDraft({ workoutSession: ws, capturedAt: Date.now() + 1 });
  assert.equal(fresh.saved, true);
  await clearSessionDraft();
  } finally {
    if (priorDataDir === undefined) delete process.env.NOVA_DATA_DIR; else process.env.NOVA_DATA_DIR = priorDataDir;
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('discard is UNDOABLE: an archived session restores in full', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-draft-undo-'));
  const priorDataDir = process.env.NOVA_DATA_DIR;
  process.env.NOVA_DATA_DIR = dataDir;
  try {
    const { saveSessionDraft, getSessionDraft, clearSessionDraft, getDiscardedDraft, restoreDiscardedDraft } = await import('../lib/sessionDraft.js');
    const ws = { routineId: 'pull', routineName: 'Pull', exercises: [
      { exerciseId: 'pullup', name: 'Pull-Up', sets: [{ weight: 0, reps: 14, rpe: 10, done: true }, { weight: 0, reps: 15, rpe: 9, done: true }, { weight: 0, reps: 15, done: false }] },
    ] };
    await saveSessionDraft({ workoutSession: ws, capturedAt: Date.now() });
    const cleared = await clearSessionDraft();
    assert.equal(cleared.recoverable, true, 'the discard reports what it archived');
    assert.equal(await getSessionDraft(), null, 'live draft is gone');

    const arch = await getDiscardedDraft();
    assert.ok(arch, 'the discarded session is offered back');
    assert.equal(arch.tickedSets, 2, 'ticked work is counted for the offer');

    const restored = await restoreDiscardedDraft();
    assert.equal(restored.workoutSession.exercises[0].sets[0].reps, 14, 'the logged set survived intact');
    assert.ok(await getSessionDraft(), 'it is the live draft again');
    assert.equal(await getDiscardedDraft(), null, 'and no longer offered');
    await assert.rejects(() => restoreDiscardedDraft(), /no discarded workout/);
  } finally {
    if (priorDataDir === undefined) delete process.env.NOVA_DATA_DIR; else process.env.NOVA_DATA_DIR = priorDataDir;
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('an untouched session is not offered back (nothing was lost)', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-draft-empty-'));
  const priorDataDir = process.env.NOVA_DATA_DIR;
  process.env.NOVA_DATA_DIR = dataDir;
  try {
    const { saveSessionDraft, clearSessionDraft, getDiscardedDraft } = await import('../lib/sessionDraft.js');
    await saveSessionDraft({ workoutSession: { routineName: 'Push', exercises: [{ exerciseId: 'b', sets: [{ weight: 60, reps: 8, done: false }] }] }, capturedAt: Date.now() });
    await clearSessionDraft();
    assert.equal(await getDiscardedDraft(), null);
  } finally {
    if (priorDataDir === undefined) delete process.env.NOVA_DATA_DIR; else process.env.NOVA_DATA_DIR = priorDataDir;
    await rm(dataDir, { recursive: true, force: true });
  }
});

// The offline outbox replays a finished session when the RESPONSE is lost —
// the request having already landed. Before clientKey the replay minted a new
// id and filed a second "… (2).md", double-counting exercise state and
// re-firing the PR ping and the Coach debrief.
test('a replayed save files the workout once and says so', async () => {
  const payload = {
    clientKey: 'outbox-replay-key-1',
    routineId: 'legs', routineName: 'Legs Replay',
    exercises: [{ exerciseId: 'squat', name: 'Squat', sets: [{ weight: 100, reps: 5, done: true }] }],
  };
  const first = await completeSession(vault, payload);
  const second = await completeSession(vault, { ...payload });

  assert.equal(first.replayed, undefined, 'the first save is not a replay');
  assert.equal(second.replayed, true, 'the replay identifies itself so the route stays silent outbound');
  assert.equal(second.id, first.id, 'the replay returns the session already on disk');
  assert.equal(second.finishedAt, first.finishedAt, 'the original timestamp is untouched');

  const filed = (await loadSessions(vault, { routineId: 'legs' }));
  assert.equal(filed.length, 1, 'exactly one session on disk');
  const files = (await readdir(path.join(vault, 'Wiki', 'Health', 'Workouts'))).filter((f) => f.includes('Legs Replay'));
  assert.equal(files.length, 1, 'no "(2).md" twin');
});

test('two real sessions of one routine on one day still both file', async () => {
  const base = {
    routineId: 'arms', routineName: 'Arms Twice',
    exercises: [{ exerciseId: 'curl', name: 'Curl', sets: [{ weight: 20, reps: 10, done: true }] }],
  };
  await completeSession(vault, { ...base, clientKey: 'morning-key' });
  await completeSession(vault, { ...base, clientKey: 'evening-key' });
  assert.equal((await loadSessions(vault, { routineId: 'arms' })).length, 2, 'different keys are different workouts');
});

test('a save with no clientKey still works (older client, no idempotency)', async () => {
  const s = await completeSession(vault, {
    routineId: 'back', routineName: 'Back Legacy',
    exercises: [{ exerciseId: 'row', name: 'Row', sets: [{ weight: 60, reps: 8, done: true }] }],
  });
  assert.ok(s.id);
  assert.equal(s.clientKey, undefined, 'no key is stamped when the client sends none');
});

// ---- [08] plan 4: a quick session's WHY is part of its record ----
test('a rationale on the save is persisted (clamped) and absent when not given', async () => {
  const withWhy = await completeSession(vault, {
    routineId: 'impromptu', routineName: 'Quick Pull', rationale: '  Shoulders were hammered yesterday, so back and biceps carry today.  ' + 'x'.repeat(400),
    exercises: [{ exerciseId: 'row', name: 'Row', sets: [{ weight: 60, reps: 10, done: true }] }],
  });
  assert.ok(withWhy.rationale.startsWith('Shoulders were hammered yesterday'));
  assert.equal(withWhy.rationale.length, 300, 'clamped to 300 characters');
  const reloaded = (await loadSessions(vault, { limit: 20 })).find((s) => s.id === withWhy.id);
  assert.equal(reloaded.rationale, withWhy.rationale, 'it is in the vault file, not just the response');
  const without = await completeSession(vault, {
    routineId: 'push', routineName: 'Push',
    exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 80, reps: 8, done: true }] }],
  });
  assert.equal(without.rationale, undefined, 'no rationale, no field');
});

// 26 Sep: a finished make-up names the routine it finished, so the day stays
// made up after its carry-over row is removed (makeupDay.isMakeupOf).
test('a make-up session keeps sourceRoutineId and sourceRoutineName; blanks are dropped', async () => {
  const s1 = await completeSession(vault, {
    routineId: 'carryover', routineName: 'Upper Body — makeup', sourceRoutineId: ' ub ', sourceRoutineName: 'Upper Body',
    exercises: [{ exerciseId: 'bench', name: 'Bench', sets: [{ weight: 60, reps: 8 }] }],
  });
  assert.equal(s1.sourceRoutineId, 'ub');
  assert.equal(s1.sourceRoutineName, 'Upper Body');
  const back = (await loadSessions(vault)).find((x) => x.id === s1.id);
  assert.equal(back.sourceRoutineId, 'ub', 'it survives the round trip through the vault file');
  const s2 = await completeSession(vault, {
    routineId: 'r', routineName: 'Normal', sourceRoutineId: '   ',
    exercises: [{ exerciseId: 'bench', name: 'Bench', sets: [{ weight: 60, reps: 8 }] }],
  });
  assert.equal('sourceRoutineId' in s2, false);
});

test('an empty reps-left box is absent, never "no reps left"; a real 0 stays 0', async () => {
  const session = await completeSession(vault, {
    routineId: 'legs-rir', routineName: 'Legs',
    exercises: [{ exerciseId: 'adductor-machine', name: 'Adductor Machine', sets: [
      { weight: 75, reps: 12, rir: '', done: true },
      { weight: 75, reps: 12, rir: '  ', done: true },
      { weight: 75, reps: 12, rir: 0, done: true },
      { weight: 75, reps: 12, rir: '1.5', done: true },
    ] }],
  });
  assert.deepEqual(session.exercises[0].sets.map((s) => s.rir), [undefined, undefined, 0, 1.5]);
});
