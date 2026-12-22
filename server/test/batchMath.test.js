// BATCH COOKING, THE SUMS (src/batchMath.js, 22 Dec 2026). Shared by the phone
// and the server, so what he saw as he typed is what gets logged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchTotals, netWeight, checkCooked, mealOf, mealsFor, macrosOf, portionLines, leftOf, yieldWords, scaleLines, storeSplit, MACROS } from '../../src/batchMath.js';

const line = (name, grams, p, c, f, kcal) => ({ name, grams, per100: { p, c, f, kcal } });
// a pot he cooks: worked by hand below
const POT = { lines: [line('Lean beef mince', 1000, 21, 0, 7, 147), line('Jasmine rice, dry', 450, 7, 79, 1, 353), line('Frozen mixed veg', 600, 3, 9, 0.5, 56)], cookedG: 2900, meals: 6 };

test('the pot by hand: 1 kg mince, 450 g rice, 600 g veg', () => {
  const t = batchTotals(POT.lines);
  // protein 210 + 31.5 + 18 = 259.5; kcal 1470 + 1588.5 + 336 = 3394.5
  assert.equal(Math.round(t.p * 10) / 10, 259.5);
  assert.equal(Math.round(t.kcal * 10) / 10, 3394.5);
  assert.equal(t.rawG, 2050);
  const m = mealOf(POT);
  assert.equal(m.grams, 483, '2,900 g over six');
  assert.deepEqual(m.macros, { p: 43, c: 68, f: 13, kcal: 566 }, '3394.5 / 6 = 565.75');
  // a portion weighed at 380 g: 3394.5 x 380 / 2900 = 444.8
  assert.equal(Math.round(macrosOf(POT, 380).kcal), 445);
});

test('the pot comes off the scale once, however he weighed it', () => {
  assert.equal(netWeight({ net: 2900 }), 2900);
  assert.equal(netWeight({ gross: 4140, pot: 1240 }), 2900);
  assert.equal(netWeight({ gross: 1000, pot: 1240 }), null, 'a pot heavier than the reading is not a weight');
  assert.equal(netWeight({ gross: 2900 }), 2900, 'zeroed first: there is no pot to take off');
  assert.equal(netWeight({}), null);
});

test('a reading that cannot be right is refused with the reason, and an odd one is asked about', () => {
  assert.equal(checkCooked(POT.lines, 2900), null, 'heavier than raw is ordinary with rice in it');
  assert.equal(checkCooked(POT.lines, 0).bad, true);
  assert.equal(checkCooked(POT.lines, 300).bad, true);
  assert.equal(checkCooked(POT.lines, 20_000).bad, true);
  assert.equal(checkCooked([], 500).bad, true);
  const mince = [line('Lean beef mince', 1000, 21, 0, 7, 147)];
  assert.equal(checkCooked(mince, 720), null, 'meat loses about a quarter');
  const pot = checkCooked(mince, 1960);
  assert.equal(pot.bad, false);
  assert.match(pot.text, /nothing here takes on water\. Is the pot still on the scale\?/);
  assert.match(checkCooked(mince, 400).text, /is it all in the pot\?/);
});

test('a plate’s lines add up to the plate exactly, whatever the weight', () => {
  for (const g of [1, 57, 380, 483.33, 500, 1111, 2900]) {
    const lines = portionLines(POT, g);
    const want = macrosOf(POT, g);
    for (const k of MACROS) {
      const sum = Math.round(lines.reduce((s, l) => s + l.macros[k], 0) * 10) / 10;
      const target = k === 'kcal' ? Math.round(want[k]) : Math.round(want[k] * 10) / 10;
      assert.equal(sum, target, `${k} at ${g} g`);
    }
    assert.ok(lines.every((l) => MACROS.every((k) => l.macros[k] >= 0)));
  }
});

test('the same grams give the same numbers, and six meals are the pot', () => {
  const m = mealOf(POT);
  const a = portionLines(POT, m.exactG);
  assert.deepEqual(a, portionLines(POT, m.exactG));
  const six = a.reduce((s, l) => s + l.macros.kcal, 0) * 6;
  assert.ok(Math.abs(six - 3394.5) <= 3, `${six}: within half a kilocalorie a meal`);
});

test('a recipe with more lines than a plate holds loses nothing from the sum', () => {
  const many = { lines: Array.from({ length: 30 }, (_, i) => line(`thing ${i}`, 10 + i, 5, 5, 1, 50)), cookedG: 500 };
  const lines = portionLines(many, 250);
  assert.equal(lines.length, 24);
  assert.equal(lines[23].name, '7 smaller ingredients');
  assert.equal(lines.reduce((s, l) => s + l.macros.kcal, 0), Math.round(macrosOf(many, 250).kcal));
});

test('what is left: a spoonful either way is still a meal, and scraps are empty', () => {
  const meal = mealOf(POT).exactG;
  assert.deepEqual(leftOf(POT, 0), { grams: 2900, meals: 6, share: 1, empty: false });
  assert.equal(leftOf(POT, meal * 2 + 20).meals, 4, '20 g over on the last plate does not lose him a meal');
  assert.equal(leftOf(POT, meal * 2.5).meals, 3);
  assert.equal(leftOf(POT, 2880).empty, true);
  assert.equal(leftOf(POT, 5000).grams, 0, 'never below nothing');
  assert.equal(leftOf({ ...POT, meals: null }, 1000).meals, null, 'not split: grams only');
});

test('split by what he wants in each one', () => {
  assert.equal(mealsFor(POT, { protein: 50 }), 5, '259.5 g gives five meals of at least 50');
  assert.equal(mealsFor(POT, { kcal: 560 }), 6);
  assert.equal(mealsFor({ lines: [] }, { protein: 50 }), null);
});

test('a line with no weight or no figures is named, never counted as nothing', () => {
  const t = batchTotals([...POT.lines, { name: 'Sesame seeds', grams: null, per100: { p: 18, c: 23, f: 50, kcal: 573 } }, { name: 'Mystery sauce', grams: 40, per100: null }]);
  assert.deepEqual(t.uncounted, ['Sesame seeds', 'Mystery sauce']);
  assert.equal(t.rawG, 2090, 'the sauce is in the pot even though its macros are not known');
  assert.equal(yieldWords(2050, 2900), 'took on 41% as water');
  assert.equal(yieldWords(1000, 720), 'lost 28% as water');
  assert.deepEqual(scaleLines(POT.lines, 2).map((l) => l.grams), [2000, 900, 1200]);
});

test('two days in the fridge, the rest in the freezer', () => {
  assert.deepEqual(storeSplit(9), { fridge: 2, freezer: 7 });
  assert.deepEqual(storeSplit(9, 2), { fridge: 4, freezer: 5 });
  assert.deepEqual(storeSplit(1), { fridge: 1, freezer: 0 });
});
