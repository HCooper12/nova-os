// CHEF AND COACH, TALKING (22 Dec 2026). His ask: "ensure that they are
// communicating with each other as frequently as required to maximise my
// results and optimise performance."
//
// As often as required means: whenever something one of them owns changes in a
// way the other has to answer. So this does not run on a timer and it does not
// ask a model to chat. After any write that can touch training or food (one
// place hears them all: the broadcast in lib/events.js), and on Coach's half-hour
// tick for changes that arrive with no write (he edits the vault in Obsidian,
// midnight passes),
// code re-reads the one plan (lib/onePlan.js), compares it with the last one it
// saw, and writes down what changed and what the other one says to it. The words
// are to him ("your meals"), because he can read them.
//
// WHAT IS WRITTEN IS TRUE BY CONSTRUCTION. "Said" is the difference between two
// readings of his records; the answer is computed from the new reading. Neither
// is a model's sentence, so nothing here can claim a conversation that did not
// happen or a number that is not his.
//
// It writes nothing of his: no plan, no rotation, no card. It is the record of
// what the two told each other, and both read it on their next turn.
//
// Operational state, so server/data (chef-coach.json): the last reading, and
// the newest exchanges.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createWriteLock } from './vaultStateFile.js';
import { WEEK_DAYS } from '../../src/rotationRule.js';
import { changeWords, dayWords, eatNext, PROTEIN_OK } from './onePlan.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const FILE = () => path.join(dataRoot(), 'chef-coach.json');
export const MAX_EXCHANGES = 120;
export const SETTLE_MS = 20_000; // a burst of taps is one change
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/* ------------------------------------------------------------------ state -- */

export async function readTalk() {
  try {
    const s = JSON.parse(await readFile(FILE(), 'utf8'));
    return { seen: s.seen || null, exchanges: Array.isArray(s.exchanges) ? s.exchanges : [], declined: Array.isArray(s.declined) ? s.declined : [] };
  } catch { return { seen: null, exchanges: [], declined: [] }; }
}
async function writeTalk(next) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(next, null, 2), 'utf8');
  await rename(tmp, FILE());
}
const withLock = createWriteLock();

/* ------------------------------------------------------------ what changed -- */

/** The parts of the plan one of them owns and the other must answer. Pure. */
export function readingOf(plan) {
  const meals = {};
  for (const s of plan.shapes.training.slots) {
    meals[s.key] = { label: s.label, role: s.role, id: s.dish?.id || null, name: s.dish?.name || null, kcal: s.dish?.macros?.kcal ?? null, p: s.dish?.macros?.p ?? null };
  }
  const offOn = (kind) => plan.shapes[kind].slots.filter((s) => s.state === 'off').map((s) => s.key).sort();
  return {
    program: plan.program,
    meals,
    off: { training: offOn('training'), rest: offOn('rest') },
    targets: { kcal: plan.targets.kcal, protein: plan.targets.protein },
    phase: plan.phase,
    block: plan.block ? { phase: plan.block.phase, startedAt: plan.block.startedAt, lengthWeeks: plan.block.lengthWeeks, deload: plan.block.isDeloadWeek } : null,
    lighter: !!plan.recovery?.lighter,
    session: plan.lastSession,
    fits: { training: plan.shapes.training.verdict.state, rest: plan.shapes.rest.verdict.state },
    weighIn: plan.weighIn?.on ? plan.weighIn : null,
    cutDone: !!plan.finish?.reached,
  };
}

const sessionsIn = (program) => WEEK_DAYS.filter((d) => program?.[d]).length;

/** What moved between two readings, in the order it matters, each with who owns it. Pure. */
export function changesBetween(was, now) {
  if (!was || !now) return [];
  const out = [];
  const say = (by, kind, said) => out.push({ by, kind, said });

  // training: Coach's side
  const moved = WEEK_DAYS.filter((d) => (was.program?.[d]?.id || null) !== (now.program?.[d]?.id || null));
  if (moved.length) {
    const parts = moved.map((d) => `${cap(d)} is ${now.program[d]?.name || 'rest'} now, it was ${was.program?.[d]?.name || 'rest'}`);
    say('coach', 'week', `${parts.join('. ')}.`);
  }
  const sizes = new Map();
  for (const d of WEEK_DAYS) {
    const a = was.program?.[d]; const b = now.program?.[d];
    if (a && b && a.id === b.id && a.sets !== b.sets) sizes.set(b.id, `${b.name} is ${plural(b.sets, 'set')} now, it was ${a.sets}`);
  }
  if (sizes.size) say('coach', 'sets', `${[...sizes.values()].join('. ')}.`);
  if (now.block && (was.block?.startedAt !== now.block.startedAt || was.block?.phase !== now.block.phase)) {
    say('coach', 'block', `A new ${plural(now.block.lengthWeeks, 'week')} ${now.block.phase} block, from ${dayWords(now.block.startedAt)}.`.replace(/(\d+) weeks /, '$1-week '));
  } else if (now.block?.deload && !was.block?.deload) say('coach', 'deload', 'This is the deload week: lighter loads, well short of failure.');
  if (now.lighter && !was.lighter) say('coach', 'lighter', 'Your recovery says go lighter today.');
  if (now.session && was.session?.id !== now.session.id && (!was.session || now.session.date >= was.session.date)) {
    say('coach', 'session', `${now.session.name} is done, ${plural(now.session.sets, 'set')}.`);
  }

  // the scale: every weigh-in moves the finish line, for both of them. A new day
  // on the scale is news; the same reading pushed again is not
  if (now.weighIn?.on && was.weighIn?.on && now.weighIn.on > was.weighIn.on) {
    const d = Math.round((now.weighIn.kg - was.weighIn.kg) * 10) / 10;
    say('coach', 'weigh-in', `You weighed ${now.weighIn.kg} kg, ${d === 0 ? `the same as ${dayWords(was.weighIn.on)}` : `${Math.abs(d)} kg ${d < 0 ? 'down on' : 'up on'} ${dayWords(was.weighIn.on)}`}.`);
  }

  // food: Chef's side
  const meals = [];
  for (const key of new Set([...Object.keys(was.meals || {}), ...Object.keys(now.meals || {})])) {
    const a = was.meals?.[key]; const b = now.meals?.[key];
    if ((a?.id || null) === (b?.id || null)) continue;
    const label = b?.label || a?.label || key;
    meals.push(b?.id ? `${label} is ${b.name} now${a?.name ? `, it was ${a.name}` : ''}` : `${label} is open now, it was ${a.name}`);
  }
  for (const kind of ['training', 'rest']) {
    const a = (was.off?.[kind] || []).join(); const b = (now.off?.[kind] || []).join();
    if (a === b) continue;
    const labels = (now.off[kind] || []).map((k) => now.meals[k]?.label || was.meals?.[k]?.label || k);
    meals.push(labels.length ? `A ${kind} day leaves out ${listWords(labels)}` : `A ${kind} day has every meal again`);
  }
  if (meals.length) say('chef', 'meals', `${meals.join('. ')}.`);

  // the numbers belong to both
  if (was.targets?.kcal !== now.targets?.kcal || was.targets?.protein !== now.targets?.protein) {
    say('both', 'targets', `The target is ${fmt(now.targets.kcal)} kcal and ${fmt(now.targets.protein)} g now, it was ${fmt(was.targets?.kcal)} and ${fmt(was.targets?.protein)}.`);
  }
  if (was.phase !== now.phase && now.phase) {
    const said = { cut: 'losing fat', gain: 'gaining size', maintain: 'holding weight' };
    say('both', 'phase', `The goal is ${said[now.phase] || now.phase} now${was.phase ? `, it was ${said[was.phase] || was.phase}` : ''}.`);
  }
  return out;
}

/* -------------------------------------------------------------- the answer -- */

// The food side in one sentence, for whoever just changed the training. When
// the change moved nothing on the plate it says that and stops: repeating the
// same fix after every edit is how a true sentence turns into noise.
function foodVerdict(plan, was) {
  const t = plan.shapes.training.verdict; const r = plan.shapes.rest.verdict;
  if (t.state === 'unjudged' || r.state === 'unjudged') return `I can't judge your meals against it: ${t.why || r.why}.`;
  const bits = [];
  for (const [kind, v] of [['training', t], ['rest', r]]) {
    if (v.state === 'over') bits.push(`a ${kind} day runs ${fmt(v.over)} kcal over`);
    else if (v.state === 'under') bits.push(`a ${kind} day is ${fmt(v.under)} kcal under`);
    else if (v.state === 'protein') bits.push(`a ${kind} day is ${fmt(v.proteinShort)} g short of protein`);
  }
  const same = was?.fits && was.fits.training === t.state && was.fits.rest === r.state;
  if (!bits.length) return same ? 'Your meals do not need to change for it.' : 'Your meals fit on both kinds of day now.';
  if (same) return `Nothing on your plate changes for it. As before, ${listWords(bits)} with dinner counted.`;
  const fix = plan.fix?.changes?.length ? ` To fit: ${listWords(plan.fix.changes.map(changeWords))}.` : '';
  return `${cap(listWords(bits))} with dinner counted.${fix}`;
}

// One weigh-in is water as often as it is fat, so the answer speaks from the
// line through all of them, and never asks for a change on a single morning.
function scaleAnswer(plan) {
  const p = plan.pace; const n = plan.weighIn;
  if (p.state === 'unknown') return `One reading says little on its own. ${p.weighIns < 3 ? `${3 - p.weighIns} more and I can say how fast it is moving.` : 'I need readings further apart to say how fast it is moving.'}`;
  const rate = `${Math.abs(p.perWeekKg)} kg a week ${p.perWeekKg < 0 ? 'down' : 'up'} across ${plural(p.weighIns, 'weigh-in')}`;
  if (plan.phase === 'cut') {
    if (plan.finish?.reached) return `${rate}. ${plan.finish.done || !plan.finish.far ? 'By the numbers the cut is done' : `That is inside your ${plan.finish.far.pct} to ${plan.finish.pct}% range`}, so look at your photo band again before I raise your food.`;
    if (p.state === 'fast') return `${rate}. Past 1 kg a week it starts to cost muscle, so eat a little more this week.`;
    if (p.state === 'still') return `Flat across ${plural(p.weighIns, 'weigh-in')}. If that holds, food or steps have to move.`;
    const left = plan.finish ? ` About ${plan.finish.toGoKg} kg to go.` : '';
    return `${rate}.${left} Your meals stay as they are${p.state === 'slow' ? ' for now' : ''}.`;
  }
  return n ? `${rate}. Your meals stay as they are.` : 'Your meals stay as they are.';
}

/** What the other one says to a change, computed from the new reading. Pure. */
export function answerTo(change, plan, { was = null, now = null, eatenIds = [], fridge = {} } = {}) {
  const cut = plan.phase === 'cut';
  const t = plan.shapes.training;
  if (change.by === 'coach') {
    if (change.kind === 'session') {
      const next = eatNext(plan, { eatenIds, fridge });
      return { by: 'chef', text: next?.line || 'Nothing else is planned to eat today.' };
    }
    if (change.kind === 'weigh-in') return { by: 'chef', text: scaleAnswer(plan) };
    if (change.kind === 'deload') return { by: 'chef', text: 'Food holds where it is. A lighter week is when you repair, so nothing comes off your plate.' };
    if (change.kind === 'lighter') return { by: 'chef', text: cut ? 'Then today is not a day to eat under your target. Protein first.' : 'Food holds where it is.' };
    if (change.kind === 'week') {
      const a = was ? sessionsIn(was.program) : null; const b = now ? sessionsIn(now.program) : null;
      const workout = t.slots.filter((s) => (s.role === 'pre' || s.role === 'post') && s.dish && s.state !== 'off').map((s) => s.label);
      const follows = workout.length && a !== b ? `${plural(b, 'training day')} a week now, and ${listWords(workout)} ${workout.length === 1 ? 'follows' : 'follow'} them. ` : '';
      return { by: 'chef', text: `${follows}${foodVerdict(plan, was)}` };
    }
    return { by: 'chef', text: foodVerdict(plan, was) };
  }
  if (change.by === 'chef') {
    if (t.verdict.state === 'unjudged') return { by: 'coach', text: `I can't tell whether that covers your sessions: ${t.verdict.why}.` };
    const need = plan.targets.protein;
    const p = need && t.whole.p < need - PROTEIN_OK
      ? `That is ${fmt(need - t.whole.p)} g short of ${fmt(need)} g on a training day. ${cut ? 'In a deficit that is muscle at risk.' : 'Your sets need it.'}`
      : `Protein is covered on training days, ${fmt(t.whole.p)} g.`;
    const over = Math.max(t.verdict.over, plan.shapes.rest.verdict.over);
    const kcal = over > 0 && (t.verdict.state === 'over' || plan.shapes.rest.verdict.state === 'over') && cut ? ` It runs ${fmt(over)} kcal over, which slows the cut.` : '';
    return { by: 'coach', text: `${p}${kcal}` };
  }
  // the numbers moved: Chef answers with the plan, and says what training does
  return { by: 'chef', text: `${foodVerdict(plan, was)} ${cut ? 'Your sessions stay as they are.' : 'Your sessions keep building inside their ranges.'}` };
}

/* ----------------------------------------------------------------- the run -- */

/**
 * Re-read the plan; if anything one of them owns has moved since the last
 * reading, write down the exchange. Returns the new rows (often none). The
 * first run only takes the reading: there is nothing yet to compare it with.
 */
export async function checkIn(vaultPath, { now = new Date(), deps = {} } = {}) {
  const load = deps.load || (async () => (await import('./onePlan.js')).loadOnePlan(vaultPath, { now }));
  return withLock(async () => {
    const plan = await load();
    // a table with holes in it is not evidence that anything changed
    if (plan.failed?.length) { console.log(`chef and coach: not compared, could not read ${plan.failed.join(', ')}`); return []; }
    const state = await readTalk();
    const reading = readingOf(plan);
    const changes = changesBetween(state.seen, reading);
    if (state.seen && !changes.length) {
      if (JSON.stringify(state.seen) !== JSON.stringify(reading)) await writeTalk({ ...state, seen: reading });
      return [];
    }
    const eatenIds = deps.eatenIds || (changes.some((c) => c.kind === 'session') ? await eatenToday().catch(() => []) : []);
    const rows = changes.map((c) => {
      const a = answerTo(c, plan, { was: state.seen, now: reading, eatenIds, fridge: plan.fridge || {} });
      return { id: randomUUID().slice(0, 8), at: now.toISOString(), kind: c.kind, from: c.by, said: c.said, by: a.by, answer: a.text, fits: reading.fits };
    });
    await writeTalk({ ...state, seen: reading, exchanges: [...state.exchanges, ...rows].slice(-MAX_EXCHANGES) });
    return rows;
  });
}

/**
 * His no to the change on the table, and its Undo. Kept beside the exchanges so
 * the card, Coach and Chef all hear it: lib/onePlan.js stops raising that exact
 * change for a month. Returns what is held now.
 */
export async function decline(sign, { undo = false, now = new Date() } = {}) {
  if (!sign || typeof sign !== 'string' || sign.length > 600) throw new Error('which change?');
  return withLock(async () => {
    const state = await readTalk();
    const rest = state.declined.filter((d) => d.sign !== sign);
    const declined = undo ? rest : [...rest, { sign, at: now.toISOString() }].slice(-40);
    await writeTalk({ ...state, declined });
    return declined;
  });
}

async function eatenToday() {
  const { getToday } = await import('./foodLog.js');
  return ((await getToday()).entries || []).map((e) => e.recipeId).filter(Boolean);
}

// WHAT CAN MOVE THE PLAN. Heard at the broadcast (lib/events.js onBroadcast),
// not at the request: a voice command, an approved card and a health push all
// finish after their request has answered, and every one of them broadcasts.
// A write tagged with slices that hold no training, no meals and no targets
// (a to-do, a note, one more food entry) is not a reason to look. An untagged
// one is: the comparison decides, never the door it came through.
const QUIET = new Set(['hello', 'todos', 'notes', 'money', 'calendar', 'alerts', 'forge', 'browseLive']);
const MATTERS = ['rotation', 'recipes', 'workoutRoutines', 'workoutGoals', 'profile', 'healthData'];
export const worthALook = (kind, slices = null) => !QUIET.has(kind) && (!Array.isArray(slices) || slices.some((s) => MATTERS.includes(s)));

let timer = null;
/** Called on every broadcast in the running server (server/index.js). A burst is one read. */
export function noteChange(vaultPath, kind, slices = null, { settleMs = SETTLE_MS, run = checkIn } = {}) {
  if (!worthALook(kind, slices)) return false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    Promise.resolve().then(() => run(vaultPath)).then((rows) => {
      if (rows?.length) import('./events.js').then(({ broadcast }) => broadcast('one-plan', { slices: ['onePlan'] })).catch(() => {});
      for (const r of rows || []) console.log(`chef and coach: ${r.from} (${r.kind}) "${r.said}" -> ${r.by}: "${r.answer}"`);
    }).catch((e) => console.log(`chef and coach failed: ${e.message}`));
  }, settleMs);
  timer.unref?.();
  return true;
}

/* --------------------------------------------------------------- the prompt -- */

const NAME = { chef: 'Chef', coach: 'Coach', both: 'The numbers' };
/** What the two told each other lately, for either one's next turn. Null when nothing did. */
export async function talkContext({ now = Date.now(), hours = 72, max = 6 } = {}) {
  const { exchanges } = await readTalk();
  const recent = exchanges.filter((x) => now - Date.parse(x.at) <= hours * 3600_000).slice(-max);
  if (!recent.length) return null;
  return `BETWEEN CHEF AND COACH, LATELY (written by code when something changed; build on it, do not repeat it to him unasked):\n${recent.map((x) => `- ${dayWords(localDay(x.at))}: ${NAME[x.from]}: ${x.said} ${NAME[x.by]}: ${x.answer}`).join('\n')}`;
}
const localDay = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
