// A described recipe, held on the phone while he checks it (mockup 127).
//
// The Mac did the reading and the first sums (server/lib/recipeDescribe.js).
// Each line comes back with its per-100 g figures, so when he changes an
// amount here the line and every total follow by arithmetic on the phone,
// with no second trip to the Mac. Pure functions only: the sheet renders
// what these return, and the tests pin the numbers.

const r1 = (n) => Math.round(n * 10) / 10;
const MASS = new Set(['g', 'ml']);

/** A line's macros at a given count: per100 × (count × gramsEach) / 100. */
export function lineAt(line, count = line.count) {
  const c = Math.max(0, Number(count) || 0);
  const grams = c * (Number(line.gramsEach) || 0);
  const p = line.per100 || {};
  const k = grams / 100;
  return {
    ...line,
    ...(count !== line.count ? { guessed: false } : {}),
    count: c,
    grams: Math.round(grams),
    macros: { p: r1((p.p || 0) * k), c: r1((p.c || 0) * k), f: r1((p.f || 0) * k), kcal: Math.round((p.kcal || 0) * k) },
  };
}

/** Sum of the lines, then per serve. Never divides by less than one. */
export function totalsOf(lines, servings = 1) {
  const t = { p: 0, c: 0, f: 0, kcal: 0 };
  for (const l of lines || []) { t.p += l.macros.p; t.c += l.macros.c; t.f += l.macros.f; t.kcal += l.macros.kcal; }
  const n = Math.max(1, Math.round(Number(servings) || 1));
  const total = { p: r1(t.p), c: r1(t.c), f: r1(t.f), kcal: Math.round(t.kcal) };
  return { total, perServing: { p: r1(t.p / n), c: r1(t.c / n), f: r1(t.f / n), kcal: Math.round(t.kcal / n) } };
}

/** How far one tap of − / + moves the amount. */
export function stepOf(line) {
  if (MASS.has(line.unit)) return (line.count || 0) >= 100 ? 25 : 5;
  return (line.count || 0) < 1 || (line.count || 0) % 1 ? 0.5 : 1;
}

const fmtCount = (n) => {
  const whole = Math.floor(n);
  const frac = Math.round((n - whole) * 100) / 100;
  const f = frac === 0.5 ? '½' : frac === 0.25 ? '¼' : frac === 0.75 ? '¾' : frac ? String(frac).slice(1) : '';
  return whole ? `${whole}${f}` : (f || '0');
};

// a word unit takes an s past one ("3 rashers"); mass units never do
export function unitWord(unit, count) {
  const u = String(unit || '').trim();
  if (!u || MASS.has(u)) return u;
  if (count <= 1) return u;
  if (/(s|sh|ch|x)$/.test(u)) return `${u}es`;
  if (/[^aeiou]y$/.test(u)) return `${u.slice(0, -1)}ies`;
  return `${u}s`;
}

/** "3 rashers" / "200 g" / "2 eggs": the amount as he would say it. */
export function amountText(line) {
  const n = line.count || 0;
  if (MASS.has(line.unit)) return `${Math.round(n)} ${line.unit}`;
  return `${fmtCount(n)} ${unitWord(line.unit, n)}`.trim();
}

/** The line written into the vault: "3 rashers bacon (60 g)". */
export function ingredientText(line) {
  const food = String(line.food || line.text || '').trim();
  if (MASS.has(line.unit)) return `${Math.round(line.count || 0)} ${line.unit} ${food}`.trim();
  // a unit that IS the food ("2 eggs" of food "Eggs") is not said twice
  const unit = unitWord(line.unit, line.count || 0);
  const said = food.toLowerCase().startsWith(String(line.unit || '').toLowerCase()) ? '' : ` ${unit}`;
  return `${fmtCount(line.count || 0)}${said} ${food} (${line.grams} g)`.replace(/\s+/g, ' ').trim();
}

/**
 * Split what he typed into the lines Nova will look for, so the reading
 * state can show HIS words at once. Commas, "and", "with", "+", new lines.
 * Only for display while the Mac works; the Mac's own lines replace these.
 */
export function splitWords(text) {
  return String(text || '')
    .split(/\n|,|;|\+|\band\b|\bwith\b|&/i)
    .map((s) => s.replace(/\s+/g, ' ').trim().replace(/^(?:of|a|an)\s+/i, ''))
    .filter((s) => s.length > 1)
    .slice(0, 12);
}

const SOURCE_TAG = { label: 'Your label', usda: 'Standard values', estimate: "Nova's estimate" };
export const sourceTag = (s) => SOURCE_TAG[s] || 'Standard values';

/**
 * Pin a label photo to a line (the "Which line is this for?" fix): the
 * line takes the label's per-100 g figures and says so. What it had before
 * is kept as its fallback, so the label can come off again.
 */
export function attachLabel(line, photo) {
  if (!photo?.per100) return line;
  const fallback = line.source === 'label' ? line.fallback : { per100: line.per100, source: line.source, sourceDetail: line.sourceDetail };
  return lineAt({ ...line, per100: { ...photo.per100 }, source: 'label', photo: photo.index, sourceDetail: photo.product || line.sourceDetail, ...(fallback ? { fallback } : {}) });
}

/** Take a label off a line: it goes back to its own standard figures. */
export function detachLabel(line) {
  if (line.source !== 'label' || !line.fallback) return line;
  const { fallback, ...rest } = line;
  return lineAt({ ...rest, per100: { ...fallback.per100 }, source: fallback.source, sourceDetail: fallback.sourceDetail, photo: null });
}

/**
 * Move a label photo to another line (or to none, toIdx = -1). The line it
 * was on goes back to its own figures; the new line takes the label's.
 * Returns the new lines and the photo indexes no line uses any more.
 */
export function moveLabel(lines, photo, toIdx) {
  const out = lines.map((l) => (l.photo === photo.index ? detachLabel(l) : l));
  if (toIdx >= 0 && out[toIdx]) out[toIdx] = attachLabel(out[toIdx].source === 'label' ? detachLabel(out[toIdx]) : out[toIdx], photo);
  return out;
}

/** Which line (index) a photo is on, or -1. */
export const lineOfPhoto = (lines, index) => lines.findIndex((l) => l.photo === index && l.source === 'label');

/** The body for POST /api/recipes/quick, from the checked draft. */
export function saveBody(draft) {
  const servings = Math.max(1, Math.round(Number(draft.servings) || 1));
  const { perServing } = totalsOf(draft.lines, servings);
  return {
    name: String(draft.name || '').trim(),
    category: draft.category,
    ...(servings > 1 ? { servings } : {}),
    macros: perServing,
    ingredients: draft.lines.map(ingredientText),
    method: (draft.method || []).map((s) => String(s).trim()).filter(Boolean),
  };
}
