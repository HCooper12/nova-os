// THE SESSION CACHE BELONGS TO ONE VAULT (17 Dec 2026). getSessions kept one
// module-wide copy and re-read only when the Workouts folder's mtime moved,
// whatever vault it was asked about. Two vaults whose folders share an mtime
// (two test vaults made in the same instant on the CI runner) got the first
// vault's sessions: coach.test.js's autoregulated-tune test read the "nothing
// left" vault's sets for the "a rep left" one and failed the 17 Dec deploy.
// He has one vault, so it never misled him; it is still the wrong answer.
import { mkdtemp, mkdir, writeFile, utimes, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';

const root = await mkdtemp(path.join(tmpdir(), 'nova-sessions-cache-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
await mkdir(process.env.NOVA_DATA_DIR, { recursive: true });
const { loadSessions } = await import('../lib/workoutSessions.js');

test.after(() => rm(root, { recursive: true, force: true }));

async function vaultWith(id, reps) {
  const v = path.join(root, id);
  const dir = path.join(v, 'Wiki/Health/Workouts');
  await mkdir(dir, { recursive: true });
  const session = {
    type: 'workout-session', id, date: '2026-07-14', finishedAt: '2026-07-14T08:00:00.000Z',
    routineId: 'pull', routineName: 'Pull',
    exercises: [{ exerciseId: 'row', name: 'Row', sets: [{ weight: 60, reps }] }],
  };
  await writeFile(path.join(dir, '2026-07-14 — Pull.md'), matter.stringify('# Pull\n', session), 'utf8');
  return { v, dir };
}

test('a second vault whose folder has the same mtime reads its own sessions', async () => {
  const a = await vaultWith('a', 8);
  const b = await vaultWith('b', 12);
  const when = new Date('2026-12-17T00:30:00Z');
  await utimes(a.dir, when, when);
  await utimes(b.dir, when, when);
  assert.equal((await loadSessions(a.v))[0].id, 'a');
  const fromB = await loadSessions(b.v);
  assert.equal(fromB[0].id, 'b', 'vault b was served vault a\'s cached sessions');
  assert.equal(fromB[0].exercises[0].sets[0].reps, 12);
  // and back again
  assert.equal((await loadSessions(a.v))[0].id, 'a');
});
