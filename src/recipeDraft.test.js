import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineAt, totalsOf, stepOf, amountText, ingredientText, splitWords, attachLabel, saveBody, unitWord, moveLabel, lineOfPhoto } from './recipeDraft.js';

// the bacon from his 29 Nov report: a label is ONE ingredient's numbers
const bacon = { text: '3 rashers of bacon', food: 'Bacon', count: 3, unit: 'rasher', gramsEach: 20, per100: { p: 17, c: 0.5, f: 12, kcal: 180 }, source: 'label', photo: 0 };
const eggs = { text: '2 eggs', food: 'Eggs', count: 2, unit: 'egg', gramsEach: 50, per100: { p: 12.6, c: 0.7, f: 9.5, kcal: 143 }, source: 'usda' };
const toast = { text: 'Sourdough toast', food: 'Sourdough toast', count: 2, unit: 'slice', gramsEach: 40, per100: { p: 9.6, c: 47.5, f: 1.9, kcal: 250 }, source: 'usda' };

test('a line is its per-100 g figures times its grams', () => {
  const l = lineAt(bacon);
  assert.equal(l.grams, 60);
  assert.deepEqual(l.macros, { p: 10.2, c: 0.3, f: 7.2, kcal: 108 });
});

test('changing the count rescales only that line', () => {
  assert.deepEqual(lineAt(bacon, 4).macros, { p: 13.6, c: 0.4, f: 9.6, kcal: 144 });
  assert.equal(lineAt(bacon, 4).grams, 80);
});

test('totals are the sum of the lines, divided per serve', () => {
  const lines = [lineAt(toast), lineAt(eggs), lineAt(bacon)];
  const { total, perServing } = totalsOf(lines, 1);
  assert.deepEqual(total, { p: 30.5, c: 39, f: 18.2, kcal: 451 });
  assert.deepEqual(perServing, total);
  assert.equal(totalsOf(lines, 2).perServing.kcal, 226);
  assert.equal(totalsOf(lines, 0).perServing.kcal, 451); // never divides by less than one
});

test('steps: units by one (or a half), grams by 5 or 25', () => {
  assert.equal(stepOf(bacon), 1);
  assert.equal(stepOf({ unit: 'cup', count: 0.5 }), 0.5);
  assert.equal(stepOf({ unit: 'g', count: 60 }), 5);
  assert.equal(stepOf({ unit: 'g', count: 200 }), 25);
});

test('amounts read the way he says them', () => {
  assert.equal(amountText(bacon), '3 rashers');
  assert.equal(amountText({ unit: 'g', count: 200 }), '200 g');
  assert.equal(amountText({ unit: 'cup', count: 1.5 }), '1½ cups');
  assert.equal(unitWord('slice', 1), 'slice');
  assert.equal(unitWord('patty', 2), 'patties');
});

test('the vault line names the food he said, never the label', () => {
  assert.equal(ingredientText(lineAt(bacon)), '3 rashers Bacon (60 g)');
  assert.equal(ingredientText(lineAt(eggs)), '2 Eggs (100 g)');
  assert.equal(ingredientText({ food: 'chicken breast', unit: 'g', count: 200, grams: 200 }), '200 g chicken breast');
});

test('his words split into lines at once', () => {
  assert.deepEqual(splitWords('Sourdough toast, 2 eggs and 3 rashers of bacon'), ['Sourdough toast', '2 eggs', '3 rashers of bacon']);
  assert.deepEqual(splitWords('chicken with rice + broccoli'), ['chicken', 'rice', 'broccoli']);
  assert.deepEqual(splitWords(''), []);
});

test('attaching a label takes its figures and says so', () => {
  const plain = { ...bacon, source: 'estimate', per100: { p: 10, c: 0, f: 30, kcal: 320 }, photo: null };
  const l = attachLabel(plain, { index: 1, product: 'Sample Middle Bacon', per100: { p: 17, c: 0.5, f: 12, kcal: 180 } });
  assert.equal(l.source, 'label');
  assert.equal(l.photo, 1);
  assert.equal(l.macros.kcal, 108);
  assert.equal(attachLabel(plain, { index: 2, per100: null }), plain);
});

test('the save body carries per-serve macros and the lines as text', () => {
  const body = saveBody({ name: ' Bacon & Eggs on Sourdough ', category: 'CORE DAILY MEALS', servings: 1, lines: [lineAt(toast), lineAt(eggs), lineAt(bacon)], method: ['Toast the bread.', ' '] });
  assert.equal(body.name, 'Bacon & Eggs on Sourdough');
  assert.deepEqual(body.macros, { p: 30.5, c: 39, f: 18.2, kcal: 451 });
  assert.equal(body.ingredients.length, 3);
  assert.deepEqual(body.method, ['Toast the bread.']);
  assert.equal('servings' in body, false);
  assert.equal(saveBody({ name: 'x', category: 'TREATS', servings: 4, lines: [lineAt(eggs)] }).servings, 4);
});

test('a guessed amount stops being a guess once he changes it', () => {
  const g = { ...toast, guessed: true };
  assert.equal(lineAt(g).guessed, true);
  assert.equal(lineAt(g, 3).guessed, false);
});

test('a label moves to the right line and the old line gets its own figures back', () => {
  const fall = { per100: { p: 15, c: 1, f: 14, kcal: 190 }, source: 'usda', sourceDetail: 'USDA' };
  const lines = [lineAt({ ...bacon, fallback: fall }), lineAt(eggs)];
  const photo = { index: 0, product: 'Sample Bacon', per100: bacon.per100 };
  const moved = moveLabel(lines, photo, 1);
  assert.equal(moved[0].source, 'usda');
  assert.equal(moved[0].photo, null);
  assert.equal(moved[0].macros.kcal, 114);
  assert.equal(moved[1].source, 'label');
  assert.equal(moved[1].macros.kcal, 180);
  assert.equal(lineOfPhoto(moved, 0), 1);
  const back = moveLabel(moved, photo, 0);
  assert.equal(back[1].source, 'usda');
  assert.equal(back[1].macros.kcal, eggs.per100.kcal);
  assert.equal(back[0].source, 'label');
  const off = moveLabel(back, photo, -1);
  assert.equal(lineOfPhoto(off, 0), -1);
  assert.equal(off[0].source, 'usda');
});
