// THE ONE BRIEF FOR READING FOOD (28 Dec 2026): a photo, his words, or both. It
// used to be two prompts that had drifted apart, so the same dinner came out one
// way photographed and another way typed.
//
// Every line below was measured on 60 weighed Australian meals (ACETADA, Perth;
// kept out of this public repo by its licence), then once on 102 more that nobody
// had tuned to. What it can and cannot do is in design/SESSION-HANDOFF.md.
// Change a sentence here and run server/scripts/bench-food.mjs before shipping it.
// The reader names foods, weighs them and gives rough figures. plateRead.js does
// every sum, and decides whose figures count.

// Edible weights: AUSNUT 2023 food measures (Food Standards Australia New
// Zealand), so "one slice" and "one drumstick" mean what they weigh here.
export const REAL_WEIGHTS = 'Real Australian weights, for scale (edible part, as served): sandwich bread slice 33 g, toasted 27; thick or bakery slice 45, toasted 38; English muffin toasted 67; bread roll 70, dinner roll 34, burger bun 69; bagel 120; croissant 67; a plain wrap 54. Poached or boiled egg 49, fried 45. Cooked bacon rasher 22; sausage 89; roast drumstick 88, thigh 111, wing 34; chicken breast 133 small, 224 medium; schnitzel 84 medium, 198 large; nugget 18; battered fish 150 small, 250 medium. Meat pie 175, party pie 47; sausage roll 130, party size 40; spring roll 70, mini 30; dim sim 50; dumpling 30; hash brown 68. Whole sushi roll 104, one thick piece 33; hard taco 90; burrito 250; kebab 300; takeaway pizza slice 70. Roast potato 65 small, 149 medium; one hot chip 10. Banana 127 peeled; half an avocado 80; strawberry 19; kiwifruit 78. Brownie or slice, small square 35, large 50; biscuit 17, big bakery cookie 47; doughnut 50, iced 63; iced cupcake 75; big bakery muffin 163; pikelet 25, pancake 68. Scoop of ice cream or gelato 66 to 69; mini Drumstick 52, regular 79. Cheese slice 21; butter portion 7; tomato sauce sachet 10; tablespoon of oil 14, butter 19. A cup of cooked rice 190.';

// Medians for Australian men aged 19 to 50, per sitting: Zheng et al., Scientific
// Reports 2016;6:19596, tables 1 and 2 (9,341 adults). Without them "a big plate"
// was read as half as much again as anyone serves.
const SERVES = 'bread 2 slices; cereal 45 g dry with 230 g milk; porridge 290; cooked rice 200; steak or chicken 175; fish 115; eggs 2; a pasta, noodle, curry or stir-fry meal 395; fried rice or risotto 260; soup 420; boiled potato 175; mixed vegetables 135; side salad 80; burger 250; pizza 290; hot chips 90; coffee or tea 240; juice 310 (a glass 250); soft drink 390 (a can 375); yoghurt 150; ice cream 90; cake or muffin 110; sweet biscuits 33; chocolate 30; cheese 26; nuts 30; butter 8, a thick spread 15; mayonnaise or tomato sauce 17; jam 16. Beer: can, bottle or stubby 375 mL, pot 285, schooner 425, pint 570; glass of wine 150; nip of spirits 30.';

const BY_EYE = `How to weigh by eye, for every part:
1. Find the scale first: a dinner plate is about 26 cm across, a side plate 18 to 20 cm, a cereal bowl 15 cm, a mug holds 300 mL, a tumbler 250 to 300 mL, a can is 375 mL, a fork is 19 cm long. Allow for the camera angle, and for how full a glass or bowl really is.
2. Judge the footprint AND the depth, then the volume, then the weight (loose cooked rice or noodles about 0.8 g per mL, meat 1.05, leafy salad 0.1 to 0.2, cooked vegetables 0.6, sauces and drinks 1.0, bread 0.25, cake 0.45). A deep bowl or a wrap holds more than its outline shows; a sauce or spread is often only a thin smear.
3. Count what can be counted, and use the real weights below for one.
4. On weighed Australian meals this reading comes out 10 to 20% LIGHT on big mixed dishes (noodles, curries, stir-fries, wraps, deep bowls) and 15 to 50% HEAVY on small dense things (toast, biscuits, cake squares, avocado, dressings and spreads). Correct for that before you answer.
The weight is what he eats: no plate, bone, peel, shell or wrapper.

What Australian men usually have at one sitting, to check a weight against: ${SERVES}`;

const BY_WORDS = `How to weigh it:
1. An amount he gives is exact: use it. mL of a drink is about the same in grams.
2. A count uses the real weight of one, below.
3. With no amount, use the usual serve below, and share it out when one meal has several dishes: someone who lists five foods had less of each.
4. "Large" or "big" is about a quarter more than usual and "small" about a third less, not double or half, unless it is a shop size (large fries, large pizza, a large takeaway coffee 450).
5. Include what normally comes with it when his words imply it (butter on "buttered toast", milk in a flat white, dressing in a caesar salad), and nothing else.
The weight is what he eats: no bone, peel, shell or wrapper, and cooked weight for cooked food.

What Australian men usually have at one sitting, for when he gives no amount: ${SERVES}`;

const LIST = 'List every food and drink, including spreads, dressings, sauces and gravy. Keep a mixed dish that is eaten as one thing (lasagne, a curry with its rice, sushi, a toasted sandwich, a wrap, a burger) as ONE line; split only what is separate on the plate. Never list the same food twice.';

const FIELDS = `For each line give:
- name: what it is, with how it was cooked and anything that changes its richness ("chicken drumstick, roasted, skin on"). For a named product or takeaway item, its full name.
- brand: the brand, chain or restaurant, ONLY when he says it or you can read it; otherwise leave it out
- n: how many of it (2 slices, 0.5 of a burger), when it comes in countable units; otherwise leave it out
- find: the same food written the way the Australian food table writes it, main food first, generic words, no brand. Its style: "Chicken, breast, lean, baked, roasted, fried, grilled, no added fat"; "Chicken, drumstick, lean, skin & fat, roasted"; "Beef, mince, cooked"; "Stir-fry, homemade, chicken, with noodles"; "Curry, chicken with rice"; "Pasta dish, homemade, bolognese sauce"; "Sandwich or roll, ham, cheese & tomato, toasted"; "Mexican wrap, chicken"; "Rice paper roll, chicken & vegetable filling"; "Pie, savoury, meat"; "Bread, white, toasted"; "Rice, white, cooked"; "Egg, chicken, whole, poached"; "Potato, chips, deep fried"; "Salad, greek"; "Dressing, creamy"; "Biscuit, sweet, chocolate chip"; "Muffin, cake-style, berry"; "Ice cream, cone, chocolate coated"; "Soft drink, cola flavour"; "Juice, orange"; "Coffee, flat white, single shot & regular fat cow's milk"; "Beer, full strength"
- g: your best single figure for the weight eaten, in grams (all of them together, not one), and low and high: the range you are 80% sure of
- by: how you know the weight: "words" when he gave the amount, "label" when the pack prints it, "count" when you counted pieces, otherwise "eye"
- kcal, p, c, f, alc: your own figures PER 100 GRAMS of that food as eaten: energy in kcal, protein, carbohydrate (not counting fibre), fat, and alcohol in grams (0 unless it is an alcoholic drink)`;

const LABEL_SHAPE = '{"per": "100g" or "serve", "serveG": <grams or mL in one serve, or null>, "kj": <printed>, "kcal": <printed, or null>, "p", "c", "f": <printed>}. Copy the figures exactly as printed and choose the per 100 g column when there is one. Do not scale them: Nova does that from g.';
const labelField = (photo) => (photo
  ? `- label: ONLY for a food whose printed nutrition panel you can read in a photo: ${LABEL_SHAPE}`
  : `- label: published nutrition figures, ONLY as the search below allows: ${LABEL_SHAPE}`);
const search = (photo, held, listed) => `- For a packaged product or a chain's menu item ${photo ? 'whose panel is NOT in a photo' : 'he names'}, do one web search for its published nutrition information (product name, then "nutrition per 100g Australia") and put those figures in label with "from": "web". Only for that exact product and flavour; if the search does not show it, leave label out and use your own figures. Never search for plain or home-cooked food${held.length ? `. Nova holds the menus of ${held.join(', ')}, so for those just give brand and the exact menu name${listed ? '; search only when the item or the size he had is not in the list above' : ''}` : ''}.`;

const knownBlock = (known) => (known.length ? `
Nova already holds exact figures for these. When his words mean one of them, give that line "known": its id, and n: how many of it he had (0.5 for half). Do not split it into parts. If none is what he had, leave known out.
${known.join('\n')}
` : '');

const END = (photo) => `Also give:
- name: a short natural name for the whole meal
- total: the weight he gives for the whole plate or meal, in grams; otherwise leave it out
- question: the ONE short question whose answer would change the total most (regular or no sugar, what oil or sauce, how big), or "" if nothing would. Ask only about the foods ${photo ? 'you can see or he named' : 'he named'}; never whether he had something else as well.
- swing: how many kcal the answer could move the total by, a whole number (0 when there is no question)
- answers: the 2 or 3 replies he can tap for that question, the one you assumed among them; [] when there is no question. Each is {"say": <1 to 3 words, like "Lean" or "Half a cup">, "line": <which item it is about, counting from 0>, "kcal", "p", "c", "f": <what that reply adds to that line as you weighed it, or takes off as a minus; whole numbers>}. All four are 0 for the one you assumed.${photo ? `
- barcode: the digits printed under a barcode, ONLY if one is clearly in view and you are sure of every digit; otherwise leave it out.
If a photo shows no food and no label, give an empty items list and say in question what you see and what to photograph instead.` : ''}`;

/**
 * The brief for one reading.
 * @param {{ imagePaths?: string[], said?: string, known?: string[], held?: string[] }} input
 *   `known`: rows Nova holds that his words could mean, one line each (knownFoods.knownLine).
 *   `held`: chains whose whole menus Nova holds, so they are never searched for.
 */
export function buildPlateBrief({ imagePaths = [], said = '', known = [], held = [] } = {}) {
  const words = String(said || '').replace(/\s+/g, ' ').trim();
  const photo = imagePaths.length > 0;
  const many = imagePaths.length > 1;
  const open = photo
    ? `Work out exactly what he ate from the photo${many ? 's' : ''} below, and what each part WEIGHS. Australian food and serving sizes unless something shows otherwise.
${words ? `\nWhat he says about it: "${words}". His words beat your eyes: use every name, amount, brand and cooking method he gives, and use the photo to weigh what his words leave open. If he ate only part of what is shown, weigh only that part. If he gives a total weight, your lines must add up to it.\n` : ''}${many ? '\nThe photos are all of the same thing eaten: food, packets and labels together. Never count one food twice because it appears twice.\n' : ''}`
    : `Work out exactly what he ate from his own words, and what each part WEIGHS. Australian food and serving sizes unless he says otherwise.

He wrote: "${words}"
`;
  return `${open}${knownBlock(known)}
${photo ? BY_EYE : BY_WORDS}

${REAL_WEIGHTS}

${LIST}

${FIELDS}
${labelField(photo)}
${search(photo, held, known.length > 0)}

${END(photo)}
${photo ? `
Photo${many ? 's' : ''} (open with the Read tool):
${imagePaths.map((p) => `- ${p}`).join('\n')}
` : ''}
Output ONLY a JSON object: {"name": "...", "items": [...], "question": "...", "swing": 0, "answers": []}. No markdown, no commentary.`;
}
