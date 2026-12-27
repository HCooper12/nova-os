// THE FOOD READ, AS ONE CARD (mockup 143, frame 8). Pure: what the card says
// about a read that is waiting for Add. The view models hand it the log form's
// own fields; it never reads state and never writes.
import { kcalFromMacros } from './fuelRead.js';
import { tunePlate, answerDeltas, howSure, basisHeading, countChoices, countWords, canWeigh, readWeight, scaleReading, bandScale, endMarks, isExact } from './plateMath.js';

// A read exists while the form holds a name AND a source that says where the
// numbers came from. Typing over a number keeps the source (setFoodLogField
// keeps identity), so editing the read does not make the card vanish.
const SOURCES = ['scan', 'described', 'barcode'];

// "Read from ...": says only what the app really knows. 'scan' is a photo
// unless a barcode rode in with it; 'described' is typed OR spoken (the app
// does not record which), so it reads "your words" rather than guess.
export function readSourceLabel({ fillSource, extra } = {}) {
  if (fillSource === 'barcode' || extra?.barcode) return 'Read from the barcode';
  if (fillSource === 'described') return 'Read from your words';
  return 'Read from your photo';
}

export const linesWord = (n) => `${n} line${n === 1 ? '' : 's'}`;

// a line with no figures says so in place of numbers
export const itemMacros = (it) => (it.unmatched ? 'no figures yet'
  : `${num(it.macros?.p ?? it.p)}P · ${num(it.macros?.kcal ?? it.kcal)} kcal`);

const num = (x) => Math.round(Number(x) || 0);

// The Add label's calories: what the form would write (kcal typed, else the
// macros' own sum), exactly as App.submitFoodLog computes it.
export function readKcal({ p, c, f, kcal }) {
  return num(Number(kcal) || kcalFromMacros(p, c, f));
}

// `unpriced`: the read found the food but no figures for any of it. An unknown
// is shown as unknown; "0 g" and "0 kcal" would be claims (27 Dec 2026).
export function readFacts({ name, p, c, f, kcal, fillSource, extra, lineCount, unpriced } = {}) {
  if (!String(name || '').trim() || !SOURCES.includes(fillSource)) return null;
  const k = readKcal({ p, c, f, kcal });
  const unknown = !!unpriced && k === 0;
  const val = (x) => (unknown ? '—' : x);
  return {
    source: readSourceLabel({ fillSource, extra }),
    name: String(name).trim(),
    count: lineCount > 0 ? linesWord(lineCount) : null,
    // order and hues are the mockup's: protein, kcal, carbs, fat
    nums: [
      { key: 'p', value: val(`${num(p)} g`), unit: 'protein' },
      { key: 'kcal', value: val(String(k)), unit: 'kcal' },
      { key: 'c', value: val(`${num(c)} g`), unit: 'carbs' },
      { key: 'f', value: val(`${num(f)} g`), unit: 'fat' },
    ],
    kcal: k, macros: { p: Number(p) || 0, c: Number(c) || 0, f: Number(f) || 0, kcal: k }, unknown,
    addLabel: 'Add',
    addKcal: unknown ? '· name only' : `· ${k.toLocaleString('en-AU')} kcal`,
  };
}

// A line's name at the width the card has: how it was cut goes first, then the
// last clauses, until it fits. The full name is what is logged, and is read out.
const CUT = /^(sliced|diced|chopped|shredded|halved|quartered|whole|pieces|cut .*|thinly sliced|in pieces|plain|mixed)$/i;
export function shortName(name, room = 30) {
  const [first, ...rest] = String(name || '').split(/,\s+/);
  let out = first;
  for (const part of rest) { if (CUT.test(part)) continue; if (`${out}, ${part}`.length > room) break; out = `${out}, ${part}`; }
  return out;
}

/**
 * THE CARD THAT SAYS HOW SURE IT IS (mockup 152). The plate as it was read, with
 * what he has set on it, to everything the card draws. Null for a read with no
 * plate behind it (his own typed numbers): the card shows only those.
 * @param {{ lines, answers, question, sized, note }} plate  App.state.foodPlate
 */
export function plateFacts(plate, tune, { photo = true, plateG = null } = {}) {
  if (!plate?.lines?.length) return null;
  const t = tune || {};
  const now = tunePlate(plate, t);
  const exact = plate.lines.every((l) => l.macros && isExact(l));
  const one = plate.lines.length === 1;
  const total = now.macros.kcal;
  let band = null;
  if (plate.sized && now.range && !exact && plate.lines.every((l) => l.macros)) {
    const at = bandScale(tunePlate(plate, {}).range, now.range);
    const [l, r] = [at(now.range.low), at(now.range.high)];
    const [a, b] = endMarks(l, r);
    band = { l, r: 1 - r, at: at(total), low: now.range.low, high: now.range.high, lowAt: a, highAt: b };
  }
  const read = readWeight(plate.lines);
  const s = scaleReading(t.typed, { plateG, tareOn: t.tareOn ?? null, read });
  const on = t.w > 0 && now.scaled;
  const deltas = answerDeltas(plate, t);
  const n = one && exact && plate.lines[0].basis?.n;
  return {
    heading: one && exact ? basisHeading(plate.lines[0]) : null,
    macros: now.macros, exact, bare: one && exact, band,
    how: plate.sized || exact ? howSure(plate, t, { photo }) : plate.note || '',
    scale: band && canWeigh(plate.lines) ? {
      on, typed: t.typed || '', read, title: on ? 'Weighed by you' : 'Weigh the plate',
      small: s.short ? 'That is less than your plate weighs' : on ? `It had read ${read} g${photo ? ' by eye' : ''}` : 'The best way to be sure',
      tare: s.tare, plateG,
    } : null,
    ask: plate.answers?.length && plate.question ? { text: plate.question, at: t.a ?? 0, options: deltas.map((d) => ({ say: d.say, words: d.words })) } : null,
    count: n ? { at: countChoices(n).indexOf(Math.round(n * (t.times || 1) * 100) / 100), options: countChoices(n).map((x) => ({ say: countWords(x), times: x / n })) } : null,
    lines: one ? [] : now.lines.map((l, i) => ({
      i, name: l.name, short: shortName(l.name), grams: l.grams || null, source: l.source || null, fresh: !!l.fresh,
      kcal: l.macros ? num(l.macros.kcal) : null, share: l.macros && total > 0 ? l.macros.kcal / total : 0,
      canSet: !!l.macros && l.grams > 0,
    })),
    only: one && now.lines[0].grams > 0 && plate.lines[0].basis?.per !== 'one' ? now.lines[0].grams : null,
  };
}
