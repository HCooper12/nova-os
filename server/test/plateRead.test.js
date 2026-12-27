// A reading becomes numbers in one place (lib/plateRead.js). Each test is a fault
// that was measured, or a rule that keeps one from coming back.
import test from 'node:test';
import assert from 'node:assert/strict';

const { readPlate, panelFigures, ownPer100, foodKind, isDrink, knownIndex } = await import('../lib/plateRead.js');
const { loadKnownFoods } = await import('../lib/knownFoods.js');
const line = (o) => ({ g: 100, low: 90, high: 115, by: 'words', kcal: 100, p: 5, c: 10, f: 4.4, alc: 0, ...o });
const read = (items, more = {}, opts = {}) => readPlate({ name: 'Plate', items, question: '', swing: 0, ...more }, opts);
// nothing in the table is called this, so the reader's own figure stands alone
const ODD = { name: 'zorblat paste', find: 'Zorblat, plain' };

test('alcohol is energy: wine and beer are not the calories of their sugar', () => {
  const wine = read([line({ name: 'red wine', find: 'Wine, red', g: 200, kcal: 80, p: 0.1, c: 2, f: 0, alc: 10.5 })]);
  assert.ok(wine.macros.kcal > 145 && wine.macros.kcal < 185, `200 mL of red wine came to ${wine.macros.kcal}; it used to be 21`);
  assert.match(wine.components[0].source, /energy includes \d+(\.\d)? g of alcohol/);
  const beer = read([line({ name: 'full strength beer, one can', find: 'Beer, full strength', g: 375, kcal: 42, p: 0.4, c: 3, f: 0, alc: 3.8 })]);
  assert.ok(beer.macros.kcal > 125 && beer.macros.kcal < 175, `a can of beer came to ${beer.macros.kcal}; it used to be 60`);
});

test('the table and the reader are averaged, and the line names the entry', () => {
  const r = read([line({ name: 'white rice, cooked', find: 'Rice, white, cooked', g: 200, kcal: 130, p: 2.7, c: 28, f: 0.3 })]);
  // the table says 158 kcal per 100 g, the reader 130
  assert.equal(r.components[0].macros.kcal, 288);
  assert.match(r.components[0].source, /^Australian food table: Rice, white, cooked/);
  assert.equal(r.components[0].sourced, true);
  assert.equal(r.confidence, 'high');
});

test('a food no source lists keeps the reader\'s own figure and says it is an estimate', () => {
  const r = read([line({ ...ODD, g: 50 })]);
  assert.equal(r.components[0].macros.kcal, 50);
  assert.equal(r.components[0].sourced, false);
  assert.match(r.components[0].source, /^estimated, not matched/);
  assert.equal(r.confidence, 'low');
  assert.match(r.question, /these are estimates/);
});

test('a part with no figures at all is shown and named, never counted as zero', () => {
  const r = read([line({ name: 'white rice, cooked', find: 'Rice, white, cooked' }), { ...ODD, g: 20 }]);
  assert.deepEqual(r.unmatched, ['zorblat paste']);
  assert.equal(r.components[1].macros, null);
  assert.match(r.question, /No figures found for zorblat paste, so the total leaves it out/);
});

test('figures no food could have are refused', () => {
  assert.equal(ownPer100({ p: 50, c: 60, f: 20 }), null);
  assert.equal(ownPer100({ p: -1, c: 0, f: 0 }), null);
  assert.equal(ownPer100({ p: 5, c: 10 }), null, 'a missing macro is missing, not zero');
  // energy that disagrees with its own macros is worked out from them
  assert.equal(ownPer100({ p: 10, c: 10, f: 10, kcal: 400 }).kcal, 170);
  assert.equal(ownPer100({ p: 10, c: 10, f: 10, kcal: 180 }).kcal, 180);
});

test('a printed panel is copied by the model and scaled by code', () => {
  const per100 = panelFigures({ per: '100g', serveG: 25, kj: 2232, kcal: null, p: 9.6, c: 36.4, f: 39.2 }, { g: 40 });
  assert.equal(per100.macros.kcal, Math.round(2232 / 4.184 * 0.4));
  assert.equal(per100.macros.p, 3.8);
  const serve = panelFigures({ per: 'serve', serveG: 30, kj: 600, p: 5, c: 20, f: 4 }, { g: 60 });
  assert.equal(serve.macros.p, 10, '60 g is two 30 g serves');
  const counted = panelFigures({ per: 'serve', serveG: null, kcal: 90, p: 1, c: 12, f: 4 }, { n: 3 });
  assert.equal(counted.macros.kcal, 270);
  assert.equal(panelFigures({ per: '100g', serveG: 40, kcal: 400, p: 5, c: 60, f: 15 }, { n: 2 }).grams, 80, 'two serves, weighed from the pack');
  assert.equal(panelFigures({ per: '100g', kj: 2570, p: 'less than 1 g', c: 1.2, f: 68.4 }, { g: 100 }).macros.p, 0.5);
  assert.equal(panelFigures({ per: '100g', p: 5, c: 60 }, { g: 40 }), null, 'half a panel is not a panel');
});

test('a panel misread is caught by its own arithmetic', () => {
  // the kJ and the kcal disagree: the one the macros agree with is the panel's
  assert.equal(panelFigures({ per: '100g', kj: 148, kcal: 355, p: 12.4, c: 65.9, f: 1.3 }, { g: 100 }).macros.kcal, 355);
  assert.match(panelFigures({ per: '100g', kj: 5840, p: 3.8, c: 20.4, f: 3.8 }, { g: 100 }).doubt, /more than 100 g|do not add up/);
  const r = read([line({ name: 'wheat biscuits', find: 'Breakfast cereal, whole wheat biscuit', g: 60, kcal: 355, p: 12, c: 66, f: 1.3, label: { per: '100g', kj: 584, p: 3.8, c: 20.4, f: 3.8 } })], {}, { photo: true });
  assert.equal(r.confidence, 'low');
  assert.match(r.question, /^Check the label for wheat biscuits/);
  // sugar alcohols pull a protein bar's energy away from 4/4/9 without being wrong
  assert.equal(panelFigures({ per: '100g', kj: 1570, p: 50.6, c: 2.9, f: 7.6 }, { g: 90 }).doubt, '');
});

test('a label in the photo beats everything; figures found by search are said to be', () => {
  const label = { per: '100g', serveG: 25, kj: 2000, p: 10, c: 50, f: 25 };
  const it = line({ name: 'white rice, cooked', find: 'Rice, white, cooked', g: 50, kcal: 470, p: 10, c: 50, f: 25, label });
  const seen = read([it], {}, { photo: true });
  assert.equal(seen.components[0].source, 'read from the label');
  assert.equal(seen.macros.kcal, 239);
  assert.equal(read([it]).components[0].source, 'published figures, looked up online', 'no photo, so no label was read');
  const web = read([line({ ...ODD, g: 50, kcal: 470, p: 10, c: 50, f: 25, label: { ...label, from: 'web' } })]);
  assert.equal(web.components[0].source, 'published figures, looked up online');
  // another product's figures: the reader knows roughly what this one holds
  const other = read([line({ ...ODD, g: 50, kcal: 120, p: 5, c: 15, f: 4.4, label: { ...label, from: 'web' } })]);
  assert.match(other.components[0].source, /^estimated/);
});

test('a row is taken by id only if it was offered, and priced from the row', async () => {
  const rows = await loadKnownFoods({ catalogue: { brands: { a: { name: 'Arches', kind: 'fast-food', items: [{ name: 'Double Stack', brand: 'Arches', grams: 176, serve: '176 g', macros: { p: 26.2, c: 34.4, f: 25.9, kcal: 481 } }] } } }, products: [], recipes: [] });
  const it = line({ name: 'burger', g: 220, kcal: 240, p: 12, c: 22, f: 12, known: rows[0].id, n: 2 });
  assert.equal(read([it], {}, { known: knownIndex(rows) }).macros.kcal, 962);
  assert.notEqual(read([it], {}, { known: knownIndex(rows, []) }).macros.kcal, 962, 'an id nobody offered is not taken');
  const seen = (o) => read([line({ name: 'Double Stack', brand: 'Arches', by: 'eye', ...o })], {}, { photo: true, known: knownIndex(rows, []) }).macros.kcal;
  assert.equal(seen({ g: 220 }), 481, 'a photo names the brand; the menu gives the numbers, whatever the eye made of its weight');
  assert.equal(seen({ g: 88 }), 241, 'plainly half of one');
  assert.equal(seen({ g: 220, by: 'words' }), Math.round(481 * 220 / 176), 'unless he weighed it');
});

test('what the eye reads light is corrected, and a weight he gave never is', () => {
  const curry = { name: 'chicken curry with rice', find: 'Curry, chicken with rice', g: 400, kcal: 144, p: 7, c: 17, f: 5 };
  const eye = read([line({ ...curry, by: 'eye' })], {}, { photo: true });
  assert.equal(eye.components[0].grams, 420);
  assert.equal(read([line({ ...curry, by: 'words' })], {}, { photo: true }).components[0].grams, 400);
  assert.equal(read([line({ ...curry, by: 'eye' })]).components[0].grams, 400, 'no photo, no eye');
  const noted = (said) => read([line({ ...curry, by: 'eye' })], {}, { photo: true, said }).components[0].grams;
  assert.equal(noted('a big bowl of chicken curry'), 400, 'his amount already set the weight');
  assert.equal(noted('ate half'), 400);
  assert.equal(noted('butter chicken from the local'), 420, 'a name alone leaves the weighing to the eye');
  const beef = read([line({ name: 'beef steak, grilled', find: 'Beef, steak, grilled', g: 200, by: 'eye' })], {}, { photo: true });
  assert.equal(beef.components[0].grams, 200, 'only what was measured to read light');
});

test('he weighed the plate: the food adds up to it and the drink is left alone', () => {
  const r = read([
    line({ name: 'chicken curry with rice', find: 'Curry, chicken with rice', g: 300, by: 'eye' }),
    line({ name: 'naan bread', find: 'Bread, naan', g: 100, by: 'eye' }),
    line({ name: 'orange juice, glass', find: 'Juice, orange', g: 250, by: 'eye' }),
  ], { total: 600 }, { photo: true });
  assert.deepEqual(r.components.map((c) => c.grams), [450, 150, 250]);
  const part = read([line({ name: 'rump steak, grilled', find: 'Beef, steak, grilled', g: 200, by: 'words' }), line({ name: 'roast potato', find: 'Potato, roasted', g: 100, by: 'eye' })], { total: 500 }, { photo: true });
  assert.deepEqual(part.components.map((c) => c.grams), [200, 300], 'a weight he gave for one part is already right');
});

test('the total is the sum of its lines, to one decimal, so a small thing times six is right', () => {
  const r = read([line({ ...ODD, g: 1, kcal: 400, p: 60, c: 30, f: 4.4 }), line({ ...ODD, name: 'zorblat two', g: 3, kcal: 400, p: 60, c: 30, f: 4.4 })]);
  assert.equal(r.macros.p, 2.4);
  assert.equal(r.macros.p, +(r.components[0].macros.p + r.components[1].macros.p).toFixed(1));
  assert.equal(read([line({ ...ODD, g: 1, kcal: 400, p: 60, c: 30, f: 4.4 })]).macros.p, 0.6, 'a one-piece snack was saved as 1 g');
});

test('a question is asked only when its answer would matter', () => {
  const rice = line({ name: 'white rice, cooked', find: 'Rice, white, cooked', g: 400 });
  const ask = (swing) => read([rice], { question: 'Was there butter in it?', swing });
  assert.equal(ask(20).question, '');
  assert.equal(ask(20).confidence, 'high');
  assert.equal(ask(150).question, 'Was there butter in it?');
  assert.equal(ask(150).confidence, 'low');
});

test('the range is honest: wide by eye, narrow from a label', () => {
  const eye = read([line({ name: 'chicken curry with rice', find: 'Curry, chicken with rice', g: 400, low: 320, high: 500, by: 'eye' })], {}, { photo: true });
  const half = (r) => (r.range.high - r.range.low) / 2 / r.macros.kcal;
  assert.ok(eye.range.low < eye.macros.kcal && eye.range.high > eye.macros.kcal);
  assert.ok(half(eye) > 0.2, `±${half(eye)}`);
  const pack = read([line({ ...ODD, g: 40, low: 40, high: 40, by: 'label', label: { per: '100g', kj: 2000, p: 10, c: 50, f: 25 } })], {}, { photo: true });
  assert.ok(half(pack) < 0.02);
});

test('a glass of water is not a line of food; a no-sugar cola he had still is', () => {
  const r = read([
    line({ name: 'white rice, cooked', find: 'Rice, white, cooked' }),
    line({ name: 'Water, plain, chilled', find: 'Water, tap', g: 240, kcal: 0, p: 0, c: 0, f: 0 }),
    line({ name: 'cola, no sugar', find: 'Soft drink, cola flavour, intense sweetened or diet', g: 250, kcal: 0, p: 0, c: 0, f: 0 }),
  ]);
  assert.deepEqual(r.components.map((c) => c.name), ['white rice, cooked', 'cola, no sugar']);
});

test('a photo with no food says what to do instead of showing a number', () => {
  const r = readPlate({ name: 'A desk', items: [], question: 'I can see a desk and no food. Photograph the plate?' }, { photo: true });
  assert.equal(r.macros.kcal, 0);
  assert.equal(r.confidence, 'low');
  assert.match(r.question, /desk/);
  const lost = readPlate({ name: 'Photo not found', items: [], question: 'There is no file at /private/tmp/nova-food-scan/ab12/photo-1.jpg, so nothing was read.' }, { photo: true });
  assert.equal(lost.question, 'There is no file at the photo, so nothing was read.');
});

test('kinds of food come from the words', () => {
  assert.equal(foodKind('Curry, chicken with rice', 'butter chicken'), 'mixed');
  assert.equal(foodKind('Sandwich or roll, ham & cheese', 'toastie'), 'handheld');
  assert.equal(foodKind('Juice, orange', ''), 'drink');
  assert.equal(foodKind('Salad, greek', ''), 'plant');
  assert.equal(foodKind('Beef, steak, grilled', ''), 'meat');
});

test('eight crackers are not eight serves of a panel that never says how big a serve is', () => {
  const label = { per: 'serve', kcal: 140, p: 3, c: 20, f: 5.3 };
  const one = panelFigures(label, { g: 30, n: 8, own: { kcal: 460 } });
  assert.equal(one.macros.kcal, 140, 'it came to 1,120');
  assert.match(one.doubt, /not how much a serve is/, 'and he is asked, because it was worked out');
  assert.equal(panelFigures(label, { g: 60, n: 2, own: { kcal: 460 } }).macros.kcal, 280, 'two real serves stay two');
  assert.equal(panelFigures({ ...label, serveG: 30 }, { g: 60, n: 16 }).macros.kcal, 280, 'a stated serve settles it');
});

test('what stands in a glass is a drink; what only mentions one is food', () => {
  for (const n of ['full cream milk', 'glass of red wine', 'Coke Zero', 'flat white', 'protein shake', '375 ml lemonade', 'gin and tonic', 'coconut water']) assert.ok(isDrink(n), n);
  for (const n of ['mashed potato with milk and butter', 'beer battered fish', 'milk chocolate', 'watermelon', 'tea cake', 'tuna in spring water', 'red wine jus', 'smoothie bowl', 'hot chocolate pudding', 'rum and raisin ice cream', 'coconut milk', 'water crackers']) assert.ok(!isDrink(n), n);
  assert.ok(isDrink('VB', 'Beer, full strength'), 'the table name says what a brand cannot');
  assert.ok(!isDrink('choc', 'Milk chocolate'));
});

test('a plate that already adds up to his weight is left alone, milk and all', () => {
  const bowl = [line({ name: 'wheat biscuits', find: 'Breakfast cereal, whole wheat, biscuits', by: 'count', g: 45, low: 45, high: 45, kcal: 355, p: 12, c: 67, f: 1.3 }), line({ name: 'full cream milk', find: 'Milk, cow, fluid, regular fat', by: 'eye', g: 230, kcal: 64, p: 3.4, c: 4.8, f: 3.5 }), line({ name: 'banana', find: 'Banana, raw', by: 'eye', g: 100, kcal: 89, p: 1.1, c: 20, f: 0.3 })];
  const r = read(bowl, { total: 375 }, { photo: true, said: 'the bowl was 375 g' });
  assert.deepEqual(r.components.map((c) => c.grams), [45, 230, 100], 'it once became 605 g and twice the calories');
  // and when it does not add up, the milk is in the bowl, so it is on the scale
  const half = read(bowl, { total: 750 }, { photo: true, said: '750 g' });
  assert.deepEqual(half.components.map((c) => c.grams), [90, 460, 200]);
  const plate = read([line({ name: 'steak, grilled', find: 'Beef, steak, lean, grilled', by: 'eye', g: 200, kcal: 190, p: 30, c: 0, f: 7 }), line({ name: 'mashed potato with milk and butter', find: 'Potato, mashed, with milk and butter', by: 'eye', g: 300, kcal: 110, p: 2, c: 14, f: 5 })], { total: 500 }, { photo: true, said: '500 g' });
  assert.deepEqual(plate.components.map((c) => c.grams), [200, 300]);
});

test('a line with no amount is shown and asked about, never dropped in silence', () => {
  const r = read([line({ name: 'white rice, cooked', find: 'Rice, white, cooked', g: 150 }), line({ name: 'gravy', find: 'Gravy', g: null })]);
  assert.equal(r.components.length, 2);
  assert.equal(r.components[1].macros, null);
  assert.equal(r.components[1].unmatched, true);
  assert.equal(r.confidence, 'low');
  assert.match(r.question, /How much gravy was there\? The total leaves it out/);
  assert.doesNotMatch(r.sourceNote, /All 2 parts checked/);
  assert.ok(!('noWeight' in r.components[1]), 'a working mark stays out of the reply');
});

test('a hole in the reply is not a crash', () => {
  assert.equal(read([null, 'rice', line({ name: 'white rice, cooked', find: 'Rice, white, cooked' })]).components.length, 1);
});
