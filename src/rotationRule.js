// WHICH ROUTINES ARE HIS PROGRAM. One rule for Train's tiles and the day
// sheet, so they can never disagree.
//
// 22 Dec 2026: Push A was first in his rotation order but had lost its
// weekday (three days had become Active rest), so the old rule, "shown, or on
// a weekday", dropped it from the sheet he uses to put it back. A routine he
// has placed in his rotation order stays in his program until he hides it.
export function inRotation(r, onAWeekday) {
  if (!r || r.archived) return false;
  if (r.rotation === 'in') return true;
  if (r.rotation === 'out') return false;
  return !!onAWeekday || Number.isFinite(r.rotationRank);
}

// HIS ROTATION, IN HIS ORDER (mockup 145, 22 Dec 2026). The routines that are
// his program by the rule above, ordered as Train's tiles order them: his own
// rank first, then the first weekday that holds it, then where it is stored.
// Shared by Train's tiles and the server's program read (lib/trainProgram.js)
// so the page and the tiles can never number a session differently.
export const WEEK_DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export function rotationOrder(routines = [], schedule = {}) {
  const daysOf = (id) => WEEK_DAYS.filter((d) => schedule?.[d] === id);
  const rank = (r) => (Number.isFinite(r.rotationRank) ? r.rotationRank : Infinity);
  const firstDay = (r) => { const d = daysOf(r.id)[0]; return d ? WEEK_DAYS.indexOf(d) : 99; };
  const storedAt = new Map(routines.map((r, i) => [r.id, i]));
  return routines
    .filter((r) => inRotation(r, daysOf(r.id).length > 0))
    .sort((a, b) => rank(a) - rank(b) || firstDay(a) - firstDay(b) || storedAt.get(a.id) - storedAt.get(b.id))
    .map((r) => ({ routine: r, days: daysOf(r.id) }));
}
