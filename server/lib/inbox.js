import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { clampWords } from '../../src/textClamp.js';
import { COACH_ROUTES } from '../../src/coachSuggestions.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import matter from 'gray-matter';
import { backupFile } from './backup.js';
import { queueTodoistSync } from './todoistSync.js';
import { addTransactions, removeTransactions, restoreTransactions, editTransaction, restoreMerchantOverride, restoreCategories, setBudget, CATEGORIES as MONEY_CATEGORIES } from './money.js';
import { TODO_CATEGORIES, guessTodoCategory } from './todos.js';
import { archiveImportFile } from './moneyImport.js';
import { createRecord, updateRecord, getRecord, listRecords } from './inboxStore.js';
import { laneEnabled, laneOffError, providerFor } from './modelPrefs.js';
import { addItemsDirect, removeItems, restoreItems, SHOPPING_CATEGORIES } from './shoppingList.js';
import * as journal from './journal.js';
import * as foodLog from './foodLog.js';
import { addStashItem, removeStashItem, formatStashItem } from './stash.js';
import { addRecipe, removeRecipe, editRecipe, loadRecipes } from './recipes.js';
import { createEvent, deleteEventAt, moveEvent, moveOccurrence, putEventRaw } from './calendar.js';
import { routeIntent } from './intentRouter.js';
import { runTextLane, laneVia } from './textLane.js';

// The Nova Inbox: capture any loose thought, let a READ-ONLY classifier make
// exactly one typed routing decision, then let deterministic code do the
// actual write. The model never touches files — it only emits JSON; filing,
// undo, and history are plain code. (Architecture borrowed from the
// classic second-brain pipeline: capture → classify & route → file.)

const INBOX_DIR_REL = 'Wiki/Inbox';
const TODO_REL = 'Wiki/Inbox/To-Do.md';

export const ROUTES = ['shopping', 'journal', 'todo', 'note', 'food', 'expense', 'idea', 'stash', 'reminder'];
export const IDEA_FORMATS = ['short', 'long', 'thread'];
export const IDEAS_DIR_REL = 'Wiki/Studio/Ideas';
export const MODES = ['review-all', 'auto-high', 'auto-all'];

function pad(n) {
  return String(n).padStart(2, '0');
}
function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/* ------------------------------ classifier ------------------------------ */

// THE COMPACT DECISION FOR THE SMALL MODEL (27 Oct 2026). Measured that
// morning (design/audits/2026-10-27-local-model-eval.md): Qwen3.5 4B took
// 5.9 s median on this lane against Haiku's 3.5 s, and the time was
// GENERATION, not reading: ~150 output tokens at ~30 tok/s on this Mac, most
// of it the note/journal payload (the capture rewritten in full) and the
// reason. So when the lane runs here, the model may answer "*" for a note's
// body or a journal's text, meaning "the captured text as it is", and code
// puts the text back (fillStarPayload, below); the reason is capped at eight
// words. Every other payload IS the data (items, macros, amounts, links,
// times) and keeps its contract. Fewer, sharper rules too: a small model
// follows five better than fifteen (the prompt pack's lesson). Claude keeps
// the full prompt exactly as it was. The cost of "*": a journal or note the
// small model sorted keeps his words uncleaned (dictation stumbles and all),
// which is his text, never invented text.
function buildCompactPrompt(text) {
  return `Sort one captured thought from Hayden's personal OS into exactly ONE route. Reply with JSON only: {"route", "confidence", "title", "reason", "payload"}.

Routes and payloads:
- "shopping": things to buy. {"items": [{"name": "short list name", "category": one of ${SHOPPING_CATEGORIES.join(', ')}}]}
- "food": food already eaten. A planned meal named by its slot ("had my pre-workout", "ate meal 2"): {"slot": "preworkout"|"breakfast"|"lunch"|"dinner"} (Meal 1 = breakfast, Meal 2 = lunch, Meal 3 = dinner), and NEVER macros for a slot. Specific food described: {"name": "...", "macros": {"p": 0, "c": 0, "f": 0, "kcal": 0}}, whole-number estimates.
- "todo": an action for later. {"items": [{"text": "short imperative", "category": "personal"|"work"|"fitness"|"errands"|"later"}]}
- "reminder": an action with a stated or clearly implied time. {"text": "short imperative", "whenISO": "full local ISO datetime in the future"}
- "expense": money spent or received. {"amount": -6.5, "merchant": "...", "category": one of ${MONEY_CATEGORIES.join(', ')}} (negative for spending)
- "stash": ONLY when the capture holds an http(s) link to keep. {"category": "Short Group", "name": "...", "url": "copied exactly"}
- "idea": something he might make (video, post, thread). {"title": "...", "hook": "one line", "format": "short"|"long"|"thread"}
- "journal": a reflection or feeling about his day or life. {"text": "*"}
- "note": knowledge or an insight to keep. {"title": "Short Title Case Name", "body": "*"}

Rules:
1. For journal and note, write "*" exactly: code files the captured text itself.
2. "title" at most 8 words; "reason" at most 8 words.
3. "confidence" is "high" only when route and payload are both unambiguous; otherwise "low".
4. Mixed intents: pick the dominant one, confidence "low". Fits nothing: "note", confidence "low".
5. Never invent a link, time or number the capture does not support. Now is ${new Date().toString()}.

The captured thought:
"""
${text}
"""`;
}

function buildPrompt(text, { compact = false } = {}) {
  if (compact) return buildCompactPrompt(text);
  return `You are the inbox classifier for Nova, Hayden's personal OS backed by an Obsidian vault. A loose thought was just captured (typed or dictated). Make exactly ONE routing decision for it.

Routes and their payloads:
- "shopping" — things to buy. payload: {"items": [{"name": "...", "category": "..."}]} with category exactly one of: ${SHOPPING_CATEGORIES.join(', ')}. Clean each name to a short shopping-list form.
- "food" — food ALREADY EATEN to log. TWO payload shapes, chosen by what he said:
  - He names one of his PLANNED MEALS by its slot — "had my pre-workout", "just ate meal 3", "had meal 2", "ate meal 1" — without describing different food: payload: {"slot": "preworkout"|"breakfast"|"lunch"|"dinner"}. His slots are Pre-workout → "preworkout", Meal 1 → "breakfast", Meal 2 → "lunch", Meal 3 → "dinner" (the old words still map: breakfast/lunch/dinner are Meals 1/2/3). A meal or snack he added with + has its own name and is not one of these: log that as food. Nova marks the real planned meal eaten with its REAL macros from his rotation. NEVER estimate macros for these — inventing numbers for a meal that already has true ones is the cardinal sin.
  - He describes SPECIFIC food ("just ate a protein bar", "had two eggs on toast"): payload: {"name": "...", "macros": {"p": 0, "c": 0, "f": 0, "kcal": 0}} — estimate macros for the described portion (whole numbers).
- "todo" — an action to do later. payload: {"items": [{"text": "short action atom", "category": "..."}]} — imperative, concrete; category exactly one of: personal, work, fitness, errands, later ("later" = ideas/someday items).
- "journal" — a reflection, feeling, or diary-style thought about the day or life. payload: {"text": "..."} — lightly cleaned (fix dictation stumbles, keep the voice; never invent content).
- "note" — an idea, insight, or piece of knowledge worth keeping. payload: {"title": "Short Title Case Name", "body": "..."} — cleaned prose, keep the substance intact.
- "idea" — a CONTENT idea (something Hayden might make: a video, post, thread). payload: {"title": "Short Working Title", "hook": "the one-line hook that makes it worth making", "format": "short"|"long"|"thread" — best guess}. Distinct from "note" (knowledge to keep) — an idea is something to potentially produce.
- "expense" — money spent (or received) to record in the ledger (e.g. "coffee 6.50", "paid the gym 89 dollars"). payload: {"amount": -6.5, "merchant": "...", "category": "...", "date": "YYYY-MM-DD or omit for today"} — amount NEGATIVE for spending, positive for money in; category exactly one of: ${MONEY_CATEGORIES.join(', ')} (best fit, or omit).
- "stash" — a LINK to keep for later: a product to restock or a page to revisit (e.g. "stash this face wash under skincare https://…"). ONLY when the capture contains an actual http(s) URL — with no URL it is a todo or note instead. payload: {"category": "Short Title Case group — reuse the user's word, e.g. Skincare", "name": "the product/page name", "url": "copied EXACTLY from the capture — never invent, complete, or fix a URL", "note": "optional short note, omit if none"}.
- "reminder" — something to be REMINDED of at a specific time ("remind me at 4pm to call the bank", "tomorrow morning remind me about the parcel"). ONLY when a time or day is stated or clearly implied — an action with no time is a todo. payload: {"text": "short imperative reminder text", "whenISO": "the moment to fire, as a full ISO 8601 local datetime like 2026-08-07T16:00:00"} — resolve relative times ("in 20 minutes", "tomorrow morning" ≈ 08:00, "tonight" ≈ 20:00) against the current date and time given below; the time must be in the FUTURE.

Also output:
- "title": a short label for the history list (≤ 8 words)
- "confidence": "high" ONLY when both the route and the payload extraction are unambiguous; otherwise "low"
- "reason": one short sentence explaining the routing (and, if confidence is low, what was ambiguous)

Rules: dictated text may have transcription errors — clean them. If the thought mixes several intents, pick the dominant one and set confidence "low". If it fits nothing well, use "note" with confidence "low". The current date and time is ${new Date().toString()}.

The captured thought:
"""
${text}
"""

Output ONLY a JSON object with exactly these keys: route, confidence, title, reason, payload. No markdown, no code fences, no commentary.`;
}

// Pure + exported for tests: coerces whatever the model produced into a safe,
// fully-typed decision (or throws if it's unusable).
export function normalizeDecision(parsed) {
  const route = ROUTES.includes(parsed.route) ? parsed.route : 'note';
  const confidence = parsed.confidence === 'high' ? 'high' : 'low';
  // A hard character cut is applied to PROSE here, and the result is STORED —
  // so a title clipped mid-word ("…new or actionable s") is baked into the
  // record and no amount of client-side care can recover it. His screenshot,
  // 4 Sep, was exactly this. Clamp on a word boundary, with an ellipsis that
  // says the title was cut. Existing records keep their old titles; only new
  // ones are written cleanly.
  const title = clampWords(parsed.title, 80) || 'Captured thought';
  const reason = String(parsed.reason || '').trim().slice(0, 300);
  const p = parsed.payload || {};
  let payload;
  if (route === 'shopping') {
    const items = (Array.isArray(p.items) ? p.items : [])
      .map((it) => ({
        name: String(it?.name || '').trim().slice(0, 80),
        category: SHOPPING_CATEGORIES.includes(it?.category) ? it.category : 'Household & Other',
      }))
      .filter((it) => it.name);
    if (!items.length) throw new Error('classifier returned no shopping items');
    payload = { items };
  } else if (route === 'food') {
    const slot = String(p.slot || '').trim().toLowerCase();
    if (slot) {
      if (!['preworkout', 'breakfast', 'lunch', 'dinner', 'snack', 'extra'].includes(slot)) throw new Error(`"${slot}" is not a rotation slot`);
      payload = { slot };
    } else {
      const m = p.macros || {};
      const name = String(p.name || '').trim().slice(0, 80);
      if (!name) throw new Error('classifier returned no food name');
      payload = {
        name,
        macros: { p: Number(m.p) || 0, c: Number(m.c) || 0, f: Number(m.f) || 0, kcal: Number(m.kcal) || 0 },
      };
    }
  } else if (route === 'todo') {
    // items may be plain strings (legacy) or {text, category} objects
    const items = (Array.isArray(p.items) ? p.items : [])
      .map((it) => {
        const text = String((it && typeof it === 'object' ? it.text : it) || '').trim().slice(0, 200);
        const category = it && typeof it === 'object' && TODO_CATEGORIES.includes(it.category) ? it.category : null;
        return text ? { text, category } : null;
      })
      .filter(Boolean);
    if (!items.length) throw new Error('classifier returned no to-do items');
    payload = { items };
  } else if (route === 'journal') {
    const text = String(p.text || '').trim();
    if (!text) throw new Error('classifier returned no journal text');
    // a capture is HIS words, lightly cleaned; captureForReview re-stamps
    // the ones Nova proposed in conversation as Nova's (journal.js, WHO WROTE IT)
    payload = { text, author: 'hayden' };
  } else if (route === 'idea') {
    const ideaTitle = String(p.title || title).trim().slice(0, 120);
    const hook = String(p.hook || '').trim().slice(0, 300);
    if (!ideaTitle || !hook) throw new Error('classifier returned an incomplete idea');
    payload = { title: ideaTitle, hook, format: IDEA_FORMATS.includes(p.format) ? p.format : 'short' };
  } else if (route === 'expense') {
    const amount = Math.round(Number(p.amount) * 100) / 100;
    const merchant = String(p.merchant || '').trim().slice(0, 120);
    if (!Number.isFinite(amount) || amount === 0) throw new Error('classifier returned no usable amount');
    if (!merchant) throw new Error('classifier returned no merchant');
    payload = {
      amount,
      merchant,
      category: MONEY_CATEGORIES.includes(p.category) ? p.category : undefined,
      date: /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? p.date : undefined,
    };
  } else if (route === 'stash') {
    const url = String(p.url || '').trim();
    const name = String(p.name || '').trim().slice(0, 120);
    const category = String(p.category || '').trim().slice(0, 60);
    if (!/^https?:\/\/\S+$/.test(url)) throw new Error('stash needs a real http(s) link in the capture');
    if (!name) throw new Error('classifier returned no name for the link');
    if (!category) throw new Error('classifier returned no category');
    payload = { category, name, url, note: String(p.note || '').trim().slice(0, 200) || undefined };
  } else if (route === 'reminder') {
    const text = String(p.text || '').trim().slice(0, 200);
    const when = new Date(String(p.whenISO || ''));
    if (!text) throw new Error('classifier returned no reminder text');
    if (Number.isNaN(when.getTime())) throw new Error('classifier returned no valid reminder time');
    payload = { text, whenISO: when.toISOString() };
  } else {
    const noteTitle = String(p.title || title).trim().slice(0, 120) || 'Captured Note';
    const body = String(p.body || '').trim();
    if (!body) throw new Error('classifier returned no note body');
    payload = { title: noteTitle, body };
  }
  return { route, confidence, title, reason, payload };
}

// "*" AS THE CAPTURE ITSELF (27 Oct 2026): the compact prompt lets the
// small model answer a note's body or a journal's text with "*", and code
// substitutes the trimmed capture. An EMPTY or missing body/text on those two
// routes counts as "*" too: in the 27 Oct through-lane eval the 4B chose
// journal and sent "" five times out of 40 where it meant "as written", and
// the capture is his own words, so filing it as written is what he asked
// for (the record stays on the rails, reviewable and undoable). Runs BEFORE
// normalizeDecision, which refuses an empty body, and applies to every
// decision whoever wrote it, so a compact prompt Claude answered on an
// escalation is handled the same way. Pure + exported for tests; a body
// that is any other text is left as the model wrote it.
export function fillStarPayload(decision, text) {
  if (!decision || typeof decision !== 'object') return decision;
  const clean = String(text || '').trim();
  if (!clean) return decision;
  const payload = decision.payload && typeof decision.payload === 'object' ? decision.payload : {};
  const star = (v) => v === '*' || v == null || (typeof v === 'string' && !v.trim());
  if (decision.route === 'note' && star(payload.body)) {
    return { ...decision, payload: { ...payload, body: clean } };
  }
  if (decision.route === 'journal' && star(payload.text)) {
    return { ...decision, payload: { ...payload, text: clean } };
  }
  return decision;
}

// Which prompt a classify call sends: the compact one when the lane resolves
// to this Mac (local first, or pinned), the full one for Claude. Decided once
// per call; exported for tests.
export function classifyPromptFor(text) {
  return buildPrompt(text, { compact: providerFor('inbox-classify') === 'local' });
}

// `onDone(err, decision, via)`: `via` is { provider, fallback }, who sorted it
// (Claude, or the model on this Mac: lib/textLane.js), kept on the record so
// the Inbox can say "sorted on this Mac"; plus `escalated` and
// `escalationReason` when this Mac could not answer and Claude did (27 Oct),
// so it can say "sorted by Claude · why" (textLane.js laneVia).
function classify(text, onDone) {
  // Off: the capture still exists on the rails, it just stops here carrying
  // the reason — visible in the Inbox and retryable once it is back on.
  // Never a silent auto-file, and never a guessed route.
  if (!laneEnabled('inbox-classify')) { onDone(laneOffError('inbox-classify')); return; }
  // The prompt is chosen before the run: if this Mac then cannot answer and
  // the runner escalates, Claude receives the compact prompt for that one
  // call. That is fine: fillStarPayload below handles "*" whoever answered.
  runTextLane('inbox-classify', classifyPromptFor(text), { json: true }).then((out) => {
    let decision;
    try {
      const body = (out.text || '').trim();
      const jsonMatch = firstBalancedObjectMatch(body);
      if (!jsonMatch) throw new Error(body.slice(0, 200) || 'no JSON in classifier response');
      decision = normalizeDecision(fillStarPayload(parseModelJson(jsonMatch[0]), text));
    } catch (e) {
      onDone(e);
      return;
    }
    onDone(null, decision, laneVia(out));
  }, (err) => onDone(err));
}

// The record fields that say who sorted a capture; none for a code sort.
// The escalation keys ride only when set, so an ordinary Claude sort writes
// the same two keys it always has.
const viaFields = (via) => (via ? {
  provider: via.provider,
  fallback: !!via.fallback,
  ...(via.model ? { model: via.model } : {}),
  ...(via.escalated === true ? { escalated: true, ...(via.escalationReason ? { escalationReason: via.escalationReason } : {}) } : {}),
} : {});

// Voice-conversation proposals: classify NOW and land as a pending record —
// never auto-files regardless of confidence, because a proposal spoken into
// a conversation deserves an explicit yes. Resolves once the record is
// pending so the caller can show the classified title as a confirm chip.
export async function captureForReview(vaultPath, { text, source = 'voice' }) {
  const clean = String(text || '').trim();
  if (!clean) throw new Error('nothing to file');
  let via = null;
  const decision = await new Promise((resolve, reject) => {
    classify(clean, (err, d, v) => { via = v || null; return err ? reject(err) : resolve(d); });
  });
  // The text is Nova's PROPOSE line (voiceActions.js), drafted by Nova from
  // the conversation: a journal entry it files is Nova's words, approved by
  // him, never something he wrote.
  if (decision.route === 'journal' && decision.payload) decision.payload.author = 'nova';
  const record = {
    id: randomUUID().slice(0, 8),
    text: clean,
    source,
    mode: 'review-all',
    status: 'pending',
    createdAt: new Date().toISOString(),
    decision,
    ...viaFields(via),
  };
  await createRecord(record);
  return record;
}

/* ------------------------- deterministic filing ------------------------- */

function sanitizeFilename(title) {
  const cleaned = title.replace(/[\\/:*?"<>|#^[\]]/g, '').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Captured Note').slice(0, 80);
}

async function ensureInboxNote(vaultPath, relPath, headline) {
  const full = path.join(vaultPath, relPath);
  if (existsSync(full)) return full;
  await mkdir(path.dirname(full), { recursive: true });
  const date = todayISO();
  const content = matter.stringify(`# ${headline}\n`, { type: 'raw', tags: ['inbox'], created: date, updated: date });
  await writeFile(full, content, 'utf8');
  return full;
}

// Files a normalized decision into the vault / data stores. Plain code only —
// returns { destination, undo } where undo carries exactly what is needed to
// revert this one filing later.
// A card he approved can say a concern is over. The Coach's learning on 1 Nov
// said so, in his words, and filed to What Works while the Injury Log stayed
// active, so Coach went on reading it before every answer.
const CLOSES_ON_FILE = new Set(['coach-learning', 'routine-edit', 'progression-tune']);

export async function fileDecision(vaultPath, decision, opts = {}) {
  const out = await fileRoute(vaultPath, decision, opts);
  // KEPT WITHOUT ASKING NEVER CLOSES AN INJURY (22 Dec 2026). A learning Nova
  // keeps in mind on its own (lib/inboxPolicy.js) passes closeConcerns:false:
  // closing an Injury Log entry is his decision, so only his own yes does it.
  if (opts.closeConcerns === false) return out;
  if (!CLOSES_ON_FILE.has(decision.route)) return out;
  const { closeFromCard } = await import('./concernClose.js');
  const p = decision.payload || {};
  const closed = await closeFromCard(vaultPath, [p.insight, p.reason, p.why, p.note, decision.reason]).catch(() => null);
  if (!closed) return out;
  return {
    ...out,
    destination: `${out.destination}; Injury Log — closed ${closed.area}`,
    undo: { ...out.undo, reopensInjuries: closed },
  };
}

async function fileRoute(vaultPath, decision, { source = 'inbox', recordId = null } = {}) {
  const { route, payload } = decision;
  const date = todayISO();

  // NOVA SHIPS HIS OWN CHANGE (27 Oct 2026): only ever reached from his yes
  // on a code-ship card (approveRecord). Code commits, pushes, waits for the
  // deploy, looks for it live and reloads; lib/codeShip.js records each step.
  if (route === 'code-ship') {
    const { shipRecord } = await import('./codeShip.js');
    const shipped = await shipRecord(payload.recordId);
    return { destination: shipped.destination, undo: shipped.undo, ok: shipped.ok };
  }

  // PROJECTS (29 Oct 2026, PROJECTS-PLAN §1, §4): a brief he approved, a stage
  // move or a settings change he ticked. The kernel does the work; every
  // writer refuses a linked project (Science Atlas, Wren, Nova).
  // …and a video watched FOR a project (phase 2): Projects/<Name>/Sources +
  // Raw only, through the kernel's contained writer; never the library.
  if (route === 'project-create' || route === 'project-stage' || route === 'project-settings' || route === 'project-watch-note' || route === 'project-answer') {
    const { fileProjectDecision } = await import('./novaProjects.js');
    return fileProjectDecision(vaultPath, route, payload);
  }

  if (route === 'shopping') {
    const added = await addItemsDirect(vaultPath, payload.items.map((it) => ({ ...it, source })));
    return {
      destination: `Shopping List — ${added.map((i) => i.name).join(', ')}`,
      undo: { route, ids: added.map((i) => i.id) },
    };
  }

  if (route === 'food') {
    if (payload.slot) {
      // "I ate dinner" marks the PLANNED dinner eaten — the same tap he'd
      // make in the app, with the meal's true macros, never an estimate
      const { loadRecipeData } = await import('./recipes.js');
      const { loadRotation, setSlotConsumed } = await import('./rotation.js');
      const { recipes } = await loadRecipeData(vaultPath);
      const rotation = await loadRotation(vaultPath, recipes);
      const meal = rotation.slots?.[payload.slot];
      if (!meal) throw new Error(`there's no ${payload.slot} in today's rotation to mark eaten`);
      if (meal.consumed) throw new Error(`${payload.slot} (${meal.name}) is already marked eaten today`);
      await setSlotConsumed(vaultPath, recipes, payload.slot, true);
      // the meal joins the food log like any other — so a past day can show it
      const { setRotationEntry } = await import('./foodLog.js');
      await setRotationEntry({ slot: payload.slot, name: meal.name, macros: meal.macros, recipeId: meal.id, consumed: true, batch: meal.batch || null }).catch(() => {});
      const { recordTodaySnapshot } = await import('./nutritionSnapshot.js');
      recordTodaySnapshot(vaultPath).catch(() => {});
      const m = meal.macros || {};
      const { withRunningTotal } = await import('./runningTotal.js');
      return {
        destination: await withRunningTotal(vaultPath, date, `Marked ${payload.slot} eaten — ${meal.name}${meal.variant ? ` (${meal.variant})` : ''} (${m.p}P · ${m.c}C · ${m.f}F · ${m.kcal} kcal)`, { label: true }),
        undo: { route, slot: payload.slot, mealName: meal.name },
      };
    }
    const day = await foodLog.addEntry({ name: payload.name, macros: payload.macros, items: Array.isArray(payload.items) ? payload.items : undefined });
    const entry = day.entries[day.entries.length - 1];
    const m = entry.macros;
    const { withRunningTotal } = await import('./runningTotal.js');
    return {
      destination: await withRunningTotal(vaultPath, day.date, `Food log — ${entry.name} (${m.p}P · ${m.c}C · ${m.f}F · ${m.kcal} kcal)`, { label: true }),
      undo: { route, date: day.date, entryId: entry.id },
    };
  }

  if (route === 'stash') {
    await addStashItem(vaultPath, payload);
    return {
      destination: `Stash — ${payload.name} → ${payload.category}`,
      undo: { route, raw: formatStashItem(payload) },
    };
  }

  if (route === 'preference') {
    // "Correct it once and it writes that down" — an explicit standing rule
    // every agent's context loads from here on. Undo removes the exact line.
    const { addStandingRule } = await import('./standing.js');
    const { raw, rule } = await addStandingRule(vaultPath, payload.rule, payload.source || 'voice');
    return {
      destination: `Standing Instructions — "${rule.slice(0, 60)}${rule.length > 60 ? '…' : ''}"`,
      undo: { route, raw },
    };
  }

  if (route === 'reminder') {
    const { createReminder } = await import('./reminders.js');
    const entry = await createReminder({ text: payload.text, whenISO: payload.whenISO });
    const whenLabel = new Date(entry.when).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
    return {
      destination: `Reminder — "${entry.text}" ${whenLabel}${entry.apple ? ` (also in Apple Reminders: ${entry.apple.list})` : ' (Nova nudge only — iCloud write did not land)'}`,
      undo: { route, reminderId: entry.id, text: entry.text },
    };
  }

  // Coach's remap — the exercise moves under the muscle it actually trains,
  // every past set with it; undo is the existing exercise-muscle-group kind
  if (route === 'exercise-remap') {
    const { setExerciseMuscleGroup } = await import('./exercises.js');
    const { exercise, before, prior } = await setExerciseMuscleGroup(vaultPath, payload.exerciseId, payload.muscleGroup,
      Array.isArray(payload.secondary) ? { secondary: payload.secondary } : {});
    return {
      destination: `Exercise library — ${exercise.name} filed under ${exercise.muscleGroup} (was ${before})${exercise.secondary?.length ? `, still training ${exercise.secondary.join(', ')} at ½` : ''}`,
      // `prior` is the entry as stored, so undo puts back exactly that (an
      // audited lift returns to its audited mapping, not to an override,
      // and the secondaries a re-file kept go with it)
      undo: { kind: 'exercise-muscle-group', exerciseId: payload.exerciseId, muscleGroup: before, ...(prior ? { prior } : {}) },
    };
  }

  // Coach's rename: the library's label only, the id (and so every set, best,
  // routine slot and clip) stays; undo puts the entry back as stored
  if (route === 'exercise-rename') {
    const { renameExercise } = await import('./exercises.js');
    const { exercise, before, prior, unchanged } = await renameExercise(vaultPath, payload.exerciseId, payload.newName);
    return {
      destination: unchanged ? `Exercise library — ${exercise.name} already had that name` : `Exercise library — ${before} is now ${exercise.name}; its history and routines stayed on it`,
      undo: { kind: 'exercise-rename', exerciseId: payload.exerciseId, before, ...(prior ? { prior } : {}) },
    };
  }

  // HIS YES TO AN AUDIT CARD (lib/exerciseAudit.js): the proposed mapping is
  // written onto the lift as his own, and its sets count from now on
  if (route === 'exercise-audit') {
    const { applyAudit } = await import('./exerciseAudit.js');
    return applyAudit(vaultPath, payload);
  }

  if (route === 'distill-apply') {
    const { applyDistillJob } = await import('./distill.js');
    const { applied } = await applyDistillJob(vaultPath, payload.jobId);
    return {
      destination: `Distilled into the graph — ${applied} file${applied === 1 ? '' : 's'} updated`,
      undo: { route, jobId: payload.jobId },
    };
  }

  if (route === 'profile') {
    // merge one interview's worth of About You into the profile page —
    // undo restores the ENTIRE prior profile, so a bad merge is one tap back
    const { getProfile, setProfile } = await import('./profile.js');
    const prior = await getProfile(vaultPath);
    const merged = {
      focus: payload.patch.focus ?? prior?.focus ?? '',
      priorities: payload.patch.priorities ?? prior?.priorities ?? [],
      bestSelf: payload.patch.bestSelf ?? prior?.bestSelf ?? '',
      notes: payload.patch.notes ?? prior?.notes ?? '',
    };
    await setProfile(vaultPath, merged);
    return {
      destination: `About You — ${payload.summary.slice(0, 120)}`,
      undo: { route, prior },
    };
  }

  if (route === 'agent-mode') {
    // an earned-autonomy proposal, applied deterministically on his yes;
    // undo restores the prior mode exactly
    const { AUTONOMY_TARGETS } = await import('./autonomyLedger.js');
    const target = AUTONOMY_TARGETS[payload.target];
    if (!target?.setMode) throw new Error(`"${payload.target}" is not a mode-changeable agent`);
    const prior = await target.getMode();
    await target.setMode(payload.to);
    return {
      destination: `${target.label} — mode ${prior} → ${payload.to}`,
      undo: { route, target: payload.target, prior },
    };
  }

  if (route === 'alert-tier') {
    // the pattern scout's demotion (lib/alerts.js), applied on his yes; undo
    // restores the exact prior tier (or none)
    const { setTierOverride } = await import('./alerts.js');
    const prior = await setTierOverride(payload.kind, payload.to);
    return {
      destination: `Alerts — ${payload.kind} now goes out as ${payload.to}`,
      undo: { route, kind: payload.kind, prior },
    };
  }

  if (route === 'skill-backlog') {
    // pattern scout → the registry's Backlog section; undo removes the line
    const { addBacklogItem } = await import('./skills.js');
    const { line } = await addBacklogItem(vaultPath, payload.text);
    return {
      destination: `Nova Skills — Backlog: ${payload.text}`,
      undo: { route, line },
    };
  }

  if (route === 'progression-tune') {
    // Coach feedback made durable: tune the progression engine for one
    // exercise. Undo restores the exact prior tune (or clears it).
    const { setTune } = await import('./progressionTunes.js');
    const { tune, prior } = await setTune(vaultPath, {
      exerciseId: payload.exerciseId,
      name: payload.exerciseName,
      stepKg: payload.stepKg,
      repStep: payload.repStep,
      hold: payload.hold,
      focus: payload.focus,
      model: payload.model,
      note: payload.reason,
    });
    const bits = [tune.hold ? 'progressions on hold' : null, tune.stepKg != null ? `weight step ${tune.stepKg}kg` : null, tune.repStep != null ? `rep step +${tune.repStep}` : null, tune.focus ? `focus: ${tune.focus}` : null].filter(Boolean);
    return {
      destination: `Progression Tuning — ${tune.name}: ${bits.join(', ')}`,
      undo: { route, exerciseId: tune.exerciseId, name: tune.name, prior },
    };
  }

  if (route === 'exercise-resource') {
    // A Coach-curated form clip/diagram, filed onto the exercise. Undo
    // restores the exact prior knowledge fields.
    const { loadExerciseLibrary, setExerciseKnowledge } = await import('./exercises.js');
    const { exercises } = await loadExerciseLibrary(vaultPath);
    const prior = exercises.find((e) => e.id === payload.exerciseId);
    if (!prior) throw new Error(`exercise ${payload.exerciseId} no longer exists`);
    const priorKnowledge = { cues: prior.cues || null, resourceUrl: prior.resourceUrl || null };
    await setExerciseKnowledge(vaultPath, payload.exerciseId, {
      resourceUrl: payload.url,
      ...(payload.cues ? { cues: payload.cues } : {}),
    });
    return {
      destination: `Exercise Library — ${payload.exerciseName}: form resource filed`,
      undo: { route, exerciseId: payload.exerciseId, name: payload.exerciseName, prior: priorKnowledge },
    };
  }

  if (route === 'coach-learning') {
    // one approved fact into the client file — undo removes the exact line
    const { appendLearning } = await import('./coachKnowledge.js');
    const { line, kind } = await appendLearning(vaultPath, payload);
    return {
      destination: `What Works For Hayden — ${kind}: ${payload.insight.slice(0, 50)}`,
      undo: { route, line },
    };
  }

  if (route === 'training-block') {
    const { setBlock, getBlock } = await import('./trainingBlocks.js');
    const prior = await getBlock(vaultPath).catch(() => null);
    const b = await setBlock(vaultPath, payload);
    return {
      destination: `Training Block — ${b.phase}, ${b.lengthWeeks}w from ${b.startedAt}`,
      undo: { route, prior: prior ? { phase: prior.phase, startedAt: prior.startedAt, lengthWeeks: prior.lengthWeeks, deloadLastWeek: prior.deloadLastWeek, note: prior.note } : null },
    };
  }

  if (route === 'injury-log') {
    // Pain mentioned in the Coach chat, made durable — the log every
    // prescription checks. Undo removes the entry.
    const { addInjury } = await import('./injuryLog.js');
    const entry = await addInjury(vaultPath, { area: payload.area, note: payload.note, severity: payload.severity });
    return {
      destination: `Injury Log — ${entry.area} (${entry.severity})`,
      undo: { route, injuryId: entry.id, area: entry.area },
    };
  }

  if (route === 'goal-target' && payload.settings) {
    // what his goal trains (his goal line, a muscle's own range, his goal
    // muscles), set on his yes; undo puts each field back as it stood
    const { setGoalSettings } = await import('./fitnessGoals.js');
    const { prior } = await setGoalSettings(vaultPath, payload.settings);
    return {
      destination: `Fitness Goals — ${Object.keys(payload.settings).join(', ')} updated`,
      undo: { route, settings: true, prior },
    };
  }

  if (route === 'goal-target' && (payload.action === 'target-date' || payload.action === 'target-remove')) {
    // a target past its date, answered on Your program (mockup 145): kept
    // with a new date, or removed. Undo puts the target back as it stood.
    const { changeGoalTarget } = await import('./fitnessGoals.js');
    const remove = payload.action === 'target-remove';
    const { prior } = await changeGoalTarget(vaultPath, payload.targetId, remove ? null : { by: payload.by });
    return {
      destination: remove ? `Fitness Goals — removed the ${prior.target.metric} target` : `Fitness Goals — ${prior.target.metric} now runs to ${payload.by}`,
      undo: { route, target: true, prior },
    };
  }

  if (route === 'goal-target') {
    // A measurable target proposed by the Coach. Undo removes it.
    const { addGoalTarget } = await import('./fitnessGoals.js');
    const target = await addGoalTarget(vaultPath, payload);
    return {
      destination: `Fitness Goals — target: ${target.metric} ${target.value}${target.unit || ''}${target.by ? ` by ${target.by}` : ''}`,
      undo: { route, targetId: target.id, metric: target.metric },
    };
  }

  if (route === 'routine-edit') {
    // A Coach-proposed program change, applied deterministically on approve.
    // Undo restores the routine's EXACT prior exercise list.
    const { loadExerciseLibrary, addCustomExercise } = await import('./exercises.js');
    const { loadRoutines, updateRoutine, updateRoutines } = await import('./workouts.js');
    let { exercises } = await loadExerciseLibrary(vaultPath);
    const { routines } = await loadRoutines(vaultPath, exercises);
    const { NEW_ROUTINE_PREFIX } = await import('./coach.js');
    const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    // A NEW ROUTINE (27 Sep): Coach's `create`. Empty; the cards after it fill
    // it. Undo deletes it only while it is still empty.
    if (payload.action === 'create') {
      if (routines.some((r) => sameName(r.name, payload.routineName))) throw new Error(`a routine called "${payload.routineName}" already exists`);
      const { createRoutine } = await import('./workouts.js');
      const made = await createRoutine(vaultPath, exercises, String(payload.routineName).trim(), []);
      return {
        destination: `Train — created a new routine, ${made.name}`,
        undo: { route, action: 'create', routineId: made.id, routineName: made.name },
      };
    }
    // a card aimed at a routine created in the same reply carries a
    // placeholder id; the routine is found by its name once it exists
    const resolve = (id, name) => routines.find((r) => r.id === id)
      || (String(id || '').startsWith(NEW_ROUTINE_PREFIX) ? routines.find((r) => sameName(r.name, name)) : null);
    const routine = resolve(payload.routineId, payload.routineName);
    if (!routine) {
      throw new Error(String(payload.routineId || '').startsWith(NEW_ROUTINE_PREFIX)
        ? `${payload.routineName} hasn't been created yet — say yes to the card that creates it first`
        : `routine "${payload.routineName}" no longer exists`);
    }
    const entriesOf = (r) => r.exercises.map((e) => ({
      exerciseId: e.exerciseId, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh,
      ...(e.dropSets ? { dropSets: e.dropSets } : {}),
      ...(e.note ? { note: e.note } : {}),
    }));
    // a card's dropSets (n: the last n sets are drops, 0: straight sets), else
    // what the entry already had, always held below the set count
    const withDrops = (entry) => {
      const sets = entry.targetSets;
      const d = payload.dropSets != null ? payload.dropSets : entry.dropSets || 0;
      const { dropSets: _old, ...rest } = entry;
      return d >= 1 && d <= sets - 1 ? { ...rest, dropSets: d } : rest;
    };
    const priorEntries = entriesOf(routine);
    // WHERE SOMETHING LANDS, from the list as it is NOW: his own edits since
    // the card was raised can shift numbers, so a card that says "after the
    // incline bench" follows the incline bench, not the old number.
    const landing = (list) => {
      if (payload.afterName) {
        const i = list.findIndex((e) => (exercises.find((x) => x.id === e.exerciseId)?.name || '').toLowerCase() === String(payload.afterName).toLowerCase());
        if (i >= 0) return i + 1;
      }
      if (payload.position === 1) return 0;
      return Number.isInteger(payload.position) ? Math.min(Math.max(0, payload.position - 1), list.length) : list.length;
    };
    // Coach PUT this exercise here — the plan says so until he undoes it (his
    // ask: a change Coach made is visible in his plan), and the program review
    // will not offer to cut it the same afternoon
    const mark = async (routineId, exerciseId) => {
      try {
        const { addMarker } = await import('./coachPlan.js');
        await addMarker(routineId, exerciseId, { why: String(payload.reason || '').slice(0, 200) || null });
        return [`${routineId}:${exerciseId}`];
      } catch { return []; }
    };

    // ONE CARD, TWO ROUTINES, ONE WRITE (see updateRoutines). Undo carries
    // both prior lists.
    if (payload.action === 'move') {
      const from = resolve(payload.fromRoutineId, payload.fromRoutineName);
      if (!from) throw new Error(`routine "${payload.fromRoutineName}" no longer exists`);
      const fromPrior = entriesOf(from);
      const moving = fromPrior.find((e) => e.exerciseId === payload.removeExerciseId);
      if (!moving) throw new Error(`${payload.removeName} is no longer in ${from.name}`);
      if (priorEntries.some((e) => e.exerciseId === payload.removeExerciseId)) throw new Error(`${payload.removeName} is already in ${routine.name}`);
      const nextFrom = fromPrior.filter((e) => e !== moving);
      if (!nextFrom.length) throw new Error(`that would leave ${from.name} empty`);
      const arriving = {
        exerciseId: moving.exerciseId,
        targetSets: payload.targetSets || moving.targetSets,
        targetRepsLow: payload.targetRepsLow || moving.targetRepsLow,
        targetRepsHigh: payload.targetRepsHigh || moving.targetRepsHigh,
        ...(moving.dropSets ? { dropSets: moving.dropSets } : {}),
        ...(moving.note ? { note: moving.note } : {}),
      };
      const nextTo = [...priorEntries];
      const at = landing(nextTo);
      nextTo.splice(at, 0, arriving);
      await updateRoutines(vaultPath, exercises, [
        { routineId: from.id, exercises: nextFrom },
        { routineId: routine.id, exercises: nextTo },
      ]);
      const markerKeys = await mark(routine.id, moving.exerciseId);
      return {
        destination: `Train — moved ${payload.removeName} from ${from.name} to ${routine.name}, number ${at + 1}`,
        undo: {
          route, routineId: routine.id, routineName: routine.name, priorEntries,
          routines: [
            { routineId: from.id, routineName: from.name, priorEntries: fromPrior },
            { routineId: routine.id, routineName: routine.name, priorEntries },
          ],
          markerKeys,
        },
      };
    }
    let addId = payload.addExerciseId;
    if ((payload.action === 'swap' || payload.action === 'add') && !addId) {
      const removed = routine.exercises.find((e) => e.exerciseId === payload.removeExerciseId);
      const created = await addCustomExercise(vaultPath, payload.addName,
        payload.muscleGroup || removed?.muscleGroup || 'Other',
        payload.trackingType || removed?.trackingType || 'weight_reps');
      addId = created.id;
      // a lift new to the library is unaudited until he approves a mapping
      await (await import('./exerciseAudit.js')).ensureAuditCards(vaultPath, { ids: [addId], source: 'coach' }).catch(() => {});
      ({ exercises } = await loadExerciseLibrary(vaultPath));
    }
    const entryFor = (base) => withDrops({
      exerciseId: addId,
      targetSets: payload.targetSets || base?.targetSets || 3,
      targetRepsLow: payload.targetRepsLow || base?.targetRepsLow || 8,
      targetRepsHigh: payload.targetRepsHigh || base?.targetRepsHigh || 10,
      ...(base?.dropSets && payload.dropSets == null ? { dropSets: base.dropSets } : {}),
    });
    let next;
    if (payload.action === 'reorder') {
      const moving = priorEntries.find((e) => e.exerciseId === payload.removeExerciseId);
      if (!moving) throw new Error(`${payload.removeName} is no longer in ${routine.name}`);
      next = priorEntries.filter((e) => e !== moving);
      next.splice(Math.min(Math.max(0, payload.position - 1), next.length), 0, moving);
    } else if (payload.action === 'swap') {
      next = priorEntries.map((e) => (e.exerciseId === payload.removeExerciseId ? entryFor(e) : e));
    } else if (payload.action === 'add') {
      if (priorEntries.some((e) => e.exerciseId === addId)) throw new Error(`${payload.addName} is already in ${routine.name}`);
      next = [...priorEntries];
      next.splice(landing(next), 0, entryFor(null));
    } else if (payload.action === 'remove') {
      next = priorEntries.filter((e) => e.exerciseId !== payload.removeExerciseId);
      if (!next.length) throw new Error('that would leave the routine empty — remove the routine itself from Train instead');
    } else { // targets
      next = priorEntries.map((e) => (e.exerciseId === payload.removeExerciseId
        ? withDrops({ ...e, targetSets: payload.targetSets || e.targetSets, targetRepsLow: payload.targetRepsLow || e.targetRepsLow, targetRepsHigh: payload.targetRepsHigh || e.targetRepsHigh })
        : e));
    }
    await updateRoutine(vaultPath, exercises, routine.id, { exercises: next });
    const markerKeys = payload.action === 'add' || payload.action === 'swap' ? await mark(routine.id, addId) : [];
    const addedAt = payload.action === 'add' ? next.findIndex((e) => e.exerciseId === addId) + 1 : null;
    const what = payload.action === 'reorder' ? `moved ${payload.removeName} to number ${payload.position}`
      : payload.action === 'swap' ? `swapped ${payload.removeName} → ${payload.addName}`
      : payload.action === 'add' ? `added ${payload.addName}${addedAt ? `, number ${addedAt},` : ''}`
      : payload.action === 'remove' ? `removed ${payload.removeName}`
      : `retargeted ${payload.removeName}`;
    return {
      destination: `Train — ${what} in ${routine.name}`,
      undo: { route, routineId: routine.id, routineName: routine.name, priorEntries, ...(markerKeys.length ? { markerKeys } : {}) },
    };
  }

  if (route === 'schedule-edit') {
    // A Coach-proposed change to which routine falls on one weekday. Undo
    // puts back whatever the day held at the moment he approved.
    const { loadExerciseLibrary } = await import('./exercises.js');
    const { loadRoutines, setScheduleDay } = await import('./workouts.js');
    const { exercises } = await loadExerciseLibrary(vaultPath);
    const { schedule } = await loadRoutines(vaultPath, exercises);
    const priorId = schedule?.[payload.day] || null;
    // a day given to a routine created in the same reply: find it by name
    let dayRoutineId = payload.routineId || null;
    const { NEW_ROUTINE_PREFIX: NEW_PREFIX } = await import('./coach.js');
    if (String(dayRoutineId || '').startsWith(NEW_PREFIX)) {
      const { routines: now } = await loadRoutines(vaultPath, exercises);
      const r = now.find((x) => x.name.trim().toLowerCase() === String(payload.routineName || '').trim().toLowerCase());
      if (!r) throw new Error(`${payload.routineName} hasn't been created yet — say yes to the card that creates it first`);
      dayRoutineId = r.id;
    }
    await setScheduleDay(vaultPath, exercises, payload.day, dayRoutineId);
    const Day = payload.day.charAt(0).toUpperCase() + payload.day.slice(1);
    return {
      destination: `Train schedule — ${Day} is now ${payload.routineName}`,
      undo: { route, day: payload.day, priorId, dayLabel: Day, priorName: payload.beforeName },
    };
  }

  if (route === 'meal-plan') {
    // A MEAL CHANGE from Coach or Chef (22 Dec 2026): what one slot holds, for
    // every day or one kind of day. Undo puts back exactly what the slot held.
    const { loadRecipeData } = await import('./recipes.js');
    const { applyMealChanges } = await import('./rotation.js');
    const { recipes } = await loadRecipeData(vaultPath);
    const { prior } = await applyMealChanges(vaultPath, recipes, payload.changes || []);
    const what = (payload.changes || []).map((c) => {
      const when = c.days && c.days !== 'every' ? ` on ${c.days} days` : '';
      return c.op === 'skip' ? `${c.slotLabel} is left out${when} now` : `${c.slotLabel} is ${c.name} now${when}${c.was ? `, it was ${c.was}` : ''}`;
    }).join('; ');
    return { destination: `Your meals: ${what}`, undo: { route, prior } };
  }

  if (route === 'train-today') {
    // ONE DAY'S SESSION, never the routine (lib/trainToday.js). A lift swapped
    // or added in carries his last real sets for it, the same prefill a lift
    // added mid-session gets, so it never arrives as 0 kg.
    const { setTrainToday, changePhrase } = await import('./trainToday.js');
    const { buildPrefill } = await import('./sessionPrefill.js');
    const changes = [];
    for (const c of payload.changes || []) {
      let prefill = null;
      if (c.toExerciseId) {
        try {
          const p = await buildPrefill(vaultPath, c.toExerciseId);
          prefill = { sets: (p.sets || []).map((x) => ({ weight: x.weight, reps: x.reps })), last: p.last || null };
        } catch { prefill = null; }
      }
      changes.push(prefill ? { ...c, prefill } : c);
    }
    const prior = await setTrainToday({ routineId: payload.routineId, routineName: payload.routineName, changes, note: payload.note || null });
    return {
      destination: `Today only, ${payload.routineName}: ${changes.map(changePhrase).join('; ')}. Your next ${payload.routineName} is as written.`,
      undo: { route, prior },
    };
  }

  if (route === 'rotation-variant') {
    // A today-variant for one rotation slot (or clearing one), applied on
    // approve. The stored recipe never changes; undo restores the slot's
    // exact prior override.
    const { loadRecipeData } = await import('./recipes.js');
    const { loadRotation, setSlotVariant } = await import('./rotation.js');
    const { recipes } = await loadRecipeData(vaultPath);
    const before = await loadRotation(vaultPath, recipes);
    const slotBefore = before.slots?.[payload.slot];
    if (!slotBefore) throw new Error(`the ${payload.slot} slot has no recipe today`);
    const priorAltId = slotBefore.variantId || null;
    await setSlotVariant(vaultPath, recipes, payload.slot, payload.altId || null);
    const what = payload.altId
      ? `${payload.slot} → ${slotBefore.name} (${payload.variantLabel})`
      : `${payload.slot} back to ${slotBefore.name} as written`;
    return {
      destination: `Rotation — today only: ${what}`,
      undo: { route, slot: payload.slot, priorAltId, recipeName: slotBefore.name },
    };
  }

  if (route === 'browse-commit') {
    // His yes on a browser run that stopped in front of a control: resume
    // that session and press exactly it. There is no undo for a press, and
    // the record's reason said so before he tapped.
    const { pressPending } = await import('./browse.js');
    const { press } = await pressPending(payload);
    return {
      destination: `Browser — pressing "${press}" (the outcome lands on this record)`,
      undo: null,
    };
  }

  if (route === 'form') {
    // A form check he approved (lib/formCheck.js). The body is the SAME text
    // the record showed him — he approves the words that get written, not a
    // summary of them. Filed under the lift, not in the inbox pile, because
    // this is reference he will come back to before the next session.
    const rel = `Wiki/Health/Form Checks/${sanitizeFilename(`${payload.date} ${payload.exerciseName}`)}.md`;
    let relPath = rel;
    if (existsSync(path.join(vaultPath, relPath))) relPath = rel.replace(/\.md$/, ` ${Date.now() % 10000}.md`);
    const full = path.join(vaultPath, relPath);
    await mkdir(path.dirname(full), { recursive: true });
    const content = matter.stringify(`${payload.body}\n`, {
      type: 'form-check',
      exercise: payload.exerciseName,
      exerciseId: payload.exerciseId || null,
      ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
      tags: ['form-check', 'training'],
      created: payload.date,
      updated: payload.date,
    });
    await writeFile(full, content, 'utf8');
    const hash = createHash('sha256').update(content).digest('hex');
    return {
      destination: `Form Checks — ${payload.exerciseName} (${payload.date})`,
      undo: { route: 'note', relPath, hash }, // the same hash-checked delete notes use
    };
  }

  if (route === 'profile-section') {
    // ABOUT YOU (26 Oct 2026): one section of Wiki/Profile.md, rewritten by
    // code (lib/profile.js setSection) from a fact he said or a section he
    // edited. The whole prior page rides the undo, so Undo puts back exactly
    // the file he had.
    const { setSection, PROFILE_SECTIONS } = await import('./profile.js');
    const spec = PROFILE_SECTIONS.find((s) => s.key === payload.key);
    if (!spec) throw new Error(`there is no "${payload.key}" section on the profile page`);
    const { prior } = await setSection(vaultPath, payload.key, payload.text, {
      confirm: !!payload.confirm, append: !!payload.append, said: payload.said || null, keepDraft: !!payload.keepDraft,
    });
    return {
      destination: `About you — ${spec.title}`,
      undo: { route, priorText: prior },
    };
  }

  // A LINE OR TWO OF HIS TASTE (lib/tasteCapture.js), under Taste on the same page.
  // Its undo takes out those lines and nothing written since.
  if (route === 'taste') {
    const { addTaste } = await import('./tasteCapture.js');
    return { destination: 'About you — Taste', undo: { route, raws: await addTaste(vaultPath, payload.text) } };
  }

  // A PLAYBOOK, learned from videos and podcasts (lib/playbookLearn.js): his
  // yes writes Wiki/Playbooks/<Topic>.md (or extends the page that is there,
  // keeping its sources and his edits). Undo restores or removes it.
  if (route === 'playbook') {
    const { writePlaybookPage } = await import('./playbooks.js');
    const written = await writePlaybookPage(vaultPath, payload.playbook);
    return {
      destination: written.relPath,
      undo: { route, relPath: written.relPath, hash: written.hash, ...(written.created ? {} : { prior: written.prior }) },
    };
  }

  if (route === 'earned-off') {
    const { readEarnedState, writeEarnedState } = await import('./earnedCalories.js');
    const prior = await readEarnedState();
    await writeEarnedState({ ...prior, on: false });
    return { destination: 'Earned calories are off; your target stays at its plain number', undo: { route, prior } };
  }

  if (route === 'paused-deficit') {
    // A PAUSED DEFICIT (lib/pausedDeficit.js): the amount is recomputed from his
    // Intake here, never taken from the card's payload.
    const pd = await import('./pausedDeficit.js');
    const { getProfile } = await import('./profile.js');
    const { localDateISO } = await import('./localDate.js');
    const deficit = pd.deficitFromIntake((await getProfile(vaultPath).catch(() => null))?.intake);
    if (!deficit) throw new Error('there is no deficit to pause: your Intake is not a cut');
    const prior = await pd.readPausedState();
    const next = pd.startedState({ today: localDateISO(), deficitKcal: deficit });
    await pd.writePausedState(next);
    return { destination: `Deficit paused until recovery clears, at most ${next.until}: today's target is ${deficit} kcal higher`, undo: { route, prior } };
  }

  if (route === 'intake') {
    // THE INTAKE's yes (lib/intake.js): code recomputes the plan from the
    // facts he answered — never trusting a number that rode in the payload —
    // then writes the targets every reader already uses, and the facts to
    // his profile page. Both priors ride the undo.
    const { compute } = await import('./intake.js');
    const { setTargets } = await import('./recipes.js');
    const { setIntake } = await import('./profile.js');
    const { localDateISO } = await import('./localDate.js');
    const on = localDateISO();
    const facts = { ...(payload.facts || {}) };
    // a body fat is true of the weight and the day it was read (lib/intake.js)
    if (facts.bodyFatPct != null) {
      facts.bodyFatOn ??= on;
      facts.bodyFatKg ??= (await (await import('./bodyComp.js')).weightNear(facts.bodyFatOn)) ?? facts.weightKg;
    }
    const plan = compute(facts);
    const t = await setTargets(vaultPath, { proteinFloorG: plan.proteinG, targetKcal: plan.targetKcal, weightKg: facts.weightKg, heightCm: facts.heightCm });
    // the goals page holds the same two numbers (and wins on the goal board),
    // so it follows the Intake's yes rather than shadowing it
    const { setGoalTargets } = await import('./fitnessGoals.js');
    const g = await setGoalTargets(vaultPath, { kcalTarget: plan.targetKcal, proteinTarget: plan.proteinG }).catch(() => ({ prior: null }));
    const p = await setIntake(vaultPath, { on, facts, plan: { bmr: plan.bmr, bmrFormula: plan.bmrFormula, leanKg: plan.leanKg, formulaTdee: plan.formulaTdee, tdeeAdjust: plan.tdeeAdjust, tdee: plan.tdee, targetKcal: plan.targetKcal, proteinG: plan.proteinG, fatG: plan.fatG, carbsG: plan.carbsG, waterL: plan.waterL } });
    return {
      destination: `Your numbers — ${plan.targetKcal} kcal, ${plan.proteinG} g protein (the recipe collection and your profile page)`,
      undo: { route, priorTargets: t.prior, priorIntake: p.prior, priorGoalTargets: g.prior },
    };
  }

  if (route === 'act') {
    // A verb from the registry (lib/verbs.js) that needed his yes — the
    // shopping-list clear, and anything the model marks confirm-first.
    // The verb runs here, on approve, and hands back its own undo.
    // `recordId`: the card his yes files, so a verb that keeps its own
    // record of the act (leader.try) points at that card's one Undo
    const { execute } = await import('./verbs.js');
    const out = await execute(vaultPath, payload, recordId ? { recordId } : {});
    // a job his yes started comes back to the conversation when it lands, as
    // one started at once does (lib/followThrough.js, 1 Jan 2027)
    const { jobRef, promiseIfRunning } = await import('./followThrough.js');
    const ref = jobRef(out.undo);
    if (ref && ref.id !== recordId) {
      const job = { lane: ref.lane, ask: payload?.args?.question || null, what: out.undo.what || null, verb: payload?.verb || null, door: 'voice' };
      promiseIfRunning(ref.id, job).catch(() => {});
    }
    return { destination: out.destination, undo: out.undo ? { route, ...out.undo } : null };
  }

  if (route === 'calendar') {
    // Only reached on the user's explicit approval. Writes to iCloud here.
    const action = payload.action || 'create';
    if (action === 'create') {
      const created = await createEvent(payload);
      return {
        destination: `Calendar — added ${payload.title} (${created.calendarName})`,
        undo: { route, action: 'create', objectUrl: created.objectUrl, etag: created.etag },
      };
    }
    if (action === 'move') {
      // a repeating event moves ONE occurrence via an override; a one-off
      // rewrites its own times (payload.occurrence marks which)
      if (payload.occurrence) {
        await moveOccurrence({ objectUrl: payload.objectUrl, etag: payload.etag, raw: payload.oldRaw, occurrenceStartISO: payload.occurrence, newStart: payload.newStart, newEnd: payload.newEnd });
      } else {
        await moveEvent({ objectUrl: payload.objectUrl, etag: payload.etag, raw: payload.oldRaw, newStart: payload.newStart, newEnd: payload.newEnd });
      }
      return {
        destination: `Calendar — moved ${payload.label}`,
        undo: { route, action: 'move', objectUrl: payload.objectUrl, oldRaw: payload.oldRaw },
      };
    }
    if (action === 'delete') {
      await deleteEventAt({ objectUrl: payload.objectUrl, etag: payload.etag });
      return {
        destination: `Calendar — cancelled ${payload.label}`,
        undo: { route, action: 'delete', objectUrl: payload.objectUrl, raw: payload.raw },
      };
    }
    throw new Error('unknown calendar action');
  }

  if (route === 'plan-note') {
    // a drafted plan page (Wiki/Plans/…) — create or overwrite-with-backup;
    // undo restores what was there before (or deletes a fresh file)
    const full = path.join(vaultPath, payload.relPath);
    const existed = existsSync(full);
    const prior = existed ? await readFile(full, 'utf8') : null;
    if (existed) await backupFile(full);
    await mkdir(path.dirname(full), { recursive: true });
    const fm = `---\ntype: plan\ntags: [plan]\ncreated: ${date}\nupdated: ${date}\n---\n\n`;
    await writeFile(full, fm + payload.text + '\n', 'utf8');
    return {
      destination: `Plans — ${payload.title}`,
      undo: { route, relPath: payload.relPath, prior },
    };
  }

  if (route === 'recipe') {
    const recipe = await addRecipe(vaultPath, {
      name: payload.name,
      category: payload.category || 'ROTATION / SWAP MEALS',
      makes: payload.makes || null,
      // null = filed with its macros NOT SET (a reel that gave none; never a
      // guess) — recipes.js writes the pending line for him to fill in
      macros: payload.macros ?? null,
      ingredients: payload.ingredients || [],
      method: payload.method || [],
      description: payload.description || null,
      // the recipe page's facts (a reel's servings, stated times, the reel
      // itself); recipes.js drops any value it cannot use rather than fail
      servings: payload.servings ?? null,
      prepMin: payload.prepMin ?? null,
      cookMin: payload.cookMin ?? null,
      source: payload.source || null,
    });
    if (!recipe) throw new Error('recipe could not be added');
    // the reel's thumbnail becomes its photo, AFTER the recipe is in the
    // file; a failed download never fails the recipe
    let photoHash = null;
    if (payload.photoFile || payload.photoUrl) {
      const { saveRecipePhotoFromUrl } = await import('./recipeFromVideo.js');
      // the kept food frame first (7 Oct); the reel's cover if it was not picked or is gone
      photoHash = (payload.photoFile && await saveRecipePhotoFromUrl(vaultPath, recipe.id, payload.photoFile))
        || (payload.photoUrl ? await saveRecipePhotoFromUrl(vaultPath, recipe.id, payload.photoUrl) : null);
    }
    return {
      destination: `Recipe bank — ${recipe.name}${recipe.macros ? '' : ' (macros not set yet)'}${photoHash ? ' · with its photo' : ''}`,
      undo: { route, recipeId: recipe.id, ...(photoHash ? { photoHash } : {}) },
    };
  }

  if (route === 'journal') {
    // category separates personal reflections from training receipts and
    // system briefs; label carries provenance ("Daily review reflection")
    // author: every writer stamps who wrote the words. An unlabelled decision
    // with none is a capture classified before the stamp existed (11 Oct
    // 2026), so his; a labelled one is resolved from its label by journal.js.
    const saved = await journal.addEntry(vaultPath, {
      text: payload.text,
      author: payload.author || (payload.label || payload.linkedTitle ? undefined : 'hayden'),
      category: payload.category,
      label: payload.label,
      linkedTitle: payload.linkedTitle,
    });
    return {
      destination: `Journal — ${saved.date} ${saved.time}${saved.category !== 'personal' ? ` (${saved.category})` : ''}`,
      undo: { route, date: saved.date, time: saved.time, text: saved.text },
    };
  }

  if (route === 'todo') {
    // format + lock come from the shared todoLine contract
    const { formatTodoLine, withTodoLock } = await import('./todoLine.js');
    return withTodoLock(async () => {
      const full = await ensureInboxNote(vaultPath, TODO_REL, 'To-Do');
      await backupFile(full);
      const raw = await readFile(full, 'utf8');
      // items are {text, category} (or legacy strings); missing categories
      // fall back to the deterministic keyword guess
      const entries = payload.items.map((it) => (typeof it === 'string' ? { text: it, category: null } : it));
      const lines = entries.map((it) => formatTodoLine({ text: it.text, added: date, category: it.category || guessTodoCategory(it.text) }));
      const updated = raw.replace(/\s*$/, '\n') + lines.join('\n') + '\n';
      await writeFile(full, updated, 'utf8');
      queueTodoistSync(vaultPath); // mirror to Todoist shortly (no-op when unconfigured)
      return {
        destination: `To-Do — ${entries.map((it) => it.text).join('; ')}`,
        undo: { route, relPath: TODO_REL, lines },
      };
    });
  }

  if (route === 'expense') {
    const [added] = await addTransactions([payload], source === 'inbox' ? 'capture' : source);
    if (!added) {
      // the exact same day+amount+merchant is already in the ledger
      return { destination: 'Ledger — already recorded (duplicate, nothing added)', undo: { route, ids: [] } };
    }
    const sign = added.amount < 0 ? `-$${Math.abs(added.amount).toFixed(2)}` : `+$${added.amount.toFixed(2)}`;
    return {
      destination: `Ledger — ${added.merchant} ${sign} (${added.category})`,
      undo: { route, ids: [added.id] },
    };
  }

  if (route === 'money-import') {
    // a statement photo's lines say so (the Money page's "receipt scans")
    const added = await addTransactions(payload.transactions, payload.source === 'scan' ? 'scan' : 'import');
    if (payload.file) await archiveImportFile(vaultPath, payload.file).catch(() => {});
    const spend = Math.round(added.filter((t) => t.amount < 0).reduce((s, t) => s - t.amount, 0));
    return {
      destination: added.length
        ? `Ledger — ${added.length} transaction${added.length === 1 ? '' : 's'} imported (~$${spend} spend)`
        : 'Ledger — all already recorded (duplicates, nothing added)',
      undo: { route, ids: added.map((t) => t.id) },
    };
  }

  if (route === 'idea') {
    // Studio seed: its own page under Wiki/Studio/Ideas with a status
    // pipeline the board reads (seed → outlining → scripting → shipped)
    const base = sanitizeFilename(payload.title);
    let relPath = `${IDEAS_DIR_REL}/${base}.md`;
    if (existsSync(path.join(vaultPath, relPath))) {
      relPath = `${IDEAS_DIR_REL}/${base} ${Date.now() % 10000}.md`;
    }
    const full = path.join(vaultPath, relPath);
    await mkdir(path.dirname(full), { recursive: true });
    const content = matter.stringify(`# ${payload.title}\n\n**Hook:** ${payload.hook}\n`, {
      type: 'idea',
      status: 'seed',
      format: payload.format,
      created: date,
      updated: date,
    });
    await writeFile(full, content, 'utf8');
    const hash = createHash('sha256').update(content).digest('hex');
    return {
      destination: `Studio — ${payload.title} (seed, ${payload.format})`,
      undo: { route: 'note', relPath, hash }, // same hash-checked delete as notes
    };
  }

  if (route === 'idea-outline') {
    // Studio's drafted outline, approved → appended to the idea page
    const full = path.join(vaultPath, payload.relPath);
    if (!existsSync(full)) throw new Error('that idea page no longer exists');
    await backupFile(full);
    const raw = await readFile(full, 'utf8');
    const block = `\n## Outline (drafted ${date})\n\n${payload.text.trim()}\n`;
    await writeFile(full, raw.replace(/\s*$/, '\n') + block, 'utf8');
    return {
      destination: `Outline appended — ${path.basename(payload.relPath, '.md')}`,
      undo: { route: 'idea-outline', relPath: payload.relPath, block },
    };
  }

  // watch-note — the Watcher's filing, in the vault's own source convention:
  // a Wiki/Sources page (type: source, so the Notes source filter finds it)
  // plus the verbatim transcript in Raw/, linked from the frontmatter the
  // same way his hand-ingested podcasts are. The transcript was persisted by
  // the watch job under server/data/watch/; a missing file degrades honestly
  // to the source page alone.
  if (route === 'watch-note') {
    // Same video already filed? Never mint a second Source page for it —
    // refuse honestly and point at the page that exists. (A title collision
    // with a DIFFERENT video still gets a suffix, below.)
    if (payload.url) {
      const { findExistingVideoPages } = await import('./ingest.js');
      const prior = await findExistingVideoPages(vaultPath, payload.url);
      if (prior.pages.length) {
        throw new Error(`this video is already filed at ${prior.pages[0]} — use Deep weave to deepen that page instead of filing a second copy`);
      }
    }
    const base = sanitizeFilename(payload.title);
    const suffix = existsSync(path.join(vaultPath, `Wiki/Sources/${base}.md`)) ? ` ${Date.now() % 10000}` : '';
    const srcRel = `Wiki/Sources/${base}${suffix}.md`;
    const files = [];

    let transcript = null;
    if (payload.transcriptRef) {
      const dataRoot = process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
      transcript = await readFile(path.join(dataRoot, 'watch', payload.transcriptRef), 'utf8').catch(() => null);
    }
    const rawBase = `${base}${suffix} (Transcript)`;
    const rawRel = transcript ? `Raw/${rawBase}.md` : null;

    const front = {
      type: 'source',
      ...(rawRel ? { raw: `[[Raw/${rawBase}]]` } : {}),
      ...(payload.url ? { url: payload.url } : {}),
      tags: ['video', ...(payload.lane === 'coach' ? ['training'] : [])],
      created: date,
      updated: date,
    };
    const srcContent = matter.stringify(`# ${payload.title}\n\n${payload.body}\n`, front);
    const srcFull = path.join(vaultPath, srcRel);
    await mkdir(path.dirname(srcFull), { recursive: true });
    await writeFile(srcFull, srcContent, 'utf8');
    files.push({ relPath: srcRel, hash: createHash('sha256').update(srcContent).digest('hex') });

    if (rawRel) {
      const rawContent = `Verbatim video transcript fetched by Nova's Watcher, received ${date}.\nSource URL: ${payload.url || '(unknown)'}\nSource page: [[${base}${suffix}]]\n\n---\n\n${transcript}`;
      const rawFull = path.join(vaultPath, rawRel);
      await mkdir(path.dirname(rawFull), { recursive: true });
      await writeFile(rawFull, rawContent, 'utf8');
      files.push({ relPath: rawRel, hash: createHash('sha256').update(rawContent).digest('hex') });
    }
    return {
      destination: `Source — ${payload.title}${rawRel ? ' (+ transcript in Raw/)' : ' (transcript unavailable)'}`,
      undo: { route: 'watch-note', files },
    };
  }

  // repertoire — the analysed report AND the techniques it proposes, filed
  // together because they are one decision. Approving half of this ("keep the
  // report, skip the curriculum") would leave a plan he was told he had and a
  // daily card with nothing to show, so the two travel as a pair and the undo
  // takes back both.
  if (route === 'repertoire') {
    const { addTechniques } = await import('./repertoire.js');
    const base = sanitizeFilename(payload.title);
    const suffix = existsSync(path.join(vaultPath, `${INBOX_DIR_REL}/${base}.md`)) ? ` ${Date.now() % 10000}` : '';
    const relPath = `${INBOX_DIR_REL}/${base}${suffix}.md`;
    const full = path.join(vaultPath, relPath);
    await mkdir(path.dirname(full), { recursive: true });
    const content = matter.stringify(`# ${payload.title}\n\n${payload.body}\n`, {
      type: 'raw', tags: ['inbox', 'repertoire'], created: date, updated: date,
    });
    await writeFile(full, content, 'utf8');
    const hash = createHash('sha256').update(content).digest('hex');
    // the catalogue write is second: a failure here leaves the report filed
    // and is reported as such, rather than losing the analysis he paid for
    const { added } = await addTechniques(vaultPath, payload.techniques || []);
    return {
      destination: `Repertoire — ${added.length} technique${added.length === 1 ? '' : 's'} added${added.length ? '' : ' (all already known)'}, report in ${INBOX_DIR_REL}`,
      undo: { route: 'repertoire', relPath, hash, ids: added.map((t) => t.id) },
    };
  }

  // note
  const base = sanitizeFilename(payload.title);
  let relPath = `${INBOX_DIR_REL}/${base}.md`;
  if (existsSync(path.join(vaultPath, relPath))) {
    relPath = `${INBOX_DIR_REL}/${base} ${Date.now() % 10000}.md`;
  }
  const full = path.join(vaultPath, relPath);
  await mkdir(path.dirname(full), { recursive: true });
  const content = matter.stringify(`# ${payload.title}\n\n${payload.body}\n`, {
    type: 'raw',
    tags: ['inbox'],
    created: date,
    updated: date,
  });
  await writeFile(full, content, 'utf8');
  const hash = createHash('sha256').update(content).digest('hex');
  return {
    destination: `Vault note — ${payload.title}`,
    undo: { route: 'note', relPath, hash },
  };
}

// Best-effort, honest revert of one filing. Returns a human summary; throws
// with a clear message when the target changed since filing.
export const LEADER_GROWTH_UNDO = ['leader-focus', 'leader-try', 'leader-skip', 'leader-ask', 'leader-verdict', 'leader-known', 'leader-work'];

export async function undoFiling(vaultPath, undo) {
  const said = await undoRoute(vaultPath, undo);
  if (!undo?.reopensInjuries?.ids?.length) return said;
  const { reopenInjuries } = await import('./injuryLog.js');
  await reopenInjuries(vaultPath, undo.reopensInjuries.ids);
  return `${said}, and reopened ${undo.reopensInjuries.area} in the Injury Log`;
}

async function undoRoute(vaultPath, undo) {
  // A COACH PLAN CHANGE, reversed in full: every touched routine gets its
  // prior entries back, the COACH highlights disappear, and the library
  // keeps any exercise that was created (harmless, and sessions may already
  // reference it — deleting history's foreign keys is never worth a tidier
  // library).
  // HIS COMMIT ON THE CODE SCREEN (10 Oct 2026): taken back only while it is
  // still the newest commit, on the parent it was made on, and on no remote.
  // The guards are codeChanges.js's own, so this door and the Code screen's
  // Undo refuse the same things in the same words.
  // A DELETE MADE IN NOTION, taken back: the vault day page as it was
  // (lib/notionJournal.js). Notion keeps it deleted; the entry is vault only.
  // HIS NOTION WISHLIST (29 Oct 2026): an add archived, a status, a star or
  // a removal put back (lib/wishlist.js)
  if (typeof undo.kind === 'string' && undo.kind.startsWith('wishlist-')) {
    const { undoWishlist } = await import('./wishlist.js');
    return undoWishlist(undo);
  }
  // HIS ANSWER ABOUT A SHORT NIGHT (3 Nov 2026, lib/sleepCheck.js): the
  // answer and, for a figure he gave, the day's sleep as it was
  // A KEEPSAKE HE TOOK OFF HOME (mockup 150 frame I, lib/keepsake.js): back
  // on Home for its day; the ledger keeps both rows
  // DECORATIONS HE TOOK DOWN (mockup 151 frame G, lib/dressDay.js): back up
  // for their day, with no arrival
  if (undo.kind === 'own-accord-take-down') {
    const { putUp } = await import('./dressDay.js');
    return putUp(undo.date);
  }
  if (undo.kind === 'own-accord-take-off') {
    const { putBack } = await import('./keepsake.js');
    return putBack(undo.date);
  }
  if (undo.kind === 'sleep-check') {
    const { undoSleepCheck } = await import('./sleepCheck.js');
    return undoSleepCheck(undo);
  }
  // HIS ANSWER ABOUT SPLITTING A MUSCLE ON THE BODY MAP (lib/muscleParts.js):
  // the reading preference goes back as it was
  if (undo.kind === 'muscle-parts') {
    const { undoParts } = await import('./muscleParts.js');
    return undoParts(undo);
  }
  if (undo.kind === 'journal-notion-delete') {
    const { undoNotionDelete } = await import('./notionJournal.js');
    return undoNotionDelete(vaultPath, undo);
  }
  // A SHIP, TAKEN BACK: a git revert from origin/main, pushed; the deploy and
  // the bundle check carry on and are recorded on the card (undoSteps).
  if (undo.kind === 'code-ship') {
    const { revertShip } = await import('./codeShip.js');
    const { summary, finish } = await revertShip(undo);
    finish.catch(() => {});
    return summary;
  }
  if (undo.kind === 'code-commit') {
    const { revertNovaCommit } = await import('./codeChanges.js');
    return revertNovaCommit(undo);
  }
  if (undo.kind === 'coach-plan') {
    const { clearMarkers, commitVaultState } = await import('./coachPlan.js');
    let n;
    if (undo.changes) {
      // the staged-pass shape: the routines file back verbatim, written
      // through its owning module so the process cache follows the bytes
      const { undoChanges } = await import('./stagedPass.js');
      await undoChanges(vaultPath, undo.changes, { write: commitVaultState });
      n = (undo.routineIds || []).length;
    } else {
      // records filed before the staged pass carry prior ENTRIES per routine
      const { loadExerciseLibrary } = await import('./exercises.js');
      const { updateRoutine } = await import('./workouts.js');
      const { exercises } = await loadExerciseLibrary(vaultPath);
      for (const r of undo.routines || []) {
        await updateRoutine(vaultPath, exercises, r.routineId, { exercises: r.entries });
      }
      n = (undo.routines || []).length;
    }
    await clearMarkers(undo.markerKeys || []);
    return `restored ${n} routine${n === 1 ? '' : 's'} to how they were before Coach's change`;
  }
  // Coach's library research taken back: every touched record as it was, and
  // an exercise it added gone again unless his plan or log already uses it
  if (undo.kind === 'exercise-research') {
    const { undoResearch } = await import('./exerciseResearch.js');
    return undoResearch(vaultPath, undo);
  }
  if (undo.kind === 'exercise-rename') {
    const { restoreExerciseRecords } = await import('./exercises.js');
    await restoreExerciseRecords(vaultPath, { priors: { [undo.exerciseId]: undo.prior } });
    return `${undo.before} has its name back`;
  }
  // put an exercise back where it was — the volume bars follow it back, since
  // they read the library at query time
  if (undo.kind === 'exercise-muscle-group') {
    if (undo.prior) {
      const { restoreExerciseRecords } = await import('./exercises.js');
      await restoreExerciseRecords(vaultPath, { priors: { [undo.exerciseId]: undo.prior } });
      return `${undo.prior.name || undo.exerciseId} counts for ${undo.muscleGroup} again`;
    }
    // an undo written before priors were kept: the primary goes back and
    // what else the lift trains is kept (his re-file rule, 16 Oct 2026)
    const { setExerciseMuscleGroup } = await import('./exercises.js');
    const { exercise } = await setExerciseMuscleGroup(vaultPath, undo.exerciseId, undo.muscleGroup);
    return `${exercise.name} is filed under ${undo.muscleGroup} again`;
  }
  // the broken amounts mended on his list, put back as they were (142)
  if (undo.route === 'shopping-mend') {
    const { unmendItems } = await import('./shoppingList.js');
    const n = await unmendItems(vaultPath, undo.items);
    if (!n) throw new Error('those lines are no longer on the shopping list');
    return `put ${n === 1 ? 'the line' : `${n} lines`} back as ${n === 1 ? 'it was' : 'they were'} on the shopping list`;
  }
  // a line deleted in Reminders comes back verbatim (lib/remindersShop.js)
  if (undo.route === 'shopping-restore') {
    await restoreItems(vaultPath, undo.items);
    return `put ${undo.items.length === 1 ? undo.items[0].name : `${undo.items.length} items`} back on the shopping list`;
  }
  if (undo.route === 'shopping') {
    const removed = await removeItems(vaultPath, undo.ids);
    if (!removed) throw new Error('those items are no longer on the shopping list');
    return `removed ${removed} item${removed === 1 ? '' : 's'} from the shopping list`;
  }
  if (undo.route === 'food') {
    if (undo.slot) {
      const { loadRecipeData } = await import('./recipes.js');
      const { setSlotConsumed } = await import('./rotation.js');
      const { recipes } = await loadRecipeData(vaultPath);
      await setSlotConsumed(vaultPath, recipes, undo.slot, false);
      const { setRotationEntry } = await import('./foodLog.js');
      await setRotationEntry({ slot: undo.slot, consumed: false }).catch(() => {}); // and out of the log
      const { recordTodaySnapshot } = await import('./nutritionSnapshot.js');
      recordTodaySnapshot(vaultPath).catch(() => {});
      return `unmarked ${undo.slot} — ${undo.mealName} reads as not eaten again`;
    }
    const removed = await foodLog.removeEntryOn(undo.date, undo.entryId);
    if (!removed) throw new Error('that food-log entry is no longer there');
    return 'removed the food-log entry';
  }
  // HIS OWN CHANGES ON THE STASH (10 Oct 2026): the inverse of the line
  // operations a write made, applied through lib/stash.js (which refuses a
  // line that changed since), and any shopping line it added taken off
  if (undo.route === 'stash-ops') {
    const { undoStashOps } = await import('./stashRails.js');
    return undoStashOps(vaultPath, undo);
  }
  if (undo.route === 'stash') {
    await removeStashItem(vaultPath, undo.raw);
    return 'removed the stashed link';
  }
  if (undo.route === 'preference') {
    const { removeStandingRule } = await import('./standing.js');
    const removed = await removeStandingRule(vaultPath, undo.raw);
    return removed ? 'removed the standing instruction' : 'that instruction was already edited out of the page';
  }
  if (undo.route === 'reminder') {
    const { removeReminder } = await import('./reminders.js');
    const removed = await removeReminder(undo.reminderId);
    return removed ? `cancelled the reminder "${removed.text}"` : 'that reminder was already gone';
  }
  if (undo.route === 'distill-apply') {
    const { undoDistillJob } = await import('./distill.js');
    const { restored } = await undoDistillJob(vaultPath, undo.jobId);
    return `restored ${restored} file${restored === 1 ? '' : 's'} to their pre-distillation state`;
  }
  if (undo.route === 'project-create' || undo.route === 'project-stage' || undo.route === 'project-settings'
    || undo.route === 'project-watch-note' || undo.route === 'project-research' || undo.route === 'project-job' || undo.route === 'project-answer') {
    const { undoProjectDecision } = await import('./novaProjects.js');
    return undoProjectDecision(vaultPath, undo);
  }
  if (undo.route === 'recipe-edit') {
    const { undoRecipeEdit } = await import('./recipes.js');
    return undoRecipeEdit(vaultPath, undo);
  }
  if (undo.route === 'recipe-products') {
    const { undoLink } = await import('./products.js');
    return undoLink(vaultPath, undo);
  }
  if (undo.route === 'build') {
    const { undoBuild } = await import('./builder.js');
    return undoBuild(undo.slug);
  }
  if (undo.route === 'index-repair') {
    const { undoIndexRepair } = await import('./indexRepair.js');
    await undoIndexRepair(vaultPath, undo);
    return 'put Wiki/index.md back as it was before the repair';
  }
  if (undo.route === 'ingest-apply') {
    const { undoIngestJob } = await import('./ingest.js');
    const { restored } = await undoIngestJob(vaultPath, undo.jobId);
    return `restored ${restored} file${restored === 1 ? '' : 's'} to their pre-weave state`;
  }
  if (undo.route === 'profile') {
    const { setProfile } = await import('./profile.js');
    if (undo.prior && (undo.prior.focus || undo.prior.priorities?.length || undo.prior.bestSelf || undo.prior.notes)) {
      await setProfile(vaultPath, undo.prior);
      return 'restored the previous About You';
    }
    // there was no profile before — setProfile refuses emptiness, so blank
    // every field it accepts blank and note it honestly
    await setProfile(vaultPath, { focus: '', priorities: [], bestSelf: '', notes: '(cleared — the interview draft was undone)' });
    return 'cleared the About You draft';
  }
  if (undo.route === 'agent-mode') {
    const { AUTONOMY_TARGETS } = await import('./autonomyLedger.js');
    const target = AUTONOMY_TARGETS[undo.target];
    if (!target?.setMode) throw new Error('that agent no longer has a changeable mode');
    await target.setMode(undo.prior);
    return `restored ${target.label} to ${undo.prior} mode`;
  }
  if (undo.route === 'alert-tier') {
    const { setTierOverride } = await import('./alerts.js');
    await setTierOverride(undo.kind, undo.prior ?? null);
    return undo.prior ? `put ${undo.kind} alerts back to ${undo.prior}` : `${undo.kind} alerts go out at their own tier again`;
  }
  if (undo.route === 'skill-backlog') {
    const { removeBacklogItem } = await import('./skills.js');
    const ok = await removeBacklogItem(vaultPath, undo.line);
    return ok ? 'removed the backlog entry' : 'that backlog entry was already gone';
  }
  if (undo.route === 'progression-tune') {
    const { clearTune } = await import('./progressionTunes.js');
    await clearTune(vaultPath, undo.exerciseId, { restore: undo.prior });
    return undo.prior ? `restored ${undo.name}'s previous tune` : `cleared the tune — ${undo.name} progresses by the defaults again`;
  }
  if (undo.route === 'leader-reflect') {
    const { undoLeaderReflection } = await import('./leader.js');
    return undoLeaderReflection(undo.added);
  }
  // THE LEADER'S GROWTH LOOP (mockup 124): a focus, a try, a skip, an ask
  // answer, a look-back verdict, what he wants to be known for, a work item
  // sorted. Twin of GROWTH_UNDO_ROUTES in lib/leaderGrowth.js.
  if (LEADER_GROWTH_UNDO.includes(undo.route)) {
    const { undoGrowth } = await import('./leaderGrowth.js');
    return undoGrowth(vaultPath, undo);
  }
  // PRACTICE: a prepared page comes back out only if untouched since (or goes
  // back to the version it extended); a session line comes out exactly; a
  // status change goes back to what it was.
  if (undo.route === 'practice-skill') {
    const { undoPracticeSkill } = await import('./practice.js');
    return undoPracticeSkill(vaultPath, undo);
  }
  if (undo.route === 'practice-session') {
    const { undoPracticeSession } = await import('./practice.js');
    return undoPracticeSession(vaultPath, undo);
  }
  if (undo.route === 'practice-status') {
    const { undoPracticeStatus } = await import('./practice.js');
    return undoPracticeStatus(vaultPath, undo);
  }
  // THE DAILY REVIEW: one line taken back out of Wiki/Library/Review Log.md,
  // exactly as it was written (or the line it replaced, if this was a
  // same-day re-mark) — never a blank line, never a guess.
  if (undo.route === 'concept-recall') {
    const { undoConceptAnswer } = await import('./conceptReview.js');
    return undoConceptAnswer(vaultPath, undo);
  }
  if (undo.route === 'coach-learning') {
    const { removeLearning } = await import('./coachKnowledge.js');
    const r = await removeLearning(vaultPath, undo.line);
    return r.removed ? 'removed that learning from What Works For Hayden' : 'that learning was already gone';
  }
  if (undo.route === 'exercise-resource') {
    const { setExerciseKnowledge } = await import('./exercises.js');
    await setExerciseKnowledge(vaultPath, undo.exerciseId, { cues: undo.prior?.cues || '', resourceUrl: undo.prior?.resourceUrl || '' });
    return undo.prior?.resourceUrl ? `restored ${undo.name}'s previous form resource` : `removed the form resource from ${undo.name}`;
  }
  if (undo.route === 'training-block') {
    if (undo.prior) {
      const { setBlock } = await import('./trainingBlocks.js');
      await setBlock(vaultPath, undo.prior);
      return `restored the previous ${undo.prior.phase} block`;
    }
    // no prior block — leave the page; the note says so honestly
    return 'there was no block before this one — the new block stands until you set another';
  }
  if (undo.route === 'injury-log') {
    const { removeInjury } = await import('./injuryLog.js');
    await removeInjury(vaultPath, undo.injuryId);
    return `removed the ${undo.area} entry from the Injury Log`;
  }
  if (undo.route === 'goal-target' && undo.settings) {
    const { setGoalSettings } = await import('./fitnessGoals.js');
    await setGoalSettings(vaultPath, undo.prior || {});
    return `your goals page is back as it was (${Object.keys(undo.prior || {}).join(', ')})`;
  }
  // a progress photo he added (mockup 145): into its folder's .trash, never deleted
  if (undo.route === 'progress-photo') {
    const { trashPhoto } = await import('./progressPhotos.js');
    return trashPhoto(vaultPath, undo.id);
  }
  if (undo.route === 'goal-target' && undo.target) {
    const { restoreGoalTarget } = await import('./fitnessGoals.js');
    await restoreGoalTarget(vaultPath, undo.prior);
    return `your ${undo.prior?.target?.metric || 'goal'} target is back as it was`;
  }
  if (undo.route === 'goal-target') {
    const { removeGoalTarget } = await import('./fitnessGoals.js');
    await removeGoalTarget(vaultPath, undo.targetId);
    return `removed the ${undo.metric} target`;
  }
  if (undo.route === 'routine-edit') {
    const { loadExerciseLibrary } = await import('./exercises.js');
    const { updateRoutine, updateRoutines } = await import('./workouts.js');
    const { exercises } = await loadExerciseLibrary(vaultPath);
    if (undo.action === 'create') {
      const { loadRoutines, deleteRoutine } = await import('./workouts.js');
      const { routines } = await loadRoutines(vaultPath, exercises);
      const r = routines.find((x) => x.id === undo.routineId);
      if (!r) return `${undo.routineName} was already gone`;
      // never take his exercises with it: undo what filled it first
      if (r.exercises.length) throw new Error(`${undo.routineName} has ${r.exercises.length} exercise${r.exercises.length === 1 ? '' : 's'} in it now — undo the changes that filled it first`);
      await deleteRoutine(vaultPath, exercises, undo.routineId);
      return `removed the new routine ${undo.routineName}`;
    }
    const clear = async () => {
      if (!undo.markerKeys?.length) return;
      const { clearMarkers } = await import('./coachPlan.js');
      await clearMarkers(undo.markerKeys).catch(() => {});
    };
    // a move changed two routines; both go back in the one write they came in
    if (Array.isArray(undo.routines) && undo.routines.length) {
      await updateRoutines(vaultPath, exercises, undo.routines.map((r) => ({ routineId: r.routineId, exercises: r.priorEntries })));
      await clear();
      return `restored ${undo.routines.map((r) => r.routineName).join(' and ')} to their prior exercise lists`;
    }
    await updateRoutine(vaultPath, exercises, undo.routineId, { exercises: undo.priorEntries });
    await clear();
    return `restored ${undo.routineName} to its prior exercise list`;
  }
  if (undo.route === 'schedule-edit') {
    const { loadExerciseLibrary } = await import('./exercises.js');
    const { setScheduleDay } = await import('./workouts.js');
    const { exercises } = await loadExerciseLibrary(vaultPath);
    await setScheduleDay(vaultPath, exercises, undo.day, undo.priorId || null);
    return `put ${undo.dayLabel} back to ${undo.priorName}`;
  }
  if (undo.route === 'exercise-audit') {
    const { undoAudit } = await import('./exerciseAudit.js');
    return undoAudit(vaultPath, undo);
  }
  if (undo.route === 'batch') {
    const pots = await import('./batchCook.js');
    if (undo.op === 'cook') {
      await (await import('./cookSession.js')).undoCook(vaultPath, undo);
      return `${undo.name} is out of the fridge again`;
    }
    if (undo.op === 'create') {
      await pots.removeBatch(vaultPath, undo.id, { priorPots: undo.priorPots || null });
      return `${undo.name} is out of the fridge again`;
    }
    await pots.restoreBatch(vaultPath, undo.id, undo.prior);
    return `${undo.name} is as it was`;
  }
  if (undo.route === 'meal-plan') {
    const { loadRecipeData } = await import('./recipes.js');
    const { restoreMeals } = await import('./rotation.js');
    const { recipes } = await loadRecipeData(vaultPath);
    const back = await restoreMeals(vaultPath, recipes, undo.prior);
    return `put back ${Object.keys(undo.prior.slots).map((k) => `${back.labels[k] || k}${back.slots[k] ? ` (${back.slots[k].name})` : ' (nothing planned)'}`).join(' and ')}`;
  }
  if (undo.route === 'train-today') {
    const { setTrainToday } = await import('./trainToday.js');
    await setTrainToday(undo.prior || null);
    return undo.prior ? `put back today's earlier plan for ${undo.prior.routineName}` : 'today is the routine as written again';
  }
  if (undo.route === 'rotation-variant') {
    const { loadRecipeData } = await import('./recipes.js');
    const { setSlotVariant } = await import('./rotation.js');
    const { recipes } = await loadRecipeData(vaultPath);
    await setSlotVariant(vaultPath, recipes, undo.slot, undo.priorAltId);
    return undo.priorAltId
      ? `restored ${undo.slot}'s previous today-variant of ${undo.recipeName}`
      : `cleared the today-variant — ${undo.slot} is ${undo.recipeName} as written again`;
  }

  if (undo.route === 'profile-section') {
    const { restoreProfileText } = await import('./profile.js');
    await restoreProfileText(vaultPath, undo.priorText ?? null);
    return 'restored your profile page as it was';
  }
  if (undo.route === 'taste') {
    const { removeTasteLine } = await import('./tasteCapture.js');
    let gone = 0;
    for (const raw of undo.raws || [undo.raw]) if (await removeTasteLine(vaultPath, raw)) gone++;
    return gone ? 'taken out of your Taste' : 'that line was already gone from your Taste, so nothing changed';
  }
  if (undo.route === 'playbook') {
    const { undoPlaybook } = await import('./playbooks.js');
    return undoPlaybook(vaultPath, undo);
  }
  if (undo.route === 'paused-deficit') {
    const { writePausedState } = await import('./pausedDeficit.js');
    await writePausedState(undo.prior);
    return 'the deficit is back on';
  }
  if (undo.route === 'earned-off') {
    const { writeEarnedState } = await import('./earnedCalories.js');
    await writeEarnedState({ ...undo.prior, since: new Date().toISOString().slice(0, 10) });
    return 'earned calories are back on; the two weeks start again';
  }
  if (undo.route === 'intake') {
    const { restoreTargets } = await import('./recipes.js');
    const { setIntake } = await import('./profile.js');
    await restoreTargets(vaultPath, undo.priorTargets);
    await setIntake(vaultPath, undo.priorIntake || null);
    if (undo.priorGoalTargets) { const { setGoalTargets } = await import('./fitnessGoals.js'); await setGoalTargets(vaultPath, undo.priorGoalTargets).catch(() => {}); }
    return 'restored the previous targets and profile numbers';
  }
  if (undo.route === 'act') {
    const { undoVerb } = await import('./verbs.js');
    return undoVerb(vaultPath, undo);
  }

  if (undo.route === 'plan-note') {
    const full = path.join(vaultPath, undo.relPath);
    if (!existsSync(full)) return 'the plan page is already gone';
    await backupFile(full);
    if (undo.prior != null) {
      await writeFile(full, undo.prior, 'utf8');
      return `put ${path.basename(undo.relPath)} back to its previous content`;
    }
    const { unlink } = await import('node:fs/promises');
    await unlink(full);
    return `removed ${path.basename(undo.relPath)}`;
  }

  // a recipe he put in a rotation slot from its capture receipt (mockup 146)
  if (undo.route === 'rotation-option') {
    const { loadRecipeData } = await import('./recipes.js');
    const { removeSlotOption } = await import('./rotation.js');
    const { recipes } = await loadRecipeData(vaultPath);
    await removeSlotOption(vaultPath, recipes, undo.slot, undo.recipeId);
    return `took ${undo.name || 'it'} back out of ${undo.label || 'that slot'}`;
  }

  if (undo.route === 'recipe') {
    const { removed } = await removeRecipe(vaultPath, undo.recipeId);
    if (!removed) throw new Error('that recipe has already been removed or renamed');
    // the photo Nova saved with it goes too (not one he has since replaced)
    if (undo.photoHash) {
      const { removePhoto } = await import('./recipePhotos.js');
      await removePhoto(vaultPath, undo.recipeId, { onlyIfHash: undo.photoHash }).catch(() => {});
    }
    return 'removed the recipe from your recipe bank';
  }

  // A reel of a recipe he already had filled in what it lacked. Undo takes
  // back exactly those facts — and only where they still hold the value Nova
  // wrote, so anything he has set since is his and stays.
  if (undo.route === 'recipe-backfill') {
    const recipes = await loadRecipes(vaultPath);
    const took = [];
    for (const item of undo.items || []) {
      const r = recipes.find((x) => x.id === item.recipeId);
      if (!r) continue;
      const clear = {};
      for (const [k, v] of Object.entries(item.set || {})) {
        if (JSON.stringify(r[k] ?? null) === JSON.stringify(v)) clear[k] = null;
      }
      if (Object.keys(clear).length) { await editRecipe(vaultPath, r.id, clear); took.push(...Object.keys(clear)); }
      if (item.photoHash) {
        const { removePhoto } = await import('./recipePhotos.js');
        if (await removePhoto(vaultPath, r.id, { onlyIfHash: item.photoHash }).catch(() => false)) took.push('photo');
      }
    }
    return took.length ? `took back the ${took.join(', ')} filled in from the reel` : 'nothing left to take back — those details have changed since';
  }

  if (undo.route === 'calendar') {
    const action = undo.action || 'create';
    if (action === 'create') {
      await deleteEventAt({ objectUrl: undo.objectUrl, etag: undo.etag });
      return 'removed the event from your calendar';
    }
    if (action === 'move') {
      await putEventRaw({ objectUrl: undo.objectUrl, raw: undo.oldRaw });
      return 'moved the event back to its original time';
    }
    if (action === 'delete') {
      await putEventRaw({ objectUrl: undo.objectUrl, raw: undo.raw });
      return 'restored the event to your calendar';
    }
    throw new Error('unknown calendar undo');
  }

  if (undo.route === 'journal') {
    const ok = await journal.removeEntry(vaultPath, undo);
    if (!ok) throw new Error('that journal entry has been edited or removed since');
    return 'removed the journal entry';
  }
  if (undo.route === 'todo') {
    const { withTodoLock } = await import('./todoLine.js');
    return withTodoLock(async () => {
      const full = path.join(vaultPath, undo.relPath);
      if (!existsSync(full)) throw new Error('the To-Do file no longer exists');
      await backupFile(full);
      let raw = await readFile(full, 'utf8');
      let removed = 0;
      for (const line of undo.lines) {
        const idx = raw.indexOf(line);
        if (idx === -1) continue;
        raw = raw.slice(0, idx) + raw.slice(idx + line.length).replace(/^\n/, '');
        removed++;
      }
      if (!removed) throw new Error('those to-do lines have been edited or checked off since');
      await writeFile(full, raw, 'utf8');
      return `removed ${removed} to-do line${removed === 1 ? '' : 's'}`;
    });
  }
  if (undo.route === 'restore') {
    const prior = path.join(vaultPath, undo.priorBackupRel);
    if (!existsSync(prior)) throw new Error('the pre-restore snapshot is gone — restore by hand from .nova-backups');
    const { copyFile } = await import('node:fs/promises');
    await copyFile(prior, path.join(vaultPath, undo.relPath));
    return `put ${path.basename(undo.relPath)} back to its pre-restore state`;
  }

  if (undo.route === 'restore-created') {
    // the restore CREATED this file (it didn't exist before) — undo removes it,
    // snapshotting first so even the undo is recoverable
    const full = path.join(vaultPath, undo.relPath);
    if (!existsSync(full)) return `${path.basename(undo.relPath)} is already gone`;
    await backupFile(full);
    const { unlink } = await import('node:fs/promises');
    await unlink(full);
    return `removed ${path.basename(undo.relPath)} (it didn't exist before the restore)`;
  }
  if (undo.route === 'idea-outline') {
    const full = path.join(vaultPath, undo.relPath);
    if (!existsSync(full)) throw new Error('that idea page no longer exists');
    const raw = await readFile(full, 'utf8');
    if (!raw.includes(undo.block)) throw new Error('the outline was edited since — remove it by hand in Obsidian');
    await backupFile(full);
    await writeFile(full, raw.replace(undo.block, '\n'), 'utf8');
    return 'removed the appended outline';
  }
  // HIS OWN CHANGES ON THE MONEY SCREEN (10 Oct 2026, the audit's finding 6:
  // manual delete, recategorise, note and budget wrote straight to the ledger
  // with no record and no way back). Each is now a filed record whose undo
  // puts the ledger back exactly as it was.
  if (undo.route === 'money-restore') {
    const restored = await restoreTransactions(undo.transactions || []);
    if (!restored) throw new Error('those lines are already back in the ledger');
    return `put ${restored} ledger ${restored === 1 ? 'line' : 'lines'} back`;
  }
  if (undo.route === 'money-edit') {
    // the line exactly as it was: its category, note, and its parts (a split
    // comes back split, a line split since comes back whole)
    await editTransaction(undo.id, { category: undo.before?.category, note: undo.before?.note ?? '', parts: undo.before?.parts ?? null });
    if (undo.override?.key) await restoreMerchantOverride(undo.override.key, undo.override.before || null);
    // the merchant's other lines, each back to its own old category
    const back = undo.moved?.length ? await restoreCategories(undo.moved) : 0;
    return `put the line back to ${undo.before?.category || 'its old category'}${back ? `, ${back} more ${back === 1 ? 'line' : 'lines'} back where ${back === 1 ? 'it was' : 'they were'}` : ''}${undo.override?.key ? ' and the merchant rule back as it was' : ''}`;
  }
  if (undo.route === 'money-budget') {
    await setBudget(undo.category, undo.before == null ? '' : String(undo.before));
    return undo.before == null ? `cleared the ${undo.category} budget again` : `put the ${undo.category} budget back to $${undo.before}`;
  }
  if (undo.route === 'expense' || undo.route === 'money-import') {
    if (!undo.ids.length) throw new Error('this filing added nothing (it was a duplicate) — there is nothing to undo');
    const removed = await removeTransactions(undo.ids);
    if (!removed) throw new Error('those ledger entries are no longer there');
    return `removed ${removed} ledger ${removed === 1 ? 'entry' : 'entries'} (an archived import CSV stays in Money/Imports/Processed)`;
  }
  if (undo.route === 'repertoire') {
    // The techniques come out FIRST. If the report page has been edited the
    // note survives with a clear message, and leaving the catalogue entries
    // behind in that case would be the worse half to keep: a curriculum he
    // undid would keep serving him a technique a day.
    const { removeTechniques } = await import('./repertoire.js');
    const { removed } = await removeTechniques(vaultPath, undo.ids || []);
    const full = path.join(vaultPath, undo.relPath);
    let note = 'the report was already gone';
    if (existsSync(full)) {
      const raw = await readFile(full, 'utf8');
      if (createHash('sha256').update(raw).digest('hex') !== undo.hash) {
        note = 'the report has been edited since filing, so it was left in place — delete it in Obsidian if you still want it gone';
      } else {
        await backupFile(full);
        await unlink(full);
        note = 'deleted the report';
      }
    }
    return `removed ${removed} technique${removed === 1 ? '' : 's'} from your Repertoire and ${note}`;
  }
  if (undo.route === 'note') {
    const full = path.join(vaultPath, undo.relPath);
    if (!existsSync(full)) throw new Error('that note no longer exists');
    const raw = await readFile(full, 'utf8');
    const hash = createHash('sha256').update(raw).digest('hex');
    if (hash !== undo.hash) throw new Error('that note has been edited since filing — delete it in Obsidian if you still want it gone');
    await backupFile(full);
    await unlink(full);
    return 'deleted the captured note';
  }
  if (undo.route === 'watch-note') {
    // Drift check EVERY file before touching ANY — a half-undone pair would
    // leave a source page pointing at a deleted transcript or vice versa.
    for (const f of undo.files) {
      const full = path.join(vaultPath, f.relPath);
      if (!existsSync(full)) throw new Error(`${f.relPath} no longer exists`);
      const hash = createHash('sha256').update(await readFile(full, 'utf8')).digest('hex');
      if (hash !== f.hash) throw new Error(`${f.relPath} has been edited since filing — delete it in Obsidian if you still want it gone`);
    }
    for (const f of undo.files) {
      const full = path.join(vaultPath, f.relPath);
      await backupFile(full);
      await unlink(full);
    }
    return `deleted the source page${undo.files.length > 1 ? ' and its transcript' : ''}`;
  }
  if (undo.route === 'note-move') {
    // compost archive → move the note back where it was
    const from = path.join(vaultPath, undo.to);
    const back = path.join(vaultPath, undo.from);
    if (!existsSync(from)) throw new Error('the archived note no longer exists');
    if (existsSync(back)) throw new Error('a note with the original name exists again — move it by hand in Obsidian');
    const { rename } = await import('node:fs/promises');
    await rename(from, back);
    return 'moved the note back out of the archive';
  }
  if (undo.route === 'todo-restore') {
    // compost sweep → re-append the swept lines (under the shared page lock)
    const { withTodoLock } = await import('./todoLine.js');
    return withTodoLock(async () => {
      const full = path.join(vaultPath, undo.relPath);
      if (!existsSync(full)) throw new Error('the To-Do file no longer exists');
      await backupFile(full);
      const raw = await readFile(full, 'utf8');
      await writeFile(full, raw.replace(/\s*$/, '\n') + undo.lines.join('\n') + '\n', 'utf8');
      return `restored ${undo.lines.length} swept to-do line${undo.lines.length === 1 ? '' : 's'}`;
    });
  }
  throw new Error('nothing to undo for this record');
}

/* ------------------------------ orchestration ------------------------------ */

function shouldAutoFile(mode, confidence) {
  if (mode === 'auto-all') return true;
  if (mode === 'auto-high') return confidence === 'high';
  return false;
}

// The classify-and-settle step, shared by first runs and retries: the record
// moves classifying → filed | pending | error on its own, and the client
// polls it.
function runClassification(vaultPath, record) {
  // CODE FIRST (18 Oct 2026, mockup 103): what code can read for certain is
  // filed without a model at all; the model takes the rest; with no model, the
  // capture waits as Unsorted with the places to pick, never as an error
  (async () => {
    let local = null;
    try {
      const { classifyLocal } = await import('./captureLocal.js');
      const raw = await classifyLocal(record.text);
      local = raw ? { ...normalizeDecision(raw), by: 'code' } : null;
    } catch (e) { console.error('inbox: code-first sort failed, asking the model:', e.message); }
    if (local) return settleClassification(vaultPath, record, null, local);
    classify(record.text, async (err, decision, via) => {
      if (!err) {
        await settleClassification(vaultPath, record, null, decision, via);
        // the model is answering again: what waited as Unsorted sorts itself
        resortUnsorted(vaultPath, record.id).catch(() => {});
        return;
      }
      const { unsortedDecision } = await import('./captureLocal.js');
      try {
        const { failed } = await import('./captureStages.js');
        await updateRecord(record.id, { status: 'pending', decision: { ...normalizeDecision(unsortedDecision(record.text)), unsorted: true }, error: null, modelError: err.message, modelCause: (await import('./plainCause.js')).plainCause(err), ...failed((await getRecord(record.id)) || record, 'read', err) });
      } catch (storeErr) { console.error('inbox: failed to park an unsorted capture', storeErr); }
    });
  })();
}

// Captures parked as Unsorted while no model could answer, sorted now that
// one can (a few at a time, oldest first). His own pick always wins: a record
// he moved is no longer unsorted, so it is never touched here.
async function resortUnsorted(vaultPath, exceptId) {
  const waiting = (await listRecords()).filter((r) => r.id !== exceptId && r.status === 'pending' && r.decision?.unsorted).slice(-5);
  for (const r of waiting) {
    await new Promise((resolve) => classify(r.text, async (err, decision, via) => {
      if (!err) {
        const fresh = await getRecord(r.id);
        if (fresh?.status === 'pending' && fresh.decision?.unsorted) await settleClassification(vaultPath, fresh, null, decision, via);
      }
      resolve();
    }));
  }
}

async function settleClassification(vaultPath, record, err, decision, via = null) {
    const who = viaFields(via);
    // mockup 146: the words were read (sorted) and, when filed, saved; each
    // stamped only as it happens (lib/captureStages.js)
    const { passed, failed } = await import('./captureStages.js');
    const fresh = (await getRecord(record.id)) || record;
    try {
      if (err) {
        await updateRecord(record.id, { status: 'error', error: err.message, ...failed(fresh, 'read', err) });
        return;
      }
      const read = passed(fresh, 'read');
      if (shouldAutoFile(record.mode, decision.confidence)) {
        try {
          const { destination, undo } = await fileDecision(vaultPath, decision);
          await updateRecord(record.id, { status: 'filed', decision, destination, undoData: undo, filedAt: new Date().toISOString(), auto: true, ...who, ...passed(read, 'saved', { destination }) });
        } catch (fileErr) {
          // classification worked but filing failed — park it for review
          await updateRecord(record.id, { status: 'pending', decision, error: 'auto-filing failed: ' + fileErr.message, ...who, ...failed(read, 'saved', fileErr) });
        }
      } else {
        await updateRecord(record.id, { status: 'pending', decision, ...who, ...read });
      }
    } catch (storeErr) {
      console.error('inbox: failed to persist classification outcome', storeErr);
    }
}

// A LINK IS NOT A NOTE (7 Sep 2026). His rule: "I shouldn't need to tell
// Nova to watch and analyse a YouTube link — it should do it automatically
// and add it to my second brain." Before today the capture box classified a
// pasted video link as prose, so it landed as an unclassified note and
// NOTHING watched it — the Pattern Scout even reported it ("2 of 12 captures
// landed unclassified, and both were plain links"). The lane router already
// knew what to do with a link; the capture path simply never asked it. Now
// every front door that files a capture — the Inbox box, Telegram, the
// widget, a spoken capture — goes through the same router the chat does.
//
// Only MEDIA lanes divert (a link is work, not a thought). Prose still
// classifies exactly as before, so "milk" is still a shopping item.
// The decision, pure and testable on its own: which media lane (if any) a
// captured text belongs to. Only lanes that need a URL divert.
export function captureLane(text) {
  const decision = routeIntent(text);
  const url = decision.urls?.[0];
  if (!url) return null;
  if (decision.lane !== 'watch' && decision.lane !== 'study' && decision.lane !== 'recipe') return null;
  return { lane: decision.lane, url, urls: decision.urls, prose: decision.prose || '' };
}

// A BARE SHARED LINK (29 Sep 2026). The share sheet sends a reel with no
// words at all, and the lane router can only send a wordless link to the
// Watcher. His ask was the Osta flow: share a recipe reel, get a recipe. So
// a single video link with NO prose is looked at first: if its caption holds
// a recipe, it becomes a recipe card WAITING FOR HIS YES (no words means no
// instruction to add, so nothing is written until he says so). Anything else,
// or a caption that cannot be read in 20 s, goes to the Watcher as before.
// 12 s, not 20: a share-sheet capture goes through /inbox/capture/sync, and
// iOS drops a request that sits silent ~25 s (the Shortcuts memory). yt-dlp
// usually answers in 2–4 s; a slow one goes to the Watcher, honestly.
export const BARE_LINK_CAPTION_TIMEOUT_MS = 12_000;
// Returns the caption it read when that caption holds a recipe, else null.
async function bareLinkRecipeCaption(url, deps) {
  try {
    const { fetchCaption, captionHasRecipe } = await import('./recipeFromVideo.js');
    const fetcher = deps.fetchCaption || ((u) => fetchCaption(u, { timeoutMs: BARE_LINK_CAPTION_TIMEOUT_MS }));
    let timer;
    const meta = await Promise.race([
      fetcher(url),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('caption timed out')), deps.captionTimeoutMs ?? BARE_LINK_CAPTION_TIMEOUT_MS); }),
    ]).finally(() => clearTimeout(timer));
    return meta && captionHasRecipe(meta.caption) ? meta : null;
  } catch {
    return null;
  }
}

async function mediaLaneFor(vaultPath, text, deps = {}, { door = null } = {}) {
  const decision = captureLane(text);
  if (!decision) return null;
  const { lane, url } = decision;
  const toRecipe = async (prose, laneDeps0 = {}) => {
    // the door it came in by rides along: a shared recipe earns one push (mockup 146)
    const laneDeps = door ? { ...laneDeps0, door } : laneDeps0;
    if (deps.startRecipeFromVideo) return deps.startRecipeFromVideo(vaultPath, url, prose, laneDeps);
    // a reel or a recipe PAGE (1 Oct): the import picks its reader by the link
    const { startRecipeImport } = await import('./recipeFromPage.js');
    return startRecipeImport(vaultPath, url, prose, laneDeps);
  };
  if (lane === 'watch') {
    const bare = !String(decision.prose || '').trim() && (decision.urls || []).length === 1;
    const meta = bare && laneEnabled('recipe-video') ? await bareLinkRecipeCaption(url, deps) : null;
    if (meta) {
      // the caption already read is handed on, so the reel is not fetched
      // twice; if the recipe lane cannot start, the Watcher still gets it
      try { return await toRecipe('', { fetchCaption: async () => meta }); } catch (e) {
        console.error('inbox: bare recipe link could not start the recipe lane, watching instead:', e.message);
      }
    }
    if (deps.startVideoWatch) return deps.startVideoWatch(vaultPath, url, decision.prose);
    const { startVideoWatch } = await import('./watcher.js');
    return startVideoWatch(vaultPath, url, decision.prose);
  }
  if (lane === 'recipe') return toRecipe(decision.prose);
  const { startStudy } = await import('./studyLane.js');
  return startStudy(vaultPath, { urls: decision.urls, prose: decision.prose });
}

// "add this to my wishlist https://…": exactly one link and the word
// wishlist. Code decides; nothing else is taken to be a wish.
export function wishlistLink(text, { explicit = false } = {}) {
  const t = String(text || '');
  const urls = t.match(/https?:\/\/[^\s<>"]+/g) || [];
  if (urls.length !== 1) return null;
  // "wl <link>": the short form counts only as a whole word at the very start
  const short = /^\s*wl\b[\s:,-]*/i.test(t);
  if (!explicit && !short && !/\bwish\s?list\b/i.test(t)) return null;
  const url = urls[0].replace(/[.,;:!?)\]]+$/, '');
  const said = t.replace(urls[0], ' ').replace(short ? /^\s*wl\b[\s:,-]*/i : /$^/, ' ').replace(/\s+/g, ' ').trim();
  return { url, said };
}

// Creates the record and kicks off async classification.
// `deps` is for tests only (fetchCaption, startRecipeFromVideo, startVideoWatch).
// `door` (mockup 146): 'share' when it came from another app (the share sheet
// or Siri, /inbox/capture/sync); absent for a capture typed inside Nova.
export async function startCapture(vaultPath, { text, source = 'text', mode = 'auto-high', dest = null, door = null }, deps = {}) {
  // a link he says is for his WISHLIST goes to his Notion list (lib/wishlist.js):
  // the row goes on the board now; the page read and the Notion write run behind
  // `dest: 'wishlist'` is his Wishlist chip in Quick Capture: one link is enough, no words needed
  const wish = wishlistLink(text, { explicit: dest === 'wishlist' });
  if (wish) {
    const { startWishlistCapture } = await import('./wishlist.js');
    return startWishlistCapture(vaultPath, { ...wish, source, door });
  }
  // "my taste: …" is his own words about what he likes (lib/tasteCapture.js)
  const { parseTaste, asksTasteFromWishlist } = await import('./tasteAsk.js');
  if (asksTasteFromWishlist(text)) return (await import('./tasteCapture.js')).startTasteFromWishlist(vaultPath, deps);
  const taste = parseTaste(text);
  if (taste) {
    const { startTaste } = await import('./tasteCapture.js');
    return startTaste(vaultPath, { ...taste, source, door }, deps);
  }
  // a video link watches itself; a channel link studies itself. A lane that
  // is switched off, or a transcript that cannot be fetched, falls through
  // to the ordinary classifier rather than losing what he sent.
  try {
    // "learn this <link>" / "turn these into a playbook" keeps the METHOD as a
    // playbook (lib/playbookLearn.js); a bare link is untouched and watches
    // itself as before
    const { parseLearnAsk } = await import('./playbookAsk.js');
    const learn = parseLearnAsk(text);
    if (learn) {
      if (deps.startLearn) return deps.startLearn(vaultPath, learn);
      const { startLearn } = await import('./playbookLearn.js');
      return startLearn(vaultPath, learn);
    }
    const routed = await mediaLaneFor(vaultPath, text, deps, { door });
    if (routed) return routed;
  } catch (e) {
    console.error('inbox: media routing failed, filing as a capture instead:', e.message);
  }
  const record = {
    id: randomUUID().slice(0, 8),
    text,
    source: source === 'voice' ? 'voice' : 'text',
    mode: MODES.includes(mode) ? mode : 'auto-high',
    status: 'classifying',
    createdAt: new Date().toISOString(),
    decision: null,
    // mockup 146: the Mac has it; read and saved are stamped as they happen
    stages: { mac: { at: new Date().toISOString() } },
    ...(door ? { door } : {}),
  };
  await createRecord(record);
  runClassification(vaultPath, record);
  return record;
}

// A failed run deserves a second chance without retyping the thought. Retry
// re-runs the SAME record's generation in place — only for kinds whose full
// input survives on the record (a capture's text, a research question, a
// video URL).
// Scheduled drafts re-run on their own cadence, so retrying a stale copy
// would produce a draft whose moment has passed.
export async function retryRecord(vaultPath, id) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  // A FINISHED PLAN WITH A FAILED STEP is not an errored record (its report
  // exists), but the step deserves its second chance all the same: only the
  // failed steps run again, on the same plan, and a new report is written.
  if (record.kind === 'plan') {
    const { retryFailedSteps } = await import('./planner.js');
    return retryFailedSteps(vaultPath, id);
  }
  if (record.status !== 'error') throw new Error('only errored records can be retried');
  if (record.kind === 'build') {
    const { retryBuild } = await import('./builder.js');
    return retryBuild(record);
  }
  if (record.kind === 'research') {
    const { retryResearch } = await import('./researcher.js');
    return retryResearch(vaultPath, record);
  }
  if (record.kind === 'project-research') {
    const { retryProjectResearch } = await import('./projectResearch.js');
    return retryProjectResearch(vaultPath, record);
  }
  if (record.kind === 'project-job') {
    const { retryProjectJob } = await import('./novaProjects.js');
    return retryProjectJob(vaultPath, record);
  }
  if (record.kind === 'video') {
    const { retryWatch } = await import('./watcher.js');
    return retryWatch(vaultPath, record);
  }
  if (record.kind === 'study') {
    const { retryStudy } = await import('./studyLane.js');
    return retryStudy(vaultPath, record);
  }
  if (record.kind === 'briefing') {
    // the topic rides in the text ("Briefing: …"), and his whole sentence was
    // both topic and instruction — re-run it exactly as first asked
    const { startBriefing } = await import('./briefing.js');
    const topic = String(record.text || '').replace(/^Briefing:\s*/, '');
    await updateRecord(id, { status: 'discarded', discardedAt: new Date().toISOString(), reason: 'retried' });
    return startBriefing(vaultPath, { topic, standing: topic });
  }
  if (record.kind === 'paper') {
    const { retryPaper } = await import('./paperLane.js');
    return retryPaper(vaultPath, record);
  }
  if (record.kind === 'ingest' && record.ingestRetry) {
    const { retryIngest } = await import('./ingest.js');
    return retryIngest(vaultPath, record);
  }
  if (record.kind === 'wishlist' && !record.undoData) {
    const wish = wishlistLink(record.text) || { url: (String(record.text).match(/https?:\/\/\S+/) || [])[0], said: '' };
    const { addFromLink } = await import('./wishlist.js');
    const again = await updateRecord(id, { status: 'classifying', error: null, errorCode: null });
    addFromLink(vaultPath, { url: wish.url, said: wish.said, source: record.source, record: again }).catch(() => {});
    return again;
  }
  if (record.kind === 'recipe-video') {
    const { retryRecipeImport } = await import('./recipeFromPage.js');
    return retryRecipeImport(vaultPath, record);
  }
  if (record.kind === 'recipe-scan') {
    const { retryRecipeScan } = await import('./scanRecipe.js');
    return retryRecipeScan(vaultPath, record);
  }
  if (record.kind === 'repertoire') {
    const { retryRepertoire } = await import('./repertoireLane.js');
    return retryRepertoire(vaultPath, record);
  }
  if (record.kind) throw new Error('this draft comes from a scheduled agent — it re-runs on its own schedule; discard this copy');
  const { read: _r, saved: _s, ...kept } = record.stages || {};
  const updated = await updateRecord(id, { status: 'classifying', error: null, ...(record.stages ? { stages: kept } : {}) });
  runClassification(vaultPath, updated);
  return updated;
}

// Time-value drafts expire: a Tuesday-morning dispatch has no value on
// Thursday, and "did Leg Day happen TODAY?" is dead by the weekend. Expiry
// is a marked discard (expired: true) — visible in the stream as a receipt,
// never a silent deletion — and only touches kinds whose worth is bound to
// a moment. Real content (captures, research, coach receipts) never expires.
// meal-prep, coach-audit and cfo were missing: a Thursday's prep list, last
// week's audit receipt and a stale month's CFO report all sat pending forever
// beside this week's (the audit's config-parity finding).
const TIME_VALUE_HOURS = {
  dispatch: 48, review: 48, 'plan-today': 24,
  'week-plan': 8 * 24, 'weekly-debrief': 8 * 24, 'brain-week': 8 * 24, 'meal-prep': 8 * 24, 'coach-audit': 8 * 24,
  distill: 7 * 24, 'fuel-cross': 7 * 24,
  // a question about pain he never answered is not asked again (lib/painCheck.js)
  'pain-check': 7 * 24,
  cfo: 14 * 24, stash: 14 * 24,
};
// AN UNANSWERED QUESTION IS SET DOWN, NEVER ANSWERED FOR HIM (22 Dec 2026):
// a calendar follow-up 48 hours after it was asked, a training check at the
// end of the day after the session's day (lib/inboxPolicy.js expiryFor). The
// same marked discard, with the plain reason on the record; nothing is
// written to the vault, and no reader takes it as a yes or a no.
export async function expireStaleDrafts({ now: nowAt = new Date() } = {}) {
  const records = await listRecords();
  const now = nowAt.getTime();
  let expired = 0;
  const { expiryFor, expiryPatch, restPatch } = await import('./inboxPolicy.js');
  for (const r of records) {
    // a brief he asked for is never thrown away: it rests on the record
    const rest = restPatch(r, { now });
    if (rest) { await updateRecord(r.id, rest); expired++; continue; }
    const due = expiryFor(r);
    if (due) {
      if (now >= due.at) { await updateRecord(r.id, expiryPatch(due.reason, nowAt)); expired++; }
      continue;
    }
    const hours = TIME_VALUE_HOURS[r.kind];
    if (!hours || r.status !== 'pending') continue;
    if (now - new Date(r.createdAt).getTime() > hours * 3600e3) {
      await updateRecord(r.id, { status: 'discarded', discardedAt: nowAt.toISOString(), expired: true, error: null });
      expired++;
    }
  }
  return expired;
}

// THE LEADER'S OLD FOLLOW-UP CARDS (mockup 124, 6 Dec 2026). The Leader no
// longer asks about work, but the leader-followup cards raised before that
// still sat pending, each asking him to "answer it in the Leader", where
// there is no answer place now. At boot they are set down: discarded by
// Nova, never by him (`expired`, so no reader takes it as his no), with the
// reason on the record. Idempotent: only pending ones are touched, so a
// second boot finds none.
export const FOLLOWUP_RETIRED_REASON = 'the Leader no longer asks about work, so there is no place to answer it';
export async function retireLeaderFollowups({ now = new Date() } = {}) {
  let retired = 0;
  for (const r of await listRecords()) {
    if (r.kind !== 'leader-followup' || r.status !== 'pending') continue;
    await updateRecord(r.id, { status: 'discarded', discardedAt: now.toISOString(), expired: true, error: null, declineReason: FOLLOWUP_RETIRED_REASON, retiredBy: 'leader-124' });
    retired += 1;
  }
  return { retired };
}

export async function approveRecord(vaultPath, id) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  // SAVE TO VAULT (28 Dec 2026): a brief that rested on the record has written
  // nothing, so his yes still files it; the record then reads as his filing
  const { canStillFile } = await import('./inboxPolicy.js');
  if (canStillFile(record)) {
    const { destination, undo } = await fileDecision(vaultPath, record.decision, { recordId: id });
    return updateRecord(id, { destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, notice: false, kept: null, autoReason: null, error: null });
  }
  if (record.status !== 'pending') throw new Error('only pending captures can be approved');
  // A forge job carries no `decision` because it wrote nothing to the vault —
  // its output is a disposable directory, not knowledge. Approving one means
  // "I looked at this and I'm keeping it", so it resolves the record without
  // filing anything and without undoData (there is no vault change to undo).
  // Routing it through fileDecision would throw on the missing decision.
  // A PLAN. Approving it is the yes that lets Nova put several agents on one
  // request — his decision, 4 Sep: a plan is proposed and never runs on Nova's
  // own say-so, because it spends real money across several lanes.
  //
  // A plan that failed its checks cannot be approved into running. Approving
  // one files the refusal as read — the blockers are the answer he wanted
  // ("that would need a new agent"), not a job to retry.
  // VIDEOS A PROJECT'S RESEARCH FOUND (Projects phase 2): his yes is "watch
  // them", one after another, into that project only (lib/projectResearch.js)
  if (record.kind === 'project-watch-candidates') {
    const { watchCandidates } = await import('./projectResearch.js');
    return watchCandidates(vaultPath, id, null);
  }
  if (record.kind === 'plan') {
    if (!record.planOk) {
      return updateRecord(id, { status: 'filed', filedAt: new Date().toISOString(), auto: false, error: null });
    }
    // A plan that has ALREADY RUN is a report waiting to be kept, not a job
    // to start again. Approving it files the report as a note (6 Sep 2026 —
    // before this, approve re-ran the plan: another ~US$4). Records written
    // before reportDecision existed carry a bare title/body; normalise them.
    if (record.finishedAt || (record.plan?.steps || []).some((s) => s.status && s.status !== 'waiting')) {
      const d = record.decision || {};
      const { reportTitle } = await import('./planner.js');
      const title = reportTitle(record.goal || record.text || d.title);
      // the title is recomputed even for an already-shaped decision, so a report
      // filed once under a URL-shaped name is not filed under it again
      const decision = {
        route: 'note', confidence: 'high', title,
        reason: d.reason || "Nova's report on the plan you approved.",
        payload: { title, body: String(d.payload?.body || d.body || '').trim() },
      };
      if (!decision.payload.body) throw new Error('this plan has no report to file yet');
      const { destination, undo } = await fileDecision(vaultPath, decision);
      return updateRecord(id, { status: 'filed', decision, destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, error: null });
    }
    const { runPlan } = await import('./planner.js');
    // the steps take minutes; the record carries its own progress, so this is
    // deliberately not awaited
    runPlan(vaultPath, id).catch(() => {});
    return updateRecord(id, { status: 'classifying', approvedAt: new Date().toISOString(), error: null });
  }
  // A CODE SHIP (27 Oct 2026). Only a card whose checks passed can ship; the
  // ship takes minutes, so the record carries its own progress (shipSteps)
  // and this returns at once with status 'shipping'.
  if (record.kind === 'code-ship') {
    if (!record.shipApprovable) throw new Error('this change did not pass its checks, so it cannot be shipped');
    const shipping = await updateRecord(id, { status: 'shipping', approvedAt: new Date().toISOString(), shipSteps: [], error: null });
    fileDecision(vaultPath, record.decision)
      .then(({ destination, undo }) => updateRecord(id, undo
        ? { status: 'filed', destination, undoData: undo, filedAt: new Date().toISOString(), auto: false }
        : { status: 'error', error: destination, shipApprovable: false }))
      .catch((e) => updateRecord(id, { status: 'error', error: `The ship stopped: ${e.message}`, shipApprovable: false }).catch(() => {}))
      .finally(() => import('./events.js').then(({ broadcast }) => broadcast('inbox')).catch(() => {}));
    return shipping;
  }
  if (record.kind === 'forge-job') {
    return updateRecord(id, {
      status: 'filed',
      destination: record.forgeDir || null,
      filedAt: new Date().toISOString(),
      auto: false,
      error: null,
    });
  }
  // A COACH PROGRAM CHANGE. Approving it APPLIES the fix — a re-filed
  // exercise moves every past set with it, because volume is computed from
  // the library at read time. undoData carries the previous group, so a
  // change he regrets is one tap back. A finding with no applicable fix
  // (a "you're short on sets" observation) files as an acknowledgement.
  if (record.kind === 'coach-program') {
    const fix = record.fix || null;
    if (fix?.action === 'remap' && fix.exerciseId && fix.muscleGroup) {
      const { setExerciseMuscleGroup } = await import('./exercises.js');
      const { before, prior } = await setExerciseMuscleGroup(vaultPath, fix.exerciseId, fix.muscleGroup);
      return updateRecord(id, {
        status: 'filed', destination: 'exercise library', filedAt: new Date().toISOString(), auto: false, error: null,
        undoData: { kind: 'exercise-muscle-group', exerciseId: fix.exerciseId, muscleGroup: before, ...(prior ? { prior } : {}) },
      });
    }
    // THE SAME LIFT, A NEW STIMULUS (25 Sep 2026): a stalled lift's first
    // card is a tempo or pause focus, not a swap; yes makes it his standing
    // focus through the tune rails, and the tune's own undo takes it back
    if (fix?.action === 'tune' && fix.exerciseId && fix.focus) {
      const { destination, undo } = await fileDecision(vaultPath, { route: 'progression-tune', payload: {
        exerciseId: fix.exerciseId, exerciseName: fix.exerciseName || fix.exerciseId, focus: fix.focus,
        stepKg: null, repStep: null, hold: false, model: null, reason: 'a stalled lift, the same lift with a new stimulus',
      } });
      return updateRecord(id, { status: 'filed', destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, error: null });
    }
    // EVERY ONE-TAP FIX APPLIES (25 Sep 2026). Only a remap used to act on
    // approve; a "drop this exercise" or a study's ops were filed as an
    // acknowledgement and nothing changed — his words, the same day:
    // "It's pointless for me to approve something like that if coach wont
    // then act on it." The coach-apply path's own applyOps does it, undoable.
    const { opsFromFix, applyOps } = await import('./coachPlan.js');
    const ops = opsFromFix(fix);
    if (ops) {
      const why = String(record.originalText || record.text || '').replace(/^Coach:\s*/, '').slice(0, 90) || 'Coach change';
      const { summary, undo } = await applyOps(vaultPath, ops, { why });
      return updateRecord(id, {
        status: 'filed', destination: 'workout plan', filedAt: new Date().toISOString(), auto: false, error: null,
        undoData: undo, applySummary: summary,
      });
    }
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  // A fuel-cross finding is a receipt, not a write: it carries no decision
  // because nothing goes to the vault. Approving means "seen, acknowledged".
  // A money event (lib/moneySignals.js) is news, not a filing: approving it
  // means "seen, noted". Its one real write, a price rise's "don't keep it",
  // has its own door (answerMoneyEvent) with its own undo.
  // A tier-later alert (lib/alerts.js) is news: approving files it as seen,
  // with no undo (nothing was written), and its receipt says he acted.
  if (record.kind === 'alert') {
    if (record.alertId) import('./alerts.js').then(({ markActed }) => markActed(record.alertId, 'tapped')).catch(() => {});
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  if (record.kind === 'money') {
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  // A Stash signal (lib/stashSignals.js: a level check, a gift day, a price
  // drop) is news too: approving it means "seen". Its answers that write
  // (Getting low, Reordered) have their own doors on the Stash, with Undo.
  if (record.kind === 'stash') {
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  if (record.kind === 'fuel-cross') {
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  // A PAIN CHECK (13 Nov 2026, lib/painCheck.js): his yes on "is it still
  // going on?" files one Injury Log entry; on "has it cleared up?" it resolves
  // the entry. Each carries the undo that takes exactly that back.
  if (record.kind === 'pain-check') {
    const { approvePainCheck } = await import('./painCheck.js');
    return approvePainCheck(vaultPath, record);
  }
  // A read-next proposal is a suggestion about the WORLD, not a vault write:
  // approving it means "noted", because only he can decide what to buy.
  if (record.kind === 'read-next') {
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  // The weekly program audit is the same shape: a receipt that the sweep ran.
  // The findings inside it are raised separately as their own coach-program
  // records with their own fixes — approving the audit acknowledges the
  // report, it does not action anything.
  if (record.kind === 'coach-audit') {
    return updateRecord(id, { status: 'filed', destination: null, filedAt: new Date().toISOString(), auto: false, error: null });
  }
  const { destination, undo, projectId } = await fileDecision(vaultPath, record.decision, { recordId: id });
  // a capture that carries its stages (mockup 146) is saved now, by his yes
  const { passed } = await import('./captureStages.js');
  return updateRecord(id, { status: 'filed', destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, error: null, ...(projectId ? { projectId } : {}), ...(record.stages ? passed(record, 'saved', { destination }) : {}) });
}

export async function discardRecord(id, reason, { vaultPath = null } = {}) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  // a training check's dismiss carries a reality (swapped / tonight / logged
  // elsewhere / didn't happen) and each one has a consumer — see trainingCheck.js
  if (record.kind === 'training-check' && record.status === 'pending' && typeof reason === 'string' && reason.trim()) {
    const { resolveTrainingCheck } = await import('./trainingCheck.js');
    return resolveTrainingCheck(vaultPath, record, reason);
  }
  // error records need an exit too — before this, a failed capture/import was
  // unkillable: no endpoint accepted it and it accumulated forever
  if (record.status !== 'pending' && record.status !== 'error') throw new Error('only pending or errored captures can be discarded');
  // WHY a recommendation was declined is coaching gold — it rides the record
  // so adviceContext can hold the Coach to it (and spare him being re-asked)
  const declineReason = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 300) : null;
  if (record.kind === 'alert' && record.alertId) import('./alerts.js').then(({ markActed }) => markActed(record.alertId, 'dismissed')).catch(() => {});
  const updated = await updateRecord(id, { status: 'discarded', discardedAt: new Date().toISOString(), error: null, ...(declineReason ? { declineReason } : {}) });
  // a ship card's worktree goes with it (lib/shipWorktree.js)
  if (record.kind === 'code-ship') import('./codeShip.js').then(({ discardShip }) => discardShip(record)).catch(() => {});
  // A STEP HE STOPPED WAKES ITS PLAN. A paused research card he discards is
  // a decision the plan must hear — otherwise it waits on that step forever.
  if (record.parentPlanId && vaultPath) {
    try {
      const { resumePlan } = await import('./planner.js');
      resumePlan(vaultPath, record.parentPlanId).catch(() => {});
    } catch { /* the plan also polls; this only makes it prompt */ }
  }
  return updated;
}

// ABOUT YOU, ON THE RAILS (26 Oct 2026). A fact he said in the About-you
// conversation, a draft he confirmed, or a section he edited by hand: filed
// at once (auto) as a 'profile-fact' record with its undo, the way the weekly
// debrief files in auto mode, so the Inbox's Undo takes it back like any
// other filing.
// `keepDraft` (27 Oct 2026): an option he chose rewrites the section but
// leaves Claude's draft unconfirmed (lib/profile.js setSection).
export async function fileProfileFact(vaultPath, { key, text = '', confirm = false, append = false, said = null, keepDraft = false, option = null, source = 'profile' } = {}) {
  const { PROFILE_SECTIONS } = await import('./profile.js');
  const spec = PROFILE_SECTIONS.find((s) => s.key === key);
  if (!spec) throw new Error(`there is no "${key}" section on the profile page`);
  const decision = {
    route: 'profile-section',
    confidence: 'high',
    title: `About you — ${spec.title}`,
    reason: option ? `He ${option.on ? 'chose' : 'took off'} "${option.phrase}".`
      : confirm && !append ? 'He confirmed this section.' : (source === 'profile-talk' ? 'He said it in the About-you conversation.' : 'His own edit to his profile.'),
    payload: { key, text: String(text ?? ''), confirm: !!confirm, append: !!append, said, ...(keepDraft ? { keepDraft: true } : {}) },
  };
  const { destination, undo } = await fileDecision(vaultPath, decision, { source });
  const now = new Date().toISOString();
  const line = option ? `${spec.title}: ${option.on ? 'chose' : 'took off'} "${option.phrase}"`
    : confirm && !append ? `Confirmed: ${spec.title}` : `${spec.title}: ${String(text ?? '').trim()}`;
  return createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'profile-fact',
    text: line.slice(0, 300),
    source,
    mode: 'auto',
    status: 'filed',
    auto: true,
    decision,
    destination,
    undoData: undo,
    createdAt: now,
    filedAt: now,
  });
}

export async function undoRecord(vaultPath, id) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  if (record.status !== 'filed' || !record.undoData) throw new Error('only filed captures can be undone');
  const summary = await undoFiling(vaultPath, record.undoData);
  return updateRecord(id, { status: 'undone', undoneAt: new Date().toISOString(), undoSummary: summary });
}

// ADD TO THE ROTATION, FROM THE RECEIPT (mockup 146 frame 3). A recipe a
// capture saved goes into one of his rotation slots through the rotation's
// own write (rotation.addSlotOption; one whose macros are not set joins
// uncounted, never as a zero), and the tap is a record on the rails: filed, with the
// undoData that takes it back out of that slot. The capture's receipt keeps
// where it went, so the Inbox draws "In your rotation as <slot>".
export async function addCaptureToRotation(vaultPath, id, slot) {
  const record = await getRecord(id);
  if (!record || record.kind !== 'recipe-video') throw new Error('that is not a recipe capture');
  const r = record.receipt || {};
  if (!r.saved || !r.recipeId) throw new Error('that recipe is not saved yet');
  const card = r.cardId ? await getRecord(r.cardId) : null;
  if (card && card.status !== 'filed') throw new Error('that recipe was taken back out of your recipes');
  if (r.rotation?.recordId) {
    const was = await getRecord(r.rotation.recordId);
    if (was?.status === 'filed') throw new Error(`it is already in your rotation as ${r.rotation.label}`);
  }
  const { loadRecipeData } = await import('./recipes.js');
  const { addSlotOption } = await import('./rotation.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const rotation = await addSlotOption(vaultPath, recipes, String(slot || ''), r.recipeId);
  const label = rotation?.labels?.[slot] || slot;
  const now = new Date().toISOString();
  const filed = await createRecord({
    id: randomUUID().slice(0, 8),
    kind: 'recipe-rotation',
    text: `${r.name} in your rotation as ${label}`,
    source: 'capture',
    mode: 'auto',
    status: 'filed',
    auto: false,
    createdAt: now,
    filedAt: now,
    parentId: id,
    destination: `Rotation · ${label}`,
    undoData: { route: 'rotation-option', slot, recipeId: r.recipeId, name: r.name, label },
    decision: { route: 'rotation-option', confidence: 'high', title: `In your rotation as ${label}`, reason: 'His tap on the capture receipt.', payload: { slot, recipeId: r.recipeId } },
  });
  await updateRecord(id, { receipt: { ...r, rotation: { recordId: filed.id, slot, label } } });
  return { record: filed, rotation };
}

// KEEP AS A LINK (mockup 146 frame 6). A recipe link that could not be read
// is kept on its record already; this files it as a note in his vault (the
// link, where it came from, and why it was not read), so it is somewhere he
// looks, with Undo. Nothing about the recipe is guessed.
export async function keepAsLink(vaultPath, id) {
  const record = await getRecord(id);
  if (!record || record.kind !== 'recipe-video') throw new Error('that is not a recipe link');
  if (record.status !== 'error' && record.status !== 'failed') throw new Error('only a link that could not be read is kept this way');
  const url = (String(record.text || '').match(/https?:\/\/\S+/) || [])[0];
  if (!url) throw new Error('this record has no link to keep');
  const { linkHost, passed } = await import('./captureStages.js');
  const host = record.host || linkHost(url) || 'a site';
  const why = record.stages?.read?.cause || record.error || null;
  const title = `Recipe link from ${host}`;
  const decision = {
    route: 'note', confidence: 'high', title, by: 'him',
    reason: 'You kept it as a link: the recipe in it was not read.',
    payload: { title, body: `${url}\n\nNot read as a recipe${why ? `: ${String(why).replace(/\.$/, '')}` : ''}. Send it again to try once more.` },
  };
  const { destination, undo } = await fileDecision(vaultPath, decision);
  return updateRecord(id, { status: 'filed', decision, destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, error: null, keptAsLink: true, ...passed(record, 'saved', { destination }) });
}

// THE TAG MOVES IT (18 Oct 2026, mockup 103). His ask: "a tag that
// identifies this as a shopping list item just in case I realise that nova is
// interpreting it wrong and I have to add more information that would therefore
// capture this information to somewhere different". A capture he re-files:
// - `route` (his pick from the sheet): code builds that place's payload from
//   his own words (lib/captureLocal.js decisionFor) — no model needed;
// - `detail` alone: his words plus the detail are sorted again (code first,
//   then the model), the way a new capture is.
// Whatever it was filed as is undone first, in the same step, so it never sits
// in two places. The record keeps its id: one row, one tag, one Undo.
export async function rerouteRecord(vaultPath, id, { route = null, detail = '' } = {}) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  if (record.kind) throw new Error('only a capture can be moved');
  if (!['filed', 'pending', 'error'].includes(record.status)) throw new Error('this capture can no longer be moved');
  const { decisionFor, REROUTES, classifyLocal } = await import('./captureLocal.js');
  const extra = String(detail || '').trim().slice(0, 300);
  if (route && !REROUTES.includes(route)) throw new Error(`"${route}" is not a place a capture can go`);
  if (!route && !extra) throw new Error('pick a place, or add a detail');
  let decision = null;
  if (route) {
    const raw = decisionFor(route, record.text, new Date(), 'You moved it here', extra);
    if (!raw) throw new Error(route === 'reminder' ? 'Say when, e.g. "tomorrow 9am", in the detail line' : 'nothing to file');
    decision = { ...normalizeDecision(raw), by: 'him' };
  }
  if (record.status === 'filed' && record.undoData) await undoFiling(vaultPath, record.undoData);
  const text = extra && !route ? `${record.text}\n${extra}` : record.text;
  if (!decision) {
    const raw = await classifyLocal(text);
    if (raw) decision = { ...normalizeDecision(raw), by: 'code' };
  }
  if (!decision) {
    // his detail needs reading: the model sorts it again on the same record
    const updated = await updateRecord(id, { text, status: 'classifying', decision: null, destination: null, undoData: null, filedAt: null, error: null, movedAt: new Date().toISOString() });
    runClassification(vaultPath, updated);
    return updated;
  }
  const { destination, undo } = await fileDecision(vaultPath, decision);
  return updateRecord(id, { text, status: 'filed', decision, destination, undoData: undo, filedAt: new Date().toISOString(), auto: false, error: null, movedAt: new Date().toISOString() });
}

// REDO (6 Dec 2026, mockup 124: the rehearsal's receipt reads "Taken off
// your row. Redo" after its Undo). Only a record whose route keeps what its
// undo removed can be put back, and it comes back exactly: the record is
// filed again with the same undoData, so its Undo works again. The routes:
// an ad hoc rehearsal for his focus (practice-session with adhoc).
export const REDO_ROUTES = Object.freeze(['practice-session']);
export async function redoRecord(vaultPath, id) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  if (record.status !== 'undone' || !record.undoData) throw new Error('only something you undid can be put back');
  const u = record.undoData;
  if (!REDO_ROUTES.includes(u.route) || !u.adhoc) throw new Error('that one cannot be put back; undo is its only way back');
  const { redoPracticeSession } = await import('./practice.js');
  const summary = await redoPracticeSession(vaultPath, u);
  return updateRecord(id, { status: 'filed', undoneAt: null, undoSummary: null, redoneAt: new Date().toISOString(), redoSummary: summary });
}

// REOPEN (25 Sep 2026). A "no" had no way back: the deck's ✕, or a
// mis-tap, closed a Coach question for good. The first time it mattered it
// was a test of the deck itself declining one of his real cards. Everything
// writeable is undoable, so a Coach change he turned down, or approved and
// then undid, can be asked again: it returns to pending exactly as it was
// raised. Coach cards only (a training check's dismiss feeds consumers of
// its own), never a system discard (expired, retried), never a plan's step
// (its plan has already moved on), and never a filed change (undo it first,
// so the plan is put back before the question is).
export async function reopenRecord(id, { now = new Date() } = {}) {
  const record = await getRecord(id);
  if (!record) throw new Error('inbox record not found');
  const coachCard = record.kind === 'coach-program' || COACH_ROUTES.includes(record.decision?.route);
  // a pain check's "no" (his yes, 15 Nov 2026: a mis-tap must not close it for good)
  const painCheck = record.kind === 'pain-check';
  // a weekly check-in card (mockup 136): a newer Monday retired it, or he
  // said yes or no and pressed Undo; either way it waits on him again
  const checkinCard = record.source === 'fuel-review';
  const retiredCheckin = checkinCard && record.status === 'discarded' && !!record.retiredBy;
  const hisAnswer = (record.status === 'discarded' && !record.expired && record.reason !== 'retried') || record.status === 'undone';
  if (!(coachCard || painCheck || checkinCard) || !hisAnswer) throw new Error('only a Coach change, a pain check or a check-in card you turned down or undid can be reopened');
  if (record.parentPlanId) throw new Error('its plan has already moved on');
  if (retiredCheckin && record.retiredWhy === 'replaced') throw new Error('a newer check-in replaced this card with its own numbers, so answer that one');
  // one waiting check-in card at a time, the newest: putting an older one back
  // beside it would let a yes apply the older week's numbers (review, 13 Dec)
  if (checkinCard && (await listRecords()).some((x) => x.source === 'fuel-review' && x.status === 'pending' && x.id !== id && String(x.createdAt) > String(record.createdAt))) {
    throw new Error('a newer check-in card is waiting, so answer that one first');
  }
  // the Undo's own day: a check-in card he put back is decided again only by
  // a Monday newer than this Undo. It held the retiring Monday's date, so an
  // Undo pressed after a newer run was reversed within the half hour, and a
  // card he had declined or undone held no date at all (review, 13 Dec).
  const { localDateISO } = await import('./localDate.js');
  return updateRecord(id, {
    status: 'pending', reopenedAt: now.toISOString(), error: null,
    discardedAt: null, declineReason: null, filedAt: null, destination: null,
    undoData: null, applySummary: null, undoneAt: null, undoSummary: null,
    // a pain check asked again may be read out again, once
    ...(painCheck ? { spokenAt: null } : {}),
    ...(checkinCard ? { keptAfter: localDateISO(now) } : {}),
    ...(retiredCheckin ? { retiredBy: null, discardReason: null } : {}),
  });
}

// THE THIRD VERB (23 Sep 2026, his "sure, we can try it"): between approve
// and discard there was no way to say "I have seen this and I am not deciding
// yet". Borrowed from Bot Crossing's Viewed. A seen record is STILL PENDING —
// it still waits for his call, still counts in the gate and the badge — it
// just stops being NEW: the Home line, and one day the Org Map's marker, can
// tell "15 waiting" from "3 you have not looked at". Operational metadata in
// server/data, never the vault; reversible with the same call.
// THE READ SIGNAL (audit #4): 0 of 184 auto-delivered records carried a seenAt,
// because this refused everything not pending, so whether he reads a brief was
// unknowable. A record that delivered itself now takes one stamp, the first
// time he opens where it landed, with `via` saying where: home, journal, or
// opened (he expanded the card). It is a measure, so it never clears.
export async function setSeen(id, seen = true, { now = Date.now(), via = null } = {}) {
  const record = await getRecord(id);
  if (!record) throw new Error('record not found');
  if (record.status === 'filed' && record.auto) {
    if (!seen || record.seenAt) return record;
    return updateRecord(id, { seenAt: new Date(now).toISOString(), seenVia: via || 'app' });
  }
  if (record.status !== 'pending') throw new Error('only a pending record can be marked seen');
  return updateRecord(id, { seenAt: seen ? new Date(now).toISOString() : null });
}
