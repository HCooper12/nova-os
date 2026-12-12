import matter from 'gray-matter';
import { localDateISO } from './localDate.js';
import { createVaultStateFile, createWriteLock } from './vaultStateFile.js';

const STATE_REL_PATH = 'Wiki/Health/Exercise State.md';

// Fast lookup of "what did I last do for this exact exercise" — this is what
// powers automatic weight/rep carryover into the next session, independent
// of which routine or day of the week the exercise next appears on. The
// full historical record lives in the dated session files (workoutSessions.js);
// this file is just a small, always-fresh cache keyed by exercise id.

function bodyFor(state) {
  const lines = ['# Exercise State', '', 'Last-performed weight/reps per exercise, used to pre-fill your next session. Managed via Nova OS.', ''];
  const entries = Object.values(state).sort((a, b) => (a.name > b.name ? 1 : -1));
  for (const e of entries) {
    const sets = e.lastSets.map((s) => `${s.weight}kg × ${s.reps}`).join(', ');
    lines.push(`- **${e.name}** (${e.lastDate}): ${sets}`);
  }
  return lines.join('\n');
}

// Cache + iCloud staleness handling + external-edit detection live in the
// shared helper — see vaultStateFile.js.
const stateFile = createVaultStateFile({
  relPath: STATE_REL_PATH,
  parse(raw) {
    const state = matter(raw).data.state;
    return state && typeof state === 'object' ? state : {};
  },
  empty: () => ({}),
});

function getState(vaultPath) {
  return stateFile.load(vaultPath);
}

async function persist(vaultPath, state) {
  const frontmatter = { type: 'exercise-state', updated: localDateISO(), state };
  const content = matter.stringify(bodyFor(state), frontmatter);
  await stateFile.write(vaultPath, content, state);
}

const withWriteLock = createWriteLock();

export async function loadExerciseState(vaultPath) {
  return getState(vaultPath);
}

// entries: [{ exerciseId, name, date, sets: [{weight, reps}] }]
export async function updateExerciseState(vaultPath, entries) {
  return withWriteLock(async () => {
    const state = { ...(await getState(vaultPath)) };
    for (const e of entries) {
      if (!e.sets.length) continue;
      state[e.exerciseId] = { name: e.name, lastDate: e.date, lastSets: e.sets };
    }
    await persist(vaultPath, state);
    return state;
  });
}

// Bring forward only the entries the session files have overtaken: a lift
// done on a LATER date than its entry records, or a lift with no entry at
// all. Everything else is left exactly as it is, and nothing is written when
// nothing is behind. Same-day ties stay put: two sessions of one lift on one
// day were already ordered by the saves that wrote them.
// newest: [{ exerciseId, name, date, sets }], the newest session per lift.
export async function syncExerciseState(vaultPath, newest) {
  return withWriteLock(async () => {
    const state = { ...(await getState(vaultPath)) };
    const behind = newest.filter((e) => e.sets?.length && !(String(state[e.exerciseId]?.lastDate || '') >= e.date));
    if (!behind.length) return 0;
    for (const e of behind) state[e.exerciseId] = { name: e.name, lastDate: e.date, lastSets: e.sets };
    await persist(vaultPath, state);
    return behind.length;
  });
}

// Full replacement — used when history is edited or deleted and "last
// performed" must be recomputed from what the record actually says now.
export async function replaceExerciseState(vaultPath, entries) {
  return withWriteLock(async () => {
    const state = {};
    for (const e of entries) {
      if (!e.sets.length) continue;
      state[e.exerciseId] = { name: e.name, lastDate: e.date, lastSets: e.sets };
    }
    await persist(vaultPath, state);
    return state;
  });
}
