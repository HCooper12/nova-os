// The hello the phone holds (src/helloHeld.js): said at once, only when it
// is today's, has words for this arrival, is unsaid and still fresh.
//
//   node --test src/helloHeld.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { helloToSay, heldForDay, keepHeld, easedToday, noteSaid, helloStale, landingsToSend, heldVerdict } from './helloHeld.js';

const at = (iso, hh = 7, mm = 30) => { const d = new Date(`${iso}T00:00:00`); d.setHours(hh, mm); return d.getTime(); };
const endOf = (iso) => new Date(`${iso}T23:59:59.999`).toISOString();

const slice = (over = {}) => ({
  date: '2027-01-01',
  stance: { eased: false, kind: 'ordinary', label: null, pushedAnyway: false, askedEase: false, tail: false },
  hello: { id: 'h:2027-01-01:1', first: 'Morning words.', back: 'Back words.', said: [], validUntil: endOf('2027-01-01') },
  tomorrow: { date: '2027-01-02', hello: { id: 'h:2027-01-02:1', first: 'Tomorrow first.', back: null, validUntil: endOf('2027-01-02') } },
  ...over,
});

test('today\'s first hello is said on a new day, the back one on a return', () => {
  const now = at('2027-01-01');
  assert.deepEqual(helloToSay({ held: slice(), today: '2027-01-01', gap: 'new-day', now }).hello,
    { helloId: 'h:2027-01-01:1:first', text: 'Morning words.', variant: 'first', validUntil: endOf('2027-01-01') });
  // the first version is the first time the day's hello is said, whichever
  // arrival that is: a return with the first still unsaid hears the first
  assert.equal(helloToSay({ held: slice(), today: '2027-01-01', gap: 'return', now }).hello.helloId, 'h:2027-01-01:1:first');
  // once the first is said, on the server's word or on this device, a return hears the back version
  const saidOnServer = slice({ hello: { ...slice().hello, said: ['first'] } });
  assert.equal(helloToSay({ held: saidOnServer, today: '2027-01-01', gap: 'return', now }).hello.helloId, 'h:2027-01-01:1:back');
  assert.equal(helloToSay({ held: slice(), today: '2027-01-01', gap: 'return', saidHere: { date: '2027-01-01', said: ['first'] }, now }).hello.helloId, 'h:2027-01-01:1:back');
  // and a new day whose first is already said says nothing from the copy
  assert.equal(helloToSay({ held: saidOnServer, today: '2027-01-01', gap: 'new-day', now }).reason, 'said-by-server');
});

test('a null slice says nothing', () => {
  assert.deepEqual(helloToSay({ held: null, today: '2027-01-01', gap: 'new-day', now: at('2027-01-01') }), { hello: null, reason: 'no-slice' });
});

test('a copy for another day says nothing', () => {
  const r = helloToSay({ held: slice(), today: '2027-01-05', gap: 'new-day', now: at('2027-01-05') });
  assert.equal(r.hello, null);
  assert.equal(r.reason, 'wrong-date');
});

test('yesterday\'s copy rolls over: tomorrow\'s hello is today\'s, nothing said yet', () => {
  const held = slice({ hello: { ...slice().hello, said: ['first'] } });
  const r = helloToSay({ held, today: '2027-01-02', gap: 'new-day', now: at('2027-01-02') });
  assert.equal(r.hello.helloId, 'h:2027-01-02:1:first');
  assert.equal(r.hello.text, 'Tomorrow first.');
  assert.deepEqual(heldForDay(held, '2027-01-02').said, []);
});

test('a variant the server already marked said is not said again', () => {
  const held = slice({ hello: { ...slice().hello, said: ['first'] } });
  assert.equal(helloToSay({ held, today: '2027-01-01', gap: 'new-day', now: at('2027-01-01') }).reason, 'said-by-server');
  assert.ok(helloToSay({ held, today: '2027-01-01', gap: 'return', now: at('2027-01-01') }).hello, 'the back one is still unsaid');
});

test('a variant this device already said today is not said again', () => {
  const saidHere = { date: '2027-01-01', said: ['first'] };
  assert.equal(helloToSay({ held: slice(), today: '2027-01-01', gap: 'new-day', saidHere, now: at('2027-01-01') }).reason, 'said-here');
  // yesterday's record does not count today
  const old = { date: '2026-12-31', said: ['first'] };
  assert.ok(helloToSay({ held: slice(), today: '2027-01-01', gap: 'new-day', saidHere: old, now: at('2027-01-01') }).hello);
});

test('an expired hello is not said', () => {
  const held = slice({ hello: { ...slice().hello, validUntil: new Date(at('2027-01-01', 7, 0)).toISOString() } });
  assert.equal(helloToSay({ held, today: '2027-01-01', gap: 'new-day', now: at('2027-01-01', 7, 1) }).reason, 'expired');
  const none = slice({ hello: { ...slice().hello, validUntil: undefined } });
  assert.equal(helloToSay({ held: none, today: '2027-01-01', gap: 'new-day', now: at('2027-01-01') }).reason, 'no-expiry');
});

test('a null back says nothing on a return; an ordinary day says nothing', () => {
  const r = helloToSay({ held: slice(), today: '2027-01-02', gap: 'return', saidHere: { date: '2027-01-02', said: ['first'] }, now: at('2027-01-02') });
  assert.equal(r.reason, 'no-words');
  assert.equal(helloToSay({ held: slice({ hello: null }), today: '2027-01-01', gap: 'new-day', now: at('2027-01-01') }).reason, 'ordinary-day');
});

test('a null slice from the server keeps the copy held', () => {
  const held = slice();
  assert.equal(keepHeld(held, null), held);
  const next = slice({ date: '2027-01-02' });
  assert.equal(keepHeld(held, next), next);
  assert.equal(keepHeld(null, null), null);
});

test('eased only by today\'s own stance', () => {
  const held = slice({ stance: { ...slice().stance, eased: true } });
  assert.equal(easedToday(held, '2027-01-01'), true);
  assert.equal(easedToday(held, '2027-01-02'), false, 'a rolled-over day has no stance');
  assert.equal(easedToday(slice(), '2027-01-01'), false);
  assert.equal(easedToday(null, '2027-01-01'), false);
});

test('the said record grows within a day and restarts on the next', () => {
  assert.deepEqual(noteSaid(null, '2027-01-01', 'first'), { date: '2027-01-01', said: ['first'] });
  assert.deepEqual(noteSaid({ date: '2027-01-01', said: ['first'] }, '2027-01-01', 'back'), { date: '2027-01-01', said: ['first', 'back'] });
  assert.deepEqual(noteSaid({ date: '2026-12-31', said: ['first'] }, '2027-01-01', 'first'), { date: '2027-01-01', said: ['first'] });
});

test('stale only with a validUntil in the past; none (an older server) is never stale', () => {
  const now = at('2027-01-01', 9);
  assert.equal(helloStale(new Date(now - 1000).toISOString(), now), true);
  assert.equal(helloStale(new Date(now + 1000).toISOString(), now), false);
  assert.equal(helloStale(undefined, now), false);
  assert.equal(helloStale('nonsense', now), false);
});

test('only today\'s kept landings are sent', () => {
  const now = at('2027-01-01', 9);
  const today = { helloId: 'h:2027-01-01:1:first', at: new Date(at('2027-01-01', 7)).toISOString() };
  const yesterday = { helloId: 'h:2026-12-31:1:first', at: new Date(at('2026-12-31', 7)).toISOString() };
  assert.deepEqual(landingsToSend([today, yesterday, null, { at: today.at }], now), [today]);
  assert.deepEqual(landingsToSend(null, now), []);
});

test('the Mac in reach is asked first: said elsewhere, the held words are not said twice', () => {
  const now = at('2027-01-01', 9, 0);
  const iso = (hh) => new Date(at('2027-01-01', hh, 0)).toISOString();
  // no answer in time: say it
  assert.equal(heldVerdict({ gap: 'new-day', variant: 'first', briefState: null, now }), 'say');
  // nothing said anywhere today
  assert.equal(heldVerdict({ gap: 'new-day', variant: 'first', briefState: { today: '2027-01-01', greet: null, briefedToday: false, hellosSaid: [] }, now }), 'say');
  // another device greeted today, or he has had the brief: a new day stands down
  assert.equal(heldVerdict({ gap: 'new-day', variant: 'first', briefState: { today: '2027-01-01', greet: { date: '2027-01-01', at: iso(7) }, hellosSaid: ['first'] }, now }), 'stand-down');
  assert.equal(heldVerdict({ gap: 'new-day', variant: 'first', briefState: { today: '2027-01-01', greet: null, briefedToday: true, hellosSaid: [] }, now }), 'stand-down');
  // a return: greeted minutes ago elsewhere stands down
  assert.equal(heldVerdict({ gap: 'return', variant: 'back', briefState: { today: '2027-01-01', greet: { date: '2027-01-01', at: iso(8) }, hellosSaid: ['first'] }, now }), 'stand-down');
  // a return hours after the planned "back" words were said: the server is asked for fresh ones
  const late = at('2027-01-01', 18, 0);
  assert.equal(heldVerdict({ gap: 'return', variant: 'back', briefState: { today: '2027-01-01', greet: { date: '2027-01-01', at: iso(11) }, hellosSaid: ['first', 'back'] }, now: late }), 'ask');
  // a return hours after the morning hello, "back" still unsaid: say it
  assert.equal(heldVerdict({ gap: 'return', variant: 'back', briefState: { today: '2027-01-01', greet: { date: '2027-01-01', at: iso(7) }, hellosSaid: ['first'] }, now: late }), 'say');
});
