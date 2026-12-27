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

const { startFoodDescribe, getFoodScanJob } = await import('../lib/scanFood.js');
const { buildPlateBrief } = await import('../lib/plateBrief.js');
const { describeLocal } = await import('../lib/foodDescribeLocal.js');
const { buildRefinePrompt, previousPlate } = await import('../lib/foodRefine.js');
const { macrosFor } = await import('../lib/recipeFromVideo.js');
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const WORDS = '1 scoop of Quandong ice cream and 1 scoop of Honey & Fig ice cream from the corner shop';
// foods no table lists, so the reader's own figure is all there is
const ONE = { name: 'zorblat, quandong', find: 'Zorblat', g: 80, low: 70, high: 90, by: 'count', kcal: 242, p: 4, c: 25, f: 14, alc: 0 };
const TWO = { name: 'zorblat, honey and fig', find: 'Zorblat', g: 80, low: 70, high: 90, by: 'count', kcal: 226, p: 4, c: 30, f: 10, alc: 0 };
const plate = (items, more = {}) => JSON.stringify({ name: 'Two scoops', items, question: '', swing: 0, ...more });
const envelope = (result) => JSON.stringify({ type: 'result', result, is_error: false, duration_ms: 5 });
const noMatch = async () => null;

async function run(replies, { lookup = noMatch, text = WORDS, ...deps } = {}) {
  await writeFile(path.join(root, 'n'), '0');
  for (const [i, r] of replies.entries()) await writeFile(path.join(root, `reply-${i + 1}`), r);
  const id = startFoodDescribe(text, { lookup, retryMs: 1, known: [], ...deps });
  for (let i = 0; i < 200; i++) {
    const j = getFoodScanJob(id);
    if (j.status !== 'running') return { job: j, runs: Number(await readFile(path.join(root, 'n'), 'utf8')) };
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('job never settled');
}

test('the brief asks for weights, the table\'s words, rough figures and alcohol', () => {
  const p = buildPlateBrief({ said: WORDS });
  assert.match(p, /- g: your best single figure for the weight eaten/);
  assert.match(p, /- find: the same food written the way the Australian food table writes it/);
  assert.match(p, /- kcal, p, c, f, alc: your own figures PER 100 GRAMS/);
  assert.match(p, new RegExp(WORDS.replace(/[&]/g, '.')));
  assert.doesNotMatch(p, /Read tool/, 'no photo, so nothing to open');
});

test('a normal entry is priced by the table, beer and all', async () => {
  const { job } = await run([envelope(JSON.stringify({ name: 'Steak and a beer', question: '', swing: 0, items: [
    { name: 'rump steak, grilled', find: 'Beef, steak, rump, lean, grilled, no added fat', g: 250, low: 250, high: 250, by: 'words', kcal: 180, p: 30, c: 0, f: 6, alc: 0 },
    { name: 'full strength beer, one can', find: 'Beer, full strength', g: 375, low: 375, high: 375, by: 'words', kcal: 42, p: 0.4, c: 3, f: 0, alc: 3.8 },
  ] }))], { text: '250 g rump steak and a can of beer' });
  assert.equal(job.result.components.length, 2);
  assert.match(job.result.components[0].source, /Australian food table: Beef/);
  assert.ok(job.result.components[1].macros.kcal > 125, 'a can of beer was 60 before its alcohol counted');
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
  const { job } = await run([envelope(plate([ONE, { name: 'zorblat topping', find: 'Zorblat', g: 20 }]))]);
  const line = job.result.components.find((c) => c.name === 'zorblat topping');
  assert.equal(line.unmatched, true);
  assert.equal(line.macros, null);
  assert.deepEqual(job.result.unmatched, ['zorblat topping']);
  assert.match(job.result.question, /No figures found for zorblat topping, so the total leaves it out/);
});

test('an impossible figure is refused, not logged', async () => {
  const { job } = await run([envelope(plate([ONE, { ...TWO, p: 50, c: 60, f: 20 }]))]);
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

  const bare = await run([envelope(plate([{ name: 'zorblat', find: 'Zorblat', g: 10 }]))]);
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
