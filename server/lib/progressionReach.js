// WHAT MOVES EACH LIFT UP (mockup 140, his yes 17 Dec 2026).
//
// His question, put to him on 16 Dec: nothing in his week was ready to go up
// a step, so should Train show how many reps would move each lift, "12 and 12
// moves incline bench to 67.5 kg"? This answers it with the progression rule
// itself. Nothing here decides what earns a step: computeProgressions (coach.js)
// is run on WHAT-IF copies of his last session, every working set raised to
// the top of the range at the same weight and his effort no harder than the
// rule's line, once and then twice. Whatever the rule says about those copies
// is the answer, so a change to the rule changes this line with it.
//
// Pure reads. The copies live in memory and are handed to the rule as its
// `sessions`; nothing is written anywhere.

import { topSetCount } from '../../src/fitSets.js';
import { computeProgressions, workOnly, READY_RPE, ROOM_LEFT, WEIGHT_STEP_KG } from './coach.js';
import { loadSessions } from './workoutSessions.js';

const WEIGHTED = new Set(['weight_reps', 'weighted_bodyweight_reps']);
// The autoregulated model (a tune {model:'rpe'}) earns its step in one session
// at effort 8 or easier, and a set taken to nothing left is no headroom there;
// the default path in two, at his normal 9, where reps left only open the gate.
const RPE_MODEL = { need: 1, effort: 8, leastLeft: 1 };
const DEFAULT_MODEL = { need: 2, effort: READY_RPE, leastLeft: null };

// the same weight rounding the session prefill applies to a step
const kg = (n) => Math.round(n * 10) / 10;
const num = (x) => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x));
const dayAfter = (now, n) => new Date(now.getTime() + n * 86_400_000).toISOString().slice(0, 10);

// the rule's own reading of "last time": the newest session holding the lift,
// not flagged an off day, with working sets once drops and warm-ups are out
function lastWorkOf(sessions, exerciseId) {
  for (const s of sessions) {
    const ex = (s.exercises || []).find((e) => e.exerciseId === exerciseId);
    if (!ex || ex.anomaly) continue;
    const work = ex.sets?.length ? workOnly(ex) : null;
    if (work?.sets.length) return { date: s.date, ex: work };
  }
  return null;
}

// The copy: every set that counts, at the top of the range, at the weight he
// used, effort no harder than the model's line, reps left as he logged them
// (at least the model's least, where it has one). Sets he
// did not log are filled at his last set's weight, because the rule asks for
// the prescribed number of sets. His note and pain stay with the real session:
// a future session has not said anything yet.
function raised(ex, entry, { effort, leastLeft }) {
  const count = Math.max(topSetCount(entry), ex.sets.length);
  const tail = ex.sets[ex.sets.length - 1];
  const sets = Array.from({ length: count }, (_, i) => {
    const s = ex.sets[i] || { weight: tail.weight, reps: 0 };
    const rpe = num(s.rpe);
    const rir = num(s.rir);
    return {
      ...s, reps: Math.max(Number(s.reps) || 0, entry.targetRepsHigh),
      ...(rpe != null ? { rpe: Math.min(rpe, effort) } : {}),
      ...(rir != null && leastLeft != null ? { rir: Math.max(rir, leastLeft) } : {}),
    };
  });
  return { exerciseId: ex.exerciseId, name: ex.name, sets };
}

// routines: loadRoutines' resolved routines. progressions: computeProgressions'
// answer for them now (passed when the caller already has it). Returns
// { [`${routineId}:${exerciseId}`]: reach } for every weighted lift he has done:
//   { top, sets, weight, to, step, need, done, effort, left, leastLeft, lastDate, lastEffort }
// or, for a lift the rule is holding, { held: { by, note, date }, weight, lastDate }.
// A lift he has never done, a bodyweight or timed lift, and a lift no number
// of sessions at the top would move get no entry: the line says nothing.
export async function computeReach(vaultPath, routines, { now = new Date(), sessions: given = null, progressions: givenNow = null } = {}) {
  const sessions = given || await loadSessions(vaultPath);
  const { getTunes, tuneFor } = await import('./progressionTunes.js');
  const tunes = await getTunes(vaultPath).catch(() => []);
  const current = givenNow || await computeProgressions(vaultPath, routines, { now, sessions });
  const out = {};

  for (const routine of routines || []) {
    const lifts = [];
    for (const entry of routine.exercises || []) {
      if (!WEIGHTED.has(entry.trackingType)) continue;
      if (lifts.some((l) => l.entry.exerciseId === entry.exerciseId)) continue;
      const last = lastWorkOf(sessions, entry.exerciseId);
      if (!last) continue;
      const key = `${routine.id}:${entry.exerciseId}`;
      const tune = tuneFor(tunes, entry.exerciseId);
      const weight = Math.max(0, ...last.ex.sets.map((s) => Number(s.weight) || 0));
      // HELD: his own word stands in place of the line
      if (tune?.hold) { out[key] = { held: { by: 'asked', note: tune.note || null, date: tune.updated || null }, weight, lastDate: last.date }; continue; }
      const nowSays = current[key];
      if (nowSays?.kind === 'quality' && nowSays.heldBy) {
        out[key] = { held: { by: nowSays.heldBy, note: nowSays.note || null, date: nowSays.heldOn || last.date }, weight, lastDate: last.date };
        continue;
      }
      lifts.push({ entry, key, last, weight, model: tune?.model === 'rpe' ? RPE_MODEL : DEFAULT_MODEL });
    }
    if (!lifts.length) continue;

    // one copy of "next time" holding every lift of the routine, then a second
    // after it: the rule is asked about all of them at once, per routine,
    // because the top of the range is the routine's own
    const copy = (n) => ({
      id: `reach-${n}`, date: dayAfter(now, n), routineId: routine.id, routineName: routine.name,
      exercises: lifts.map((l) => raised(l.last.ex, l.entry, l.model)),
    });
    const asked = { ...routine, exercises: lifts.map((l) => l.entry) };
    const ask = (copies) => computeProgressions(vaultPath, [asked], { now, sessions: [...copies, ...sessions], settledPainKeys: [] }).catch(() => ({}));
    const [once, twice] = await Promise.all([ask([copy(1)]), ask([copy(2), copy(1)])]);

    for (const l of lifts) {
      const { entry, key, last, weight, model } = l;
      const stepOf = (p) => (p?.kind === 'weight' ? p.delta : null);
      let done = null;
      let step = null;
      if (stepOf(current[key]) != null) { done = model.need; step = stepOf(current[key]); }
      else if (stepOf(once[key]) != null) { done = model.need - 1; step = stepOf(once[key]); }
      else if (model.need === 2 && stepOf(twice[key]) != null) { done = 0; step = stepOf(twice[key]); }
      if (done == null) continue;
      const count = Math.max(topSetCount(entry), last.ex.sets.length);
      out[key] = {
        top: entry.targetRepsHigh,
        sets: Array.from({ length: count }, (_, i) => Number(last.ex.sets[i]?.reps) || 0),
        weight,
        to: kg(weight + step),
        step,
        need: model.need,
        done,
        effort: model.effort,
        // reps left that open the gate whatever the effort (default path), or
        // the least a set may keep (autoregulated)
        left: model === DEFAULT_MODEL ? ROOM_LEFT : null,
        leastLeft: model.leastLeft,
        lastDate: last.date,
        lastEffort: last.ex.sets.map((s) => num(s.rpe)),
      };
    }
  }
  return out;
}

// The rule in one sentence's worth of numbers, for the line said once above a
// routine's lifts (the default path; a tuned lift's own sheet says its own).
export const REACH_RULE = { sessions: DEFAULT_MODEL.need, effort: DEFAULT_MODEL.effort, left: ROOM_LEFT, stepKg: WEIGHT_STEP_KG };
