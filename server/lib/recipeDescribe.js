// A RECIPE FROM ONE SENTENCE AND SOME PHOTOS (29 Nov 2026).
//
// He types "Sourdough toast, 2 eggs and 3 rashers of bacon" and adds photos
// (nutrition labels, the plate, a recipe card). Doctrine split, strict:
//   - the MODEL splits his words into lines with an amount and a weight per
//     unit, and reads each label's per-100 column exactly as printed
//   - CODE does every multiplication, every database lookup and every sum
// A label is one ingredient's numbers, never the recipe: the bacon label's
// own ingredient list ("pork, water, salt") is ignored; the line stays
// "3 rashers of bacon".
import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { modelFor, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { boundaryArgs } from './spawnBoundary.js';
import { parseEnvelope } from './modelSpend.js';
import { lookupPer100g, energyOf } from './nutritionFacts.js';
import { plainCause } from './plainCause.js';
import { registerJobMap } from './jobRegistry.js';

const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
const CATEGORIES = ['CORE DAILY MEALS', 'ROTATION / SWAP MEALS', 'TREATS'];
const KINDS = ['label', 'plate', 'recipe', 'other'];
export const HINT_KINDS = ['label', 'plate', 'recipe'];
const MATCH_SPREAD = 2;
const jobs = registerJobMap('recipeDescribe', new Map());

const r1 = (n) => Math.round(n * 10) / 10;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const macro4 = (m = {}) => ({ p: num(m.p), c: num(m.c), f: num(m.f), kcal: num(m.kcal) });
const hasAny = (m) => m.kcal > 0 || m.p + m.c + m.f > 0;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function buildDescribeRecipePrompt({ text, imagePaths = [], hints = [] }) {
  const photoLines = imagePaths.map((p, i) => {
    const h = hints[i];
    return `- photo ${i + 1} (index ${i}): ${p}${h ? ` — he marked this as the ${h}` : ''}`;
  }).join('\n');
  return `You are turning what he said, and any photos, into a recipe's INGREDIENT LINES with weights. Australian context. Nova's code looks up foods and does all the arithmetic, so GRAMS ARE THE JOB: never recall or add up calorie totals.

What he wrote: ${text ? `"${text}"` : '(nothing; work from the photos)'}

${imagePaths.length ? `Photos (read each with the Read tool):\n${photoLines}\nHis tags are a hint from his phone. If a photo plainly shows something else, trust the photo and report what it shows in photos[].kind.` : 'There are no photos.'}

Rules:
- Split his sentence into one line per ingredient. "text" is his own words for that line ("3 rashers of bacon"). "food" is a plain, searchable food name as HE called it ("bacon", "sourdough bread", "egg").
- A nutrition label is ONE ingredient's numbers, never the recipe. Its printed ingredient list (pork, water, salt...) is ignored. Name the line after what he called the food, not the label's ingredients.
- Read a label's per-100 g (or mL) column exactly as printed: per100 {p, c, f, kcal}; carbohydrate is total, not "of which sugars". If only kJ is shown, kcal = kJ / 4.184. If there is no per-100 column, derive it from the per-serving column and the printed serving size.
- Attach a label to the line it belongs to: set that line's "photo" to the photo's index, and the photo's "line" to the line's index. If a label matches nothing he wrote, add a line for it named after the product and set its photo.
- A recipe card or screenshot photo may supply the lines and method when his text is empty.
- Prefer his amounts. When he gave no amount for a line, choose a normal single serve and set "guessed": true on that line (Nova shows it as a guess); otherwise "guessed": false.
- For each line: count (a number), unit (singular: slice, egg, rasher, g, ml, cup, tbsp, piece...), gramsEach (grams of ONE unit; 1 for "g" and for "ml" of water-like liquids), est {p, c, f, kcal} (your own rough figure for the whole line, used only if the database misses).
- servings: how many servings the whole recipe makes (a whole number, at least 1; a single meal is 1).
- name: a short natural name for the WHOLE meal, naming its main parts ("Bacon & Eggs on Sourdough"), never just one ingredient. category: one of ${CATEGORIES.map((c) => `"${c}"`).join(', ')} (everyday meal = CORE, occasional = ROTATION, dessert/snack = TREATS).
- method: short steps, or an empty array.
- confidence: "high" or "low". question: ONE short question if low, else an empty string.

Output ONLY a JSON object with exactly these keys: name, category, servings, lines, photos, method, confidence, question.
lines: [{ "text", "food", "count", "unit", "gramsEach", "guessed": true|false, "photo": index or null, "est": {p,c,f,kcal} }]
photos: [{ "index", "kind": "label"|"plate"|"recipe"|"other", "product", "per100": {p,c,f,kcal} or null, "line": index or null }]
No markdown, no code fences, no commentary.`;
}

/**
 * Pure assembly: the model's JSON + a lookup function -> the result. Every
 * number here is code's. onProgress(stage) is called with honest counts.
 */
export async function assembleDescribe(parsed, { lookupFn = lookupPer100g, onProgress } = {}) {
  const p = parsed || {};
  const photos = (Array.isArray(p.photos) ? p.photos : []).map((ph) => ({
    index: Number.isInteger(Number(ph?.index)) ? Number(ph.index) : null,
    kind: KINDS.includes(ph?.kind) ? ph.kind : 'other',
    product: ph?.product ? String(ph.product).trim() : null,
    per100: ph?.per100 && hasAny(macro4(ph.per100)) ? macro4(ph.per100) : null,
    line: Number.isInteger(Number(ph?.line)) && ph?.line !== null ? Number(ph.line) : null,
  })).filter((ph) => ph.index !== null);
  const rawLines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 30);
  if (!rawLines.length) throw new Error('Nova could not find any ingredients in that');

  const labelFor = (line, i) => {
    const byLine = Number.isInteger(Number(line.photo)) && line.photo !== null
      ? photos.find((ph) => ph.index === Number(line.photo) && ph.kind === 'label' && ph.per100) : null;
    return byLine || photos.find((ph) => ph.kind === 'label' && ph.per100 && ph.line === i) || null;
  };
  const labelCount = photos.filter((ph) => ph.kind === 'label').length;
  // every line is looked up, a labelled one too (its fallback if he takes the label off)
  const lookupCount = rawLines.length;
  const say = (s) => { try { onProgress?.(s); } catch { /* progress is cosmetic */ } };
  say(`Reading ${plural(labelCount, 'label')}, looking up ${plural(lookupCount, 'food')}`);

  const used = new Set();
  const lines = [];
  let looked = 0;
  for (const [i, l] of rawLines.entries()) {
    const food = String(l.food || l.text || '').trim().slice(0, 80);
    const count = num(l.count) > 0 ? num(l.count) : 1;
    const unit = String(l.unit || 'serve').trim().toLowerCase().slice(0, 20) || 'serve';
    let gramsEach = num(l.gramsEach);
    if (gramsEach <= 0 && (unit === 'g' || unit === 'ml')) gramsEach = 1;
    const grams = Math.round(count * gramsEach * 10) / 10;
    const est = macro4(l.est);
    const base = { text: String(l.text || food).trim(), food, count, unit, gramsEach, grams, guessed: l.guessed === true, photo: null };
    const label = labelFor(l, i);
    let per100; let source; let sourceDetail;

    // the line's own standard figures: a database match, else the model's estimate
    const standard = async () => {
      let fact = null; let detail;
      if (grams > 0 && food) {
        looked++;
        say(`Reading ${plural(labelCount, 'label')}, looking up ${plural(lookupCount, 'food')} (${Math.min(looked, lookupCount)} of ${lookupCount})`);
        const k = 100 / grams;
        const own = hasAny(est) ? { own: { p: est.p * k, c: est.c * k, f: est.f * k, kcal: est.kcal * k } } : {};
        fact = await Promise.resolve(lookupFn(food, own)).catch(() => null);
      }
      const u = fact?.per100g;
      if (u) {
        const uk = energyOf(u, grams);
        const who = fact.source || 'USDA FoodData Central';
        const disagrees = hasAny(est) && est.kcal >= 50 && (uk > est.kcal * MATCH_SPREAD || uk < est.kcal / MATCH_SPREAD);
        if (!disagrees) return { per100: { p: num(u.p), c: num(u.c), f: num(u.f), kcal: energyOf(u, 100) }, source: 'usda', sourceDetail: `${who}: ${fact.matched || food}` };
        detail = `estimated; "${fact.matched || food}" (${who}) was too far from the estimate to trust`;
      }
      const k = grams > 0 ? 100 / grams : 0;
      return {
        per100: grams > 0 ? { p: est.p * k, c: est.c * k, f: est.f * k, kcal: est.kcal * k } : { p: 0, c: 0, f: 0, kcal: 0 },
        source: 'estimate',
        sourceDetail: detail || (grams > 0 ? 'estimated; not matched to a database' : 'estimated; no weight to look up'),
      };
    };
    let fallback = null;
    if (label && grams > 0) {
      per100 = label.per100; source = 'label'; used.add(label.index); base.photo = label.index;
      sourceDetail = label.product ? `read from the ${label.product} label` : 'read from the label';
      // FALLBACK (29 Nov, his ask to check each label): if he takes this label
      // off the line on his phone, the line goes back to these figures
      const f = await standard();
      fallback = { per100: { p: r1(f.per100.p), c: r1(f.per100.c), f: r1(f.per100.f), kcal: Math.round(f.per100.kcal) }, source: f.source, sourceDetail: f.sourceDetail };
    } else {
      ({ per100, source, sourceDetail } = await standard());
    }
    const k = grams / 100;
    const macros = grams > 0
      ? { p: r1(per100.p * k), c: r1(per100.c * k), f: r1(per100.f * k), kcal: Math.round(per100.kcal * k) }
      : (source === 'estimate' ? { p: r1(est.p), c: r1(est.c), f: r1(est.f), kcal: Math.round(est.kcal) } : { p: 0, c: 0, f: 0, kcal: 0 });
    lines.push({
      ...base,
      per100: { p: r1(per100.p), c: r1(per100.c), f: r1(per100.f), kcal: Math.round(per100.kcal) },
      macros, source, sourceDetail,
      ...(fallback ? { fallback } : {}),
    });
  }

  const total = lines.reduce((t, x) => ({ p: t.p + x.macros.p, c: t.c + x.macros.c, f: t.f + x.macros.f, kcal: t.kcal + x.macros.kcal }), { p: 0, c: 0, f: 0, kcal: 0 });
  total.p = r1(total.p); total.c = r1(total.c); total.f = r1(total.f);
  const servings = Math.max(1, Math.round(num(p.servings)) || 1);
  const plate = photos.find((ph) => ph.kind === 'plate');
  return {
    name: String(p.name || '').trim(),
    category: CATEGORIES.includes(p.category) ? p.category : 'CORE DAILY MEALS',
    servings,
    lines,
    total,
    perServing: { p: r1(total.p / servings), c: r1(total.c / servings), f: r1(total.f / servings), kcal: Math.round(total.kcal / servings) },
    method: (Array.isArray(p.method) ? p.method : []).map((s) => String(s).trim()).filter(Boolean),
    platePhoto: plate ? plate.index : null,
    unmatchedLabels: photos.filter((ph) => ph.kind === 'label' && !used.has(ph.index)).map((ph) => ph.index),
    // what each photo was read as, so his phone can show it beside the photo
    photos: photos.map(({ index, kind, product, per100 }) => ({ index, kind, product, per100 })),
    confidence: p.confidence === 'low' ? 'low' : 'high',
    question: p.confidence === 'low' ? String(p.question || '').trim() : '',
  };
}

export function startDescribe({ text = '', imagePaths = [], hints = [], workDir }, deps = {}) {
  if (!laneEnabled('recipe-describe')) throw laneOffError('recipe-describe');
  const jobId = randomUUID().slice(0, 8);
  const job = { id: jobId, status: 'running', stage: imagePaths.length ? `Reading ${plural(imagePaths.length, 'photo')}` : 'Reading what you wrote', result: null, error: null };
  jobs.set(jobId, job);
  const cleanup = () => { if (workDir) rm(workDir, { recursive: true, force: true }).catch(() => {}); };
  const fail = (err) => { job.status = 'error'; job.error = plainCause(err); cleanup(); };

  const prompt = buildDescribeRecipePrompt({ text: String(text).trim(), imagePaths, hints });
  const child = spawn(CLAUDE_BIN, [
    '-p', prompt,
    '--permission-mode', 'bypassPermissions',
    ...boundaryArgs('Read'),
    '--model', modelFor('recipe-describe'),
    ...effortArgs('recipe-describe'),
    '--output-format', 'json',
    '--no-session-persistence',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = ''; let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  child.on('error', fail);
  child.on('close', async (code) => {
    if (code !== 0) return fail(new Error(stderr.trim() || `claude exited with code ${code}`));
    try {
      const outer = parseEnvelope(stdout, { lane: 'recipe-describe' });
      const m = firstBalancedObjectMatch((outer.result || '').trim());
      if (!m) throw new Error('No recipe came back from the read');
      const result = await assembleDescribe(parseModelJson(m[0]), { lookupFn: deps.lookup || lookupPer100g, onProgress: (s) => { job.stage = s; } });
      job.result = result; job.stage = 'Done'; job.status = 'ready';
      cleanup();
    } catch (e) { fail(e); }
  });
  return jobId;
}

export function getDescribeJob(jobId) { return jobs.get(jobId) || null; }
