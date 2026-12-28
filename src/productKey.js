// The one name for an ingredient line, shared by the phone and the server
// (server/lib/products.js), so a product linked on one is found by the other.
// The AMOUNT is not part of the name: "400g extra lean beef mince" and
// "500g extra lean beef mince" are the same ingredient, and his product stays
// linked when the amount changes (the change he made on 31 Oct). Pure.
const AMOUNT = /^\s*(?:\d+(?:[.,/]\d+)?\s*(?:x\s*)?(?:kg|g|ml|l|tbsp|tsp|cups?|slices?|scoops?)?\b\s*)+/i;
export const lineKey = (line) => String(line || '').replace(AMOUNT, '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
// THE INGREDIENT ITSELF (8 Dec 2026, his ask: a label he photographs counts
// for that ingredient in EVERY recipe and every version). lineKey keeps what
// follows the leading amount, so "2 egg (90 g)" and "4 eggs (180 g)" were two
// keys and his egg label reached only one of them. This is the name with
// every amount, unit, bracket, preparation and plural taken away:
//   "2 egg (90 g)", "4 eggs (180 g)", "3 large eggs"  → "egg"
//   "2 slices sourdough bread (62 g)"                → "sourdough bread"
//   "150 g liquid egg whites"                        → "liquid egg white"
//   "honey (15 g, about 1 tbsp), drizzled"           → "honey"
// Different things stay different ("egg", "egg white", "liquid egg white").
const UNITS = new Set(['g', 'gram', 'kg', 'kilo', 'kilogram', 'mg', 'ml', 'l', 'x', 'tbsp', 'tsp', 'tablespoon', 'teaspoon', 'cup', 'slice', 'rasher', 'clove', 'piece', 'pc', 'scoop', 'serve', 'serving', 'portion', 'pinch', 'handful', 'can', 'tin', 'pack', 'packet', 'sachet', 'bunch', 'sprig', 'stick', 'fillet', 'punnet', 'jar', 'bottle', 'tub']);
const NOT_THE_THING = new Set(['of', 'the', 'a', 'an', 'and', 'or', 'about', 'approx', 'approximately', 'roughly', 'per', 'worth', 'large', 'small', 'medium', 'fresh', 'free', 'range', 'raw', 'cooked', 'drained', 'sliced', 'chopped', 'diced', 'grated', 'shredded', 'minced', 'crushed', 'torn', 'peeled', 'halved', 'beaten', 'melted', 'softened', 'drizzled', 'caramelised', 'caramelized', 'optional']);
const singular = (w) => w.replace(/ies$/, 'y').replace(/(oes|ches|shes|sses|xes)$/, (x) => x.slice(0, -2)).replace(/([^s])s$/, '$1');
// one thing written two ways in his own recipes ("2 whole eggs"; the carton
// of "liquid egg whites" that other recipes call "egg whites"; "lean mince",
// which in an Australian recipe is beef)
const SAME_THING = { 'whole egg': 'egg', 'liquid egg white': 'egg white', mince: 'beef mince' };
// ONE MINCE, EVERY RECIPE (19 Dec 2026, mockup 141, his yes). His recipes
// named his one mince five ways ("lean mince", "extra lean beef mince",
// "Woolworths Lean Beef Mince", "Dovers beef mince", "beef mince"), so his
// mince label reached none of them. The shop and the grade are not the
// ingredient: the product he links says which shop and which grade, and a
// meal that wants another keeps its own ("Only this meal").
const SHOPS = new Set(['woolworth', 'woolworths', 'woolie', 'woolies', 'coles', 'cole', 'aldi', 'iga', 'dover', 'dovers']);
const GRADES = new Set(['lean']);
export const ingredientKey = (line) => {
  const k = ingredientWords(line);
  return SAME_THING[k] || k;
};
const ingredientWords = (line) => {
  const s = String(line || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\([^)]*\)/g, ' ').split(',')[0];
  const out = [];
  const raws = s.replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/);
  for (let i = 0; i < raws.length; i++) {
    const raw = raws[i];
    if (!raw || /^\d/.test(raw)) continue;
    const w = singular(raw);
    if (UNITS.has(w) || NOT_THE_THING.has(w) || NOT_THE_THING.has(raw)) continue;
    if (SHOPS.has(raw) || SHOPS.has(w) || GRADES.has(w)) continue;
    // "extra lean" is a grade; "extra virgin olive oil" keeps its "extra"
    if (w === 'extra' && raws[i + 1] === 'lean') continue;
    if (!out.includes(w)) out.push(w);
  }
  return out.join(' ') || lineKey(line);
};

// THE WEIGHT WRITTEN ON A LINE ("400g", "50 grams", "1.5 kg", "300ml"), else null. A pack
// count multiplies it: "2 x 448g pouches" is 896 g and "2 fillets (150 g
// each)" is 300 g (29 Dec 2026: both read as one). mL counts as grams, within
// a few per cent for the liquids recipes use. Pure.
export function gramsOnLine(line) {
  const s = String(line || '');
  const m = /(\d+(?:\.\d+)?)\s*(kg|kilos?|kilograms?|g|grams?|ml|l)\b/i.exec(s);
  if (!m) return null;
  const g = Number(m[1]) * (/^(k|l$)/i.test(m[2]) ? 1000 : 1);
  const packs = /(\d+(?:\.\d+)?)\s*[x×]\s*$/i.exec(s.slice(0, m.index));
  if (packs) return g * Number(packs[1]);
  return /^\s*each\b/i.test(s.slice(m.index + m[0].length)) ? g * (leadingCount(s) || 1) : g;
}

// A LINE THAT IS ONLY A COUNT ("4 eggs", "2 slices sourdough"): how many, and
// of what unit (null: the thing itself). His label says what one weighs (29
// Dec 2026: Nova's guess for one egg differed from recipe to recipe, while
// the label had said it all along). null when the line holds another
// number ("1 1/2 eggs", "2 eggs, 1 egg white") or splits the egg, because one
// count then does not say what is in it. Pure.
const SAME_UNIT = { tablespoon: 'tbsp', teaspoon: 'tsp', rash: 'rasher', x: null, piece: null, pc: null };
export const unitName = (word) => {
  const w = singular(String(word || '').toLowerCase().replace(/[^a-z]/g, ''));
  if (Object.prototype.hasOwnProperty.call(SAME_UNIT, w)) return SAME_UNIT[w];
  return UNITS.has(w) ? w : null;
};
export function itemCount(line) {
  const s = String(line || '').toLowerCase();
  if (gramsOnLine(s) != null || (s.match(/\([^)]*\)/g) || []).some((b) => /white|yolk/.test(b))) return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s+(\D+)$/.exec(s.replace(/\([^)]*\)/g, ' '));
  if (!m || !(Number(m[1]) > 0)) return null;
  // the unit comes first ("2 slices sourdough") or last ("2 cheese slices, torn")
  const said = m[2].split(',')[0].split(/[^a-z]+/).filter((w) => w && !NOT_THE_THING.has(w));
  return said.length ? { n: Number(m[1]), unit: unitName(said[0]) || unitName(said[said.length - 1]) } : null;
}

/** The count a line starts with ("3 eggs" → 3), when it carries no weight. Pure. */
export const leadingCount = (line) => { const m = /^\s*(\d+(?:\.\d+)?)\s+(?!(?:kg|g|ml|l)\b)/i.exec(String(line || '')); return m ? Number(m[1]) : null; };
