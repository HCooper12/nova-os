// A RECIPE READ INTO STEPS (lib/recipeSteps.js): what the model says is held to what may be believed.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-rs-'));
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
const { checkSteps, stepsFor, keepTimes, knownSteps, restoreTimes, buildStepsPrompt } = await import('../lib/recipeSteps.js');
after(() => rm(process.env.NOVA_DATA_DIR, { recursive: true, force: true }));

const recipe = { id: 'r1', name: 'Mince bowl', servings: 4, ingredients: [{ qty: '2kg', name: 'mince' }], method: ['Brown the mince.', 'Add the veg and cook for 6 to 8 minutes.'] };
const step = (o) => ({ id: 'a', say: 'Do it', tell: '', short: 'It', off: 'It is done.', mins: 5, hands: 5, from: 'guess', uses: [], after: [], ...o });

test('a time is the recipe’s only when the recipe says it', () => {
  const r = checkSteps({ steps: [step({ id: 'a', mins: 8, from: 'recipe', uses: ['ring'], hands: 2 }), step({ id: 'b', mins: 10, from: 'recipe', uses: ['ring'], hands: 2 })] }, recipe);
  assert.deepEqual(r.steps.map((s) => s.from), ['recipe', 'guess']);
});
test('meat past a panful is split over pans, minding is never the whole time, and kit that does not exist is dropped', () => {
  const [s] = checkSteps({ steps: [step({ mins: 12, hands: 12, mind: true, uses: ['ring', 'smoker'], meat: 2000 })] }, recipe).steps;
  assert.deepEqual([s.lots, s.hands, s.mind, s.uses], [3, 4, true, ['ring']]);
});
test('a circle is broken, an unknown step is let go, and dividing up waits for everything', () => {
  const r = checkSteps({ steps: [step({ id: 'a', after: ['b'] }), step({ id: 'b', after: ['a', 'zz'] }), step({ id: 'c' }), step({ id: 'd', split: 'weigh', after: ['a'] })] }, recipe).steps;
  assert.deepEqual(r.map((s) => s.after), [['s2'], [], ['s4']].slice(0, 2).concat([[], ['s1', 's3']]));
  assert.throws(() => checkSteps({ steps: [] }, recipe), /could not find the steps/);
});
test('chopping one vegetable for two dishes adds up; boiling rice is shared with its weight', () => {
  const r = checkSteps({ steps: [step({ veg: 'Onion' }), step({ id: 'b', shared: 'rice', sharedGrams: 250, uses: ['ring'], hands: 2, mins: 15 }), step({ id: 'c', hands: 0, mins: 4 })] }, recipe).steps;
  assert.deepEqual([r[0].same, r[0].adds, r[1].same, r[1].grams, r[2].hands], ['chop:onion', true, 'rice', 250, 0]);
});
test('read once, read again only when the recipe changes; his time beats a measured one, and both undo', async () => {
  let asked = 0; const ask = async () => { asked += 1; return { makes: 6, makesWord: 'Meals', steps: [step({ say: 'Brown the mince' })] }; };
  await Promise.all([stepsFor(recipe, { ask }), stepsFor(recipe, { ask })]); await stepsFor(recipe, { ask });
  assert.equal(asked, 1);
  await keepTimes('r1', { s1: 9 }, { measured: true });
  assert.deepEqual([(await knownSteps(recipe)).steps[0].mins, (await knownSteps(recipe)).steps[0].from], [9, 'yours']);
  const { prior } = await keepTimes('r1', { s1: 12 });
  await keepTimes('r1', { s1: 4 }, { measured: true });
  assert.deepEqual([(await knownSteps(recipe)).steps[0].mins, (await knownSteps(recipe)).steps[0].from], [12, 'set']);
  await restoreTimes('r1', prior); assert.equal((await knownSteps(recipe)).steps[0].mins, 9);
  assert.equal(await knownSteps({ ...recipe, method: ['Changed.'] }), null);
  assert.match(buildStepsPrompt(recipe), /Brown the mince/);
});
