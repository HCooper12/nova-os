// BATCH COOKING (lib/batchCook.js, 22 Dec 2026): the pot, what comes out of it,
// and the plan and the food log that read it.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_VAULT_GRACE_MS = '0';
const root = mkdtempSync(path.join(tmpdir(), 'nova-batch-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
const V = path.join(root, 'vault');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
mkdirSync(path.join(V, 'Wiki/Health'), { recursive: true });
writeFileSync(path.join(V, 'Wiki/Health/Meal Prep Recipe Collection.md'), `---
proteinFloorG: 165
targetKcal: 2200
---
# PART 1 — CORE DAILY MEALS

## 1. Boy Kibble
**Macros:** 80g P / 89g C / 36g F / 1003 kcal
**Serves:** 6

### Ingredients
**Bowl:**
- 1 kg lean beef mince
- 450g (dry) Jasmine rice
- 600g frozen mixed veg
- Salt

### Method
1. Cook it.
`);
writeFileSync(path.join(V, 'Wiki/Health/Daily Rotation.md'), '---\ntype: rotation\nversion: 2\nslots:\n  lunch:\n    - boy-kibble\nfocus:\n  lunch: boy-kibble\n---\n# Daily Rotation\n');

const B = await import('../lib/batchCook.js');
const food = await import('../lib/foodLog.js');
const { loadRotation, setOptionEaten } = await import('../lib/rotation.js');
const { setRotationEatenOn } = await import('../lib/rotationRetro.js');
const { setPortions, getPortions } = await import('../lib/portions.js');
const { loadRecipeData } = await import('../lib/recipes.js');
const { createRecord, getRecord } = await import('../lib/inboxStore.js');
const { undoRecord } = await import('../lib/inbox.js');
const { localDateISO } = await import('../lib/localDate.js');
const { usualOpenMeal, fridgeOf } = await import('../lib/onePlan.js');
const { computeFoodHistory } = await import('../lib/foodHistory.js');

const per = (p, c, f, kcal) => ({ p, c, f, kcal });
const LINES = [
  { name: 'Lean beef mince', grams: 1000, per100: per(21, 0, 7, 147), source: 'Woolworths Lean Beef Mince', sourced: true },
  { name: 'Jasmine rice', grams: 450, per100: per(7, 79, 1, 353), source: 'White rice, dry', sourced: true },
  { name: 'Frozen mixed veg', grams: 600, per100: per(3, 9, 0.5, 56), sourced: false },
  { name: 'Salt', grams: null, per100: null },
];
const PAGE = () => readFileSync(path.join(V, B.BATCHES_REL), 'utf8');
const recipes = async () => (await loadRecipeData(V)).recipes;
const open = async (id) => (await B.listBatches(V)).open.find((b) => b.id === id) || null;
let pot;
before(async () => { ({ batch: pot } = await B.createBatch(V, { recipeId: 'boy-kibble', name: 'Boy Kibble', lines: LINES, meals: 6, cooked: { gross: 4140, pot: 1240, potName: 'Big pot' } })); });

test('the pot is saved as he cooked it, in his vault, in words he can read', async () => {
  assert.equal(pot.cookedG, 2900, 'the reading less the pot');
  assert.deepEqual(pot.meal, { meals: 6, grams: 483, exactG: 2900 / 6, macros: per(43, 68, 13, 566) });
  assert.deepEqual(pot.uncounted, ['Salt'], 'named, never counted as nothing');
  assert.match(PAGE(), /### Boy Kibble, \d+ \w+ \d{4}\n- 2,900 g cooked, from 2,050 g raw \(took on 41% as water\)\n- 6 meals of 483 g: 43g P \/ 68g C \/ 13g F \/ 566 kcal each/);
  assert.match(PAGE(), /What is left comes from your food log, so it is not written here/);
  assert.deepEqual((await B.listBatches(V)).pots.map((p) => [p.name, p.grams]), [['Big pot', 1240]], 'one tap next time');
});

test('a weighed portion is a plate that adds up, and what is left follows the log however the entry changes', async () => {
  const { entry, batch } = await B.logPortion(V, pot.id, { grams: 380 });
  assert.equal(entry.name, 'Boy Kibble (380 g)');
  assert.equal(entry.macros.kcal, 445);
  assert.equal(entry.macros.kcal, entry.items.reduce((s, i) => s + i.macros.kcal, 0));
  assert.deepEqual(entry.items.map((i) => [i.name, i.grams]), [['Lean beef mince', 131], ['Jasmine rice', 59], ['Frozen mixed veg', 79]]);
  assert.deepEqual([batch.left.grams, batch.left.meals], [2520, 5]);
  const today = localDateISO();
  await food.scaleEntryOn(today, entry.id, { factor: 2 });
  assert.equal((await open(pot.id)).left.grams, 2140, '"it was two servings" came out of the same pot');
  const now = (await food.getToday()).entries.find((e) => e.id === entry.id);
  await food.removeEntryOn(today, entry.id);
  assert.equal((await open(pot.id)).left.grams, 2900, 'deleted: it is back in the fridge');
  await food.restoreEntryOn(today, food.sanitizeRestoredEntry(now, now.id));
  assert.equal((await open(pot.id)).left.grams, 2140, 'and an undone delete takes it out again');
  await food.removeEntryOn(today, entry.id);
});

test('his plan reads the pot: its macros, its count, and a tick comes out of the pot', async () => {
  await setPortions(V, 'boy-kibble', 2);
  let r = await loadRotation(V, await recipes());
  assert.equal(r.slots.lunch.macros.kcal, 566, 'the pot he weighed, not the page’s 1,003');
  assert.equal(r.slots.lunch.portionsLeft, 8, 'six in the pot and the two he counted before it');
  r = await setOptionEaten(V, await recipes(), 'lunch', 'boy-kibble', true);
  const d = r.options.lunch[0];
  await food.setRotationEntry({ slot: 'lunch', name: d.name, macros: d.macros, recipeId: d.id, consumed: true, batch: d.batch });
  assert.equal((await loadRotation(V, await recipes())).slots.lunch.portionsLeft, 7);
  assert.equal((await getPortions(V))['boy-kibble'], 2, 'the hand count was not touched');
  assert.equal((await open(pot.id)).left.meals, 5);
  await setOptionEaten(V, await recipes(), 'lunch', 'boy-kibble', false);
  await food.setRotationEntry({ slot: 'lunch', recipeId: 'boy-kibble', consumed: false });
  assert.equal((await loadRotation(V, await recipes())).slots.lunch.portionsLeft, 8, 'the tick taken back, the meal is back');
  assert.equal((await getPortions(V))['boy-kibble'], 2);
});

test('a meal ticked for a day before the pot was cooked did not come out of it', async () => {
  const d = new Date(); d.setDate(d.getDate() - 3);
  const out = await setRotationEatenOn({ vaultPath: V, recipes: await recipes(), slot: 'lunch', recipeId: 'boy-kibble', eaten: true, date: localDateISO(d) });
  const e = out.day.entries.find((x) => x.recipeId === 'boy-kibble');
  assert.equal(e.macros.kcal, 1003, 'the recipe’s own numbers');
  assert.ok(!e.batchId);
  assert.equal((await open(pot.id)).left.meals, 6);
  assert.equal((await getPortions(V))['boy-kibble'], 1, 'it came off the hand count');
});

test('some went without him eating it: written on the pot, and undone from the Inbox', async () => {
  const { batch, prior } = await B.takeFrom(V, pot.id, { meals: 2, why: 'shared with the family' });
  assert.equal(batch.left.meals, 4);
  assert.match(PAGE(), /967 g went on .*: shared with the family/);
  const rec = await createRecord({ id: 'batchu1', kind: 'batch', text: 'x', status: 'filed', undoData: { route: 'batch', op: 'restore', id: pot.id, name: pot.name, prior }, createdAt: new Date().toISOString() });
  await undoRecord(V, rec.id);
  assert.equal((await open(pot.id)).left.meals, 6);
  assert.equal((await getRecord('batchu1')).status, 'undone');
});

test('the last scrape is the rest of it; more than there is gets refused; an eaten pot cannot be unmade', async () => {
  for (let i = 0; i < 5; i++) await B.logPortion(V, pot.id, { meals: 1 });
  assert.equal((await open(pot.id)).left.meals, 1);
  await assert.rejects(() => B.logPortion(V, pot.id, { grams: 900 }), /Only 48[34] g is left of Boy Kibble\. Check the reading/);
  await assert.rejects(() => B.removeBatch(V, pot.id), /5 portions of it are in your food log/);
  const { entry, batch } = await B.logPortion(V, pot.id, { grams: 500 });
  assert.ok(entry.batchG === 483 || entry.batchG === 484, `${entry.batchG}: 17 g over is the spoon, not more food`);
  assert.equal(batch.open, false);
  assert.equal(await open(pot.id), null, 'finished by itself');
  await assert.rejects(() => B.logPortion(V, pot.id, { grams: 100 }), /There is nothing left/);
  assert.equal((await loadRotation(V, await recipes())).slots.lunch.macros.kcal, 1003, 'with no pot open the recipe’s page stands again');
});

test('a pot that cannot be right is refused in words, and nothing is written', async () => {
  const was = PAGE();
  const no = (over, re) => assert.rejects(() => B.createBatch(V, { name: 'x', lines: LINES, cooked: { net: 2900 }, ...over }), (e) => { assert.equal(e.code, 'batch'); assert.match(e.message, re); return true; });
  await no({ cooked: {} }, /Weigh the cooked pot first/);
  await no({ cooked: { gross: 900, pot: 1240 } }, /The pot weighs more than the reading/);
  await no({ cooked: { net: 90 } }, /under a fifth/);
  await no({ lines: [{ name: 'Salt' }] }, /no numbers to share out/);
  await no({ meals: 0 }, /whole number from 1 to 60/);
  assert.equal(PAGE(), was);
});

test('saving a pot and taking it back leaves his pots and page as they were', async () => {
  const { batch, priorPots, check } = await B.createBatch(V, { name: 'Mince only', lines: [LINES[0]], cooked: { gross: 1960, pot: 0 }, meals: 4 });
  assert.match(check.text, /Is the pot still on the scale\?/, 'it stands, and it is asked about');
  await B.removeBatch(V, batch.id, { priorPots });
  assert.ok(!(await B.listBatches(V)).open.some((b) => b.id === batch.id));
});

test('the calculator opens filled in, and remembers how he split it last time', async () => {
  const deps = { countLines: async (_, { ingredients }) => ({ rows: ingredients.map((text) => ({ text, grams: /salt/i.test(text) ? 3 : /mince/.test(text) ? 1000 : 450, per100: per(1, 1, 1, 17), from: /mince/.test(text) ? 'product' : 'estimate', product: /mince/.test(text) ? { name: 'Woolworths Lean Beef Mince' } : null, source: 'no database match', seasoning: /salt/i.test(text) })) }) };
  const s = await B.startBatch(V, { recipeId: 'boy-kibble', times: 2, deps });
  assert.deepEqual(s.lines.map((l) => [l.name, l.grams, l.guessed]), [['Lean beef mince', 2000, false], ['Jasmine rice', 900, false], ['Frozen mixed veg', 900, false], ['Salt', 6, true]]);
  assert.equal(s.lines[0].source, 'Woolworths Lean Beef Mince');
  assert.deepEqual([s.makes, s.meals, s.last.meals], [6, 12, 6]);
  await assert.rejects(() => B.startBatch(V, { recipeId: 'gone', deps }), /not in your collection/);
});

test('a pot is never mistaken for his home dinner or offered to log again, and it is fresh by its own date', async () => {
  const day = (i) => ({ date: `2026-12-0${i}`, entries: [{ source: 'batch', batchId: 'b', macros: { kcal: 900, p: 60 } }] });
  assert.equal(usualOpenMeal([1, 2, 3, 4, 5, 6, 7, 8, 9].map(day), { today: '2026-12-20' }), null);
  assert.ok(!(await computeFoodHistory({ days: 5 })).some((h) => /\(\d+ g\)/.test(h.name)));
  assert.deepEqual(fridgeOf({ a: { count: 2, at: '2026-12-01' } }, { a: { meals: 6, cookedAt: '2026-12-20T03:00:00Z' } }), { a: { count: 8, at: '2026-12-20T03:00:00Z', pot: true } });
});

test('a page iCloud will not hand over is not an empty fridge', async () => {
  const full = path.join(V, B.BATCHES_REL);
  B._resetBatchesForTest();
  chmodSync(full, 0o000);
  try {
    await assert.rejects(() => B.listBatches(V));
    await assert.rejects(() => B.createBatch(V, { name: 'x', lines: LINES, cooked: { net: 2900 } }), 'and it is never written over');
    assert.equal((await loadRotation(V, await recipes())).slots.lunch.macros.kcal, 1003, 'his plan still opens');
  } finally { chmodSync(full, 0o644); B._resetBatchesForTest(); }
  const back = await B.listBatches(V);
  assert.ok(back.done.length > 0, `read again once iCloud lets go: ${JSON.stringify({ open: back.open.length, done: back.done.length, page: PAGE().slice(0, 300) })}`);
});

test('fourteen burgers are counted, not weighed: no scale, no grams shown, and the sums are the same', async () => {
  const lines = [{ name: 'Beef patties', grams: 2700, per100: per(20, 0, 5, 124) }, { name: 'Brioche buns', grams: 980, per100: per(9, 50, 8, 320) }];
  await assert.rejects(() => B.createBatch(V, { name: 'Burgers', lines, counted: true }), /Say how many you made/);
  const { batch, check } = await B.createBatch(V, { name: 'Burgers', lines, counted: true, meals: 14 });
  assert.equal(check, null, 'there is no pot to check');
  assert.equal(batch.meal.grams, null);
  assert.deepEqual(batch.meal.macros, per(45, 35, 15, 463), '(2700 x 1.24 + 980 x 3.2) / 14 = 463');
  assert.equal(batch.yield, null);
  assert.match(PAGE(), /- 14 meals, counted: 45g P/);
  await assert.rejects(() => B.logPortion(V, batch.id, { grams: 200 }), /Say how many you had/);
  const { entry, batch: after } = await B.logPortion(V, batch.id, { meals: 2 });
  assert.equal(entry.name, 'Burgers (2 of them)');
  assert.equal(entry.macros.kcal, 926);
  assert.equal(after.left.meals, 12);
  // weighed after all: the grams come back
  const { batch: w } = await B.editBatch(V, batch.id, { cooked: { net: 3000 } });
  assert.ok(!w.counted && w.meal.grams === 214);
});

test('a line’s name is the food, whatever he wrote around it', () => {
  assert.deepEqual(['1kg lean beef patties (5 patties, cooked, drained), 1 patty per bowl', '6 lb 96/4 ground beef', '450g (dry) Jasmine rice', '1 1/4 cups caramelised brown onion', '2 garlic cloves', 'Salt', '3 large white onions, sliced'].map(B.foodName),
    ['Lean beef patties', '96/4 ground beef', 'Jasmine rice', 'Caramelised brown onion', 'Garlic cloves', 'Salt', 'Large white onions']);
});
