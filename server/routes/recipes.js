import { Router } from 'express';
import { mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { loadRecipeData, addRecipe, addAlternate, promoteAlternate, editRecipe, recipeMetaError, editableFields } from '../lib/recipes.js';
import { loadRotation, setRotationSlot, setSlotConsumed, setSlotVariant, addSlotOption, removeSlotOption, setSlotFocus, setOptionEaten, addCustomSlot, removeCustomSlot, renameCustomSlot } from '../lib/rotation.js';
import { getPortions, setPortions, adjustPortions, clearPortions } from '../lib/portions.js';
import { recordTodaySnapshot, recordDaySnapshot } from '../lib/nutritionSnapshot.js';
import { setRotationEntry, resolveLogDate } from '../lib/foodLog.js';
// a write the Mac could not do (iCloud refused the vault read) is 503, never
// "bad input": the phone keeps it and sends it again (his ticks, 10 Dec)
import { writeStatus } from '../lib/requestErrors.js';
import { setRotationEatenOn } from '../lib/rotationRetro.js';
import { startScan, getScanJob, keepScanAsDraft } from '../lib/scanRecipe.js';
import { startTweak, getTweakJob } from '../lib/tweakRecipe.js';
import { savePhoto, photoInfo, listPhotoRecipeIds, listPhotoVersions } from '../lib/recipePhotos.js';
import { startDescribe, getDescribeJob, HINT_KINDS } from '../lib/recipeDescribe.js';
import { loadRecent } from '../lib/recipeRecent.js';
import { startLabelMacros, getLabelMacrosJob } from '../lib/labelMacros.js';

const VALID_CATEGORIES = ['CORE DAILY MEALS', 'ROTATION / SWAP MEALS', 'TREATS'];
const IMAGE_DATA_URL = /^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/;

function validateRecipeInput(body) {
  if (!body || typeof body.name !== 'string' || !body.name.trim()) return 'name is required';
  if (!VALID_CATEGORIES.includes(body.category)) return 'category must be one of ' + VALID_CATEGORIES.join(', ');
  const m = body.macros;
  if (!m || [m.p, m.c, m.f, m.kcal].some((n) => typeof n !== 'number' || Number.isNaN(n) || n < 0)) {
    return 'macros.p/c/f/kcal must be non-negative numbers';
  }
  if (!Array.isArray(body.ingredients) || !body.ingredients.length) return 'at least one ingredient is required';
  if (!Array.isArray(body.method) || !body.method.length) return 'at least one method step is required';
  return null;
}

// An alternate needs a label, macros and ingredients. It does NOT need its own
// method: a tweak that only swaps ingredients ("drop the hash brown, add egg
// whites") is cooked exactly like the original, and the model returns no steps
// for it. Requiring them made a perfectly good tweak unsaveable — the route
// inherits the parent recipe's method instead.
function validateAlternateInput(body) {
  if (!body || typeof body.label !== 'string' || !body.label.trim()) return 'label is required';
  const m = body.macros;
  if (!m || [m.p, m.c, m.f, m.kcal].some((n) => typeof n !== 'number' || Number.isNaN(n) || n < 0)) {
    return 'macros.p/c/f/kcal must be non-negative numbers';
  }
  if (!Array.isArray(body.ingredients) || !body.ingredients.length) return 'at least one ingredient is required';
  return null;
}

// The recipe page's facts (servings, prep/cook minutes, the reel it came
// from): all optional. Only the keys actually sent are passed on, so an edit
// that says nothing about servings never touches the Serves line, and an
// explicit null removes the line.
const META_FIELDS = ['servings', 'prepMin', 'cookMin', 'source'];
function metaFrom(body) {
  const out = {};
  for (const k of META_FIELDS) if (body && body[k] !== undefined) out[k] = body[k];
  return out;
}

export function recipesRouter(vaultPath) {
  const router = Router();

  router.get('/recipes', async (req, res, next) => {
    try {
      const data = await loadRecipeData(vaultPath);
      const [photoIds, versions] = await Promise.all([listPhotoRecipeIds(vaultPath), listPhotoVersions(vaultPath).catch(() => new Map())]);
      // photoV: the phone keeps each photo and fetches only a changed one
      res.json({ ...data, recipes: data.recipes.map((r) => ({ ...r, hasPhoto: photoIds.has(r.id), ...(versions.has(r.id) ? { photoV: versions.get(r.id) } : {}) })) });
    } catch (err) {
      if (err.code === 'ENOENT') return res.json({ recipes: [], profile: null });
      next(err);
    }
  });

  router.post('/recipes', async (req, res, next) => {
    try {
      const error = validateRecipeInput(req.body) || recipeMetaError(metaFrom(req.body));
      if (error) return res.status(400).json({ error });
      const recipe = await addRecipe(vaultPath, {
        ...metaFrom(req.body),
        name: req.body.name.trim(),
        category: req.body.category,
        makes: req.body.makes ? String(req.body.makes).trim() : null,
        macros: {
          p: req.body.macros.p,
          c: req.body.macros.c,
          f: req.body.macros.f,
          kcal: req.body.macros.kcal,
        },
        ingredients: req.body.ingredients.map((s) => String(s).trim()).filter(Boolean),
        method: req.body.method.map((s) => String(s).trim()).filter(Boolean),
      });
      res.json({ recipe });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Promote a scanned/logged food straight into the recipe bank. Macros are
  // required, but ingredients/method are optional — a snack has neither — so it
  // lands as a macro-only recipe the user can flesh out later. This is what lets
  // "save to recipe bank" work without re-entering anything.
  router.post('/recipes/quick', async (req, res) => {
    try {
      const b = req.body || {};
      if (typeof b.name !== 'string' || !b.name.trim()) return res.status(400).json({ error: 'name is required' });
      if (!VALID_CATEGORIES.includes(b.category)) return res.status(400).json({ error: 'category must be one of ' + VALID_CATEGORIES.join(', ') });
      const m = b.macros;
      if (!m || [m.p, m.c, m.f, m.kcal].some((n) => typeof n !== 'number' || Number.isNaN(n) || n < 0)) {
        return res.status(400).json({ error: 'macros.p/c/f/kcal must be non-negative numbers' });
      }
      const metaError = recipeMetaError(metaFrom(b));
      if (metaError) return res.status(400).json({ error: metaError });
      const recipe = await addRecipe(vaultPath, {
        ...metaFrom(b),
        name: b.name.trim(),
        category: b.category,
        makes: b.makes ? String(b.makes).trim() : null,
        macros: { p: m.p, c: m.c, f: m.f, kcal: m.kcal },
        ingredients: Array.isArray(b.ingredients) ? b.ingredients.map((s) => String(s).trim()).filter(Boolean) : [],
        method: Array.isArray(b.method) ? b.method.map((s) => String(s).trim()).filter(Boolean) : [],
        description: b.description ? String(b.description).trim() : null,
      });
      res.json({ recipe });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Macros from the nutrition labels, for the recipe editor: one photo per
  // ingredient + the grams the recipe uses + how many servings it makes.
  // The model reads each per-100g column; labelMacros.js does the sums; the
  // result only FILLS the four macro fields — he reviews and saves.
  router.post('/recipes/label-macros', async (req, res, next) => {
    try {
      const { labels, servings } = req.body || {};
      if (!Array.isArray(labels) || !labels.length) return res.status(400).json({ error: 'at least one label photo is required' });
      if (labels.length > 12) return res.status(400).json({ error: 'up to 12 labels at a time' });
      const prepared = [];
      for (let i = 0; i < labels.length; i++) {
        const m = String(labels[i]?.image || '').match(IMAGE_DATA_URL);
        if (!m) return res.status(400).json({ error: `label ${i + 1} is not a supported image data URL` });
        const [, ext, b64] = m;
        const workDir = path.join(os.tmpdir(), 'nova-label-scan', randomUUID().slice(0, 8));
        await mkdir(workDir, { recursive: true });
        const imagePath = path.join(workDir, `label.${ext}`);
        await writeFile(imagePath, Buffer.from(b64, 'base64'));
        prepared.push({ imagePath, workDir, grams: labels[i].grams, name: String(labels[i].name || `label ${i + 1}`).slice(0, 80) });
      }
      res.json({ jobId: startLabelMacros(prepared, servings) });
    } catch (err) {
      // the photos and grams are still on his screen; say so plainly
      if (err.laneOff) return res.status(400).json({ error: `${err.message} Your label photos and grams are still on this screen.` });
      if (/needs the grams|servings|label/.test(err.message)) return res.status(writeStatus(err)).json({ error: err.message });
      next(err);
    }
  });

  router.get('/recipes/label-macros/:jobId', (req, res) => {
    const job = getLabelMacrosJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, result: job.result, error: job.error });
  });
  // Recent: recipes by the day they were added + reels that did not land
  router.get('/recipes/recent', async (req, res, next) => {
    try {
      const days = Math.min(365, Math.max(1, Math.round(Number(req.query.days)) || 30));
      res.json(await loadRecent(vaultPath, { days }));
    } catch (err) { next(err); }
  });

  // A recipe from one sentence and up to 8 photos (lib/recipeDescribe.js).
  // The body limit is the app-wide 40mb: 8 photos at ~1600px JPEG fit.
  router.post('/recipes/describe', async (req, res, next) => {
    let workDir = null;
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 2000) : '';
      const images = Array.isArray(req.body?.images) ? req.body.images : [];
      if (images.length > 8) return res.status(400).json({ error: 'up to 8 photos at a time' });
      if (!text && !images.length) return res.status(400).json({ error: 'write what is in it or add a photo' });
      const rawHints = Array.isArray(req.body?.hints) ? req.body.hints : [];
      if (rawHints.length > images.length) return res.status(400).json({ error: 'hints cannot outnumber the photos' });
      const hints = images.map((_, i) => (HINT_KINDS.includes(rawHints[i]) ? rawHints[i] : null));
      const parsed = [];
      for (let i = 0; i < images.length; i++) {
        const m = String(images[i]).match(IMAGE_DATA_URL);
        if (!m) return res.status(400).json({ error: `photo ${i + 1} is not a supported image data URL` });
        parsed.push(m);
      }
      const imagePaths = [];
      if (parsed.length) {
        workDir = path.join(os.tmpdir(), 'nova-describe', randomUUID().slice(0, 8));
        await mkdir(workDir, { recursive: true });
        for (const [i, [, ext, b64]] of parsed.entries()) {
          const imgPath = path.join(workDir, `photo-${i + 1}.${ext}`);
          await writeFile(imgPath, Buffer.from(b64, 'base64'));
          imagePaths.push(imgPath);
        }
      }
      let jobId;
      try {
        jobId = startDescribe({ text, imagePaths, hints, workDir });
      } catch (e) {
        if (workDir) rm(workDir, { recursive: true, force: true }).catch(() => {});
        if (e.laneOff) return res.status(400).json({ error: `${e.message} What you wrote and your photos are still on this screen.` });
        throw e;
      }
      res.json({ jobId });
    } catch (err) {
      if (workDir) rm(workDir, { recursive: true, force: true }).catch(() => {});
      next(err);
    }
  });

  router.get('/recipes/describe/:jobId', (req, res) => {
    const job = getDescribeJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, stage: job.stage, result: job.result, error: job.error });
  });

  router.post('/recipes/scan', async (req, res, next) => {
    try {
      const images = req.body?.images;
      if (!Array.isArray(images) || !images.length) return res.status(400).json({ error: 'at least one image is required' });
      if (images.length > 4) return res.status(400).json({ error: 'up to 4 images per scan' });

      const workDir = path.join(os.tmpdir(), 'nova-scan', randomUUID().slice(0, 8));
      await mkdir(workDir, { recursive: true });
      const imagePaths = [];
      for (let i = 0; i < images.length; i++) {
        const m = String(images[i]).match(IMAGE_DATA_URL);
        if (!m) return res.status(400).json({ error: `image ${i + 1} is not a supported image data URL` });
        const [, ext, b64] = m;
        const imgPath = path.join(workDir, `photo-${i + 1}.${ext}`);
        await writeFile(imgPath, Buffer.from(b64, 'base64'));
        imagePaths.push(imgPath);
      }

      // a read that cannot happen keeps the photos as a draft recipe instead
      // of erroring with nothing kept (scanRecipe.keepScanAsDraft)
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const keep = (reason) => keepScanAsDraft(vaultPath, { imagePaths, name, reason });
      let jobId;
      try {
        jobId = startScan(imagePaths, workDir, { onFail: keep });
      } catch (e) {
        if (!e.laneOff) throw e;
        const kept = await keep(e.message);
        rm(workDir, { recursive: true, force: true }).catch(() => {});
        return res.status(400).json({ error: kept.message, kept: true, recipeId: kept.recipeId, recordId: kept.recordId });
      }
      res.json({ jobId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/recipes/scan/:jobId', (req, res) => {
    const job = getScanJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, result: job.result, error: job.error, kept: job.kept || null });
  });

  router.post('/recipes/:id/tweak', async (req, res, next) => {
    try {
      const request = req.body?.request;
      if (typeof request !== 'string' || !request.trim()) return res.status(400).json({ error: 'request text is required' });
      const { recipes } = await loadRecipeData(vaultPath);
      const recipe = recipes.find((r) => r.id === req.params.id);
      if (!recipe) return res.status(404).json({ error: 'recipe not found' });
      // a tweak reworks the recipe's own numbers — a recipe whose macros are
      // not set yet has none to start from (recipes.js PENDING_MACROS_LINE)
      if (!recipe.macros) {
        return res.status(400).json({ error: 'Add its macros first — a tweak works from the recipe\'s own numbers' });
      }
      // a follow-up refines the version already on screen rather than
      // restarting from the stored recipe
      const prior = req.body?.prior && Array.isArray(req.body.prior.ingredients) ? req.body.prior : null;

      // His ask: a photo of a DIFFERENT ingredient (a substitute's packaging,
      // its nutrition label, the item itself) so Nova reads the real numbers
      // off it rather than guessing — same data-URL-to-tmpfile pattern as
      // /recipes/scan just above.
      const images = req.body?.images;
      let workDir = null;
      const imagePaths = [];
      if (Array.isArray(images) && images.length) {
        if (images.length > 4) return res.status(400).json({ error: 'up to 4 images per tweak' });
        workDir = path.join(os.tmpdir(), 'nova-tweak', randomUUID().slice(0, 8));
        await mkdir(workDir, { recursive: true });
        for (let i = 0; i < images.length; i++) {
          const m = String(images[i]).match(IMAGE_DATA_URL);
          if (!m) return res.status(400).json({ error: `image ${i + 1} is not a supported image data URL` });
          const [, ext, b64] = m;
          const imgPath = path.join(workDir, `photo-${i + 1}.${ext}`);
          await writeFile(imgPath, Buffer.from(b64, 'base64'));
          imagePaths.push(imgPath);
        }
      }

      const jobId = startTweak(recipe, request.trim(), prior, imagePaths, workDir);
      res.json({ jobId });
    } catch (err) {
      next(err);
    }
  });

  router.get('/recipes/tweak/:jobId', (req, res) => {
    const job = getTweakJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, result: job.result, error: job.error });
  });

  router.post('/recipes/:id/alternates', async (req, res, next) => {
    try {
      const error = validateAlternateInput(req.body);
      if (error) return res.status(400).json({ error });
      const { recipes } = await loadRecipeData(vaultPath);
      const recipe = recipes.find((r) => r.id === req.params.id);
      if (!recipe) return res.status(404).json({ error: 'recipe not found' });
      const updated = await addAlternate(vaultPath, recipe.name, {
        label: req.body.label.trim(),
        macros: { p: req.body.macros.p, c: req.body.macros.c, f: req.body.macros.f, kcal: req.body.macros.kcal },
        ingredients: req.body.ingredients.map((s) => String(s).trim()).filter(Boolean),
        // no steps of its own → cook it the way the original is cooked
        method: (Array.isArray(req.body.method) ? req.body.method.map((s) => String(s).trim()).filter(Boolean) : [])
          .length
          ? req.body.method.map((s) => String(s).trim()).filter(Boolean)
          : (recipe.method || []),
      });
      res.json({ recipe: updated });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Edit what's in a meal — his own, one Nova scanned, or a saved tweak.
  // `alt` names a variant; without it the parent recipe is edited.
  router.post('/recipes/:id/edit', async (req, res) => {
    try {
      // snapshot before, so we can tell whether the numbers moved with the food
      const priorAll = (req.body?.ingredients || req.body?.method || req.body?.macros)
        ? (await loadRecipeData(vaultPath)).recipes
        : null;
      const prior = req.body?.ingredients && priorAll ? priorAll.find((r) => r.id === req.params.id) : null;
      const priorSubject = prior && req.body?.alt ? (prior.alternates || []).find((a) => a.id === req.body.alt) : prior;
      const priorIng = priorSubject ? (req.body?.alt ? priorSubject.ingredients : priorSubject.ingredients.map((i) => i.name)) : null;

      const metaError = recipeMetaError(metaFrom(req.body));
      if (metaError) return res.status(400).json({ error: metaError });
      const touchesFood = !!(req.body?.ingredients || req.body?.method || req.body?.macros);
      const capture = touchesFood ? {} : null;
      const beforeFields = touchesFood
        ? (() => { const r = (priorAll || []).find((x) => x.id === req.params.id); return r ? editableFields(r, req.body?.alt || null) : null; })()
        : null;
      const updated = await editRecipe(vaultPath, req.params.id, {
        ingredients: req.body?.ingredients,
        method: req.body?.method,
        macros: req.body?.macros,
        ...metaFrom(req.body),
      }, req.body?.alt || null, capture);

      // EVERY EDIT IS UNDOABLE (mockup 143 frame 10): the write is filed on
      // the Inbox rails with the section as it was, so Undo outlives the
      // receipt's ring. A Recount names the receipt it belongs to and joins
      // it, so one Undo takes back both changes.
      let recordId = null;
      if (capture?.written) {
        const { createRecord, updateRecord, getRecord } = await import('../lib/inboxStore.js');
        const altId = req.body?.alt || null;
        const joined = req.body?.receipt ? await getRecord(String(req.body.receipt)) : null;
        const joinable = joined && joined.kind === 'recipe-edit' && joined.status === 'filed'
          && joined.undoData?.recipeId === req.params.id && (joined.undoData?.altId || null) === altId;
        if (joinable) {
          await updateRecord(joined.id, {
            undoData: {
              ...joined.undoData, afterBlock: capture.afterBlock, afterRow: capture.afterRow,
              touched: [...new Set([...(joined.undoData.touched || []), ...['ingredients', 'method', 'macros'].filter((k) => req.body?.[k])])],
            },
            text: `${joined.text.replace(/ \(\d+ changes\)$/, '')} (${(joined.changes || 1) + 1} changes)`, changes: (joined.changes || 1) + 1,
          });
          recordId = joined.id;
        } else {
          const now = new Date().toISOString();
          const what = [req.body?.ingredients && 'ingredients', req.body?.method && 'method', req.body?.macros && 'macros'].filter(Boolean).join(', ');
          const rec = await createRecord({
            id: randomUUID().slice(0, 8), kind: 'recipe-edit', source: 'capture', mode: 'auto', status: 'filed', auto: true,
            text: `Edited ${capture.name}${altId ? ` (${altId})` : ''}: ${what}`, changes: 1,
            destination: `Recipe bank: ${capture.name}`, createdAt: now, filedAt: now,
            undoData: {
              route: 'recipe-edit', recipeId: req.params.id, altId, name: capture.name,
              beforeBlock: capture.beforeBlock, afterBlock: capture.afterBlock, beforeRow: capture.beforeRow, afterRow: capture.afterRow,
              fields: beforeFields,
              touched: ['ingredients', 'method', 'macros'].filter((k) => req.body?.[k]),
            },
          });
          recordId = rec.id;
        }
      }

      // Macros are never derived from ingredients — they're whatever was typed
      // or estimated. Changing the food while the numbers stand still is an
      // editing trap ("I fixed the recipe" but the macros are the old dish),
      // so say it out loud instead of letting it pass silently.
      const m = req.body?.macros;
      const pm = priorSubject?.macros;
      const ingredientsMoved = priorIng && JSON.stringify(priorIng) !== JSON.stringify(req.body.ingredients.filter((s) => String(s).trim()));
      const macrosStood = !m || (pm && m.p === pm.p && m.c === pm.c && m.f === pm.f && m.kcal === pm.kcal);
      res.json({
        recipe: updated,
        ...(recordId ? { receipt: { recordId, before: beforeFields } } : {}),
        ...(ingredientsMoved && macrosStood ? { warning: 'Ingredients changed but the macros did not — update them if the change affects the numbers.' } : {}),
      });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/recipes/:id/photo', async (req, res, next) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      if (!recipes.some((r) => r.id === req.params.id)) return res.status(404).json({ error: 'recipe not found' });
      await savePhoto(vaultPath, req.params.id, req.body?.image);
      res.json({ ok: true });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.get('/recipes/:id/photo', async (req, res, next) => {
    try {
      const photo = await photoInfo(vaultPath, req.params.id);
      if (!photo) return res.status(404).json({ error: 'no photo for this recipe' });
      // asked for by its version, it can never change: kept for a year. The
      // ETag lets a plain ask be answered 304 with no bytes and no read.
      res.set('ETag', `"${photo.version}"`);
      res.set('Cache-Control', req.query.v === photo.version ? 'private, max-age=31536000, immutable' : 'private, no-cache');
      if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(`"${photo.version}"`)) return res.status(304).end();
      res.set('Content-Type', photo.mime);
      res.send(await readFile(photo.full));
    } catch (err) {
      next(err);
    }
  });

  // Delete a recipe. removeRecipe existed (and was tested) since the
  // beginning but was reachable ONLY through inbox undo — the bank was
  // write-only from the UI. Clears any rotation slot pointing at it first
  // so the day never references a recipe that no longer exists.
  router.delete('/recipes/:id', async (req, res) => {
    try {
      const { removeRecipe } = await import('../lib/recipes.js');
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await loadRotation(vaultPath, recipes);
      for (const [slot, r] of Object.entries(rotation.slots || {})) {
        if (r?.id === req.params.id) await setRotationSlot(vaultPath, recipes, slot, null);
      }
      const result = await removeRecipe(vaultPath, req.params.id);
      if (!result.removed) return res.status(404).json({ error: 'recipe not found' });
      res.json({ removed: true });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.get('/rotation', async (req, res, next) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await loadRotation(vaultPath, recipes);
      res.json(rotation);
    } catch (err) {
      next(err);
    }
  });

  router.post('/rotation', async (req, res, next) => {
    try {
      const { slot, recipeId } = req.body || {};
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await setRotationSlot(vaultPath, recipes, slot, recipeId || null);
      res.json(rotation);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // TODAY's version of a slot — an alternate stands in without touching the
  // stored recipe; altId null returns to the original.
  // "This tweak IS the meal now" — alternate becomes primary, old main is
  // preserved as an alternate named Original (reversible by promoting back).
  router.post('/recipes/:id/promote', async (req, res) => {
    try {
      if (!req.body?.altId) return res.status(400).json({ error: 'altId is required' });
      const recipe = await promoteAlternate(vaultPath, req.params.id, req.body.altId);
      res.json({ recipe });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Renaming a variant changes its slug id, so any today-variant override
  // pointing at the old id migrates here — otherwise the slot would quietly
  // fall back to the main recipe.
  router.post('/recipes/:id/alternates/rename', async (req, res) => {
    try {
      const { altId, label } = req.body || {};
      if (!altId || !label) return res.status(400).json({ error: 'altId and label are required' });
      const { renameAlternate } = await import('../lib/recipes.js');
      const { recipe, newId, oldId } = await renameAlternate(vaultPath, req.params.id, altId, label);
      let rotation = null;
      if (newId !== oldId) {
        const { recipes } = await loadRecipeData(vaultPath);
        const { loadRotation, setSlotVariant } = await import('../lib/rotation.js');
        const current = await loadRotation(vaultPath, recipes);
        const slot = Object.entries(current.slots || {}).find(([, s]) => s && s.id === recipe.id && s.variantId === oldId)?.[0];
        if (slot) rotation = await setSlotVariant(vaultPath, recipes, slot, newId);
      }
      res.json({ recipe, rotation });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Rename the version currently IN USE. Previously only the other variants
  // could be renamed (they own a heading); the active one had no name to
  // edit, so anything he typed was lost the moment he switched away.
  router.post('/recipes/:id/rename-current', async (req, res) => {
    try {
      const { label } = req.body || {};
      if (!label || !String(label).trim()) return res.status(400).json({ error: 'label is required' });
      const { renameCurrentVersion } = await import('../lib/recipes.js');
      const { recipe } = await renameCurrentVersion(vaultPath, req.params.id, String(label).trim());
      res.json({ recipe });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/rotation/variant', async (req, res, next) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await setSlotVariant(vaultPath, recipes, req.body?.slot, req.body?.altId || null, req.body?.recipeId || null);
      res.json(rotation);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/rotation/consume', async (req, res, next) => {
    try {
      const { slot, consumed } = req.body || {};
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await setSlotConsumed(vaultPath, recipes, slot, !!consumed);
      // Write the meal into the food log too — the rotation frontmatter only
      // remembers TODAY, so without this a past day loses its main meals
      // entirely (his report: 54.6g shown against a real 149g).
      const chosen = rotation.slots?.[slot];
      if (chosen) {
        // v2: the entry is keyed by (slot, recipe) — the focused dish here
        await setRotationEntry({
          slot,
          name: chosen.name,
          macros: chosen.macros,
          recipeId: chosen.id,
          consumed: !!consumed,
          batch: chosen.batch || null,
        }).catch(() => {});
      }
      recordTodaySnapshot(vaultPath).catch(() => {});
      res.json(chosen?.batch || !consumed ? await loadRotation(vaultPath, recipes) : rotation);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // ---- rotation v2 (7 Sep 2026): options, focus, per-dish eaten, extra meals ----

  // add or remove a recipe as one of a slot's options
  router.post('/rotation/option', async (req, res) => {
    try {
      const { slot, recipeId, on } = req.body || {};
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = on === false
        ? await removeSlotOption(vaultPath, recipes, slot, recipeId)
        : await addSlotOption(vaultPath, recipes, slot, recipeId);
      res.json(rotation);
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });

  // which option is today's plan for the slot
  router.post('/rotation/focus', async (req, res) => {
    try {
      const { slot, recipeId } = req.body || {};
      const { recipes } = await loadRecipeData(vaultPath);
      res.json(await setSlotFocus(vaultPath, recipes, slot, recipeId));
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });

  // tick ONE option eaten (or not) — several per slot may be ticked; each
  // lands its own food-log entry, and a counted dish loses a portion
  router.post('/rotation/eaten', async (req, res) => {
    try {
      const { slot, recipeId, eaten, date } = req.body || {};
      const { recipes } = await loadRecipeData(vaultPath);
      // A DAY THAT IS NOT TODAY (3 Oct 2026): the tick lands on THAT day's
      // log and leaves today's rotation alone (lib/rotationRetro.js). The
      // reply carries the day as well, so the log he is looking at updates.
      if (date && resolveLogDate(date) !== resolveLogDate()) {
        const out = await setRotationEatenOn({ vaultPath, recipes, slot, recipeId, eaten: !!eaten, date });
        recordDaySnapshot(vaultPath, out.date).catch(() => {});
        return res.json(out);
      }
      const rotation = await setOptionEaten(vaultPath, recipes, slot, recipeId, !!eaten);
      const dish = (rotation.options?.[slot] || []).find((d) => d.id === recipeId);
      if (dish) {
        await setRotationEntry({ slot, name: dish.name, macros: dish.macros, recipeId: dish.id, consumed: !!eaten, batch: dish.batch || null }).catch(() => {});
      }
      recordTodaySnapshot(vaultPath).catch(() => {});
      // a meal from a pot he weighed is out of it once the log holds it, so the
      // count he gets back is read after that write (lib/batchCook.js)
      res.json(dish?.batch || !eaten ? await loadRotation(vaultPath, recipes) : rotation);
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });

  // extra meals beyond breakfast / lunch / dinner / snack / extra
  router.post('/rotation/slot', async (req, res) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      res.json(await addCustomSlot(vaultPath, recipes, req.body?.label));
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });
  router.post('/rotation/slot/:key/rename', async (req, res) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      res.json(await renameCustomSlot(vaultPath, recipes, req.params.key, req.body?.label));
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });
  // the client's fetch helper only posts — same handler on a POST path
  router.post('/rotation/slot/:key/remove', async (req, res) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      res.json(await removeCustomSlot(vaultPath, recipes, req.params.key));
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });
  router.delete('/rotation/slot/:key', async (req, res) => {
    try {
      const { recipes } = await loadRecipeData(vaultPath);
      res.json(await removeCustomSlot(vaultPath, recipes, req.params.key));
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });

  // ---- cooked portions ----
  router.get('/portions', async (req, res) => {
    try { res.json({ counts: await getPortions(vaultPath) }); } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });
  router.post('/portions', async (req, res) => {
    try {
      const { recipeId, count, name, frozen } = req.body || {};
      const out = count == null ? await clearPortions(vaultPath, recipeId) : await setPortions(vaultPath, recipeId, count, { name, frozen: frozen === true });
      const { recipes } = await loadRecipeData(vaultPath);
      res.json({ ...out, rotation: await loadRotation(vaultPath, recipes) });
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });
  router.post('/portions/adjust', async (req, res) => {
    try {
      const { recipeId, delta, name } = req.body || {};
      const out = await adjustPortions(vaultPath, recipeId, delta, { name, why: Number(delta) > 0 ? 'cooked' : 'adjust' });
      const { recipes } = await loadRecipeData(vaultPath);
      res.json({ ...out, rotation: await loadRotation(vaultPath, recipes) });
    } catch (err) { res.status(writeStatus(err)).json({ error: err.message }); }
  });

  return router;
}
