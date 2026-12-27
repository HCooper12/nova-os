// THE DRESS KIT ON THE SERVER (mockup 151 v2; design/OWN-ACCORD-PLAN.md 6.4).
//
// Models decide, code acts: the Noticing may PROPOSE a look as data, and
// only this code may accept it. The closed sets and the validator are the
// client's own (src/dress/kitSets.js, src/dress/spec.js), imported rather than
// copied, so the two can never drift. Pure: no data dir, no I/O.

import { PARTS, PART_NAMES, HEADLINE_PALETTE, EXAMPLE_LOOKS } from '../../src/dress/kitSets.js';
import { validateLook, lookForDay, isSolemn, exampleLook } from '../../src/dress/spec.js';

export { PARTS, PART_NAMES, HEADLINE_PALETTE, EXAMPLE_LOOKS, validateLook, lookForDay, isSolemn, exampleLook };

const MAX_PROPOSAL = 4000;

// The kinds of day a look may be worn on. A win, a hard day and an ordinary
// day are never dressed, whatever was proposed.
export const DRESS_KINDS = Object.freeze(['celebration', 'his-own-day']);

// A model's proposal arrives as text or an object. Parse it (one JSON object,
// optionally fenced), then judge it with the solemn rule and the validator.
// Nothing is repaired: a proposal is accepted whole or refused with reasons.
export function acceptProposedLook(raw, day = null) {
  let spec = raw;
  if (typeof raw === 'string') {
    if (raw.length > MAX_PROPOSAL) return { refused: ['proposal too long'] };
    const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try { spec = JSON.parse(text); } catch { return { refused: ['proposal is not one JSON object'] }; }
  }
  return lookForDay(day, spec);
}

/** PURE. The prompt's closed choice: every part with its keys, read from the
 *  kit's own sets (never retyped), and which headline each palette was drawn with. */
export function lookChoicesText() {
  const parts = PART_NAMES.map((p) => `   ${p}: ${PARTS[p].map((k) => `"${k}"`).join(', ')}`);
  const pairs = Object.entries(HEADLINE_PALETTE).map(([h, p]) => `"${h}" with "${p}"`).join(', ');
  return [...parts, `   Every part mixes with every other. The headlines were drawn ${pairs}: keep those pairs unless this day is better served by another.`].join('\n');
}

const list = (x) => (Array.isArray(x) ? x : []);
const isNewYearsDay = (s) => s?.kind === 'public-holiday' && /:new-years-day$/.test(String(s.id || ''));
const isChristmasDay = (s) => (s?.kind === 'public-holiday' && /:christmas-day$/.test(String(s.id || '')))
  || (s?.kind === 'calendar-all-day' && /\b(christmas|xmas)\b/i.test(String(s.label || '')) && !/\b(eve|boxing)\b/i.test(String(s.label || '')));
const isOwnBirthday = (s) => s?.kind === 'calendar-all-day' && /^(my\s+)?(birthday|bday|b-day)\b/i.test(String(s.label || '').trim().replace(/[’]/g, "'"));

// The approved example looks, found by the occasion each was drawn for (the
// kit's keys are never retyped here: server/test/dressSpec.test.js).
const exampleFor = (occasion) => Object.values(EXAMPLE_LOOKS).find((l) => l.occasion === occasion) || null;
const FLOOR = [[isChristmasDay, 'Christmas'], [isOwnBirthday, 'Birthday'], [isNewYearsDay, "New Year's Day"]];

/** PURE. THE CODE FLOOR: a known day never depends on the model. Christmas
 *  Day, his own birthday and New Year's Day wear the kit's approved example
 *  look when no accepted look was proposed. `facts`: the day's own facts (a
 *  stand-in weekday for a holiday is not the day). → an example look | null */
export function floorLook(facts) {
  const fs = list(facts);
  for (const [is, occasion] of FLOOR) if (fs.some(is)) return exampleFor(occasion);
  return null;
}

/**
 * PURE. The look a day wears, decided by code from the checked decision:
 * the model's accepted look, else the floor, else none. `day`: { kind,
 * signals } (every fact code knows about that day, so one solemn fact is
 * enough to refuse). `proposed`: the look validatePlan accepted, or null.
 * → { look, from: 'noticing' | 'kit' } | { look: null, why }
 */
export function lookForPlan({ kind, signals, proposed = null }) {
  if (!DRESS_KINDS.includes(kind)) return { look: null, why: `a ${kind || 'unknown'} day is never dressed` };
  const day = { kind, signals: list(signals) };
  if (isSolemn(day)) return { look: null, why: 'a solemn day is never dressed' };
  if (proposed) {
    const v = lookForDay(day, proposed);
    if (v.look) return { look: v.look, from: 'noticing' };
  }
  const floor = floorLook(signals);
  if (floor) {
    const v = lookForDay(day, floor);
    if (v.look) return { look: v.look, from: 'kit' };
  }
  return { look: null, why: 'no look was proposed and the day has no approved one' };
}

// The credit row's words (mockup 151 frames F and H, I). The three example
// looks carry the mockup's own words; any other look is "Dressed for
// <occasion>, by Nova".
const CREDITS = { Christmas: 'Dressed for Christmas, by Nova', Birthday: 'For your birthday, by Nova', "New Year's Day": 'Dressed for New Year, by Nova' };
/** PURE. "Dressed for Christmas, by Nova" */
export function creditFor(look) {
  const occ = String(look?.occasion || '').trim();
  if (!occ) return null;
  return CREDITS[occ] || `Dressed for ${occ}, by Nova`;
}
