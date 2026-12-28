import { randomUUID } from 'node:crypto';
import { splitAmount } from './shoppingList.js';
import { laneSkipped } from './modelPrefs.js';
import { mondayOf } from './cadence.js';
import { loadRecipeData } from './recipes.js';
import { scaleLine } from '../../src/recipeScale.js';
import { changeWords } from './onePlan.js';
import { listRecords } from './inboxStore.js';
import { profileContext } from './profile.js';
import { refusedFoods, refusedIn } from './profileFacts.js';
import { weeklyWindowOpen } from './cadence.js';

// The meal-prep loop. Hayden's stated preference: the same meals week to
// week with little variance — so the Thursday proposal KEEPS the current
// rotation, sizes it to the sessions of the week ahead, and drafts the
// shopping list that week needs. Stability is the feature; the proposal only
// ever flags genuine problems (a day that cannot fit his numbers, a food he
// refuses). What to change about the meals themselves is the one plan's to
// say (lib/onePlan.js), so the card and Coach can never disagree.

function pad(n) {
  return String(n).padStart(2, '0');
}
function todayISO(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Deterministic aisle guess for recipe ingredients — coarse on purpose;
// wrong guesses are a drag-free fix on the Shopping screen.
// pinned to shoppingList's SHOPPING_CATEGORIES by test — an aisle name the
// list does not know would file an ingredient under a heading it never renders
export const AISLE = [
  ['Meat & Protein', ['chicken', 'beef', 'mince', 'steak', 'pork', 'lamb', 'salmon', 'tuna', 'fish', 'prawn', 'turkey', 'bacon', 'ham', 'tofu', 'protein powder']],
  ['Dairy & Eggs', ['milk', 'cheese', 'yoghurt', 'yogurt', 'butter', 'cream', 'egg']],
  ['Produce', ['onion', 'garlic', 'tomato', 'capsicum', 'spinach', 'lettuce', 'broccoli', 'carrot', 'potato', 'sweet potato', 'avocado', 'banana', 'apple', 'berr', 'lemon', 'lime', 'cucumber', 'zucchini', 'mushroom', 'ginger', 'chilli', 'herbs', 'coriander', 'parsley', 'basil']],
  ['Frozen', ['frozen']],
  ['Bakery', ['bread', 'wrap', 'tortilla', 'roll', 'bun']],
  ['Beverages', ['juice', 'coffee', 'tea ', 'soda', 'water']],
  ['Pantry & Seasonings', ['rice', 'pasta', 'oats', 'flour', 'sugar', 'oil', 'sauce', 'paste', 'stock', 'spice', 'salt', 'pepper', 'cumin', 'paprika', 'oregano', 'honey', 'vinegar', 'soy', 'beans', 'lentil', 'chickpea', 'tin', 'can ', 'nut', 'seed']],
];

export function aisleFor(ingredient) {
  const t = (ingredient || '').toLowerCase();
  for (const [category, words] of AISLE) {
    if (words.some((w) => t.includes(w))) return category;
  }
  return 'Household & Other';
}

// Strip quantities so the list reads as shopping items, not recipe lines
// ("200g chicken breast" → "chicken breast"), and dedupe across recipes.
// QUANTITIES, GATED BY HONESTY. His recipe lines carry a leading amount 78%
// of the time (replayed 3 Sep: 149 of 190 lines; the rest are "to taste"
// spices and section headings). The same ingredient across chosen recipes
// is summed ONLY when every occurrence carries an amount in the same unit —
// "1kg" + "500g" → "1.5kg", "10 slices" + "2 slices" → "12 slices". Mixed
// units, a missing amount on one line, or a "2 x 250g" pack form → no
// number at all, because a wrong quantity is worse than none. A single
// occurrence keeps its amount verbatim. Amounts ride the shopping list's own
// `amount` field (shoppingList.splitAmount is the contract), which the
// meal-prep list used to strip.
const SUMMABLE = /^(\d+(?:\.\d+)?)\s*(kg|g|ml|l|slices?|cloves?|cans?|tins?|rashers?|fillets?)?$/i;
const BASE_UNIT = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], ml: ['ml', 1] };
function parseAmount(amount) {
  const m = SUMMABLE.exec(String(amount || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || '').toLowerCase().replace(/s$/, '');
  if (!unit) return { n, unit: '', base: '' };
  const conv = BASE_UNIT[unit];
  return conv ? { n: n * conv[1], unit: conv[0], base: conv[0] } : { n, unit, base: unit };
}
function renderAmount(total, unit) {
  if (unit === 'g') return total >= 1000 ? `~${(total / 1000).toFixed(total % 1000 === 0 ? 0 : 1)}kg` : `${Math.round(total)}g`;
  if (unit === 'ml') return total >= 1000 ? `~${(total / 1000).toFixed(total % 1000 === 0 ? 0 : 1)}L` : `${Math.round(total)}ml`;
  if (!unit) return String(total);
  return `${total} ${unit}${total === 1 ? '' : 's'}`;
}
export function aggregateAmounts(amounts) {
  const list = (amounts || []).filter(Boolean);
  if (!list.length) return null;
  if (list.length === 1) return String(list[0]).trim().slice(0, 24);
  const parsed = list.map(parseAmount);
  if (parsed.some((p) => !p)) return null; // one occurrence not summable → no number
  const base = parsed[0].base;
  if (parsed.some((p) => p.base !== base)) return null; // mixed units → no number
  return renderAmount(parsed.reduce((s, p) => s + p.n, 0), base).slice(0, 24);
}

// Ingredient lines arrive as the recipe parser's { qty, name } objects (or
// plain strings from older callers) — the old string-only path turned every
// object into "[object Object]", one item per list.
const lineText = (line) => (typeof line === 'string' ? line : [line?.qty, line?.name].filter(Boolean).join(' '));
export function toShoppingItems(ingredientLines) {
  const byKey = new Map();
  for (const raw of ingredientLines || []) {
    const line = lineText(raw);
    if (!line) continue;
    const { amount, name: rest } = splitAmount(line);
    const name = String(rest || '').replace(/\([^)]*\)/g, '').replace(/\s+,/g, ',').replace(/\s+/g, ' ').trim();
    if (!name || /^—/.test(name)) continue; // section headings ("— Assembly —") are not ingredients
    const key = name.toLowerCase();
    const entry = byKey.get(key) || { name: name[0].toUpperCase() + name.slice(1), category: aisleFor(name), amounts: [], lines: 0 };
    entry.lines += 1;
    if (amount) entry.amounts.push(amount);
    byKey.set(key, entry);
  }
  return [...byKey.values()].map(({ name, category, amounts, lines }) => ({
    name, category,
    // every occurrence must have carried an amount for a total to be honest
    amount: amounts.length === lines ? aggregateAmounts(amounts) : null,
  }));
}

// ---- off-plan regulars join the list, labelled — his approval still gates ----
// `exclude` names the chosen recipes: a rotation slot he logs as eaten shows
// up in the food history too, and it is on-plan, not an off-plan regular.
export function appendRegulars(items, recurring, { exclude = [] } = {}) {
  const have = new Set(items.map((i) => i.name.toLowerCase()));
  const planned = exclude.map((n) => String(n || '').toLowerCase()).filter(Boolean);
  const out = [...items];
  for (const r of recurring || []) {
    const name = String(r.name || '').trim();
    if (!name || have.has(name.toLowerCase())) continue;
    const lower = name.toLowerCase();
    if (planned.some((p) => p === lower || p.includes(lower) || lower.includes(p))) continue; // on the plan already
    have.add(name.toLowerCase());
    out.push({ name: name[0].toUpperCase() + name.slice(1), category: aisleFor(name), amount: null, source: `off-plan regular ×${r.count}` });
  }
  return out;
}

// ---- the SHORT warning carries its own fix — one swap, computed, or nothing ----
// Candidates for a slot are the bank's other recipes (and the current one's
// alternates when they carry macros); the swap suggested is the single one
// that closes the most protein gap, and only when it clears the gap or
// closes at least half of it. Otherwise the gap is stated and that is all —
// a swap that barely moves the number is noise wearing a suggestion.
export function floorFix({ slots, recipes, gap }) {
  if (!(gap > 0)) return null;
  let best = null;
  for (const [slot, current] of Object.entries(slots || {})) {
    if (!current?.macros) continue;
    const curP = Number(current.macros.p) || 0;
    const candidates = [
      ...(recipes || []).filter((r) => r.id !== current.id && r.macros?.p != null).map((r) => ({ name: r.name, p: Number(r.macros.p) })),
      ...((recipes || []).find((r) => r.id === current.id)?.alternates || []).filter((a) => a.macros?.p != null).map((a) => ({ name: `${current.name} (${a.label})`, p: Number(a.macros.p) })),
    ];
    for (const c of candidates) {
      const gain = Math.round(c.p - curP);
      if (gain <= 0) continue;
      if (!best || gain > best.gain) best = { slot, from: current.name, to: c.name, gain };
    }
  }
  if (!best || best.gain < gap / 2) return null;
  return { ...best, clears: best.gain >= gap, line: `closest fix: ${best.slot} → ${best.to} (+${best.gain}g${best.gain >= gap ? ', clears it' : ` of the ${gap}g gap`})` };
}

// Pure. An ingredient is a string or the parser's { qty, name }.
export function refusedInPlan(recipes = [], refused = []) {
  return recipes.flatMap((r) => {
    const words = [r.name, ...(r.ingredients || []).map((i) => (typeof i === 'string' ? i : i?.name || ''))].join(' ');
    const food = refusedIn(words, refused);
    return food ? [{ recipe: r.name, food }] : [];
  });
}

// ---- the week it is for ----------------------------------------------------
// THE PREP READS THE TRAINING (22 Dec 2026). It used to plan one day seven
// times: a dish he eats every day was bought once, a post-workout meal was
// bought for rest days, and nothing said how many to cook. None of the five
// cards it filed was approved. Now each dish is counted for the days that hold
// it (lib/onePlan.js), the pot is cooked to the nearest whole batch, and the
// amounts on the list are for that week.

// What a dish's recipe lines become for the week: a batch dish by the pot, a
// dish made on the day by the portion. A recipe that does not say how many it
// makes keeps its lines as written, and the card says so.
export function linesForWeek(dish, recipe) {
  const factor = dish.style === 'cook' ? dish.batches : dish.style === 'fresh' ? dish.short / (dish.makes || 1) : 1;
  return (recipe?.ingredients || []).filter((i) => typeof i === 'string' || !i.group)
    .map((i) => { const t = lineText(i); return factor === 1 ? t : scaleLine(t, factor); });
}

// An off-plan regular belongs on the list only if it serves the plan: food he
// adds himself (fruit, meat, dairy) or something with real protein in it. On a
// cut Chef does not put nine gingerbread Oreos on the shopping list because he
// logged nine of them.
// "Gingerbread Oreo" has ginger in it, so the aisle alone cannot say: fruit is
// also nearly fat-free, and that is in the numbers he logged.
const NOT_FRUIT = /\b(beer|juice|cordial|lolly|lollies|candy|chocolate|cake|pie|muffin|bar|sauce)\b/i;
export function servesThePlan(food, phase) {
  if (phase !== 'cut') return true;
  const { p = 0, f = 0, kcal = 0 } = food?.macros || {};
  if (!(kcal > 0)) return false;
  if ((p * 4) / kcal >= 0.2) return true;
  return aisleFor(food?.name) === 'Produce' && !NOT_FRUIT.test(food?.name || '') && (f * 9) / kcal < 0.15;
}

// A list is what a shop sells: half a banana is a banana, and ice is his tap.
const FROM_THE_TAP = /^(ice( cubes?)?|water|tap water|boiling water)$/i;
export function forTheShop(items) {
  return items.filter((i) => !FROM_THE_TAP.test(String(i.name).trim())).map((i) => {
    const m = /^(\d+)?\s?([¼½¾])$/.exec(String(i.amount || '').trim());
    return m ? { ...i, amount: String(Number(m[1] || 0) + 1) } : i;
  });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** The week's prep from the one plan. Pure: `week` is its days, `cook` its cook list. */
export function prepLines({ week, cook, plan, refusedHits = [], treatsLeftOff = 0, busy = [] }) {
  const lines = [];
  for (const { recipe, food } of refusedHits) lines.push(`${recipe} has ${food} in it, and you said you won't eat that. Swap it or change the recipe?`);
  const training = week.filter((d) => d.kind === 'training').length;
  lines.push(`${plural(training, 'training day')} and ${plural(week.length - training, 'rest day')}.`);
  const pots = cook.filter((c) => c.style === 'cook');
  if (pots.length) lines.push(`Cook ${listWords(pots.map((c) => `${plural(c.batches, 'batch', 'batches')} of ${c.name} (${plural(c.batches * c.makes, 'meal')}${c.covers < c.short ? `, covering ${c.covers} of ${c.short} days` : ''})`))}.`);
  const fresh = cook.filter((c) => c.style === 'fresh');
  if (fresh.length) lines.push(`Made on the day: ${listWords(fresh.map((c) => `${c.name} ×${c.short}`))}.`);
  const buy = cook.filter((c) => c.style === 'buy');
  if (buy.length) lines.push(`To buy as they are: ${listWords(buy.map((c) => `${c.name} ×${c.short}`))}.`);
  const unknown = cook.filter((c) => c.style === 'unknown');
  if (unknown.length) lines.push(`${listWords(unknown.map((c) => c.name))} ${unknown.length === 1 ? 'does' : 'do'} not say how many ${unknown.length === 1 ? 'it makes' : 'they make'}, so ${unknown.length === 1 ? 'its' : 'their'} amounts are for one go.`);
  if (plan.fix?.changes?.length) lines.push(`As planned a training day comes to ${Math.round(plan.shapes.training.whole.kcal).toLocaleString('en-AU')} kcal with your usual dinner, against ${Math.round(plan.targets.kcal).toLocaleString('en-AU')}. Before you shop, I would ${listWords(plan.fix.changes.map(changeWords))}.`);
  else if (plan.shapes.training.verdict.state === 'fits' && plan.shapes.rest.verdict.state === 'fits') lines.push('Every day of it fits your numbers.');
  if (busy.length) lines.push(`${listWords(busy.map((d) => `${d.day} is busy and a training day`))}, so take a cooked meal with you.`);
  if (treatsLeftOff) lines.push(`${plural(treatsLeftOff, 'treat')} you log often ${treatsLeftOff === 1 ? 'is' : 'are'} left off the list.`);
  return lines;
}

export async function composeMealPrep(vaultPath, { now = new Date(), deps = {} } = {}) {
  const { loadOnePlan, dayKinds, cookList } = await import('./onePlan.js');
  const { loadProgramInputs, nextMonday } = await import('./trainProgram.js');
  const { recipes } = await (deps.recipes || (() => loadRecipeData(vaultPath)))();
  const inputs = deps.inputs || await loadProgramInputs(vaultPath, { now });
  const plan = deps.plan || await loadOnePlan(vaultPath, { now, deps: { inputs } });
  // Thursday's list is for the week that starts on Monday, not the days left in this one
  const start = nextMonday(inputs.today);
  const week = dayKinds({ today: inputs.today, start, days: 7, schedule: inputs.schedule, routines: inputs.routines });
  // what is in the fridge today is eaten by then, so it covers none of it
  const cook = cookList({ week, shapes: plan.shapes, recipes, fridge: {}, made: plan.made || {}, today: inputs.today });
  const chosen = cook.map((c) => ({ dish: c, recipe: recipes.find((r) => r.id === c.recipeId) })).filter((x) => x.recipe);
  if (!chosen.length) return { lines: ['The rotation has no meals set. Pick recipes on the Recipes screen and re-run.'], items: [], slotCount: 0, planned: 0, floor: plan.targets.protein || null, weekStart: start };

  const refused = refusedFoods(await profileContext(vaultPath, { only: ['fuel'] }).catch(() => ''));
  const refusedHits = refusedInPlan(chosen.map((x) => x.recipe), refused);

  // what he eats that is not in the plan: worth stocking when it serves the plan
  let recurring = []; let treatsLeftOff = 0;
  try {
    const { recurringFoods, normalizeName } = await import('./foodHistory.js');
    const his = new Set(recipes.map((r) => normalizeName(r.name))); // a dish of his is cooked, not bought
    const off = (await recurringFoods({ days: 21, minCount: 2, excludeKeys: his })).filter((r) => !refusedIn(r.name, refused));
    recurring = off.filter((r) => servesThePlan(r, plan.phase)).slice(0, 3);
    treatsLeftOff = off.length - off.filter((r) => servesThePlan(r, plan.phase)).length;
  } catch { /* optional */ }

  // a training day with a full calendar is the one that needs a cooked meal
  let busy = [];
  try {
    const { fetchEventsForRange } = await import('./calendar.js');
    const byDate = new Map();
    for (const e of await (deps.events || (() => fetchEventsForRange(12)))()) byDate.set(e.date, (byDate.get(e.date) || 0) + 1);
    const heavy = week.filter((d) => (byDate.get(d.date) || 0) >= 5);
    // when most of the week is busy, none of it stands out
    if (heavy.length <= 2) busy = heavy.filter((d) => d.kind === 'training').map((d) => ({ day: d.weekday[0].toUpperCase() + d.weekday.slice(1) }));
  } catch { /* optional */ }

  const items = [
    ...toShoppingItems(chosen.filter((x) => x.dish.style !== 'buy').flatMap((x) => linesForWeek(x.dish, x.recipe))),
    ...chosen.filter((x) => x.dish.style === 'buy').map((x) => ({ name: x.recipe.name, category: aisleFor(x.recipe.name), amount: String(x.dish.short) })),
  ];
  // the aisle his own list has filed each thing under, then the shared word table
  const { guessCategory, loadCategoryMemory } = await import('./shoppingCategory.js');
  const memory = await loadCategoryMemory();
  const placed = appendRegulars(forTheShop(items), recurring, { exclude: recipes.map((r) => r.name) })
    .map((i) => { const g = guessCategory(i.name, memory); return g?.sure && g.category ? { ...i, category: g.category } : i; });
  return {
    lines: prepLines({ week, cook, plan, refusedHits, treatsLeftOff, busy }),
    items: placed,
    slotCount: chosen.length,
    planned: plan.shapes.training.planned.p,
    floor: plan.targets.protein || null,
    weekStart: start,
  };
}

async function recordExistsThisWeek() {
  const items = await listRecords();
  const since = todayISO(mondayOf(new Date()));
  return items.some((r) => r.kind === 'meal-prep' && r.createdAt && todayISO(new Date(r.createdAt)) >= since);
}

export const MEAL_PREP_KEPT = 'Kept for when you want it. Nothing is on your shopping list; Add to list puts it there.';

export async function runMealPrep(vaultPath, { force = false } = {}) {
  if (laneSkipped('meal-prep', 'the weekly prep list')) return { skipped: true, reason: 'lane switched off in Settings' };
  if (!force && (await recordExistsThisWeek())) return { skipped: true };
  const { lines, items, slotCount } = await composeMealPrep(vaultPath);
  if (!slotCount) return { skipped: true, reason: 'rotation empty' };

  const weekLong = mondayOf(new Date(), { weeksBack: -1 }).toLocaleDateString('en-GB', { day: '2-digit', month: 'long' });
  const title = `Meal prep, week of ${weekLong}`;
  const record = {
    id: randomUUID().slice(0, 8),
    kind: 'meal-prep',
    text: title,
    source: 'nova',
    mode: 'draft',
    status: 'pending',
    createdAt: new Date().toISOString(),
    decision: {
      route: 'shopping',
      confidence: 'high',
      title,
      reason: lines.join(' '),
      payload: { items },
    },
  };
  // KEPT, NEVER ASKED (his answer, 28 Dec 2026: "Stop asking as I'll do it
  // myself as needed"). Nothing reaches his shopping list from here; the row in
  // Filed holds the plan and its own Add to list.
  const { createKept } = await import('./inboxPolicy.js');
  return { record: await createKept(vaultPath, record, { hold: true, reason: MEAL_PREP_KEPT }) };
}

// Thursdays from 17:00 — early enough to shop before the week turns over.
export function startMealPrepScheduler(vaultPath) {
  const tick = async () => {
    const { beat } = await import('./heartbeat.js');
    beat('mealprep');
    try {
      const now = new Date();
      // Thursday 17:00 onward — and still Friday/Saturday/Sunday if the Mac
      // slept through it. runMealPrep's recordExistsThisWeek keeps it to one.
      if (weeklyWindowOpen(now, { day: 4, hour: 17 })) await runMealPrep(vaultPath);
    } catch (err) {
      console.error('meal prep failed:', err.message);
    }
  };
  tick();
  setInterval(tick, 3600_000);
}
