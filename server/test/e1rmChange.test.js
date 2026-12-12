// The e1RM line on the exercise card (src/e1rmChange.js): no change says so,
// in the quiet colour, never "▲ 0kg" in the improvement green (13 Dec 2026,
// his incline bench at 84.5 kg both blocks).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { e1rmChange } from '../../src/e1rmChange.js';

test('a change of 0 reads as the same, in the quiet tone, with no arrow', () => {
  assert.deepEqual(e1rmChange(0), { text: 'same as the prior block', tone: 'flat' });
  assert.deepEqual(e1rmChange(-0), { text: 'same as the prior block', tone: 'flat' });
});

test('a rise is up with ▲, a fall is down with ▼, in half kilos as the rule rounds them', () => {
  assert.deepEqual(e1rmChange(2.5), { text: '▲ 2.5kg vs prior block', tone: 'up' });
  assert.deepEqual(e1rmChange(-1.5), { text: '▼ 1.5kg vs prior block', tone: 'down' });
});

test('no prior block, or nothing readable, draws no line at all', () => {
  for (const v of [null, undefined, '', 'n/a', NaN]) assert.equal(e1rmChange(v), null);
});
