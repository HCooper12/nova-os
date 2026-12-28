import { spawn } from 'node:child_process';
import { plainCause } from './plainCause.js';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { modelFor, exactModelFor, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { boundaryArgs } from './spawnBoundary.js';
import { parseEnvelope } from './modelSpend.js';
import { profileContext } from './profile.js';
import { fuelFacts } from './profileFacts.js';
import { buildPlateBrief } from './plateBrief.js';
import { readPlate, knownIndex } from './plateRead.js';
import { loadKnownFoods, knownForWords, knownLine, heldBrands } from './knownFoods.js';
import { farApart } from './foodTable.js';

// Reading a label is OCR — the fast model handles it and the macros are always
// reviewed before logging. Estimating a meal photo is visual portion/ingredient
// judgement, where model strength actually moves the number, so it runs on a
// stronger one. Both are lanes on the model board (Settings → Claude models),
// and NOVA_FOOD_SCAN_MODEL / NOVA_FOOD_SCAN_MEAL_MODEL still seed their
// defaults. The meal lane used to pass NO --model at all, which meant the
// account's ambient default — the exact hole the 21-Aug Coach fix closed.
// launchd services don't inherit the interactive shell's PATH — use the absolute path.
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
// Reading food may SEARCH for a maker's published figures but must never FETCH a
// page: that was the slowest single thing it could do while he stands there
// waiting. boundaryArgs denies everything a lane does not name (spawnBoundary.js).
const jobs = new Map();

// The two LABEL modes: a printed panel read as it stands. Anything that is a
// meal, in a photo or in words, is briefed by plateBrief.js.
function buildLabelPrompt(mode, imagePaths, note) {
  const noteLine = note
    ? `\n\nThe user added this note about what/how much they actually ate: "${note}" — use it to adjust your estimate (e.g. "ate half" halves a label's per-serving values; a specific quantity overrides your own guess).`
    : '';
  const imageList = imagePaths.map((p) => `- ${p}`).join('\n');

  const notFoodInstruction = `\n\nIf the image doesn't actually show food or a nutrition label (wrong photo, too blurry to make out, etc.), still output the same JSON structure: set name to a brief note of what you actually see instead, macros all 0, confidence "low", and question asking the user to re-check and re-upload. Always output the JSON structure below no matter what the image shows — never reply with plain text instead.`;

  if (mode === 'label-per100') {
    // the recipe editor's label pass: Nova does the arithmetic (labelMacros.js),
    // so the model's whole job is the per-100g column, read precisely
    return `Read the nutrition information panel in the photo at the path below and extract the PER 100 g (or per 100 mL) column exactly as printed. Do NOT scale, estimate a portion, or add anything up — the software does that.
- name: the product name from the packaging (brand + product), or a reasonable generic description if no packaging is visible
- per100: {p, c, f, kcal} — protein, carbohydrate (total, not "of which sugars") and fat in grams per 100 g/mL, and energy in kcal per 100 g/mL. If the panel only shows kJ (common on Australian labels), convert: kcal = kJ / 4.184, rounded to the nearest whole number. If there is genuinely no per-100 column, derive it from the per-serving column and the printed serving size in grams.
- servingGrams: the printed serving size in grams (or mL), as a number, or null if not shown
- servingItems: how many items that serving is, ONLY when the packaging in the photo says so ("Serving size: 90 g (2 eggs)" is 2; "3 thins (18 g)" is 3; or a printed count of items in the pack divided by the servings per pack). null when it gives only a weight; never work it out from what such a food usually weighs
- servingUnit: the word for one of those items, singular ("egg", "slice", "thin", "tbsp"), or null
- cells: where each per-100 value is printed in the photo, so he can see what was read: {p, c, f, kcal}, each [left, top, right, bottom] as fractions of the photo's width and height (0 to 1), boxing just that printed number (for kcal, the energy figure you converted). null if any of the four was derived rather than read
- confidence: "high" or "low" — low if any of the four per-100 values is blurry, cut off, or had to be derived
- question: if confidence is low, ONE short question that would fix it (e.g. "can you retake with the whole panel in frame?"). Empty string if high.${notFoodInstruction}
Image path(s):
${imageList}
Output ONLY a JSON object with exactly these keys: name, per100, servingGrams, servingItems, servingUnit, cells, confidence, question. No markdown, no code fences, no commentary before or after.`;
  }
  return `Read the nutrition label in the photo(s) at the paths below and extract its macros.

- name: a short name for the food (from the packaging if visible, otherwise a reasonable generic description)
- macros: {p, c, f, kcal} for what the user is actually logging — scale from the label's per-serving values per the note below if one is given, otherwise use one serving as shown. If the label only shows kJ energy (common on Australian labels), convert to kcal by dividing by 4.184 and round to the nearest whole number.
- confidence: "high" or "low" — low if the label is blurry, partially visible, or the serving size is ambiguous
- question: if confidence is low, ONE short clarifying question (e.g. "how many servings did you actually eat?"). Empty string if confidence is high.${noteLine}${notFoodInstruction}

Image path(s):
${imageList}

Output ONLY a JSON object with exactly these keys: name, macros, confidence, question. No markdown, no code fences, no commentary before or after.`;
}

// What a label read returns, checked. (A meal's reading becomes numbers in
// plateRead.js.) `components` rides only when there is more than one line.
export function normalizeResult(parsed) {
  const macros = parsed.macros || {};
  const lines = (Array.isArray(parsed.components) ? parsed.components : []).map((c) => {
    const m = c?.macros && typeof c.macros === 'object' ? c.macros : c || {};
    const name = String(c?.name || '').trim().slice(0, 80);
    const grams = Number(c?.grams);
    return name ? { name, ...(grams > 0 ? { grams: Math.round(grams) } : {}), macros: { p: Number(m.p) || 0, c: Number(m.c) || 0, f: Number(m.f) || 0, kcal: Math.round(Number(m.kcal) || 0) } } : null;
  }).filter(Boolean).slice(0, 24);
  return {
    name: String(parsed.name || '').trim(),
    macros: {
      p: Number(macros.p) || 0,
      c: Number(macros.c) || 0,
      f: Number(macros.f) || 0,
      kcal: Number(macros.kcal) || 0,
    },
    ...(lines.length > 1 ? { components: lines } : {}),
    confidence: parsed.confidence === 'low' ? 'low' : 'high',
    question: parsed.question ? String(parsed.question).trim() : '',
    // label-per100 mode (the recipe editor) — absent on every other scan
    ...(parsed.per100 && typeof parsed.per100 === 'object' ? { per100: { p: Number(parsed.per100.p) || 0, c: Number(parsed.per100.c) || 0, f: Number(parsed.per100.f) || 0, kcal: Number(parsed.per100.kcal) || 0 } } : {}),
    ...(parsed.servingGrams != null && Number.isFinite(Number(parsed.servingGrams)) ? { servingGrams: Number(parsed.servingGrams) } : {}),
    // how many of the thing that serving is, by its label (2 eggs)
    ...(Number(parsed.servingItems) > 0 && Number(parsed.servingItems) <= 60 ? { servingItems: Number(parsed.servingItems), servingUnit: parsed.servingUnit ? String(parsed.servingUnit).slice(0, 24) : null } : {}),
    // where each per-100 value sat on the photo (label-per100 only); checked by products.cleanCells
    ...(parsed.cells && typeof parsed.cells === 'object' ? { cells: parsed.cells } : {}),
  };
}

// A BARCODE IN THE PHOTO. The model only READS the digits; code decides whether
// to believe them. A digit string that fails the GTIN check digit is a
// misread and is never looked up, so it cannot log the wrong product. A
// verified code that finds a product is named in the reply so he can check it
// against the pack. The product's own per-serving figures replace the model's
// estimate only when the photo is one packaged thing; beside a plate they are
// mentioned and left out, because a pack in frame is not proof it was eaten.
export async function applyBarcodeToScan(result, { read, lookupFn } = {}) {
  const digits = String(read || '').replace(/\D/g, '');
  if (!digits) return result;
  const { validateBarcode, lookupBarcode } = await import('./barcodeLookup.js');
  const v = validateBarcode(digits);
  if (!v.ok) {
    return { ...result, barcodeNote: `I read a barcode as ${digits} but ${v.reason}, so I did not look it up.` };
  }
  let product = null;
  try { product = await (lookupFn || lookupBarcode)(v.code); } catch { product = null; }
  if (!product) {
    return { ...result, barcode: v.code, barcodeNote: `Barcode ${v.code} is valid but no product database has it, so these numbers are from the photo.` };
  }
  const called = product.title || product.name;
  if ((result.components?.length || 0) > 1) {
    return { ...result, barcode: v.code, barcodeNote: `Barcode ${v.code} is ${product.name} (${product.source}). I left it out of the plate; log it separately if you ate it.` };
  }
  const line = result.components?.[0];
  // THE PACK IN HIS HAND BEATS A DATABASE (28 Dec 2026). These entries are typed
  // in by the public. Weet-Bix is listed at 584 kJ per 100 g; the box in the same
  // photo says 1,480, and Nova used to throw the box away for the listing.
  const better = /^read from the label/.test(line?.source || '') ? 'the label in your photo' : /^your label/.test(line?.source || '') ? 'the label you saved' : /^your recipe/.test(line?.source || '') ? 'your recipe' : /^published/.test(line?.source || '') ? 'its maker' : null;
  if (better) {
    return { ...result, barcode: v.code, barcodeNote: `Barcode ${v.code} is ${called} (${product.source}). The figures are from ${better}.` };
  }
  const { fibreG, sugarG, sodiumMg, fdcId, per100 } = product;
  const eaten = Number(line?.grams) > 0 ? Number(line.grams) : null;
  if (per100 && eaten && line.macros && farApart(per100.kcal, line.macros.kcal / eaten * 100)) {
    return { ...result, barcode: v.code, barcodeNote: `Barcode ${v.code} is ${called}, but the figures ${product.source} lists for it look wrong, so I left them out. A photo of the label would settle it.` };
  }
  // what he ate of it, when both are known; otherwise one serve, as before
  const r1 = (n) => Math.round(n * 10) / 10;
  const k = per100 && eaten ? eaten / 100 : null;
  const macros = k ? { p: r1(per100.p * k), c: r1(per100.c * k), f: r1(per100.f * k), kcal: Math.round(per100.kcal * k) } : product.macros;
  const name = k ? called : product.name;
  const { components: _drop, range: _range, ...rest } = result;
  return {
    ...rest,
    name,
    macros,
    ...(k ? { components: [{ name, grams: Math.round(eaten), macros, source: `${product.source}, by barcode`, sourced: true }] } : {}),
    barcode: v.code,
    ...(!k && fibreG != null ? { fibreG } : {}), ...(!k && sugarG != null ? { sugarG } : {}), ...(!k && sodiumMg != null ? { sodiumMg } : {}), ...(fdcId ? { fdcId } : {}),
    sourceNote: `Matched by barcode ${v.code} to ${called} (${product.source}). Check it against the pack.`,
    barcodeNote: `Barcode ${v.code} is ${called} (${product.source}).`,
    confidence: 'high',
    question: '',
  };
}

/* -------------------------------- running it ------------------------------ */

// ONE RUN OF A FOOD LANE: a brief in, the reader's JSON out, or an error that
// says what really happened. The envelope is read before the exit code, so a
// usage limit is known as one.
const laneArgs = (lane, prompt, tools, model) => [
  '-p', prompt,
  '--permission-mode', 'bypassPermissions',
  // only what the lane needs; MCP servers stay unbooted too
  ...boundaryArgs(tools),
  '--output-format', 'json',
  '--model', model,
  ...effortArgs(lane),
  '--no-session-persistence',
];
const runClaude = (args) => new Promise((resolve, reject) => {
  // stdin closed: an open pipe makes the CLI wait 3 s for input (measured 18 Oct 2026)
  const child = spawn(CLAUDE_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('error', reject);
  child.on('close', (code) => resolve({ stdout, stderr, code }));
});
async function readOnce(lane, prompt, tools, { usable, model, run = runClaude }) {
  const ran = await run(laneArgs(lane, prompt, tools, model));
  const { stdout, stderr = '', code = 0 } = typeof ran === 'string' ? { stdout: ran } : ran;
  const outer = parseEnvelope(stdout, { lane, code, stderr });
  const found = firstBalancedObjectMatch(String(outer.result || '').trim());
  let parsed = null;
  try { parsed = found && parseModelJson(found[0]); } catch { /* unreadable: said below */ }
  if (!parsed || !usable(parsed)) throw new Error('no JSON breakdown in the reply');
  return parsed;
}

// A crash or an unreadable reply is usually a one-off, so it gets one more go. A
// usage limit does not. The second go asks for the model by its plain name, so a
// version that is ever withdrawn cannot take food reading down with it.
async function readWithRetry(lane, prompt, tools, { usable = () => true, retryMs = 800, run } = {}) {
  try {
    return await readOnce(lane, prompt, tools, { usable, run, model: exactModelFor(lane) });
  } catch (e) {
    if (e.limited) throw e;
    console.warn(`${lane}: trying once more. ${String(e.message).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, retryMs));
    return readOnce(lane, prompt, tools, { usable, run, model: modelFor(lane) });
  }
}

// Figures Nova already holds that his words could mean, and the ids the reader may
// choose from. A photo with no words offers none: the brand it reads is matched after.
async function heldFor(words, deps) {
  const rows = deps.known || await loadKnownFoods({ vaultPath: deps.vaultPath }).catch(() => []);
  const offered = words ? knownForWords(words, rows) : [];
  return { known: knownIndex(rows, offered), brief: { known: offered.map(knownLine), held: heldBrands(rows) } };
}

export function startFoodScan(mode, imagePaths, workDir, note, deps = {}) {
  // 'label' and 'label-per100' read one printed panel. Everything else, notably
  // the phone's 'auto', is a meal: labels, food and his note read together.
  const label = mode === 'label' || mode === 'label-per100';
  const lane = label ? 'scan-food-label' : 'scan-food-meal';
  if (!laneEnabled(lane)) throw laneOffError(lane);
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);

  (async () => {
    if (label) {
      const parsed = await readWithRetry(lane, buildLabelPrompt(mode, imagePaths, note), 'Read', deps);
      job.result = normalizeResult(parsed);
      return;
    }
    const said = String(note || '').replace(/\s+/g, ' ').trim();
    const { known, brief } = await heldFor(said, deps);
    const parsed = await readWithRetry(lane, buildPlateBrief({ imagePaths, said, ...brief }), 'Read WebSearch', { ...deps, usable: (p) => Array.isArray(p.items) });
    const result = readPlate(parsed, { photo: true, said, known });
    job.result = await applyBarcodeToScan(result, { read: parsed.barcode, lookupFn: deps.barcode }).catch(() => result);
  })()
    .then(() => { job.status = 'ready'; }, (e) => { job.status = 'error'; job.error = plainCause(e); })
    .finally(() => { rm(workDir, { recursive: true, force: true }).catch(() => {}); });

  return jobId;
}

// Same job map and result shape as a photo scan, so the client polls the very
// same endpoint and renders the very same preview.
export function startFoodDescribe(description, deps = {}) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  if (text.length < 3) throw new Error('describe what you ate in a few more words');
  // amounts are what make it accurate, so there is room for a whole meal of them
  if (text.length > 600) throw new Error('keep the description under 600 characters');

  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);

  // NO MODEL NEEDED (18 Oct): when Claude is off or fails, code matches his
  // words against his own log and recipes instead. His words are never lost:
  // a part that matches nothing is kept name-only. A failure of the local
  // path itself is the only way this job errors, and it names both causes.
  let settled = false;
  const runLocal = async (why, cause) => {
    if (settled) return;
    settled = true;
    // on the log, so the next "why did this happen" has an answer to read
    if (cause) console.warn(`food describe: answered by code. ${String(cause.message || cause).slice(0, 200)}`);
    try {
      const { describeLocal, fallbackNote } = await import('./foodDescribeLocal.js');
      const r = await describeLocal(text, { vaultPath: deps.vaultPath, lookup: deps.lookup });
      const note = fallbackNote(r, why, cause);
      job.result = { ...r, fallback: 'code', note, question: note };
      job.status = 'ready';
    } catch (e) {
      job.status = 'error';
      job.error = `${cause ? `${plainCause(cause)}, and the` : 'The'} offline matcher failed too: ${plainCause(e)}`;
    }
  };

  if (!laneEnabled('food-describe')) {
    runLocal('off');
    return jobId;
  }

  (async () => {
    let parsed; let held;
    try {
      held = await heldFor(text, deps);
      parsed = await readWithRetry('food-describe', buildPlateBrief({ said: text, ...held.brief }), 'WebSearch', { ...deps, usable: (p) => p.items?.length > 0 });
    } catch (e) {
      await runLocal('failed', e);
      return;
    }
    // THE MODEL BROKE IT DOWN; CODE DOES THE SUMS (plateRead.js), so every number
    // names where it came from. A food no source lists keeps the model's own
    // figure, labelled estimated: until 27 Dec 2026 a dessert was read correctly,
    // thrown away, and shown as 0 kcal with Claude blamed for it.
    try {
      const result = readPlate(parsed, { known: held.known });
      if (!result.components.some((c) => c.macros)) {
        await runLocal('failed', new Error('Neither the food database nor Claude had figures for this'));
        return;
      }
      settled = true;
      job.result = { ...result, name: result.name || text };
      job.status = 'ready';
    } catch (e) {
      await runLocal('failed', e);
    }
  })();

  return jobId;
}

// A CORRECTION IN WORDS (26 Sep): the plate as it stands plus his sentence,
// no photo re-upload, no vision pass. Same job map and result shape as a
// scan, so the client polls the same endpoint. lib/foodRefine.js holds the
// prompt and every piece of arithmetic; this only runs the model.
export function startFoodRefine({ name, lines, macros, correction, history } = {}, deps = {}) {
  if (!laneEnabled('food-refine')) throw laneOffError('food-refine');
  const said = String(correction || '').replace(/\s+/g, ' ').trim();
  if (said.length < 2) throw new Error('say what is different about it');
  if (said.length > 400) throw new Error('keep the correction under 400 characters');
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);
  (async () => {
    const { buildRefinePrompt, applyRefine, previousPlate } = await import('./foodRefine.js');
    const previous = previousPlate({ name, lines, macros });
    if (!previous.lines.length) throw new Error('there is no estimate to refine yet');
    const past = (Array.isArray(history) ? history : []).map((h) => String(h || '').trim().slice(0, 400)).filter(Boolean).slice(-8);
    // "Drinks his coffee black": his own fuel lines, a sentence or two, no more
    const him = deps.vaultPath ? fuelFacts(await profileContext(deps.vaultPath, { only: ['fuel'] }).catch(() => '')) : '';
    const { known, brief } = await heldFor(said, deps);
    const prompt = buildRefinePrompt({ name: previous.name, lines: previous.lines, correction: said, history: past, him, known: brief.known });
    // words in, words out: no tools at all; retried once, as a scan is
    const parsed = await readWithRetry('food-refine', prompt, '', { ...deps, usable: (p) => Array.isArray(p.lines) });
    const r = applyRefine(previous, parsed, { known });
    job.result = {
      name: r.name,
      macros: r.macros,
      // every line rides, even one: a refined plate is always shown whole
      components: r.lines,
      range: r.range,
      confidence: r.question ? 'low' : 'high',
      question: r.question,
      changes: r.changes,
      diff: r.diff,
    };
    job.status = 'ready';
  })().catch((e) => { job.status = 'error'; job.error = plainCause(e); });
  return jobId;
}

export function getFoodScanJob(jobId) {
  return jobs.get(jobId) || null;
}
