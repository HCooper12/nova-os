// THE GROWTH ROUTES (mockup 124): GET /api/leader/growth and every write.
// Each write files an Inbox record and the Inbox's own undo takes it back.
// Temp data dir and temp vault BEFORE any import; every word is invented.
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-growth-routes-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-growth-routes-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const { leaderGrowthRouter } = await import('../routes/leaderGrowth.js');
const G = await import('../lib/leaderGrowth.js');
const { undoRecord, LEADER_GROWTH_UNDO } = await import('../lib/inbox.js');
const { getRecord } = await import('../lib/inboxStore.js');
const { readLeaderState } = await import('../lib/leader.js');
const { localDateISO } = await import('../lib/localDate.js');
const F = await import('../lib/leaderFocus.js');

const today = localDateISO(new Date());
const LOG = path.join(vault, G.GROWTH_LOG_REL);
const logLines = async () => (existsSync(LOG) ? (await readFile(LOG, 'utf8')).split('\n').filter((l) => l.startsWith('- ')) : []);

let srv;
let base;
test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api', leaderGrowthRouter(vault));
  await new Promise((resolve) => { srv = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${srv.address().port}/api`;
});
test.after(async () => {
  srv?.close();
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

const get = async () => (await fetch(`${base}/leader/growth`)).json();
const post = async (p, b = {}) => {
  const r = await fetch(`${base}/leader/growth/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json() };
};
const writeLeader = async (o) => {
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'leader.json'), JSON.stringify({ profile: { struggles: [], working: [] }, research: [], daily: [], spacing: {}, ...o }), 'utf8');
};
const reset = async () => {
  await rm(path.join(dataDir, 'leader-growth.json'), { force: true });
  await rm(LOG, { force: true });
  await writeLeader({});
};

test('the undo routes are twins: the Inbox knows every growth record', () => {
  assert.deepEqual([...LEADER_GROWTH_UNDO], [...G.GROWTH_UNDO_ROUTES]);
});

test('GET on Day one, then starting a focus files a receipt and Undo takes it back', async () => {
  await reset();
  const day1 = await get();
  assert.equal(day1.ok, true);
  assert.equal(day1.focus, null);
  assert.deepEqual(day1.proposals.map((p) => p.catalogueId), ['say-early', 'grow-ask', 'steer-heading', 'stand-silence']);

  const bad = await post('focus', { catalogueId: 'not-a-focus' });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.ok, false);

  const { status, body } = await post('focus', { catalogueId: 'say-early' });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(body.receiptId);
  assert.equal(body.queued, false);
  assert.equal(body.growth.focus.title, 'Say the hard thing early.');
  assert.equal(body.growth.focus.day, 1);
  assert.deepEqual(body.growth.focus.moves, ['Name it in one sentence', 'Say why it matters', 'Ask what they see']);
  assert.deepEqual(body.growth.proposals, []);
  // today's line is there at once: the seed, whenever it fits today
  assert.equal(body.growth.line.text, "I'd rather raise this now while it is still small.");
  assert.equal(body.growth.line.moment, 'whenever it fits today');
  assert.equal(body.growth.line.rehearse, null);
  const rec = await getRecord(body.receiptId);
  assert.equal(rec.kind, 'leader-focus');
  assert.equal(rec.status, 'filed');
  assert.equal(rec.mode, 'auto');
  assert.equal(rec.undoData.route, 'leader-focus');
  assert.deepEqual(await logLines(), [`- ${today} · Started a focus: Say the hard thing early. (Communicating, 14 days)`]);

  const again = await post('focus', { catalogueId: 'say-early' });
  assert.equal(again.status, 400, 'the focus he is already in');

  await undoRecord(vault, body.receiptId);
  const undone = await get();
  assert.equal(undone.focus, null);
  assert.equal(undone.line, null, 'the seeded line goes with it');
  assert.deepEqual((await readLeaderState()).daily, []);
  assert.deepEqual(await logLines(), []);
});

test('with a focus running, starting another switches at once; Undo puts the first back', async () => {
  await reset();
  const first = await post('focus', { catalogueId: 'say-early' });
  const next = await post('focus', { catalogueId: 'grow-ask' });
  assert.equal(next.status, 200);
  assert.equal(next.body.queued, false);
  assert.equal(next.body.switched, true);
  assert.equal(next.body.startsOn, today);
  assert.equal(next.body.growth.focus.catalogueId, 'grow-ask');
  assert.equal(next.body.growth.focus.day, 1);
  assert.equal(next.body.growth.line.text, 'What would you try first?');
  const old = (await G.readGrowth()).focuses.find((f) => f.id === first.body.focusId);
  assert.equal(old.endedOn, today);
  assert.equal(old.endedHow, 'switched');
  assert.match((await getRecord(next.body.receiptId)).text, /in place of Say the hard thing early\./);
  await undoRecord(vault, next.body.receiptId);
  const back = await get();
  assert.equal(back.focus.catalogueId, 'say-early');
  assert.equal(back.focus.done, false);
  assert.equal(back.line.text, "I'd rather raise this now while it is still small.", 'the line it replaced is back');
  const restored = (await G.readGrowth()).focuses.find((f) => f.id === first.body.focusId);
  assert.equal(restored.endedOn, undefined);
  assert.equal(restored.endedHow, undefined);
});

test('a try lands under its strand, a second try the same day replaces the first, Undo restores it', async () => {
  await reset();
  const f = await post('focus', { catalogueId: 'say-early' });
  await writeLeader({ daily: [{ date: today, kind: 'try', focusId: f.body.focusId, title: 'Say the hard thing early.', line: 'Invented line to try.', moment: 'whenever it fits today', why: 'Invented why.', returnOf: null, rehearse: null, refs: [], situation: null }] });

  const bad = await post('try', { kind: 'sideways' });
  assert.equal(bad.status, 400);

  const one = await post('try', { kind: 'half', note: 'an invented note' });
  assert.equal(one.status, 200);
  assert.ok(one.body.receiptId);
  assert.equal(one.body.strand, 'say');
  assert.equal(one.body.undoData, undefined, 'the undo rides the record, not the reply');
  assert.equal(one.body.growth.todayTry.kind, 'half');
  assert.equal(one.body.growth.todayTry.via, 'tap');
  assert.equal(one.body.growth.todayTry.receiptId, one.body.receiptId);
  assert.equal(one.body.growth.todayTry.reply, 'Half counts. Try it a little earlier next time.');
  assert.equal(one.body.growth.strands.say.length, 1);
  assert.equal((await getRecord(one.body.receiptId)).kind, 'leader-try');

  const two = await post('try', { kind: 'landed' });
  assert.equal(two.body.replaced, true);
  assert.equal(two.body.growth.strands.say.length, 1, 'never counted twice');
  assert.equal(two.body.growth.strands.say[0].kind, 'landed');
  assert.deepEqual((await logLines()).slice(0, 1), [`- ${today} · Communicating · tried "Invented line to try." · landed`]);
  assert.equal((await logLines()).filter((l) => l.includes('tried')).length, 1);

  await undoRecord(vault, two.body.receiptId);
  const after = await get();
  assert.equal(after.strands.say.length, 1);
  assert.equal(after.todayTry.kind, 'half', 'the first try is back');
  assert.ok((await logLines()).includes(`- ${today} · Communicating · tried "Invented line to try." · half landed · an invented note`));

  await undoRecord(vault, one.body.receiptId);
  assert.equal((await get()).todayTry, null);
});

test('a try with no focus running is refused in words', async () => {
  await reset();
  const r = await post('try', { kind: 'landed' });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /no focus running/);
});

test('a skip is once a day, shows as skipped, and a try outranks it', async () => {
  await reset();
  await post('focus', { catalogueId: 'grow-ask' });
  const s1 = await post('skip');
  assert.ok(s1.body.receiptId);
  assert.equal(s1.body.growth.skippedToday, true);
  assert.equal((await getRecord(s1.body.receiptId)).kind, 'leader-skip');
  const s2 = await post('skip');
  assert.equal(s2.body.unchanged, true);
  assert.equal(s2.body.receiptId, s1.body.receiptId);
  const t = await post('try', { kind: 'flat' });
  assert.equal(t.body.growth.skippedToday, false);
  await undoRecord(vault, s1.body.receiptId);
  assert.equal((await G.readGrowth()).skips.length, 0);
});

test('the ask takes only the four questions, and its answer comes back as askedToday', async () => {
  await reset();
  const bad = await post('ask', { question: 'An invented question?', answer: 'x' });
  assert.equal(bad.status, 400);
  const empty = await post('ask', { question: F.ASK_QUESTIONS[2], answer: '  ' });
  assert.equal(empty.status, 400);
  const ok = await post('ask', { question: F.ASK_QUESTIONS[2], answer: 'An invented answer.' });
  assert.ok(ok.body.receiptId);
  assert.equal(ok.body.growth.ask.askedToday.answer, 'An invented answer.');
  assert.equal(ok.body.growth.answers.length, 1);
  await undoRecord(vault, ok.body.receiptId);
  assert.equal((await get()).answers.length, 0);
});

test('a verdict on the look back, with what is wrong in his words, and Undo puts it back', async () => {
  await reset();
  await G.updateGrowth((s) => {
    s.lookBacks.push({ id: 'lb1', date: today, createdAt: new Date().toISOString(), sees: [{ key: 'strength', text: 'Invented strength.', basis: 'From 4 tries', verdict: null }, { key: 'blind', text: 'Invented blind spot.', basis: 'From 4 tries', verdict: null }], style: { counts: { telling: 1, pace: 0, coaching: 2, asking: 1, vision: 0, harmony: 0 }, text: 'Invented style.', basis: 'From 4 tries', verdict: null }, thenNow: null, next: { catalogueId: 'grow-ask', strand: 'grow', title: 'Ask before you answer.' } });
  });
  const missing = await post('verdict', { lookBackId: 'nope', key: 'strength', verdict: 'y' });
  assert.equal(missing.status, 404);
  const v = await post('verdict', { lookBackId: 'lb1', key: 'blind', verdict: 'n', tell: 'an invented reason' });
  assert.equal(v.status, 200);
  assert.equal(v.body.growth.lookBack.sees[1].verdict, 'n');
  assert.equal((await getRecord(v.body.receiptId)).kind, 'leader-verdict');
  assert.ok((await logLines())[0].includes('that is wrong · an invented reason'));
  const s = await post('verdict', { lookBackId: 'lb1', key: 'style', verdict: 'y' });
  assert.equal(s.body.growth.lookBack.style.verdict, 'y');
  await undoRecord(vault, v.body.receiptId);
  assert.equal((await get()).lookBack.sees[1].verdict, null);
});

test('known for: only his sentence, and Undo restores what he said before', async () => {
  await reset();
  const a = await post('known', { text: 'An invented first aim.' });
  const b = await post('known', { text: 'An invented second aim.' });
  assert.equal(b.body.growth.knownFor.text, 'An invented second aim.');
  assert.equal((await getRecord(b.body.receiptId)).kind, 'leader-known');
  await undoRecord(vault, b.body.receiptId);
  assert.equal((await get()).knownFor.text, 'An invented first aim.');
  await undoRecord(vault, a.body.receiptId);
  assert.equal((await get()).knownFor, null);
  assert.equal((await post('known', { text: '' })).status, 400);
});

test('guide seen needs no receipt', async () => {
  await reset();
  const r = await post('guide-seen');
  assert.equal(r.body.ok, true);
  assert.equal(r.body.receiptId, undefined);
  assert.equal(r.body.growth.guideSeen, true);
});

test('work news: Sorted resolves, Wrong removes, both undone exactly', async () => {
  await reset();
  const at = new Date(Date.now() - 2 * 86_400_000).toISOString();
  await writeLeader({ profile: { struggles: [{ text: 'An invented rota clash', at }, { text: 'An invented other thing', at }], working: [{ text: 'An invented win', at }] } });
  const g = await get();
  assert.equal(g.work.length, 3);
  const rota = g.work.find((w) => w.text === 'An invented rota clash');
  const win = g.work.find((w) => w.text === 'An invented win');

  const sorted = await post('work', { id: rota.id, action: 'sorted' });
  assert.equal(sorted.status, 200);
  assert.equal(sorted.body.growth.work.length, 2);
  assert.ok((await readLeaderState()).profile.struggles[0].resolvedAt);
  assert.equal((await getRecord(sorted.body.receiptId)).kind, 'leader-work');

  const wrong = await post('work', { id: win.id, action: 'wrong' });
  assert.equal(wrong.body.growth.work.length, 1);
  assert.equal((await readLeaderState()).profile.working.length, 0);

  await undoRecord(vault, wrong.body.receiptId);
  await undoRecord(vault, sorted.body.receiptId);
  const back = await readLeaderState();
  assert.equal(back.profile.working[0].text, 'An invented win');
  assert.equal(back.profile.struggles[0].resolvedAt, undefined);
  assert.equal((await get()).work.length, 3);

  assert.equal((await post('work', { id: 's-00000000', action: 'sorted' })).status, 404);
  assert.equal((await post('work', { id: rota.id, action: 'maybe' })).status, 400);
});

test('a focus with tries under it cannot be undone out from under them', async () => {
  await reset();
  const f = await post('focus', { catalogueId: 'stand-silence' });
  await post('try', { kind: 'landed' });
  await assert.rejects(undoRecord(vault, f.body.receiptId), /counted under it/);
  assert.equal((await get()).focus.catalogueId, 'stand-silence');
});

test('after a mid-day switch the new line is untried and can be skipped; the old try stays the old focus\'s', async () => {
  await reset();
  await post('focus', { catalogueId: 'say-early' });
  const t = await post('try', { kind: 'landed' });
  const s1 = await post('skip');
  const next = await post('focus', { catalogueId: 'grow-ask' });
  assert.equal(next.body.growth.focus.catalogueId, 'grow-ask');
  assert.equal(next.body.growth.todayTry, null, 'the old focus\'s try is not the new line\'s');
  assert.equal(next.body.growth.skippedToday, false);
  const s2 = await post('skip');
  assert.notEqual(s2.body.unchanged, true, 'the new line has its own skip');
  assert.notEqual(s2.body.receiptId, s1.body.receiptId);
  assert.equal(s2.body.growth.skippedToday, true);
  const one = await post('try', { kind: 'half' });
  assert.equal(one.body.growth.todayTry.receiptId, one.body.receiptId);
  assert.notEqual(one.body.growth.todayTry.receiptId, t.body.receiptId);
  assert.equal((await G.readGrowth()).tries.filter((x) => x.kind !== 'reh').length, 2, 'both tries stand, one per focus');
});

test('undoing an older verdict never wipes a newer one; in order, each undo puts back the one before', async () => {
  await reset();
  await G.updateGrowth((s) => {
    s.lookBacks.push({ id: 'lb2', date: today, createdAt: new Date().toISOString(), sees: [{ key: 'strength', text: 'Invented strength two.', basis: 'From 4 tries', verdict: null }], style: null, thenNow: null, next: null });
  });
  const r1 = await post('verdict', { lookBackId: 'lb2', key: 'strength', verdict: 'y' });
  const r2 = await post('verdict', { lookBackId: 'lb2', key: 'strength', verdict: 'n', tell: 'an invented tell' });
  assert.equal(r2.body.growth.lookBack.sees[0].verdict, 'n');
  const tellLine = (await logLines()).find((l) => l.includes('that is wrong · an invented tell'));
  assert.ok(tellLine);
  assert.equal((await getRecord(r2.body.receiptId)).undoData.wrote.verdict, 'n', 'the written verdict rides the undo');

  await assert.rejects(undoRecord(vault, r1.body.receiptId), /changed since/);
  const held = (await G.readGrowth()).lookBacks.find((l) => l.id === 'lb2').sees[0];
  assert.equal(held.verdict, 'n', 'the newer verdict stands');
  assert.equal(held.tell, 'an invented tell', 'and its tell');
  assert.ok((await logLines()).includes(tellLine), 'and its log line');
  assert.equal((await getRecord(r1.body.receiptId)).status, 'filed', 'the older receipt can still be undone later');

  await undoRecord(vault, r2.body.receiptId);
  assert.equal((await get()).lookBack.sees[0].verdict, 'y');
  assert.ok(!(await logLines()).includes(tellLine));
  assert.ok((await logLines()).some((l) => l.includes('Invented strength two.') && l.includes('that is right')));
  await undoRecord(vault, r1.body.receiptId);
  assert.equal((await get()).lookBack.sees[0].verdict, null);
  assert.ok(!(await logLines()).some((l) => l.includes('Invented strength two.')));
});

test('undoing a focus days later takes every line written for it, and says who is back only when they are', async () => {
  await reset();
  const d = (n) => G.addDays(today, n);
  const line = (date, focusId, text, extra = {}) => ({ date, kind: 'try', focusId, title: 'Invented', line: text, moment: 'whenever it fits today', why: 'Invented why.', returnOf: null, rehearse: null, refs: [], situation: null, ...extra });
  await G.updateGrowth((s) => {
    s.focuses.push({ id: 'fa', catalogueId: 'say-early', strand: 'say', startedOn: d(-5), at: `${d(-5)}T08:00:00.000Z`, endedOn: d(-3), endedHow: 'switched' });
    s.focuses.push({ id: 'fb', catalogueId: 'grow-ask', strand: 'grow', startedOn: d(-3), at: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    s.returns.push({ date: d(-1), focusId: 'fb' });
  });
  const priorEntry = line(d(-3), 'fa', 'Invented line for A on the switch day.');
  await writeLeader({ daily: [
    line(d(-4), 'fa', 'Invented line for A.'),
    line(d(-3), 'fb', 'Invented seed for B.', { seeded: true }),
    line(d(-2), 'fb', 'Invented day lane line for B.'),
    line(d(-1), 'fb', 'Invented line on a return day.'),
    line(today, 'fb', 'Invented line for B today.'),
  ] });
  const said = await G.undoGrowth(vault, { route: 'leader-focus', focusId: 'fb', switched: { id: 'fa', title: 'Say the hard thing early.', endedOn: null, endedHow: null }, priorEntry });
  const daily = (await readLeaderState()).daily;
  assert.deepEqual(daily.map((x) => [x.date, x.focusId]), [[d(-4), 'fa'], [d(-3), 'fa']], 'no line of the undone focus is left; the one its seed replaced is back');
  assert.equal((await G.readGrowth()).returns.length, 0);
  assert.equal(said, 'took Ask before you answer. back off, and Say the hard thing early. is your focus again');
  assert.equal((await get()).focus.catalogueId, 'say-early');

  // the focus it replaced is gone too: nothing is said about it
  await G.updateGrowth((s) => { s.focuses.push({ id: 'fc', catalogueId: 'stand-silence', strand: 'stand', startedOn: today, at: new Date().toISOString() }); });
  await writeLeader({ daily: [line(today, 'fc', 'Invented line for C.')] });
  const lone = await G.undoGrowth(vault, { route: 'leader-focus', focusId: 'fc', switched: { id: 'no-such-focus', title: 'An invented old focus.', endedOn: null, endedHow: null }, priorEntry: null });
  assert.ok(!/focus again/.test(lone), lone);
  assert.ok(!/An invented old focus/.test(lone));
  assert.deepEqual((await readLeaderState()).daily, []);
});

test('a skip keeps what he said about it: the store, the receipt and the Growth Log line carry the note', async () => {
  await reset();
  await post('focus', { catalogueId: 'grow-ask' });
  const s = await post('skip', { note: 'an invented   reason it did not come up' });
  assert.equal(s.status, 200);
  const rec = (await G.readGrowth()).skips[0];
  assert.equal(rec.note, 'an invented reason it did not come up');
  assert.ok((await logLines()).includes(`- ${today} · Developing people · did not get the chance to try "What would you try first?" · an invented reason it did not come up`));
  assert.match((await getRecord(s.body.receiptId)).text, /an invented reason it did not come up/);
  // and the client sends it: the screen's {note} reaches the route
  const src = (p) => readFile(path.join(import.meta.dirname, '..', '..', p), 'utf8');
  assert.match(await src('src/api.js'), /leaderGrowthSkip: \(conn, note\) => post\(conn, '\/api\/leader\/growth\/skip', note \? \{ note \} : \{\}\)/);
  assert.match(await src('src/leader/useGrowth.js'), /skip: \(c, b\) => api\.leaderGrowthSkip\(c, b\.note\)/);
});
