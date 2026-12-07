// THE LEADER, AS DATA (mockup 124, round six; design/LEADER-124-BUILD.md).
// Pure functions from GET /api/leader/growth to what each screen draws: the
// cap, the line to try, the ask, the rows of blocks per strand, the fan, the
// look back and the work list. Every word on a screen that depends on data is
// made here, so the screens only lay it out and the words can be pinned in
// plain node (growthModel.test.js). A thing the server did not send is
// absent, never invented.

export const STRANDS = { say: 'Communicating', grow: 'Developing people', steer: 'Setting direction', stand: 'Presence' };
export const ORDER = ['say', 'grow', 'steer', 'stand'];
export const KIND_WORDS = { landed: 'landed', half: 'half landed', flat: 'fell flat', reh: 'rehearsed' };
export const KIND_SAID = { landed: 'landed', half: 'half landed', flat: 'fell flat' };

// the guide (phone 0): the five steps, how to get the most from them, and
// what each part of leading holds
export const STEPS = [
  ['Pick a focus', 'Two weeks on one skill. He suggests where to start, and you can pick another.'],
  ['Try one line at work each day', 'He names a good moment for it, from what he knows of your week.'],
  ['Tap how it went, or just tell Nova', 'Landed, Half or Fell flat. Each try adds a block to your row.'],
  ['Rehearse first when it is hard', 'He plays the other person, so the words are ready when you need them.'],
  ['Look back every four weeks', 'He proposes what is next and you decide. Old focuses come back for one try, so they keep.'],
];
export const HOLDS = {
  say: 'Saying it clearly, listening before telling, feedback both ways.',
  grow: 'Coaching, handing work over and not taking it back, recognition.',
  steer: 'Where we are heading, making the call, following through.',
  stand: 'Staying steady, keeping your word, making it safe to speak up.',
};
// how you lead: six styles, in a fixed order so a month can be compared with the last
export const STYLES = [['telling', 'Telling'], ['pace', 'Setting the pace'], ['coaching', 'Coaching'], ['asking', 'Asking the team'], ['vision', 'Vision'], ['harmony', 'Keeping harmony']];
// the rehearsal's pressure dial
export const LEVELS = ['Easy', 'Realistic', 'Tough'];
export const LEVEL_LINES = ['Pushes back once.', 'Pushes back and repeats the ask.', 'Interrupts and holds the line.'];

const DAY = 86400000;
const isStrand = (s) => ORDER.includes(s);

/** 'YYYY-MM-DD' (or an ISO stamp) as a local calendar date. */
export function dayOf(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3]);
}
/** Whole days from `a` to `b`, by calendar date. */
export function daysBetween(a, b) {
  const x = dayOf(a), y = dayOf(b);
  if (!x || !y) return null;
  return Math.round((y - x) / DAY);
}
/** The local calendar day of a date or a UTC stamp, as 'YYYY-MM-DD' (a stamp's own first ten characters are its UTC date). */
export function localDay(s) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return String(s);
  const d = new Date(s);
  if (!s || !Number.isFinite(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/** The mockup's short date: "15 Nov". */
export function short(s) {
  const d = dayOf(s);
  return d ? d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '';
}
/** A month name for "From your focus in October": a name passes through, a date becomes its month. */
export function monthWord(m) {
  const d = dayOf(m);
  if (d) return d.toLocaleDateString('en-AU', { month: 'long' });
  return String(m || '').trim();
}

export const kcls = (k) => (k === 'landed' ? 'solid' : k);
export const tries = (es) => (es || []).filter((e) => e.kind !== 'reh').length;

/** "5 tries, 1 rehearsal", in parts so the count can roll: { n, unit, reh, empty }. */
export function words(es) {
  const t = tries(es), r = (es || []).length - t;
  return {
    n: t,
    unit: t === 1 ? 'try' : 'tries',
    reh: r ? `${r} ${r === 1 ? 'rehearsal' : 'rehearsals'}` : null,
    empty: !t && !r,
  };
}
export function wordsText(es) {
  const w = words(es);
  if (w.empty) return 'Not started';
  return [w.n ? `${w.n} ${w.unit}` : null, w.reh].filter(Boolean).join(', ');
}

const VIA = { tap: 'at work', nova: 'told Nova' };
/** One line of a fanned-out row: "15 Nov, half landed, at work". */
export function fanLine(t) {
  const via = t.kind === 'reh' ? '' : `, ${VIA[t.via] || 'at work'}`;
  return `${short(t.date)}, ${KIND_WORDS[t.kind] || t.kind}${via}`;
}

/** The four rows of What you are building. Blocks run oldest to newest; the fan reads newest first. */
export function strandRows(g) {
  const S = g?.strands || {};
  return ORDER.map((s) => {
    const es = (Array.isArray(S[s]) ? S[s] : []).filter((t) => t && t.id && KIND_WORDS[t.kind])
      .slice().sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
    return {
      key: s,
      name: STRANDS[s],
      words: words(es),
      text: wordsText(es),
      blocks: es.map((t) => ({ id: t.id, kind: t.kind, cls: kcls(t.kind) })),
      fan: es.slice().reverse().map((t) => ({ id: t.id, kind: t.kind, cls: kcls(t.kind), text: fanLine(t) })),
    };
  });
}

/** The cap: today's focus with its day, or the Leader's proposal with Start / Pick another. */
export function capModel(g, pick = 0) {
  const f = g?.focus;
  if (f && !f.done && isStrand(f.strand)) {
    const of = f.of || 14;
    const day = Math.max(1, Math.min(of, f.day || 1));
    return { kind: 'focus', strand: f.strand, strandName: STRANDS[f.strand], title: f.title, day, of, frac: Math.round((day / of) * 1000) / 1000, dayText: `Day ${day} of ${of}` };
  }
  const props = (g?.proposals || []).filter((p) => p && isStrand(p.strand) && p.title);
  if (!props.length) return null;
  const i = ((pick % props.length) + props.length) % props.length;
  const p = props[i];
  return { kind: 'proposal', strand: p.strand, strandName: STRANDS[p.strand], title: p.title, catalogueId: p.catalogueId, index: i, count: props.length, sub: 'The Leader suggests starting here' };
}

/** The try block: today's line, or an old focus back for one try. Absent with no line. */
export function tryModel(g) {
  const cap = capModel(g);
  if (!cap || cap.kind !== 'focus') return null;
  const L = g.line;
  if (!L?.text) return null;
  const tapped = g.todayTry && KIND_WORDS[g.todayTry.kind] ? g.todayTry : null;
  const base = {
    text: L.text,
    quoted: `“${L.text}”`,
    tapped,
    tappedCls: tapped ? kcls(tapped.kind) : null,
    reply: tapped?.reply || null,
    skipped: !tapped && !!g.skippedToday,
    rehearse: L.rehearse?.who ? { who: L.rehearse.who, want: L.rehearse.want || '' } : null,
    how: 'Use it once today, then tap how it went.',
  };
  const R = L.returnOf;
  if (R && isStrand(R.strand)) {
    return {
      ...base, kind: 'return', label: 'Back for one try', strand: R.strand,
      old: { strand: R.strand, title: R.title, strandName: STRANDS[R.strand] },
      moment: `From your focus in ${monthWord(R.month)}. One try keeps it from fading.`,
    };
  }
  return { ...base, kind: 'today', label: 'Try this today', strand: cap.strand, moment: `Good moment: ${L.moment || 'whenever it fits today'}` };
}

/** Once a month, ask one person: the question to put, or the answer just taken. */
export function askModel(g, pick = 0) {
  const a = g?.ask;
  if (!a) return null;
  if (a.askedToday?.answer) {
    return { kind: 'asked', label: 'What they said', quoted: `“${a.askedToday.answer}”`, question: a.askedToday.question || '', receiptId: a.askedToday.receiptId || null, meta: 'Asked today. It goes in your look back.' };
  }
  const qs = (a.questions || []).filter(Boolean);
  if (!a.due || !qs.length) return null;
  const i = ((pick % qs.length) + qs.length) % qs.length;
  return { kind: 'due', label: 'This month, ask one person', question: qs[i], quoted: `“${qs[i]}”`, index: i, count: qs.length, hint: 'Someone you work with most' };
}

/** The foot of Home: what the Leader knows about work, then How this works. */
export function feetModel(g) {
  const n = (g?.work || []).length;
  return n
    ? { work: `The Leader knows ${n} ${n === 1 ? 'thing' : 'things'} about work`, quiet: null }
    : { work: null, quiet: 'The Leader has not heard anything about work yet.' };
}

/** Which strand grew most in the four weeks to `on` (most blocks), else `fallback`. */
export function grewMost(g, on, fallback) {
  const n = {};
  for (const s of ORDER) {
    for (const t of g?.strands?.[s] || []) {
      const d = daysBetween(t.date, on);
      if (d != null && d >= 0 && d <= 28) n[s] = (n[s] || 0) + 1;
    }
  }
  return ORDER.reduce((a, s) => ((n[s] || 0) > (n[a] || 0) ? s : a), isStrand(fallback) ? fallback : 'say');
}

/** The six style chips: darker means more often (lots / some / none). */
export function styleChips(counts) {
  const c = counts || {};
  const max = Math.max(0, ...STYLES.map(([k]) => Number(c[k]) || 0));
  return STYLES.map(([k, name]) => {
    const v = Number(c[k]) || 0;
    return { key: k, name, cls: !max || !v ? '' : v >= max * 0.6 ? 'lots' : 'some' };
  });
}

const SEE_K = { strength: 'A strength', blind: 'A blind spot' };
const sentence = (s) => String(s || '').trim().replace(/[.\s]+$/, '');

/** The look back: a month of him, or the honest empty state with the day it comes. */
export function lookBackModel(g) {
  const lb = g?.lookBack;
  const focusStrand = g?.focus?.strand || g?.proposals?.[0]?.strand || 'say';
  const known = g?.knownFor?.text || null;
  if (!lb || !lb.id) {
    const any = ORDER.some((s) => (g?.strands?.[s] || []).length);
    const when = lb?.nextOn ? short(lb.nextOn) : null;
    return {
      ready: false,
      strand: isStrand(focusStrand) ? focusStrand : 'say',
      empty: !any || !when
        ? 'Nothing to look back on yet. Your first try or rehearsal starts it.'
        : `Nothing to look back on yet. The Leader looks back with you on ${when}.`,
      chips: styleChips(null),
      chipsHow: 'He will see this after a few weeks of tries.',
    };
  }
  const strand = grewMost(g, lb.date || g.today, focusStrand);
  const kf = lb.knownFor || known;
  const tn = lb.thenNow?.then?.text && lb.thenNow?.now?.text ? lb.thenNow : null;
  const label = (x, first) => (x.from === 'rehearsal' ? (first ? 'Then, your first rehearsal' : 'Now, your latest') : `${first ? 'Then' : 'Now'}, ${short(x.date)}`);
  const sees = (lb.sees || []).filter((s) => s && SEE_K[s.key] && s.text).map((s) => ({ key: s.key, k: SEE_K[s.key], text: s.text, basis: s.basis || '', verdict: s.verdict || null }));
  const st = lb.style || null;
  const today = g.today;
  const answers = (g.answers || []).filter((a) => a && a.answer).slice().sort((a, b) => (a.askedAt < b.askedAt ? 1 : -1)).map((a) => {
    // the server's local day; an older server sent only the UTC stamp
    const on = a.date || localDay(a.askedAt);
    const d = daysBetween(on, today);
    return { id: a.id, quoted: `“${a.answer}”`, basis: `Asked ${d === 0 ? 'today' : short(on)}: “${a.question}”` };
  });
  // the focus he already chose to start when this one ends (it survives a reload)
  const q = g.focus && !g.focus.done && g.focus.next && isStrand(g.focus.next.strand) ? g.focus.next : null;
  const nexts = [];
  if (lb.next && isStrand(lb.next.strand)) nexts.push(lb.next);
  for (const p of g.proposals || []) if (p && isStrand(p.strand) && !nexts.some((x) => x.catalogueId === p.catalogueId)) nexts.push(p);
  return {
    ready: true,
    id: lb.id,
    strand,
    knownFor: kf ? `“${kf}”` : null,
    knownNone: 'You have not said yet. The Leader will ask once.',
    thenNow: tn ? { then: { label: label(tn.then, true), text: tn.then.text }, now: { label: label(tn.now, false), text: tn.now.text } } : null,
    seesHow: ['Tick what is true, cross what is not.', 'You choose the next focus.'],
    sees,
    chips: styleChips(st?.counts),
    style: st?.text ? { text: st.text, basis: `${sentence(st.basis) || 'From your tries'}. Darker means more often.`, verdict: st.verdict || null } : null,
    chipsHow: st?.text ? null : 'He will see this after a few weeks of tries.',
    answers,
    nexts: nexts.map((n) => ({ catalogueId: n.catalogueId, strand: n.strand, strandName: STRANDS[n.strand], title: n.title })),
    queued: q ? { catalogueId: q.catalogueId, strand: q.strand, strandName: STRANDS[q.strand], title: q.title, receiptId: q.receiptId || null } : null,
    startsLine: 'Starts when this focus ends.',
    focusActive: !!(g.focus && !g.focus.done),
  };
}

const heard = (n) => (n <= 0 ? 'heard today' : n === 1 ? 'heard yesterday' : `heard ${n} days ago`);

/** What the Leader knows about work: newest first, quiet rows fading. */
export function workModel(g) {
  const rows = (g?.work || []).filter((w) => w && w.id && w.text).map((w) => {
    const age = Number.isFinite(w.ageDays) ? w.ageDays : (daysBetween(w.heardAt, g.today) ?? 0);
    return {
      id: w.id, text: w.text, age, fading: !!w.fading, usedToday: !!w.usedToday,
      small: `${w.usedToday ? 'Used in today’s card, ' : ''}${heard(age)}${w.fading ? ', fading' : ''}`,
    };
  }).sort((a, b) => a.age - b.age);
  return { rows, hidden: g?.workHidden || 0, strand: g?.focus?.strand || 'say' };
}
export const goneLine = (text, why) => `${text}: ${why === 'sorted' ? 'sorted, off the list' : 'taken off as wrong'}.`;

// Who the scene is with when the line has no partner yet (the first day's
// line, seeded at Start, before the Leader has filled one in)
export const REHEARSE_WHO = 'someone on your team';

/**
 * The rehearsal set-up, prefilled from today's line and the focus's moves.
 * "Rehearse it first" is always there (mockup 124): a line with no partner
 * yet sets up a scene with someone on your team, wanting what the focus is
 * about.
 */
export function rehearseModel(g) {
  const L = g?.line;
  const f = g?.focus;
  if (!f || !isStrand(f.strand)) return null;
  const r = L?.rehearse?.who ? L.rehearse : { who: REHEARSE_WHO, want: f.about || '' };
  const [who, ...role] = String(r.who).split(/,\s*/);
  const moves = (Array.isArray(f.moves) ? f.moves : []).map((m) => (typeof m === 'string' ? m : m?.name)).filter(Boolean);
  return {
    who: r.who, name: who, heading: who.charAt(0).toUpperCase() + who.slice(1), role: role.join(', '), want: r.want || '',
    from: `From your focus, ${STRANDS[f.strand]}: ${f.title}`,
    moves, strand: f.strand, strandName: STRANDS[f.strand], focusId: f.id,
    how: ['Say it how you would at work.', 'Tap Ask the Leader if you get stuck.'],
  };
}

/**
 * The growth record as it stands today. A copy cached on another day (the
 * phone offline next morning, the app left open overnight) keeps the focus,
 * the rows and the look back, but drops that day's line, its tap, its skip
 * and the ask answered that day: they were yesterday's, and shown as today's
 * they would be false. The screen then shows its loading or offline state
 * for today's line instead.
 */
export function forToday(g, now = new Date()) { // now: a Date, or today as 'YYYY-MM-DD'
  if (!g || typeof g !== 'object' || !g.today) return g;
  const today = localDay(now);
  if (!today || g.today === today) return g;
  let ask = g.ask || null;
  if (ask?.askedToday) {
    const { askedToday: _gone, ...rest } = ask;
    ask = Object.keys(rest).length ? rest : null;
  }
  return { ...g, line: null, todayTry: null, skippedToday: false, ask };
}

/**
 * Which answers may draw the screen. A write's own answer carries the whole
 * view after it (`growth`), so it draws at once. A read (GET) issued before a
 * write, or while one was on the wire, may carry the state from before it,
 * so its answer is dropped when it lands late. Two writes: the later one's
 * answer is never overwritten by the earlier one's.
 */
export function readGate() {
  let epoch = 0;   // bumps when a write starts
  let pending = 0; // writes on the wire
  let seq = 0;     // the writes, numbered as they start
  let drawn = 0;   // the latest write whose answer drew
  return {
    /** A read is about to go out: its ticket. */
    issue: () => ({ epoch, clean: pending === 0 }),
    /** May this read's answer draw? Only if no write started since, nor was on the wire when it left. */
    fresh: (t) => !!t && t.clean && t.epoch === epoch,
    /** A write is going out: its number. */
    writeStart: () => { epoch += 1; pending += 1; seq += 1; return seq; },
    writeEnd: () => { pending = Math.max(0, pending - 1); },
    /** May write `n`'s answer draw? Not once a later write's has. */
    take: (n) => { if (n < drawn) return false; drawn = n; return true; },
  };
}

/** The Home box (all three Home idioms): one face, the focus strand, its title and today's line. */
export function boxFace(raw, today = null, now = new Date()) {
  const g = forToday(raw, now);
  if (g) {
    const cap = capModel(g);
    if (cap?.kind === 'focus') {
      const t = tryModel(g);
      if (t?.kind === 'return') return { strand: t.strand, label: 'Back for one try', title: t.old.title, line: t.quoted, foot: t.moment, strandName: t.old.strandName };
      return { strand: cap.strand, label: cap.strandName, title: cap.title, line: t ? t.quoted : null, foot: t ? t.moment : null, strandName: cap.strandName, chip: cap.dayText };
    }
    if (cap?.kind === 'proposal') return { strand: cap.strand, label: cap.sub, title: cap.title, line: null, foot: null, strandName: cap.strandName };
  }
  // before the growth record has loaded: the daily lead carries the same
  // title and line, when it is today's (a cached lead can be yesterday's)
  if (today?.title && today.kind === 'try' && today.date === localDay(now)) {
    return { strand: isStrand(today.strand) ? today.strand : null, label: STRANDS[today.strand] || 'Leader', title: today.title, line: today.line ? `“${today.line}”` : null, foot: today.moment ? `Good moment: ${today.moment}` : null, strandName: STRANDS[today.strand] || null };
  }
  return null;
}
