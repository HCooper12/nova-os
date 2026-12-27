// The Australian food table answers with the right food, or with nothing. Every
// wrong match pinned here is one it really made while being built (28 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';

const { matchFoodTable, farApart, tableFood } = await import('../lib/foodTable.js');
const named = (name) => matchFoodTable({ name })?.matched || null;

// everyday foods by name alone: what it must answer with
const BY_NAME = [
  ['chicken drumstick, meat and skin, roasted', /^Chicken, drumstick.*skin/], ['potatoes, roasted, with skin', /^Potato,.*roasted/], ['red wine', /^Wine, red$/], ['full strength beer', /^Beer, .*(full strength|not further)/],
  ['spaghetti, cooked', /^Pasta, white, plain.*boiled/], ['Weet-Bix', /whole wheat, biscuit/], ['vanilla gelato', /^(Gelato.*milk|Ice cream, vanilla)/], ['beef mince, raw', /^Beef, mince.*raw/], ['ground beef, cooked', /^Beef, mince, cooked/],
  ['sourdough bread, toasted', /^Bread, .*toasted/], ['greek yoghurt', /greek style/], ['white rice, cooked', /^Rice, white, cooked$/], ['jasmine rice, cooked', /^Rice, white, cooked$/], ['egg', /^Egg, chicken, whole/], ['egg, whole, cooked', /^Egg, chicken, whole, (?!curried)/],
  ['egg white, raw', /^Egg, chicken, white/], ['rolled oats', /^Oats, rolled, uncooked/], ['olive oil', /^Oil, olive/], ['broccoli, cooked', /^Broccoli, (?!chinese)/], ['banana', /^Banana, .*raw/], ['peanut butter', /^Peanut butter(?!.*(reduced|increased))/],
  ['chicken thigh, cooked', /^Chicken, thigh, lean(?!.*coated)/], ['chicken breast, grilled', /^Chicken, breast, lean(?!.*(coat|canned))/], ['french fries, oven baked', /^Potato, chips/], ['corn on the cob, boiled', /^Corn, boiled/], ['tuna, canned in oil, drained', /^Tuna.*canned in.*oil/],
  ['avocado', /^Avocado, raw/], ['red bell pepper, raw', /^Capsicum, red, raw/], ['salmon fillet, baked', /^Salmon, baked/], ['full cream milk', /^Milk, cow.*(regular|rich)/], ['skim milk', /^Milk, cow.*skim/], ['almonds, raw', /^Nut, almond, raw/], ['burger bun', /^Bread/],
  ['diet coke', /^Soft drink, cola.*(diet|intense)/], ['cola', /^Soft drink, cola flavour$/], ['black coffee', /^Coffee, (long black|black)/], ['flat white coffee', /flat white.*regular fat/], ['pork sausage, cooked', /^Sausage, pork, cooked/], ['mystery sauce', null],
];
for (const [name, want] of BY_NAME) {
  test(`"${name}" by name`, () => {
    const got = named(name);
    if (want === null) assert.equal(got, null); else assert.match(String(got), want);
  });
}

test('a cooked food is never priced as a raw one', () => {
  for (const name of ['chicken drumstick, meat and skin, roasted', 'beef mince, cooked', 'salmon fillet, baked', 'potatoes, roasted, with skin']) {
    const got = named(name);
    assert.doesNotMatch(String(got), /\braw\b/, `${name} came back as ${got}`);
  }
  assert.ok(matchFoodTable({ name: 'chicken drumstick, skin on, roasted' }).per100g.kcal > 180, 'the raw entry says 127');
});

test('the main food has to be the food, however many other words agree', () => {
  const at = (name, find, kcal, p, c, f) => matchFoodTable({ name, find, own: { kcal, p, c, f } })?.matched || '';
  assert.doesNotMatch(at('chocolate doughnut, iced', 'Doughnut, chocolate iced', 425, 5, 50, 22), /iced chocolate|milk/i);
  assert.doesNotMatch(at('tomato, whole, grilled', 'Tomato, common, grilled, no added fat', 23, 1, 3.5, 0.2), /mushroom/i);
  assert.doesNotMatch(at('French fries, deep fried, salted', 'Potato, chips, deep fried', 312, 3.5, 38, 15), /sweet potato/i);
  assert.doesNotMatch(String(named('pizza crust, plain, baked')), /^Pizza/);
  assert.doesNotMatch(String(named('butter chicken')), /kiev/i);
});

test('the filling has to be the filling', () => {
  const quesadilla = matchFoodTable({ name: 'cheese quesadilla, grilled', find: 'Mexican wrap, quesadilla, cheese', own: { kcal: 225, p: 10, c: 24, f: 10 } })?.matched || '';
  assert.doesNotMatch(quesadilla, /meat|chicken|beef/i);
  const salad = matchFoodTable({ name: 'chicken breast salad, creamy dressing', find: 'Salad, chicken, with creamy dressing', own: { kcal: 183, p: 15, c: 4, f: 12 } })?.matched || '';
  assert.doesNotMatch(salad, /seafood/i);
});

test('a match nowhere near what the reader saw is no match', () => {
  assert.equal(farApart(521, 75), true, 'hot chocolate as a block of chocolate');
  assert.equal(farApart(130, 158), false);
  assert.equal(farApart(8, 45), false, 'two small numbers are not far apart');
  assert.equal(farApart(200, undefined), false);
  const cocoa = matchFoodTable({ name: 'hot chocolate, made with milk', find: 'Hot chocolate, prepared with regular fat milk', own: { kcal: 75, p: 3.5, c: 10, f: 2.5 } });
  assert.ok(!cocoa || cocoa.per100g.kcal < 140, `got ${cocoa?.matched}`);
});

test('a drink brings its alcohol, and every fact names its entry', () => {
  const wine = matchFoodTable({ name: 'red wine' });
  assert.ok(wine.per100g.alcohol > 9);
  assert.ok(wine.per100g.kcal > 70, 'four macros of it are nearly nothing; the alcohol is the energy');
  assert.equal(tableFood(wine.ausnutId).n, wine.matched);
});

test('with only a name, two foods that hold very different things is no answer', () => {
  // "pork loin" fitted a chop and a strip of pure fat alike, and the fat won: 1,274 kcal a serve
  assert.doesNotMatch(String(named('pork loin')), /separable fat/);
  assert.equal(named('beef pasta bake'), null);
  // the same name with the reader's figures is settled by them
  assert.match(matchFoodTable({ name: 'pork loin, roasted', find: 'Pork, loin, lean, roasted', own: { kcal: 165, p: 29, c: 0, f: 5 } }).matched, /^Pork,.*lean/);
});

test('everyday names that used to come back as something else', () => {
  const is = (name, want, [lo, hi]) => { const m = matchFoodTable({ name }); assert.match(String(m?.matched), want, name); assert.ok(m.per100g.kcal >= lo && m.per100g.kcal <= hi, `${name}: ${m.per100g.kcal}`); };
  is('pasta sauce', /^Sauce, pasta, tomato/, [20, 70]); // carbonara, 382
  is('frozen vegetables', /^Mixed vegetables/, [20, 60]); // a pizza, 221
  is('shredded cheese', /^Cheese, cheddar/, [380, 420]); // macaroni cheese, 167
  is('egg salad sandwich', /^Sandwich or roll, egg/, [180, 260]); // chicken & salad
  is('200 g rice', /^Rice, white, cooked/, [140, 170]); // uncooked, 340
  is('250 g steak', /^Beef, steak/, [100, 180]); // canned vegetables & steak, 62
  is('lentils', /^Lentil, .*cooked|^Lentil, canned/, [80, 110]); // the dry packet, 322
  is('baked beans', /^Baked beans, canned/, [80, 100]);
  is('chicken schnitzel', /^Chicken, schnitzel/, [190, 260]);
  is('fried egg', /^Egg, chicken, whole, fried/, [140, 200]);
  is('cous cous', /^Couscous, cooked/, [140, 180]);
  is('potatoes, roasted, with skin', /^Potato, unpeeled/, [80, 100]); // the skin by itself, 188
});
