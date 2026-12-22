// ONE ROW PER FOOD (mockup 142, his yes 19 Dec 2026).
//
// "2 kg Dovers beef mince" from Boy-kibble and "750 g extra lean beef mince"
// from Cheesy Pizza Bowls sat on two rows, because their words differ, and
// he could not see that his list wanted 2.75 kg of one thing. The list's
// items are now grouped by the FOOD (src/productKey.js ingredientKey: no
// amount, brand, shop or grade), the same name his saved labels use, so his
// mince label can say how many packs that is.
//
// The items themselves are untouched: each stays its own line in the vault,
// with its own meal, and a meal's share is ticked on its own as before
// (mockup 118). A row's figures (how much, how many packs, the price) are
// for what is still to get, so a share ticked last week never swells this
// week's amount; the ticked shares stay in the row, drawn as bought, until
// he clears what he got.
//
// Shared by the phone and the Mac (server/lib/shopPrices.js reads a price
// for each row's term). Pure.

import { ingredientKey } from './productKey.js';
import { lineKey, packOf, frac } from './shopPrice.js';

export const foodKey = (name) => ingredientKey(name);
export const up = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// how many groups an item can join: a legacy optimistic row (`pending`)
// waits on its own until the Mac sorts it
function bucketOf(it) {
  if (it.pending) return `pending:${it.id}`;
  return foodKey(it.name) || lineKey(it.name) || `id:${it.id}`;
}

/** The list's items as rows: [{ key, term, food, name, items, got, merged }].
 * One row per food, every item of it, ticked or not. `term` is what a shop
 * is asked for and what reads and pins are keyed by: a row of one name keeps
 * that name's key (lineKey, as before 142), a joined row asks for the food.
 * Pure. */
export function foodRows(items) {
  const order = [];
  const by = new Map();
  for (const it of items || []) {
    if (!it || !it.name) continue;
    const b = bucketOf(it);
    if (!by.has(b)) { by.set(b, []); order.push(b); }
    by.get(b).push(it);
  }
  const out = order.map((b) => {
    const its = by.get(b);
    if (b.startsWith('pending:')) return { key: b, term: b, food: null, name: its[0].name, items: its, got: its.every((i) => i.checked), merged: false };
    const keys = [...new Set(its.map((i) => lineKey(i.name)).filter(Boolean))];
    const merged = keys.length > 1;
    const term = merged ? lineKey(b) || keys[0] : keys[0] || `id:${its[0].id}`;
    return { key: term, term, food: b, name: merged ? up(b) : its[0].name, items: its, got: its.every((i) => i.checked), merged };
  });
  // two foods never share a row key (the screen keys rows by it)
  const seen = new Map();
  for (const r of out) {
    const n = seen.get(r.key) || 0;
    seen.set(r.key, n + 1);
    if (n) r.key = `${r.key}#${n}`;
  }
  return out;
}

// an amount in its family, as the list writes it ("2.75 kg", "450 g", "2")
export function fmtNeed(n) {
  if (!n) return '';
  if (n.fam === 'g') return n.q >= 1000 ? `${+(n.q / 1000).toFixed(2)} kg` : `${Math.round(n.q)} g`;
  if (n.fam === 'ml') return n.q >= 1000 ? `${+(n.q / 1000).toFixed(2)} L` : `${Math.round(n.q)} ml`;
  if (n.fam === 'n') return frac(n.q);
  return n.say || '';
}

// HIS LABEL'S PACK (mockup 141's labels, mockup 142's count). A label whose
// name says its size ("Woolworths Lean Beef Mince 1 kg") turns a row's need
// into packs: 2.75 kg is 3 of the 1 kg, 250 g spare. A label with no size in
// its name gives no count: Nova does not guess a pack.
export function labelPack(name) {
  const p = packOf(name);
  if (p.g > 0) return { g: p.g, pack: p.g >= 1000 ? `${+(p.g / 1000).toFixed(2)} kg` : `${Math.round(p.g)} g` };
  if (p.ml > 0) return { ml: p.ml, pack: p.ml >= 1000 ? `${+(p.ml / 1000).toFixed(2)} L` : `${Math.round(p.ml)} ml` };
  return null;
}

/** packs of his label for a need: { count, spare, text } or null. Pure. */
export function packsFor(need, label) {
  if (!need || !label || !(need.q > 0)) return null;
  const size = need.fam === 'g' ? label.g : need.fam === 'ml' ? label.ml : null;
  if (!(size > 0)) return null;
  const count = Math.max(1, Math.ceil(need.q / size - 1e-9));
  const spare = count * size - need.q;
  return { count, spare, text: `${count} × ${label.name} ${label.pack}` };
}


// A DISH, SHORT (mockup 142): "High Protein Baked Omelette" is "the
// omelette" in a sentence about it; a name that does not shorten cleanly
// ("Rice cakes with banana and honey", "Cheesy Pizza Bowls") is said whole.
export const NOT_A_DISH = new Set(['bowls', 'bowl', 'meals', 'meal', 'recipe', 'mix', 'prep', 'version', 'batch', 'plate', 'box', 'boxes', 'tray', 'trays', 'containers']);
export function shortDish(name) {
  const s = String(name || '').trim().replace(/\s*\([^)]*\)\s*$/, '');
  if (!s || /\b(with|and)\b|[&,(]/i.test(s)) return null;
  const words = s.split(/\s+/);
  if (words.length < 2 || words.length > 4) return null;
  const last = words[words.length - 1].toLowerCase();
  if (NOT_A_DISH.has(last) || !/^[a-z][a-z-]+$/.test(last)) return null;
  return `the ${last}`;
}

// a source that is a door, not a dish (Reminders, the add bar, the Inbox)
export const SELF_SOURCE = /^(reminders|text|voice|inbox|siri)$/i;
export const isDish = (source) => !!source && !SELF_SOURCE.test(String(source));
