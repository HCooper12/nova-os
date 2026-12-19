import { splitAmount } from './shopAmount.js';

// WHAT A RECIPE EDIT CHANGED (mockup 143 frame 10). Pure: the lines as they
// stood before Save and as he saved them, matched by ingredient name, so the
// receipt can say "cooked white rice  400 g → 450 g" and nothing it cannot
// stand behind. A line with the same name and the same text is not a change.

const GROUP = /^—\s*(.+?)\s*—$/;
const key = (name) => String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
const parse = (line) => {
  const text = String(line || '').trim();
  const { amount, name } = splitAmount(text);
  // "400g" is shown as "400 g", the way the frame and the list write it
  // the row names the food, never its note: "cooked white rice", not
  // "(about 125g dry, 70g cooked per bowl)" after it (mockup 143 frame 10)
  const label = String(name || text).replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim() || name || text;
  return { text, amount: (amount || '').replace(/^(\d[\d./]*)([a-zA-Z]+)$/, '$1 $2'), name: label, key: key(name || text) };
};
const lines = (list) => (list || []).map((l) => String(l || '').trim()).filter((l) => l && !GROUP.test(l)).map(parse);

/**
 * @param before {ingredients: string[], method: string[], macros: {p,c,f,kcal}|null}
 * @param after  the same shape, as saved
 * @returns {{ rows: object[], changes: number }}
 *   rows: { kind: 'changed'|'added'|'removed', name, was, now }
 *       | { kind: 'method', steps }   steps = how many differ
 *       | { kind: 'macros', was, now } text for each side
 */
export function diffRecipeEdit(before, after) {
  const rows = [];
  const b = lines(before?.ingredients);
  const a = lines(after?.ingredients);
  const used = new Set();
  for (const x of a) {
    const i = b.findIndex((y, n) => !used.has(n) && y.key === x.key);
    if (i === -1) { rows.push({ kind: 'added', name: x.name, now: x.amount }); continue; }
    used.add(i);
    const y = b[i];
    if (y.text === x.text) continue;
    rows.push({ kind: 'changed', name: x.name, was: y.amount || 'no amount', now: x.amount || 'no amount' });
  }
  b.forEach((y, i) => { if (!used.has(i)) rows.push({ kind: 'removed', name: y.name, was: y.amount }); });

  const bm = (before?.method || []).map((s) => String(s).trim()).filter(Boolean);
  const am = (after?.method || []).map((s) => String(s).trim()).filter(Boolean);
  if (am.length || bm.length) {
    let steps = Math.abs(am.length - bm.length);
    for (let i = 0; i < Math.min(am.length, bm.length); i++) if (am[i] !== bm[i]) steps++;
    if (steps) rows.push({ kind: 'method', steps });
  }

  const m0 = before?.macros;
  const m1 = after?.macros;
  if (m1 && (!m0 || ['p', 'c', 'f', 'kcal'].some((k) => Number(m0[k]) !== Number(m1[k])))) {
    // only the numbers that moved, so the row stays one short line
    const LABEL = { p: 'g protein', c: 'g carbs', f: 'g fat', kcal: 'kcal' };
    const moved = ['p', 'c', 'f', 'kcal'].filter((k) => !m0 || Number(m0[k]) !== Number(m1[k]));
    const say = (m) => (m ? moved.map((k) => `${Math.round(m[k])} ${LABEL[k]}`).join(' · ') : 'not set');
    rows.push({ kind: 'macros', was: say(m0), now: say(m1) });
  }
  return { rows, changes: rows.length };
}

// leading words that describe an ingredient without naming it
const MODIFIER = new Set(['cooked', 'uncooked', 'raw', 'dried', 'fresh', 'frozen', 'canned', 'tinned', 'white', 'brown', 'black', 'red', 'green',
  'whole', 'lean', 'extra', 'large', 'small', 'light', 'low', 'fat', 'free', 'reduced', 'basmati', 'jasmine', 'long', 'grain']);

// "cooked white rice" → "rice": how he would say it in a sentence
export function shortIngredientName(name) {
  const words = key(name).split(' ').filter(Boolean);
  while (words.length > 1 && MODIFIER.has(words[0])) words.shift();
  return words.slice(-2).join(' ') || 'ingredient';
}

// THE PORTION, IN THE RECIPE'S OWN WORDS. Its Serves noun when it has one;
// otherwise a "per bowl" its ingredient lines say at least twice (his Works
// Burger says it three times and has no Serves line). Never a guess beyond
// the recipe's own text: one mention, or none, stays "serving".
export function portionNoun(noun, ingredients) {
  if (String(noun || '').trim()) return noun;
  const seen = {};
  for (const l of ingredients || []) {
    for (const m of String(l).toLowerCase().matchAll(/\bper (?:single )?([a-z]{3,12})\b/g)) seen[m[1]] = (seen[m[1]] || 0) + 1;
  }
  const best = Object.entries(seen).filter(([w, n]) => n >= 2 && !/^(serv(e|ing)s?|portions?|person|day|week|kg|g|cup|tbsp|tsp)$/.test(w)).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

// "bowls" → "bowl"; no noun, or the generic one, is "serving"
export function portionWord(noun) {
  const n = String(noun || '').toLowerCase().trim();
  if (!n || /^servings?$/.test(n)) return 'serving';
  if (/ies$/.test(n)) return `${n.slice(0, -3)}y`;
  if (/(ch|sh|x|ss)es$/.test(n)) return n.slice(0, -2);
  return n.replace(/s$/, '');
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The receipt as the page draws it (RecipeEditReceipt.jsx), from App's
 * recipeReceipt state: the title and sub, one row per change, and the gold
 * "kept as they were" line while the macros stand still. Both idioms read this.
 */
export function editReceiptView(app, rc) {
  if (!rc) return null;
  const { rows, changes } = diffRecipeEdit(rc.before, rc.after);
  const first = rows.find((r) => r.kind === 'changed' || r.kind === 'added' || r.kind === 'removed');
  const kept = rc.after?.macros;
  return {
    key: rc.key,
    at: rc.at,
    title: `Saved to ${rc.name}`,
    sub: `${plural(changes, 'change')}, in your vault`,
    rows: rows.map((r, i) => ({ ...r, key: `${r.kind}:${r.name || ''}:${i}` })),
    held: rc.held && kept && first ? {
      name: shortIngredientName(first.name),
      p: Math.round(kept.p),
      kcal: Math.round(kept.kcal),
      portion: portionWord(rc.noun),
      busy: !!rc.held.busy,
      error: rc.held.error || null,
      recount: () => app.recountRecipeEdit(),
    } : null,
    undo: () => app.undoRecipeEditReceipt(),
  };
}
