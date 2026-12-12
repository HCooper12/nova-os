// WHEN EACH MUSCLE LAST DID HARD WORK (mockup 137, "Last worked").
//
// One pure model: every volume muscle appears once, under the newest filed
// session that credited it. Credit comes ONLY from creditsFor
// (src/muscleCredit.js): 1 to the primary, ½ to audited secondaries, nothing
// for an unaudited lift or a non-volume group. A muscle was "worked" in a
// session when it got any credit > 0 from a working set (isWorkingSet).
//
// Also says which muscles have never been credited ("never"), and, when the
// legs have gone 14+ days with no leg routine on the plan, since when the
// plan has held none ("legs"), read from the plan history.

import { isWorkingSet } from './trainingAnalytics.js';
import { creditsFor } from '../../src/muscleCredit.js';
import { MUSCLE_GROUPS, VOLUME_GROUPS } from '../../src/muscleTaxonomy.js';
import { localDateISO } from './localDate.js';

export const LEG_MUSCLES = ['Quads', 'Hamstrings', 'Glutes', 'Calves', 'Adductors', 'Abductors'];
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const FAR_DAYS = 7;
const LEGS_STALE_DAYS = 14;

// Past two days, days are the calendar's: the row prints the session's date
// beside this, and 88 hours from Wednesday 06:00 is Saturday, 3 days, though
// it rounds to 4 (review, 13 Dec).
const dayNumber = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };

export function agoOf(fromIso, now) {
  const ms = Math.max(0, +now - Date.parse(fromIso));
  const hours = ms / HOUR;
  if (hours < 48) { const n = Math.round(hours); return { n, unit: 'h', text: `${n} h` }; }
  const days = Math.max(2, dayNumber(localDateISO(now)) - dayNumber(localDateISO(new Date(fromIso))));
  if (days < 42) { const n = Math.round(days); return { n, unit: n === 1 ? 'day' : 'days', text: `${n} ${n === 1 ? 'day' : 'days'}` }; }
  const n = Math.round(days / 7);
  return { n, unit: 'weeks', text: `${n} weeks` };
}

const order = (set) => MUSCLE_GROUPS.filter((m) => set.has(m));

// does a plan (routines + weekday schedule) schedule a routine with a leg primary?
function planHasLegs(plan, primaryOf) {
  const routines = plan?.routines || [];
  const legRoutine = new Set(routines
    .filter((r) => (r.exercises || []).some((e) => LEG_MUSCLES.includes(primaryOf(e.exerciseId))))
    .map((r) => r.id));
  return Object.values(plan?.schedule || {}).some((id) => legRoutine.has(id));
}

export function lastWorked({ sessions = [], exercises = [], now = new Date(), planVersions = null, currentPlan = null } = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const known = new Map((exercises || []).map((e) => [e.id, e]));
  const creditCache = new Map();
  const creditsOf = (id) => {
    if (!creditCache.has(id)) { const e = known.get(id); creditCache.set(id, e ? creditsFor(e) : []); }
    return creditCache.get(id);
  };
  const primaryOf = (id) => creditsOf(id).find((c) => c.credit >= 1)?.muscle || null;

  const newestFirst = [...(sessions || [])].filter((s) => s?.finishedAt).sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : -1));
  const assigned = new Set();
  const groups = [];
  const legLast = []; // finishedAt of each session that credited a leg muscle (newest first)
  for (const s of newestFirst) {
    const worked = new Set();
    for (const ex of s.exercises || []) {
      if (!(ex.sets || []).some(isWorkingSet)) continue;
      for (const { muscle, credit } of creditsOf(ex.exerciseId)) if (credit > 0) worked.add(muscle);
    }
    const volumeWorked = new Set([...worked].filter((m) => VOLUME_GROUPS.includes(m)));
    if (LEG_MUSCLES.some((m) => volumeWorked.has(m))) legLast.push(s);
    const fresh = new Set([...volumeWorked].filter((m) => !assigned.has(m)));
    if (!fresh.size) continue;
    fresh.forEach((m) => assigned.add(m));
    const ago = agoOf(s.finishedAt, nowDate);
    groups.push({
      at: s.finishedAt,
      date: s.date || localDateISO(new Date(s.finishedAt)),
      routine: s.routineName || null,
      ago,
      far: (+nowDate - Date.parse(s.finishedAt)) >= FAR_DAYS * DAY,
      // the body's order, as the bars and the week sheet list muscles
      muscles: order(fresh),
    });
  }

  const neverSet = new Set(VOLUME_GROUPS.filter((m) => !assigned.has(m)));
  const dates = (sessions || []).map((s) => s?.date).filter(Boolean).sort();
  const never = neverSet.size && dates.length ? { since: dates[0], muscles: order(neverSet) } : null;

  let legs = null;
  const newestLeg = legLast[0];
  if (newestLeg && currentPlan && (+nowDate - Date.parse(newestLeg.finishedAt)) >= LEGS_STALE_DAYS * DAY && !planHasLegs(currentPlan, primaryOf)) {
    let outOfWeekSince = null;
    const versions = [...(planVersions || [])].sort((a, b) => (a.at < b.at ? -1 : 1));
    let lastWithLegs = -1;
    versions.forEach((v, i) => { if (planHasLegs(v.plan, primaryOf)) lastWithLegs = i; });
    if (lastWithLegs >= 0 && lastWithLegs < versions.length - 1) outOfWeekSince = localDateISO(new Date(versions[lastWithLegs + 1].at));
    legs = { lastOn: newestLeg.date || localDateISO(new Date(newestLeg.finishedAt)), routine: newestLeg.routineName || null, outOfWeekSince };
  }

  return { asOf: nowDate.toISOString(), groups, never, legs };
}
