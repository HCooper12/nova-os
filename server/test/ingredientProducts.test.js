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
  assert.equal(ingredientKey('500g extra lean beef mince'), 'extra lean beef mince');
  // different things stay different
  assert.notEqual(ingredientKey('2 eggs'), ingredientKey('100g egg whites'));
  assert.notEqual(ingredientKey('lean mince'), ingredientKey('extra lean beef mince'));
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
  assert.deepEqual(sh.ingredients.egg, { uses: 3, own: 2, usual: { id: third.id, name: 'Woolworths Cage Free Eggs' } });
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
  assert.deepEqual(sh.ingredients.egg, { uses: 2, own: 0, usual: { id: eggs.id, name: 'Eggs (carton, edible portion)' } });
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
