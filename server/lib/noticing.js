// THE NOTICING (design/OWN-ACCORD-PLAN.md 6.2). His ask, 25 Dec 2026: a Nova
// who notices the day by himself. On Christmas Day Nova said nothing about
// Christmas, and the Coach sent two "go and train" nudges that afternoon.
//
// The split: code supplies the facts (lib/daySense.js getReading), one model
// pass judges what they mean, and code acts. This file is the judgement and
// its checks. The answer is a typed plan for one date: what kind of day it
// is, the fact ids it stands on, whether Nova eases off his own pushing, the
// hello he will say at the door, and at most one passing word about a day
// coming up. Nothing the model returns reaches disk before validatePlan has
// passed it. Silence is the usual result: most days are ordinary.
//
// When it runs: the Mac sleeps at night, so tomorrow is judged in the evening
// while it is awake, and today again at the first wake and whenever today's
// facts change. At most MAX_RUNS_PER_DATE runs for any date.

import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOVA_LENS } from './lens.js';
import { ungroundedNumbers } from './textLane.js';
import { laneSkipped, modelFor } from './modelPrefs.js';
import { firstBalancedObjectMatch, parseModelJson } from './jsonSalvage.js';
import { appendLedger, readLedger, summarizeLedger } from './ownAccordLedger.js';
import { todayISO } from './briefState.js';
import { lintSpoken } from '../../src/spokenLint.js';
import { planMoment, countdownFrom, cooldownFor } from './keepsake.js';
import { lookChoicesText, acceptProposedLook, lookForPlan, DRESS_KINDS } from './dressSpec.js';

export const KINDS = ['celebration', 'his-own-day', 'a-win', 'a-hard-day', 'ordinary'];
export const MAX_RUNS_PER_DATE = 3;
export const MODEL_TIMEOUT_MS = 90_000;
export const NOD_WITHIN_DAYS = 7;
export const EVENING_HOUR = 20;

const HELLO_FIRST_MAX = 40;
const HELLO_BACK_MAX = 22;
const NOD_MAX = 26;
const DEFAULT_TALK = 'Short, warm, dry. He is addressed as sir.';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const plansDir = () => path.join(dataRoot(), 'own-accord', 'plans');
const planPath = (date) => path.join(plansDir(), `${date}.json`);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---- dates, in local time --------------------------------------------------

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d); };
const pad = (n) => String(n).padStart(2, '0');
export function addDaysISO(iso, n) {
  const d = parts(iso);
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}
/** "Friday 1 January 2027" */
export function longDate(iso, { year = true } = {}) {
  const d = parts(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ` ${d.getFullYear()}` : ''}`;
}

// ---- pure: the facts -------------------------------------------------------

const list = (x) => (Array.isArray(x) ? x : []);

/** PURE. A stable hash of the fact ids for the date and the days before. */
export function fingerprint(reading) {
  const ids = [
    ...list(reading?.signals).map((s) => `s:${s?.id}`),
    ...list(reading?.recent).map((s) => `r:${s?.id}@${s?.date ?? ''}`),
  ].sort();
  return createHash('sha1').update(ids.join('\n')).digest('hex').slice(0, 16);
}

/** PURE. False when there is nothing at all to judge: no fact for the date,
 *  none from the days before, and nothing coming up within a week. Such a
 *  day is ordinary by code, and no model is asked. */
export function needsJudge(reading) {
  if (list(reading?.signals).length || list(reading?.recent).length) return true;
  return list(reading?.ahead).some((a) => Number(a?.inDays) >= 1 && Number(a?.inDays) <= NOD_WITHIN_DAYS);
}

function factLine(s) {
  const label = String(s?.label ?? '').trim();
  switch (s?.kind) {
    case 'public-holiday':
      // a weekday that stands in for a weekend holiday is the day off, and the
      // holiday itself has passed: say so, or the hello says "today is Boxing Day"
      if (/-additional$/.test(String(s.id))) return `A public holiday in Victoria: ${label}. It is the day off only; the day it stands in for has already passed`;
      return `A public holiday in Victoria: ${label}${s.solemn ? ' (a solemn day)' : ''}`;
    case 'marked-day': return `Widely marked: ${label}`;
    case 'calendar-all-day': return `On his calendar, all day, in his words: "${label}"${s.recurring ? ' (repeats)' : ''}`;
    case 'milestone':
    case 'presence': return `From ${s.source || 'his records'}: ${label}`;
    default: return `${s?.source ? `${s.source}: ` : ''}${label}`;
  }
}

/** PURE. The facts block of the prompt. Also the text the grounding check
 *  holds every number in an answer against. */
export function factsText(reading) {
  const signals = list(reading?.signals);
  const recent = list(reading?.recent);
  const ahead = list(reading?.ahead);
  const today = signals.length ? signals.map((s) => `- [${s.id}] ${factLine(s)}`) : ['- Nothing.'];
  if (reading?.sources?.calendar === 'unreadable') today.push('- (His calendar could not be read, so nothing from it is here.)');
  if (reading?.sources?.calendar === 'partial') today.push('- (Part of his calendar could not be read, so something of his may be missing here.)');
  const before = recent.length
    ? recent.map((s) => `- ${s.date && DAY_RE.test(s.date) ? longDate(s.date, { year: false }) : 'A day before'}: [${s.id}] ${factLine(s)}`)
    : ['- Nothing.'];
  const coming = ahead.length
    ? ahead.map((s) => `- in ${s.inDays} day${Number(s.inDays) === 1 ? '' : 's'}${s.date && DAY_RE.test(s.date) ? `, ${longDate(s.date, { year: false })}` : ''}: [${s.id}] ${factLine(s)}`)
    : ['- Nothing.'];
  return [
    'WHAT CODE KNOWS ABOUT THAT DAY (every fact has an id in square brackets):',
    ...today,
    '',
    'THE THREE DAYS BEFORE (mention one only with its day, never as today\'s):',
    ...before,
    '',
    'COMING UP IN THE NEXT 21 DAYS:',
    ...coming,
  ].join('\n');
}

const GESTURE_WORDS = { say: 'a hello', ease: 'an eased day', nod: 'a nod ahead', 'pushed-anyway': 'he asked to be pushed anyway', keepsake: 'a moment and a card on Home', 'taken-off': 'he took the card off', dress: 'the app dressed for the day', 'taken-down': 'he took the decorations down' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function ledgerText(ledger) {
  const m = ledger?.thisMonth || { say: 0, ease: 0, nod: 0 };
  const last = list(ledger?.last);
  if (!last.length && !m.say && !m.ease && !m.nod) return '- Nothing yet.';
  const lines = [`- This month: ${plural(m.say, 'hello', 'hellos')}, ${plural(m.ease, 'eased day', 'eased days')}, ${plural(m.nod, 'nod', 'nods')}.`];
  for (const r of last.slice(-5)) {
    const when = r.date && DAY_RE.test(r.date) ? longDate(r.date, { year: false }) : 'Lately';
    lines.push(`- ${when}: ${GESTURE_WORDS[r.gesture] || r.gesture}${r.kind ? ` (${r.kind})` : ''}${r.label ? `: ${r.label}` : ''}`);
  }
  return lines.join('\n');
}

/** PURE. The whole prompt, in one place so it can be tuned in one place. */
export function buildNoticingPrompt({ reading, ledger, talk } = {}) {
  const talkText = String(talk || '').trim() || DEFAULT_TALK;
  return `${NOVA_LENS}

You are Nova, deciding by yourself whether ${longDate(reading.date)} deserves anything from you. Most days deserve nothing. "ordinary" is the usual answer and the right one.

${factsText(reading)}

WHAT YOU HAVE DONE BY YOURSELF LATELY (stay rare):
${ledgerText(ledger)}

HOW HE LIKES TO BE SPOKEN TO:
${talkText}

Decide seven things.
1. kind. One of:
   "celebration": a public holiday (it is a day off for him, whether or not anything of his is on it), or a day people celebrate that he is plainly marking.
   "his-own-day": a birthday, an anniversary, a day that belongs to him or to someone close to him.
   "a-win": a milestone in his own records.
   "a-hard-day": a solemn or heavy day: a public holiday marked solemn above, a funeral, a hospital entry.
   "ordinary": everything else. A chore, a bill, a deadline, travel, a training note, the start of a season and a clock change are all ordinary. A public holiday is never ordinary, even with a chore beside it.
2. evidence: the ids above that your answer stands on. Never an id that is not listed above. An ordinary day has none.
3. ease: true when you should hold your own pushing that day: no orders to log food, train, reach a step count or clear the Inbox. True on a celebration, his own day and a hard day. False on a win and on an ordinary day.
4. hello: what you will say when he opens the app that day. Null on an ordinary day. Otherwise two versions: "first" for his first arrival (under 30 words) and "back" for a later return (under 15 words).
   - The day is the ONE thing. Name it in your own words and say nothing else: nothing about recovery, sleep, training, food, targets, the Inbox or work.
   - You are greeting him as he arrives, the way a great butler would: warm, brief, never stiff, dry understatement over emphasis. Address him as "sir" once in each version.
   - The two BIG days are Christmas Day and his own birthday. On those, and only those, the first version opens with the wish alone and an exclamation mark, with no "sir" in that sentence: "Merry Christmas!" or "Happy birthday!". "Merry Christmas, sir!" is wrong. On every other day there is no exclamation mark anywhere.
   - Open with the words people really say on THAT day, and never another day's: on Christmas Day it is "Merry Christmas, sir.", on New Year's Day "Happy New Year, sir.", and Boxing Day is not Christmas Day. Do not put "Happy" in front of a day's official name when nobody says it that way, and do not explain the day to him: no "today is a public holiday". A day with no set greeting is named plainly.
   - Read the day. A celebration gets warmth and one light, playful touch. His own day is personal. A win names the win, with its number exactly as written above. A hard day gets a few quiet words and no cheer.
   - A family day that comes only from the calendar of dates (Mother's Day, Father's Day): you do not know his family, so name the day plainly and kindly and assume nothing about them.
   - It is said on the day itself and he may arrive at any hour: say "today", never the weekday or the date, and name no time of day.
   - Speak as yourself: "I", never "Nova".
   - Promise nothing and claim nothing: no "I will", no "I won't", and do not say that nothing is waiting for him.
   - A weekday that stands in for a holiday already past is a day off and no more: do not wish him that holiday. "Enjoy the day off, sir." is right; "Happy Boxing Day" on the Monday after is wrong.
   - Use no fact and no number that is not written above. Plain spoken sentences: no lists, no markdown, no emoji.
   - On a celebration or his own day the first version is shown large on his screen as he opens the app. Give "line" as well: the opening of "first" that stands large, copied exactly from its start, one or two short sentences and under 10 words, naming the day. When ease is true, "first" may go on after the line with one short sentence saying you are holding your own reminders today and his numbers are all still here. Null on any other kind of day.
5. nod: at most ONE short line (under 20 words) about one thing coming up in the next 7 days, to be said once, in passing, on a day before it: a public holiday, or a day of his own that he is plainly marking. It is said straight after your usual hello, so do not greet him again and do not say "sir". Speak as yourself here too. Give the id it is about. Null when nothing qualifies, when the day itself is not ordinary, or when you have already nodded to it.
6. why: one plain sentence for your own record.
7. look: how you dress the app for the day, from the approved kit only. Only on a celebration or his own day; null on every other kind of day, and null on a solemn day. Pick exactly one key for every part, from these and nothing else:
${lookChoicesText()}
   Give "id" (lower case letters, digits and hyphens) and "occasion" (the day's plain name, as it would read in "Dressed for ..."). Code checks the look and drops any that breaks these rules.

Answer with JSON only, in exactly this shape:
{"kind":"…","evidence":["…"],"ease":false,"hello":{"first":"…","line":"…","back":"…"},"nod":{"about":"…","text":"…"},"look":{"id":"…","occasion":"…","lights":"…","topper":"…","garland":"…","trim":"…","backdrop":"…","palette":"…","headline":"…","chime":"…","arrival":"standard"},"why":"…"}
Use null for hello, nod or look when there is none.`;
}

// ---- pure: the checks ------------------------------------------------------

const PICTO = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}|\u{20E3}/u;
const MARKDOWN = /[*_`#|~<>[\]]|^\s*[-+]\s|^\s*\d+[.)]\s/;
const words = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;

// A WISH BELONGS TO ITS OWN DAY (26 Dec 2026). The first plan written on the
// live server greeted Boxing Day with "Merry Christmas, sir.", borrowed from
// the prompt's own example. A wish for a named day ("Merry Christmas", "Happy
// New Year", "Happy birthday") is said only when that day is among the day's
// own facts. Mentioning another day in passing is fine; wishing it is not.
const WISHED = [
  ['christmas', ['christmas', 'xmas']], ['xmas', ['christmas', 'xmas']], ['new year', ['new year']], ['easter', ['easter']],
  ['boxing day', ['boxing day']], ['australia day', ['australia day']], ['anzac day', ['anzac']], ['birthday', ['birthday']],
  ['anniversary', ['anniversary']], ['halloween', ['halloween']], ["valentine's", ['valentine']], ['valentines', ['valentine']],
  ["mother's day", ['mother']], ['mothers day', ['mother']], ["father's day", ['father']], ['fathers day', ['father']],
  ['labour day', ['labour day']], ['cup day', ['cup day']], ['thanksgiving', ['thanksgiving']],
];
/** PURE. The wish in `text` that no label of the day stands behind, or null. */
export function strayWish(text, labels) {
  const t = String(text || '').toLowerCase().replace(/[’]/g, "'");
  const hay = list(labels).map((l) => String(l || '').toLowerCase().replace(/[’]/g, "'")).join(' | ');
  for (const [said, needs] of WISHED) {
    if (!new RegExp(`\\b(?:merry|happy)\\s+(?:\\w+\\s+)?${said.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t)) continue;
    if (!needs.some((n) => hay.includes(n))) return said;
  }
  return null;
}

// THE EXCLAMATION MARK IS FOR A BIG DAY (his words, 26 Dec 2026): "We can do
// an exclamation mark for something big like Christmas or my birthday ...
// 'Merry Christmas, sir!' sounds a bit odd so it can just read 'Merry
// Christmas!'". Code settles it either way: on Christmas Day or a birthday of
// his the opening wish loses its "sir" and takes the mark; on any other day
// every exclamation mark becomes a full stop.
const BIG_WISH = /^\s*(merry christmas|happy birthday)\s*,?\s*(?:sir)?\s*[.!]+/i;
/** PURE. Is this a big day, by the day's own labels? */
export function bigDay(labels) {
  return list(labels).some((l) => {
    const t = String(l || '').toLowerCase();
    return /\b(christmas day|christmas|xmas)\b/.test(t) && !/\b(eve|boxing)\b/.test(t)
      || (/\bbirthday\b/.test(t) && !/\b(king|queen)['’]?s\b/.test(t));
  });
}
/** PURE. The line with the exclamation rule applied. */
export function dressWish(text, labels) {
  const t = String(text || '');
  if (!bigDay(labels)) return t.replace(/!+/g, '.');
  const m = t.match(BIG_WISH);
  if (!m) return t.replace(/!+/g, '.');
  const wish = m[1][0].toUpperCase() + m[1].slice(1).replace(/christmas/i, 'Christmas');
  return `${wish}!${t.slice(m[0].length).replace(/!+/g, '.')}`;
}

// One spoken line, checked. Returns { text } or { reason }.
function checkLine(text, maxWords, grounding) {
  if (typeof text !== 'string' || !text.trim()) return { reason: 'it is empty' };
  const t = text.trim();
  if (/[\r\n]/.test(t)) return { reason: 'it has a line break' };
  if (PICTO.test(t)) return { reason: 'it has an emoji or a pictograph' };
  if (MARKDOWN.test(t)) return { reason: 'it has a markdown marker' };
  if (/\bnova\b/i.test(t)) return { reason: 'it names Nova, who speaks as "I"' };
  // a promise can be broken by a sender this plan does not hold (his own
  // reminders, a health alert), so a line that makes one is not said
  if (/\bI\s+(will|won'?t|shall)\b|\bI'll\b/i.test(t)) return { reason: 'it makes a promise ("I will")' };
  if (words(t) > maxWords) return { reason: `it runs to ${words(t)} words, over the limit of ${maxWords}` };
  const loose = ungroundedNumbers(t, grounding);
  if (loose.length) return { reason: `it says ${loose.slice(0, 4).join(', ')}, which is not in the facts` };
  return { text: lintSpoken(t) };
}

function readingIds(reading) {
  return new Map([...list(reading?.signals), ...list(reading?.recent)].filter((s) => s?.id).map((s) => [s.id, s]));
}

/** PURE. The fallback when the model is off, down or wrong. A public holiday
 *  still eases the day; everything else is ordinary. The only judgement code
 *  ever makes by itself, on purpose. The table marks Anzac Day and Good
 *  Friday as solemn, so the fallback never calls either a celebration. */
export function planByTable(reading) {
  const holidays = list(reading?.signals).filter((s) => s?.kind === 'public-holiday' && s.id);
  if (holidays.length) {
    const solemn = holidays.every((s) => s.solemn === true);
    return {
      kind: solemn ? 'a-hard-day' : 'celebration', evidence: holidays.map((s) => s.id), ease: true, hello: null, nod: null,
      why: `A ${solemn ? 'solemn ' : ''}public holiday, from the table. No model judged this day.`,
    };
  }
  return { kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, why: 'Nothing in the table for this day. No model judged it.' };
}

/** PURE. Checks a model's plan against the day's facts. A part that fails is
 *  dropped and listed in `refused` with a plain reason; nothing is repaired
 *  silently and nothing is invented. `fallback` is true when the whole plan
 *  was refused and the table's plan stands in its place. */
export function validatePlan(raw, reading, { ledger } = {}) {
  const refused = [];
  const whole = (reason) => {
    refused.push({ what: 'plan', reason });
    return { plan: planByTable(reading), refused, fallback: true };
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return whole('the answer was not a JSON object');
  if (!KINDS.includes(raw.kind)) return whole(`the kind ${JSON.stringify(raw.kind ?? null).slice(0, 40)} is not one of the five kinds`);
  const kind = raw.kind;
  const ordinary = kind === 'ordinary';

  // A public holiday is a fact and not a judgement: the day is never ordinary,
  // and a solemn one is never a celebration. (26 Dec bench: the model called a
  // Monday holiday and Melbourne Cup Day ordinary because nothing of his was
  // on them, which would have pushed him harder than the table alone does.)
  const holidays = list(reading?.signals).filter((s) => s?.kind === 'public-holiday' && s.id);
  if (holidays.length && ordinary) return whole('a public holiday is never an ordinary day');
  if (holidays.length && kind === 'celebration' && holidays.every((s) => s.solemn === true)) return whole('a solemn public holiday is never a celebration');

  // evidence: only ids that are in the facts
  const known = readingIds(reading);
  let evidence = [];
  if (raw.evidence != null && !Array.isArray(raw.evidence)) refused.push({ what: 'evidence', reason: 'evidence was not a list' });
  for (const id of list(raw.evidence)) {
    if (typeof id === 'string' && known.has(id)) { if (!evidence.includes(id)) evidence.push(id); } else {
      refused.push({ what: `evidence ${String(id).slice(0, 60)}`, reason: 'that id is not in the facts for the day' });
    }
  }
  if (ordinary && evidence.length) {
    refused.push({ what: 'evidence', reason: 'an ordinary day stands on no evidence' });
    evidence = [];
  }
  if (!ordinary && !evidence.length) return whole(`a ${kind} day was left with no evidence`);

  // ease
  let ease = false;
  if (typeof raw.ease === 'boolean') ease = raw.ease;
  else if (raw.ease !== undefined) refused.push({ what: 'ease', reason: 'ease was not true or false' });
  else if (!ordinary) refused.push({ what: 'ease', reason: 'ease was missing' });
  if (ordinary && ease) { refused.push({ what: 'ease', reason: 'an ordinary day never eases' }); ease = false; }
  if (kind === 'a-win' && ease) { refused.push({ what: 'ease', reason: 'a win never eases the day' }); ease = false; }

  const grounding = `${reading?.date && DAY_RE.test(reading.date) ? longDate(reading.date) : ''}\n${factsText(reading)}`;

  // hello
  let hello = null;
  if (raw.hello != null) {
    if (ordinary) {
      refused.push({ what: 'hello', reason: 'an ordinary day has no hello' });
    } else if (typeof raw.hello !== 'object') {
      refused.push({ what: 'hello', reason: 'the hello was not two versions' });
    } else {
      let first = checkLine(raw.hello.first, HELLO_FIRST_MAX, grounding);
      let back = checkLine(raw.hello.back, HELLO_BACK_MAX, grounding);
      // a wish for a day that is not this day (strayWish above)
      const dayLabels = list(reading?.signals).map((x) => x?.label).filter(Boolean);
      for (const [name, line, set] of [['first', first, (v) => { first = v; }], ['return', back, (v) => { back = v; }]]) {
        const stray = line.text ? strayWish(line.text, dayLabels) : null;
        if (stray) set({ reason: `it wishes him "${stray}", which is not this day (the ${name} version)` });
      }
      // A weekday that stands in for a holiday already past is a day off and
      // no more: "Happy Boxing Day" on the Monday after is wrong. Naming "the
      // Boxing Day holiday" is right.
      const standIns = holidays.filter((h) => /-additional$/.test(h.id));
      if (standIns.length && standIns.length === holidays.length) {
        const past = (t) => standIns.some((h) => {
          const base = String(h.label || '').replace(/\s+holiday\b.*$/i, '').trim();
          return !!base && new RegExp(`\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b(?!\\s+holiday)`, 'i').test(t);
        });
        const why = 'it wishes him a holiday that has already passed; today is only the day off for it';
        if (first.text && past(first.text)) first = { reason: why };
        if (back.text && past(back.text)) back = { reason: why };
      }
      if (first.reason) refused.push({ what: 'hello', reason: `the first hello was dropped: ${first.reason}` });
      if (back.reason) refused.push({ what: 'hello', reason: `the return hello was dropped: ${back.reason}` });
      if (!first.reason && !back.reason) {
        hello = { first: dressWish(first.text, dayLabels), back: back.text.replace(/!+/g, '.') };
        // THE LINE THAT STANDS LARGE (mockup 150): kept only when it is the
        // exact start of the first version as said, after the same mark rule;
        // otherwise lib/keepsake.js takes the first sentence by code
        if (raw.hello.line != null && (kind === 'celebration' || kind === 'his-own-day')) {
          const want = typeof raw.hello.line === 'string' ? dressWish(raw.hello.line.replace(/\s+/g, ' ').trim(), dayLabels) : '';
          if (want && hello.first.startsWith(want) && /[.!?]$/.test(want) && words(want) < 10) hello.line = want;
          else refused.push({ what: 'hello line', reason: 'the line was not the start of the first hello, so code took its first sentence' });
        }
      }
    }
  }

  // nod
  let nod = null;
  if (raw.nod != null) {
    const about = typeof raw.nod === 'object' ? raw.nod.about : null;
    const item = list(reading?.ahead).find((a) => a?.id === about);
    if (!ordinary) {
      refused.push({ what: 'nod', reason: 'a nod is only for an ordinary day' });
    } else if (!item) {
      refused.push({ what: 'nod', reason: `${String(about ?? 'its subject').slice(0, 60)} is not in what is coming up` });
    } else if (!(Number(item.inDays) >= 1 && Number(item.inDays) <= NOD_WITHIN_DAYS)) {
      refused.push({ what: 'nod', reason: `${about} is ${item.inDays} days away, past the ${NOD_WITHIN_DAYS} days a nod may reach` });
    } else if (ledger?.noddedFor?.[`${about}@${item.date}`]) {
      refused.push({ what: 'nod', reason: `Nova has already nodded to ${about}` });
    } else {
      const line = checkLine(raw.nod.text, NOD_MAX, grounding);
      if (line.reason) refused.push({ what: 'nod', reason: `the nod was dropped: ${line.reason}` });
      else nod = { about, text: line.text };
    }
  }

  // look (mockup 151): accepted ONLY through the kit's own door
  // (lib/dressSpec.js acceptProposedLook). A refused look is dropped with its
  // reasons and nothing is repaired; code may still dress a known day later.
  let look = null;
  if (raw.look != null) {
    if (!DRESS_KINDS.includes(kind)) {
      refused.push({ what: 'look', reason: `a ${kind} day is never dressed` });
    } else {
      const v = acceptProposedLook(raw.look, { kind, signals: list(reading?.signals) });
      if (v.look) look = v.look;
      else refused.push({ what: 'look', reason: `the look was dropped: ${list(v.refused).join('; ').slice(0, 300)}` });
    }
  }

  const why = typeof raw.why === 'string' ? raw.why.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  return { plan: { kind, evidence, ease, why, hello, nod, look }, refused, fallback: false };
}

// ---- the store -------------------------------------------------------------

// Bumped whenever this process stores a plan, so lib/dayStance.js knows its
// cache is stale without reading the file.
let version = 0;
export const planVersion = () => version;

/** The stored plan for a date, or null when none is stored (or it is
 *  unreadable as JSON). A data dir that cannot be read at all throws. */
export async function readPlan(dateISO) {
  if (!DAY_RE.test(String(dateISO))) return null;
  let raw;
  try {
    raw = await readFile(planPath(dateISO), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  try { const p = JSON.parse(raw); return p && typeof p === 'object' ? p : null; } catch { return null; }
}

async function storePlan(plan) {
  await mkdir(plansDir(), { recursive: true });
  const file = planPath(plan.date);
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(plan, null, 2), 'utf8');
  await rename(tmp, file);
  version++;
  return plan;
}

// ---- running it ------------------------------------------------------------

async function realGetReading(vaultPath, dateISO, opts) {
  const { getReading } = await import('./daySense.js');
  return getReading(vaultPath, dateISO, opts);
}

async function realRunModel(prompt) {
  const { runTextLane } = await import('./textLane.js');
  const out = await runTextLane('noticing', prompt, { json: true, timeoutMs: MODEL_TIMEOUT_MS });
  return out.text;
}

async function realTalk(vaultPath) {
  try {
    const { talkPrefsBlock } = await import('./talk.js');
    // the block's own header is dropped: the prompt has its own
    return talkPrefsBlock(vaultPath).split('\n').slice(1).join('\n').trim();
  } catch { return ''; }
}

function labelOf(ids, reading) {
  const known = readingIds(reading);
  const labels = ids.map((id) => known.get(id)?.label).filter(Boolean);
  return labels.length ? labels.join(' and ') : null;
}

function factsOf(ids, reading) {
  const known = readingIds(reading);
  return ids.map((id) => known.get(id)).filter(Boolean).map((s) => ({ id: s.id, kind: s.kind ?? null, label: s.label ?? null, source: s.source ?? null, ...(s.solemn ? { solemn: true } : {}) }));
}

const sameIds = (a, b) => JSON.stringify([...list(a)].sort()) === JSON.stringify([...list(b)].sort());

async function writeRows(stored, prev, refused, reading) {
  const base = { at: stored.writtenAt, date: stored.date, kind: stored.kind, source: stored.source };
  const rows = [];
  for (const r of refused) {
    rows.push({ ...base, gesture: 'refused', evidence: stored.evidence, label: r.what, reason: r.reason });
  }
  const sameDecision = prev && prev.kind === stored.kind && sameIds(prev.evidence, stored.evidence);
  const label = labelOf(stored.evidence, reading);
  if (stored.hello && !(sameDecision && prev.hello)) {
    rows.push({ ...base, gesture: 'say', evidence: stored.evidence, label, text: stored.hello.first, slot: 'arrival', ref: stored.hello.id });
  }
  if (stored.ease && !(sameDecision && prev.ease)) {
    rows.push({ ...base, gesture: 'ease', evidence: stored.evidence, label });
  }
  if (stored.moment && !(sameDecision && prev.moment)) {
    rows.push({ ...base, gesture: 'keepsake', evidence: stored.evidence, label, what: stored.moment.size, variant: stored.moment.variant, ref: stored.hello?.id ?? null });
  }
  if (stored.look && !(sameDecision && prev.look && prev.look.id === stored.look.id)) {
    rows.push({ ...base, gesture: 'dress', evidence: stored.evidence, label, what: stored.look.id, from: stored.lookFrom });
  }
  if (stored.nod && !(prev?.nod && prev.nod.about === stored.nod.about)) {
    const item = list(reading?.ahead).find((a) => a?.id === stored.nod.about);
    rows.push({ ...base, gesture: 'nod', evidence: [stored.nod.about], label: item?.label ?? null, text: stored.nod.text, occasion: item?.date ?? null, ref: stored.nod.id });
  }
  for (const row of rows) {
    try { await appendLedger(row); } catch (e) { console.error(`noticing: a ledger row was not written: ${e.message}`); }
  }
}

// one run per date at a time, in this process
const locks = new Map();
function withLock(key, fn) {
  const prior = locks.get(key) || Promise.resolve();
  const next = prior.catch(() => {}).then(fn);
  const tail = next.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return next;
}

async function runInner(vaultPath, dateISO, { now = new Date(), reason = 'tick', deps = {}, reading: given = null } = {}) {
  if (!DAY_RE.test(String(dateISO))) throw new Error('date must be written YYYY-MM-DD');
  const prev = await readPlan(dateISO);
  const prevRun = Number(prev?.run) || 0;
  if (prev && prevRun >= MAX_RUNS_PER_DATE) return { plan: prev, calledModel: false };

  const refused = [];
  let reading = given;
  if (!reading) {
    try {
      reading = await (deps.getReading || realGetReading)(vaultPath, dateISO, { now, fresh: true });
    } catch (e) {
      // the day's facts could not be read: the table still knows the holidays
      const { dateSignals } = await import('./publicHolidays.js');
      reading = { date: dateISO, builtAt: now.toISOString(), signals: dateSignals(dateISO).filter((s) => s.kind === 'public-holiday'), recent: [], ahead: [], sources: { reading: 'unreadable' } };
      refused.push({ what: 'reading', reason: `the day's facts could not be read: ${String(e?.message || e).slice(0, 160)}` });
    }
  }

  let decision;
  let source;
  let model = null;
  let calledModel = false;
  if (refused.length) {
    decision = planByTable(reading);
    source = 'table';
  } else if (!needsJudge(reading)) {
    decision = { kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, why: 'No facts for this day and nothing close ahead. No model was asked.' };
    source = 'empty';
  } else if (laneSkipped('noticing', 'the Noticing')) {
    decision = planByTable(reading);
    source = 'table';
    refused.push({ what: 'model', reason: 'the Noticing is switched off in Settings, so the table decided' });
  } else {
    let ledger = { thisMonth: { say: 0, ease: 0, nod: 0 }, last: [], noddedFor: {} };
    try { ledger = summarizeLedger(await readLedger({ now }), { now }); } catch { /* an unreadable ledger reads as empty */ }
    const talk = deps.talk !== undefined ? deps.talk : await realTalk(vaultPath);
    const prompt = buildNoticingPrompt({ reading, ledger, talk });
    model = modelFor('noticing');
    calledModel = true;
    const ask = async (text0, onFail) => {
      try {
        const text = await (deps.runModel || realRunModel)(text0);
        const m = firstBalancedObjectMatch(String(text ?? ''));
        if (!m) throw Object.assign(new Error('the answer held no JSON'), { unparseable: true });
        try { return parseModelJson(m[0]); } catch { throw Object.assign(new Error('the answer was not readable JSON'), { unparseable: true }); }
      } catch (e) {
        const why = e?.unparseable ? e.message
          : e?.timedOut ? `the model gave no answer in time (${String(e.message).slice(0, 120)})`
            : e?.limited ? `the model was at its usage limit (${String(e.message).slice(0, 120)})`
              : `the model could not answer: ${String(e?.message || e).slice(0, 160)}`;
        refused.push({ what: 'model', reason: `${why}, ${onFail}` });
        return null;
      }
    };
    const parsed = await ask(prompt, 'so the table decided');
    if (parsed) {
      let v = validatePlan(parsed, reading, { ledger });
      refused.push(...v.refused);
      // ONE MORE ASK WHEN CODE REFUSED THE HELLO'S WORDS. A day worth a hello
      // whose hello failed a check would greet him with nothing ready. The
      // model is told what was refused and asked once more; a second refusal
      // leaves the day with no planned hello, and the live doorman greets.
      const helloRefused = v.refused.filter((r) => r.what === 'hello');
      if (!v.fallback && v.plan.kind !== 'ordinary' && !v.plan.hello && helloRefused.length) {
        const again = await ask(`${prompt}\n\nYour last answer was checked by code and its hello was refused:\n${helloRefused.map((r) => `- ${r.reason}`).join('\n')}\nAnswer again in the same JSON shape, with a hello that passes.`, 'so the day keeps no planned hello');
        if (again) {
          const v2 = validatePlan(again, reading, { ledger });
          if (!v2.fallback && v2.plan.hello) v = v2;
          else refused.push(...v2.refused.filter((r) => r.what === 'hello').map((r) => ({ what: 'hello', reason: `asked again: ${r.reason}` })));
        }
      }
      decision = v.plan;
      source = v.fallback ? 'table' : 'noticing';
    } else {
      decision = planByTable(reading);
      source = 'table';
    }
  }

  // THE MOMENT AND THE KEEPSAKE (lib/keepsake.js, mockup 150): decided by
  // code from the checked decision and its facts. A kind of day whose card he
  // took off within the cooldown gets none, with the reason in the ledger.
  const facts = factsOf(decision.evidence, reading);
  let moment = planMoment(decision, facts);
  if (moment) {
    let rows = [];
    try { rows = await readLedger({ now, sinceDays: 40 }); } catch { /* an unreadable ledger reads as empty */ }
    const cool = cooldownFor(decision.kind, rows, dateISO);
    if (cool) {
      refused.push({ what: 'keepsake', reason: `he took this kind of day's card off on ${cool.date}, so it rests for a while` });
      moment = null;
    }
  }
  const countdown = countdownFrom(reading);

  // THE DRESS (lib/dressSpec.js, mockup 151): the accepted look, else the
  // kit's approved look for a day code knows (Christmas Day, his birthday,
  // New Year's Day), else none. Never on a solemn day, a win or an ordinary day.
  const dressed = lookForPlan({ kind: decision.kind, signals: reading.signals, proposed: decision.look || null });

  const run = prevRun + 1;
  const stored = {
    date: dateISO,
    writtenAt: now.toISOString(),
    run,
    source,
    reason,
    fingerprint: fingerprint(reading),
    readingAt: reading.builtAt ?? null,
    kind: decision.kind,
    evidence: decision.evidence,
    facts,
    ease: decision.ease,
    why: decision.why,
    hello: decision.hello ? { id: `h:${dateISO}:${run}`, ...decision.hello } : null,
    nod: decision.nod ? { id: `n:${dateISO}:${run}`, ...decision.nod } : null,
    moment,
    countdown,
    look: dressed.look || null,
    lookFrom: dressed.look ? dressed.from : null,
    model,
  };
  await storePlan(stored);
  await writeRows(stored, prev, refused, reading);
  return { plan: stored, calledModel };
}

/** Judge one date and store the plan. Returns the stored plan. A run past
 *  MAX_RUNS_PER_DATE returns the stored plan untouched. */
export async function runNoticing(vaultPath, dateISO, opts = {}) {
  return (await withLock(String(dateISO), () => runInner(vaultPath, dateISO, opts))).plan;
}

/** What is due now, run at most one model call's worth of it. Never throws. */
export async function noticingTick(vaultPath, now = new Date(), deps = {}) {
  const out = [];
  try {
    const today = todayISO(now);
    const tomorrow = addDaysISO(today, 1);
    const getReading = deps.getReading || realGetReading;
    const due = [];
    const check = async (date, whenMissing) => {
      const plan = await readPlan(date);
      if (!plan) { due.push({ date, reason: whenMissing }); return; }
      if ((Number(plan.run) || 0) >= MAX_RUNS_PER_DATE) return;
      const reading = await getReading(vaultPath, date, { now, fresh: true });
      if (fingerprint(reading) !== plan.fingerprint) due.push({ date, reason: 'facts-changed', reading });
    };
    try { await check(today, 'first-wake'); } catch (e) { out.push({ date: today, ran: false, why: `could not check: ${e.message}` }); }
    if (now.getHours() >= EVENING_HOUR) {
      try { await check(tomorrow, 'evening'); } catch (e) { out.push({ date: tomorrow, ran: false, why: `could not check: ${e.message}` }); }
    }
    let modelUsed = false;
    for (const d of due) {
      if (modelUsed) { out.push({ date: d.date, ran: false, why: 'waits for the next tick: one model call a tick' }); continue; }
      try {
        const r = await withLock(d.date, () => runInner(vaultPath, d.date, { now, reason: d.reason, deps, reading: d.reading || null }));
        if (r.calledModel) modelUsed = true;
        out.push({ date: d.date, ran: true, why: d.reason });
      } catch (e) {
        out.push({ date: d.date, ran: false, why: `failed: ${String(e?.message || e).slice(0, 160)}` });
      }
    }
  } catch (e) {
    out.push({ date: null, ran: false, why: `the tick failed: ${String(e?.message || e).slice(0, 160)}` });
  }
  return out;
}

/** Every 30 minutes, the first tick 90 seconds after boot. */
export function startNoticingScheduler(vaultPath) {
  if (process.env.NOVA_NOTICING_CADENCE === 'off') return;
  const tick = async () => {
    try {
      const { beat } = await import('./heartbeat.js');
      beat('noticing');
      const ran = await noticingTick(vaultPath, new Date());
      for (const r of ran) if (!r.ran) console.log(`noticing: ${r.date || 'tick'} not run (${r.why})`);
    } catch (err) {
      console.error('noticing tick failed:', err.message);
    }
  };
  setTimeout(tick, 90_000).unref?.();
  setInterval(tick, 1_800_000).unref?.();
}
