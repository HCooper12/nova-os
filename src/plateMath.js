// THE PLATE'S SUMS (28 Dec 2026, mockup 152): how sure a reading is, and what
// happens to it when he weighs the plate, taps an answer or drags one weight.
//
// Shared, pure and import-free on purpose, like batchMath.js: the phone shows
// each number as he types it, with no second wait, and the Mac prices and
// corrects with the very same arithmetic, so what he saw is what is logged.
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

/* ------------------------------ what was poured --------------------------- */

// WHAT STANDS IN A GLASS. The main word decides: "mashed potato with milk" is a
// potato, "beer battered fish" is fish, and a smoothie bowl is a bowl.
const POURED = /\b(juice|water|beer|ale|lager|stout|wine|champagne|prosecco|cider|milk|coffee|tea|cordial|smoothie|milkshake|thickshake|shake|coca[- ]?cola|cola|coke|pepsi|sprite|fanta|solo|lemonade|tonic|kombucha|chai|latte|cappuccino|mocha|espresso|long black|flat white|(?:hot|iced) chocolate|beverage|spirit|vodka|gin|rum|whisk(?:e)?y|bourbon|cocktail|liqueur|port|sherry|sake|eggnog|babyccino|carlton draught|(?:soft)?drink)s?$/;
const ASIDE = /\b(cans?|glass(?:es)?|bottles?|cups?|mugs?|pints?|schooners?|stubb(?:y|ies)|jugs?|large|small|medium|regular|plain|chilled|cold|half|of|a|an|the|zero|max|no sugar|sugar free|diet|light|lite|classic|original|\d+ ?(?:ml|l)?)\b/g;
const mainWords = (s) => s.split(/,|\(| with | in | on | made | from /)[0].replace(ASIDE, ' ').replace(/\s+/g, ' ').trim();
export function isDrink(name, find) {
  const s = String(find || name || '').toLowerCase();
  return !/\bcoconut (milk|cream)\b|\bmilk, coconut\b|\b(prawn|seafood|fruit) cocktail\b/.test(s) && POURED.test(mainWords(s));
}
const CEREAL = /\b(weet ?-?bix|cereal|porridge|oats|muesli|granola|corn ?flakes|bran|rice bubbles|nutri-?grain)\b/i;
const poured = (l) => (l.drink != null ? !!l.drink : isDrink(l.name, l.find));
const inTheBowl = (lines) => { const bowl = lines.some((l) => CEREAL.test(`${l.name} ${l.find || ''}`)); return lines.filter((l) => !poured(l) || (bowl && /\bmilk\b/i.test(l.name))); };
/** The lines a scale would have held: the food, and not the glass beside it. Milk
 *  over cereal is in the bowl. Lines that already add up were all on it. */
export function onTheScale(lines, total) {
  const sum = lines.reduce((a, l) => a + (l.g || 0), 0);
  if (Math.abs(sum - total) <= total * 0.06) return lines;
  const food = inTheBowl(lines);
  return food.length ? food : lines;
}

/* --------------------------------- one line ------------------------------- */

const EXACT = /^(read from the label|published|your label|your recipe)/;
/** A label, a chain's own figure, his own recipe: nothing about it was guessed. */
export const isExact = (l) => EXACT.test(l?.source || '');

const EXTRAS = [['fibreG', 1], ['sugarG', 1], ['sodiumMg', 0]];
/** The same food, `k` times as much of it: every figure moves together. */
export function scaleLine(line, k) {
  const out = { ...line, macros: { p: r1(line.macros.p * k), c: r1(line.macros.c * k), f: r1(line.macros.f * k), kcal: Math.round(line.macros.kcal * k) } };
  if (line.grams > 0) out.grams = Math.max(1, Math.round(line.grams * k));
  for (const [key, dp] of EXTRAS) if (Number.isFinite(line[key])) out[key] = dp ? r1(line[key] * k) : Math.round(line[key] * k);
  delete out.gramsLow; delete out.gramsHigh; // a weight he gave has no range
  return out;
}

/* ---------------------------------- range --------------------------------- */

// AN HONEST RANGE: it held the true calories 78 to 87 times in 100 on every set of
// weighed meals. The weights it was unsure of, how far recipes differ from the
// table's, and what is left over when both are right. A label or a chain's own
// figure has no recipe to be unsure of.
function halfRange(lines) {
  let weight = 0; let recipe = 0; let rest = 0;
  for (const l of lines) {
    if (isExact(l)) continue;
    const k = l.macros?.kcal || 0;
    if (l.grams > 0 && l.gramsHigh > l.gramsLow) weight += (1.2 * k * (l.gramsHigh - l.gramsLow) / 2 / l.grams) ** 2;
    recipe += (0.2 * k) ** 2; rest += 0.08 * k;
  }
  return Math.sqrt(weight + recipe + rest ** 2);
}
const around = (total, half) => ({ low: Math.max(0, Math.round(total - half)), high: Math.round(total + half) });
export const kcalRange = (lines) => around(lines.reduce((a, l) => a + (l.macros?.kcal || 0), 0), halfRange(lines));

/* ------------------------------ what he changes --------------------------- */

export const sumLines = (lines) => {
  const t = lines.reduce((a, l) => ({ p: a.p + num(l.macros?.p), c: a.c + num(l.macros?.c), f: a.f + num(l.macros?.f), kcal: a.kcal + num(l.macros?.kcal) }), { p: 0, c: 0, f: 0, kcal: 0 });
  return { p: r1(t.p), c: r1(t.c), f: r1(t.f), kcal: Math.round(t.kcal) };
};
/** What the lines on the plate were read as, in grams, all together. */
export const readWeight = (lines) => inTheBowl(lines || []).reduce((a, l) => a + num(l.grams), 0);
/** Weighing helps when some part of the food was weighed by eye. */
export function canWeigh(lines) {
  const food = inTheBowl(lines || []);
  return food.length > 0 && food.every((l) => l.grams > 0 && l.macros) && food.some((l) => !l.fixed && !isExact(l));
}

const NEVER = 0.2; const TOO_MUCH = 5;
// The weights once the plate is known to hold `w` grams of food: a part he had
// already weighed, or that a label gave, stands. Null when `w` cannot be right.
function weighed(lines, w) {
  const at = lines.map((l, i) => ({ i, g: num(l.grams), name: l.name, find: l.find, drink: l.drink, set: !!l.fixed || isExact(l) })).filter((x) => x.g > 0);
  const on = onTheScale(at, w);
  let loose = on.filter((x) => !x.set);
  let left = w - on.filter((x) => x.set).reduce((a, x) => a + x.g, 0);
  if (!loose.length || left <= 0) { loose = on; left = w; }
  const k = left / loose.reduce((a, x) => a + x.g, 0);
  if (!(k >= NEVER && k <= TOO_MUCH)) return null;
  return new Map(loose.map((x) => [x.i, x.g * k]));
}

/**
 * The plate as he has set it: `w` grams of food on the scale, one of the tap
 * answers, one line dragged on its own.
 * @param {{ lines: object[], answers?: object[] }} plate  the reading as it came
 * @param {{ w?: number|null, a?: number|null, own?: object, sure?: object, times?: number }} tune
 *   `times`: how many of a burger, against how many it was read as. `own`: grams by line, for lines he dragged. `sure`: the lines whose weight is his.
 * @returns {{ lines, macros, range: {low,high}|null, scaled: boolean }}
 */
export function tunePlate(plate, tune = {}) {
  const base = plate?.lines || [];
  const byScale = tune.w > 0 ? weighed(base, tune.w) : null;
  const reply = (plate?.answers || [])[tune.a ?? -1] || null;
  const plain = []; // without the answer: how unsure he is does not grow with it
  const lines = base.map((l, i) => {
    if (!l.macros) { plain.push(l); return l; }
    const g = tune.own?.[i] ?? byScale?.get(i) ?? null;
    const times = i === 0 && tune.times > 0 ? tune.times : 1;
    const k = (g > 0 && l.grams > 0 ? g / l.grams : 1) * times;
    const his = byScale?.has(i) || !!tune.sure?.[i];
    const at = his || k !== 1 ? { ...scaleLine(l, k), ...(his ? { fixed: true } : {}), ...(l.basis?.n ? { basis: { ...l.basis, n: l.basis.n * times } } : {}) } : l;
    plain.push(at);
    if (!reply || reply.line !== i || !(reply.kcal || reply.p || reply.c || reply.f)) return at;
    const m = l.macros; const add = (x, d) => Math.max(0, num(x) + num(d)) * k;
    return { ...at, macros: { p: r1(add(m.p, reply.p)), c: r1(add(m.c, reply.c)), f: r1(add(m.f, reply.f)), kcal: Math.round(add(m.kcal, reply.kcal)) } };
  });
  const macros = sumLines(lines);
  const guessed = lines.some((l) => l.macros && !isExact(l));
  return { lines, macros, range: guessed ? around(macros.kcal, halfRange(plain)) : null, scaled: !!byScale };
}

/** What each answer would do from here: "+65", "as read". */
export function answerDeltas(plate, tune = {}) {
  const base = plate?.lines || [];
  const now = tunePlate(plate, tune).lines;
  return (plate?.answers || []).map((x) => {
    const l = base[x.line]; const k = l?.grams > 0 && now[x.line]?.grams > 0 ? now[x.line].grams / l.grams : 1;
    const d = Math.round(num(x.kcal) * k);
    return { say: x.say, kcal: d, words: d === 0 ? 'as read' : `${d > 0 ? '+' : '−'}${Math.abs(d)}` };
  });
}

/** He dragged one weight: every other line stays where it is now. */
export function setLineGrams(plate, tune, i, grams) {
  const now = tunePlate(plate, tune).lines;
  const wasWeighed = tune.w > 0 && tunePlate(plate, tune).scaled;
  const own = Object.fromEntries(now.map((l, j) => [j, tune.own?.[j] ?? l.grams]).filter(([, g]) => g > 0));
  own[i] = grams;
  return { ...tune, w: null, own, sure: wasWeighed ? Object.fromEntries(now.map((_, j) => [j, true])) : { ...(tune.sure || {}), [i]: true }, wasWeighed: wasWeighed || !!tune.wasWeighed };
}

/**
 * What he typed off the scale, as grams of food.
 * `tareOn`: true or false once he has touched the box, null while it is ours to judge.
 */
export function scaleReading(typed, { plateG = null, tareOn = null, read = 0 } = {}) {
  const t = Number(String(typed ?? '').replace(/\D/g, '')) || 0;
  const tare = plateG > 0 && (tareOn ?? plateIsOnThere(t, plateG, read));
  if (!t) return { w: null, tare, short: false };
  const w = tare ? t - plateG : t;
  return { w: w > 0 ? w : null, tare, short: tare && w <= 0 };
}

/** The plate itself was on the scale. True when the reading only makes sense
 *  with it taken off, so the box is ticked for him; he can untick it. */
export function plateIsOnThere(typed, plateG, read) {
  if (!(typed > plateG + 20) || !(plateG > 0) || !(read > 0)) return false;
  const off = (a) => Math.abs(Math.log(a / read));
  return typed / read > 1.8 && off(typed - plateG) < off(typed) - 0.3;
}

/* ---------------------------------- words --------------------------------- */

const COUNT = ['', 'One part', 'Two parts', 'Three parts', 'Four parts', 'Five parts'];
/** One line under the band: how the figure is known. */
export function howSure(plate, tune = {}, { photo = true } = {}) {
  const lines = (plate?.lines || []).filter((l) => l.macros);
  if (!lines.length) return '';
  // a part nobody had figures for is missing from the total, so no odds are given
  const missing = (plate.lines || []).filter((l) => !l.macros);
  if (missing.length) return `Without ${missing.length === 1 ? `the ${missing[0].name}` : `${missing.length} parts`}, so the real figure is higher`;
  if (lines.every(isExact)) return basisWords(tunePlate(plate, tune).lines[0], lines.length, tune.sure?.[0]);
  if ((tune.w > 0 && tunePlate(plate, tune).scaled) || tune.wasWeighed) return 'Closer now that you weighed it';
  const open = lines.map((l, i) => ({ l, i })).filter(({ l }) => !l.fixed && !isExact(l));
  const mine = open.filter(({ i }) => tune.sure?.[i]).length;
  if (mine && mine === open.length) return 'Closer now that you set the weights';
  if (mine) return `${COUNT[mine] || `${mine} parts`} set by you, the rest by eye`;
  const eight = 'The true figure is in the green 8 times in 10';
  if (!open.length) return `By the weights you gave. ${eight}`;
  return `${photo ? 'By eye' : 'From your words'}. ${eight}`;
}

/** Where an exact figure comes from, in his words. */
export function basisWords(line, count = 1, his = false) {
  if (count > 1) return 'Every part is from a label or published figures';
  const b = line?.basis; if (!b) return '';
  const per = b.per === '100g' ? `${b.kcal} kcal per 100 g` : `${b.kcal} kcal a serve`;
  const had = line.grams > 0 ? `. ${b.said || his ? 'You said ' : ''}${line.grams} g${b.said || his ? '' : ' of it'}` : '';
  if (b.kind === 'label') return `Off the ${CEREAL.test(line.name) ? 'box' : 'pack'}: ${per}${had}`;
  if (b.kind === 'saved') return `Your saved label: ${per}${had}`;
  if (b.kind === 'web') return `Published figures: ${per}${had}`;
  if (b.kind === 'recipe') return `One serve is ${b.kcal} kcal`;
  return `Their own figure for one${b.grams > 0 ? `, ${b.grams} g` : ''}`;
}
/** The heading of a card with one exact thing on it; null keeps the usual one. */
export function basisHeading(line) {
  const b = line?.basis;
  return !b ? null : b.kind === 'label' ? 'Read from the label' : b.kind === 'saved' ? 'From your saved label' : b.kind === 'web' ? 'Published figures' : b.kind === 'recipe' ? 'From your recipe' : `Published by ${b.brand}`;
}
const FRACTION = { 0.25: '¼', 0.5: '½', 0.75: '¾', 1.5: '1½' };
export const countWords = (n) => FRACTION[n] || String(Math.round(n * 100) / 100);
/** Three counts to tap for a burger or a serve of his recipe, his own among them. */
export function countChoices(n) {
  const at = Number(n) > 0 ? Number(n) : 1;
  if ([0.5, 1, 2].includes(at)) return [0.5, 1, 2];
  return at > 1 && Number.isInteger(at) ? [at - 1, at, at + 1] : [at, 1, 2].sort((x, y) => x - y);
}

/* ---------------------------------- drawing ------------------------------- */

/** The band's scale: fixed by the reading as it landed, wide enough for now. */
export function bandScale(first, now) {
  const pad = Math.max(12, (first.high - first.low) * 0.326);
  const lo = Math.min(first.low - pad, now.low - 10); const hi = Math.max(first.high + pad, now.high + 10);
  return (v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
}
/** The two end figures, kept from touching each other or the card's edge. */
export function endMarks(lo, hi, gap = 0.15, edge = 0.05) {
  const mid = (lo + hi) / 2; let a = lo; let b = hi;
  if (b - a < gap) { a = mid - gap / 2; b = mid + gap / 2; }
  if (a < edge) { b = Math.max(b, edge + gap); a = edge; }
  if (b > 1 - edge) { a = Math.min(a, 1 - edge - gap); b = 1 - edge; }
  return [a, b];
}
