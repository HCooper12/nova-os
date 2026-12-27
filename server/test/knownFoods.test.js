// Published figures before estimates. A chain's burger was rebuilt from a bun, a
// fillet and mayo at 544 kcal while the chain's own 448 sat in the catalogue.
import test from 'node:test';
import assert from 'node:assert/strict';

const { loadKnownFoods, knownForWords, knownByBrand, priceKnown, heldBrands } = await import('../lib/knownFoods.js');

const item = (name, grams, kcal, p = 20, c = 30, f = 15) => ({ name, grams, serve: `${grams} g`, macros: { p, c, f, kcal } });
const catalogue = { brands: {
  cluck: { name: 'Cluck Palace', kind: 'fast-food', items: [item('Original Crispy Burger', 183, 448), item('Original Crispy Burger Combo - Regular', 678, 733), item('Zingadoo® Burger', 185, 450), item('Regular Chips', 120, 283), item('3 Wicked Wings', 124, 389)].map((i) => ({ ...i, brand: 'Cluck Palace' })) },
  arches: { name: 'Arches', kind: 'fast-food', items: [item('Cheeseburger', 119, 319), item('Double Cheeseburger', 176, 481), item('Fries', 72, 219), item('6pc Chicken McBits®', 97, 229)].map((i) => ({ ...i, brand: 'Arches' })) },
  shelf: { name: 'Shelf Brand', kind: 'supermarket', items: [{ ...item('Whole Wheat Biscuits', 31, 45), brand: 'Shelf Brand' }] },
} };
const products = [{ id: 'p1', name: 'Lean Beef Mince 90/10', per100: { p: 20, c: 0, f: 10, kcal: 170 }, servingGrams: 125 }];
const recipes = [{ id: 'r1', name: 'High Protein Chilli', macros: { p: 45, c: 40, f: 12, kcal: 450 } }, { id: 'r2', name: 'No numbers yet', macros: null }];
const rows = await loadKnownFoods({ catalogue, products, recipes });
const names = (w) => knownForWords(w, rows).map((r) => r.name);

test('only a chain\'s own menu counts as published: public shelf entries do not', () => {
  assert.deepEqual(heldBrands(rows), ['Cluck Palace', 'Arches']);
  assert.ok(!rows.some((r) => r.name === 'Whole Wheat Biscuits'));
  assert.ok(!rows.some((r) => r.name === 'No numbers yet'));
});

test('his words find what they could mean, nearest first', () => {
  assert.equal(names('arches double cheeseburger and fries')[0], 'Double Cheeseburger');
  assert.equal(names('original crispy burger from cluck palace')[0], 'Original Crispy Burger');
  assert.equal(names('a zingadoo burger')[0], 'Zingadoo® Burger', 'a word on one menu and in no kitchen names it alone');
  assert.equal(names('some of my high protein chilli')[0], 'High Protein Chilli');
  assert.equal(names('half a serve of my chilli')[0], 'High Protein Chilli', '"my" names a recipe by any part of it');
  assert.deepEqual(names('chilli con carne at the pub'), [], 'and without it, half a name is not enough');
  assert.deepEqual(names('two eggs on toast'), []);
});

test('a brand and an item from a photo match strictly, or not at all', () => {
  const got = (brand, name) => knownByBrand({ brand, name }, rows)?.row.name || null;
  assert.equal(got('Arches', 'Double Cheeseburger'), 'Double Cheeseburger');
  assert.equal(got('Cluck Palace', 'Zingadoo burger'), 'Zingadoo® Burger');
  assert.equal(got('Arches', '6 Chicken McBits'), '6pc Chicken McBits®');
  assert.equal(got('Arches', 'burger'), null, 'too little said');
  assert.equal(got('Some Other Place', 'Double Cheeseburger'), null);
  assert.equal(got('', 'Double Cheeseburger'), null);
});

test('another size of the same food is scaled by its weight', () => {
  const hit = knownByBrand({ brand: 'Arches', name: 'Medium Fries' }, rows);
  assert.equal(hit.row.name, 'Fries');
  assert.equal(hit.byWeight, true);
  assert.equal(priceKnown(hit.row, { n: 1, g: 108, byWeight: true }).macros.kcal, Math.round(219 * 1.5), 'one medium is not one small');
});

test('the row\'s own numbers, by the count, the weight, or one serve', () => {
  const burger = rows.find((r) => r.name === 'Double Cheeseburger');
  assert.equal(priceKnown(burger, { n: 1 }).macros.kcal, 481);
  assert.equal(priceKnown(burger, { n: 0.5 }).macros.kcal, 241);
  assert.equal(priceKnown(burger, {}).macros.kcal, 481);
  assert.match(priceKnown(burger, { n: 1 }).source, /^published by Arches: Double Cheeseburger/);
  const mince = rows.find((r) => r.kind === 'label');
  assert.equal(priceKnown(mince, { g: 250 }).macros.kcal, 425);
  assert.equal(priceKnown(mince, { n: 2 }).grams, 250, 'two serves of 125 g');
  assert.match(priceKnown(mince, { g: 250 }).source, /^your label/);
});
