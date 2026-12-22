// WHEN HE ATE, OR ONLY WHEN HE TYPED IT (22 Dec 2026).
//
// A food entry carries the clock time it was LOGGED. For someone who logs each
// meal as it happens that is a meal time. He mostly does not: most days are typed
// in together at the end. Read as meal times, those days told Coach that he ate
// nothing until late afternoon and was missing the hours after training. None of
// it was known.
//
// One rule, shared by every reader that wants to say WHEN he eats
// (lib/foodPatterns.js, lib/fuelCross.js): a day's times count only when they are
// spread the way meals are. Anything else is a log time and says nothing.

const minutes = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

export const MIN_TIMED = 3; // fewer timed entries than this cannot show a day's shape
export const TOGETHER_MIN = 10; // two entries this close were typed in one go
export const MIN_SPREAD = 240; // first to last, or it was one sitting

/** Are these entries' times when he ate? Pure. */
export function timesAreMeals(entries = []) {
  const t = entries.map((e) => minutes(e.time)).filter((x) => x != null).sort((a, b) => a - b);
  if (t.length < MIN_TIMED) return false;
  if (t[t.length - 1] - t[0] < MIN_SPREAD) return false;
  const together = t.slice(1).filter((x, i) => x - t[i] <= TOGETHER_MIN).length;
  return together / (t.length - 1) <= 1 / 3;
}
