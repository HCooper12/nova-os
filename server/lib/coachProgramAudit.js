import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { mondayOf } from './cadence.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSources, unreadable } from './sources.js';
import { formatSets } from './muscleSecondary.js';

// THE WEEKLY PROGRAM AUDIT — proof that Coach actually looked.
//
// The detectors in coachProgramReview.js already run daily and raise what
// they find. The gap this closes is the opposite case: SILENCE. Three of
// them (junk-volume, low-value, long-tenure) had never fired on his real
// data, and from the outside there is no way to tell "checked, nothing
// wrong" apart from "quietly broken and never ran". He asked for these to
// be real, actionable, and audited across the week — an audit is exactly
// the thing that makes a negative result trustworthy.
//
// The rule this module exists to enforce: A DETECTOR THAT CANNOT RUN MUST
// SAY SO. Never lower a threshold to manufacture a finding. Measured
// against his real log on 2026-08-25, all three silences were honest:
//
//   junk-volume  — ceiling is 22 hard sets/muscle/week; his peak was 18
//                  (Back, w/c 10 Aug). His volume sits in the productive
//                  band. Firing would mean telling him to cut work that is
//                  paying, which is the "changes for the sake of them" he
//                  objected to in the first place.
//   long-tenure  — needs 16 weeks of history; his log spans 5.4. Not
//                  mis-set, just early. It becomes answerable in November.
//   low-value    — needs 3 movements of one muscle in a routine, each with
//                  3+ sessions. Three groups qualified; none fired because
//                  every group's WORST movement was still gaining (+9%,
//                  +8%, +2% e1RM). A true negative.
//
// So the audit reports four states, and the middle two are the point:
//   fired        — findings raised, already on the inbox rails
//   clear        — ran, found nothing, HERE IS THE NUMBER that makes it clear
//   not-yet      — cannot answer yet, here is what it still needs
//   couldnt-look — a source it needed could not be read; says which and why.
//                  This one was missing: a volume engine that threw became
//                  "needs 2 logged weeks, you have 0" — a failure wearing the
//                  costume of early history, in the module whose one rule is
//                  that a detector that cannot run must say so.

const SOURCE_LABEL = {
  sessions: 'session history', exercises: 'exercise library', goals: 'fitness goals', review: 'program review',
  goalMuscles: 'goal muscles', weekly: 'weekly volume', routines: 'routines',
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const AUDIT_PATH = () => path.join(dataRoot(), 'coach-audit.json');
const KEEP = 26; // half a year of weekly receipts

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// the week boundary, from the fleet's one definition (re-exported: the test
// and the audit's callers import it from here)
export { mondayOf };

/* ------------------------------ the checks -------------------------------- */

// Each check declares what it needs BEFORE it runs, so "not-yet" carries a
// real gap ("5.4 of 16 weeks") rather than a shrug. `gate` returns null when
// the check is answerable, or the reason it is not.
export function buildChecks({ sessions, exercises, routines, weekly, goalMuscles, spanWeeks, ratedSets, maxWeeklySet, longestRun, ceiling, tenureWeeks }) {
  return [
    {
      id: 'mapping',
      label: 'Lifts filed under the wrong muscle',
      needs: ['exercises'],
      gate: () => (exercises.length ? null : 'no exercise library yet'),
      clear: () => `${exercises.length} lifts in the library, every name consistent with its filed muscle`,
    },
    {
      id: 'effort-ceiling',
      label: 'Training too close to failure, too often',
      needs: ['sessions'],
      gate: () => (ratedSets >= 100 ? null : `needs 100 RPE-rated sets, you have ${ratedSets}`),
      clear: () => `${ratedSets} rated sets, share at RPE 9-10 below the ceiling`,
    },
    {
      id: 'under-volume',
      label: 'A goal muscle chronically short',
      needs: ['goals', 'goalMuscles', 'sessions', 'exercises', 'weekly'],
      gate: () => (goalMuscles.length ? (weekly.length >= 3 ? null : `needs 3 logged weeks, you have ${weekly.length}`) : 'no goal muscles set'),
      clear: () => `${goalMuscles.length} goal muscle${goalMuscles.length === 1 ? '' : 's'} all at or above target for the last 3 weeks`,
    },
    {
      id: 'junk-volume',
      label: 'A muscle past the point more sets help',
      needs: ['sessions', 'exercises', 'weekly'],
      gate: () => (weekly.length >= 2 ? null : `needs 2 logged weeks, you have ${weekly.length}`),
      // The headroom IS the reassurance — it says how far from the edge he is.
      clear: () => `peak was ${formatSets(maxWeeklySet)} hard sets in a week against a ceiling of ${ceiling} — ${formatSets(Math.max(0, ceiling - maxWeeklySet))} sets of headroom`,
      // the number next week compares against (weekOverWeekNote)
      metric: () => ({ value: maxWeeklySet, ceiling }),
    },
    {
      id: 'routine-oversized',
      label: 'A routine bigger than the session you finish',
      needs: ['sessions', 'routines'],
      gate: () => (sessions.length >= 3 ? null : `needs 3 logged sessions, you have ${sessions.length}`),
      clear: () => `every routine gets finished at the rate it was written for`,
    },
    {
      id: 'low-value',
      label: 'A movement not paying for its place',
      needs: ['routines', 'sessions'],
      gate: () => (routines.length ? null : 'no routines defined'),
      clear: () => 'in every muscle group with enough movements to compare, the weakest is still gaining',
    },
    {
      id: 'reported-form',
      label: 'Something you flagged yourself',
      needs: ['sessions'],
      gate: () => (sessions.length ? null : 'no sessions logged yet'),
      clear: () => 'nothing you have written about form or pain is repeating',
    },
    {
      id: 'stale',
      label: 'A lift flat for three weeks or more',
      needs: ['sessions'],
      gate: () => (sessions.length >= 4 ? null : `needs 4 logged sessions, you have ${sessions.length}`),
      clear: () => 'no lift has gone three weeks without moving',
    },
    {
      id: 'tenure',
      label: 'Same lift long enough to be worth rotating',
      needs: ['sessions'],
      gate: () => (spanWeeks >= tenureWeeks
        ? (longestRun >= 10 ? null : `needs one lift logged 10+ times, your most-logged is ${longestRun}`)
        : `needs ${tenureWeeks} weeks of history, you have ${spanWeeks.toFixed(1)}`),
      clear: () => `nothing has been in the program longer than ${tenureWeeks} weeks`,
    },
  ];
}

/* ------------------------------- the audit -------------------------------- */

export async function auditProgram(vaultPath, deps = {}) {
  const now = deps.now || new Date();
  const {
    review = async () => (await import('./coachProgramReview.js')).reviewProgram(vaultPath, { now }),
    loadSessions = async () => (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 60 }),
    loadExercises = async () => (await import('./exercises.js')).loadExerciseLibrary(vaultPath).then((r) => r.exercises),
    goals = async () => (await import('./fitnessGoals.js')).getFitnessGoals(vaultPath),
    focusOf = async (g) => [...(await import('./trainOverview.js')).goalMuscles(g)],
    volume = async (s, e) => (await import('./trainingAnalytics.js')).weeklyMuscleVolume(s, e, { weeks: 4 }),
    loadRoutinesFor = async (e) => (await import('./workouts.js')).loadRoutines(vaultPath, e).then((r) => r.routines),
  } = deps;

  const { JUNK_VOLUME_CEILING, TENURE_WEEKS } = await import('./coachProgramReview.js');
  // every source keeps its fallback (the checks' code shape is unchanged) but
  // a failure is KEPT, and every check that needed that source says so
  const first = await loadSources({
    sessions: { load: loadSessions, fallback: [] },
    exercises: { load: loadExercises, fallback: [] },
    goals: { load: goals, fallback: null },
    review: { load: review, fallback: { findings: [] } },
  });
  const { sessions, exercises, goals: g } = first.values;
  const second = await loadSources({
    goalMuscles: { load: () => focusOf(g), fallback: [] },
    weekly: { load: () => volume(sessions, exercises), fallback: [] },
    routines: { load: () => loadRoutinesFor(exercises), fallback: [] },
  });
  const { goalMuscles, weekly, routines } = second.values;
  const { findings } = first.values.review;
  const failed = [...first.failed, ...second.failed];
  const failedBy = new Map(failed.map((f) => [f.source, f.reason]));

  // the shared measurements every check reasons from — computed once so the
  // audit can never disagree with itself about what the week contained
  const dates = sessions.map((s) => s.date).filter(Boolean).sort();
  const spanWeeks = dates.length > 1
    ? (new Date(dates[dates.length - 1]) - new Date(dates[0])) / (7 * 86_400_000) : 0;
  let ratedSets = 0;
  const runs = new Map();
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      if (ex.anomaly) continue;
      runs.set(ex.exerciseId, (runs.get(ex.exerciseId) || 0) + 1);
      for (const set of ex.sets || []) if (set.rpe != null) ratedSets++;
    }
  }
  const longestRun = runs.size ? Math.max(...runs.values()) : 0;
  // the TOTAL a muscle carried (direct + ½ indirect, lib/muscleSecondary.js),
  // the same figure findJunkVolume holds against the ceiling
  const maxWeeklySet = weekly.length
    ? Math.max(0, ...weekly.flatMap((w) => Object.values(w.groups || {}))) : 0;

  const byKind = new Map();
  for (const f of findings) {
    // pain and form are one CHECK from his side — "something you flagged"
    const k = f.kind === 'reported-pain' ? 'reported-form' : f.kind;
    byKind.set(k, [...(byKind.get(k) || []), f]);
  }

  const checks = buildChecks({
    sessions, exercises, routines, weekly, goalMuscles, spanWeeks, ratedSets,
    maxWeeklySet, longestRun, ceiling: JUNK_VOLUME_CEILING, tenureWeeks: TENURE_WEEKS,
  }).map((c) => {
    // the review is every check's eyes; each check's own inputs are named on it
    const blockedBy = ['review', ...(c.needs || [])].filter((s) => failedBy.has(s));
    if (blockedBy.length) {
      const detail = `couldn't look — ${unreadable(blockedBy.map((s) => ({ source: s, reason: failedBy.get(s) })), SOURCE_LABEL)}`;
      return { id: c.id, label: c.label, status: 'couldnt-look', count: 0, detail };
    }
    const hits = byKind.get(c.id) || [];
    if (hits.length) {
      return { id: c.id, label: c.label, status: 'fired', count: hits.length, detail: hits[0].line };
    }
    const blocked = c.gate();
    if (blocked) return { id: c.id, label: c.label, status: 'not-yet', count: 0, detail: blocked };
    return { id: c.id, label: c.label, status: 'clear', count: 0, detail: c.clear(), metric: c.metric ? c.metric() : null };
  });

  const fired = checks.filter((c) => c.status === 'fired');
  const clear = checks.filter((c) => c.status === 'clear');
  const notYet = checks.filter((c) => c.status === 'not-yet');
  const couldntLook = checks.filter((c) => c.status === 'couldnt-look');

  return {
    at: now.toISOString(),
    weekOf: iso(mondayOf(now)),
    checks,
    findings,
    counts: { sessions: sessions.length, exercises: exercises.length, routines: routines.length, ratedSets },
    sources: { ok: !failed.length, failed },
    summary: summarise({ fired, clear, notYet, couldntLook, failed }),
  };
}

// The spoken/written line. Says all three states in one breath, because "I
// checked eight things, six are clean" is the reassurance; naming only the
// problems is what makes an assistant feel like it is inventing work.
export function summarise({ fired, clear, notYet, couldntLook = [], failed = [] }) {
  const total = fired.length + clear.length + notYet.length + couldntLook.length;
  const bits = [`I ran ${total} checks over your program this week`];
  if (fired.length) {
    bits.push(`${fired.length} need${fired.length === 1 ? 's' : ''} a decision: ${fired.map((f) => f.label.toLowerCase()).join(', ')}`);
  } else {
    bits.push('nothing needs a decision');
  }
  if (clear.length) bits.push(`${clear.length} came back clean`);
  if (notYet.length) {
    bits.push(`${notYet.length} can't be answered yet (${notYet.map((n) => `${n.label.toLowerCase()} — ${n.detail}`).join('; ')})`);
  }
  // the fourth state, said plainly — never folded into "clean" or "not yet"
  if (couldntLook.length) {
    bits.push(`${couldntLook.length} couldn't be checked at all — ${unreadable(failed, SOURCE_LABEL) || 'a source could not be read'}`);
  }
  return `${bits.join('; ')}.`;
}

/* ------------------------------- receipts --------------------------------- */

export async function readAuditLog() {
  if (!existsSync(AUDIT_PATH())) return [];
  try {
    const raw = JSON.parse(await readFile(AUDIT_PATH(), 'utf8'));
    return Array.isArray(raw.audits) ? raw.audits : [];
  } catch { return []; }
}

export async function writeAudit(entry) {
  const audits = await readAuditLog();
  // one receipt per week — a re-run replaces rather than stacks
  const next = [entry, ...audits.filter((a) => a.weekOf !== entry.weekOf)].slice(0, KEEP);
  await mkdir(path.dirname(AUDIT_PATH()), { recursive: true });
  await writeFile(AUDIT_PATH(), JSON.stringify({ audits: next }, null, 2), 'utf8');
  return next;
}

// Has this week already been audited? Keeps the weekly cadence weekly even
// though the scheduler ticks every half hour.
export async function auditedThisWeek(now = new Date()) {
  const week = iso(mondayOf(now));
  return (await readAuditLog()).some((a) => a.weekOf === week);
}

/* ------------------------- the weekly run + raise -------------------------- */

// A CLEAR LINE THAT MOVED says so — the longitudinal read in the module that
// owns the history. Material = a 20% move on the metric, or crossing half
// the headroom toward the ceiling. Steady weeks stay silent. Pure.
export function weekOverWeekNote(current, previous) {
  const cur = current?.metric, prev = previous?.metric;
  if (!cur || !prev || !(prev.value > 0) || cur.value == null) return null;
  const rel = (cur.value - prev.value) / prev.value;
  const half = cur.ceiling ? cur.ceiling / 2 : null;
  const crossedUp = half != null && prev.value < half && cur.value >= half;
  if (rel >= 0.2 || crossedUp) return `— was ${prev.value} last week, trending toward the ceiling`;
  if (rel <= -0.2) return `— was ${prev.value} last week, easing off`;
  return null;
}

export async function runWeeklyAudit(vaultPath, deps = {}) {
  const now = deps.now || new Date();
  const audit = await auditProgram(vaultPath, { ...deps, now });
  // last week's receipt is the comparison; this week's rows keep their metric
  const previous = (await readAuditLog()).find((a) => a.weekOf !== audit.weekOf) || null;
  for (const c of audit.checks) {
    if (c.status !== 'clear' || !c.metric) continue;
    const note = weekOverWeekNote(c, previous?.checks?.find((p) => p.id === c.id));
    if (note) c.detail = `${c.detail} ${note}`;
  }
  await writeAudit({
    at: audit.at, weekOf: audit.weekOf, counts: audit.counts, summary: audit.summary,
    checks: audit.checks.map(({ id, status, count, detail, metric }) => ({ id, status, count, detail, ...(metric ? { metric } : {}) })),
  });

  // ONE record a week, never one per detector — the findings themselves are
  // already raised individually by raiseProgramFindings. This record is the
  // receipt that the sweep happened, which is the thing he could not see.
  // …and it is a receipt, so it is kept without asking (28 Dec 2026): approving
  // one never did anything, and each finding is already its own card.
  const { createKept } = await import('./inboxPolicy.js');
  const { randomUUID } = await import('node:crypto');
  // createRecord stores the record VERBATIM — it does not mint an id or a
  // timestamp. Omitting them writes an unaddressable record that no route can
  // discard and no list can sort. Caught on the first live run.
  const record = await createKept(vaultPath, {
    id: randomUUID().slice(0, 8),
    kind: 'coach-audit',
    findingKey: `audit:${audit.weekOf}`,
    source: 'coach',
    mode: 'draft',
    status: 'pending',
    text: `Coach: ${audit.summary}`,
    nudges: 0,
    createdAt: now.toISOString(),
    lastRaisedAt: now.toISOString(),
    meta: {
      weekOf: audit.weekOf,
      checks: audit.checks,
      fired: audit.checks.filter((c) => c.status === 'fired').map((c) => c.id),
    },
  }, { now, store: deps.store || null });
  return { audit, record };
}
