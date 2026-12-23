// A RECIPE AS TIMED STEPS (23 Dec 2026, mockup 148). The planner (src/cookPlan.js)
// needs to know how long each step takes, how much of it needs his hands, and what
// it sits on. His recipes say it in prose, and half of them give no time at all.
//
// So Claude reads a recipe ONCE, here, and what it read is kept with the recipe until
// the recipe changes. The model interprets; code decides what may be believed:
//   - a time is "the recipe's" only if that number is written in the method. Any
//     other is marked a guess, whatever the model called it, and he sees which
//   - only kit that exists, only steps that exist, no circles, nothing past a day
//   - how many pans a lot of meat needs is worked out from its weight
// A time he corrects, or one measured while he cooked, beats both.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { modelFor, assertLaneOn, effortArgs } from './modelPrefs.js';
import { boundaryArgs } from './spawnBoundary.js';
import { parseEnvelope } from './modelSpend.js';
import { createWriteLock } from './vaultStateFile.js';

const LANE = 'recipe-steps';
const CLAUDE_BIN = () => process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = () => path.join(dataRoot(), 'recipe-steps.json');
const VERSION = 1; // raise it when the prompt changes enough that old reads should be made again

export const KIT = ['ring', 'oven', 'airfryer', 'microwave', 'slowcooker'];
export const PAN_G = 700; // raw meat one large pan browns; more than this steams in its own water
const SHARED = ['rice', 'pasta', 'noodles', 'potatoes', 'eggs'];
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').replace(/\s*[—–]\s*/g, ', ').trim().slice(0, n);
const int = (v, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };

const wordsOf = (recipe) => ({
  ingredients: (recipe.ingredients || []).filter((i) => !i.group).map((i) => [i.qty, i.name].filter(Boolean).join(' ')),
  method: (recipe.method || []).map((m) => (typeof m === 'string' ? m : m?.text || '')).filter(Boolean),
});
export const recipeHash = (recipe) => { const w = wordsOf(recipe); return createHash('sha1').update(JSON.stringify([VERSION, recipe.name, w.ingredients, w.method])).digest('hex').slice(0, 16); };

export function buildStepsPrompt(recipe) {
  const w = wordsOf(recipe);
  return `Turn this recipe into the steps of cooking it, for a planner that fits several dishes into one cook. Australian kitchen: 4 hob rings, one oven, an air fryer, a microwave, one person. Metric, Celsius.

RECIPE: ${recipe.name}${recipe.servings ? ` (serves ${recipe.servings})` : ''}
INGREDIENTS:
${w.ingredients.map((x) => `- ${x}`).join('\n') || '(none written)'}
METHOD:
${w.method.map((x, i) => `${i + 1}. ${x}`).join('\n') || '(none written: work it out from the name and the ingredients)'}

RULES
- Every job is a step, prep included: chopping, dicing, grating and mixing a sauce are steps of their own even when the method hides them inside a sentence or an ingredient line ("1 onion, diced"). Do not add jobs the dish does not need.
- "mins": how long the step takes from start to end. Use the recipe's own time when it gives one (the upper end of a range) and set "from":"recipe". When it gives none, give a realistic time for one person at home and set "from":"guess".
- "hands": how many of those minutes, at the start, need his hands. Rice: 2 of 15. Chopping: all of them. Resting, cooling or marinating: 0.
- "mind": true when, after the hands-on start, it wants a stir or a turn now and then but he can do something else beside it (browning mince, frying patties, a simmering sauce). For these "hands" is 1 to 3, never the whole time. false when it can be left alone or when he works on it throughout.
- "whole": true only when it needs all his attention from start to end (scrambling eggs, a caramel).
- "uses": the kit it occupies, from: ring, oven, airfryer, microwave, slowcooker. [] for the bench. "temp": the oven's °C, else null. Leave OUT heating the oven; the planner adds it.
- "after": ids of the steps that must be finished first. Only real dependencies, so that jobs which could overlap are free to.
- "meat": for raw meat cooked in a pan, its total raw weight in grams, else null. Write mins for ONE panful; the planner works out how many pans.
- "shared": one of ${SHARED.join(', ')} when the step is plainly boiling or steaming that food (so two dishes can share one pot), else null. "sharedGrams": the dry or raw grams of it.
- "veg": for chopping one vegetable, its plain singular name ("onion"), else null.
- "say": the job as a short order, at most 5 words ("Brown the mince", "Rice on", "Chop the onion"). "tell": one or two short sentences with the amounts, heat and what done looks like, from the recipe's own words. "short": one or two words to label its timer ("Rice"). "off": what to do when it finishes by itself, one short sentence ("Rice is done. Off the heat, lid on."), or "" when he is there anyway.
- The last step is dividing it up: "Weigh and split" (tell: "Leave the food in the pot and put it on the scale.") for a pot or tray of food, or building the pieces, bowls or containers. Set "split":"weigh" or "split":"count" on that last step only.
- "makes": how many the recipe makes, and "makesWord": what they are (meals, bowls, burgers, muffins, tubs).
- No dashes in any sentence.

Output ONLY JSON: {"makes": number|null, "makesWord": "…", "steps": [{"id":"s1","say":"","tell":"","short":"","off":"","mins":0,"hands":0,"from":"recipe|guess","mind":false,"whole":false,"uses":[],"temp":null,"after":[],"meat":null,"shared":null,"sharedGrams":null,"veg":null,"split":null}]}`;
}

/** What the model read, held to what may be believed. Pure. Throws in words when there is nothing usable. */
export function checkSteps(parsed, recipe) {
  const text = wordsOf(recipe).method.join(' ');
  const written = new Set((text.match(/\d+/g) || []).map(Number));
  const raw = (Array.isArray(parsed?.steps) ? parsed.steps : []).slice(0, 24);
  const ids = new Map();
  const steps = raw.map((s, i) => {
    const say = clean(s?.say, 40), mins = int(s?.mins, 1, 600);
    if (!say || !mins) return null;
    const id = `s${i + 1}`; ids.set(String(s.id ?? id), id);
    const uses = (Array.isArray(s.uses) ? s.uses : []).filter((u) => KIT.includes(u)).slice(0, 2);
    const mind = !!s.mind && !s.whole;
    let hands = int(s.hands, 0, mins) ?? mins;
    // a job on the bench is all hands, unless it is only waiting (resting, cooling, marinating)
    if (!uses.length && (hands > 1 || clean(s.veg, 24))) hands = mins;
    if (mind) hands = Math.min(hands, Math.max(1, Math.ceil(mins / 3))); // "minding it" and "at it throughout" cannot both be true
    const temp = uses.includes('oven') ? int(s.temp, 50, 300) : null;
    const meat = uses.includes('ring') ? int(s.meat, 0, 20_000) : null;
    const shared = SHARED.includes(s.shared) && uses.length ? s.shared : null;
    const veg = !uses.length ? clean(s.veg, 24).toLowerCase() : '';
    return {
      id, say, tell: clean(s.tell, 220), short: clean(s.short, 18) || say.split(' ').slice(-1)[0], off: hands < mins ? clean(s.off, 90) : '',
      mins, hands, from: s.from === 'recipe' && written.has(mins) ? 'recipe' : 'guess',
      ...(mind ? { mind: true } : {}), ...(s.whole ? { whole: true } : {}), uses, ...(temp ? { temp: Math.round(temp / 5) * 5 } : {}),
      after: (Array.isArray(s.after) ? s.after : []).map(String),
      ...(meat > PAN_G ? { lots: Math.min(4, Math.ceil(meat / PAN_G)) } : {}),
      ...(shared ? { same: shared, grams: int(s.sharedGrams, 0, 20_000) || null } : veg ? { same: `chop:${veg}`, adds: true } : {}),
      ...(s.split === 'weigh' || s.split === 'count' ? { split: s.split } : {}),
    };
  }).filter(Boolean);
  if (!steps.length) throw new Error(`Nova could not find the steps in ${recipe.name}.`);
  const has = new Set(steps.map((s) => s.id));
  for (const s of steps) s.after = [...new Set(s.after.map((a) => ids.get(a)).filter((a) => a && a !== s.id && has.has(a)))];
  // a circle would leave the planner waiting for ever: whatever closes one is let go
  const seen = new Map();
  const walk = (id) => { if (seen.get(id) === 2) return true; if (seen.get(id) === 1) return false; seen.set(id, 1); const s = steps.find((x) => x.id === id); s.after = s.after.filter(walk); seen.set(id, 2); return true; };
  for (const s of steps) walk(s.id);
  // one dividing-up step at most, and it waits for everything
  const last = steps.filter((s) => s.split).pop();
  for (const s of steps) if (s !== last) delete s.split;
  if (last) { const waited = new Set(steps.flatMap((s) => (s === last ? [] : s.after))); last.after = [...new Set([...last.after, ...steps.filter((s) => s !== last && !waited.has(s.id) && !s.after.includes(last.id)).map((s) => s.id)])]; }
  return { makes: int(parsed.makes, 1, 60), makesWord: clean(parsed.makesWord, 16).toLowerCase() || 'meals', steps };
}

/* ------------------------------------------------------------------ store -- */

const locked = createWriteLock();
async function readAll() { try { return JSON.parse(await readFile(FILE(), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } }
async function edit(fn) {
  return locked(async () => {
    const all = await readAll(), out = await fn(all);
    await mkdir(dataRoot(), { recursive: true });
    await writeFile(`${FILE()}.tmp`, JSON.stringify(all, null, 2)); await rename(`${FILE()}.tmp`, FILE());
    return out;
  });
}

// his own times over the read: one he set, else one measured while he cooked
const withTimes = (row) => ({ ...row, steps: row.steps.map((s) => {
  const t = row.times?.[s.id];
  if (!t?.mins) return s;
  const mins = int(t.mins, 1, 600);
  return { ...s, mins, hands: s.hands >= s.mins ? mins : Math.min(s.hands, mins), from: t.set ? 'set' : 'yours' };
}) });

/** The steps of a recipe if they have been read and the recipe has not changed since; else null. */
export async function knownSteps(recipe) {
  const row = (await readAll())[recipe.id];
  return row && row.hash === recipeHash(recipe) ? withTimes(row) : null;
}

const reading = new Map(); // recipeId -> the read in flight, so two asks are one read
/** Read a recipe into steps (once), or give back what was read. */
export function stepsFor(recipe, { ask = askModel } = {}) {
  const key = `${recipe.id}:${recipeHash(recipe)}`;
  if (reading.has(key)) return reading.get(key);
  const run = (async () => {
    const known = await knownSteps(recipe);
    if (known) return known;
    const read = checkSteps(await ask(buildStepsPrompt(recipe)), recipe);
    return edit((all) => { const row = { hash: recipeHash(recipe), name: recipe.name, at: new Date().toISOString(), ...read, times: {} }; all[recipe.id] = row; return withTimes(row); });
  })().finally(() => reading.delete(key));
  reading.set(key, run);
  return run;
}

/** Times he set, or that were measured as he cooked: { stepId: mins }. A measured one never beats one he set. */
export async function keepTimes(recipeId, times, { measured = false } = {}) {
  return edit((all) => {
    const row = all[recipeId];
    if (!row) return null;
    const prior = JSON.parse(JSON.stringify(row.times || {}));
    row.times = row.times || {};
    for (const [id, mins] of Object.entries(times || {})) {
      const s = row.steps.find((x) => x.id === id), m = int(mins, 1, 600);
      if (!s || !m || (measured && row.times[id]?.set)) continue;
      row.times[id] = measured ? { mins: m, at: new Date().toISOString() } : { mins: m, set: true };
    }
    return { prior, row: withTimes(row) };
  });
}
export const restoreTimes = (recipeId, prior) => edit((all) => { if (all[recipeId]) all[recipeId].times = prior || {}; return true; });

/* ------------------------------------------------------------------ model -- */

async function askModel(prompt) {
  assertLaneOn(LANE);
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN(), ['-p', prompt, '--permission-mode', 'bypassPermissions', ...boundaryArgs(''), '--model', modelFor(LANE), ...effortArgs(LANE), '--output-format', 'json', '--no-session-persistence'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    // no clock on it (his standing rule): a slow read is kept when it lands, and asking again finds it
    child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim() || `claude exited with code ${code}`));
      try {
        const m = firstBalancedObjectMatch((parseEnvelope(out, { lane: LANE }).result || '').trim());
        if (!m) throw new Error('No steps came back from the read.');
        return resolve(parseModelJson(m[0]));
      } catch (e) { return reject(e); }
    });
  });
}
