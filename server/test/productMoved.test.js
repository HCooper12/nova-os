// A RECIPE HIS LABEL MOVED (mockup 141 frame 5, approved 19 Dec 2026): the
// page says what each number was, for three days, while the recipe still
// holds what the choice made it, and never for a choice he undid.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
process.env.NOVA_DATA_DIR = mkdtempSync(path.join(tmpdir(), 'nova-moved-'));
const test = (await import('node:test')).default;
const assert = (await import('node:assert/strict')).default;
const { movedBy } = await import('../routes/products.js');

const now = Date.parse('2026-12-19T06:00:00Z');
const lasagna = { id: 'easy-meal-prep-lasagna', macros: { p: 43.5, c: 38.4, f: 16.2, kcal: 464 } };
const state = { ingredients: { 'beef mince': { uses: 10, own: 0, usual: { id: 'w', name: 'Woolworths Lean Beef Mince' } } } };
const rec = (over = {}) => ({
  id: 'r1', kind: 'recipe-products', status: 'filed', createdAt: '2026-12-19T05:00:00Z',
  undoData: { key: 'beef mince', edits: [{ id: 'thick-beef-sliders', altId: null, was: { p: 1 }, now: { p: 2 } }, { id: 'easy-meal-prep-lasagna', altId: null, was: { p: 49.2, c: 38.4, f: 12.2, kcal: 456 }, now: { p: 43.5, c: 38.4, f: 16.2, kcal: 464 } }] },
  ...over,
});

test('the newest choice that moved this recipe, with what it was and where the label counts', async () => {
  const m = await movedBy(lasagna, state, { now, list: [rec()] });
  assert.equal(m.recordId, 'r1');
  assert.deepEqual(m.was, { p: 49.2, c: 38.4, f: 12.2, kcal: 456 });
  assert.equal(m.key, 'beef mince');
  assert.equal(m.uses, 10);
});

test('nothing once he undid it, once the recipe moved again, or after three days', async () => {
  assert.equal(await movedBy(lasagna, state, { now, list: [rec({ status: 'undone' })] }), null);
  assert.equal(await movedBy({ ...lasagna, macros: { ...lasagna.macros, kcal: 470 } }, state, { now, list: [rec()] }), null);
  assert.equal(await movedBy(lasagna, state, { now: now + 4 * 86400000, list: [rec()] }), null);
  // a version's move is not the recipe's
  const alt = rec({ undoData: { key: 'beef mince', edits: [{ id: 'easy-meal-prep-lasagna', altId: 'double', was: { p: 1 }, now: { p: 2 } }] } });
  assert.equal(await movedBy(lasagna, state, { now, list: [alt] }), null);
});
