// Correcting an estimate in words (lib/foodRefine.js, scanFood.startFoodRefine).
// His report, 26 Sep: the photo was read as a beef rissole, it was vegetarian,
// and there was no way to say so after the first answer. Temp data dir
// before any import; the model is always a stand-in.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-food-refine-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const { applyRefine, previousPlate, freshLine, buildRefinePrompt, scaleLine, weighPlate } = await import('../lib/foodRefine.js');
const { startFoodRefine, getFoodScanJob } = await import('../lib/scanFood.js');
const beerId = (await import('../lib/foodTable.js')).matchFoodTable({ name: 'full strength beer' }).ausnutId;

// a food no table lists, so the figures given are the figures used
const VEG = { name: 'zorblat rissole', find: 'Zorblat', g: 80, by: 'eye', kcal: 180, p: 7.5, c: 15, f: 10, alc: 0 };

// his plate, as the scan described it
const PLATE = previousPlate({ name: 'Chicken schnitzel', lines: [
  { name: 'creamy pasta salad with ham and egg', grams: 150, macros: { p: 12, c: 40, f: 20, kcal: 390 } },
  { name: 'crumbed chicken schnitzel', grams: 150, macros: { p: 33, c: 15, f: 17, kcal: 327 } },
  { name: '2 thin sausages', grams: 110, macros: { p: 14, c: 3, f: 24, kcal: 270 } },
  { name: 'tomato-base rissole', grams: 80, macros: { p: 12, c: 6, f: 10, kcal: 162 } },
] });

test('THE REPORT: the rissole changes, every other line keeps its exact numbers', () => {
  const r = applyRefine(PLATE, {
    name: 'Chicken schnitzel plate',
    lines: [{ keep: 0 }, { keep: 1 }, { keep: 2 }, VEG],
    changes: 'Swapped the beef rissole for a vegetable one.',
  });
  assert.deepEqual(r.lines.slice(0, 3).map((l) => l.macros.kcal), [390, 327, 270], 'lines he did not mention do not drift');
  assert.equal(r.lines[3].name, 'zorblat rissole');
  assert.equal(r.lines[3].macros.kcal, 144, 'per 100 g figures, scaled by code to the 80 g it weighs');
  assert.equal(r.macros.kcal, 390 + 327 + 270 + 144, 'the total is the sum of the lines');
  assert.deepEqual(r.diff.removed, ['tomato-base rissole']);
  assert.deepEqual(r.diff.added, ['zorblat rissole']);
  assert.equal(r.diff.kcalDelta, 144 - 162);
  assert.equal(r.name, 'Chicken schnitzel plate');
});

test('"I didn\'t eat the sausages" drops a line; "and a can of coke" adds one', () => {
  const r = applyRefine(PLATE, { lines: [{ keep: 0 }, { keep: 1 }, { keep: 3 }, { name: 'can of Coca-Cola', find: 'Soft drink, cola flavour', g: 375, by: 'words', kcal: 43, p: 0, c: 10.6, f: 0, alc: 0 }] });
  assert.deepEqual(r.diff.removed, ['2 thin sausages']);
  assert.equal(r.lines.length, 4);
  assert.ok(r.lines[3].macros.kcal > 150 && r.lines[3].macros.kcal < 190, `got ${r.lines[3].macros.kcal}`);
  assert.match(r.lines[3].source, /Australian food table: Soft drink, cola/);
});

test('"it was 300 g" and "I only had half" are multiplications, not new estimates', () => {
  const r = applyRefine(PLATE, { lines: [{ keep: 0, g: 300 }, { keep: 1, times: 0.5 }, { keep: 2 }, { keep: 3 }] });
  assert.deepEqual(r.lines[0].macros, { p: 24, c: 80, f: 40, kcal: 780 });
  assert.equal(r.lines[0].grams, 300);
  assert.deepEqual(r.lines[1].macros, { p: 16.5, c: 7.5, f: 8.5, kcal: 164 });
  assert.equal(r.lines[1].grams, 75);
  assert.equal(r.lines[2].macros.kcal, 270, 'and nothing else moves');
  assert.deepEqual(r.diff.added, []);
  assert.deepEqual(r.diff.removed, []);
});

test('he weighed the whole plate: every line moves together, the drink stays, and nonsense is refused', () => {
  const lines = [...PLATE.lines, { name: 'glass of orange juice', grams: 250, macros: { p: 1, c: 20, f: 0, kcal: 90 } }];
  const w = weighPlate(lines, 980); // the food was read as 490 g
  assert.deepEqual(w.lines.map((l) => l.grams), [300, 300, 220, 160, 250]);
  assert.equal(w.lines[0].macros.kcal, 780);
  assert.equal(w.lines[4].macros.kcal, 90);
  assert.equal(weighPlate(lines, 9), null);
  assert.equal(weighPlate([{ name: 'soup', macros: { p: 1, c: 1, f: 1, kcal: 17 } }], 300), null, 'no weight on file to scale from');
  const r = applyRefine(PLATE, { lines: PLATE.lines.map((_, i) => ({ keep: i })), total: 980 });
  assert.equal(r.macros.kcal, 2 * (390 + 327 + 270 + 162));
});

test('a rescaled line keeps where its figures came from; so does a kept one', () => {
  const p = previousPlate({ name: 'x', lines: [{ name: 'rice', grams: 200, macros: { p: 6, c: 60, f: 1, kcal: 290 }, source: 'Australian food table: Rice, white, cooked', sourced: true, fibreG: 2 }] });
  const unsure = previousPlate({ name: 'x', lines: [{ name: 'rice', grams: 200, gramsLow: 150, gramsHigh: 260, macros: { p: 6, c: 60, f: 1, kcal: 290 }, source: 'Australian food table: Rice, white, cooked' }] });
  const width = (lines) => { const r = applyRefine(unsure, { lines }).range; return r.high - r.low; };
  assert.ok(width([{ keep: 0, g: 200 }]) < width([{ keep: 0 }]), 'a weight he gives narrows the range');
  const half = scaleLine(p.lines[0], 0.5);
  assert.match(half.source, /Rice, white/);
  assert.equal(half.fibreG, 1);
  assert.match(applyRefine(p, { lines: [{ keep: 0 }] }).lines[0].source, /Rice, white/);
});

test('a line kept twice is kept once; an unknown keep index is not invented', () => {
  const r = applyRefine(PLATE, { lines: [{ keep: 1 }, { keep: 1 }, { keep: 9 }] });
  assert.equal(r.lines.length, 1);
  assert.equal(r.diff.kept, 1);
});

test('an impossible line is refused: macros heavier than the portion, negatives, no name', () => {
  assert.equal(freshLine({ name: 'zorblat', g: 50, p: 60, c: 40, f: 10 }), null);
  assert.equal(freshLine({ name: 'zorblat', g: 50, p: -1, c: 0, f: 0 }), null);
  assert.equal(freshLine({ name: '', g: 50, p: 1, c: 1, f: 1 }), null);
  assert.equal(freshLine({ name: 'zorblat', g: 50, p: 0, c: 0, f: 0 }), null, 'zero calories is not a food line');
});

test('an answer with no usable lines is an error, not an empty plate', () => {
  assert.throws(() => applyRefine(PLATE, { lines: [] }), /nothing on the plate/);
  assert.throws(() => applyRefine(PLATE, {}), /without a plate/);
});

test('a single-line estimate (a label, a bar) still refines as one line', () => {
  const p = previousPlate({ name: 'Protein bar', macros: { p: 20, c: 25, f: 8, kcal: 252 } });
  assert.deepEqual(p.lines.map((l) => l.name), ['Protein bar']);
});

test('the prompt carries the numbered plate, what he said before, and never asks for calories', () => {
  const prompt = buildRefinePrompt({ name: PLATE.name, lines: PLATE.lines, correction: 'the rissole was vegetarian', history: ['it was a small plate'] });
  assert.match(prompt, /3\. tomato-base rissole \(80 g\)/);
  assert.match(prompt, /"it was a small plate"/);
  assert.match(prompt, /His correction now: "the rissole was vegetarian"/);
  assert.match(prompt, /Never output calories for the plate/);
  assert.match(prompt, /in a different AMOUNT: output \{"keep"/);
});

test('startFoodRefine runs the model with no tools and lands a scan-shaped result on the same job map', async () => {
  let args = null;
  const run = async (a) => {
    args = a;
    return JSON.stringify({ is_error: false, result: JSON.stringify({ name: 'Chicken schnitzel plate', lines: [{ keep: 0 }, { keep: 1 }, { keep: 2 }, VEG], changes: 'Swapped the rissole.', question: '' }) });
  };
  const id = startFoodRefine({ name: PLATE.name, lines: PLATE.lines, correction: 'the rissole was vegetarian' }, { run });
  let job;
  for (let i = 0; i < 100 && (!job || job.status === 'running'); i++) { await new Promise((r) => setTimeout(r, 10)); job = getFoodScanJob(id); }
  assert.equal(job.status, 'ready', job.error || '');
  assert.equal(job.result.components.length, 4);
  assert.equal(job.result.changes, 'Swapped the rissole.');
  assert.equal(job.result.confidence, 'high');
  assert.equal(args[args.indexOf('--allowedTools') + 1], '', 'words in, words out');
  assert.ok(args.includes('--model'));
});

test('a correction with nothing to refine, or no words, is refused up front', () => {
  assert.throws(() => startFoodRefine({ name: 'x', lines: PLATE.lines, correction: ' ' }, { run: async () => '' }), /say what is different/);
});

test('a weight he gave for one line stands when he also weighed the plate', () => {
  const two = previousPlate({ name: 'curry', lines: [{ name: 'rice', grams: 150, macros: { p: 4, c: 42, f: 0.4, kcal: 200 } }, { name: 'curry', grams: 250, macros: { p: 25, c: 15, f: 15, kcal: 300 } }] });
  const r = applyRefine(two, { lines: [{ keep: 0, g: 200 }, { keep: 1 }], total: 500 });
  assert.deepEqual(r.lines.map((l) => l.grams), [200, 300], 'the rice he weighed once became 286 g');
});

test('a brand of beer beside the plate is known for a drink by its table entry', () => {
  const lines = [{ name: 'steak', grams: 200, macros: { p: 50, c: 0, f: 14, kcal: 330 } }, { name: 'VB', grams: 375, ausnutId: beerId, macros: { p: 1, c: 11, f: 0, kcal: 140 } }];
  assert.deepEqual(weighPlate(lines, 300).lines.map((l) => l.grams), [300, 375]);
});

test('a weight for a line that never had one changes nothing, and he is told so', () => {
  const p = previousPlate({ name: 'chilli', lines: [{ name: 'chilli', macros: { p: 30, c: 20, f: 10, kcal: 290 } }] });
  const r = applyRefine(p, { lines: [{ keep: 0, g: 300 }], changes: 'Set the chilli to 300 g.' });
  assert.equal(r.macros.kcal, 290);
  assert.doesNotMatch(r.changes, /Set the chilli/, 'the card once said it had');
  assert.match(r.changes, /No weight on file for chilli/);
  assert.match(r.question, /How much of the chilli/);
  // and "half of it" is still arithmetic
  assert.equal(applyRefine(p, { lines: [{ keep: 0, times: 0.5 }], changes: '' }).macros.kcal, 145);
});

test('a refused model version does not take corrections down: the second try asks by plain name', async () => {
  const asked = [];
  const run = async (args) => {
    asked.push(args[args.indexOf('--model') + 1]);
    if (asked.length === 1) return { stdout: '', stderr: 'model not found', code: 1 };
    return JSON.stringify({ is_error: false, result: JSON.stringify({ name: 'x', lines: PLATE.lines.map((_, i) => ({ keep: i })), changes: 'Nothing.', question: '' }) });
  };
  const id = startFoodRefine({ name: PLATE.name, lines: PLATE.lines, correction: 'it was all as you said' }, { run, retryMs: 0 });
  let job;
  for (let i = 0; i < 100 && (!job || job.status === 'running'); i++) { await new Promise((r) => setTimeout(r, 10)); job = getFoodScanJob(id); }
  assert.equal(job.status, 'ready', job.error || '');
  assert.equal(asked.length, 2);
  assert.match(asked[1], /^[a-z]+$/, 'an alias, not a version');
});
