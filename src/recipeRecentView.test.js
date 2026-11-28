import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayLabel, recentFeed, actionWord } from './recipeRecentView.js';

test('day labels: today, yesterday, then a weekday and date', () => {
  assert.equal(dayLabel('2026-11-29', '2026-11-29'), 'Today');
  assert.equal(dayLabel('2026-11-28', '2026-11-29'), 'Yesterday');
  assert.equal(dayLabel('2026-11-26', '2026-11-29'), 'Thu 26 Nov');
  assert.equal(dayLabel('2026-11-30', '2026-12-01'), 'Yesterday'); // across a month
});

const byId = new Map([
  ['wrap', { name: 'Sample Wrap', tag: 'Core' }],
  ['bowl', { name: 'Sample Bowl', tag: 'Treats' }],
  ['new', { name: 'Bacon & Eggs', tag: 'Core' }],
]);
const recent = {
  days: 30,
  added: [
    { id: 'wrap', addedOn: '2026-11-26', via: { kind: 'reel', label: 'Sample Creator' } },
    { id: 'bowl', addedOn: '2026-11-22', via: { kind: 'unknown' } },
    { id: 'new', addedOn: '2026-11-29', via: { kind: 'you' } },
    { id: 'gone', addedOn: '2026-11-21', via: { kind: 'you' } },
  ],
  notAdded: [{ id: 'r1', on: '2026-11-22', title: 'A reel you shared', reason: 'already in your recipes', action: { kind: 'open', recipeId: 'bowl' } }],
  counts: { added: 3, notAdded: 1, waiting: 0 },
  olderCount: 70,
};

test('one feed by day, newest first, misses beside the ones that landed', () => {
  const f = recentFeed(recent, byId, { id: 'new' }, '2026-11-29');
  assert.deepEqual(f.groups.map((g) => g.label), ['Today', 'Thu 26 Nov', 'Sun 22 Nov']);
  assert.equal(f.groups[0].rows[0].isNew, true);
  assert.equal(f.groups[0].meta, '');
  assert.equal(f.groups[1].rows[0].via, 'Reel · Sample Creator');
  assert.equal(f.groups[1].rows[0].reel, true);
  assert.equal(f.groups[2].meta, '1 added · 1 not added');
  assert.equal(f.groups[2].rows[1].kind, 'miss');
  assert.deepEqual(f.summary, { added: 3, notAdded: 1, waiting: 0 });
  assert.equal(f.olderCount, 70);
});

test('a recipe deleted since is left out, not drawn empty', () => {
  const f = recentFeed(recent, byId, null, '2026-11-29');
  assert.equal(f.groups.some((g) => g.key === '2026-11-21'), false);
});

test('no answer yet is null, not an empty feed', () => {
  assert.equal(recentFeed(null, byId, null, '2026-11-29'), null);
});

test('action words', () => {
  assert.equal(actionWord({ kind: 'open' }), 'Open it');
  assert.equal(actionWord({ kind: 'retry' }), 'Try again');
  assert.equal(actionWord({ kind: 'add' }), 'Add it');
  assert.equal(actionWord(null), null);
});
