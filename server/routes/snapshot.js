import { Router } from 'express';
import { sendJson } from '../lib/compressJson.js';

// One round-trip for the whole sync pass. The client used to fire ~25
// requests per sync (every open, every 5 min, every SSE nudge) — over
// phone↔Tailscale that's real latency and battery. Duplicating every route's
// response-building here would be the "parallel rail" anti-pattern (shapes
// had already diverged on the first attempt), so the snapshot SELF-PROXIES:
// it calls this server's own endpoints over localhost — the exact same
// handlers, byte-identical shapes, zero drift — and bundles the results.
// Local HTTP is ~ms per call; the client's single Tailscale round-trip is
// where the win lives.
// exported so writeSlices.js's tags can be checked against the real slice
// names in a test — a typo'd tag would silently refresh nothing
export const SLICES = {
  notes: '/api/notes',
  library: '/api/library',
  journal: '/api/journal/entries?limit=30',
  healthInsight: '/api/health-insight',
  healthData: '/api/health-data', // server default 14 — ?days=7 truncated the weight window
  streaks: '/api/streaks',
  calendar: '/api/calendar/today',
  recipes: '/api/recipes',
  rotation: '/api/rotation',
  foodLog: '/api/food-log',
  nutritionMonth: '/api/nutrition-month',
  nutritionWeek: '/api/nutrition-week',
  trainOverview: '/api/train/overview',
  trainToday: '/api/train/today', // one day's changes, never the routine
  // the week planner and Today's card read these; before 8 Sep 2026 nothing
  // loaded them on arrival, so a make-up day marked on the server was invisible
  carryovers: '/api/workouts/carryovers',
  fuelCross: '/api/train/fuel-cross',
  earned: '/api/fuel/earned',
  batches: '/api/batches', // the pots he has cooked and what is left of each (mockup 148)
  cook: '/api/cook', // several dishes in one cook, while it is on
  onePlan: '/api/one-plan', // the plan Chef and Coach share (mockup 147): the card on Fuel and Train, and the sheet behind it
  // mockup 143: the last 30 logged days, slim, so Home sees a gap from the first sync; and a declared break
  foodDays: '/api/food-log/recent?days=30&slim=1',
  fuelBreak: '/api/fuel/break',
  shoppingList: '/api/shopping-list',
  stash: '/api/stash',
  beliefsHome: '/api/beliefs/home', // the Home card that asks about once a week whether what Nova believes is current
  projects: '/api/projects', // Projects phase 1: his projects and the linked three
  workoutExercises: '/api/workouts/exercises',
  workoutRoutines: '/api/workouts/routines',
  workoutGoals: '/api/workouts/goals',
  graph: '/api/graph',
  inbox: '/api/inbox?recent=14', // open records + 14 days of history; older on a tap
  dispatch: '/api/dispatch',
  compost: '/api/compost',
  commitments: '/api/commitments',
  instruments: '/api/instruments',
  todoist: '/api/todoist',
  todos: '/api/todos',
  guardian: '/api/guardian',
  tts: '/api/tts/status',
  money: '/api/money',
  profile: '/api/profile',
  learning: '/api/learning',
  dailyReview: '/api/daily-review',
  ops: '/api/ops',
  modelPrefs: '/api/model-prefs', // the model board rides the boot snapshot so the Code tab's list is never a hand copy
  opsStream: '/api/ops/stream',
  overnight: '/api/overnight',
  skills: '/api/skills',
  pulse: '/api/pulse',
  leader: '/api/leader',
  // today's technique rides the sync like the rest of the day's state. It is
  // a GET that RECORDS the day's pick on first read, which is deliberate:
  // whichever surface asks first settles what today's technique is, and the
  // spoken brief then agrees with Home instead of picking again.
  repertoire: '/api/repertoire/today',
  // what the day plan keeps listing and nothing closes (lib/planObserve.js)
  stuck: '/api/plan-today/stuck',
  // "take five" (lib/standby.js): { on, until, remainingMin, … } — a few
  // bytes; the app goes quiet on every device he has open
  standby: '/api/voice/standby',
  // THE ALERT LAYER (lib/alerts.js): tier now/next cards waiting for the
  // island, at most 10, each with its anatomy
  alerts: '/api/alerts',
  // NOVA'S OWN ACCORD, held on the phone (26 Dec 2026): the day's stance and
  // today's and tomorrow's planned hello, so the phone can say a planned
  // hello with no network. Served below, by ownAccordToday; null on any fault.
  ownAccord: '/api/own-accord/today',
};

const pad2 = (n) => String(n).padStart(2, '0');
const isoOfDay = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
// the last moment of a YYYY-MM-DD, local time: how long that day's planned hello stays sayable
const endOfISO = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).toISOString();
};

// Tomorrow's look, held on the phone so the dress goes up with no network
// (as tomorrow's hello does); null with his switch off or on any fault.
async function tomorrowDress(plan) {
  try {
    const { wornLook } = await import('../lib/dressDay.js');
    const { creditFor } = await import('../lib/dressSpec.js');
    const { getOwnTouches } = await import('../lib/ownTouches.js');
    const look = getOwnTouches().dress ? wornLook(plan) : null;
    return look ? { look, credit: creditFor(look), takenDown: false, date: plan.date } : null;
  } catch { return null; }
}

/** The ownAccord slice. Never throws: on any fault it is null, and the
 *  phone keeps the copy it holds. Read-only: no model, no calendar.
 *  → { date, stance: { eased, kind, label, pushedAnyway, askedEase, tail },
 *      hello: { id, first, back, said, validUntil } | null,
 *      tomorrow: { date, hello: { id, first, back, validUntil } | null, dress },
 *      keepsake: { id, state: 'countdown' | 'day' | 'after', date, title, meta, ... } | null,
 *      moment: { helloId, size: 'takeover' | 'line', variant, ... } | null,
 *      dress: { look, credit, takenDown, date } | null }
 *  keepsake and moment (mockup 150, lib/keepsake.js keepsakeView) are new in
 *  Phase 2: an older client ignores them, and a fault in them alone leaves
 *  them null without taking the hello with it. */
export async function ownAccordToday(now = new Date()) {
  try {
    const { addDaysISO } = await import('../lib/noticing.js');
    const { readAllowedPlan: readPlan } = await import('../lib/ownTouches.js');
    const { readStance } = await import('../lib/dayStance.js');
    const { getBriefState } = await import('../lib/briefState.js');
    const date = isoOfDay(now);
    const tomorrow = addDaysISO(date, 1);
    const [stance, plan, next, state] = await Promise.all([readStance(now), readPlan(date), readPlan(tomorrow), getBriefState()]);
    // a planned hello exists only on a day the Noticing judged worth a word
    const helloOf = (p, iso) => {
      if (!p || p.kind === 'ordinary' || !p.hello?.id) return null;
      const first = typeof p.hello.first === 'string' && p.hello.first.trim() ? p.hello.first.trim() : null;
      const back = typeof p.hello.back === 'string' && p.hello.back.trim() ? p.hello.back.trim() : null;
      if (!first && !back) return null;
      return { id: p.hello.id, first, back, validUntil: endOfISO(iso) };
    };
    const today = helloOf(plan, date);
    const said = state?.today === date && Array.isArray(state.hellosSaid) ? state.hellosSaid : [];
    let view = { keepsake: null, moment: null };
    try {
      const { viewFor } = await import('../lib/keepsake.js');
      view = await viewFor(now);
    } catch (e) { console.error(`own accord slice, the keepsake: ${e.message}`); }
    // THE DRESS (mockup 151, lib/dressDay.js): new in Phase 3, null on any
    // fault in it alone. The keepsake card for the dress's own day carries
    // its credit; there is no `label` in it, so an older client, which drew
    // its row only from a label, draws nothing.
    let dress = null;
    try {
      const { dressNow } = await import('../lib/dressDay.js');
      const d = await dressNow(now);
      if (d) {
        dress = { look: d.look, credit: d.credit, takenDown: d.takenDown, date: d.date };
        if (view.keepsake && view.keepsake.date === d.date) view = { ...view, keepsake: { ...view.keepsake, dress: { credit: d.credit, takenDown: d.takenDown, date: d.date } } };
      }
    } catch (e) { console.error(`own accord slice, the dress: ${e.message}`); }
    return {
      date,
      stance: {
        eased: stance?.eased === true,
        kind: typeof stance?.kind === 'string' ? stance.kind : 'ordinary',
        label: typeof stance?.label === 'string' ? stance.label : null,
        pushedAnyway: stance?.pushedAnyway === true,
        askedEase: stance?.askedEase === true,
        tail: !!stance?.tail,
      },
      hello: today ? { id: today.id, first: today.first, back: today.back, said, validUntil: today.validUntil } : null,
      tomorrow: { date: tomorrow, hello: helloOf(next, tomorrow), dress: await tomorrowDress(next) },
      keepsake: view.keepsake,
      moment: view.moment,
      dress,
    };
  } catch (e) {
    console.error(`own accord slice: ${e.message}`);
    return null;
  }
}

// sentinel for a slice that lost its time-budget race — a unique object, so
// it can never be confused with a real payload
const BUDGET_MISS = Symbol('budget-miss');

export function snapshotRouter({ port, token }) {
  const router = Router();

  // One tiny payload for home-screen widgets (Scriptable on iOS): the day at
  // a glance, nothing else. Same honesty rules — absent data is null, never
  // a made-up zero.
  router.get('/widget', async (req, res) => {
    const out = { at: new Date().toISOString() };
    const pad = (n) => String(n).padStart(2, '0');
    const today = (() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; })();
    try {
      const { loadRecentDays } = await import('../lib/healthData.js');
      const days = await loadRecentDays(3);
      const t = days.find((d) => d.date === today);
      const latest = [...days].reverse().find((d) => d.steps != null);
      out.steps = t?.steps ?? null;
      out.stepsDate = t?.steps != null ? today : (latest?.date ?? null);
      if (t?.steps == null && latest) out.steps = latest.steps;
    } catch { out.steps = null; }
    try {
      const { getToday } = await import('../lib/foodLog.js');
      const log = await getToday();
      const sum = (k) => Math.round((log.entries || []).reduce((s, e) => s + (e.macros?.[k] || 0), 0));
      out.protein = sum('p'); out.kcal = sum('kcal');
    } catch { out.protein = null; out.kcal = null; }
    try {
      const { listRecords } = await import('../lib/inboxStore.js');
      out.pending = (await listRecords()).filter((r) => r.status === 'pending').length;
    } catch { out.pending = null; }
    try {
      // today's leadership idea — a stored receipt, absent is null
      const { leadForWidget } = await import('../lib/leader.js');
      out.lead = await leadForWidget();
    } catch { out.lead = null; }
    try {
      // a widget must answer fast — a cold CalDAV fetch can take longer than
      // iOS will wait, so the calendar gets 5s or the slot is honestly null
      const { fetchEventsForRange } = await import('../lib/calendar.js');
      const nowHM = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
      const events = await Promise.race([
        fetchEventsForRange(1),
        new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
      const upcoming = (events || []).filter((e) => e.date === today && e.time && e.time >= nowHM);
      out.next = upcoming.length ? { time: upcoming[0].time, label: String(upcoming[0].label || '').slice(0, 40) } : null;
    } catch { out.next = null; }
    try {
      const { getPlanTodayStatus } = await import('../lib/planToday.js');
      const plan = await getPlanTodayStatus();
      out.top3 = (plan.today?.priorities || []).map((p) => String(p.do || '').slice(0, 60));
      out.planStatus = plan.today?.status || null;
    } catch { out.top3 = []; }
    res.json(out);
  });

  // the ownAccord slice (above): always 200, a body of null on any fault
  router.get('/own-accord/today', async (req, res) => {
    res.json(await ownAccordToday(new Date()));
  });

  // The native iPhone widgets' day (lib/widgetToday.js): goals, food,
  // steps and HRV only, so it answers in milliseconds with no calendar wait.
  router.get('/widget/today', async (req, res) => {
    try {
      const { buildWidgetToday } = await import('../lib/widgetToday.js');
      res.json(await buildWidgetToday(process.env.VAULT_PATH));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Per-slice time budget. The whole snapshot used to wait for its slowest
  // slice — measured on the live log: p50 ~5s, p90 ~10s, all of it one
  // slice (a cold CalDAV calendar; every other slice answers in <75ms).
  // The calendar is now stale-while-revalidate so it's rarely slow, but the
  // budget makes the contract structural: a slice that can't answer in time
  // is reported in `errors` and simply absent — the client keeps its cached
  // copy (applySnapshot skips missing keys) and fetches the straggler
  // individually. The slow fetch itself is NOT aborted: it keeps running
  // here and warms the server cache for that follow-up.
  const SLICE_BUDGET_MS = 6000;
  router.get('/snapshot', async (req, res) => {
    const base = `http://127.0.0.1:${port}`;
    const headers = { Authorization: `Bearer ${token}` };
    const slices = {};
    const errors = {};
    // ?only=foodLog,fuelCross — a targeted resync after a tagged write nudge
    // (see lib/writeSlices.js). Unknown names are dropped rather than 400'd:
    // an older client asking for a slice this build no longer has should get
    // the slices it CAN have, not a failed sync. An `only` that names nothing
    // real falls back to the full set — never an empty response.
    const wanted = String(req.query.only || '').split(',').map((s) => s.trim()).filter((s) => s in SLICES);
    const chosen = wanted.length ? wanted.map((k) => [k, SLICES[k]]) : Object.entries(SLICES);
    // WHERE THE SYNCING DEVICE IS (src/where.js): only the alerts slice reads
    // it, and only a place from the closed set is passed on
    const { PLACES } = await import('../lib/register.js');
    const place = PLACES.includes(req.query.place) ? req.query.place : null;
    const pathFor = (key, p) => (key === 'alerts' && place ? `${p}?place=${place}` : p);
    await Promise.all(chosen.map(async ([key, path]) => {
      try {
        const work = (async () => {
          const r = await fetch(base + pathFor(key, path), { headers, signal: AbortSignal.timeout(15_000) });
          if (!r.ok) throw new Error(`${r.status}`);
          return r.json();
        })();
        work.catch(() => {}); // it may lose the race — never an unhandled rejection
        const result = await Promise.race([
          work,
          new Promise((resolve) => setTimeout(() => resolve(BUDGET_MISS), SLICE_BUDGET_MS)),
        ]);
        if (result === BUDGET_MISS) errors[key] = 'budget';
        else slices[key] = result;
      } catch (e) {
        errors[key] = e.message;
      }
    }));
    await sendJson(req, res, { slices, errors });
  });

  return router;
}
