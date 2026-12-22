import { writeFile, mkdir, readdir, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJsonRetry } from './readJsonRetry.js';

// One writer, its own tmp name — the day file and the pushlog are each read
// far more often than they're written, so a reader catching a half-written
// file is the likelier of the two faults; this closes the other half.
async function writeJsonAtomic(full, value) {
  await mkdir(path.dirname(full), { recursive: true });
  const tmp = `${full}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  await rename(tmp, full);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Deliberately NOT in the Obsidian vault — this is raw daily telemetry, not
// synthesized knowledge, so it doesn't belong under Wiki/. One small JSON
// file per calendar day, upserted (a day's Shortcut automation may run more
// than once, or a field may arrive from a separate automation later in the
// day) rather than the backup/write-lock machinery used for vault files —
// lower stakes, easy to regenerate, no human-authored content to protect.
// NOVA_DATA_DIR override exists for tests, which must never touch the real
// data directory.
const DATA_ROOT = process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const HEALTH_DIR = path.join(DATA_ROOT, 'health');

// The fixed set of metrics Nova understands for v1 — recovery/readiness
// signals that pair with what Nova already tracks (workouts, macros, sleep
// via journal). Deliberately excludes Apple Watch workout data: Nova's own
// Workouts feature is already the source of truth for training, so pulling
// a second copy from Health would just create a duplicate/conflicting one.
export const HEALTH_METRICS = [
  'steps', 'restingHeartRate', 'hrv', 'sleepAsleepMinutes', 'sleepInBedMinutes',
  'activeEnergyKcal', 'walkingRunningDistanceKm', 'vo2Max', 'weightKg',
  // body composition (26 Oct 2026): Katch-McArdle needs his lean mass
  'bodyFatPct', 'leanBodyMassKg',
];

// Metrics where a literal 0 is physiologically impossible — when the Shortcut
// finds no samples yet (a morning push before HRV/sleep exist), iOS sums an
// empty list to 0 and sends it. Storing that 0 turns "no data" into a fake
// measurement ("HRV 0 ms"), so ingestion treats it as absent. Deliberately
// NOT steps/activeEnergy/distance: 0 of those at 00:05 is a real reading.
export const IMPOSSIBLE_ZERO = new Set([
  'restingHeartRate', 'hrv', 'sleepAsleepMinutes', 'sleepInBedMinutes', 'vo2Max', 'weightKg',
  'bodyFatPct', 'leanBodyMassKg',
]);

function isValidDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date);
}

async function ensureDir() {
  await mkdir(HEALTH_DIR, { recursive: true });
}

// Extract the known numeric metrics from a raw incoming object. Two guards:
//  - Case-insensitive keys: the phone Shortcut is hand-built, so a lowercase
//    "weightkg" for "weightKg" (or "vo2max" for "vo2Max") must NOT silently
//    drop the reading — exact case wins, then a lowercased fallback.
//  - Impossible zeros dropped: iOS sums an empty sample list to 0, so "no
//    HRV samples yet" arrives as hrv:0 — that's absence, not a measurement.
// HEALTH_METRICS lowercased are all distinct, so the fallback can't collide.
export function pickKnownMetrics(raw) {
  // Steps per DEVICE, folded by MAX — never summed. A Shortcut "Find Health
  // Samples" sums raw samples, so dropping the Source filter double-counts
  // every walk both the iPhone and the Watch recorded; filtering to ONE device
  // instead misses what only the other saw (his iPhone-only figure ran ~1,600
  // short of Health's own de-duplicated total). Sending each device separately
  // and taking the higher is the honest middle: a walk both recorded counts
  // once, and watch-only walking still lands.
  const src = { ...(raw || {}) };
  const lower = {};
  for (const [k, v] of Object.entries(src)) lower[k.toLowerCase()] = v;
  // Both word orders accepted: a hand-built Shortcut may as naturally say
  // "watchSteps" as "stepsWatch", and a silently dropped key is exactly the
  // failure mode that cost weeks on the weightKg casing bug.
  // pedometersteps: Pedometer++'s own count via its Shortcuts action — a
  // separate instrument (CMPedometer, not HealthKit) that reads higher than
  // Health's dedup; if he sends it, it competes in the same MAX fold
  const perDevice = ['steps', 'stepswatch', 'watchsteps', 'stepsiphone', 'iphonesteps', 'stepsphone', 'phonesteps', 'pedometersteps', 'stepspedometer']
    .map((k) => Number(lower[k]))
    .filter((n) => Number.isFinite(n) && n >= 0);
  if (perDevice.length) {
    src.steps = Math.max(...perDevice);
    lower.steps = src.steps;
  }

  // SLEEP, IN WHATEVER SHAPE THE PHONE CAN PRODUCE IT.
  //
  // Zero of 40 day files have ever carried sleep, so every recovery
  // judgement Nova has made was made without it. The likeliest reason is
  // friction on his side: Shortcuts hands you sleep as a duration or a
  // decimal number of hours, and the server only accepted a key called
  // sleepAsleepMinutes. Insisting on one spelling and one unit is how a
  // metric quietly never arrives — the same failure mode as the weightKg
  // casing bug that cost weeks.
  //
  // So: accept the names a person would naturally use, and accept HOURS as
  // well as minutes. Anything under 20 for a sleep field is hours (nobody
  // sleeps 7 minutes or 900 hours), which disambiguates without asking him
  // to care.
  const SLEEP_ALIASES = {
    sleepAsleepMinutes: ['sleepasleepminutes', 'sleepasleep', 'asleepminutes', 'sleepminutes', 'sleep', 'asleep', 'sleepduration', 'timeasleep', 'sleephours', 'asleephours'],
    sleepInBedMinutes: ['sleepinbedminutes', 'sleepinbed', 'inbedminutes', 'inbed', 'timeinbed', 'inbedhours', 'sleepinbedhours'],
  };
  for (const [canonical, aliases] of Object.entries(SLEEP_ALIASES)) {
    if (src[canonical] != null || lower[canonical.toLowerCase()] != null) continue;
    for (const a of aliases) {
      const v = lower[a];
      if (v == null || v === '') continue;
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) continue;
      src[canonical] = n < 20 ? Math.round(n * 60) : Math.round(n); // hours vs minutes
      break;
    }
  }

  const out = {};
  for (const key of HEALTH_METRICS) {
    const val = src[key] != null ? src[key] : lower[key.toLowerCase()];
    if (val == null || Number.isNaN(Number(val))) continue;
    let num = Number(val);
    if (num === 0 && IMPOSSIBLE_ZERO.has(key)) continue; // "no samples yet", not a reading
    // the same hours-vs-minutes rescue for the canonical spellings
    if ((key === 'sleepAsleepMinutes' || key === 'sleepInBedMinutes') && num > 0 && num < 20) num = Math.round(num * 60);
    const sane = normalizeMetric(key, num);   // unit slips rescued; nonsense → absent
    if (sane == null) continue;
    out[key] = sane;
  }
  return out;
}

// The just-after-midnight rule. His nightly automation now fires at 12:05am
// with every query on a rolling "in the last 1 day" window — so the numbers it
// carries describe YESTERDAY, while the Shortcut's own Formatted Date says
// today. A full day of steps/energy/distance cannot belong to a day that is
// five minutes old, so a push landing in the small hours and stamped with
// today's date is filed against yesterday instead. This spares him an Adjust
// Date action in Shortcuts, which is the step he has been stuck on.
//
// Deliberately narrow: only before HOUR_CUTOFF, only when the payload's date
// is today, and never for a manual correction. The shift is receipted
// (dateShifted) so it is visible rather than mysterious.
export const MIDNIGHT_SHIFT_HOUR_CUTOFF = 4;
export function resolvePushDate(date, now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (date !== today || now.getHours() >= MIDNIGHT_SHIFT_HOUR_CUTOFF) return { date, shifted: false };
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  return { date: `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`, shifted: true };
}

// The monotonic-accumulator rule. Steps, active energy, and distance are all
// running totals for the calendar day — you cannot un-walk, un-burn, or
// un-travel — so for any of them the HIGHEST reported value is the most
// complete reading, and a lower later push is a truncated one to ignore.
// Point-in-time metrics (resting heart rate, HRV, VO2 max, weight) are NOT
// accumulators — a later reading of those is simply more current whatever
// its number, so they overwrite freely and get no guard here.
//
// Evidence (pushlog, 23-27 July + his Health figure on 30 July): the nightly
// automation reports LESS than a later per-date reading for the same date, by
// inconsistent ratios (1.12x, 1.13x, 1.41x) — not phone+watch duplication,
// which would be a steady ~2x. Its Source filter is pinned to the iPhone, so
// it never saw watch-only walking: 8,311 stored vs 9,908 in Health.
//
// Human edits from the app (manual: true) bypass this entirely — his
// correction is always the truth of last resort.
// TODAY IS NOT EXEMPT (fixed 12 Aug 2026, after a real loss): this rule used
// to skip the current day — "today keeps updating freely" — and on 11 Aug a
// push reporting 813 landed one minute after a genuine 11,107 for the same
// day and overwrote it. You cannot un-walk within a day either; a lower
// later reading is a truncated one whatever day it names. Manual corrections
// (manual: true) still bypass this entirely — his edit is the last word.
// GENERALIZED FROM STEPS-ONLY (12 Aug 2026): a drill push carrying a
// hardcoded date instead of "yesterday" landed against a day with no file
// yet, so even the steps guard had nothing to compare against — and
// activeEnergyKcal/walkingRunningDistanceKm had NO guard at all, so 11
// Aug's energy and distance figures wrote straight into 12 Aug's file
// (819 kcal / 15 km logged against 163 steps). The guard now covers every
// accumulator, not just steps, so a second push can never silently replace
// a better accumulator reading with a worse one — though it still can't
// protect a day's very FIRST push, which is what actually happened here;
// that's a data-entry bug, not a gap this guard is meant to close.
export const ACCUMULATOR_METRICS = ['steps', 'activeEnergyKcal', 'walkingRunningDistanceKm', 'sleepAsleepMinutes', 'sleepInBedMinutes'];

export function shouldDropLowerReading(existingValue, incomingValue) {
  if (incomingValue == null) return false;
  if (existingValue == null) return false;  // catch-up into a gap is welcome
  return Number(incomingValue) <= Number(existingValue); // only a HIGHER reading replaces
}

// A steps reading is only the day's TOTAL if it was captured after the day
// ended. Captured during the day, it is a partial — honest degradation, not a
// silent undercount.
export function stepsCaptureIsComplete(date, capturedAtIso) {
  if (!capturedAtIso) return false;
  const at = new Date(capturedAtIso);
  const pad = (n) => String(n).padStart(2, '0');
  const localDay = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return localDay > date; // stamped on a later local day = the day was over
}

// YESTERDAY'S STEPS, AS THE MORNING SURFACES JUDGE THEM — one rule for the
// brief's steps-gap line and Guardian's health-feed check, which had grown as
// twins. 'missing': no row or no steps; 'partial': received on its own
// calendar day before the evening — a mid-day snapshot the end-of-day push
// never finalised; 'complete' otherwise. A different question from
// stepsCaptureIsComplete above (is this NUMBER the day's total — stamped at
// save time, strictly: only a later day counts): here an evening push on the
// day itself is the day landing, which is what those two surfaces have always
// asked and their tests pin.
export function yesterdayStepsShape(days, now = new Date(), { eveningHour = 20 } = {}) {
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const y = new Date(now); y.setDate(y.getDate() - 1);
  const yIso = iso(y);
  const day = (days || []).find((d) => d.date === yIso) || null;
  if (!day || day.steps == null) return { kind: 'missing', yIso, day, receivedAt: null };
  const receivedAt = day.receivedAt ? new Date(day.receivedAt) : null;
  if (receivedAt && iso(receivedAt) === yIso && receivedAt.getHours() < eveningHour) return { kind: 'partial', yIso, day, receivedAt };
  return { kind: 'complete', yIso, day, receivedAt };
}

export async function saveDay(date, metrics, { manual = false, accumSource = null } = {}) {
  if (!isValidDate(date)) throw new Error('date must be YYYY-MM-DD');
  await ensureDir();
  const full = path.join(HEALTH_DIR, `${date}.json`);
  const existing = existsSync(full) ? await readJsonRetry(full) : { date };
  const cleaned = pickKnownMetrics(metrics);
  const merged = { ...existing, ...cleaned, date, receivedAt: new Date().toISOString() };
  if (accumSource) merged.accumSource = accumSource;
  // HIS OWN SLEEP NUMBER STAYS HIS (3 Nov 2026). A night he states by hand
  // (the Home card's "I slept about…", or any manual edit carrying sleep) is
  // stamped, and ingestHealthPayload refuses to let a later automatic push
  // replace it: HealthKit re-reads today and yesterday every five minutes,
  // so without this his correction would last until the next app open.
  if (manual && cleaned.sleepAsleepMinutes != null) merged.sleepManual = true;
  // WHEN the steps figure was captured decides whether it can be the day's
  // total. His nightly automation runs at 23:45, so its number misses the rest
  // of the evening and any watch samples that hadn't synced — measured at
  // ~1,600 steps on 29 July (8,311 recorded vs 9,908 in Health). Stamping the
  // capture time lets every surface say "as of 23:45" instead of presenting a
  // truncated figure as final.
  //
  // A manual correction is AUTHORITATIVE but not automatically COMPLETE
  // (fixed 12 Aug 2026): correcting today's count at noon doesn't end the
  // day. The old `manual ? true` stamped today as finished, which would
  // have silenced the next morning's missed-push sentinel — the very
  // silence that sentinel was widened to break hours earlier. Completeness
  // is a fact about the clock, never about who typed the number.
  if (cleaned.steps != null) {
    merged.stepsAt = new Date().toISOString();
    merged.stepsComplete = stepsCaptureIsComplete(date, merged.stepsAt);
  }

  // WHEN HE ACTUALLY STOOD ON THE SCALE (7 Sep 2026, his report).
  //
  // The Shortcut asks Health for the most recent Body Mass sample, and Health
  // answers with the last one he took — whether that was this morning or ten
  // days ago. So Nova was writing 82.0 into 28 Aug, 1, 3, 5 and 6 Sep as if he
  // had weighed himself on each of them, then read his first real weigh-in
  // since as "+2.9 kg in a day". Every one of those middle numbers was fiction
  // and the alarming one was an artefact.
  //
  // The fix costs him nothing. A weight identical to the last stored reading
  // is treated as that SAME weigh-in carried forward: it keeps its original
  // measurement date and is marked `weightCarried`. A weight that differs is a
  // new weigh-in, dated today. If the Shortcut is ever taught to send the
  // sample's own date as `weightDate`, that is exact and wins outright.
  if (cleaned.weightKg != null && cleaned.weightKg !== 0) {
    const given = typeof metrics?.weightDate === 'string' && isValidDate(metrics.weightDate) ? metrics.weightDate : null;
    if (given) {
      merged.weightMeasuredOn = given;
      merged.weightCarried = given !== date;
    } else {
      const prior = await lastWeightBefore(date);
      const same = prior && Math.abs(prior.weightKg - cleaned.weightKg) < 0.001;
      merged.weightMeasuredOn = same ? prior.measuredOn : date;
      merged.weightCarried = !!same;
    }
  }
  await writeJsonAtomic(full, merged);
  // an old month's page regenerates on the mirror's next tick
  import('./healthMirror.js').then(({ noteHealthWrite }) => noteHealthWrite(date)).catch(() => {});
  return merged;
}

// Put one day's weight fields back exactly as they were: the undo half of a
// spoken weigh-in (verbs.js weight.log). `fields` null removes the reading
// (the day had none before); otherwise the prior weight and its provenance
// are restored. No other metric on the day is touched.
export async function setDayWeight(date, fields) {
  if (!isValidDate(date)) throw new Error('date must be YYYY-MM-DD');
  const full = path.join(HEALTH_DIR, `${date}.json`);
  if (!existsSync(full)) throw new Error('that day has no record to restore');
  const day = await readJsonRetry(full);
  delete day.weightKg; delete day.weightMeasuredOn; delete day.weightCarried;
  if (fields) {
    day.weightKg = fields.weightKg;
    if (fields.weightMeasuredOn != null) day.weightMeasuredOn = fields.weightMeasuredOn;
    if (fields.weightCarried != null) day.weightCarried = fields.weightCarried;
  }
  await writeJsonAtomic(full, day);
  import('./healthMirror.js').then(({ noteHealthWrite }) => noteHealthWrite(date)).catch(() => {});
  return day;
}

// Put one day's sleep fields back exactly as they were: the undo half of a
// sleep correction (lib/sleepCheck.js). `fields` null removes the sleep
// reading and its manual stamp; nothing else on the day is touched.
const SLEEP_FIELDS = ['sleepAsleepMinutes', 'sleepInBedMinutes', 'sleepManual'];
export async function setDaySleep(date, fields) {
  if (!isValidDate(date)) throw new Error('date must be YYYY-MM-DD');
  const full = path.join(HEALTH_DIR, `${date}.json`);
  if (!existsSync(full)) throw new Error('that day has no record to restore');
  const day = await readJsonRetry(full);
  for (const k of SLEEP_FIELDS) delete day[k];
  for (const k of SLEEP_FIELDS) if (fields?.[k] != null) day[k] = fields[k];
  await writeJsonAtomic(full, day);
  import('./healthMirror.js').then(({ noteHealthWrite }) => noteHealthWrite(date)).catch(() => {});
  return day;
}
export function sleepFieldsOf(day) {
  if (!day) return null;
  const out = {};
  for (const k of SLEEP_FIELDS) if (day[k] != null) out[k] = day[k];
  return Object.keys(out).length ? out : null;
}

// The most recent stored weight before `date`, with the day it was actually
// measured on. Reads backwards a bounded number of days: a gap longer than
// this means the last reading is too old to call the same weigh-in anyway.
const CARRY_LOOKBACK_DAYS = 45;
async function lastWeightBefore(date) {
  const start = new Date(`${date}T12:00:00`);
  for (let i = 1; i <= CARRY_LOOKBACK_DAYS; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const full = path.join(HEALTH_DIR, `${iso}.json`);
    if (!existsSync(full)) continue;
    try {
      const day = await readJsonRetry(full);
      if (day.weightKg == null || day.weightKg === 0) continue;
      return { weightKg: day.weightKg, measuredOn: day.weightMeasuredOn || day.date };
    } catch { /* a corrupt day is not a weigh-in */ }
  }
  return null;
}

// Bodyweight trend from dated day files — the nutrition loop-closer ("intake
// vs goal vs the scale"). Pure and honest: null when no weight has ever
// arrived; delta only when two points exist. days must be oldest-first (the
// loadRecentDays shape).
// one entry per WEIGH-IN. A carried-forward reading is the same event as the
// one before it, so counting both would invent a data point he never made —
// and, worse, make a real 10-day change look like a one-day spike.
export function weighInsOf(days) {
  const weighIns = [];
  for (const d of (days || []).filter((x) => x.weightKg != null && x.weightKg !== 0 && x.date)) {
    const on = d.weightMeasuredOn || d.date;
    const last = weighIns[weighIns.length - 1];
    if (last && last.on === on) { last.kg = d.weightKg; continue; }
    weighIns.push({ on, kg: d.weightKg });
  }
  return weighIns;
}

/** The weigh-in closest to a day, or null when none is within `within` days of it. */
export function nearestWeighIn(weighIns, on, { within = 10 } = {}) {
  const t = Date.parse(`${on}T12:00:00Z`);
  const gap = (w) => Math.abs(Date.parse(`${w.on}T12:00:00Z`) - t) / 86400000;
  const best = [...(weighIns || [])].sort((a, b) => gap(a) - gap(b))[0];
  return best && gap(best) <= within ? best : null;
}

export function computeWeightTrend(days, today = null) {
  const withW = (days || []).filter((d) => d.weightKg != null && d.weightKg !== 0 && d.date);
  if (!withW.length) return null;
  const weighIns = weighInsOf(withW);
  const latest = weighIns[weighIns.length - 1];
  const ref = today || (withW[withW.length - 1].date);
  const staleDays = Math.round((new Date(`${ref}T12:00:00`) - new Date(`${latest.on}T12:00:00`)) / 86400000);
  const out = {
    latestKg: Math.round(latest.kg * 10) / 10,
    // the day he stood on the scale, not the day a push repeated the number
    latestDate: latest.on,
    // how long ago that was — so a surface can say "last weighed 6 days ago"
    staleDays: Number.isFinite(staleDays) && staleDays > 0 ? staleDays : 0,
    weighIns: weighIns.length,
    deltaKg: null, spanDays: null,
  };
  if (weighIns.length >= 2) {
    const first = weighIns[0];
    out.deltaKg = Math.round((latest.kg - first.kg) * 10) / 10;
    out.spanDays = Math.round((new Date(`${latest.on}T12:00:00`) - new Date(`${first.on}T12:00:00`)) / 86400000);
    // the change since the PREVIOUS weigh-in, over its real interval — the
    // number that was being misreported as a one-day jump
    const prev = weighIns[weighIns.length - 2];
    out.lastChangeKg = Math.round((latest.kg - prev.kg) * 10) / 10;
    out.lastChangeDays = Math.round((new Date(`${latest.on}T12:00:00`) - new Date(`${prev.on}T12:00:00`)) / 86400000);
  }
  return out;
}

// One context line for agent prompts; honest about the missing-data case.
export function weightTrendLine(days, today = null) {
  const t = computeWeightTrend(days, today);
  if (!t) return 'Bodyweight: no data yet (Body Mass not in the health push).';
  // He weighs himself when he weighs himself — every line says WHEN, so no
  // agent can ever again read a gap between weigh-ins as an overnight change
  const age = t.staleDays > 1 ? ` — last weighed ${t.staleDays} days ago` : t.staleDays === 1 ? ' — weighed yesterday' : ' — weighed today';
  if (t.deltaKg == null) return `Bodyweight: ${t.latestKg} kg (${t.latestDate})${age}; one weigh-in only, no trend yet.`;
  const dir = (n) => (n > 0 ? '+' : '');
  const since = t.lastChangeDays > 0
    ? ` Since the previous weigh-in ${t.lastChangeDays} day${t.lastChangeDays === 1 ? '' : 's'} earlier: ${dir(t.lastChangeKg)}${t.lastChangeKg} kg.`
    : '';
  return `Bodyweight: ${t.latestKg} kg (${t.latestDate})${age}, ${dir(t.deltaKg)}${t.deltaKg} kg across ${t.weighIns} weigh-ins over ${t.spanDays} days.${since} He does NOT weigh daily — never read the gap between two weigh-ins as a single day's change.`;
}

// SLEEP EFFICIENCY — the number that explains a bad night.
//
// sleepInBedMinutes has been ingested and stored in every single day file
// since the health push existed, and read by NOTHING: grep found zero
// consumers outside this module. Time asleep alone cannot distinguish "six
// hours because I went to bed late" from "six hours because I lay awake for
// two" — and those call for opposite advice. Efficiency = asleep ÷ in bed.
//
// Thresholds are the conventional sleep-medicine reading (≥85% normal,
// <75% poor), stated rather than implied so the number is interpretable. A
// single night is noise, so this reports the recent average and names how
// many nights it had.
export function computeSleepEfficiency(days) {
  const nights = (days || [])
    .filter((d) => d.sleepAsleepMinutes > 0 && d.sleepInBedMinutes > 0 && d.sleepAsleepMinutes <= d.sleepInBedMinutes)
    .slice(-14);
  if (!nights.length) return null;
  const pct = (n) => (n.sleepAsleepMinutes / n.sleepInBedMinutes) * 100;
  const avg = nights.reduce((s, n) => s + pct(n), 0) / nights.length;
  const latest = nights[nights.length - 1];
  return {
    nights: nights.length,
    avgPct: Math.round(avg),
    latestPct: Math.round(pct(latest)),
    latestDate: latest.date,
    latestAwakeMins: Math.round(latest.sleepInBedMinutes - latest.sleepAsleepMinutes),
  };
}

export function sleepEfficiencyLine(days) {
  const e = computeSleepEfficiency(days);
  if (e) {
    const verdict = e.avgPct >= 85 ? 'normal' : e.avgPct >= 75 ? 'mildly fragmented' : 'poor — he is spending real time awake in bed';
    return `Sleep efficiency: ${e.avgPct}% over ${e.nights} night${e.nights === 1 ? '' : 's'} (${verdict}; ≥85% is the conventional normal). Latest ${e.latestDate}: ${e.latestPct}%, ${e.latestAwakeMins} min awake in bed.`;
  }
  // NAME THE GAP RATHER THAN OMITTING IT. Checked against his real files:
  // zero of 40 day files carry ANY sleep figure, asleep or in-bed — his
  // health push has never sent Sleep Analysis. Every recovery judgement
  // Nova has ever made (the deload signal, Coach's recovery series, the
  // health read) was therefore made without the single biggest input, and
  // said nothing about it because a missing metric was quietly skipped.
  // Doctrine here is explicit: missing data says so.
  const anySleep = (days || []).some((d) => d.sleepAsleepMinutes > 0);
  if (!anySleep) {
    return 'SLEEP: no sleep data is reaching Nova at all (no Sleep Analysis in the health push). Every recovery judgement below is made WITHOUT sleep — say so when recovery is the question, and do not infer sleep quality from HRV alone.';
  }
  return 'SLEEP: duration is arriving but time-in-bed is not, so sleep efficiency cannot be computed (add Time in Bed to the health push).';
}

// VO2 MAX — his cardiorespiratory ceiling, stored daily and read by nothing.
// Apple recomputes it slowly, so the useful reading is the direction over
// weeks, never a day-to-day delta.
export function vo2MaxLine(days) {
  const pts = (days || []).filter((d) => Number.isFinite(d.vo2Max)).slice(-90);
  if (!pts.length) return null;
  const latest = pts[pts.length - 1];
  if (pts.length < 2) return `VO2 max: ${latest.vo2Max.toFixed(1)} (${latest.date}; single reading, no trend yet).`;
  const first = pts[0];
  const delta = latest.vo2Max - first.vo2Max;
  const dir = Math.abs(delta) < 0.5 ? 'flat' : delta > 0 ? `up ${delta.toFixed(1)}` : `down ${Math.abs(delta).toFixed(1)}`;
  return `VO2 max: ${latest.vo2Max.toFixed(1)} (${latest.date}), ${dir} across ${pts.length} readings since ${first.date}. Apple recomputes this slowly — read the direction, not the day.`;
}

// Receipts for the health feed: every push ATTEMPT (success or failure) is
// logged, so "did the phone even try last night?" has an answer in evidence
// instead of guesswork — the missing-steps saga kept recurring because
// failures were invisible on both ends (iOS automations swallow errors).
const PUSHLOG = () => path.join(DATA_ROOT, 'health', 'pushlog.json');
export async function logPushAttempt(entry) {
  try {
    let log = [];
    if (existsSync(PUSHLOG())) {
      try { log = (await readJsonRetry(PUSHLOG())).attempts || []; } catch { log = []; }
    }
    log.push({ at: new Date().toISOString(), ...entry });
    await writeJsonAtomic(PUSHLOG(), { attempts: log.slice(-50) });
  } catch { /* receipts are best-effort, never block the push */ }
}
export async function readPushLog() {
  if (!existsSync(PUSHLOG())) return [];
  try { return (await readJsonRetry(PUSHLOG())).attempts || []; } catch { return []; }
}

export async function loadDay(date) {
  const full = path.join(HEALTH_DIR, `${date}.json`);
  if (!existsSync(full)) return null;
  return readJsonRetry(full);
}

// ONE ingest gate for every channel that writes health data (the URL push,
// the Health Drops folder, the Health Auto Export adapter). The midnight
// date-shift and the monotonic guard are part of the FORMAT, not the
// transport: the 9→10 Aug steps clobber happened because a guard lived in
// only one of the two writers. Callers pass their transport receipts
// (rawBody / source / file) through to the pushlog.
//
// `skipDateShift` is independent from `manual`: a producer that already
// resolved its own unambiguous calendar date (real per-sample timestamps,
// not a single "today" claim from a phone that can't tell the server what
// day it means) should skip the midnight heuristic WITHOUT also losing the
// monotonic guard, which manual:true would otherwise disable. Added for
// Health Auto Export (13 Aug 2026): its dates come pre-resolved per sample.
export async function ingestHealthPayload({ date, metrics, manual = false, skipDateShift = false, source, file, rawBody }) {
  const receipt = { ...(source ? { source } : {}), ...(file ? { file } : {}), ...(rawBody ? { rawBody } : {}) };
  // The phone may say it in words: "yesterday"/"today" resolve HERE, so a
  // morning catch-up Shortcut (Health is unreadable while the phone is
  // locked overnight — the whole reason midnight pushes die) needs no
  // Adjust Date gymnastics. The server owns the calendar math; the phone
  // owns the readings.
  if (typeof date === 'string' && /^(today|yesterday)$/i.test(date.trim())) {
    const d = new Date();
    if (date.trim().toLowerCase() === 'yesterday') d.setDate(d.getDate() - 1);
    const pad = (n) => String(n).padStart(2, '0');
    date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  metrics = pickKnownMetrics(metrics || {});
  const rawKeys = Object.keys(metrics);
  if (!rawKeys.length) {
    await logPushAttempt({ ok: false, ...receipt, date, error: 'no usable metrics' });
    return { ok: false, error: 'no usable metrics' };
  }
  let dateShifted = false;
  if (!manual && !skipDateShift) {
    const resolved = resolvePushDate(date);
    date = resolved.date;
    dateShifted = resolved.shifted;
  }
  const droppedKeys = [];
  // A NIGHT HE STATED HIMSELF IS NOT RE-READ (3 Nov 2026): see saveDay's
  // sleepManual. Every automatic channel, HealthKit included, drops its sleep
  // keys for such a day; only another manual write can change it.
  if (!manual && (metrics.sleepAsleepMinutes != null || metrics.sleepInBedMinutes != null)) {
    const existing = await loadDay(date);
    if (existing?.sleepManual) {
      for (const key of ['sleepAsleepMinutes', 'sleepInBedMinutes']) {
        if (metrics[key] != null) { delete metrics[key]; droppedKeys.push(key); }
      }
      if (!Object.keys(metrics).length) {
        await logPushAttempt({ ok: true, ...receipt, date, keys: rawKeys, steps: null, stepsDropped: false, droppedKeys, sleepKept: 'his own figure' });
        return { ok: true, day: existing, date, stepsDropped: false, droppedKeys, allDropped: true };
      }
    }
  }
  // APPLE HEALTH'S OWN TOTALS WIN (14 Oct 2026, the first native read). The
  // higher-wins rule below was written for the Shortcut, whose raw sums ran
  // HIGH when iPhone and Watch both recorded a walk: on 14 Oct it kept the
  // Shortcut's 13.2 km over Health's de-duplicated 7.4 km, and 9,858 steps on
  // 13 Oct over Health's 8,725. A healthkit reading is the number the Health
  // app shows, so it replaces whatever is there; once a day carries one, a
  // Shortcut push can no longer raise its accumulators over it.
  const fromHealthKit = source === 'healthkit';
  if (!manual && !fromHealthKit && ACCUMULATOR_METRICS.some((k) => metrics[k] != null)) {
    const existing = await loadDay(date);
    for (const key of ACCUMULATOR_METRICS) {
      if (metrics[key] != null && (existing?.accumSource === 'healthkit' || shouldDropLowerReading(existing?.[key], metrics[key]))) {
        delete metrics[key];
        droppedKeys.push(key);
      }
    }
    if (droppedKeys.length && !Object.keys(metrics).length) {
      const stepsDropped = droppedKeys.includes('steps');
      await logPushAttempt({ ok: true, ...receipt, date, keys: rawKeys, steps: null, stepsDropped, droppedKeys });
      return { ok: true, day: existing, date, stepsDropped, droppedKeys, allDropped: true };
    }
  }
  const day = await saveDay(date, metrics, { manual, ...(fromHealthKit ? { accumSource: 'healthkit' } : {}) });
  const stepsDropped = droppedKeys.includes('steps');
  await logPushAttempt({ ok: true, ...receipt, date, keys: rawKeys, steps: metrics.steps ?? null, ...(droppedKeys.length ? { stepsDropped, droppedKeys } : {}), ...(dateShifted ? { dateShifted: true } : {}) });
  return { ok: true, day, date, stepsDropped, droppedKeys, dateShifted };
}

// HRV IN SECONDS, READ BACK AS ZERO. His 13 Sep push carried hrv 0.0878 where
// every other day sat between 70 and 87 — that is 87.8 milliseconds sent in
// SECONDS, and Nova read it straight back to him as "HRV is 0 milliseconds".
// Found 14 Sep by asking Nova its own question and not believing the answer.
//
// Exactly the disambiguation the sleep fields already get above (under 20 is
// hours, not minutes): nobody has an HRV of a tenth of a millisecond and
// nobody has one of 88 seconds, so a value under 1 is seconds. Anything still
// outside a living range afterwards is an instrument fault, not a reading, and
// becomes absent rather than a number Nova would state with a straight face —
// and a wrong HRV is not merely embarrassing, it is what the recovery and
// deload judgements are built on.
//
// Applied on the way IN, so it never happens again, and on the way OUT, so the
// rows already on disk are read correctly without rewriting what his phone
// actually sent.
// WHAT A LIVING PERSON'S READING CAN ACTUALLY BE, and the one unit slip that
// explains a value outside it. His 13 Sep push carried BOTH faults at once:
// hrv 0.0878 (87.8 milliseconds sent in seconds) and weightKg 82200 (82.2
// kilograms sent in grams) — where every other day that week read 70-87 and
// 82-85. Nova repeated both back to him with a straight face: "HRV is 0
// milliseconds" and "82200 kilograms".
//
// All THREE of that day's faults are the same mistake: base SI units where the
// named unit was expected — seconds for milliseconds, grams for kilograms,
// metres for kilometres. If a fourth metric ever reads a thousand times high or
// low, look at the Shortcut before looking here.
//
// `rescue` is the deliberate part: ONE known unit slip per metric, applied only
// when the raw value is outside living range and the rescued value is inside
// it. Everything else outside the range is an instrument fault and becomes
// ABSENT — a missing reading is honest, a wrong one is not, and these numbers
// feed the deload signal and his calorie targets.
const METRIC_RANGE = {
  hrv: { min: 5, max: 250, rescue: (n) => (n < 1 ? n * 1000 : null) },            // seconds → ms
  weightKg: { min: 30, max: 300, rescue: (n) => (n > 500 ? n / 1000 : null) },    // grams → kg
  restingHeartRate: { min: 25, max: 150 },
  vo2Max: { min: 15, max: 90 },
  steps: { min: 0, max: 200_000 },
  walkingRunningDistanceKm: { min: 0, max: 200, rescue: (n) => (n > 200 ? n / 1000 : null) }, // metres → km
  // joules → kcal. His 13 Sep push carried 1,609,442.544 in this field
  // alongside hrv in SECONDS, distance in METRES and weight in GRAMS — one
  // Shortcut run that sent every quantity in HealthKit's base SI unit. The
  // other three had rescues and survived; this one had none and was dropped,
  // so that day simply had no active energy.
  //
  // The floor is deliberate. Some exporters send kJ, and a kJ figure between
  // 10k and 50k would be rescued into a plausible-looking but wrong kcal —
  // the one outcome worse than showing nothing. Above 50,000 only joules is a
  // sane reading (50k kJ is 12,000 kcal, which nobody burns), so that is where
  // the guess stops being a guess. Between the two it stays refused.
  activeEnergyKcal: { min: 0, max: 10_000, rescue: (n) => (n > 50_000 ? n / 4184 : null) },
  // HealthKit's percent unit is a fraction: 0.18 means 18%
  bodyFatPct: { min: 3, max: 60, rescue: (n) => (n > 0.03 && n < 0.6 ? Math.round(n * 1000) / 10 : null) },
  leanBodyMassKg: { min: 20, max: 150, rescue: (n) => (n > 20_000 && n < 150_000 ? n / 1000 : null) }, // grams → kg
};

export function normalizeMetric(key, value) {
  const range = METRIC_RANGE[key];
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (!range) return n;                       // no opinion about this one
  if (n >= range.min && n <= range.max) return n;
  const rescued = range.rescue ? range.rescue(n) : null;
  if (rescued != null && rescued >= range.min && rescued <= range.max) return rescued;
  return null;                                // not a reading a person could have
}

const withNormalizedMetrics = (day) => {
  const out = { ...day };
  for (const key of Object.keys(METRIC_RANGE)) {
    if (out[key] != null) out[key] = normalizeMetric(key, out[key]);
  }
  return out;
};

// ---------------------------------------------------------------------------
// A NIGHT THAT CANNOT BE HIS WHOLE NIGHT (3 Nov 2026, his report).
//
// "Sometimes Nova will notice and refer to my sleep recordings even if I had
// only fallen asleep for a very short time like last night ... I then woke up
// and went back to bed properly afterwards but removed my Apple Watch so this
// did not track." 3 Nov's file read 68 minutes against prior nights of 370 to
// 511, and the morning Coach debrief told him "sleep 1.1h concerns me". The
// Watch recorded exactly what it saw; the number was true of the Watch and
// false of him. Seventeen readers had each been trusting it.
//
// So ONE gate, here in the loader every reader already goes through, rather
// than seventeen guards that would drift apart: a night far below his own
// usual is held back as UNCONFIRMED (sleepAsleepMinutes null, the recorded
// figure kept as sleepRawMinutes, sleepSuspect saying why), every reader then
// treats it as a night with no sleep recorded, which they all already say
// honestly, and the Home card asks him once (lib/sleepCheck.js holds his
// answer). The rule is deliberately crude and stated in his units:
//   - below max(4 h, half his median) of the nights before it in 14 days;
//   - judged only with at least 4 such nights. With fewer there is no
//     "usual" to be unusual against, and a fresh install or a long gap must
//     not hide his first real nights, so too little history is never suspect.
// A missing or zero night is not suspect: it is missing, which the readers
// already handle, and there is nothing to ask about.
export const SLEEP_SUSPECT_FLOOR_MIN = 240;
export const SLEEP_SUSPECT_RATIO = 0.5;
export const SLEEP_SUSPECT_MIN_PRIOR = 4;
export const SLEEP_SUSPECT_LOOKBACK_DAYS = 14;

export const hmOf = (min) => {
  const m = Math.round(Number(min) || 0);
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`;
};
const dayIndex = (iso) => Math.round(Date.parse(`${iso}T12:00:00Z`) / 86400000);

export function sleepSuspect(day, priorDays = []) {
  const minutes = Number(day?.sleepAsleepMinutes);
  if (!day?.date || !Number.isFinite(minutes) || minutes <= 0) return null;
  const t = dayIndex(day.date);
  const prior = (priorDays || [])
    .filter((d) => d?.date && dayIndex(d.date) < t && dayIndex(d.date) >= t - SLEEP_SUSPECT_LOOKBACK_DAYS)
    .map((d) => Number(d.sleepAsleepMinutes))
    .filter((m) => Number.isFinite(m) && m > 0)
    .sort((a, b) => a - b);
  if (prior.length < SLEEP_SUSPECT_MIN_PRIOR) return null;
  const mid = Math.floor(prior.length / 2);
  const median = Math.round(prior.length % 2 ? prior[mid] : (prior[mid - 1] + prior[mid]) / 2);
  const threshold = Math.max(SLEEP_SUSPECT_FLOOR_MIN, Math.round(median * SLEEP_SUSPECT_RATIO));
  if (minutes >= threshold) return null;
  return {
    minutes: Math.round(minutes),
    medianMinutes: median,
    thresholdMinutes: threshold,
    priorNights: prior.length,
    reason: `${hmOf(minutes)} recorded against a usual ${hmOf(median)} (the median of his last ${prior.length} nights); under ${hmOf(threshold)} is too short to be read as a whole night without asking him`,
  };
}

// His answers, one per night: { [date]: { verdict: 'real'|'missed'|'corrected',
// minutes?, at } }, or { dismissedAt } when he put the card away unanswered
// (not an answer: the night stays held back, the card does not come back).
// Written only by lib/sleepCheck.js, on the inbox rails with Undo.
export const SLEEP_CHECKS_FILE = () => path.join(HEALTH_DIR, 'sleep-checks.json');
export async function readSleepChecks() {
  if (!existsSync(SLEEP_CHECKS_FILE())) return {};
  try { return (await readJsonRetry(SLEEP_CHECKS_FILE())) || {}; } catch { return {}; }
}
export async function writeSleepCheck(date, entry) {
  if (!isValidDate(date)) throw new Error('date must be YYYY-MM-DD');
  const all = await readSleepChecks();
  if (entry == null) delete all[date]; else all[date] = entry;
  await writeJsonAtomic(SLEEP_CHECKS_FILE(), all);
  return all;
}

// The gate itself, pure: days oldest-first (raw, normalised), his answers.
// Each night is judged against the nights before it AS THE READERS SEE THEM,
// so one held-back night never drags the "usual" down for the next.
export function applySleepGate(days, checks = {}) {
  const seen = [];
  return (days || []).map((day) => {
    const raw = day.sleepAsleepMinutes;
    const check = checks?.[day.date] || null;
    let out = day;
    if (raw == null || day.sleepManual) {
      out = day; // nothing recorded, or he typed it himself: his word
    } else if (check?.verdict === 'corrected' && Number(check.minutes) > 0) {
      // his number wins, even if an automatic write slipped past the ingest guard
      out = { ...day, sleepAsleepMinutes: Number(check.minutes), sleepSource: 'his correction', sleepRawMinutes: raw };
      if (day.sleepInBedMinutes != null) { out.sleepInBedRawMinutes = day.sleepInBedMinutes; out.sleepInBedMinutes = null; }
    } else {
      const suspect = sleepSuspect(day, seen);
      if (suspect && check?.verdict === 'real') {
        out = { ...day, sleepConfirmed: true };
      } else if (suspect) {
        out = {
          ...day,
          sleepAsleepMinutes: null,
          sleepRawMinutes: raw,
          sleepSuspect: { ...suspect, verdict: check?.verdict || null, ...(check?.dismissedAt ? { dismissed: true } : {}) },
        };
        if (day.sleepInBedMinutes != null) { out.sleepInBedRawMinutes = day.sleepInBedMinutes; out.sleepInBedMinutes = null; }
      }
    }
    if (out.sleepAsleepMinutes != null) seen.push(out);
    return out;
  });
}

// The line every agent's TODAY context carries while a suspect night waits on
// his answer, so a model asks instead of concluding. Null when there is none.
export function sleepUnconfirmedLine(days, today) {
  const d = (days || []).find((x) => x.date === today && x.sleepSuspect && !x.sleepSuspect.verdict);
  if (!d) return null;
  const s = d.sleepSuspect;
  return `last night's sleep is unconfirmed (${hmOf(s.minutes)} recorded vs a usual ${hmOf(s.medianMinutes)}): ask him whether that was his whole night or the watch missed it, do not read it as real`;
}

// EVERY READER COMES THROUGH HERE. The gate needs the 14 nights before the
// oldest one asked for, so it reads that much further back and hands back
// only the `n` asked for. loadDay below stays RAW on purpose: its callers are
// writers (the ingest guards, the weigh-in verb's undo) that must see what is
// on disk, not what the readers are shown.
// `upTo` (an ISO date, optional): read as if that day were the newest, so the
// weekly check-in can replay a Monday already gone (fuelReview.js)
export async function loadRecentDays(n = 14, { upTo = null } = {}) {
  if (!existsSync(HEALTH_DIR)) return [];
  const files = (await readdir(HEALTH_DIR)).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f) && (!upTo || f.slice(0, 10) <= upTo)).sort().reverse();
  const days = [];
  for (const f of files.slice(0, n + SLEEP_SUSPECT_LOOKBACK_DAYS)) {
    days.push(withNormalizedMetrics(await readJsonRetry(path.join(HEALTH_DIR, f))));
  }
  days.reverse(); // oldest-first, easier to read as a trend
  const gated = applySleepGate(days, await readSleepChecks());
  return gated.slice(Math.max(0, gated.length - n));
}
