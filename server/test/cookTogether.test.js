// SEVERAL RECIPES, ONE COOK, END TO END (lib/cookSession.js): plan, cook, fridge, undo.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-ck-'));
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = await mkdtemp(path.join(tmpdir(), 'nova-ckv-'));
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { RECIPE_FILE } from './fixtures.js';
await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });
await writeFile(path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md'), RECIPE_FILE);
const { loadRecipes } = await import('../lib/recipes.js');
const C = await import('../lib/cookSession.js');
const { checkSteps, knownSteps } = await import('../lib/recipeSteps.js');
const { coverOf } = await import('../lib/batchCook.js');
after(async () => { await rm(vault, { recursive: true, force: true }); await rm(process.env.NOVA_DATA_DIR, { recursive: true, force: true }); });

const recipes = await loadRecipes(vault);
const [a, b] = recipes;
const step = (o) => ({ tell: '', short: 'It', off: 'It is done.', mins: 5, hands: 5, from: 'guess', uses: [], after: [], ...o });
const readA = { makes: 6, makesWord: 'meals', steps: [step({ id: 'r', say: 'Rice on', tell: 'Cook 250 g dry rice. Lid on.', mins: 15, hands: 2, uses: ['ring'], shared: 'rice', sharedGrams: 250 }), step({ id: 'm', say: 'Brown the mince', mins: 10, hands: 2, mind: true, uses: ['ring'], meat: 1400 }), step({ id: 'f', say: 'Fold it through', mins: 3, after: ['r', 'm'] }), step({ id: 'w', say: 'Weigh and split', mins: 4, after: ['f'], split: 'weigh' })] };
const readB = { makes: 4, makesWord: 'bowls', steps: [step({ id: 'r', say: 'Rice on', mins: 15, hands: 2, uses: ['ring'], shared: 'rice', sharedGrams: 125 }), step({ id: 'c', say: 'Chop the veg', mins: 6, veg: 'capsicum' }), step({ id: 'b', say: 'Build the bowls', mins: 5, after: ['r', 'c'], split: 'count' })] };
const ask = async (prompt) => (prompt.includes(`RECIPE: ${a.name}`) ? readA : readB);
// the fridge, without the food database
let n = 0; const fridge = new Map();
const pots = { startBatch: async (_v, { recipeId }) => { if (recipeId === 'bad') throw new Error('no numbers'); return { lines: [{ name: 'x', grams: 100, per100: { p: 1, c: 1, f: 1, kcal: 10 } }] }; }, createBatch: async (_v, x) => { const id = `b${n += 1}`; fridge.set(id, x); return { batch: { id } }; } };

test('two dishes become one plan for his kitchen: one pot of rice, two pans of mince, each said plainly', async () => {
  const p = await C.planFor(vault, [a.id, b.id], { ask });
  assert.equal(p.ready, true);
  const rice = p.rows.filter((r) => r.say === 'Rice on');
  assert.equal(rice.length, 1); assert.match(rice[0].tell, /^375 g in one pot, for .*\. Lid on\.$/); assert.doesNotMatch(rice[0].tell, /250/); assert.match(p.notes[0], /goes in one pot: 375 g/);
  assert.match(p.rows.find((r) => r.say === 'Fold it through').tell, /^Take two thirds of the rice\./); assert.match(p.rows.find((r) => r.say === 'Build the bowls').tell, /^Take a third of the rice\./);
  assert.deepEqual(p.rows.filter((r) => r.of).map((r) => [r.lot, r.of]), [[1, 2], [2, 2]]);
  assert.ok(p.mins < p.apart && p.dishes.every((d) => d.mins > 0));
});
test('a kitchen without the kit says which dish needs it; he can say what he has', async () => {
  assert.throws(() => C.composeCook([{ recipe: a, read: checkSteps({ steps: [step({ id: 'x', say: 'Air fry it', uses: ['airfryer'], hands: 1 })] }, a) }], { ...C.KIT0, airfryer: 0 }), /is written for an air fryer/);
  assert.equal((await C.setKitchen({ ring: 2, oven: 99, nonsense: 1 })).ring, 2); assert.deepEqual(Object.keys(await C.kitchen()).sort(), ['airfryer', 'microwave', 'oven', 'ring', 'slowcooker']); assert.equal((await C.kitchen()).oven, 2);
});
test('cooked through: a tap sent twice counts once, the pot weighed on the way is not made again, the times are kept, one undo', async () => {
  const at0 = Date.now() - 3600_000;
  let s = await C.startCook(vault, { recipeIds: [a.id, b.id], at: at0 }, { ask });
  await assert.rejects(C.startCook(vault, { recipeIds: [b.id] }, { ask }), /already cooking/);
  const first = s.turn;
  ({ session: s } = await C.actCook({ id: s.id, acts: [{ key: 'k1', type: 'done', at: at0 + 120_000 }] }));
  const second = s.turn; assert.notEqual(second, first);
  ({ session: s } = await C.actCook({ id: s.id, acts: [{ key: 'k1', type: 'done', at: at0 + 120_000 }] })); assert.equal(s.turn, second);
  let t = at0 + 120_000;
  for (let i = 0; i < 40 && (s.turn || s.waitFor); i += 1) { t += 4 * 60_000; ({ session: s } = await C.actCook({ id: s.id, acts: [{ key: `t${i}`, type: s.turn ? 'done' : 'tick', at: t }] })); }
  assert.equal(s.turn, null);
  await C.actCook({ id: s.id, acts: [{ key: 'w', type: 'weighed', id: a.id, mins: 'pot1', at: t }] });
  const out = await C.finishCook(vault, { id: s.id, counts: { [b.id]: 5 }, at: t }, { pots });
  assert.deepEqual([out.made.map((m) => m.batchId), fridge.get('b1').meals, fridge.get('b1').counted], [['pot1', 'b1'], 5, true]);
  assert.equal(await C.loadCook(), null);
  assert.ok((await knownSteps(a)).steps.concat((await knownSteps(b)).steps).some((x) => x.from === 'yours'), 'his own times are used next time');
  await assert.rejects(C.finishCook(vault, { id: s.id }, { pots }), /already finished/);
  await C.undoCook(vault, { ...out.undo, ids: [] });
  assert.equal((await C.loadCook()).id, s.id); assert.ok(!(await knownSteps(b)).steps.some((x) => x.from === 'yours'));
  assert.equal((await C.stopCook({ id: s.id })).stopped, true); assert.equal((await C.resumeCook({ id: s.id })).id, s.id);
});
test('nine at one a day is nine days, and the sessions among them', async () => {
  const now = new Date(2026, 11, 28, 18);
  const c = await coverOf(vault, 9, { now, deps: { program: async () => ({ routines: [{ id: 'p', name: 'Push', exercises: [] }], schedule: { monday: 'p', wednesday: 'p' } }) } });
  assert.deepEqual(c, { to: '2027-01-05', sessions: 3 });
});

test('one Undo is all of it or none of it: a dish already eaten from stops it before anything moves', async () => {
  const { createBatch, listBatches, logPortion } = await import('../lib/batchCook.js');
  const lines = [{ name: 'x', grams: 1000, per100: { p: 10, c: 1, f: 1, kcal: 60 } }];
  const { batch: one } = await createBatch(vault, { recipeId: a.id, name: a.name, lines, counted: true, meals: 4 });
  const { batch: two } = await createBatch(vault, { recipeId: b.id, name: b.name, lines, counted: true, meals: 4 });
  const { entry, day } = await logPortion(vault, two.id, { meals: 1 });
  await assert.rejects(C.undoCook(vault, { ids: [one.id, two.id] }), /You have eaten from/);
  assert.equal((await listBatches(vault)).open.length, 2);
  await (await import('../lib/foodLog.js')).removeEntryOn(day.date, entry.id);
  await C.undoCook(vault, { ids: [one.id, two.id, 'gone'] });
  assert.equal((await listBatches(vault)).open.length, 0);
});
