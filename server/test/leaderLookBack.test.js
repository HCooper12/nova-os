// THE LOOK BACK (mockup 124, plan decision 9): one model call when due, and
// code checks and counts everything it writes. The model is stubbed; temp
// data dir and temp vault BEFORE any import; every word is invented.
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-lookback-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-lookback-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const L = await import('../lib/leader.js');
const G = await import('../lib/leaderGrowth.js');
const F = await import('../lib/leaderFocus.js');

test.after(async () => {
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

const focus = (id, catalogueId, startedOn) => ({ id, catalogueId, strand: F.focusById(catalogueId).strand, startedOn, at: `${startedOn}T08:00:00.000Z` });
const tri = (id, date, kind, note = null, strand = 'say', focusId = 'f1') => ({ id, date, kind, via: kind === 'reh' ? 'rehearsal' : 'tap', focusId, strand, line: 'An invented line.', note, at: `${date}T09:00:00.000Z` });
const GROWTH = () => ({
  ...G.EMPTY_GROWTH(),
  focuses: [focus('f1', 'say-early', '2026-11-01'), focus('f2', 'grow-ask', '2026-11-16')],
  tries: [
    tri('t1', '2026-11-03', 'flat', 'I apologised and it got argued.'),
    tri('t2', '2026-11-06', 'half', 'Said it, then softened it.'),
    tri('t3', '2026-11-10', 'landed', 'Put the point first this time.'),
    { ...tri('t4', '2026-11-12', 'reh'), sessionId: 's1' },
    tri('t5', '2026-11-20', 'landed', 'Asked before I answered.', 'grow', 'f2'),
    tri('t6', '2026-11-24', 'landed', null, 'grow', 'f2'),
  ],
  answers: [{ id: 'a1', question: F.ASK_QUESTIONS[1], answer: 'An invented answer.', date: '2026-11-18', askedAt: '2026-11-18T10:00:00.000Z' }],
});
const PRACTICE = {
  scenes: {
    s1: { adhoc: { who: 'your manager' }, ended: true, turns: [{ who: 'partner', text: 'We need cover.', at: '2026-11-12T09:00:00.000Z' }, { who: 'you', text: 'No, we cannot do the dock tonight.', at: '2026-11-12T09:01:00.000Z' }] },
    s2: { scenario: 'An invented scene', ended: false, turns: [{ who: 'you', text: 'An unfinished scene line.', at: '2026-11-13T09:01:00.000Z' }] },
    s3: { scenario: 'An undone scene', ended: true, undone: true, turns: [{ who: 'you', text: 'An undone line.', at: '2026-11-14T09:01:00.000Z' }] },
  },
};
const TODAY = '2026-11-29';

test('the inputs: the window\'s tries, his own words with ids, and the ask answers', () => {
  const inp = G.lookBackInputs(GROWTH(), PRACTICE, TODAY);
  assert.equal(inp.window.fromDate, '2026-11-01');
  assert.equal(inp.tries.length, 6);
  assert.deepEqual(inp.counts, { tries: 5, rehearsals: 1 });
  assert.deepEqual(inp.turns.map((q) => q.id), ['turn:s1:1'], 'only his turns, only finished scenes');
  assert.equal(inp.turns[0].with, 'your manager');
  assert.deepEqual(inp.quotes.map((q) => q.id), ['t1', 't2', 't3', 'turn:s1:1', 't5']);
  assert.equal(inp.answers.length, 1);
  const p = G.buildLookBackPrompt(inp, { lens: 'LENS', today: TODAY, knownFor: 'An invented aim.', focusTitle: (id) => (id === 'f1' ? 'Say the hard thing early.' : 'Ask before you answer.') });
  assert.match(p, /\[t1\] 2026-11-03 · Communicating · Say the hard thing early\. · fell flat · line "An invented line\." · he said "I apologised and it got argued\."/);
  assert.match(p, /\[turn:s1:1\] 2026-11-12 · rehearsing with your manager · he said "No, we cannot do the dock tonight\."/);
  assert.match(p, /HE WANTS TO BE KNOWN FOR: "An invented aim\."/);
  assert.match(p, /telling \(Telling\), pace \(Setting the pace\)/);
  assert.match(p, /- say-early: Say the hard thing early\. \(Communicating\)/);
  // short, unquoted observations, each with the ids that show it; the mockup's lines set the length
  assert.match(p, /"strength": \{"text": one short sentence to him, second person, at most 16 words[^\n]*"tryIds": the \[ids\] above that show it/);
  assert.match(p, /Never quote him in these, and use no quotation marks/);
  assert.match(p, /a strength "You put the point first now, before the reasons\." A blind spot "When someone pushes, you add an apology and the point gets argued\."/);
  assert.match(p, /"styleText": at most 22 words, no quotation marks[^\n]*"You mostly set the pace yourself\. With the newest person, coaching may land better\."/);
  assert.match(p, /\{"strength":\{"text":"\.\.\.","tryIds":\["<id>"\]\}/);
});

test('basis lines are code\'s own counts', () => {
  assert.equal(G.basisLine({ tries: 5, rehearsals: 1 }), 'From 5 tries and 1 rehearsal');
  assert.equal(G.basisLine({ tries: 8 }), 'From 8 tries');
  assert.equal(G.basisLine({ tries: 1, rehearsals: 2 }), 'From 1 try and 2 rehearsals');
  assert.equal(G.basisLine({}), null);
});

test('code keeps what checks out: valid tags only, quotes verbatim, a real next focus', () => {
  const st = GROWTH();
  const inp = G.lookBackInputs(st, PRACTICE, TODAY);
  const raw = {
    strength: { text: 'You put the point first now.', tryIds: ['t3', 't5', 't6', 't3', 'nope'] },
    blind: { text: 'When someone pushes, you apologise \u2014 and the point gets argued.', tryIds: ['t1', 't2', 'turn:s1:1'] },
    styleTags: { t1: 'harmony', t2: 'harmony', t3: 'telling', t5: 'asking', nope: 'telling', t6: 'shouting' },
    styleText: 'You keep the peace first.',
    thenId: 't1', nowId: 'turn:s1:1',
    nextCatalogueId: 'stand-silence',
  };
  const e = G.normaliseLookBack(raw, inp, st, { today: TODAY, now: new Date(2026, 10, 29, 6), id: 'lb1' });
  // each basis is counted by kind from the tries that show it (a rehearsal line counts its rehearsal)
  assert.deepEqual(e.sees, [
    { key: 'strength', text: 'You put the point first now.', basis: 'From 3 tries that landed', verdict: null, tryIds: ['t3', 't5', 't6'] },
    { key: 'blind', text: 'When someone pushes, you apologise, and the point gets argued.', basis: 'From 2 tries that half landed or fell flat and 1 rehearsal', verdict: null, tryIds: ['t1', 't2', 't4'] },
  ]);
  assert.deepEqual(e.style.counts, { telling: 1, pace: 0, coaching: 0, asking: 1, vision: 0, harmony: 2 });
  assert.equal(e.style.basis, 'From 4 tries');
  assert.equal(e.style.text, 'You keep the peace first.');
  assert.deepEqual(e.thenNow, { then: { text: 'I apologised and it got argued.', date: '2026-11-03', from: 'note' }, now: { text: 'No, we cannot do the dock tonight.', date: '2026-11-12', from: 'rehearsal' } });
  assert.deepEqual(e.next, { catalogueId: 'stand-silence', strand: 'stand', title: 'Let the silence work.' });
  assert.equal(e.id, 'lb1');
  assert.equal(e.date, TODAY);
  assert.deepEqual(e.counts, { tries: 5, rehearsals: 1 });
});

test('anything that does not check out is dropped, and the next focus falls back', () => {
  const st = GROWTH();
  const inp = G.lookBackInputs(st, PRACTICE, TODAY);
  const e = G.normaliseLookBack({ strength: 'null', blind: '', styleTags: [], thenId: 't9', nowId: 't1', nextCatalogueId: 'grow-ask' }, inp, st, { today: TODAY, id: 'x' });
  assert.equal(e, null, 'nothing to see is no look back');
  const e2 = G.normaliseLookBack({ strength: { text: 'An invented strength.', tryIds: ['t3'] }, thenId: 't3', nowId: 't1', nextCatalogueId: 'grow-ask', styleTags: { t1: 'telling' }, styleText: '' }, inp, st, { today: TODAY, id: 'x' });
  assert.equal(e2.thenNow, null, 'a "then" after its "now" is not a change');
  assert.equal(e2.style.text, 'Mostly telling.', 'code says it plainly when the model did not');
  // grow-ask is the focus running, so the least-practised strand's next focus
  assert.equal(e2.next.catalogueId, 'steer-heading');
  const e3 = G.normaliseLookBack({ strength: { text: 'An invented strength.', tryIds: ['t1'] }, thenId: 't1', nowId: 't1', nextCatalogueId: 'made-up' }, inp, st, { today: TODAY, id: 'x' });
  assert.equal(e3.thenNow, null);
  assert.equal(e3.next.catalogueId, 'steer-heading');
  assert.equal(e3.style, null);
});

async function seed(growth) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'leader-growth.json'), JSON.stringify(growth), 'utf8');
  await writeFile(path.join(dataDir, 'leader.json'), JSON.stringify({ profile: { struggles: [], working: [] }, research: [], daily: [], spacing: {} }), 'utf8');
  await writeFile(path.join(dataDir, 'practice.json'), JSON.stringify(PRACTICE), 'utf8');
}
const stub = (reply) => {
  const calls = [];
  const fn = async (args) => { calls.push(args); if (reply instanceof Error) throw reply; return reply; };
  fn.calls = calls;
  return fn;
};

test('the scheduler step: nothing when not due, one call when due, then not again that day', async () => {
  await seed(GROWTH());
  const early = stub({});
  const notYet = await L.runLookBack(vault, { now: new Date(2026, 10, 20, 7), runImpl: early });
  assert.equal(notYet.skipped, true);
  assert.equal(notYet.nextOn, '2026-11-29');
  assert.equal(early.calls.length, 0);

  const r = stub({ strength: { text: 'You put the point first now.', tryIds: ['t3'] }, blind: { text: 'You soften it when pushed.', tryIds: ['t2'] }, styleTags: { t3: 'telling' }, styleText: 'You tell more than you ask.', thenId: 't1', nowId: 't3', nextCatalogueId: 'stand-silence' });
  const out = await L.runLookBack(vault, { now: new Date(2026, 10, 29, 7), runImpl: r });
  assert.equal(r.calls.length, 1);
  assert.ok(out.lookBack.id);
  const view = G.lookBackView(await G.readGrowth(), TODAY);
  assert.equal(view.id, out.lookBack.id);
  assert.equal(view.sees[0].text, 'You put the point first now.');
  assert.equal(view.sees[0].basis, 'From 1 try that landed');
  assert.equal(view.sees[1].basis, 'From 1 try that half landed');
  assert.equal(view.style.basis, 'From 1 try');
  assert.equal(view.style.counts.telling, 1);
  assert.equal(view.thenNow.now.text, 'Put the point first this time.');
  assert.equal(view.next.catalogueId, 'stand-silence');
  assert.equal(view.nextOn, '2026-12-27');
  const log = await readFile(path.join(vault, G.GROWTH_LOG_REL), 'utf8');
  assert.match(log, /- 2026-11-29 · Look back · a strength: You put the point first now\. · a blind spot: You soften it when pushed\./);
  const again = await L.runLookBack(vault, { now: new Date(2026, 10, 29, 9), runImpl: r });
  assert.equal(again.skipped, true);
  assert.equal(r.calls.length, 1);
});

test('a failed model call writes nothing and waits for tomorrow; under four tries is not due', async () => {
  await seed(GROWTH());
  const bad = stub(new Error('invented outage'));
  const out = await L.runLookBack(vault, { now: new Date(2026, 10, 29, 7), runImpl: bad });
  assert.equal(out.skipped, true);
  assert.match(out.reason, /invented outage/);
  const s = await G.readGrowth();
  assert.equal(s.lookBacks.length, 0);
  assert.equal(s.lookBackAttempt, TODAY);
  assert.equal((await L.runLookBack(vault, { now: new Date(2026, 10, 29, 9), runImpl: bad })).reason, 'already tried today');

  await seed({ ...GROWTH(), tries: GROWTH().tries.slice(0, 3) });
  const thin = stub({});
  const t = await L.runLookBack(vault, { now: new Date(2026, 10, 29, 7), runImpl: thin });
  assert.equal(t.skipped, true);
  assert.equal(t.nextOn, '2026-12-06');
  assert.equal(thin.calls.length, 0);
});

test('the look back never quotes a line he took back, and quotes a long line whole', () => {
  const long = `${'An invented long rehearsal line that keeps going, '.repeat(10)}and ends here.`;
  assert.ok(long.length > 400);
  const practice = {
    scenes: {
      s1: {
        adhoc: { who: 'your manager' }, ended: true,
        turns: [
          { who: 'partner', text: 'We need cover.', at: '2026-11-12T09:00:00.000Z' },
          { who: 'you', text: 'Sorry, I suppose I could stay.', at: '2026-11-12T09:01:00.000Z', taken: true },
          { who: 'partner', text: 'Great.', at: '2026-11-12T09:01:30.000Z', taken: true },
          { who: 'you', text: long, at: '2026-11-12T09:02:00.000Z', retake: true },
        ],
      },
    },
  };
  const st = GROWTH();
  const inp = G.lookBackInputs(st, practice, TODAY);
  assert.deepEqual(inp.turns.map((q) => q.id), ['turn:s1:3'], 'the taken line is not his');
  assert.equal(inp.turns[0].text, long, 'the stored quote is verbatim');
  const p = G.buildLookBackPrompt(inp, { lens: 'LENS', today: TODAY });
  assert.ok(!p.includes('Sorry, I suppose I could stay.'));
  assert.ok(!p.includes(long), 'the model sees a capped line');
  const e = G.normaliseLookBack({ strength: { text: 'An invented strength.', tryIds: ['t1'] }, thenId: 't1', nowId: 'turn:s1:3' }, inp, st, { today: TODAY, id: 'x' });
  assert.equal(e.thenNow.now.text, long, 'the then and now quote is his words whole');
  const e2 = G.normaliseLookBack({ strength: { text: 'An invented strength.', tryIds: ['t1'] }, thenId: 't1', nowId: 'turn:s1:1' }, inp, st, { today: TODAY, id: 'x' });
  assert.equal(e2.thenNow, null, 'a taken line cannot be pointed at');
});

test('each observation is one short sentence with no quotation: over its cap or quoting him, it is dropped, never cut', () => {
  const st = GROWTH();
  const inp = G.lookBackInputs(st, PRACTICE, TODAY);
  const w = (n) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
  const see = (strength, blind, extra = {}) => G.normaliseLookBack({ strength, blind, styleTags: { t3: 'pace' }, ...extra }, inp, st, { today: TODAY, id: 'x' });
  // the mockup's own lines fit
  const ok = see({ text: 'You put the point first now, before the reasons.', tryIds: ['t3'] }, { text: 'When someone pushes, you add an apology and the point gets argued.', tryIds: ['t1'] }, { styleText: 'You mostly set the pace yourself. With the newest person, coaching may land better.' });
  assert.deepEqual(ok.sees.map((x) => x.key), ['strength', 'blind']);
  assert.equal(ok.style.text, 'You mostly set the pace yourself. With the newest person, coaching may land better.');
  // 16 words is the cap for a strength or a blind spot
  assert.equal(see({ text: w(16), tryIds: ['t3'] }, null).sees[0].text, w(16));
  assert.equal(see({ text: w(17), tryIds: ['t3'] }, { text: 'An invented blind spot.', tryIds: ['t1'] }).sees.map((x) => x.key).join(), 'blind', 'seventeen words: dropped whole');
  // quoting him, in any quotation mark, is dropped
  for (const q of ['You said "no" first.', 'As in \u201cNo, we can\u2019t\u201d, you held it.', 'You said \u2018no\u2019 first.']) {
    assert.deepEqual(see({ text: q, tryIds: ['t3'] }, { text: 'An invented blind spot.', tryIds: ['t1'] }).sees.map((x) => x.key), ['blind'], q);
  }
  assert.equal(see({ text: "You don't apologise first now.", tryIds: ['t3'] }, null).sees[0].text, "You don't apologise first now.", 'an apostrophe is not a quotation');
  // no evidence named, or only ids that are not his: dropped
  assert.equal(see({ text: 'An invented strength.', tryIds: [] }, { text: 'An invented blind spot.', tryIds: ['nope'] }).sees.length, 0);
  assert.equal(see('An invented strength with no ids.', null).sees.length, 0);
  // the style sentence: 22 words is the cap; over it, or quoting, code says it plainly
  assert.equal(see(null, null, { styleText: w(22) }).style.text, w(22));
  assert.equal(see(null, null, { styleText: w(23) }).style.text, 'Mostly setting the pace.');
  assert.equal(see(null, null, { styleText: 'You tell, as in "do it now".' }).style.text, 'Mostly setting the pace.');
});

test('the basis by kind: tries that landed, half landed or fell flat, and the rehearsals', () => {
  const k = (...kinds) => kinds.map((kind, i) => ({ id: `x${i}`, kind }));
  assert.equal(G.basisByKind(k('landed', 'landed', 'landed')), 'From 3 tries that landed');
  assert.equal(G.basisByKind(k('half', 'flat')), 'From 2 tries that half landed or fell flat');
  assert.equal(G.basisByKind(k('half', 'flat', 'reh')), 'From 2 tries that half landed or fell flat and 1 rehearsal');
  assert.equal(G.basisByKind(k('flat')), 'From 1 try that fell flat');
  assert.equal(G.basisByKind(k('landed', 'half', 'flat')), 'From 3 tries that landed, half landed or fell flat');
  assert.equal(G.basisByKind(k('reh', 'reh')), 'From 2 rehearsals');
  assert.equal(G.basisByKind([]), null);
});
