// A state file iCloud refuses to read is UNKNOWN, not empty. The helper used
// to cache the refusal as an empty file, and once iCloud recovered (same
// bytes, same mtime) the next write put back what the caller had built from
// nothing. chmod 000 then 644 plays iCloud here: the read fails, then the
// file is readable again with its mtime unchanged. Temp vault BEFORE imports.
import { mkdtemp, rm, writeFile, readFile, mkdir, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const vault = await mkdtemp(path.join(tmpdir(), 'nova-unreadable-'));
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';

const { loadExerciseState, updateExerciseState } = await import('../lib/exerciseState.js');
const { loadExerciseLibrary, LIBRARY_REL_PATH } = await import('../lib/exercises.js');

const health = path.join(vault, 'Wiki/Health');

test.after(async () => {
  await rm(vault, { recursive: true, force: true });
});

test('a lift\'s last sets survive a read iCloud refused: the next write reads again first', async () => {
  await mkdir(health, { recursive: true });
  const file = path.join(health, 'Exercise State.md');
  await writeFile(file, matter.stringify('# Exercise State\n', {
    type: 'exercise-state', updated: '2026-01-05',
    state: {
      bench: { name: 'Bench Press', lastDate: '2026-01-05', lastSets: [{ weight: 70, reps: 8 }] },
      squat: { name: 'Squat', lastDate: '2026-01-04', lastSets: [{ weight: 100, reps: 5 }] },
    },
  }), 'utf8');

  await chmod(file, 0o000);
  assert.deepEqual(await loadExerciseState(vault), {}, 'a reader still gets an answer while the file is refused');
  await chmod(file, 0o644);

  await updateExerciseState(vault, [{ exerciseId: 'ohp', name: 'Overhead Press', date: '2026-03-01', sets: [{ weight: 50, reps: 8 }] }]);
  const kept = matter(await readFile(file, 'utf8')).data.state;
  assert.deepEqual(Object.keys(kept).sort(), ['bench', 'ohp', 'squat'], 'bench and squat were not written over');
});

test('his exercise library is never reseeded over after a refused read', async () => {
  const file = path.join(vault, LIBRARY_REL_PATH);
  const mine = [
    { id: 'incline-barbell-bench-press', name: 'Incline Barbell Bench Press', muscleGroup: 'Chest', trackingType: 'weight_reps' },
    { id: 'carter-extension', name: 'Carter Extension', muscleGroup: 'Triceps', trackingType: 'weight_reps' },
    { id: 'founder-pose', name: 'Founder Pose', muscleGroup: 'Mobility', trackingType: 'duration' },
  ];
  const raw = matter.stringify('# Exercise Library\n', { type: 'exercise-library', updated: '2026-01-05', exercises: mine });
  await writeFile(file, raw, 'utf8');

  await chmod(file, 0o000);
  await assert.rejects(() => loadExerciseLibrary(vault), /could not be read/, 'the seed write is refused, by name');
  await chmod(file, 0o644);

  const { exercises } = await loadExerciseLibrary(vault);
  assert.deepEqual(exercises.map((e) => e.name), mine.map((e) => e.name), 'his own three, not the seeds');
  assert.equal(await readFile(file, 'utf8'), raw, 'the file is untouched');
});
