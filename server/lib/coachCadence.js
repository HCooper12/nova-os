// The Coach's cadence engine — the voice that speaks FIRST.
//
// The audit's core finding: the Coach had never initiated contact in its
// life. Zero Telegram messages ever (both channels defaulted to draft), the
// "missed-session rescue nudge" existed only as a comment, streaks were
// computed and ignored, and PRs were never detected at all. A coach who
// never speaks first isn't a coach; he's a search box with opinions.
//
// Everything here is DETERMINISTIC composition over real signals (deload,
// schedule, sessions, PRs from trainingAnalytics) — no model in the loop,
// so a nudge costs nothing and can never invent. Messages go out via
// Telegram; each kind fires at most once per day, state in
// server/data/coach-cadence.json. NOVA_COACH_CADENCE=off silences it all.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url'; // never URL.pathname — the repo path has a space
import path from 'node:path';
import { weeklyWindowOpen } from './cadence.js';
import { freshInjuries } from './painCheck.js';
import { datedLabel } from './freshness.js';

// honors NOVA_DATA_DIR like every sibling store (the healthInsight precedent)
// — this was one of three hard-coded paths, so tests with the env override
// still wrote the REAL data dir
const STATE_PATH = path.join(process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), 'coach-cadence.json');

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function loadState() {
  try { return JSON.parse(await readFile(STATE_PATH, 'utf8')); } catch { return {}; }
}
async function markSent(kind) {
  const s = await loadState();
  s[kind] = today();
  await mkdir(path.dirname(STATE_PATH), { recursive: true }).catch(() => {});
  await writeFile(STATE_PATH, JSON.stringify(s, null, 2));
}
async function sentToday(kind) {
  return (await loadState())[kind] === today();
}

// EASED DAYS (lib/dayStance.js): a pusher that would give him an order checks
// the day first. When the day is eased it stays quiet and records that it did,
// once, on the ledger. The record is fire and forget: it can never delay or
// break the pusher. A stance that cannot be read counts as an ordinary day.
async function holdIfEased(what, now = new Date()) {
  try {
    const { easedNow, noteHeld } = await import('./dayStance.js');
    if (!(await easedNow(now))) return false;
    noteHeld(what, now).catch(() => {});
    return true;
  } catch { return false; }
}

// Every proactive send leaves a receipt in the spoken log — the same rail
// the debrief and the greeting write (claudeCode.js logSpoken calls are the
// twins), so "did Coach actually say that this morning?" has an answer.
async function send(text, kind = 'coach-cadence') {
  const { telegramConfigured, sendTelegramText } = await import('./telegram.js');
  if (!telegramConfigured()) return false;
  await sendTelegramText(text);
  import('./spokenLog.js').then(({ logSpoken }) => logSpoken(kind, text)).catch(() => {});
  return true;
}

// The injury line for the morning card — moderate or worse, open, and only
// on a training day (the caller decides that). Niggles stay chat-only so
// the card stays lean. Since 13 Nov 2026 only a FRESH open entry (lib/
// painCheck.js freshInjuries), and the line says since when: an old one is
// asked about once as a pain check, not repeated. Pure, exported for the test.
export function injuryLine(injuries, { records = [], now = new Date() } = {}) {
  const active = freshInjuries(injuries || [], records, now).filter((i) => i.severity && i.severity !== 'niggle');
  if (!active.length) return null;
  const since = (i) => { const d = datedLabel(i.startedAt, now, { on: false }); return d ? `, since ${d}` : ''; };
  return `Open injur${active.length === 1 ? 'y' : 'ies'} on file: ${active.map((i) => `${i.area} (${i.severity}${since(i)})`).join(', ')}. Train around ${active.length === 1 ? 'it' : 'them'}.`;
}

const WEEKDAY = () => ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()];

async function todaysRoutine(vaultPath) {
  const { loadExerciseLibrary } = await import('./exercises.js');
  const { loadRoutines, ACTIVE_REST } = await import('./workouts.js');
  const { exercises } = await loadExerciseLibrary(vaultPath);
  const { routines, schedule } = await loadRoutines(vaultPath, exercises);
  const id = schedule?.[WEEKDAY()];
  if (!id || id === ACTIVE_REST) return null;
  return routines.find((r) => r.id === id) || null;
}

async function loggedToday(vaultPath) {
  const { loadSessions } = await import('./workoutSessions.js');
  const sessions = await loadSessions(vaultPath, { limit: 3 });
  return sessions.some((s) => s.date === today());
}

// ---- morning readiness: the day's card + the recovery verdict ------------
export async function morningReadiness(vaultPath, { now = new Date() } = {}) {
  if (await sentToday('morning')) return null;
  const routine = await todaysRoutine(vaultPath);
  if (!routine) return null; // rest days earn silence, not filler
  // the card says what is on and tells him to go lighter or push on: an order
  if (await holdIfEased('coach-morning', now)) return null;
  const { loadRecentDays } = await import('./healthData.js');
  const { computeDeloadSignal } = await import('./coach.js');
  const days = await loadRecentDays(7).catch(() => []);
  const signal = computeDeloadSignal(days);
  // recovery says go lighter: at most one card proposing a paused deficit (his yes, Undo)
  if (signal.advise) { try { await (await import('./pausedDeficit.js')).proposePausedDeficit(vaultPath); } catch { /* the morning card stands without it */ } }
  const lines = [`Coach — ${routine.name} is on today's card (${routine.exercises.length} exercises).`];
  try {
    const { getBlock } = await import('./trainingBlocks.js');
    const block = await getBlock(vaultPath);
    if (block?.isDeloadWeek) lines.push(`Deload week (${block.phase}, week ${block.week}/${block.lengthWeeks}): −10-20% loads, stop 3-4 short. The block only works if you actually back off.`);
    else if (block && !block.ended) lines.push(`${block.phase} week ${block.week}/${block.lengthWeeks}.`);
  } catch { /* no block, no line */ }
  if (signal.advise) lines.push(`Recovery says go LIGHTER: ${signal.reason}.`);
  else {
    const latest = [...days].reverse().find((d) => d.hrv != null);
    if (latest) lines.push(`Recovery looks ready (HRV ${Math.round(latest.hrv)}).`);
  }
  try {
    // an open injury meets him where he plans the session, not only in a chat he may not open
    const { listInjuries } = await import('./injuryLog.js');
    const { listRecords } = await import('./inboxStore.js');
    const inj = injuryLine(await listInjuries(vaultPath), { records: await listRecords().catch(() => []) });
    if (inj) lines.push(inj);
  } catch { /* no read, no line */ }
  // CHEF AND COACH'S ONE CHANGE (22 Dec 2026, lib/onePlan.js), in place of a
  // fuel finding of its own: said the morning it becomes true, then not again
  // for a week. The same sentence every morning is how a true thing gets ignored.
  try {
    const { loadOnePlan } = await import('./onePlan.js');
    const line = await moveLine(await loadOnePlan(vaultPath));
    if (line) lines.push(line);
  } catch { /* no plan, no line */ }
  const sent = await send(lines.join(' '), 'coach-morning');
  if (sent) await markSent('morning');
  return sent ? lines.join(' ') : null;
}

// The one change, once per week it stays true. A plan with a hole in what it
// could read says what it could not see: silence would read as "all clear".
export const MOVE_AGAIN_DAYS = 7;
export async function moveLine(plan, { now = Date.now() } = {}) {
  if (plan?.failed?.length) return `Chef and Coach could not check the plan today: ${plan.failed.join(', ')} could not be read.`;
  const m = plan?.move;
  if (!m) return null;
  const s = await loadState();
  const said = s.moveSaid || {};
  if (said.key === m.key && now - new Date(said.at).getTime() < MOVE_AGAIN_DAYS * 86_400_000) return null;
  s.moveSaid = { key: m.key, at: new Date(now).toISOString() };
  await mkdir(path.dirname(STATE_PATH), { recursive: true }).catch(() => {});
  await writeFile(STATE_PATH, JSON.stringify(s, null, 2));
  return `${m.bold} ${m.lead === 'chef' ? `Chef: ${m.chef}` : `Coach: ${m.coach}`}`;
}

// ---- structural fuel findings land in the Inbox, once a week per key -----
// Informational records on the rails: approving files them, nothing writes.
// A finding that persists is a pattern; a pattern deserves a receipt he can
// act on, not just a line that scrolls past in a chat.
//
// `kept` (22 Dec 2026, and how the running server calls it): the record is
// filed as noted, never waiting. He turned most of these down, because a
// yes changed nothing, and his rule since is that a thing with no decision in
// it does not wait for review. What to DO about it is the one plan's to say.
export async function raiseFuelFindings(vaultPath, { kept = false } = {}) {
  const { crossCheck } = await import('./fuelCross.js');
  const { createRecord, listRecords } = await import('./inboxStore.js');
  const result = await crossCheck(vaultPath);
  // never conclude cleanliness — or raise a finding computed beside a hole —
  // from a source that could not be read; the morning line already says so
  if (!result.sources.ok) {
    console.log(`fuel cross-check: not raising — ${result.couldntLook}`);
    return [];
  }
  const { findings } = result;
  const s = await loadState();
  const raised = s.fuelRaised || {};
  const history = s.fuelRaisedHistory || {}; // key → every raise, newest last (the persistence memory)
  const closed = s.fuelClosed || {};          // key → when its win receipt was written
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const cutoff = now - 7 * 86_400_000;
  const records = await listRecords();
  const existing = records.filter((r) => r.kind === 'fuel-cross' && r.status === 'pending');
  // HIS NO IS ON RECORD. A finding he declined with a reason waits 28 days
  // unless its own number has moved ≥15% — the same helper every lane uses
  // (lib/respectTheNo.js); without a reason the 7-day rhythm stands.
  const { latestDeclines, respectNo } = await import('./respectTheNo.js');
  const declines = latestDeclines(records, { kind: 'fuel-cross', subjectOf: (r) => r.findingKey, metricOf: (r) => r.finding?.metric ?? null });
  const { randomUUID } = await import('node:crypto');
  const out = [];
  let dirty = false;
  for (const f of findings) {
    if (raised[f.key] && new Date(raised[f.key]).getTime() > cutoff) continue;
    if (existing.some((r) => r.findingKey === f.key)) continue; // still unread — don't stack duplicates
    const declined = declines.get(f.key);
    if (declined?.reason) {
      const verdict = respectNo({ declined, now, cooldownDays: 28, metric: f.metric ?? null, materialChange: 0.15 });
      if (!verdict.raise) { console.log(`fuel cross-check: ${f.key} not raised — ${verdict.why}`); continue; }
    }
    // HOW LONG HAS THIS BEEN TRUE — the monthly signal. Three consecutive
    // weekly raises and the line says so and the severity lifts one step.
    const weeks = consecutiveWeeklyRaises(history[f.key] || [], now) + 1; // this raise included
    const severity = weeks >= 3 ? liftSeverity(f.severity) : f.severity;
    const line = weeks >= 3 ? `${f.line} — ${ordinal(weeks)} week running.` : f.line;
    out.push(await createRecord({
      id: randomUUID().slice(0, 8),
      kind: 'fuel-cross',
      findingKey: f.key,
      severity,
      weeksRunning: weeks,
      // the numbers the line quotes, kept so the brief can DRAW the finding —
      // and the metric respect-the-no compares against his last no
      finding: f.data ? { kind: `fuel:${f.data.kind}`, ...f.data, metric: f.metric ?? null } : { metric: f.metric ?? null },
      text: `Fuel × training: ${line}`,
      source: 'coach',
      mode: kept ? 'auto' : 'draft',
      status: kept ? 'filed' : 'pending',
      ...(kept ? { auto: true, notice: true, kept: 'report', destination: null, filedAt: nowIso, autoReason: 'Noted for Chef and Coach. Nothing to decide.' } : {}),
      createdAt: nowIso,
    }));
    raised[f.key] = nowIso;
    history[f.key] = [...(history[f.key] || []).slice(-11), nowIso];
    dirty = true;
  }
  // THE WIN RECEIPT. A finding that was red for two or more weeks running
  // and has now stopped firing earns one filed line — the closing of the
  // loop is a fact worth a receipt, not silence. Once per closing.
  const firing = new Set(findings.map((f) => f.key));
  for (const [key, dates] of Object.entries(history)) {
    if (firing.has(key) || !dates.length) continue;
    const lastRaise = new Date(dates[dates.length - 1]).getTime();
    if (closed[key] && new Date(closed[key]).getTime() >= lastRaise) continue; // already closed since it last fired
    if (now - lastRaise < 7 * 86_400_000) continue; // give the weekly rhythm one beat before calling it closed
    if (consecutiveWeeklyRaises(dates, lastRaise + 1) < 2) continue; // a one-week blip closes quietly
    out.push(await createRecord({
      id: randomUUID().slice(0, 8),
      kind: 'fuel-cross',
      findingKey: key,
      closedFinding: true,
      text: `Fuel × training — closed: "${FINDING_LABEL[key] || key}" is no longer true this week, after ${consecutiveWeeklyRaises(dates, lastRaise + 1)} weeks red.`,
      source: 'coach',
      mode: 'auto',
      status: 'filed',
      auto: true,
      destination: 'noted — nothing to file',
      createdAt: nowIso,
      filedAt: nowIso,
    }));
    closed[key] = nowIso;
    dirty = true;
  }
  if (dirty) {
    s.fuelRaised = raised;
    s.fuelRaisedHistory = history;
    s.fuelClosed = closed;
    await mkdir(path.dirname(STATE_PATH), { recursive: true }).catch(() => {});
    await writeFile(STATE_PATH, JSON.stringify(s, null, 2));
  }
  return out;
}

// Plain-English names for the closing receipt — twins of the keys in
// lib/fuelCross.js analyze().
const FINDING_LABEL = {
  'rotation-protein-floor': 'the rotation undershoots the protein floor',
  'training-day-protein': 'training days under-eat protein',
  'training-day-kcal': 'training days short of the kcal target',
  'cut-training-kcal-over': 'training days over the kcal target on a cut',
  'rest-outeats-training': 'rest days out-eat training days',
  'floor-most-days': 'the protein floor missed most days',
  'post-training-protein': 'protein missing after training',
};
const SEVERITY_ORDER = ['low', 'medium', 'high'];
export function liftSeverity(sev) {
  const i = SEVERITY_ORDER.indexOf(sev);
  return i < 0 ? sev : SEVERITY_ORDER[Math.min(SEVERITY_ORDER.length - 1, i + 1)];
}
const ordinal = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
// How many consecutive weekly windows back from `now` hold a raise — the
// weekly rhythm is the unit, so a raise every 7–9 days still counts as a
// streak and a fortnight's silence breaks it. Pure, exported for the test.
export function consecutiveWeeklyRaises(dates, now = Date.now()) {
  const ts = (dates || []).map((d) => new Date(d).getTime()).filter(Number.isFinite);
  let weeks = 0;
  for (let k = 0; k < 52; k++) {
    const hi = now - k * 7 * 86_400_000;
    const lo = hi - 7 * 86_400_000;
    if (ts.some((t) => t > lo && t <= hi)) weeks++;
    else break;
  }
  return weeks;
}

// ---- the missed-session rescue (the audit's ghost comment, made real) ----
export async function missedSessionNudge(vaultPath, { now = new Date() } = {}) {
  if (await sentToday('missed')) return null;
  const routine = await todaysRoutine(vaultPath);
  if (!routine) return null;
  if (await loggedToday(vaultPath)) return null;
  if (await holdIfEased('coach-missed', now)) return null;
  const { computeStreaks } = await import('./streaks.js');
  const streaks = await computeStreaks(vaultPath).catch(() => null);
  const streakLine = streaks?.workoutStreak >= 3 ? ` Your ${streaks.workoutStreak}-session streak is on the line.` : '';
  const msg = `Coach — ${routine.name} hasn't been logged yet today.${streakLine} An evening slot still works; even a trimmed session beats a zero. Want me to hold you to it?`;
  const sent = await send(msg, 'coach-missed');
  if (sent) await markSent('missed');
  return sent ? msg : null;
}

// ---- the goal board's prompts (his ask, 23 Sep) ---------------------------
// Steps, protein and calories against their targets, judged by
// lib/goalBoard.js; each prompt is a plain sentence composed by code, gated
// by the hour inside nudgesOf, and sent at most once a day per kind. The
// same list reaches the Home nudge through /workouts/goals, so a prompt he
// sees on the phone and the one Telegram sends are the same words.
export async function goalNudges(vaultPath, { now = new Date() } = {}) {
  const { goalBoard } = await import('./goalBoard.js');
  const board = await goalBoard(vaultPath, { now }).catch(() => null);
  const sent = [];
  // an eased day's board carries no nudges (goalBoard.js holds them and says so)
  for (const n of board?.nudges || []) {
    if (await sentToday(n.key)) continue;
    const ok = await send(n.text, n.key);
    if (ok) { await markSent(n.key); sent.push(n.key); }
  }
  return sent;
}

// ---- post-session debrief: the coach at the rack, unprompted -------------
// Event-driven on save (like PR pings). Deterministic code computes every
// fact; the model only reacts to them; Telegram delivers. Silent on any
// failure — a missing debrief is a non-event, never an error he sees.
// The fact sheet, on its own so it can be tested: what the Coach reacts to.
// `deps` lets a test hand in sessions, health days, carry-overs and the
// last debrief; production reads the real ones.
export async function debriefFacts(vaultPath, session, deps = {}) {
  const sessions = deps.sessions || await (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 10 });
  const full = sessions.find((s) => s.date === session.date && s.routineId === session.routineId) || session;
  const prev = sessions.filter((s) => s.routineId === session.routineId && s.id !== full.id)[0] || null;
  const volumeOf = (s) => Math.round((s.exercises || []).reduce((v, e) => v + (e.sets || []).reduce((x, st2) => x + (st2.weight || 0) * (st2.reps || 0), 0), 0));
  const facts = [];
  facts.push(`Session just logged: ${full.routineName}, ${full.date} — ${(full.exercises || []).length} exercises, ${(full.exercises || []).reduce((n, e) => n + (e.sets || []).length, 0)} sets, ${volumeOf(full).toLocaleString()}kg total volume.`);
  for (const ex of full.exercises || []) {
    const line = (ex.sets || []).map((s2) => `${s2.weight || 0}×${s2.reps || 0}${s2.rpe ? `@${s2.rpe}` : ''}`).join(', ');
    const flags = [ex.anomaly ? 'ANOMALY (off day — not evidence)' : null, ex.pain ? `PAIN: ${ex.pain}` : null, ex.note ? `his note: "${ex.note}"` : null, ex.skipped ? 'skipped today' : null].filter(Boolean);
    facts.push(`- ${ex.name}: ${line || 'no sets'}${flags.length ? ` [${flags.join('; ')}]` : ''}`);
  }
  if (full.cutShort) {
    facts.push(`Session CUT SHORT — his reason: ${full.cutShort}.`);
    // the loop closes in words: what was pushed forward, and to when
    try {
      const carry = deps.carryovers || await (await import('./workoutCarryover.js')).listCarryovers();
      // a carry-over record is { forDate, sourceRoutineName, exercises:[{name}], createdAt } (workoutCarryover.js)
      const pushed = carry.filter((c) => c.sourceRoutineName === full.routineName && (String(c.createdAt || '').slice(0, 10) === full.date || (c.forDate && c.forDate >= full.date)));
      if (pushed.length) {
        const names = pushed.flatMap((c) => (c.exercises || []).map((e) => e.name)).filter(Boolean);
        const due = [...new Set(pushed.map((c) => c.forDate).filter(Boolean))].sort();
        facts.push(`Pushed forward from this session: ${names.join(', ')}${due.length ? ` (due ${due.join(', ')})` : ''}.`);
      }
    } catch { /* no carry facts, no line */ }
  }
  if (full.rationale) facts.push(`Why this session existed (the quick-session design's rationale): ${full.rationale}`);
  // the direction said by code (2 Nov 2026): a small model read 910 kg
  // against 4,996 kg as "moved up"; the comparison is arithmetic, not judgment
  if (prev) {
    const a = volumeOf(full); const b = volumeOf(prev);
    facts.push(`Previous ${full.routineName} (${prev.date}): ${b.toLocaleString()}kg volume, so today's volume was ${a > b ? 'higher' : a < b ? 'lower' : 'the same'}.`);
  }
  try {
    const { prsInSession } = await import('./trainingAnalytics.js');
    const prs = prsInSession(sessions, full);
    if (prs.length) facts.push(`PRs this session (already celebrated separately — acknowledge, don't re-announce): ${prs.map((p) => p.name).join(', ')}.`);
  } catch { /* no PR facts, no line */ }
  // one recovery line — the same fact the quick-session designer reads
  try {
    const days = deps.recentDays || await (await import('./healthData.js')).loadRecentDays(3);
    const latest = [...days].reverse().find((d) => d.hrv != null || d.sleepAsleepMinutes != null);
    if (latest) facts.push(`Recovery today: HRV ${latest.hrv != null ? Math.round(latest.hrv) : '—'} (${latest.date}), sleep ${latest.sleepAsleepMinutes ? (latest.sleepAsleepMinutes / 60).toFixed(1) + 'h' : latest.sleepSuspect ? 'unconfirmed (the recording was far shorter than his usual and he has not said whether it was real; do not cite a sleep figure)' : '—'}.`);
  } catch { /* no recovery line */ }
  // CHEF'S HALF (22 Dec 2026): what is left of the day and the dish in his own
  // plan that closes most of it, so the word at the rack is about both
  try {
    const { loadOnePlan, eatNext } = await import('./onePlan.js');
    const plan = deps.plan !== undefined ? deps.plan : await loadOnePlan(vaultPath);
    if (plan && plan.date === full.date) {
      const { getToday } = await import('./foodLog.js');
      const eatenIds = deps.eatenIds || ((await getToday()).entries || []).map((e) => e.recipeId).filter(Boolean);
      const next = eatNext(plan, { eatenIds, fridge: plan.fridge || {} });
      if (next?.line) facts.push(`From Chef, for the rest of today (say it in one short sentence; it is food, not a deadline): ${next.line}`);
    }
  } catch { /* no food line */ }
  // CARRY-FORWARD MEMORY: what you said after his last session of this routine
  try {
    const { lastDebriefFor, lastDebriefLine } = await import('./debriefMemory.js');
    const last = deps.lastDebrief !== undefined ? deps.lastDebrief : await lastDebriefFor(full.routineId);
    if (last && last.sessionId !== full.id) {
      const { closedConcerns } = await import('./injuryLog.js');
      const line = lastDebriefLine(last, { closed: await closedConcerns(vaultPath) });
      if (line) facts.push(line);
    }
  } catch { /* cold compose — today's behaviour */ }
  return { facts, full };
}

export async function sessionDebrief(vaultPath, session) {
  if (process.env.NOVA_COACH_CADENCE === 'off') return null; // the kill-switch stays
  // composed REGARDLESS of Telegram: the reaction exists where the session
  // was logged (history's "Coach said") and is remembered for the next one;
  // Telegram remains the push mouth when configured
  const { facts, full } = await debriefFacts(vaultPath, session);
  const { startSessionDebrief } = await import('./claudeCode.js');
  // `via` (2 Nov 2026): who wrote it, this Mac or Claude (lib/textLane.js
  // laneVia), kept on the remembered debrief so the history can say so
  startSessionDebrief(vaultPath, { facts: facts.join('\n') }, (text, via = null) => {
    if (!text) return;
    import('./debriefMemory.js').then(({ rememberDebrief }) => rememberDebrief({ routineId: full.routineId, routineName: full.routineName, sessionId: full.id, date: full.date, text, via })).catch(() => {});
    send(`Coach — ${text}`, 'coach-debrief').catch(() => {});
  });
  return true;
}

// ---- PR celebration: fired from session completion, not the clock --------
export async function celebratePRs(vaultPath, session) {
  const { loadSessions } = await import('./workoutSessions.js');
  const { prsInSession } = await import('./trainingAnalytics.js');
  const sessions = await loadSessions(vaultPath, { limit: 60 });
  const full = sessions.find((s) => s.date === session.date && s.routineId === session.routineId) || session;
  const prs = prsInSession(sessions, full);
  if (!prs.length) return null;
  const lines = prs.slice(0, 3).map((p) => p.kind === 'weight'
    ? `${p.name}: ${p.value}kg × ${p.reps} — heaviest ever${p.previous ? ` (was ${p.previous}kg)` : ''}`
    : `${p.name}: e1RM ${p.value}kg${p.previous ? ` (was ${p.previous})` : ''}`);
  const msg = `Coach — PR${prs.length > 1 ? 's' : ''} today. ${lines.join(' · ')}. Earned, sir.`;
  await send(msg, 'coach-pr');
  return { prs, message: msg };
}

// ---- the scheduler -------------------------------------------------------
export function startCoachCadenceScheduler(vaultPath) {
  if (process.env.NOVA_COACH_CADENCE === 'off') return;
  const tick = async () => {
    const { beat, note } = await import('./heartbeat.js');
    beat('coach-cadence');
    // ARMED BUT MUTE is a state, not silence: without Telegram every window
    // below ticks and sends nothing, and Ops used to show a healthy beat.
    try {
      const { telegramConfigured } = await import('./telegram.js');
      await note('coach-cadence', telegramConfigured() ? null : 'armed, no channel — Telegram is not configured, so the morning card, PR pings and debriefs go nowhere');
    } catch { /* the note is optional */ }
    // cards a lane made outside this process (a by-hand run) are filed here,
    // in the process that owns the Inbox (lib/stagedCards.js); boot runs it too
    try {
      const { fileStagedCards } = await import('./stagedCards.js');
      const { filed } = await fileStagedCards();
      if (filed.length) console.log(`staged cards filed: ${filed.join(', ')}`);
    } catch (e) { console.log('staged cards failed:', e.message); }
    try {
      const h = new Date().getHours();
      // THE WEEKLY RANGES + PROGRAM CHECK (31 Oct 2026, his ask): ranges from
      // his research when a new note lands (else monthly), then the program
      // check weekly and whenever the ranges change. Code decides when; the
      // run is minutes of model time, so it is not awaited by the tick.
      if (h >= 7 && h < 21) {
        import('./coachProgramCheck.js').then(({ maybeRunCoachChecks }) => maybeRunCoachChecks(vaultPath))
          .then((out) => { if (out?.ranges?.status !== 'skipped' || out?.check?.status !== 'skipped') console.log(`coach checks: ranges ${out?.ranges?.status} (${out?.ranges?.why || ''}); program ${out?.check?.status} (${out?.check?.why || out?.check?.filed?.length || ''})`); })
          .catch((e) => console.log('coach checks failed:', e.message));
      }
      if (h >= 7 && h < 12) await morningReadiness(vaultPath);
      if (h >= 7 && h < 12) await raiseFuelFindings(vaultPath, { kept: true }); // weekly-cooldown inside
      // CHEF AND COACH CHECK IN on every tick too: he edits the vault by hand,
      // and midnight changes what kind of day it is, with no write to hear
      try {
        const { checkIn } = await import('./chefCoach.js');
        for (const r of await checkIn(vaultPath)) console.log(`chef and coach: ${r.from} (${r.kind}) "${r.said}" -> ${r.by}: "${r.answer}"`);
      } catch (e) { console.log('chef and coach failed:', e.message); }
      // the program review: catch a mis-filed lift, a muscle short for weeks,
      // a lift that has stopped paying — and nudge whatever he left unanswered
      if (h >= 7 && h < 12) {
        try {
          const { raiseProgramFindings } = await import('./coachProgramReview.js');
          const { raised, nudged } = await raiseProgramFindings(vaultPath);
          // A FINAL nudge earns a Telegram — by then it has sat unanswered
          // for over a week and the Inbox clearly is not reaching him.
          const finals = nudged.filter((n) => n.final);
          // an eased day does not chase him about the Inbox
          if (finals.length && !(await holdIfEased('coach-program-final'))) {
            const { sendTelegramText, telegramConfigured } = await import('./telegram.js');
            if (telegramConfigured()) {
              await sendTelegramText('Coach: a program change has been waiting on you for a week. It\'s in your Inbox — yes or no is fine.').catch(() => {});
            }
          }
          if (raised.length || nudged.length) console.log(`coach program review: ${raised.length} raised, ${nudged.length} nudged`);
        } catch (e) { console.log('coach program review failed:', e.message); }

        // PAIN IS ASKED ONCE (13 Nov 2026): a session's pain mention, or an
        // open entry nobody has confirmed lately, becomes one yes/no question
        try {
          const { raisePainChecks } = await import('./painCheck.js');
          const { raised } = await raisePainChecks(vaultPath);
          if (raised.length) console.log(`pain checks: ${raised.length} raised`);
        } catch (e) { console.log('pain checks failed:', e.message); }

        // THE WEEKLY AUDIT — once a week, the sweep itself gets a receipt.
        // Three detectors had never fired on his data and there was no way
        // to tell "checked and clean" from "quietly broken". Monday so the
        // week's decisions land before he trains it.
        try {
          const { auditedThisWeek, runWeeklyAudit } = await import('./coachProgramAudit.js');
          // Monday onward — auditedThisWeek keeps the cadence weekly.
          if (weeklyWindowOpen(new Date(), { day: 1 }) && !(await auditedThisWeek())) {
            const { audit } = await runWeeklyAudit(vaultPath);
            console.log(`coach weekly audit: ${audit.summary}`);
          }
        } catch (e) { console.log('coach weekly audit failed:', e.message); }

        // READ NEXT — the graph proposing what to read, weekly, one at a
        // time. Rides the same Monday window; raiseReadNext keeps itself to
        // a single open proposal so it can never become a reading list.
        try {
          // Monday onward; raiseReadNext keeps itself to one open proposal.
          if (weeklyWindowOpen(new Date(), { day: 1 })) {
            const { raiseReadNext } = await import('./readNext.js');
            const { raised, gaps } = await raiseReadNext(vaultPath);
            if (raised) console.log(`read-next: raised "${raised.meta?.concept}" (${gaps} gap(s) in the graph)`);
          }
        } catch (e) { console.log('read-next failed:', e.message); }
      }
      if (h >= 16 && h < 19) await missedSessionNudge(vaultPath); // early enough to still train
      await goalNudges(vaultPath); // the board's own hour gates are inside
    } catch (err) {
      console.error('coach cadence failed:', err.message);
    }
  };
  tick();
  setInterval(tick, 1800_000); // half-hourly: the windows above are short
}
