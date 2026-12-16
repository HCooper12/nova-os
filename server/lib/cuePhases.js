// EACH CUE KEEPS ITS PHASE (mockup 139, approved 16 Dec 2026).
//
// The exercise page numbers a lift's researched cues as steps: the ones done
// once ("Before the first rep") and the ones for every rep, which light in
// time with the figure (Press while it presses, Lowering while it lowers).
// That needs to know, per cue, which part of the lift it belongs to. A word
// rule cannot know it ("shoulder blades pinned back and down" reads as
// lowering and is set-up), so a model decides, and code checks and writes:
//
//   - the phase comes from a closed vocabulary (PHASES), one per cue, in
//     order, or the lift keeps unphased steps;
//   - phases are stored WITH the exact cue line they were written for
//     (research.cuePhases.for), so new research never inherits old phases;
//   - the write is one Inbox record whose Undo puts every record back
//     (the research lane's own rails: exercises.applyExerciseResearch).
//
// Which half of the FIGURE is which is not the model's business either: the
// client knows each motion pattern's halves (src/cueSteps.js).

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PHASES = ['setup', 'lower', 'lift', 'throughout'];
export const PER_CALL = 24; // lifts labelled in one model call

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STATE = () => path.join(dataRoot(), 'cue-phases.json');

// " · " is the research lane's separator (exerciseResearch.js asks for it).
// Anything else is one step: a seed or his own prose is never cut up by guess.
export function splitCues(line) {
  const s = String(line || '').trim();
  if (!s) return [];
  return s.split(/\s+·\s+/).map((c) => c.trim()).filter(Boolean);
}

// The code check: an array, one phase per cue, each from the vocabulary.
// Anything else is no phases at all (the steps still show, unlit).
// A HOLD (a stretch, a pose, anything timed rather than repped) has no two
// halves, so it may only take set-up and throughout: "pull the thigh toward
// your chest" on a glute stretch is not a lowering.
export function normalizePhases(cues, raw, { hold = false } = {}) {
  const n = Array.isArray(cues) ? cues.length : splitCues(cues).length;
  if (!n || !Array.isArray(raw) || raw.length !== n) return null;
  const out = raw.map((p) => String(p || '').trim().toLowerCase());
  if (!out.every((p) => PHASES.includes(p))) return null;
  if (hold && out.some((p) => p === 'lift' || p === 'lower')) return null;
  return out;
}

export const isHold = (e) => /_time$/.test(String(e?.trackingType || '')) || e?.muscleGroup === 'Mobility';

// The phases that belong to THIS cue line, or null.
export function phasesFor(research, line) {
  const p = research?.cuePhases;
  if (!p || !line || p.for !== line) return null;
  return normalizePhases(splitCues(line), p.phases); // the hold check ran when it was written
}

// The lifts whose research cues have no phases for their current wording,
// and that a pass has not already tried for exactly that wording.
export function needingPhases(exercises, tried = {}) {
  return (exercises || []).filter((e) => {
    const line = e.research?.cues;
    if (!line || splitCues(line).length < 2) return false;
    if (phasesFor(e.research, line)) return false;
    return tried[e.id] !== line;
  });
}

export function buildPhasePrompt(lifts) {
  return `Each lift below has its form cues, numbered. Give every cue exactly ONE phase, in order:
- "setup": a position you take before the first rep, even one you then keep: the seat, bench or pulley, grip, stance, where a pad sits, shoulder blades set back and down, chest on the pad
- "lift": the working half of every rep (the press, pull, curl, raise, squeeze or stand-up), including the squeeze or pause where the muscle is shortest
- "lower": the other half of every rep (lowering the weight, or letting it return), including the stretch or pause where the muscle is longest
- "throughout": a rule for the movement itself on both halves of every rep, that is not a position you set: no swinging, the elbows stay still while the arm moves, ribs stay down while you press, breathe
Judge the stretched end by the muscle, not by the words "top" and "bottom": the top of a pulldown or a pull-up (arms reaching up) is the stretch, so it is lower; the top of a curl or a calf raise is the squeeze, so it is lift.
A lift marked HOLD is a stretch, a pose or a drill without loaded reps: it has no halves, so give its cues only "setup" or "throughout".

${lifts.map((l) => `id "${l.id}": ${l.name}${isHold(l) ? ' (HOLD)' : ''}\n${splitCues(l.research.cues).map((c, i) => `  ${i + 1}. ${c}`).join('\n')}`).join('\n\n')}

Every lift gets exactly one phase per numbered cue, from those four words only.
Output ONLY this JSON, no fences, no commentary: {"<id>": ["setup", "lift", ...], ...}`;
}

export function parsePhaseAnswer(text) {
  const s = String(text || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return {};
  try { return JSON.parse(s.slice(a, b + 1)) || {}; } catch { return {}; }
}

async function loadTried() {
  try { return JSON.parse(await readFile(STATE(), 'utf8')).tried || {}; } catch { return {}; }
}
async function saveTried(tried) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${STATE()}.tmp`;
  await writeFile(tmp, JSON.stringify({ tried }, null, 2));
  await rename(tmp, STATE());
}

// One pass: label what needs labelling, check it, write it in one go, file
// it. `deps.run(prompt)` returns the model's text (tests inject it).
export async function phasePass(vaultPath, deps = {}) {
  const { loadExerciseLibrary, applyExerciseResearch } = await import('./exercises.js');
  const { exercises } = await loadExerciseLibrary(vaultPath);
  const tried = await loadTried();
  const lifts = needingPhases(exercises, deps.force ? {} : tried);
  if (!lifts.length) return { skipped: true, reason: 'every researched lift has its phases' };
  const run = deps.run || (async (prompt) => {
    const { runTextLane } = await import('./textLane.js');
    return (await runTextLane('cue-phases', prompt, { maxTokens: 2400, json: true })).text;
  });
  const updates = [];
  const notes = [];
  // one round over every lift, then ONE retry for the lifts whose answer code
  // refused (a phase short, a word outside the list, a half on a hold)
  let todo = lifts;
  for (let round = 0; round < 2 && todo.length; round += 1) {
    const refused = [];
    for (let i = 0; i < todo.length; i += PER_CALL) {
      const chunk = todo.slice(i, i + PER_CALL);
      let answer = {};
      try { answer = parsePhaseAnswer(await run(buildPhasePrompt(chunk))); } catch (e) { notes.push(`a batch failed (${String(e.message).slice(0, 120)})`); continue; }
      for (const l of chunk) {
        const line = l.research.cues;
        const phases = normalizePhases(splitCues(line), answer[l.id], { hold: isHold(l) });
        tried[l.id] = line; // tried for this wording, whatever came back
        if (phases) updates.push({ id: l.id, research: { ...l.research, cuePhases: { for: line, phases } } });
        else refused.push(l);
      }
    }
    todo = refused;
  }
  for (const l of todo) notes.push(`${l.name}: no usable phases, its steps stay unlit`);
  await saveTried(tried);
  if (!updates.length) return { written: 0, notes };
  const { priors } = await applyExerciseResearch(vaultPath, { updates });
  const { fileRecord } = await import('./exerciseResearch.js');
  const title = `Coach marked when each cue happens, for ${updates.length} lift${updates.length === 1 ? '' : 's'}: their steps now light with the figure`;
  const record = await fileRecord({ title, destination: 'exercise library', undo: { kind: 'exercise-research', priors, created: [] }, notes });
  return { written: updates.length, updated: updates.map((u) => u.id), notes, recordId: record?.id || null };
}
