// A READING BECOMES NUMBERS HERE, AND NOWHERE ELSE (28 Dec 2026). The model
// names each part, weighs it and gives rough figures (plateBrief.js). This code
// decides whose figures count and does every sum, for photos, words, and both.
//
// Whose figures, in order:
//   1. a nutrition panel: read off his photo, or the maker's own found by search
//   2. figures Nova already holds: a chain's published menu, his labels, his recipes
//   3. the Australian food table, averaged with the reader's own figure
//   4. the reader's own figure, said to be an estimate
// Why an average: on seven sets of weighed meals the table alone and the reader
// alone each lost to the two together. The table knows the food; the reader has
// seen this plate of it.
import { matchFoodTable, farApart } from './foodTable.js';
import { isDrink, isExact, onTheScale, kcalRange } from '../../src/plateMath.js';

export { isDrink, onTheScale, kcalRange };
import { kcalFrom, scaleExtras } from './nutritionFacts.js';
import { knownByBrand, priceKnown } from './knownFoods.js';

const MAX_LINES = 24;
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
const pos = (v) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= 0 ? n : null; };

/* -------------------------------- figures -------------------------------- */

/** The reader's own per-100 g figures, only if they could be a real food: all
 *  there, none negative, no more than 100 g of macros in 100 g. Its energy is
 *  used only when it agrees with its own macros. */
export function ownPer100(raw) {
  const v = raw?.per100g && typeof raw.per100g === 'object' ? raw.per100g : raw || {};
  const [p, c, f] = [pos(v.p), pos(v.c), pos(v.f)];
  const alc = pos(v.alc) || 0;
  if (p == null || c == null || f == null || p + c + f + alc > 102) return null;
  const made = kcalFrom({ p, c, f, alc });
  const said = pos(v.kcal);
  return { p, c, f, alc, kcal: said != null && Math.abs(said - made) <= Math.max(20, made * 0.25) ? said : made };
}

// "less than 1 g", as panels print it, is about half of it
const printed = (v) => { const m = /^\s*(?:<|less than)\s*([\d.]+)/i.exec(String(v ?? '')); return m ? Number(m[1]) / 2 : pos(typeof v === 'string' ? v.replace(/[^\d.]/g, '') : v); };

/**
 * A panel's figures for the weight eaten. The model copies what is printed; this
 * scales it. → { macros, grams, per100 | null, doubt } or null when it is not a
 * whole panel. `doubt` says, in words, when the figures cannot all be right.
 */
export function panelFigures(label, { g, n, own } = {}) {
  if (!label || typeof label !== 'object') return null;
  const [p, c, f] = [printed(label.p), printed(label.c), printed(label.f)];
  const kj = printed(label.kj); const cal = printed(label.kcal);
  if (p == null || c == null || f == null || !(kj > 0 || cal > 0)) return null;
  const made = 4 * p + 4 * c + 9 * f;
  const fromKj = kj > 0 ? kj / 4.184 : null;
  // the calories as he would read them off the pack, when the pack prints them
  let kcal = cal > 0 ? cal : fromKj;
  let doubt = '';
  if (fromKj && cal > 0 && Math.abs(fromKj - cal) > Math.max(3, cal * 0.06)) {
    // one of the two was misread: the one its own macros agree with is the panel's
    kcal = Math.abs(fromKj - made) <= Math.abs(cal - made) ? fromKj : cal;
  }
  const per100 = /100/.test(String(label.per || ''));
  // sugar alcohols and fibre pull a panel's energy away from 4/4/9, but not this far
  if (Math.abs(kcal - made) > 25 && (kcal < made * 0.6 || kcal > made * 1.5 + 25)) doubt = 'the energy and the macros do not add up';
  if (per100 && (p + c + f > 102 || kcal > 905)) doubt = 'that is more than 100 g of food can hold';
  const serve = pos(label.serveG) || null;
  const count = pos(n) || null;
  const grams = pos(g) || (serve ? serve * (count || 1) : null);
  let k = per100 ? (grams ? grams / 100 : null) : serve && grams ? grams / serve : count || 1;
  if (k == null) return null;
  // "per serve" with no weight printed, and he had eight: eight serves, or one serve
  // of eight crackers? What the food holds by weight settles it.
  if (!per100 && !serve && count > 1) {
    const serves = grams && own?.kcal > 0 ? grams * own.kcal / 100 / kcal : null;
    if (serves && Math.abs(Math.log(count / serves)) > Math.log(1.6)) k = Math.max(0.25, Math.round(serves * 4) / 4);
    doubt = doubt || 'it gives figures for one serve but not how much a serve is';
  }
  const to100 = per100 ? 1 : serve ? 100 / serve : null;
  return {
    macros: { p: r1(p * k), c: r1(c * k), f: r1(f * k), kcal: Math.round(kcal * k) },
    grams: grams ? Math.round(grams) : null,
    per100: to100 ? { p: p * to100, c: c * to100, f: f * to100, kcal: kcal * to100 } : null,
    doubt,
  };
}

/* --------------------------------- weights -------------------------------- */

/** What sort of food a line is, from its words. */
export function foodKind(find, name) {
  const n = `${find || ''} ${name || ''}`.toLowerCase();
  if (isDrink(name, find)) return 'drink';
  if (/\b(dressing|sauce|gravy|butter|margarine|jam|honey|vegemite|spread|mayonnaise|wasabi|ginger|avocado|oil|sugar|dip|hommus)\b/.test(n) && !/chicken|beef|noodle|pasta|rice|sandwich|wrap|roll|toast|muffin|salad|brownie/.test(n)) return 'spread';
  if (/\b(stir-fry|stir fry|curry|noodles?|pasta|lasagne?|lasagna|risotto|fried rice|cannelloni|tortellini|satay|casserole|soup|bolognese)\b/.test(n)) return 'mixed';
  if (/\b(wrap|sandwich|roll|burger|pizza|quiche|pie|melt)\b/.test(n) && !/sushi/.test(n)) return 'handheld';
  if (/sushi/.test(n)) return 'sushi';
  if (/\b(cake|brownie|biscuit|cookie|slice|muffin|toast|bread|bun|croissant|scone|doughnut)\b/.test(n)) return 'baked';
  if (/\b(salad|vegetable|broccoli|carrot|tomato|mushroom|fruit|berries|strawberr|blueberr|banana|apple|orange|peach|lettuce|potato)/.test(n)) return 'plant';
  if (/\b(chicken|beef|lamb|pork|fish|salmon|egg|bacon|ham|steak|tuna|prawn)\b/.test(n)) return 'meat';
  return 'other';
}

// WHAT THE EYE STILL READS LIGHT, after the brief has warned it. On 60 weighed
// meals these foods came out light line by line, and a meal 3 to 4% under. Fitted
// there, the correction overshot by 3% on 102 meals kept aside, so half of it
// stands: no lean on either set. A steady miss is the one that matters over a
// week, because random ones cancel and it does not.
const READ_LIGHT = { mixed: 1.05, handheld: 1.08, plant: 1.04 };
// ...and only when it was the eye that did the weighing. "A big bowl of" already
// moved the reader, and correcting that as well took photo-and-words from 11.5%
// out to 14.3%. A note that only names the food leaves the weighing to the eye.
const SAYS_HOW_MUCH = /\d|\b(half|quarter|third|whole|all|double|large|big|huge|small|little|medium|bowls?|plates?|glass(es)?|cups?|mugs?|slices?|pieces?|spoons?|spoonfuls?|tablespoons?|teaspoons?|tbsp|tsp|handfuls?|serves?|servings?|scoops?|couple|few|one|two|three|four|five|six)\b/i;

function weigh(items, { photo, said, total }) {
  const lines = items.map((i) => {
    const g = pos(i.g ?? i.grams);
    const by = ['words', 'label', 'count', 'eye'].includes(i.by) ? i.by : photo ? 'eye' : 'words';
    const low = pos(i.low); const high = pos(i.high);
    return { raw: i, name: i.name, find: i.find, by, kind: foodKind(i.find, i.name), g, g0: g, low: g && low ? Math.min(low, g) : g, high: g && high ? Math.max(high, g) : g };
  });
  const by = (l, k) => { if (l.g) { l.g *= k; l.low *= k; l.high *= k; } };
  const whole = pos(total);
  if (whole > 0) {
    // HE WEIGHED IT. The plate's lines are scaled to add up to his figure. A drink
    // stands beside the plate, and a weight he gave for one part is already right.
    const on = onTheScale(lines.filter((l) => l.g), whole);
    const loose = on.filter((l) => l.by !== 'words' && l.by !== 'label');
    const left = whole - on.filter((l) => !loose.includes(l)).reduce((a, l) => a + l.g, 0);
    const sum = loose.reduce((a, l) => a + l.g, 0);
    if (loose.length && left > 0 && left / sum > 0.25 && left / sum < 4) for (const l of loose) { by(l, left / sum); l.fixed = true; l.low = l.g; l.high = l.g; }
    return lines;
  }
  if (photo && !SAYS_HOW_MUCH.test(said)) for (const l of lines) if (l.by !== 'words' && l.by !== 'label') by(l, READ_LIGHT[l.kind] || 1);
  return lines;
}

/* --------------------------------- pricing -------------------------------- */

const SHARE = 0.5; // the table's say against the reader's
const ESTIMATED = 'estimated, not matched to a database';

function price(line, { photo, known }) {
  const i = line.raw;
  const name = String(i.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return null;
  const g = line.g > 0 ? line.g : null;
  const own = ownPer100(i);

  const panel = panelFigures(i.label, { g, n: i.n, own });
  if (panel) {
    // with no photo there was no label to read, so the figures can only be searched ones
    const web = i.label.from === 'web' || !photo;
    // a searched figure can be another product's; the reader knows roughly what this one holds
    const wrong = web && panel.per100 && own && farApart(panel.per100.kcal, own.kcal);
    if (!wrong) {
      const doubt = panel.doubt || (!web && panel.per100 && own && farApart(panel.per100.kcal, own.kcal) ? 'that is far from what this food usually holds' : '');
      const per100 = /100/.test(String(i.label.per || '')) || !panel.per100 ? panel.per100 : null;
      const basis = { kind: web ? 'web' : 'label', ...(per100 ? { per: '100g', kcal: Math.round(per100.kcal) } : { per: 'serve', kcal: Math.round(printed(i.label.kcal) || printed(i.label.kj) / 4.184 || panel.macros.kcal) }), said: line.by === 'words' };
      return { name, ...(panel.grams ? { grams: panel.grams } : {}), macros: panel.macros, source: web ? 'published figures, looked up online' : 'read from the label', sourced: true, basis, ...(doubt ? { doubt } : {}) };
    }
  }

  const row = known.byId.get(String(i.known || ''));
  const hit = row ? { row } : i.brand ? knownByBrand({ brand: i.brand, name }, known.rows) : null;
  const held = hit && priceKnown(hit.row, { n: i.n, g, byWeight: hit.byWeight, weighed: line.by === 'words' || line.by === 'label' });
  if (held) return { name, ...held, basis: { ...held.basis, said: line.by === 'words' }, sourced: true };

  // named but not weighed: shown and asked about, never left out in silence
  if (!g) return { name, macros: null, unmatched: true, noWeight: true, sourced: false, source: 'no amount given: say how much' };
  const fact = matchFoodTable({ name, find: i.find, own });
  if (!fact && !own) return { name, grams: Math.round(g), macros: null, unmatched: true, sourced: false, source: 'not matched: add its macros' };
  const t = fact?.per100g;
  const mix = (k) => (t && own ? t[k] * SHARE + own[k] * (1 - SHARE) : t ? t[k] : own[k]);
  const alc = t && own ? (t.alcohol || 0) * SHARE + own.alc * (1 - SHARE) : t ? t.alcohol || 0 : own.alc;
  const k = g / 100;
  const drunk = r1(alc * k);
  return {
    name,
    grams: Math.round(g),
    // how sure it was of the weight, when it was not sure
    ...((line.high - line.low) / g > 0.03 ? { gramsLow: Math.round(line.low), gramsHigh: Math.round(line.high) } : {}),
    macros: { p: r1(mix('p') * k), c: r1(mix('c') * k), f: r1(mix('f') * k), kcal: Math.round(mix('kcal') * k) },
    // macros do not add up to a drink's energy without its alcohol, so it is said
    source: `${fact ? `${fact.source}: ${fact.matched}` : ESTIMATED}${drunk >= 1 ? ` (energy includes ${drunk} g of alcohol)` : ''}`,
    sourced: !!fact,
    ...(fact ? { ...scaleExtras(t, g), ausnutId: fact.ausnutId } : {}),
  };
}

/* ----------------------------------- all ---------------------------------- */

export const NO_KNOWN = { rows: [], byId: new Map() };
export const knownIndex = (rows, offered = rows) => ({ rows: rows || [], byId: new Map((offered || []).map((r) => [r.id, r])) });

// a question is worth his time when the answer could move the total by this much
const WORTH_ASKING = (kcal) => Math.max(60, kcal * 0.1);

/**
 * The replies he can tap, checked, or null and he types instead. The reader says
 * what each would add to one line; code decides whether that can be believed.
 */
export function tapAnswers(raw, rows, worth = 60) {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > 3) return null;
  const out = [];
  for (const x of raw) {
    const say = String(x?.say || '').replace(/\s+/g, ' ').trim();
    const line = rows.findIndex((r) => r.at === Number(x?.line));
    const row = rows[line];
    if (!say || say.length > 24 || !row?.macros || row.noWeight || isExact(row)) return null;
    const [p, c, f, said] = ['p', 'c', 'f', 'kcal'].map((k) => Number(x[k]) || 0);
    const made = 4 * p + 4 * c + 9 * f;
    // energy that its own macros do not explain is a slip, except where alcohol is
    const kcal = Math.abs(said - made) <= Math.max(20, Math.abs(said) * 0.25) || row.drink ? said : made;
    const k = row.k; const r = (n) => Math.round(n * k * 10) / 10;
    if (row.macros.kcal + kcal * k < 0 || Math.abs(kcal * k) > 1200) return null;
    out.push({ say: say[0].toUpperCase() + say.slice(1), line, kcal: Math.round(kcal * k), p: r(p), c: r(c), f: r(f) });
  }
  const same = out.filter((x) => !x.kcal && !x.p && !x.c && !x.f);
  // exactly one is what he was read as, all are about one line, and it is worth a tap
  if (same.length !== 1 || new Set(out.map((x) => x.line)).size !== 1 || new Set(out.map((x) => x.say.toLowerCase())).size !== out.length) return null;
  if (Math.max(...out.map((x) => Math.abs(x.kcal))) < worth * 0.8) return null;
  return out.sort((x, y) => x.kcal - y.kcal);
}

/**
 * The reader's JSON to the result the card, the log and the watch all read.
 * @param {object} parsed  @param {{ photo?: boolean, said?: string, known?: {rows, byId} }} opts
 *   `said`: his note with the photo. `known.byId` holds only the rows offered in the brief, so an id cannot be invented.
 */
export function readPlate(parsed, { photo = false, said = '', known = NO_KNOWN } = {}) {
  const items = (Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed?.components) ? parsed.components : []).filter((i) => i && typeof i === 'object').slice(0, MAX_LINES);
  const lines = weigh(items, { photo, said, total: parsed?.total });
  // a glass of water beside the plate is not a line of food
  // each row remembers the line it came from (`at`), for the tap answers below;
  // `drink`: it stands beside the plate; `fixed`: its weight was given, not judged
  const rows = lines.map((line, at) => { const r = price(line, { photo, known }); return r && { ...r, ...(line.kind === 'drink' ? { drink: true } : {}), ...(line.by === 'words' || line.by === 'label' || line.fixed ? { fixed: true } : {}), at, k: line.g0 > 0 ? line.g / line.g0 : 1 }; }).filter((r) => r && !(r.macros?.kcal === 0 && /\bwater\b/i.test(r.name)));
  const priced = rows.filter((r) => r.macros);
  const sum = (k) => priced.reduce((a, r) => a + r.macros[k], 0);
  const macros = { p: r1(sum('p')), c: r1(sum('c')), f: r1(sum('f')), kcal: Math.round(sum('kcal')) };
  const missed = rows.filter((r) => r.unmatched).map((r) => r.name);
  const sourced = priced.filter((r) => r.sourced).length;
  const doubted = priced.find((r) => r.doubt);
  // a photo that would not open is described by its place on the Mac; he sees words
  const asked = String(parsed?.question || '').replace(/\S*\/\S+\.(?:jpe?g|png|heic|webp|gif)\b/gi, 'the photo').trim().slice(0, 240);
  const swing = pos(parsed?.swing);

  let question = '';
  let answers = null;
  if (missed.length) {
    question = rows.every((r) => !r.unmatched || r.noWeight)
      ? `How much ${missed.join(', and how much ')} was there? The total leaves ${missed.length > 1 ? 'them' : 'it'} out until you say.`
      : `No figures found for ${missed.join(', ')}, so the total leaves ${missed.length > 1 ? 'them' : 'it'} out. What was in it?`;
  }
  else if (doubted) question = `Check the label for ${doubted.name}: ${doubted.doubt}. Is it ${doubted.macros.kcal} kcal and ${doubted.macros.p} g of protein?`;
  else if (!priced.length) question = asked || (photo ? 'I could not see any food in that. Try the photo again with the whole plate in frame.' : 'What was in it?');
  else if (asked && (swing == null || swing >= WORTH_ASKING(macros.kcal))) { question = asked; answers = tapAnswers(parsed?.answers, rows, WORTH_ASKING(macros.kcal)); }
  else if (!sourced) question = 'None of this matched a food database, so these are estimates. Check the weights.';

  const all = priced.length;
  return {
    name: String(parsed?.name || '').trim().slice(0, 120) || rows[0]?.name || '',
    macros,
    components: rows.map(({ doubt: _d, noWeight: _n, at: _a, k: _k, ...row }) => row),
    ...(all ? { range: kcalRange(priced) } : {}),
    sourceNote: !all ? 'no parts could be worked out'
      : sourced === all ? `${all === 1 ? 'Checked' : `All ${all} parts checked`} against the Australian food table, a label or published figures.`
        : `${sourced} of ${all} parts checked against the Australian food table, a label or published figures; the rest are estimated.`,
    confidence: question ? 'low' : 'high',
    question,
    ...(answers ? { answers } : {}),
    ...(missed.length ? { unmatched: missed } : {}),
  };
}
