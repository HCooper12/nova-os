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

test('the agents read a break in the log as not logged, never as zero', async () => {
  const { gapLine } = await import('../lib/foodGapNow.js');
  const { foodGap } = await import('../../src/foodGap.js');
  const recent = [{ date: '2026-12-10', entries: [{ name: 'x', time: '23:35', macros: { kcal: 500 } }] }];
  const line = gapLine(foodGap({ recent, todayLog: { entries: [] }, today: '2026-12-19' }));
  assert.match(line, /NOTHING LOGGED since Thursday 10 Dec \(last entry 10 Dec, 11:35 pm\), 9 days/);
  assert.match(line, /never days he ate nothing/);
  assert.doesNotMatch(line, /taking a break/);
  assert.match(gapLine(foodGap({ recent, today: '2026-12-19', brk: { over: '2026-12-10' } })), /taking a break from logging/);
  assert.equal(gapLine(foodGap({ recent, today: '2026-12-11' })), null, 'one quiet day says nothing');
  assert.equal(gapLine(foodGap({ recent, todayLog: { entries: [{ macros: { kcal: 600 } }] }, today: '2026-12-19' })), null, 'a log today ends it');
  assert.equal(gapLine(null), null);
});

test('the gap is read from the log files and the break, by the same model as the phone', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const dir = path.join(process.env.NOVA_DATA_DIR, 'food-log');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, '2026-12-10.json'), JSON.stringify({ date: '2026-12-10', entries: [{ id: 'a', name: 'Omelette', time: '23:35', macros: { p: 30, c: 5, f: 20, kcal: 320 } }] }));
  await setBreak('2026-12-10');
  const { foodGapNow } = await import('../lib/foodGapNow.js');
  const g = await foodGapNow(new Date('2026-12-19T12:00:00'));
  assert.equal(g.active, true);
  assert.equal(g.onBreak, true);
  assert.equal(g.lastLog.label, '10 Dec, 11:35 pm');
  await clearBreak();
});
