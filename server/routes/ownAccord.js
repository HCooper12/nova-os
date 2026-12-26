import { Router } from 'express';
import { readStance, pushAnyway, easeAgain } from '../lib/dayStance.js';
import { readPlan } from '../lib/noticing.js';
import { readLedger } from '../lib/ownAccordLedger.js';

// Nova's own accord (design/OWN-ACCORD-PLAN.md): the day's stance, the plan
// the Noticing stored for a date, and the ledger of what he did by himself.
// Read-only except the two stance switches, which are his own words: "push
// me today" and its undo.

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function ownAccordRouter() {
  const router = Router();

  router.get('/day-stance', async (req, res, next) => {
    try { res.json(await readStance()); } catch (err) { next(err); }
  });

  router.post('/day-stance/push', async (req, res, next) => {
    try { res.json(await pushAnyway()); } catch (err) { next(err); }
  });

  router.post('/day-stance/ease', async (req, res, next) => {
    try { res.json(await easeAgain()); } catch (err) { next(err); }
  });

  // TAKE IT OFF (mockup 150 frame I): today's card and moment come off,
  // filed on the inbox rails with its undo (POST /api/inbox/:id/undo)
  router.post('/own-accord/take-off', async (req, res, next) => {
    try {
      const { takeOff, viewFor } = await import('../lib/keepsake.js');
      const { record, changed } = await takeOff();
      res.json({ record, changed, ...(await viewFor()) });
    } catch (err) { next(err); }
  });

  // TAKE IT DOWN (mockup 151 frames F and G): today's decorations come down,
  // filed on the inbox rails with its undo (POST /api/inbox/:id/undo puts
  // them back up, with no arrival). Twice is once.
  router.post('/own-accord/take-down', async (req, res, next) => {
    try {
      const { takeDown } = await import('../lib/dressDay.js');
      const { viewFor } = await import('../lib/keepsake.js');
      const { record, changed, dress } = await takeDown();
      res.json({ record, changed, dress, ...(await viewFor()) });
    } catch (err) { next(err); }
  });

  // HIS SWITCHES (mockup 151 frame D, Settings › Nova's own touches):
  // { dress } today. Under /own-accord so a change moves the ownAccord slice.
  router.get('/own-accord/touches', async (req, res, next) => {
    try { const { getOwnTouches } = await import('../lib/ownTouches.js'); res.json(getOwnTouches()); } catch (err) { next(err); }
  });
  router.put('/own-accord/touches', async (req, res) => {
    try {
      const { setOwnTouches } = await import('../lib/ownTouches.js');
      res.json(await setOwnTouches(req.body || {}));
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  router.get('/own-accord/plan', async (req, res, next) => {
    try {
      const date = String(req.query.date || '');
      if (!DAY_RE.test(date)) return res.status(400).json({ error: 'date must be written YYYY-MM-DD' });
      const plan = await readPlan(date);
      res.json(plan || { plan: null });
    } catch (err) { next(err); }
  });

  router.get('/own-accord/ledger', async (req, res, next) => {
    try {
      const n = Number(req.query.days);
      const days = Number.isFinite(n) && n > 0 ? Math.min(365, Math.floor(n)) : 30;
      res.json({ rows: await readLedger({ sinceDays: days }) });
    } catch (err) { next(err); }
  });

  return router;
}
