// The own-accord ledger (lib/ownAccordLedger.js): append-only rows, a corrupt
// line skipped, and the pure summary the Noticing reads.
import { mkdtemp, rm, appendFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-ledger-data-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const { appendLedger, readLedger, summarizeLedger, ledgerPath } = await import('../lib/ownAccordLedger.js');

test.after(async () => { await rm(dataDir, { recursive: true, force: true }); });

test('a row gets an id and a time, and comes back oldest first', async () => {
  const a = await appendLedger({ date: '2027-01-01', gesture: 'say', kind: 'celebration', evidence: ['holiday:au-vic:new-years-day'], label: "New Year's Day", source: 'noticing' });
  const b = await appendLedger({ date: '2027-01-01', gesture: 'ease', kind: 'celebration', evidence: ['holiday:au-vic:new-years-day'], label: "New Year's Day", source: 'noticing' });
  assert.match(a.id, /^[0-9a-f]{8}$/);
  assert.ok(Date.parse(a.at));
  const rows = await readLedger();
  assert.deepEqual(rows.map((r) => r.id), [a.id, b.id]);
});

test('a corrupt line is skipped, never thrown', async () => {
  await appendFile(ledgerPath(), '{not json\n\n"a string"\n', 'utf8');
  const c = await appendLedger({ date: '2027-01-02', gesture: 'held', what: 'coach-nudge' });
  const rows = await readLedger();
  assert.equal(rows.at(-1).id, c.id);
  assert.ok(rows.every((r) => r && typeof r === 'object' && r.gesture));
});

test('a later event is a new row with ref; no line is rewritten', async () => {
  const before = await readFile(ledgerPath(), 'utf8');
  const rows = await readLedger();
  await appendLedger({ date: '2027-01-01', gesture: 'landed', ref: rows[0].id });
  const after = await readFile(ledgerPath(), 'utf8');
  assert.ok(after.startsWith(before));
});

test('sinceDays drops rows older than the window', async () => {
  await appendLedger({ at: '2020-01-01T00:00:00Z', date: '2020-01-01', gesture: 'say' });
  const rows = await readLedger({ sinceDays: 60, now: new Date() });
  assert.ok(!rows.some((r) => r.date === '2020-01-01'));
});

test('summarizeLedger: counts this month, the latest eight, and what was nodded to', () => {
  const now = new Date(2027, 0, 20, 12);
  const rows = [
    { date: '2026-12-25', gesture: 'say', kind: 'celebration', label: 'Christmas Day' },
    { date: '2027-01-01', gesture: 'say', kind: 'celebration', label: "New Year's Day" },
    { date: '2027-01-01', gesture: 'ease', kind: 'celebration', label: "New Year's Day" },
    { date: '2027-01-21', gesture: 'nod', kind: 'ordinary', evidence: ['holiday:au-vic:australia-day'], occasion: '2027-01-26', label: 'Australia Day' },
    // planned on a day he never opened the app: not said, so not counted
    { date: '2027-01-20', gesture: 'nod', kind: 'ordinary', evidence: ['cal:allday:zz99'], occasion: '2027-01-24', label: 'A birthday' },
    // the Australia Day nod reached him
    { date: '2027-01-21', gesture: 'landed', what: 'nod', evidence: ['holiday:au-vic:australia-day'], occasion: '2027-01-26', ref: 'n:2027-01-21:1' },
    { date: '2027-01-02', gesture: 'refused', reason: 'x' },
    { date: '2027-01-02', gesture: 'held', what: 'coach' },
    ...Array.from({ length: 9 }, (_, i) => ({ date: '2026-11-0' + (i + 1), gesture: 'say', kind: 'a-win', label: `w${i}` })),
  ];
  const s = summarizeLedger(rows, { now });
  assert.deepEqual(s.thisMonth, { say: 1, ease: 1, nod: 2 });
  assert.equal(s.last.length, 8);
  assert.deepEqual(Object.keys(s.last[0]).sort(), ['date', 'gesture', 'kind', 'label']);
  assert.ok(!s.last.some((r) => r.gesture === 'refused' || r.gesture === 'held'));
  assert.deepEqual(s.noddedFor, { 'holiday:au-vic:australia-day@2027-01-26': true }, 'only the nod that landed');
  assert.deepEqual(summarizeLedger(null), { thisMonth: { say: 0, ease: 0, nod: 0 }, last: [], noddedFor: {} });
});
