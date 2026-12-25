// The Summary Home's food-log card on an eased day (src/vals/valsSummary.js
// foodGapCard): the gap and its question stay, the "Log a meal" order is held.
//
//   node --test src/foodGapEased.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { foodGapCard } from './vals/valsSummary.js';

const DAY = '2027-03-10';
const gap = {
  active: true, onBreak: false, daysSince: 3, sinceWord: 'Sunday', railTarget: 2000, railFrom: '25 Feb', emptyDays: 3,
  lastLog: { date: '2027-03-07', label: 'Sunday, 7 Mar' },
  rail: [{ date: '2027-03-07', letter: 'S', state: 'logged', h: 20, over: 0 }, { date: DAY, letter: 'W', state: 'today' }],
};
const held = (eased) => ({ date: DAY, stance: { eased }, hello: null, tomorrow: null });
const card = (liveOwnAccord) => foodGapCard(
  { state: { liveOwnAccord }, declareFoodBreak() {}, undoFoodBreak() {}, askAboutFoodGap() {} },
  { foodGap: gap, go: () => () => {} },
  DAY,
);

test('an ordinary day offers "Log a meal"', () => {
  assert.equal(typeof card(held(false)).logMeal, 'function');
  assert.equal(typeof card(null).logMeal, 'function', 'nothing held is an ordinary day');
});

test('an eased day keeps the card, its facts and its question, and holds the order', () => {
  const c = card(held(true));
  assert.equal(c.logMeal, null);
  assert.equal(c.meta, '3 days');
  assert.equal(c.rail.length, 2);
  assert.equal(typeof c.takeBreak, 'function');
  assert.equal(typeof c.wrong, 'function');
});

test('yesterday\'s eased copy does not ease today', () => {
  assert.equal(typeof card({ ...held(true), date: '2027-03-09' }).logMeal, 'function');
});
