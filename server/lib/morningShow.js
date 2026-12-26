// The Morning Show / Evening Debrief — Phase 2 of MORNING-SHOW-PLAN.md.
//
// The reel's lesson: the "snap" is prepared work played back — each spoken
// beat backed by visual evidence, ending in ONE staged approval. This
// composer is CODE assembling receipts (health files, calendar, inbox
// records, the panel builders); nothing here invents, and a source that is
// missing or failing simply loses its beat — honest silence over filler.
// The client plays the steps through the sentence-TTS FIFO, revealing each
// beat's text and pane as its audio starts.
//
// Every say-line rides the persona register (unflappable, exact, dry);
// rotation over randomness, same as the ack lines.

import { metricCard, listCard } from './spokenCards.js';
import { mondayOf as mondayOfLocal } from './cadence.js';
import { findingCard, auditCard, proteinWeekCard } from './findingCards.js';
import { freshInjuries } from './painCheck.js';
import { datedLabel } from './freshness.js';
import { isAllDay, cleanLabel } from './daySense.js';
import { readStance } from './dayStance.js';
import { speakableProgramCards } from './evidenceAge.js';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Monday of the week `d` falls in — matches coachProgramAudit's weekOf key
// so "is this audit from this week" is one comparison, not a date range.

let rot = 0;
const pick = (arr) => arr[rot++ % arr.length];

function hoursMinutes(min) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (h === 0) return `${m} minutes`;
  return m ? `${h} hours ${m} minutes` : `${h} hours`;
}

// Has this "HH:MM" already gone by, on the day `now` falls in? Unparseable
// times are treated as still ahead — announcing something as missed when it
// might not be is the more expensive mistake.
function isPast(t, now) {
  const [H, M] = String(t || '').split(':').map(Number);
  if (Number.isNaN(H)) return false;
  return (H * 60 + (M || 0)) < (now.getHours() * 60 + now.getMinutes());
}

function speakTime(t) {
  // "17:30" → "5:30 pm" — Kokoro reads 12-hour clock more naturally
  const [H, M] = String(t || '').split(':').map(Number);
  if (Number.isNaN(H)) return t;
  const h12 = ((H + 11) % 12) + 1;
  return `${h12}:${pad(M || 0)} ${H < 12 ? 'am' : 'pm'}`;
}

// Kinds an agent produced (show-worthy work) vs housekeeping the brief
// should count but not headline. Keep in step with the inbox seed kinds.
const PRODUCE_KINDS = ['research', 'watch-note', 'forge-job', 'pattern', 'studio', 'brain-week', 'distill', 'study', 'video', 'fuel-cross'];

// emoji and symbols never reach the voice engine — G2P mangles them
const despeak = (s) => String(s).replace(/[\p{Extended_Pictographic}️]/gu, '').replace(/\s+/g, ' ').trim();

// SPOKEN DATES. He reported Nova reading "14 Aug" literally — as two tokens,
// not as a date. Calendars and note titles write dates in shorthand; a person
// says "the fourteenth of August". Applied to every spoken line at the end of
// the build, so it catches labels, titles and composed copy alike.
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_BY_PREFIX = {
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
  jul: 'July', aug: 'August', sep: 'September', sept: 'September', oct: 'October',
  nov: 'November', dec: 'December',
};
const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh',
  'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth',
  'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty-first',
  'twenty-second', 'twenty-third', 'twenty-fourth', 'twenty-fifth', 'twenty-sixth',
  'twenty-seventh', 'twenty-eighth', 'twenty-ninth', 'thirtieth', 'thirty-first'];
// A bare number after a month name is far more often a measurement than a day
// ("Aug 12 reps"), so anything carrying a unit is left alone.
const UNIT_AHEAD = '(?!\\s*(?:kg|kgs|lb|lbs|g|mg|ml|l|reps?|sets?|min|mins|minutes?|hours?|hrs?|kcal|cal|%|km|mi|m\\b))';
function speakDates(s) {
  let out = String(s);
  // 2026-08-14 → the fourteenth of August
  out = out.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, _y, mo, d) => {
    const name = MONTH_NAMES[Number(mo) - 1];
    const day = Number(d);
    return name && day >= 1 && day <= 31 ? `the ${ORDINALS[day]} of ${name}` : m;
  });
  // 14 Aug / 14th August → the fourteenth of August
  out = out.replace(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|sept|sep|aug|oct|nov|dec)[a-z]*\.?/gi,
    (m, d, mon) => {
      const name = MONTH_BY_PREFIX[mon.toLowerCase()];
      const day = Number(d);
      return name && day >= 1 && day <= 31 ? `the ${ORDINALS[day]} of ${name}` : m;
    });
  // Aug 14 / August 14th → the fourteenth of August
  out = out.replace(new RegExp(`\\b(jan|feb|mar|apr|may|jun|jul|sept|sep|aug|oct|nov|dec)[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b${UNIT_AHEAD}`, 'gi'),
    (m, mon, d) => {
      const name = MONTH_BY_PREFIX[mon.toLowerCase()];
      const day = Number(d);
      return name && day >= 1 && day <= 31 ? `the ${ORDINALS[day]} of ${name}` : m;
    });
  return out;
}

const recordLabel = (r) =>
  despeak(r.title || r.question || r.text || r.kind || 'a draft').slice(0, 90);

// THE BRIEF SAYS THE DAY'S HELLO (26 Dec 2026). On his Mac the morning brief
// opens the day and the doorman stands down, so on a day the Noticing judged
// worth a word the checked hello (lib/noticing.js) would never be heard
// there. The morning show says it in place of the plain "Today is …"
// sentence, while its first version is still unsaid.
// → { id, text, kind, evidence } | null. Never throws.
export async function plannedHelloFor(now = new Date()) {
  try {
    const { readAllowedPlan: readPlan } = await import('./ownTouches.js');
    const { getBriefState } = await import('./briefState.js');
    const plan = await readPlan(localDate(now));
    const text = typeof plan?.hello?.first === 'string' ? plan.hello.first.trim() : '';
    if (!plan || plan.kind === 'ordinary' || !plan.hello?.id || !text) return null;
    const said = (await getBriefState()).hellosSaid || [];
    if (said.includes('first')) return null;
    return { id: `${plan.hello.id}:first`, text, kind: plan.kind, evidence: Array.isArray(plan.evidence) ? plan.evidence : [] };
  } catch { return null; }
}

// The hello the latest morning show carried, so its landing can be recorded
// when the client reports the brief delivered (routes/voice.js). In memory:
// a show composed before a restart is composed again before it is heard.
let shownHello = null;
/** → { date, id, kind, evidence } | null, for that local date only. */
export function showHello(dateISO) { return shownHello && shownHello.date === dateISO ? { ...shownHello } : null; }
/** For tests. */
export function _setShownHello(h) { shownHello = h ? { ...h } : null; }

const defaultDeps = {
  // the day's stance (lib/dayStance.js); injectable so a test can drive the day
  stance: async (now) => readStance(now),
  // the day's planned hello, while unsaid; injectable for the same reason
  plannedHello: (now) => plannedHelloFor(now),
  recentDays: async () => (await import('./healthData.js')).loadRecentDays(3),
  // his 21-Aug brief: the morning show must also carry what the calendar
  // holds that is UNUSUAL, what his body is flagging, and an actual question
  historyDays: async () => (await import('./healthData.js')).loadRecentDays(21),
  // ONE CalDAV round trip for the whole fortnight. The first cut of this
  // looped fetchEventsForDay over 14 days — fourteen ~10s round trips, which
  // pushed /api/show past the client's abort and the brief silently never
  // arrived. fetchEventsForRange collects the window in a single request
  // (and shares the same 90s cache the rest of the day's reads use).
  eventsForRange: async (days = 14) => {
    const { fetchEventsForRange } = await import('./calendar.js');
    const from = new Date(Date.now() - days * 86_400_000);
    return fetchEventsForRange(days, from);
  },
  injuries: async (vaultPath) => (await import('./injuryLog.js')).listInjuries(vaultPath),
  programOpen: async () => {
    const { listRecords } = await import('./inboxStore.js');
    return (await listRecords())
      .filter((r) => r.kind === 'coach-program' && r.status === 'pending')
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  },
  lastSessions: async (vaultPath) => (await import('./workoutSessions.js')).loadSessions(vaultPath, { limit: 4 }),
  foodToday: async () => (await import('./foodLog.js')).getToday(),
  records: async () => (await import('./inboxStore.js')).listRecords(),
  eventsForDay: async (date) => (await import('./calendar.js')).fetchEventsForDay(date),
  latestAudit: async () => (await import('./coachProgramAudit.js')).readAuditLog().then((a) => a[0] || null),
  libraryResurface: async (vaultPath, now) => {
    const { Vault } = await import('./vault.js');
    const { buildLibrary } = await import('./library.js');
    const { briefResurfaceLine } = await import('./librarySpacing.js');
    const items = await buildLibrary(vaultPath, new Vault(vaultPath));
    return items.length ? briefResurfaceLine(items, now) : null;
  },
  todayTechnique: async (vaultPath, now) => {
    // null while the daily pick is off (his call, 7 Dec), so the beat is skipped
    const { todayTechnique } = await import('./repertoire.js');
    const { localDateISO } = await import('./localDate.js');
    return todayTechnique(vaultPath, localDateISO(now));
  },
  panel: async (vaultPath, directive) => (await import('./panels.js')).buildPanel(vaultPath, directive),
  instruments: async (vaultPath, now) => (await import('./instruments.js')).buildInstruments(vaultPath, { now }),
};

// Is this event a departure from his ordinary week? Deterministic: a label
// he has not seen in the trailing fortnight is unusual, and unusual is the
// only kind of calendar entry worth spending a spoken line on.
export function unusualEvents(todays, history) {
  const seen = new Set((history || []).map((e) => normLabel(e.label)));
  return (todays || []).filter((e) => {
    const n = normLabel(e.label);
    return n.length > 2 && !seen.has(n);
  });
}
const normLabel = (l) => despeak(l).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

// The one calendar entry worth a warm, specific word rather than just a
// listing — his ask (24 Aug): notice something like a movie marathon or a
// day off and say something about it, the way a person would, not read it
// back as an entry. Deterministic keyword match, same shape as the Inbox's
// own TASK_HINTS classifier (valsInbox.js) — never a model guessing at what
// counts as worth a remark. Returns the first match, or null.
const LEISURE_HINTS = ['movie', 'film', 'cinema', 'marathon', 'concert', 'gig', 'theatre', 'theater', 'show', 'game night', 'date night', 'party', 'festival', 'holiday', 'vacation', 'day off', 'spa', 'massage', 'brunch'];
// Word-boundary, not plain substring: a couple of these hints ("spa", "gig")
// are short enough to hide inside an ordinary word ("space planning" has no
// business becoming "enjoy your spa day, sir") — a wrong guess here is a
// visibly odd line in his mouth, not just a silently skipped nudge.
const LEISURE_RE = LEISURE_HINTS.map((h) => new RegExp(`\\b${h}\\b`));
export function leisureEventToday(events) {
  return (events || []).find((e) => {
    const lower = normLabel(e.label);
    return LEISURE_RE.some((re) => re.test(lower));
  }) || null;
}

// One sentence naming the day, from the stance's kind and label. '' when the
// day is ordinary or has no label to say (never a guess).
export function daySentence(stance) {
  if (!stance || !stance.kind || stance.kind === 'ordinary') return '';
  // a weekday that stands in for a weekend holiday is labelled "Boxing Day
  // holiday (Monday in place of Saturday)": said aloud, it is "the Boxing Day
  // holiday", and the bracket is left to the screen
  let label = despeak(cleanLabel(stance.label)).replace(/\s*\([^)]*\)\s*$/, '').replace(/[.!?]+$/, '');
  if (!label) return '';
  if (/\bholiday$/i.test(label) && !/^the\b/i.test(label)) label = `the ${label}`;
  if (stance.kind === 'a-win') return `${label[0].toUpperCase()}${label.slice(1)}.`;
  if (['celebration', 'his-own-day', 'a-hard-day'].includes(stance.kind)) return `Today is ${label}.`;
  return '';
}

// `now` is injectable so the clock-aware beats can be tested at a fixed hour
// rather than against whatever time the suite happens to run at. Production
// never passes it.
export async function composeShow(vaultPath, { variant = 'morning', now: nowIn } = {}, deps = defaultDeps) {
  const steps = [];
  const now = nowIn ? new Date(nowIn) : new Date();
  const today = localDate(now);
  const yesterday = localDate(new Date(now.getTime() - 86_400_000));
  const evening = variant === 'evening';

  // Kicked off FIRST and awaited last: the fortnight of calendar history is
  // a CalDAV round trip, and awaiting it inline made /api/show take 16s —
  // long enough that the client aborted the brief entirely. Started here, it
  // runs underneath every other read instead of after them.
  const historyP = (!evening && deps.eventsForRange) ? deps.eventsForRange(14).catch(() => null) : null;

  // one build, five attachments — the console and the brief must never be
  // able to disagree about his heart rate
  const inst = deps.instruments ? await deps.instruments(vaultPath, now).catch(() => null) : null;
  const gauge = (key) => (inst?.[key]?.ok ? { kind: 'instrument', instrument: key, data: inst[key] } : null);

  const days = await deps.recentDays().catch(() => []);
  const dToday = days.find((x) => x.date === today);
  const dYest = days.find((x) => x.date === yesterday);

  // — opening: greeting + the body's headline —
  {
    const open = evening ? pick(['Good evening, sir.', 'Evening, sir.']) : pick(['Good morning, sir.', 'Morning, sir.']);
    const bits = [];
    const sleepMin = (evening ? dToday : dToday || dYest)?.sleepAsleepMinutes;
    if (!evening && sleepMin) bits.push(`You slept ${hoursMinutes(sleepMin)}`);
    const hrv = [...days].reverse().find((x) => x.hrv != null);
    if (hrv) bits.push(`${bits.length ? 'and ' : ''}HRV is ${Math.round(hrv.hrv)}`);
    steps.push({ say: bits.length ? `${open} ${bits.join(', ')}.` : open });
    // The glass keeps up with the voice. This line is about his body, so the
    // vitals instrument belongs to it whenever HRV is what was spoken —
    // gating it behind sleep meant a night Nova never received took the
    // heart off the glass along with it.
    const hrs = sleepMin ? sleepMin / 60 : null;
    const sleepCard = (!evening && hrs != null) ? metricCard({
      label: 'Slept', value: hrs.toFixed(1), unit: 'h', caption: 'LAST NIGHT',
      foot: hrv ? `HRV ${Math.round(hrv.hrv)} ms · ${hrv.date}` : 'HRV not recorded',
      tone: hrs < 6 ? 'warn' : hrs >= 7 ? 'good' : 'cy',
    }) : null;
    const card = (hrv && gauge('vitals')) || sleepCard;
    if (card) steps[steps.length - 1].card = card;
  }

  // — the day, named —
  // On a special day the show says what day it is, in one sentence built by
  // code from the stance's own label, and stops there: no wish, no cheer. With
  // no label, or an ordinary day, nothing is said. A stance that cannot be
  // read changes nothing.
  let stance = null;
  try { stance = deps.stance ? await deps.stance(now) : null; } catch { stance = null; }
  const eased = stance?.eased === true;
  {
    // the day's own hello when the Noticing wrote one and it is still unsaid
    // (morning only); otherwise the plain sentence
    let planned = null;
    if (!evening) { try { planned = deps.plannedHello ? await deps.plannedHello(now) : null; } catch { planned = null; } }
    const sentence = planned?.text || daySentence(stance);
    if (sentence) steps.push({ say: sentence });
    if (!evening) shownHello = planned?.text ? { date: today, id: planned.id, kind: planned.kind, evidence: planned.evidence || [] } : null;
  }

  // — movement —
  {
    const d = evening ? dToday : dYest;
    if (d?.steps != null) {
      steps.push({
        say: evening ? `${d.steps.toLocaleString()} steps today.` : `${d.steps.toLocaleString()} steps yesterday.`,
        card: gauge('week') || metricCard({ label: 'Steps', value: d.steps.toLocaleString(), caption: evening ? 'TODAY' : 'YESTERDAY', foot: d.date }),
      });
    }
  }

  // — fuel —
  //
  // The morning used to skip this entirely, on the reasoning that nothing is
  // logged yet so there is nothing to say. The instrument changes that: what
  // the rotation PLANS against his floor, with none of it down, is exactly
  // the thing worth a picture at eight in the morning. The evening keeps its
  // own beat, which reads the log rather than the plan.
  if (evening) {
    const log = await deps.foodToday().catch(() => null);
    const entries = log?.entries || [];
    if (entries.length) {
      const p = Math.round(entries.reduce((s, e) => s + (e.macros?.p || 0), 0));
      const kcal = Math.round(entries.reduce((s, e) => s + (e.macros?.kcal || 0), 0));
      const panel = await deps.panel(vaultPath, { panel: 'nutrition-week' }).catch(() => null);
      steps.push({
        say: `${p} grams of protein and ${kcal.toLocaleString()} calories logged.`,
        // the week against his floor, day by day — the sentence says today,
        // the picture says whether today is typical
        card: gauge('fuel') || proteinWeekCard(panel?.data) || metricCard({ label: 'Protein today', value: p, unit: 'g', caption: `${kcal.toLocaleString()} KCAL LOGGED`, tone: 'cy' }),
        ...(panel ? { panel } : {}),
      });
    }
  } else if (inst?.fuel?.ok && inst.fuel.planned > 0) {
    // NOTHING LOGGED IS NOT NOTHING TO SAY. The plan is the news: what the
    // rotation intends, against his floor, and the honest fact that none of
    // it is down yet. Morning only — at night an empty log is a finished
    // day, and the evening beat above has its own reckoning for that.
    const { planned, floor, eaten } = inst.fuel;
    steps.push({
      say: floor
        ? `The rotation plans ${planned} grams of protein against your ${floor} gram floor.${eaten > 0 ? ` ${eaten} already down.` : (eased ? '' : ' Nothing marked eaten yet.')}`
        : `The rotation plans ${planned} grams of protein today.${eaten > 0 ? ` ${eaten} already down.` : (eased ? '' : ' Nothing marked eaten yet.')}`,
      card: gauge('fuel') || metricCard({
        label: 'Protein planned', value: String(planned), unit: 'g',
        caption: eaten > 0 ? `${eaten} G DOWN` : (eased ? 'PLANNED' : 'NOTHING EATEN YET'),
        foot: floor ? `against a ${floor} g floor` : null, tone: 'warn',
      }),
    });
  }

  // — the session, and the body it works —
  if (!evening && inst?.body?.ok) {
    const b = inst.body;
    const bits = [`${b.session} today — ${b.exercises} exercise${b.exercises === 1 ? '' : 's'}`];
    if (b.carryovers.length) {
      bits.push(`${b.carryovers.length} carry-over${b.carryovers.length === 1 ? '' : 's'} still waiting`);
    }
    if (b.streak >= 2) bits.push(`${b.streak} sessions in a row behind you`);
    steps.push({
      say: `${bits.join(', and ')}.`,
      // the figure, with the muscles this session actually works lit — the
      // sentence names the routine, the picture says what it costs
      card: gauge('body') || listCard({
        label: 'TODAY’S SESSION',
        items: [{ name: b.session, note: `${b.exercises} exercises` }],
      }),
    });
  }

  // — the day's (or tomorrow's) shape —
  {
    const target = evening ? new Date(now.getTime() + 86_400_000) : now;
    const events = await deps.eventsForDay(target).catch(() => null);
    if (events) {
      const word = evening ? 'Tomorrow' : 'Today';
      if (!events.length) steps.push({ say: `${word} is clear on the calendar.` });
      else {
        // "Birthday at 12:00 am" is how a calendar talks, not a person:
        // all-day entries get named plainly, and "starting with" means the
        // first TIMED thing he actually has to be somewhere for.
        const allDay = events.filter((e) => isAllDay(e));
        const timed = events.filter((e) => !isAllDay(e));
        // THE CLOCK IS PART OF THE CONTEXT. This used to announce timed[0] —
        // the day's FIRST entry — as what the day starts with, no matter what
        // time it was. He opened the brief at 9am and was told his day starts
        // with a 7:30 workout, then asked what he wanted before it. Both
        // wrong, and wrong in a way that makes Nova look like it isn't there
        // with him. Only "today" has a now to be past: tomorrow's list is all
        // ahead of him by definition.
        const ahead = evening ? timed : timed.filter((e) => !isPast(e.time, now));
        const gone = evening ? [] : timed.filter((e) => isPast(e.time, now));
        const parts = [];
        if (allDay.length) parts.push(allDay.length === 1 ? `it's ${despeak(allDay[0].label)}` : `${allDay.length} all-day notes, first ${despeak(allDay[0].label)}`);
        if (ahead.length) {
          // "left" only makes sense about a day already under way — tomorrow
          // has nothing left, it has everything.
          const count = ahead.length === 1 ? 'one timed thing' : `${ahead.length} timed things`;
          parts.push(evening
            ? `${count}, first is ${despeak(ahead[0].label)} at ${speakTime(ahead[0].time)}`
            : `${count}${gone.length ? ' left' : ''}, next is ${despeak(ahead[0].label)} at ${speakTime(ahead[0].time)}`);
        } else if (gone.length) {
          // Say the true thing: the calendar is behind him. Naming what has
          // passed is also the honest opening for "did that actually happen?"
          parts.push(gone.length === 1
            ? `your only timed thing, ${despeak(gone[0].label)} at ${speakTime(gone[0].time)}, is already behind you`
            : `all ${gone.length} timed things are already behind you, the last being ${despeak(gone[gone.length - 1].label)} at ${speakTime(gone[gone.length - 1].time)}`);
        }
        if (!parts.length) parts.push('nothing timed left on the calendar');
        steps.push({
          say: `${word}: ${parts.join('; ')}.`,
          card: (!evening && gauge('day')) || listCard({
            label: `${word} · ${events.length} ON THE CALENDAR`,
            items: events.slice(0, 5).map((e) => ({
              name: despeak(e.label),
              note: isAllDay(e) ? 'all day'
                : `${speakTime(e.time)}${!evening && isPast(e.time, now) ? ' · passed' : ''}`,
            })),
          }),
        });
      }

      // — the one thing on today that ISN'T his usual week —
      // His ask: name what's unique and important, and what to remember for
      // it. Deterministic: a label absent from the trailing fortnight.
      if (events.length && !evening && historyP) {
        // bounded: a slow calendar loses this beat rather than the brief
        const history = await Promise.race([
          historyP,
          new Promise((res) => setTimeout(() => res(null), 4000)),
        ]);
        // a failed history read must not turn every ordinary event into news
        const odd = history ? unusualEvents(events, history) : [];
        if (odd.length) {
          // Prefer one he can still act on. "Worth deciding now what you need
          // for it" is nonsense about something that finished two hours ago.
          const e = odd.find((x) => isAllDay(x) || !isPast(x.time, now)) || odd[0];
          const done = !isAllDay(e) && isPast(e.time, now);
          steps.push({
            say: done
              ? `One thing stood out today: ${despeak(e.label)} at ${speakTime(e.time)} isn't part of your usual week. It's already passed — worth a note on how it went.`
              : `One thing stands out: ${despeak(e.label)}${e.time && !isAllDay(e) ? ` at ${speakTime(e.time)}` : ''} isn't part of your usual week.${eased ? '' : ' Worth deciding now what you need for it.'}`,
            card: listCard({
              label: 'NOT YOUR USUAL WEEK',
              items: odd.slice(0, 3).map((x) => ({ name: despeak(x.label), note: isAllDay(x) ? 'all day' : speakTime(x.time), tone: 'gold' })),
              foot: 'nothing like it in the last 14 days',
            }),
          });
        }
      }

      // — a leisure/rest event gets a word, not just a listing —
      if (!evening) {
        const leisure = leisureEventToday(events);
        if (leisure) {
          const label = despeak(leisure.label);
          steps.push({ say: pick([
            `Enjoy your ${label.toLowerCase()} today, sir — good excuse to rest and recharge.`,
            `${label} on the calendar today. Take it, sir — you've earned the downtime.`,
            `Worth noting: ${label.toLowerCase()} today. Make the most of it.`,
          ]) });
        }
      }
    }
  }

  // — WHAT HIS BODY IS FLAGGING, and the question that follows from it —
  // His ask: health metrics or concerns to keep in mind, and to be ASKED
  // about pain when the data suggests there might be some. The question is
  // only ever raised by evidence — a logged pain note, an open injury, or
  // an RPE-10 grind — never as a daily formality.
  if (!evening) {
    const concerns = [];
    let painPrompt = null;
    try {
      // the log keeps resolved entries as history, and listInjuries returns
      // them too: an area he closed must not be the morning's concern.
      // OLD DATA IS NOT TODAY'S NEWS (13 Nov 2026): an open entry is spoken
      // only while it is fresh (started in the last two weeks, or he said
      // "not yet" to a pain check lately), and it says since when. An older
      // one is asked about once, as a pain check, never read out daily.
      const logged = (deps.injuries ? await deps.injuries(vaultPath) : []) || [];
      const recs = (deps.records ? await deps.records().catch(() => []) : []) || [];
      const open = freshInjuries(logged, recs, now);
      for (const inj of open.slice(0, 2)) {
        const since = datedLabel(inj.startedAt, now, { on: false });
        concerns.push({ name: despeak(inj.area), note: `${inj.severity || 'open'}${since ? ` · since ${since}` : ''}`, tone: 'warn' });
      }
      if (open.length) painPrompt = despeak(open[0].area);
    } catch { /* absent section */ }
    // Pain logged in a session is no longer read out here every morning (13
    // Nov 2026): it is asked ONCE, as a pain check on the brief's yes/no
    // close (lib/painCheck.js), and nowhere else.
    // RHR drifting well above his own baseline is worth a sentence
    const rhrDays = days.filter((x) => x.restingHr != null);
    if (rhrDays.length >= 2) {
      const latest = rhrDays[rhrDays.length - 1];
      const base = Math.round(rhrDays.slice(0, -1).reduce((a, b) => a + b.restingHr, 0) / Math.max(1, rhrDays.length - 1));
      if (latest.restingHr - base >= 7) {
        concerns.push({ name: 'Resting heart rate', note: `${Math.round(latest.restingHr)} vs ${base} bpm`, tone: 'warn' });
      }
    }
    if (concerns.length) {
      steps.push({
        say: painPrompt
          ? `Keep an eye on one thing: ${concerns[0].name.toLowerCase()} is flagged. How is it feeling this morning?`
          : `One thing to keep in mind: ${concerns[0].name.toLowerCase()} — ${concerns[0].note}.`,
        card: listCard({ label: 'WORTH KEEPING IN MIND', items: concerns, foot: 'from your own logs' }),
        ...(painPrompt ? { asks: true } : {}),
      });
    }
  }

  // — THE COACH'S OPEN ASK. His 21-Aug ask: a proposed program change
  //   should reach him in the morning brief, not only the Inbox. One at a
  //   time, the newest evidence first, and it says how long it has waited.
  if (!evening && !eased && deps.programOpen) {
    try {
      // only a card whose evidence is fresh, newest evidence first (13 Nov
      // 2026): weeks-old gym numbers are not this morning's news
      const open = speakableProgramCards((await deps.programOpen()) || [], { now });
      if (open.length) {
        const top = open[0];
        const waited = Math.floor((now - new Date(top.createdAt || now)) / 86_400_000);
        steps.push({
          say: `${top.nudges ? 'Still waiting on you' : 'One from me'}, sir: ${despeak(String(top.text || '').replace(/^Coach:\s*/, ''))}`,
          // The finding's OWN numbers, drawn. "Upper Body lists 9 but you
          // finish 4.4" is a gap, and a gap is a picture — reading it aloud
          // is the one format he cannot act on or remember.
          card: findingCard(top.finding) || listCard({
            label: top.nudges ? `COACH · ASKED ${top.nudges + 1}×` : 'COACH · A CHANGE WORTH MAKING',
            items: [{ name: despeak(String(top.text || '').replace(/^Coach:\s*/, '')).slice(0, 46), note: waited > 0 ? `${waited}d open` : 'new', tone: top.nudges ? 'warn' : 'gold' }],
            foot: 'yes or no in your Inbox — or argue it with Coach',
          }),
          asks: true,
        });
      }
    } catch { /* absent section */ }
  }

  // — the weekly program audit —
  // Not a finding: a RECEIPT. He asked for the program checks to be audited
  // across the week and to hear about it, and the reassuring half of that is
  // "I looked at eight things and six are clean" — which is exactly the part
  // a findings-only brief never says. Spoken once, the morning it lands.
  if (!evening && deps.latestAudit) {
    try {
      const audit = await deps.latestAudit();
      if (audit && audit.weekOf === localDate(mondayOfLocal(now))) {
        const fired = (audit.checks || []).filter((c) => c.status === 'fired').length;
        const clear = (audit.checks || []).filter((c) => c.status === 'clear').length;
        const notYet = (audit.checks || []).filter((c) => c.status === 'not-yet').length;
        const couldntLook = (audit.checks || []).filter((c) => c.status === 'couldnt-look').length;
        steps.push({
          say: despeak(audit.summary),
          card: auditCard(audit) || listCard({
            label: `PROGRAM AUDIT · WEEK OF ${audit.weekOf}`,
            items: (audit.checks || []).slice(0, 5).map((c) => ({
              name: c.label,
              note: c.status === 'fired' ? 'needs a decision' : c.status === 'clear' ? 'clean' : c.status === 'couldnt-look' ? "couldn't look" : 'not yet answerable',
              tone: c.status === 'fired' || c.status === 'couldnt-look' ? 'gold' : undefined,
            })),
            foot: `${fired} to decide · ${clear} clean · ${notYet} pending more history${couldntLook ? ` · ${couldntLook} couldn't be checked` : ''}`,
          }),
        });
      }
    } catch { /* absent section */ }
  }

  // — an idea from his library, occasionally —
  // Librarian Phase 3's brief hook. Rate-limited hard (once every few days)
  // because the way a resurfacing beat turns preachy is by arriving every
  // morning; it declines rather than reaching when nothing is genuinely due.
  if (!evening && deps.libraryResurface) {
    try {
      const res = await deps.libraryResurface(vaultPath, now);
      if (res?.line) {
        steps.push({
          say: despeak(res.line),
          card: listCard({
            label: res.reason === 'reconnected' ? 'FROM YOUR LIBRARY · NEWLY CONNECTED' : 'FROM YOUR LIBRARY',
            items: (res.item.concepts || []).slice(0, 4).map((c) => ({ name: c })),
            foot: res.item.provenance === 'researched' ? 'researched, not read' : undefined,
          }),
        });
      }
    } catch { /* absent section */ }
  }

  // — today's technique —
  // His ask, 15 Sep: one technique a day he can develop and use. Unlike the
  // library beat above this is NOT rate-limited — a daily curriculum that
  // skips days is not a daily curriculum — but it does stand down once he has
  // already answered today's card, so the brief never teaches him something he
  // has just told Nova he practised.
  //
  // It reads techniqueForDay, which is the same pure pick Home reads. Whichever
  // surface asks first records the day; both then say the same name.
  if (!evening && deps.todayTechnique) {
    try {
      const pick = await deps.todayTechnique(vaultPath, now);
      const { spokenTechniqueLine } = await import('./repertoire.js');
      // listCard hard-slices a row at 46 characters, which put
      // "Vocal & Nonverbal Certainty (Confidence Heuris" on the glass. The
      // shared helper is not ours to change for every lane, so the rows are
      // clipped on a word boundary BEFORE they reach it — at 46, its slice is
      // then a no-op.
      const { clip } = await import('./repertoireLane.js');
      const line = pick && !pick.outcome ? spokenTechniqueLine(pick) : null;
      if (line) {
        steps.push({
          say: despeak(line),
          card: listCard({
            label: pick.mode === 'second' ? 'TODAY’S TECHNIQUE · DAY TWO'
              : pick.mode === 'review' ? 'TODAY’S TECHNIQUE · AGAIN' : 'TODAY’S TECHNIQUE',
            items: [
              { name: clip(pick.technique.name, 46) },
              ...(pick.technique.tell ? [{ name: clip(`Tell: ${pick.technique.tell}`, 46) }] : []),
            ],
            foot: `${pick.technique.family} · ${pick.position} of ${pick.total}${pick.streak > 0 ? ` · ${pick.streak}-day streak` : ''}`,
          }),
        });
      }
    } catch { /* absent section */ }
  }

  // — what the agents produced (last 16 hours, newest first, max two) —
  const records = await deps.records().catch(() => []);
  const pending = records.filter((r) => r.status === 'pending');
  {
    const cutoff = now.getTime() - 16 * 3600e3;
    const produced = pending
      .filter((r) => PRODUCE_KINDS.includes(r.kind) && new Date(r.createdAt || 0).getTime() > cutoff)
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, 2);
    for (const r of produced) {
      steps.push({ say: `${evening ? 'Today' : 'While you slept'}, the ${r.kind === 'forge-job' ? 'Forge built' : `${r.kind} agent drafted`} “${recordLabel(r)}” — it's pending your word.` });
    }
    if (produced.length) {
      steps[steps.length - 1].card = listCard({
        label: evening ? 'THE FLEET, TODAY' : 'THE FLEET, OVERNIGHT',
        items: produced.map((r) => ({ name: recordLabel(r), note: r.kind, id: r.id })),
        // the same count as the Waiting beat below: every pending Inbox record
        foot: `${produced.length} of the ${pending.length} waiting in your Inbox`,
      });
    }
  }

  // — the one item that wants his word, wired for a spoken yes —
  let approve = null;
  if (pending.length && !eased) {
    const highlight = [...pending]
      .sort((a, b) =>
        (PRODUCE_KINDS.includes(b.kind) - PRODUCE_KINDS.includes(a.kind))
        || (new Date(b.createdAt || 0) - new Date(a.createdAt || 0)))[0];
    approve = { recordId: highlight.id, title: recordLabel(highlight) };
    const rest = pending.length - 1;
    steps.push({
      say: `${pending.length === 1 ? 'One draft waits' : `${pending.length} drafts wait`} in your Inbox — nearest is “${approve.title}”. Say the word and I'll file it${rest > 0 ? '; the rest can hold' : ''}.`,
      card: metricCard({ label: 'Waiting on you', value: String(pending.length), caption: 'WAITING IN YOUR INBOX', foot: approve.title, tone: pending.length > 12 ? 'warn' : 'cy' }),
    });
  }

  // — close —
  // — the close. In the morning it ENDS ON A QUESTION: his ask was that the
  //   brief helps him prepare, and preparation is a conversation, not a
  //   bulletin. The mic is already open by the time he hears it.
  // An eased day gives him no order and asks him for no commitment: the
  // morning question is left out and the show ends on its last beat.
  if (evening || !eased) steps.push({ say: evening
    ? pick(['That closes the day, sir. Rest well.', 'Nothing else needs you tonight, sir.'])
    : pick([
        'What would you like to have done by tonight, sir?',
        'Anything you want me to take off your hands before you start?',
        'What is the one thing that has to happen today, sir?',
      ]),
    ...(evening ? {} : { asks: true }) });

  // ONE EXIT for spoken text: every line leaves as a person would say it.
  // Done here rather than at each push so a new beat cannot forget it.
  return { steps: steps.map((s) => (s.say ? { ...s, say: speakDates(s.say) } : s)), pending: approve };
}
