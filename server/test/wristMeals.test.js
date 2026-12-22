// HIS PLANNED MEALS ON THE WRIST (mockup 149): the phone's meals and the phone's tick.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-wm-data-'));
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = await mkdtemp(path.join(tmpdir(), 'nova-wm-'));

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { RECIPE_FILE } from './fixtures.js';

await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });
await writeFile(path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md'), RECIPE_FILE);
const { loadRecipes } = await import('../lib/recipes.js');
const { addSlotOption, loadRotation } = await import('../lib/rotation.js');
const { getDay } = await import('../lib/foodLog.js');
const { mealRows, nextToEat, wristDish } = await import('../lib/wristMeals.js');
const { default: wristRouter } = await import('../routes/wrist.js');

const recipes = await loadRecipes(vault);
const [a, b] = recipes;
await addSlotOption(vault, recipes, 'lunch', a.id);
await addSlotOption(vault, recipes, 'lunch', b.id);
const app = express(); app.use(express.json()); app.use(wristRouter(vault));
const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const url = `http://127.0.0.1:${server.address().port}`;
const post = async (p, body) => { const r = await fetch(url + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
test.after(async () => { server.close(); await rm(vault, { recursive: true, force: true }); await rm(process.env.NOVA_DATA_DIR, { recursive: true, force: true }); });

test('a tick on the wrist is the tick on Fuel, in the log once, and comes back off', async () => {
  const t = await (await fetch(`${url}/wrist/today`)).json();
  assert.deepEqual(t.meals.map((m) => [m.letter, m.open || false]), [['1', true], ['2', false], ['3', true]], 'an empty Pre-workout asks nothing; an empty meal says so');
  assert.equal(t.meals[1].options.length, 2);
  const on = await post('/wrist/meal', { slot: 'lunch', recipeId: a.id, eaten: true });
  assert.equal(on.meals[1].eaten, true);
  assert.equal(on.protein.value, Math.round(a.macros.p));
  await post('/wrist/meal', { slot: 'lunch', recipeId: a.id, eaten: true });
  assert.equal((await getDay()).entries.length, 1);
  assert.equal((await loadRotation(vault, recipes)).options.lunch.find((d) => d.id === a.id).eaten, true);
  const off = await post('/wrist/meal', { slot: 'lunch', recipeId: a.id, eaten: false });
  assert.deepEqual([off.meals[1].eaten, off.protein.value, (await getDay()).entries.length], [false, 0, 0]);
});

test('half of the other option logs half of that dish, and nonsense is refused in words', async () => {
  const r = await post('/wrist/meal', { slot: 'lunch', recipeId: b.id, eaten: true, times: 0.5 });
  const row = r.meals.find((m) => m.eaten);
  assert.deepEqual([row.id, row.macros.kcal], [b.id, Math.round(b.macros.kcal / 2)]);
  await post('/wrist/meal', { slot: 'lunch', recipeId: b.id, eaten: false });
  assert.equal((await post('/wrist/meal', { slot: 'lunch', recipeId: 'ghost' })).status, 409);
  assert.equal((await post('/wrist/meal', { slot: 'lunch', recipeId: b.id, times: 9 })).status, 400);
  assert.equal((await post('/wrist/meal', { slot: 'lunch' })).status, 400);
});

test('a meal with no place today is not sent; after training its own meal is next', () => {
  const dish = (id, eaten = false) => ({ id, name: id, macros: { p: 10, c: 1, f: 1, kcal: 100 }, eaten, focus: true });
  const rot = { order: ['preworkout', 'lunch', 'x'], labels: { preworkout: 'Pre-workout', lunch: 'Meal 2', x: 'Post-workout' }, options: { preworkout: [dish('p')], lunch: [dish('l')], x: [dish('shake')] }, slots: { preworkout: dish('p'), lunch: dish('l'), x: dish('shake') } };
  assert.equal(nextToEat(mealRows(rot), { afterTraining: true }).id, 'shake');
  assert.equal(nextToEat(mealRows(rot)).id, 'l');
  const rest = mealRows({ ...rot, today: { off: ['preworkout', 'x'] } });
  assert.deepEqual(rest.map((m) => m.id), ['l']);
  assert.equal(nextToEat(mealRows({ ...rot, options: { lunch: [dish('l', true)] } })), null);
});

test('a dish in as few words as a wrist needs', () => {
  assert.deepEqual(['Beef mince boy-kibble', 'High Protein Baked Omelette', 'Works Burger', 'Rice cakes with banana and honey', 'Bacon & Fried Eggs on Sourdough'].map(wristDish), ['Boy-kibble', 'Baked Omelette', 'Works Burger', 'Rice cakes', 'Bacon & Fried Eggs on Sourdough']);
});
