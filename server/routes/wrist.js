import { Router } from 'express';
import { buildWristSteps, buildWristToday, logUsual, undoUsual } from '../lib/wristToday.js';
import { eatOnWrist, wristMeals, nextToEat } from '../lib/wristMeals.js';
import { buildWristTrain, beginOnWrist, setOnWrist, pauseOnWrist, finishOnWrist } from '../lib/wristTrain.js';

// The Apple Watch's calls: the day, his planned meals and their ticks, a one-tap
// food log with its undo, and today's workout from begin to finish (mockup 149).
// Mounted under /api and on the wrist door by server/index.js.
const okTimes = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0.25 && n <= 4 && Math.abs(n * 4 - Math.round(n * 4)) <= 1e-9;
const say = (res, err) => res.status(err.status || 500).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
// WHAT HIS WRIST DID SHOWS ON HIS PHONE AT ONCE. The door is a listener of its own,
// so the main app's "every write is broadcast" never heard it.
const FOOD = ['foodLog', 'rotation', 'nutritionWeek', 'nutritionMonth', 'fuelCross', 'foodDays', 'onePlan'];
const DONE = ['workoutExercises', 'workoutRoutines', 'workoutGoals', 'trainOverview', 'fuelCross', 'streaks', 'rotation', 'onePlan', 'inbox'];
const tell = async (kind, slices) => { try { (await import('../lib/events.js')).broadcast(kind, { slices }); } catch { /* the next sync carries it */ } };

export function wristRouter(vaultPath) {
  const router = Router();

  router.get('/wrist/today', async (req, res) => {
    try {
      res.json(await buildWristToday(vaultPath));
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/wrist/food', async (req, res) => {
    const key = req.body?.key;
    if (typeof key !== 'string' || !key) return res.status(400).json({ error: 'key is required' });
    // a portion: a multiplier on what he last logged, in quarter steps
    const times = req.body?.times === undefined || req.body?.times === null ? 1 : req.body.times;
    if (!okTimes(times)) return res.status(400).json({ error: 'times must be between 0.25 and 4 in quarter steps' });
    try {
      res.json(await logUsual(vaultPath, key, { times }));
      tell('write', FOOD);
    } catch (err) {
      if (err.code === 'unknown_usual') return res.status(404).json({ error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/wrist/food/:id/undo', async (req, res) => {
    try {
      res.json(await undoUsual(vaultPath, req.params.id, { date: req.body?.date }));
      tell('write', FOOD);
    } catch (err) {
      if (err.code === 'not_found') return res.status(404).json({ error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // a planned meal, eaten or taken back; the same tick as the tile on Fuel
  router.post('/wrist/meal', async (req, res) => {
    const { slot, recipeId, eaten = true, times = 1 } = req.body || {};
    if (typeof slot !== 'string' || !slot || typeof recipeId !== 'string' || !recipeId || typeof eaten !== 'boolean') return res.status(400).json({ error: 'which meal?' });
    if (!okTimes(times)) return res.status(400).json({ error: 'times must be between 0.25 and 4 in quarter steps' });
    try { res.json(await eatOnWrist(vaultPath, { slot, recipeId, eaten, times })); tell('write', FOOD); } catch (err) { say(res, Object.assign(err, { status: err.status || (/invalid slot|not one of|macros first/i.test(err.message) ? 409 : 500) })); }
  });

  // the week behind the steps complication, as Apple Health has it
  router.get('/wrist/steps', async (req, res) => {
    try { res.json(await buildWristSteps()); } catch (err) { say(res, err); }
  });

  router.get('/wrist/train', async (req, res) => {
    try { res.json(await buildWristTrain(vaultPath)); } catch (err) { say(res, err); }
  });
  router.post('/wrist/train/begin', async (req, res) => {
    try { res.json(await beginOnWrist(vaultPath, req.body || {})); tell('session', ['sessionDraft']); } catch (err) { say(res, err); }
  });
  router.post('/wrist/train/set', async (req, res) => {
    try { res.json(await setOnWrist(vaultPath, req.body || {})); tell('session', ['sessionDraft']); } catch (err) { say(res, err); }
  });
  router.post('/wrist/train/pause', async (req, res) => {
    try { res.json(await pauseOnWrist(vaultPath, req.body || {})); tell('session', ['sessionDraft']); } catch (err) { say(res, err); }
  });
  router.post('/wrist/train/finish', async (req, res) => {
    try {
      const out = await finishOnWrist(vaultPath, req.body || {});
      const eat = nextToEat(await wristMeals(vaultPath).catch(() => []), { afterTraining: true });
      tell('session', ['sessionDraft']);
      tell('write', DONE);
      res.json({ ...out, eat: eat ? { title: eat.title, p: eat.macros.p } : null });
    } catch (err) { say(res, err); }
  });

  return router;
}

export default wristRouter;
