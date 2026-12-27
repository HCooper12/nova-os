import { spawn } from 'node:child_process';
import { plainCause } from './plainCause.js';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { modelFor, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { boundaryArgs } from './spawnBoundary.js';
import { parseEnvelope } from './modelSpend.js';
import { profileContext } from './profile.js';
import { fuelFacts } from './profileFacts.js';

// Reading a label is OCR — the fast model handles it and the macros are always
// reviewed before logging. Estimating a meal photo is visual portion/ingredient
// judgement, where model strength actually moves the number, so it runs on a
// stronger one. Both are lanes on the model board (Settings → Claude models),
// and NOVA_FOOD_SCAN_MODEL / NOVA_FOOD_SCAN_MEAL_MODEL still seed their
// defaults. The meal lane used to pass NO --model at all, which meant the
// account's ambient default — the exact hole the 21-Aug Coach fix closed.
// launchd services don't inherit the interactive shell's PATH — use the absolute path.
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
// The describe lane searches but must never FETCH: a full-page fetch was the
// slowest single thing it could do (he's standing there waiting on a search
// result, not a research brief), so the prompt's don't-fetch instruction is
// backed structurally. boundaryArgs('WebSearch') denies everything else —
// this list used to be spelled out here by hand (see spawnBoundary.js).
const jobs = new Map();

function buildPrompt(mode, imagePaths, note) {
  const noteLine = note
    ? `\n\nThe user added this note about what/how much they actually ate: "${note}" — use it to adjust your estimate (e.g. "ate half" halves a label's per-serving values; a specific quantity overrides your own guess).`
    : '';
  const imageList = imagePaths.map((p) => `- ${p}`).join('\n');

  const notFoodInstruction = `\n\nIf the image doesn't actually show food or a nutrition label (wrong photo, too blurry to make out, etc.), still output the same JSON structure: set name to a brief note of what you actually see instead, macros all 0, confidence "low", and question asking the user to re-check and re-upload. Always output the JSON structure below no matter what the image shows — never reply with plain text instead.`;

  if (mode === 'auto') {
    return `You're given one or more photos at the paths below to work out the nutrition of a single thing the user ate. The photos may be any mix of: nutrition labels / packaging, and photos of the actual food. Use ALL of them together to produce ONE best estimate for what was actually eaten.

How to combine the photos:
- If a nutrition label is present, it's the ground truth for the macros — read it precisely. If it only shows kJ energy (common on Australian labels), convert to kcal by dividing by 4.184 and round to the nearest whole number.
- If MULTIPLE DIFFERENT labels are shown (e.g. two different products eaten together), add their contributions together. If the same product appears in more than one photo, don't double-count it.
- If a photo shows the actual food/portion, use it to judge HOW MUCH was eaten and scale the label's per-serving values to the real portion (e.g. the label is per serving of 20 pretzels but the photo — or the note — says only 8 were eaten).
- More photos should mean a MORE precise estimate: reconcile them, don't just guess from one.

- name: a short, natural name for what was eaten (use the product/packaging name when visible)
- macros: {p, c, f, kcal} — the total for everything actually eaten across the photos; grams for p/c/f, whole-number kcal
- components: the food broken into the parts you can actually see, each {name, grams, p, c, f, kcal, label}. name is a plain, searchable food-database name ("egg, whole, cooked", "sourdough bread", "avocado"); grams is your best estimate of the weight actually eaten. Nova looks every part up in USDA FoodData Central and scales it by your grams, so GRAMS ARE THE JOB; your p/c/f/kcal are only a fallback for a part the database cannot find. Set "label": true ONLY for a part whose p/c/f/kcal you read off a printed nutrition label (those figures are kept as printed). Prefer FEWER, well-judged lines over many guessed ones; when the thing eaten is genuinely one item (a labelled product, a single bar), return one line for it.
- barcode: ONLY if a barcode is clearly in view, the digits printed under it exactly as you read them (8 to 14 digits, no spaces). Omit the key entirely if no barcode is visible or you are not sure of every digit; Nova checks the digits and a wrong one is worse than none.
- confidence: "high" or "low" — low if the portion or a key value genuinely can't be pinned down from the photos + note
- question: if confidence is low, ONE short clarifying question that would most improve the estimate. Empty string if high.${noteLine}${notFoodInstruction}

Image path(s):
${imageList}

Output ONLY a JSON object with these keys: name, macros, components, confidence, question (and barcode only when one is visible). No markdown, no code fences, no commentary before or after.`;
  }

  if (mode === 'meal') {
    return `Look at the photo(s) of food at the paths below and estimate its nutrition. This is a photo of the actual meal/snack itself, not a printed label — you're visually judging portion size and likely ingredients/preparation.

- name: a short, natural description of what's in the photo
- macros: {p, c, f, kcal} — your best estimate for the portion shown (grams of protein/carbs/fat, whole-number kcal)
- components: the plate broken into the parts you can actually see, each {name, grams, p, c, f, kcal} — "chicken thigh, cooked" 180g, "jasmine rice, cooked" 200g, "sauce" 40g. name is a plain, searchable food-database name. Nova looks every part up in USDA FoodData Central and scales it by your grams, so GRAMS ARE THE JOB; your p/c/f/kcal are only a fallback for a part the database cannot find. Prefer FEWER, well-judged lines over many guessed ones.
- confidence: "high" or "low" — low if portion size, hidden ingredients (oil, sauce, dressing), or preparation are genuinely hard to judge from the photo
- question: if confidence is low, ONE short clarifying question that would meaningfully improve the estimate. Empty string if confidence is high.${noteLine}${notFoodInstruction}

Image path(s):
${imageList}

Output ONLY a JSON object with exactly these keys: name, macros, components, confidence, question. No markdown, no code fences, no commentary before or after.`;
  }

  if (mode === 'label-per100') {
    // the recipe editor's label pass: Nova does the arithmetic (labelMacros.js),
    // so the model's whole job is the per-100g column, read precisely
    return `Read the nutrition information panel in the photo at the path below and extract the PER 100 g (or per 100 mL) column exactly as printed. Do NOT scale, estimate a portion, or add anything up — the software does that.
- name: the product name from the packaging (brand + product), or a reasonable generic description if no packaging is visible
- per100: {p, c, f, kcal} — protein, carbohydrate (total, not "of which sugars") and fat in grams per 100 g/mL, and energy in kcal per 100 g/mL. If the panel only shows kJ (common on Australian labels), convert: kcal = kJ / 4.184, rounded to the nearest whole number. If there is genuinely no per-100 column, derive it from the per-serving column and the printed serving size in grams.
- servingGrams: the printed serving size in grams (or mL), as a number, or null if not shown
- cells: where each per-100 value is printed in the photo, so he can see what was read: {p, c, f, kcal}, each [left, top, right, bottom] as fractions of the photo's width and height (0 to 1), boxing just that printed number (for kcal, the energy figure you converted). null if any of the four was derived rather than read
- confidence: "high" or "low" — low if any of the four per-100 values is blurry, cut off, or had to be derived
- question: if confidence is low, ONE short question that would fix it (e.g. "can you retake with the whole panel in frame?"). Empty string if high.${notFoodInstruction}
Image path(s):
${imageList}
Output ONLY a JSON object with exactly these keys: name, per100, servingGrams, cells, confidence, question. No markdown, no code fences, no commentary before or after.`;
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

// Describe-it mode: no photo, just words — "1 large movie popcorn from Village
// Cinemas". Named chain items are exactly where a quick lookup beats a guess,
// so this mode alone gets WebSearch (read-only, budget-capped). The result is
// the SAME shape as a photo scan, so it flows through the identical preview →
// confirm path and is never logged without his say-so.
export function buildDescribePrompt(description) {
  return `Break this food down into its components with WEIGHTS. Australian context (Woolworths/Coles/Aldi products, AU chain sizing) unless the description says otherwise.

The description: "${description}"

YOUR JOB IS THE BREAKDOWN, NOT THE ARITHMETIC. Nova looks every component up in USDA FoodData Central and computes the totals itself, so you must NOT try to recall or add up calories — a remembered number is exactly what this replaces. Asked the same pizza twice, remembered numbers gave 1050 kcal/50g protein and then 940/36g; a weighed breakdown gives the same answer both times.

For each component:
- name: a plain, searchable food name a nutrition database would hold — "mozzarella cheese", "pizza dough", "pepperoni", "rolled oats", "chicken breast, grilled". NOT a brand or a dish name unless the dish itself is the database entry (e.g. "pepperoni pizza" is fine as ONE component if you cannot sensibly split it).
- grams: your best estimate of the ACTUAL cooked/served weight of that component.
- per100g: {p, c, f}, typical grams of protein, carbohydrate and fat in 100 g of that food. Nova uses this ONLY when the database has no match (gelato flavours, branded sweets, restaurant dishes) and shows it as an estimate, so always give it.

Getting the WEIGHTS right is the whole job — that is where accuracy lives. Real anchors: a large (~13 inch) pizza is 800-1000g total; a restaurant chicken breast 150-200g; a slice of bread 35g; a tablespoon of oil 14g; a medium banana 118g peeled; a standard AU takeaway burger 220-280g.

- Respect any size or quantity given ("large", "two", "half of"). If a size that matters is missing, still give your best single estimate AND flag it.
- Prefer FEWER, well-weighed components over many uncertain ones. A whole dish as one well-weighed entry beats six guessed sub-parts.
- Search ONLY if a named branded/chain item's real serving size is genuinely unknown to you and would change the weights. One search, then answer.

Also give:
- name: a short natural name for the whole thing, including venue/brand if given
- confidence: "high" or "low" — low when the portion genuinely cannot be pinned down
- question: if low, the ONE question that would most improve it (e.g. "was that a 9-inch or a 13-inch?"). Empty string if high.

Output ONLY a JSON object with exactly these keys: name, components, confidence, question — where components is an array of {name, grams, per100g}. No markdown, no code fences, no commentary.`;
}

// THE ITEMISED PLATE (ATHLETE-AI-PLAN #3): a photo's breakdown is kept, not
// collapsed. Shape matches the describe path's USDA components so the log,
// the preview and the delete-one-line path all read one thing. A line with no
// name or no energy is dropped rather than shown as a zero.
function normalizeComponents(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map((c) => {
    const name = String(c?.name || '').trim().slice(0, 80);
    const m = c?.macros && typeof c.macros === 'object' ? c.macros : c || {};
    const macros = { p: Number(m.p) || 0, c: Number(m.c) || 0, f: Number(m.f) || 0, kcal: Math.round(Number(m.kcal) || 0) };
    const grams = Number(c?.grams);
    // a weighed part with no figures of its own is still worth a database lookup
    if (!name || (macros.kcal <= 0 && !(Number.isFinite(grams) && grams > 0))) return null;
    return { name, ...(Number.isFinite(grams) && grams > 0 ? { grams: Math.round(grams) } : {}), macros, ...(c?.label === true ? { label: true } : {}) };
  }).filter(Boolean).slice(0, 24);
}

export function normalizeResult(parsed) {
  const macros = parsed.macros || {};
  const components = normalizeComponents(parsed.components);
  return {
    name: String(parsed.name || '').trim(),
    macros: {
      p: Number(macros.p) || 0,
      c: Number(macros.c) || 0,
      f: Number(macros.f) || 0,
      kcal: Number(macros.kcal) || 0,
    },
    // one line is not a breakdown — it is the same number twice
    ...(components.length > 1 ? { components } : {}),
    // the model's parts, kept until code has audited them (applyDatabaseToScan strips this)
    _parts: components,
    // digits the model says it read off a barcode: unverified until code checks them
    ...(parsed.barcode != null && String(parsed.barcode).replace(/\D/g, '') ? { _barcodeRead: String(parsed.barcode).replace(/\D/g, '').slice(0, 14) } : {}),
    confidence: parsed.confidence === 'low' ? 'low' : 'high',
    question: parsed.question ? String(parsed.question).trim() : '',
    // label-per100 mode (the recipe editor) — absent on every other scan
    ...(parsed.per100 && typeof parsed.per100 === 'object' ? { per100: { p: Number(parsed.per100.p) || 0, c: Number(parsed.per100.c) || 0, f: Number(parsed.per100.f) || 0, kcal: Number(parsed.per100.kcal) || 0 } } : {}),
    ...(parsed.servingGrams != null && Number.isFinite(Number(parsed.servingGrams)) ? { servingGrams: Number(parsed.servingGrams) } : {}),
    // where each per-100 value sat on the photo (label-per100 only); checked by products.cleanCells
    ...(parsed.cells && typeof parsed.cells === 'object' ? { cells: parsed.cells } : {}),
  };
}

// PHOTOS USE THE DATABASE. A meal or auto scan arrives as parts and grams
// from the model; code looks each part up in USDA, scales it and sums. Label
// modes are untouched: a printed label is already the ground truth. If the
// lookup cannot run at all the model's own result stays, unlabelled as
// database-backed, rather than the scan being lost.
export async function applyDatabaseToScan(result, { mode, lookupFn, lookup = true } = {}) {
  const parts = result._parts || [];
  const { _parts, _barcodeRead, ...clean } = result;
  if (mode === 'label' || mode === 'label-per100' || !parts.length) return clean;
  const { resolvePhotoParts } = await import('./nutritionFacts.js');
  const r = await resolvePhotoParts(parts, { ...(lookupFn ? { lookupFn } : {}), lookup });
  if (!r.components.length) return clean;
  const keepLines = r.components.length > 1 || r.components[0].sourced;
  const allEstimated = r.sourced === 0;
  const { components: _old, ...rest } = clean;
  return {
    ...rest,
    macros: r.macros,
    ...(keepLines ? { components: r.components } : {}),
    sourceNote: r.unsourced
      ? `${r.sourced} of ${r.components.length} parts matched to USDA data or the label; the rest are estimated. Energy computed from the macros.`
      : `All ${r.components.length} parts matched to USDA data or the label. Energy computed from the macros.`,
    // nothing matched means every number is the model's own guess
    confidence: allEstimated ? 'low' : clean.confidence,
    ...(allEstimated && !clean.question ? { question: 'None of this matched a food database, so these are estimates. Check the weights.' } : {}),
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
  const single = (result.components?.length || 0) <= 1;
  if (!single) {
    return { ...result, barcode: v.code, barcodeNote: `Barcode ${v.code} is ${product.name} (${product.source}). I left it out of the plate; log it separately if you ate it.` };
  }
  const { name, macros, source, fibreG, sugarG, sodiumMg, fdcId } = product;
  const { components: _drop, ...rest } = result;
  return {
    ...rest,
    name,
    macros,
    barcode: v.code,
    ...(fibreG != null ? { fibreG } : {}), ...(sugarG != null ? { sugarG } : {}), ...(sodiumMg != null ? { sodiumMg } : {}), ...(fdcId ? { fdcId } : {}),
    sourceNote: `Matched by barcode ${v.code} to ${name} (${source}). Check it against the pack.`,
    barcodeNote: `Barcode ${v.code} is ${name} (${source}).`,
    confidence: 'high',
    question: '',
  };
}

export function startFoodScan(mode, imagePaths, workDir, note, deps = {}) {
  const promptModeEarly = mode === 'meal' ? 'meal' : mode === 'label' ? 'label' : mode === 'label-per100' ? 'label-per100' : 'auto';
  // both label modes are OCR — the fast lane
  const lane = promptModeEarly.startsWith('label') ? 'scan-food-label' : 'scan-food-meal';
  if (!laneEnabled(lane)) throw laneOffError(lane);
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', result: null, error: null };
  jobs.set(jobId, job);

  // Explicit 'label'/'meal' still honored (legacy + tests); anything else —
  // notably the multi-photo UI's 'auto' — fuses labels + food + note together.
  const promptMode = promptModeEarly;
  const prompt = buildPrompt(promptMode, imagePaths, note);
  // label OCR → fast model; meal/auto (visual + multi-photo fusion) → strong model
  const model = modelFor(lane);
  const args = [
    '-p', prompt,
    '--permission-mode', 'bypassPermissions',
    // reads the photo and nothing else — MCP servers stay unbooted too
    ...boundaryArgs('Read'),
    '--output-format', 'json',
    '--no-session-persistence',
  ];
  args.push('--model', model, ...effortArgs(lane)); // modelFor never returns empty — the flag is always named
  // stdin closed: an open pipe makes the CLI wait 3 s for input (measured 18 Oct 2026)
  const child = spawn(CLAUDE_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('close', (code) => {
    if (code !== 0) {
      job.status = 'error';
      job.error = stderr.trim() || `claude exited with code ${code}`;
    } else {
      try {
        const outer = parseEnvelope(stdout, { lane });
        const text = (outer.result || '').trim();
        const jsonMatch = firstBalancedObjectMatch(text);
        // The prompt asks for JSON no matter what the image shows, but if the model
        // ever breaks that (e.g. an unusual photo) fall back to its own plain-text
        // explanation rather than a generic parse-failure message.
        if (!jsonMatch) throw new Error(text.slice(0, 200) || 'No response received');
        const normalized = normalizeResult(parseModelJson(jsonMatch[0]));
        const read = promptMode === 'auto' ? normalized._barcodeRead : '';
        // status stays 'running' while code audits the parts
        applyDatabaseToScan(normalized, { mode: promptMode, lookupFn: deps.lookup })
          .catch(() => { const { _parts, _barcodeRead, ...own } = normalized; return own; })
          .then((done) => applyBarcodeToScan(done, { read, lookupFn: deps.barcode }).catch(() => done))
          .then((done) => { job.result = done; job.status = 'ready'; });
      } catch (e) {
        job.status = 'error';
        job.error = e.message;
      }
    }
    rm(workDir, { recursive: true, force: true }).catch(() => {});
  });
  child.on('error', (err) => {
    job.status = 'error';
    job.error = err.message;
    rm(workDir, { recursive: true, force: true }).catch(() => {});
  });

  return jobId;
}

// ONE RUN OF THE DESCRIBE LANE: his words in, a usable breakdown out, or an
// error that says what really happened. The envelope is read before the exit
// code, so a usage limit is known as one.
function describeOnce(text) {
  return new Promise((resolve, reject) => {
    // stdin closed: an open pipe makes the CLI wait 3 s for input (measured 18 Oct 2026)
    const child = spawn(CLAUDE_BIN, [
      '-p', buildDescribePrompt(text),
      '--permission-mode', 'bypassPermissions',
      ...boundaryArgs('WebSearch'),
      '--strict-mcp-config',
      '--output-format', 'json',
      '--model', modelFor('food-describe'), // was unpinned until the model board
      ...effortArgs('food-describe'),
      '--no-session-persistence',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      try {
        const outer = parseEnvelope(stdout, { lane: 'food-describe', code, stderr });
        const found = firstBalancedObjectMatch(String(outer.result || ''));
        let parsed = null;
        try { parsed = found && parseModelJson(found[0]); } catch { /* unreadable: said below */ }
        if (!Array.isArray(parsed?.components) || !parsed.components.length) throw new Error('no JSON breakdown in the reply');
        resolve(parsed);
      } catch (e) { reject(e); }
    });
  });
}

// A crash or an unreadable reply is usually a one-off, so it gets one more go.
// A usage limit does not.
async function describeWithRetry(text, { retryMs = 800 } = {}) {
  try {
    return await describeOnce(text);
  } catch (e) {
    if (e.limited) throw e;
    console.warn(`food describe: trying once more. ${String(e.message).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, retryMs));
    return describeOnce(text);
  }
}

// Same job map and result shape as a photo scan, so the client polls the very
// same endpoint and renders the very same preview.
export function startFoodDescribe(description, deps = {}) {
  const text = String(description || '').replace(/\s+/g, ' ').trim();
  if (text.length < 3) throw new Error('describe what you ate in a few more words');
  if (text.length > 300) throw new Error('keep the description under 300 characters');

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
    let parsed;
    try {
      parsed = await describeWithRetry(text, deps);
    } catch (e) {
      await runLocal('failed', e);
      return;
    }
    // THE MODEL BROKE IT DOWN; CODE DOES THE SUMS. Each component is
    // looked up in USDA FoodData Central, scaled to its real weight, and
    // the energy derived from the macros, so every number names its source.
    // A food USDA does not list keeps the model's own per-100 g figure,
    // labelled estimated. Until 27 Dec 2026 the prompt never asked for that
    // figure, so a dessert was read correctly, thrown away, and
    // shown as 0 kcal with Claude blamed for it.
    try {
      const { computeFromComponents } = await import('./nutritionFacts.js');
      const computed = await computeFromComponents(parsed.components, deps.lookup ? { lookupFn: deps.lookup } : {});
      if (!computed.components.length) {
        await runLocal('failed', new Error('Neither the food database nor Claude had figures for this'));
        return;
      }
      settled = true;
      const missed = computed.missed.map((m) => ({ ...m, macros: null, unmatched: true, sourced: false, source: 'not matched: add its macros' }));
      const estimated = computed.sourced === 0;
      job.result = {
        name: String(parsed.name || '').trim() || text,
        macros: computed.macros,
        components: [...computed.components, ...missed],
        sourceNote: computed.note,
        confidence: parsed.confidence === 'low' || missed.length || computed.unsourced > computed.sourced ? 'low' : 'high',
        // a part with no figure is not in the total, so it is always said first
        question: missed.length
          ? `No figures found for ${missed.map((m) => m.name).join(', ')}, so the total leaves it out. What was in it?`
          : String(parsed.question || '').trim() || (estimated ? 'None of this matched a food database, so these are estimates. Check the weights.' : ''),
        ...(missed.length ? { unmatched: missed.map((m) => m.name) } : {}),
      };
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
    const prompt = buildRefinePrompt({ name: previous.name, lines: previous.lines, correction: said, history: past, him });
    const run = deps.run || ((args) => new Promise((resolve, reject) => {
      // stdin closed: an open pipe makes the CLI wait 3 s for input (measured 18 Oct 2026)
      const child = spawn(CLAUDE_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(err.trim() || `claude exited with code ${code}`))));
      child.on('error', reject);
    }));
    const stdout = await run([
      '-p', prompt,
      '--permission-mode', 'bypassPermissions',
      ...boundaryArgs(''), // words in, words out: no tools at all
      '--output-format', 'json',
      '--model', modelFor('food-refine'),
      ...effortArgs('food-refine'),
      '--no-session-persistence',
    ]);
    const outer = parseEnvelope(stdout, { lane: 'food-refine' });
    const text = (outer.result || '').trim();
    const m = firstBalancedObjectMatch(text);
    if (!m) throw new Error(text.slice(0, 200) || 'No response received');
    const r = applyRefine(previous, parseModelJson(m[0]));
    job.result = {
      name: r.name,
      macros: r.macros,
      // every line rides, even one: a refined plate is always shown whole
      components: r.lines,
      confidence: r.question ? 'low' : 'high',
      question: r.question,
      changes: r.changes,
      diff: r.diff,
    };
    job.status = 'ready';
  })().catch((e) => { job.status = 'error'; job.error = e.message; });
  return jobId;
}

export function getFoodScanJob(jobId) {
  return jobs.get(jobId) || null;
}
