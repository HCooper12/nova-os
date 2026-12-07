// The Leader as data (src/leader/growthModel.js), pinned in plain node:
//
//   node --test src/leader/growthModel.test.js
//
// The fixture is the mockup's own invented sample (src/leader/fixture.js),
// read on a fixed day so every date word is stable.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  words, wordsText, fanLine, strandRows, capModel, tryModel, askModel, feetModel, grewMost, styleChips,
  lookBackModel, workModel, goneLine, rehearseModel, boxFace, monthWord, short, forToday, readGate,
} from './growthModel.js';
import { makeFixture, fixtureWrite } from './fixture.js';

const NOW = new Date(2026, 11, 6, 9, 0);
const month = () => makeFixture('month', NOW);

test('words: tries and rehearsals, singular and plural, and Not started', () => {
  assert.equal(wordsText([]), 'Not started');
  assert.equal(wordsText([{ kind: 'landed' }]), '1 try');
  assert.equal(wordsText([{ kind: 'landed' }, { kind: 'flat' }, { kind: 'reh' }]), '2 tries, 1 rehearsal');
  assert.equal(wordsText([{ kind: 'reh' }, { kind: 'reh' }]), '2 rehearsals');
  assert.deepEqual(words([{ kind: 'half' }]), { n: 1, unit: 'try', reh: null, empty: false });
});

test('a fanned line says the day, how it went and where; a rehearsal says nothing of where', () => {
  assert.equal(fanLine({ date: '2026-11-15', kind: 'half', via: 'tap' }), '15 Nov, half landed, at work');
  assert.equal(fanLine({ date: '2026-12-06', kind: 'landed', via: 'nova' }), '6 Dec, landed, told Nova');
  assert.equal(fanLine({ date: '2026-12-06', kind: 'reh', via: 'rehearsal' }), '6 Dec, rehearsed');
});

test('the four rows: blocks oldest to newest, the fan newest first, the counts as the mockup words them', () => {
  const rows = strandRows(month());
  assert.deepEqual(rows.map((r) => r.name), ['Communicating', 'Developing people', 'Setting direction', 'Presence']);
  assert.deepEqual(rows.map((r) => r.text), ['5 tries', '1 try', '2 tries', 'Not started']);
  assert.deepEqual(rows[0].blocks.map((b) => b.cls), ['solid', 'flat', 'half', 'solid', 'solid']);
  assert.deepEqual(rows[0].fan.map((f) => f.id), ['e5', 'e4', 'e3', 'e2', 'e1']);
  assert.equal(rows[0].fan[0].text, '2 Dec, landed, at work');
  assert.equal(rows[3].blocks.length, 0);
});

test('the cap: the focus with its day, or the proposal that cycles with Pick another', () => {
  const c = capModel(month());
  assert.equal(c.kind, 'focus');
  assert.equal(c.dayText, 'Day 6 of 14');
  assert.equal(c.strandName, 'Communicating');
  assert.equal(c.frac, 0.429);
  const d1 = makeFixture('dayone', NOW);
  assert.equal(capModel(d1).title, 'Say the hard thing early.');
  assert.equal(capModel(d1).sub, 'The Leader suggests starting here');
  assert.equal(capModel(d1, 1).strand, 'grow');
  assert.equal(capModel(d1, 4).strand, 'say');
  assert.equal(capModel({ focus: null, proposals: [] }), null);
  // a finished focus hands the cap back to the proposal
  const done = { ...month(), focus: { ...month().focus, done: true }, proposals: [{ catalogueId: 'x', strand: 'stand', title: 'Let the silence work.' }] };
  assert.equal(capModel(done).kind, 'proposal');
});

test('the try block: the line quoted, the moment, and the three after-states', () => {
  const t = tryModel(month());
  assert.equal(t.label, 'Try this today');
  assert.equal(t.quoted, '“I\'d rather raise this now while it is still small.”');
  assert.equal(t.moment, 'Good moment: your 2pm one-to-one');
  assert.equal(t.how, 'Use it once today, then tap how it went.');
  assert.equal(t.tapped, null);
  const { next } = fixtureWrite(month(), 'try', { kind: 'half' });
  const t2 = tryModel(next);
  assert.equal(t2.tappedCls, 'half');
  assert.equal(t2.reply, 'Good. Tomorrow, try it with someone senior to you.');
  const sk = tryModel({ ...month(), skippedToday: true });
  assert.equal(sk.skipped, true);
  // no moment named: the mockup's own words for that
  assert.equal(tryModel({ ...month(), line: { ...month().line, moment: null } }).moment, 'Good moment: whenever it fits today');
  // no line today: no block, never an invented one
  assert.equal(tryModel({ ...month(), line: null }), null);
  // proposing: no try block at all
  assert.equal(tryModel(makeFixture('dayone', NOW)), null);
});

test('a return day: an old focus back for one try, with the month it came from', () => {
  const t = tryModel(makeFixture('return', NOW));
  assert.equal(t.kind, 'return');
  assert.equal(t.label, 'Back for one try');
  assert.equal(t.old.title, 'Point first, then the reasons');
  assert.equal(t.old.strandName, 'Communicating');
  assert.equal(t.moment, 'From your focus in October. One try keeps it from fading.');
  assert.equal(monthWord('September'), 'September');
});

test('the ask: due with a question that changes in place, then the answer as a receipt', () => {
  const a = askModel(month());
  assert.equal(a.kind, 'due');
  assert.equal(a.label, 'This month, ask one person');
  assert.equal(a.hint, 'Someone you work with most');
  assert.equal(askModel(month(), 1).question, 'What is one thing I should keep doing?');
  assert.equal(askModel(month(), 5).index, 1);
  const { next } = fixtureWrite(month(), 'ask', { question: a.question, answer: 'Tell me sooner.' });
  const b = askModel(next);
  assert.equal(b.kind, 'asked');
  assert.equal(b.quoted, '“Tell me sooner.”');
  assert.equal(b.meta, 'Asked today. It goes in your look back.');
  assert.equal(askModel({ ask: null }), null);
});

test('the foot of Home counts what he has said about work, or says it has heard nothing', () => {
  assert.equal(feetModel(month()).work, 'The Leader knows 4 things about work');
  assert.equal(feetModel({ work: [{}] }).work, 'The Leader knows 1 thing about work');
  assert.equal(feetModel({ work: [] }).quiet, 'The Leader has not heard anything about work yet.');
});

test('the look back: the strand that grew most, the sees, the six styles, and what they told him', () => {
  const g = month();
  assert.equal(grewMost(g, g.today, 'say'), 'say');
  const m = lookBackModel(g);
  assert.equal(m.ready, true);
  assert.equal(m.knownFor, '“Someone who says the hard thing kindly, and early.”');
  assert.equal(m.thenNow.then.label, 'Then, your first rehearsal');
  assert.equal(m.thenNow.now.label, 'Now, your latest');
  assert.deepEqual(m.sees.map((s) => s.k), ['A strength', 'A blind spot']);
  assert.deepEqual(m.chips.map((c) => c.cls), ['lots', 'lots', 'some', '', '', '']);
  assert.equal(m.style.basis, 'From 8 tries. Darker means more often.');
  assert.equal(m.answers[0].basis, 'Asked 10 Nov: “What do you need from me that you are not getting?”');
  assert.deepEqual(m.nexts.map((n) => n.title), ['Ask before you answer.', 'Say where we are heading.', 'Let the silence work.']);
  // a quote from a note, not a rehearsal, never claims to be one
  const g2 = structuredClone(g);
  g2.lookBack.thenNow.then.from = 'note';
  assert.equal(lookBackModel(g2).thenNow.then.label, `Then, ${short(g2.lookBack.thenNow.then.date)}`);
});

test('Start it while a focus runs: the next focus waits, and the look back says it starts when this one ends', () => {
  const g = month();
  assert.equal(lookBackModel(g).queued, null);
  const { next, queued, undo } = fixtureWrite(g, 'focus', { catalogueId: 'grow-ask', when: 'next' });
  assert.equal(queued, true);
  assert.equal(next.focus.catalogueId, g.focus.catalogueId, 'the running focus runs on');
  const m = lookBackModel(next);
  assert.deepEqual(m.queued, { catalogueId: 'grow-ask', strand: 'grow', strandName: 'Developing people', title: 'Ask before you answer.', receiptId: m.queued.receiptId });
  assert.ok(m.queued.receiptId, 'its Undo has a receipt');
  assert.equal(m.startsLine, 'Starts when this focus ends.');
  assert.equal(lookBackModel(undo(next)).queued, null);
  // a done focus is not waited for
  const done = structuredClone(next);
  done.focus.done = true;
  assert.equal(lookBackModel(done).queued, null);
});

test('the look back before there is one: the empty line, and the day it will come once he has started', () => {
  const d1 = lookBackModel(makeFixture('dayone', NOW));
  assert.equal(d1.ready, false);
  assert.equal(d1.empty, 'Nothing to look back on yet. Your first try or rehearsal starts it.');
  assert.equal(d1.chipsHow, 'He will see this after a few weeks of tries.');
  assert.ok(d1.chips.every((c) => c.cls === ''));
  const some = { ...month(), lookBack: { due: false, nextOn: '2026-12-19' } };
  assert.equal(lookBackModel(some).empty, 'Nothing to look back on yet. The Leader looks back with you on 19 Dec.');
  assert.deepEqual(styleChips({}).map((c) => c.cls), ['', '', '', '', '', '']);
});

test('work: newest first, quiet rows fading, the row today used, and the gone line', () => {
  const w = workModel(month());
  assert.deepEqual(w.rows.map((r) => r.text), ['The new closing roster', 'Saying no when he means no', 'Coaching the new starter', 'A late delivery every Monday']);
  assert.equal(w.rows[0].small, 'Used in today’s card, heard 17 days ago, fading');
  assert.equal(workModel({ today: '2026-12-06', work: [{ id: 'a', text: 'x', heardAt: '2026-12-06', ageDays: 0 }] }).rows[0].small, 'heard today');
  assert.equal(workModel({ today: '2026-12-06', work: [{ id: 'a', text: 'x', ageDays: 1 }] }).rows[0].small, 'heard yesterday');
  assert.equal(goneLine('The new closing roster', 'sorted'), 'The new closing roster: sorted, off the list.');
  assert.equal(goneLine('The new closing roster', 'wrong'), 'The new closing roster: taken off as wrong.');
});

test('the rehearsal set-up comes from today’s line and the focus; with no partner yet, someone on your team', () => {
  const r = rehearseModel(month());
  assert.equal(r.name, 'Dana');
  assert.equal(r.heading, 'Dana');
  assert.equal(r.role, 'your manager');
  assert.equal(r.from, 'From your focus, Communicating: Say the hard thing early.');
  assert.deepEqual(r.moves, ['Say the no first', 'Offer what you can do', 'Hold the silence']);
  // the first day's seeded line has no partner yet: the set-up still opens
  const seed = rehearseModel({ ...month(), line: { ...month().line, rehearse: null } });
  assert.equal(seed.who, 'someone on your team');
  assert.equal(seed.name, 'someone on your team');
  assert.equal(seed.heading, 'Someone on your team');
  assert.equal(seed.role, '');
  assert.equal(seed.want, month().focus.about, 'the want is what the focus is about');
  assert.deepEqual(seed.moves, r.moves);
  // a line with no line at all still sets up from the focus; no focus, nobody to play
  assert.equal(rehearseModel({ ...month(), line: null }).who, 'someone on your team');
  assert.equal(rehearseModel({ ...month(), focus: null }), null);
});

test('the Home box: the focus strand, its title and today’s line; the proposal before a focus', () => {
  const f = boxFace(month(), null, NOW);
  assert.equal(f.strand, 'say');
  assert.equal(f.title, 'Say the hard thing early.');
  assert.equal(f.line, '“I\'d rather raise this now while it is still small.”');
  assert.equal(boxFace(makeFixture('dayone', NOW), null, NOW).label, 'The Leader suggests starting here');
  assert.equal(boxFace(makeFixture('return', NOW), null, NOW).title, 'Point first, then the reasons');
  assert.equal(boxFace(null, { kind: 'try', date: '2026-12-06', title: 'T', line: 'L', strand: 'grow' }, NOW).strand, 'grow');
  assert.equal(boxFace(null, { kind: 'idea', title: 'T' }, NOW), null);
  assert.equal(boxFace(null, null, NOW), null);
});

test('a growth record cached yesterday never shows yesterday\'s line, tap or answer as today\'s', () => {
  const g = month(); // read on 6 Dec
  const tapped = { ...g, todayTry: { id: 'x', kind: 'landed', via: 'tap', reply: 'Invented reply.' }, skippedToday: true, ask: { askedToday: { id: 'a', question: 'Q?', answer: 'Invented answer.' } } };
  const MORNING = new Date(2026, 11, 7, 7, 30); // next morning, offline
  const next = forToday(tapped, MORNING);
  assert.equal(next.line, null);
  assert.equal(next.todayTry, null);
  assert.equal(next.skippedToday, false);
  assert.equal(next.ask, null);
  assert.equal(next.focus, tapped.focus, 'the focus, rows and look back stay');
  assert.equal(next.strands, tapped.strands);
  assert.equal(tryModel(next), null, 'no line to try is drawn from yesterday');
  assert.equal(askModel(next), null);
  const box = boxFace(tapped, null, MORNING);
  assert.equal(box.title, 'Say the hard thing early.');
  assert.equal(box.line, null, 'the Home box drops yesterday\'s line');
  assert.equal(box.foot, null);
  // a due ask keeps its questions; only the answer of that day goes
  const due = forToday({ ...g, ask: { due: true, questions: ['Q1?'], askedToday: { id: 'a', answer: 'x' } } }, MORNING);
  assert.deepEqual(due.ask, { due: true, questions: ['Q1?'] });
  // today's own copy is untouched; the day can be handed in as a date string
  assert.equal(forToday(tapped, NOW), tapped);
  assert.equal(forToday(tapped, '2026-12-06'), tapped);
  assert.equal(forToday(tapped, '2026-12-07').line, null);
  // and a cached daily lead from yesterday does not stand in either
  assert.equal(boxFace(null, { kind: 'try', date: '2026-12-06', title: 'T', line: 'L', strand: 'grow' }, MORNING), null);
  assert.equal(forToday(null, MORNING), null);
});

test('fixture writes undo exactly', () => {
  const g = month();
  const { next, undo } = fixtureWrite(g, 'try', { kind: 'landed' });
  assert.equal(strandRows(next)[0].text, '6 tries');
  assert.equal(strandRows(undo(next))[0].text, '5 tries');
  const w = fixtureWrite(g, 'work', { id: 'w2' });
  assert.equal(workModel(w.next).rows.length, 3);
  assert.equal(workModel(w.undo(w.next)).rows.length, 4);
});

test('"Asked today" is his local day: an answer before 10am AEST is today, not the UTC yesterday', () => {
  const g = { ...month(), today: '2026-12-06' };
  // 07:30 on 6 Dec in Brisbane is 21:30 on 5 Dec in UTC; the server sends the local date
  g.answers = [{ id: 'a9', question: 'What is one thing I should keep doing?', answer: 'Invented answer.', askedAt: '2026-12-05T21:30:00.000Z', date: '2026-12-06' }];
  assert.equal(lookBackModel(g).answers[0].basis, 'Asked today: “What is one thing I should keep doing?”');
  g.answers = [{ ...g.answers[0], date: '2026-12-04' }];
  assert.equal(lookBackModel(g).answers[0].basis, 'Asked 4 Dec: “What is one thing I should keep doing?”');
  // an older server sent only the stamp: its local day, never its UTC date
  const stamp = new Date(2026, 11, 6, 7, 30).toISOString();
  g.answers = [{ id: 'a9', question: 'What is one thing I should keep doing?', answer: 'Invented answer.', askedAt: stamp }];
  assert.equal(lookBackModel(g).answers[0].basis, 'Asked today: “What is one thing I should keep doing?”');
});

test('the hook hands every screen the record as it stands today', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('./useGrowth.js', import.meta.url), 'utf8');
  assert.match(src, /const g = useMemo\(\(\) => forToday\(st\.g, day\), \[st\.g, day\]\);/);
  assert.match(src, /return \{ g, error: st\.error/);
});

test('a read that left before a write never draws over the write\'s answer', () => {
  const gate = readGate();
  // the minute beat's read leaves, then he taps Landed
  const beat = gate.issue();
  assert.equal(gate.fresh(beat), true);
  const n = gate.writeStart();
  const during = gate.issue(); // a read on his return, while the tap is on the wire
  gate.writeEnd();
  assert.equal(gate.take(n), true, 'the write\'s own answer draws');
  assert.equal(gate.fresh(beat), false, 'the read from before the tap is dropped when it lands');
  assert.equal(gate.fresh(during), false, 'so is one that left while the tap was on the wire');
  assert.equal(gate.fresh(gate.issue()), true, 'a read after the write draws');
  // two taps: the later answer is never overwritten by the earlier one
  const a = gate.writeStart();
  const b = gate.writeStart();
  gate.writeEnd(); gate.writeEnd();
  assert.equal(gate.take(b), true);
  assert.equal(gate.take(a), false);
  assert.equal(gate.fresh(null), false);
});

test('the hook draws a write from its own answer and drops reads older than a write', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('./useGrowth.js', import.meta.url), 'utf8');
  assert.match(src, /if \(r\?\.growth && typeof r\.growth === 'object'\) \{ if \(gate\.current\.take\(n\)\) draw\(r\.growth\); \} else await load\(\);/);
  assert.match(src, /if \(!gate\.current\.fresh\(ticket\)\) return gRef\.current;/);
  assert.match(src, /if \(cur && gate\.current\.fresh\(cur\.ticket\)\) return cur\.p;/);
  assert.doesNotMatch(src, /if \(inFlight\.current\) return inFlight\.current;/, 'no read from before a write is reused');
});
