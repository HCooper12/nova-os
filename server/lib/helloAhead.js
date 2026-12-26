// THE HELLO KEPT READY (26 Dec 2026, design/OWN-ACCORD-PLAN.md 1c).
//
// Measured on Christmas Day: his phone opened the app four times, for 7 to 13
// seconds each, and the hello took a median of about 9 seconds from request
// to landing. No hello reached him that day. This keeps ONE ordinary hello
// composed ahead of time, so /greet can hand it over at once.
//
// The rules, each one a decision:
// - Only the model on this Mac composes it. The keeper runs on a timer, and
//   a timer never spends money: when the greeting lane is on Claude, or off,
//   the keeper does nothing at all.
// - Only while a hello could be due: he has not been greeted today, or his
//   last arrival (or the last hello) was more than RETURN_DUE_MS ago. Right
//   after a hello lands the next one due is a return, hours away.
// - A first-arrival hello and a return hello are different prompts; the one
//   that would be due next is kept.
// - It is refused, and recomposed on the next tick, when the facts it was
//   made from have changed or it is older than KEEP_MAX_AGE_MS.
// - THE PART OF THE DAY. The prompt's "Local time" line lets the model say
//   "good morning". A hello composed at 6:10 and said at 11:50 is still a
//   morning hello, but one composed at 11:50 and said at 12:30 is not. So the
//   part of the day (night, morning, afternoon, evening) is part of the facts
//   key: a kept hello is only ever said in the part of the day it was written
//   in, and the tick rebuilds it when the part changes.
// - A day with an occasion on it is not kept: such a hello has to judge the
//   day, and that judgement goes to Claude by default (claudeCode.js
//   startGreeting). A day with a planned hello (lib/noticing.js) is not kept
//   either, until the planned versions have been said.

import { createHash, randomBytes } from 'node:crypto';

export const KEEP_MAX_AGE_MS = 45 * 60e3;
export const RETURN_DUE_MS = 2 * 3600e3 + 45 * 60e3;
export const TICK_MS = 10 * 60e3;
export const KEPT_VALID_MS = 3 * 60e3;

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** PURE. The part of the day a hello may name. */
export function partOfDay(now) {
  const h = now.getHours();
  if (h < 5) return 'night';
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}

/** PURE. What a kept hello is checked against: the facts with the "Local
 *  time" line left out and each receipt's age ("3h ago") blurred, so an
 *  hour ticking over does not throw a good hello away; plus the date and the
 *  part of the day, which the Local time line was carrying. */
export function factsKey(facts, now) {
  const body = String(facts || '')
    .split('\n')
    .filter((l) => !/^Local time: /.test(l))
    .join('\n')
    .replace(/\b(just now|\d+h ago|\d+d ago)\b/g, 'a while ago');
  return createHash('sha1').update(`${isoOf(now)}|${partOfDay(now)}|${body}`).digest('hex').slice(0, 16);
}

// ---- the one kept hello -------------------------------------------------------

let kept = null;

/** What is kept now, or null. A copy. */
export function keptHello() { return kept ? { ...kept } : null; }
/** For tests. */
export function _setKept(k) { kept = k ? { ...k } : null; }
export function _clearKept() { kept = null; }

/** The kept hello for this request, taken (so it is said once), or null with
 *  why. It must be for this gap, made from these facts, today, and fresh. */
export function takeKept({ gap, key, now = new Date() } = {}) {
  if (!kept) return { hello: null, why: 'nothing kept' };
  if (kept.gap !== gap) return { hello: null, why: `kept for ${kept.gap}` };
  if (kept.date !== isoOf(now)) return { hello: null, why: 'kept for another day' };
  const age = now.getTime() - kept.composedAt;
  if (!(age >= 0 && age < KEEP_MAX_AGE_MS)) return { hello: null, why: 'too old' };
  if (kept.key !== key) return { hello: null, why: 'the facts changed' };
  const hello = { ...kept };
  kept = null;
  return { hello, why: null };
}

// ---- the lane ---------------------------------------------------------------------

/** Is the greeting lane on, and composed on this Mac? Anything else is a no. */
export async function laneIsLocal() {
  try {
    const { providerFor, laneEnabled } = await import('./modelPrefs.js');
    return laneEnabled('greeting') && providerFor('greeting') === 'local';
  } catch { return false; }
}

// ---- the tick ---------------------------------------------------------------------

/** Which hello would be due next, or null with why. */
export async function dueNext(now, deps = {}) {
  const today = isoOf(now);
  const { getBriefState } = await import('./briefState.js');
  const state = await (deps.getBriefState || getBriefState)();
  const greetedToday = state?.greet?.date === today;
  const gap = greetedToday ? 'return' : 'new-day';
  let since = null;
  if (gap === 'return') {
    let lastArrival = NaN;
    try {
      const { readPresence } = await import('./presence.js');
      lastArrival = Date.parse((await (deps.readPresence || readPresence)())?.days?.[today]?.last || '');
    } catch { /* no presence is no arrival */ }
    const greetAt = Date.parse(state?.greet?.at || '');
    const last = Math.max(Number.isFinite(lastArrival) ? lastArrival : 0, Number.isFinite(greetAt) ? greetAt : 0);
    if (last && now.getTime() - last < RETURN_DUE_MS) return { gap: null, why: 'he was here lately; a return is hours away' };
    since = last || null;
  }
  return { gap, since, state };
}

let running = false;

/**
 * One pass. Never throws. → { kept: boolean, why }
 * deps: compose(facts, gap) → text (the local model), gather(opts) → facts,
 * laneIsLocal(), readPlan(date), getBriefState(), readPresence(), dateFacts.
 */
export async function helloAheadTick(vaultPath, { now = new Date(), deps = {} } = {}) {
  if (running) return { kept: false, why: 'a pass is already running' };
  running = true;
  try {
    if (!(await (deps.laneIsLocal || laneIsLocal)())) {
      kept = null;
      return { kept: false, why: 'the greeting lane is not on this Mac, so nothing is composed on a timer' };
    }
    const today = isoOf(now);
    if (kept && kept.date !== today) kept = null;
    const due = await dueNext(now, deps);
    if (!due.gap) return { kept: false, why: due.why };

    let plan = null;
    try {
      const { readAllowedPlan: readPlan } = await import('./ownTouches.js');
      plan = await (deps.readPlan || readPlan)(today);
    } catch { plan = null; }
    if (plan && plan.kind !== 'ordinary' && plan.hello) {
      const variant = due.gap === 'new-day' ? 'first' : 'back';
      const said = Array.isArray(due.state?.hellosSaid) ? due.state.hellosSaid : [];
      if (!said.includes(variant)) { kept = null; return { kept: false, why: `the planned ${variant} hello is not said yet` }; }
    }

    const gather = deps.gather || (async (opts) => (await import('./greetingFacts.js')).gatherGreetingFacts(vaultPath, opts));
    const got = await gather({ gap: due.gap, since: due.since, now, plan, deps: { dateFacts: deps.dateFacts, readStance: deps.readStance } });
    if (got.occasion) { kept = null; return { kept: false, why: 'the day carries an occasion, which a live hello judges' }; }
    const key = factsKey(got.facts, now);
    if (kept && kept.gap === due.gap && kept.key === key && now.getTime() - kept.composedAt < KEEP_MAX_AGE_MS) {
      return { kept: true, why: 'the kept hello still fits' };
    }

    const compose = deps.compose || (async (facts, gap) => (await import('./claudeCode.js')).composeGreetingLocally(vaultPath, { facts, gap }));
    let text;
    try {
      text = String(await compose(got.facts, due.gap) || '').trim();
    } catch (e) {
      kept = null;
      return { kept: false, why: `the model on this Mac could not compose: ${String(e?.message || e).slice(0, 160)}` };
    }
    if (!text) { kept = null; return { kept: false, why: 'the model on this Mac returned nothing' }; }
    kept = { id: randomBytes(4).toString('hex'), gap: due.gap, text, key, part: partOfDay(now), date: today, composedAt: now.getTime() };
    return { kept: true, why: 'composed' };
  } catch (e) {
    return { kept: false, why: `the pass failed: ${String(e?.message || e).slice(0, 160)}` };
  } finally {
    running = false;
  }
}

/** Every TICK_MS, the first pass two minutes after boot. */
export function startHelloAhead(vaultPath) {
  if (process.env.NOVA_HELLO_AHEAD === 'off') return;
  const tick = async () => {
    const r = await helloAheadTick(vaultPath, { now: new Date() });
    if (r.why === 'composed') console.log('hello ahead: a hello is kept ready');
  };
  setTimeout(tick, 120_000).unref?.();
  setInterval(tick, TICK_MS).unref?.();
}
