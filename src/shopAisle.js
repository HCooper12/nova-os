// THE AISLE, BY CODE FIRST (18 Oct 2026), now shared by the phone and the
// Mac (mockup 142, 19 Dec 2026): a recipe added with no signal is sorted on
// the phone exactly as the Mac would sort it, from what his list has learned
// (the memory, server/data/shopping-categories.json, sent with the list) and
// then a plain word table. No match is an honest "unknown", never a guess:
// the Mac's model lane may move an unknown later, never his own choice.
//
// 19 Dec fixes from his Boy-kibble: "Italian herbs", "chilli flakes" and
// "salt and pepper" were filed under Produce (the fresh herb, the fresh
// chilli, the capsicum). Dried, flaked and ground seasonings are Pantry, and
// a recipe's bare "pepper" is the ground kind. Pure.

// one word per line of thought; matched as whole words on the cleaned name
const WORDS = {
  'Produce': 'apple apples banana bananas berries blueberries strawberries raspberries grapes orange oranges lemon lemons lime limes avocado avocados tomato tomatoes cherry potato potatoes sweet onion onions garlic ginger carrot carrots broccoli cauliflower spinach lettuce cos kale cabbage capsicum pepper peppers chilli cucumber zucchini mushroom mushrooms celery corn peas beans asparagus pumpkin kiwi mango pineapple pear pears peach watermelon melon herbs parsley coriander basil mint rocket salad shallots leek beetroot eggplant',
  'Meat & Protein': 'chicken beef mince steak pork lamb bacon ham sausage sausages turkey salmon tuna fish prawns prawn shrimp tofu tempeh thigh thighs breast fillet fillets rump brisket chorizo salami jerky kangaroo veal',
  'Dairy & Eggs': 'milk eggs egg cheese cheddar mozzarella parmesan feta yoghurt yogurt butter cream sour ricotta cottage halloumi custard skyr kefir',
  'Pantry & Seasonings': 'rice pasta spaghetti noodles oats oat flour sugar salt pepper oil olive vinegar sauce soy honey peanut jam spread cereal granola muesli stock cumin paprika cinnamon oregano spice spices seasoning tinned canned chickpeas lentils tuna stock powder whey protein baking cocoa chocolate nuts almonds cashews seeds chia mayo mayonnaise mustard ketchup sriracha syrup maple coffee tea crackers chips biscuits',
  'Frozen': 'frozen ice cream icecream gelato',
  'Bakery': 'bread loaf wraps wrap tortillas tortilla bagel bagels rolls roll buns bun croissant muffins sourdough pita',
  'Beverages': 'water juice soda coke cola pepsi sprite lemonade beer wine kombucha energy drink drinks electrolyte gatorade powerade',
  'Household & Other': 'toothpaste toothbrush floss mouthwash shampoo conditioner soap bodywash deodorant razor razors tissues toilet paper towel towels detergent dishwashing dishwasher laundry bleach sponge sponges bin bags foil wrap glad cling batteries lightbulb sunscreen moisturiser lotion vitamins tablets panadol nurofen bandaids cleaner spray',
};
const PANTRY = 'Pantry & Seasonings';
// a phrase decides before any single word: a frozen or tinned thing is in
// that aisle whatever it is, and a dried or ground seasoning is Pantry
const OVERRIDES = [
  ['pepper flakes', PANTRY], ['chilli flakes', PANTRY], ['chili flakes', PANTRY],
  ['italian herbs', PANTRY], ['dried herbs', PANTRY], ['mixed herbs', PANTRY], ['herb mix', PANTRY], ['dried', PANTRY],
  ['salt and pepper', PANTRY], ['salt pepper', PANTRY], ['cracked pepper', PANTRY], ['ground pepper', PANTRY], ['white pepper', PANTRY],
  ['bell pepper', 'Produce'], ['red pepper', 'Produce'], ['green pepper', 'Produce'], ['yellow pepper', 'Produce'],
  ['frozen', 'Frozen'], ['ice cream', 'Frozen'], ['tinned', PANTRY], ['canned', PANTRY], ['protein powder', PANTRY], ['toilet paper', 'Household & Other'], ['paper towel', 'Household & Other'],
  ['peanut butter', PANTRY], ['almond butter', PANTRY], ['black pepper', PANTRY], ['coconut milk', PANTRY], ['protein bar', PANTRY],
];
// a recipe's bare word, on its own, means the shelf thing
const ALONE = { pepper: PANTRY };

const INDEX = (() => {
  const m = new Map();
  for (const [cat, words] of Object.entries(WORDS)) for (const w of words.split(/\s+/)) if (!m.has(w)) m.set(w, cat);
  return m;
})();

export const keyOf = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// { category, sure, from } — `sure` false means code could not place it
export function guessCategory(name, memory = {}) {
  const k = keyOf(name);
  if (!k) return { category: null, sure: false, from: null };
  if (memory && memory[k]) return { category: memory[k], sure: true, from: 'memory' };
  if (ALONE[k]) return { category: ALONE[k], sure: true, from: 'words' };
  const padded = ` ${k} `;
  for (const [phrase, cat] of OVERRIDES) if (padded.includes(` ${phrase} `)) return { category: cat, sure: true, from: 'words' };
  // the LAST food word decides: "chicken stock" is stock, "peanut butter" is a spread
  const words = k.split(' ');
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    const hit = INDEX.get(w) || (w.endsWith('s') ? INDEX.get(w.slice(0, -1)) : null);
    if (hit) return { category: hit, sure: true, from: 'words' };
  }
  return { category: null, sure: false, from: null };
}
