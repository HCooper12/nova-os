// IS TODAY A TRAINING DAY (23 Dec 2026, mockup 147)? The rotation needs it to
// know which meals today holds, and it is asked on every read of the rotation,
// so it reads only what answers it: the week plan, today's own plan, a make-up
// set for today, and the newest sessions. The rule itself is onePlan's dayKinds,
// so Fuel and the plan Chef and Coach share can never call one day two things.
//
// Null when it cannot be known (no program, or a record that would not read):
// a guess here would hide a meal from him.

import { localDateISO } from './localDate.js';

export async function todayKind(vaultPath, { now = new Date(), deps = {} } = {}) {
  const today = localDateISO(now);
  try {
    const [{ loadRoutines }, { loadSessions }, { makeupFor }, { listDayPlans }, { dayKinds }] = await Promise.all([
      import('./workouts.js'), import('./workoutSessions.js'), import('./makeupDay.js'), import('./extraWorkouts.js'), import('./onePlan.js'),
    ]);
    const { routines = [], schedule = {} } = await (deps.routines || (() => loadRoutines(vaultPath, [])))();
    if (!routines.length) return null;
    const [sessions, makeup, dayPlans] = await Promise.all([
      (deps.sessions || (() => loadSessions(vaultPath, { limit: 8 })))(),
      (deps.makeup || (() => makeupFor(today)))(),
      (deps.dayPlans || (() => listDayPlans({ from: today, to: today })))(),
    ]);
    const makeups = makeup ? [{ date: today, routineId: makeup.sourceRoutineId || null, name: `${makeup.sourceRoutineName || 'A session'} make-up`, sets: null }] : [];
    const [day] = dayKinds({ today, days: 1, schedule, routines, sessions, makeups, dayPlans });
    return { date: today, kind: day.kind, state: day.state, session: day.session ? { id: day.session.id, name: day.session.name } : null };
  } catch { return null; }
}
