import { muscleVar } from '../muscleHue.js';
import { finderOf } from '../glassMarks.js';

// YOUR PROGRAM'S VIEW MODEL (mockup 145, approved 22 Dec 2026). ONE model for
// both Train idioms: the summary page (TrainSummary.jsx) and the classic tabs
// (Workouts.jsx, under cupertino and command) draw the same card and open the
// same page (src/ProgramPage.jsx) from it.
//
// It reshapes the server's one read (GET /api/train/program, lib/
// trainProgram.js) and computes nothing the server owns. Every action is an
// existing app method: the day sheet, a routine page, Coach's chat, the
// rotation order, and decideProgram for a tick or a cross (which sends the
// finding's key; the server files the change it computed, with Undo).
//
// Null off Train, in demo mode (nothing here may be scripted), before the
// routines load, and during a live session.

const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const SHORT = { monday: 'M', tuesday: 'T', wednesday: 'W', thursday: 'T', friday: 'F', saturday: 'S', sunday: 'S' };
const fmt = (n) => Number(n).toLocaleString('en-AU');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function valsProgram(app, ctx, v) {
  const st = app.state;
  if (st.screen !== 'workouts' || ctx.demoMode || !v.usingLiveWorkouts) return { program: null };
  if (st.workoutsView === 'session') return { program: null };
  const p = st.liveTrainProgram || null;
  const coachHue = finderOf('coach').hue;

  // a routine wears its lead muscle's hue, the colour Train's week gives it
  const byId = new Map((v.routinesList || []).map((r) => [r.id, r]));
  const hueOf = (id) => { const m = byId.get(id)?.targetChips?.[0]?.muscle; return m ? muscleVar(m) : 'var(--nv-cy)'; };

  // ---------------------------------------------------------------- card --
  const card = p ? {
    goal: p.goal.line || p.goal.absent,
    facts: p.card.facts,
    note: p.card.note,
    open: () => app.openProgram(),
  } : st.programError ? { error: `Your program could not be read. ${st.programError}.`, open: () => app.openProgram() } : { loading: true };

  if (!st.programOpen) return { program: { card, page: null } };

  // ---------------------------------------------------------------- page --
  const close = () => app.closeProgram();
  const askCoach = (q) => app.leaveProgramThen(() => {
    if (app.state.novaStyle === 'summary') { app.openTrainCoach(); app.doCoach(q); } else { app.setState({ trainTab: 'coach' }); app.doCoach(q); }
  });
  if (!p) return { program: { card, page: { close, loading: !st.programError, error: st.programError ? `Your program could not be read. ${st.programError}.` : null } } };

  const held = st.programHeld || {};
  const busy = st.programBusy || {};
  const rowOf = (f) => {
    const h = held[f.key];
    return {
      key: f.key, kind: f.kind, bold: f.bold, rest: f.rest,
      label: f.label, hasChange: f.hasChange, declineLabel: f.declineLabel,
      state: h ? (h.yes ? 'yes' : 'no') : busy[f.key] ? `busy-${busy[f.key]}` : null,
      yes: h || busy[f.key] ? null : () => app.decideProgram([f], true),
      no: h || busy[f.key] ? null : () => app.decideProgram([f], false),
    };
  };
  // a row he answered stays where it stood, acted out, until the page closes
  const withHeld = (rows, kinds) => {
    const out = rows.map(rowOf);
    for (const [key, h] of Object.entries(held)) {
      if (out.some((r) => r.key === key) || !h.row || !kinds.includes(h.row.kind)) continue;
      out.splice(Math.max(0, Math.min(h.at >= 0 ? h.at : out.length, out.length)), 0, rowOf(h.row));
    }
    return out;
  };

  // the block: its planned weeks joined by a line, then where he really is
  const b = p.block;
  const block = b ? {
    phase: b.phaseWords,
    weeks: Array.from({ length: b.plannedWeeks }, (_, i) => ({ n: i + 1, state: b.ended || i + 1 < b.week ? 'done' : i + 1 === b.week ? 'now' : 'ahead' })),
    over: b.ended ? { week: b.week } : null,
    line: b.line,
    warn: b.ended,
    ask: b.ended
      ? { text: 'What should the next block be?', run: () => askCoach(`My ${b.plannedWeeks}-week ${b.phase} block from ${b.startedAt} ran to week ${b.week}. What should the next block be?`) }
      : { text: 'How is this block going?', run: () => askCoach(`I am in week ${b.week} of my ${b.plannedWeeks}-week ${b.phase} block. How is it going?`) },
  } : null;

  // the rotation as one numbered path
  const rotIds = p.rotation.map((r) => r.id);
  const rotation = {
    count: p.rotation.length,
    rows: p.rotation.map((r) => ({
      id: r.id, n: r.n, name: r.name, hue: hueOf(r.id), liftsLine: r.liftsLine,
      day: r.daysShort.length ? r.daysShort.join(' · ') : null,
      give: !r.daysShort.length && r.suggestDay
        ? () => app.openDayPlan({ date: r.suggestDate, day: r.suggestDay, picked: [r.id] }) : null,
      open: () => app.leaveProgramThen(() => app.openRoutine(r.id)),
      aria: `${r.n}, ${r.name}, ${r.lifts} lift${r.lifts === 1 ? '' : 's'}${r.minutes ? `, about ${r.minutes} minutes` : ''}, ${r.daysShort.length ? r.days.map(cap).join(' and ') : 'no weekday'}`,
    })),
    // his order, kept by the same call Train's Edit uses
    reorder: (ids) => app.orderRoutineTiles(ids),
    ids: rotIds,
    add: () => app.leaveProgramThen(() => { app.setState({ trainTab: 'gym' }); app.startCreateRoutine(); }),
    caption: p.days.line,
  };

  // the steps goal: the days he hit it, as bars against the line
  const s = p.steps;
  const goalPast = (isSteps) => withHeld(p.findings.filter((f) => f.kind === 'goal-past' && !!isSteps === p.overdue.some((t) => f.key.startsWith(`goal-past:${t.id}:`) && t.isSteps)), ['goal-past']);
  const barsOf = (g) => {
    const top = Math.max(g.target * 1.15, ...g.week.map((d) => d.value || 0));
    return g.week.map((d) => ({
      key: d.date, day: SHORT[d.day] || '', state: d.state,
      h: d.state === 'today' || d.state === 'absent' ? null : Math.max(0.05, (d.value || 0) / top),
      line: g.target / top,
      aria: `${cap(d.day)}: ${d.value == null ? (d.today ? 'today, still counting' : 'no count') : `${fmt(d.value)}${d.today ? ', today so far' : d.state === 'met' ? ', met' : ', missed'}`}`,
    }));
  };
  const steps = s.target ? {
    meta: s.targetWords,
    big: s.big,
    absent: s.absent,
    bars: barsOf(s),
    line: s.target,
    rows: goalPast(true),
  } : { absent: s.absent };

  const sets = {
    rings: p.sets.muscles.map((m) => ({ muscle: m.muscle, hue: muscleVar(m.muscle), sets: m.sets, range: m.range, state: m.state, frac: Math.min(1, m.sets / m.range[0]) })),
    caption: p.sets.caption,
    absent: p.sets.absent,
  };

  const pr = p.protein;
  const protein = pr.target ? { meta: `${fmt(pr.target)} g a day`, gap: pr.gap ? pr.line : null, big: pr.big || null, bars: pr.gap ? null : barsOf(pr) } : { absent: pr.absent };

  const coachRows = withHeld(p.coach.rows, ['rotation-no-day', 'days-short', 'block-overrun', 'plateau', 'missed-twice', 'goal-changed']);
  const open = coachRows.filter((r) => r.hasChange && r.yes);
  const coach = {
    hue: coachHue,
    serif: p.coach.serif,
    rows: coachRows,
    yesAll: open.length >= 2 ? { n: open.length, run: () => app.decideProgram(p.coach.rows.filter((f) => open.some((o) => o.key === f.key)), true) } : null,
    talk: () => askCoach(p.coach.rows.length
      ? `On my program page you raised: ${p.coach.rows.map((r) => `${r.bold} ${r.rest || ''}`.trim()).join(' ')} Talk me through it.`
      : 'Look at my program with me. What would you change?'),
  };

  return {
    program: {
      card,
      page: {
        close,
        goal: { line: p.goal.line, absent: p.goal.absent, chips: p.goal.muscles.map((m) => ({ muscle: m, hue: muscleVar(m) })) },
        block,
        rotation,
        steps,
        sets,
        protein,
        otherGoals: goalPast(false),
        coach,
        working: p.working,
        advice: p.advice,
        week: WEEK,
      },
    },
  };
}
