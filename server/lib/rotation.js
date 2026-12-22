import matter from 'gray-matter';
import { createVaultStateFile, createWriteLock } from './vaultStateFile.js';
import { getPortions, adjustPortions } from './portions.js';
import { mealsByRecipe } from './batchCook.js';
import { localDateISO } from './localDate.js';
import { todayKind } from './todayKind.js';
import { offSlots } from '../../src/mealDay.js';

// THE DAILY ROTATION — v2 (7 Sep 2026, his Fuel brief).
//
// v1 held ONE recipe per slot and one "consumed" flag per slot. He asked for
// the shape his days actually have: several OPTIONS in a slot he can flick
// between (breakfast changes, the plan should not have to), several dishes
// in one slot each ticked on its own (four snacks loaded, three eaten),
// extra meals beyond the fixed four, and a count of cooked portions that
// falls as he ticks.
//
// The model that covers all of it without a mode switch:
//   - a slot holds a LIST of options;
//   - one option is IN FOCUS — that is the day's PLAN for the slot, what the
//     card shows big and what `totals` counts;
//   - ANY option can be ticked EATEN — `consumedTotals` counts every ticked
//     one, so a four-snack day and a one-breakfast day both add up right.
//
// SHARED-FORMAT DISCIPLINE. Nine readers depend on the resolved shape, so it
// is a strict superset of v1's: `slots[key]` is still the focused dish (with
// `consumed` = that dish eaten), `totals` / `consumedTotals` still exist.
// New: `options[key]`, `order`, `labels`, `custom`, and per-dish
// `portionsLeft`. The frontmatter migrates v1 on read and writes v2 on the
// next write; nothing is lost.

const ROTATION_REL_PATH = 'Wiki/Health/Daily Rotation.md';
// 12 Oct 2026 (his ask): the fixed slots are a pre-workout and Meal 1, 2, 3;
// anything beyond is a "+" meal or snack he adds. The KEYS breakfast / lunch /
// dinner stay as they were (food-log rows, voice and the inbox all store them),
// only the labels changed. A legacy snack / extra slot that holds anything
// becomes an added meal under its old key, so nothing he planned is lost.
export const SLOTS = ['preworkout', 'breakfast', 'lunch', 'dinner'];
const SLOT_LABELS = { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', dinner: 'Meal 3' };
const LEGACY_SLOT_LABELS = { snack: 'Snack', extra: 'Extra Meal' };
const MAX_CUSTOM = 12;

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const arr = (v) => (Array.isArray(v) ? v.filter(Boolean).map(String) : v ? [String(v)] : []);

// "eaten" and the variant overrides are scoped to today only — a mark from a
// previous day is stale and reads as clear without a reset job.
const effectiveEaten = (state) => (state.eatenDate === today() ? (state.eaten || {}) : {});
const effectiveOverrides = (state) => (state.overrideDate === today() ? (state.overrides || {}) : {});

export function slotKeys(state) {
  return [...SLOTS, ...(state.custom || []).map((c) => c.key)];
}
export function slotLabel(state, key) {
  return SLOT_LABELS[key] || (state.custom || []).find((c) => c.key === key)?.label || key;
}

// v1 → v2 in memory. v1: slots {key: id}, consumed {key: bool}, overrides
// {key: altId}. v2: slots {key: [ids]}, focus {key: id}, eaten {key: [ids]},
// overrides {key: {id: altId}}, custom [{key,label}].
function normalise(data) {
  const slots = {};
  for (const [k, v] of Object.entries(data.slots || {})) {
    const ids = arr(v);
    if (ids.length) slots[k] = [...new Set(ids)];
  }
  const focus = {};
  for (const [k, ids] of Object.entries(slots)) {
    const f = data.focus?.[k];
    focus[k] = f && ids.includes(f) ? f : ids[0];
  }
  const eaten = {};
  const eatenDate = data.eatenDate || data.consumedDate || null;
  if (data.eaten) {
    for (const [k, v] of Object.entries(data.eaten)) { const ids = arr(v); if (ids.length) eaten[k] = ids; }
  } else if (data.consumed) {
    for (const [k, on] of Object.entries(data.consumed)) if (on && slots[k]?.[0]) eaten[k] = [slots[k][0]];
  }
  const overrides = {};
  for (const [k, v] of Object.entries(data.overrides || {})) {
    if (v && typeof v === 'object') overrides[k] = { ...v };
    else if (typeof v === 'string' && slots[k]?.[0]) overrides[k] = { [focus[k] || slots[k][0]]: v };
  }
  const custom = Array.isArray(data.custom)
    ? data.custom.filter((c) => c && c.key && !SLOTS.includes(c.key)).map((c) => ({ key: String(c.key), label: String(c.label || c.key).slice(0, 40) })).slice(0, MAX_CUSTOM)
    : [];
  for (const [k, label] of Object.entries(LEGACY_SLOT_LABELS)) {
    if ((slots[k] || eaten[k]) && !custom.some((c) => c.key === k)) custom.unshift({ key: k, label });
  }
  const shapes = cleanShapes(data.shapes);
  return { version: 2, slots, focus, eaten, eatenDate, overrides, overrideDate: data.overrideDate || null, custom, ...(shapes ? { shapes } : {}) };
}

// MEALS THAT FOLLOW THE TRAINING (22 Dec 2026). A training day and a rest day
// can hold different meals at the same calories (he turned down calorie
// cycling). `shapes` is only what differs: for each kind of day, the slots left
// out and the dishes that stand in. Absent on every file he has today, and
// absent again when the last difference is undone.
export const DAY_KINDS = ['training', 'rest'];
// Fuel draws it (mockup 147, 23 Dec 2026): a meal with no place today is folded
// to its edge, so the total and the page agree. While it could not, this was off:
// a total that quietly leaves out a meal still on the page cannot be checked.
export const DAY_KINDS_SHOWN = true;
function cleanShapes(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const kind of DAY_KINDS) {
    const r = raw[kind];
    if (!r || typeof r !== 'object') continue;
    const skip = arr(r.skip); const keep = arr(r.keep);
    const focus = Object.fromEntries(Object.entries(r.focus || {}).filter(([, v]) => typeof v === 'string' && v));
    if (skip.length || keep.length || Object.keys(focus).length) out[kind] = { ...(skip.length ? { skip } : {}), ...(keep.length ? { keep } : {}), ...(Object.keys(focus).length ? { focus } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

function bodyFor(state, recipesById) {
  const lines = slotKeys(state).map((k) => {
    const ids = state.slots[k] || [];
    if (!ids.length) return `- **${slotLabel(state, k)}:** _none selected_`;
    const eaten = new Set(effectiveEaten(state)[k] || []);
    const parts = ids.map((id) => {
      const r = recipesById.get(id);
      const name = r ? r.name : `(missing ${id})`;
      return `${id === state.focus[k] ? '★ ' : ''}${name}${eaten.has(id) ? ' ✓' : ''}`;
    });
    return `- **${slotLabel(state, k)}:** ${parts.join(' · ')}`;
  });
  // what he left out on one kind of day, said in words where he reads his vault
  const left = DAY_KINDS.map((kind) => {
    const skip = (state.shapes?.[kind]?.skip || []).map((k) => slotLabel(state, k));
    return skip.length ? `On ${kind} days: without ${skip.join(' and ')}.` : null;
  }).filter(Boolean);
  return `# Daily Rotation\n\nCurrent meal selections, managed via Nova OS. Edit here or in Nova → Fuel. ★ = the option in focus (today's plan), ✓ = eaten today.\n\n${lines.join('\n')}\n${left.length ? `\n${left.join(' ')}\n` : ''}`;
}

// A POT HE WEIGHED IS TRUER THAN THE RECIPE'S PAGE (22 Dec 2026). While a dish
// has an open batch (lib/batchCook.js), a meal of it is a meal of that pot: its
// weight, its macros, and the fridge count is the pot's meals plus anything he
// counted by hand before it. `batch` rides on the dish so the log can say which
// pot it came out of. The batch is of one version of the recipe, and only that.
function dishFor(state, recipesById, key, id, portions, batches = {}, focusId = state.focus[key]) {
  const r0 = recipesById.get(id);
  if (!r0) return null;
  const altId = effectiveOverrides(state)[key]?.[id] || null;
  const alt = altId ? (r0.alternates || []).find((a) => a.id === altId) : null;
  const b = batches[id] && (batches[id].altId || null) === (alt?.id || null) ? batches[id] : null;
  const macros = b ? b.macros : alt && alt.macros ? alt.macros : r0.macros;
  const eaten = (effectiveEaten(state)[key] || []).includes(id);
  const counted = portions && Object.prototype.hasOwnProperty.call(portions, id) ? portions[id] : null;
  const left = b ? (counted || 0) + b.meals : counted;
  return {
    // macros null only for a recipe whose numbers are not set yet: totals
    // skip it, and `macrosPending` lets a reader say so instead of a 0
    id, name: r0.name, macros: macros || null, ...(macros ? {} : { macrosPending: true }), eaten, consumed: eaten,
    focus: focusId === id,
    variant: alt ? alt.label : null, variantId: alt ? alt.id : null,
    // cooked portions left — null when he has never counted this dish
    portionsLeft: left, out: left === 0,
    ...(b ? { batch: { id: b.batchId, grams: b.mealG, cookedOn: localDateISO(new Date(b.cookedAt)) } } : {}),
  };
}

function resolve(state, recipesById, portions, batches = {}, day = null) {
  const slots = {};
  const options = {};
  const totals = { p: 0, c: 0, f: 0, kcal: 0 };
  const consumedTotals = { p: 0, c: 0, f: 0, kcal: 0 };
  const add = (t, m) => { if (!m) return; t.p += m.p || 0; t.c += m.c || 0; t.f += m.f || 0; t.kcal += m.kcal || 0; };
  const labels = {};
  // the meals today's plan rests on that have no numbers: `totals` is short by them
  const uncounted = [];
  // which meals have no place today (src/mealDay.js): `totals` is today's plan
  const allLabels = Object.fromEntries(slotKeys(state).map((k) => [k, slotLabel(state, k)]));
  const offToday = new Set(offSlots(day?.kind || null, { order: slotKeys(state), labels: allLabels, shapes: state.shapes }));
  const offNow = [];
  for (const k of slotKeys(state)) {
    labels[k] = slotLabel(state, k);
    // the dish this slot holds TODAY: his choice for this kind of day, if he made one
    const own = day?.kind ? state.shapes?.[day.kind]?.focus?.[k] : null;
    const focusId = own && (state.slots[k] || []).includes(own) ? own : state.focus[k];
    const dishes = (state.slots[k] || []).map((id) => dishFor(state, recipesById, k, id, portions, batches, focusId)).filter(Boolean);
    options[k] = dishes;
    const focused = dishes.find((d) => d.focus) || dishes[0] || null;
    // left out today, unless he had it anyway: then it is part of the day
    const off = offToday.has(k) && !dishes.some((d) => d.eaten);
    slots[k] = focused ? { ...focused, options: dishes, optionCount: dishes.length, eatenCount: dishes.filter((d) => d.eaten).length, ...(off ? { off: true } : {}) } : null;
    if (off) offNow.push(k);
    if (focused && !off) add(totals, focused.macros);
    if (focused && !off && !focused.macros) uncounted.push(focused.name);
    for (const d of dishes) if (d.eaten) add(consumedTotals, d.macros);
  }
  // `portions` rides along so a counted dish that is NOT in today's rotation still shows its fridge count on its recipe
  return { version: 2, slots, options, order: slotKeys(state), labels, custom: state.custom || [], totals, uncounted, consumedTotals, portions: portions || {}, ...(state.shapes ? { shapes: state.shapes } : {}), ...(day ? { today: { ...day, off: offNow } } : {}) };
}

const stateFile = createVaultStateFile({
  relPath: ROTATION_REL_PATH,
  parse: (raw) => normalise(matter(raw).data || {}),
  empty: () => normalise({}),
});
const getState = (vaultPath) => stateFile.load(vaultPath);
const withWriteLock = createWriteLock();

export async function loadRotation(vaultPath, recipes) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  const [state, portions, batches, day] = await Promise.all([getState(vaultPath), getPortions(vaultPath).catch(() => ({})), mealsByRecipe(vaultPath).catch(() => ({})), todayKind(vaultPath)]);
  return resolve(state, recipesById, portions, batches, day);
}

async function persist(vaultPath, recipesById, state) {
  const clean = { ...state, version: 2 };
  const frontmatter = { type: 'rotation', updated: today(), ...clean };
  const content = matter.stringify(bodyFor(clean, recipesById), frontmatter);
  await stateFile.write(vaultPath, content, clean);
  const [portions, batches, day] = await Promise.all([getPortions(vaultPath).catch(() => ({})), mealsByRecipe(vaultPath).catch(() => ({})), todayKind(vaultPath)]);
  return resolve(clean, recipesById, portions, batches, day);
}

function requireSlot(state, slot) {
  if (!slotKeys(state).includes(slot)) throw new Error('invalid slot');
}
function requireRecipe(recipesById, recipeId) {
  if (!recipesById.has(recipeId)) throw new Error('unknown recipe id');
}
// A recipe filed with its macros NOT SET (29 Sep 2026, recipes.js
// PENDING_MACROS_LINE) may join the rotation (mockup 146 frame 3, 22 Dec 2026:
// "add the meal directly into my rotation if I choose"). It is a choice about
// what to cook, and needs no numbers. `totals` skips it and `uncounted` names
// it, so no reader can pass a short total off as the whole plan. EATING it is
// still refused plainly: that would log a meal with no numbers.
export const PENDING_REFUSAL = 'Add its macros first, so the meal you log has numbers';
function requireCountable(recipesById, recipeId) {
  const r = recipesById.get(recipeId);
  if (r && !r.macros) throw new Error(`${r.name}: ${PENDING_REFUSAL}`);
}

/** ", not counting X (its macros are not set)", or '' when the total is whole. */
export function uncountedNote(rotation) {
  const u = rotation?.uncounted || [];
  if (!u.length) return '';
  return `, not counting ${u.length > 1 ? `${u.slice(0, -1).join(', ')} and ${u.at(-1)} (their` : `${u[0]} (its`} macros are not set)`;
}

// ---- options -----------------------------------------------------------

export async function addSlotOption(vaultPath, recipes, slot, recipeId) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  requireRecipe(recipesById, recipeId);
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    const ids = state.slots[slot] || [];
    if (!ids.includes(recipeId)) state.slots = { ...state.slots, [slot]: [...ids, recipeId] };
    if (!state.focus[slot]) state.focus = { ...state.focus, [slot]: recipeId };
    return persist(vaultPath, recipesById, state);
  });
}

export async function removeSlotOption(vaultPath, recipes, slot, recipeId) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    const ids = (state.slots[slot] || []).filter((id) => id !== recipeId);
    const slots = { ...state.slots };
    if (ids.length) slots[slot] = ids; else delete slots[slot];
    const focus = { ...state.focus };
    if (focus[slot] === recipeId) { if (ids.length) focus[slot] = ids[0]; else delete focus[slot]; }
    const eaten = { ...effectiveEaten(state) };
    if (eaten[slot]) { eaten[slot] = eaten[slot].filter((id) => id !== recipeId); if (!eaten[slot].length) delete eaten[slot]; }
    const overrides = { ...effectiveOverrides(state) };
    if (overrides[slot]) { const o = { ...overrides[slot] }; delete o[recipeId]; if (Object.keys(o).length) overrides[slot] = o; else delete overrides[slot]; }
    return persist(vaultPath, recipesById, { ...state, slots, focus, eaten, eatenDate: today(), overrides, overrideDate: today() });
  });
}

export async function setSlotFocus(vaultPath, recipes, slot, recipeId) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  const kind = (await todayKind(vaultPath))?.kind || null;
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    if (!(state.slots[slot] || []).includes(recipeId)) throw new Error('that recipe is not one of the options in this slot');
    // a slot with its own dish for this kind of day is flicked for that kind:
    // the other kind keeps what he chose for it, and the tap does something today
    if (kind && state.shapes?.[kind]?.focus?.[slot]) {
      const shapes = JSON.parse(JSON.stringify(state.shapes));
      shapes[kind].focus[slot] = recipeId;
      return persist(vaultPath, recipesById, { ...state, shapes });
    }
    return persist(vaultPath, recipesById, { ...state, focus: { ...state.focus, [slot]: recipeId } });
  });
}

// v1 compat: SET the slot. Null clears every option; an id becomes an option
// (if it was not one) and takes focus. Nothing else in the slot is touched —
// the verb "make lunch works burger" should never wipe his other options.
export async function setRotationSlot(vaultPath, recipes, slot, recipeId) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  if (recipeId) requireRecipe(recipesById, recipeId);
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    if (!recipeId) {
      const slots = { ...state.slots }; delete slots[slot];
      const focus = { ...state.focus }; delete focus[slot];
      const eaten = { ...effectiveEaten(state) }; delete eaten[slot];
      const overrides = { ...effectiveOverrides(state) }; delete overrides[slot];
      return persist(vaultPath, recipesById, { ...state, slots, focus, eaten, eatenDate: today(), overrides, overrideDate: today() });
    }
    const ids = state.slots[slot] || [];
    const slots = { ...state.slots, [slot]: ids.includes(recipeId) ? ids : [...ids, recipeId] };
    return persist(vaultPath, recipesById, { ...state, slots, focus: { ...state.focus, [slot]: recipeId } });
  });
}

// ---- Coach and Chef's changes --------------------------------------------

/**
 * Apply a meal card he said yes to: each change makes a dish a slot's plan
 * (adding it as an option when it is not one) or leaves the slot out, for every
 * day or one kind of day. Returns what each touched slot held, so Undo puts back
 * exactly that and nothing else.
 * @param {{slot:string, op:'focus'|'skip', recipeId?:string, days?:'every'|'training'|'rest'}[]} changes
 */
export async function applyMealChanges(vaultPath, recipes, changes) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  if (!Array.isArray(changes) || !changes.length) throw new Error('there is no meal change on that card');
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    const slots = { ...state.slots };
    const focus = { ...state.focus };
    const shapes = JSON.parse(JSON.stringify(state.shapes || {}));
    const shape = (kind) => { shapes[kind] = shapes[kind] || {}; return shapes[kind]; };
    const touched = [...new Set(changes.map((c) => c.slot))];
    const prior = { slots: Object.fromEntries(touched.map((k) => [k, state.slots[k] || null])), focus: Object.fromEntries(touched.map((k) => [k, state.focus[k] || null])), shapes: state.shapes || null };
    for (const c of changes) {
      requireSlot(state, c.slot);
      const kinds = DAY_KINDS.includes(c.days) ? [c.days] : DAY_KINDS;
      if (c.op === 'skip') {
        for (const k of kinds) { const s = shape(k); s.skip = [...new Set([...(s.skip || []), c.slot])]; s.keep = (s.keep || []).filter((x) => x !== c.slot); }
        continue;
      }
      requireRecipe(recipesById, c.recipeId);
      const ids = slots[c.slot] || [];
      if (!ids.includes(c.recipeId)) slots[c.slot] = [...ids, c.recipeId];
      for (const k of kinds) {
        // naming a dish for a day puts the slot back on that day
        if (shapes[k]?.skip) shapes[k].skip = shapes[k].skip.filter((x) => x !== c.slot);
        if (kinds.length === 1) shape(k).focus = { ...(shapes[k].focus || {}), [c.slot]: c.recipeId };
        else if (shapes[k]?.focus) delete shapes[k].focus[c.slot];
      }
      if (kinds.length > 1) focus[c.slot] = c.recipeId;
      else if (!focus[c.slot]) focus[c.slot] = c.recipeId;
    }
    const next = { ...state, slots, focus };
    const clean = cleanShapes(shapes);
    if (clean) next.shapes = clean; else delete next.shapes;
    return { rotation: await persist(vaultPath, recipesById, next), prior };
  });
}

/** Undo for applyMealChanges: the touched slots and the day shapes as they were. */
export async function restoreMeals(vaultPath, recipes, prior) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  if (!prior?.slots) throw new Error('there is nothing to put back');
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    const slots = { ...state.slots };
    const focus = { ...state.focus };
    for (const k of Object.keys(prior.slots)) {
      if (prior.slots[k]?.length) slots[k] = prior.slots[k]; else delete slots[k];
      if (prior.focus?.[k]) focus[k] = prior.focus[k]; else delete focus[k];
    }
    const next = { ...state, slots, focus };
    if (prior.shapes) next.shapes = prior.shapes; else delete next.shapes;
    return persist(vaultPath, recipesById, next);
  });
}

// ---- eaten -------------------------------------------------------------

// Tick one option in a slot. Ticking takes a cooked portion off the count
// when he keeps one for that dish; unticking gives it back. A dish he has
// never counted is left alone — Nova does not invent an inventory.
export async function setOptionEaten(vaultPath, recipes, slot, recipeId, flag) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    if (!(state.slots[slot] || []).includes(recipeId)) throw new Error('that recipe is not one of the options in this slot');
    const pots = await mealsByRecipe(vaultPath).catch(() => ({}));
    // a recipe whose macros were never set has numbers once he has weighed a pot of it
    if (flag && !pots[recipeId]) requireCountable(recipesById, recipeId);
    const eaten = { ...effectiveEaten(state) };
    const was = (eaten[slot] || []).includes(recipeId);
    const list = (eaten[slot] || []).filter((id) => id !== recipeId);
    if (flag) list.push(recipeId);
    if (list.length) eaten[slot] = list; else delete eaten[slot];
    // a meal from a weighed pot comes out of the pot (its log entry says so), so
    // the hand count is left alone; taking the tick back follows the entry
    const fromPot = flag ? !!pots[recipeId] : await loggedFromPot(slot, recipeId);
    if (!!flag !== was && !fromPot) {
      const portions = await getPortions(vaultPath).catch(() => ({}));
      if (Object.prototype.hasOwnProperty.call(portions, recipeId)) await adjustPortions(vaultPath, recipeId, flag ? -1 : 1).catch(() => {});
    }
    return persist(vaultPath, recipesById, { ...state, eaten, eatenDate: today() });
  });
}

async function loggedFromPot(slot, recipeId) {
  const { getToday } = await import('./foodLog.js');
  const day = await getToday().catch(() => ({ entries: [] }));
  return (day.entries || []).some((e) => e.source === 'rotation' && e.slot === slot && e.recipeId === recipeId && e.batchId);
}

// v1 compat: the focused option.
export async function setSlotConsumed(vaultPath, recipes, slot, consumedFlag) {
  const state = await getState(vaultPath);
  requireSlot(state, slot);
  const id = state.focus[slot] || state.slots[slot]?.[0];
  if (!id) throw new Error(`${slot} has no recipe in today's rotation`);
  return setOptionEaten(vaultPath, recipes, slot, id, !!consumedFlag);
}

// ---- variants ----------------------------------------------------------

// TODAY's version of an option: point it at one of its recipe's alternates
// (altId null returns to the original). The stored recipe never changes.
export async function setSlotVariant(vaultPath, recipes, slot, altId, recipeId = null) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    requireSlot(state, slot);
    const id = recipeId || state.focus[slot] || state.slots[slot]?.[0];
    const recipe = id ? recipesById.get(id) : null;
    if (!recipe) throw new Error('that slot has no recipe today');
    if (altId && !(recipe.alternates || []).some((a) => a.id === altId)) throw new Error(`"${recipe.name}" has no alternate "${altId}"`);
    const overrides = { ...effectiveOverrides(state) };
    const forSlot = { ...(overrides[slot] || {}) };
    if (altId) forSlot[id] = altId; else delete forSlot[id];
    if (Object.keys(forSlot).length) overrides[slot] = forSlot; else delete overrides[slot];
    return persist(vaultPath, recipesById, { ...state, eaten: effectiveEaten(state), eatenDate: state.eatenDate === today() ? today() : state.eatenDate, overrides, overrideDate: today() });
  });
}

// ---- extra meals -------------------------------------------------------

export async function addCustomSlot(vaultPath, recipes, label) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    const custom = [...(state.custom || [])];
    if (custom.length >= MAX_CUSTOM) throw new Error(`that is enough meals for one day (${MAX_CUSTOM} extra)`);
    let n = custom.length + 2;
    let key = `extra-${n}`;
    while (slotKeys(state).includes(key)) key = `extra-${++n}`;
    const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 40) || `Meal ${SLOTS.length + custom.length}`;
    custom.push({ key, label: clean });
    return persist(vaultPath, recipesById, { ...state, custom });
  });
}

export async function removeCustomSlot(vaultPath, recipes, key) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    if (SLOTS.includes(key)) throw new Error('the standard meals stay');
    if (!(state.custom || []).some((c) => c.key === key)) throw new Error('no such meal');
    const slots = { ...state.slots }; delete slots[key];
    const focus = { ...state.focus }; delete focus[key];
    const eaten = { ...effectiveEaten(state) }; delete eaten[key];
    const overrides = { ...effectiveOverrides(state) }; delete overrides[key];
    return persist(vaultPath, recipesById, { ...state, slots, focus, eaten, eatenDate: today(), overrides, overrideDate: today(), custom: state.custom.filter((c) => c.key !== key) });
  });
}

export async function renameCustomSlot(vaultPath, recipes, key, label) {
  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  return withWriteLock(async () => {
    const state = await getState(vaultPath);
    const clean = String(label || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!clean) throw new Error('a meal needs a name');
    if (!(state.custom || []).some((c) => c.key === key)) throw new Error('no such meal');
    return persist(vaultPath, recipesById, { ...state, custom: state.custom.map((c) => (c.key === key ? { ...c, label: clean } : c)) });
  });
}
