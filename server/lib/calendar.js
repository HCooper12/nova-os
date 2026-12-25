import { createDAVClient } from 'tsdav';
import ical from 'node-ical';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Which calendars to hide from Nova, keyed by their stable CalDAV URL (names can
// duplicate — there are two "Task" calendars). Apple Calendar's own show/hide
// checkboxes are a local display setting CalDAV never exposes, so Nova needs its
// own list. Operational config, not vault knowledge.
const PREFS_PATH = () => path.join(process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data'), 'calendar-prefs.json');

export async function loadCalendarPrefs() {
  try {
    if (!existsSync(PREFS_PATH())) return { hidden: [] };
    const raw = JSON.parse(await readFile(PREFS_PATH(), 'utf8'));
    return { hidden: Array.isArray(raw.hidden) ? raw.hidden : [] };
  } catch {
    return { hidden: [] };
  }
}

export async function saveCalendarPrefs(hidden) {
  invalidateCalendarCache(); // hiding/showing a calendar changes what events mean
  const clean = [...new Set((Array.isArray(hidden) ? hidden : []).map(String))];
  await mkdir(path.dirname(PREFS_PATH()), { recursive: true });
  const tmp = PREFS_PATH() + '.tmp';
  await writeFile(tmp, JSON.stringify({ hidden: clean }, null, 2), 'utf8');
  await rename(tmp, PREFS_PATH());
  return { hidden: clean };
}

// Every calendar Nova can see, each flagged with whether it's currently hidden —
// the list the settings toggles are built from.
export async function listCalendars() {
  const client = await getClient();
  const calendars = await client.fetchCalendars();
  const { hidden } = await loadCalendarPrefs();
  const hiddenSet = new Set(hidden);
  return calendars.map((c) => ({
    name: c.displayName || 'Untitled',
    url: c.url,
    hidden: hiddenSet.has(c.url),
    color: calendarHue(c.calendarColor),
  }));
}

// THE CALENDAR'S OWN COLOUR, as iCloud stores it (apple:calendar-color,
// "#FF2968FF" with an alpha byte, sometimes wrapped by the XML parser), so
// Settings' rows can wear it (Settings A, 7 Oct 2026). Anything that is not
// a plain hex colour is no colour: the row falls back to neutral.
export function calendarHue(raw) {
  const v = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? (raw._cdata || raw._text || raw.value || '') : '';
  const m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(String(v).trim());
  return m ? `#${m[1].toLowerCase()}` : null;
}

let clientPromise = null;

// A REJECTED PROMISE MUST NEVER BE CACHED. This memo used to keep whatever
// createDAVClient first returned — including a rejection — so ONE transient
// failure disabled the calendar until the next server restart, while iCloud
// itself was perfectly healthy. Boot is exactly when that transient is most
// likely (prewarmCalendarCache fires immediately, before the network has
// necessarily settled), which is how a restart at 20:48 left every brief and
// every Suggested-focus card with no calendar for twelve hours, answering
// "cannot find homeUrl" to a server that answers 207 to a direct probe.
// Clearing the memo on failure costs one re-discovery per failed attempt and
// makes the outage last as long as the outage, not as long as the process.
function getClient() {
  if (testClient) return Promise.resolve(testClient);
  if (!clientPromise) {
    clientPromise = createDAVClient({
      serverUrl: 'https://caldav.icloud.com',
      credentials: {
        username: process.env.ICLOUD_USERNAME,
        password: process.env.ICLOUD_APP_PASSWORD,
      },
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
    }).catch((err) => {
      clientPromise = null; // next caller retries instead of inheriting this
      throw err;
    });
  }
  return clientPromise;
}

// Tests hand in a fake DAV client (fetchCalendars / fetchCalendarObjects) so the
// cache can be exercised without iCloud; null puts the real one back. Every swap
// also drops the memoised client and the event cache, so one test's entries
// never answer the next.
let testClient = null;
export function _setCalendarClientForTest(c) {
  testClient = c || null;
  clientPromise = null;
  invalidateCalendarCache();
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

// ---- writing events (confirm-first: only ever called when the user approves an
// inbox proposal, never autonomously) --------------------------------------
function pad2(n) { return String(n).padStart(2, '0'); }
function toICalUTC(d) {
  return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
}
function icalEscape(s) {
  return String(s || '').replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, '\\n');
}

// Pure: a minimal single VEVENT calendar for a timed event. Kept separate from
// the network write so it can be unit-tested exactly.
export function buildEventICal({ uid, title, start, end, notes, stamp = new Date() }) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NovaOS//calendar//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toICalUTC(stamp)}`,
    `DTSTART:${toICalUTC(new Date(start))}`,
    `DTEND:${toICalUTC(new Date(end))}`,
    `SUMMARY:${icalEscape(title)}`,
  ];
  if (notes) lines.push(`DESCRIPTION:${icalEscape(notes)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

async function resolveWritableCalendar(client, preferredName) {
  const cals = await client.fetchCalendars();
  const { hidden } = await loadCalendarPrefs();
  const hiddenSet = new Set(hidden);
  const writable = cals.filter((c) => !hiddenSet.has(c.url) && (c.components || []).includes('VEVENT'));
  if (preferredName) {
    const match = writable.find((c) => c.displayName === preferredName);
    if (match) return match;
  }
  return writable.find((c) => c.displayName === 'Personal')
    || writable.find((c) => c.displayName === 'Calendar')
    || writable[0]
    || null;
}

export async function createEvent({ title, start, end, notes, calendarName }) {
  const client = await getClient();
  const calendar = await resolveWritableCalendar(client, calendarName);
  if (!calendar) throw new Error('no writable calendar found');
  const uid = `nova-${randomUUID()}@novaos`;
  const filename = `${uid}.ics`;
  const iCalString = buildEventICal({ uid, title, start, end, notes });
  const res = await client.createCalendarObject({ calendar, filename, iCalString });
  if (!res.ok && ![200, 201, 204].includes(res.status)) throw new Error(`calendar write failed (${res.status})`);
  invalidateCalendarCache(); // he must never read a calendar without the change he just made
  return {
    uid,
    objectUrl: new URL(filename, calendar.url).href,
    etag: res.headers?.get?.('etag') || null,
    calendarName: calendar.displayName,
  };
}

export async function deleteEventAt({ objectUrl, etag }) {
  const client = await getClient();
  const res = await client.deleteCalendarObject({ calendarObject: { url: objectUrl, etag: etag || undefined } });
  if (!res.ok && ![200, 204].includes(res.status)) throw new Error(`calendar delete failed (${res.status})`);
  invalidateCalendarCache();
  return { removed: true };
}

// Rewrite just DTSTART/DTEND (to UTC), refresh DTSTAMP, bump SEQUENCE — a moved
// event keeps its UID and every other property (alarms, attendees, notes).
function rewriteEventTimes(raw, newStart, newEnd) {
  let out = raw
    .replace(/^DTSTART[^\r\n]*/m, `DTSTART:${toICalUTC(new Date(newStart))}`)
    .replace(/^DTEND[^\r\n]*/m, `DTEND:${toICalUTC(new Date(newEnd))}`)
    .replace(/^DTSTAMP[^\r\n]*/m, `DTSTAMP:${toICalUTC(new Date())}`);
  if (/^SEQUENCE:\d+/m.test(out)) out = out.replace(/^SEQUENCE:(\d+)/m, (_m, n) => `SEQUENCE:${Number(n) + 1}`);
  else out = out.replace(/^(UID:[^\r\n]*)/m, `$1\r\nSEQUENCE:1`);
  return out;
}
export { rewriteEventTimes };

// Move an existing event by rewriting its times. Returns the new etag.
export async function moveEvent({ objectUrl, etag, raw, newStart, newEnd }) {
  const client = await getClient();
  const data = rewriteEventTimes(raw, newStart, newEnd);
  const res = await client.updateCalendarObject({ calendarObject: { url: objectUrl, etag: etag || undefined, data } });
  if (!res.ok && ![200, 204].includes(res.status)) throw new Error(`calendar move failed (${res.status})`);
  invalidateCalendarCache();
  return { objectUrl, newEtag: res.headers?.get?.('etag') || null };
}

// Restore an event's exact prior iCal (undo a move) or recreate a deleted one —
// a PUT with no If-Match, which CalDAV creates-or-replaces.
// Move ONE occurrence of a repeating event, leaving the series alone. The
// CalDAV way is an override component: a second VEVENT sharing the master's
// UID, carrying RECURRENCE-ID (which occurrence) and the new DTSTART/DTEND.
// Nova's own reader already honours these (expandUidGroup), so the moved
// instance renders correctly the moment it lands.
//
// Before this, "push my workout to 10:30" was refused outright because his
// routines are all recurring — which is most of what a calendar IS for him.
export function buildOccurrenceOverride(raw, occurrenceStartISO, newStart, newEnd) {
  const master = raw.match(/BEGIN:VEVENT(?:(?!END:VEVENT)[\s\S])*?RRULE:(?:(?!END:VEVENT)[\s\S])*?END:VEVENT/)
    || raw.match(/BEGIN:VEVENT[\s\S]*?END:VEVENT/);
  if (!master) throw new Error('could not read the event');
  const block = master[0];
  const field = (name) => (block.match(new RegExp(`^${name}[^:\\r\\n]*:([^\\r\\n]*)`, 'm')) || [])[1] || null;
  const uid = (block.match(/^UID:([^\r\n]*)/m) || [])[1];
  if (!uid) throw new Error('event has no UID');

  // CRITICAL: the override must name the occurrence in the SAME time form as
  // the master's DTSTART. His calendar uses TZID=Australia/Melbourne; writing
  // RECURRENCE-ID in UTC produced an event Apple could not match to the
  // series, so the moved instance appeared ALONGSIDE the original — two
  // times for one event, exactly what he saw.
  const dtstartLine = (block.match(/^DTSTART([^:\r\n]*):([^\r\n]*)/m) || []);
  const tzid = (dtstartLine[1] || '').match(/TZID=([^;:]+)/)?.[1] || null;
  const stamp = (d) => {
    const dt = new Date(d);
    if (!tzid) return toICalUTC(dt);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tzid, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(dt);
    const g = (t) => parts.find((x) => x.type === t).value;
    return `${g('year')}${g('month')}${g('day')}T${g('hour')}${g('minute')}${g('second')}`;
  };
  const param = tzid ? `;TZID=${tzid}` : '';
  const rid = stamp(occurrenceStartISO);

  // and it must out-rank every SEQUENCE already in the file, or the reader
  // discards it as stale ("Ignoring older RECURRENCE-ID override")
  const seqs = [...raw.matchAll(/^SEQUENCE:(\d+)/gm)].map((m) => Number(m[1]));
  const nextSeq = (seqs.length ? Math.max(...seqs) : 0) + 1;

  const carry = ['SUMMARY', 'LOCATION', 'DESCRIPTION', 'CATEGORIES', 'STATUS', 'TRANSP']
    .map((k) => (field(k) != null ? `${k}:${field(k)}` : null)).filter(Boolean);
  const override = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `RECURRENCE-ID${param}:${rid}`,
    `DTSTAMP:${toICalUTC(new Date())}`,
    `DTSTART${param}:${stamp(newStart)}`,
    `DTEND${param}:${stamp(newEnd)}`,
    ...carry,
    `SEQUENCE:${nextSeq}`,
    'END:VEVENT',
  ].join('\r\n');

  // replace any existing override for this same occurrence (in EITHER time
  // form) so a re-move never stacks a third version
  const ridUtc = toICalUTC(new Date(occurrenceStartISO));
  const dropRe = new RegExp(
    `BEGIN:VEVENT(?:(?!END:VEVENT)[\\s\\S])*?RECURRENCE-ID[^:\\r\\n]*:(?:${rid}|${ridUtc})(?:(?!END:VEVENT)[\\s\\S])*?END:VEVENT\\r?\\n?`,
    'g',
  );
  const cleaned = raw.replace(dropRe, '');
  return cleaned.replace(/END:VCALENDAR\s*$/, `${override}\r\nEND:VCALENDAR\r\n`);
}

export async function moveOccurrence({ objectUrl, etag, raw, occurrenceStartISO, newStart, newEnd }) {
  const client = await getClient();
  const data = buildOccurrenceOverride(raw, occurrenceStartISO, newStart, newEnd);
  const res = await client.updateCalendarObject({ calendarObject: { url: objectUrl, etag: etag || undefined, data } });
  if (!res.ok && ![200, 204].includes(res.status)) throw new Error(`calendar move failed (${res.status})`);
  invalidateCalendarCache();
  return { objectUrl, newEtag: res.headers?.get?.('etag') || null };
}

export async function putEventRaw({ objectUrl, raw }) {
  const client = await getClient();
  const res = await client.updateCalendarObject({ calendarObject: { url: objectUrl, data: raw } });
  if (!res.ok && ![200, 201, 204].includes(res.status)) throw new Error(`calendar restore failed (${res.status})`);
  invalidateCalendarCache();
  return { restored: true };
}

function shortId(s) { return createHash('sha1').update(s).digest('base64url').slice(0, 12); }

// An all-day entry has a DATE start (DTSTART;VALUE=DATE). node-ical marks that
// on the start Date as `dateOnly`, and on the event as `datetype === 'date'`.
// A recurring occurrence is a fresh Date from the rule, so it is judged by the
// master it came from. A timed event that starts at midnight is not all day.
const isDateOnly = (ev) => !!ev && (ev.start?.dateOnly === true || ev.datetype === 'date');

function toEvent(ev, start, end, calendarName, recurring) {
  const startISO = start.toISOString();
  return {
    id: shortId(`${ev.uid}|${startISO}`),
    date: `${start.getFullYear()}-${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}`,
    time: start.toTimeString().slice(0, 5),
    allDay: isDateOnly(ev),
    end: end ? end.toTimeString().slice(0, 5) : null,
    label: ev.summary || 'Untitled event',
    calendar: calendarName,
    startISO,
    endISO: end ? end.toISOString() : null,
    recurring: !!recurring,
    // The ORIGINAL series time for this occurrence. An already-overridden
    // instance starts at its NEW time, so using start as the RECURRENCE-ID
    // named an occurrence that doesn't exist and Apple made a fresh event —
    // the duplicate he saw. Overrides carry their true anchor here.
    recurrenceId: ev.recurrenceid ? new Date(ev.recurrenceid).toISOString() : (recurring ? startISO : null),
    uid: ev.uid,
    objectUrl: ev._url || null,
    etag: ev._etag || null,
    raw: ev._raw || null,
  };
}

// How many calendar days an all-day entry covers. DTEND of a DATE value is
// exclusive, so 14 to 17 June is three days. No DTEND, or anything that is not
// a date-only entry, covers one day. Timed events never come through here as
// more than one: a timed event that crosses midnight stays a single event.
function allDaySpan(ev, start, end) {
  if (!isDateOnly(ev) || !end || !start) return 1;
  const n = Math.round((Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
    - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000);
  return n > 1 ? n : 1;
}

// One event per covered day that falls inside the range, for an all-day entry
// that spans several days. Every object keeps the entry's own startISO,
// endISO, url, etag and raw, so a write addressed to any of them reaches the
// same entry. The first day keeps the id it always had; a later day gets an id
// made from the uid, the entry's start and that day.
function toDayEvents(ev, start, end, calendarName, recurring, days, rangeStart, rangeEnd) {
  const base = toEvent(ev, start, end, calendarName, recurring);
  const y = start.getFullYear(), m = start.getMonth(), d = start.getDate();
  const dateOf = (i) => { const x = new Date(y, m, d + i); return `${x.getFullYear()}-${pad2(x.getMonth() + 1)}-${pad2(x.getDate())}`; };
  const out = [];
  for (let i = 0; i < days; i++) {
    const dayStart = new Date(y, m, d + i);
    const dayNext = new Date(y, m, d + i + 1);
    if (dayStart > rangeEnd || dayNext <= rangeStart) continue;
    const date = dateOf(i);
    out.push({
      ...base,
      id: i === 0 ? base.id : shortId(`${ev.uid}|${base.startISO}|${date}`),
      date,
      spanStart: dateOf(0),
      spanEnd: dateOf(days - 1),
      spanDay: i + 1,
      spanDays: days,
    });
  }
  return out;
}

// Expand one UID's parsed VEVENTs (master + overrides + plain) across a
// window. Pure and exported for tests — this is where the "calendar never
// updates" bug lived, so it stays testable forever.
//
// Single-occurrence edits ("move just today's Workout to 10:00") live in
// node-ical's master.recurrences — NOT as top-level entries. The old code
// only read top-level, so every moved occurrence was invisible and Nova kept
// showing the series' original time. Overrides are folded in (deduped —
// node-ical keys each under both a date key and an instant key), rendered at
// THEIR OWN time, and every override suppresses its original slot — including
// ones moved out of the window, else the old time would ghost back.
export function expandUidGroup(versions, rangeStart, rangeEnd, calendarName) {
  const events = [];
  const master = versions.find((v) => v.rrule);
  const plain = versions.filter((v) => !v.rrule && !v.recurrenceid);

  const overrides = [];
  const seenOverride = new Set();
  const foldOverride = (o) => {
    if (!o || !o.start || !o.recurrenceid) return;
    const k = `${+o.recurrenceid}|${+o.start}`;
    if (seenOverride.has(k)) return;
    seenOverride.add(k);
    o._url = master?._url || o._url; o._etag = master?._etag || o._etag; o._raw = master?._raw || o._raw;
    overrides.push(o);
  };
  for (const v of versions) {
    if (v.recurrenceid) foldOverride(v); // some feeds DO surface them top-level
    if (v.recurrences) for (const o of Object.values(v.recurrences)) foldOverride(o);
  }

  for (const ev of [...overrides, ...plain]) {
    const days = allDaySpan(ev, ev.start, ev.end);
    if (days > 1) {
      events.push(...toDayEvents(ev, ev.start, ev.end, calendarName, !!ev.recurrenceid, days, rangeStart, rangeEnd));
    } else if (ev.start >= rangeStart && ev.start <= rangeEnd) {
      // an override is still part of a series — flag it so single-instance
      // moves/deletes stay honestly declined by the command interpreter
      events.push(toEvent(ev, ev.start, ev.end, calendarName, !!ev.recurrenceid));
    }
  }
  if (master) {
    const duration = master.end - master.start;
    const overriddenInstants = new Set(overrides.map((o) => +o.recurrenceid));
    const excludedInstants = new Set(master.exdate ? Object.values(master.exdate).map((d) => +d) : []);
    // a multi-day all-day series: an occurrence that began before the range
    // can still cover it, so look back by the span, then keep only the days
    // that fall inside the range
    const days = allDaySpan(master, master.start, master.end);
    const from = days > 1 ? new Date(rangeStart.getTime() - (days + 1) * 86400000) : rangeStart;
    for (const occStart of master.rrule.between(from, rangeEnd, true)) {
      if (overriddenInstants.has(+occStart) || excludedInstants.has(+occStart)) continue;
      const occEnd = new Date(occStart.getTime() + duration);
      if (days > 1) events.push(...toDayEvents(master, occStart, occEnd, calendarName, true, days, rangeStart, rangeEnd));
      else events.push(toEvent(master, occStart, occEnd, calendarName, true));
    }
  }
  return events;
}

// A recurring VEVENT's own `start`/`end` are just the *first* occurrence, so
// expand each master's RRULE across the window, honoring EXDATE and
// RECURRENCE-ID overrides. Each event carries its object url/etag/raw so it can
// later be moved or deleted; recurring occurrences are flagged (edits to a
// single instance of a series are deliberately not offered).
// iCloud's CalDAV round trip costs ~10s, and nothing cached it — so every
// brief, plan, review and spoken answer paid it again, which is most of why
// a Siri ask took ~26s and iOS gave up on it. A short TTL fixes that without
// letting anyone read a stale calendar: every write path below calls
// invalidateCalendarCache(), so a change he just made is never hidden. The
// window is deliberately shorter than the fastest scheduler tick.
//
// STALE-WHILE-REVALIDATE (the perf sweep's finding, 23 Aug): the TTL alone
// still left the common case slow. The client syncs on every app open, the
// watcher only keeps the cache warm while the app is OPEN — so the first
// sync after any time away found a cold cache and /api/snapshot sat on the
// full CalDAV round trip: p50 ~5s, p90 ~10s, live-log measured. Now an
// EXPIRED entry (up to a bounded age) is served instantly while one refresh
// runs behind it; if the refresh lands different data, 'calendar' is
// broadcast and every open client re-pulls — the same self-correction the
// watcher already uses. Honesty is preserved by construction:
//   - his OWN writes still hard-invalidate (no stale entry left to serve)
//   - `fresh: true` callers (the glass, the watcher) still always bypass
//   - beyond MAX_STALE the entry is discarded — genuinely old data blocks
//     rather than lies
const CALENDAR_TTL_MS = 90_000;
// A calendar from within the last day is the right thing to show INSTANTLY
// while the truth loads — it's what he last saw, and the refresh corrects
// the screen within seconds via the broadcast.
const CALENDAR_MAX_STALE_MS = 24 * 3600_000;
const eventCache = new Map(); // key → { at, promise, pending?, refreshing? }
// Bumped by every invalidation, so a fetch that began BEFORE one of his writes
// can tell, when it lands, that its picture predates the write.
let cacheEpoch = 0;

export function invalidateCalendarCache() {
  cacheEpoch += 1;
  eventCache.clear();
}

function refreshInBackground(key, rangeStart, rangeEnd, staleHit) {
  // The stale entry KEEPS serving while the refresh runs (swapping the
  // in-flight promise in immediately would block the next caller on it —
  // the exact wait this exists to remove); `refreshing` stops a stampede.
  staleHit.refreshing = true;
  const epoch = cacheEpoch;
  collectEventsUncached(rangeStart, rangeEnd)
    .then(async (freshEvents) => {
      // one of his writes landed while this was out: the picture predates the
      // write and must not be cached over it (the write's own read is the truth)
      if (epoch !== cacheEpoch) return;
      eventCache.set(key, { at: Date.now(), promise: Promise.resolve(freshEvents) });
      // tell open clients only when the picture actually changed — an
      // unconditional broadcast would make every sync trigger another sync
      try {
        const stale = await staleHit.promise;
        if (JSON.stringify(freshEvents) !== JSON.stringify(stale)) {
          const { broadcast } = await import('./events.js');
          broadcast('calendar');
        }
      } catch { /* comparison is best-effort */ }
    })
    .catch(() => {
      // refresh failed — the stale entry (still within MAX_STALE) simply
      // stays; the next expired read retries the refresh
      staleHit.refreshing = false;
    });
}

async function collectEvents(rangeStart, rangeEnd, { fresh = false } = {}) {
  const key = `${rangeStart.toISOString()}|${rangeEnd.toISOString()}`;
  const hit = eventCache.get(key);
  // the watcher passes fresh:true — it exists to notice changes made on his
  // phone, so it must never be answered from the cache it then refills
  if (!fresh && hit) {
    const age = Date.now() - hit.at;
    if (age < CALENDAR_TTL_MS) return hit.promise;
    if (age < CALENDAR_MAX_STALE_MS) {
      if (!hit.refreshing) refreshInBackground(key, rangeStart, rangeEnd, hit);
      return hit.promise; // instant answer; the broadcast corrects any drift
    }
    eventCache.delete(key); // too old to show — block on the real thing
  }
  const at = Date.now();
  const epoch = cacheEpoch;
  const promise = collectEventsUncached(rangeStart, rangeEnd);

  // A FRESH FETCH MUST NOT DISPLACE A GOOD ENTRY UNTIL IT HAS LANDED (22 Nov
  // 2026). It used to replace the entry with its own pending promise stamped
  // now, so every ordinary reader that arrived during the round trip (the
  // snapshot, the instruments, the widget, the Reflex peek) waited out all of
  // iCloud's answer although a settled value had been there a moment earlier,
  // and the watcher does this every 25 s while the app is open. Now the settled
  // entry keeps serving exactly as it does under a background refresh, and the
  // fresh result takes its place only once it has landed. Only the fresh
  // caller waits for it; if it fails, the old entry is left to the usual TTL.
  // An entry too old to show, or one that is itself still a fetch in flight,
  // is not worth keeping: those fall through and are replaced as before.
  if (fresh && hit && !hit.pending && at - hit.at < CALENDAR_MAX_STALE_MS) {
    hit.refreshing = true; // a reader in the stale window must not start a second trip behind this one
    promise.then(
      (events) => {
        if (epoch !== cacheEpoch) return; // one of his writes landed meanwhile, and this picture predates it
        const cur = eventCache.get(key);
        if (cur && cur.at > at) return; // a fetch that started later has already landed; never go backwards
        eventCache.set(key, { at, promise: Promise.resolve(events) });
      },
      () => { if (eventCache.get(key) === hit) hit.refreshing = false; }, // the old entry just carries on
    );
    return promise;
  }

  // the PROMISE is cached, not just the result: concurrent callers (the
  // morning and evening composers run together) share one round trip
  const entry = { at, promise, pending: true };
  eventCache.set(key, entry);
  promise.then(
    () => { entry.pending = false; },
    // a failure must not be cached, but only ever drop OUR entry: a newer fetch
    // may have taken its place since, and that one is still good
    () => { if (eventCache.get(key) === entry) eventCache.delete(key); },
  );
  return promise;
}

// The WARM cache only — for the Reflex Layer, which must answer in under a
// second or not at all. A day whose events are cached (fresh or within the
// stale-but-served window) comes back as public events; a cold cache is
// null, and the reflex falls through to the model, which can wait on iCloud
// honestly. Never fetches.
export async function peekCachedEventsForDay(date = new Date()) {
  const key = `${startOfDay(date).toISOString()}|${endOfDay(date).toISOString()}`;
  const hit = eventCache.get(key);
  if (!hit || Date.now() - hit.at >= CALENDAR_MAX_STALE_MS) return null;
  try {
    return (await hit.promise).map(publicEvent);
  } catch {
    return null;
  }
}

// Boot prewarm: the one remaining cold case is a server restart — pay the
// CalDAV round trip once now, in the background, so the first sync after a
// reload/reboot doesn't. Fire-and-forget; a failure just means the old
// cold-start behaviour for that first request.
export function prewarmCalendarCache() {
  const now = new Date();
  collectEvents(startOfDay(now), endOfDay(now)).catch(() => {});
}

// How many calendars are asked at once inside one round trip. Each calendar is
// its own CalDAV query (tsdav sends a query, then a multiget), and walking them
// one after another made the round trip the SUM of every calendar's latency.
// Four together brings it toward the slowest of each group and is still gentle
// on iCloud. The answers are folded in below in the calendars' own order, so
// nothing downstream can tell the difference (22 Nov 2026).
const CALENDAR_FETCH_CONCURRENCY = 4;

// Which calendars the last real read of a range had to skip, by the same key
// the event cache uses. Bounded: the oldest range is dropped past 60.
const skippedByRange = new Map();
function noteSkipped(rangeStart, rangeEnd, names) {
  const key = `${rangeStart.toISOString()}|${rangeEnd.toISOString()}`;
  skippedByRange.delete(key);
  skippedByRange.set(key, names);
  while (skippedByRange.size > 60) skippedByRange.delete(skippedByRange.keys().next().value);
}

/** After fetchEventsForRange(days, from): the calendars that read had to skip
 *  because iCloud refused them. An empty list means every visible calendar
 *  answered (or the range has not been read by this process). */
export function rangeReadHealth(days = 14, from = new Date()) {
  const end = endOfDay(new Date(startOfDay(from).getTime() + (days - 1) * 86400000));
  return { skipped: [...(skippedByRange.get(`${startOfDay(from).toISOString()}|${end.toISOString()}`) || [])] };
}

async function collectEventsUncached(rangeStart, rangeEnd) {
  const client = await getClient();
  const calendars = await client.fetchCalendars();
  const { hidden } = await loadCalendarPrefs();
  const hiddenSet = new Set(hidden);
  const timeRange = { start: rangeStart.toISOString(), end: rangeEnd.toISOString() };

  const visible = calendars.filter((calendar) => !hiddenSet.has(calendar.url));
  // answers[i] stays null for a calendar whose fetch failed: it is skipped, as
  // it always was. What changed (26 Dec 2026): the skip is now REMEMBERED for
  // the range, so a reader that must not mistake "one calendar refused" for
  // "nothing is on" can ask (rangeReadHealth).
  const answers = new Array(visible.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < visible.length) {
      const i = next++;
      try {
        answers[i] = { objects: await client.fetchCalendarObjects({ calendar: visible[i], timeRange }) };
      } catch { /* this calendar is skipped */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CALENDAR_FETCH_CONCURRENCY, visible.length) }, () => worker()));

  noteSkipped(rangeStart, rangeEnd, visible.filter((_, i) => !answers[i]).map((c) => String(c.displayName || 'a calendar')));

  const events = [];
  for (let i = 0; i < visible.length; i++) {
    const calendar = visible[i];
    if (!answers[i]) continue;
    const { objects } = answers[i];
    const byUid = new Map();
    for (const obj of objects) {
      if (!obj.data) continue;
      const parsed = ical.sync.parseICS(obj.data);
      for (const key of Object.keys(parsed)) {
        const ev = parsed[key];
        if (ev.type !== 'VEVENT' || !ev.start || !ev.uid) continue;
        ev._url = obj.url; ev._etag = obj.etag; ev._raw = obj.data;
        if (!byUid.has(ev.uid)) byUid.set(ev.uid, []);
        byUid.get(ev.uid).push(ev);
      }
    }
    for (const versions of byUid.values()) {
      events.push(...expandUidGroup(versions, rangeStart, rangeEnd, calendar.displayName));
    }
  }
  return events;
}

// THE SAME EVENT, TWICE. On 4 Sep his calendar carried both "Virgin Australia
// flight 825 to Sydney" and "Flight: VA 825 from MEL to SYD" at 08:50-10:15 —
// the airline's own entry and Apple's detected copy of the same booking. Nova
// showed both, counted both in "3 timed things", and reasoned over both.
//
// Deliberately CONSERVATIVE. Two events collapse only when they occupy exactly
// the same slot AND one title is recognisably the other: a shared flight
// designator, or one title contained in the other once both are reduced to
// their letters and digits. Overlap alone is never enough — back-to-back
// meetings and a workout inside a gym booking are different events that share
// a slot, and silently hiding one would be a far worse bug than showing two.
//
// The survivor is the LONGER title, which is the one carrying the detail
// (route, terminal, booking); the shorter is usually the auto-detected stub.
// A flight shows up in two shapes on his calendar: the airline's own wording
// ("Virgin Australia flight 825 to Sydney") and Apple's detected form
// ("Flight: VA 825 from MEL to SYD"). Only the second carries a designator, so
// matching on designators alone missed the exact pair this exists for.
const DESIGNATOR_RE = /\b([A-Z]{2})\s?(\d{1,4})\b/;
const BARE_FLIGHT_RE = /\bFLIGHT\s*(?:NO\.?|NUMBER)?\s*:?\s*(\d{1,4})\b/;
function flightOf(title) {
  const t = String(title || '').toUpperCase();
  if (!/\bFLIGHT\b/.test(t) && !DESIGNATOR_RE.test(t)) return null;
  const d = t.match(DESIGNATOR_RE);
  if (d) return { code: d[1], num: Number(d[2]) };
  const b = t.match(BARE_FLIGHT_RE);
  return b ? { code: null, num: Number(b[1]) } : null;
}
const letters = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function sameEventTwice(a, b) {
  if (a.startISO !== b.startISO || a.endISO !== b.endISO) return false;
  // the days of one multi-day entry share a slot and a title; each stays
  if (a.date !== b.date) return false;
  const ta = String(a.label || '');
  const tb = String(b.label || '');
  if (!ta || !tb) return false;
  if (letters(ta) === letters(tb)) return true;
  // A shared flight number, in the same slot, is the strongest signal there is.
  // Where both titles name an airline the codes must agree; where only one
  // does, the number plus the identical slot carries it — two different
  // airlines' flight 825 leaving at the same minute is not a case worth
  // protecting against at the cost of missing the real one.
  const fa = flightOf(ta);
  const fb = flightOf(tb);
  if (fa && fb && fa.num === fb.num && (!fa.code || !fb.code || fa.code === fb.code)) return true;
  // otherwise one title must genuinely contain the other, and the shorter one
  // must be substantial — "Gym" inside "Gym session with Dan" is not a dupe
  const la = letters(ta);
  const lb = letters(tb);
  const [short, long] = la.length <= lb.length ? [la, lb] : [lb, la];
  return short.length >= 12 && long.includes(short);
}

export function dedupeEvents(events = []) {
  const kept = [];
  for (const ev of events) {
    const twinIdx = kept.findIndex((k) => sameEventTwice(k, ev));
    if (twinIdx === -1) { kept.push(ev); continue; }
    // keep whichever carries more detail; the stub is the one that goes
    if (String(ev.label || '').length > String(kept[twinIdx].label || '').length) kept[twinIdx] = ev;
  }
  return kept;
}

// Client-facing shape — drops the internal CalDAV url/etag/raw.
// The span fields exist only on a day of a multi-day all-day entry; any other
// event carries none of them, not even as undefined.
const SPAN_FIELDS = ['spanStart', 'spanEnd', 'spanDay', 'spanDays'];
const PUBLIC_FIELDS = ['id', 'date', 'time', 'end', 'label', 'calendar', 'recurring', 'startISO', 'allDay', ...SPAN_FIELDS];
function publicEvent(e) {
  const o = {};
  for (const f of PUBLIC_FIELDS) if (e[f] !== undefined || !SPAN_FIELDS.includes(f)) o[f] = e[f];
  return o;
}

// The calendar's vocabulary for a training event — read by the training
// check (did today's session happen?) and the week plan (which days train?).
// Two identical copies had grown; a word added to one and not the other is a
// session one surface sees and the other misses. VALIDATED against his real
// history on 2026-09-02: 736 events over 120 days, 115 matches, every one
// "Workout" or "Workout / Steps 👟" — zero false positives (the feared
// "session"/"back" never occur in his calendar), and the only training-
// looking miss was "Walk Tank 🐶🐾", a dog walk. Left as is, on evidence;
// twins.test.js pins his real label shapes.
export const WORKOUT_RE = /\b(gym|workout|training|lift|session|push|pull|legs?|upper|lower|chest|back|shoulders?|cardio)\b/i;

// Date first, so a later day of a multi-day entry (which keeps the entry's own
// startISO) lands on its own day. For every other event this is the old
// startISO order, since a start and its date rise together.
function byDateThenStart(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.startISO < b.startISO ? -1 : a.startISO > b.startISO ? 1 : 0;
}

export async function fetchEventsForDay(date = new Date(), { fresh = false } = {}) {
  const events = dedupeEvents(await collectEvents(startOfDay(date), endOfDay(date), { fresh }));
  events.sort((a, b) => a.time.localeCompare(b.time));
  return events.map(publicEvent);
}

// Events across N days from `from` (inclusive) — public shape, for the week/
// month view and any range-aware reasoning.
export async function fetchEventsForRange(days = 14, from = new Date()) {
  const end = endOfDay(new Date(startOfDay(from).getTime() + (days - 1) * 86400000));
  const events = dedupeEvents(await collectEvents(startOfDay(from), end));
  events.sort(byDateThenStart);
  return events.map(publicEvent);
}

// Server-internal: same range but WITH identity (url/etag/raw), so the command
// interpreter can resolve "my 3pm meeting" and move or delete it.
export async function fetchEventsForRangeRaw(days = 14, from = new Date()) {
  const end = endOfDay(new Date(startOfDay(from).getTime() + (days - 1) * 86400000));
  const events = await collectEvents(startOfDay(from), end);
  events.sort(byDateThenStart);
  return events;
}
