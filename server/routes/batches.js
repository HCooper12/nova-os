import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { writeStatus } from '../lib/requestErrors.js';
import { listBatches, startBatch, createBatch, editBatch, takeFrom, thawFrom, coverOf, closeBatch, logPortion, extraLine } from '../lib/batchCook.js';
import { recordTodaySnapshot, recordDaySnapshot } from '../lib/nutritionSnapshot.js';

// BATCH COOKING (lib/batchCook.js). Every change to a pot files a receipt with
// its Undo; a portion eaten from one is a food log entry like any other.
export function batchesRouter(vaultPath) {
  const router = Router();
  const fail = (res, err) => res.status(err?.code === 'batch' ? 400 : writeStatus(err)).json({ error: err.message });

  const receipt = async (title, destination, undo) => {
    const { createRecord } = await import('../lib/inboxStore.js');
    const now = new Date().toISOString();
    return createRecord({
      id: randomUUID().slice(0, 8), kind: 'batch', text: title, source: 'you', mode: 'auto', status: 'filed',
      decision: { route: 'batch', title, reason: destination }, destination, undoData: undo, createdAt: now, filedAt: now,
    });
  };
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');

  router.get('/batches', async (req, res) => {
    try { res.json(await listBatches(vaultPath)); } catch (err) { fail(res, err); }
  });

  // the calculator, already filled in from a recipe. May break a line down once
  // (products.ensureLines), so it can take a few seconds the first time.
  router.get('/batches/start', async (req, res) => {
    try { res.json(await startBatch(vaultPath, { recipeId: String(req.query.recipeId || ''), times: Number(req.query.times) || 1 })); } catch (err) { fail(res, err); }
  });

  router.post('/batches/line', async (req, res) => {
    try { res.json({ line: await extraLine(vaultPath, req.body || {}) }); } catch (err) { fail(res, err); }
  });

  router.post('/batches', async (req, res) => {
    try {
      const { batch, check, priorPots } = await createBatch(vaultPath, req.body || {});
      const what = batch.meal ? `${batch.meal.meals} meals${batch.counted ? '' : ` of ${fmt(batch.meal.grams)} g`}, ${batch.meal.macros.p} g protein and ${fmt(batch.meal.macros.kcal)} kcal each` : `${fmt(batch.cookedG)} g cooked`;
      const record = await receipt(`Cooked ${batch.name}: ${what}`, `In the fridge: ${what}`, { route: 'batch', op: 'create', id: batch.id, name: batch.name, priorPots });
      res.json({ batch, check, recordId: record.id, covers: batch.meal ? await coverOf(vaultPath, batch.meal.meals) : null });
    } catch (err) { fail(res, err); }
  });

  router.post('/batches/:id', async (req, res) => {
    try {
      const { batch, prior } = await editBatch(vaultPath, req.params.id, req.body || {});
      const record = await receipt(`Corrected ${batch.name}`, `${batch.name}: ${[batch.counted ? null : `${fmt(batch.cookedG)} g cooked`, batch.meal ? `${batch.meal.meals} meals${batch.counted ? '' : ` of ${fmt(batch.meal.grams)} g`}` : null].filter(Boolean).join(', ')}`, { route: 'batch', op: 'restore', id: batch.id, name: batch.name, prior });
      res.json({ batch, recordId: record.id });
    } catch (err) { fail(res, err); }
  });

  // some went without him eating it, or it is finished
  router.post('/batches/:id/take', async (req, res) => {
    try {
      const { batch, prior } = await takeFrom(vaultPath, req.params.id, req.body || {});
      const last = batch.taken[batch.taken.length - 1];
      const said = (g) => (batch.counted ? `${Math.round((g / batch.meal.exactG) * 10) / 10}` : `${fmt(g)} g`);
      const record = await receipt(`${said(last.grams)} of ${batch.name} went: ${last.why}`, `${said(batch.left.grams)} of ${batch.name} left`, { route: 'batch', op: 'restore', id: batch.id, name: batch.name, prior });
      res.json({ batch, recordId: record.id });
    } catch (err) { fail(res, err); }
  });
  // out of the freezer tonight, for tomorrow
  router.post('/batches/:id/thaw', async (req, res) => {
    try {
      const { batch, prior } = await thawFrom(vaultPath, req.params.id, req.body || {});
      const record = await receipt(`${batch.name}: one out of the freezer`, `${batch.stock.fridge} in the fridge, ${batch.stock.freezer} frozen`, { route: 'batch', op: 'restore', id: batch.id, name: batch.name, prior });
      res.json({ batch, recordId: record.id });
    } catch (err) { fail(res, err); }
  });
  router.post('/batches/:id/finish', async (req, res) => {
    try {
      const { batch, prior } = await closeBatch(vaultPath, req.params.id);
      const record = await receipt(`Finished ${batch.name}`, `${batch.name} is off the fridge list`, { route: 'batch', op: 'restore', id: batch.id, name: batch.name, prior });
      res.json({ batch, recordId: record.id });
    } catch (err) { fail(res, err); }
  });

  // a portion eaten: { grams } off the scale, or { meals }. It joins the food
  // log, so its Undo is the log's own.
  router.post('/batches/:id/log', async (req, res) => {
    try {
      const { day, entry, batch } = await logPortion(vaultPath, req.params.id, req.body || {});
      (req.body?.date ? recordDaySnapshot(vaultPath, day.date) : recordTodaySnapshot(vaultPath)).catch(() => {});
      res.json({ day, entry, batch });
    } catch (err) { fail(res, err); }
  });

  return router;
}
