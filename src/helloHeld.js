// THE HELLO THE PHONE HOLDS (26 Dec 2026). On Christmas Day his phone opened
// Nova four times, for 7 to 13 seconds each, and no hello reached him: the
// words were composed on request and landed a median of about 9 seconds
// later. A day the Noticing judged worth a word now has its hello written
// ahead (the snapshot's `ownAccord` slice, server/routes/snapshot.js), and
// the phone keeps that copy, tomorrow's included, so it can say it the
// moment he arrives: no network, no wait. Pure, so every rule is testable.

import { localDateISO } from './localDate.js';
import { standsDown } from './greetDue.js';

export const HELD_KEY = 'novaos.ownAccord';
export const SAID_KEY = 'novaos.helloSaid';
export const LANDING_KEY = 'novaos.helloLanding';

const variantOf = (gap) => (gap === 'return' ? 'back' : 'first');
const words = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);

/** A fresh slice replaces the copy held; a null one (a server fault) keeps it. */
export function keepHeld(prev, next) {
  if (next && typeof next === 'object' && typeof next.date === 'string') return next;
  return prev || null;
}

/**
 * The held slice as it stands for `today` (YYYY-MM-DD):
 * → { date, stance, hello, said } | null.
 * Yesterday's copy whose `tomorrow` is today rolls over: tomorrow's hello is
 * today's, nothing said yet, and no stance is known for it.
 */
export function heldForDay(held, today) {
  if (!held || typeof held !== 'object') return null;
  if (held.date === today) {
    const said = Array.isArray(held.hello?.said) ? held.hello.said : [];
    return { date: today, stance: held.stance || null, hello: held.hello || null, said };
  }
  if (held.tomorrow?.date === today) {
    return { date: today, stance: null, hello: held.tomorrow.hello || null, said: [] };
  }
  return null;
}

/** Today is an eased day by the held copy (the server's own stance). */
export function easedToday(held, today) {
  const day = heldForDay(held, today);
  return day?.stance?.eased === true;
}

/**
 * The held hello to say now, or why not.
 * `saidHere`: this device's { date, said: ['first' | 'back'] }.
 * → { hello: { helloId, text, variant, validUntil } } | { hello: null, reason }
 */
export function helloToSay({ held, today, gap, saidHere = null, now }) {
  if (!held) return { hello: null, reason: 'no-slice' };
  if (gap !== 'new-day' && gap !== 'return') return { hello: null, reason: 'no-gap' };
  const day = heldForDay(held, today);
  if (!day) return { hello: null, reason: 'wrong-date' };
  if (!day.hello?.id) return { hello: null, reason: 'ordinary-day' };
  const saidLocal = saidHere?.date === today && Array.isArray(saidHere.said) ? saidHere.said : [];
  // The first version is the first time the day's hello is said, whichever
  // arrival that is (the server's rule too, routes/voice.js): a return on a
  // day whose first version is still unsaid hears that one, not its "again".
  let variant = variantOf(gap);
  if (variant === 'back' && words(day.hello.first) && !day.said.includes('first') && !saidLocal.includes('first')) variant = 'first';
  const text = words(day.hello[variant]);
  if (!text) return { hello: null, reason: 'no-words' };
  if (day.said.includes(variant)) return { hello: null, reason: 'said-by-server' };
  if (saidLocal.includes(variant)) return { hello: null, reason: 'said-here' };
  const until = Date.parse(day.hello.validUntil || '');
  if (!Number.isFinite(until)) return { hello: null, reason: 'no-expiry' };
  if (now >= until) return { hello: null, reason: 'expired' };
  return { hello: { helloId: `${day.hello.id}:${variant}`, text, variant, validUntil: day.hello.validUntil } };
}

// HIS OTHER DEVICE MAY HAVE SAID IT. The copy this phone holds can be hours
// old, and the Mac may have said the same words this morning. So when the Mac
// looks in reach it is asked first, for this long at most; with no answer in
// that time the held words are said. Out of reach, nothing is asked at all.
export const HELD_ASK_MS = 700;

/**
 * What to do with a held hello once the Mac has answered (`briefState`, the
 * server's day state) or has not (`null`):
 * → 'say' the held words, 'stand-down' (another device greeted this arrival),
 *   or 'ask' the server for a hello (these planned words were said already).
 */
export function heldVerdict({ gap, variant, briefState, now }) {
  if (!briefState) return 'say';
  if (standsDown(gap, briefState, now)) return 'stand-down';
  if (Array.isArray(briefState.hellosSaid) && briefState.hellosSaid.includes(variant)) return 'ask';
  return 'say';
}

/** This device has said `variant` today: → the new said record. */
export function noteSaid(saidHere, today, variant) {
  const prev = saidHere?.date === today && Array.isArray(saidHere.said) ? saidHere.said : [];
  return { date: today, said: prev.includes(variant) ? prev : [...prev, variant] };
}

/**
 * A hello is too old to show: it names a validUntil and now is past it. An
 * answer with no validUntil (an older server) is never stale.
 */
export function helloStale(validUntil, now) {
  if (!validUntil) return false;
  const until = Date.parse(validUntil);
  return Number.isFinite(until) && now > until;
}

/**
 * The unsent landings worth sending now: only today's. A landing kept from
 * yesterday would stamp today as greeted on the server and silence today's
 * first hello on his other devices, so it is dropped.
 */
export function landingsToSend(queue, now) {
  const today = localDateISO(new Date(now));
  return (Array.isArray(queue) ? queue : []).filter((l) => l && typeof l.helloId === 'string'
    && typeof l.at === 'string' && localDateISO(new Date(l.at)) === today);
}
