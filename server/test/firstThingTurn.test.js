// THE ANSWER FIRST, THEN "ONE THING FIRST" (his call, 5 Dec 2026). On 4 Dec
// the 04:13 turn's answer was ready at 5.5 s and heard at 9.6 s, queued
// behind the ack and the first-thing line. His order now: the ack, the
// answer, then the line. A turn flushed before its answer ends says no line
// and marks nothing heard, so the line is still due on his next turn; an
// answer that never comes lets the line follow the ack. Pure, no data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { firstThingNow, pickFirstThing, heardWith } from '../../src/firstThingTurn.js';
import { dayKey } from '../../src/firstLine.js';

const NOW = new Date(2026, 11, 5, 9, 30).getTime();   // 5 Dec 2026, his morning
const DAY = dayKey(NOW);
const FAULT = { id: 'guardian:backups', line: 'One thing first: Vault snapshots: Snapshot reads back EMPTY.' };
const ALERT = { id: 'a7', tier: 'next', kind: 'calendar-late', firstThing: 'One thing first: your 10:00 moved to 10:30.', spokenAt: null };

// The app's moments for one spoken turn, in the order they happen, with the
// queue they build: what is queued is what he hears, in that order. A flush
// (barge-in, New chat, a new ask) empties the queue and ends the turn's
// chance, as App.stopSpeaking does; a line is marked heard only once it
// plays (App.firstThingHeard, from the queue's onHeard).
function runTurn({ answer = ['First sentence.', 'Second sentence.'], failed = false, flushBefore = null, flushAfterQueued = false, state }) {
  const queue = [];
  let due = true;
  let marked = null;
  const at = (moment) => {
    if (flushBefore === moment) { queue.length = 0; due = false; }
    if (firstThingNow(moment, { due })) {
      const pick = pickFirstThing({ ...state, now: NOW });
      if (pick) queue.push({ line: pick.line, pick });
    }
    if (moment !== 'acked') due = false;   // one chance per turn, taken or not
  };
  queue.push({ ack: 'Checking your week.' });
  at('acked');
  if (failed) at('failed');
  else {
    for (const s of answer) queue.push({ said: s });
    at('answered');
  }
  if (flushAfterQueued) queue.length = 0;
  for (const e of queue) if (e.pick) marked = e.pick;   // what played
  return { heard: queue.map((e) => e.ack || e.said || e.line), marked };
}

test('the order: the ack, the answer, then the line', () => {
  const { heard, marked } = runTurn({ state: { faults: [FAULT], heardToday: { day: DAY, ids: [] } } });
  assert.deepEqual(heard, ['Checking your week.', 'First sentence.', 'Second sentence.', FAULT.line]);
  assert.equal(marked.id, FAULT.id);
  // a fast (reflex) answer has no ack: the answer, then the line
  assert.equal(firstThingNow('reflex', { due: true }), true);
  // the ack alone never brings it, however due it is
  assert.equal(firstThingNow('acked', { due: true }), false);
});

test('an empty answer lets the line follow the ack; so does an answer that failed', () => {
  assert.deepEqual(runTurn({ answer: [], state: { alerts: [ALERT] } }).heard, ['Checking your week.', ALERT.firstThing]);
  assert.deepEqual(runTurn({ failed: true, state: { alerts: [ALERT] } }).heard, ['Checking your week.', ALERT.firstThing]);
  assert.equal(firstThingNow('failed', { due: true }), true);
});

test('a turn flushed before its answer ends says no line, marks nothing, and the line is due next turn', () => {
  const state = { faults: [FAULT], heardToday: { day: DAY, ids: [] }, alerts: [ALERT] };
  // cut off before the answer's end (barge-in, New chat, a new ask): never queued
  const cut = runTurn({ flushBefore: 'answered', state });
  assert.equal(cut.heard.includes(FAULT.line), false);
  assert.equal(cut.marked, null);
  // cut off after it was queued but before it played: dropped with the queue, unmarked
  const late = runTurn({ flushAfterQueued: true, state });
  assert.deepEqual(late.heard, []);
  assert.equal(late.marked, null);
  // nothing was marked, so his next spoken turn still owes the same line
  assert.equal(pickFirstThing({ ...state, now: NOW }).id, FAULT.id);
  // and an answer held silent or shown while he was away carries no line either
  assert.equal(firstThingNow('answered', { due: true, held: true }), false);
  assert.equal(firstThingNow('answered', { due: true, away: true }), false);
  assert.equal(firstThingNow('answered', { due: false }), false, 'a stop already took the turn\'s chance');
});

test('once heard, it is not said again: the fault joins the day\'s list, the alert is marked said', () => {
  const pick = pickFirstThing({ faults: [FAULT], heardToday: { day: DAY, ids: [] }, alerts: [ALERT], now: NOW });
  const heard = heardWith(pick, { day: DAY, ids: ['guardian:vault'] }, null);
  assert.deepEqual(heard, { day: DAY, ids: ['guardian:vault', FAULT.id] });
  assert.deepEqual(heardWith(pick, heard), heard, 'marked twice is still once');
  // with the fault heard, the next turn's one line is the alert
  const next = pickFirstThing({ faults: [FAULT], heardToday: heard, alerts: [ALERT], now: NOW });
  assert.deepEqual(next, { kind: 'alert', id: ALERT.id, line: ALERT.firstThing });
  // and with the alert said, nothing is due
  assert.equal(pickFirstThing({ faults: [FAULT], heardToday: heard, alerts: [{ ...ALERT, spokenAt: '2026-12-05T00:00:00Z' }], now: NOW }), null);
});

test('the pick keeps every rule it had: one line, fault first, standby, place, fit', () => {
  const both = pickFirstThing({ faults: [{ ...FAULT, alertId: 'a1' }], heardToday: null, alerts: [ALERT], now: NOW });
  assert.deepEqual(both, { kind: 'fault', id: FAULT.id, line: FAULT.line, day: DAY, alertId: 'a1' }, 'the fault goes ahead of the alert, which keeps');
  // a fault passes standby; a tier-next alert does not
  assert.equal(pickFirstThing({ faults: [FAULT], standby: true, now: NOW }).id, FAULT.id);
  assert.equal(pickFirstThing({ alerts: [ALERT], standby: true, now: NOW }), null);
  // an alert waiting for another place, one not to be spoken, a tier-now one: none
  assert.equal(pickFirstThing({ alerts: [{ ...ALERT, waits: true }], now: NOW }), null);
  assert.equal(pickFirstThing({ alerts: [{ ...ALERT, speak: false }], now: NOW }), null);
  assert.equal(pickFirstThing({ alerts: [{ ...ALERT, tier: 'now' }], now: NOW }), null);
  // a reading of his body only into a turn about his body (firstThingFit.js)
  const hrv = { id: 'h1', tier: 'next', kind: 'health-hrv', firstThing: 'One thing first: HRV is down 12% on your baseline.' };
  assert.equal(pickFirstThing({ alerts: [hrv], hisWords: 'show me the mock-up of my new program', now: NOW }), null);
  assert.equal(pickFirstThing({ alerts: [hrv], hisWords: 'should I train today?', now: NOW }).id, 'h1');
  assert.equal(pickFirstThing({ now: NOW }), null, 'nothing held, nothing said');
});
