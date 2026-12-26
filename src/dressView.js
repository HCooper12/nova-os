// THE DAY'S DRESS ON THE PHONE (mockup 151 version 2, approved 26 Dec 2026).
// One view model for every Home idiom and the root layer: the look the phone
// holds (the snapshot's `ownAccord` slice, server/lib/dressDay.js), checked
// again by the kit's own validator, with what he did this session folded in
// (took it down, put it back), and the sheet's words. Pure: every rule here
// is tested in src/dressView.test.js. An older server sends no `dress`, and
// this answers null: the app renders exactly as before.

import { validateLook } from './dress/spec.js';

export const DRESS_CHIME_KEY = 'novaos.dressChime';
export const TAIL_HOUR = 5;
// the wish starts to light 2.4 s into the arrival (mockup 151 frame A)
export const CHIME_AT_MS = 2400;
// on a dressed day the moment waits this long after Home dims, so the lights
// have their beat first (mockup 151: lights from .35 s, the moment from 1.3 s)
export const MOMENT_LEAD_MS = 1300;
// with no moment, how long the lights have alone before the rest springs on
export const DRESS_SOLO_MS = 1800;

const isObj = (x) => !!x && typeof x === 'object';
const str = (s) => (typeof s === 'string' && s.trim() ? s.trim() : null);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** PURE. The held dress worn at `now`, or null.
 *  - the copy for today carries today's (or, before 05:00, last night's) dress;
 *  - yesterday's copy, opened after midnight and before 05:00, keeps its own;
 *  - yesterday's copy whose `tomorrow` is today puts tomorrow's look up. */
export function heldDress(held, today, now = new Date()) {
  if (!isObj(held) || !DAY_RE.test(String(today))) return null;
  let d = null;
  if (held.date === today) d = held.dress;
  else if (held.tomorrow?.date === today) d = held.tomorrow.dress;
  if (!d && held.date && held.date < today && now.getHours() < TAIL_HOUR && held.dress?.date === held.date) {
    // the night after: only the one day before today
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yIso = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    if (held.date === yIso) d = held.dress;
  }
  if (!isObj(d)) return null;
  // a dress from before today that is past its 05:00 has come down
  if (d.date && d.date !== today && now.getHours() >= TAIL_HOUR) return null;
  const v = validateLook(d.look);
  if (!v.look) return null;
  return { look: v.look, credit: str(d.credit), takenDown: d.takenDown === true, date: str(d.date) || today };
}

// The sheet's words for each part (frame E draws the Christmas five; the
// others are written the same way from the kit panels' own names).
const ITEMS = {
  lights: {
    'coloured-bulbs': ['A string of coloured lights', 'Across the top of every page'],
    'fairy-lights': ['A string of warm white fairy lights', 'Across the top of every page'],
    bunting: ['Bunting across the top', 'On every page'],
  },
  topper: {
    wreath: ['A wreath on my button', 'With a gold star'],
    candles: ['Five candles round my button', 'Each flame flickering'],
    'sparkler-ring': ['A ring of sparkler rays round my button', null],
  },
  trim: {
    'gold-tinsel': ['Tinsel, a bow and holly', 'On the cards'],
    'rose-ribbon': ['Rose ribbon and confetti', 'On the cards'],
    'silver-stars': ['Silver, with stars', 'On the cards'],
  },
  garland: {
    pine: ['A garland on the tab bar', null],
    'silver-tinsel': ['Silver tinsel on the tab bar', null],
    'candle-lights': ['Candle-warm lights on the tab bar', null],
  },
  backdrop: {
    'summer-night': ['A summer night sky', 'With the Southern Cross'],
    'candle-dusk': ['A candle-warm dusk', 'Plum to amber'],
    fireworks: ['Fireworks over starlight', null],
  },
};
const SHEET_PARTS = ['lights', 'topper', 'trim', 'garland', 'backdrop'];

/** PURE. The sheet (frame E): its title, the line under it, and the
 *  decorations actually in the look. `nightAfter`: it is already the next
 *  day (before 05:00), so it comes down at 5 am, not "tomorrow". */
export function sheetFor(look, credit, { nightAfter = false } = {}) {
  if (!look) return null;
  const title = str(credit) ? credit.replace(/,\s*by Nova\.?$/i, '') : `Dressed for ${look.occasion}`;
  const what = look.lights === 'bunting' ? 'the bunting' : 'the lights';
  const lead = `I put ${what} up while you were asleep. They come down by themselves at 5 am${nightAfter ? '' : ' tomorrow'}.`;
  const items = SHEET_PARTS.map((part) => {
    const w = ITEMS[part]?.[look[part]];
    return w ? { part, label: w[0], sub: w[1] } : null;
  }).filter(Boolean);
  return { title, lead, items };
}

/**
 * PURE. The dress for the app: what the root layer wears and what the card's
 * credit row and the sheet say.
 * `local`: this session's { downDate, upDate } (he took it down / put it back).
 * → { look, credit, date, takenDown, takenHere, sheet } | null
 */
export function dressModel({ held, today, now = new Date(), local = {} }) {
  const d = heldDress(held, today, now);
  if (!d) return null;
  let takenDown = d.takenDown;
  if (local.downDate === d.date) takenDown = true;
  if (local.upDate === d.date) takenDown = false;
  const credit = d.credit || `Dressed for ${d.look.occasion}, by Nova`;
  return {
    look: d.look, credit, date: d.date, takenDown,
    // the receipt shows only where he took it down (frame G), never on a later visit
    takenHere: local.downDate === d.date && local.upDate !== d.date,
    sheet: sheetFor(d.look, credit, { nightAfter: d.date !== today }),
  };
}

/**
 * PURE. The root layer's phase. `arriving` while the day's moment is still to
 * play or playing on this device (the lights first, the furniture waits);
 * `coming-down` while his take-down is acted out; `off` once it is down;
 * else `up`.
 */
export function dressPhase({ model, arriving = false, comingDown = false }) {
  if (!model) return 'off';
  if (comingDown) return 'coming-down';
  if (model.takenDown) return 'off';
  return arriving ? 'arriving' : 'up';
}

/** PURE. Whether today's chime is still to play on this device: once a day. */
export function chimeDue(stored, today, lookId) {
  if (!lookId) return false;
  return !(isObj(stored) && stored.date === today && stored.id === lookId);
}
