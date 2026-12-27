// The photo lane end to end with a scripted Claude: what is asked of it, what is
// done with its answer, and what happens when it fails. The arithmetic itself is
// pinned in plateRead.test.js. Isolation FIRST: a temp data dir and a stub CLI,
// set before anything is imported.
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-photodb-'));
const dataDir = path.join(root, 'data');
await mkdir(dataDir, { recursive: true });
// each run takes the next reply and keeps the arguments it was called with
const stub = path.join(root, 'claude-stub.sh');
await writeFile(stub, `#!/bin/sh
[ "$1" = "-p" ] || exit 0
n=$(cat "${root}/n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "${root}/n"
printf '%s\\n' "$@" > "${root}/args-$n"
f="${root}/reply-$n"
case "$(head -c 5 "$f")" in exit:) tail -c +6 "$f" >&2; exit 1;; esac
cat "$f"
`, { mode: 0o755 });
process.env.NOVA_DATA_DIR = dataDir;
process.env.CLAUDE_BIN = stub;

import test from 'node:test';
import assert from 'node:assert/strict';

const { startFoodScan, getFoodScanJob } = await import('../lib/scanFood.js');
const { foodRecordFromScan } = await import('../lib/telegram.js');
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const envelope = (result) => JSON.stringify({ type: 'result', result, is_error: false, duration_ms: 5 });
const reply = (o) => envelope(JSON.stringify({ name: 'Chicken rice', question: '', swing: 0, ...o }));
const RICE = { name: 'jasmine rice, cooked', find: 'Rice, white, cooked', g: 200, low: 160, high: 240, by: 'eye', kcal: 130, p: 2.7, c: 28, f: 0.3, alc: 0 };
const THIGH = { name: 'chicken thigh, roasted', find: 'Chicken, thigh, lean, roasted, no added fat', g: 180, low: 150, high: 210, by: 'eye', kcal: 185, p: 25, c: 0, f: 9, alc: 0 };
const SAUCE = { name: 'zorblat sauce', find: 'Zorblat', g: 40, low: 25, high: 60, by: 'eye', kcal: 115, p: 2, c: 15, f: 5, alc: 0 };

async function scan(replies, { note = '', mode = 'auto', ...deps } = {}) {
  await writeFile(path.join(root, 'n'), '0');
  for (const [i, r] of replies.entries()) await writeFile(path.join(root, `reply-${i + 1}`), r);
  const work = await mkdtemp(path.join(root, 'work-'));
  const id = startFoodScan(mode, [path.join(work, 'photo-1.jpg')], work, note, { retryMs: 1, known: [], ...deps });
  for (let i = 0; i < 300; i++) {
    const j = getFoodScanJob(id);
    if (j.status !== 'running') return { job: j, runs: Number(await readFile(path.join(root, 'n'), 'utf8')), args: (n = 1) => readFile(path.join(root, `args-${n}`), 'utf8') };
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('job never settled');
}

test('a meal photo: every line is priced by code and the total is their sum', async () => {
  const { job, runs, args } = await scan([reply({ items: [THIGH, RICE, SAUCE] })]);
  assert.equal(job.status, 'ready', job.error || '');
  assert.equal(runs, 1);
  const r = job.result;
  assert.equal(r.components.length, 3);
  assert.equal(r.macros.kcal, r.components.reduce((a, c) => a + c.macros.kcal, 0));
  assert.match(r.components[0].source, /^Australian food table: Chicken, thigh/);
  assert.match(r.components[2].source, /^estimated, not matched/);
  assert.match(r.sourceNote, /^2 of 3 parts checked against the Australian food table/);
  const asked = await args();
  assert.match(asked, /what each part WEIGHS/);
  assert.match(asked, /photo-1\.jpg/);
});

test('the exact version is asked for, never a name that can point at two models in a day', async () => {
  await writeFile(path.join(dataDir, 'model-prefs.json'), JSON.stringify({ lanes: { 'scan-food-meal': { model: 'opus' } } }));
  // the last weekly check happened to land on the older one
  await writeFile(path.join(dataDir, 'model-watch.json'), JSON.stringify({ checkedAt: 'x', resolved: { opus: { id: 'claude-opus-7-5' } }, changes: [{ alias: 'opus', from: 'claude-opus-7-5', to: 'claude-opus-7-10', at: 'x' }] }));
  const { args } = await scan([reply({ items: [RICE] })]);
  const a = (await args()).split('\n');
  assert.equal(a[a.indexOf('--model') + 1], 'claude-opus-7-10');
});

test('a crash or an unreadable reply is tried once more, by the plain model name; a usage limit is not', async () => {
  const again = await scan(['exit:model not found', reply({ items: [RICE] })]);
  assert.equal(again.job.status, 'ready');
  assert.equal(again.runs, 2);
  const a = (await again.args(2)).split('\n');
  assert.equal(a[a.indexOf('--model') + 1], 'opus');
  const limit = await scan([envelope("You've hit your session limit · resets 7pm")]);
  assert.equal(limit.runs, 1);
  assert.equal(limit.job.status, 'error');
  assert.match(limit.job.error, /usage limit/);
});

test('his words ride with the photo, and figures Nova holds are offered by id', async () => {
  const known = [{ id: 'k0', kind: 'published', brand: 'Arches', name: 'Double Stack', grams: 176, serve: '176 g', macros: { p: 26, c: 34, f: 26, kcal: 481 }, tok: ['double', 'stack'], brandTok: ['arche'] }];
  const { job, args } = await scan([reply({ items: [{ name: 'Double Stack', brand: 'Arches', known: 'k0', n: 0.5, g: 90, by: 'eye' }] })], { note: 'half an Arches double stack', known });
  const asked = await args();
  assert.match(asked, /half an Arches double stack/);
  assert.match(asked, /k0 \| Arches Double Stack/);
  assert.match(asked, /Never search for plain or home-cooked food\. Nova holds the menus of Arches/);
  assert.match(asked, /search only when the item or the size he had is not in the list above/);
  assert.equal(job.result.macros.kcal, 241);
});

test('THE BOX BEATS THE LISTING: a label read in the photo is kept when a barcode is in view too', async () => {
  const label = { per: '100g', serveG: 31, kj: 1480, kcal: 355, p: 12.4, c: 65.9, f: 1.3 };
  const wrong = async () => ({ name: 'Wheat biscuits (per 100g)', title: 'Wheat biscuits', macros: { p: 3.8, c: 20.4, f: 3.8, kcal: 140 }, per100: { p: 3.8, c: 20.4, f: 3.8, kcal: 140 }, source: 'Open Food Facts' });
  const biscuit = { name: 'wheat biscuits', find: 'Breakfast cereal, whole wheat biscuit', g: 60, low: 60, high: 60, by: 'words', kcal: 355, p: 12, c: 66, f: 1.3, alc: 0 };
  const seen = await scan([reply({ items: [{ ...biscuit, label }], barcode: '9300652805048' })], { barcode: wrong });
  assert.equal(seen.job.result.macros.kcal, 213);
  assert.match(seen.job.result.barcodeNote, /The figures are from the label in your photo/);
  // no label in view: a listing nowhere near what the food can hold is not used
  const front = await scan([reply({ items: [biscuit], barcode: '9300652805048' })], { barcode: wrong });
  assert.ok(front.job.result.macros.kcal > 190, `got ${front.job.result.macros.kcal}`);
  assert.match(front.job.result.barcodeNote, /look wrong, so I left them out/);
  // and a sound one is scaled to what he ate of it, not to one serve
  const sound = await scan([reply({ items: [biscuit], barcode: '9300652805048' })], { barcode: async () => ({ ...(await wrong()), per100: { p: 12.4, c: 65.9, f: 1.3, kcal: 355 } }) });
  assert.equal(sound.job.result.macros.kcal, 213);
  assert.equal(sound.job.result.components[0].grams, 60);
});

test('the Telegram record carries the priced lines and where they came from', async () => {
  const { job } = await scan([reply({ items: [THIGH, RICE] })]);
  const rec = foodRecordFromScan(job.result, '');
  assert.equal(rec.decision.payload.items.length, 2);
  assert.match(rec.decision.reason, /Australian food table/);
  assert.equal(rec.decision.payload.macros.kcal, job.result.macros.kcal);
});

test('a label mode still reads one panel, with no search and no pricing', async () => {
  const { job, args } = await scan([envelope(JSON.stringify({ name: 'Bar', per100: { p: 20, c: 22, f: 8, kcal: 288 }, servingGrams: 50, confidence: 'high', question: '' }))], { mode: 'label-per100' });
  assert.deepEqual(job.result.per100, { p: 20, c: 22, f: 8, kcal: 288 });
  const a = (await args()).split('\n');
  assert.equal(a[a.indexOf('--allowedTools') + 1], 'Read');
});

test('USDA is only the fallback now, and a cooked name never takes its raw entry', async () => {
  const { candidateFoods, lookupPer100g, pickNutrients } = await import('../lib/nutritionFacts.js');
  const foods = (...d) => d.map((description) => ({ f: { description } }));
  assert.deepEqual(candidateFoods('chicken drumstick, roasted', foods('Chicken, drumstick, meat and skin, raw', 'Chicken, drumstick, meat and skin, roasted')).map((c) => c.f.description), ['Chicken, drumstick, meat and skin, roasted']);
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new Error('must not ask the network'); };
    assert.match((await lookupPer100g('white rice, cooked')).source, /Australian food table/);
  } finally { globalThis.fetch = realFetch; }
  // the same terms as an Australian label: carbohydrate without fibre, alcohol named
  const n = pickNutrients({ foodNutrients: [{ nutrientName: 'Carbohydrate, by difference', value: 20 }, { nutrientName: 'Fiber, total dietary', value: 6 }, { nutrientName: 'Alcohol, ethyl', value: 9 }] });
  assert.equal(n.c, 14);
  assert.equal(n.alcohol, 9);
});

test('candidates are honest: every word named, no different food, rice must be cooked', async () => {
  const { candidateFoods } = await import('../lib/nutritionFacts.js');
  const foods = (...d) => d.map((description) => ({ f: { description } }));
  const names = (n, ...d) => candidateFoods(n, foods(...d)).map((c) => c.f.description);
  assert.deepEqual(names('butter chicken', 'Butter, ghee', 'Chicken, breast'), []);
  assert.deepEqual(names('salmon', 'Fish oil, salmon', 'Fish, salmon, Atlantic, raw'), ['Fish, salmon, Atlantic, raw']);
  assert.deepEqual(names('basmati rice', 'Rice, basmati, dry', 'Rice, basmati, cooked'), ['Rice, basmati, cooked']);
  assert.deepEqual(names('beef mince', 'Beef, ground, 85% lean'), ['Beef, ground, 85% lean']);
  assert.deepEqual(names('olive oil', 'Olive oil'), ['Olive oil']);
  assert.deepEqual(names('Bananas', 'Bread, banana', 'Bananas, raw'), ['Bananas, raw', 'Bread, banana']);
  assert.deepEqual(names('egg', 'Bread, egg', 'Egg, whole, cooked, scrambled, with milk'), ['Egg, whole, cooked, scrambled, with milk', 'Bread, egg']);
  assert.equal(candidateFoods('Bananas', foods('Bananas, raw'))[0].extra, 0);
});

test('only an id from the list is accepted; null means none fits; junk is no answer', async () => {
  const { acceptPick } = await import('../lib/nutritionFacts.js');
  const list = [{ f: { fdcId: 7 } }, { f: { fdcId: 9 } }];
  assert.equal(acceptPick('{"id": 9}', list), list[1]);
  assert.equal(acceptPick('```json\n{"id": 7}\n```', list), list[0]);
  assert.equal(acceptPick('{"id": null}', list), null);
  assert.equal(acceptPick('{"id": 12345}', list), undefined);
  assert.equal(acceptPick('steak', list), undefined);
});

test('a miss from USDA or the picker is kept, so the same name is not asked twice', async () => {
  const { lookupUsda } = await import('../lib/nutritionFacts.js');
  const realFetch = globalThis.fetch;
  let asked = 0;
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ foods: [{
      dataType: 'Survey (FNDDS)', description: 'Steak sauce', fdcId: 3,
      foodNutrients: [{ nutrientName: 'Protein', value: 1 }, { nutrientName: 'Carbohydrate, by difference', value: 22 }, { nutrientName: 'Total lipid (fat)', value: 0 }],
    }] }) });
    const picker = async () => { asked += 1; return null; };
    assert.equal(await lookupUsda('steak', { picker }), null);
    assert.equal(await lookupUsda('steak', { picker }), null);
    assert.equal(asked, 1);
  } finally { globalThis.fetch = realFetch; }
});
