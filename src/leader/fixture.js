// INVENTED DATA, FOR LOOKING AT THE LEADER WITHOUT A SERVER. Never his.
//
// The approved mockup 124's own sample content, shaped as the GET
// /api/leader/growth contract (design/LEADER-124-BUILD.md), so the screens
// can be photographed against the mockup frame for frame before the server
// half exists. Off unless asked for: localStorage `novaos.leaderFixture` =
// guide | dayone | month | return. Writes act on this copy in memory only.

const DAY = 86400000;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function fixtureKind() {
  try {
    const k = localStorage.getItem('novaos.leaderFixture');
    return ['guide', 'dayone', 'month', 'return'].includes(k) ? k : null;
  } catch { return null; }
}

const QUESTIONS = [
  'What is one thing I could do that would help you more?',
  'What is one thing I should keep doing?',
  'What is one thing I should stop doing?',
  'What would make it easier to tell you bad news?',
];
const PROPOSALS = [
  { catalogueId: 'say-early', strand: 'say', title: 'Say the hard thing early.', about: 'Raise it while it is still small.' },
  { catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.', about: 'Let them try first.' },
  { catalogueId: 'steer-heading', strand: 'steer', title: 'Say where we are heading.', about: 'One thing that matters this week.' },
  { catalogueId: 'stand-silence', strand: 'stand', title: 'Let the silence work.', about: 'Pause before you fill it.' },
];
const LINES = {
  'say-early': 'I\'d rather raise this now while it is still small.',
  'grow-ask': 'What would you try first?',
  'steer-heading': 'Here is the one thing that matters this week.',
  'stand-silence': 'Let me think about that for a second.',
};

export function makeFixture(kind, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const ago = (n) => iso(new Date(today - n * DAY));
  const t = (id, strand, d, kind2, via = 'tap') => ({ id, date: ago(d), kind: kind2, via, focusId: strand === 'say' ? 'f1' : 'f0' });
  const fresh = kind === 'guide' || kind === 'dayone';
  const g = {
    ok: true,
    today: iso(today),
    fixture: true,
    guideSeen: kind !== 'guide',
    focus: fresh ? null : {
      id: 'f1', catalogueId: 'say-early', strand: 'say', title: 'Say the hard thing early.', about: 'Raise it while it is still small.',
      day: 6, of: 14, startedAt: ago(5), done: false,
      moves: ['Say the no first', 'Offer what you can do', 'Hold the silence'],
    },
    // with a focus running, the others stand by for the look back's Pick another
    proposals: fresh ? PROPOSALS : PROPOSALS.slice(1),
    line: fresh ? null : kind === 'return'
      ? { date: iso(today), text: 'Here is the short version.', moment: null, why: '', returnOf: { focusId: 'f0', title: 'Point first, then the reasons', strand: 'say', month: ago(56) }, rehearse: { who: 'Dana, your manager', want: 'To say no to extra cover tonight, and have it hold.' } }
      : { date: iso(today), text: LINES['say-early'], moment: 'your 2pm one-to-one', why: '', returnOf: null, rehearse: { who: 'Dana, your manager', want: 'To say no to extra cover tonight, and have it hold.' } },
    todayTry: null,
    skippedToday: false,
    strands: fresh ? { say: [], grow: [], steer: [], stand: [] } : {
      say: [t('e1', 'say', 21, 'landed'), t('e2', 'say', 17, 'flat'), t('e3', 'say', 13, 'half'), t('e4', 'say', 9, 'landed'), t('e5', 'say', 4, 'landed')],
      grow: [t('e6', 'grow', 15, 'half')],
      steer: [t('e7', 'steer', 19, 'landed'), t('e8', 'steer', 8, 'half')],
      stand: [],
    },
    ask: fresh || kind === 'return' ? null : { due: true, questions: QUESTIONS },
    answers: fresh ? [] : [{ id: 'a0', question: 'What do you need from me that you are not getting?', answer: 'A few minutes with you before a busy week, to plan it together.', askedAt: ago(26) }],
    lookBack: fresh ? { due: false, nextOn: null } : {
      id: 'lb1', date: iso(today),
      knownFor: 'Someone who says the hard thing kindly, and early.',
      thenNow: {
        then: { text: 'I get it, and I\'m sorry, I just think maybe if we split it we might not finish either one.', date: ago(20), from: 'rehearsal' },
        now: { text: 'If we split, neither gets finished. I can give you the front half done by nine.', date: ago(1), from: 'rehearsal' },
      },
      sees: [
        { key: 'strength', text: 'You put the point first now, before the reasons.', basis: 'From 3 tries that landed', verdict: null },
        { key: 'blind', text: 'When someone pushes, you add an apology and the point gets argued.', basis: 'From 2 tries that half landed or fell flat', verdict: null },
      ],
      style: { counts: { telling: 3, pace: 3, coaching: 1, asking: 0, vision: 0, harmony: 0 }, text: 'You mostly set the pace yourself. With the newest person, coaching may land better.', basis: 'From 8 tries', verdict: null },
      next: { catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.' },
    },
    knownFor: fresh ? null : { text: 'Someone who says the hard thing kindly, and early.', at: ago(30) },
    // the mockup's four things heard, on its own dates
    work: fresh ? [] : [
      ['w1', 'The new closing roster', '2026-11-19', true],
      ['w2', 'Saying no when he means no', '2026-11-15', false],
      ['w3', 'Coaching the new starter', '2026-11-08', false],
      ['w4', 'A late delivery every Monday', '2026-11-04', false],
    ].map(([id, text, at, used]) => {
      const [y, m, d] = at.split('-').map(Number);
      const age = Math.round((today - new Date(y, m - 1, d)) / DAY);
      return { id, text, heardAt: at, ageDays: age, fading: age >= 14, usedToday: used };
    }),
    workHidden: 0,
  };
  return g;
}

// THE SCRIPTED SCENE (the mockup's Dana), so a rehearsal can be looked at too
export const FIXTURE_SCENE = {
  turns: [
    'I need your team on the back dock tonight as well. We\'re short.',
    'It\'s one night. Everyone else is stretching.',
    'So you can do it, then?',
    'Fine. Front half by nine. I\'ll find cover for the dock.',
  ],
  hint: 'You\'re apologising. Say what you can do, with a time on it.',
  moveFor: (text) => (/^no\b/i.test(text) ? 'Say the no first' : /\bby nine\b|\bI can give\b/i.test(text) ? 'Offer what you can do' : null),
  debrief: {
    best: 'No, we can\'t do the dock tonight.',
    why: 'You said the no before the reason, so there was nothing to argue with.',
    landed: [{ move: 'Say the no first', quote: 'No, we can\'t do the dock tonight.' }, { move: 'Offer what you can do', quote: 'I can give you the front half done by nine.' }],
    missed: [{ move: 'Hold the silence' }],
    held: 'Dana had already told the area manager the dock would be done tonight.',
    work: 'Say the no, then count to three before you add anything.',
  },
};

/** A write on the fixture: changes the copy in memory, returns a receipt id. */
export function fixtureWrite(g, route, body) {
  const rid = `fx-${route}-${Date.now()}`;
  const next = structuredClone(g);
  let undo = null;
  if (route === 'try') {
    const strand = next.line?.returnOf?.strand || next.focus?.strand || 'say';
    const tr = { id: `tap-${Date.now()}`, date: next.today, kind: body.kind, via: 'tap', focusId: next.focus?.id };
    next.strands[strand] = [...(next.strands[strand] || []), tr];
    next.todayTry = { id: tr.id, kind: body.kind, via: 'tap', at: new Date().toISOString(), receiptId: rid, reply: 'Good. Tomorrow, try it with someone senior to you.' };
    next.skippedToday = false;
    undo = (x) => { const y = structuredClone(x); y.strands[strand] = y.strands[strand].filter((e) => e.id !== tr.id); y.todayTry = null; return y; };
  } else if (route === 'skip') {
    next.skippedToday = true;
    undo = (x) => ({ ...structuredClone(x), skippedToday: false });
  } else if (route === 'focus') {
    const p = [...PROPOSALS].find((x) => x.catalogueId === body.catalogueId) || PROPOSALS[0];
    const was = { focus: g.focus, line: g.line, proposals: g.proposals };
    if (body.when === 'next' && next.focus && !next.focus.done) {
      next.focus.next = { id: 'fq', catalogueId: p.catalogueId, strand: p.strand, title: p.title, startsOn: null, receiptId: rid };
      return { next, receiptId: rid, undo: (x) => { const y = structuredClone(x); if (y.focus) y.focus.next = null; return y; }, queued: true };
    }
    if (!next.focus || next.focus.done) {
      next.focus = { id: 'f2', catalogueId: p.catalogueId, strand: p.strand, title: p.title, about: p.about, day: 1, of: 14, startedAt: next.today, done: false, moves: [] };
      next.line = { date: next.today, text: LINES[p.catalogueId], moment: null, why: '', returnOf: null, rehearse: null };
      next.proposals = [];
    }
    undo = (x) => ({ ...structuredClone(x), ...structuredClone(was) });
  } else if (route === 'ask') {
    next.ask = { askedToday: { id: 'a1', question: body.question, answer: body.answer, receiptId: rid } };
    next.answers = [{ id: 'a1', question: body.question, answer: body.answer, askedAt: next.today }, ...next.answers];
    const was = g.ask;
    undo = (x) => { const y = structuredClone(x); y.ask = was; y.answers = y.answers.filter((a) => a.id !== 'a1'); return y; };
  } else if (route === 'verdict') {
    const set = (x, v) => {
      const y = structuredClone(x);
      if (body.key === 'style') { if (y.lookBack.style) y.lookBack.style.verdict = v; } else y.lookBack.sees = y.lookBack.sees.map((s) => (s.key === body.key ? { ...s, verdict: v } : s));
      return y;
    };
    const prior = body.key === 'style' ? g.lookBack?.style?.verdict : g.lookBack?.sees?.find((s) => s.key === body.key)?.verdict;
    Object.assign(next, set(g, body.verdict));
    undo = (x) => set(x, prior ?? null);
  } else if (route === 'known') {
    const was = g.knownFor;
    next.knownFor = { text: body.text, at: new Date().toISOString() };
    if (next.lookBack?.id) next.lookBack.knownFor = body.text;
    undo = (x) => ({ ...structuredClone(x), knownFor: was });
  } else if (route === 'guide-seen') {
    next.guideSeen = true;
  } else if (route === 'work') {
    const item = g.work.find((w) => w.id === body.id);
    next.work = next.work.filter((w) => w.id !== body.id);
    undo = (x) => { const y = structuredClone(x); if (item && !y.work.some((w) => w.id === item.id)) y.work = [...y.work, item]; return y; };
  }
  return { next, receiptId: undo ? rid : null, undo };
}
