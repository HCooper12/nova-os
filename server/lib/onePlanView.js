// THE PLAN, FOR THE SCREEN (mockup 147, his yes 23 Dec 2026). The table Chef and
// Coach share (lib/onePlan.js) read once more for the card on Fuel and Train and
// the sheet behind it: the same figures, with the words that go on the page.
//
// The words are written here and not on the phone so that what he reads and what
// the two of them are told come from one read. What only the phone knows (which
// meal he has ticked this minute) stays there: src/chefCoachCard.js.
//
// Nothing here writes. A figure that is not known is null, and the page says so.

import { dayWords, signOf, PROTEIN_OK, OVER_OK } from './onePlan.js';
import { dishTitle, theDish } from '../../src/dishTitle.js';

const r0 = (n) => Math.round(Number(n) || 0);
const fmt = (n) => r0(n).toLocaleString('en-AU');
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five'];
const LONG = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayNum = (iso) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86_400_000);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const slotWord = (label) => String(label).replace(/^Pre-workout$/i, 'Pre').replace(/^Post-workout$/i, 'Post');

/* --------------------------------------------------------------- the day -- */

/** A kind of day as pieces of a bar: each planned meal, then the dinner that is not planned. */
export function segmentsOf(shape, open) {
  const out = shape.slots.filter((s) => s.state === 'planned' && s.dish?.macros).map((s) => ({ slot: s.key, role: s.role, label: slotWord(s.label), name: s.dish.name, kcal: r0(s.dish.macros.kcal), p: r0(s.dish.macros.p) }));
  if (open && shape.openMeals.length === 1) out.push({ slot: shape.slots.find((s) => s.state === 'open')?.key || 'open', role: 'open', label: 'usual dinner', est: true, kcal: open.kcal, p: open.p });
  return out;
}

/** The same bar with the changes made: a dish swapped in its slot, a slot gone. */
function changedSegments(segments, changes, kind, shape) {
  const dish = (c) => shape.slots.find((s) => s.key === c.slot)?.options.find((o) => o.id === c.recipeId);
  return segments.flatMap((s) => {
    const c = changes.find((x) => x.slot === s.slot && (x.days === 'every' || x.days === kind));
    if (!c || s.est) return [s];
    if (c.op === 'skip') return [];
    const m = c.macros || dish(c)?.macros;
    return [{ ...s, name: c.name, ...(m ? { kcal: r0(m.kcal), p: r0(m.p) } : {}) }];
  });
}

// WHICH DAY THE CARD IS ABOUT: today while there is a day left to eat, else the
// next one of a kind that needs the change.
function subjectOf(plan, kinds, hour) {
  const days = plan.week.filter((d, i) => (i > 0 || hour < 20) && kinds.includes(d.kind));
  const d = days[0] || plan.week.find((x) => kinds.includes(x.kind)) || plan.week[0];
  const gap = dayNum(d.date) - dayNum(plan.date);
  return { date: d.date, short: d.short, kind: d.kind, name: d.session?.name || null, when: gap === 0 ? 'today' : gap === 1 ? 'tomorrow' : `on ${LONG[d.short] || d.short}` };
}

const daysWords = (days) => (days === 'every' ? 'every day' : `on ${days} days`);

/** The one change, as a decision he can take on the card. Null when nothing is asked of him. */
export function decisionOf(plan, { hour = 12 } = {}) {
  const m = plan.move;
  if (!m?.changes?.length || !plan.fix) return null;
  const { shapes, open, targets, fix } = plan;
  const bad = ['training', 'rest'].filter((k) => !['fits', 'unjudged'].includes(shapes[k].verdict.state));
  // the kind of day that misses by the most is the one he is shown
  const by = (k) => { const v = shapes[k].verdict; return v.over || v.under || v.proteinShort * 8; };
  const worst = [...bad].sort((a, b) => by(b) - by(a))[0] || 'training';
  const day = subjectOf(plan, [worst], hour);
  const kind = day.kind;
  const v = shapes[kind].verdict;
  const unit = v.state === 'protein' ? 'p' : 'kcal';
  const target = unit === 'p' ? targets.protein : targets.kcal;
  const before = segmentsOf(shapes[kind], open);
  const after = changedSegments(before, fix.changes, kind, shapes[kind]);
  const total = (xs) => xs.reduce((n, s) => n + s[unit], 0);
  const was = r0(shapes[kind].whole[unit]); const now = r0(fix[kind][unit]);
  const dinner = open && shapes[kind].openMeals.length ? ' once dinner is counted' : '';
  const n = fix.changes.length;
  const thing = day.name || 'your training';
  const afterP = r0(fix[kind].p);
  const holds = !targets.protein || afterP >= targets.protein - PROTEIN_OK;
  return {
    key: m.key, sign: signOf(fix.changes), day, unit, target,
    head: v.state === 'protein' ? `As written, your plan is short on protein${dinner}.` : v.state === 'under' ? `As written, your plan is too small${dinner}.` : `As written, your plan is too big${dinner}.`,
    before: { total: was, segments: before }, after: { total: now, segments: after },
    scale: Math.max(was, now, total(before), target || 0),
    gap: v.state === 'over' ? `${fmt(v.over)} over ${fmt(target)}` : v.state === 'under' ? `${fmt(v.under)} under ${fmt(target)}` : `${fmt(v.proteinShort)} g short of ${fmt(target)} g`,
    fits: unit === 'p' ? `past ${fmt(target)} g` : now > target ? `close to ${fmt(target)}` : `inside ${fmt(target)}`,
    changes: fix.changes.map((c) => ({
      slot: c.slot, op: c.op, days: daysWords(c.days),
      title: c.op === 'skip' ? `Leave out ${theDish(c.was)}` : dishTitle(c.name),
      was: c.op === 'skip' ? null : c.was,
    })),
    coach: holds ? `Protein still lands on ${fmt(afterP)} g, so nothing in ${thing} changes.` : `Protein lands on ${fmt(afterP)} g, ${fmt(targets.protein - afterP)} short, so keep your sets where they are.`,
    yes: n === 1 ? 'Change it' : n === 2 ? 'Change both' : `Change all ${WORDS[n] || n}`,
    done: {
      head: day.name ? `${day.name} ${day.when}, and the day fits.` : `A rest day ${day.when}, and it fits.`,
      title: n === 1 ? 'Changed' : n === 2 ? 'Both changed' : `All ${WORDS[n] || n} changed`,
      sub: `${fmt(fix.training.p)} g of protein on a training day, ${fmt(fix.rest.p)} on a rest day`,
    },
  };
}

/* -------------------------------------------------------- the finish line -- */

/** A date as he would say it from today: "any day now", "next week", "mid January". */
export function whenWords(iso, today) {
  const gap = dayNum(iso) - dayNum(today);
  if (gap <= 3) return 'any day now';
  if (gap <= 10) return 'next week';
  const [, m, d] = iso.split('-').map(Number);
  return `${d <= 10 ? 'early' : d <= 20 ? 'mid' : 'late'} ${MONTHS[m - 1]}`;
}
const endWords = (iso, today) => whenWords(iso, today).replace(/^late /, 'the end of ');

function paceSays(plan) {
  const p = plan.pace; const rate = p.perWeekKg == null ? null : `${Math.abs(p.perWeekKg)} kg a week`;
  if (p.state === 'fast') return `${rate} is past your 1 kg line, so eat a little more this week.`;
  if (p.state === 'on-pace') return Math.abs(p.pct) >= 0.6 ? `${rate} is about as fast as holds muscle.` : `${rate} is on pace.`;
  if (p.state === 'slow') return `${rate} is slow.`;
  if (p.state === 'still') return 'Your weight has held still, so this is at the pace you chose.';
  return 'Too few weigh-ins to know your pace yet, so this is at the pace you chose.';
}

export function finishOf(plan, { weighIns = [] } = {}) {
  const f = plan.finish; const b = plan.bodyFat; const today = plan.date;
  if (plan.phase !== 'cut') {
    return { state: 'none', head: plan.verdict.split('. ')[0].replace(/\.?$/, '.'), cap: null, look: null, road: null };
  }
  if (!f) return { state: 'unknown', head: 'No finish line yet.', cap: 'It needs your body fat. A look at the photo guide is enough, and Nova works out the weight and the weeks.', look: 'Take a look', road: null };
  const from = f.on || today;
  const spread = f.low != null && f.high != null && f.low !== f.high && !f.reached;
  const eye = b?.readPct != null ? 'your body fat was read by eye' : null;
  const head = f.done ? `You are at ${f.far ? f.far.pct : f.pct}%. The cut is over, time to build.`
    : f.reached ? `You are inside your ${f.far ? `${f.far.pct} to ` : ''}${f.pct}% range. Build whenever you like.`
      : `${f.toGoKg} kg to go. ${cap(whenWords(f.by || from, today)).replace(/^(Early|Mid|Late) /, (x) => `Around ${x.toLowerCase()}`)}, then you build.`;
  const cap2 = f.reached
    ? `It rests on ${b?.readPct ?? f.pct}% read by eye${b?.readOn ? ` on ${dayWords(b.readOn)}` : ''}. Look again before your food goes up.`
    : [paceSays(plan), spread ? `It could be ${endWords(addDays(from, f.low * 7), today)} or ${endWords(addDays(from, f.high * 7), today)}${eye ? `: ${eye}` : ''}.` : null].filter(Boolean).join(' ');
  const dots = weighIns.map((w) => ({ kg: w.kg, on: w.on }));
  const start = dots[0] || { kg: f.from, on: f.on };
  return {
    state: f.done ? 'done' : f.reached ? 'inside' : 'going', head, cap: cap2, look: 'Look again',
    road: {
      start: { kg: start.kg, label: `${start.kg} on ${dayWords(start.on || today)}` }, now: f.from, dots,
      near: { kg: f.kg, pct: f.pct }, far: f.far ? { kg: f.far.kg, pct: f.far.pct } : null, span: f.span,
    },
  };
}

/* ---------------------------------------------------------- what it needs -- */

const NEEDS_SHOWN = 6;
export function needsOf(plan) {
  const slotOf = (id) => { for (const k of ['training', 'rest']) { const s = plan.shapes[k].slots.find((x) => x.state === 'planned' && x.dish.id === id); if (s) return s; } return null; };
  return plan.cook.slice(0, NEEDS_SHOWN).map((c) => {
    const s = slotOf(c.recipeId);
    const workout = s && (s.role === 'pre' || s.role === 'post');
    const every = plan.shapes.rest.slots.some((x) => x.key === s?.key && x.state === 'planned');
    const sub = c.stale ? `${c.stale.count} counted on ${dayWords(c.stale.on)}`
      : c.have && !c.short ? `${c.have} in the ${c.frozen ? 'freezer' : 'fridge'}, enough`
        : c.have ? `${c.have} in the ${c.frozen ? 'freezer' : 'fridge'}, ${c.short} to ${c.style === 'buy' ? 'buy' : c.style === 'fresh' ? 'make' : 'cook'}`
          : c.style === 'buy' ? 'to buy'
            : workout || !every ? 'training days only'
              : c.style === 'fresh' ? 'made on the day'
                : c.style === 'cook' ? `${plural(c.batches, 'batch', 'batches')} of ${c.makes}` : 'to cook';
    return {
      recipeId: c.recipeId, name: c.name, title: dishTitle(c.name), slot: s?.key || null, style: c.style, need: c.need, have: c.have, short: c.short,
      makes: c.makes || null, batches: c.batches || null, sub, ask: c.stale ? { count: c.stale.count, on: c.stale.on } : null,
    };
  });
}

/* --------------------------------------------------------- the whole view -- */

const SHORT_HEAD = {
  'losing-fast': () => 'You are losing too fast. Eat a little more this week.',
  'not-dropping': (m) => `${m.rest} ${m.bold}`,
  'steps-short': () => 'Steps came up short two weeks running. That is the next thing.',
  cook: (m) => `${m.bold} ${m.rest}`,
};

/** What matters now, said short, with a line each. For Train, where no meal is drawn. */
export function moveOf(plan) {
  const m = plan.move;
  if (!m) return null;
  const head = SHORT_HEAD[String(m.key).split(':')[0]];
  return { key: m.key, lead: m.lead, head: head ? head(m) : m.bold, chef: m.chef, coach: m.coach, asks: !!m.changes?.length };
}

export function planView(plan, { talk = [], weighIns = [], hour = 12 } = {}) {
  const w0 = plan.week[0];
  const both = (k) => { const s = plan.shapes[k]; return { segments: segmentsOf(s, plan.open), total: s.whole ? s.whole.kcal : s.planned.kcal, off: s.slots.filter((x) => x.state === 'off').map((x) => x.key) }; };
  const shapes = { training: both('training'), rest: both('rest') };
  const top = Math.max(...plan.week.map((d) => shapes[d.kind].total || 0));
  return {
    date: plan.date, phase: plan.phase, targets: plan.targets,
    planned: plan.shapes.training.slots.some((s) => s.state === 'planned'),
    today: { kind: w0.kind, state: w0.state, session: w0.session ? { id: w0.session.id, name: w0.session.name } : null, activeRest: !!w0.activeRest, open: plan.open ? plan.open.kcal : null },
    tomorrow: plan.week[1] ? { kind: plan.week[1].kind, name: plan.week[1].session?.name || null } : null,
    decision: decisionOf(plan, { hour }),
    move: moveOf(plan), quiet: plan.move ? null : 'Nothing needs changing this week.',
    finish: finishOf(plan, { weighIns }),
    week: plan.week.map((d) => ({ date: d.date, short: d.short, today: d.today, kind: d.kind, state: d.state, session: d.session ? { id: d.session.id, name: d.session.name } : null, activeRest: !!d.activeRest })),
    shapes,
    // the bars and the line share one scale: the target with room above it, or
    // the tallest day when the plan runs past that
    weekScale: Math.max((plan.targets.kcal || 0) * 1.1312, top) || 1,
    needs: needsOf(plan),
    passed: plan.passed || null,
    talk: talk.slice(-30).reverse().map((x) => ({ id: x.id, at: x.at, kind: x.kind, from: x.from === 'both' ? 'coach' : x.from, said: x.said, by: x.by, answer: x.answer })),
    failed: plan.failed || [],
    near: OVER_OK,
  };
}

export async function loadPlanView(vaultPath, { now = new Date(), deps = {} } = {}) {
  const { loadOnePlan } = await import('./onePlan.js');
  const { readTalk } = await import('./chefCoach.js');
  const { loadRecentDays, weighInsOf } = await import('./healthData.js');
  const [plan, talk, days] = await Promise.all([
    (deps.plan || (() => loadOnePlan(vaultPath, { now })))(), readTalk(),
    (deps.health || (() => loadRecentDays(28)))().catch(() => []),
  ]);
  return { plan, view: planView(plan, { talk: talk.exchanges, weighIns: weighInsOf(days), hour: now.getHours() }) };
}
