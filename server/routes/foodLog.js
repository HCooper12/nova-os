import { Router } from 'express';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { addEntry, removeEntry, removeEntryOn, getToday, getDay, resolveLogDate } from '../lib/foodLog.js';
import { computeFoodHistory } from '../lib/foodHistory.js';
import { startFoodScan, startFoodDescribe, startFoodRefine, getFoodScanJob } from '../lib/scanFood.js';
import { getPlateWeight, setPlateWeight } from '../lib/plateWeight.js';
import { recordDaySnapshot } from '../lib/nutritionSnapshot.js';
import { lookupBarcode, validateBarcode } from '../lib/barcodeLookup.js';
// a write the Mac could not do (iCloud refused the vault read) is 503, never
// "bad input": the phone keeps it and sends it again (his ticks, 10 Dec)
import { writeStatus } from '../lib/requestErrors.js';

const MAX_SCAN_IMAGES = 5;

const IMAGE_DATA_URL = /^data:image\/(jpeg|jpg|png|webp|gif);base64,(.+)$/;

export function foodLogRouter(vaultPath) {
  const router = Router();

  router.get('/food-log', async (req, res) => {
    try {
      // ?date=YYYY-MM-DD views a past day (retro tracking); default today
      res.json(req.query.date ? await getDay(req.query.date) : await getToday());
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // the week at a glance — calendar-true, all four macros, honest gaps.
  // Reuses the panel builder so the SHOW panel and this view can never drift.
  router.get('/nutrition-week', async (req, res, next) => {
    try {
      const { buildPanel } = await import('../lib/panels.js');
      res.json((await buildPanel(vaultPath, { panel: 'nutrition-week' })).data);
    } catch (err) {
      next(err);
    }
  });

  // the month, scored — protein-floor adherence for the Fuel scorecard
  router.get('/nutrition-month', async (req, res, next) => {
    try {
      const { monthAdherence } = await import('../lib/nutritionLog.js');
      res.json(await monthAdherence());
    } catch (err) {
      next(err);
    }
  });

  router.post('/food-log', async (req, res) => {
    try {
      const { name, macros, source, date, items, words, meal, barcode, fdcId, fibreG, sugarG, sodiumMg } = req.body || {};
      if (typeof name !== 'string' || !name.trim()) return res.status(400).json({ error: 'name is required' });
      if (!macros || [macros.p, macros.c, macros.f, macros.kcal].some((n) => typeof n !== 'number' || Number.isNaN(n) || n < 0)) {
        return res.status(400).json({ error: 'macros.p/c/f/kcal must be non-negative numbers' });
      }
      // items ride through: when a plate is itemised, addEntry sums the lines
      const day = await addEntry({ name: name.trim(), macros, source, date, items, words, meal, barcode, fdcId, fibreG, sugarG, sodiumMg });
      // Snapshot the day that CHANGED, not just today: a retro edit used to
      // be skipped, so the archive (and every weekly/monthly scorecard built
      // on it) stayed permanently wrong for that date.
      recordDaySnapshot(vaultPath, day.date).catch(() => {});
      res.json(day);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // Cross-day history of off-plan foods — aggregated per item so the UI can show
  // what's been eaten that isn't a recipe, and offer a one-tap re-log.
  router.get('/food-log/history', async (req, res, next) => {
    try {
      const days = req.query.days ? Math.min(180, Math.max(1, Number(req.query.days) || 45)) : 45;
      res.json({ items: await computeFoodHistory({ days }) });
    } catch (err) {
      next(err);
    }
  });

  // LOG AGAIN (mockup 110): the raw recent days, each entry lean (no itemised
  // lines), so the phone can fold portions, group a day and search on its own,
  // offline too (src/relogFacts.js does all of it). 90 days by default.
  router.get('/food-log/recent', async (req, res, next) => {
    try {
      const { loadRecentDays } = await import('../lib/foodLog.js');
      const days = req.query.days ? Math.min(180, Math.max(1, Number(req.query.days) || 90)) : 90;
      // slim (mockup 143): only when and how much, for the gap model's rail
      // in every sync; the full lines stay for Log again
      const slim = req.query.slim === '1';
      // and each day's OWN calorie target (src/targetHistory.js, his rule
      // 18 Oct): the rail draws a past day against what it was set against
      let own = null;
      if (slim) {
        try {
          const { loadRecipeData } = await import('../lib/recipes.js');
          const { loadTargetHistory } = await import('../lib/fitnessGoals.js');
          const { targetsOn } = await import('../../src/targetHistory.js');
          const targetKcal = (await loadRecipeData(vaultPath).catch(() => null))?.profile?.targetKcal ?? null;
          const history = await loadTargetHistory(vaultPath).catch(() => []);
          own = (date) => targetsOn(history, date, { kcal: targetKcal }).kcal ?? null;
        } catch { own = null; }
      }
      const out = (await loadRecentDays(days)).map((d) => ({
        date: d.date,
        ...(own ? { targetKcal: own(d.date) } : {}),
        entries: (d.entries || []).filter((e) => e?.name && e.macros).map((e) => (slim
          ? { ...(e.time ? { time: e.time } : {}), macros: { kcal: e.macros.kcal } }
          : {
            id: e.id, name: e.name, ...(e.time ? { time: e.time } : {}), ...(e.source ? { source: e.source } : {}),
            macros: { p: e.macros.p, c: e.macros.c, f: e.macros.f, kcal: e.macros.kcal },
          })),
      }));
      res.json({ days: out });
    } catch (err) {
      next(err);
    }
  });

  // correct an entry in place — any day
  router.patch('/food-log/:id', async (req, res) => {
    try {
      const { editEntryOn } = await import('../lib/foodLog.js');
      const date = resolveLogDate(req.body?.date);
      const day = await editEntryOn(date, req.params.id, { name: req.body?.name, macros: req.body?.macros });
      recordDaySnapshot(vaultPath, date).catch(() => {});
      res.json(day);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // one line off an itemised plate — and its undo
  router.delete('/food-log/:id/item/:itemId', async (req, res) => {
    try {
      const { removeEntryItem } = await import('../lib/foodLog.js');
      res.json(await removeEntryItem(req.query.date, req.params.id, req.params.itemId));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/food-log/:id/item/restore', async (req, res) => {
    try {
      const { restoreEntryItem } = await import('../lib/foodLog.js');
      const b = req.body || {};
      res.json({ day: await restoreEntryItem(b.date, req.params.id, b.item, b.index, b.entry) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // the whole-entry undo: Fuel's × on a meal removes it at once and offers
  // 30 seconds to put it back — same id, same time, same place in the day
  router.post('/food-log/:id/restore', async (req, res) => {
    try {
      const { restoreEntryOn, sanitizeRestoredEntry } = await import('../lib/foodLog.js');
      const b = req.body || {};
      const date = resolveLogDate(b.date);
      const entry = sanitizeRestoredEntry(b.entry, req.params.id);
      const day = await restoreEntryOn(date, entry, Number.isInteger(b.index) ? b.index : -1);
      recordDaySnapshot(vaultPath, date).catch(() => {}); // the archive follows the day back
      res.json(day);
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/food-log/:id', async (req, res) => {
    try {
      if (req.query.date) {
        const date = resolveLogDate(req.query.date);
        await removeEntryOn(date, req.params.id);
        recordDaySnapshot(vaultPath, date).catch(() => {}); // retro deletes count too
        return res.json(await getDay(date));
      }
      const day = await removeEntry(req.params.id);
      recordDaySnapshot(vaultPath, day.date).catch(() => {});
      res.json(day);
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/food-log/scan', async (req, res, next) => {
    try {
      const { mode, images, note } = req.body || {};
      if (!Array.isArray(images) || !images.length) return res.status(400).json({ error: 'at least one image is required' });
      if (images.length > MAX_SCAN_IMAGES) return res.status(400).json({ error: `up to ${MAX_SCAN_IMAGES} images per scan` });

      const workDir = path.join(os.tmpdir(), 'nova-food-scan', randomUUID().slice(0, 8));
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

      const jobId = startFoodScan(mode, imagePaths, workDir, note ? String(note).trim() : '', { vaultPath });
      res.json({ jobId });
    } catch (err) {
      next(err);
    }
  });

  // Describe-it: no photos, just words. Same job map, same poll endpoint, same
  // preview — only the input differs.
  router.post('/food-log/describe', async (req, res) => {
    try {
      res.json({ jobId: startFoodDescribe(req.body?.text, { vaultPath }) });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // correct an estimate in words, any number of times, before it is logged —
  // the plate and his sentence, never the photo again (lib/foodRefine.js)
  router.post('/food-log/refine', (req, res) => {
    try {
      const { name, lines, macros, correction, history } = req.body || {};
      res.json({ jobId: startFoodRefine({ name, lines, macros, correction, history }, { vaultPath }) });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // his empty plate, weighed once (lib/plateWeight.js)
  router.get('/food-log/plate', async (req, res, next) => {
    try { res.json(await getPlateWeight()); } catch (err) { next(err); }
  });
  router.put('/food-log/plate', async (req, res) => {
    try { res.json(await setPlateWeight(req.body?.g ?? null, req.body?.at)); } catch (err) { res.status(400).json({ error: err.message }); }
  });

  router.get('/food-log/scan/:jobId', (req, res) => {
    const job = getFoodScanJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, result: job.result, error: job.error });
  });

  router.get('/food-log/barcode/:code', async (req, res, next) => {
    try {
      const v = validateBarcode(req.params.code);
      if (!v.ok) return res.status(400).json({ error: `That is not a valid barcode: ${v.reason}` });
      const result = await lookupBarcode(v.code);
      if (!result) return res.status(404).json({ error: 'No product found for that barcode' });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
