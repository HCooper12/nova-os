// WHEN HE ATE, OR ONLY WHEN HE TYPED IT (lib/mealTimes.js, 22 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dir = mkdtempSync(path.join(tmpdir(), 'nova-mealtimes-'));
process.env.NOVA_DATA_DIR = dir;
const { timesAreMeals } = await import('../lib/mealTimes.js');
const { foodPatternsContext } = await import('../lib/foodPatterns.js');

const at = (...times) => times.map((time) => ({ name: 'x', time, macros: { kcal: 400, p: 30, c: 0, f: 0 } }));

test('a day logged as he ate is meal times; a day typed in together is not', () => {
  assert.equal(timesAreMeals(at('08:10', '13:05', '19:40')), true);
  assert.equal(timesAreMeals(at('08:10', '13:05', '13:06', '19:40')), true, 'one pair logged together at lunch is still lunch');
  assert.equal(timesAreMeals(at('22:41', '22:42', '22:44', '22:48')), false, 'typed in together at night');
  assert.equal(timesAreMeals(at('10:30', '21:10', '21:10', '21:10', '22:10')), false, 'one real time, the rest at once');
  assert.equal(timesAreMeals(at('13:10', '23:30')), false, 'two times are not the shape of a day');
  assert.equal(timesAreMeals([{ name: 'x' }]), false);
});

test('Coach is told the times are not known, and not to talk about them, when most days were typed in together', async () => {
  mkdirSync(path.join(dir, 'food-log'), { recursive: true });
  const day = (n, entries) => { const d = new Date(); d.setDate(d.getDate() - n); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; writeFileSync(path.join(dir, 'food-log', `${iso}.json`), JSON.stringify({ date: iso, entries })); };
  for (let n = 1; n <= 8; n++) day(n, at('22:51', '22:52', '22:54'));
  const typed = await foodPatternsContext({ days: 21 });
  assert.match(typed, /WHEN he eats is NOT KNOWN: only 0 of 8 logged days/);
  assert.doesNotMatch(typed, /First meal averages|before 3pm/);
  assert.match(typed, /Eats repeatedly: x/, 'what he eats is still known');
  for (let n = 1; n <= 8; n++) day(n, at('08:00', '13:00', '19:00'));
  const lived = await foodPatternsContext({ days: 21 });
  assert.match(lived, /First meal averages 8:00 across 8 days logged as he ate/);
  assert.match(lived, /Protein timing: 67% before 3pm/);
  assert.doesNotMatch(lived, /NOT KNOWN/);
});
