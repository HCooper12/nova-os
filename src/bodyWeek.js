// THE BODY MAP, THIS WEEK (mockup 137, his yes 13 Dec 2026). One pure model
// for both Home idioms: the figure on Train's "Hard sets this week" card,
// the Last worked card under it, and the sheet a tapped muscle opens.
//
// Every number is one the server already counted: this week's credited sets
// and his ranges from muscleWeek (server/lib/muscleWeek.js), the bars from
// `volume`, when each muscle last did hard work from `lastWorked`
// (server/lib/lastWorked.js), and the chest's reading from `muscleParts`.
// Nothing here guesses: a muscle is FULL when its credited sets reach the
// bottom of his range, the line the bars already use, and an outline means
// the plan really adds more by Sunday.

import { MUSCLE_HEX } from './muscleHue.js';
import { formatSets, auditedRow } from './muscleCredit.js';
import { rangeFor } from './muscleTaxonomy.js';

export const BODY_GUIDE = 'bodymap';

// The order a Push, Pull or Legs day trains them; every list on the card
// reads in it, so the same muscle sits in the same place everywhere.
export const DISPLAY_ORDER = ['Chest', 'Front Delts', 'Side Delts', 'Triceps', 'Lats', 'Upper Back', 'Biceps', 'Rear Delts',
  'Forearms', 'Traps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Adductors', 'Abs', 'Lower Back', 'Abductors'];
const rank = (m) => { const i = DISPLAY_ORDER.indexOf(m); return i < 0 ? 99 : i; };
export const inBodyOrder = (list) => [...(list || [])].sort((a, b) => rank(a) - rank(b));

export const LEG_MUSCLES = ['Quads', 'Hamstrings', 'Glutes', 'Calves', 'Adductors', 'Abductors'];
const REGION = {
  'Front Delts': 'shoulders', 'Side Delts': 'shoulders', 'Rear Delts': 'shoulders',
  Biceps: 'arms', Triceps: 'arms', Forearms: 'arms',
  Lats: 'back', 'Upper Back': 'back', Traps: 'back', 'Lower Back': 'back',
  Chest: 'chest', Abs: 'core',
  Quads: 'legs', Hamstrings: 'legs', Glutes: 'legs', Calves: 'legs', Adductors: 'legs', Abductors: 'legs',
};
const REGION_ORDER = ['shoulders', 'arms', 'back', 'chest', 'legs', 'core'];

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
export const countWord = (n) => (n >= 0 && n < WORDS.length ? WORDS[n] : String(n));
const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const lowFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);
export const andList = (xs) => (xs.length < 2 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const hueOf = (m) => MUSCLE_HEX[m] || 'var(--nv-ink50)';

// ------------------------------------------------------------- dates --
const atNoon = (iso) => new Date(`${iso}T12:00:00`);
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', o).format(d);
const wkd = (d) => fmt(d, { weekday: 'short' });
const wkdLong = (d) => fmt(d, { weekday: 'long' });
const dayMon = (d) => `${d.getDate()} ${fmt(d, { month: 'short' })}`;
// the clock as his phone shows it in the mockup: 8:05, 11:48, 13:46
export const clock = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "7 to 13 Dec", or "28 Dec to 3 Jan" across a month. */
export function weekRange(start, end) {
  if (!start || !end) return '';
  const a = atNoon(start), b = atNoon(end);
  return a.getMonth() === b.getMonth() ? `${a.getDate()} to ${dayMon(b)}` : `${dayMon(a)} to ${dayMon(b)}`;
}

/** Time since a moment, as the server's lastWorked says it (20 h, 31 days, 8 weeks). */
const dayNo = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400e3;
export function agoOf(iso, now = new Date()) {
  const ms = Math.max(0, +now - Date.parse(iso));
  const hours = ms / 3600e3;
  if (hours < 48) return `${Math.round(hours)} h`;
  // past two days, the calendar's days, so the date printed beside it agrees:
  // Wednesday 06:00 read on Saturday at 22:00 is 3 days, though 88 h rounds to 4
  const days = Math.max(2, dayNo(now) - dayNo(new Date(iso)));
  if (days < 42) return `${days} days`;
  return `${Math.round(days / 7)} weeks`;
}
const FAR_MS = 7 * 86400e3;

// ------------------------------------------------------- names, plain --
// A lift's name as a sentence says it: the qualifiers that tell two
// variations apart on a list (a grip, one arm, a parenthesis) dropped, so
// "Reverse Single Arm Pec Deck Vertical Grip" reads "Reverse pec deck".
// The week sheet keeps every full name; this is only the sheet's sentence.
export function plainLift(name) {
  let s = String(name || '').trim();
  s = s.replace(/\s*\([^)]*\)\s*$/, '');
  s = s.replace(/\s+with palms facing (in|out|up|down)$/i, (_, w) => ` (palms ${w.toLowerCase()})`);
  s = s.replace(/\b(single|one)[- ]arm\b/gi, '').replace(/\b(vertical|horizontal|neutral) grip\b/gi, '');
  s = s.replace(/\bbench press\b/i, 'bench');
  s = s.replace(/\s{2,}/g, ' ').trim();
  return capFirst(lowerWords(s));
}
// lower case, except a short capital that names a thing (T-bar, EZ-bar)
const lowerWords = (s) => s.replace(/[A-Za-z]+/g, (w) => (w.length <= 3 && w === w.toUpperCase() && w.length > 1 || w === 'T' ? w : w.toLowerCase()));
const EQUIPMENT = /^(cable|dumbbell|machine|barbell|smith|band|kettlebell|ez-bar)\s+/i;
const NOUNS = [[/\b(press|bench)\b/i, 'press', 'presses'], [/\brows?\b/i, 'row', 'rows'], [/\bcurls?\b/i, 'curl', 'curls'],
  [/\b(pulldown|pull-up|pullup|chin-up)\b/i, 'pull', 'pulls'], [/\braises?\b/i, 'raise', 'raises'], [/\b(extension|pushdown)\b/i, 'extension', 'extensions']];
function nounFor(names) {
  for (const [re, one, many] of NOUNS) if (names.every((n) => re.test(n))) return names.length === 1 ? one : many;
  return names.length === 1 ? 'lift' : 'lifts';
}
const plural = (s) => (/s$/.test(s) ? s : `${s}s`);

/**
 * What a muscle's sets came from this week, as one sentence (the sheet's
 * head line): each lift that trains it directly with its sets, variations
 * of one lift gathered ("Lateral raises on cable, dumbbell and machine, 2
 * sets each: Tue 2, Wed 4, Fri 6"), then what it got at half.
 */
export function setsSentence(lines) {
  const done = (lines || []).filter((l) => l.status === 'done' && l.sets > 0);
  if (!done.length) return null;
  const direct = done.filter((l) => l.credit >= 1);
  const half = done.filter((l) => l.credit < 1);
  // direct lifts, by name, in the order he did them
  const byLift = new Map();
  for (const l of direct) {
    const name = plainLift(l.exercise);
    const e = byLift.get(name) || { name, sets: 0, entries: [] };
    e.sets += l.sets;
    e.entries.push(l);
    byLift.set(name, e);
  }
  // variations of one lift on different equipment: gathered under the lift
  const stems = new Map();
  for (const e of byLift.values()) {
    const m = EQUIPMENT.exec(e.name);
    if (!m) continue;
    const stem = e.name.slice(m[0].length).toLowerCase();
    const s = stems.get(stem) || [];
    s.push({ ...e, gear: m[1].toLowerCase() });
    stems.set(stem, s);
  }
  const pieces = [];
  const used = new Set();
  for (const e of byLift.values()) {
    if (used.has(e.name)) continue;
    const m = EQUIPMENT.exec(e.name);
    const group = m ? stems.get(e.name.slice(m[0].length).toLowerCase()) : null;
    if (group && group.length >= 2) {
      group.forEach((g) => used.add(g.name));
      const entries = group.flatMap((g) => g.entries);
      const each = entries.every((x) => x.sets === entries[0].sets) ? `, ${formatSets(entries[0].sets)} ${formatSets(entries[0].sets) === '1' ? 'set' : 'sets'} each` : '';
      const perDay = new Map();
      for (const x of entries) perDay.set(x.date, { short: x.short, n: (perDay.get(x.date)?.n || 0) + x.sets });
      const days = [...perDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => `${v.short} ${formatSets(v.n)}`).join(', ');
      pieces.push(`${plural(e.name.slice(m[0].length).toLowerCase())} on ${andList(group.map((g) => g.gear))}${each}: ${days}`);
      continue;
    }
    used.add(e.name);
    pieces.push(`${lowFirst(e.name)} ${formatSets(e.sets)}`);
  }
  let out = pieces.map((p, i) => (i === 0 ? capFirst(p) : lowFirst(p))).join(' · ');
  if (half.length) {
    const lifts = [...new Set(half.map((l) => l.exercise))];
    const value = half.reduce((s, l) => s + l.sets * l.credit, 0);
    const from = `${countWord(lifts.length)} ${nounFor(lifts)}`;
    out = out ? `${out}, and ${formatSets(value)} more at half from ${from}` : `${capFirst(formatSets(value))} at half from ${from}`;
  }
  return `${out}.`;
}

/** "Pull B today and Sunday add 12, which takes it to 16." */
export function plannedSentence(m, { today }) {
  const ahead = (m?.lines || []).filter((l) => l.status !== 'done');
  const more = (Number(m?.bySunday) || 0) - (Number(m?.done) || 0);
  if (!ahead.length || more <= 0) return null;
  const byRoutine = new Map();
  for (const l of ahead) {
    const r = byRoutine.get(l.routine) || new Set();
    r.add(l.date);
    byRoutine.set(l.routine, r);
  }
  const dayWord = (iso) => (iso === today ? 'today' : wkdLong(atNoon(iso)));
  let slots = 0;
  const parts = [...byRoutine.entries()].map(([routine, dates]) => {
    const ds = [...dates].sort();
    slots += ds.length;
    return `${routine} ${andList(ds.map(dayWord))}`;
  });
  return `${andList(parts)} ${slots === 1 ? 'adds' : 'add'} ${formatSets(more)}, which takes it to ${formatSets(m.bySunday)}.`;
}

// --------------------------------------------------------------- week --
/** Each finished session this week, in order, and what it added per muscle: [direct sets, sets at half]. */
export function weekSessions(muscleWeek) {
  const order = (muscleWeek?.days || []).map((d) => `${d.date}|${d.routine}`);
  const map = new Map();
  for (const m of muscleWeek?.muscles || []) {
    for (const l of m.lines || []) {
      if (l.status !== 'done' || !(l.sets > 0)) continue;
      const key = `${l.date}|${l.routine}`;
      const s = map.get(key) || { key, date: l.date, short: l.short, routine: l.routine, add: {} };
      const a = s.add[m.muscle] || [0, 0];
      if (l.credit >= 1) a[0] += l.sets; else a[1] += l.sets;
      s.add[m.muscle] = a;
      map.set(key, s);
    }
  }
  const at = (k) => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  return [...map.values()]
    .sort((a, b) => (a.date === b.date ? at(a.key) - at(b.key) : a.date < b.date ? -1 : 1))
    .map((s) => ({ ...s, label: `${s.short} ${dayMon(atNoon(s.date))} · ${s.routine}` }));
}

/** The day line at rest: "Four sessions so far, Tuesday to Friday". */
export function restLine(sessions) {
  const n = sessions.length;
  if (!n) return 'No sessions yet this week';
  const first = wkdLong(atNoon(sessions[0].date));
  const last = wkdLong(atNoon(sessions[n - 1].date));
  if (n === 1) return `One session so far, ${first}`;
  if (first === last) return `${capFirst(countWord(n))} sessions so far, all on ${first}`;
  return `${capFirst(countWord(n))} sessions so far, ${first} to ${last}`;
}

/** Credited sets per muscle after the first n sessions: { muscle: [direct, half] }. */
export function stateAt(sessions, n) {
  const st = {};
  for (const s of sessions.slice(0, n)) {
    for (const [g, [a, b]] of Object.entries(s.add)) { const x = st[g] || [0, 0]; st[g] = [x[0] + a, x[1] + b]; }
  }
  return st;
}
const credited = (pair) => (pair ? pair[0] + pair[1] / 2 : 0);

// ----------------------------------------------------------- the card --
/**
 * The card's model, or null when the overview has no week to draw.
 * `seen` is his guides list (src/guides.js).
 */
export function bodyWeekView({ overview: o, now = new Date(), seen = [] } = {}) {
  const w = o?.muscleWeek;
  if (!w || !Array.isArray(w.muscles)) return null;
  const byMuscle = new Map(w.muscles.map((m) => [m.muscle, m]));
  const target = (g) => Number(byMuscle.get(g)?.low) || 0;
  const sessions = weekSessions(w);
  const rest = {};
  for (const m of w.muscles) rest[m.muscle] = [Number(m.focusDone) || 0, Number(m.accDone) || 0];
  const plannedSet = new Set(w.muscles.filter((m) => (Number(m.bySunday) || 0) > (Number(m.done) || 0) + 1e-9).map((m) => m.muscle));
  // a fill is credited sets over his target, never past full
  const fracOf = (st) => (g) => { const t = target(g); return t ? Math.min(1, credited(st[g]) / t) : 0; };
  const bars = (o.volume || []).slice(0, 6).map((v) => ({
    muscle: v.muscle,
    hue: hueOf(v.muscle),
    goal: !!v.goalMuscle,
    target: Number(v.target) || 0,
    rest: [v.direct == null ? Number(v.sets) || 0 : Number(v.direct) || 0, Number(v.indirect) || 0],
    sets: Number(v.sets) || 0,
    live: Number(v.live) || 0,
  }));
  return {
    range: weekRange(w.start, w.end),
    guide: !(seen || []).includes(BODY_GUIDE),
    sessions,
    startLine: w.start ? fmt(atNoon(w.start), { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '') : '',
    restLine: restLine(sessions),
    rest,
    fracAt: (st) => fracOf(st),
    frac: fracOf(rest),
    planned: plannedSet,
    bars,
    barAt: (st, b) => (st === rest ? b.rest : st[b.muscle] || [0, 0]),
    target,
    hasWeek: true,
    today: w.today || localISO(now),
  };
}

// -------------------------------------------------------- last worked --
/** The Last worked card: newest first, one line joining them. */
export function lastWorkedView(lw, { now = new Date(), deload = null } = {}) {
  if (!lw || !Array.isArray(lw.groups)) return null;
  const legs = lw.legs || null;
  const rows = lw.groups.map((g) => {
    const at = new Date(g.at);
    const far = +now - +at >= FAR_MS;
    const day = atNoon(g.date);
    const when = far ? `${wkd(day)} ${dayMon(day)}` : `${wkd(day)} ${dayMon(day)}, ${clock(at)}`;
    const muscles = inBodyOrder(g.muscles).map((m) => ({ name: m, hue: hueOf(m) }));
    const row = { key: `${g.date}|${g.routine || ''}`, title: g.routine ? `${when} · ${g.routine}` : when, ago: agoOf(g.at, now), far, muscles };
    if (legs && g.date === legs.lastOn && g.muscles.some((m) => LEG_MUSCLES.includes(m))) row.legs = legsFact(legs);
    return row;
  });
  const never = lw.never?.muscles?.length
    ? `Not in your log since it began on ${dayMon(atNoon(lw.never.since))}: ${inBodyOrder(lw.never.muscles).map((m) => m.toLowerCase()).join(', ')}.`
    : null;
  const whole = deload?.advise && deload.plain ? deload.plain
    : deload && !deload.advise && /steady/.test(deload.reason || '') ? 'Recovery looks steady on your baseline.' : null;
  return { asOf: lw.asOf ? `hard sets, as of ${clock(new Date(lw.asOf))}` : 'hard sets', rows, never, neverMuscles: lw.never?.muscles || [], whole };
}

/** The legs, said plainly, and the question that goes to Coach. */
export function legsFact(legs) {
  const goal = legs.goal || {};
  const goalMuscles = goal.muscles || [];
  const regions = REGION_ORDER.filter((r) => goalMuscles.some((m) => REGION[m] === r));
  const legsInGoal = goalMuscles.some((m) => LEG_MUSCLES.includes(m));
  const named = /\bv[\s-]?taper\b/i.test(goal.text || '') ? 'the V-taper' : 'your goal';
  const since = legs.outOfWeekSince ? `No leg routine has been in your week since ${dayMon(atNoon(legs.outOfWeekSince))}.` : 'No leg routine is in your week.';
  const fact = regions.length && !legsInGoal ? `${since} Your goal names ${andList(regions)}.` : since;
  const lastOn = atNoon(legs.lastOn);
  const question = [
    `My last hard leg work was ${legs.routine ? `${legs.routine}, ` : ''}${wkd(lastOn)} ${dayMon(lastOn)}.`,
    legs.outOfWeekSince ? `No leg routine has been in my week since ${dayMon(atNoon(legs.outOfWeekSince))}.` : 'No leg routine is in my week.',
    regions.length ? `My goal names ${andList(regions)}.` : null,
    `Do legs fit ${named === 'your goal' ? 'my goal' : named}, and if they do, how would you put them back into my week?`,
  ].filter(Boolean).join(' ');
  // `ask` is what VoiceOver reads and a hold shows; `chip` is the question
  // itself, on Coach's own chip (mockup 144)
  return { fact, ask: `Ask Coach whether legs fit ${named}`, chip: `Do legs fit ${named}?`, question };
}

// ------------------------------------------------------------- sheets --
// A tapped muscle opens its family: the shoulder is three heads already;
// every other muscle is one part, and the chest can become two (upper, mid)
// once he says yes (server/lib/muscleParts.js).
const SHOULDERS = { key: 'shoulders', title: 'Shoulders', parts: [['Front Delts', 'FRONT', 'Front'], ['Side Delts', 'SIDE', 'Side'], ['Rear Delts', 'REAR', 'Rear']] };
export function familyOf(muscle) {
  if (SHOULDERS.parts.some(([m]) => m === muscle)) return SHOULDERS;
  return { key: muscle, title: muscle, parts: [[muscle, muscle.toUpperCase(), muscle]] };
}

// which way a chest lift points: an incline press trains the upper chest
// (src/muscleAudit.js patterns, as checked on 15 Oct)
const chestPart = (exerciseId) => (/incline/.test(auditedRow(exerciseId)?.pattern || '') ? 'upper' : 'mid');

/** The chest read as upper and mid from this week's done lines. */
export function chestSplit(m) {
  const done = (m?.lines || []).filter((l) => l.status === 'done' && l.credit >= 1 && l.sets > 0);
  const out = { upper: { sets: 0, lifts: new Set() }, mid: { sets: 0, lifts: new Set() } };
  for (const l of done) { const p = out[chestPart(l.exerciseId)]; p.sets += l.sets; p.lifts.add(l.exercise); }
  return { upper: { sets: out.upper.sets, lifts: [...out.upper.lifts] }, mid: { sets: out.mid.sets, lifts: [...out.mid.lifts] } };
}

/** The proposal's reasons, from his own lifts: "Your two incline presses would count…". */
export function splitReason(split) {
  const { upper, mid } = split;
  if (!upper.lifts.length && !mid.lifts.length) return null;
  const name = (n) => plainLift(n).replace(/\s*\bchest\b/i, '').toLowerCase();
  const up = upper.lifts.length === 1 ? `Your ${name(upper.lifts[0])}` : `Your ${countWord(upper.lifts.length)} incline presses`;
  const md = mid.lifts.length === 1 ? `the ${name(mid.lifts[0])}` : `the other ${countWord(mid.lifts.length)}`;
  // with no incline lift, every chest lift counts for the mid: said from the real count
  const allMid = mid.lifts.length === 1 ? `Your ${name(mid.lifts[0])}` : `Your ${countWord(mid.lifts.length)} chest lifts`;
  const first = upper.lifts.length && mid.lifts.length ? `${up} would count for the upper chest and ${md} for the mid.`
    : upper.lifts.length ? `${up} would count for the upper chest.` : `${allMid} would count for the mid chest.`;
  return { first, upper: formatSets(upper.sets), mid: formatSets(mid.sets) };
}

/** The sheet for one tapped muscle. */
export function partSheetView(muscle, { overview: o, parts = {}, now = new Date() } = {}) {
  const fam = familyOf(muscle);
  const w = o?.muscleWeek;
  const byMuscle = new Map((w?.muscles || []).map((m) => [m.muscle, m]));
  const lastOf = new Map();
  // the server sends null when it failed to build the history: that is not "no sets"
  const lastKnown = Array.isArray(o?.lastWorked?.groups);
  for (const g of o?.lastWorked?.groups || []) for (const m of g.muscles) if (!lastOf.has(m)) lastOf.set(m, g);
  const today = w?.today || localISO(now);
  const heads = fam.parts.map(([g, chip, label]) => {
    const m = byMuscle.get(g);
    const done = Number(m?.done) || 0;
    // a muscle his goal does not name and his week has not touched is absent
    // from muscleWeek: it reads against the same default range the server gives it
    const [defLow, defHigh] = rangeFor(g);
    const target = Number(m?.low) || defLow;
    const last = lastOf.get(g);
    const when = last ? (() => {
      const at = new Date(last.at);
      const near = +now - +at < 6 * 86400e3;
      return `${near ? `${wkd(at)} ${clock(at)}` : `${wkd(atNoon(last.date))} ${dayMon(atNoon(last.date))}`} · ${agoOf(last.at, now)} ago`;
    })() : lastKnown ? 'No hard sets on record' : 'Last worked could not be read';
    return {
      muscle: g,
      chip,
      label,
      hue: hueOf(g),
      done,
      doneText: formatSets(done),
      target,
      frac: target ? Math.min(1, done / target) : 0,
      ok: target > 0 && done >= target,
      range: m && m.low != null && m.high != null ? `range ${m.low}–${m.high}` : m ? null : `range ${defLow}–${defHigh}`,
      when,
      sentence: setsSentence(m?.lines),
      next: m ? plannedSentence(m, { today }) : null,
    };
  });
  const views = ['front', 'back'].filter((v) => fam.parts.some(([g]) => VIEW_OF[g]?.includes(v)));
  let chest = null;
  if (fam.key === 'Chest') {
    const split = chestSplit(byMuscle.get('Chest'));
    const reason = splitReason(split);
    const answer = parts?.Chest?.answer || null;
    chest = { split, reason, answer, recordId: parts?.Chest?.recordId || null, at: parts?.Chest?.at || null };
  }
  const isSplit = chest?.answer === 'yes';
  return {
    key: fam.key,
    title: fam.title,
    sub: fam.parts.length === 3 ? 'Three heads · this week'
      : fam.key === 'Chest' ? (isSplit ? 'Two parts · this week' : 'One part so far · this week') : 'This week',
    heads,
    chips: isSplit
      ? ['upper', 'mid'].map((k) => {
        // the chest holds the target, a part has none of its own: both chips
        // fill with the chest's progress to it (mockup 137's two full chips
        // are his chest at its target), never full on a week without sets
        const n = chest.split[k].sets;
        return { key: k, chip: k.toUpperCase(), hue: hueOf('Chest'), frac: heads[0].frac, small: `${formatSets(n)} ${formatSets(n) === '1' ? 'set' : 'sets'}` };
      })
      : heads.map((h) => ({ key: h.muscle, chip: h.chip, hue: h.hue, frac: h.frac, ok: h.ok, small: h.ok ? null : `${h.doneText} of ${h.target}` })),
    only: fam.parts.map(([g]) => g),
    views: views.length ? views : ['front'],
    crop: fam.key === 'shoulders' || fam.key === 'Chest' ? '14 30 72 56' : null,
    chest,
    split: isSplit,
  };
}

// which side of the figure draws each muscle (src/bodyRegions.js)
const VIEW_OF = {
  Chest: ['front'], 'Front Delts': ['front'], 'Side Delts': ['front', 'back'], 'Rear Delts': ['back'],
  Biceps: ['front'], Triceps: ['back'], Forearms: ['front', 'back'], Abs: ['front'],
  Lats: ['back'], 'Upper Back': ['back'], Traps: ['back'], 'Lower Back': ['back'],
  Glutes: ['back'], Quads: ['front'], Adductors: ['front'], Hamstrings: ['back'], Calves: ['back'],
};

/**
 * The tight box of one region's outline (the M, L, Q and Z commands
 * src/bodyRegions.js draws with), worked out from the curve itself rather
 * than measured, so the level inside each muscle is placed with no layout
 * read. Matches SVG getBBox for these paths.
 */
export function pathBBox(d) {
  const tok = String(d || '').match(/[MLQZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '';
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (px, py) => { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; };
  const num = () => Number(tok[i++]);
  const ext = (p0, p1, p2) => {
    const den = p0 - 2 * p1 + p2;
    if (!den) return null;
    const t = (p0 - p1) / den;
    return t > 0 && t < 1 ? (1 - t) * (1 - t) * p0 + 2 * (1 - t) * t * p1 + t * t * p2 : null;
  };
  while (i < tok.length) {
    if (/^[MLQZ]$/i.test(tok[i])) cmd = tok[i++].toUpperCase();
    if (cmd === 'M') { x = num(); y = num(); sx = x; sy = y; add(x, y); cmd = 'L'; }
    else if (cmd === 'L') { x = num(); y = num(); add(x, y); }
    else if (cmd === 'Q') {
      const cx = num(), cy = num(), ex = num(), ey = num();
      const tx = ext(x, cx, ex), ty = ext(y, cy, ey);
      if (tx != null) add(tx, y);
      if (ty != null) add(x, ty);
      // the extreme's other coordinate does not widen the box on its own axis
      if (tx != null) { const t = (x - cx) / (x - 2 * cx + ex); add(tx, (1 - t) * (1 - t) * y + 2 * (1 - t) * t * cy + t * t * ey); }
      if (ty != null) { const t = (y - cy) / (y - 2 * cy + ey); add((1 - t) * (1 - t) * x + 2 * (1 - t) * t * cx + t * t * ex, ty); }
      x = ex; y = ey; add(x, y);
    } else if (cmd === 'Z') { x = sx; y = sy; if (i < tok.length && !/^[MLQZ]$/i.test(tok[i])) i++; }
    else i++;
  }
  return x0 === Infinity ? { x: 0, y: 0, width: 0, height: 0 } : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
