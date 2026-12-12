// Awake, noted (12 Dec 2026): one line every five minutes with the power
// source and the lid, gaps read back for the always-on recount, 60 days kept.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'awakelog-'));
const A = await import('../lib/awakeLog.js');

const file = () => A.AWAKE_PATH();
const lines = () => readFileSync(file(), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

beforeEach(() => { rmSync(path.dirname(file()), { recursive: true, force: true }); });

test('power: the charger and the battery read from pmset, anything else is unknown', () => {
  assert.equal(A.parsePower("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged;"), 'ac');
  assert.equal(A.parsePower("Now drawing from 'Battery Power'\n -InternalBattery-0\t90%; discharging;"), 'battery');
  assert.equal(A.parsePower('No batteries available'), null);
  assert.equal(A.parsePower(''), null);
});

test('lid: No is open, Yes is shut, missing is unknown', () => {
  assert.equal(A.parseLid('    | "AppleClamshellState" = No\n'), 'open');
  assert.equal(A.parseLid('    | "AppleClamshellState" = Yes\n'), 'closed');
  assert.equal(A.parseLid(''), null);
});

test('each note appends one line with the time, the power and the lid', async () => {
  await A.noteAwake({ now: new Date('2026-12-12T10:00:00Z'), power: async () => 'ac', lid: async () => 'open' });
  await A.noteAwake({ now: new Date('2026-12-12T10:05:00Z'), power: async () => 'battery', lid: async () => 'closed' });
  assert.deepEqual(lines(), [
    { t: '2026-12-12T10:00:00.000Z', power: 'ac', lid: 'open' },
    { t: '2026-12-12T10:05:00.000Z', power: 'battery', lid: 'closed' },
  ]);
});

test('a reader that throws still leaves the line, with that field unknown', async () => {
  const r = await A.noteAwake({ now: new Date('2026-12-12T10:00:00Z'), power: async () => { throw new Error('pmset gone'); }, lid: async () => 'open' });
  assert.deepEqual(r, { t: '2026-12-12T10:00:00.000Z', power: null, lid: 'open' });
  assert.equal(lines().length, 1);
});

test('the prune keeps 60 days and drops older and torn lines', async () => {
  mkdirSync(path.dirname(file()), { recursive: true });
  writeFileSync(file(), [
    JSON.stringify({ t: '2026-09-01T00:00:00.000Z', power: 'ac', lid: 'open' }),
    JSON.stringify({ t: '2026-11-01T00:00:00.000Z', power: 'ac', lid: 'open' }),
    '{"t":"2026-12-1',
    JSON.stringify({ t: '2026-12-12T00:00:00.000Z', power: 'battery', lid: 'closed' }),
    '',
  ].join('\n'));
  const r = await A.pruneAwake({ now: new Date('2026-12-12T12:00:00Z') });
  assert.deepEqual(lines().map((o) => o.t), ['2026-11-01T00:00:00.000Z', '2026-12-12T00:00:00.000Z']);
  assert.equal(r.kept, 2);
  assert.equal(r.dropped, 2);
});

test('the prune on a missing file does nothing', async () => {
  assert.deepEqual(await A.pruneAwake({ now: new Date() }), { kept: 0, dropped: 0 });
});

test('gaps longer than 15 minutes come back with how the Mac stood before them', () => {
  const g = A.awakeGaps([
    { t: '2026-12-12T12:00:00.000Z', power: 'battery', lid: 'closed' },
    { t: '2026-12-12T11:55:00.000Z', power: 'battery', lid: 'open' },
    { t: '2026-12-12T20:10:00.000Z', power: 'ac', lid: 'open' },
    { t: '2026-12-12T20:15:00.000Z', power: 'ac', lid: 'open' },
    { t: '2026-12-12T20:25:00.000Z', power: 'ac', lid: 'open' },
  ]);
  assert.deepEqual(g, [{ from: '2026-12-12T12:00:00.000Z', to: '2026-12-12T20:10:00.000Z', hours: 8.2, power: 'battery', lid: 'closed' }]);
});
