// The phone's side of a "step on your Mac" (lib/macSteps.js). Not mounted here.
import { Router } from 'express';
import { listSteps, dismissStep, getStep, prepareStep } from '../lib/macSteps.js';

export function macStepsRouter() {
  const router = Router();
  router.get('/portal/steps', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ steps: listSteps({ status }) });
  });
  router.post('/portal/steps/:id/open', async (req, res) => {
    const r = await prepareStep(req.params.id);
    if (r.status !== 200) return res.status(r.status).json({ error: r.error });
    res.json({ step: r.step, focus: r.focus, screen: r.screen });
  });
  router.post('/portal/steps/:id/dismiss', async (req, res) => {
    const s = getStep(req.params.id);
    if (!s) return res.status(404).json({ error: 'No such step.' });
    if (s.status !== 'waiting') return res.status(409).json({ error: `That step is already ${s.status}.` });
    res.json({ step: await dismissStep(s.id) });
  });
  return router;
}
