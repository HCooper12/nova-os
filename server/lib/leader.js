import { readFile, writeFile, mkdir, rename, readdir, rm } from 'node:fs/promises';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { doublingSchedule, pickDue } from './spacing.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { NOVA_LENS } from './lens.js';
import { boundaryArgs } from './spawnBoundary.js';
import { modelFor, laneSkipped, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { parseEnvelope } from './modelSpend.js';
import { TRY_REPLIES } from './leaderFocus.js';
import { isAllDay } from './daySense.js';

// THE LEADER — Hayden's leadership development agent. Its whole job is to
// make the leadership knowledge he already collects (podcasts, books, notes,
// woven concepts) actually reach him when it can change how he leads at
// work — one considered idea per day, repeated on purpose over time, and a
// conversation that turns his current struggles into research directions.
//
// Division of labour, per the Method: models INTERPRET (compose the day's
// idea, hold the conversation, run research); code DECIDES and ACTS (what
// enters the context, when a run happens, what reaches the brief and the
// widget, what gets written where). The brief/widget path reads a stored
// receipt — no model sits between him and the morning surface.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE_PATH = () => path.join(dataRoot(), 'leader.json');
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');

// The daily composer reads the vault but must not touch the world; research
// is the ONE lane here allowed to search the web — that is its purpose.
const DAILY_DISALLOWED = [
  'Bash', 'Agent', 'Skill', 'ToolSearch', 'ScheduleWakeup', 'ReportFindings', 'Artifact',
  'WebFetch', 'WebSearch', 'SendMessage', 'CronCreate', 'CronDelete', 'CronList', 'DesignSync',
  'EnterWorktree', 'ExitWorktree', 'NotebookEdit', 'PushNotification', 'RemoteTrigger',
  'TaskCreate', 'TaskGet', 'TaskList', 'TaskOutput', 'TaskStop', 'TaskUpdate', 'Monitor',
  'Edit', 'Write',
].join(',');
const RESEARCH_DISALLOWED = DAILY_DISALLOWED.split(',').filter((t) => t !== 'WebFetch' && t !== 'WebSearch').join(',');

function pad(n) { return String(n).padStart(2, '0'); }
function todayISO(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

/* --------------------------------- state ---------------------------------- */

const EMPTY = () => ({
  // what he is working against / what is working for him — fed by the Leader
  // chat's REFLECT directive and the weekly debrief, always timestamped so
  // stale struggles age visibly instead of steering research forever
  profile: { struggles: [], working: [] },
  // researched insights, accumulated weekly — each carries provenance and a
  // surfacing history so repetition is deliberate, not accidental
  research: [],
  // one receipt per day — THE thing the homepage card, the brief and the
  // widget read. Newest last; capped.
  daily: [],
  // spaced-repetition memory for vault concepts (key -> {count, lastAt})
  spacing: {},
  lastResearchAt: null,
  lastAnswer: null,
});

// THE STORE, READ STRICTLY AND WRITTEN UNDER ONE LOCK. Several writers share
// leader.json (the REFLECT pipe, the daily lane, the research run, the growth
// screen's work and focus writes). Each used to read, change and write on its
// own with one shared tmp name, so two landing together could lose an update
// or leave invalid JSON; the next read then came back EMPTY and the next
// write wiped his profile, research and daily lines. Now:
//   - readers get EMPTY on a file that does not parse (honest absence on a
//     card), and the cause is logged;
//   - every write goes through updateLeaderState, which reads strictly and
//     REFUSES when the file does not parse, so the file is kept as it is for
//     him (or a backup) to mend, never overwritten with nothing;
//   - each write lands through its own tmp file, renamed into place.
const unreadable = (cause) => Object.assign(
  new Error(`leader.json could not be read (${cause}), so nothing was written over it`),
  { status: 503, unreadable: true },
);

function shapeLeaderState(raw) {
  const base = EMPTY();
  return {
    profile: {
      struggles: Array.isArray(raw.profile?.struggles) ? raw.profile.struggles : base.profile.struggles,
      working: Array.isArray(raw.profile?.working) ? raw.profile.working : base.profile.working,
    },
    research: Array.isArray(raw.research) ? raw.research : base.research,
    daily: Array.isArray(raw.daily) ? raw.daily : base.daily,
    spacing: raw.spacing && typeof raw.spacing === 'object' ? raw.spacing : base.spacing,
    lastResearchAt: raw.lastResearchAt || null,
    // the receipt for the last answer recorded, so the same one cannot be
    // recorded twice (see answerSituation)
    lastAnswer: raw.lastAnswer && typeof raw.lastAnswer === 'object' ? raw.lastAnswer : null,
  };
}

// Strict: a missing file is the empty state; one that cannot be read or
// parsed throws `unreadable`.
async function readLeaderFile() {
  if (!existsSync(STATE_PATH())) return EMPTY();
  let raw;
  try {
    raw = JSON.parse(await readFile(STATE_PATH(), 'utf8'));
  } catch (e) {
    throw unreadable(e.message);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw unreadable('it does not hold an object');
  return shapeLeaderState(raw);
}

let lastUnreadable = null;
function logUnreadable(e) {
  if (e.message === lastUnreadable) return;
  lastUnreadable = e.message;
  console.error(`leader: ${e.message}`);
}

export async function readLeaderState() {
  try {
    return await readLeaderFile();
  } catch (e) {
    logUnreadable(e);
    return EMPTY();
  }
}

async function writeLeaderFile(state) {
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

// Read, change, write, under one lock (updateGrowth's twin). `fn` changes the
// state in place and may return a value, which is handed back; a throw from
// `fn` writes nothing. A state `fn` left as it was is not written again.
let leaderLock = Promise.resolve();
export function updateLeaderState(fn) {
  const run = leaderLock.catch(() => {}).then(async () => {
    let state;
    try {
      state = await readLeaderFile();
    } catch (e) {
      if (e.unreadable) logUnreadable(e);
      throw e;
    }
    const before = JSON.stringify(state);
    const out = await fn(state);
    if (JSON.stringify(state) !== before) await writeLeaderFile(state);
    return out;
  });
  leaderLock = run.catch(() => {});
  return run;
}

/* -------------------------------- corpus ---------------------------------- */

// What counts as leadership material in HIS vault. THREE tiers, tuned
// against his real 127-page Concepts shelf, because the two-tier version
// shipped a visible failure: a single word anywhere in a TITLE admitted the
// page, so "Manage" let in "Stress Management & Parasympathetic Switching"
// and "Waist Management & Digestion", and "Frame" let in "The X-Frame &
// High-Value Aesthetic Muscles". Six of seventeen matches were body pages,
// and the daily idea duly welded an RPE statistic to a physiology concept
// and called it leadership. He said it plainly: that is not managing,
// leading, inspiring or directing a team.
//
//   1. BODY_DOMAIN wins outright. A page about muscles, digestion, sleep or
//      recovery is never leadership material, whatever else its title says.
//   2. LEAD_CLEAR words are unambiguously about other people — they admit a
//      page on the title alone.
//   3. LEAD_AMBIGUOUS words ("manage", "frame", "standard", "decision") mean
//      one thing in a boardroom and another in a gym, so they need a PEOPLE
//      signal in the title or the opening lines to corroborate them.
//   4. LEAD_STRONG phrases in the BODY still admit a page whose title gives
//      nothing away ("Quiet Hobby", opening "notes on leading people at
//      work"). This tier is why the filter reads bodies at all; it is safe
//      because tier 1 has already thrown out anything about his body, and
//      because the phrases are whole and unambiguous, never single words.
const BODY_DOMAIN = /muscle|hypertroph|\bwaist\b|digest|parasympath|mitochondri|\bsleep|wearable|protein|calorie|kcal|macro|nutrition|\bdiet|cardio|workout|exercise|lifting|\brpe\b|soreness|tendon|physique|aesthetic|testosterone|hormone|creatine|supplement|fasting|glucose|insulin|circadian|hydration|posture|mobility|physiolog|\bfat loss|\bbody fat/i;
// Deliberately NOT "people" or "others": a physiology page says "people come
// to Galpin's company with this", and that admitted "Energy Management as the
// Top-Performer Differentiator" on the first pass. The signal has to be a
// WORK-RELATIONSHIP word, not merely a human one.
const PEOPLE_SIGNAL = /\b(teams?|employees?|staff|colleagues?|direct reports?|managers?|leaders?|leadership|workplace|meetings?|hiring|subordinates?|stakeholders?)\b/i;
const LEAD_CLEAR = /leader|leadership|delegat|one.on.one|manager|\bteam\b|feedback|conflict|negotiat|mentor|charisma|dominance|prestige|persuas|communicat|accountab|\bculture\b|meeting|performance review|recognition|\brespect/i;
const LEAD_AMBIGUOUS = /manage|management|frame|standard|decision|discipline|confidence|\bcoach|trust|status\b|motivat|ownership|responsib|coura|blame|authorit|influen/i;
// A source: its own title decides first, then the concepts it links.
export function isLeadershipSource(title, concepts = []) {
  if (BODY_DOMAIN.test(title)) return false;
  return isLeadership(title) || concepts.some((c) => isLeadership(c));
}

const LEAD_STRONG = /leadership|\blead(ing|s)? (people|a team|teams)|manager|management|delegat|one.on.one|difficult conversation|team culture|accountab|performance review|direct reports?/i;

export function isLeadership(title, body = '') {
  const head = `${title} ${body}`;
  if (BODY_DOMAIN.test(head)) return false;
  if (LEAD_CLEAR.test(title)) return true;
  if (LEAD_AMBIGUOUS.test(title)) return PEOPLE_SIGNAL.test(head);
  // A whole phrase in the body, never a single broad word: "influence" and
  // "communication" appear on mitochondria pages, "leading a team" does not.
  return LEAD_STRONG.test(body);
}

// Concept pages: filename + first lines are enough to decide relevance and
// give the model a scent — it can Read the full page itself if it wants depth.
async function scanConcepts(vaultPath) {
  const dir = path.join(vaultPath, 'Wiki', 'Concepts');
  let files = [];
  try { files = (await readdir(dir)).filter((f) => f.endsWith('.md')); } catch { return []; }
  const out = [];
  for (const f of files) {
    const title = f.replace(/\.md$/, '');
    let head = '';
    try {
      const text = await readFile(path.join(dir, f), 'utf8');
      // skip frontmatter; take the first two content lines as the gist
      const body = text.replace(/^---[\s\S]*?---\s*/, '');
      head = body.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 2).join(' ');
    } catch { /* a title alone is still useful */ }
    if (isLeadership(title, head)) out.push({ key: `concept:${title}`, title, gist: head.slice(0, 200), path: `Wiki/Concepts/${f}` });
  }
  return out;
}

// Library sources (podcasts, books, articles the Watcher/Librarian wove) —
// filtered the same way over title + linked concepts.
async function scanSources(vaultPath) {
  try {
    const { Vault } = await import('./vault.js');
    const { buildLibrary } = await import('./library.js');
    const items = await buildLibrary(vaultPath, new Vault(vaultPath));
    // Same three-tier judgement as the concepts. A source is admitted by its
    // own title OR by a concept it was woven into — but BODY_DOMAIN still
    // wins outright, because "Feedback Filter" is a perfectly good concept to
    // link from a video about exercise form, and on the first pass it put
    // "We Ranked the BEST Exercises for Every Muscle" on the leadership shelf.
    return items
      .filter((s) => isLeadershipSource(s.title || '', s.concepts || []))
      .map((s) => ({
        key: `source:${s.title}`,
        title: s.title,
        author: s.author || null,
        kind: s.kind || 'source',
        provenance: s.provenance || null,
        concepts: (s.concepts || []).slice(0, 6),
        // the page itself, and the verbatim transcript behind it — without
        // these the shelf was a list of titles it could not open (7 Sep 2026)
        id: s.id,
        raw: s.raw || null,
      }));
  } catch {
    return []; // honest degradation: no shelf, no source lines
  }
}

export async function leaderCorpus(vaultPath) {
  const [concepts, sources] = await Promise.all([scanConcepts(vaultPath), scanSources(vaultPath)]);
  return { concepts, sources };
}

/* ----------------------------- spaced repetition --------------------------- */

// Repetition is the point — he said so — but it must be SPACED, not random:
// each surfacing widens the gap (3d, then 6, 12, 24, capped at 35), and
// never-surfaced material always outranks a revisit. Same shape as the
// library resurfacing that already works.
const BASE_GAP_DAYS = 3;
const MAX_GAP_DAYS = 35;
export const SCHEDULE = doublingSchedule(BASE_GAP_DAYS, MAX_GAP_DAYS); // pinned beside the Library's in twins.test.js

export const pickSpaced = (keys, spacing, nowMs, count = 4) => pickDue(keys, spacing, nowMs, count, SCHEDULE);

/* -------------------------------- context ---------------------------------- */

function ageDays(iso, now) { return Math.round((now - new Date(iso).getTime()) / 86400000); }

export function profileLines(profile, now = Date.now()) {
  const lines = [];
  const open = (profile.struggles || []).filter((s) => !s.resolvedAt);
  if (open.length) lines.push('CURRENT STRUGGLES (his words, newest first):\n' + open.slice(-6).reverse().map((s) => `- "${s.text}" (${ageDays(s.at, now)}d ago)`).join('\n'));
  const working = (profile.working || []).slice(-6).reverse();
  if (working.length) lines.push('WHAT IS WORKING FOR HIM (build on these):\n' + working.map((w) => `- "${w.text}" (${ageDays(w.at, now)}d ago)`).join('\n'));
  return lines;
}

// THE LIVE SITUATION — deterministic, no model.
//
// His report, 15 Sep: the Leader "is drifting from showing me general
// leadership advice and concepts and is now just focused on a past conversation
// problem". The state says exactly why: EIGHT open struggles, none ever
// resolved, six of them one unfolding thread at work — and six consecutive
// daily ideas about that thread. The struggle pile was the loudest thing in the
// daily context, so it ate the subject every morning.
//
// The pile is not the bug; feeding it to the GENERAL idea was. It gets its own
// channel here, and the honest part is `daysSinceUpdate`: Nova knows when he
// last told it anything, and therefore knows that it does NOT know where the
// situation stands now. That is the second half of his report.
export const SITUATION_STALE_DAYS = 3;

export function situationOf(state = {}, now = new Date()) {
  const open = (state.profile?.struggles || []).filter((s) => !s.resolvedAt);
  const working = state.profile?.working || [];
  if (!open.length) return null;
  const nowMs = now.getTime();
  // a Still open from the round-up is word from him too (checkedAt)
  const stamps = [...open, ...working].flatMap((x) => [x.at, x.checkedAt]).filter(Boolean).map((t) => new Date(t).getTime()).filter(Number.isFinite);
  const newest = stamps.length ? Math.max(...stamps) : 0;
  const daysSinceUpdate = newest ? Math.floor((nowMs - newest) / 86_400_000) : null;
  // Newest first BY TIMESTAMP, not by array position. Insertion order has been
  // chronological so far, but "newest first" is a claim the card makes to him
  // and it should be true of the data rather than of a convention.
  const newestFirst = (list, n) => [...list]
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, n)
    .map((x) => ({ text: x.text, days: ageDays(x.at, nowMs) }));
  return {
    open: newestFirst(open, 6),
    working: newestFirst(working, 4),
    openCount: open.length,
    daysSinceUpdate,
    // "I have not heard from you about this in N days" — the trigger for
    // asking rather than assuming.
    stale: daysSinceUpdate == null || daysSinceUpdate >= SITUATION_STALE_DAYS,
  };
}

/* ------------------------------ the daily line ----------------------------- */
//
// THE DAILY LEAD IS THE FOCUS LINE (mockup 124, approved 6 Dec 2026; plan
// decision 3). It used to be a general idea a day plus a read of "the
// situation", and in three months he answered one of 69 daily questions about
// work while the struggle pile ate the mornings. Now it is one sentence he
// could say out loud at work today, for the focus he chose, with a good
// moment for it from his own calendar.
//
// The model interprets (which line, which moment, who to rehearse with);
// code checks every field (normaliseFocusLine) and writes the entry. The
// work he has mentioned is BACKGROUND ONLY: it may pick a moment or a
// rehearsal partner, it may never be the subject.

export const MOMENT_ELSEWHERE = 'the next conversation where it fits';
export const MOMENT_ANY = 'whenever it fits today';
export const LINE_MAX_WORDS = 14;
export const MOMENT_MAX_WORDS = 8;

const eventLabel = (e) => String(e?.label || e?.title || '').replace(/\s+/g, ' ').trim();

export function buildDailyPrompt({ focus, day = null, returnOf = null, calendar = [], recent = [], given = [], practice = [], work = [], fixedLine = null, seedLine = false, now = new Date() } = {}) {
  const dateLong = now.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' });
  const kindWords = { landed: 'landed', half: 'half landed', flat: 'fell flat', reh: 'rehearsed it' };
  const cal = calendar.length
    ? calendar.map((e) => `- ${e.time && !isAllDay(e) ? e.time : 'all day'} ${eventLabel(e)}`).join('\n')
    : '- (nothing on his calendar today)';
  const tries = recent.length
    ? recent.map((t) => `- ${t.date}: ${kindWords[t.kind] || t.kind}${t.line ? `, trying "${t.line}"` : ''}${t.note ? `. He said: "${t.note}"` : ''}`).join('\n')
    : '- (no tries yet)';
  const pages = practice.length
    ? practice.map((p) => `- "${p.title}"${p.moves?.length ? `: moves ${p.moves.join(', ')}` : ''}${p.scenes?.length ? `; scenes ${p.scenes.join(', ')}` : ''}`).join('\n')
    : '- (none)';
  const news = work.length ? work.map((w) => `- [${w.id}] ${w.text}`).join('\n') : '- (nothing)';
  return `${NOVA_LENS}

You are the LEADER inside Nova. Hayden works on one leadership focus at a time, fourteen days each. Your one job this morning, ${dateLong}, is to give him ONE line to say at work today for this focus, and to name a good moment for it.

THE FOCUS${returnOf ? ', AN OLD ONE BACK FOR ONE TRY TODAY' : ''}: "${focus.title}" ${focus.about}
Its moves: ${focus.moves.join('; ')}.
${returnOf ? `He worked on this in ${returnOf.month}. It comes back today for one try, so it stays with him.` : `Today is day ${day} of 14.`}

TODAY'S CALENDAR:
${cal}

HIS LAST 14 DAYS ON THIS FOCUS (newest first, with what he said):
${tries}
${given.length ? `\nLINES ALREADY GIVEN FOR THIS FOCUS (vary from these):\n${given.map((l) => `- "${l}"`).join('\n')}\n` : ''}
HIS PRACTICE PAGES (rehearsal material, context only):
${pages}

BACKGROUND ONLY, what he has mentioned about work lately. Use it ONLY to choose a good moment and a rehearsal partner. Never make the line about one of these, never advise on them, never ask about them.
${news}

RULES:
- "line" is ONE sentence he could say out loud at work today, in his own voice, at most ${LINE_MAX_WORDS} words. It serves the focus and its moves. It is the words themselves, not advice about them.
- "moment" is at most ${MOMENT_MAX_WORDS} words and names a real event from TODAY'S CALENDAR, the way he would say it ("your 2pm one-to-one"). If nothing on the calendar fits, it is exactly "${MOMENT_ELSEWHERE}".
- "why" is one sentence: why this line, for this focus, today.
- "rehearse" is who he could rehearse it with first and what he wants from that conversation: {"who": a role such as "your manager" or "a new starter", never a full name, and a first name only when it appears above; "want": one sentence}. Or null.
- "refs" lists the [ids] of the background items you used for the moment or the partner, else [].
- "replies" is what the Leader says back after he taps how it went, one line each, at most ${LINE_MAX_WORDS} words, warm and specific to this line: "landed" (e.g. "Good. Next time, try it with someone senior to you."), "half", "flat".
- Plain words, sentence case, no dashes, no markdown.
${fixedLine ? (seedLine
    ? `\nTODAY'S LINE IS FIXED. He has just started this focus, and its first line is "${fixedLine}", word for word. Choose only the moment, the rehearsal and the replies for it.\n`
    : `\nTODAY'S LINE IS FIXED. He did not get the chance yesterday, so it is "${fixedLine}" again, word for word. Choose only the moment, the why and the rehearsal for it.\n`) : ''}
Output ONLY a JSON object, no code fences, no commentary:
{"line":"...","moment":"...","why":"...","rehearse":{"who":"...","want":"..."},"refs":[],"replies":{"landed":"...","half":"...","flat":"..."}}`;
}

const tidy = (v, n) => String(v ?? '').replace(/\s*[\u2013\u2014]\s*/g, ', ').replace(/\s+/g, ' ').trim().slice(0, n);
const unquote = (s) => String(s).replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').trim();
const countWords = (s) => (String(s).match(/\S+/g) || []).length;

// Does the moment name a real event on today's calendar? A shared word from
// the event's label, or its start time said the way he says it ("2pm").
const MOMENT_STOP = new Set(['the', 'your', 'with', 'and', 'for', 'this', 'that', 'today', 'meeting', 'call', 'before', 'after', 'during', 'next', 'where', 'fits', 'conversation', 'from', 'into', 'one']);
const momentTokens = (s) => String(s).toLowerCase().replace(/(\d)\s+(am|pm)\b/g, '$1$2').replace(/[^a-z0-9:]+/g, ' ').split(' ').filter((t) => t.length >= 3 && !MOMENT_STOP.has(t));
function timeForms(time) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
  if (!m) return [];
  const h = Number(m[1]);
  const h12 = h % 12 || 12;
  const ap = h < 12 ? 'am' : 'pm';
  const forms = [`${h12}:${m[2]}${ap}`, `${h}:${m[2]}`, `${String(h).padStart(2, '0')}:${m[2]}`];
  if (m[2] === '00') forms.push(`${h12}${ap}`);
  return forms;
}
export function momentFits(moment, calendar = []) {
  const said = new Set(momentTokens(moment));
  return calendar.some((e) => momentTokens(eventLabel(e)).some((t) => said.has(t)) || timeForms(e.time).some((f) => said.has(f)));
}

// The rehearsal partner: a role, or a name that is really in what he gave us.
// "Dana, your manager" keeps "your manager" when Dana is nowhere in his data.
const ROLE_WORDS = new Set(['your', 'the', 'a', 'an', 'my', 'his', 'her', 'their', 'our', 'team', 'manager', 'boss', 'lead', 'leader', 'senior', 'junior', 'new', 'starter', 'someone', 'colleague', 'peer', 'director', 'supervisor', 'head', 'member', 'staff', 'owner', 'client', 'customer', 'area', 'store', 'shift', 'duty', 'assistant', 'deputy', 'general', 'operations', 'one', 'of', 'direct', 'report']);
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function cleanRehearse(raw, context = '') {
  if (!raw || typeof raw !== 'object') return null;
  let who = unquote(tidy(raw.who, 60)).replace(/\.$/, '');
  const want = unquote(tidy(raw.want, 220));
  if (!who || !want || countWords(want) > 25) return null;
  const unknown = (s) => (s.match(/\b[A-Z][A-Za-z'’-]+\b/g) || [])
    .filter((w) => !ROLE_WORDS.has(w.toLowerCase()) && !new RegExp(`(^|[^A-Za-z])${escapeRe(w)}([^A-Za-z]|$)`).test(context));
  if (unknown(who).length) {
    const role = who.split(',').slice(1).join(',').trim();
    if (!role || unknown(role).length) return null;
    who = role;
  }
  if (countWords(who) > 6) return null;
  return { who, want };
}

// The three replies after a tap: each a short line, else the fixed one.
export function cleanReplies(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const k of ['landed', 'half', 'flat']) {
    const t = unquote(tidy(r[k], 160));
    const n = countWords(t);
    out[k] = n >= 2 && n <= LINE_MAX_WORDS ? t : TRY_REPLIES[k];
  }
  return out;
}

// Code checks the model's line. Null when the line itself is unusable (the
// caller then falls back to the catalogue's seed line); every other field is
// mended or dropped on its own.
export function normaliseFocusLine(raw, { calendar = [], work = [], context = '', fixedLine = null, about = '' } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const line = fixedLine || unquote(tidy(raw.line, 200));
  const n = countWords(line);
  if (!fixedLine && (n < 2 || n > LINE_MAX_WORDS || /\n/.test(String(raw.line)))) return null;
  let moment = unquote(tidy(raw.moment, 80)).replace(/\.$/, '');
  if (!calendar.length || !moment || countWords(moment) > MOMENT_MAX_WORDS || !momentFits(moment, calendar)) moment = MOMENT_ELSEWHERE;
  const ids = new Set(work.map((w) => w.id));
  const refs = (Array.isArray(raw.refs) ? raw.refs : []).map((r) => String(r).replace(/^\[|\]$/g, '').trim()).filter((r) => ids.has(r)).slice(0, 4);
  return { line, moment, why: tidy(raw.why, 240) || about, rehearse: cleanRehearse(raw.rehearse, context), refs, replies: cleanReplies(raw.replies) };
}

/* -------------------------------- research ------------------------------- */

export function buildResearchPrompt(state) {
  const open = (state.profile.struggles || []).filter((s) => !s.resolvedAt).slice(-5).map((s) => s.text);
  const working = (state.profile.working || []).slice(-4).map((w) => w.text);
  const known = state.research.slice(-30).map((r) => r.insight.slice(0, 90));
  return `${NOVA_LENS}

You are the LEADER's weekly RESEARCH run — leadership development for Hayden, who leads people at work. Search the web for genuinely strong, evidence-aware material (organisational psychology, respected practitioners, primary writing — not listicles) and bring back insights that will feed his daily leadership ideas.

Steer by his reality:
${open.length ? `HIS CURRENT STRUGGLES (research toward these first):\n${open.map((s) => `- ${s}`).join('\n')}` : '- No stated struggles right now — research fundamentals of leading small teams well: feedback, delegation, decision-making, difficult conversations.'}
${working.length ? `WHAT IS WORKING (find material that builds on these strengths):\n${working.map((w) => `- ${w}`).join('\n')}` : ''}

ALREADY IN THE LIBRARY (do not duplicate these):
${known.length ? known.map((k) => `- ${k}`).join('\n') : '- (empty)'}

Rules: every insight must carry its real source (author/outlet + URL you actually opened). 3 to 6 insights, each one usable — a practice, a framing, a finding — not a book summary. Honest provenance; no invented citations.

Output ONLY a JSON object: {"insights":[{"insight":"the usable idea in 1-2 sentences","topic":"2-4 word tag","source":"author/outlet","url":"https://…"}]}. No code fences, no commentary.`;
}

/* ------------------------------ daily generation --------------------------- */

function runClaude(args, cwd, lane) {
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      try {
        const outer = parseEnvelope(stdout, { lane, code, stderr });
        if (code !== 0) return reject(new Error(outer.result || stderr.trim() || `claude exited ${code}`));
        const m = firstBalancedObjectMatch((outer.result || ''));
        if (!m) return reject(new Error((outer.result || '').slice(0, 200) || 'no JSON in response'));
        resolve(parseModelJson(m[0]));
      } catch (e) {
        if (e.limited) return reject(e);
        reject(new Error(`${e.message}${stderr ? ` — ${stderr.slice(0, 200)}` : ''}`));
      }
    });
  });
}

// What the model reads to write a line: today's calendar, his practice
// pages, his last 14 days on the focus, the lines already given, and the
// work he has mentioned (background only). `context` is every word a name may
// come from (cleanRehearse keeps a name only when it is really in here).
async function lineContext(vaultPath, { G, growth, state, lineFocusId, today, now, calendarImpl = null }) {
  let calendar = [];
  try {
    const load = calendarImpl || (async (d) => (await import('./calendar.js')).fetchEventsForDay(d));
    calendar = (await load(now)).filter((e) => e && eventLabel(e)).slice(0, 12);
  } catch { /* no calendar: the moment says so */ }
  let practice = [];
  try {
    const { listSkills } = await import('./practice.js');
    practice = (await listSkills(vaultPath)).slice(0, 8).map((p) => ({
      title: p.title, moves: (p.moves || []).map((m) => m.name).slice(0, 6), scenes: (p.scenarios || []).map((s) => s.name).slice(0, 4), others: (p.scenarios || []).map((s) => s.other || '').join(' '),
    }));
  } catch { /* no pages yet */ }
  const recent = growth.tries
    .filter((t) => t.focusId === lineFocusId && t.date <= today && G.daysBetween(t.date, today) < 14)
    .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 20);
  const given = state.daily
    .filter((d) => d.kind === 'try' && d.date < today && G.daysBetween(d.date, today) < 14 && (d.returnOf?.focusId || d.focusId) === lineFocusId && d.line)
    .map((d) => d.line).slice(-14);
  const work = G.workList(state, { today }).work.slice(0, 8);
  const context = [
    ...calendar.map(eventLabel), ...work.map((w) => w.text), ...recent.map((t) => t.note || ''),
    ...practice.flatMap((p) => [p.title, ...p.moves, ...p.scenes, p.others]),
  ].join('\n');
  return { calendar, practice, recent, given, work, context };
}

const runArgs = (prompt, lane = 'leader-daily') => [
  '-p', prompt,
  '--permission-mode', 'bypassPermissions',
  '--allowedTools', 'Read Grep Glob',
  '--disallowedTools', DAILY_DISALLOWED,
  '--strict-mcp-config',
  '--output-format', 'json',
  '--model', modelFor(lane),
  ...effortArgs(lane),
  '--session-id', randomUUID(),
];

export function todayLead(state, now = new Date()) {
  const t = todayISO(now);
  return state.daily.find((d) => d.date === t) || null;
}

// THE FOCUS LINE, generated. No focus running: no line, no entry, nothing
// sent. A skipped yesterday: the same line again, word for word. A return
// day: the line is for the old focus, and the entry says which. The model
// failing: the catalogue's seed line, "whenever it fits today", no rehearsal.
// The entry keeps the old contract (title, line, why) so the brief, the
// widget and the reminder keep reading one shape; `situation` is always null.
//
// THE LANE SWITCHED OFF stops the model, never the loop: with a focus running,
// code writes the line itself (the catalogue's seed line, or a skipped
// yesterday's line again, "whenever it fits today", the fixed replies), so
// his line and its "I tried it" tap are there every day. No calendar read, no
// model, no Telegram: the lane he switched off was the composer and its push.
export async function generateDailyLead(vaultPath, { force = false, now = new Date(), runImpl = null, calendarImpl = null, notify = null } = {}) {
  const laneOff = laneSkipped('leader-daily', 'the daily leadership line; the line is written by code');
  const G = await import('./leaderGrowth.js');
  // the next focus he chose from the look back starts today when it is due
  // (this run writes its line, so no seed)
  try { await G.promoteNext(vaultPath, { now, seed: false }); } catch (e) { console.error(`leader: the next focus could not start: ${e.message}`); }
  const state = await readLeaderState();
  const existing = todayLead(state, now);
  if (existing && !force) return { skipped: true, lead: existing };

  const { focusById, STRAND_NAMES } = await import('./leaderFocus.js');
  const growth = await G.readGrowth();
  const today = todayISO(now);
  const plan = G.planDailyLine(growth, state, today);
  if (!plan) return { skipped: true, reason: laneOff ? 'lane switched off in Settings, and no focus is running' : 'no focus is running, so there is no line to give' };
  const focus = focusById(plan.catalogueId);

  const { calendar, practice, recent, given, work, context } = laneOff
    ? { calendar: [], practice: [], recent: [], given: [], work: [], context: '' }
    : await lineContext(vaultPath, { G, growth, state, lineFocusId: plan.lineFocusId, today, now, calendarImpl });
  const fixedLine = plan.repeat?.line || null;

  let norm = null;
  let failed = laneOff ? 'the daily line lane is switched off in Settings, so code wrote the line' : null;
  if (!laneOff) try {
    const run = runImpl || runClaude;
    const parsed = await run(runArgs(buildDailyPrompt({ focus, day: G.focusDay(plan.active, today), returnOf: plan.returnOf, calendar, recent, given, practice, work, fixedLine, now })), vaultPath, 'leader-daily');
    norm = normaliseFocusLine(parsed, { calendar, work, context, fixedLine, about: focus.about });
    if (!norm) failed = 'the line came back unusable';
  } catch (e) {
    // any failure, a usage limit included, still leaves him a line today
    failed = e?.message || 'the model failed';
  }
  if (!norm) norm = { line: fixedLine || focus.seed, moment: MOMENT_ANY, why: focus.about, rehearse: null, refs: [], replies: { ...TRY_REPLIES } };

  const lead = {
    date: today,
    kind: 'try',
    focusId: plan.active.id,
    catalogueId: focus.id,
    strand: focus.strand,
    title: focus.title,
    line: norm.line,
    moment: norm.moment,
    why: norm.why,
    rehearse: norm.rehearse,
    returnOf: plan.returnOf,
    refs: norm.refs,
    replies: norm.replies,
    situation: null,
    ...(plan.repeat ? { repeatOf: plan.repeat.date } : {}),
    ...(failed ? { fallback: true, fallbackWhy: String(failed).slice(0, 200) } : {}),
    createdAt: now.toISOString(),
  };

  // re-read before writing, under the lock: the generation ran for a while
  // and another writer may have landed today's line first; last write must
  // not clobber an existing day unless this IS a forced re-run
  const already = await updateLeaderState((fresh) => {
    const had = todayLead(fresh, now);
    if (had && !force) return had;
    fresh.daily = [...fresh.daily.filter((d) => d.date !== lead.date), lead].slice(-90);
    return null;
  });
  if (already) return { skipped: true, lead: already };
  // a return day, kept so the next one is spaced from it
  if (plan.newReturn) {
    await G.updateGrowth((s) => { if (!s.returns.some((r) => r.date === today)) s.returns.push({ date: today, focusId: plan.lineFocusId }); });
  }

  // he chose Telegram as a surface; the day's line reaches his pocket (not
  // while the lane is switched off: that push was the lane's)
  if (laneOff) return { lead };
  // EASED DAYS (lib/dayStance.js): the line is still written and shown on Home,
  // but the Telegram "try today" is an order, so an eased day holds it.
  const held = await (async () => {
    try {
      const { easedNow, noteHeld } = await import('./dayStance.js');
      if (!(await easedNow(now))) return false;
      noteHeld('leader-daily', now).catch(() => {});
      return true;
    } catch { return false; }
  })();
  if (held) return { lead };
  const send = notify || (async (text) => (await import('./telegram.js')).sendTelegramText(text));
  Promise.resolve().then(() => send(`Try today, ${STRAND_NAMES[focus.strand]}\n\n"${lead.line}"\n${lead.title}${lead.returnOf ? ` (back from ${lead.returnOf.month})` : ''}\nGood moment: ${lead.moment}`)).catch(() => {});

  return { lead };
}

// THE FIRST DAY'S LINE, FILLED IN (mockup 124: Day 1 right after Start has
// "Rehearse it first"). Starting a focus seeds today's line from the
// catalogue at once (leaderGrowth.startFocus: the seed line, "whenever it fits
// today", no partner, code's replies), so Home has a line the moment he taps.
// Then ONE model call, in the background, fills only the moment, the
// rehearsal partner and the three replies for that same line; its words never
// change. Every field is checked the way the daily line's are, and the moment
// is kept only when it names a real event on today's calendar. A failed or
// unusable answer leaves the seed and code's replies as they were. It writes
// only while today's entry is still that seeded line (a switch, an undo or
// the daily lane since then wins), and the replies only while he has not
// tapped the line yet (the reply he already read must not change under him).
export async function fillSeedLine(vaultPath, { focusId, now = new Date(), runImpl = null, calendarImpl = null } = {}) {
  if (laneSkipped('leader-daily', 'filling in the first day\'s line; the seed line stands')) return { skipped: true, reason: 'lane switched off in Settings' };
  const same = (e) => e && e.kind === 'try' && e.focusId === focusId && e.seeded && !e.filledAt;
  const state = await readLeaderState();
  const entry = todayLead(state, now);
  if (!same(entry)) return { skipped: true, reason: 'today\'s line is not that focus\'s seed line' };
  const G = await import('./leaderGrowth.js');
  const { focusById } = await import('./leaderFocus.js');
  const growth = await G.readGrowth();
  const today = todayISO(now);
  const f = growth.focuses.find((x) => x.id === focusId);
  const focus = f ? focusById(f.catalogueId) : null;
  if (!focus) return { skipped: true, reason: 'that focus is gone' };
  const { calendar, practice, work, context } = await lineContext(vaultPath, { G, growth, state, lineFocusId: focusId, today, now, calendarImpl });
  let norm = null;
  try {
    const run = runImpl || runClaude;
    const parsed = await run(runArgs(buildDailyPrompt({ focus, day: G.focusDay(f, today), calendar, practice, work, fixedLine: entry.line, seedLine: true, now })), vaultPath, 'leader-daily');
    norm = normaliseFocusLine(parsed, { calendar, work, context, fixedLine: entry.line, about: focus.about });
  } catch (e) {
    return { skipped: true, reason: `the model failed: ${e?.message || e}` };
  }
  if (!norm) return { skipped: true, reason: 'the answer came back unusable' };
  const tapped = (await G.readGrowth()).tries.some((t) => t.date === today && t.kind !== 'reh' && t.focusId === focusId);
  const filled = await updateLeaderState((fresh) => {
    const e = todayLead(fresh, now);
    if (!same(e) || e.line !== entry.line) return null;
    if (norm.moment !== MOMENT_ELSEWHERE) e.moment = norm.moment;
    e.rehearse = norm.rehearse;
    if (!tapped) e.replies = norm.replies;
    e.filledAt = now.toISOString();
    return { moment: e.moment, rehearse: e.rehearse, replies: e.replies };
  });
  return filled ? { filled } : { skipped: true, reason: 'today\'s line changed while the model was writing' };
}

/* -------------------------------- look back -------------------------------- */
//
// FOUR WEEKS OF YOU (mockup 124, plan decision 9). When the look back is due
// (28 days after the first focus started, then every 28, pushed while there
// are under 4 tries), ONE model call reads the window's tries, notes,
// rehearsal turns and ask answers. The model only interprets: a strength, a
// blind spot, a style per try, which two of his own lines show a change, and
// a next focus. Code checks all of it (normaliseLookBack), counts every basis
// itself, and writes the entry. Same lane, model and effort as the daily line.
// A failed or empty answer writes nothing; it is tried again the next day.
export async function runLookBack(vaultPath, { now = new Date(), runImpl = null, force = false } = {}) {
  if (laneSkipped('leader-daily', 'the Leader look back')) return { skipped: true, reason: 'lane switched off in Settings' };
  const G = await import('./leaderGrowth.js');
  const today = todayISO(now);
  const growth = await G.readGrowth();
  const due = G.lookBackDue(growth, today);
  if (!due.due && !force) return { skipped: true, reason: 'not due', nextOn: due.nextOn };
  if (growth.lookBackAttempt === today && !force) return { skipped: true, reason: 'already tried today' };
  await G.updateGrowth((s) => { s.lookBackAttempt = today; });

  let practiceState = { scenes: {} };
  try { practiceState = await (await import('./practice.js')).readPracticeState(); } catch { /* no rehearsals to read */ }
  const inputs = G.lookBackInputs(growth, practiceState, today);
  if (!inputs) return { skipped: true, reason: 'no focus yet' };
  const { focusById } = await import('./leaderFocus.js');
  const titleOf = (fid) => focusById(growth.focuses.find((f) => f.id === fid)?.catalogueId)?.title || 'a focus';

  let parsed = null;
  try {
    const run = runImpl || runClaude;
    parsed = await run(runArgs(G.buildLookBackPrompt(inputs, { lens: NOVA_LENS, knownFor: growth.knownFor?.text || null, today, focusTitle: titleOf })), vaultPath, 'leader-daily');
  } catch (e) {
    return { skipped: true, reason: `the look back could not be read: ${e.message}` };
  }
  const entry = G.normaliseLookBack(parsed, inputs, growth, { today, now, id: randomUUID().slice(0, 8) });
  if (!entry) return { skipped: true, reason: 'the look back came back with nothing code could keep' };
  const strength = entry.sees.find((x) => x.key === 'strength')?.text || null;
  const blind = entry.sees.find((x) => x.key === 'blind')?.text || null;
  entry.logLine = G.logLines.lookBack(today, strength, blind);
  await G.updateGrowth((s) => {
    s.lookBacks = [...s.lookBacks.filter((l) => l.date !== today), entry].slice(-24);
  });
  try { await G.writeLogLine(vaultPath, entry.logLine); } catch { /* the state is the record */ }
  return { lookBack: entry };
}

/* ------------------------------ weekly research ---------------------------- */

const RESEARCH_GAP_DAYS = 6;

export async function runLeaderResearch(vaultPath, { force = false, fetchImpl } = {}) {
  if (laneSkipped('leader-research', 'the weekly leadership research')) return { skipped: true, reason: 'lane switched off in Settings' };
  const state = await readLeaderState();
  const now = new Date();
  if (!force && state.lastResearchAt && (now - new Date(state.lastResearchAt)) < RESEARCH_GAP_DAYS * 86400000) {
    return { skipped: true, reason: 'ran this week' };
  }

  const parsed = await runClaude([
    '-p', buildResearchPrompt(state),
    '--permission-mode', 'bypassPermissions',
    '--allowedTools', 'Read Grep Glob WebSearch WebFetch',
    '--disallowedTools', RESEARCH_DISALLOWED,
    '--strict-mcp-config',
    '--output-format', 'json',
    '--model', modelFor('leader-research'),
    ...effortArgs('leader-research'),
    '--session-id', randomUUID(),
  ], vaultPath, 'leader-research');

  const insights = (Array.isArray(parsed.insights) ? parsed.insights : [])
    .map((i) => ({
      id: randomUUID().slice(0, 8),
      insight: String(i.insight || '').trim(),
      topic: String(i.topic || '').trim(),
      source: String(i.source || '').trim(),
      url: typeof i.url === 'string' && /^https?:\/\//.test(i.url) ? i.url : null,
      addedAt: now.toISOString(),
    }))
    .filter((i) => i.insight && i.source)
    .slice(0, 6);
  await verifyInsightUrls(insights, fetchImpl ? { fetchImpl } : {});

  await updateLeaderState((fresh) => {
    fresh.research = [...fresh.research, ...insights].slice(-200);
    fresh.lastResearchAt = now.toISOString();
  });

  // RESEARCH HE PAID FOR SHOULD BE FINDABLE. Until now these insights lived
  // only in leader.json, so the Library, the Galaxy, vault search and every
  // agent that reads pages were blind to them — he was paying for knowledge
  // that could never be searched, linked or resurfaced like every other
  // source he owns. They now ride the ingest rail into real vault pages:
  // staged, diffed, and waiting for his yes, exactly like a book or a
  // person. Cheap and honest — the text is already written, so this is a
  // weave, not a second research run.
  if (insights.length) {
    try {
      const { startIngest } = await import('./ingest.js');
      startIngest(vaultPath)(researchBody(insights, now), undefined, null, null);
    } catch (e) {
      console.error('leader research weave failed (the insights are still saved):', e.message);
    }
  }
  return { added: insights.length, insights, unverified: insights.filter((i) => i.linkOk === false).length };
}

// The woven page's body — pure, so the "(link unverified)" marker is tested
// rather than trusted.
export function researchBody(insights, now = new Date()) {
  return [
    `Leadership research — week of ${now.toISOString().slice(0, 10)}`,
    '',
    "Gathered by Nova's Leader agent from public sources, steered by what Hayden said he is working against. Each insight carries its own source; nothing here is his own writing.",
    '',
    ...insights.map((i) => `## ${i.topic || 'Insight'}\n\n${i.insight}\n\nSource: ${i.source}${i.url ? ` — ${i.url}${i.linkOk === false ? ' (link unverified)' : ''}` : ''}`),
  ].join('\n');
}

/* ------------------------------ link checking ------------------------------ */

// A researched insight is only as good as the source he can open. The model
// is told to cite URLs it actually opened; this is the cheap, deterministic
// check that it did — one HEAD per link (a GET when the host refuses HEAD),
// five seconds each. A link that fails is KEPT and marked "(link
// unverified)", never dropped: the insight may still be right, and an
// honest label beats a silent hole (audit [37] item 4).
export const LINK_TIMEOUT_MS = 5000;
const HEAD_REFUSED = new Set([403, 405, 501]);

export async function verifyInsightUrls(insights, { fetchImpl = globalThis.fetch, timeoutMs = LINK_TIMEOUT_MS } = {}) {
  const probe = async (url, method) => {
    const res = await fetchImpl(url, { method, redirect: 'follow', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'NovaOS link check' } });
    return Number(res?.status) || 0;
  };
  await Promise.all(insights.map(async (i) => {
    if (!i.url) { i.linkOk = null; return; }
    try {
      let status = await probe(i.url, 'HEAD');
      if (HEAD_REFUSED.has(status)) status = await probe(i.url, 'GET');
      i.linkOk = status >= 200 && status < 400;
    } catch {
      i.linkOk = false;
    }
  }));
  return insights;
}

/* ------------------------------- reflection -------------------------------- */

// The chat (and the weekly debrief) hand back what he said about his own
// leading — struggles and wins, HIS words. Code merges; nothing is inferred
// here. A struggle he later reports as handled is resolved, not deleted —
// the history is how progress stays visible.
export async function applyLeaderReflection({ struggles = [], working = [], resolved = [], checked = [] }) {
  const now = new Date().toISOString();
  const norm = (t) => String(t || '').trim();
  const has = (list, text) => list.some((x) => x.text.toLowerCase() === text.toLowerCase());

  // Track exactly what THIS call added, so it can be taken back precisely —
  // an undo that removed every matching line would also delete something he
  // said last week.
  const added = { struggles: [], working: [], resolved: [] };

  const profile = await updateLeaderState((state) => {
    for (const s of struggles.map(norm).filter(Boolean)) {
      if (!has(state.profile.struggles, s)) { state.profile.struggles.push({ text: s, at: now }); added.struggles.push(s); }
    }
    for (const w of working.map(norm).filter(Boolean)) {
      if (!has(state.profile.working, w)) { state.profile.working.push({ text: w, at: now }); added.working.push(w); }
    }
    for (const r of resolved.map(norm).filter(Boolean)) {
      const hit = state.profile.struggles.find((x) => !x.resolvedAt && x.text.toLowerCase().includes(r.toLowerCase()));
      if (hit) { hit.resolvedAt = now; added.resolved.push(hit.text); }
    }
    // STILL OPEN (the round-up's cross, Blend 1, 9 Oct 2026): he looked at it
    // and it is not done. That is him telling the Leader something, so it
    // stamps `checkedAt` (which counts as word from him, see situationOf) and
    // keeps the stamp it replaced, so the undo puts back exactly what was there.
    for (const c of checked.map(norm).filter(Boolean)) {
      const hit = state.profile.struggles.find((x) => !x.resolvedAt && x.text.toLowerCase() === c.toLowerCase());
      if (hit) {
        (added.checked ||= []).push({ text: hit.text, prev: hit.checkedAt || null });
        hit.checkedAt = now;
      }
    }
    state.profile.struggles = state.profile.struggles.slice(-40);
    state.profile.working = state.profile.working.slice(-40);
    return state.profile;
  });

  // ON THE RAILS, LIKE EVERYTHING ELSE THAT WRITES.
  //
  // This was the platform's only write that rode nothing: a misheard
  // sentence became a standing fact about him, steering the daily idea and
  // Saturday's research, with no way to see or undo it. Nova's founding rule
  // is that everything writeable is undoable.
  //
  // FILED, not pending, deliberately: he says these things in the middle of
  // a conversation and being asked to approve each one would make the Leader
  // tiresome to talk to — and an approval he reflexively taps is not
  // consent, it is friction pretending to be a gate. Auto-file with a real
  // undo is the honest middle, and it is exactly what the trust ladder
  // grants elsewhere for low-stakes writes.
  const nChecked = added.checked?.length || 0;
  const total = added.struggles.length + added.working.length + added.resolved.length + nChecked;
  let receiptId = null;
  if (total) {
    try {
      const { createRecord } = await import('./inboxStore.js');
      const bits = [
        added.struggles.length ? `${added.struggles.length} struggle${added.struggles.length === 1 ? '' : 's'}` : null,
        added.working.length ? `${added.working.length} thing${added.working.length === 1 ? '' : 's'} working` : null,
        added.resolved.length ? `${added.resolved.length} resolved` : null,
        nChecked ? `${nChecked} still open` : null,
      ].filter(Boolean).join(', ');
      receiptId = randomUUID().slice(0, 8);
      await createRecord({
        id: receiptId,
        kind: 'leader-reflect',
        text: `The Leader noted ${bits}: ${[...added.struggles, ...added.working].map((t) => `"${t}"`).join('; ') || added.resolved.map((t) => `"${t}" resolved`).join('; ') || (added.checked || []).map((c) => `"${c.text}" still open`).join('; ')}`,
        source: 'leader',
        mode: 'auto',
        status: 'filed',
        createdAt: now,
        filedAt: now,
        auto: true,
        destination: 'your leadership profile',
        undoData: { route: 'leader-reflect', added },
      });
    } catch { receiptId = null; /* the profile write already succeeded; a missing receipt must not undo it */ }
  }
  // The profile as before, plus what this call did and the receipt that can
  // take it back (the Leader page puts Undo where it happened, Blend 1).
  return { ...profile, added, receiptId };
}

// The precise reversal: remove only what that reflection added, and un-resolve
// only what it resolved.
export async function undoLeaderReflection(added = {}) {
  const lower = (a) => (a || []).map((t) => String(t).toLowerCase());
  const dropS = lower(added.struggles);
  const dropW = lower(added.working);
  const unres = lower(added.resolved);
  const checks = Array.isArray(added.checked) ? added.checked : [];
  const removed = await updateLeaderState((state) => {
    const before = state.profile.struggles.length + state.profile.working.length;
    state.profile.struggles = state.profile.struggles.filter((x) => !dropS.includes(x.text.toLowerCase()));
    state.profile.working = state.profile.working.filter((x) => !dropW.includes(x.text.toLowerCase()));
    for (const x of state.profile.struggles) {
      if (x.resolvedAt && unres.includes(x.text.toLowerCase())) delete x.resolvedAt;
    }
    // a Still open goes back to the stamp it replaced
    for (const c of checks) {
      const hit = state.profile.struggles.find((x) => x.text.toLowerCase() === String(c?.text || '').toLowerCase());
      if (!hit) continue;
      if (c.prev) hit.checkedAt = c.prev; else delete hit.checkedAt;
    }
    return before - (state.profile.struggles.length + state.profile.working.length);
  });
  return removed || unres.length || checks.length
    ? `took that back out of your leadership profile${unres.length ? ` and reopened ${unres.length} struggle${unres.length === 1 ? '' : 's'}` : ''}`
    : 'that was already gone from your leadership profile';
}

// REFLECT directive — same contract shape as Coach's PROPOSE, same loud
// failure on prose: a typed line the model appends when he shares something
// about his leading; parsed off the reply, never shown raw.
export function parseLeaderReflect(text) {
  const m = (text || '').match(/^\s*REFLECT\s+(\{.*\})\s*$/m);
  if (!m) {
    const prose = (text || '').match(/^\s*REFLECT\b.*$/m);
    if (prose) {
      const cleanText = text.replace(prose[0], '').replace(/\n{3,}/g, '\n\n').trim();
      return { cleanText, reflect: null, parseError: 'the REFLECT line was prose, not the typed JSON form' };
    }
    return { cleanText: text, reflect: null };
  }
  const cleanText = text.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
  try {
    const parsed = JSON.parse(m[1]);
    return {
      cleanText,
      reflect: {
        struggles: Array.isArray(parsed.struggles) ? parsed.struggles.map(String) : [],
        working: Array.isArray(parsed.working) ? parsed.working.map(String) : [],
        resolved: Array.isArray(parsed.resolved) ? parsed.resolved.map(String) : [],
      },
    };
  } catch {
    return { cleanText, reflect: null, parseError: 'the REFLECT block was not valid JSON' };
  }
}

/* ------------------------------- chat context ------------------------------ */

// The resumed turn's volatile line — twin of the Coach's fix. A Leader chat
// resumed days later carried its FIRST turn's picture: that day's idea, that
// day's struggles, under a prompt that says to trust them. Recomputed from
// local state every turn; the route prepends it (audit [37] item 1).
export async function leaderLiveLine(now = new Date()) {
  const state = await readLeaderState();
  const bits = [];
  const today = todayLead(state, now);
  // a focus line (mockup 124) names the line and its focus; an older
  // general idea keeps its old words
  if (today?.kind === 'try') bits.push(`today's line to try is "${today.line}", for his focus "${today.title}"${today.returnOf ? ` (back from ${today.returnOf.month})` : ''}`);
  else bits.push(today ? `today's idea is "${today.title}"${today.why ? ` — ${today.why}` : ''}` : 'no idea has landed yet today');
  const struggles = state.profile.struggles || [];
  const open = struggles.filter((s) => !s.resolvedAt);
  bits.push(open.length ? `${open.length} open struggle${open.length === 1 ? '' : 's'}, newest "${open[open.length - 1].text}"` : 'no open struggles on file');
  const resolved = struggles.filter((s) => s.resolvedAt).sort((a, b) => (a.resolvedAt < b.resolvedAt ? 1 : -1));
  if (resolved.length) bits.push(`latest resolved "${resolved[0].text}" (${ageDays(resolved[0].resolvedAt, now.getTime())}d ago)`);
  return `${now.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short' })}: ${bits.join('; ')}.`;
}

export async function buildLeaderChatContext(vaultPath, now = new Date()) {
  const state = await readLeaderState();
  const parts = [];
  // How he is actually living this week — leadership advice given without
  // knowing he has missed three sessions and slept badly is advice given
  // blind. Inherited from the org block, not hand-wired here.
  try {
    const { orgContext } = await import('./orgContext.js');
    const org = await orgContext(vaultPath, 'leader');
    if (org) parts.push(org);
  } catch { /* honest absence */ }
  // who he is, from his profile page (27 Oct 2026): every section
  try {
    const { profileContext } = await import('./profile.js');
    parts.push(await profileContext(vaultPath));
  } catch (e) { parts.push(`ABOUT HAYDEN: (his profile page could not be read: ${e.message})`); }
  parts.push(...profileLines(state.profile, now.getTime()));
  const today = todayLead(state, now);
  if (today?.kind === 'try') parts.push(`HIS FOCUS AND TODAY'S LINE (on his homepage; build on it, do not repeat it at him): he is working on "${today.title}" and trying the line "${today.line}"${today.moment ? `, a good moment being ${today.moment}` : ''}.`);
  else if (today) parts.push(`TODAY'S IDEA (already on his homepage — build on it, don't repeat it at him): "${today.title}" — ${today.line}`);
  const recent = state.daily.slice(-7);
  if (recent.length > 1) parts.push('THIS WEEK\'S IDEAS: ' + recent.map((d) => `${d.date} "${d.title}"`).join(' · '));
  const { concepts, sources } = await leaderCorpus(vaultPath);
  if (concepts.length) parts.push('HIS LEADERSHIP CONCEPTS (Read the page when depth is needed):\n' + concepts.slice(0, 20).map((c) => `- "${c.title}" (${c.path})`).join('\n'));
  // the chat gets paths too — a conversation is exactly where he asks what a
  // source actually said, and a title alone cannot answer that
  if (sources.length) parts.push('HIS SHELF (Read the page when he asks what one says; attribute, and weigh a claim against what you know):\n' + sources.slice(0, 10).map((s) => `- "${s.title}"${s.author ? ` (${s.author})` : ''}${s.id ? ` · \`${s.id}.md\`` : ''}${s.raw ? ` · transcript \`${s.raw}.md\`` : ''}`).join('\n'));
  if (state.research.length) parts.push('RESEARCH LIBRARY (newest):\n' + state.research.slice(-8).reverse().map((r) => `- ${r.insight} [${r.source}]`).join('\n'));
  // documents already filed to Outputs/Nova (lib/artifacts.js) — his own
  try {
    const { recentArtifactsContext } = await import('./artifacts.js');
    const docs = await recentArtifactsContext(vaultPath);
    if (docs) parts.push(docs);
  } catch { /* honest absence */ }
  return parts.join('\n\n');
}

/* -------------------------------- scheduler -------------------------------- */

// Daily idea lands BEFORE the morning brief reads it (brief default is 8;
// this runs from 6). Research runs Saturday morning so the new material is
// in the library before Sunday's debrief and the week ahead.
const DAILY_HOUR = 6;
// Saturday first; Sunday is the catch-up — a slept Mac or a failed Saturday
// run used to cost the whole week (audit [37] item 2). The 6-day gap guard
// inside runLeaderResearch is what keeps the two mornings from doubling.
const RESEARCH_WEEKDAYS = [6, 0];
const RESEARCH_HOUR = 7;

export function researchWindowOpen(now = new Date()) {
  return RESEARCH_WEEKDAYS.includes(now.getDay()) && now.getHours() >= RESEARCH_HOUR;
}

/* ------------------------- the answer route, kept ------------------------- */
//
// THE DAILY QUESTION ABOUT WORK IS GONE (mockup 124, plan decision 5; his
// call, 6 Dec 2026). Counted since 26 Aug: 69 daily questions about work and
// one answer. Nothing asks any more: the prompt no longer reads a situation,
// the scheduler no longer raises a follow-up, GET /leader sends situation and
// question as null. The answer route below stays callable for an old client
// that still holds a question; his words still reach the profile on the rails.

// The question, with a deterministic fallback. Today's lead carries the model's
// question when it has run; when it has not, the newest open thing he named is
// still a real and specific thing to ask about — better than a generic "how is
// it going" that tells him Nova has not actually been paying attention.
export function situationQuestion(state, situation, now = new Date()) {
  const fromToday = todayLead(state, now)?.situation?.question;
  if (fromToday) return fromToday;
  const newest = situation?.open?.[0]?.text;
  if (!newest) return null;
  return `Where does this stand now — "${String(newest).slice(0, 140)}"?`;
}

// ANSWERING IT, WHEREVER HE IS.
//
// His report, 16 Sep: "there's no way for me to easily reply to respond to the
// questions leader wants to know. Make it capable for me to type or speak
// directly to nova to give it my answers and context."
//
// He was right. The situation card asked a question and the only way to answer
// was to open the Leader screen and start a chat — which is a conversation he
// has to steer, when all he wanted was to say the one thing and be done. So the
// answer is taken where the question was asked, typed or spoken, and code turns
// it into the same struggles/working/resolved update the chat's REFLECT
// directive already produces.
//
// SMALL AND FAST on purpose: he is standing there having just said a sentence.
// One cheap pass, no tools, no vault reads — everything it needs is in the
// prompt.
export function buildAnswerPrompt({ question, answer, situation }) {
  const open = (situation?.open || []).map((s) => `- "${s.text}" (${s.days}d ago)`).join('\n');
  return `${NOVA_LENS}

You are the LEADER's record-keeper. Hayden has just answered a question about a
situation at work. Your ONLY job is to turn what he said into an update to the
record. You are not coaching him and not replying to him.

WHAT WAS OPEN (his words, as recorded):
${open || '(nothing recorded)'}

WHAT NOVA ASKED: ${question || '(no question on file — take his words as an update)'}

WHAT HE SAID: """${String(answer || '').slice(0, 2000)}"""

Rules:
- "resolved" is for a thing on the OPEN list that his answer settles. Quote
  enough of the original line to identify it. Only when it is genuinely done —
  "I raised it" does not resolve "I don't feel safe raising it" unless it went well.
- "struggles" is for a NEW difficulty his answer reveals. His words, tightened
  to one sentence, third person ("He …").
- "working" is for something that went RIGHT — a win, a thing that landed.
- Take nothing that is not in what he said. An empty list is the right answer
  when he only reported a fact.
- "acknowledged" is ONE short sentence back to him, plain and specific about
  what you recorded. Not advice, not a question, not encouragement.

Output ONLY this JSON, no code fences:
{"struggles":[],"working":[],"resolved":[],"acknowledged":"..."}`;
}

// THE SAME ANSWER MUST NEVER BE RECORDED TWICE.
//
// 20 Sep 2026, and it cost him a wrong record. The client's default fetch
// timeout was 20s while this lane runs a model for ~40s, so his phone gave
// up — but Express does not cancel the work when the socket closes, so the
// answer WAS filed. Seeing nothing, he sent it again. The second pass read
// the struggle the first had just written and marked it RESOLVED, so his
// live anxiety about that night was recorded as settled.
//
// Two guards, because his two attempts OVERLAPPED. The persisted receipt
// alone would not have caught it: the first run had not finished, so it had
// written nothing to compare against. So the in-flight map is the one that
// matters, and the receipt covers the retry that comes after.
const answerKey = (t) => createHash('sha1').update(String(t).toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex');
const answersInFlight = new Map(); // hash -> Promise
const SAME_ANSWER_WINDOW_MS = 30 * 60 * 1000;

export async function answerSituation(vaultPath, opts = {}) {
  const hash = answerKey(opts.text || '');
  const running = answersInFlight.get(hash);
  // Already running: ride the first one. Both callers get the same result and
  // the record is written once.
  if (running) return { ...(await running), repeat: true };
  const p = (async () => runAnswerSituation(vaultPath, opts))();
  answersInFlight.set(hash, p);
  try { return await p; } finally { answersInFlight.delete(hash); }
}

async function runAnswerSituation(vaultPath, { text, now = new Date(), runImpl } = {}) {
  const answer = String(text || '').trim();
  if (!answer) throw new Error('nothing to record');
  if (!laneEnabled('leader-answer')) throw laneOffError('leader-answer');
  const hash = answerKey(answer);
  const state = await readLeaderState();
  // Said this already, recently: hand back what it did the first time rather
  // than reading the same sentence into the record a second time.
  const prior = state.lastAnswer;
  if (prior?.hash === hash && now.getTime() - new Date(prior.at || 0).getTime() < SAME_ANSWER_WINDOW_MS) {
    return { ...prior.result, repeat: true };
  }
  const situation = situationOf(state, now);
  const question = situationQuestion(state, situation, now);

  // runImpl is the seam the tests use, the same shape runLeaderResearch takes
  // a fetchImpl through — the guards around this call are the thing worth
  // pinning, and they must be provable without spawning a model.
  const run = runImpl || runClaude;
  const parsed = await run([
    '-p', buildAnswerPrompt({ question, answer, situation }),
    '--permission-mode', 'bypassPermissions',
    ...boundaryArgs(''), // it reasons over what it was handed — nothing else
    '--output-format', 'json',
    '--model', modelFor('leader-answer'),
    ...effortArgs('leader-answer'),
    '--session-id', randomUUID(),
  ], vaultPath, 'leader-answer');

  const list = (v) => (Array.isArray(v) ? v.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6) : []);
  const update = { struggles: list(parsed.struggles), working: list(parsed.working), resolved: list(parsed.resolved) };
  const changed = update.struggles.length + update.working.length + update.resolved.length;
  // CODE writes, always — the model only ever proposed the shape
  const applied = changed ? await applyLeaderReflection(update) : { added: { struggles: [], working: [], resolved: [] } };

  const result = {
    acknowledged: String(parsed.acknowledged || '').trim().slice(0, 200)
      || (changed ? 'Noted.' : 'Nothing to change on the record from that, sir.'),
    added: applied.added || { struggles: [], working: [], resolved: [] },
    // the receipt that takes it back, so the Leader page can put Undo where
    // it happened (it was always filed; until 9 Oct the page could not see it)
    receiptId: applied.receiptId || null,
    question,
  };
  // The receipt is written LAST and re-reads state, because
  // applyLeaderReflection has written since this function read it — stamping
  // the copy above would silently undo the profile it just filed.
  try {
    await updateLeaderState((fresh) => { fresh.lastAnswer = { hash, at: now.toISOString(), result }; });
  } catch { /* the profile write already succeeded; a missing receipt must not undo it */ }
  return result;
}

export function startLeaderScheduler(vaultPath) {
  const tick = async () => {
    const { beat } = await import('./heartbeat.js');
    beat('leader');
    const now = new Date();
    try {
      if (now.getHours() >= DAILY_HOUR) {
        const state = await readLeaderState();
        if (!todayLead(state, now)) await generateDailyLead(vaultPath);
      }
    } catch (err) { console.error('leader daily failed:', err.message); }
    try {
      if (researchWindowOpen(now)) {
        await runLeaderResearch(vaultPath); // internally skips if run this week
      }
    } catch (err) { console.error('leader research failed:', err.message); }
    try {
      // the look back: one model call when due, nothing otherwise
      await runLookBack(vaultPath, { now });
    } catch (err) { console.error('leader look back failed:', err.message); }
  };
  tick();
  setInterval(tick, 30 * 60 * 1000);
}

/* ------------------------------ brief / widget ----------------------------- */

// Deterministic accessors — the brief and the widget read the receipt, no
// model in the path, absent means absent (never a placeholder idea).
export async function leadLineForBrief(now = new Date()) {
  const state = await readLeaderState();
  const t = todayLead(state, now);
  if (!t) return null;
  if (t.kind === 'try') return `**Lead.** ${t.title} Try today: "${t.line}" Good moment: ${t.moment || 'whenever it fits today'}.`;
  return `**Lead.** Try today: ${t.title} — ${t.line}`;
}

// Structured, not a pre-joined string: the widget renders the title as a
// headline and the line as body, and a lock-screen widget shows the title
// ALONE. Splitting a joined string back apart would break on any title
// containing a colon.
export async function leadForWidget(now = new Date()) {
  const state = await readLeaderState();
  const t = todayLead(state, now);
  return t ? { title: t.title, line: t.line } : null;
}
