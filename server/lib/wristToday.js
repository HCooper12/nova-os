import { buildWidgetToday } from './widgetToday.js';
import { addEntry, removeEntry, removeEntryOn, getDay, loadRecentDays } from './foodLog.js';
import { recordDaySnapshot } from './nutritionSnapshot.js';
import { localDateISO } from './localDate.js';
// ONE implementation of "what he usually eats now": the phone's own folding
// (src/relogFacts.js is pure, and the server already imports from ../../src).
import { buildRelog, usualNow, logPayload, RAIL_MAX } from '../../src/relogFacts.js';

// THE WRIST'S DAY: the widget's small today read plus the foods he usually
// logs around now, and a one-tap log with its undo. Deterministic, no model.
// A value that is not known is null, never 0.

const USUALS_MAX = 6;
const HISTORY_DAYS = 90; // what the phone loads (GET /food-log/recent default)

const fail = (message, code) => Object.assign(new Error(message), { code });

// the lean shape GET /food-log/recent hands the phone
const lean = (days) => (days || []).map((d) => ({
  date: d.date,
  entries: (d.entries || []).filter((e) => e?.name && e.macros).map((e) => ({
    id: e.id, name: e.name, ...(e.time ? { time: e.time } : {}), ...(e.source ? { source: e.source } : {}),
    macros: { p: e.macros.p, c: e.macros.c, f: e.macros.f, kcal: e.macros.kcal },
  })),
}));

/** The foods he usually logs within an hour of `now`, on at least two
 *  different days (relogFacts.usualNow). Same order as the phone's rail:
 *  newest first, from the first RAIL_MAX foods. Foods already logged today are
 *  NOT hidden: the phone's rail keeps them (it shows "Today 12:10"), so does
 *  this. Rotation dishes are left out, as the phone leaves them out: they are
 *  the planned meals drawn above these rows.
 *  days: [{ date, entries:[{ id, name, time?, macros }] }]  -> at most 6 */
const asUsual = (f, times = 1) => {
  // times scales the amount he last logged; at 1 this is byte-identical to the
  // plain one-tap log (logPayload returns that entry's own macros)
  const pl = logPayload(f, f.last.amount * times);
  return { key: f.key, name: pl.name, macros: pl.macros, count: f.count, lastDate: f.last.date };
};

export function usualsFor({ days = [], now = new Date(), rotationNames = [] } = {}) {
  const R = buildRelog({ days, rotationNames, now });
  return R.foods.slice(0, RAIL_MAX)
    .filter((f) => usualNow(f, now))
    .slice(0, USUALS_MAX)
    .map((f) => asUsual(f)); // not .map(asUsual): the index would arrive as `times`
}

/** One food by its key, whatever the hour. The watch shows a list read a
 *  moment ago; a tap that lands after the hour window has moved on must still
 *  log the row he tapped, so the lookup is not narrowed to "usual right now". */
export function foodByKey({ days = [], now = new Date(), key, times = 1 } = {}) {
  const f = buildRelog({ days, rotationNames: [], now }).foods.find((x) => x.key === key);
  return f ? asUsual(f, times) : null;
}

// the planned meals sit above them on the watch, so they are not offered twice
async function usualsNow(now, meals) {
  const rotationNames = (meals || []).flatMap((m) => [m.name, ...(m.options || []).map((o) => o.name)]).filter(Boolean);
  return usualsFor({ days: lean(await loadRecentDays(HISTORY_DAYS)), now, rotationNames });
}

export async function buildWristToday(vaultPath, { now = new Date() } = {}) {
  const { wristMeals } = await import('./wristMeals.js');
  // null when they could not be read: the watch then says so, never "no meals"
  const [day, meals] = await Promise.all([buildWidgetToday(vaultPath, { now }), wristMeals(vaultPath).catch(() => null)]);
  const base = { ...day, meals };
  try {
    return { ...base, usuals: await usualsNow(now, meals) };
  } catch (err) {
    return { ...base, usuals: null, usualsError: err.message };
  }
}

/** The last seven days of steps with his goal. A day with no reading is null, never 0. Pure. */
export function stepWeek(days, goal, now = new Date()) {
  return { goal: goal ?? null, days: Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i, 12);
    const date = localDateISO(d), n = days.find((x) => x?.date === date)?.steps;
    return { date, letter: 'SMTWTFS'[d.getDay()], steps: typeof n === 'number' && Number.isFinite(n) ? n : null, ...(i === 6 ? { today: true } : {}) };
  }) };
}
export async function buildWristSteps({ now = new Date() } = {}) {
  const { loadRecentDays: healthDays } = await import('./healthData.js');
  const t = await buildWidgetToday(process.env.VAULT_PATH, { now });
  return stepWeek(await healthDays(10), t.steps.goal, now);
}

async function totals(vaultPath) {
  const w = await buildWidgetToday(vaultPath);
  return { protein: w.protein, kcal: w.kcal };
}

export async function logUsual(vaultPath, key, { now = new Date(), times = 1 } = {}) {
  const usual = foodByKey({ days: lean(await loadRecentDays(HISTORY_DAYS)), now, key, times });
  if (!usual) throw fail('That food is no longer in your recent log.', 'unknown_usual');
  const before = new Set((await getDay()).entries.map((e) => e.id));
  // the same call POST /food-log makes, with the payload the phone's Log again
  // sends (name + macros; the lean history carries no item lines to send)
  const day = await addEntry({ name: usual.name, macros: usual.macros, source: 'watch' });
  recordDaySnapshot(vaultPath, day.date).catch(() => {});
  const added = day.entries.find((e) => !before.has(e.id)) || day.entries.at(-1);
  return {
    entry: { id: added.id, name: added.name, macros: added.macros },
    date: day.date,
    ...(await totals(vaultPath)),
  };
}

export async function undoUsual(vaultPath, id, { date } = {}) {
  const day = await getDay(date); // today when no date; refuses a bad or future date
  if (!day.entries.some((e) => e.id === id)) throw fail('That entry is not in the log.', 'not_found');
  if (date) await removeEntryOn(day.date, id); else await removeEntry(id);
  recordDaySnapshot(vaultPath, day.date).catch(() => {});
  return { removed: true, date: day.date, ...(await totals(vaultPath)) };
}

/** The entry as the watch is told about it, plus the day's running totals. */
export async function logWatchEntry(vaultPath, entryInput) {
  const before = new Set((await getDay()).entries.map((e) => e.id));
  const day = await addEntry({ ...entryInput, source: 'watch' });
  recordDaySnapshot(vaultPath, day.date).catch(() => {});
  const added = day.entries.find((e) => !before.has(e.id)) || day.entries.at(-1);
  return {
    entry: { id: added.id, name: added.name, macros: added.macros },
    date: day.date,
    ...(await totals(vaultPath)),
  };
}
