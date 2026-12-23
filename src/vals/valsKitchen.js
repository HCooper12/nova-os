import { dishTitle, fewWords } from '../dishTitle.js';
import { slotDefFor } from '../mealSlots.js';
import { localDateISO } from '../localDate.js';

// COOKING, AS THE SCREENS DRAW IT (mockup 148, his yes 23 Dec 2026). `kitchen` is what
// opens over any page: the picker, a cook under way, a pot being weighed, a portion
// off the scale. `kitchenCards` is what stands on Fuel: the cook he can go back to,
// and the receipt of what he has just made. Every figure is the engine's
// (src/batchMath.js, src/cookPlan.js); every action is an app method (cookActions.js).

const HUES = ['90,150,224', '214,142,74', '86,178,132', '150,120,210', '199,120,158', '95,105,190'];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const and = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const dayName = (iso) => { const d = new Date(`${iso}T12:00:00`); return `${WEEKDAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}`; };
// the days the fridge ones are for: from today if there is a day left to eat in, else tomorrow
const fridgeDays = (n, now) => Array.from({ length: Math.min(n, 3) }, (_, i) => WEEKDAY[new Date(now.getTime() + (i + (now.getHours() >= 15 ? 1 : 0)) * 86_400_000).getDay()]);

export function valsKitchen(app) {
  const st = app.state;
  const recipes = st.liveRecipes || [];
  const P = st.liveOnePlan;
  const open = st.liveBatches?.open || [];
  const rot = st.liveRotation;
  const slotOf = (recipeId) => (rot?.order || []).find((k) => (rot.options?.[k] || []).some((d) => d.id === recipeId)) || null;
  const mealName = (recipeId) => { const k = slotOf(recipeId); return k ? rot.labels?.[k] || null : null; };

  // ------------------------------------------------------------ the picker --
  const c = st.cookSheet;
  let pick = null;
  if (c) {
    const dish = (id, i) => {
      const d = c.plan?.dishes?.find((x) => x.id === id), r = recipes.find((x) => x.id === id);
      const title = d?.title || fewWords(r?.name || '');
      return { id, title, letter: title[0]?.toUpperCase() || '?', hue: d?.hue || HUES[i % HUES.length], mins: d?.mins || null, sub: d?.makes ? `makes ${d.makes}` : c.loading ? 'reading the steps' : r?.servings ? `makes ${r.servings}` : 'in one cook', remove: () => app.cookToggle(id) };
    };
    const q = (c.q || '').trim().toLowerCase();
    const wanted = (P?.needs || []).filter((n) => n.style === 'cook' && n.short > 0).map((n) => n.recipeId);
    const inPlan = (rot?.order || []).flatMap((k) => (rot.options?.[k] || []).map((d) => d.id));
    const rank = (r) => (wanted.includes(r.id) ? 0 : inPlan.includes(r.id) ? 1 : 2);
    const pool = recipes.filter((r) => !c.ids.includes(r.id) && (r.ingredients || []).length && (r.method || []).length !== 0 && (!q || r.name.toLowerCase().includes(q))).sort((a, b) => rank(a) - rank(b));
    pick = {
      view: c.view, dishes: c.ids.map(dish), plan: c.plan?.ready ? c.plan : null, loading: !!c.loading, error: c.error, starting: !!c.starting, kit: c.plan?.kit || c.kit || null,
      add: { on: !!c.adding || !c.ids.length, q: c.q || '', set: (v) => app.patchCookSheet({ q: v }), open: () => app.patchCookSheet({ adding: true }), shut: () => app.patchCookSheet({ adding: false, q: '' }), more: !c.showAll && pool.length > 7 ? pool.length : 0, all: () => app.patchCookSheet({ showAll: true }), list: pool.slice(0, c.showAll ? 60 : 7).map((r) => ({ id: r.id, title: dishTitle(r.name), sub: wanted.includes(r.id) ? 'your week needs it' : inPlan.includes(r.id) ? 'in your rotation' : '', add: () => app.cookToggle(r.id) })) },
      times: () => app.patchCookSheet({ view: 'times', open: c.ids[0] }), back: () => app.patchCookSheet({ view: 'pick' }), openDish: (id) => app.patchCookSheet({ open: c.open === id ? null : id }), opened: c.open || c.ids[0],
      setTime: (rid, sid, m) => app.cookTime(rid, sid, m), setKit: (k) => app.cookKit(k), start: () => app.cookStart(), retry: () => app.cookPlan(), close: () => app.closeCookSheet(),
    };
  }

  // ------------------------------------------------------- a cook under way --
  const s = st.liveCook;
  const live = s && st.cookOpen ? {
    session: s, speak: st.cookSpeak, finishing: st.cookFinishing,
    act: (type, more) => app.cookDo(type, more), say: (line) => app.cookSay(s, line), speakToggle: () => app.cookSpeakToggle(),
    weigh: (id) => app.cookWeigh(id), finish: (counts) => app.cookFinish(counts), stop: () => app.cookStop(), close: () => app.setState({ cookOpen: false }),
  } : null;

  // ------------------------------------------------------------ one pot --
  const b = st.batchSheet;
  let batch = null;
  if (b) {
    const day = P?.shapes?.training;
    const slot = slotOf(b.recipeId);
    batch = {
      ...b, title: fewWords(b.name),
      // the training day he would eat it on, with this meal's place left for the split to fill
      day: day && slot && P.targets?.kcal && day.segments.some((x) => x.slot === slot) ? { slot, target: P.targets.kcal, segments: day.segments.map((x) => ({ slot: x.slot, kcal: x.kcal, est: !!x.est, hue: x.est ? null : `rgb(${slotDefFor(x.slot, rot?.labels?.[x.slot] || x.slot).hue})` })) } : null,
      patch: (p) => app.patchBatch(p), line: (id, g) => app.batchLine(id, g), addLine: (t) => app.batchAdd(t), save: (o) => app.saveBatch(o), close: () => app.closeBatch(), retry: () => app.openBatch(b.recipeId, { stage: b.stage, fromCook: b.fromCook }),
    };
  }
  const po = st.potSheet;
  const pot = po ? open.find((x) => x.id === po.id) : null;
  const portion = pot ? { ...po, pot, title: fewWords(pot.name), patch: (p) => app.patchPortion(p), log: (x) => app.logPortion(x), took: (x) => app.takeFromPot(pot.id, x), close: () => app.closePortion() } : null;

  // ------------------------------------------------------------- on Fuel --
  const now = new Date();
  const br = st.batchReceipt;
  const r = br ? open.find((x) => x.id === br.batch.id) || br.batch : null;
  const cover = br?.covers;
  const cr = st.cookReceipt;
  const cards = {
    leave: () => app.clearCookReceipts(),
    resume: s && !st.cookOpen ? { title: `Cooking ${s.recipes.length > 1 ? `${NUM[s.recipes.length]} dishes` : s.recipes[0].title}`, session: s, open: () => app.setState({ cookOpen: true }) } : null,
    pot: r ? {
      id: r.id, title: `${fewWords(r.name)}${r.meal ? `, ${r.meal.meals} ${r.counted ? 'made' : 'meals'}` : ''}`,
      sub: r.meal ? [r.meal.grams ? `${r.meal.grams.toLocaleString('en-AU')} g` : null, `${r.meal.macros.p} g protein`, `${r.meal.macros.kcal.toLocaleString('en-AU')} kcal each`].filter(Boolean).join(' · ') : `${r.cookedG.toLocaleString('en-AU')} g cooked. Weigh each plate as you serve it`,
      stock: r.stock, meals: r.meal?.meals || 0, days: r.stock ? and(fridgeDays(r.stock.fridge, now)) : '', check: br.check?.text || null,
      coach: cover && r.meal && mealName(r.recipeId) ? `One a day covers ${mealName(r.recipeId)} to ${dayName(cover.to)}${cover.sessions ? `, ${NUM[cover.sessions] || cover.sessions} session${cover.sessions === 1 ? '' : 's'} among them` : ''}.` : null,
      portion: r.meal ? null : () => app.openPortion(r.id), undo: () => app.batchUndo(),
    } : null,
    cooked: cr ? {
      title: `${cr.made.length > 1 ? `${NUM[cr.made.length][0].toUpperCase()}${NUM[cr.made.length].slice(1)} dishes` : cr.dishes.find((d) => cr.made.some((m) => m.recipeId === d.id))?.title || 'Cooked'} in ${cr.mins >= 60 ? `${Math.floor(cr.mins / 60)} h ${cr.mins % 60}` : `${cr.mins} min`}`,
      sub: cr.over > 1 ? `${cr.over} over the plan${cr.slow && cr.slow.by >= cr.over * 0.6 ? `, most of it: ${cr.slow.say.toLowerCase()}` : ''}` : cr.over < -1 ? `${-cr.over} minutes quicker than the plan` : 'right on the plan',
      rows: cr.dishes.map((d) => {
        const m = cr.made.find((x) => x.recipeId === d.id), x = m && open.find((q) => q.id === m.batchId), no = cr.left.find((q) => q.recipeId === d.id);
        return { id: d.id, title: d.title, letter: d.letter, hue: d.hue, sub: no ? (no.why === 'left out' ? 'not counted' : no.why) : x?.meal ? (m.weighed ? `${x.meal.meals} meals of ${x.meal.grams} g, weighed` : `${x.meal.macros.p} g · ${x.meal.macros.kcal.toLocaleString('en-AU')} kcal each`) : '', warn: !!no && no.why !== 'left out',
          right: m?.weighed && x?.stock ? [x.stock.fridge ? `${x.stock.fridge} fridge` : null, x.stock.freezer ? `${x.stock.freezer} freezer` : null].filter(Boolean).join(', ') : null, count: x?.meal && !m.weighed ? { n: x.meal.meals, word: d.word, set: (n) => app.batchCount(x.id, n) } : null };
      }),
      chef: cr.slow?.kept ? `“${cr.slow.say}” took you ${cr.slow.took} minutes, so I’ll plan on ${cr.slow.took} next time.` : null, undo: cr.recordId ? () => app.cookUndo() : null,
    } : null,
  };
  const has = cards.resume || cards.pot || cards.cooked;

  // THE NIGHT BEFORE (frame 5): the fridge ones are gone, tomorrow's plan has the
  // dish in it, and the rest is frozen. A line on the card he already looks at
  let thaw = null;
  const tm = P?.date === localDateISO(now) ? P.tomorrow : null;
  if (tm && now.getHours() >= 17) {
    const names = new Set((P.shapes?.[tm.kind]?.segments || []).map((x) => x.name));
    const x = open.find((q) => q.stock && q.stock.fridge === 0 && q.stock.freezer > 0 && names.has(q.name));
    if (x) thaw = { id: x.id, title: fewWords(x.name), meals: x.meal.meals, freezer: x.stock.freezer, session: tm.name || null, busy: st.thawing === x.id, done: () => app.thawOne(x.id) };
  }
  const cookable = (P?.needs || []).filter((n) => n.style === 'cook' && n.short > 0).map((n) => n.recipeId);
  const potOf = (id) => open.find((x) => x.recipeId === id) || null;
  return {
    kitchen: pick || live || batch || portion ? { pick, live, batch, portion } : null,
    kitchenCards: has ? cards : null,
    kitchenThaw: thaw,
    kitchenDoors: st.liveRecipes ? { cook: (ids) => app.openCook(ids), needs: cookable.length ? () => app.openCook(cookable) : null, 
      // the recipe that is open: what its own menu offers
      recipe: recipes.find((r) => r.id === st.openRecipeId)?.ingredients?.length ? { batch: () => app.openBatch(st.openRecipeId), cook: () => app.openCook([st.openRecipeId]), portion: potOf(st.openRecipeId) ? () => app.openPortion(potOf(st.openRecipeId).id) : null } : null } : null,
  };
}
