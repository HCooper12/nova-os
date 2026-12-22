// WHICH MEALS TODAY HOLDS (src/mealDay.js, lib/todayKind.js, lib/rotation.js):
// the total and the page must always agree, on both kinds of day.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-mealday-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
const V = path.join(root, 'vault');
mkdirSync(path.join(V, 'Wiki/Health'), { recursive: true });
const recipe = (n, name, kcal, p) => `## ${n}. ${name}\n**Macros:** ${p}g P / 20g C / 10g F / ${kcal} kcal\n**Serves:** 1\n\n### Ingredients\n- 100g beef mince\n\n### Method\n1. Cook it.\n\n---\n`;
writeFileSync(path.join(V, 'Wiki/Health/Meal Prep Recipe Collection.md'), `---\nproteinFloorG: 165\ntargetKcal: 2200\nweightKg: 90\nheightCm: 180\n---\n# PART 1 — CORE DAILY MEALS\n\n${recipe(1, 'Rice Cakes', 150, 2)}${recipe(2, 'Omelette', 600, 60)}${recipe(3, 'Burger', 550, 65)}${recipe(4, 'Smoothie', 450, 40)}`);
const ROT = path.join(V, 'Wiki/Health/Daily Rotation.md');
const page = () => writeFileSync(ROT, `---\ntype: rotation\nversion: 2\nslots:\n  preworkout:\n    - rice-cakes\n  breakfast:\n    - omelette\n  lunch:\n    - burger\n    - omelette\n  extra-3:\n    - smoothie\nfocus:\n  preworkout: rice-cakes\n  breakfast: omelette\n  lunch: burger\n  extra-3: smoothie\ncustom:\n  - key: extra-3\n    label: Post-workout\n---\n# Daily Rotation\n`);

const { slotRole, offSlots, dishOn } = await import('../../src/mealDay.js');
const { todayKind } = await import('../lib/todayKind.js');
const { dayKinds } = await import('../lib/onePlan.js');
const { loadRotation, setOptionEaten, setSlotFocus, applyMealChanges } = await import('../lib/rotation.js');
const { loadRecipeData } = await import('../lib/recipes.js');
const { localDateISO } = await import('../lib/localDate.js');

const order = ['preworkout', 'breakfast', 'lunch', 'extra-3'];
const labels = { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', 'extra-3': 'Post-workout' };

test('the workout meals come off on a rest day, what he left out comes off on its day, and a guess hides nothing', () => {
  assert.deepEqual(offSlots('rest', { order, labels }), ['preworkout', 'extra-3']);
  assert.deepEqual(offSlots('training', { order, labels }), []);
  assert.deepEqual(offSlots('training', { order, labels, shapes: { training: { skip: ['extra-3'] } } }), ['extra-3']);
  assert.deepEqual(offSlots('rest', { order, labels, shapes: { rest: { keep: ['preworkout'] } } }), ['extra-3']);
  assert.deepEqual(offSlots(null, { order, labels, shapes: { training: { skip: ['lunch'] } } }), []);
  assert.equal(slotRole('extra-3', 'Post-workout'), 'post');
  const dishes = [{ id: 'a', focus: true }, { id: 'b' }];
  assert.equal(dishOn('rest', 'lunch', dishes, { rest: { focus: { lunch: 'b' } } }).id, 'b');
  assert.equal(dishOn('training', 'lunch', dishes, { rest: { focus: { lunch: 'b' } } }).id, 'a');
});

const routine = { id: 'a', name: 'Push A', exercises: [{ exerciseId: 'x', targetSets: 3 }] };
const today = localDateISO();
const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date(`${today}T12:00:00`).getDay()];
const deps = (over = {}) => ({ routines: async () => ({ routines: [routine], schedule: {} }), sessions: async () => [], makeup: async () => null, dayPlans: async () => [], ...over });

test('today is known from what is planned and what is done, and unknown when nothing says', async () => {
  assert.equal((await todayKind(V, { deps: deps() })).kind, 'rest');
  assert.deepEqual(await todayKind(V, { deps: deps({ routines: async () => ({ routines: [routine], schedule: { [weekday]: 'a' } }) }) }), { date: today, kind: 'training', state: 'planned', session: { id: 'a', name: 'Push A' } });
  // he trained on a rest day: it is a training day, and the pre-workout is back
  assert.equal((await todayKind(V, { deps: deps({ sessions: async () => [{ date: today, routineId: 'a', routineName: 'Push A', finishedAt: `${today}T02:00:00Z`, exercises: [] }] }) })).state, 'done');
  // a date with its own plan beats the weekday
  assert.equal((await todayKind(V, { deps: deps({ dayPlans: async () => [{ date: today, routineIds: ['a'] }] }) })).kind, 'training');
  assert.equal(await todayKind(V, { deps: deps({ routines: async () => ({ routines: [], schedule: {} }) }) }), null, 'no program: nobody knows, so nothing is hidden');
  assert.equal(await todayKind(V, { deps: deps({ sessions: async () => { throw new Error('unreadable'); } }) }), null);
});

test('two sessions planned for one date are one training day, named for both', () => {
  const b = { id: 'b', name: 'Arms', exercises: [{ targetSets: 4 }] };
  const [d] = dayKinds({ today, days: 1, routines: [routine, b], dayPlans: [{ date: today, routineIds: ['a', 'b'] }] });
  assert.deepEqual([d.kind, d.session.name, d.session.sets], ['training', 'Push A and Arms', 7]);
});

const program = (day) => writeFileSync(path.join(V, 'Wiki/Health/Workout Routines.md'), `---\ntype: workout-routines\nroutines:\n  - id: a\n    name: Push A\n    exercises: []\nschedule:\n  ${day}: a\n---\n# Routines\n`);

test('the day’s total is the meals the page draws: off is out of it, and in again the moment he has it', async () => {
  const { recipes } = await loadRecipeData(V);
  page();
  // no program: everything counts, as it always did
  let rot = await loadRotation(V, recipes);
  assert.equal(rot.today, undefined);
  assert.equal(rot.totals.kcal, 1750);
  // a rest day
  const other = weekday === 'monday' ? 'tuesday' : 'monday';
  program(other);
  rot = await loadRotation(V, recipes);
  assert.ok(rot.today, 'the program was read');
  assert.deepEqual([rot.today.kind, rot.today.off], ['rest', ['preworkout', 'extra-3']]);
  assert.equal(rot.totals.kcal, 1150);
  assert.equal(rot.slots.preworkout.off, true);
  rot = await setOptionEaten(V, recipes, 'preworkout', 'rice-cakes', true);
  assert.deepEqual(rot.today.off, ['extra-3']);
  assert.equal(rot.totals.kcal, 1300, 'he had it anyway, so it is part of the day');
  await setOptionEaten(V, recipes, 'preworkout', 'rice-cakes', false);
  // its own dish for this kind of day, and a flick changes that kind alone
  await applyMealChanges(V, recipes, [{ slot: 'lunch', op: 'focus', recipeId: 'omelette', days: 'rest' }]);
  rot = await loadRotation(V, recipes);
  assert.equal(rot.slots.lunch.id, 'omelette');
  rot = await setSlotFocus(V, recipes, 'lunch', 'burger');
  assert.equal(rot.slots.lunch.id, 'burger');
  assert.equal(rot.shapes.rest.focus.lunch, 'burger');
  assert.match(readFileSync(ROT, 'utf8'), /shapes:/);
});
