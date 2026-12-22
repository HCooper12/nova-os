import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { writeStatus } from '../lib/requestErrors.js';
import { broadcast } from '../lib/events.js';

// THE PLAN CHEF AND COACH SHARE, ON THE PAGE (mockup 147). One read, his yes,
// his no, and "look now" for a change he has just made. Nothing here decides
// what to change: lib/onePlan.js does, and his yes is checked against what it
// says at that moment, never against what the phone was showing.
export function onePlanRouter(vaultPath) {
  const router = Router();
  const fail = (res, err) => res.status(writeStatus(err)).json({ error: err.message });

  router.get('/one-plan', async (req, res) => {
    try { res.json((await (await import('../lib/onePlanView.js')).loadPlanView(vaultPath)).view); } catch (err) { fail(res, err); }
  });

  // HIS YES. The changes are worked out again here; if the plan has moved on
  // since the card was drawn, nothing is written and he is shown the new one.
  router.post('/one-plan/yes', async (req, res) => {
    try {
      const { loadPlanView } = await import('../lib/onePlanView.js');
      const { signOf, effectOf, effectLine, changeWords } = await import('../lib/onePlan.js');
      const { loadRecipeData } = await import('../lib/recipes.js');
      const { plan, view } = await loadPlanView(vaultPath);
      const changes = plan.fix?.changes || [];
      if (!changes.length || signOf(changes) !== String(req.body?.sign || '')) return res.status(409).json({ error: 'The plan has changed since that card was drawn. This is the new one.', view });
      const { recipes } = await loadRecipeData(vaultPath);
      const effect = effectOf(plan, changes, recipes);
      const { createRecord } = await import('../lib/inboxStore.js');
      const { approveRecord } = await import('../lib/inbox.js');
      const id = randomUUID().slice(0, 8);
      const title = `Your meals: ${changes.map(changeWords).join(' and ')}`;
      await createRecord({
        id, kind: 'meal-plan', text: title, source: 'chef-and-coach', mode: 'review-all', status: 'pending', createdAt: new Date().toISOString(),
        decision: { route: 'meal-plan', title, payload: { action: 'meal', changes, effect, effectLine: effectLine(effect, plan), reason: plan.move?.rest || '' } },
      });
      const record = await approveRecord(vaultPath, id);
      const { loadRotation } = await import('../lib/rotation.js');
      res.json({ record: { id: record.id || id, destination: record.destination || null }, decision: view.decision, view: (await loadPlanView(vaultPath)).view, rotation: await loadRotation(vaultPath, recipes) });
    } catch (err) { fail(res, err); }
  });

  // HIS NO, and taking it back. It is heard by the card, by Coach and by Chef.
  router.post('/one-plan/no', async (req, res) => {
    try {
      const { decline } = await import('../lib/chefCoach.js');
      await decline(String(req.body?.sign || ''), { undo: req.body?.undo === true });
      res.json({ view: (await (await import('../lib/onePlanView.js')).loadPlanView(vaultPath)).view });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  // LOOK NOW: a change he has just made on the phone, answered while he is still
  // looking at it instead of when the quiet check runs twenty seconds later
  router.post('/one-plan/look', async (req, res) => {
    try {
      const { checkIn } = await import('../lib/chefCoach.js');
      const rows = await checkIn(vaultPath);
      if (rows.length) broadcast('one-plan', { slices: ['onePlan'] });
      res.json({ rows, view: (await (await import('../lib/onePlanView.js')).loadPlanView(vaultPath)).view });
    } catch (err) { fail(res, err); }
  });
  return router;
}
