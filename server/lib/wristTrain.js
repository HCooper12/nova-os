// TRAINING ON HIS WRIST (23 Dec 2026, mockup 149, his ask: "see/log more of my meal
// plan and workouts"). There is one live session, the shared draft the phone
// already keeps here (lib/sessionDraft.js). The watch reads it, begins it, logs
// one set at a time into it and finishes it; the phone picks the same one up.
// Deterministic: no model, and every rule is the phone's own (src/sessionBuild.js,
// src/sessionMerge.js, lib/finishSession.js).

import { localDateISO } from './localDate.js';
import { buildSession, buildCarryoverSession, finishOf } from '../../src/sessionBuild.js';
import { applySetOp, applyPauseOp, tickedCount } from '../../src/sessionMerge.js';
import { sessionElapsedMs, isPaused } from '../../src/sessionClock.js';
import { todayPlanFor } from '../../src/trainToday.js';
import { makeupsToday } from '../../src/makeupJoin.js';
import { liftTitles } from '../../src/liftTitle.js';
import { figureFor } from '../../src/watchFigures.js';
import { liftIncrement, liftRestSeconds, isTimeLift, isBodyweightLift, shownKg, REST_DEFAULT } from '../../src/sessionSummaryFacts.js';
import { confirmedRecords, stackPlan, barPlan } from '../../src/recordKit.js';
import { parseRestText } from '../../src/restText.js';
import { dayKinds } from './onePlan.js';
import { estMinutes } from './trainProgram.js';

const fail = (message, code, status = 409) => Object.assign(new Error(message), { code, status });
const DAY_MS = 86400_000;

// What he said a set felt like: reps left (0 to 6) and effort (1 to 10), as the phone
// stores them. A blank stays off the wire, because a guess would read as his word.
const inRange = (v, lo, hi) => { const n = v == null || String(v).trim() === '' ? NaN : Number(v); return n >= lo && n <= hi ? Math.round(n * 2) / 2 : null; };
const felt = (s) => { const left = inRange(s.rir, 0, 6), effort = inRange(s.rpe, 1, 10); return { ...(left != null ? { left } : {}), ...(effort != null ? { effort } : {}) }; };

// THE NUMBERS TO BEAT (29 Dec 2026, his ask: "a fun animation on my watch" for a personal
// best). Read off the same sixty sessions the phone's banner and the save itself read, so
// a set the watch calls a best is one the save will confirm.
async function bestsOf(sessions, exercises) {
  const { exerciseBests } = await import('./trainingAnalytics.js');
  return exerciseBests(sessions.slice(0, 60), (exercises || []).map((e) => e.exerciseId));
}

/** The server's records as the watch plays them: src/recordKit.js picks the moment and draws the plates, as it does for the phone. Pure. */
export function recordsForWrist(prs, exercises = []) {
  const recs = confirmedRecords(prs, exercises);
  const shorts = liftTitles(recs.map((r) => r.name), 22);
  return recs.map((r, i) => {
    // a first time has no old load to move up from, so nothing is drawn moving
    const moment = r.previous == null ? 'trophy' : r.moment;
    const stack = moment === 'stack' ? stackPlan(r) : null, bar = moment === 'barbell' ? barPlan(r) : null;
    return {
      name: shorts[i], kind: r.kind, value: r.value, previous: r.previous, weight: r.weight, reps: r.reps, moment,
      ...(stack ? { drop: stack.drop, plates: stack.plates.map((p) => p.label || '') } : {}),
      ...(bar ? { old: bar.old, side: bar.perSide, sideLabel: bar.perSideLabel } : {}),
    };
  });
}

/** What a workout already saved had in it, for the device that did not save it. */
async function recordsOf(sessions, startedAt) {
  const s = sessions.find((x) => String(x.clientKey || '').endsWith(`-${startedAt}`));
  if (!s) return [];
  const { prsInSession } = await import('./trainingAnalytics.js');
  return recordsForWrist(prsInSession(sessions.slice(0, 60), s).slice(0, 3), s.exercises);
}

/** A session's lifts as the watch draws them. Pure. */
export function liftsForWrist(session, library = [], bests = {}) {
  const live = session?.exercises || [];
  const titles = liftTitles(live.map((e) => e.name), 22), shorts = liftTitles(live.map((e) => e.name), 14);
  const turns = new Map();
  return live.map((e, i) => {
    const turn = turns.get(e.exerciseId) || 0; turns.set(e.exerciseId, turn + 1);
    const lib = library.find((x) => x.id === e.exerciseId);
    const lo = e.targetRepsLow, hi = e.targetRepsHigh;
    return {
      exerciseId: e.exerciseId, turn, name: e.name, title: titles[i], short: shorts[i],
      sets: (e.sets || []).map((s) => ({ weight: shownKg(s.weight), reps: Math.round(Number(s.reps) || 0), done: !!s.done, ...(s.setType === 'drop' ? { drop: true } : {}), ...felt(s) })),
      target: lo ? `${(e.sets || []).length} × ${lo}${hi && hi !== lo ? `–${hi}` : ''}` : `${(e.sets || []).length} sets`,
      last: e.last?.sets?.length ? e.last.sets.map((s) => ({ weight: shownKg(s.weight), reps: Math.round(Number(s.reps) || 0) })) : [],
      // his own rest for the lift, then what Coach wrote, then the house default
      rest: liftRestSeconds(lib?.restSeconds) ?? parseRestText(e.focusNote).seconds ?? REST_DEFAULT,
      step: liftIncrement({ coach: e.coach, last: e.last, sets: e.sets }),
      ...(isTimeLift(e.trackingType) ? { timed: true } : {}), ...(isBodyweightLift(e.trackingType) ? { bodyweight: true } : {}),
      ...(e.coach?.kind === 'weight' && e.coach.delta > 0 ? { up: `Up ${shownKg(e.coach.delta)} kg from last time` } : e.coach?.kind === 'reps' && e.coach.delta > 0 ? { up: `Up ${e.coach.delta} rep${e.coach.delta === 1 ? '' : 's'} from last time` } : {}),
      ...(e.joinedFrom?.routineName ? { from: e.joinedFrom.routineName } : {}),
      ...(e.skipped ? { skipped: true } : {}),
      ...(bests[e.exerciseId]?.weight > 0 && !isTimeLift(e.trackingType) && !isBodyweightLift(e.trackingType) ? { best: { weight: shownKg(bests[e.exerciseId].weight), ...(bests[e.exerciseId].e1rm != null ? { e1rm: bests[e.exerciseId].e1rm, history: bests[e.exerciseId].history.map((h) => h.e1rm) } : {}) } } : {}),
      // whose picture the watch shows, and the muscles that light on it
      ...(lib?.muscleGroup ? { muscle: lib.muscleGroup, helps: lib.secondary || [], figure: figureFor(e.name, lib.muscleGroup) } : {}),
    };
  });
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const planLine = (lifts) => { const on = lifts.filter((l) => !l.skipped); return `${plural(on.length, 'lift')}, ${plural(on.reduce((n, l) => n + l.sets.length, 0), 'set')}, ${estMinutes(on.length)} min`; };

async function readTrain(vaultPath, now, deps = {}) {
  const today = localDateISO(now), to = localDateISO(new Date(now.getTime() + 7 * DAY_MS));
  const { loadExerciseLibrary } = await import('./exercises.js');
  const { loadRoutines } = await import('./workouts.js');
  const { loadExerciseState } = await import('./exerciseState.js');
  const { loadSessions } = await import('./workoutSessions.js');
  const { computeProgressions } = await import('./coach.js');
  const { annotateRoutines } = await import('./routineView.js');
  const { listDayPlans } = await import('./extraWorkouts.js');
  const { listCarryovers } = await import('./workoutCarryover.js');
  const { loadTrainToday } = await import('./trainToday.js');
  const { getTunes } = await import('./progressionTunes.js');
  const { exercises: library } = await loadExerciseLibrary(vaultPath);
  const [{ routines, schedule }, state, sessions, dayPlans, carryovers, oneDay, tunes] = await Promise.all([
    loadRoutines(vaultPath, library), loadExerciseState(vaultPath), loadSessions(vaultPath), listDayPlans({ from: today, to }),
    listCarryovers(), loadTrainToday(now), getTunes(vaultPath).catch(() => []),
  ]);
  const annotated = annotateRoutines(routines, state, {}, tunes, library);
  const progressions = await (deps.progressions || (() => computeProgressions(vaultPath, routines, { sessions })))().catch(() => ({}));
  return { today, library, routines: annotated, schedule, sessions, dayPlans, carryovers, oneDay, progressions };
}

/** What today asks for: a session to begin, one already done, or rest, and what comes next. Pure. */
export function dayFor(d, now = new Date()) {
  const byId = new Map(d.routines.map((r) => [r.id, r]));
  const doneToday = d.sessions.filter((s) => s.date === d.today && s.finishedAt);
  const makeup = d.carryovers.find((c) => c.forDate === d.today && c.plannedAs === 'day') || null;
  const makeups = d.carryovers.filter((c) => c.plannedAs === 'day').map((c) => ({ date: c.forDate, routineId: c.sourceRoutineId || null, name: `${c.sourceRoutineName} make-up` }));
  const days = dayKinds({ today: d.today, days: 8, schedule: d.schedule, routines: d.routines, sessions: [], makeups, dayPlans: d.dayPlans });
  // on a two-workout date the second is still to do after the first is saved
  const dated = (d.dayPlans.find((p) => p.date === d.today)?.routineIds || []).map((id) => byId.get(id)).filter(Boolean);
  const undone = (r) => !doneToday.some((s) => s.routineId === r.id);
  const planned = dated.length ? dated.find(undone) || null : byId.get(days[0].session?.id) || null;
  const routine = makeup ? null : planned && undone(planned) && (dated.length || !doneToday.length) ? planned : null;
  // anything owed today that runs on its own comes after the day's workout
  const after = makeupsToday({ routineId: routine?.id || planned?.id, schedule: d.schedule, dayPlans: d.dayPlans, carryovers: d.carryovers, now }).after[0] || null;
  // a short make-up rides at the end of the day's workout; once that is saved without
  // it, it is still owed today and runs on its own, as the phone offers it
  const owed = !routine ? d.carryovers.find((c) => c.forDate === d.today && c.plannedAs !== 'day' && (c.exercises || []).length) : null;
  const own = makeup || (!routine ? after || owed || null : null);
  const nextDay = days.slice(1).find((x) => x.session);
  const next = nextDay ? { name: nextDay.session.name, when: nextDay.date === localDateISO(new Date(new Date(`${d.today}T12:00:00`).getTime() + DAY_MS)) ? 'Tomorrow' : nextDay.weekday[0].toUpperCase() + nextDay.weekday.slice(1) } : null;
  const done = doneToday.length ? { name: doneToday.map((s) => s.routineName).join(' and '), sets: doneToday.reduce((n, s) => n + (s.exercises || []).reduce((k, e) => k + (e.sets || []).length, 0), 0) } : null;
  return { state: own || routine ? 'planned' : done ? 'done' : 'rest', routine, makeup: own, next, done };
}

function buildFor(d, { routineId = null, carryoverId = null }, startedAt, now) {
  const ctx = { routines: d.routines, library: d.library };
  if (carryoverId) {
    const c = d.carryovers.find((x) => x.id === carryoverId);
    if (!c) throw fail('That make-up is no longer owed.', 'gone', 404);
    return buildCarryoverSession(c, { ...ctx, startedAt });
  }
  const routine = d.routines.find((r) => r.id === routineId);
  if (!routine) throw fail('That workout is no longer in your program.', 'gone', 404);
  const joins = makeupsToday({ routineId, schedule: d.schedule, dayPlans: d.dayPlans, carryovers: d.carryovers, now }).join;
  return buildSession({ routine, progressions: d.progressions, today: todayPlanFor(d.oneDay, routine.id, now), joins, ...ctx, startedAt });
}

const liveView = async (ws, library, now, sessions) => ({
  startedAt: ws.startedAt, name: ws.routineName, lifts: liftsForWrist(ws, library, await bestsOf(sessions, ws.exercises)),
  minutes: Math.floor((sessionElapsedMs(ws, now.getTime()) || 0) / 60_000), ...(isPaused(ws) ? { paused: true } : {}),
});

export async function buildWristTrain(vaultPath, { now = new Date(), deps = {} } = {}) {
  const { getSessionDraft, lastFinish } = await import('./sessionDraft.js');
  const [d, draft, ended] = await Promise.all([readTrain(vaultPath, now, deps), getSessionDraft(), lastFinish()]);
  const day = dayFor(d, now);
  let plan = null;
  if (day.state === 'planned') {
    const want = day.makeup ? { carryoverId: day.makeup.id } : { routineId: day.routine.id };
    const s = buildFor(d, want, 0, now);
    const lifts = liftsForWrist(s, d.library, await bestsOf(d.sessions, s.exercises));
    plan = { ...want, name: day.makeup ? `${day.makeup.sourceRoutineName} make-up` : day.routine.name, line: planLine(lifts), lifts };
  }
  // an edit of a past workout is the phone's, not a workout in progress
  const ws = draft && !draft.editingSessionId ? draft.workoutSession : null;
  return { at: now.toISOString(), date: d.today, state: day.state, live: ws ? await liveView(ws, d.library, now, d.sessions) : null, plan, next: day.next, done: day.done, ...(ended ? { ended: { startedAt: ended.startedAt, by: ended.by, ticked: ended.ticked, records: await recordsOf(d.sessions, ended.startedAt) } } : {}) };
}

/** Begin from the wrist. The watch names the start time, so a begin kept with no signal is the same workout when it lands. */
export async function beginOnWrist(vaultPath, { routineId = null, carryoverId = null, startedAt }, { now = new Date(), deps = {} } = {}) {
  const at = Number(startedAt);
  if (!Number.isFinite(at) || at > now.getTime() + 5 * 60_000 || at < now.getTime() - 2 * DAY_MS) throw fail('That start time does not make sense.', 'bad_start', 400);
  const { getSessionDraft, saveSessionDraft, lastFinish } = await import('./sessionDraft.js');
  const d = await readTrain(vaultPath, now, deps);
  const cur = (await getSessionDraft());
  const ws = cur?.workoutSession;
  if (ws) {
    // the one he is asking for is already open (begun here, or on the phone)
    const same = carryoverId ? ws.carryoverId === carryoverId : ws.routineId === routineId;
    if (!cur.editingSessionId && (ws.startedAt === at || same)) return { live: await liveView(ws, d.library, now, d.sessions), resumed: true };
    if (cur.editingSessionId || tickedCount(ws) > 0) throw fail(`${ws.routineName} is still open with ${plural(tickedCount(ws), 'set')} logged. Finish it first.`, 'open', 423); // the watch keeps its own copy and asks again
  }
  const end = await lastFinish();
  if (end?.startedAt === at) throw fail('That workout is already saved.', 'ended');
  const session = { ...buildFor(d, { routineId, carryoverId }, at, now), from: 'watch' };
  const r = await saveSessionDraft({ workoutSession: session, capturedAt: now.getTime() });
  if (!r.saved) throw fail('That workout is already saved.', 'ended');
  return { live: await liveView(session, d.library, now, d.sessions) };
}

// SETS THAT ARRIVE AFTER THE FINISH. He lifted with no signal on the watch and tapped
// Finish on the phone: those sets are work he did, so they join the saved workout.
// Only a set the record does not already have; nothing in it is changed.
async function lateSet(vaultPath, { startedAt, exerciseId, set, weight, reps, done, rir, rpe }) {
  const { loadSessions, updateSession } = await import('./workoutSessions.js');
  const saved = (await loadSessions(vaultPath, { limit: 12 })).find((s) => String(s.clientKey || '').endsWith(`-${startedAt}`));
  if (!saved) return null;
  const at = saved.exercises.findIndex((e) => e.exerciseId === exerciseId);
  const have = at < 0 ? 0 : saved.exercises[at].sets.length;
  if (done && weight != null && reps != null && have <= set) {
    const { exercises: library } = await (await import('./exercises.js')).loadExerciseLibrary(vaultPath);
    const row = { weight, reps, done: true, ...(rir != null ? { rir } : {}), ...(rpe != null ? { rpe } : {}) };
    const exercises = at < 0 ? [...saved.exercises, { exerciseId, name: library.find((x) => x.id === exerciseId)?.name || exerciseId, sets: [row] }] : saved.exercises.map((e, i) => (i === at ? { ...e, sets: [...e.sets, row] } : e));
    await updateSession(vaultPath, saved.id, { exercises });
  } else if (done && have > set && (rir != null || rpe != null)) {
    // how it felt, said after the set had already joined: only where the record is blank
    const was = saved.exercises[at].sets[set];
    const add = { ...(rir != null && was.rir == null ? { rir } : {}), ...(rpe != null && !was.rpe ? { rpe } : {}) };
    if (Object.keys(add).length) await updateSession(vaultPath, saved.id, { exercises: saved.exercises.map((e, i) => (i === at ? { ...e, sets: e.sets.map((s, k) => (k === set ? { ...s, ...add } : s)) } : e)) });
  }
  return { live: null, late: true };
}

/** One set, done or taken back. */
export async function setOnWrist(vaultPath, { startedAt, exerciseId, turn = 0, set, weight, reps, left = null, effort = null, done = true, at }, { now = new Date() } = {}) {
  if (typeof exerciseId !== 'string' || !exerciseId) throw fail('Which lift?', 'bad', 400);
  const w = weight == null ? null : Number(weight), r = reps == null ? null : Number(reps);
  if ((w != null && !(w >= 0 && w <= 1000)) || (r != null && !(Number.isInteger(r) && r >= 0 && r <= 3600))) throw fail('Those numbers do not make sense.', 'bad', 400);
  const rir = inRange(left, 0, 6), rpe = inRange(effort, 1, 10);
  if ((left != null && rir == null) || (effort != null && rpe == null)) throw fail('Those numbers do not make sense.', 'bad', 400);
  const when = Math.min(Number(at) || now.getTime(), now.getTime());
  const { editSessionDraft, lastFinish } = await import('./sessionDraft.js');
  const { loadExerciseLibrary } = await import('./exercises.js');
  let other = null;
  const out = await editSessionDraft((ws) => {
    if (ws.startedAt !== Number(startedAt)) { other = ws.routineName; return ws; }
    return applySetOp(ws, { exerciseId, turn: Number(turn) || 0, set, weight: w, reps: r, rir, rpe, done, at: when });
  });
  if (!out || other) {
    const end = await lastFinish();
    const late = await lateSet(vaultPath, { startedAt: Number(startedAt), exerciseId, set: Number(set), weight: w, reps: r, done, rir, rpe });
    if (late) return late;
    throw fail(other ? `${other} is the workout that is open now.` : end?.startedAt === Number(startedAt) ? 'That workout is already saved.' : 'That workout is not open any more.', 'ended');
  }
  const { exercises } = await loadExerciseLibrary(vaultPath);
  return { live: await liveView(out.workoutSession, exercises, now, await (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 60 })) };
}

/** Paused or carried on from the wrist. The phone's clock follows it (mergeWatch). */
export async function pauseOnWrist(vaultPath, { startedAt, paused, at }, { now = new Date() } = {}) {
  if (typeof paused !== 'boolean') throw fail('Pause, or carry on?', 'bad', 400);
  const { editSessionDraft } = await import('./sessionDraft.js');
  const { loadExerciseLibrary } = await import('./exercises.js');
  let other = null;
  const out = await editSessionDraft((ws) => {
    if (ws.startedAt !== Number(startedAt)) { other = ws.routineName; return ws; }
    return applyPauseOp(ws, { paused, at: Math.min(Number(at) || now.getTime(), now.getTime()) });
  });
  if (!out || other) throw fail(other ? `${other} is the workout that is open now.` : 'That workout is not open any more.', 'ended');
  const { exercises } = await loadExerciseLibrary(vaultPath);
  return { live: await liveView(out.workoutSession, exercises, now, await (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 60 })) };
}

/** Finish from the wrist: the same save, records and debrief as the phone's, once per workout whoever taps. */
export async function finishOnWrist(vaultPath, { startedAt, endedAt = null }, { now = new Date(), deps = {} } = {}) {
  const { getSessionDraft, clearSessionDraft, lastFinish } = await import('./sessionDraft.js');
  const { finishSession } = await import('./finishSession.js');
  const draft = await getSessionDraft();
  const ws = draft?.workoutSession;
  if (!ws || ws.startedAt !== Number(startedAt)) {
    const end = await lastFinish();
    if (end?.startedAt === Number(startedAt)) {
      const { loadSessions } = await import('./workoutSessions.js');
      return { saved: true, already: true, name: end.routineName, sets: end.ticked, prs: [], records: await recordsOf(await loadSessions(vaultPath, { limit: 60 }), end.startedAt) };
    }
    throw fail('That workout is not open any more.', 'ended');
  }
  const { payload, missed, joinedClear, carryoverId, ticked } = finishOf(ws);
  if (!ticked) throw fail('Nothing is ticked yet.', 'empty');
  const end = Number(endedAt) || now.getTime();
  const { session, prs } = await (deps.finish || finishSession)(vaultPath, { ...payload, finishedAt: Math.min(end, now.getTime()) });
  // the make-ups it cleared, exactly as the phone clears them
  const co = await import('./workoutCarryover.js');
  if (carryoverId) await co.removeCarryover(carryoverId).catch(() => {});
  for (const j of joinedClear) {
    await co.removeCarryover(j.carryoverId).catch(() => {});
    if (j.left.length) await co.addCarryover({ forDate: j.forDate, sourceRoutineName: j.sourceRoutineName, exercises: j.left, ...(j.sourceRoutineId ? { sourceRoutineId: j.sourceRoutineId } : {}) }).catch(() => {});
  }
  await clearSessionDraft({ reason: 'finished', by: 'watch', sessionId: session.id, missed });
  return { saved: true, name: ws.routineName, sets: ticked, minutes: Math.floor((sessionElapsedMs(ws, end) || 0) / 60_000), prs: (prs || []).filter((p) => p.kind === 'weight').map((p) => ({ name: liftTitles([p.name], 14)[0], weight: shownKg(p.value), reps: p.reps, was: p.previous == null ? null : shownKg(p.previous) })), records: recordsForWrist(prs, ws.exercises), missed: missed.length };
}
