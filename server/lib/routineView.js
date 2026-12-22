// HIS ROUTINES AS A SESSION NEEDS THEM: each lift with the sets he did last time,
// what Coach has tuned, and, for one he has never done under this name, its
// nearest variant's. Moved out of routes/workouts.js (23 Dec 2026) so a workout
// begun on the watch reads exactly what the phone reads.
import { variantFor } from './sessionPrefill.js';

// With no history of its own, a lift starts from its most recent grip or
// width variant (lib/sessionPrefill.js variantFor), carried as startSets +
// startFrom so lastSets stays this lift's own truth.
export function annotateRoutines(routines, exerciseState, completedCounts, tunes = [], library = []) {
  return routines.map((r) => ({
    ...r,
    completedCount: completedCounts[r.id] || 0,
    exercises: r.exercises.map((e) => {
      const state = exerciseState[e.exerciseId];
      const tune = tunes.find((t) => t.exerciseId === e.exerciseId) || null;
      const own = state && Array.isArray(state.lastSets) && state.lastSets.length;
      const variant = own ? null : variantFor(library, exerciseState, e.exerciseId);
      const start = variant ? { startSets: exerciseState[variant.id].lastSets, startFrom: `${variant.name}, last time (${exerciseState[variant.id].lastDate || 'date unknown'})` } : {};
      return { ...e, lastSets: state ? state.lastSets : [], lastDate: state ? state.lastDate : null, tune, ...start };
    }),
  }));
}
