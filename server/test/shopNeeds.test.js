// WHAT THE WEEK NEEDS, ON THE LIST (mockup 147 frame 7; src/shopWeek.js dishesForNeeds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dishesForNeeds, planWeek, nextBatches } from '../../src/shopWeek.js';

const D = (key, id, over = {}) => ({ key, id, name: id, source: id, slotName: key, recipe: { servings: 1 }, ingredients: [{ name: 'eggs', qty: '3' }], whole: false, fridge: null, ...over });

test('each dish goes on at the number the days ahead ask for, and a covered one stays off', () => {
  const dishes = [D('breakfast', 'omelette'), D('lunch', 'kibble', { recipe: { servings: 6 } }), D('snack', 'yopro', { whole: true, ingredients: [] }), D('dinner', 'covered'), D('pre', 'silent', { recipe: {} })];
  const out = dishesForNeeds(dishes, [
    { recipeId: 'omelette', short: 7, style: 'fresh', makes: 1 }, { recipeId: 'kibble', short: 7, style: 'cook', makes: 6, batches: 1 },
    { recipeId: 'yopro', short: 7, style: 'buy' }, { recipeId: 'covered', short: 0, style: 'cook', makes: 6 }, { recipeId: 'silent', short: 5, style: 'unknown', makes: null }, { recipeId: 'not here', short: 2, style: 'buy' }]);
  assert.deepEqual(out.map((d) => [d.id, d.batches]), [['omelette', 7], ['kibble', 1], ['yopro', 7], ['silent', 1]]);
  const p = planWeek({ dishes: out, base: [], cfg: {} }, (s, g, n) => `${s}-${g}-${n}`);
  assert.equal(p.dishes.find((d) => d.name === 'omelette').batches, 7, 'seven is allowed when the week needs seven');
  assert.equal(p.items.find((i) => /yopro/i.test(i.name)).qty, 7);
  assert.deepEqual([nextBatches(3), nextBatches(7, 7), nextBatches(6, 7)], [1, 1, 7]);
});
