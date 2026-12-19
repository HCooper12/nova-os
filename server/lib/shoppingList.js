import { randomUUID } from 'node:crypto';
import matter from 'gray-matter';
import { appendFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createVaultStateFile, createWriteLock } from './vaultStateFile.js';
import { laneSkipped, laneEnabled } from './modelPrefs.js';
import { parseModelJson } from './jsonSalvage.js';
import { runTextLane } from './textLane.js';
import { splitForAdd } from '../../src/shopAmount.js';

const LIST_REL_PATH = 'Wiki/Health/Shopping List.md';
const CATEGORIES = ['Produce', 'Meat & Protein', 'Dairy & Eggs', 'Pantry & Seasonings', 'Frozen', 'Bakery', 'Beverages', 'Household & Other'];

function bodyFor(items) {
  const lines = ['# Shopping List', '', 'Managed via Nova OS.', ''];
  for (const cat of CATEGORIES) {
    const inCat = items.filter((i) => i.category === cat);
    if (!inCat.length) continue;
    lines.push(`## ${cat}`, '');
    for (const item of inCat) {
      const qty = Number(item.qty) > 1 ? `${Number(item.qty)} × ` : '';
      const amount = item.amount ? `${item.amount} ` : '';
      lines.push(`- [${item.checked ? 'x' : ' '}] ${qty}${amount}${item.name}${item.source ? ` _(from ${item.source})_` : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

// Cache + iCloud staleness handling + external-edit detection live in the
// shared helper — see vaultStateFile.js.
const stateFile = createVaultStateFile({
  relPath: LIST_REL_PATH,
  parse: (raw) => matter(raw).data.items || [],
  empty: () => [],
});

// A first read iCloud refused comes back EMPTY from the state file, and an
// empty list is a claim: the phone drew no list, a tick said "item not
// found" (400, so the phone dropped it), a removal answered 200 having
// removed nothing. A refused read with nothing cached is unknown, so it
// throws its own error (a syscall, errno -11) and the route answers 503
// (lib/requestErrors.js writeStatus). A good copy read before is still used.
async function getItems(vaultPath) {
  const items = await stateFile.load(vaultPath);
  const failed = stateFile.readFailure();
  if (failed && !items.length) throw failed;
  return items;
}

// Test hook: the list as if the server had just started.
export function _resetForTests() {
  stateFile._reset();
}

const withWriteLock = createWriteLock();

// WHAT CAME AND WENT (15 Nov 2026). He added cottage cheese, it was not on
// his list hours later, and nothing on the Mac could say whether it ever
// arrived or which tap took it off. Every save now appends what it added
// and removed (names, amounts, the meal) to an operational history in
// server/data. Ticks are not logged; they are not losses.
const HISTORY = () => path.join(process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), 'shopping-history.jsonl');
// A removed line keeps its aisle and count too, so "Taken off today" (mockup
// 118) can put it back as it was; `via` says which door took it off.
const brief = (i) => ({ id: i.id, name: i.name, ...(i.amount ? { amount: i.amount } : {}), ...(i.source ? { for: i.source } : {}), ...(i.checked ? { ticked: true } : {}) });
const whole = (i) => ({ ...brief(i), ...(i.category ? { category: i.category } : {}), ...(Number(i.qty) > 1 ? { qty: Number(i.qty) } : {}) });
async function noteHistory(before, after, via) {
  try {
    const was = new Set(before.map((i) => i.id));
    const now = new Set(after.map((i) => i.id));
    const added = after.filter((i) => !was.has(i.id)).map(brief);
    const removed = before.filter((i) => !now.has(i.id)).map(whole);
    if (!added.length && !removed.length) return;
    await appendFile(HISTORY(), `${JSON.stringify({ at: new Date().toISOString(), ...(via ? { via } : {}), ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}) })}\n`);
  } catch { /* the history is a receipt, never a reason a save fails */ }
}

async function persist(vaultPath, items, via = null) {
  const before = await getItems(vaultPath).catch(() => []);
  const frontmatter = { type: 'shopping-list', updated: new Date().toISOString().slice(0, 10), items };
  const content = matter.stringify(bodyFor(items), frontmatter);
  await stateFile.write(vaultPath, content, items);
  await noteHistory(before || [], items, via);
}

// TAKEN OFF TODAY (mockup 118, his yes 17 Nov 2026): every line removed since
// midnight where he lives, newest first, that is not back on the list. What
// the history holds is all it says; a line removed before the history began
// is simply not there.
const DAY_TZ = 'Australia/Melbourne';
const dayOf = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: DAY_TZ });
export async function takenOffToday(vaultPath, now = new Date()) {
  const { readFile } = await import('node:fs/promises');
  let text = '';
  try { text = await readFile(HISTORY(), 'utf8'); } catch { return []; }
  const today = dayOf(now);
  const have = new Set((await getItems(vaultPath).catch(() => [])).map((i) => i.id));
  const out = new Map();
  for (const ln of text.split('\n')) {
    if (!ln.trim()) continue;
    let row;
    try { row = JSON.parse(ln); } catch { continue; }
    if (!row || !row.at || dayOf(row.at) !== today) continue;
    // an add he took back with its own Undo never left the list as a loss
    if (row.via === 'undo') continue;
    for (const r of row.removed || []) {
      if (!r?.id || have.has(r.id)) continue;
      out.set(r.id, { ...r, at: row.at, via: row.via || null });
    }
  }
  return [...out.values()].sort((a, b) => (a.at < b.at ? 1 : -1));
}

export async function loadShoppingList(vaultPath) {
  return { items: await getItems(vaultPath), categories: CATEGORIES };
}

export const SHOPPING_CATEGORIES = CATEGORIES;

// Deterministic add for pre-categorized items (the inbox classifier already
// chose categories, so no claude call happens here). Returns the added items
// with their assigned ids so the caller can undo them later.
export async function addItemsDirect(vaultPath, newItems) {
  const added = newItems
    .map((raw) => {
      // A caller that already split keeps its amount; one that passed a whole
      // ingredient line ("1kg raw chicken breast") gets it split here, so no
      // add path can drop the number.
      const s = raw.amount ? { amount: raw.amount, name: String(raw.name || '').trim() } : splitForAdd(raw);
      return { ...raw, name: s.name, amount: s.amount };
    })
    .map((it) => ({
      // an id the phone chose (mockup 142: it planned the add, maybe with no
      // signal) is kept, so a send that is retried finds it already there
      id: itemId(it.id) || randomUUID().slice(0, 8),
      name: String(it.name || '').trim(),
      category: CATEGORIES.includes(it.category) ? it.category : 'Household & Other',
      checked: false,
      // How many to buy. 1 is the honest default — an item with no stated
      // quantity means "one of these", not "unspecified".
      qty: normalizeQty(it.qty),
      // what the recipe called for, e.g. "1kg" — distinct from qty, which is
      // how many of THAT he is buying
      amount: it.amount ? String(it.amount).trim().slice(0, 24) : null,
      source: it.source ? String(it.source).trim().slice(0, 160) : null,
    }))
    .filter((it) => it.name);
  if (!added.length) throw new Error('no items to add');
  let fresh = [];
  await withWriteLock(async () => {
    const current = await getItems(vaultPath);
    const have = new Set(current.map((i) => i.id));
    fresh = added.filter((i) => !have.has(i.id));
    if (fresh.length) await persist(vaultPath, [...current, ...fresh]);
  });
  return fresh;
}

// an item id from outside: short, plain, or none
// MENDING WHAT THE OLD AMOUNT READER BROKE (mockup 142, 19 Dec 2026). The
// reader before src/shopAmount.js cut a unit's letters off the next word, so
// "50 grams spinach" went on his list as "rams spinach, 50 g" and "30 low fat
// cheese" as "ow fat cheese, 30 l". Each broken line is read again from the
// recipe it came from (every version of it), by code. The aisle is kept
// unless it was the catch-all and the mended name places it for certain.
// Returns what changed, each with its "before", so it is undone exactly.
export async function mendItems(vaultPath, recipes, { dryRun = false } = {}) {
  const { repairSplit } = await import('../../src/shopAmount.js');
  const { guessCategory } = await import('../../src/shopAisle.js');
  const linesOf = new Map();
  for (const r of recipes || []) {
    const all = [r, ...(r.alternates || [])].flatMap((v) => (v.ingredients || []).map((i) => String(i?.name ?? i ?? '')));
    if (r.name) linesOf.set(r.name, [...(linesOf.get(r.name) || []), ...all]);
  }
  const plan = (items) => items.flatMap((it) => {
    const lines = it.source ? linesOf.get(it.source) : null;
    const fix = lines ? repairSplit(it, lines) : null;
    if (!fix || (fix.name === it.name && (fix.amount || null) === (it.amount || null))) return [];
    const g = it.category === 'Household & Other' ? guessCategory(fix.name) : null;
    return [{ id: it.id, before: { name: it.name, amount: it.amount || null, category: it.category }, after: { name: fix.name, amount: fix.amount || null, category: g?.sure ? g.category : it.category } }];
  });
  if (dryRun) return plan(await getItems(vaultPath));
  return withWriteLock(async () => {
    const items = [...(await getItems(vaultPath))];
    const fixes = plan(items);
    if (!fixes.length) return [];
    const by = new Map(fixes.map((f) => [f.id, f.after]));
    await persist(vaultPath, items.map((it) => (by.has(it.id) ? { ...it, ...by.get(it.id) } : it)));
    return fixes;
  });
}
// Undo of a mend: each line back exactly as it was before, by id
export async function unmendItems(vaultPath, before) {
  const was = new Map((before || []).filter((b) => b?.id).map((b) => [b.id, b]));
  return withWriteLock(async () => {
    const items = await getItems(vaultPath);
    let n = 0;
    const next = items.map((it) => {
      const b = was.get(it.id);
      if (!b) return it;
      n += 1;
      return { ...it, name: b.name, amount: b.amount ?? null, category: b.category || it.category };
    });
    if (n) await persist(vaultPath, next);
    return n;
  });
}

export function itemId(v) {
  const s = String(v ?? '').trim();
  return /^[A-Za-z0-9_-]{4,40}$/.test(s) ? s : null;
}

// THE AMOUNT AN INGREDIENT CALLS FOR ("1kg", "10 slices", "1 x 250g") is
// split off by code, never by the categorising model (it once deleted the
// 1kg from his Chicken Caesar). Since mockup 142 the reader lives in
// src/shopAmount.js, shared with the phone, which plans an add itself when
// there is no signal; "50 grams spinach" no longer files "rams spinach".
export { splitAmount, splitForAdd } from '../../src/shopAmount.js';

// Quantities are whole counts he can act on in a shop: at least one, and
// capped so a slipped keypress cannot ask for four thousand yoghurts.
export const MAX_QTY = 99;
export function normalizeQty(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_QTY);
}

export async function setItemQty(vaultPath, id, qty) {
  return withWriteLock(async () => {
    const items = [...(await getItems(vaultPath))];
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error('item not found');
    items[idx] = { ...items[idx], qty: normalizeQty(qty) };
    await persist(vaultPath, items);
    return items;
  });
}

export async function removeItems(vaultPath, ids, { via = null } = {}) {
  const idSet = new Set(ids);
  return withWriteLock(async () => {
    const current = await getItems(vaultPath);
    const remaining = current.filter((i) => !idSet.has(i.id));
    const removedCount = current.length - remaining.length;
    await persist(vaultPath, remaining, via);
    return removedCount;
  });
}

// Remove some lines and hand back exactly what left (for Undo through
// restoreItems, which puts them back verbatim with the same ids).
export async function removeItemsReturning(vaultPath, ids, { via = null } = {}) {
  const idSet = new Set(ids);
  return withWriteLock(async () => {
    const current = await getItems(vaultPath);
    const removed = current.filter((i) => idSet.has(i.id));
    const items = current.filter((i) => !idSet.has(i.id));
    if (removed.length) await persist(vaultPath, items, via);
    return { items, removed };
  });
}

export async function toggleItem(vaultPath, id, checked) {
  return withWriteLock(async () => {
    const items = [...(await getItems(vaultPath))];
    const idx = items.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error('item not found');
    items[idx] = { ...items[idx], checked };
    await persist(vaultPath, items);
    return items;
  });
}

export async function confirmCompletion(vaultPath, { via = null } = {}) {
  return withWriteLock(async () => {
    const items = (await getItems(vaultPath)).filter((i) => !i.checked);
    await persist(vaultPath, items, via);
    return items;
  });
}

// CLEAR THE WHOLE LIST. Ticking twenty things off one at a time to empty a
// list is bookkeeping, not shopping. Returns everything it removed so the
// caller can put it straight back — wiping a list is the most destructive
// thing this file does, and "everything writeable is undoable" is not
// optional for the destructive ones.
export async function clearAll(vaultPath, { via = null } = {}) {
  return withWriteLock(async () => {
    const cleared = await getItems(vaultPath);
    if (cleared.length) await persist(vaultPath, [], via);
    return cleared;
  });
}

// The undo half. Restores items VERBATIM — same ids, same categories, same
// checked state — so an undo returns the list he had, not a reconstruction
// of it. Items already present are skipped rather than duplicated, which
// makes a double-tapped undo harmless.
export async function restoreItems(vaultPath, items) {
  const incoming = (Array.isArray(items) ? items : [])
    .map((it) => ({
      id: String(it?.id || '').trim() || randomUUID().slice(0, 8),
      name: String(it?.name || '').trim(),
      category: CATEGORIES.includes(it?.category) ? it.category : 'Household & Other',
      checked: !!it?.checked,
      qty: normalizeQty(it?.qty),
      amount: it?.amount ? String(it.amount).trim().slice(0, 24) : null,
      source: it?.source || null,
    }))
    .filter((it) => it.name);
  if (!incoming.length) throw new Error('nothing to restore');
  return withWriteLock(async () => {
    const current = await getItems(vaultPath);
    const have = new Set(current.map((i) => i.id));
    const merged = [...current, ...incoming.filter((i) => !have.has(i.id))];
    await persist(vaultPath, merged);
    return merged;
  });
}

// --- add-items categorization job (async, claude-powered) ---
const jobs = new Map();

// THE ADD NEVER WAITS ON A MODEL (18 Oct 2026, his report: "I can't add items
// unless my Claude usage is active"). Code splits the amount, files each item
// in the aisle it knows (his own past filings, then a word table:
// lib/shoppingCategory.js) and writes the list at once, so the job is ready
// with no model at all. Only names code could not place go to a model, in the
// background, and only to MOVE them out of Household & Other; a model that is
// off, out of usage or wrong costs a mis-shelved item, never a lost one.
export function startAddItems(vaultPath, newItems) {
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', items: null, error: null, added: null };
  jobs.set(jobId, job);
  job.done = (async () => {
    try {
      const { items, added } = await addNow(vaultPath, newItems);
      job.items = items;
      job.added = added;
      job.status = 'ready';
    } catch (e) {
      job.status = 'error';
      job.error = e.message;
    }
    return job;
  })();
  return jobId;
}

// The add, done now. An item the phone planned (mockup 142) arrives with its
// id, its amount and, when the phone was sure of it, its aisle; the rest is
// split and placed here exactly as before. Returns the whole list and what
// this add put on it (nothing, when every id was already there).
export async function addNow(vaultPath, newItems) {
  const split = (newItems || []).map((it) => {
    const s = it.amount ? { amount: it.amount, name: String(it.name || '').trim() } : splitForAdd(it);
    return { ...it, name: s.name, amount: s.amount };
  });
  const { guessCategory, loadCategoryMemory } = await import('./shoppingCategory.js');
  const memory = await loadCategoryMemory();
  const guessed = split.map((it) => {
    const given = CATEGORIES.includes(it.category) ? it.category : null;
    return { ...it, guess: given ? { category: given, sure: true } : guessCategory(it.name, memory) };
  });
  const added = await addItemsDirect(vaultPath, guessed.map((it) => ({
    id: it.id,
    name: String(it.name || '').trim(),
    category: it.guess.category || 'Household & Other',
    amount: it.amount || null,
    source: it.source || null,
    qty: it.qty,
  })).filter((it) => it.name));
  const items = await getItems(vaultPath);
  const unsure = added.filter((it) => !guessed.find((g) => (g.id && g.id === it.id) || g.name === it.name)?.guess?.sure);
  if (unsure.length) sortUnknownsLater(vaultPath, unsure);
  return { items, added };
}

function sortUnknownsLater(vaultPath, unsure) {
  if (!laneEnabled('shopping-categorize')) {
    laneSkipped('shopping-categorize', 'shopping-list categorisation (unknown items left under Household & Other)');
    return;
  }
  const prompt = `Categorize each of these shopping list items into exactly one of these categories: ${CATEGORIES.join(', ')}.

Items:
${unsure.map((it, i) => `${i + 1}. ${it.name}`).join('\n')}

Use "Household & Other" for anything that isn't food (kitchenware, cleaning supplies, etc).

Output ONLY a JSON array with exactly ${unsure.length} strings, one category per item in the same order. No markdown, no commentary.`;
  // Claude, or the model on this Mac (lib/textLane.js); a failure of either
  // leaves the items where code put them
  runTextLane('shopping-categorize', prompt, { json: true }).then((out) => {
    (async () => {
      try {
        const text = (out.text || '').trim();
        const m = text.match(/\[[\s\S]*\]/);
        if (!m) return;
        const cats = parseModelJson(m[0]);
        const moves = new Map();
        unsure.forEach((it, i) => {
          const c = typeof cats[i] === 'string' ? cats[i] : cats[i]?.category;
          if (CATEGORIES.includes(c) && c !== 'Household & Other') moves.set(it.id, c);
        });
        if (!moves.size) return;
        await withWriteLock(async () => {
          const current = await getItems(vaultPath);
          // only items still where code left them: never undo his own move
          const next = current.map((it) => (moves.has(it.id) && it.category === 'Household & Other' ? { ...it, category: moves.get(it.id) } : it));
          await persist(vaultPath, next);
        });
        const { rememberCategories } = await import('./shoppingCategory.js');
        await rememberCategories(unsure.filter((it) => moves.has(it.id)).map((it) => ({ name: it.name, category: moves.get(it.id) })));
      } catch { /* a bad answer leaves the items where code put them */ }
    })();
  }, () => { /* no model answered: the items stay where code put them */ });
}

export function getAddItemsJob(jobId) {
  return jobs.get(jobId) || null;
}
