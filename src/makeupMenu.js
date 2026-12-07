// HOLD A MAKE-UP (his ask, 8 Dec 2026): the rules behind the long-press menu
// on a make-up in the week (App.openMakeupMenu). Pure; tested in
// server/test/makeupMenu.test.js.

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Two make-ups of the same routine (by id when both have one, else by name,
 *  as the server's sameRoutine does). */
export function sameRoutine(a, b) {
  if (a?.sourceRoutineId && b?.sourceRoutineId) return a.sourceRoutineId === b.sourceRoutineId;
  return String(a?.sourceRoutineName || '').toLowerCase() === String(b?.sourceRoutineName || '').toLowerCase();
}

/** The days it can move to: today and the next six, never its own date, and
 *  never a day that already holds this routine's make-up (the server would
 *  merge the two, and Undo could not split them). */
export function moveDays(c, carryovers = [], now = new Date()) {
  const taken = new Set(carryovers.filter((x) => x.id !== c.id && sameRoutine(x, c)).map((x) => x.forDate));
  const out = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    const at = isoOf(d);
    if (at === c.forDate || taken.has(at)) continue;
    out.push({ at, word: i === 0 ? 'today' : i === 1 ? 'tomorrow' : new Intl.DateTimeFormat('en-GB', { weekday: 'long' }).format(d) });
  }
  return out;
}

/** A make-up DAY moved onto a day with a workout becomes the make-up that
 *  joins it, never a replacement for the workout (the day sheet's rule,
 *  mockup 128). */
export function demotesOn(c, holds) {
  return c?.plannedAs === 'day' && !!holds?.workout;
}

/** The make-up as the store takes it again (Undo of a remove, or of a
 *  demotion: adding it back restates its plannedAs). */
export function makeupBody(c) {
  return {
    forDate: c.forDate, sourceRoutineName: c.sourceRoutineName, exercises: c.exercises,
    ...(c.sourceRoutineId ? { sourceRoutineId: c.sourceRoutineId } : {}),
    ...(c.plannedAs ? { plannedAs: c.plannedAs, sourceDate: c.sourceDate || null } : {}),
  };
}

/** The menu's title: the make-up and its size, in the house's caps. */
export function makeupTitle(c) {
  const n = (c?.exercises || []).length;
  return `${c?.sourceRoutineName || ''} make-up · ${n} lift${n === 1 ? '' : 's'}`.toUpperCase();
}
