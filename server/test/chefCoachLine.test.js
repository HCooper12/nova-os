// CHEF AND COACH'S LINE ON AN ORDINARY DAY (src/chefCoachCard.js; mockup 147 frames 3 to 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chefCoachLine, talkTime } from '../../src/chefCoachCard.js';

const t = (slot, slotName, name, p, kcal, over = {}) => ({ slot, slotName, id: name.toLowerCase(), name, p, kcal, eaten: false, ...over });
const PRE = t('preworkout', 'Pre-workout', 'Rice cakes with banana and honey', 2, 150);
const M1 = t('breakfast', 'Meal 1', 'High Protein Baked Omelette', 69, 637);
const M2 = t('lunch', 'Meal 2', 'Works Burger', 66, 552, { canSwap: true, alt: { name: 'Tuna' } });
const OPEN = { slot: 'dinner', slotName: 'Meal 3', empty: true };
const day = (over = {}) => ({ kind: 'training', state: 'planned', session: { name: 'Pull A' }, ...over });

test('the approved frames, word for word', () => {
  const a = chefCoachLine({ day: day(), tiles: [PRE, { ...M1, eaten: true }, M2, OPEN], left: { p: 96, kcal: 1573 } });
  assert.deepEqual([a.head, a.log.label, a.meta.text], ['Pull A today. Rice cakes before it.', 'Log rice cakes', 'Pull A']);
  const b = chefCoachLine({ day: day({ state: 'done' }), tiles: [{ ...PRE, eaten: true }, { ...M1, eaten: true }, M2, OPEN], left: { p: 95, kcal: 1423 } });
  assert.deepEqual([b.head, b.cap.b + b.cap.t, b.log.label, b.meta.done], ['Pull A is done. Works Burger is next.', "66 g of the 95 g you have left. No rush: the day's total is what counts.", 'Log Works Burger', true]);
  const c = chefCoachLine({ day: { kind: 'rest', state: 'rest', session: null }, tiles: [{ ...PRE, off: true }, { ...M1, eaten: true }, M2, OPEN], left: { p: 96, kcal: 1573 } });
  assert.deepEqual([c.head, c.log.label, c.meta.text], ['Rest day. No pre‑workout, same target.', 'Log Works Burger', 'Rest day']);
});

test('a pre-workout is never next once he has trained: the fault that started this', () => {
  const r = chefCoachLine({ day: day({ state: 'done', session: { name: 'Push A' } }), tiles: [PRE, M1, M2, OPEN], left: { p: 165, kcal: 2200 } });
  assert.equal(r.log.slot, 'breakfast');
  assert.doesNotMatch(r.head, /Rice cakes/);
});

test('when the plan is eaten it says what is left, and when nothing is known it says nothing', () => {
  const ate = [PRE, M1, M2].map((x) => ({ ...x, eaten: true }));
  assert.equal(chefCoachLine({ day: day(), tiles: [...ate, OPEN], left: { p: 22, kcal: 638 } }).head, 'Dinner is what is left: 638 kcal and 22 g.');
  assert.equal(chefCoachLine({ day: day(), tiles: ate, left: { p: 0, kcal: -120 } }).head, 'The plan is eaten, and the day is 120 kcal over.');
  assert.equal(chefCoachLine({ day: day(), tiles: ate, left: null }).head, 'Everything in the plan is eaten.');
  assert.equal(chefCoachLine({ day: null, tiles: [OPEN] }), null);
  assert.equal(chefCoachLine({ day: null, tiles: [M2] }).head, 'Works Burger is next.', 'an unknown day claims no session');
});

test('a dish that is out is not offered to log', () => {
  const r = chefCoachLine({ day: day({ state: 'done' }), tiles: [{ ...M2, out: true, portionsLeft: 0 }], left: { p: 95, kcal: 1423 } });
  assert.deepEqual([r.log.out, r.log.label], [true, 'Open the recipe']);
  assert.match(r.cap.b, /None left/);
});

test('when they spoke, as he would say it', () => {
  const now = new Date(2026, 11, 23, 15, 0);
  assert.deepEqual([new Date(2026, 11, 23, 13, 44), new Date(2026, 11, 22, 9, 10), new Date(2026, 11, 21, 7, 30), new Date(2026, 11, 9, 0, 5)].map((d) => talkTime(d.toISOString(), now)), ['today, 1:44 pm', 'yesterday, 9:10 am', 'Monday, 7:30 am', '9 Dec, 12:05 am']);
});
