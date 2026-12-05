// THE ANSWER FIRST, THEN "ONE THING FIRST" (his call, 5 Dec 2026).
//
// On 4 Dec his 04:13 turn had its answer's first clip ready 5.5 s after his
// last word and played it at 9.6 s, queued behind the ack and the
// code-written "One thing first: ..." line (design/SPEED-DISPLAY-STUDY.md
// 4.6). His new order for a spoken turn: the ack, then the answer, then the
// line, after the answer's last sentence. It replaces his 29 Oct order (the
// ack, then the line) for spoken turns. Everything else about the line stays:
// one line per turn, a fault he has not heard today ahead of a tier-next
// alert, once per day per fault, an alert said at most once, standby and the
// place rules, firstThingFits, the server's heard list.
//
// What changed with the order is WHEN the line counts as heard. It now waits
// behind a whole answer, and a barge-in, New chat or a new ask can flush it
// before it plays. So the line is marked heard only when its audio starts
// (App.firstThingHeard, from the TTS queue's onStart); a line that was
// flushed is marked nothing and is still due on his next spoken turn.
//
// Pure; App.sayFirstThingAfter decides and speaks, the tests read the rules.
import { dueFirstLine, heardOn } from './firstLine.js';
import { firstThingFits } from './firstThingFit.js';

/**
 * Whether a spoken turn queues its line at this moment.
 *  'acked'    the ack is queued: never (the answer comes first)
 *  'reflex'   the fast answer is queued: yes, it follows the answer
 *  'answered' the model's last sentence is queued: yes, it follows the answer
 *             (an empty answer queued nothing, so it follows the ack)
 *  'failed'   no answer is coming: yes, it follows the ack, as before
 * `due`: the turn still owes it (a stop, a barge-in, New chat or a new ask
 * clears that). `held`: the rest of the answer is not being spoken (he cut
 * into it, or he is adding to his question). `away`: the answer landed while
 * he was gone and is shown, not spoken.
 */
export function firstThingNow(moment, { due = false, held = false, away = false } = {}) {
  if (!due || held || away) return false;
  return moment === 'reflex' || moment === 'answered' || moment === 'failed';
}

/**
 * The one line for this turn, or null: a fault he has not heard today first
 * (it passes standby and every place, as a tier-now alert does), else a
 * tier-next alert not yet said, that does not wait for another place, and
 * fits what he asked about.
 * → { kind: 'fault', id, line, day, alertId? } | { kind: 'alert', id, line } | null
 */
export function pickFirstThing({ faults = [], heardToday = null, alerts = [], hisWords = '', standby = false, now = Date.now() } = {}) {
  const due = dueFirstLine({ faults, heardToday, now });
  if (due) return { kind: 'fault', id: due.id, line: due.line, day: due.day, ...(due.alertId ? { alertId: due.alertId } : {}) };
  if (standby) return null;
  const a = (Array.isArray(alerts) ? alerts : []).find((x) => x && x.tier === 'next' && !x.spokenAt && x.firstThing && !x.waits && x.speak !== false && firstThingFits(x, hisWords));
  return a ? { kind: 'alert', id: a.id, line: a.firstThing } : null;
}

/** The day's heard list once a fault line's audio has started: every list
 *  for that day joined, with this one added. */
export function heardWith(pick, ...lists) {
  const base = heardOn(pick.day, ...lists);
  return { day: pick.day, ids: base.ids.includes(pick.id) ? base.ids : [...base.ids, pick.id] };
}
