// SHOP THIS WEEK, ONE TAP (mockup 143 frame 9, his yes 19 Dec 2026).
//
// One tap on the cart beside "Rotation" plans every dish in the rotation
// with mockup 142's own rules (src/shopReceipt.js planAdd): each dish is one
// batch; a dish whose lines are all on the list already, unticked and for
// that same recipe, is left alone and says so, with "Add again"; a dish with
// no lines goes on as its own name. Fridge counts are shown beside a dish and
// never used to guess what to buy. Each dish's batches (x1, x2, x3) re-plan
// that dish alone, with its amounts scaled by the recipe's own scaler.
//
// Pure, so the receipt is exactly what was filed and a test can pin it:
//   weekDishes     the rotation's dishes and their lines, from the recipes
//   planWeek       the whole tap, planned dish by dish against one list
//   weekReceipt    what the page draws for it, at its stage

import { planAdd, stagesOf } from './shopReceipt.js';
import { alreadyOn } from './shopAsk.js';
import { scaleRecipe, servingsOf } from './recipeScale.js';
import { shortDish, isDish } from './shopFood.js';

export const MAX_BATCHES = 3;

const GROUP_RE = /^—\s*(.+?)\s*—$/;
const lineText = (i) => (typeof i === 'string' ? i : (i?.qty ? `${i.qty} ${i.name}` : String(i?.name ?? '')));
const isGroup = (i) => {
  const name = String(typeof i === 'string' ? i : i?.name ?? '');
  return (typeof i !== 'string' && !!i?.group) || GROUP_RE.test(name);
};

/** A dish's lines for `batches` batches, the way the recipe page builds them
 * for "Add to shopping list": the recipe's scaler, group labels left out.
 * `scaled` is false when the recipe does not say how many it makes, so its
 * amounts cannot be scaled honestly (the batches then count on the line). */
export function linesFor(dish, batches = 1) {
  if (dish.whole) return { lines: [dish.name], scaled: Math.round(batches) <= 1 };
  const ings = dish.ingredients || [];
  const base = servingsOf(dish.recipe);
  const n = Math.max(1, Math.round(batches));
  let lines = ings.map(lineText);
  let scaled = false;
  if (base && n !== 1) {
    lines = scaleRecipe({ ...dish.recipe, ingredients: ings }, base * n).lines;
    scaled = true;
  }
  return { lines: lines.filter((_, i) => !isGroup(ings[i])).filter((l) => l.trim()), scaled: scaled || n === 1 };
}

/** The rotation's dishes, one per slot (the slot's chosen dish), each with the
 * source name and ingredient lines the recipe page would add, and the version
 * he has swapped in. `slots` are the view model's rotation slots (key, name,
 * hue, recipeName, portionsLeft); `rotation` the server's (slots[key].id,
 * variantId); `recipes` his live recipes. A dish in two slots is one dish. */
export function weekDishes({ slots = [], rotation = null, recipes = [] }) {
  const out = [];
  const seen = new Set();
  for (const s of slots || []) {
    const f = rotation?.slots?.[s.key];
    if (!f?.id || !s.recipeName) continue;
    const recipe = (recipes || []).find((r) => r.id === f.id) || null;
    const alt = recipe && f.variantId ? (recipe.alternates || []).find((a) => a.id === f.variantId) || null : null;
    const name = recipe ? recipe.name : (f.name || s.recipeName);
    const source = alt ? `${name} (${alt.label})` : name;
    if (seen.has(source)) continue;
    seen.add(source);
    const ingredients = alt ? (alt.ingredients || []).map((n) => ({ qty: '', name: n })) : (recipe?.ingredients || []);
    const buyable = ingredients.filter((i) => !isGroup(i) && lineText(i).trim());
    out.push({
      key: s.key, slotName: s.name, hue: s.hue || null, id: f.id, name, source,
      recipe: recipe ? { servings: recipe.servings, makes: recipe.makes } : null,
      ingredients,
      // no lines to list: the dish goes on as its own name
      whole: !buyable.length,
      fridge: s.portionsLeft ?? f.portionsLeft ?? null,
    });
  }
  return out;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "paprika joins the omelette’s, onion powder joins yours"
function joinPhrases(rows) {
  const joined = rows.filter((r) => r.kind === 'join' && r.join);
  const say = joined.map((r) => {
    const p = r.join.parts[0];
    const who = p?.source && isDish(p.source) ? (shortDish(p.source) ? `${shortDish(p.source)}’s` : 'another dish’s') : 'yours';
    return `${r.food} joins ${who}`;
  });
  if (say.length <= 2) return { say: say.join(', '), n: joined.length };
  return { say: `${say.slice(0, 2).join(', ')} and ${say.length - 2} more join`, n: joined.length };
}

/** The whole tap, planned. `w` = { dishes, base (the list's items when he
 * tapped), memory (its learned aisles), cfg: { [slot]: { batches, gen, removed,
 * again } } }; `idFor(slot, gen, n)` names an item. Dishes plan in order, each
 * against the list plus the ones before it, so a later dish joins an earlier
 * one's food. Returns { dishes, items, count, dishCount, skipped, joins }. */
export function planWeek(w, idFor) {
  const cfg = w.cfg || {};
  let cur = [...(w.base || [])];
  const dishes = [];
  const items = [];
  for (const d of w.dishes || []) {
    const c = cfg[d.key] || {};
    if (c.removed) continue;
    // a week's needs (mockup 147) start a dish at the number the days ahead ask for
    const max = Math.max(MAX_BATCHES, d.batches || 1);
    const batches = Math.min(max, Math.max(1, Number(c.batches) || d.batches || 1));
    const gen = c.gen || 0;
    const { lines, scaled } = linesFor(d, batches);
    const here = alreadyOn(cur, lines, d.source);
    const allOn = !c.again && lines.length > 0 && here.missing.length === 0;
    const base = { key: d.key, slotName: d.slotName, hue: d.hue, name: d.name, source: d.source, batches, max, fridge: d.fridge, whole: d.whole, canScale: true };
    if (allOn) {
      dishes.push({ ...base, state: 'skipped', lineCount: lines.length, sub: `Already on your list, all ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`, tone: 'skip', items: [], rows: [] });
      continue;
    }
    const put = c.again ? lines : here.missing;
    const plan = planAdd({ lines: put, source: d.source, items: cur, memory: w.memory || {}, newId: (n) => idFor(d.key, gen, n) });
    // a recipe that cannot be scaled puts the batch on the line itself
    const planned = plan.items.map((it) => ({ ...it, qty: scaled ? 1 : batches }));
    cur = [...cur, ...planned];
    items.push(...planned);
    const j = joinPhrases(plan.rows);
    const fr = d.fridge == null ? null : d.fridge > 0 ? `${d.fridge} in the fridge` : 'none in the fridge';
    const parts = d.whole
      ? ['Goes on as itself', fr]
      : [plural(planned.length, 'line'), here.on.length && !c.again ? `${here.on.length} already on` : null, fr, j.say || null];
    dishes.push({
      ...base, state: 'planned', lineCount: planned.length, items: planned, rows: plan.rows,
      joined: j.n, sub: parts.filter(Boolean).join(' · '), tone: j.n ? 'join' : 'plain',
    });
  }
  const planned = dishes.filter((d) => d.state === 'planned');
  return {
    dishes, items, count: items.length, dishCount: planned.length,
    skipped: dishes.length - planned.length,
    joins: planned.reduce((a, d) => a + d.joined, 0),
  };
}

/** What the page draws: { count, of, line, steps, half, note, dishes }.
 * `w.stage`, `w.offline` and `w.error` are the Outbox's (as in 142). */
export function weekReceipt(w, idFor) {
  if (!w?.dishes) return null;
  const p = planWeek(w, idFor);
  const st = stagesOf(w, { all: p.count, joins: p.joins > 0 });
  const line = !p.dishCount ? 'nothing new to add, every dish is already on your list'
    : `on your list, from ${plural(p.dishCount, 'dish', 'dishes')}`;
  return { count: p.count, of: p.count, line, ...st, plan: p, dishes: p.dishes, canUndo: p.items.length > 0 };
}

/** The next batch count when he taps the chip: 1 → 2 → 3 → 1. */
export const nextBatches = (n, max = MAX_BATCHES) => (n >= max ? 1 : n + 1);

/** The rotation's dishes at the numbers the week needs: a dish already covered is
 * left out, one bought whole is bought that many times, and a recipe that does
 * not say how many it makes stays at one. */
export function dishesForNeeds(dishes = [], needs = []) {
  return needs.filter((n) => n.short > 0).flatMap((n) => {
    const d = dishes.find((x) => x.id === n.recipeId);
    if (!d) return [];
    const batches = n.style === 'buy' ? n.short : n.style === 'cook' ? n.batches || 1 : n.makes ? Math.ceil(n.short / n.makes) : 1;
    return [{ ...d, batches: Math.max(1, Math.min(14, batches)) }];
  });
}
