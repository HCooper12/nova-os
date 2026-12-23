// BATCH COOKING (22 Dec 2026). Weigh the raw ingredients, weigh the pot once
// when it is cooked, and every portion after that is exact. The sums are
// src/batchMath.js, shared with the phone.
//
// THE POT IS HIS, SO IT LIVES IN THE VAULT (Wiki/Health/Batch Cooks.md): what
// went in, what it weighed cooked, how he split it. WHAT IS LEFT IS NOT STORED
// ANYWHERE. It is the cooked weight less every food log entry that says it came
// from this batch (`batchId`, `batchG`), so deleting an entry, putting one back
// or calling it two servings can never leave the fridge wrong, and there is no
// second count to drift from the first. Food that went without him eating it
// (shared, binned, a count he corrected) is written on the batch as `taken`.
//
// A meal of a batch IS the planned meal: while a dish has one open, the rotation
// reads its weight and macros from the pot (rotation.js dishFor), because the
// pot he weighed is truer than the recipe's page.
//
// Every write files a receipt on the inbox rails with its Undo (routes/batches.js).

import matter from 'gray-matter';
import { randomUUID } from 'node:crypto';
import { createVaultStateFile, createWriteLock } from './vaultStateFile.js';
import { localDateISO } from './localDate.js';
import { storeSplit, batchTotals, checkCooked, netWeight, mealOf, leftOf, portionLines, macrosOf, shown, scaleLines, yieldWords, lineCounts, MACROS } from '../../src/batchMath.js';

export const BATCHES_REL = 'Wiki/Health/Batch Cooks.md';
export const KEEP_CLOSED = 40; // finished pots kept on the page, newest first
export const OPEN_DAYS = 60; // a pot older than this is history whatever the sums say
const MAX_LINES = 60;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (n) => Math.round(n * 10) / 10;
const clean = (s, n = 120) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const dayWords = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return m && d ? `${d} ${MON[m - 1]} ${y}` : String(iso); };
const refuse = (message, code = 'batch') => Object.assign(new Error(message), { code });

/* ------------------------------------------------------------------ store -- */

function cleanLine(l) {
  const name = clean(l?.name);
  if (!name) return null;
  const grams = num(l.grams) > 0 ? round1(num(l.grams)) : null;
  const p = l.per100;
  const per100 = p && MACROS.every((k) => Number.isFinite(Number(p[k])) && Number(p[k]) >= 0) ? { p: round1(num(p.p)), c: round1(num(p.c)), f: round1(num(p.f)), kcal: Math.round(num(p.kcal)) } : null;
  return { name, grams, per100, ...(l.source ? { source: clean(l.source) } : {}), sourced: !!l.sourced };
}

function normalise(data) {
  const batches = (Array.isArray(data.batches) ? data.batches : []).map((b) => (b?.id && num(b.cookedG) > 0 ? {
    id: String(b.id), recipeId: b.recipeId || null, altId: b.altId || null, name: clean(b.name) || 'A batch', cookedAt: String(b.cookedAt || ''),
    lines: (Array.isArray(b.lines) ? b.lines : []).map(cleanLine).filter(Boolean).slice(0, MAX_LINES),
    times: num(b.times) > 0 ? num(b.times) : 1,
    cookedG: Math.round(num(b.cookedG)), ...(b.counted ? { counted: true } : {}), pot: b.pot?.name ? { name: clean(b.pot.name, 40), grams: Math.round(num(b.pot.grams)) } : null,
    meals: Number.isInteger(num(b.meals)) && num(b.meals) > 0 ? num(b.meals) : null,
    taken: (Array.isArray(b.taken) ? b.taken : []).filter((t) => num(t?.grams) > 0).map((t) => ({ id: String(t.id || ''), at: String(t.at || ''), grams: Math.round(num(t.grams)), why: clean(t.why, 60) })),
    // how many meals were left in the fridge when it was cooked, and how many have come out of the freezer since
    ...(Number.isInteger(b.fridge) && b.fridge >= 0 ? { fridge: b.fridge } : {}), ...(Number.isInteger(b.thawed) && b.thawed > 0 ? { thawed: b.thawed } : {}),
    closedAt: b.closedAt || null,
  } : null)).filter(Boolean);
  const pots = (Array.isArray(data.pots) ? data.pots : []).filter((p) => p?.name && num(p.grams) > 0).map((p) => ({ name: clean(p.name, 40), grams: Math.round(num(p.grams)), at: p.at || null })).slice(0, 12);
  return { batches, pots };
}

function bodyFor(state) {
  const open = state.batches.filter((b) => !b.closedAt);
  const done = state.batches.filter((b) => b.closedAt);
  const one = (b) => {
    const t = batchTotals(b.lines);
    const m = mealOf(b);
    return [
      `### ${b.name}, ${dayWords(b.cookedAt)}`,
      ...(b.counted ? [] : [`- ${fmt(b.cookedG)} g cooked, from ${fmt(t.rawG)} g raw (${yieldWords(t.rawG, b.cookedG)})`]),
      m ? `- ${m.meals} meals${b.counted ? ', counted' : ` of ${fmt(m.grams)} g`}: ${m.macros.p}g P / ${m.macros.c}g C / ${m.macros.f}g F / ${m.macros.kcal} kcal each` : `- Not split into meals: ${shown(macrosOf(b, 100)).kcal} kcal and ${round1(macrosOf(b, 100).p)} g protein in every 100 g`,
      `- Raw: ${b.lines.map((l) => `${l.grams ? `${fmt(l.grams)} g ` : ''}${l.name}`).join(' · ')}`,
      ...b.taken.map((x) => `- ${b.counted && m ? `${round1(x.grams / m.exactG)} of them` : `${fmt(x.grams)} g`} went on ${dayWords(x.at)}: ${x.why}`),
    ].join('\n');
  };
  return `# Batch Cooks\n\nWhat you cooked and weighed, managed via Nova OS. What is left comes from your food log, so it is not written here.\n\n## In the fridge or freezer\n\n${open.length ? open.map(one).join('\n\n') : '_Nothing open._'}\n${done.length ? `\n## Finished\n\n${done.map(one).join('\n\n')}\n` : ''}`;
}

const stateFile = createVaultStateFile({ relPath: BATCHES_REL, parse: (raw) => normalise(matter(raw).data || {}), empty: () => normalise({}) });
const withLock = createWriteLock();
export function _resetBatchesForTest() { stateFile.reset?.(); stateFile._reset?.(); }

async function load(vaultPath) {
  const state = await stateFile.load(vaultPath);
  // a refused read is not an empty fridge
  const failed = stateFile.readFailure?.();
  if (failed) throw failed;
  return state;
}
async function persist(vaultPath, state) {
  const open = state.batches.filter((b) => !b.closedAt);
  const done = state.batches.filter((b) => b.closedAt).sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt))).slice(0, KEEP_CLOSED);
  const next = { batches: [...open, ...done], pots: state.pots };
  await stateFile.write(vaultPath, matter.stringify(bodyFor(next), { type: 'batch-cooks', updated: localDateISO(), ...next }), next);
  return next;
}

/* ------------------------------------------------------- what is gone from it -- */

/** Every logged portion of these batches: { batchId: [{ date, entryId, grams, kcal, p, time }] }. */
export async function portionsLogged(batches, { loadDays = null } = {}) {
  const out = Object.fromEntries(batches.map((b) => [b.id, []]));
  if (!batches.length) return out;
  const from = batches.map((b) => String(b.cookedAt).slice(0, 10)).sort()[0];
  // only as far back as the oldest pot: this is read with every look at his meals
  const age = Math.ceil((Date.now() - new Date(`${from}T00:00:00`)) / 86_400_000) + 2;
  const days = await (loadDays || (async () => (await import('./foodLog.js')).loadRecentDays(Math.max(3, Math.min(OPEN_DAYS + 30, Number.isFinite(age) ? age : OPEN_DAYS + 30)))))();
  for (const d of days) {
    // the day before too: he may cook at midnight and log it to yesterday
    if (d.date < from && new Date(`${from}T12:00:00`) - new Date(`${d.date}T12:00:00`) > 86_400_000 * 1.5) continue;
    for (const e of d.entries || []) if (e.batchId && out[e.batchId]) out[e.batchId].push({ date: d.date, entryId: e.id, grams: num(e.batchG), kcal: Math.round(num(e.macros?.kcal)), p: Math.round(num(e.macros?.p)), time: e.time || null });
  }
  return out;
}

// the batch as a screen or an agent needs it: every figure worked out here
function viewOf(b, logged) {
  const t = batchTotals(b.lines);
  const takenG = logged.reduce((s, x) => s + x.grams, 0) + b.taken.reduce((s, x) => s + x.grams, 0);
  const left = leftOf(b, takenG);
  // FRIDGE OR FREEZER. Two days' worth stays in the fridge and is eaten first; the
  // rest is frozen until he says one has come out (mockup 148 frame 5)
  const m = mealOf(b);
  let stock = null;
  if (m) {
    const gone = takenG / m.exactG;
    const fridge = Math.max(0, Math.min(left.meals, Math.round((b.fridge ?? storeSplit(b.meals).fridge) + (b.thawed || 0) - gone)));
    stock = { fridge, freezer: Math.max(0, left.meals - fridge) };
  }
  return {
    ...b, stock, totals: { ...shown(t), rawG: Math.round(t.rawG) }, uncounted: t.uncounted,
    yield: b.counted ? null : yieldWords(t.rawG, b.cookedG), per100: { ...Object.fromEntries(MACROS.map((k) => [k, round1(macrosOf(b, 100)[k])])) },
    meal: mealOf(b), left: { ...left, macros: shown(macrosOf(b, left.grams)) },
    logged: [...logged].sort((x, y) => `${x.date}${x.time || ''}`.localeCompare(`${y.date}${y.time || ''}`)),
    open: !b.closedAt && !left.empty,
  };
}

/** Every batch, open ones first (oldest first: the one to eat next), and his pots. */
export async function listBatches(vaultPath, { loadDays = null } = {}) {
  const state = await load(vaultPath);
  const live = state.batches.filter((b) => !b.closedAt);
  const logged = await portionsLogged(state.batches, { loadDays });
  const views = state.batches.map((b) => viewOf(b, logged[b.id] || []));
  const open = views.filter((v) => v.open && live.some((b) => b.id === v.id)).sort((a, b) => String(a.cookedAt).localeCompare(String(b.cookedAt)));
  const done = views.filter((v) => !open.includes(v)).sort((a, b) => String(b.cookedAt).localeCompare(String(a.cookedAt)));
  return { open, done, pots: state.pots };
}

/**
 * The open pots as the rotation needs them: for each recipe, the meals left over
 * all of them and the one to eat from next (the oldest with a meal in it).
 */
export async function mealsByRecipe(vaultPath, opts = {}) {
  const { open } = await listBatches(vaultPath, opts);
  const out = {};
  for (const b of open) {
    if (!b.recipeId || !b.meal || !(b.left.meals > 0)) continue;
    const row = out[b.recipeId] || (out[b.recipeId] = { batchId: b.id, altId: b.altId, mealG: b.meal.exactG, macros: b.meal.macros, meals: 0, cookedAt: b.cookedAt });
    row.meals += b.left.meals;
  }
  return out;
}

/** How many each recipe made the last time he cooked it, for one go of it: { recipeId: n }. */
export async function lastMakes(vaultPath) {
  const { batches } = await load(vaultPath);
  const out = {};
  for (const b of [...batches].sort((x, y) => String(x.cookedAt).localeCompare(String(y.cookedAt)))) if (b.recipeId && b.meals) out[b.recipeId] = Math.max(1, Math.round(b.meals / b.times));
  return out;
}

/** How long a pot lasts at one a day, and the sessions it covers. Null when the plan does not say. */
export async function coverOf(vaultPath, meals, { now = new Date(), deps = {} } = {}) {
  const n = Math.round(num(meals));
  if (!(n > 0)) return null;
  const to = localDateISO(new Date(now.getTime() + (n - 1) * 86_400_000));
  try {
    const { dayKinds } = await import('./onePlan.js');
    const read = deps.program || (async () => { const { loadExerciseLibrary } = await import('./exercises.js'); const { loadRoutines } = await import('./workouts.js'); const { exercises } = await loadExerciseLibrary(vaultPath); return loadRoutines(vaultPath, exercises); });
    const { routines, schedule } = await read();
    const days = dayKinds({ today: localDateISO(now), days: Math.min(n, 60), schedule, routines });
    return { to, sessions: days.filter((d) => d.kind === 'training').length };
  } catch { return { to, sessions: null }; }
}

/* ----------------------------------------------------------------- opening it -- */

/**
 * The calculator, already filled in: a recipe's lines with their raw weights and
 * figures for 100 g, his own products where he has them (products.countLines), for
 * `times` of the recipe. Nothing is written.
 */
export async function startBatch(vaultPath, { recipeId, times = 1, deps = {} }) {
  const { loadRecipeData } = deps.recipes || await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const recipe = recipes.find((r) => r.id === recipeId);
  if (!recipe) throw refuse('that recipe is not in your collection any more');
  const ingredients = (recipe.ingredients || []).filter((i) => !i.group).map((i) => [i.qty, i.name].filter(Boolean).join(' '));
  if (!ingredients.length) throw refuse(`${recipe.name} has no ingredients written down, so there is nothing to weigh`);
  const count = await (deps.countLines || (await import('./products.js')).countLines)(vaultPath, { recipeId, ingredients });
  const { gramsOnLine } = await import('./products.js');
  const { servingsOf } = await import('../../src/recipeScale.js');
  const lines = count.rows.map((r) => lineOf(r, gramsOnLine));

  const makes = servingsOf(recipe);
  const k = num(times) > 0 ? num(times) : 1;
  // the split that makes his days fit, when there is one (lib/onePlan.js): food
  // and training are one plan, and the pot is where the portion is decided
  let fit = null;
  try {
    const { loadOnePlan, mealsThatFit } = await import('./onePlan.js');
    fit = mealsThatFit(deps.plan !== undefined ? deps.plan : await loadOnePlan(vaultPath), recipeId, batchTotals(scaleLines(lines, k)));
  } catch { /* no plan, no suggestion */ }
  const { pots, batches } = await load(vaultPath);
  const last = [...batches].filter((b) => b.recipeId === recipeId).sort((a, b) => String(b.cookedAt).localeCompare(String(a.cookedAt)))[0] || null;
  return {
    recipeId, name: recipe.name, times: k, makes,
    // what he split it into last time beats the page, which may not say
    meals: last?.meals ? Math.max(1, Math.round((last.meals / last.times) * k)) : makes ? Math.max(1, Math.round(makes * k)) : null,
    lines: scaleLines(lines, k), pots, fit,
    last: last ? { cookedAt: last.cookedAt, cookedG: last.cookedG, rawG: Math.round(batchTotals(last.lines).rawG), meals: last.meals, times: last.times } : null,
  };
}
const lineOf = (r, gramsOnLine) => ({
  text: r.text, name: foodName(r.text), grams: r.grams, per100: r.per100 || null,
  // a weight that is not written on the line is Nova's reading of it: he checks it
  guessed: r.grams != null && gramsOnLine(r.text) == null,
  source: r.product ? r.product.name : r.source ? r.source : null, sourced: r.from === 'product' || (r.from === 'estimate' && r.source !== 'no database match'),
  from: r.from, seasoning: !!r.seasoning,
});

/** Something he put in that the recipe does not have ("150 g peas"), with its figures. */
export async function extraLine(vaultPath, { recipeId, text, deps = {} }) {
  const t = clean(text, 160);
  if (!t) throw refuse('Say what it was, with its weight.');
  const { countLines, gramsOnLine } = await import('./products.js');
  const { rows } = await (deps.countLines || countLines)(vaultPath, { recipeId, ingredients: [t] });
  if (!rows[0]) throw refuse('Nova could not read that. Try "150 g peas".');
  return lineOf(rows[0], gramsOnLine);
}
// "200g (dry) Jasmine rice" and "1kg lean beef patties (5 patties, cooked), chopped"
// to the food itself; the line as he wrote it rides beside it as `text`
export function foodName(text) {
  const t = clean(text).replace(/^(?:about |approx\.? |~)?[\d\s./¼½¾⅓⅔⅛x×-]+(?:kg|g|ml|l|lbs?|oz|cups?|tbsp|tsp|tablespoons?|teaspoons?|scoops?|slices?|cloves?|cans?|tins?|serves?|rashers?|sprays?)?\b\.?\s*(?:of )?/i, '').replace(/^\((?:[^)]*)\)\s*/, '').replace(/\s*(?:\(|,).*$/, '').trim();
  const n = t || clean(text);
  return n.charAt(0).toUpperCase() + n.slice(1);
}

/* ------------------------------------------------------------------- writing -- */

/**
 * Save a cooked batch. `cooked` is { net } with the scale zeroed, or
 * { gross, pot, potName }; `counted` says these are pieces (burgers, muffins),
 * so there is no pot to weigh and `meals` is how many he made. Refuses a weight
 * that cannot be right, in words.
 * → { batch, check } where check is something worth a second look, or null.
 */
export async function createBatch(vaultPath, { recipeId = null, altId = null, name, lines, times = 1, cooked = {}, counted = false, meals = null, now = new Date() }) {
  const ls = (Array.isArray(lines) ? lines : []).map(cleanLine).filter(Boolean).slice(0, MAX_LINES);
  if (!ls.some(lineCounts)) throw refuse('Nothing in it has both a raw weight and its macros yet, so the pot has no numbers to share out.');
  if (counted && !(num(meals) > 0)) throw refuse('Say how many you made.');
  const cookedG = counted ? Math.round(batchTotals(ls).rawG) : netWeight(cooked);
  if (cookedG == null) throw refuse(num(cooked.gross) > 0 && num(cooked.pot) >= num(cooked.gross) ? 'The pot weighs more than the reading, so there is no food on the scale. Check both.' : 'Weigh the cooked pot first. Without it there is no figure per gram.');
  const check = counted ? null : checkCooked(ls, cookedG);
  if (check?.bad) throw refuse(check.text);
  const n = meals == null || meals === '' ? null : Math.round(num(meals));
  if (n != null && !(n > 0 && n <= 60)) throw refuse('Meals is a whole number from 1 to 60, or leave it out and weigh each portion.');
  const batch = {
    id: randomUUID().slice(0, 8), recipeId, altId, name: clean(name) || 'A batch', cookedAt: now.toISOString(), lines: ls,
    times: num(times) > 0 ? num(times) : 1, cookedG, ...(counted ? { counted: true } : {}),
    pot: !counted && num(cooked.pot) > 0 && clean(cooked.potName, 40) ? { name: clean(cooked.potName, 40), grams: Math.round(num(cooked.pot)) } : null,
    meals: n, taken: [], closedAt: null,
  };
  return withLock(async () => {
    const state = await load(vaultPath);
    // a pot he named is one tap next time
    const pots = batch.pot ? [{ ...batch.pot, at: now.toISOString() }, ...state.pots.filter((p) => p.name.toLowerCase() !== batch.pot.name.toLowerCase())].slice(0, 12) : state.pots;
    await persist(vaultPath, { batches: [...state.batches, batch], pots });
    return { batch: viewOf(batch, []), check, priorPots: state.pots };
  });
}

/** Undo for createBatch: gone as if it was never saved, unless he has eaten from it. */
export async function removeBatch(vaultPath, id, { priorPots = null } = {}) {
  return withLock(async () => {
    const state = await load(vaultPath);
    const b = state.batches.find((x) => x.id === id);
    if (!b) throw refuse('that batch is already gone');
    const eaten = (await portionsLogged([b]))[id];
    if (eaten.length) throw refuse(`${eaten.length} ${eaten.length === 1 ? 'portion of it is' : 'portions of it are'} in your food log. Take ${eaten.length === 1 ? 'that' : 'those'} out first, or finish the batch instead.`);
    await persist(vaultPath, { batches: state.batches.filter((x) => x.id !== id), pots: priorPots || state.pots });
    return b;
  });
}

const FIELDS = ['name', 'cookedG', 'counted', 'meals', 'lines', 'closedAt', 'taken', 'fridge', 'thawed'];
async function change(vaultPath, id, fn) {
  return withLock(async () => {
    const state = await load(vaultPath);
    const i = state.batches.findIndex((x) => x.id === id);
    if (i < 0) throw refuse('that batch is not there any more');
    const prior = JSON.parse(JSON.stringify(Object.fromEntries(FIELDS.map((k) => [k, state.batches[i][k] ?? null]))));
    const next = { ...state.batches[i], ...(await fn(state.batches[i])) };
    for (const k of ['fridge', 'thawed']) if (next[k] == null) delete next[k];
    if (!next.counted) delete next.counted; // absent, never null: the page only says it when it is true
    await persist(vaultPath, { ...state, batches: state.batches.map((x, j) => (j === i ? next : x)) });
    return { batch: viewOf(next, (await portionsLogged([next]))[id]), prior };
  });
}

/** Correct a batch: its weight, its split or a line. Portions already logged keep the numbers they were logged with. */
export async function editBatch(vaultPath, id, patch = {}) {
  return change(vaultPath, id, (b) => {
    const out = {};
    if (patch.name != null) out.name = clean(patch.name) || b.name;
    if (patch.lines) out.lines = patch.lines.map(cleanLine).filter(Boolean).slice(0, MAX_LINES);
    if (patch.cooked) {
      const g = netWeight(patch.cooked);
      if (g == null) throw refuse('That is not a weight.');
      out.cookedG = g;
      out.counted = undefined; // weighed after all
    } else if (b.counted && out.lines) out.cookedG = Math.round(batchTotals(out.lines).rawG);
    if ((out.lines || out.cookedG) && (patch.cooked || !b.counted)) {
      const check = checkCooked(out.lines || b.lines, out.cookedG || b.cookedG);
      if (check?.bad) throw refuse(check.text);
      if (!(out.lines || b.lines).some(lineCounts)) throw refuse('Nothing in it has both a raw weight and its macros.');
    }
    if ('meals' in patch) {
      const n = patch.meals == null ? null : Math.round(num(patch.meals));
      if (n != null && !(n > 0 && n <= 60)) throw refuse('Meals is a whole number from 1 to 60.');
      out.meals = n;
    }
    return out;
  });
}

/** Some of it went without him eating it: shared, binned, or a count he put right. */
export async function takeFrom(vaultPath, id, { grams = null, meals = null, why = 'shared', now = new Date() } = {}) {
  return change(vaultPath, id, async (b) => {
    const left = viewOf(b, (await portionsLogged([b]))[id]).left.grams;
    const g = Math.min(left, Math.round(num(grams) > 0 ? num(grams) : num(meals) * (mealOf(b)?.exactG || 0)));
    if (!(g > 0)) throw refuse(left > 0 ? 'Say how much went, in grams or meals.' : 'There is nothing left of it.');
    return { taken: [...b.taken, { id: randomUUID().slice(0, 6), at: now.toISOString(), grams: g, why: clean(why, 60) || 'shared' }] };
  });
}

/** One out of the freezer and into the fridge, so tomorrow's has thawed. */
export async function thawFrom(vaultPath, id, { meals = 1 } = {}) {
  return change(vaultPath, id, async (b) => {
    const { stock } = viewOf(b, (await portionsLogged([b]))[id]);
    if (!stock?.freezer) throw refuse('There is none of it in the freezer.');
    return { thawed: (b.thawed || 0) + Math.min(stock.freezer, Math.max(1, Math.round(num(meals)))) };
  });
}

/** Finished: nothing left worth counting. */
export const closeBatch = (vaultPath, id, { now = new Date() } = {}) => change(vaultPath, id, () => ({ closedAt: now.toISOString() }));

/** Undo for edit, take and close: the fields as they were. */
export const restoreBatch = (vaultPath, id, prior) => change(vaultPath, id, () => Object.fromEntries(FIELDS.filter((k) => prior && k in prior).map((k) => [k, prior[k]])));

/**
 * Eat from it: a weighed portion, or whole meals. The entry goes in the food log
 * as a plate of the batch's own ingredients that adds up to the portion, marked
 * with the batch, which is what takes it out of the fridge.
 */
export async function logPortion(vaultPath, id, { grams = null, meals = null, date = null, meal = null } = {}) {
  const { open, done } = await listBatches(vaultPath);
  const b = [...open, ...done].find((x) => x.id === id);
  if (!b) throw refuse('that batch is not there any more');
  if (!b.open) throw refuse(`There is nothing left of ${b.name}.`);
  let g = num(grams) > 0 && !b.counted ? num(grams) : num(meals) > 0 && b.meal ? num(meals) * b.meal.exactG : 0;
  if (!(g > 0)) throw refuse(b.counted ? 'Say how many you had.' : b.meal ? 'Weigh the portion, or say how many meals.' : 'Weigh the portion.');
  // the last scrape: a reading a little over what the sums say is left is the rest of it
  if (g > b.left.grams) {
    if (g > b.left.grams * 1.1 + 20) throw refuse(b.counted ? `Only ${b.left.meals} of ${b.name} ${b.left.meals === 1 ? 'is' : 'are'} left.` : `Only ${fmt(b.left.grams)} g is left of ${b.name}. Check the reading, or correct the pot's weight.`);
    g = b.left.grams;
  }
  const { addEntry } = await import('./foodLog.js');
  const items = portionLines(b, g);
  const whole = b.meal && Math.abs(g - b.meal.exactG) < 1;
  const day = await addEntry({
    name: whole ? b.name : `${b.name} (${b.counted ? `${round1(g / b.meal.exactG)} of them` : `${fmt(g)} g`})`, macros: shown(macrosOf(b, g)), items, source: 'batch', batchId: b.id, batchG: round1(g),
    ...(b.recipeId ? { recipeId: b.recipeId } : {}), ...(date ? { date } : {}), ...(meal ? { meal } : {}),
  });
  const entry = day.entries[day.entries.length - 1];
  return { day, entry, batch: viewOf(b, (await portionsLogged([b]))[b.id]) };
}
