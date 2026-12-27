// How a saved label and a database food read on screen (mockup 141, 19 Dec
// 2026). Display only: the stored names never change. Pure.

// "Woolworths Lean Beef Mince 1 kg (90% meat 10% fat)" → "Woolworths Lean
// Beef Mince": the pack size and the bracketed note say which pack, not what
// the food is, and they pushed the name onto two lines.
export function shelfName(name) {
  const full = String(name || '').trim();
  const s = full
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s+\d+(?:\.\d+)?\s*(?:kg|g|ml|l|pack|pk)\s*$/i, '')
    .trim();
  return s || full;
}

// "Rice, white, long-grain, regular, raw, enriched" → "white rice, raw".
// Database names run from the food to its details; he reads the food the
// way he would say it, then whether it is raw, frozen, cooked or dried.
const STATES = /^(raw|frozen|cooked|dried|dry|canned|boiled|roasted|baked|fried|grilled|steamed)$/;
const KIND_FIRST = new Set(['spices', 'seeds', 'nuts', 'soup', 'beverages', 'sweets', 'snacks', 'cereals']);
export function plainFood(desc) {
  const parts = String(desc || '').replace(/^(?:USDA|Australian food table):\s*/i, '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!parts.length) return '';
  const [a, b] = parts;
  let head = a;
  let rest = parts.slice(1);
  if (b && STATES.test(b)) head = a;
  else if (b && KIND_FIRST.has(a)) { head = b; rest = parts.slice(2); }
  else if (b && b.split(/\s+/).length <= 2 && !b.includes(a.replace(/s$/, ''))) { head = `${b} ${a}`; rest = parts.slice(2); }
  const state = rest.find((p) => STATES.test(p));
  return state ? `${head}, ${state}` : head;
}
