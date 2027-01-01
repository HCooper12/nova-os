// THE ANSWER THAT LANDED IN HIS POCKET (18 Oct 2026). iOS froze the phone
// mid-poll twice in a week while the answer sat finished on the Mac for
// 35 s and 7.5 min. When an ask finishes and its client has not polled for
// five seconds, a tier-now alert pushes; a client that is polling never
// sees one, and the alert closes the moment the phone picks the answer up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'nova-answer-ready-'));
const { watchAnswer, noteAnswerPoll, answerReadyAlert, normalizeAlert, raiseAlert, _setAlertDepsForTests, _answerWatchForTests } = await import('../lib/alerts.js');

// the notice's wording and the second channel, stood in for: no model, no Telegram
const quietDeps = { compose: async () => ({ line: 'Sir, my answer is ready.', by: 'code' }), telegram: async () => false };

// a hand-cranked clock and timer queue: no real waiting
function rig() {
  let t = 1_000_000;
  const timers = [];
  return {
    now: () => t,
    setT: (fn, ms) => { timers.push({ at: t + ms, fn }); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        t = next.at;
        await next.fn();
      }
      t = end;
    },
  };
}

test('the alert has the bounded anatomy: label, one sentence, open the voice screen', () => {
  for (const [agent, label, who] of [['nova', 'NOVA', 'Nova'], ['coach', 'COACH', 'Coach'], ['leader', 'LEAD', 'Leader']]) {
    const a = normalizeAlert(answerReadyAlert({ jobId: 'abc12345', agent }));
    assert.equal(a.tier, 'now');
    assert.equal(a.label, label);
    assert.equal(a.what, `${who}'s answer is ready`);
    assert.deepEqual(a.action, { label: 'Open', open: '#/voice' });
    assert.equal(a.dedupeKey, 'answer:abc12345');
  }
});

test('an answer finished while the phone was frozen pushes once', async () => {
  const r = rig();
  const raised = [];
  const job = { status: 'running' };
  watchAnswer('j1', { agent: 'coach', getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'al1' }; } });
  noteAnswerPoll('j1', { now: r.now() });
  await r.advance(3000);
  noteAnswerPoll('j1', { now: r.now() }); // last look at t+3s, then iOS froze it
  await r.advance(1000);
  job.status = 'ready';
  await r.advance(1000); // the watcher sees it finish
  assert.equal(raised.length, 0, 'not before five quiet seconds');
  await r.advance(5000);
  assert.equal(raised.length, 1);
  assert.equal(raised[0].label, 'COACH');
  await r.advance(20_000);
  assert.equal(raised.length, 1, 'once');
});

test('a phone that keeps polling never sees the alert', async () => {
  const r = rig();
  const raised = [];
  const job = { status: 'running' };
  watchAnswer('j2', { getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'x' }; } });
  await r.advance(2000);
  job.status = 'ready';
  await r.advance(1000);
  noteAnswerPoll('j2', { now: r.now() }); // the very next poll picks it up
  await r.advance(10_000);
  assert.equal(raised.length, 0);
  assert.equal(_answerWatchForTests().has('j2'), false, 'the watch is cleaned up');
});

test('a job that errors or vanishes announces nothing', async () => {
  const r = rig();
  const raised = [];
  let job = { status: 'running' };
  watchAnswer('j3', { getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'x' }; } });
  await r.advance(1500);
  job = { status: 'error' };
  await r.advance(10_000);
  assert.equal(raised.length, 0);
  assert.equal(_answerWatchForTests().has('j3'), false);
});

test('no cap: a seven-minute answer is still watched and still announced', async () => {
  const r = rig();
  const raised = [];
  const job = { status: 'running' };
  watchAnswer('j4', { getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'x' }; } });
  await r.advance(7 * 60_000);
  job.status = 'ready';
  await r.advance(7000);
  assert.equal(raised.length, 1);
});

// 29 Oct 2026: the watcher notices "ready" on its own 1 s tick; a phone polling
// every 150 ms picked the answer up INSIDE that second, its last look was
// stamped before completedAt, and 8 of 12 spoken asks on 26-28 Oct pushed
// "Nova's answer is ready" mid-conversation. The poll that hands the answer
// over settles it, whichever side noticed first.
test('the poll that hands over the finished answer is never a missed answer', async () => {
  const r = rig();
  const raised = [];
  const job = { status: 'running' };
  watchAnswer('j5', { getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'x' }; } });
  await r.advance(1500);          // the watcher looked at 1 s (running)
  job.status = 'ready';
  noteAnswerPoll('j5', { now: r.now(), delivered: true });   // the phone got it at 1.5 s, then stopped polling
  await r.advance(30_000);
  assert.equal(raised.length, 0, 'no push for an answer already in his hands');
  assert.equal(_answerWatchForTests().has('j5'), false);
});

test('without the delivered mark the same timing still pushes (the bug, pinned)', async () => {
  const r = rig();
  const raised = [];
  const job = { status: 'running' };
  watchAnswer('j6', { getJob: () => job, now: r.now, setT: r.setT, ...quietDeps, raise: async (a) => { raised.push(a); return { id: 'x' }; } });
  await r.advance(1500);
  job.status = 'ready';
  noteAnswerPoll('j6', { now: r.now() });
  await r.advance(30_000);
  assert.equal(raised.length, 1);
});

/* ------------------------------------- the notice says what it is about -- */
// 1 Jan 2027: "Nova's answer is ready" named nothing, and with no phone
// registered for push it reached nobody.

async function unseen(id, { pushed = { sent: 0 }, compose, telegram, text = 'You slept **well** this week. Two nights ran short.', ask = 'how did I sleep this week', during } = {}) {
  const r = rig();
  const raised = [];
  const asked = [];
  const told = [];
  const job = { status: 'ready', result: { text } };
  watchAnswer(id, {
    ask, getJob: () => job, now: r.now, setT: r.setT,
    raise: async (a) => { raised.push(a); return { id: 'al', pushed }; },
    compose: compose || (async (input) => { asked.push(input); during?.(r); return { line: 'Sir, I have an answer on your sleep this week.', by: 'local' }; }),
    telegram: telegram || (async (line) => { told.push(line); return true; }),
  });
  await r.advance(7000);
  return { raised, asked, told };
}

test('the notice carries a line about his question, and goes by Telegram when no device took the push', async () => {
  const { raised, asked, told } = await unseen('k1', { ask: '[On his screen right now: a card.]\n\nhow did I sleep this week' });
  assert.equal(asked[0].ask, 'how did I sleep this week', 'his words, without the screen block');
  assert.equal(asked[0].title, 'You slept well this week.');
  assert.equal(asked[0].mode, 'answer');
  assert.equal(raised[0].push.title, 'Nova');
  assert.equal(raised[0].push.body, 'Sir, I have an answer on your sleep this week.');
  assert.equal(raised[0].push.pastQuiet, true);
  assert.deepEqual(told, ['Sir, I have an answer on your sleep this week.']);
});

test('a push a device took, or one kept back on purpose, is never repeated on Telegram', async () => {
  for (const [i, pushed] of [{ sent: 1 }, { sent: 0, held: true }, { sent: 0, quiet: true }, { sent: 0, standby: true }].entries()) {
    const { told } = await unseen(`m${i}`, { pushed });
    assert.deepEqual(told, [], JSON.stringify(pushed));
  }
});

test('he comes back while the line is being worded: no alert at all', async () => {
  const { raised, told } = await unseen('n1', { during: (r) => noteAnswerPoll('n1', { now: r.now(), delivered: true }) });
  assert.equal(raised.length, 0);
  assert.equal(told.length, 0);
});

test('raiseAlert hands pastQuiet to the push, and leaves it off for every other alert', async () => {
  const notes = [];
  _setAlertDepsForTests({ push: async (n) => { notes.push(n); return { sent: 1 }; }, gate: async () => true, broadcast: async () => {} });
  try {
    await raiseAlert(answerReadyAlert({ jobId: 'abcdef01', agent: 'nova', line: 'Sir, my answer is ready.' }));
    await raiseAlert({ tier: 'now', label: 'TRAIN', what: 'Your session is still open', kind: 'x', dedupeKey: 'other:1' });
  } finally { _setAlertDepsForTests(null); }
  assert.equal(notes[0].pastQuiet, true);
  assert.equal(notes[0].body, 'Sir, my answer is ready.');
  assert.equal('pastQuiet' in notes[1], false);
});
