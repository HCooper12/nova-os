// Recurring-food → recipe-bank suggestions. Temp data dir + vault BEFORE imports.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-foodsuggest-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-foodsuggest-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';

const { runFoodSuggestions } = await import('../lib/foodSuggest.js');
const { listRecords } = await import('../lib/inboxStore.js');

const RECIPE_FILE = `# PART 1 — CORE DAILY MEALS

## 1. Known Meal

**Macros:** 20g P / 30g C / 10g F / 300 kcal

### Ingredients
- something

### Method
1. do it

---

# PART 2 — ROTATION / SWAP MEALS

# PART 3 — TREATS
`;

const logDir = path.join(dataDir, 'food-log');
const day = (date, names) => writeFile(
  path.join(logDir, `${date}.json`),
  JSON.stringify({ date, entries: names.map((name, i) => ({ id: `${date}-${i}`, time: '10:00', name, macros: { p: 10, c: 20, f: 5, kcal: 160 } })) })
);

test.before(async () => {
  await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });
  await writeFile(path.join(vault, 'Wiki/Health/Meal Prep Recipe Collection.md'), RECIPE_FILE);
  await mkdir(logDir, { recursive: true });
  // "New Snack" ×3 (should be proposed), "Known Meal" ×3 (excluded — it's a recipe),
  // "Rare Thing" ×1 (below the threshold).
  await day('2026-07-10', ['New Snack', 'Known Meal', 'Rare Thing']);
  await day('2026-07-13', ['New Snack', 'Known Meal']);
  await day('2026-07-16', ['New Snack', 'Known Meal']);
});

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

test('proposes a recurring off-plan food, excluding recipes and rare items', async () => {
  const res = await runFoodSuggestions(vault);
  assert.equal(res.proposed, 1, 'only the recurring, non-recipe item');
  const rec = res.records[0];
  assert.equal(rec.decision.payload.name, 'New Snack');
  assert.equal(rec.kind, 'food-suggestion');
  assert.equal(rec.decision.route, 'recipe', 'approval routes to a recipe insert');
  assert.equal(rec.decision.payload.category, 'ROTATION / SWAP MEALS');
  assert.ok(rec.decision.reason.includes('3 times'), 'reason cites how often');

  const filed = (await listRecords()).filter((r) => r.kind === 'food-suggestion');
  assert.equal(filed.length, 1);
});

test('never re-proposes the same item on a later run', async () => {
  const res = await runFoodSuggestions(vault);
  assert.equal(res.proposed, 0, 'already proposed once → no repeat, even after dismissal');
});

test('describe-it brief: name and weigh the parts, never recall totals', async () => {
  const { buildPlateBrief } = await import('../lib/plateBrief.js');
  const p = buildPlateBrief({ said: '1 large movie popcorn from Village Cinemas' });
  assert.match(p, /1 large movie popcorn from Village Cinemas/);
  assert.match(p, /Australian food and serving sizes unless he says otherwise/);
  // Asking the model to recall totals is what produced 1050 kcal/50g then 940/36g
  // for one pizza. It supplies WEIGHTS; code does the arithmetic.
  assert.match(p, /what each part WEIGHS/);
  assert.match(p, /Do not scale them: Nova does that from g/);
  assert.doesNotMatch(p, /total calories|add up the calories/i);
  assert.match(p, /Output ONLY a JSON object: \{"name": "\.\.\.", "items": \[\.\.\.\], "question": "\.\.\.", "swing": 0, "answers": \[\]\}/);
});

test('describe-it refuses input too thin or too long to be honest about', async () => {
  const { startFoodDescribe } = await import('../lib/scanFood.js');
  assert.throws(() => startFoodDescribe('ok'), /few more words/);
  assert.throws(() => startFoodDescribe('x'.repeat(601)), /under 600 characters/);
});


test('a dismissed food asks once more only after 60 days AND a doubled habit — then never again', async () => {
  const DAY = 86_400_000;
  const { updateRecord } = await import('../lib/inboxStore.js');
  const rec = (await listRecords()).find((r) => r.kind === 'food-suggestion' && r.decision.payload.name === 'New Snack');
  assert.equal(rec.decision.payload.count, 3, 'the count rides the payload');
  const t0 = Date.now();
  await updateRecord(rec.id, { status: 'discarded', discardedAt: new Date(t0).toISOString(), declineReason: 'a snack, not a recipe' });

  assert.equal((await runFoodSuggestions(vault, { now: t0 + 30 * DAY })).proposed, 0, 'inside the cooldown a no is a no');
  assert.equal((await runFoodSuggestions(vault, { now: t0 + 61 * DAY })).proposed, 0, 'after it, the same three logs are not a changed habit');

  // he now eats it twice as often as the bar that prompted the first ask
  await day('2026-07-19', ['New Snack']);
  await day('2026-07-22', ['New Snack']);
  await day('2026-07-25', ['New Snack']);
  const res = await runFoodSuggestions(vault, { now: t0 + 61 * DAY });
  assert.equal(res.proposed, 1, 'a doubled habit earns exactly one more ask');
  assert.match(res.records[0].decision.reason, /You passed on this on \d{1,2} \w{3,4}(?: \d{4})? \("a snack, not a recipe"\); the number behind it has moved from 3 to 6, so asking once more/);
  assert.equal(res.records[0].decision.payload.count, 6);

  // he says no again → a standing no, however often he eats it
  await updateRecord(res.records[0].id, { status: 'discarded', discardedAt: new Date(t0 + 61 * DAY).toISOString() });
  await day('2026-07-28', ['New Snack']);
  await day('2026-07-31', ['New Snack']);
  await day('2026-08-03', ['New Snack']);
  await day('2026-08-06', ['New Snack']);
  await day('2026-08-09', ['New Snack']);
  await day('2026-08-12', ['New Snack']);
  assert.equal((await runFoodSuggestions(vault, { now: t0 + 200 * DAY })).proposed, 0, 'twice declined is a standing no');
});

test('a food he said he will not eat is never offered, however often it is logged', async () => {
  await writeFile(path.join(vault, 'Wiki/Profile.md'), "# Profile\n\n## Fuel\n\n- Won't eat Vegemite or possibly Brussels sprouts. (said 2026-10-26)\n", 'utf8');
  await day('2026-08-13', ['Vegemite Toast']);
  await day('2026-08-14', ['Vegemite Toast']);
  await day('2026-08-15', ['Vegemite Toast']);
  const res = await runFoodSuggestions(vault);
  assert.ok(!res.records.some((r) => /Vegemite/.test(r.decision.payload.name)));
  await rm(path.join(vault, 'Wiki/Profile.md'));
});

test('a small food keeps its decimals on the way to the recipe bank', async () => {
  const small = (date) => writeFile(path.join(logDir, `${date}.json`), JSON.stringify({ date, entries: [{ id: `${date}-s`, time: '10:00', name: 'Salted snap (1 piece)', macros: { p: 0.6, c: 0.3, f: 0.1, kcal: 4 } }] }));
  for (const d of ['2027-03-01', '2027-03-04', '2027-03-08']) await small(d);
  const res = await runFoodSuggestions(vault, { now: Date.parse('2027-03-09T10:00:00') });
  const rec = res.records.find((r) => /Salted snap/.test(r.text));
  assert.ok(rec, 'it is offered');
  assert.deepEqual(rec.decision.payload.macros, { p: 0.6, c: 0.3, f: 0.1, kcal: 4 });
});
