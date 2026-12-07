import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { backupFile } from './backup.js';
import { localDateISO } from './localDate.js';
import {
  CATALOGUE, STRANDS, STRAND_NAMES, FOCUS_DAYS, DAY_ONE, ASK_QUESTIONS, STYLES, STYLE_KEYS, TRY_REPLIES, focusById,
} from './leaderFocus.js';
import { readLeaderState, updateLeaderState, MOMENT_ANY } from './leader.js';

// THE LEADER, BUILT AROUND HIS GROWTH (mockup 124, approved 6 Dec 2026;
// design/LEADER-124-BUILD.md).
//
// The loop: one focus at a time (14 days, one strand), one line to try each
// day, one tap for how it went, and each try lands as a block under its
// strand. A rehearsal counts as practice. Every 28 days a look back. Once a
// month he asks one person one question. Now and then an old focus returns.
//
// TWO STORES, the Repertoire's split (plan decision 1):
//   - server/data/leader-growth.json is the operational state (this file
//     reads and writes it, atomically, under one lock);
//   - Wiki/Leader/Growth Log.md is the record he can read: one dated plain
//     line per event, newest first, written by code after the state.
//
// Everything below the store is PURE: state and date in, a view out, so the
// rules (day N of 14, the proposals, the return days, the look back, the ask,
// the fading work list) are tested without a clock or a disk.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_PATH = () => path.join(dataRoot(), 'leader-growth.json');

export const GROWTH_LOG_REL = 'Wiki/Leader/Growth Log.md';
const LOG_HEADER = `# Growth Log

Every focus you started, every try and rehearsal, and what you heard back.
Nova writes one line per event here; newest first.
`;

/* --------------------------------- dates ---------------------------------- */

// Local calendar dates as YYYY-MM-DD strings. The arithmetic runs on the date
// parts in UTC so a daylight-saving change can never make a day 23 hours long.
const parts = (iso) => String(iso).split('-').map(Number);
const utcOf = (iso) => { const [y, m, d] = parts(iso); return Date.UTC(y, m - 1, d); };
const pad = (n) => String(n).padStart(2, '0');

export function addDays(iso, n) {
  const t = new Date(utcOf(iso) + n * 86_400_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// b minus a, in whole days
export function daysBetween(a, b) {
  return Math.round((utcOf(b) - utcOf(a)) / 86_400_000);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (iso) => MONTHS[parts(iso)[1] - 1] || null;

/* --------------------------------- store ---------------------------------- */

export const EMPTY_GROWTH = () => ({
  guideSeen: false,
  guideSeenAt: null,
  // { id, catalogueId, strand, startedOn, at, receiptId, logLine,
  //   endedOn?, endedHow?: 'switched', queuedOn?, queueLogLine? }
  focuses: [],
  // the focus he chose from the look back while one was running: it starts
  // on the day after that one's day 14 (promoteNext).
  // { id, catalogueId, strand, queuedOn, at, receiptId, logLine, afterFocusId }
  next: null,
  // { id, date, kind: landed|half|flat|reh, via: tap|nova|rehearsal, focusId,
  //   strand, line, note, at, receiptId, logLine, who? }
  tries: [],
  // { id, date, focusId, line, note, at, receiptId, logLine }
  skips: [],
  // { date, focusId }: the days an old focus came back for one try
  returns: [],
  // { id, question, answer, date, askedAt, receiptId, logLine }
  answers: [],
  // { id, date, createdAt, from, sees, style, thenNow, next, counts }
  lookBacks: [],
  lookBackAttempt: null,
  // only ever what he set himself (POST known); never inferred
  knownFor: null,
});

const arr = (v) => (Array.isArray(v) ? v : []);

// A file that cannot be read or parsed is never read as empty: the screen
// would show Day one over his history, and the next write would wipe it. The
// read throws (the GET says why), every write refuses, and the file is kept
// as it is for him (or a backup) to mend.
const unreadable = (cause) => Object.assign(
  new Error(`leader-growth.json could not be read (${cause}), so nothing was written over it`),
  { status: 503, unreadable: true },
);
let lastUnreadable = null;
function logUnreadable(e) {
  if (e.message === lastUnreadable) return;
  lastUnreadable = e.message;
  console.error(`leader growth: ${e.message}`);
}

export async function readGrowth() {
  if (!existsSync(STATE_PATH())) return EMPTY_GROWTH();
  let raw;
  try {
    raw = JSON.parse(await readFile(STATE_PATH(), 'utf8'));
  } catch (e) {
    const err = unreadable(e.message);
    logUnreadable(err);
    throw err;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    const err = unreadable('it does not hold an object');
    logUnreadable(err);
    throw err;
  }
  const base = EMPTY_GROWTH();
  return {
    ...base,
    guideSeen: raw.guideSeen === true,
    guideSeenAt: raw.guideSeenAt || null,
    focuses: arr(raw.focuses),
    next: raw.next && typeof raw.next === 'object' && raw.next.id && focusById(raw.next.catalogueId) ? raw.next : null,
    tries: arr(raw.tries),
    skips: arr(raw.skips),
    returns: arr(raw.returns),
    answers: arr(raw.answers),
    lookBacks: arr(raw.lookBacks),
    lookBackAttempt: raw.lookBackAttempt || null,
    knownFor: raw.knownFor && typeof raw.knownFor === 'object' && raw.knownFor.text ? raw.knownFor : null,
  };
}

async function writeGrowth(state) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${STATE_PATH()}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
    await rename(tmp, STATE_PATH());
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

// Read, change, write, under one lock: two taps landing together cannot
// clobber each other. `fn` may return a value, which is handed back. An
// unreadable store throws before `fn` runs, so nothing is written over it.
let lock = Promise.resolve();
export function updateGrowth(fn) {
  const run = lock.catch(() => {}).then(async () => {
    const state = await readGrowth();
    const out = await fn(state);
    await writeGrowth(state);
    return out;
  });
  lock = run.catch(() => {});
  return run;
}

/* ------------------------------- the vault log ----------------------------- */

// One dated plain line per event, newest first under the heading, the page
// created with its heading when missing (the Repertoire Log's shape).
// `replaces`: the exact line this event supersedes (a re-marked try), taken
// out in the same write so the page never holds two contradicting lines.
// A line put back by a Redo goes where it stood: right above `above` (the
// line of the event just before it), else at the top of its own day, never
// above newer days.
export async function writeLogLine(vaultPath, line, { replaces = null, above = null, atDay = false } = {}) {
  if (!vaultPath || !line) return false;
  const full = path.join(vaultPath, GROWTH_LOG_REL);
  await mkdir(path.dirname(full), { recursive: true });
  const had = existsSync(full);
  const raw = had ? await readFile(full, 'utf8') : LOG_HEADER;
  if (had) await backupFile(full);
  const lines = raw.split('\n');
  if (replaces) { const i = lines.indexOf(replaces); if (i !== -1) lines.splice(i, 1); }
  const day = atDay || above ? /^- (\d{4}-\d{2}-\d{2})/.exec(line)?.[1] : null;
  const anchor = above ? lines.indexOf(above) : -1;
  const first = anchor !== -1 ? anchor : lines.findIndex((l) => l.startsWith('- ') && (!day || (/^- (\d{4}-\d{2}-\d{2})/.exec(l)?.[1] || '') <= day));
  lines.splice(first === -1 ? lines.length : first, 0, line);
  await writeFile(full, `${lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`, 'utf8');
  return true;
}

// The exact reverse: the line out (its first exact match), and the line it
// replaced back in, if there was one.
export async function removeLogLine(vaultPath, line, { restore = null } = {}) {
  if (!vaultPath || !line) return false;
  const full = path.join(vaultPath, GROWTH_LOG_REL);
  if (!existsSync(full)) return false;
  const raw = await readFile(full, 'utf8');
  const lines = raw.split('\n');
  const i = lines.indexOf(line);
  if (i === -1 && !restore) return false;
  if (i !== -1) lines.splice(i, 1);
  if (restore && !lines.includes(restore)) {
    const first = lines.findIndex((l) => l.startsWith('- '));
    lines.splice(first === -1 ? lines.length : first, 0, restore);
  }
  await backupFile(full);
  await writeFile(full, `${lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`, 'utf8');
  return i !== -1;
}

const flat = (s, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const KIND_WORDS = { landed: 'landed', half: 'half landed', flat: 'fell flat', reh: 'rehearsed' };

// The log's wording, one place. Plain, dated, no model in it.
export const logLines = {
  focus: (date, f, from = null) => `- ${date} · Started a focus: ${f.title} (${STRAND_NAMES[f.strand]}, ${FOCUS_DAYS} days)${from ? `, in place of ${from}` : ''}`,
  queued: (date, f, after, startsOn) => `- ${date} · Chose the next focus: ${f.title} (${STRAND_NAMES[f.strand]}, ${FOCUS_DAYS} days), to start on ${startsOn} when ${after} ends`,
  try: (date, strand, kind, line, via, note) => {
    const what = line ? `tried "${flat(line, 200)}"` : 'tried the focus';
    const how = KIND_WORDS[kind] || kind;
    const told = via === 'nova' ? ' (told Nova)' : '';
    return `- ${date} · ${STRAND_NAMES[strand]} · ${what} · ${how}${told}${flat(note) ? ` · ${flat(note)}` : ''}`;
  },
  rehearsal: (date, strand, who) => `- ${date} · ${STRAND_NAMES[strand]} · rehearsed${flat(who, 80) ? ` with ${flat(who, 80)}` : ''}`,
  skip: (date, strand, line, note) => `- ${date} · ${STRAND_NAMES[strand]} · did not get the chance${line ? ` to try "${flat(line, 200)}"` : ''}${flat(note) ? ` · ${flat(note)}` : ''}`,
  ask: (date, question, answer) => `- ${date} · Asked someone "${question}" · ${flat(answer, 600)}`,
  verdict: (date, text, verdict, tell) => `- ${date} · Look back: "${flat(text, 240)}" · ${verdict === 'y' ? 'that is right' : 'that is wrong'}${flat(tell) ? ` · ${flat(tell)}` : ''}`,
  known: (date, text) => `- ${date} · Wants to be known for: "${flat(text, 240)}"`,
  work: (date, text, action) => `- ${date} · Work: "${flat(text, 200)}" · ${action === 'sorted' ? 'sorted, off the list' : 'taken off as wrong'}`,
  lookBack: (date, strength, blind) => `- ${date} · Look back${strength ? ` · a strength: ${flat(strength, 240)}` : ''}${blind ? ` · a blind spot: ${flat(blind, 240)}` : ''}`,
};

/* --------------------------------- focuses --------------------------------- */

const byStart = (a, b) => (a.startedOn === b.startedOn ? String(a.at || '').localeCompare(String(b.at || '')) : a.startedOn.localeCompare(b.startedOn));
export const sortedFocuses = (state) => arr(state?.focuses).filter((f) => f && f.startedOn && focusById(f.catalogueId)).sort(byStart);

// The focus he is in today: the latest one that has started. Null before any.
export function currentFocusOf(state, today) {
  const started = sortedFocuses(state).filter((f) => f.startedOn <= today);
  return started.length ? started[started.length - 1] : null;
}

export const focusDay = (f, today) => daysBetween(f.startedOn, today) + 1;
// The day it stopped: the first day after its 14, or the day he switched
// away from it (a switch ends the old focus at once, never queues the new).
export const focusEndsOn = (f) => f.endedOn || addDays(f.startedOn, FOCUS_DAYS);
export const focusDone = (f, today) => focusDay(f, today) > FOCUS_DAYS || (!!f.endedOn && f.endedOn <= today);
const switchedAway = (f) => f.endedHow === 'switched';

export function activeFocusOf(state, today) {
  const f = currentFocusOf(state, today);
  return f && !focusDone(f, today) ? f : null;
}

// The focus waiting to start, as the screen reads it: what it is, the day it
// starts, and the receipt its Undo takes back.
export function nextView(state) {
  const n = state?.next;
  const c = n ? focusById(n.catalogueId) : null;
  if (!c) return null;
  const after = arr(state?.focuses).find((f) => f.id === n.afterFocusId);
  return { id: n.id, catalogueId: c.id, strand: c.strand, title: c.title, startsOn: after ? focusEndsOn(after) : null, receiptId: n.receiptId || null };
}

export function focusView(state, today) {
  const f = currentFocusOf(state, today);
  if (!f) return null;
  const c = focusById(f.catalogueId);
  const done = focusDone(f, today);
  return {
    id: f.id,
    catalogueId: c.id,
    strand: c.strand,
    title: c.title,
    about: c.about,
    moves: [...c.moves],
    day: Math.min(FOCUS_DAYS, Math.max(1, focusDay(f, today))),
    of: FOCUS_DAYS,
    startedAt: f.startedOn,
    done,
    next: done ? null : nextView(state),
  };
}

/* -------------------------------- proposals -------------------------------- */

// How much each strand has been practised: every try and rehearsal counts.
export function practisedByStrand(state) {
  const n = Object.fromEntries(STRANDS.map((s) => [s, 0]));
  for (const t of arr(state?.tries)) if (n[t.strand] != null) n[t.strand] += 1;
  return n;
}

// Catalogue ids of the focuses that have run their 14 days, with the day each
// last ended. One he switched away from was not finished.
export function finishedFocuses(state, today) {
  const out = new Map();
  for (const f of sortedFocuses(state)) {
    if (switchedAway(f)) continue;
    const ends = focusEndsOn(f);
    if (ends <= today) out.set(f.catalogueId, ends);
  }
  return out;
}

const proposalOf = (c) => ({ catalogueId: c.id, strand: c.strand, title: c.title, about: c.about });

// Day one: the four in DAY_ONE, in that order. After a focus is done: one per
// strand, least-practised strand first, each strand's next focus in catalogue
// order skipping the ones he has finished; once a strand's four are all
// finished, the one he finished longest ago comes round again. `exclude`
// keeps the running or queued focus out of the list.
export function proposalsFor(state, today, { exclude = [] } = {}) {
  if (!sortedFocuses(state).length) return DAY_ONE.map((id) => proposalOf(focusById(id)));
  const counts = practisedByStrand(state);
  const finished = finishedFocuses(state, today);
  const skip = new Set(exclude);
  const order = [...STRANDS].sort((a, b) => counts[a] - counts[b] || STRANDS.indexOf(a) - STRANDS.indexOf(b));
  const out = [];
  for (const s of order) {
    const pool = CATALOGUE.filter((c) => c.strand === s && !skip.has(c.id));
    const fresh = pool.find((c) => !finished.has(c.id));
    const again = fresh || [...pool].sort((a, b) => String(finished.get(a.id)).localeCompare(String(finished.get(b.id))))[0];
    if (again) out.push(proposalOf(again));
  }
  return out;
}

/* --------------------------------- strands --------------------------------- */

const tryView = (t) => ({ id: t.id, date: t.date, kind: t.kind, via: t.via, focusId: t.focusId });

// Every block under its strand, oldest first (the row reads left to right).
export function strandsView(state) {
  const out = Object.fromEntries(STRANDS.map((s) => [s, []]));
  const all = [...arr(state?.tries)].sort((a, b) => (a.date === b.date ? String(a.at).localeCompare(String(b.at)) : a.date.localeCompare(b.date)));
  for (const t of all) if (out[t.strand]) out[t.strand].push(tryView(t));
  return out;
}

/* ----------------------------------- ask ----------------------------------- */

export const ASK_AFTER_DAYS = 7;
export const ASK_EVERY_DAYS = 28;

// Due once he has had a focus for a week, and he has not asked anyone in the
// last 28 days. Asked today: the answer, with its receipt.
export function askView(state, today) {
  const answers = arr(state?.answers);
  const todays = answers.filter((a) => a.date === today).pop();
  if (todays) return { askedToday: { id: todays.id, question: todays.question, answer: todays.answer, receiptId: todays.receiptId || null } };
  const first = sortedFocuses(state)[0];
  if (!first || first.startedOn > today || daysBetween(first.startedOn, today) < ASK_AFTER_DAYS) return null;
  if (answers.some((a) => a.date <= today && daysBetween(a.date, today) < ASK_EVERY_DAYS)) return null;
  return { due: true, questions: [...ASK_QUESTIONS] };
}

// `date` is the local day he asked (askedAt is a UTC stamp: before 10:00 in
// AEST its own date is yesterday's), so the screen says "Asked today" truly.
export const answersView = (state) => [...arr(state?.answers)]
  .sort((a, b) => String(b.askedAt).localeCompare(String(a.askedAt)))
  .map((a) => ({ id: a.id, question: a.question, answer: a.answer, askedAt: a.askedAt, date: a.date || (a.askedAt ? localDateISO(new Date(a.askedAt)) : null) }));

/* ------------------------------- return days ------------------------------- */

// An ended focus comes back for one try 7, then 21, then 49 days after it
// ended or last returned. Never two return days within 7 days of each other,
// never in the first 3 days of a new focus, and only while a focus is running.
export const RETURN_GAPS = Object.freeze([7, 21, 49]);
export const RETURN_SPACING_DAYS = 7;
export const RETURN_QUIET_START_DAYS = 3;

export function pickReturn(state, today) {
  const active = activeFocusOf(state, today);
  if (!active) return null;
  const focuses = sortedFocuses(state);
  const returns = arr(state?.returns);
  const view = (f) => {
    const c = focusById(f.catalogueId);
    return { focusId: f.id, catalogueId: c.id, title: c.title, strand: c.strand, month: monthName(f.startedOn), focus: f };
  };
  // a return already chosen for today stands (a forced re-run keeps it)
  const chosen = returns.find((r) => r.date === today);
  if (chosen) {
    const f = focuses.find((x) => x.id === chosen.focusId);
    return f ? view(f) : null;
  }
  if (focusDay(active, today) <= RETURN_QUIET_START_DAYS) return null;
  if (returns.some((r) => r.date < today && daysBetween(r.date, today) < RETURN_SPACING_DAYS)) return null;
  let best = null;
  for (const f of focuses) {
    if (f.id === active.id || f.catalogueId === active.catalogueId || switchedAway(f)) continue;
    const ends = focusEndsOn(f);
    if (ends > today) continue;
    const mine = returns.filter((r) => r.focusId === f.id && r.date < today).map((r) => r.date).sort();
    if (mine.length >= RETURN_GAPS.length) continue;
    const base = mine.length ? mine[mine.length - 1] : ends;
    const due = addDays(base, RETURN_GAPS[mine.length]);
    if (due > today) continue;
    if (!best || due < best.due || (due === best.due && f.startedOn < best.f.startedOn)) best = { f, due };
  }
  return best ? view(best.f) : null;
}

/* ------------------------------ today's line -------------------------------- */

// What today's daily line is FOR (leader.js generateDailyLead writes it).
// Null when no focus is running: then there is no line at all. A skipped
// yesterday (a skip and no try) repeats yesterday's line, word for word, when
// it belonged to the same focus. Otherwise a return day, when one is due, or
// the focus itself. `lineFocusId` is the focus a try at today's line counts
// under; `newReturn` says a return day must be recorded.
export function planDailyLine(state, leaderState, today) {
  const active = activeFocusOf(state, today);
  if (!active) return null;
  const focuses = arr(state?.focuses);
  const yesterday = addDays(today, -1);
  const prev = arr(leaderState?.daily).find((d) => d && d.date === yesterday && d.kind === 'try');
  const skipped = arr(state?.skips).some((k) => k.date === yesterday) && !arr(state?.tries).some((t) => t.date === yesterday && t.kind !== 'reh');
  if (prev && skipped && prev.focusId === active.id && prev.line) {
    const back = prev.returnOf ? focuses.find((f) => f.id === prev.returnOf.focusId) : null;
    if (!prev.returnOf || back) {
      return { active, repeat: prev, returnOf: prev.returnOf || null, lineFocusId: back ? back.id : active.id, catalogueId: back ? back.catalogueId : active.catalogueId, newReturn: false };
    }
  }
  const pick = pickReturn(state, today);
  if (pick) {
    return {
      active, repeat: null,
      returnOf: { focusId: pick.focusId, title: pick.title, strand: pick.strand, month: pick.month },
      lineFocusId: pick.focusId, catalogueId: pick.catalogueId,
      newReturn: !arr(state?.returns).some((r) => r.date === today),
    };
  }
  return { active, repeat: null, returnOf: null, lineFocusId: active.id, catalogueId: active.catalogueId, newReturn: false };
}

/* -------------------------------- look back -------------------------------- */

export const LOOK_BACK_DAYS = 28;
export const LOOK_BACK_MIN_TRIES = 4;
export const LOOK_BACK_PUSH_DAYS = 7;

// The window the next look back covers: from the first focus's start, or from
// the moment the previous look back was written.
export function lookBackWindow(state) {
  const first = sortedFocuses(state)[0];
  if (!first) return null;
  const prev = arr(state?.lookBacks).filter((l) => l && l.date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  return prev
    ? { fromDate: prev.date, fromAt: prev.createdAt || null, base: addDays(prev.date, LOOK_BACK_DAYS) }
    : { fromDate: first.startedOn, fromAt: null, base: addDays(first.startedOn, LOOK_BACK_DAYS) };
}

export function inWindow(t, w, today) {
  if (!t?.date || t.date > today) return false;
  if (w.fromAt) return String(t.at || '') > w.fromAt;
  return t.date >= w.fromDate;
}

// Due 28 days after the first focus started, then 28 after the previous look
// back. Fewer than 4 tries in the window pushes the date on by 7 days at a
// time, so the screen can say when it will come.
export function lookBackDue(state, today) {
  const w = lookBackWindow(state);
  if (!w) return { due: false, nextOn: null, count: 0 };
  const count = arr(state?.tries).filter((t) => inWindow(t, w, today)).length;
  let nextOn = w.base;
  if (count < LOOK_BACK_MIN_TRIES) while (nextOn <= today) nextOn = addDays(nextOn, LOOK_BACK_PUSH_DAYS);
  return { due: nextOn <= today && count >= LOOK_BACK_MIN_TRIES, nextOn, count, window: w };
}

// WHAT THE LOOK BACK READS (plan decision 9): the window's tries and their
// notes, his own turns in the rehearsals he finished, and the ask answers.
// Every quotable line carries an id, so the model can only point at one;
// code takes the words from the record, verbatim.
export function lookBackInputs(state, practiceState, today) {
  const due = lookBackDue(state, today);
  const w = due.window;
  if (!w) return null;
  const tries = arr(state?.tries).filter((t) => inWindow(t, w, today))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const quotes = [];
  for (const t of tries) if (t.note) quotes.push({ id: t.id, text: t.note, date: t.date, from: 'note' });
  const turns = [];
  for (const [sid, sc] of Object.entries(practiceState?.scenes || {})) {
    if (!sc || !sc.ended || sc.undone) continue;
    const who = sc.adhoc?.who || sc.scenario || 'a rehearsal';
    arr(sc.turns).forEach((turn, i) => {
      // a line he took back ("Try again") is not his: never quoted to him
      if (turn?.who !== 'you' || turn.taken || !turn.text || !turn.at) return;
      const date = localDateISO(new Date(turn.at));
      if (!inWindow({ date, at: turn.at }, w, today)) return;
      // the quote is his words whole; only what the model is shown is capped
      const q = { id: `turn:${sid}:${i}`, text: String(turn.text).trim(), date, from: 'rehearsal', with: who };
      turns.push(q);
      quotes.push(q);
    });
  }
  const answers = arr(state?.answers).filter((a) => inWindow({ date: a.date, at: a.askedAt }, w, today));
  quotes.sort((a, b) => a.date.localeCompare(b.date));
  return {
    window: w,
    tries,
    turns,
    answers,
    quotes,
    counts: { tries: tries.filter((t) => t.kind !== 'reh').length, rehearsals: tries.filter((t) => t.kind === 'reh').length },
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export function basisLine({ tries = 0, rehearsals = 0 } = {}) {
  const bits = [];
  if (tries) bits.push(plural(tries, 'try', 'tries'));
  if (rehearsals) bits.push(plural(rehearsals, 'rehearsal', 'rehearsals'));
  return bits.length ? `From ${bits.join(' and ')}` : null;
}

// AN OBSERVATION'S OWN BASIS (mockup 124: "From 3 tries that landed", "From
// 2 tries that half landed or fell flat"): code counts, by kind, the tries
// the model said show it, and adds the rehearsals ("and 1 rehearsal").
const KIND_ORDER = Object.freeze(['landed', 'half', 'flat']);
const orList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}` : xs[0]);
export function basisByKind(tries = []) {
  const kinds = KIND_ORDER.filter((k) => tries.some((t) => t.kind === k));
  const n = tries.filter((t) => KIND_ORDER.includes(t.kind)).length;
  const reh = tries.filter((t) => t.kind === 'reh').length;
  const bits = [];
  if (n) bits.push(`${plural(n, 'try', 'tries')} that ${orList(kinds.map((k) => KIND_WORDS[k]))}`);
  if (reh) bits.push(plural(reh, 'rehearsal', 'rehearsals'));
  return bits.length ? `From ${bits.join(' and ')}` : null;
}

// The look back's sentences, as short as the mockup's: a strength or a blind
// spot is one sentence of at most 16 words, the style at most 22, and none
// quotes him (his words belong in Then and now, verbatim, where code checks
// them). One over its cap or holding a quotation mark is dropped, never cut.
export const SEE_MAX_WORDS = 16;
export const STYLE_MAX_WORDS = 22;
const QUOTE_MARKS = /["\u201c\u201d\u2018\u00ab\u00bb]/;
export function shortSentence(v, maxWords) {
  const t = String(v ?? '').replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim();
  if (!t || /^null$/i.test(t) || QUOTE_MARKS.test(t)) return null;
  return (t.match(/\S+/g) || []).length <= maxWords ? t : null;
}

export function buildLookBackPrompt(inputs, { lens = '', knownFor = null, today, focusTitle = (id) => id } = {}) {
  const tryLines = inputs.tries.map((t) => `- [${t.id}] ${t.date} · ${STRAND_NAMES[t.strand]} · ${focusTitle(t.focusId)} · ${KIND_WORDS[t.kind]}${t.via === 'nova' ? ' (told Nova)' : ''}${t.line ? ` · line "${t.line}"` : ''}${t.note ? ` · he said "${t.note}"` : ''}`);
  const turnLines = inputs.turns.map((q) => `- [${q.id}] ${q.date} · rehearsing with ${q.with} · he said "${flat(q.text, 400)}"`);
  const answerLines = inputs.answers.map((a) => `- ${a.date} · he asked someone "${a.question}" · they said "${flat(a.answer, 400)}"`);
  const catalogue = CATALOGUE.map((c) => `- ${c.id}: ${c.title} (${STRAND_NAMES[c.strand]})`).join('\n');
  const styles = STYLE_KEYS.map((k) => `${k} (${STYLES[k]})`).join(', ');
  return `${lens}

You are the LEADER inside Nova, writing Hayden's look back: what four weeks of practice at leading show. Today is ${today}; the window began ${inputs.window.fromDate}. You only interpret. Code writes every count and checks every id you give.

HIS TRIES AND REHEARSALS IN THE WINDOW (oldest first):
${tryLines.join('\n') || '- (none)'}

HIS OWN WORDS IN THE REHEARSALS HE FINISHED:
${turnLines.join('\n') || '- (none)'}

WHAT PEOPLE TOLD HIM WHEN HE ASKED:
${answerLines.join('\n') || '- (none)'}
${knownFor ? `\nHE WANTS TO BE KNOWN FOR: "${knownFor}"\n` : ''}
THE FOCUS CATALOGUE:
${catalogue}

RULES:
- "strength": {"text": one short sentence to him, second person, at most ${SEE_MAX_WORDS} words, about something he now does well, "tryIds": the [ids] above that show it (tries, or rehearsal lines)}. Null if the evidence shows none.
- "blind": {"text": one short sentence to him, at most ${SEE_MAX_WORDS} words, about a pattern that costs him, "tryIds": the [ids] that show it}. Null if none shows.
- Never quote him in these, and use no quotation marks: say what he does, in your own words. His own words appear elsewhere, picked by "thenId" and "nowId".
- The length and tone to match, as examples only: a strength "You put the point first now, before the reasons." A blind spot "When someone pushes, you add an apology and the point gets argued."
- "styleTags": for each try id above whose note or line shows how he led, one style key from: ${styles}. Leave out any you cannot tell.
- "styleText": at most ${STYLE_MAX_WORDS} words, no quotation marks, on how he leads from those tags, shaped like this example: "You mostly set the pace yourself. With the newest person, coaching may land better." Null if there are no tags.
- "thenId" and "nowId": the [ids] of two of HIS OWN lines above (a note or a rehearsal turn), an earlier one and a later one, that show a change. Null when there is no such pair.
- "nextCatalogueId": the id of the catalogue focus that would help him most next.
- Plain words, sentence case, no dashes, no markdown. Never invent a quote, a count or a person.

Output ONLY a JSON object, no code fences, no commentary:
{"strength":{"text":"...","tryIds":["<id>"]},"blind":{"text":"...","tryIds":["<id>"]},"styleTags":{"<try id>":"<style key>"},"styleText":"...","thenId":"...","nowId":"...","nextCatalogueId":"..."}`;
}

// Code checks the model's look back and writes everything it can count
// itself: the basis lines, the style counts, the then and now words (taken
// verbatim from the records the ids point at), and the next focus (checked
// against the catalogue, else the least-practised strand's next focus).
export function normaliseLookBack(raw, inputs, state, { today, now = new Date(), id }) {
  if (!raw || typeof raw !== 'object' || !inputs) return null;
  // the tries an observation stands on: try ids, and rehearsal lines counted
  // as the rehearsal they were said in
  const byId = new Map(inputs.tries.map((t) => [t.id, t]));
  const rehOf = (qid) => {
    const m = /^turn:([^:]+):\d+$/.exec(String(qid));
    return m ? inputs.tries.find((t) => t.kind === 'reh' && t.sessionId === m[1]) || null : null;
  };
  const support = (ids) => {
    const out = new Map();
    for (const qid of Array.isArray(ids) ? ids : []) {
      const t = byId.get(String(qid)) || rehOf(qid);
      if (t) out.set(t.id, t);
    }
    return [...out.values()];
  };
  const sees = [];
  for (const key of ['strength', 'blind']) {
    const o = raw[key];
    const text = shortSentence(o && typeof o === 'object' ? o.text : o, SEE_MAX_WORDS);
    const backing = support(o && typeof o === 'object' ? o.tryIds : null);
    // no evidence named, no observation: code cannot say what it is from
    if (text && backing.length) sees.push({ key, text, basis: basisByKind(backing), verdict: null, tryIds: backing.map((t) => t.id) });
  }

  const ids = new Set(inputs.tries.map((t) => t.id));
  const counts = Object.fromEntries(STYLE_KEYS.map((k) => [k, 0]));
  let tagged = 0;
  const tags = raw.styleTags && typeof raw.styleTags === 'object' && !Array.isArray(raw.styleTags) ? raw.styleTags : {};
  for (const [tid, key] of Object.entries(tags)) {
    const k = String(key || '').toLowerCase().trim();
    if (!ids.has(tid) || counts[k] == null) continue;
    counts[k] += 1;
    tagged += 1;
  }
  let style = null;
  if (tagged) {
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
    const taggedReh = Object.keys(tags).filter((tid) => byId.get(tid)?.kind === 'reh' && counts[String(tags[tid] || '').toLowerCase().trim()] != null).length;
    style = { counts, text: shortSentence(raw.styleText, STYLE_MAX_WORDS) || `Mostly ${STYLES[top].toLowerCase()}.`, basis: basisLine({ tries: tagged - taggedReh, rehearsals: taggedReh }), verdict: null };
  }

  const quote = (qid) => inputs.quotes.find((q) => q.id === String(qid || '')) || null;
  const then = quote(raw.thenId);
  const nowQ = quote(raw.nowId);
  const thenNow = then && nowQ && then.id !== nowQ.id && then.date <= nowQ.date
    ? { then: { text: then.text, date: then.date, from: then.from }, now: { text: nowQ.text, date: nowQ.date, from: nowQ.from } }
    : null;

  const running = currentFocusOf(state, today);
  const exclude = running && !focusDone(running, today) ? [running.catalogueId, ...(state?.next?.catalogueId ? [state.next.catalogueId] : [])] : [];
  const pick = focusById(raw.nextCatalogueId);
  const nextC = pick && !exclude.includes(pick.id) ? pick : focusById(proposalsFor(state, today, { exclude })[0]?.catalogueId);
  const next = nextC ? { catalogueId: nextC.id, strand: nextC.strand, title: nextC.title } : null;

  if (!sees.length && !style && !thenNow) return null;
  return { id, date: today, createdAt: now.toISOString(), from: inputs.window.fromDate, sees, style, thenNow, next, counts: { ...inputs.counts } };
}

export function lookBackView(state, today) {
  const due = lookBackDue(state, today);
  const latest = arr(state?.lookBacks).filter((l) => l && l.date).sort((a, b) => a.date.localeCompare(b.date)).pop();
  if (!latest) return { due: false, nextOn: due.nextOn };
  return {
    id: latest.id,
    date: latest.date,
    knownFor: state?.knownFor?.text || null,
    thenNow: latest.thenNow || null,
    sees: arr(latest.sees).map((s) => ({ key: s.key, text: s.text, basis: s.basis, verdict: s.verdict ?? null })),
    style: latest.style ? { counts: { ...latest.style.counts }, text: latest.style.text, basis: latest.style.basis, verdict: latest.style.verdict ?? null } : null,
    next: latest.next || null,
    nextOn: due.nextOn,
  };
}

/* -------------------------------- work news -------------------------------- */

// What the Leader has heard about work: leader.json's open struggles and what
// is working, heard = the latest of `at` and `checkedAt`. 15 to 21 quiet days
// is fading; over 21 it is hidden (kept in the data, counted as workHidden).
export const WORK_FADE_DAYS = 15;
export const WORK_HIDE_DAYS = 21;

export function workItemId(list, item) {
  const h = createHash('sha1').update(`${item?.text || ''}|${item?.at || ''}`).digest('hex').slice(0, 8);
  return `${list === 'working' ? 'w' : 's'}-${h}`;
}

const heardOf = (x) => [x.at, x.checkedAt].filter(Boolean).map((t) => new Date(t)).filter((d) => Number.isFinite(d.getTime())).sort((a, b) => b - a)[0] || null;

export function workList(leaderState, { today, refs = [] } = {}) {
  const used = new Set(arr(refs).map((r) => String(r)));
  const items = [];
  for (const list of ['struggles', 'working']) {
    for (const x of arr(leaderState?.profile?.[list])) {
      if (!x || !x.text || x.resolvedAt) continue;
      const heard = heardOf(x);
      if (!heard) continue;
      const id = workItemId(list, x);
      const ageDays = Math.max(0, daysBetween(localDateISO(heard), today));
      items.push({ id, text: x.text, heardAt: heard.toISOString(), ageDays, fading: ageDays >= WORK_FADE_DAYS && ageDays <= WORK_HIDE_DAYS, hidden: ageDays > WORK_HIDE_DAYS, usedToday: used.has(id) || used.has(x.text) });
    }
  }
  items.sort((a, b) => b.heardAt.localeCompare(a.heardAt));
  return {
    work: items.filter((i) => !i.hidden).map(({ hidden: _h, ...i }) => i),
    workHidden: items.filter((i) => i.hidden).length,
  };
}

/* --------------------------------- the view -------------------------------- */

// Today's daily entry from leader.json, when it is a focus line.
export function todayLine(leaderState, today) {
  return arr(leaderState?.daily).find((d) => d && d.date === today && d.kind === 'try') || null;
}

// The three replies after a tap, as the line carries them, else code's own
// (an older entry written before the line carried replies).
export function lineReplies(entry) {
  const r = entry?.replies && typeof entry.replies === 'object' ? entry.replies : {};
  return Object.fromEntries(TRY_KINDS.map((k) => [k, typeof r[k] === 'string' && r[k].trim() ? r[k] : TRY_REPLIES[k]]));
}

// GET /api/leader/growth, whole. Pure: both stores and the clock handed in.
export function growthView(state, leaderState, now = new Date()) {
  const today = localDateISO(now);
  const focus = focusView(state, today);
  // today's line is the running focus's own; a line left from a focus he
  // has since switched away from is not shown
  const raw = todayLine(leaderState, today);
  const entry = raw && focus && !focus.done && raw.focusId === focus.id ? raw : null;
  // the focus a try or a skip at today's line counts under (targetOf's rule):
  // the line's own (the old focus on a return day), else the focus running.
  // After a mid-day switch the old focus's try and skip belong to the old
  // focus: the new line is untried, and its Undo cannot reach the old try.
  const lineFocusId = entry ? (entry.returnOf?.focusId || entry.focusId) : (focus && !focus.done ? focus.id : null);
  const tries = arr(state?.tries);
  const todayTry = lineFocusId ? tries.filter((t) => t.date === today && t.kind !== 'reh' && t.focusId === lineFocusId).pop() || null : null;
  const { work, workHidden } = workList(leaderState, { today, refs: entry?.refs || [] });
  // never the running focus, nor the one waiting to start after it
  const exclude = focus && !focus.done ? [focus.catalogueId, ...(focus.next ? [focus.next.catalogueId] : [])] : [];
  const lookBack = lookBackView(state, today);
  // proposals: on Day one, when the focus is done, and while a look back
  // stands (its "Pick another"), with the look back's own pick first
  let proposals = [];
  if (!focus || focus.done || lookBack.id) {
    proposals = proposalsFor(state, today, { exclude });
    const first = lookBack.next && !exclude.includes(lookBack.next.catalogueId) ? focusById(lookBack.next.catalogueId) : null;
    if (first) proposals = [proposalOf(first), ...proposals.filter((p) => p.catalogueId !== first.id)];
  }
  return {
    ok: true,
    today,
    guideSeen: !!state?.guideSeen,
    focus,
    proposals,
    line: entry ? {
      date: entry.date,
      text: entry.line,
      moment: entry.moment || null,
      why: entry.why || null,
      returnOf: entry.returnOf || null,
      rehearse: entry.rehearse || null,
      // the Leader's three replies to this line, so the screen can draw the
      // reply (and fly the block) the moment he taps, not when the write answers
      replies: lineReplies(entry),
    } : null,
    todayTry: todayTry ? {
      id: todayTry.id, kind: todayTry.kind, via: todayTry.via, at: todayTry.at, receiptId: todayTry.receiptId || null,
      // the Leader's line back after a tap; a try told to Nova gets Nova's own answer
      reply: todayTry.via === 'tap' ? (entry?.replies?.[todayTry.kind] || TRY_REPLIES[todayTry.kind] || null) : null,
    } : null,
    skippedToday: !todayTry && !!lineFocusId && arr(state?.skips).some((s) => s.date === today && s.focusId === lineFocusId),
    strands: strandsView(state),
    ask: askView(state, today),
    answers: answersView(state),
    lookBack,
    knownFor: state?.knownFor ? { text: state.knownFor.text, at: state.knownFor.at } : null,
    work,
    workHidden,
  };
}

/* --------------------------------- writes ---------------------------------- */
//
// EVERY WRITE RIDES THE RAILS (Method law 2; plan decision 4). The state is
// written first, then the vault line, then the Inbox record with its undoData,
// and the record's id comes back as `receiptId`: the Undo on his screen is the
// Inbox's own undo route (POST /api/inbox/:id/undo), never a second path.
// Filed, not pending: these are his own taps, and a tap he has to approve is
// friction pretending to be a gate (the REFLECT receipt's reasoning).

// The routes the Inbox hands back here. Twin of the list in inbox.js
// undoRoute; a test pins them together.
export const GROWTH_UNDO_ROUTES = Object.freeze(['leader-focus', 'leader-try', 'leader-skip', 'leader-ask', 'leader-verdict', 'leader-known', 'leader-work']);

export const TRY_KINDS = Object.freeze(['landed', 'half', 'flat']);
const newId = () => randomUUID().slice(0, 8);

const refuse = (message, status = 400) => Object.assign(new Error(message), { status });

async function safeLog(vaultPath, line, opts) {
  try { return await writeLogLine(vaultPath, line, opts); } catch { return false; } // the state is the record; the page is a nicety
}
async function safeUnlog(vaultPath, line, opts) {
  try { return await removeLogLine(vaultPath, line, opts); } catch { return false; }
}

async function fileReceipt({ id, kind, text, destination = GROWTH_LOG_REL, undoData, at }) {
  try {
    const { createRecord } = await import('./inboxStore.js');
    await createRecord({ id, kind, text, source: 'leader', mode: 'auto', status: 'filed', auto: true, createdAt: at, filedAt: at, destination, undoData });
    return id;
  } catch {
    return null; // the write already happened; a missing receipt must not undo it
  }
}

// After a start, ONE background model call fills in the seeded line's
// moment, rehearsal partner and replies (leader.js fillSeedLine), never its
// words. Under the test runner the default is inert (a test must never reach
// the model); a test hands in its own `fillLine`.
const UNDER_TEST = () => !!process.env.NODE_TEST_CONTEXT;
function kickFill(vaultPath, fillLine, args) {
  const fn = fillLine !== undefined
    ? fillLine
    : UNDER_TEST() ? null : async (a) => (await import('./leader.js')).fillSeedLine(vaultPath, a);
  if (typeof fn !== 'function') return false;
  Promise.resolve().then(() => fn(args)).catch((e) => console.error(`leader: filling the first line failed: ${e?.message || e}`));
  return true;
}

// THE FOCUS. It starts today, always. With one running, that one ends today
// as 'switched' (his call, 6 Dec: no queueing). Today's line is seeded at
// once from the catalogue (the seed line, "whenever it fits today", the
// fixed replies), so Home has a line the moment he starts; one background
// call then fills in its moment, partner and replies (kickFill); the daily
// lane writes tomorrow's.
export async function startFocus(vaultPath, { catalogueId, when = null } = {}, { now = new Date(), fillLine = undefined } = {}) {
  const c = focusById(catalogueId);
  if (!c) throw refuse('that is not a focus in the catalogue');
  if (when != null && when !== 'now' && when !== 'next') throw refuse('a focus starts now or next');
  const today = localDateISO(now);
  const at = now.toISOString();
  const receiptId = newId();
  const { rec, switched, queued, droppedNext } = await updateGrowth((s) => {
    const active = activeFocusOf(s, today);
    if (active && active.catalogueId === c.id) throw refuse(`${c.title} is the focus you are in`);
    // FROM THE LOOK BACK, while a focus is running (mockup 124: "Starts when
    // this focus ends."): it waits, and starts the day after this one's 14th
    if (when === 'next' && active) {
      if (s.next) {
        const t = focusById(s.next.catalogueId)?.title || 'Another focus';
        throw refuse(s.next.catalogueId === c.id ? `${c.title} already starts when this focus ends` : `${t} already starts when this focus ends; undo it first`);
      }
      const startsOn = focusEndsOn(active);
      const q = { id: newId(), catalogueId: c.id, strand: c.strand, queuedOn: today, at, receiptId, afterFocusId: active.id, logLine: logLines.queued(today, c, focusById(active.catalogueId).title, startsOn) };
      s.next = q;
      return { rec: q, switched: null, queued: { startsOn, after: focusById(active.catalogueId).title }, droppedNext: null };
    }
    let sw = null;
    if (active) {
      sw = { id: active.id, title: focusById(active.catalogueId).title, endedOn: active.endedOn ?? null, endedHow: active.endedHow ?? null };
      active.endedOn = today;
      active.endedHow = 'switched';
    }
    // a focus waiting behind the one he switched away from waits no longer
    // (the Undo puts it back)
    const dropped = sw && s.next ? s.next : null;
    if (dropped) s.next = null;
    const r = { id: newId(), catalogueId: c.id, strand: c.strand, startedOn: today, at, receiptId, logLine: logLines.focus(today, c, sw?.title || null) };
    s.focuses.push(r);
    return { rec: r, switched: sw, queued: null, droppedNext: dropped };
  });
  if (queued) {
    await safeLog(vaultPath, rec.logLine);
    const filed = await fileReceipt({
      id: receiptId, kind: 'leader-focus', at,
      text: `Your next focus: ${c.title} (${STRAND_NAMES[c.strand]}). It starts on ${queued.startsOn}, when ${queued.after} ends`,
      undoData: { route: 'leader-focus', focusId: rec.id, queued: true },
    });
    return { ok: true, receiptId: filed, focusId: rec.id, catalogueId: c.id, startsOn: queued.startsOn, queued: true, switched: false };
  }
  const priorEntry = await seedTodayLine(rec, c, today, now);
  await safeLog(vaultPath, rec.logLine);
  if (droppedNext) await safeUnlog(vaultPath, droppedNext.logLine);
  const filed = await fileReceipt({
    id: receiptId, kind: 'leader-focus', at,
    text: `Your focus for the next ${FOCUS_DAYS} days: ${c.title} (${STRAND_NAMES[c.strand]})${switched ? `, in place of ${switched.title}` : ''}`,
    undoData: { route: 'leader-focus', focusId: rec.id, switched, priorEntry, ...(droppedNext ? { droppedNext } : {}) },
  });
  kickFill(vaultPath, fillLine, { focusId: rec.id, now });
  return { ok: true, receiptId: filed, focusId: rec.id, catalogueId: c.id, startsOn: today, queued: false, switched: !!switched };
}

// THE NEXT FOCUS STARTS (mockup 124). A focus he chose from the look back
// while one was running starts on the day after that one's 14th: at the next
// daily run or the next read of the screen, whichever comes first. It keeps
// the id and the receipt it was chosen with, so the one Undo he was shown
// still takes it back. Its start day is the day it was due (a Mac asleep for
// a day does not move it). With `seed`, today's line is written by code at
// once and filled in by one background call, as after a Start; the daily lane
// passes `seed: false` and writes the line itself.
export async function promoteNext(vaultPath, { now = new Date(), seed = true, fillLine = undefined } = {}) {
  const today = localDateISO(now);
  const peek = await readGrowth();
  if (!peek.next) return null;
  const out = await updateGrowth((s) => {
    const n = s.next;
    const c = n ? focusById(n.catalogueId) : null;
    if (!c) return null;
    const cur = currentFocusOf(s, today);
    if (cur && !focusDone(cur, today)) return null;
    const after = s.focuses.find((f) => f.id === n.afterFocusId);
    let startsOn = after ? focusEndsOn(after) : today;
    if (startsOn > today) startsOn = today;
    if (cur && cur.startedOn > startsOn) startsOn = today; // never before the focus it follows
    const rec = { id: n.id, catalogueId: c.id, strand: c.strand, startedOn: startsOn, at: now.toISOString(), receiptId: n.receiptId || null, queuedOn: n.queuedOn || null, queueLogLine: n.logLine || null, logLine: logLines.focus(startsOn, c) };
    s.focuses.push(rec);
    s.next = null;
    return { rec, c, running: !focusDone(rec, today) };
  });
  if (!out) return null;
  await safeLog(vaultPath, out.rec.logLine);
  if (seed && out.running) {
    let seeded = false;
    try {
      seeded = await updateLeaderState((state) => {
        if (state.daily.some((d) => d && d.date === today)) return false;
        state.daily = [...state.daily, seedEntry(out.rec, out.c, today, now)].slice(-90);
        return true;
      });
    } catch { /* no line yet; the daily lane writes one on its next pass */ }
    if (seeded) kickFill(vaultPath, fillLine, { focusId: out.rec.id, now });
  }
  return { focusId: out.rec.id, catalogueId: out.c.id, startedOn: out.rec.startedOn };
}

// The catalogue's line for a focus that starts today, written by code.
const seedEntry = (rec, c, today, now) => ({
  date: today, kind: 'try', focusId: rec.id, catalogueId: c.id, strand: c.strand, title: c.title,
  line: c.seed, moment: MOMENT_ANY, why: c.about, rehearse: null, returnOf: null, refs: [],
  replies: { ...TRY_REPLIES }, situation: null, seeded: true, createdAt: now.toISOString(),
});

// Today's line for a focus just started, written by code. Returns the entry
// it replaced (a switch mid-day), so the undo can put it back.
async function seedTodayLine(rec, c, today, now) {
  try {
    return await updateLeaderState((state) => {
      const prior = state.daily.find((d) => d.date === today) || null;
      state.daily = [...state.daily.filter((d) => d.date !== today), seedEntry(rec, c, today, now)].slice(-90);
      return prior;
    });
  } catch {
    return null; // no line today; the daily lane writes one on its next pass
  }
}

async function undoFocus(vaultPath, u, { now = new Date() } = {}) {
  // a focus still waiting to start: it simply stops waiting
  const waiting = await updateGrowth((s) => {
    if (!s.next || s.next.id !== u.focusId) return null;
    const n = s.next;
    s.next = null;
    return n;
  });
  if (waiting) {
    await safeUnlog(vaultPath, waiting.logLine);
    return `took ${focusById(waiting.catalogueId)?.title || 'that focus'} back off; it will not start after this one`;
  }
  if (u.queued && !(await readGrowth()).focuses.some((x) => x.id === u.focusId)) return 'that focus was already off';
  let gone = null;
  let waitingGone = null;
  let restoredNext = false;
  const out = await updateGrowth((s) => {
    const f = s.focuses.find((x) => x.id === u.focusId);
    if (!f) return null;
    const counted = s.tries.filter((t) => t.focusId === f.id).length;
    if (counted) throw refuse(`that focus has ${counted} ${counted === 1 ? 'try' : 'tries'} counted under it, so it stays`);
    s.focuses = s.focuses.filter((x) => x.id !== f.id);
    s.returns = s.returns.filter((r) => r.focusId !== f.id);
    const back = u.switched?.id ? s.focuses.find((x) => x.id === u.switched.id) : null;
    if (back) {
      if (u.switched.endedOn) back.endedOn = u.switched.endedOn; else delete back.endedOn;
      if (u.switched.endedHow) back.endedHow = u.switched.endedHow; else delete back.endedHow;
    }
    // a focus that was waiting behind the one he switched away from waits again;
    // one waiting behind THIS focus has nothing left to follow, so it goes too
    if (s.next && s.next.afterFocusId === f.id) { waitingGone = s.next; s.next = null; }
    if (u.droppedNext && !s.next) { s.next = u.droppedNext; restoredNext = true; }
    gone = f;
    // "X is your focus again" only when X is really there and running today
    const again = back && activeFocusOf(s, localDateISO(now))?.id === back.id ? focusById(back.catalogueId)?.title || null : null;
    return { title: focusById(f.catalogueId)?.title || 'that focus', again };
  });
  if (!gone) return 'that focus was already gone';
  // every line written for it goes too (the seeded one and any the daily lane
  // wrote on later days), so the widget, the reminder, the brief and Nova's
  // context stop quoting it; the line the seed replaced comes back
  try {
    await updateLeaderState((state) => {
      const start = gone.startedOn || localDateISO(new Date(gone.at));
      const its = (d) => d && d.date >= start && (d.focusId === gone.id || d.returnOf?.focusId === gone.id);
      if (!state.daily.some(its)) return;
      state.daily = state.daily.filter((d) => !its(d));
      if (u.priorEntry && u.priorEntry.date === start && !state.daily.some((d) => d.date === start)) state.daily.push(u.priorEntry);
      state.daily.sort((a, b) => a.date.localeCompare(b.date));
    });
  } catch { /* the focus is back as it was; Home shows only the running focus's own line */ }
  await safeUnlog(vaultPath, gone.logLine);
  if (gone.queueLogLine) await safeUnlog(vaultPath, gone.queueLogLine);
  if (waitingGone) await safeUnlog(vaultPath, waitingGone.logLine);
  if (restoredNext && u.droppedNext.logLine) await safeLog(vaultPath, u.droppedNext.logLine);
  return `took ${out.title} back off${out.again ? `, and ${out.again} is your focus again` : ''}`;
}

// Where a try or a skip belongs: today's line names it (its own focus, or the
// old focus on a return day); with no line yet, the focus running.
function targetOf(s, entry, today) {
  const active = activeFocusOf(s, today);
  if (entry && active && entry.focusId === active.id) {
    const id = entry.returnOf?.focusId || entry.focusId;
    const f = s.focuses.find((x) => x.id === id);
    if (f) return { focus: f, line: entry.line || null };
  }
  return active ? { focus: active, line: null } : null;
}

// A TRY. kind landed | half | flat, from a tap (via 'tap') or from telling
// Nova (via 'nova'); a rehearsal is kind 'reh' (via 'rehearsal'). A second
// try at the same line on the same day REPLACES the first (a re-mark, like
// the Repertoire's), so nothing is counted twice; rehearsals always add.
// `receipt: false` is for a caller that files its own record (the verb, the
// rehearsal debrief) and hands its id in as `receiptId`.
export async function recordTry(vaultPath, { kind, note = '', via = 'tap', focusId = null, who = null, sessionId = null } = {}, { now = new Date(), receipt = true, receiptId = null } = {}) {
  const reh = kind === 'reh';
  if (!reh && !TRY_KINDS.includes(kind)) throw refuse('a try is landed, half or flat');
  if (!['tap', 'nova', 'rehearsal'].includes(via)) throw refuse('a try comes from a tap, from Nova or from a rehearsal');
  const today = localDateISO(now);
  const at = now.toISOString();
  const rid = receipt ? newId() : receiptId || null;
  // told to Nova on the morning the next focus is due: it starts first
  await promoteNext(vaultPath, { now }).catch(() => {});
  const entry = reh ? null : todayLine(await readLeaderState(), today);
  const { rec, replaced } = await updateGrowth((s) => {
    const named = reh && focusId ? s.focuses.find((x) => x.id === focusId) : null;
    const target = named ? { focus: named, line: null } : targetOf(s, entry, today);
    if (!target) throw refuse('there is no focus running, so there is nothing to count it under; start one first');
    const strand = focusById(target.focus.catalogueId).strand;
    const old = reh ? null : s.tries.find((t) => t.date === today && t.kind !== 'reh' && t.focusId === target.focus.id) || null;
    if (old) s.tries = s.tries.filter((t) => t.id !== old.id);
    const cleanNote = flat(note, 600);
    const r = {
      id: newId(), date: today, kind, via, focusId: target.focus.id, strand, line: target.line,
      note: cleanNote || null, at, receiptId: rid,
      logLine: reh ? logLines.rehearsal(today, strand, who) : logLines.try(today, strand, kind, target.line, via, cleanNote),
      ...(reh && who ? { who: flat(who, 80) } : {}),
      ...(sessionId ? { sessionId } : {}),
    };
    s.tries.push(r);
    return { rec: r, replaced: old };
  });
  await safeLog(vaultPath, rec.logLine, { replaces: replaced?.logLine || null });
  const undoData = { route: 'leader-try', tryId: rec.id, replaced };
  const said = `${STRAND_NAMES[rec.strand]}, ${KIND_WORDS[rec.kind]}`;
  const filed = receipt
    ? await fileReceipt({ id: rid, kind: 'leader-try', at, text: `Counted under ${said}${rec.note ? `: "${rec.note}"` : ''}`, undoData })
    : rid;
  return { ok: true, receiptId: filed, tryId: rec.id, strand: rec.strand, kind: rec.kind, focusId: rec.focusId, replaced: !!replaced, said, undoData };
}

async function undoTry(vaultPath, u) {
  let gone = null;
  await updateGrowth((s) => {
    const t = s.tries.find((x) => x.id === u.tryId);
    if (!t) return;
    s.tries = s.tries.filter((x) => x.id !== t.id);
    if (u.replaced?.id && !s.tries.some((x) => x.id === u.replaced.id)) s.tries.push(u.replaced);
    gone = t;
  });
  if (!gone) return 'that try was already off your row';
  await safeUnlog(vaultPath, gone.logLine, { restore: u.replaced?.logLine || null });
  return `took that ${gone.kind === 'reh' ? 'rehearsal' : 'try'} off your ${STRAND_NAMES[gone.strand]} row${u.replaced ? ', and put back the one it replaced' : ''}`;
}

// REDO of a try he took back (mockup 124's rehearsal receipt: Undo, then
// Redo). The exact record comes back: same id, day, stamp and receipt, in its
// place by time, with its log line at the top of its day. Refused when the
// focus it counted under is gone (undone since), so a block never points at
// nothing.
export async function restoreTry(vaultPath, rec) {
  if (!rec?.id || !rec.focusId) throw refuse('there is nothing to put back');
  const out = await updateGrowth((s) => {
    if (s.tries.some((t) => t.id === rec.id)) return 'there';
    if (!s.focuses.some((f) => f.id === rec.focusId)) throw refuse('the focus it counted under is gone, so it stays off');
    const i = s.tries.findIndex((t) => String(t.at || '') > String(rec.at || ''));
    s.tries.splice(i === -1 ? s.tries.length : i, 0, { ...rec });
    // its log line goes back above the line of the event just before it
    const earlier = [...s.tries, ...s.skips, ...s.focuses, ...s.answers]
      .filter((x) => x && x.id !== rec.id && x.logLine && x.at && String(x.at) < String(rec.at || ''))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
    return { above: earlier?.logLine || null };
  });
  if (out === 'there') return `that ${rec.kind === 'reh' ? 'rehearsal' : 'try'} is already on your row`;
  await safeLog(vaultPath, rec.logLine, { above: out.above, atDay: true });
  return `put that ${rec.kind === 'reh' ? 'rehearsal' : 'try'} back on your ${STRAND_NAMES[rec.strand] || ''} row`.replace(/ {2}/g, ' ');
}

// "Didn't get the chance". Once a day for the line's focus (a focus started
// mid-day has a line of its own); the line keeps for tomorrow (the daily lane
// repeats a skipped line, see leader.js).
export async function recordSkip(vaultPath, { note = '' } = {}, { now = new Date() } = {}) {
  const today = localDateISO(now);
  const at = now.toISOString();
  const receiptId = newId();
  await promoteNext(vaultPath, { now }).catch(() => {});
  const entry = todayLine(await readLeaderState(), today);
  const out = await updateGrowth((s) => {
    const target = targetOf(s, entry, today);
    if (!target) throw refuse('there is no focus running, so there is nothing to skip');
    const had = s.skips.find((k) => k.date === today && k.focusId === target.focus.id);
    if (had) return { had };
    const strand = focusById(target.focus.catalogueId).strand;
    const cleanNote = flat(note, 600);
    const r = { id: newId(), date: today, focusId: target.focus.id, strand, line: target.line, note: cleanNote || null, at, receiptId, logLine: logLines.skip(today, strand, target.line, cleanNote) };
    s.skips.push(r);
    return { rec: r };
  });
  if (out.had) return { ok: true, receiptId: out.had.receiptId || null, unchanged: true };
  await safeLog(vaultPath, out.rec.logLine);
  const filed = await fileReceipt({
    id: receiptId, kind: 'leader-skip', at,
    text: `Did not get the chance today${out.rec.line ? `: "${out.rec.line}"` : ''}. It keeps for tomorrow.${out.rec.note ? ` You said: "${out.rec.note}"` : ''}`,
    undoData: { route: 'leader-skip', skipId: out.rec.id },
  });
  return { ok: true, receiptId: filed, skipId: out.rec.id };
}

async function undoSkip(vaultPath, u) {
  let gone = null;
  await updateGrowth((s) => {
    gone = s.skips.find((k) => k.id === u.skipId) || null;
    if (gone) s.skips = s.skips.filter((k) => k.id !== gone.id);
  });
  if (!gone) return 'that skip was already gone';
  await safeUnlog(vaultPath, gone.logLine);
  return 'took back "did not get the chance"';
}

// ONE PERSON, ONE QUESTION. Only the four questions, word for word; a second
// answer the same day replaces the first.
export async function recordAsk(vaultPath, { question, answer } = {}, { now = new Date() } = {}) {
  const q = ASK_QUESTIONS.find((x) => x.toLowerCase() === flat(question, 300).toLowerCase());
  if (!q) throw refuse('that is not one of the four questions');
  const a = flat(answer, 1000);
  if (!a) throw refuse('what did they say?');
  const today = localDateISO(now);
  const at = now.toISOString();
  const receiptId = newId();
  const { rec, replaced } = await updateGrowth((s) => {
    const old = s.answers.find((x) => x.date === today) || null;
    if (old) s.answers = s.answers.filter((x) => x.id !== old.id);
    const r = { id: newId(), question: q, answer: a, date: today, askedAt: at, receiptId, logLine: logLines.ask(today, q, a) };
    s.answers.push(r);
    return { rec: r, replaced: old };
  });
  await safeLog(vaultPath, rec.logLine, { replaces: replaced?.logLine || null });
  const filed = await fileReceipt({ id: receiptId, kind: 'leader-ask', at, text: `You asked someone "${q}" and they said: "${a}"`, undoData: { route: 'leader-ask', answerId: rec.id, replaced } });
  return { ok: true, receiptId: filed, answerId: rec.id };
}

async function undoAsk(vaultPath, u) {
  let gone = null;
  await updateGrowth((s) => {
    gone = s.answers.find((x) => x.id === u.answerId) || null;
    if (!gone) return;
    s.answers = s.answers.filter((x) => x.id !== gone.id);
    if (u.replaced?.id && !s.answers.some((x) => x.id === u.replaced.id)) s.answers.push(u.replaced);
  });
  if (!gone) return 'that answer was already gone';
  await safeUnlog(vaultPath, gone.logLine, { restore: u.replaced?.logLine || null });
  return 'took that answer back out';
}

// HIS VERDICT on what the look back says: y, n, or null to clear it, with
// what is wrong with it in his words (`tell`). Each write stamps the item
// with its own receipt id, so an Undo can tell whether a newer verdict has
// landed on the same item since (then it refuses, and the newer one stands).
export async function setVerdict(vaultPath, { lookBackId, key, verdict = null, tell = '' } = {}, { now = new Date() } = {}) {
  if (!['strength', 'blind', 'style'].includes(key)) throw refuse('a verdict is on the strength, the blind spot or the style');
  if (![null, 'y', 'n'].includes(verdict ?? null)) throw refuse('a verdict is y, n or null');
  const today = localDateISO(now);
  const at = now.toISOString();
  const receiptId = newId();
  const out = await updateGrowth((s) => {
    const lb = s.lookBacks.find((l) => l.id === lookBackId);
    if (!lb) throw refuse('there is no look back with that id', 404);
    const item = key === 'style' ? lb.style : (lb.sees || []).find((x) => x.key === key);
    if (!item) throw refuse(`that look back has no ${key === 'blind' ? 'blind spot' : key}`);
    const prior = { verdict: item.verdict ?? null, tell: item.tell ?? null, logLine: item.logLine ?? null, setId: item.verdictSetId ?? null };
    item.verdict = verdict ?? null;
    item.tell = flat(tell, 600) || null;
    item.logLine = item.verdict ? logLines.verdict(today, item.text, item.verdict, item.tell) : null;
    item.verdictSetId = receiptId;
    return { prior, item: { ...item }, lbId: lb.id };
  });
  if (out.item.logLine) await safeLog(vaultPath, out.item.logLine, { replaces: out.prior.logLine });
  else if (out.prior.logLine) await safeUnlog(vaultPath, out.prior.logLine);
  const words = out.item.verdict === 'y' ? 'is right' : out.item.verdict === 'n' ? 'is wrong' : 'has no verdict now';
  const filed = await fileReceipt({
    id: receiptId, kind: 'leader-verdict', at,
    text: `Look back: you said "${out.item.text}" ${words}${out.item.tell ? `: "${out.item.tell}"` : ''}`,
    undoData: {
      route: 'leader-verdict', lookBackId: out.lbId, key, prior: out.prior,
      setId: receiptId, wrote: { verdict: out.item.verdict, tell: out.item.tell, logLine: out.item.logLine },
    },
  });
  return { ok: true, receiptId: filed, verdict: out.item.verdict };
}

async function undoVerdict(vaultPath, u) {
  const out = await updateGrowth((s) => {
    const lb = s.lookBacks.find((l) => l.id === u.lookBackId);
    const item = lb ? (u.key === 'style' ? lb.style : (lb.sees || []).find((x) => x.key === u.key)) : null;
    if (!item) return null;
    // a newer verdict on the same item since: this one is not the one there
    // now, so putting back what it replaced would wipe the newer one
    if (u.setId && (item.verdictSetId ?? null) !== u.setId) throw refuse('your verdict on that has changed since, so it was left as it is; undo the newer one first', 409);
    const was = item.logLine ?? null;
    item.verdict = u.prior?.verdict ?? null;
    item.tell = u.prior?.tell ?? null;
    item.logLine = u.prior?.logLine ?? null;
    if (u.prior?.setId) item.verdictSetId = u.prior.setId; else delete item.verdictSetId;
    return { was };
  });
  if (!out) return 'that look back is gone';
  if (out.was) await safeUnlog(vaultPath, out.was, { restore: u.prior?.logLine || null });
  else if (u.prior?.logLine) await safeLog(vaultPath, u.prior.logLine);
  return 'put your verdict back as it was';
}

// WHAT HE WANTS TO BE KNOWN FOR. Only ever his own sentence.
export async function setKnownFor(vaultPath, { text } = {}, { now = new Date() } = {}) {
  const t = flat(text, 240);
  if (!t) throw refuse('say what you want to be known for');
  const today = localDateISO(now);
  const at = now.toISOString();
  const receiptId = newId();
  const logLine = logLines.known(today, t);
  const prior = await updateGrowth((s) => {
    const p = s.knownFor || null;
    s.knownFor = { text: t, at, logLine };
    return p;
  });
  await safeLog(vaultPath, logLine, { replaces: prior?.logLine || null });
  const filed = await fileReceipt({ id: receiptId, kind: 'leader-known', at, text: `You want to be known for "${t}"`, undoData: { route: 'leader-known', prior, setAt: at } });
  return { ok: true, receiptId: filed, knownFor: { text: t, at } };
}

async function undoKnown(vaultPath, u) {
  let was = null;
  await updateGrowth((s) => {
    if (!s.knownFor || s.knownFor.at !== u.setAt) return;
    was = s.knownFor;
    s.knownFor = u.prior || null;
  });
  if (!was) return 'that has changed since, so it was left as it is';
  await safeUnlog(vaultPath, was.logLine, { restore: u.prior?.logLine || null });
  return u.prior ? 'put back what you said before' : 'took that back out';
}

// The guide, seen once. A receipt, not a decision: nothing to undo.
export async function markGuideSeen({ now = new Date() } = {}) {
  await updateGrowth((s) => {
    if (s.guideSeen) return;
    s.guideSeen = true;
    s.guideSeenAt = now.toISOString();
  });
  return { ok: true };
}

// WORK NEWS, SORTED. leader.json is the store (the REFLECT pipe feeds it);
// Sorted resolves the item, Wrong removes it, both with an exact undo.
export async function sortWork(vaultPath, { id, action } = {}, { now = new Date() } = {}) {
  if (!['sorted', 'wrong'].includes(action)) throw refuse('a work item is sorted or wrong');
  const at = now.toISOString();
  const hit = await updateLeaderState((state) => {
    let h = null;
    for (const list of ['struggles', 'working']) {
      const i = state.profile[list].findIndex((x) => x && !x.resolvedAt && workItemId(list, x) === id);
      if (i !== -1) { h = { list, index: i, item: { ...state.profile[list][i] } }; break; }
    }
    if (!h) throw refuse('the Leader is not holding that any more', 404);
    if (action === 'sorted') state.profile[h.list][h.index].resolvedAt = at;
    else state.profile[h.list].splice(h.index, 1);
    return h;
  });
  const logLine = logLines.work(localDateISO(now), hit.item.text, action);
  await safeLog(vaultPath, logLine);
  const receiptId = newId();
  const filed = await fileReceipt({
    id: receiptId, kind: 'leader-work', at, destination: 'your leadership profile',
    text: action === 'sorted' ? `"${hit.item.text}" is sorted, off the Leader's list` : `"${hit.item.text}" taken off the Leader's list as wrong`,
    undoData: { route: 'leader-work', action, list: hit.list, index: hit.index, item: hit.item, logLine },
  });
  return { ok: true, receiptId: filed, id, action };
}

async function undoWork(vaultPath, u) {
  const same = (x) => x && x.text === u.item?.text && x.at === u.item?.at;
  const stop = await updateLeaderState((state) => {
    const list = state.profile[u.list === 'working' ? 'working' : 'struggles'];
    if (u.action === 'sorted') {
      const x = list.find(same);
      if (!x) return 'that item is no longer on the Leader\'s list';
      delete x.resolvedAt;
    } else {
      if (list.some(same)) return 'that item is already back';
      list.splice(Math.min(Math.max(0, Number(u.index) || 0), list.length), 0, u.item);
    }
    return null;
  });
  if (stop) return stop;
  await safeUnlog(vaultPath, u.logLine);
  return `put "${u.item?.text}" back on the Leader's list`;
}

// The Inbox's undo, for every growth record (inbox.js undoRoute).
export async function undoGrowth(vaultPath, undo = {}) {
  switch (undo.route) {
    case 'leader-focus': return undoFocus(vaultPath, undo);
    case 'leader-try': return undoTry(vaultPath, undo);
    case 'leader-skip': return undoSkip(vaultPath, undo);
    case 'leader-ask': return undoAsk(vaultPath, undo);
    case 'leader-verdict': return undoVerdict(vaultPath, undo);
    case 'leader-known': return undoKnown(vaultPath, undo);
    case 'leader-work': return undoWork(vaultPath, undo);
    default: throw new Error(`"${undo.route}" is not a growth record`);
  }
}

// GET /api/leader/growth, off the two stores.
export async function readGrowthView(now = new Date()) {
  return growthView(await readGrowth(), await readLeaderState(), now);
}
