// THE VERBS — Nova's action registry, and the front door's fast path.
//
// His brief (6 Sep 2026, the Astra reel): every feature reachable by one
// natural sentence, spoken or typed, with delegation invisible and no
// awkward waiting. Speech already reached capture, dispatch and coaching
// edits; it did not reach the ordinary state changes he makes with his
// thumb fifty times a day — ticking a to-do, checking off the eggs, marking
// lunch eaten, marking a priority done. This file is where those become
// words.
//
// The doctrine holds exactly as it does everywhere else:
//   models decide, code acts — the model (or the grammar below) NAMES a verb
//     and its arguments; only the tested `run` here writes;
//   everything writeable is undoable — every act lands a receipt on the
//     inbox rails with undoData, so the strip's Undo and the Inbox's undo
//     are the same rail;
//   honest degradation — a name that matches nothing, or two things, is
//     said back to him; nothing is guessed.
//
// Two ways in, one registry:
//   1. parseCommand(text) — a strict deterministic grammar for the
//      high-frequency verbs. A hit runs in well under a second and the
//      model is never spawned (the Reflex Layer's rule, applied to doing).
//   2. ACT {"verb":…,"args":{…}} — the conversational model's directive for
//      everything the grammar is too strict to catch. Same validation, same
//      resolution, same receipt.
//
// Tiers: 'act' verbs run immediately (reversible, cheap, his intent is
// plain). 'confirm' verbs land PENDING and take his yes — the same spoken
// yes that approves a proposal.

import { randomUUID } from 'node:crypto';
import { bareOpen, webTarget } from '../../src/macTargets.js';
// EVERY DOOR, ONE NOVA (1 Oct 2026): the jobs — capture, a link filed, a
// recipe imported, a video watched or analysed, research, a briefing, a book,
// practice, a screen, the Inbox's yes and undo — are verbs in this registry
// too, defined in lib/verbJobs.js with their own grammar.
import { JOB_VERBS, parseJobCommand, screenFor, probeCard } from './verbJobs.js';
// the one alias map checks.js computes from — a "check X" whose X is on this
// list is a SURE command (present data or not); anything else is a PROBE
// candidate, a command only if it turns out to name a real lift
import { CHECK_ALIASES } from './checks.js';
// PROJECTS BY VOICE (1 Nov 2026): start, call off, research and watch for a
// project, in the same registry (lib/projectVerbs.js)
import { PROJECT_VERBS } from './projectVerbs.js';

const SLOTS = ['preworkout', 'breakfast', 'lunch', 'dinner', 'snack', 'extra'];
const TODO_CATS = ['personal', 'work', 'fitness', 'errands', 'later'];

// ---------------------------------------------------------------- names

// Spoken names are approximate. Score every candidate against the query,
// keep the best; a tie between two DIFFERENT things is an ambiguity he
// resolves, never a coin toss.
export function normaliseName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[“”"'’]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|a|an|my|some|of|off|to|please|pls)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchName(candidates, query, { label = (c) => c.name } = {}) {
  const q = normaliseName(query);
  if (!q) return { hit: null, why: 'no name given' };
  const qTokens = q.split(' ').filter(Boolean);
  const scored = candidates.map((c) => {
    const name = normaliseName(label(c));
    if (!name) return { c, score: 0 };
    if (name === q) return { c, score: 4 };
    const nTokens = name.split(' ');
    if (name.startsWith(q) || name.endsWith(q)) return { c, score: 3 };
    if (qTokens.every((t) => nTokens.includes(t))) return { c, score: 2.5 };
    if (qTokens.every((t) => name.includes(t))) return { c, score: 2 };
    if (nTokens.every((t) => qTokens.includes(t))) return { c, score: 1.5 };
    // every real word he said must be in the name — "call mum" must never
    // match "Call the dentist" just because they share a verb
    const real = qTokens.filter((t) => t.length > 2);
    return { c, score: real.length && real.every((t) => nTokens.includes(t)) ? 1 : 0 };
  }).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
  if (!scored.length) return { hit: null, why: `nothing called "${query}"` };
  const top = scored[0].score;
  const tied = scored.filter((s) => s.score === top);
  if (tied.length > 1 && top < 4) {
    return { hit: null, ambiguous: tied.map((s) => label(s.c)), why: `"${query}" could be ${tied.map((s) => `"${label(s.c)}"`).join(' or ')} — which one?` };
  }
  return { hit: tied[0].c, score: top };
}

const say = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// -------------------------------------------------------------- registry

// Each verb: id · what it is for (the model reads this) · args (the model's
// contract) · tier · run(vaultPath, args) → { destination, undo, said }
// · undo(vaultPath, undo) → summary. `run` resolves names itself and throws
// in his words when it cannot.
const VERBS = {};
function verb(def) { VERBS[def.id] = def; }

async function todoLib() { return import('./todos.js'); }
async function shopLib() { return import('./shoppingList.js'); }
async function rotationLibs() {
  const [{ loadRecipeData }, rot] = await Promise.all([import('./recipes.js'), import('./rotation.js')]);
  return { loadRecipeData, ...rot };
}

async function openTodo(vaultPath, text, { wantChecked = false } = {}) {
  const { listTodos } = await todoLib();
  const { items } = await listTodos(vaultPath);
  const pool = items.filter((t) => !!t.checked === wantChecked);
  const m = matchName(pool, text, { label: (t) => t.text });
  if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no ${wantChecked ? 'ticked' : 'open'} to-do called "${say(text)}"`);
  return m.hit;
}

// HIS WORDS CLOSE A CONCERN (audit #2, his three closures of the shoulder).
// The door (lib/concernClose.js hearClosure) calls this for the sentences code
// can read; the model's ACT reaches it for the ones it cannot.
verb({
  id: 'injury.close', tier: 'act',
  describe: 'close a concern in his Injury Log, only when HE says it is fine, gone, or to ignore it; never on your own reading',
  args: { area: 'the body area, in his words', ids: 'optional: the entry ids, when code already found them' },
  async run(vaultPath, args) {
    const { closeArea } = await import('./concernClose.js');
    const { ids, area } = await closeArea(vaultPath, args);
    return { destination: `Injury Log — closed ${area}`, said: `Closed ${area} in your Injury Log. Say undo if that's wrong.`, undo: { verb: 'injury.close', ids, area } };
  },
  async undo(vaultPath, u) {
    const { reopenInjuries } = await import('./injuryLog.js');
    await reopenInjuries(vaultPath, u.ids);
    return `${u.area} is open in your Injury Log again`;
  },
});

// HIS CROSS ON "WHAT NOVA BELIEVES" (lib/beliefs.js). Only his tap on that page
// reaches this: it is hidden from the model's catalogue, because a model must
// never decide that something he told Nova has stopped being true.
verb({
  id: 'belief.drop', tier: 'act', modelHidden: true,
  describe: 'stop acting on one belief on the What Nova believes page, only when HE crosses it out',
  args: { id: 'the belief id from the What Nova believes page' },
  async run(vaultPath, args) {
    const { dropBelief } = await import('./beliefs.js');
    return dropBelief(vaultPath, String(args.id));
  },
  async undo(vaultPath, u) {
    const { undoDrop } = await import('./beliefs.js');
    return undoDrop(vaultPath, u);
  },
});

verb({
  id: 'todo.done', tier: 'act',
  describe: 'tick a to-do off his list', args: { text: 'the to-do, in his words' },
  async run(vaultPath, args) {
    const { toggleTodo } = await todoLib();
    const item = await openTodo(vaultPath, args.text, { wantChecked: false });
    const after = await toggleTodo(vaultPath, item.raw);
    const now = after.items.find((t) => t.text === item.text && t.checked);
    return { destination: `To-Do — ticked "${item.text}"`, said: `Ticked off "${item.text}".`, undo: { verb: 'todo.done', raw: now?.raw || null, text: item.text } };
  },
  async undo(vaultPath, u) {
    const { listTodos, toggleTodo } = await todoLib();
    const { items } = await listTodos(vaultPath);
    const item = items.find((t) => t.raw === u.raw) || items.find((t) => t.text === u.text && t.checked);
    if (!item) throw new Error(`"${u.text}" is no longer ticked`);
    await toggleTodo(vaultPath, item.raw);
    return `put "${u.text}" back on the list`;
  },
});

verb({
  id: 'todo.reopen', tier: 'act',
  describe: 'put a ticked to-do back on the list', args: { text: 'the to-do, in his words' },
  async run(vaultPath, args) {
    const { toggleTodo } = await todoLib();
    const item = await openTodo(vaultPath, args.text, { wantChecked: true });
    const after = await toggleTodo(vaultPath, item.raw);
    const now = after.items.find((t) => t.text === item.text && !t.checked);
    return { destination: `To-Do — reopened "${item.text}"`, said: `"${item.text}" is back on the list.`, undo: { verb: 'todo.reopen', raw: now?.raw || null, text: item.text } };
  },
  async undo(vaultPath, u) {
    const { listTodos, toggleTodo } = await todoLib();
    const { items } = await listTodos(vaultPath);
    const item = items.find((t) => t.raw === u.raw) || items.find((t) => t.text === u.text && !t.checked);
    if (!item) throw new Error(`"${u.text}" is not open any more`);
    await toggleTodo(vaultPath, item.raw);
    return `ticked "${u.text}" off again`;
  },
});

verb({
  id: 'todo.move', tier: 'act',
  describe: 'move a to-do to another category', args: { text: 'the to-do, in his words', category: TODO_CATS.join('|') },
  async run(vaultPath, args) {
    const cat = String(args.category || '').toLowerCase().replace(/s$/, '').replace(/^errand$/, 'errands');
    if (!TODO_CATS.includes(cat)) throw new Error(`"${args.category}" isn't a to-do category (${TODO_CATS.join(', ')})`);
    const { setTodoCategory } = await todoLib();
    const item = await openTodo(vaultPath, args.text);
    if (item.category === cat) throw new Error(`"${item.text}" is already under ${cat}`);
    const after = await setTodoCategory(vaultPath, item.raw, cat);
    const now = after.items.find((t) => t.text === item.text);
    return { destination: `To-Do — "${item.text}" → ${cat}`, said: `Moved "${item.text}" to ${cat}.`, undo: { verb: 'todo.move', raw: now?.raw || null, text: item.text, prior: item.category } };
  },
  async undo(vaultPath, u) {
    const { listTodos, setTodoCategory } = await todoLib();
    const { items } = await listTodos(vaultPath);
    const item = items.find((t) => t.raw === u.raw) || items.find((t) => t.text === u.text);
    if (!item) throw new Error(`"${u.text}" is no longer on the list`);
    await setTodoCategory(vaultPath, item.raw, u.prior);
    return `moved "${u.text}" back to ${u.prior}`;
  },
});

async function shoppingItem(vaultPath, name, { wantChecked = null } = {}) {
  const { loadShoppingList } = await shopLib();
  const { items } = await loadShoppingList(vaultPath);
  const pool = wantChecked == null ? items : items.filter((i) => !!i.checked === wantChecked);
  const m = matchName(pool, name);
  if (!m.hit) {
    if (m.ambiguous) throw new Error(m.why);
    const state = wantChecked == null ? '' : wantChecked ? 'ticked ' : 'unticked ';
    throw new Error(`there's no ${state}"${say(name)}" on the shopping list`);
  }
  return m.hit;
}

verb({
  id: 'shopping.done', tier: 'act',
  describe: 'tick an item off the shopping list', args: { item: 'the item, in his words' },
  async run(vaultPath, args) {
    const { toggleItem } = await shopLib();
    const it = await shoppingItem(vaultPath, args.item, { wantChecked: false });
    await toggleItem(vaultPath, it.id, true);
    return { destination: `Shopping — ticked ${it.name}`, said: `Ticked off ${it.name}.`, undo: { verb: 'shopping.done', id: it.id, name: it.name } };
  },
  async undo(vaultPath, u) { const { toggleItem } = await shopLib(); await toggleItem(vaultPath, u.id, false); return `unticked ${u.name}`; },
});

verb({
  id: 'shopping.undone', tier: 'act',
  describe: 'untick a shopping item', args: { item: 'the item, in his words' },
  async run(vaultPath, args) {
    const { toggleItem } = await shopLib();
    const it = await shoppingItem(vaultPath, args.item, { wantChecked: true });
    await toggleItem(vaultPath, it.id, false);
    return { destination: `Shopping — unticked ${it.name}`, said: `${it.name} is back on the list.`, undo: { verb: 'shopping.undone', id: it.id, name: it.name } };
  },
  async undo(vaultPath, u) { const { toggleItem } = await shopLib(); await toggleItem(vaultPath, u.id, true); return `ticked ${u.name} again`; },
});

verb({
  id: 'shopping.qty', tier: 'act',
  describe: 'set how many of a shopping item', args: { item: 'the item, in his words', qty: '1-99' },
  async run(vaultPath, args) {
    const { setItemQty, normalizeQty, MAX_QTY } = await shopLib();
    const qty = Number(args.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new Error(`the quantity has to be 1 to ${MAX_QTY}`);
    const it = await shoppingItem(vaultPath, args.item);
    const prior = normalizeQty(it.qty);
    await setItemQty(vaultPath, it.id, qty);
    return { destination: `Shopping — ${it.name} × ${qty}`, said: `${it.name}: ${qty}.`, undo: { verb: 'shopping.qty', id: it.id, name: it.name, prior } };
  },
  async undo(vaultPath, u) { const { setItemQty } = await shopLib(); await setItemQty(vaultPath, u.id, u.prior); return `${u.name} back to ${u.prior}`; },
});

verb({
  id: 'shopping.clear', tier: 'confirm',
  describe: 'clear the whole shopping list (asks first)', args: {},
  async run(vaultPath) {
    const { clearAll } = await shopLib();
    const cleared = await clearAll(vaultPath, { via: 'voice' });
    if (!cleared.length) throw new Error('the shopping list is already empty');
    return { destination: `Shopping — cleared ${cleared.length} item${cleared.length === 1 ? '' : 's'}`, said: `Cleared the list — ${cleared.length} item${cleared.length === 1 ? '' : 's'}.`, undo: { verb: 'shopping.clear', items: cleared } };
  },
  async undo(vaultPath, u) { const { restoreItems } = await shopLib(); await restoreItems(vaultPath, u.items); return `restored ${u.items.length} item${u.items.length === 1 ? '' : 's'}`; },
});

// A spoken slot resolves against the day's real slots — the standard four
// AND any extra meal he has added (rotation v2), by key or by label.
// "pre workout" / "pre-workout" / "meal one" are what he says; the keys stay
// preworkout / breakfast / lunch / dinner (13 Oct 2026).
const SPOKEN_SLOT = { 'pre workout': 'preworkout', 'pre-workout': 'preworkout', preworkout: 'preworkout', 'meal one': 'breakfast', 'meal 1': 'breakfast', 'meal two': 'lunch', 'meal 2': 'lunch', 'meal three': 'dinner', 'meal 3': 'dinner' };
function resolveSlot(rotation, slotRaw) {
  const said = String(slotRaw || '').toLowerCase().replace(/^(my|the)\s+/, '').trim();
  const want = SPOKEN_SLOT[said] || said;
  if (!want) throw new Error('which meal?');
  const keys = rotation.order || SLOTS;
  if (keys.includes(want)) return want;
  const m = matchName(keys.map((k) => ({ key: k, name: rotation.labels?.[k] || k })), want);
  if (!m.hit) throw new Error(m.ambiguous ? m.why : `"${slotRaw}" isn't a meal slot (${keys.map((k) => rotation.labels?.[k] || k).join(', ')})`);
  return m.hit.key;
}

async function setEaten(vaultPath, slotRaw, flag) {
  const { loadRecipeData, loadRotation, setSlotConsumed } = await rotationLibs();
  const { recipes } = await loadRecipeData(vaultPath);
  const before = await loadRotation(vaultPath, recipes);
  const slot = resolveSlot(before, slotRaw);
  const s = before.slots?.[slot];
  if (!s) throw new Error(`${slot} has no recipe in today's rotation`);
  const prior = !!s.consumed;
  if (prior === flag) throw new Error(`${slot} (${s.name}) is already marked ${flag ? 'eaten' : 'not eaten'}`);
  await setSlotConsumed(vaultPath, recipes, slot, flag);
  return { slot, label: before.labels?.[slot] || slot, name: s.name, prior };
}

verb({
  id: 'meal.eaten', tier: 'act',
  describe: "mark one of today's rotation meals as eaten", args: { slot: SLOTS.join('|') },
  async run(vaultPath, args) {
    const r = await setEaten(vaultPath, args.slot, true);
    const { withRunningTotal } = await import('./runningTotal.js');
    return { destination: `Rotation — ${r.label} eaten (${r.name})`, said: await withRunningTotal(vaultPath, localDay(), `${r.label[0].toUpperCase()}${r.label.slice(1)} logged as eaten — ${r.name}.`), undo: { verb: 'meal.eaten', slot: r.slot, name: r.name } };
  },
  async undo(vaultPath, u) { await setEaten(vaultPath, u.slot, false); return `${u.slot} is not eaten again`; },
});

verb({
  id: 'meal.uneaten', tier: 'act',
  describe: "un-mark a meal that was marked eaten by mistake", args: { slot: SLOTS.join('|') },
  async run(vaultPath, args) {
    const r = await setEaten(vaultPath, args.slot, false);
    return { destination: `Rotation — ${r.label} not eaten (${r.name})`, said: `${r.label} unmarked.`, undo: { verb: 'meal.uneaten', slot: r.slot, name: r.name } };
  },
  async undo(vaultPath, u) { await setEaten(vaultPath, u.slot, true); return `${u.slot} marked eaten again`; },
});

async function todaysPlan() {
  const { listRecords } = await import('./inboxStore.js');
  const { localDate } = await import('./localDate.js').catch(() => ({ localDate: null }));
  const today = localDate ? localDate(new Date()) : new Date().toISOString().slice(0, 10);
  const plans = (await listRecords())
    .filter((r) => r.kind === 'plan-today' && Array.isArray(r.decision?.payload?.priorities) && String(r.createdAt || '').slice(0, 10) === today)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return plans[0] || null;
}

verb({
  id: 'plan.priority', tier: 'act',
  describe: "mark one of today's plan priorities done or skipped", args: { priority: 'the priority, in his words', outcome: 'done|skipped' },
  async run(vaultPath, args) {
    const outcome = String(args.outcome || '').toLowerCase().replace(/^skip$/, 'skipped');
    if (!['done', 'skipped'].includes(outcome)) throw new Error('a priority is marked done or skipped');
    const plan = await todaysPlan();
    if (!plan) throw new Error("there's no plan for today to mark against");
    const priorities = plan.decision.payload.priorities;
    const m = matchName(priorities.map((p, i) => ({ i, name: p.text || p.title || p.label || String(p) })), args.priority);
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `today's plan has no priority like "${say(args.priority)}"`);
    const prior = priorities[m.hit.i].outcome || null;
    if (prior === outcome) throw new Error(`"${m.hit.name}" is already ${outcome}`);
    const { setPriorityOutcome } = await import('./planToday.js');
    await setPriorityOutcome(plan.id, m.hit.i, outcome, { vaultPath });
    return { destination: `Today's plan — "${m.hit.name}" ${outcome}`, said: `"${m.hit.name}" marked ${outcome}.`, undo: { verb: 'plan.priority', recordId: plan.id, index: m.hit.i, name: m.hit.name, prior } };
  },
  async undo(vaultPath, u) {
    const { setPriorityOutcome } = await import('./planToday.js');
    await setPriorityOutcome(u.recordId, u.index, u.prior, { vaultPath });
    return `"${u.name}" back to ${u.prior || 'open'}`;
  },
});

verb({
  id: 'plan.run', tier: 'act',
  describe: 'approve and run the plan Nova proposed (the one waiting in the Inbox)', args: {},
  async run(vaultPath) {
    const { listRecords } = await import('./inboxStore.js');
    const plans = (await listRecords()).filter((r) => r.kind === 'plan' && r.status === 'pending')
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const plan = plans[0];
    if (!plan) throw new Error("there's no plan waiting for your approval");
    if (!plan.planOk) throw new Error(`that plan can't run as it stands: ${(plan.blockers || []).join('; ') || 'see the Inbox'}`);
    const { approveRecord } = await import('./inbox.js');
    await approveRecord(vaultPath, plan.id);
    return { destination: `Plan — running "${plan.decision?.title || plan.id}"`, said: 'Running the plan now — one report when it lands.', undo: null };
  },
});

// ---- phase 2: the rest of the read-model state ----

verb({
  id: 'todo.add', tier: 'act',
  describe: 'add a to-do to his list', args: { text: 'the to-do, in his words', category: 'optional: ' + TODO_CATS.join('|') },
  async run(vaultPath, args) {
    const { addTodo } = await todoLib();
    const cat = args.category ? String(args.category).toLowerCase().replace(/^errand$/, 'errands') : undefined;
    if (cat && !TODO_CATS.includes(cat)) throw new Error(`"${args.category}" isn't a to-do category (${TODO_CATS.join(', ')})`);
    const after = await addTodo(vaultPath, args.text, cat);
    const clean = String(args.text).trim().replace(/\s+/g, ' ');
    const item = after.items.find((t) => t.text === clean && !t.checked);
    return { destination: `To-Do — added "${clean}" (${item?.category || cat || 'personal'})`, said: `Added "${clean}" to ${item?.category || 'your list'}.`, undo: { verb: 'todo.add', raw: item?.raw || null, text: clean } };
  },
  async undo(vaultPath, u) {
    const { listTodos } = await todoLib();
    const { withTodoLock, TODO_REL } = await import('./todoLine.js');
    const { readFile, writeFile } = await import('node:fs/promises');
    const pathMod = await import('node:path');
    const { items } = await listTodos(vaultPath);
    const item = items.find((t) => t.raw === u.raw) || items.find((t) => t.text === u.text);
    if (!item) throw new Error(`"${u.text}" is no longer on the list`);
    return withTodoLock(async () => {
      const full = pathMod.join(vaultPath, TODO_REL);
      const raw = await readFile(full, 'utf8');
      if (!raw.includes(item.raw)) throw new Error('that line changed since');
      await writeFile(full, raw.includes(item.raw + '\n') ? raw.replace(item.raw + '\n', '') : raw.replace(item.raw, ''), 'utf8');
      return `removed "${u.text}" again`;
    });
  },
});

verb({
  id: 'recipe.slot', tier: 'act',
  describe: "put one of his recipes into a rotation slot for today's plan", args: { slot: SLOTS.join('|'), recipe: 'the recipe, in his words' },
  async run(vaultPath, args) {
    const { loadRecipeData, loadRotation, setRotationSlot } = await rotationLibs();
    const { recipes } = await loadRecipeData(vaultPath);
    const m = matchName(recipes, args.recipe);
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no recipe called "${say(args.recipe)}"`);
    const before = await loadRotation(vaultPath, recipes);
    const slot = resolveSlot(before, args.slot);
    const prior = before.slots?.[slot]?.id || null;
    if (prior === m.hit.id) throw new Error(`${slot} is already ${m.hit.name}`);
    await setRotationSlot(vaultPath, recipes, slot, m.hit.id);
    const label = before.labels?.[slot] || slot;
    return { destination: `Rotation — ${label}: ${m.hit.name}`, said: `${label[0].toUpperCase()}${label.slice(1)} is now ${m.hit.name}.`, undo: { verb: 'recipe.slot', slot, prior, priorName: before.slots?.[slot]?.name || null, name: m.hit.name } };
  },
  async undo(vaultPath, u) {
    const { loadRecipeData, setRotationSlot } = await rotationLibs();
    const { recipes } = await loadRecipeData(vaultPath);
    await setRotationSlot(vaultPath, recipes, u.slot, u.prior);
    return u.prior ? `${u.slot} back to ${u.priorName}` : `${u.slot} cleared again`;
  },
});

// COOKED PORTIONS (rotation v2, 7 Sep): "I cooked eight burrito bowls" adds
// to what is in the fridge; "six burrito bowls left" sets it. Ticking a meal
// eaten takes one off (rotation.js); undo puts the count back as it was.
async function portionTarget(vaultPath, recipeRaw) {
  const { loadRecipeData } = await rotationLibs();
  const { recipes } = await loadRecipeData(vaultPath);
  const m = matchName(recipes, recipeRaw);
  if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no recipe called "${say(recipeRaw)}"`);
  return m.hit;
}
verb({
  id: 'meal.cooked', tier: 'act',
  describe: 'add cooked portions of a recipe to what is in the fridge', args: { recipe: 'the recipe, in his words', portions: 'how many, 1-500' },
  async run(vaultPath, args) {
    const n = Number(args.portions);
    if (!Number.isInteger(n) || n < 1 || n > 500) throw new Error('how many portions? (1 to 500)');
    const r = await portionTarget(vaultPath, args.recipe);
    const { adjustPortions } = await import('./portions.js');
    const out = await adjustPortions(vaultPath, r.id, n, { name: r.name, why: 'cooked' });
    return { destination: `Portions — ${r.name}: ${out.prior ?? 0} → ${out.count}`, said: `${out.count} ${r.name} in the fridge${out.prior ? ` (was ${out.prior})` : ''}.`, undo: { verb: 'meal.cooked', recipeId: r.id, name: r.name, prior: out.prior } };
  },
  async undo(vaultPath, u) {
    const { setPortions, clearPortions } = await import('./portions.js');
    if (u.prior == null) { await clearPortions(vaultPath, u.recipeId); return `${u.name} is uncounted again`; }
    await setPortions(vaultPath, u.recipeId, u.prior); return `${u.name} back to ${u.prior}`;
  },
});
verb({
  id: 'meal.portions', tier: 'act',
  describe: 'set how many portions of a recipe are left', args: { recipe: 'the recipe, in his words', count: '0-500' },
  async run(vaultPath, args) {
    const n = Number(args.count);
    if (!Number.isInteger(n) || n < 0 || n > 500) throw new Error('how many are left? (0 to 500)');
    const r = await portionTarget(vaultPath, args.recipe);
    const { setPortions } = await import('./portions.js');
    const out = await setPortions(vaultPath, r.id, n, { name: r.name });
    return { destination: `Portions — ${r.name}: ${n} left`, said: n === 0 ? `${r.name} is out — the rotation shows it red until you cook more.` : `${n} ${r.name} left.`, undo: { verb: 'meal.portions', recipeId: r.id, name: r.name, prior: out.prior } };
  },
  async undo(vaultPath, u) {
    const { setPortions, clearPortions } = await import('./portions.js');
    if (u.prior == null) { await clearPortions(vaultPath, u.recipeId); return `${u.name} is uncounted again`; }
    await setPortions(vaultPath, u.recipeId, u.prior); return `${u.name} back to ${u.prior}`;
  },
});

verb({
  id: 'journal.add', tier: 'act',
  describe: "write a line into today's journal", args: { text: 'the entry, in his words' },
  async run(vaultPath, args) {
    const { addEntry } = await import('./journal.js');
    const text = String(args.text).trim();
    // his line, said to Nova: the one verb whose words are his own
    const saved = await addEntry(vaultPath, { text, author: 'hayden', category: 'personal', label: 'Said to Nova' });
    // undo names the section the way removeEntry finds it: the page's own
    // (local) date and the entry's time. It carried a UTC date and no time,
    // so it matched nothing and still said it had removed the line.
    return { destination: `Journal — "${text.slice(0, 60)}${text.length > 60 ? '…' : ''}"`, said: 'In your journal.', undo: { verb: 'journal.add', text: saved.text, date: saved.date, time: saved.time } };
  },
  async undo(vaultPath, u) {
    const { removeEntry } = await import('./journal.js');
    const ok = await removeEntry(vaultPath, { date: u.date, time: u.time, text: u.text });
    if (!ok) throw new Error('that journal line has been edited or removed since');
    return 'removed it from the journal';
  },
});

// TELL NOVA HOW IT WENT (mockup 124, plan decision 6). He mentions a try at
// his Leader focus line in passing ("raised the roster thing early, it went
// fine") and it lands as a block under its strand, exactly as the Landed /
// Half / Fell flat tap does, marked as told to Nova. A second try at the same
// line that day replaces the first, never double counts. The receipt is this
// verb's own record (runVerb hands its id in), so Undo is the one rail.
const TRY_WORDS = { landed: 'landed', 'it landed': 'landed', good: 'landed', half: 'half', 'half landed': 'half', partly: 'half', flat: 'flat', 'fell flat': 'flat', 'fell-flat': 'flat', 'did not land': 'flat', "didn't land": 'flat' };
verb({
  id: 'leader.try', tier: 'act',
  describe: 'count a try at his Leader focus line when he says how it went at work: landed, half (half landed) or flat (fell flat)',
  args: { kind: 'landed, half or flat', note: 'optional, what happened, in his words' },
  async run(vaultPath, args, ctx = {}) {
    const kind = TRY_WORDS[String(args.kind || '').toLowerCase().trim()];
    if (!kind) throw new Error(`"${say(args.kind)}" is not how a try went; it landed, half landed or fell flat`);
    const { recordTry } = await import('./leaderGrowth.js');
    const out = await recordTry(vaultPath, { kind, note: typeof args.note === 'string' ? args.note : '', via: 'nova' }, { receipt: false, receiptId: ctx.recordId || null });
    return {
      destination: `Counted as a try: ${out.said}.`,
      said: `Counted under ${out.said}.`,
      undo: { tryId: out.undoData.tryId, replaced: out.undoData.replaced },
    };
  },
  async undo(vaultPath, u) {
    const { undoGrowth } = await import('./leaderGrowth.js');
    return undoGrowth(vaultPath, { route: 'leader-try', tryId: u.tryId, replaced: u.replaced || null });
  },
});

verb({
  id: 'stash.add', tier: 'act',
  describe: 'stash a link under one of his Stash categories', args: { url: 'the link', name: 'what it is, a few words', category: 'the Stash category, in his words' },
  async run(vaultPath, args) {
    const { loadStash, addStashItem } = await import('./stash.js');
    const { categories } = await loadStash(vaultPath);
    const m = matchName(categories, args.category);
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no Stash category called "${say(args.category)}"${categories.length ? ` (you have ${categories.map((c) => c.name).join(', ')})` : ''}`);
    const url = String(args.url).trim();
    await addStashItem(vaultPath, { category: m.hit.name, name: args.name, url });
    const after = await loadStash(vaultPath);
    const item = (after.categories.find((c) => c.name === m.hit.name)?.items || []).find((i) => i.url === url);
    return { destination: `Stash — ${m.hit.name}: ${args.name}`, said: `Stashed under ${m.hit.name}.`, undo: item?.raw ? { verb: 'stash.add', raw: item.raw, name: String(args.name) } : null };
  },
  async undo(vaultPath, u) {
    const { removeStashItem } = await import('./stash.js');
    await removeStashItem(vaultPath, u.raw);
    return `took "${u.name}" back out of the Stash`;
  },
});

// HIS NOTION WISHLIST (29 Oct 2026). The add files its OWN record (kind
// 'wishlist', lib/wishlist.js), the same one Quick Capture's add files, so
// this verb lands no second receipt: `receipt: false`, and `extra` hands the
// door that record's id with its Undo and the questions still open.
verb({
  id: 'wishlist.add', tier: 'act', receipt: false,
  describe: 'add a product link to his Notion Wishlist: code reads the name, photo, price and colour off the page, matches his category, and asks only what it could not fill. Use when he says wishlist with a link',
  args: { url: 'the exact product link he gave', said: 'optional — everything else he said with it, verbatim (priority, "this month", a star, a note)' },
  async run(vaultPath, args) {
    const { addFromLink } = await import('./wishlist.js');
    const out = await addFromLink(vaultPath, { url: String(args.url).trim(), said: String(args.said || ''), source: 'voice' });
    return {
      destination: out.record.destination,
      said: out.said,
      receipt: false,
      undo: null,
      extra: { recordId: out.record.id, undoable: true, title: `Wishlist — ${out.draft.name}`, wishlist: { recordId: out.record.id, pageUrl: out.pageUrl, questions: out.questions } },
    };
  },
  async undo(vaultPath, u) {
    const { undoRecord } = await import('./inbox.js');
    await undoRecord(vaultPath, u.recordId);
    return 'took it off your Wishlist';
  },
});

verb({
  id: 'wishlist.answer', tier: 'act', receipt: false,
  describe: 'answer the question Nova just asked about a Wishlist add (which category, colour or size), with his word for it — e.g. "clothing", "navy", "medium"',
  args: { value: 'his answer, one of the choices Nova offered', field: 'optional — category|colour|size' },
  async run(vaultPath, args) {
    const { answer, openQuestionRecord } = await import('./wishlist.js');
    const rec = await openQuestionRecord();
    if (!rec) throw new Error('there is no Wishlist question waiting for an answer');
    const out = await answer(rec.id, args.field || null, String(args.value));
    return { destination: `Wishlist — ${out.field}: ${out.value}`, said: out.said, receipt: false, undo: null, extra: { wishlist: { recordId: rec.id, questions: out.questions } } };
  },
});

verb({
  id: 'money.category', tier: 'act',
  describe: 'file a recent transaction under a different category (and remember the merchant)', args: { merchant: 'the transaction, by merchant or words', category: 'Groceries|Eating Out|Transport|Health & Fitness|Subscriptions|Utilities & Bills|Shopping|Entertainment|Income|Other' },
  async run(vaultPath, args) {
    const { listTransactions, setTransactionCategory, CATEGORIES } = await import('./money.js');
    const cat = CATEGORIES.find((c) => c.toLowerCase() === String(args.category || '').toLowerCase().trim());
    if (!cat) throw new Error(`"${args.category}" isn't a money category (${CATEGORIES.join(', ')})`);
    const recent = await listTransactions({ sinceMonths: 2 });
    const m = matchName(recent, args.merchant, { label: (t) => t.merchant || t.description || '' });
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `no recent transaction looks like "${say(args.merchant)}"`);
    if (m.hit.category === cat) throw new Error(`${m.hit.merchant || 'that'} is already under ${cat}`);
    const prior = m.hit.category;
    await setTransactionCategory(m.hit.id, cat);
    return { destination: `Money — ${m.hit.merchant || m.hit.description}: ${prior} → ${cat}`, said: `${m.hit.merchant || 'Done'} filed under ${cat} — and remembered.`, undo: { verb: 'money.category', id: m.hit.id, prior, merchant: m.hit.merchant || '' } };
  },
  async undo(vaultPath, u) {
    const { setTransactionCategory } = await import('./money.js');
    await setTransactionCategory(u.id, u.prior);
    return `${u.merchant || 'it'} back under ${u.prior}`;
  },
});

verb({
  id: 'reminder.set', tier: 'act',
  describe: 'set a reminder at a time (it fires on his phone and watch via iCloud when configured, and as a push here)',
  args: { text: 'what to remind him of', when: 'when, in his words — "in 20 minutes", "at 6", "tomorrow at 7", "friday 9am"' },
  async run(vaultPath, args) {
    const { parseWhen } = await import('./whenParser.js');
    const { createReminder } = await import('./reminders.js');
    const read = parseWhen(String(args.when));
    if (!read) throw new Error(`I couldn't read "${say(args.when)}" as a time — try "in 20 minutes", "at 6", or "tomorrow at 7"`);
    // "set a reminder saturday 9pm FOR dinner" leaves the connector behind
    const text = String(args.text).trim().replace(/^(?:to|for|about|that)\s+/i, '');
    if (!text) throw new Error('a reminder needs something to remind you of');
    const entry = await createReminder({ text, whenISO: read.when.toISOString() });
    const when = read.when.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
    return {
      destination: `Reminder — "${text}" at ${when}`,
      said: `I'll remind you at ${when}${entry?.apple ? '' : entry?.appleError ? ' — here, though iCloud refused it' : ''}.`,
      undo: { verb: 'reminder.set', id: entry.id, text },
    };
  },
  async undo(vaultPath, u) {
    const { removeReminder } = await import('./reminders.js');
    await removeReminder(u.id);
    return `cancelled the reminder for "${u.text}"`;
  },
});

// THE FIRST HAND — his own Shortcuts (lib/hands.js). Confirm-first unless
// he has listed the name as immediate; no undo Nova can do, said plainly.
let handsMod = null;
const hands = () => handsMod;
import('./hands.js').then((m) => { handsMod = m; m.listShortcuts().catch(() => {}); }).catch(() => {});
verb({
  id: 'shortcut.run', tier: 'confirm',
  describe: 'run one of his Shortcuts on the Mac (Messages, HomeKit, Music, Maps — whatever that Shortcut does)',
  args: { name: 'the Shortcut, exact name from the list', input: 'optional text input, or omit' },
  tierFor(args) { return hands()?.immediateShortcuts().includes(String(args.name || '')) ? 'act' : 'confirm'; },
  async resolve(args) {
    const { listShortcuts } = await import('./hands.js');
    const names = await listShortcuts();
    if (!names.length) throw new Error('no Shortcuts are available on the Mac');
    const m = matchName(names.map((n) => ({ name: n })), args.name);
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no Shortcut called "${say(args.name)}"`);
    return { ...args, name: m.hit.name };
  },
  async run(vaultPath, args) {
    const { runShortcut } = await import('./hands.js');
    const r = await runShortcut(args.name, { input: args.input });
    const said = r.output ? `Ran "${r.name}" — it says: ${r.output.slice(0, 160)}` : `Ran "${r.name}".`;
    return { destination: `Shortcut — ran "${r.name}"${r.output ? ` → ${r.output.slice(0, 80)}` : ''}`, said, undo: null };
  },
});


// THE THIRD HAND — the Mac itself (lib/macHand.js; "Clicky", his 22 Sep
// note, built 25 Sep 2026). Opening, playing and turning it down change the
// screen and the room, not his data, so all three are act-tier. Each carries
// its natural inverse as its undo where one exists; opening has none Nova can
// do (closing the window is his click), and the receipt says so.
const macLib = () => import('./macHand.js');
// he is at the Mac → "Paused."; anywhere else → "Paused on your Mac."
const onMac = (ctx) => (ctx?.fromMac ? '' : ' on your Mac');

verb({
  id: 'mac.open', tier: 'act',
  describe: 'open an app, a website or a web address on his Mac, where he can see it — "open Reminders", "open my Stripe dashboard", "open github.com". Name it as he did; never guess an address',
  args: { target: 'the app or site as he named it, or a full https:// address he gave', where: 'optional — "browser" when he said "in my browser"' },
  async run(vaultPath, args, ctx) {
    const { resolveTarget, openTarget } = await macLib();
    const t = await resolveTarget(args.target, { where: args.where === 'browser' ? 'browser' : null });
    await openTarget(t);
    return { destination: `Mac — opened ${t.label}`, said: `Opened ${t.label}${onMac(ctx)}.`, undo: null };
  },
});

verb({
  id: 'mac.music', tier: 'act',
  describe: 'the Music app on his Mac (Apple Music; Spotify is not installed): play or resume, pause, next, previous — or play a song, album, artist or playlist by name',
  args: { action: 'play | pause | next | previous', query: 'optional — what to play, in his words', kind: 'optional — playlist | song | album | artist, when he said which' },
  async run(vaultPath, args, ctx) {
    const action = String(args.action || 'play').toLowerCase().trim();
    const m = await macLib();
    const here = onMac(ctx);
    // "open Spotify and play…" — there is no Spotify on this Mac; say where it went
    const via = args.via === 'spotify' ? 'Spotify isn’t on your Mac, so it’s in Music: ' : '';
    if (action === 'play' && String(args.query || '').trim()) {
      const r = await m.musicPlay(args.query, { kind: args.kind || null });
      const who = r.artist ? ` by ${r.artist}` : '';
      if (r.how === 'catalog') {
        // opened, not playing — Nova does not claim a press it did not make
        return { destination: `Mac — opened "${r.name}"${who} in Music`, said: `${via}${r.name}${who} isn’t in your library, so it’s open in Music${here} — press play.`, undo: null };
      }
      const what = r.how === 'playlist' ? `your ${r.name} playlist` : `${r.name}${who}`;
      return { destination: `Mac — playing ${r.how === 'playlist' ? `the playlist "${r.name}"` : `"${r.name}"${who}`}`, said: `${via}Playing ${what}${here}.`, undo: { action: 'pause' } };
    }
    if (!['play', 'pause', 'next', 'previous'].includes(action)) throw new Error(`I can play, pause, skip or go back — not "${say(action)}"`);
    const now = await m.musicControl(action);
    const track = now?.name ? `${now.name}${now.artist ? `, by ${now.artist}` : ''}` : '';
    const said = action === 'pause' ? `Paused${here}.`
      : action === 'play' ? (track ? `Playing ${track}${here}.` : `Playing${here}.`)
        : (track ? `${track}.` : `${action === 'next' ? 'Skipped' : 'Back one'}${here}.`);
    return {
      destination: `Mac — ${action === 'pause' ? 'paused the music' : action === 'play' ? 'playing' : action === 'next' ? 'next track' : 'previous track'}${track ? ` (${track})` : ''}`,
      said,
      undo: action === 'pause' ? { action: 'play' } : action === 'play' ? { action: 'pause' } : null,
    };
  },
  async undo(vaultPath, u) {
    const { musicControl } = await macLib();
    await musicControl(u.action);
    return u.action === 'play' ? 'the music is playing again' : 'paused the music';
  },
});

verb({
  id: 'mac.volume', tier: 'act',
  describe: "his Mac's volume — the whole Mac, or just the Music app: a level, up or down, or mute and unmute",
  args: { level: 'optional — 0 to 100', change: 'optional — up | down | mute | unmute', by: 'optional — how far to move it, 1 to 100', target: 'optional — mac (default) or music' },
  async run(vaultPath, args, ctx) {
    const { setVolume } = await macLib();
    const target = args.target === 'music' ? 'music' : 'mac';
    const r = await setVolume({ target, level: args.level ?? null, change: args.change || null, by: args.by ?? null });
    const here = onMac(ctx);
    const said = args.change === 'mute' ? `Muted${here}.`
      : args.change === 'unmute' ? `Unmuted${here}.`
        : `${target === 'music' ? 'Music' : 'Volume'} at ${r.after}%${here}.`;
    return {
      destination: `Mac — ${target === 'music' ? 'Music volume' : 'volume'} ${args.change === 'mute' ? 'muted' : args.change === 'unmute' ? 'unmuted' : `${r.before}% → ${r.after}%`}`,
      said,
      undo: { target, level: r.before, muted: r.wasMuted },
    };
  },
  async undo(vaultPath, u) {
    const { restoreVolume } = await macLib();
    await restoreVolume({ target: u.target, level: u.level, muted: !!u.muted });
    return `${u.target === 'music' ? 'Music' : 'volume'} back to ${u.level}%${u.muted ? ', muted' : ''}`;
  },
});

// The Mac grammar. Only claimed when he is AT the Mac (the client says so —
// ctx.fromMac) or names it ("…on my Mac"). From his phone, "pause the music"
// or "open my calendar" most likely means the phone in his hand, which Nova
// cannot touch — so those words go on to the model, which can still ACT on
// the Mac when that is plainly what he means, and says "on your Mac" when it
// does.
const ON_MAC_RE = /\s+(?:on|in)\s+(?:my|the)\s+(?:mac|macbook|computer|laptop)\b/;
const MEDIA_WORDS = /\b(?:video|videos|episode|episodes|podcast|podcasts|clip|clips|documentary|youtube|channel|stream|movie|film|show|trailer)\b/;
const PCT = '(\\d{1,3})\\s*(?:%|percent)?';
const MUSIC_APP = '(?:apple\\s+music|music|itunes|spotify)';

// Away from the Mac, a sentence that IS Mac-shaped ("set the volume to 30")
// returns NOT_HERE: no other verb may grab it either — the shopping list once
// read that as an item called "the volume" — and the model decides.
const NOT_HERE = Symbol('not at the Mac');
function parseMac(qIn, ctx) {
  const named = ON_MAC_RE.test(qIn);
  const q = qIn.replace(ON_MAC_RE, '').trim();
  const hit = parseMacWords(q);
  if (!hit) return null;
  return ctx?.fromMac || named ? hit : NOT_HERE;
}

function parseMacWords(q) {
  let m;

  // OPEN — an app, a site, an address. A bare "open X" whose X is not a site
  // and sounds like media ("open the Diary of a CEO channel") stays the
  // browser hand's, exactly as it was.
  const open = bareOpen(q);
  if (open && (webTarget(open.target) || !MEDIA_WORDS.test(open.target))) {
    return { any: [{ verb: 'mac.open', args: { target: open.target, ...(open.where === 'browser' ? { where: 'browser' } : {}) } }], fallthrough: true };
  }

  // MUSIC
  if (/^(?:(?:play|resume|start)\s+(?:the\s+)?music|play|resume|unpause|un-pause)$/.test(q)) return { verb: 'mac.music', args: { action: 'play' } };
  if (/^(?:pause|stop)\s+(?:the\s+)?(?:music|song|track|tunes)$|^pause$/.test(q)) return { verb: 'mac.music', args: { action: 'pause' } };
  if (/^(?:next|skip)\s+(?:this\s+)?(?:song|track)$|^skip\s+(?:this|it)$|^(?:play\s+)?(?:the\s+)?next\s+(?:song|track)$/.test(q)) return { verb: 'mac.music', args: { action: 'next' } };
  if (/^(?:(?:play\s+)?(?:the\s+)?previous|go\s+back\s+a|back\s+a|last)\s+(?:song|track)$/.test(q)) return { verb: 'mac.music', args: { action: 'previous' } };
  if ((m = q.match(new RegExp(`^(?:open\\s+(?:up\\s+)?(${MUSIC_APP})\\s+and\\s+)?play\\s+(?:me\\s+)?(.+?)(\\s+(?:on|in|from)\\s+${MUSIC_APP})?$`)))) {
    const via = m[1] || '';
    let body = m[2].replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
    if (MEDIA_WORDS.test(body)) return null; // "play the latest episode" is the play lane's
    // "play devil's advocate" is conversation — without a music word the
    // model decides, with the whole sentence in front of it
    const cue = !!via || !!m[3] || /\b(?:song|track|album|playlist|artist|music|tunes)\b/.test(body) || /\s+by\s+/.test(body) || /^some\s+/.test(body);
    if (!cue) return null;
    const kind = /\bplaylist\b/.test(body) ? 'playlist' : /\balbum\b/.test(body) ? 'album' : /\b(?:song|track)\b/.test(body) ? 'song' : /\bartist\b/.test(body) ? 'artist' : null;
    body = body.replace(/^some\s+/, '').replace(/^(?:the|my)\s+/, '').replace(/\b(?:playlist|album|song|track|artist)\b/g, ' ')
      .replace(/^\s*(?:the|my|called|named)\s+/, '').replace(/\s+/g, ' ').trim();
    if (!body || /^(?:music|tunes)$/.test(body)) return { verb: 'mac.music', args: { action: 'play' } };
    return { verb: 'mac.music', args: { action: 'play', query: body, ...(kind ? { kind } : {}), ...(/spotify/.test(via + (m[3] || '')) ? { via: 'spotify' } : {}) } };
  }

  // VOLUME
  const music = (w) => (w === 'music' ? { target: 'music' } : {});
  if ((m = q.match(new RegExp(`^(?:set\\s+|put\\s+|turn\\s+)?(?:the\\s+)?(?:(music|sound|system|mac(?:'s)?)\\s+)?volume\\s+(?:to\\s+|at\\s+)?${PCT}$`)))) return { verb: 'mac.volume', args: { level: Number(m[2]), ...music(m[1]) } };
  if ((m = q.match(new RegExp(`^(?:set|put|turn)\\s+(?:the\\s+)?(music|sound)\\s+(?:volume\\s+)?(?:to|at)\\s+${PCT}$`)))) return { verb: 'mac.volume', args: { level: Number(m[2]), ...music(m[1]) } };
  if ((m = q.match(new RegExp(`^turn\\s+(?:the\\s+)?(music|volume|sound|it)\\s+(up|down)(?:\\s+(?:a\\s+)?(?:bit|little|touch|lot))?(\\s+in\\s+(?:the\\s+)?${MUSIC_APP})?(?:\\s+(to|by))?(?:\\s+${PCT})?$`)))) {
    const target = m[1] === 'music' || m[3] ? 'music' : 'mac';
    const n = m[5] != null ? Number(m[5]) : null;
    const t = target === 'music' ? { target } : {};
    if (n == null) return { verb: 'mac.volume', args: { change: m[2], ...t, ...(/\blot\b/.test(q) ? { by: 30 } : /\b(?:bit|little|touch)\b/.test(q) ? { by: 8 } : {}) } };
    if (m[4] === 'by') return { verb: 'mac.volume', args: { change: m[2], by: n, ...t } };
    return { verb: 'mac.volume', args: { level: n, ...t } };
  }
  if ((m = q.match(/^turn\s+(up|down)\s+(?:the\s+)?(music|volume|sound)$/))) return { verb: 'mac.volume', args: { change: m[1], ...music(m[2]) } };
  if ((m = q.match(/^(?:a\s+(?:bit|little|touch)\s+)?(louder|quieter|softer)(?:\s+please)?$/))) return { verb: 'mac.volume', args: { change: m[1] === 'louder' ? 'up' : 'down' } };
  if ((m = q.match(/^(mute|unmute|un-mute)(?:\s+(?:the\s+)?(?:mac|sound|volume|audio|speakers?))?$/))) return { verb: 'mac.volume', args: { change: m[1] === 'mute' ? 'mute' : 'unmute' } };
  return null;
}

// "…then open my Reminders when you're done to confirm" — Clicky's last
// move, and the receipts doctrine as a gesture: do the thing, then put it in
// front of him. The head runs as any command would; only a head that
// actually ACTED earns the open (a pending proposal has nothing to show yet).
const THEN_OPEN_RE = /^(.+?)(?:,\s*|\s+)(?:and\s+)?then\s+(?:open|show(?:\s+me)?|pull\s+up|bring\s+up)(?:\s+up)?(?:\s+(.*?))?$/i;
export function splitThenOpen(text) {
  const t = String(text || '').trim().replace(/[.!?]+$/, '');
  const m = t.match(THEN_OPEN_RE);
  if (!m) return null;
  let tail = String(m[2] || '')
    .replace(/\b(?:when you'?re (?:done|finished)|once (?:you'?re |it'?s )?done|so (?:that )?i can (?:confirm|check|see)(?: (?:it|that))?|to (?:confirm|check)(?: (?:it|that))?|for me|please)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:up\s+)?(?:my|the)\s+/i, '').trim();
  if (/^(?:it|that|them|this)$/i.test(tail)) tail = '';
  return { head: m[1].trim(), tail };
}
// where "show me" goes when he did not say — the app the thing landed in
const SHOW_FOR = { 'reminder.set': 'Reminders', 'todo.add': 'Obsidian', 'journal.add': 'Obsidian', 'stash.add': 'Obsidian' };


// ---------------------------------------------------------------------------
// PHASE 4 — EDITING WHAT IS ALREADY WRITTEN, BY VOICE.
//
// Every verb before this one CREATES a record. These four change records that
// already exist, and that is a different risk: a wrong create leaves a stray
// line he can see and delete, a wrong edit silently rewrites history and then
// looks like the truth. So all four are `confirm` — they land pending with the
// DIFF as the title ("Protein bar — 20P → 25P"), and only his yes writes.
//
// Two rules hold them honest:
//   1. resolve() finds the thing FIRST, against what is actually written, so a
//      miss is said before he is asked to confirm something Nova can't identify.
//   2. run() re-checks that what it is about to overwrite is still what it
//      showed him. A pending edit that has gone stale REFUSES rather than
//      clobbering — the same rule the staged pass applies to a weave.

const foodLib = () => import('./foodLog.js');
const withRunningTotal = async (...a) => (await import('./runningTotal.js')).withRunningTotal(...a);
const sessionLib = () => import('./workoutSessions.js');

const g = (n) => { const x = Number(n || 0); return Number.isInteger(x) ? String(x) : String(Math.round(x * 10) / 10); };
const macroLine = (m = {}) => `${g(m.p)}P · ${g(m.c)}C · ${g(m.f)}F · ${Math.round(m.kcal || 0)} kcal`;
const sameMacros = (a = {}, b = {}) => ['p', 'c', 'f', 'kcal'].every((k) => Number(a[k] || 0) === Number(b[k] || 0));
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// The named entry in a day's food log — his words against what is logged.
async function findLogEntry(entryRaw, dateRaw) {
  const { getDay } = await foodLib();
  const day = await getDay(String(dateRaw || '').trim() || undefined);
  const entries = day.entries || [];
  if (!entries.length) throw new Error(`nothing is logged for ${day.date}`);
  const want = say(entryRaw);
  // "the last thing I logged" / "that" — the most recent entry, no matching
  if (/^(the )?(last|latest|most recent)( (thing|one|entry|item))?( i logged)?$|^(that|it|this)$/i.test(want)) {
    return { day, entry: entries[entries.length - 1] };
  }
  const m = matchName(entries.map((e) => ({ id: e.id, name: e.name })), want);
  if (!m.hit) throw new Error(m.ambiguous ? m.why : `nothing called "${want}" is logged on ${day.date}`);
  return { day, entry: entries.find((e) => e.id === m.hit.id) };
}

// "make the rice 200 g": the thing he names may be a whole entry or ONE LINE of
// a plate. An entry match wins; failing that, the newest entry holding a line
// by that name is the target and the line comes back with it.
async function findLogTarget(entryRaw, dateRaw, itemRaw) {
  const want = say(entryRaw);
  const isLast = /^(the )?(last|latest|most recent)( (thing|one|entry|item))?( i logged)?$|^(that|it|this)$/i.test(want);
  if (!isLast && !itemRaw) {
    const { getDay } = await foodLib();
    const day = await getDay(String(dateRaw || '').trim() || undefined);
    const entries = day.entries || [];
    // a name that IS an entry's name is that entry; otherwise a line of a
    // plate called that (newest first) beats a loose word match on an entry
    // ("the rice" is the rice line, not "Chicken rice" as a whole)
    const exact = entries.find((e) => e.name.toLowerCase() === want.toLowerCase());
    if (exact) return { day, entry: exact };
    for (const entry of [...entries].reverse()) {
      const m = matchName(entry.items || [], want);
      if (m.hit) return { day, entry, item: m.hit };
    }
  }
  const found = await findLogEntry(entryRaw, dateRaw);
  if (itemRaw) {
    const m = matchName(found.entry.items || [], say(itemRaw));
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `no line called "${say(itemRaw)}" in ${found.entry.name}`);
    return { ...found, item: m.hit };
  }
  return found;
}

// The entry as it stands NOW — a pending edit that has gone stale must not write
async function currentLogEntry(date, entryId) {
  const { getDay } = await foodLib();
  const day = await getDay(date);
  return (day.entries || []).find((e) => e.id === entryId) || null;
}

verb({
  id: 'foodlog.fix', tier: 'confirm',
  describe: "correct a food log entry's macros or name (asks first, shows the change)",
  args: {
    entry: 'which logged item, in his words — or "the last one"',
    p: 'optional new protein in grams', c: 'optional new carbs in grams',
    f: 'optional new fat in grams', kcal: 'optional new calories',
    name: 'optional new name', date: 'optional YYYY-MM-DD, defaults to today',
    scale: 'optional multiplier for "it was 2 servings" (2), "that was half" (0.5), "double that" (2): every line and the total scale together',
    grams: 'optional new weight in grams for "make the rice 200 g" (one line, or the whole plate when every line has a weight)',
    item: 'optional line within the entry that scale or grams applies to',
  },
  async resolve(args) {
    const wantsScale = (args.scale != null && String(args.scale).trim() !== '') || (args.grams != null && String(args.grams).trim() !== '');
    if (wantsScale) {
      const { scaleEntry } = await foodLib();
      const { day, entry, item } = await findLogTarget(args.entry, args.date, args.item);
      const opts = {
        ...(args.scale != null && String(args.scale).trim() !== '' ? { factor: Number(args.scale) } : {}),
        ...(args.grams != null && String(args.grams).trim() !== '' ? { grams: Number(args.grams) } : {}),
        ...(item ? { itemId: item.id } : {}),
      };
      // a lone line IS the plate: scaling it scales the entry
      const r = scaleEntry(entry, opts); // throws in plain words when it cannot
      return {
        entry: args.entry, date: day.date, entryId: entry.id,
        was: { name: entry.name, macros: { ...entry.macros } },
        next: {}, name: null,
        scaled: { opts, factor: r.factor, itemName: item?.name || null, after: { ...r.entry.macros } },
      };
    }
    const { day, entry } = await findLogEntry(args.entry, args.date);
    const next = {};
    for (const k of ['p', 'c', 'f', 'kcal']) {
      if (args[k] != null && String(args[k]).trim() !== '') {
        const n = Number(args[k]);
        if (!Number.isFinite(n) || n < 0) throw new Error(`"${say(args[k])}" is not a number of ${k === 'kcal' ? 'calories' : 'grams'}`);
        next[k] = n;
      }
    }
    const name = say(args.name) || null;
    if (!Object.keys(next).length && !name) throw new Error('say what to change it to — protein, carbs, fat, calories or the name');
    return { entry: args.entry, date: day.date, entryId: entry.id, was: { name: entry.name, macros: { ...entry.macros } }, next, name };
  },
  titleFor(args) {
    if (args.scaled) {
      const x = args.scaled.factor;
      const what = args.scaled.itemName ? `${args.scaled.itemName} in ${args.was.name}` : args.was.name;
      return `Food log · ${what} x${x} — ${macroLine(args.was.macros)} → ${macroLine(args.scaled.after)}`;
    }
    const after = { ...args.was.macros, ...args.next };
    const label = args.name && args.name !== args.was.name ? `"${args.was.name}" → "${args.name}"` : args.was.name;
    return `Food log · ${label} — ${macroLine(args.was.macros)} → ${macroLine(after)}`;
  },
  async run(vaultPath, args) {
    const { editEntryOn } = await foodLib();
    const now = await currentLogEntry(args.date, args.entryId);
    if (!now) throw new Error('that entry is no longer in the log — nothing was changed');
    if (!sameMacros(now.macros, args.was.macros) || now.name !== args.was.name) {
      throw new Error(`"${now.name}" changed since you asked (it now reads ${macroLine(now.macros)}) — say the correction again`);
    }
    if (args.scaled) {
      const { scaleEntryOn } = await foodLib();
      const r = await scaleEntryOn(args.date, args.entryId, args.scaled.opts);
      return {
        destination: `Food log — ${args.was.name} x${r.factor}: ${macroLine(r.after.macros)}`,
        said: await withRunningTotal(vaultPath, args.date, `Scaled. ${args.was.name}${args.scaled.itemName ? ` (${args.scaled.itemName})` : ''} is now ${macroLine(r.after.macros)}.`),
        undo: { verb: 'foodlog.fix', date: args.date, entryId: args.entryId, was: args.was, before: r.before },
      };
    }
    await editEntryOn(args.date, args.entryId, { name: args.name || undefined, macros: args.next });
    const after = { ...args.was.macros, ...args.next };
    return {
      destination: `Food log — ${args.name || args.was.name}: ${macroLine(after)}`,
      said: await withRunningTotal(vaultPath, args.date, `Fixed. ${args.name || args.was.name} is now ${macroLine(after)}.`),
      undo: { verb: 'foodlog.fix', date: args.date, entryId: args.entryId, was: args.was },
    };
  },
  async undo(vaultPath, u) {
    if (u.before) { // a scale: the entry returns exactly as it was, lines and all
      const { replaceEntryOn } = await foodLib();
      await replaceEntryOn(u.date, u.before);
      return `${u.was.name} back to ${macroLine(u.was.macros)}`;
    }
    const { editEntryOn } = await foodLib();
    await editEntryOn(u.date, u.entryId, { name: u.was.name, macros: u.was.macros });
    return `${u.was.name} back to ${macroLine(u.was.macros)}`;
  },
});

verb({
  id: 'foodlog.remove', tier: 'confirm',
  describe: 'take an entry out of the food log (asks first)',
  args: { entry: 'which logged item, in his words — or "the last one"', date: 'optional YYYY-MM-DD, defaults to today' },
  async resolve(args) {
    const { day, entry } = await findLogEntry(args.entry, args.date);
    return { entry: args.entry, date: day.date, entryId: entry.id, was: entry };
  },
  titleFor(args) { return `Food log · remove ${args.was.name} — ${macroLine(args.was.macros)}`; },
  async run(vaultPath, args) {
    const { removeEntryOn } = await foodLib();
    const now = await currentLogEntry(args.date, args.entryId);
    if (!now) throw new Error('that entry is already off the log');
    if (!sameMacros(now.macros, args.was.macros)) throw new Error(`"${now.name}" changed since you asked (it now reads ${macroLine(now.macros)}) — check it before removing`);
    await removeEntryOn(args.date, args.entryId);
    return {
      destination: `Food log — removed ${args.was.name}`,
      said: await withRunningTotal(vaultPath, args.date, `Taken out. ${args.was.name} — ${macroLine(args.was.macros)} — is off ${args.date === localDay() ? "today's" : `${args.date}'s`} log.`),
      undo: { verb: 'foodlog.remove', date: args.date, was: args.was },
    };
  },
  async undo(vaultPath, u) {
    const { restoreEntryOn } = await foodLib();
    await restoreEntryOn(u.date, u.was);
    return `${u.was.name} back on the log`;
  },
});

// A set in a session that is already written. The exercise is matched across
// recent sessions, newest first, so "my bench press second set" means the last
// time he actually benched — he never has to name the session.
async function findLoggedSet(vaultPath, args) {
  const { loadSessions } = await sessionLib();
  const sessions = await loadSessions(vaultPath, { limit: 20 });
  if (!sessions.length) throw new Error('there are no logged sessions yet');
  const pool = [];
  const seen = new Set();
  for (const s of sessions) {
    for (const e of s.exercises || []) {
      if (seen.has(e.name)) continue; // newest session wins for a given exercise
      seen.add(e.name);
      pool.push({ id: `${s.id}|${e.exerciseId}`, name: e.name, session: s, ex: e });
    }
  }
  const m = matchName(pool, args.exercise);
  if (!m.hit) throw new Error(m.ambiguous ? m.why : `no logged session has an exercise called "${say(args.exercise)}"`);
  const { session, ex } = pool.find((n) => n.id === m.hit.id);
  const ORDINALS = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5 };
  const raw = String(args.set ?? '').toLowerCase().trim();
  let index;
  if (!raw || /^(last|final)$/.test(raw)) index = ex.sets.length - 1;
  else if (ORDINALS[raw]) index = ORDINALS[raw] - 1;
  else if (/^\d+$/.test(raw)) index = Number(raw) - 1;
  else throw new Error(`"${say(args.set)}" isn't a set number`);
  if (index < 0 || index >= ex.sets.length) throw new Error(`${ex.name} has ${ex.sets.length} set${ex.sets.length === 1 ? '' : 's'} in that session, not ${index + 1}`);
  return { session, ex, index };
}

const setLine = (x = {}) => `${x.weight}kg × ${x.reps}${x.rpe ? ` @RPE${x.rpe}` : ''}`;
const sameSet = (a = {}, b = {}) => Number(a.weight) === Number(b.weight) && Number(a.reps) === Number(b.reps) && (a.rpe || null) === (b.rpe || null);

verb({
  id: 'workout.set', tier: 'confirm',
  describe: 'correct a set in a session already logged (asks first, shows what changes)',
  args: {
    exercise: 'the exercise, in his words',
    set: 'optional — which set: a number, an ordinal, or "last"',
    weight: 'optional corrected weight in kg', reps: 'optional corrected reps',
    rpe: 'optional corrected RPE',
  },
  async resolve(args, vaultPath) {
    const { session, ex, index } = await findLoggedSet(vaultPath, args);
    const was = { ...ex.sets[index] };
    const next = { ...was };
    if (args.weight != null && String(args.weight).trim() !== '') {
      const w = Number(args.weight);
      if (!Number.isFinite(w) || w < 0) throw new Error(`"${say(args.weight)}" is not a weight`);
      next.weight = w;
    }
    if (args.reps != null && String(args.reps).trim() !== '') {
      const r = Number(args.reps);
      if (!Number.isInteger(r) || r <= 0) throw new Error(`"${say(args.reps)}" is not a rep count`);
      next.reps = r;
    }
    if (args.rpe != null && String(args.rpe).trim() !== '') {
      const r = Number(args.rpe);
      if (!Number.isFinite(r) || r < 1 || r > 10) throw new Error(`"${say(args.rpe)}" is not an RPE`);
      next.rpe = r;
    }
    if (sameSet(next, was)) throw new Error('say what to change it to — the weight, the reps or the RPE');
    return {
      exercise: args.exercise, sessionId: session.id,
      sessionDate: session.date || String(session.finishedAt || '').slice(0, 10),
      exerciseId: ex.exerciseId, exerciseName: ex.name, index, was, next,
    };
  },
  titleFor(args) {
    return `Training · ${args.exerciseName} set ${args.index + 1} on ${args.sessionDate} — ${setLine(args.was)} → ${setLine(args.next)}`;
  },
  async run(vaultPath, args) {
    await writeSet(vaultPath, args.sessionId, args.exerciseId, args.index, args.next, args.was);
    return {
      destination: `Training — ${args.exerciseName} set ${args.index + 1} on ${args.sessionDate}: ${setLine(args.next)}`,
      said: `Fixed. ${args.exerciseName}, set ${args.index + 1} on ${args.sessionDate} is now ${args.next.weight} for ${args.next.reps}.`,
      undo: { verb: 'workout.set', sessionId: args.sessionId, exerciseId: args.exerciseId, index: args.index, was: args.was, exerciseName: args.exerciseName },
    };
  },
  async undo(vaultPath, u) {
    await writeSet(vaultPath, u.sessionId, u.exerciseId, u.index, u.was, null);
    return `${u.exerciseName} set ${u.index + 1} back to ${setLine(u.was)}`;
  },
});

// One set, rewritten in place — every other set and exercise travels through
// untouched, which is what makes this an edit rather than a re-save of what
// Nova happens to remember. `expect` (when given) is the drift check.
async function writeSet(vaultPath, sessionId, exerciseId, index, set, expect) {
  const { loadSessions, updateSession } = await sessionLib();
  const session = (await loadSessions(vaultPath, { limit: 200 })).find((s) => s.id === sessionId);
  if (!session) throw new Error('that session is no longer there — nothing was changed');
  const ex = (session.exercises || []).find((e) => e.exerciseId === exerciseId);
  if (!ex || !ex.sets[index]) throw new Error('that set is no longer there — nothing was changed');
  if (expect && !sameSet(ex.sets[index], expect)) {
    throw new Error(`that set changed since you asked (it now reads ${setLine(ex.sets[index])}) — say the correction again`);
  }
  const exercises = session.exercises.map((e) => (e.exerciseId !== exerciseId ? e : {
    ...e, sets: e.sets.map((s, i) => (i === index ? { ...s, ...set } : s)),
  }));
  await updateSession(vaultPath, sessionId, { exercises });
  return set;
}

// ---------------------------------------------------------------- weight.log
// "I weigh 82.4": his bodyweight for today, written through the SAME gate as
// the manual weight form (POST /api/health-data -> ingestHealthPayload with
// manual: true), so the carry-forward rule, the 30-300 kg sanity range and
// the pushlog receipt all apply. No model anywhere in it.
verb({
  id: 'weight.log', tier: 'act',
  describe: 'log his bodyweight in kg for today (the same write as the manual weight form)',
  args: { kg: 'bodyweight in kilograms, between 30 and 300' },
  async run(vaultPath, args) {
    const raw = Number(args.kg);
    if (!Number.isFinite(raw) || raw < 30 || raw > 300) {
      throw new Error(`${say(args.kg)} kg isn't a bodyweight I can log. It has to be between 30 and 300 kg`);
    }
    const kg = Math.round(raw * 10) / 10;
    const date = localDay();
    const { loadDay, ingestHealthPayload } = await import('./healthData.js');
    const prior = await loadDay(date);
    const res = await ingestHealthPayload({ date, metrics: { weightKg: kg }, manual: true, source: 'manual' });
    if (!res.ok) throw new Error(`I couldn't log that weight (${res.error})`);
    try { (await import('./events.js')).broadcast('health'); } catch { /* the stream is a convenience */ }
    return {
      destination: `Health: weight ${g(kg)} kg for today`,
      said: `Logged ${g(kg)} kg for today.`,
      undo: {
        verb: 'weight.log', date, kg,
        was: prior?.weightKg ?? null, wasMeasuredOn: prior?.weightMeasuredOn ?? null, wasCarried: prior?.weightCarried ?? null,
      },
    };
  },
  async undo(vaultPath, u) {
    const { loadDay, setDayWeight } = await import('./healthData.js');
    const now = await loadDay(u.date);
    if (!now || Number(now.weightKg) !== Number(u.kg)) throw new Error("that day's weight has been changed since, so I left it alone");
    await setDayWeight(u.date, u.was == null ? null : { weightKg: u.was, weightMeasuredOn: u.wasMeasuredOn, weightCarried: u.wasCarried });
    return u.was == null ? `took ${g(u.kg)} kg off ${u.date}` : `${u.date}'s weight back to ${g(u.was)} kg`;
  },
});

// "That was my whole night" / "the watch missed it" / "I slept about seven
// hours": his answer when Nova asks about a night far shorter than his usual
// (3 Nov 2026; healthData.js sleepSuspect holds such a night back from every
// reader until he answers). The same write as the Home card's three answers
// (lib/sleepCheck.js), for the night that is waiting today.
verb({
  id: 'sleep.answer', tier: 'act',
  describe: "file his answer about last night's unconfirmed sleep, only when today's context says it is unconfirmed",
  args: { answer: "'real' (that short night was his whole night), 'missed' (the watch missed his sleep) or 'corrected' (he says how long he slept)", minutes: "for 'corrected' only: how long he slept, in minutes" },
  async run(vaultPath, args) {
    const { answerSleepCheck } = await import('./sleepCheck.js');
    const pad = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const out = await answerSleepCheck({ date, verdict: String(args.answer || '').trim().toLowerCase(), minutes: args.minutes, source: 'voice' }, { record: false });
    return { destination: out.destination, said: out.said, undo: out.undo };
  },
  async undo(vaultPath, u) {
    const { undoSleepCheck } = await import('./sleepCheck.js');
    return undoSleepCheck(u);
  },
});

// ---------------------------------------------------------------- workout.log
// A set (or a few) logged OUTSIDE an open session: "bench 60 for 8". It never
// guesses the lift: the spoken name must resolve to ONE entry in his exercise
// library (exact, alias, then a unique fuzzy fit), or nothing is written.
//
// Where it files: today's single "Quick log" session (routineId voice-log).
// The first set creates it, later ones append, and undo takes back exactly the
// sets this call added. If a workout is open in Train (a live draft), the
// client owns those sets and would overwrite anything written here, so the
// verb refuses and says so instead of splitting his day across two records.
// (workout.set above only EDITS sessions already saved; it never adds a set.)
const normExercise = (s) => String(s || '')
  .toLowerCase().replace(/[-'’]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ')
  .split(/\s+/).filter(Boolean)
  .map((t) => (t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t))
  .join(' ');

// what he says -> the library's own name. Only used when the target exists.
const EXERCISE_ALIASES = {
  bench: 'barbell bench press', 'bench press': 'barbell bench press', 'flat bench': 'barbell bench press', 'barbell bench': 'barbell bench press',
  squat: 'back squat', 'barbell squat': 'back squat',
  ohp: 'barbell overhead press', 'overhead press': 'barbell overhead press', 'shoulder press': 'barbell overhead press', 'military press': 'barbell overhead press',
  row: 'barbell row', 'bent over row': 'barbell row',
  pullup: 'pull up', chinup: 'chin up', pushup: 'push up', rdl: 'romanian deadlift', pulldown: 'lat pulldown',
};

const editDistance = (a, b) => {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
};

export function matchExercise(exercises, spoken) {
  const q = normExercise(spoken);
  if (!q) return { hit: null, why: 'no exercise given' };
  const pool = exercises.map((e) => ({ e, n: normExercise(e.name) }));
  const exact = pool.filter((p) => p.n === q);
  if (exact.length === 1) return { hit: exact[0].e, via: 'exact' };
  const target = EXERCISE_ALIASES[q];
  if (target) {
    const a = pool.find((p) => p.n === target);
    if (a) return { hit: a.e, via: 'alias' };
  }
  // every word he said is in exactly one library name
  const words = q.split(' ');
  const subset = pool.filter((p) => { const t = p.n.split(' '); return words.every((w) => t.includes(w)); });
  if (subset.length === 1) return { hit: subset[0].e, via: 'words' };
  if (subset.length > 1) return { hit: null, ambiguous: subset.slice(0, 4).map((p) => p.e.name) };
  // a slip of the tongue: a close spelling of ONE whole name (>= 0.85, clear of the runner-up)
  if (q.length >= 5) {
    const scored = pool.map((p) => ({ p, s: 1 - editDistance(q, p.n) / Math.max(q.length, p.n.length) })).sort((a, b) => b.s - a.s);
    if (scored[0].s >= 0.85 && (!scored[1] || scored[0].s - scored[1].s >= 0.1)) return { hit: scored[0].p.e, via: 'fuzzy' };
  }
  return { hit: null };
}

const QUICK_LOG_ROUTINE = 'voice-log';
const OPEN_WORKOUT_MS = 6 * 3600_000; // an older draft is an abandoned one, not a workout in progress

verb({
  id: 'workout.log', tier: 'act',
  describe: "log a set (or several) of an exercise he just did, outside an open workout: files it in today's Quick log session; the exercise must match his library",
  args: {
    exercise: 'the exercise, in his words', reps: 'reps per set',
    weight: 'optional weight in kg (leave out for bodyweight)', sets: 'optional number of identical sets, default 1',
  },
  async run(vaultPath, args) {
    const reps = Number(args.reps);
    if (!Number.isInteger(reps) || reps < 1 || reps > 100) throw new Error(`${say(args.reps)} reps isn't a count I can log`);
    const sets = args.sets == null || String(args.sets).trim() === '' ? 1 : Number(args.sets);
    if (!Number.isInteger(sets) || sets < 1 || sets > 10) throw new Error(`${say(args.sets)} sets isn't a count I can log`);
    const hasWeight = args.weight != null && String(args.weight).trim() !== '';
    const weight = hasWeight ? Number(args.weight) : 0;
    if (!Number.isFinite(weight) || weight < 0 || weight > 600) throw new Error(`${say(args.weight)} kg isn't a weight I can log`);

    const { loadExerciseLibrary } = await import('./exercises.js');
    const { exercises } = await loadExerciseLibrary(vaultPath);
    const m = matchExercise(exercises, args.exercise);
    if (!m.hit) {
      if (m.ambiguous) throw new Error(`"${say(args.exercise)}" could be ${m.ambiguous.join(', ')}. Which one?`);
      throw new Error(`I couldn't find "${say(args.exercise)}" in your exercises`);
    }
    const ex = m.hit;
    const tt = ex.trackingType || 'weight_reps';
    if (/_time$/.test(tt)) throw new Error(`${ex.name} is timed, so log it in Train. I haven't added anything`);
    if (tt !== 'bodyweight_reps' && !(weight > 0)) throw new Error(`How much weight was the ${ex.name}? I haven't added anything`);

    const { getSessionDraft } = await import('./sessionDraft.js');
    const draft = await getSessionDraft();
    if (draft && Date.now() - (draft.savedAt || 0) < OPEN_WORKOUT_MS) {
      throw new Error("You've got a workout open in Train, so log it there. I haven't added anything");
    }

    const { loadSessions, completeSession, updateSession } = await sessionLib();
    const today = localDay();
    const added = Array.from({ length: sets }, () => ({ weight, reps }));
    const todays = (await loadSessions(vaultPath, { routineId: QUICK_LOG_ROUTINE })).find((s) => s.date === today);
    let session;
    if (todays) {
      const has = todays.exercises.some((e) => e.exerciseId === ex.id);
      const next = has
        ? todays.exercises.map((e) => (e.exerciseId === ex.id ? { ...e, sets: [...e.sets, ...added] } : e))
        : [...todays.exercises, { exerciseId: ex.id, name: ex.name, sets: added }];
      session = await updateSession(vaultPath, todays.id, { exercises: next });
    } else {
      session = await completeSession(vaultPath, {
        routineId: QUICK_LOG_ROUTINE, routineName: 'Quick log',
        exercises: [{ exerciseId: ex.id, name: ex.name, sets: added }],
      });
    }
    const one = weight > 0 ? `${g(weight)} kg × ${reps}` : `${reps} reps`;
    const what = sets > 1 ? `${sets} sets of ${one}` : one;
    // PERSONAL BESTS (his yes, 18 Oct): a spoken set counts like any other.
    // Measured against every OTHER session plus today's Quick log as it stood
    // BEFORE this call, and only the sets this call added, so an earlier set
    // that day never celebrates twice.
    let prs = [];
    try {
      const { prsInSession } = await import('./trainingAnalytics.js');
      const all = await loadSessions(vaultPath, { limit: 60 });
      const before = todays ? [{ ...todays, id: `${todays.id}-before` }] : [];
      const rest = all.filter((s) => s.id !== session.id);
      const thisCall = { date: today, routineId: QUICK_LOG_ROUTINE, exercises: [{ exerciseId: ex.id, name: ex.name, sets: added }] };
      prs = prsInSession([...rest, ...before], thisCall).slice(0, 3);
    } catch { /* a missing celebration is a non-event */ }
    return {
      destination: `Training: ${ex.name}, ${what} (Quick log, ${today})`,
      said: `Logged ${ex.name}: ${what}.${prs.some((p) => p.kind === 'weight' && p.previous != null) ? ' That is a new best.' : prs.some((p) => p.previous != null) ? ' That is a new estimated best.' : ''}`,
      undo: { verb: 'workout.log', sessionId: session.id, exerciseId: ex.id, exerciseName: ex.name, added },
      ...(prs.length ? { extra: { prs, prExercises: [{ exerciseId: ex.id, name: ex.name, trackingType: tt }] } } : {}),
    };
  },
  async undo(vaultPath, u) {
    const { loadSessions, updateSession, deleteSession } = await sessionLib();
    const session = (await loadSessions(vaultPath, { limit: 200 })).find((s) => s.id === u.sessionId);
    if (!session) throw new Error('that Quick log session is gone, so there is nothing to take back');
    const ex = session.exercises.find((e) => e.exerciseId === u.exerciseId);
    const tail = ex ? ex.sets.slice(ex.sets.length - u.added.length) : [];
    if (!ex || ex.sets.length < u.added.length || !u.added.every((a, i) => Number(tail[i].weight) === Number(a.weight) && Number(tail[i].reps) === Number(a.reps))) {
      throw new Error('those sets have been changed since, so I left them alone');
    }
    const keptSets = ex.sets.slice(0, ex.sets.length - u.added.length);
    const exercises = session.exercises
      .map((e) => (e.exerciseId === u.exerciseId ? { ...e, sets: keptSets } : e))
      .filter((e) => e.sets.length);
    if (!exercises.length) await deleteSession(vaultPath, u.sessionId);
    else await updateSession(vaultPath, u.sessionId, { exercises });
    return `took ${u.added.length} set${u.added.length === 1 ? '' : 's'} of ${u.exerciseName} back out`;
  },
});

verb({
  id: 'recipe.ingredient', tier: 'confirm',
  describe: 'add or remove ingredient lines on a recipe (asks first; the macros do NOT follow on their own)',
  args: {
    recipe: 'the recipe, in his words',
    add: 'optional ingredient lines to add, e.g. "30g rolled oats"',
    remove: 'optional ingredients to take out, in his words',
  },
  async resolve(args, vaultPath) {
    const { loadRecipes } = await import('./recipes.js');
    const recipes = await loadRecipes(vaultPath);
    const m = matchName(recipes, args.recipe);
    if (!m.hit) throw new Error(m.ambiguous ? m.why : `there's no recipe called "${say(args.recipe)}"`);
    const recipe = recipes.find((r) => r.id === m.hit.id);
    const lines = (recipe.ingredients || []).map((i) => (i.qty ? `${i.qty} ${i.name}` : i.name));
    const asList = (v) => (Array.isArray(v) ? v : String(v || '').split(/\s*(?:,|;|\band\b)\s*/)).map((x) => say(x)).filter(Boolean);
    const add = asList(args.add);
    const removing = [];
    for (const w of asList(args.remove)) {
      const hit = matchName(lines.map((l, i) => ({ id: String(i), name: l })), w);
      if (!hit.hit) throw new Error(hit.ambiguous ? hit.why : `"${recipe.name}" has no ingredient like "${w}"`);
      removing.push(Number(hit.hit.id));
    }
    if (!add.length && !removing.length) throw new Error('say what to add or take out');
    const next = lines.filter((_, i) => !removing.includes(i)).concat(add);
    if (!next.length) throw new Error('a meal needs at least one ingredient');
    return {
      recipe: args.recipe, recipeId: recipe.id, recipeName: recipe.name,
      was: lines, next, added: add, removed: removing.map((i) => lines[i]), macros: recipe.macros,
    };
  },
  titleFor(args) {
    const bits = [];
    if (args.added.length) bits.push(`+ ${args.added.join(', ')}`);
    if (args.removed.length) bits.push(`− ${args.removed.join(', ')}`);
    // the macro warning belongs in the title, where he decides — not after
    // a recipe whose macros are not set yet has no numbers to go stale
    if (!args.macros) return `${args.recipeName}: ${bits.join(' · ')} — its macros are not set yet`;
    return `${args.recipeName}: ${bits.join(' · ')} — macros still say ${macroLine(args.macros)}, check them`;
  },
  async run(vaultPath, args) {
    const { loadRecipes, editRecipe } = await import('./recipes.js');
    const now = (await loadRecipes(vaultPath)).find((r) => r.id === args.recipeId);
    if (!now) throw new Error('that recipe is no longer there — nothing was changed');
    const lines = (now.ingredients || []).map((i) => (i.qty ? `${i.qty} ${i.name}` : i.name));
    if (lines.join('\n') !== args.was.join('\n')) throw new Error(`"${now.name}" was edited since you asked — say the change again`);
    await editRecipe(vaultPath, args.recipeId, { ingredients: args.next });
    return {
      destination: `Recipe — ${args.recipeName}: ${[args.added.length ? `+${args.added.length}` : '', args.removed.length ? `−${args.removed.length}` : ''].filter(Boolean).join(' ')} ingredient${args.added.length + args.removed.length === 1 ? '' : 's'}`,
      // NEVER let an ingredient edit imply the numbers followed it
      said: args.macros
        ? `Done. ${args.recipeName} now lists ${args.next.length} ingredients — the macros still say ${macroLine(args.macros)}, so correct them from the labels if that changed.`
        : `Done. ${args.recipeName} now lists ${args.next.length} ingredients — its macros are still not set, so add them when you make it.`,
      undo: { verb: 'recipe.ingredient', recipeId: args.recipeId, recipeName: args.recipeName, was: args.was },
    };
  },
  async undo(vaultPath, u) {
    const { editRecipe } = await import('./recipes.js');
    await editRecipe(vaultPath, u.recipeId, { ingredients: u.was });
    return `${u.recipeName}'s ingredients restored`;
  },
});

// CHECK <THING> (the E.V. study, §4C): "check my bench", "check sleep",
// "check the plan" — a deterministic lookup against a baseline or target,
// never a model. Read-only (`receipt: false`, same as screen.open): nothing
// he owns changes, so there is nothing to undo and no record to file —
// `undo` exists only because every verb's contract names one, and it is a
// true no-op here.
verb({
  id: 'check.thing', tier: 'act', receipt: false,
  describe: 'read-only — check a metric, a lift, the plan or the inbox against its baseline or target and speak the number and the delta; never calls a model',
  args: { thing: 'what to check, in his words (a metric, a lift, "the plan", "the inbox")', reason: 'optional — why he thinks it might be off' },
  async run(vaultPath, args) {
    const { runCheck } = await import('./checks.js');
    const out = await runCheck(args.thing, { reason: args.reason || null });
    if (!out) throw new Error(`I don't have a check for "${say(args.thing)}"`);
    return { destination: `Check — ${say(args.thing)}`, said: out.text, undo: null, receipt: false, extra: out.card ? { card: out.card } : undefined };
  },
  async undo() { return null; },
});

verb({
  id: 'check.systems', tier: 'act', receipt: false,
  describe: 'read-only — a composed one-line systems check (server, ears, voice, HealthKit freshness, sync ages); never calls a model',
  args: {},
  async run() {
    const { runCheck } = await import('./checks.js');
    const out = await runCheck('systems', {});
    return { destination: 'Check — systems', said: out.text, undo: null, receipt: false };
  },
  async undo() { return null; },
});

// WHICH BRAIN (27 Oct 2026 board; the "switch to your local brain" idiom of
// design/LOCAL-NOVA-PLAN.md Phase B, his 2 Nov ask): he can say where Nova
// thinks. "Go local" turns the board's local-first on and drops any pin to
// Claude on the conversation lanes, so the next turn runs on this Mac; "back
// to Claude" turns it off; "which brain" only reads. Settings, not his data:
// act-tier, each with its inverse as undo. Nothing is claimed that the board
// does not say (honest degradation): no local model, no switch.
const BRAIN_LANES = ['ask-nova', 'greeting', 'coach'];
const brainLib = async () => {
  const [prefs, local] = await Promise.all([import('./modelPrefs.js'), import('./localModel.js')]);
  return { ...prefs, localModelLabel: local.localModelLabel };
};

verb({
  id: 'brain.local', tier: 'act',
  describe: 'switch Nova to the local brain, answering on this Mac — "switch to your local brain", "go local", "use the Mac", "run on the Mac"; Claude is only the fallback',
  args: {},
  async run() {
    const b = await brainLib();
    const board = b.localBoard();
    if (!board.configured) {
      return { destination: 'Brain — unchanged', said: "I can’t go local, sir: there’s no local model set up on this Mac. Staying as I was.", undo: null, receipt: false };
    }
    const before = b.getModelPrefs();
    const was = { first: b.localFirst(), pinned: before.lanes.filter((l) => BRAIN_LANES.includes(l.id) && l.provider !== l.defaultProvider && l.provider === 'claude').map((l) => l.id) };
    await b.setLocalPrefs({ first: true });
    for (const id of BRAIN_LANES) await b.resetLanePref(id);
    return {
      destination: `Brain — local (${board.label})`,
      said: `On this Mac now, sir: ${b.localModelLabel(board.model).replace(/ on this Mac$/, '')}. Claude only when I cannot answer.`,
      undo: { was },
    };
  },
  async undo(vaultPath, u) {
    const b = await brainLib();
    await b.setLocalPrefs({ first: !!u.was.first });
    for (const id of u.was.pinned || []) await b.setLanePref(id, { provider: 'claude' });
    return u.was.first ? 'still on the local brain' : 'back on Claude';
  },
});

verb({
  id: 'brain.claude', tier: 'act',
  describe: 'switch Nova back to Claude instead of the local brain — "switch to Claude", "back to Claude", "use Claude"',
  args: {},
  async run() {
    const b = await brainLib();
    const was = b.localFirst();
    await b.setLocalPrefs({ first: false });
    return { destination: 'Brain — Claude', said: 'Back on Claude, sir.', undo: { was } };
  },
  async undo(vaultPath, u) {
    const b = await brainLib();
    await b.setLocalPrefs({ first: !!u.was });
    return u.was ? 'local first again' : 'still on Claude';
  },
});

verb({
  id: 'brain.which', tier: 'act', receipt: false,
  describe: 'read-only — which brain is answering, Claude or the local model on this Mac: "which brain are you on", "who is answering", "are you local"',
  args: {},
  async run() {
    const b = await brainLib();
    const board = b.localBoard();
    const name = b.localModelLabel(board.model).replace(/ on this Mac$/, '');
    const ask = b.providerFor('ask-nova');
    const coach = b.providerFor('coach');
    const where = (p) => (p === 'local' ? `this Mac (${name})` : 'Claude');
    const loaded = !board.configured ? 'No local model is set up here.'
      : board.ready ? `${name} is loaded.` : `${name} is not loaded right now.`;
    const said = ask === coach
      ? `Both I and the Coach answer on ${where(ask)}. ${loaded}`
      : `I answer on ${where(ask)}; the Coach on ${where(coach)}. ${loaded}`;
    return { destination: 'Brain — which', said, undo: null, receipt: false };
  },
  async undo() { return null; },
});

// ASK THE BUILDER (27 Oct 2026, his yes to "let Nova ship his own changes"):
// "change Nova so…", "make Nova…", "fix Nova's…", "build into Nova…" starts
// a ship-mode Builder job in its own worktree (lib/codeShip.js). Nothing
// ships here: the finished change comes to his Inbox as one card, and only
// his tap on Ship it lets code commit, push and reload. No undo of its own,
// because nothing he owns has changed yet; Discard on the card ends it.
verb({
  id: 'builder.ask', tier: 'act',
  describe: 'send a change to Nova himself (his app, his screens, his server) to the Builder, when he asks you to change, make, fix or build something INTO NOVA; the change comes back to his Inbox as one card he must tap Ship it on. Never for his notes, plans or training',
  args: { brief: 'what to change in Nova, in his own words' },
  async run(vaultPath, args) {
    const { startShipBuild } = await import('./codeShip.js');
    const brief = String(args.brief || '').trim().slice(0, 2000);
    const job = await startShipBuild(brief, { source: 'voice' });
    return {
      destination: `Builder — "${brief.length > 70 ? `${brief.slice(0, 69)}…` : brief}"`,
      said: 'On it. The change will come to your Inbox to approve.',
      undo: null,
      extra: { builder: { jobId: job.jobId, shipId: job.shipId } },
    };
  },
  async undo() { return null; },
});

// EASED DAYS (lib/dayStance.js, design/OWN-ACCORD-PLAN.md 6.3). "Push me
// today" lifts the easing for the rest of the day. "Go easy on me today" eases
// an ordinary day until midnight, and puts the easing back after a push. Both
// are 'act': they change only today's flag, his intent is plain, and undo
// puts the day back exactly as it was. What each sentence does and says is
// decided in one place, dayStance.askPush / askEase, which writes its own
// ledger rows. A sentence that changes nothing says so and leaves no undo.
verb({
  id: 'day.push', tier: 'act',
  describe: 'he says "push me today" on a day Nova has eased off: lift the easing for the rest of today so Nova pushes him as on any other day',
  args: {},
  async run() {
    const { askPush } = await import('./dayStance.js');
    const r = await askPush();
    return { destination: 'Today: Nova pushes again', said: r.said, undo: r.undo || { date: null, was: null } };
  },
  async undo(vaultPath, u) {
    const { undoAsk } = await import('./dayStance.js');
    return undoAsk(u);
  },
});

verb({
  id: 'day.ease', tier: 'act',
  describe: 'he asks Nova to go easy on him today, or to ease off again after asking to be pushed: Nova gives no orders for the rest of today; his numbers stay',
  args: {},
  async run() {
    const { askEase } = await import('./dayStance.js');
    const r = await askEase();
    return { destination: 'Today: Nova eases off', said: r.said, undo: r.undo || { date: null, was: null } };
  },
  async undo(vaultPath, u) {
    const { undoAsk } = await import('./dayStance.js');
    return undoAsk(u);
  },
});

// THE DAY'S DRESS (lib/dressDay.js, mockup 151): "take the decorations
// down" does what the card's Take it down does. 'act': it changes only
// today's dress, and undo puts it back up with no arrival.
verb({
  id: 'dress.down', tier: 'act',
  describe: 'he asks Nova to take the decorations down: the lights, the card trim and the colours of the day come off the app for the rest of the day',
  args: {},
  async run(vaultPath, args, ctx = {}) {
    const { takeDown } = await import('./dressDay.js');
    const r = await takeDown(new Date(), { receiptId: ctx.recordId || null });
    if (!r.dress) return { destination: 'Nothing is up today', said: 'Nothing is up today.', receipt: false, undo: null };
    if (!r.changed) return { destination: 'Already taken down', said: 'They are already down.', receipt: false, undo: null };
    return { destination: 'Taken down. Noted for next time.', said: 'Taken down. Noted for next time.', undo: { date: r.dress.date } };
  },
  async undo(vaultPath, u) {
    const { putUp } = await import('./dressDay.js');
    return putUp(u.date);
  },
});

for (const def of JOB_VERBS) verb(def);
for (const def of PROJECT_VERBS) verb(def);

export const VERB_IDS = Object.keys(VERBS);
export const verbFor = (id) => VERBS[id] || null;

// The model's view of the catalogue — one line per verb, the contract
// generated from the registry so the prompt cannot drift from the code.
export function describeForModel() {
  const names = hands()?.knownShortcuts() || [];
  const shortcuts = names.length ? `\n  His Shortcuts on the Mac (use the exact name): ${names.slice(0, 90).join(' · ')}` : '';
  return VERB_IDS.filter((id) => !VERBS[id].modelHidden).map((id) => {
    const v = VERBS[id];
    const args = Object.keys(v.args).length
      ? `,"args":{${Object.entries(v.args).map(([k, d]) => `"${k}":"<${d}>"`).join(',')}}`
      : '';
    return `  ACT {"verb":"${id}"${args}} — ${v.describe}${v.tier === 'confirm' ? ' (lands pending; his yes runs it)' : ''}`;
  }).join('\n') + shortcuts;
}

// --------------------------------------------------------------- execute

// Runs a verb and lands its receipt: an 'act' verb executes now and files
// a DONE record with undoData; a 'confirm' verb files a PENDING record the
// existing approve rail runs (fileDecision route 'act' → execute()).
// `direct`: the hands-free lane (Siri, the Action Button) — no screen to open
// and nobody to answer a follow-up, so a verb that needs either says so and
// the model-choice gate never asks. `gateAnswered`: he has already answered
// it (/api/act) — "keep it" arrives as no model at all.
// `projectId` / `intakeSessionId` (1 Nov 2026): the Voice conversation's attached
// project and any project intake under way, for the project verbs; absent,
// nothing about any other verb changes.
export async function runVerb(vaultPath, question, raw, { source = 'voice', fromMac = false, direct = false, gateAnswered = false, forceConfirm = false, projectId = null, intakeSessionId = null } = {}) {
  const id = String(raw?.verb || '').trim();
  const v = VERBS[id];
  if (!v) throw new Error(`I don't have a verb called "${raw?.verb}"`);
  let args = raw?.args && typeof raw.args === 'object' ? raw.args : {};
  for (const k of Object.keys(v.args)) {
    if (/optional/i.test(v.args[k])) continue;
    if (args[k] == null || String(args[k]).trim() === '') throw new Error(`"${id}" needs ${k}`);
  }
  // resolve gets the vault too: an EDIT verb has to find the thing it is
  // about (a logged entry, a set, an ingredient line) before it can be shown
  if (v.resolve) args = await v.resolve(args, vaultPath);
  // THE MODEL-CHOICE GATE (lib/modelChoice.js), honoured by the job verbs as
  // it is by every other door: when his board runs this lane below Opus, the
  // job waits for his answer. Nothing is written and nothing runs; the door
  // asks, and his answer comes back through /api/act with `model` set.
  if (v.gate && !args.model && !direct && !gateAnswered && !(v.gateSkip && v.gateSkip(args))) {
    const { needsGate, gateQuestion } = await import('./modelChoice.js');
    if (needsGate(v.gate)) return { gated: { kind: 'act', lane: v.gate, verb: id, args }, said: gateQuestion(v.gate) };
  }
  // DRIVING CONFIRMS EVERY ACT ALOUD (lib/register.js forceConfirmFor):
  // `forceConfirm` lifts any verb that changes something he owns to the
  // confirm tier, so it lands pending and his yes runs it. A read-only verb
  // (receipt: false, the check verbs) changes nothing and is not asked about.
  const tier = forceConfirm && v.receipt !== false ? 'confirm' : (v.tierFor ? v.tierFor(args) : v.tier);
  const { createRecord } = await import('./inboxStore.js');
  const base = {
    id: randomUUID().slice(0, 8),
    text: String(question || '').slice(0, 300),
    source,
    kind: 'act',
    createdAt: new Date().toISOString(),
  };
  if (tier === 'confirm') {
    // an EDIT verb writes its own title, because the only useful thing to show
    // before a yes is the DIFF — "20P → 25P", not "correct a food log entry"
    const title = v.titleFor ? v.titleFor(args) : (id === 'shortcut.run' ? `Run the Shortcut "${args.name}"` : `${v.describe[0].toUpperCase()}${v.describe.slice(1)}`);
    const record = {
      ...base,
      mode: 'review-all',
      status: 'pending',
      decision: { route: 'act', confidence: 'high', title, reason: id === 'shortcut.run' ? 'a Shortcut is your own code — a yes runs it; there is no undo Nova can do' : 'asked in conversation — a yes does it, and undo puts it back', payload: { verb: id, args } },
    };
    await createRecord(record);
    return { proposal: { recordId: record.id, title: record.decision.title, route: 'act' } };
  }
  // `recordId`: the receipt this act will file, so a verb that keeps its own
  // record of the act (leader.try) can point at the one Undo
  const out = await execute(vaultPath, { verb: id, args }, { fromMac, direct, recordId: base.id, ...(projectId ? { projectId } : {}), ...(intakeSessionId ? { intakeSessionId } : {}) });
  // A JOB IT STARTED COMES BACK TO HIM (1 Jan 2027, lib/followThrough.js).
  // Every job verb names its job in the undo, so this covers them all; one
  // that is already settled is ignored there. `job` on the receipt is the id
  // the returned line will carry: until it lands the card says "Started".
  const { jobRef, jobRunning, promiseIfRunning } = await import('./followThrough.js');
  const ref = jobRef(out?.undo);
  const jobId = (await jobRunning(ref)) ? ref.id : null;
  if (ref) {
    const job = { lane: ref.lane, ask: (typeof args.question === 'string' && args.question.trim()) || question, what: out.undo.what || null, verb: id, door: source, projectId };
    promiseIfRunning(ref.id, job).catch(() => {});
  }
  // a verb that changed nothing he owns (a screen opened, a session drafted
  // for his tap) lands no receipt: there is nothing to undo or to find later
  if (out.receipt === false) {
    await broadcastFor(id);
    return { acted: { recordId: null, title: out.destination, said: out.said, undoable: false, ...(jobId ? { job: jobId } : {}), ...(out.extra || {}) } };
  }
  const record = {
    ...base,
    mode: 'auto',
    status: 'filed',
    filedAt: base.createdAt,
    auto: true,
    destination: out.destination,
    decision: { route: 'act', confidence: 'high', title: out.destination, reason: 'done by voice', payload: { verb: id, args } },
    undoData: out.undo ? { route: 'act', ...out.undo } : null,
  };
  await createRecord(record);
  await broadcastFor(id);
  return { acted: { recordId: record.id, title: out.destination, said: out.said, undoable: !!out.undo, ...(jobId ? { job: jobId } : {}), ...(out.extra || {}) } };
}

// The filer's half: run the verb, hand back the rails' { destination, undo }.
// `ctx.fromMac`: he is sitting at the Mac this server drives, so a Mac verb
// can say "Paused." rather than "Paused on your Mac." Absent (the approve
// rail, Siri, the model) means he may be anywhere, and the words say where.
export async function execute(vaultPath, payload, ctx = {}) {
  const v = VERBS[payload?.verb];
  if (!v) throw new Error(`unknown verb "${payload?.verb}"`);
  const out = await v.run(vaultPath, payload.args || {}, ctx);
  await broadcastFor(payload.verb);
  return {
    destination: out.destination, said: out.said, undo: out.undo ? { verb: payload.verb, ...out.undo } : null,
    ...(out.extra ? { extra: out.extra } : {}),
    ...(out.receipt === false || v.receipt === false ? { receipt: false } : {}),
  };
}

export async function undoVerb(vaultPath, undo) {
  const v = VERBS[undo?.verb];
  if (!v?.undo) throw new Error(`"${undo?.verb}" can't be undone`);
  const summary = await v.undo(vaultPath, undo);
  await broadcastFor(undo.verb);
  return summary;
}

async function broadcastFor(id) {
  const kind = id.startsWith('todo.') ? 'todos' : id.startsWith('shopping.') ? 'shopping' : id.startsWith('meal.') ? 'rotation' : 'inbox';
  try { (await import('./events.js')).broadcast(kind); } catch { /* the stream is a convenience */ }
}

// -------------------------------------------------------------- the ACT line

export function parseActDirective(text) {
  // case-insensitive: the small model on his Mac wrote "Act {…}" (29 Oct
  // 2026) and the line was spoken to him as text
  const m = (text || '').match(/^\s*ACT\s+(\{.*\})\s*$/mi);
  if (!m) {
    const prose = (text || '').match(/^\s*ACT\b.*$/mi);
    if (prose) return { cleanText: text.replace(prose[0], '').replace(/\n{3,}/g, '\n\n').trim(), act: null, parseError: 'the ACT line was prose, not the typed JSON form' };
    return { cleanText: text, act: null };
  }
  const cleanText = text.replace(m[0], '').replace(/\n{3,}/g, '\n\n').trim();
  try { return { cleanText, act: JSON.parse(m[1]) }; } catch { return { cleanText, act: null, parseError: 'the ACT block was not valid JSON' }; }
}

// ------------------------------------------------------ the fast grammar

function norm(q) {
  return normCased(q).toLowerCase();
}
// the same cleaning with his capitals kept — for words that are stored, not
// matched (a reminder's text lands in his Reminders exactly as he said it)
function normCased(q) {
  return String(q || '')
    .replace(/^(hey|hi|ok|okay)?[,\s]*(nova|jarvis)[,\s]*/i, '')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const DOMAIN_SUFFIX = /\s+(?:on|from|in|off)\s+(?:the\s+|my\s+)?(shopping(?:\s+list)?|list|to-?dos?(?:\s+list)?|todo list|plan)$/;
// the trailing "that doesn't feel right" clause on a check — stripped off
// into args.reason; the exact words are never quoted back (checks.js's lead
// clause is generic), so this only needs to detect that one was said, not
// which adjective he used
const CHECK_REASON_RE = /(?:[,.;\s]+(?:that|it|this)?\s*(?:doesn'?t|does not|didn'?t) feel (?:right|zeroed|normal|good)(?: to me)?|,?\s*(?:that|it) felt (?:off|wrong|weird|heavy|light)|,?\s*something(?:'s| is) off)$/;
function stripCheckReason(s) {
  const str = String(s || '');
  const rm = str.match(CHECK_REASON_RE);
  if (!rm) return { text: str, reason: false };
  return { text: str.slice(0, str.length - rm[0].length).trim(), reason: true };
}
// what he SAYS for a slot: the keys, and since 13 Oct "pre-workout" and
// "meal 1/2/3" (resolveSlot turns them back into keys)
const MEAL = `(${[...SLOTS, 'pre[- ]?workout', 'meal (?:1|2|3|one|two|three)'].join('|')})`;
const isMealWord = (w) => new RegExp(`^${MEAL}$`).test(String(w || ''));

// Returns null for anything the grammar is not sure about — that goes to the
// model, which may still ACT with the same verbs. A hit is
// { verb, args } or, where the same words fit two domains, { any: [...] }
// which resolveAny() settles against his real data.
export function parseCommand(text, ctx = {}) {
  const q = norm(text);
  if (!q) return null;
  let m;

  if ((m = q.match(/^(?:run|approve|go ahead with|start|launch)\s+(?:the\s+|that\s+)?plan$/))) return { verb: 'plan.run', args: {} };

  // THE JOBS (lib/verbJobs.js) read his RAW words: a link keeps its capitals
  // (an Instagram reel id is case-sensitive) and may be longer than any
  // spoken command, so they come before the length limit below.
  const job = ctx.deferJobs ? null : parseJobCommand(text, ctx);
  if (job) return job;
  // a change to Nova himself goes to the Builder, his whole sentence the brief
  if (/^(?:change nova so\b|make nova\b|fix nova'?s\b|build into nova\b)/.test(q)) return { verb: 'builder.ask', args: { brief: normCased(text) } };
  if (q.length > 140) return null;

  // CHECK <THING> (the E.V. study, design/EVIE-STUDY.md §4C): "check my
  // bench", "check sleep", "how's my hrv", "run checks" — a deterministic
  // look-up against a baseline or target, never a model (checks.js). A fixed
  // noun (CHECK_ALIASES) is a SURE command, present data or not; anything
  // else is only a command if it turns out to name a real lift in his
  // training history — so "check the eggs off the list" (the tick idiom,
  // below) and a stray remark that happens to start with "check" both fall
  // through rather than erroring, because resolveAny() returns null for a
  // fallthrough candidate that fits nothing real.
  // EASED DAYS: exact phrasings only (lib/dayStance.js)
  if (/^push me(?: today)?(?: anyway)?$|^push me anyway today$/.test(q)) return { verb: 'day.push', args: {} };
  if (/^ease off(?: again| today)?$|^go easy on me(?: today)?$/.test(q)) return { verb: 'day.ease', args: {} };
  // THE DAY'S DRESS: exact phrasings only (lib/dressDay.js)
  if (/^(?:please\s+)?take (?:the |your )?decorations down(?: now)?$|^take down (?:the |your )?decorations$/.test(q)) return { verb: 'dress.down', args: {} };
  // WHICH BRAIN: exact phrasings only; anything looser reaches the model's ACT
  if (/^(?:please\s+)?(?:switch|go|change|move)\s+(?:over\s+)?(?:to\s+)?(?:your\s+|the\s+)?local(?:\s+brain)?$|^use\s+(?:the\s+mac|your\s+local\s+brain)$/.test(q)) return { verb: 'brain.local', args: {} };
  if (/^(?:please\s+)?(?:switch|go|come|change)\s+(?:back\s+)?(?:over\s+)?to\s+claude$|^use\s+claude$|^back\s+to\s+claude$/.test(q)) return { verb: 'brain.claude', args: {} };
  if (/^(?:which|what)\s+brain\s+(?:are\s+you\s+(?:on|using)|is\s+(?:this|answering))$|^who(?:s| is)\s+answering$/.test(q)) return { verb: 'brain.which', args: {} };
  if (/^(?:run checks?|systems check|check everything|check all systems|check my systems)$/.test(q)) {
    return { verb: 'check.systems', args: {} };
  }
  // "check off X" / "check X off (the list)" is the tick idiom in either
  // word order, not a metric check — leave both alone for the pattern below
  if ((m = q.match(/^(?:check|run a check on)\s+(.+)$/)) && !/^off\s+/.test(m[1])) {
    const { text: afterReason, reason } = stripCheckReason(m[1]);
    const body = stripDomain(afterReason);
    if (!body.domain) {
      const name = body.text.replace(/^(?:my|the)\s+/, '').trim();
      if (name && !/^(?:it|that|this)$/.test(name)) {
        const args = reason ? { thing: name, reason: true } : { thing: name };
        return Object.prototype.hasOwnProperty.call(CHECK_ALIASES, name)
          ? { verb: 'check.thing', args }
          : { any: [{ verb: 'check.thing', args }], fallthrough: true };
      }
    }
  }
  if ((m = q.match(/^how(?:'s| is)\s+(?:my\s+)?(.+)$/))) {
    const { text: afterReason, reason } = stripCheckReason(m[1]);
    const name = afterReason.trim();
    // deliberately NOT a fallthrough candidate here: "how's it going",
    // "how's the weather" must reach the model, not be probed against his
    // lift history — only the fixed check nouns are sure enough for "how's"
    if (Object.prototype.hasOwnProperty.call(CHECK_ALIASES, name)) {
      return { verb: 'check.thing', args: reason ? { thing: name, reason: true } : { thing: name } };
    }
  }

  // THE INBOX, BY VOICE: "approve that", "undo that", "approve the recipe
  // card". A named card is a candidate — it is a command only when a card
  // by that name is actually there.
  if (/^(?:approve|accept|say yes to)\s+(?:it|that|this|the (?:last|latest|newest)(?:\s+(?:one|card|draft|proposal))?|the last thing)$/.test(q)) return { verb: 'inbox.approve', args: { card: 'latest' } };
  if ((m = q.match(/^(?:approve|accept)\s+(?:the\s+)?(.+?)(?:\s+(?:card|draft|proposal))?$/))) return { any: [{ verb: 'inbox.approve', args: { card: m[1] } }], fallthrough: true };

  // A SCREEN OF NOVA'S OWN: "open Fuel", "show me the shopping list", "go to
  // Train". At the Mac a bare "open notes" is the Mac's Notes app (Clicky,
  // below), unless he says it is Nova's — a tab, a screen, "in Nova".
  if ((m = q.match(/^(?:open|show(?: me)?|go to|take me to|bring up|pull up|switch to)\s+(?:up\s+)?(.+?)(?:\s+(?:in|on)\s+nova)?$/))) {
    const novaish = /\b(?:screen|tab|page|section)$|^nova'?s\s|\s(?:in|on)\s+nova$|^(?:go to|take me to|switch to)\b/.test(q) || /(?:in|on) nova$/.test(q);
    if (screenFor(m[1]) && (!ctx.fromMac || novaish)) return { verb: 'screen.open', args: { screen: m[1] } };
  }

  // WEIGHING IN: "I weigh 82", "weight 82.4", "log my weight 82.1 kg", "82.4 kilos
  // this morning". Always today's date; pounds and "yesterday" are not claimed
  // (they go to the model as before). A number outside 30-300 kg is still
  // claimed and refused in words, because the sentence plainly was a weigh-in.
  {
    const wq = q.replace(/(\d+)\s+point\s+(\d+)/g, '$1.$2');
    const NUM = '(\\d{1,3}(?:\\.\\d{1,2})?)';
    const UNIT = '(?:kgs?|kilos?|kilograms?)';
    const TIME = '(?:this morning|today|just now|right now|this evening|tonight|this arvo)';
    const lead = "(?:i weigh|i weighed|i just weighed|i'?m weighing|my weight(?: today| this morning)? is|weight(?: today| this morning)?|weigh[- ]in|log (?:my )?weight(?: (?:as|at|of))?|weighed in at|today'?s weight)";
    const w = wq.match(new RegExp(`^${lead}\\s*(?:is\\s+|at\\s+|:\\s*)?${NUM}(?:\\s*${UNIT})?(?:\\s+${TIME})?$`))
      || wq.match(new RegExp(`^(?:i'?m|i am)\\s+${NUM}\\s*${UNIT}(?:\\s+${TIME})?$`))
      || wq.match(new RegExp(`^${NUM}\\s*${UNIT}\\s+${TIME}$`));
    if (w) return { verb: 'weight.log', args: { kg: Number(w[1]) } };
  }

  // the Mac — before the lists, because "set the volume to 30" is otherwise
  // shopping.qty for an item called "volume"
  const mac = parseMac(q, ctx);
  if (mac === NOT_HERE) return null;
  if (mac) return mac;

  if ((m = q.match(/^(?:run|trigger|fire|launch)\s+(?:the\s+|my\s+)?(?:shortcut\s+)?(.+?)(?:\s+shortcut)?$/))) {
    return { any: [{ verb: 'shortcut.run', args: { name: m[1] } }], fallthrough: true };
  }

  if ((m = q.match(new RegExp(`^(?:(?:i(?:'ve| have|'m)?\\s+)?(?:had|ate|eaten|finished|done with|done)\\s+(?:my\\s+|the\\s+)?${MEAL}|(?:mark|log|tick)\\s+${MEAL}\\s+(?:as\\s+)?(?:eaten|done|had))$`)))) {
    return { verb: 'meal.eaten', args: { slot: m[1] || m[2] } };
  }
  if ((m = q.match(new RegExp(`^(?:un-?mark|unmark|undo|untick)\\s+(?:my\\s+)?${MEAL}(?:\\s+(?:as\\s+)?(?:eaten|done))?$`)))) return { verb: 'meal.uneaten', args: { slot: m[1] } };

  if ((m = q.match(/^(?:clear|empty|wipe)\s+(?:the\s+|my\s+)?(?:whole\s+|entire\s+)?(?:shopping\s+)?list$/))) return { verb: 'shopping.clear', args: {} };

  // "undo that" — the newest thing with an undo; "undo the X" when a filed
  // thing is called that (after the meal rule, which owns "undo lunch")
  if (/^(?:undo|reverse|take back)\s+(?:that|it|this|the last (?:one|thing|change|action)|what you (?:just )?did|your last (?:one|change|action))$/.test(q)) return { verb: 'inbox.undo', args: { card: 'latest' } };
  if ((m = q.match(/^undo\s+(?:the\s+)?(.+)$/))) return { any: [{ verb: 'inbox.undo', args: { card: m[1] } }], fallthrough: true };

  // "remind me to X at 6" — the deterministic path in front of the capture
  // classifier: it only claims the sentence when the TIME is certain.
  if ((m = q.match(/^remind me (?:to |about |that )?(.+)$/)) || (m = q.match(/^(?:set|make|create|add|put in)\s+(?:a|me a|an)\s+reminder\s+(?:to\s+|for\s+|about\s+|that\s+)?(.+)$/))) {
    // the tail of what he said, with its capitals (lowercasing ASCII keeps
    // the length, so the tail lines up; anything else keeps the lower form)
    const cased = normCased(text);
    const rest = cased.length === q.length ? cased.slice(cased.length - m[1].length) : m[1];
    return { any: [{ verb: 'reminder.set', args: { text: rest, when: rest } }], fallthrough: true };
  }

  if ((m = q.match(/^(?:add|put)\s+(.+?)\s+(?:to|on|onto)\s+(?:my\s+)?(?:to-?dos?|to-?do list|todo list|list of to-?dos)$/)) || (m = q.match(/^(?:to-?do|todo):\s*(.+)$/))) {
    return { verb: 'todo.add', args: { text: m[1] } };
  }
  // the fridge: "I cooked 8 burrito bowls" · "made 6 chilli beef" · "4 works burgers left"
  // EDITS TO WHAT IS ALREADY WRITTEN (phase 4). All four are confirm verbs, so
  // a grammar hit still only proposes — but the sentences below are the ones he
  // actually says while looking at a wrong number, and they must not be handed
  // to a model that might guess at which entry he means.
  //
  // "that protein bar was 25 grams of protein" / "the last one was 400 calories"
  if ((m = q.match(/^(?:actually,?\s+)?(?:that|the)\s+(.+?)\s+(?:was|is|should be)\s+(\d{1,4}(?:\.\d+)?)\s*(?:g|grams?)?\s*(?:of\s+)?(protein|carbs?|carbohydrates?|fat|calories|kcal|cals?)$/))) {
    const field = /^prot/.test(m[3]) ? 'p' : /^carb/.test(m[3]) ? 'c' : /^fat/.test(m[3]) ? 'f' : 'kcal';
    return { any: [{ verb: 'foodlog.fix', args: { entry: m[1], [field]: Number(m[2]) } }], fallthrough: true };
  }
  // "IT WAS 2 SERVINGS": scaling what is already logged. Candidates, never a
  // silent write, and only if there is something logged to scale.
  {
    const NUMWORD = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, 'a half': 0.5, 'half a': 0.5, 'a third': 1 / 3, 'a quarter': 0.25, quarter: 0.25, 'one and a half': 1.5 };
    const numOf = (w) => (/^\d+(?:\.\d+)?$/.test(w) ? Number(w) : NUMWORD[w]);
    const WORDS = Object.keys(NUMWORD).sort((a, b) => b.length - a.length).join('|');
    if ((m = q.match(new RegExp(`^(?:actually,?\\s+)?(?:it|that|this)\\s+(?:was|is)\\s+(?:only\\s+|just\\s+)?(\\d+(?:\\.\\d+)?|${WORDS})\\s*(?:x\\s*)?(?:servings?|serves?|portions?|times(?:\\s+that)?)$`)))) {
      const n = numOf(m[1]);
      if (n > 0) return { any: [{ verb: 'foodlog.fix', args: { entry: 'that', scale: n } }], fallthrough: true };
    }
    if ((m = q.match(/^(?:actually,?\s+)?(?:it|that|this)\s+(?:was|is)\s+(?:only\s+|just\s+)?(half|a half|a third|a quarter|double|twice|triple)(?:\s+(?:of\s+)?(?:that|it|this|as much))?$/))) {
      const n = { half: 0.5, 'a half': 0.5, 'a third': 1 / 3, 'a quarter': 0.25, double: 2, twice: 2, triple: 3 }[m[1]];
      return { any: [{ verb: 'foodlog.fix', args: { entry: 'that', scale: n } }], fallthrough: true };
    }
    if ((m = q.match(/^(double|triple|halve|half)\s+(?:that|it|this)$/)) || (m = q.match(/^(twice)\s+(?:that|it|this)$/))) {
      const n = { double: 2, twice: 2, triple: 3, halve: 0.5, half: 0.5 }[m[1]];
      return { any: [{ verb: 'foodlog.fix', args: { entry: 'that', scale: n } }], fallthrough: true };
    }
    // "make the rice 200 g" / "change the chicken to 150 grams"
    if ((m = q.match(/^(?:make|change|set)\s+(?:the\s+|my\s+)?(.+?)\s+(?:to\s+|=\s*)?(\d{1,4}(?:\.\d+)?)\s*(?:g|grams?)$/))) {
      return { any: [{ verb: 'foodlog.fix', args: { entry: m[1], grams: Number(m[2]) } }], fallthrough: true };
    }
  }
  // "take the protein bar off today's log" — a removal that names the log is
  // sure; a bare "remove X" stays a shopping edit, which is what it usually is
  if ((m = q.match(/^(?:take|get)\s+(?:the\s+)?(.+?)\s+(?:off|out of)\s+(?:the\s+|my\s+|today's\s+)*food\s*log$/))
    || (m = q.match(/^(?:delete|remove)\s+(?:the\s+)?(.+?)\s+from\s+(?:the\s+|my\s+|today's\s+)*food\s*log$/))) {
    return { verb: 'foodlog.remove', args: { entry: m[1] } };
  }
  // "my bench press second set was 80 for 8" / "bench press last set was 80 kg x 8"
  if ((m = q.match(/^(?:my\s+|the\s+)?(.+?)\s+(first|second|third|fourth|fifth|last|\d{1,2}(?:st|nd|rd|th))\s+set\s+(?:was|is|should be)\s+(\d{1,3}(?:\.\d+)?)\s*(?:kg)?\s*(?:for|x|×|by)\s*(\d{1,3})$/))) {
    const set = /^\d/.test(m[2]) ? m[2].replace(/\D/g, '') : m[2];
    return { verb: 'workout.set', args: { exercise: m[1], set, weight: Number(m[3]), reps: Number(m[4]) } };
  }
  // A SET LOGGED OUTSIDE A SESSION (workout.log). Two kinds of sentence:
  //  - SURE: a "did/logged" lead, a kg or reps unit, or "N sets of": the lift's
  //    name is resolved against his library and an unknown one is said back.
  //  - BARE ("bench 60 for 8"): a candidate only; it is a command when the name
  //    is a real exercise of his, ordinary talk otherwise.
  {
    const LEADRE = "(?:(?:i\\s+)?(?:just\\s+|have\\s+|'ve\\s+)?(?:did|done|logged|log|hit|finished|smashed)\\s+)?";
    const NAME = "([a-z][a-z' -]{1,40}?)";
    const KGU = '(?:kgs?|kilos?|kilograms?)';
    const NUM = '(\\d{1,3}(?:\\.\\d+)?)';
    const hasLead = /^(?:i\s+)?(?:just\s+|have\s+|'ve\s+)?(?:did|done|logged|log|hit|finished|smashed)\s/.test(q);
    if ((m = q.match(new RegExp(`^${LEADRE}${NAME}\\s+${NUM}\\s*${KGU}\\s*(?:for|x|×|by)?\\s*(\\d{1,3})(?:\\s*(?:reps?|times))?$`)))) {
      return { verb: 'workout.log', args: { exercise: m[1], weight: Number(m[2]), reps: Number(m[3]) } };
    }
    if ((m = q.match(new RegExp(`^${LEADRE}${NAME}\\s+${NUM}\\s*(?:for|x|×)\\s*(\\d{1,3})(\\s*reps?)?$`)))) {
      const cand = { verb: 'workout.log', args: { exercise: m[1], weight: Number(m[2]), reps: Number(m[3]) } };
      return hasLead || m[4] ? cand : { any: [cand], fallthrough: true };
    }
    if ((m = q.match(new RegExp(`^${LEADRE}(\\d{1,2})\\s+sets?\\s+of\\s+(\\d{1,3})\\s+${NAME}(?:\\s+(?:at|with|using)\\s+${NUM}\\s*(?:${KGU})?)?$`)))) {
      return { verb: 'workout.log', args: { exercise: m[3], sets: Number(m[1]), reps: Number(m[2]), ...(m[4] ? { weight: Number(m[4]) } : {}) } };
    }
  }
  // "add 30g of oats to the banana bread baked oats"
  if ((m = q.match(/^add\s+(.+?)\s+to\s+(?:the\s+|my\s+)?(.+?)\s*(?:recipe)?$/)) && !/shopping|list|to-?do|todo|calendar|journal/.test(q)) {
    return { any: [{ verb: 'recipe.ingredient', args: { recipe: m[2], add: m[1] } }], fallthrough: true };
  }

  if ((m = q.match(/^(?:i(?:'ve| have|'ve just| just)?\s+)?(?:cooked|made|prepped|batch[- ]cooked)\s+(\d{1,3})\s+(?:portions?\s+(?:of\s+)?|more\s+|x\s+)?(.+?)(?:\s+(?:portions?|meals?|serves?|servings?))?$/))) {
    return { verb: 'meal.cooked', args: { recipe: m[2], portions: Number(m[1]) } };
  }
  if ((m = q.match(/^(\d{1,3})\s+(?:portions?\s+(?:of\s+)?)?(.+?)\s+(?:left|remaining|in the fridge)$/)) || (m = q.match(/^(?:set\s+)?(.+?)\s+portions?\s+(?:to|=)\s+(\d{1,3})(?:\s+left)?$/))) {
    const count = Number(m[1]) >= 0 && /^\d/.test(m[1]) ? Number(m[1]) : Number(m[2]);
    const recipe = /^\d/.test(m[1]) ? m[2] : m[1];
    return { any: [{ verb: 'meal.portions', args: { recipe, count } }], fallthrough: true };
  }
  if ((m = q.match(/^(?:journal|diary):\s*(.+)$/)) || (m = q.match(/^(?:write|put|note)\s+(?:in|into)\s+(?:my\s+)?journal:?\s+(.+)$/))) {
    return { verb: 'journal.add', args: { text: m[1] } };
  }
  if ((m = q.match(new RegExp(`^(?:make|set|put|swap|change)\\s+${MEAL}\\s+(?:(?:to|as|=)\\s+)?(.+)$`))) || (m = q.match(new RegExp(`^(?:put|use)\\s+(.+?)\\s+(?:in|for|as)\\s+${MEAL}$`)))) {
    const slot = isMealWord(m[1]) ? m[1] : m[2];
    const recipe = isMealWord(m[1]) ? m[2] : m[1];
    return { verb: 'recipe.slot', args: { slot, recipe } };
  }
  if ((m = q.match(/^(?:move|put|file|recategori[sz]e|change)\s+(.+?)\s+(?:to|into|under)\s+(personal|work|fitness|errands?|later)$/))) {
    return { verb: 'todo.move', args: { text: m[1], category: m[2] } };
  }

  if ((m = q.match(/^(?:set|change|make)\s+(.+?)\s+(?:(?:qty|quantity)\s+)?(?:to|=)\s+(\d{1,2})$/))) return { verb: 'shopping.qty', args: { item: m[1], qty: Number(m[2]) } };
  if ((m = q.match(/^(\d{1,2})\s*(?:x|×)\s+(.+)$/))) return { verb: 'shopping.qty', args: { item: m[2], qty: Number(m[1]) } };

  if ((m = q.match(/^(?:un-?tick|untick|uncheck|reopen|re-?open|put back)\s+(.+)$/))) {
    const body = stripDomain(m[1]);
    return body.domain === 'shopping' ? { verb: 'shopping.undone', args: { item: body.text } }
      : body.domain === 'todo' ? { verb: 'todo.reopen', args: { text: body.text } }
        : { any: [{ verb: 'todo.reopen', args: { text: body.text } }, { verb: 'shopping.undone', args: { item: body.text } }] };
  }

  if ((m = q.match(/^(?:mark|set)\s+(.+?)\s+(?:as\s+)?(done|skipped|skip)$/))) {
    const body = stripDomain(m[1]);
    const outcome = m[2] === 'skip' ? 'skipped' : m[2];
    if (body.domain === 'plan' || outcome === 'skipped') return { verb: 'plan.priority', args: { priority: body.text, outcome } };
    if (body.domain === 'todo') return { verb: 'todo.done', args: { text: body.text } };
    if (body.domain === 'shopping') return { verb: 'shopping.done', args: { item: body.text } };
    return { any: [{ verb: 'plan.priority', args: { priority: body.text, outcome } }, { verb: 'todo.done', args: { text: body.text } }, { verb: 'shopping.done', args: { item: body.text } }] };
  }

  if ((m = q.match(/^(?:tick|check|cross|complete|finish|finished|done with|done|got|bought|i (?:got|bought|did|finished|completed))\s+(?:off\s+)?(.+)$/))) {
    let body = m[1].replace(/\s+(?:off|as done|done|as complete|complete)$/, '');
    const d = stripDomain(body);
    body = d.text;
    const boughtish = /^(?:got|bought|i (?:got|bought))/.test(q);
    if (d.domain === 'shopping' || (boughtish && !d.domain)) return { verb: 'shopping.done', args: { item: body } };
    if (d.domain === 'todo') return { verb: 'todo.done', args: { text: body } };
    if (d.domain === 'plan') return { verb: 'plan.priority', args: { priority: body, outcome: 'done' } };
    return { any: [{ verb: 'todo.done', args: { text: body } }, { verb: 'shopping.done', args: { item: body } }, { verb: 'plan.priority', args: { priority: body, outcome: 'done' } }] };
  }
  // the words ARE one of his Shortcuts — "goodnight", "turn on my bedroom
  // lights", "I'm off to gym". Only an exact or prefix fit counts; anything
  // short of that goes to the model.
  const names = hands()?.knownShortcuts() || [];
  if (names.length && q.length >= 4) {
    const hit = matchName(names.map((n) => ({ name: n })), q);
    if (hit.hit && hit.score >= 3) return { verb: 'shortcut.run', args: { name: hit.hit.name } };
  }
  return null;
}

function stripDomain(s) {
  const m = s.match(DOMAIN_SUFFIX);
  if (!m) return { text: s, domain: null };
  const d = m[1];
  const domain = /shopping/.test(d) ? 'shopping' : /plan/.test(d) ? 'plan' : /to-?do/.test(d) ? 'todo' : 'shopping';
  return { text: s.replace(DOMAIN_SUFFIX, ''), domain: d === 'list' ? 'shopping' : domain };
}

// Words that fit two domains: try each against his real data. Exactly one
// resolves → that one runs. None → the first honest reason. More than one →
// ask him, listing what matched where; nothing runs.
async function probe(vaultPath, cand) {
  try {
    // "check my bench" only counts as a command if his training history
    // actually has a lift by that name — otherwise this was never a check
    // at all (a stray remark starting with "check" must reach the model,
    // not an "I don't have a check for X" error)
    if (cand.verb === 'check.thing') {
      const { matchLift } = await import('./reflex.js');
      const { loadSessions } = await import('./workoutSessions.js');
      const sessions = await loadSessions(vaultPath, { limit: 60 });
      const pool = [...new Map(sessions.flatMap((s) => s.exercises || []).map((e) => [e.exerciseId, { exerciseId: e.exerciseId, name: e.name }])).values()];
      const found = matchLift(pool, cand.args.thing);
      if (found.kind === 'none') return { ok: false, why: `no lift called "${cand.args.thing}"` };
      return { ok: true, label: found.kind === 'one' ? `the lift "${found.lift.name}"` : `which lift (${found.choices.map((c) => c.name).join(', ')})` };
    }
    if (cand.verb === 'todo.done') { const t = await openTodo(vaultPath, cand.args.text, { wantChecked: false }); return { ok: true, label: `the to-do "${t.text}"` }; }
    if (cand.verb === 'todo.reopen') { const t = await openTodo(vaultPath, cand.args.text, { wantChecked: true }); return { ok: true, label: `the to-do "${t.text}"` }; }
    if (cand.verb === 'shopping.done') { const i = await shoppingItem(vaultPath, cand.args.item, { wantChecked: false }); return { ok: true, label: `${i.name} on the shopping list` }; }
    if (cand.verb === 'shopping.undone') { const i = await shoppingItem(vaultPath, cand.args.item, { wantChecked: true }); return { ok: true, label: `${i.name} on the shopping list` }; }
    if (cand.verb === 'meal.portions') {
      const { loadRecipeData } = await rotationLibs();
      const { recipes } = await loadRecipeData(vaultPath);
      const m = matchName(recipes, cand.args.recipe);
      return m.hit ? { ok: true, label: `the portions of ${m.hit.name}` } : { ok: false, why: m.why };
    }
    // the edit candidates: they only count as a command if the thing he is
    // correcting is actually there — "that protein bar was 25 grams" is a
    // command when a protein bar is logged, and ordinary conversation when
    // it is not
    if (cand.verb === 'foodlog.fix') {
      const { entry, item } = await findLogTarget(cand.args.entry, cand.args.date, cand.args.item);
      return { ok: true, label: item ? `the line "${item.name}" in "${entry.name}"` : `the food log entry "${entry.name}"` };
    }
    if (cand.verb === 'recipe.ingredient') {
      const { loadRecipes } = await import('./recipes.js');
      const m = matchName(await loadRecipes(vaultPath), cand.args.recipe);
      return m.hit ? { ok: true, label: `the recipe "${m.hit.name}"` } : { ok: false, why: m.why };
    }
    if (cand.verb === 'workout.log') {
      const { loadExerciseLibrary } = await import('./exercises.js');
      const m = matchExercise((await loadExerciseLibrary(vaultPath)).exercises, cand.args.exercise);
      return m.hit ? { ok: true, label: `the lift "${m.hit.name}"` } : { ok: false, why: `no single exercise called "${cand.args.exercise}"` };
    }
    if (cand.verb === 'reminder.set') {
      const { parseWhen } = await import('./whenParser.js');
      const read = parseWhen(String(cand.args.when || ''));
      if (!read) return { ok: false, why: 'no time in it' };
      cand.args.text = read.text || cand.args.text;
      cand.args.when = String(cand.args.when);
      return { ok: true, label: 'a reminder' };
    }
    if (cand.verb === 'shortcut.run') {
      const { listShortcuts } = await import('./hands.js');
      const m = matchName((await listShortcuts()).map((n) => ({ name: n })), cand.args.name);
      return m.hit ? { ok: true, label: `the Shortcut "${m.hit.name}"` } : { ok: false, why: m.why };
    }
    if (cand.verb === 'mac.open') {
      const { resolveTarget } = await import('./macHand.js');
      const t = await resolveTarget(cand.args.target, { where: cand.args.where || null });
      return { ok: true, label: t.label };
    }
    if (cand.verb === 'inbox.approve' || cand.verb === 'inbox.undo') return probeCard(cand.verb, cand.args.card);
    if (cand.verb === 'plan.priority') {
      const plan = await todaysPlan(); if (!plan) return { ok: false, why: 'no plan today' };
      const m = matchName(plan.decision.payload.priorities.map((p, i) => ({ i, name: p.text || p.title || p.label || String(p) })), cand.args.priority);
      return m.hit ? { ok: true, label: `today's priority "${m.hit.name}"` } : { ok: false, why: m.why };
    }
    return { ok: false, why: 'unknown' };
  } catch (e) { return { ok: false, why: e.message }; }
}

export async function resolveAny(vaultPath, parsed) {
  if (!parsed?.any) return parsed;
  const results = await Promise.all(parsed.any.map(async (c) => ({ c, r: await probe(vaultPath, c) })));
  const hits = results.filter((x) => x.r.ok);
  if (hits.length === 1) return hits[0].c;
  if (hits.length > 1) throw new Error(`that could be ${hits.map((h) => h.r.label).join(', or ')} — which one?`);
  const ambiguous = results.find((x) => /which one/.test(x.r.why));
  // a fallthrough candidate that fit NOTHING was never a command; one that
  // fit two things is still his to settle
  if (!hits.length && parsed.fallthrough && !ambiguous) return null;
  throw new Error(ambiguous ? ambiguous.r.why : `I couldn't find "${parsed.any[0].args.text || parsed.any[0].args.item || parsed.any[0].args.priority}" on your to-dos, shopping list or today's plan`);
}

// The front door's fast path: a command the grammar is sure about runs
// here, no model. Returns null when the words are not a command; a
// { text, acted?, proposal? } when they are — including the honest "which
// one?" when his words fit two things.
export async function tryCommand(vaultPath, question, ctx = {}) {
  // "do X, then open Y (so I can confirm)" — X first, exactly as if it had
  // been said alone; only an X that actually happened earns the open
  const split = splitThenOpen(question);
  if (split && split.head) {
    const head = await tryCommand(vaultPath, split.head, ctx);
    if (!head || head.miss || !head.acted) return head;
    const target = split.tail || SHOW_FOR[head.matched] || null;
    if (!target) return { ...head, text: `${head.text} There's nothing I can open for that.` };
    try {
      const shown = await runVerb(vaultPath, question, { verb: 'mac.open', args: { target } }, { source: 'voice', fromMac: !!ctx.fromMac, forceConfirm: !!ctx.forceConfirm });
      return { ...head, text: `${head.text} ${shown.acted.said}`, shown: shown.acted };
    } catch (e) {
      return { ...head, text: `${head.text} But ${e.message}${/[.?!]$/.test(e.message) ? '' : '.'}` };
    }
  }
  const parsed = parseCommand(question, ctx);
  if (!parsed) return null;
  try {
    const cmd = await resolveAny(vaultPath, parsed);
    if (!cmd) return null; // the words fit no real thing — not a command after all
    const out = await runVerb(vaultPath, question, cmd, { source: 'voice', fromMac: !!ctx.fromMac, direct: !!ctx.direct, forceConfirm: !!ctx.forceConfirm });
    if (out.gated) return { matched: cmd.verb, text: out.said, modelChoicePending: out.gated };
    if (out.acted) return { matched: cmd.verb, text: out.acted.said, acted: out.acted };
    return { matched: cmd.verb, text: `${out.proposal.title} — say yes and it's done.`, proposal: out.proposal };
  } catch (e) {
    return { matched: 'command-miss', text: `${e.message[0].toUpperCase()}${e.message.slice(1)}${/[.?!]$/.test(e.message) ? '' : '.'}`, miss: true };
  }
}
