import { recurringSignal } from './sessionNotes.js';
import { isFresh, datedLabel, FRESH_DAYS } from './freshness.js';
import { latestDeclines, respectNo } from './respectTheNo.js';
import { mondayIso } from './cadence.js';
import { atlasFor } from './data/exerciseAtlas.js';
import { patternFor } from '../../src/exerciseMotion.js';
import { formatSets, PRIMARY_RULES } from './muscleSecondary.js';
import { VOLUME_RANGE, rangeFor } from '../../src/muscleTaxonomy.js';
import { laneEnabled } from './modelPrefs.js';
import { rpeTrend } from './trainingAnalytics.js';
// THE COACH'S PROGRAM REVIEW — the things a real coach notices between
// sessions and raises unprompted.
//
// His 21-Aug ask: Coach should be expert enough to (a) catch a mis-classified
// exercise and fix it, and (b) look across days and weeks and say "swap this
// for that, it will move you further" — then keep asking until he answers.
//
// Doctrine: every finding below is DETECTED BY CODE from his real history.
// The model gets to phrase the coaching, never to decide there is a problem,
// and never to write. Each finding carries a stable key so it can be raised
// once, nudged on a schedule, and closed when he acts or argues back.

/* ------------------------- (a) mis-classified lifts ----------------------- */

// What the NAME of a lift implies about the muscle it should count toward:
// the shared suggestion engine's primary rules (src/muscleCredit.js
// PRIMARY_RULES, specific before general, so a Seated Leg Curl never reads
// as a biceps lift), one table rather than two. Since 15 Oct 2026 an
// AUDITED lift is never second-guessed by a name: the audit is the answer.
const NAME_RULES = PRIMARY_RULES.filter(([, g]) => g !== 'Full Body' && g !== 'Mobility');

// Names an expert would NOT read from the word alone. A Jefferson curl is
// spinal flexion, not a biceps curl; a sled or a carry depends entirely on
// how it is loaded. Saying nothing beats saying something wrong — Coach only
// gets to correct him when it is certain.
const NO_GUESS = /\b(jefferson|sled|carry|complex|circuit|superset|emom|amrap|flow|warm-?up)\b/i;

// A curl is a curl. Exported so the test can hold the expert's line.
export function expectedGroupFromName(name) {
  const n = String(name || '');
  if (!n.trim() || NO_GUESS.test(n)) return null;
  for (const [re, group] of NAME_RULES) if (re.test(n)) return group;
  return null;
}

// Exercises whose assigned group contradicts what the name plainly says.
// A miss here is silent and expensive: every set logged against it lands on
// the wrong muscle in his weekly volume, so the bars lie and the Coach
// reasons from the lie.
export function findMappingSuspects(exercises = []) {
  const out = [];
  for (const e of exercises) {
    // the audit (or his own approved mapping) is the answer; a name is not
    if (e.audit === 'audited' || e.audit === 'approved') continue;
    const expected = expectedGroupFromName(e.name);
    if (!expected) continue;
    const actual = e.muscleGroup || 'Other';
    if (actual === expected) continue;
    // A compound can legitimately be filed under either head — a bench press
    // counted as Chest or Triceps is a choice, not an error. Only call it
    // when the two are not plausible partners.
    if (PLAUSIBLE_PAIRS.some((p) => p.includes(actual) && p.includes(expected))) continue;
    out.push({
      kind: 'mapping',
      key: `mapping:${e.id}:${expected}`,
      exerciseId: e.id,
      name: e.name,
      actual,
      expected,
      line: `“${e.name}” is filed under ${actual}, but it trains ${expected} — every set you log on it is landing on the wrong muscle in your weekly volume.`,
      fix: { action: 'remap', exerciseId: e.id, muscleGroup: expected },
    });
  }
  return out;
}
// Pairs a coach would accept either way round on a compound lift.
const DELTS = ['Front Delts', 'Side Delts', 'Rear Delts'];
const PLAUSIBLE_PAIRS = [
  ['Chest', 'Triceps'], ['Chest', 'Front Delts'], ['Front Delts', 'Triceps'],
  ['Lats', 'Upper Back'], ['Lats', 'Biceps'], ['Upper Back', 'Biceps'], ['Upper Back', 'Rear Delts'],
  ['Upper Back', 'Traps'], ['Biceps', 'Forearms'], DELTS,
  ['Quads', 'Glutes'], ['Hamstrings', 'Glutes'], ['Quads', 'Adductors'], ['Glutes', 'Abductors'],
  // a deadlift is legitimately filed under any of its prime movers
  ['Lower Back', 'Hamstrings'], ['Lower Back', 'Glutes'], ['Glutes', 'Hamstrings'],
  ['Quads', 'Hamstrings'], ['Calves', 'Quads'],
  ['Full Body', 'Lats'], ['Full Body', 'Quads'], ['Full Body', 'Chest'], ['Full Body', 'Glutes'],
];

/* ---------------------- (b) a lift that has stopped paying ---------------- */

const bestSet = (sets = []) => {
  let best = 0;
  for (const s of sets) {
    if (s.setType === 'warmup') continue;
    const w = Number(s.weight) || 0;
    const r = Number(s.reps) || 0;
    if (!r) continue;
    const e1 = w > 0 ? w * (1 + r / 30) : r; // bodyweight ranks on reps
    if (e1 > best) best = e1;
  }
  return best;
};

// A lift is STALE when its best set has not improved across its last N
// outings spanning at least `minDays`. That is the moment a coach changes
// the stimulus rather than repeating it — and the swap should hit the SAME
// muscle, which is why the candidate list is filtered by group.
// CLIENT-FILE-AWARE ALTERNATIVES. His What Works page names lifts under
// "Avoid / does not land" ("Cable Lateral Raise (behind back) form breaks
// down on the left…"); a candidate swap named there sinks to the bottom with
// the reason attached rather than being offered as the fix. Exact,
// case-insensitive name match on purpose — fuzzy matching waits for a real
// replay showing aversions slipping through. Pure, exported for the test.
export function demoteAverted(alternatives, avoidText) {
  const text = String(avoidText || '');
  if (!text.trim() || !alternatives?.length) return { ordered: alternatives || [], skipped: [] };
  const section = (text.match(/##\s*Avoid[^\n]*\n([\s\S]*?)(?=\n##\s|$)/i) || [])[1] || '';
  const lower = section.toLowerCase();
  if (!lower.trim()) return { ordered: alternatives, skipped: [] };
  const skipped = [];
  const kept = [];
  for (const a of alternatives) {
    const name = String(a.name || '').toLowerCase();
    if (name.length >= 4 && lower.includes(name)) {
      const line = section.split('\n').find((l) => l.toLowerCase().includes(name)) || '';
      skipped.push({ ...a, reason: line.replace(/^\s*-\s*(\d{4}-\d{2}-\d{2}\s*—\s*)?/, '').trim().slice(0, 140) });
    } else kept.push(a);
  }
  return { ordered: [...kept, ...skipped], skipped };
}
const skipNote = (skipped) => (skipped.length ? ` (skipping ${skipped.map((s) => s.name).join(', ')} — your file says: "${skipped[0].reason}")` : '');

// WHAT A LIFT TRAINS AND WITH WHAT (25 Sep 2026): the curated atlas, or
// Coach's research for a lift the atlas does not know (exerciseResearch.js).
export const anatomyOf = (ex) => (ex ? atlasFor(ex.id)?.primary || ex.research?.primary || null : null);
export const equipmentOf = (ex) => (ex ? atlasFor(ex.id)?.equipment || ex.research?.equipment || null : null);

// AN HONEST REPLACEMENT (25 Sep 2026). The alternative used to be "the first
// lift filed under the same group that he has not done lately", which on his
// real data offered Deadlift for a Lying T-Bar Row and a Pull-Up (a row
// trains the lats and mid-back; a deadlift, the lower back and hips) and
// Barbell Curl for every biceps lift; he declined six of ten such cards. A
// replacement now has to train what the lift trains (a shared prime mover),
// must move the same way (a row for a row, a fly for a fly: exerciseMotion's
// pattern, the one the 3D figure animates), must not already be in his
// program (that is not a new stimulus), must not be one he has turned down
// as a replacement, and a different resistance profile (other equipment)
// ranks first. None honest, no suggestion.
export function rankAlternatives(current, exercises = [], { recent = new Set(), inProgram = null, declined = new Set(), avoidText = '' } = {}) {
  const group = current?.muscleGroup || 'Other';
  if (!current || group === 'Other' || group === 'Mobility') return { ordered: [], skipped: [] };
  const mine = anatomyOf(current) || [];
  const eq = equipmentOf(current);
  const shape = patternFor(current.name, mine);
  const pool = exercises.filter((e) => e.id !== current.id && (e.muscleGroup || 'Other') === group
    && !(inProgram && inProgram.has(e.id)) && !declined.has(e.id)
    && (!mine.length || (anatomyOf(e) || []).some((m) => mine.includes(m)))
    && (!shape || patternFor(e.name, anatomyOf(e) || []) === shape));
  const overlap = (e) => (anatomyOf(e) || []).filter((m) => mine.includes(m)).length;
  const ranked = pool.sort((a, b) => Number(equipmentOf(a) === eq) - Number(equipmentOf(b) === eq)
    || Number(recent.has(a.id)) - Number(recent.has(b.id))
    || overlap(b) - overlap(a)
    || String(a.name).localeCompare(String(b.name)));
  return demoteAverted(ranked.slice(0, 4), avoidText);
}

// THE SAME LIFT, A NEW STIMULUS: the variation offered before a swap. His
// research's tempo or pause variation when there is one, else the plainest
// honest change there is.
export function variationFor(ex) {
  const vs = ex?.research?.variations || [];
  const v = vs.find((x) => /tempo|lower|eccentric|pause|second|\bsec\b/i.test(`${x.name} ${x.how}`)) || vs[0] || null;
  if (v) return { name: v.name, how: v.how, focus: `${v.name}: ${v.how}`.slice(0, 120) };
  return { name: '3-second lowering', how: 'lower every rep for a slow count of three, same weight', focus: '3s lowering, same weight — own the rep before the load' };
}

// A FLAT LIFT ON A CUT IS EXPECTED (round two, 7 Nov 2026). In a deficit the
// body is not asked to add load, holding it is the win, and a stall card there
// would "fix" a lift that is behaving. So on a cut (his intake goal is lose) a
// flat run raises no exercise-change card. The safety valve is effort: when his
// RPE is climbing at the same load the body is paying for it, and the detectors
// run as usual. `cutting` is "on a cut AND effort is not climbing"; the caller
// (reviewProgram) decides it from his intake and rpeTrend.
export function cuttingHoldsStill(intakeGoal, sessions = []) {
  if (intakeGoal !== 'lose') return false;
  return !rpeTrend(sessions).drift?.rising;
}

export function findStaleLifts(sessions = [], exercises = [], { minSessions = 4, minDays = 28, minHistoryDays = 42, now = new Date(), avoidText = '', inProgram = null, declined = new Set(), tunes = new Map(), declinedVariation = new Set(), inSessionFocus = new Set(), cutting = false } = {}) {
  if (cutting) return [];
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const history = new Map();
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      if (ex.anomaly) continue; // an off day is not evidence
      const best = bestSet(ex.sets);
      if (!best) continue;
      const arr = history.get(ex.exerciseId) || [];
      arr.push({ date: s.date, best, name: ex.name });
      history.set(ex.exerciseId, arr);
    }
  }
  // what he has trained lately, so a "fresh" suggestion really is fresh
  const recent = new Set();
  const recentCut = new Date(now.getTime() - 42 * 86_400_000).toISOString().slice(0, 10);
  for (const s of sessions) {
    if (s.date < recentCut) continue;
    for (const ex of s.exercises || []) recent.add(ex.exerciseId);
  }

  const out = [];
  const days = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86_400_000);
  for (const [exerciseId, arr] of history) {
    const dated = arr.sort((a, b) => a.date.localeCompare(b.date));
    if (dated.length < minSessions) continue;
    // a lift he has not trained in four weeks says nothing about today
    // (13 Nov 2026, "my gym performance from an exercise multiple weeks ago")
    if (!isFresh('lift-evidence', dated[dated.length - 1].date, now)) continue;
    // RESTRAINT (his words, 25 Sep: "I don't want it to over indulge or over
    // decide if unnecessary"): three flat weeks is ordinary noise, and a lift
    // he only started last month has not been done "too long". Four weeks
    // flat, on a lift with six weeks behind it, still in his program.
    if (inProgram && !inProgram.has(exerciseId)) continue;
    if (days(dated[0].date, dated[dated.length - 1].date) < minHistoryDays) continue;
    // THE FLAT RUN: back from the latest outing for as long as nothing since
    // has beaten that session by more than 2%. How long that run lasts is how
    // long the lift has been flat, whether he trains it weekly or monthly
    // (four outings of a weekly lift only span three weeks).
    let start = dated.length - 1;
    let peakSince = dated[start].best;
    while (start > 0 && Math.max(peakSince, dated[start - 1].best) <= dated[start - 1].best * 1.02) {
      peakSince = Math.max(peakSince, dated[start - 1].best);
      start -= 1;
    }
    const window = dated.slice(start);
    const spanDays = days(window[0].date, window[window.length - 1].date);
    if (spanDays < minDays || window.length < minSessions) continue; // still climbing, or not flat long enough

    const current = byId.get(exerciseId) || { id: exerciseId, name: window[0].name, muscleGroup: 'Other' };
    const group = current.muscleGroup || 'Other';
    const weeks = Math.round(spanDays / 7);
    // THE SAME LIFT FIRST: a tempo or a pause before a swap, unless one has
    // been his standing focus for four weeks already, or he said no to it
    const tune = tunes.get(exerciseId);
    // a new stimulus counts as tried when it has been his standing focus for
    // four weeks, or when the session engine has been prescribing one (a
    // 'quality' step: tempo, control) and the lift is still flat at 8 weeks
    const tried = !!(tune?.focus && tune.updated && days(tune.updated, now.toISOString().slice(0, 10)) >= 28)
      || (inSessionFocus.has(exerciseId) && weeks >= 8);
    // already being given a new stimulus in-session: let it work, say nothing
    if (!tried && inSessionFocus.has(exerciseId)) continue;
    if (!tried && !declinedVariation.has(exerciseId) && group !== 'Mobility') {
      const v = variationFor(current);
      out.push({
        kind: 'stale',
        key: `stale:${exerciseId}:${window[window.length - 1].date}`,
        exerciseId, name: window[0].name, group, weeks, variation: v,
        line: `${window[0].name} has been flat for ${weeks} weeks across ${window.length} sessions. Before swapping it out, change the stimulus on the same lift: ${v.name.toLowerCase()} (${v.how}). A new tempo or a pause is how a stalled lift usually starts moving again.`,
        fix: { action: 'tune', exerciseId, exerciseName: window[0].name, focus: v.focus },
      });
      continue;
    }
    const ranked = rankAlternatives(current, exercises, { recent, inProgram, declined, avoidText });
    const alternatives = ranked.ordered.slice(0, 3);
    if (!alternatives.length || ranked.skipped.includes(alternatives[0])) continue; // nothing honest to offer instead
    const because = !tried ? ' You passed on changing the tempo,'
      : tune?.focus ? ` ${tune.focus.split(/[:,—]/)[0].trim()} has been your focus on it since ${tune.updated} and it has not moved,`
        : ' Tempo and control work in your sessions has not moved it either,';
    out.push({
      kind: 'stale',
      key: `stale:${exerciseId}:${window[window.length - 1].date}`,
      exerciseId,
      name: window[0].name,
      group,
      weeks,
      alternatives: alternatives.map((a) => ({ id: a.id, name: a.name, fresh: !recent.has(a.id) })),
      line: `${window[0].name} hasn't moved in ${weeks} weeks across ${window.length} sessions.${because} so it is time for a different stimulus: ${alternatives[0].name} trains the same ${(anatomyOf(current) || [group.toLowerCase()])[0].replace(/-/g, ' ')} with a different resistance profile, for a block.${skipNote(ranked.skipped)}`,
      fix: { action: 'swap', exerciseId, replaceWith: alternatives[0].id, group },
    });
  }
  return out;
}

/* -------------------- (c) a muscle chronically short ---------------------- */

// " (last week 6 direct + 6 indirect at ½)": how the newest week's total was
// made, said only when part of it came from lifts that also train the muscle
function lastWeekMade(week, muscle) {
  const i = week?.indirect?.[muscle] || 0;
  if (!i) return '';
  return ` (latest week ${formatSets(week.direct?.[muscle] || 0)} direct + ${formatSets(i)} indirect at ½)`;
}

// Under its target for several weeks running is a PROGRAMMING problem, not a
// bad week — and it is the kind of thing that only shows up when someone
// looks across weeks, which is exactly what he asked Coach to do.
//
// TOTALS, on purpose (15 Oct 2026): `groups` is direct sets + ½ for each set
// of a lift that also trains the muscle, the weekly load he asked to be
// measured against his targets. The target is the low end of THE GROWTH
// RANGE (VOLUME_RANGE, 10; or the range his goal sets that muscle), the same
// number the Train bars and the weekly sets sheet draw against, so the card
// and this finding read one number. A `target` passed in overrides both.
export function findChronicUnderVolume(weeklyVolume = [], { goalMuscles = [], target = null, ranges = null, weeks = 3 } = {}) {
  const out = [];
  const recent = weeklyVolume.slice(0, weeks);
  if (recent.length < weeks) return out;
  for (const muscle of goalMuscles) {
    const target_ = target ?? rangeFor(muscle, ranges)[0];
    const counts = recent.map((w) => (w.groups || {})[muscle] || 0);
    if (counts.some((c) => c >= target_)) continue;
    const avg = Math.round((counts.reduce((a, b) => a + b, 0) / counts.length) * 10) / 10;
    out.push({
      kind: 'under-volume',
      key: `under:${muscle}:${recent[0].week}`,
      muscle,
      avg,
      target: target_,
      weeks: recent.length,
      line: `${muscle} has been under target ${recent.length} weeks running — averaging ${avg} hard sets against ${target_}${lastWeekMade(recent[0], muscle)}. That is the gap between training it and growing it.`,
      fix: { action: 'add-sets', muscle, target: target_ },
    });
  }
  return out;
}

/* ------------------- (d) IS IT ENOUGH, OR TOO MUCH? ----------------------- */
//
// His ask: Coach should judge whether a session is "enough" or "too much" —
// too many exercises, movements that aren't paying their way, and lifts he
// has simply been doing too long. Three detectors, all held to the same bar
// as everything above: CODE finds the problem in his real history, the model
// only phrases it. Every threshold here is deliberately conservative, because
// a coach who calls a good session bloated once is never believed again.
//
// A note on the numbers: these are the widely-taught natural-lifter
// landmarks, not precision science, so each detector requires the pattern to
// PERSIST (multiple weeks, multiple sessions) before it says anything. A
// single big day is training, not a programming error.

// Above this many hard sets in a week, added volume is generally not buying
// growth for a natural lifter — it is buying fatigue. It is the top of THE
// GROWTH RANGE (VOLUME_RANGE, 20, his decision 16 Oct 2026; it was 22), so
// "past the range" on his sheet and this finding are the same line; a muscle
// his goal gives its own range is held to that range's top instead.
export const JUNK_VOLUME_CEILING = VOLUME_RANGE[1];
// A session past this many exercises tends to mean the last ones are done
// tired, fast and half-loaded. His Push day sits at 10, which is exactly the
// conversation he wants Coach to start.
export const SESSION_EXERCISE_CEILING = 9;
// How long a lift can stay in the program before a coach would rotate it for
// variation — even if it is still creeping upward.
export const TENURE_WEEKS = 16;

// TOO MUCH: a muscle carrying junk volume for consecutive weeks. The mirror
// image of findChronicUnderVolume, and it reads the same weeklyVolume input
// so the two can never disagree about what a week contained. TOTALS too: the
// ceiling is about the load a muscle carries, and fractional counting is how
// the volume literature it comes from counts that load (Pelland et al. 2024).
export function findJunkVolume(weeklyVolume = [], { ceiling = null, ranges = null, weeks = 2 } = {}) {
  const out = [];
  const recent = weeklyVolume.slice(0, weeks);
  if (recent.length < weeks) return out;
  const muscles = new Set(recent.flatMap((w) => Object.keys(w.groups || {})));
  for (const muscle of muscles) {
    const top = ceiling ?? rangeFor(muscle, ranges)[1];
    const counts = recent.map((w) => (w.groups || {})[muscle] || 0);
    // must be PAST the range EVERY week: 20 is still in it
    if (counts.some((c) => c <= top)) continue;
    const avg = Math.round((counts.reduce((a, b) => a + b, 0) / counts.length) * 10) / 10;
    out.push({
      kind: 'junk-volume',
      key: `junk:${muscle}:${recent[0].week}`,
      muscle,
      avg,
      ceiling: top,
      weeks: recent.length,
      line: `${muscle} has run at ${avg} hard sets a week for ${recent.length} weeks${lastWeekMade(recent[0], muscle)} — past the point where more sets buy more growth. Those last few sets are costing you recovery you could spend elsewhere. Worth trimming the least productive movement.`,
      // no one-tap fix: WHICH set to cut is his call, and a coach who
      // silently deletes work is not one you keep
      fix: null,
    });
  }
  return out;
}

// TOO MANY EXERCISES: not "this session ran long" — measured against what he
// ACTUALLY finishes. Checked on his real history first, and the generic
// session-length ceiling was the wrong frame entirely: his sessions log 3-6
// exercises, because he already splits a big routine across days. The real
// signal was sitting in the same data — routines DEFINING 9-10 exercises
// that he completes about half of, generating 12 makeup sessions in six
// weeks. A plan you can never finish isn't an ambitious plan, it's a plan
// that hands you a backlog, and that is exactly the "too many exercises than
// what is needed" he asked Coach to notice.
// ONE MOVEMENT, HOWEVER IT WAS LOGGED. His library holds "Pull-Up", "Pull-Ups"
// and "Weighted Pull-Up" as three ids, and he logs whichever he picks that
// day; counted by id, the pull he does most weeks read as "reached 1 of 6"
// and a card offered to cut Weighted Pull-Up from Pull. The load modifier,
// a bracketed note and a plural are not a different movement.
export function movementKey(name) {
  return String(name || '').toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(weighted|assisted|bodyweight|bw)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => (w.length >= 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    .join(' ');
}

export function findOversizedRoutines(sessions = [], routines = [], { minSessions = 3, ratio = 0.7, minDefined = 6, now = new Date(), justAdded = new Set() } = {}) {
  const out = [];
  const cut = new Date(now.getTime() - 42 * 86_400_000).toISOString().slice(0, 10);
  const workedCount = (s) => (s.exercises || []).filter((ex) => (ex.sets || []).some((x) => x.setType !== 'warmup' && ((Number(x.weight) || 0) > 0 || (Number(x.reps) || 0) > 0))).length;

  for (const routine of routines) {
    const defined = (routine.exercises || []).length;
    if (defined < minDefined) continue;
    const mine = sessions.filter((s) => s.routineId === routine.id && s.date >= cut);
    if (mine.length < minSessions) continue;
    const counts = mine.map(workedCount).filter((n) => n > 0);
    if (counts.length < minSessions) continue;
    const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
    if (avg / defined >= ratio) continue; // he finishes most of it — leave it alone

    // WHICH exercise to cut is answered by his own behaviour: the one he
    // reaches least often. Named as evidence, and offered as the one tap.
    // REACHED MEANS REACHED THAT WEEK, make-up included (25 Sep 2026). A
    // make-up logs as routineId "carryover" named "<routine> — makeup", and
    // this count read only the main session, so Barbell Bench Press, which he
    // did in the 5 and 13 Sep make-ups and on the 18th, was "the one you reach
    // least (1 of 6)" and a card offered to drop it from Upper Body.
    const weekOf = (d) => mondayIso(d);
    const makeupName = `${routine.name} — makeup`.toLowerCase();
    const weeks = new Map(mine.map((s) => [weekOf(s.date), new Set()]));
    const doneIn = (s) => (s.exercises || []).filter((ex) => (ex.sets || []).some((x) => x.setType !== 'warmup' && ((Number(x.weight) || 0) > 0 || (Number(x.reps) || 0) > 0)));
    // an exercise counts as reached under its id AND its movement (see movementKey)
    const mark = (set, ex) => { set.add(ex.exerciseId); if (ex.name) set.add(`~${movementKey(ex.name)}`); };
    for (const s of mine) for (const ex of doneIn(s)) mark(weeks.get(weekOf(s.date)), ex);
    for (const s of sessions) {
      if (s.routineId !== 'carryover' || String(s.routineName || '').trim().toLowerCase() !== makeupName) continue;
      const wk = weeks.get(weekOf(s.date));
      if (wk) for (const ex of doneIn(s)) mark(wk, ex);
    }
    const reachedIn = (e) => [...weeks.values()].filter((w) => w.has(e.exerciseId) || (e.name && w.has(`~${movementKey(e.name)}`))).length;
    // An exercise Coach itself added days ago has not had a CHANCE to be
    // reached — proposing he cut it is the "change for the sake of it" he
    // called out, and it happened for real: the review offered to drop
    // Weighted Pull-Up half an hour after Coach put it there.
    // So is an exercise that ARRIVED here: no sets in this routine all window,
    // but sets in another one. His rope extension, moved from Upper Body onto
    // Push on 25 Sep, was "never touched" on Push that same afternoon.
    const loggedAnywhere = new Set();
    for (const s of sessions) {
      if (s.date < cut) continue;
      for (const ex of doneIn(s)) { loggedAnywhere.add(ex.exerciseId); if (ex.name) loggedAnywhere.add(`~${movementKey(ex.name)}`); }
    }
    const arrived = (e) => loggedAnywhere.has(e.exerciseId) || (e.name && loggedAnywhere.has(`~${movementKey(e.name)}`));
    const leastDone = (routine.exercises || [])
      .filter((e) => !justAdded.has(`${routine.id}:${e.exerciseId}`))
      .map((e) => ({ e, n: reachedIn(e) }))
      .filter((x) => x.n > 0 || !arrived(x.e))
      .sort((a, b) => a.n - b.n)[0];

    out.push({
      kind: 'routine-oversized',
      key: `oversized:${routine.id}:${mine[0].date}`,
      routineId: routine.id,
      routineName: routine.name,
      defined,
      avg: Math.round(avg * 10) / 10,
      sessions: counts.length,
      line: `${routine.name} lists ${defined} exercises but you finish about ${Math.round(avg * 10) / 10} of them across your last ${counts.length} — the rest keeps rolling into makeup sessions. That's a plan bigger than the session you actually train, and the tail end is the part that never gets your best work.${leastDone && leastDone.n === 0 ? ` ${leastDone.e.name} hasn't been touched once, make-ups included.` : leastDone ? ` ${leastDone.e.name} is the one you reach least (done in ${leastDone.n} of those ${weeks.size} weeks, make-ups included).` : ''} Trimming it to what you genuinely do would make every session count.`,
      // one tap cuts the movement his own history says he never reaches;
      // anything more surgical is a conversation, which DISCUSS IT opens
      fix: leastDone ? { action: 'drop', routineId: routine.id, exerciseId: leastDone.e.exerciseId } : null,
    });
  }
  return out.sort((a, b) => (a.avg / a.defined) - (b.avg / b.defined));
}

// LEAST PRODUCTIVE MOVEMENT: within one routine, when a muscle is getting
// several movements AND at least one of them has gone nowhere while its
// stablemates climbed, that one is the honest candidate to cut or change.
// This is the "not as effective as the others" judgement he asked for, made
// by comparison against his OWN lifts rather than an opinion about exercises.
export function findLowValueExercises(sessions = [], exercises = [], routines = [], { minMovements = 3, minSessions = 3 } = {}) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const trend = new Map(); // exerciseId -> gain ratio across its history
  const hist = new Map();
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      if (ex.anomaly) continue;
      const best = bestSet(ex.sets);
      if (!best) continue;
      const arr = hist.get(ex.exerciseId) || [];
      arr.push({ date: s.date, best, name: ex.name });
      hist.set(ex.exerciseId, arr);
    }
  }
  for (const [id, arr] of hist) {
    if (arr.length < minSessions) continue;
    const d = arr.sort((a, b) => a.date.localeCompare(b.date));
    trend.set(id, { gain: d[d.length - 1].best / (d[0].best || 1), n: d.length, name: d[0].name });
  }

  const out = [];
  for (const routine of routines) {
    const groups = new Map();
    for (const e of routine.exercises || []) {
      const g = byId.get(e.exerciseId)?.muscleGroup || e.muscleGroup || 'Other';
      if (g === 'Other' || g === 'Mobility') continue;
      groups.set(g, [...(groups.get(g) || []), e]);
    }
    for (const [group, entries] of groups) {
      if (entries.length < minMovements) continue;
      const scored = entries.map((e) => ({ e, t: trend.get(e.exerciseId) })).filter((x) => x.t);
      if (scored.length < minMovements) continue; // not enough history to judge fairly
      scored.sort((a, b) => a.t.gain - b.t.gain);
      const worst = scored[0];
      const best = scored[scored.length - 1];
      // only speak when the gap is REAL: the worst went nowhere while another
      // in the same group genuinely moved
      if (worst.t.gain > 1.01) continue;
      if (best.t.gain < 1.05) continue;
      const worstPct = Math.round((worst.t.gain - 1) * 100);
      const bestPct = Math.round((best.t.gain - 1) * 100);
      out.push({
        kind: 'low-value',
        key: `lowvalue:${routine.id}:${worst.e.exerciseId}`,
        routineId: routine.id,
        routineName: routine.name,
        exerciseId: worst.e.exerciseId,
        name: worst.t.name,
        group,
        // the same figures the line quotes — exposed so the card can draw
        // them instead of a second, independently-derived version
        worstPct,
        bestPct,
        bestName: best.t.name,
        line: `You're running ${entries.length} ${group.toLowerCase()} movements in ${routine.name}, and ${worst.t.name} is the one not paying for its place — ${worstPct <= 0 ? 'flat' : `up only ${worstPct}%`} across ${worst.t.n} sessions while ${best.t.name} went up ${bestPct}%. Cutting it or changing it would buy back time and recovery without costing you ${group.toLowerCase()}.`,
        fix: { action: 'drop', routineId: routine.id, exerciseId: worst.e.exerciseId },
      });
    }
  }
  return out;
}

// TOO LONG ON THE SAME THING: distinct from `stale`, which is about a lift
// that stopped progressing. This is the variation argument — he has been
// doing it for months, and a block on something else is worth taking even
// while it still creeps.
export function findLongTenure(sessions = [], exercises = [], { weeks = TENURE_WEEKS, minSessions = 10, now = new Date(), avoidText = '', inProgram = null, declined = new Set(), slowing = 0.03, cutting = false } = {}) {
  if (cutting) return []; // slowing on a cut is expected (see cuttingHoldsStill)
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const hist = new Map();
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      const arr = hist.get(ex.exerciseId) || [];
      arr.push({ date: s.date, name: ex.name, best: ex.anomaly ? null : bestSet(ex.sets) });
      hist.set(ex.exerciseId, arr);
    }
  }
  const recentIds = new Set();
  const recentCutT = new Date(now.getTime() - 42 * 86_400_000).toISOString().slice(0, 10);
  for (const s of sessions) if (s.date >= recentCutT) for (const ex of s.exercises || []) recentIds.add(ex.exerciseId);
  const recentCut = new Date(now.getTime() - 21 * 86_400_000).toISOString().slice(0, 10);
  const out = [];
  for (const [id, arr] of hist) {
    if (arr.length < minSessions) continue;
    const d = arr.sort((a, b) => a.date.localeCompare(b.date));
    // it has to still be IN the program — a lift he already dropped is history
    if (d[d.length - 1].date < recentCut) continue;
    const spanWeeks = Math.round((new Date(`${d[d.length - 1].date}T12:00:00`) - new Date(`${d[0].date}T12:00:00`)) / (7 * 86_400_000));
    if (spanWeeks < weeks) continue;
    const group = byId.get(id)?.muscleGroup || 'Other';
    if (group === 'Other' || group === 'Mobility') continue;
    if (inProgram && !inProgram.has(id)) continue;
    // ONLY WHEN IT WOULD HELP (his words: "if it thinks I've been completing
    // a specific exercise for too long and it would benefit to change up the
    // exercise ... so I don't stall"). Months on one lift is no reason by
    // itself: a lift still climbing is left alone. Slowing means the best of
    // the last four outings is under 3% above the best of the four before.
    const bests = d.map((x) => x.best).filter((b) => b > 0);
    if (bests.length < 8) continue;
    const recentBest = Math.max(...bests.slice(-4));
    const priorBest = Math.max(...bests.slice(-8, -4));
    const gain = priorBest > 0 ? recentBest / priorBest - 1 : 0;
    if (gain >= slowing) continue;
    const rankedT = rankAlternatives(byId.get(id), exercises, { recent: recentIds, inProgram, declined, avoidText });
    const alternatives = rankedT.ordered.filter((a) => !rankedT.skipped.includes(a)).slice(0, 2);
    if (!alternatives.length) continue; // nothing honest to rotate to: say nothing
    const pct = Math.round(gain * 1000) / 10;
    out.push({
      kind: 'tenure',
      key: `tenure:${id}:${Math.floor(spanWeeks / 4)}`, // re-raisable at most monthly
      exerciseId: id,
      name: d[0].name,
      group,
      weeks: spanWeeks,
      sessions: d.length,
      gainPct: pct,
      line: `You've been doing ${d[0].name} for ${spanWeeks} weeks straight (${d.length} sessions), and it has slowed: ${pct >= 0 ? '+' : ''}${pct}% across your last eight. A block on ${alternatives[0].name}, the same muscle from a different angle, is how you keep it from stalling.${skipNote(rankedT.skipped)}`,
      fix: { action: 'swap', exerciseId: id, replaceWith: alternatives[0].id, group },
    });
  }
  return out;
}

// THE EFFORT CEILING — the finding that explains the others.
//
// Found in his real log while fixing the progression engine: 227 working
// sets, every one carrying an RPE, and 94% of them at 9 or 10. Training
// everything at the edge is why so many lifts read "stale" at once — there
// is no headroom left to progress INTO, and recovery is spent before the
// next session. A coach would say this once, plainly, rather than issue
// fourteen identical "hold and control" notes exercise by exercise.
//
// Needs a real body of evidence (100+ sets, most carrying RPE) before it
// speaks, because on a thin log this would just be describing a hard week.
// HIS OWN WORDS, RAISED AS A FINDING.
//
// He writes "struggling to move 9.1kg without a nudge of body momentum", then
// something like it again a fortnight later. Twice is a pattern — and a
// pattern he reported HIMSELF is the highest-quality signal in the system,
// better than any number, because he was there. Until now not one detector
// read a note.
//
// This raises the FACT and quotes him; it does not prescribe. What to do
// about form breaking down under load is a coaching judgement Coach makes
// with its own evidence rules, and hard-coding a prescription here would be
// this file pretending to expertise it does not have.
//
// PAIN IS NOT RAISED HERE (13 Nov 2026, his "old data" complaint). A pain
// note used to become a 'reported-pain' card from any of the last six
// sessions, however many weeks back. Pain now has ONE asker, the pain check
// (lib/painCheck.js), which asks once whether it is still going on. Form
// notes still count, but only notes from the last `form-note` days, and the
// line names the days they are from.
export function findNoteSignals(sessions = [], exercises = [], { min = 2, within = 6, now = new Date() } = {}) {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const seen = new Set();
  const out = [];
  for (const s of sessions) {
    for (const ex of s.exercises || []) {
      const id = ex.exerciseId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const hits = recurringSignal(sessions, id, 'form-breakdown', { min, within, now, maxAgeDays: FRESH_DAYS['form-note'] });
      if (!hits?.length) continue;
      const name = byId.get(id)?.name || ex.name || id;
      const quotes = hits.slice(0, 2).map((h) => `"${h.pain || h.note}"`).join(' and ');
      const days = [...new Set(hits.map((h) => h.date))].slice(0, 3).map((d) => datedLabel(d, now, { on: false, relative: false })).filter(Boolean);
      const when = days.length > 1 ? `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}` : days[0];
      out.push({
        kind: 'reported-form',
        key: `form-breakdown:${id}:${hits[0].date}`,
        exerciseId: id,
        name,
        times: hits.length,
        dates: hits.map((h) => h.date),
        quote: hits[0].pain || hits[0].note,
        line: `You flagged your own form on ${name} ${hits.length} times${when ? `, on ${when}` : ''}: ${quotes}. A load you cannot own cleanly is not a load you are getting the benefit of, and that is the thing to fix before the number moves again.`,
        // never a one-tap change: what to do about his technique is a
        // conversation with Coach, not a silent edit to his plan
        fix: null,
      });
    }
  }
  return out;
}

export const EFFORT_CEILING_SHARE = 0.85;

export function findEffortCeiling(sessions = [], { minSets = 100, share = EFFORT_CEILING_SHARE, now = new Date() } = {}) {
  const cut = new Date(now.getTime() - 42 * 86_400_000).toISOString().slice(0, 10);
  let total = 0;
  let hard = 0;
  let rated = 0;
  for (const s of sessions) {
    if (s.date < cut) continue;
    for (const ex of s.exercises || []) {
      if (ex.anomaly) continue;
      for (const st of ex.sets || []) {
        // a drop set is taken to failure by design: counting its effort would
        // read a drop structure as a week of grinding
        if (st.setType === 'warmup' || st.setType === 'drop') continue;
        if (!((Number(st.weight) || 0) > 0 || (Number(st.reps) || 0) > 0)) continue;
        total++;
        if (st.rpe == null) continue;
        rated++;
        if (Number(st.rpe) >= 9) hard++;
      }
    }
  }
  if (total < minSets) return [];
  if (rated < total * 0.6) return []; // not enough effort data to judge honestly
  const pct = hard / rated;
  if (pct < share) return [];
  return [{
    kind: 'effort-ceiling',
    key: `effort:${Math.round(pct * 100)}:${sessions[0]?.date || ''}`,
    pct: Math.round(pct * 100),
    sets: rated,
    line: `${Math.round(pct * 100)}% of your last ${rated} working sets were RPE 9 or 10. Training every set at the edge leaves nothing to progress into — it's the most likely reason several lifts have gone flat at once. Taking the first set or two of each exercise to an honest 7-8 and saving the 9s for the last set would let the numbers start moving again.`,
    fix: null, // this is a habit to change on the floor, not a plan edit
  }];
}

/* ------------------------------ the review -------------------------------- */

// Priority: a wrong mapping first (it corrupts every other number), then a
// muscle short for weeks, then too much of one thing, then the effort habit,
// then a bloated session, then a movement not paying its way, then a lift
// that has stopped paying, then the "you've done this a long time" nudge,
// and LAST his own notes read back to him.
//
// HIS NOTES WENT LAST (31 Oct 2026). They used to rank first, and with two
// open slots the review spent 12 of its 18 cards from 15–29 Oct on "you have
// flagged your form on X twice" while his goal muscles sat short. His words:
// "it doesn't seem to be focussing on what really matters most". A note is
// still raised, but after everything about the program, at most one at a
// time, and never nudged (it is said once).
const RANK = { mapping: 0, 'under-volume': 1, 'junk-volume': 2, 'effort-ceiling': 3, 'routine-oversized': 4, 'low-value': 5, stale: 6, tenure: 7, 'reported-pain': 8, 'reported-form': 9 };
export const NOTE_KINDS = new Set(['reported-pain', 'reported-form']);

export function rankFindings(findings) {
  return [...findings].sort((a, b) => (RANK[a.kind] ?? 9) - (RANK[b.kind] ?? 9));
}

export async function reviewProgram(vaultPath, deps = {}) {
  const {
    loadSessions = async () => (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 60 }),
    loadExercises = async () => (await import('./exercises.js')).loadExerciseLibrary(vaultPath).then((r) => r.exercises),
    goals = async () => (await import('./fitnessGoals.js')).getFitnessGoals(vaultPath),
    // the same parser the volume bars use — one definition of "goal muscle"
    focusOf = async (g) => [...(await import('./trainOverview.js')).goalMuscles(g)],
    volume = async (sessions, exercises) => (await import('./trainingAnalytics.js')).weeklyMuscleVolume(sessions, exercises, { weeks: 4 }),
    // routines are needed to judge "too many exercises" and "which movement
    // isn't paying" — both are questions about the PROGRAM, not just history
    loadRoutinesFor = async (exercises) => (await import('./workouts.js')).loadRoutines(vaultPath, exercises).then((r) => r.routines),
    // his client file, unclipped — the alternatives are ranked against its Avoid section
    loadPlaybook = async () => {
      const { readFile } = await import('node:fs/promises');
      const path = await import('node:path');
      const { PLAYBOOK_REL, withoutStruck } = await import('./coachKnowledge.js');
      return withoutStruck(await readFile(path.join(vaultPath, PLAYBOOK_REL), 'utf8'));
    },
    now = new Date(),
  } = deps;
  const avoidText = await loadPlaybook().catch(() => '');

  const [sessions, exercises, g] = await Promise.all([loadSessions(), loadExercises(), goals().catch(() => null)]);
  const goalMuscles = await focusOf(g).catch(() => []);
  const weekly = await volume(sessions, exercises);
  const routines = await loadRoutinesFor(exercises).catch(() => []);
  // anything Coach placed in the plan recently is off the chopping block
  const justAdded = await (async () => {
    const cut = now.getTime() - 21 * 86_400_000;
    const out = new Set();
    try {
      const { readMarkers } = await import('./coachPlan.js');
      const markers = await readMarkers();
      for (const [k, m] of Object.entries(markers)) if (new Date(m.at || 0).getTime() > cut) out.add(k);
    } catch { /* no markers: the records below still count */ }
    // …and so is anything a Coach CARD put there: chat cards never wrote a
    // marker before 25 Sep, so the straight-bar pushdown Coach swapped into
    // Push on the 22nd read as "hasn't been touched once" three days later
    try {
      const listRecords = deps.listRecords || (await import('./inboxStore.js')).listRecords;
      for (const r of await listRecords()) {
        const p = r.decision?.payload;
        if (r.status !== 'filed' || r.decision?.route !== 'routine-edit' || !p) continue;
        if (new Date(r.filedAt || r.createdAt || 0).getTime() <= cut) continue;
        const routine = routines.find((x) => x.id === p.routineId);
        const byName = p.addName ? routine?.exercises.find((e) => String(e.name).toLowerCase() === String(p.addName).toLowerCase())?.exerciseId : null;
        // a reorder counts too: Incline Barbell Bench Press was reached late in
        // Push because it came late, and a card moved it first that morning
        const id = p.action === 'move' || p.action === 'reorder' ? p.removeExerciseId : (p.action === 'add' || p.action === 'swap') ? (p.addExerciseId || byName) : null;
        if (id) out.add(`${p.routineId}:${id}`);
      }
    } catch { /* the markers alone */ }
    return out;
  })();

  // what he has already said about exercise changes: a replacement he turned
  // down, a tempo change he turned down (60 days), and the standing tunes
  const inProgram = new Set(routines.flatMap((r) => (r.exercises || []).map((e) => e.exerciseId)));
  const declined = new Set();
  const declinedVariation = new Set();
  try {
    const listRecords = deps.listRecords || (await import('./inboxStore.js')).listRecords;
    const cut = now.getTime() - 60 * 86_400_000;
    for (const r of await listRecords()) {
      if (r.kind !== 'coach-program' || r.status !== 'discarded' || r.expired === true || new Date(r.discardedAt || r.createdAt || 0).getTime() < cut) continue;
      if (r.fix?.action === 'swap' && r.fix.replaceWith) declined.add(r.fix.replaceWith);
      if (r.fix?.action === 'tune' && r.fix.exerciseId) declinedVariation.add(r.fix.exerciseId);
    }
  } catch { /* no history: nothing declined */ }
  const tunes = await (deps.loadTunes || (async () => (await import('./progressionTunes.js')).getTunes(vaultPath)))()
    .then((list) => new Map((list || []).map((t) => [t.exerciseId, t]))).catch(() => new Map());
  // lifts the session engine is already giving a new stimulus (a 'quality'
  // step: "3s lowering, no bounce, same weight")
  const inSessionFocus = await (deps.loadProgressions || (async () => (await import('./coach.js')).computeProgressions(vaultPath, routines)))()
    .then((p) => new Set(Object.entries(p || {}).filter(([, v]) => v?.kind === 'quality').map(([k]) => k.split(':')[1])))
    .catch(() => new Set());

  // on a cut a flat lift is expected; rising effort at the same load is the exception
  const intakeGoal = await (deps.intakeGoal || (async () => (await import('./profile.js')).getProfile(vaultPath).then((p) => p?.intake?.facts?.goal || null)))().catch(() => null);
  const cutting = cuttingHoldsStill(intakeGoal, sessions);

  const findings = [
    ...findMappingSuspects(exercises),
    ...findChronicUnderVolume(weekly, { goalMuscles, ranges: g?.volumeRanges || null }),
    ...findEffortCeiling(sessions, { now }),
    ...findJunkVolume(weekly, { ranges: g?.volumeRanges || null }),
    ...findOversizedRoutines(sessions, routines, { now, justAdded }),
    ...findLowValueExercises(sessions, exercises, routines),
    ...findStaleLifts(sessions, exercises, { now, avoidText, inProgram, declined, tunes, declinedVariation, inSessionFocus, cutting }),
    ...findLongTenure(sessions, exercises, { now, avoidText, inProgram, declined, cutting }),
    // what he told Nova himself — the highest-quality signal there is
    ...findNoteSignals(sessions, exercises, { now }),
  ];
  return { findings: rankFindings(findings), counts: { sessions: sessions.length, exercises: exercises.length } };
}

/* -------------------------- raising and nudging --------------------------- */
//
// A real coach doesn't mention something once and drop it. These rails:
//   · raise a finding ONCE (keyed), never stacking duplicates;
//   · NUDGE it if he hasn't answered — at 3 days, then 7, then stop;
//   · go quiet the moment he acts on it OR argues it down (a discarded
//     finding is answered, and re-raising something he has rejected is how
//     an assistant becomes nagging rather than expert).
export const NUDGE_DAYS = [3, 7];
const MAX_OPEN = 2; // never more than two open asks at once — a list is noise
const DECLINE_COOLDOWN_DAYS = 28;

// The SUBJECT of a finding key, stable across weeks: `under:Chest:2026-08-24`
// → `under:Chest`. The seen-set blocks exact keys, but under-volume and
// junk keys embed the week, so a finding he argued down came back seven days
// later under a new key — the contract break the module's own comments
// stake its manners on. The subject is what remembers the no.
export function subjectOfKey(key) {
  const k = String(key || '');
  return k.startsWith('effort:') ? 'effort' : k.split(':').slice(0, 2).join(':');
}

// The one number each kind can honestly compare — LARGER means more reason
// to raise. Stable-keyed kinds (mapping, low-value) return null: their exact
// key already makes a no permanent, which is the right answer for them.
export function findingMetric(f) {
  if (!f) return null;
  const n = (x) => (x == null ? null : Math.round(Number(x) * 10) / 10);
  switch (f.kind) {
    case 'under-volume': return f.target != null && f.avg != null ? n(f.target - f.avg) : null;
    case 'junk-volume': return f.ceiling != null && f.avg != null ? n(f.avg - f.ceiling) : null;
    case 'stale': case 'tenure': return n(f.weeks);
    case 'routine-oversized': return f.defined != null && f.avg != null ? n(f.defined - f.avg) : null;
    case 'reported-pain': case 'reported-form': return n(f.times);
    case 'effort-ceiling': return n(f.pct); // already a percentage on the finding
    default: return null;
  }
}

// Pure: given an open record and the clock, should it be nudged, and what is
// the escalation number? Exported because the escalation is the part most
// likely to need his ear.
export function nudgeDue(record, now = Date.now()) {
  const raisedAt = new Date(record.lastRaisedAt || record.createdAt || 0).getTime();
  if (!raisedAt) return null;
  const done = Number(record.nudges || 0);
  if (done >= NUDGE_DAYS.length) return null;
  const dueAfter = NUDGE_DAYS[done] * 86_400_000;
  if (now - raisedAt < dueAfter) return null;
  return { nudge: done + 1, final: done + 1 === NUDGE_DAYS.length };
}

export function nudgeLine(record, nudge) {
  // build from the ORIGINAL line, never the last nudge's rewrite — the
  // rewrites compounded into "Last time I'll raise it, sir: Still open,
  // sir: …", in the exact voice meant to sound like a coach
  const what = String(record.originalText || record.text || 'that change').replace(/^Coach:\s*/, '');
  return nudge >= NUDGE_DAYS.length
    ? `Last time I'll raise it, sir: ${what} Tell me to drop it and I will.`
    : `Still open, sir: ${what} Worth a decision before the next block.`;
}

// Cards other lanes file as coach-program records (the weekly program check,
// a study read) have their own caps; the review's two slots are its own.
const OTHER_LANES = new Set(['program-check', 'paper']);
// The review's own volume observations, superseded while the weekly program
// check is on: it raises the same gaps as concrete, one-tap changes. Its
// {action:'add-sets'} fix applied nothing (opsFromFix maps it to null), so a
// yes on one changed nothing — two of his three were declined on 19 Oct.
const SUPERSEDED_BY_CHECK = new Set(['under-volume', 'junk-volume']);

// The kinds THIS review computes, and so can tell are no longer true. Cards
// other lanes file (program-check, paper) are theirs to judge. 'reported-pain'
// is no longer computed (13 Nov 2026: the pain check asks instead), so an old
// pending one reads as gone, which is the point.
const OWN_KINDS = new Set(['mapping', 'under-volume', 'junk-volume', 'effort-ceiling', 'routine-oversized', 'low-value', 'stale', 'tenure', 'reported-form', 'reported-pain']);

export async function raiseProgramFindings(vaultPath, deps = {}) {
  const { createRecord, listRecords, updateRecord } = deps.store || await import('./inboxStore.js');
  const now = deps.now || Date.now();
  const listed = await listRecords();

  // 0) A CARD THAT IS NO LONGER TRUE does not sit there (13 Nov 2026, his
  // "old data" complaint). The review runs first; a pending card of a kind it
  // computes whose subject is absent from today's findings expires as a
  // marked discard. A review that could not run, or had no sessions to read,
  // expires nothing.
  let reviewed = null;
  try {
    reviewed = deps.review ? await deps.review() : await reviewProgram(vaultPath);
  } catch (e) {
    console.log(`coach program review could not run: ${e.message}`);
  }
  const computed = reviewed && Array.isArray(reviewed.findings) && !(reviewed.counts && !reviewed.counts.sessions)
    ? reviewed.findings : null;
  const expiredNow = new Map();
  if (computed) {
    const keys = new Set(computed.map((f) => f.key));
    const subjects = new Set(computed.map((f) => subjectOfKey(f.key)));
    for (const r of listed) {
      if (r.kind !== 'coach-program' || r.status !== 'pending' || !OWN_KINDS.has(r.findingKind)) continue;
      if (keys.has(r.findingKey) || subjects.has(subjectOfKey(r.findingKey))) continue;
      const patch = { status: 'discarded', discardedAt: new Date(now).toISOString(), expired: true, expiredWhy: 'no longer applies on current data' };
      await updateRecord(r.id, patch);
      expiredNow.set(r.id, patch);
    }
  }
  const records = listed.map((r) => (expiredNow.has(r.id) ? { ...r, ...expiredNow.get(r.id) } : r));
  const pendingAll = records.filter((r) => r.kind === 'coach-program' && r.status === 'pending');
  const open = pendingAll.filter((r) => !OTHER_LANES.has(r.findingKind));
  const checkOn = deps.checkOn ?? (() => { try { return laneEnabled('coach-program-check'); } catch { return false; } })();

  // 1) NUDGE what is already open and unanswered — never his own notes,
  // which are said once ("keeps on bringing up past notes", 31 Oct)
  const nudged = [];
  for (const r of pendingAll) {
    if (NOTE_KINDS.has(r.findingKind)) continue;
    const due = nudgeDue(r, now);
    if (!due) continue;
    await updateRecord(r.id, {
      nudges: due.nudge,
      lastRaisedAt: new Date(now).toISOString(),
      text: nudgeLine(r, due.nudge),
    });
    nudged.push({ id: r.id, nudge: due.nudge, final: due.final });
  }

  // 2) raise anything NEW, up to the cap
  const room = Math.max(0, MAX_OPEN - open.length);
  const raisedOut = [];
  if (room > 0 && computed) {
    const findings = computed;
    // anything he has already seen — pending, acted on, or argued down —
    // is never raised again under the same key… (a card that EXPIRED as no
    // longer true was never his answer: fresh data may raise it again)
    const seen = new Set(records.filter((r) => r.kind === 'coach-program' && r.expired !== true).map((r) => r.findingKey));
    // …and a week-keyed SUBJECT he argued down stays down for 28 days, then
    // returns only if its number has moved ≥20% — naming the history
    // (lib/respectTheNo.js, which never counts an expiry as his no).
    const declines = latestDeclines(records, {
      kind: 'coach-program',
      subjectOf: (r) => subjectOfKey(r.findingKey),
      metricOf: (r) => findingMetric(r.finding),
    });
    // A card he let run out of time was not a no, and it is not a reason to
    // raise the same thing the next morning either: it rests 28 days first
    // (lib/inboxPolicy.js PROGRAM_EXPIRE_DAYS, 28 Dec 2026)
    const letPass = new Set(records
      .filter((r) => r.kind === 'coach-program' && r.expiredBy === 'inbox-policy' && now - Date.parse(r.discardedAt || 0) < 28 * 86_400_000)
      .map((r) => subjectOfKey(r.findingKey)));
    const { randomUUID } = await import('node:crypto');
    // ONE EXERCISE CHANGE A WEEK, at most: a stalled or long-running lift is
    // a conversation worth having, not a stream (his restraint, 25 Sep)
    const CHANGE = new Set(['stale', 'tenure']);
    let changeRoom = records.some((r) => r.kind === 'coach-program' && CHANGE.has(r.findingKind)
      && now - new Date(r.createdAt || 0).getTime() < 7 * 86_400_000) ? 0 : 1;
    // ONE NOTE AT A TIME, after the program's own findings (rankFindings)
    let noteRoom = open.some((r) => NOTE_KINDS.has(r.findingKind)) ? 0 : 1;
    for (const f of findings) {
      if (seen.has(f.key) || letPass.has(subjectOfKey(f.key))) continue;
      if (checkOn && SUPERSEDED_BY_CHECK.has(f.kind)) continue;
      if (CHANGE.has(f.kind) && changeRoom <= 0) continue;
      if (NOTE_KINDS.has(f.kind) && noteRoom <= 0) continue;
      const no = respectNo({ declined: declines.get(subjectOfKey(f.key)), now, cooldownDays: DECLINE_COOLDOWN_DAYS, metric: findingMetric(f), materialChange: 0.2 });
      if (!no.raise) continue;
      if (raisedOut.length >= room) break;
      if (CHANGE.has(f.kind)) changeRoom -= 1;
      if (NOTE_KINDS.has(f.kind)) noteRoom -= 1;
      const line = no.history ? `${f.line} (You ${no.history.replace(/^you /, '')}.)` : f.line;
      raisedOut.push(await createRecord({
        id: randomUUID().slice(0, 8),
        kind: 'coach-program',
        findingKey: f.key,
        findingKind: f.kind,
        // The numbers the line was written from, kept so the brief can DRAW
        // the finding instead of reading a paragraph at him. Nothing derived
        // — the card and the sentence come from the same object.
        finding: { ...f, line: undefined, fix: undefined },
        fix: f.fix || null,
        text: `Coach: ${line}`,
        originalText: `Coach: ${line}`, // nudges rewrite text; this stays what was first said
        source: 'coach',
        mode: 'draft',
        status: 'pending',
        nudges: 0,
        lastRaisedAt: new Date(now).toISOString(),
        createdAt: new Date(now).toISOString(),
      }));
    }
  }
  return { raised: raisedOut, nudged, expired: [...expiredNow.keys()] };
}

// What Coach should have in front of it when he asks about any of this — so
// the conversation and the Inbox can never disagree about what is open.
export async function programReviewContext(deps = {}) {
  try {
    const { listRecords } = deps.store || await import('./inboxStore.js');
    const open = (await listRecords()).filter((r) => r.kind === 'coach-program' && r.status === 'pending');
    if (!open.length) return null;
    const lines = open.map((r) => `- ${r.text}${r.nudges ? ` (raised ${r.nudges + 1}×, still unanswered)` : ''}`);
    return `PROGRAM CHANGES YOU HAVE PROPOSED AND HE HAS NOT ANSWERED (${open.length}). Bring the most important one up naturally if the conversation touches training, argue your case with the evidence, and take his no gracefully — but do not let it quietly disappear:\n${lines.join('\n')}`;
  } catch {
    return null;
  }
}
