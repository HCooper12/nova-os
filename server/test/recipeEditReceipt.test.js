// A RECIPE EDIT LEAVES A RECEIPT, WITH UNDO (mockup 143 frame 10). Every
// edit of a meal's lines, method or macros is filed on the Inbox rails with
// the recipe's section as it was, and Undo puts the file back byte for byte.
// Temp data dir and vault BEFORE any lib import: his real vault is never touched.
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-rcpt-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-rcpt-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { RECIPE_FILE } from './fixtures.js';

const { recipesRouter } = await import('../routes/recipes.js');
const { undoRecord } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');
const { loadRecipes } = await import('../lib/recipes.js');

const FILE = path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md');
await mkdir(path.dirname(FILE), { recursive: true });

test.after(async () => {
  await rm(vault, { recursive: true, force: true });
  await rm(dataDir, { recursive: true, force: true });
});

function startServer() {
  return new Promise((resolve) => {
    const app = express();
    app.use(express.json());
    app.use('/api', recipesRouter(vault));
    const srv = app.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}/api` }));
  });
}
const post = (base, p, body) => fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));

test('an edit is filed on the Inbox and its undo restores the file byte for byte', async (t) => {
  await writeFile(FILE, RECIPE_FILE);
  const { srv, base } = await startServer();
  t.after(() => srv.close());
  const r = await post(base, '/recipes/chicken-burrito-bowl/edit', {
    ingredients: ['600g chicken breast', '450g basmati rice', '— Salsa —', '2 tomatoes'],
    method: ['Cook the rice.', 'Grill the chicken.', 'Plate up.'],
    macros: { p: 50, c: 60, f: 20, kcal: 640 },
  });
  assert.equal(r.status, 200);
  assert.ok(r.body.receipt?.recordId, 'the route hands back the receipt id');
  assert.ok(r.body.receipt.before.ingredients.includes('300g basmati rice'), 'and the lines as they were');
  assert.deepEqual(r.body.receipt.before.macros, { p: 42, c: 55, f: 18, kcal: 560 });
  const changed = await readFile(FILE, 'utf8');
  assert.notEqual(changed, RECIPE_FILE);

  const rec = await getRecord(r.body.receipt.recordId);
  assert.equal(rec.kind, 'recipe-edit');
  assert.equal(rec.status, 'filed');
  assert.equal(rec.undoData.route, 'recipe-edit');

  const undone = await undoRecord(vault, rec.id);
  assert.equal(undone.status, 'undone');
  assert.equal(await readFile(FILE, 'utf8'), RECIPE_FILE, 'identity: the file after Undo is the file before the edit');
});

test('a Recount joins the receipt, and one Undo takes back both changes', async (t) => {
  await writeFile(FILE, RECIPE_FILE);
  const { srv, base } = await startServer();
  t.after(() => srv.close());
  const a = await post(base, '/recipes/chicken-burrito-bowl/edit', { ingredients: ['600g chicken breast', '450g basmati rice', '— Salsa —', '2 tomatoes'] });
  assert.match(a.body.warning, /macros did not/);
  const b = await post(base, '/recipes/chicken-burrito-bowl/edit', { macros: { p: 42, c: 60, f: 18, kcal: 590 }, receipt: a.body.receipt.recordId });
  assert.equal(b.body.receipt.recordId, a.body.receipt.recordId, 'the second change is on the same receipt');
  assert.equal((await getRecord(a.body.receipt.recordId)).changes, 2);
  assert.equal((await loadRecipes(vault)).find((x) => x.id === 'chicken-burrito-bowl').macros.kcal, 590);
  await undoRecord(vault, a.body.receipt.recordId);
  assert.equal(await readFile(FILE, 'utf8'), RECIPE_FILE);
});

test('a variant edit undoes to its own before-state and leaves the recipe alone', async (t) => {
  await writeFile(FILE, RECIPE_FILE);
  const { srv, base } = await startServer();
  t.after(() => srv.close());
  const r = await post(base, '/recipes/protein-brownie/edit', { alt: 'choc-orange-brownie', ingredients: ['100g protein powder', '2 eggs', 'orange zest', '1 tsp cocoa'] });
  assert.equal(r.status, 200);
  await undoRecord(vault, r.body.receipt.recordId);
  assert.equal(await readFile(FILE, 'utf8'), RECIPE_FILE);
});

test('an edit that changed since is not overwritten: the three fields go back through the ordinary edit', async (t) => {
  await writeFile(FILE, RECIPE_FILE);
  const { srv, base } = await startServer();
  t.after(() => srv.close());
  const r = await post(base, '/recipes/protein-brownie/edit', { ingredients: ['100g protein powder', '3 eggs'] });
  // a later edit moves the section, as another session or Obsidian could
  await post(base, '/recipes/protein-brownie/edit', { method: ['Mix.', 'Bake.'] });
  const out = await undoRecord(vault, r.body.receipt.recordId);
  assert.match(out.undoSummary, /changed again/);
  const brownie = (await loadRecipes(vault)).find((x) => x.id === 'protein-brownie');
  assert.deepEqual(brownie.ingredients.map((i) => (i.qty ? `${i.qty} ${i.name}` : i.name)), ['100g protein powder', '2 eggs']);
  assert.deepEqual(brownie.method, ['Mix.', 'Bake.'], 'the later method edit is kept');
});

test('a facts-only edit (servings, times) files no receipt', async (t) => {
  await writeFile(FILE, RECIPE_FILE);
  const { srv, base } = await startServer();
  t.after(() => srv.close());
  const r = await post(base, '/recipes/protein-brownie/edit', { servings: 8 });
  assert.equal(r.status, 200);
  assert.equal(r.body.receipt, undefined);
});
