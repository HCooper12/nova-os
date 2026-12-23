import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { planFor, startCook, actCook, stopCook, resumeCook, finishCook, loadCook, kitchen, setKitchen } from '../lib/cookSession.js';
import { keepTimes } from '../lib/recipeSteps.js';
import { listBatches } from '../lib/batchCook.js';
import { plainCause } from '../lib/plainCause.js';

// COOK TOGETHER (lib/cookSession.js): pick dishes, get the quickest order, cook it,
// and put it all in the fridge with one receipt.
export function cookRouter(vaultPath) {
  const router = Router();
  const fail = (res, e) => res.status(e?.status || (e?.code === 'batch' ? 400 : 500)).json({ error: e?.status || e?.code === 'batch' ? e.message : plainCause(e) });

  router.get('/cook', async (req, res) => { try { res.json({ session: await loadCook(), kit: await kitchen() }); } catch (e) { fail(res, e); } });
  // a recipe read for the first time takes Claude some seconds; after that it is kept
  router.post('/cook/plan', async (req, res) => { try { res.json(await planFor(vaultPath, req.body?.recipeIds)); } catch (e) { fail(res, e); } });
  router.post('/cook/kit', async (req, res) => { try { res.json({ kit: await setKitchen(req.body || {}) }); } catch (e) { fail(res, e); } });
  router.post('/cook/times', async (req, res) => { try { const k = await keepTimes(String(req.body?.recipeId || ''), req.body?.times || {}); if (!k) return res.status(404).json({ error: 'That recipe has not been read yet.' }); return res.json({ steps: k.row.steps }); } catch (e) { return fail(res, e); } });
  router.post('/cook/start', async (req, res) => { try { res.json({ session: await startCook(vaultPath, req.body || {}) }); } catch (e) { fail(res, e); } });
  router.post('/cook/act', async (req, res) => { try { res.json(await actCook(req.body || {})); } catch (e) { fail(res, e); } });
  router.post('/cook/stop', async (req, res) => { try { res.json(await stopCook(req.body || {})); } catch (e) { fail(res, e); } });
  router.post('/cook/resume', async (req, res) => { try { res.json({ session: await resumeCook(req.body || {}) }); } catch (e) { fail(res, e); } });

  router.post('/cook/finish', async (req, res) => {
    try {
      const { undo, ...out } = await finishCook(vaultPath, req.body || {});
      const n = out.made.length;
      let recordId = null;
      if (n) {
        const { createRecord } = await import('../lib/inboxStore.js');
        const at = new Date().toISOString();
        const title = `Cooked ${out.dishes.filter((d) => out.made.some((m) => m.recipeId === d.id)).map((d) => d.title).join(', ')}`;
        const rec = await createRecord({ id: randomUUID().slice(0, 8), kind: 'batch', text: title, source: 'you', mode: 'auto', status: 'filed', decision: { route: 'batch', title, reason: 'In the fridge' }, destination: `${n} dish${n === 1 ? '' : 'es'} in the fridge, in ${out.mins} minutes`, undoData: { ...undo, name: title }, createdAt: at, filedAt: at });
        recordId = rec.id;
      }
      res.json({ ...out, recordId, batches: await listBatches(vaultPath) });
    } catch (e) { fail(res, e); }
  });
  return router;
}
