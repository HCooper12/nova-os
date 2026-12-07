import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tableSchedule } from './spacing.js';
import { backupFile } from './backup.js';

// THE REPERTOIRE — the techniques he is actually learning to perform.
//
// His ask, 15 Sep, off a Mentalist reel: analyse this, research the others
// like it, build a plan, and put ONE in front of me a day that I can develop
// and use. So this is not a reading list. It is a curriculum with a drill
// attached, and the unit of progress is "I tried it", not "I saw it".
//
// TWO STORES, ON PURPOSE, matching librarySpacing's reasoning exactly:
//   - the CATALOGUE is knowledge and lives in the vault, one page he can edit
//     in Obsidian like any other (the format contract below is the seam);
//   - the SCHEDULE is operational bookkeeping and lives in server/data, so
//     Nova is not rewriting a page he owns every morning for a field only it
//     reads. Rebuilding server/data resets the spacing, which costs nothing
//     real: everything simply becomes due again.
//
// Format contract — change every reader and writer, or none:
//   ## Family
//   ### Technique name
//   One line on what it is.
//   - **Move:** the mechanism, in a sentence
//   - **Drill:** what to actually do today
//   - **Tell:** how you know it landed
//   - **Source:** where it comes from

export const REPERTOIRE_REL = 'Wiki/Library/Repertoire.md';
export const LOG_REL = 'Wiki/Library/Repertoire Log.md';

const HEADER = `# Repertoire

Techniques Nova is teaching one a day — what each one is, the move behind it,
and a drill small enough to actually run today. Built from sources you sent it;
safe to edit here, Nova reads this page as the source of truth.

Format: \`## Family\`, then \`### Technique\`, a one-line summary, then
**Move** / **Drill** / **Tell** / **Source** bullets.
`;

const LOG_HEADER = `# Repertoire Log

Every technique you practised, and how it went. Nova appends here; newest first.
`;

const FIELDS = ['move', 'drill', 'tell', 'source'];
const FIELD_RE = /^- \*\*(Move|Drill|Tell|Source):\*\*\s*(.+?)\s*$/i;

/* ------------------------------- the page -------------------------------- */

export function slugFor(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

export function parseRepertoire(raw) {
  const families = [];
  let family = null;
  let tech = null;
  for (const line of String(raw || '').split('\n')) {
    const fam = line.match(/^##\s+(?!#)(.+?)\s*$/);
    if (fam) { family = { name: fam[1].trim(), techniques: [] }; families.push(family); tech = null; continue; }
    const t = line.match(/^###\s+(.+?)\s*$/);
    if (t) {
      if (!family) { family = { name: 'Unfiled', techniques: [] }; families.push(family); }
      tech = { id: slugFor(t[1]), name: t[1].trim(), summary: '', move: '', drill: '', tell: '', source: '' };
      family.techniques.push(tech);
      continue;
    }
    if (!tech) continue;
    const f = line.match(FIELD_RE);
    if (f) { tech[f[1].toLowerCase()] = f[2].trim(); continue; }
    // the first ordinary prose line under the heading is the summary; later
    // ones are ignored rather than concatenated, so a hand-written paragraph
    // in Obsidian cannot silently become a 400-character card
    if (!tech.summary && line.trim() && !line.startsWith('-')) tech.summary = line.trim();
  }
  return families.filter((f) => f.techniques.length);
}

export function formatTechnique(t) {
  const lines = [`### ${String(t.name).trim()}`];
  if (t.summary) lines.push(String(t.summary).trim());
  for (const f of FIELDS) {
    if (t[f]) lines.push(`- **${f[0].toUpperCase()}${f.slice(1)}:** ${String(t[f]).trim()}`);
  }
  return lines.join('\n');
}

export function formatRepertoire(families) {
  const body = families
    .filter((f) => f.techniques?.length)
    .map((f) => `## ${String(f.name).trim()}\n\n${f.techniques.map(formatTechnique).join('\n\n')}`)
    .join('\n\n');
  return `${HEADER}\n${body}\n`;
}

function repPath(vaultPath) { return path.join(vaultPath, REPERTOIRE_REL); }

export async function loadRepertoire(vaultPath) {
  const full = repPath(vaultPath);
  if (!existsSync(full)) return [];
  return parseRepertoire(await readFile(full, 'utf8'));
}

// Flat, in page order, each technique carrying its family. Page order IS
// curriculum order — the lane writes it deliberately (foundations first), and
// re-ordering the page in Obsidian re-orders what he is taught next.
export function flatten(families = []) {
  const out = [];
  const seen = new Set();
  for (const f of families) {
    for (const t of f.techniques || []) {
      if (!t.id || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push({ ...t, family: f.name });
    }
  }
  return out;
}

// Merge new techniques into the page WITHOUT clobbering his edits: an id that
// already exists is left exactly as he has it. The lane can therefore be run
// twice on related sources and only ever adds.
export async function addTechniques(vaultPath, incoming = []) {
  const full = repPath(vaultPath);
  const existing = existsSync(full) ? parseRepertoire(await readFile(full, 'utf8')) : [];
  const have = new Set(flatten(existing).map((t) => t.id));
  const byFamily = new Map(existing.map((f) => [f.name, f]));
  const added = [];
  for (const t of incoming) {
    const id = slugFor(t.name);
    if (!id || have.has(id)) continue;
    have.add(id);
    const famName = String(t.family || 'Unfiled').trim();
    if (!byFamily.has(famName)) {
      const fam = { name: famName, techniques: [] };
      byFamily.set(famName, fam);
      existing.push(fam);
    }
    const rec = { id, name: String(t.name).trim(), summary: t.summary || '', move: t.move || '', drill: t.drill || '', tell: t.tell || '', source: t.source || '' };
    byFamily.get(famName).techniques.push(rec);
    added.push(rec);
  }
  if (!added.length) return { added: [], total: flatten(existing).length };
  await mkdir(path.dirname(full), { recursive: true });
  if (existsSync(full)) await backupFile(full);
  await writeFile(full, formatRepertoire(existing), 'utf8');
  return { added, total: flatten(existing).length };
}

// The undo half of addTechniques: takes back exactly the ids that filing
// added, and nothing else. A family emptied by the removal goes with it, so
// undo leaves the page as it found it rather than littered with bare
// headings. Techniques he has since edited are still removed — it is his undo
// of his own approval — but the backup taken here is the way back.
export async function removeTechniques(vaultPath, ids = []) {
  const full = repPath(vaultPath);
  if (!existsSync(full) || !ids.length) return { removed: 0 };
  const families = parseRepertoire(await readFile(full, 'utf8'));
  const drop = new Set(ids);
  let removed = 0;
  for (const f of families) {
    const before = f.techniques.length;
    f.techniques = f.techniques.filter((t) => !drop.has(t.id));
    removed += before - f.techniques.length;
  }
  if (!removed) return { removed: 0 };
  await backupFile(full);
  await writeFile(full, formatRepertoire(families.filter((f) => f.techniques.length)), 'utf8');
  return { removed };
}

/* -------------------------------- spacing -------------------------------- */
//
// Widening gaps, driven by times TRIED and never by times shown. That is the
// difference between this and the Library's shelf: exposure is not practice,
// so a technique surfaced three times and never once attempted keeps coming
// back at the short interval instead of quietly graduating away from him.
export const REVIEW_INTERVALS = [2, 5, 12, 30];
export const SCHEDULE = tableSchedule(REVIEW_INTERVALS); // pinned beside the Library's and the Leader's in twins.test.js
export const intervalFor = (tried) => SCHEDULE(tried);

// A MISS BRINGS IT BACK SOONER — his call, 25 Sep: when his most recent
// answer for a technique is "didn't land", its gap steps back one level
// (12 days becomes 5, 5 becomes 2) until it lands again. Read from the DAYS,
// not a stored flag, so a corrected answer is the one that counts and a pass
// (which clears a day's result) takes the miss with it. One step, not a
// reset: five good attempts and one miss is still a practised technique.
export function lastResultFor(state = {}, id) {
  const days = state.days || {};
  const dates = Object.keys(days).filter((d) => days[d]?.id === id && days[d]?.result).sort();
  return dates.length ? days[dates[dates.length - 1]].result : null;
}
export function practiceStep(state = {}, id) {
  const tried = Number(state.techniques?.[id]?.tried) || 0;
  return Math.max(0, tried - (lastResultFor(state, id) === 'missed' ? 1 : 0));
}

// THE ROTA — his instruction, 15 Sep: "a new technique every second day and
// then a review on the final day of the week, so there are 3 new techniques per
// week and a day of review".
//
// So the week is fixed, not counted: a new technique lands Mon / Wed / Fri, the
// day after each one CARRIES it (the same drill, a second go — which is the
// point of every second day rather than every day), and Sunday reviews. Three
// new a week and one review day, exactly as he asked.
//
// Driven by the day of the week and not by how many days have been served, so
// missing a day cannot slide the whole rota sideways — Wednesday is Wednesday
// whether or not he opened the app on Tuesday.
export const ROTA = { 1: 'new', 2: 'second', 3: 'new', 4: 'second', 5: 'new', 6: 'second', 7: 'review' };

// 1 = Monday … 7 = Sunday. Parsed as UTC from the date string so the answer is
// about the DATE he is living in, never about this process's timezone.
export function dayOfWeek(dateISO) {
  const d = new Date(`${String(dateISO).slice(0, 10)}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_PATH = () => path.join(dataRoot(), 'repertoire.json');

// DAY ARITHMETIC, NOT INSTANT ARITHMETIC. This curriculum runs on his local
// days — "shown on the 13th, due again on the 15th" — and the first draft
// compared a local noon against UTC stamps, which in AEST (+10) put a
// technique's due moment six hours into the future of the day it was due and
// silently skipped every review. Worse, a surfacing recorded as local 08:00
// serialised to the PREVIOUS UTC date, so the schedule was reading the wrong
// day entirely. Both faults vanish by comparing at the resolution we display:
// whole calendar days, as strings, never crossing a timezone on the way.
export function daysBetween(fromISO, toISO) {
  const a = Date.parse(`${String(fromISO).slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${String(toISO).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  return Math.round((b - a) / 86_400_000);
}

export function shiftDate(dateISO, days) {
  const t = Date.parse(`${String(dateISO).slice(0, 10)}T00:00:00Z`);
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

export async function readState() {
  if (!existsSync(STATE_PATH())) return { techniques: {}, days: {} };
  try {
    const raw = JSON.parse(await readFile(STATE_PATH(), 'utf8'));
    return { techniques: raw.techniques || {}, days: raw.days || {} };
  } catch { return { techniques: {}, days: {} }; }
}

export async function writeState(state) {
  await mkdir(dataRoot(), { recursive: true });
  await writeFile(STATE_PATH(), JSON.stringify(state, null, 2), 'utf8');
  return state;
}

/* -------------------------------- the pick ------------------------------- */

// PURE. Given the curriculum, the state and the date, which ONE technique is
// today's — and is it new work or a return? Exported separately from the IO so
// the whole rota can be tested without touching disk.
//
// Order of decision:
//   1. a day already served keeps its answer forever (he may open Home twice);
//   2. the ROTA decides the SLOT from the day of the week — new, second, review;
//   3. a second day carries yesterday's technique, or becomes new if there is
//      nothing to carry (he did not open the app, or it is his first day);
//   4. Sunday reviews the most overdue, unless nothing has ever been taught;
//   5. otherwise the next untaught technique, in page order;
//   6. when the curriculum is exhausted every day reviews — the most overdue,
//      due or not, because "nothing today" helps nobody;
//   7. an empty catalogue returns null and the surfaces say so honestly.
export function pickForDay(techniques = [], state = {}, dateISO, { rota = ROTA } = {}) {
  const days = state.days || {};
  const settled = days[dateISO];
  if (settled?.id) {
    const found = techniques.find((t) => t.id === settled.id);
    if (found) return { technique: found, mode: MODES.has(settled.mode) ? settled.mode : 'new', why: settled.why || null, settled: true };
  }
  if (!techniques.length) return null;

  const st = state.techniques || {};
  const lastOn = (t) => st[t.id]?.lastSurfacedOn || String(st[t.id]?.lastSurfacedAt || '').slice(0, 10) || null;
  const untaught = techniques.filter((t) => !lastOn(t));
  const taught = techniques.filter((t) => lastOn(t));

  // whole days late: elapsed days minus the gap his practice count has earned
  const overdueBy = (t) => daysBetween(lastOn(t), dateISO) - SCHEDULE(practiceStep(state, t.id));
  const reviews = taught
    .map((t) => ({ t, over: overdueBy(t) }))
    .sort((a, b) => b.over - a.over || String(a.t.id).localeCompare(String(b.t.id)));

  const slot = rota[dayOfWeek(dateISO)] || 'new';

  // SECOND DAY — the same technique as yesterday, for a second go at the drill.
  // If yesterday has no record (he did not open the app, or this is his first
  // day) there is nothing to carry, so it becomes new work rather than a blank.
  if (slot === 'second') {
    const prev = days[shiftDate(dateISO, -1)];
    const carried = prev?.id ? techniques.find((t) => t.id === prev.id) : null;
    if (carried) return { technique: carried, mode: 'second', why: null };
  }

  // SUNDAY — the review. Most overdue first; if nothing has EVER been taught
  // there is nothing to review, so it falls through to new work.
  if (slot === 'review' && reviews.length) {
    const top = reviews[0];
    return { technique: top.t, mode: 'review', why: `the week's review — ${practisedPhrase(st[top.t.id], lastResultFor(state, top.t.id))}` };
  }

  if (untaught.length) return { technique: untaught[0], mode: 'new', why: null };
  // the catalogue is exhausted: keep reviewing rather than saying "nothing today"
  if (reviews.length) {
    const top = reviews[0];
    return { technique: top.t, mode: 'review', why: `the whole catalogue is taught — ${practisedPhrase(st[top.t.id], lastResultFor(state, top.t.id))}` };
  }
  return null;
}

const MODES = new Set(['new', 'second', 'review']);

function practisedPhrase(s = {}, last = null) {
  const tried = Number(s.tried) || 0;
  if (!tried) return 'shown before, never tried';
  const base = `practised ${tried} time${tried === 1 ? '' : 's'}`;
  // once he has said what happened, the review says it back: a technique that
  // never landed is a different Sunday from one that works every time
  const landed = Number(s.landed) || 0;
  if (landed) return `${base}, landed ${timesWord(landed)}${last === 'missed' ? ', not last time' : ''}`;
  if (Number(s.missed) > 0) return `${base}, not landed yet`;
  return base;
}

const timesWord = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// THE REEL — 25 Sep, from the Hormozi reel he sent (a card cycling through
// his books and landing on the day's tactic). On a NEW day Home reveals the
// pick on a reel of the techniques still waiting their turn.
//
// Theatre over a decision already made, never a roll: the list is served in
// curriculum order STARTING AT the pick, and the pick is what the reel lands
// on — the same pickForDay answer the brief speaks. With too few waiting to
// make a reel (the curriculum nearly taught) it passes the whole catalogue,
// so there is always something to pass. Pure, so the order is testable.
export const REEL_MAX = 12;
export function reelFor(techniques = [], state = {}, pickId) {
  const st = state.techniques || {};
  const lastOn = (t) => st[t.id]?.lastSurfacedOn || String(st[t.id]?.lastSurfacedAt || '').slice(0, 10) || null;
  const waiting = techniques.filter((t) => t.id === pickId || !lastOn(t));
  const pool = waiting.length >= 4 ? waiting : techniques;
  const at = pool.findIndex((t) => t.id === pickId);
  if (at === -1) return [];
  const out = [];
  for (let i = 0; i < Math.min(pool.length, REEL_MAX); i++) {
    const t = pool[(at + i) % pool.length];
    out.push({ id: t.id, name: t.name });
  }
  return out;
}

// THE SPOKEN LINE. Said in the morning brief, so it is two sentences and it
// ends on the DRILL — the thing he can actually do — rather than trailing off
// into theory. URLs and bracketed asides never reach it because nothing here
// is model prose: it is the same fields the card renders.
export function spokenTechniqueLine(pick) {
  if (!pick?.technique) return null;
  const t = pick.technique;
  const drill = String(t.drill || '').trim();
  if (!drill) return null;
  if (pick.mode === 'second') {
    // he heard what it is yesterday; today is a second go, so the line skips
    // the explanation and lands straight on the drill
    return `${t.name} again today, sir. ${drill}`.replace(/\s+/g, ' ').trim();
  }
  const open = pick.mode === 'review'
    ? `One you have met before, sir: ${t.name}.`
    : `Today's technique, sir: ${t.name}.`;
  const mid = String(t.summary || '').trim();
  return [open, mid, drill].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/* ---------------------------------- IO ----------------------------------- */

// Today's technique, stable: the first call on a given date RECORDS the pick,
// so every later reader — Home, the brief, the API — is handed the same one.
export async function techniqueForDay(vaultPath, dateISO, { record = true } = {}) {
  const techniques = flatten(await loadRepertoire(vaultPath));
  const state = await readState();
  const pick = pickForDay(techniques, state, dateISO);
  if (!pick) return null;
  if (record && !pick.settled) {
    state.days[dateISO] = { id: pick.technique.id, mode: pick.mode, why: pick.why || null, outcome: null };
    const prev = state.techniques[pick.technique.id] || {};
    state.techniques[pick.technique.id] = {
      ...prev,
      seen: (Number(prev.seen) || 0) + 1,
      tried: Number(prev.tried) || 0,
      skipped: Number(prev.skipped) || 0,
      // the LOCAL day it was served, as a date string — the schedule reads
      // this; the instant below is only a receipt for a human reading the file
      lastSurfacedOn: dateISO,
      lastSurfacedAt: new Date().toISOString(),
    };
    await writeState(state).catch(() => {});
  }
  const s = state.techniques[pick.technique.id] || {};
  const day = state.days[dateISO] || {};
  return {
    ...pick,
    outcome: day.outcome || null,
    // whether it LANDED, once he has said — Wrap the day asks (see logPractice)
    result: day.result || null,
    note: day.note || null,
    tried: Number(s.tried) || 0,
    landed: Number(s.landed) || 0,
    streak: computeStreak(state, dateISO),
    position: techniques.findIndex((t) => t.id === pick.technique.id) + 1,
    total: techniques.length,
    // only a NEW technique is revealed; a second day or a review is one he met
    reel: pick.mode === 'new' ? reelFor(techniques, state, pick.technique.id) : null,
  };
}

// THE DAILY PICK IS OFF (his call, 7 Dec 2026). The Leader now gives him one
// line to try each day (mockup 124), and two "try this today" items a day was
// one too many. The catalogue, its research, the reel of reports and the
// practice log all stay; only the daily serving stops. Every reader of today's
// technique (Home's card, the morning brief, "what's today's technique")
// goes through todayTechnique(), so this one constant is the switch. Off means
// nothing is recorded either: the state file is not touched.
export const DAILY_PICK = false;
export async function todayTechnique(vaultPath, dateISO, opts) {
  if (!DAILY_PICK) return null;
  return techniqueForDay(vaultPath, dateISO, opts);
}

// Consecutive days, counting back from today, on which he actually tried the
// technique. A day he has not answered yet does not break it; a "not today"
// does — an honest streak has to be breakable or it means nothing.
export function computeStreak(state = {}, dateISO) {
  const days = state.days || {};
  let streak = 0;
  for (let i = 0; i < 400; i++) {
    const day = days[shiftDate(dateISO, -i)];
    if (day?.outcome === 'tried') streak += 1;
    else if (day?.outcome === 'skipped') break;
    else if (i > 0) break; // an unanswered past day ends the count
  }
  return streak;
}

// Whether it LANDED — 25 Sep, the half of the Hormozi reel's loop Nova was
// missing: pick it, do it, report back. By then Nova had served a technique
// on eleven days and not one had been marked, so the answer is asked where
// he already looks in the evening (Wrap the day), against the technique's
// own Tell. Only a technique he TRIED can have landed, so a result travels
// with 'tried', and a pass takes it away.
export const RESULTS = ['landed', 'missed'];

// He marks it. 'tried' advances the interval for that technique; 'skipped'
// deliberately does NOT — exposure is not practice, so a technique he passed
// on comes back at the same short gap rather than graduating on a shrug.
// A result does not move the interval either: whether it landed is his
// record of what works, and the schedule stays about practice.
//
// `result`: undefined = not asked (the card's own two taps), so a result he
// already gave survives a re-mark of 'tried'; null = cleared on purpose.
//
// outcome null TAKES THE MARK BACK (9 Oct 2026): the tick receipt's Undo of
// a first mark. The day returns to unmarked, each tally it counted comes off,
// and its line leaves the log, so the record reads as if he never tapped.
export async function logPractice(vaultPath, dateISO, outcome, note = '', { result } = {}) {
  if (outcome === null) return clearPractice(vaultPath, dateISO);
  if (!['tried', 'skipped'].includes(outcome)) throw new Error("outcome must be 'tried' or 'skipped'");
  if (result != null && !RESULTS.includes(result)) throw new Error("result must be 'landed' or 'missed'");
  if (result && outcome !== 'tried') throw new Error('only a technique he tried can have landed');
  const state = await readState();
  const day = state.days[dateISO];
  if (!day?.id) throw new Error('no technique has been served for that day yet');
  const prev = state.techniques[day.id] || {};
  const was = day.outcome;
  const wasResult = day.result || null;
  const nextResult = outcome !== 'tried' ? null : result === undefined ? wasResult : result;
  if (was === outcome && nextResult === wasResult && !note) {
    // the same receipt as a real write, so the card never renders a blank
    // streak off a no-op (it used to return only { unchanged, outcome })
    return { unchanged: true, outcome, result: wasResult, tried: Number(prev.tried) || 0, landed: Number(prev.landed) || 0, streak: computeStreak(state, dateISO), logged: false };
  }

  // re-marking the same day corrects each tally rather than double-counting it
  const recount = (n, from, to, v) => Math.max(0, (Number(n) || 0) - (from === v ? 1 : 0) + (to === v ? 1 : 0));
  state.techniques[day.id] = {
    ...prev,
    tried: recount(prev.tried, was, outcome, 'tried'),
    skipped: recount(prev.skipped, was, outcome, 'skipped'),
    landed: recount(prev.landed, wasResult, nextResult, 'landed'),
    missed: recount(prev.missed, wasResult, nextResult, 'missed'),
    lastOutcome: outcome,
    lastOutcomeAt: new Date().toISOString(),
  };
  state.days[dateISO] = { ...day, outcome, result: nextResult, note: String(note || '').slice(0, 300) || null };
  await writeState(state);

  let logged = false;
  try {
    const techniques = flatten(await loadRepertoire(vaultPath));
    const t = techniques.find((x) => x.id === day.id);
    if (t) { await appendLog(vaultPath, dateISO, t.name, outcome, note, nextResult); logged = true; }
  } catch { /* the vault log is a nicety; the tally is the record */ }
  const s = state.techniques[day.id];
  return { outcome, result: nextResult, tried: s.tried, landed: s.landed, streak: computeStreak(state, dateISO), logged };
}

async function clearPractice(vaultPath, dateISO) {
  const state = await readState();
  const day = state.days[dateISO];
  if (!day?.id) throw new Error('no technique has been served for that day yet');
  const prev = state.techniques[day.id] || {};
  const was = day.outcome || null;
  const wasResult = day.result || null;
  if (!was) {
    return { unchanged: true, outcome: null, result: null, tried: Number(prev.tried) || 0, landed: Number(prev.landed) || 0, streak: computeStreak(state, dateISO), logged: false };
  }
  const less = (n, v) => Math.max(0, (Number(n) || 0) - (v ? 1 : 0));
  state.techniques[day.id] = {
    ...prev,
    tried: less(prev.tried, was === 'tried'),
    skipped: less(prev.skipped, was === 'skipped'),
    landed: less(prev.landed, wasResult === 'landed'),
    missed: less(prev.missed, wasResult === 'missed'),
  };
  state.days[dateISO] = { ...day, outcome: null, result: null, note: null };
  await writeState(state);
  let logged = false;
  try {
    const t = flatten(await loadRepertoire(vaultPath)).find((x) => x.id === day.id);
    const full = path.join(vaultPath, LOG_REL);
    if (t && existsSync(full)) {
      const raw = await readFile(full, 'utf8');
      const kept = raw.split('\n').filter((l) => !l.startsWith(`- ${dateISO} · **${t.name}**`));
      if (kept.length !== raw.split('\n').length) {
        await backupFile(full);
        await writeFile(full, `${kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`, 'utf8');
        logged = true;
      }
    }
  } catch { /* the vault log is a nicety; the tally is the record */ }
  const s = state.techniques[day.id];
  return { outcome: null, result: null, tried: s.tried, landed: s.landed, streak: computeStreak(state, dateISO), logged };
}

export function formatLogLine(dateISO, name, outcome, note = '', result = null) {
  const verb = outcome === 'tried' ? 'tried' : 'passed';
  const how = outcome === 'tried' && result ? ` · ${result === 'landed' ? 'landed' : 'didn’t land'}` : '';
  const n = String(note || '').replace(/\s+/g, ' ').trim();
  return `- ${dateISO} · **${name}** — ${verb}${how}${n ? ` · ${n}` : ''}`;
}

async function appendLog(vaultPath, dateISO, name, outcome, note, result = null) {
  const full = path.join(vaultPath, LOG_REL);
  await mkdir(path.dirname(full), { recursive: true });
  const raw = existsSync(full) ? await readFile(full, 'utf8') : LOG_HEADER;
  if (existsSync(full)) await backupFile(full);
  const line = formatLogLine(dateISO, name, outcome, note, result);
  // newest first, and a re-mark of the same day REPLACES its line instead of
  // stacking a contradicting second one
  const kept = raw.split('\n').filter((l) => !l.startsWith(`- ${dateISO} · **${name}**`));
  const headEnd = kept.findIndex((l) => l.startsWith('- '));
  const at = headEnd === -1 ? kept.length : headEnd;
  kept.splice(at, 0, line);
  // a markdown file ends with a newline; Obsidian and every diff expect it
  await writeFile(full, `${kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`, 'utf8');
}
