// ONE WORKOUT, TWO DEVICES (23 Dec 2026, mockup 149: "one session, whichever you
// pick up"). The phone keeps a whole copy of the session and sends all of it;
// the watch sends one set at a time. Sent plainly, the phone's next upload would
// put back the set his wrist had just ticked, and this app has lost his sets
// before. So a set logged on the watch carries `w`, the moment it was logged,
// and `w` is also the proof of having seen it:
//
//   a copy whose set has no `w`, or an older one, has not seen the wrist's
//   edit, so the wrist's set stands; a copy carrying the same `w` has seen it,
//   so whatever that copy says about the set is his later word and wins.
//
// Nothing is ever dropped by a merge: a set his wrist logged that the other copy
// never had is kept. Pure, and used by the server and the phone alike.

import { pauseSession, resumeSession } from './sessionClock.js';

const seen = (s) => Number(s?.w) || 0;

// match lifts by identity and by turn (the same lift can be in a session twice)
function pairs(from, to) {
  const count = new Map(), at = new Map();
  (to || []).forEach((e, i) => { const n = count.get(e.exerciseId) || 0; count.set(e.exerciseId, n + 1); at.set(`${e.exerciseId}#${n}`, i); });
  const turn = new Map();
  return (from || []).map((e) => { const n = turn.get(e.exerciseId) || 0; turn.set(e.exerciseId, n + 1); return at.get(`${e.exerciseId}#${n}`) ?? -1; });
}

/** `mine` with every wrist edit in `theirs` that it has not seen. Returns `mine` itself when there is none. */
export function mergeWatch(mine, theirs) {
  if (!mine || !theirs || mine.startedAt !== theirs.startedAt) return mine;
  const to = pairs(theirs.exercises, mine.exercises);
  let out = null;
  // paused or carried on from the wrist: the clock follows the same rule as a set
  if ((Number(theirs.pw) || 0) > (Number(mine.pw) || 0)) {
    const { pausedAt, ...rest } = mine;
    out = { ...rest, exercises: mine.exercises.slice(), pw: theirs.pw, pausedMs: Number(theirs.pausedMs) || 0, ...(Number.isFinite(theirs.pausedAt) ? { pausedAt: theirs.pausedAt } : {}) };
  }
  (theirs.exercises || []).forEach((e, i) => {
    const j = to[i];
    if (j < 0) return;
    (e.sets || []).forEach((s, k) => {
      if (!seen(s)) return;
      const cur = (out || mine).exercises[j].sets || [];
      const at = Math.min(k, cur.length);
      if (seen(cur[at]) >= seen(s)) return;
      out = out || { ...mine, exercises: mine.exercises.slice() };
      const ex = out.exercises[j] = { ...out.exercises[j], sets: cur.slice() };
      ex.sets[at] = { ...(cur[at] || {}), ...s };
      if (s.done && ex.skipped) { ex.skipped = false; }
    });
  });
  return out || mine;
}

/** One set from the wrist, onto the session. Throws in words when it has nowhere to go. */
export function applySetOp(session, { exerciseId, turn = 0, set, weight, reps, rir, rpe, done = true, at = Date.now() }) {
  let n = -1;
  const i = (session?.exercises || []).findIndex((e) => e.exerciseId === exerciseId && (n += 1) === turn);
  if (i < 0) throw Object.assign(new Error('That lift is not in this workout any more.'), { code: 'no_lift' });
  const e = session.exercises[i];
  const k = Number(set);
  if (!Number.isInteger(k) || k < 0 || k > e.sets.length || k > 19) throw Object.assign(new Error('That set is not in this workout any more.'), { code: 'no_set' });
  const cur = e.sets[k] || { ...(e.sets[e.sets.length - 1] || { weight: 0, reps: 0 }), done: false };
  // an older edit arriving late (kept on the watch with no signal) never undoes a newer one
  if (seen(cur) > at) return session;
  const next = { ...cur, ...(weight != null ? { weight } : {}), ...(reps != null ? { reps } : {}), ...(rir != null ? { rir } : {}), ...(rpe != null ? { rpe } : {}), done: !!done, w: at };
  const sets = e.sets.slice(); sets[k] = next;
  const exercises = session.exercises.slice(); exercises[i] = { ...e, sets, ...(done && e.skipped ? { skipped: false } : {}) };
  // ticking a set is training: a paused clock starts again on its own. Saying how an
  // already ticked one felt is not.
  return { ...(done && !cur.done ? applyPauseOp(session, { paused: false, at }) : session), exercises };
}

/** Paused, or carried on, from the wrist. `pw` is when, and the proof of having seen it. */
export function applyPauseOp(session, { paused, at = Date.now() }) {
  if ((Number(session?.pw) || 0) > at) return session; // an older tap, arriving late
  const next = paused ? pauseSession(session, at) : resumeSession(session, at);
  return next === session ? session : { ...next, pw: at };
}

/** Ticked sets in `mine` that a saved workout does not have: how much a copy knows that the record does not. */
export const tickedCount = (session) => (session?.exercises || []).filter((e) => !e.skipped).reduce((n, e) => n + (e.sets || []).filter((s) => s.done).length, 0);
