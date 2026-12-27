// THE KEEPSAKE ON HOME, AND THE DAY'S ARRIVAL (mockup 150, approved 26 Dec
// 2026). One view model for the three Home idioms (MissionSummary, the
// cupertino MissionStructured, the Command console): the server decides
// every word and number (server/lib/keepsake.js, the snapshot's `ownAccord`
// slice); this only reads the copy the phone holds for today, folds in what
// he did this session (took it off, pushed anyway) and shapes it for drawing.
// An older server sends no `keepsake` or `moment`, and this draws nothing.

import { heldForDay } from './helloHeld.js';

export const MOMENT_KEY = 'novaos.momentShown';
export const MOMENT_HOLD_MS = 7000;

const DAY_MS = 86_400_000;
const isObj = (x) => !!x && typeof x === 'object';
const str = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const list = (x) => (Array.isArray(x) ? x : []);

/** PURE. Where the cyan thread's fill ends: just past today's bead. The
 *  thread runs from 6% to 94% of the row; bead i sits at (i + .5) / n. */
export function threadFill(beads) {
  const n = list(beads).length;
  const i = list(beads).findIndex((b) => b?.state === 'now');
  if (!n || i < 0) return '0%';
  const centre = ((i + 0.5) / n) * 100;
  return `${Math.max(0, Math.min(100, (centre - 6) / 0.88 + 6.5)).toFixed(0)}%`;
}

/** PURE. How much of the day after's last day is left, 0..1, for its arc. */
export function hoursLeft(leavesAt, now) {
  const until = Date.parse(leavesAt || '');
  if (!Number.isFinite(until)) return 0;
  return Math.max(0, Math.min(1, (until - now) / DAY_MS));
}

const evidenceOf = (e) => (isObj(e) && str(e.text) ? { lead: str(e.lead) || 'From', text: str(e.text) } : null);

/**
 * PURE. Today's keepsake card, the ease line and the arrival moment.
 * `held`: the ownAccord slice the phone holds; `today`: YYYY-MM-DD;
 * `local`: { takenOff: date | null, pushed: date | null } from this session.
 * → { card, ease, moment } (each null when there is nothing to show)
 */
export function keepsakeModel({ held, today, now = Date.now(), local = {} }) {
  const day = heldForDay(held, today);
  const fresh = isObj(held) && held.date === today;
  const k = fresh && isObj(held.keepsake) ? held.keepsake : null;
  const off = !!k?.takenOff || local.takenOff === today;
  let card = null;
  if (k && ['countdown', 'day', 'after'].includes(k.state) && str(k.title)) {
    const lines = list(k.lines).map(str).filter(Boolean);
    card = {
      id: String(k.id || `k:${today}`),
      state: k.state,
      title: str(k.title),
      meta: str(k.meta) || '',
      lines: lines.length ? lines : [str(k.line)].filter(Boolean),
      sub: str(k.sub),
      evidence: evidenceOf(k.evidence),
      takenOff: off,
      // the server's credit for a dressed day (mockup 151); the app folds in
      // what he did this visit from src/dressView.js
      dress: isObj(k.dress) && str(k.dress.credit) ? { credit: str(k.dress.credit), takenDown: k.dress.takenDown === true } : null,
    };
    if (k.state === 'countdown') {
      const daysOut = Number(k.daysOut);
      if (!Number.isInteger(daysOut) || daysOut < 1) card = null;
      else {
        const beads = list(k.beads).map((b) => ({ label: String(b?.label ?? ''), state: ['done', 'now', 'day'].includes(b?.state) ? b.state : '' }));
        Object.assign(card, {
          daysOut,
          rollFrom: Number.isInteger(k.rollFrom) ? k.rollFrom : null,
          beads,
          fill: threadFill(beads),
          say: str(k.say),
        });
      }
    }
    if (card && k.state === 'after') card.left = hoursLeft(k.leavesAt, now);
  }

  const stance = day?.stance || null;
  const eased = stance?.eased === true;
  const pushedHere = local.pushed === today;
  let ease = null;
  if (eased && !stance.pushedAnyway && !pushedHere) ease = { state: 'held' };
  else if (pushedHere) ease = { state: 'pushed' };

  const m = fresh && isObj(held.moment) && !off ? held.moment : null;
  let moment = null;
  if (m && str(m.helloId) && (m.size === 'takeover' || m.size === 'line')) {
    moment = m.size === 'takeover'
      ? {
        helloId: m.helloId, size: 'takeover', variant: ['xmas', 'bday'].includes(m.variant) ? m.variant : 'quiet',
        dateLine: str(m.dateLine) || '', title: str(m.title) || '', lines: list(m.lines).map(str).filter(Boolean),
        then: str(m.then), evidence: evidenceOf(m.evidence),
      }
      : {
        helloId: m.helloId, size: 'line', variant: m.variant === 'best' ? 'best' : 'win',
        mark: str(m.mark), title: str(m.title) || '', line: str(m.line) || '', evidence: evidenceOf(m.evidence),
      };
    if (moment.size === 'takeover' && !moment.lines.length) moment = null;
  }
  return { card, ease, moment };
}

/** PURE. The moment for a hello that is landing: the day's own first hello,
 *  not yet shown on this device today. `shown`: { date, ids: [] } kept here. */
export function momentFor({ moment, helloId, today, shown }) {
  if (!moment || !helloId || moment.helloId !== helloId) return null;
  const ids = isObj(shown) && shown.date === today ? list(shown.ids) : [];
  if (ids.includes(helloId)) return null;
  return moment;
}
export function noteMomentShown(shown, today, helloId) {
  const ids = isObj(shown) && shown.date === today ? list(shown.ids) : [];
  return { date: today, ids: ids.includes(helloId) ? ids : [...ids, helloId].slice(-6) };
}

/** PURE. Whether the card should wait for the moment on this device: a
 * takeover for today that has not played here, and no hello said here yet
 * today. Without it the card showed on Home for a second before the moment
 * then settled into it (found in the birthday recording, mockup 150 frame N). */
export const MOMENT_WAIT_MS = 4000;
export function momentAwaits({ moment, today, shown, greetedToday }) {
  if (!moment || moment.size !== 'takeover' || greetedToday) return false;
  const ids = isObj(shown) && shown.date === today ? list(shown.ids) : [];
  return !ids.includes(moment.helloId);
}

/**
 * PURE. Where the day's takeover goes for a hello about to land (his call, 27
 * Dec 2026: opened somewhere other than Home, the moment waits for Home):
 * → 'play'  he is on Home: the moment, now
 *   'wait'  he is on another page: nothing is said, and the hello stays due
 *           until he is next on Home, so the words are never said twice
 *   'owe'   he opened Nova's own page to talk: the words land there, and the
 *           moment plays without them being spoken again when he reaches Home
 *   null    this hello has no takeover left to play on this device
 */
export function momentPlace({ moment, helloId, today, shown, screen }) {
  const m = momentFor({ moment, helloId, today, shown });
  if (!m || m.size !== 'takeover') return null;
  if (screen === 'mission') return 'play';
  return screen === 'voice' ? 'owe' : 'wait';
}
export const OWED_KEY = 'novaos.momentOwed';
/** PURE. The moment owed from Nova's page, or null: only today's, only while
 *  the day still carries it (taken off, or his switch turned off, it is gone). */
export function owedMoment({ moment, owed, today, shown }) {
  if (!isObj(owed) || owed.date !== today) return null;
  const m = momentFor({ moment, helloId: owed.helloId, today, shown });
  return m?.size === 'takeover' ? m : null;
}

/** PURE. The win's island card (mockup 150 frames D and E): gold only for a best. */
export function winNotice(moment, text) {
  if (!moment || moment.size !== 'line') return null;
  return {
    mark: moment.mark, best: moment.variant === 'best', title: moment.title,
    line: str(text) || moment.line,
    evidence: moment.evidence ? `${moment.evidence.lead} ${moment.evidence.text}`.replace(/^From:?\s+/, 'From ') : null,
  };
}

/** PURE. The words of the takeover's line as the mockup sets them: a big
 *  day's wish letter by letter; any other day word by word, one line per sentence. */
export function lineParts(lines) {
  let i = 0; let j = 0;
  return list(lines).map((sentence) => String(sentence).split(' ').filter(Boolean).map((w) => {
    const word = { text: w, i: i++, letters: [...w].map((ch) => ({ ch, j: j++ })) };
    return word;
  }));
}
