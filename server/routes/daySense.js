import { Router } from 'express';
import { getReading } from '../lib/daySense.js';
import { todayISO } from '../lib/briefState.js';

// GET /day-sense?date=YYYY-MM-DD[&fresh=1]
// One date's facts from every source, with a note on any source that could
// not be read. Read-only. The date defaults to today in his local time.
export function daySenseRouter(vaultPath) {
  const router = Router();
  router.get('/day-sense', async (req, res) => {
    const raw = req.query.date;
    const date = raw === undefined || raw === '' ? todayISO() : String(raw);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date must be written YYYY-MM-DD' });
    const fresh = req.query.fresh === '1' || req.query.fresh === 'true';
    try {
      res.json(await getReading(vaultPath, date, { fresh }));
    } catch (e) {
      // a date that matches the shape but is not a real day
      res.status(400).json({ error: e.message });
    }
  });
  return router;
}
