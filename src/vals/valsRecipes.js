import { editReceiptView } from '../recipeEditDiff.js';
import { gapFromState } from '../foodGapState.js';
import { isQueuedId, QUEUED_WORDS } from '../outboxOverlay.js';
import { mono } from './shared.js';
import { earnedOn, earnedWords } from '../fuelSummaryFacts.js';
import { localDateISO } from '../localDate.js';
import { lineKey, gramsOnLine } from '../productKey.js';
import { alreadyOn } from '../shopAsk.js';
import { receiptView } from '../shopReceipt.js';
import { weekDishes, weekReceipt, MAX_BATCHES } from '../shopWeek.js';
import { ROTATION_SLOT_DEFS, slotDefFor as slotDef } from '../mealSlots.js';
import { kcalFromMacros } from '../fuelRead.js';
import { itemMacros, readFacts } from '../foodReadFacts.js';
import { dtf } from './fmt.js';
import { scaleMacros, wholeMacros, portionName, validPortion, PORTIONS } from '../portion.js';
import { offPlanTotals, recipeBankState, RECIPE_BANK_COPY } from '../fuelFacts.js';
import { rotationTickedIn, loggedLine, dayWord } from '../fuelDay.js';
import { shelfName, plainFood } from '../labelNames.js';
import { servingsOf, portionsOf, scaleRecipe, parseAmount, formatQuarter, shortSourceLabel } from '../recipeScale.js';
import { revealFor } from '../motion/recipeReveal.js';

const tenth = (n) => Math.round((Number(n) || 0) * 10) / 10;

// The rename UI keys off a variant id. The version IN USE has none — it is
// the recipe's main block, not an alternate — so it needs a sentinel rather
// than null, which already means "no rename in progress".
export const CURRENT_VERSION = '__current__';

// TRAINING × FUEL, AS TWO BARS. Each finding in server/lib/fuelCross.js
// already carries the pair its sentence is built from, so the card can draw
// the comparison instead of narrating it. The standard comes first (`need`),
// the measured average second; the distance between the two bar ends is the
// gap the prose used to spell out. Kinds whose payload is a ratio of days
// rather than two magnitudes are deliberately absent — they stay prose.
const CROSS_PAIRS = {
  'protein-floor': (d) => ({ unit: 'g', a: ['Protein floor', d.floor], b: ['Rotation, eaten in full', d.have] }),
  'protein-split': (d) => ({ unit: 'g', a: ['Protein floor', d.floor], b: ['Training days', d.trained] }),
  'kcal-split': (d) => ({ unit: 'kcal', a: ['Target', d.target], b: ['Training days', d.trained] }),
  'kcal-days': (d) => ({ unit: 'kcal', a: ['Rest days', d.rest], b: ['Training days', d.trained] }),
};
function crossBars(data, metric) {
  const make = data && CROSS_PAIRS[data.kind];
  if (!make) return null;
  const { unit, a, b } = make(data);
  if (!Number.isFinite(a[1]) || !Number.isFinite(b[1])) return null;
  // THE GAP IS THE FINDING'S OWN `metric`, NOT A SUBTRACTION OF THE TWO BARS.
  // Both bar values arrive already rounded, so 2,668 − 2,275 gives 393 where
  // the sentence underneath says 394 — the server rounded the difference of
  // the raw averages, and the card must say the same number as the prose it
  // sits above or one of them is lying.
  const gap = Number.isFinite(metric) ? Math.round(Math.abs(metric)) : Math.round(Math.abs(a[1] - b[1]));
  return {
    unit,
    max: Math.max(a[1], b[1], 1),
    need: { label: a[0], value: Math.round(a[1]) },
    have: { label: b[0], value: Math.round(b[1]) },
    gap,
    gapWord: b[1] < a[1] ? 'short' : 'over',
  };
}

// PICK IT UP — THE EFFECTIVE BUDGET, IN ONE PLACE.
//
// Until he edits a field the finder searches with what is really left of
// today (the prefill the view model derives from kcalLeft and proteinGap);
// once he edits, his own figures stand. App's search and the screen both call
// this, so the numbers drawn in the rings are the numbers sent to the server —
// never two readings of the same budget. `prefill` is { kcal, p } with null
// for "no target, so no figure" (never an invented one).
export const EAT_OUT_FIELDS = ['kcal', 'p', 'c', 'f'];
export function eatOutBudget(st, prefill) {
  const pre = { kcal: prefill?.kcal ?? null, p: prefill?.p ?? null, c: null, f: null };
  const raw = st.eatOutTouched ? (st.eatOutBudget || {}) : {};
  const out = { prefilled: {} };
  for (const k of EAT_OUT_FIELDS) {
    const val = st.eatOutTouched ? String(raw[k] ?? '').trim() : (pre[k] != null ? String(pre[k]) : '');
    out[k] = val;
    // "from today" is a statement about provenance: the figure on screen IS
    // today's figure. An edit back to the same number is still today's.
    out.prefilled[k] = val !== '' && pre[k] != null && val === String(pre[k]);
  }
  return out;
}
export function eatOutParams(st, prefill) {
  const b = eatOutBudget(st, prefill);
  const num = (s) => (s !== '' && Number.isFinite(Number(s)) && Number(s) >= 0 ? String(Math.round(Number(s))) : '');
  return {
    kcal: num(b.kcal), p: num(b.p), c: num(b.c), f: num(b.f),
    brands: (st.eatOutBrands || []).join(','),
    kind: st.eatOutKind && st.eatOutKind !== 'all' ? st.eatOutKind : '',
    mode: st.eatOutMode || 'single',
    limit: '40',
  };
}
export const eatOutHasBudget = (params) => ['kcal', 'p', 'c', 'f'].some((k) => params[k] !== '');

// Recipes domain: recipe list/filters, daily rotation, off-plan food log,
// add-recipe modal, and the recipe overlay (incl. alternates + tweak chat).
// Adds to ctx: usingLiveRecipes, rotation, profile, and the protein-gauge
// inputs consumed by valsMission.
// ---- THE RECIPE PAGE (29 Sep 2026) ------------------------------------------
// His ask, with the Osta reel: a recipe he shares becomes a clean page — the
// dish first, how many it makes and how long it takes, the servings scaled,
// the batch onto the shopping list. `recipePage` is that page's ONE view
// model: RecipeOverlay (cupertino/command) renders it, and valsFuelSummary
// reshapes it into the summary sheet, so neither idiom can lack a field the
// other has. Scaling is a VIEW (st.recipeScaleView, keyed to the recipe it was
// set on): it never writes the recipe, and per-serving macros never move with
// it — a jar is a jar (src/recipeScale.js says why).

// "45 min", "1 hr", "1 hr 5 min" — how a cook reads a time, never "65 min"
export function fmtMinutes(min) {
  const n = Math.round(Number(min));
  if (!Number.isFinite(n) || n < 0) return null;
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

// a source link names where it came from; a reel wears the reel glyph
function sourceOf(src) {
  if (!src || !/^https?:\/\//i.test(String(src.url || ''))) return null;
  let host = '';
  try { host = new URL(src.url).hostname.replace(/^www\./, ''); } catch { host = ''; }
  const reel = /instagram\.com|tiktok\.com|youtube\.com\/shorts|youtu\.be|facebook\.com\/reel/i.test(src.url);
  const known = { 'instagram.com': 'Instagram', 'tiktok.com': 'TikTok', 'youtube.com': 'YouTube', 'youtu.be': 'YouTube' };
  const label = String(src.label || '').trim() || known[host] || host || 'Source';
  return { url: src.url, label, reel };
}

// "240 g oats" → { amount: '240 g', item: 'oats' }; a line with no leading
// amount ("Salt, to taste", "Chicken thigh, 180 g") is all item, unscaled
export function splitAmount(line) {
  const raw = String(line ?? '');
  const a = parseAmount(raw);
  if (a.qty == null) return { amount: '', item: raw.trim() };
  const at = a.rest ? raw.lastIndexOf(a.rest) : raw.length;
  return { amount: raw.slice(0, at).trim(), item: a.rest };
}

const GROUP_RE = /^—\s*(.+?)\s*—$/;
// the demo bank's [qty, unit, name] tuples, written the way his vault writes a line
const demoLine = ([q, unit, name]) => {
  if (!q) return { qty: '', name };
  const n = Number.isInteger(q) ? String(q) : formatQuarter(q);
  return { qty: '', name: `${n}${unit ? ` ${unit}` : ''} ${name}` };
};

// what the recipe says it makes, as the meta row words it: "Makes 6 jars"
// when that is where the count came from, "Serves 4" when it was said so
function servesText(servings, makes) {
  const m = String(makes || '').replace(/\*+/g, '').replace(/^\s*(?:makes|serves)\s*:?\s*/i, '').trim();
  if (servings != null && m && servingsOf({ makes: m }) === servings && !/^\d+$/.test(m)) return `Makes ${m}`;
  if (servings != null) return `Serves ${servings}`;
  return m ? `Makes ${m}` : null;
}

// A bank card's one Meta line: what it makes and how long, "Serves 6 · 40 min"
// (prep and cook together); the recipe's own "makes" words when that is all
// it says. Null when it says neither — nothing is drawn, never a dash.
export function cardMeta(r) {
  if (!r) return null;
  const serves = r.servings != null ? `Serves ${r.servings}` : null;
  const mins = (r.prepMin ?? 0) + (r.cookMin ?? 0);
  const time = r.prepMin != null || r.cookMin != null ? fmtMinutes(mins) : (r.time || null);
  const parts = [serves || (r.makes ? String(r.makes).replace(/\*+/g, '').trim() : null), time].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

// the noun the scale stepper counts in: "jars" for "6 jars", else servings
// THE PRODUCT SHEET (mockup 109, B and C): his products that fit the line
// first, then "Photograph a new label"; Search and Type it in under it. What
// a label read, or a search found, is shown with what it means for this
// recipe before he uses it. Pure over the sheet's state.
const NUM = (x) => { const n = Number(String(x ?? '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
// the ingredient a line names, as he would say it: "4 eggs (180 g)" → "eggs"
export function ingredientNoun(line) {
  const { item } = splitAmount(line);
  return String(item || line || '').replace(/\([^)]*\)/g, ' ').split(',')[0].replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/^(?:serves?|servings?|slices?|rashers?|cloves?|scoops?|pieces?|cups?|tbsp|tsp|cans?|tins?|packs?|sachets?|handfuls?|pinch(?:es)?)\s+(?:of\s+)?/, '') || 'this';
}
const sheetDay = (at) => { const d = at ? new Date(at) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: 'Australia/Melbourne' }) : null; };
const plural = (noun) => /s$/.test(noun);

// THE PRODUCT A LINE COUNTS (mockup 135, approved 8 Dec 2026). The sheet
// opens on it: his label photo, what was read per 100 g, what this line comes
// to (code: the line's grams × the label), and where it counts. Every word
// and number here is code's, from the Mac's /recipes/:id/products.
function currentOf(app, ps, info, ing, { activeAlt, photoUrl }) {
  const noun = ingredientNoun(ps.line);
  const are = plural(noun) ? 'are' : 'is';
  const them = plural(noun) ? 'them' : 'it';
  const meal = info.scope === 'meal';
  const day = sheetDay(info.at);
  const from = info.source === 'label' ? `From your label${day ? ` · read ${day}` : ''}`
    : info.source === 'search' ? `From search${day ? ` · saved ${day}` : ''}` : `Typed by you${day ? ` · ${day}` : ''}`;
  const g = Number(info.grams) > 0 ? Number(info.grams) : null;
  const of = (k) => Math.round((info.per100[k] * g) / 100);
  const uses = ing?.uses || 0;
  const own = ing?.own || 0;
  const usual = ing?.usual || null;
  let why;
  if (meal) {
    why = usual
      ? `Your usual ${noun} ${are} ${usual.name}. Choosing Every recipe here puts this meal back on ${them}.`
      : `You have no usual ${noun} yet. Choosing Every recipe makes this one your usual, in every recipe without its own.`;
  } else if (ps.scope === 'meal') {
    why = `Choose the ${noun} this meal uses. Your other recipes keep ${info.product}.`;
  } else if (uses <= 1) {
    why = `Counted for ${noun} here, the only recipe that has ${them}.`;
  } else if (own > 0) {
    why = `Counted for ${noun} in ${uses - own} of the ${uses} recipes that have ${them}. ${own} use${own === 1 ? 's' : ''} ${own === 1 ? 'its' : 'their'} own.`;
  } else {
    why = `Counted for ${noun} in all ${uses} recipes that have ${them}.`;
  }
  const photo = (e) => app.readProductLabel(e.target.files);
  // photographing the label of the product already used keeps that product
  const photoKeep = (e) => { app.patchProductSheet({ replaces: info.productId }); app.readProductLabel(e.target.files); };
  const change = () => app.productStage('pick');
  return {
    title: meal ? `${noun[0].toUpperCase()}${noun.slice(1)} for this meal` : `Your ${noun}`,
    chip: meal ? 'Only this meal' : null,
    name: info.product,
    from,
    // grams to one decimal as a label prints them (13.0, 0.5), kcal whole
    per: [
      { k: 'p', v: Number(info.per100.p).toFixed(1), label: 'protein', tone: 'p' },
      { k: 'c', v: Number(info.per100.c).toFixed(1), label: 'carbs', tone: '' },
      { k: 'f', v: Number(info.per100.f).toFixed(1), label: 'fat', tone: '' },
      { k: 'kcal', v: String(Math.round(info.per100.kcal)), label: 'kcal', tone: 'k' },
    ],
    caption: meal ? null : 'grams per 100 g',
    correct: () => app.productCorrect(),
    thumb: { has: !!info.photo, url: photoUrl, open: (from) => app.patchProductSheet({ viewer: { from } }) },
    meaning: g ? { lead: `${g} g in this ${activeAlt ? 'version' : 'meal'}: `, p: of('p'), c: of('c'), f: of('f'), kcal: of('kcal') } : null,
    seg: info.photo ? { on: ps.scope === 'meal' || meal ? 'meal' : 'all', allSub: `${uses} with ${noun}`, set: (v) => app.productScope(v), why } : null,
    note: info.photo ? null : info.source === 'label'
      ? 'This label was read before photos were kept. Photograph it once and the photo stays with it in every recipe.'
      : 'There is no label photo for this one. Photograph the label once and the photo stays with it in every recipe.',
    primary: info.photo ? { label: 'Change product', run: change } : { label: 'Photograph the label', photo: photoKeep },
    alt: info.photo ? (meal ? null : { label: 'Photograph a new label', photo }) : { label: 'Change product', run: change },
  };
}

// A RECIPE HIS CHOICE MOVED (mockup 141 frame 5): for three days after a
// label of his moved this recipe's numbers, the page says what each was and
// where the label now counts, with one Undo for the whole choice. The Mac
// says which choice and only while the recipe still holds its numbers.
const movedOf = (st, id) => (st.recipeLineProducts?.id === id ? st.recipeLineProducts.moved || null : null);
export function movedReceipt(app, st, id) {
  const m = movedOf(st, id);
  if (!m) return null;
  const noun = lastWord(m.key || 'ingredient');
  const line = Object.values(st.recipeLineProducts?.lines || {}).find((l) => l.ingredient === m.key);
  const what = line?.source === 'label' ? 'label' : 'product';
  // the recipes it really counts in: not a meal with its own, nor one that
  // weighs it cooked (that line keeps Nova's cooked estimate)
  const counts = m.uses ? m.uses - (m.own || 0) - (m.cooked || 0) : 0;
  const where = m.uses ? (counts < m.uses ? `${counts} of the ${m.uses} ${noun} recipes` : `all ${m.uses} ${noun} recipes`) : `every ${noun} recipe`;
  return {
    id, recordId: m.recordId, tone: 'moved',
    lead: `Your ${noun} ${what} now counts in ${where}.`,
    text: 'Each one that moved is listed, and any Nova couldn’t move says why.',
    undo: () => app.undoProductLink(id, m.recordId),
  };
}
export function movedWas(st, id) {
  const m = movedOf(st, id);
  if (!m) return null;
  const r1 = (n) => Math.round(Number(n));
  const out = {};
  for (const k of ['p', 'c', 'f', 'kcal']) if (r1(m.was[k]) !== r1(m.now[k])) out[k] = k === 'kcal' ? r1(m.was[k]).toLocaleString('en-AU') : String(r1(m.was[k]));
  return Object.keys(out).length ? out : null;
}

// WHAT EACH LINE COUNTS (mockup 141, approved 19 Dec 2026). The editor's
// macros, worked out from what Nova already knows: his saved label where the
// ingredient has one (first, tinted), Nova's estimate otherwise with where it
// came from and "Use a label", the seasonings folded into one row, the sums
// for the whole recipe and each serving, and one button that fills the four
// boxes. Every number is the Mac's (products.countLines). Pure.
const kcalText = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const lastWord = (noun) => String(noun || '').split(' ').pop();
export function editCountOf(app, e) {
  if (!e?.recipeId) return null;
  const c = e.count;
  if (!c) return null;
  if (c.status === 'off' && !c.rows) return { state: 'off', note: 'Nova counts the lines when your Mac is reachable.' };
  if (c.status === 'error' && !c.rows) return { state: 'error', note: `Nova couldn’t count the lines: ${c.error}` };
  if (!c.rows) return { state: 'busy' };
  const row = (r) => ({
    key: `${r.text}|${r.from}`,
    text: r.text,
    kcal: r.whole ? kcalText(r.whole.kcal) : '—',
    from: r.from,
    mine: r.from === 'product' ? `${shelfName(r.product.name)} · ${r.scope === 'meal' ? 'this meal’s own' : r.product.source === 'label' ? 'your label' : 'yours'}` : null,
    estimate: r.from === 'estimate' ? `Nova’s estimate · ${(r.source && plainFood(r.source)) || 'no database match'}` : r.from === 'unresolved' ? 'Nova couldn’t work this one out' : null,
    pick: r.from === 'product' ? null : () => app.openEditLabelPick(r.text),
  });
  const mine = c.rows.filter((r) => r.from === 'product');
  const seasonings = c.rows.filter((r) => r.seasoning);
  const rest = c.rows.filter((r) => r.from !== 'product' && !r.seasoning);
  const seasoningG = seasonings.reduce((a, r) => a + (r.grams || 0), 0);
  const filledAll = ['p', 'c', 'f', 'kcal'].every((k) => e.filled?.[k]);
  const labelNoun = mine.length === 1 ? `your ${lastWord(ingredientNoun(mine[0].text))} label` : `${mine.length} of your labels`;
  const est = c.estimates || 0;
  const left = (c.unresolved || []).length;
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const servings = Number(c.servings) > 0 ? Number(c.servings) : 1;
  return {
    state: 'ready',
    busy: c.status === 'busy',
    rows: [...mine, ...rest].map(row),
    fold: seasonings.length ? {
      label: `${plural(seasonings.length, 'seasoning')}, about ${Math.max(1, Math.round(seasoningG))} g in all`,
      kcal: kcalText(seasonings.reduce((a, r) => a + (r.whole?.kcal || 0), 0)),
      open: !!e.showSeasonings,
      toggle: () => app.toggleRecipeEditSeasonings(),
      rows: seasonings.map(row),
    } : null,
    total: filledAll ? null : {
      whole: c.whole,
      wholeKcal: kcalText(c.whole.kcal),
      each: servings === 1 ? 'Each serving' : `Each of ${servings} ${e.servingsNoun || 'servings'}`,
      per: c.perServing,
      perKcal: kcalText(c.perServing.kcal),
    },
    fill: filledAll || !c.rows.length ? null : {
      run: () => app.fillRecipeEditFromCount(),
      meta: [mine.length ? plural(mine.length, 'label') : null, est ? plural(est, 'estimate') : null, left ? `${left} left out` : null].filter(Boolean).join(', '),
    },
    photograph: !filledAll,
    // the line over the boxes once Nova filled them
    filledNote: Object.values(e.filled || {}).some(Boolean)
      ? `Filled in from ${mine.length ? labelNoun : ''}${mine.length && est ? ' and ' : ''}${est ? plural(est, 'estimate') : ''}${left ? `, leaving out ${plural(left, 'line')}` : ''}. Save to keep them.`
      : null,
  };
}

// WHICH LABEL (mockup 141 frame 4, approved 19 Dec 2026): from the recipe
// editor, a line's "Use a label" opens his saved labels. The search starts
// on the line's own word; the labels that fit come first; when none fits the
// sheet says so and lists the rest, and the camera is the next step. Past
// eight, the rest sit behind "Show all". Pure over the sheet's state.
const WHICH_MAX = 8;
const per100Text = (p, unit) => `${p.p} P · ${p.c} C · ${p.f} F · ${p.kcal}${unit ? ' kcal /100 g' : ''}`;
export function whichOf(app, ps, st) {
  const noun = ingredientNoun(ps.line);
  const q = String(ps.query ?? '').trim().toLowerCase();
  // one row for one product: two saved copies of the same label show once
  const seen = new Set();
  const all = (ps.all || []).filter((p) => { const k = `${String(p.name).trim().toLowerCase()}|${p.per100?.p}|${p.per100?.c}|${p.per100?.f}|${p.per100?.kcal}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const words = q.split(/\s+/).filter((w) => w.length >= 3).map((w) => w.replace(/s$/, ''));
  const fits = (p) => words.length > 0 && words.some((w) => String(p.name).toLowerCase().includes(w));
  const fitIds = new Set(all.filter(fits).map((p) => p.id));
  const ordered = [...all.filter((p) => fitIds.has(p.id)), ...all.filter((p) => !fitIds.has(p.id))];
  const shown = ps.showAll ? ordered : ordered.slice(0, WHICH_MAX);
  const none = ps.all != null && fitIds.size === 0;
  return {
    query: ps.query ?? '',
    setQuery: (e) => app.patchProductSheet({ query: e.target.value }),
    loading: ps.all == null,
    note: ps.all == null ? null : !all.length ? 'You have no saved labels yet.'
      : none ? `${q ? `None of your saved labels is ${q}. ` : ''}Your ${all.length} ${all.length === 1 ? 'label' : 'labels'}:`
        : `Your ${all.length} ${all.length === 1 ? 'label' : 'labels'}, closest first:`,
    rows: shown.map((p, i) => ({
      id: p.id, name: shelfName(p.name), best: fitIds.has(p.id),
      per: per100Text(p.per100, i === 0),
      photo: p.photo ? (st?.productPhotoUrls?.[p.id] || '') : null,
      use: () => app.useProduct(p.id),
    })),
    more: !ps.showAll && ordered.length > WHICH_MAX ? { label: `Show all ${ordered.length}`, run: () => app.patchProductSheet({ showAll: true }) } : null,
    photoLabel: `Photograph the ${(q.split(/\s+/).pop()) || noun} label`,
    seg: {
      on: ps.scope === 'meal' ? 'meal' : 'all', allSub: `with ${noun}`, mealSub: null,
      set: (v) => app.patchProductSheet({ scope: v === 'meal' ? 'meal' : 'all', error: null }),
      why: ps.scope === 'meal' ? 'Only this meal: your other recipes keep what they count.' : 'Every recipe is the default, as on the recipe page. A meal set to Only this meal keeps its own.',
    },
  };
}

export function productSheetOf(app, ps, id, live, { st = null, activeAlt = null } = {}) {
  const lp = st?.recipeLineProducts?.id === id ? st.recipeLineProducts : null;
  const info = lp?.lines?.[lineKey(ps.line)] || null;
  const ing = info ? lp.ingredients?.[info.ingredient] || null : null;
  const photoUrl = info ? st?.productPhotoUrls?.[info.productId] || null : null;
  const grams = gramsOnLine(ps.line);
  const servings = Number(live?.servings) > 0 ? Number(live.servings) : 1;
  const unit = scaleNoun(live?.makes, servings);
  // what 400 g of this means across the recipe, said by code
  const meaning = (per100) => (per100 && grams ? `${grams >= 1000 ? `${grams / 1000} kg` : `${grams} g`} of this in the recipe: ${Math.round(per100.p * grams / 100)} g protein, ${Math.round(per100.kcal * grams / 100)} kcal across ${servings} ${unit}.` : null);
  const f = ps.form || {};
  const typed = { p: NUM(f.p), c: NUM(f.c), f: NUM(f.f), kcal: NUM(f.kcal) };
  const typedOk = String(f.name || '').trim() && Object.values(typed).every((v) => v != null && v >= 0);
  return {
    line: ps.line,
    title: ps.line.toUpperCase(),
    stage: ps.stage,
    busy: !!ps.busy,
    error: ps.error || null,
    close: () => app.closeProductSheet(),
    // from the list, back to the product the line counts; from a read or a search, back to the list
    back: ps.stage === 'current' || ps.stage === 'which' ? null : ps.stage === 'pick' ? (info ? () => app.productStage('current') : null) : () => app.productStage(ps.fromEditor ? 'which' : info && ps.replaces ? 'current' : 'pick'),
    which: ps.stage === 'which' ? whichOf(app, ps, st) : null,
    current: ps.stage === 'current' && info ? currentOf(app, ps, info, ing, { activeAlt, photoUrl }) : null,
    viewer: ps.viewer && info?.photo ? {
      from: ps.viewer.from || null,
      url: photoUrl,
      name: info.product,
      when: sheetDay(info.at) ? `Your photo, ${sheetDay(info.at)}` : 'Your photo',
      per100: info.per100,
      cells: info.cells || null,
      close: () => app.patchProductSheet({ viewer: null }),
    } : null,
    matches: ps.matches == null ? null : ps.matches.map((p) => ({ id: p.id, name: p.name, sub: `Per 100 g: ${p.per100.p} g protein · ${p.per100.kcal} kcal · ${p.source === 'label' ? 'from your label' : p.source === 'search' ? 'from search' : 'typed by you'}`, use: () => app.useProduct(p.id) })),
    photo: (e) => app.readProductLabel(e.target.files),
    toSearch: () => app.productStage('search'),
    toType: () => app.productStage('type'),
    read: ps.read ? {
      name: ps.read.name,
      setName: (e) => app.patchProductSheet({ read: { ...ps.read, name: e.target.value } }),
      per100: ps.read.per100,
      setValue: (k, v) => app.patchProductSheet({ read: { ...ps.read, per100: { ...ps.read.per100, [k]: NUM(v) ?? 0 } } }),
      question: ps.read.question || '',
      meaning: meaning(ps.read.per100),
      use: () => app.saveAndUseProduct(ps.read, 'label'),
    } : null,
    search: {
      query: ps.query || '',
      set: (e) => app.patchProductSheet({ query: e.target.value }),
      go: () => app.searchProducts(),
      searched: ps.searched || null,
      results: (ps.results || []).map((r, i) => ({ key: `${r.code || i}`, name: r.name, sub: `Per 100 g: ${r.per100.p} g protein · ${r.per100.kcal} kcal`, use: () => app.saveAndUseProduct(r, 'search') })),
    },
    type: {
      form: f,
      set: (k) => (e) => app.patchProductSheet({ form: { ...f, [k]: e.target.value } }),
      meaning: typedOk ? meaning(typed) : null,
      use: typedOk ? () => app.saveAndUseProduct({ name: String(f.name).trim(), per100: typed }, 'typed') : null,
    },
  };
}

function scaleNoun(makes, n) {
  // the thing, which is the LAST word of its name: "1 baked omelette" is an
  // omelette, "10 mini tacos (…)" are tacos (29 Dec: the page said "Per baked")
  const m = /^\s*(?:makes|serves)?\s*:?\s*\d+\s+([A-Za-z][A-Za-z-]*(?:\s+(?!of\b)[A-Za-z][A-Za-z-]*)*)/i.exec(String(makes || '').replace(/\*+/g, ''));
  const thing = m ? m[1].split(/\s+/).pop() : null;
  const word = m && !/^(serv|portion|batch|people|person)/i.test(m[1]) ? thing.toLowerCase() : null;
  if (word) return n === 1 ? word.replace(/s$/, '') : word;
  return n === 1 ? 'serving' : 'servings';
}

// Builds the page for whichever recipe is open — a live one from his vault or
// a demo fixture (demoMode only; the caller never passes one otherwise).
function buildRecipePage(app, st, { live, demo, activeAlt, effIngredients, effMethod, effMacros, macrosPending, categoryLabel, extra }) {
  const r = live || demo;
  if (!r) return null;
  const id = r.id;
  const ingredients = live ? effIngredients : (demo.ingredients || []).map(demoLine);
  const scalable = {
    servings: live ? (live.servings ?? null) : (demo.servings ?? null),
    makes: live ? live.makes : demo.makes,
    ingredients,
  };
  const base = servingsOf(scalable);
  const view = st.recipeScaleView && st.recipeScaleView.id === id ? Number(st.recipeScaleView.n) : null;
  const servings = base ? (view > 0 ? view : base) : null;
  const { factor, lines } = scaleRecipe(scalable, servings);
  const setN = (n) => app.setState({ recipeScaleView: { id, n: Math.max(1, Math.min(99, Math.round(n))) } });
  const removals = st.recipeRemovals || [];
  const sourceName = live ? (activeAlt ? `${live.name} (${activeAlt.label})` : live.name) : r.name;

  const items = ingredients.map((ing, i) => {
    const name = String(ing.name ?? ing);
    const g = ing.group ? GROUP_RE.exec(name) || [null, name] : GROUP_RE.exec(name);
    if (g) return { key: `g${i}-${name}`, group: true, label: g[1] };
    const line = lines[i];
    const { amount, item } = splitAmount(line);
    const dropped = removals.includes(name);
    // hold (long-press / right-click): just this line to the list, AS SCALED,
    // or drop it from this version (the tweak pipeline recomputes the figures)
    const shop = live ? () => app.addToShoppingList([line], sourceName) : null;
    const drop = live ? () => app.toggleIngredientRemoval(name) : null;
    // HIS PRODUCT ON THIS LINE (mockup 109): named under it, and a tap on the
    // line opens the product sheet for it
    const linked = live && st.recipeLineProducts?.id === id ? st.recipeLineProducts.lines?.[lineKey(name)] || null : null;
    return {
      key: `${i}-${name}`, line, amount, item, raw: name, dropped, shop, drop,
      product: linked?.product ? shelfName(linked.product) : null,
      // every version's lines too (8 Dec: his eggs could not be seen or
      // changed on the four-egg version)
      openProduct: live ? () => app.openProductSheet(id, name) : null,
      hold: live ? { title: line, items: [
        { label: 'Add just this to the shopping list', run: shop },
        { label: dropped ? 'Keep it in this version' : 'Drop it from this version', run: drop },
      ] } : null,
    };
  });
  const buyable = items.filter((it) => !it.group && !it.dropped);
  const method = (live ? effMethod : demo.steps || []).map((text, i) => ({ n: i + 1, text }));

  const prepMin = live ? live.prepMin ?? null : demo.prepMin ?? null;
  const cookMin = live ? live.cookMin ?? null : demo.cookMin ?? null;
  const source = sourceOf(live ? live.source : demo.source);
  const saveMeta = live ? (patch) => app.saveRecipeMeta(id, patch) : null;
  // each absent value is simply not drawn; Serves, Prep and Cook set in place
  const meta = [];
  const serves = servesText(scalable.servings ?? base, scalable.makes);
  if (serves) meta.push({ key: 'serves', glyph: 'serves', text: serves, value: base, field: 'servings', label: 'Serves', unit: base === 1 ? 'serving' : 'servings', min: 1, max: 99, step: 1 });
  if (prepMin != null) meta.push({ key: 'prep', glyph: 'prep', text: `Prep ${fmtMinutes(prepMin)}`, value: prepMin, field: 'prepMin', label: 'Prep', unit: 'min', min: 0, max: 1440, step: 5 });
  if (cookMin != null) meta.push({ key: 'cook', glyph: 'cook', text: `Cook ${fmtMinutes(cookMin)}`, value: cookMin, field: 'cookMin', label: 'Cook', unit: 'min', min: 0, max: 1440, step: 5 });
  if (source) meta.push({ key: 'source', glyph: source.reel ? 'reel' : 'link', text: shortSourceLabel(source.label) || source.label, url: source.url });
  // what he could still say about it, offered once (the ⋯ sheet), never as dashes
  const unset = [
    base == null && { field: 'servings', label: 'Serves', unit: 'servings', value: null, min: 1, max: 99, step: 1 },
    prepMin == null && { field: 'prepMin', label: 'Prep', unit: 'min', value: null, min: 0, max: 1440, step: 5 },
    cookMin == null && { field: 'cookMin', label: 'Cook', unit: 'min', value: null, min: 0, max: 1440, step: 5 },
  ].filter(Boolean);

  const m = effMacros || (demo ? { p: demo.p, c: demo.c, f: demo.f, kcal: demo.kcal } : null);
  const photoUrl = live ? (st.liveRecipePhotoUrls?.[id] || null) : null;
  return {
    id, name: r.name, live: !!live, demo: !!demo,
    category: categoryLabel,
    version: activeAlt ? activeAlt.label : null,
    description: live && !activeAlt ? live.description || null : null,
    hero: {
      photoUrl,
      // JUST BROUGHT IN FROM A REEL (15 Oct, the motion set's image reveal):
      // his inbox's own filing of this recipe, minutes ago, says so; the
      // photo then opens behind slats once (src/motion/recipeReveal.js)
      reveal: live ? revealFor({ inboxItems: st.liveInbox?.items, recipeId: id, source, photoUrl }) : null,
      busy: live ? !!st.recipePhotoUploadBusy?.[id] : false,
      onFile: live ? (e) => app.onRecipePhotoFile(id, e.target.files) : null,
    },
    meta,
    setMeta: saveMeta,
    unset: live ? unset : [],
    source,
    // per serving, and never scaled with the batch
    macros: m && !macrosPending ? { p: Math.round(m.p), c: Math.round(m.c), f: Math.round(m.f), kcal: Math.round(m.kcal), raw: m } : null,
    pending: macrosPending ? { add: extra.addMacros || null } : null,
    scale: base ? {
      base, servings, factor, changed: servings !== base,
      noun: scaleNoun(scalable.makes, servings),
      baseNoun: scaleNoun(scalable.makes, base),
      inc: () => setN(servings + 1),
      dec: servings > 1 ? () => setN(servings - 1) : null,
      reset: () => app.setState({ recipeScaleView: null }),
    } : null,
    ingredients: items,
    // how many lines carry his product: said once, under the macros
    products: live && !activeAlt && st.recipeLineProducts?.id === id ? (() => {
      const lns = items.filter((it) => !it.group);
      const n = lns.filter((it) => it.product).length;
      const unit = scaleNoun(scalable.makes, 1) || 'serving';
      return { line: `Per ${unit} · ${n} of ${lns.length} ${lns.length === 1 ? 'line' : 'lines'} from your products${n < lns.length ? `, ${lns.length - n} estimated` : ''}`, linked: n, total: lns.length };
    })() : null,
    productSheet: live && st.productSheet?.recipeId === id ? productSheetOf(app, st.productSheet, id, live, { st, activeAlt }) : null,
    productReceipt: live && st.productReceipt?.id === id ? { ...st.productReceipt, undo: st.productReceipt.recordId ? () => app.undoProductLink(id) : null }
      : live && !activeAlt ? movedReceipt(app, st, id) : null,
    // what each number was before his choice moved it (mockup 141 frame 5)
    was: live && !activeAlt ? movedWas(st, id) : null,
    method,
    shopping: live ? {
      count: extra.wholeItem ? 1 : buyable.length,
      scaled: factor !== 1,
      // the batch he is LOOKING AT: the scaled lines, dropped ones left out
      lines: extra.wholeItem ? [live.name] : buyable.map((it) => it.line),
      // Add all leaves the receipt in the page (mockup 142); one line, a pill
      add: () => app.addToShoppingList(extra.wholeItem ? [live.name] : buyable.map((it) => it.line), sourceName, { receipt: true }),
      whole: !!extra.wholeItem,
      // every line already on the list for this recipe (mockup 118)
      allOn: (() => { const ls = extra.wholeItem ? [live.name] : buyable.map((it) => it.line); return ls.length > 0 && alreadyOn(st.liveShoppingList?.items, ls, sourceName).missing.length === 0; })(),
    } : null,
    // ALREADY ON THE LIST (mockup 118): the ask for this recipe, and the one
    // held line's confirm, drawn by the recipe page
    shopAsk: live && st.shopAsk && st.shopAsk.source === sourceName ? {
      ...st.shopAsk,
      total: st.shopAsk.lines.length,
      choose: (k) => app.shopAskChoose(k),
    } : null,
    // EVERY LINE, ACCOUNTED FOR (mockup 142): what this recipe's Add all put
    // on his list, line by line, and where it has reached
    shopReceipt: live && st.shopReceipt && st.shopReceipt.source === sourceName ? (() => {
      const v = receiptView(st.shopReceipt);
      return v && {
        ...v,
        key: st.shopReceipt.key,
        show: () => app.expandShopReceipt(),
        open: () => app.openListFromReceipt(),
        undo: () => app.undoShopReceipt(),
      };
    })() : null,
    shopAskLine: live && st.shopAskLine && st.shopAskLine.source === sourceName ? {
      ...st.shopAskLine,
      choose: (k) => app.shopAskLineChoose(k),
    } : null,
    log: extra.log || null,
    logNote: live ? (macrosPending ? 'Add its macros first. Nova won’t log a meal as zero.' : null) : 'Demo recipe: logging needs Nova connected to your Mac.',
    notes: live && !activeAlt ? live.notes || [] : [],
  };
}

// the standard rotation slots' chip letter and hue; shared with the capture
// receipt's slot picker (mockup 146), which must wear the same colours
export { ROTATION_SLOT_DEFS };

export function valsRecipes(app, ctx) {
  const st = app.state;

  const usingLiveRecipes = !!st.liveRecipes;
  // The demo bank is demoMode's alone (the Fuel audit, finding 13). A live
  // session whose recipes are loading, unreachable, missing or genuinely
  // empty says which, and never borrows the showcase fixtures to fill the gap.
  const recipeBank = recipeBankState({ demoMode: ctx.demoMode, liveRecipes: st.liveRecipes, connectionStatus: st.connectionStatus, recipesEmpty: st.liveRecipesEmpty });
  const RECIPE_CATEGORY_LABEL = { 'CORE DAILY MEALS': 'Core', 'ROTATION / SWAP MEALS': 'Rotation', TREATS: 'Treats' };
  const RECIPE_HUES = ['216,181,115', '138,106,209', '107,229,245', '201,111,111', '90,168,124'];

  const filters = usingLiveRecipes ? ['All', 'Core', 'Rotation', 'Treats'] : recipeBank === 'demo' ? ['All', 'High protein', 'Quick', 'Batch'] : [];

  // daily rotation — which real recipe fills each meal slot, and the day's macro total
  const rotation = st.liveRotation;
  const profile = st.liveRecipeProfile;
  // THE DAY IN VIEW DECIDES WHAT "EATEN" MEANS (3 Oct 2026). The rotation
  // remembers today's ticks only; while the log shows a past day, a dish
  // reads ticked when THAT day's log holds it, and a tick lands there
  // (app.tickRotation routes it). Today, the rotation's own ticks stand.
  const pastDayEntries = st.foodLogDate ? (st.liveFoodLogView?.entries || []) : null;
  const eatenOn = (slot, d) => (pastDayEntries ? rotationTickedIn(pastDayEntries, slot, d?.id) : !!d?.eaten);
  // Deliberately avoids cyan/gold/purple/green — those are the P/C/F/kcal
  // macro colors, so a slot title in one of those would clash with the
  // macro reading right below it in the same card.
  const SLOT_DEFS = ROTATION_SLOT_DEFS;
  // ROTATION v2 (7 Sep): the slot list is the standard slots plus any extra
  // meals he has added — the server's `order` and `labels` are the truth;
  // SLOT_DEFS only supplies a hue and a chip letter for the standard ones.
  // 12 Oct: Pre-workout + Meal 1-3, then the "+" meals and snacks.
  const rotationOrder = rotation?.order || SLOT_DEFS.map((s) => s.key);
  // a snack and a post-workout wear a hue of their own (mockup 147), on the tile,
  // the day bar and the week alike; any other meal he adds keeps the shared one
  const slotDefFor = (key) => slotDef(key, rotation?.labels?.[key] || key);
  // the meals with no place today (lib/rotation.js), less any he opened anyway
  const opened = st.mealsOpened && st.mealsOpened.date === rotation?.today?.date ? st.mealsOpened.slots : [];
  const offNow = new Set(st.foodLogDate ? [] : (rotation?.today?.off || []).filter((k) => !opened.includes(k)));
  // an EMPTY legacy Extra slot stays hidden: the server no longer sends one,
  // but a rotation cached on his phone from before 13 Oct still might
  const rotationExtraVisible = st.rotationShowExtra || !!rotation?.slots?.extra;
  const visibleSlotDefs = rotationOrder.map(slotDefFor).filter((s) => s.key !== 'extra' || rotationExtraVisible);
  const rotationSlots = visibleSlotDefs.map((s) => {
    const filled = rotation?.slots?.[s.key] || null;
    const options = rotation?.options?.[s.key] || (filled ? [filled] : []);
    const many = options.length > 1;
    return {
      key: s.key,
      name: s.name,
      hue: s.hue,
      letter: s.label,
      off: offNow.has(s.key),
      custom: !!s.custom,
      recipeName: filled ? filled.name : null,
      // filled.macros is null only for a recipe whose macros are not set yet
      // (rotation.js refuses to add one; a hand-edited file could still hold it)
      p: filled?.macros ? Math.round(filled.macros.p) : null,
      c: filled?.macros ? Math.round(filled.macros.c) : null,
      f: filled?.macros ? Math.round(filled.macros.f) : null,
      kcal: filled?.macros ? Math.round(filled.macros.kcal) : null,
      consumed: filled ? eatenOn(s.key, filled) : false,
      variant: filled?.variant || null,
      // the fridge: how many cooked portions of the FOCUSED dish are left
      // (null = he has never counted it); zero reads red
      portionsLeft: filled?.portionsLeft ?? null,
      out: !!filled?.out,
      // several options: which is in focus, and the flick between them
      optionCount: options.length,
      focusIndex: Math.max(0, options.findIndex((d) => d.focus)),
      eatenCount: options.filter((d) => eatenOn(s.key, d)).length,
      prev: many ? () => app.cycleRotationFocus(s.key, -1) : null,
      next: many ? () => app.cycleRotationFocus(s.key, 1) : null,
      // A VARIANT BELONGS TO THE DISH, NOT THE SLOT (7 Sep 2026). The server
      // has always keyed overrides by recipe id; before today the UI could
      // only reach the focused one, so swapping "the snack" meant swapping
      // whichever snack happened to be in focus. Now every option carries its
      // own variant and its own swap menu (hold the row).
      options: options.map((d) => {
        const recipe = (st.liveRecipes || []).find((r) => r.id === d.id);
        const alts = (recipe?.alternates || []).filter((a) => a.id !== d.variantId);
        const eaten = eatenOn(s.key, d);
        return {
          id: d.id, name: d.name, focus: !!d.focus, eaten,
          p: Math.round(d.macros?.p || 0), kcal: Math.round(d.macros?.kcal || 0),
          c: Math.round(d.macros?.c || 0), f: Math.round(d.macros?.f || 0),
          portionsLeft: d.portionsLeft ?? null, out: !!d.out,
          variant: d.variant || null, variantId: d.variantId || null, alts,
          focusIt: () => app.setRotationFocus(s.key, d.id),
          tick: () => app.tickRotation(s.key, d.id, !eaten),
          remove: () => app.toggleRotationSlot(s.key, d.id),
          open: () => app.openRecipe(d.id),
          setVariant: (altId) => app.setRotationVariant(s.key, altId, d.id),
          onLongPress: ({ x, y }) => app.openContextMenu({
            x, y, title: `${s.name.toUpperCase()} · ${d.name.toUpperCase()}`,
            items: [
              d.focus ? null : { label: 'Make this the one that counts', hint: d.macros ? `${Math.round(d.macros.p || 0)}P · ${Math.round(d.macros.kcal || 0)} kcal` : 'macros not set', onSelect: () => app.setRotationFocus(s.key, d.id) },
              { label: eaten ? 'Mark not eaten' : 'Mark eaten', hint: d.portionsLeft != null ? `${d.portionsLeft} in the fridge` : undefined, onSelect: () => app.tickRotation(s.key, d.id, !eaten) },
              ...alts.slice(0, 3).map((a) => ({ label: `Swap → ${a.label}`, hint: a.macros ? `${Math.round(a.macros.p)}P` : undefined, onSelect: () => app.setRotationVariant(s.key, a.id, d.id) })),
              d.variantId ? { label: `Back to ${d.name}`, onSelect: () => app.setRotationVariant(s.key, null, d.id) } : null,
              { label: 'Open recipe', onSelect: () => app.openRecipe(d.id) },
              { label: `Remove from ${s.name}`, danger: true, onSelect: () => app.toggleRotationSlot(s.key, d.id) },
            ],
          }),
        };
      }),
      clearVariant: filled?.variant ? () => app.setRotationVariant(s.key, null, filled.id) : null,
      open: filled ? () => app.openRecipe(filled.id) : null,
      toggleConsumed: filled ? () => app.tickRotation(s.key, filled.id, !eatenOn(s.key, filled)) : null,
      // extra meals he added can go again once they are empty
      removeSlot: s.custom && !options.length ? () => app.removeRotationSlot(s.key) : null,
      rename: s.custom ? (label) => app.renameRotationSlot(s.key, label) : null,
      clear: filled ? () => {
        app.toggleRotationSlot(s.key, filled.id);
        if (s.key === 'extra') app.setState({ rotationShowExtra: false });
      } : null,
      // spec #13: hold a meal card for its secondary actions — variants,
      // eaten toggle, the recipe itself — direct manipulation, never a chat
      onLongPress: filled ? ({ x, y }) => {
        const recipe = (st.liveRecipes || []).find((r) => r.id === filled.id);
        const alts = (recipe?.alternates || []).filter((a) => a.id !== filled.variantId);
        app.openContextMenu({
          x, y, title: `${s.name.toUpperCase()} · ${filled.name.toUpperCase()}`,
          items: [
            { label: eatenOn(s.key, filled) ? 'Mark not eaten' : 'Mark eaten', hint: filled.macros ? `${Math.round(filled.macros.p)}P · ${Math.round(filled.macros.kcal)} kcal` : 'macros not set', onSelect: () => app.tickRotation(s.key, filled.id, !eatenOn(s.key, filled)) },
            ...alts.slice(0, 3).map((a) => ({ label: `Swap → ${a.label}`, hint: a.macros ? `${Math.round(a.macros.p)}P` : undefined, onSelect: () => app.setRotationVariant(s.key, a.id, filled.id) })),
            filled.variant ? { label: `Back to ${filled.name}`, onSelect: () => app.setRotationVariant(s.key, null, filled.id) } : null,
            { label: 'Open recipe', onSelect: () => app.openRecipe(filled.id) },
            { label: 'Clear slot', danger: true, onSelect: () => { app.toggleRotationSlot(s.key, filled.id); if (s.key === 'extra') app.setState({ rotationShowExtra: false }); } },
          ],
        });
      } : null,
    };
  });
  // SHOP THIS WEEK, ONE TAP (mockup 143 frame 9, his yes 19 Dec 2026): the
  // cart on the rotation's heading, and the receipt that grows under it.
  // Both idioms read this one view model. The cart only draws with his live
  // recipes and a connection: a week's lines are his recipes' own, never demo.
  const shopWeek = st.shopWeek;
  const rotationShop = usingLiveRecipes && rotationSlots.some((s) => s.recipeName) ? {
    open: !!shopWeek,
    dishes: () => weekDishes({ slots: rotationSlots, rotation, recipes: st.liveRecipes }),
    tap: () => app.shopThisWeek(weekDishes({ slots: rotationSlots, rotation, recipes: st.liveRecipes })),
    receipt: (() => {
      const r = shopWeek ? weekReceipt(shopWeek, app.shopWeekId(shopWeek.tap)) : null;
      return r && {
        key: shopWeek.key,
        ...r,
        dishes: r.dishes.map((d) => ({
          ...d,
          cycle: d.state === 'planned' && d.canScale ? () => app.shopWeekBatches(d.key) : null,
          again: d.state === 'skipped' ? () => app.shopWeekAgain(d.key) : null,
          takeOff: () => app.shopWeekTakeOff(d.key),
          maxBatches: d.max || MAX_BATCHES,
        })),
        open: () => app.openListFromWeek(),
        undo: () => app.undoShopWeek(),
      };
    })(),
  } : null;

  const rotTot = rotation?.totals || { p: 0, c: 0, f: 0, kcal: 0 };
  // TODAY's log always feeds the gauges — the retro view below never does.
  // Rotation meals now WRITE into the food log when ticked (source:
  // 'rotation'), so this single sum is the whole day — no join, and no
  // double-count. Legacy days logged before that change carry no rotation
  // entries, so their consumedTotals are added back once, for today only.
  const foodLogEntries = st.liveFoodLog?.entries || [];
  const sumOf = (list) => list.reduce((acc, e) => ({ p: acc.p + e.macros.p, c: acc.c + e.macros.c, f: acc.f + e.macros.f, kcal: acc.kcal + e.macros.kcal }), { p: 0, c: 0, f: 0, kcal: 0 });
  // v2: the log carries one entry per (slot, recipe); a legacy entry with no
  // recipeId covers the slot's focused dish
  const logged = new Set(foodLogEntries.filter((e) => e.source === 'rotation').map((e) => `${e.slot}|${e.recipeId || ''}`));
  const isLogged = (slot, id, focus) => logged.has(`${slot}|${id}`) || (focus && logged.has(`${slot}|`));
  // per dish: count an eaten option ONLY if the log doesn't already carry it
  const rotConsumedTot = Object.entries(rotation?.options || {}).reduce((acc, [slot, dishes]) => dishes.reduce((a, d) => (
    !d.eaten || !d.macros || isLogged(slot, d.id, d.focus) ? a : {
      p: a.p + d.macros.p, c: a.c + d.macros.c, f: a.f + d.macros.f, kcal: a.kcal + d.macros.kcal,
    }
  ), acc), { p: 0, c: 0, f: 0, kcal: 0 });
  const foodLogTot = sumOf(foodLogEntries);
  // retro tracking: when a past day is selected the log pane shows THAT
  // day's entries (loaded into liveFoodLogView); adds/removes go there too
  const viewingPastDay = !!st.foodLogDate;
  const viewEntries = viewingPastDay ? (st.liveFoodLogView?.entries || []) : foodLogEntries;
  const viewTot = viewingPastDay
    ? viewEntries.reduce((acc, e) => ({ p: acc.p + e.macros.p, c: acc.c + e.macros.c, f: acc.f + e.macros.f, kcal: acc.kcal + e.macros.kcal }), { p: 0, c: 0, f: 0, kcal: 0 })
    : foodLogTot;

  // protein gauge — tracks what's actually been marked eaten today (rotation
  // slots marked consumed, plus anything logged off-plan) rather than the
  // day's full plan, so it climbs through the day instead of sitting at the
  // planned total from the moment a meal is picked
  // Live mode NEVER invents a floor: if the vault's Profile line is missing or
  // fails to parse, the target is honestly unknown (null) — a fictional 180
  // here once meant the gauge tracked a number Hayden never set. Demo keeps
  // its scripted 180 under the demo banner.
  const proteinTarget = usingLiveRecipes ? (profile ? profile.proteinFloorG : null) : 180;
  const proteinCurrent = usingLiveRecipes ? rotConsumedTot.p + foodLogTot.p : 96;
  const proteinRatio = proteinTarget > 0 ? Math.min(1, proteinCurrent / proteinTarget) : 0;
  const proteinGap = proteinTarget != null ? Math.round(proteinTarget - proteinCurrent) : null;
  const proteinNextSlot = visibleSlotDefs.find((s) => !rotation?.slots?.[s.key]?.consumed);
  const proteinNextSlotFilled = proteinNextSlot ? rotation?.slots?.[proteinNextSlot.key] : null;

  // Search + "fits what's left": a growing bank behind three category chips
  // was becoming unbrowsable, and the genuinely useful question at 8pm is
  // "what can I still eat tonight?" — answered from his real remaining
  // kcal/protein, not a guess.
  const q = (st.recipeSearch || '').trim().toLowerCase();
  const kcalLeft = profile?.targetKcal != null ? profile.targetKcal - (rotConsumedTot.kcal + foodLogTot.kcal) : null;
  const fitsOnly = !!st.recipeFitsOnly && kcalLeft != null;
  const recipeList = usingLiveRecipes
    ? st.liveRecipes
        .filter(r => st.recipeFilter === 'All' || st.recipeFilter === 'Recent' || RECIPE_CATEGORY_LABEL[r.category] === st.recipeFilter)
        .filter(r => !q || r.name.toLowerCase().includes(q)
          || (r.ingredients || []).some(i => String(i.name || i).toLowerCase().includes(q)))
        // a recipe whose macros are not set yet can't be said to fit anything
        .filter(r => !fitsOnly || (r.macros && r.macros.kcal <= kcalLeft))
        .map((r, i) => {
          // MACROS NOT SET (recipes.js PENDING_MACROS_LINE): no numbers, no
          // bars and no Log — the card says so in gold ("not yet decided")
          // rather than drawing a 0 where the truth is "unknown"
          const pending = !r.macros;
          const m = r.macros || {};
          const tot = (m.p + m.c + m.f) || 1;
          const hue = RECIPE_HUES[i % RECIPE_HUES.length];
          const bar = (v, col) => ({ flex: String(v / tot), borderRadius: '2px', background: col });
          return { id: r.id, name: r.name, tag: RECIPE_CATEGORY_LABEL[r.category] || r.category,
            p: pending ? null : m.p, c: pending ? null : m.c, f: pending ? null : m.f, kcal: pending ? null : m.kcal, time: r.makes || '',
            // the recipe page's facts on the card: serves and time as one line,
            // the reel glyph when it came from one (no new tap targets)
            meta: cardMeta(r), reel: !!sourceOf(r.source)?.reel,
            macrosPending: pending,
            // the card carries the shared name ONLY while its overlay is shut —
            // two elements may never hold the same view-transition-name at once
            vtName: st.openRecipeId === r.id ? undefined : `recipe-${r.id}`,
            open: () => app.openRecipe(r.id),
            logIt: pending ? null : () => app.openPortionSheet({ name: r.name, macros: r.macros, source: 'recipe' }),
            photoUrl: st.liveRecipePhotoUrls[r.id] || null,
            phLabel: 'dish photo — ' + r.name.toLowerCase(),
            phStyle: { height: '104px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'repeating-linear-gradient(45deg, rgba(' + hue + ',.13) 0 8px, rgba(' + hue + ',.04) 8px 16px)' },
            pBar: pending ? null : bar(m.p, 'var(--nv-cy)'), cBar: pending ? null : bar(m.c, 'var(--nv-gold)'), fBar: pending ? null : bar(m.f, 'var(--nv-vi)'),
            // v2: a chip is lit when the recipe is one of the slot's OPTIONS;
            // tapping adds or removes it — it never replaces what is there
            slotToggles: rotationOrder.map(slotDefFor).map((s) => ({ key: s.key, label: s.custom ? s.name.slice(0, 1).toUpperCase() : s.label, title: s.name, hue: s.hue, active: (rotation?.options?.[s.key] || []).some((d) => d.id === r.id), onClick: () => app.toggleRotationSlot(s.key, r.id) })) };
        })
    : recipeBank !== 'demo' ? []
    : app.recipes.filter(r => st.recipeFilter === 'All' || r.filter === st.recipeFilter).filter(r => !q || r.name.toLowerCase().includes(q)).map(r => { // the demo bank answers the search too (15 Oct)
        const tot = r.p + r.c + r.f;
        const bar = (v, col) => ({ flex: String(v / tot), borderRadius: '2px', background: col });
        return { name: r.name, tag: r.tag, p: r.p, c: r.c, f: r.f, kcal: r.kcal, time: r.time, meta: cardMeta(r), reel: !!sourceOf(r.source)?.reel,
          open: () => app.setState({ openRecipeId: r.id, servings: 1, recipeChat: [], recipeInput: '' }),
          phLabel: 'dish photo — ' + r.name.toLowerCase(),
          phStyle: { height: '104px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'repeating-linear-gradient(45deg, rgba(' + r.hue + ',.13) 0 8px, rgba(' + r.hue + ',.04) 8px 16px)' },
          pBar: bar(r.p, 'var(--nv-cy)'), cBar: bar(r.c, 'var(--nv-gold)'), fBar: bar(r.f, 'var(--nv-vi)'), slotToggles: [] };
      });

  const liveOr = usingLiveRecipes ? (st.liveRecipes.find(r => r.id === st.openRecipeId) || null) : null;
  // if the open recipe sits in a rotation slot today, per-day variant actions apply
  // v2: the recipe may be one of several options in a slot, focused or not
  const openRecipeSlotKey = liveOr && rotation?.options
    ? (Object.entries(rotation.options).find(([, dishes]) => dishes.some((d) => d.id === liveOr.id))?.[0] || null)
    : null;
  const openRecipeSlotVariantId = openRecipeSlotKey ? (rotation.options[openRecipeSlotKey].find((d) => d.id === liveOr.id)?.variantId || null) : null;
  const or = recipeBank === 'demo' ? app.recipes.find(r => r.id === st.openRecipeId) : null;
  const sv = usingLiveRecipes ? 1 : st.servings; // no serving-scaling for live recipes — ingredients are free text, not [qty,unit] tuples

  // when viewing a live recipe, an alternate (a Nova-suggested tweak the user
  // chose to keep) can stand in for the original's macros/ingredients/method
  const activeAlt = liveOr ? (liveOr.alternates || []).find((a) => a.id === st.recipeAltSelected) || null : null;
  const effMacros = activeAlt ? activeAlt.macros : (liveOr ? liveOr.macros : null);
  // the version on screen has no macros yet — shown as "not set", never as 0
  const orMacrosPending = !!liveOr && !effMacros;
  const startMealEdit = () => app.startRecipeEdit({
    // the recipe the editor counts its lines against (mockup 141)
    recipeId: liveOr ? liveOr.id : null,
    ingredients: effIngredients.map((i) => (i.qty ? `${i.qty} ${i.name}` : i.name)),
    method: effMethod,
    macros: effMacros,
    // live recipes carry no servings field — the description often says "4 servings"; otherwise he types it
    servings: (portionsOf(liveOr)?.clash ? portionsOf(liveOr).n : 0)
      || (Number(liveOr?.servings) > 0 ? Number(liveOr.servings) : 0)
      || Number((String(liveOr?.description || liveOr?.desc || liveOr?.summary || '').match(/(\d+)\s*serv/i) || [])[1])
      || (orMacrosPending ? Number((String(liveOr?.makes || '').match(/(\d+)/) || [])[1]) : 0) || 1,
    // blank macro fields mean "still not set", never zero (commitRecipeEdit)
    pending: orMacrosPending,
    // what one serving is called ("6 meals"), for the editor's sums
    servingsNoun: portionsOf(liveOr)?.clash ? portionsOf(liveOr).noun : liveOr?.makes ? scaleNoun(liveOr.makes, 2) : null,
  });
  const effIngredients = activeAlt ? activeAlt.ingredients.map((name) => ({ qty: '', name })) : (liveOr ? liveOr.ingredients : []);
  const effMethod = activeAlt ? activeAlt.method : (liveOr ? liveOr.method : []);

  const earnedKcal = earnedOn(st.liveEarned, localDateISO());
  // shared with valsMission (protein gauge + the home BODY strip's fuel tile —
  // same eaten-today truth as the Recipes EATEN TODAY strip)
  Object.assign(ctx, { usingLiveRecipes, rotation, profile, proteinTarget, proteinCurrent, proteinRatio, proteinGap, proteinNextSlot, proteinNextSlotFilled,
    kcalCurrent: rotConsumedTot.kcal + foodLogTot.kcal,
    // today's target carries any calories he earned; past days and the week keep the plain one
    earnedKcal, earnedLabel: earnedWords(st.liveEarned, localDateISO()), targetKcal: profile ? profile.targetKcal + earnedKcal : null });
  // A BREAK IN THE LOG (mockup 143): one reading for Home's card, the
  // protein nudges that stand down, and Fuel's plate. Live only: demo has no
  // log to have gone quiet, and a cold start knows nothing yet.
  const foodGapNow = usingLiveRecipes && !ctx.demoMode ? gapFromState(st, localDateISO(), { targetKcal: profile?.targetKcal ?? null }) : null;
  Object.assign(ctx, { foodGap: foodGapNow, foodQuiet: !!(foodGapNow && (foodGapNow.active || foodGapNow.onBreak)) });

  // PICK IT UP (his reel, 26 Sep): "500 kcal and 50 g protein left, I'm out,
  // what do I get?" — every chain and supermarket item that fits. Nova already
  // knows both numbers, so the finder opens PREFILLED from the same kcalLeft
  // and proteinGap the hero draws; nothing here is a second reading of the day.
  const pickItUp = (() => {
    const available = usingLiveRecipes;
    const prefill = {
      kcal: kcalLeft != null ? Math.max(0, Math.round(kcalLeft)) : null,
      p: proteinTarget != null && proteinGap != null ? Math.max(0, proteinGap) : null,
    };
    const budget = eatOutBudget(st, prefill);
    const params = eatOutParams(st, prefill);
    const summary = st.liveEatOut;
    const res = st.eatOutResults;
    const kcalTarget = profile?.targetKcal ?? null;
    const carbTarget = profile?.carbTargetG ?? null;
    const fatTarget = profile?.fatTargetG ?? null;
    const numOf = (s) => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : null);
    // each ring's arc is the figure against today's own denominator; carbs
    // and fat have none today (his profile carries no split), so a typed cap
    // draws a full ring in its hue — "a limit is set" — and a blank one is
    // the dashed gap, never a zero
    const ring = (key, label, hue, target) => {
      const n = numOf(budget[key]);
      const state = n == null ? 'gap' : 'arc';
      const pct = n == null ? 0 : target > 0 ? Math.max(0, Math.min(100, Math.round((n / target) * 100))) : 100;
      return {
        key, label, hue, value: budget[key], pct, state,
        prefilled: budget.prefilled[key],
        source: n == null ? 'blank' : budget.prefilled[key] ? 'from today' : 'yours',
        of: target > 0 ? target : null,
        set: (val) => app.setEatOutBudget(key, val, prefill),
      };
    };
    const rings = [
      ring('kcal', 'kcal', 'var(--nv-good)', kcalTarget),
      ring('p', 'protein', 'var(--nv-cy)', proteinTarget),
      ring('c', 'carbs', 'var(--nv-gold)', carbTarget),
      ring('f', 'fat', 'var(--nv-vi)', fatTarget),
    ];
    const selected = new Set(st.eatOutBrands || []);
    const brands = (summary?.brands || [])
      .filter((b) => (st.eatOutKind || 'all') === 'all' || b.kind === st.eatOutKind)
      // a brand with nothing in it has nothing to offer a chip; a brand whose
      // last refresh failed still searches (its old items are real) but says
      // so on the chip — never quietly fresh
      .filter((b) => b.count > 0)
      .map((b) => ({ key: b.key, name: b.name, kind: b.kind, count: b.count, active: selected.has(b.key), stale: !!b.lastError,
        title: b.lastError ? `${b.count} items · last refresh failed: ${b.lastError}` : `${b.count} items`,
        toggle: () => app.toggleEatOutBrand(b.key, prefill) }));
    const macroBar = (m) => {
      const tot = (m.p + m.c + m.f) || 1;
      const bar = (v, col) => ({ flex: String(v / tot), borderRadius: '2px', background: col });
      return { pBar: bar(m.p, 'var(--nv-cy)'), cBar: bar(m.c, 'var(--nv-gold)'), fBar: bar(m.f, 'var(--nv-vi)') };
    };
    const fitOf = (fit) => ({
      kcalUse: fit?.kcalUse ?? null,
      proteinHit: fit?.proteinHit ?? null,
      proteinGap: fit?.proteinGap != null ? Math.round(fit.proteinGap) : null,
    });
    const macrosOf = (m) => ({ p: Math.round(m?.p || 0), c: Math.round(m?.c || 0), f: Math.round(m?.f || 0), kcal: Math.round(m?.kcal || 0) });
    const mapItem = (it) => {
      const macros = macrosOf(it.macros);
      return {
        id: it.id, name: it.name, brand: it.brand, brandKey: it.brandKey,
        kind: it.kind === 'supermarket' ? 'Supermarket' : 'Takeaway',
        serve: it.serve || (it.grams ? `${it.grams} g` : ''),
        macros, ...fitOf(it.fit), ...macroBar(macros),
        log: () => app.logEatOut(it),
      };
    };
    const results = (res?.items || []).map(mapItem);
    const pairs = (res?.pairs || []).map((pr, i) => {
      const macros = macrosOf(pr.macros);
      return {
        id: `pair-${i}-${(pr.items || []).map((x) => x.id).join('+')}`,
        items: (pr.items || []).map(mapItem),
        macros, ...fitOf(pr.fit), ...macroBar(macros),
        log: () => app.logEatOut(pr),
      };
    });
    const count = res?.count ?? (results.length + pairs.length);
    const catalogueEmpty = res ? !!res.catalogueEmpty : summary ? !(summary.total > 0) : false;
    // the catalogue's own receipt: how many, how many chains, when, from where
    const fmtDay = (iso) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? dtf('en-AU', { day: 'numeric', month: 'short' }).format(d) : null; };
    const sourceWords = [...new Set((summary?.brands || []).map((b) => b.source?.kind))]
      .map((k) => (k === 'off' ? 'Open Food Facts' : k === 'pdf' ? 'the chains’ own sheets' : k === 'site' ? 'the chains’ own menu data' : null)).filter(Boolean);
    const summaryLine = summary && summary.total > 0
      ? `${summary.total.toLocaleString()} items · ${summary.brands.length} brand${summary.brands.length === 1 ? '' : 's'}${fmtDay(summary.updatedAt) ? ` · fetched ${fmtDay(summary.updatedAt)}` : ''}${sourceWords.length ? `, from ${sourceWords.join(' and ')}` : ''}`
      : '';
    const countLine = summary && summary.total > 0 ? `${summary.total.toLocaleString()} items · ${summary.brands.length} brand${summary.brands.length === 1 ? '' : 's'}` : '';
    let emptyLine = '';
    if (catalogueEmpty) emptyLine = 'No catalogue yet, so there is nothing to search.';
    else if (!eatOutHasBudget(params)) emptyLine = prefill.kcal == null && prefill.p == null
      ? 'No calorie or protein target is set, so there is nothing to prefill. Type a budget.'
      : 'The budget is blank. Type at least one figure.';
    else if (res && !results.length && !pairs.length) {
      const pNum = Number(params.p);
      // at 8am the whole day's protein is still to go, and no single thing
      // on a shelf carries 120 g of it — say that, rather than leave a
      // silence that reads as "the catalogue is useless"
      emptyLine = params.kcal === '0'
        ? 'Today’s calories are spent. Type a budget to look anyway.'
        : pNum >= 60 && st.eatOutMode !== 'pairs'
          ? `Nothing on its own gets near ${Math.round(pNum)} g protein. Try Pairings, or type the protein for this one meal.`
          : 'Nothing in the catalogue fits that budget.';
    }
    return {
      available,
      open: !!st.eatOutOpen,
      toggle: () => (st.eatOutOpen ? app.setState({ eatOutOpen: false }) : app.openEatOut(prefill)),
      // the collapsed row's two rings: what is left of today, drawn
      glance: {
        kcal: prefill.kcal, kcalPct: prefill.kcal != null && kcalTarget > 0 ? Math.min(100, Math.round((prefill.kcal / kcalTarget) * 100)) : null,
        p: prefill.p, pPct: prefill.p != null && proteinTarget > 0 ? Math.min(100, Math.round((prefill.p / proteinTarget) * 100)) : null,
      },
      noTargets: prefill.kcal == null && prefill.p == null,
      budget, rings,
      brands,
      missing: (summary?.missing || []).map((m) => ({ name: m.name, why: m.why })),
      kind: st.eatOutKind || 'all',
      setKind: (k) => app.setEatOutKind(k, prefill),
      mode: st.eatOutMode || 'single',
      setMode: (m) => app.setEatOutMode(m, prefill),
      busy: !!st.eatOutBusy,
      searched: !!res,
      results, pairs, count, catalogueEmpty,
      summaryLoaded: !!summary,
      summaryLine, countLine,
      refresh: () => app.refreshEatOut(),
      refreshing: !!st.eatOutRefreshJob,
      emptyLine,
    };
  })();

  // THE RECIPE PAGE — one view model, both idioms (buildRecipePage above)
  const recipePage = buildRecipePage(app, st, {
    live: liveOr, demo: liveOr ? null : or || null, activeAlt, effIngredients, effMethod, effMacros,
    macrosPending: orMacrosPending,
    categoryLabel: liveOr ? (RECIPE_CATEGORY_LABEL[liveOr.category] || liveOr.category || null) : (or ? or.tag : null),
    extra: {
      addMacros: orMacrosPending ? startMealEdit : null,
      wholeItem: !!liveOr && effIngredients.length === 0 && effMethod.length === 0,
      // Log a portion: the existing portion sheet, on the version he is looking at
      log: liveOr && !orMacrosPending ? () => app.openPortionSheet({
        name: activeAlt ? `${liveOr.name} (${activeAlt.label})` : liveOr.name,
        macros: activeAlt?.macros || liveOr.macros,
        source: 'recipe',
      }) : null,
    },
  });

  return {
    recipePage,
    pickItUp,
    // recipes
    recipesHeaderLabel: usingLiveRecipes ? `${st.liveRecipes.length} recipes · live from Obsidian`
      : recipeBank === 'demo' ? `${app.recipes.length} recipes · demo data`
      : recipeBank === 'empty' ? '0 recipes · live from Obsidian'
      : recipeBank === 'loading' ? 'Recipes · loading' : 'Recipes · not loaded',
    // what the grid is showing: 'live' | 'demo' draw cards; 'loading' draws
    // the grid's skeleton; the rest draw one honest line in its place
    recipeBankState: recipeBank,
    recipeBankNote: RECIPE_BANK_COPY[recipeBank] || null,
    recipeFilters: filters.map(f => ({ label: f, go: () => app.setState({ recipeFilter: f }), active: st.recipeFilter === f })),
    recipeSearch: st.recipeSearch || '',
    setRecipeSearch: (e) => app.setState({ recipeSearch: typeof e === 'string' ? e : e.target.value }),
    // "what can I still eat tonight?" — from real remaining kcal, or hidden
    // entirely when no target is set (never invent a budget)
    recipeFitsAvailable: usingLiveRecipes && kcalLeft != null,
    recipeFitsOn: !!st.recipeFitsOnly,
    recipeFitsLabel: kcalLeft != null ? `FITS ${Math.max(0, Math.round(kcalLeft))} KCAL LEFT` : '',
    toggleRecipeFits: () => app.setState({ recipeFitsOnly: !st.recipeFitsOnly }),
    recipeCount: recipeList.length,
    recipeList,

    // today-so-far strip at the top of Recipes: everything actually marked
    // eaten (rotation slots consumed + off-plan log), same truth as the home
    // protein gauge but with all four macros at a glance
    dayMacros: usingLiveRecipes ? {
      p: Math.round(rotConsumedTot.p + foodLogTot.p),
      c: Math.round(rotConsumedTot.c + foodLogTot.c),
      f: Math.round(rotConsumedTot.f + foodLogTot.f),
      kcal: Math.round(rotConsumedTot.kcal + foodLogTot.kcal),
      proteinTarget,
      proteinPct: proteinTarget ? Math.min(100, Math.round(((rotConsumedTot.p + foodLogTot.p) / proteinTarget) * 100)) : null,
      targetKcal: profile ? profile.targetKcal + earnedKcal : null,
    } : null,

    // the redesigned Fuel hero: ring + coloured macros + the gap-fill line
    // ("54g to go — dinner covers 44, the pouch does the last 10") — the
    // feature he called out as loved; deterministic, always honest
    // TRAINING × FUEL — the cross-reference agent's card on the Fuel screen
    // (mockup v2): the sharpest finding with the draft action. Hidden when
    // the agent has nothing true to say — never filler.
    askWeekCalories: usingLiveRecipes && st.liveNutritionWeek?.calWeek ? () => app.askAboutWeekCalories(st.liveNutritionWeek.calWeek) : null,
    askProteinVerdict: usingLiveRecipes ? () => app.openVerdict('protein') : null,
    fuelCross: (() => {
      if (!usingLiveRecipes) return null;
      const xc = st.liveFuelCross;
      // a source the agent could not read is the one thing this card must
      // never hide — hidden used to mean "all clear", and "couldn't check"
      // was indistinguishable from it
      if (xc?.couldntLook) return { couldntLook: true, line: `${xc.couldntLook}. Not a clean bill — fix the source, or distrust the silence.`, draft: null };
      const f = (xc?.findings || [])[0];
      if (!f) return null;
      return {
        couldntLook: false,
        line: f.line,
        severity: f.severity || 'medium',
        // THE PAYLOAD OF A FIVE-LINE PARAGRAPH IS TWO NUMBERS (finding 15).
        // "training days average 2,065 kcal against the 2,668 target" is one
        // comparison and one distance, and §2b r7 says a number gets a form.
        // Every finding in server/lib/fuelCross.js carries its own `data`
        // with the pair already computed, so this is a lookup, not a parse of
        // the prose. A kind whose payload ISN'T two comparable magnitudes
        // (post-training, floor-pattern — those are "N of M days") returns
        // null and the card stays prose, rather than drawing a bar chart of
        // a ratio it would be lying about.
        bars: crossBars(f.data, f.metric),
        draft: () => { app.navigate('workouts', { trainTab: 'coach' }); app.doCoach(`Your fuel cross-check flags: ${f.line} Draft the concrete fix — a rotation swap, a target change, whatever actually closes it — as a proposal I can approve.`); },
      };
    })(),
    fuelHero: usingLiveRecipes && proteinTarget != null ? (() => {
      const gap = Math.max(0, Math.round(proteinTarget - proteinCurrent));
      const unconsumed = Object.entries(rotation?.slots || {})
        .filter(([, r]) => r && !r.consumed && r.macros)
        .map(([slot, r]) => ({ slot, name: r.name, p: Math.round(r.macros.p) }))
        .sort((a, b) => b.p - a.p);
      let gapText;
      if (gap === 0) gapText = 'Protein floor hit — everything above is bonus.';
      else if (!unconsumed.length) gapText = `${gap}g protein to go — nothing left in the rotation; the bank's FITS filter has options.`;
      else {
        const picks = [];
        let need = gap;
        for (const m of unconsumed) { if (need <= 0) break; picks.push(m); need -= m.p; }
        const cover = picks.map((m) => `${m.slot} covers ${m.p}`).join(', ');
        gapText = need <= 0
          ? `${gap}g to go — ${cover}${picks.length && picks[picks.length - 1].p >= need + picks[picks.length - 1].p ? '' : ''}.`
          : `${gap}g to go — ${cover}, still ${need}g short: add something from the bank.`;
      }
      // THE THREE MACROS, AS THREE CONCENTRIC ARCS (aesthetic review 22 Sep,
      // finding 15). The hues are fixed on this screen and pinned by
      // foodLogSurface.test.js — protein cyan, carbs gold, fat violet, the
      // same three these macros wear on every quick-log card — so the order
      // here IS the drawing order, outermost first.
      //
      // A macro with NO TARGET draws NO ARC. His profile carries exactly
      // four keys (parseProfile in server/lib/recipes.js: proteinFloorG,
      // targetKcal, weightKg, heightCm) and a carb or fat target is not one
      // of them, so today only protein has a denominator. Deriving one from
      // the kcal remainder would be Nova claiming a split he never set. The
      // reads below name the keys the Intake would write if it ever did, so
      // the arcs light the day the collection grows them.
      const carbTarget = profile?.carbTargetG ?? null;
      const fatTarget = profile?.fatTargetG ?? null;
      // A GAP IS A DASHED RING, NEVER A ZERO (§2b r2). RingTile has drawn it
      // that way since 5 Sep; the Fuel hero was the one ring in the app
      // still painting a solid dim circle at 0 of 150, which reads as a bad
      // day rather than a day nothing has been logged on. `hero` is the
      // outer ring, which owns a background track and therefore always draws
      // SOMETHING — an unknown target makes it a gap; an inner arc with no
      // target simply is not there.
      const macroState = (eaten, target, hero) => {
        if (!(target > 0)) return hero ? 'absent' : 'none';
        return eaten > 0 ? 'arc' : 'absent';
      };
      const macro = (key, name, hue, eaten, target, hero) => ({
        key, name, hue, eaten, target,
        state: macroState(eaten, target, hero),
        pct: target > 0 ? Math.min(100, Math.round((eaten / target) * 100)) : null,
      });
      const cEaten = Math.round(rotConsumedTot.c + foodLogTot.c);
      const fEaten = Math.round(rotConsumedTot.f + foodLogTot.f);
      return {
        p: Math.round(proteinCurrent), target: proteinTarget,
        pct: Math.min(100, Math.round((proteinCurrent / proteinTarget) * 100)),
        kcal: Math.round(rotConsumedTot.kcal + foodLogTot.kcal),
        kcalTarget: profile?.targetKcal ?? null,
        // THE CALORIE RING (his ask, 26 Sep: "a ring for both calories and
        // protein"). Calories used to be only the figure inside the macro
        // ring, so the one number he budgets against had no form. It is its
        // own ring now, in the calorie green; past the target the arc stays
        // full and turns warn, because over is a verdict, not more progress.
        // No target, or nothing logged, is the dashed gap, never a zero arc.
        kcalRing: (() => {
          const eaten = Math.round(rotConsumedTot.kcal + foodLogTot.kcal);
          const target = profile?.targetKcal ?? null;
          const over = target > 0 && eaten > target;
          return {
            eaten, target,
            state: target > 0 && eaten > 0 ? 'arc' : 'absent',
            pct: target > 0 ? Math.min(100, Math.round((eaten / target) * 100)) : 0,
            hue: over ? 'var(--nv-warn)' : 'var(--nv-good)',
            over,
          };
        })(),
        c: cEaten,
        f: fEaten,
        kcalLeft: kcalLeft != null ? Math.max(0, Math.round(kcalLeft)) : null,
        gapText,
        macros: [
          macro('p', 'Protein', 'var(--nv-cy)', Math.round(proteinCurrent), proteinTarget, true),
          macro('c', 'Carbs', 'var(--nv-gold)', cEaten, carbTarget, false),
          macro('f', 'Fat', 'var(--nv-vi)', fEaten, fatTarget, false),
        ],
      };
    })() : null,

    // daily rotation — real meal-slot picks + aggregate macros, live only
    rotationVisible: usingLiveRecipes,
    rotationSlots,
    rotationTotals: { p: Math.round(rotTot.p), c: Math.round(rotTot.c), f: Math.round(rotTot.f), kcal: Math.round(rotTot.kcal) },
    rotationTargetKcal: profile ? profile.targetKcal : null,
    rotationProteinFloor: profile ? profile.proteinFloorG : null,
    // the old + 4TH MEAL button is retired (7 Sep): ADD A MEAL below covers it and names the meal; the legacy extra slot still shows once it holds something
    rotationShowExtraButton: false,
    // v2: a meal beyond the five — the button is on the strip itself, so he can find it
    rotationShop,
    rotationAddMeal: usingLiveRecipes ? (label) => app.addRotationSlot(label) : null,
    showExtraMealSlot: () => app.setState({ rotationShowExtra: true }),

    // off-plan food log — quick-add anything eaten that wasn't a rotation
    // recipe, so the protein tracker reflects reality rather than just the plan
    foodLogVisible: usingLiveRecipes,
    // the week at a glance — calendar-true days from the archive (all four
    // macros), rendered with the same component the voice panel uses
    fuelWeek: usingLiveRecipes ? (st.liveNutritionWeek || null) : null,
    // the pane renders the SELECTED day (today by default, a past day when
    // the retro strip picks one) — gauges elsewhere stay on today's numbers
    // THE ITEMISED PLATE — the lines a photo or a sentence produced, kept
    // instead of collapsed, each one droppable on its own (the entry's total
    // is the server's sum of them, so the arithmetic can never drift).
    foodLogEntries: viewEntries.map((e) => ({
      id: e.id, time: e.time, name: e.name,
      items: (e.items || []).map((it) => ({
        id: it.id, name: it.name, grams: it.grams || null,
        // a line nobody had figures for has none to round (it once took the page down)
        macros: itemMacros(it.macros ? it : { unmatched: true }),
        source: it.source || null, sourced: !!it.sourced,
        remove: () => app.deleteFoodLogItem(e.id, it.id),
      })),
      p: Math.round(e.macros.p), c: Math.round(e.macros.c), f: Math.round(e.macros.f), kcal: Math.round(e.macros.kcal),
      // the figures to save, log again or edit: 0.6 g is not 1 g
      exact: { p: e.macros.p, c: e.macros.c, f: e.macros.f, kcal: e.macros.kcal },
      // every row comes off: a rotation row un-ticks its slot for that day
      // (app.removeFoodLogRow), any other is the delete with its Undo
      remove: () => app.removeFoodLogRow(e),
      fromRotation: e.source === 'rotation',
      edited: !!e.edited,
      // logged with no Mac, waiting in the Outbox (outboxOverlay.js)
      queued: isQueuedId(e.id) ? QUEUED_WORDS : null,
      edit: () => app.startFoodEntryEdit({ id: e.id, name: e.name, p: tenth(e.macros.p), c: tenth(e.macros.c), f: tenth(e.macros.f), kcal: Math.round(e.macros.kcal) }),
      editing: st.foodEditId === e.id,
    })),
    // one tap back from a line he dropped, or a whole meal — visible, not
    // just a toast. Both ride the same 30-second window; the newest first.
    foodLogUndos: [
      st.foodItemUndo ? {
        key: 'item', at: st.foodItemUndo.at || 0,
        label: `Undo — put ${st.foodItemUndo.item?.name || 'that line'} back`,
        run: () => app.undoFoodLogItem(),
      } : null,
      st.foodEntryUndo ? {
        key: 'entry', at: st.foodEntryUndo.at || 0,
        label: `Undo — put ${st.foodEntryUndo.entry?.name || 'that meal'} back`,
        run: () => app.undoFoodLogEntry(),
      } : null,
      // a rotation row taken off (its slot un-ticked), and an add to a past
      // day, ride the same rail (src/fuelDay.js)
      st.rotationReceipt?.kind === 'untick' ? {
        key: 'rot', at: st.rotationReceipt.at || 0,
        label: `Undo — put ${st.rotationReceipt.name} back${dayWord(st.rotationReceipt.date) ? ` on ${dayWord(st.rotationReceipt.date)}` : ''}`,
        run: () => app.undoRotationReceipt(),
      } : null,
      st.foodLoggedReceipt && dayWord(st.foodLoggedReceipt.date) ? {
        key: 'logged', at: st.foodLoggedReceipt.at || 0,
        label: `${loggedLine(st.foodLoggedReceipt.entry?.name, st.foodLoggedReceipt.date)} · Undo`,
        run: () => app.undoLoggedReceipt(st.foodLoggedReceipt.entry, st.foodLoggedReceipt.date),
      } : null,
    ].filter(Boolean).sort((a, b) => b.at - a.at),
    // the breakdown a scan produced, before he logs it
    foodLogPending: st.foodLogItems?.length ? {
      count: st.foodLogItems.length,
      lines: st.foodLogItems.map((it, i) => ({
        key: `${i}-${it.name}`,
        name: it.name,
        grams: it.grams || null,
        macros: itemMacros(it),
        source: it.source || null,
        // a line his last correction changed or added — the card lights it
        fresh: !!it.fresh && (st.foodRefineThread || []).length > 0,
      })),
    } : null,
    foodEdit: st.foodEditId ? {
      name: st.foodEditName,
      setName: (ev) => app.setState({ foodEditName: typeof ev === 'string' ? ev : ev.target.value }),
      fields: [
        { key: 'p', label: 'P', value: st.foodEditP, set: (ev) => app.setState({ foodEditP: ev.target.value }) },
        { key: 'c', label: 'C', value: st.foodEditC, set: (ev) => app.setState({ foodEditC: ev.target.value }) },
        { key: 'f', label: 'F', value: st.foodEditF, set: (ev) => app.setState({ foodEditF: ev.target.value }) },
        { key: 'kcal', label: 'KCAL', value: st.foodEditKcal, set: (ev) => app.setState({ foodEditKcal: ev.target.value }) },
      ],
      quick: PORTIONS.filter((pn) => pn.factor < 1).map((pn) => ({
        label: pn.label, apply: () => app.scaleFoodEntryEdit(pn.factor),
      })),
      save: () => app.saveFoodEntryEdit(),
      cancel: () => app.cancelFoodEntryEdit(),
    } : null,
    foodLogTotals: { p: Math.round(viewTot.p), c: Math.round(viewTot.c), f: Math.round(viewTot.f), kcal: Math.round(viewTot.kcal) },
    // the strip under the composer is labelled OFF-PLAN, so it sums only what
    // was not a ticked rotation meal (the Fuel audit, finding 3: the whole-day
    // figure sat under that word and included the plan)
    foodLogOffPlanTotals: offPlanTotals(viewEntries),
    // retro day strip: today + the last 6 days, tappable on both devices
    foodLogDays: (() => {
      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const date = i === 0 ? null : iso; // null = today (the default view)
        days.push({
          key: iso,
          label: i === 0 ? 'TODAY' : i === 1 ? 'YST' : dtf('en-AU', { weekday: 'short', day: 'numeric' }).format(d).toUpperCase(),
          active: (st.foodLogDate || null) === date,
          pick: () => app.setFoodLogDate(date),
        });
      }
      return days;
    })(),
    foodLogViewingLabel: viewingPastDay
      ? `LOGGING TO ${new Date(st.foodLogDate + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()} — entries land on that day`
      : null,
    foodLogName: st.foodLogName,
    setFoodLogName: (e) => app.setFoodLogField('foodLogName', e),
    foodLogP: st.foodLogP,
    setFoodLogP: (e) => app.setFoodLogField('foodLogP', e),
    foodLogC: st.foodLogC,
    setFoodLogC: (e) => app.setFoodLogField('foodLogC', e),
    foodLogF: st.foodLogF,
    setFoodLogF: (e) => app.setFoodLogField('foodLogF', e),
    foodLogKcal: st.foodLogKcal,
    foodLogKcalHint: kcalFromMacros(st.foodLogP, st.foodLogC, st.foodLogF) ? String(kcalFromMacros(st.foodLogP, st.foodLogC, st.foodLogF)) : 'kcal',
    setFoodLogKcal: (e) => app.setFoodLogField('foodLogKcal', e),
    foodLogBusy: st.foodLogBusy,
    foodLogError: st.foodLogError,
    submitFoodLog: () => app.submitFoodLog(),
    // THE READ AS ONE CARD (mockup 143, frame 8): the facts the card says,
    // the four boxes it can fold open, and Add, which resolves with the real
    // outcome of the write ('ok' | 'queued' | 'failed'). Null when nothing is read.
    foodRead: (() => {
      const facts = readFacts({
        name: st.foodLogName, p: st.foodLogP, c: st.foodLogC, f: st.foodLogF, kcal: st.foodLogKcal,
        fillSource: st.foodLogFillSource, extra: st.foodLogExtra, lineCount: st.foodLogItems?.length || 0,
        unpriced: !!st.foodEstimateLines?.length && st.foodEstimateLines.every((l) => l.unmatched),
      });
      if (!facts) return null;
      return {
        ...facts,
        // the plate behind the numbers (mockup 152): the card works it as he
        // types or drags, and hands back what he settled on
        plate: st.foodEstimateLines?.length ? st.foodPlate || null : null,
        tune: st.foodTune || null, isPhoto: st.foodLogFillSource === 'scan', photo: st.foodReadPhoto || null, plateG: st.foodPlateG || null,
        setTune: (t) => app.tuneFoodPlate(t),
        setPlateG: (g) => app.setPlateWeight(g),
        add: () => app.submitFoodLog(),
        nameField: { value: st.foodLogName, set: (e) => app.setFoodLogField('foodLogName', e) },
        fields: [
          { key: 'p', label: 'Protein', value: st.foodLogP, set: (e) => app.setFoodLogField('foodLogP', e) },
          { key: 'c', label: 'Carbs', value: st.foodLogC, set: (e) => app.setFoodLogField('foodLogC', e) },
          { key: 'f', label: 'Fat', value: st.foodLogF, set: (e) => app.setFoodLogField('foodLogF', e) },
          { key: 'kcal', label: 'kcal', value: st.foodLogKcal, set: (e) => app.setFoodLogField('foodLogKcal', e) },
        ],
        error: st.foodLogError || null,
      };
    })(),
    // describe-it search — words instead of photos, same preview path
    foodDescribeInput: st.foodDescribeInput || '',
    setFoodDescribeInput: (e) => app.setState({ foodDescribeInput: typeof e === 'string' ? e : e.target.value }),
    foodDescribeValue: st.foodDescribeInput || '',
    describeFoodKey: (e) => { if (e.key === 'Enter') app.describeFoodSearch(); },
    // accepts the live text a LocalInput's Enter hands straight over
    describeFoodSearch: (text) => app.describeFoodSearch(text),
    // the submit control the input bar never actually had — the code comment
    // claimed "Enter or the arrow submits", but only Enter existed, so on a
    // phone there was nothing to tap and searching looked broken
    canDescribeFood: !st.foodScanBusy && (st.foodDescribeInput || '').trim().length >= 3,

    // ---- log a portion of a recipe he already has ----
    foodRecipePickerOpen: !!st.foodRecipePickerOpen,
    openFoodRecipePicker: () => app.openFoodRecipePicker(),
    closeFoodRecipePicker: () => app.closeFoodRecipePicker(),
    foodRecipePickerQuery: st.foodRecipePickerQuery || '',
    setFoodRecipePickerQuery: (e) => app.setState({ foodRecipePickerQuery: typeof e === 'string' ? e : e.target.value }),
    foodRecipeOptions: (() => {
      const q = String(st.foodRecipePickerQuery || '').trim().toLowerCase();
      return (st.liveRecipes || [])
        .filter((r) => r.macros && (!q || r.name.toLowerCase().includes(q)))
        .slice(0, 40)
        .map((r) => ({
          id: r.id, name: r.name, macros: r.macros,
          sub: `${r.macros.p}P · ${r.macros.c}C · ${r.macros.f}F · ${r.macros.kcal} kcal${r.makes ? ` · ${r.makes}` : ''}`,
          active: st.foodRecipePick?.id === r.id,
          pick: () => app.pickFoodRecipe(r),
        }));
    })(),
    foodRecipePick: st.foodRecipePick ? (() => {
      const custom = String(st.foodPortionCustom || '').trim();
      const factor = custom ? Number(custom) : st.foodPortionFactor;
      const ok = validPortion(factor);
      const scaled = ok ? wholeMacros(scaleMacros(st.foodRecipePick.macros, factor)) : null;
      return {
        name: st.foodRecipePick.name,
        base: st.foodRecipePick.macros,
        portions: PORTIONS.map((pn) => ({
          label: pn.label, factor: pn.factor,
          active: !custom && Math.abs(st.foodPortionFactor - pn.factor) < 0.001,
          pick: () => app.setState({ foodPortionFactor: pn.factor, foodPortionCustom: '' }),
        })),
        custom,
        setCustom: (e) => app.setState({ foodPortionCustom: typeof e === 'string' ? e : e.target.value }),
        valid: ok,
        preview: scaled ? `${scaled.p}P · ${scaled.c}C · ${scaled.f}F · ${scaled.kcal} kcal` : 'Enter a portion between a sliver and 20 servings',
        loggedName: ok ? portionName(st.foodRecipePick.name, factor) : null,
        confirm: () => app.logRecipePortion(),
      };
    })() : null,
    foodScanNote: st.foodScanNote,
    setFoodScanNote: (e) => app.setFoodScanNote(e),
    foodScanBusy: st.foodScanBusy,
    // a search past its first few seconds gets a second line rather than
    // leaving him staring at a static bar wondering if the tap registered
    foodScanSlow: !!(st.foodScanBusy && st.foodScanSlow),
    foodScanError: st.foodScanError,
    foodScanQuestion: st.foodScanQuestion,
    // answering is optional — refine re-runs the same photos with the Q&A in
    // the note; the filled fields stay saveable as-is either way
    foodScanAnswer: st.foodScanAnswer,
    setFoodScanAnswer: (e) => app.setState({ foodScanAnswer: e.target.value }),
    // an answer refines in words once there is a plate on screen (26 Sep)
    foodScanCanAnswer: (st.foodScanQAPhotos || []).length > 0 || !!st.foodEstimateLines?.length || !!(st.foodLogName || '').trim(),
    // CORRECT IT IN WORDS, AS OFTEN AS HE LIKES, BEFORE IT IS LOGGED (26 Sep).
    // Offered the moment an estimate exists; each turn shows what changed.
    foodRefine: st.foodEstimateLines?.length ? {
      value: st.foodRefineInput || '',
      set: (e) => app.setState({ foodRefineInput: typeof e === 'string' ? e : e.target.value }),
      // accepts the live text a LocalInput's Enter hands straight over
      send: (text) => app.refineFoodEstimate(text),
      busy: !!st.foodScanBusy,
      thread: (st.foodRefineThread || []).map((t, i) => ({
        key: `${i}-${t.said}`,
        said: t.said,
        changes: t.changes || (t.removed.length || t.added.length ? '' : 'Nothing needed changing.'),
        removed: t.removed,
        added: t.added,
        delta: t.kcalDelta ? `${t.kcalDelta > 0 ? '+' : '−'}${Math.abs(t.kcalDelta)} kcal` : null,
        up: t.kcalDelta > 0,
      })),
    } : null,
    answerFoodScan: () => app.answerFoodScan(),
    dismissFoodScanQuestion: () => app.dismissFoodScanQuestion(),
    // multi-photo staging — add several (labels and/or the food), then analyze together
    foodScanPhotos: (st.foodScanPhotos || []).map((src, i) => ({ src, remove: () => app.removeFoodScanPhoto(i) })),
    foodScanCount: (st.foodScanPhotos || []).length,
    // The input is cleared only AFTER the files have been read. Clearing it
    // synchronously is the documented iOS trap: the FileList is a live view
    // onto the input, and on a fresh camera capture iOS can release the
    // backing file the moment the input lets go of it — mid-read. Clearing it
    // at all is still required, or picking the SAME photo twice fires no
    // change event at all.
    addFoodScanPhotos: (e) => {
      const input = e.target;
      // a held camera (st.foodSnapAuto) reads and logs straight away
      const auto = !!app.state.foodSnapAuto;
      Promise.resolve(app.addFoodScanPhotos(input.files))
        .then(() => { if (auto) { app.setState({ foodSnapAuto: false }); app.runFoodScan(null, null, { auto: true }); } })
        .finally(() => { try { input.value = ''; } catch { /* detached */ } });
    },
    armFoodSnap: (on = true) => app.setState({ foodSnapAuto: !!on }),
    runFoodScan: () => app.runFoodScan(),
    clearFoodScanPhotos: () => app.clearFoodScanPhotos(),
    canRunFoodScan: (st.foodScanPhotos || []).length > 0 && !st.foodScanBusy,
    // promote the currently scanned/entered food straight into the recipe bank
    saveScanToRecipe: () => app.openAddRecipeFrom({ name: st.foodLogName, macros: { p: Number(st.foodLogP) || 0, c: Number(st.foodLogC) || 0, f: Number(st.foodLogF) || 0, kcal: Number(st.foodLogKcal) || kcalFromMacros(st.foodLogP, st.foodLogC, st.foodLogF) } }),
    canSaveScanToRecipe: !!st.foodLogName.trim() && [st.foodLogP, st.foodLogC, st.foodLogF, st.foodLogKcal].some((val) => Number(val) > 0),
    // THE QUICK-LOG RAIL — the top of the screen, and the whole point of it.
    //
    // His report (22 Sep 2026): "have recently logged or added foods added to
    // the top so I don't need to keep scrolling to search for something I just
    // added". The recents list was at the FOOT of the food log, behind a
    // disclosure, under every entry of the day. Something eaten twice a week
    // took a scroll and two taps to log again.
    //
    // Same data as the list below, ordered newest-first by the server (see
    // foodHistory.js — it sorts by the MOMENT, so what he just added leads),
    // cut to what fits a horizontal rail. The macros ride along raw so the
    // card can draw the split rather than spell it out.
    foodQuickLog: (st.liveFoodHistory || []).slice(0, 12).map((it) => ({
      key: it.key,
      name: it.name,
      kcal: Math.round(Number(it.macros?.kcal) || 0),
      p: Math.round(Number(it.macros?.p) || 0),
      c: Math.round(Number(it.macros?.c) || 0),
      f: Math.round(Number(it.macros?.f) || 0),
      often: it.count > 1 ? `${it.count}×` : '',
      log: () => app.relogFoodItem(it),
    })),

    // recent off-plan foods (cross-day history), each re-loggable or promotable
    foodHistoryOpen: st.foodHistoryOpen,
    toggleFoodHistory: () => app.toggleFoodHistory(),
    foodHistoryLoaded: st.liveFoodHistory != null,
    foodHistory: (st.liveFoodHistory || []).map((it) => ({
      key: it.key,
      name: it.name,
      seen: it.count > 1 ? `${it.count}×` : '',
      macroLabel: `${Math.round(it.macros.p)}P · ${Math.round(it.macros.c)}C · ${Math.round(it.macros.f)}F · ${Math.round(it.macros.kcal)} kcal`,
      relog: () => app.relogFoodItem(it),
      toRecipe: () => app.openAddRecipeFrom({ name: it.name, macros: it.macros }),
    })),
    barcodeScannerOpen: st.barcodeScannerOpen,
    openBarcodeScanner: () => app.openBarcodeScanner(),
    closeBarcodeScanner: () => app.closeBarcodeScanner(),
    onBarcodeDetected: (code) => app.onBarcodeDetected(code),

    // add recipe — writes back to the real vault file
    recipeAddVisible: usingLiveRecipes,
    openAddRecipe: () => app.openAddRecipe(),
    // the New recipe sheet (mockup 127): only while open; every call is the Mac's
    recipeNew: st.recipeNewOpen ? {
      close: () => app.closeRecipeNew(),
      manual: () => app.openAddRecipeManual(),
      shrink: (file) => app.downscaleImageFile(file),
      describe: (text, images, hints) => app.describeRecipe(text, images, hints),
      job: (id) => app.describeRecipeJob(id),
      save: (body, plate) => app.saveDescribedRecipe(body, plate),
      link: (url) => app.recipeFromLink(url),
      kept: () => app.toastMsg('Your recipe is kept. + New opens it where you left off.'),
    } : null,
    closeAddRecipe: () => app.closeAddRecipe(),
    recipeAddOpen: st.recipeAddOpen,
    recipeAddName: st.recipeAddName,
    setRecipeAddName: (e) => app.setState({ recipeAddName: e.target.value }),
    recipeAddCategoryOptions: [
      { value: 'CORE DAILY MEALS', label: 'Core' },
      { value: 'ROTATION / SWAP MEALS', label: 'Rotation' },
      { value: 'TREATS', label: 'Treats' },
    ],
    recipeAddCategory: st.recipeAddCategory,
    setRecipeAddCategory: (e) => app.setState({ recipeAddCategory: e.target.value }),
    recipeAddMakes: st.recipeAddMakes,
    setRecipeAddMakes: (e) => app.setState({ recipeAddMakes: e.target.value }),
    recipeAddP: st.recipeAddP,
    setRecipeAddP: (e) => app.setState({ recipeAddP: e.target.value }),
    recipeAddC: st.recipeAddC,
    setRecipeAddC: (e) => app.setState({ recipeAddC: e.target.value }),
    recipeAddF: st.recipeAddF,
    setRecipeAddF: (e) => app.setState({ recipeAddF: e.target.value }),
    recipeAddKcal: st.recipeAddKcal,
    setRecipeAddKcal: (e) => app.setState({ recipeAddKcal: e.target.value }),
    recipeAddKj: st.recipeAddKj,
    setRecipeAddKj: (e) => app.setRecipeAddKj(e),
    recipeAddIngredients: st.recipeAddIngredients,
    setRecipeAddIngredients: (e) => app.setState({ recipeAddIngredients: e.target.value }),
    recipeAddMethod: st.recipeAddMethod,
    setRecipeAddMethod: (e) => app.setState({ recipeAddMethod: e.target.value }),
    recipeAddBusy: st.recipeAddBusy,
    recipeAddError: st.recipeAddError,
    submitAddRecipe: () => app.submitAddRecipe(),
    recipeScanBusy: st.recipeScanBusy,
    recipeScanError: st.recipeScanError,
    onRecipeScanFiles: (e) => app.onRecipeScanFiles(e.target.files),
    recipeAddPhotoDataUrl: st.recipeAddPhotoDataUrl,
    onRecipeAddPhotoFile: (e) => app.onRecipeAddPhotoFile(e.target.files),
    clearRecipeAddPhoto: () => app.setState({ recipeAddPhotoDataUrl: null }),
    recipeOpen: usingLiveRecipes ? !!liveOr : !!or,
    closeRecipe: () => app.closeRecipe(),
    // delete, two-tap: first tap arms, second confirms — matching the
    // repo's no-silent-destruction rule without a modal
    orDeleteArmed: usingLiveRecipes && liveOr ? st.recipeDeleteArmed === liveOr.id : false,
    orDelete: usingLiveRecipes && liveOr ? () => {
      if (st.recipeDeleteArmed === liveOr.id) app.deleteRecipe(liveOr.id, liveOr.name);
      else app.setState({ recipeDeleteArmed: liveOr.id });
    } : null,
    orName: usingLiveRecipes ? (liveOr ? liveOr.name : '') : (or ? or.name : ''),
    // THE FRIDGE, on the recipe itself (his rule: inside Fuel, not another
    // section). null = never counted; the buttons cook/eat one at a time,
    // "Set" takes a number, "Stop counting" forgets it.
    orPortions: usingLiveRecipes && liveOr ? (() => {
      const dish = Object.values(rotation?.options || {}).flat().find((d) => d.id === liveOr.id);
      const left = dish ? dish.portionsLeft : (rotation?.portions?.[liveOr.id] ?? null);
      return {
        left, out: left === 0,
        cooked: (n) => app.adjustPortions(liveOr.id, n, liveOr.name),
        ate: () => app.adjustPortions(liveOr.id, -1, liveOr.name),
        set: (n) => app.setPortions(liveOr.id, n, liveOr.name),
        stop: () => app.setPortions(liveOr.id, null, liveOr.name),
      };
    })() : null,
    orMeta: usingLiveRecipes
      ? (liveOr ? `${activeAlt ? 'Alternate: ' + activeAlt.label + ' · ' : ''}${RECIPE_CATEGORY_LABEL[liveOr.category] || liveOr.category}${liveOr.makes ? ' · ' + liveOr.makes : ''} · from Obsidian /Health` : '')
      : (or ? or.tag + ' · ' + or.time + ' · from Obsidian /Recipes' : ''),
    orPhLabel: usingLiveRecipes ? (liveOr ? 'dish photo — ' + liveOr.name.toLowerCase() : '') : (or ? 'dish photo — ' + or.name.toLowerCase() : ''),
    orPhStyle: usingLiveRecipes
      ? (liveOr ? { height: '170px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'repeating-linear-gradient(45deg, color-mix(in srgb, var(--nv-gold) 16%, transparent) 0 9px, color-mix(in srgb, var(--nv-gold) 05%, transparent) 9px 18px)', border: '1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)' } : {})
      : (or ? { height: '170px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'repeating-linear-gradient(45deg, rgba(' + or.hue + ',.16) 0 9px, rgba(' + or.hue + ',.05) 9px 18px)', border: '1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)' } : {}),
    orPhotoUrl: usingLiveRecipes && liveOr ? (st.liveRecipePhotoUrls[liveOr.id] || null) : null,
    orPhotoUploadBusy: usingLiveRecipes && liveOr ? !!st.recipePhotoUploadBusy[liveOr.id] : false,
    onRecipePhotoFile: usingLiveRecipes && liveOr ? (e) => app.onRecipePhotoFile(liveOr.id, e.target.files) : () => {},
    orP: usingLiveRecipes ? (effMacros ? Math.round(effMacros.p) : 0) : (or ? Math.round(or.p * sv) : 0),
    orC: usingLiveRecipes ? (effMacros ? Math.round(effMacros.c) : 0) : (or ? Math.round(or.c * sv) : 0),
    orF: usingLiveRecipes ? (effMacros ? Math.round(effMacros.f) : 0) : (or ? Math.round(or.f * sv) : 0),
    orKcal: usingLiveRecipes ? (effMacros ? Math.round(effMacros.kcal) : 0) : (or ? Math.round(or.kcal * sv) : 0),
    orMacrosPending,
    servings: sv,
    orShowServings: !usingLiveRecipes,
    incServ: () => app.setState(s => ({ servings: Math.min(6, s.servings + 1) })),
    decServ: () => app.setState(s => ({ servings: Math.max(1, s.servings - 1) })),
    orIngredients: usingLiveRecipes
      ? effIngredients.map(i => ({ qty: i.qty, name: i.name }))
      : (or ? or.ingredients.map(i => ({ qty: i[0] ? (Math.round(i[0] * sv * 10) / 10) + (i[1] ? ' ' + i[1] : '') : '—', name: i[2] })) : []),
    orSteps: usingLiveRecipes
      ? effMethod.map((s2, i) => ({ n: ['i.', 'ii.', 'iii.', 'iv.', 'v.'][i] || (i + 1) + '.', text: s2 }))
      : (or ? or.steps.map((s2, i) => ({ n: ['i.', 'ii.', 'iii.', 'iv.', 'v.'][i] || (i + 1) + '.', text: s2 })) : []),
    orDescription: usingLiveRecipes && liveOr && !activeAlt ? liveOr.description : null,
    orShowAskNova: !usingLiveRecipes,
    orNotes: usingLiveRecipes && liveOr && !activeAlt ? liveOr.notes : [],

    // alternates — Nova-suggested tweaks to a live recipe, kept as extra
    // saved views rather than overwriting the original
    orAlternates: usingLiveRecipes && liveOr ? [
      // The version in use. Its label used to be the literal string
      // "Original" with no rename handler at all — which is why promoting a
      // variant appeared to rename it to "Original" and why he could not
      // edit that name. It now shows what the recipe says it is called.
      { id: null, label: liveOr.versionLabel || 'Original', active: !st.recipeAltSelected, onClick: () => app.selectAlternate(null),
        isToday: openRecipeSlotKey ? !openRecipeSlotVariantId : false,
        useToday: openRecipeSlotKey && openRecipeSlotVariantId ? () => app.setRotationVariant(openRecipeSlotKey, null, liveOr.id) : null,
        rename: () => app.startRenameAlternate(CURRENT_VERSION, liveOr.versionLabel || 'Original') },
      ...liveOr.alternates.map((a) => ({ id: a.id, label: a.label, active: st.recipeAltSelected === a.id, onClick: () => app.selectAlternate(a.id),
        isToday: openRecipeSlotVariantId === a.id,
        useToday: openRecipeSlotKey && openRecipeSlotVariantId !== a.id ? () => app.setRotationVariant(openRecipeSlotKey, a.id, liveOr.id) : null,
        makePrimary: a.macros ? () => app.promoteRecipeAlternate(liveOr.id, a.id) : null,
        rename: () => app.startRenameAlternate(a.id, a.label) })),
    ] : [],
    // LOG THIS VERSION — his ask: a saved variant he eats sometimes should be
    // loggable without being promoted to the recipe.
    orLogActive: usingLiveRecipes && liveOr && !orMacrosPending ? () => app.openPortionSheet({
      name: activeAlt ? `${liveOr.name} (${activeAlt.label})` : liveOr.name,
      macros: activeAlt?.macros || liveOr.macros,
      source: 'recipe',
    }) : null,
    // renaming a variant in place — its id follows the new name, and the
    // server migrates today's override so the slot never silently resets
    renameAltId: st.recipeRenameAltId,
    renameValue: st.recipeRenameValue,
    renameError: st.recipeRenameError,
    setRenameValue: (e) => app.setState({ recipeRenameValue: e.target.value }),
    renameKey: (e) => { if (e.key === 'Enter') app.commitRenameAlternate(); if (e.key === 'Escape') app.cancelRenameAlternate(); },
    commitRename: () => app.commitRenameAlternate(),
    cancelRename: () => app.cancelRenameAlternate(),
    orSlotKey: openRecipeSlotKey,
    orShowAddToShoppingList: usingLiveRecipes && !!liveOr && effIngredients.length > 0,
    addRecipeToShoppingList: () => {
      if (!liveOr) return;
      const names = effIngredients.map((i) => i.name);
      const source = activeAlt ? `${liveOr.name} (${activeAlt.label})` : liveOr.name;
      app.addToShoppingList(names, source);
    },
    // A WHOLE ITEM — an entry with no ingredients because it IS the thing you
    // buy (his Pauls protein yoghurt, YoPro, a protein bar). The only route to
    // the shopping list was "add these ingredients", and an item with none had
    // no button at all: the affordance was nested inside the ingredients block
    // AND gated on its length, so it was doubly invisible. For these, the
    // recipe's own name is the shopping item.
    orIsWholeItem: usingLiveRecipes && !!liveOr && effIngredients.length === 0 && effMethod.length === 0,
    addWholeItemToShoppingList: () => {
      if (!liveOr) return;
      app.addToShoppingList([liveOr.name], liveOr.name);
    },
    // a tweak reworks the recipe's own numbers — none to work from yet
    orShowTweak: usingLiveRecipes && !!liveOr && !orMacrosPending,

    // ---- editing the meal itself -----------------------------------------
    // Available on every live recipe and every variant, including the
    // prose-only entries that have no sections yet — those grow them on save.
    orCanEdit: usingLiveRecipes && !!liveOr,
    orEditing: !!st.recipeEdit,
    // the edit's receipt, in the page where the editor was (mockup 143 frame 10)
    recipeEditReceipt: liveOr && st.recipeReceipt?.recipeId === liveOr.id ? editReceiptView(app, st.recipeReceipt) : null,
    orEditTarget: activeAlt ? activeAlt.label : (liveOr ? liveOr.name : ''),
    orEditIngredients: st.recipeEdit?.ingredients ?? '',
    orEditMethod: st.recipeEdit?.method ?? '',
    orEditP: st.recipeEdit?.p ?? '', orEditC: st.recipeEdit?.c ?? '',
    orEditF: st.recipeEdit?.f ?? '', orEditKcal: st.recipeEdit?.kcal ?? '',
    orEditPending: !!st.recipeEdit?.pending,
    orEditBusy: !!st.recipeEditBusy,
    orEditError: st.recipeEditError,
    setEditField: (field) => (e) => app.setRecipeEditField(field, e.target.value),
    // macros from the labels (the editor's label pass)
    orEditServings: st.recipeEdit?.servings ?? '1',
    orEditLabels: (st.recipeEdit?.labels || []).map((l, i) => ({
      key: i, image: l.image, name: l.name, grams: l.grams,
      setGrams: (e) => app.setRecipeEditLabel(i, { grams: e.target.value }),
      setName: (e) => app.setRecipeEditLabel(i, { name: e.target.value }),
      remove: () => app.removeRecipeEditLabel(i),
    })),
    orEditLabelBusy: !!st.recipeEdit?.labelBusy,
    orEditLabelError: st.recipeEdit?.labelError || null,
    orEditLabelResult: st.recipeEdit?.labelResult ? {
      servings: st.recipeEdit.labelResult.servings,
      confidence: st.recipeEdit.labelResult.confidence,
      warning: st.recipeEdit.labelResult.warning || null,
      total: st.recipeEdit.labelResult.total,
      parts: st.recipeEdit.labelResult.parts.map((p) => ({ name: p.name, grams: p.grams, low: p.confidence === 'low', question: p.question, ...p.contribution })),
    } : null,
    addEditLabels: (files) => app.addRecipeEditLabels(files),
    computeFromLabels: () => app.computeRecipeEditFromLabels(),
    // WHAT EACH LINE COUNTS (mockup 141, approved 19 Dec 2026)
    orEditCount: editCountOf(app, st.recipeEdit),
    orEditFilled: st.recipeEdit?.filled || {},
    startEdit: startMealEdit,
    // "Add macros" on a recipe whose macros are not set: the same editor,
    // opened on the same version (the label helper lives inside it)
    orAddMacros: orMacrosPending ? startMealEdit : null,
    cancelEdit: () => app.cancelRecipeEdit(),
    saveEdit: () => app.commitRecipeEdit(liveOr ? liveOr.id : null, activeAlt ? activeAlt.id : null),
    // tap ✕ on an ingredient → it's marked (strikethrough, reversible); one
    // SAVE opens the choice popup; the tweak pipeline recomputes macros and
    // the existing save paths commit. Tap ＋ → that single item goes to the
    // shopping list.
    ingredientRemovals: st.recipeRemovals || [],
    toggleIngredientRemoval: usingLiveRecipes && liveOr ? (name) => app.toggleIngredientRemoval(name) : null,
    removalPromptOpen: !!st.recipeRemovalPrompt,
    openRemovalPrompt: () => app.setState({ recipeRemovalPrompt: true }),
    cancelRemovalPrompt: () => app.setState({ recipeRemovalPrompt: false }),
    removalCanToday: !!openRecipeSlotKey,
    confirmRemovalSave: (mode) => app.confirmRemovalSave(mode, openRecipeSlotKey),
    addIngredientToShopping: usingLiveRecipes && liveOr ? (name) => app.addToShoppingList([name], liveOr.name) : null,
    saveRecipeTweakToday: openRecipeSlotKey ? () => app.saveRecipeTweak(openRecipeSlotKey) : null,
    recipeTweakInput: st.recipeTweakInput,
    setRecipeTweakInput: (e) => app.setState({ recipeTweakInput: e.target.value }),
    // spoken path: dictation hands over plain text, and a take that ends with
    // something in it asks straight away — the same one-shot rhythm as Voice
    setRecipeTweakValue: (text) => app.setState({ recipeTweakInput: text }),
    submitRecipeTweakVoice: (text) => app.submitRecipeTweak(true, text),
    recipeDictationError: (err) => app.setState({ recipeTweakError: err === 'not-allowed' ? 'Microphone access is off for this site.' : `Dictation stopped: ${err}` }),
    recipeTweakKey: (e) => { if (e.key === 'Enter') app.submitRecipeTweak(); },
    // accepts the live text a LocalInput's Enter hands straight over
    submitRecipeTweak: (text) => app.submitRecipeTweak(false, text),
    recipeTweakBusy: st.recipeTweakBusy,
    recipeTweakError: st.recipeTweakError,
    recipeTweakPreview: st.recipeTweakPreview,
    // his ask: photograph a different ingredient (a substitute's packaging,
    // its nutrition label, the item itself) for Nova to read and consider
    portionSheet: st.portionSheet ? (() => {
      const custom = String(st.foodPortionCustom || '').trim();
      const factor = custom ? Number(custom) : st.foodPortionFactor;
      const ok = validPortion(factor);
      const scaled = ok ? wholeMacros(scaleMacros(st.portionSheet.macros, factor)) : null;
      return {
        name: st.portionSheet.name,
        base: st.portionSheet.macros,
        dayLabel: st.foodLogDate ? `LOGGING TO ${st.foodLogDate}` : null,
        portions: PORTIONS.map((pn) => ({
          label: pn.label, active: !custom && Math.abs(st.foodPortionFactor - pn.factor) < 0.001,
          pick: () => app.setState({ foodPortionFactor: pn.factor, foodPortionCustom: '' }),
        })),
        custom,
        setCustom: (e) => app.setState({ foodPortionCustom: typeof e === 'string' ? e : e.target.value }),
        valid: ok,
        preview: scaled ? `${scaled.p}P · ${scaled.c}C · ${scaled.f}F · ${scaled.kcal} kcal` : 'Enter a portion between a sliver and 20 servings',
        loggedName: ok ? portionName(st.portionSheet.name, factor) : null,
        confirm: () => app.confirmPortionSheet(),
        cancel: () => app.closePortionSheet(),
      };
    })() : null,
    recipeTweakPhotos: (st.recipeTweakPhotos || []).map((src, i) => ({ src, remove: () => app.removeRecipeTweakPhoto(i) })),
    addRecipeTweakPhotos: (e) => app.addRecipeTweakPhotos(e.target.files),
    saveRecipeTweak: () => app.saveRecipeTweak(),
    discardRecipeTweak: () => app.discardRecipeTweak(),
    recipeMsgs: st.recipeChat.map(m => ({ text: m.text, typing: m.typing, tag: m.who === 'nova' ? '» NOVA' : '» YOU', tagStyle: { color: m.who === 'nova' ? 'var(--nv-cy)' : 'color-mix(in srgb, var(--nv-ink) 50%, transparent)', fontWeight: 500, fontFamily: mono, fontSize: '11px' } })),
    recipeInput: st.recipeInput,
    setRecipeInput: (e) => app.setState({ recipeInput: typeof e === 'string' ? e : e.target.value }),
    recipeKey: (e) => { if (e.key === 'Enter') app.doRecipeAsk(); },
    // accepts the live text a LocalInput's Enter hands straight over
    sendRecipe: (text) => app.doRecipeAsk(text),
  };
}
