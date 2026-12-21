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
