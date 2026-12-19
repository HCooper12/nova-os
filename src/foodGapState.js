// THE GAP, READ FROM WHAT THE APP HOLDS (mockup 143). One reading, so Home's
// card, the protein nudges that stand down, Fuel's plate and the first-log-
// back receipt can never disagree about whether he has logged. Pure over
// plain state; src/foodGap.js does the deciding.
import { foodGap } from './foodGap.js';

const counts = (e) => !!(e && e.macros && Number.isFinite(Number(e.macros.kcal)));

// Today's food as the app knows it: the log's own entries, and a rotation
// dish ticked eaten that the log does not carry yet (the tick writes its
// entry on the Mac, so for a moment, or offline, only the tick knows).
export function todayFood({ log = null, rotation = null, today }) {
  const entries = (log && (!log.date || log.date === today) ? log.entries || [] : []).filter(counts);
  const inLog = new Set(entries.filter((e) => e.source === 'rotation').map((e) => `${e.slot}|${e.recipeId || ''}`));
  const ticked = [];
  for (const [slot, dishes] of Object.entries(rotation?.options || {})) {
    for (const d of dishes || []) {
      if (!d?.eaten || inLog.has(`${slot}|${d.id}`) || (d.focus && inLog.has(`${slot}|`))) continue;
      ticked.push({ slot, recipeId: d.id, name: d.name || 'A rotation meal', macros: d.macros || null });
    }
  }
  return { entries, ticked, logged: entries.length > 0 || ticked.length > 0 };
}

// `st` is App's state. Null until the app knows anything about the log, so
// a cold start never claims a gap it has not read.
export function gapFromState(st, today, { targetKcal = null } = {}) {
  if (!st || (!st.liveFoodLog && !st.liveFoodDays)) return null;
  const tf = todayFood({ log: st.liveFoodLog, rotation: st.liveRotation, today });
  const own = new Map((st.liveFoodDays || []).filter((d) => Number(d.targetKcal) > 0).map((d) => [d.date, Number(d.targetKcal)]));
  return foodGap({
    recent: [...(st.liveFoodDays || []), ...(st.liveFoodRecent || [])],
    todayLog: { date: today, entries: [...tf.entries, ...tf.ticked.map((t) => ({ macros: { kcal: Number(t.macros?.kcal) || 0 } }))] },
    today,
    targetOn: (d) => own.get(d) ?? targetKcal,
    brk: st.liveFuelBreak || null,
  });
}

// What came first today, for the first-log-back receipt and its Undo.
export function firstFoodToday(tf) {
  if (tf.entries.length) return { kind: 'entry', entry: tf.entries[0], name: tf.entries[0].name || 'That meal' };
  if (tf.ticked.length) return { kind: 'rotation', ...tf.ticked[0] };
  return null;
}
