// THE LOOK SPEC AND ITS VALIDATOR (pure; client and server share it).
//
// A look is data: { id, occasion, lights, topper, garland, trim, backdrop,
// palette, headline, chime, arrival }, each part a key from the closed sets in
// kitSets.js. validateLook() is the only door: it returns { look } (a fresh,
// frozen copy holding exactly the known fields) or { refused: [reasons] }.
// Nothing is guessed or repaired: an unknown part, an unknown key, a missing
// part or a combination the kit does not allow is refused.

import { PARTS, PART_NAMES, HEADLINE_PALETTE, EXAMPLE_LOOKS, LOOK_META, ID_RE, OCCASION_MAX } from './kitSets.js';

export { PARTS, PART_NAMES, HEADLINE_PALETTE, EXAMPLE_LOOKS };

// Words a look's occasion label may not contain: it is plain text, shown in a
// credit row, so no markup and no dashes standing in for punctuation.
const BAD_TEXT = /[<>{}\u2013\u2014]/;

export function validateLook(spec) {
  const refused = [];
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return { refused: ['a look must be an object'] };
  }
  for (const k of Object.keys(spec)) {
    if (!PART_NAMES.includes(k) && !LOOK_META.includes(k)) refused.push(`unknown part "${k}"`);
  }
  if (typeof spec.id !== 'string' || !ID_RE.test(spec.id)) refused.push('id must be lower case letters, digits and hyphens, up to 40');
  if (typeof spec.occasion !== 'string' || !spec.occasion.trim()) refused.push('occasion must be a short label');
  else if (spec.occasion.length > OCCASION_MAX) refused.push(`occasion longer than ${OCCASION_MAX} characters`);
  else if (BAD_TEXT.test(spec.occasion)) refused.push('occasion holds characters the kit does not show');
  for (const part of PART_NAMES) {
    const v = spec[part];
    if (v === undefined) refused.push(`missing part "${part}"`);
    else if (typeof v !== 'string' || !PARTS[part].includes(v)) refused.push(`unknown ${part} "${String(v)}"`);
  }
  if (!refused.length) {
    const want = HEADLINE_PALETTE[spec.headline];
    if (want !== spec.palette) refused.push(`the ${spec.headline} headline was drawn only with the ${want} palette`);
  }
  if (refused.length) return { refused };
  const look = {};
  for (const k of [...LOOK_META, ...PART_NAMES]) look[k] = spec[k];
  look.occasion = look.occasion.trim();
  return { look: Object.freeze(look) };
}

// THE SOLEMN RULE. A solemn day (Anzac Day, a day of remembrance or of loss)
// gets no look, ever: no lights, no chime, no palette, no arrival. Whatever
// was proposed, the answer is nothing. `day` is what code already knows about
// the day: a `solemn` flag, the Noticing's kind ("a-hard-day"), or its signals
// (holiday-table rows carry `solemn: true`). ONE solemn signal is enough:
// a day that is partly a day of remembrance is not decorated.
export function lookForDay(day, spec) {
  if (isSolemn(day)) return { refused: ['a solemn day is never dressed'] };
  return validateLook(spec);
}

export function isSolemn(day) {
  if (!day || typeof day !== 'object') return false;
  if (day.solemn === true || day.kind === 'a-hard-day') return true;
  const lists = [day.signals, day.holidays, day.evidence].filter(Array.isArray);
  return lists.some((l) => l.some((s) => s && typeof s === 'object' && s.solemn === true));
}

// The example looks, each already validated (a test proves they all pass).
export function exampleLook(name) {
  const s = EXAMPLE_LOOKS[name];
  return s ? validateLook(s).look || null : null;
}
