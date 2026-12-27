// The keepsake on Home and the day's arrival (src/keepsakeView.js): the
// slice the phone holds, shaped once for all three Home idioms.
//
//   node --test src/keepsakeView.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { keepsakeModel, threadFill, hoursLeft, momentFor, noteMomentShown, winNotice, lineParts } from './keepsakeView.js';

const T = '2027-12-25';
const at = (iso, hh, mm = 0) => { const d = new Date(`${iso}T00:00:00`); d.setHours(hh, mm); return d.getTime(); };
const slice = (over = {}) => ({
  date: T,
  stance: { eased: true, kind: 'celebration', label: 'Christmas Day', pushedAnyway: false, askedEase: false, tail: false },
  hello: { id: `h:${T}:1`, first: 'Merry Christmas! I have held my reminders for today.', back: 'Still Christmas, sir.', said: [], validUntil: new Date(`${T}T23:59:59.999`).toISOString() },
  tomorrow: { date: '2027-12-26', hello: null },
  keepsake: { id: `k:${T}`, state: 'day', date: T, title: 'Christmas Day', meta: 'Today', lines: ['Merry Christmas!'], line: 'Merry Christmas!', evidence: { lead: 'From your calendar:', text: 'XMAS DAY!!' }, variant: 'xmas', takenOff: false, dress: null },
  moment: { helloId: `h:${T}:1:first`, size: 'takeover', variant: 'xmas', date: T, dateLine: 'Saturday 25 December', title: 'Christmas Day', line: 'Merry Christmas!', lines: ['Merry Christmas!'], then: 'I have held my reminders for today.', evidence: { lead: 'From your calendar:', text: 'XMAS DAY!!' } },
  ...over,
});

test('the day: the card, the ease line and the moment', () => {
  const { card, ease, moment } = keepsakeModel({ held: slice(), today: T, now: at(T, 9, 23) });
  assert.equal(card.state, 'day');
  assert.equal(card.title, 'Christmas Day');
  assert.deepEqual(card.lines, ['Merry Christmas!']);
  assert.deepEqual(card.evidence, { lead: 'From your calendar:', text: 'XMAS DAY!!' });
  assert.equal(card.dress, null);
  assert.deepEqual(ease, { state: 'held' });
  assert.equal(moment.variant, 'xmas');
  assert.equal(moment.then, 'I have held my reminders for today.');
});

test('a dressed day: the server\'s credit reaches the card; a label-only dress (the old shape) draws nothing', () => {
  const s = slice();
  s.keepsake = { ...s.keepsake, dress: { credit: 'Dressed for Christmas, by Nova', takenDown: false, date: T } };
  assert.deepEqual(keepsakeModel({ held: s, today: T, now: at(T, 9, 23) }).card.dress, { credit: 'Dressed for Christmas, by Nova', takenDown: false });
  s.keepsake = { ...s.keepsake, dress: { label: 'Christmas' } };
  assert.equal(keepsakeModel({ held: s, today: T, now: at(T, 9, 23) }).card.dress, null);
});

test('an older server (no keepsake, no moment) draws nothing new', () => {
  const { keepsake: _k, moment: _m, ...old } = slice();
  const r = keepsakeModel({ held: old, today: T });
  assert.equal(r.card, null);
  assert.equal(r.moment, null);
  assert.deepEqual(r.ease, { state: 'held' });
  assert.deepEqual(keepsakeModel({ held: null, today: T }), { card: null, ease: null, moment: null });
});

test('yesterday\'s copy rolled over: no card, no moment (only the server knows them)', () => {
  const r = keepsakeModel({ held: slice({ date: '2027-12-24', tomorrow: { date: T, hello: { id: `h:${T}:1`, first: 'x' } } }), today: T });
  assert.equal(r.card, null);
  assert.equal(r.moment, null);
});

test('taken off: here this session or by the server, the moment goes and the card says so', () => {
  const here = keepsakeModel({ held: slice(), today: T, local: { takenOff: T } });
  assert.equal(here.card.takenOff, true);
  assert.equal(here.moment, null);
  const there = keepsakeModel({ held: slice({ keepsake: { ...slice().keepsake, takenOff: true }, moment: null }), today: T });
  assert.equal(there.card.takenOff, true);
});

test('pushed anyway: the receipt this session, nothing after a reload', () => {
  assert.deepEqual(keepsakeModel({ held: slice(), today: T, local: { pushed: T } }).ease, { state: 'pushed' });
  const pushed = slice({ stance: { ...slice().stance, pushedAnyway: true } });
  assert.equal(keepsakeModel({ held: pushed, today: T }).ease, null);
  assert.equal(keepsakeModel({ held: slice({ stance: { ...slice().stance, eased: false } }), today: T }).ease, null);
});

test('the countdown: the number, the beads and the thread', () => {
  const beads = ['F', 'S', 'S', 'M', 'T', 'W', 'T', '25'].map((label, i) => ({ label, state: i === 0 ? 'done' : i === 1 ? 'now' : i === 7 ? 'day' : '' }));
  const k = { id: 'k:2027-12-25', state: 'countdown', title: 'Christmas', meta: 'Saturday', daysOut: 6, rollFrom: 7, beads, say: 'Six days, sir. It falls on a Saturday.', evidence: { lead: 'From', text: "Victoria's public holidays" } };
  const { card, moment } = keepsakeModel({ held: slice({ date: '2027-12-19', keepsake: k, moment: null }), today: '2027-12-19' });
  assert.equal(card.daysOut, 6);
  assert.equal(card.rollFrom, 7);
  assert.equal(card.fill, '21%');
  assert.equal(card.say, 'Six days, sir. It falls on a Saturday.');
  assert.equal(moment, null);
  // a broken count draws nothing rather than a wrong number
  assert.equal(keepsakeModel({ held: slice({ date: '2027-12-19', keepsake: { ...k, daysOut: 'six' } }), today: '2027-12-19' }).card, null);
});

test('threadFill and hoursLeft', () => {
  assert.equal(threadFill([]), '0%');
  assert.equal(threadFill([{ state: 'now' }, {}, {}, {}, {}, {}, {}, { state: 'day' }]), '7%');
  assert.equal(hoursLeft(new Date(at(T, 23, 59)).toISOString(), at(T, 11, 59)), 0.5);
  assert.equal(hoursLeft('nope', at(T, 9)), 0);
});

test('the day after', () => {
  const k = { id: 'k:2027-12-25', state: 'after', title: 'Christmas', meta: 'Yesterday', lines: ['That was Christmas, sir.'], sub: 'I hope it was a good one.', leavesAt: new Date(`2027-12-26T23:59:59.999`).toISOString() };
  const { card } = keepsakeModel({ held: slice({ date: '2027-12-26', keepsake: k, moment: null }), today: '2027-12-26', now: at('2027-12-26', 12) });
  assert.equal(card.state, 'after');
  assert.equal(card.sub, 'I hope it was a good one.');
  assert.ok(card.left > 0.49 && card.left < 0.51);
});

test('momentFor: the day\'s own first hello, once per device per day', () => {
  const { moment } = keepsakeModel({ held: slice(), today: T });
  assert.equal(momentFor({ moment, helloId: `h:${T}:1:first`, today: T, shown: null }), moment);
  assert.equal(momentFor({ moment, helloId: `h:${T}:1:back`, today: T, shown: null }), null);
  const shown = noteMomentShown(null, T, `h:${T}:1:first`);
  assert.equal(momentFor({ moment, helloId: `h:${T}:1:first`, today: T, shown }), null);
  // a new day forgets
  assert.deepEqual(noteMomentShown(shown, '2027-12-26', 'h:x'), { date: '2027-12-26', ids: ['h:x'] });
});

test('winNotice: gold only for a best', () => {
  const w = { helloId: 'h:1:first', size: 'line', variant: 'win', mark: '100', title: 'Your 100th session', line: 'A round number, sir.', evidence: { lead: 'From', text: 'your training log' } };
  assert.deepEqual(winNotice(w, 'A round number, sir. I kept count so you did not have to.'), { mark: '100', best: false, title: 'Your 100th session', line: 'A round number, sir. I kept count so you did not have to.', evidence: 'From your training log' });
  assert.equal(winNotice({ ...w, variant: 'best' }).best, true);
  assert.equal(winNotice(null), null);
});

test('lineParts numbers words and letters across sentences', () => {
  const p = lineParts(['Australia Day, sir.', 'A Tuesday holiday.']);
  assert.deepEqual(p.map((s) => s.map((w) => w.i)), [[0, 1, 2], [3, 4, 5]]);
  assert.equal(lineParts(['Merry Christmas!'])[0][1].letters[0].j, 5);
});

test('the island keeps a win notice (islandCore.normalizeNotice drops unknown fields)', async () => {
  const { normalizeNotice } = await import('./islandCore.js');
  const w = { mark: '100', best: false, title: 'Your 100th session', line: 'A round number, sir.', evidence: 'From your training log' };
  assert.deepEqual(normalizeNotice({ id: 'greet', title: w.title, message: w.line, win: w }).win, w);
  assert.equal(normalizeNotice({ title: 'x' }).win, null);
});

test('the card waits for an unplayed takeover, and only for one', async () => {
  const { momentAwaits } = await import('./keepsakeView.js');
  const m = { size: 'takeover', helloId: 'h:2030-03-04:1:first' };
  assert.equal(momentAwaits({ moment: m, today: '2030-03-04', shown: null, greetedToday: false }), true);
  assert.equal(momentAwaits({ moment: m, today: '2030-03-04', shown: { date: '2030-03-04', ids: [m.helloId] }, greetedToday: false }), false);
  assert.equal(momentAwaits({ moment: m, today: '2030-03-04', shown: null, greetedToday: true }), false);
  assert.equal(momentAwaits({ moment: { ...m, size: 'line' }, today: '2030-03-04', shown: null, greetedToday: false }), false);
  assert.equal(momentAwaits({ moment: null, today: '2030-03-04', shown: null, greetedToday: false }), false);
});

// ---- 27 Dec: opened elsewhere, the moment waits for Home --------------------

test('momentPlace: plays on Home, waits on another page, is owed from Nova\'s own page', async () => {
  const { momentPlace } = await import('./keepsakeView.js');
  const D = '2030-03-04';
  const moment = { helloId: `h:${D}:1:first`, size: 'takeover', variant: 'quiet', lines: ['A line.'] };
  const at = (screen, over = {}) => momentPlace({ moment, helloId: moment.helloId, today: D, shown: null, screen, ...over });
  assert.equal(at('mission'), 'play');
  assert.equal(at('workouts'), 'wait');
  assert.equal(at('recipes'), 'wait');
  assert.equal(at('voice'), 'owe');
  assert.equal(at('workouts', { shown: { date: D, ids: [moment.helloId] } }), null, 'played here already: the hello is said as any other');
  assert.equal(at('workouts', { helloId: `h:${D}:1:back` }), null, 'the return version has no moment');
  assert.equal(at('workouts', { moment: { ...moment, size: 'line' } }), null, 'a win is one line from the top, on any page');
  assert.equal(at('workouts', { moment: null }), null, 'an ordinary day');
});

test('owedMoment: only today\'s, once, and only while the day still carries it', async () => {
  const { owedMoment } = await import('./keepsakeView.js');
  const D = '2030-03-04';
  const moment = { helloId: `h:${D}:1:first`, size: 'takeover', variant: 'quiet', lines: ['A line.'] };
  const owed = { date: D, helloId: moment.helloId };
  assert.equal(owedMoment({ moment, owed, today: D, shown: null }), moment);
  assert.equal(owedMoment({ moment, owed, today: '2030-03-05', shown: null }), null);
  assert.equal(owedMoment({ moment, owed, today: D, shown: { date: D, ids: [moment.helloId] } }), null);
  assert.equal(owedMoment({ moment: null, owed, today: D, shown: null }), null, 'taken off, or the switch turned off');
  assert.equal(owedMoment({ moment, owed: null, today: D, shown: null }), null);
});
