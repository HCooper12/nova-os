// THE PACK RULE (src/shopPrice.js): the need summed from the recipes behind
// a line, every way to buy it, the cheapest pick, and the waste guard (a
// pack that goes off inside 14 days and saves under 50c loses to singles).
// The mockup's three worked examples are the acceptance cases. Pure: no
// store, no network. Every price here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../../src/shopPrice.js');

const p = (chain, name, size, price) => ({ chain, id: `${chain}:${name}`, name, size, price });
const ONIONS = [
  p('w', 'Brown Onions Each', 'each', 0.8), p('w', 'Brown Onions Bag about 5', '1kg', 2.2),
  p('c', 'Coles Brown Onions Loose', 'each', 0.85), p('c', 'Coles Brown Onions Bag about 5', '1kg', 2.4),
  p('a', 'Brown Onions Bag about 10', '2kg', 3.49),
];

test('the need is the sum of every recipe amount behind the line', () => {
  const need = S.lineNeed([
    { name: 'brown onion', amount: '½', source: 'Weeknight chilli' },
    { name: 'brown onion', amount: '2', source: 'Beef and onion stew' },
    { name: 'brown onions', amount: '½', source: 'Omelette' },
  ]);
  assert.equal(need.fam, 'n');
  assert.equal(need.q, 3);
  assert.deepEqual(S.itemNeed({ amount: '1kg' }), { fam: 'g', q: 1000 });
  assert.deepEqual(S.itemNeed({ amount: '2 x 400g' }), { fam: 'g', q: 800 });
  assert.deepEqual(S.itemNeed({ amount: '500g', qty: 2 }), { fam: 'g', q: 1000 });
  assert.equal(S.itemNeed({ amount: '1 tsp' }).fam, 'any', 'a teaspoon is not a shop quantity');
  assert.equal(S.itemNeed({}), null, 'no amount: priced as written');
  assert.equal(S.lineNeed([{ amount: '1kg' }, { amount: '2' }]).fam, 'any', 'mixed units do not add up');
});

test('half a brown onion: one single, no bag', () => {
  const d = S.decide({ need: { fam: 'n', q: 0.5 }, products: ONIONS, keep: S.keepFor('brown onion') });
  assert.equal(d.pick.chain, 'w');
  assert.equal(d.pick.size, 1);
  assert.equal(d.pick.count, 1);
  assert.equal(d.pick.total, 0.8);
  assert.match(S.verdict(d, S.keepFor('brown onion')), /^One single at Woolworths\. You need ½; a bag of \d+ would cost/);
  assert.match(S.advice(d, S.keepFor('brown onion')).text, /^One single\. A bag of \d+ would leave/);
});

test('three onions across three meals: the bag, because onions keep a month', () => {
  const keep = S.keepFor('brown onions');
  const d = S.decide({ need: { fam: 'n', q: 3 }, products: ONIONS, keep });
  assert.equal(d.why, 'cheapest');
  assert.equal(d.pick.chain, 'w');
  assert.ok(d.pick.size > 1, 'a bag');
  assert.equal(d.pick.total, 2.2);
  assert.ok(d.pick.approx, 'a bag sold by weight is "about" a count');
  const a = S.advice(d, keep);
  assert.equal(a.tone, 'save');
  assert.match(a.save, /^20c under 3 singles$/);
});

test('two avocados: no bag. The bag saves 20c, but two would go off in three days', () => {
  const keep = S.keepFor('avocados');
  assert.ok(S.perishable(keep));
  const d = S.decide({ need: { fam: 'n', q: 2 }, keep, products: [
    p('w', 'Avocado Hass Each', 'each', 1.9), p('w', 'Avocados Bag 4 pack', '4 pack', 3.6),
    p('c', 'Coles Avocado Each', 'each', 2.1), p('a', 'Avocados 4 pack', '4 pack', 3.99),
  ] });
  assert.equal(d.why, 'waste');
  assert.equal(d.pick.size, 1);
  assert.equal(d.pick.count, 2);
  assert.equal(d.pick.total, 3.8);
  assert.equal(d.cheapest.total, 3.6);
  assert.match(S.verdict(d, keep), /^Two singles at Woolworths\. The bag of 4 is 20c cheaper, and 2 would go off before you used them\.$/);
  const a = S.advice(d, keep);
  assert.equal(a.tone, 'waste');
  assert.match(a.warn, /would go off in 3 days/);
});

test('the margin: a perishable pack that saves 50c or more is still the pick', () => {
  const keep = S.keepFor('avocados');
  const d = S.decide({ need: { fam: 'n', q: 2 }, keep, products: [p('w', 'Avocado Each', 'each', 2.0), p('w', 'Avocados 4 pack', '4 pack', 3.5)] });
  assert.equal(d.why, 'cheapest');
  assert.equal(d.pick.size, 4);
});

test('a frozen or freezing kind never takes the waste guard', () => {
  const keep = S.keepFor('chicken thighs');
  assert.ok(keep.fz);
  const d = S.decide({ need: { fam: 'g', q: 1000 }, keep, products: [
    p('w', 'Chicken Thigh Fillets 1kg', '1kg', 15), p('w', 'Chicken Thigh Fillets 500g', '500g', 8.5),
    p('c', 'Chicken Thigh Fillets 1kg', '1kg', 14), p('a', 'Market Farm Chicken Thigh Fillets 1kg', '1kg', 11.99),
  ] });
  assert.equal(d.pick.chain, 'a');
  assert.equal(d.pick.total, 11.99);
  assert.equal(d.other.chain, 'c');
  assert.equal(S.verdict(d, keep), 'Aldi, $2.01 less than Coles.');
});

test('cheapest across chains, ties named, $0.00 never counted, nothing priced is null', () => {
  const need = { fam: 'n', q: 1 };
  const tie = S.decide({ need, keep: null, products: [p('w', 'Sponges 5 pack', '5 pack', 3.5), p('c', 'Sponges 5 pack', '5 pack', 3.5)] });
  assert.ok(tie.tie);
  assert.match(S.verdict(tie, null), /^The same price at/);
  const zero = S.decide({ need, keep: null, products: [p('w', 'Thing', 'each', 0), p('c', 'Thing', 'each', 2)] });
  assert.equal(zero.pick.chain, 'c', 'a $0.00 read is not free');
  assert.equal(S.decide({ need, keep: null, products: [] }), null);
  assert.equal(S.decide({ need, keep: null, products: [p('w', 'Thing', 'each', 0)] }), null);
  const any = S.decide({ need: { fam: 'any', q: 2 }, keep: null, products: [p('w', 'Smoked Paprika 40g', '40g', 3), p('a', 'Smoked Paprika 40g', '40g', 1.99)] });
  assert.equal(any.pick.chain, 'a');
  assert.equal(any.pick.count, 2, 'priced as written: one product per item');
});

test('pack sizes from the product\'s own words', () => {
  assert.deepEqual([S.packOf('1kg').g, S.packOf('Limes 500g bag').g, S.packOf('1.25L').ml], [1000, 500, 1250]);
  assert.equal(S.packOf('Free Range Eggs 12 Pack').count, 12);
  assert.equal(S.packOf('Kidney Beans 3 x 400g').count, 3);
  assert.equal(S.packOf('Kidney Beans 3 x 400g').g, 1200);
  assert.ok(S.packOf('each').each);
  assert.equal(S.sizeFor({ name: 'Brown Onions Bag', size: '1kg' }, { fam: 'n', q: 3 }, S.keepFor('onion')).size, 6);
  assert.equal(S.sizeFor({ name: 'Lime Cordial', size: '1L' }, { fam: 'n', q: 3 }, S.keepFor('lime')), null, 'a litre is not a count of limes');
});

test('a product answers a line only when it is that thing', () => {
  assert.ok(S.productMatches('brown onion', 'Woolworths Brown Onions Bag 1kg'));
  assert.ok(S.productMatches('chicken thighs', 'Chicken Thigh Fillets 1kg'));
  assert.ok(!S.productMatches('limes', 'Lime Cordial 1L'));
  assert.ok(!S.productMatches('brown onion', 'Red Onions Each'));
  assert.ok(!S.productMatches('brown onion', 'Brown Onion Powder 50g'));
  assert.ok(S.productMatches('smoked paprika', 'Smoked Paprika 40g'), 'asked for by name, a prepared word is fine');
  assert.equal(S.lineKey('Brown Onions '), 'brown onion');
});

test('the words: fractions and money as a cook and a shopper say them', () => {
  assert.deepEqual([S.frac(0.5), S.frac(3), S.frac(2.5), S.frac(0.75)], ['½', '3', '2½', '¾']);
  assert.deepEqual([S.money(0.2), S.money(2.01), S.dollars(11.99)], ['20c', '$2.01', '$11.99']);
  assert.equal(S.ptsWorth(2000), 10);
  assert.match(S.verdictNoPrice({ fam: 'n', q: 0.5 }, S.keepFor('onion')), /buy one single/);
});

test('sold by the kilo: weighed to the need, or by the piece at what one weighs, and always "about"', () => {
  const thigh = S.decide({ need: { fam: 'g', q: 600 }, keep: S.keepFor('chicken thighs'), products: [{ chain: 'a', name: 'Chicken Thigh Fillets per kg', size: 'approx. 0.6 kg per package', price: 15.99, perKg: true }] });
  assert.equal(thigh.pick.total, 9.59);
  assert.ok(thigh.pick.approx);
  assert.equal(thigh.pick.perKgPrice, 15.99);
  const onion = S.decide({ need: { fam: 'n', q: 2 }, keep: S.keepFor('brown onion'), products: [{ chain: 'a', name: 'Brown Onions per kg', size: '', price: 3.49, perKg: true }] });
  assert.equal(onion.pick.count, 2);
  assert.equal(onion.pick.total, 1.26);
  assert.ok(!S.productMatches('brown onion', 'Gravox Brown Onion Liquid Gravy Pouch 165g'), 'live check: gravy is not an onion');
  assert.ok(!S.productMatches('brown onion', 'Coles Brown Onion Shallots Loose'));
  assert.ok(!S.productMatches('limes', 'BROOKDALE Lime Jelly 85g'));
});

test('ten Weet-Bix is ten biscuits: one box, not ten (his 19 Oct screenshot: $39.90 at Aldi)', () => {
  const need = S.lineNeed([{ name: 'Weet-Bix', amount: '10' }]);
  const keep = S.keepFor('Weet-Bix');
  assert.ok(keep?.each, 'a biscuit has a known weight');
  const d = S.decide({ need, keep, products: [
    p('a', 'Sanitarium Weet-Bix', '1.2kg', 3.99), p('w', 'Weet-Bix Breakfast Cereal 375g', '375g', 4), p('w', 'Weet-Bix Breakfast Cereal 1.2kg', '1.2kg', 7),
  ] });
  assert.equal(d.pick.count, 1);
  assert.equal(d.pick.total, 3.99);
  assert.ok(d.cand.every((c) => c.count === 1), 'every box holds at least ten');
  // twenty-five biscuits outgrow the small box
  const big = S.decide({ need: { fam: 'n', q: 25 }, keep, products: [p('w', 'Weet-Bix Breakfast Cereal 375g', '375g', 4)] });
  assert.equal(big.pick.count, 2);
});

test('any boxed food: the label\'s piece weight divides the box (a Milky Bar box of 12 × 29 g)', () => {
  const need = { fam: 'n', q: 10 };
  const d = S.decide({ need, keep: S.keepFor('Nestlé Milky Bar pieces'), products: [{ ...p('w', 'Nestle Milkybar White Chocolate Block', '348g', 6), pieceG: 29 }] });
  assert.equal(d.pick.count, 1, '348 g ÷ 29 g = 12 pieces, enough for 10');
  assert.equal(d.pick.piecesUnknown, false);
});

test('a box with no known piece weight is ONE pack that says so, never one box per piece', () => {
  const d = S.decide({ need: { fam: 'n', q: 5 }, keep: null, products: [p('a', 'Rice Crackers Original', '100g', 1.5)] });
  assert.equal(d.pick.count, 1);
  assert.equal(d.pick.piecesUnknown, true);
  assert.match(S.advice(d, null).text, /label does not say how many/);
  assert.match(S.verdict(d, null), /check the box/);
});

test('a loaf, a bottle, a tin is still one of itself', () => {
  const d = S.decide({ need: { fam: 'n', q: 2 }, keep: S.keepFor('sourdough loaf'), products: [p('w', 'Sourdough Loaf', '650g', 5)] });
  assert.equal(d.pick.count, 2);
  const t = S.decide({ need: { fam: 'n', q: 3 }, keep: null, products: [p('c', 'Coles Coconut Cream Tin', '400ml', 1.6)] });
  assert.equal(t.pick.count, 3);
});

test('blueberries are never priced as blueberry yoghurt or jam; a yoghurt line still finds yoghurt (19 Oct)', () => {
  assert.equal(S.productMatches('blueberries', 'Woolworths No Added Sugar Greek Style Blueberry Yoghurt 110g'), false);
  assert.equal(S.productMatches('blueberries', 'GRANDESSA Blueberry Premium Jam 360g'), false);
  assert.equal(S.productMatches('blueberries', 'Blueberries Punnet 170g'), true);
  assert.equal(S.productMatches('YoPro vanilla yoghurt', 'YoPRO Protein Yoghurt Vanilla 700g'), true);
  assert.equal(S.productMatches('weet bix', 'Weet-Bix Bites Wild Berry Breakfast Cereal 500g'), false);
  assert.equal(S.productMatches('weet bix', 'Weet-Bix Breakfast Cereal 1.2kg'), true);
});

// HIS WEEK OF 8 DEC: seven recipe lines went unpriced. Six asked the shops in
// the recipe's own words ("honey 15 g about 1 tbsp drizzled"); the seventh,
// egg whites in ml, met cartons sold by the gram. The names below are his.
test('a shop is asked for the thing bought, never the recipe\'s amounts or kitchen words (8 Dec)', () => {
  const his = {
    'honey (15 g, about 1 tbsp), drizzled': 'honey',
    'small banana, sliced (about 100 g peeled)': 'banana',
    'caramelised brown onion (about 5 onions worth)': 'brown onion',
    'lean beef patties (5 patties, cooked, drained), 1 patty per bowl, chopped': 'lean beef patty',
    'corn thins (Real Foods, 18 g, 1 serve)': 'corn thin real food',
    'liquid egg whites (170g per bowl)': 'liquid egg white',
    'cooked white rice (about 160g dry, 90g cooked per bowl)': 'white rice',
    '½ tsp coconut oil': 'coconut oil',
  };
  for (const [name, want] of Object.entries(his)) {
    assert.equal(S.shopWords(name).join(' '), want, name);
    assert.equal(S.shopTerm(S.lineKey(name)), want, `the server, which holds only the key, asks the same: ${name}`);
  }
  // how a shop names some products: kept when they lead
  assert.equal(S.shopWords('sliced mushrooms').join(' '), 'sliced mushroom');
  assert.equal(S.shopWords('diced tomatoes').join(' '), 'diced tomato');
  assert.equal(S.shopWords('shredded mozzarella light').join(' '), 'shredded mozzarella light');
  assert.equal(S.shopWords('garlic clove').join(' '), 'garlic clove');
  assert.equal(S.shopWords('egg whites').join(' '), 'egg white', 'a clean line is asked as it was');
  assert.equal(S.shopWords('15g YoPRO Mixed Berries Yoghurt pouch').join(' '), '15g yopro mixed berry yoghurt pouch', 'a number before the thing is its name: the protein grade (15 Nov)');
  assert.equal(S.shopWords('2 minute noodles').join(' '), '2 minute noodle');
  assert.ok(S.shopTerm('tsp').length, 'a line of only measures is still asked for something');
  // the key is unchanged: it links the list to Reminders, pins and reads
  assert.equal(S.lineKey('honey (15 g, about 1 tbsp), drizzled'), 'honey 15 g about 1 tbsp drizzled');
});

test('his recipe lines now find what the shops sell, and still refuse what is not that thing (8 Dec)', () => {
  assert.ok(S.productMatches('honey (15 g, about 1 tbsp), drizzled', 'Capilano 100% Pure Australian Honey Squeeze 500g'));
  assert.ok(S.productMatches('small banana, sliced (about 100 g peeled)', 'Cavendish Bananas each'));
  assert.ok(S.productMatches('caramelised brown onion (about 5 onions worth)', 'Woolworths Brown Onions Bag 1kg'));
  assert.ok(!S.productMatches('caramelised brown onion (about 5 onions worth)', 'Gravox Brown Onion Liquid Gravy Pouch 165g'), 'gravy is still not an onion');
  assert.ok(S.productMatches('corn thins (Real Foods, 18 g, 1 serve)', 'Real Foods Corn Thins Original 150g'));
  assert.ok(S.productMatches('liquid egg whites (170g per bowl)', 'Puregg Free Range Liquid Egg White 500g'));
  assert.ok(!S.productMatches('Bananas', 'WICKED SISTER FINE FOODS Banana Protein Pudding 170g'), 'Aldi answered "banana" with a pudding');
  assert.ok(!S.productMatches('liquid egg whites (170g per bowl)', 'Egg White Yolk Separator, Pink, Egg Liquid Filter, Kitchen Tool for Baking'), 'Woolworths answered "liquid egg white" with a kitchen tool');
});

test('egg whites asked for in ml are priced from cartons sold by the gram, and say "about"; nothing else converts (8 Dec)', () => {
  const cartons = [p('w', 'Sunny Queen 100% Egg Whites 500g', '500g', 5.5), p('a', 'Puregg Simply Egg Whites 500g', '500g', 4.99)];
  assert.equal(S.decide({ need: { fam: 'ml', q: 300 }, products: cartons, keep: S.keepFor('egg whites') }), null, 'without the table, ml cannot meet g');
  const g = S.gPerMlFor('egg whites');
  assert.equal(g, 1.03);
  const d = S.decide({ need: { fam: 'ml', q: 300 }, products: cartons, keep: S.keepFor('egg whites'), gPerMl: g });
  assert.equal(d.pick.chain, 'a');
  assert.equal(d.pick.count, 1, 'one 500 g carton covers 300 ml');
  assert.equal(d.pick.approx, true, 'a size worked out through the table is always about');
  const big = S.decide({ need: { fam: 'ml', q: 600 }, products: cartons, keep: S.keepFor('egg whites'), gPerMl: g });
  assert.equal(big.pick.count, 2, '600 ml is about 618 g: two cartons, never one');
  assert.equal(S.gPerMlFor('milk'), null, 'only what is listed converts');
});

// the names below are what Woolworths and Aldi answered to "beef patties" on 8 Dec
test('his lean beef patties are the shops\' extra lean beef burgers; patty presses and makers are not food (8 Dec)', () => {
  const his = 'lean beef patties (5 patties, cooked, drained), 1 patty per bowl, chopped';
  assert.ok(S.productMatches(his, 'Macro 4 Pack Grass Fed Extra Lean Beef Burgers 500g'));
  assert.ok(S.productMatches(his, 'Peppercorn 6 Pack Extra Lean Beef Burgers 500g'));
  assert.ok(!S.productMatches(his, 'READY, SET…COOK! Beef Burgers 500g'), 'not lean: Nova does not say it is');
  assert.ok(!S.productMatches(his, 'Woolworths Frozen Beef Burger Patties 10 pack'), 'frozen was not asked for');
  assert.ok(!S.productMatches('beef patties', 'Commercial Burger Patty Maker, 150mm Hamburger Beef Patty Maker, Heavy Duty Food-Grade Stainless Steel Bowl Burger Press Machine'));
  assert.ok(!S.productMatches('beef patties', 'AUSTARZ Nonstick Hamburger Patty Press For Shaping Beef And Vegetable Burgers'));
  assert.ok(!S.productMatches('beef patties', 'Burger Patty Maker Hamburger Patty Press Beef Press Mold Patty Maker Tool'));
  // a line that asks for burgers still finds burgers; patties still find patties
  assert.ok(S.productMatches('beef burgers', 'Woolworths 4 Pack Classic Beef Burgers 500g'));
  assert.ok(!S.productMatches('beef mince', 'Woolworths 4 Pack Classic Beef Burgers 500g'), 'a burger is not mince');
});

test('Aldi\'s "READY, SET…COOK!" is a brand, not a ready meal: its fresh meat answers a line again (8 Dec)', () => {
  assert.ok(S.productMatches('chicken patties', 'READY, SET…COOK! RSPCA Approved Chicken Patties 500g'));
  assert.ok(S.productMatches('beef burgers', 'READY, SET…COOK! Beef Burgers 500g'));
  assert.ok(!S.productMatches('beef mince', 'READY, SET…COOK! Beef Mince Meal Kit 500g'), 'a kit is still a kit');
  assert.ok(!S.productMatches('beef mince', 'Woolworths Ready To Eat Beef Mince Bowl 300g'), 'ready outside the brand is still prepared');
});

test('a cooked measure no shop sells: the line\'s own words give the count, only when they count the thing bought (8 Dec)', () => {
  const onion = { name: 'caramelised brown onion (about 5 onions worth)', amount: '1 1/4 cups', qty: 1 };
  assert.deepEqual(S.itemNeed(onion), { fam: 'n', q: 5, from: 'name', say: '1 1/4 cups', word: 'onions' });
  assert.equal(S.itemNeed({ ...onion, qty: 2 }).q, 10, 'two copies, ten onions');
  assert.equal(S.itemNeed({ name: 'caramelised brown onion (about 5 onions worth)' }).q, 5, 'no amount at all: the words still count');
  assert.equal(S.itemNeed({ name: 'rice (about 4 serves worth)', amount: '2 cups' }).fam, 'any', 'serves are not rice');
  assert.deepEqual(S.itemNeed({ name: 'brown onion (about 5 onions worth)', amount: '2' }), { fam: 'n', q: 2 }, 'a shop amount wins over the words');
  const d = S.decide({ need: S.lineNeed([onion]), products: ONIONS, keep: S.keepFor(onion.name) });
  assert.ok(d.pick.total > 0.8, `priced as five onions, never one: ${d.pick.total}`);
});
