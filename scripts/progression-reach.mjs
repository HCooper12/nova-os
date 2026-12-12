// WHAT CAN MOVE. For each routine: what the progression rule
// (server/lib/coach.js computeProgressions) says for each lift now, and what
// it would say if his next session repeated the last one set for set (the
// real rule run on a copy of that session dated tomorrow). Read-only, and on
// a SCRATCH copy only (scripts/scratch-server.mjs makes one), because the
// rule reads the inbox and the vault.
//
//   NOVA_DATA_DIR=<scratch>/data VAULT_PATH=<scratch>/vault node scripts/progression-reach.mjs
//
// Written 13 Dec 2026 for Arrow item 6 (next session's numbers, shown ahead):
// on his week then, 0 of 32 lifts could move, now or on a repeat.
const lib = new URL('../server/lib/', import.meta.url);
const vault = process.env.VAULT_PATH || '';
if (!/scratch/i.test(vault) || !/scratch/i.test(process.env.NOVA_DATA_DIR || '')) {
  console.error('progression-reach: VAULT_PATH and NOVA_DATA_DIR must both be a scratch copy');
  process.exit(1);
}
const { loadRoutines } = await import(new URL('workouts.js', lib));
const { loadExerciseLibrary } = await import(new URL('exercises.js', lib));
const { loadSessions } = await import(new URL('workoutSessions.js', lib));
const { computeProgressions } = await import(new URL('coach.js', lib));

const { exercises } = await loadExerciseLibrary(vault);
const { routines, schedule } = await loadRoutines(vault, exercises);
const sessions = await loadSessions(vault); // newest first
const now = await computeProgressions(vault, routines, { sessions });
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const fmt = (p) => (p ? `${p.kind}${p.delta ? ` +${p.delta}` : ''}` : '-');
const setText = (s) => `${s.weight ?? ''}x${s.reps}${s.rpe != null ? `@${s.rpe}` : ''}${s.rir != null ? ` left ${s.rir}` : ''}`;

let inWeek = 0, movesNow = 0, movesOnRepeat = 0;
for (const r of routines) {
  const days = Object.entries(schedule || {}).filter(([, id]) => id === r.id).map(([d]) => d);
  console.log(`\n== ${r.name} · ${days.join(', ') || 'not in his week'}`);
  for (const e of r.exercises) {
    const key = `${r.id}:${e.exerciseId}`;
    const last = sessions.find((s) => (s.exercises || []).some((x) => x.exerciseId === e.exerciseId && x.sets?.length));
    let repeat = null;
    if (last) {
      const ex = last.exercises.find((x) => x.exerciseId === e.exerciseId);
      const copy = { ...last, id: 'repeat-of-last', date: tomorrow, exercises: [structuredClone(ex)] };
      repeat = (await computeProgressions(vault, [{ ...r, exercises: [e] }], { sessions: [copy, ...sessions] }))[key] || null;
    }
    if (days.length) { inWeek++; if (now[key]) movesNow++; if (repeat) movesOnRepeat++; }
    const lastSets = last ? `${last.date} ${last.exercises.find((x) => x.exerciseId === e.exerciseId).sets.map(setText).join(', ')}` : 'never';
    console.log(`  ${e.exerciseId.padEnd(44)} ${e.targetSets}x${e.targetRepsLow}-${e.targetRepsHigh}  now ${fmt(now[key]).padEnd(11)} repeat ${fmt(repeat).padEnd(11)} ${lastSets}`);
  }
}
console.log(`\nin his week: ${inWeek} lifts · move now ${movesNow} · would move on a repeat ${movesOnRepeat}`);
