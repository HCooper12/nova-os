// DAY SENSE: what kind of day it is, read from what is real.
//
// HIS ASK, 25 Dec 2026. "CHRISTMAS!!" sat on his calendar as an all-day entry
// and the hello never knew. The greeting found occasions with a word list
// (morningShow.js LEISURE_HINTS: "party", "day off", "holiday"), the list had
// no "christmas" in it, and no list can hold every day a person marks. His
// words: Nova should have "a mind of its own that I don't have to directly
// program".
//
// So the split moves. Code still supplies the FACT: the entries below are read
// from his calendar and passed on as he wrote them, never invented. Whether
// one of them is an occasion, and what word fits it, is judged by the model
// that greets him (claudeCode.js buildGreetingPrompt, `occasion`).
//
// This is the first piece of the day sense in design/OWN-ACCORD-PLAN.md.
// Today it holds only the calendar's all-day entries; the plan adds public
// holidays, his own dates, his milestones and the shape of an ordinary day.

/** True for an all-day entry. The calendar reader now sets a real `allDay`
 *  flag on every event, and that flag decides. An event built before the flag
 *  existed (a cached payload, an older test fixture) has no `allDay` at all, so
 *  for those only, an entry at 00:00 still counts as all day. A timed event
 *  that starts at midnight carries `allDay: false` and is timed. */
export const isAllDay = (e) => !!e && (e.allDay === true || (e.allDay === undefined && e.time === '00:00'));

/** How many entries the greeting is shown. More than this and the fact says
 *  how many were left out, never a silent cut. */
export const ALL_DAY_SHOWN = 4;
const LABEL_MAX = 80;

// the fact wraps each label in double quotes, so a label keeps none of its own
export const cleanLabel = (l) => String(l ?? '').replace(/["“”]/g, "'").replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX);
// one entry per thing: "CHRISTMAS!!" and "Christmas" are the same day. A label
// that is only a picture (a cake, a tree) has no letters to compare, so it is
// compared as written.
export const normLabel = (l) => String(l ?? '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim() || String(l ?? '').trim();

/** Today's all-day entries as he wrote them, each once, in calendar order.
 *  `skip` is an event another fact already names (the leisure line), so one
 *  entry is never put to the greeting twice. */
export function allDayEntries(events, { skip = null } = {}) {
  const seen = new Set(skip?.label ? [normLabel(skip.label)] : []);
  const out = [];
  for (const e of events || []) {
    if (!isAllDay(e)) continue;
    const label = cleanLabel(e.label);
    const key = normLabel(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

/** The fact the greeting is handed, or null when nothing marks the day. Two
 *  sources: what the date itself is (`dateFacts`: a public holiday or a widely
 *  marked day, from publicHolidays.js) and his own all-day entries. A fact
 *  only: what to do with it is the prompt's rule, so the same line can feed
 *  any agent that should know what today is. Boxing Day 2026 had no calendar
 *  entry at all, and the hello that night did not know the day. */
export function occasionFact(events, { skip = null, dateFacts = [] } = {}) {
  const labels = allDayEntries(events, { skip });
  const days = (dateFacts || []).filter((s) => s && cleanLabel(s.label));
  if (!labels.length && !days.length) return null;
  const parts = [];
  if (days.length) {
    const said = days.map((s) => (s.kind === 'public-holiday' ? `a public holiday in Victoria, "${cleanLabel(s.label)}"` : `widely marked, "${cleanLabel(s.label)}"`));
    parts.push(`What today is, from the calendar of dates: ${said.join('; ')}.`);
  }
  if (labels.length) {
    const shown = labels.slice(0, ALL_DAY_SHOWN);
    const more = labels.length - shown.length;
    const list = shown.map((l) => `"${l}"`).join(', ') + (more > 0 ? `, and ${more} more not listed here` : '');
    parts.push(`All-day entries on his calendar today, as he wrote them: ${list}.`);
  }
  return { labels: [...days.map((s) => cleanLabel(s.label)), ...labels], text: parts.join(' ') };
}

// WHICH HELLO CARRIED THE DAY. The entries are offered to the greeting until
// one hello that carried them has been DELIVERED; after that the day has been
// put to him once, and a later hello today stays ordinary (a person says
// "Merry Christmas" at the door, not at every return). The offer is noted when
// a greeting starts and written to brief-state when the client reports the
// words landed: the same on-delivery rule as the greeted stamp.
//
// Every greeting that starts either notes its offer or clears the last one, so
// a delivery always meets the offer of the greeting it belongs to, however
// late it lands (his phone can sleep on a hello and finish it an hour on).
// Held in memory on purpose: a reload between the start and the delivery
// loses the greeting job too, and the day is simply offered to the next hello.
export function makeOccasionOffer() {
  let offer = null;
  return {
    /** a greeting carrying these entries has just started */
    note(day, labels) { offer = { day, labels: [...(labels || [])] }; },
    /** the offer a delivery belongs to: taken once, and only on its own day */
    take(day) {
      const o = offer;
      offer = null;
      return o && o.day === day ? { labels: o.labels } : null;
    },
    /** the greeting that just started carried no entries */
    clear() { offer = null; },
  };
}

// ---------------------------------------------------------------------------
// THE READING: one date's facts from every source, in one shape.
//
// Every signal is { id, kind, label, source, date }. Code only supplies facts.
// A source that cannot be read is named in `sources`, so a refused calendar
// never looks like an empty one. Nothing here writes anything.
// No static imports in this file: each source is loaded when it is needed.

export const AHEAD_DAYS = 21;
export const RECENT_DAYS = 3;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad2 = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

function validDate(dateISO) {
  if (!DAY_RE.test(String(dateISO))) return false;
  const [y, m, d] = dateISO.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}

/** The date `n` days from `dateISO` (negative for before), as YYYY-MM-DD. */
export function addDaysISO(dateISO, n) {
  const [y, m, d] = dateISO.split('-').map(Number);
  return isoOf(new Date(y, m - 1, d + n));
}

// one date's all-day entries as signals, each label once
function calendarSignalsFor(events, date) {
  const seen = new Set();
  const out = [];
  for (const e of events || []) {
    if (!isAllDay(e)) continue;
    const label = cleanLabel(e.label);
    const key = normLabel(label);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const sig = { id: `cal:allday:${e.id}`, kind: 'calendar-all-day', label, source: 'his calendar', date, calendar: e.calendar ?? null, recurring: !!e.recurring };
    if (e.spanDay != null) sig.spanDay = e.spanDay;
    if (e.spanDays != null) sig.spanDays = e.spanDays;
    out.push(sig);
  }
  return out;
}

function uniqueById(list) {
  const seen = new Set();
  return list.filter((s) => (seen.has(s.id) ? false : (seen.add(s.id), true)));
}

/** One date's facts from every source, with an honest note on any source that could not be read. */
export async function buildReading(vaultPath, dateISO, { now = new Date() } = {}) {
  if (!validDate(dateISO)) throw new Error('date must be a real day written YYYY-MM-DD');
  const sources = { dates: 'ok', calendar: 'ok', series: {}, presence: 'ok' };
  const aheadDates = Array.from({ length: AHEAD_DAYS }, (_, i) => addDaysISO(dateISO, i + 1));
  const recentDates = Array.from({ length: RECENT_DAYS }, (_, i) => addDaysISO(dateISO, i - RECENT_DAYS)); // oldest first

  // the date itself
  let holidays = [];
  const holidaysAhead = {};
  try {
    const { dateSignals } = await import('./publicHolidays.js');
    holidays = dateSignals(dateISO);
    for (const d of aheadDates) holidaysAhead[d] = dateSignals(d);
  } catch { holidays = []; }

  // the calendar: one range read for the date and the days ahead
  const calByDate = {};
  try {
    const { fetchEventsForRange, rangeReadHealth } = await import('./calendar.js');
    const [y, m, d] = dateISO.split('-').map(Number);
    const from = new Date(y, m - 1, d, 12, 0, 0);
    const events = await fetchEventsForRange(AHEAD_DAYS + 1, from);
    for (const e of events || []) {
      if (typeof e?.date !== 'string' || !DAY_RE.test(e.date)) continue;
      (calByDate[e.date] ||= []).push(e);
    }
    // one calendar refused while the others answered: the day may be missing
    // something of his, and the reading says so instead of looking complete
    const skipped = rangeReadHealth(AHEAD_DAYS + 1, from).skipped;
    if (skipped.length) { sources.calendar = 'partial'; sources.calendarSkipped = skipped; }
  } catch {
    sources.calendar = 'unreadable';
  }

  // milestones
  let milestones = {};
  try {
    const { milestoneSignalsForDates } = await import('./seriesRegistry.js');
    const r = await milestoneSignalsForDates(vaultPath, [dateISO, ...recentDates]);
    milestones = r.byDate;
    sources.series = r.sources;
  } catch { /* the series stay unnamed; nothing to say */ }

  // presence
  const presence = {};
  try {
    const { presenceSignals } = await import('./presence.js');
    for (const d of [dateISO, ...recentDates]) presence[d] = await presenceSignals(d);
  } catch { sources.presence = 'unreadable'; }

  const marked = (list, kind) => list.filter((s) => s.kind === kind);
  const signals = uniqueById([
    ...marked(holidays, 'public-holiday'),
    ...marked(holidays, 'marked-day'),
    ...calendarSignalsFor(calByDate[dateISO], dateISO),
    ...(milestones[dateISO] || []),
    ...(presence[dateISO] || []),
  ]);

  const recent = uniqueById(recentDates.flatMap((d) => [...(milestones[d] || []), ...(presence[d] || [])]));

  const ahead = [];
  aheadDates.forEach((d, i) => {
    const list = [
      ...marked(holidaysAhead[d] || [], 'public-holiday'),
      ...marked(holidaysAhead[d] || [], 'marked-day'),
      ...calendarSignalsFor(calByDate[d], d),
    ];
    for (const s of list) ahead.push({ ...s, inDays: i + 1 });
  });

  return { date: dateISO, builtAt: now.toISOString(), signals, recent, ahead, sources };
}

// ---- a small in-memory cache ----
const CACHE_MAX = 40;
const OK_TTL_MS = 5 * 60 * 1000;
const UNREADABLE_TTL_MS = 30 * 1000;
const cache = new Map();

export function clearReadingCache() { cache.clear(); }

export async function getReading(vaultPath, dateISO, { now = new Date(), fresh = false } = {}) {
  const key = `${vaultPath}|${dateISO}`;
  const t = now.getTime();
  const hit = cache.get(key);
  if (!fresh && hit && t - hit.at >= 0 && t - hit.at < hit.ttl) return structuredClone(hit.reading);
  const reading = await buildReading(vaultPath, dateISO, { now });
  const ttl = reading.sources.calendar === 'ok' ? OK_TTL_MS : UNREADABLE_TTL_MS;
  cache.delete(key);
  cache.set(key, { at: t, ttl, reading });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return structuredClone(reading);
}
