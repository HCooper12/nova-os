import test from 'node:test';
import assert from 'node:assert/strict';
import { foodGap, gapDaysWords, restWords, clockWords } from '../../src/foodGap.js';
import { calorieWeek } from '../../src/calorieWeek.js';

const e = (kcal, time) => ({ name: 'x', ...(time ? { time } : {}), macros: { p: 30, c: 20, f: 10, kcal } });
const T = 2210;
const on = () => T;
// his real fortnight, 19 Dec 2026: logged 6 to 10 December, the last at 11:35 pm
const his = [
  { date: '2026-12-06', entries: [e(2000, '09:00'), e(763, '19:00')] },
  { date: '2026-12-07', entries: [e(718, '08:10')] },
  { date: '2026-12-08', entries: [e(2210, '12:00')] },
  { date: '2026-12-09', entries: [e(1105, '13:00')] },
  { date: '2026-12-10', entries: [e(500, '12:30'), e(329, '23:35')] },
];

test('his nine days: the gap is active, named from the last log, and drawn as fourteen days', () => {
  const g = foodGap({ recent: his, todayLog: { date: '2026-12-19', entries: [] }, today: '2026-12-19', targetOn: on });
  assert.equal(g.active, true);
  assert.equal(g.daysSince, 9);
  assert.equal(g.emptyDays, 8);
  assert.equal(g.sinceWord, 'Thursday 10 Dec', 'nine days back: the weekday alone is ambiguous, so it carries its date');
  assert.equal(g.sinceLong, 'Thursday 10 Dec');
  assert.equal(g.lastLog.label, '10 Dec, 11:35 pm', 'the latest time on that day, not the first');
  assert.equal(g.rail.length, 14);
  assert.equal(g.railFrom, '6 Dec');
  assert.deepEqual(g.rail.map((d) => d.state), ['logged', 'logged', 'logged', 'logged', 'logged', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'none', 'today']);
  assert.deepEqual(g.rail.map((d) => d.letter).join(''), 'SMTWTFSSMTWTFS');
  // 2,763 against 2,210 is 1.25 of the target: 50 px, its top fifth over
  assert.equal(g.rail[0].h, 50);
  assert.equal(g.rail[0].over, 0.2);
  assert.equal(g.rail[2].h, 40, 'on target sits on the line');
  assert.equal(g.rail[2].over, 0);
  assert.equal(g.back, null);
});

test('one quiet day after a logged one is just a day not logged yet; the third day without a log is the gap', () => {
  const thu = [{ date: '2026-12-10', entries: [e(2000, '20:00')] }];
  assert.equal(foodGap({ recent: thu, today: '2026-12-11' }).active, false, 'Friday: nothing logged yet today');
  assert.equal(foodGap({ recent: thu, today: '2026-12-12' }).active, false, 'Saturday: one whole empty day');
  assert.equal(foodGap({ recent: thu, today: '2026-12-13' }).active, true, 'Sunday: Friday and Saturday both empty');
});

test('a log today ends the gap, and the first log back names the day it follows', () => {
  const g = foodGap({ recent: his, todayLog: { date: '2026-12-19', entries: [e(637, '18:02')] }, today: '2026-12-19', targetOn: on });
  assert.equal(g.active, false);
  assert.equal(g.todayLogged, true);
  assert.deepEqual(g.back, { since: 'Thursday 10 Dec', emptyDays: 8 });
  assert.equal(g.rail.at(-1).kcal, 637);
  const nextDay = foodGap({ recent: [...his, { date: '2026-12-19', entries: [e(637)] }], todayLog: { date: '2026-12-20', entries: [e(500)] }, today: '2026-12-20' });
  assert.equal(nextDay.back, null, 'the day after the first log back is an ordinary day');
});

test('a break holds until the next log, which ends it without a write', () => {
  const brk = { over: '2026-12-10', at: 1 };
  assert.equal(foodGap({ recent: his, today: '2026-12-19', brk }).onBreak, true);
  assert.equal(foodGap({ recent: his, todayLog: { date: '2026-12-19', entries: [e(637)] }, today: '2026-12-19', brk }).onBreak, false, 'a log today ends it');
  const later = [...his, { date: '2026-12-20', entries: [e(800)] }];
  assert.equal(foodGap({ recent: later, today: '2026-12-24', brk }).onBreak, false, 'a break declared over an older log is over');
});

test('only an entry with numbers counts as a log, and a log that was never made claims nothing', () => {
  const g = foodGap({ recent: [...his, { date: '2026-12-15', entries: [{ name: 'note', macros: null }] }], today: '2026-12-19' });
  assert.equal(g.lastLog.date, '2026-12-10');
  const none = foodGap({ recent: [], today: '2026-12-19' });
  assert.equal(none.active, false);
  assert.equal(none.lastLog, null);
  assert.equal(none.sinceWord, null);
});

test('within six days the weekday alone says it; past that it carries its date', () => {
  const near = foodGap({ recent: [{ date: '2026-12-15', entries: [e(2000)] }], today: '2026-12-19' });
  assert.equal(near.sinceWord, 'Tuesday');
  const six = foodGap({ recent: [{ date: '2026-12-13', entries: [e(2000)] }], today: '2026-12-19' });
  assert.equal(six.sinceWord, 'Sunday');
  const seven = foodGap({ recent: [{ date: '2026-12-12', entries: [e(2000)] }], today: '2026-12-19' });
  assert.equal(seven.sinceWord, 'Saturday 12 Dec');
});

test('weeks back the last log still carries weekday and date', () => {
  const g = foodGap({ recent: [{ date: '2026-11-20', entries: [e(2000)] }], today: '2026-12-19' });
  assert.equal(g.sinceWord, 'Friday 20 Nov');
  assert.equal(g.sinceLong, 'Friday 20 Nov');
  assert.equal(g.lastLog.label, '20 Nov', 'no time on an entry, no time said');
});

test('the week names its unlogged days and what it still counts, as frame 7 says them', () => {
  const w = calorieWeek([{ date: '2026-12-10', kcal: 829 }, { date: '2026-12-19', kcal: 637 }], { targetKcal: T, today: '2026-12-19' });
  assert.equal(gapDaysWords(w.days), 'Mon to Fri');
  assert.equal(restWords(w.days), 'today and Sunday');
  const wed = calorieWeek([{ date: '2026-12-14', kcal: 1 }, { date: '2026-12-15', kcal: 1 }, { date: '2026-12-17', kcal: 1 }], { targetKcal: T, today: '2026-12-17' });
  assert.equal(gapDaysWords(wed.days), 'Wednesday');
  assert.equal(restWords(wed.days), 'today to Sunday');
  const split = calorieWeek([{ date: '2026-12-15', kcal: 1 }, { date: '2026-12-18', kcal: 1 }], { targetKcal: T, today: '2026-12-20' });
  assert.equal(gapDaysWords(split.days), 'Mon, Wed, Thu and Sat');
  assert.equal(restWords(split.days), 'today');
  assert.equal(gapDaysWords([{ state: 'logged' }]), null);
});

test('clock words', () => {
  assert.equal(clockWords('23:35'), '11:35 pm');
  assert.equal(clockWords('00:05'), '12:05 am');
  assert.equal(clockWords('12:00'), '12:00 pm');
  assert.equal(clockWords(''), null);
});

import { todayFood, gapFromState, firstFoodToday } from '../../src/foodGapState.js';

test('a dish ticked eaten counts as logged today, once, even before its log row lands', () => {
  const rotation = { options: { breakfast: [{ id: 'omelette', name: 'High Protein Baked Omelette', eaten: true, macros: { p: 69, c: 20, f: 34, kcal: 637 } }, { id: 'oats', eaten: false }] } };
  const tf = todayFood({ log: { date: '2026-12-19', entries: [] }, rotation, today: '2026-12-19' });
  assert.equal(tf.logged, true);
  assert.equal(firstFoodToday(tf).kind, 'rotation');
  assert.equal(firstFoodToday(tf).name, 'High Protein Baked Omelette');
  const landed = todayFood({ log: { date: '2026-12-19', entries: [{ name: 'High Protein Baked Omelette', source: 'rotation', slot: 'breakfast', recipeId: 'omelette', macros: { kcal: 637 } }] }, rotation, today: '2026-12-19' });
  assert.equal(landed.ticked.length, 0, 'once its row is in the log the tick is not counted twice');
  assert.equal(firstFoodToday(landed).kind, 'entry');
  const stale = todayFood({ log: { date: '2026-12-18', entries: [{ macros: { kcal: 500 } }] }, rotation: null, today: '2026-12-19' });
  assert.equal(stale.logged, false, "yesterday's log held over a midnight is not today's");
});

test('read from state: the slim days carry each day its own target, the break rides along, and nothing known claims nothing', () => {
  const st = {
    liveFoodLog: { date: '2026-12-19', entries: [] },
    liveFoodDays: his.map((d) => ({ ...d, targetKcal: d.date === '2026-12-06' ? 2100 : 2210 })),
    liveFoodRecent: null, liveRotation: null, liveFuelBreak: { over: '2026-12-10' },
  };
  const g = gapFromState(st, '2026-12-19', { targetKcal: 2210 });
  assert.equal(g.active, true);
  assert.equal(g.onBreak, true);
  assert.equal(g.rail[0].target, 2100, 'a past day against what it was set against');
  assert.equal(gapFromState({}, '2026-12-19'), null);
});
