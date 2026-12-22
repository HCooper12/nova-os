// CHEF AND COACH'S LINE ON AN ORDINARY DAY (mockup 147 frames 3 to 5, his yes 23
// Dec 2026). When there is something to decide the card is the server's
// (server/lib/onePlanView.js decisionOf). The rest of the time it is one line and
// one tap, and it is worked out here, because only the phone knows what he
// ticked this second. It took the place of "Right now", which told him his
// pre-workout was next at 11:17 pm on a day he had already trained.
//
// Pure: what today is, the meals on the page, what he has eaten. Null when there
// is nothing true to say.

import { dishTitle, logName } from './dishTitle.js';
import { slotRole } from './mealDay.js';

const r0 = (n) => Math.round(Number(n) || 0);
const fmt = (n) => r0(n).toLocaleString('en-AU');
const plural = (name) => /[^s]s$/i.test(name); // "Rice cakes are next", "Works Burger is next"

/**
 * @param day     { kind:'training'|'rest', state:'planned'|'done'|'rest', session:{name}|null } or null when not known
 * @param tiles   one per slot (fuelSummaryFacts.rotationSlotTiles), `off` on a meal with no place today
 * @param left    { p, kcal } still to eat today, or null when the log cannot say
 */
export function chefCoachLine({ day = null, tiles = [], left = null } = {}) {
  const role = (t) => slotRole(t.slot, t.slotName);
  const S = day?.session?.name || null;
  const done = day?.state === 'done';
  const on = tiles.filter((t) => !t.empty && !t.off);
  // once he has trained, a pre-workout he never had is not "next" any more
  const next = on.find((t) => !t.eaten && !(done && role(t) === 'pre')) || null;
  const meta = day?.kind === 'training' && S ? { text: S, done } : day?.kind === 'rest' ? { text: 'Rest day', done: false } : null;
  if (!next) {
    if (!on.length) return S && !done ? { key: 'session', meta, head: `${S} today.`, cap: 'No meals are planned yet.', log: null } : null;
    const open = tiles.some((t) => t.empty && role(t) === 'meal');
    const head = !left ? 'Everything in the plan is eaten.'
      : left.kcal < 0 ? `The plan is eaten, and the day is ${fmt(-left.kcal)} kcal over.`
        : open ? `Dinner is what is left: ${fmt(left.kcal)} kcal${left.p > 0 ? ` and ${fmt(left.p)} g` : ''}.`
          : `The plan is eaten, with ${fmt(left.kcal)} kcal to spare.`;
    return { key: 'eaten', meta, head, cap: null, log: null };
  }
  const dish = dishTitle(next.name);
  const is = plural(dish) ? 'are' : 'is';
  const noPre = tiles.some((t) => t.off && role(t) === 'pre');
  const head = done ? `${S || 'Training'} is done. ${dish} ${is} next.`
    : S ? (role(next) === 'pre' ? `${S} today. ${dish} before it.` : `${S} today. ${dish} ${is} next.`)
      : day?.kind === 'rest' ? (noPre ? 'Rest day. No pre‑workout, same target.' : `Rest day. ${dish} ${is} next.`)
        : `${dish} ${is} next.`;
  const cap = done && left?.p > 0 && next.p > 0
    ? { b: `${fmt(next.p)} g`, t: ` of the ${fmt(left.p)} g you have left. No rush: the day's total is what counts.` } : null;
  return {
    key: done ? 'after' : day?.kind || 'next', meta, head, cap: next.out ? { b: 'None left', t: ' in the fridge. Cook more, or swap it.' } : cap,
    log: { slot: next.slot, id: next.id, name: next.name, out: !!next.out, label: next.out ? 'Open the recipe' : `Log ${logName(next.name)}` },
    slot: next.slot, canSwap: !!next.canSwap, alt: next.alt?.name || null,
  };
}

/** "today, 1:44 pm", "yesterday, 9:10 am", "Monday, 7:30 am", "9 Dec, 7:30 am" */
export function talkTime(iso, now = new Date()) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const day = (x) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60000) / 86_400_000);
  const gap = day(now) - day(d);
  const h = d.getHours();
  const clock = `${((h + 11) % 12) + 1}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  const word = gap <= 0 ? 'today' : gap === 1 ? 'yesterday' : gap < 7 ? d.toLocaleDateString('en-AU', { weekday: 'long' }) : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  return `${word}, ${clock}`;
}
