// THE AUSTRALIAN FOOD TABLE (27 Dec 2026). AUSNUT 2023, from Food Standards
// Australia New Zealand: 3,741 foods with what Australians call them, how they
// are cooked here, and what one slice, rasher or scoop weighs. It lives on this
// Mac, so a lookup is instant, works offline and gives the same answer twice.
//
// Why it comes before USDA: on 60 weighed Australian meals the USDA step made
// Claude's own reading WORSE (calories 11.6% out before it, 13.0% after; fat
// 19.6% to 23.3%), and this table made it better. Carbohydrate here does not
// count fibre, and energy counts fibre and alcohol, exactly as an Australian
// label does, so a plate and a packet add up on the same terms.
//
// No model picks the entry. The reader writes the food the way the table does
// (`find`) and gives its own rough figures; code scores how well the words fit
// and how near the figures are. That did as well as a second model call.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'share', 'food', 'ausnut2023.json');
export const TABLE_SOURCE = 'Australian food table';

/* ---------------------------------- words --------------------------------- */

// Two words that are one food, so half of the pair cannot match alone: "ice
// cream" is not a cream, and "sweet potato" is not a potato.
const PAIRS = [
  [/\bice creams?\b/g, 'icecream'], [/\bsoft drinks?\b/g, 'softdrink'], [/\bpeanut (butter|paste)\b/g, 'peanutbutter'], [/\bspring rolls?\b/g, 'springroll'],
  [/\bsausage rolls?\b/g, 'sausageroll'], [/\bsweet potato(es)?\b|\bkumara\b/g, 'sweetpotato'], [/\bdim ?sims?\b/g, 'dimsim'], [/\bhot ?dogs?\b/g, 'hotdog'],
  [/\bstir fr(y|ies)\b/g, 'stirfry'], [/\bstir fried\b/g, 'fried'], [/\brice paper\b/g, 'ricepaper'], [/\bfrench toast\b/g, 'frenchtoast'],
  // the table says "Egg, chicken": left as it is, an egg sandwich counts as chicken
  [/\begg, chicken\b/g, 'egg'], [/\bchicken eggs?\b(?! (?:noodle|fried|roll|drop|soup|salad))/g, 'egg'],
  [/\bspaghetti in sauce, canned\b/g, 'cannedspaghetti'], [/\bbaked beans?\b/g, 'bakedbean'], [/\bfried rice\b/g, 'friedrice'], [/\bcous cous\b/g, 'couscous'], [/\b(tuna|salmon|swordfish|barramundi|fish) steaks?\b/g, '$1'],
  [/\b(sports|energy|fruit|protein) drinks?\b/g, '$1drink'], [/\bprotein powders?\b/g, 'proteinpowder'], [/\bbarbec?ued?\b|\bbbqd?\b/g, 'bbq'],
];

// What people, menus and American databases say, in the table's words. A phrase
// joined with "~" is one food whose FIRST word is the main one, so "fried egg"
// is an egg and "egg sandwich" is still a sandwich.
const SAY = [
  [/\bspag(hetti)? bol(ognese)?\b/g, 'pasta~dish~bolognese~sauce'], [/\bbeef burger\b|\bcheeseburgers?\b/g, 'hamburger~beef~cheese'],
  [/\b(?:ground|minced) (beef|lamb|pork|chicken|turkey|veal)\b/g, '$1~mince'], [/\b(beef|lamb|pork|chicken|turkey|veal) (?:ground|mince)\b/g, '$1~mince'],
  [/\b(?:diet|zero|sugar free|no sugar) (?:coke|cola|pepsi)\b|\b(?:coke|cola|pepsi) (?:zero|max|no sugar|diet)(?: sugar)?\b/g, 'softdrink~cola~flavour~intense~sweetened~diet'],
  [/\b(?:coca ?cola|coke|pepsi)\b/g, 'softdrink~cola~flavour'], [/(?<!softdrink, )\bcola\b(?!~)/g, 'softdrink~cola~flavour'], [/\blemonade\b/g, 'softdrink~fruit~flavours'], [/\bginger (?:beer|ale)\b/g, 'softdrink~ginger~ale~beer'],
  [/\b(?<!(?:tuna|salmon|ham|lamb|pork|fish|kangaroo|veal|cauliflower|beef) )steaks?\b/g, 'beef~steak'], [/\b(beef|lamb|pork|chicken|veggie|vegetable) (?:patt(?:y|ies)|rissoles?|burger patt(?:y|ies))\b/g, 'rissole~patty~$1'],
  [/\b(?:canned|tinned) spaghetti\b|\bspaghetti, (?:canned|tinned)\b/g, 'cannedspaghetti'], [/\bbeans?, baked\b/g, 'bakedbean'], [/\brice, (?:white, |brown, )?fried\b/g, 'friedrice'], [/\bschnitzels?\b/g, 'schnitzel~breadcrumb~coating'], [/\b(potato(?:es)?\b.*?)\b(?:with (?:the )?skin|skin on)\b/g, '$1unpeeled'],
  [/^(?:shredded |grated |sliced |melted )?cheese(?: slices?)?$/g, 'cheese~cheddar'], [/\b(?<!(?:creamy|cream|white|pesto|carbonara|cheese) )pasta sauce\b/g, 'sauce~pasta~tomato~based'], [/\b(?:frozen|mixed|stir fry) (?:mixed )?vegetables\b/g, 'mixed~vegetables'],
  [/\bbutter chicken\b/g, 'curry~chicken'], [/\bchilli con carne\b/g, 'chilli~beef~bean'], [/\bbeef stew\b/g, 'casserole~beef~gravy~sauce'], [/\bstews?\b/g, 'casserole'],
  [/\bhot chocolate\b/g, 'beverage~chocolate~flavour~made~drinking~cows'],
  [/\b(?:french )?fries\b|\bhot chips?\b|\bpotato wedges\b/g, 'potato~chips'], [/\bpotato crisps\b|(?<!potato )\bcrisps\b/g, 'potato~crisps~chips'], [/\bhash ?browns?\b/g, 'potato~hash~brown'],
  [/\bpotato mash\b|\bmashed potato(?:es)?\b/g, 'potato~mashed'], [/\bcorn on the cob\b|\bcorn cobs?\b|\bsweet ?corn\b/g, 'corn'],
  [/\b(red|green|yellow) (?:bell )?peppers?\b/g, 'capsicum~$1'], [/\bbell peppers?\b/g, 'capsicum'], [/\bshrimps?\b/g, 'prawn'], [/\bbeets?\b/g, 'beetroot'], [/\bcilantro\b/g, 'coriander'],
  [/\barugula\b/g, 'rocket'], [/\bcantaloupe\b/g, 'rockmelon'], [/\bscallions?\b|\bspring onions?\b/g, 'onion~spring'], [/\bgreen beans?\b/g, 'bean~green'],
  [/\begg whites?\b/g, 'egg~white~albumen~only'], [/\begg yolks?\b/g, 'egg~yolk'],
  [/\b(almond|cashew|walnut|pecan|hazelnut|pistachio|macadamia|peanut)s?\b(?! (?:milk|meal|butter|spread|beverage|oil|sauce|croissant))/g, 'nut~$1'],
  [/\bomelets?\b/g, 'omelette'], [/\byogh?urts?\b/g, 'yoghurt'], [/\bdonuts?\b/g, 'doughnut'], [/\bcookies?\b/g, 'biscuit~sweet'], [/\bgranola\b/g, 'muesli~toasted'],
  [/\bgumm(?:ies|y)\b|\bcand(?:y|ies)\b|\blollies\b/g, 'lolly'], [/\bmagnum\b/g, 'icecream~stick~chocolate~coated'],
  [/\b(?:chocolate|coffee) gelato\b/g, 'gelato~sorbet~milk~based~chocolate~coffee~flavoured'], [/\b(?:vanilla )?gelato\b(?!~)/g, 'gelato~sorbet~milk~based~non~chocolate~coffee~flavours'],
  [/\b(?:jasmine|basmati|long grain|short grain|medium grain|sushi) rice\b/g, 'rice~white'], [/\bfried rice\b/g, 'rice~fried'],
  [/\b(?:spaghetti|penne|rigatoni|fettuccine|linguine|fusilli|farfalle|macaroni|pasta shells?)(?: pasta)?\b(?! (?:&|and|n) cheese)/g, 'pasta~white~plain'], [/\bmac(?:aroni)? (?:and |& |n )?cheese\b/g, 'macaroni~cheese'],
  [/\boatmeal\b/g, 'porridge~rolled~oats'], [/\bweet ?bix\b/g, 'breakfast~cereal~whole~wheat~biscuit'], [/\bcorn ?flakes\b/g, 'breakfast~cereal~corn~flakes'],
  [/\bsour ?dough(?: bread)?\b/g, 'bread~white~sour~dough'], [/\bciabatta\b/g, 'bread~italian'], [/\bgarlic bread\b/g, 'bread~garlic'], [/\benglish muffins?\b/g, 'muffin~english'],
  [/\b(?:hamburger|burger|slider) buns?\b|\bbread buns?\b/g, 'bread~roll~white'], [/\bbread rolls?\b/g, 'bread~roll'], [/\b(?:flour|wheat) tortillas?\b/g, 'bread~flat~tortilla~white'], [/\bpizza (?:crust|base|dough)\b/g, 'bread~pizza~base'],
  [/\bburritos?\b(?! bowl)|\bquesadillas?\b|\bfajitas?\b/g, 'mexican~wrap'], [/\bsushi rolls?\b/g, 'sushi'], [/\b(?:summer|ricepaper) rolls?\b/g, 'ricepaper~roll'],
  [/\b(?:ketchup|tomato sauce)\b/g, 'sauce~tomato'], [/\b(?:marinara|napoli(?:tana)?|passata)(?: sauce)?\b/g, 'sauce~pasta~tomato~based'], [/\bsoy sauce\b/g, 'sauce~soy'], [/\bvinaigrette\b/g, 'dressing~viniagrette'],
  [/\b(?:full cream|whole|regular) milk\b/g, 'milk~cow~fluid~regular~fat'], [/\b(?:skim|skinny) milk\b/g, 'milk~cow~fluid~skim'], [/\b(?:light|lite|low fat|reduced fat|2%|1%) milk\b/g, 'milk~cow~fluid~reduced~fat'],
  [/\b(?:plain|all purpose|white) flour\b/g, 'flour~wheat~white~plain'], [/\bself rais(?:ing|ed) flour\b/g, 'flour~wheat~white~self~raising'],
  [/\b(?:black|filter(?:ed)?|brewed) coffee\b|\bamericano\b/g, 'coffee~long~black'], [/\b(?:latte|flat white|cappuccino)(?: coffee)?\b/g, 'coffee~flat~white~cappuccino~latte~regular~fat'],
  [/\b(?:parmi|parma|parmy|parmigiana)\b/g, 'schnitzel~parmigiana'], [/\bsnags?\b/g, 'sausage'], [/\brashers?\b/g, 'bacon'],
  [/\b(parmesan|mozzarella|cheddar|ricotta)(?: cheese)?\b/g, 'cheese~$1'], [/\bfetta?(?: cheese)?\b/g, 'cheese~fetta'], [/\bcream cheese\b/g, 'cheese~cream'], [/\bcottage cheese\b/g, 'cheese~cottage'], [/\bsour cream\b/g, 'cream~sour'],
  [/\bmeat (?:and|&) skin\b/g, 'skin fat'], [/\bmeat only\b/g, 'lean'], [/\bmixed berr(?:y|ies)\b/g, 'mixed~berry'],
];

const STOP = new Set('a an and the of with in on or for to from its no not as any all other added type made'.split(' '));
// said about the piece, never about what it is
const PIECE = new Set('oven pan air fillet piece large small medium big thick thin fresh sliced slice chopped diced grated shredded melted leaf ripe hot cold bowl plate cup glass serve portion half style homemade commercial takeaway whole'.split(' '));
const METHOD = new Set('cooked roast roasted baked grilled fried bbq seared toasted boiled steamed poached casseroled stewed braised microwaved sauteed'.split(' '));
const DRY_HEAT = /\b(roast|roasted|baked|grilled|fried|bbq|seared|toasted|sauteed)\b/;
const WET_HEAT = /\b(boiled|steamed|poached|stewed|casseroled|braised|microwaved)\b/;
const COOKED = new RegExp(`\\b(${[...METHOD, 'scrambled'].join('|')})\\b`);
const RAW = /\b(raw|uncooked)\b/;
const DRY_PULSE = /\b(lentil|chickpea|beans?|peas?|barley)\b.*\b(dried|dry)\b/; // 322 kcal in the packet, 92 on the plate
// "no added fat" and "added fat" are the same words and opposite foods
const NO_FAT = /\bno (added |cooking )?(fat|oil|butter)\b|\bwithout (fat|oil|butter)\b|\bno fat added\b|\bsteamed\b|\bboiled\b|\bpoached\b/;
const WITH_FAT = /\badded fat\b|\b(with|in|and) (a little |some )?(olive |vegetable )?(oil|butter)\b|\bbuttered\b|\bpan fried\b|\bdeep fried\b/;

const stem = (w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y`
  : w.length > 4 && /(ches|shes|xes|oes)$/.test(w) ? w.slice(0, -2)
    : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const flat = (s) => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%&,~]+/g, ' ').replace(/\s*,\s*/g, ', ').trim();
const paired = (s) => PAIRS.reduce((t, [re, to]) => t.replace(re, to), flat(s));
const tableWords = (s) => SAY.reduce((t, [re, to]) => t.replace(re, to), paired(s));
const split = (s) => s.split(/[\s,~&]+/).filter((w) => w && !STOP.has(w)).map(stem);
const fatOf = (t) => (NO_FAT.test(t) ? 'no' : WITH_FAT.test(t) ? 'yes' : null);

// What each extra word in an entry costs when nobody said it. Some change what
// 100 g of the food holds ("added nuts", "reduced fat", "coated"). Some are
// animals nobody eats without saying so: "egg" once came back as an emu's. Some
// say nothing new ("commercial", "peeled", "not further defined").
const words = (s) => new Set(s.split(' ').map(stem));
const CHANGES = words('reduced low light diet intense sweetened free alternative substitute vegan vegetarian dehydrated dried dry powder instant canned condensed candied pickled infant toddler nut seed stuffed filled filling skim smoked crumbed battered deep coated coating breadcrumb raw uncooked sweet dealcoholised alcoholised bone peel only liver kidney offal heart tongue tripe giblet foot feet tail cheek kiev parmigiana separable sugar turkish wedge mashed curried crisp chinese oriental yolk albumen creamed baby scrambled mayonnaise extra increased paste puree juice cake soup popcorn home brewed arrowroot topped mixed');
const RARE = words('emu crocodile goose camel buffalo possum kangaroo wallaby quail duck turtle goat sheep ostrich rabbit pigeon dugong snake horse konjac');
const PLAIN = words('lean fat flesh frozen purchased plain regular common natural mature peeled unpeeled cavendish salt salted unsalted drained fluid cow white pale skinned further defined vitamin mineral b b1 b2 b3 b6 b12 fe zn ca mg folate based unfortified fortified outlet style whole organic d middle rasher commercial homemade takeaway leg wheat fresh');
// THE FILLING IS THE FOOD. A cheese quesadilla came back as a meat wrap and a
// chicken salad as a seafood one: most words agreed, and the ones that did not
// were the protein. So a main ingredient has to agree in both directions.
const FILLINGS = words('meat beef chicken lamb pork veal turkey duck fish seafood prawn crab squid tuna salmon egg bacon ham sausage salami pepperoni tofu bean lentil chickpea falafel cheese noodle rice pasta chocolate coconut');
const STANDS_FOR = {
  meat: 'beef lamb pork veal mince steak ham bacon sausage salami pepperoni chicken duck turkey', seafood: 'fish prawn crab squid tuna salmon',
  fish: 'tuna salmon barramundi snapper cod flathead', pasta: 'lasagne ravioli tortellini gnocchi macaroni', cheese: 'mozzarella parmesan cheddar fetta ricotta',
};
for (const k of Object.keys(STANDS_FOR)) STANDS_FOR[k] = STANDS_FOR[k].split(' ').map(stem);
const COST = { change: 0.16, rare: 0.4, filling: 0.25, head: 0.12, other: 0.05, method: 0.08, cooked: 0.06, fat: 0.25, plain: 0.06, added: 0.1 };

/* ---------------------------------- index --------------------------------- */

let index = null;
function load() {
  if (index) return index;
  const foods = JSON.parse(readFileSync(FILE, 'utf8'));
  // "for use in casserole recipes" rows are the survey's own building blocks
  const docs = foods.filter((f) => !/\bfor use in\b/i.test(f.n)).map((f) => {
    const t = paired(f.n);
    const first = f.n.split(',')[0];
    return {
      f, name: new Set(split(t)), head: new Set(split(paired(first))), either: /\bor\b|[(/]/.test(first),
      desc: new Set(split(paired(f.d))), group: new Set(split(paired(f.g))),
      fat: fatOf(t), dry: DRY_HEAT.test(t), wet: WET_HEAT.test(t), toasted: /\btoasted\b/.test(t), rawOnly: (RAW.test(t) || DRY_PULSE.test(t)) && !COOKED.test(t),
      added: new Set(split(paired((/\bwith ([^,]+)/i.exec(f.n) || [])[1] || ''))),
    };
  });
  const df = new Map();
  for (const d of docs) for (const t of new Set([...d.name, ...d.desc, ...d.group])) df.set(t, (df.get(t) || 0) + 1);
  // a word the table has never seen says little, so it cannot sink a good match
  const idf = (t) => (df.has(t) ? Math.log(1 + docs.length / (1 + df.get(t))) : 5);
  index = { docs, idf, df, byId: new Map(foods.map((f) => [f.id, f])) };
  return index;
}
export const tableFood = (id) => load().byId.get(id) || null;
/** Is this a word the table uses for some food? */
export const tableKnowsWord = (w) => load().df.has(stem(String(w || '').toLowerCase()));

// WHAT THE NAME IS, first. "Chocolate doughnut, iced" is a doughnut, so iced
// chocolate milk cannot answer for it however many words it shares (28 Dec 2026:
// it did, at 121 kcal per 100 g against 425). Written the table's way the first
// words are the food; in plain English it is the last word before "with" or "in".
function headOf(text, tableWay) {
  const first = text.split(',')[0];
  if (tableWay) return new Set(split(first).filter((t) => !METHOD.has(t) && !PIECE.has(t)));
  const noun = first.split(/ (?:with|in|on|and|&|made|topped|from|for) /)[0].trim().split(' ')
    .filter((w) => w && !STOP.has(w) && !PIECE.has(stem(w)) && !METHOD.has(w));
  return new Set(split((noun[noun.length - 1] || '').split('~')[0]));
}

/* --------------------------------- matching ------------------------------- */

/** Entries whose names fit, best first: [{ score (0 to about 1), food }].
 *  `tableWay`: written main food first. `also`: other words said about the same
 *  food, which excuse an entry's extra words. */
export function searchFoodTable(name, n = 14, { tableWay = false, also = '' } = {}) {
  const { docs, idf } = load();
  const said = tableWords(name);
  const all = `${said}, ${tableWords(also)}`;
  const want = [...new Set(split(said))].filter((t) => !METHOD.has(t) && !PIECE.has(t) && !RAW.test(t));
  const head = headOf(said, tableWay);
  if (!want.length || !head.size) return [];
  const heard = new Set(split(all));
  const worth = (t) => idf(t) * (head.has(t) ? 1.5 : 1);
  const full = want.reduce((a, t) => a + worth(t), 0);
  const cooked = COOKED.test(all);
  const raw = RAW.test(said);
  // "fried" by itself means in oil; the table's own "baked, fried or grilled" does not
  const fat = fatOf(all) || (/\bfried\b/.test(all) && !/\b(air|dry|roast|roasted|baked|grilled|bbq)\b/.test(all) ? 'yes' : null);
  const dry = DRY_HEAT.test(all);
  const wet = WET_HEAT.test(all);
  const toasted = /\btoasted\b/.test(all);
  const meets = (t) => heard.has(t) || (STANDS_FOR[t] || []).some((x) => heard.has(x));
  const out = [];
  for (const d of docs) {
    // A COOKED FOOD IS NEVER PRICED AS A RAW ONE. Cooking drives water off, so a
    // roast drumstick holds half as much again as the raw entry says.
    if (![...head].some((t) => d.name.has(t)) || (cooked && d.rawOnly)) continue;
    let s = 0;
    for (const t of want) s += worth(t) * (d.name.has(t) ? 1 : d.desc.has(t) ? 0.35 : d.group.has(t) ? 0.25 : 0);
    s /= full;
    if (![...head].some((t) => d.head.has(t))) s *= tableWay ? 0.7 : 0.85;
    // a main ingredient he named that the entry has not got
    for (const t of want) if (FILLINGS.has(t) && !d.name.has(t) && ![...d.name].some((e) => STANDS_FOR[e]?.includes(t))) s -= COST.filling;
    // and everything the entry says that he did not
    let method = false;
    let exact = true;
    for (const t of d.name) {
      if (heard.has(t)) continue;
      exact = false;
      if (METHOD.has(t)) method = true;
      else if (FILLINGS.has(t)) { if (!meets(t)) s -= COST.filling; } else if (RARE.has(t)) s -= COST.rare;
      else if (RAW.test(t)) { if (!d.rawOnly) s -= COST.change; } else if (CHANGES.has(t)) s -= COST.change;
      else if (!PLAIN.has(t)) s -= d.head.has(t) && !d.either ? COST.head : d.added.has(t) ? COST.added : COST.other;
    }
    if (method && !cooked) s -= COST.cooked;
    // boiled and roasted are different foods by weight: the water stays or goes
    if ((dry && d.wet && !d.dry) || (wet && d.dry && !d.wet) || (toasted && !d.toasted)) s -= COST.method;
    if (fat && d.fat && fat !== d.fat) s -= COST.fat;
    else if (!fat && d.fat === 'yes') s -= COST.plain; // nobody mentioned oil
    if (raw && !d.rawOnly) s *= 0.9;
    out.push({ score: s, food: d.f, exact });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, n);
}

// how far an entry's figures sit from the reader's own, energy counting most
function apart(food, own) {
  if (!own) return 0;
  const gap = (a, b, scale) => Math.abs(a - (Number(b) || 0)) / scale;
  return gap(food.k, own.kcal, Math.max(Number(own.kcal) || 0, 60))
    + (gap(food.p, own.p, 25) + gap(food.c, own.c, 40) + gap(food.f, own.f, 25)) * 0.6;
}
// TWO SOURCES THIS FAR APART ARE NOT ONE FOOD. Hot chocolate once came back as a
// block of chocolate, seven times over. The reader has seen the plate and a match
// by words has not, so past this the reader's own figure stands.
const TOO_FAR = 1.8;
export function farApart(kcalA, kcalB) {
  const a = Number(kcalA); const b = Number(kcalB);
  if (kcalB == null || !Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) > 40 && Math.max(a, b) > Math.max(1, Math.min(a, b)) * TOO_FAR;
}

const WEIGHED_COOKED = /\b(rice|pasta|spaghetti|penne|fettuccine|noodles?|quinoa|cous ?cous|lentils?|chickpeas?|barley|burghul|bulgur|freekeh)\b(?! (?:cake|cracker|paper|milk|flour|bran|salad))/;
const SAYS_STATE = /\b(dry|dried|uncooked|raw|cooked|boiled|steamed|fried|canned|instant)\b/;
const NEAR = 0.6; // how much the figures weigh against the words (set on the weighed meals)
export const FIT_FLOOR = 0.45; // below this the words do not name the same food
export const NAME_FLOOR = 0.6; // with nothing but a name to go on, be surer

/** The table's entry for a food, as a fact, or null when none is that food.
 *  @param {{name:string, find?:string, own?:{kcal,p,c,f}}} food */
export function matchFoodTable({ name: said, find, own } = {}, { floor = find ? FIT_FLOOR : NAME_FLOOR } = {}) {
  // "200 g rice" on a plate is cooked rice: dry, it is two and a half times the food
  const food = String(said || '').replace(/^\s*\d+(?:[.,/]\d+)?\s*(?:(?:kg|g|grams?|ml|l|cups?|tbsp|tsp|x)\b)?\s*(?:of )?(?=[a-z])/i, '');
  const name = !find && own?.kcal == null && WEIGHED_COOKED.test(flat(food)) && !SAYS_STATE.test(flat(food)) ? `${food}, cooked` : food;
  const seen = new Map();
  if (find) for (const x of searchFoodTable(find, 14, { tableWay: true, also: name })) seen.set(x.food.id, x);
  for (const x of searchFoodTable(name, 10, { also: find })) {
    const s = find ? x.score * 0.9 : x.score;
    const had = seen.get(x.food.id);
    if (!had || had.score < s) seen.set(x.food.id, { ...x, score: s });
  }
  // A NAME ALONE CANNOT CHOOSE between two foods that hold very different things:
  // "pork loin" fitted a lean chop and a strip of pure fat equally well. With no
  // figures to settle it, that is no answer, and USDA or the reader is asked.
  if (own?.kcal == null) {
    const rank = [...seen.values()].filter((x) => x.score >= floor).sort((a, b) => b.score - a.score);
    if (!rank.length || rank.some((x) => x.score > rank[0].score - 0.05 && farApart(x.food.k, rank[0].food.k))) return null;
    // "beef, cooked" fits seven cuts equally well: the middle one, not the first in the file
    const tied = rank.filter((x) => x.score > rank[0].score - 0.005).sort((a, b) => a.food.k - b.food.k);
    return factOf((tied.find((x) => x.exact) || tied[(tied.length - 1) >> 1]).food);
  }
  let best = null;
  let top = -Infinity;
  for (const x of seen.values()) {
    if (x.score < floor || farApart(x.food.k, own?.kcal)) continue;
    const v = x.score - NEAR * apart(x.food, own);
    if (v > top) { top = v; best = x.food; }
  }
  return best ? factOf(best) : null;
}

export function factOf(f) {
  return {
    source: TABLE_SOURCE,
    dataType: null,
    matched: f.n,
    ausnutId: f.id,
    per100g: {
      p: f.p, c: f.c, f: f.f, kcal: f.k,
      ...(f.fb != null ? { fibre: f.fb } : {}), ...(f.s != null ? { sugar: f.s } : {}), ...(f.na != null ? { sodium: f.na } : {}), ...(f.a ? { alcohol: f.a } : {}),
    },
  };
}
