// SEVERAL RECIPES AT ONCE (src/cookPlan.js). The plan must be possible with one pair of hands, and honest about being the quickest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planCook, lowerBound, mergeSame, turnsOf, splitLots, withPreheat, MIND_BUSY, MIND_IDLE } from '../../src/cookPlan.js';

const S = (id, r, mins, hands, uses = [], after = [], more = {}) => ({ id, r, say: id, mins, hands, uses, after, ...more });
const legal = (p, kit) => {
  for (let t = 0; t < p.mins; t += 1) {
    assert.ok(p.rows.filter((r) => r.at <= t && r.handsEnd > t).length <= 1, `two jobs for one pair of hands at ${t}`);
    const busy = p.rows.find((r) => r.at <= t && r.handsEnd > t), pans = p.rows.filter((r) => r.mind && r.handsEnd <= t && r.end > t).length;
    assert.ok(pans <= (busy?.whole ? 0 : busy ? MIND_BUSY : MIND_IDLE), `${pans} pans to mind at ${t}`);
    for (const u of Object.keys(kit)) assert.ok(p.rows.filter((r) => (r.uses || []).includes(u) && r.at <= t && r.end > t).length <= kit[u], `${u} is full at ${t}`);
  }
  for (const r of p.rows) for (const a of r.after) assert.ok(p.rows.find((x) => x.id === a).end <= r.at, `${r.id} started before ${a} was done`);
};

test('while one thing cooks itself, he does the next: shorter than one after another, and provably the quickest', () => {
  const steps = [S('rice', 'A', 15, 2, ['ring']), S('mix', 'A', 3, 3, [], ['rice']), S('chop', 'B', 6, 6), S('fry', 'B', 7, 7, ['ring'], ['chop'])];
  const kit = { ring: 2 }; const p = planCook(steps, { kit }); legal(p, kit);
  assert.deepEqual([p.mins, p.apart, p.saves, p.best], [18, 31, 13, true]);
});
test('a small hob makes it longer, and never breaks a rule', () => {
  const steps = [S('a', 'A', 10, 1, ['ring']), S('b', 'B', 10, 1, ['ring']), S('c', 'C', 10, 1, ['ring'])];
  assert.equal(planCook(steps, { kit: { ring: 3 } }).mins, 12);
  const one = planCook(steps, { kit: { ring: 1 } }); legal(one, { ring: 1 }); assert.equal(one.mins, 30);
});
test('he chops while the mince browns, and not while he scrambles eggs', () => {
  const kit = { ring: 4 };
  const brown = S('brown', 'A', 10, 2, ['ring'], [], { mind: true }), chop = S('chop', 'A', 6, 6);
  const p = planCook([brown, chop], { kit }); legal(p, kit); assert.equal(p.mins, 10);
  const eggs = planCook([brown, S('eggs', 'A', 8, 8, ['ring'], [], { whole: true })], { kit }); legal(eggs, kit); assert.equal(eggs.mins, 18);
});
test('two lots of mince go in two pans at once when there are rings, and one after the other when there are not', () => {
  const steps = [S('mince', 'A', 10, 2, ['ring'], [], { mind: true, lots: 2 }), S('sauce', 'A', 5, 5, [], ['mince'])];
  assert.deepEqual(splitLots(steps).map((s) => [s.id, s.after]), [['mince', []], ['mince~2', []], ['sauce', ['mince', 'mince~2']]]);
  const two = planCook(steps, { kit: { ring: 2 } }); legal(two, { ring: 2 }); assert.equal(two.mins, 17);
  const one = planCook(steps, { kit: { ring: 1 } }); legal(one, { ring: 1 }); assert.equal(one.mins, 25);
});
test('the oven is on while he preps, once for two dishes at one heat, and never cools between', () => {
  const kit = { ring: 2, oven: 2 };
  const bake = (r, temp) => [S(`prep${r}`, r, 10, 10), S(`bake${r}`, r, 20, 1, ['oven'], [`prep${r}`], { temp })];
  const p = planCook([...bake('A', 200), ...bake('B', 200)], { kit }); legal(p, kit);
  assert.equal(p.rows.filter((r) => r.heating).length, 1); assert.deepEqual(p.rows.find((r) => r.heating).for, ['A', 'B']);
  assert.ok(p.rows.find((r) => r.id === 'bakeA').at >= 12 && p.mins <= 42, `${p.mins}`);
  const q = planCook([...bake('A', 180), ...bake('B', 220)], { kit });
  const h = (id) => q.rows.find((r) => r.id === id); const spans = [[h('oven-180').at, h('bakeA').end], [h('oven-220').at, h('bakeB').end]].sort((x, y) => x[0] - y[0]);
  assert.ok(spans[0][1] <= spans[1][0], 'the second heat starts when the first dish is out');
  assert.equal(withPreheat([S('x', 'A', 5, 5)]).length, 1);
  // three dishes, two heats, one come back to by its own recipe: still a plan
  const back = planCook([S('a1', 'A', 10, 1, ['oven'], [], { temp: 220 }), S('a2', 'A', 10, 1, ['oven'], ['a1'], { temp: 160 }), S('b', 'B', 10, 1, ['oven'], ['x'], { temp: 220 }), S('x', 'B', 60, 1)], { kit }); legal(back, kit);
});
test('chopping for two dishes adds up; boiling rice for two does not', () => {
  const j = (r, more) => S(`o${r}`, r, 3, 3, [], [], { same: 'onion', ...more });
  assert.equal(mergeSame([j('A', { adds: true }), j('B', { adds: true })])[0].mins, 6); assert.equal(mergeSame([j('A'), j('B')])[0].mins, 3);
});
test('two dishes at different oven heats take turns; the same heat shares', () => {
  const o = (id, temp) => S(id, id, 20, 1, ['oven'], [], { temp }); const kit = { oven: 2 };
  assert.equal(planCook([o('a', 180), o('b', 180)], { kit }).mins, 33); assert.equal(planCook([o('a', 180), o('b', 220)], { kit }).mins, 64);
});
test('the same job in two recipes is done once, for as long as the longer', () => {
  const steps = [S('r1', 'A', 12, 2, ['ring'], [], { same: 'rice' }), S('r2', 'B', 15, 2, ['ring'], [], { same: 'rice' }), S('eat', 'B', 2, 2, [], ['r2'])];
  const m = mergeSame(steps); assert.equal(m.length, 2); assert.deepEqual([m[0].mins, m[0].for, m[1].after], [15, ['A', 'B'], ['r1']]);
  assert.deepEqual(planCook(steps, { kit: { ring: 4 } }).shared.map((x) => x.for), [['A', 'B']]);
});
test('it never claims the best it cannot prove, and a circle is refused', () => {
  const kit = { ring: 2, oven: 1 };
  for (let n = 1; n < 25; n += 1) { let q = n * 97; const r = (k) => { q = (q * 48271) % 2147483647; return q % k; };
    const steps = Array.from({ length: 9 }, (_, i) => { const mins = 2 + r(14); return S(`s${i}`, `R${i % 3}`, mins, r(mins + 1), r(3) ? ['ring'] : [], i > 2 && r(2) ? [`s${i - 3}`] : [], { mind: !!r(2), whole: !r(4) }); });
    const p = planCook(steps, { kit, tries: 1500 }); legal(p, kit); assert.ok(p.mins >= lowerBound(mergeSame(steps), kit)); assert.equal(p.best, p.mins === p.bound); }
  assert.throws(() => planCook([S('a', 'A', 1, 1, [], ['b']), S('b', 'A', 1, 1, [], ['a'])]));
});
test('his turns say what is ticking behind each one', () => {
  const p = planCook([S('rice', 'A', 15, 2, ['ring']), S('chop', 'B', 6, 6)], { kit: { ring: 1 } });
  const t = turnsOf(p); assert.deepEqual([t[1].id, t[1].behind[0].say, t[1].behind[0].left], ['chop', 'rice', 13]);
});
