import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffRecipeEdit, shortIngredientName, portionWord } from '../../src/recipeEditDiff.js';

const base = { ingredients: ['400g cooked white rice', '2 eggs', '— Sauce —', '1 tbsp ketchup'], method: ['Cook.', 'Plate.'], macros: { p: 66, c: 80, f: 20, kcal: 552 } };

test('rice from 400 g to 450 g is one change, old to new', () => {
  const d = diffRecipeEdit(base, { ...base, ingredients: ['450g cooked white rice', '2 eggs', '— Sauce —', '1 tbsp ketchup'] });
  assert.equal(d.changes, 1);
  assert.deepEqual(d.rows[0], { kind: 'changed', name: 'cooked white rice', was: '400 g', now: '450 g' });
});

test('nothing edited is nothing changed', () => {
  assert.equal(diffRecipeEdit(base, base).changes, 0);
});

test('added and removed lines are matched by name', () => {
  const d = diffRecipeEdit(base, { ...base, ingredients: ['400g cooked white rice', '1 tbsp ketchup', '100g spinach'] });
  assert.deepEqual(d.rows.map((r) => [r.kind, r.name]), [['added', 'spinach'], ['removed', 'eggs']]);
});

test('method counts the steps that differ, macros the numbers', () => {
  const d = diffRecipeEdit(base, { ...base, method: ['Cook.', 'Plate it.', 'Eat.'], macros: { p: 66, c: 80, f: 20, kcal: 590 } });
  assert.deepEqual(d.rows.map((r) => r.kind), ['method', 'macros']);
  assert.equal(d.rows[0].steps, 2);
  assert.equal(d.rows[1].now, '590 kcal');
});

test('the held line says rice, a bowl', () => {
  assert.equal(shortIngredientName('cooked white rice'), 'rice');
  assert.equal(shortIngredientName('chicken breast'), 'chicken breast');
  assert.equal(portionWord('bowls'), 'bowl');
  assert.equal(portionWord('servings'), 'serving');
  assert.equal(portionWord(null), 'serving');
});
