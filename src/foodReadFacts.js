// THE FOOD READ, AS ONE CARD (mockup 143, frame 8). Pure: what the card says
// about a read that is waiting for Add. The view models hand it the log form's
// own fields; it never reads state and never writes.
import { kcalFromMacros } from './fuelRead.js';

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

// "39P · 205 kcal" (the view model's line string) to the mockup's wording
export const lineMacros = (macros) => String(macros || '').replace(/(\d+)P · /, '$1 g protein · ');
// a line with no figures says so in place of numbers
export const itemMacros = (it) => (it.unmatched ? 'no figures yet'
  : `${num(it.macros?.p ?? it.p)}P · ${num(it.macros?.kcal ?? it.kcal)} kcal`);
export const lineName = (l) => `${l.name}${l.grams ? `, ${l.grams} g` : ''}`;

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
    kcal: k,
    addLabel: 'Add',
    addKcal: unknown ? '· name only' : `· ${k.toLocaleString('en-AU')} kcal`,
  };
}
