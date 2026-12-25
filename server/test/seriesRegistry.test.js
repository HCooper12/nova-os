// Series registry: milestones by rule. Temp data dir and vault BEFORE any import.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-series-'));
const dataDir = path.join(root, 'data');
const vault = path.join(root, 'vault');
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';
const { ROUND_NUMBERS, SERIES, detectMilestones, milestoneSignals, milestoneSignalsForDates } = await import('../lib/seriesRegistry.js');

test.after(async () => { await rm(root, { recursive: true, force: true }); });

const ser = { id: 'thing', noun: 'logged thing', source: 'the thing log' };
// n events spread over distinct days of 2025, one per day
const days = (n, from = 0) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2025, 0, 1 + from + i)).toISOString().slice(0, 10));

test('the ladder starts at 10, has 100 and 1000, then goes up by 500', () => {
  assert.deepEqual(ROUND_NUMBERS.slice(0, 12), [10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000]);
  assert.deepEqual(ROUND_NUMBERS.slice(12, 15), [1500, 2000, 2500]);
});

test('crossing 100 on the date gives the 100th, with ordinal and noun', () => {
  const d = days(100);
  const out = detectMilestones(ser, { dates: d }, d[99]);
  assert.deepEqual(out, [{ id: 'series:thing:100', kind: 'milestone', label: '100th logged thing', source: 'the thing log', date: d[99] }]);
});

test('the day after crossing 100 gives nothing, and so does the day before', () => {
  const d = days(101);
  assert.deepEqual(detectMilestones(ser, { dates: d }, d[100]), []);
  assert.deepEqual(detectMilestones(ser, { dates: days(100) }, days(100)[98]), []);
});

test('crossing two ladder values in one day gives both', () => {
  const d = days(9);
  const day = '2025-06-01';
  const many = [...d, ...Array(20).fill(day)]; // 9 before, 29 on the day: crosses 10 and 25
  const ids = detectMilestones(ser, { dates: many }, day).map((s) => s.id).sort();
  assert.deepEqual(ids, ['series:thing:10', 'series:thing:25']);
});

test('a first: 0 to 1 on the date, only on that date', () => {
  const out = detectMilestones(ser, { dates: ['2025-03-03'] }, '2025-03-03');
  assert.deepEqual(out.map((s) => [s.id, s.label]), [['series:thing:first', 'First logged thing']]);
  assert.deepEqual(detectMilestones(ser, { dates: ['2025-03-03'] }, '2025-03-04'), []);
  assert.deepEqual(detectMilestones(ser, { dates: ['2025-03-03', '2025-03-05'] }, '2025-03-05'), []);
});

test('the ladder continues past 1000 in steps of 500, in label and id', () => {
  for (const n of [1000, 1500]) {
    const d = days(n);
    const [sig] = detectMilestones(ser, { dates: d }, d[n - 1]);
    assert.equal(sig.label, `${n}th logged thing`);
    assert.equal(sig.id, `series:thing:${n}`);
  }
  assert.deepEqual(detectMilestones(ser, { dates: days(1200) }, days(1200)[1199]), []);
});

test('a best: higher than every earlier value; a tie is not a best; the first value is not a best', () => {
  const data = { dates: [], best: [
    { date: '2025-01-01', value: 10, label: 'streak' },
    { date: '2025-01-05', value: 14, label: 'streak' },
    { date: '2025-01-09', value: 14, label: 'streak' },
    { date: '2025-01-12', value: 15, label: 'streak' },
    { date: '2025-01-12', value: 3, label: 'other' },
  ] };
  assert.deepEqual(detectMilestones(ser, data, '2025-01-01'), []);
  assert.deepEqual(detectMilestones(ser, data, '2025-01-09'), []);
  assert.deepEqual(detectMilestones(ser, data, '2025-01-05').map((s) => s.id), ['series:thing:best:streak']);
  const last = detectMilestones(ser, data, '2025-01-12');
  assert.deepEqual(last.map((s) => s.id), ['series:thing:best:streak']);
  assert.equal(last[0].label, 'New best streak: 15');
  assert.equal(last[0].kind, 'milestone');
});

test('empty series, a date with no event, bad input: always an array, never a throw', () => {
  assert.deepEqual(detectMilestones(ser, { dates: [] }, '2025-01-01'), []);
  assert.deepEqual(detectMilestones(ser, {}, '2025-01-01'), []);
  assert.deepEqual(detectMilestones(ser, undefined, '2025-01-01'), []);
  assert.deepEqual(detectMilestones(ser, { dates: days(30) }, '2030-01-01'), []);
  assert.deepEqual(detectMilestones(ser, { dates: ['junk', null, 5, '2025-01-01'] }, 'junk'), []);
});

test('unsorted and duplicated dates give the same answer as sorted', () => {
  const d = days(100);
  const shuffled = [...d].reverse();
  shuffled.push(d[3], d[50]); // two events on a day are two events
  const a = detectMilestones(ser, { dates: shuffled }, d[97]); // 100 reached earlier by the extra two
  assert.deepEqual(a.map((s) => s.id), ['series:thing:100']);
  assert.deepEqual(detectMilestones(ser, { dates: shuffled }, d[99]), []);
});

// ---- the real series, through their real readers, against an invented vault ----

const sessionFile = (date, n) => matter.stringify('', {
  type: 'workout-session', id: `s${n}`, date, routineId: 'push', routineName: 'Push',
  exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 60, reps: 8 }] }],
  finishedAt: `${date}T08:00:00.000Z`,
});

test('real series: logged sessions, journal entries (his own only), days with food logged', async () => {
  await mkdir(path.join(vault, 'Wiki/Health/Workouts'), { recursive: true });
  await mkdir(path.join(vault, 'Wiki/Journal'), { recursive: true });
  await mkdir(path.join(dataDir, 'food-log'), { recursive: true });

  // 10 sessions, one a day, the 10th on 2025-02-10
  for (let i = 1; i <= 10; i++) {
    const date = `2025-02-${String(i).padStart(2, '0')}`;
    await writeFile(path.join(vault, 'Wiki/Health/Workouts', `${date} Push.md`), sessionFile(date, i));
  }
  // a note in that folder that is not a session is ignored
  await writeFile(path.join(vault, 'Wiki/Health/Workouts', 'readme.md'), matter.stringify('hello', { type: 'note' }));

  // journal: his entries on the days, one by Nova that must not count
  await writeFile(path.join(vault, 'Wiki/Journal/2025-02-01.md'), '---\nupdated: 2025-02-01\n---\n\n## 09:00 · personal\n\nFirst words.\n\n## 10:00 · system · by Nova\n\nA brief.\n');
  await writeFile(path.join(vault, 'Wiki/Journal/2025-02-02.md'), '---\nupdated: 2025-02-02\n---\n\n## 09:00 · personal\n\nMore words.\n\n## 11:00 · personal\n\nEven more.\n');

  // food: three days with entries, one empty day
  for (const d of ['2025-02-01', '2025-02-02', '2025-02-03']) {
    await writeFile(path.join(dataDir, 'food-log', `${d}.json`), JSON.stringify({ date: d, entries: [{ id: 'e1', name: 'Eggs' }] }));
  }
  await writeFile(path.join(dataDir, 'food-log', '2025-02-04.json'), JSON.stringify({ date: '2025-02-04', entries: [] }));

  const get = (id) => SERIES.find((s) => s.id === id);
  const sessions = await get('sessions').read(vault);
  assert.equal(sessions.dates.length, 10);
  const journal = await get('journal').read(vault);
  assert.deepEqual([...journal.dates].sort(), ['2025-02-01', '2025-02-02', '2025-02-02']);
  const food = await get('food-days').read(vault);
  assert.deepEqual(food.dates, ['2025-02-01', '2025-02-02', '2025-02-03']);

  const on10 = await milestoneSignals(vault, '2025-02-10');
  assert.deepEqual(on10.sources, { sessions: 'ok', journal: 'ok', 'food-days': 'ok' });
  assert.deepEqual(on10.signals.map((s) => s.id), ['series:sessions:10']);
  assert.equal(on10.signals[0].label, '10th logged session');

  const on1 = await milestoneSignals(vault, '2025-02-01');
  assert.deepEqual(on1.signals.map((s) => s.id).sort(), ['series:food-days:first', 'series:journal:first', 'series:sessions:first']);
  const labels = on1.signals.map((s) => s.label).sort();
  assert.deepEqual(labels, ['First day with food logged', 'First journal entry', 'First logged session']);

  // an old record is not raised as new on a later date
  assert.deepEqual((await milestoneSignals(vault, '2025-03-01')).signals, []);
});

// ---- failure and cost ----

test('a failing reader is unreadable, contributes nothing, and never throws', async () => {
  const bad = { id: 'bad', noun: 'bad thing', source: 'bad', read: async () => { throw new Error('refused'); } };
  const good = { id: 'good', noun: 'good thing', source: 'good', read: async () => ({ dates: ['2025-01-01'] }) };
  const out = await milestoneSignals(vault, '2025-01-01', { series: [bad, good] });
  assert.deepEqual(out.sources, { bad: 'unreadable', good: 'ok' });
  assert.deepEqual(out.signals.map((s) => s.id), ['series:good:first']);
  const none = await milestoneSignals(vault, '2025-01-01', { series: [bad] });
  assert.deepEqual(none, { signals: [], sources: { bad: 'unreadable' } });
});

test('milestoneSignalsForDates reads each series once, however many dates', async () => {
  let reads = 0;
  const counting = { id: 'c', noun: 'c thing', source: 'c', read: async () => { reads++; return { dates: ['2025-01-01', '2025-01-03'] }; } };
  const dates = Array.from({ length: 22 }, (_, i) => `2025-01-${String(i + 1).padStart(2, '0')}`);
  const { byDate, sources } = await milestoneSignalsForDates(vault, dates, { series: [counting] });
  assert.equal(reads, 1);
  assert.deepEqual(sources, { c: 'ok' });
  assert.equal(Object.keys(byDate).length, 22);
  assert.deepEqual(byDate['2025-01-01'].map((s) => s.id), ['series:c:first']);
  assert.deepEqual(byDate['2025-01-02'], []);
});
