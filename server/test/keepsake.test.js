// The moment and the keepsake (lib/keepsake.js, mockup 150). Every date is
// injected and every fixture invented; nothing reads a calendar or a model.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-keepsake-'));
const dataDir = path.join(root, 'data');
process.env.NOVA_DATA_DIR = dataDir;
process.env.CLAUDE_BIN = path.join(root, 'no-claude-here');

import test from 'node:test';
import assert from 'node:assert/strict';

const K = await import('../lib/keepsake.js');
const { validatePlan } = await import('../lib/noticing.js');
const { readLedger } = await import('../lib/ownAccordLedger.js');
const { ownAccordToday } = await import('../routes/snapshot.js');
const { _clearStanceCache } = await import('../lib/dayStance.js');
const { dateSignals } = await import('../lib/publicHolidays.js');

test.beforeEach(async () => { await rm(dataDir, { recursive: true, force: true }); _clearStanceCache(); });
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const XMAS = { id: 'holiday:au-vic:christmas-day', kind: 'public-holiday', label: 'Christmas Day', source: 'Victorian public holidays' };
const XCAL = { id: 'cal:allday:x1', kind: 'calendar-all-day', label: 'XMAS DAY!!', source: 'his calendar' };
const AUS = { id: 'holiday:au-vic:australia-day', kind: 'public-holiday', label: 'Australia Day', source: 'Victorian public holidays' };
const BDAY = { id: 'cal:allday:b1', kind: 'calendar-all-day', label: 'Birthday', source: 'his calendar' };

test('bigOf: Christmas Day and his own birthday only', () => {
  assert.equal(K.bigOf(XMAS), 'xmas');
  assert.equal(K.bigOf(XCAL), 'xmas');
  assert.equal(K.bigOf({ ...XMAS, id: 'holiday:au-vic:christmas-day-additional', label: 'Christmas Day (additional)' }), null);
  assert.equal(K.bigOf({ ...XCAL, label: 'Christmas Eve drinks' }), null);
  assert.equal(K.bigOf({ ...XMAS, id: 'holiday:au-vic:boxing-day', label: 'Boxing Day' }), null);
  assert.equal(K.bigOf(BDAY), 'bday');
  assert.equal(K.bigOf({ ...BDAY, label: 'My birthday' }), 'bday');
  assert.equal(K.bigOf({ ...BDAY, label: "Sam's birthday" }), null);
  assert.equal(K.bigOf(AUS), null);
  assert.equal(K.bigOf(null), null);
});

test('sentences and splitHello: the line stands large, the rest follows, nothing reworded', () => {
  assert.deepEqual(K.sentences('Australia Day, sir. A Tuesday holiday.'), ['Australia Day, sir.', 'A Tuesday holiday.']);
  assert.deepEqual(K.sentences('Merry Christmas! The day is yours.'), ['Merry Christmas!', 'The day is yours.']);
  const a = K.splitHello({ first: 'Australia Day, sir. A Tuesday holiday. I am keeping quiet today.', line: 'Australia Day, sir. A Tuesday holiday.' });
  assert.deepEqual(a, { line: 'Australia Day, sir. A Tuesday holiday.', lines: ['Australia Day, sir.', 'A Tuesday holiday.'], then: 'I am keeping quiet today.' });
  // a line that is not the start of the hello: code takes the first sentence
  const b = K.splitHello({ first: 'Merry Christmas! I have held my reminders for today.', line: 'Merry Xmas!' });
  assert.equal(b.line, 'Merry Christmas!');
  assert.equal(b.then, 'I have held my reminders for today.');
  assert.equal(K.splitHello({ first: 'Merry Christmas!' }).then, null);
  assert.equal(K.splitHello({ first: '' }), null);
});

test('evidenceOf and titleOf: his words first, then the table', () => {
  assert.deepEqual(K.evidenceOf([XMAS, XCAL]), { lead: 'From your calendar:', text: 'XMAS DAY!!' });
  assert.deepEqual(K.evidenceOf([AUS]), { lead: 'From', text: "Victoria's public holidays" });
  assert.deepEqual(K.evidenceOf([{ id: 'series:sessions:100', kind: 'milestone', label: '100th logged session', source: 'his training log' }]), { lead: 'From', text: 'your training log' });
  assert.equal(K.evidenceOf([]), null);
  assert.equal(K.titleOf([XCAL, XMAS]), 'Christmas Day');
  assert.equal(K.titleOf([BDAY]), 'Your birthday');
  assert.equal(K.titleOf([AUS]), 'Australia Day');
  assert.equal(K.shortTitle('Christmas Day'), 'Christmas');
  assert.equal(K.shortTitle('Australia Day'), 'Australia Day');
});

test('winOf: a round number, a first, a best (gold)', () => {
  assert.deepEqual(K.winOf([{ id: 'series:sessions:100', kind: 'milestone', label: '100th logged session', source: 'his training log' }]),
    { mark: '100', best: false, title: 'Your 100th session', evidence: { lead: 'From', text: 'your training log' } });
  assert.equal(K.winOf([{ id: 'series:journal:first', kind: 'milestone', label: 'First journal entry', source: 'his journal' }]).title, 'Your first journal entry');
  const best = K.winOf([{ id: 'series:lifts:best:bench-press', kind: 'milestone', label: 'New best Bench press: 80', source: 'his training log' }]);
  assert.equal(best.best, true);
  assert.equal(best.mark, 'Best');
  assert.equal(best.title, 'A new best: bench press');
  assert.equal(K.winOf([AUS]), null);
});

test('planMoment: a takeover for a celebration and his own day, a line for a win, nothing for a hard day', () => {
  const x = K.planMoment({ kind: 'celebration', hello: { first: 'Merry Christmas! I have held my reminders for today.', back: 'x' } }, [XMAS, XCAL]);
  assert.equal(x.size, 'takeover');
  assert.equal(x.variant, 'xmas');
  assert.equal(x.title, 'Christmas Day');
  assert.equal(x.line, 'Merry Christmas!');
  assert.deepEqual(x.evidence, { lead: 'From your calendar:', text: 'XMAS DAY!!' });
  const b = K.planMoment({ kind: 'his-own-day', hello: { first: 'Happy birthday! The day is yours, sir.' } }, [BDAY]);
  assert.equal(b.variant, 'bday');
  assert.equal(b.title, 'Your birthday');
  assert.equal(b.then, 'The day is yours, sir.');
  const q = K.planMoment({ kind: 'celebration', hello: { first: 'Australia Day, sir. A Tuesday holiday.', line: 'Australia Day, sir. A Tuesday holiday.' } }, [AUS]);
  assert.equal(q.variant, 'quiet');
  // the lights are for the wish itself: Christmas without "Merry Christmas!" is quiet
  assert.equal(K.planMoment({ kind: 'celebration', hello: { first: 'Christmas Day, sir.' } }, [XMAS]).variant, 'quiet');
  const w = K.planMoment({ kind: 'a-win', hello: { first: 'A round number, sir.' } }, [{ id: 'series:sessions:100', kind: 'milestone', label: '100th logged session', source: 'his training log' }]);
  assert.deepEqual([w.size, w.variant, w.mark], ['line', 'win', '100']);
  assert.equal(K.planMoment({ kind: 'a-hard-day', hello: { first: 'A quiet day, sir.' } }, [{ ...AUS, solemn: true }]), null);
  assert.equal(K.planMoment({ kind: 'celebration', hello: null }, [AUS]), null);
  assert.equal(K.planMoment({ kind: 'ordinary', hello: { first: 'Hello.' } }, []), null);
});

test('countdownFrom: a big day within seven, never further, never a lesser day', () => {
  const ahead = (inDays, sig, date) => ({ ...sig, inDays, date });
  const r = { ahead: [ahead(6, XMAS, '2027-12-25'), ahead(6, XCAL, '2027-12-25'), ahead(7, { ...XMAS, id: 'holiday:au-vic:boxing-day', label: 'Boxing Day' }, '2027-12-26')] };
  assert.deepEqual(K.countdownFrom(r), { date: '2027-12-25', variant: 'xmas', title: 'Christmas Day', evidence: { lead: 'From your calendar:', text: 'XMAS DAY!!' } });
  assert.equal(K.countdownFrom({ ahead: [ahead(8, XMAS, '2027-12-25')] }), null);
  assert.equal(K.countdownFrom({ ahead: [ahead(3, AUS, '2027-01-26')] }), null);
  assert.equal(K.countdownFrom({ ahead: [ahead(2, BDAY, '2027-06-02')] }).variant, 'bday');
  assert.equal(K.countdownFrom(null), null);
});

test('tableCountdown: Christmas from the table alone', () => {
  assert.equal(K.tableCountdown('2027-12-18', dateSignals).date, '2027-12-25');
  assert.equal(K.tableCountdown('2027-12-17', dateSignals), null);
  assert.equal(K.tableCountdown('2027-12-25', dateSignals), null);
});

test('beadsFor and countdownSay: code counts the days', () => {
  const b = K.beadsFor('2027-12-25', '2027-12-19');
  assert.equal(b.length, 8);
  assert.deepEqual(b.map((x) => x.label), ['S', 'S', 'M', 'T', 'W', 'T', 'F', '25']);
  assert.deepEqual(b.map((x) => x.state), ['done', 'now', '', '', '', '', '', 'day']);
  assert.equal(K.countdownSay(6, '2027-12-25'), 'Six days, sir. It falls on a Saturday.');
  assert.equal(K.countdownSay(1, '2027-12-25'), 'Tomorrow, sir. It falls on a Saturday.');
  assert.equal(K.daysBetween('2027-12-19', '2027-12-25'), 6);
  // across the clock change the calendar still counts whole days
  assert.equal(K.daysBetween('2027-03-30', '2027-04-06'), 7);
});

const XPLAN = (date = '2027-12-25') => ({
  date, kind: 'celebration', evidence: [XMAS.id, XCAL.id], ease: true,
  hello: { id: `h:${date}:1`, first: 'Merry Christmas! I have held my reminders for today.', back: 'Still Christmas, sir.' },
  moment: K.planMoment({ kind: 'celebration', hello: { first: 'Merry Christmas! I have held my reminders for today.' } }, [XMAS, XCAL]),
  countdown: null,
});

test('keepsakeView: the day, with its moment', () => {
  const { keepsake, moment } = K.keepsakeView({ today: '2027-12-25', plan: XPLAN(), yesterday: null, countdown: null });
  assert.equal(keepsake.state, 'day');
  assert.equal(keepsake.title, 'Christmas Day');
  assert.equal(keepsake.meta, 'Today');
  assert.deepEqual(keepsake.lines, ['Merry Christmas!']);
  assert.equal(keepsake.dress, null);
  assert.equal(moment.helloId, 'h:2027-12-25:1:first');
  assert.equal(moment.size, 'takeover');
  assert.equal(moment.variant, 'xmas');
  assert.equal(moment.dateLine, 'Saturday 25 December');
  assert.equal(moment.then, 'I have held my reminders for today.');
});

test('keepsakeView: counting down, from seven days out only', () => {
  const cd = { date: '2027-12-25', variant: 'xmas', title: 'Christmas Day', evidence: { lead: 'From your calendar:', text: 'XMAS DAY!!' } };
  const k = K.keepsakeView({ today: '2027-12-19', plan: null, yesterday: null, countdown: cd }).keepsake;
  assert.equal(k.state, 'countdown');
  assert.equal(k.title, 'Christmas');
  assert.equal(k.meta, 'Saturday');
  assert.equal(k.daysOut, 6);
  assert.equal(k.rollFrom, 7);
  assert.equal(k.say, 'Six days, sir. It falls on a Saturday.');
  const seven = K.keepsakeView({ today: '2027-12-18', plan: null, yesterday: null, countdown: cd }).keepsake;
  assert.equal(seven.daysOut, 7);
  assert.equal(seven.rollFrom, null);
  assert.equal(K.keepsakeView({ today: '2027-12-17', plan: null, yesterday: null, countdown: cd }).keepsake, null);
  assert.equal(K.keepsakeView({ today: '2027-12-19', plan: null, yesterday: null, countdown: null }).keepsake, null);
});

test('keepsakeView: the day after rests, and a big day\'s day after holds Home alone', () => {
  const boxing = { date: '2027-12-26', kind: 'celebration', evidence: ['holiday:au-vic:boxing-day'], hello: { id: 'h:2027-12-26:1', first: 'Boxing Day, sir.' }, moment: K.planMoment({ kind: 'celebration', hello: { first: 'Boxing Day, sir.' } }, [{ ...XMAS, id: 'holiday:au-vic:boxing-day', label: 'Boxing Day' }]) };
  const { keepsake, moment } = K.keepsakeView({ today: '2027-12-26', plan: boxing, yesterday: XPLAN(), countdown: null });
  assert.equal(keepsake.state, 'after');
  assert.equal(keepsake.title, 'Christmas');
  assert.equal(keepsake.meta, 'Yesterday');
  assert.deepEqual(keepsake.lines, ['That was Christmas, sir.']);
  assert.equal(keepsake.sub, 'I hope it was a good one.');
  assert.equal(moment, null, 'Boxing Day gives way to Christmas resting');
  const bday = { ...XPLAN('2027-06-01'), moment: K.planMoment({ kind: 'his-own-day', hello: { first: 'Happy birthday!' } }, [BDAY]) };
  assert.deepEqual(K.keepsakeView({ today: '2027-06-02', plan: null, yesterday: bday, countdown: null }).keepsake.lines, ['That was your birthday, sir.']);
  // taken off yesterday: no day after
  assert.equal(K.keepsakeView({ today: '2027-12-26', plan: null, yesterday: XPLAN(), countdown: null, takenOff: ['2027-12-25'] }).keepsake, null);
});

test('keepsakeView: taken off today keeps the card for its receipt and drops the moment', () => {
  const { keepsake, moment } = K.keepsakeView({ today: '2027-12-25', plan: XPLAN(), yesterday: null, countdown: null, takenOff: ['2027-12-25'] });
  assert.equal(keepsake.takenOff, true);
  assert.equal(moment, null);
});

test('cooldownFor: a standing take-off of the same kind within 30 days', () => {
  const rows = [{ gesture: 'taken-off', date: '2027-01-26', kind: 'celebration' }];
  assert.equal(K.cooldownFor('celebration', rows, '2027-02-10').date, '2027-01-26');
  assert.equal(K.cooldownFor('his-own-day', rows, '2027-02-10'), null);
  assert.equal(K.cooldownFor('celebration', rows, '2027-03-10'), null);
  assert.equal(K.cooldownFor('celebration', [...rows, { gesture: 'put-back', date: '2027-01-26' }], '2027-02-10'), null);
});

test('validatePlan keeps a line that starts the hello, after the big-day mark rule', () => {
  const reading = { date: '2027-12-25', signals: [{ ...XMAS, date: '2027-12-25' }], recent: [], ahead: [], sources: {} };
  const raw = { kind: 'celebration', evidence: [XMAS.id], ease: true, hello: { first: 'Merry Christmas, sir! I have held my reminders for today.', line: 'Merry Christmas, sir!', back: 'Still Christmas, sir.' }, nod: null, why: 'x' };
  const { plan } = validatePlan(raw, reading);
  assert.equal(plan.hello.first, 'Merry Christmas! I have held my reminders for today.');
  assert.equal(plan.hello.line, 'Merry Christmas!');
  const bad = validatePlan({ ...raw, hello: { ...raw.hello, line: 'Happy holidays.' } }, reading);
  assert.equal(bad.plan.hello.line, undefined);
  assert.ok(bad.refused.some((r) => r.what === 'hello line'));
});

const writePlan = async (plan) => {
  await mkdir(path.join(dataDir, 'own-accord', 'plans'), { recursive: true });
  await writeFile(path.join(dataDir, 'own-accord', 'plans', `${plan.date}.json`), JSON.stringify(plan));
};

test('the slice carries the keepsake and the moment; a plan from before Phase 2 still counts down by the table', async () => {
  await writePlan(XPLAN());
  const s = await ownAccordToday(new Date(2027, 11, 25, 9, 23));
  assert.equal(s.keepsake.state, 'day');
  assert.equal(s.moment.variant, 'xmas');
  // a Phase 1 plan on a countdown day: no `countdown` field, the table answers
  await writePlan({ date: '2027-12-19', kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null });
  const c = await ownAccordToday(new Date(2027, 11, 19, 8, 45));
  assert.equal(c.keepsake.state, 'countdown');
  assert.equal(c.keepsake.daysOut, 6);
  assert.deepEqual(c.keepsake.evidence, { lead: 'From', text: "Victoria's public holidays" });
  assert.equal(c.moment, null);
  // an ordinary day far from anything: nothing
  const o = await ownAccordToday(new Date(2027, 2, 10, 9));
  assert.equal(o.keepsake, null);
  assert.equal(o.moment, null);
});

test('take it off: a filed record with its undo, a ledger row, and Undo puts it back', async () => {
  await writePlan(XPLAN());
  const now = new Date(2027, 11, 25, 9, 30);
  const { record, changed } = await K.takeOff(now);
  assert.equal(changed, true);
  assert.equal(record.kind, 'own-accord');
  assert.equal(record.status, 'filed');
  assert.deepEqual(record.undoData, { kind: 'own-accord-take-off', date: '2027-12-25' });
  const again = await K.takeOff(now);
  assert.equal(again.changed, false, 'twice is once');
  assert.equal(again.record.id, record.id);
  const s = await ownAccordToday(now);
  assert.equal(s.keepsake.takenOff, true);
  assert.equal(s.moment, null);
  const rows = await readLedger({ now });
  assert.deepEqual(rows.filter((r) => r.gesture === 'taken-off').map((r) => [r.date, r.kind, r.ref]), [['2027-12-25', 'celebration', record.id]]);
  // the inbox rails' own undo
  const { undoFiling } = await import('../lib/inbox.js');
  assert.equal(await undoFiling(path.join(root, 'vault'), record.undoData), 'put the card back on Home');
  const back = await ownAccordToday(now);
  assert.equal(back.keepsake.takenOff, false);
  assert.equal(back.moment.helloId, 'h:2027-12-25:1:first');
  assert.ok((await readLedger({ sinceDays: 800 })).some((r) => r.gesture === 'put-back' && r.date === '2027-12-25'));
});

test('runNoticing stores the moment and the countdown, and a standing take-off of that kind withholds the card', async () => {
  const { runNoticing } = await import('../lib/noticing.js');
  const { appendLedger } = await import('../lib/ownAccordLedger.js');
  const reading = (date, over = {}) => ({ date, builtAt: `${date}T00:00:00.000Z`, signals: [], recent: [], ahead: [], sources: { calendar: 'ok' }, ...over });
  const answer = { kind: 'celebration', evidence: [AUS.id], ease: true, hello: { first: 'Australia Day, sir. A Tuesday holiday. I am keeping quiet today.', line: 'Australia Day, sir. A Tuesday holiday.', back: 'Still a holiday, sir.' }, nod: null, why: 'x' };
  const deps = (r) => ({ getReading: async () => r, runModel: async () => JSON.stringify(answer), talk: '' });
  const now = new Date(2027, 0, 26, 7);
  const plan = await runNoticing(path.join(root, 'vault'), '2027-01-26', { now, deps: deps(reading('2027-01-26', { signals: [{ ...AUS, date: '2027-01-26' }] })) });
  assert.equal(plan.moment.size, 'takeover');
  assert.deepEqual(plan.moment.lines, ['Australia Day, sir.', 'A Tuesday holiday.']);
  assert.equal(plan.moment.then, 'I am keeping quiet today.');
  assert.equal(plan.countdown, null);
  // a countdown day: the reading's ahead holds Christmas six days out
  const cd = await runNoticing(path.join(root, 'vault'), '2027-12-19', { now: new Date(2027, 11, 18, 20), deps: { getReading: async () => reading('2027-12-19', { ahead: [{ ...XMAS, date: '2027-12-25', inDays: 6 }] }), runModel: async () => JSON.stringify({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, why: 'x' }), talk: '' } });
  assert.equal(cd.countdown.date, '2027-12-25');
  // he took a celebration's card off a week ago: the next one rests
  await appendLedger({ date: '2027-02-01', gesture: 'taken-off', kind: 'celebration', at: new Date(2027, 1, 1).toISOString() });
  const later = await runNoticing(path.join(root, 'vault'), '2027-02-08', { now: new Date(2027, 1, 8, 7), deps: deps(reading('2027-02-08', { signals: [{ ...AUS, date: '2027-02-08' }] })) });
  assert.equal(later.moment, null);
  assert.ok((await readLedger({ now: new Date(2027, 1, 8, 8) })).some((r) => r.gesture === 'refused' && r.label === 'keepsake'));
});
