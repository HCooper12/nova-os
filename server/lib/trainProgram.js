// YOUR PROGRAM (mockup 145, approved 22 Dec 2026). His words: "where my
// current training program is able to be viewed in terms of the current
// workout routines included … as well as my goals for the current training
// program, any advice or tips, step count goals, etc. … inherently linked with
// coach and coach should be able to make suggestions and changes depending on
// how I'm going with trying to meet those goals."
//
// Before this the parts of his program lived apart: the routines on Train,
// the goals on a vault page, the block on its own page and in Coach's prompt.
// Reading them together for the mockup found three things nobody had told
// him (a 4-week block in week 10, a steps goal past its date, a five-session
// rotation on three weekdays).
//
// ONE DETERMINISTIC READ, NO MODEL. `composeProgram` is pure: every record is
// handed in, every number is computed here, and a missing record says so
// (null, or an `absent` line) instead of borrowing a default. The loader
// below reads the records; GET /api/train/program serves the result; Coach's
// prompt gets the same facts as text (`programText`), so his chat answers and
// the page can never disagree.
//
// FINDINGS ARE CODE'S. Each has a stable key (its data is in the key, so a
// new condition is a new finding) and a proposal written as an existing
// Coach route payload (schedule-edit, training-block, routine-edit,
// progression-tune, goal-target), so a tick files it on the inbox rails with
// Undo. `proposal: null` means the honest move is a conversation.
//
// THE ADVICE IS A TABLE keyed by his phase (bodyComp.js): every line is one of
// his own numbers (a target, a range Coach's research set, his weight rate).
// A line whose number is missing is left out. No generic tips.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rotationOrder, WEEK_DAYS } from '../../src/rotationRule.js';
import { rangeFor } from '../../src/muscleTaxonomy.js';
import { localDateISO } from './localDate.js';

const DAY_MS = 86_400_000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const SHORT_DAY = { monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun' };
const ACTIVE_REST = 'active-rest';

export const words = (n) => WORDS[n] ?? String(n);
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const capDay = (d) => cap(d);
const fmt = (n) => Number(n).toLocaleString('en-AU');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const shortDate = (iso) => { const [, mo, d] = String(iso).slice(0, 10).split('-').map(Number); return mo && d ? `${d} ${MON[mo - 1]}` : String(iso); };
const noon = (iso) => new Date(`${iso}T12:00:00`);
export const addDays = (iso, n) => { const d = noon(iso); d.setDate(d.getDate() + n); return localDateISO(d); };
const daysBetween = (a, b) => Math.round((noon(b) - noon(a)) / DAY_MS);
const mondayOfIso = (iso) => { const d = noon(iso); const k = (d.getDay() + 6) % 7; return addDays(iso, -k); };
const weekdayOf = (iso) => ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][noon(iso).getDay()];
// a lift's name in a sentence: "Cable Lateral Raise" reads "Cable lateral raise"
export const sentenceName = (name, { first = true } = {}) => {
  // a lone capital before a hyphen is a letter-name and keeps its case
  // ("T-Bar Row" reads "T-bar row", as the mockup prints it)
  const s = String(name || '').trim().toLowerCase().replace(/\b([a-z])-/g, (m, c) => `${c.toUpperCase()}-`);
  return first ? cap(s) : s;
};
// minutes for a session: the estimate Train's tiles print (valsTrainSummary
// estMinutes, its twin; change both or neither)
export const estMinutes = (lifts) => Math.round(((Number(lifts) || 0) * 8 + 4) / 5) * 5;

// "Clear 10,000 steps on 5 of 7 days per week" → { days: 5, of: 7 }. Only his
// own words set a rule; without one every day is judged on its own.
export function ruleOf(text) {
  const m = String(text || '').match(/\b([1-7])\s+of\s+(?:the\s+)?7\s+days\b/i);
  return m ? { days: Number(m[1]), of: 7 } : null;
}

/* ----------------------------------------------------------------- block -- */

// Did he deload in the block's planned last week? Compares each lift's top
// weight that week with its best in the block's earlier weeks: a median at
// or under 90% is a deload, above it is not. No comparable lift (or no
// session that week) is unknown, never a guess.
export function deloadTakenIn(block, sessions = []) {
  if (!block) return null;
  if (block.phase === 'deload') return true;
  const L = block.lengthWeeks;
  const start = block.startedAt;
  const deloadFrom = addDays(start, 7 * (L - 1));
  const deloadTo = addDays(start, 7 * L);
  const top = (ex) => Math.max(0, ...(ex.sets || []).filter((s) => !s.warmup).map((s) => Number(s.weight) || 0));
  const before = new Map();
  for (const s of sessions) {
    if (!s?.date || s.date < start || s.date >= deloadFrom) continue;
    for (const ex of s.exercises || []) before.set(ex.exerciseId, Math.max(before.get(ex.exerciseId) || 0, top(ex)));
  }
  const ratios = [];
  for (const s of sessions) {
    if (!s?.date || s.date < deloadFrom || s.date >= deloadTo) continue;
    for (const ex of s.exercises || []) {
      const was = before.get(ex.exerciseId);
      const now = top(ex);
      if (was > 0 && now > 0) ratios.push(now / was);
    }
  }
  if (!ratios.length) return null;
  ratios.sort((a, b) => a - b);
  const median = ratios[Math.floor(ratios.length / 2)];
  return median <= 0.9;
}

// the next date (today included) that falls on a weekday
export function nextDateOf(today, weekday) {
  for (let i = 0; i < 7; i++) { const d = addDays(today, i); if (weekdayOf(d) === weekday) return d; }
  return today;
}

// The Monday a next block would start on: today when today is a Monday.
export function nextMonday(today) {
  const k = (noon(today).getDay() + 6) % 7;
  return k === 0 ? today : addDays(today, 7 - k);
}

function blockModel(block, sessions, today) {
  if (!block) return null;
  const L = block.lengthWeeks;
  // his yes can set a block to begin next Monday: until then it is ahead of him
  const notStarted = !!block.startedAt && block.startedAt > today;
  const weeksPast = Math.max(0, block.week - L);
  const deloadTaken = block.ended ? deloadTakenIn(block, sessions) : null;
  const deloadWords = deloadTaken === true ? `after a deload in week ${L}` : deloadTaken === false ? 'with no deload taken' : 'with no deload on record';
  return {
    phase: block.phase,
    phaseWords: cap(block.phase),
    plannedWeeks: L,
    week: block.week,
    ended: !!block.ended,
    notStarted,
    weeksPast,
    startedAt: block.startedAt,
    endsOn: addDays(block.startedAt, 7 * L),
    isDeloadWeek: !!block.isDeloadWeek,
    deloadTaken,
    line: notStarted
      ? `Starts ${shortDate(block.startedAt)}: ${L} weeks${block.deloadLastWeek ? `, deload in week ${L}` : ''}.`
      : block.ended
      ? `Planned as ${L} weeks; you are in week ${block.week} ${deloadWords}.`
      : `Week ${block.week} of ${L}${block.isDeloadWeek ? ', the deload week' : ''}.`,
    // the card's one line (frame 1)
    cardLine: block.ended ? `Its ${L}-week block ended ${plural(weeksPast, 'week')} ago.` : null,
    today,
  };
}

/* -------------------------------------------------------------- rotation -- */

function rotationModel(routines, schedule) {
  return rotationOrder(routines, schedule).map(({ routine: r, days }, i) => {
    const names = (r.exercises || []).map((e) => e.name).filter(Boolean);
    const shown = names.slice(0, 3).map((n, k) => sentenceName(n, { first: k === 0 }));
    return {
      id: r.id,
      n: i + 1,
      name: r.name,
      days,
      daysShort: days.map((d) => SHORT_DAY[d]),
      lifts: names.length,
      minutes: names.length ? estMinutes(names.length) : null,
      firstLifts: shown,
      liftsLine: shown.length ? `${shown.join(', ')}${names.length > shown.length ? '…' : ''}` : 'No lifts yet',
    };
  });
}

// Weekdays for the sessions that have none: the free weekdays that leave the
// fewest back-to-back training days (the week read as a circle), the earliest
// such set on a tie, given in rotation order. Pure.
export function placeSessions(schedule, count) {
  const holds = (d) => !!schedule?.[d] && schedule[d] !== ACTIVE_REST;
  const free = WEEK_DAYS.filter((d) => !holds(d));
  const k = Math.min(count, free.length);
  if (!k) return [];
  let best = null;
  const combos = (from, pick, acc) => {
    if (acc.length === pick) { score(acc); return; }
    for (let i = from; i < free.length; i++) combos(i + 1, pick, [...acc, free[i]]);
  };
  function score(chosen) {
    const on = new Set([...WEEK_DAYS.filter(holds), ...chosen]);
    let adj = 0;
    for (let i = 0; i < 7; i++) if (on.has(WEEK_DAYS[i]) && on.has(WEEK_DAYS[(i + 1) % 7])) adj++;
    if (!best || adj < best.adj) best = { adj, chosen };
  }
  combos(0, k, []);
  return best.chosen;
}

/* --------------------------------------------------------- measured goals -- */

function stepsModel({ goals, health, today }) {
  const fromTargets = (goals?.targets || []).find((t) => /step/i.test(String(t.metric || '')));
  const target = goals?.stepsTarget || (Number(fromTargets?.value) > 0 ? Number(fromTargets.value) : null);
  if (!target) return { target: null, absent: 'No step target is set on your goals page.' };
  const rule = ruleOf(fromTargets?.note) || ruleOf(goals?.focus);
  const byDate = new Map((health || []).filter((d) => d?.date).map((d) => [d.date, d]));
  const valueOn = (date) => { const v = byDate.get(date)?.steps; return v == null || !Number.isFinite(Number(v)) || Number(v) <= 0 ? null : Math.round(Number(v)); };
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const value = valueOn(date);
    const isToday = i === 0;
    week.push({ date, day: weekdayOf(date), value, today: isToday, state: isToday ? 'today' : value == null ? 'absent' : value >= target ? 'met' : 'missed' });
  }
  const finished = week.filter((d) => !d.today);
  const tracked = finished.filter((d) => d.state !== 'absent').length;
  const met = finished.filter((d) => d.state === 'met').length;
  // a full Monday-to-Sunday week, judged by his rule: missed only when even
  // the days with no count could not have saved it
  const weekVerdict = (monday) => {
    let m = 0; let absent = 0;
    for (let i = 0; i < 7; i++) {
      const v = valueOn(addDays(monday, i));
      if (v == null) absent++; else if (v >= target) m++;
    }
    const need = rule ? rule.days : 7;
    return { monday, met: m, absent, missed: m + absent < need, hit: m >= need };
  };
  const thisMonday = mondayOfIso(today);
  const lastTwo = [weekVerdict(addDays(thisMonday, -14)), weekVerdict(addDays(thisMonday, -7))];
  return {
    target,
    rule,
    targetWords: rule ? `${fmt(target)} on ${rule.days} of 7 days` : `${fmt(target)} a day`,
    week,
    met,
    tracked,
    big: tracked ? { value: met, of: `of the last ${plural(tracked, 'day')}` } : null,
    absent: tracked ? null : `No step count reached Nova in the last ${plural(finished.length, 'day')}.`,
    lastTwo,
    missedTwice: lastTwo.every((w) => w.missed),
    lastWeekHit: lastTwo[1].hit,
  };
}

function proteinModel({ target, nutrition, todayLive, today }) {
  if (!target) return { target: null, absent: 'No protein target is set on your goals page or in the Intake.' };
  const byDate = new Map((nutrition || []).filter((d) => d?.date).map((d) => [d.date, d]));
  const valueOn = (date) => {
    if (date === today && todayLive && Number(todayLive.p) > 0) return Math.round(Number(todayLive.p));
    const v = byDate.get(date)?.p;
    return v == null || !(Number(v) > 0) ? null : Math.round(Number(v));
  };
  const logged = [...byDate.keys(), ...(todayLive && Number(todayLive.p) > 0 ? [today] : [])].filter((d) => valueOn(d) != null).sort();
  const lastLogged = logged.length ? logged[logged.length - 1] : null;
  // a break in logging is a hole, never a run of zeros (mockup 143's rule)
  if (!lastLogged || daysBetween(lastLogged, today) >= 2) {
    return {
      target,
      lastLogged,
      gap: true,
      line: lastLogged
        ? `Not logged since ${shortDate(lastLogged)}, so there is nothing to judge. It picks up with your next meal.`
        : 'Nothing logged yet, so there is nothing to judge. It picks up with your next meal.',
    };
  }
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const value = valueOn(date);
    const isToday = i === 0;
    week.push({ date, day: weekdayOf(date), value, today: isToday, state: isToday ? 'today' : value == null ? 'absent' : value >= target ? 'met' : 'missed' });
  }
  const finished = week.filter((d) => !d.today);
  const tracked = finished.filter((d) => d.state !== 'absent').length;
  const met = finished.filter((d) => d.state === 'met').length;
  return { target, lastLogged, gap: false, week, met, tracked, big: tracked ? { value: met, of: `of the last ${plural(tracked, 'day')}` } : null };
}

function setsModel({ goalMuscles, goals, weekGroups, schedule, sessions, today }) {
  const ranges = goals?.volumeRanges || null;
  const muscles = goalMuscles.map((m) => {
    const range = rangeFor(m, ranges);
    const sets = Math.round((Number(weekGroups?.[m]) || 0) * 2) / 2;
    return { muscle: m, sets, range, state: sets >= range[0] ? (sets > range[1] ? 'over' : 'in') : 'short' };
  });
  const monday = mondayOfIso(today);
  const age = daysBetween(monday, today) + 1;
  const trainedThisWeek = (sessions || []).some((s) => s?.date >= monday && s.date <= today);
  const daysSoFar = WEEK_DAYS.slice(0, age);
  const allRest = daysSoFar.every((d) => !schedule?.[d] || schedule[d] === ACTIVE_REST);
  let caption = null;
  if (muscles.length && muscles.every((m) => m.sets === 0)) {
    const old = `The week is ${words(age)} day${age === 1 ? '' : 's'} old`;
    const why = trainedThisWeek ? 'and no counted sets have landed yet'
      : allRest ? (age === 1 ? 'and it was rest' : age === 2 ? 'and both were rest' : 'and all were rest')
        : 'and nothing is logged yet';
    caption = `${old} ${why}. Each ring fills in its muscle's colour as sets land.`;
  }
  return {
    muscles,
    caption,
    rangesFrom: goals?.volumeRangesSource?.by === 'coach-research' ? { by: 'coach-research', date: goals.volumeRangesSource.date } : null,
    absent: muscles.length ? null : 'No goal muscles are named on your goals page, so there is nothing to count against.',
  };
}

/* ------------------------------------------------------------------ phase -- */

// His phase, in the four words the page uses, from the standing's verdict
// (bodyComp.js: cut / maintain / gain). Holding weight while training named
// goal muscles is recomposition; holding without them is maintenance.
export function phaseKeyOf(standingPhase, goalMuscles = []) {
  const c = standingPhase?.current || null;
  if (c === 'cut') return 'fat-loss';
  if (c === 'gain') return 'lean-bulk';
  if (c === 'maintain') return goalMuscles.length ? 'recomposition' : 'maintenance';
  return null;
}
export const PHASE_WORDS = { 'fat-loss': 'Fat loss', recomposition: 'Recomposition', 'lean-bulk': 'Lean bulk', maintenance: 'Maintenance' };

const muscleWords = (m) => String(m).toLowerCase();
const rangeList = (rows) => rows.map((r) => `${muscleWords(r.muscle)} ${r.range[0]} to ${r.range[1]}`).join(', ');

// THE TABLE. Each phase is a list of line builders; each builder reads only
// his numbers and returns null when its number is missing.
const L = {
  steps: (n) => (n.steps?.target ? `Steps: ${n.steps.targetWords}${n.steps.tracked ? `; ${n.steps.met} of the last ${n.steps.tracked} days so far` : ''}.` : null),
  protein: (n, how) => (n.protein?.target ? `Protein: ${fmt(n.protein.target)} g a day${how ? `, ${how}` : ''}.` : null),
  kcal: (n, how) => (n.kcal ? `Calories: ${fmt(n.kcal)} a day${how ? `, ${how}` : ''}${n.weightRate != null ? `. Your weight is moving ${n.weightRate > 0 ? '+' : ''}${n.weightRate} kg a week` : ''}.` : null),
  setsHold: (n) => (n.sets?.muscles?.length ? `Keep sets on your goal muscles inside range while in a deficit: ${rangeList(n.sets.muscles)} a week.` : null),
  setsGrow: (n) => (n.sets?.muscles?.length ? `Progress sets inside range, toward the top: ${rangeList(n.sets.muscles)} a week.` : null),
  setsKeep: (n) => (n.sets?.muscles?.length ? `Sets on your goal muscles: ${rangeList(n.sets.muscles)} a week.` : null),
};
export const ADVICE = {
  'fat-loss': [(n) => L.steps(n), (n) => L.protein(n, 'every day of the deficit'), (n) => L.kcal(n, 'the deficit'), (n) => L.setsHold(n)],
  recomposition: [(n) => L.steps(n), (n) => L.protein(n, 'every day'), (n) => L.kcal(n, 'held near this'), (n) => L.setsHold(n)],
  'lean-bulk': [(n) => L.setsGrow(n), (n) => L.kcal(n, 'the surplus'), (n) => L.protein(n, 'every day'), (n) => L.steps(n)],
  maintenance: [(n) => L.setsKeep(n), (n) => L.protein(n, null), (n) => L.kcal(n, 'held near this'), (n) => L.steps(n)],
};

export function adviceFor(phaseKey, numbers) {
  if (!phaseKey || !ADVICE[phaseKey]) {
    return { phase: null, phaseWords: null, lines: [], absent: 'Your phase is unknown (no goal in the Intake, or no body-fat estimate), so there is no advice keyed to it yet.' };
  }
  const lines = ADVICE[phaseKey].map((f) => f(numbers)).filter(Boolean);
  const src = numbers.rangesFrom ? `From your goals page and Coach's research of ${shortDate(numbers.rangesFrom.date)}.` : 'From your goals page.';
  return { phase: phaseKey, phaseWords: PHASE_WORDS[phaseKey], lines, source: src };
}

/* --------------------------------------------------------------- findings -- */

export const COACH_ORDER = ['rotation-no-day', 'days-short', 'block-overrun', 'plateau', 'missed-twice', 'goal-changed'];

export const REP_RANGE_QUESTION = (phaseWords, muscles) => `For a trained natural lifter whose goal is now ${phaseWords.toLowerCase()}${muscles.length ? ` with ${muscles.join(', ')} as goal muscles` : ''}: what rep ranges and loads (percent of a set's rep max, or reps in reserve) does current evidence support for that goal, and should they change from what a different goal would use?`;

export function goalKeyOf(goals, phaseKey) {
  return JSON.stringify([String(goals?.goal || '').trim().toLowerCase(), phaseKey || null]);
}

function detectFindings({ today, block, rotation, schedule, goals, steps, plateau, stale, routines, overdue, phaseKey, goalMuscles, baseline }) {
  const out = [];
  const holding = WEEK_DAYS.filter((d) => schedule?.[d] && schedule[d] !== ACTIVE_REST).length;
  const goalDays = goals?.daysPerWeek || null;
  const noDay = rotation.filter((r) => !r.days.length);

  // a session in his rotation with no weekday (and so more sessions than days)
  if (noDay.length) {
    const placed = placeSessions(schedule, noDay.length);
    const pairs = noDay.slice(0, placed.length).map((r, i) => ({ r, day: placed[i] }));
    const after = holding + pairs.length;
    const listed = pairs.map((p) => `${p.r.name} on ${capDay(p.day)}`);
    const said = listed.length > 1 ? `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}` : listed[0];
    const then = !pairs.length ? null
      : goalDays && after > goalDays ? `That makes ${after} days; drop one if you want your ${goalDays}.`
        : goalDays && after === goalDays ? `That makes your ${goalDays} days.`
          : `That makes ${after} days.`;
    out.push({
      key: `rotation-no-day:${noDay.map((r) => r.id).join(',')}`,
      kind: 'rotation-no-day',
      bold: pairs.length ? `Put ${said}.` : `${noDay.map((r) => r.name).join(' and ')} ${noDay.length === 1 ? 'has' : 'have'} no weekday, and no weekday is free.`,
      rest: pairs.length ? then : 'Which session should give up its day?',
      lead: `${cap(words(holding))} session${holding === 1 ? '' : 's'} a week cannot carry a ${words(rotation.length)}-session rotation.`,
      cardLine: `${noDay.map((r) => r.name).join(' and ')} ${noDay.length === 1 ? 'has' : 'have'} no weekday.`,
      proposal: pairs.length ? pairs.map((p) => ({
        route: 'schedule-edit',
        title: `Coach: ${capDay(p.day)} → ${p.r.name}`,
        payload: { day: p.day, routineId: p.r.id, routineName: p.r.name, beforeName: schedule?.[p.day] === ACTIVE_REST ? 'active rest' : 'rest', reason: `${p.r.name} is in your rotation with no weekday.` },
      })) : null,
      label: pairs.length ? `Put ${said}` : null,
    });
  } else if (goalDays && holding < goalDays) {
    out.push({
      key: `days-short:${goalDays}:${holding}`,
      kind: 'days-short',
      bold: `Your goal says ${goalDays} days a week; ${holding} hold a session.`,
      rest: 'Add a day, or change the goal?',
      lead: 'Your week holds fewer days than your goal asks.',
      cardLine: `Your goal says ${goalDays} days a week; ${holding} hold a session.`,
      proposal: null,
    });
  }

  // the block ran past its planned length with no deload
  if (block?.ended && block.deloadTaken !== true) {
    const start = nextMonday(today);
    out.push({
      key: `block-overrun:${block.startedAt}:${block.plannedWeeks}`,
      kind: 'block-overrun',
      bold: `Start a new ${block.plannedWeeks}-week block ${start === today ? 'today' : 'this Monday'},`,
      rest: `deload in week ${block.plannedWeeks}.`,
      lead: `Your block ran ${plural(block.weeksPast, 'week')} past its plan ${block.deloadTaken === false ? 'with no deload' : 'with no deload on record'}. Start the next one.`,
      cardLine: `${block.cardLine} Coach has a next one to put to you.`,
      proposal: [{
        route: 'training-block',
        title: `Coach: a new ${block.plannedWeeks}-week ${block.phase} block from ${shortDate(start)}`,
        payload: { phase: block.phase, startedAt: start, lengthWeeks: block.plannedWeeks, deloadLastWeek: true, note: `Raised on Your program: the block from ${block.startedAt} ran ${plural(block.weeksPast, 'week')} past its plan.` },
      }],
      label: `Start a new ${block.plannedWeeks}-week block on ${shortDate(start)}`,
    });
  }

  // a lift flat for a long run (the momentum card's plateau)
  if (plateau) {
    const inRot = routines.filter((r) => rotation.some((x) => x.id === r.id) && (r.exercises || []).some((e) => e.exerciseId === plateau.exerciseId));
    if (inRot.length) {
      const st = (stale || []).find((f) => f.exerciseId === plateau.exerciseId && f.fix);
      let proposal = null; let label = null;
      if (st?.fix?.action === 'swap' && st.alternatives?.[0]) {
        const alt = st.alternatives[0];
        proposal = inRot.map((r) => ({
          route: 'routine-edit',
          title: `Coach: swap ${plateau.name} → ${alt.name} in ${r.name}`,
          payload: { action: 'swap', routineId: r.id, routineName: r.name, removeExerciseId: plateau.exerciseId, removeName: plateau.name, addExerciseId: alt.id, addName: alt.name, reason: `${plateau.name} has not moved in ${plateau.spanDays} days.` },
        }));
        label = `Swap ${plateau.name} for ${alt.name}`;
      } else if (st?.fix?.action === 'tune' && st.fix.focus) {
        proposal = [{
          route: 'progression-tune',
          title: `Coach: ${plateau.name}, ${st.fix.focus}`,
          payload: { exerciseId: plateau.exerciseId, exerciseName: plateau.name, focus: st.fix.focus, reason: `${plateau.name} has not moved in ${plateau.spanDays} days.` },
        }];
        label = `Give ${plateau.name} a new focus: ${st.fix.focus}`;
      }
      out.push({
        key: `plateau:${plateau.exerciseId}:${plateau.spanDays}`,
        kind: 'plateau',
        bold: `${plateau.name} has not moved in ${plateau.spanDays} days.`,
        rest: 'Swap it, or change its rep range?',
        lead: `${plateau.name} has stalled. Change the stimulus before adding more.`,
        cardLine: `${plateau.name} has not moved in ${plateau.spanDays} days.`,
        proposal,
        label,
      });
    }
  }

  // a measured goal missed two weeks running (only a goal with a rule)
  if (steps?.target && steps.rule && steps.missedTwice) {
    out.push({
      key: `missed-twice:steps:${steps.lastTwo[1].monday}`,
      kind: 'missed-twice',
      bold: `Steps: under your ${steps.rule.days} of 7 days, two weeks running.`,
      rest: 'What gets in the way?',
      lead: 'Steps came up short two weeks running. That is the gap to close first.',
      cardLine: 'Steps came up short two weeks running.',
      proposal: null,
    });
  }

  // the goal or the phase changed since the page last read it
  if (baseline?.goalKey && baseline.goalKey !== goalKeyOf(goals, phaseKey) && phaseKey) {
    const pw = PHASE_WORDS[phaseKey];
    out.push({
      key: `goal-changed:${goalKeyOf(goals, phaseKey)}`,
      kind: 'goal-changed',
      bold: `Your goal is now ${pw.toLowerCase()}.`,
      rest: 'Ask the Researcher to re-check reps against load for it?',
      lead: 'Your goal changed. The program should change with it.',
      cardLine: 'Your goal changed. Coach has a question for the Researcher.',
      proposal: [{ kind: 'research', title: `Research: reps against load for ${pw.toLowerCase()}`, question: REP_RANGE_QUESTION(pw, goalMuscles), context: `Asked from Your program: his phase is ${pw.toLowerCase()}; goal "${goals?.goal || ''}".` }],
      label: 'Ask the Researcher',
    });
  }

  // goals past their date: asked on their own card, each with a yes and a no
  for (const t of overdue) {
    out.push({
      key: `goal-past:${t.id}:${t.by}`,
      kind: 'goal-past',
      targetId: t.id,
      bold: `This goal's date was ${shortDate(t.by)}.`,
      rest: 'Keep it running through this block?',
      cardLine: `Your ${String(t.metric).toLowerCase()} target's date was ${shortDate(t.by)}.`,
      proposal: [{ route: 'goal-target', title: `Coach: ${t.metric} runs to ${shortDate(t.newBy)}`, payload: { action: 'target-date', targetId: t.id, metric: t.metric, by: t.newBy } }],
      decline: [{ route: 'goal-target', title: `Coach: remove the ${t.metric} target`, payload: { action: 'target-remove', targetId: t.id, metric: t.metric } }],
      label: `Keep it, with a new date of ${shortDate(t.newBy)}`,
      declineLabel: 'Remove this goal',
    });
  }
  return out;
}

const COACH_SERIF = (findings) => {
  const top = findings.find((f) => f.kind !== 'goal-past');
  if (!top) return 'Nothing in the program needs changing this week.';
  if (top.kind === 'rotation-no-day' && findings.some((f) => f.kind === 'block-overrun')) return `${top.lead} Fix the week first, then the block.`;
  if (top.kind === 'rotation-no-day') return `${top.lead} Fix the week first.`;
  return top.lead || top.bold;
};

/* ---------------------------------------------------------------- compose -- */

/**
 * The page, from records handed in. Pure.
 */
export function composeProgram(input) { return composeAll(input).program; }

// the page and its findings WITH their proposals (the rails read these; the
// page model carries only what the screen draws)
export function composeAll({
  today, goals = null, goalMuscles = [], block = null, routines = [], schedule = {}, sessions = [],
  health = [], nutrition = [], todayLive = null, proteinTarget = null, kcalTarget = null,
  weekGroups = {}, plateaus = [], stale = [], prs = null, standingPhase = null, weightRate = null,
  decided = {}, records = [], baseline = null,
}) {
  const rotation = rotationModel(routines, schedule);
  // a session with no weekday carries the day a fix would give it, so "Give
  // it a day" opens the day sheet on that day (the same placement the
  // finding proposes)
  const unplaced = rotation.filter((r) => !r.days.length);
  placeSessions(schedule, unplaced.length).forEach((d, i) => { unplaced[i].suggestDay = d; unplaced[i].suggestDate = nextDateOf(today, d); });
  const b = blockModel(block, sessions, today);
  const holding = WEEK_DAYS.filter((d) => schedule?.[d] && schedule[d] !== ACTIVE_REST).length;
  const goalDays = goals?.daysPerWeek || null;
  const steps = stepsModel({ goals, health, today });
  const protein = proteinModel({ target: proteinTarget, nutrition, todayLive, today });
  const sets = setsModel({ goalMuscles, goals, weekGroups, schedule, sessions, today });
  const phaseKey = phaseKeyOf(standingPhase, goalMuscles);

  // a goal past its date, and the date a yes would give it: the end of the
  // block he is in, or of the next block when this one has ended
  const nextEnd = b ? (b.ended ? addDays(nextMonday(today), 7 * b.plannedWeeks) : b.endsOn) : addDays(nextMonday(today), 28);
  const overdue = (goals?.targets || [])
    .filter((t) => t?.id && /^\d{4}-\d{2}-\d{2}$/.test(String(t.by || '')) && t.by < today && !t.done)
    .map((t) => ({ id: t.id, metric: String(t.metric || 'Goal'), value: t.value, unit: t.unit || '', by: t.by, newBy: nextEnd, isSteps: /step/i.test(String(t.metric || '')) }));

  const rotationIds = new Set(rotation.map((r) => r.id));
  const inRotationLift = (id) => routines.some((r) => rotationIds.has(r.id) && (r.exercises || []).some((e) => e.exerciseId === id));
  const plateau = (plateaus || []).find((p) => inRotationLift(p.exerciseId)) || null;

  const all = detectFindings({ today, block: b, rotation, schedule, goals, steps, plateau, stale, routines, overdue, phaseKey, goalMuscles, baseline });
  // a finding he has answered stays answered, until every change it filed
  // has been undone (then the condition is his to see again)
  const statusOf = new Map((records || []).map((r) => [r.id, r.status]));
  const answered = (f) => {
    const d = decided?.[f.key];
    if (!d) return false;
    if (d.yes && d.recordIds?.length) return !d.recordIds.every((id) => statusOf.get(id) === 'undone');
    return true;
  };
  const findings = all.filter((f) => !answered(f));
  const coachRows = findings.filter((f) => f.kind !== 'goal-past')
    .sort((a, c) => COACH_ORDER.indexOf(a.kind) - COACH_ORDER.indexOf(c.kind));

  // what is working: the newest best in three weeks, and a goal met last week
  const working = [];
  if (prs) working.push({ kind: 'pr', bold: `${sentenceName(prs.name)}: a best on ${shortDate(prs.date)},`, rest: `${fmtKg(prs.weight)} kg for ${prs.reps}.` });
  if (steps?.target && steps.rule && steps.lastWeekHit) working.push({ kind: 'goal-met', bold: `Steps: ${steps.lastTwo[1].met} of 7 days last week,`, rest: 'your goal met.' });

  const advice = adviceFor(phaseKey, { steps, protein: protein.target ? protein : null, kcal: kcalTarget, sets, weightRate, rangesFrom: sets.rangesFrom });

  // the card's one line (frame 1): the block first, then whatever leads
  const cardFinding = findings.find((f) => f.kind === 'block-overrun') || coachRows[0] || findings[0] || null;

  const program = {
    date: today,
    goal: { line: goals?.goal || null, muscles: goalMuscles, absent: goals?.goal ? null : 'No goal is set on your goals page.' },
    phase: phaseKey ? { key: phaseKey, words: PHASE_WORDS[phaseKey] } : null,
    block: b,
    rotation,
    days: { goal: goalDays, holding, rotation: rotation.length, line: goalDays ? `Your goal says ${goalDays} days a week. ${holding} day${holding === 1 ? '' : 's'} hold${holding === 1 ? 's' : ''} a session.` : `${holding} day${holding === 1 ? '' : 's'} a week hold${holding === 1 ? 's' : ''} a session. No days-a-week goal is set.` },
    card: {
      facts: [
        { n: rotation.length, label: rotation.length === 1 ? 'session' : 'sessions' },
        goalDays ? { n: goalDays, label: 'days a week' } : null,
        b && !b.notStarted ? { n: b.week, label: b.week === 1 ? 'week in' : 'weeks in' } : null,
      ].filter(Boolean),
      note: cardFinding?.cardLine || null,
    },
    steps,
    protein,
    sets,
    overdue,
    working,
    coach: { serif: COACH_SERIF(coachRows), rows: coachRows.map(publicFinding), withChange: coachRows.filter((f) => f.proposal).length },
    findings: findings.map(publicFinding),
    advice,
  };
  return { program, findings };
}
const fmtKg = (w) => (Number.isInteger(Number(w)) ? String(Number(w)) : String(Math.round(Number(w) * 10) / 10));

// what the page needs of a finding (the payloads stay on the server: a tick
// sends the key, and the server files the finding it computes itself)
function publicFinding(f) {
  return {
    key: f.key, kind: f.kind, bold: f.bold, rest: f.rest,
    hasChange: !!f.proposal, label: f.label || null,
    canDecline: !!f.decline, declineLabel: f.declineLabel || null,
    ...(f.targetId ? { targetId: f.targetId } : {}),
  };
}

/* ------------------------------------------------------------------ state -- */

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const STATE = () => path.join(dataRoot(), 'train-program.json');
export async function readProgramState() {
  try { return JSON.parse(await readFile(STATE(), 'utf8')); } catch { return {}; }
}
export async function writeProgramState(patch) {
  const next = { ...(await readProgramState()), ...patch };
  await mkdir(dataRoot(), { recursive: true });
  await writeFile(`${STATE()}.tmp`, JSON.stringify(next, null, 2));
  await rename(`${STATE()}.tmp`, STATE());
  return next;
}

/* ----------------------------------------------------------------- loader -- */

// Every record the page reads; each one fails on its own into an honest gap.
// `persist`: the first read records his goal and phase as the baseline a
// later change is measured against (operational state in data/, never the
// vault). Coach's prompt reads with persist off.
export async function loadProgramInputs(vaultPath, { now = new Date(), deps = {} } = {}) {
  const today = localDateISO(now);
  const d = {
    exercises: async () => (await (await import('./exercises.js')).loadExerciseLibrary(vaultPath)).exercises,
    routines: async (ex) => (await import('./workouts.js')).loadRoutines(vaultPath, ex),
    sessions: async () => (await import('./workoutSessions.js')).loadSessions(vaultPath),
    goals: async () => (await import('./fitnessGoals.js')).getFitnessGoals(vaultPath),
    block: async () => (await import('./trainingBlocks.js')).getBlock(vaultPath),
    health: async () => (await import('./healthData.js')).loadRecentDays(28),
    nutrition: async () => (await import('./nutritionLog.js')).loadCalendarDays(60),
    todayLive: async () => {
      const { getToday, totalsOf } = await import('./foodLog.js');
      const day = await getToday();
      return (day.entries || []).length ? totalsOf(day.entries) : null;
    },
    profile: async () => (await import('./profile.js')).getProfile(vaultPath),
    recipesProfile: async () => (await (await import('./recipes.js')).loadRecipeData(vaultPath)).profile,
    records: async () => (await import('./inboxStore.js')).listRecords(),
    state: () => readProgramState(),
    tunes: async () => (await import('./progressionTunes.js')).getTunes(vaultPath),
    ...deps,
  };
  const safe = async (f, fb) => { try { return (await f()) ?? fb; } catch { return fb; } };
  const exercises = await safe(d.exercises, []);
  const { routines = [], schedule = {} } = await safe(() => d.routines(exercises), {});
  const [sessions, goals, block, health, nutrition, todayLive, profile, recipesProfile, records, state, tunes] = await Promise.all([
    safe(d.sessions, []), safe(d.goals, null), safe(d.block, null), safe(d.health, []), safe(d.nutrition, []),
    safe(d.todayLive, null), safe(d.profile, null), safe(d.recipesProfile, null), safe(d.records, []), safe(d.state, {}), safe(d.tunes, []),
  ]);
  return { today, now, exercises, routines, schedule, sessions, goals, block, health, nutrition, todayLive, profile, recipesProfile, records, state, tunes };
}

export async function programFromInputs(inp, { raw = false } = {}) {
  const { goalMuscles: goalMusclesOf } = await import('./trainOverview.js');
  const { weeklyMuscleVolume, mondayOf, detectPlateaus, prsInSession } = await import('./trainingAnalytics.js');
  const { findStaleLifts } = await import('./coachProgramReview.js');
  const { computeStanding } = await import('./bodyComp.js');
  const { resolveTargets } = await import('./goalBoard.js');
  const { today, now, goals, sessions, exercises, routines, schedule } = inp;

  const ordered = goals?.goalMuscles?.length ? goals.goalMuscles : [...goalMusclesOf(goals)];
  const thisWeek = mondayOf(now);
  let weekGroups = {};
  try { weekGroups = (weeklyMuscleVolume(sessions, exercises, { weeks: 2 }).find((w) => w.week === thisWeek) || {}).groups || {}; } catch { /* zero rings, said as such */ }
  // the plateau Train's momentum card reads: its last 40 sessions
  let plateaus = [];
  try { plateaus = detectPlateaus(sessions.slice(0, 40)); } catch { /* none */ }
  let stale = [];
  try {
    const inProgram = new Set(routines.flatMap((r) => (r.exercises || []).map((e) => e.exerciseId)));
    stale = findStaleLifts(sessions, exercises, { now, inProgram, tunes: new Map((inp.tunes || []).map((t) => [t.exerciseId, t])) });
  } catch { /* no proposal, the row becomes a conversation */ }
  // the newest best in the last three weeks
  let prs = null;
  try {
    const cut = addDays(today, -21);
    for (const s of sessions) {
      if (!s?.date || s.date < cut) break;
      const p = prsInSession(sessions, s).find((x) => x.kind === 'weight' && x.reps) || prsInSession(sessions, s).find((x) => x.weight && x.reps);
      if (p) { prs = { name: p.name, date: s.date, weight: p.kind === 'weight' ? p.value : p.weight, reps: p.reps }; break; }
    }
  } catch { /* none */ }
  let standing = null;
  try { standing = computeStanding({ intake: inp.profile?.intake || null, goals, health: inp.health, sessions, today }); } catch { /* unknown phase */ }
  const targets = resolveTargets(goals, inp.recipesProfile);
  const out = composeAll({
    today, goals, goalMuscles: ordered, block: inp.block, routines, schedule, sessions,
    health: inp.health, nutrition: inp.nutrition, todayLive: inp.todayLive,
    proteinTarget: targets.protein.value, kcalTarget: targets.kcal.value,
    weekGroups, plateaus, stale, prs,
    standingPhase: standing?.phase || null, weightRate: standing?.weight?.perWeekKg ?? null,
    decided: inp.state?.decided || {}, records: inp.records, baseline: inp.state?.baseline || null,
  });
  return raw ? out : out.program;
}

export async function buildTrainProgram(vaultPath, { now = new Date(), persist = true, deps = {} } = {}) {
  const inp = await loadProgramInputs(vaultPath, { now, deps });
  const program = await programFromInputs(inp);
  if (persist && !inp.state?.baseline?.goalKey) {
    const key = goalKeyOf(inp.goals, program.phase?.key || null);
    await writeProgramState({ baseline: { goalKey: key, at: inp.today } }).catch(() => {});
  }
  return program;
}

/* -------------------------------------------------------------- the rails -- */

/**
 * His tick or cross on a finding. The server recomputes the page and files
 * the finding IT computed under that key (a client cannot send a payload).
 * Yes: each change filed and approved on the inbox rails (receipt + Undo).
 * No: a goal-past cross files its removal; any other cross is a declined
 * card with the reason, so Coach knows it was turned down.
 */
export async function decideFinding(vaultPath, { key, yes }, deps = {}) {
  const now = deps.now || new Date();
  const inp = await loadProgramInputs(vaultPath, { now, deps: deps.inputs || {} });
  const { findings: full } = await programFromInputs(inp, { raw: true });
  const f = full.find((x) => x.key === key);
  if (!f) throw new Error('that finding is no longer on the page');
  const store = deps.store || await import('./inboxStore.js');
  const inbox = deps.inbox || await import('./inbox.js');
  const { randomUUID } = await import('node:crypto');
  const changes = yes ? f.proposal : f.decline;
  const filed = [];
  if (changes?.length) {
    for (const c of changes) {
      if (c.kind === 'research') {
        const startResearch = deps.startResearch || (await import('./researcher.js')).startResearch;
        const rec = await startResearch(vaultPath, c.question, { context: c.context });
        filed.push({ id: rec.id, title: c.title, research: true });
        continue;
      }
      const record = await store.createRecord({
        id: randomUUID().slice(0, 8),
        key: `program:${f.key}`,
        text: c.title,
        source: 'coach',
        mode: 'review-all',
        status: 'pending',
        createdAt: now.toISOString(),
        programFinding: f.key,
        decision: { route: c.route, confidence: 'high', title: c.title, reason: [f.bold, f.rest].filter(Boolean).join(' '), payload: c.payload },
      });
      const done = await inbox.approveRecord(vaultPath, record.id);
      filed.push({ id: record.id, title: c.title, destination: done?.destination || null });
    }
  } else if (!yes && f.proposal?.length) {
    // a declined change rides the record with its reason (adviceContext reads it)
    for (const c of f.proposal.filter((x) => x.route)) {
      const record = await store.createRecord({
        id: randomUUID().slice(0, 8), key: `program:${f.key}`, text: c.title, source: 'coach', mode: 'review-all', status: 'pending',
        createdAt: now.toISOString(), programFinding: f.key,
        decision: { route: c.route, confidence: 'high', title: c.title, reason: [f.bold, f.rest].filter(Boolean).join(' '), payload: c.payload },
      });
      await inbox.discardRecord(record.id, 'Declined on Your program');
    }
  }
  const state = await readProgramState();
  const decided = { ...(state.decided || {}), [f.key]: { yes: !!yes, at: now.toISOString(), recordIds: filed.filter((x) => !x.research).map((x) => x.id) } };
  await writeProgramState({ decided });
  return { key: f.key, yes: !!yes, filed };
}

/* ---------------------------------------------------------- Coach's prompt -- */

// THE SAME FACTS, AS TEXT, for Coach's prompt (coachTurn.js hands it in beside
// the block and the goals), so his chat answers reason from what the page
// shows. Pure.
export function programText(p) {
  if (!p) return null;
  const lines = ['YOUR PROGRAM PAGE (code-computed; the same facts his Train page "Your program" shows him):'];
  lines.push(`- Goal: ${p.goal.line || 'none set'}${p.goal.muscles.length ? `; goal muscles: ${p.goal.muscles.join(', ')}` : ''}.`);
  lines.push(`- Phase: ${p.phase ? p.phase.words : 'unknown'}.`);
  lines.push(p.block ? `- Block: ${p.block.phase}, planned ${p.block.plannedWeeks} weeks from ${p.block.startedAt}. ${p.block.line}` : '- Block: none set.');
  lines.push(`- Rotation (${p.rotation.length}, in his order): ${p.rotation.map((r) => `${r.n} ${r.name} (${r.daysShort.length ? r.daysShort.join(', ') : 'no weekday'}, ${plural(r.lifts, 'lift')})`).join('; ') || 'none'}.`);
  lines.push(`- Days: ${p.days.line}`);
  const st = p.steps;
  lines.push(st.target ? `- Steps: target ${st.targetWords}; ${st.big ? `met ${st.big.value} ${st.big.of}` : st.absent}${st.missedTwice ? '; missed the rule two full weeks running' : ''}.` : `- Steps: ${st.absent}`);
  const pr = p.protein;
  lines.push(pr.target ? `- Protein: ${fmt(pr.target)} g a day; ${pr.gap ? pr.line : `met ${pr.met} of the last ${pr.tracked} days`}` : `- Protein: ${pr.absent}`);
  lines.push(p.sets.muscles.length ? `- Sets this week: ${p.sets.muscles.map((m) => `${m.muscle} ${m.sets} of ${m.range[0]}-${m.range[1]}`).join(', ')}.` : `- Sets: ${p.sets.absent}`);
  if (p.overdue.length) lines.push(`- Goals past their date: ${p.overdue.map((t) => `${t.metric} (by ${t.by})`).join(', ')}.`);
  if (p.working.length) lines.push(`- Working: ${p.working.map((w) => `${w.bold} ${w.rest}`).join(' ')}`);
  if (p.advice.lines.length) lines.push(`- Keyed to his phase (${p.advice.phaseWords}): ${p.advice.lines.join(' ')}`);
  lines.push(p.findings.length
    ? `- Findings code put to him on the page (he answers each with a tick or a cross): ${p.findings.map((f) => `${f.bold} ${f.rest || ''}`.trim()).join(' | ')}`
    : '- No findings are open on the page.');
  lines.push('Coach toward his CURRENT goal and phase: when the phase is fat loss or recomposition, tie training to steps, protein and calories together; when it is a lean bulk, to progressing sets inside range and the surplus. Use these figures; never invent others.');
  return lines.join('\n');
}

export async function programContext(vaultPath) {
  try { return programText(await buildTrainProgram(vaultPath, { persist: false })); } catch { return null; }
}
