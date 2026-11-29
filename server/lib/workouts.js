import { randomUUID } from 'node:crypto';
import matter from 'gray-matter';
import { createVaultStateFile, createWriteLock } from './vaultStateFile.js';
import { cuesFor } from './data/exerciseCues.js';
import { cleanDropSets } from '../../src/fitSets.js';

export const ROUTINES_REL_PATH = 'Wiki/Health/Workout Routines.md';
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
// A schedule day can hold a routine id, be empty (rest), or this sentinel:
// "active rest" — no weight workout, but still active (a treadmill walk for
// steps, stretching). Distinct from plain rest so Nova plans around it.
export const ACTIVE_REST = 'active-rest';
const WEEKDAY_LABEL = { monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday' };

function resolveExercise(entry, exercisesById) {
  const ex = exercisesById.get(entry.exerciseId);
  return {
    exerciseId: entry.exerciseId,
    name: ex ? ex.name : '(deleted exercise)',
    muscleGroup: ex ? ex.muscleGroup : null,
    // what else it trains (lib/exercises.js resolveSecondary): read-only, so
    // every surface showing a routine can say it without a second lookup
    // (absent when the library handed in was not resolved: the table applies)
    ...(ex && Array.isArray(ex.secondary) ? { secondary: ex.secondary } : {}),
    // an unaudited lift says so wherever the routine is shown (it counts for
    // no muscle until he approves a mapping, src/muscleCredit.js)
    ...(ex?.audit === 'pending' ? { audit: 'pending' } : {}),
    trackingType: ex ? ex.trackingType : 'weight_reps',
    // the form cues the live session shows under the lift (16 Oct 2026): his
    // own first, then Coach's research, then the seed (the order panels.js
    // gives the exercise card, so the two never disagree)
    ...((ex && (ex.cues || ex.research?.cues)) || cuesFor(entry.exerciseId) ? { cues: (ex && (ex.cues || ex.research?.cues)) || cuesFor(entry.exerciseId) } : {}),
    targetSets: entry.targetSets,
    targetRepsLow: entry.targetRepsLow,
    targetRepsHigh: entry.targetRepsHigh,
    // the last n sets are drop sets (src/fitSets.js); absent when none
    ...(cleanDropSets(entry.dropSets, entry.targetSets) ? { dropSets: cleanDropSets(entry.dropSets, entry.targetSets) } : {}),
    // his own line for this lift in this routine (mockup 104): absent when none
    ...(cleanNote(entry.note) ? { note: cleanNote(entry.note) } : {}),
  };
}

// A PER-LIFT NOTE (mockup 104, 26 Oct 2026): one short line of his own on a
// routine entry ("drop sets · behind back"). Optional, plain text, one line.
// Every writer of routine entries carries it (App.routineEntriesFrom,
// coachPlan entriesOf, inbox entriesOf and a moved lift), so an edit made
// anywhere else never strips it.
export function cleanNote(v) {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return t || null;
}

function bodyFor(routines, schedule, exercisesById) {
  const lines = ['# Workout Routines', '', 'Managed via Nova OS.', ''];
  const scheduled = WEEKDAYS.filter((d) => schedule[d]);
  if (scheduled.length) {
    lines.push('## This Week', '');
    for (const d of WEEKDAYS) {
      const r = schedule[d] && schedule[d] !== ACTIVE_REST ? routines.find((x) => x.id === schedule[d]) : null;
      const label = r ? r.name : schedule[d] === ACTIVE_REST ? '_active rest (walk / stretch)_' : '_rest / unscheduled_';
      lines.push(`- **${WEEKDAY_LABEL[d]}:** ${label}`);
    }
    lines.push('');
  }
  const listLifts = (r) => {
    for (const entry of r.exercises) {
      const resolved = resolveExercise(entry, exercisesById);
      lines.push(`- ${resolved.name} — ${resolved.targetSets} × ${resolved.targetRepsLow}-${resolved.targetRepsHigh}${resolved.dropSets ? ` (${resolved.targetSets - resolved.dropSets} top, ${resolved.dropSets} drop)` : ''}${resolved.note ? ` · ${resolved.note}` : ''}`);
    }
    lines.push('');
  };
  for (const r of routines.filter((x) => !x.archived)) { lines.push(`## ${r.name}`, ''); listLifts(r); }
  const shelved = routines.filter((x) => x.archived);
  if (shelved.length) {
    lines.push('## Archived', '', 'Kept, hidden from Nova and the Coach. Restore from Train.', '');
    for (const r of shelved) { lines.push(`### ${r.name}`, ''); listLifts(r); }
  }
  return lines.join('\n');
}

export function parseRoutines(raw) {
  const data = matter(raw).data;
  return { routines: Array.isArray(data.routines) ? data.routines : [], schedule: data.schedule || {} };
}

// The whole file from its data — the frontmatter is the truth, the body a
// readable rendering of it. Pure, so a planner can compute the file it WOULD
// write and hand it to the staged pass (lib/stagedPass.js) instead of writing.
export function renderRoutinesFile(data, exercisesById) {
  const frontmatter = { type: 'workout-routines', updated: new Date().toISOString().slice(0, 10), routines: data.routines, schedule: data.schedule };
  return matter.stringify(bodyFor(data.routines, data.schedule, exercisesById), frontmatter);
}

// Cache + iCloud staleness handling + external-edit detection live in the
// shared helper — see vaultStateFile.js.
const stateFile = createVaultStateFile({
  relPath: ROUTINES_REL_PATH,
  parse: parseRoutines,
  empty: () => ({ routines: [], schedule: {} }),
});

function getData(vaultPath) {
  return stateFile.load(vaultPath);
}

// The raw { routines, schedule } — the cache's own object, so callers that
// plan a change must work on a copy, never mutate it.
export function loadRoutineData(vaultPath) {
  return getData(vaultPath);
}

async function persist(vaultPath, data, exercisesById) {
  await stateFile.write(vaultPath, renderRoutinesFile(data, exercisesById), data);
}

const withWriteLock = createWriteLock();

// Whole-file write for the staged pass. Goes through the state file so the
// process cache follows the bytes — a raw writeFile here would leave the next
// read serving the OLD plan for up to the grace window.
export function writeRoutinesRaw(vaultPath, raw) {
  return withWriteLock(() => stateFile.write(vaultPath, raw, parseRoutines(raw)));
}

// One routine's entries replaced, validated, on a COPY of the data. Pure —
// updateRoutine below and Coach's planner both build on it.
export function replaceRoutineEntries(data, routineId, inputExercises, exercisesById) {
  const entries = validateExerciseEntries(inputExercises, exercisesById);
  const idx = data.routines.findIndex((r) => r.id === routineId);
  if (idx === -1) throw new Error('routine not found');
  const routines = [...data.routines];
  routines[idx] = { ...routines[idx], exercises: entries };
  return { routines, schedule: data.schedule };
}

export async function loadRoutines(vaultPath, exercises) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  const { routines, schedule } = await getData(vaultPath);
  // An archived routine is invisible to every reader (Coach, the week, the
  // dispatcher, analytics) exactly as a deleted one is; only the shelf below
  // and a restore can see it. Writers keep it: they work on the raw data.
  return {
    routines: routines.filter((r) => !r.archived).map((r) => ({
      id: r.id,
      name: r.name,
      createdAt: r.createdAt,
      // his own call on whether Train leads with it (mockup 128): absent until
      // he makes one, when the weekly plan decides
      ...(r.rotation === 'in' || r.rotation === 'out' ? { rotation: r.rotation } : {}),
      ...(Number.isFinite(r.rotationRank) ? { rotationRank: r.rotationRank } : {}),
      exercises: r.exercises.map((entry) => resolveExercise(entry, exercisesById)),
    })),
    schedule,
    weekdays: WEEKDAYS,
  };
}

export async function loadArchivedRoutines(vaultPath) {
  const { routines } = await getData(vaultPath);
  return routines.filter((r) => r.archived).map((r) => ({ id: r.id, name: r.name, lifts: r.exercises.length, archivedAt: r.archivedAt || null }));
}

function validateExerciseEntries(exercises, exercisesById) {
  if (!Array.isArray(exercises)) throw new Error('exercises must be an array');
  return exercises.map((e) => {
    if (!e || typeof e.exerciseId !== 'string' || !exercisesById.has(e.exerciseId)) throw new Error('unknown exercise id');
    const targetSets = Number(e.targetSets) || 3;
    const targetRepsLow = Number(e.targetRepsLow) || 8;
    const targetRepsHigh = Number(e.targetRepsHigh) || targetRepsLow;
    const dropSets = cleanDropSets(e.dropSets, targetSets);
    const note = cleanNote(e.note);
    return { exerciseId: e.exerciseId, targetSets, targetRepsLow, targetRepsHigh, ...(dropSets ? { dropSets } : {}), ...(note ? { note } : {}) };
  });
}

export async function createRoutine(vaultPath, exercises, name, inputExercises) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  const entries = validateExerciseEntries(inputExercises || [], exercisesById);
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const routine = { id: randomUUID().slice(0, 8), name, exercises: entries, createdAt: new Date().toISOString() };
    const updated = { routines: [...data.routines, routine], schedule: data.schedule };
    await persist(vaultPath, updated, exercisesById);
    return { id: routine.id, name: routine.name, createdAt: routine.createdAt, exercises: entries.map((e) => resolveExercise(e, exercisesById)) };
  });
}

export async function updateRoutine(vaultPath, exercises, routineId, { name, exercises: inputExercises }) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const idx = data.routines.findIndex((r) => r.id === routineId);
    if (idx === -1) throw new Error('routine not found');
    const updated = inputExercises
      ? replaceRoutineEntries(data, routineId, inputExercises, exercisesById)
      : { routines: [...data.routines], schedule: data.schedule };
    const current = updated.routines[idx];
    const nextName = typeof name === 'string' && name.trim() ? name.trim() : current.name;
    // Coach and the schedule find a routine by its name, so two live routines
    // may not share one (an archived one is out of the namespace)
    if (nextName.toLowerCase() !== String(current.name).toLowerCase() && !current.archived
      && data.routines.some((r) => r.id !== routineId && !r.archived && String(r.name).toLowerCase() === nextName.toLowerCase())) {
      throw new Error(`a routine is already called ${nextName}`);
    }
    const routine = { ...current, name: nextName };
    updated.routines[idx] = routine;
    await persist(vaultPath, updated, exercisesById);
    return { id: routine.id, name: routine.name, createdAt: routine.createdAt, exercises: routine.exercises.map((e) => resolveExercise(e, exercisesById)) };
  });
}

// Several routines' entries in ONE write. A move takes an exercise off one
// routine and puts it on another; two separate writes could land half of it,
// which is the state a move exists to make impossible (25 Sep 2026: his rope
// extension was taken off Upper Body and never reached Push). All or nothing:
// every change is validated on a copy before the file is touched.
export async function updateRoutines(vaultPath, exercises, changes) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    let data = await getData(vaultPath);
    for (const c of changes || []) data = replaceRoutineEntries(data, c.routineId, c.exercises, exercisesById);
    await persist(vaultPath, data, exercisesById);
    const ids = new Set((changes || []).map((c) => c.routineId));
    return data.routines.filter((r) => ids.has(r.id)).map((r) => ({ id: r.id, name: r.name, exercises: r.exercises.map((e) => resolveExercise(e, exercisesById)) }));
  });
}

export async function deleteRoutine(vaultPath, exercises, routineId) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const routines = data.routines.filter((r) => r.id !== routineId);
    if (routines.length === data.routines.length) throw new Error('routine not found');
    const schedule = { ...data.schedule };
    for (const d of WEEKDAYS) if (schedule[d] === routineId) delete schedule[d];
    const updated = { routines, schedule };
    await persist(vaultPath, updated, exercisesById);
  });
}

// Archive: put a routine on the shelf. It leaves the schedule (as a delete
// would) but its lifts, id and history stay, so a restore is whole.
export async function archiveRoutine(vaultPath, exercises, routineId) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const idx = data.routines.findIndex((r) => r.id === routineId);
    if (idx === -1) throw new Error('routine not found');
    if (data.routines[idx].archived) throw new Error('routine is already archived');
    const routines = [...data.routines];
    routines[idx] = { ...routines[idx], archived: true, archivedAt: new Date().toISOString() };
    const schedule = { ...data.schedule };
    const unscheduled = [];
    for (const d of WEEKDAYS) if (schedule[d] === routineId) { delete schedule[d]; unscheduled.push(d); }
    await persist(vaultPath, { routines, schedule }, exercisesById);
    return { id: routineId, name: routines[idx].name, unscheduled };
  });
}

export async function restoreRoutine(vaultPath, exercises, routineId) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const idx = data.routines.findIndex((r) => r.id === routineId);
    if (idx === -1) throw new Error('routine not found');
    const current = data.routines[idx];
    if (!current.archived) throw new Error('routine is not archived');
    const taken = new Set(data.routines.filter((r) => !r.archived).map((r) => String(r.name).toLowerCase()));
    let name = current.name;
    if (taken.has(String(name).toLowerCase())) {
      name = `${current.name} (earlier)`;
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${current.name} (earlier ${n})`;
    }
    const { archived, archivedAt, ...rest } = current;
    const routines = [...data.routines.filter((r) => r.id !== routineId), { ...rest, name }];
    await persist(vaultPath, { routines, schedule: data.schedule }, exercisesById);
    return { id: routineId, name };
  });
}

// The order of the live routines, the Train screen's order. `ids` must be
// exactly the live routine ids, each once; archived ones ride behind them.
export async function reorderRoutines(vaultPath, exercises, ids) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const live = data.routines.filter((r) => !r.archived);
    if (!Array.isArray(ids) || ids.length !== live.length || new Set(ids).size !== ids.length || !ids.every((id) => live.some((r) => r.id === id))) {
      throw new Error('ids must list every live routine exactly once');
    }
    const routines = [...ids.map((id) => live.find((r) => r.id === id)), ...data.routines.filter((r) => r.archived)];
    await persist(vaultPath, { routines, schedule: data.schedule }, exercisesById);
  });
}

// YOUR ROTATION FIRST (mockup 128, his answer 29 Nov 2026: "Give me more
// customisability to open, move, hide, etc them"). Train leads with the
// routines his week names; Edit can show any other one up there (`in`), hide
// one into "Other routines" (`out`) or put the leading tiles in his own order
// (`rank`). A routine he never touched carries no field, so the weekly plan
// still decides it. Hiding is not archiving: the week, Coach and every reader
// see a hidden routine exactly as before.
// `changes`: [{ id, rotation?: 'in' | 'out' | null, rank?: number | null }]
export async function setRoutineRotation(vaultPath, exercises, changes) {
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  if (!Array.isArray(changes) || !changes.length) throw new Error('changes must be a non-empty array');
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    const routines = data.routines.map((r) => ({ ...r }));
    for (const c of changes) {
      const r = routines.find((x) => x.id === c?.id && !x.archived);
      if (!r) throw new Error(`unknown routine id ${c?.id}`);
      if (c.rotation !== undefined) {
        if (c.rotation === 'in' || c.rotation === 'out') r.rotation = c.rotation;
        else if (c.rotation === null) delete r.rotation;
        else throw new Error('rotation must be in, out or null');
      }
      if (c.rank !== undefined) {
        if (c.rank === null) delete r.rotationRank;
        else if (Number.isInteger(c.rank) && c.rank >= 0 && c.rank < 1000) r.rotationRank = c.rank;
        else throw new Error('rank must be a whole number');
      }
    }
    await persist(vaultPath, { routines, schedule: data.schedule }, exercisesById);
    return routines.filter((r) => !r.archived).map((r) => ({ id: r.id, rotation: r.rotation || null, rank: Number.isFinite(r.rotationRank) ? r.rotationRank : null }));
  });
}

export async function setScheduleDay(vaultPath, exercises, day, routineId) {
  if (!WEEKDAYS.includes(day)) throw new Error('invalid day');
  const exercisesById = new Map(exercises.map((e) => [e.id, e]));
  return withWriteLock(async () => {
    const data = await getData(vaultPath);
    if (routineId && routineId !== ACTIVE_REST && !data.routines.some((r) => r.id === routineId && !r.archived)) throw new Error('unknown routine id');
    const schedule = { ...data.schedule };
    if (routineId) schedule[day] = routineId;
    else delete schedule[day];
    const updated = { routines: data.routines, schedule };
    await persist(vaultPath, updated, exercisesById);
    return schedule;
  });
}
