// A MEAL IS PART OF THE PROGRAM (22 Dec 2026): Coach's `meal` line, from his
// reply to a card, to the vault and back again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-coachmeal-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
const V = path.join(root, 'vault');
mkdirSync(path.join(V, 'Wiki/Health'), { recursive: true });
const recipe = (n, name, kcal, p, extra = '') => `## ${n}. ${name}\n**Macros:** ${p}g P / 20g C / 10g F / ${kcal} kcal\n**Serves:** 1\n\n### Ingredients\n- 100g ${extra || 'beef mince'}\n\n### Method\n1. Cook it.\n\n---\n`;
writeFileSync(path.join(V, 'Wiki/Health/Meal Prep Recipe Collection.md'), `---\nproteinFloorG: 165\ntargetKcal: 2200\nweightKg: 90\nheightCm: 180\n---\n# PART 1 — CORE DAILY MEALS\n\n${recipe(1, 'Baked Omelette', 637, 69, 'eggs')}${recipe(2, 'Boy Kibble', 1003, 80)}${recipe(3, 'Works Burger', 552, 66)}${recipe(4, 'Tuna Bowl', 500, 50, 'tuna')}`);
const ROT = path.join(V, 'Wiki/Health/Daily Rotation.md');
writeFileSync(ROT, `---\ntype: rotation\nversion: 2\nslots:\n  breakfast:\n    - baked-omelette\n  lunch:\n    - boy-kibble\n    - works-burger\nfocus:\n  breakfast: baked-omelette\n  lunch: boy-kibble\ncustom:\n  - key: extra-3\n    label: Post-workout\n---\n# Daily Rotation\n`);

const { validateCoachEdit, routeForAction, slotNamed } = await import('../lib/coach.js');
const { settleCoachChanges, receiptLines } = await import('../lib/coachProposals.js');
const { approveRecord, undoRecord } = await import('../lib/inbox.js');
const { getRecord, listRecords } = await import('../lib/inboxStore.js');
const { applyMealChanges, restoreMeals, loadRotation } = await import('../lib/rotation.js');
const { loadRecipeData } = await import('../lib/recipes.js');
const { dayShape } = await import('../lib/onePlan.js');
const { buildSuggestion, COACH_ROUTES } = await import('../../src/coachSuggestions.js');
const { plainMeaning } = await import('../../src/plainMeaning.js');

test('the line is checked against his own plan and recipes, and names what it does to both kinds of day', async () => {
  const v = await validateCoachEdit(V, { action: 'meal', slot: 'meal 2', to: 'works burger', reason: 'keeps the cut on track' });
  assert.equal(routeForAction(v.payload.action), 'meal-plan');
  assert.equal(v.title, 'Coach: Meal 2 → Works Burger (was Boy Kibble)');
  assert.deepEqual(v.payload.changes, [{ slot: 'lunch', slotLabel: 'Meal 2', op: 'focus', recipeId: 'works-burger', name: 'Works Burger', was: 'Boy Kibble', days: 'every' }]);
  assert.ok(v.payload.effect.training, 'code works out the before and after, never the model');
  // the words people use for a slot
  const rot = await loadRotation(V, (await loadRecipeData(V)).recipes);
  assert.deepEqual(['Lunch', 'meal two', 'post workout', 'Post-workout', 'elevenses'].map((n) => slotNamed(rot, n)), ['lunch', 'lunch', 'extra-3', 'extra-3', null]);
});

test('what cannot stand is refused with the reason, before any card exists', async () => {
  const no = async (raw, re, kind) => assert.rejects(() => validateCoachEdit(V, { action: 'meal', ...raw }), (e) => { assert.match(e.message, re); if (kind) assert.equal(e.kind, kind); return true; });
  await no({ slot: 'Elevenses', to: 'Works Burger' }, /no meal called "Elevenses" in his plan \(it has: Pre-workout, Meal 1, Meal 2, Meal 3, Post-workout\)/);
  await no({ slot: 'Meal 2', to: 'Quinoa Surprise' }, /no recipe called "Quinoa Surprise"/);
  await no({ slot: 'Meal 2', to: 'Boy Kibble' }, /Meal 2 is already Boy Kibble/, 'substance');
  await no({ slot: 'Meal 2' }, /names the dish in "to"/);
  // leaving a meal out is for one kind of day, and there must be a meal to leave out
  await no({ slot: 'Meal 2', skip: true }, /for one kind of day/);
  await no({ slot: 'Post-workout', skip: true, days: 'training' }, /has nothing in it to leave out/, 'substance');
  assert.equal((await listRecords()).length, 0);
});

test('one kind of day: a dish of its own, or left out, and the vault page says so in words', async () => {
  const v = await validateCoachEdit(V, { action: 'meal', slot: 'Meal 2', skip: true, days: 'rest day' });
  assert.equal(v.title, 'Coach: leave out Meal 2 on rest days (Boy Kibble)');
  assert.deepEqual(v.payload.changes, [{ slot: 'lunch', slotLabel: 'Meal 2', op: 'skip', recipeId: null, name: null, was: 'Boy Kibble', days: 'rest' }]);
  const w = await validateCoachEdit(V, { action: 'meal', slot: 'Meal 2', to: 'Works Burger', days: 'training' });
  assert.equal(w.payload.changes[0].days, 'training');
  const before = readFileSync(ROT, 'utf8');
  const recipes = (await loadRecipeData(V)).recipes;
  const { prior } = await applyMealChanges(V, recipes, [...v.payload.changes, ...w.payload.changes]);
  assert.match(readFileSync(ROT, 'utf8'), /On rest days: without Meal 2\./);
  const rot = await loadRotation(V, recipes);
  assert.equal(dayShape('training', rot).slots.find((s) => s.key === 'lunch').dish.id, 'works-burger');
  assert.equal(dayShape('rest', rot).slots.find((s) => s.key === 'lunch').state, 'off');
  await restoreMeals(V, recipes, prior);
  assert.deepEqual((await loadRotation(V, recipes)).shapes, undefined);
  assert.equal(readFileSync(ROT, 'utf8').includes('works-burger\n  lunch'), before.includes('works-burger\n  lunch'));
});

test('from Coach’s reply to a card, his yes, and an Undo that puts back exactly what was there', async () => {
  const before = readFileSync(ROT, 'utf8');
  const out = await settleCoachChanges(V, { question: 'what about food?', replyText: 'Swap lunch.\nPROPOSE {"action":"meal","slot":"Meal 2","to":"Works Burger","reason":"it keeps your cut on track"}' });
  assert.equal(out.filed.length, 1);
  const id = out.filed[0].recordId;
  const rec = await getRecord(id);
  assert.equal(rec.status, 'pending', 'his yes, always');
  const card = buildSuggestion(rec, { routines: [], schedule: {} });
  assert.equal(card.headline, 'Meal 2: Works Burger');
  assert.match(card.why, /^It keeps your cut on track/);
  assert.match(plainMeaning(rec), /^Makes Meal 2 Works Burger instead of Boy Kibble\./);
  const done = await approveRecord(V, id);
  assert.equal(done.destination, 'Your meals: Meal 2 is Works Burger now, it was Boy Kibble');
  const recipes = (await loadRecipeData(V)).recipes;
  assert.equal((await loadRotation(V, recipes)).slots.lunch.id, 'works-burger');
  assert.equal((await loadRotation(V, recipes)).options.lunch.length, 2, 'his other option is still there to flick to');
  await undoRecord(V, id);
  assert.equal((await loadRotation(V, recipes)).slots.lunch.id, 'boy-kibble');
  assert.doesNotMatch(readFileSync(ROT, 'utf8'), /shapes/, 'nothing new is left in his file');
  assert.match(before, /focus:/);
});

test('a second thought about the same meal replaces the waiting card when another agent asks; an order says what was done', async () => {
  const say = (dish) => settleCoachChanges(V, { question: 'q', consulted: true, replyText: `PROPOSE {"action":"meal","slot":"Meal 1","to":"${dish}"}` });
  const a = await say('Works Burger');
  const b = await say('Tuna Bowl');
  assert.equal(b.filed[0].replaced[0].id, a.filed[0].recordId);
  assert.equal((await getRecord(a.filed[0].recordId)).status, 'withdrawn');
  const again = await say('Tuna Bowl');
  assert.equal(again.filed[0].duplicate, true, 'the same change is never filed twice');
  assert.deepEqual(receiptLines({ filed: [{ route: 'meal-plan', status: 'done', payload: b.filed[0].payload, title: 'x' }] }), ['Done: Meal 1 is Tuna Bowl now.']);
  assert.ok(COACH_ROUTES.includes('meal-plan'), 'it is one of Coach’s cards on Train');
});

test('a meal that differs by kind of day: stored as only what differs, read by the plan, and gone again on Undo', async () => {
  const recipes = (await loadRecipeData(V)).recipes;
  const start = await loadRotation(V, recipes);
  assert.ok(!('shapes' in start), 'absent until he chooses one');
  const { rotation, prior } = await applyMealChanges(V, recipes, [
    { slot: 'lunch', op: 'focus', recipeId: 'works-burger', days: 'rest' },
    { slot: 'breakfast', op: 'skip', days: 'training' },
  ]);
  assert.deepEqual(rotation.shapes, { training: { skip: ['breakfast'] }, rest: { focus: { lunch: 'works-burger' } } });
  assert.equal(rotation.slots.lunch.id, 'boy-kibble', 'the plan for every other day is untouched');
  assert.equal(dayShape('rest', rotation).slots.find((s) => s.key === 'lunch').dish.id, 'works-burger');
  assert.equal(dayShape('training', rotation).slots.find((s) => s.key === 'breakfast').state, 'off');
  // naming a dish for every day clears the difference
  const all = await applyMealChanges(V, recipes, [{ slot: 'breakfast', op: 'focus', recipeId: 'tuna-bowl', days: 'every' }]);
  assert.deepEqual(all.rotation.shapes, { rest: { focus: { lunch: 'works-burger' } } });
  await restoreMeals(V, recipes, all.prior);
  const back = await restoreMeals(V, recipes, prior);
  assert.ok(!('shapes' in back));
  assert.deepEqual(Object.fromEntries(Object.entries(back.slots).filter(([, s]) => s).map(([k, s]) => [k, s.id])), Object.fromEntries(Object.entries(start.slots).filter(([, s]) => s).map(([k, s]) => [k, s.id])));
});
