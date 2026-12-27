// HOW FAR OUT IS THE FOOD READING? Run this before shipping any change to
// lib/plateBrief.js, plateRead.js or foodTable.js. It asks the real brief and
// prices with the real code, on meals whose true figures are known, and writes
// nothing to his data.
//
//   node server/scripts/bench-food.mjs <folder> [--set dev] [--reps 2] [--model claude-opus-5-6]
//
// <folder>/meals.json: [{ "id", "set"?, "photo"?: "a.jpg", "said"?: "2 eggs on toast",
//                         "truth": { "kcal", "p", "c", "f", "g"? } }]
// Replies are kept in <folder>/replies/<model>/ so a pricing change can be scored
// again for nothing; delete the folder to ask again.
//
// The meals are NOT in this repo and must never be: ACETADA (Curtin University,
// 806 Australian meals photographed and weighed) is CC BY-NC, for private use.
// One run of 60 meals moves a point or two on its own. Compare two versions on the
// same meals, twice each, and keep a set aside that is only ever run once.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { boundaryArgs } from '../lib/spawnBoundary.js';
import { buildPlateBrief } from '../lib/plateBrief.js';
import { readPlate, knownIndex } from '../lib/plateRead.js';
import { firstBalancedObjectMatch, parseModelJson } from '../lib/jsonSalvage.js';

const [folder, ...rest] = process.argv.slice(2);
const opt = (name, otherwise) => { const i = rest.indexOf(`--${name}`); return i < 0 ? otherwise : rest[i + 1]; };
if (!folder || !existsSync(path.join(folder, 'meals.json'))) {
  console.error('usage: node server/scripts/bench-food.mjs <folder with meals.json> [--set dev] [--reps 2] [--model id]');
  process.exit(1);
}
const model = opt('model', 'claude-opus-5-6'); // the exact version: a name can mean two models in one day
const reps = Number(opt('reps', 1));
const set = opt('set', null);
const meals = JSON.parse(readFileSync(path.join(folder, 'meals.json'), 'utf8')).filter((m) => !set || m.set === set);
const kept = path.join(folder, 'replies', model);
mkdirSync(kept, { recursive: true });

function ask(meal, file) {
  const photo = meal.photo ? [path.resolve(folder, meal.photo)] : [];
  const prompt = buildPlateBrief({ imagePaths: photo, said: meal.said || '' });
  return new Promise((resolve) => {
    const child = spawn(process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude'), ['-p', prompt, '--permission-mode', 'bypassPermissions',
      ...boundaryArgs(photo.length ? 'Read WebSearch' : 'WebSearch'), '--output-format', 'json', '--model', model, '--effort', 'low', '--no-session-persistence'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', () => {
      try {
        const reply = JSON.parse(out);
        if (reply.is_error) throw new Error(reply.result);
        writeFileSync(file, reply.result);
      } catch (e) { console.log(`${meal.id}: ${String(e.message).slice(0, 120)}`); }
      resolve();
    });
  });
}

const jobs = meals.flatMap((m) => Array.from({ length: reps }, (_, r) => ({ m, file: path.join(kept, `${m.id}-${r}.json`) })));
const queue = jobs.filter((j) => !existsSync(j.file));
if (queue.length) console.log(`asking ${queue.length} of ${jobs.length}`);
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) { const j = queue.shift(); await ask(j.m, j.file); } }));

const rows = [];
for (const { m, file } of jobs) {
  if (!existsSync(file)) continue;
  try {
    const parsed = parseModelJson(firstBalancedObjectMatch(readFileSync(file, 'utf8'))[0]);
    rows.push({ m, r: readPlate(parsed, { photo: !!m.photo, said: m.said || '', known: knownIndex([]) }) });
  } catch (e) { console.log(`${m.id}: unreadable, ${e.message.slice(0, 80)}`); }
}
if (!rows.length) { console.log('nothing to score'); process.exit(1); }
const sum = (f) => rows.reduce((a, x) => a + f(x), 0);
const signed = (n) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
console.log(`\n${rows.length} readings of ${meals.length} meals on ${model}`);
for (const [k, name] of [['kcal', 'calories'], ['p', 'protein'], ['c', 'carbs'], ['f', 'fat']]) {
  const truth = sum((x) => x.m.truth[k]);
  console.log(`  ${name.padEnd(9)} ${(sum((x) => Math.abs(x.r.macros[k] - x.m.truth[k])) / truth * 100).toFixed(1)}% out, leaning ${signed((sum((x) => x.r.macros[k]) / truth - 1) * 100)}`);
}
const far = rows.filter((x) => Math.abs(x.r.macros.kcal - x.m.truth.kcal) > x.m.truth.kcal * 0.25).length;
const held = rows.filter((x) => x.r.range && x.m.truth.kcal >= x.r.range.low && x.m.truth.kcal <= x.r.range.high).length;
console.log(`  more than 25% out on calories: ${far} of ${rows.length}`);
console.log(`  the range held the true calories: ${(held / rows.length * 100).toFixed(0)}% (it should be about 80)`);
console.log(`  asked a question: ${rows.filter((x) => x.r.question).length} of ${rows.length}`);
