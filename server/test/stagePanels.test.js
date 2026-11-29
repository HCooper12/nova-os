// THE STAGE'S PANELS, ONE LIST FOR THE MAC AND THE PHONE (10 Nov 2026,
// mockup 114): the order, the dedupe and the drawable rule NovaMac used
// inline, now src/stagePanels.js, so both stages show the same panels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stagePanels, panelLight, panelIdentity, samePanel, followUp, newPanels, twinScale } from '../../src/stagePanels.js';
import { proposalCard } from '../../src/stageFormFacts.js';

const metric = (label, value) => ({ kind: 'metric', label, value, caption: `${label} caption` });
const list = (label, first) => ({ kind: 'list', label, items: [{ name: first }, { name: 'second row' }] });

test('order: kept, brought back, the lookup, the answer, then the proposal', () => {
  const pinned = new Map([['k1', metric('KEPT', '1')]]);
  const brought = new Map([['b1', metric('BACK', '2')]]);
  const lookup = [{ key: 'lk:p1', card: { kind: 'page', title: 'A page', lookup: true } }];
  const model = [{ key: 'm1', card: metric('STEPS', '4') }, { key: 'm2', card: metric('WEIGHT', '82.4') }];
  const proposal = proposalCard({ recordId: 'r1', title: 'Add four sets', status: 'pending' });
  const out = stagePanels({ pinned, brought, lookup, model, proposal });
  assert.deepEqual(out.map((p) => p.key), ['k1', 'b1', 'lk:p1', 'm1', 'm2', 'proposal:r1']);
  assert.equal(out[0].pinned, true);
  assert.equal(out[1].brought, true);
});

test('a key seen once, nothing he put away, nothing that cannot be drawn', () => {
  const model = [
    { key: 'a', card: metric('STEPS', '4') },
    { key: 'a', card: metric('STEPS', '5') },
    { key: 'gone', card: metric('GONE', '1') },
    { key: 'empty', card: { kind: 'list', label: 'EMPTY', items: [] } },
    { key: 'odd', card: { kind: 'nothing-we-draw' } },
  ];
  const out = stagePanels({ model, gone: new Set(['gone']) });
  assert.deepEqual(out.map((p) => p.key), ['a']);
  assert.equal(out[0].card.value, '4');
});

test('one thing said is one panel: a later card with the same first line joins the first', () => {
  const model = [
    { key: 'coach-1', card: list('COACH', 'Swap cable fly for a deep stretch fly') },
    { key: 'coach-2', card: list('ALSO COACH', 'Swap cable fly for a deep-stretch fly!') },
    { key: 'other', card: list('OTHER', 'Something else entirely here') },
  ];
  assert.deepEqual(stagePanels({ model }).map((p) => p.key), ['coach-1', 'other']);
});

test('a page or video beat is a light on the lookup card, never a second card', () => {
  assert.equal(panelLight({ kind: 'page', source: 3 }), 'lk:p3');
  assert.equal(panelLight({ kind: 'video', clip: 2 }), 'lk:v2');
  assert.equal(panelLight({ kind: 'page', source: 3, lookup: true }), null);
  assert.equal(panelLight({ kind: 'metric' }), null);
  const lookup = [{ key: 'lk:p3', card: { kind: 'page', title: 'The page', lookup: true } }];
  const model = [{ key: 'beat', card: { kind: 'page', title: 'The page', source: 3 } }];
  assert.deepEqual(stagePanels({ lookup, model }).map((p) => p.key), ['lk:p3']);
});

// ---- A FOLLOW-UP CHANGES THE SAME PANEL IN PLACE (mockup 126, slice 2)
const week = (label, vals) => ({ kind: 'bars', label, bars: vals.map((v, i) => ({ name: `11-${17 + i}`, value: v, pct: Math.round((v / Math.max(...vals)) * 100) })), foot: `${vals.length} days logged` });
const PROTEIN = 'PROTEIN VS YOUR 166G FLOOR';

test('identity: the same kind and the same name, from the card alone', () => {
  assert.equal(panelIdentity(week(PROTEIN, [140, 150])), 'bars:protein vs your 166g floor');
  assert.equal(panelIdentity({ kind: 'instrument', instrument: 'week', data: {} }), 'instrument:week');
  assert.equal(panelIdentity({ kind: 'metric', value: '82.4' }), null, 'a card with no name is no panel');
  assert.equal(panelIdentity(null), null);
  // the same panel, another period
  assert.equal(samePanel(week(PROTEIN, [140, 150]), week(PROTEIN, [120, 160, 170])), true);
  // a different panel
  assert.equal(samePanel(week(PROTEIN, [140, 150]), week('CALORIES THIS WEEK', [2100, 2300])), false);
  // a card with no label is no one's follow-up, not even another with none
  assert.equal(samePanel({ kind: 'metric', value: '1' }, { kind: 'metric', value: '2' }), false);
  // the same label on a different kind is a different panel
  assert.equal(samePanel(metric('STEPS', '148'), week('STEPS', [3000, 4000])), false);
  // case and punctuation are not identity
  assert.equal(samePanel(metric('Weight', '82.4'), metric('WEIGHT', '82.1')), true);
});

test('a follow-up keeps the key and the place; what it showed before becomes its twin', () => {
  const now = week(PROTEIN, [142, 146, 150]);
  const before = week(PROTEIN, [120, 160, 171, 150]);
  const board = [{ key: 'm:w', card: metric('WEIGHT', '82.4') }, { key: 'bars:p', card: now }];
  const out = followUp(board, [{ key: 'beat7', card: before }]);
  assert.deepEqual(out.map((p) => p.key), ['m:w', 'bars:p']);
  assert.equal(out[1].card, before);
  assert.equal(out[1].twin, now);
  assert.equal(out[0].twin, undefined, 'the panel the answer did not touch keeps no twin');
  // a second follow-up: the twin is the values shown just before
  const again = followUp(out, [{ key: 'beat9', card: now }]);
  assert.equal(again[1].card, now);
  assert.equal(again[1].twin, before);
});

test('a different panel is not a follow-up: the stage clears, as before', () => {
  const board = [{ key: 'bars:p', card: week(PROTEIN, [142, 146]) }];
  assert.equal(followUp(board, [{ key: 'c', card: week('CALORIES THIS WEEK', [2100, 2300]) }]), null);
  assert.equal(followUp(board, [{ key: 'x', card: { kind: 'metric', value: '3' } }]), null, 'a nameless card');
  assert.equal(followUp(board, [{ key: 's', card: metric(PROTEIN, '146') }]), null, 'the same label, another kind');
  assert.equal(followUp([], [{ key: 'bars:p', card: week(PROTEIN, [1, 2]) }]), null, 'nothing up');
  assert.equal(followUp(board, []), null, 'nothing new');
});

test('a card already up, unchanged, is no follow-up; new panels join after the board', () => {
  const page = { key: 'lk:p1', card: { kind: 'page', title: 'A page', lookup: true } };
  const board = [page, { key: 'bars:p', card: week(PROTEIN, [142, 146]) }];
  // the lookup card stays across turns: on its own it is nothing new
  assert.equal(followUp(board, [page]), null);
  assert.deepEqual(newPanels(board, [page]), []);
  const out = followUp(board, [page, { key: 'b2', card: week(PROTEIN, [100, 120]) }, { key: 'w', card: metric('WEIGHT', '82') }]);
  assert.deepEqual(out.map((p) => p.key), ['lk:p1', 'bars:p', 'w']);
  assert.deepEqual(newPanels(board, [page, { key: 'w', card: metric('WEIGHT', '82') }]).map((p) => p.key), ['w']);
});

test('a panel and its twin are drawn to one scale, so side by side compares honestly', () => {
  const a = { kind: 'bars', label: PROTEIN, target: 166, targetPct: 92.2, bars: [{ name: 'a', value: 150, pct: 83 }, { name: 'b', value: 180, pct: 100 }] };
  const b = { kind: 'bars', label: PROTEIN, target: 166, targetPct: 69.2, bars: [{ name: 'c', value: 120, pct: 50 }, { name: 'd', value: 240, pct: 100 }] };
  const [x, y] = twinScale(a, b);
  assert.deepEqual(x.bars.map((r) => r.pct), [63, 75]);
  assert.deepEqual(y.bars.map((r) => r.pct), [50, 100]);
  assert.equal(x.targetPct, 69.2);
  assert.equal(x.bars[0].value, 150, 'the values are never touched');
  const m = metric('WEIGHT', '82');
  assert.deepEqual(twinScale(m, b), [m, b], 'not two charts: as they were');
});

test('nothing in, nothing out; arrays of pairs work as Maps do', () => {
  assert.deepEqual(stagePanels(), []);
  assert.deepEqual(stagePanels({ pinned: [['p', metric('P', '1')]] }).map((p) => p.key), ['p']);
});
