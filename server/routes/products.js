// /api/products and a recipe's line products (1 Nov 2026; mockup 109,
// approved. 8 Dec 2026: a product belongs to an INGREDIENT, in every recipe
// and version, unless a meal has its own). His products, read from a label,
// found by search or typed; code recomputes the recipes from their lines and
// every change lands as ONE receipt with Undo (lib/products.js).
import { Router } from 'express';
import path from 'node:path';
import os from 'node:os';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import {
  listProducts, matchProducts, searchProducts, setIngredientProduct,
  holdLabelPhoto, renameHeldPhoto, productPhotoFile, applyElsewhere, repairVersions, readLinks,
  cleanCells, sheetState, keepOrSaveProduct, countLines,
} from '../lib/products.js';

const IMAGE_DATA_URL = /^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/;

function fail(res, e) {
  const status = ['product', 'recipe', 'unresolved'].includes(e.code) ? 400 : e.laneOff ? 400 : 500;
  res.status(status).json({ error: e.message, code: e.code || null });
}

// the work that carries his usual product to his other recipes, by job id
const jobs = new Map();
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// WHAT MOVED THIS RECIPE (mockup 141 frame 5): the newest choice of his, in
// the last three days and not undone, that moved this recipe's own numbers,
// while the recipe still says what that choice made it. The page shows what
// each number was and one Undo for the whole choice.
const MOVED_DAYS = 3;
export async function movedBy(recipe, state, { now = Date.now(), list = null } = {}) {
  const { listRecords } = await import('../lib/inboxStore.js');
  const records = list || await listRecords();
  for (const r of records) {
    if (r.kind !== 'recipe-products' || r.status !== 'filed') continue;
    if (now - Date.parse(r.createdAt || 0) > MOVED_DAYS * 86400000) break;
    const edit = (r.undoData?.edits || []).find((e) => e.id === recipe.id && !e.altId);
    if (!edit?.was || !edit?.now) continue;
    const same = recipe.macros && ['p', 'c', 'f', 'kcal'].every((k) => Number(recipe.macros[k]) === Number(edit.now[k]));
    if (!same) return null;
    const key = r.undoData?.key || r.decision?.payload?.key || null;
    const ing = key ? state?.ingredients?.[key] || null : null;
    return { recordId: r.id, at: r.createdAt, was: edit.was, now: edit.now, key, uses: ing?.uses ?? null, own: ing?.own ?? 0, cooked: ing?.cooked ?? 0 };
  }
  return null;
}

export function productsRouter(vaultPath) {
  const router = Router();

  // his products; with ?for=<a line>, the ones that fit it first
  router.get('/products', async (req, res) => {
    try {
      const all = await listProducts();
      const line = String(req.query.for || '');
      res.json({ products: all, matches: line ? matchProducts(all, line) : [] });
    } catch (e) { fail(res, e); }
  });

  router.get('/products/search', async (req, res) => {
    try { res.json({ results: await searchProducts(req.query.q) }); } catch (e) { fail(res, e); }
  });

  // a product he gave; `labelJob` keeps the label photo it was read from and
  // `cells` where its numbers sat. `replaces`: the product he photographed
  // again (mockup 135 frame 5) or corrected. The same numbers keep that
  // product, so every recipe pointing at it keeps pointing at it and gains
  // the photo; different numbers are a new product (`same: false`), which
  // the sheet then uses, so the recipes move by code with a receipt.
  // `photoFrom`: a corrected copy keeps the original's photo.
  router.post('/products', async (req, res) => {
    try {
      const body = { ...(req.body || {}) };
      // what one weighs is read off the label with the rest; the read is kept
      // here, so an app that does not send it on loses nothing
      if (body.labelJob && body.servingItems == null) {
        const { getFoodScanJob } = await import('../lib/scanFood.js');
        const r = getFoodScanJob(String(body.labelJob))?.result;
        if (r?.servingItems && (body.servingGrams == null || Number(body.servingGrams) === r.servingGrams)) Object.assign(body, { servingGrams: r.servingGrams, servingItems: r.servingItems, servingUnit: r.servingUnit });
      }
      res.json(await keepOrSaveProduct(body));
    } catch (e) { fail(res, e); }
  });

  // the label photo a product was read from
  router.get('/products/:id/photo', async (req, res) => {
    try {
      const file = await productPhotoFile(String(req.params.id));
      if (!file) return res.status(404).json({ error: 'no photo kept for that product' });
      res.set('Cache-Control', 'private, max-age=86400');
      res.sendFile(file);
    } catch (e) { fail(res, e); }
  });

  // a label photo: the model reads the per-100 g column, polled like any
  // scan; the photo is kept aside first (the scan deletes its own folder)
  router.post('/products/label', async (req, res) => {
    try {
      const m = String(req.body?.image || '').match(IMAGE_DATA_URL);
      if (!m) return res.status(400).json({ error: 'a label photo is needed' });
      const workDir = path.join(os.tmpdir(), 'nova-label', randomUUID().slice(0, 8));
      await mkdir(workDir, { recursive: true });
      const img = path.join(workDir, `label.${m[1]}`);
      await writeFile(img, Buffer.from(m[2], 'base64'));
      const hold = randomUUID().slice(0, 12);
      await holdLabelPhoto(hold, img).catch(() => null);
      const { startFoodScan } = await import('../lib/scanFood.js');
      const jobId = startFoodScan('label-per100', [img], workDir, '');
      await renameHeldPhoto(hold, jobId).catch(() => null);
      res.json({ jobId });
    } catch (e) { fail(res, e); }
  });

  router.get('/products/label/:jobId', async (req, res) => {
    const { getFoodScanJob } = await import('../lib/scanFood.js');
    const job = getFoodScanJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    const r = job.result;
    res.json({ status: job.status, error: job.error, result: r ? { name: r.name, per100: r.per100 || null, servingGrams: r.servingGrams ?? null, servingItems: r.servingItems ?? null, servingUnit: r.servingUnit ?? null, cells: cleanCells(r.cells), confidence: r.confidence, question: r.question } : null });
  });

  // which lines of a recipe and its versions carry his product, and how
  router.get('/recipes/:id/products', async (req, res) => {
    try {
      const { loadRecipeData } = await import('../lib/recipes.js');
      const { recipes } = await loadRecipeData(vaultPath);
      const recipe = recipes.find((r) => r.id === req.params.id);
      if (!recipe) return res.status(404).json({ error: 'recipe not found' });
      const state = await sheetState(recipe, recipes);
      res.json({ ...state, moved: await movedBy(recipe, state) });
    } catch (e) { fail(res, e); }
  });

  // what each line of the editor counts (mockup 141): his labels where he
  // has one, Nova's estimates for the rest, and the sums. Writes nothing but
  // the breakdown cache; the four boxes are filled on the phone, Save is his.
  router.post('/recipes/:id/count', async (req, res) => {
    try {
      const ingredients = Array.isArray(req.body?.ingredients) ? req.body.ingredients : [];
      res.json(await countLines(vaultPath, { recipeId: req.params.id, ingredients, servings: req.body?.servings ?? null }));
    } catch (e) { fail(res, e); }
  });

  // his product for one ingredient: scope 'all' (his usual, every recipe:
  // the default, his 8 Dec ask), 'meal' (this meal only) or 'usual' (this
  // meal back to his usual one). This recipe is written now; his other
  // recipes follow in the background and join the SAME receipt, so one Undo
  // takes back everything the choice moved.
  router.post('/recipes/:id/products', async (req, res) => {
    try {
      const scope = ['all', 'meal', 'usual'].includes(req.body?.scope) ? req.body.scope : 'all';
      const out = await setIngredientProduct(vaultPath, { recipeId: req.params.id, line: String(req.body?.line || ''), productId: req.body?.productId || null, scope });
      const products = await listProducts();
      const name = products.find((p) => p.id === req.body?.productId)?.name || null;
      const { createRecord, updateRecord, getRecord } = await import('../lib/inboxStore.js');
      const was = out.was ? ` Was ${out.was.p} g protein, ${out.was.kcal} kcal.` : '';
      const moved = out.versions.filter((v) => v.status === 'move' && v.altId).length;
      const where = scope === 'all' ? `in every recipe with ${out.key}` : scope === 'meal' ? 'in this meal only' : 'back to your usual one in this meal';
      const record = await createRecord({
        id: randomUUID().slice(0, 8), kind: 'recipe-products', source: 'capture', mode: 'auto', status: 'filed',
        text: `${name ? `${name}, ` : ''}${where}: ${req.params.id}`, createdAt: new Date().toISOString(), filedAt: new Date().toISOString(), auto: true,
        destination: out.macros ? `Recipe macros: ${out.macros.p} g protein, ${out.macros.kcal} kcal per serving${moved ? `, and ${plural(moved, 'version')}` : ''}` : 'Its macros are not set yet: they count this when you fill them in',
        decision: { route: 'recipe-products', confidence: 'high', title: 'Recalculated from your products', reason: `${out.linked} of ${out.total} lines from your products.${was}`, payload: { recipeId: req.params.id, key: out.key, scope, macros: out.macros, was: out.was, versions: out.versions } },
        undoData: out.undo,
      });
      let jobId = null;
      if (out.others.length) {
        jobId = randomUUID().slice(0, 8);
        const job = { id: jobId, status: 'running', stage: `Carrying it to ${plural(out.others.length, 'other recipe')}`, total: out.others.length, result: null, error: null };
        jobs.set(jobId, job);
        const wanted = (await readLinks())[out.key]?.productId || null;
        applyElsewhere(vaultPath, {
          keys: [out.key], recipeIds: out.others,
          // an Undo meanwhile, or another choice for this ingredient, stops it
          stillWanted: async () => (await getRecord(record.id))?.status === 'filed' && ((await readLinks())[out.key]?.productId || null) === wanted,
          onStage: (s) => { job.stage = s; },
        }).then(async (r) => {
          job.result = { updated: r.updated.map(({ id, name: n, label, was: w, now }) => ({ id, name: n, label, was: w, now })), skipped: r.skipped, stopped: !!r.stopped };
          job.status = 'ready';
          if (r.updated.length) {
            const cur = await getRecord(record.id);
            await updateRecord(record.id, {
              undoData: { ...cur.undoData, edits: [...(cur.undoData?.edits || []), ...r.undo], counted: { ...(r.counted || {}), ...(cur.undoData?.counted || {}) } },
              destination: `${cur.destination}; and ${plural(new Set(r.updated.map((u) => u.id)).size, 'other recipe')}`,
              decision: { ...cur.decision, payload: { ...cur.decision.payload, elsewhere: job.result } },
            });
          }
        }).catch((e) => { job.status = 'error'; job.error = e.message; });
      }
      res.json({ ...out, recordId: record.id, jobId });
    } catch (e) { fail(res, e); }
  });

  // the background part of a choice: where it reached, and where it did not
  router.get('/products/apply/:jobId', (req, res) => {
    const job = jobs.get(String(req.params.jobId));
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json(job);
  });

  // his usual products carried to every recipe that does not count them yet
  // (8 Dec: the labels he had already given reached one recipe each). Safe to
  // run again: a recipe already counting them does not move.
  router.post('/products/apply-all', async (req, res) => {
    try {
      const links = await readLinks();
      const keys = Object.keys(links);
      if (!keys.length) return res.json({ updated: [], skipped: [] });
      const jobId = randomUUID().slice(0, 8);
      const job = { id: jobId, status: 'running', stage: 'Finding the recipes with your products', result: null, error: null };
      jobs.set(jobId, job);
      applyElsewhere(vaultPath, { keys, onStage: (st) => { job.stage = st; } }).then(async (r) => {
        job.result = { updated: r.updated.map(({ id, name, label, was, now }) => ({ id, name, label, was, now })), skipped: r.skipped };
        if (r.updated.length) {
          const { createRecord } = await import('../lib/inboxStore.js');
          const names = [...new Set(r.updated.map((u) => u.name))];
          const record = await createRecord({
            id: randomUUID().slice(0, 8), kind: 'recipe-products', source: 'capture', mode: 'auto', status: 'filed',
            text: `Your products carried to ${plural(names.length, 'recipe')}: ${names.join(', ')}`, createdAt: new Date().toISOString(), filedAt: new Date().toISOString(), auto: true,
            destination: `${plural(names.length, 'recipe')} now count your products for ${keys.join(', ')}`,
            decision: { route: 'recipe-products', confidence: 'high', title: 'Your products, in every recipe', reason: r.updated.map((u) => `${u.name}${u.label ? ` (${u.label})` : ''}: ${u.was?.kcal} to ${u.now?.kcal} kcal, ${u.was?.p} to ${u.now?.p} g protein`).join('; '), payload: job.result },
            undoData: { route: 'recipe-products', v: 2, key: null, links: null, overrides: {}, counted: r.counted || {}, edits: r.undo },
          });
          job.result.recordId = record.id;
        }
        job.status = 'ready';
      }).catch((e) => { job.status = 'error'; job.error = e.message; });
      res.json({ jobId });
    } catch (e) { fail(res, e); }
  });

  // the versions the old calibration got wrong, worked out again (run once,
  // 8 Dec); ?dry=1 says what would change and writes nothing
  router.post('/products/repair-versions', async (req, res) => {
    try {
      const dry = String(req.query.dry || '') === '1';
      const r = await repairVersions(vaultPath, { write: !dry });
      if (dry || !r.edits.length) return res.json({ dry, edits: r.edits, skipped: r.skipped });
      const { createRecord } = await import('../lib/inboxStore.js');
      const record = await createRecord({
        id: randomUUID().slice(0, 8), kind: 'recipe-products', source: 'capture', mode: 'auto', status: 'filed',
        text: `Versions recalculated from their lines: ${[...new Set(r.edits.map((e) => e.name))].join(', ')}`, createdAt: new Date().toISOString(), filedAt: new Date().toISOString(), auto: true,
        destination: `${plural(r.edits.length, 'version')} recalculated from their own lines`,
        decision: { route: 'recipe-products', confidence: 'high', title: 'Versions recalculated from their lines', reason: r.edits.map((e) => `${e.name} (${e.label}): ${e.was?.kcal} to ${e.now?.kcal} kcal, ${e.was?.p} to ${e.now?.p} g protein`).join('; '), payload: { edits: r.edits, skipped: r.skipped } },
        undoData: { route: 'recipe-products', v: 2, key: null, links: null, overrides: {}, edits: r.undo },
      });
      res.json({ dry, edits: r.edits, skipped: r.skipped, recordId: record.id });
    } catch (e) { fail(res, e); }
  });

  return router;
}
