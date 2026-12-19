// EVERY LINE ON YOUR LIST (mockup 142, his yes 19 Dec 2026). His words: "not
// knowing if the ingredients have all been added, not being in the correct
// quantities, doubled up with other recipes having the same ingredient", and
// "this should also work without internet". These pin the pieces that answer
// him: the amount reader, the aisle guess, one row per food, the add planned
// on the phone and its receipt, the Outbox that holds a shopping write the Mac
// could not take, the rows drawn while it waits, and the server keeping the
// phone's ids so a retried send adds nothing twice.
// NOVA_DATA_DIR and CLAUDE_BIN are set BEFORE any import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'nova-shop-rc-'));
process.env.NOVA_DATA_DIR = path.join(dir, 'data');
const stub = path.join(dir, 'claude');
writeFileSync(stub, '#!/bin/sh\necho "no model in this test" >&2\nexit 1\n');
chmodSync(stub, 0o755);
process.env.CLAUDE_BIN = stub;
const vault = path.join(dir, 'vault');
mkdirSync(path.join(vault, 'Wiki/Health'), { recursive: true });

const { splitAmount, repairSplit, unclearAmount } = await import('../../src/shopAmount.js');
const { guessCategory } = await import('../../src/shopAisle.js');
const { foodRows, packsFor, labelPack } = await import('../../src/shopFood.js');
const { planAdd, receiptView } = await import('../../src/shopReceipt.js');
const { drainItems, makeOutboxItem } = await import('../../src/outbox.js');
const { shoppingWithQueued } = await import('../../src/outboxOverlay.js');
const { waitingFeed } = await import('../../src/shopModel.js');
const { startAddItems, getAddItemsJob, loadShoppingList } = await import('../lib/shoppingList.js');

let seq = 0;
const ids = () => `t${String(++seq).padStart(6, '0')}`;
// a figure and its unit are held together by a no-break space, so a narrow
// screen never leaves "kg" alone on the next line
const sp = (s) => String(s ?? '').replace(/\u00a0/g, ' ');

/* ---------------------------------------------------------- amounts -- */

test('an amount is read whole, as he wrote it; only a spelled-out unit is shortened', () => {
  assert.deepEqual(splitAmount('1kg chicken breast'), { amount: '1kg', name: 'chicken breast' });
  assert.deepEqual(splitAmount('50 grams spinach'), { amount: '50 g', name: 'spinach' });
  assert.deepEqual(splitAmount('2 tablespoons olive oil'), { amount: '2 tbsp', name: 'olive oil' });
  // the old reader cut a unit's letters off the next word
  assert.deepEqual(splitAmount('2 garlic cloves'), { amount: '2', name: 'garlic cloves' });
  assert.deepEqual(splitAmount('1 large white onion, finely diced'), { amount: '1', name: 'large white onion, finely diced' });
  assert.deepEqual(splitAmount('2 candy canes, crushed'), { amount: '2', name: 'candy canes, crushed' });
  assert.deepEqual(splitAmount('2 lbs minced chicken'), { amount: '2 lbs', name: 'minced chicken' });
  assert.deepEqual(splitAmount('1½ tsp salt'), { amount: '1½ tsp', name: 'salt' });
  assert.deepEqual(splitAmount('4-5 ice cubes'), { amount: '4-5', name: 'ice cubes' });
  assert.deepEqual(splitAmount('Pinch of salt'), { amount: '1 pinch', name: 'salt' });
  assert.deepEqual(splitAmount("100's & 1000's (sprinkles), to top"), { amount: null, name: "100's & 1000's (sprinkles), to top" });
  assert.deepEqual(splitAmount('500g'), { amount: null, name: '500g' }, 'a bare amount is the thing itself');
});

test('the lines the old reader broke are mended from the recipe they came from', () => {
  const recipe = ['50 grams spinach', '30 grams capsicum', '30 low fat cheese', 'Tsp paprika', '4 eggs'];
  assert.deepEqual(repairSplit({ name: 'rams spinach', amount: '50 g' }, recipe), { amount: '50 g', name: 'spinach' });
  assert.deepEqual(repairSplit({ name: 'ow fat cheese', amount: '30 l' }, recipe), { amount: '30', name: 'low fat cheese' });
  assert.deepEqual(repairSplit({ name: 'Tsp paprika', amount: null }, recipe), { amount: '1 tsp', name: 'paprika' });
  assert.equal(repairSplit({ name: 'eggs', amount: '4' }, recipe), null, 'a line read right is left alone');
});

test('a count with no unit is asked about only where it cannot be a count', () => {
  assert.equal(unclearAmount({ name: 'low fat cheese', amount: '30' })?.say, '30 of what?');
  assert.equal(unclearAmount({ name: 'Weetbix', amount: '12' }), null, 'Weet-Bix are counted');
  assert.equal(unclearAmount({ name: 'eggs', amount: '4' }), null);
  assert.equal(unclearAmount({ name: 'spinach', amount: '50 g' }), null);
});

/* ------------------------------------------------------------ aisles -- */

test('the aisle: a phrase decides before its last word does', () => {
  const cat = (n) => guessCategory(n).category;
  assert.equal(cat('Italian herbs'), 'Pantry & Seasonings');
  assert.equal(cat('chilli flakes'), 'Pantry & Seasonings');
  assert.equal(cat('salt and pepper'), 'Pantry & Seasonings');
  assert.equal(cat('pepper'), 'Pantry & Seasonings');
  assert.equal(cat('red pepper'), 'Produce');
  assert.equal(cat('Coles frozen mixed veg'), 'Frozen');
  assert.equal(cat('extra lean beef mince'), 'Meat & Protein');
});

/* ----------------------------------------------------- one row a food -- */

test('the same food from two recipes is one row, whatever brand each names', () => {
  const rows = foodRows([
    { id: 'a', name: 'Dovers beef mince', amount: '2 kg', source: 'Beef mince boy-kibble', checked: false },
    { id: 'b', name: 'extra lean beef mince', amount: '750 g', source: 'Cheesy Pizza Bowls', checked: false },
    { id: 'c', name: 'salami', amount: '60 g', source: 'Cheesy Pizza Bowls', checked: false },
  ]);
  const mince = rows.find((r) => r.items.length === 2);
  assert.ok(mince, 'the two mince lines share a row');
  assert.equal(mince.merged, true);
  assert.equal(rows.length, 2);
});

test('his label says how many packs: 2.75 kg is 3 of the 1 kg, 250 g spare', () => {
  const label = { name: 'Woolworths Lean Beef Mince', ...labelPack('Woolworths Lean Beef Mince 1kg') };
  assert.equal(label.pack, '1 kg');
  const p = packsFor({ fam: 'g', q: 2750 }, label);
  assert.equal(p.count, 3);
  assert.match(p.text, /^3 × Woolworths Lean Beef Mince 1 kg$/);
});

/* ------------------------------------------------- the add, planned -- */

const LIST = [
  { id: 'm1', name: 'extra lean beef mince', amount: '750 g', source: 'Cheesy Pizza Bowls', category: 'Meat & Protein', checked: false, qty: 1 },
  { id: 'p1', name: 'paprika', amount: '1 tsp', source: 'High Protein Baked Omelette', category: 'Pantry & Seasonings', checked: false, qty: 1 },
];
const BOY = ['450 g jasmine rice', '2 kg Dovers beef mince', '1.2 kg Coles frozen mixed veg', 'paprika', 'garlic powder', 'onion powder', 'chilli flakes', 'salt and pepper', 'Italian herbs'];

test('the add is planned line by line: every line, its amount, its aisle, the food it joins', () => {
  const plan = planAdd({ lines: BOY, source: 'Beef mince boy-kibble', items: LIST, newId: ids });
  assert.equal(plan.items.length, 9, 'every line is accounted for');
  assert.ok(plan.items.every((i) => /^t\d{6}$/.test(i.id)), 'each item carries the id the phone gave it');
  const mince = plan.rows.find((r) => r.name === 'Dovers beef mince');
  assert.equal(mince.kind, 'join');
  assert.equal(mince.join.total, '2.75\u00a0kg', 'the total never wraps from its unit');
  assert.equal(plan.rows.find((r) => r.name === 'jasmine rice').aisle, 'Pantry');
  assert.equal(plan.rows.find((r) => r.name === 'Coles frozen mixed veg').aisle, 'Frozen');
});

test('the receipt says it as mockup 142 frame 4 does', () => {
  const plan = planAdd({ lines: BOY, source: 'Beef mince boy-kibble', items: LIST, newId: ids });
  const v = receiptView({ plan, stage: 'vault' });
  assert.equal(v.count, 9);
  assert.equal(v.of, 9);
  assert.deepEqual(v.steps.map((s) => s.done), [true, true, true]);
  assert.equal(v.note, null);
  assert.deepEqual(v.rows.map((r) => r.text || r.label), ['450 g jasmine rice', '2 kg Dovers beef mince', '1.2 kg Coles frozen mixed veg', '6 seasonings']);
  assert.equal(sp(v.rows[1].why), 'Joins the 750 g for Cheesy Pizza Bowls: beef mince, 2.75 kg');
  assert.equal(v.rows[3].why, 'One of each, since the recipe gives no amounts. Paprika joins the omelette’s.');
  const open = receiptView({ plan, stage: 'vault', expanded: true });
  assert.equal(open.rows.length, 9, 'Show opens every line');
});

test('with no signal the receipt says the list has them, and what it waits for', () => {
  const lines = ['750 g extra lean beef mince', '1.2 kg Spud Lite potatoes', '250 g shredded mozzarella (light)', '200 g cottage cheese', '100 g pizza sauce', '100 g mushrooms', '100 g red onion', '60 g salami', '1 tbsp olive oil', '2 g salt', '3 g pepper'];
  const list = [{ id: 'd1', name: 'Dovers beef mince', amount: '2 kg', source: 'Beef mince boy-kibble', category: 'Meat & Protein', checked: false, qty: 1 }];
  const plan = planAdd({ lines, source: 'Cheesy Pizza Bowls', items: list, newId: ids });
  const v = receiptView({ plan, stage: 'list', offline: true });
  assert.equal(v.count, 11);
  assert.equal(v.half, true);
  assert.equal(v.steps[2].done, false);
  assert.equal(v.steps[2].wait, 'when your Mac is back');
  assert.equal(v.note, 'No signal. Your list has all 11 now, sorted and joined on this phone, so you can shop from it.');
  assert.equal(sp(v.rows[0].why), 'Joins the 2 kg for Beef mince boy-kibble: beef mince, 2.75 kg', 'the join is never hidden');
  const more = v.rows.at(-1);
  assert.equal(more.label, '7 more');
  assert.equal(more.why, 'Pizza sauce, mushrooms, red onion, salami, olive oil, salt, pepper');
  const held = receiptView({ plan, stage: 'list', error: 'Your vault file is still downloading from iCloud' });
  assert.equal(held.steps[2].wait, 'when your Mac can write it');
  assert.match(held.note, /^Your vault file is still downloading from iCloud\. Your list has all 11 now/);
});

test('a line with no unit is its own row in the receipt, in gold, never folded away', () => {
  const plan = planAdd({ lines: ['50 grams spinach', '30 low fat cheese', '4 eggs'], source: 'High Protein Baked Omelette', items: [], newId: ids });
  const v = receiptView({ plan, stage: 'vault' });
  const cheese = v.rows.find((r) => r.kind === 'need');
  assert.equal(cheese.need, '30 of what?');
  assert.equal(v.count, 3);
});

/* ------------------------------------------------------ the Outbox -- */

const http = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

test('a shopping write the Mac answered but could not take is held, in order, and other kinds go on', async () => {
  const add = makeOutboxItem('shopping', 'rice +8', { planned: true, items: [{ id: 'x1', name: 'rice' }] }, null, { silent: true });
  const tick = makeOutboxItem('shopTick', 'rice', { ids: ['x1'], checked: true });
  const food = makeOutboxItem('food', 'apple', { name: 'apple' });
  const sent = [];
  const held = [];
  const failed = [];
  const SHOP = new Set(['shopping', 'shopTick', 'shopRemove', 'shopQty']);
  const r = await drainItems([add, tick, food], {
    shopping: async () => { throw http(503); },
    shopTick: async () => { sent.push('tick'); },
    food: async () => { sent.push('food'); },
  }, {
    send: (_k, run) => run(),
    onSent: (i) => sent.push(`sent:${i.kind}`),
    onFailed: (i) => failed.push(i.kind),
    hold: (i, e) => SHOP.has(i.kind) && !(e.status >= 400 && e.status < 500),
    onHeld: (i) => held.push(i.kind),
    family: (k) => (SHOP.has(k) ? 'shop' : k),
  });
  assert.deepEqual(held, ['shopping']);
  assert.ok(!sent.includes('tick'), 'the tick never overtakes its line');
  assert.ok(sent.includes('food'), 'a meal log is not held up by the list');
  assert.deepEqual(failed, []);
  assert.equal(r.held, true);
  assert.equal(add.silent, true, 'the receipt says it landed, so no synced toast');
});

test('a 4xx is the Mac refusing it: that one fails, nothing is held', async () => {
  const add = makeOutboxItem('shopping', 'x', { planned: true, items: [] });
  const failed = [];
  const r = await drainItems([add], { shopping: async () => { throw http(400); } }, {
    send: (_k, run) => run(), onSent: () => {}, onFailed: (i) => failed.push(i.kind),
    hold: (i, e) => !(e.status >= 400 && e.status < 500), onHeld: () => {},
  });
  assert.deepEqual(failed, ['shopping']);
  assert.deepEqual(r, { sent: 0, stopped: false });
});

/* ------------------------------------------- the list while it waits -- */

const queued = (kind, payload) => ({ ...makeOutboxItem(kind, kind, payload), status: 'queued' });

test('a planned add goes straight into its aisles with its own ids, tickable, and never twice', () => {
  const list = { items: [{ id: 'm1', name: 'extra lean beef mince', amount: '750 g', category: 'Meat & Protein', source: 'Cheesy Pizza Bowls', checked: false, qty: 1 }] };
  const add = queued('shopping', { planned: true, items: [
    { id: 'n1', name: 'Dovers beef mince', amount: '2 kg', source: 'Beef mince boy-kibble', category: 'Meat & Protein' },
    { id: 'n2', name: 'zxqv paste', amount: null, source: 'Beef mince boy-kibble', plannedCategory: 'Household & Other' },
  ] });
  const out = shoppingWithQueued(list, [add]);
  const n1 = out.items.find((i) => i.id === 'n1');
  assert.equal(n1.category, 'Meat & Protein');
  assert.equal(n1.queued, true);
  assert.ok(!n1.pending, 'nothing spins: it is in its aisle');
  assert.equal(n1.amount, '2 kg');
  // the Mac has filed n1: it is drawn once
  const filed = { items: [...list.items, { ...n1, queued: undefined }] };
  const again = shoppingWithQueued(filed, [add]);
  assert.equal(again.items.filter((i) => i.id === 'n1').length, 1);
});

test('a line taken off with no Mac leaves now, and its Undo puts it back where it stood', () => {
  const list = { items: [
    { id: 'a', name: 'rice', category: 'Pantry & Seasonings', checked: false, qty: 1 },
    { id: 'b', name: 'milk', category: 'Dairy & Eggs', checked: false, qty: 1 },
    { id: 'c', name: 'eggs', category: 'Dairy & Eggs', checked: false, qty: 1 },
  ] };
  const rm = queued('shopRemove', { ids: ['b'] });
  const tick = queued('shopTick', { ids: ['c'], checked: true });
  const qty = queued('shopQty', { id: 'a', qty: 3 });
  const waiting = shoppingWithQueued(list, [rm, tick, qty]);
  assert.deepEqual(waiting.items.map((i) => i.id), ['a', 'c']);
  assert.equal(waiting.items[0].qty, 3);
  assert.equal(waiting.items[1].checked, true);
  // every waiting write taken back: the rows are as the Mac last sent them
  const back = shoppingWithQueued(waiting, []);
  assert.deepEqual(back.items.map((i) => [i.id, i.checked, i.qty]), [['a', false, 1], ['b', false, 1], ['c', false, 1]]);
  assert.equal(back._gone, undefined);
});

test('the line at the top says what is waiting, only while it is waiting', () => {
  const add = queued('shopping', { planned: true, items: Array.from({ length: 11 }, (_, k) => ({ id: `q${k}`, name: `line ${k}`, source: 'Cheesy Pizza Bowls' })) });
  assert.equal(waitingFeed([add], { offline: false }), null, 'online it empties in a beat: nothing to say');
  const f = waitingFeed([add], { offline: true });
  assert.equal(f.head, '11 lines from Cheesy Pizza Bowls are on this phone');
  assert.equal(f.text, 'Your Mac files them, and anything you tick, when it’s back. Shop from the list as it is.');
  // held, not offline: the cause first, and one tick is "it"
  const tick = queued('shopTick', { ids: ['a1'], checked: true });
  const h = waitingFeed([tick], { error: "A vault file is stored only in iCloud and couldn't be downloaded to the Mac" });
  assert.equal(h.head, '1 tick is on this phone');
  assert.equal(h.text, "A vault file is stored only in iCloud and couldn't be downloaded to the Mac. It stays on this phone and files when your Mac can write it. Shop from the list as it is.");
  assert.ok(waitingFeed([add, tick], { error: 'x' }).text.startsWith('x. They stay on this phone and file when your Mac can write them.'));
});

/* ------------------------------------------------- the Mac's half -- */

const settle = async (id) => { for (let i = 0; i < 150; i++) { const j = getAddItemsJob(id); if (j.status !== 'running') return j; await new Promise((r) => setTimeout(r, 20)); } throw new Error('job never settled'); };

test('the Mac keeps the phone’s ids, so a send that is retried adds nothing twice', async () => {
  const planned = [
    { id: 'pl000001', name: 'jasmine rice', amount: '450 g', source: 'Beef mince boy-kibble', category: 'Pantry & Seasonings', qty: 1 },
    { id: 'pl000002', name: 'spinach', amount: '50 g', source: 'High Protein Baked Omelette', category: 'Produce', qty: 1 },
  ];
  const first = await settle(startAddItems(vault, planned));
  assert.equal(first.status, 'ready', first.error || '');
  assert.deepEqual(first.added.map((i) => i.id), ['pl000001', 'pl000002']);
  const retry = await settle(startAddItems(vault, planned));
  assert.equal(retry.status, 'ready', retry.error || '');
  assert.equal(retry.added.length, 0, 'the retry added nothing');
  const { items } = await loadShoppingList(vault);
  assert.equal(items.filter((i) => i.id === 'pl000001').length, 1);
  const spinach = items.find((i) => i.id === 'pl000002');
  assert.equal(spinach.amount, '50 g');
  assert.equal(spinach.category, 'Produce');
});

test('the lines the old reader broke are mended from their recipe, and Undo puts each back exactly', async () => {
  const { mendItems, unmendItems, restoreItems } = await import('../lib/shoppingList.js');
  await restoreItems(vault, [
    { id: 'br000001', name: 'rams spinach', amount: '50 g', source: 'High Protein Baked Omelette', category: 'Produce', qty: 1 },
    { id: 'br000002', name: 'ow fat cheese', amount: '30 l', source: 'High Protein Baked Omelette', category: 'Dairy & Eggs', qty: 1 },
    { id: 'br000003', name: 'Tsp paprika', amount: null, source: 'High Protein Baked Omelette', category: 'Household & Other', qty: 1 },
    { id: 'br000004', name: 'eggs', amount: '4', source: 'High Protein Baked Omelette', category: 'Dairy & Eggs', qty: 1 },
  ]);
  const recipes = [{ name: 'High Protein Baked Omelette', ingredients: [{ name: '4 eggs' }, { name: '50 grams spinach' }, { name: '30 low fat cheese' }, { name: 'Tsp paprika' }] }];
  const dry = await mendItems(vault, recipes, { dryRun: true });
  assert.deepEqual(dry.map((f) => f.id).sort(), ['br000001', 'br000002', 'br000003']);
  const before = (await loadShoppingList(vault)).items;
  const fixes = await mendItems(vault, recipes);
  const by = Object.fromEntries((await loadShoppingList(vault)).items.map((i) => [i.id, i]));
  assert.equal(by.br000001.name, 'spinach');
  assert.equal(by.br000002.name, 'low fat cheese');
  assert.equal(by.br000002.amount, '30');
  assert.equal(by.br000003.name, 'paprika');
  assert.equal(by.br000003.amount, '1 tsp');
  assert.equal(by.br000003.category, 'Pantry & Seasonings', 'the catch-all aisle is placed once the name is whole');
  assert.equal(by.br000004.name, 'eggs', 'a line read right is untouched');
  assert.deepEqual(await mendItems(vault, recipes, { dryRun: true }), [], 'a second run finds nothing');
  assert.equal(await unmendItems(vault, fixes.map((f) => ({ id: f.id, ...f.before }))), 3);
  const after = (await loadShoppingList(vault)).items.filter((i) => i.id.startsWith('br'));
  assert.deepEqual(after.map((i) => [i.id, i.name, i.amount, i.category]), before.filter((i) => i.id.startsWith('br')).map((i) => [i.id, i.name, i.amount, i.category]));
});

// 10 Dec, 21:25: three meal ticks while iCloud refused the vault read, each
// answered 400 and dropped by the phone as bad input. chmod 000 plays iCloud.
test('a list the Mac cannot read is unknown, never empty: every write says why, as a 503 the phone keeps', { skip: process.getuid?.() === 0 ? 'root can read a chmod 000 file' : false }, async () => {
  const { writeStatus } = await import('../lib/requestErrors.js');
  const { toggleItem, setItemQty, removeItemsReturning, _resetForTests } = await import('../lib/shoppingList.js');
  const file = path.join(vault, 'Wiki/Health/Shopping List.md');
  _resetForTests(); // the server has just restarted: nothing cached
  chmodSync(file, 0o000);
  const caught = [];
  try {
    for (const run of [() => toggleItem(vault, 'pl000001', true), () => setItemQty(vault, 'pl000001', 2), () => removeItemsReturning(vault, ['pl000001']), () => loadShoppingList(vault)]) {
      caught.push(await run().then(() => null, (e) => e));
    }
  } finally {
    chmodSync(file, 0o644);
  }
  for (const e of caught) {
    assert.ok(e, 'a refused read is never handed back as an empty list');
    assert.notEqual(e.message, 'item not found');
    assert.equal(writeStatus(e), 503, e.message);
  }
  // the refusal as the log printed it, and the unreadable guard's own words
  assert.equal(writeStatus(Object.assign(new Error('Unknown system error -11: Unknown system error -11, read'), { errno: -11, syscall: 'read' })), 503);
  assert.equal(writeStatus(new Error('Wiki/Health/Shopping List.md could not be read (EDEADLK), so it is not being written over')), 503);
  // a real refusal is still one
  assert.equal(writeStatus(new Error('item not found')), 400);
  assert.equal(writeStatus(Object.assign(new Error('gone'), { status: 404 })), 404);
  // once it reads again, the same tick goes in and nothing was lost
  const items = await toggleItem(vault, 'pl000001', true);
  assert.equal(items.find((i) => i.id === 'pl000001').checked, true);
  assert.ok(items.some((i) => i.id === 'pl000002'));
});
