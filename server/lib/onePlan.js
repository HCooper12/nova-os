// ONE PLAN: the table Chef and Coach both work from (22 Dec 2026).
//
// His words: Chef "should be working alongside coach closely just like if it
// was one person being the coach for overall training and health", and they
// should communicate "as frequently as required to maximise my results". Two
// agents that each hold half the numbers cannot do that, however often they
// talk. So there is one read, computed by code: the week's sessions, the meals
// each kind of day holds, the dinner he really eats, his targets, his weight
// trend and his fridge. Coach, Chef and Nova are handed the same text.
//
// PURE FIRST. `composeOnePlan` gets every record handed in and computes every
// number here; the loader at the foot reads the records. No model.
//
// WHY IT EXISTS: the meal plan came close to the whole day's target with dinner
// still empty, and most days he eats a dinner that is not in the plan. Nothing in
// Nova added those two together. design/CHEF-AND-COACH.md has the evidence
// behind each rule and its rank.
//
// HONESTY. A break in the log leaves the food side unjudged (never a zero); his
// usual dinner is labelled an estimate and says how many meals it rests on; a
// fridge count untouched for days is asked about, never used; a dish with no
// macros makes the day unjudged. Same calories every day: his call of 7 Nov
// was no calorie cycling, so a rest day changes the meals, never the target.

import { WEEK_DAYS } from '../../src/rotationRule.js';
import { servingsOf } from '../../src/recipeScale.js';
import { slotRole, offSlots, dishOn } from '../../src/mealDay.js';
import { addDays, estMinutes } from './trainProgram.js';

export const OVER_OK = 75; // kcal past the target that still counts as on it
export const UNDER_OK = { cut: 300, maintain: 250, gain: 150 }; // how far below is still fine, by phase
export const PROTEIN_OK = 5; // grams under the floor that still count as the floor
export const BIG_MEAL_KCAL = 350; // an unplanned entry this size is a meal, not a snack
export const MIN_BIG_MEALS = 8; // fewer than this and his usual dinner is not known
export const OPEN_MEAL_DAYS = 60;
export const FRIDGE_FRESH_DAYS = 5; // a count nobody has touched for longer is asked about
export const FREEZER_FRESH_DAYS = 90; // frozen, or a pot he weighed and was told to freeze (src/batchMath.js)
export const PASSED_DAYS = 28; // his no to a meal change holds this long, for the card and for both agents
export const FULL_DAY_MIN = 5; // fully logged days needed before protein is judged
export const FAST_KG_PER_WEEK = 1.0; // his line, 7 Nov (fuelChecks.js holds the twin)
export const MUSCLE_SAFE_PCT = 0.7; // % of bodyweight a week that kept muscle in Garthe 2011
const WINDOW_NODES = 200_000; // the meal search stops here; far above any real rotation

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT = { monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun' };
const ACTIVE_REST = 'active-rest';
const r0 = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const fmt = (n) => r0(n).toLocaleString('en-AU');
const noon = (iso) => new Date(`${iso}T12:00:00`);
const dayGap = (a, b) => Math.round((noon(b) - noon(a)) / 86_400_000);
const weekdayOf = (iso) => ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][noon(iso).getDay()];
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const dayWords = (iso) => { const [, m, d] = String(iso).slice(0, 10).split('-').map(Number); return m && d ? `${d} ${MON[m - 1]}` : String(iso); };
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/* ---------------------------------------------------------------- the week -- */

// what a slot is for, and which meals a kind of day leaves out: one rule with
// the rotation and the Fuel page (src/mealDay.js)
export { slotRole };

/**
 * The kind of each day from `today` on: training when a session is logged, a
 * make-up is planned for it, or its weekday holds a routine; else rest. A
 * logged session always wins, because what he did beats what was scheduled.
 */
export function dayKinds({ today, start = today, days = 7, schedule = {}, routines = [], sessions = [], makeups = [], dayPlans = [] }) {
  const byId = new Map(routines.map((r) => [r.id, r]));
  const setsOf = (r) => (r?.exercises || []).reduce((n, e) => n + (Number(e.targetSets) || 0), 0);
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(start, i);
    const weekday = weekdayOf(date);
    const base = { date, weekday, short: SHORT[weekday], today: date === today };
    const done = sessions.filter((s) => s?.date === date && s.finishedAt);
    if (done.length) {
      const sets = done.reduce((n, s) => n + (s.exercises || []).reduce((k, e) => k + (e.sets || []).length, 0), 0);
      return { ...base, kind: 'training', state: 'done', session: { id: done[0].routineId || null, name: done.map((s) => s.routineName).filter(Boolean).join(' and '), sets } };
    }
    const mk = makeups.find((m) => m.date === date);
    if (mk) return { ...base, kind: 'training', state: 'planned', makeup: true, session: { id: mk.routineId || null, name: mk.name, sets: mk.sets || null } };
    // a date with a plan of its own (two sessions that day, lib/extraWorkouts.js)
    // beats the weekday's template
    const dated = (dayPlans.find((p) => p?.date === date)?.routineIds || []).map((x) => byId.get(x)).filter(Boolean);
    if (dated.length) return { ...base, kind: 'training', state: 'planned', session: { id: dated[0].id, name: dated.map((x) => x.name).join(' and '), sets: dated.reduce((n, x) => n + setsOf(x), 0), minutes: estMinutes(dated.reduce((n, x) => n + (x.exercises || []).length, 0)) } };
    const id = schedule?.[weekday];
    const r = id && id !== ACTIVE_REST ? byId.get(id) : null;
    if (r) return { ...base, kind: 'training', state: 'planned', session: { id: r.id, name: r.name, sets: setsOf(r), minutes: estMinutes((r.exercises || []).length) } };
    return { ...base, kind: 'rest', state: 'rest', activeRest: id === ACTIVE_REST, session: null };
  });
}

/* --------------------------------------------------------- the meal he adds -- */

/**
 * The big meal that is not in the plan, as he really eats it: the median of his
 * unplanned entries of BIG_MEAL_KCAL or more. For most of his record it is the
 * home dinner. Null when there are too few to call a usual.
 */
export function usualOpenMeal(days = [], { today = null, window = OPEN_MEAL_DAYS, min = MIN_BIG_MEALS } = {}) {
  const from = today ? addDays(today, -window) : null;
  const big = [];
  for (const d of days) {
    if (!d?.date || (from && d.date < from) || (today && d.date >= today)) continue;
    for (const e of d.entries || []) {
      if (e.source === 'rotation' || e.source === 'recipe' || e.batchId) continue;
      const kcal = Number(e.macros?.kcal) || 0;
      if (kcal >= BIG_MEAL_KCAL) big.push({ date: d.date, kcal, p: Number(e.macros?.p) || 0 });
    }
  }
  if (big.length < min) return null;
  return { kcal: r0(median(big.map((b) => b.kcal))), p: r0(median(big.map((b) => b.p))), meals: big.length, days: window };
}

/* ------------------------------------------------------------- a day's food -- */

const zero = () => ({ p: 0, c: 0, f: 0, kcal: 0 });
const addTo = (t, m, k = 1) => { t.p += k * (m?.p || 0); t.c += k * (m?.c || 0); t.f += k * (m?.f || 0); t.kcal += k * (m?.kcal || 0); return t; };

/**
 * What one kind of day holds, from his rotation: each slot planned, off (a
 * workout meal with no workout), open (Meal 1, 2 or 3 with nothing in it) or
 * empty. A saved shape (rotation.shapes) says what he chose for that kind of
 * day; without one the only difference is the workout meals.
 */
export function dayShape(kind, rotation) {
  const off = new Set(offSlots(kind, rotation || {}));
  const slots = (rotation?.order || []).map((key) => {
    const label = rotation.labels?.[key] || key;
    const role = slotRole(key, label);
    const dishes = rotation.options?.[key] || [];
    const chosen = dishOn(kind, key, dishes, rotation?.shapes);
    const state = off.has(key) ? 'off' : chosen ? 'planned' : role === 'meal' ? 'open' : 'empty';
    return { key, label, role, state, dish: chosen ? { id: chosen.id, name: chosen.name, macros: chosen.macros || null } : null, options: dishes };
  });
  return { kind, slots };
}

// The day added up. ONE open meal is his usual unplanned one (the home dinner on
// most of his record), so it stands in at that size. Two or more open meals is a
// plan with holes in it, and no estimate makes that a day that can be judged.
export function totalShape(shape, open) {
  const totals = zero();
  const unjudged = [];
  for (const s of shape.slots) {
    if (s.state === 'planned') { if (s.dish.macros) addTo(totals, s.dish.macros); else unjudged.push(s.dish.name); }
  }
  const openMeals = shape.slots.filter((s) => s.state === 'open').map((s) => s.label);
  const whole = openMeals.length > 1 || (openMeals.length === 1 && !open) ? null
    : { kcal: totals.kcal + openMeals.length * (open?.kcal || 0), p: totals.p + openMeals.length * (open?.p || 0) };
  return {
    planned: { p: r0(totals.p), c: r0(totals.c), f: r0(totals.f), kcal: r0(totals.kcal) },
    openMeals,
    whole: whole ? { kcal: r0(whole.kcal), p: r0(whole.p) } : null,
    unjudged,
  };
}

/** Does a day's food meet the numbers? 'unjudged' when something in it has none. */
export function judgeDay(total, { kcal, protein } = {}, phase = 'cut') {
  const why = !(kcal > 0) ? 'no calorie target is set'
    : total.unjudged.length ? `${listWords(total.unjudged)} ${total.unjudged.length === 1 ? 'has' : 'have'} no macros`
      : total.openMeals.length > 1 ? `${listWords(total.openMeals)} have nothing planned`
        : !total.whole ? `${total.openMeals[0]} is open and too few meals are logged to know your usual one` : null;
  if (why) return { state: 'unjudged', over: 0, under: 0, proteinShort: 0, why };
  const over = Math.max(0, r0(total.whole.kcal - kcal));
  const under = Math.max(0, r0(kcal - total.whole.kcal));
  const proteinShort = protein > 0 ? Math.max(0, r0(protein - total.whole.p)) : 0;
  const state = over > OVER_OK ? 'over' : proteinShort > PROTEIN_OK ? 'protein' : under > (UNDER_OK[phase] ?? UNDER_OK.maintain) ? 'under' : 'fits';
  return { state, over, under, proteinShort, why: null };
}

/* -------------------------------------------------------------- making it fit -- */

// how much a change costs him: another option he already chose for the slot is
// a flick; leaving out an extra costs more; leaving out a workout meal on a
// training day costs most. Meals 1 to 3 are never dropped.
const COST = { flick: 1, dropExtra: 2, dropWorkout: 3, bank: 4 };

/**
 * The fewest changes to `shape` that bring the day inside his numbers, from
 * dishes he already has as options. `agreed` (slot → dish id or null for left
 * out) makes a change already chosen for the other kind of day free, so both
 * kinds of day settle on the same dish where they can. Null when nothing
 * helps by at least half the gap: a change that barely moves the number is
 * noise wearing a suggestion.
 */
export function fitDay(shape, { open, targets, phase = 'cut', agreed = null, bank = [], refused = () => false } = {}) {
  const now = totalShape(shape, open);
  const verdict = judgeDay(now, targets, phase);
  if (verdict.state === 'unjudged' || verdict.state === 'fits') return null;
  const openKcal = now.whole.kcal - now.planned.kcal;
  const openP = now.whole.p - now.planned.p;
  const active = shape.slots.filter((s) => s.state === 'planned');
  const choicesOf = (s, extra = []) => {
    const own = s.options.filter((d) => d.macros && !refused(d.name)).map((d) => ({ id: d.id, name: d.name, macros: d.macros, cost: d.id === s.dish.id ? 0 : COST.flick }));
    if (!own.some((c) => c.cost === 0)) own.unshift({ id: s.dish.id, name: s.dish.name, macros: s.dish.macros, cost: 0 });
    const drop = s.role === 'meal' ? [] : [{ id: null, name: null, macros: zero(), cost: s.role === 'extra' ? COST.dropExtra : COST.dropWorkout }];
    const all = [...own, ...extra, ...drop];
    return all.map((c) => (agreed && s.key in agreed && agreed[s.key] === c.id ? { ...c, cost: 0 } : c));
  };
  const under = UNDER_OK[phase] ?? UNDER_OK.maintain;
  const floor = Number(targets.protein) || 0;
  // how far outside the numbers a day is: nothing inside them
  const miss = (kcal, p) => Math.max(0, kcal - targets.kcal - OVER_OK) + Math.max(0, targets.kcal - under - kcal) + 8 * Math.max(0, floor - PROTEIN_OK - p);
  const start = miss(now.whole.kcal, now.whole.p);

  const search = (lists) => {
    let best = null;
    let nodes = 0;
    const walk = (i, kcal, p, cost, picks) => {
      if (nodes++ > WINDOW_NODES) return;
      if (best && best.miss === 0 && cost > best.cost) return;
      if (i === lists.length) {
        const m = miss(kcal, p);
        const near = Math.abs(targets.kcal - kcal);
        if (!best || m < best.miss || (m === best.miss && (cost < best.cost || (cost === best.cost && near < best.near)))) best = { miss: m, cost, near, kcal, p, picks: [...picks] };
        return;
      }
      for (const c of lists[i]) { picks.push(c); walk(i + 1, kcal + (c.macros.kcal || 0), p + (c.macros.p || 0), cost + c.cost, picks); picks.pop(); }
    };
    walk(0, openKcal, openP, 0, []);
    return best;
  };

  let best = search(active.map((s) => choicesOf(s)));
  // his own options could not do it: one dish from his collection, in one meal
  if ((!best || best.miss > 0) && bank.length) {
    for (const [i, s] of active.entries()) {
      if (s.role !== 'meal') continue;
      const extra = bank.filter((d) => d.macros && !s.options.some((o) => o.id === d.id) && !refused(d.name)).map((d) => ({ id: d.id, name: d.name, macros: d.macros, cost: COST.bank, fromBank: true }));
      const tried = search(active.map((x, j) => choicesOf(x, i === j ? extra : [])));
      if (tried && (!best || tried.miss < best.miss || (tried.miss === best.miss && tried.cost < best.cost))) best = tried;
    }
  }
  if (!best || best.miss > start / 2) return null;
  const changes = active.map((s, i) => {
    const c = best.picks[i];
    if (c.id === s.dish.id) return null;
    return c.id
      ? { slot: s.key, slotLabel: s.label, op: 'focus', recipeId: c.id, name: c.name, was: s.dish.name, ...(c.fromBank ? { fromBank: true } : {}) }
      : { slot: s.key, slotLabel: s.label, op: 'skip', recipeId: null, name: null, was: s.dish.name };
  }).filter(Boolean);
  if (!changes.length) return null;
  return { changes, whole: { kcal: r0(best.kcal), p: r0(best.p) }, closes: best.miss === 0 };
}

// The two days' fixes as one list: a change both kinds of day want is said
// once, for every day.
export function mergeFixes(training, rest) {
  const same = (a, b) => a.slot === b.slot && a.op === b.op && a.recipeId === b.recipeId;
  const t = training?.changes || [];
  const r = rest?.changes || [];
  const both = t.filter((c) => r.some((x) => same(x, c))).map((c) => ({ ...c, days: 'every' }));
  const only = (list, other, days) => list.filter((c) => !other.some((x) => same(x, c))).map((c) => ({ ...c, days }));
  return [...both, ...only(t, r, 'training'), ...only(r, t, 'rest')];
}

export function changeWords(c) {
  const when = c.days === 'training' ? ' on training days' : c.days === 'rest' ? ' on rest days' : '';
  return c.op === 'skip' ? `leave out ${c.slotLabel} (${c.was})${when}` : `make ${c.slotLabel} ${c.name} instead of ${c.was}${when}`;
}

/**
 * What a meal change does to both kinds of day, before he says yes: the whole
 * day, dinner counted, from and to. Pure; `recipes` supplies a dish that is not
 * an option yet. Null for a kind of day that cannot be judged.
 */
export function effectOf(plan, changes, recipes = []) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const out = {};
  for (const kind of ['training', 'rest']) {
    const before = plan.shapes[kind];
    const slots = before.slots.map((s) => {
      const c = [...changes].reverse().find((x) => x.slot === s.key && (x.days === kind || !['training', 'rest'].includes(x.days)));
      if (!c || (s.state === 'off' && c.op === 'focus' && c.days !== kind)) return s;
      if (c.op === 'skip') return s.state === 'planned' ? { ...s, state: 'off' } : s;
      const d = s.options.find((o) => o.id === c.recipeId) || byId.get(c.recipeId);
      return d ? { ...s, state: 'planned', dish: { id: d.id, name: d.name, macros: d.macros || null } } : s;
    });
    const after = totalShape({ kind, slots }, plan.open);
    const verdict = judgeDay(after, plan.targets, plan.phase || 'maintain');
    out[kind] = { from: before.whole, to: after.whole, state: verdict.state, over: verdict.over };
  }
  return out;
}
/** "A training day goes from 2,900 kcal to 2,500, a rest day from 2,400 to 2,000, with your usual dinner counted." */
export function effectLine(effect, plan) {
  const bits = ['training', 'rest'].map((k) => {
    const e = effect[k];
    return e.from && e.to && e.from.kcal !== e.to.kcal ? `a ${k} day goes from ${fmt(e.from.kcal)} kcal to ${fmt(e.to.kcal)}` : null;
  }).filter(Boolean);
  if (!bits.length) return null;
  return `${cap(listWords(bits))}${plan.open && plan.shapes.training.openMeals.length ? ', with your usual dinner counted' : ''}.`;
}

/**
 * How many meals to split a pot into so that a day with one of them in it fits
 * his numbers: the fewest, so the biggest meal that works. `totals` is the whole
 * pot. Null when the dish is not in his plan, when the rest of the day already
 * leaves no room for a real meal, or when the day cannot be judged. Pure.
 */
export const SMALLEST_MEAL_KCAL = 350;
export function mealsThatFit(plan, recipeId, totals) {
  const kcal = Number(plan?.targets?.kcal) || 0;
  const floor = Number(plan?.targets?.protein) || 0;
  const under = UNDER_OK[plan?.phase] ?? UNDER_OK.maintain;
  const days = ['training', 'rest'].map((kind) => {
    const s = plan?.shapes?.[kind];
    const slot = s?.slots.find((x) => x.state === 'planned' && x.dish.id === recipeId);
    if (!slot || !s.whole || s.unjudged.length) return null;
    return { kind, kcal: s.whole.kcal - (slot.dish.macros?.kcal || 0), p: s.whole.p - (slot.dish.macros?.p || 0) };
  }).filter(Boolean);
  if (!days.length || !kcal || !(totals?.kcal > 0)) return null;
  for (let n = 1; n <= 60; n++) {
    const each = { kcal: totals.kcal / n, p: totals.p / n };
    if (each.kcal < SMALLEST_MEAL_KCAL) return null;
    if (days.every((d) => d.kcal + each.kcal <= kcal + OVER_OK && d.kcal + each.kcal >= kcal - under && d.p + each.p >= floor - PROTEIN_OK)) {
      return { meals: n, kcal: r0(each.kcal), p: r0(each.p), days: days.map((d) => ({ kind: d.kind, kcal: r0(d.kcal + each.kcal), p: r0(d.p + each.p) })) };
    }
  }
  return null;
}

/* ------------------------------------------------------------------- fridge -- */

/**
 * What the coming days need against what is in the fridge. A dish with no
 * ingredients is bought; one that makes three or more is cooked ahead; the rest
 * are made on the day. A count nobody has touched in FRIDGE_FRESH_DAYS is
 * `stale`: he is asked, and it covers nothing until he answers.
 */
export function cookList({ week, shapes, recipes = [], fridge = {}, made = {}, today }) {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const need = new Map();
  for (const d of week) {
    if (d.state === 'done') continue; // that day is eaten or half eaten already
    for (const s of shapes[d.kind]?.slots || []) {
      if (s.state !== 'planned') continue;
      const row = need.get(s.dish.id) || { recipeId: s.dish.id, name: s.dish.name, need: 0, dates: [] };
      row.need += 1;
      row.dates.push(d.date);
      need.set(s.dish.id, row);
    }
  }
  const out = [];
  for (const row of need.values()) {
    const r = byId.get(row.recipeId);
    // a page that does not say how many it makes is answered by the last pot of it
    const makes = r ? servingsOf(r) ?? made[r.id] ?? null : null;
    const lines = (r?.ingredients || []).filter((i) => !i.group).length;
    const style = !lines ? 'buy' : makes == null ? 'unknown' : makes >= 3 ? 'cook' : 'fresh';
    const f = fridge[row.recipeId];
    const age = f?.at && today ? dayGap(String(f.at).slice(0, 10), today) : null;
    const kept = f?.frozen || f?.pot;
    const stale = !!f && f.count > 0 && age != null && age > (kept ? FREEZER_FRESH_DAYS : FRIDGE_FRESH_DAYS);
    const have = f && !stale ? Math.max(0, Number(f.count) || 0) : 0;
    const short = Math.max(0, row.need - have);
    // whole batches, to the nearest: seven days from a pot of six is one pot and
    // one day of something else, never twelve meals
    const batches = style === 'cook' && short ? Math.max(1, Math.round(short / makes)) : style === 'fresh' && short ? r1(short / (makes || 1)) : null;
    out.push({
      ...row, style, makes, have, short, batches, ...(have && f?.frozen ? { frozen: true } : {}),
      covers: style === 'cook' && batches ? Math.min(short, batches * makes) : short,
      ...(stale ? { stale: { count: f.count, on: String(f.at).slice(0, 10) } } : {}),
      runsOut: short ? row.dates[Math.min(have, row.dates.length - 1)] : null,
    });
  }
  const rank = { cook: 0, unknown: 1, fresh: 2, buy: 3 };
  return out.sort((a, b) => rank[a.style] - rank[b.style] || b.short - a.short);
}

/* ---------------------------------------------------------- what is working -- */

/** Is his weight doing what the phase asks? Never a verdict on thin weigh-ins. */
export function paceOf({ phase, perWeekKg, kg, weighIns = 0 }) {
  if (perWeekKg == null || !(kg > 0) || !phase) return { state: 'unknown', pct: null, perWeekKg: null, weighIns };
  const pct = r1((perWeekKg / kg) * 100);
  const base = { pct, perWeekKg, weighIns };
  if (phase === 'cut') {
    if (perWeekKg <= -FAST_KG_PER_WEEK) return { ...base, state: 'fast' };
    if (pct <= -0.35) return { ...base, state: 'on-pace' };
    return { ...base, state: pct <= -0.15 ? 'slow' : 'still' };
  }
  if (phase === 'gain') return { ...base, state: pct > 0.5 ? 'fast' : pct >= 0.1 ? 'on-pace' : 'still' };
  return { ...base, state: Math.abs(pct) <= 0.25 ? 'on-pace' : 'drifting' };
}

/** His protein floor across fully logged days of the last fortnight, or why it is not judged. */
export function proteinDays({ nutrition = [], today, protein, kcal }) {
  const from = addDays(today, -14);
  const full = nutrition.filter((d) => d?.date >= from && d.date < today && Number(d.kcal) >= Math.max(1000, 0.5 * (Number(d.targetKcal) || kcal || 0)));
  if (full.length < FULL_DAY_MIN) return { judged: false, full: full.length };
  const met = full.filter((d) => (d.floorMet != null ? d.floorMet : Number(d.p) >= (protein || 0) - PROTEIN_OK)).length;
  return { judged: true, full: full.length, met, avg: r0(full.reduce((s, d) => s + (Number(d.p) || 0), 0) / full.length) };
}

// THE FINISH LINE in his words (bodyComp.js finishLine). One sentence, with the
// spread, because a body fat read by eye moves it by weeks.
export function finishWords(f) {
  if (!f) return null;
  const span = f.far ? `your ${f.far.pct} to ${f.pct}% range` : null;
  if (f.done) return `By your estimate you are at ${f.far ? f.far.pct : f.pct}% body fat, the lean end of ${span || 'the cut'}. The cut is over.`;
  if (f.reached) return `By your estimate you are inside ${span || `${f.pct}% body fat`}, so you can start building whenever you like.${f.far ? ` ${f.far.pct}% is about ${f.far.toGoKg} kg further.` : ''}`;
  const spread = f.low != null && f.high != null && f.low !== f.high ? `, and anywhere from ${f.low} to ${f.high} because your body fat was read by eye` : '';
  return `About ${f.toGoKg} kg to go to ${f.pct}% body fat, ${f.far ? `the top of ${span}` : 'where the cut ends'}: around ${plural(f.weeks, 'week')} at ${f.measured ? 'this pace' : 'the pace you chose'}${spread}.${f.far ? ` ${f.far.pct}% is ${f.far.toGoKg} kg away, around ${plural(f.far.weeks, 'week')}.` : ''}`;
}

function verdictLine({ phase, pace, perWeekSessions, gap, proteinRead, finish }) {
  const out = [];
  const rate = pace.perWeekKg == null ? null : `${Math.abs(pace.perWeekKg)} kg a week`;
  if (phase === 'cut') {
    if (pace.state === 'on-pace') out.push(`The cut is on pace: ${rate}, ${Math.abs(pace.pct)}% of your bodyweight.${Math.abs(pace.pct) >= 0.6 ? ' That is about as fast as it should go while you hold muscle.' : ''}`);
    else if (pace.state === 'fast') out.push(`The cut is fast: ${rate}. Past your 1 kg line, so watch your lifts.`);
    else if (pace.state === 'slow') out.push(`The cut is slow: ${rate}.`);
    else if (pace.state === 'still') out.push('Your weight is holding still, so the cut has stopped.');
  } else if (phase === 'gain') {
    if (pace.state === 'on-pace') out.push(`The gain is on pace: ${rate}, ${Math.abs(pace.pct)}% of your bodyweight.`);
    else if (pace.state === 'fast') out.push(`The gain is fast: ${rate}, so more of it is fat than it needs to be.`);
    else if (pace.state === 'still') out.push('Your weight is not going up, so there is nothing to build with.');
  } else if (phase === 'maintain') {
    if (pace.state === 'on-pace') out.push('Your weight is steady.');
    else if (pace.state === 'drifting') out.push(`Your weight is moving ${pace.perWeekKg > 0 ? 'up' : 'down'} ${rate} on a plan to hold it.`);
  }
  if (pace.state === 'unknown') out.push('There are too few weigh-ins to say how the weight is moving.');
  if (phase === 'cut' && finish) out.push(finishWords(finish));
  if (perWeekSessions != null) out.push(`You are training ${perWeekSessions} times a week.`);
  if (gap?.active || gap?.onBreak) out.push(`${gap.lastLog?.date ? `Nothing has been logged since ${dayWords(gap.lastLog.date)}` : 'Nothing has been logged'}, so the food side is not judged.`);
  else if (proteinRead.judged) out.push(`Protein met its floor on ${proteinRead.met} of ${proteinRead.full} full days.`);
  return out.join(' ');
}

/* ------------------------------------------------------------------ matters -- */

// The one thing that matters now, and what each of them does about it. Ranked
// by how much it moves the goal (design/CHEF-AND-COACH.md): only the first is
// put to him, because two levers pulled in one week cannot be read.
/** The change on the table, in one string: what his yes and his no are answers TO. */
export const signOf = (changes) => (changes || []).map((c) => [c.slot, c.op, c.recipeId || '', c.days || 'every'].join(':')).sort().join('|');

function mattersOf(ctx) {
  const { phase, pace, checks, shapes, fix, proteinRead, sets, steps, cook, gap, targets, open, today, finish, deficit } = ctx;
  const out = [];
  const add = (m) => out.push(m);

  const fast = (checks || []).find((f) => f.key === 'losing-too-fast');
  if (fast) {
    add({ key: 'losing-fast', rank: 1, lead: 'chef', bold: 'Eat a little more this week.', rest: fast.line,
      chef: 'Add a meal you already have, not a treat, until the rate drops under 1 kg a week.', coach: 'Hold your sets and loads where they are. Add nothing.' });
  }
  // THE HANDOVER. The cut has done its job by the numbers, so the next thing is
  // to check that with his own eyes and start building. Until he does, both of
  // them would keep him in a deficit that no longer buys anything.
  if (phase === 'cut' && finish?.reached) {
    // inside his range it is his call when; at the lean end of it, it is time
    add({ key: finish.done || !finish.far ? 'cut-done' : 'cut-range', rank: 1.5, lead: 'chef',
      bold: finish.done || !finish.far ? 'By the numbers, the cut is done.' : `You are inside your ${finish.far.pct} to ${finish.pct}% range.`,
      rest: `You are at about ${finish.now ?? finish.pct}% body fat by your estimate. Pick your photo band again before you switch, because that was read by eye.`,
      chef: `${finish.done || !finish.far ? 'If it agrees,' : 'If it agrees, say when you want to build:'} calories go up${deficit ? ` by about ${fmt(deficit + 250)} a day` : ''} and protein stays where it is.`,
      coach: 'Then the sets on your goal muscles climb toward the top of their ranges. That is when the size comes.' });
  }
  if (phase === 'cut' && pace.state === 'still' && pace.weighIns >= 4) {
    const stepsLead = steps?.target && steps.missedTwice;
    add({ key: 'not-dropping', rank: 2, lead: stepsLead ? 'coach' : 'chef',
      bold: stepsLead ? 'Get the steps back first.' : 'The deficit is not there right now.',
      rest: `Your weight has held still across ${pace.weighIns} weigh-ins.`,
      chef: stepsLead ? 'Food stays where it is, so we can see what the steps do.' : fix?.changes?.length ? `The plan runs over once dinner is counted: ${changeWords(fix.changes[0])}.` : 'Monday’s check decides whether calories come down, on the scale and the log together.',
      coach: stepsLead ? `${fmt(steps.target)} on ${steps.rule?.days || 7} of 7 days, before any food comes off.` : 'Training stays as it is. It is not the lever here.' });
  }
  if (phase === 'gain' && pace.state === 'still' && pace.weighIns >= 4) {
    add({ key: 'not-gaining', rank: 2, lead: 'chef', bold: 'You are not eating enough to grow.', rest: `Your weight has held still across ${pace.weighIns} weigh-ins.`,
      chef: 'Add about 200 kcal a day from a dish already in your plan.', coach: 'Keep adding load or reps inside your ranges. The sets are there; the food is not.' });
  }
  if (proteinRead.judged && proteinRead.met / proteinRead.full < 0.6) {
    add({ key: 'protein-days', rank: 3, lead: 'chef', metric: r0((1 - proteinRead.met / proteinRead.full) * 100),
      bold: `Protein first: ${proteinRead.met} of ${proteinRead.full} full days met ${fmt(targets.protein)} g.`,
      rest: `Your average is ${proteinRead.avg} g.`,
      chef: 'Eat the highest protein meal in your plan before anything else.', coach: phase === 'cut' ? 'In a deficit this is what keeps the muscle your sets are asking for.' : 'This is what your sets are built from.' });
  }
  if (fix?.changes?.length && !ctx.passed) {
    const t = shapes.training.verdict; const r = shapes.rest.verdict;
    const worst = Math.max(t.over, r.over);
    const kind = worst > OVER_OK ? 'over' : t.state === 'protein' || r.state === 'protein' ? 'protein' : 'under';
    const dinner = open && shapes.training.openMeals.length ? ` once your usual dinner is counted (about ${fmt(open.kcal)} kcal, from ${open.meals} logged)` : '';
    add({ key: `plan-${kind}`, rank: 4, lead: 'chef', metric: kind === 'protein' ? Math.max(t.proteinShort, r.proteinShort) : kind === 'over' ? worst : Math.max(t.under, r.under),
      // the plan as WRITTEN, never what he ate: most of what is over he may not be eating
      bold: kind === 'over' ? `As written, your meals come to more than your target${dinner}.` : kind === 'protein' ? `As written, your meals fall short of ${fmt(targets.protein)} g of protein${dinner}.` : `As written, your meals leave you too far under your target${dinner}.`,
      rest: `A training day comes to ${fmt(shapes.training.whole.kcal)} kcal and a rest day to ${fmt(shapes.rest.whole.kcal)}, against ${fmt(targets.kcal)}.${kind === 'over' && phase === 'cut' && (pace.state === 'on-pace' || pace.state === 'fast') ? ' The scale is still coming down, so you are not eating all of it. This makes it a plan you can follow.' : ''}`,
      chef: `${cap(listWords(fix.changes.map(changeWords)))}. Training days land on ${fmt(fix.training.kcal)} kcal and ${fmt(fix.training.p)} g, rest days on ${fmt(fix.rest.kcal)} and ${fmt(fix.rest.p)} g.`,
      coach: phase === 'cut' ? 'That keeps the deficit without touching your sessions.' : 'That covers the training you have planned.',
      changes: fix.changes });
  }
  const shortMuscles = (sets?.muscles || []).filter((m) => m.goal && m.bySunday < m.low);
  if (shortMuscles.length) {
    add({ key: `sets-short:${shortMuscles.map((m) => m.muscle).join(',')}`, rank: 5, lead: 'coach',
      bold: `${listWords(shortMuscles.map((m) => m.muscle))} ${shortMuscles.length === 1 ? 'finishes' : 'finish'} the week short of ${shortMuscles.length === 1 ? 'its' : 'their'} sets.`,
      rest: shortMuscles.map((m) => `${m.muscle}: ${m.bySunday} by Sunday, range ${m.low} to ${m.high}`).join('. ') + '.',
      coach: phase === 'cut' ? 'Reach the bottom of the range and hold it. More than that buys little in a deficit.' : 'Build toward the middle of the range.',
      chef: 'Food is not the limit here.' });
  }
  if (steps?.target && steps.rule && steps.missedTwice) {
    add({ key: `steps-short:${steps.lastTwo?.[1]?.monday || today}`, rank: 6, lead: 'coach', bold: `Steps came up short of ${steps.rule.days} of 7 days, two weeks running.`,
      rest: `The target is ${fmt(steps.target)}.`, coach: 'A walk after dinner closes most of it.', chef: phase === 'cut' ? 'Every day it lands is room in the deficit I do not have to take from your plate.' : 'Food stays as it is.' });
  }
  const soon = (cook || []).filter((c) => c.style === 'cook' && c.short && c.runsOut && dayGap(today, c.runsOut) <= 2);
  if (soon.length && !(gap?.active || gap?.onBreak)) {
    const c = soon[0];
    add({ key: `cook:${c.recipeId}:${c.runsOut}`, rank: 7, lead: 'chef', bold: `Cook ${c.name}.`,
      rest: `${c.have ? `${plural(c.have, 'meal')} left` : 'None left'}, and ${plural(c.need, 'day')} ahead need it.`,
      chef: `${plural(c.batches, 'batch', 'batches')} makes ${c.batches * c.makes}.`, coach: 'It covers the sessions between now and then.' });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

// The program by weekday, and the newest finished session: what chefCoach.js
// compares to see what changed, whichever door it changed through.
function programOf(schedule, routines) {
  const byId = new Map(routines.map((r) => [r.id, r]));
  return Object.fromEntries(WEEK_DAYS.map((d) => {
    const r = byId.get(schedule?.[d]);
    return [d, r ? { id: r.id, name: r.name, sets: (r.exercises || []).reduce((n, e) => n + (Number(e.targetSets) || 0), 0) } : null];
  }));
}
function lastSessionOf(sessions) {
  const s = [...sessions].filter((x) => x?.finishedAt).sort((a, b) => String(b.finishedAt).localeCompare(String(a.finishedAt)))[0];
  return s ? { id: s.id || `${s.date}:${s.routineId}`, date: s.date, name: s.routineName, sets: (s.exercises || []).reduce((n, e) => n + (e.sets || []).length, 0) } : null;
}

/* ------------------------------------------------------------------ compose -- */

export function composeOnePlan({
  today, phase = null, goal = null, goalMuscles = [], targets = {}, extraToday = 0, deficit = null,
  schedule = {}, routines = [], sessions = [], makeups = [], dayPlans = [],
  rotation = null, recipes = [], fridge = {}, made = {}, foodDays = [], nutrition = [], live = null, gap = null, refused = () => false,
  weight = {}, perWeekSessions = null, checks = [], muscleWeek = null, steps = null, block = null, deload = null, finish = null, bodyFat = null, declined = [],
}) {
  const open = usualOpenMeal(foodDays, { today });
  const week = dayKinds({ today, days: 7, schedule, routines, sessions, makeups, dayPlans });
  const bank = recipes.filter((r) => r.macros && !/treat/i.test(r.category || '') && r.macros.kcal >= 200 && r.macros.kcal <= 800 && r.macros.p >= 25)
    .map((r) => ({ id: r.id, name: r.name, macros: r.macros }));
  const nums = { kcal: targets.kcal || null, protein: targets.protein || null };
  const shapes = {};
  for (const kind of ['training', 'rest']) {
    const s = dayShape(kind, rotation);
    const total = totalShape(s, open);
    shapes[kind] = { ...s, ...total, verdict: judgeDay(total, nums, phase || 'maintain') };
  }
  const planned = shapes.training.slots.some((s) => s.state === 'planned');
  let fix = null;
  if (planned) {
    const opts = { open, targets: nums, phase: phase || 'maintain', bank, refused };
    const t = fitDay(shapes.training, opts);
    const agreed = t ? Object.fromEntries(t.changes.map((c) => [c.slot, c.recipeId])) : null;
    const r = fitDay(shapes.rest, { ...opts, agreed });
    const changes = mergeFixes(t, r);
    if (changes.length) fix = { changes, training: t?.whole || shapes.training.whole, rest: r?.whole || shapes.rest.whole, closes: (t ? t.closes : true) && (r ? r.closes : true) };
  }
  const pace = paceOf({ phase, perWeekKg: weight.perWeekKg ?? null, kg: weight.kg || null, weighIns: weight.weighIns || 0 });
  const blind = !!(gap?.active || gap?.onBreak);
  const proteinRead = blind ? { judged: false, full: 0 } : proteinDays({ nutrition, today, protein: nums.protein, kcal: nums.kcal });
  const cook = planned ? cookList({ week: week.filter((d) => !(d.today && d.state === 'done')), shapes, recipes, fridge, made, today }) : [];
  // he said no to exactly this change: neither of them raises it again until it
  // has been a month, or the change itself is a different one
  const sign = signOf(fix?.changes);
  const no = sign ? (declined || []).find((d) => d.sign === sign && dayGap(String(d.at).slice(0, 10), today) <= PASSED_DAYS) : null;
  const passed = no ? { sign, on: String(no.at).slice(0, 10), what: listWords(fix.changes.map(changeWords)) } : null;
  const matters = mattersOf({ passed, phase, pace, checks, shapes, fix, proteinRead, sets: muscleWeek, steps, cook, gap, targets: nums, open, today, finish, deficit });

  const t0 = week[0];
  const shape = shapes[t0.kind];
  const target = nums.kcal ? nums.kcal + (extraToday || 0) : null;
  const eaten = live ? { kcal: r0(live.kcal), p: r0(live.p) } : null;
  return {
    date: today,
    phase, goal, goalMuscles, targets: nums, deficit,
    verdict: verdictLine({ phase, pace, perWeekSessions, gap, proteinRead, finish }),
    finish: phase === 'cut' ? finish : null, bodyFat, weighIn: weight.kg ? { kg: weight.kg, on: weight.on || null } : null,
    pace, proteinDays: proteinRead,
    blind: blind ? { since: gap.lastLog?.date || null, onBreak: !!gap.onBreak } : null,
    today: {
      kind: t0.kind, state: t0.state, session: t0.session, meals: shape.slots.filter((s) => s.state === 'planned').map((s) => ({ slot: s.key, label: s.label, ...s.dish })),
      openMeals: shape.openMeals, target, eaten,
      left: target && eaten ? { kcal: r0(target - eaten.kcal), p: nums.protein ? Math.max(0, r0(nums.protein - eaten.p)) : null } : null,
    },
    week, shapes, open, fix, cook, passed,
    move: matters[0] || null, matters,
    program: programOf(schedule, routines),
    lastSession: lastSessionOf(sessions),
    block: block ? { phase: block.phase, week: block.week, lengthWeeks: block.lengthWeeks, ended: !!block.ended, isDeloadWeek: !!block.isDeloadWeek, startedAt: block.startedAt } : null,
    recovery: deload?.advise ? { lighter: true, why: deload.reason } : { lighter: false },
  };
}

/* ---------------------------------------------------------------- eat next -- */

/**
 * After a session: what is left of the day and the dish in his plan that closes
 * the most of it. Null when nothing is logged today (no "left" to state) and
 * the plan has nothing uneaten.
 */
export function eatNext(plan, { eatenIds = [], fridge = {} } = {}) {
  if (!plan) return null;
  const left = plan.today.left;
  const eaten = new Set(eatenIds);
  const options = plan.today.meals.filter((m) => !eaten.has(m.id) && m.macros && (!left || m.macros.kcal <= left.kcal + OVER_OK));
  const pick = [...options].sort((a, b) => (b.macros.p || 0) - (a.macros.p || 0))[0] || null;
  if (!pick && !left) return null;
  const count = pick ? fridge[pick.id]?.count : null;
  return {
    left,
    dish: pick ? { id: pick.id, name: pick.name, label: pick.label, p: r0(pick.macros.p), kcal: r0(pick.macros.kcal), inFridge: Number(count) > 0 ? count : null } : null,
    line: [
      !left ? null
        : left.kcal >= 0 ? `Left today: ${left.p != null ? `${fmt(left.p)} g protein and ` : ''}${fmt(left.kcal)} kcal.`
          : `You are ${fmt(-left.kcal)} kcal over today${left.p == null ? '' : left.p > 0 ? `, with ${fmt(left.p)} g protein still to go` : ', and protein is done'}.`,
      pick ? `Next in the plan: ${pick.name}, ${r0(pick.macros.p)} g and ${fmt(pick.macros.kcal)} kcal${Number(count) > 0 ? `, ${count} in the fridge` : ''}.` : null,
    ].filter(Boolean).join(' '),
  };
}

/* --------------------------------------------------------------- the prompt -- */

const PHASE_SAID = { cut: 'losing fat', gain: 'gaining size', maintain: 'holding weight' };

/** Today, in one line: what he trained or trains, and what is left to eat. */
export function todayLine(plan) {
  const t = plan.today;
  const left = !t.left ? (plan.blind ? '' : ' Nothing logged yet today.')
    : ` Logged ${fmt(t.eaten.kcal)} kcal and ${fmt(t.eaten.p)} g; ${t.left.kcal >= 0 ? `${fmt(t.left.kcal)} kcal` : `${fmt(-t.left.kcal)} kcal over`}${t.left.p != null ? ` and ${fmt(t.left.p)} g protein` : ''} left.`;
  return `${t.session ? `${t.session.name}${t.state === 'done' ? ', done' : ''}` : 'rest'}.${left}`;
}

/** The table in a few lines, for a prompt that only needs to know it exists and what it says. */
export function onePlanShort(plan) {
  if (!plan) return null;
  const day = (k) => { const s = plan.shapes[k]; return s.whole ? `a ${k} day comes to ${fmt(s.whole.kcal)} kcal and ${fmt(s.whole.p)} g${s.verdict.state === 'over' ? ` (${fmt(s.verdict.over)} over)` : s.verdict.state === 'fits' ? ' (fits)' : s.verdict.state === 'protein' ? ` (${s.verdict.proteinShort} g short)` : s.verdict.state === 'under' ? ` (${fmt(s.verdict.under)} under)` : ''}` : null; };
  const days = ['training', 'rest'].map(day).filter(Boolean);
  return [
    `CHEF AND COACH'S ONE PLAN (code-computed, the same table both of them use): ${plan.verdict}`,
    days.length && plan.targets.kcal ? `His planned meals${plan.open && plan.shapes.training.openMeals.length ? ', his usual dinner counted,' : ''} against ${fmt(plan.targets.kcal)} kcal and ${fmt(plan.targets.protein)} g: ${days.join('; ')}.` : null,
    `Today: ${todayLine(plan)}`,
    plan.move ? `The change that matters now (${plan.move.lead === 'chef' ? 'Chef' : 'Coach'} leads): ${plan.move.bold} ${plan.move.lead === 'chef' ? plan.move.chef : plan.move.coach}` : 'Nothing needs changing this week.',
    'Consult the Coach or Chef when he wants more than this.',
  ].filter(Boolean).join(' ');
}

/** The table as text, for Coach, Chef and Nova. Every figure is the page's figure. */
export function onePlanText(plan, { who = 'coach', today = true } = {}) {
  if (!plan) return null;
  const L = [];
  L.push(`ONE PLAN (code-computed; you and ${who === 'chef' ? 'Coach' : 'Chef'} work from this same table, so quote its figures and never count your own):`);
  L.push(`- Where it stands: ${plan.verdict}`);
  if (plan.phase) L.push(`- Phase: ${PHASE_SAID[plan.phase] || plan.phase}. Same target every day (his call: no calorie cycling): ${plan.targets.kcal ? `${fmt(plan.targets.kcal)} kcal` : 'no calorie target'}, ${plan.targets.protein ? `${fmt(plan.targets.protein)} g protein` : 'no protein target'}.`);
  if (plan.phase === 'cut' && plan.deficit >= 400) L.push(`- The honest limit: his planned deficit is ${fmt(plan.deficit)} kcal a day. Around 500 a day, trials show strength still rises and lean mass mostly stops rising (Murphy and Koehler 2022, an estimate across mixed studies). So this phase holds muscle and builds strength; size comes after the cut. Say it this way if he asks why his arms are not growing faster.`);
  if (plan.finish) {
    const f = plan.finish; const b = plan.bodyFat;
    L.push(`- THE FINISH LINE of this phase${f.far ? ` (${f.far.pct} to ${f.pct}% body fat${f.chosen ? ', his own choice' : ''}: from ${f.pct}% he can start building, at ${f.far.pct}% the cut is over)` : ''}: ${f.reached ? `${f.done ? 'the lean end is reached' : 'he is inside it'} by the numbers (about ${f.now ?? f.pct}%, ${f.from} kg)` : `${f.pct}% body fat, near ${f.kg} kg. He is at ${f.from} kg, so ${f.toGoKg} kg to go: around ${plural(f.weeks, 'week')} at ${f.measured ? `the ${f.ratePerWeek} kg a week his scale shows` : 'his chosen pace'}${f.low != null ? `, ${f.low} to ${f.high} across the estimate` : ''}${f.far ? `; ${f.far.pct}% is near ${f.far.kg} kg, around ${plural(f.far.weeks, 'week')}` : ''}`}.${b?.readPct != null && b.lostKg ? ` It rests on ${b.readPct}% read by eye at ${b.readKg} kg${b.readOn ? ` (${dayWords(b.readOn)})` : ''}, with the ${b.lostKg} kg lost since counted as fat.` : ''} After it comes a lean bulk for his goal muscles: calories up, sets up. Judge a change by whether it brings this nearer while his lifts hold, and give the date as a range.${b?.lookAgain ? ' The estimate is due a second look (Settings › You, the photo bands); suggest it once if the finish comes up.' : ''}`);
  }
  const w = plan.week.map((d) => `${d.short} ${d.session ? `${d.session.name}${d.state === 'done' ? ' (done)' : ''}` : 'rest'}`).join(', ');
  L.push(`- The next 7 days: ${w}.`);
  for (const kind of ['training', 'rest']) {
    const s = plan.shapes[kind];
    const meals = s.slots.filter((x) => x.state === 'planned').map((x) => `${x.label} ${x.dish.name}${x.dish.macros ? ` (${r0(x.dish.macros.kcal)} kcal, ${r0(x.dish.macros.p)} g)` : ' (macros not set)'}`);
    if (!meals.length) continue;
    const off = s.slots.filter((x) => x.state === 'off').map((x) => x.label);
    const v = s.verdict;
    L.push(`- A ${kind} day: ${meals.join('; ')}${off.length ? `; without ${listWords(off)}` : ''}. Planned ${fmt(s.planned.kcal)} kcal, ${fmt(s.planned.p)} g.${s.openMeals.length ? ` ${listWords(s.openMeals)} open${plan.open && s.whole ? `: his usual unplanned meal is about ${fmt(plan.open.kcal)} kcal and ${plan.open.p} g (median of ${plan.open.meals} logged), which makes the day ${fmt(s.whole.kcal)} kcal, ${fmt(s.whole.p)} g` : ''}.` : ''} ${v.state === 'fits' ? 'It fits his numbers.' : v.state === 'over' ? `That is ${fmt(v.over)} OVER.` : v.state === 'under' ? `That is ${fmt(v.under)} under.` : v.state === 'protein' ? `That is ${v.proteinShort} g short of protein.` : `Not judged: ${v.why}.`}`);
  }
  if (today) L.push(`- Today: ${todayLine(plan)}`);
  if (plan.move) L.push(`- THE CHANGE THAT MATTERS NOW (one at a time; ${plan.move.lead === 'chef' ? 'Chef' : 'Coach'} leads it): ${plan.move.bold} ${plan.move.rest} Chef: ${plan.move.chef} Coach: ${plan.move.coach}`);
  else L.push('- Nothing needs changing this week. Say so if he asks; do not invent a change.');
  if (plan.passed) L.push(`- HE SAID NO on ${dayWords(plan.passed.on)} to: ${plan.passed.what}. Leave it alone unless he asks about his meals; if he does, say he passed on it and offer something else.`);
  const later = plan.matters.slice(1).map((m) => m.bold);
  if (later.length) L.push(`- Waiting behind it (do not raise unless he asks): ${later.join(' ')}`);
  const cook = plan.cook.filter((c) => c.short && c.style !== 'buy').slice(0, 4);
  if (cook.length) L.push(`- To cook for the next 7 days: ${cook.map((c) => `${c.name} ${c.need} needed, ${c.have} in the fridge${c.batches && c.style === 'cook' ? `, ${plural(c.batches, 'batch', 'batches')} of ${c.makes}` : ''}`).join('; ')}.`);
  const stale = plan.cook.filter((c) => c.stale);
  if (stale.length) L.push(`- Fridge counts too old to use, so ask before relying on them: ${stale.map((c) => `${c.name} ${c.stale.count} (last counted ${dayWords(c.stale.on)})`).join('; ')}.`);
  L.push(who === 'chef'
    ? 'You and Coach are one coaching team with one goal. Never give food advice that fights the training above. Meal timing is small next to the day\'s totals: do not coach him on when to eat unless he asks.'
    : 'You and Chef are one coaching team with one goal. Any training advice with a food side carries it in the same answer. Meal timing is small next to the day\'s totals: do not coach him on when to eat unless he asks.');
  return L.join('\n');
}

// What is cooked: his hand counts, plus the meals left in the pots he weighed
// (lib/batchCook.js). A pot dates from the day it was cooked, and its meals are
// known by weight, so they stand however long ago he last touched a count.
export function fridgeOf(counts = {}, pots = {}) {
  const out = { ...counts };
  for (const [id, b] of Object.entries(pots)) {
    const hand = out[id]?.count || 0;
    out[id] = { count: hand + b.meals, at: b.cookedAt, pot: true };
  }
  return out;
}

/* ------------------------------------------------------------------- loader -- */

/**
 * Every record the table reads. Each fails on its own into an honest gap; the
 * names of what failed ride along so a prompt can say so.
 */
export async function loadOnePlan(vaultPath, { now = new Date(), deps = {} } = {}) {
  const failed = [];
  const safe = async (name, f, fb) => { try { return (await f()) ?? fb; } catch { failed.push(name); return fb; } };
  const { loadProgramInputs, composeAll } = await import('./trainProgram.js');
  const inp = deps.inputs || await loadProgramInputs(vaultPath, { now });
  const today = inp.today;
  const { loadRecipeData } = await import('./recipes.js');
  const recipeData = await safe('recipes', deps.recipes || (() => loadRecipeData(vaultPath)), { recipes: [], profile: null });
  const recipes = recipeData.recipes || [];
  const [rotation, fridge, made, foodDays, gap, extra, checks, overview, makeup, refused, dayPlans, declined] = await Promise.all([
    safe('rotation', deps.rotation || (async () => (await import('./rotation.js')).loadRotation(vaultPath, recipes)), null),
    safe('fridge', deps.fridge || (async () => fridgeOf(await (await import('./portions.js')).getPortionsDetail(vaultPath), await (await import('./batchCook.js')).mealsByRecipe(vaultPath))), {}),
    safe('his last pots', deps.made || (async () => (await import('./batchCook.js')).lastMakes(vaultPath)), {}),
    safe('food log', deps.foodDays || (async () => (await import('./foodLog.js')).loadRecentDays(OPEN_MEAL_DAYS)), []),
    safe('food log break', deps.gap || (async () => (await import('./foodGapNow.js')).foodGapNow(now)), null),
    safe('today\'s extra', deps.extra || (async () => (await (await import('./earnedCalories.js')).earnedToday({ now })).kcal), 0),
    // `planned` is stubbed: that read asks the calendar over the network, and
    // the one check used here (losing too fast) never needs it
    safe('fuel checks', deps.checks || (async () => (await (await import('./fuelChecks.js')).loadFuelChecks(vaultPath, { now, deps: { planned: async () => null } })).findings), []),
    safe('weekly sets', deps.overview || (async () => (await import('./trainOverview.js')).buildTrainOverview(vaultPath)), null),
    safe('make-up day', deps.makeup || (async () => {
      const { makeupFor } = await import('./makeupDay.js');
      const m = await makeupFor(today);
      return m ? [{ date: today, routineId: m.sourceRoutineId || null, name: `${m.sourceRoutineName || 'A session'} make-up`, sets: null }] : [];
    }), []),
    safe('foods he refuses', deps.refused || (async () => {
      const { profileContext } = await import('./profile.js');
      const { refusedFoods, refusedIn } = await import('./profileFacts.js');
      const list = refusedFoods(await profileContext(vaultPath, { only: ['fuel'] }));
      return (name) => !!refusedIn(name, list);
    }), () => false),
    safe('days with their own plan', deps.dayPlans || (async () => (await import('./extraWorkouts.js')).listDayPlans({ from: today, to: addDays(today, 6) })), []),
    safe('what he said no to', deps.declined || (async () => (await (await import('./chefCoach.js')).readTalk()).declined), []),
  ]);
  const { computeStanding } = await import('./bodyComp.js');
  const { resolveTargets } = await import('./goalBoard.js');
  const { goalMuscles: goalMusclesOf } = await import('./trainOverview.js');
  const { computeDeloadSignal } = await import('./coach.js');
  let standing = null;
  try { standing = computeStanding({ intake: inp.profile?.intake || null, goals: inp.goals, health: inp.health, sessions: inp.sessions, today }); } catch { failed.push('standing'); }
  const targets = resolveTargets(inp.goals, inp.recipesProfile || recipeData.profile);
  let steps = null;
  try { steps = composeAll({ today, goals: inp.goals, health: inp.health, schedule: inp.schedule, routines: inp.routines }).program.steps; } catch { failed.push('steps'); }
  const plan = inp.profile?.intake?.plan || null;
  const out = composeOnePlan({
    today,
    phase: standing?.phase?.current || null,
    goal: inp.goals?.goal || null,
    goalMuscles: inp.goals?.goalMuscles?.length ? inp.goals.goalMuscles : [...goalMusclesOf(inp.goals)],
    targets: { kcal: targets.kcal.value, protein: targets.protein.value },
    extraToday: Number(extra) || 0,
    deficit: plan?.tdee && plan?.targetKcal ? r0(plan.tdee - plan.targetKcal) : null,
    schedule: inp.schedule, routines: inp.routines, sessions: inp.sessions, makeups: makeup, dayPlans, declined,
    rotation, recipes, fridge, made, foodDays, nutrition: inp.nutrition, live: inp.todayLive, gap, refused,
    weight: { perWeekKg: standing?.weight?.perWeekKg ?? null, kg: standing?.weight?.latestKg ?? null, on: standing?.weight?.latestDate ?? null, weighIns: standing?.weight?.weighIns || 0 },
    finish: standing?.phase?.finish || null,
    bodyFat: standing?.bodyComp?.pct != null ? { pct: standing.bodyComp.now?.pct ?? standing.bodyComp.pct, range: standing.bodyComp.now?.range ?? standing.bodyComp.range, readPct: standing.bodyComp.pct, readRange: standing.bodyComp.range, readOn: standing.bodyComp.readOn, readKg: standing.bodyComp.readKg, lostKg: standing.bodyComp.now?.lostKg || 0, lookAgain: standing.bodyComp.lookAgain } : null,
    perWeekSessions: standing?.activity?.sessionsPerWeek ?? null,
    checks, muscleWeek: overview?.muscleWeek || null, steps,
    block: inp.block, deload: inp.health?.length ? computeDeloadSignal(inp.health.slice(-14), { now }) : null,
  });
  return { ...out, failed, fridge, made };
}

/** The table for a prompt, or null. A read that failed is named, never hidden. */
export async function onePlanContext(vaultPath, { who = 'coach', short = false, now = new Date(), deps = {} } = {}) {
  const plan = await loadOnePlan(vaultPath, { now, deps });
  const text = short ? onePlanShort(plan) : onePlanText(plan, { who });
  return plan.failed.length ? `${text}\n(Could not read this turn: ${plan.failed.join(', ')}. Say so if it matters; never treat it as fine.)` : text;
}
