// WHAT THE FOOD LOG CAN SAY (lib/foodRead.js, 22 Dec 2026). A half-logged day
// averaged in told him he was "eating half your protein".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fullyLogged, readFood, foodReadText } from '../lib/foodRead.js';

const day = (date, p, kcal, floorMet = false) => ({ date, p, kcal, floorMet, targetKcal: 2200 });

test('a yoghurt is not a day: only a fully logged day counts, and the others are named', () => {
  assert.equal(fullyLogged(day('2026-12-04', 15, 150)), false);
  assert.equal(fullyLogged(day('2026-12-07', 25, 650)), false);
  assert.equal(fullyLogged(day('2026-12-08', 170, 2150)), true);
  assert.equal(fullyLogged({ kcal: 1050 }), true, 'no target that day: 1,000 kcal is the bar');
  const days = [day('2026-12-01', 170, 2200, true), day('2026-12-02', 150, 2100), day('2026-12-03', 168, 2150, true), day('2026-12-04', 15, 150), day('2026-12-05', 140, 2000), day('2026-12-06', 172, 2300, true)];
  const r = readFood(days, { today: '2026-12-07' });
  assert.deepEqual([r.full.length, r.part.length, r.avg.p, r.met], [5, 1, 160, 3], 'with the yoghurt in, the average would read 136 g');
  const text = foodReadText(days, { today: '2026-12-07', window: 14 });
  assert.match(text, /5 full days, average 160 g protein and 2,150 kcal; the protein floor was met on 3\./);
  assert.match(text, /Partly logged, so they say nothing about what he ate: 4 Dec\. Never average them or call them short\./);
  assert.doesNotMatch(text, /Nothing logged since/);
});

test('too few full days is not an average, and a silence is unknown, never zero', () => {
  const text = foodReadText([day('2026-12-12', 170, 2150, true), day('2026-12-14', 60, 800)], { today: '2026-12-22', window: 14 });
  assert.match(text, /only 1 full day \(12 Dec: 170 g, 2,150 kcal\), too few to judge/);
  assert.match(text, /Nothing logged since 14 Dec\. Those days are unknown, never zero\./);
  assert.match(foodReadText([{ date: '2026-12-20', p: null, kcal: null }], { today: '2026-12-22', window: 14 }), /nothing was logged\. That is a gap in the log, never days he ate nothing/);
  // today is not over, so it is never one of the days judged
  assert.equal(readFood([day('2026-12-22', 200, 2300, true)], { today: '2026-12-22' }).full.length, 0);
});
