import { projectsWaiting as projectsWaitingFor } from './valsProjects.js';
import { beliefsHomeCard } from './valsBeliefs.js';
import { agentsWorkingLabels } from './agentsWorking.js';
import { nextWorkBlock, currentWorkBlock, leadLeadsNow, untilWords, leftWords } from '../workBlock.js';
import { boxFace } from '../leader/growthModel.js';
import { fixtureKind, makeFixture } from '../leader/fixture.js';
import { pickOneThing, prMomentFor, ringState, pickFocalVital } from '../missionFocus.js';
import { plainLabel, liveBlock, isLiveBlock, blockCta, blockDetail, minsLeft, pickTagline } from '../missionLine.js';
import { localDateISO } from '../localDate.js';
import { easedToday } from '../helloHeld.js';
import { keepsakeModel } from '../keepsakeView.js';
import { checkinCached } from '../checkinFacts.js';
import { clampWords } from '../textClamp.js';
import { dtf } from './fmt.js';
import { groupFamilies, shapeReports } from '../repertoireBook.js';
import { buildReelRows } from '../reel.js';
import { shortTechniqueName, techniqueQuestionState, questionOnlyWrap } from '../techniqueCheck.js';
import { sleepCheckState, clampNight } from '../sleepCheckCard.js';
import { wrapLadder, lineWithoutTomorrow } from '../wrapLadder.js';
import { planCardFrom } from '../planCard.js';
import { homeTrainingCard } from '../doneToday.js';
import { todayLines, todayPlanFor } from '../trainToday.js';

// the doors a capture of HIS comes through (the Inbox's record `source`)
const HIS_CAPTURE_SOURCES = new Set(['capture', 'voice', 'text', 'share', 'shortcut', 'typed']);

// Mission Control domain (Command Core layout): connection status chips and
// banner, the hero (eyebrow / tagline / standfirst), the core cluster's three
// satellites, the BODY metrics strip (weight / HRV / resting HR / kcal),
// suggested focus, Nova-noticed insights + streaks, today's calendar with the
// ▸ next-block marker, the vault cards, and the boot-splash lines. Consumes
// ctx from valsRecipes (protein* + kcal*), valsWorkouts (todayRoutine,
// liveRoutines, usingLiveWorkouts) and valsNotes (usingLiveNotes, reviewPage).

// Stable color per Apple Calendar name (Work, Health, Family, ...) so the same
// category always reads the same hue without hand-maintaining a lookup table.
const CATEGORY_HUES = ['216,181,115', '107,229,245', '138,106,209', '201,111,111', '90,168,124', '224,143,111'];
function categoryHue(name) {
  let hash = 0;
  for (let i = 0; i < (name || '').length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return CATEGORY_HUES[Math.abs(hash) % CATEGORY_HUES.length];
}

// The last 7 calendar days as a continuous span (oldest → newest), each mapped
// to its logged health day or left as a gap — so a night the automation missed
// is visible AND editable, not silently absent.
function buildStepsWeek(healthDays, goal) {
  const byDate = new Map((healthDays || []).map((d) => [d.date, d]));
  const p2 = (n) => String(n).padStart(2, '0');
  const out = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    const day = byDate.get(iso);
    const steps = day && day.steps != null ? day.steps : null;
    const km = day && day.walkingRunningDistanceKm != null
      ? day.walkingRunningDistanceKm
      : (steps != null ? +(steps * 0.000762).toFixed(1) : null); // ~0.762 m/step fallback
    out.push({
      date: iso,
      label: dtf('en-GB', { weekday: 'short' }).format(d),
      full: dtf('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }).format(d),
      steps,
      km,
      hasData: steps != null,
      over: steps != null && steps >= goal,
      isToday: i === 0,
    });
  }
  return out;
}

// The last 14 calendar days as a continuous span for the weight view — every
// day is present and tappable (weigh-ins are sparse; backfilling any day must
// be one tap), with the same impossible-zero honesty as the tiles.
function buildWeightSpan(healthDays, n = 14) {
  const byDate = new Map((healthDays || []).map((d) => [d.date, d]));
  const p2 = (x) => String(x).padStart(2, '0');
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const iso = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    const day = byDate.get(iso);
    const kg = day && day.weightKg != null && day.weightKg !== 0 ? day.weightKg : null;
    out.push({
      date: iso,
      full: dtf('en-GB', { weekday: 'short', day: '2-digit', month: 'short' }).format(d),
      kg,
      hasData: kg != null,
      isToday: i === 0,
    });
  }
  return out;
}

// Group range events into day sections for the week/month view.
function groupByDay(events) {
  const byDate = new Map();
  for (const e of events) {
    if (!byDate.has(e.date)) byDate.set(e.date, []);
    byDate.get(e.date).push(e);
  }
  const todayIso = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  return [...byDate.entries()].map(([date, evs]) => ({
    date,
    isToday: date === todayIso,
    label: dtf('en-GB', { weekday: 'long', day: '2-digit', month: 'short' }).format(new Date(`${date}T12:00:00`)),
    events: evs.map((e) => ({ time: e.time, end: e.end, label: e.label, calendar: e.calendar, recurring: e.recurring, hue: categoryHue(e.calendar) })),
  }));
}

// WAS THAT YOUR WHOLE NIGHT? (3 Nov 2026) — the rules are pure and tested
// (src/sleepCheckCard.js); this attaches the actions. Live data only: a demo
// Home never asks about a night that did not happen.
function sleepQuestion(app, st, demoMode, today) {
  // a dev-only seed (a liveHealthDays row with `devSeed`, set from the
  // console) draws the card in demo for checking, as Wrap the day's does; a
  // production build never has one
  const devSeed = !!(import.meta.env?.DEV && st.liveHealthDays?.some((d) => d.devSeed));
  if ((demoMode && !devSeed) || !st.liveHealthDays) return null;
  const sc = st.sleepCheck || {};
  const q = sleepCheckState(st.liveHealthDays, today, sc);
  if (!q) return null;
  const set = (patch) => app.setState((s2) => ({ sleepCheck: { ...(s2.sleepCheck?.date === today ? s2.sleepCheck : {}), date: today, ...patch } }));
  return {
    ...q,
    real: () => app.answerSleepCheck('real', today),
    missed: () => app.answerSleepCheck('missed', today),
    openStepper: () => set({ phase: 'stepping', draft: q.draft }),
    closeStepper: () => set({ phase: 'asking' }),
    step: (dMin) => set({ draft: clampNight((q.draft || 0) + dMin) }),
    saveCorrection: () => app.answerSleepCheck('corrected', today, q.draft),
    undo: () => app.undoSleepCheck(),
    dismiss: () => app.dismissSleepCheck(today),
  };
}

// DID IT LAND? — Wrap the day's question about today's technique (25 Sep).
// The rules about when to ask are pure and tested (src/techniqueCheck.js);
// this attaches the actions.
function techniqueQuestion(app, st, demoMode) {
  if (demoMode) return null;
  const r = st.liveRepertoire;
  const q = techniqueQuestionState(r, { tick: st.techniqueTick || 'idle', reopenedOn: st.techniqueReopen });
  if (!q) return null;
  return {
    ...q,
    draft: st.techniqueNoteDraft || '',
    setDraft: (e) => app.setState({ techniqueNoteDraft: e.target.value }),
    landed: () => app.answerTechnique('landed'),
    missed: () => app.answerTechnique('missed'),
    notTried: () => app.answerTechnique(null),
    change: () => app.setState({ techniqueReopen: r.date, techniqueNoteDraft: r.note || '' }),
  };
}

// THE FOCUS LADDER: the most actionable TRUE thing wins. Every rung is
// deterministic from live data, no model, no fiction. Both Home idioms read
// what it returns.
//
// AN EASED DAY GIVES NO ORDERS (26 Dec 2026). When the server's stance says
// today is eased (he asked for an easy day, or Nova judged one), the rungs
// that tell him to do something about training or food are held: the
// workout slot, the overdue carry-over, a live training or meal block's
// button, the food-log gap, the evening protein close and "Training today".
// What he started himself (a session mid-flight), his own calendar, a done
// workout and the quiet rungs stay. The numbers stay everywhere else.
const heldBlock = (event) => {
  const cta = blockCta(event);
  return cta?.intent === 'train' || cta?.intent === 'fuel';
};

export function focusLadder({
  st, app, go, inWorkoutWindow, todayRoutine, workoutDoneToday, workoutEvent, overdueCarryover,
  currentEvent, nextEvent, nowMin, hour, usingLiveRecipes, foodGap, proteinTarget, proteinGap, foodQuiet,
  reviewPage, isOffline, untilLabel, blockAction, eased = false,
}) {
  // (Shared signals — inWorkoutWindow, currentEvent, overdueCarryover,
  // workoutDoneToday — are hoisted above so the tagline reads the same
  // truth as this ladder.)
  if (st.workoutSession) {
    // rung 1 — a session mid-flight beats everything
    const setsDone = st.workoutSession.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0);
    return {
      topic: 'session',
      source: 'session in progress',
      title: 'Pick it back up — ', accent: st.workoutSession.routineName,
      detail: `${setsDone} set${setsDone === 1 ? '' : 's'} logged and waiting. Nothing is lost — finish it when you're ready.`,
      primaryLabel: 'Resume session', onPrimary: () => { app.navigate('workouts'); app.resumeWorkoutSession(); },
    };
  } else if (!eased && inWorkoutWindow && todayRoutine && !workoutDoneToday) {
    // rung 2 — the calendar says it's the workout slot RIGHT NOW
    return {
      topic: 'workout-now',
      source: 'from your calendar — now',
      title: `It's `, accent: `${todayRoutine.name} time.`,
      detail: `Your ${workoutEvent.time}–${workoutEvent.end} block is live. ${todayRoutine.exercises.length} exercises prefilled from last session — one tap starts logging.`,
      primaryLabel: `Start ${todayRoutine.name}`,
      onPrimary: () => { app.startWorkoutSession(todayRoutine); app.navigate('workouts'); },
      secondaryLabel: 'Open Train', onSecondary: go('workouts'),
    };
  } else if (!eased && overdueCarryover) {
    // rung 3 — promised exercises that slipped past their day
    return {
      topic: 'carryover',
      source: 'carry-over — overdue',
      title: 'Unfinished from ', accent: `${overdueCarryover.sourceRoutineName}.`,
      detail: `${overdueCarryover.exercises.length} exercise${overdueCarryover.exercises.length === 1 ? '' : 's'} you pushed to ${overdueCarryover.forDate} still waiting: ${overdueCarryover.exercises.map((e) => e.name).slice(0, 3).join(', ')}${overdueCarryover.exercises.length > 3 ? '…' : ''}.`,
      primaryLabel: 'Do it now', onPrimary: go('workouts'),
    };
  } else if (currentEvent && !(eased && heldBlock(currentEvent))) {
    // rung 4 — a calendar block is live this minute. The button is the
    // thing the block is FOR: the journal for a journalling block, Fuel for
    // a meal, a timer only where a timer is the right tool. A block Nova
    // doesn't recognise gets no button at all — the old one-size offer was
    // a countdown that the vault shows he has never once completed.
    const cta = blockCta(currentEvent);
    return {
      topic: 'block',
      source: 'happening now',
      title: `Until ${currentEvent.end} — `, accent: plainLabel(currentEvent.label),
      detail: blockDetail(currentEvent, nowMin),
      primaryLabel: cta ? cta.label : null,
      onPrimary: cta ? blockAction(cta.intent, currentEvent) : null,
    };
  } else if (nextEvent) {
    const runway = untilLabel(nextEvent.time);
    return {
      topic: 'next',
      source: 'from your calendar',
      title: `${nextEvent.time} — `, accent: plainLabel(nextEvent.label),
      detail: runway
        ? `The next ${runway.replace('in ', '')} is unscheduled — a clear runway until this block.`
        : 'This block is live right now.',
      primaryLabel: 'See today', onPrimary: null, // stays on Mission Control; Today card is beside it
    };
  } else if (!eased && usingLiveRecipes && foodGap?.active && !foodGap.onBreak) {
    // a break in the log (mockup 143), the cupertino Home's way of saying
    // what Summary's Food log card says: not logged, never zero
    return {
      topic: 'food-gap',
      source: 'from your food log',
      title: 'Nothing logged since ', accent: `${foodGap.sinceWord}.`,
      detail: `Last log ${foodGap.lastLog.label}. Until you log again these days count as not logged, never as zero.`,
      primaryLabel: 'Log a meal', onPrimary: go('recipes'),
      secondaryLabel: 'Taking a break', onSecondary: () => app.declareFoodBreak?.(),
    };
  } else if (!eased && hour >= 17 && usingLiveRecipes && proteinTarget != null && proteinGap > 25 && !foodQuiet) {
    // rung 6 — evening with a real protein gap: name the close
    return {
      topic: 'protein',
      source: 'from your food log',
      title: `${proteinGap} g of protein `, accent: 'still to close tonight.',
      detail: 'The day is winding down — pick something from the rotation or log what you ate.',
      primaryLabel: 'Open Recipes', onPrimary: go('recipes'),
    };
  } else if (eased && todayRoutine && !workoutDoneToday) {
    // an eased day with a session on the plan: "Nothing queued" below would
    // be untrue, so the card says what is so and orders nothing
    return {
      topic: 'eased',
      source: 'from Nova',
      title: 'All clear. ', accent: 'Nothing is asked of you today.',
      detail: `${todayRoutine.name} is in Train if you want it.`,
      primaryLabel: 'Open Train', onPrimary: go('workouts'),
    };
  } else if (todayRoutine && !workoutDoneToday) {
    return {
      topic: 'routine',
      source: 'from your training plan',
      title: 'Training today — ', accent: todayRoutine.name,
      detail: workoutEvent
        ? `Scheduled ${workoutEvent.time}–${workoutEvent.end || ''} on your calendar. ${todayRoutine.exercises.length} exercises queued.`
        : `${todayRoutine.exercises.length} exercise${todayRoutine.exercises.length === 1 ? '' : 's'} queued — everything is set up in Train.`,
      primaryLabel: 'Start in Train', onPrimary: go('workouts'),
    };
  } else if (todayRoutine && workoutDoneToday) {
    // the day's block is DONE — say so instead of re-suggesting it
    return {
      topic: 'workout-done',
      source: 'from your training log',
      title: `${todayRoutine.name} — `, accent: 'done for today. ✓',
      detail: 'Logged and in the books. Recovery, food, and tomorrow take it from here.',
      primaryLabel: 'See the session', onPrimary: go('workouts'),
    };
  } else if (reviewPage) {
    return {
      topic: 'review',
      source: 'from your vault',
      title: 'Clear schedule — review a concept: ', accent: reviewPage.title,
      detail: 'A quiet day. Ten minutes with one idea compounds.',
      primaryLabel: 'Open review', onPrimary: () => app.openDailyReview(),
    };
  } else if (isOffline) {
    // no cached data to plan from — say so instead of claiming a clear day
    return {
      topic: 'offline',
      source: 'connection lost',
      title: 'Backend unreachable — ', accent: 'Nova is flying blind.',
      detail: 'No live calendar, training, or vault data. Check the server on your Mac, then reconnect.',
      primaryLabel: 'Open Settings', onPrimary: go('settings'),
    };
  } else {
    return {
      topic: 'clear',
      source: 'from Nova',
      title: 'All clear. ', accent: 'Nothing queued right now.',
      detail: 'Add calendar events, a routine, or vault notes and Nova plans from them.',
      primaryLabel: 'Open Notes', onPrimary: go('notes'),
    };
  }
}

export function valsMission(app, ctx) {
  const st = app.state;
  const { demoMode, isOffline, lastSyncLabel, go, usingLiveRecipes,
    proteinTarget, proteinCurrent, proteinRatio, proteinGap, kcalCurrent, targetKcal, foodGap, foodQuiet,
    usingLiveWorkouts, liveRoutines, todayRoutine, todayActiveRest, usingLiveNotes, reviewPage } = ctx;

  // health satellites (steps, sleep) — real Apple Health data once the phone-side Shortcut is sending it
  // his own step target when he has set one on the Goals card (23 Sep);
  // the house default otherwise — the same resolution the Coach reads
  const STEP_GOAL = st.liveGoalBoard?.metrics?.find((m) => m.key === 'steps')?.target || 10000;
  const SLEEP_GOAL_MIN = 480; // 8h
  const usingLiveHealthData = !!st.liveHealthDays;
  const todayKey = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  // an eased day by the server's own stance, held on this device (src/helloHeld.js)
  const eased = easedToday(st.liveOwnAccord, todayKey);
  // 0 for these metrics is "no samples yet" from the Shortcut, never a real
  // reading — the server drops them at ingest now, but offline last-known
  // data cached before that fix can still carry zeros
  const IMPOSSIBLE_ZERO = new Set(['restingHeartRate', 'hrv', 'sleepAsleepMinutes', 'weightKg']);
  const hasMetric = (d, key) => d[key] != null && !(d[key] === 0 && IMPOSSIBLE_ZERO.has(key));
  const latestWithMetric = (key) => !usingLiveHealthData ? null
    : st.liveHealthDays.find((d) => d.date === todayKey && hasMetric(d, key))
      || [...st.liveHealthDays].reverse().find((d) => hasMetric(d, key))
      || null;

  const stepsDay = latestWithMetric('steps');
  const stepsCurrent = stepsDay ? stepsDay.steps : 0;
  const stepsRatio = Math.min(1, stepsCurrent / STEP_GOAL);

  // sleep: real asleep-minutes vs an 8h goal, and an HRV delta against the
  // trailing average of the *other* recent days — an honestly-computed
  // "recovered" signal rather than a fixed caption.
  const sleepDay = latestWithMetric('sleepAsleepMinutes');
  const sleepMinutes = sleepDay ? sleepDay.sleepAsleepMinutes : 0;
  const sleepRatio = Math.min(1, sleepMinutes / SLEEP_GOAL_MIN);
  const hrvDay = latestWithMetric('hrv');
  const hrvHistory = usingLiveHealthData ? st.liveHealthDays.filter((d) => hasMetric(d, 'hrv') && d !== hrvDay) : [];
  const hrvBaseline = hrvHistory.length ? hrvHistory.reduce((sum, d) => sum + d.hrv, 0) / hrvHistory.length : null;
  const hrvDeltaPct = hrvDay && hrvBaseline ? Math.round(((hrvDay.hrv - hrvBaseline) / hrvBaseline) * 100) : null;
  const rhrDay = latestWithMetric('restingHeartRate');

  const pad2 = (n) => String(n).padStart(2, '0');
  const now = new Date();
  const nowHM = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const hour = now.getHours();

  // ---- hero eyebrow / tagline / standfirst -------------------------------
  const heroDate = now.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' }).toUpperCase().replace(/,/g, '');
  const agentsWorking = agentsWorkingLabels(st, { demoMode, isOffline });
  const agentsLiveCount = agentsWorking.count;

  // honest per-state systems word for the end of the eyebrow
  const systemsLabel = demoMode
    ? { text: 'DEMO DATA', color: 'var(--nv-gold)' }
    : isOffline
      ? { text: 'OFFLINE · LAST-KNOWN DATA', color: 'var(--nv-warn)' }
      : st.connectionStatus === 'connecting'
        ? { text: 'CONNECTING…', color: 'var(--nv-ink60)' }
        : { text: 'ALL SYSTEMS NOMINAL', color: 'var(--nv-ink60)' };

  const nextEvent = (st.liveCalendar || []).find((e) => e.time && e.time >= nowHM);

  // When today's scheduled workout actually is — from a matching calendar event
  // (across the whole day, not just what's still upcoming) so Nova never says
  // "tonight" for a session that's this morning. Falls back to a neutral "today"
  // when the calendar doesn't pin a time. [[nova-method]]: honest, never guess.
  const routineWord = todayRoutine ? todayRoutine.name.replace(/[^\w\s]/g, ' ').trim().split(/\s+/)[0] : '';
  const workoutEvent = todayRoutine && Array.isArray(st.liveCalendar)
    ? st.liveCalendar.find((e) => e.time && (
        (routineWord.length > 2 && new RegExp(`\\b${routineWord}\\b`, 'i').test(e.label))
        || /\b(gym|workout|training|lift|session|push|pull|legs?|upper|lower|chest|back|shoulders?|cardio)\b/i.test(e.label)
      ))
    : null;
  const partOfDayFrom = (hm) => { const h = parseInt(hm, 10); return h < 12 ? 'this morning' : h < 17 ? 'this afternoon' : 'tonight'; };
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const workoutWhen = workoutEvent ? partOfDayFrom(workoutEvent.time) : null; // null = time unknown

  // ---- shared context signals (tagline ladder + focus ladder read these) --
  const hm2min = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const workoutDoneToday = st.liveStreaks?.lastWorkoutDate === todayKey;
  const inWorkoutWindow = workoutEvent && workoutEvent.end
    && nowMin >= hm2min(workoutEvent.time) - 15 && nowMin < hm2min(workoutEvent.end);
  const overdueCarryover = (st.liveCarryovers || []).find((c) => new Date(`${c.forDate}T23:59:59`) < now);
  // What tomorrow already owes — the only honest thing to say about tomorrow,
  // because it is the only part of it that is written down.
  const tomorrowKey = (() => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const tomorrowOwed = (st.liveCarryovers || []).filter((c) => c.forDate === tomorrowKey);
  // A block that ends before it starts crosses midnight — the old
  // start<=now<end test could never match one, so Nova went quiet for the
  // seven hours of his Recharge block. liveBlock() reads the wrap.
  const currentEvent = liveBlock(st.liveCalendar, nowMin);
  const stepsFreshShort = stepsDay && stepsDay.date === todayKey && stepsCurrent < STEP_GOAL ? STEP_GOAL - stepsCurrent : null;

  // standfirst — composed from whatever real data exists; segments carry
  // their own emphasis (b = bold ink, cy = accent) so the screen just maps
  const heroStand = [];
  if (demoMode) {
    heroStand.push(
      { t: 'Recovery reads ' }, { t: 'strong', b: 1 }, { t: ' — HRV ' }, { t: '93.5 ms', b: 1 },
      { t: ', resting ' }, { t: '51 bpm', b: 1 }, { t: " — but yesterday's block never fired. Tonight: " },
      { t: 'Upper Body', b: 1 }, { t: ', a ' }, { t: '54 g protein gap', b: 1 }, { t: ', ' },
      { t: '7,639 steps', cy: 1 }, { t: ' on the plan.' },
    );
  } else {
    if (hrvDay || rhrDay) {
      const tone = hrvDeltaPct == null ? 'steady' : hrvDeltaPct >= 3 ? 'strong' : hrvDeltaPct <= -5 ? 'down' : 'steady';
      heroStand.push({ t: 'Recovery reads ' }, { t: tone, b: 1 });
      if (hrvDay) heroStand.push({ t: ' — HRV ' }, { t: `${Math.round(hrvDay.hrv * 10) / 10} ms`, b: 1 });
      if (rhrDay) heroStand.push({ t: hrvDay ? ', resting ' : ' — resting ' }, { t: `${Math.round(rhrDay.restingHeartRate)} bpm`, b: 1 });
      // recovery numbers from an older day must say so — never read as fresh
      const recoveryDay = hrvDay || rhrDay;
      if (recoveryDay.date && recoveryDay.date !== todayKey) {
        const age = Math.round((new Date(todayKey) - new Date(recoveryDay.date)) / 86400000);
        heroStand.push({ t: ` (${age === 1 ? "yesterday's data" : `${age} days old`})` });
      }
      heroStand.push({ t: '. ' });
    }
    if (todayRoutine) heroStand.push({ t: `${workoutWhen ? cap(workoutWhen) : 'Today'}: ` }, { t: todayRoutine.name, b: 1 }, { t: '. ' });
    // a break in the log (mockup 143): said as one, never as a protein gap
    if (usingLiveRecipes && foodQuiet) {
      heroStand.push(foodGap.onBreak ? { t: `On a break from logging since ${foodGap.lastLog.label.split(',')[0]}. ` } : { t: 'Nothing logged since ' }, ...(foodGap.onBreak ? [] : [{ t: foodGap.sinceWord, b: 1 }, { t: '. ' }]));
    } else if (usingLiveRecipes) {
      if (proteinTarget == null) heroStand.push({ t: `${Math.round(proteinCurrent)} g protein logged`, b: 1 }, { t: ' — no floor set (check the Profile line in your recipe file). ' });
      else if (proteinGap > 0) heroStand.push({ t: 'Protein sits at ' }, { t: `${Math.round(proteinCurrent)}/${proteinTarget} g`, b: 1 }, { t: ' — a ' }, { t: `${proteinGap} g gap`, b: 1 }, { t: ' to close. ' });
      else heroStand.push({ t: 'Protein floor ' }, { t: 'cleared', b: 1 }, { t: ` at ${Math.round(proteinCurrent)} g. ` });
    }
    if (usingLiveHealthData && stepsDay) {
      if (stepsDay.date !== todayKey) heroStand.push({ t: 'Step data is ' }, { t: 'stale', b: 1 }, { t: ` (last push ${stepsDay.date}) — the wake-up Shortcut isn't running.` });
      else if (stepsCurrent < STEP_GOAL) heroStand.push({ t: `${(STEP_GOAL - stepsCurrent).toLocaleString()} steps`, cy: 1 }, { t: ' still on the plan.' });
      else heroStand.push({ t: 'Step goal ' }, { t: 'met', cy: 1 }, { t: '.' });
    }
    if (!heroStand.length) {
      heroStand.push({ t: isOffline
        ? 'Backend unreachable — showing what Nova last saved.'
        : 'Connected to your vault — the numbers fill in as the day unfolds.' });
    }
  }

  // ---- core cluster satellites (conic progress borders) ------------------
  const offlineHint = isOffline ? 'OFFLINE' : 'CONNECT APPLE HEALTH';
  // a metric from an older day must SAY so — "2,361 steps" three days
  // running is the health push being dead, not a quiet streak
  const staleHint = (day) => {
    if (!day || day.date === todayKey) return null;
    const days = Math.round((new Date(todayKey) - new Date(day.date)) / 86400000);
    return days === 1 ? 'YESTERDAY' : `STALE · ${days}D OLD — PUSH NOT RUNNING`;
  };
  // A past day's steps recorded DURING that day is a partial, not a total —
  // the 23:45 automation misses the rest of the evening and any watch samples
  // that hadn't synced (measured ~1,600 short). Say so rather than presenting
  // a truncated figure as the day's number; tapping through still edits it.
  const partialStepsHint = (day) => {
    if (!day || day.date === todayKey || day.stepsComplete !== false || !day.stepsAt) return null;
    const at = new Date(day.stepsAt);
    return `PARTIAL · AS OF ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  };
  // A NIGHT HELD BACK (3 Nov 2026, server healthData.js sleepSuspect): last
  // night recorded far shorter than his usual and has not been confirmed, or
  // he said the watch missed it. The ring says that, rather than quietly
  // showing an older night as if it were last night's.
  const heldNight = usingLiveHealthData ? st.liveHealthDays.find((d) => d.date === todayKey && d.sleepSuspect) : null;
  const satSleep = demoMode
    ? { label: 'SLEEP', value: '7:12', small: '/8H', pct: 90, hint: '90% · HRV +9%' }
    : heldNight
      ? { label: 'SLEEP', value: '—', small: '', pct: 0, hint: heldNight.sleepSuspect.verdict === 'missed' ? 'LAST NIGHT NOT RECORDED' : 'LAST NIGHT UNCONFIRMED' }
    : !usingLiveHealthData || !sleepDay
      ? { label: 'SLEEP', value: '—', small: '', pct: 0, hint: usingLiveHealthData ? 'NO SLEEP DATA YET' : offlineHint }
      : {
          label: 'SLEEP',
          value: `${Math.floor(sleepMinutes / 60)}:${pad2(sleepMinutes % 60)}`,
          small: '/8H',
          pct: Math.round(sleepRatio * 100),
          // stale sleep/HRV must self-label like steps does — "7:12" from three
          // days ago silently repeating is the health push being dead
          hint: staleHint(sleepDay) || (`${Math.round(sleepRatio * 100)}%` + (hrvDeltaPct != null ? ` · HRV ${hrvDeltaPct >= 0 ? '+' : ''}${hrvDeltaPct}%` : '')),
        };
  const satSteps = demoMode
    ? { label: 'STEPS', value: '2,361', small: '', pct: 24, hint: '24% · 7,639 TO GO' }
    : !usingLiveHealthData || !stepsDay
      ? { label: 'STEPS', value: '—', small: '', pct: 0, hint: usingLiveHealthData ? 'NO STEP DATA YET' : offlineHint }
      : {
          label: 'STEPS',
          value: stepsCurrent.toLocaleString(),
          small: '',
          pct: Math.round(stepsRatio * 100),
          hint: partialStepsHint(stepsDay) || staleHint(stepsDay) || (stepsCurrent >= STEP_GOAL ? `${Math.round(stepsRatio * 100)}% · GOAL REACHED` : `${Math.round(stepsRatio * 100)}% · ${(STEP_GOAL - stepsCurrent).toLocaleString()} TO GO`),
        };
  // tap the steps satellite to open the 7-day history + manual edit
  if (!demoMode) {
    // THE MORPH. The tile he taps carries a name and the overlay panel carries
    // the same one, so the tile grows into the history instead of a dialog
    // cutting over it. Dropped while the overlay holds it — two elements
    // sharing a name silently drops the morph.
    satSteps.vtName = st.stepsOverlayOpen ? undefined : 'vital-steps';
    satSteps.onOpen = () => app.withTransition(() => app.setState({ stepsOverlayOpen: true, stepsOverlayMode: 'steps' }));
  }
  // protein numbers come from the rotation — real when synced, the scripted 96
  // only in demo mode, and an honest dash when configured but not synced
  const satProtein = !usingLiveRecipes && !demoMode
    ? { label: 'PROTEIN', value: '—', small: '', pct: 0, hint: 'RECONNECT TO LOAD' }
    // a break in the log is not a day of zero (mockup 143): a dash, said so
    : foodQuiet
      ? { label: 'PROTEIN', value: '—', small: proteinTarget != null ? `/${proteinTarget}G` : '', pct: 0, hint: foodGap.onBreak ? 'ON A BREAK FROM LOGGING' : `NOT LOGGED SINCE ${String(foodGap.sinceWord).toUpperCase()}` }
    : proteinTarget == null && !demoMode
      // a live gauge with no floor says so — it never tracks an invented target
      ? { label: 'PROTEIN', value: String(Math.round(proteinCurrent)), small: 'G', pct: 0, hint: 'NO FLOOR SET — CHECK PROFILE LINE' }
      : !Number.isFinite(proteinCurrent)
        // a broken macro says so; never "NaN" (the 9 Oct worst-case pass)
        ? { label: 'PROTEIN', value: '—', small: '', pct: 0, hint: 'COULD NOT READ TODAY\'S LOG' }
        : {
          label: 'PROTEIN',
          value: String(Math.max(0, Math.round(proteinCurrent))),
          // no target, no "/null": the floor shows only when there is one
          small: proteinTarget != null ? `/${proteinTarget}G` : 'G',
          pct: Math.round(proteinRatio * 100),
          // the month scored alongside the day — adherence is the story a
          // single day can't tell (from the reference nutrition app)
          hint: (proteinGap > 0 ? `${Math.round(proteinRatio * 100)}% · GAP ${proteinGap}G` : 'FLOOR CLEARED')
            + (st.liveNutritionMonth?.pct != null ? ` · MET ${st.liveNutritionMonth.met}/${st.liveNutritionMonth.tracked}D` : ''),
        };

  // ---- BODY strip — weight / recovery / fuel in one glance ----------------
  // Weight trend mirrors the server's computeWeightTrend semantics (latest
  // reading vs the first one in the 14-day window) so Nova's agents and the
  // home screen never tell two different stories from the same days.
  const dayLabel = (iso) => dtf('en-GB', { day: '2-digit', month: 'short' }).format(new Date(`${iso}T12:00:00`)).toUpperCase();
  // HE DOES NOT WEIGH DAILY, and Health answers the push with his LAST
  // reading whichever day that was — so the same 82.0 landed in five day
  // files and his first real weigh-in since read as a one-day +2.9 (7 Sep
  // 2026, his report). Collapse to one point per weigh-in, dated by
  // `weightMeasuredOn`, so the tile's delta spans real intervals.
  const weightRaw = usingLiveHealthData ? st.liveHealthDays.filter((d) => d.date && hasMetric(d, 'weightKg')) : [];
  const weightDays = weightRaw.reduce((acc, d) => {
    const on = d.weightMeasuredOn || d.date;
    if (acc.length && acc[acc.length - 1].date === on) { acc[acc.length - 1].weightKg = d.weightKg; return acc; }
    acc.push({ date: on, weightKg: d.weightKg });
    return acc;
  }, []);
  const weightLatest = weightDays.length ? weightDays[weightDays.length - 1] : null;
  const weightDelta = weightDays.length >= 2 ? Math.round((weightLatest.weightKg - weightDays[0].weightKg) * 10) / 10 : null;
  const weightSpan = weightDays.length >= 2 ? Math.round((new Date(`${weightLatest.date}T12:00:00`) - new Date(`${weightDays[0].date}T12:00:00`)) / 86400000) : null;
  // weigh-ins are naturally sparse — an older reading gets a quiet date, not
  // the steps-style "PUSH NOT RUNNING" alarm. Past a week it says how long,
  // because "27 AUG" reads as data and "11 DAYS AGO" reads as a nudge.
  const weightAgeDays = weightLatest ? Math.round((new Date(`${todayKey}T12:00:00`) - new Date(`${weightLatest.date}T12:00:00`)) / 86400000) : null;
  const weightDated = weightLatest && weightLatest.date !== todayKey
    ? (weightAgeDays >= 7 ? `${weightAgeDays} DAYS AGO` : dayLabel(weightLatest.date))
    : null;
  // ONE HUE PER DOMAIN, held everywhere (23 Sep 2026, review finding 22).
//
// Home's eight vitals wore six ad-hoc colours with no stated system, and two
// of them were actively misleading: weight in gold, which §2b rule 8 reserves
// for "not yet decided", and magenta on two unrelated metrics. A colour that
// means nothing is worse than no colour, because it still asks to be read.
//
// So: four domains, four hues, and every vital belongs to exactly one.
//   recovery — what the body did overnight (sleep, HRV, resting heart rate)
//   fuel     — what went in (protein, calories)
//   activity — what he did (steps)
//   body     — what he is (weight)
// Gold appears nowhere here. It has one job in this app and this is not it.
const VITAL_DOMAIN = {
  recovery: '--nv-cy',
  fuel: '--nv-good',
  activity: '--nv-vi',
  body: '--nv-mg',
};

  const ringVitals = [
    { key: 'protein', ...satProtein, state: foodQuiet ? 'absent' : ringState(satProtein) },
    { key: 'steps', ...satSteps, state: ringState(satSteps) },
    { key: 'sleep', ...satSleep, state: ringState(satSleep) },
    (() => {
      const r = st.liveTrainOverview?.readiness;
      const score = r?.score;
      return { key: 'readiness', label: 'READY', value: score != null ? String(score) : '—', small: '', pct: score ?? 0,
        hint: r?.basis || (usingLiveHealthData ? 'NO READINESS YET' : ''), state: score != null ? ringState({ value: String(score), pct: score }, { goodFrom: 80, behindFrom: 55 }) : 'absent', onOpen: go('workouts') };
    })(),
  ];

const bodyMetrics = demoMode
    ? [
        { key: 'weight', label: 'WEIGHT', value: '78.2', small: 'KG', hint: '−0.4 KG / 14D', color: VITAL_DOMAIN.body },
        { key: 'hrv', label: 'HRV', value: '93.5', small: 'MS', hint: '+9% VS BASELINE', color: VITAL_DOMAIN.recovery },
        { key: 'rhr', label: 'RESTING HR', value: '51', small: 'BPM', hint: 'TODAY', color: VITAL_DOMAIN.recovery },
        { key: 'fuel', label: 'EATEN TODAY', value: '1,430', small: '/2600', hint: 'KCAL · 1,170 LEFT', color: VITAL_DOMAIN.fuel },
      ]
    : [
        weightLatest
          ? {
              key: 'weight', label: 'WEIGHT', value: (Math.round(weightLatest.weightKg * 10) / 10).toFixed(1), small: 'KG', color: VITAL_DOMAIN.body,
              hint: [weightDelta == null ? 'FIRST READING' : `${weightDelta > 0 ? '+' : ''}${weightDelta} KG / ${weightSpan}D`, weightDated].filter(Boolean).join(' · '),
              vtName: st.stepsOverlayOpen ? undefined : 'vital-weight',
              onOpen: () => app.withTransition(() => app.setState({ stepsOverlayOpen: true, stepsOverlayMode: 'weight' })),
            }
          : {
              key: 'weight', label: 'WEIGHT', value: '—', small: '', color: VITAL_DOMAIN.body,
              hint: usingLiveHealthData ? 'TAP TO LOG · OR ADD TO SHORTCUT' : offlineHint,
              vtName: st.stepsOverlayOpen ? undefined : 'vital-weight',
              onOpen: usingLiveHealthData ? () => app.withTransition(() => app.setState({ stepsOverlayOpen: true, stepsOverlayMode: 'weight' })) : undefined,
            },
        hrvDay
          ? { key: 'hrv', label: 'HRV', value: String(Math.round(hrvDay.hrv * 10) / 10), small: 'MS', color: VITAL_DOMAIN.recovery,
              hint: staleHint(hrvDay) || (hrvDeltaPct != null ? `${hrvDeltaPct >= 0 ? '+' : ''}${hrvDeltaPct}% VS BASELINE` : 'BUILDING BASELINE') }
          : { key: 'hrv', label: 'HRV', value: '—', small: '', color: VITAL_DOMAIN.recovery, hint: usingLiveHealthData ? 'NO HRV DATA YET' : offlineHint },
        rhrDay
          ? { key: 'rhr', label: 'RESTING HR', value: String(Math.round(rhrDay.restingHeartRate)), small: 'BPM', color: VITAL_DOMAIN.recovery,
              hint: staleHint(rhrDay) || 'TODAY' }
          : { key: 'rhr', label: 'RESTING HR', value: '—', small: '', color: VITAL_DOMAIN.recovery, hint: usingLiveHealthData ? 'NO RHR DATA YET' : offlineHint },
        usingLiveRecipes
          // kcal wears the same green as calories on the Recipes tab — and
          // never the protein satellite's violet, so the two counters can't
          // be mistaken for each other at a glance
          ? (() => {
              // today's full macro picture — C and F have no set targets, so
              // they read as plain grams (never an invented goal)
              const entries = st.liveFoodLog?.entries || [];
              const c = Math.round(entries.reduce((s, e) => s + (e.macros?.c || 0), 0));
              const f = Math.round(entries.reduce((s, e) => s + (e.macros?.f || 0), 0));
              const macroBit = entries.length ? ` · ${c}C ${f}F` : '';
              return { key: 'fuel', label: 'EATEN TODAY', value: Math.round(kcalCurrent).toLocaleString(), small: targetKcal ? `/${targetKcal}` : 'KCAL', color: '--nv-good',
                hint: (targetKcal
                  ? (kcalCurrent <= targetKcal ? `KCAL · ${Math.round(targetKcal - kcalCurrent).toLocaleString()} LEFT` : `KCAL · ${Math.round(kcalCurrent - targetKcal).toLocaleString()} OVER`)
                  : 'KCAL · NO TARGET SET') + macroBit,
                onOpen: go('recipes') };
            })()
          : { key: 'fuel', label: 'EATEN TODAY', value: '—', small: '', color: VITAL_DOMAIN.fuel, hint: 'RECONNECT TO LOAD', onOpen: go('recipes') },
      ];

  const untilLabel = (time) => {
    const [h, m] = time.split(':').map(Number);
    const mins = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
    if (mins <= 0) return null;
    return mins < 60 ? `in ${mins}m` : `in ${Math.floor(mins / 60)}h ${pad2(mins % 60)}m`;
  };

  // A live block's intent, resolved to the surface that serves it. The pure
  // side (missionLine.js) never touches app state; this is the only place
  // that knows an intent is a screen.
  const blockAction = (intent, event) => ({
    journal: () => app.navigate('journal'),
    fuel: () => app.navigate('recipes'),
    train: () => app.navigate('workouts'),
    timer: () => {
      if (st.focusSession) { app.toastMsg('A focus block is already running'); return; }
      app.startFocusBlock(plainLabel(event.label), Math.max(5, Math.min(180, minsLeft(event, nowMin) || 45)));
    },
  }[intent] || null);

  // suggested focus — derived from real data when connected (next calendar
  // event, else today's training, else the daily-review concept); the
  // scripted demo card survives only in demo mode
  let suggestedFocus;
  if (demoMode) {
    suggestedFocus = {
      topic: 'demo',
      source: 'from Commander',
      title: 'Finish the science video script — ',
      accent: 'Studio drafted the outline.',
      detail: 'Calendar is clear until 17:30 training. Commander silenced non-urgent pings.',
      primaryLabel: 'Open draft',
      onPrimary: () => app.navigate('notes', { openNoteId: 'n3' }),
      secondaryLabel: 'Later today',
      onSecondary: () => app.toastMsg('Commander moved the script block to 14:00'),
    };
  } else {
    suggestedFocus = focusLadder({
      st, app, go, inWorkoutWindow, todayRoutine, workoutDoneToday, workoutEvent, overdueCarryover,
      currentEvent, nextEvent, nowMin, hour, usingLiveRecipes, foodGap, proteinTarget, proteinGap, foodQuiet,
      reviewPage, isOffline, untilLabel, blockAction,
      eased,
    });
  }

  // ---- the headline: the most useful true thing the CARD ISN'T SAYING ---
  // His report, 12 Sep: the line "tends to be the same phrases and sometimes
  // doesn't make sense in context with the calendar event it is stating". It
  // ran the SAME ladder as the Suggested Focus card, in the same order, so at
  // 22:07 the biggest line on the screen read "In the thick of Mindfulness or
  // Journal 🧘📓 until 22:30." directly above a card saying the same thing.
  // The card keeps the block — it is where the action lives — and the
  // headline drops to the next rung that is still true. [[nova-method]]
  // the topic travels alongside the line now too — the summary Home's
  // standfirst (src/summaryFacts.js summaryStandfirst) needs to know WHICH
  // rung fired, to tell whether it just said the same thing the highlight
  // card below it is about to say
  const heroTaglineRung = demoMode ? null : pickTagline({
    hour,
    nowMin,
    dayIndex: Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 86400000),
    session: st.workoutSession ? {
      routineName: st.workoutSession.routineName,
      setsDone: st.workoutSession.exercises.reduce((n, e) => n + e.sets.filter((x) => x.done).length, 0),
    } : null,
    workoutNow: inWorkoutWindow && todayRoutine && !workoutDoneToday ? todayRoutine.name : null,
    block: currentEvent,
    next: nextEvent,
    carryover: overdueCarryover
      ? { count: overdueCarryover.exercises.length, source: overdueCarryover.sourceRoutineName }
      : null,
    inboxPending: ctx.inboxPendingCount || 0,
    inboxNew: ctx.inboxNewCount ?? null,
    tomorrow: tomorrowOwed.length ? {
      count: tomorrowOwed.reduce((n, c) => n + c.exercises.length, 0),
      sources: tomorrowOwed.map((c) => c.sourceRoutineName),
    } : null,
    workoutDone: workoutDoneToday,
    routineName: todayRoutine ? todayRoutine.name : null,
    proteinGap: usingLiveRecipes && proteinTarget != null && !foodQuiet ? proteinGap : 0,
    stepsShort: stepsFreshShort || 0,
    routine: todayRoutine && !workoutDoneToday
      ? { name: todayRoutine.name, when: workoutWhen, time: workoutEvent ? workoutEvent.time : null }
      : null,
    activeRest: todayActiveRest,
    offline: isOffline,
    eased,
    streak: st.liveStreaks?.workoutStreak
      ? { n: st.liveStreaks.workoutStreak, unit: st.liveStreaks.workoutStreakUnit }
      : null,
  }, suggestedFocus.topic);
  const heroTagline = demoMode ? 'Cleared for deep work at 15:30.' : heroTaglineRung.line;
  const heroTaglineTopic = demoMode ? 'demo' : heroTaglineRung.topic;

  // The hero CTA acts on the suggested focus. When the card has nothing to
  // act on, "Engage" means "start on the runway you have" — a timer to the
  // next block, or a plain 45 — which is the one place a bare timer is
  // honest, because he asked for one by name.
  const onEngage = suggestedFocus.onPrimary
    ? suggestedFocus.onPrimary
    : () => {
        if (st.focusSession) { app.toastMsg('A focus block is already running'); return; }
        if (nextEvent) {
          const [eh, em] = nextEvent.time.split(':').map(Number);
          const mins = Math.max(5, Math.min(180, (eh * 60 + em) - (now.getHours() * 60 + now.getMinutes())));
          app.startFocusBlock(`Until ${nextEvent.time} — ${plainLabel(nextEvent.label)}`, mins);
        } else {
          app.startFocusBlock('Deep work', 45);
        }
      };

  // latest-note vault card — real newest page when connected
  const latestNote = (st.liveNotes || [])[0] || null;
  const noteCard = demoMode
    ? {
        photoLabel: 'note — protein timing', title: 'Huberman · protein timing', meta: 'podcast note · linked to 4 recipes',
        onOpen: () => app.navigate('notes', { openNoteId: 'n1' }),
      }
    : latestNote
      ? {
          photoLabel: 'note — ' + latestNote.title.toLowerCase(), title: latestNote.title,
          meta: `${(latestNote.type || 'note').toLowerCase()} · latest in your vault`,
          onOpen: () => { app.selectNote(latestNote.id); app.navigate('notes'); },
        }
      : { photoLabel: 'note — none yet', title: 'No notes yet', meta: 'your vault is empty', onOpen: go('notes') };

  // WHILE A REFRESH IS IN FLIGHT OVER A COPY (4 Nov 2026, round 3 of the
  // reel work): with the Mac slow, "CONNECTING…" sat in the header for the
  // whole wait while every screen was already showing the phone's copy. The
  // honest word for that is how old the copy is; LIVE replaces it when the
  // Mac answers. A first-ever connect (no copy) still says CONNECTING….
  const copyAsOf = st.connectionStatus === 'connecting' && st.lastSyncAt ? (() => {
    const d = new Date(st.lastSyncAt);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : (lastSyncLabel || null);
  })() : null;
  // honest status chips
  const statusChip = demoMode
    ? { label: 'DEMO DATA', color: '#d8b573' }
    : isOffline
      ? { label: 'OFFLINE', color: '#c96f6f' }
      : st.connectionStatus === 'connecting'
        ? { label: copyAsOf ? `AS OF ${copyAsOf.toUpperCase()}` : 'CONNECTING…', color: 'rgba(236,229,218,.6)' }
        : { label: 'LIVE', color: '#6be5f5' };
  const missionStatusItems = demoMode
    ? ['DEMO DATA — CONNECT A BACKEND IN SETTINGS']
    : [
        st.liveNotes ? `VAULT · ${st.liveNotes.length} NOTES` : null,
        lastSyncLabel ? `SYNCED ${lastSyncLabel.toUpperCase()}` : null,
        isOffline ? 'SHOWING LAST-KNOWN DATA' : null,
      ].filter(Boolean);

  const statusBanner = isOffline
    ? { tone: 'warn', text: `Backend unreachable — showing data saved ${lastSyncLabel || 'earlier'}` }
    : st.syncDegraded
      // reachable but slow — the truth is "partly refreshed", not "unreachable"
      ? { tone: 'info', text: `Backend answering slowly — ${st.syncDegraded.ok} of ${st.syncDegraded.total} sections refreshed${st.syncDegraded.tries <= 3 ? ', fetching the rest…' : '; the rest show what Nova last saved'}` }
      : demoMode && st.screen !== 'settings'
        ? { tone: 'info', text: 'Demo data — connect your backend in Settings' }
        : null;

  // the same truth as a Home feed card (OfflineCard.jsx); demo stays a pill
  const offlineCard = isOffline
    ? { tone: 'warn', eyebrow: 'Offline', title: "Can't reach your Mac",
      body: `Showing what Nova saved ${lastSyncLabel || 'earlier'}. Anything you log now waits and sends when it's back.${st.draftCheckWaiting ? " Nova couldn't check your Mac for a saved workout yet; it checks again when it's back." : ''}`,
      works: ['Logging sets', 'Logging food', "Today's plan"] }
    : st.syncDegraded
      ? { tone: 'info', eyebrow: 'Slow sync', title: `${st.syncDegraded.ok} of ${st.syncDegraded.total} sections refreshed`,
        body: st.syncDegraded.tries <= 3 ? 'Your Mac is answering slowly. Fetching the rest.' : 'Your Mac is answering slowly. The rest show what Nova last saved.',
        bar: { ok: st.syncDegraded.ok, total: st.syncDegraded.total } }
      : null;

  // THE QUIET OFFLINE MARK (offline mode, 2 Nov 2026). Off Home, "offline"
  // used to be a red pill floating over the tab bar: the bright banner the
  // eye learns to skip, and it hid the one thing worth knowing (how old is
  // what I am reading). Now it is a line in the screen's own type at the top
  // of the page. Screens that already say it in their own words keep theirs.
  const OWN_OFFLINE_LINE = ['mission', 'shopping', 'inbox', 'journal', 'money', 'settings', 'voice'];
  const waitingCount = (st.outbox || []).filter((i) => i.status === 'queued').length;
  const offlineMark = isOffline && !OWN_OFFLINE_LINE.includes(st.screen) ? {
    text: `Offline · as of ${(() => {
      if (!st.lastSyncAt) return 'your last sync';
      const d = new Date(st.lastSyncAt);
      return d.toDateString() === new Date().toDateString()
        ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : lastSyncLabel;
    })()}`,
    waiting: waitingCount ? `${waitingCount} waiting to file` : null,
    open: waitingCount ? () => app.setState({ outboxOpen: true }) : null,
  } : null;

  // shared with valsChrome (sidebar status card reuses the same truth)
  Object.assign(ctx, { statusChip, missionStatusItems, agentsLiveCount, agentsGroupLabel: agentsWorking.group });

  // ---- today list markers ------------------------------------------------
  // The blue ▸ highlight belongs to the event happening RIGHT NOW (start ≤
  // now < end) — it used to sit on the next upcoming one, so "Work" lit up
  // two hours early while the live Workout slot sat unmarked. The countdown
  // stays on the next FUTURE event. No end time → no current-highlight
  // (honest: we can't know it's still running).
  const markNow = (events) => {
    const hm2 = (hm) => { const [h, m] = String(hm).split(':').map(Number); return h * 60 + m; };
    const nowM = now.getHours() * 60 + now.getMinutes();
    // isLiveBlock, not a bare start<=now<end: an overnight row (22:30 → 06:00)
    // could never win the highlight, so Today showed nothing live all night.
    const curIdx = events.findIndex((e) => isLiveBlock(e, nowM));
    const nextIdx = events.findIndex((e) => e.time && hm2(e.time) > nowM);
    return events.map((e, i) => ({
      ...e,
      now: i === curIdx,
      past: !!e.time && hm2(e.time) <= nowM && i !== curIdx,
      until: i === nextIdx ? untilLabel(e.time) : null,
    }));
  };

  // ---- plan today + command deck: straight off the inbox rails ------------
  // Both read liveInbox (cached offline like every live slice) and show
  // nothing rather than fiction when there is no record to show.
  const inboxItems = st.liveInbox?.items || [];
  const isTodayISO = (iso) => {
    if (!iso) return false;
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` === todayKey;
  };
  // 'error' is in the filter on purpose: a failed plan used to render as no
  // plan at all, so a broken morning read as an empty one on the home screen
  // ...but an error only when it is ALL there is: a run interrupted by a
  // server restart (25 Sep, 07:07) leaves an error record beside the plan
  // the retry filed a minute later, and taking the first match showed the
  // failure over the real plan.
  const PLAN_RANK = { filed: 0, pending: 1, classifying: 2, error: 3 };
  const planRec = inboxItems
    .filter((r) => r.kind === 'plan-today' && isTodayISO(r.createdAt) && r.status in PLAN_RANK)
    .sort((a, b) => PLAN_RANK[a.status] - PLAN_RANK[b.status] || String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  const planToday = planRec
    ? {
        state: planRec.status,
        // each row carries its outcome and, while the plan is live today, a
        // mark(outcome) that toggles it (marking the same outcome again clears it)
        priorities: planRec.status === 'error' ? [] : (planRec.decision?.payload?.priorities || []).slice(0, 3).map((p, i) => ({
          ...p,
          mark: ['pending', 'filed'].includes(planRec.status) ? (outcome) => app.setPlanOutcome(planRec.id, i, p.outcome === outcome ? null : outcome, { was: p.outcome || null, label: p.do || '' }) : null,
          // SEEN, NOT TICKED (server/lib/planObserve.js): done in his log with
          // no mark from him. His own mark always outranks it.
          seen: !p.outcome && p.observed?.state === 'done' ? p.observed.evidence : null,
          // what the log says so far about one that is still open
          notYet: !p.outcome && p.observed && p.observed.state !== 'done' ? p.observed.evidence : null,
          // a stuck promise that today's plan has shrunk to its first step:
          // the "start it with me" lives on this row, not in a second card
          start: (() => {
            const hit = !p.outcome && planRec.status !== 'error' ? (st.liveStuck?.stuck || []).find((x) => x.today === i) : null;
            return hit ? { days: hit.days, go: () => app.startStuck({ ...hit, text: p.do }) } : null;
          })(),
        })),
        meta: planRec.status === 'filed' ? 'IN THE VAULT' : planRec.status === 'pending' ? 'DRAFT — NEEDS YOUR YES' : planRec.status === 'error' ? 'HIT AN ERROR — SEE INBOX' : 'BEING DRAWN UP',
        errorText: planRec.status === 'error' ? (planRec.error || 'the plan could not be drawn up') : null,
        busy: !!st.inboxActionBusy?.[planRec.id],
        onApprove: planRec.status === 'pending' ? () => app.inboxAction(planRec.id, 'approve') : null,
        onOpenInbox: go('inbox'),
      }
    : null;
  // STUCK — what the plan keeps listing and nothing closes, and the stale
  // to-dos (server/lib/planObserve.js). Three answers each: start it with
  // Nova, not now (3 days), let it go. Absent when there is nothing stuck.
  const stuckLive = st.liveStuck;
  const stuckItems = demoMode || !stuckLive ? [] : [
    ...(stuckLive.stuck || []).filter((x) => x.today == null).map((x) => ({ ...x, kind: 'plan', meta: `On the plan ${x.days} days, never started` })),
    ...(stuckLive.staleTodos || []).map((x) => ({ ...x, kind: 'todo', meta: `A to-do for ${x.days} days` })),
  ].slice(0, 3).map((x) => ({
    ...x,
    // the ring fills over the plan's week: 3 days reads as a third, 7+ is full
    pct: Math.min(100, Math.round((x.days / 7) * 100)),
    tone: x.days >= 7 ? 'missed' : 'behind',
    start: () => app.startStuck(x),
    later: () => app.answerStuck(x, 'later'),
    drop: () => app.answerStuck(x, 'drop'),
  }));
  const undo = st.stuckUndo;
  const stuckCard = stuckItems.length || undo ? {
    items: stuckItems,
    receipt: undo ? {
      said: undo.action === 'drop' ? `Let go. It stays off the plan: “${undo.item.text}”` : `Not now. Back on Home in three days: “${undo.item.text}”`,
      undo: () => app.undoStuck(),
    } : null,
  } : null;
  const pendingRecs = inboxItems.filter((r) => r.status === 'pending');
  const commandDeck = {
    count: pendingRecs.length,
    // oldest first — the longest-waiting decision is the most urgent one
    items: pendingRecs
      .slice()
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
      .slice(0, 3)
      .map((r) => ({
        id: r.id,
        // the same mid-word cut as the Inbox list had — this is the card he
        // screenshotted showing "...something new or actionable s"
        title: r.decision?.title || clampWords(r.text, 60) || 'Untitled',
        kindLabel: (r.kind || r.source || 'capture').replace(/-/g, ' ').toUpperCase(),
      })),
    onOpen: go('inbox'),
  };
  // PROJECTS (phase 1): a project that needs him is a card in the feed, in
  // both idioms; null when nothing waits, so Home is unchanged
  const projectsWaiting = projectsWaitingFor(st, go);
  // WHAT NOVA BELIEVES: about weekly, only when something is worth checking (valsBeliefs.js)
  const beliefsCard = beliefsHomeCard(st, app);
  // THE KEEPSAKE AND THE EASE LINE (mockup 150): one model for all three
  // Home idioms; nothing in demo mode, where no server decided anything
  const ks = demoMode ? { card: null, ease: null } : keepsakeModel({ held: st.liveOwnAccord, today: todayKey, local: st.ksLocal || {} });
  // THE DAY'S DRESS (mockup 151): the credit row on the day's own card, its
  // sheet and its receipt, from the one dress model (src/dressView.js)
  const dm = demoMode ? null : app.dressNow?.() || null;
  if (ks.card && ks.card.state === 'day') {
    const comingDown = !!st.dressLocal?.comingDown;
    ks.card = {
      ...ks.card,
      dress: dm ? {
        credit: dm.credit, trim: dm.look.trim,
        takenDown: dm.takenDown && !comingDown,
        // the receipt takes the row's place once the decorations are down (frame G)
        takenHere: dm.takenHere && !comingDown,
      } : null,
    };
  }
  const keepsake = ks.card || ks.ease ? {
    card: ks.card, ease: ks.ease, offHere: st.ksLocal?.takenOff === todayKey,
    takeOff: () => app.takeOffKeepsake(), putBack: () => app.putBackKeepsake(),
    push: () => app.pushAnyway(), unpush: () => app.easeAgain(),
    takeDown: dm ? () => app.takeDownDress() : null,
    putUp: dm ? () => app.putUpDress() : null,
    openSheet: dm ? () => app.openDressSheet() : null,
  } : null;

  return {
    keepsake,
    // connection truth
    connectionStatus: st.connectionStatus,
    statusChip,
    missionStatusItems,
    statusBanner,
    offlineCard,
    offlineMark,
    suggestedFocus,
    planToday,
    stuckCard,
    // C2 — THE one thing. The first priority he has not settled becomes the
    // only card on the screen allowed to be loud; the rest drop to rows.
    oneThing: (() => {
      if (!planToday || !['pending', 'filed'].includes(planToday.state)) return null;
      const pick = pickOneThing(planToday.priorities);
      // `text` is what both Home idioms render. The record's field is `do`, and
      // nothing ever mapped it: the card showed only the why, in the title's place.
      return pick ? { ...pick.priority, text: pick.priority.do, index: pick.index } : null;
    })(),
    // C3 — the record moment: the morning after a PR, shown once. The date
    // shown is remembered per device; a moment is not a badge.
    prMoment: (() => {
      if (demoMode) return null;
      let seen = null;
      try { seen = localStorage.getItem('novaos.prMomentSeen'); } catch { /* best-effort */ }
      const m = prMomentFor(st.liveTrainOverview?.momentum?.prs || [], seen, localDateISO());
      return m ? { ...m, dismiss: () => { try { localStorage.setItem('novaos.prMomentSeen', m.date); } catch { /* best-effort */ } app.setState({ prMomentTick: (st.prMomentTick || 0) + 1 }); }, openTrain: go('workouts') } : null;
    })(),
    // THE WALK-AWAY SURFACE. His ask, 16 Sep, from the Claude advertisement:
    // set a big task, go and do your own thing, come back with it ready. The
    // planner has always kept live per-step state — runPlan writes the record
    // on every transition — and nothing showed it to him. So he could delegate
    // and then had no way to know whether anything was happening, which is the
    // difference between walking away and abandoning it.
    //
    // Two states, one card, because they answer the same question:
    //   RUNNING — which step, of how many, and which ones are already in.
    //   READY   — it finished while he was gone, and is waiting to be read.
    // Neither is dismissible: a running plan stops showing when it stops
    // running, and a finished one when he opens it. A card he can wave away
    // would be a card that lies about work still in flight.
    runningPlan: (() => {
      if (demoMode) return null;
      const card = planCardFrom(inboxItems);
      if (!card) return null;
      // WHERE THE TAP GOES IS THE WHOLE POINT. His report, 21 Sep: a finished
      // plan sent him to the Inbox, where all he could do was agree to file a
      // note — "this does not give me a succinct response from Nova itself
      // about what actions to actually take". READY now opens the
      // conversation and asks the question for him. RUNNING still opens the
      // record.
      const open = card.state === 'ready' ? () => app.walkThroughPlan()
        : () => app.openCapture(card.id);
      return { ...card, open };
    })(),
    // IT LANDED — ON HOME TOO. His ask, 15 Sep: the Inbox strip was right, and
    // he wants it here as well, "so I can see and dismiss it from there",
    // Home being the screen that changes across the day as things become
    // relevant.
    //
    // Today's settled captures only, and it STANDS DOWN once he has seen them:
    // dismissing stores the newest stamp, and the moment returns the next time
    // something lands after it. So it is a confirmation, never a badge — and a
    // capture sent from the Shortcut while he was not looking is exactly what
    // brings it back.
    landedMoment: (() => {
      if (demoMode) return null;
      const settled = inboxItems
        .map((r) => ({ r, at: r.filedAt || r.updatedAt || r.createdAt }))
        // the planner's own daily record is filed FOR him and is not a capture
        // that landed (the redesign's Inbox audit, 27 Sep)
        // HIS captures only (14 Oct, "it keeps popping up"): of nine records
        // that landed that day, six were Nova's own (dispatches, Coach notes,
        // the review, the plan), and each new one brought the card back. Those
        // arrive with their own cards and in the Inbox; this one confirms
        // what HE sent.
        .filter(({ r, at }) => ['filed', 'discarded', 'error'].includes(r.status) && r.kind !== 'plan-today'
          && HIS_CAPTURE_SOURCES.has(r.source) && isTodayISO(at))
        .sort((a, b) => String(b.at).localeCompare(String(a.at)));
      if (!settled.length) return null;
      const newest = String(settled[0].at);
      let seen = null;
      try { seen = localStorage.getItem('novaos.landedSeen'); } catch { /* best-effort */ }
      if (seen && String(seen) >= newest) return null;
      return {
        count: settled.length,
        filed: settled.filter(({ r }) => r.status === 'filed').length,
        items: settled.slice(0, 3).map(({ r }) => ({
          id: r.id,
          // the same door the Inbox strip opens: the Inbox, with this record
          // expanded and scrolled to
          open: () => app.openCapture(r.id),
          title: r.decision?.title || String(r.text || '').slice(0, 70) || 'a capture',
          status: r.status,
          where: r.status === 'filed' ? (r.destination || 'filed') : r.status === 'error' ? 'failed' : 'left alone',
          // the same rule valsInbox uses, so the two cannot drift into
          // disagreeing about what "analysed" means
          analysed: !!(r.analysed || (r.kind === 'video' && r.decision?.payload?.url)) && r.status === 'filed',
        })),
        dismiss: () => {
          try { localStorage.setItem('novaos.landedSeen', newest); } catch { /* best-effort */ }
          app.setState({ landedTick: (st.landedTick || 0) + 1 });
        },
        openInbox: go('inbox'),
      };
    })(),
    // THE REPERTOIRE, OPENED — his ask, 15 Sep: view the whole catalogue and
    // all the research, from the technique card on Home. Loaded on demand (the
    // report bodies are tens of thousands of characters and Home needs none of
    // them), so `loaded` is false until the fetch lands and the view says so
    // rather than rendering an empty catalogue as "nothing here".
    repertoireBook: st.repertoireBookOpen ? (() => {
      const all = st.liveRepertoireAll;
      const techniques = all?.techniques || [];
      return {
        loaded: !!all,
        tab: st.repertoireTab === 'research' ? 'research' : 'techniques',
        setTab: (tab) => app.setState({ repertoireTab: tab }),
        families: groupFamilies(techniques),
        reports: shapeReports(all?.reports || [], st.repertoireOpenReport),
        techniqueCount: techniques.length,
        reportCount: (all?.reports || []).length,
        empty: all ? 'Nothing in your Repertoire yet.' : 'Loading…',
        toggleReport: (id) => app.setState({ repertoireOpenReport: st.repertoireOpenReport === id ? null : id }),
        vtName: st.liveRepertoire?.technique?.id ? `technique-${st.liveRepertoire.technique.id}` : null,
        close: () => app.withTransition(() => app.setState({ repertoireBookOpen: false, repertoireOpenReport: null })),
      };
    })() : null,
    // THE LEADER BOX, ONE FACE (mockup 124, approved 6 Dec 2026). The Leader
    // was rebuilt around his growth: one focus, one line to try today. The
    // box holds that, in the focus strand's hue, and a tap opens the Leader.
    // The second face (his situation and its daily question about work) went
    // with the question. One view model, every Home idiom.
    // His instruction, 18 Sep: the lead leads in the hour before work, because
    // that is when it is actionable. One definition, shared with the Telegram
    // reminder that fires on the same edge — see src/workBlock.js.
    leadFirst: !demoMode && !!(st.liveLeaderGrowth || st.liveLeader) && leadLeadsNow(st.liveCalendar, nowMin),
    leaderBox: (() => {
      // the invented fixture (src/leader/fixture.js) only when asked for, so
      // the box can be looked at without a server; never on by default
      const fx = fixtureKind();
      if (demoMode && !fx) return null;
      const face = boxFace(fx ? makeFixture(fx) : st.liveLeaderGrowth, st.liveLeader?.today);
      if (!face) return null;
      // WHY IT HAS MOVED. Within the hour before a work block the lead goes to
      // the top of Home (see src/workBlock.js), and the card says so — a panel
      // that reorders itself silently reads as a layout bug.
      // ...and it stays there THROUGH the block (his call, 19 Sep), where the
      // honest line is what is left rather than "in 40 minutes", which would
      // simply be false once he has started.
      const nowBlock = currentWorkBlock(st.liveCalendar, nowMin);
      const ahead = nowBlock ? null : nextWorkBlock(st.liveCalendar, nowMin);
      const soon = nowBlock
        ? { minutes: nowBlock.minutesLeft, words: leftWords(nowBlock.minutesLeft), label: nowBlock.label, during: true }
        : (ahead && ahead.startsIn <= 60
          ? { minutes: ahead.startsIn, words: untilWords(ahead.startsIn), label: ahead.label, during: false }
          : null);
      const one = { key: 'lead', ...face };
      return { faces: [one], face: one, index: 0, count: 1, soon, next: null, prev: null, select: null, openLeader: go('leader') };
    })(),
    // TODAY'S TECHNIQUE — his ask, 15 Sep: "present me with one of these
    // psychological tricks/techniques daily that I can develop and use".
    //
    // It is a CARD, not a moment: it does not stand down when seen, because
    // the point is to come back to it and mark whether he actually did it.
    // What it shows changes once he answers — before, it is a drill with two
    // buttons; after, it is a receipt with the streak and the option to change
    // his mind. The server decides WHICH technique (one pure function of
    // catalogue, state and date), so this never re-rolls on a re-render and
    // Home can never disagree with what the morning brief said.
    todayTechnique: (() => {
      if (demoMode) return null;
      const r = st.liveRepertoire;
      if (!r) return null; // still loading — never renders as "nothing yet"
      if (!r.technique) return r.reason ? { empty: true, reason: r.reason, openInbox: go('inbox') } : null;
      const t = r.technique;
      // THE REVEAL (25 Sep, the Hormozi reel): a NEW technique he has not
      // answered arrives sealed on a reel, once a day per device. The reel
      // always lands on today's pick — the target is the technique itself,
      // not whatever the list happens to lead with — and passes the others
      // still waiting, in the order the server sent them (curriculum order).
      const waiting = Array.isArray(r.reel) ? r.reel.filter((x) => x && x.id !== t.id) : [];
      const sealed = r.mode === 'new' && !r.outcome && !!r.date && waiting.length >= 1 && st.techniqueRevealedOn !== r.date;
      return {
        name: t.name,
        family: t.family,
        summary: t.summary || '',
        move: t.move || '',
        drill: t.drill || '',
        tell: t.tell || '',
        source: t.source || '',
        mode: r.mode,                       // 'new' | 'second' | 'review'
        // ONE label, read by both idioms — his rota gives a technique two days,
        // and a card that says nothing about which day it is looks like a bug
        // the second morning
        modeLabel: r.mode === 'second' ? 'Today’s technique · day two'
          : r.mode === 'review' ? 'Today’s technique · again'
            : 'Today’s technique',
        why: r.why || null,                  // why it came back, when it is a review
        position: r.position, total: r.total,
        outcome: r.outcome || null,          // 'tried' | 'skipped' | null
        tried: r.tried || 0,
        result: r.result || null,
        // the practised mark says whether it landed, once Wrap the day has asked
        practisedLabel: r.result === 'landed' ? 'Practised · it landed' : r.result === 'missed' ? 'Practised · didn’t land yet' : 'Practised',
        streak: r.streak || 0,
        openAll: () => app.openRepertoireBook(),
        // THE MORPH. The card carries a shared view-transition-name and the
        // book's panel carries the SAME one, so the card expands into it
        // instead of the screen cutting. It must be unique in the document at
        // the moment of the transition, so the card drops the name while the
        // book holds it — the guard valsRecipes already keeps.
        vtName: st.repertoireBookOpen ? undefined : `technique-${r.technique.id}`,
        markTried: () => app.markPractice('tried'),
        markSkipped: () => app.markPractice('skipped'),
        reel: sealed ? {
          rows: buildReelRows({
            start: { key: 'cta', cta: true },
            others: waiting.map((x) => ({ key: x.id, text: shortTechniqueName(x.name) })),
            target: { key: t.id, text: shortTechniqueName(t.name) },
          }),
          spinning: st.techniqueSpin === r.date,
          caption: 'New today, and next in line in your curriculum.',
        } : null,
        reveal: () => app.revealTechnique(),
        landed: () => app.finishTechniqueReveal(),
      };
    })(),
    // B1 — the ring cluster. Colour is the verdict (missionFocus.ringState);
    // the readiness ring comes from the same overview Train draws it from.
    ringVitals,
    // which ring leads today, or null when nothing is behind (missionFocus.js)
    focalVital: pickFocalVital(ringVitals),
    commandDeck,
    projectsWaiting,
    beliefsCard,
    noteCard,
    // WAS THAT YOUR WHOLE NIGHT? (3 Nov 2026): one question, as content, the
    // day a night recorded far shorter than his usual; both idioms draw it
    // from this one field (src/SleepCheckCard.jsx)
    sleepCheck: sleepQuestion(app, st, demoMode, todayKey),
    // WRAP THE DAY (server/lib/wrapDay.js): the evening card. It waits for
    // his last logged meal or 6pm, says the day in one counted sentence, and
    // names the one thing that still fixes it — the moment the sweep found
    // nobody was using. Dismissed once a day; back tomorrow.
    //
    // It wears the house objects: the ring (the best thing in the product —
    // colour is the verdict, a gap is dashed not zero) and the serif line
    // both screens use for news. Same view model feeds the classic HUD and
    // the Apple twin, so they can never drift apart.
    // THE MONDAY CHECK-IN (mockup 136, approved 13 Dec 2026): on Home the
    // Monday it runs, and any day a card it filed still waits on him. The
    // first time, it says what it is (the feature guides, src/guides.js).
    checkinCard: (() => {
      if (demoMode || !st.fuelCheckin) return null;
      const model = checkinCached(st.fuelCheckin, localDateISO());
      if (!model?.latest || !model.homeToday) return null;
      const seen = (st.guidesSeen || []).includes('checkin');
      return {
        model,
        open: () => app.openCheckinFromHome(),
        guide: {
          show: !seen,
          text: 'Every Monday, Nova lays the last four weeks of your weigh-ins over what you logged, and tells you whether your calories should move.',
          dismiss: () => app.dismissGuide('checkin'),
        },
      };
    })(),
    wrapCard: (() => {
      const w = st.liveWrap;
      const q = techniqueQuestion(app, st, demoMode);
      const dismissed = (d) => !!(st.wrapDismissedOn && d && st.wrapDismissedOn === d);
      // a dev-only seed (`devSeed` on a liveWrap set from the console) lets the
      // card be drawn in demo for checking; a production build never has one
      const devSeed = !!(import.meta.env?.DEV && w?.devSeed);
      if ((demoMode && !devSeed) || !w?.show || !w.line || dismissed(w.facts?.date)) {
        // THE EVENING WITHOUT A PLATE: nothing logged to wrap (so no food
        // card), but today's technique is still waiting on its answer. From
        // 18:00, the wrap is just the question — and it stays to show its
        // receipt if he answered it here tonight.
        const day = st.liveRepertoire?.date;
        if (questionOnlyWrap(q, { hour: new Date().getHours(), day, dismissedOn: st.wrapDismissedOn, answeredOn: st.techniqueAnsweredOn })) {
          return { onlyTechnique: true, technique: q, note: 'Today’s technique', dismiss: () => app.dismissWrap(day) };
        }
        return null;
      }
      const f = w.facts || {};
      const eatenKcal = Math.round(f.eaten?.kcal || 0);
      const eatenP = Math.max(0, Math.round(f.eaten?.p || 0));
      const target = f.targets?.kcal || null;
      const floor = f.targets?.protein || null;
      const pPct = floor ? Math.round((eatenP / floor) * 100) : 0;
      const kPct = target ? Math.round((eatenKcal / target) * 100) : 0;
      // GLASS FOCUS (15 Oct): askFor's ladder, the lens on the rung it picked
      // (src/wrapLadder.js); with it drawn, the line drops its "Tomorrow:"
      const focus = wrapLadder(f, w.ask);
      return {
        line: focus ? lineWithoutTomorrow(w.line, w.ask) : w.line,
        focus,
        floorMet: f.floorMet,
        // Under target is not a miss on a cut — only going over is worth a
        // colour. Protein keeps the real thresholds (90 / 50).
        rings: [
          {
            key: 'protein', label: 'PROTEIN', value: foodQuiet ? '—' : String(eatenP), small: floor ? `/${floor}G` : '',
            pct: foodQuiet ? 0 : pPct, state: floor && !foodQuiet ? ringState({ value: String(eatenP), pct: pPct }) : 'absent',
            hint: foodQuiet ? 'NOT LOGGED' : floor ? (f.floorMet ? 'FLOOR CLEARED' : `${f.proteinShort}G SHORT`) : 'NO FLOOR SET',
          },
          {
            key: 'fuel', label: 'EATEN', value: foodQuiet ? '—' : eatenKcal.toLocaleString(), small: target ? `/${target.toLocaleString()}` : '',
            pct: target && !foodQuiet ? Math.min(kPct, 100) : 0, state: !target || foodQuiet ? 'absent' : f.kcalLeft < -100 ? 'behind' : 'good',
            hint: foodQuiet ? 'NOT LOGGED' : target ? (f.kcalLeft > 0 ? `${Math.round(f.kcalLeft).toLocaleString()} LEFT` : f.kcalLeft < 0 ? `${Math.round(-f.kcalLeft).toLocaleString()} OVER` : 'ON TARGET') : 'NO TARGET SET',
          },
        ],
        note: f.floorMet == null ? 'No floor set' : f.floorMet ? 'Floor cleared' : `${f.proteinShort} g short`,
        fix: w.closer ? `${w.closer.name} ${w.closer.inFridge ? 'is in the fridge' : 'is on the plan'} · +${w.closer.protein} g for ${Math.round(w.closer.kcal).toLocaleString()} kcal` : null,
        speak: () => app.speakWrap(),
        openFuel: () => app.navigate('recipes'),
        dismiss: () => app.dismissWrap(),
        technique: q,
      };
    })(),
    bootInfo: {
      vaultLine: demoMode ? 'VAULT · DEMO DATA' : st.liveNotes ? `VAULT · ${st.liveNotes.length} NOTES LINKED` : 'VAULT · CONNECTING…',
      recipesLine: demoMode ? 'MODE · SHOWCASE' : st.liveRecipes ? `RECIPES · ${st.liveRecipes.length} LOADED` : 'RECIPES · CONNECTING…',
      agentsLine: demoMode ? 'AGENTS · CONCEPT PREVIEW' : st.liveJournalEntries ? `JOURNAL · ${st.liveJournalEntries.length} DAYS` : 'JOURNAL · CONNECTING…',
      // the app has booted: the assembling core jumps to its end and the boot
      // leaves (src/Boot.jsx); gone() takes it away once it has faded
      ready: !!st.booted,
      gone: () => app.setState({ bootGone: true }),
    },

    // hero
    heroDate,
    agentsLiveLabel: agentsWorking.eyebrow,
    agentsIndexLabel: agentsWorking.index,
    systemsLabel,
    heroTagline,
    heroTaglineTopic,
    heroStand,
    onEngage,
    satSleep,
    satSteps,
    satProtein,
    coreLabel: st.micOn ? 'NOVA · LISTENING' : 'NOVA · STANDING BY',
    coreWaveOn: st.micOn,
    openVoice: go('voice'),
    reviewMeta: reviewPage ? (reviewPage.type || 'concept').toUpperCase() : 'CONCEPT',

    // mission actions
    acceptRun: () => app.toastMsg('Zone-2 run locked for tomorrow, 7:00 am ✓'),
    openProteinNote: () => app.navigate('notes', { openNoteId: 'n1' }),
    reviewSubs: () => app.toastMsg('CFO drafted the cancellations — review in tonight’s reflection'),
    usingLiveHealthInsight: usingLiveNotes && !!st.liveHealthInsight,
    // the scripted demo insights only ever render in demo mode — a connected
    // session with no insight yet gets the honest empty text instead
    noticedShowDemo: demoMode,
    // each insight says how old it is (the metric tiles' staleness idiom:
    // fresh = no chip) and can be talked through in one tap
    healthInsightItems: ['morning', 'evening'].map((slot) => {
      const rec = st.liveHealthInsight?.[slot];
      if (!rec?.hasInsight) return null;
      const gen = rec.generatedAt ? new Date(rec.generatedAt) : null;
      const genDay = gen ? `${gen.getFullYear()}-${String(gen.getMonth() + 1).padStart(2, '0')}-${String(gen.getDate()).padStart(2, '0')}` : null;
      const yesterdayKey = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
      const age = !genDay || genDay === todayKey ? '' : genDay === yesterdayKey ? `yesterday ${slot}` : `${genDay} ${slot}`;
      return { key: slot, label: slot.toUpperCase(), text: rec.insight, age, talk: () => app.askAboutInsight(rec.insight) };
    }).filter(Boolean),
    // THREE HONEST EMPTY STATES, not one: no health data connected; a fresh
    // run that found nothing worth raising (a success — it reads like one);
    // and simply not yet today
    healthInsightEmptyText: (() => {
      if (!st.liveHealthDays?.length) return "Nova hasn't spotted a pattern yet — connect your Apple Health data to start getting daily insights here.";
      const slots = ['morning', 'evening'].map((s) => st.liveHealthInsight?.[s]).filter(Boolean);
      const freshQuiet = slots.some((r) => r.generatedAt && r.date === todayKey && !r.hasInsight);
      if (freshQuiet) return 'Nothing worth flagging today — signals look steady.';
      const h = new Date().getHours();
      return h < 6 ? 'No insight yet today — the morning read arrives after 06:00.' : 'No insight yet today — the morning read lands after 06:00, the evening one after 18:00.';
    })(),
    // streaks — pure computed momentum, no AI involved, so it's always
    // honest and free to show regardless of whether an insight generated
    streakBadges: st.liveStreaks
      ? [
          st.liveStreaks.workoutStreak >= 2 ? { key: 'workout', label: `${st.liveStreaks.workoutStreak}-${st.liveStreaks.workoutStreakUnit === 'sessions' ? 'SESSION' : 'DAY'} WORKOUT STREAK`, hue: '224,178,106' } : null,
          st.liveStreaks.stepGoalStreak >= 2 ? { key: 'steps', label: `${st.liveStreaks.stepGoalStreak}-DAY STEP GOAL STREAK`, hue: '95,232,168' } : null,
          st.liveStreaks.sleepGoalStreak >= 2 ? { key: 'sleep', label: `${st.liveStreaks.sleepGoalStreak}-DAY SLEEP GOAL STREAK`, hue: '89,230,255' } : null,
        ].filter(Boolean)
      : [],
    bodyMetrics,
    bodyMetricsMeta: demoMode ? 'DEMO DATA' : 'APPLE HEALTH · FOOD LOG',
    // WHAT TODAY HELD, not what was merely scheduled (his report, 3 Oct):
    // once a session is filed, both Home idioms say that instead — the
    // same doneTodayCard the Gym tab and Train's Done Today card read
    // (src/doneToday.js homeTrainingCard), so Home can never name a
    // session he already finished. Untouched while nothing is filed.
    ...(() => {
      const scheduled = {
        k: usingLiveWorkouts
          ? (todayRoutine ? 'TRAIN · TODAY' : todayActiveRest ? 'TRAIN · ACTIVE REST' : 'TRAIN · REST DAY')
          : demoMode ? 'TRAIN · 17:30' : 'TRAIN · OFFLINE',
        label: usingLiveWorkouts
          ? (todayRoutine ? todayRoutine.name : todayActiveRest ? 'Active rest' : (liveRoutines.length ? 'No routine scheduled' : 'Build a routine in Train'))
          : demoMode ? 'Push day · week 6' : 'Not synced',
        meta: usingLiveWorkouts
          ? (todayRoutine ? (todayPlanFor(st.liveTrainToday, todayRoutine.id)
              // a Coach card he said yes to changes TODAY's session only (src/trainToday.js)
              ? `Today only: ${todayLines(st.liveTrainToday).length} change${todayLines(st.liveTrainToday).length === 1 ? '' : 's'} · your routine is unchanged`
              : `${todayRoutine.exercises.length} exercise${todayRoutine.exercises.length === 1 ? '' : 's'} · tap to open Train`) : todayActiveRest ? 'Walk or stretch — no weights today' : 'Plan your week in Train →')
          : demoMode ? '6 lifts · 42 min · bench PR watch' : 'reconnect to load your plan',
      };
      const card = usingLiveWorkouts ? homeTrainingCard(st.liveTrainOverview?.doneToday, scheduled) : scheduled;
      return { workoutCardK: card.k, workoutCardLabel: card.label, workoutCardMeta: card.meta };
    })(),
    todayIsLive: !!st.liveCalendar && !isOffline,
    // day-scoped cache honesty: offline data from another DAY says which day it
    // is — cached events rendering under "TODAY" as if fresh was a quiet lie
    todayStaleLabel: (() => {
      if (!isOffline || !st.liveCalendar || !st.lastSyncAt) return null;
      const cacheDay = new Date(st.lastSyncAt).toDateString();
      return cacheDay !== new Date().toDateString()
        ? `FROM ${new Date(st.lastSyncAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }).toUpperCase()} · OFFLINE`
        : 'OFFLINE · LAST-KNOWN';
    })(),
    // Three honest cases: live calendar events; connected but calendar not
    // set up (say so — never demo events); pure demo mode keeps the
    // fictional schedule (global demo banner marks it).
    todayEvents: st.liveCalendar
      ? (st.liveCalendar.length
          ? markNow(st.liveCalendar.map(e => ({ time: e.time, end: e.end, label: e.label, recurring: e.recurring, category: e.calendar, categoryHue: categoryHue(e.calendar) })))
          : [{ time: '', label: 'Nothing on the calendar today' }])
      : !demoMode
        ? [{ time: '', label: 'Calendar not connected — set iCloud credentials in server/.env' }]
        : markNow([
            { time: '09:00', end: '11:00', label: 'Deep work — video script' },
            { time: '12:30', end: '13:30', label: 'Lunch — burrito bowl · 52g P' },
            { time: '17:30', end: '19:00', label: 'Gym — push day · wk 6' },
            { time: '20:00', end: '21:00', label: 'Reflection with Commander' },
          ]),
    // Ask Nova to schedule something — drafts a confirm-first proposal, never
    // writes the calendar until it's approved in the inbox.
    calCmdEnabled: !demoMode && !isOffline,
    calCmd: st.calCmdText,
    setCalCmd: (e) => app.setCalCmd(e),
    calCmdBusy: st.calCmdBusy,
    sendCalCmd: () => app.sendCalendarCommand(),

    // week/month view — the next 14 days grouped by day, opened from TODAY
    openCalendarView: () => app.openCalendarView(),
    calendarView: st.calendarViewOpen ? {
      close: () => app.setState({ calendarViewOpen: false }),
      loaded: st.liveCalendarRange != null,
      error: !!st.calendarRangeError,
      retry: () => { app.setState({ calendarRangeError: false }); app.loadCalendarRange(); },
      days: groupByDay(st.liveCalendarRange || []),
      count: (st.liveCalendarRange || []).length,
    } : null,

    // the running focus block, if any — rendered by the self-ticking FocusChip
    focusChip: st.focusSession ? {
      label: st.focusSession.label,
      endsAt: st.focusSession.endsAt,
      log: () => app.logFocusBlock(),
      dismiss: () => app.dismissFocusBlock(),
    } : null,

    // day-history overlay + manual edit, opened from the steps satellite
    // (Pedometer++-style bars) or the WEIGHT tile (weight list — landing on a
    // steps graph after tapping WEIGHT was a wrong turn); both modes share
    // the same per-day editor and save path
    stepsOverlay: st.stepsOverlayOpen ? (() => {
      const week = buildStepsWeek(st.liveHealthDays, STEP_GOAL);
      const withData = week.filter((d) => d.hasData);
      const weightSpanDays = buildWeightSpan(st.liveHealthDays);
      const editDay = st.stepEditDate
        ? week.find((d) => d.date === st.stepEditDate) || weightSpanDays.find((d) => d.date === st.stepEditDate)
        : null;
      const startEditFor = (date, steps) => {
        const healthDay = (st.liveHealthDays || []).find((h) => h.date === date);
        return () => app.setState({ stepEditDate: date, stepEditValue: steps != null ? String(steps) : '', stepEditWeight: healthDay?.weightKg != null && healthDay.weightKg !== 0 ? String(healthDay.weightKg) : '' });
      };
      return {
        mode: st.stepsOverlayMode === 'weight' ? 'weight' : 'steps',
        vtName: `vital-${st.stepsOverlayMode === 'weight' ? 'weight' : 'steps'}`,
      close: () => app.withTransition(() => app.setState({ stepsOverlayOpen: false, stepEditDate: null })),
        goal: STEP_GOAL,
        current: stepsCurrent,
        currentIsStale: !!(stepsDay && stepsDay.date !== todayKey),
        days: week.map((d) => {
          const healthDay = (st.liveHealthDays || []).find((h) => h.date === d.date);
          return { ...d, editing: d.date === st.stepEditDate, startEdit: () => app.setState({ stepEditDate: d.date, stepEditValue: d.steps != null ? String(d.steps) : '', stepEditWeight: healthDay?.weightKg != null && healthDay.weightKg !== 0 ? String(healthDay.weightKg) : '' }) };
        }),
        weightDays: weightSpanDays.map((d) => ({
          ...d,
          editing: d.date === st.stepEditDate,
          startEdit: startEditFor(d.date, (st.liveHealthDays || []).find((h) => h.date === d.date)?.steps),
        })),
        // honest hero for weight mode: latest reading + the same trend the
        // tile and the coach see, or a plain statement that nothing exists yet
        weightHero: weightLatest
          ? {
              kg: (Math.round(weightLatest.weightKg * 10) / 10).toFixed(1),
              sub: `${weightDated ? `logged ${weightDated.toLowerCase()}` : 'today'} · ${weightDelta == null ? 'single reading — no trend yet' : `${weightDelta > 0 ? '+' : ''}${weightDelta} kg over ${weightSpan} days`}`,
            }
          : null,
        total: withData.reduce((s, d) => s + d.steps, 0),
        totalKm: +withData.reduce((s, d) => s + (d.km || 0), 0).toFixed(1),
        editDate: st.stepEditDate,
        editLabel: editDay ? editDay.full : '',
        editValue: st.stepEditValue,
        setEditValue: (e) => app.setState({ stepEditValue: e.target.value }),
        editWeight: st.stepEditWeight,
        setEditWeight: (e) => app.setState({ stepEditWeight: e.target.value }),
        // the latest known bodyweight, honestly dated — the nutrition loop-closer
        latestWeight: (() => {
          const w = [...(st.liveHealthDays || [])].reverse().find((d) => hasMetric(d, 'weightKg'));
          return w ? { kg: w.weightKg, date: w.date } : null;
        })(),
        saveEdit: () => app.saveStepEdit(),
        cancelEdit: () => app.setState({ stepEditDate: null }),
      };
    })() : null,
  };
}
