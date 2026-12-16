import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backupFile } from './backup.js';
import { doublingSchedule, pickDue } from './spacing.js';
import { quoteContext, reviewRank, quoteFor } from './reviewQuote.js';
import { rawSourceLabel } from './rawSourceLabel.js';

// THE DAILY REVIEW, ON A FORGETTING CURVE (mockup 96, audit
// design/audits/redesign-2026-09/27-daily-review.md). His intent: concepts
// and topics from his vault resurface on a widening schedule so he actually
// remembers them, without re-reading or re-listening every time.
//
// His calls (11 Oct 2026), honoured exactly:
//   - gaps 1·3·7·16·35·90·180 days, at most 5 a morning, one new concept on
//     a day with fewer than 3 due, most-overdue-first ordering
//   - answering is OPTIONAL — Next records grade 'read' and advances a step
//     like Got it; Got it/Fuzzy/Forgot stay as secondary, more precise taps
//   - a card only shown, never tapped, does not move
//   - his answers live in the vault (Wiki/Library/Review Log.md, one line
//     per answer); the schedule here is REBUILT from that log, never the
//     other way around — the log is the source of truth, this file is a
//     cache derived from it.
//
// WHY "NEW" NEEDS NO PERSISTED STATE: a page that has never been answered
// has no log line and so never enters `rebuildState`'s output. Each
// morning's "new" pick is therefore recomputed fresh from the same
// deterministic ordering (newest page first, then most backlinked, then
// title) — so an introduced-but-never-answered page is simply picked again
// tomorrow. The one case this simplification does not cover: a page shown
// as new today and never tapped will be offered again as "new" rather than
// "still due", which is the same honest outcome (it climbs nothing, it
// keeps showing) reached a different way.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_PATH = () => path.join(dataRoot(), 'concept-review.json');

export const LOG_REL = 'Wiki/Library/Review Log.md';
const LOG_HEADER = `# Review Log

One line per answer, newest first. Rebuilt into concept-review.json; this
file is the record he can read and edit.

`;

// pinned beside the Library's and the Leader's schedules in twins.test.js
export const GAPS = [1, 3, 7, 16, 35, 90, 180];
export const DAILY = 5;
export const NEW_WHEN_BELOW = 3;
export const GRADES = ['got', 'fuzzy', 'forgot', 'read'];
export const GRADE_LABEL = { got: 'Got it', fuzzy: 'Fuzzy', forgot: 'Forgot', read: 'Read' };
const LABEL_GRADE = Object.fromEntries(Object.entries(GRADE_LABEL).map(([g, l]) => [l, g]));

/* ------------------------------ date math -------------------------------- */
// Pure calendar-string arithmetic — dates in and out are local YYYY-MM-DD
// strings (localDate.js's localDateISO at the caller), never machine-local
// Date math, so this file carries no timezone opinion of its own (the AEST
// trap this platform has already paid for more than once).

export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
export function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/* -------------------------------- grading --------------------------------- */

// The next step after a grade, from the audit's table — 'read' behaves like
// 'got' (his change to the mockup: answering is optional, Next still moves
// the card). Pure; no dates.
export function nextStep(step, grade) {
  const s = Math.max(0, Number(step) || 0);
  if (grade === 'got' || grade === 'read') return Math.min(s + 1, GAPS.length - 1);
  if (grade === 'fuzzy') return s;
  return 0; // forgot
}

// One grade applied to one card. `card` is {step, due} or null (never seen).
export function answer(card, grade, today) {
  if (!GRADES.includes(grade)) throw new Error(`grade must be one of: ${GRADES.join(', ')}`);
  const step = nextStep(card?.step, grade);
  return { step, due: shiftDate(today, GAPS[step]) };
}

/* --------------------------------- state ---------------------------------- */

export async function readLog(vaultPath) {
  const full = path.join(vaultPath, LOG_REL);
  if (!existsSync(full)) return [];
  const raw = await readFile(full, 'utf8');
  return raw.split('\n').filter((l) => l.startsWith('- '));
}

export function parseLogLine(line) {
  const m = line.match(/^-\s+(\d{4}-\d{2}-\d{2})\s+·\s+\[\[([^\]]+)\]\]\s+·\s+(.+?)\s*$/);
  if (!m) return null;
  const [, date, title, label] = m;
  const grade = LABEL_GRADE[label.trim()];
  if (!grade) return null;
  return { date, title: title.trim(), grade };
}

export function formatLogLine(date, title, grade) {
  return `- ${date} · [[${title}]] · ${GRADE_LABEL[grade]}`;
}

// Replay every answer, oldest first PER CONCEPT (file order does not need to
// be chronological across concepts — only a single concept's own answers
// need to apply in date order, and the re-mark rule below keeps one line per
// concept per day so there is exactly one grade to apply for that day).
// Returns { [pageId]: { step, due } } plus the per-concept answer history
// (date + grade), used for the card's curve dots.
export function rebuildState(lines, titleToId) {
  const byConcept = new Map(); // id -> [{date, grade}]
  for (const raw of lines) {
    const parsed = parseLogLine(raw);
    if (!parsed) continue;
    const id = titleToId.get(parsed.title.toLowerCase());
    if (!id) continue; // a renamed/deleted page — the log line stays, honestly orphaned
    if (!byConcept.has(id)) byConcept.set(id, []);
    byConcept.get(id).push({ date: parsed.date, grade: parsed.grade });
  }
  const cards = {};
  const history = {};
  for (const [id, answers] of byConcept) {
    answers.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let card = null;
    for (const a of answers) card = answer(card, a.grade, a.date);
    cards[id] = card;
    history[id] = answers;
  }
  return { cards, history };
}

export async function loadReviewState(vaultPath, titleToId) {
  const lines = await readLog(vaultPath);
  return rebuildState(lines, titleToId);
}

// cache so a day of card renders doesn't re-read + re-parse the log on every
// request; invalidated by writing a new answer
let cache = null;
export async function getReviewState(vaultPath, titleToId) {
  if (cache && cache.vaultPath === vaultPath) return cache.state;
  const state = await loadReviewState(vaultPath, titleToId);
  cache = { vaultPath, state };
  await persistState(state.cards).catch(() => {}); // best-effort mirror to disk, never load-bearing
  return state;
}
function invalidateCache() { cache = null; }

async function persistState(cards) {
  await mkdir(dataRoot(), { recursive: true });
  await writeFile(STATE_PATH(), JSON.stringify({ cards, rebuiltAt: new Date().toISOString() }, null, 2), 'utf8');
}

/* --------------------------------- picking --------------------------------- */

// Which previously-answered cards are due today, ranked furthest-past-their-
// own-gap first (daysBetween(due, today) / GAPS[step]), then the lower step,
// then title — the audit's ordering, exactly.
export function dueCards(cards, pagesById, today) {
  const out = [];
  for (const [id, card] of Object.entries(cards)) {
    const page = pagesById.get(id);
    if (!page) continue; // the page is gone from the vault; nothing to show
    if (!inReview(page)) continue; // marked out of the review since it was answered
    if (card.due > today) continue;
    const late = Math.max(0, daysBetween(card.due, today));
    out.push({ id, page, step: card.step, due: card.due, score: late / GAPS[card.step] });
  }
  out.sort((a, b) => b.score - a.score || a.step - b.step || titleKey(a.page.title).localeCompare(titleKey(b.page.title)));
  return out;
}

// The week ahead, by pages due (mockup 96's done state), and the next day
// anything is due at all (the "nothing due" row). Counted from the real
// schedule only; a page whose card is gone from the vault is not counted.
export function aheadOf(cards, pagesById, today, days = 7) {
  const counts = new Map();
  let next = null;
  for (const [id, card] of Object.entries(cards)) {
    if (!pagesById.has(id) || !card?.due || card.due <= today) continue;
    counts.set(card.due, (counts.get(card.due) || 0) + 1);
    if (!next || card.due < next) next = card.due;
  }
  const ahead = [];
  for (let i = 1; i <= days; i++) {
    const date = shiftDate(today, i);
    ahead.push({ date, count: counts.get(date) || 0 });
  }
  return { ahead, nextDue: next ? { date: next, count: counts.get(next) } : null };
}

// Frontmatter is YAML: a bare `date: 2026-09-14` arrives as a Date object
// and a numeric title as a number. Every comparison goes through these, so
// one odd page can never 500 the whole morning (it did, on his vault, 11 Oct).
const dateKey = (v) => (v instanceof Date ? (Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10)) : String(v ?? ''));
const titleKey = (v) => String(v ?? '');

// NOT EVERY CONCEPT PAGE IS SOMETHING HE LEARNED (13 Oct 2026). On his phone
// the morning's "new" card was "Caption-Carried Payloads & Silent
// Transcripts": a page about how Nova's video ingest fails on music-only
// reels, which says of itself "a page about the vault's own method, not
// about a subject". He called it "a ridiculous retrieval of an irrelevant
// video". A page about the machinery is the house's notes, not his
// knowledge, so it never enters the review: tagged `vault-methodology` (or
// `review: false` in its frontmatter, his own off switch for any page).
export const NOT_REVIEWED_TAGS = new Set(['vault-methodology']);
const tagList = (p) => (Array.isArray(p?.tags) ? p.tags : typeof p?.tags === 'string' ? p.tags.split(/[,\s]+/) : [])
  .map((t) => String(t).trim().toLowerCase()).filter(Boolean);

// THE REVIEW IS FOR THE MIND, NOT THE BODY (15 Oct 2026). Two mornings
// running his card was a training page ("Lats vs Upper Back in Pulling",
// from a Janicki × Tennyson video): newest-first meant whatever was ingested
// last, and lately that was gym video. His words: the review is for
// "psychological or self-help kind of concepts... not things like work out
// and training information" (Williamson, Hormozi, the Diary of a CEO, books
// like The Next Conversation). Training already has its own home in Train
// and Coach. The domain is read from the page's own `tags:`, which the
// ingest model wrote when it filed the page (a classification already made,
// not a keyword guess at the body text): a page is the body's when its
// leading tag is a body tag, or body tags are at least half its tags. So
// "3rd Law: Make It Easy" (habits, ..., nutrition) stays, "The Three-
// Exercise Constraint" (health, training, ...) goes. `review: true` in a
// page's frontmatter is his override to bring any page back.
export const BODY_TAGS = new Set([
  'training', 'hypertrophy', 'fitness', 'bodybuilding', 'exercise', 'exercise-science',
  'exercise-selection', 'exercise-execution', 'resistance-training', 'strength', 'cardio',
  'programming', 'progressive-overload', 'biomechanics', 'injury', 'mobility', 'aesthetics',
  'nutrition', 'diet', 'protein', 'supplements', 'fat-loss', 'body-composition', 'hydration',
  'health', 'sleep', 'recovery', 'longevity', 'aging', 'mitochondria', 'light',
  'circadian-rhythm', 'circadian', 'cortisol', 'bone-density', 'biological-age',
]);
export function bodyDomain(p) {
  const tags = tagList(p);
  if (!tags.length) return false;
  if (BODY_TAGS.has(tags[0])) return true;
  return tags.filter((t) => BODY_TAGS.has(t)).length * 2 >= tags.length;
}

export function reviewable(p) {
  if (!p || (p.type !== 'concept' && p.type !== 'topic')) return false;
  const flag = p.review ?? p.frontmatter?.review;
  if (flag === false) return false;
  if (tagList(p).some((t) => NOT_REVIEWED_TAGS.has(t))) return false;
  return flag === true || !bodyDomain(p);
}

// THE BODY LANE (his call, 15 Oct 2026, option 3 of three): sleep, stress,
// recovery and Huberman-style health science get their own small review,
// with nothing new on Home. One day a week (BODY_DAY, Sunday) the day's new
// concept comes from this pool, and once a day's reviews are done "Draw one
// early" can draw "a body one". Gym technique and nutrition stay out of it:
// those live in Train/Coach and Fuel. Stricter than bodyDomain: ANY gym or
// nutrition tag makes a page training's ("Lats vs Upper Back" leads with
// `health` and would otherwise slip in).
export const TRAINING_TAGS = new Set([
  'training', 'hypertrophy', 'fitness', 'bodybuilding', 'exercise', 'exercise-science',
  'exercise-selection', 'exercise-execution', 'resistance-training', 'strength', 'cardio',
  'programming', 'progressive-overload', 'biomechanics', 'injury', 'mobility', 'aesthetics',
  'nutrition', 'diet', 'protein', 'fat-loss', 'body-composition',
]);
export const BODY_DAY = 0; // Sunday
export const LANES = ['mind', 'body'];
const trainingDomain = (p) => tagList(p).some((t) => TRAINING_TAGS.has(t));
export function bodyLane(p) {
  if (!p || (p.type !== 'concept' && p.type !== 'topic')) return false;
  const flag = p.review ?? p.frontmatter?.review;
  if (flag === false || flag === true) return false; // his own call settles it (true = the mind review)
  if (tagList(p).some((t) => NOT_REVIEWED_TAGS.has(t))) return false;
  return bodyDomain(p) && !trainingDomain(p);
}
// in either review: what an answered card may come back from
export const inReview = (p) => reviewable(p) || bodyLane(p);
export const laneOf = (p) => (bodyLane(p) ? 'body' : 'mind');
const inLane = (lane) => (lane === 'body' ? bodyLane : reviewable);
const weekday = (dateStr) => new Date(`${dateStr}T00:00:00Z`).getUTCDay();

// How far one idea reaches: the distinct sources it stands on, plus the
// OTHER sources its linked reviewable pages come from. His ask (15 Oct): a
// concept is "made even stronger if it has links with other information" —
// a chapter of The Next Conversation that a Diary of a CEO episode also
// makes. So the idea that bridges a book and a podcast comes before an idea
// only one video ever said.
const sourceTitles = (p) => new Set((p?.sources || []).map((s) => String(s?.title ?? '').toLowerCase()).filter(Boolean));
export function reach(page, byTitle) {
  const own = sourceTitles(page);
  const all = new Set(own);
  for (const link of page.links || []) {
    const target = byTitle.get(String(link).toLowerCase());
    if (!target || target.id === page.id || laneOf(target) !== laneOf(page) || !inReview(target)) continue;
    for (const s of sourceTitles(target)) all.add(s);
  }
  return { own: own.size, bridged: all.size - own.size };
}

// Candidates never in the log, ranked: one specific concept before a broad
// topic hub (he asked for "a specific chapter or concept"); then reach (up
// to three sources of its own, beyond which a page is a survey, then more
// sources bridged through its links; see `reach`); then newest
// page first (its concept page's own date, standing in for "the day after
// the source was ingested, while the curve is steepest"), then most
// backlinked, then title.
//
// MOCKUP 116 (his ask, 13 Nov 2026): the card leads with a podcast line, so
// his named shows (Chris Williamson, Alex Hormozi, The Diary of a CEO) come
// FIRST, and within them a page that has a line to lead with (the speaker's
// words, and a speaker or a show to put them to) before one that has not.
// Both read only what the vault says about the page's sources; see
// reviewQuote.js. Pages with neither keep the order they had.
export const leadable = (q) => !!q && !!(q.who || q.show);
export function newCandidates(pages, cards, backlinkCounts, lane = 'mind', ctx = null) {
  const seen = new Set(Object.keys(cards));
  const byTitle = new Map(pages.map((p) => [titleKey(p.title).toLowerCase(), p]));
  const fits = inLane(lane);
  const qctx = ctx || quoteContext(pages);
  const quoteRank = (p) => {
    const r = reviewRank(p, qctx);
    return { named: !!r.show, lead: r.hasQuote && leadable(quoteFor(p, qctx, { rank: r })) };
  };
  return pages
    .filter((p) => fits(p) && !seen.has(p.id))
    .map((p) => ({ id: p.id, page: p, backlinks: backlinkCounts?.get(p.id) || 0, reach: reach(p, byTitle), ...quoteRank(p) }))
    .sort((a, b) => (b.named - a.named)
      || (b.lead - a.lead)
      || (a.page.type === 'topic') - (b.page.type === 'topic')
      || Math.min(b.reach.own, 3) - Math.min(a.reach.own, 3)
      || b.reach.bridged - a.reach.bridged
      || dateKey(b.page.date).localeCompare(dateKey(a.page.date))
      || b.backlinks - a.backlinks
      || titleKey(a.page.title).localeCompare(titleKey(b.page.title)));
}

// The concept answered most recently: its answer date is its due date less
// the gap it was given. Used only to rotate the day's new pick away from the
// source he just reviewed, so one 32-page episode cannot fill a fortnight.
function lastAnsweredId(cards) {
  let best = null;
  for (const [id, c] of Object.entries(cards || {})) {
    if (!c?.due) continue;
    const at = shiftDate(c.due, -GAPS[c.step] || 0);
    if (!best || at > best.at) best = { id, at };
  }
  return best?.id || null;
}

// BRING BACK WHAT NEVER CAME UP (audit #3: 129 of 289 Concepts were never in a
// prompt, a read or a reply). The new pick had no memory of what it showed: the
// top candidate stayed the top candidate until he graded it, and in 23 days he
// graded one, so one card sat there. Now a shown concept steps back on the
// Leader's own widening gap (lib/spacing.js pickDue, 3 days doubling to 35) and
// the next one gets its turn. The shared rank above still decides who is next:
// mind only, cross-source first. Passing one by with Next costs it two extra
// steps of gap: that is the only dismissal the card has, and his call
// (11 Oct) stands that Next counts as read, so the page is not punished twice.
export const SURFACE_SCHEDULE = doublingSchedule(3, 35);
export const DISMISS_STEPS = 2;

// The day's new pick: the best-ranked candidate due its turn, not from the
// source of the concept he answered last, or simply the best when every
// candidate is. Without a surfacing record, it is the ranked list as before.
export function pickNew(pages, cards, backlinkCounts, lane = 'mind', { spacing = {}, nowMs = Date.now(), ctx = null } = {}) {
  const ranked = newCandidates(pages, cards, backlinkCounts, lane, ctx);
  const byId = new Map(ranked.map((c) => [c.id, c]));
  const due = pickDue(ranked.map((c) => c.id), spacing, nowMs, ranked.length, SURFACE_SCHEDULE).map((id) => byId.get(id));
  const pool = due.length ? due : ranked;
  const lastId = lastAnsweredId(cards);
  const last = lastId ? pages.find((p) => p.id === lastId) : null;
  const avoid = sourceTitles(last);
  if (!avoid.size) return pool[0] || null;
  return pool.find((c) => ![...sourceTitles(c.page)].some((t) => avoid.has(t))) || pool[0] || null;
}

// A card he passed by stays out of the queue until its widened gap has run.
const passedOver = (id, spacing, nowMs) => !!spacing[id]?.dismissed && !pickDue([id], spacing, nowMs, 1, SURFACE_SCHEDULE).length;

/* --------------------------- what has been surfaced ------------------------ */

const SURFACED_PATH = () => path.join(dataRoot(), 'concept-surfaced.json');

async function readSurfaced() {
  try { return JSON.parse(await readFile(SURFACED_PATH(), 'utf8')) || {}; } catch { return {}; }
}
async function writeSurfaced(state) {
  await mkdir(path.dirname(SURFACED_PATH()), { recursive: true }).catch(() => {});
  await writeFile(SURFACED_PATH(), JSON.stringify(state, null, 2), 'utf8');
}

/** Pure. One showing a day, however many times Home is drawn. */
export function noteSurfaced(state, id, day, nowMs) {
  const s = state[id];
  if (s?.lastDay === day) return state;
  return { ...state, [id]: { ...s, count: (s?.count || 0) + 1, lastAt: nowMs, lastDay: day } };
}

/** Pure. He passed it by: the gap widens by two steps. */
export function noteDismissed(state, id, nowMs) {
  const s = state[id];
  return { ...state, [id]: { ...s, count: (s?.count || 1) + DISMISS_STEPS, lastAt: s?.lastAt || nowMs, dismissed: (s?.dismissed || 0) + 1 } };
}

/** What has already had its turn: this card's own record, plus the concepts the
 *  Leader has already worked into his ideas, keyed by page. */
export function surfacedSpacing(own, leaderSpacing, pages) {
  const out = {};
  for (const p of pages) {
    const seen = leaderSpacing?.[`concept:${p.title}`];
    if (seen) out[p.id] = seen;
  }
  return { ...out, ...own };
}

async function spacingFor(pages) {
  let leader = {};
  try { leader = (await (await import('./leader.js')).readLeaderState()).spacing || {}; } catch { /* the card's own record stands alone */ }
  return surfacedSpacing(await readSurfaced(), leader, pages);
}

// The whole day's queue: up to DAILY ids, due cards first (most overdue),
// one new concept slotted in when fewer than NEW_WHEN_BELOW are due.
export function buildQueue({ pages, cards, backlinkCounts, today, daily = DAILY, newWhenBelow = NEW_WHEN_BELOW, spacing = {}, nowMs = Date.now(), ctx = null }) {
  const pagesById = new Map(pages.map((p) => [p.id, p]));
  const due = dueCards(cards, pagesById, today).filter((d) => !passedOver(d.id, spacing, nowMs));
  const queue = due.slice(0, daily).map((d) => ({ id: d.id, page: d.page, step: d.step, kind: 'due' }));
  if (due.length < newWhenBelow && queue.length < daily) {
    // Sunday's new concept is the body's; an empty body pool falls back
    const pick = (weekday(today) === BODY_DAY && pickNew(pages, cards, backlinkCounts, 'body', { spacing, nowMs, ctx }))
      || pickNew(pages, cards, backlinkCounts, 'mind', { spacing, nowMs, ctx });
    if (pick) queue.push({ id: pick.id, page: pick.page, step: 0, kind: 'new' });
  }
  return { queue: queue.slice(0, daily), dueCount: due.length };
}

/* ---------------------------------- write ---------------------------------- */

// One answer, written to the vault log (newest line first; re-grading the
// SAME concept on the SAME day replaces its one line rather than stacking a
// contradiction, same rule as the Repertoire Log). Returns enough to build
// an inbox undoData that reverses this exact write.
export async function appendAnswer(vaultPath, { date, title, grade }) {
  const full = path.join(vaultPath, LOG_REL);
  await mkdir(path.dirname(full), { recursive: true });
  const existedBefore = existsSync(full);
  const raw = existedBefore ? await readFile(full, 'utf8') : LOG_HEADER;
  if (existedBefore) await backupFile(full);
  const line = formatLogLine(date, title, grade);
  const lines = raw.split('\n');
  const prevLine = lines.find((l) => l.startsWith(`- ${date} · [[${title}]] ·`)) || null;
  const kept = lines.filter((l) => !l.startsWith(`- ${date} · [[${title}]] ·`));
  const headEnd = kept.findIndex((l) => l.startsWith('- '));
  const at = headEnd === -1 ? kept.length : headEnd;
  kept.splice(at, 0, line);
  const out = `${kept.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`;
  await writeFile(full, out, 'utf8');
  invalidateCache();
  return { relPath: LOG_REL, line, prevLine, createdFile: !existedBefore };
}

// The exact reverse of appendAnswer: take the written line back out, and put
// back whatever line (if any) it replaced — an identity round-trip, never
// touching any other line in the file.
export async function undoAnswer(vaultPath, undo) {
  const full = path.join(vaultPath, undo.relPath || LOG_REL);
  if (!existsSync(full)) return false;
  await backupFile(full);
  const raw = await readFile(full, 'utf8');
  const lines = raw.split('\n');
  const i = lines.indexOf(undo.line);
  if (i === -1) return false;
  if (undo.prevLine) lines[i] = undo.prevLine;
  else lines.splice(i, 1);
  const out = `${lines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '')}\n`;
  await writeFile(full, out, 'utf8');
  invalidateCache();
  return true;
}

export { invalidateCache as _invalidateReviewCache };

/* ----------------------------- composition --------------------------------- */
// Everything above is pure or vault-only. These are the whole-vault views the
// route layer actually serves: the day's queue with a source, connected
// notes and a curve ready to draw, and the write path for one tap.

export function titleToIdMap(pages) {
  return new Map(pages.map((p) => [p.title.toLowerCase(), p.id]));
}

// 2 to 4 connected notes from the page's own links — mutual links (the
// target links back) first, then the most backlinked overall, then title.
export function connectedNotes(page, pages, backlinkCounts, max = 4) {
  const byTitle = new Map(pages.map((p) => [p.title.toLowerCase(), p]));
  // the card shows only the first, so it should be the one that joins this
  // idea to ANOTHER source (the book chapter beside the podcast, 15 Oct),
  // a specific concept before a broad topic hub, and never a training page
  // beside a mind one
  const own = sourceTitles(page);
  const tier = (t) => {
    const linksBack = (t.links || []).some((l) => String(l).toLowerCase() === titleKey(page.title).toLowerCase());
    const elsewhere = [...sourceTitles(t)].some((s) => !own.has(s));
    return (laneOf(t) !== laneOf(page) || trainingDomain(t) ? 8 : 0) + (elsewhere ? 0 : 4) + (t.type === 'topic' ? 2 : 0) + (linksBack ? 0 : 1);
  };
  const targets = [];
  for (const link of page.links || []) {
    const target = byTitle.get(String(link).toLowerCase());
    if (!target || target.id === page.id || targets.includes(target)) continue;
    targets.push(target);
  }
  const rank = (a, b) => tier(a) - tier(b) || (backlinkCounts.get(b.id) || 0) - (backlinkCounts.get(a.id) || 0) || titleKey(a.title).localeCompare(titleKey(b.title));
  targets.sort(rank);
  return targets.slice(0, max).map((p) => ({ id: p.id, title: p.title, type: p.type }));
}

// The first `sources:` page, by its real url — never the concept's own
// title as a stand-in (the honesty rule mockup 96 names explicitly).
// A raw copy ("Original - <job id>") is named by what it is, read from its
// own opening lines (rawSourceLabel.js, his ask 16 Dec): the job id is a file
// name, never a title he should have to read.
const ID_NAMED = /^Original - [0-9a-f]{6,}$/i;
export function resolveSource(page, pages) {
  if (!page.sources?.length) return null;
  const byTitle = new Map(pages.map((p) => [p.title.toLowerCase(), p]));
  const [first, ...more] = page.sources;
  const key = first.title.toLowerCase();
  const src = byTitle.get(key)
    || pages.find((p) => p.type === 'raw' && path.basename(p.relPath || '', '.md').toLowerCase() === key);
  // only a copy named by its id is relabelled: a raw file with a human name
  // (Raw/Jefferson Fisher/...) already says what it is
  if (ID_NAMED.test(first.title)) {
    const raw = rawSourceLabel(src, pages);
    return { title: raw?.title || 'A source Nova saved', time: first.time || null, url: raw?.url || src?.url || null, extra: more.length };
  }
  return { title: first.title, time: first.time || null, url: src?.url || null, extra: more.length };
}

// The one card shape every caller below returns — the fields the mockup's
// card and sheet both read.
// ONE SENTENCE OF THE IDEA (mockup 116, under "The idea"): the first sentence
// of the page's own opening paragraph, cut at a word if it runs long. Read
// from the page, never written by a model.
export function ideaSentence(paragraph, max = 190) {
  const text = titleKey(paragraph).replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const m = text.match(/^(.+?[.!?])(?:\s|$)/);
  const first = (m ? m[1] : text).trim();
  if (first.length <= max) return first;
  const cut = first.slice(0, max).replace(/\s+\S*$/, '').replace(/[,;:\s]+$/, '');
  return `${cut}…`;
}

function buildItemView({ id, kind, page, pages, cards, history, backlinkCounts, today, ctx }) {
  const card = cards[id] || null;
  const answered = !!card && card.due > today;
  const qctx = ctx || quoteContext(pages);
  return {
    id, kind, answered,
    // the speaker's own words, checked against the transcript (null when the
    // page has none), and the one sentence of the idea behind them
    quote: quoteFor(page, qctx),
    idea: { title: page.title, sentence: ideaSentence(page.paragraphs?.[0]) },
    lane: laneOf(page),
    title: page.title, type: page.type,
    gist: page.paragraphs?.[0] || null,
    source: resolveSource(page, pages),
    connected: connectedNotes(page, pages, backlinkCounts),
    history: history[id] || [],
    step: card ? card.step : 0,
    due: card ? card.due : null,
  };
}

async function loadVaultView(vaultPath, vault) {
  const pages = await vault.listPages();
  const titleToId = titleToIdMap(pages);
  const backlinkCounts = await vault.backlinkCounts(pages);
  const { cards, history } = await getReviewState(vaultPath, titleToId);
  return { pages, backlinkCounts, cards, history, ctx: quoteContext(pages) };
}

// Read-only view for callers that must not touch surfaced/review state
// (the widget's line pool). Same read as the review's own.
export async function reviewPool(vaultPath, vault) {
  return loadVaultView(vaultPath, vault);
}

// in-memory only: which ids were picked for today, so the pips ("N of M")
// stay stable through the session even once an answer moves a card off
// today's due list. Lost on restart — the honest fallback is simply picking
// fresh (still deterministic, still correct), never inventing a count.
let todayPick = null;

export async function reviewToday(vaultPath, vault, now = new Date()) {
  const { localDateISO } = await import('./localDate.js');
  const today = localDateISO(now);
  const { pages, backlinkCounts, cards, history, ctx } = await loadVaultView(vaultPath, vault);

  if (!todayPick || todayPick.date !== today) {
    const spacing = await spacingFor(pages);
    const { queue } = buildQueue({ pages, cards, backlinkCounts, today, spacing, nowMs: now.getTime(), ctx });
    todayPick = { date: today, items: queue.map((q) => ({ id: q.id, kind: q.kind })) };
    // a shown concept steps back, tomorrow the next one gets its turn. A failed
    // write costs a repeat of today's card, never today's card.
    const fresh = queue.filter((q) => q.kind === 'new');
    if (fresh.length) {
      let state = await readSurfaced();
      for (const q of fresh) state = noteSurfaced(state, q.id, today, now.getTime());
      await writeSurfaced(state).catch(() => {});
    }
  }

  const pagesById = new Map(pages.map((p) => [p.id, p]));
  const items = todayPick.items
    .map(({ id, kind }) => ({ id, kind, page: pagesById.get(id) }))
    .filter((i) => i.page)
    .map(({ id, kind, page }) => buildItemView({ id, kind, page, pages, cards, history, backlinkCounts, today, ctx }));

  const dueCount = dueCards(cards, pagesById, today).length;
  const { ahead, nextDue } = aheadOf(cards, pagesById, today);
  return {
    ahead, nextDue,
    date: today,
    items,
    total: items.length,
    doneCount: items.filter((i) => i.answered).length,
    dueCount, // the real backlog, independent of what fit in today's cap
  };
}

// "Draw one early" (his call: the shuffle reel survives only here, once the
// day's reviews are done). A random concept/topic page never yet logged —
// the same pool buildQueue's "new" rule draws from, just unordered. It
// enters as new: answering it writes the very same log line any other
// answer would.
export async function drawEarly(vaultPath, vault, now = new Date(), lane = 'mind') {
  const { localDateISO } = await import('./localDate.js');
  const today = localDateISO(now);
  const { pages, backlinkCounts, cards, history, ctx } = await loadVaultView(vaultPath, vault);
  const candidates = newCandidates(pages, cards, backlinkCounts, lane, ctx);
  if (!candidates.length) return null;
  const pick = candidates[Math.floor(Math.random() * candidates.length)];
  return buildItemView({ id: pick.id, kind: 'new', page: pick.page, pages, cards, history, backlinkCounts, today, ctx });
}

// One arbitrary page's card view (used after the reel lands, and by the
// sheet for a page outside today's queue). Returns null for a page the
// vault no longer has.
export async function reviewItemFor(vaultPath, vault, pageId, now = new Date()) {
  const { localDateISO } = await import('./localDate.js');
  const today = localDateISO(now);
  const { pages, backlinkCounts, cards, history, ctx } = await loadVaultView(vaultPath, vault);
  const page = pages.find((p) => p.id === pageId);
  if (!page) return null;
  const kind = cards[pageId] ? 'due' : 'new';
  return buildItemView({ id: pageId, kind, page, pages, cards, history, backlinkCounts, today, ctx });
}

// One tap: write the vault log line, rebuild the schedule, and return the
// Inbox record (kind 'concept-recall', undoable) plus the item's new state.
export async function submitAnswer(vaultPath, vault, { pageId, grade }, now = new Date()) {
  const { localDateISO } = await import('./localDate.js');
  const today = localDateISO(now);
  const page = await vault.getPage(pageId).catch(() => null);
  if (!page) throw new Error('that page is no longer in the vault');
  if (!GRADES.includes(grade)) throw new Error(`grade must be one of: ${GRADES.join(', ')}`);

  const written = await appendAnswer(vaultPath, { date: today, title: page.title, grade });
  // Next without a grade: he moved past it, so it steps further back
  const surfaced = grade === 'read' ? await readSurfaced() : null;
  if (surfaced) await writeSurfaced(noteDismissed(surfaced, pageId, now.getTime())).catch(() => {});

  const pages = await vault.listPages();
  const titleToId = titleToIdMap(pages);
  const { cards } = await getReviewState(vaultPath, titleToId);
  const card = cards[pageId] || null;

  const { createRecord } = await import('./inboxStore.js');
  const { randomUUID } = await import('node:crypto');
  const at = now.toISOString();
  const record = await createRecord({
    id: randomUUID().slice(0, 8), kind: 'concept-recall',
    text: `Daily review: ${page.title} — ${GRADE_LABEL[grade]}.`,
    source: 'review', mode: 'auto', status: 'filed', auto: true,
    createdAt: at, filedAt: at, destination: written.relPath,
    undoData: { route: 'concept-recall', ...written, ...(surfaced ? { surfaced: { pageId, before: surfaced[pageId] ?? null } } : {}) },
  });

  return { record, pageId, grade, step: card?.step ?? 0, due: card?.due ?? null };
}

// NOT FOR ME (mockup 116, the new line's second button): the page is passed
// by without any answer. NOTHING is written to the Review Log (its shape and
// its grades are a contract); the page only steps back on the surfacing
// record, the same two-step gap Next used to cost it, and today's day drops
// by one. Undoable on the Inbox rails like every answer.
export async function skipPage(vaultPath, vault, { pageId }, now = new Date()) {
  const page = await vault.getPage(pageId).catch(() => null);
  if (!page) throw new Error('that page is no longer in the vault');
  const state = await readSurfaced();
  const before = state[pageId] ?? null;
  await writeSurfaced(noteDismissed(state, pageId, now.getTime()));
  const slot = todayPick?.items.find((i) => i.id === pageId) || null;
  const at = slot ? todayPick.items.findIndex((i) => i.id === pageId) : -1;
  if (slot) todayPick = { ...todayPick, items: todayPick.items.filter((i) => i.id !== pageId) };

  const { createRecord } = await import('./inboxStore.js');
  const { randomUUID } = await import('node:crypto');
  const stamp = now.toISOString();
  const record = await createRecord({
    id: randomUUID().slice(0, 8), kind: 'concept-recall',
    text: `Daily review: ${page.title} — passed by.`,
    source: 'review', mode: 'auto', status: 'filed', auto: true,
    createdAt: stamp, filedAt: stamp, destination: 'Daily review — passed by, nothing written to the Review Log',
    undoData: { route: 'concept-recall', skipped: { pageId, before, slot, at, date: todayPick?.date || null } },
  });
  return { record, pageId };
}

export async function undoConceptAnswer(vaultPath, undo) {
  if (undo.skipped) {
    const k = undo.skipped;
    const state = { ...(await readSurfaced()) };
    if (k.before) state[k.pageId] = k.before; else delete state[k.pageId];
    await writeSurfaced(state).catch(() => {});
    if (k.slot && todayPick && todayPick.date === k.date && !todayPick.items.some((i) => i.id === k.pageId)) {
      const items = todayPick.items.slice();
      items.splice(Math.min(Math.max(k.at, 0), items.length), 0, k.slot);
      todayPick = { ...todayPick, items };
    }
    return 'put that page back in today’s review';
  }
  const removed = await undoAnswer(vaultPath, undo);
  if (undo.surfaced?.pageId) {
    const state = { ...(await readSurfaced()) };
    if (undo.surfaced.before) state[undo.surfaced.pageId] = undo.surfaced.before;
    else delete state[undo.surfaced.pageId];
    await writeSurfaced(state).catch(() => {});
  }
  return removed ? 'took that review answer back off the Review Log' : 'that review answer was already gone from the Review Log';
}
