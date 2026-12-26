// THE DAY'S STANCE (design/OWN-ACCORD-PLAN.md 6.3, the 'ease' gesture).
//
// What every part of Nova that pushes him reads to know whether to hold off
// today: Plan Today, the Dispatch, the fuel line, the Coach's nudges, the
// food-gap card, quiet pushes. An eased day keeps his numbers on screen and
// gives no orders. It ends by itself at 05:00 the next morning, and "push me
// today" (pushAnyway) lifts it for the rest of the day. He can also ask for an
// easy day himself ("go easy on me today"): that eases an ordinary day until
// midnight, and it is his word, so it never counts against how rarely Nova
// does things by himself.
//
// Read on hot paths, so it is cheap: one small plan file, cached for a
// minute. It never asks a model and never reads the calendar. With no plan
// stored yet (the first minutes after boot), the public holiday table still
// answers, so a holiday is eased from the first second.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPlan, planByTable, planVersion, addDaysISO } from './noticing.js';
import { throughHisSwitches, touchesVersion } from './ownTouches.js';
import { dateSignals } from './publicHolidays.js';
import { appendLedger, readLedger } from './ownAccordLedger.js';
import { todayISO } from './briefState.js';

export const EASE_TAIL_HOUR = 5;
const CACHE_MS = 60_000;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const statePath = () => path.join(dataRoot(), 'own-accord', 'state.json');

async function readState() {
  try {
    const s = JSON.parse(await readFile(statePath(), 'utf8'));
    return s && typeof s === 'object' ? s : {};
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return {};
    throw e;
  }
}

async function writeState(s) {
  await mkdir(path.dirname(statePath()), { recursive: true });
  const tmp = `${statePath()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2), 'utf8');
  await rename(tmp, statePath());
}

let stateVersion = 0;
let cache = null;
/** For tests: forget the cached stance. */
export function _clearStanceCache() { cache = null; }

// One date's plan as a stance needs it: the stored plan, else the table.
async function dayPlan(date) {
  const plan = throughHisSwitches(await readPlan(date));
  if (plan) return { plan, source: plan.source || 'noticing', facts: Array.isArray(plan.facts) ? plan.facts : [] };
  const signals = dateSignals(date).filter((s) => s.kind === 'public-holiday');
  const table = planByTable({ signals });
  const facts = signals.filter((s) => table.evidence.includes(s.id)).map((s) => ({ id: s.id, kind: s.kind, label: s.label, source: s.source }));
  return { plan: throughHisSwitches({ ...table, date }), source: table.kind === 'ordinary' ? 'none' : 'table', facts };
}

const joinLabels = (facts) => {
  const labels = facts.map((f) => f.label).filter(Boolean);
  return labels.length ? labels.join(' and ') : null;
};

async function computeStance(now) {
  const date = todayISO(now);
  const yesterday = addDaysISO(date, -1);
  const state = await readState();
  const today = await dayPlan(date);
  const pushedAnyway = state?.pushAnyway?.date === date;
  const askedEase = state?.easeAnyway?.date === date;

  let eased = today.plan.ease === true;
  let tail = null;
  if (!eased && now.getHours() < EASE_TAIL_HOUR) {
    const prior = await dayPlan(yesterday);
    // he asked to be pushed yesterday: the night after it is not eased either
    if (prior.plan.ease === true && state?.pushAnyway?.date !== yesterday) {
      eased = true;
      tail = { date: yesterday, kind: prior.plan.kind, label: joinLabels(prior.facts), evidence: prior.facts.map(({ id, label, source }) => ({ id, label, source })) };
    }
  }
  if (askedEase) eased = true;
  if (pushedAnyway) eased = false;

  return {
    date,
    eased,
    kind: today.plan.kind || 'ordinary',
    label: joinLabels(today.facts),
    evidence: today.facts.map(({ id, label, source }) => ({ id, label, source })),
    source: today.source,
    pushedAnyway,
    askedEase: askedEase && !pushedAnyway,
    why: today.plan.why || null,
    tail,
  };
}

/** Today's stance. Cached for a minute by date; a plan this process stores,
 *  or a change to the override, is seen at once. */
export async function readStance(now = new Date()) {
  const key = `${todayISO(now)}|${now.getHours() < EASE_TAIL_HOUR}|${planVersion()}|${stateVersion}|${touchesVersion()}`;
  const t = now.getTime();
  if (cache && cache.key === key && t - cache.at >= 0 && t - cache.at < CACHE_MS) return structuredClone(cache.stance);
  const stance = await computeStance(now);
  cache = { key, at: t, stance };
  return structuredClone(stance);
}

/** Is today eased right now? False on any error. */
export async function easedNow(now = new Date()) {
  try { return (await readStance(now)).eased === true; } catch { return false; }
}

const fromSource = (f) => {
  if (!f.source) return '';
  return f.source.startsWith('his ') ? ` (from ${f.source})` : ` (from the ${f.source})`;
};
const phrase = (f) => (f.source === 'his calendar' ? `"${f.label}" (on his calendar, in his words)` : `${f.label}${fromSource(f)}`);
const phrases = (evidence) => (evidence || []).filter((f) => f?.label).map(phrase).join(' and ');

const EASE_LINE = 'Nova is easing off today: give no order to log food, train, reach a step count or clear the Inbox. His numbers stay and may be stated.';
const PUSHED_LINE = 'He has asked to be pushed today anyway, so advise him as on any other day.';
const ASKED_LINE = 'He asked Nova to go easy on him today: give no order to log food, train, reach a step count or clear the Inbox. His numbers stay and may be stated.';

/** PURE. One or two plain sentences for a prompt, or '' on an ordinary day. */
export function stanceLine(stance) {
  if (!stance) return '';
  const what = phrases(stance.evidence);
  let first = '';
  switch (stance.kind) {
    case 'celebration': first = what ? `Today is ${what}.` : ''; break;
    case 'his-own-day': first = what ? `Today is his own day: ${what}.` : ''; break;
    case 'a-hard-day': first = what ? `Today is a heavy day: ${what}. Keep any word about it quiet and plain.` : ''; break;
    case 'a-win': first = what ? `Today he reached a milestone: ${what}.` : ''; break;
    default: first = '';
  }
  if (stance.pushedAnyway) return first ? `${first} ${PUSHED_LINE}` : (stance.kind !== 'ordinary' ? PUSHED_LINE : '');
  if (stance.eased) {
    if (stance.askedEase) return first ? `${first} ${ASKED_LINE}` : ASKED_LINE;
    if (first) return `${first} ${EASE_LINE}`;
    if (stance.tail) {
      const was = phrases(stance.tail.evidence);
      return `${was ? `Yesterday was ${was}. ` : ''}Nova is still easing off until 0${EASE_TAIL_HOUR}:00: give no order to log food, train, reach a step count or clear the Inbox. His numbers stay and may be stated.`;
    }
    return EASE_LINE;
  }
  return first;
}

async function rowFor(gesture, now) {
  const s = await computeStance(now);
  return { date: s.date, gesture, kind: s.kind, evidence: s.evidence.map((e) => e.id), label: s.label, source: 'him' };
}

/** He said "push me today". Stores the override for today and returns the new
 *  stance. Said twice, it is stored once and written to the ledger once. */
export async function pushAnyway(now = new Date()) {
  const date = todayISO(now);
  const state = await readState();
  const had = state?.pushAnyway?.date === date;
  const { easeAnyway: _ease, ...rest } = state;
  await writeState({ ...rest, pushAnyway: had ? state.pushAnyway : { date, at: now.toISOString() } });
  stateVersion++;
  cache = null;
  if (!had) await appendLedger({ ...(await rowFor('pushed-anyway', now)), at: now.toISOString() });
  return readStance(now);
}

/** Clears "push me today", so the day eases again if its plan eases. With no
 *  push in place it changes nothing and writes nothing. */
export async function easeAgain(now = new Date()) {
  const date = todayISO(now);
  const state = await readState();
  if (state?.pushAnyway?.date !== date) return readStance(now);
  const { pushAnyway: _drop, ...rest } = state;
  await writeState(rest);
  stateVersion++;
  cache = null;
  await appendLedger({ ...(await rowFor('eased-again', now)), at: now.toISOString() });
  return readStance(now);
}

// Would today be eased with no word from him at all (the plan, or the tail of
// yesterday's)? `state` is read for yesterday's push only.
async function easedByPlan(now, state) {
  const date = todayISO(now);
  if ((await dayPlan(date)).plan.ease === true) return true;
  if (now.getHours() >= EASE_TAIL_HOUR) return false;
  const yesterday = addDaysISO(date, -1);
  return (await dayPlan(yesterday)).plan.ease === true && state?.pushAnyway?.date !== yesterday;
}

/** He asked for an easy day. Lifts any "push me today"; on a day that would
 *  not ease by itself, his word eases it until midnight. */
export async function easeToday(now = new Date()) {
  const date = todayISO(now);
  const state = await readState();
  const hadPush = state?.pushAnyway?.date === date;
  const hadAsk = state?.easeAnyway?.date === date;
  const byPlan = await easedByPlan(now, state);
  const { pushAnyway: _push, easeAnyway: _ease, ...rest } = state;
  await writeState(byPlan ? rest : { ...rest, easeAnyway: hadAsk ? state.easeAnyway : { date, at: now.toISOString() } });
  stateVersion++;
  cache = null;
  if (byPlan && hadPush) await appendLedger({ ...(await rowFor('eased-again', now)), at: now.toISOString() });
  if (!byPlan && !hadAsk) await appendLedger({ ...(await rowFor('asked-ease', now)), at: now.toISOString() });
  return readStance(now);
}

/** Takes back his "go easy on me today". Nothing else changes. */
export async function unEaseToday(now = new Date()) {
  const date = todayISO(now);
  const state = await readState();
  if (state?.easeAnyway?.date !== date) return readStance(now);
  const { easeAnyway: _ease, ...rest } = state;
  await writeState(rest);
  stateVersion++;
  cache = null;
  await appendLedger({ ...(await rowFor('asked-ease-undone', now)), at: now.toISOString() });
  return readStance(now);
}

// ---- his two sentences, as the verbs say them --------------------------------
// One place decides what each sentence does and what is said back, so the
// voice verbs (lib/verbs.js) and any button stay in step. `undo` is what it
// takes to put the day back exactly as it was, or null when nothing changed.

/** "Push me today." */
export async function askPush(now = new Date()) {
  const before = await readStance(now);
  if (before.pushedAnyway) return { said: 'You already asked me to push today, so I am.', changed: false, undo: null };
  if (!before.eased) return { said: 'Today is not eased, so I was pushing anyway.', changed: false, undo: null };
  await pushAnyway(now);
  return { said: 'Pushing again, as you asked.', changed: true, undo: { date: before.date, was: before.askedEase ? 'asked-ease' : 'eased' } };
}

/** "Go easy on me today" / "ease off again". */
export async function askEase(now = new Date()) {
  const before = await readStance(now);
  if (before.eased) return { said: 'I am already easing off today.', changed: false, undo: null };
  await easeToday(now);
  return { said: before.pushedAnyway ? 'Easing off again.' : 'Easing off for today.', changed: true, undo: { date: before.date, was: before.pushedAnyway ? 'pushed' : 'ordinary' } };
}

/** Puts the day back as it was before askPush or askEase. An undo that
 *  arrives on a later day changes nothing: that day is over. */
export async function undoAsk(undo, now = new Date()) {
  if (!undo || undo.date !== todayISO(now)) return 'left the day as it was';
  if (undo.was === 'eased') { await easeAgain(now); return 'eased off again'; }
  if (undo.was === 'asked-ease') { await easeToday(now); return 'eased off again'; }
  if (undo.was === 'pushed') { await pushAnyway(now); return 'pushing again'; }
  if (undo.was === 'ordinary') { await unEaseToday(now); return 'back to an ordinary day'; }
  return 'left the day as it was';
}

// one 'held' row per `what` per day; the set is a fast path, the ledger the truth
const heldSeen = new Set();
let heldChain = Promise.resolve();

/** A pusher records that it stayed quiet because the day was eased. At most
 *  one row per `what` per day. Returns the row written, or null. */
export function noteHeld(what, now = new Date()) {
  const name = String(what || '').trim().slice(0, 60);
  if (!name) return Promise.resolve(null);
  const date = todayISO(now);
  const key = `${date}|${name}`;
  const run = heldChain.then(async () => {
    if (heldSeen.has(key)) return null;
    const rows = await readLedger({ sinceDays: 2, now });
    if (rows.some((r) => r.gesture === 'held' && r.date === date && r.what === name)) { heldSeen.add(key); return null; }
    const s = await readStance(now);
    const row = await appendLedger({ date, gesture: 'held', what: name, kind: s.kind, evidence: s.evidence.map((e) => e.id), label: s.label, source: name, at: now.toISOString() });
    heldSeen.add(key);
    return row;
  });
  heldChain = run.catch(() => {});
  return run;
}
