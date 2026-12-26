// The day's dress on the phone (src/dressView.js, mockup 151 v2). Every date
// is injected; nothing reads a clock. Run: node --test src/dressView.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heldDress, sheetFor, dressModel, dressPhase, chimeDue } from './dressView.js';
import { EXAMPLE_LOOKS } from './dress/spec.js';

const X = EXAMPLE_LOOKS.christmas;
const at = (y, m, d, h = 9, min = 23) => new Date(y, m - 1, d, h, min);
const held = (over = {}) => ({ date: '2027-12-25', stance: { eased: true }, dress: { look: X, credit: 'Dressed for Christmas, by Nova', takenDown: false, date: '2027-12-25' }, tomorrow: { date: '2027-12-26', hello: null, dress: null }, ...over });

test('heldDress: today\'s copy, tomorrow\'s rolled over, the night after until 05:00, and nothing else', () => {
  assert.equal(heldDress(held(), '2027-12-25', at(2027, 12, 25)).look.id, 'christmas');
  // an older server: no dress field at all
  assert.equal(heldDress({ date: '2027-12-25', stance: {} }, '2027-12-25', at(2027, 12, 25)), null);
  // the copy held from Christmas Eve, opened on Christmas morning with no network
  const eve = { date: '2027-12-24', dress: null, tomorrow: { date: '2027-12-25', dress: held().dress } };
  assert.equal(heldDress(eve, '2027-12-25', at(2027, 12, 25, 7)).look.id, 'christmas');
  // the night after: yesterday's copy keeps its dress until 05:00
  assert.equal(heldDress(held(), '2027-12-26', at(2027, 12, 26, 4, 59)).date, '2027-12-25');
  assert.equal(heldDress(held(), '2027-12-26', at(2027, 12, 26, 5, 0)), null);
  // a copy two days old is nothing
  assert.equal(heldDress(held(), '2027-12-27', at(2027, 12, 27, 2)), null);
  // the server's copy after midnight names yesterday's dress; at 05:00 it is down
  const tail = held({ date: '2027-12-26', dress: { ...held().dress } });
  assert.equal(heldDress(tail, '2027-12-26', at(2027, 12, 26, 1)).date, '2027-12-25');
  assert.equal(heldDress(tail, '2027-12-26', at(2027, 12, 26, 6)), null);
  // a look the kit refuses never reaches the screen
  assert.equal(heldDress(held({ dress: { ...held().dress, look: { ...X, backdrop: 'snow' } } }), '2027-12-25', at(2027, 12, 25)), null);
});

test('sheetFor: frame E\'s words for Christmas, the decorations actually in the look', () => {
  const s = sheetFor(X, 'Dressed for Christmas, by Nova');
  assert.equal(s.title, 'Dressed for Christmas');
  assert.equal(s.lead, 'I put the lights up while you were asleep. They come down by themselves at 5 am tomorrow.');
  assert.deepEqual(s.items.map((i) => [i.label, i.sub]), [
    ['A string of coloured lights', 'Across the top of every page'],
    ['A wreath on my button', 'With a gold star'],
    ['Tinsel, a bow and holly', 'On the cards'],
    ['A garland on the tab bar', null],
    ['A summer night sky', 'With the Southern Cross'],
  ]);
  const b = sheetFor(EXAMPLE_LOOKS.birthday, 'For your birthday, by Nova', { nightAfter: true });
  assert.equal(b.title, 'For your birthday');
  assert.equal(b.lead, 'I put the bunting up while you were asleep. They come down by themselves at 5 am.');
  assert.equal(b.items[0].label, 'Bunting across the top');
  for (const s2 of [s, b, sheetFor(EXAMPLE_LOOKS['new-year'], null)]) {
    for (const t of [s2.title, s2.lead, ...s2.items.flatMap((i) => [i.label, i.sub || ''])]) {
      assert.doesNotMatch(t, /[–—]/, 'no dashes');
      assert.doesNotMatch(t, /\bI will\b|\bI'll\b/, 'no promise');
    }
  }
});

test('dressModel: his take-down and Undo this session; the receipt only where he took it down', () => {
  const m = dressModel({ held: held(), today: '2027-12-25', now: at(2027, 12, 25) });
  assert.equal(m.credit, 'Dressed for Christmas, by Nova');
  assert.equal(m.takenDown, false);
  assert.equal(m.takenHere, false);
  const down = dressModel({ held: held(), today: '2027-12-25', now: at(2027, 12, 25), local: { downDate: '2027-12-25' } });
  assert.equal(down.takenDown, true);
  assert.equal(down.takenHere, true);
  const up = dressModel({ held: held(), today: '2027-12-25', now: at(2027, 12, 25), local: { downDate: '2027-12-25', upDate: '2027-12-25' } });
  assert.equal(up.takenDown, false);
  assert.equal(up.takenHere, false);
  // taken down on another device: down here too, and no receipt
  const elsewhere = dressModel({ held: held({ dress: { ...held().dress, takenDown: true } }), today: '2027-12-25', now: at(2027, 12, 25) });
  assert.equal(elsewhere.takenDown, true);
  assert.equal(elsewhere.takenHere, false);
  assert.equal(dressModel({ held: null, today: '2027-12-25' }), null);
});

test('dressPhase: off, arriving, up, coming down', () => {
  const m = dressModel({ held: held(), today: '2027-12-25', now: at(2027, 12, 25) });
  assert.equal(dressPhase({ model: null }), 'off');
  assert.equal(dressPhase({ model: m }), 'up');
  assert.equal(dressPhase({ model: m, arriving: true }), 'arriving');
  assert.equal(dressPhase({ model: { ...m, takenDown: true }, comingDown: true }), 'coming-down');
  assert.equal(dressPhase({ model: { ...m, takenDown: true } }), 'off');
});

test('chimeDue: once a day per look on this device', () => {
  assert.equal(chimeDue(null, '2027-12-25', 'christmas'), true);
  assert.equal(chimeDue({ date: '2027-12-25', id: 'christmas' }, '2027-12-25', 'christmas'), false);
  assert.equal(chimeDue({ date: '2027-12-24', id: 'christmas' }, '2027-12-25', 'christmas'), true);
  assert.equal(chimeDue(null, '2027-12-25', null), false);
});
