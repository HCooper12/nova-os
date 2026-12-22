// THE WEEKLY NUMBERS REVIEW — his ask, 26 Oct 2026: "it should intelligently
// make suggestions each week to alter my calorie and protein intake based on
// what it notices: my training, my weight, my activity from Apple Health."
//
// Code, no model. Once a week (Monday from 07:00, caught up later in the week
// if the Mac slept) it reads four records he already keeps — weigh-ins, the
// food log, Apple Health's active energy, and finished training sessions —
// and asks one question: do the numbers from his Intake still fit what his
// body is actually doing? If they do, nothing is filed; the Settings page says
// what was checked. If they don't, ONE pending card proposes new facts (a new
// weight, body fat, activity level, or a calibration of his daily burn), and
// the Intake's own compute() turns those into the numbers — so the arithmetic
// he approves is the same arithmetic as ever, every line printed, undoable.
//
// The guards are the point. A food log with missing meals makes the energy
// balance say he burns less than his resting rate; that is a gap in the log,
// not a metabolism, and the review says so instead of cutting his calories.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACTIVITY, PACE, compute, mergeFacts, bodyFat, bodyFatNow } from './intake.js';
import { nearestWeighIn } from './healthData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STATE = () => path.join(process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data'), 'fuel-review.json');

export const KCAL_PER_KG = 7700; // the energy in a kilogram of body mass, the textbook figure
export const WINDOW_DAYS = 28;
export const MIN_WEIGHINS = 4, MIN_SPAN_DAYS = 14;
const MIN_LOGGED_DAYS = 10;
const STEP_KCAL = 150; // the most one week's review moves the calibration
const DEAD_BAND_KCAL = 100; // closer than this to the current calibration is noise
// sessions a week each activity level describes (the labels in intake.js)
const SESSION_BAND = { sedentary: [0, 0.5], light: [1, 3], moderate: [3, 5], very: [6, 7], athlete: [7, 14] };

const round25 = (n) => Math.round(n / 25) * 25;
const dayNum = (iso) => Math.round(new Date(`${iso}T12:00:00Z`).getTime() / 86400000);
const fmt = (n) => Number(n).toLocaleString('en-AU');

// Least-squares slope of weight against time, in kg a day. A line through
// every weigh-in, so one heavy morning does not decide the week.
export function weightSlope(weighIns) {
  if (weighIns.length < 2) return null;
  const xs = weighIns.map((w) => dayNum(w.on)), ys = weighIns.map((w) => w.kg);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
  return den ? num / den : null;
}

// THE REVIEW. Pure: everything it needs is handed in, so the test can hand in
// his exact situation. Returns what it saw (lines), and a proposal or null.
//   intake:   { on, facts, plan } as stored on Profile.md
//   weighIns: [{ on, kg }] oldest first, one per real weigh-in
//   logs:     [{ date, kcal, targetKcal }] the food log, a day per entry
//   health:   [{ date, activeEnergyKcal, bodyFatPct }] Apple Health days
//   sessions: number of finished training sessions in the window
export function reviewNumbers({ intake, weighIns = [], logs = [], health = [], sessions = null, today }) {
  const facts = intake?.facts;
  if (!facts || !intake.plan) return { verdict: 'no-intake', lines: ['No Intake yet, so there are no numbers to review.'], proposal: null };
  const lines = [];
  const change = {};
  const weeks = WINDOW_DAYS / 7;
  // THE FIGURES (mockup 136, 13 Dec 2026): the same numbers the lines say,
  // kept as numbers so the Check-in page can draw them. Never a second
  // calculation: each one is the value its line was written from.
  const goalKcal0 = Number(intake.plan.targetKcal) || 2000;
  const fig = {
    on: today,
    goal: facts.goal || null,
    pace: facts.goal === 'maintain' ? null : (facts.pace || 'steady'),
    weighIns: weighIns.map((w) => ({ on: w.on, kg: w.kg })),
    plan: { kcal: goalKcal0, protein: Number(intake.plan.proteinG) || null, carbs: Number(intake.plan.carbsG) || null, fat: Number(intake.plan.fatG) || null },
  };

  // 1. weight: the newest weigh-in is the weight the plan should use
  const latest = weighIns[weighIns.length - 1];
  if (latest && Math.abs(latest.kg - Number(facts.weightKg)) >= 1) {
    change.weightKg = latest.kg;
    lines.push(`Weight: ${latest.kg} kg on ${latest.on}, against the ${facts.weightKg} kg your numbers use.`);
  }

  // 2. body fat from Apple Health, when a reading is recent and different
  const bfDay = [...health].reverse().find((d) => bodyFat(d.bodyFatPct) != null);
  fig.bodyFat = { pct: bodyFat(facts.bodyFatPct), range: Array.isArray(facts.bodyFatRange) ? facts.bodyFatRange : null, method: facts.bodyFatMethod || null, measuredOn: bfDay?.date || null, measuredPct: bfDay ? bodyFat(bfDay.bodyFatPct) : null };
  if (bfDay && (bodyFat(facts.bodyFatPct) == null || Math.abs(bodyFat(bfDay.bodyFatPct) - bodyFat(facts.bodyFatPct)) >= 1)) {
    change.bodyFatPct = bodyFat(bfDay.bodyFatPct);
    change.bodyFatMethod = 'health'; // a measured reading replaces an estimated range
    change.bodyFatOn = bfDay.date;
    const w = nearestWeighIn(weighIns, bfDay.date);
    if (w) change.bodyFatKg = w.kg;
    lines.push(`Body fat: ${change.bodyFatPct}% in Apple Health on ${bfDay.date}${bodyFat(facts.bodyFatPct) == null ? ', so the resting burn can use Katch-McArdle' : `, against the ${facts.bodyFatPct}% your numbers use`}.`);
  } else if (bodyFat(facts.bodyFatPct) != null && Array.isArray(facts.bodyFatRange)) {
    // the estimate belongs to the weight it was made at (lib/intake.js)
    const atKg = Number(facts.bodyFatKg) || Number(facts.weightKg);
    const now = latest ? bodyFatNow({ ...facts, weightKg: latest.kg, bodyFatKg: atKg }) : null;
    if (now?.lostKg >= 0.5 && now.range) {
      fig.bodyFat.now = { pct: now.pct, range: now.range, lostKg: now.lostKg, atKg };
      lines.push(`Body fat: your estimate of ${facts.bodyFatRange[0]}–${facts.bodyFatRange[1]}% was at ${atKg} kg. You are ${now.lostKg} kg lighter, so it is about ${now.range[0]}–${now.range[1]}% now if that was fat. No measured reading in Apple Health.`);
    } else lines.push(`Body fat: your estimate of ${facts.bodyFatRange[0]}–${facts.bodyFatRange[1]}% stands; no measured reading in Apple Health to replace it.`);
  } else if (bodyFat(facts.bodyFatPct) == null) {
    lines.push('Body fat: none in Apple Health, so the resting burn stays on Mifflin-St Jeor. Katch-McArdle starts the week a reading arrives.');
  }

  // 3. activity: Apple Health's active energy and his training, side by side.
  // The level only changes when BOTH say so; one disagreeing is a line, not a card.
  const base = compute(mergeFacts(facts, { ...change, tdeeAdjust: null }, { on: intake.on || null }));
  const active = health.map((d) => Number(d.activeEnergyKcal)).filter((n) => Number.isFinite(n) && n > 50);
  const perWeek = sessions == null ? null : Math.round((sessions / weeks) * 10) / 10;
  fig.activity = { level: facts.activity, activeDays: active.length, avgActive: null, implied: null, byEnergy: null, perWeek, bySessions: null, changed: null };
  if (active.length >= 10) {
    const avgActive = Math.round(active.reduce((a, b) => a + b, 0) / active.length);
    // daily burn ≈ resting + movement + ~10% to digest food; as a multiple of resting
    const implied = (base.bmr + avgActive) * 1.1 / base.bmr;
    const byEnergy = Object.entries(ACTIVITY).sort((a, b) => Math.abs(a[1].factor - implied) - Math.abs(b[1].factor - implied))[0][0];
    const band = SESSION_BAND[facts.activity];
    const sessionsDisagree = perWeek != null && band && (perWeek < band[0] || perWeek > band[1]);
    const bySessions = perWeek == null ? null : Object.entries(SESSION_BAND).find(([, [lo, hi]]) => perWeek >= lo && perWeek <= hi)?.[0];
    Object.assign(fig.activity, { avgActive, implied: Math.round(implied * 100) / 100, byEnergy, bySessions: bySessions || null });
    const energyLine = `Activity: ${fmt(avgActive)} kcal a day of active energy in Apple Health reads as ${byEnergy} (×${implied.toFixed(2)})`;
    const sessionLine = perWeek == null ? '' : `; ${perWeek} training sessions a week${bySessions ? ` fits ${bySessions}` : ''}`;
    if (byEnergy !== facts.activity && sessionsDisagree && bySessions === byEnergy) {
      change.activity = byEnergy;
      fig.activity.changed = byEnergy;
      lines.push(`${energyLine}${sessionLine}. Both say ${byEnergy}, not ${facts.activity}.`);
    } else {
      lines.push(`${energyLine}${sessionLine}. Kept ${facts.activity}${byEnergy !== facts.activity ? ' because the two do not agree' : ''}.`);
    }
  } else {
    lines.push(`Activity: only ${active.length} days of active energy in the last ${WINDOW_DAYS}, too few to judge. Kept ${facts.activity}.`);
  }

  // 4. the energy balance: what he ate, what the scale did, so what he burns
  const goalKcal = Number(intake.plan.targetKcal) || 2000;
  const complete = logs.filter((d) => Number.isFinite(d.kcal) && d.kcal >= Math.max(1000, 0.5 * (d.targetKcal || goalKcal)));
  const spanDays = weighIns.length >= 2 ? dayNum(latest.on) - dayNum(weighIns[0].on) : 0;
  const slope = weightSlope(weighIns);
  let verdict = 'checked';
  const curAdj = Number(facts.tdeeAdjust) || 0;
  fig.food = {
    days: logs.map((d) => ({ date: d.date, kcal: Number.isFinite(d.kcal) ? d.kcal : null, target: d.targetKcal || goalKcal, counted: complete.includes(d) })),
    counted: complete.length, total: logs.length, avgIn: null, over: null,
  };
  fig.scale = { spanDays, perWeek: null, aim: null, fit: null };
  fig.burn = { observed: null, formula: base.formulaTdee, assumed: base.formulaTdee + curAdj, curAdj, newAdj: null, bmr: base.bmr, floor: Math.round(base.bmr * 1.2), ceiling: Math.round(base.bmr * 2.2), deadBand: DEAD_BAND_KCAL, step: STEP_KCAL, plausible: null };
  if (weighIns.length < MIN_WEIGHINS || spanDays < MIN_SPAN_DAYS || complete.length < MIN_LOGGED_DAYS) {
    verdict = 'not-enough';
    fig.needs = { weighIns: weighIns.length, needWeighIns: MIN_WEIGHINS, spanDays, needSpan: MIN_SPAN_DAYS, logged: complete.length, needLogged: MIN_LOGGED_DAYS, windowDays: WINDOW_DAYS };
    lines.push(`Energy balance: needs ${MIN_WEIGHINS} weigh-ins across ${MIN_SPAN_DAYS} days and ${MIN_LOGGED_DAYS} fully logged days; the last ${WINDOW_DAYS} days have ${weighIns.length} weigh-in${weighIns.length === 1 ? '' : 's'} across ${spanDays} days and ${complete.length} logged days. No calibration this week.`);
  } else {
    const avgIn = Math.round(complete.reduce((a, d) => a + d.kcal, 0) / complete.length);
    const perWeekKg = Math.round(slope * 7 * 100) / 100;
    const observed = Math.round(avgIn - slope * KCAL_PER_KG);
    const pace = facts.goal === 'maintain' ? null : PACE[facts.pace || 'steady'];
    const aimKg = pace ? Math.round((pace.kcal * 7 / KCAL_PER_KG) * 100) / 100 * (facts.goal === 'lose' ? -1 : 1) : 0;
    // the fitted line's two ends, at the first and last weigh-in: the line the page draws
    const xs = weighIns.map((w) => dayNum(w.on)), mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = weighIns.reduce((a, w) => a + w.kg, 0) / weighIns.length;
    const at = (x) => Math.round((my + slope * (x - mx)) * 100) / 100;
    fig.scale = { spanDays, perWeek: perWeekKg, aim: aimKg, paceKcal: pace ? pace.kcal : 0, fit: { from: { on: weighIns[0].on, kg: at(xs[0]) }, to: { on: latest.on, kg: at(xs[xs.length - 1]) } } };
    fig.food.avgIn = avgIn;
    fig.burn.observed = observed;
    lines.push(`Scale: ${perWeekKg > 0 ? '+' : ''}${perWeekKg} kg a week across ${weighIns.length} weigh-ins; ${facts.goal === 'maintain' ? 'maintain aims for 0' : `${facts.pace || 'steady'} aims for ${aimKg > 0 ? '+' : ''}${aimKg}`}.`);
    // against each day's OWN target (targetHistory: a goal applies from its day on)
    const over = Math.round(complete.reduce((a, d) => a + d.kcal - (d.targetKcal || goalKcal), 0) / complete.length);
    fig.food.over = over;
    lines.push(`Food log: ${fmt(avgIn)} kcal a day across ${complete.length} fully logged days, ${Math.abs(over) < 50 ? 'on target' : `${fmt(Math.abs(over))} ${over > 0 ? 'above' : 'below'} the day's target on average`}.`);
    // a burn below sedentary or above athlete is not a body, it is a gap in the record
    if (observed < base.bmr * 1.2 || observed > base.bmr * 2.2) {
      verdict = 'implausible';
      const low = observed < base.bmr * 1.2;
      fig.burn.plausible = false;
      fig.burn.side = low ? 'low' : 'high';
      lines.push(low
        ? `Energy balance: that works out to ${fmt(observed)} kcal a day burned, below the ${fmt(Math.round(base.bmr * 1.2))} even a desk-bound day burns. Part of the change is water, or meals missing from the log, so the target is not changed on it. A week with every meal logged lets the next review tell.`
        : `Energy balance: that works out to ${fmt(observed)} kcal a day burned, more than an athlete's ${fmt(Math.round(base.bmr * 2.2))}. A drop that fast is mostly water, so the target is not changed on it. A week with every meal logged lets the next review tell.`);
    } else {
      const raw = observed - base.formulaTdee;
      fig.burn.plausible = true;
      lines.push(`Energy balance: ${fmt(avgIn)} − (${perWeekKg} kg a week × ${KCAL_PER_KG} ÷ 7) = ${fmt(observed)} kcal a day really burned; the formula says ${fmt(base.formulaTdee)}.`);
      if (Math.abs(Math.max(-500, Math.min(500, raw)) - curAdj) >= DEAD_BAND_KCAL) {
        const step = Math.max(-STEP_KCAL, Math.min(STEP_KCAL, raw - curAdj));
        change.tdeeAdjust = round25(Math.max(-500, Math.min(500, curAdj + step)));
        change.tdeeAdjustOn = today;
        fig.burn.newAdj = change.tdeeAdjust;
        lines.push(`Calibration: ${curAdj ? `${curAdj > 0 ? '+' : ''}${curAdj} → ` : ''}${change.tdeeAdjust > 0 ? '+' : ''}${change.tdeeAdjust} kcal${Math.abs(raw - curAdj) > STEP_KCAL ? `, moved at most ${STEP_KCAL} a week so one odd month cannot swing it` : ''}.`);
      } else {
        lines.push(`Calibration: within ${DEAD_BAND_KCAL} kcal of what your numbers already assume. No change.`);
      }
    }
  }

  // 5. the proposal: only if the new facts move a number he would notice
  fig.water = waterNote({ weighIns, food: fig.food.days, burn: fig.burn.plausible ? fig.burn.observed : fig.burn.assumed });
  fig.weightChange = 'weightKg' in change ? { from: Number(facts.weightKg), to: change.weightKg } : null;
  if (!Object.keys(change).length) return { verdict, lines, proposal: null, figures: { ...fig, verdict } };
  const facts2 = mergeFacts(facts, change, { on: intake.on || null });
  const plan2 = compute(facts2);
  const dK = plan2.targetKcal - goalKcal, dP = plan2.proteinG - Number(intake.plan.proteinG);
  fig.next = { kcal: plan2.targetKcal, protein: plan2.proteinG, carbs: plan2.carbsG, fat: plan2.fatG, dKcal: dK, dProtein: dP };
  if (Math.abs(dK) < 75 && Math.abs(dP) < 5 && !change.activity && !('bodyFatPct' in change)) {
    lines.push(`New figures would be ${fmt(plan2.targetKcal)} kcal and ${plan2.proteinG} g, too close to change your numbers for.`);
    fig.next.tooClose = true;
    return { verdict, lines, proposal: null, figures: { ...fig, verdict } };
  }
  return { verdict: 'propose', lines, proposal: { facts: facts2, plan: plan2, change, deltaKcal: dK, deltaProtein: dP }, figures: { ...fig, verdict: 'propose' } };
}

// THAT JUMP IS WATER (mockup 136, his yes 13 Dec 2026). A weigh-in 1 kg or
// more above the one before it, within a week, cannot be a kilo of tissue
// unless he ate about 7,700 kcal over his burn in between. So the food log
// over those days is added up against the burn and the figures are kept for
// the page to say. Days with nothing or too little logged are named, and
// make what he ate a floor. The latest such jump in the window, or null.
export function waterNote({ weighIns = [], food = [], burn }) {
  if (!Number.isFinite(burn) || weighIns.length < 2) return null;
  const byDate = new Map(food.map((d) => [d.date, d]));
  for (let i = weighIns.length - 1; i >= 1; i--) {
    const prev = weighIns[i - 1], cur = weighIns[i];
    const days = dayNum(cur.on) - dayNum(prev.on);
    const rise = Math.round((cur.kg - prev.kg) * 10) / 10;
    if (rise < 1 || days < 1 || days > 7) continue;
    // the days he ate before the heavier morning: the earlier weigh-in's day up to the day before
    const span = Array.from({ length: days }, (_, k) => new Date(Date.parse(`${prev.on}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10));
    let ate = 0, maxDay = null;
    const unlogged = [];
    for (const date of span) {
      const d = byDate.get(date);
      if (!d || !d.counted) unlogged.push(date);
      if (d && Number.isFinite(d.kcal)) {
        ate += d.kcal;
        if (!maxDay || d.kcal > maxDay.kcal) maxDay = { date, kcal: d.kcal };
      }
    }
    const balance = Math.round(ate - burn * days);
    const after = weighIns.slice(i + 1).find(Boolean) || null;
    return {
      on: cur.on, kg: cur.kg, prevOn: prev.on, prevKg: prev.kg, rise, days,
      from: span[0], to: span[span.length - 1], ate, burn, balance,
      tissueKg: Math.round((balance / KCAL_PER_KG) * 100) / 100, unlogged, maxDay,
      next: after ? { on: after.on, kg: after.kg, days: dayNum(after.on) - dayNum(cur.on) } : null,
    };
  }
  return null;
}

// ------------------------------------------------------------ the runner --

// the ISO week a date falls in, so the review runs once per week
export function isoWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t - y) / 86400000 + 1) / 7)).padStart(2, '0')}`;
}

export async function readReviewState() {
  try { return JSON.parse(await readFile(STATE(), 'utf8')); } catch { return {}; }
}
// Temp file, then rename: the file now holds every Monday kept, and a write
// torn by a crash read back as {} and the next run kept one week of them
// (review, 13 Dec). The rename is all or nothing.
async function writeReviewState(s) {
  await mkdir(path.dirname(STATE()), { recursive: true });
  const tmp = `${STATE()}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 2), 'utf8');
  await rename(tmp, STATE());
}

// The four records as the review reads them on `now`. `asOf` (a past date)
// replays a Monday already gone: health days up to that date, the food log's
// 28 calendar days before it, sessions finished in the 28 days before it.
async function gatherInputs(vaultPath, { now = new Date(), asOf = null } = {}) {
  const { localDateISO } = await import('./localDate.js');
  const today = asOf || localDateISO(now);
  const { getProfile } = await import('./profile.js');
  const { loadRecentDays, weighInsOf } = await import('./healthData.js');
  const { loadCalendarDays } = await import('./nutritionLog.js');
  const { loadSessions } = await import('./workoutSessions.js');
  const profile = await getProfile(vaultPath).catch(() => null);
  let days = await loadRecentDays(WINDOW_DAYS, asOf ? { upTo: asOf } : undefined);
  // a replay reads the Monday's health file as it stands NOW, a whole day; the
  // run read it at seven in the morning, so its active energy is left out
  if (asOf) days = days.map((d) => (d.date === asOf ? { ...d, activeEnergyKcal: null } : d));
  const logs = (await loadCalendarDays(WINDOW_DAYS, asOf ? { endDate: asOf } : undefined)).filter((d) => d.date < today); // today is not over
  const end = asOf ? new Date(`${asOf}T07:00:00`) : now;
  const since = new Date(end.getTime() - WINDOW_DAYS * 86400000).toISOString();
  const sessions = (await loadSessions(vaultPath).catch(() => [])).filter((s) => s.finishedAt && s.finishedAt >= since && s.finishedAt <= end.toISOString()).length;
  return { today, profile, days, weighIns: weighInsOf(days), logs, sessions };
}

// Gather the four records and review. `force` runs it outside the weekly slot.
export async function runFuelReview(vaultPath, { now = new Date(), force = false } = {}) {
  const week = isoWeek(now);
  const state = await readReviewState();
  if (!force && state.week === week) return state.last || null;
  const { today, profile, days, weighIns, logs, sessions } = await gatherInputs(vaultPath, { now });
  const r = reviewNumbers({ intake: profile?.intake, weighIns, logs, health: days, sessions, today });

  const last = { on: today, week, verdict: r.verdict, lines: r.lines, recordId: null, figures: r.figures || null };
  if (r.proposal) {
    const { listRecords, createRecord } = await import('./inboxStore.js');
    let waiting = (await listRecords()).find((x) => x.source === 'fuel-review' && x.status === 'pending');
    // A NEWER CHECK-IN RETIRES AN OLDER CARD IT DISAGREES WITH (his yes, 13
    // Dec 2026). The same numbers again keep the card he has not answered;
    // different numbers retire it, with Undo, and file the new one.
    if (waiting && !sameProposal(waiting, r.proposal)) {
      await retireRecord(waiting, { on: today, why: 'proposed different numbers', as: 'replaced', now });
      waiting = null;
    }
    if (waiting) {
      last.lines = [...r.lines, 'Last week\'s suggestion is still waiting in the Inbox, so no second card.'];
      last.recordId = waiting.id;
    } else {
      const { describe } = await import('./intake.js');
      const { randomUUID } = await import('node:crypto');
      const p = r.proposal;
      const d = describe(p.facts, p.plan);
      const sign = (n, u) => (n ? ` (${n > 0 ? '+' : '−'}${Math.abs(n)}${u})` : '');
      const title = `Weekly review: ${fmt(p.plan.targetKcal)} kcal${sign(p.deltaKcal, '')} · ${p.plan.proteinG} g protein${sign(p.deltaProtein, ' g')}`;
      const body = ['**What the week showed**', '', ...r.lines.map((l) => `- ${l}`), '', '**The numbers it leads to**', '', d.body].join('\n');
      const record = await createRecord({
        id: randomUUID().slice(0, 8),
        kind: 'intake',
        text: title,
        source: 'fuel-review',
        mode: 'review-all',
        status: 'pending',
        decision: { route: 'intake', title, payload: { facts: p.facts, plan: p.plan, body } },
        createdAt: now.toISOString(),
      });
      last.recordId = record.id;
      last.title = title;
    }
  } else if (r.verdict === 'checked') {
    // numbers that fit retire a card still asking to change them
    await retireOutdatedCards({ now, runs: [last] });
  }
  // EARNED CALORIES, HIS CONDITION: two weeks with weight not dropping and the
  // review says so, and proposes switching them off. His call, on the rails.
  try {
    const { earnedCheck, readEarnedState } = await import('./earnedCalories.js');
    const state2 = await readEarnedState();
    const { pausedToday } = await import('./pausedDeficit.js');
    const pause = await pausedToday({ today, days });
    const check = earnedCheck({ ...state2, weighIns, today, paused: !!pause.active });
    if (check.line) last.lines = [...(last.lines || []), check.line];
    if (last.figures) last.figures.twoWeeks = { verdict: check.verdict, perWeek: Number.isFinite(check.perWeek) ? Math.round(check.perWeek * 100) / 100 : null };
    if (check.verdict === 'stalled') {
      const { listRecords, createRecord } = await import('./inboxStore.js');
      const waiting = (await listRecords()).find((x) => x.source === 'fuel-review-earned' && x.status === 'pending');
      if (!waiting) {
        const { randomUUID } = await import('node:crypto');
        const title = 'Switch earned calories off? Your weight has not dropped in two weeks';
        const body = `${check.line}\n\nA yes keeps your target at its plain number. Undo brings earned calories back.`;
        await createRecord({
          id: randomUUID().slice(0, 8), kind: 'earned-off', text: title, source: 'fuel-review-earned',
          mode: 'review-all', status: 'pending', decision: { route: 'earned-off', title, payload: { body } },
          createdAt: now.toISOString(),
        });
      }
    }
  } catch { /* the weekly review stands without this line */ }
  // LOSING TOO FAST (lib/fuelChecks.js, his call 7 Nov): about 1 kg a week is
  // the line, and it speaks only with a sign of harm beside it. A line, never a card.
  try {
    const { loadFuelChecks } = await import('./fuelChecks.js');
    const fast = (await loadFuelChecks(vaultPath, { now })).findings.find((f) => f.key === 'losing-too-fast');
    if (fast) last.lines = [...(last.lines || []), fast.line];
  } catch { /* the weekly review stands without this line */ }
  // EVERY MONDAY IS KEPT (mockup 136): the page draws the earlier weeks
  // a state file from before 13 Dec has only `last`: it is the first week kept,
  // or the first Monday after the build drops it (his 7 Dec, which retired
  // the 30 Nov card, would have gone on 14 Dec; review, 13 Dec)
  const prior = state.history || (state.last ? [state.last] : []);
  const history = [last, ...prior.filter((h) => h.week !== week)].slice(0, HISTORY_KEEP);
  await writeReviewState({ week, last, history });
  return { ...last, fresh: true };
}

const HISTORY_KEEP = 104; // two years of Mondays

// same numbers = the same daily target and protein
function sameProposal(record, proposal) {
  const p = record?.decision?.payload?.plan;
  return !!p && p.targetKcal === proposal.plan.targetKcal && p.proteinG === proposal.plan.proteinG;
}

const DAY_WORDS = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return `${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
};

// Retired, not deleted: 'discarded' is the state the rails already reverse,
// `retiredBy` says which check-in did it, and Undo (reopenRecord) puts the
// card back as it was.
// `as`: 'fit' when a newer Monday found his numbers fit (Undo puts the card
// back), 'replaced' when a newer Monday proposed different numbers and filed
// its own card. A replaced card is not put back: two waiting cards with
// different numbers would let a yes apply the older week's facts (review,
// 13 Dec); the newer card is the question, and his no to it is his answer.
async function retireRecord(record, { on, why, as = 'fit', now = new Date() }) {
  const { updateRecord } = await import('./inboxStore.js');
  return updateRecord(record.id, {
    status: 'discarded', discardedAt: now.toISOString(), retiredBy: on, retiredWhy: as,
    discardReason: `out of date: the ${DAY_WORDS(on)} check-in ${why}`,
  });
}

// A card still pending from an earlier Monday, when a LATER check-in judged
// the numbers and found them fitting, is out of date. Not-enough and
// implausible weeks judged nothing, so they retire nothing. A card he put
// back with Undo stays until a check-in newer than that Undo disagrees.
export async function retireOutdatedCards({ now = new Date(), runs = null } = {}) {
  const { localDateISO } = await import('./localDate.js');
  const state = runs ? null : await readReviewState();
  const all = runs || [...(state.history || []), ...(state.last ? [state.last] : [])];
  const judged = all.filter((r) => r && r.on && r.verdict === 'checked');
  if (!judged.length) return [];
  const { listRecords } = await import('./inboxStore.js');
  const pending = (await listRecords()).filter((x) => x.source === 'fuel-review' && x.status === 'pending');
  const retired = [];
  for (const rec of pending) {
    const filed = localDateISO(new Date(rec.createdAt));
    const kept = rec.keptAfter || '';
    const later = judged.filter((r) => r.on > filed && r.on > kept).sort((a, b) => b.on.localeCompare(a.on))[0];
    if (!later) continue;
    retired.push(await retireRecord(rec, { on: later.on, why: 'found your numbers fit', as: 'fit', now }));
  }
  return retired;
}

// ------------------------------------------------------ the check-in page --
// THE MONDAY CHECK-IN, DRAWN (mockup 136, approved 13 Dec 2026). What the
// page reads: the latest Monday with its figures, the weigh-ins around it,
// the targets as steps, and every earlier week that was kept.
//
// Weeks run before the build kept their lines but not their figures. For
// those, the week is replayed from the same records and its figures are used
// ONLY if the replay writes the very lines that Monday wrote; otherwise the
// page says the figures were not kept, rather than show a second answer.
const replayCache = new Map();
async function replayVerified(vaultPath, on, storedLines) {
  const key = `${on}|${(storedLines || []).join('\n')}`;
  if (replayCache.has(key)) return replayCache.get(key);
  let out = null;
  try {
    const inp = await gatherInputs(vaultPath, { asOf: on });
    const r = reviewNumbers({ intake: inp.profile?.intake, weighIns: inp.weighIns, logs: inp.logs, health: inp.days, sessions: inp.sessions, today: on });
    // Apple Health revises a day's active energy after the fact (a watch sync
    // lands late), so the activity line is matched on what it decided, and its
    // numbers are the ones that Monday printed; every other line must be the same
    const ACT = /^Activity: ([\d,]+) kcal a day of active energy in Apple Health reads as (\w+) \(×([\d.]+)\)/;
    let printed = null;
    const same = !!storedLines?.length && r.lines.length <= storedLines.length && r.lines.every((l, i) => {
      if (storedLines[i] === l) return true;
      const a = l.match(ACT), b = storedLines[i]?.match(ACT);
      if (!a || !b || a[2] !== b[2] || l.slice(a[0].length) !== storedLines[i].slice(b[0].length)) return false;
      printed = { avgActive: Number(b[1].replace(/,/g, '')), implied: Number(b[3]) };
      return true;
    });
    if (same && r.figures) {
      out = { ...r.figures, verified: 'replay' };
      if (printed) out.activity = { ...out.activity, ...printed };
      try {
        const { earnedCheck, readEarnedState } = await import('./earnedCalories.js');
        const check = earnedCheck({ ...(await readEarnedState()), weighIns: inp.weighIns, today: on });
        if (check.line && storedLines.includes(check.line)) out.twoWeeks = { verdict: check.verdict, perWeek: Number.isFinite(check.perWeek) ? Math.round(check.perWeek * 100) / 100 : null };
      } catch { /* the page shows the week without its two-week line */ }
    }
  } catch { out = null; }
  if (replayCache.size > 50) replayCache.clear();
  replayCache.set(key, out);
  return out;
}

// the "- " lines under "What the week showed" in a card's body
function bodyLines(body) {
  const lines = [];
  let inSection = false;
  for (const l of String(body || '').split('\n')) {
    if (/^\*\*What the week showed\*\*/.test(l)) { inSection = true; continue; }
    if (inSection && /^\*\*/.test(l)) break;
    if (inSection && l.startsWith('- ')) lines.push(l.slice(2));
  }
  return lines;
}

function recordStatus(r) {
  if (r.status === 'pending') return 'pending';
  if (r.status === 'discarded' && r.retiredBy) return 'retired';
  if (r.status === 'discarded') return 'declined';
  if (r.status === 'undone') return 'undone';
  if (['approved', 'filed', 'done', 'applied'].includes(r.status)) return 'approved';
  return r.status;
}

function cardOf(r, localDateISO) {
  const plan = r.decision?.payload?.plan || null;
  const m = String(r.decision?.title || r.text || '').match(/kcal \(([+−-])(\d+)\)/);
  const delta = m ? (m[1] === '+' ? 1 : -1) * Number(m[2]) : null;
  const facts = r.decision?.payload?.facts || {};
  const on = localDateISO(new Date(r.createdAt));
  return {
    id: r.id, on, status: recordStatus(r), retiredBy: r.retiredBy || null,
    // why a newer Monday retired it: cards retired before 13 Dec were all 'fit'
    retiredWhy: r.retiredBy ? (r.retiredWhy || 'fit') : null,
    kcal: plan?.targetKcal ?? null, protein: plan?.proteinG ?? null, carbs: plan?.carbsG ?? null, fat: plan?.fatG ?? null,
    deltaKcal: delta,
    // a calibration filed that week moved the burn; otherwise a fact moved (weight, body fat, activity)
    why: facts.tdeeAdjustOn === on ? (delta > 0 ? 'burn-up' : 'burn-down') : 'facts',
    canUndo: r.status === 'discarded' && !!r.retiredBy && r.retiredWhy !== 'replaced',
    // the day he answered: "yours from today" is true on that day only
    decidedOn: r.filedAt ? localDateISO(new Date(r.filedAt)) : r.discardedAt && !r.retiredBy ? localDateISO(new Date(r.discardedAt)) : null,
  };
}

const nextMonday = (iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  const add = ((8 - (d.getUTCDay() || 7)) % 7) || 7;
  return new Date(d.getTime() + add * 86400000).toISOString().slice(0, 10);
};

export async function checkinView(vaultPath, { now = new Date() } = {}) {
  const { localDateISO } = await import('./localDate.js');
  const today = localDateISO(now);
  const state = await readReviewState();
  const last = state.last || null;
  const { listRecords } = await import('./inboxStore.js');
  const records = (await listRecords()).filter((x) => x.source === 'fuel-review').sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  // on a Monday before its run, the next check-in is today, not next week
  const runsToday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1 && state.week !== isoWeek(now);
  const out = { today, nextOn: runsToday ? today : nextMonday(today), latest: null, around: [], targets: [], earlier: [] };
  if (!last) return out;

  let figures = last.figures || null;
  if (figures) figures = { ...figures, verified: 'kept' };
  else figures = await replayVerified(vaultPath, last.on, last.lines);
  const rec = last.recordId ? records.find((r) => r.id === last.recordId) : null;
  out.latest = {
    on: last.on, week: last.week, verdict: last.verdict, lines: last.lines || [], title: last.title || null,
    figures, record: rec ? cardOf(rec, localDateISO) : null,
  };

  // the weigh-ins in and before the window, for the dots outside it
  try {
    const { loadRecentDays, weighInsOf } = await import('./healthData.js');
    out.around = weighInsOf(await loadRecentDays(WINDOW_DAYS * 2 + 7, { upTo: last.on })).map((w) => ({ on: w.on, kg: w.kg }));
  } catch { out.around = figures?.weighIns || []; }
  try {
    const { loadTargetHistory } = await import('./fitnessGoals.js');
    out.targets = (await loadTargetHistory(vaultPath)).filter((t) => t.kcal != null).map((t) => ({ from: t.from, kcal: t.kcal }));
  } catch { out.targets = []; }

  // EARLIER CHECK-INS: every kept Monday, and every card a Monday filed
  const kept = (state.history || []).filter((h) => h && h.week !== last.week);
  const seen = new Set([last.recordId].filter(Boolean));
  // a kept week run before the build has its lines and no figures: it is
  // replayed like the latest, or the week before last would draw as lines
  // while the weeks behind it drew in full (found rehearsing 14 Dec, 13 Dec)
  const earlier = [];
  for (const h of kept) {
    const r = h.recordId ? records.find((x) => x.id === h.recordId) : null;
    if (r) seen.add(r.id);
    const figures = h.figures ? { ...h.figures, verified: 'kept' } : h.lines?.length ? await replayVerified(vaultPath, h.on, h.lines) : null;
    earlier.push({ on: h.on, verdict: h.verdict, figures, record: r ? cardOf(r, localDateISO) : null });
  }
  for (const r of records) {
    if (seen.has(r.id)) continue;
    const c = cardOf(r, localDateISO);
    if (c.on >= last.on) continue;
    const stored = bodyLines(r.decision?.payload?.body);
    const fig = stored.length ? await replayVerified(vaultPath, c.on, stored) : null;
    earlier.push({ on: c.on, verdict: 'propose', figures: fig, record: c });
  }
  out.earlier = earlier.sort((a, b) => b.on.localeCompare(a.on)).slice(0, 26);
  return out;
}

// Monday from 07:00 local, once per ISO week; a later tick that week catches
// up a Monday the Mac slept through.
export function startFuelReviewScheduler(vaultPath) {
  const tick = async () => {
    try {
      const { beat } = await import('./heartbeat.js');
      beat('fuel-review');
      const now = new Date();
      const dow = now.getDay() || 7;
      if (dow === 1 && now.getHours() < 7) return;
      const r = await runFuelReview(vaultPath, { now });
      // an older card a newer Monday already answered (idempotent, every tick)
      await retireOutdatedCards({ now }).catch(() => []);
      if (r?.fresh && r.recordId && r.title) {
        const { sendPush } = await import('./push.js');
        sendPush({ title: 'Your numbers, reviewed', body: r.title, tag: 'fuel-review', kind: 'fuel-review', url: '/#inbox' }).catch(() => {});
      }
    } catch (e) {
      console.error('fuel review failed:', e.message);
    }
  };
  setTimeout(tick, 90_000); // after boot settles
  setInterval(tick, 30 * 60 * 1000);
}
