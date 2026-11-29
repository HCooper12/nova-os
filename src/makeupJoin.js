// A MAKE-UP BESIDE A WORKOUT (mockup 128, his answers 29 Nov 2026).
//
// His report: "I can't schedule and act upon make up sessions ... if I have a
// workout planned as well as a makeup session to do (it only allows me to do
// one or the other)". His pick for how the two share a day: a make-up of one
// to three lifts JOINS the day's session at the end (one Begin, and saving it
// clears the make-up); four or more run as their own session after it, the
// two-a-day way. "Keep it separate" holds a small one apart too.
//
// One rule, read by the hero, the week, the session, the day sheet and every
// agent (server/lib/workoutCarryover.js), so no two can tell him different
// stories about the same day.

export const JOIN_MAX = 3;

// Does this carry-over join a workout's session? A make-up DAY (plannedAs
// 'day') is the day's whole plan, never an add-on.
export function joinsSession(c) {
  if (!c || c.plannedAs === 'day' || c.separate) return false;
  const n = (c.exercises || []).length;
  return n > 0 && n <= JOIN_MAX;
}

const lifts = (n) => `${n} lift${n === 1 ? '' : 's'}`;

// The day as one line: "Legs A, plus 1 lift from Push B". `workout` is the one
// workout the date holds; with none (or a two-workout day) there is nothing
// to join and the make-ups are their own sessions.
export function dayLine(workout, carryovers = []) {
  const due = carryovers.filter((c) => c && c.plannedAs !== 'day' && (c.exercises || []).length);
  if (!workout) return null;
  const joined = due.filter(joinsSession);
  const after = due.filter((c) => !joinsSession(c));
  let s = workout;
  if (joined.length) s += `, plus ${joined.map((c, i) => `${i ? (c.exercises.length) : lifts(c.exercises.length)} from ${c.sourceRoutineName}`).join(' and ')}`;
  if (after.length) s += `, then ${after.map((c) => `the ${c.sourceRoutineName} make-up`).join(' and ')}`;
  return s;
}

const WEEKDAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// WHAT TODAY HOLDS, for one routine: the make-ups that join it, and the ones
// that run on their own after it. Only today's one workout takes a joiner: a
// two-workout date, any other routine, or another day has nothing to join.
export function makeupsToday({ routineId, schedule = {}, dayPlans = [], carryovers = [], now = new Date() }) {
  const today = isoOf(now);
  const due = carryovers.filter((c) => c && c.forDate === today && c.plannedAs !== 'day' && (c.exercises || []).length);
  const double = dayPlans.some((p) => p.date === today && (p.routineIds || []).length >= 2);
  const single = !double && !!routineId && schedule[WEEKDAY[now.getDay()]] === routineId;
  return {
    join: single ? due.filter(joinsSession) : [],
    after: single ? due.filter((c) => !joinsSession(c)) : due,
  };
}
