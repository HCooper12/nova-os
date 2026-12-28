// FIGURES NOVA ALREADY HOLDS (28 Dec 2026). Before anything is estimated: the
// chains' own published nutrition (data/eat-out), the labels he has given Nova,
// and his recipes. A KFC burger used to be rebuilt from a bun, a fillet and mayo
// at 544 kcal while KFC's own 448 sat in the catalogue.
//
// Two ways in. When he uses words, code finds the few rows they could mean and
// the reader says which one he had, by id; code checks the id came from the list
// and takes every number from the row. When only a photo names the brand, code
// matches the brand and the item strictly, and a doubtful match is no match.
import { loadCatalogue } from './eatOut.js';
import { tableKnowsWord } from './foodTable.js';

const flat = (s) => String(s || '').toLowerCase().replace(/[’'®™©]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9$]+/g, ' ').trim();
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const SMALL = new Set('a an and the of with in on or for to from my some had ate i no new reg mild'.split(' '));
const SAME = [[/\bmaccas?\b|\bmcdonald\b/g, 'mcdonalds'], [/\bkentucky fried chicken\b/g, 'kfc'], [/\bgyg\b|\bguzman\b(?! y)/g, 'guzman y gomez'], [/\bfries\b/g, 'chips'], [/\bpiece of chicken\b/g, 'piece chicken'], [/\bsix inch\b|\b6 ?inch\b/g, '6 inch'], [/\b(drumsticks?|wings?) of chicken\b/g, 'chicken $1'], [/\b(\d+) ?(?:pcs?|pieces?|packs?|pk)\b/g, '$1']];
const plain = (s) => SAME.reduce((t, [re, to]) => t.replace(re, to), flat(s));
const tokens = (s) => [...new Set(plain(s).split(' ').filter((w) => w && !SMALL.has(w)).map(stem))];
// sizes and deals: said or not said, they decide which row it is
const SIZE = new Set(['small', 'medium', 'large', 'regular', 'family', 'maxi', 'snack', 'mini', 'double', 'triple', 'combo', 'box', 'meal', 'feast', 'extra', 'deluxe', 'zero', 'wrap', 'salad', 'bowl', 'burger', 'sub']);

const gramsIn = (s) => { const m = /(\d+(?:\.\d+)?)\s*(?:g|ml)\b/i.exec(String(s || '')); return m ? Number(m[1]) : null; };

/** Every row, flat: { id, kind, brand, name, serve, grams, macros (one serve) | per100, tok }. */
export async function loadKnownFoods({ vaultPath, catalogue, products, recipes } = {}) {
  const rows = [];
  const cat = catalogue || await loadCatalogue().catch(() => null);
  // Only what a chain publishes about its own menu. The supermarket rows come
  // from Open Food Facts, typed in by the public, and one in ten of the packs
  // checked on 28 Dec 2026 was wrong (Weet-Bix at 584 kJ per 100 g; the box says
  // 1,480). For a packet, the label or its maker's figures are read instead.
  for (const b of Object.values(cat?.brands || {}).filter((x) => x.kind === 'fast-food')) {
    for (const it of b.items || []) {
      if (!it?.macros || !(it.macros.kcal > 0)) continue;
      rows.push({ kind: 'published', brand: it.brand || b.name, name: it.name, serve: it.serve || '1 serve', grams: it.grams || gramsIn(it.serve), macros: it.macros });
    }
  }
  const labels = products || await import('./products.js').then((m) => m.listProducts()).catch(() => []);
  for (const p of labels || []) {
    if (p?.per100) rows.push({ kind: 'label', brand: '', name: p.name, serve: p.servingGrams ? `1 serve${p.servingItems ? ` (${p.servingItems} ${p.servingUnit || 'items'})` : ''}, ${p.servingGrams} g` : 'per 100 g', grams: p.servingGrams || null, per100: p.per100 });
  }
  const own = recipes || (vaultPath ? await import('./recipes.js').then((m) => m.loadRecipeData(vaultPath)).then((d) => d.recipes).catch(() => []) : []);
  for (const r of own || []) {
    if (r?.macros && Number(r.macros.kcal) > 0) rows.push({ kind: 'recipe', brand: '', name: r.name, serve: '1 serving', grams: null, macros: r.macros });
  }
  return rows.map((r, i) => ({ ...r, id: `k${i}`, tok: tokens(r.name), brandTok: tokens(r.brand) }));
}

/** The chains whose menus Nova holds, as the brief names them. */
export const heldBrands = (rows) => [...new Set(rows.filter((r) => r.kind === 'published').map((r) => r.brand))];

// "zinger" and "mcspicy" are on one menu and in no kitchen, so they name it alone
const onlyOnAMenu = (t) => t.length > 4 && !/^\d|^\$/.test(t) && !tableKnowsWord(t);
const PORTIONS = new Set(['small', 'medium', 'large', 'regular', 'family', 'maxi', 'mini']);
const GENERIC = new Set(['burger', 'sandwich', 'roll', 'pack', 'item', 'serve', 'piece', 'chicken']);

const share = (a, b) => (a.length ? a.filter((t) => b.has(t)).length / a.length : 0);

// "my chilli" is one of his recipes, whatever its full name is
const HIS_OWN = /\b(my|our|leftovers?|left over|meal prep(ped)?|batch|freezer)\b/i;

/** The rows his words could mean, best first. Generous on purpose: the reader
 *  chooses, or says none. */
export function knownForWords(words, rows, max = 14) {
  const said = new Set(tokens(words));
  if (!said.size) return [];
  const his = HIS_OWN.test(String(words || ''));
  const out = [];
  for (const r of rows) {
    const what = r.tok.filter((t) => !SIZE.has(t) || r.tok.length === 1);
    const brand = r.brandTok.length && r.brandTok.every((t) => said.has(t));
    const cover = share(what, said);
    // a brand he named, and something on its menu; or a name his words hold whole
    const fits = brand ? cover > 0 : r.kind === 'published' ? (what.length > 1 && cover === 1) || what.some((t) => said.has(t) && onlyOnAMenu(t)) : what.length > 0 && (cover >= 0.6 || (his && r.kind === 'recipe' && cover > 0));
    if (!fits) continue;
    const sizes = r.tok.filter((t) => SIZE.has(t));
    const sizeOff = sizes.filter((t) => !said.has(t)).length + [...said].filter((t) => SIZE.has(t) && !r.tok.includes(t)).length;
    const heard = [...said].filter((t) => r.tok.includes(t)).length;
    out.push({ row: r, score: cover + (brand ? 0.5 : 0) + (r.kind === 'published' ? 0 : 0.3) + heard * 0.15 - sizeOff * 0.2 - r.tok.length * 0.02 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max).map((x) => x.row);
}

/** The one published row a brand and an item name can only mean, or null.
 *  → { row, byWeight } — `byWeight` when only the size differs ("medium fries",
 *  the small ones on file): the same food, so his weight scales it. */
export function knownByBrand({ brand, name } = {}, rows) {
  const b = tokens(brand);
  if (!b.length || !name) return null;
  const all = tokens(name).filter((t) => !b.includes(t));
  if (!all.length) return null;
  let best = null; let top = 0; let tie = false;
  for (const r of rows) {
    if (r.kind !== 'published' || !(r.brandTok.every((t) => b.includes(t)) || b.every((t) => r.brandTok.includes(t)))) continue;
    const row = new Set(r.tok);
    // "a McRib burger": the menu does not say burger, and need not
    const said = all.filter((t) => row.has(t) || !GENERIC.has(t));
    const heard = new Set(said);
    if (!said.length || said.every((t) => SIZE.has(t))) continue;
    const portion = [...r.tok.filter((t) => PORTIONS.has(t) && t !== 'regular' && !heard.has(t)), ...said.filter((t) => PORTIONS.has(t) && t !== 'regular' && !row.has(t))];
    const kind = [...r.tok.filter((t) => SIZE.has(t) && !PORTIONS.has(t) && !heard.has(t)), ...said.filter((t) => SIZE.has(t) && !PORTIONS.has(t) && !row.has(t))];
    const mine = r.tok.filter((t) => !PORTIONS.has(t)); const his = said.filter((t) => !PORTIONS.has(t));
    // every word that names the food agrees both ways; one stray word is allowed
    const s = Math.min(share(mine, heard), share(his, row)) - kind.length * 0.4 - portion.length * 0.1;
    if (s > top) { best = { row: r, byWeight: portion.length > 0 }; top = s; tie = false; } else if (s === top && best && r.macros.kcal !== best.row.macros.kcal) tie = true;
  }
  if (top < 0.66 || tie) return null;
  return best.byWeight && !best.row.grams ? null : best;
}

const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const WHO = { published: (r) => `published by ${r.brand}`, label: () => 'your label', recipe: () => 'your recipe' };

/** How a row reads in the brief. */
export const knownLine = (r) => `${r.id} | ${r.brand ? `${r.brand} ` : r.kind === 'recipe' ? 'his recipe: ' : 'his label: '}${r.name} | ${r.serve}${r.grams && !/\d\s*g/i.test(r.serve) ? `, ${Math.round(r.grams)} g` : ''}`;

// "6pc Chicken McNuggets" is one serve of six. Told he had six, it is one of that
// row and not six of it: a photo of one box once came to 1,374 kcal for 229.
// Only a menu names a pack this way; a recipe called "4 Ingredient Cocoa Balls" is not one.
function piecesIn(row) {
  if (row.kind !== 'published') return 1;
  const m = /(?:^|\s)(\d{1,2})\s*(?:pcs?|pieces?)?\s(?!\s*-?\s*inch)/i.exec(String(row.name).replace(/^new\s+/i, ''));
  return m && Number(m[1]) > 1 ? Number(m[1]) : 1;
}
const WHOLE_MEAL = /\b(combo|box|boxfull|meal|lunch|bucket|dinner|feast)\b/i;
const off = (a, b) => Math.abs(Math.log(a / b));
function servesOf(row, n, g) {
  const p = piecesIn(row);
  const weighed = g && row.grams ? g / row.grams : null;
  if (p > 1) {
    // his count is of pieces or of packs: the weight says which
    if (weighed) return off(n / p, weighed) <= off(n, weighed) ? n / p : n;
    if (WHOLE_MEAL.test(row.name)) return n === p ? 1 : n;
    return n === 1 ? 1 : n / p;
  }
  // twenty pieces of popcorn chicken in one carton are one serve, by its weight
  return weighed && n / weighed > 3.3 ? weighed : n;
}

/** The row's own numbers for what he had: `n` serves, else by weight, else one.
 *  `byWeight`: another size of the same food, so only its weight can scale it. */
export function priceKnown(row, { n, g, byWeight = false, weighed = true } = {}) {
  let count = Number(n) > 0 && !byWeight ? Number(n) : null;
  const grams = Number(g) > 0 ? Number(g) : null;
  // a burger off a menu is one burger: a weight guessed by eye does not resize it
  // unless it plainly was not the whole of it
  if (count && !row.per100) count = servesOf(row, count, grams);
  if (!count && !byWeight && !weighed && grams && row.grams && grams / row.grams > 0.7 && grams / row.grams < 1.45) count = 1;
  let k; let of; let weight;
  if (row.per100) {
    weight = grams || (row.grams ? row.grams * (count || 1) : null);
    if (!weight) return null;
    k = weight / 100; of = row.per100;
  } else {
    k = count || (grams && row.grams ? grams / row.grams : 1);
    of = row.macros; weight = row.grams ? row.grams * k : grams;
  }
  return {
    macros: { p: r1(of.p * k), c: r1(of.c * k), f: r1(of.f * k), kcal: Math.round(of.kcal * k) },
    ...(weight ? { grams: Math.round(weight) } : {}),
    // what the card says it stands on: one of it, or 100 g of it (mockup 152, frame 6)
    basis: row.per100 ? { kind: 'saved', per: '100g', kcal: Math.round(row.per100.kcal) }
      : { kind: row.kind, per: 'one', kcal: Math.round(row.macros.kcal), ...(row.brand ? { brand: row.brand } : {}), ...(row.grams ? { grams: Math.round(row.grams) } : {}), n: Math.round(k * 100) / 100 },
    source: `${WHO[row.kind](row)}: ${row.name}${row.kind === 'label' ? '' : ` (${k === 1 ? row.serve : `${Math.round(k * 100) / 100} × ${row.serve}`})`}`,
  };
}
