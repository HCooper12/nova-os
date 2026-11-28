// A make-up due today must say today (29 Nov 2026: it said tomorrow).
//
//   node --test src/carryoverDue.test.js

import test from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil } from './carryoverDue.js';

const at = (iso, hh = 9, mm = 46) => { const d = new Date(`${iso}T00:00:00`); d.setHours(hh, mm); return d; };

test('due today is 0 at any hour of the day', () => {
  for (const h of [0, 9, 12, 18, 23]) assert.equal(daysUntil('2026-11-29', at('2026-11-29', h)), 0);
});

test('due tomorrow is 1, yesterday is -1 (overdue, not "today")', () => {
  assert.equal(daysUntil('2026-11-30', at('2026-11-29')), 1);
  assert.equal(daysUntil('2026-11-28', at('2026-11-29')), -1);
  assert.equal(daysUntil('2026-11-28', at('2026-11-29', 23, 59)), -1);
});

test('a week out across a month end', () => {
  assert.equal(daysUntil('2026-12-06', at('2026-11-29')), 7);
});
