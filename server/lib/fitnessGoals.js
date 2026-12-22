import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { localDateISO } from './localDate.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import matter from 'gray-matter';
import { backupFile } from './backup.js';
import { cleanVolumeRanges, cleanGoalMuscles, VOLUME_RANGE } from '../../src/muscleTaxonomy.js';
import { cleanTargetHistory, withTargetChange } from '../../src/targetHistory.js';

// Hayden's fitness goals — a vault page (source of truth, editable in
// Obsidian or the Train screen) that the Coach reads for every judgement:
// chat answers, progression phrasing, dispatch lines, meal-prep context.
// Structured fields for the machine, free notes for the human.

const GOALS_REL = 'Wiki/Health/Fitness Goals.md';

/** The ranges' provenance, validated: { by, date, recordId?, sources[] } or null. */
export function cleanRangesSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.date || '')) ? String(raw.date) : null;
  const by = String(raw.by || '').trim().slice(0, 40);
  if (!date || !by) return null;
  const sources = Array.isArray(raw.sources) ? raw.sources.map((x) => String(x).slice(0, 300)).filter(Boolean).slice(0, 20) : [];
  return { by, date, ...(raw.recordId ? { recordId: String(raw.recordId).slice(0, 40) } : {}), sources };
}
const posInt = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);

export async function getFitnessGoals(vaultPath) {
  const full = path.join(vaultPath, GOALS_REL);
  if (!existsSync(full)) return null;
  try {
    const { data, content } = matter(await readFile(full, 'utf8'));
    return {
      goal: String(data.goal || '').trim(),
      focus: String(data.focus || '').trim(),
      daysPerWeek: Number.isInteger(data.daysPerWeek) ? data.daysPerWeek : null,
      // the coach-context fields the sweep's ledger called for
      equipment: String(data.equipment || '').trim(),
      limitations: String(data.limitations || '').trim(),
      // measurable targets — [{id, metric, value, unit, by, note, setAt, done?}]
      targets: Array.isArray(data.targets) ? data.targets : [],
      // THE THREE DAILY NUMBERS he asked to see at a glance (23 Sep) — his
      // own figures when set here; lib/goalBoard.js falls back to the
      // Intake's and the house step default, and says which it used
      stepsTarget: posInt(data.stepsTarget),
      proteinTarget: posInt(data.proteinTarget),
      kcalTarget: posInt(data.kcalTarget),
      // THE GROWTH RANGE FOR ONE MUSCLE, FOR THIS GOAL (16 Oct 2026): Coach
      // may set a muscle its own [low, high] on his yes (the 'goal' card);
      // every other muscle reads VOLUME_RANGE (src/muscleTaxonomy.js)
      volumeRanges: cleanVolumeRanges(data.volumeRanges),
      // WHERE THOSE RANGES CAME FROM (31 Oct 2026): set by the ranges card
      // (lib/coachRanges.js) beside the ranges it writes — { by, date,
      // recordId, sources } — so the week sheet can say "Coach's, from your
      // research (31 Oct)". Absent for ranges set any other way.
      volumeRangesSource: cleanRangesSource(data.volumeRangesSource),
      // WHICH MUSCLES HIS GOAL TRAINS, said outright (16 Oct 2026): when
      // present this list is his goal muscles everywhere (trainOverview's
      // goalMuscles); absent, the goal's words are read as before
      goalMuscles: cleanGoalMuscles(data.goalMuscles),
      // WHEN EACH CALORIE / PROTEIN TARGET STARTED (18 Oct 2026, his rule: a
      // goal change governs from that day on, never backwards). src/targetHistory.js
      targetHistory: cleanTargetHistory(data.targetHistory),
      notes: content.replace(/^#[^\n]*\n?/, '').trim(),
      updated: data.updated || null,
    };
  } catch {
    return null;
  }
}

// ONE CALORIE TARGET, ONE PROTEIN TARGET (17 Oct 2026). He changed his
// calorie goal in Nova and Fuel kept showing the old one: the goals page and
// the recipe collection (which Fuel, the floor and the month adherence read)
// each held a copy, and only the goal board read the goals page. The goals
// page is where he edits them, so a save there writes the same two numbers
// through to the collection (its frontmatter and its Profile line, so Obsidian
// agrees); the Intake does the reverse (inbox.js). Writes only what differs,
// never creates the collection, and never fails the save.
async function syncTargetsToCollection(vaultPath, { kcalTarget, proteinTarget }) {
  try {
    const { loadRecipeData, setTargets } = await import('./recipes.js');
    const { profile } = await loadRecipeData(vaultPath);
    const kcal = kcalTarget || profile?.targetKcal;
    const protein = proteinTarget || profile?.proteinFloorG;
    if (kcal === profile?.targetKcal && protein === profile?.proteinFloorG) return;
    // all four keys, always: once the frontmatter exists it is read INSTEAD of
    // the prose line, so a partial write would blank the keys it left out
    await setTargets(vaultPath, { targetKcal: kcal, proteinFloorG: protein, weightKg: profile?.weightKg, heightCm: profile?.heightCm });
  } catch { /* no collection yet, or none to agree with */ }
}

// The two numbers on the goals page and nothing else: the Intake's yes lands
// here so a goals-page figure can never shadow the numbers he just confirmed.
// Returns what the page held, for the Intake's undo.
export async function setGoalTargets(vaultPath, { kcalTarget, proteinTarget }) {
  const g = await getFitnessGoals(vaultPath);
  if (!g) return { prior: null };
  const prior = { kcalTarget: g.kcalTarget ?? null, proteinTarget: g.proteinTarget ?? null };
  if (prior.kcalTarget == null && prior.proteinTarget == null) return { prior };
  await setFitnessGoals(vaultPath, { ...g, kcalTarget, proteinTarget }, { sync: false });
  return { prior };
}

export async function setFitnessGoals(vaultPath, input, { sync = true } = {}) {
  const goal = String(input.goal || '').trim().slice(0, 200);
  const focus = String(input.focus || '').trim().slice(0, 300);
  const daysPerWeek = Number.isInteger(Number(input.daysPerWeek)) && Number(input.daysPerWeek) >= 1 && Number(input.daysPerWeek) <= 7
    ? Number(input.daysPerWeek) : null;
  const notes = String(input.notes || '').trim().slice(0, 4000);
  const equipment = String(input.equipment || '').trim().slice(0, 300);
  const limitations = String(input.limitations || '').trim().slice(0, 300);
  if (!goal) throw new Error('a goal is required — one sentence is enough');
  // sanity bands, not opinions: a typo of 1000000 steps must not become a target
  const band = (v, lo, hi) => { const n = posInt(v); return n != null && n >= lo && n <= hi ? n : null; };
  const stepsTarget = band(input.stepsTarget, 1000, 50000);
  const proteinTarget = band(input.proteinTarget, 40, 400);
  const kcalTarget = band(input.kcalTarget, 1000, 6000);

  const full = path.join(vaultPath, GOALS_REL);
  // a settings-form save must never wipe what it didn't touch: the targets,
  // and the fields only Coach's cards set (each kept unless the input names it)
  const existing = await getFitnessGoals(vaultPath).catch(() => null);
  if (!Array.isArray(input.targets) && existing?.targets?.length) input = { ...input, targets: existing.targets };
  const volumeRanges = Object.hasOwn(input, 'volumeRanges') ? cleanVolumeRanges(input.volumeRanges) : existing?.volumeRanges || null;
  const goalMuscles = Object.hasOwn(input, 'goalMuscles') ? cleanGoalMuscles(input.goalMuscles) : existing?.goalMuscles || null;
  // the source travels with the ranges: kept while they are, gone with them
  const volumeRangesSource = !volumeRanges ? null
    : Object.hasOwn(input, 'volumeRangesSource') ? cleanRangesSource(input.volumeRangesSource) : existing?.volumeRangesSource || null;
  // a change to either daily number is dated, so past days keep the target
  // they were set against; the numbers before the first recorded change
  // stand for every earlier day
  const targetHistory = withTargetChange(existing?.targetHistory, localDateISO(), { kcal: kcalTarget, protein: proteinTarget },
    { kcal: existing?.kcalTarget, protein: existing?.proteinTarget });
  await mkdir(path.dirname(full), { recursive: true });
  if (existsSync(full)) await backupFile(full);
  const updated = localDateISO();
  const frontmatter = { type: 'fitness-goals', goal, focus, updated };
  if (daysPerWeek) frontmatter.daysPerWeek = daysPerWeek;
  if (equipment) frontmatter.equipment = equipment;
  if (limitations) frontmatter.limitations = limitations;
  if (stepsTarget) frontmatter.stepsTarget = stepsTarget;
  if (proteinTarget) frontmatter.proteinTarget = proteinTarget;
  if (kcalTarget) frontmatter.kcalTarget = kcalTarget;
  if (Array.isArray(input.targets) && input.targets.length) frontmatter.targets = input.targets;
  if (volumeRanges) frontmatter.volumeRanges = volumeRanges;
  if (volumeRangesSource) frontmatter.volumeRangesSource = volumeRangesSource;
  if (goalMuscles) frontmatter.goalMuscles = goalMuscles;
  if (targetHistory.length) frontmatter.targetHistory = targetHistory;
  await writeFile(full, matter.stringify(`# Fitness Goals\n\n${notes}\n`, frontmatter), 'utf8');
  if (sync) await syncTargetsToCollection(vaultPath, { kcalTarget, proteinTarget });
  return getFitnessGoals(vaultPath);
}

// WHAT HIS GOAL TRAINS, CHANGED ON HIS YES (16 Oct 2026). Coach's 'goal'
// card can set his goal line and the per-muscle growth ranges; this is the
// write its yes makes. Only the fields named change; `prior` is each of
// them as it stood, which the card's undo puts back exactly.
export const GOAL_SETTING_KEYS = ['goal', 'goalMuscles', 'volumeRanges', 'volumeRangesSource'];
export async function setGoalSettings(vaultPath, settingsIn = {}) {
  const g = (await getFitnessGoals(vaultPath)) || { goal: 'Training goals', focus: '', daysPerWeek: null, equipment: '', limitations: '', notes: '', targets: [] };
  // ranges set without a source (a chat goal card) are not "from your
  // research": the old source goes, and Undo puts it back with the ranges
  const settings = Object.hasOwn(settingsIn, 'volumeRanges') && !Object.hasOwn(settingsIn, 'volumeRangesSource')
    ? { ...settingsIn, volumeRangesSource: null } : settingsIn;
  const prior = {};
  const next = { ...g };
  for (const k of GOAL_SETTING_KEYS) {
    if (!Object.hasOwn(settings, k)) continue;
    prior[k] = g[k] ?? null;
    next[k] = settings[k];
  }
  if (!Object.keys(prior).length) throw new Error('nothing to change on the goals page');
  if (!String(next.goal || '').trim()) next.goal = g.goal || 'Training goals';
  const goals = await setFitnessGoals(vaultPath, next);
  return { prior, goals };
}

// Add one measurable target (the Coach's 'goal' proposal lands here on
// approval). Undo removes by id.
export async function addGoalTarget(vaultPath, { metric, value, unit, by, note }) {
  const g = (await getFitnessGoals(vaultPath)) || { goal: 'Training goals', focus: '', daysPerWeek: null, equipment: '', limitations: '', notes: '', targets: [] };
  const target = {
    id: Math.random().toString(36).slice(2, 10),
    metric: String(metric || '').trim().slice(0, 60),
    value: Number(value),
    unit: String(unit || '').trim().slice(0, 12),
    by: by || null,
    note: String(note || '').trim().slice(0, 200),
    setAt: localDateISO(),
  };
  await setFitnessGoals(vaultPath, { ...g, targets: [...(g.targets || []), target] });
  return target;
}

export async function removeGoalTarget(vaultPath, id) {
  const g = await getFitnessGoals(vaultPath);
  if (!g) throw new Error('no goals page');
  await setFitnessGoals(vaultPath, { ...g, targets: (g.targets || []).filter((t) => t.id !== id) });
}

// A TARGET PAST ITS DATE, ANSWERED ON HIS PROGRAM PAGE (mockup 145): a tick
// keeps it with a new `by`, a cross removes it. `prior` is the target as it
// stood and where it sat, which restoreGoalTarget puts back exactly.
export async function changeGoalTarget(vaultPath, id, change) {
  const g = await getFitnessGoals(vaultPath);
  if (!g) throw new Error('no goals page');
  const list = g.targets || [];
  const index = list.findIndex((t) => t?.id === id);
  if (index < 0) throw new Error('that target is no longer on your goals page');
  const prior = { target: { ...list[index] }, index };
  const next = change == null
    ? list.filter((t) => t.id !== id)
    : list.map((t) => (t.id === id ? { ...t, by: /^\d{4}-\d{2}-\d{2}$/.test(String(change.by || '')) ? change.by : t.by } : t));
  await setFitnessGoals(vaultPath, { ...g, targets: next });
  return { prior, target: change == null ? null : next[index] };
}
export async function restoreGoalTarget(vaultPath, prior) {
  const g = await getFitnessGoals(vaultPath);
  if (!g || !prior?.target?.id) throw new Error('nothing to put back');
  const rest = (g.targets || []).filter((t) => t.id !== prior.target.id);
  rest.splice(Math.min(Math.max(0, prior.index ?? rest.length), rest.length), 0, prior.target);
  await setFitnessGoals(vaultPath, { ...g, targets: rest });
}

// The growth range Coach judges every muscle's week against: the one
// shared range, and any muscle his goal gives its own.
export function volumeRangeLine(g) {
  const own = Object.entries(g?.volumeRanges || {}).map(([m, [lo, hi]]) => `${m} ${lo}-${hi}`);
  const src = g?.volumeRangesSource?.by === 'coach-research' ? ` (set from his research on ${g.volumeRangesSource.date}, his yes on the ranges card)` : '';
  return `GROWTH RANGE: ${VOLUME_RANGE[0]}-${VOLUME_RANGE[1]} working sets per muscle per week (each focus set counts 1, each accessory set ½); under ${VOLUME_RANGE[0]} is short, over ${VOLUME_RANGE[1]} is past the point more sets help.${own.length ? ` This goal sets its own range for ${own.join(', ')}${src}.` : ''}`;
}

// Compact context block for the Coach's prompts.
export async function goalsContext(vaultPath) {
  const g = await getFitnessGoals(vaultPath);
  // the daily board rides every goals read — the Coach used to see the goal
  // SENTENCE and nothing of the three numbers it is judged by (23 Sep)
  const board = await (await import('./goalBoard.js')).goalBoardContext(vaultPath).catch(() => null);
  if (!g) return ['No fitness goals recorded yet (the Train screen has a GOALS card to set them).', board].filter(Boolean).join('\n');
  return [
    `Goal: ${g.goal}`,
    g.focus ? `Focus: ${g.focus}` : null,
    g.goalMuscles?.length ? `Goal muscles (his own list): ${g.goalMuscles.join(', ')}` : null,
    g.daysPerWeek ? `Training days/week: ${g.daysPerWeek}` : null,
    g.equipment ? `Equipment available: ${g.equipment}` : null,
    g.limitations ? `Injuries / limitations (work around these): ${g.limitations}` : null,
    g.targets?.length ? `MEASURABLE TARGETS (coach toward these; say when one is reached or drifting): ${g.targets.map((t) => `${t.metric} → ${t.value}${t.unit || ''}${t.by ? ` by ${t.by}` : ''} (set ${t.setAt})`).join('; ')}` : 'No measurable targets set — propose one when a goal conversation happens (PROPOSE {"action":"goal",...}).',
    volumeRangeLine(g),
    g.notes ? `Notes: ${g.notes}` : null,
    board,
  ].filter(Boolean).join('\n');
}

// The dated targets for readers that judge past days (panels, fuelCross,
// verdicts, coach context). Empty when no change has been recorded yet:
// targetsOn() then falls back to today's numbers, as before.
export async function loadTargetHistory(vaultPath) {
  return (await getFitnessGoals(vaultPath).catch(() => null))?.targetHistory || [];
}
