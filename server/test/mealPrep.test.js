// Meal prep's deterministic helpers — quantities only when honest, the
// off-plan regulars labelled, the SHORT warning's computed fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toShoppingItems, aggregateAmounts, appendRegulars, floorFix, linesForWeek, servesThePlan, prepLines, forTheShop } from '../lib/mealPrep.js';
import { cookList, dayKinds, dayShape } from '../lib/onePlan.js';

test('amounts: same unit sums; mixed units, a missing amount or a pack form → no number; one line keeps its own', () => {
  assert.equal(aggregateAmounts(['1kg', '500g']), '~1.5kg');
  assert.equal(aggregateAmounts(['400g', '300g']), '700g');
  assert.equal(aggregateAmounts(['10 slices', '2 slices']), '12 slices');
  assert.equal(aggregateAmounts(['1 slice']), '1 slice', 'a single occurrence is verbatim');
  assert.equal(aggregateAmounts(['1 x 250g']), '1 x 250g', 'verbatim even when a pack form');
  assert.equal(aggregateAmounts(['1 x 250g', '1 x 250g']), null, 'two pack forms are not summed — a wrong quantity is worse than none');
  assert.equal(aggregateAmounts(['500g', '1 cup']), null, 'mixed units → nothing');
  assert.equal(aggregateAmounts(['2 tbsp', '1 tbsp']), null, 'spoons are not in the summable set');
  assert.equal(aggregateAmounts([]), null);
  const items = toShoppingItems([
    { qty: '', name: '1kg lean beef patties (cooked, drained)' }, { qty: '500g', name: 'lean beef patties' }, // the parser's object shape, both ways round
    '10 slices Wonder white bread', '2 slices Wonder white bread',
    'Cinnamon, to taste', 'Avocado oil', '— Assembly —', '1 hash brown', 'Hash brown',
  ]);
  const by = Object.fromEntries(items.map((i) => [i.name, i]));
  assert.equal(by['Lean beef patties'].amount, '~1.5kg');
  assert.equal(by['Wonder white bread'].amount, '12 slices');
  assert.equal(by['Cinnamon, to taste'].amount, null);
  assert.equal(by['Hash brown'].amount, null, 'one line with an amount and one without → no total claimed');
  assert.ok(!items.some((i) => /Assembly/.test(i.name)), 'section headings are not ingredients');
  assert.equal(items.filter((i) => i.name === 'Hash brown').length, 1, 'deduped by name');
});

test('off-plan regulars join the list labelled, never duplicating a recipe ingredient', () => {
  const items = [{ name: 'Greek yoghurt', category: 'Dairy & Eggs', amount: '1kg' }];
  const out = appendRegulars(items, [{ name: 'Greek yoghurt', count: 5 }, { name: 'Banana', count: 4 }, { name: 'Works Burger', count: 3 }], { exclude: ['Works Burger', 'Baked Oats'] });
  assert.equal(out.length, 2, 'a chosen recipe he logs as eaten is on-plan, not a regular');
  assert.equal(out[1].name, 'Banana');
  assert.equal(out[1].source, 'off-plan regular ×4');
  assert.ok(out[1].category, 'aisle assigned');
  assert.equal(out[0].source, undefined, 'the recipe ingredient stays unlabelled');
});

test('floorFix: the single swap that closes the most gap — only when it clears it or closes half; otherwise nothing', () => {
  const recipes = [
    { id: 'oats', name: 'Baked Oats', macros: { p: 22 } },
    { id: 'burger', name: 'Works Burger', macros: { p: 52 } },
    { id: 'pasta', name: 'Chicken Caesar Pasta', macros: { p: 46 } },
    { id: 'wrap', name: 'Chicken Wrap', macros: { p: 70 }, alternates: [{ id: 'w2', label: 'double chicken', macros: { p: 95 } }] },
    { id: 'pouch', name: 'Yoghurt pouch', macros: { p: 12 } },
  ];
  const slots = { breakfast: { id: 'oats', name: 'Baked Oats', macros: { p: 22 } }, lunch: { id: 'burger', name: 'Works Burger', macros: { p: 52 } }, snack: { id: 'pouch', name: 'Yoghurt pouch', macros: { p: 12 } } };
  const fix = floorFix({ slots, recipes, gap: 30 });
  assert.equal(fix.slot, 'snack', 'the biggest gain is swapping the 12g snack for the 70g wrap');
  assert.equal(fix.to, 'Chicken Wrap');
  assert.equal(fix.gain, 58);
  assert.equal(fix.clears, true);
  assert.equal(fix.line, 'closest fix: snack → Chicken Wrap (+58g, clears it)');
  // alternates with macros count as candidates for their own slot
  const withWrap = floorFix({ slots: { lunch: { id: 'wrap', name: 'Chicken Wrap', macros: { p: 70 } } }, recipes, gap: 40 });
  assert.equal(withWrap.to, 'Chicken Wrap (double chicken)');
  assert.equal(withWrap.gain, 25);
  assert.equal(withWrap.clears, false);
  assert.match(withWrap.line, /\+25g of the 40g gap/);
  // a swap that closes less than half the gap is noise — say the gap, stop
  assert.equal(floorFix({ slots: { lunch: { id: 'wrap', name: 'Chicken Wrap', macros: { p: 70 } } }, recipes, gap: 60 }), null);
  assert.equal(floorFix({ slots, recipes, gap: 0 }), null);
  assert.equal(floorFix({ slots: {}, recipes, gap: 30 }), null);
});

// ---- 22 Dec 2026: the prep reads the training. Five cards had been filed and
// none approved: every dish was bought once whatever the week held.
const DISH = (id, name, kcal, p) => ({ id, name, macros: { kcal, p, c: 0, f: 0 }, focus: true });
const ROTATION = {
  order: ['breakfast', 'lunch', 'snack', 'extra-3'],
  labels: { breakfast: 'Meal 1', lunch: 'Meal 2', snack: 'Snack', 'extra-3': 'Post-workout' },
  options: { breakfast: [DISH('omelette', 'Omelette', 637, 69)], lunch: [DISH('kibble', 'Boy-kibble', 800, 70)], snack: [DISH('yopro', 'YoPRO pouch', 120, 20)], 'extra-3': [DISH('shake', 'Shake', 300, 40)] },
};
const BANK = [
  { id: 'omelette', name: 'Omelette', servings: 1, ingredients: [{ qty: '', name: '4 eggs' }, { qty: '', name: '50g spinach' }] },
  { id: 'kibble', name: 'Boy-kibble', servings: 6, ingredients: [{ name: '— Bowl —', group: true }, { qty: '', name: '1 kg beef mince' }, { qty: '', name: 'Salt' }] },
  { id: 'shake', name: 'Shake', servings: 1, ingredients: [{ qty: '', name: '1/2 banana' }] },
  { id: 'yopro', name: 'YoPRO pouch', ingredients: [] },
];
const WEEK = () => dayKinds({ today: '2026-12-24', start: '2026-12-28', schedule: { tuesday: 'a', thursday: 'a', saturday: 'a' }, routines: [{ id: 'a', name: 'Push', exercises: [] }] });
const COOK = () => cookList({ week: WEEK(), shapes: { training: dayShape('training', ROTATION), rest: dayShape('rest', ROTATION) }, recipes: BANK, fridge: {}, today: '2026-12-24' });

test('each dish is counted for the days that hold it: seven omelettes, one pot, and shakes for the training days only', () => {
  const by = Object.fromEntries(COOK().map((c) => [c.recipeId, c]));
  assert.deepEqual([by.omelette.short, by.kibble.batches, by.shake.short, by.yopro.short], [7, 1, 3, 7]);
  assert.deepEqual(linesForWeek(by.omelette, BANK[0]), ['28 eggs', '350g spinach']);
  assert.deepEqual(linesForWeek(by.kibble, BANK[1]), ['1 kg beef mince', 'Salt'], 'one pot is the recipe as written, and a heading is not an ingredient');
  assert.deepEqual(linesForWeek(by.shake, BANK[2]), ['1½ banana']);
  // a recipe that does not say how many it makes keeps its amounts
  assert.deepEqual(linesForWeek({ style: 'unknown', short: 7, makes: null }, { ingredients: [{ qty: '', name: '500g beef' }] }), ['500g beef']);
});

test('the card says the week, the pot and what it covers, and points at the one change instead of ordering around it', () => {
  const cook = COOK();
  const plan = { fix: { changes: [{ slot: 'lunch', slotLabel: 'Meal 2', op: 'focus', name: 'Works Burger', was: 'Boy-kibble', days: 'every' }] }, targets: { kcal: 2200 }, shapes: { training: { whole: { kcal: 3055 }, verdict: { state: 'over' } }, rest: { verdict: { state: 'over' } } } };
  const text = prepLines({ week: WEEK(), cook, plan, treatsLeftOff: 2, busy: [{ day: 'Thursday' }] }).join(' ');
  assert.match(text, /^3 training days and 4 rest days\. Cook 1 batch of Boy-kibble \(6 meals, covering 6 of 7 days\)\./);
  assert.match(text, /3,055 kcal with your usual dinner, against 2,200\. Before you shop, I would make Meal 2 Works Burger instead of Boy-kibble\./);
  assert.match(text, /Thursday is busy and a training day, so take a cooked meal with you\./);
  assert.match(text, /2 treats you log often are left off the list\./);
  assert.doesNotMatch(text, /[—–]|undefined/);
});

test('on a cut the list holds food that serves it: fruit and protein yes, nine gingerbread Oreos no', () => {
  assert.equal(servesThePlan({ name: 'Oreo Double Stuff Gingerbread (1 cookie)', macros: { p: 0.6, f: 3.3, kcal: 70 } }, 'cut'), false, 'ginger in the name does not make it fruit');
  assert.equal(servesThePlan({ name: 'Mystery', macros: {} }, 'cut'), false, 'no numbers, no claim');
  assert.equal(servesThePlan({ name: 'Banana', macros: { p: 1.3, f: 0.4, kcal: 105 } }, 'cut'), true);
  assert.equal(servesThePlan({ name: 'High protein wrap', macros: { p: 20, kcal: 200 } }, 'cut'), true);
  assert.equal(servesThePlan({ name: 'Oreo', macros: { p: 0.6, kcal: 70 } }, 'gain'), true, 'off a cut the list is his');
});

test('a shop sells whole bananas and no ice', () => {
  assert.deepEqual(forTheShop([{ name: 'Banana', amount: '2½' }, { name: 'Ice cubes', amount: '20-25' }, { name: 'Spinach', amount: '350g' }, { name: 'Avocado', amount: '½' }]).map((i) => [i.name, i.amount]), [['Banana', '3'], ['Spinach', '350g'], ['Avocado', '1']]);
});
