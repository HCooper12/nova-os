import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSourceLabel, readFacts, readKcal, lineMacros, lineName, linesWord } from '../../src/foodReadFacts.js';

test('source label says only what is known', () => {
  assert.equal(readSourceLabel({ fillSource: 'scan' }), 'Read from your photo');
  assert.equal(readSourceLabel({ fillSource: 'scan', extra: { barcode: '93' } }), 'Read from the barcode');
  assert.equal(readSourceLabel({ fillSource: 'barcode' }), 'Read from the barcode');
  assert.equal(readSourceLabel({ fillSource: 'described' }), 'Read from your words');
});

test('no name or no source means no read card', () => {
  assert.equal(readFacts({ name: '', fillSource: 'scan' }), null);
  assert.equal(readFacts({ name: '  ', fillSource: 'scan' }), null);
  assert.equal(readFacts({ name: 'Toast', fillSource: null }), null);
  assert.equal(readFacts({ name: 'Toast', fillSource: 'manual' }), null);
});

test('frame 8: the stir-fry read', () => {
  const r = readFacts({ name: 'Beef and vegetable stir-fry with corn cob', p: '39', c: '39', f: '14', kcal: '417', fillSource: 'scan', lineCount: 4 });
  assert.equal(r.source, 'Read from your photo');
  assert.equal(r.count, '4 lines');
  assert.deepEqual(r.nums.map((n) => `${n.value} ${n.unit}`), ['39 g protein', '417 kcal', '39 g carbs', '14 g fat']);
  assert.equal(r.addLabel, 'Add');
  assert.equal(r.addKcal, '· 417 kcal');
});

test('kcal falls back to the macros sum, as Add does', () => {
  assert.equal(readKcal({ p: '10', c: '10', f: '10', kcal: '' }), 170);
  assert.equal(readKcal({ p: '10', c: '10', f: '10', kcal: '300' }), 300);
});

test('line count is plural-aware and absent for a single read', () => {
  assert.equal(linesWord(1), '1 line');
  assert.equal(readFacts({ name: 'Apple', fillSource: 'barcode', p: 0, c: 20, f: 0, kcal: 80, lineCount: 0 }).count, null);
});

test('line wording matches the mockup', () => {
  assert.equal(lineMacros('32P · 205 kcal'), '32 g protein · 205 kcal');
  assert.equal(lineName({ name: 'beef, sirloin strips, cooked', grams: 120 }), 'beef, sirloin strips, cooked, 120 g');
  assert.equal(lineName({ name: 'sauce' }), 'sauce');
});
