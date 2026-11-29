// A make-up beside a workout (mockup 128).
//
//   node --test src/makeupJoin.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { joinsSession, dayLine, JOIN_MAX } from './makeupJoin.js';

const co = (n, extra = {}) => ({ sourceRoutineName: 'Push B', exercises: Array.from({ length: n }, (_, i) => ({ exerciseId: `e${i}`, name: `Lift ${i}` })), ...extra });

test('one to three lifts join; four or more run on their own', () => {
  assert.equal(JOIN_MAX, 3);
  assert.equal(joinsSession(co(1)), true);
  assert.equal(joinsSession(co(3)), true);
  assert.equal(joinsSession(co(4)), false);
  assert.equal(joinsSession(co(0)), false);
});

test('a make-up day and "Keep it separate" never join', () => {
  assert.equal(joinsSession(co(1, { plannedAs: 'day' })), false);
  assert.equal(joinsSession(co(1, { separate: true })), false);
});

test('the day says it as one line', () => {
  assert.equal(dayLine('Legs A', [co(1)]), 'Legs A, plus 1 lift from Push B');
  assert.equal(dayLine('Legs A', [co(1), { ...co(2), sourceRoutineName: 'Pull A' }]), 'Legs A, plus 1 lift from Push B and 2 from Pull A');
  assert.equal(dayLine('Legs A', [co(5)]), 'Legs A, then the Push B make-up');
  assert.equal(dayLine('Legs A', []), 'Legs A');
  assert.equal(dayLine(null, [co(1)]), null);
});

import { makeupsToday } from './makeupJoin.js';

test("only today's one workout takes a joiner", () => {
  const now = new Date('2026-11-29T09:46:00'); // a Sunday
  const schedule = { sunday: 'legs' };
  const small = { ...co(1), forDate: '2026-11-29' };
  const big = { ...co(5), forDate: '2026-11-29', sourceRoutineName: 'Pull A' };
  const tomorrow = { ...co(1), forDate: '2026-11-30' };
  let t = makeupsToday({ routineId: 'legs', schedule, carryovers: [small, big, tomorrow], now });
  assert.deepEqual(t.join, [small]);
  assert.deepEqual(t.after, [big]);
  t = makeupsToday({ routineId: 'push', schedule, carryovers: [small], now });
  assert.deepEqual(t.join, [], 'not the routine the day runs');
  t = makeupsToday({ routineId: 'legs', schedule, dayPlans: [{ date: '2026-11-29', routineIds: ['legs', 'push'] }], carryovers: [small], now });
  assert.deepEqual(t.join, [], 'a two-workout day runs it on its own');
  assert.deepEqual(t.after, [small]);
});
