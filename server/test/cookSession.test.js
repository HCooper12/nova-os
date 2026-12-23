// A COOK UNDER WAY (src/cookSession.js): the kitchen's clock, not the plan's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCook } from '../../src/cookPlan.js';
import { beginCook, cookAct, cookView, cookSummary, finishAt } from '../../src/cookSession.js';

const M = 60_000, T0 = 1_000_000_000_000;
const S = (id, r, mins, hands, uses = [], after = [], more = {}) => ({ id, r, say: id, short: id, off: hands < mins ? `${id} is done` : '', mins, hands, uses, after, ...more });
const start = (steps, kit = { ring: 4 }) => { const plan = planCook(steps, { kit }); return beginCook({ id: 'c', recipes: [], rows: plan.rows, kit, plan, now: T0 }); };
const at = (m) => T0 + m * M;

test('a pan counts from when he let go of it, and what is done is said until the step after', () => {
  let s = start([S('rice', 'A', 15, 2, ['ring']), S('chop', 'A', 6, 6), S('wash', 'A', 9, 9, [], ['chop']), S('fold', 'A', 3, 3, [], ['rice', 'chop', 'wash'])]);
  assert.equal(s.turn, 'rice');
  s = cookAct(s, { type: 'done', at: at(4) }); // two minutes slow getting it on
  assert.equal(s.turn, 'chop');
  assert.equal(cookView(s, at(4)).on[0].left, 13);
  s = cookAct(s, { type: 'done', at: at(10) });
  assert.deepEqual([s.turn, cookView(s, at(16)).on[0].left, cookView(s, at(16)).off.length], ['wash', 1, 0]);
  assert.deepEqual(cookView(s, at(18)).off.map((x) => x.text), ['rice is done']);
  s = cookAct(s, { type: 'done', at: at(19) });
  assert.deepEqual([s.turn, cookView(s, at(19)).off.length], ['fold', 1], 'it finished during the step just done: still said');
  s = cookAct(s, { type: 'done', at: at(22) });
  assert.equal(cookView(s, at(22)).done, true);
});

test('with nothing to do he is told how long, and the next step begins by itself when it can', () => {
  let s = start([S('bake', 'A', 20, 1, ['oven'], [], {}), S('cut', 'A', 4, 4, [], ['bake'])], { oven: 1 });
  s = cookAct(s, { type: 'done', at: at(1) });
  const v = cookView(s, at(5));
  assert.deepEqual([v.turn, v.wait.row.id, v.wait.mins], [null, 'cut', 15]);
  assert.equal(cookAct(s, { type: 'tick', at: at(19) }).turn, null);
  s = cookAct(s, { type: 'tick', at: at(20) });
  assert.equal(s.turn, 'cut');
  assert.equal(finishAt(s, at(20)), at(24));
});

test('five more minutes moves the finish; a pan given longer holds what waits for it; back puts it all back', () => {
  let s = start([S('chop', 'A', 5, 5), S('fry', 'A', 8, 1, ['ring'], ['chop']), S('eat', 'A', 2, 2, [], ['fry'])]);
  assert.equal(finishAt(s, at(0)), at(15));
  const more = cookAct(s, { type: 'more', at: at(3) });
  assert.equal(finishAt(more, at(3)), at(20));
  assert.deepEqual(cookAct(more, { type: 'back', at: at(3) }).extra, {});
  s = cookAct(s, { type: 'done', at: at(5) }); s = cookAct(s, { type: 'done', at: at(6) });
  s = cookAct(s, { type: 'more', id: 'fry', mins: 2, at: at(7) });
  assert.equal(cookView(s, at(13)).on[0].left, 2);
  assert.equal(cookAct(s, { type: 'tick', at: at(14) }).turn, null); assert.equal(cookAct(s, { type: 'tick', at: at(15) }).turn, 'eat');
});

test('a full hob is waited for, and something else is done meanwhile', () => {
  let s = start([S('a', 'A', 10, 1, ['ring']), S('b', 'B', 10, 1, ['ring']), S('chop', 'B', 3, 3)], { ring: 1 });
  s = cookAct(s, { type: 'done', at: at(1) });
  assert.equal(s.turn, 'chop');
  s = cookAct(s, { type: 'done', at: at(4) });
  assert.deepEqual([s.turn, cookView(s, at(4)).wait.mins], [null, 6]);
});

test('resting needs no hands: it begins when the pan is off', () => {
  let s = start([S('fry', 'A', 4, 4, ['ring']), S('rest', 'A', 5, 0, [], ['fry']), S('slice', 'A', 2, 2, [], ['rest'])]);
  s = cookAct(s, { type: 'done', at: at(4) });
  assert.deepEqual([s.turn, s.began.rest, cookView(s, at(4)).wait.mins], [null, at(4), 5]);
});

test('how it went: his own times are kept, a phone left on the bench is not one of them', () => {
  let s = start([S('chop', 'A', 5, 5), S('mix', 'A', 4, 4, [], ['chop']), S('plate', 'A', 3, 3, [], ['mix'])]);
  s = cookAct(s, { type: 'done', at: at(9) }); s = cookAct(s, { type: 'done', at: at(13) }); s = cookAct(s, { type: 'done', at: at(73) });
  const r = cookSummary(s, at(80));
  assert.deepEqual([r.mins, r.planned, r.took, r.slow.row.id, r.slow.took], [73, 12, { chop: 9, mix: 4 }, 'chop', 9]);
});
