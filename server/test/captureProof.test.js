// PROOF THAT A CAPTURE LANDED (mockup 146, approved 22 Dec 2026).
//
// His words: "visual displays and depictions that prove things are working
// and being done", a recipe link that "goes straight in" with Undo, the same
// pop-up for a recipe as for the wishlist, and "the capability to add the
// meal directly into my rotation if I choose".
//
// Pinned here: a stage ticks only when it really happened (a failed read
// names its cause); a whole recipe read files itself on the approval path
// with auto + undoData, and Undo removes the recipe and its photo; macros
// are never invented; a half read stays a card; the label count is real; the
// rotation tap files on the rails with its own Undo and is refused for a
// recipe with no macros; one push, only for a share, only once; an offline
// replay of the same key is one record; the kept-in-mind counts. The page
// reader and the model are stand-ins (no network, no model); NOVA_DATA_DIR
// and CLAUDE_BIN are set BEFORE import.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const stubDir = mkdtempSync(path.join(tmpdir(), 'nova-proof-stub-'));
const stubBin = path.join(stubDir, 'claude');
writeFileSync(stubBin, '#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ type: "result", is_error: false, result: "{\\"route\\":\\"note\\",\\"confidence\\":\\"low\\",\\"title\\":\\"x\\",\\"reason\\":\\"x\\",\\"payload\\":{}}" }));\n');
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-proof-data-'));
process.env.NOVA_VAULT_GRACE_MS = '0';

const vault = mkdtempSync(path.join(tmpdir(), 'nova-proof-vault-'));
mkdirSync(path.join(vault, 'Wiki', 'Health'), { recursive: true });

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { RECIPE_FILE } from './fixtures.js';

writeFileSync(path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md'), RECIPE_FILE);

const { startRecipeImport } = await import('../lib/recipeFromPage.js');
const { _setImageFetchForTests, recipeConfidence } = await import('../lib/recipeFromVideo.js');
const { getRecord, listRecords } = await import('../lib/inboxStore.js');
const { undoRecord, addCaptureToRotation } = await import('../lib/inbox.js');
const { loadRecipes } = await import('../lib/recipes.js');
const { kindPush, recipeSavedPush, recordPush } = await import('../lib/notifyPolicy.js');
const { inboxRouter, syncWordsNow, syncWordsDone } = await import('../routes/inbox.js');
const { idempotency, _resetForTests } = await import('../lib/idempotency.js');
const { passed, failed, linkHost } = await import('../lib/captureStages.js');
const { keptInMind, keptLine } = await import('../../src/keptInMind.js');
const { railOf, recipeReceipt, slotChoices, islandReceiptDue, captureProof } = await import('../../src/captureReceipt.js');

// a real one-pixel PNG, so the photo is really saved and really removed
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
_setImageFetchForTests(async () => PNG);
test.after(() => _setImageFetchForTests(null));

const PAGE = { uploader: 'recipetineats.com', caption: 'Ingredients and method', thumbnail: 'https://img.example/x.jpg', duration: null, medium: 'page', structured: true };
const pushes = [];
function job(name, recipe, extra = {}) {
  return {
    await: true,
    fetchCaption: async () => ({ ...PAGE, title: name }),
    fetchTranscript: async () => '',
    ask: async () => ({ recipes: [{ name, servings: 2, ingredients: [{ text: '500 g chicken thigh', name: 'chicken thigh', grams: 500 }, { text: '2 tbsp soy sauce', name: 'soy sauce' }], method: ['Slice.', 'Stir fry hot.'], category: 'DESSERT', ...recipe }] }),
    compute: async () => null,
    pickFrame: async () => null,
    labelCoverage: async () => ({ labels: 1, of: 2, names: ['chicken thigh'] }),
    sendPush: async (p) => { pushes.push(p); return { sent: 1 }; },
    ...extra,
  };
}
const photoDir = () => path.join(vault, 'Wiki/Health/Recipe Photos');
const photoFor = (id) => existsSync(photoDir()) && readdirSync(photoDir()).some((f) => f.startsWith(id));

test('a whole recipe read files itself: stages tick in order, auto + undoData, macros never guessed, labels counted', async () => {
  const rec = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-chicken/', '', job('Proof Chicken Bowl'));
  const r = await getRecord(rec.id);
  assert.equal(r.status, 'filed');
  assert.equal(r.host, 'recipetineats.com');
  for (const k of ['mac', 'read', 'saved']) assert.ok(r.stages[k]?.at, `${k} stamped`);
  assert.equal(r.stages.read.ok, true);
  assert.equal(r.stages.saved.ok, true);
  assert.ok(Date.parse(r.stages.mac.at) <= Date.parse(r.stages.read.at) && Date.parse(r.stages.read.at) <= Date.parse(r.stages.saved.at));
  assert.equal(r.receipt.saved, true);
  assert.equal(r.receipt.ingredients, 2);
  assert.equal(r.receipt.macrosSet, false, 'no stated or computed macros: not set');
  assert.deepEqual({ labels: r.receipt.counted.labels, of: r.receipt.counted.of }, { labels: 1, of: 2 });
  const card = await getRecord(r.receipt.cardId);
  assert.equal(card.status, 'filed');
  assert.equal(card.auto, true);
  assert.equal(card.decision.confidence, 'high');
  assert.equal(card.undoData.route, 'recipe');
  const saved = (await loadRecipes(vault)).find((x) => x.name === 'Proof Chicken Bowl');
  assert.ok(saved, 'in his recipes');
  assert.equal(saved.macros, null, 'macros never invented');
  assert.ok(photoFor(saved.id), 'its photo saved');
  // a capture from the box (no share door) never pushes
  assert.equal(pushes.length, 0);
  assert.equal(r.pushedAt, undefined);

  // Undo on the receipt takes the recipe and its photo back out
  await undoRecord(vault, card.id);
  assert.ok(!(await loadRecipes(vault)).some((x) => x.name === 'Proof Chicken Bowl'));
  assert.equal(photoFor(saved.id), false, 'photo removed');
  // and the receipt says so (client view model)
  const after = recipeReceipt(await getRecord(rec.id), { card: await getRecord(card.id) });
  assert.equal(after.say.lead, 'Taken back out.');
});

test('a read with no method stays a card that waits for his yes; nothing saved, no saved stage', async () => {
  const rec = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-haul/', '', job('Proof Haul', { method: [] }));
  const r = await getRecord(rec.id);
  assert.equal(r.stages.read.ok, true);
  assert.equal(r.stages.saved, undefined, 'saved never ticks for what was not saved');
  assert.equal(r.receipt.waiting, true);
  assert.equal(r.receipt.saved, false);
  const card = await getRecord(r.receipt.cardId);
  assert.equal(card.status, 'pending');
  assert.equal(card.decision.confidence, 'low');
  assert.ok(!(await loadRecipes(vault)).some((x) => x.name === 'Proof Haul'));
  assert.equal(railOf(r).nodes.find((n) => n.key === 'saved').state, 'todo');
  assert.equal(recipeConfidence({ name: 'x', ingredients: ['a'], method: [] }), 'low');
  assert.equal(recipeConfidence({ name: 'x', ingredients: ['a'], method: ['b'] }), 'high');
});

test('a failed read names its real cause, keeps the link, and saved never ticks', async () => {
  const rec = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-404/', '', job('x', {}, {
    fetchCaption: async () => { const e = new Error('the page answered 404'); throw e; },
  }));
  const r = await getRecord(rec.id);
  assert.equal(r.status, 'error');
  assert.equal(r.stages.read.ok, false);
  assert.ok(r.stages.read.cause, 'a cause is recorded');
  assert.match(r.stages.read.cause, /404/);
  assert.equal(r.stages.saved, undefined);
  const v = recipeReceipt(r);
  assert.equal(v.rail.failed, 'read');
  assert.equal(v.rail.nodes.find((n) => n.key === 'read').state, 'fail');
  assert.equal(v.rail.nodes.find((n) => n.key === 'mac').state, 'done');
  assert.equal(v.retry, true);
  assert.match(v.say.rest, /404/);
});

test('a share from another app pushes "Recipe saved" exactly once, and only that kind passes as asked-for', async () => {
  pushes.length = 0;
  const rec = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-share/', '', job('Proof Share Bowl', {}, { door: 'share' }));
  const r = await getRecord(rec.id);
  assert.equal(r.door, 'share');
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].kind, 'recipe-saved');
  assert.match(pushes[0].body, /Proof Share Bowl/);
  assert.ok(r.pushedAt, 'remembered as pushed');
  assert.equal(recipeSavedPush(r).push, false, 'never a second time');
  assert.equal(recipeSavedPush({ ...r, pushedAt: undefined }).push, true);
  assert.equal(recipeSavedPush({ ...r, pushedAt: undefined, door: undefined }).push, false, 'the box is not a share');
  assert.equal(kindPush('recipe-saved').push, true);
  // the parent record is filed, so the inbox's own push never fires for it
  assert.equal(recordPush(r).push, false);
  // and the island drops it once
  const card = await getRecord(r.receipt.cardId);
  assert.equal(islandReceiptDue(r, card, new Set()), true);
  assert.equal(islandReceiptDue(r, card, new Set([r.id])), false);
  assert.equal(islandReceiptDue({ ...r, door: undefined }, card, new Set()), false);
});

test('into the rotation: with or without macros, filed on the rails with its own Undo, and never counted as zero', async () => {
  const noMac = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-nomac/', '', job('Proof No Macros'));
  const nm = await addCaptureToRotation(vault, noMac.id, 'lunch');
  const dish = nm.rotation.options.lunch.find((d) => d.name === 'Proof No Macros');
  assert.equal(dish.macros, null);
  assert.equal(dish.macrosPending, true);
  assert.deepEqual(nm.rotation.uncounted, ['Proof No Macros']);
  await undoRecord(vault, nm.record.id);

  const rec = await startRecipeImport(vault, 'https://www.recipetineats.com/proof-rot/', '', job('Proof Rotation Bowl', { statedPerServing: { p: 40, c: 50, f: 10, kcal: 450 } }));
  const r = await getRecord(rec.id);
  assert.equal(r.receipt.macrosSet, true);
  const { record, rotation } = await addCaptureToRotation(vault, rec.id, 'lunch');
  assert.equal(record.status, 'filed');
  assert.equal(record.undoData.route, 'rotation-option');
  assert.ok(rotation.options.lunch.some((d) => d.id === r.receipt.recipeId));
  assert.equal((await getRecord(rec.id)).receipt.rotation.recordId, record.id);
  await assert.rejects(() => addCaptureToRotation(vault, rec.id, 'dinner'), /already in your rotation/);
  // its Undo takes it back out of the slot, and leaves the recipe
  await undoRecord(vault, record.id);
  const { loadRecipeData } = await import('../lib/recipes.js');
  const { loadRotation } = await import('../lib/rotation.js');
  const rot = await loadRotation(vault, (await loadRecipeData(vault)).recipes);
  assert.ok(!(rot.options.lunch || []).some((d) => d.id === r.receipt.recipeId));
  assert.ok((await loadRecipes(vault)).some((x) => x.name === 'Proof Rotation Bowl'));
});

test('an offline capture replayed with the same idempotency key twice is one record', async () => {
  _resetForTests();
  const app = express();
  app.use(express.json());
  app.use('/api', idempotency());
  app.use('/api', inboxRouter(vault));
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  try {
    const send = () => fetch(`http://127.0.0.1:${server.address().port}/api/inbox/capture`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': 'capture-proof-offline-0001' },
      body: JSON.stringify({ text: 'Proof held thought for the phone', mode: 'review-all' }),
    }).then((x) => x.json());
    const a = await send();
    const b = await send();
    assert.equal(a.id, b.id);
    const all = (await listRecords()).filter((x) => x.text === 'Proof held thought for the phone');
    assert.equal(all.length, 1);
    assert.equal(all[0].stages.mac.at.length > 0, true, 'the Mac stage is stamped when the record is made');
  } finally {
    server.close();
  }
});

test('the sync words are the truth at each moment', () => {
  assert.match(syncWordsNow({ kind: 'recipe-video', status: 'classifying' }), /reading the recipe now/);
  assert.equal(syncWordsNow({ kind: null, status: 'classifying' }), null);
  assert.match(syncWordsDone({ status: 'filed', destination: 'Recipe bank' }), /^Saved: Recipe bank/);
  assert.match(syncWordsDone({ status: 'error', stages: { read: failed({}, 'read', new Error('the page answered 404')).stages.read } }), /404/);
});

test('stages are written by code, and a held capture ticks only the phone', () => {
  const s = passed({ stages: { mac: { at: 'a' } } }, 'read', { what: 'x' }).stages;
  assert.equal(s.mac.at, 'a');
  assert.equal(s.read.ok, true);
  assert.equal(linkHost('https://www.instagram.com/reel/abc'), 'Instagram');
  const held = railOf({ queued: true, pendingLocally: true, text: 'https://www.instagram.com/reel/abc' });
  assert.deepEqual(held.nodes.map((n) => n.state), ['done', 'todo', 'todo', 'todo']);
  assert.equal(recipeReceipt({ kind: 'recipe-video', queued: true, pendingLocally: true, text: 'https://x.com/a' }).say.lead, 'Held on this phone.');
  const note = captureProof({ status: 'filed', stages: { mac: { at: 'a' }, saved: { at: 'b', ok: true, destination: 'Notes' } }, text: 'buy milk', destination: 'Notes' });
  assert.deepEqual(note.rail.nodes.map((n) => n.state).slice(0, 2), ['done', 'done']);
});

test('the slot picker: his slots in the server order, the fewest suggested', () => {
  const defs = [{ key: 'preworkout', label: 'P', name: 'Pre-workout', hue: '1,1,1' }, { key: 'breakfast', label: '1', name: 'Meal 1', hue: '2,2,2' }, { key: 'lunch', label: '2', name: 'Meal 2', hue: '3,3,3' }];
  const s = slotChoices({ order: ['breakfast', 'lunch', 'snack1'], labels: { breakfast: 'Meal 1', lunch: 'Meal 2', snack1: 'Snack' }, options: { breakfast: ['a', 'b'], lunch: ['c'], snack1: ['d', 'e', 'f'] } }, defs);
  assert.deepEqual(s.map((x) => x.key), ['breakfast', 'lunch', 'snack1']);
  assert.deepEqual(s.filter((x) => x.suggested).map((x) => x.key), ['lunch']);
});

test('kept in mind: auto Coach learnings and notices of the last seven days, nothing else', () => {
  const now = Date.parse('2026-12-22T10:00:00Z');
  const day = (n) => new Date(now - n * 86400e3).toISOString();
  const recs = [
    { id: 'a', status: 'filed', auto: true, decision: { route: 'coach-learning' }, filedAt: day(1) },
    { id: 'b', status: 'filed', auto: true, decision: { route: 'coach-learning' }, filedAt: day(3) },
    { id: 'c', status: 'filed', kind: 'alert', notice: true, filedAt: day(2) },
    { id: 'd', status: 'filed', auto: true, decision: { route: 'coach-learning' }, filedAt: day(9) },
    { id: 'e', status: 'pending', decision: { route: 'coach-learning' }, createdAt: day(1) },
    { id: 'f', status: 'filed', auto: false, decision: { route: 'coach-learning' }, filedAt: day(1) },
  ];
  const k = keptInMind(recs, now);
  assert.equal(k.learnings, 2);
  assert.equal(k.notices, 1);
  assert.deepEqual([...k.ids].sort(), ['a', 'b', 'c']);
  assert.equal(keptLine(k), '2 Coach notes · 1 notice');
  assert.equal(keptLine({ learnings: 0, notices: 0 }), null);
});

test('a link shared from another app has its receipt under the box for a day, saved or failed', async () => {
  const { sharedReceiptIds } = await import('../../src/vals/quickCapture.js');
  const now = Date.parse('2026-12-22T10:00:00Z');
  const h = (n) => new Date(now - n * 3600e3).toISOString();
  const rec = (id, o) => ({ id, kind: 'recipe-video', door: 'share', status: 'filed', createdAt: h(30), stages: { saved: { ok: true, at: h(1) } }, ...o });
  const items = [
    rec('saved'),
    rec('failed', { status: 'error', stages: { read: { ok: false, at: h(2) } } }),
    rec('older', { stages: { saved: { ok: true, at: h(3) } } }),
    rec('stale', { stages: { saved: { ok: true, at: h(25) } } }),
    rec('typed', { door: undefined }),
    rec('link', { keptAsLink: true }),
  ];
  assert.deepEqual(sharedReceiptIds(items, now), ['saved', 'failed']);
});
