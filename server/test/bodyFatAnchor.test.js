// A BODY FAT SAVED BY HIM IS STAMPED WITH THE DAY AND HIS WEIGHT THEN (22 Dec
// 2026), from the scale and not from the older weight on file. End to end: the
// numbers page's own route, the vault page, and the Undo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import express from 'express';

const root = mkdtempSync(path.join(tmpdir(), 'nova-fatanchor-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
mkdirSync(process.env.NOVA_DATA_DIR, { recursive: true });
const V = path.join(root, 'vault');
mkdirSync(path.join(V, 'Wiki/Health'), { recursive: true });
writeFileSync(path.join(V, 'Wiki/Health/Meal Prep Recipe Collection.md'), '---\nproteinFloorG: 180\ntargetKcal: 2480\nweightKg: 90\nheightCm: 180\n---\n# PART 1 — CORE DAILY MEALS\n');

const { compute } = await import('../lib/intake.js');
const { setIntake, getProfile } = await import('../lib/profile.js');
const { saveDay } = await import('../lib/healthData.js');
const { undoRecord } = await import('../lib/inbox.js');
const { localDateISO } = await import('../lib/localDate.js');
const { standingContext } = await import('../lib/bodyComp.js');
const { intakeRouter } = await import('../routes/intake.js');

const today = localDateISO();
const back = (n) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
const FACTS = { sex: 'male', age: 35, heightCm: 180, weightKg: 90, activity: 'moderate', goal: 'lose', pace: 'steady', eating: '', bodyFatPct: 20, bodyFatRange: [18, 22], bodyFatMethod: 'visual' };

const app = express();
app.use(express.json());
app.use('/api', intakeRouter(V));
const server = app.listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const apply = (change) => fetch(`http://127.0.0.1:${server.address().port}/api/intake/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ change }) }).then((r) => r.json());
test.after(() => server.close());

test('a pace change leaves the estimate on its own day and weight; the same band picked again moves it to the scale’s', async () => {
  await setIntake(V, { on: back(41), facts: FACTS, plan: compute(FACTS) });
  for (const [n, kg] of [[26, 89.4], [16, 88.9], [11, 88.2], [4, 88]]) await saveDay(back(n), { weightKg: kg });

  await apply({ pace: 'gentle' });
  let f = (await getProfile(V)).intake.facts;
  assert.deepEqual([f.bodyFatKg, f.bodyFatOn], [90, back(41)], 'saving something else today does not make the estimate today’s');
  assert.match(await standingContext(V), /about 18\.2% now/);

  const out = await apply({ bodyFatOn: today });
  f = (await getProfile(V)).intake.facts;
  assert.deepEqual([f.bodyFatPct, f.bodyFatKg, f.bodyFatOn], [20, 88, today], 'read today, so it goes with what he weighs now, not the 90 on file');
  assert.match(await standingContext(V), /Body fat: ~20% \(estimate 18-22%, visual guide\)/);

  await undoRecord(V, out.record.id);
  assert.equal((await getProfile(V)).intake.facts.bodyFatKg, 90);
});
