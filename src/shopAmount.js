// THE AMOUNT A LINE CALLS FOR, READ WHOLE (mockup 142, 19 Dec 2026).
//
// "50 grams spinach" went on his list as "rams spinach, 50 g", and "30 low
// fat cheese" as "ow fat cheese, 30 l": the old reader took a unit's first
// letter wherever it found one ("g" of "grams", "l" of "low"). Here a unit is
// a whole word, the long names are read ("grams", "kilos", "teaspoons"), a
// spoon with no number is one spoon ("Tsp paprika" is 1 tsp of paprika), and
// an amount must be followed by a space, so "100's & 1000's" stays a name.
//
// Shared by the phone and the Mac (server/lib/shoppingList.js imports it), so
// a recipe line added with no signal reads exactly as the Mac files it. Pure.

const NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+(?:\\.\\d+)?\\s?[¼½¾⅓⅔⅛]|\\d+\\/\\d+|[¼½¾⅓⅔⅛]|\\d+(?:\\.\\d+)?)';
const RANGE = `${NUM}(?:\\s*[-–]\\s*${NUM})?`;

// each way a unit is written, and the one the list writes (weights, volumes
// and spoons are written short; the rest as the recipe wrote them)
const SHORT = {
  g: ['g', 'gm', 'gms', 'gr', 'gram', 'grams', 'gramme', 'grammes'],
  kg: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'],
  mg: ['mg', 'milligram', 'milligrams'],
  ml: ['ml', 'mls', 'millilitre', 'millilitres', 'milliliter', 'milliliters'],
  L: ['l', 'ltr', 'litre', 'litres', 'liter', 'liters'],
  tbsp: ['tbsp', 'tbsps', 'tbs', 'tablespoon', 'tablespoons'],
  tsp: ['tsp', 'tsps', 'teaspoon', 'teaspoons'],
  oz: ['oz'],
  lb: ['lb', 'lbs'],
};
const AS_WRITTEN = ['cups?', 'slices?', 'cloves?', 'cans?', 'tins?', 'pouch(?:es)?', 'punnets?', 'bunch(?:es)?', 'heads?', 'scoops?',
  'serves?', 'servings?', 'portions?', 'packs?', 'packets?', 'jars?', 'bottles?', 'sticks?', 'rashers?', 'fillets?', 'sheets?',
  'sachets?', 'pinch(?:es)?', 'dash(?:es)?', 'handfuls?', 'sprigs?'];
const CANON = new Map(Object.entries(SHORT).flatMap(([to, forms]) => forms.map((f) => [f, to])));
const UNIT = [...[...CANON.keys()].sort((a, b) => b.length - a.length), ...AS_WRITTEN].join('|');

// amount, then a space or the end: never the start of the next word
const AMOUNT_RE = new RegExp(`^\\s*(${RANGE})(\\s*[x×]\\s*${RANGE})?(?:\\s*(${UNIT})(?![A-Za-z]))?(?:\\s+of\\b)?(?=\\s|$)`, 'i');
// a spoon, cup or pinch with no number is one of it
const ONE_RE = /^\s*(tsp|teaspoon|tbsp|tbs|tablespoon|cup|pinch|dash|handful|sprig)(?:\s+of)?(?=\s)/i;

const canon = (u) => {
  if (!u) return '';
  const lower = u.toLowerCase();
  return CANON.get(lower) || lower;
};
const tidy = (s) => String(s).replace(/\s+/g, ' ').trim();

// a unit spelled out is written short ("50 grams" is "50 g"); a short one is
// kept as the recipe wrote it ("1kg" stays "1kg", the list's own words)
const LONG = /^(gm|gms|gr|grams?|grammes?|kgs|kilos?|kilograms?|milligrams?|mls|millilitres?|milliliters?|ltr|litres?|liters?|tbsps|tablespoons?|tsps|teaspoons?)$/i;

/** "50 grams spinach" → { amount: '50 g', name: 'spinach' }. Pure. */
export function splitAmount(raw) {
  const str = tidy(raw ?? '');
  if (!str) return { amount: null, name: '' };
  const m = AMOUNT_RE.exec(str);
  if (m) {
    let head = m[0].replace(/\s+of$/i, '').trim();
    if (m[3] && LONG.test(m[3])) head = `${head.slice(0, head.length - m[3].length).trimEnd()} ${canon(m[3])}`;
    const amount = tidy(head);
    const name = str.slice(m[0].length).trim();
    // "500g" on its own is the thing, not an amount of nothing
    if (name.length >= 2 && !new RegExp(`^(?:${UNIT})$`, 'i').test(name)) return { amount, name };
    return { amount: null, name: str };
  }
  const one = ONE_RE.exec(str);
  if (one) {
    const name = str.slice(one[0].length).trim();
    if (name.length >= 2) return { amount: `1 ${canon(one[1])}`, name };
  }
  return { amount: null, name: str };
}

// A WHOLE ITEM IS ITS OWN NAME (15 Nov 2026). "15g YoPRO Mixed Berries
// Yoghurt pouch" is a product, added whole (its line is its own source), and
// its "15g" is the protein grade, not a weight.
export function splitForAdd(it) {
  const name = tidy(it?.name ?? '');
  if (it?.source && name === tidy(it.source)) return { amount: null, name };
  return splitAmount(name);
}

// A COUNT THAT CANNOT BE BOUGHT (mockup 142). "30 low fat cheese": thirty of
// what? A bare number on a food that is weighed, or a large one on anything
// named in the singular, has lost its unit. Nova does not guess it: the line
// says so and offers the recipe. Plurals are counts ("14 brioche buns"), and
// a weight in the line's own words answers it ("2 egg (90 g)").
const WEIGHED = /^(cheese|rice|pasta|flour|sugar|milk|yoghurt|yogurt|mince|spinach|oats|oil|sauce|butter|cream|chicken|beef|pork|lamb|fish|salmon|tuna|honey|syrup|water|juice|powder|stock|lettuce|cabbage|quinoa|couscous|noodle)$/;
const MEASURED = /^(?:\w+\s+)?(?:handfuls?|cups?|slices?|pieces?|cloves?|scoops?|serves?|servings?|portions?|bunch(?:es)?|heads?|cans?|tins?|packs?|packets?|sachets?|rash(?:er)?s?|sticks?|fillets?|sheets?|pinch(?:es)?|dash(?:es)?)\b/;
// counted by the piece whatever the grammar ("12 Weetbix")
const COUNTED = /^(weet-?bix|weetabix|egg|banana|apple|carrot|onion|potato|tomato|avocado|lemon|lime|wrap|tortilla|bun|roll|muffin|cookie|biscuit|cracker|bar|sachet|pouch|tin|can|patty)$/;
export function unclearAmount(it) {
  const a = String(it?.amount || '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(a)) return null;
  const q = Number(a);
  if (!(q >= 2)) return null;
  const words = String(it?.name || '').toLowerCase();
  if (/\d\s*(?:g|kg|ml|l)\b/.test(words)) return null;
  const name = words.replace(/\([^)]*\)/g, ' ').split(',')[0].replace(/\s+/g, ' ').trim();
  if (!name || MEASURED.test(name)) return null;
  const last = name.split(' ').pop();
  if (/s$/.test(last) || COUNTED.test(last)) return null;
  if (q < 5 && !WEIGHED.test(last)) return null;
  return { q, say: `${a} of what?` };
}

// THE OLD READER, kept only to recognise what it did (server/lib/
// shoppingList.js repairs the lines it cut). Never used to read a new line.
const OLD_UNITS = 'kg|g|mg|ml|l|tbsp|tbs|tsp|cups?|slices?|cloves?|cans?|tins?|pouch(?:es)?|punnets?|bunch(?:es)?|heads?|scoops?|serves?|packs?|jars?|bottles?|sticks?|rashers?|fillets?|sheets?';
const OLD_NUM = '(?:\\d+\\s+\\d+\\/\\d+|\\d+\\/\\d+|[¼½¾⅓⅔]|\\d+(?:\\.\\d+)?)';
const OLD_RE = new RegExp(`^\\s*(${OLD_NUM}\\s*(?:x\\s*${OLD_NUM}\\s*)?(?:${OLD_UNITS})?)\\s*(?:of\\s+)?(?=\\S)`, 'i');
export function oldSplitAmount(raw) {
  const str = String(raw ?? '').trim();
  if (!str) return { amount: null, name: '' };
  const m = OLD_RE.exec(str);
  if (!m) return { amount: null, name: str };
  const amount = m[1].replace(/\s+/g, ' ').trim();
  const name = str.slice(m[0].length).trim();
  if (!name || name.length < 2 || new RegExp(`^(?:${OLD_UNITS})$`, 'i').test(name)) return { amount: null, name: str };
  return { amount, name };
}

// WHAT THE OLD READER CUT, PUT RIGHT. An item is repaired only when the line
// it came from is proven: a line of its own recipe that the old reader splits
// into exactly this item's name, and the new reader splits differently. The
// item's own amount is kept as the number (a scaled batch stays scaled); only
// the letters the old reader took are given back. Returns the fixed
// { amount, name }, or null when nothing is proven. Pure.
export function repairSplit(item, lines) {
  const name = String(item?.name || '');
  const amount = item?.amount ? String(item.amount) : '';
  if (!name) return null;
  for (const raw of lines || []) {
    const line = String(raw || '');
    const old = oldSplitAmount(line);
    if (old.name !== name) continue;
    if (!old.amount && amount) continue;
    const now = splitAmount(line);
    if (now.name === name) continue;
    if (!amount) {
      // nothing was taken off before ("Tsp paprika"): read the line as it is
      if (!old.amount && now.amount) return { amount: now.amount, name: now.name };
      continue;
    }
    // the item's own number with the old cut undone: "50 g" + "rams spinach"
    const fixed = splitAmount(`${amount}${name}`);
    if (fixed.name === now.name) return fixed;
  }
  return null;
}
