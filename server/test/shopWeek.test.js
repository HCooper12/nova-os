// SHOP THIS WEEK, ONE TAP (mockup 143 frame 9, his yes 19 Dec 2026). These
// pin the plan behind the cart on the Rotation heading: one batch per dish,
// a dish already on the list left alone (with Add again), a dish with no
// lines going on as itself, joins counted and named, x2 scaling the amounts,
// and the counts and per-dish sub lines the receipt draws. Pure: no server.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { weekDishes, planWeek, weekReceipt, linesFor, nextBatches } = await import('../../src/shopWeek.js');

const idFor = (slot, gen, n) => `w${slot}${gen}x${n}`;
const recipes = [
  { id: 'cakes', name: 'Rice cakes with banana and honey', servings: 1, makes: '1 serve', ingredients: ['2 rice cakes', '1 banana', '1 tbsp honey'] },
  { id: 'omelette', name: 'High Protein Baked Omelette', servings: 4, makes: '4 serves', ingredients: ['8 eggs', '200 g spinach', '1 tsp paprika', '1 tsp onion powder', '— Topping —', '50 g feta', '2 tbsp milk', '1 tbsp oil'] },
  { id: 'parmi', name: 'Chicken Parmi Bowls', servings: 4, makes: '4 bowls', ingredients: ['800 g chicken breast', '2 tsp paprika', '1 tsp onion powder', '400 g rice'] },
  { id: 'pouch', name: 'YoPRO 20g Perform Mixed Berries pouch (175g)', servings: null, makes: null, ingredients: [] },
  { id: 'smoothie', name: 'Almond Butter Blueberry Protein Smoothie', servings: null, makes: null, ingredients: ['1 banana', '30 g almond butter'] },
];
const slots = [
  { key: 'pre', name: 'Pre-workout', hue: '255,196,107', recipeName: recipes[0].name, portionsLeft: null },
  { key: 'm1', name: 'Meal 1', hue: '0,200,255', recipeName: recipes[1].name, portionsLeft: null },
  { key: 'm2', name: 'Meal 2', hue: '10,200,100', recipeName: recipes[2].name, portionsLeft: 4 },
  { key: 'cu', name: 'Snack', hue: '150,120,255', recipeName: recipes[3].name, portionsLeft: 0 },
  { key: 'm3', name: 'Meal 3', hue: '200,100,255', recipeName: recipes[4].name, portionsLeft: 2 },
  { key: 'zz', name: 'Empty', hue: null, recipeName: null },
];
const rotation = { slots: { pre: { id: 'cakes' }, m1: { id: 'omelette' }, m2: { id: 'parmi' }, cu: { id: 'pouch' }, m3: { id: 'smoothie' } } };
const dishes = weekDishes({ slots, rotation, recipes });
const item = (id, name, source, extra = {}) => ({ id, name, amount: null, source, qty: 1, category: 'Pantry & Seasonings', ...extra });
// his list tonight: the omelette's seven lines (one of them the group label is not a line), and a banana he added by hand
const omeletteOn = ['eggs', 'spinach', 'paprika', 'onion powder', 'feta', 'milk', 'oil'].map((n, i) => item(`o${i}`, n, 'High Protein Baked Omelette'));
const base = [...omeletteOn, item('b1', 'banana', null)];
const week = (cfg = {}, items = base) => ({ dishes, base: items, memory: {}, cfg });

test('the dishes are the rotation\'s, one per filled slot, group labels left out of the lines', () => {
  assert.deepEqual(dishes.map((d) => d.key), ['pre', 'm1', 'm2', 'cu', 'm3']);
  assert.equal(linesFor(dishes[1]).lines.length, 7, 'a "— Topping —" label is not a line to buy');
  assert.equal(dishes[3].whole, true, 'a dish with no lines is a whole item');
  assert.equal(dishes[2].fridge, 4);
});

test('each dish is one batch; a dish with every line already on the list is skipped and says so', () => {
  const p = planWeek(week(), idFor);
  const by = Object.fromEntries(p.dishes.map((d) => [d.key, d]));
  assert.equal(by.m1.state, 'skipped');
  assert.equal(by.m1.sub, 'Already on your list, all 7 lines');
  assert.equal(by.m1.items.length, 0);
  assert.equal(p.skipped, 1);
  assert.equal(p.dishCount, 4);
  assert.equal(p.count, 3 + 4 + 1 + 2, 'cakes 3, parmi 4, the pouch as itself 1, smoothie 2');
  assert.equal(p.items.length, p.count);
  assert.ok(p.items.every((i) => i.qty === 1));
});

test('a dish with no lines goes on as its own name', () => {
  const p = planWeek(week(), idFor);
  const pouch = p.dishes.find((d) => d.key === 'cu');
  assert.equal(pouch.state, 'planned');
  assert.equal(pouch.items.length, 1);
  assert.equal(pouch.items[0].name, 'YoPRO 20g Perform Mixed Berries pouch (175g)');
  assert.equal(pouch.items[0].source, 'YoPRO 20g Perform Mixed Berries pouch (175g)');
  assert.match(pouch.sub, /^Goes on as itself · none in the fridge$/);
});

test('joins to food already on the list are counted and named, with the fridge shown beside them', () => {
  const p = planWeek(week(), idFor);
  const by = Object.fromEntries(p.dishes.map((d) => [d.key, d]));
  assert.equal(by.pre.joined, 1);
  assert.equal(by.pre.sub, '3 lines · banana joins yours');
  assert.equal(by.pre.tone, 'join');
  assert.equal(by.m2.joined, 2);
  assert.equal(by.m2.sub, '4 lines · 4 in the fridge · paprika joins the omelette’s, onion powder joins the omelette’s');
  // the smoothie's banana joins the one he added AND the cakes' banana planned just before it
  assert.equal(by.m3.joined, 1);
  assert.match(by.m3.sub, /^2 lines · 2 in the fridge · banana joins /);
  assert.equal(p.joins, 4);
});

test('nothing joined reads grey: a count and the fridge, never a guess at what to buy', () => {
  const p = planWeek(week({}, []), idFor);
  const pouch = p.dishes.find((d) => d.key === 'm2');
  assert.equal(pouch.tone, 'join', 'the omelette now plans in this tap, so the parmi joins it');
  const noJoin = planWeek({ dishes: dishes.filter((d) => d.key === 'm2'), base: [], memory: {}, cfg: {} }, idFor).dishes[0];
  assert.equal(noJoin.tone, 'plain');
  assert.equal(noJoin.sub, '4 lines · 4 in the fridge');
  assert.equal(noJoin.joined, 0);
});

test('x2 scales the amounts by the recipe\'s own scaler and the counts follow', () => {
  const one = planWeek(week(), idFor).dishes.find((d) => d.key === 'm2');
  const two = planWeek(week({ m2: { batches: 2, gen: 1 } }), idFor).dishes.find((d) => d.key === 'm2');
  assert.equal(two.batches, 2);
  assert.equal(two.items.length, one.items.length);
  const chicken = (d) => d.items.find((i) => /chicken/.test(i.name)).amount.replace(/\s/g, '');
  assert.equal(chicken(one), '800g');
  assert.equal(chicken(two), '1600g');
  assert.ok(two.items.every((i) => i.qty === 1), 'a scalable recipe is scaled, not counted twice');
  assert.ok(two.items.every((i, n) => i.id === `wm21x${n}`), 'a re-planned dish takes new ids, so the old lines come off by theirs');
});

test('a recipe that does not say how many it makes carries its batches on the line instead', () => {
  const two = planWeek(week({ m3: { batches: 2, gen: 1 } }), idFor).dishes.find((d) => d.key === 'm3');
  assert.deepEqual(two.items.map((i) => i.qty), [2, 2]);
  assert.deepEqual(two.items.map((i) => i.amount), ['1', '30 g'], 'amounts are as the recipe wrote them');
  const pouch = planWeek(week({ cu: { batches: 3, gen: 2 } }), idFor).dishes.find((d) => d.key === 'cu');
  assert.deepEqual(pouch.items.map((i) => i.qty), [3]);
});

test('Add again puts the skipped dish on in full; taking a dish off removes it from the plan', () => {
  const again = planWeek(week({ m1: { again: true, gen: 1 } }), idFor);
  const om = again.dishes.find((d) => d.key === 'm1');
  assert.equal(om.state, 'planned');
  assert.equal(om.items.length, 7);
  assert.equal(again.count, 10 + 7, 'the omelette\'s seven lines join the other ten');
  const off = planWeek(week({ m2: { removed: true, gen: 1 } }), idFor);
  assert.equal(off.dishes.some((d) => d.key === 'm2'), false);
  assert.equal(off.count, 3 + 1 + 2);
});

test('a dish half on the list adds only what is missing, and says how many were there', () => {
  const half = base.filter((i) => !['o5', 'o6'].includes(i.id));
  const om = planWeek(week({}, half), idFor).dishes.find((d) => d.key === 'm1');
  assert.equal(om.state, 'planned');
  assert.equal(om.items.length, 2);
  assert.match(om.sub, /^2 lines · 5 already on/);
});

test('the receipt: counts, the dish line, the stage steps, and the batch cycle', () => {
  const r = weekReceipt({ ...week(), stage: 'list', offline: false, error: null }, idFor);
  assert.equal(r.count, 10);
  assert.equal(r.of, 10);
  assert.equal(r.line, 'on your list, from 4 dishes');
  assert.deepEqual(r.steps.map((s) => [s.key, s.done]), [['phone', true], ['list', true], ['vault', false]]);
  assert.equal(r.steps[2].sending, true);
  const off = weekReceipt({ ...week(), stage: 'list', offline: true, error: null }, idFor);
  assert.equal(off.steps[2].wait, 'when your Mac is back');
  assert.match(off.note, /^No signal\. Your list has all 10 now/);
  const vault = weekReceipt({ ...week(), stage: 'vault' }, idFor);
  assert.equal(vault.steps[2].done, true);
  assert.equal(vault.note, null);
  assert.deepEqual([1, 2, 3].map((n) => nextBatches(n)), [2, 3, 1]);
});

test('every dish already on the list: nothing new, said plainly', () => {
  const only = { dishes: dishes.filter((d) => d.key === 'm1'), base, memory: {}, cfg: {}, stage: 'vault' };
  const r = weekReceipt(only, idFor);
  assert.equal(r.count, 0);
  assert.equal(r.line, 'nothing new to add, every dish is already on your list');
  assert.equal(r.canUndo, false);
});
