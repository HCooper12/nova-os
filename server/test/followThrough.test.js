// A finished job comes back to the conversation (lib/followThrough.js). The
// incident: 29 Dec 2026, a reel handed to the Watcher, finished in under two
// minutes, and nothing ever came back. The Inbox store and the conversation
// record here are the real ones on a temp folder; every channel to a phone
// and the model are stubs.
import { mkdtemp, rm, readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-follow-'));
process.env.NOVA_DATA_DIR = path.join(root, 'data');
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.TELEGRAM_CHAT_ID;
const vault = path.join(root, 'a vault');
await mkdir(vault, { recursive: true });

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

const F = await import('../lib/followThrough.js');
const store = await import('../lib/inboxStore.js');
const { readTurns } = await import('../lib/conversationLog.js');
const events = await import('../lib/events.js');

const STATE = path.join(process.env.NOVA_DATA_DIR, 'follow-through.json');
const T0 = Date.parse('2027-01-10T02:00:00Z');
const LONG = `# Notes\n\n**Source:** https://example.com/reel\n\nThree flatbreads from one dough. ${'The dough rests, then it is rolled thin and cooked hot. '.repeat(14)}`;

let clock;
let calls;
let n = 0;
function stub(over = {}) {
  clock = T0;
  calls = { push: [], telegram: [], compose: [] };
  F._setFollowThroughDepsForTests({
    now: () => clock,
    sendPush: async (note) => { calls.push.push(note); return { sent: 1 }; },
    sendTelegramText: async (line) => { calls.telegram.push(line); return true; },
    telegramConfigured: async () => true,
    subscriptionCount: async () => 0,
    composeDoneLine: async (input) => { calls.compose.push(input); return { line: 'Sir, I have finished the flatbreads.', by: 'local' }; },
    phoneWatching: async () => false,
    ...over,
  });
}
test.beforeEach(async () => {
  F._resetFollowThroughForTests();
  await rm(STATE, { force: true });
  stub();
  await F.initFollowThrough({ vaultPath: vault });
});
test.after(async () => {
  F._resetFollowThroughForTests();
  F._setFollowThroughDepsForTests(null);
  await rm(root, { recursive: true, force: true });
});

const newId = () => `rec${String(n += 1).padStart(5, '0')}`;
const job = { ask: 'watch this and develop recipes from it', what: "the Watcher's read", verb: 'video.watch', door: 'voice' };
async function running(extra = {}, promise = {}) {
  const id = newId();
  await store.createRecord({ id, kind: 'video', text: 'Watch', status: 'classifying', createdAt: new Date(clock).toISOString(), ...extra });
  await F.promiseIfRunning(id, { ...job, ...promise });
  return id;
}
const rowsFor = async (id) => (await readTurns({ limit: 0 })).filter((r) => r.id.startsWith(`ft-${id}`));
const rawRowCount = async (id) => {
  const dir = path.join(process.env.NOVA_DATA_DIR, 'conversation');
  let count = 0;
  for (const f of existsSync(dir) ? await readdir(dir) : []) count += (await readFile(path.join(dir, f), 'utf8')).split(`"id":"ft-${id}"`).length - 1;
  return count;
};
const entry = (id) => F._followThroughEntries().find((e) => e.recordId === id);
async function until(fn, what) {
  for (let i = 0; i < 400; i += 1) { if (await fn()) return; await new Promise((r) => setTimeout(r, 5)); }
  assert.fail(`never happened: ${what}`);
}
const filed = (body, extra = {}) => ({ status: 'filed', destination: 'Wiki/Sources/Flatbreads.md', decision: { title: 'Three flatbreads.', payload: { body } }, ...extra });
// settle through the real store, a minute and a half later, and wait for the notice
async function settle(id, patch, { after = 102_000 } = {}) {
  clock += after;
  await store.updateRecord(id, patch);
  await until(() => entry(id)?.notice, 'the return');
  return entry(id);
}

/* ---------------------------------------------------------------- the line -- */

test('a job that files comes back once, even when the hook and the tick both fire', async () => {
  // a slow write holds the first return open while every other caller arrives
  const { appendTurns } = await import('../lib/conversationLog.js');
  stub({ appendTurns: async (rows) => { await new Promise((r) => setTimeout(r, 30)); return appendTurns(rows); } });
  const id = await running();
  clock += 102_000;
  const rec = await store.updateRecord(id, filed('A short read.'));
  F.onRecordChange(rec, 'classifying');
  await Promise.all([F.reconcile(), F.reconcile()]);
  await until(() => entry(id)?.notice, 'the return');
  await F.reconcile();
  assert.equal(await rawRowCount(id), 1, 'one line on disk, not one that collapses to one');
  const [row] = await rowsFor(id);
  assert.equal(row.id, `ft-${id}`);
  assert.equal(row.text, 'Done, sir. Three flatbreads.\n\nA short read.\n\nIt is kept in Wiki/Sources/Flatbreads.md.');
  assert.equal(row.who, 'nova');
  assert.equal(row.via, 'voice');
  assert.equal(calls.push.length, 1);
});

test('a long read becomes a document he can open; a short one and a project\'s do not', async () => {
  const long = await running();
  const e = await settle(long, filed(LONG));
  assert.match(e.documentId, /^[0-9a-f]{8}$/);
  const [row] = await rowsFor(long);
  assert.ok(row.text.endsWith(`\n[[artifact:${e.documentId}]]`));
  const { getArtifact } = await import('../lib/artifacts.js');
  const doc = await getArtifact(vault, e.documentId);
  assert.equal(doc.title, 'Three flatbreads');
  assert.equal(doc.question, job.ask);
  assert.ok(doc.body.includes('The dough rests'));

  const short = await running();
  assert.equal((await settle(short, filed('Short.'))).documentId, undefined);
  const project = await running({ projectId: 'abcdef01' });
  assert.equal((await settle(project, filed(LONG))).documentId, undefined);
  const [prow] = await rowsFor(project);
  assert.ok(!prow.text.includes('[[artifact:'));
  assert.equal(prow.projectId, 'abcdef01');
});

test('a document that cannot be written costs the document, never the line', async () => {
  stub({ writeArtifactFile: async () => { throw new Error('the disk said no'); } });
  const id = await running();
  await settle(id, filed(LONG));
  assert.match((await rowsFor(id))[0].text, /It is kept in Wiki\/Sources\/Flatbreads\.md\.$/);
});

test('waiting on him, and failed, each say so', async () => {
  const waiting = await running();
  await settle(waiting, { status: 'pending', decision: { title: 'A brief on ovens', payload: { body: '# Brief\n\nStone holds heat.' } } });
  assert.equal((await rowsFor(waiting))[0].text, 'Done, sir. A brief on ovens.\n\nStone holds heat.\n\nIt is in your Inbox, waiting for your yes.');
  const failed = await running();
  const e = await settle(failed, { status: 'error', error: 'yt-dlp: fetch failed' });
  assert.equal(e.outcome, 'failed');
  assert.equal((await rowsFor(failed))[0].text, "Sir, the Watcher's read did not finish: The Mac couldn't reach the internet. Nothing was lost. It is in your Inbox, where you can run it again.");
});

test('he took it back: the promise closes with no line and no notice', async () => {
  const id = await running();
  clock += 60_000;
  await store.updateRecord(id, { status: 'discarded' });
  await until(() => entry(id).returnedAt, 'the close');
  await F.reconcile();
  assert.equal(entry(id).outcome, 'withdrawn');
  assert.deepEqual(await rowsFor(id), []);
  assert.equal(calls.push.length, 0);
});

test('a retry of one that failed comes back again, as a new line', async () => {
  const id = await running();
  await settle(id, { status: 'error', error: 'timed out' });
  await store.updateRecord(id, { status: 'classifying', error: null });
  await until(() => !entry(id).returnedAt, 'the reopening');
  await settle(id, filed('It worked.'));
  const rows = await rowsFor(id);
  assert.deepEqual(rows.map((r) => r.id).sort(), [`ft-${id}`, `ft-${id}-r1`]);
  assert.match(rows.find((r) => r.id.endsWith('-r1')).text, /^Done, sir\./);
});

/* -------------------------------------------------------------- the promise -- */

test('a record that already filed is not promised; one that failed at once comes straight back', async () => {
  const done = newId();
  await store.createRecord({ id: done, status: 'filed', createdAt: new Date(clock).toISOString() });
  assert.equal(await F.promiseIfRunning(done, job), null);
  assert.equal(entry(done), undefined);
  const dead = newId();
  await store.createRecord({ id: dead, status: 'error', error: 'no video in that post', createdAt: new Date(clock - 2000).toISOString() });
  await F.promiseIfRunning(dead, job);
  assert.match((await rowsFor(dead))[0].text, /did not finish/);
  assert.equal(entry(dead).notice.why, 'finished at once');
  const old = newId();
  await store.createRecord({ id: old, status: 'error', createdAt: new Date(clock - 60_000).toISOString() });
  assert.equal(await F.promiseIfRunning(old, job), null);
});

test('the promise keeps his words without the screen block, and is made once', async () => {
  const id = await running({}, { ask: '[On his screen right now: a card.]\n\nwatch this reel' });
  await F.promiseIfRunning(id, job);
  assert.equal(entry(id).ask, 'watch this reel');
  assert.equal(F._followThroughEntries().filter((e) => e.recordId === id).length, 1);
});

test('runVerb: a job verb\'s record is promised with no help from the verb', async () => {
  const { runVerb } = await import('../lib/verbs.js');
  const jobs = await import('../lib/verbJobs.js');
  const id = newId();
  jobs._setJobLanesForTests({
    startVideoWatch: async () => store.createRecord({ id, kind: 'video', text: 'Watch', status: 'classifying', createdAt: new Date(clock).toISOString() }),
  });
  try {
    const out = await runVerb(vault, 'watch this for me', { verb: 'video.watch', args: { url: 'https://www.youtube.com/watch?v=abcdefghijk' } }, { source: 'voice', direct: true });
    assert.match(out.acted.said, /comes back to you here/);
    await until(() => entry(id), 'the promise');
    assert.equal(entry(id).ask, 'watch this for me');
    assert.equal(entry(id).verb, 'video.watch');
    assert.equal(entry(id).what, "the Watcher's read");
  } finally { jobs._setJobLanesForTests(null); }
});

test('a restart in the middle of a job ends in an honest line', async () => {
  const id = await running();
  F._resetFollowThroughForTests(); // the process is gone; the file is not
  await store.reapOrphanedClassifying();
  clock += 5 * 60_000;
  await F.initFollowThrough({ vaultPath: vault });
  assert.match((await rowsFor(id))[0].text, /did not finish: the server restarted while it was running\. Nothing was lost\./);
});

test('at most 300 are kept, and an open promise is never the one dropped', async () => {
  F._resetFollowThroughForTests();
  const old = Array.from({ length: 310 }, (_, i) => ({ recordId: `old${i}`, promisedAt: new Date(T0).toISOString(), returnedAt: i === 0 ? null : new Date(T0).toISOString(), outcome: 'done', notice: { why: 'x' } }));
  await writeFile(STATE, JSON.stringify({ entries: old }));
  stub({ getRecord: async (id) => ({ id, status: 'classifying' }) });
  await F.initFollowThrough({ vaultPath: vault });
  await F.promiseIfRunning('fresh001', job);
  const kept = F._followThroughEntries();
  assert.equal(kept.length, 300);
  assert.equal(kept[0].recordId, 'old0');
  assert.equal(kept.at(-1).recordId, 'fresh001');
});

/* --------------------------------------------------------------- the notice -- */

test('no notice under twenty seconds, and none while he is in the app', async () => {
  const quick = await running();
  assert.equal((await settle(quick, filed('x'), { after: 19_000 })).notice.why, 'finished at once');
  stub({ phoneWatching: async () => true });
  const watched = await running();
  const e = await settle(watched, filed('x'));
  assert.equal(e.notice.why, 'he is in the app');
  assert.equal(calls.push.length + calls.telegram.length + calls.compose.length, 0);
  assert.equal((await rowsFor(watched)).length, 1, 'the line in the chat is there either way');
});

test('a push a phone took is the only channel used, past quiet hours within the hour', async () => {
  const id = await running();
  const e = await settle(id, filed('x'));
  assert.equal(e.notice.via, 'push');
  assert.equal(calls.telegram.length, 0);
  assert.deepEqual(calls.push[0], {
    title: 'Nova', body: 'Sir, I have finished the flatbreads.', tag: `ft-${id}`, url: './#/voice', kind: 'answer-returned', pastQuiet: true,
  });
  const slow = await running();
  await settle(slow, filed('x'), { after: F.ASKED_RECENTLY_MS + 1000 });
  assert.equal(calls.push[1].pastQuiet, false);
});

test('no phone registered: the same line goes by Telegram, and says so only when it went', async () => {
  const none = async (note) => { calls.push.push(note); return { sent: 0 }; };
  stub({ sendPush: none });
  const id = await running();
  assert.equal((await settle(id, filed('x'))).notice.via, 'telegram');
  assert.deepEqual(calls.telegram, ['Sir, I have finished the flatbreads.']);
  stub({ sendPush: none, sendTelegramText: async () => false, telegramConfigured: async () => false });
  const lost = await running();
  const e = await settle(lost, filed('x'));
  assert.equal(e.notice.via, null);
  assert.equal(e.notice.why, 'no phone is registered for notifications and Telegram is not set up');
});

test('held for quiet hours: kept with its time, and sent by the tick after it, once', async () => {
  const deliverAt = new Date(T0 + 5 * 3600_000).toISOString();
  stub({ sendPush: async () => ({ sent: 0, held: true, deliverAt }) });
  const id = await running();
  const e = await settle(id, filed('x'));
  assert.equal(e.notice.dueAt, deliverAt);
  assert.equal(e.notice.at, null);
  await F.reconcile();
  assert.deepEqual(calls.telegram, [], 'not before the window ends');
  clock = Date.parse(deliverAt) + 1000;
  await F.reconcile();
  await F.reconcile();
  assert.deepEqual(calls.telegram, ['Sir, I have finished the flatbreads.']);
  assert.equal(e.notice.via, 'telegram');
});

test('held, with a phone registered: the push queue sent it, so nothing is repeated', async () => {
  const deliverAt = new Date(T0 + 3600_000).toISOString();
  stub({ sendPush: async () => ({ sent: 0, held: true, deliverAt }), subscriptionCount: async () => 1 });
  const id = await running();
  const e = await settle(id, filed('x'));
  clock = Date.parse(deliverAt) + 1000;
  await F.reconcile();
  assert.equal(e.notice.via, 'push');
  assert.deepEqual(calls.telegram, []);
});

test('kept quiet by the policy, or standing by: no other channel is tried', async () => {
  for (const back of [{ sent: 0, quiet: true }, { sent: 0, standby: true }]) {
    stub({ sendPush: async () => back });
    const id = await running();
    const e = await settle(id, filed('x'));
    assert.equal(e.notice.via, null);
    assert.ok(e.notice.why);
    assert.deepEqual(calls.telegram, []);
  }
});

/* ------------------------------------------------------------ the pure parts -- */

test('gistOf: the verdict, else the first prose, in plain text', () => {
  assert.equal(F.gistOf('# T\n\n**Source:** x\n\n**Verdict:** Partially useful: the *rest* is filler.\n\nMore.'), 'Verdict: Partially useful: the rest is filler.');
  assert.equal(F.gistOf('## Head\n\nSee [the page](https://example.com) and [[Wiki/Bread|bread]],\nthen **bake**.\n\nNext.'), 'See the page and bread, then bake.');
  assert.equal(F.gistOf('# Only a heading\n'), '');
  const sentence = `${'word '.repeat(40)}end. `;
  const cut = F.gistOf(sentence.repeat(4));
  assert.ok(cut.length <= 420 && cut.endsWith('end.'));
  const run = F.gistOf('word '.repeat(200));
  assert.ok(run.length <= 420 && run.endsWith('word…'));
});

test('returnLine: no title falls back to what was asked for, and no destination says nothing of one', () => {
  assert.equal(F.returnLine({ status: 'filed' }, { what: 'the research' }).text, 'Done, sir. The research.');
  assert.equal(F.returnLine({ status: 'error' }, {}, { cause: 'It broke.' }).text, 'Sir, that job did not finish: It broke. Nothing was lost. It is in your Inbox, where you can run it again.');
});

test('phoneWatching: a stream from off this Mac, until it closes', () => {
  const stream = () => Object.assign(new EventEmitter(), { set() {}, write() {}, flushHeaders() {} });
  const mac = stream();
  const local6 = stream();
  const unnamed = stream();
  events.subscribe(mac, { remote: '127.0.0.1' });
  events.subscribe(local6, { remote: '::ffff:127.0.0.1' });
  events.subscribe(unnamed);
  assert.equal(events.phoneWatching(), false);
  const phone = stream();
  events.subscribe(phone, { remote: '100.64.0.9, 127.0.0.1' });
  assert.equal(events.phoneWatching(), true);
  phone.emit('close');
  assert.equal(events.phoneWatching(), false);
  for (const s of [mac, local6, unnamed]) s.emit('close');
  assert.equal(events.clientCount(), 0);
});

// ONE NOTICE PER FINISHED JOB. Before this guard a brief he asked for in the
// conversation would reach his phone twice: the Inbox's own "Research brief"
// push (and its Telegram card), then the rail's sentence.
test('a promised record is told once: the Inbox\'s own push stands aside for the rail', async () => {
  const push = await import('../lib/push.js');
  await (await import('../lib/quietHours.js')).setQuietHours({ enabled: false });
  const sent = [];
  push._setPushTransportForTests(async (note) => { sent.push(note); return { sent: 1 }; });
  try {
    // promised: the store must not push for it
    const mine = await running({ kind: 'research', source: 'voice' });
    assert.equal(F.ownsNotice(mine), true);
    clock += 90_000;
    await store.updateRecord(mine, { status: 'pending', decision: { title: 'Flatbread methods', payload: { body: 'Short.' } } });
    // not promised: the store pushes for it exactly as it always did
    const other = newId();
    await store.createRecord({ id: other, kind: 'research', source: 'voice', text: 'Other', status: 'classifying', createdAt: new Date(clock).toISOString() });
    assert.equal(F.ownsNotice(other), false);
    await store.updateRecord(other, { status: 'pending', decision: { title: 'Another brief', payload: { body: 'Short.' } } });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(sent.filter((s) => s.tag === `record-${mine}`).length, 0, 'the Inbox pushed for a record the rail owns');
    assert.equal(sent.filter((s) => s.tag === `record-${other}`).length, 1, 'an ordinary record lost its push');
    // and the rail told him itself, once
    assert.equal(calls.push.filter((p) => p.tag === `ft-${mine}`).length, 1);
  } finally {
    push._setPushTransportForTests(null);
  }
});

/* ---------------------------------------------- jobs that are not records -- */

// 2 Jan 2027, his yes: a deep weave, a book and research queued for tonight
// come back too. None of them settles an Inbox record, so each describes its
// job in that shape (followView) and the rail is the same one.
const ingest = await import('../lib/ingest.js');
const overnight = await import('../lib/overnight.js');
const JOBS = path.join(process.env.NOVA_DATA_DIR, 'ingest');
const weaveFile = async (job) => { await mkdir(JOBS, { recursive: true }); await writeFile(path.join(JOBS, `${job.id}.json`), JSON.stringify({ createdAt: new Date(T0).toISOString(), changes: [], summary: '', ...job })); };
const page = (p, kind = 'new') => ({ path: p, kind, content: 'x' });

test('jobRef reads the job an act started from its undo, whichever store holds it', () => {
  assert.deepEqual(F.jobRef({ ingestJobId: 'aaaa1111', what: 'the weave' }), { id: 'aaaa1111', lane: 'ingest' });
  assert.deepEqual(F.jobRef({ overnightId: 'bbbb2222' }), { id: 'bbbb2222', lane: 'overnight' });
  assert.deepEqual(F.jobRef({ recordId: 'cccc3333' }), { id: 'cccc3333', lane: null });
  assert.equal(F.jobRef({ verb: 'timer.start' }), null);
  assert.equal(F.jobRef(null), null);
});

test('a weave comes back once its pages are drafted: what it was about, how many, and that nothing is written yet', async () => {
  let view = { id: 'aaaa1111', status: 'classifying', createdAt: new Date(T0).toISOString(), decision: { title: null } };
  stub({ getIngest: async () => view });
  await F.promiseIfRunning('aaaa1111', { ...job, what: 'the weave', verb: 'video.analyse', lane: 'ingest' });
  assert.equal(await F.jobRunning({ id: 'aaaa1111', lane: 'ingest' }), true);
  await F.onJobChange('aaaa1111'); // progress, not an end
  assert.equal((await rowsFor('aaaa1111')).length, 0);
  await weaveFile({ id: 'aaaa1111', status: 'ready', summary: 'Two ideas worth keeping from the talk.', changes: [page('Wiki/Concepts/A.md'), page('Wiki/Sources/Source — The Talk.md'), page('Wiki/index.md', 'updated')] });
  view = await ingest.followView('aaaa1111');
  clock += 300_000;
  await Promise.all([F.onJobChange('aaaa1111'), F.onJobChange('aaaa1111'), F.reconcile()]);
  await until(() => entry('aaaa1111')?.notice, 'the return');
  const rows = await rowsFor('aaaa1111');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, 'Done, sir. The Talk.\n\nTwo ideas worth keeping from the talk.\n\n3 pages are drafted, waiting for your yes. Nothing is written until then.');
  assert.equal(await rawRowCount('aaaa1111'), 1);
  assert.equal(calls.push.length, 1);
});

test('a book is named by title and author, and an applied or undone weave reads as such', async () => {
  await weaveFile({ id: 'aaaa2222', status: 'ready', book: { title: 'A Book', author: 'An Author' }, changes: [page('Wiki/Sources/X.md')] });
  const v = await ingest.followView('aaaa2222');
  assert.equal(v.decision.title, 'A Book by An Author');
  assert.match(v.waitingWords, /^1 page is drafted, /);
  await weaveFile({ id: 'aaaa3333', status: 'applied', changes: [page('a.md')] });
  assert.deepEqual([(await ingest.followView('aaaa3333')).status, (await ingest.followView('aaaa3333')).destination], ['filed', 'your vault, 1 page']);
  await weaveFile({ id: 'aaaa4444', status: 'undone' });
  assert.equal((await ingest.followView('aaaa4444')).status, 'undone');
  assert.equal(await ingest.followView('aaaa9999'), null);
});

test('a weave that failed points at the Inbox only when something was kept there', async () => {
  await weaveFile({ id: 'aaaa5555', status: 'running' }); // its process went with a restart
  const lost = F.returnLine(await ingest.followView('aaaa5555'), { what: 'the weave' }, { cause: 'the server restarted while it was running' });
  assert.equal(lost.text, 'Sir, the weave did not finish: the server restarted while it was running. Nothing was written. Ask me again and I will start it over.');
  await weaveFile({ id: 'aaaa6666', status: 'error', error: 'x', keptAs: 'dddd4444', keptWhy: 'no transcript' });
  const kept = await ingest.followView('aaaa6666');
  assert.equal(kept.error, 'no transcript');
  assert.match(F.returnLine(kept, { what: 'the weave' }, { cause: 'no transcript' }).text, /It is in your Inbox, where you can run it again\.$/);
});

test('a kept weave he retries is a new job, and the promise follows it', async () => {
  const views = { aaaa7777: { id: 'aaaa7777', status: 'classifying', createdAt: new Date(T0).toISOString(), decision: {} } };
  stub({ getIngest: async (id) => views[id] || null });
  await F.promiseIfRunning('aaaa7777', { ...job, what: 'the weave', lane: 'ingest' });
  views.aaaa7777 = { ...views.aaaa7777, status: 'error', error: 'no transcript' };
  clock += 60_000;
  await F.onJobChange('aaaa7777');
  assert.equal(entry('aaaa7777').outcome, 'failed');
  views.aaaa8888 = { id: 'aaaa8888', status: 'classifying', createdAt: new Date(clock).toISOString(), decision: {} };
  await F.followRetry('aaaa7777', { id: 'aaaa8888', lane: 'ingest' });
  assert.equal(entry('aaaa8888').ask, entry('aaaa7777').ask);
  assert.equal(entry('aaaa8888').lane, 'ingest');
  assert.equal(await F.followRetry('nobody00', { id: 'aaaa9990', lane: 'ingest' }), null, 'one he never asked for in the chat is not promised');
});

test('research queued for tonight: a first failure stays quiet, the brief comes back once, and its record does not notify as well', async () => {
  const item = await overnight.enqueueOvernight({ question: 'what does the evidence say about naps' });
  await F.promiseIfRunning(item.id, { ...job, what: 'the overnight research', verb: 'research.run', lane: 'overnight' });
  assert.equal(entry(item.id).lane, 'overnight');
  const put = async (patch) => { // the queue file, as the runner leaves it
    const f = path.join(process.env.NOVA_DATA_DIR, (await readdir(process.env.NOVA_DATA_DIR)).find((x) => /overnight/.test(x)));
    const s = JSON.parse(await readFile(f, 'utf8')); s.items = s.items.map((i) => (i.id === item.id ? { ...i, ...patch } : i)); await writeFile(f, JSON.stringify(s));
  };
  await put({ status: 'error', error: 'the web was unreachable' });
  await F.reconcile();
  assert.equal(entry(item.id).returnedAt, null, 'it runs again tomorrow night: nothing to say yet');
  const rec = newId();
  await store.createRecord({ id: rec, kind: 'research', text: 'naps', status: 'filed', destination: 'Research', createdAt: new Date(clock).toISOString(), decision: { title: 'Naps, the evidence', payload: { body: LONG } } });
  F.linkResult(item.id, rec);
  assert.equal(F.ownsNotice(rec), true);
  await put({ status: 'done', recordId: rec, error: null });
  clock += 5 * 3600_000;
  await F.reconcile(); await F.reconcile();
  const rows = await rowsFor(item.id);
  assert.equal(rows.length, 1);
  assert.match(rows[0].text, /^Done, sir\. Naps, the evidence\./);
  assert.match(rows[0].text, /\[\[artifact:[a-z0-9]+\]\]$/);
  assert.equal(calls.push[0].pastQuiet, false, 'asked hours ago: quiet hours hold it until morning');
});

test('tonight\'s research that failed on both nights says so, and one taken off the queue says nothing', async () => {
  const view = { id: 'bbbb3333', status: 'classifying', createdAt: new Date(T0).toISOString(), decision: {} };
  const held = { bbbb3333: view, bbbb4444: { ...view, id: 'bbbb4444' } };
  stub({ getOvernight: async (id) => held[id] || null });
  await F.promiseIfRunning('bbbb3333', { ...job, what: 'the overnight research', lane: 'overnight' });
  await F.promiseIfRunning('bbbb4444', { ...job, lane: 'overnight' });
  held.bbbb3333 = { ...view, status: 'error', error: 'no sources', retryWords: 'I tried on two nights.' };
  delete held.bbbb4444;
  clock += 60_000;
  await F.reconcile();
  assert.match((await rowsFor('bbbb3333'))[0].text, /^Sir, the overnight research did not finish: .+\. I tried on two nights\.$/);
  assert.equal(entry('bbbb4444').outcome, 'gone');
  assert.equal((await rowsFor('bbbb4444')).length, 0);
});
