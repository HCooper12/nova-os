// A DISH'S NAME, SHORT ENOUGH FOR A BUTTON (23 Dec 2026, mockup 147). His
// recipes are named in full ("High Protein Baked Omelette", "Rice cakes with
// banana and honey"); a card says the dish. Rules on the words themselves, no
// list of his dishes, and a name that does not shorten cleanly is said whole.

import { NOT_A_DISH, shortDish } from './shopFood.js';

const CONTAINER = new Set(['pouch', 'bar', 'tub', 'bottle', 'can', 'packet', 'sachet', 'carton']);

/** "High Protein Baked Omelette" -> "Baked Omelette", "YoPRO 20g … pouch (175g)" -> "YoPRO pouch". */
export function dishTitle(name) {
  const full = String(name || '').replace(/\s+/g, ' ').trim();
  let s = full.replace(/\s*\([^)]*\)/g, '').replace(/\s+(with|topped with)\s.*$/i, '').replace(/\b\d+(\.\d+)?\s?(g|kg|ml|l)\b/gi, '').replace(/\s+/g, ' ').trim();
  const lighter = s.replace(/^high[- ]protein\s+/i, '');
  if (lighter && lighter !== s) s = lighter;
  const w = s.split(' ');
  if (w.length > 3 && CONTAINER.has(w[w.length - 1].toLowerCase())) return `${w[0]} ${w[w.length - 1].toLowerCase()}`;
  return s || full;
}

/** In a sentence: "the smoothie", "the rice cakes". A long name goes by its last word. */
export function theDish(name) {
  const t = dishTitle(name);
  const w = t.split(' ');
  const last = w[w.length - 1].toLowerCase();
  if (w.length > 3 && /^[a-z][a-z-]+$/.test(last) && !NOT_A_DISH.has(last) && !/[&,]/.test(t)) return `the ${last}`;
  return /^the /i.test(t) ? t : `the ${logName(name)}`;
}

/** After "Log": a plain dish drops its capital, a name keeps its own ("rice cakes", "Works Burger"). */
export function logName(name) {
  const t = dishTitle(name);
  const w = t.split(' ');
  return w.length > 1 && w.slice(1).every((x) => x === x.toLowerCase()) && /^[A-Z][a-z]+$/.test(w[0]) ? t.charAt(0).toLowerCase() + t.slice(1) : t;
}

/** "Beef mince boy-kibble" -> "Boy-kibble": the dish in as few words as fit `max` letters. */
export function fewWords(name, max = 20) {
  const t = dishTitle(name);
  if (t.length <= max) return t;
  const short = (shortDish(t) || theDish(t)).replace(/^the /i, '');
  return short.length < t.length && !short.includes(' ') ? short[0].toUpperCase() + short.slice(1) : t;
}
