// HIS PRODUCTS, IN HIS RECIPES (1 Nov 2026; mockup 109, approved. 8 Dec 2026:
// one product per INGREDIENT, across every recipe and every version).
//
// His ask, 1 Nov: "add the specific product being used as the ingredient, so
// that Nova can calculate the macronutrients, calories and everything based
// off the actual brands that I use ... rather than it making assumptions."
//
// His ask, 8 Dec: a label he photographs for eggs or sourdough "automatically
// applies to every version of that ingredient across all of my recipes unless
// I change it because I use a specific brand or version for a specific meal",
// so the macros are consistent and accurate. The fault behind it: his
// four-egg version of Bacon & Fried Eggs showed FEWER calories than the
// two-egg one. Two causes, both closed here:
//   - a link was kept per recipe and per line TEXT: "2 egg (90 g)" and
//     "4 eggs (180 g)" were different lines, so his egg label reached one;
//   - the calibration (below) scaled every unlinked line, so the eggs a
//     version added were counted at 60% of their calories, 44% of their fat.
// Now a product belongs to an INGREDIENT (src/productKey.js ingredientKey):
// his usual one, used in every recipe (data/ingredient-products.json), or a
// meal's own (that recipe's `overrides`, which every version of it shares).
//
// The split, kept strict (the same one labelMacros.js keeps):
//   - a MODEL reads a label (scanFood 'label-per100'), and once per recipe
//     says how many grams each line is ("3 eggs" → 150 g) with a plain food
//     name a database holds;
//   - a food database (nutritionFacts.lookupPer100g) gives the estimate for a line with
//     no product of his, and says so;
//   - HIS PRODUCT, when an ingredient has one, is the truth for that line;
//   - CODE scales, sums, divides by servings and rounds. No model adds up.
//
// Stores (operational, so in data/, never the vault):
//   data/products.json              his pantry: one entry per product
//   data/product-photos/<id>.<ext>  the label photo a product was read from
//   data/ingredient-products.json   his usual product for each ingredient
//   data/recipe-lines/<id>.json     a recipe's lines (grams, estimate), its
//                                   calibration, its own products, and
//                                   `counted`: which product its numbers in
//                                   the vault count for each ingredient now.
//                                   Every change moves a recipe from what it
//                                   counts to what he has chosen, so a recipe
//                                   Nova never touched still gets his labels.
// A recipe's **Macros:** lines in the vault (its own and its versions') are
// rewritten through recipes.editMacrosMany (one backup, one write), and the
// receipt carries what each one moved by, so Undo puts them back.

import { readFile, writeFile, mkdir, rename, readdir, copyFile, stat, unlink } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { boundaryArgs } from './spawnBoundary.js';
import { modelFor, effortArgs, laneEnabled, laneOffError } from './modelPrefs.js';
import { parseEnvelope } from './modelSpend.js';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { energyOf } from './nutritionFacts.js';
import { lineKey, leadingCount, ingredientKey, gramsOnLine, itemCount, unitName } from '../../src/productKey.js';
import { portionsOf } from '../../src/recipeScale.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const PANTRY = () => path.join(dataRoot(), 'products.json');
const LINES_DIR = () => path.join(dataRoot(), 'recipe-lines');
const LINKS = () => path.join(dataRoot(), 'ingredient-products.json');
const PHOTOS_DIR = () => path.join(dataRoot(), 'product-photos');
const CLAUDE_BIN = () => process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
const MACROS = ['p', 'c', 'f', 'kcal'];

const round1 = (n) => Math.round(n * 10) / 10;
const norm = (s) => String(s || '').toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['g', 'kg', 'ml', 'l', 'x', 'of', 'the', 'a', 'and', 'or', 'with', 'fresh', 'large', 'small', 'medium', 'tbsp', 'tsp', 'cup', 'cups', 'slices', 'slice', 'raw', 'cooked', 'drained']);
const words = (s) => norm(s).split(' ').filter((w) => w && !STOP.has(w) && !/^\d/.test(w));

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await rename(tmp, file);
}

// ---- quantities ------------------------------------------------------------

// the weight written on the line itself (shared with the phone)
export { gramsOnLine };

/**
 * What ONE of the thing weighs by his label, in grams, and in which unit:
 * "Serving size 90 g (2 eggs)" is 45 g an egg. null when the label gives no
 * count. Pure.
 */
export function itemGrams(product) {
  const g = Number(product?.servingGrams);
  const n = Number(product?.servingItems);
  return g > 0 && n > 0 ? Math.round((g / n) * 100) / 100 : null;
}

// A label misread by a whole serving (one egg at 90 g) would double a line and
// say so nowhere, so the label's weight for one is used only when it is within
// reason of the breakdown's own.
const NEAR = (label, guess) => !(guess > 0) || (label / guess >= 0.6 && label / guess <= 1.7);

/**
 * How many grams a line is, and who says so: the line itself, his label's
 * weight for one of them, or the breakdown's guess. `each`: the label weight
 * the numbers being worked out used (null: none). Pure.
 */
export function lineWeight(text, stored, product = null, each = itemGrams(product)) {
  const written = gramsOnLine(text);
  if (written != null) return { grams: written, from: 'line' };
  const now = leadingCount(text);
  const guess = stored?.grams > 0 && stored.count && now ? stored.grams * (now / stored.count) : stored?.grams;
  const item = product && each > 0 ? itemCount(text) : null;
  if (item && item.unit === unitName(product.servingUnit) && NEAR(item.n * each, guess)) return { grams: item.n * each, from: 'label' };
  return { grams: guess, from: 'guess' };
}

/** A per-100 g block, cleaned; null when any value is missing. Pure. */
export function cleanPer100(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {};
  for (const k of MACROS) {
    const n = Number(v[k]);
    if (!Number.isFinite(n) || n < 0 || n > (k === 'kcal' ? 950 : 100)) return null;
    out[k] = k === 'kcal' ? Math.round(n) : round1(n);
  }
  return out;
}

// ---- the pantry ------------------------------------------------------------

export async function listProducts() {
  const d = await readJson(PANTRY(), { products: [] });
  return Array.isArray(d.products) ? d.products : [];
}

/** Save (or update by id) a product. { name, per100, source, servingGrams?, servingItems?, servingUnit?, photo? }
 * servingItems: how many of the thing one serving is, by its label (2 eggs). */
export async function saveProduct({ id = null, name, per100, source = 'typed', servingGrams = null, servingItems = null, servingUnit = null, photo = undefined, cells = undefined } = {}) {
  const clean = cleanPer100(per100);
  const n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!n) throw Object.assign(new Error('a product needs a name'), { code: 'product' });
  if (!clean) throw Object.assign(new Error('protein, carbs, fat and kcal per 100 g are all needed'), { code: 'product' });
  if (!['label', 'search', 'typed'].includes(source)) source = 'typed';
  const all = await listProducts();
  const at = new Date().toISOString();
  const i = id ? all.findIndex((p) => p.id === id) : -1;
  const keptPhoto = photo !== undefined ? photo : i >= 0 ? all[i].photo || null : null;
  const keptCells = cells !== undefined ? cleanCells(cells) : i >= 0 ? all[i].cells || null : null;
  const grams = Number(servingGrams) > 0 ? Number(servingGrams) : null;
  const items = grams && Number(servingItems) > 0 && Number(servingItems) <= 60 ? Number(servingItems) : null;
  const unit = items ? String(servingUnit || '').replace(/\s+/g, ' ').trim().slice(0, 24) : '';
  const rec = { id: i >= 0 ? all[i].id : randomUUID().slice(0, 8), name: n, per100: clean, source, servingGrams: grams, ...(items ? { servingItems: items } : {}), ...(unit ? { servingUnit: unit } : {}), at, ...(keptPhoto ? { photo: keptPhoto } : {}), ...(keptCells ? { cells: keptCells } : {}) };
  if (i >= 0) all[i] = rec; else all.push(rec);
  await writeJson(PANTRY(), { products: all });
  return rec;
}

/**
 * A product he gave. `labelJob` keeps the label photo it was read from and
 * `cells` where its numbers sat. `replaces`: the product he photographed again
 * (mockup 135 frame 5) or corrected. The same numbers keep that product, so
 * every recipe pointing at it keeps pointing at it and gains the photo; other
 * numbers are a new product (same: false), which the sheet then uses, so the
 * recipes move by code with a receipt. A label that now says what one weighs
 * is other numbers too: every line that is only a count moves. `photoFrom`: a
 * corrected copy keeps the original's photo. → { product, same }
 */
export async function keepOrSaveProduct(body = {}) {
  const all = await listProducts();
  const old = body.replaces ? all.find((p) => p.id === String(body.replaces)) : null;
  const per100 = cleanPer100(body.per100);
  // his correction of a number, or a photo that shows no count, does not
  // forget what the label said one weighs (unless the serving is another)
  if (old && !(Number(body.servingItems) > 0) && (body.servingGrams == null || Number(body.servingGrams) === old.servingGrams)) {
    body = { ...body, servingGrams: old.servingGrams, servingItems: old.servingItems ?? null, servingUnit: old.servingUnit ?? null };
  }
  const weighsTheSame = itemGrams(body) == null || itemGrams(body) === itemGrams(old);
  if (old && per100 && weighsTheSame && JSON.stringify(per100) === JSON.stringify(old.per100)) {
    let product = old;
    if (body.labelJob) product = (await attachLabelPhoto(old.id, String(body.labelJob))) || product;
    if (body.cells && cleanCells(body.cells)) product = await saveProduct({ ...product, cells: body.cells });
    return { product, same: true };
  }
  const { replaces: _r, photoFrom, labelJob, ...fields } = body;
  let product = await saveProduct({ ...fields, id: null });
  if (labelJob) product = (await attachLabelPhoto(product.id, String(labelJob))) || product;
  else if (photoFrom) product = (await copyProductPhoto(String(photoFrom), product.id)) || product;
  return { product, same: old ? false : null };
}

/** His products that fit an ingredient line, best first. Pure over the list. */
export function matchProducts(products, line, max = 3) {
  const want = new Set(words(line));
  if (!want.size) return [];
  return (products || [])
    .map((p) => ({ p, score: words(p.name).filter((w) => want.has(w)).length / want.size }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score || (a.p.at < b.p.at ? 1 : -1))
    .slice(0, max)
    .map((x) => x.p);
}

// ---- the label photo, kept with its product (8 Dec) --------------------------
// His ask: to see the photo and numbers he gave for an ingredient. The scan
// deletes its own folder when it finishes, so the photo is copied aside the
// moment it arrives, and moved to its product when he uses what was read.

const PHOTO_EXT = /^(jpe?g|png|webp|gif)$/;
const pendingPhoto = (jobId, ext) => path.join(PHOTOS_DIR(), 'pending', `${jobId}.${ext}`);

/** Keep a label photo aside under its scan job id; old ones are cleared. */
export async function holdLabelPhoto(jobId, imagePath) {
  const ext = path.extname(imagePath).slice(1).toLowerCase();
  if (!/^[a-z0-9-]{4,40}$/.test(String(jobId)) || !PHOTO_EXT.test(ext)) return null;
  const dest = pendingPhoto(jobId, ext);
  await mkdir(path.dirname(dest), { recursive: true });
  await copyFile(imagePath, dest);
  // a photo never used within two days was not wanted
  const dir = path.dirname(dest);
  for (const f of await readdir(dir).catch(() => [])) {
    const st = await stat(path.join(dir, f)).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 2 * 86400000) await unlink(path.join(dir, f)).catch(() => {});
  }
  return dest;
}

/** The held photo filed under its scan's job id instead of the hold id. */
export async function renameHeldPhoto(holdId, jobId) {
  const dir = path.join(PHOTOS_DIR(), 'pending');
  const held = (await readdir(dir).catch(() => [])).find((f) => f.startsWith(`${holdId}.`));
  if (!held || !/^[a-z0-9-]{4,40}$/.test(String(jobId))) return null;
  const dest = path.join(dir, `${jobId}${path.extname(held)}`);
  await rename(path.join(dir, held), dest);
  return dest;
}

/** Move a held label photo to its product, and record it there. */
export async function attachLabelPhoto(productId, jobId) {
  if (!/^[a-z0-9-]{4,40}$/.test(String(jobId))) return null;
  const dir = path.join(PHOTOS_DIR(), 'pending');
  const held = (await readdir(dir).catch(() => [])).find((f) => f.startsWith(`${jobId}.`));
  if (!held) return null;
  const all = await listProducts();
  const p = all.find((x) => x.id === productId);
  if (!p) return null;
  const file = `${productId}${path.extname(held)}`;
  await mkdir(PHOTOS_DIR(), { recursive: true });
  await rename(path.join(dir, held), path.join(PHOTOS_DIR(), file));
  p.photo = file;
  await writeJson(PANTRY(), { products: all });
  return p;
}

// WHERE EACH NUMBER SAT ON THE LABEL (8 Dec, mockup 135 frame 3): the model
// that reads the label also says where each per-100 value is printed, as
// [left, top, right, bottom] fractions of the photo. Kept only when the four
// boxes make sense together (inside the photo, cell-sized, one column, four
// different cells); otherwise the photo is shown with no marks at all.
export function cleanCells(cells) {
  if (!cells || typeof cells !== 'object') return null;
  const out = {};
  for (const k of MACROS) {
    const b = cells[k];
    if (!Array.isArray(b) || b.length !== 4) return null;
    const [l, t, r, bo] = b.map(Number);
    if (![l, t, r, bo].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return null;
    if (!(r > l && bo > t) || r - l > 0.5 || bo - t > 0.2 || (r - l) * (bo - t) < 0.00005) return null;
    out[k] = [l, t, r, bo].map((n) => Math.round(n * 1000) / 1000);
  }
  const cx = MACROS.map((k) => (out[k][0] + out[k][2]) / 2).sort((a, b) => a - b);
  if (cx[3] - cx[0] > 0.25) return null;
  for (let i = 0; i < MACROS.length; i++) {
    for (let j = i + 1; j < MACROS.length; j++) {
      const a = out[MACROS[i]];
      const b = out[MACROS[j]];
      const inter = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
      if (union > 0 && inter / union > 0.5) return null;
    }
  }
  return out;
}

/** A product's label photo given to another (a corrected copy keeps its photo). */
export async function copyProductPhoto(fromId, toId) {
  const all = await listProducts();
  const from = all.find((x) => x.id === fromId);
  const to = all.find((x) => x.id === toId);
  if (!from?.photo || !to) return null;
  const file = `${toId}${path.extname(from.photo)}`;
  await copyFile(path.join(PHOTOS_DIR(), from.photo), path.join(PHOTOS_DIR(), file));
  to.photo = file;
  if (from.cells && !to.cells) to.cells = from.cells;
  await writeJson(PANTRY(), { products: all });
  return to;
}

/** The file of a product's label photo, or null. */
export async function productPhotoFile(productId) {
  const p = (await listProducts()).find((x) => x.id === productId);
  if (!p?.photo || !/^[a-z0-9-]+\.(jpe?g|png|webp|gif)$/i.test(p.photo)) return null;
  const file = path.join(PHOTOS_DIR(), p.photo);
  return (await stat(file).catch(() => null)) ? file : null;
}

// ---- search: Open Food Facts, Australian products ----------------------------

/** Products named like `q`, with per-100 g values. Empty on a miss or offline. */
export async function searchProducts(q, { fetchImpl = fetch } = {}) {
  const term = String(q || '').trim().slice(0, 80);
  if (!term) return [];
  const url = `https://au.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&json=1&page_size=12&tagtype_0=countries&tag_contains_0=contains&tag_0=australia&fields=code,product_name,brands,nutriments,serving_quantity`;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'NovaOS/1.0 (personal app)' } });
    if (!r.ok) return [];
    const j = await r.json();
    return (j.products || []).map((p) => {
      const n = p.nutriments || {};
      const kcal = n['energy-kcal_100g'] ?? (n.energy_100g != null ? Number(n.energy_100g) / 4.184 : null);
      const per100 = cleanPer100({ p: n.proteins_100g, c: n.carbohydrates_100g, f: n.fat_100g, kcal });
      const name = [p.brands ? String(p.brands).split(',')[0].trim() : '', p.product_name || ''].filter(Boolean).join(' ').trim();
      return per100 && name ? { code: p.code || null, name: name.slice(0, 120), per100, servingGrams: Number(p.serving_quantity) || null } : null;
    }).filter(Boolean).slice(0, 8);
  } catch { return []; }
}

// ---- a recipe's versions and lines -------------------------------------------

const GROUP = /^(?:—\s*.+?\s*—|\*\*.+:\*\*)$/;
const textOf = (i) => (typeof i === 'string' ? i : (i?.qty ? `${i.qty} ${i.name}` : i?.name));
const linesOf = (ingredients) => (ingredients || [])
  .filter((i) => i && !(typeof i === 'object' && i.group))
  .map((i) => String(textOf(i) || '').trim())
  .filter((t) => t && !GROUP.test(t));

/** The recipe and each of its versions, as ingredient line texts. Pure. */
export function versionsOf(recipe) {
  return [
    { altId: null, label: recipe.versionLabel || null, macros: recipe.macros || null, texts: linesOf(recipe.ingredients) },
    ...(recipe.alternates || []).map((a) => ({ altId: a.id, label: a.label, macros: a.macros || null, texts: linesOf(a.ingredients) })),
  ];
}

const linesFile = (id) => {
  if (!/^[a-z0-9-]{1,120}$/.test(String(id))) throw Object.assign(new Error('not a recipe id'), { code: 'recipe' });
  return path.join(LINES_DIR(), `${id}.json`);
};
export async function readLines(recipeId) {
  const d = await readJson(linesFile(recipeId), { lines: {} });
  return d && typeof d.lines === 'object' ? rekeyStore(d) : { lines: {} };
}

// THE NAMES MOVED (19 Dec 2026, mockup 141): an ingredient's name no longer
// carries the shop or the grade ("woolworth lean beef mince" is now "beef
// mince"). What was stored under an old name is read under the new one, so a
// choice he made, a meal's own product and what a recipe counts all carry
// over; the next write keeps the new names. Two old names that are now one
// keep the newest choice (links), the meal's own product, and what the
// numbers counted where one of them counted a product. Pure.
function rekey(obj, pick) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const nk = ingredientKey(k);
    out[nk] = Object.prototype.hasOwnProperty.call(out, nk) ? pick(out[nk], v) : v;
  }
  return out;
}
const counts = (a, b) => a ?? b;
export function rekeyStore(store) {
  if (!store || typeof store !== 'object') return store;
  const next = { ...store };
  if (store.overrides) next.overrides = rekey(store.overrides, (a, b) => a || b);
  if (store.counted) next.counted = rekey(store.counted, counts);
  if (store.countedVersions) next.countedVersions = Object.fromEntries(Object.entries(store.countedVersions).map(([alt, c]) => [alt, rekey(c, counts)]));
  if (Array.isArray(store.calibratedKeys)) next.calibratedKeys = [...new Set(store.calibratedKeys.map(ingredientKey))];
  return next;
}
export const rekeyLinks = (links) => rekey(links, (a, b) => ((a?.at || '') >= (b?.at || '') ? a : b));

// ---- his usual product for each ingredient -----------------------------------

// The links before 8 Dec lived on one recipe's lines. Moved once: the newest
// product he chose for an ingredient becomes his usual one, and a recipe that
// had chosen another keeps it as its own. A copy of every file is kept first.
let migrating = null;
export function _resetLinksForTest() { migrating = null; }
function migrateLegacy() {
  if (!migrating) migrating = doMigrate().catch((e) => { migrating = null; throw e; });
  return migrating;
}
async function doMigrate() {
  const files = (await readdir(LINES_DIR()).catch(() => [])).filter((f) => f.endsWith('.json'));
  const stores = [];
  for (const f of files) {
    const s = await readJson(path.join(LINES_DIR(), f), null);
    if (s?.lines && Object.values(s.lines).some((l) => l?.productId)) stores.push({ f, s });
  }
  if (!stores.length) return;
  const at = new Map((await listProducts()).map((p) => [p.id, p.at || '']));
  const d = await readJson(LINKS(), { links: {} });
  const links = d && typeof d.links === 'object' && d.links ? { ...d.links } : {};
  const legacy = [];
  for (const { s } of stores) for (const l of Object.values(s.lines)) if (l?.productId) legacy.push({ key: ingredientKey(l.text), productId: l.productId, at: at.get(l.productId) || s.at || '' });
  legacy.sort((a, b) => (a.at < b.at ? 1 : -1));
  for (const x of legacy) if (!links[x.key]) links[x.key] = { productId: x.productId, at: x.at || new Date().toISOString() };
  await writeJson(path.join(dataRoot(), 'backups', `recipe-lines-before-ingredients-${Date.now()}.json`), { stores, links: d });
  await writeJson(LINKS(), { links });
  for (const { f, s } of stores) {
    s.overrides = { ...(s.overrides || {}) };
    s.counted = { ...(s.counted || {}) };
    for (const l of Object.values(s.lines)) {
      if (!l?.productId) continue;
      const key = ingredientKey(l.text);
      s.counted[key] = l.productId;
      if (links[key]?.productId !== l.productId && !s.overrides[key]) s.overrides[key] = { productId: l.productId, at: s.at || null };
      delete l.productId;
    }
    // Nova had written this recipe's numbers from its lines
    s.wrote = true;
    await writeJson(path.join(LINES_DIR(), f), s);
  }
}

export async function readLinks() {
  await migrateLegacy();
  const d = await readJson(LINKS(), { links: {} });
  return d && typeof d.links === 'object' && d.links ? rekeyLinks(d.links) : {};
}
async function writeLinks(links) { await writeJson(LINKS(), { links }); }

// "250g lean mince (cooked, drained)": a weight AFTER cooking. A label is per
// 100 g as sold, so his label for every recipe does not count a cooked weight
// (19 Dec, the rehearsal on his data: the chilli's fat went 14 g to 26 g on a
// raw label laid over 250 g of cooked mince); that line keeps Nova's cooked
// estimate. A meal's own choice (Only this meal) is his, and is kept.
export const COOKED_WEIGHT = /\b(cooked|drained)\b/i;
export const cookedLine = (t) => COOKED_WEIGHT.test(String(t || ''));

// The same mismatch the other way round (28 Dec 2026): "rice (dry
// weight)" took the label of a microwave pouch, which is per 100 g COOKED, so
// the line counted at well under half. A line weighed dry never takes the
// every-recipe label of something sold cooked; it keeps Nova's dry estimate.
const DRY_WEIGHT = /\b(dry|uncooked|raw)\b/i;
const SOLD_COOKED = /\b(microwav\w*|(pre-?)?cooked|rice pouch(es)?|ready[- ]to[- ](eat|heat|serve))\b/i;
export const dryLineCookedLabel = (t, product) => DRY_WEIGHT.test(String(t || '')) && SOLD_COOKED.test(String(product?.name || ''));

/** Which product prices an ingredient in this recipe, and why. `text`, the
 * line itself, when known: a cooked weight never takes the usual label, nor a
 * dry weight the label of something sold cooked (`byId`, his products). Pure. */
export function productFor(key, store, links, text = null, byId = null) {
  const o = store?.overrides?.[key];
  if (o) return { productId: o.productId || null, scope: 'meal' };
  if (text != null && cookedLine(text)) return null;
  const l = links?.[key];
  if (text != null && l?.productId && dryLineCookedLabel(text, byId?.get(l.productId))) return null;
  return l?.productId ? { productId: l.productId, scope: 'all' } : null;
}

// ---- the breakdown -------------------------------------------------------------

let deps = null;
export function _setProductDepsForTest(d) { deps = d || null; }

export function breakdownPrompt(recipe, lines) {
  return `A recipe, "${recipe.name}", makes ${recipe.servings || 1} serving${recipe.servings === 1 ? '' : 's'}. For EACH ingredient line below, say how many grams go into the WHOLE recipe, and give a plain food name a nutrition database holds (USDA style: "egg, whole, raw", "english muffin", "cheese, processed slice"). Australian supermarket sizes. Where the line states grams or mL, use that number. Where it is a count ("3 eggs", "6 cheese slices"), use typical Australian weights. A spice or seasoning under 5 g counts as its grams. Also give your own per-100 g estimate for each, which is used ONLY if the database has no match.

Lines:
${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}

Output ONLY a JSON object: {"lines":[{"n":1,"grams":400,"food":"beef, ground, 95% lean","per100":{"p":21,"c":0,"f":5,"kcal":137}}, ...]} with one entry per line, in order. No markdown, no commentary.`;
}

function runBreakdown(prompt) {
  if (deps?.breakdown) return deps.breakdown(prompt);
  if (!laneEnabled('recipe-lines')) throw laneOffError('recipe-lines');
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN(), ['-p', prompt, '--permission-mode', 'bypassPermissions', ...boundaryArgs(''), '--output-format', 'json', '--model', modelFor('recipe-lines'), ...effortArgs('recipe-lines'), '--no-session-persistence'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      try {
        if (code !== 0) throw new Error(err.trim() || `claude exited with code ${code}`);
        const outer = parseEnvelope(out, { lane: 'recipe-lines' });
        const m = firstBalancedObjectMatch(String(outer.result || ''));
        if (!m) throw new Error('the breakdown came back without its JSON');
        resolve(parseModelJson(m[0]));
      } catch (e) { reject(e); }
    });
  });
}

// what a line's estimate is stored as when a database had the food
const FROM_DATABASE = /^(?:USDA|Australian food table):\s*/;
const lookup = async (food, own) => {
  if (deps?.lookup) return deps.lookup(food);
  const { lookupPer100g } = await import('./nutritionFacts.js');
  return lookupPer100g(food, own ? { own } : {});
};

/**
 * Every line with its grams and an estimate, breaking down only the lines not
 * seen before. `texts` defaults to the recipe's own lines; a version passes
 * its own with reference:false, so it never sets the recipe's calibration.
 */
export async function ensureLines(recipe, { reference = true, texts = null } = {}) {
  const store = await readLines(recipe.id);
  const all = texts || versionsOf(recipe)[0].texts;
  const missing = [...new Set(all.filter((t) => !store.lines[lineKey(t)]?.estimate))];
  let changed = false;
  if (missing.length) {
    const parsed = await runBreakdown(breakdownPrompt(recipe, missing));
    const got = Array.isArray(parsed?.lines) ? parsed.lines : [];
    for (let i = 0; i < missing.length; i++) {
      const t = missing[i];
      const g = got.find((x) => Number(x.n) === i + 1) || got[i] || {};
      const grams = gramsOnLine(t) ?? (Number(g.grams) > 0 ? Number(g.grams) : null);
      // the breakdown's own rough figure keeps a match by name honest
      const fact = g.food ? await lookup(String(g.food), cleanPer100(g.per100)) : null;
      const est = fact?.per100g
        ? { per100: { p: round1(fact.per100g.p), c: round1(fact.per100g.c), f: round1(fact.per100g.f), kcal: energyOf(fact.per100g, 100) }, source: `${/^USDA/.test(fact.source || 'USDA') ? 'USDA' : fact.source}: ${fact.matched}` }
        : cleanPer100(g.per100) ? { per100: cleanPer100(g.per100), source: 'Nova\'s estimate (no database match)' } : null;
      const prev = store.lines[lineKey(t)] || {};
      store.lines[lineKey(t)] = { ...prev, text: t, grams, count: gramsOnLine(t) == null ? leadingCount(t) : null, food: g.food || null, estimate: est };
    }
    store.at = new Date().toISOString();
    changed = true;
  }
  // THE RECIPE'S OWN NUMBERS ARE THE REFERENCE (1 Nov 2026, the first real
  // run: linking one lean mince took the muffin from 421 to 465 kcal, because
  // the other ten lines were re-estimated from US data). Taken once, from the
  // recipe itself, before Nova has written any of its numbers: the estimates
  // of its lines are scaled so that, with no product of his, the recipe says
  // exactly what it said. It applies to THOSE ingredients only (8 Dec: it had
  // shrunk the two eggs a version added along with them).
  if (reference) {
    const refKeys = [...new Set(versionsOf(recipe)[0].texts.map(ingredientKey))];
    if (!store.calibration && !store.wrote && recipe.macros) {
      // counted the way its numbers were: a recipe saved from the editor's
      // count already holds his labels (28 Dec: taken as if it held none, the
      // factor blamed his label's difference on every estimate)
      const est = computeRecipe(recipe, store, await listProducts(), { resolve: countedOf(store), calibration: null, calibratedKeys: null });
      if (!est.unresolved.length) {
        store.calibration = isTheCount(recipe.macros, est) ? unscaled() : calibrationFrom(recipe, est);
        store.calibratedKeys = refKeys;
        changed = true;
      }
    } else if (store.calibration && !store.calibratedKeys) {
      store.calibratedKeys = refKeys;
      changed = true;
    }
  }
  if (changed) await writeJson(linesFile(recipe.id), store);
  return store;
}

// What scales the estimates so the recipe says what it says. His labels are
// exact, so the difference belongs to the estimated lines alone; when that
// would stretch them past belief, it is shared over every line instead.
function calibrationFrom(recipe, est) {
  const n = Number(recipe.servings) > 0 ? Number(recipe.servings) : 1;
  const out = {};
  for (const k of MACROS) {
    const want = Number(recipe.macros[k]) * n;
    const label = est.rows.reduce((a, r) => a + (r.from === 'product' ? r.perServing[k] * n : 0), 0);
    const rest = est.raw[k] - label;
    if (!Number.isFinite(want) || !(est.raw[k] > 0)) { out[k] = 1; continue; }
    const own = rest > 0 ? (want - label) / rest : 1;
    out[k] = est.linked && !(own >= 1 / 3 && own <= 3) ? want / est.raw[k] : own;
  }
  return out;
}

// the recipe's numbers ARE the plain count, rounded: nothing to scale (a factor
// taken from the rounding would leave the card off its own lines)
const isTheCount = (macros, c) => !c.unresolved.length && MACROS.every((k) => Math.abs(Number(macros[k]) - c.exact[k]) <= 0.5 + 1e-6);
const unscaled = () => Object.fromEntries(MACROS.map((k) => [k, 1]));
// the recipe's numbers, to the rounding a few moves leave behind
const reproduces = (macros, c) => !c.unresolved.length
  && MACROS.every((k) => Math.abs(Number(macros[k]) - c.exact[k]) <= (k === 'kcal' ? Math.max(4, Number(macros[k]) * 0.01) : 1.5));

/**
 * The recipe broken down, with a calibration that still fits its numbers. It
 * is taken once, and he can save new numbers from the editor's count after
 * (countLines, nothing scaled). Then the plain count reproduces the recipe
 * and the old factor does not: moving a line with it took out less than was
 * ever put in (28 Dec 2026, a label for one line left calories behind). When
 * that is so the factor goes to 1; in doubt it stays as it was.
 */
export async function ensureReference(recipe) {
  const store = await ensureLines(recipe);
  if (!store.calibration || !recipe.macros) return store;
  const products = await listProducts();
  const resolve = countedOf(store);
  const plain = computeRecipe(recipe, store, products, { resolve, calibration: null, calibratedKeys: null });
  if (MACROS.every((k) => store.calibration[k] === 1)) return store;
  if (!isTheCount(recipe.macros, plain)) {
    if (reproduces(recipe.macros, computeRecipe(recipe, store, products, { resolve }))) return store;
    if (!reproduces(recipe.macros, plain)) return store;
  }
  store.calibration = unscaled();
  await writeJson(linesFile(recipe.id), store);
  return store;
}

/** The recipe and every version broken down; the recipe's own lines first. */
export async function ensureAll(recipe) {
  await ensureReference(recipe);
  let store = null;
  for (const v of versionsOf(recipe).slice(1)) store = await ensureLines(recipe, { reference: false, texts: v.texts });
  return store || readLines(recipe.id);
}

/**
 * The macros per serving, from the lines: his product where the ingredient has
 * one, the estimate otherwise (calibrated only for the ingredients the
 * calibration was taken from). Pure.
 * → { perServing, exact, linked, total, unresolved:[], rows, raw }
 */
export function computeRecipe(recipe, store, products, { links = {}, resolve = null, calibration = store.calibration || null, calibratedKeys = store.calibratedKeys || null, texts = null } = {}) {
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const lines = texts || versionsOf(recipe)[0].texts;
  const n = Number(recipe.servings) > 0 ? Number(recipe.servings) : 1;
  const sum = { p: 0, c: 0, f: 0, kcal: 0 };
  const raw = { p: 0, c: 0, f: 0, kcal: 0 };
  let linked = 0;
  const unresolved = [];
  const rows = lines.map((t) => {
    const s = store.lines?.[lineKey(t)] || {};
    const key = ingredientKey(t);
    const basis = resolve ? basisEntry(resolve(key)) : null;
    const src = resolve
      ? ((cookedLine(t) || dryLineCookedLabel(t, byId.get(basis.productId))) && !store.overrides?.[key] ? null : { productId: basis.productId, scope: null })
      : productFor(key, store, links, t, byId);
    const product = src?.productId ? byId.get(src.productId) || null : null;
    const named = product ? { id: product.id, name: product.name } : null;
    // the weight: on the line itself, else what his label says one weighs,
    // else the breakdown's guess moved with the count. Numbers taken before
    // his label's weight counted are worked out with the guess they used.
    const { grams, from: weighed } = lineWeight(t, s, product, resolve ? basis.each : itemGrams(product));
    const per100 = product ? product.per100 : s.estimate?.per100;
    if (!per100 || !(grams > 0)) { unresolved.push(t); return { text: t, key, product: named, scope: src?.scope || null }; }
    if (product) linked += 1;
    const calibrate = !product && calibration && (!calibratedKeys || calibratedKeys.includes(key));
    const share = {};
    for (const m of MACROS) {
      const v = per100[m] * (grams / 100);
      raw[m] += v;
      const counted = calibrate ? v * (calibration[m] ?? 1) : v;
      sum[m] += counted;
      share[m] = counted / n;
    }
    return { text: t, key, grams, weighed, product: named, scope: src?.scope || null, per100, from: product ? 'product' : 'estimate', estimate: s.estimate?.source || null, perServing: share };
  });
  const exact = { p: sum.p / n, c: sum.c / n, f: sum.f / n, kcal: sum.kcal / n };
  const perServing = { p: Math.round(exact.p), c: Math.round(exact.c), f: Math.round(exact.f), kcal: Math.round(exact.kcal) };
  return { perServing, exact, linked, total: lines.length, unresolved, rows, raw };
}

// ---- what a change moves ---------------------------------------------------------

// A version is moved only when it is the recipe with some of its lines
// changed (the four-egg version keeps the bread and bacon as they were). A
// version with every line as the recipe's, or all scaled by one number, is
// the same food portioned another way ("Portioned into 7 serves", "Original"
// for the whole tray), and nothing written there says how many serves; its
// numbers are left as written.
// → null when it is a tweak Nova can move, else why its numbers stay
function notATweak(mainRows, rows) {
  const grams = (rs) => { const m = new Map(); for (const r of rs) if (r.grams > 0) m.set(r.key, (m.get(r.key) || 0) + r.grams); return m; };
  const a = grams(mainRows);
  const ratios = [...grams(rows).entries()].map(([k, g]) => (a.get(k) ? g / a.get(k) : null));
  const kept = ratios.some((r) => r != null && Math.abs(r - 1) < 0.01);
  const changed = ratios.some((r) => r == null || Math.abs(r - 1) >= 0.01) || a.size !== ratios.length;
  if (kept && changed) return null;
  if (!changed) return 'it is the recipe portioned another way, so its numbers stay as written';
  return 'none of its lines is the recipe\'s at the same amount, so Nova cannot tell what portion its numbers are for';
}
// With no serves written, Nova divides by one. If the recipe's numbers are
// then less than half, or more than double, what its lines add up to, its
// numbers are for some portion Nova cannot see (the biscoff slice: 175 kcal
// a serve against a whole tray of lines), and moving them would be a guess.
const SANE = (recipe, c) => Number(recipe.servings) > 0 || !c || (c.kcal >= 0.5 && c.kcal <= 2);
const roundLike = (was, v) => (Number.isInteger(Number(was)) ? Math.round(v) : round1(v));

/** What the recipe's numbers count for each ingredient, as a resolver. */
// What a version's numbers count. A version saved from a tweak or an edit
// was worked out with his products as they were then (computedMacros), so
// it keeps its own record (countedVersions); one without falls back to the
// recipe's.
export const basisOf = (store, altId = null) => (altId ? store.countedVersions?.[altId] ?? store.counted ?? {} : store.counted ?? {});
// An entry is the product, and the label weight for one of it the numbers used
// ({ productId, each }); a bare id is from before 29 Dec, when every count was
// weighed by the breakdown.
function basisEntry(v) { return v && typeof v === 'object' ? { productId: v.productId || null, each: v.each || null } : { productId: v || null, each: null }; }
const countedOf = (store, altId = null) => { const b = basisOf(store, altId); return (key) => b[key] || null; };
// the part of a store Undo needs to put back what the numbers count
const basisSnapshot = (store) => ({ counted: store.counted || {}, countedVersions: store.countedVersions || {} });
/** His choice now for each ingredient of the recipe (null: the estimate). */
export function choiceOf(recipe, store, links, products) {
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const entry = (id) => { const each = itemGrams(byId.get(id)); return id && each ? { productId: id, each } : id || null; };
  const out = {};
  for (const t of versionsOf(recipe).flatMap((v) => v.texts)) {
    const key = ingredientKey(t);
    out[key] = out[key] || entry(productFor(key, store, links, t)?.productId);
  }
  return out;
}

/**
 * Each version of one recipe moved from what its numbers count (store.counted)
 * to his choice now (links, and the recipe's own). Pure. Each version: status
 * 'move' (with `delta`, per serving, applied to what the file says), 'same',
 * or 'skip' with why. full: a version Nova itself computed is recomputed
 * outright (the repair of what the old calibration got wrong), never the
 * recipe's own numbers.
 */
export function planRecipe(recipe, store, products, links, { full = false, keys = null } = {}) {
  const versions = versionsOf(recipe);
  const calib = store.calibration || null;
  const mainAfter = computeRecipe(recipe, store, products, { links, texts: versions[0].texts });
  const out = [];
  // "14 sliders = 7 meals" with numbers per meal: Nova's sums divide by the
  // 14, so a move would be per slider laid on a meal's numbers (19 Dec, the
  // rehearsal: 58 g protein to 35, when his mince alone is 43 g a meal)
  const portions = portionsOf(recipe);
  for (const v of versions) {
    const base = { altId: v.altId, label: v.label, was: v.macros };
    if (!v.macros) { out.push({ ...base, status: 'skip', why: 'its macros are not set yet' }); continue; }
    if (portions?.clash) { out.push({ ...base, status: 'skip', why: `its numbers are for one of ${portions.n} ${portions.noun}, and Nova counts its lines as ${portions.of} ${portions.ofNoun}, so it left them as written` }); continue; }
    if (!calib && !store.wrote) { out.push({ ...base, status: 'skip', why: 'Nova could not account for its numbers from its lines' }); continue; }
    if (!SANE(recipe, calib)) { out.push({ ...base, status: 'skip', why: 'its numbers and its lines are too far apart for Nova to move them' }); continue; }
    const a = v.altId ? computeRecipe(recipe, store, products, { links, texts: v.texts }) : mainAfter;
    if (a.unresolved.length) { out.push({ ...base, status: 'skip', why: `Nova could not work out ${a.unresolved.slice(0, 2).join('; ')}` }); continue; }
    const notTweak = v.altId ? notATweak(mainAfter.rows, a.rows) : null;
    if (notTweak) { out.push({ ...base, status: 'skip', why: notTweak }); continue; }
    let delta;
    if (full && v.altId) {
      delta = Object.fromEntries(MACROS.map((k) => [k, a.exact[k] - Number(v.macros[k])]));
    } else {
      const b = computeRecipe(recipe, store, products, { resolve: countedOf(store, v.altId), texts: v.texts });
      if (b.unresolved.length) { out.push({ ...base, status: 'skip', why: `Nova could not work out ${b.unresolved.slice(0, 2).join('; ')}` }); continue; }
      delta = Object.fromEntries(MACROS.map((k) => [k, a.exact[k] - b.exact[k]]));
      // Numbers that ARE what the lines came to land on what they come to now,
      // not on a rounded number moved by a rounded step (29 Dec: four labels in
      // one morning left a card a gram off its own lines).
      if (MACROS.some((k) => Math.abs(delta[k]) > 1e-6) && reproduces(v.macros, b)) delta = Object.fromEntries(MACROS.map((k) => [k, a.exact[k] - Number(v.macros[k])]));
    }
    const now = Object.fromEntries(MACROS.map((k) => [k, roundLike(v.macros[k], Number(v.macros[k]) + delta[k])]));
    const same = MACROS.every((k) => Number(now[k]) === Number(v.macros[k]));
    const cooked = same && keys ? v.texts.find((t) => keys.includes(ingredientKey(t)) && cookedLine(t) && !store.overrides?.[ingredientKey(t)] && links?.[ingredientKey(t)]) : null;
    const byId = new Map((products || []).map((p) => [p.id, p]));
    const dry = same && keys ? v.texts.find((t) => keys.includes(ingredientKey(t)) && !store.overrides?.[ingredientKey(t)] && dryLineCookedLabel(t, byId.get(links?.[ingredientKey(t)]?.productId))) : null;
    if (dry) { out.push({ ...base, status: 'skip', why: `its ${ingredientKey(dry).split(' ').pop()} is weighed dry, and your label is per 100 g cooked, so that line keeps Nova’s dry estimate` }); continue; }
    if (cooked) { out.push({ ...base, status: 'skip', why: `its ${ingredientKey(cooked).split(' ').pop()} is weighed cooked, and your label is per 100 g as sold, so that line keeps Nova’s cooked estimate` }); continue; }
    out.push({ ...base, status: same ? 'same' : 'move', delta, now });
  }
  return out;
}

// the edits for the vault: a MOVE (delta), applied to what the file says when
// it is written, so two changes close together both land; the repair sets
// numbers outright (macros)
const editsOf = (recipeId, plan, { full = false } = {}) => plan.filter((x) => x.status === 'move')
  .map((x) => (full && x.altId ? { id: recipeId, altId: x.altId, macros: x.now, label: x.label } : { id: recipeId, altId: x.altId, delta: x.delta, label: x.label }));

/** Write the edits in one go. → what each version was and now is. */
async function writeVersions(vaultPath, edits) {
  if (!edits.length) return [];
  const { editMacrosMany } = deps?.recipes || await import('./recipes.js');
  const r = await editMacrosMany(vaultPath, edits.map(({ id, altId, macros, delta }) => (delta ? { id, altId, delta } : { id, altId, macros })));
  const applied = r?.applied || [];
  return edits.map((e) => {
    const a = applied.find((x) => x.id === e.id && (x.altId || null) === (e.altId || null)) || {};
    return { ...e, was: a.was || null, now: a.now || e.macros || null };
  });
}
// what Undo keeps of an edit: the move to take back, or the numbers to restore
const undoOf = (e) => (e.delta ? { id: e.id, altId: e.altId, delta: e.delta, was: e.was, now: e.now } : { id: e.id, altId: e.altId, was: e.was, now: e.now });

// ---- the page --------------------------------------------------------------------

/** Each line of the recipe and its versions with his product on it, by line key. */
export async function lineState(recipe) {
  const store = await readLines(recipe.id);
  const links = await readLinks();
  const byId = new Map((await listProducts()).map((p) => [p.id, p]));
  const out = {};
  for (const t of versionsOf(recipe).flatMap((v) => v.texts)) {
    const key = ingredientKey(t);
    const src = productFor(key, store, links, t, byId);
    const p = src?.productId ? byId.get(src.productId) : null;
    if (p) out[lineKey(t)] = { productId: p.id, product: p.name, scope: src.scope, ingredient: key, per100: p.per100, source: p.source, photo: !!p.photo };
  }
  return out;
}
export { lineKey, ingredientKey };

// ---- choosing a product --------------------------------------------------------------

// A recipe written: its numbers now count his choice, but only when the
// recipe's own numbers moved with it (a recipe Nova could not move still
// counts what it counted, and is tried again the next time)
function settle(store, recipe, links, plan, products) {
  const now = choiceOf(recipe, store, links, products);
  let next = store;
  for (const x of plan) {
    if (!['move', 'same'].includes(x.status)) {
      // a version left as written goes on counting what it counted, not what
      // the recipe's own numbers have just moved to
      if (x.altId && next !== store && !store.countedVersions?.[x.altId]) next = { ...next, countedVersions: { ...(next.countedVersions || {}), [x.altId]: store.counted || {} } };
      continue;
    }
    if (!x.altId) next = { ...next, counted: now, wrote: true };
    else next = { ...next, countedVersions: { ...(next.countedVersions || {}), [x.altId]: now } };
  }
  return next;
}

/**
 * His product for an ingredient. scope 'all' (his usual, in every recipe;
 * productId null takes it away everywhere), 'meal' (this recipe and its
 * versions only), or 'usual' (this recipe back to his usual one). This
 * recipe is recomputed and written now; `others` are the recipes his usual
 * one reaches, for applyElsewhere. Refuses, writing nothing, when this
 * recipe's own lines cannot be worked out.
 */
export async function setIngredientProduct(vaultPath, { recipeId, line, productId = null, scope = 'all' }) {
  const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const recipe = recipes.find((r) => r.id === recipeId);
  if (!recipe) throw Object.assign(new Error('recipe not found'), { code: 'recipe' });
  const all = versionsOf(recipe).flatMap((v) => v.texts);
  const text = all.find((t) => lineKey(t) === lineKey(line)) || all.find((t) => ingredientKey(t) === ingredientKey(line));
  // A line he has typed in the editor and not saved yet (mockup 141): his
  // choice is kept for its ingredient, and this recipe's numbers wait for
  // his Save, which counts it.
  const unsaved = !text;
  if (unsaved && !lineKey(line)) throw Object.assign(new Error('that line is not in the recipe'), { code: 'recipe' });
  if (!['all', 'meal', 'usual'].includes(scope)) scope = 'all';
  const key = ingredientKey(text || line);
  const wasMacros = recipe.macros ? { ...recipe.macros } : null;
  const products = await listProducts();
  if (productId && !products.some((p) => p.id === productId)) throw Object.assign(new Error('no such product'), { code: 'product' });

  const linksBefore = await readLinks();
  const store = unsaved ? await readLines(recipe.id) : await ensureAll(recipe);
  const links = { ...linksBefore };
  const chosen = { ...store, overrides: { ...(store.overrides || {}) } };
  const at = new Date().toISOString();
  if (scope === 'all') {
    if (productId) links[key] = { productId, at }; else delete links[key];
    delete chosen.overrides[key];
  } else if (scope === 'meal') {
    chosen.overrides[key] = { productId: productId || null, at };
  } else {
    delete chosen.overrides[key];
  }
  const own = unsaved ? { linked: 0, total: 0, unresolved: [] } : computeRecipe(recipe, chosen, products, { links });
  if (own.unresolved.length) {
    throw Object.assign(new Error(`Nova could not work out ${own.unresolved.length === 1 ? 'a line' : `${own.unresolved.length} lines`} (${own.unresolved.slice(0, 2).join('; ')}), so the numbers were left as they are`), { code: 'unresolved' });
  }
  const plan = unsaved ? [] : planRecipe(recipe, chosen, products, links, { keys: [key] });
  const edits = editsOf(recipe.id, plan);
  if (scope === 'all') await writeLinks(links);
  await writeJson(linesFile(recipe.id), settle(chosen, recipe, links, plan, products));
  const done = await writeVersions(vaultPath, edits);

  const mainDone = done.find((e) => !e.altId);
  const others = scope !== 'all' ? [] : recipes
    .filter((r) => r.id !== recipe.id && versionsOf(r).some((v) => v.texts.some((t) => ingredientKey(t) === key)))
    .map((r) => r.id);
  return {
    key, scope,
    macros: mainDone?.now || wasMacros,
    was: wasMacros,
    linked: own.linked, total: own.total,
    versions: plan.map(({ altId, label, status, was, now, why }) => ({ altId, label, status, was, now: now || null, why: why || null })),
    others,
    undo: {
      route: 'recipe-products', v: 2, key,
      links: scope === 'all' ? { [key]: linksBefore[key] || null } : null,
      overrides: { [recipe.id]: store.overrides?.[key] || null },
      counted: { [recipe.id]: basisSnapshot(store) },
      edits: done.map(undoOf),
    },
  };
}

/** The old name: his product on one line becomes his usual one for it. */
export async function linkProduct(vaultPath, recipeId, lineText, productId) {
  return setIngredientProduct(vaultPath, { recipeId, line: lineText, productId, scope: 'all' });
}

/**
 * His choices carried to every recipe with one of these ingredients that does
 * not count them yet (a meal with its own keeps it). Slow: a recipe Nova has
 * never broken down asks the model once. Every recipe is written in ONE
 * edit; `stillWanted` is asked just before, so an Undo meanwhile stops it.
 * → { updated:[{id, altId, name, label, was, now}], skipped:[{id, name, why}], undo }
 */
export async function applyElsewhere(vaultPath, { keys, recipeIds = null, stillWanted = async () => true, onStage = () => {} }) {
  const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const products = await listProducts();
  const links = await readLinks();
  const want = new Set(keys || []);
  const hasKey = (r) => versionsOf(r).some((v) => v.texts.some((t) => want.has(ingredientKey(t))));
  const targets = recipes.filter((r) => (recipeIds ? recipeIds.includes(r.id) : true) && hasKey(r));
  const edits = [];
  const skipped = [];
  const settled = [];
  const counted = {};
  let i = 0;
  for (const recipe of targets) {
    i += 1;
    onStage(`Working out ${recipe.name} (${i} of ${targets.length})`);
    let store;
    try { store = await ensureAll(recipe); } catch (e) { skipped.push({ id: recipe.id, name: recipe.name, why: `Nova could not break it down (${e.message})` }); continue; }
    const plan = planRecipe(recipe, store, products, links, { keys: [...want] });
    for (const x of plan) {
      const v = versionsOf(recipe).find((y) => y.altId === x.altId);
      if (x.status === 'skip' && v?.texts.some((t) => want.has(ingredientKey(t)))) skipped.push({ id: recipe.id, name: recipe.name, label: x.label, why: x.why });
    }
    const mine = editsOf(recipe.id, plan).map((e) => ({ ...e, name: recipe.name }));
    const next = settle(store, recipe, links, plan, products);
    if (mine.length || next !== store) { edits.push(...mine); settled.push({ id: recipe.id, store: next }); counted[recipe.id] = basisSnapshot(store); }
  }
  if (!(await stillWanted())) return { updated: [], skipped, stopped: true, undo: [] };
  const done = await writeVersions(vaultPath, edits);
  for (const { id, store } of settled) await writeJson(linesFile(id), store);
  return { updated: done, skipped, undo: done.map(undoOf), counted };
}

/**
 * The versions Nova computed with the old calibration, worked out again from
 * their lines (8 Dec: the four-egg version at 444 kcal against the two-egg
 * one at 471). Only recipes Nova had broken down, only tweaks, never the
 * recipe's own numbers. One edit; `write: false` only says what would change.
 */
export async function repairVersions(vaultPath, { write = true } = {}) {
  const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const products = await listProducts();
  const links = await readLinks();
  const files = new Set((await readdir(LINES_DIR()).catch(() => [])).map((f) => f.replace(/\.json$/, '')));
  const edits = [];
  const skipped = [];
  for (const recipe of recipes) {
    if (!files.has(recipe.id) || !(recipe.alternates || []).length) continue;
    const store = await ensureAll(recipe);
    // the recipe's own numbers must already count his choices: the versions
    // are worked out against the same products
    const plan = planRecipe(recipe, { ...store, counted: choiceOf(recipe, store, links, products) }, products, links, { full: true });
    for (const x of plan) if (x.altId && x.status === 'skip') skipped.push({ id: recipe.id, name: recipe.name, label: x.label, why: x.why });
    const mine = editsOf(recipe.id, plan, { full: true }).filter((e) => e.altId);
    for (const e of mine) { const x = plan.find((y) => y.altId === e.altId); edits.push({ ...e, name: recipe.name, was: x.was, now: x.now }); }
  }
  if (!write) return { edits, skipped };
  const done = await writeVersions(vaultPath, edits);
  return { edits: done, skipped, undo: done.map(undoOf) };
}

// ---- which lines his labels already cover (mockup 146) -------------------------------------

/**
 * "1 of 14 counted from your labels": for each line of a recipe, whether his
 * product counts for it (productFor, the same rule the 141 count and every
 * recipe's numbers use: this meal's own product, else his usual one, never a
 * cooked weight on a label). Code only: no breakdown, no model, nothing
 * written. → { labels, of, names:[ingredient key] }
 */
export async function labelCoverage(recipeId, ingredients) {
  const texts = linesOf(ingredients).slice(0, 80);
  const store = await readLines(recipeId).catch(() => ({ overrides: {} }));
  const links = await readLinks();
  const byId = new Map((await listProducts()).map((p) => [p.id, p]));
  const names = [];
  for (const t of texts) {
    const key = ingredientKey(t);
    if (productFor(key, store, links, t, byId)?.productId) names.push(key);
  }
  return { labels: names.length, of: texts.length, names: names.slice(0, 6) };
}

// ---- the editor's count (mockup 141) ------------------------------------------------------

// A line with no amount written and a few grams at most is a seasoning: the
// editor folds them into one row ("6 seasonings, about 20 g in all").
const SEASONING_MAX_G = 30;
const isSeasoning = (text, grams) => gramsOnLine(text) == null && leadingCount(text) == null && grams > 0 && grams <= SEASONING_MAX_G;

/**
 * What each line of the editor counts (19 Dec 2026, mockup 141, his yes):
 * his product where the ingredient has one (his usual, or this meal's own),
 * Nova's estimate otherwise, and what the whole recipe and each serving come
 * to. The lines are the ones in the editor, saved or not; a line Nova has not
 * seen is broken down once. The estimates are NOT scaled to the recipe's own
 * numbers here: this is the count from the lines, which is the point of
 * working them out. Nothing is written but the breakdown cache.
 * → { servings, rows:[{text, key, grams, from, product, scope, source, seasoning, whole}], whole, perServing, labels, estimates, unresolved }
 */
export async function countLines(vaultPath, { recipeId, ingredients, servings = null }) {
  const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
  const { recipes } = await loadRecipeData(vaultPath);
  const recipe = recipes.find((r) => r.id === recipeId);
  if (!recipe) throw Object.assign(new Error('recipe not found'), { code: 'recipe' });
  const texts = linesOf((ingredients || []).map((t) => String(t || '').slice(0, 200))).slice(0, 80);
  if (!texts.length) return { servings: 1, rows: [], whole: { p: 0, c: 0, f: 0, kcal: 0 }, perServing: { p: 0, c: 0, f: 0, kcal: 0 }, labels: 0, estimates: 0, unresolved: [] };
  const n = Number(servings) > 0 ? Number(servings) : Number(recipe.servings) > 0 ? Number(recipe.servings) : 1;
  const store = await ensureLines(recipe, { reference: false, texts });
  const products = await listProducts();
  const sourceOf = new Map(products.map((p) => [p.id, p.source || null]));
  const c = computeRecipe({ ...recipe, servings: n }, store, products, { links: await readLinks(), texts, calibration: null, calibratedKeys: null });
  const rows = c.rows.map((r) => {
    const whole = r.per100 && r.grams > 0 ? Object.fromEntries(MACROS.map((m) => [m, r.per100[m] * (r.grams / 100)])) : null;
    return {
      text: r.text, key: r.key, grams: r.grams > 0 ? Math.round(r.grams) : null,
      from: whole ? r.from : 'unresolved',
      product: r.product ? { ...r.product, source: sourceOf.get(r.product.id) || null } : null, scope: r.scope,
      // what the estimate is of: the database food, or Nova's own guess
      source: r.from !== 'estimate' ? null : FROM_DATABASE.test(r.estimate || '') ? String(r.estimate).replace(FROM_DATABASE, '') : 'no database match',
      seasoning: !!whole && r.from === 'estimate' && isSeasoning(r.text, r.grams),
      per100: whole ? { p: round1(r.per100.p), c: round1(r.per100.c), f: round1(r.per100.f), kcal: Math.round(r.per100.kcal) } : null, // for the batch calculator (batchCook.js)
      whole: whole ? { p: round1(whole.p), c: round1(whole.c), f: round1(whole.f), kcal: Math.round(whole.kcal) } : null,
    };
  });
  const whole = Object.fromEntries(MACROS.map((m) => [m, c.exact[m] * n]));
  return {
    servings: n, rows,
    whole: { p: Math.round(whole.p), c: Math.round(whole.c), f: Math.round(whole.f), kcal: Math.round(whole.kcal) },
    perServing: c.perServing,
    labels: rows.filter((r) => r.from === 'product').length,
    estimates: rows.filter((r) => r.from === 'estimate').length,
    unresolved: c.unresolved,
  };
}

// ---- the product sheet (mockup 135) ------------------------------------------------------

async function overridesByKey() {
  const out = {};
  for (const f of (await readdir(LINES_DIR()).catch(() => [])).filter((x) => x.endsWith('.json'))) {
    const s = rekeyStore(await readJson(path.join(LINES_DIR(), f), null));
    for (const [k, v] of Object.entries(s?.overrides || {})) if (v) (out[k] ||= new Set()).add(f.replace(/\.json$/, ''));
  }
  return out;
}

/**
 * What the sheet shows for each line with his product: the product, where it
 * counts, the line's grams, the photo and where its numbers sat; and for each
 * ingredient, how many recipes have it, how many use their own, and his usual
 * one. Lines are keyed by lineKey, across the recipe and every version.
 */
export async function sheetState(recipe, recipes = []) {
  const store = await readLines(recipe.id);
  const links = await readLinks();
  const byId = new Map((await listProducts()).map((p) => [p.id, p]));
  const lines = {};
  for (const t of versionsOf(recipe).flatMap((v) => v.texts)) {
    const key = ingredientKey(t);
    const src = productFor(key, store, links, t, byId);
    const p = src?.productId ? byId.get(src.productId) : null;
    if (!p) continue;
    const { grams, from: weighed } = lineWeight(t, store.lines?.[lineKey(t)], p);
    lines[lineKey(t)] = { productId: p.id, product: p.name, scope: src.scope, ingredient: key, per100: p.per100, source: p.source, at: p.at || null, photo: !!p.photo, cells: p.cells || null, grams: grams > 0 ? Math.round(grams) : null, weighed: grams > 0 ? weighed : null };
  }
  const ingredients = {};
  const keys = new Set(Object.values(lines).map((l) => l.ingredient));
  if (keys.size) {
    const own = await overridesByKey();
    for (const key of keys) {
      const uses = recipes.filter((r) => versionsOf(r).some((v) => v.texts.some((t) => ingredientKey(t) === key))).map((r) => r.id);
      const usual = links[key]?.productId ? byId.get(links[key].productId) : null;
      // a recipe whose every line of it is weighed cooked keeps Nova's cooked
      // estimate, so the label does not count there (a meal's own aside)
      const cooked = recipes.filter((r) => uses.includes(r.id) && !own[key]?.has(r.id)
        && versionsOf(r).flatMap((v) => v.texts).filter((t) => ingredientKey(t) === key).every(cookedLine)).length;
      ingredients[key] = { uses: uses.length, own: uses.filter((id) => own[key]?.has(id)).length, cooked, usual: usual ? { id: usual.id, name: usual.name } : null };
    }
  }
  return { lines, ingredients };
}

// ---- a recipe's food changed (recipes.onRecipeFood, registered by index.js) -------------

async function markCounted(recipe, altId) {
  const store = await readLines(recipe.id);
  const now = choiceOf(recipe, store, await readLinks(), await listProducts());
  const next = altId ? { ...store, countedVersions: { ...(store.countedVersions || {}), [altId]: now } } : { ...store, counted: now };
  await writeJson(linesFile(recipe.id), next);
  return next;
}

const carryTimers = new Map();
/**
 * What a change to a recipe's food means for his products (8 Dec, his yes).
 * A NEW recipe counts none of them yet, so they are carried to it, with a
 * receipt and Undo. A version saved from a tweak, or an edit, was worked out
 * with his products as they are (computedMacros), so it is marked as counting
 * them. A promoted version swaps records with the recipe.
 */
export async function handleRecipeFood(vaultPath, event, { delayMs = 4000 } = {}) {
  if (!event?.id) return null;
  const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
  const recipe = (await loadRecipeData(vaultPath)).recipes.find((r) => r.id === event.id);
  if (!recipe) return null;
  if (event.kind === 'alternate') return event.altId ? markCounted(recipe, event.altId) : null;
  if (event.kind === 'edit') return markCounted(recipe, event.altId || null);
  if (event.kind === 'promote') {
    const store = await readLines(recipe.id);
    const was = store.counted || {};
    const versions = { ...(store.countedVersions || {}) };
    const promoted = versions[event.altId] ?? was;
    delete versions[event.altId];
    if (event.demotedId) versions[event.demotedId] = was;
    await writeJson(linesFile(recipe.id), { ...store, counted: promoted, countedVersions: versions });
    return null;
  }
  if (event.kind !== 'add') return null;
  clearTimeout(carryTimers.get(recipe.id));
  return new Promise((resolve) => {
    carryTimers.set(recipe.id, setTimeout(() => {
      carryTimers.delete(recipe.id);
      carryToRecipe(vaultPath, recipe.id).then(resolve, (e) => { console.error('carrying his products failed:', e.message); resolve(null); });
    }, delayMs));
  });
}

/** His products carried to one recipe; filed as a receipt with Undo when anything moved. */
export async function carryToRecipe(vaultPath, recipeId) {
  const keys = Object.keys(await readLinks());
  if (!keys.length) return null;
  const r = await applyElsewhere(vaultPath, { keys, recipeIds: [recipeId] });
  if (!r.updated.length) return r;
  const { createRecord } = deps?.inbox || await import('./inboxStore.js');
  const name = r.updated[0].name;
  const main = r.updated.find((u) => !u.altId) || r.updated[0];
  const at = new Date().toISOString();
  await createRecord({
    id: randomUUID().slice(0, 8), kind: 'recipe-products', source: 'capture', mode: 'auto', status: 'filed',
    text: `Your products carried to ${name}`, createdAt: at, filedAt: at, auto: true,
    destination: `${name}: ${main.was?.kcal} to ${main.now?.kcal} kcal, ${main.was?.p} to ${main.now?.p} g protein`,
    decision: { route: 'recipe-products', confidence: 'high', title: 'Your products, in a new recipe', reason: r.updated.map((u) => `${u.name}${u.label ? ` (${u.label})` : ''}: ${u.was?.kcal} to ${u.now?.kcal} kcal`).join('; '), payload: { updated: r.updated.map(({ id, altId, name: n, label, was, now }) => ({ id, altId, name: n, label, was, now })), skipped: r.skipped } },
    undoData: { route: 'recipe-products', v: 2, key: null, links: null, overrides: {}, counted: r.counted || {}, edits: r.undo },
  });
  return r;
}

// ---- undo -----------------------------------------------------------------------------

/** Undo: the product choice as it was, and every Macros line it moved, back. */
export async function undoLink(vaultPath, undo) {
  if (undo?.v === 2) {
    if (undo.links) {
      const links = await readLinks();
      for (const [k, v] of Object.entries(undo.links)) { if (v) links[k] = v; else delete links[k]; }
      await writeLinks(links);
    }
    const ids = new Set([...Object.keys(undo.overrides || {}), ...Object.keys(undo.counted || {})]);
    for (const id of ids) {
      const s = await readLines(id);
      if (undo.key && id in (undo.overrides || {})) {
        const o = undo.overrides[id];
        s.overrides = { ...(s.overrides || {}) };
        if (o) s.overrides[undo.key] = o; else delete s.overrides[undo.key];
      }
      if (undo.counted && id in undo.counted) {
        const b = undo.counted[id] || {};
        // a snapshot holds both records; a receipt from earlier today holds the recipe's map alone
        if (b.counted || b.countedVersions) { s.counted = b.counted || {}; s.countedVersions = b.countedVersions || {}; } else s.counted = b;
      }
      await writeJson(linesFile(id), s);
    }
    // numbers nobody has touched since go back to exactly what they were; ones
    // that have moved again only give back this move
    const { loadRecipeData } = deps?.recipes || await import('./recipes.js');
    const { recipes } = await loadRecipeData(vaultPath);
    const untouched = (e) => {
      const r = recipes.find((x) => x.id === e.id);
      const m = r && versionsOf(r).find((v) => (v.altId || null) === (e.altId || null))?.macros;
      return !!(m && e.was && e.now) && MACROS.every((k) => Number(m[k]) === Number(e.now[k]));
    };
    const back = (undo.edits || []).filter((e) => e.delta || e.was)
      .map((e) => (e.delta && !untouched(e) ? { id: e.id, altId: e.altId, delta: Object.fromEntries(MACROS.map((k) => [k, -Number(e.delta[k] || 0)])) } : { id: e.id, altId: e.altId, macros: e.was }));
    await writeVersions(vaultPath, back);
    const first = (undo.edits || []).find((e) => !e.altId) || (undo.edits || [])[0];
    return back.length
      ? `${back.length === 1 ? 'the numbers are' : `${back.length} sets of numbers are`} back to what they were${first?.was ? ` (${first.was.p} g protein, ${first.was.kcal} kcal)` : ''}`
      : 'your product choice is back to what it was';
  }
  // a receipt from before 8 Dec: one recipe, one line
  const { editRecipe } = deps?.recipes || await import('./recipes.js');
  const links = await readLinks();
  const key = ingredientKey(undo.line);
  const s = await readLines(undo.recipeId);
  s.overrides = { ...(s.overrides || {}) };
  if ((undo.productId || null) === (links[key]?.productId || null)) delete s.overrides[key];
  else s.overrides[key] = { productId: undo.productId || null, at: new Date().toISOString() };
  await writeJson(linesFile(undo.recipeId), s);
  if (undo.macros) await editRecipe(vaultPath, undo.recipeId, { macros: undo.macros });
  return `the recipe's numbers are back to ${undo.macros ? `${undo.macros.p} g protein, ${undo.macros.kcal} kcal` : 'what they were'}`;
}
