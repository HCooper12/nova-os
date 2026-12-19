// A BREAK IN THE LOG, SAID AS ONE (mockup 143, approved 19 Dec 2026). His
// words: "I just haven't logged since then, which I'm glad you noticed as
// it's something Nova should also recognise and act/respond on." Nine days
// without a log had read as "You're 166 g under today's floor" and "15,470
// left": a missing day treated as a day he ate nothing.
//
// Code decides, from the log's own dates, never a model: a day is logged when
// it holds at least one entry with numbers. The gap is ACTIVE on the third
// day without a log (two whole empty days, today not logged yet). One quiet
// day after a logged one is just a day not logged yet, and nothing changes.
// A break he declared ("Taking a break") holds until the next log, which
// ends it by itself: it is keyed to the last log it was declared over.
//
// Pure: no I/O, no clock. The phone feeds it the raw recent days it already
// holds (st.liveFoodRecent, kept offline too) and today's log; the server
// can feed it the same shapes.

const DAY = 86400000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const RAIL_DAYS = 14;
// the rail's geometry (frame 5): the target line sits 40 px up a 51 px lane
const AT_TARGET = 40;
const LANE = 51;

const noon = (iso) => new Date(`${iso}T12:00:00`);
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (iso, n) => { const d = noon(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const between = (a, b) => Math.round((noon(b) - noon(a)) / DAY);

export const shortDate = (iso) => { const d = noon(iso); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const weekdayOf = (iso) => WEEKDAY[noon(iso).getDay()];

// "23:35" → "11:35 pm"
export function clockWords(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  if (!m || Number(m[1]) > 23) return null;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

const counts = (e) => !!(e && e.macros && Number.isFinite(Number(e.macros.kcal)));
const kcalOf = (entries) => Math.round(entries.filter(counts).reduce((s, e) => s + Number(e.macros.kcal), 0));

/**
 * @param recent   [{ date, entries: [{ time?, macros: { kcal, p, c, f } }] }], any order
 * @param todayLog today's day as the phone holds it ({ date, entries }); wins over recent for today
 * @param today    'YYYY-MM-DD', his local date
 * @param targetOn (date) => that day's calorie target, or null
 * @param brk      the break he declared, { over: 'YYYY-MM-DD', at } (the last log it was declared over)
 */
export function foodGap({ recent = [], todayLog = null, today, targetOn = null, brk = null } = {}) {
  if (!today) return null;
  const byDate = new Map();
  // a day can arrive twice (the slim sync and Log again's full read): the
  // copy holding more logs is the newer one, since past days only gain them
  for (const d of recent || []) {
    if (!d?.date || d.date >= today) continue;
    const es = (d.entries || []).filter(counts);
    if (!byDate.has(d.date) || es.length > byDate.get(d.date).length) byDate.set(d.date, es);
  }
  const todayEntries = ((todayLog && (!todayLog.date || todayLog.date === today)) ? todayLog.entries || [] : (recent || []).find((d) => d?.date === today)?.entries || []).filter(counts);
  const todayLogged = todayEntries.length > 0;

  // the last day before today that holds a log, and its latest time
  const logged = [...byDate.entries()].filter(([, es]) => es.length).map(([date]) => date).sort();
  const lastDate = logged.at(-1) || null;
  const lastTime = lastDate ? byDate.get(lastDate).map((e) => e.time).filter(Boolean).sort().at(-1) || null : null;
  const daysSince = lastDate ? between(lastDate, today) : null;
  const emptyDays = daysSince != null ? daysSince - 1 : null;

  // "Thursday" alone reads as the last one only within six days; past that
  // the weekday is ambiguous, so it carries its date (his yes, 20 Dec 2026)
  const sinceWord = !lastDate ? null : daysSince <= 6 ? weekdayOf(lastDate) : `${weekdayOf(lastDate)} ${shortDate(lastDate)}`;
  const sinceLong = lastDate ? `${weekdayOf(lastDate)} ${shortDate(lastDate)}` : null;
  const lastLabel = lastDate ? `${shortDate(lastDate)}${clockWords(lastTime) ? `, ${clockWords(lastTime)}` : ''}` : null;

  const active = !todayLogged && emptyDays != null && emptyDays >= 2;
  const onBreak = !!(brk && lastDate && brk.over === lastDate && !todayLogged);

  // THE RAIL: fourteen days ending today, each logged day a bar against its
  // own target, each silent day an empty slot
  const first = addDays(today, -(RAIL_DAYS - 1));
  const rail = [];
  for (let i = 0; i < RAIL_DAYS; i++) {
    const date = addDays(first, i);
    const letter = LETTER[noon(date).getDay()];
    if (date === today) { rail.push({ date, letter, state: 'today', kcal: todayLogged ? kcalOf(todayEntries) : null }); continue; }
    const es = byDate.get(date) || [];
    if (!es.length) { rail.push({ date, letter, state: 'none', kcal: null }); continue; }
    const kcal = kcalOf(es);
    const target = targetOn ? Number(targetOn(date)) || null : null;
    const h = target ? Math.min(LANE, Math.max(3, Math.round((kcal / target) * AT_TARGET))) : AT_TARGET;
    rail.push({ date, letter, state: 'logged', kcal, target, h, over: target && kcal > target ? +((kcal - target) / kcal).toFixed(3) : 0 });
  }

  // THE FIRST LOG BACK: today holds a log and the days before it were a gap
  const back = todayLogged && emptyDays != null && emptyDays >= 2 ? { since: sinceLong, emptyDays } : null;

  return {
    today, todayLogged, active, onBreak,
    lastLog: lastDate ? { date: lastDate, time: lastTime, label: lastLabel } : null,
    daysSince, emptyDays, sinceWord, sinceLong,
    rail, railFrom: shortDate(first), railTarget: targetOn ? Number(targetOn(today)) || null : null,
    back,
  };
}

// The week's unlogged days as he would say them: "Mon to Fri", "Wednesday",
// "Mon, Wed and Thu". `days` is calorieWeek's seven.
export function gapDaysWords(days) {
  const idx = (days || []).map((d, i) => (d.state === 'gap' ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return null;
  const name = (i, long) => (long ? WEEKDAY[(i + 1) % 7] : WEEKDAY[(i + 1) % 7].slice(0, 3));
  if (idx.length === 1) return name(idx[0], true);
  const runs = [];
  for (const i of idx) { const r = runs.at(-1); if (r && i === r[1] + 1) r[1] = i; else runs.push([i, i]); }
  if (runs.length === 1) return `${name(runs[0][0])} to ${name(runs[0][1])}`;
  const parts = runs.map(([a, b]) => (a === b ? name(a) : b === a + 1 ? `${name(a)}, ${name(b)}` : `${name(a)} to ${name(b)}`));
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// What the rest of the week still counts: "today", "today and Sunday",
// "today to Sunday". `days` is calorieWeek's seven.
export function restWords(days) {
  const rest = (days || []).filter((d) => d.state === 'today' || d.state === 'future');
  if (!rest.length) return null;
  if (rest.length === 1) return rest[0].state === 'today' ? 'today' : weekdayOf(rest[0].date);
  if (rest.length === 2 && rest[0].state === 'today') return `today and ${weekdayOf(rest[1].date)}`;
  return `${rest[0].state === 'today' ? 'today' : weekdayOf(rest[0].date)} to ${weekdayOf(rest.at(-1).date)}`;
}
