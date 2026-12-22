// HOW A SESSION IS BUILT, AND WHAT A FINISH SAVES (23 Dec 2026, mockup 149). The
// watch can begin, log and finish a workout, so these two rules can no longer
// live inside the phone's page: a session begun on his wrist must open with the
// same lifts, the same prefill and the same key as one begun on the phone, or
// the two would file two workouts. Moved here from App.jsx, unchanged. Pure.

import { fitSets, applyDrops } from './fitSets.js';
import { applyTrainToday } from './trainToday.js';

/** A routine's lifts as a fresh session's: last time's sets, nudged by what Coach has earned for them. */
export function sessionExercises(routine, progressions = {}) {
  return (routine?.exercises || []).map((e) => {
    // never done under this name: its grip/width variant's last sets
    // (server startSets, labelled startFrom), else the honest empty default
    const base = e.lastSets?.length ? e.lastSets : e.startSets?.length ? e.startSets : null;
    let sets = fitSets(base, e.targetSets)?.map((s) => ({ weight: s.weight, reps: s.reps, done: false }))
      || Array.from({ length: e.targetSets }, () => ({ weight: 0, reps: e.targetRepsLow, done: false }));
    // Coach progression: earned suggestions nudge the PREFILL only — what
    // gets logged is whatever actually happens on the floor.
    const coach = progressions[`${routine.id}:${e.exerciseId}`] || null;
    // a 'quality' prescription deliberately changes NO number — the whole
    // point is the same weight done better, so the prefill is left alone
    if (coach && coach.kind !== 'quality') {
      sets = sets.map((s) => coach.kind === 'weight'
        ? { ...s, weight: Math.round((Number(s.weight) + coach.delta) * 10) / 10 }
        : { ...s, reps: Number(s.reps) + coach.delta });
    }
    // DROP SETS: the routine's last n sets are drops, stepping down from the
    // top set (src/fitSets.js); Coach's weight nudge moves the top, so the
    // drops are re-derived from it rather than kept
    if (e.dropSets) sets = applyDrops(sets, e.dropSets, { keepRecorded: coach && coach.kind === 'weight' ? 0 : (base ? base.length : 0) });
    return { exerciseId: e.exerciseId, name: e.name, muscleGroup: e.muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh, ...(e.dropSets ? { dropSets: e.dropSets } : {}), coach,
      // last time's truth rides along — with a coach-nudged prefill the
      // comparison is otherwise invisible mid-session
      last: e.lastSets && e.lastSets.length ? { date: e.lastDate || null, sets: e.lastSets.map((s) => ({ weight: s.weight, reps: s.reps })) } : null,
      focusNote: e.tune?.focus || null,
      cues: e.cues || null,
      startFrom: !e.lastSets?.length && e.startSets?.length ? e.startFrom || null : null,
      sets };
  });
}

/** A make-up's lifts, prefilled from wherever each was last done. */
export function carryoverLifts(carryover, { routines = [], library = [] } = {}) {
  const lastSetsFor = (exId) => {
    for (const r of routines) { const e = r.exercises.find((x) => x.exerciseId === exId); if (e?.lastSets?.length) return e.lastSets; }
    for (const r of routines) { const e = r.exercises.find((x) => x.exerciseId === exId); if (e?.startSets?.length) return e.startSets; }
    return null;
  };
  return carryover.exercises.map((e) => {
    const last = lastSetsFor(e.exerciseId);
    const sets = last && last.length
      ? last.map((s) => ({ weight: s.weight, reps: s.reps, done: false }))
      : Array.from({ length: e.targetSets }, () => ({ weight: 0, reps: e.targetRepsLow || 0, done: false }));
    // a carry-over row keeps no muscle of its own; the library's is the truth
    const muscleGroup = e.muscleGroup || library.find((x) => x.id === e.exerciseId)?.muscleGroup || '';
    return { exerciseId: e.exerciseId, name: e.name, muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh, coach: null,
      last: last && last.length ? { date: null, sets: last.map((s) => ({ weight: s.weight, reps: s.reps })) } : null,
      sets };
  });
}

/** The whole session: the routine, today's one-day changes, and the make-ups that join its end. */
export function buildSession({ routine, progressions = {}, today = null, joins = [], routines = [], library = [], startedAt = Date.now() }) {
  const exercises = [...applyTrainToday(sessionExercises(routine, progressions), today),
    ...joins.flatMap((c) => carryoverLifts(c, { routines, library }).map((x) => ({ ...x, joinedFrom: { carryoverId: c.id, routineName: c.sourceRoutineName } })))];
  return { routineId: routine.id, routineName: routine.name, exercises, startedAt, ...(today ? { todayPlan: true } : {}),
    // the make-ups riding at the end: saving clears each one he did
    ...(joins.length ? { joined: joins.map((c) => ({ carryoverId: c.id, sourceRoutineName: c.sourceRoutineName, sourceRoutineId: c.sourceRoutineId || null, forDate: c.forDate, plannedAs: c.plannedAs || null, exercises: c.exercises })) } : {}) };
}

/** A make-up run on its own. */
export function buildCarryoverSession(carryover, { routines = [], library = [], startedAt = Date.now() } = {}) {
  // sourceRoutineName is the UNDERLYING routine, so a second push-forward names
  // the routine and not the display title ("Push — makeup — makeup" was breaking
  // the one-row-per-date-and-routine match in workoutCarryover.js)
  return { routineId: 'carryover', startedAt, routineName: `${carryover.sourceRoutineName} — makeup`, sourceRoutineName: carryover.sourceRoutineName, sourceRoutineId: carryover.sourceRoutineId || null, carryoverId: carryover.id, exercises: carryoverLifts(carryover, { routines, library }) };
}

/**
 * What a finish saves: only ticked sets are history (an exercise with nothing
 * ticked was skipped and must not appear in the record at all), what was left
 * undone, and the make-ups it clears. Null exercises means nothing was ticked.
 */
export function finishOf(session, { cutShort = null } = {}) {
  const exercises = (session?.exercises || [])
    .filter((e) => !e.skipped) // dropped for today — never enters history
    .map((e) => ({
      exerciseId: e.exerciseId,
      name: e.name,
      // EVERY cockpit field rides the save — rir/setType/note/anomaly/pain
      // were being captured on screen and silently dropped here (20 Aug)
      sets: e.sets.filter((s) => s.done).map((s) => ({
        weight: Number(s.weight) || 0, reps: Number(s.reps) || 0,
        rpe: s.rpe ? Number(s.rpe) : undefined, done: true,
        ...(s.rir !== '' && s.rir != null ? { rir: Number(s.rir) } : {}),
        ...(s.setType && s.setType !== 'working' ? { setType: s.setType } : {}),
      })),
      ...(e.note ? { note: e.note } : {}),
      ...(e.anomaly ? { anomaly: true } : {}),
      ...(e.pain ? { pain: e.pain } : {}),
    }))
    .filter((e) => e.sets.length);
  // exercises with nothing ticked are "missed" — offer to push them to a day
  // (a joined make-up's untouched lifts are already owed on their own row)
  const missed = (session?.exercises || [])
    .filter((e) => !e.joinedFrom && !e.sets.some((s) => s.done))
    .map((e) => ({ exerciseId: e.exerciseId, name: e.name, muscleGroup: e.muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh }));
  // THE MAKE-UPS THAT RODE AT THE END (mockup 128): each one he did any of
  // is cleared, and what he left of it stays owed on the same day
  const joinedClear = (session?.joined || []).map((j) => {
    const mine = session.exercises.filter((e) => e.joinedFrom?.carryoverId === j.carryoverId);
    const did = new Set(mine.filter((e) => e.sets.some((x) => x.done)).map((e) => e.exerciseId));
    if (!did.size) return null;
    return { ...j, left: (j.exercises || []).filter((e) => !did.has(e.exerciseId)) };
  }).filter(Boolean);
  const payload = { routineId: session?.routineId, routineName: session?.routineName, exercises,
    // The key is the SESSION's, not the tap's or the device's: a double tap, a
    // retry, or a finish on both the phone and the watch sends the same key, and
    // the server files the workout once (the 14 Oct Pull went through twice).
    clientKey: session?.clientKey || `session-${session?.routineId}-${session?.startedAt || Date.now()}`,
    // the finishing-early reason rides the record so the Coach can notice the pattern
    ...(cutShort ? { cutShort } : {}),
    // a quick session's WHY (Coach's one-line rationale) is part of its record
    ...(session?.rationale ? { rationale: session.rationale } : {}),
    // a make-up names the routine it finished, so the day stays made up
    // after the carry-over row is gone (his report, 26 Sep)
    ...(session?.routineId === 'carryover' && session.sourceRoutineName ? { sourceRoutineName: session.sourceRoutineName, ...(session.sourceRoutineId ? { sourceRoutineId: session.sourceRoutineId } : {}) } : {}) };
  return { payload, missed, joinedClear, carryoverId: session?.carryoverId || null, ticked: exercises.reduce((n, e) => n + e.sets.length, 0) };
}
