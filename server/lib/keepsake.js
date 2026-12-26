// THE MOMENT AND THE KEEPSAKE (design/OWN-ACCORD-PLAN.md 8, Phase 2; mockup
// 150, approved 26 Dec 2026 with four changes).
//
// A day the Noticing judged worth a word gets, by CODE, at most two things on
// screen: an arrival moment (a full takeover on a celebration or his own day;
// one line from the top for a win) and a keepsake card on Home that counts
// down from seven days before a big day, holds the line on the day, and rests
// the day after. The model writes only the words of the hello (already
// checked by noticing.js validatePlan). Everything else here is code: which
// day is big, what gets a takeover, the date line, the countdown number and
// its beads, "the day after", the evidence text and whether he took it off.
//
// Pure functions first (tested in server/test/keepsake.test.js); the small
// store for "taken off" and its undo at the foot.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const COUNTDOWN_DAYS = 7;
export const TAKEOVER_KINDS = ['celebration', 'his-own-day'];
// a take-off puts that kind of day's card and moment on cooldown (his words
// on the receipt are "I will do less of this", so code keeps them)
export const TAKE_OFF_COOLDOWN_DAYS = 30;
const LINE_MAX_WORDS = 10;

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NUMBER_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven'];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const list = (x) => (Array.isArray(x) ? x : []);
const dateOf = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); };
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (iso, n) => { const d = dateOf(iso); return isoOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
/** Whole days from `a` to `b` (both YYYY-MM-DD), by the calendar, never by hours. */
export function daysBetween(a, b) {
  const x = dateOf(a); const y = dateOf(b);
  return Math.round((Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()) - Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())) / 86_400_000);
}
export const weekdayOf = (iso) => WEEKDAYS[dateOf(iso).getDay()];
/** "Saturday 25 December" */
export const dayLine = (iso) => { const d = dateOf(iso); return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const endOfISO = (iso) => { const d = dateOf(iso); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).toISOString(); };

// ---- which day is big ------------------------------------------------------

/** PURE. An all-day entry that is his own birthday, as he would write it:
 *  "Birthday", "My birthday", "Bday". "Mum's birthday" is someone else's. */
export function ownBirthday(label) {
  const t = String(label || '').trim().toLowerCase().replace(/[’]/g, "'");
  return /^(my\s+)?(birthday|bday|b-day)\b/.test(t);
}

/** PURE. The big day a fact names: 'xmas' for Christmas Day (the table's own
 *  day, never its stand-in weekday, or his own entry for it), 'bday' for his
 *  own birthday from his calendar, else null. Christmas Eve and Boxing Day
 *  are not Christmas Day. */
export function bigOf(signal) {
  if (!signal || typeof signal !== 'object') return null;
  const label = String(signal.label || '');
  if (signal.kind === 'public-holiday') return /:christmas-day$/.test(String(signal.id || '')) ? 'xmas' : null;
  if (signal.kind === 'calendar-all-day') {
    if (/\b(christmas|xmas)\b/i.test(label) && !/\b(eve|boxing)\b/i.test(label)) return 'xmas';
    if (ownBirthday(label)) return 'bday';
  }
  return null;
}

// ---- the words -------------------------------------------------------------

/** PURE. Sentences, as written: "Australia Day, sir. A Tuesday holiday." →
 *  ["Australia Day, sir.", "A Tuesday holiday."] */
export function sentences(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  return (t.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) || [t]).map((s) => s.trim()).filter(Boolean);
}
const wordCount = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;

/** PURE. The hello's first version split into the line that stands large and
 *  the sentence after it. The model's `line` is used only when it is the
 *  exact start of `first` and short; otherwise code takes the first sentence.
 *  Nothing is reworded: the two parts joined are the hello as said. */
export function splitHello(hello) {
  const first = typeof hello?.first === 'string' ? hello.first.replace(/\s+/g, ' ').trim() : '';
  if (!first) return null;
  const want = typeof hello?.line === 'string' ? hello.line.replace(/\s+/g, ' ').trim() : '';
  let line = '';
  if (want && first.startsWith(want) && /[.!?]$/.test(want) && wordCount(want) <= LINE_MAX_WORDS) line = want;
  if (!line) line = sentences(first)[0] || first;
  const then = first.slice(line.length).trim() || null;
  return { line, lines: sentences(line), then };
}

const yours = (source) => String(source || '').replace(/^his\s+/i, 'your ');

/** PURE. "How he knows", in one row: his own words from his calendar when
 *  he wrote the day down, else where the table or the record comes from. */
export function evidenceOf(facts) {
  const fs = list(facts).filter((f) => f && f.label);
  const cal = fs.find((f) => f.kind === 'calendar-all-day');
  if (cal) return { lead: 'From your calendar:', text: cal.label };
  const hol = fs.find((f) => f.kind === 'public-holiday');
  if (hol) return { lead: 'From', text: "Victoria's public holidays" };
  const marked = fs.find((f) => f.kind === 'marked-day');
  if (marked) return { lead: 'From', text: 'the widely marked days' };
  const other = fs.find((f) => f.source);
  if (other) return { lead: 'From', text: yours(other.source) };
  return null;
}

/** PURE. The card's name for the day: the table's own name where there is
 *  one, "Your birthday" for his, else his entry as he wrote it. */
export function titleOf(facts, variant = null) {
  const fs = list(facts).filter((f) => f && f.label);
  if (variant === 'bday' || fs.some((f) => bigOf(f) === 'bday')) return 'Your birthday';
  const named = fs.find((f) => f.kind === 'public-holiday' && !/-additional$/.test(String(f.id))) || fs.find((f) => f.kind === 'marked-day');
  if (named) return named.label;
  return fs[0]?.label || null;
}
/** PURE. The shorter name the countdown and the day after use. */
export const shortTitle = (title) => (/\bchristmas\b/i.test(String(title || '')) ? 'Christmas' : String(title || ''));
const lowerFirst = (s) => (/^Your\b/.test(s) ? `y${s.slice(1)}` : s);

const ordinalOf = (n) => { const m = n % 100; return `${n}${m >= 11 && m <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`; };

/** PURE. The small arrival for a win: the mark in the ring, the title, the
 *  evidence. Gold only for a personal best. → { mark, title, best, evidence } | null */
export function winOf(facts) {
  const m = list(facts).find((f) => f?.kind === 'milestone' && f.id);
  if (!m) return null;
  const id = String(m.id);
  const evidence = m.source ? { lead: 'From', text: yours(m.source) } : null;
  const best = /:best:/.test(id);
  if (best) {
    const what = String(m.label || '').replace(/^New best\s+/i, '').replace(/:\s*[\d.,]+\s*$/, '').trim();
    return { mark: 'Best', best: true, title: what ? `A new best: ${what.toLowerCase()}` : 'A new best', evidence };
  }
  const n = /:(\d+)$/.exec(id);
  const noun = String(m.label || '').replace(/^\S+\s+/, '').replace(/^logged\s+/i, '');
  if (n) return { mark: String(Number(n[1])), best: false, title: `Your ${ordinalOf(Number(n[1]))} ${noun}`.trim(), evidence };
  if (/:first$/.test(id)) return { mark: '1st', best: false, title: `Your first ${noun}`.trim(), evidence };
  return { mark: null, best: false, title: m.label, evidence };
}

// ---- the plan's parts, written once with the plan ---------------------------

/** PURE. What the arrival is, from the checked decision and its facts:
 *  → { size: 'takeover', variant: 'xmas' | 'bday' | 'quiet', title, line, lines, then, evidence }
 *  | { size: 'line', variant: 'win' | 'best', mark, title, line, evidence }
 *  | null. A hard day, an ordinary day and a day with no hello get nothing. */
export function planMoment(decision, facts) {
  if (!decision || !decision.hello?.first) return null;
  const parts = splitHello(decision.hello);
  if (!parts) return null;
  if (TAKEOVER_KINDS.includes(decision.kind)) {
    const bigs = new Set(list(facts).map(bigOf).filter(Boolean));
    let variant = 'quiet';
    if (bigs.has('xmas') && /^Merry Christmas!/.test(parts.line)) variant = 'xmas';
    else if (bigs.has('bday') && /^Happy birthday!/.test(parts.line)) variant = 'bday';
    const title = titleOf(facts, variant);
    if (!title) return null;
    return { size: 'takeover', variant, title, ...parts, evidence: evidenceOf(facts) };
  }
  if (decision.kind === 'a-win') {
    const w = winOf(facts);
    if (!w) return null;
    return { size: 'line', variant: w.best ? 'best' : 'win', mark: w.mark, title: w.title, line: decision.hello.first, evidence: w.evidence };
  }
  return null;
}

/** PURE. The nearest big day within the next seven, from a reading's `ahead`.
 *  Christmas Day comes from the table whatever the calendar says; his own
 *  birthday only from his calendar. The evidence prefers his own entry for
 *  that date. → { date, variant, title, evidence } | null */
export function countdownFrom(reading) {
  const ahead = list(reading?.ahead).filter((a) => Number(a?.inDays) >= 1 && Number(a?.inDays) <= COUNTDOWN_DAYS && DAY_RE.test(String(a?.date)));
  const big = ahead.filter((a) => bigOf(a)).sort((a, b) => Number(a.inDays) - Number(b.inDays))[0];
  if (!big) return null;
  const variant = bigOf(big);
  const same = ahead.filter((a) => a.date === big.date && bigOf(a) === variant);
  return { date: big.date, variant, title: titleOf(same, variant), evidence: evidenceOf(same) };
}

/** PURE. Christmas Day by the table alone, for a day with no plan stored. */
export function tableCountdown(today, dateSignals) {
  for (let n = 1; n <= COUNTDOWN_DAYS; n++) {
    const d = addDays(today, n);
    const sig = list(dateSignals(d)).find((s) => bigOf(s) === 'xmas');
    if (sig) return { date: d, variant: 'xmas', title: sig.label, evidence: evidenceOf([sig]) };
  }
  return null;
}

/** PURE. The take-off rows that still stand: a take-off with no put-back after it. */
export function standingTakeOffs(rows) {
  const out = new Map();
  for (const r of list(rows)) {
    if (r?.gesture === 'taken-off' && r.date) out.set(r.date, r);
    if (r?.gesture === 'put-back' && r.date) out.delete(r.date);
  }
  return [...out.values()];
}

/** PURE. A take-off of this kind of day's card in the last 30 days, or null. */
export function cooldownFor(kind, rows, today) {
  return standingTakeOffs(rows).find((r) => r.kind === kind && daysBetween(r.date, today) >= 1 && daysBetween(r.date, today) <= TAKE_OFF_COOLDOWN_DAYS) || null;
}

// ---- the slice -------------------------------------------------------------

const WORD_INITIAL = (iso) => weekdayOf(iso)[0];

/** PURE. The beads on the countdown's thread: one for every day from seven
 *  out to the day itself; the last is labelled with the day of the month. */
export function beadsFor(occasion, today) {
  const start = addDays(occasion, -COUNTDOWN_DAYS);
  return Array.from({ length: COUNTDOWN_DAYS + 1 }, (_, i) => {
    const d = addDays(start, i);
    const last = i === COUNTDOWN_DAYS;
    const state = last ? 'day' : d < today ? 'done' : d === today ? 'now' : '';
    return { date: d, label: last ? String(dateOf(d).getDate()) : WORD_INITIAL(d), state };
  });
}

/** PURE. The countdown's own sentence, by code: "Six days, sir. It falls on a Saturday." */
export function countdownSay(daysOut, occasion) {
  const lead = daysOut === 1 ? 'Tomorrow, sir.' : `${NUMBER_WORDS[daysOut] || daysOut} days, sir.`;
  return `${lead} It falls on a ${weekdayOf(occasion)}.`;
}

const keepsakeId = (date) => `k:${date}`;

/**
 * PURE. Home's keepsake for `today`, and today's arrival moment:
 * → { keepsake: {...} | null, moment: {...} | null }
 * `plan`, `yesterday`: the stored plans (or null). `countdown`: today's plan's
 * countdown, else the table's. `takenOff`: dates he took the card off.
 * The day after a big day the card rests and today's own moment gives way to
 * it (mockup 150 frame F: Boxing Day shows only "That was Christmas, sir.").
 */
export function keepsakeView({ today, plan, yesterday, countdown, takenOff = [] }) {
  const off = new Set(list(takenOff));
  const todayMoment = plan?.moment && plan.hello?.id ? plan.moment : null;
  const yMoment = yesterday?.moment?.size === 'takeover' ? yesterday.moment : null;
  const afterBig = yMoment && (yMoment.variant === 'xmas' || yMoment.variant === 'bday') && !off.has(addDays(today, -1));
  let keepsake = null;
  let moment = null;

  if (todayMoment && !afterBig) {
    if (todayMoment.size === 'takeover') {
      keepsake = {
        id: keepsakeId(today), state: 'day', date: today, title: todayMoment.title, meta: 'Today',
        lines: list(todayMoment.lines).length ? todayMoment.lines : sentences(todayMoment.line), line: todayMoment.line,
        evidence: todayMoment.evidence || null, variant: todayMoment.variant, takenOff: off.has(today), dress: null,
      };
    }
    if (!off.has(today)) {
      moment = todayMoment.size === 'takeover'
        ? { helloId: `${plan.hello.id}:first`, size: 'takeover', variant: todayMoment.variant, date: today, dateLine: dayLine(today), title: todayMoment.title, line: todayMoment.line, lines: keepsake.lines, then: todayMoment.then || null, evidence: todayMoment.evidence || null }
        : { helloId: `${plan.hello.id}:first`, size: 'line', variant: todayMoment.variant, date: today, mark: todayMoment.mark ?? null, title: todayMoment.title, line: todayMoment.line, evidence: todayMoment.evidence || null };
    }
  }
  if (!keepsake && yMoment && !off.has(addDays(today, -1))) {
    const short = shortTitle(yMoment.title);
    keepsake = {
      id: keepsakeId(addDays(today, -1)), state: 'after', date: addDays(today, -1), title: short, meta: 'Yesterday',
      lines: [`That was ${lowerFirst(short)}, sir.`], line: `That was ${lowerFirst(short)}, sir.`, sub: 'I hope it was a good one.',
      leavesAt: endOfISO(today), evidence: null, variant: yMoment.variant, takenOff: off.has(today), dress: null,
    };
  }
  if (!keepsake && countdown && DAY_RE.test(String(countdown.date))) {
    const daysOut = daysBetween(today, countdown.date);
    if (daysOut >= 1 && daysOut <= COUNTDOWN_DAYS) {
      keepsake = {
        id: keepsakeId(countdown.date), state: 'countdown', date: countdown.date, title: shortTitle(countdown.title), meta: weekdayOf(countdown.date),
        daysOut, rollFrom: daysOut < COUNTDOWN_DAYS ? daysOut + 1 : null, beads: beadsFor(countdown.date, today),
        say: countdownSay(daysOut, countdown.date), evidence: countdown.evidence || null, variant: countdown.variant, takenOff: off.has(today), dress: null,
      };
    }
  }
  return { keepsake, moment };
}

// ---- taken off: the store ----------------------------------------------------

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const storePath = () => path.join(dataRoot(), 'own-accord', 'keepsake.json');

export async function readTakenOff() {
  try {
    const s = JSON.parse(await readFile(storePath(), 'utf8'));
    return s && typeof s === 'object' && s.takenOff && typeof s.takenOff === 'object' ? s.takenOff : {};
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return {};
    throw e;
  }
}
async function writeTakenOff(map) {
  await mkdir(path.dirname(storePath()), { recursive: true });
  const tmp = `${storePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ takenOff: map }, null, 2), 'utf8');
  await rename(tmp, storePath());
}

/** He took today's card and moment off. One record on the inbox rails
 *  (filed, with undoData) and one ledger row. Twice is once. */
export async function takeOff(now = new Date()) {
  const { todayISO } = await import('./briefState.js');
  const { createRecord, getRecord } = await import('./inboxStore.js');
  const { appendLedger } = await import('./ownAccordLedger.js');
  const today = todayISO(now);
  const map = await readTakenOff();
  if (map[today]?.recordId) {
    const rec = await getRecord(map[today].recordId).catch(() => null);
    if (rec && rec.status === 'filed') return { record: rec, changed: false };
  }
  const slice = await viewFor(now);
  const k = slice.keepsake;
  const title = k?.title || 'the day';
  const at = now.toISOString();
  const record = await createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'own-accord',
    text: `Taken off for today: ${title}`,
    source: 'own-accord',
    mode: 'auto',
    status: 'filed',
    auto: false,
    createdAt: at,
    filedAt: at,
    destination: 'Home',
    undoData: { kind: 'own-accord-take-off', date: today },
    decision: { route: 'own-accord-take-off', confidence: 'high', title: 'Taken off for today.', reason: 'His tap on the card.', payload: { date: today, keepsake: k?.id || null } },
  });
  await writeTakenOff({ ...map, [today]: { at, recordId: record.id, keepsake: k?.id || null } });
  const plan = await (await import('./noticing.js')).readPlan(today).catch(() => null);
  await appendLedger({ date: today, gesture: 'taken-off', kind: plan?.kind || null, evidence: plan?.evidence || [], label: title, what: k?.state || 'moment', ref: record.id, source: 'him', at });
  return { record, changed: true };
}

/** Undo of a take-off (lib/inbox.js undoRoute). Only that date changes. */
export async function putBack(date, now = new Date()) {
  const { appendLedger } = await import('./ownAccordLedger.js');
  const map = await readTakenOff();
  if (!map[date]) return 'left the day as it was';
  const { [date]: _gone, ...rest } = map;
  await writeTakenOff(rest);
  await appendLedger({ date, gesture: 'put-back', source: 'him', at: now.toISOString() });
  return 'put the card back on Home';
}

/** The keepsake and the moment for `now`, read from the stored plans. Read only. */
export async function viewFor(now = new Date()) {
  const { getOwnTouches, readAllowedPlan: readPlan } = await import('./ownTouches.js');
  // the card and the arrival are the day's word; with that switch off neither shows
  if (!getOwnTouches().talk) return { keepsake: null, moment: null };
  const { todayISO } = await import('./briefState.js');
  const { dateSignals } = await import('./publicHolidays.js');
  const today = todayISO(now);
  const [plan, yesterday, map] = await Promise.all([readPlan(today), readPlan(addDays(today, -1)), readTakenOff()]);
  // a plan written before Phase 2 carries no countdown: the table answers for it
  const countdown = plan && 'countdown' in plan ? plan.countdown : tableCountdown(today, dateSignals);
  return keepsakeView({ today, plan, yesterday, countdown, takenOff: Object.keys(map) });
}
