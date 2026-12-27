// The describe lane end to end with a scripted Claude. Isolation FIRST: a temp
// data dir and a stub CLI, set before anything is imported.
//
// 27 Dec 2026: a dessert the food database does not list. Claude broke it down
// correctly in three seconds, both parts were thrown away for want of a match,
// and the card said "Claude was unavailable" over lines of 0 kcal.
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-fd-'));
const dataDir = path.join(root, 'data');
await mkdir(path.join(dataDir, 'food-log'), { recursive: true });
// each run takes the next reply: reply-1, reply-2, ... ("exit:<words>" fails)
const stub = path.join(root, 'claude-stub.sh');
await writeFile(stub, `#!/bin/sh
[ "$1" = "-p" ] || exit 0 # the server's own --help check is not a run
n=$(cat "${root}/n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "${root}/n"
f="${root}/reply-$n"
case "$(head -c 5 "$f")" in exit:) tail -c +6 "$f" >&2; exit 1;; esac
cat "$f"
`, { mode: 0o755 });
process.env.NOVA_DATA_DIR = dataDir;
process.env.CLAUDE_BIN = stub;

import test from 'node:test';
import assert from 'node:assert/strict';

const { startFoodDescribe, getFoodScanJob, buildDescribePrompt } = await import('../lib/scanFood.js');
const { describeLocal } = await import('../lib/foodDescribeLocal.js');
const { buildRefinePrompt, previousPlate } = await import('../lib/foodRefine.js');
const { macrosFor } = await import('../lib/recipeFromVideo.js');
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const WORDS = '1 scoop of Quandong ice cream and 1 scoop of Honey & Fig ice cream from the corner shop';
const ONE = { name: 'gelato, quandong', grams: 80, per100g: { p: 4, c: 25, f: 14 } };
const TWO = { name: 'gelato, honey and fig', grams: 80, per100g: { p: 4, c: 30, f: 10 } };
const plate = (components, more = {}) => JSON.stringify({ name: 'Two scoops', components, confidence: 'high', question: '', ...more });
const envelope = (result) => JSON.stringify({ type: 'result', result, is_error: false, duration_ms: 5 });
const noMatch = async () => null;

async function run(replies, { lookup = noMatch, text = WORDS, ...deps } = {}) {
  await writeFile(path.join(root, 'n'), '0');
  for (const [i, r] of replies.entries()) await writeFile(path.join(root, `reply-${i + 1}`), r);
  const id = startFoodDescribe(text, { lookup, retryMs: 1, ...deps });
  for (let i = 0; i < 200; i++) {
    const j = getFoodScanJob(id);
    if (j.status !== 'running') return { job: j, runs: Number(await readFile(path.join(root, 'n'), 'utf8')) };
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('job never settled');
}

test('the prompt asks for the fallback figure the arithmetic has always been able to use', () => {
  assert.match(buildDescribePrompt(WORDS), /per100g: \{p, c, f\}/);
  assert.match(buildDescribePrompt(WORDS), /\{name, grams, per100g\}/);
});

test('foods the database does not list are estimated and labelled, never zero, and Claude is not blamed', async () => {
  const { job, runs } = await run([envelope(plate([ONE, TWO]))]);
  assert.equal(job.status, 'ready');
  assert.equal(runs, 1);
  assert.equal(job.result.fallback, undefined, 'Claude answered, so its answer is used');
  assert.equal(job.result.components.length, 2);
  assert.ok(job.result.macros.kcal > 350 && job.result.macros.kcal < 450, `got ${job.result.macros.kcal}`);
  for (const c of job.result.components) { assert.equal(c.sourced, false); assert.match(c.source, /estimated/); }
  assert.equal(job.result.confidence, 'low');
  assert.match(job.result.question, /these are estimates/);
  assert.doesNotMatch(JSON.stringify(job.result), /unavailable/i);
});

test('a part nobody has figures for is shown and named, never left out in silence', async () => {
  const { job } = await run([envelope(plate([ONE, { name: 'mystery topping', grams: 20 }]))]);
  const line = job.result.components.find((c) => c.name === 'mystery topping');
  assert.equal(line.unmatched, true);
  assert.equal(line.macros, null);
  assert.deepEqual(job.result.unmatched, ['mystery topping']);
  assert.match(job.result.question, /No figures found for mystery topping, so the total leaves it out/);
});

test('an impossible figure is refused, not logged', async () => {
  const { job } = await run([envelope(plate([ONE, { ...TWO, per100g: { p: 50, c: 60, f: 20 } }]))]);
  assert.deepEqual(job.result.unmatched, [TWO.name]);
});

test('one crash or one unreadable reply is retried and he never sees it', async () => {
  for (const first of ['exit:segfault', envelope('Sorry, here is what I think.'), envelope(plate([]))]) {
    const { job, runs } = await run([first, envelope(plate([ONE, TWO]))]);
    assert.equal(runs, 2);
    assert.equal(job.result.fallback, undefined);
    assert.ok(job.result.macros.kcal > 350);
  }
});

test('when Claude really cannot answer, the card names the real reason', async () => {
  const limit = await run([envelope("You've hit your session limit · resets 7pm")]);
  assert.equal(limit.runs, 1, 'a usage limit is not asked twice');
  assert.match(limit.job.result.note, /^Claude's usage limit is used up for now\. Not found in your own log: Quandong ice cream, /);

  const odd = await run([envelope('no idea'), envelope('no idea')]);
  assert.equal(odd.runs, 2);
  assert.match(odd.job.result.note, /^Claude answered, but not in a form Nova could read/);

  const bare = await run([envelope(plate([{ name: 'x food', grams: 10 }]))]);
  assert.match(bare.job.result.note, /^Neither the food database nor Claude had figures for this/);
});

test('"&" stays inside a name unless his log knows one side of it', async () => {
  const whole = await describeLocal(WORDS, { lookup: noMatch });
  assert.deepEqual(whole.components.map((c) => c.name), ['Quandong ice cream', 'Honey & Fig ice cream from the corner shop']);
  await writeFile(path.join(dataDir, 'food-log', '2026-12-20.json'), JSON.stringify({ date: '2026-12-20', entries: [{ id: 'a', name: '2 eggs', macros: { p: 12, c: 1, f: 10, kcal: 146 } }] }));
  const split = await describeLocal('2 eggs & toast', { lookup: noMatch, days: 3650 });
  assert.deepEqual(split.components.map((c) => c.name), ['eggs', 'toast']);
});

test('answering about an unpriced line asks for its figures instead of keeping a zero', () => {
  const prev = previousPlate({ name: 'Gelato', lines: [{ name: 'Fig ice cream', macros: null, unmatched: true }] });
  const p = buildRefinePrompt({ name: 'Gelato', lines: prev.lines, correction: 'one medium scoop' });
  assert.match(p, /0\. Fig ice cream — NO FIGURES YET/);
  assert.match(p, /marked NO FIGURES YET: never keep it/);
});

test('an imported recipe names an ingredient its macros leave out', async () => {
  const got = await macrosFor({ servings: 2, ingredients: [{ name: 'rice', grams: 200 }, { name: 'odd paste', grams: 30 }] },
    { compute: async () => ({ macros: { p: 10, c: 100, f: 2, kcal: 458 }, unsourced: 0, missed: [{ name: 'odd paste', grams: 30 }] }) });
  assert.match(got.source, /Not counted, no figures found: odd paste/);
});
