// SEVERAL RECIPES, ONE COOK, THE QUICKEST ORDER (23 Dec 2026, his ask: "the
// optimal way to cook all recipes in the quickest time possible").
//
// What limits a cook is not the sum of the steps. It is one pair of hands, the
// rings on the hob, the oven (one temperature at a time), and what has to wait
// for what. So each step says how long it takes, how much of that needs his
// hands (always at its start: rice wants two minutes and then twelve of being
// left alone), and what it occupies. Code then looks for the shortest order.
//
// A BROWNING PAN IS NOT BOTH HANDS (his note, 23 Dec 2026: "chopping vegetables
// while the mince browns and oven heats up"). A step can be `mind`: once it is
// going it wants a stir now and then, so he can chop beside it, or start the next
// thing, with one or two such pans on. Four can stand together when he does
// nothing else. A step that is `whole` (scrambling eggs) needs all of him.
//
// MORE THAN ONE LOT (the same note: "cook them in separate batches at the same time
// where possible"). A lot that will not fit one pan is `lots`, one step each, and
// the search puts them side by side when there are rings for it. An oven is turned
// on by the plan itself, early, so its heating is never something he waits for.
//
// It is honest about how good the answer is. `bound` is a time no order could
// beat; when the plan meets it the plan is `best`, provably the quickest for
// these times, and otherwise it is the quickest found and is called that.
//
// Pure, whole minutes, no model. The steps come from the recipe (read once, kept
// with it, corrected by him); nothing in here guesses a time.

/** @typedef {{ id:string, r:string, say:string, mins:number, hands?:number, uses?:string[], temp?:number|null, after?:string[], same?:string, mind?:boolean, whole?:boolean, lots?:number, adds?:boolean }} Step
 *  `hands` minutes of him at the start (default: all of it). `same` names a step
 *  that several recipes share, like boiling rice: it is done once for all of them,
 *  as long as the longest; with `adds` (chopping onions for both) their times add up. */

export const MIND_BUSY = 2; // pans he can keep an eye on while his hands do something else
export const MIND_IDLE = 4; // and while they do nothing
export const PREHEAT_MINS = 12;
const need = (s) => ({ mins: Math.max(1, Math.round(s.mins)), hands: Math.max(0, Math.min(Math.round(s.mins), Math.round(s.hands ?? s.mins))) });

/** Steps that are the same job in different recipes become one, as long as the longest of them. */
export function mergeSame(steps) {
  const first = new Map(), alias = new Map(), out = [];
  for (const s of steps) {
    const k = s.same || null, f = k && first.get(k);
    if (!f || f.r === s.r) { const c = { ...s, after: [...(s.after || [])], for: [s.r] }; if (k && !f) first.set(k, c); out.push(c); continue; }
    alias.set(s.id, f.id);
    f.for = [...new Set([...f.for, s.r])];
    if (s.adds && f.adds) { f.mins += s.mins; if (f.hands != null || s.hands != null) f.hands = (f.hands ?? f.mins - s.mins) + (s.hands ?? s.mins); } else { f.mins = Math.max(f.mins, s.mins); f.hands = Math.max(need(f).hands, need(s).hands); }
    f.after.push(...(s.after || []));
  }
  for (const s of out) s.after = [...new Set(s.after.map((a) => alias.get(a) || a))].filter((a) => a !== s.id);
  return out;
}

/** A step in several lots is that many steps; what waited for it waits for them all. */
export function splitLots(steps) {
  const many = new Map(), out = [];
  for (const s of steps) {
    const n = Math.max(1, Math.min(4, Math.round(s.lots || 1)));
    if (n === 1) { out.push({ ...s, after: [...(s.after || [])] }); continue; }
    const ids = Array.from({ length: n }, (_, i) => (i ? `${s.id}~${i + 1}` : s.id));
    many.set(s.id, ids);
    ids.forEach((id, i) => out.push({ ...s, id, lot: i + 1, of: n, after: [...(s.after || [])], ...(s.same ? { same: `${s.same}~${i + 1}` } : {}) }));
  }
  for (const s of out) s.after = [...new Set(s.after.flatMap((a) => many.get(a) || [a]))].filter((a) => a !== s.id);
  return out;
}

/**
 * The oven is on before it is needed: one heating step for each temperature used.
 * When a heat has to be come back to (`inTurn`), dishes take the oven one heat after
 * another instead, each heating waiting for the dish before it to come out.
 */
export function withPreheat(steps, { mins = PREHEAT_MINS, inTurn = false } = {}) {
  const heats = new Map(), out = [];
  const list = inTurn ? steps.map((s, i) => [s, i]).sort((a, b) => (a[0].r === b[0].r ? a[1] - b[1] : 0)).map((x) => x[0]) : steps;
  let run = null, before = [];
  for (const s of list) {
    if (!(s.uses || []).includes('oven') || !(s.temp > 0)) { out.push(s); continue; }
    const key = inTurn ? (run?.temp === s.temp ? run.id : `oven-${s.temp}-${heats.size + 1}`) : `oven-${s.temp}`;
    if (!heats.has(key)) {
      if (run) before = run.used;
      heats.set(key, { id: key, r: s.r, say: `Oven on to ${s.temp}°`, mins, hands: 1, uses: [], temp: s.temp, after: inTurn ? [...before] : [], heating: true, for: [], used: [] });
    }
    run = heats.get(key); run.used.push(s.id); if (!run.for.includes(s.r)) run.for.push(s.r);
    out.push({ ...s, after: [...(s.after || []), key] });
  }
  return [...[...heats.values()].map(({ used, ...h }) => h), ...out];
}

// place the steps in a given order of preference, each as early as it can go
function place(steps, order, kit) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const at = new Map(), done = new Set(), rows = [];
  const hand = [], watch = [], use = {}, heat = []; // minute by minute: his hands, pans to mind, kit, the oven's temperature
  const heatFrom = (s) => { const h = s.temp && !s.heating ? s.after.map((a) => byId.get(a)).find((x) => x?.heating && x.temp === s.temp) : null; return h && at.has(h.id) ? at.get(h.id) : null; };
  const fits = (s, t, n) => {
    for (let k = t; k < t + n.hands; k += 1) if (hand[k] || (watch[k] || 0) > (s.whole ? 0 : MIND_BUSY)) return false;
    if (s.mind) for (let k = t + n.hands; k < t + n.mins; k += 1) if (hand[k] === 'whole' || (watch[k] || 0) >= (hand[k] ? MIND_BUSY : MIND_IDLE)) return false;
    for (const u of s.uses || []) for (let k = t; k < t + n.mins; k += 1) if (((use[u] || [])[k] || 0) >= (kit[u] ?? 1)) return false;
    // the oven is at one heat at a time, and stays at it from when it was turned on
    if (s.temp) for (let k = heatFrom(s) ?? t; k < t + n.mins; k += 1) if (heat[k] && heat[k] !== s.temp) return false;
    return true;
  };
  const left = [...order];
  while (left.length) {
    const i = left.findIndex((id) => byId.get(id).after.every((a) => done.has(a) || !byId.has(a)));
    if (i < 0) throw new Error('the steps wait on each other in a circle');
    const s = byId.get(left.splice(i, 1)[0]), n = need(s);
    let t = Math.max(0, ...s.after.filter((a) => at.has(a)).map((a) => at.get(a) + need(byId.get(a)).mins));
    const limit = t + 480;
    while (!fits(s, t, n)) { t += 1; if (t > limit) return null; } // its heat was used up by another dish: this order cannot be cooked
    for (let k = t; k < t + n.hands; k += 1) hand[k] = s.whole ? 'whole' : 'busy';
    if (s.mind) for (let k = t + n.hands; k < t + n.mins; k += 1) watch[k] = (watch[k] || 0) + 1;
    for (const u of s.uses || []) { use[u] = use[u] || []; for (let k = t; k < t + n.mins; k += 1) use[u][k] = (use[u][k] || 0) + 1; }
    if (s.temp) for (let k = heatFrom(s) ?? t; k < t + n.mins; k += 1) heat[k] = s.temp;
    at.set(s.id, t); done.add(s.id);
    rows.push({ ...s, at: t, end: t + n.mins, handsEnd: t + n.hands });
  }
  // of two plans as quick, the better one has the things that cook themselves on
  // early, does not leave cooked food standing, and finishes a dish it has begun
  const late = rows.reduce((n, r) => n + r.at * (r.end - r.handsEnd) + 3 * r.after.filter((a) => at.has(a)).reduce((g, a) => g + (byId.get(a).uses || []).length * (r.at - at.get(a) - need(byId.get(a)).mins), 0), 0)
    + 6 * [...new Set(steps.map((s) => s.r))].reduce((n, r) => n + Math.max(...rows.filter((x) => x.r === r).map((x) => x.end)), 0);
  return { rows: rows.sort((a, b) => a.at - b.at || b.handsEnd - a.handsEnd), mins: Math.max(0, ...rows.map((r) => r.end)), late };
}

/** A time nothing can beat: the longest chain, his hands added up, or a full hob. */
export function lowerBound(steps, kit) {
  const byId = new Map(steps.map((s) => [s.id, s])), memo = new Map();
  const chain = (id) => { if (!memo.has(id)) memo.set(id, need(byId.get(id)).mins + Math.max(0, ...byId.get(id).after.filter((a) => byId.has(a)).map(chain))); return memo.get(id); };
  const kits = [...new Set(steps.flatMap((s) => s.uses || []))].map((u) => Math.ceil(steps.filter((s) => (s.uses || []).includes(u)).reduce((n, s) => n + need(s).mins, 0) / (kit[u] ?? 1)));
  // and the oven, one heat after another: each needs its heating and its longest dish
  const heats = [...new Set(steps.map((s) => s.temp).filter(Boolean))].map((h) => { const at = steps.filter((s) => s.temp === h); return Math.max(0, ...at.filter((s) => s.heating).map((s) => need(s).mins)) + Math.max(0, ...at.filter((s) => !s.heating).map((s) => need(s).mins)); });
  return Math.max(0, ...steps.map((s) => chain(s.id)), steps.reduce((n, s) => n + need(s).hands, 0), ...kits, heats.reduce((a, b) => a + b, 0));
}

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

/**
 * The plan. `kit` is what his kitchen has: { ring: 4, oven: 1, airfryer: 1 }.
 * Searches orders from several sensible starts, stops the moment the bound is met.
 */
export function planCook(all, { kit = { ring: 4, oven: 1 }, tries = 6000 } = {}) {
  const ready = (xs) => {
    const m = mergeSame(splitLots(xs)), once = withPreheat(m);
    try { bestOf(once, kit, 0); return once; } catch (e) { if (!/no order/.test(e.message)) throw e; return withPreheat(m, { inTurn: true }); }
  };
  const steps = ready(all);
  const alone = [...new Set(all.map((s) => s.r))].map((r) => ({ r, mins: bestOf(ready(all.filter((s) => s.r === r)), kit, 800).mins }));
  const best = bestOf(steps, kit, tries);
  // the first pan he puts on is the first of three, whichever the search picked
  const lots = new Map();
  for (const r of best.rows) if (r.lot) { const k = r.id.split('~')[0]; lots.set(k, (lots.get(k) || 0) + 1); r.lot = lots.get(k); }
  const bound = lowerBound(steps, kit);
  const apart = alone.reduce((n, a) => n + a.mins, 0);
  const hands = steps.reduce((n, s) => n + need(s).hands, 0);
  return { ...best, bound, best: best.mins === bound, apart, saves: apart - best.mins, alone, hands, free: best.mins - hands, shared: steps.filter((s) => s.for.length > 1).map((s) => ({ say: s.say, for: s.for })) };
}

// one heat's dishes together, each heat turned on just before its first dish: with an
// oven at two temperatures most orders cannot be cooked at all, and this one can
function byHeat(steps) {
  const heatOf = (r) => steps.find((s) => s.temp && !s.heating && (s.for || [s.r]).includes(r))?.temp || 0;
  const rs = [...new Set(steps.map((s) => s.r))].sort((a, b) => heatOf(a) - heatOf(b)), out = [];
  for (const r of rs) for (const s of steps.filter((x) => x.r === r && !x.heating)) { for (const a of s.after) if (steps.find((x) => x.id === a)?.heating && !out.includes(a)) out.push(a); out.push(s.id); }
  return [...out, ...steps.map((s) => s.id).filter((id) => !out.includes(id))];
}

function bestOf(steps, kit, tries) {
  if (!steps.length) return { rows: [], mins: 0 };
  const bound = lowerBound(steps, kit), rand = rng(7);
  const kids = new Map(steps.map((s) => [s.id, steps.filter((x) => x.after.includes(s.id)).map((x) => x.id)])), tail = new Map(), byId = new Map(steps.map((s) => [s.id, s]));
  const after = (id) => { if (!tail.has(id)) tail.set(id, need(byId.get(id)).mins + Math.max(0, ...kids.get(id).map(after))); return tail.get(id); };
  const ids = steps.map((s) => s.id);
  const starts = [[...ids].sort((a, b) => after(b) - after(a)), [...ids].sort((a, b) => (need(byId.get(b)).mins - need(byId.get(b)).hands) - (need(byId.get(a)).mins - need(byId.get(a)).hands)), ids, byHeat(steps)];
  let win = null, order = null;
  const see = (o) => { const p = place(steps, o, kit); if (!p) return false; if (!win || p.mins < win.mins || (p.mins === win.mins && p.late < win.late)) { win = p; order = o; return true; } return p.mins === win.mins && p.late === win.late; };
  for (const s of starts) see(s);
  if (!win) throw new Error('no order cooks these together');
  let cur = order;
  // once nothing can be quicker, a little longer looking for the calmer order
  for (let i = 0, calm = 0; i < tries && calm < 1200; i += 1) {
    if (win.mins === bound) calm += 1;
    const o = i % 40 === 39 ? [...cur].sort(() => rand() - 0.5) : [...cur];
    const a = Math.floor(rand() * o.length), b = Math.floor(rand() * o.length);
    o.splice(b, 0, o.splice(a, 1)[0]);
    if (see(o)) cur = o;
  }
  return win;
}

/** What he does, in order: a line each time his hands are wanted, with what is ticking behind it. */
export function turnsOf(plan) {
  return plan.rows.filter((r) => r.handsEnd > r.at).map((r) => ({ ...r, behind: plan.rows.filter((x) => x.id !== r.id && x.at <= r.at && x.handsEnd <= r.at && x.end > r.at).map((x) => ({ id: x.id, say: x.say, left: x.end - r.at, ...(x.mind ? { mind: true } : {}) })) }));
}
