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
      // a question with no change behind it is answered in a conversation: a
      // tick here would claim something was filed
      ask: f.hasChange || h || busy[f.key] ? null : () => askCoach(`On my program page you said: ${f.bold} ${f.rest || ''} Help me with this one.`),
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
    weeks: Array.from({ length: b.plannedWeeks }, (_, i) => ({ n: i + 1, state: b.notStarted ? 'ahead' : b.ended || i + 1 < b.week ? 'done' : i + 1 === b.week ? 'now' : 'ahead' })),
    over: b.ended ? { week: b.week } : null,
    line: b.line,
    warn: b.ended,
    ask: b.ended
      ? { text: 'What should the next block be?', run: () => askCoach(`My ${b.plannedWeeks}-week ${b.phase} block from ${b.startedAt} ran to week ${b.week}. What should the next block be?`) }
      : b.notStarted ? { text: 'How should I start it?', run: () => askCoach(`My next ${b.plannedWeeks}-week ${b.phase} block starts on ${b.startedAt}. How should I start it?`) }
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

  // ------------------------------------------------- progress photos --
  const photos = photosModel(app, st, coachHue);

  return {
    program: {
      card,
      photos,
      compare: compareModel(app, st, coachHue),
      page: {
        close,
        goal: { line: p.goal.line, absent: p.goal.absent, chips: p.goal.muscles.map((m) => ({ muscle: m, label: m.charAt(0) + m.slice(1).toLowerCase(), hue: muscleVar(m) })) },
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

// Frame 5: the rail by date for the view he is on, the + that grows open,
// the three view chips, and Compare two (the two he picked, else the first
// and the latest of this view). A photo waiting for its view asks which.
const VIEW_WORDS = { front: 'Front', side: 'Side', back: 'Back' };
const dayWords = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
function photoLabel(p) { return p.blockWeek ? `Week ${p.blockWeek}` : dayWords(p.date); }

function photosModel(app, st, coachHue) {
  const L = st.livePhotos;
  const view = st.photoView || 'front';
  const all = L?.photos || [];
  // oldest to newest along the rail, so it reads as time
  const ofView = all.filter((p) => p.view === view).sort((a, b) => (a.date === b.date ? String(a.addedAt).localeCompare(String(b.addedAt)) : a.date.localeCompare(b.date)));
  const picked = (st.photoPicked || []).filter((id) => ofView.some((p) => p.id === id));
  const pair = picked.length === 2 ? picked : ofView.length >= 2 ? [ofView[0].id, ofView[ofView.length - 1].id] : null;
  const pend = st.photoPending;
  return {
    loading: !L && !st.photosError,
    error: st.photosError ? `Your photos could not be read. ${st.photosError}.` : null,
    view,
    chips: ['front', 'side', 'back'].map((v) => ({ key: v, label: VIEW_WORDS[v], on: v === view, count: all.filter((p) => p.view === v).length, pick: () => app.setPhotoView(v) })),
    rail: ofView.map((p) => {
      const url = st.photoUrls?.[p.id];
      return {
        id: p.id, view: VIEW_WORDS[p.view], label: photoLabel(p),
        sub: `${dayWords(p.date)}${p.weightKg != null ? ` · ${p.weightKg} kg` : ''}`,
        url: url && url !== 'error' ? url : null, failed: url === 'error',
        picked: picked.includes(p.id),
        toggle: () => app.togglePhotoPick(p.id),
        aria: `${VIEW_WORDS[p.view]} photo, ${p.blockWeek ? `week ${p.blockWeek} of the block, ` : ''}${dayWords(p.date)}, ${p.weightKg != null ? `${p.weightKg} kilograms that day` : 'not weighed that day'}${picked.includes(p.id) ? ', picked to compare' : ''}`,
      };
    }),
    empty: L && !ofView.length ? (all.length ? `No ${view} photo yet.` : 'No progress photo yet. They stay in your vault on your Mac, and only you see them in Nova.') : null,
    hint: ofView.length > 2 ? (picked.length === 2 ? 'Comparing the two you picked.' : 'Tap two to compare them, or compare the first and the latest.') : null,
    file: (f) => app.choosePhotoFile(f),
    compare: pair ? () => app.openPhotoCompare(pair) : null,
    pending: pend ? {
      src: pend.dataUrl,
      view: pend.view,
      busy: !!st.photoBusy,
      views: ['front', 'side', 'back'].map((v) => ({ key: v, label: VIEW_WORDS[v], keep: () => app.keepPendingPhoto(v) })),
      cancel: () => app.cancelPendingPhoto(),
    } : null,
    coachHue,
  };
}

// Frame 6: the wipe between the pair (earlier on the left), Coach's eye only
// on his tap, and the line that says what tapping sends.
function compareModel(app, st, coachHue) {
  const cmp = st.photoCompare;
  if (!cmp) return null;
  const all = st.livePhotos?.photos || [];
  const ps = cmp.ids.map((id) => all.find((p) => p.id === id)).filter(Boolean)
    .sort((a, b) => (a.date === b.date ? String(a.addedAt).localeCompare(String(b.addedAt)) : a.date.localeCompare(b.date)));
  const side = (p) => (p ? { id: p.id, label: photoLabel(p), url: st.photoUrls?.[p.id] && st.photoUrls[p.id] !== 'error' ? st.photoUrls[p.id] : null, aria: `${VIEW_WORDS[p.view]} photo, ${photoLabel(p)}, ${dayWords(p.date)}` } : null);
  const look = st.photoLook;
  return {
    close: () => app.closePhotoCompare(),
    before: side(ps[0]),
    after: side(ps[1]),
    coachHue,
    ask: look?.busy ? null : () => app.askCoachAboutPhotos(),
    asked: !!look?.text,
    look: look?.busy ? { busy: true } : look?.error ? { error: look.error } : look?.text ? { text: look.text, when: new Date(look.at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) } : null,
  };
}
