// ASK NOVA ON THE MODEL ON THIS MAC (19 Oct 2026). His goal: "Use Nova in
// my day-to-day without worrying about needing my Claude connection to be
// active, online, and without worrying about running out of tokens."
//
// The small model (Qwen3.5 4B on Ollama since 27 Oct, lib/localModel.js) answers
// from his vault the way Claude's Ask Nova does, with three differences that
// follow from it being small:
//   - THE PROMPT IS A MAP, NOT A DUMP. Claude's prompt is tens of thousands
//     of characters; this one is held under 9,000 before the question (the
//     Wren lesson, 156K→28K): the lens, a short rule set, the five most-used
//     verbs, today's numbers, the live line, the last turns.
//   - THE VAULT IS READ BY CODE. The model names a lookup (vault_search,
//     vault_read, vault_list); code runs it read-only, inside the vault, every
//     result capped, and hands it back. At most MAX_ROUNDS lookups a turn.
//   - THE REPLY SETTLES ON CLAUDE'S RAILS. settleAskReply (lib/claudeCode.js)
//     parses PROPOSE / ACT / SHOW / CARD exactly as it does for Claude, so a
//     local answer can only do what tested code lets any answer do.
//
// Honest by construction: the result says `provider: 'local'`, a stand-in
// for Claude says why (`fallback`, `reason`, which the client renders as a
// meta line), and a failure is an error with its reason, never an empty
// answer. The model never writes: it only produces text.
import { readFile, readdir, stat, writeFile, mkdir, rename, realpath, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { PHOTO_FOLDER } from './photoWall.js';
import { walledOff } from './journalWall.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url'; // never URL.pathname: the repo path has a space
import { randomUUID } from 'node:crypto';
import { NOVA_LENS } from './lens.js';
import { talkPrefsBlock } from './talk.js';
import { chatLocal, localModelConfigured, localBackend, memoryHeadroom } from './localModel.js';
import { recordRun } from './modelSpend.js';
import { assertLaneOn, refreshLocalStatus, localBoard, localModelFor } from './modelPrefs.js';
import { registerAskJob, settleAskReply } from './claudeCode.js';
import { whereLine, suppressGlass } from './register.js';
import { describeForModel } from './verbs.js';
import { parseVisualStream } from '../../src/visualBeats.js';
import { gaveUp, agentsFor, webLookup, madeUpSource } from './askRoute.js';
import { gatherWeb, webCanRun, searchResting, searchQuery, sourcesBlock, withSources } from './localResearch.js';
import { readSources } from './lookupSprint.js';

export const PROMPT_BUDGET = 9000;      // chars of system prompt before his question
export const MAX_ROUNDS = 4;            // vault lookups per turn
// The context window is lib/localModel.js's one size for every call (16,384
// since 27 Oct): a turn that asked for its own (8,192 here until then) would
// make Ollama reload the runner whenever it differed from the loaded one.
export const TURN_TIMEOUT_MS = () => Number(process.env.NOVA_LOCAL_ASK_TIMEOUT_MS || 120_000);
const SEARCH_HITS = 12;
const READ_LINES = 120;
const LIST_NAMES = 60;
const LOCAL_PAGES_CHARS = 1300;         // the vault pages for this turn
const RESULT_CHARS = 6000;              // any one tool result, after its own cap
const LINE_CHARS = 240;
const SEARCH_FILE_CAP = 6000;           // files a search walks before it stops
// his progress photos are his: the local model's tools never list or open them
// (lib/photoWall.js keeps the Claude lanes out)
const SKIP_DIRS = new Set(['.obsidian', '.git', '.trash', 'node_modules', '.DS_Store', PHOTO_FOLDER]);

// The five verbs he uses most, by everyday use. Their exact syntax is taken
// from the registry's own catalogue (lib/verbs.js describeForModel), so the
// forms the small model sees can never drift from what code parses.
export const LOCAL_VERBS = ['capture.add', 'todo.done', 'todo.add', 'workout.log', 'weight.log'];

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const STORE_PATH = () => path.join(dataRoot(), 'local-ask-sessions.json');

/* ------------------------------ the prompt -------------------------------- */

let verbLinesCache = null;
function verbLines() {
  if (verbLinesCache) return verbLinesCache;
  let lines = [];
  try {
    lines = describeForModel().split('\n')
      .filter((l) => LOCAL_VERBS.some((v) => l.includes(`"verb":"${v}"`)))
      .map((l) => l.trim());
  } catch { lines = []; }
  verbLinesCache = lines;
  return lines;
}

const TOOL_TEXT_FORM = `To use a tool, reply with ONLY this, then wait for the result:
<tool_call>{"name":"vault_search","arguments":{"query":"bench press"}}</tool_call>
Tools: vault_search {"query"} finds matching lines in his notes; vault_read {"path","from","lines"} reads one page (path as search showed it); vault_list {"folder"} lists a folder; ask_agent {"agent","question"} asks one of his agents (coach, chef, researcher, leader, librarian, cfo, stash, calendar).`;
const TOOL_TEXT_WEB = '\nweb_research {"query"} searches the web in Nova\'s browser and reads the top pages.';

// THE AGENTS NOVA ON THIS MAC MAY ASK (29 Oct 2026, his rule: Nova talks with
// every agent and uses his whole vault without needing Claude to help it, no
// exceptions). Each runs through its own lane on the shared consult rail
// (lib/consult.js), exactly as when Claude's Nova asks it.
export const LOCAL_AGENTS = ['coach', 'chef', 'researcher', 'leader', 'librarian', 'cfo', 'stash', 'calendar'];

const clip = (s, n) => {
  const t = String(s || '').replace(/\s+\n/g, '\n').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** The system prompt for one local turn. Pure: every input is handed in. The
 *  history is dropped oldest-first until the whole prompt fits the budget. */
export function buildLocalAskPrompt({ today = '', liveLine = '', place = 'unknown', spoken = false, direct = false, history = [], toolsInText = false, him = '', talkPrefs = '', withAgents = false, withWeb = false, vaultPages = '' } = {}) {
  const wl = whereLine(place, { oneShot: direct });
  const lengthRule = withAgents && !direct && !spoken
    ? '- Up to six sentences. Plain text, no markdown, no lists. Lead with the answer, then why, then the one thing to do.'
    : direct
    ? '- This is a hands-free one-shot (Siri): answer exactly what he asked in one or two spoken sentences. No greeting, no follow-up question.'
    : spoken
      ? '- He is listening, not reading: two short spoken sentences, no symbols, no lists.'
      : '- Three sentences at most. Plain text, no markdown, no lists. Lead with the answer.';
  const head = `${NOVA_LENS}

You are Nova, Hayden's personal AI operating system. Nova is "he". Right now you run on the small model on his Mac, with read-only access to his Obsidian vault through tools that code runs for you. You never write anything yourself.

RULES
- Never invent a name, number, date, URL or page. Every specific comes from TODAY below, from what he said, or from a page a tool showed you. If you cannot find it, say so in one line ("I can't find that in your vault, sir.").
- Answer the question he asked, first. If the exact thing is not there, say that first.
- Never ask permission to look. If a page could hold the answer, search or read it, then answer.
- If he is still explaining (no question yet, or he stops mid-thought), reply with one short line that shows you followed. Do not advise yet.
- At most one question, and only about something only he knows.
${lengthRule}
- Voice: calm, precise, dry. Say "sir" now and then, never in every sentence. No filler.
- When a page gave you the answer, name it ("your Bench Press note says...").

DOING THINGS
When he asks you to do, keep or change something, end the reply with ONE line in exactly one of these forms (valid JSON, one line):
${verbLines().join('\n')}
"Add X to my shopping list" is capture.add with his words.
PROPOSE {"kind":"capture","text":"<the thing to file, in plain words>"} : something to add that no ACT above fits; it waits for his yes
PROPOSE {"kind":"calendar","command":"<the change in plain words, e.g. move gym to 6pm tomorrow>"}
One ACT or PROPOSE line at most, last, and only when he asked. Say what you are doing in a few words. Never say it is done: code confirms it.

VAULT TOOLS
Use vault_search, vault_read and vault_list when TODAY below does not already answer. At most ${MAX_ROUNDS} lookups, then answer.

YOUR AGENTS
You lead his agents and may ask any of them with ask_agent: the Coach, the Researcher, the Leader, the Librarian, the CFO, the Stash, his calendar. When a question needs the evidence, a judgement about his training, food, work or money, or something his vault does not hold, ask the agent whose ground it is, then answer from what it says. Never tell him you cannot answer before you have asked.${withWeb ? `

THE WEB
For a fact about the outside world that neither his vault nor TODAY holds (what something is, who, when, a price, the latest news), use web_research. Answer only from the numbered pages it returns, cite them as [1], [2], and never write a URL yourself: code adds the sources.` : ''}${toolsInText ? `\n${TOOL_TEXT_FORM}${withWeb ? TOOL_TEXT_WEB : ''}` : ''}`;

  const tail = [];
  tail.push(`TODAY (computed by code just now; trust it over older pages):\n${clip(today, 1600) || '(not available right now)'}`);
  if (liveLine) tail.push(`LIVE NOW: ${clip(liveLine, 1200)}`);
  // who he is and how he wants to be spoken to (27 Oct 2026), clipped to
  // the small model's budget
  if (him) tail.push(clip(him, 1800));
  if (talkPrefs) tail.push(clip(talkPrefs, 700));
  if (wl) tail.push(wl);
  // the pages that fit this question (lib/vaultRetrieve.js), clipped to the
  // small model's budget: last, because they change every turn
  if (vaultPages) tail.push(clip(vaultPages, LOCAL_PAGES_CHARS));
  // the fixed head first and the changing tail last: Ollama reuses the
  // cached prefix of a prompt it has seen, measured 27 Oct at 366 tok/s cold
  // against 1,063 tok/s cached, so anything that changes per turn goes after
  // everything that does not
  const fixed = `${head}\n\n${tail.join('\n\n')}`;

  // the last turns, newest kept: each side clipped, oldest dropped to fit
  const turns = (history || []).slice(-8).map((t) => `He: ${clip(t.q, 280)}\nNova: ${clip(t.a, 520)}`);
  let convo = '';
  while (turns.length) {
    convo = `EARLIER IN THIS CONVERSATION:\n${turns.join('\n')}`;
    if (fixed.length + 2 + convo.length <= PROMPT_BUDGET) break;
    turns.shift();
    convo = '';
  }
  const out = convo ? `${fixed}\n\n${convo}` : fixed;
  return out.length > PROMPT_BUDGET ? out.slice(0, PROMPT_BUDGET) : out;
}

/* ------------------------------ the tools --------------------------------- */

export const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'vault_search',
      description: 'Find lines in his vault notes that contain the words. Returns up to 12 hits as path:line: text.',
      parameters: { type: 'object', properties: { query: { type: 'string', description: 'a word or short phrase' } }, required: ['query'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'vault_read',
      description: 'Read up to 120 lines of one vault page.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'the page path, as vault_search or vault_list showed it' },
          from: { type: 'integer', description: 'first line to read, from 1' },
          lines: { type: 'integer', description: 'how many lines, at most 120' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'vault_list',
      description: 'List the pages and folders in one vault folder ("" for the top).',
      parameters: { type: 'object', properties: { folder: { type: 'string' } }, required: [] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ask_agent',
      description: 'Ask one of his agents and wait for its answer: coach (training, recovery, his program and log), chef (food: what to cook, eat, swap and buy, on the same plan as the coach), researcher (the published evidence; takes a few minutes, its cited brief lands in his Inbox), leader (work and leading people), librarian (his books, podcasts and articles), cfo (his money), stash (what he owns and restocks), calendar (his next 14 days).',
      parameters: {
        type: 'object',
        properties: {
          agent: { type: 'string', enum: LOCAL_AGENTS },
          question: { type: 'string', description: 'what you want it to answer, in full' },
        },
        required: ['agent', 'question'],
      },
    },
  },
];

// THE WEB, READ BY CODE (1 Nov 2026, lib/localResearch.js): offered only
// when Nova's browser can run, so the model is never handed a tool that can
// only fail.
export const WEB_TOOL = {
  type: 'function',
  function: {
    name: 'web_research',
    description: 'Search the web in Nova\'s own browser and read the top pages. Returns numbered pages ([1], [2]...) to answer from and cite. For facts about the outside world that his vault does not hold.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'what to search for, in plain words' } }, required: ['query'] },
  },
};

// the test seam: { gather(query) → gatherWeb's shape }. A test never
// launches Chrome or touches the network.
let webDeps = null;
export function _setWebResearchForTests(deps) { webDeps = deps || null; }

/** Can code look something up on the web on this turn? */
export function webAvailable() {
  if (webDeps) return true;
  // a search engine that just refused is left alone for a while
  // (lib/localResearch.js searchResting): no tool that can only fail
  return webCanRun() && !searchResting();
}

const WEB_PAGES = 3;          // pages read per web_research call
const WEB_PAGE_CHARS = 2200;  // each page, as the small model reads it
const WEB_MAX_SOURCES = 8;    // numbered pages in one turn, across calls

/** One web_research call, run by code: search, read the top pages, number
 *  them after any the turn already holds, and hand back the block the model
 *  reads. `web` is the turn's running list ({ sources, hosts }). */
export async function webResearch(web, { query } = {}) {
  const q = String(query || '').trim();
  if (!q) return 'web_research needs a query.';
  if (!web) return 'The web cannot be searched on this turn.';
  if (web.sources.length >= WEB_MAX_SOURCES) return 'You have read as many web pages as one turn allows. Answer now from the pages above.';
  let got;
  try {
    got = webDeps ? await webDeps.gather(q) : await gatherWeb(q, { max: WEB_PAGES, maxChars: WEB_PAGE_CHARS });
  } catch (e) {
    return `The web search failed: ${e.message}. Tell him plainly; do not answer from memory.`;
  }
  for (const h of got.hostsRead || []) if (!web.hosts.includes(h)) web.hosts.push(h);
  if (got.searchError) return `The web search failed: ${got.searchError}. Tell him plainly; do not answer from memory.`;
  const offset = web.sources.length;
  const fresh = (got.sources || []).slice(0, WEB_MAX_SOURCES - offset).map((src, i) => ({ ...src, n: offset + i + 1 }));
  web.sources.push(...fresh);
  if (!fresh.length) return `The search found pages but none could be read${got.misses?.length ? ` (${got.misses.map((m) => m.reason).slice(0, 2).join('; ')})` : ''}. Tell him plainly; do not answer from memory.`;
  return `WEB PAGES for "${clip(q, 120)}" (read just now by Nova's browser; answer only from these, cite by number):\n\n${sourcesBlock(fresh, { budget: WEB_PAGES * WEB_PAGE_CHARS })}`;
}

const capResult = (s) => (s.length > RESULT_CHARS ? `${s.slice(0, RESULT_CHARS)}\n(cut at ${RESULT_CHARS} characters)` : s);
const capLine = (s) => { const t = String(s).replace(/\t/g, ' ').trim(); return t.length > LINE_CHARS ? `${t.slice(0, LINE_CHARS)}…` : t; };
const toPosix = (p) => p.split(path.sep).join('/');

/** A path inside the vault, or null. Refuses anything that leaves it (`..`,
 *  an absolute path elsewhere, a symlink out) and Obsidian's own folder. */
async function insideVault(vault, rel) {
  const asked = String(rel ?? '').trim();
  const root = await realpath(vault);
  let target;
  if (path.isAbsolute(asked)) {
    // an absolute path is allowed only when it is already inside the vault
    const fromVault = path.relative(path.resolve(vault), asked);
    target = fromVault.startsWith('..') || path.isAbsolute(fromVault) ? path.resolve(asked) : path.resolve(root, fromVault);
  } else {
    target = path.resolve(root, asked || '.');
  }
  const relOf = (p) => path.relative(root, p);
  const lexical = relOf(target);
  if (lexical.startsWith('..') || path.isAbsolute(lexical)) return null;
  if (lexical.split(path.sep).some((seg) => SKIP_DIRS.has(seg)) || walledOff(lexical)) return null;
  if (existsSync(target)) {
    const real = await realpath(target);
    const r = relOf(real);
    if (r.startsWith('..') || path.isAbsolute(r) || walledOff(r)) return null;
    return real;
  }
  return target;
}

async function* walkMd(dir, budget) {
  if (budget.root === undefined) budget.root = dir;
  if (walledOff(path.relative(budget.root, dir))) return;
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const e of entries) {
    if (budget.files <= 0) return;
    if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walkMd(full, budget);
    else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) { budget.files -= 1; yield full; }
  }
}

/** vault_search: case-insensitive, over *.md. A page whose NAME matches is
 *  listed first; then lines holding the phrase; then, if that found fewer
 *  than the cap, lines holding every word of it. */
export async function vaultSearch(vault, { query } = {}) {
  const q = String(query || '').trim();
  if (!q) return 'vault_search needs a query.';
  const needle = q.toLowerCase();
  const words = needle.split(/\s+/).filter((w) => w.length >= 3);
  const root = await realpath(vault);
  const nameHits = [];
  const phraseHits = [];
  const wordHits = [];
  for await (const file of walkMd(root, { files: SEARCH_FILE_CAP })) {
    const rel = toPosix(path.relative(root, file));
    if (path.basename(rel, '.md').toLowerCase().includes(needle)) nameHits.push(`${rel}:1: (page name matches)`);
    if (phraseHits.length >= SEARCH_HITS) { if (nameHits.length >= SEARCH_HITS) break; continue; }
    let text = '';
    try { text = await readFile(file, 'utf8'); } catch { continue; }
    const lower = text.toLowerCase();
    if (!lower.includes(needle) && !(words.length > 1 && words.every((w) => lower.includes(w)))) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i].toLowerCase();
      if (l.includes(needle)) { if (phraseHits.length < SEARCH_HITS) phraseHits.push(`${rel}:${i + 1}: ${capLine(lines[i])}`); }
      else if (words.length > 1 && words.every((w) => l.includes(w)) && wordHits.length < SEARCH_HITS) wordHits.push(`${rel}:${i + 1}: ${capLine(lines[i])}`);
    }
  }
  const hits = [...nameHits, ...phraseHits, ...wordHits].slice(0, SEARCH_HITS);
  if (!hits.length) return `No lines in the vault match "${q}".`;
  return capResult(hits.join('\n'));
}

/** vault_read: up to READ_LINES lines of one page under the vault. A bare
 *  name ("Bench Press") finds the page of that name. */
export async function vaultRead(vault, { path: rel, from = 1, lines = READ_LINES } = {}) {
  if (!String(rel || '').trim()) return 'vault_read needs a path.';
  let full = await insideVault(vault, rel);
  if (!full) return `Refused: "${rel}" is outside his vault.`;
  if (!existsSync(full) && existsSync(`${full}.md`)) full = `${full}.md`;
  if (!existsSync(full)) {
    // a page named, not pathed: the first page with that name
    const want = path.basename(String(rel), '.md').toLowerCase();
    const root = await realpath(vault);
    for await (const file of walkMd(root, { files: SEARCH_FILE_CAP })) {
      if (path.basename(file, '.md').toLowerCase() === want) { full = file; break; }
    }
  }
  let st = null;
  try { st = await stat(full); } catch { /* absent */ }
  if (!st) return `There is no page "${rel}" in the vault.`;
  if (st.isDirectory()) return `"${rel}" is a folder; use vault_list.`;
  const root = await realpath(vault);
  const text = await readFile(full, 'utf8');
  const all = text.split('\n');
  const start = Math.max(1, Math.floor(Number(from) || 1));
  const n = Math.min(READ_LINES, Math.max(1, Math.floor(Number(lines) || READ_LINES)));
  const slice = all.slice(start - 1, start - 1 + n);
  const relShown = toPosix(path.relative(root, full));
  const more = start - 1 + n < all.length ? `\n(lines ${start}-${start - 1 + slice.length} of ${all.length}; read on with "from": ${start + slice.length})` : '';
  return capResult(`${relShown}\n${slice.map((l) => (l.length > 400 ? `${l.slice(0, 400)}…` : l)).join('\n')}${more}`);
}

/** vault_list: up to LIST_NAMES names in one folder, folders marked "/". */
export async function vaultList(vault, { folder = '' } = {}) {
  const full = await insideVault(vault, folder || '.');
  if (!full) return `Refused: "${folder}" is outside his vault.`;
  let entries = [];
  try { entries = await readdir(full, { withFileTypes: true }); } catch { return `There is no folder "${folder}" in the vault.`; }
  const names = entries
    .filter((e) => !e.name.startsWith('.') && !SKIP_DIRS.has(e.name))
    .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    .sort((a, b) => a.localeCompare(b));
  if (!names.length) return `"${folder || '/'}" is empty.`;
  const shown = names.slice(0, LIST_NAMES);
  return capResult(shown.join('\n') + (names.length > shown.length ? `\n(${names.length - shown.length} more not shown)` : ''));
}

export async function runTool(vault, call, { web = null } = {}) {
  const args = call?.args && typeof call.args === 'object' ? call.args : {};
  try {
    if (call?.name === 'vault_search') return await vaultSearch(vault, args);
    if (call?.name === 'vault_read') return await vaultRead(vault, args);
    if (call?.name === 'vault_list') return await vaultList(vault, args);
    if (call?.name === 'web_research') return await webResearch(web, args);
  } catch (e) {
    return `That lookup failed: ${e.message}`;
  }
  return `There is no tool "${call?.name}". Use vault_search, vault_read or vault_list${web ? ', or web_research' : ''}.`;
}

/* --------------------------- reading the model ---------------------------- */

/** Take the model's thinking out of what it says: a closed <think> block, a
 *  closing tag with no opener (everything before it), an unclosed opener. */
export function stripThink(text) {
  let t = String(text || '');
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const close = t.toLowerCase().lastIndexOf('</think>');
  if (close !== -1) t = t.slice(close + '</think>'.length);
  t = t.replace(/<think>[\s\S]*$/i, '');
  return t.trim();
}

// Arguments arrive as a JSON string (the OpenAI shape lib/localModel.js
// returns) or, from a server that hands them over parsed, an object already.
function parseArgs(raw) {
  if (raw && typeof raw === 'object') return raw;
  try { const v = JSON.parse(String(raw || '{}')); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

/** The tool calls in one assistant message, from EITHER the server's parsed
 *  `tool_calls` OR Qwen's own `<tool_call>{json}</tool_call>` text, plus the
 *  message's text with thinking and tool blocks taken out. */
export function readToolCalls(message) {
  const calls = [];
  for (const tc of Array.isArray(message?.tool_calls) ? message.tool_calls : []) {
    const fn = tc?.function || {};
    if (!fn.name) continue;
    calls.push({ id: tc.id || `call_${randomUUID().slice(0, 8)}`, name: String(fn.name), args: parseArgs(fn.arguments) });
  }
  let text = stripThink(typeof message?.content === 'string' ? message.content : '');
  text = text.replace(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi, (_, body) => {
    const v = parseArgs(body);
    if (v.name) calls.push({ id: `call_${randomUUID().slice(0, 8)}`, name: String(v.name), args: parseArgs(v.arguments ?? v.parameters) });
    return '';
  });
  return { calls, text: text.trim() };
}

// What the glass says while code runs a lookup. Written so the client's
// streaming speech never speaks it (src/App.jsx speakNewSentences speaks
// a sentence only on . ! ? and the first-clause cut only on , ; :), and the
// partial holds only the LATEST line: the answer replaces it whole.
const quiet = (s) => String(s || '').replace(/[.!?,;:"“”]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
export function progressLine(call) {
  const a = call?.args || {};
  if (call?.name === 'vault_search') return `Looking in your vault for “${quiet(a.query)}”…`;
  if (call?.name === 'vault_read') return `Reading ${quiet(path.basename(String(a.path || ''), '.md')) || 'a page'} in your vault…`;
  if (call?.name === 'vault_list') return `Looking through ${quiet(a.folder) || 'your vault'}…`;
  if (call?.name === 'ask_agent') return 'Asking another agent…';
  if (call?.name === 'web_research') return 'Looking that up on the web…';
  return 'Looking in your vault…';
}

const FINAL_ASK = 'That is all the lookups for this turn. Answer him now from what you found, and say plainly what you could not find. Do not call a tool.';

/* ---------------------------- session memory ------------------------------ */
// server/data/local-ask-sessions.json — operational and derived: per session
// id, the last 8 turns of Ask Nova (whichever model answered), so the small
// model knows the conversation it is joining, and a session the local model
// opened can be handed to Claude with its history. 40 sessions, 24 h.

const MAX_TURNS = 8;
const MAX_SESSIONS = 40;
const SESSION_TTL_MS = 24 * 60 * 60_000;
let store = null;
let writing = Promise.resolve();

function loadStore() {
  if (store) return store;
  store = { sessions: {} };
  try {
    const raw = JSON.parse(readFileSync(STORE_PATH(), 'utf8')) // a small file, read once;
    if (raw && typeof raw.sessions === 'object') store = { sessions: raw.sessions };
  } catch { /* none yet, or torn: start clean */ }
  prune();
  return store;
}

function prune(now = Date.now()) {
  const s = store.sessions;
  for (const [id, v] of Object.entries(s)) {
    if (!v || !Array.isArray(v.turns) || now - Date.parse(v.updatedAt || 0) > SESSION_TTL_MS) delete s[id];
  }
  const ids = Object.keys(s).sort((a, b) => Date.parse(s[b].updatedAt) - Date.parse(s[a].updatedAt));
  for (const id of ids.slice(MAX_SESSIONS)) delete s[id];
}

function persist() {
  const snapshot = JSON.stringify(store, null, 1);
  writing = writing.then(async () => {
    await mkdir(path.dirname(STORE_PATH()), { recursive: true });
    const tmp = `${STORE_PATH()}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, snapshot, 'utf8');
    await rename(tmp, STORE_PATH());
  }).catch((e) => console.log(`local ask sessions: could not write (${e.message})`));
  return writing;
}

/** The session's kept turns, oldest first ([] when unknown or expired). */
export function sessionTurns(sessionId) {
  if (!sessionId) return [];
  loadStore();
  prune();
  return [...(store.sessions[sessionId]?.turns || [])];
}

/** Was this session opened by the local model, so Claude has never seen it? */
export function isLocalOnlySession(sessionId) {
  if (!sessionId) return false;
  loadStore();
  prune();
  return !!store.sessions[sessionId]?.localOnly;
}

/** Keep one finished turn. `localOnly` is set when the local model opens a
 *  session; a Claude turn on it clears it. */
export function recordAskTurn(sessionId, { q, a, provider }, { opened = false, now = Date.now() } = {}) {
  if (!sessionId || !String(a || '').trim()) return Promise.resolve();
  loadStore();
  const s = store.sessions[sessionId] || { turns: [], localOnly: opened && provider === 'local' };
  s.turns = [...s.turns, { q: clip(q, 600), a: clip(a, 1200), at: new Date(now).toISOString(), provider }].slice(-MAX_TURNS);
  if (provider === 'claude') s.localOnly = false;
  s.updatedAt = new Date(now).toISOString();
  store.sessions[sessionId] = s;
  prune(now);
  return persist();
}

/** The turns the local model answered since Claude last did, for a resumed
 *  Claude turn that would otherwise not know them. */
export function localTurnsSinceClaude(sessionId) {
  const turns = sessionTurns(sessionId);
  const lastClaude = turns.map((t) => t.provider).lastIndexOf('claude');
  return turns.slice(lastClaude + 1).filter((t) => t.provider === 'local');
}

export function transcriptOf(turns, { maxChars = 2400 } = {}) {
  const lines = turns.map((t) => `He: ${clip(t.q, 240)} / Nova: ${clip(t.a, 400)}`);
  let out = lines.join('\n');
  while (out.length > maxChars && lines.length > 1) { lines.shift(); out = lines.join('\n'); }
  return out.slice(0, maxChars);
}

export async function _reset({ file = false } = {}) {
  await writing.catch(() => {});
  store = null;
  verbLinesCache = null;
  if (file) { try { await rm(STORE_PATH(), { force: true }); } catch { /* none */ } }
}
export function _flush() { return writing; }

/* -------------------------------- the turn -------------------------------- */

async function todayBlock() {
  try {
    const { todayLocalContext } = await import('./askContext.js');
    return (await todayLocalContext()) || '';
  } catch { return ''; }
}

const ANSWER_CHARS = 3000; // any one agent's answer, as the small model reads it

/** What the agents said, as the small model reads it beside his question:
 *  each answer under its agent's name, with the titles code holds for it. */
export function agentAnswersBlock(results, { sourceTitlesLine = () => '' } = {}) {
  const blocks = (results || []).map((r) => {
    if (!r.ok) return `${String(r.label).toUpperCase()} COULD NOT ANSWER: ${r.error}`;
    const titles = sourceTitlesLine(r);
    return `FROM ${String(r.label).toUpperCase()}:\n${clip(r.answer, ANSWER_CHARS)}${titles ? `\n${titles}` : ''}`;
  });
  if (!blocks.length) return '';
  const researched = (results || []).some((r) => r.ok && r.agent === 'researcher');
  // only the ones who answered are named here: an example that named the
  // Researcher was copied into an answer nobody had asked him about (22 Dec 2026)
  const views = (results || []).filter((r) => r.ok).map((r) => `"${r.label}'s view is…"`);
  return `[Your agents have answered. Give him your answer built on what they said, in your own voice, not a relay of each. Name whose view shaped it${views.length ? ` (${[...new Set(views)].join(', ')})` : ''}, and no one else's. Keep every figure and which way it points: over stays over, short stays short. Name sources by their titles. Where they disagree, say which you would act on.${researched ? ' Tell him the Researcher\'s cited brief is in his Inbox.' : ''} Never say you cannot answer: they have given you what you need.]\n\n${blocks.join('\n\n')}`;
}

// did he ask Nova to DO something, or only to answer? The words that open
// an order; a question that merely mentions logging ("should I log…") is
// not one
const ACT_WORDS = /^(?:please |can you |could you |nova,? )?(?:add|log|record|note|remind|put|set|mark|tick|done|finish|complete|save|capture|remember|schedule|book|move|delete|remove|clear|start|begin|weigh|weight)\b/;
export function wantsAct(question) {
  return String(question || '').toLowerCase().replace(/[’‘]/g, "'").split(/[.?!]\s+/).some((s) => ACT_WORDS.test(s.trim()));
}

/** One ask_agent call, run by code on the shared consult rail. Returns what
 *  the model reads back: the answer, or why there is none. */
export async function askAgent(ctl, args = {}, titles = () => '') {
  const agent = String(args?.agent || '').toLowerCase().trim();
  const q = String(args?.question || '').trim();
  if (!ctl) return 'No agent can be asked on this turn.';
  if (!LOCAL_AGENTS.includes(agent)) return `There is no agent "${agent}". Ask one of: ${LOCAL_AGENTS.join(', ')}.`;
  if (!q) return 'ask_agent needs a question.';
  if (ctl.exhausted) return 'You have asked the agents as many times as one turn allows. Answer now from what they said.';
  const { results } = await ctl.run({ asks: [{ agent, question: q }] });
  return agentAnswersBlock(results, { sourceTitlesLine: titles });
}

/** One local turn: the chat loop with code-run lookups. Returns the reply
 *  text, the lookups used, and the token usage. Throws a plain reason. */
async function converse(job, { cwd, question, promptOpts, deadline, ctl = null, agentAnswers = '', titles, web = null, webFound = '' }) {
  let useTools = true;
  let switched = false;
  const tools = web ? [...TOOLS, WEB_TOOL] : TOOLS;
  // his question first, then what the agents already said and the pages code
  // already read (a Qwen chat template takes one system message, and the
  // system prompt is clipped)
  const messages = [
    { role: 'system', content: buildLocalAskPrompt(promptOpts) },
    { role: 'user', content: [question, agentAnswers, webFound].filter(Boolean).join('\n\n') },
  ];
  const used = [];
  let outputTokens = 0;
  let inputTokens = 0;
  // the lane's own model on this Mac (3 Nov 2026), the board's unless he picked one
  let model = localModelFor('ask-nova');
  for (let round = 0; ; round++) {
    const final = round >= MAX_ROUNDS;
    if (final) messages.push({ role: 'user', content: FINAL_ASK });
    const left = deadline - Date.now();
    if (left <= 0) throw new Error(`it took longer than ${Math.round(TURN_TIMEOUT_MS() / 1000)} s`);
    let out;
    try {
      // thinking off: left on, Qwen3.5 on Ollama spends the whole budget
      // thinking and returns no answer (27 Oct). The context window is the
      // one default (lib/localModel.js CHAT_CTX): the prompt alone is ~2.2k
      // tokens before the vault pages a lookup hands back.
      out = await chatLocal(messages, { tools: useTools && !final ? tools : null, timeoutMs: Math.max(1000, left), maxTokens: 700, think: false, model: localModelFor('ask-nova') });
    } catch (e) {
      // a server that does not take `tools`: once, at the start, the text form
      if (e.status === 400 && useTools && !switched && round === 0) {
        useTools = false;
        switched = true;
        messages[0] = { role: 'system', content: buildLocalAskPrompt({ ...promptOpts, toolsInText: true }) };
        round -= 1;
        continue;
      }
      throw e;
    }
    model = out.model || model;
    if (out.usage) {
      outputTokens += Number(out.usage.completion_tokens) || 0;
      inputTokens += Number(out.usage.prompt_tokens) || 0;
    }
    const { calls, text } = readToolCalls(out.message);
    if (!calls.length || final) {
      if (!text) throw new Error(final ? 'it kept looking and never answered' : 'it returned no answer');
      return { text, used, outputTokens: outputTokens || null, inputTokens: inputTokens || null, model, textForm: !useTools };
    }
    const batch = calls.slice(0, 3);
    if (useTools) {
      messages.push({
        role: 'assistant',
        content: typeof out.message.content === 'string' ? out.message.content : '',
        tool_calls: batch.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })),
      });
    } else {
      messages.push({ role: 'assistant', content: String(out.message.content || '') });
    }
    const responses = [];
    for (const c of batch) {
      let result;
      if (c.name === 'ask_agent') {
        // an agent's time is not the small model's: no caps on an ask (his
        // standing rule), so the deadline moves by however long it took
        const t0 = Date.now();
        result = await askAgent(ctl, c.args, titles);
        deadline += Date.now() - t0;
      } else if (c.name === 'web_research') {
        // a search and its page reads are code's time, not the model's: the
        // deadline moves by however long they took, like an agent's ask
        job.partial = progressLine(c);
        const t0 = Date.now();
        result = await runTool(cwd, c, { web });
        deadline += Date.now() - t0;
      } else {
        job.partial = progressLine(c);
        result = await runTool(cwd, c);
      }
      used.push({ name: c.name, args: c.args, chars: result.length });
      if (useTools) messages.push({ role: 'tool', tool_call_id: c.id, name: c.name, content: result });
      else responses.push(`<tool_response>\n${result}\n</tool_response>`);
    }
    if (!useTools) messages.push({ role: 'user', content: responses.join('\n') });
  }
}

/**
 * Ask Nova on the model on this Mac. Returns a job id in the same map as
 * startAskNova (getMessageJob serves it). `job` (internal, lib/askDispatch.js)
 * is an existing job to carry this answer: the Claude job that failed, so
 * the client already polling its id gets the stand-in's answer.
 */
export function startAskLocal(cwd, { question, sessionId = null, liveLine = '', spoken = false, direct = false, where = null, fallback = false, reason = null, vaultPages = '', presearched = null } = {}, { job: carrier = null, claudeError = null, opened: openedOverride = null, dryRun = false } = {}) {
  if (!carrier) assertLaneOn('ask-nova');
  const job = carrier || { id: randomUUID().slice(0, 8), status: 'running', result: null, error: null, partial: '' };
  job.provider = 'local';
  job.fallback = !!fallback;
  if (!carrier) registerAskJob(job);
  const place = where?.place || 'unknown';
  const noGlass = suppressGlass(place);
  if (noGlass) job.noGlass = true;
  const opened = openedOverride ?? !sessionId;
  const effectiveSessionId = sessionId || randomUUID();
  const started = Date.now();
  job.partial = 'On the model on this Mac…';
  // a stand-in's failure is still Claude's failure, with why it could not help
  const failure = (why) => {
    const w = String(why || '').replace(/^local model /, '');
    return claudeError ? `${claudeError} The model on this Mac could not stand in: ${w}` : `The model on this Mac could not answer: ${w}`;
  };

  (async () => {
    const history = sessionTurns(effectiveSessionId);
    const today = await todayBlock();
    let him = '';
    try {
      const { profileContext } = await import('./profile.js');
      him = await profileContext(cwd);
    } catch (e) { him = `ABOUT HAYDEN: (his profile page could not be read: ${e.message})`; }
    let talkPrefs = '';
    try { talkPrefs = talkPrefsBlock(cwd); } catch { talkPrefs = ''; }
    // THE AGENTS FIRST (29 Oct 2026): code, not the small model, decides who
    // a question needs (lib/askRoute.js agentsFor) and asks them on the
    // shared rail, so the answer is built on what they said. The model may
    // still ask anyone itself (ask_agent). A stand-in skips them: Claude has
    // already failed, and the Coach and the Researcher run on Claude. The
    // bench reads the model alone.
    const { openConsult, sourceTitlesLine } = await import('./consult.js');
    const ctl = fallback || dryRun ? null : openConsult({ from: 'nova', question, vaultPath: cwd, job });
    const asks = ctl ? agentsFor(question, { handsFree: direct }) : [];
    // THE WEB FIRST, FOR A LOOKUP (1 Nov 2026, his Claude-free research
    // lane): code decides a question needs the outside world (askRoute
    // webLookup) and searches it in Nova's browser before the turn, so the
    // small model answers from pages rather than memory. The model may still
    // search again itself (web_research). The bench reads the model alone.
    // THE SPRINT ALREADY READ THE PAGES (lib/lookupSprint.js, 7 Nov): they
    // are the turn's sources and nothing is searched twice
    const web = !dryRun && (presearched || webAvailable()) ? { sources: [], hosts: [] } : null;
    const lookup = !!web && !presearched && webLookup(question);
    if (web && presearched) {
      const read = readSources(presearched);
      web.sources.push(...read.map((s) => ({ n: s.n, url: s.url, title: s.title, text: s.text, via: 'sprint' })));
      for (const h of presearched.hostsRead || []) if (!web.hosts.includes(h)) web.hosts.push(h);
    }
    let agentAnswers = '';
    let webFound = '';
    // the model must be able to answer before anyone is asked or anything
    // searched: otherwise the agents would be asked twice, here and again by
    // Claude's Nova, and a search would be spent on an answer that never comes
    const cannotRun = () => (!localModelConfigured() ? (localBackend() === 'ollama' ? 'Ollama is not installed on this Mac' : 'the local model is not installed')
      : (!localBoard().ready && !memoryHeadroom().ok) ? memoryHeadroom().reason : null);
    if (asks.length || lookup) {
      const cannot = cannotRun();
      if (cannot) {
        recordRun('ask-nova', { provider: 'local', usd: 0, ms: Date.now() - started, model: `local:${localModelFor('ask-nova')}`, error: String(cannot).slice(0, 200) });
        job.error = failure(cannot);
        job.status = 'error';
        return;
      }
    }
    if (asks.length) {
      console.log(`local ask: asking ${asks.map((a) => a.agent).join(', ')} first`);
      try {
        const { results } = await ctl.run({ asks });
        agentAnswers = agentAnswersBlock(results, { sourceTitlesLine });
      } catch (e) {
        agentAnswers = `[Your agents could not be asked: ${e.message}. Say so plainly.]`;
      }
      // a give-up after this hands Claude what the agents already said
      job.agentAnswers = agentAnswers;
    }
    if (web && presearched) {
      job.lookup = presearched;
      webFound = `[Nova's browser looked this up before you were asked.]\n${web.sources.length ? `WEB PAGES for "${presearched.query}" (answer only from these, cite by number):\n\n${sourcesBlock(web.sources, { budget: WEB_PAGES * WEB_PAGE_CHARS })}` : `The search for "${presearched.query}" found no page that could be read${presearched.searchError ? ` (${presearched.searchError})` : ''}. Tell him plainly; do not answer from memory.`}`;
    }
    if (lookup) {
      job.partial = progressLine({ name: 'web_research' });
      const t0 = Date.now();
      const found = await webResearch(web, { query: searchQuery(question) });
      console.log(`local ask: looked it up on the web first (${web.sources.length} page(s), ${Date.now() - t0}ms, hosts ${web.hosts.join(', ') || 'none'})`);
      webFound = `[Nova's browser looked this up before you were asked.]\n${found}`;
    }
    const promptOpts = { today, liveLine, place, spoken, direct, history, him, talkPrefs, withAgents: !!asks.length, withWeb: !!web, vaultPages };
    let turn;
    try {
      // the small model's clock starts once the agents have answered: no
      // caps on an ask (his standing rule)
      turn = await converse(job, { cwd, question, promptOpts, deadline: Date.now() + TURN_TIMEOUT_MS(), ctl, agentAnswers, titles: sourceTitlesLine, web, webFound });
    } catch (e) {
      const ms = Date.now() - started;
      recordRun('ask-nova', { provider: 'local', fallback: !!fallback, usd: 0, ms, model: `local:${localModelFor('ask-nova')}`, error: String(e.message || e).slice(0, 200) });
      job.error = failure(e.message || e);
      job.status = 'error';
      refreshLocalStatus().catch(() => {});
      return;
    }
    const ms = Date.now() - started;
    // a stray VIS line is never spoken (the Claude path strips it in the pool)
    let reply = parseVisualStream(turn.text).text;
    // an ACT he did not ask for is dropped, not run: after the agents have
    // answered a question, the 4B model invents a chore for him (29 Oct
    // 2026: "Log Machine Chest Press sets as usual" under a why question)
    if (asks.length && !wantsAct(question)) {
      const { parseActDirective } = await import('./verbs.js');
      const parsed = parseActDirective(reply);
      if (parsed.act || parsed.parseError) {
        console.log(`local ask: dropped an ACT he did not ask for (${JSON.stringify(parsed.act || parsed.parseError).slice(0, 100)})`);
        reply = parsed.cleanText;
      }
    }
    // a reply that says it cannot answer is never spoken: code hands the same
    // job to Claude (lib/askDispatch.js holdForEscalation), whose Nova can ask
    // Coach and the Researcher. A stand-in has no one to hand up to (Claude
    // already failed), and the bench reads the words as written.
    // so is one that quotes an agent who was never asked: whatever it says next
    // rests on nothing
    const invented = !fallback && !dryRun ? madeUpSource(reply, (ctl?.roster || []).filter((a) => a.ok).map((a) => a.agent)) : null;
    if (invented) console.log(`local ask: it quoted the ${invented}, who was not asked; handed to Claude`);
    if (!fallback && !dryRun && (invented || gaveUp(reply))) {
      recordRun('ask-nova', { provider: 'local', usd: 0, ms, model: `local:${turn.model}`, inputTokens: turn.inputTokens, outputTokens: turn.outputTokens, error: 'gave up: handed to Claude' });
      console.log(`local ask: gave up after ${turn.used.length} lookup(s) ("${reply.slice(0, 80)}"); handed to Claude`);
      job.escalateReason = invented ? `the model on this Mac quoted the ${invented === 'cfo' ? 'CFO' : invented}, who was not asked` : ctl?.roster.length ? 'the model on this Mac could not answer it from what the agents said' : 'the model on this Mac could not answer it';
      if (ctl?.roster.length && !job.agentAnswers) job.agentAnswers = agentAnswersBlock(ctl.roster.map((a) => ({ ...a, error: a.error || 'no answer' })), { sourceTitlesLine });
      job.error = failure(invented ? 'it quoted an agent who was not asked' : 'it said it could not answer');
      job.status = 'error';
      return;
    }
    const extra = { provider: 'local', fallback: !!fallback, reason: fallback ? (reason || 'Claude could not answer') : null, model: `local:${turn.model}`, lookups: turn.used.map((u) => ({ name: u.name, args: u.args })) };
    // the bench (server/scripts/benchLocalAsk.mjs): the words as written,
    // nothing settled, filed or acted on, nothing remembered
    if (dryRun) {
      recordRun('ask-nova', { provider: 'local', fallback: !!fallback, usd: 0, ms, model: `local:${turn.model}`, inputTokens: turn.inputTokens, outputTokens: turn.outputTokens });
      job.result = { text: reply, sessionId: effectiveSessionId, dryRun: true, ...extra, ms };
      job.status = 'ready';
      return;
    }
    // settleAskReply sets the status; hold it until the lead line and the
    // session memory are in place, so a poll never sees a half-labelled answer
    const shadow = { id: job.id, status: 'running', result: null, error: null };
    // the reply opens with the code-written line of who was asked, and the
    // roster rides on the result, as on Claude's Nova
    await settleAskReply(cwd, reply, shadow, { question, noGlass, direct, place, sessionId: effectiveSessionId, extra, ctl });
    recordRun('ask-nova', {
      provider: 'local', fallback: !!fallback, usd: 0, ms, model: `local:${turn.model}`,
      inputTokens: turn.inputTokens, outputTokens: turn.outputTokens,
      ...(shadow.status === 'error' ? { error: String(shadow.error || '').slice(0, 200) } : {}),
    });
    refreshLocalStatus().catch(() => {});
    if (shadow.status !== 'ready') {
      job.error = failure(shadow.error || 'the answer could not be settled');
      job.status = 'error';
      return;
    }
    // the pages the web lookups read ride in the reply, written by code: the
    // cited ones (or every page read, if none was cited), a number that was
    // never a page taken out. A spoken turn names hosts, not URLs.
    if (web?.sources.length) {
      shadow.result = { ...shadow.result, text: withSources(shadow.result.text, web.sources, { short: spoken || direct }) };
      console.log(`local ask: web hosts read this turn: ${web.hosts.join(', ')}`);
    }
    const answer = shadow.result.text;
    recordAskTurn(effectiveSessionId, { q: question, a: answer, provider: 'local' }, { opened });
    // a stand-in is labelled by the result (provider/fallback/reason), which
    // the client renders as a meta line; no spoken sentence on every turn
    job.result = shadow.result;
    job.status = 'ready';
    console.log(`local ask ${ms}ms${fallback ? ' (stand-in)' : ''} lookups=${turn.used.length}${turn.textForm ? ' text-form' : ''} reply=${answer.length}ch`);
  })().catch((e) => {
    job.error = failure(e.message);
    job.status = 'error';
  });

  return job.id;
}
