// THE LEADER'S GROWTH LOOP (mockup 124): the catalogue, the store, the vault
// log and every pure rule. Temp data dir and temp vault BEFORE any import, so
// nothing here can touch his live data. All content is invented.
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-growth-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-growth-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const F = await import('../lib/leaderFocus.js');
const G = await import('../lib/leaderGrowth.js');

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

const focus = (id, catalogueId, startedOn) => ({ id, catalogueId, strand: F.focusById(catalogueId).strand, startedOn, at: `${startedOn}T08:00:00.000Z` });
const tri = (id, strand, date, kind = 'landed', extra = {}) => ({ id, strand, date, kind, via: 'tap', focusId: 'f1', at: `${date}T09:00:00.000Z`, ...extra });
const state = (o = {}) => ({ ...G.EMPTY_GROWTH(), ...o });

/* ------------------------------- catalogue -------------------------------- */

test('the catalogue: sixteen focuses, four per strand, frozen, every field filled', () => {
  assert.equal(F.CATALOGUE.length, 16);
  for (const s of F.STRANDS) assert.equal(F.CATALOGUE.filter((c) => c.strand === s).length, 4, s);
  assert.equal(new Set(F.CATALOGUE.map((c) => c.id)).size, 16);
  for (const c of F.CATALOGUE) {
    assert.ok(c.title && c.about && c.seed && c.moves.length >= 2, c.id);
    assert.ok(!/[\u2013\u2014]/.test(`${c.title}${c.about}${c.seed}${c.moves.join('')}`), `${c.id} carries a dash`);
  }
  assert.ok(Object.isFrozen(F.CATALOGUE) && Object.isFrozen(F.CATALOGUE[0]) && Object.isFrozen(F.CATALOGUE[0].moves));
  assert.equal(F.focusById('say-early').seed, "I'd rather raise this now while it is still small.");
  assert.deepEqual([...F.focusById('grow-handover').moves], ['Say what done looks like', 'Hand over the decision', 'Check in once']);
  assert.equal(F.focusById('nope'), null);
  assert.deepEqual([...F.DAY_ONE], ['say-early', 'grow-ask', 'steer-heading', 'stand-silence']);
  assert.deepEqual(F.STYLE_KEYS, ['telling', 'pace', 'coaching', 'asking', 'vision', 'harmony']);
  assert.equal(F.STYLES.pace, 'Setting the pace');
  assert.equal(F.ASK_QUESTIONS.length, 4);
  assert.equal(F.STRAND_NAMES.grow, 'Developing people');
});

/* --------------------------------- dates ---------------------------------- */

test('dates step over month ends and daylight saving without losing a day', () => {
  assert.equal(G.addDays('2026-01-31', 1), '2026-02-01');
  assert.equal(G.addDays('2026-10-03', 2), '2026-10-05');
  assert.equal(G.addDays('2026-12-30', 14), '2027-01-13');
  assert.equal(G.daysBetween('2026-03-01', '2026-04-05'), 35);
  assert.equal(G.daysBetween('2026-04-05', '2026-03-01'), -35);
  assert.equal(G.monthName('2026-09-14'), 'September');
});

/* --------------------------------- focus ----------------------------------- */

test('a focus counts day N of 14 and is done on the fifteenth day', () => {
  const s = state({ focuses: [focus('f1', 'say-early', '2026-12-01')] });
  assert.equal(G.focusView(s, '2026-11-30'), null, 'nothing before it starts');
  const d1 = G.focusView(s, '2026-12-01');
  assert.equal(d1.day, 1);
  assert.equal(d1.of, 14);
  assert.equal(d1.done, false);
  assert.equal(d1.title, 'Say the hard thing early.');
  assert.equal(d1.strand, 'say');
  assert.deepEqual(d1.moves, ['Name it in one sentence', 'Say why it matters', 'Ask what they see']);
  assert.equal(G.focusView(s, '2026-12-14').day, 14);
  assert.equal(G.focusView(s, '2026-12-14').done, false);
  const after = G.focusView(s, '2026-12-15');
  assert.equal(after.done, true);
  assert.equal(after.day, 14, 'a done focus reads as its last day, never day 15 of 14');
  assert.equal(G.activeFocusOf(s, '2026-12-15'), null);
});

test('a focus he switched away from ends that day, and is neither finished nor brought back', () => {
  const s = state({ focuses: [{ ...focus('f1', 'say-early', '2026-12-01'), endedOn: '2026-12-05', endedHow: 'switched' }, focus('f2', 'grow-ask', '2026-12-05')] });
  assert.equal(G.focusView(s, '2026-12-05').catalogueId, 'grow-ask');
  assert.equal(G.focusView(s, '2026-12-05').day, 1);
  assert.equal(G.focusDone(s.focuses[0], '2026-12-05'), true);
  assert.equal(G.focusEndsOn(s.focuses[0]), '2026-12-05');
  const later = state({ focuses: [...s.focuses, focus('f3', 'steer-call', '2026-12-19')] });
  assert.deepEqual([...G.finishedFocuses(later, '2027-01-01').keys()], ['grow-ask'], 'a switched focus was not finished');
  assert.notEqual(G.pickReturn(later, '2026-12-28')?.focusId, 'f1', 'and does not come back');
  assert.equal(G.pickReturn(later, '2026-12-28')?.focusId, 'f2');
});

/* ------------------------------- proposals --------------------------------- */

test('day one proposes the four in order, the first one suggested', () => {
  assert.deepEqual(G.proposalsFor(state(), '2026-12-01').map((p) => p.catalogueId), ['say-early', 'grow-ask', 'steer-heading', 'stand-silence']);
  assert.deepEqual(Object.keys(G.proposalsFor(state(), '2026-12-01')[0]), ['catalogueId', 'strand', 'title', 'about']);
});

test('after a focus: least-practised strand first, finished focuses skipped', () => {
  const s = state({
    focuses: [focus('f1', 'say-early', '2026-11-01')],
    tries: [tri('a', 'say', '2026-11-02'), tri('b', 'say', '2026-11-03'), tri('c', 'steer', '2026-11-04'), tri('d', 'grow', '2026-11-05'), tri('e', 'grow', '2026-11-06'), tri('g', 'grow', '2026-11-07')],
  });
  const p = G.proposalsFor(s, '2026-11-20');
  assert.deepEqual(p.map((x) => x.strand), ['stand', 'steer', 'say', 'grow']);
  assert.equal(p.find((x) => x.strand === 'say').catalogueId, 'say-point', 'say-early is finished, so the next one in the strand');
  assert.equal(p[0].catalogueId, 'stand-silence');
});

test('once all four in a strand are finished, the one finished longest ago comes round', () => {
  const s = state({ focuses: [
    focus('f1', 'say-point', '2026-01-01'), focus('f2', 'say-early', '2026-02-01'),
    focus('f3', 'say-listen', '2026-03-01'), focus('f4', 'say-feedback', '2026-04-01'),
  ] });
  const say = G.proposalsFor(s, '2026-06-01').find((x) => x.strand === 'say');
  assert.equal(say.catalogueId, 'say-point');
  const excluded = G.proposalsFor(s, '2026-06-01', { exclude: ['say-point'] }).find((x) => x.strand === 'say');
  assert.equal(excluded.catalogueId, 'say-early');
});

/* -------------------------------- strands ---------------------------------- */

test('every try and rehearsal sits under its strand, oldest first, in the contract shape', () => {
  const s = state({ tries: [tri('b', 'say', '2026-12-03', 'flat'), tri('a', 'say', '2026-12-01'), tri('r', 'say', '2026-12-02', 'reh', { via: 'rehearsal' }), tri('g', 'grow', '2026-12-01', 'half')] });
  const v = G.strandsView(s);
  assert.deepEqual(Object.keys(v), ['say', 'grow', 'steer', 'stand']);
  assert.deepEqual(v.say.map((t) => t.id), ['a', 'r', 'b']);
  assert.deepEqual(v.say[1], { id: 'r', date: '2026-12-02', kind: 'reh', via: 'rehearsal', focusId: 'f1' });
  assert.deepEqual(v.steer, []);
});

/* ---------------------------------- ask ------------------------------------ */

test('the ask is due after a week of focus and not again within 28 days', () => {
  const base = { focuses: [focus('f1', 'say-early', '2026-12-01')] };
  assert.equal(G.askView(state(base), '2026-12-07'), null, 'six days in');
  const due = G.askView(state(base), '2026-12-08');
  assert.equal(due.due, true);
  assert.equal(due.questions.length, 4);
  const answered = state({ ...base, answers: [{ id: 'q1', question: F.ASK_QUESTIONS[0], answer: 'Invented answer.', date: '2026-12-08', askedAt: '2026-12-08T10:00:00.000Z', receiptId: 'r1' }] });
  assert.deepEqual(G.askView(answered, '2026-12-08'), { askedToday: { id: 'q1', question: F.ASK_QUESTIONS[0], answer: 'Invented answer.', receiptId: 'r1' } });
  assert.equal(G.askView(answered, '2026-12-20'), null);
  assert.equal(G.askView(answered, '2027-01-05').due, true, '28 days on');
  assert.equal(G.askView(state(), '2026-12-20'), null, 'no focus, no ask');
});

/* ------------------------------ return days -------------------------------- */

test('an ended focus returns 7, then 21, then 49 days after it ended or last returned', () => {
  // f1 ran 1 to 14 Sep (ended 15 Sep); f2 is the focus now, started 16 Sep
  const s = state({ focuses: [focus('f1', 'say-early', '2026-09-01'), focus('f2', 'grow-ask', '2026-09-16')] });
  assert.equal(G.pickReturn(s, '2026-09-21'), null, 'six days after it ended');
  const r = G.pickReturn(s, '2026-09-22');
  assert.equal(r.focusId, 'f1');
  assert.equal(r.title, 'Say the hard thing early.');
  assert.equal(r.strand, 'say');
  assert.equal(r.month, 'September');
  // a return already chosen for today stands
  const chosen = state({ ...s, returns: [{ date: '2026-09-22', focusId: 'f1' }] });
  assert.equal(G.pickReturn(chosen, '2026-09-22').focusId, 'f1');
  // the second comes 21 days after the first return (13 Oct). f2 is done by
  // then and the focus running is f3; f2 had its own first return on 7 Oct
  const later = state({ focuses: [...s.focuses, focus('f3', 'steer-call', '2026-10-01')], returns: [{ date: '2026-09-22', focusId: 'f1' }, { date: '2026-10-07', focusId: 'f2' }] });
  assert.equal(G.pickReturn(later, '2026-10-12'), null, 'not due yet');
  assert.equal(G.pickReturn(later, '2026-10-13'), null, 'due, but six days after the last return day');
  assert.equal(G.pickReturn(later, '2026-10-14')?.focusId, 'f1');
  // the third: 49 days after the second
  const third = state({
    focuses: [...later.focuses, focus('f4', 'stand-word', '2026-11-25')],
    returns: [...later.returns, { date: '2026-10-14', focusId: 'f1' }, { date: '2026-10-22', focusId: 'f3' }, { date: '2026-10-28', focusId: 'f2' }, { date: '2026-11-12', focusId: 'f3' }],
  });
  assert.equal(G.pickReturn(third, '2026-12-01'), null, 'f1 is not due until 2 Dec');
  assert.equal(G.pickReturn(third, '2026-12-02')?.focusId, 'f1');
});

test('never in the first three days of a new focus, never two within seven days, never with no focus running', () => {
  const s = state({ focuses: [focus('f1', 'say-early', '2026-09-01'), focus('f2', 'grow-ask', '2026-10-01')] });
  assert.equal(G.pickReturn(s, '2026-10-03'), null, 'day 3 of the new focus');
  assert.equal(G.pickReturn(s, '2026-10-04')?.focusId, 'f1', 'day 4');
  const spaced = state({ ...s, returns: [{ date: '2026-09-30', focusId: 'fX' }] });
  assert.equal(G.pickReturn(spaced, '2026-10-06'), null, 'six days after the last return day');
  assert.equal(G.pickReturn(spaced, '2026-10-07')?.focusId, 'f1');
  const idle = state({ focuses: [focus('f1', 'say-early', '2026-09-01')] });
  assert.equal(G.pickReturn(idle, '2026-10-01'), null, 'no focus running');
  const thrice = state({ ...s, returns: [{ date: '2026-09-22', focusId: 'f1' }, { date: '2026-10-13', focusId: 'f1' }, { date: '2026-12-01', focusId: 'f1' }] });
  assert.equal(G.pickReturn(thrice, '2026-10-14'), null, 'three returns is all');
});

/* -------------------------------- look back -------------------------------- */

test('the look back is due 28 days after the first focus, pushed 7 days while there are under 4 tries', () => {
  const s = state({ focuses: [focus('f1', 'say-early', '2026-11-01')], tries: [tri('a', 'say', '2026-11-02'), tri('b', 'say', '2026-11-05'), tri('c', 'say', '2026-11-09')] });
  const early = G.lookBackDue(s, '2026-11-20');
  assert.equal(early.due, false);
  assert.equal(early.nextOn, '2026-11-29');
  const thin = G.lookBackDue(s, '2026-11-29');
  assert.equal(thin.due, false);
  assert.equal(thin.nextOn, '2026-12-06', 'three tries: pushed seven days');
  const enough = state({ ...s, tries: [...s.tries, tri('d', 'say', '2026-12-01', 'reh')] });
  assert.equal(G.lookBackDue(enough, '2026-12-01').due, true);
  assert.equal(G.lookBackDue(state(), '2026-12-01').nextOn, null);
  assert.deepEqual(G.lookBackView(state(s), '2026-11-20'), { due: false, nextOn: '2026-11-29' });
});

test('after a look back the next is 28 days on, counting only what came after it', () => {
  const lb = { id: 'lb1', date: '2026-11-29', createdAt: '2026-11-29T07:00:00.000Z', sees: [{ key: 'strength', text: 'Invented strength.', basis: 'From 4 tries', verdict: null }], style: null, thenNow: null, next: { catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.' } };
  const s = state({
    focuses: [focus('f1', 'say-early', '2026-11-01')],
    tries: ['a', 'b', 'c', 'd'].map((id, i) => tri(id, 'say', `2026-11-0${i + 2}`)),
    lookBacks: [lb],
    knownFor: { text: 'Invented aim.', at: '2026-11-20T00:00:00.000Z' },
  });
  const due = G.lookBackDue(s, '2026-12-27');
  assert.equal(due.count, 0);
  assert.equal(due.nextOn, '2027-01-03');
  const v = G.lookBackView(s, '2026-12-01');
  assert.equal(v.id, 'lb1');
  assert.equal(v.knownFor, 'Invented aim.', 'only what he set, read at the time');
  assert.equal(v.sees[0].verdict, null);
  assert.equal(v.nextOn, '2026-12-27');
});

/* -------------------------------- work news -------------------------------- */

test('work news: heard is the latest stamp, fading at 15 to 21 quiet days, hidden after 21', () => {
  const leader = { profile: {
    struggles: [
      { text: 'The invented rota clash', at: '2026-11-01T00:00:00.000Z', checkedAt: '2026-11-25T00:00:00.000Z' },
      { text: 'An invented late delivery', at: '2026-11-18T00:00:00.000Z' },
      { text: 'An invented old worry', at: '2026-11-10T00:00:00.000Z' },
      { text: 'An invented settled thing', at: '2026-12-01T00:00:00.000Z', resolvedAt: '2026-12-02T00:00:00.000Z' },
    ],
    working: [{ text: 'Invented weekly check-ins', at: '2026-12-05T00:00:00.000Z' }],
  } };
  const id = G.workItemId('struggles', leader.profile.struggles[0]);
  const { work, workHidden } = G.workList(leader, { today: '2026-12-06', refs: [id] });
  assert.deepEqual(work.map((w) => w.text), ['Invented weekly check-ins', 'The invented rota clash', 'An invented late delivery']);
  assert.equal(workHidden, 1, 'the old worry is over 21 quiet days');
  const rota = work.find((w) => w.id === id);
  assert.equal(rota.heardAt, '2026-11-25T00:00:00.000Z');
  assert.equal(rota.usedToday, true);
  assert.equal(rota.fading, false);
  const late = work.find((w) => w.text === 'An invented late delivery');
  assert.equal(late.fading, true);
  assert.equal(late.usedToday, false);
  assert.ok(G.workItemId('working', leader.profile.working[0]).startsWith('w-'));
  assert.ok(id.startsWith('s-'));
  assert.equal(G.workItemId('struggles', leader.profile.struggles[0]), id, 'stable across reads');
});

/* ------------------------------ store and log ------------------------------ */

test('the store round-trips under its lock; a corrupt file is never read as empty or written over', async () => {
  const out = await Promise.all([
    G.updateGrowth((s) => { s.focuses.push(focus('f1', 'say-early', '2026-12-01')); return 1; }),
    G.updateGrowth((s) => { s.tries.push(tri('a', 'say', '2026-12-01')); return 2; }),
  ]);
  assert.deepEqual(out, [1, 2]);
  const s = await G.readGrowth();
  assert.equal(s.focuses.length, 1);
  assert.equal(s.tries.length, 1, 'two writes together, neither lost');
  assert.ok(!(await readdir(dataDir)).some((f) => f.endsWith('.tmp')), 'no tmp file left behind');
  const keep = await readFile(path.join(dataDir, 'leader-growth.json'), 'utf8');
  await writeFile(path.join(dataDir, 'leader-growth.json'), '{ not json', 'utf8');
  await assert.rejects(G.readGrowth(), (e) => e.unreadable && /could not be read/.test(e.message));
  await assert.rejects(G.updateGrowth((s) => { s.focuses = []; }), /could not be read/);
  await assert.rejects(G.markGuideSeen(), /could not be read/);
  assert.equal(await readFile(path.join(dataDir, 'leader-growth.json'), 'utf8'), '{ not json', 'the file is kept as it was');
  await writeFile(path.join(dataDir, 'leader-growth.json'), keep, 'utf8');
  assert.equal((await G.readGrowth()).tries.length, 1);
});

test('the vault log: created with its heading, newest first, a replaced line leaves, undo puts it back', async () => {
  const one = '- 2026-12-01 · Started a focus: Say the hard thing early. (Communicating, 14 days)';
  const two = '- 2026-12-02 · Communicating · tried "Invented line." · landed';
  const three = '- 2026-12-02 · Communicating · tried "Invented line." · fell flat';
  await G.writeLogLine(vault, one);
  await G.writeLogLine(vault, two);
  await G.writeLogLine(vault, three, { replaces: two });
  const full = path.join(vault, G.GROWTH_LOG_REL);
  let raw = await readFile(full, 'utf8');
  assert.ok(raw.startsWith('# Growth Log\n'));
  assert.ok(raw.endsWith('\n'));
  const lines = raw.split('\n').filter((l) => l.startsWith('- '));
  assert.deepEqual(lines, [three, one]);
  await G.removeLogLine(vault, three, { restore: two });
  raw = await readFile(full, 'utf8');
  assert.deepEqual(raw.split('\n').filter((l) => l.startsWith('- ')), [two, one]);
});

test('the log wording is plain, dated and carries no dash', () => {
  const all = [
    G.logLines.focus('2026-12-01', F.focusById('say-early')),
    G.logLines.focus('2026-12-01', F.focusById('grow-ask'), 'Say the hard thing early.'),
    G.logLines.try('2026-12-02', 'say', 'half', 'Invented line.', 'nova', 'invented note'),
    G.logLines.rehearsal('2026-12-02', 'say', 'your manager'),
    G.logLines.skip('2026-12-03', 'say', 'Invented line.'),
    G.logLines.ask('2026-12-04', F.ASK_QUESTIONS[1], 'Invented answer.'),
    G.logLines.verdict('2026-12-05', 'Invented observation.', 'n', 'invented reason'),
    G.logLines.known('2026-12-05', 'Invented aim.'),
    G.logLines.work('2026-12-05', 'Invented thing', 'sorted'),
  ];
  for (const l of all) {
    assert.match(l, /^- 2026-12-0\d · /);
    assert.ok(!/[\u2013\u2014]/.test(l), l);
  }
  assert.equal(all[2], '- 2026-12-02 · Communicating · tried "Invented line." · half landed (told Nova) · invented note');
  assert.equal(all[1], '- 2026-12-01 · Started a focus: Ask before you answer. (Developing people, 14 days), in place of Say the hard thing early.');
});

/* --------------------------------- the view -------------------------------- */

test('proposals stay filled while a look back stands, its own pick first, never the running focus', () => {
  const s = state({
    focuses: [focus('f1', 'say-early', '2026-11-20')],
    lookBacks: [{ id: 'lb1', date: '2026-11-30', createdAt: '2026-11-30T07:00:00.000Z', sees: [], style: null, thenNow: null, next: { catalogueId: 'stand-steady', strand: 'stand', title: 'Stay steady when it heats up.' } }],
  });
  const v = G.growthView(s, { daily: [], profile: { struggles: [], working: [] } }, new Date(2026, 11, 1, 9));
  assert.equal(v.focus.done, false);
  assert.equal(v.proposals[0].catalogueId, 'stand-steady');
  assert.ok(v.proposals.length >= 4);
  assert.ok(!v.proposals.some((p) => p.catalogueId === 'say-early'));
  assert.equal(new Set(v.proposals.map((p) => p.catalogueId)).size, v.proposals.length);
});

test('the whole view: Day one, before any focus', () => {
  const v = G.growthView(state(), { daily: [], profile: { struggles: [], working: [] } }, new Date(2026, 11, 6, 9));
  assert.equal(v.today, '2026-12-06');
  assert.equal(v.focus, null);
  assert.equal(v.proposals.length, 4);
  assert.equal(v.line, null);
  assert.equal(v.todayTry, null);
  assert.equal(v.skippedToday, false);
  assert.equal(v.ask, null);
  assert.deepEqual(v.lookBack, { due: false, nextOn: null });
  assert.equal(v.knownFor, null);
  assert.deepEqual(v.work, []);
  assert.equal(v.workHidden, 0);
  assert.equal(v.guideSeen, false);
});

test('the whole view: a focus running, today\'s line, a try, and no proposals', () => {
  const s = state({
    focuses: [focus('f1', 'say-early', '2026-12-01')],
    tries: [tri('t1', 'say', '2026-12-06', 'half', { receiptId: 'r9' }), tri('t0', 'say', '2026-12-06', 'reh', { via: 'rehearsal' })],
    skips: [{ id: 'k', date: '2026-12-06', focusId: 'f1' }],
  });
  const leader = { daily: [{ date: '2026-12-06', kind: 'try', focusId: 'f1', title: 'Say the hard thing early.', line: 'Invented line.', moment: 'the invented standup', why: 'Invented why.', returnOf: null, rehearse: { who: 'your manager', want: 'Invented want.' }, refs: [] }], profile: { struggles: [], working: [] } };
  const v = G.growthView(s, leader, new Date(2026, 11, 6, 9));
  assert.equal(v.focus.day, 6);
  assert.deepEqual(v.proposals, []);
  assert.deepEqual(v.line, { date: '2026-12-06', text: 'Invented line.', moment: 'the invented standup', why: 'Invented why.', returnOf: null, rehearse: { who: 'your manager', want: 'Invented want.' }, replies: { ...F.TRY_REPLIES } });
  assert.equal(v.todayTry.id, 't1', 'a rehearsal is not the try of the day');
  assert.equal(v.todayTry.receiptId, 'r9');
  assert.equal(v.todayTry.reply, 'Half counts. Try it a little earlier next time.', 'the fixed reply when the line has none');
  const fitted = G.growthView(s, { ...leader, daily: [{ ...leader.daily[0], replies: { landed: 'a', half: 'Invented half reply.', flat: 'c' } }] }, new Date(2026, 11, 6, 9));
  assert.equal(fitted.todayTry.reply, 'Invented half reply.');
  // the line carries its three replies, so the screen draws the reply the moment he taps
  assert.deepEqual(fitted.line.replies, { landed: 'a', half: 'Invented half reply.', flat: 'c' });
  const blank = G.growthView(s, { ...leader, daily: [{ ...leader.daily[0], replies: { landed: 'Invented landed reply.', half: '  ', flat: null } }] }, new Date(2026, 11, 6, 9));
  assert.deepEqual(blank.line.replies, { landed: 'Invented landed reply.', half: F.TRY_REPLIES.half, flat: F.TRY_REPLIES.flat }, 'a blank reply is code\'s own');
  const told = G.growthView({ ...s, tries: [tri('t1', 'say', '2026-12-06', 'half', { via: 'nova' })] }, leader, new Date(2026, 11, 6, 9));
  assert.equal(told.todayTry.reply, null, 'a try told to Nova gets no tap reply');
  // a line left from a focus he switched away from is not shown
  const other = G.growthView(s, { ...leader, daily: [{ ...leader.daily[0], focusId: 'gone' }] }, new Date(2026, 11, 6, 9));
  assert.equal(other.line, null);
  assert.equal(v.skippedToday, false, 'a try outranks a skip');
  assert.equal(v.strands.say.length, 2);
});

test('after a mid-day switch, the old focus\'s try and skip are not the new line\'s', () => {
  const s = state({
    focuses: [{ ...focus('f1', 'say-early', '2026-12-01'), endedOn: '2026-12-06', endedHow: 'switched' }, { ...focus('f2', 'grow-ask', '2026-12-06'), at: '2026-12-06T03:00:00.000Z' }],
    tries: [tri('t1', 'say', '2026-12-06', 'landed', { focusId: 'f1', receiptId: 'r-old' })],
    skips: [{ id: 'k1', date: '2026-12-06', focusId: 'f1' }],
  });
  const leader = { daily: [{ date: '2026-12-06', kind: 'try', focusId: 'f2', title: 'Ask before you answer.', line: 'Invented new line.', moment: null, why: null, returnOf: null, rehearse: null, refs: [] }], profile: { struggles: [], working: [] } };
  const v = G.growthView(s, leader, new Date(2026, 11, 6, 15));
  assert.equal(v.focus.id, 'f2');
  assert.equal(v.line.text, 'Invented new line.');
  assert.equal(v.todayTry, null, 'the new line is untried; its Undo cannot reach the old focus\'s try');
  assert.equal(v.skippedToday, false, 'the old focus\'s skip is not the new line\'s');
  // a try at the new line is the try of the day
  const tried = G.growthView({ ...s, tries: [...s.tries, tri('t2', 'grow', '2026-12-06', 'half', { focusId: 'f2', at: '2026-12-06T05:00:00.000Z' })] }, leader, new Date(2026, 11, 6, 15));
  assert.equal(tried.todayTry.id, 't2');
  // on a return day the try counts under the old focus, and is the line's own
  const ret = state({
    focuses: [{ ...focus('f0', 'say-point', '2026-10-01') }, focus('f2', 'grow-ask', '2026-12-01')],
    tries: [tri('t3', 'say', '2026-12-06', 'flat', { focusId: 'f0' })],
  });
  const retLeader = { daily: [{ ...leader.daily[0], returnOf: { focusId: 'f0', title: 'Invented', strand: 'say', month: 'October' } }], profile: { struggles: [], working: [] } };
  assert.equal(G.growthView(ret, retLeader, new Date(2026, 11, 6, 15)).todayTry.id, 't3');
});

test('the answers carry the local day he asked, beside the UTC stamp', () => {
  const s = state({ answers: [{ id: 'a1', question: F.ASK_QUESTIONS[0], answer: 'Invented.', date: '2026-12-06', askedAt: '2026-12-05T21:30:00.000Z' }] });
  assert.deepEqual(G.answersView(s), [{ id: 'a1', question: F.ASK_QUESTIONS[0], answer: 'Invented.', askedAt: '2026-12-05T21:30:00.000Z', date: '2026-12-06' }]);
  const old = state({ answers: [{ id: 'a2', question: F.ASK_QUESTIONS[0], answer: 'Invented.', askedAt: new Date(2026, 11, 6, 7, 30).toISOString() }] });
  assert.equal(G.answersView(old)[0].date, '2026-12-06', 'a record with no date takes its local day');
});
