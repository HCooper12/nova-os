import { inRotation } from '../rotationRule.js';
import { todayLines, todayPlanFor } from '../trainToday.js';
import { isPaused, sessionMinutes } from '../sessionClock.js';
import { musclesNamed, muscleVar } from '../muscleHue.js';
import { coachSuggestions, suggestionsSummary } from '../coachSuggestions.js';
import { coachWeekRows } from '../coachWeek.js';
import { weekData } from '../data.js';
import { bubble } from './shared.js';
import { providerNote } from '../conversationSync.js';
import { ROTATION_SLOT_DEFS } from './valsRecipes.js';
import { dtf } from './fmt.js';
import { vtStyle } from '../vtName.js';
import { doneTodayCard, dayDoneMarks } from '../doneToday.js';
import { liveRecord } from '../sessionSummaryFacts.js';
import { secondaryFor } from '../muscleCredit.js';
import { NON_VOLUME } from '../muscleTaxonomy.js';
import { daysUntil } from '../carryoverDue.js';
import { joinsSession } from '../makeupJoin.js';
import { bodyWeekModel } from './bodyWeekModel.js';
import { reachFor } from '../reachView.js';

// The next N days (today → today+N) as {iso, short} for day pickers.
function nextDays(n) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const short = i === 1 ? 'Tomorrow' : dtf('en-GB', { weekday: 'long' }).format(d);
    out.push({ iso, short });
  }
  return out;
}

// Workouts (Train) domain: live routines/schedule/sessions/history and the
// exercise picker, plus the demo-mode mock plan + Coach chat.
// Adds to ctx: usingLiveWorkouts, liveRoutines, todayRoutine.
export function valsWorkouts(app, ctx) {
  const st = app.state;

  // the redesigned TODAY pane (TrainToday.jsx) — one overview object, and
  // actions that route into flows that already exist (begin the scheduled
  // routine; feed cards open the Coach with the question pre-asked)
  const overview = st.liveTrainOverview || null;
  const overviewRoutine = overview?.today
    ? (st.liveWorkoutRoutines || []).find((r) => r.id === overview.today.routineId) || null
    : null;
  // a PARKED session must surface instantly, everywhere — from device
  // state alone, never waiting on the snapshot ("takes longer than I'd
  // like to refresh so I can resume", 19 Aug)
  const parked = st.workoutSession && st.workoutsView !== 'session' ? {
    name: st.workoutSession.routineName,
    done: st.workoutSession.exercises.reduce((n, e2) => n + e2.sets.filter((s2) => s2.done).length, 0),
    go: () => app.setState({ trainTab: 'gym', workoutsView: 'session' }),
  } : null;
  // THE WHOLE DAY (his report, 3 Oct): several sessions are each named, in
  // the order done, with the day's totals once. "+ 2 more today" hid his
  // main session behind the last make-up. One session keeps the simple card.
  // TWO WORKOUTS TODAY (mockup 104): the ones not yet done, in his order;
  // Begin asks which first. Null on an ordinary day.
  const todayPlanRoutines = (() => {
    const left = (overview?.todayPlan || []).filter((p) => !p.done)
      .map((p) => (st.liveWorkoutRoutines || []).find((r) => r.id === p.routineId)).filter(Boolean);
    return (overview?.todayPlan || []).length >= 2 && left.length ? left : null;
  })();
  const doneCard = doneTodayCard(overview?.doneToday);
  const todayIsoDate = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const trainToday = {
    o: overview,
    // the body map (mockup 137), the same model Summary's Train page reads
    body: bodyWeekModel(app, overview, { idiom: 'cupertino', askCoach: (q) => { app.setState({ trainTab: 'coach' }); app.doCoach(q); } }),
    // the day so far, the same card the Gym tab shows (3 Oct)
    done: doneCard,
    resume: parked,
    actions: {
      // MAKE-UP DAY: start the leftovers themselves, or drop back to the plan
      beginMakeup: overview?.makeup ? () => {
        const co = (st.liveCarryovers || []).find((c) => c.id === overview.makeup.id) || overview.makeup;
        app.setState({ trainTab: 'gym' });
        app.startCarryoverSession(co);
      } : null,
      clearMakeup: overview?.makeup ? () => app.clearMakeupDay(todayIsoDate) : null,
      // BEGIN lands you in the logger; feed cards land you in the Coach
      // with the question already asked — every card is a doorway
      begin: todayPlanRoutines ? (ev) => app.beginDayPlan(todayPlanRoutines, ev && { x: ev.clientX, y: ev.clientY })
        : overviewRoutine ? () => { app.setState({ trainTab: 'gym' }); app.startWorkoutSession(overviewRoutine); } : null,
      // the plateau card now opens a VERDICT first — evidence before advice
      askPlateau: (name) => app.openVerdict('stalled', name),
      askTired: () => app.openVerdict('tired'),
      askPeak: () => app.openVerdict('peak'),
      askVolume: (muscles) => { app.setState({ trainTab: 'coach' }); app.doCoach(`My weekly sets for ${muscles} are under target for my goal — how should I add volume?`); },
      // a question in his words, straight to the Coach tab (the planned week's
      // "talk this week through" carries its own figures)
      askCoach: (question) => { app.setState({ trainTab: 'coach' }); app.doCoach(question); },
      // a ranges card waiting: Coach's changes, where it sits first
      reviewRanges: () => app.openCoachSuggestions(),
      // the Coach's open program ask: take it, or say no. Either way it
      // stops asking — an answered question is answered.
      applyCoachAsk: (recordId, fix, proposal) => app.openCoachApply({ recordId, fix, proposal }),
      applyFocusFix: (fix, proposal) => app.openCoachApply({ fix, proposal }),
      dismissCoachAsk: (recordId) => app.resolveCoachAsk(recordId, false),
      discussCoachAsk: (recordId) => app.discussCoachSuggestion(recordId),
    },
  };
  // the three-surface structure from the mockup. A live workout DEFAULTS
  // to GYM but never locks him there — consulting the Coach mid-session is
  // the whole point of a coach ("can't switch tabs during a workout" was
  // his bug report, 19 Aug). The session lives in state; leaving the tab
  // parks it, the LIVE chip on GYM leads back.
  const trainTab = st.trainTab || (st.workoutSession ? 'gym' : (overview ? 'today' : 'gym'));
  // starter chips — the mockup's quick-replies, composed from LIVE signals
  // so they're always worth tapping (never canned filler)
  const coachChips = (() => {
    const chips = [];
    const o = overview;
    // sentence case in the vals (§2b rule 3) — Command's CSS uppercases; an
    // ALL-CAPS literal rendered literally under Apple was finding 8
    if (o?.momentum?.plateau) chips.push({ label: `Why is ${o.momentum.plateau.name.split(' (')[0]} stalled?`, tone: 'warn', q: `Why is my ${o.momentum.plateau.name} stalled, and what's the fix?` });
    const under = (o?.volume || []).filter((v2) => v2.goalMuscle && v2.sets < v2.target).map((v2) => v2.muscle);
    if (under.length) chips.push({ label: `Add ${under[0].toLowerCase()} volume`, tone: 'gold', q: `My ${under.join(' and ')} volume is under target for my goal — restructure my week to fix it.` });
    if (o?.deload?.advise) chips.push({ label: 'Should I deload today?', tone: 'warn', q: 'Recovery flagged a deload — how should I adjust today, exactly?' });
    if (o?.today) chips.push({ label: `Plan today's ${o.today.name}`, tone: null, q: `Walk me into today's ${o.today.name} — what matters most this session?` });
    chips.push({ label: 'Review my week', tone: null, q: 'Review my training week — volume, effort, anything drifting.' });
    return chips.slice(0, 4).map((c) => ({ label: c.label, tone: c.tone, go: () => app.doCoach(c.q) }));
  })();
  // the Coach tab's empty log is not a void: the week the Coach is reading
  const coachWeek = coachWeekRows(overview?.volume);
  const trainTabs = [
    { key: 'today', label: 'TODAY' },
    { key: 'gym', label: 'GYM', live: !!st.workoutSession }, // ● a session is running — the way back
    { key: 'coach', label: 'COACH' },
  ].map((t) => ({ ...t, on: trainTab === t.key, go: () => app.setState({ trainTab: t.key }) }));

  const plan = st.plan || app.basePlan;
  const week = weekData.map(d => {
    const s = d[2];
    return { day: d[0], label: d[1], style: { flex: '1', minWidth: '62px', textAlign: 'center', padding: '10px 6px', borderRadius: '10px',
      border: s === 'today' ? '1px solid color-mix(in srgb, var(--nv-cy) 45%, transparent)' : '1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)',
      background: s === 'today' ? 'color-mix(in srgb, var(--nv-cy) 07%, transparent)' : 'rgba(0,0,0,.18)',
      color: s === 'today' ? 'var(--nv-cy)' : s === 'skip' ? 'color-mix(in srgb, var(--nv-warn) 85%, transparent)' : 'color-mix(in srgb, var(--nv-ink) 55%, transparent)',
      boxShadow: s === 'today' ? '0 0 24px -8px color-mix(in srgb, var(--nv-cy) 50%, transparent)' : 'none' } };
  });

  // workouts — live (real routines/history in Wiki/Health) or mock, depending on Settings connection
  const usingLiveWorkouts = !!st.liveWorkoutRoutines;
  const liveRoutines = st.liveWorkoutRoutines || [];
  const liveSchedule = st.liveWorkoutSchedule || {};
  const liveWeekdays = st.liveWorkoutWeekdays || ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const WEEKDAY_SHORT = { monday: 'MON', tuesday: 'TUE', wednesday: 'WED', thursday: 'THU', friday: 'FRI', saturday: 'SAT', sunday: 'SUN' };
  const todayWeekday = WEEKDAY_NAMES[new Date().getDay()];

  // Pushed-forward exercises change what a day actually holds — the plan
  // must say so. Map each upcoming weekday to its date and overlay any
  // carry-over landing there ("Pull + Push round-up · 3").
  const dateForWeekday = (day) => {
    const target = WEEKDAY_NAMES.indexOf(day);
    const d = new Date();
    d.setDate(d.getDate() + ((target - d.getDay()) + 7) % 7); // today or the next occurrence
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const carryoversByDate = new Map();
  for (const c of (st.liveCarryovers || [])) {
    carryoversByDate.set(c.forDate, [...(carryoversByDate.get(c.forDate) || []), c]);
  }

  // a routine's colour is its lead muscle's (the week's capsules, mockup 101)
  function routineHue(r) {
    if (!r) return 'var(--nv-cy)';
    const lead = targetSummary(r.exercises || []).chips.find((c) => c.muscle !== 'Unmapped');
    return lead ? muscleVar(lead.muscle) : 'var(--nv-cy)';
  }
  const estMin = (n) => Math.round(((Number(n) || 0) * 8 + 4) / 5) * 5;

  const weekStrip = liveWeekdays.map((day) => {
    const routineId = liveSchedule[day] || '';
    const isToday = day === todayWeekday;
    const dayCarryovers = carryoversByDate.get(dateForWeekday(day)) || [];
    const carryoverNote = dayCarryovers.length
      ? `+ ${dayCarryovers.map((c) => `${c.sourceRoutineName} round-up · ${c.exercises.length}`).join(' & ')}`
      : null;
    // MAKE-UP DAY — declared while planning the week: this DATE finishes a
    // prior session instead of running the scheduled one.
    const dayDate = dateForWeekday(day);
    const plannedMakeup = dayCarryovers.find((c) => c.plannedAs === 'day') || null;
    // A MAKE-UP FINISHED TODAY STAYS TODAY'S FOCUS (his report, 26 Sep). The
    // carry-over row is removed when the session is filed, and the date fell
    // straight back to the weekday template ("the calendar has defaulted back
    // to leg day"). The filed session is the record, so the day reads from it.
    // (3 Oct) the LATEST make-up filed today, read from the sessions in the
    // order done; madeUp[0] is the same answer from an older server
    const finished = isToday && !plannedMakeup
      ? (() => {
        const s = [...(overview?.doneToday?.sessions || [])].reverse().find((x) => x.madeUp);
        return s ? { routineId: s.madeUp.routineId, routineName: s.madeUp.routineName, exerciseCount: s.exerciseCount, leftOff: (s.leftOff || []).length }
          : (overview?.doneToday?.madeUp || [])[0] || null;
      })()
      : null;
    const dayMakeup = plannedMakeup || (finished
      ? { sourceRoutineId: finished.routineId, sourceRoutineName: finished.routineName, exercises: new Array(finished.exerciseCount).fill(null), done: true, leftOff: finished.leftOff || 0 }
      : null);
    // EVERYTHING DONE ON THIS DAY (his report, 3 Oct): the make-ups he
    // finished and any session beside them, each its own tick. Only today's
    // record rides the overview, so only today's row can say it.
    const doneMarks = isToday ? dayDoneMarks(overview?.doneToday) : [];
    // A carry-over written without an id identifies by NAME (see the merge
    // rule in workoutCarryover.js), so the select falls back to the name or it
    // would show a make-up day as blank and silently re-write the template on
    // the next touch.
    const makeupRoutineId = dayMakeup
      ? (dayMakeup.sourceRoutineId
        || liveRoutines.find((r) => r.name === dayMakeup.sourceRoutineName)?.id
        || '')
      : '';
    // THE DAY SHEET (mockup 104): what the sheet opens with ticked — the
    // date's two-a-day record, else the make-up, else the weekday's value
    const dayPlan = (st.liveDayPlans || []).find((p) => p.date === dayDate && (p.routineIds || []).length >= 2) || null;
    const planIds = dayPlan ? dayPlan.routineIds.filter((id) => liveRoutines.some((r) => r.id === id)) : [];
    // (mockup 128) every make-up waiting for this date is ticked beside the
    // day's workout; a make-up DAY is the date's whole plan, so it stands alone
    const carryPicks = dayCarryovers.map((c) => `carry:${c.id}`);
    const base = planIds.length >= 2 ? planIds : plannedMakeup ? [] : [routineId];
    const picked = [...(carryPicks.length && base.length === 1 && base[0] === '' ? [] : base), ...carryPicks];
    const planNames = planIds.length >= 2 ? planIds.map((id) => liveRoutines.find((r) => r.id === id)?.name).filter(Boolean) : null;
    return {
      day, dayLabel: WEEKDAY_SHORT[day], isToday, carryoverNote,
      date: dayDate,
      // the date's own plan when it holds two or more (that date only)
      planNames,
      planHues: planIds.length >= 2 ? planIds.map((id) => routineHue(liveRoutines.find((r) => r.id === id))) : null,
      openPlan: () => app.openDayPlan({ date: dayDate, day, picked }),
      makeup: dayMakeup ? { sourceRoutineName: dayMakeup.sourceRoutineName, count: dayMakeup.exercises.length, sourceDate: dayMakeup.sourceDate || null, done: !!dayMakeup.done,
        leftOff: dayMakeup.leftOff ? `${dayMakeup.leftOff} left off` : null } : null,
      doneMarks,
      style: { flex: '1', minWidth: '62px', textAlign: 'center', padding: '10px 6px', borderRadius: '10px',
        border: isToday ? '1px solid color-mix(in srgb, var(--nv-cy) 45%, transparent)' : '1px solid color-mix(in srgb, var(--nv-ink) 08%, transparent)',
        background: isToday ? 'color-mix(in srgb, var(--nv-cy) 07%, transparent)' : 'rgba(0,0,0,.18)',
        boxShadow: isToday ? '0 0 24px -8px color-mix(in srgb, var(--nv-cy) 50%, transparent)' : 'none' },
      labelColor: isToday ? 'var(--nv-cy)' : 'color-mix(in srgb, var(--nv-ink) 55%, transparent)',
      // ONE CONTROL, ONE ANSWER (his report, 22 Sep). A make-up used to be a
      // SECOND select stacked under this one, so a day could be set to Push
      // and ALSO be a make-up — which is what made Nova brief him with two
      // facts ("a push day plus a makeup session") for one day's training. He
      // was working around it by editing the WEEKDAY TEMPLATE to match the
      // make-up, which changes every future Monday to fix one Tuesday.
      //
      // A make-up is now just another focus. The weekday template is left
      // alone; the make-up is a per-DATE override, which is what it always
      // was — this only stops asking him to say it in two places.
      value: dayMakeup ? `makeup:${makeupRoutineId}` : routineId,
      onChange: (e) => {
        const val = e.target.value || '';
        if (val.startsWith('makeup:')) { app.markMakeupDay(dayDate, val.slice(7)); return; }
        // leaving a make-up: drop the override BEFORE the template is written,
        // or the date keeps finishing a session he has just stopped planning
        if (plannedMakeup) app.clearMakeupDay(dayDate);
        app.assignScheduleDay(day, val || null);
      },
      options: [
        { value: '', label: 'Rest' },
        { value: 'active-rest', label: 'Active rest' },
        ...liveRoutines.map((r) => ({ value: r.id, label: r.name })),
        ...liveRoutines.map((r) => ({ value: `makeup:${r.id}`, label: `Make-up · finish ${r.name}` })),
      ]
        // a make-up he FINISHED today is not an instruction any more: the
        // chosen option says it was done, not "finish" (3 Oct)
        .map((o) => (dayMakeup?.done && o.value === `makeup:${makeupRoutineId}` ? { ...o, label: `Made up ${dayMakeup.sourceRoutineName}` } : o)),
    };
  });

  // THE DAY SHEET'S MODEL (mockup 104), one for both idioms. Choice overload:
  // what is ticked, then his most-done routines, to five, with Active rest
  // and Rest; everything else (the other routines and the make-ups) behind
  // Show all.
  const dayPlanSheet = (() => {
    const sh = st.dayPlanSheet;
    if (!sh) return null;
    const picked = sh.picked || [];
    const dateLabel = dtf('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).format(new Date(`${sh.date}T12:00:00`));
    const dayName = dtf('en-GB', { weekday: 'long' }).format(new Date(`${sh.date}T12:00:00`));
    const opt = (value, label, meta, hue, extra = {}) => {
      const k = picked.indexOf(value);
      return { value, label, meta, hue, on: k >= 0, order: k >= 0 && picked.filter((x) => liveRoutines.some((r) => r.id === x)).length > 1 ? picked.filter((x) => liveRoutines.some((r) => r.id === x)).indexOf(value) + 1 || null : null, toggle: () => app.toggleDayPlanPick(value), ...extra };
    };
    const routineOpt = (r) => opt(r.id, r.name, `${r.exercises.length} lift${r.exercises.length === 1 ? '' : 's'}${r.exercises.length ? ` · ${estMin(r.exercises.length)} min` : ''}`, routineHue(r));
    const pickedRoutines = picked.map((id) => liveRoutines.find((r) => r.id === id)).filter(Boolean);
    // HIS ROTATION LEADS (mockup 128, frame 4): the routines his week uses,
    // in week order, by the same rule as Train's tiles (his own show/hide
    // first, then the plan); the rest wait behind Show all with the
    // "finish an earlier session" make-up days. (27 Oct: the sheet's button
    // is pinned below the list, so Show all can never push it off screen.)
    const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    const live = liveRoutines.filter((r) => !r.archived);
    const daysOf = (id) => WEEK.filter((d) => liveSchedule[d] === id);
    const inUse = (r) => inRotation(r, daysOf(r.id).length > 0);
    const rank = (r) => (Number.isFinite(r.rotationRank) ? r.rotationRank : Infinity);
    const first = (r) => { const d = daysOf(r.id)[0]; return d ? WEEK.indexOf(d) : 99; };
    const rotation = live.filter(inUse).sort((a, b) => rank(a) - rank(b) || first(a) - first(b));
    const leadPool = rotation.length ? rotation : live;
    const lead = [...pickedRoutines, ...leadPool.filter((r) => !picked.includes(r.id))];
    const rest = liveRoutines.filter((r) => !lead.includes(r));
    // MAKE-UPS WAITING: every carry-over, ticked when it is this date's. A
    // tick moves one here; an untick on its own date drops it (with Undo).
    const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const dueWord = (iso) => {
      if (iso === today) return 'due today';
      const when = dtf('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${iso}T12:00:00`));
      return iso < today ? `was due ${when}` : `due ${when}`;
    };
    const carries = [...(st.liveCarryovers || [])].sort((a, b) => (a.forDate < b.forDate ? -1 : a.forDate > b.forDate ? 1 : 0));
    const carryOpts = carries.map((c) => {
      const names = (c.exercises || []).map((e) => e.name);
      const shown = names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', ');
      const src = liveRoutines.find((r) => r.id === c.sourceRoutineId) || liveRoutines.find((r) => r.name === c.sourceRoutineName);
      return opt(`carry:${c.id}`, `${c.sourceRoutineName} make-up`, `${names.length} lift${names.length === 1 ? '' : 's'}`, routineHue(src), { small: `${shown} · ${dueWord(c.forDate)}`, makeup: true });
    });
    const makeups = liveRoutines.map((r) => opt(`makeup:${r.id}`, `Finish ${r.name}`, 'make-up', routineHue(r)));
    const anyMakeupOn = makeups.some((m) => m.on);
    const more = [...rest.map(routineOpt), ...makeups];
    const pickedCarries = picked.filter((x) => String(x).startsWith('carry:')).map((x) => carries.find((c) => `carry:${c.id}` === x)).filter(Boolean);
    const several = pickedRoutines.length >= 2;
    const template = liveSchedule[sh.day] || null;
    // the day in his words, and its minutes: a joined make-up adds its lifts
    // to the one workout; anything else runs on its own
    const single = pickedRoutines.length === 1 ? pickedRoutines[0] : null;
    const joining = single ? pickedCarries.filter(joinsSession) : [];
    const apart = pickedCarries.filter((c) => !joining.includes(c));
    const joinedN = joining.reduce((n, c) => n + c.exercises.length, 0);
    const minutes = (single ? estMin(single.exercises.length + joinedN) : pickedRoutines.reduce((n, r) => n + estMin(r.exercises.length), 0))
      + apart.reduce((n, c) => n + estMin(c.exercises.length), 0);
    const carryWords = [
      ...(joining.length ? [`${joining.map((c, i) => `${i ? c.exercises.length : `${c.exercises.length} lift${c.exercises.length === 1 ? '' : 's'}`} from ${c.sourceRoutineName}`).join(' and ')} at the end`] : []),
      ...apart.map((c) => `the ${c.sourceRoutineName} make-up`),
    ].join(', then ');
    const planWord = several ? 'Two or more are for this date only. Your weekly plan stays as it is.'
      : single && single.id !== template ? `${single.name} sets every ${dayName}.` : 'Your weekly plan stays as it is.';
    const sub = pickedRoutines.length && pickedCarries.length ? `${pickedRoutines.map((r) => r.name).join(', then ')}, then ${carryWords}. ${planWord}`
      : pickedRoutines.length ? (several ? planWord : `One workout sets every ${dayName}. Tick a second and the pair is for this date only.`)
        : pickedCarries.length ? `Just the make-up: ${dayName} becomes a make-up day.`
          : `One workout sets every ${dayName}. Tick a second and the pair is for this date only.`;
    return {
      title: dateLabel,
      sub,
      options: [
        ...lead.map(routineOpt),
        opt('active-rest', 'Active rest', 'a walk counts', 'var(--nv-good)'),
        opt('', 'Rest', '', 'var(--nv-ink40)'),
        ...(st.dayPlanSheet.showAll || anyMakeupOn ? more : []),
      ],
      makeups: carryOpts,
      showAll: more.length && !(st.dayPlanSheet.showAll || anyMakeupOn) ? {
        label: 'Show all · finish an earlier session',
        go: () => app.showAllDayPlan(),
      } : null,
      commitLabel: pickedRoutines.length ? `Plan ${dayName} · ${minutes} min`
        : anyMakeupOn || pickedCarries.length ? `Plan ${dayName} · make-up` : picked.includes('active-rest') ? `Plan ${dayName} · active rest` : `Plan ${dayName} · rest`,
      commit: () => app.commitDayPlan(),
      close: () => app.closeDayPlan(),
    };
  })();

  // EDIT MODE ON A ROUTINE PAGE (mockup 104). One model for both idioms:
  // the title as a draft (saved on Done), each lift with its handle, steppers,
  // swap, note and remove, and the page's tools. Every write leaves Undo
  // (App.editRoutine).
  const editRoutineModel = (() => {
    const r = usingLiveWorkouts ? liveRoutines.find((x) => x.id === st.openRoutineId) || null : null;
    if (!r) return null;
    const editing = st.routineEditing === r.id;
    return {
      on: editing,
      start: () => app.startRoutineEdit(),
      done: () => app.finishRoutineEdit(),
      name: editing ? st.routineEditName : r.name,
      was: editing && st.routineEditName.trim() && st.routineEditName.trim() !== r.name ? `was "${r.name}"` : null,
      setName: (e) => app.setRoutineEditName(e),
      sub: `${r.exercises.length} lift${r.exercises.length === 1 ? '' : 's'} · about ${estMin(r.exercises.length)} min`,
      rows: r.exercises.map((e, i) => ({
        id: e.exerciseId,
        name: e.name,
        tag: e.note || e.muscleGroup || 'Muscle not mapped',
        hasNote: !!e.note,
        note: e.note || '',
        hue: muscleVar(e.muscleGroup),
        sets: e.targetSets,
        reps: e.targetRepsLow === e.targetRepsHigh ? `${e.targetRepsLow}` : `${e.targetRepsLow}–${e.targetRepsHigh}`,
        unit: e.trackingType === 'weight_time' || e.trackingType === 'bodyweight_time' ? 'sec' : 'reps',
        index: i,
        up: i > 0 ? () => app.moveExerciseTo(e.exerciseId, i - 1) : null,
        down: i < r.exercises.length - 1 ? () => app.moveExerciseTo(e.exerciseId, i + 1) : null,
        moveTo: (to) => app.moveExerciseTo(e.exerciseId, to),
        setsLess: e.targetSets > 1 ? () => app.stepRoutineEntry(e.exerciseId, 'sets', -1) : null,
        setsMore: e.targetSets < 12 ? () => app.stepRoutineEntry(e.exerciseId, 'sets', 1) : null,
        repsLess: e.targetRepsLow > 1 ? () => app.stepRoutineEntry(e.exerciseId, 'reps', -1) : null,
        repsMore: () => app.stepRoutineEntry(e.exerciseId, 'reps', 1),
        swap: () => app.openSwapPicker(e.exerciseId),
        remove: () => app.removeRoutineEntry(e.exerciseId),
        noteOpen: st.routineEditNote === e.exerciseId,
        openNote: () => app.setState({ routineEditNote: st.routineEditNote === e.exerciseId ? null : e.exerciseId }),
        saveNote: (text) => app.setRoutineEntryNote(e.exerciseId, text),
      })),
      add: () => app.openExercisePicker(),
      duplicate: () => app.duplicateRoutine(),
      create: () => app.newRoutineFromEdit(),
    };
  })();

  const routinesList = liveRoutines.map((r) => ({
    id: r.id,
    name: r.name,
    exercisesPreview: r.exercises.length
      ? r.exercises.slice(0, 3).map((e) => e.name).join(', ') + (r.exercises.length > 3 ? ` +${r.exercises.length - 3} more` : '')
      : 'No exercises yet',
    // what it trains, before he commits to it
    // what the routine trains, one chip per muscle in ITS OWN HUE (Session C,
    // 22 Sep): the screen colours each from src/muscleHue.js rather than
    // painting the whole line cyan
    targetChips: targetSummary(r.exercises).chips.length ? targetSummary(r.exercises).chips : null,
    completedCount: r.completedCount,
    onOpen: () => app.openRoutine(r.id),
    // spec #13: hold a routine card for its secondary actions
    onLongPress: ({ x, y }) => app.openContextMenu({
      x, y, title: r.name.toUpperCase(),
      items: [
        { label: 'Start session', hint: `${r.exercises.length} exercises`, onSelect: () => app.startWorkoutSession(r) },
        { label: 'Open & edit', onSelect: () => app.openRoutine(r.id) },
        { label: 'History', hint: `${r.completedCount}×`, onSelect: () => app.openWorkoutHistory(r.id) },
        { label: 'Ask Coach about it', onSelect: () => { app.setState({ trainTab: 'coach' }); app.doCoach(`Review my ${r.name} routine — structure, order, anything to change?`); } },
      ],
    }),
  }));

  // WHAT THIS SESSION TRAINS — he asked to see what each exercise targets
  // BEFORE starting, and every pre-start surface showed names only. The
  // routine's own exercises already carry muscleGroup from the server (the
  // same field the weekly volume bars are counted from), so this is a read of
  // an existing truth, not a second source for it. An exercise the library
  // has not mapped reads UNMAPPED rather than being folded into a muscle it
  // might not train.
  function targetSummary(exercises = []) {
    const counts = new Map();
    const rows = [];
    for (const e of exercises) {
      const muscle = String(e.muscleGroup || '').trim() || 'Unmapped';
      counts.set(muscle, (counts.get(muscle) || 0) + 1);
      // what else it trains (src/muscleCredit.js), from the routine's own
      // resolved entry: the same list the weekly counts credit at ½
      rows.push({ name: e.name, muscle, also: muscle === 'Unmapped' ? [] : secondaryFor(e) });
    }
    const chips = [...counts.entries()]
      .map(([muscle, count]) => ({ muscle, count }))
      // most-trained first, alphabetical to break ties so the row never
      // reshuffles between renders
      .sort((a, b) => b.count - a.count || a.muscle.localeCompare(b.muscle));
    return { chips, rows };
  }

  // The mockup's GYM hero: today's card, front and centre — the day's most
  // important action must never hide behind a routine tile. Rest days say
  // so honestly (with the recovery focus when one exists) instead of
  // pretending there's a session to start.
  // DONE TODAY LEADS (his report, 26 Sep): a finished make-up used to leave
  // this card offering the weekday template as if the day were untouched.
  // What was filed today comes first; the scheduled session stays reachable
  // beneath it, because a make-up sits beside the schedule (his 9 Sep rule).
  const doneToday = doneCard; // the whole day — see doneCard above
  const gymHero = (() => {
    if (!usingLiveWorkouts || st.workoutSession) return null;
    const o = overview;
    if (!o) return null;
    if (o.restDay) {
      return { rest: true, done: doneToday, focusText: (o.focus && o.focus.kind === 'rest') ? o.focus.text : 'Active rest — move, don’t load. The week’s work lands while you recover.' };
    }
    if (!o.today) return null;
    const r = liveRoutines.find((x) => x.id === o.today.routineId);
    const estMin = Math.round((o.today.exerciseCount * 8 + 4) / 5) * 5;
    const summary = targetSummary(r?.exercises || []);
    return {
      rest: false,
      done: doneToday,
      name: o.today.name,
      meta: `${o.today.exerciseCount} exercises · ~${estMin} min${o.today.lastVolume ? ` · last time ${o.today.lastVolume.toLocaleString()} kg` : ''}`,
      begin: todayPlanRoutines ? (ev) => app.beginDayPlan(todayPlanRoutines, ev && { x: ev.clientX, y: ev.clientY })
        : r ? () => app.startWorkoutSession(r) : null,
      // a two-a-day names both, in order (mockup 104)
      planLine: overview?.todayPlan?.length >= 2 ? overview.todayPlan.map((p) => `${p.done ? '✓ ' : ''}${p.name}`).join(', then ') : null,
      // TODAY ONLY: what the Coach card he approved changes in this session
      todayOnly: r && todayPlanFor(st.liveTrainToday, r.id) ? todayLines(st.liveTrainToday) : null,
      // absent when the routine can't be resolved — an empty chip row would
      // read as "this session trains nothing"
      targets: summary.chips.length ? summary.chips : null,
      targetRows: summary.rows.length ? summary.rows : null,
      targetsOpen: !!st.gymTargetsOpen,
      toggleTargets: () => app.setState({ gymTargetsOpen: !st.gymTargetsOpen }),
    };
  })();

  const openRoutine = usingLiveWorkouts ? liveRoutines.find((r) => r.id === st.openRoutineId) || null : null;
  const isTimeTracking = (tt) => tt === 'weight_time' || tt === 'bodyweight_time';
  const isBodyweightTracking = (tt) => tt === 'bodyweight_reps' || tt === 'bodyweight_time';
  const targetUnit = (tt) => isTimeTracking(tt) ? 'sec' : 'reps';
  const formatSet = (tt, s) => {
    if (tt === 'bodyweight_reps') return `${s.reps} reps`;
    if (tt === 'bodyweight_time') return `${s.reps}s`;
    if (tt === 'weight_time') return `${s.weight}kg×${s.reps}s`;
    if (tt === 'weighted_bodyweight_reps') return `BW+${s.weight}kg×${s.reps}`;
    return `${s.weight}kg×${s.reps}`;
  };
  const setsLabel = (tt, sets) => sets && sets.length ? sets.map((s) => formatSet(tt, s)).join(', ') : 'Not yet performed';

  const progressions = st.liveWorkoutProgressions || {};
  // 'quality' carries no number on purpose — the prescription IS the focus
  // (tempo/control), so a chip reading "+0KG" would be nonsense
  const coachChipLabel = (c) => c ? (c.kind === 'outgrown' ? 'COACH: OUTGROWN →' : c.kind === 'quality' ? 'COACH: HOLD & CONTROL' : c.kind === 'weight' ? `COACH +${c.delta}KG` : `COACH +${c.delta} REP`) : null;
  // an OUTGROWN chip is a doorway, not a number: tapping it opens the Coach
  // with the prescription-change conversation already started
  const coachChipAsk = (c, name) => (c && c.kind === 'outgrown')
    ? () => { app.setState({ trainTab: 'coach' }); app.doCoach(`My ${name} has outgrown its rep target (${c.evidence}) — propose the concrete change: weighted, a harder variation from my library, or new targets. Make the case.`); }
    : null;

  // THE COACH'S REASONING, MID-SESSION (7 Sep 2026). His report: the note is
  // readable on the routine overview and gone the instant he taps Start —
  // the cockpit had the chip and put the reasoning in a `title` tooltip,
  // which does not exist on a phone. This builds the sheet: what the Coach
  // decided, why, what the evidence was, and what it means for the next
  // session — plus a way to argue with it, because a prescription he cannot
  // question is one he will silently ignore.
  const coachSheet = (name, coach, added, extra = []) => {
    if (!coach && !added) return null;
    const lines = [];
    if (coach) {
      const what = coach.kind === 'outgrown' ? 'You have outgrown this rep target.'
        : coach.kind === 'quality' ? 'Hold this weight and clean the reps up.'
        : coach.kind === 'weight' ? `Step up ${coach.delta}kg.`
        : coach.kind === 'reps' ? `Add ${coach.delta} rep${coach.delta === 1 ? '' : 's'} at this weight.` : 'A change is proposed.';
      lines.push(what);
      // the quality prescription IS the focus line — the most useful sentence
      if (coach.focus) lines.push(coach.focus);
      if (coach.evidence) lines.push(`Evidence: ${coach.evidence}`);
      lines.push(coach.kind === 'quality'
        ? 'Nothing prefills a jump until the reps are clean — the step is yours to take.'
        : 'Next session prefills the step up.');
    }
    if (added) {
      lines.push(`Coach put this lift in your routine${added.startWeightKg ? ` and suggests starting ~${added.startWeightKg}kg` : ''}.`);
      if (added.why) lines.push(added.why);
    }
    return ({ x, y }) => app.openContextMenu({
      x, y,
      title: `COACH · ${name.toUpperCase()}`,
      note: lines.join('\n\n'),
      items: [
        ...extra,
        { label: 'Ask Coach about this', hint: 'opens the conversation', onSelect: () => { app.setState({ trainTab: 'coach' }); app.doCoach(`Mid-session on ${name}: ${coach?.evidence || added?.why || 'talk me through the prescription'} — why this, and what should I actually do with the next set?`); } },
      ],
    });
  };

  const routineDetailExercises = openRoutine ? openRoutine.exercises.map((e, i, arr) => ({
    exerciseId: e.exerciseId,
    name: e.name,
    onOpen: () => app.openExerciseCard(e.name),
    muscleGroup: e.muscleGroup,
    also: secondaryFor(e), // the routine entry carries the library's resolved list
    trackingType: e.trackingType,
    targetUnit: targetUnit(e.trackingType),
    targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh,
    coachAdded: e.coachAdded ? { why: e.coachAdded.why, startWeightKg: e.coachAdded.startWeightKg } : null,
    // WHAT MOVES IT UP (mockup 140): the same view model the Summary row reads
    reach: reachFor((st.liveWorkoutReach || {})[`${openRoutine.id}:${e.exerciseId}`]),
    coachLabel: coachChipLabel(progressions[`${openRoutine.id}:${e.exerciseId}`]),
    coachEvidence: progressions[`${openRoutine.id}:${e.exerciseId}`]?.evidence || null,
    coachOpen: coachSheet(e.name, progressions[`${openRoutine.id}:${e.exerciseId}`], e.coachAdded),
    // FORM CHECK reachable without starting a session — reviewing last
    // night's clip on the couch is the same feature as doing it in the rack
    formCheckOpen: () => app.openFormCheck(e.exerciseId, e.name),
    formCheck: st.formCheck?.exerciseId === e.exerciseId ? {
      exerciseName: st.formCheck.exerciseName,
      protocol: st.formCheck.protocol || [],
      rubric: st.formCheck.rubric,
      stage: st.formCheck.stage,
      busy: ['uploading', 'checking the clip', 'cutting frames', 'reading the set', 'filing the review'].includes(st.formCheck.stage),
      error: st.formCheck.error,
      result: st.formCheck.result,
      refused: st.formCheck.stage === 'refused',
      done: st.formCheck.stage === 'done',
      pick: (ev) => app.submitFormCheckClip(ev.target.files, null),
      close: () => app.closeFormCheck(),
      openInbox: () => { app.closeFormCheck(); app.navigate('inbox'); },
    } : null,
    lastLabel: setsLabel(e.trackingType, e.lastSets),
    canMoveUp: i > 0, canMoveDown: i < arr.length - 1,
    onMoveUp: () => app.moveExerciseInRoutine(e.exerciseId, -1),
    onMoveDown: () => app.moveExerciseInRoutine(e.exerciseId, 1),
    onRemove: () => app.removeExerciseFromRoutine(e.exerciseId),
    onTargetSetsBlur: (ev) => app.setExerciseTarget(e.exerciseId, 'targetSets', ev.target.value),
    onTargetLowBlur: (ev) => app.setExerciseTarget(e.exerciseId, 'targetRepsLow', ev.target.value),
    onTargetHighBlur: (ev) => app.setExerciseTarget(e.exerciseId, 'targetRepsHigh', ev.target.value),
  })) : [];

  const pickerQuery = st.exercisePickerQuery.trim().toLowerCase();
  const pickerMuscle = st.exercisePickerMuscle;
  const pickerMode = st.exercisePickerMode || 'routine';
  const libraryExercises = st.liveWorkoutExercises || [];
  const exercisesById = new Map(libraryExercises.map((e) => [e.id, e]));
  // 'routine' mode hides what the TEMPLATE already has; 'session' mode
  // hides what is already logged THIS session — a different exclusion, so
  // he never gets offered a duplicate in either context
  const alreadyInRoutine = new Set((openRoutine?.exercises || []).map((e) => e.exerciseId));
  const alreadyInSession = new Set((st.workoutSession?.exercises || []).map((e) => e.exerciseId));
  const pickerExclude = pickerMode === 'session' ? alreadyInSession : alreadyInRoutine;
  const exercisePickerResults = libraryExercises
    .filter((e) => !pickerExclude.has(e.id))
    .filter((e) => pickerMuscle === 'Any' || e.muscleGroup === pickerMuscle)
    .filter((e) => !pickerQuery || e.name.toLowerCase().includes(pickerQuery))
    .slice(0, 60)
    .map((e) => ({ id: e.id, name: e.name, muscleGroup: e.muscleGroup, onAdd: () => (pickerMode === 'session' ? app.addExerciseToSession(e.id) : app.addExerciseToRoutine(e.id)),
      // hold to see the lift — anatomy, 3D figure, cues, form video, history
      onOpen: () => app.openExerciseCard(e.name) }));
  // choice overload (mockup 102): with nothing typed and no muscle chosen,
  // eight lifts he actually did lately, this session's muscles first; the
  // full library sits behind Show all. Fewer than three recents → the
  // full list, since a short list of one is no help.
  const pickerGroups = new Set(((pickerMode === 'session' ? st.workoutSession?.exercises : openRoutine?.exercises) || [])
    .map((e) => (exercisesById.get(e.exerciseId) || {}).muscleGroup).filter(Boolean));
  const pickerRecent = libraryExercises
    .filter((e) => e.lastDate && !pickerExclude.has(e.id))
    .sort((a, b) => (pickerGroups.has(b.muscleGroup) - pickerGroups.has(a.muscleGroup)) || b.lastDate.localeCompare(a.lastDate))
    .slice(0, 8);
  const pickerShort = !st.exercisePickerShowAll && !pickerQuery && pickerMuscle === 'Any' && pickerRecent.length >= 3;
  // cached formatters (fmt.js): a toLocaleDateString per row built a new
  // Intl formatter each time (fluidity audit, 2 Nov 2026)
  const pickerToday = Date.parse(dtf('en-CA', {}).format(new Date()));
  const pickerWhen = (d) => {
    const days = Math.round((pickerToday - Date.parse(d)) / 864e5);
    return days <= 0 ? 'Today' : days < 7 ? dtf('en-AU', { weekday: 'short' }).format(new Date(d + 'T12:00:00')) : `${Math.round(days / 7)} wk ago`;
  };
  const exercisePickerRecent = pickerShort ? pickerRecent.map((e) => ({
    id: e.id, name: e.name, muscleGroup: e.muscleGroup,
    lastLabel: `${pickerWhen(e.lastDate)}${e.lastTopKg ? ` · ${e.lastTopKg} kg` : ''}`,
    onAdd: () => (pickerMode === 'session' ? app.addExerciseToSession(e.id) : app.addExerciseToRoutine(e.id)),
    onOpen: () => app.openExerciseCard(e.name),
  })) : null;
  const exercisePickerExactMatch = libraryExercises.some((e) => e.name.toLowerCase() === pickerQuery);
  const exercisePickerShowCreate = pickerQuery.length > 0 && !exercisePickerExactMatch;
  const TRACKING_TYPE_LABEL = { weight_reps: 'Weight × Reps', bodyweight_reps: 'Bodyweight × Reps', weight_time: 'Weight × Time', bodyweight_time: 'Bodyweight × Time', weighted_bodyweight_reps: 'Weighted Bodyweight × Reps' };

  const session = st.workoutSession;
  const DELT_PAIN = ['Shoulder', 'Neck', 'Elbow'];
  const PAIN_AREAS = {
    Chest: ['Shoulder', 'Elbow', 'Wrist'], 'Front Delts': DELT_PAIN, 'Side Delts': DELT_PAIN, 'Rear Delts': DELT_PAIN,
    Triceps: ['Elbow', 'Shoulder', 'Wrist'],
    Lats: ['Shoulder', 'Elbow', 'Lower back'], 'Upper Back': ['Upper back', 'Shoulder', 'Elbow'], Traps: ['Neck', 'Upper back', 'Shoulder'],
    'Lower Back': ['Lower back', 'Hip', 'Hamstring'],
    Biceps: ['Elbow', 'Forearm', 'Shoulder'], Forearms: ['Forearm', 'Wrist', 'Elbow'], Grip: ['Forearm', 'Wrist', 'Shoulder'],
    Quads: ['Knee', 'Hip', 'Lower back'], Hamstrings: ['Hamstring', 'Knee', 'Lower back'], Glutes: ['Hip', 'Lower back', 'Glute'],
    Adductors: ['Groin', 'Hip', 'Knee'], Abductors: ['Hip', 'Glute', 'Knee'],
    Calves: ['Calf', 'Ankle', 'Achilles'], Abs: ['Lower back', 'Hip'], 'Full Body': ['Lower back', 'Knee', 'Shoulder'],
  };
  const PAIN_OTHER = ['Neck', 'Upper back', 'Lower back', 'Hip', 'Knee', 'Ankle', 'Foot', 'Groin', 'Hamstring', 'Achilles'];
  const pain = st.sessionPain || null;
  const libraryById = new Map(libraryExercises.map((x) => [x.id, x]));
  // the same scope the summary idiom keys its records by, so a record shown
  // under one style never replays on a switch to the other
  const sessionScope = session ? String(session.startedAt ?? `${session.routineId}:${session.routineName}`) : '';
  const sessionExercises = session ? session.exercises.map((e, exIdx) => ({
    exerciseId: e.exerciseId, name: e.name, trackingType: e.trackingType,
    // THE SET THAT WOULD BE A RECORD (15 Oct, his ask: the summary session's
    // banner on his phone's session too). The one decider both idioms call
    // (sessionSummaryFacts.liveRecord): his best before today at the
    // resolution shown, provisional until Save. Un-ticking the set recomputes
    // it away; a heavier set is a new key and plays its own moment.
    record: liveRecord({
      sets: e.sets, best: st.sessionBests?.[e.exerciseId] || null, trackingType: e.trackingType,
      exIdx, name: e.name, scope: sessionScope,
      hue: muscleVar(libraryById.get(e.exerciseId)?.muscleGroup || e.muscleGroup || 'Other'),
    }),
    // the anatomy card (3D figure, muscles, cues, history) — a visible chip
    // now, not a long-press nobody could find
    //
    // THE ROW HANDS THE SHEET ITS OWN NAME rather than both ends deriving one.
    // Four different surfaces open this sheet and all key by NAME, so a shared
    // `ex-<name>` would collide the moment two of them rendered at once — and a
    // duplicate name does not just drop its own morph, it ABORTS THE WHOLE
    // TRANSITION (InvalidStateError, measured in Safari 26.5). Passing the key
    // makes that impossible to get wrong: only the surface that was tapped can
    // name the thing being tapped. `exerciseId` is unique per session — it is
    // already the React key for this row.
    vtKey: `session:${e.exerciseId}`,
    vtStyle: vtStyle('ex', `session:${e.exerciseId}`, st.exerciseSheet?.vtKey),
    onOpen: () => app.openExerciseCard(e.name, `session:${e.exerciseId}`),
    // THE LIBRARY IS THE AUTHORITY, not the copy frozen into the session when
    // it started. The weekly volume is counted server-side from the library
    // (groupOf.get(exerciseId)), so the note beside the exercise must read
    // from the same place — otherwise it would reassure him about a number
    // it isn't actually describing.
    muscleGroup: libraryById.get(e.exerciseId)?.muscleGroup || e.muscleGroup || 'Other',
    // what else it trains, from the same library entry the counts read
    also: secondaryFor(libraryById.get(e.exerciseId) || e),
    // when its sets count for nothing, the note says why (src/muscleCredit.js):
    // a non-volume filing, or a lift not audited yet
    volumeNote: libraryById.get(e.exerciseId)?.audit === 'pending' ? 'not audited, not counted'
      : NON_VOLUME.has(libraryById.get(e.exerciseId)?.muscleGroup || e.muscleGroup) ? 'not volume' : null,
    // ▶ FORM — on EVERY lift (the mockup's contract). Curated link when
    // one is filed; otherwise an honest, deterministic technique search —
    // never a dead chip, never a pretend curation.
    formUrl: libraryById.get(e.exerciseId)?.resourceUrl
      || `https://www.youtube.com/results?search_query=${encodeURIComponent(`${e.name} form technique`)}`,
    formCurated: !!libraryById.get(e.exerciseId)?.resourceUrl,
    // spec #13: hold the exercise header for its secondary actions
    onLongPress: ({ x, y }) => app.openContextMenu({
      x, y, title: e.name.toUpperCase(),
      items: [
        libraryById.get(e.exerciseId)?.resourceUrl
          ? { label: '▶ Form video', hint: 'curated', onSelect: () => window.open(libraryById.get(e.exerciseId).resourceUrl, '_blank', 'noopener') }
          : { label: 'Find me a form video', hint: 'Coach curates', onSelect: () => { app.setState({ trainTab: 'coach' }); app.doCoach(`Find the best form video for ${e.name} (from a reputable coach) and propose saving it to the exercise.`); } },
        { label: e.anomaly ? 'Unflag anomaly' : 'Flag anomaly — off day', onSelect: () => app.updateSessionExerciseField(exIdx, 'anomaly', !e.anomaly) },
        { label: 'Report pain', danger: true, onSelect: () => app.setState({ sessionPain: { exIdx, area: null, side: null, when: null, detail: '' } }) },
        { label: e.skipped ? 'Un-skip today' : 'Skip today', onSelect: () => app.toggleSessionExerciseSkipped(exIdx) },
        { label: 'Form check — film this set', hint: 'read rep by rep', onSelect: () => app.openFormCheck(e.exerciseId, e.name) },
        { label: 'Ask Coach about this lift', onSelect: () => { app.setState({ trainTab: 'coach' }); app.doCoach(`Mid-session — talk me through ${e.name}: cues, common mistakes, and what matters most for my goals.`); } },
        // only an EXTRA (this-session-only) exercise can be pulled out
        // whole — a programmed one is skipped, never deleted
        ...(e.adhoc ? [{ label: 'Remove — this session only', danger: true, onSelect: () => app.removeExerciseFromSession(exIdx) }] : []),
      ],
    }),
    // FORM CHECK — the visible door, beside the pain chip, on the lift he is
    // standing over. Opening it states the protocol BEFORE he films.
    formCheckOpen: () => app.openFormCheck(e.exerciseId, e.name),
    formCheck: st.formCheck?.exerciseId === e.exerciseId ? {
      exerciseName: st.formCheck.exerciseName,
      protocol: st.formCheck.protocol || [],
      rubric: st.formCheck.rubric,
      stage: st.formCheck.stage,
      busy: ['uploading', 'checking the clip', 'cutting frames', 'reading the set', 'filing the review'].includes(st.formCheck.stage),
      error: st.formCheck.error,
      result: st.formCheck.result,
      refused: st.formCheck.stage === 'refused',
      done: st.formCheck.stage === 'done',
      pick: (ev) => app.submitFormCheckClip(ev.target.files, st.workoutSession?.id || null),
      close: () => app.closeFormCheck(),
      openInbox: () => { app.closeFormCheck(); app.navigate('inbox'); },
    } : null,
    coachLabel: coachChipLabel(e.coach), coachEvidence: e.coach?.evidence || null,
    coachAsk: coachChipAsk(e.coach, e.name),
    // tapping the chip mid-session opens the full reasoning, not a tooltip
    coachOpen: coachSheet(e.name, e.coach, e.coachAdded, e.coach?.kind === 'outgrown'
      ? [{ label: 'Propose the change', hint: 'Coach rewrites the target', onSelect: () => { app.setState({ trainTab: 'coach' }); app.doCoach(`My ${e.name} has outgrown its rep target (${e.coach.evidence}) — propose the concrete change: weighted, a harder variation, or a new rep range.`); } }]
      : []),
    // Coach-added lifts were visible on the overview and invisible here
    coachAdded: e.coachAdded ? { why: e.coachAdded.why, startWeightKg: e.coachAdded.startWeightKg } : null,
    weightHint: e.weightHint || null,
    // last session, verbatim — so a coach-raised prefill is a visible choice,
    // not a silent replacement of what he actually lifted
    lastLabel: e.last?.sets?.length ? `Last${e.last.date ? ` (${e.last.date})` : ''}: ${e.last.sets.map((s) => `${s.weight || 0}×${s.reps || 0}`).join(', ')}` : null,
    focusNote: e.focusNote || null,
    // WHAT MOVES IT UP (mockup 140): the Summary live card's line, same model
    reachLive: e.skipped || e.adhoc || e.todayOnly ? null : reachFor((st.liveWorkoutReach || {})[`${session.routineId}:${e.exerciseId}`])?.live || null,
    adhoc: !!e.adhoc, // this session only — his 21-Aug ask, a temporary extra lift
    todayOnly: e.todayOnly || null, // a Coach card he said yes to, for this session only (src/trainToday.js)
    isTime: isTimeTracking(e.trackingType), isBodyweight: isBodyweightTracking(e.trackingType),
    weightLabel: e.trackingType === 'weighted_bodyweight_reps' ? '+KG' : 'KG',
    amountLabel: isTimeTracking(e.trackingType) ? 'SEC' : 'REPS',
    targetLabel: `Target: ${e.targetSets} × ${e.targetRepsLow}-${e.targetRepsHigh} ${targetUnit(e.trackingType)}`,
    onAddSet: () => app.addSessionSet(exIdx),
    // dropped for today only — the program is untouched, tap again to undo
    skipped: !!e.skipped,
    onToggleSkip: () => app.toggleSessionExerciseSkipped(exIdx),
    // cockpit fields
    note: e.note || '',
    onNote: (ev) => app.updateSessionExerciseField(exIdx, 'note', typeof ev === 'string' ? ev : ev.target.value),
    anomaly: !!e.anomaly,
    toggleAnomaly: () => app.updateSessionExerciseField(exIdx, 'anomaly', !e.anomaly),
    painLogged: e.pain || null,
    painOpen: pain?.exIdx === exIdx,
    openPain: () => app.setState({ sessionPain: { exIdx, area: null, side: null, when: null, detail: '' } }),
    closePain: () => app.setState({ sessionPain: null }),
    painAreas: PAIN_AREAS[e.muscleGroup] || ['Shoulder', 'Elbow', 'Knee'],
    painOther: PAIN_OTHER,
    painState: pain?.exIdx === exIdx ? pain : null,
    setPainField: (field) => (val) => app.setState({ sessionPain: { ...st.sessionPain, [field]: val } }),
    submitPain: () => app.askPainCoach(exIdx),
    sets: e.sets.map((s, setIdx) => ({
      weight: s.weight, reps: s.reps, rpe: s.rpe || '', done: s.done,
      rir: s.rir ?? '',
      onRir: (ev) => app.updateSessionSet(exIdx, setIdx, 'rir', typeof ev === 'string' ? ev : ev.target.value),
      setType: s.setType || 'working',
      cycleType: () => app.updateSessionSet(exIdx, setIdx, 'setType', (s.setType === 'warmup' ? 'working' : s.setType === 'drop' ? 'warmup' : s.setType === 'backoff' ? 'drop' : 'backoff')),
      // accept a plain string (LocalInput) as well as an event (anything
      // still passing one) — the set fields are local-echo inputs now
      onWeight: (ev) => app.updateSessionSet(exIdx, setIdx, 'weight', typeof ev === 'string' ? ev : ev.target.value),
      onReps: (ev) => app.updateSessionSet(exIdx, setIdx, 'reps', typeof ev === 'string' ? ev : ev.target.value),
      onRpe: (ev) => app.updateSessionSet(exIdx, setIdx, 'rpe', typeof ev === 'string' ? ev : ev.target.value),
      onToggleDone: () => app.toggleSessionSetDone(exIdx, setIdx),
      onRemove: () => app.removeSessionSet(exIdx, setIdx),
      canRemove: e.sets.length > 1,
    })),
  })) : [];

  const historySessions = (st.liveWorkoutHistory || []).map((s) => ({
    id: s.id,
    date: s.date,
    totalSets: s.exercises.reduce((n, e) => n + e.sets.length, 0),
    totalVolume: Math.round(s.exercises.reduce((v, e) => v + e.sets.reduce((sv, set) => sv + set.weight * set.reps, 0), 0)),
    exercises: s.exercises.map((e) => ({ name: e.name, setsLabel: setsLabel((exercisesById.get(e.exerciseId) || {}).trackingType || 'weight_reps', e.sets) })),
    coachSaid: s.coachSaid || null, // the Coach's reaction, where the session was logged (server: debriefMemory)
    cutShort: s.cutShort || null,
    // finished with no Mac: it is in the history he will have, not yet filed
    // (outboxOverlay.js); edit and delete wait until it is a real session
    queued: !!s.queued,
    onEdit: () => app.editHistorySession(s),
    deleteConfirm: st.sessionDeleteConfirmId === s.id,
    requestDelete: () => app.setState({ sessionDeleteConfirmId: s.id }),
    cancelDelete: () => app.setState({ sessionDeleteConfirmId: null }),
    confirmDelete: () => { app.setState({ sessionDeleteConfirmId: null }); app.deleteHistorySession(s.id); },
  }));
  const historyRoutine = liveRoutines.find((r) => r.id === st.historyRoutineId);
  const todayRoutineId = liveSchedule[todayWeekday];
  const todayActiveRest = todayRoutineId === 'active-rest';
  const todayRoutine = todayRoutineId && !todayActiveRest ? liveRoutines.find((r) => r.id === todayRoutineId) : null;

  // shared with valsMission (workout card + suggested focus)
  Object.assign(ctx, { usingLiveWorkouts, liveRoutines, todayRoutine, todayActiveRest });

  // COACH'S SUGGESTIONS (25 Sep 2026, his ask) — every waiting Coach change
  // as a card at the top of the Coach tab, and one line under Today and Gym
  // that leads there. The cards come from coachSuggestions.js (records +
  // his real routines); an answered card stays on screen from its snapshot
  // until its tick has drawn and it has folded away.
  const coachDeck = (() => {
    const live = coachSuggestions(st.liveInbox?.items || [], { routines: liveRoutines, schedule: st.liveWorkoutSchedule || {} });
    const anim = st.coachSug || {};
    const liveIds = new Set(live.map((c) => c.id));
    const cards = [...live];
    for (const [id, a] of Object.entries(anim)) {
      if (liveIds.has(id) || !a.card || a.state === 'gone') continue;
      cards.splice(Math.min(a.index ?? cards.length, cards.length), 0, a.card);
    }
    if (!cards.length) return null;
    const view = cards.map((c) => {
      const a = anim[c.id];
      const state = a?.state && a.state !== 'gone' ? a.state : (st.coachDiscuss === c.id ? 'discussing' : 'open');
      const ex = c.diff?.exercise || c.diff?.from || (c.diff?.moves?.[0] ? { muscle: c.diff.moves[0].muscle } : null);
      return {
        ...c,
        state,
        error: a?.error || null,
        hue: ex?.muscle ? muscleVar(ex.muscle) : 'var(--nv-cy)',
        where: c.routine ? `${c.routine.name}${c.routine.days.length ? ` · ${c.routine.days.join(', ')}` : ''}` : (c.diff?.type === 'schedule' ? 'Your week' : 'Your program'),
        yes: () => app.answerCoachSuggestion(c.id, 'yes'),
        no: () => app.answerCoachSuggestion(c.id, 'no'),
        discuss: () => app.discussCoachSuggestion(c.id),
      };
    });
    const waiting = view.filter((c) => c.state === 'open' || c.state === 'discussing' || c.state === 'error');
    // answered this visit — unless its record is waiting again, when it is
    // simply waiting (counted once, not twice)
    const answered = Object.entries(anim).filter(([id, a]) => a.verdict && !(liveIds.has(id) && a.state === 'gone')).map(([, a]) => a);
    const allable = waiting.filter((c) => c.via === 'approve');
    return {
      cards: view,
      waiting: waiting.length,
      where: suggestionsSummary(waiting.length ? waiting : view)?.where || '',
      rail: [
        ...answered.map((a) => (a.state === 'working' || a.state === 'declining' ? 'busy' : a.verdict === 'yes' ? 'yes' : 'no')),
        ...waiting.map(() => 'wait'),
      ],
      canAll: allable.length > 1,
      allLabel: `Yes to all ${allable.length}`,
      yesAll: () => app.answerAllCoachSuggestions(),
    };
  })();
  const coachBanner = coachDeck && coachDeck.waiting > 0 ? {
    count: coachDeck.waiting,
    // a ranges card waiting leads the banner (31 Oct 2026)
    title: coachDeck.cards.some((c) => c.kind === 'ranges' && (c.state === 'open' || c.state === 'discussing' || c.state === 'error'))
      ? 'Coach proposed your weekly ranges — review'
      : `${coachDeck.waiting} change${coachDeck.waiting === 1 ? '' : 's'} from Coach`,
    where: coachDeck.where,
    go: () => app.openCoachSuggestions(),
  } : null;
  const discussing = st.coachDiscuss ? (coachDeck?.cards || []).find((c) => c.id === st.coachDiscuss) : null;
  // a proposal card in the chat reads its status from the record itself, so
  // an answer given on the deck (or in the Inbox) shows there too
  const inboxById = new Map((st.liveInbox?.items || []).map((r) => [r.id, r]));
  const liveProposalStatus = (p) => {
    const r = inboxById.get(p.recordId);
    if (!r || p.status === 'working') return p.status;
    if (r.status === 'filed') return 'done';
    if (r.status === 'discarded' || r.status === 'undone') return 'dismissed';
    return p.status;
  };

  return {
    coachDeck,
    coachBanner,
    coachDiscussing: discussing ? { headline: discussing.headline, clear: () => app.clearCoachDiscuss() } : null,
    trainToday,
    coachApply: st.coachApplyPending ? {
      proposal: st.coachApplyPending.proposal,
      // what will actually happen, said plainly before he confirms
      changeLine: (() => {
        const f = st.coachApplyPending.fix;
        if (!f) return 'Coach will decide the exact change from your note.';
        if (f.action === 'swap') return 'Swaps the old exercise out and the new one in, keeping your sets and reps.';
        if (f.action === 'weighted-variant') return `Creates “Weighted ${f.name || 'variant'}”, swaps it in with the same prescription, starting around 5kg added.`;
        if (f.action === 'remap') return 'Re-files the exercise under the right muscle — your volume bars re-count.';
        if (f.action === 'drop') return 'Removes that movement from the routine. Everything else stays exactly as it is.';
        return 'Applies the change to your plan.';
      })(),
      note: st.coachApplyNote,
      setNote: (ev) => app.setState({ coachApplyNote: typeof ev === 'string' ? ev : ev.target.value }),
      busy: st.coachApplyBusy,
      confirm: () => app.confirmCoachApply(),
      cancel: () => app.cancelCoachApply(),
    } : null,
    coachChips,
    trainTab,
    trainTabs,
    usingLiveWorkouts,
    workoutsView: st.workoutsView,
    week,
    // the Train screen's exercise card — the same panel the chat shows
    exerciseSheet: st.exerciseSheet || null,
    closeExerciseCard: () => app.closeExerciseCard(),
    plan: plan.map((ex, i) => ({ idx: String(i + 1).padStart(2, '0'), name: ex.name, onOpen: () => app.openExerciseCard(ex.name), scheme: ex.scheme, pr: ex.pr })),
    planMeta: plan.length + ' LIFTS · ' + (st.planNote ? 'EDITED BY COACH' : '~42 MIN · AS PLANNED'),
    planNoteOn: !!st.planNote, planNote: st.planNote,
    coachMsgs: st.coachChat.map(m => Object.assign({
      text: m.text, typing: m.typing, panel: m.panel || null, at: m.at, who: m.who,
      // the summary style's Coach page (mockup 147 frame 10): who answered and in
      // how long, and a meal change he can say yes to under the words
      page: st.novaStyle === 'summary' ? {
        by: m.who === 'coach' ? [m.provider === 'local' ? 'Coach, on this Mac' : "Coach, with Chef's plan in front of him", m.ms ? `${Math.max(1, Math.round(m.ms / 1000))} s` : null].filter(Boolean).join(' · ') : null,
        meals: (m.proposals || [m.proposal]).filter(Boolean).flatMap((p) => {
          const rec = inboxById.get(p.recordId);
          const pl = rec?.decision?.route === 'meal-plan' ? rec.decision.payload : null;
          if (!pl?.changes?.length || liveProposalStatus(p) !== 'open') return [];
          const c = pl.changes[0], def = ROTATION_SLOT_DEFS.find((d) => d.key === c.slot);
          return [{ id: p.recordId, letter: def?.label || '+', hue: def ? `rgb(${def.hue})` : 'rgb(150,120,210)', title: c.op === 'skip' ? `Leave out ${c.slotLabel}` : `${c.slotLabel}: ${c.name}`, sub: pl.effectLine || '',
            yes: () => app.resolveCoachChatProposal(p.recordId, true), no: () => app.resolveCoachChatProposal(p.recordId, false) }];
        }),
      } : null,
      // who answered, in the Nova chat's own words (conversationSync providerNote);
      // null for an ordinary Claude answer, so such a reply shows no line
      where: providerNote(m),
      // a program change Coach drafted — acceptable right here, no detour
      proposal: m.proposal && !m.proposals ? {
        ...m.proposal,
        status: liveProposalStatus(m.proposal),
        apply: () => app.resolveCoachChatProposal(m.proposal.recordId, true),
        decline: () => app.resolveCoachChatProposal(m.proposal.recordId, false),
      } : null,
      // several changes on one answer: each its own tick or cross, and one do-all
      proposals: m.proposals ? m.proposals.map((p) => ({
        ...p,
        status: liveProposalStatus(p),
        apply: () => app.resolveCoachChatProposal(p.recordId, true),
        decline: () => app.resolveCoachChatProposal(p.recordId, false),
      })) : null,
      openCount: m.proposals ? m.proposals.filter((p) => liveProposalStatus(p) === 'open').length : 0,
      applyAll: m.proposals ? () => app.applyAllCoachProposals(m.at) : null,
      tag: m.who === 'coach' ? '» COACH' : m.who === 'system' ? '» SYSTEM' : '» YOU',
      tagStyle: { font: 'var(--nv-micro-m)', color: m.who === 'coach' ? 'var(--nv-cy)' : m.who === 'system' ? 'var(--nv-warn)' : 'color-mix(in srgb, var(--nv-ink) 50%, transparent)' },
    }, bubble(m.who))),
    // "reading your history…" shows only until the first streamed words
    // arrive — once the reply is visibly being written, the line is noise
    coachBusy: st.coachBusy && !st.coachChat.some((m) => m.streaming),
    // the whole turn, streaming or not: the consult map (src/motion/ConsultFlow.jsx)
    // draws only while it is still running
    coachWorking: !!st.coachBusy,
    coachContinuing: !!st.coachSessionId,
    newCoachChat: () => app.newCoachChat(),
    coachInput: st.coachInput,
    setCoachInput: (e) => app.setState({ coachInput: typeof e === 'string' ? e : e.target.value }),
    // THE STUDY LANE's visible door: prefills the sentence the router reads,
    // so pasting a link after it goes to the lane and not to a chat turn
    bringStudy: () => app.setState({ coachInput: 'What would this study change in my program: ' }),
    // THE WORDS IN THE BOX, NOT THE APP'S COPY OF THEM (25 Sep). His long
    // question reached Coach cut off mid-word ("My workouts can often fo"):
    // the send read App state, which trails the field by the last input event
    // — and iOS dictation commits its final words only as the field loses
    // focus. Both paths now send exactly what the field holds at that moment
    // (LocalInput.jsx records the same race for the capture box).
    coachKey: (e) => { if (e.key === 'Enter' && !e.nativeEvent?.isComposing) app.doCoach(e.currentTarget.value); },
    sendCoach: (e) => app.doCoach(e?.currentTarget?.parentElement?.querySelector('[data-coach-input]')?.value),
    quickMinutes: st.quickMinutes,
    setQuickMinutes: (e) => app.setState({ quickMinutes: e.target.value }),
    quickNote: st.quickNote,
    setQuickNote: (e) => app.setState({ quickNote: typeof e === 'string' ? e : e.target.value }),
    quickBusy: st.quickBusy,
    buildQuickSession: () => app.buildQuickSession(),
    quickPlan: st.quickPlan ? {
      name: st.quickPlan.name,
      rationale: st.quickPlan.rationale,
      exercises: st.quickPlan.exercises.map((e) => ({
        key: e.exerciseId,
        label: `${e.name} — ${e.targetSets} × ${e.targetRepsLow}${e.weightHint ? ` · ${e.weightHint}` : ''}${e.adhoc ? ' · NEW' : ''}`,
      })),
      start: () => app.startQuickPlanSession(),
      dismiss: () => app.setState({ quickPlan: null }),
    } : null,
    coachWeek,
    goalsSet: !!st.liveWorkoutGoals,
    goalsView: st.liveWorkoutGoals ? {
      goal: st.liveWorkoutGoals.goal,
      focus: st.liveWorkoutGoals.focus,
      notes: st.liveWorkoutGoals.notes,
      // the goal as an INSTRUMENT (finding 8): days a week is a seven-cell
      // rail, the muscles his focus line names are chips in their own hues
      // (from his words only — musclesNamed infers nothing), the update a
      // quiet age line rather than an ALL-CAPS meta string
      days: Number(st.liveWorkoutGoals.daysPerWeek) > 0 ? Math.min(7, Number(st.liveWorkoutGoals.daysPerWeek)) : null,
      priority: musclesNamed(st.liveWorkoutGoals.focus),
      updated: st.liveWorkoutGoals.updated ? String(st.liveWorkoutGoals.updated) : null,
    } : null,
    // THE BOARD (his ask, 23 Sep): steps, protein, calories as rings with
    // the week under each — code's verdict (server/lib/goalBoard.js), the
    // same record the Coach reads. Rides whether or not a goal sentence
    // exists, because the numbers do.
    goalBoard: st.liveGoalBoard?.metrics?.length ? {
      headline: st.liveGoalBoard.headline,
      rings: st.liveGoalBoard.metrics.map((m) => ({
        key: m.key, label: m.label, state: m.state,
        value: m.today == null ? '—' : Math.round(m.today).toLocaleString('en-AU'),
        small: m.target ? `/${m.target.toLocaleString('en-AU')}${m.unit ? m.unit : ''}` : '',
        pct: m.pct ?? 0,
        hint: m.target
          ? `${m.today == null ? 'Nothing recorded today' : `${Math.round(m.today).toLocaleString('en-AU')}${m.unit ? ` ${m.unit}` : ''} of ${m.target.toLocaleString('en-AU')}`}${m.expected != null && m.mode === 'atLeast' && m.today != null ? ` · a steady day sits at ${m.expected.toLocaleString('en-AU')} by now` : ''}${m.targetSource === 'default' ? ' · default target, tap Edit to set yours' : ''}`
          : 'No target yet — tap Edit to set one',
        week: m.week.map((d) => ({ date: d.date, met: d.met, today: d.today })),
        met: m.met, tracked: m.tracked, streak: m.streak,
        source: m.targetSource,
      })),
      ask: (key) => { app.setState({ trainTab: 'coach' }); app.doCoach(`Talk me through my ${key === 'kcal' ? 'calorie' : key} target — how am I tracking this week and what's the one change?`); },
    } : null,
    goalsEditing: st.goalsEditing,
    goalsDraft: st.goalsDraft,
    startGoalsEdit: () => app.setState({
      goalsEditing: true,
      goalsDraft: {
        goal: st.liveWorkoutGoals?.goal || '',
        focus: st.liveWorkoutGoals?.focus || '',
        daysPerWeek: st.liveWorkoutGoals?.daysPerWeek || '',
        equipment: st.liveWorkoutGoals?.equipment || '',
        limitations: st.liveWorkoutGoals?.limitations || '',
        notes: st.liveWorkoutGoals?.notes || '',
        stepsTarget: st.liveWorkoutGoals?.stepsTarget || '',
        proteinTarget: st.liveWorkoutGoals?.proteinTarget || '',
        kcalTarget: st.liveWorkoutGoals?.kcalTarget || '',
      },
    }),
    cancelGoalsEdit: () => app.setState({ goalsEditing: false }),
    setGoalsField: (field) => (e) => app.setState((s) => ({ goalsDraft: { ...s.goalsDraft, [field]: typeof e === 'string' ? e : e.target.value } })),
    saveGoals: () => app.saveFitnessGoals(),

    workoutHeaderLabel: usingLiveWorkouts ? `${liveRoutines.length} routine${liveRoutines.length === 1 ? '' : 's'} · live from Obsidian` : 'Connect a backend in Settings',
    // demo fiction is demoMode-ONLY — a connected session whose workouts fetch
    // failed shows an honest unavailable state, never the scripted plan
    workoutsDemo: ctx.demoMode,
    weekStrip,
    dayPlanSheet,
    routineEdit: editRoutineModel,
    exercisePickerSwapName: st.exercisePickerMode === 'swap' ? (openRoutine?.exercises || []).find((e) => e.exerciseId === st.exercisePickerSwapId)?.name || null : null,
    routinesList,
    gymHero,
    sessionLive: !!st.workoutSession,
    // an accidental discard is recoverable for 7 days — the offer only
    // appears when the archived session actually holds ticked work
    // a REPLACED one shows even beside the session that replaced it — that is
    // exactly when he needs it (26 Sep)
    discardedDraft: (st.discardedDraft && (!st.workoutSession || st.discardedDraft.reason === 'replaced')) ? {
      name: st.discardedDraft.workoutSession?.routineName || 'workout',
      sets: st.discardedDraft.tickedSets,
      replaced: st.discardedDraft.reason === 'replaced',
      when: st.discardedDraft.clearedAt ? new Date(st.discardedDraft.clearedAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : '',
      restore: () => app.restoreDiscardedSession(),
      dismiss: () => app.setState({ discardedDraft: null }),
    } : null,
    routineCreating: st.routineCreating,
    routineNewName: st.routineNewName,
    setRoutineNewName: (e) => app.setRoutineNewName(e),
    startCreateRoutine: () => app.startCreateRoutine(),
    submitCreateRoutine: () => app.submitCreateRoutine(),
    cancelCreateRoutine: () => app.cancelCreateRoutine(),

    openRoutineName: openRoutine ? openRoutine.name : '',
    routineDetailExercises,
    routineDeleteConfirm: st.routineDeleteConfirm,
    backToRoutines: () => app.backToRoutines(),
    startWorkout: openRoutine ? () => app.startWorkoutSession(openRoutine) : () => {},
    startWorkoutDisabled: !openRoutine || !openRoutine.exercises.length,
    viewWorkoutHistory: openRoutine ? () => app.openWorkoutHistory(openRoutine.id) : () => {},
    requestDeleteRoutine: () => app.requestDeleteRoutine(),
    cancelDeleteRoutine: () => app.cancelDeleteRoutine(),
    confirmDeleteRoutine: openRoutine ? () => app.confirmDeleteRoutine(openRoutine.id) : () => {},

    exercisePickerOpen: st.exercisePickerOpen,
    exercisePickerMode: pickerMode,
    openExercisePicker: () => app.openExercisePicker(),
    openSessionExercisePicker: () => app.openSessionExercisePicker(),
    closeExercisePicker: () => app.closeExercisePicker(),
    exercisePickerQuery: st.exercisePickerQuery,
    setExercisePickerQuery: (e) => app.setExercisePickerQuery(e),
    exercisePickerMuscle: st.exercisePickerMuscle,
    exercisePickerMuscleGroups: ['Any', ...(st.liveWorkoutMuscleGroups || [])],
    setExercisePickerMuscle: (m) => app.setExercisePickerMuscle(m),
    exercisePickerResults,
    exercisePickerRecent,
    exercisePickerRecentFor: pickerGroups.size ? (pickerMode === 'session' ? 'For this session' : 'For this routine') : 'Your recent lifts',
    exercisePickerAllCount: libraryExercises.filter((e) => !pickerExclude.has(e.id)).length,
    showAllExercises: () => app.setState({ exercisePickerShowAll: true }),
    exercisePickerShowCreate,
    exercisePickerCreateMuscle: st.exercisePickerCreateMuscle,
    setExercisePickerCreateMuscle: (m) => app.setExercisePickerCreateMuscle(m),
    exercisePickerCreateTrackingType: st.exercisePickerCreateTrackingType,
    setExercisePickerCreateTrackingType: (t) => app.setExercisePickerCreateTrackingType(t),
    exercisePickerTrackingTypeOptions: (st.liveWorkoutTrackingTypes || []).map((t) => ({ value: t, label: TRACKING_TYPE_LABEL[t] || t })),
    createExercise: () => app.createAndAddExercise(st.exercisePickerQuery.trim(), st.exercisePickerCreateMuscle, st.exercisePickerCreateTrackingType),

    sessionRoutineName: session ? session.routineName : '',
    sessionEditing: !!st.editingSessionId,
    // pause (sessionClock.js): a past session being edited has no clock
    sessionPaused: !!session && !st.editingSessionId && isPaused(session),
    sessionMinutes: session ? sessionMinutes(session, Date.now()) : null,
    sessionSetMinutes: session && !st.editingSessionId ? (n) => app.setWorkoutMinutes(n) : null,
    sessionTogglePause: session && !st.editingSessionId
      ? () => (isPaused(session) ? app.resumeWorkoutClock() : app.pauseWorkoutClock())
      : null,
    sessionExercises,
    // the hint's tap: the Voice screen, where the words are heard
    openVoiceForSession: () => app.navigate('voice', { instant: true }),
    // finishing-early chips (P2): visible only when something is undone
    sessionHasUndone: !!session && session.exercises.some((e2) => e2.skipped || !e2.sets.every((s2) => s2.done)),
    sessionCutShort: st.sessionCutShort || null,
    setSessionCutShort: (r) => app.setState({ sessionCutShort: st.sessionCutShort === r ? null : r }),
    sessionCancelConfirm: st.sessionCancelConfirm,
    finishSession: () => app.finishWorkoutSession(),
    sessionFinishing: !!app.state.sessionFinishing,
    saveForLater: () => app.saveWorkoutForLater(),
    canSaveForLater: !st.editingSessionId, // editing a past session isn't "in progress"
    requestCancelSession: () => app.requestCancelSession(),
    cancelSessionCancel: () => app.cancelSessionCancel(),
    discardSession: () => app.discardWorkoutSession(),

    // a parked, unfinished session — surfaced on the routine list to resume.
    // Age shown honestly: a draft from two days ago says so.
    resumeSession: st.workoutSession && st.workoutsView !== 'session' && !st.editingSessionId ? (() => {
      const ageMs = st.workoutSessionSavedAt ? Date.now() - st.workoutSessionSavedAt : 0;
      const ageLabel = ageMs < 3600_000 ? 'saved, not finished'
        : ageMs < 24 * 3600_000 ? `draft from ${Math.round(ageMs / 3600_000)}h ago`
        : `draft from ${Math.round(ageMs / 86400_000)} day${Math.round(ageMs / 86400_000) === 1 ? '' : 's'} ago`;
      return {
        routineName: st.workoutSession.routineName,
        done: st.workoutSession.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0),
        ageLabel,
        resume: () => app.resumeWorkoutSession(),
      };
    })() : null,

    // after finishing with exercises left undone — push them to a day
    finishMissed: st.finishMissed ? {
      count: st.finishMissed.length,
      names: st.finishMissed.map((e) => e.name).join(', '),
      date: st.finishMissedDate,
      dateLabel: st.finishMissedDate ? new Date(`${st.finishMissedDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'short' }) : '',
      dayOptions: nextDays(7).map((d) => ({ value: d.iso, label: d.short })),
      setDate: (e) => app.setFinishMissedDate(e.target.value),
      push: () => app.pushMissedToDay(),
      dismiss: () => app.dismissFinishMissed(),
    } : null,

    // carry-overs waiting to be done (missed exercises pushed forward)
    carryovers: (st.liveCarryovers || []).map((c) => {
      const days = daysUntil(c.forDate);
      return {
        id: c.id,
        title: `${c.sourceRoutineName} — makeup`,
        names: c.exercises.map((e) => e.name).join(', '),
        count: c.exercises.length,
        when: days < 0 ? `overdue since ${c.forDate}` : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `due ${dtf('en-GB', { weekday: 'long', day: '2-digit', month: 'short' }).format(new Date(`${c.forDate}T12:00:00`))}`,
        overdue: days < 0,
        dueSoon: days <= 0,
        start: () => app.startCarryoverSession(c),
        rescheduling: st.carryoverRescheduleId === c.id,
        startReschedule: () => app.setState({ carryoverRescheduleId: c.id }),
        cancelReschedule: () => app.setState({ carryoverRescheduleId: null }),
        dayOptions: nextDays(7).map((d) => ({ value: d.iso, label: d.short })),
        reschedule: (e) => app.rescheduleCarryoverTo(c.id, e.target.value),
        remove: () => app.removeCarryoverItem(c.id),
      };
    }),

    historyRoutineName: historyRoutine ? historyRoutine.name : (st.workoutsView === 'history' && !st.historyRoutineId ? 'All sessions' : ''),
    historySessions,
    historyLoading: st.workoutsView === 'history' && st.liveWorkoutHistory === null && !st.workoutHistoryOffline,
    // offline mode (2 Nov 2026): the history shown is the phone's copy, or
    // there is none on this phone yet — never "no sessions logged"
    historyOffline: st.workoutHistoryOffline
      ? (st.workoutHistoryOffline.savedAt
        ? `Offline. This is the history kept on this phone, as of ${new Date(st.workoutHistoryOffline.savedAt).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}.`
        : 'Offline. Your history lives on your Mac, and none is kept on this phone yet. It will be after the next time Nova reaches your Mac.')
      : null,
    historyNone: !!st.workoutHistoryOffline && !st.workoutHistoryOffline.savedAt,
    backFromWorkoutHistory: () => app.backFromWorkoutHistory(),
    openAllSessions: () => app.openWorkoutHistory(null),
  };
}
