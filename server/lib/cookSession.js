// COOKING SEVERAL RECIPES AT ONCE (23 Dec 2026, mockup 148 frames A to D). The Mac
// holds one cook at a time: which recipes, the order worked out for his kitchen, and
// how far he has got. The rules of a cook are src/cookSession.js, shared with the
// phone; the order is src/cookPlan.js; the steps come from lib/recipeSteps.js. At
// the end every dish is a batch in the fridge (lib/batchCook.js), with one receipt.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { planCook } from '../../src/cookPlan.js';
import { beginCook, cookAct, cookSummary } from '../../src/cookSession.js';
import { fewWords as dishTitle } from '../../src/dishTitle.js';
import { createWriteLock } from './vaultStateFile.js';
import { stepsFor, knownSteps, keepTimes, restoreTimes } from './recipeSteps.js';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const COOK = () => path.join(dataRoot(), 'cook.json');
const KITCHEN = () => path.join(dataRoot(), 'kitchen.json');
const refuse = (message, status = 400) => Object.assign(new Error(message), { status });
const locked = createWriteLock();
const read = async (f, none) => { try { return JSON.parse(await readFile(f(), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return none; throw e; } };
const write = async (f, v) => { await mkdir(dataRoot(), { recursive: true }); await writeFile(`${f()}.tmp`, JSON.stringify(v, null, 2)); await rename(`${f()}.tmp`, f()); };

/* ---------------------------------------------------------------- kitchen -- */

// what most kitchens have, until he says otherwise; an oven holds two trays at one heat
export const KIT0 = { ring: 4, oven: 2, airfryer: 1, microwave: 1, slowcooker: 1 };
const KIT_MAX = { ring: 6, oven: 3, airfryer: 2, microwave: 1, slowcooker: 1 };
export const KIT_WORD = { ring: ['ring', 'rings'], oven: ['oven', 'oven'], airfryer: ['air fryer', 'air fryers'], microwave: ['microwave', 'microwave'], slowcooker: ['slow cooker', 'slow cooker'] };
export async function kitchen() { const k = await read(KITCHEN, {}); return { ...KIT0, ...(k.kit || {}) }; }
export async function setKitchen(patch = {}) {
  const kit = await kitchen();
  for (const [k, v] of Object.entries(patch)) if (k in KIT_MAX && Number.isInteger(v) && v >= (k === 'ring' ? 1 : 0) && v <= KIT_MAX[k]) kit[k] = v;
  await write(KITCHEN, { kit });
  return kit;
}

/* ---------------------------------------------------------------- the plan -- */

// colours that are already meals' own on Fuel, in an order that keeps neighbours apart
const HUES = ['90,150,224', '214,142,74', '86,178,132', '150,120,210', '199,120,158', '95,105,190'];
export const MAX_DISHES = 6;

const join = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const PART = [[0.29, 'a quarter'], [0.42, 'a third'], [0.58, 'half'], [0.71, 'two thirds'], [0.9, 'three quarters']];
const partOf = (x) => PART.find(([to]) => x < to)?.[1] || 'most';

/** The dishes and their steps as one plan for this kitchen. Pure. `reads` is [{ recipe, read }]. */
export function composeCook(reads, kit, { tries } = {}) {
  const dishes = reads.map(({ recipe, read }, i) => ({ id: recipe.id, r: String(i), name: recipe.name, title: dishTitle(recipe.name), letter: dishTitle(recipe.name)[0].toUpperCase(), hue: HUES[i % HUES.length], makes: read.makes, word: read.makesWord, split: read.steps.find((s) => s.split)?.split || 'count' }));
  const steps = reads.flatMap(({ recipe, read }, i) => read.steps.map((s) => ({ ...s, id: `${i}.${s.id}`, r: String(i), recipeId: recipe.id, stepId: s.id, after: s.after.map((a) => `${i}.${a}`) })));
  const missing = [...new Set(steps.flatMap((s) => s.uses.filter((u) => !(kit[u] > 0)).map((u) => [u, s.r].join('|'))))].map((x) => x.split('|'));
  if (missing.length) { const [u, r] = missing[0]; throw refuse(`${dishes[Number(r)].title} is written for ${u === 'oven' ? 'an oven' : `a${/^[aeiou]/.test(KIT_WORD[u][0]) ? 'n' : ''} ${KIT_WORD[u][0]}`}, and your kitchen has none set.`); }
  const p = planCook(steps, { kit, ...(tries ? { tries } : {}) });
  const title = (r) => dishes[Number(r)].title;
  // one pot for two dishes: how much goes in, and how much of it each dish takes
  const pots = p.rows.filter((r) => r.same && !r.adds && r.for.length > 1).map((r) => {
    const parts = r.for.map((x) => ({ r: x, g: steps.find((s) => s.r === x && s.same === r.same)?.grams || 0 }));
    const total = parts.reduce((n, x) => n + x.g, 0);
    return { id: r.id, food: r.same, total: parts.every((x) => x.g) ? total : null, parts };
  });
  const rows = p.rows.map((r) => {
    let { say, tell } = r;
    if (r.of) tell = `${['First', 'Second', 'Third', 'Fourth'][r.lot - 1]} of ${['', '', 'two', 'three', 'four'][r.of]} pans, about ${r.of === 2 ? 'half' : r.of === 3 ? 'a third' : 'a quarter'} in each. ${tell}`;
    const pot = pots.find((x) => x.id === r.id);
    // one recipe's own amount would contradict the pot they share
    if (pot) tell = (tell.match(/[^.!]+[.!]+/g) || [tell]).filter((x) => !/\d\s?(g|kg|ml|cups?)\b/i.test(x)).join('').trim() || 'To the packet directions.';
    if (pot) tell = `${pot.total ? `${pot.total} g in one pot, for ` : 'One pot for '}${join(r.for.map(title))}. ${tell}`;
    if (r.adds && r.for.length > 1) tell = `For ${join(r.for.map(title))}. ${tell}`;
    if (r.heating) tell = `Now, so it is hot when ${join(r.for.map(title))} ${r.for.length > 1 ? 'need' : 'needs'} it.`;
    // the first step of a dish that takes from a shared pot says how much
    for (const x of pots) if (x.total && r.after.includes(x.id)) { const mine = x.parts.find((q) => q.r === r.r); if (mine) tell = `Take ${partOf(mine.g / x.total)} of the ${x.food}. ${tell}`; }
    return { id: r.id, r: r.r, for: r.for || [r.r], say, tell: tell.trim(), short: r.heating ? 'Oven' : r.short, off: r.heating ? `The oven is at ${r.temp}°.` : r.of && r.off ? r.off.replace(/^\S+.*? (is|are) /, `Pan ${r.lot} $1 `) : r.off || '', mins: r.mins, at: r.at, end: r.end, handsEnd: r.handsEnd, uses: r.uses, after: r.after, ...(r.mind ? { mind: true } : {}), ...(r.lot ? { lot: r.lot, of: r.of } : {}), ...(r.split ? { split: r.split } : {}), recipeId: r.recipeId || null, stepId: r.stepId || null };
  });
  return { dishes: dishes.map((d) => ({ ...d, mins: p.alone.find((a) => a.r === d.r)?.mins || null })), rows, mins: p.mins, apart: p.apart, saves: p.saves, best: p.best, free: p.free, notes: pots.filter((x) => x.total).map((x) => `${x.food[0].toUpperCase()}${x.food.slice(1)} for ${join(x.parts.map((q) => title(q.r)))} goes in one pot: ${x.total} g.`), guesses: steps.filter((s) => s.from === 'guess').length, times: steps.length };
}

async function recipesOf(vaultPath, ids) {
  const { loadRecipeData } = await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const want = [...new Set((Array.isArray(ids) ? ids : []).map(String))];
  if (!want.length) throw refuse('Pick something to cook.');
  if (want.length > MAX_DISHES) throw refuse(`${MAX_DISHES} dishes is as many as one cook can hold.`);
  return want.map((id) => { const r = recipes.find((x) => x.id === id); if (!r) throw refuse('One of those recipes is not in your collection any more.', 404); return r; });
}

/** What the picker shows: each dish's own time and steps if it has been read, and the plan once all have. */
export async function planFor(vaultPath, ids, deps = {}) {
  const recipes = await recipesOf(vaultPath, ids);
  const kit = await kitchen();
  const reads = await Promise.all(recipes.map(async (recipe) => {
    try { return { recipe, read: deps.wait === false ? await knownSteps(recipe) : await stepsFor(recipe, deps) }; } catch (e) { return { recipe, error: e.message }; }
  }));
  const failed = reads.filter((x) => x.error);
  if (failed.length) throw refuse(`${dishTitle(failed[0].recipe.name)} could not be read: ${failed[0].error}`, 502);
  if (reads.some((x) => !x.read)) return { ready: false, kit, waiting: reads.filter((x) => !x.read).map((x) => x.recipe.id) };
  return { ready: true, kit, ...composeCook(reads, kit), steps: Object.fromEntries(reads.map((x) => [x.recipe.id, x.read.steps])) };
}

/* ------------------------------------------------------------- the session -- */

export const loadCook = async () => (await read(COOK, null))?.session || null;

export async function startCook(vaultPath, { recipeIds, at = Date.now() }, deps = {}) {
  const p = await planFor(vaultPath, recipeIds, deps);
  return locked(async () => {
    const cur = await loadCook();
    if (cur) throw refuse('Something is already cooking. Finish it, or stop it, first.', 409);
    const session = beginCook({ id: randomUUID().slice(0, 8), recipes: p.dishes, rows: p.rows, kit: p.kit, plan: { mins: p.mins, apart: p.apart, best: p.best }, now: Math.min(Number(at) || Date.now(), Date.now()) });
    await write(COOK, { session });
    return session;
  });
}

/** What he did, in order. A tap that arrives twice, or for a cook that is over, changes nothing. */
export async function actCook({ id, acts }) {
  return locked(async () => {
    const f = await read(COOK, {});
    let s = f.session;
    if (!s || s.id !== id) return { session: s || null, gone: true };
    const done = new Set(s.did || []);
    for (const a of (Array.isArray(acts) ? acts : []).slice(0, 200)) {
      if (!a?.key || done.has(a.key)) continue;
      done.add(a.key);
      s = cookAct(s, { ...a, at: Math.min(Number(a.at) || Date.now(), Date.now() + 5000) });
    }
    s = { ...s, did: [...done].slice(-300) };
    await write(COOK, { ...f, session: s });
    return { session: s };
  });
}

export async function stopCook({ id }) {
  return locked(async () => { const f = await read(COOK, {}); if (!f.session || f.session.id !== id) return { stopped: false }; await write(COOK, { stopped: { ...f.session, stoppedAt: Date.now() } }); return { stopped: true }; });
}
export async function resumeCook({ id }) {
  return locked(async () => { const f = await read(COOK, {}); if (f.session || f.stopped?.id !== id) throw refuse('That cook is not there to go back to.', 409); const { stoppedAt: _s, ...session } = f.stopped; await write(COOK, { session }); return session; });
}

/**
 * The cook is over: every dish not already weighed goes in the fridge as pieces,
 * the times it really took are kept for next time, and one receipt undoes the lot.
 * `counts` is { recipeId: how many }; a count of 0 leaves that dish out.
 */
export async function finishCook(vaultPath, { id, counts = {}, at = Date.now() }, deps = {}) {
  const s = await loadCook();
  if (!s || s.id !== id) throw refuse('That cook is already finished.', 409);
  const sum = cookSummary(s, Number(at) || Date.now());
  const pots = deps.pots || await import('./batchCook.js');
  const made = [], left = [];
  for (const d of s.recipes) {
    const batchId = s.weighed?.[d.id];
    if (batchId) { made.push({ recipeId: d.id, batchId, weighed: true }); continue; }
    const n = Math.round(Number(counts[d.id] ?? d.makes ?? 0));
    if (!(n > 0)) { left.push({ recipeId: d.id, title: d.title, why: 'left out' }); continue; }
    try {
      const start = await pots.startBatch(vaultPath, { recipeId: d.id });
      const { batch } = await pots.createBatch(vaultPath, { recipeId: d.id, name: d.name, lines: start.lines, counted: true, meals: n });
      made.push({ recipeId: d.id, batchId: batch.id, n });
    } catch (e) { left.push({ recipeId: d.id, title: d.title, why: e.message }); } // a dish with no numbers is said, never invented
  }
  const times = {};
  for (const [row, m] of Object.entries(sum.took)) { const r = s.rows.find((x) => x.id === row); if (r?.recipeId) (times[r.recipeId] = times[r.recipeId] || {})[r.stepId] = m; }
  const prior = {};
  for (const [rid, t] of Object.entries(times)) { const k = await keepTimes(rid, t, { measured: true }).catch(() => null); if (k) prior[rid] = k.prior; }
  await locked(async () => { const f = await read(COOK, {}); if (f.session?.id === id) await write(COOK, { last: { ...f.session, finishedAt: Date.now() } }); });
  return { made, left, mins: sum.mins, planned: sum.planned, over: sum.over, slow: sum.slow ? { say: sum.slow.row.say, r: sum.slow.row.r, took: sum.slow.took, by: sum.slow.by, kept: !!sum.slow.row.recipeId } : null, dishes: s.recipes, undo: { route: 'batch', op: 'cook', cookId: id, ids: made.filter((m) => !m.weighed || deps.undoWeighed !== false).map((m) => m.batchId), times: prior } };
}

/** Undo for finishCook: the dishes are out of the fridge, the times are as they were, and the cook is open again. */
export async function undoCook(vaultPath, undo) {
  const pots = await import('./batchCook.js');
  // all of it or none of it: a dish he has eaten from stops the undo before anything moves
  const { open, done } = await pots.listBatches(vaultPath);
  const eaten = [...open, ...done].filter((b) => (undo.ids || []).includes(b.id) && b.logged.length);
  if (eaten.length) throw refuse(`You have eaten from ${dishTitle(eaten[0].name)}. Take that out of your food log first, or change that dish on its own.`);
  // one he already took back on its own is gone already; anything else that cannot go is said
  for (const b of undo.ids || []) try { await pots.removeBatch(vaultPath, b); } catch (e) { if (!/already gone/.test(e.message)) throw e; }
  for (const [rid, t] of Object.entries(undo.times || {})) await restoreTimes(rid, t);
  await locked(async () => { const f = await read(COOK, {}); if (!f.session && f.last?.id === undo.cookId) { const { finishedAt: _f, ...session } = f.last; await write(COOK, { session: { ...session, weighed: {} } }); } });
}
