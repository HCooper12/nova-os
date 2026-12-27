import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// REAL NUMBERS, NOT REMEMBERED ONES.
//
// He asked the same pizza twice and got 1050 kcal / 50g protein, then 940 /
// 36g. Neither was a calculation: the describe prompt told the model that
// for most foods it "already knows these well enough — answer immediately
// from your own knowledge". Language models are not reliable at numeric
// recall, so that instruction guarantees a different plausible-looking
// number every time you ask. The discrepancy was not a bug in the estimate;
// estimating was the bug.
//
// This module is the other half of the fix, and it follows the platform's
// own rule — models interpret, CODE computes:
//
//   the model  decomposes "a large pepperoni pizza" into components with
//              gram weights. That is a language judgement, which it is good at.
//   this code  looks each component up (the Australian food table on this Mac,
//              then USDA FoodData Central), multiplies by the real weight and
//              sums. That is arithmetic, which it is bad at.
//
// A photo or a sentence about a meal is priced in plateRead.js. This is the
// lookup beneath it, and the pricing for recipe ingredients.
//
// Same description in, same numbers out — every time, and every number
// traceable to a source he can check.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const CACHE_DIR = () => path.join(dataRoot(), 'nutrition-cache');

// DEMO_KEY is rate-limited (about 30/hour) but needs no signup, so this
// works out of the box and gets better with a free key in server/.env.
const FDC_KEY = () => process.env.USDA_FDC_API_KEY || 'DEMO_KEY';
const FDC_SEARCH = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const LOOKUP_TIMEOUT_MS = 12_000;

/* ------------------------------- arithmetic ------------------------------- */

// The Atwater factors. Energy is DERIVED, never taken from the model: a
// stated kcal that disagrees with its own macros is the most common way an
// estimate is quietly self-contradictory, and there is no reason to accept
// one when the macros are right there.
//
// ALCOHOL IS ENERGY TOO (28 Dec 2026). It is 7 kcal a gram and none of the three
// macros, so a glass of red wine came out at 21 kcal and a can of beer at 60.
// Fibre is 2, for figures whose carbohydrate leaves it out, as Australian ones do.
export const ATWATER = { p: 4, c: 4, f: 9, alc: 7, fibre: 2 };
export function kcalFrom({ p = 0, c = 0, f = 0, alc = 0, fibre = 0 }) {
  return Math.round(p * ATWATER.p + c * ATWATER.c + f * ATWATER.f + alc * ATWATER.alc + fibre * ATWATER.fibre);
}

/**
 * The optional extras (fibre, sugars, sodium) scaled to a weight. Only the
 * ones the database actually gave: an absent value is absent, never zero,
 * because "no fibre figure" and "0 g of fibre" are different statements.
 */
export function scaleExtras(per100g, grams) {
  const k = (Number(grams) || 0) / 100;
  const out = {};
  if (per100g?.fibre != null) out.fibreG = +(per100g.fibre * k).toFixed(1);
  if (per100g?.sugar != null) out.sugarG = +(per100g.sugar * k).toFixed(1);
  if (per100g?.sodium != null) out.sodiumMg = Math.round(per100g.sodium * k);
  return out;
}

/** The energy in a weight of a food: the source's own figure when it gave one. */
export function energyOf(per100g, grams) {
  const k = (Number(grams) || 0) / 100;
  if (per100g?.kcal != null && Number.isFinite(Number(per100g.kcal))) return Math.round(per100g.kcal * k);
  return kcalFrom({ p: per100g.p * k, c: per100g.c * k, f: per100g.f * k, alc: (per100g.alcohol || 0) * k });
}

/** Scale a per-100g fact to a real weight. */
export function scaleTo(per100g, grams) {
  const k = (Number(grams) || 0) / 100;
  return {
    p: +(per100g.p * k).toFixed(1),
    c: +(per100g.c * k).toFixed(1),
    f: +(per100g.f * k).toFixed(1),
  };
}

/* --------------------------------- cache ---------------------------------- */
// Reproducibility is the whole point: asking twice must not roll the dice
// again. Keyed on the normalised food name, so "Pepperoni Pizza" and
// "pepperoni pizza" are one entry.

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const cachePath = (name) => path.join(CACHE_DIR(), `${createHash('sha1').update(norm(name)).digest('hex').slice(0, 16)}.json`);

// v2 (Nov 2026) adds fibre, sugars and sodium to the fact. A v1 entry has
// none of them, so it is NOT served as current: the lookup refetches once and
// rewrites it as v2. If that refetch fails (offline, rate-limited) the v1 fact
// is still returned, since its protein, carbs and fat are as good as ever.
const CACHE_VERSION = 4; // v3: picked by candidateFoods + the food-pick lane, misses kept
// v4: carbohydrate without fibre, USDA's own energy, alcohol, and no raw entry for a cooked food
async function readCache(name) {
  const p = cachePath(name);
  if (!existsSync(p)) return null;
  try {
    const d = JSON.parse(await readFile(p, 'utf8'));
    // a fact about a food does not go stale, but a bad early entry should be
    // replaceable — version it so the cache can be invalidated deliberately
    if (d?.v === CACHE_VERSION) return d;
    if (d?.v < CACHE_VERSION && d.fact) return { ...d, stale: true };
    return null;
  } catch { return null; }
}

async function writeCache(name, entry) {
  try {
    await mkdir(CACHE_DIR(), { recursive: true });
    const tmp = cachePath(name) + '.tmp';
    await writeFile(tmp, JSON.stringify({ v: CACHE_VERSION, ...entry }, null, 2), 'utf8');
    await rename(tmp, cachePath(name));
  } catch { /* a cache miss next time is the only cost */ }
}

/* ------------------------------ the lookup -------------------------------- */

export function pickNutrients(food) {
  const out = { p: null, c: null, f: null, kcal: null, fibre: null, sugar: null, sodium: null, alcohol: null };
  for (const n of food.foodNutrients || []) {
    const name = n.nutrientName || n.nutrient?.name || '';
    const val = Number(n.value ?? n.amount);
    if (!Number.isFinite(val)) continue;
    if (name === 'Protein') out.p = val;
    else if (name === 'Total lipid (fat)') out.f = val;
    else if (name === 'Carbohydrate, by difference') out.c = val;
    else if (name === 'Energy' && (n.unitName === 'KCAL' || n.nutrient?.unitName === 'kcal')) out.kcal = val;
    else if (name === 'Fiber, total dietary') out.fibre = val;
    else if (/^(total sugars|sugars, total)/i.test(name)) out.sugar = val;
    else if (name === 'Sodium, Na') out.sodium = val; // USDA reports sodium in mg
    else if (name === 'Alcohol, ethyl') out.alcohol = val;
  }
  // USDA's carbohydrate counts fibre; an Australian label's and the Australian
  // table's do not. One plate has to add up on one set of terms.
  if (out.c != null && out.fibre > 0) out.c = Math.max(0, +(out.c - out.fibre).toFixed(2));
  return out;
}

// THE RIGHT FOOD, NOT THE MOST RESPECTABLE ONE (7 Nov 2026). Sorting by data
// type alone let a near-miss beat the food he named: "butter chicken" became
// ghee, "salmon" fish oil, "egg" egg white, "basmati rice" dry grain. Word rules
// kept leaking ("egg" then Eggs Benedict, "steak" steak sauce). So code narrows
// USDA's list to honest candidates, a small model picks one or says none fits,
// code checks the id came from the list, and the numbers are USDA's. Each food
// name is picked once and cached, the answer "none" included.
const NAME_FILLER = new Set(['a', 'an', 'and', 'the', 'of', 'with', 'in', 'on', 'or', 'raw', 'cooked', 'plain', 'fresh', 'grilled', 'baked', 'boiled', 'roasted']);
const DIFFERENT_FOOD = new Set(['oil', 'ghee', 'powder', 'powdered', 'dried', 'dry', 'uncooked', 'flour', 'lunchmeat', 'baby', 'babyfood', 'juice', 'substitute', 'imitation', 'infant', 'meatless']);
const WEIGHED_COOKED = /\b(rice|pasta|spaghetti|noodles?|quinoa|couscous|lentils?)\b/;
const SAYS_STATE = /\b(dry|uncooked|raw|cooked)\b/;
const COOKED_WORDS = /\b(cooked|roast|roasted|grilled|baked|boiled|fried|steamed|poached|toasted|braised|stewed)\b/;
// Australian words USDA does not use
const AU_NAMES = [[/\bmince\b/g, 'ground'], [/\bcapsicums?\b/g, 'peppers'], [/\bprawns?\b/g, 'shrimp'], [/\bbeetroot\b/g, 'beets']];
const words = (s) => norm(s).split(' ').filter(Boolean).map((w) => (w.length > 3 ? w.replace(/(es|s)$/, '') : w));
export const usdaName = (name) => AU_NAMES.reduce((t, [re, to]) => t.replace(re, to), norm(name));
const MAX_CANDIDATES = 12;

/** Honest candidates for a name, plainest first; `foods` arrive in data-type order. */
export function candidateFoods(name, foods) {
  const said = usdaName(name);
  const saidWords = new Set(words(said));
  const want = [...saidWords].filter((w) => !NAME_FILLER.has(w));
  if (!want.length) return [];
  const needCooked = WEIGHED_COOKED.test(said) && !SAYS_STATE.test(said);
  // cooking drives water off: a roast drumstick holds half as much again as a raw one
  const saysCooked = COOKED_WORDS.test(said);
  const scored = [];
  for (const food of foods) {
    const have = new Set(words(food.f.description));
    if (saysCooked && have.has('raw')) continue;
    if (!want.every((w) => have.has(w))) continue;
    if ([...have].some((w) => DIFFERENT_FOOD.has(w) && !saidWords.has(w))) continue;
    if (needCooked && !have.has('cooked') && !have.has('boiled')) continue;
    // the head word says what it is: "Bread, egg" is bread, so it ranks after any real egg
    const head = words(food.f.description)[0];
    const offHead = !saidWords.has(head) && head !== 'fish' && head !== 'nut';
    scored.push({ food, offHead, extra: [...have].filter((w) => !saidWords.has(w) && !NAME_FILLER.has(w)).length });
  }
  return scored.sort((a, b) => a.offHead - b.offHead || a.extra - b.extra).slice(0, MAX_CANDIDATES).map((x) => ({ ...x.food, extra: x.extra }));
}

/** The model's choice as code accepts it: an id from the list, or nothing. */
export function acceptPick(answer, candidates) {
  const raw = typeof answer === 'string' ? answer.replace(/```(json)?/g, '') : '';
  let id = null;
  try { id = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)).id; } catch { return undefined; }
  if (id === null) return null;
  return candidates.find((c) => c.f.fdcId === Number(id)) || undefined;
}

async function pickWithModel(name, candidates) {
  const { runTextLane } = await import('./textLane.js');
  const list = candidates.map((c) => `${c.f.fdcId} | ${c.f.description}`).join('\n');
  const prompt = `A person logged the food "${name}", weighed as served. Which USDA entry is that food as normally eaten?\n\n${list}\n\nChoose the plain, typical form. Meat, fish and eggs weighed as served are cooked, so prefer a cooked entry when one is listed. A different food containing that word is wrong (steak sauce is not steak, egg bread is not egg). If none is that food, the id is null.\nOutput ONLY JSON: {"id": <number or null>}`;
  const out = await runTextLane('food-pick', prompt, { maxTokens: 40, json: true });
  return acceptPick(out.text, candidates);
}

/**
 * Per-100 g facts for one food. The Australian table first: it is on this Mac,
 * so it is instant and works offline, and on weighed Australian meals it was
 * nearer than USDA, whose entries made a good reading worse. USDA only for a
 * food the table does not have. `find` is the food in the table's own words and
 * `own` the reader's rough figures, when there are any. Null rather than a guess:
 * an honest miss lets the caller use the reader's own figure and SAY it did.
 */
export async function lookupPer100g(name, { find, own, picker } = {}) {
  const { matchFoodTable, farApart } = await import('./foodTable.js');
  const fact = matchFoodTable({ name, find, own });
  if (fact) return fact;
  const usda = await lookupUsda(name, picker ? { picker } : {});
  // no match by words outranks what the reader could see
  return usda && own?.kcal != null && farApart(usda.per100g.kcal ?? kcalFrom(usda.per100g), own.kcal) ? null : usda;
}

export async function lookupUsda(name, { picker = pickWithModel } = {}) {
  const cached = await readCache(name);
  if (cached && !cached.stale) return cached.fact;

  try {
    const said = usdaName(name);
    const q = WEIGHED_COOKED.test(said) && !SAYS_STATE.test(said) ? `${said} cooked` : said;
    // USDA's own analyses and survey foods only. Branded rows are one product
    // under a generic name ("EGG" was a chocolate egg, 58 g carbs per 100 g),
    // so free text never uses them: barcodes do.
    // POST, not GET: the GET form answers a bare 400 at random (seen 4 in 6 on
    // 7 Nov 2026). One retry, then the caller degrades honestly.
    const ask = () => fetch(`${FDC_SEARCH}?api_key=${FDC_KEY()}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      body: JSON.stringify({ query: q, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'], pageSize: 50 }),
    });
    let res = await ask();
    if (!res.ok) res = await ask();
    if (!res.ok) return cached?.fact || null;
    const data = await res.json();
    // Prefer the data types that are actually measured in a lab, in order:
    // Foundation and SR Legacy are USDA's own analyses; Branded is
    // manufacturer-declared; Survey is modelled.
    const rank = { Foundation: 0, SR_Legacy: 1, 'SR Legacy': 1, Survey: 2, 'Survey (FNDDS)': 2, Branded: 3 };
    const foods = (data.foods || [])
      .map((f) => ({ f, n: pickNutrients(f) }))
      // Branded rows are one product under a generic name ("EGG" was a chocolate
      // egg, 58 g carbs per 100 g), so free text never uses them: barcodes do.
      .filter((x) => x.f.dataType !== 'Branded' && x.n.p != null && x.n.c != null && x.n.f != null)
      .sort((a, b) => (rank[a.f.dataType] ?? 9) - (rank[b.f.dataType] ?? 9));
    const candidates = candidateFoods(name, foods);
    // USDA answered and nothing fits, or the model says none is this food:
    // a real miss, kept so the same name is not asked again
    if (!candidates.length) { await writeCache(name, { fact: null, at: new Date().toISOString() }); return null; }
    // the plain food by name needs no judgement; anything else does
    const best = candidates[0].extra === 0 ? candidates[0] : await picker(name, candidates);
    if (best === null) { await writeCache(name, { fact: null, at: new Date().toISOString() }); return null; }
    if (!best) return cached?.fact || null; // no usable answer: try again another time
    const fact = {
      source: 'USDA FoodData Central',
      dataType: best.f.dataType || 'unknown',
      matched: best.f.description || name,
      fdcId: best.f.fdcId || null,
      per100g: {
        p: best.n.p, c: best.n.c, f: best.n.f,
        ...(best.n.kcal != null ? { kcal: best.n.kcal } : {}),
        // optional: only what USDA gave for this food
        ...(best.n.alcohol > 0 ? { alcohol: best.n.alcohol } : {}),
        ...(best.n.fibre != null ? { fibre: best.n.fibre } : {}),
        ...(best.n.sugar != null ? { sugar: best.n.sugar } : {}),
        ...(best.n.sodium != null ? { sodium: best.n.sodium } : {}),
      },
    };
    await writeCache(name, { fact, at: new Date().toISOString() });
    return fact;
  } catch {
    return cached?.fact || null; // offline or rate-limited — the caller degrades honestly
  }
}

/* ------------------------------- the total -------------------------------- */

/**
 * ONE component to ONE audited row: the databases first, the model's own per-100g
 * figure second (labelled estimated), or null when neither exists. Shared by
 * the typed describe path and the photo path so the two cannot drift.
 * `lookupFn` is injectable so tests never touch the network.
 */
// The model's own per-100g figure, only if it could be a real food: all three
// given, none negative, and no more than 100 g of macros in 100 g of food.
function ownPer100(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const vals = [raw.p, raw.c, raw.f].map((v) => (v == null || v === '' ? NaN : Number(v)));
  if (!vals.every((n) => Number.isFinite(n) && n >= 0) || vals[0] + vals[1] + vals[2] > 102) return null;
  return { p: vals[0], c: vals[1], f: vals[2] };
}

async function resolveRow(c, lookupFn) {
  const grams = Number(c?.grams) || 0;
  if (!c?.name || grams <= 0) return null;
  const own = ownPer100(c.per100g);
  const fact = lookupFn ? await lookupFn(c.name, { find: c.find, ...(own ? { own: { ...own, kcal: kcalFrom(own) } } : {}) }) : null;
  // The model's own per-100g figure is the fallback, and it is LABELLED as
  // such. A number whose provenance he can see is a number he can correct.
  const per100g = fact?.per100g || own;
  if (!per100g) return null;
  const scaled = scaleTo(per100g, grams);
  return {
    name: c.name,
    grams,
    per100g,
    fact,
    ...(fact ? { ...scaleExtras(fact.per100g, grams), ...(fact.fdcId ? { fdcId: fact.fdcId } : {}) } : {}),
    // a database's own energy counts the fibre and alcohol its macros leave out
    macros: { ...scaled, kcal: energyOf(per100g, grams) },
    source: fact ? `${fact.source}: ${fact.matched}${fact.dataType ? ` (${fact.dataType})` : ''}` : 'estimated, not matched to a database',
    sourced: !!fact,
  };
}

function totalRows(rows) {
  const t = rows.reduce((a, r) => ({
    p: a.p + r.macros.p, c: a.c + r.macros.c, f: a.f + r.macros.f, kcal: a.kcal + (r.macros.kcal || 0),
  }), { p: 0, c: 0, f: 0, kcal: 0 });
  const macros = { p: Math.round(t.p), c: Math.round(t.c), f: Math.round(t.f) };
  macros.kcal = Math.round(t.kcal); // the sum of its lines
  return macros;
}

/**
 * Turn the model's component breakdown into ONE audited total.
 * @param {{name:string, grams:number, per100g?:{p,c,f}}[]} components
 * `missed` is every weighed part nobody had a figure for. It is NOT in the
 * total, so a caller must show it: a part dropped in silence is an undercount
 * he cannot see (27 Dec 2026).
 * @returns {{macros, components, sourced, unsourced, missed, note}}
 */
export async function computeFromComponents(components, { lookup = true, lookupFn } = {}) {
  const rows = [];
  const missed = [];
  // `lookup:false` keeps the arithmetic tests hermetic — a unit test of
  // multiplication must not fail because a rate-limited public API had a
  // bad minute, which is exactly what happened on the first run of these.
  const fn = lookup ? (lookupFn || lookupPer100g) : null;
  for (const c of (components || []).slice(0, 12)) {
    const row = await resolveRow(c, fn);
    if (row) { delete row.fact; rows.push(row); }
    else if (c?.name && Number(c.grams) > 0) missed.push({ name: c.name, grams: Number(c.grams) });
  }
  const macros = totalRows(rows);
  const sourced = rows.filter((r) => r.sourced).length;
  return {
    macros,
    components: rows,
    sourced,
    unsourced: rows.length - sourced,
    missed,
    note: rows.length
      ? `${sourced} of ${rows.length} components matched to a food database.`
      : 'no components could be resolved',
  };
}
