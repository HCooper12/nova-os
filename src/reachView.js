// WHAT MOVES EACH LIFT UP (mockup 140, his yes 17 Dec 2026): the words and
// marks for one lift's reach, from the server's answer (server/lib/
// progressionReach.js, the progression rule run on what-if copies of his last
// session). One view model for the routine row, the lift sheet and the live
// card, in both idioms. Nothing here decides what moves a lift: every number
// is the server's, only the wording is made here.

import { fmtKg } from './sessionSummaryFacts.js';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayOf = (iso) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? DAY.format(new Date(`${iso.slice(0, 10)}T12:00:00`)) : null);
const and = (xs) => (xs.length <= 1 ? String(xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const effortOf = (n) => String(Math.round(Number(n) * 10) / 10);
const NUMBER = { 1: 'one', 2: 'two', 3: 'three', 4: 'four' };

// a lift the rule is holding: the reason, in his words where he gave them
function heldView(x) {
  const at = x.weight ? ` at ${fmtKg(x.weight)} kg` : '';
  const day = dayOf(x.held.date);
  const why = x.held.by === 'asked' ? 'you asked Coach to hold it'
    : x.held.by === 'pain' ? `pain you logged${day ? `, ${day}` : ''}`
      : `your note${day ? `, ${day}` : ''}`;
  return { line: `Held${at}: ${why}`, note: x.held.note || null };
}

export function reachFor(x) {
  if (!x) return null;
  if (x.held) return { held: heldView(x) };
  if (!Array.isArray(x.sets) || !x.sets.length || !Number.isFinite(Number(x.to))) return null;
  const top = Number(x.top) || 12;
  const need = Number(x.need) === 1 ? 1 : 2;
  const done = Math.max(0, Math.min(need, Number(x.done) || 0));
  const w = fmtKg(x.weight);
  const to = fmtKg(x.to);
  const tops = x.sets.map(() => top);
  const running = need === 2 ? 'two sessions running' : 'one session';
  const doneWords = done >= need ? `${need === 2 ? 'Both' : 'It is'} done: next time starts at ${to} kg.`
    : done === 1 ? `One so far, ${dayOf(x.lastDate) || 'last time'}.` : need === 2 ? 'None yet.' : 'Not yet.';
  const effort = `effort ${effortOf(x.effort)} or easier`;
  const gate = x.leastLeft != null ? ', with at least a rep left.' : x.left != null ? `, or with ${x.left} reps left.` : '.';
  const logged = (x.lastEffort || []).filter((n) => n != null).map(effortOf);
  const lastDay = dayOf(x.lastDate);
  return {
    held: null,
    bars: x.sets.map((n) => ({ n: Math.min(top, Math.max(0, Number(n) || 0)), of: top })),
    to,
    weight: w,
    dots: { on: done, of: need },
    label: `last time ${and(x.sets)} of ${top} at ${w} kg. ${and(tops)}, ${running}, moves it to ${to} kg${done && done < need ? '. One of the two is done' : done >= need ? '. Done: it moves next time' : ''}`,
    sheet: {
      to,
      sets: x.sets.map((n, i) => ({ label: `Set ${i + 1}`, n: Math.min(top, Math.max(0, Number(n) || 0)), of: top, from: Number(n) > 0 ? String(n) : '—', met: Number(n) >= top })),
      sessions: `${need === 2 ? 'Two sessions running' : 'One session'} at ${w} kg. ${doneWords}`,
      effort,
      gate: ` on the hardest set${gate}`,
      last: lastDay ? `Last time, ${lastDay}: ${logged.length ? `effort ${and(logged)}` : 'no effort logged'}.` : '',
      label: `To move up to ${to} kilograms: ${x.sets.map((n, i) => `set ${i + 1}, ${Number(n) || 0} of ${top}${i === 0 ? ' last time' : ''}`).join('; ')}. ${need === 2 ? 'Two sessions running' : 'One session'}, at ${w} kilograms, ${effort}`,
    },
    // the live card: nothing once it is earned (the session already starts
    // at the new weight)
    live: done >= need ? null : {
      reps: tops.join(', '),
      times: need === 1 ? 'once' : done === 1 ? 'once more' : 'twice',
      to: `${to} kg`,
      dots: { on: done, of: need },
      label: `To move up: ${and(tops)}, ${need === 1 ? 'this time' : done === 1 ? 'this time' : 'here and next time'}, moves it to ${to} kilograms`,
    },
  };
}

// The rule, said once at the top of a routine's lifts, when at least one of
// them has a line. "12 on every set" when the lifts share a top, the top of
// the range when they do not.
export function reachRuleFor(rule, reaches) {
  const live = (reaches || []).filter((x) => x && !x.held && Number.isFinite(Number(x.to)));
  if (!rule || !live.length) return null;
  const tops = new Set(live.map((x) => x.top));
  const what = tops.size === 1 ? `${[...tops][0]} on every set` : 'The top of the range on every set';
  const n = Number(rule.sessions) || 2;
  return {
    lead: `${what}, ${n === 1 ? 'one session' : `${NUMBER[n] || n} sessions running`},`,
    rest: ` at effort ${effortOf(rule.effort)} or easier, moves a lift up ${fmtKg(rule.stepKg)} kg. Each bar is a set from last time.`,
    dots: { on: 0, of: n },
  };
}
