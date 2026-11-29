// The Added line, the Recent view and the describe assembly (29 Nov 2026).
// Temp dirs before any lib import; nothing real is touched.
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-added-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-added-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';
import { RECIPE_FILE } from './fixtures.js';

const { parseRecipeCollection, addRecipe, editRecipe, editRecipeInRaw, loadRecipes, removeRecipe } = await import('../lib/recipes.js');
const { buildRecent, destinationNames, reasonFor } = await import('../lib/recipeRecent.js');
const { assembleDescribe } = await import('../lib/recipeDescribe.js');
const { localDateISO } = await import('../lib/localDate.js');

const FILE = path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md');
await mkdir(path.dirname(FILE), { recursive: true });
test.after(async () => {
  await rm(vault, { recursive: true, force: true });
  await rm(dataDir, { recursive: true, force: true });
});

/* ------------------------------ Added line ------------------------------ */

test('parse: addedAt is read when present and null when absent', () => {
  const none = parseRecipeCollection(RECIPE_FILE);
  assert.ok(none.length > 0);
  for (const r of none) assert.equal(r.addedAt, null);
  const raw = RECIPE_FILE.replace('## 1. Chicken Burrito Bowl\n', '## 1. Chicken Burrito Bowl\n');
  const withLine = raw.replace(/(## 1\. Chicken Burrito Bowl\n\n\*\*Macros:\*\*[^\n]*\n)/, '$1**Added:** 2026-11-29\n');
  assert.notEqual(withLine, raw, 'fixture had a Macros line to hang the Added line on');
  assert.equal(parseRecipeCollection(withLine)[0].addedAt, '2026-11-29');
});

test('addRecipe stamps his local day; an explicit addedAt wins; edits keep it; a quick recipe does not swallow it', async () => {
  await writeFile(FILE, RECIPE_FILE);
  const a = await addRecipe(vault, { name: 'Stamped Oats', category: 'TREATS', macros: { p: 1, c: 2, f: 3, kcal: 40 }, ingredients: ['oats'], method: ['Stir.'] });
  assert.equal(a.addedAt, localDateISO());
  const b = await addRecipe(vault, { name: 'Dated Oats', category: 'TREATS', macros: null, ingredients: ['oats'], method: ['Stir.'], addedAt: '2026-01-02' });
  assert.equal(b.addedAt, '2026-01-02');
  const q = await addRecipe(vault, { name: 'Quick Snack', category: 'TREATS', macros: { p: 5, c: 5, f: 5, kcal: 85 }, ingredients: [], method: [], description: 'A snack.' });
  assert.equal(q.addedAt, localDateISO());
  assert.equal(q.description, 'A snack.');
  await editRecipe(vault, 'stamped-oats', { macros: { p: 9, c: 9, f: 9, kcal: 153 }, servings: 2, prepMin: 3 });
  const after = (await loadRecipes(vault)).find((r) => r.id === 'stamped-oats');
  assert.equal(after.addedAt, localDateISO());
  assert.equal(after.macros.kcal, 153);
  for (const id of ['stamped-oats', 'dated-oats', 'quick-snack']) await removeRecipe(vault, id);
  assert.equal(await readFile(FILE, 'utf8'), RECIPE_FILE);
});

test('identity round-trip is unchanged on recipes without the line, and with it', () => {
  for (const r of parseRecipeCollection(RECIPE_FILE).filter((x) => x.macros)) {
    assert.equal(editRecipeInRaw(RECIPE_FILE, r.id, { macros: r.macros }), RECIPE_FILE);
  }
  const withLine = RECIPE_FILE.replace(/(## 1\. Chicken Burrito Bowl\n\n\*\*Macros:\*\*[^\n]*\n)/, '$1**Added:** 2026-11-29\n');
  const r = parseRecipeCollection(withLine)[0];
  assert.equal(editRecipeInRaw(withLine, r.id, { macros: r.macros }), withLine);
});

/* -------------------------------- Recent -------------------------------- */

const NOW = Date.parse('2026-11-29T03:00:00Z');
const day = (iso) => localDateISO(new Date(iso));
const video = (o) => ({ kind: 'recipe-video', source: 'capture', mode: 'draft', ...o });
const recipes = [
  { id: 'old-one', name: 'Old One', addedAt: null, source: null },
  { id: 'mine', name: 'Mine', addedAt: '2026-11-27', source: null },
  { id: 'a', name: 'Reel A', addedAt: null, source: { url: 'https://www.instagram.com/reel/aaa/', label: 'Sean Graham' } },
  { id: 'b', name: 'Reel B', addedAt: null, source: null },
  { id: 'c', name: 'Reel C', addedAt: null, source: null },
  { id: 'dup', name: 'Caramello overnight Weet-Bix', addedAt: '2026-10-01', source: null },
  { id: 'scanned', name: 'Scanned', addedAt: null, source: null },
];
const records = [
  video({ id: 'v1', status: 'filed', text: 'Recipe from: https://www.instagram.com/reel/aaa/?x=1', createdAt: '2026-11-20T03:00:00Z', destination: 'Recipe bank — Reel A, Reel B, Reel C' }),
  { id: 'f1', status: 'filed', text: 'Recipe from Sean: Reel A', createdAt: '2026-11-20T03:00:30Z', destination: 'Recipe bank — Reel A · with its photo' },
  video({ id: 'v0', status: 'filed', text: 'Recipe from: https://www.instagram.com/reel/zzz/', createdAt: '2026-08-01T03:00:00Z', destination: 'Recipe bank — Old One (macros not set)' }),
  { id: 's1', kind: 'recipe-scan', status: 'filed', text: 'Recipe photos', createdAt: '2026-11-25T20:30:00Z', destination: 'Recipe bank - Scanned' },
  video({ id: 'x1', status: 'failed', text: 'Recipe from: https://www.instagram.com/reel/dd/?q=1', createdAt: '2026-11-22T10:39:12Z', error: 'Caramello overnight Weet-Bix is already in your collection' }),
  video({ id: 'x2', status: 'failed', text: 'Recipe from: https://www.instagram.com/reel/cal/', createdAt: '2026-11-20T21:59:53Z', error: 'No recipe in that video: The caption gives only the calories (250) and protein (30 g).' }),
  video({ id: 'x3', status: 'error', text: 'Recipe from: https://www.instagram.com/p/kept/', createdAt: '2026-11-13T03:25:40Z', error: 'Exited 1. Nova kept the link and will read the recipe when you retry.' }),
  video({ id: 'x4', status: 'failed', text: 'Recipe from: https://www.instagram.com/reel/fixed/', createdAt: '2026-11-14T03:00:00Z', error: 'ERROR: [Instagram] No video formats found!' }),
  video({ id: 'x5', status: 'filed', text: 'Recipe from: https://www.instagram.com/reel/fixed/?utm=2', createdAt: '2026-11-15T03:00:00Z', destination: 'Recipe bank — Something Else' }),
  video({ id: 'x6', status: 'failed', text: 'Recipe from: https://www.instagram.com/reel/ancient/', createdAt: '2026-06-01T03:00:00Z', error: 'ERROR: [Instagram] No video formats found!' }),
  video({ id: 'x7', status: 'failed', text: 'Recipe from: https://www.instagram.com/reel/dl/', createdAt: '2026-11-21T03:00:00Z', error: 'ERROR: [Instagram] No video formats found!' }),
];

test('destinationNames strips the prefix and both suffixes', () => {
  assert.equal(destinationNames('Recipe bank — A · with its photo'), 'A');
  assert.equal(destinationNames('Recipe bank — A, B, C'), 'A, B, C');
  assert.equal(destinationNames('Recipe bank — X (macros not set)'), 'X');
  assert.equal(destinationNames('Inbox'), '');
});

test('recent: added list, via, dates and the older count', () => {
  const out = buildRecent({ recipes, records, days: 30, now: NOW });
  assert.equal(out.added.length, 5);
  const byId = Object.fromEntries(out.added.map((a) => [a.id, a]));
  assert.equal(byId.mine.addedOn, '2026-11-27');
  assert.deepEqual(byId.mine.via, { kind: 'you', label: null, url: null });
  assert.equal(byId.a.addedOn, day('2026-11-20T03:00:00Z'));
  assert.deepEqual(byId.a.via, { kind: 'reel', label: 'Sean Graham', url: 'https://www.instagram.com/reel/aaa/' });
  assert.equal(byId.b.via.kind, 'reel');
  assert.equal(byId.b.addedOn, day('2026-11-20T03:00:00Z'), 'multi-recipe destination names each');
  assert.equal(byId.scanned.via.kind, 'photos');
  assert.equal(byId.scanned.addedOn, day('2026-11-25T20:30:00Z'), 'UTC 20:30 is already tomorrow in AEST; the local day is used');
  assert.equal(out.added[0].id, 'mine', 'newest first');
  assert.ok(!byId.dup && !byId['old-one'], 'outside the window / out of it');
  assert.equal(out.olderCount, 0, 'every fixture recipe has a date from itself or a record (Old One from a record outside the window)');
});

test('recent: not-added reels, reasons, actions, and what a later success settles', () => {
  const out = buildRecent({ recipes, records, days: 30, now: NOW });
  const by = Object.fromEntries(out.notAdded.map((n) => [n.id, n]));
  assert.deepEqual(by.x1.action, { kind: 'open', recipeId: 'dup' });
  assert.equal(by.x1.reason, 'already in your recipes');
  assert.equal(by.x1.title, 'Caramello overnight Weet-Bix');
  assert.equal(by.x2.reason, 'the video only gave the calories');
  assert.deepEqual(by.x2.action, { kind: 'add', url: 'https://www.instagram.com/reel/cal/' });
  assert.equal(by.x3.reason, "Instagram didn't load the video; Nova kept the link");
  assert.deepEqual(by.x3.action, { kind: 'retry', recordId: 'x3' });
  assert.equal(by.x7.action.kind, 'add');
  assert.ok(!by.x4, 'the same reel filed afterwards settles it');
  assert.ok(!by.x6, 'outside the window');
  assert.equal(out.notAdded[0].id, 'x1', 'newest first');
  assert.deepEqual(out.counts, { added: out.added.length, notAdded: out.notAdded.length, waiting: 1 });
});

test('reasonFor: no recipe in the video', () => {
  assert.equal(reasonFor({ status: 'failed', error: "No recipe in that video: The page only says 'Redirecting...'" }).reason, 'no recipe in that video');
});

/* ------------------------------- Describe ------------------------------- */

const fake = (table) => async (name) => table[name] || null;
const base = (o) => ({ name: 'Brekkie', category: 'CORE DAILY MEALS', servings: 1, method: [], confidence: 'high', question: '', photos: [], ...o });

test('describe: the bacon label is the line, never "pork"', async () => {
  const out = await assembleDescribe(base({
    lines: [{ text: '3 rashers of bacon', food: 'bacon', count: 3, unit: 'rasher', gramsEach: 20, photo: 0, est: { p: 9, c: 0, f: 9, kcal: 120 } }],
    photos: [{ index: 0, kind: 'label', product: 'Bacon rashers', per100: { p: 17, c: 0.5, f: 12, kcal: 180 }, line: 0 }],
  }), { lookupFn: fake({}) });
  const l = out.lines[0];
  assert.equal(l.text, '3 rashers of bacon');
  assert.equal(l.food, 'bacon');
  assert.equal(l.grams, 60);
  assert.deepEqual(l.macros, { p: 10.2, c: 0.3, f: 7.2, kcal: 108 });
  assert.equal(l.source, 'label');
  assert.deepEqual(l.per100, { p: 17, c: 0.5, f: 12, kcal: 180 });
  assert.deepEqual(out.unmatchedLabels, []);
  assert.deepEqual(out.photos, [{ index: 0, kind: 'label', product: 'Bacon rashers', per100: { p: 17, c: 0.5, f: 12, kcal: 180 } }]);
  assert.ok(!JSON.stringify(out).toLowerCase().includes('pork'));
});

test('describe: USDA line, estimate fallback, 2x guard, servings, unmatched label', async () => {
  const out = await assembleDescribe(base({
    servings: 2,
    lines: [
      { text: '2 eggs', food: 'egg', count: 2, unit: 'egg', gramsEach: 50, est: { p: 12, c: 1, f: 10, kcal: 140 } },
      { text: 'sourdough toast', food: 'sourdough', count: 1, unit: 'slice', gramsEach: 40, est: { p: 4, c: 20, f: 1, kcal: 105 } },
      { text: 'mystery sauce', food: 'zzz', count: 1, unit: 'tbsp', gramsEach: 15, est: { p: 0, c: 4, f: 0, kcal: 16 } },
      { text: 'butter', food: 'butter', count: 10, unit: 'g', gramsEach: 0, est: { p: 0, c: 0, f: 8, kcal: 72 } },
    ],
    photos: [{ index: 0, kind: 'label', product: 'Hummus', per100: { p: 7, c: 9, f: 20, kcal: 250 }, line: null }, { index: 1, kind: 'plate', product: null, per100: null, line: null }],
  }), {
    lookupFn: fake({
      egg: { per100g: { p: 12.6, c: 0.7, f: 9.5 }, matched: 'Egg, whole, raw' },
      sourdough: { per100g: { p: 10, c: 50, f: 1 }, matched: 'Bread, sourdough' }, // 40 g = 98 kcal vs est 105: accepted
    }),
  });
  const [egg, bread, sauce, butter] = out.lines;
  assert.equal(egg.source, 'usda');
  assert.equal(egg.grams, 100);
  assert.equal(egg.macros.p, 12.6);
  assert.equal(bread.source, 'usda');
  assert.equal(sauce.source, 'estimate');
  assert.deepEqual(sauce.macros, { p: 0, c: 4, f: 0, kcal: 16 });
  assert.equal(sauce.per100.kcal, Math.round((16 / 15) * 100));
  assert.equal(butter.grams, 10, "unit 'g' means 1 g each");
  assert.equal(out.platePhoto, 1);
  assert.deepEqual(out.unmatchedLabels, [0]);
  const sum = out.lines.reduce((t, x) => t + x.macros.kcal, 0);
  assert.equal(out.total.kcal, sum);
  assert.equal(out.perServing.kcal, Math.round(sum / 2));
});

test('describe: a USDA match more than 2x from the estimate is rejected', async () => {
  const out = await assembleDescribe(base({
    lines: [{ text: 'butter chicken', food: 'butter chicken', count: 1, unit: 'serve', gramsEach: 300, est: { p: 30, c: 10, f: 20, kcal: 400 } }],
  }), { lookupFn: fake({ 'butter chicken': { per100g: { p: 0, c: 0, f: 99 }, matched: 'Ghee' } }) });
  assert.equal(out.lines[0].source, 'estimate');
  assert.match(out.lines[0].sourceDetail, /too far/);
  assert.equal(out.lines[0].macros.kcal, 400);
});

test('describe: no lines is an honest error; progress reports real counts', async () => {
  await assert.rejects(() => assembleDescribe(base({ lines: [] })), /could not find any ingredients/);
  const stages = [];
  await assembleDescribe(base({
    lines: [{ text: 'a', food: 'egg', count: 1, unit: 'egg', gramsEach: 50, est: {} }, { text: 'b', food: 'x', count: 1, unit: 'g', gramsEach: 1, est: {} }],
    photos: [{ index: 0, kind: 'label', per100: null, line: null }],
  }), { lookupFn: fake({}), onProgress: (s) => stages.push(s) });
  assert.equal(stages[0], 'Reading 1 label, looking up 2 foods');
});

test('describe: an amount he did not give is marked as Nova\'s guess', async () => {
  const out = await assembleDescribe(base({
    lines: [
      { text: 'sourdough toast', food: 'sourdough', count: 1, unit: 'slice', gramsEach: 50, guessed: true, est: { p: 5, c: 25, f: 1, kcal: 130 } },
      { text: '2 eggs', food: 'egg', count: 2, unit: 'egg', gramsEach: 50, guessed: false, est: { p: 12, c: 1, f: 10, kcal: 140 } },
      { text: 'butter', food: 'butter', count: 10, unit: 'g', gramsEach: 1, est: { p: 0, c: 0, f: 8, kcal: 72 } },
    ],
  }), { lookupFn: fake({}) });
  assert.deepEqual(out.lines.map((l) => l.guessed), [true, false, false]);
});

test('describe: a labelled line carries its standard figures, so the label can be taken off', async () => {
  const out = await assembleDescribe(base({
    lines: [{ text: '3 rashers of bacon', food: 'bacon', count: 3, unit: 'rasher', gramsEach: 20, photo: 0, est: { p: 9, c: 0, f: 9, kcal: 120 } }],
    photos: [{ index: 0, kind: 'label', product: 'Sample Bacon', per100: { p: 17, c: 0.5, f: 12, kcal: 180 }, line: 0 }],
  }), { lookupFn: fake({ bacon: { per100g: { p: 15, c: 1, f: 14 }, matched: 'Bacon, cooked' } }) });
  const l = out.lines[0];
  assert.equal(l.source, 'label');
  assert.equal(l.fallback.source, 'usda');
  assert.deepEqual(l.fallback.per100, { p: 15, c: 1, f: 14, kcal: 190 });
});
