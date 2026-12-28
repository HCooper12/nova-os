// HIS PRODUCT FOR AN INGREDIENT, IN EVERY RECIPE (8 Dec 2026). His ask: a
// label photographed for eggs or sourdough counts for that ingredient across
// all his recipes and every version, unless a meal has its own; and the
// fault behind it: his four-egg version of Bacon & Fried Eggs on Sourdough
// showed 444 kcal against 471 for two eggs. The numbers below are his real
// recipe, his real labels and the estimates Nova had stored for them.
// No model, no network: the breakdown and the vault are stubs.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const base = mkdtempSync(path.join(tmpdir(), 'nova-ingredients-'));
process.env.NOVA_DATA_DIR = path.join(base, 'data');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });

const test = (await import('node:test')).default;
const assert = (await import('node:assert/strict')).default;
const P = await import('../lib/products.js');
const { ingredientKey } = await import('../../src/productKey.js');
const R = await import('../lib/recipes.js');

// what Nova's breakdown and USDA gave for each of his lines (his store, 5 Dec)
const EST = {
  sourdough: { grams: 62, food: 'bread, sourdough', per100: { p: 10.8, c: 51.9, f: 2.4, kcal: 273 } },
  white: { grams: 150, food: 'egg, white, raw', per100: { p: 10.9, c: 0.7, f: 0.2, kcal: 48 } },
  egg: { each: 45, food: 'egg, whole, raw', per100: { p: 12.6, c: 0.7, f: 9.5, kcal: 139 } },
  bacon: { grams: 59, food: 'pork, cured, bacon', per100: { p: 35.7, c: 1.4, f: 43.3, kcal: 538 } },
  butter: { grams: 40, food: 'butter', per100: { p: 0.9, c: 0.1, f: 81, kcal: 717 } },
  biscoff: { grams: 300, food: 'biscoff', per100: { p: 5, c: 70, f: 20, kcal: 480 } },
};
const kindOf = (t) => (/sourdough/i.test(t) ? 'sourdough' : /white/i.test(t) ? 'white' : /egg/i.test(t) ? 'egg' : /bacon/i.test(t) ? 'bacon' : /butter/i.test(t) ? 'butter' : 'biscoff');
async function breakdown(prompt) {
  const lines = String(prompt).split('Lines:\n')[1].split('\n\n')[0].split('\n').map((l) => /^(\d+)\.\s+(.+)$/.exec(l)).filter(Boolean);
  return { lines: lines.map(([, n, t]) => { const e = EST[kindOf(t)]; const count = Number(/^\s*(\d+)/.exec(t)?.[1] || 1); return { n: Number(n), grams: e.grams || e.each * count, food: e.food, per100: e.per100 }; }) };
}

// his recipe as the vault has it, versions and all
const baconEggs = () => ({
  id: 'bacon-fried-eggs-on-sourdough', name: 'Bacon & Fried Eggs on Sourdough', servings: null, macros: { p: 32, c: 29, f: 21, kcal: 471 },
  ingredients: [{ qty: '', name: '2 slices sourdough bread (62 g)' }, { qty: '', name: '2 egg (90 g)' }, { qty: '', name: '2 rashers bacon (59 g)' }],
  alternates: [
    { id: 'extra-eggs-and-egg-whites', label: 'Extra eggs and egg whites', macros: { p: 42, c: 30, f: 17, kcal: 450 }, ingredients: ['2 slices sourdough bread (62 g)', '3 egg (135 g)', '150 g liquid egg whites', '2 rashers bacon (59 g)'] },
    { id: 'doubled-eggs-four-fried-eggs', label: 'Doubled eggs, four fried eggs', macros: { p: 35, c: 30, f: 19, kcal: 444 }, ingredients: ['2 slices sourdough bread (62 g)', '4 eggs (180 g)', '2 rashers bacon (59 g)'] },
  ],
});
const omelette = () => ({ id: 'high-protein-baked-omelette', name: 'High Protein Baked Omelette', servings: 1, macros: { p: 40, c: 5, f: 30, kcal: 450 }, ingredients: [{ qty: '', name: '4 eggs' }, { qty: '', name: '2 slices sourdough bread' }], alternates: [] });
const fold = () => ({ id: 'bacon-egg-fold', name: 'Bacon Egg Fold', servings: 1, macros: { p: 30, c: 20, f: 20, kcal: 400 }, ingredients: [{ qty: '', name: '2 whole eggs' }, { qty: '', name: '2 rashers bacon (59 g)' }], alternates: [] });
// the biscoff slice: numbers a serve, lines the whole tray, no serves written
const slice = () => ({
  id: 'biscoff-slice-with-protein', name: 'Biscoff Slice with Protein', servings: null, macros: { p: 8, c: 14, f: 10, kcal: 175 },
  ingredients: [{ qty: '', name: '40g butter' }, { qty: '', name: '300g biscoff biscuits' }],
  alternates: [
    { id: 'original', label: 'Original', macros: { p: 45, c: 75, f: 85, kcal: 1175 }, ingredients: ['40g butter', '300g biscoff biscuits'] },
    { id: 'portioned-into-7-serves', label: 'Portioned into 7 serves', macros: { p: 15, c: 28, f: 19, kcal: 345 }, ingredients: ['40g butter', '300g biscoff biscuits'] },
  ],
});

let book = [];
let written = [];
const round = (was, v) => Math.max(0, Number.isInteger(Number(was)) ? Math.round(v) : Math.round(v * 10) / 10);
async function many(v, edits) {
  const applied = [];
  for (const e of edits) {
    const r = book.find((x) => x.id === e.id);
    const ver = e.altId ? r.alternates.find((a) => a.id === e.altId) : r;
    const now = e.delta ? Object.fromEntries(['p', 'c', 'f', 'kcal'].map((k) => [k, round(ver.macros[k], ver.macros[k] + e.delta[k])])) : e.macros;
    applied.push({ id: e.id, altId: e.altId || null, was: ver.macros, now });
    ver.macros = now;
    written.push({ id: e.id, altId: e.altId || null, now });
  }
  return { written: applied.length, applied };
}
function reset(recipes) {
  book = recipes;
  written = [];
  for (const f of ['recipe-lines', 'ingredient-products.json', 'products.json', 'product-photos', 'backups']) rmSync(path.join(process.env.NOVA_DATA_DIR, f), { recursive: true, force: true });
  P._resetLinksForTest();
  P._setProductDepsForTest({ breakdown, lookup: async () => null, recipes: { loadRecipeData: async () => ({ recipes: book }), editMacrosMany: many, editRecipe: async () => {} } });
}
// his real labels
const labels = async () => ({
  eggs: await P.saveProduct({ name: 'Eggs (carton, edible portion)', per100: { p: 12.2, c: 1.3, f: 9.9, kcal: 143 }, source: 'label' }),
  bread: await P.saveProduct({ name: 'Artisan White Sourdough Sliced Bread', per100: { p: 10.3, c: 43.9, f: 1.9, kcal: 244 }, source: 'label' }),
});
const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 1, `${msg}: ${a} vs ${b}`);

test('one name for one ingredient, whatever the amount, the brackets or the plural', () => {
  for (const t of ['2 egg (90 g)', '4 eggs (180 g)', '3 egg (135 g)', '1 medium egg', '2 whole eggs', '3 large eggs', '8 eggs']) assert.equal(ingredientKey(t), 'egg', t);
  assert.equal(ingredientKey('2 slices sourdough bread (62 g)'), 'sourdough bread');
  assert.equal(ingredientKey('2 rashers bacon (59 g)'), 'bacon');
  assert.equal(ingredientKey('150 g liquid egg whites'), 'egg white');
  assert.equal(ingredientKey('300ml egg whites'), 'egg white');
  assert.equal(ingredientKey('honey (15 g, about 1 tbsp), drizzled'), 'honey');
  assert.equal(ingredientKey('1 small banana, sliced (about 100 g peeled)'), 'banana');
  // different things stay different
  assert.notEqual(ingredientKey('2 eggs'), ingredientKey('100g egg whites'));
});

// ONE MINCE (19 Dec 2026, mockup 141, his yes): his recipes named his one
// mince five ways, so his Woolworths label reached none of them
test('every way his recipes name beef mince is one ingredient; the shop and the grade are not part of it', () => {
  for (const t of ['2 kg Dovers beef mince', '250g lean mince (cooked, drained)', '500g extra lean beef mince', '1.5kg Woolworths Lean Beef Mince', '3kg lean mince', '700g Extra lean beef mince', '1 kg beef mince', 'Woolworths Lean Beef Mince 1 kg (90% meat 10% fat)']) assert.equal(ingredientKey(t), 'beef mince', t);
  assert.equal(ingredientKey('500g lean chicken mince'), 'chicken mince');
  assert.equal(ingredientKey('500g pork mince'), 'pork mince');
  assert.equal(ingredientKey('2 tbsp extra virgin olive oil'), 'extra virgin olive oil');
  assert.equal(ingredientKey('1.2 kg Coles frozen mixed veg'), 'frozen mixed veg');
  // a name already made is made again the same (stored names are read through it)
  for (const k of ['beef mince', 'egg', 'egg white', 'sourdough bread', 'corn thin', 'honey', 'chicken mince']) assert.equal(ingredientKey(k), k);
});

test('a choice stored under an old name is read under the new one, and counts in every mince recipe', async () => {
  const mince = (id, line) => ({ id, name: id, servings: 4, macros: { p: 40, c: 30, f: 10, kcal: 370 }, ingredients: [{ qty: '', name: line }, { qty: '', name: '40g butter' }], alternates: [] });
  reset([mince('lasagna', '500g extra lean beef mince'), mince('chilli', '250g lean mince (cooked, drained)'), mince('kibble', '2 kg Dovers beef mince')]);
  const woolies = await P.saveProduct({ name: 'Woolworths Lean Beef Mince 1 kg (90% meat 10% fat)', per100: { p: 20, c: 0, f: 10, kcal: 170 }, source: 'label' });
  // as it was stored before: his usual, under the old name
  writeFileSync(path.join(process.env.NOVA_DATA_DIR, 'ingredient-products.json'), JSON.stringify({ links: { 'woolworth lean beef mince': { productId: woolies.id, at: '2026-12-01T00:00:00Z' } } }));
  mkdirSync(path.join(process.env.NOVA_DATA_DIR, 'recipe-lines'), { recursive: true });
  writeFileSync(path.join(process.env.NOVA_DATA_DIR, 'recipe-lines', 'chilli.json'), JSON.stringify({ lines: {}, overrides: { 'lean mince': { productId: null, at: 'x' } }, counted: { 'lean mince': null }, calibratedKeys: ['lean mince', 'butter'] }));
  const links = await P.readLinks();
  assert.deepEqual(Object.keys(links), ['beef mince']);
  const chilli = await P.readLines('chilli');
  assert.deepEqual(Object.keys(chilli.overrides), ['beef mince']);
  assert.deepEqual(chilli.counted, { 'beef mince': null });
  assert.deepEqual(chilli.calibratedKeys, ['beef mince', 'butter']);
  // the label is the product for every mince line; the chilli has its own (none)
  const state = await P.sheetState(book[0], book);
  assert.equal(Object.values(state.lines)[0].productId, woolies.id);
  assert.equal(state.ingredients['beef mince'].uses, 3);
  assert.equal(state.ingredients['beef mince'].own, 1);
});

// 19 Dec, the rehearsal on his data: "Makes: 14 sliders = 7 meals", numbers per meal
test('a recipe whose numbers are per meal but whose lines make sliders keeps its numbers, and says why', async () => {
  const sliders = { id: 'thick-beef-sliders', name: 'Thick Beef Sliders', servings: 14, makes: '14 sliders = 7 meals', macros: { p: 58, c: 42, f: 32, kcal: 689 }, ingredients: [{ qty: '', name: '1.5kg Woolworths Lean Beef Mince' }, { qty: '', name: '40g butter' }], alternates: [] };
  reset([sliders]);
  const woolies = await P.saveProduct({ name: 'Woolworths Lean Beef Mince', per100: { p: 20, c: 0, f: 10, kcal: 170 }, source: 'label' });
  const out = await P.setIngredientProduct('/vault', { recipeId: 'thick-beef-sliders', line: '1.5kg Woolworths Lean Beef Mince', productId: woolies.id, scope: 'all' });
  assert.equal(written.length, 0);
  assert.deepEqual(book[0].macros, { p: 58, c: 42, f: 32, kcal: 689 });
  assert.equal(out.versions[0].status, 'skip');
  assert.match(out.versions[0].why, /one of 7 meals.*14 sliders/);
});

// 19 Dec, the rehearsal on his data: "250g lean mince (cooked, drained)"
test('a line weighed cooked keeps Nova’s cooked estimate, and the recipe says why', async () => {
  const chilli = { id: 'chilli-beef-rice', name: 'Chilli Beef & Rice', servings: 1, macros: { p: 60, c: 76, f: 14, kcal: 666 }, ingredients: [{ qty: '', name: '250g lean mince (cooked, drained)' }, { qty: '', name: '250g microwave rice' }], alternates: [] };
  const lasagna = { id: 'lasagna', name: 'Lasagna', servings: 4, macros: { p: 49, c: 38, f: 12, kcal: 456 }, ingredients: [{ qty: '', name: '500g extra lean beef mince' }, { qty: '', name: '115g lasagna sheets' }], alternates: [] };
  reset([chilli, lasagna]);
  const woolies = await P.saveProduct({ name: 'Woolworths Lean Beef Mince', per100: { p: 20, c: 0, f: 10, kcal: 170 }, source: 'label' });
  const out = await P.setIngredientProduct('/vault', { recipeId: 'lasagna', line: '500g extra lean beef mince', productId: woolies.id, scope: 'all' });
  assert.equal(out.versions[0].status, 'move');
  const job = await P.applyElsewhere('/vault', { keys: ['beef mince'], recipeIds: ['chilli-beef-rice'] });
  assert.equal(job.updated.length, 0);
  assert.match(job.skipped[0].why, /mince is weighed cooked.*cooked estimate/);
  const lines = await P.lineState(chilli);
  assert.deepEqual(Object.keys(lines), []);
  // and the lasagna's page counts the chilli out of where the label counts
  const sheet = await P.sheetState(lasagna, [chilli, lasagna]);
  assert.deepEqual([sheet.ingredients['beef mince'].uses, sheet.ingredients['beef mince'].cooked], [2, 1]);
  // his own choice for the meal is his, cooked or not
  assert.equal(P.productFor('beef mince', { overrides: { 'beef mince': { productId: woolies.id } } }, {}, '250g lean mince (cooked)').scope, 'meal');
});

// THE EDITOR'S COUNT (mockup 141): each line, his label or Nova's estimate
test('the editor counts each line: his label where he has one, the estimate otherwise, seasonings marked, nothing scaled', async () => {
  reset([{ id: 'kibble', name: 'Beef mince boy-kibble', servings: 6, macros: null, ingredients: [{ qty: '', name: '2 kg Dovers beef mince' }], alternates: [] }]);
  P._setProductDepsForTest({
    breakdown: async (prompt) => {
      const lines = String(prompt).split('Lines:\n')[1].split('\n\n')[0].split('\n').map((l) => /^(\d+)\.\s+(.+)$/.exec(l)).filter(Boolean);
      return { lines: lines.map(([, n, t]) => ({ n: Number(n), grams: /paprika/.test(t) ? 5 : /rice/.test(t) ? 450 : 2000, food: /rice/.test(t) ? 'rice, white, raw' : /paprika/.test(t) ? 'paprika' : 'beef, ground', per100: { p: 7, c: 80, f: 1, kcal: 357 } })) };
    },
    lookup: async (food) => (food === 'rice, white, raw' ? { matched: 'Rice, white, long-grain, raw', per100g: { p: 7.1, c: 80, f: 0.7 } } : null),
    recipes: { loadRecipeData: async () => ({ recipes: book }), editMacrosMany: many, editRecipe: async () => {} },
  });
  const woolies = await P.saveProduct({ name: 'Woolworths Lean Beef Mince', per100: { p: 20, c: 0, f: 10, kcal: 170 }, source: 'label' });
  writeFileSync(path.join(process.env.NOVA_DATA_DIR, 'ingredient-products.json'), JSON.stringify({ links: { 'beef mince': { productId: woolies.id, at: 'x' } } }));
  // the editor's lines, one of them not saved yet
  const c = await P.countLines('/vault', { recipeId: 'kibble', ingredients: ['2 kg Dovers beef mince', '450 g jasmine rice', 'paprika'], servings: 6 });
  assert.equal(c.servings, 6);
  const [mince, rice, paprika] = c.rows;
  assert.equal(mince.from, 'product');
  assert.equal(mince.product.id, woolies.id);
  assert.deepEqual(mince.whole, { p: 400, c: 0, f: 200, kcal: 3400 });
  assert.equal(rice.from, 'estimate');
  assert.equal(rice.source, 'Rice, white, long-grain, raw');
  assert.equal(rice.seasoning, false);
  assert.equal(paprika.from, 'estimate');
  assert.equal(paprika.source, 'no database match');
  assert.equal(paprika.seasoning, true);
  assert.equal(c.labels, 1);
  assert.equal(c.estimates, 2);
  // the sums are code's: whole recipe, then per meal
  // (each row is rounded for show; the sum is of the exact amounts)
  const kcal = 3400 + rice.whole.kcal + paprika.whole.kcal;
  near(c.whole.kcal, kcal, 'whole kcal');
  near(c.perServing.kcal, kcal / 6, 'kcal a meal');
  assert.equal(c.perServing.p, Math.round((400 + 450 * 0.071 + 5 * 0.07) / 6));
});

test('a label chosen in the editor for a line not saved yet is kept for its ingredient, and writes no numbers', async () => {
  reset([{ id: 'kibble', name: 'Beef mince boy-kibble', servings: 6, macros: null, ingredients: [{ qty: '', name: '2 kg Dovers beef mince' }], alternates: [] }]);
  const rice = await P.saveProduct({ name: 'SunRice Jasmine', per100: { p: 7, c: 79, f: 0.5, kcal: 350 }, source: 'label' });
  const out = await P.setIngredientProduct('/vault', { recipeId: 'kibble', line: '450 g jasmine rice', productId: rice.id, scope: 'meal' });
  assert.equal(out.key, 'jasmine rice');
  assert.equal(written.length, 0);
  assert.equal((await P.readLines('kibble')).overrides['jasmine rice'].productId, rice.id);
  const all = await P.setIngredientProduct('/vault', { recipeId: 'kibble', line: '450 g jasmine rice', productId: rice.id, scope: 'all' });
  assert.equal((await P.readLinks())['jasmine rice'].productId, rice.id);
  assert.deepEqual(all.versions, []);
});

test('his four-egg version counts four eggs: two more than the original, exactly, from his egg label', async () => {
  reset([baconEggs()]);
  const { eggs, bread } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 slices sourdough bread (62 g)', productId: bread.id, scope: 'all' });
  const main = book[0].macros;
  // the versions Nova had worked out with the old calibration, worked out again
  const fix = await P.repairVersions('/vault');
  const four = book[0].alternates.find((a) => a.id === 'doubled-eggs-four-fried-eggs').macros;
  const extra = book[0].alternates.find((a) => a.id === 'extra-eggs-and-egg-whites').macros;
  // two more eggs of his: 90 g × his label
  near(four.kcal - main.kcal, 0.9 * 143, 'kcal of two eggs');
  near(four.p - main.p, 0.9 * 12.2, 'protein of two eggs');
  near(four.f - main.f, 0.9 * 9.9, 'fat of two eggs');
  assert.ok(four.kcal > main.kcal, `the four-egg version is more than the two-egg one (${four.kcal} vs ${main.kcal})`);
  // one more egg and 150 g of egg whites (no label: the plain estimate)
  near(extra.kcal - main.kcal, 0.45 * 143 + 1.5 * 48, 'kcal of an egg and the whites');
  near(extra.p - main.p, 0.45 * 12.2 + 1.5 * 10.9, 'protein of an egg and the whites');
  assert.equal(fix.edits.length, 2);
  assert.ok(fix.edits.every((e) => e.altId), 'never the recipe\'s own numbers');
  // and the page shows his labels on every version's lines
  const lines = await P.lineState(book[0]);
  assert.equal(lines['eggs 180 g']?.product, 'Eggs (carton, edible portion)');
  assert.equal(lines['egg 135 g']?.scope, 'all');
  assert.equal(lines['sourdough bread 62 g']?.product, 'Artisan White Sourdough Sliced Bread');
});

test('a label used in one recipe reaches every recipe with that ingredient; a meal with its own keeps it', async () => {
  const om = omelette();
  const fd = fold();
  reset([baconEggs(), om, fd]);
  const { eggs } = await labels();
  const other = await P.saveProduct({ name: 'Farm Pride Free Range Eggs', per100: { p: 13, c: 0.5, f: 10, kcal: 150 }, source: 'label' });
  // the fold uses its own eggs
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-egg-fold', line: '2 whole eggs', productId: other.id, scope: 'meal' });
  const foldBefore = { ...book[2].macros };
  const out = await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  assert.deepEqual(out.others.sort(), ['bacon-egg-fold', 'high-protein-baked-omelette']);
  const omBefore = { ...book[1].macros };
  const r = await P.applyElsewhere('/vault', { keys: [out.key], recipeIds: out.others });
  assert.deepEqual(r.updated.map((u) => u.id), ['high-protein-baked-omelette']);
  assert.ok(!r.updated.some((u) => u.id === 'bacon-egg-fold'), 'the fold counts its own eggs already');
  assert.deepEqual(book[2].macros, foldBefore, 'his own eggs for the fold stay');
  assert.notDeepEqual(book[1].macros, omBefore, 'the omelette now counts his eggs');
  // the omelette's egg share is his label now: its four eggs are 180 g, the estimate's grams
  const store = await P.readLines('high-protein-baked-omelette');
  const c = P.computeRecipe(om, store, await P.listProducts(), { links: await P.readLinks() });
  assert.equal(c.rows.find((x) => x.key === 'egg').product.name, 'Eggs (carton, edible portion)');
  // one Undo takes back the choice and every recipe it reached
  const undo = { ...out.undo, edits: [...out.undo.edits, ...r.undo], counted: { ...r.counted, ...out.undo.counted } };
  await P.undoLink('/vault', undo);
  assert.deepEqual(book[1].macros, omBefore);
  assert.equal((await P.readLinks()).egg, undefined);
  assert.deepEqual((await P.readLines('high-protein-baked-omelette')).counted, {}, 'and the omelette counts the estimate again');
});

test('a recipe Nova never touched gets the label he already gave; running it again moves nothing', async () => {
  reset([baconEggs()]);
  const { eggs } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  // the omelette arrives afterwards (or was never broken down)
  book.push(omelette());
  const before = { ...book[1].macros };
  const first = await P.applyElsewhere('/vault', { keys: ['egg'] });
  assert.deepEqual([...new Set(first.updated.map((u) => u.id))], ['high-protein-baked-omelette']);
  assert.notDeepEqual(book[1].macros, before);
  assert.equal((await P.readLines('high-protein-baked-omelette')).counted.egg, eggs.id);
  written = [];
  const again = await P.applyElsewhere('/vault', { keys: ['egg'] });
  assert.equal(again.updated.length, 0);
  assert.deepEqual(written, [], 'nothing written the second time');
});

test('this meal only, then back to his usual: no other recipe moves', async () => {
  reset([baconEggs(), omelette()]);
  const { eggs } = await labels();
  const other = await P.saveProduct({ name: 'Farm Pride Free Range Eggs', per100: { p: 13, c: 0.5, f: 10, kcal: 150 }, source: 'label' });
  await P.setIngredientProduct('/vault', { recipeId: 'high-protein-baked-omelette', line: '4 eggs', productId: eggs.id, scope: 'all' });
  const om = { ...book[1].macros };
  written = [];
  const meal = await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '4 eggs (180 g)', productId: other.id, scope: 'meal' });
  assert.deepEqual(meal.others, [], 'a meal\'s own product goes nowhere else');
  assert.ok(written.every((w) => w.id === 'bacon-fried-eggs-on-sourdough'));
  assert.deepEqual(book[1].macros, om);
  assert.equal((await P.lineState(book[0]))['egg 90 g'].scope, 'meal', 'chosen on a version, it is the meal\'s: every version shares it');
  assert.equal((await P.lineState(book[0]))['egg 90 g'].product, 'Farm Pride Free Range Eggs');
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: null, scope: 'usual' });
  assert.equal((await P.lineState(book[0]))['egg 90 g'].product, 'Eggs (carton, edible portion)');
  assert.equal((await P.lineState(book[0]))['egg 90 g'].scope, 'all');
});

test('a recipe portioned in ways Nova cannot see keeps its numbers: the biscoff slice and its versions', async () => {
  reset([slice()]);
  const butter = await P.saveProduct({ name: 'Western Star Butter', per100: { p: 0.8, c: 0.5, f: 82, kcal: 740 }, source: 'label' });
  const before = JSON.stringify(book[0]);
  const out = await P.setIngredientProduct('/vault', { recipeId: 'biscoff-slice-with-protein', line: '40g butter', productId: butter.id, scope: 'all' });
  assert.equal(JSON.stringify(book[0]), before, 'nothing written');
  assert.ok(out.versions.every((v) => v.status === 'skip'));
  assert.match(out.versions.find((v) => !v.altId).why, /too far apart/);
  // and his choice is still kept for every other recipe with butter
  assert.equal((await P.readLinks()).butter.productId, butter.id);
});

test('the links made before 8 Dec move to his usual products once, a copy kept, a clash kept as that meal\'s own', async () => {
  reset([]);
  const old = await P.saveProduct({ name: 'Old Eggs', per100: { p: 12, c: 1, f: 10, kcal: 140 }, source: 'typed' });
  await new Promise((r) => setTimeout(r, 5));
  const { eggs } = await labels();
  // the newest choice of eggs is his usual; the older one stays that meal's
  const dir = path.join(process.env.NOVA_DATA_DIR, 'recipe-lines');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ lines: { 'egg 90 g': { text: '2 egg (90 g)', grams: 90, productId: eggs.id } }, calibration: { p: 1, c: 1, f: 1, kcal: 1 } }));
  writeFileSync(path.join(dir, 'b.json'), JSON.stringify({ lines: { egg: { text: '3 eggs', grams: 150, count: 3, productId: old.id } } }));
  const links = await P.readLinks();
  assert.equal(links.egg.productId, eggs.id);
  const a = await P.readLines('a');
  const b = await P.readLines('b');
  assert.equal(a.lines['egg 90 g'].productId, undefined);
  assert.equal(a.overrides?.egg, undefined);
  assert.equal(b.overrides.egg.productId, old.id);
  assert.equal(a.wrote, true);
  assert.equal(readdirSync(path.join(process.env.NOVA_DATA_DIR, 'backups')).filter((f) => f.startsWith('recipe-lines-before-ingredients')).length, 1);
  P._resetLinksForTest();
  await P.readLinks();
  assert.equal(readdirSync(path.join(process.env.NOVA_DATA_DIR, 'backups')).length, 1, 'once');
});

test('the label photo is kept with its product, so he can see it later', async () => {
  reset([]);
  const img = path.join(base, 'label.jpg');
  writeFileSync(img, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  await P.holdLabelPhoto('hold1234', img);
  await P.renameHeldPhoto('hold1234', 'job5678');
  const p = await P.saveProduct({ name: 'Eggs (carton, edible portion)', per100: { p: 12.2, c: 1.3, f: 9.9, kcal: 143 }, source: 'label' });
  const kept = await P.attachLabelPhoto(p.id, 'job5678');
  assert.equal(kept.photo, `${p.id}.jpg`);
  const file = await P.productPhotoFile(p.id);
  assert.ok(file && existsSync(file));
  assert.equal(await P.attachLabelPhoto(p.id, 'nojob999'), null);
  // saving it again keeps the photo
  await P.saveProduct({ id: p.id, name: 'Eggs', per100: { p: 12.2, c: 1.3, f: 9.9, kcal: 143 }, source: 'label' });
  assert.ok(await P.productPhotoFile(p.id));
});

// ---- the vault's batch writer, on a real file --------------------------------

const RAW = `# PART 1 — CORE DAILY MEALS

## 1. Big Breakfast

**Macros:** 38g P / 30g C / 20g F / 470 kcal
**Makes:** 1 serve

### Ingredients
- 2 eggs
- 1 hash brown

### Method
1. Fry the eggs.

#### Alternative: Higher protein

**Macros:** 44g P / 17g C / 17g F / 410 kcal

##### Ingredients
- 4 eggs
- 1 hash brown

##### Method
1. Fry the eggs.

---

## 2. English Muffin with Peanut Butter

**Macros:** 11.5g P / 29.7g C / 13.4g F / 293 kcal

### Ingredients
- 1 English muffin
- 1 tbsp peanut butter

### Method
1. Toast it.

---
`;

test('many Macros lines in one write, one backup; a move lands on what the file says now', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nova-many-'));
  const full = path.join(dir, R.RECIPES_REL_PATH);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, RAW, 'utf8');
  const r1 = await R.editMacrosMany(dir, [
    { id: 'big-breakfast', altId: 'higher-protein', delta: { p: 11, c: 1, f: 9, kcal: 129 } },
    { id: 'english-muffin-with-peanut-butter', delta: { p: 1.23, c: 0, f: 0.04, kcal: 10.4 } },
  ]);
  assert.equal(r1.written, 2);
  // a second change planned from the same start still lands on top of the first
  await R.editMacrosMany(dir, [{ id: 'big-breakfast', altId: 'higher-protein', delta: { p: 1, c: 0, f: 0, kcal: 10 } }]);
  const after = R.parseRecipeCollection(await readFile(full, 'utf8'));
  const bb = after.find((x) => x.id === 'big-breakfast');
  assert.deepEqual(bb.alternates[0].macros, { p: 56, c: 18, f: 26, kcal: 549 });
  assert.deepEqual(bb.macros, { p: 38, c: 30, f: 20, kcal: 470 }, 'the recipe\'s own numbers did not move');
  assert.deepEqual(after.find((x) => x.id === 'english-muffin-with-peanut-butter').macros, { p: 12.7, c: 29.7, f: 13.4, kcal: 303 }, 'a decimal stays a decimal');
  assert.deepEqual(bb.ingredients.map((i) => i.name), ['2 eggs', '1 hash brown']);
  const backups = readdirSync(path.join(path.dirname(full), '.nova-backups'));
  assert.equal(backups.length, 2, 'one backup per write, not per line');
  await assert.rejects(R.editMacrosMany(dir, [{ id: 'nope', macros: { p: 1, c: 1, f: 1, kcal: 1 } }]), /not found/);
  assert.equal(readFileSync(full, 'utf8').includes('56g P / 18g C / 26g F / 549 kcal'), true);
});

// ---- 8 Dec, round two: his condition on mockup 135, and new recipes ----------------

test('his condition: choosing "Every recipe" never touches a meal he set as "Only this meal"', async () => {
  const om = omelette();
  const fd = fold();
  reset([baconEggs(), om, fd]);
  const { eggs } = await labels();
  const own = await P.saveProduct({ name: 'Farm Pride Free Range Eggs', per100: { p: 13, c: 0.5, f: 10, kcal: 150 }, source: 'label' });
  const third = await P.saveProduct({ name: 'Woolworths Cage Free Eggs', per100: { p: 12.5, c: 0.6, f: 9.8, kcal: 140 }, source: 'label' });
  // the fold and the omelette each use their own eggs
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-egg-fold', line: '2 whole eggs', productId: own.id, scope: 'meal' });
  await P.setIngredientProduct('/vault', { recipeId: 'high-protein-baked-omelette', line: '4 eggs', productId: third.id, scope: 'meal' });
  const foldNumbers = JSON.stringify(book[2].macros);
  const omNumbers = JSON.stringify(book[1].macros);
  // "Every recipe" from another meal, twice, with two different products, and a catch-up run
  for (const productId of [eggs.id, third.id]) {
    const out = await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '4 eggs (180 g)', productId, scope: 'all' });
    await P.applyElsewhere('/vault', { keys: [out.key], recipeIds: out.others });
  }
  await P.applyElsewhere('/vault', { keys: ['egg'] });
  assert.equal(JSON.stringify(book[2].macros), foldNumbers, 'the fold\'s numbers never moved');
  assert.equal(JSON.stringify(book[1].macros), omNumbers, 'the omelette\'s numbers never moved');
  assert.equal((await P.lineState(book[2]))['whole eggs'].product, 'Farm Pride Free Range Eggs');
  assert.equal((await P.lineState(book[2]))['whole eggs'].scope, 'meal');
  assert.equal((await P.lineState(book[1])).eggs.product, 'Woolworths Cage Free Eggs');
  // the sheet says how many use their own, so "all" is never claimed
  const sh = await P.sheetState(book[0], book);
  assert.deepEqual(sh.ingredients.egg, { uses: 3, own: 2, cooked: 0, usual: { id: third.id, name: 'Woolworths Cage Free Eggs' } });
});

test('a version saved from a tweak already counts his products: carrying them again moves nothing', async () => {
  reset([baconEggs()]);
  const { eggs } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  // a new version, worked out with his eggs by the tweak (computedMacros), arrives
  const store = await P.ensureLines(book[0], { reference: false, texts: ['2 slices sourdough bread (62 g)', '6 eggs (270 g)', '2 rashers bacon (59 g)'] });
  const m = P.computeRecipe(book[0], store, await P.listProducts(), { links: await P.readLinks(), texts: ['2 slices sourdough bread (62 g)', '6 eggs (270 g)', '2 rashers bacon (59 g)'] }).perServing;
  book[0].alternates.push({ id: 'six-eggs', label: 'Six eggs', macros: m, ingredients: ['2 slices sourdough bread (62 g)', '6 eggs (270 g)', '2 rashers bacon (59 g)'] });
  await P.handleRecipeFood('/vault', { kind: 'alternate', id: 'bacon-fried-eggs-on-sourdough', altId: 'six-eggs' });
  written = [];
  await P.applyElsewhere('/vault', { keys: ['egg'] });
  assert.deepEqual(book[0].alternates.find((a) => a.id === 'six-eggs').macros, m, 'not counted twice');
  assert.ok(!written.some((w) => w.altId === 'six-eggs'));
});

test('a new recipe gets his products as it is added, with a receipt; an edit is taken as it is', async () => {
  reset([baconEggs()]);
  const { eggs } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  const filed = [];
  P._setProductDepsForTest({ breakdown, lookup: async () => null, recipes: { loadRecipeData: async () => ({ recipes: book }), editMacrosMany: many, editRecipe: async () => {} }, inbox: { createRecord: async (r) => { filed.push(r); return r; } } });
  book.push(omelette());
  const before = { ...book[1].macros };
  const r = await P.handleRecipeFood('/vault', { kind: 'add', id: 'high-protein-baked-omelette' }, { delayMs: 0 });
  assert.equal(r.updated.length, 1);
  assert.notDeepEqual(book[1].macros, before);
  assert.equal(filed.length, 1);
  assert.equal(filed[0].kind, 'recipe-products');
  assert.match(filed[0].text, /carried to High Protein Baked Omelette/);
  // its Undo puts the numbers back
  await P.undoLink('/vault', filed[0].undoData);
  assert.deepEqual(book[1].macros, before);
  // an edit he made is taken as counting his products as they are: nothing moves
  book.push({ ...fold(), macros: { p: 30, c: 20, f: 20, kcal: 400 } });
  await P.handleRecipeFood('/vault', { kind: 'edit', id: 'bacon-egg-fold' });
  written = [];
  await P.applyElsewhere('/vault', { keys: ['egg'], recipeIds: ['bacon-egg-fold'] });
  assert.deepEqual(book[2].macros, { p: 30, c: 20, f: 20, kcal: 400 });
});

test('a promoted version swaps records with the recipe', async () => {
  reset([baconEggs()]);
  const { eggs } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  const s0 = await P.readLines('bacon-fried-eggs-on-sourdough');
  const altBasis = { egg: 'x1', 'sourdough bread': null };
  const { writeFile: wf } = await import('node:fs/promises');
  await wf(path.join(process.env.NOVA_DATA_DIR, 'recipe-lines', 'bacon-fried-eggs-on-sourdough.json'), JSON.stringify({ ...s0, countedVersions: { 'six-eggs': altBasis } }));
  await P.handleRecipeFood('/vault', { kind: 'promote', id: 'bacon-fried-eggs-on-sourdough', altId: 'six-eggs', demotedId: 'original' });
  const s1 = await P.readLines('bacon-fried-eggs-on-sourdough');
  assert.deepEqual(s1.counted, altBasis);
  assert.deepEqual(s1.countedVersions.original, s0.counted);
  assert.equal(s1.countedVersions['six-eggs'], undefined);
});

test('the sheet: each line\'s grams, where it counts, its photo, and the ingredient\'s reach', async () => {
  reset([baconEggs(), omelette()]);
  const { eggs } = await labels();
  await P.setIngredientProduct('/vault', { recipeId: 'bacon-fried-eggs-on-sourdough', line: '2 egg (90 g)', productId: eggs.id, scope: 'all' });
  await P.ensureAll(book[1]);
  const sh = await P.sheetState(book[0], book);
  assert.equal(sh.lines['eggs 180 g'].grams, 180);
  assert.equal(sh.lines['egg 90 g'].scope, 'all');
  assert.equal(sh.lines['egg 90 g'].photo, false);
  assert.equal(sh.lines['egg 90 g'].source, 'label');
  assert.deepEqual(sh.ingredients.egg, { uses: 2, own: 0, cooked: 0, usual: { id: eggs.id, name: 'Eggs (carton, edible portion)' } });
  const om = await P.sheetState(book[1], book);
  assert.equal(om.lines.eggs.grams, 180, 'a count line takes the breakdown\'s grams: 4 eggs');
});

test('where each number sat on the label: kept only when the four boxes make sense together', () => {
  const good = { p: [0.62, 0.40, 0.74, 0.44], c: [0.62, 0.52, 0.74, 0.56], f: [0.62, 0.46, 0.74, 0.50], kcal: [0.62, 0.34, 0.76, 0.38] };
  assert.deepEqual(P.cleanCells(good), good);
  assert.equal(P.cleanCells({ ...good, kcal: [0.1, 0.34, 0.2, 0.38] }), null, 'scattered across the panel');
  assert.equal(P.cleanCells({ ...good, p: [0.62, 0.40, 1.2, 0.44] }), null, 'outside the photo');
  assert.equal(P.cleanCells({ ...good, c: good.p }), null, 'two numbers in one cell');
  assert.equal(P.cleanCells({ p: good.p, c: good.c, f: good.f }), null, 'all four or none');
  assert.equal(P.cleanCells(null), null);
});

test('photographing a label he already has keeps the product, and its recipes, unless the numbers changed', async () => {
  reset([]);
  const { eggs } = await labels();
  const img = path.join(base, 'label2.jpg');
  writeFileSync(img, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  await P.holdLabelPhoto('hold9999', img);
  await P.renameHeldPhoto('hold9999', 'jobsame1');
  const same = await P.keepOrSaveProduct({ replaces: eggs.id, name: 'Eggs', per100: { ...eggs.per100 }, source: 'label', labelJob: 'jobsame1' });
  assert.equal(same.same, true);
  assert.equal(same.product.id, eggs.id, 'the same product: every recipe keeps pointing at it');
  assert.ok(await P.productPhotoFile(eggs.id), 'and now it has its photo');
  // a correction is a new product that keeps the photo
  const fixed = await P.keepOrSaveProduct({ replaces: eggs.id, photoFrom: eggs.id, name: 'Eggs (carton, edible portion)', per100: { ...eggs.per100, p: 12.6 }, source: 'label' });
  assert.equal(fixed.same, false);
  assert.notEqual(fixed.product.id, eggs.id);
  assert.ok(await P.productPhotoFile(fixed.product.id));
});

test('the vault tells the products module when a recipe\'s food changes, after the write', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'nova-food-'));
  const full = path.join(dir, R.RECIPES_REL_PATH);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, RAW, 'utf8');
  const heard = [];
  const off = R.onRecipeFood((v, e) => { heard.push(e); });
  try {
    await R.addRecipe(dir, { name: 'Egg Bowl', category: 'CORE DAILY MEALS', macros: { p: 30, c: 10, f: 12, kcal: 280 }, ingredients: ['3 eggs', '50g spinach'], method: ['Scramble.'] });
    await R.addAlternate(dir, 'Egg Bowl', { label: 'Four eggs', macros: { p: 36, c: 10, f: 17, kcal: 350 }, ingredients: ['4 eggs', '50g spinach'], method: ['Scramble.'] });
    await R.editRecipe(dir, 'egg-bowl', { ingredients: ['3 eggs', '60g spinach'] });
    await R.promoteAlternate(dir, 'egg-bowl', 'four-eggs');
    await R.editMacrosMany(dir, [{ id: 'egg-bowl', delta: { p: 1, c: 0, f: 0, kcal: 5 } }]);
  } finally { off(); }
  assert.deepEqual(heard.map((e) => e.kind), ['add', 'alternate', 'edit', 'promote'], 'macro moves are not food changes');
  assert.equal(heard[0].id, 'egg-bowl');
  assert.equal(heard[1].altId, 'four-eggs');
  assert.ok(heard[3].demotedId, 'the demoted recipe is named');
});

// 19 Dec: how a label and a database food read (mockup 141's frames 2 and 4)
test('a saved label reads without its pack size, and a database food reads the way he says it', async () => {
  const { shelfName, plainFood } = await import('../../src/labelNames.js');
  assert.equal(shelfName('Woolworths Lean Beef Mince 1 kg (90% meat 10% fat)'), 'Woolworths Lean Beef Mince');
  assert.equal(shelfName('Bramwells Honey'), 'Bramwells Honey');
  assert.equal(shelfName('(odd)'), '(odd)');
  assert.equal(plainFood('Rice, white, long-grain, regular, raw, enriched'), 'white rice, raw');
  assert.equal(plainFood('Vegetables, mixed, frozen, unprepared'), 'mixed vegetables, frozen');
  assert.equal(plainFood('Spices, paprika'), 'paprika');
  assert.equal(plainFood('Oil, olive, salad or cooking'), 'olive oil');
  assert.equal(plainFood('Chicken, broilers or fryers, breast, meat only, raw'), 'chicken, raw');
  assert.equal(plainFood(''), '');
});

// 29 Dec: a recipe's card came out above what its labels and listed amounts
// add up to. A bare count ("4 eggs") had been weighed by a guess, when the
// label itself says what one weighs.
const guessed = (each) => async (prompt) => {
  const lines = String(prompt).split('Lines:\n')[1].split('\n\n')[0].split('\n').map((l) => /^(\d+)\.\s+(.+)$/.exec(l)).filter(Boolean);
  return { lines: lines.map(([, n, t]) => { const e = EST[kindOf(t)]; const count = Number(/^\s*(\d+)/.exec(t)?.[1] || 1); return { n: Number(n), grams: kindOf(t) === 'egg' ? each * count : e.grams, food: e.food, per100: e.per100 }; }) };
};
const eggLabel = { name: 'Eggs (carton, edible portion)', per100: { p: 12.2, c: 1.3, f: 9.9, kcal: 143 }, source: 'label', servingGrams: 90 };

test('a count takes its weight from his label, in every recipe, with one receipt and an exact Undo', async () => {
  const om = { ...omelette(), ingredients: [{ qty: '', name: '4 eggs' }, { qty: '', name: '40g butter' }] };
  reset([om, fold(), baconEggs()]);
  P._setProductDepsForTest({ breakdown: guessed(60), lookup: async () => null, recipes: { loadRecipeData: async () => ({ recipes: book }), editMacrosMany: many, editRecipe: async () => {} } });
  // his label as it was kept until today: a serving in grams, no count
  const old = await P.saveProduct(eggLabel);
  const first = await P.setIngredientProduct('/vault', { recipeId: om.id, line: '4 eggs', productId: old.id, scope: 'all' });
  await P.applyElsewhere('/vault', { keys: ['egg'], recipeIds: first.others });
  const before = book.map((r) => ({ ...r.macros }));
  assert.equal((await P.sheetState(om, book)).lines.eggs.grams, 240, 'the guess');

  // the label says 90 g is two eggs: other numbers, so another product
  const { product, same } = await P.keepOrSaveProduct({ ...eggLabel, replaces: old.id, servingItems: 2, servingUnit: 'egg' });
  assert.equal(same, false);
  assert.equal(P.itemGrams(product), 45);
  const out = await P.setIngredientProduct('/vault', { recipeId: om.id, line: '4 eggs', productId: product.id, scope: 'all' });
  const rest = await P.applyElsewhere('/vault', { keys: ['egg'], recipeIds: out.others });
  near(before[0].p - out.macros.p, 60 * 0.122, 'four eggs lose 15 g each of egg: protein');
  near(before[0].kcal - out.macros.kcal, 60 * 1.43, 'and calories');
  near(before[1].p - book[1].macros.p, 30 * 0.122, 'the two-egg fold moves by its two eggs');
  assert.deepEqual(rest.updated.map((u) => u.id), ['bacon-egg-fold'], 'a recipe with the weight on the line does not move');
  assert.deepEqual(book[2].macros, before[2]);
  const line = (await P.sheetState(om, book)).lines.eggs;
  assert.deepEqual([line.grams, line.weighed], [180, 'label']);

  // running it again moves nothing: the numbers now count the label's weight
  assert.equal((await P.applyElsewhere('/vault', { keys: ['egg'] })).updated.length, 0);

  // one Undo: the numbers, and the product with the old weight
  await P.undoLink('/vault', { ...out.undo, edits: [...out.undo.edits, ...rest.undo], counted: { ...rest.counted, ...out.undo.counted } });
  assert.deepEqual(book.map((r) => r.macros), before);
  assert.equal((await P.sheetState(om, book)).lines.eggs.grams, 240);
  assert.equal((await P.applyElsewhere('/vault', { keys: ['egg'] })).updated.length, 0, 'and it stays undone');
});

test('when his label may weigh a line, and when it may not', async () => {
  const { itemCount, gramsOnLine } = await import('../../src/productKey.js');
  for (const [t, n, unit] of [['4 eggs', 4, null], ['1 medium egg', 1, null], ['10 large eggs (2 per bowl)', 10, null], ['2 eggs, preferably at room temperature (or flax eggs)', 2, null], ['2 slices sourdough bread', 2, 'slice'], ['6 cheese slices', 6, 'slice'], ['2 tbsp honey', 2, 'tbsp'], ['1 tablespoon honey, drizzled', 1, 'tbsp'], ['1 rash of shortcut bacon', 1, 'rasher']]) assert.deepEqual(itemCount(t), { n, unit }, t);
  for (const t of ['2 egg (90 g)', '1 1/2 eggs', '2 eggs, 1 egg white', '3 eggs (1 whole, 2 whites)', '2-3 eggs', 'eggs', '1 tbsp honey, 1 tbsp brown sugar']) assert.equal(itemCount(t), null, t);
  const eggs = { per100: {}, servingGrams: 90, servingItems: 2, servingUnit: 'egg' };
  const bread = { per100: {}, servingGrams: 62, servingItems: 2, servingUnit: 'slice' };
  assert.deepEqual(P.lineWeight('4 eggs', { grams: 240, count: 4 }, eggs), { grams: 180, from: 'label' });
  assert.deepEqual(P.lineWeight('4 eggs (200 g)', { grams: 200 }, eggs), { grams: 200, from: 'line' }, 'a weight he wrote wins');
  assert.deepEqual(P.lineWeight('3 slices sourdough bread', { grams: 120, count: 3 }, bread), { grams: 93, from: 'label' });
  assert.deepEqual(P.lineWeight('1 sourdough bread', { grams: 600, count: 1 }, bread), { grams: 600, from: 'guess' }, 'a loaf is not a slice');
  assert.deepEqual(P.lineWeight('4 eggs', { grams: 200, count: 4 }, { ...eggs, servingItems: 1 }), { grams: 200, from: 'guess' }, 'a label misread by a serving is not believed');
  assert.deepEqual(P.lineWeight('4 eggs', { grams: 200, count: 4 }, { ...eggs, servingItems: null }), { grams: 200, from: 'guess' }, 'a label with no count weighs nothing');
  // a pack count multiplies the weight of one
  assert.equal(gramsOnLine('2 x 448g pouches pre-cooked microwave long grain rice (4 x 112g servings per pouch), heated'), 896);
  assert.equal(gramsOnLine('1 x 250g microwave rice pouch'), 250);
  assert.equal(gramsOnLine('2 chicken breasts (150 g each)'), 300);
  assert.equal(gramsOnLine('140g lean mince (2 x 70g patties)'), 140);
  assert.equal(gramsOnLine('50 grams spinach'), 50);
  assert.equal(gramsOnLine('1.5 kilos chicken'), 1500);
  assert.equal(ingredientKey('50 grams spinach'), 'spinach', 'the same spinach as "50g spinach"');
  assert.equal(ingredientKey('gram spinach'), 'spinach', 'and a choice stored under the old name is found');
  assert.equal(gramsOnLine('1kg lean beef patties (about 200g each, cooked, drained)'), 1000);
});

test('correcting a number keeps what the label said one weighs; a different serving does not', async () => {
  reset([]);
  const eggs = await P.saveProduct({ ...eggLabel, servingItems: 2, servingUnit: 'egg' });
  const fixed = await P.keepOrSaveProduct({ replaces: eggs.id, name: eggs.name, per100: { ...eggs.per100, p: 12.6 }, servingGrams: null, source: 'label' });
  assert.equal(P.itemGrams(fixed.product), 45);
  const again = await P.keepOrSaveProduct({ replaces: eggs.id, name: eggs.name, per100: { ...eggs.per100 }, servingGrams: 90, source: 'label' });
  assert.equal(again.same, true, 'the same label photographed again, its count not in frame');
  const other = await P.keepOrSaveProduct({ replaces: eggs.id, name: 'Big eggs', per100: { ...eggs.per100, p: 12.5 }, servingGrams: 104, source: 'label' });
  assert.equal(P.itemGrams(other.product), null, 'another carton with another serving says nothing of the count');
});

test('a card counted from its lines still equals them after four labels in a row', async () => {
  const recipe = { id: 'four-labels', name: 'Four labels', servings: 1, macros: { p: 44, c: 33, f: 13, kcal: 431 }, alternates: [],
    ingredients: ['4 eggs', '62g sourdough bread', '59g bacon', '40g butter'].map((name) => ({ qty: '', name })) };
  reset([recipe]);
  // its numbers are the plain count of its lines
  const plain = P.computeRecipe(recipe, await P.ensureLines(recipe, { reference: false }), [], { calibration: null });
  recipe.macros = { ...plain.perServing };
  for (const [line, per100] of [['4 eggs', { p: 12.2, c: 1.3, f: 9.9, kcal: 143 }], ['62g sourdough bread', { p: 10.3, c: 43.9, f: 1.9, kcal: 244 }], ['59g bacon', { p: 16.3, c: 2.3, f: 11.6, kcal: 178 }], ['40g butter', { p: 0.6, c: 0.7, f: 80.6, kcal: 727 }]]) {
    const p = await P.saveProduct({ name: `My ${line}`, per100, source: 'label' });
    await P.setIngredientProduct('/vault', { recipeId: recipe.id, line, productId: p.id, scope: 'all' });
    const c = P.computeRecipe(recipe, await P.readLines(recipe.id), await P.listProducts(), { links: await P.readLinks(), calibration: null });
    assert.deepEqual(recipe.macros, c.perServing, `after ${line}`);
  }
});

test('Undo gives back a decimal the move had rounded away', async () => {
  const f = { ...fold(), macros: { p: 30.3, c: 20.1, f: 21.4, kcal: 400 } };
  reset([f]);
  const { eggs } = await labels();
  const was = { ...f.macros };
  const out = await P.setIngredientProduct('/vault', { recipeId: f.id, line: '2 whole eggs', productId: eggs.id, scope: 'all' });
  // the file writes 20.0 as 20, and a whole number then rounds like one
  f.macros = { ...f.macros, f: Math.round(f.macros.f) };
  await P.undoLink('/vault', { ...out.undo, edits: out.undo.edits.map((e) => ({ ...e, now: { ...f.macros } })) });
  assert.deepEqual(f.macros, was);
});
