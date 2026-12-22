// A LIFT'S NAME, SHORT ENOUGH FOR A WATCH (23 Dec 2026, mockup 149). His lifts are
// named in full ("Alternate Incline Dumbbell Curl"); a 45 mm screen has room for
// two or three words. The words that say how it is set up go first, then the grip,
// then what it is loaded with, and only until it fits. Words that make it another
// lift (incline, single arm, reverse) always stay. Two lifts that
// would end up with one name both keep their own in full. Pure.
const DROPS = [
  /\s-\s.*$/g, // "Triceps Pushdown - Straight Bar Attachment"
  /\swith\s.*$/gi,
  /\b(alternat(e|ing)|lying|seated|standing)\b/gi,
  /\b(wide|close|narrow|neutral|vertical|overhand|underhand|supinated|pronated)[- ]?grip\b/gi,
  /\b(cable|dumbbell|barbell|machine|smith|ez[- ]?bar|plate[- ]loaded|rope)\b/gi,
];
const tidy = (s) => s.replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

export function liftTitle(name, max = 14) {
  let s = tidy(String(name || ''));
  for (const re of DROPS) {
    if (s.length <= max) break;
    const t = tidy(s.replace(re, ' '));
    // one word left says too little ("Row", "Curl"): keep what came before
    if (t.split(' ').length > 1) s = t;
  }
  return s;
}

/** Titles for a whole session, no two the same. */
export function liftTitles(names, max = 14) {
  const t = names.map((n) => liftTitle(n, max));
  return t.map((x, i) => (t.some((y, j) => j !== i && y === x && names[j] !== names[i]) ? tidy(String(names[i])) : x));
}
