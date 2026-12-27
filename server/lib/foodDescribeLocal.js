// Describe food in words WITHOUT a model (18 Oct 2026). When Claude is
// unavailable (usage out, lane switched off, unparseable output) the words he
// typed are still turned into a plate by code alone: split into components,
// parse each amount, and match in order against
//   1. his own past food log (entries, then the lines inside itemised plates)
//   2. his saved recipes
//   3. the Australian food table on this Mac, so it works with no network at
//      all, then USDA FoodData Central; only when the amount can be turned into
//      grams, and any failure just leaves the component unmatched.
// Nothing is invented: a component that matches nothing comes back with its
// name and null macros, flagged `unmatched`, so it can be saved name-only and
// filled in later. The result has the same shape the model path produces.
import { loadRecentDays } from './foodLog.js';
import { loadRecipeData } from './recipes.js';
import { scaleTo, energyOf, scaleExtras } from './nutritionFacts.js';
import { plainCause } from './plainCause.js';

const WORD_NUMBERS = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  half: 0.5, quarter: 0.25, couple: 2, dozen: 12,
};
// unit word -> { kind, grams } ; grams null means "a count of that unit"
const UNITS = {
  g: { kind: 'g', k: 1 }, gram: { kind: 'g', k: 1 }, grams: { kind: 'g', k: 1 }, gm: { kind: 'g', k: 1 },
  kg: { kind: 'g', k: 1000 }, kilo: { kind: 'g', k: 1000 },
  ml: { kind: 'g', k: 1 }, l: { kind: 'g', k: 1000 },
  oz: { kind: 'g', k: 28.35 }, ounce: { kind: 'g', k: 28.35 }, ounces: { kind: 'g', k: 28.35 },
  cup: { kind: 'n', unit: 'cup', grams: 240 }, cups: { kind: 'n', unit: 'cup', grams: 240 },
  tbsp: { kind: 'n', unit: 'tbsp', grams: 15 }, tablespoon: { kind: 'n', unit: 'tbsp', grams: 15 }, tablespoons: { kind: 'n', unit: 'tbsp', grams: 15 },
  tsp: { kind: 'n', unit: 'tsp', grams: 5 }, teaspoon: { kind: 'n', unit: 'tsp', grams: 5 }, teaspoons: { kind: 'n', unit: 'tsp', grams: 5 },
  scoop: { kind: 'n', unit: 'scoop', grams: 30 }, scoops: { kind: 'n', unit: 'scoop', grams: 30 },
  slice: { kind: 'n', unit: 'slice', grams: 33 }, slices: { kind: 'n', unit: 'slice', grams: 33 },
  serve: { kind: 'n', unit: 'serve', grams: null }, serves: { kind: 'n', unit: 'serve', grams: null },
  serving: { kind: 'n', unit: 'serve', grams: null }, servings: { kind: 'n', unit: 'serve', grams: null },
  bowl: { kind: 'n', unit: 'bowl', grams: null }, bowls: { kind: 'n', unit: 'bowl', grams: null },
  piece: { kind: 'n', unit: 'piece', grams: null }, pieces: { kind: 'n', unit: 'piece', grams: null },
};
// typical weight of one of a countable food, for the database step only
const EACH_GRAMS = { egg: 49, banana: 127, toast: 33, bread: 33, apple: 164, avocado: 160, orange: 130, pretzel: 10, weetbix: 16, crumpet: 50, croissant: 67, bagel: 120, muffin: 67, wrap: 54, sausage: 89, rasher: 22, beer: 375, coffee: 240, tea: 240 };
const AS_EATEN = /\b(beef|steak|mince|chicken|lamb|pork|veal|turkey|fish|salmon|barramundi|prawns?|sausages?|bacon|potato(es)?|pumpkin|broccoli|vegetables)\b/i;
const SAYS_STATE = /\b(raw|cooked|roast(ed)?|grilled|fried|baked|boiled|steamed|poached|bbq|smoked|canned|tinned|sandwich|roll|wrap|pie|burger|soup|salad|curry|chips)\b/i;
const STOP = new Set(['of', 'the', 'a', 'an', 'some', 'my', 'with', 'and', 'on', 'in', 'plain', 'to']);

const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const prettyDate = (d) => {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(d || ''));
  return m ? `${monthShort[Number(m[1]) - 1]} ${Number(m[2])}` : String(d || '');
};

function singular(w) {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(ches|shes|xes|oes)$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Split the sentence into components on "and", "+", commas, "with". "&" is splitAmpersand's. */
export function splitComponents(text) {
  return String(text || '')
    .split(/\s*(?:,|\+|;|\band\b|\bwith\b|\bplus\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

// "&" is two foods ("eggs & toast") or one name ("Honey & Fig ice cream",
// which became two lines on 27 Dec). It splits only when his own log or
// recipes know one of the halves; otherwise his words stay whole.
function splitAmpersand(part, find) {
  const bits = part.split(/\s*&\s*/).filter(Boolean);
  return bits.length > 1 && bits.some((b) => find(parseComponent(b).name)) ? bits : [part];
}

/**
 * "200g chicken" -> { amount:{kind:'g',v:200}, name:'chicken' }
 * "2 eggs" -> { amount:{kind:'n',v:2,unit:null}, name:'eggs' }
 * "half a cup of rice" -> { amount:{kind:'n',v:0.5,unit:'cup',grams:240}, name:'rice' }
 * No leading amount -> amount null (one of it, as logged).
 */
export function parseComponent(raw) {
  let s = String(raw || '').trim().replace(/\s+/g, ' ');
  const said = s;
  let v = null;
  // "1/2", "1.5", "200", "2x"
  let m = /^(\d+\s*\/\s*\d+|\d+(?:\.\d+)?)\s*x?\s*/i.exec(s);
  if (m) {
    v = m[1].includes('/') ? m[1].split('/').reduce((a, b) => Number(a) / Number(b)) : Number(m[1]);
    s = s.slice(m[0].length);
  } else {
    m = /^(a|an|one|two|three|four|five|six|seven|eight|nine|ten|half|quarter|couple|dozen)\b\s*(?:of\s+)?/i.exec(s);
    if (m) { v = WORD_NUMBERS[m[1].toLowerCase()]; s = s.slice(m[0].length); }
  }
  let amount = null;
  if (v != null) {
    // "half a cup", "a couple of"
    s = s.replace(/^(?:a|an)\s+/i, '').replace(/^of\s+/i, '');
    const um = /^([a-z]+)\b\.?\s*(?:of\s+)?/i.exec(s);
    const unit = um ? UNITS[um[1].toLowerCase()] : null;
    if (unit) {
      s = s.slice(um[0].length);
      amount = unit.kind === 'g' ? { kind: 'g', v: v * unit.k } : { kind: 'n', v, unit: unit.unit, grams: unit.grams };
    } else {
      amount = { kind: 'n', v, unit: null, grams: null };
    }
  }
  const name = s.replace(/^of\s+/i, '').trim() || said;
  return { said, amount, name };
}

export function keyTokens(name) {
  return String(name || '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^\d/.test(w) && !STOP.has(w) && !(UNITS[w]))
    .map(singular);
}

/** token-set similarity: 0 no match; higher is closer. Query must overlap fully one way. */
function similarity(qTok, cTok) {
  if (!qTok.length || !cTok.length) return 0;
  const q = new Set(qTok); const c = new Set(cTok);
  const qInC = qTok.every((t) => c.has(t));
  const cInQ = cTok.every((t) => q.has(t));
  if (qInC && cInQ) return 1;
  if (qInC) return 0.6 * (qTok.length / cTok.length) + 0.2; // asked "whey", logged "whey isolate"
  if (cInQ) return 0.5 * (cTok.length / qTok.length);       // asked "greek yoghurt honey", logged "greek yoghurt"
  return 0;
}

/** How many of what a candidate represents, read from its own name/grams. */
function candidateAmount(name, grams) {
  const p = parseComponent(name);
  if (p.amount) return p.amount;
  if (Number.isFinite(grams) && grams > 0) return { kind: 'g', v: grams };
  return null;
}

function ratioFor(q, e) {
  if (!q) return { r: 1, scaled: false };
  if (q.kind === 'g' && e?.kind === 'g' && e.v > 0) return { r: q.v / e.v, scaled: true };
  if (q.kind === 'n') {
    const base = e?.kind === 'n' && e.v > 0 ? e.v : 1;
    if (e?.kind === 'n' && q.unit && e.unit && q.unit !== e.unit) return { r: q.v, scaled: false };
    return { r: q.v / base, scaled: true };
  }
  return { r: 1, scaled: false }; // grams asked, nothing to scale by: one logged portion
}

const scaleMacros = (m, r) => ({
  p: Math.round((Number(m.p) || 0) * r * 10) / 10,
  c: Math.round((Number(m.c) || 0) * r * 10) / 10,
  f: Math.round((Number(m.f) || 0) * r * 10) / 10,
  kcal: Math.round((Number(m.kcal) || 0) * r),
});

function logCandidates(days) {
  const out = [];
  for (const day of days) { // loadRecentDays is newest day first
    const entries = [...(day.entries || [])].reverse();
    for (const e of entries) {
      if (!e?.name || !e.macros) continue;
      out.push({ kind: 'log', name: e.name, macros: e.macros, date: day.date, amt: candidateAmount(e.name, null), tok: keyTokens(e.name) });
      for (const it of e.items || []) {
        if (!it?.name || !it.macros || !(Number(it.macros.kcal) > 0)) continue;
        out.push({ kind: 'log', name: it.name, macros: it.macros, date: day.date, amt: candidateAmount(it.name, Number(it.grams)), tok: keyTokens(it.name) });
      }
    }
  }
  return out;
}

function best(cands, qTok) {
  let top = null; let topScore = 0;
  for (const c of cands) { // list is already newest first, so ties keep the newest
    const s = similarity(qTok, c.tok);
    if (s > topScore) { top = c; topScore = s; }
  }
  return topScore >= 0.5 ? top : null;
}

// words that describe one of a food without making it a different one
const JUST_ONE = new Set('large medium small big little boiled fried poached scrambled hard soft ripe fresh toasted buttered white brown wholemeal wholegrain multigrain grain sourdough rye thick thin plain black hot iced slice piece raw peeled whole cooked grilled can bottle cup mug glass beef pork chicken'.split(' '));
const SLICES = [[/\bpizza\b/, 70], [/\bcheese\b/, 21], [/\b(ham|salami|turkey|prosciutto)\b/, 18], [/\b(cake|loaf cake|banana bread)\b/, 90], [/\b(bread|toast|sourdough|rye|baguette)\b/, 33], [/\btomato\b/, 20]];
function gramsFor(amount, name) {
  if (!amount) return null;
  if (amount.kind === 'g') return amount.v;
  // a slice is only a weight once it is a slice of something
  if (amount.unit === 'slice') { const s = SLICES.find(([re]) => re.test(String(name).toLowerCase())); return s ? amount.v * s[1] : null; }
  if (amount.unit && amount.grams) return amount.v * amount.grams;
  if (!amount.unit) {
    // "1 banana" weighs what a banana does; "1 chicken wrap" is not an empty wrap
    const words = keyTokens(name);
    const food = words.filter((t) => EACH_GRAMS[t]);
    const only = food.length === 1 && words.every((t) => t === food[0] || (JUST_ONE.has(t) && !(food[0] === 'wrap' && /^(beef|pork|chicken)$/.test(t))));
    if (only) return amount.v * EACH_GRAMS[food[0]];
  }
  return null;
}

/**
 * @param {string} text what he typed
 * @param {{vaultPath?:string, lookup?:(name:string)=>Promise<any>, days?:number}} deps
 */
export async function describeLocal(text, { vaultPath, lookup, days = 90 } = {}) {
  const said = String(text || '').replace(/\s+/g, ' ').trim();
  const parts = splitComponents(said);
  const cands = logCandidates(await loadRecentDays(days).catch(() => []));
  let recipes = [];
  if (vaultPath) {
    try {
      recipes = (await loadRecipeData(vaultPath)).recipes
        .filter((r) => r.macros && Number.isFinite(Number(r.macros.kcal)))
        .map((r) => ({ kind: 'recipe', name: r.name, macros: r.macros, amt: null, tok: keyTokens(r.name) }));
    } catch { /* no vault or no recipe file: skip the step */ }
  }

  const find = (name) => { const t = keyTokens(name); return best(cands, t) || best(recipes, t); };
  const components = [];
  for (const part of (parts.length ? parts : [said]).flatMap((x) => splitAmpersand(x, find))) {
    const p = parseComponent(part);
    const line = { name: p.name, said: p.said };
    const hit = find(p.name);
    if (hit) {
      const { r, scaled } = ratioFor(p.amount, hit.amt);
      line.macros = scaleMacros(hit.macros, r);
      const g = gramsFor(p.amount, p.name);
      if (g) line.grams = Math.round(g);
      line.matched = hit.kind === 'log'
        ? `your log: ${hit.name} (${prettyDate(hit.date)})${scaled || !p.amount ? '' : ', as logged'}`
        : `your recipe: ${hit.name}${p.amount ? '' : ' (1 serving)'}`;
      line.source = line.matched;
      line.sourced = true;
      components.push(line);
      continue;
    }
    const grams = gramsFor(p.amount, p.name);
    let fact = null;
    if (grams && lookup !== null) {
      // what he ate was cooked, whatever he left unsaid; raw meat weighs a third more
      const eaten = AS_EATEN.test(p.name) && !SAYS_STATE.test(p.name) ? `${p.name}, cooked` : p.name;
      try { fact = await (lookup || (await import('./nutritionFacts.js')).lookupPer100g)(eaten); } catch { fact = null; }
    }
    if (fact?.per100g) {
      const sc = scaleTo(fact.per100g, grams);
      line.grams = Math.round(grams);
      line.macros = { ...sc, kcal: energyOf(fact.per100g, grams) };
      Object.assign(line, scaleExtras(fact.per100g, grams), fact.fdcId ? { fdcId: fact.fdcId } : {});
      line.matched = `${fact.source || 'Food database'}: ${fact.matched || p.name}`;
      line.source = line.matched;
      line.sourced = true;
    } else {
      line.macros = null;
      line.unmatched = true;
      line.matched = null;
      line.source = 'not matched: add its macros';
      line.sourced = false;
    }
    components.push(line);
  }

  const have = components.filter((c) => c.macros);
  const sum = have.reduce((a, c) => ({ p: a.p + c.macros.p, c: a.c + c.macros.c, f: a.f + c.macros.f, kcal: a.kcal + c.macros.kcal }), { p: 0, c: 0, f: 0, kcal: 0 });
  const missing = components.filter((c) => c.unmatched).map((c) => c.name);
  return {
    name: said,
    macros: { p: Math.round(sum.p), c: Math.round(sum.c), f: Math.round(sum.f), kcal: Math.round(sum.kcal) },
    components,
    sourceNote: `${have.length} of ${components.length} parts matched from your log, recipes or a food database; the rest are name-only.`,
    confidence: 'low',
    question: '',
    source: 'code',
    ...(missing.length ? { unmatched: missing } : {}),
  };
}

/** The sentence the client can show: why code answered, and what is left to fill.
 *  `cause` is what actually went wrong (an Error or its words); it is said as
 *  it was seen. This line once blamed Claude for a run that had answered in
 *  three seconds (27 Dec 2026), so nothing here assumes whose fault it was. */
export function fallbackNote(result, why, cause) {
  const reason = why === 'off' ? 'Claude is switched off'
    : cause?.limited ? "Claude's usage limit is used up for now"
      : cause ? plainCause(cause) : 'The estimate could not be made';
  const matched = (result.components || []).some((c) => c.macros);
  const lead = matched ? `${reason}, so Nova matched what it could from your own log and the food database.` : `${reason}.`;
  const miss = result.unmatched?.length ? ` Not found${matched ? '' : ' in your own log'}: ${result.unmatched.join(', ')}. Add the macros below, or save them by name and fill them in later.` : '';
  return lead + miss;
}
