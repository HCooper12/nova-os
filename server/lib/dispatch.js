import { fullyLogged } from './foodRead.js';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { mondayOf } from './cadence.js';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { loadRecentDays } from './healthData.js';
import { loadRecentDays as loadNutritionDays } from './nutritionLog.js';
import { fetchEventsForDay } from './calendar.js';
import { loadRecipeData } from './recipes.js';
import { loadRotation, uncountedNote } from './rotation.js';
import { getToday as getFoodLogToday, totalsOf as foodTotalsOf } from './foodLog.js';
import { loadExerciseLibrary } from './exercises.js';
import { loadRoutines, WEEKDAYS, ACTIVE_REST } from './workouts.js';
import { loadSessions } from './workoutSessions.js';
import { computeStreaks } from './streaks.js';
import { Vault } from './vault.js';
import { createRecord, listRecords, updateRecord } from './inboxStore.js';
import { fileDecision } from './inbox.js';

// The briefs — Morning Dispatch (the day ahead), Evening Debrief (how the
// day actually went, and tomorrow's first block), and the Weekly Review
// (Sundays: this week against last). All are composed ENTIRELY from real
// data (no model call) and ride the inbox rails on their own trust ladders:
// draft → pending queue for approval; auto → filed into the journal (still
// on the record, still undoable); off → silent.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const CONFIG_PATH = () => path.join(dataRoot(), 'dispatch.json');

export const DISPATCH_MODES = ['off', 'draft', 'auto'];
export const DISPATCH_SLOTS = ['morning', 'evening', 'weekly'];
const DEFAULTS = {
  morning: { mode: 'draft', hour: 7 },
  evening: { mode: 'draft', hour: 21 },
  weekly: { mode: 'draft', hour: 17 },
};

function pad(n) {
  return String(n).padStart(2, '0');
}
function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
// Monday 00:00 of the week containing `now`, offset by whole weeks.

function normalizeSlotConfig(raw, fallback) {
  return {
    mode: DISPATCH_MODES.includes(raw?.mode) ? raw.mode : fallback.mode,
    hour: Number.isInteger(raw?.hour) && raw.hour >= 0 && raw.hour <= 23 ? raw.hour : fallback.hour,
  };
}

function defaultConfig() {
  return Object.fromEntries(DISPATCH_SLOTS.map((s) => [s, { ...DEFAULTS[s] }]));
}

export async function getDispatchConfig() {
  if (!existsSync(CONFIG_PATH())) return defaultConfig();
  try {
    const raw = JSON.parse(await readFile(CONFIG_PATH(), 'utf8'));
    // migrate the original single-slot shape ({mode, hour} = the morning)
    if (raw.mode !== undefined && raw.morning === undefined) {
      return { ...defaultConfig(), morning: normalizeSlotConfig(raw, DEFAULTS.morning) };
    }
    return Object.fromEntries(DISPATCH_SLOTS.map((s) => [s, normalizeSlotConfig(raw[s], DEFAULTS[s])]));
  } catch {
    return defaultConfig();
  }
}

export async function setDispatchConfig(slot, patch) {
  if (!DISPATCH_SLOTS.includes(slot)) throw new Error(`slot must be one of: ${DISPATCH_SLOTS.join(', ')}`);
  const current = await getDispatchConfig();
  current[slot] = normalizeSlotConfig({ ...current[slot], ...patch }, current[slot]);
  await mkdir(dataRoot(), { recursive: true });
  const tmp = CONFIG_PATH() + '.tmp';
  await writeFile(tmp, JSON.stringify(current, null, 2), 'utf8');
  await rename(tmp, CONFIG_PATH());
  return current;
}

/* ------------------------------ composition ------------------------------ */

// The daily-review pick USED TO be a date-hash twin kept in sync with
// App.jsx by hand (dailyReviewIndex) and pinned here by a fixture test — and
// the two drifted once already (the client hashed the UTC date, so before
// 10:00 in Melbourne the morning brief named one concept and the home
// screen showed another). The pick now lives on the server alone
// (conceptReview.js, the forgetting-curve schedule); this just reads its
// queue head so the brief names the same concept the Daily review card
// shows, with nothing left to keep in sync.

async function streakLine(vaultPath) {
  const s = await computeStreaks(vaultPath);
  const bits = [
    s.workoutStreak >= 2 ? `${s.workoutStreak}-${s.workoutStreakUnit === 'sessions' ? 'session' : 'day'} workout streak` : null,
    s.stepGoalStreak >= 2 ? `${s.stepGoalStreak}-day step-goal streak` : null,
    s.sleepGoalStreak >= 2 ? `${s.sleepGoalStreak}-day sleep-goal streak` : null,
  ].filter(Boolean);
  return bits.length ? `**Streaks.** ${bits.join(' · ')}.` : null;
}

function scheduledRoutineFor(routines, schedule, date) {
  const dayKey = WEEKDAYS[(date.getDay() + 6) % 7]; // JS Sunday=0 → weekdays array starts Monday
  const routineId = schedule?.[dayKey];
  return routines.find((r) => r.id === routineId) || null;
}

// Active rest (a walk/stretch day, no weights) is a schedule value, not a
// routine — resolving it through scheduledRoutineFor yields null, which used
// to make the briefs call it a plain "Rest day". Two readers of one schedule
// value must tell the same story (see trainingCheck.js).
function isActiveRestDay(schedule, date) {
  const dayKey = WEEKDAYS[(date.getDay() + 6) % 7];
  return schedule?.[dayKey] === ACTIVE_REST;
}

// Every section degrades honestly when its source is missing — the brief
// says what it can't see instead of inventing.
async function composeMorning(vaultPath, now) {
  const lines = [];

  // recovery
  try {
    const days = await loadRecentDays(7);
    const latest = [...days].reverse().find((d) => d.hrv != null || d.sleepAsleepMinutes != null || d.restingHeartRate != null);
    if (latest) {
      const bits = [];
      if (latest.hrv != null) {
        const others = days.filter((d) => d !== latest && d.hrv != null);
        const base = others.length ? others.reduce((s, d) => s + d.hrv, 0) / others.length : null;
        const delta = base ? Math.round(((latest.hrv - base) / base) * 100) : null;
        bits.push(`HRV ${Math.round(latest.hrv * 10) / 10} ms${delta != null ? ` (${delta >= 0 ? '+' : ''}${delta}% vs 7-day avg)` : ''}`);
      }
      if (latest.restingHeartRate != null) bits.push(`resting ${Math.round(latest.restingHeartRate)} bpm`);
      if (latest.sleepAsleepMinutes != null) bits.push(`${Math.floor(latest.sleepAsleepMinutes / 60)}h ${pad(latest.sleepAsleepMinutes % 60)}m asleep`);
      if (latest.steps != null) bits.push(`${latest.steps.toLocaleString()} steps`);
      // stale data must SAY it's stale — a three-day-old number quietly
      // presented as "yesterday" is a lie by omission
      const ageDays = Math.round((new Date(todayISO(now)) - new Date(latest.date)) / 86400000);
      const staleTag = ageDays > 1 ? ` (last data ${ageDays} days old — the health push isn't running)` : '';
      lines.push(`**Recovery.** ${bits.join(', ')}.${staleTag}`);
      // yesterday missing or only a mid-day partial → say so THIS morning,
      // with the fix path (the missed-steps saga hid because nothing spoke up)
      const { yesterdayStepsShape } = await import('./healthData.js');
      const yd = yesterdayStepsShape(days, now); // one rule with Guardian's health-feed check
      if (yd.kind === 'missing') {
        lines.push(`**Steps gap.** Yesterday (${yd.yIso}) never arrived — the overnight push didn't land. Tap the Steps ring → yesterday to enter it from Pedometer++.`);
      } else if (yd.kind === 'partial') {
        lines.push(`**Steps gap.** Yesterday shows ${yd.day.steps.toLocaleString()} — a partial from ${String(yd.receivedAt.getHours()).padStart(2, '0')}:${String(yd.receivedAt.getMinutes()).padStart(2, '0')}, not the day's total. Tap the Steps ring to correct it.`);
      }
    } else {
      lines.push('**Recovery.** No health data yet.');
    }
  } catch {
    lines.push('**Recovery.** Unavailable.');
  }

  // calendar
  try {
    const events = await fetchEventsForDay(now);
    lines.push(events.length
      ? `**Today.** ${events.map((e) => `${e.time || '—'} ${e.label}`).join(' · ')}.`
      : '**Today.** Clear calendar.');
  } catch {
    lines.push('**Today.** Calendar unavailable.');
  }

  // fuel (the plan)
  try {
    const { recipes, profile } = await loadRecipeData(vaultPath);
    const rotation = await loadRotation(vaultPath, recipes);
    const foodLog = await getFoodLogToday();
    // rotation meals are IN the food log (foodLog.setRotationEntry), so the log
    // alone is the day's total; adding the rotation's consumed total counted them twice
    const eaten = Math.round(foodTotalsOf(foodLog.entries).p);
    const planned = Math.round(rotation.totals.p);
    const floor = profile?.proteinFloorG || null;
    lines.push(`**Fuel.** Rotation plans ${planned}g protein${floor ? ` against your ${floor}g floor` : ''}${uncountedNote(rotation)}; ${eaten > 0 ? `${eaten}g already down` : 'nothing marked eaten yet'}.`);
  } catch {
    lines.push('**Fuel.** Rotation unavailable.');
  }

  // yesterday's food, from the real log against that day's own targets. A
  // line inside the brief that already goes out, never a notification.
  try {
    const { yesterdayFoodLine } = await import('./foodBrief.js');
    const food = await yesterdayFoodLine(vaultPath, now);
    if (food) lines.push(food);
  } catch { /* optional */ }
  try {
    const { fuelCheckLine } = await import('./foodBrief.js');
    const check = await fuelCheckLine(vaultPath, now);
    if (check) lines.push(check);
  } catch { /* optional */ }

  // training (the plan) + the Coach's deload advisory when recovery says so
  try {
    const { exercises } = await loadExerciseLibrary(vaultPath);
    const { routines, schedule } = await loadRoutines(vaultPath, exercises);
    const routine = scheduledRoutineFor(routines, schedule, now);
    let line = routine
      ? `**Training.** ${routine.name} is scheduled — ${routine.exercises.length} exercise${routine.exercises.length === 1 ? '' : 's'}.`
      : isActiveRestDay(schedule, now)
        ? '**Training.** Active rest — a walk for your steps or a stretch; no weights today.'
        : '**Training.** Rest day.';
    try {
      const { computeDeloadSignal } = await import('./coach.js');
      const signal = computeDeloadSignal(await loadRecentDays(7));
      if (signal.advise && routine) line += ` Coach's advisory: ${signal.reason}.`;
      if (signal.advise) await (await import('./pausedDeficit.js')).proposePausedDeficit(vaultPath, { now });
    } catch { /* advisory is garnish */ }
    lines.push(line);
  } catch {
    lines.push('**Training.** Schedule unavailable.');
  }

  // A MAKE-UP DAY replaces the day's training line rather than adding to it
  try {
    const { makeupContext } = await import('./makeupDay.js');
    const mk = await makeupContext(now);
    if (mk) lines.push('**Today is a make-up.** ' + mk.replace(/^TODAY IS A MAKE-UP DAY, by his own plan\. /, ''));
  } catch { /* optional */ }

  // carried-over exercises due today/overdue — recorded training debt the
  // day-ahead brief used to be blind to
  try {
    const { listCarryovers } = await import('./workoutCarryover.js');
    const t = todayISO(now);
    const due = (await listCarryovers()).filter((c) => c.forDate <= t);
    if (due.length) {
      const bits = due.map((c) => `${c.exercises.map((e) => e.name).join(', ')} (${c.forDate < t ? 'overdue' : 'today'})`);
      lines.push(`**Carry-overs.** ${bits.join(' · ')} — waiting on Train.`);
    }
  } catch { /* optional */ }

  // training-vs-calendar conflicts — deterministic overlap check (the
  // Commander plan item, now that the calendar carries event times)
  try {
    const { dayConflicts } = await import('./weekPlan.js');
    const events = await fetchEventsForDay(now);
    const clashes = dayConflicts(events);
    if (clashes.length) lines.push(`**Conflicts.** ${clashes.join(' · ')} — ask Nova on Home to move one.`);
  } catch { /* optional */ }

  // open to-dos — the day-ahead brief had no tasks section at all
  try {
    const { listTodos } = await import('./todos.js');
    const { items } = await listTodos(vaultPath);
    const open = items.filter((x) => !x.checked);
    if (open.length) {
      lines.push(`**To-dos.** ${open.length} open${open.length ? ': ' + open.slice(0, 6).map((x) => x.text).join('; ') + (open.length > 6 ? '; …' : '') : ''}.`);
    }
  } catch { /* optional */ }

  // money (only when something needs eyes — silence is the CFO's success state)
  try {
    const { detectSubscriptions, listTransactions } = await import('./money.js');
    const subs = detectSubscriptions(await listTransactions({ sinceMonths: 13 }));
    const soon = subs.filter((s) => {
      const days = Math.round((new Date(s.nextExpected) - now) / 86400000);
      return days >= 0 && days <= 3;
    });
    if (soon.length) {
      lines.push(`**Money.** ${soon.map((s) => `${s.merchant} ~$${s.amount.toFixed(0)} expected ${s.nextExpected === todayISO(now) ? 'today' : s.nextExpected}`).join(' · ')}.`);
    }
  } catch { /* optional */ }

  // what the overnight queue landed while he slept
  try {
    const { overnightMorningLine } = await import('./overnight.js');
    const overnight = await overnightMorningLine();
    if (overnight) lines.push(overnight);
  } catch { /* optional */ }

  // what his projects did overnight, counted (Projects phase 3)
  try {
    const { projectsMorningLine } = await import('./projectScheduler.js');
    const projects = await projectsMorningLine(vaultPath);
    if (projects) lines.push(projects);
  } catch { /* optional */ }

  // the topic pulses refreshed overnight
  try {
    const { pulseMorningLine } = await import('./pulse.js');
    const pulse = await pulseMorningLine();
    if (pulse) lines.push(pulse);
  } catch { /* optional */ }

  // what's aging and waiting on him — follow-up until closed
  try {
    const { openLoopsLine } = await import('./openLoops.js');
    const loops = await openLoopsLine(vaultPath);
    if (loops) lines.push(loops);
  } catch { /* optional */ }

  try {
    const streaks = await streakLine(vaultPath);
    if (streaks) lines.push(streaks);
  } catch { /* optional garnish */ }

  // The Leader's idea of the day — a stored receipt, read deterministically;
  // no model sits in the brief path. Absent (not generated yet, lane off)
  // means absent: the brief never invents leadership advice.
  try {
    const { leadLineForBrief } = await import('./leader.js');
    const lead = await leadLineForBrief(now);
    if (lead) lines.push(lead);
  } catch { /* optional */ }

  // daily review concept — the server queue's own head, the same one the
  // Daily review card shows (conceptReview.js; no client-side twin anymore)
  try {
    const { reviewToday } = await import('./conceptReview.js');
    const vault = new Vault(vaultPath);
    const today = await reviewToday(vaultPath, vault, now);
    const head = today.items[0];
    if (head) lines.push(`**Review.** Today's concept: ${head.title}.`);
  } catch { /* optional */ }

  return lines;
}

// The debrief looks backwards (what actually happened) and one step forward.
async function composeEvening(vaultPath, now) {
  const lines = [];
  const t = todayISO(now);

  // fuel (the reality)
  try {
    // protein and calories together, one sum from the real log (rotation meals
    // are in it already), against the target in force today
    const { eveningFuelLine } = await import('./foodBrief.js');
    const fuel = await eveningFuelLine(vaultPath, now);
    if (!fuel) throw new Error('no food log');
    lines.push(fuel);
  } catch {
    lines.push('**Fuel.** Rotation unavailable.');
  }

  // training (the reality)
  try {
    const { exercises } = await loadExerciseLibrary(vaultPath);
    const { routines, schedule } = await loadRoutines(vaultPath, exercises);
    const scheduled = scheduledRoutineFor(routines, schedule, now);
    const sessions = await loadSessions(vaultPath, { limit: 3 });
    const todaySession = sessions.find((s) => s.date === t);
    if (todaySession) {
      const sets = todaySession.exercises.reduce((n, e) => n + e.sets.length, 0);
      lines.push(`**Training.** ${todaySession.routineName} logged — ${todaySession.exercises.length} exercises, ${sets} sets.`);
    } else if (scheduled) {
      lines.push(`**Training.** ${scheduled.name} was scheduled — nothing logged yet.`);
    } else if (isActiveRestDay(schedule, now)) {
      lines.push('**Training.** Active rest today — a walk or stretch counts, nothing to log.');
    } else {
      lines.push('**Training.** Rest day, as planned.');
    }
  } catch {
    lines.push('**Training.** Unavailable.');
  }

  // movement (today's steps, if the phone has sent them)
  try {
    const days = await loadRecentDays(2);
    const todayData = days.find((d) => d.date === t);
    if (todayData?.steps != null) lines.push(`**Movement.** ${todayData.steps.toLocaleString()} steps today.`);
  } catch { /* optional */ }

  // tomorrow (first blocks + training)
  try {
    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const bits = [];
    try {
      const events = await fetchEventsForDay(tomorrow);
      if (events.length) bits.push(events.slice(0, 3).map((e) => `${e.time || '—'} ${e.label}`).join(' · ') + (events.length > 3 ? ` · +${events.length - 3} more` : ''));
    } catch { /* calendar optional here */ }
    try {
      const { exercises } = await loadExerciseLibrary(vaultPath);
      const { routines, schedule } = await loadRoutines(vaultPath, exercises);
      const routine = scheduledRoutineFor(routines, schedule, tomorrow);
      if (routine) bits.push(`training: ${routine.name}`);
      else if (isActiveRestDay(schedule, tomorrow)) bits.push('training: active rest (walk / stretch)');
    } catch { /* optional */ }
    if (bits.length) lines.push(`**Tomorrow.** ${bits.join(' · ')}.`);
  } catch { /* optional */ }

  // to-dos — the open loops, where the day closes. The line format records
  // when a to-do was ADDED but not when it was ticked (todoLine.js), so
  // "checked today" is not knowable and is not claimed.
  try {
    const { listTodos } = await import('./todos.js');
    const { items } = await listTodos(vaultPath);
    const open = items.filter((x) => !x.checked);
    const ticked = items.filter((x) => x.checked).length;
    if (items.length) {
      const dated = open.filter((x) => x.added).sort((a, b) => a.added.localeCompare(b.added));
      const oldest = dated[0];
      lines.push(`**To-dos.** ${open.length} still open${oldest ? ` — oldest: "${oldest.text}" (added ${oldest.added})` : ''}${ticked ? ` · ${ticked} ticked off on the list` : ''}.`);
    }
  } catch { /* optional */ }

  try {
    const streaks = await streakLine(vaultPath);
    if (streaks) lines.push(streaks);
  } catch { /* optional */ }

  return lines;
}

// The Weekly Review compares this week (Monday → now) against last week,
// section by section, from the same sources the daily briefs read.
async function composeWeekly(vaultPath, now) {
  const lines = [];
  const thisMon = todayISO(mondayOf(now));
  const lastMon = todayISO(mondayOf(now, { weeksBack: 1 }));
  const inWeek = (dateStr, from, to) => dateStr && dateStr >= from && (!to || dateStr < to);

  // training volume
  try {
    const sessions = await loadSessions(vaultPath);
    const week = sessions.filter((s) => inWeek(s.date, thisMon));
    const prev = sessions.filter((s) => inWeek(s.date, lastMon, thisMon));
    const setCount = (list) => list.reduce((n, s) => n + s.exercises.reduce((m, e) => m + e.sets.length, 0), 0);
    if (week.length || prev.length) {
      const delta = week.length - prev.length;
      lines.push(`**Training.** ${week.length} session${week.length === 1 ? '' : 's'}, ${setCount(week)} sets this week (last week: ${prev.length} session${prev.length === 1 ? '' : 's'}, ${setCount(prev)} sets)${delta > 0 ? ' — up.' : delta < 0 ? ' — down.' : '.'}`);
    } else {
      lines.push('**Training.** Nothing logged either week.');
    }
  } catch {
    lines.push('**Training.** Unavailable.');
  }

  // protein-floor adherence from the nutrition archive
  try {
    const days = await loadNutritionDays(14);
    const score = (from, to) => {
      // a half-logged day is not a missed one (lib/foodRead.js)
      const tracked = days.filter((d) => inWeek(d.date, from, to) && d.floorMet != null && fullyLogged(d));
      return { hit: tracked.filter((d) => d.floorMet).length, of: tracked.length };
    };
    const week = score(thisMon);
    const prev = score(lastMon, thisMon);
    if (week.of || prev.of) {
      lines.push(`**Fuel.** Protein floor hit ${week.hit}/${week.of} tracked day${week.of === 1 ? '' : 's'}${prev.of ? ` (last week ${prev.hit}/${prev.of})` : ''}.`);
    } else {
      lines.push('**Fuel.** No tracked nutrition days yet this week.');
    }
  } catch {
    lines.push('**Fuel.** Nutrition archive unavailable.');
  }

  // movement
  try {
    const days = await loadRecentDays(14);
    const avg = (from, to) => {
      const withSteps = days.filter((d) => inWeek(d.date, from, to) && d.steps != null);
      return withSteps.length ? Math.round(withSteps.reduce((s, d) => s + d.steps, 0) / withSteps.length) : null;
    };
    const week = avg(thisMon);
    const prev = avg(lastMon, thisMon);
    if (week != null) {
      lines.push(`**Movement.** Averaging ${week.toLocaleString()} steps/day${prev != null ? ` (last week ${prev.toLocaleString()})` : ''}.`);
    }
  } catch { /* optional */ }

  // recovery + bodyweight: the week's mirror shows the body, not just the
  // work. Honest below three logged days on either side, like every sibling.
  try {
    const days = await loadRecentDays(28);
    const wow = (key, from, to) => {
      const rows = days.filter((d) => inWeek(d.date, from, to) && d[key] != null);
      return rows.length >= 3 ? { avg: rows.reduce((s, d) => s + d[key], 0) / rows.length, n: rows.length } : null;
    };
    const bits = [];
    const hrv = wow('hrv', thisMon), hrvPrev = wow('hrv', lastMon, thisMon);
    if (hrv) bits.push(`HRV averaging ${Math.round(hrv.avg)} ms${hrvPrev ? ` (last week ${Math.round(hrvPrev.avg)})` : ''} over ${hrv.n} days`);
    const sl = wow('sleepAsleepMinutes', thisMon), slPrev = wow('sleepAsleepMinutes', lastMon, thisMon);
    if (sl) bits.push(`sleep ${(sl.avg / 60).toFixed(1)}h a night${slPrev ? ` (last week ${(slPrev.avg / 60).toFixed(1)}h)` : ''}`);
    if (bits.length) lines.push(`**Recovery.** ${bits.join('; ')}.`);
    const { weightTrendLine } = await import('./healthData.js');
    const wt = weightTrendLine(days);
    if (wt && !/no weight|not enough|no data/i.test(wt)) lines.push(`**Bodyweight.** ${wt.replace(/^Bodyweight:\s*/, '')}`);
  } catch { /* optional */ }

  // vault activity (pages touched, via updated/created frontmatter)
  try {
    const vault = new Vault(vaultPath);
    const pages = (await vault.listPages()).filter((p) => inWeek(p.date, thisMon));
    if (pages.length) {
      const names = pages.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).map((p) => p.title);
      lines.push(`**Vault.** ${pages.length} page${pages.length === 1 ? '' : 's'} touched this week — latest${pages.length > 3 ? ` ${names.length} of ${pages.length}` : ''}: ${names.join(', ')}.`);
    }
  } catch { /* optional */ }

  // money: spend this week vs last (only once the ledger has data)
  try {
    const { listTransactions } = await import('./money.js');
    const txns = await listTransactions({ sinceMonths: 2 });
    const spend = (from, to) => Math.round(txns.filter((t) => t.amount < 0 && inWeek(t.date, from, to)).reduce((s, t) => s - t.amount, 0));
    const week = spend(thisMon);
    const prev = spend(lastMon, thisMon);
    if (week || prev) lines.push(`**Money.** $${week} spent this week (last week $${prev}).`);
  } catch { /* optional */ }

  // inbox throughput
  try {
    const records = await listRecords();
    const week = records.filter((r) => r.kind !== 'dispatch' && r.createdAt && inWeek(todayISO(new Date(r.createdAt)), thisMon));
    if (week.length) {
      const filed = week.filter((r) => r.status === 'filed').length;
      const pending = week.filter((r) => r.status === 'pending').length;
      lines.push(`**Inbox.** ${week.length} capture${week.length === 1 ? '' : 's'} this week — ${filed} filed${pending ? `, ${pending} still waiting` : ''}.`);
    }
  } catch { /* optional */ }

  try {
    const streaks = await streakLine(vaultPath);
    if (streaks) lines.push(streaks);
  } catch { /* optional */ }

  return lines;
}

// EASED DAYS (lib/dayStance.js). On an eased day every line keeps its FACT and
// drops its ORDER, by code, one line at a time; a model never does this. A line
// that is nothing but an order is left out (returns null). Pure and exported
// for the test. An ordinary day never calls it.
const ORDER_WORDS = 'eat|have|try|get|add|grab|log|tap|ask|aim';
const ORDER_SENTENCE = new RegExp(`^(?:${ORDER_WORDS})\\b|^(?:a proper meal|eating a little more)\\b`, 'i');
// The order rules read prose the code wrote about food and steps. Lines that
// list his own names (a routine, a to-do) are never cut, so "Get Strong A" or
// "Get milk" survives.
const ORDER_LABELS = new Set(['Steps gap', 'Fuel check', 'Fuel', "Yesterday's food", 'Recovery']);
export function easeDispatchLine(line) {
  const text = String(line ?? '');
  // a line that is only an order (the Leader's "try today")
  if (/^\*\*Lead\.\*\*/.test(text)) return null;
  // trailing orders after a dash, and the Coach's advisory on the training line
  let out = text
    .replace(/ — waiting on Train\.$/, '.')
    .replace(/ — ask Nova on Home to move one\.$/, '.')
    .replace(/ Coach's advisory: [^.]*\.?$/, '');
  const m = out.match(/^\*\*([^*]+?)\.\*\*\s*(.*)$/s);
  const label = m ? m[1] : null;
  if (label && !ORDER_LABELS.has(label)) return out;
  const head = m ? `**${label}.** ` : '';
  let body = m ? m[2] : out;
  // a tail order after a colon or semicolon: "Protein is short by 30 g: eat X."
  body = body.replace(new RegExp(`\\s*[:;]\\s*(?:${ORDER_WORDS})\\b[^.]*(?=\\.|$)`, 'i'), '');
  // whole sentences that are orders ("Tap the Steps ring to correct it.")
  const sentences = body.match(/.+?(?:[.!?]+(?=\s|$)|$)/gs) || [];
  const kept = sentences.map((x) => x.trim()).filter((x) => x && !ORDER_SENTENCE.test(x));
  if (!kept.length) return null;
  return `${head}${kept.join(' ')}`.trim();
}

export async function composeDispatch(vaultPath, slot = 'morning', now = new Date(), { stance, line = true } = {}) {
  // `stance` undefined: read the day's. `null`: compose as an ordinary day (the test's baseline).
  // `line: false`: ease the lines but leave the day's own line out, for a
  // caller that already states the day beside it (the agents' contexts).
  let day = stance;
  if (day === undefined) {
    try { day = await (await import('./dayStance.js')).readStance(now); } catch { day = null; }
  }
  let stanceText = '';
  try { stanceText = day ? (await import('./dayStance.js')).stanceLine(day) : ''; } catch { stanceText = ''; }
  const dateLong = now.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long' });
  let title;
  let lines;
  if (slot === 'weekly') {
    const weekLong = mondayOf(now).toLocaleDateString('en-GB', { day: '2-digit', month: 'long' });
    title = `Weekly Review — Week of ${weekLong}`;
    lines = await composeWeekly(vaultPath, now);
  } else {
    title = slot === 'evening' ? `Evening Debrief — ${dateLong}` : `Morning Dispatch — ${dateLong}`;
    lines = slot === 'evening' ? await composeEvening(vaultPath, now) : await composeMorning(vaultPath, now);
  }
  if (day?.eased) lines = lines.map(easeDispatchLine).filter((l) => l != null);
  if (stanceText && line) lines = [stanceText, ...lines];
  return { title, text: `${title}\n\n${lines.join('\n')}`, ...(stanceText ? { stance: day } : {}) };
}

/* ------------------------------ orchestration ----------------------------- */

// Daily slots are guarded per-day; the weekly slot per-week (since Monday),
// so a Sunday review can be run early by hand without a second composing.
// createdAt is a UTC instant — guard on its LOCAL calendar date, because a
// 7am AEST record is still "yesterday" in UTC and a UTC compare would keep
// re-running the brief every scheduler tick until the dates realign.
function localDateOf(record) {
  return record.createdAt ? todayISO(new Date(record.createdAt)) : '';
}
async function slotRecordForToday(slot) {
  const items = await listRecords();
  const since = slot === 'weekly' ? todayISO(mondayOf(new Date())) : todayISO();
  // legacy records (pre-slots) carry no slot field and were morning dispatches
  const slots = items.filter((r) => r.kind === 'dispatch' && (r.slot || 'morning') === slot && localDateOf(r) >= since);
  // errored records don't block the slot (same rationale + retry cap as the
  // daily review) — an orphaned compose used to silence the brief all day
  const live = slots.find((r) => r.status !== 'error');
  if (live) return live;
  return slots.length >= 3 ? slots[0] : null;
}

// Compose the slot's brief and put it on the inbox rails. Draft mode → a
// pending record awaiting approval; auto mode → filed immediately (undoable).
// Never runs twice for the same slot+day unless forced — a forced re-run
// supersedes an unactioned draft by discarding it first.
export async function runDispatch(vaultPath, { slot = 'morning', force = false } = {}) {
  if (!DISPATCH_SLOTS.includes(slot)) throw new Error(`slot must be one of: ${DISPATCH_SLOTS.join(', ')}`);
  const config = (await getDispatchConfig())[slot];
  const existing = await slotRecordForToday(slot);
  if (existing && !force) return { skipped: true, record: existing };
  if (existing && force && existing.status === 'pending') {
    await updateRecord(existing.id, { status: 'discarded', discardedAt: new Date().toISOString(), error: 'superseded by a re-run' });
  }

  const { title, text } = await composeDispatch(vaultPath, slot);
  const decision = {
    route: 'journal',
    confidence: 'high',
    title,
    reason: slot === 'weekly' ? 'Weekly review composed from the week\'s real data.' : `Scheduled ${slot} brief composed from live data.`,
    // system category — operational briefs never mix into personal reflections
    payload: {
      text,
      category: 'system',
      author: 'nova',
      label: slot === 'weekly' ? 'Weekly review' : slot === 'morning' ? 'Morning dispatch' : 'Evening debrief',
    },
  };
  const record = {
    id: randomUUID().slice(0, 8),
    kind: 'dispatch',
    slot,
    text: title,
    source: 'dispatch',
    mode: config.mode,
    status: 'pending',
    createdAt: new Date().toISOString(),
    decision,
  };
  await createRecord(record);

  if (config.mode === 'auto') {
    try {
      const { destination, undo } = await fileDecision(vaultPath, decision);
      // auto skips the gate, so the brief must arrive as a MESSAGE — the
      // whole point of auto is reading it in the thread, not losing it
      import('./telegram.js').then(({ sendTelegramText }) =>
        sendTelegramText(`${title}\n\n${text.replace(/\*\*/g, '')}`)).catch(() => {});
      return { record: await updateRecord(record.id, { status: 'filed', destination, undoData: undo, filedAt: new Date().toISOString(), auto: true }) };
    } catch (e) {
      // auto mode skips the pending push — so a brief that failed to file
      // used to sit in the Inbox unannounced; the whole point of auto is that
      // it reaches him
      import('./push.js').then(({ sendPush }) => sendPush({
        title: `${title} — Nova`,
        body: "Today's brief hit a snag filing — it's waiting in your Inbox.",
        tag: `record-${record.id}`, kind: 'dispatch',
      })).catch(() => {});
      return { record: await updateRecord(record.id, { status: 'pending', error: 'auto-filing failed: ' + e.message }) };
    }
  }
  return { record };
}

export async function getDispatchStatus(vaultPath) {
  const config = await getDispatchConfig();
  const today = {};
  for (const slot of DISPATCH_SLOTS) {
    const rec = await slotRecordForToday(slot);
    today[slot] = rec
      ? { id: rec.id, status: rec.status, destination: rec.destination || null, text: rec.decision?.payload?.text || null }
      : null;
  }
  // Training context for the Coach's missed-session rescue nudge: what's
  // scheduled today and whether anything got logged. Read-only, best-effort.
  let training = null;
  if (vaultPath) {
    try {
      const { exercises } = await loadExerciseLibrary(vaultPath);
      const { routines, schedule } = await loadRoutines(vaultPath, exercises);
      const scheduled = scheduledRoutineFor(routines, schedule, new Date());
      const sessions = await loadSessions(vaultPath, { limit: 3 });
      training = {
        scheduledName: scheduled ? scheduled.name : null,
        scheduledRoutineId: scheduled ? scheduled.id : null,
        loggedToday: sessions.some((s) => s.date === todayISO()),
      };
    } catch { /* context is garnish — never fail the status call over it */ }
  }
  return { config, today, training };
}

// Every 15 minutes: for each slot, when its hour has arrived and today's
// brief hasn't been composed yet, run it. The weekly slot only fires on
// Sundays (manual runs work any day). Off mode stays silent.
async function checkAndRun(vaultPath) {
  for (const slot of DISPATCH_SLOTS) {
    try {
      const config = (await getDispatchConfig())[slot];
      if (config.mode === 'off') continue;
      if (slot === 'weekly' && new Date().getDay() !== 0) continue;
      if (new Date().getHours() < config.hour) continue;
      if (await slotRecordForToday(slot)) continue;
      await runDispatch(vaultPath, { slot });
    } catch (err) {
      console.error(`${slot} brief failed:`, err.message);
    }
  }
}

export function startDispatchScheduler(vaultPath) {
  const tick = async () => {
    const { beat } = await import('./heartbeat.js');
    beat('dispatch');
    return checkAndRun(vaultPath);
  };
  tick();
  setInterval(tick, 15 * 60 * 1000);
}
