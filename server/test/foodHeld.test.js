// WHAT HE ATE IS KEPT WHEN THE MAC CANNOT WRITE IT (19 Dec, his yes).
//
// 10 Dec, 21:25: three meal ticks in 30 s while iCloud refused the vault
// read. /rotation/eaten answered 400 ("bad input"), the phone dropped each,
// and nothing has been logged since. Now the route says 503, the phone keeps
// the tick in the Outbox, and the overlay draws it on the plate and on its
// rotation tile until it files. chmod 000 plays iCloud here.
import { mkdtemp, mkdir, writeFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'nova-food-held-'));
const vaultDir = await mkdtemp(path.join(os.tmpdir(), 'nova-food-held-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

const test = (await import('node:test')).default;
const assert = (await import('node:assert/strict')).default;
const express = (await import('express')).default;
const { recipesRouter } = await import('../routes/recipes.js');
const { foodDayWithQueued, rotationWithQueued, QUEUED_PREFIX } = await import('../../src/outboxOverlay.js');

const RECIPES = path.join(vaultDir, 'Wiki/Health/Meal Prep Recipe Collection.md');
await mkdir(path.dirname(RECIPES), { recursive: true });
await writeFile(RECIPES, '# Meal Prep Recipe Collection\n');

async function server() {
  const app = express();
  app.use(express.json());
  app.use('/api', recipesRouter(vaultDir));
  return new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/api` })); });
}
const post = (base, p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('a meal tick the Mac cannot read for is a 503 the phone keeps; a real refusal is still a 400', { skip: process.getuid?.() === 0 ? 'root can read a chmod 000 file' : false }, async () => {
  const { srv, base } = await server();
  try {
    const wrong = await post(base, '/rotation/eaten', { slot: 'lunch', recipeId: 'not-a-recipe', eaten: true });
    assert.equal(wrong.status, 400, 'a meal that is not an option is his request, refused');
    await chmod(RECIPES, 0o000);
    let refused;
    try { refused = await post(base, '/rotation/eaten', { slot: 'lunch', recipeId: 'lasagna', eaten: true }); } finally { await chmod(RECIPES, 0o644); }
    assert.equal(refused.status, 503, 'the Mac could not read the vault: not his mistake');
    assert.ok((await refused.json()).error, 'it still says what happened');
  } finally {
    srv.close();
  }
});

const DAY = '2026-12-10';
const tick = (id, payload, at = '2026-12-10T10:25:15.000Z') => ({ id, kind: 'rotationEaten', status: 'queued', queuedAt: at, payload: { date: DAY, ...payload } });
const LASAGNA = { slot: 'dinner', recipeId: 'lasagna', eaten: true, name: 'Lasagna', macros: { p: 42, c: 38, f: 17, kcal: 473 } };

test('a kept meal tick is on the plate, once, until it files', () => {
  const day = { date: DAY, entries: [{ id: 'e1', name: 'Oats', source: 'history', macros: { p: 10, c: 50, f: 5, kcal: 290 } }] };
  const out = foodDayWithQueued(day, [tick('q1', LASAGNA)]);
  const row = out.entries.find((e) => e.id === `${QUEUED_PREFIX}q1`);
  assert.ok(row, 'the meal he ticked is on the plate');
  assert.equal(row.name, 'Lasagna');
  assert.equal(row.macros.kcal, 473, 'it counts in the day, as he ate it');
  assert.equal(row.source, 'rotation');
  assert.equal(row.queued, true);
  // the Mac already has it: not drawn twice
  const landed = { date: DAY, entries: [...day.entries, { id: 'e2', name: 'Lasagna', source: 'rotation', slot: 'dinner', recipeId: 'lasagna', macros: LASAGNA.macros }] };
  assert.equal(foodDayWithQueued(landed, [tick('q1', LASAGNA)]).entries.filter((e) => e.name === 'Lasagna').length, 1);
  // a tick then an un-tick cancel; an un-tick alone hides the Mac's row
  assert.equal(foodDayWithQueued(day, [tick('q1', LASAGNA), tick('q2', { ...LASAGNA, eaten: false })]).entries.length, 1);
  assert.equal(foodDayWithQueued(landed, [tick('q2', { ...LASAGNA, eaten: false })]).entries.some((e) => e.name === 'Lasagna'), false);
  // another day's tick stays on its own day, and nothing waiting changes nothing
  assert.equal(foodDayWithQueued({ date: '2026-12-11', entries: day.entries }, [tick('q1', LASAGNA)]).entries.length, 1);
  assert.equal(foodDayWithQueued(day, []), day, 'the same object back when nothing waits');
});

test('a kept meal tick is ticked on its rotation tile today, and only today', () => {
  const rot = {
    options: { dinner: [{ id: 'lasagna', name: 'Lasagna', focus: true, eaten: false }, { id: 'chilli', name: 'Chilli', eaten: false }] },
    slots: { dinner: { id: 'lasagna', name: 'Lasagna', focus: true, eaten: false, optionCount: 2, eatenCount: 0 } },
  };
  const out = rotationWithQueued(rot, [tick('q1', LASAGNA)], DAY);
  assert.equal(out.options.dinner[0].eaten, true);
  assert.equal(out.options.dinner[0].consumed, true);
  assert.equal(out.slots.dinner.eatenCount, 1);
  assert.equal(out.options.dinner[1].eaten, false, 'the other option is untouched');
  assert.equal(rotationWithQueued(rot, [tick('q1', LASAGNA)], '2026-12-11'), rot, 'a tick for another day leaves today alone');
  assert.equal(rotationWithQueued(rot, [], DAY), rot);
  const ticked = { ...rot, options: { dinner: [{ ...rot.options.dinner[0], eaten: true }, rot.options.dinner[1]] } };
  assert.equal(rotationWithQueued(ticked, [tick('q1', LASAGNA)], DAY), ticked, 'already ticked: nothing to draw');
});
