// REFINE AN ESTIMATE IN WORDS, AS MANY TIMES AS HE LIKES (26 Sep 2026).
//
// His report, with the plate photo: "It wouldn't let me refine it further
// after my initial answer as it claimed this photo was a beef rissole but it
// was vegetarian... I should be able to continue adding refinements if I have
// any before logging it."
//
// Two faults sat under that. A correction was only possible when the scan
// itself asked a question, so a confident wrong answer could not be argued
// with. And the one refine path there was re-uploaded every photo and re-ran
// the whole vision pass, which over mobile data failed before reaching the
// Mac ("Load failed") and took ~17 s even when it worked.
//
// So a refinement is TEXT: the plate as it stands plus his sentence. The
// model decides which lines his words change (a language judgement); this
// code does everything numeric:
//   - a line the model says to KEEP is copied from the previous estimate
//     verbatim, so its numbers cannot drift because he mentioned something else;
//   - a line that only changes AMOUNT is rescaled here from its own numbers:
//     "it was 300 g" is a multiplication, never a new estimate (28 Dec 2026);
//   - a NEW or CHANGED line is priced by plateRead.js, exactly as a photo's is:
//     label or published figures, then the Australian table, alcohol counted;
//   - the total is the sum of the lines, and the diff he sees is computed by
//     comparing the two plates, not narrated by the model.

import { readPlate, kcalRange, onTheScale, NO_KNOWN } from './plateRead.js';
import { REAL_WEIGHTS } from './plateBrief.js';
import { tableFood } from './foodTable.js';

const MAX_LINES = 24;
const r1 = (n) => Math.round((Number(n) || 0) * 10) / 10;

export function buildRefinePrompt({ name, lines, correction, history = [], him = '', known = [] }) {
  const plate = lines.map((l, i) => (l.unmatched ? `${i}. ${l.name}${l.grams ? ` (${l.grams} g)` : ''} — NO FIGURES YET` : `${i}. ${l.name}${l.grams ? ` (${l.grams} g)` : ''} — ${r1(l.macros.p)} g protein, ${r1(l.macros.c)} g carbs, ${r1(l.macros.f)} g fat`)).join('\n');
  const said = history.length ? `\nWhat he already told you about this plate, oldest first:\n${history.map((h) => `- "${h}"`).join('\n')}\n` : '';
  return `You are refining a nutrition estimate of one plate of food Hayden ate. The current estimate${name ? ` ("${name}")` : ''} is these numbered lines:
${plate}
${said}${him ? `\nWhat he has said about how he eats: ${him}\n` : ''}
His correction now: "${correction}"
${known.length ? `\nNova already holds exact figures for these. When his words mean one of them, give that line "known": its id, and n: how many of it he had.\n${known.join('\n')}\n` : ''}
Revise the plate to reflect everything he has said. Rules:
- A line his words do not change: output {"keep": <its number>} and nothing else for it. Do not restate or adjust its numbers.
- A line that is the same food in a different AMOUNT: output {"keep": <its number>, "g": <the new weight in grams>}, or {"keep": <its number>, "times": <0.5 for half, 2 for double>} when he gives a share. Nova rescales it.
- A line that is a different food or cooked differently: output a replacement line, described below (a vegetarian rissole is not a beef rissole). Keep the old weight unless he changes it.
- A line marked NO FIGURES YET: never keep it. Output a replacement with your best estimate, using his words for the amount and a typical portion otherwise.
- Something he says he did not eat: leave it out.
- Something he says he also ate: add a new line.
- If he gives the weight of the whole plate, keep the lines and set "total" to it in grams. Nova rescales them.
- Never output calories for the plate; Nova adds it up.

A new or replacement line is {"name", "brand", "n", "find", "g", "by", "kcal", "p", "c", "f", "alc"}:
- name: what it is, with how it was cooked. brand: only when he names one. n: how many, when it is counted.
- find: the same food the way the Australian food table writes it, main food first, generic words ("Chicken, breast, lean, grilled, no added fat"; "Patty or rissole, vegetable"; "Beer, full strength").
- g: the weight eaten in grams. by: "words" when he gave the amount, otherwise "eye".
- kcal, p, c, f, alc: your own figures PER 100 GRAMS of that food as eaten; carbohydrate without fibre; alcohol in grams, 0 unless it is an alcoholic drink.
${REAL_WEIGHTS}

Also give:
- "name": a short name for the whole plate, updated if the correction changes what it is.
- "changes": one short plain sentence saying what you changed, e.g. "Swapped the beef rissole for a vegetable one." If nothing needed changing, say so.
- If his words are genuinely ambiguous about an amount, you may add "question": one short question. Otherwise "".

Output ONLY a JSON object: {"name": "...", "lines": [ ... ], "changes": "...", "question": ""}. No markdown, no commentary.`;
}

/** A model-proposed line, priced and checked. Null when it cannot be a real portion. */
export function freshLine(raw, { known = NO_KNOWN } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const row = readPlate({ items: [{ ...raw, g: raw.g ?? raw.grams, by: raw.by || 'words' }] }, { known }).components[0];
  if (!row?.macros || !(row.macros.kcal > 0)) return null;
  // a portion cannot weigh less than the macros inside it
  if (row.grams && row.macros.p + row.macros.c + row.macros.f > row.grams * 1.05) return null;
  return row;
}

const EXTRAS = [['fibreG', 1], ['sugarG', 1], ['sodiumMg', 0]];
/** The same food, `k` times as much of it: every figure moves together. */
export function scaleLine(line, k) {
  const out = { ...line, macros: { p: r1(line.macros.p * k), c: r1(line.macros.c * k), f: r1(line.macros.f * k), kcal: Math.round(line.macros.kcal * k) } };
  if (line.grams > 0) out.grams = Math.max(1, Math.round(line.grams * k));
  for (const [key, dp] of EXTRAS) if (Number.isFinite(line[key])) out[key] = dp ? r1(line[key] * k) : Math.round(line[key] * k);
  delete out.gramsLow; delete out.gramsHigh; // a weight he gave has no range
  return out;
}

/**
 * HE WEIGHED THE PLATE. Every line is rescaled so they add up to it, at once and
 * with no model: on 102 weighed meals it halved the bad misses. A drink stands
 * beside the plate, so it stays, and so does any line in `set`, whose weight he
 * gave by itself.
 * → { lines, k } or null when a line has no weight or the figure cannot be right.
 */
export function weighPlate(lines, total, { set = new Set() } = {}) {
  const whole = Number(total);
  if (!(whole > 0) || !lines.length || !lines.every((l) => l.macros)) return null;
  // the table's own name for a line says best whether it was poured ("VB" is a beer)
  const on = onTheScale(lines.map((l) => ({ l, name: l.name, find: tableFood(l.ausnutId)?.n, g: l.grams })), whole).map((x) => x.l);
  if (!on.every((l) => l.grams > 0)) return null;
  const loose = on.filter((l) => !set.has(l));
  const left = whole - on.filter((l) => set.has(l)).reduce((a, l) => a + l.grams, 0);
  const k = left / loose.reduce((a, l) => a + l.grams, 0);
  if (!loose.length || !(k >= 0.2 && k <= 5)) return null;
  return { lines: lines.map((l) => (loose.includes(l) ? scaleLine(l, k) : l)), k };
}

const sum = (lines) => {
  const t = lines.reduce((a, l) => ({ p: a.p + l.macros.p, c: a.c + l.macros.c, f: a.f + l.macros.f, kcal: a.kcal + l.macros.kcal }), { p: 0, c: 0, f: 0, kcal: 0 });
  return { p: r1(t.p), c: r1(t.c), f: r1(t.f), kcal: Math.round(t.kcal) };
};

/**
 * Apply the model's revision to the previous plate. Pure.
 * Returns { name, lines, macros, diff: { removed, added, kept, kcalDelta }, changes, question }.
 * Throws when the answer cannot be trusted at all (no usable lines).
 */
export function applyRefine(previous, parsed, { known = NO_KNOWN } = {}) {
  const prev = previous.lines || [];
  const rawLines = Array.isArray(parsed?.lines) ? parsed.lines.slice(0, MAX_LINES) : null;
  if (!rawLines) throw new Error('the refinement came back without a plate');
  const used = new Set();
  let lines = [];
  const added = [];
  let skipped = 0;
  const set = new Set(); // lines whose weight he gave in this very sentence
  const unweighed = [];
  for (const raw of rawLines) {
    const k = raw && raw.keep != null ? Number(raw.keep) : null;
    if (k != null && Number.isInteger(k) && prev[k] && !used.has(k)) {
      const g = Number(raw.g ?? raw.grams); const times = Number(raw.times);
      const by = g > 0 && prev[k].grams > 0 ? g / prev[k].grams : times > 0 ? times : 1;
      used.add(k);
      // a weight for a line that never had one: there is nothing to scale it from
      if (g > 0 && !(prev[k].grams > 0) && !prev[k].unmatched) unweighed.push({ name: prev[k].name, g });
      const line = (by !== 1 || g > 0) && by > 0.02 && by < 50 && !prev[k].unmatched && (prev[k].grams > 0 || times > 0) ? { ...scaleLine(prev[k], by), fresh: true } : { ...prev[k], fresh: false };
      if (g > 0) set.add(line);
      lines.push(line);
      continue;
    }
    const line = freshLine(raw, { known });
    if (line) { lines.push({ ...line, fresh: true }); added.push(line.name); }
    else skipped += 1;
  }
  if (!lines.length) throw new Error('the refinement left nothing on the plate — say it another way');
  if (Number(parsed.total) > 0) lines = weighPlate(lines, parsed.total, { set })?.lines || lines;
  const removed = prev.filter((_, i) => !used.has(i)).map((l) => l.name);
  const before = sum(prev);
  const macros = sum(lines);
  return {
    name: String(parsed?.name || previous.name || '').trim().slice(0, 120) || previous.name || 'Meal',
    lines,
    macros,
    range: kcalRange(lines),
    diff: { removed, added, kept: used.size, kcalDelta: macros.kcal - before.kcal, skipped },
    // never the model's word for a change that could not be made
    changes: unweighed.length ? `No weight on file for ${unweighed.map((u) => u.name).join(', ')}, so it was left as it was.` : String(parsed?.changes || '').trim().slice(0, 240),
    question: unweighed.length ? `How much of the ${unweighed[0].name} did you have: half, all of it, or twice as much?` : String(parsed?.question || '').trim().slice(0, 200),
  };
}

/** The previous plate as the client sends it, normalised. Pure. */
export function previousPlate({ name, lines, macros }) {
  const clean = (Array.isArray(lines) ? lines : []).map((l) => {
    const m = l?.macros && typeof l.macros === 'object' ? l.macros : l || {};
    const out = { name: String(l?.name || '').trim().slice(0, 80), macros: { p: r1(m.p), c: r1(m.c), f: r1(m.f), kcal: Math.round(Number(m.kcal) || 0) } };
    const g = Number(l?.grams);
    if (Number.isFinite(g) && g > 0) out.grams = Math.round(g);
    // a line nobody had figures for is unknown, never a real zero
    if (l?.unmatched === true) out.unmatched = true;
    // where a kept line's figures came from is part of the line, so it stays with it
    if (l?.source) out.source = String(l.source).slice(0, 160);
    if (l?.sourced != null) out.sourced = !!l.sourced;
    if (Number(l?.gramsHigh) > Number(l?.gramsLow)) { out.gramsLow = Number(l.gramsLow); out.gramsHigh = Number(l.gramsHigh); }
    for (const [key] of EXTRAS) if (l?.[key] != null && Number(l[key]) >= 0) out[key] = Number(l[key]);
    return out;
  }).filter((l) => l.name).slice(0, MAX_LINES);
  // a single-line estimate (a label, a bar) still refines: it is one line
  if (!clean.length && name && macros) {
    clean.push({ name: String(name).trim().slice(0, 80), macros: { p: r1(macros.p), c: r1(macros.c), f: r1(macros.f), kcal: Math.round(Number(macros.kcal) || 0) } });
  }
  return { name: String(name || '').trim().slice(0, 120), lines: clean };
}
