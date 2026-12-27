// The photo card's sums (mockup 152): the plate on the scale, an answer tapped,
// one weight dragged. The phone runs these as he types and the log takes the
// result, so what is pinned here is what gets logged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-plate-math-'));
const { tunePlate, answerDeltas, setLineGrams, scaleReading, howSure, canWeigh, countChoices, kcalRange, endMarks } = await import('../../src/plateMath.js');
const { plateFacts, shortName } = await import('../../src/foodReadFacts.js');
const { readPlate, tapAnswers } = await import('../lib/plateRead.js');
const { getPlateWeight, setPlateWeight } = await import('../lib/plateWeight.js');

const l = (name, g, half, kcal, p, c, f, more = {}) => ({ name, grams: g, gramsLow: g * (1 - half), gramsHigh: g * (1 + half), macros: { p, c, f, kcal }, source: 'Australian food table: x', sourced: true, ...more });
// the mockup's own reading, and what it says each step comes to
const ROAST = { sized: true, question: 'Lean or fattier?', lines: [l('Beef steak or roast, sliced, cooked medium-rare', 120, 0.3125, 211, 32.1, 0.3, 8.9), l('Chicken breast pieces', 70, 0.3357, 111, 22.2, 0.4, 2.2), l('Potato chunks', 90, 0.3056, 128, 2.4, 16.4, 5.5)],
  answers: [{ say: 'Very lean', line: 0, kcal: -35, p: 2, c: 0, f: -5 }, { say: 'Lean', line: 0, kcal: 0, p: 0, c: 0, f: 0 }, { say: 'Fattier', line: 0, kcal: 65, p: -2, c: 0, f: 8 }] };
const at = (tune) => { const r = tunePlate(ROAST, tune); return [r.macros.kcal, r.range.low, r.range.high]; };

test('the mockup, number for number', () => {
  assert.deepEqual(at({}), [450, 329, 571]);
  assert.deepEqual(at({ w: 296 }), [475, 406, 544]);
  assert.deepEqual(at({ w: 296, a: 2 }), [544, 475, 613]);
  assert.deepEqual(at(setLineGrams(ROAST, {}, 0, 135)), [476, 381, 571]);
  assert.deepEqual(answerDeltas(ROAST, { w: 296 }).map((x) => x.words), ['−37', 'as read', '+69']);
});

test('the total is always the sum of the lines that will be logged', () => {
  for (const tune of [{}, { w: 296 }, { w: 733, a: 0 }, { a: 2 }, setLineGrams(ROAST, { w: 296, a: 2 }, 2, 45)]) {
    const r = tunePlate(ROAST, tune);
    for (const k of ['kcal', 'p', 'c', 'f']) assert.ok(Math.abs(r.macros[k] - r.lines.reduce((a, x) => a + x.macros[k], 0)) < 0.05, k);
  }
});

test('a drink is beside the plate, and a weight already known stands', () => {
  const plate = { sized: true, lines: [...ROAST.lines, l('red wine', 150, 0.1, 120, 0, 3, 0, { drink: true })] };
  assert.equal(tunePlate(plate, { w: 560 }).lines[3].grams, 150);
  assert.equal(tunePlate(plate, { w: 560 }).lines[0].grams, 240);
  const said = { sized: true, lines: [{ ...ROAST.lines[0], fixed: true }, ROAST.lines[1], ROAST.lines[2]] };
  assert.deepEqual(tunePlate(said, { w: 440 }).lines.map((x) => x.grams), [120, 140, 180]);
});

test('a number that cannot be the plate changes nothing, so half-typed digits do not jump about', () => {
  assert.equal(tunePlate(ROAST, { w: 9 }).macros.kcal, 450);
  assert.equal(tunePlate(ROAST, { w: 9000 }).macros.kcal, 450);
});

test('after weighing, dragging one line leaves the others where the scale put them', () => {
  const t = setLineGrams(ROAST, { w: 560 }, 1, 100);
  assert.deepEqual(tunePlate(ROAST, t).lines.map((x) => x.grams), [240, 100, 180]);
  assert.equal(howSure(ROAST, t), 'Closer now that you weighed it');
});

test('the plate comes off only when the number makes no sense with it on, and he has the last word', () => {
  const o = { plateG: 640, read: 280 };
  assert.deepEqual(scaleReading('936', o), { w: 296, tare: true, short: false });
  assert.deepEqual(scaleReading('300', o), { w: 300, tare: false, short: false });
  assert.deepEqual(scaleReading('936', { ...o, tareOn: false }), { w: 936, tare: false, short: false });
  assert.deepEqual(scaleReading('300', { ...o, tareOn: true }), { w: null, tare: true, short: true });
  assert.equal(scaleReading('936', { plateG: null, read: 280 }).tare, false);
  assert.equal(scaleReading('', o).w, null);
});

test('the words under the band never claim more than is known', () => {
  assert.match(howSure(ROAST, {}), /^By eye\. The true figure is in the green 8 times in 10$/);
  assert.match(howSure(ROAST, {}, { photo: false }), /^From your words\./);
  assert.equal(howSure(ROAST, setLineGrams(ROAST, {}, 0, 135)), 'One part set by you, the rest by eye');
  const gap = { sized: true, lines: [...ROAST.lines, { name: 'gravy', macros: null, unmatched: true }] };
  assert.equal(howSure(gap, {}), 'Without the gravy, so the real figure is higher');
  assert.equal(plateFacts(gap, {}).band, null);
  assert.equal(plateFacts({ ...ROAST, sized: false }, {}).band, null, 'a reading with no range behind it draws none');
});

test('nothing to guess: no band, no scale, and how many instead', () => {
  const burger = { sized: true, lines: [{ name: 'Double Cheeseburger', grams: 176, macros: { p: 26.2, c: 34, f: 26, kcal: 481 }, source: 'published by Arches: Double Cheeseburger (176 g)', basis: { kind: 'published', per: 'one', kcal: 481, brand: 'Arches', grams: 176, n: 1 } }] };
  const v = plateFacts(burger, {});
  assert.deepEqual([v.heading, v.how, v.band, v.scale, v.count.at], ['Published by Arches', 'Their own figure for one, 176 g', null, null, 1]);
  assert.equal(tunePlate(burger, { times: v.count.options[2].times }).macros.kcal, 962);
  const box = { sized: true, lines: [{ name: 'Wheat biscuit cereal', grams: 60, macros: { p: 7.4, c: 40, f: 0.8, kcal: 213 }, source: 'read from the label', fixed: true, basis: { kind: 'label', per: '100g', kcal: 355, said: true } }] };
  assert.equal(plateFacts(box, {}).how, 'Off the box: 355 kcal per 100 g. You said 60 g');
  assert.equal(plateFacts(box, setLineGrams(box, {}, 0, 80)).how, 'Off the box: 355 kcal per 100 g. You said 80 g');
  assert.deepEqual([countChoices(1), countChoices(3), countChoices(0.25)], [[0.5, 1, 2], [2, 3, 4], [0.25, 1, 2]]);
});

test('weighing is offered only when some of the food was weighed by eye', () => {
  assert.equal(canWeigh(ROAST.lines), true);
  assert.equal(canWeigh(ROAST.lines.map((x) => ({ ...x, fixed: true }))), false);
  assert.equal(canWeigh([l('beer', 375, 0.1, 140, 1, 11, 0, { drink: true })]), false);
});

test('a line\'s name is cut at a comma, never mid-word, and how it was sliced goes first', () => {
  assert.equal(shortName('Beef steak or roast, sliced, cooked medium-rare'), 'Beef steak or roast');
  assert.equal(shortName('Potato chunks, roasted in oil, skin on'), 'Potato chunks, roasted in oil');
  assert.equal(shortName('banana'), 'banana');
});

test('the two end figures never touch', () => {
  const [a, b] = endMarks(0.5, 0.52); assert.ok(b - a >= 0.149);
  const [c, d] = endMarks(0, 0.02); assert.ok(c >= 0.05 && d - c >= 0.149);
});

// ---- the replies he can tap, as they come from the reader

const item = (o) => ({ name: 'beef, roasted', find: 'Beef, roast', g: 120, low: 90, high: 150, by: 'eye', kcal: 176, p: 27, c: 0, f: 7.4, alc: 0, ...o });
const reply = (answers, more = {}) => readPlate({ name: 'Roast', items: [item(), item({ name: 'potato, roasted', find: 'Potato, roasted', kcal: 140, p: 2.5, c: 18, f: 6 })], question: 'Lean or fattier?', swing: 90, answers, ...more }, { photo: true, said: '' });
const LEAN = { say: 'lean', line: 0, kcal: 0, p: 0, c: 0, f: 0 };

test('good replies are kept, in order, about the line they name', () => {
  const r = reply([{ say: 'fattier', line: 0, kcal: 140, p: -2, c: 0, f: 10 }, LEAN]);
  assert.deepEqual(r.answers.map((x) => [x.say, x.line, x.kcal]), [['Lean', 0, 0], ['Fattier', 0, 82]], 'its own macros say 82, so 82 it is');
  assert.equal(r.question, 'Lean or fattier?');
});

test('replies that cannot be believed are dropped, and he types instead', () => {
  const bad = { 'none is as read': [{ ...LEAN, kcal: 10, f: 1 }, { say: 'fattier', line: 0, kcal: 90, f: 10 }], 'no such line': [LEAN, { say: 'fattier', line: 7, kcal: 90, f: 10 }], 'about two lines': [LEAN, { say: 'oily', line: 1, kcal: 90, f: 10 }], 'one only': [LEAN], 'takes off more than there is': [LEAN, { say: 'none', line: 0, kcal: -900, f: -100 }], 'not worth a tap': [LEAN, { say: 'salted', line: 0, kcal: 9, f: 1 }], junk: [null, 'x'], text: 'lean or fatty' };
  for (const [why, answers] of Object.entries(bad)) { const r = reply(answers); assert.equal(r.answers, undefined, why); assert.equal(r.question, 'Lean or fattier?', why); }
  assert.equal(reply([LEAN, { say: 'fattier', line: 0, kcal: 90, f: 10 }], { swing: 5 }).answers, undefined, 'no question, no replies');
  assert.equal(tapAnswers(undefined, []), null);
});

test('replies follow the line when a glass of water is dropped or a weight is corrected', () => {
  const r = readPlate({ name: 'x', items: [{ name: 'water', find: 'Water, tap', g: 250, by: 'eye', kcal: 0, p: 0, c: 0, f: 0 }, item()], question: 'Lean?', swing: 90, total: 240, answers: [{ ...LEAN, line: 1 }, { say: 'fattier', line: 1, kcal: 90, p: 0, c: 0, f: 10 }] }, { photo: true, said: '240 g' });
  assert.equal(r.components[r.answers[1].line].name, 'beef, roasted');
  assert.equal(r.answers[1].kcal, 180, 'twice the beef, twice the difference');
  assert.ok(r.components[0].fixed, 'the plate was weighed, so there is nothing left to weigh');
});

test('the range the Mac sends is the range the phone draws', () => {
  const r = reply([LEAN, { say: 'fattier', line: 0, kcal: 90, f: 10 }]);
  assert.deepEqual(tunePlate({ lines: r.components, answers: r.answers }, { a: 0 }).range, r.range);
  assert.deepEqual(kcalRange(r.components), r.range);
});

test('his plate is weighed once, the newer weight wins, and nonsense is refused', async () => {
  assert.deepEqual(await getPlateWeight(), { g: null, at: null });
  await setPlateWeight(640, '2026-12-28T01:00:00.000Z');
  await setPlateWeight(500, '2026-12-27T01:00:00.000Z');
  assert.equal((await getPlateWeight()).g, 640, 'an older phone does not undo a newer weighing');
  await assert.rejects(setPlateWeight(5), /between/);
  await setPlateWeight(null, '2026-12-28T02:00:00.000Z');
  assert.equal((await getPlateWeight()).g, null);
});
