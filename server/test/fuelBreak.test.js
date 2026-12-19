import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(os.tmpdir(), 'nova-fuel-break-'));
const { readBreak, setBreak, clearBreak } = await import('../lib/fuelBreak.js');

test('a break is kept over the last log it follows, and cleared by its Undo', async () => {
  assert.equal(await readBreak(), null, 'none until he says so');
  const b = await setBreak('2026-12-10', new Date('2026-12-19T08:00:00Z'));
  assert.deepEqual(b, { over: '2026-12-10', at: '2026-12-19T08:00:00.000Z' });
  assert.deepEqual(await readBreak(), b);
  assert.deepEqual(await readdir(process.env.NOVA_DATA_DIR), ['fuel-break.json'], 'no temp file left beside it');
  await clearBreak();
  assert.equal(await readBreak(), null);
  await clearBreak();
  assert.equal(await readBreak(), null, 'clearing twice is harmless');
});

test('a break with no last log to follow is refused, and the kept one stands', async () => {
  await setBreak('2026-12-10');
  await assert.rejects(() => setBreak(''), /last log/);
  await assert.rejects(() => setBreak('10 Dec'), /last log/);
  assert.equal((await readBreak()).over, '2026-12-10');
  await clearBreak();
});
