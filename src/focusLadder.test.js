// The Home focus ladder on an eased day (src/vals/valsMission.js
// focusLadder): the rungs that give orders about training or food are held;
// what he started, his own calendar and the quiet rungs stay.
//
//   node --test src/focusLadder.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { focusLadder } from './vals/valsMission.js';

const routine = { name: 'Push A', exercises: [{}, {}, {}] };
const base = (over = {}) => ({
  st: {}, app: { navigate() {}, toastMsg() {} }, go: () => () => {},
  inWorkoutWindow: false, todayRoutine: null, workoutDoneToday: false, workoutEvent: null, overdueCarryover: null,
  currentEvent: null, nextEvent: null, nowMin: 600, hour: 10, usingLiveRecipes: true, foodGap: null,
  proteinTarget: 180, proteinGap: 0, foodQuiet: false, reviewPage: null, isOffline: false,
  untilLabel: () => 'in 1h 00m', blockAction: () => () => {},
  ...over,
});
const topic = (inputs, eased) => focusLadder({ ...inputs, eased }).topic;

test('the workout slot is held on an eased day', () => {
  const i = base({ inWorkoutWindow: true, todayRoutine: routine, workoutEvent: { time: '10:00', end: '11:00', label: 'Gym' } });
  assert.equal(topic(i, false), 'workout-now');
  assert.notEqual(topic(i, true), 'workout-now');
  assert.notEqual(topic(i, true), 'routine');
});

test('"Training today" is held', () => {
  const i = base({ todayRoutine: routine });
  assert.equal(topic(i, false), 'routine');
  // held, and in its place a line that is true on a day with a session planned
  assert.equal(topic(i, true), 'eased');
});

test('the evening protein close is held', () => {
  const i = base({ hour: 19, nowMin: 19 * 60, proteinGap: 60 });
  assert.equal(topic(i, false), 'protein');
  assert.equal(topic(i, true), 'clear');
});

test('the food-log gap and the overdue carry-over are held', () => {
  const gap = base({ foodGap: { active: true, onBreak: false, sinceWord: 'Tuesday', lastLog: { label: 'Tuesday' } } });
  assert.equal(topic(gap, false), 'food-gap');
  assert.equal(topic(gap, true), 'clear');
  const carry = base({ overdueCarryover: { sourceRoutineName: 'Pull A', forDate: '2027-01-01', exercises: [{ name: 'Row' }] } });
  assert.equal(topic(carry, false), 'carryover');
  assert.equal(topic(carry, true), 'clear');
});

test('a live training or meal block is held; any other block stays', () => {
  const gym = base({ currentEvent: { time: '10:00', end: '11:00', label: 'Gym' } });
  assert.equal(topic(gym, false), 'block');
  assert.equal(topic(gym, true), 'clear');
  const meal = base({ currentEvent: { time: '10:00', end: '11:00', label: 'Lunch' } });
  assert.equal(topic(meal, false), 'block');
  assert.equal(topic(meal, true), 'clear');
  const work = base({ currentEvent: { time: '10:00', end: '11:00', label: 'Deep work' } });
  assert.equal(topic(work, true), 'block');
});

test('what he started, his calendar, a done workout and the quiet rungs stay', () => {
  const session = base({ st: { workoutSession: { routineName: 'Push A', exercises: [{ sets: [{ done: true }] }] } } });
  assert.equal(topic(session, true), 'session');
  assert.equal(topic(base({ nextEvent: { time: '15:00', label: 'Call' } }), true), 'next');
  assert.equal(topic(base({ todayRoutine: routine, workoutDoneToday: true }), true), 'workout-done');
  assert.equal(topic(base({ reviewPage: { title: 'Idea' } }), true), 'review');
  assert.equal(topic(base({ isOffline: true }), true), 'offline');
});

test('the same inputs read the same with no stance as before', () => {
  const i = base({ todayRoutine: routine, hour: 19, nowMin: 19 * 60, proteinGap: 60 });
  assert.equal(focusLadder(i).topic, 'protein');
});

test('an eased day with a session planned says nothing untrue and orders nothing', () => {
  const inputs = { st: {}, app: {}, go: () => () => {}, todayRoutine: { name: 'Session A', exercises: [{}, {}] }, workoutDoneToday: false, untilLabel: () => null, blockAction: () => null };
  const ordinary = focusLadder({ ...inputs, eased: false });
  assert.equal(ordinary.topic, 'routine');
  const day = focusLadder({ ...inputs, eased: true });
  assert.equal(day.topic, 'eased');
  assert.equal(day.accent, 'Nothing is asked of you today.');
  assert.match(day.detail, /Session A is in Train if you want it\./);
  assert.doesNotMatch(`${day.title}${day.accent}${day.detail}`, /Nothing queued|Start|queued/);
  // with no session planned the eased day falls through as an ordinary one does
  assert.equal(focusLadder({ ...inputs, todayRoutine: null, eased: true }).topic, 'clear');
});
