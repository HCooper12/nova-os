// BATCH COOKING, THE SUMS (22 Dec 2026). Weigh what goes in raw, weigh the pot
// once when it is cooked, and every portion weighed after that is exact.
//
// Why cooked weight at all: 1 kg of raw mince is about 700 g cooked, and rice
// goes the other way. A portion taken by eye from a pot of six is a guess at
// both. The food has not changed, only its water, so the macros of everything
// that went in, divided by what the pot weighs now, is the figure per gram.
//
// Shared, pure and import-free on purpose, like src/recipeScale.js: the phone
// shows each number as he types it and the server writes with the very same
// arithmetic, so what he saw is what is logged.

export const MACROS = ['p', 'c', 'f', 'kcal'];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round1 = (n) => Math.round(n * 10) / 10;
const fmt = (n) => Math.round(num(n)).toLocaleString('en-AU');

/** A line counts when it has a weight and figures for 100 g of it, raw. */
export const lineCounts = (l) => num(l?.grams) > 0 && !!l?.per100 && MACROS.every((k) => Number.isFinite(Number(l.per100[k])));

/** What went into the pot: the macros, the raw weight, and what could not be counted. */
export function batchTotals(lines = []) {
  const t = { p: 0, c: 0, f: 0, kcal: 0 };
  let rawG = 0;
  const uncounted = [];
  for (const l of lines) {
    if (num(l?.grams) > 0) rawG += num(l.grams);
    if (!lineCounts(l)) { if (l?.name) uncounted.push(l.name); continue; }
    for (const k of MACROS) t[k] += num(l.per100[k]) * (num(l.grams) / 100);
  }
  return { ...t, rawG, uncounted };
}

/** The food alone: the scale's reading, less the pot when it was not zeroed. */
export function netWeight({ net = null, gross = null, pot = null } = {}) {
  if (num(net) > 0) return Math.round(num(net));
  const g = num(gross) - num(pot);
  return num(gross) > 0 && g > 0 ? Math.round(g) : null;
}

// Foods that take on water, so a pot heavier than what went in is expected.
const DRINKS = /\b(rice|pasta|spaghetti|penne|macaroni|noodles?|vermicelli|oats?|quinoa|couscous|lentils?|barley|beans|chickpeas|risoni|orzo|water|stock|broth|milk|passata|tomatoes?)\b/i;
export const MIN_YIELD = 0.2;
export const MAX_YIELD = 5;

/**
 * Is this a weight the pot could really have? `bad` refuses it, with the
 * reason; `ask` lets it stand and says what to check. Null when it is ordinary.
 */
export function checkCooked(lines, cookedG) {
  const { rawG } = batchTotals(lines);
  const g = num(cookedG);
  if (!(g > 0)) return { bad: true, text: 'Weigh the cooked pot first. Without it there is no figure per gram.' };
  if (!(rawG > 0)) return { bad: true, text: 'Nothing raw has a weight yet, so there is nothing to divide.' };
  const y = g / rawG;
  if (y < MIN_YIELD) return { bad: true, text: `${fmt(g)} g is under a fifth of the ${fmt(rawG)} g that went in. Check the reading.` };
  if (y > MAX_YIELD) return { bad: true, text: `${fmt(g)} g is over five times the ${fmt(rawG)} g that went in. Check the reading.` };
  if (y > 1.05 && !lines.some((l) => DRINKS.test(l?.name || ''))) return { bad: false, text: `Heavier than the ${fmt(rawG)} g that went in, and nothing here takes on water. Is the pot still on the scale?` };
  if (y < 0.45) return { bad: false, text: `Less than half of the ${fmt(rawG)} g that went in. That is a lot of water to lose: is it all in the pot?` };
  return null;
}

/** The macros of `grams` of the cooked batch, unrounded. */
export function macrosOf(batch, grams) {
  const t = batchTotals(batch?.lines);
  const cooked = num(batch?.cookedG);
  const k = cooked > 0 ? num(grams) / cooked : 0;
  return Object.fromEntries(MACROS.map((m) => [m, t[m] * k]));
}
export const shown = (m) => ({ p: Math.round(m.p), c: Math.round(m.c), f: Math.round(m.f), kcal: Math.round(m.kcal) });

/**
 * Split evenly: what each of `meals` weighs, and what is in it.
 *
 * COUNTED, NOT WEIGHED: fourteen burgers or six muffins need no scale. The batch
 * is `counted`, its `cookedG` is what went in raw, standing in for a weight so
 * every other sum here is unchanged, and no weight of a meal is ever shown.
 */
export function mealOf(batch, meals = batch?.meals) {
  const n = Math.round(num(meals));
  const cooked = num(batch?.cookedG);
  if (!(n > 0) || !(cooked > 0)) return null;
  const grams = cooked / n;
  return { meals: n, grams: batch.counted ? null : Math.round(grams), exactG: grams, macros: shown(macrosOf(batch, grams)) };
}

/** How many whole meals give at least `protein` grams each, or land nearest `kcal`. */
export function mealsFor(batch, { protein = null, kcal = null } = {}) {
  const t = batchTotals(batch?.lines);
  if (num(protein) > 0) return t.p > 0 ? Math.max(1, Math.floor(t.p / num(protein) + 1e-9)) : null;
  if (num(kcal) > 0) return t.kcal > 0 ? Math.max(1, Math.round(t.kcal / num(kcal))) : null;
  return null;
}

// Whole numbers (or tenths) that add up to the total's own rounding: the lines
// of a plate must sum to the plate, and rounding each alone can miss by several.
function roundTogether(values, step) {
  const scale = 1 / step;
  const target = Math.round(values.reduce((a, b) => a + b, 0) * scale);
  const floors = values.map((v) => Math.floor(v * scale + 1e-9));
  let short = target - floors.reduce((a, b) => a + b, 0);
  const order = values.map((v, i) => [v * scale - floors[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (short <= 0) break; floors[i] += 1; short -= 1; }
  return floors.map((n) => Math.round((n / scale) * 10) / 10);
}

/**
 * A portion as the lines of a plate: each ingredient's share of it, in raw grams
 * with its macros. The lines add up to the portion exactly. More than `cap`
 * ingredients: the smallest are one line, so nothing is dropped from the sum.
 */
export function portionLines(batch, grams, { cap = 24 } = {}) {
  const cooked = num(batch?.cookedG);
  const k = cooked > 0 ? num(grams) / cooked : 0;
  if (!(k > 0)) return [];
  let rows = (batch.lines || []).filter(lineCounts).map((l) => ({
    name: l.name, grams: num(l.grams) * k, source: l.source || null, sourced: !!l.sourced,
    m: Object.fromEntries(MACROS.map((x) => [x, num(l.per100[x]) * (num(l.grams) / 100) * k])),
  }));
  if (rows.length > cap) {
    rows.sort((a, b) => b.m.kcal - a.m.kcal);
    const rest = rows.slice(cap - 1);
    rows = [...rows.slice(0, cap - 1), {
      name: `${rest.length} smaller ingredients`, grams: rest.reduce((s, r) => s + r.grams, 0), source: null, sourced: rest.every((r) => r.sourced),
      m: Object.fromEntries(MACROS.map((x) => [x, rest.reduce((s, r) => s + r.m[x], 0)])),
    }];
  }
  const col = Object.fromEntries(MACROS.map((x) => [x, roundTogether(rows.map((r) => r.m[x]), x === 'kcal' ? 1 : 0.1)]));
  return rows.map((r, i) => ({
    name: r.name, grams: Math.max(1, Math.round(r.grams)),
    macros: Object.fromEntries(MACROS.map((x) => [x, col[x][i]])),
    ...(r.source ? { source: r.source } : {}), sourced: r.sourced,
  }));
}

/** What is left in the fridge: grams, whole meals, and the share of the pot. */
export function leftOf(batch, takenG = 0) {
  const cooked = num(batch?.cookedG);
  const grams = Math.max(0, Math.round(cooked - num(takenG)));
  const meal = mealOf(batch);
  // within a tenth of a meal is that meal: a spoonful either way is not a fraction
  const meals = meal ? Math.floor(grams / meal.exactG + 0.1) : null;
  return { grams, meals, share: cooked > 0 ? grams / cooked : 0, empty: meal ? grams < 0.1 * meal.exactG : grams < 0.02 * cooked };
}

// HOW LONG IT KEEPS. Two days in the fridge, the rest in the freezer for up to
// three months (Primrose Freestone, clinical microbiologist, The Conversation,
// 29 Mar 2024, which is stricter still on rice: about a day). Other guidance runs
// a day longer; for food he eats every day the shorter one is used.
export const FRIDGE_DAYS = 2;
export const FREEZER_MONTHS = 3;
/** How many meals to leave in the fridge and how many to freeze, eating `perDay` of them. */
export function storeSplit(meals, perDay = 1) {
  const n = Math.max(0, Math.round(num(meals)));
  const fridge = Math.min(n, Math.ceil(FRIDGE_DAYS * (num(perDay) > 0 ? num(perDay) : 1)));
  return { fridge, freezer: n - fridge };
}

/** Raw to cooked in words: "lost 16% as water", "took on 80% as water". */
export function yieldWords(rawG, cookedG) {
  if (!(num(rawG) > 0) || !(num(cookedG) > 0)) return null;
  const pct = Math.round((num(cookedG) / num(rawG) - 1) * 100);
  return pct === 0 ? 'the same as it went in' : pct < 0 ? `lost ${-pct}% as water` : `took on ${pct}% as water`;
}

/** Every raw weight times `k` (two pots, half a pot), to the gram. */
export const scaleLines = (lines = [], k = 1) => lines.map((l) => (num(l.grams) > 0 ? { ...l, grams: round1(num(l.grams) * k) } : l));
