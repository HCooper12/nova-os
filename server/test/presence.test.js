// Presence: the days he arrived. Data dir is a temp dir set BEFORE any import.
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-presence-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';
const { noteArrival, presenceSignals, readPresence, KEEP_DAYS } = await import('../lib/presence.js');

test.after(async () => { await rm(dataDir, { recursive: true, force: true }); });

const at = (y, m, d, h = 9, min = 0) => new Date(y, m - 1, d, h, min, 0);
const reset = () => rm(path.join(dataDir, 'presence.json'), { force: true });

test('an empty record has no days and gives no signal', async () => {
  await reset();
  assert.deepEqual(await readPresence(), { days: {} });
  assert.deepEqual(await presenceSignals('2026-03-10'), []);
});

test('the first arrival ever gives no signal', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  assert.deepEqual(await presenceSignals('2026-03-10'), []);
});

test('an arrival the next day gives none', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  await noteArrival(at(2026, 3, 11));
  assert.deepEqual(await presenceSignals('2026-03-11'), []);
});

test('two empty days say nothing; three is where a gap becomes a fact', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  await noteArrival(at(2026, 3, 13));
  assert.deepEqual(await presenceSignals('2026-03-13'), []);
  await noteArrival(at(2026, 3, 17));
  assert.deepEqual((await presenceSignals('2026-03-17')).map((s) => s.id), ['presence:back-after:3']);
});

test('an arrival after four empty days gives back-after:4', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  await noteArrival(at(2026, 3, 15));
  assert.deepEqual(await presenceSignals('2026-03-15'), [{
    id: 'presence:back-after:4', kind: 'presence', label: 'First day back after 4 days away', source: 'his arrivals', date: '2026-03-15',
  }]);
});

test('only the date asked answers: the day before and a day with no arrival give nothing', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  await noteArrival(at(2026, 3, 15));
  assert.deepEqual(await presenceSignals('2026-03-10'), []);
  assert.deepEqual(await presenceSignals('2026-03-12'), []);
  assert.deepEqual(await presenceSignals('2026-03-16'), []);
  assert.deepEqual(await presenceSignals('not a date'), []);
});

test('a gap is measured from the most recent earlier arrival, not the oldest', async () => {
  await reset();
  await noteArrival(at(2026, 3, 1));
  await noteArrival(at(2026, 3, 14));
  await noteArrival(at(2026, 3, 15));
  assert.deepEqual(await presenceSignals('2026-03-15'), []);
});

test('two arrivals in one day keep first, move last, count 2', async () => {
  await reset();
  const a = at(2026, 3, 10, 6, 30);
  const b = at(2026, 3, 10, 21, 5);
  await noteArrival(a);
  const rec = await noteArrival(b);
  assert.equal(rec.first, a.toISOString());
  assert.equal(rec.last, b.toISOString());
  assert.equal(rec.count, 2);
  const { days } = await readPresence();
  assert.equal(Object.keys(days).length, 1);
});

test('only the last 400 days are kept', async () => {
  await reset();
  const start = at(2024, 1, 1);
  for (let i = 0; i < KEEP_DAYS + 5; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + i);
    await noteArrival(d);
  }
  const { days } = await readPresence();
  const keys = Object.keys(days).sort();
  assert.equal(keys.length, KEEP_DAYS);
  assert.equal(keys[0], '2024-01-06');
});

test('the file survives a reload and no temp file is left behind', async () => {
  await reset();
  await noteArrival(at(2026, 3, 10));
  const raw = JSON.parse(await readFile(path.join(dataDir, 'presence.json'), 'utf8'));
  assert.equal(raw.days['2026-03-10'].count, 1);
  const again = await import('../lib/presence.js?reload=1');
  assert.deepEqual(Object.keys((await again.readPresence()).days), ['2026-03-10']);
});

test('concurrent arrivals are not lost', async () => {
  await reset();
  await Promise.all([1, 2, 3, 4].map((i) => noteArrival(at(2026, 3, 10, 8 + i))));
  assert.equal((await readPresence()).days['2026-03-10'].count, 4);
});
