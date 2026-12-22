// THE PLAN ON THE PAGE (lib/onePlanView.js, routes/onePlan.js; mockup 147).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';

const root = mkdtempSync(path.join(tmpdir(), 'nova-planview-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
const V = path.join(root, 'vault');
mkdirSync(path.join(V, 'Wiki/Health'), { recursive: true });
const recipe = (n, name, kcal, p) => `## ${n}. ${name}\n**Macros:** ${p}g P / 20g C / 10g F / ${kcal} kcal\n**Serves:** 1\n\n### Ingredients\n- 100g beef mince\n\n### Method\n1. Cook it.\n\n---\n`;
writeFileSync(path.join(V, 'Wiki/Health/Meal Prep Recipe Collection.md'), `---\nproteinFloorG: 165\ntargetKcal: 2200\nweightKg: 90\nheightCm: 180\n---\n# PART 1 — CORE DAILY MEALS\n\n${recipe(1, 'Omelette', 640, 70)}${recipe(2, 'Big Kibble', 1200, 80)}${recipe(3, 'Works Burger', 550, 66)}${recipe(4, 'Tuna Bowl', 560, 60)}`);
const ROT = path.join(V, 'Wiki/Health/Daily Rotation.md');
writeFileSync(ROT, `---\ntype: rotation\nversion: 2\nslots:\n  breakfast:\n    - omelette\n  lunch:\n    - big-kibble\n    - works-burger\n  dinner:\n    - tuna-bowl\nfocus:\n  breakfast: omelette\n  lunch: big-kibble\n  dinner: tuna-bowl\n---\n# Daily Rotation\n`);
writeFileSync(path.join(V, 'Wiki/Profile.md'), `---\ntype: profile\nintake:\n  on: '2026-11-11'\n  facts: { sex: male, age: 35, heightCm: 180, weightKg: 90, activity: moderate, goal: lose, pace: steady }\n  plan: { tdee: 2700, targetKcal: 2200, proteinG: 165 }\n---\n# Profile\n`);

const { composeOnePlan, signOf } = await import('../lib/onePlan.js');
const { planView, decisionOf, whenWords, finishOf } = await import('../lib/onePlanView.js');
const { onePlanRouter } = await import('../routes/onePlan.js');
const { getPortionsDetail, setPortions, adjustPortions } = await import('../lib/portions.js');
const { undoRecord } = await import('../lib/inbox.js');
const { dishTitle, theDish, logName } = await import('../../src/dishTitle.js');

const m = (kcal, p) => ({ kcal, p, c: 0, f: 0 });
const dish = (id, name, macros, focus = false) => ({ id, name, macros, focus });
const rotation = () => ({
  order: ['preworkout', 'breakfast', 'lunch', 'dinner', 'extra-3'],
  labels: { preworkout: 'Pre-workout', breakfast: 'Meal 1', lunch: 'Meal 2', dinner: 'Meal 3', 'extra-3': 'Post-workout' },
  options: {
    preworkout: [dish('rice', 'Rice cakes with honey', m(150, 2), true)], breakfast: [dish('om', 'High Protein Baked Omelette', m(637, 69), true)],
    lunch: [dish('kib', 'Beef mince boy-kibble', m(1003, 80), true), dish('bur', 'Works Burger', m(552, 66))], dinner: [],
    'extra-3': [dish('smo', 'Almond Butter Blueberry Protein Smoothie', m(445, 40), true)],
  },
});
const plan = (over = {}) => composeOnePlan({
  today: '2026-12-23', phase: 'cut', targets: { kcal: 2200, protein: 165 }, deficit: 500, rotation: rotation(),
  schedule: { wednesday: 'a', thursday: 'b' }, routines: [{ id: 'a', name: 'Pull A', exercises: [] }, { id: 'b', name: 'Push B', exercises: [] }],
  foodDays: Array.from({ length: 9 }, (_, i) => ({ date: `2026-12-0${i + 1}`, entries: [{ source: 'scan', macros: m(700, 40) }] })),
  weight: { perWeekKg: -0.55, kg: 88, on: '2026-12-18', weighIns: 5 }, ...over,
});

test('the decision: the day that misses most, its pieces adding up before and after, and words for the buttons', () => {
  const d = decisionOf(plan(), { hour: 9 });
  assert.deepEqual([d.day.name, d.day.when, d.before.total, d.after.total], ['Pull A', 'today', 2935, 2039]);
  for (const side of [d.before, d.after]) assert.equal(side.segments.reduce((n, s) => n + s.kcal, 0), side.total, 'the bar is the number above it');
  assert.equal(d.before.segments.at(-1).est, true);
  assert.equal(d.head, 'As written, your plan is too big once dinner is counted.');
  assert.deepEqual(d.changes.map((c) => [c.title, c.days]), [['Works Burger', 'every day'], ['Leave out the smoothie', 'on training days']]);
  assert.deepEqual([d.yes, d.done.title, d.gap, d.fits], ['Change both', 'Both changed', '735 over 2,200', 'inside 2,200']);
  // the day is as good as eaten: the card is about the next one like it
  assert.equal(decisionOf(plan(), { hour: 22 }).day.when, 'tomorrow');
  assert.equal(decisionOf(plan({ phase: null, targets: {} })), null);
});

test('his no is heard by the card and by both agents, for that change and for a month', () => {
  const sign = signOf(plan().fix.changes);
  const p = plan({ declined: [{ sign, at: '2026-12-20T01:00:00Z' }] });
  assert.equal(decisionOf(p), null);
  assert.notEqual(p.move?.key, 'plan-over');
  assert.equal(p.passed.on, '2026-12-20');
  assert.equal(plan({ declined: [{ sign, at: '2026-11-01T01:00:00Z' }] }).move.key, 'plan-over', 'a month on, it may be raised again');
  assert.equal(plan({ declined: [{ sign: 'something else', at: '2026-12-20T01:00:00Z' }] }).move.key, 'plan-over');
});

test('the finish: near end, lean end, the spread, and honest words when it is not known', () => {
  const f = { pct: 14, kg: 83.7, toGoKg: 4.3, weeks: 4, by: '2027-01-15', low: 1, high: 6, reached: false, done: false, far: { pct: 12, kg: 81.8, weeks: 9 }, ratePerWeek: 0.55, measured: true, from: 88, on: '2026-12-18', span: [82, 85] };
  const v = finishOf(plan({ finish: f, bodyFat: { readPct: 20, readOn: '2026-11-11' } }), { weighIns: [{ on: '2026-11-26', kg: 89.4 }, { on: '2026-12-18', kg: 88 }] });
  assert.equal(v.head, '4.3 kg to go. Around mid January, then you build.');
  assert.equal(v.cap, '0.55 kg a week is about as fast as holds muscle. It could be any day now or the end of January: your body fat was read by eye.');
  assert.deepEqual([v.road.near.pct, v.road.far.pct, v.road.start.label], [14, 12, '89.4 on 26 Nov']);
  assert.match(finishOf(plan({ finish: { ...f, reached: true } })).head, /inside your 12 to 14% range/);
  assert.match(finishOf(plan({ finish: { ...f, reached: true, done: true } })).head, /^You are at 12%/);
  assert.equal(finishOf(plan()).state, 'unknown');
  assert.equal(finishOf(plan({ phase: 'gain', weight: { perWeekKg: 0.2, kg: 88, weighIns: 5 } })).road, null);
  assert.deepEqual(['2026-12-25', '2026-12-31', '2027-01-05', '2027-01-28'].map((d) => whenWords(d, '2026-12-23')), ['any day now', 'next week', 'early January', 'late January']);
});

test('the week draws every day against one line, and a freezer count is good for months', () => {
  const v = planView(plan({ fridge: { kib: { count: 4, at: '2026-12-09T01:00:00Z' } } }));
  assert.equal(v.week.length, 7);
  assert.ok(v.weekScale >= v.shapes.training.total);
  assert.deepEqual(v.shapes.rest.off, ['preworkout', 'extra-3']);
  assert.deepEqual(v.needs.find((n) => n.recipeId === 'kib').ask, { count: 4, on: '2026-12-09' });
  const frozen = planView(plan({ fridge: { kib: { count: 4, at: '2026-12-09T01:00:00Z', frozen: '2026-12-09T01:00:00Z' } } })).needs.find((n) => n.recipeId === 'kib');
  assert.deepEqual([frozen.ask, frozen.have], [null, 4]);
  assert.match(frozen.sub, /4 in the freezer/);
});

test('a frozen count keeps, a fresh one replaces it, and cooking more dates it from today', async () => {
  await setPortions(V, 'works-burger', 4, { name: 'Works Burger', frozen: true });
  assert.ok((await getPortionsDetail(V))['works-burger'].frozen);
  assert.match(readFileSync(path.join(V, 'Wiki/Health/Meal Prep Portions.md'), 'utf8'), /4 portions left \(frozen\)/);
  await adjustPortions(V, 'works-burger', -1);
  assert.ok((await getPortionsDetail(V))['works-burger'].frozen, 'eating one leaves the rest frozen');
  await adjustPortions(V, 'works-burger', 5);
  assert.equal((await getPortionsDetail(V))['works-burger'].frozen, undefined);
  const out = await setPortions(V, 'works-burger', 0);
  assert.equal(out.prior, 8);
});

const app = express(); app.use(express.json()); app.use('/api', onePlanRouter(V));
const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); test.after(() => server.close());
const call = (p, body) => fetch(`http://127.0.0.1:${server.address().port}/api${p}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}).then(async (r) => ({ s: r.status, b: await r.json() }));

test('his yes writes exactly what the card said and Undo puts it back; an old card writes nothing; his no is taken back', async () => {
  const v = (await call('/one-plan')).b;
  assert.ok(v.decision, JSON.stringify(v.failed));
  const before = readFileSync(ROT, 'utf8');
  const stale = await call('/one-plan/yes', { sign: 'lunch:focus:tuna-bowl:every' });
  assert.equal(stale.s, 409);
  assert.equal(stale.b.view.decision.sign, v.decision.sign);
  assert.equal(readFileSync(ROT, 'utf8'), before);
  const no = await call('/one-plan/no', { sign: v.decision.sign });
  assert.equal(no.b.view.decision, null);
  assert.equal((await call('/one-plan/no', { sign: v.decision.sign, undo: true })).b.view.decision.sign, v.decision.sign);
  const yes = await call('/one-plan/yes', { sign: v.decision.sign });
  assert.equal(yes.s, 200, JSON.stringify(yes.b));
  assert.equal(yes.b.view.decision, null);
  // whatever the engine chose, the rotation now holds exactly that
  for (const c of v.decision.changes) assert.equal(dishTitle(yes.b.rotation.slots[c.slot].name), c.title);
  assert.notEqual(readFileSync(ROT, 'utf8'), before);
  await undoRecord(V, yes.b.record.id);
  assert.equal((await call('/one-plan')).b.decision.sign, v.decision.sign);
});

test('a dish is named short enough for a button, and a name that does not shorten is said whole', () => {
  assert.deepEqual(['High Protein Baked Omelette', 'Rice cakes with banana and honey', 'YoPRO 20g Perform Mixed Berries pouch (175g)', 'Works Burger'].map(dishTitle), ['Baked Omelette', 'Rice cakes', 'YoPRO pouch', 'Works Burger']);
  assert.deepEqual(['Almond Butter Blueberry Protein Smoothie', 'Rice cakes with banana and honey', 'Classic Cheeseburger Meal Prep'].map(theDish), ['the smoothie', 'the rice cakes', 'the Classic Cheeseburger Meal Prep']);
  assert.deepEqual([logName('Rice cakes with honey'), logName('Works Burger')], ['rice cakes', 'Works Burger']);
});
