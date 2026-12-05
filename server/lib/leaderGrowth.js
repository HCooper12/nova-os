import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { backupFile } from './backup.js';
import { localDateISO } from './localDate.js';
import {
  CATALOGUE, STRANDS, STRAND_NAMES, FOCUS_DAYS, DAY_ONE, ASK_QUESTIONS, focusById,
} from './leaderFocus.js';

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
  // { id, catalogueId, strand, startedOn, at, receiptId, logLine }
  focuses: [],
  // { id, date, kind: landed|half|flat|reh, via: tap|nova|rehearsal, focusId,
  //   strand, line, note, at, receiptId, logLine, who? }
  tries: [],
  // { id, date, focusId, line, at, receiptId, logLine }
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

export async function readGrowth() {
  if (!existsSync(STATE_PATH())) return EMPTY_GROWTH();
  try {
    const raw = JSON.parse(await readFile(STATE_PATH(), 'utf8'));
    const base = EMPTY_GROWTH();
    return {
      ...base,
      guideSeen: raw.guideSeen === true,
      guideSeenAt: raw.guideSeenAt || null,
      focuses: arr(raw.focuses),
      tries: arr(raw.tries),
      skips: arr(raw.skips),
      returns: arr(raw.returns),
      answers: arr(raw.answers),
      lookBacks: arr(raw.lookBacks),
      lookBackAttempt: raw.lookBackAttempt || null,
      knownFor: raw.knownFor && typeof raw.knownFor === 'object' && raw.knownFor.text ? raw.knownFor : null,
    };
  } catch {
    return EMPTY_GROWTH();
  }
}

async function writeGrowth(state) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${STATE_PATH()}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await rename(tmp, STATE_PATH());
}

// Read, change, write, under one lock: two taps landing together cannot
// clobber each other. `fn` may return a value, which is handed back.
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
export async function writeLogLine(vaultPath, line, { replaces = null } = {}) {
  if (!vaultPath || !line) return false;
  const full = path.join(vaultPath, GROWTH_LOG_REL);
  await mkdir(path.dirname(full), { recursive: true });
  const had = existsSync(full);
  const raw = had ? await readFile(full, 'utf8') : LOG_HEADER;
  if (had) await backupFile(full);
  const lines = raw.split('\n');
  if (replaces) { const i = lines.indexOf(replaces); if (i !== -1) lines.splice(i, 1); }
  const first = lines.findIndex((l) => l.startsWith('- '));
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
  focus: (date, f, startsOn = null) => (startsOn && startsOn !== date
    ? `- ${date} · Chose the next focus: ${f.title} (${STRAND_NAMES[f.strand]}), starting ${startsOn}`
    : `- ${date} · Started a focus: ${f.title} (${STRAND_NAMES[f.strand]}, ${FOCUS_DAYS} days)`),
  try: (date, strand, kind, line, via, note) => {
    const what = line ? `tried "${flat(line, 200)}"` : 'tried the focus';
    const how = KIND_WORDS[kind] || kind;
    const told = via === 'nova' ? ' (told Nova)' : '';
    return `- ${date} · ${STRAND_NAMES[strand]} · ${what} · ${how}${told}${flat(note) ? ` · ${flat(note)}` : ''}`;
  },
  rehearsal: (date, strand, who) => `- ${date} · ${STRAND_NAMES[strand]} · rehearsed${flat(who, 80) ? ` with ${flat(who, 80)}` : ''}`,
  skip: (date, strand, line) => `- ${date} · ${STRAND_NAMES[strand]} · did not get the chance${line ? ` to try "${flat(line, 200)}"` : ''}`,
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

// The focus chosen to start when the current one ends (the look back's
// "Start it" while a focus is still running).
export function queuedFocusOf(state, today) {
  return sortedFocuses(state).find((f) => f.startedOn > today) || null;
}

export const focusDay = (f, today) => daysBetween(f.startedOn, today) + 1;
export const focusEndsOn = (f) => addDays(f.startedOn, FOCUS_DAYS); // the first day after it
export const focusDone = (f, today) => focusDay(f, today) > FOCUS_DAYS;

export function activeFocusOf(state, today) {
  const f = currentFocusOf(state, today);
  return f && !focusDone(f, today) ? f : null;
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
  };
}

export function upNextView(state, today) {
  const f = queuedFocusOf(state, today);
  if (!f) return null;
  const c = focusById(f.catalogueId);
  return { id: f.id, catalogueId: c.id, strand: c.strand, title: c.title, startsOn: f.startedOn, receiptId: f.receiptId || null };
}

/* -------------------------------- proposals -------------------------------- */

// How much each strand has been practised: every try and rehearsal counts.
export function practisedByStrand(state) {
  const n = Object.fromEntries(STRANDS.map((s) => [s, 0]));
  for (const t of arr(state?.tries)) if (n[t.strand] != null) n[t.strand] += 1;
  return n;
}

// Catalogue ids of the focuses that have run their 14 days, with the day each
// last ended.
export function finishedFocuses(state, today) {
  const out = new Map();
  for (const f of sortedFocuses(state)) {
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

export const answersView = (state) => [...arr(state?.answers)]
  .sort((a, b) => String(b.askedAt).localeCompare(String(a.askedAt)))
  .map((a) => ({ id: a.id, question: a.question, answer: a.answer, askedAt: a.askedAt }));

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
    if (f.id === active.id || f.catalogueId === active.catalogueId) continue;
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

// GET /api/leader/growth, whole. Pure: both stores and the clock handed in.
export function growthView(state, leaderState, now = new Date()) {
  const today = localDateISO(now);
  const focus = focusView(state, today);
  const upNext = upNextView(state, today);
  const entry = todayLine(leaderState, today);
  const tries = arr(state?.tries);
  const todayTry = tries.filter((t) => t.date === today && t.kind !== 'reh').pop() || null;
  const { work, workHidden } = workList(leaderState, { today, refs: entry?.refs || [] });
  const exclude = [focus && !focus.done ? focus.catalogueId : null, upNext?.catalogueId].filter(Boolean);
  return {
    ok: true,
    today,
    guideSeen: !!state?.guideSeen,
    focus,
    upNext,
    proposals: !focus || (focus.done && !upNext) ? proposalsFor(state, today, { exclude }) : [],
    line: entry ? {
      date: entry.date,
      text: entry.line,
      moment: entry.moment || null,
      why: entry.why || null,
      returnOf: entry.returnOf || null,
      rehearse: entry.rehearse || null,
    } : null,
    todayTry: todayTry ? { id: todayTry.id, kind: todayTry.kind, via: todayTry.via, at: todayTry.at, receiptId: todayTry.receiptId || null } : null,
    skippedToday: !todayTry && arr(state?.skips).some((s) => s.date === today),
    strands: strandsView(state),
    ask: askView(state, today),
    answers: answersView(state),
    lookBack: lookBackView(state, today),
    knownFor: state?.knownFor ? { text: state.knownFor.text, at: state.knownFor.at } : null,
    work,
    workHidden,
  };
}
