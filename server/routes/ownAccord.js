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
