// The voice chat <-> the conversation record (src/conversationSync.js).
// His 25 Sep ask: what he says to Nova always appears in the voice chat as a
// record. These pin the two directions: every settled line goes up exactly
// once per wording, and the record's lines come down without disturbing the
// ones the chat already holds.
import test from 'node:test';
import assert from 'node:assert/strict';

const { deviceName, deviceId, cidOf, chatIds, textKey, pendingTurns, mergeRecord, whereLabel } = await import('../../src/conversationSync.js');

const DEV = 'abc12345';

test('deviceName reads the four real user agents', () => {
  assert.equal(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15'), 'iPhone');
  assert.equal(deviceName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'), 'Mac');
  assert.equal(deviceName('Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)'), 'iPad');
  assert.equal(deviceName(''), '');
});

test('deviceId is made once and kept', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const a = deviceId(storage);
  assert.match(a, /^[a-z0-9]{6,16}$/);
  assert.equal(deviceId(storage), a);
  // storage that throws (private mode) still yields an id, never a crash
  assert.equal(deviceId({ getItem: () => { throw new Error('denied'); } }), 'nostore0');
});

test('his question is pending the moment it is in the chat; a streaming reply is not', () => {
  const chat = [
    { at: 1000, who: 'you', text: 'how did I sleep', via: 'presence' },
    { at: 1001, who: 'nova', text: 'Seven', streaming: true },
    { at: 1002, who: 'nova', text: '', typing: true },
    { who: 'nova', text: 'demo line with no clock' },
  ];
  const up = pendingTurns(chat, {}, { dev: DEV, device: 'iPhone' });
  assert.equal(up.length, 1);
  assert.deepEqual(up[0], { id: `${DEV}-1000-you`, at: new Date(1000).toISOString(), who: 'you', text: 'how did I sleep', via: 'presence', device: 'iPhone' });
});

test('a line goes up once per wording: sent is remembered, an edit goes again', () => {
  const chat = [{ at: 2000, who: 'nova', text: 'Researching now…' }];
  const first = pendingTurns(chat, {}, { dev: DEV });
  assert.equal(first.length, 1);
  assert.equal(first[0].via, 'voice', 'a line with no door named came from the Voice screen');
  const synced = { [first[0].id]: textKey('Researching now…') };
  assert.equal(pendingTurns(chat, synced, { dev: DEV }).length, 0);
  const edited = [{ at: 2000, who: 'nova', text: 'Understood — answering it instead.' }];
  const again = pendingTurns(edited, synced, { dev: DEV });
  assert.equal(again.length, 1);
  assert.equal(again[0].id, first[0].id, 'same line, same id: the record collapses it');
});

test('the record merges in what the chat lacks, in time order, and leaves its own lines alone', () => {
  const local = [
    { at: 1000, who: 'you', text: 'local question', panel: { kind: 'x' } },
    { at: 3000, who: 'nova', text: 'local answer' },
  ];
  const turns = [
    { id: `${DEV}-1000-you`, at: new Date(1000).toISOString(), who: 'you', text: 'local question' }, // already here
    { id: 'other-2000-you', at: new Date(2000).toISOString(), who: 'you', text: 'said to Siri', via: 'siri' },
    { id: 'other-4000-nova', at: new Date(4000).toISOString(), who: 'nova', text: 'from the Mac', device: 'Mac' },
    { id: 'bad', at: 'not a date', who: 'you', text: 'x' },
  ];
  const merged = mergeRecord(local, turns, { dev: DEV });
  assert.deepEqual(merged.map((m) => m.text), ['local question', 'said to Siri', 'local answer', 'from the Mac']);
  assert.equal(merged[0].panel.kind, 'x', 'the local line with its panel is kept, not replaced by the plain record copy');
  assert.equal(merged[1].cid, 'other-2000-you');
  // merged lines are never sent back up: their id is their record id
  const synced = Object.fromEntries(merged.filter((m) => m.fromRecord).map((m) => [cidOf(m, DEV), textKey(m.text)]));
  assert.deepEqual(pendingTurns(merged.filter((m) => m.fromRecord), synced, { dev: DEV }), []);
  // nothing new: the same array comes back, so no state change and no re-render
  assert.equal(mergeRecord(local, [], { dev: DEV }), local);
});

test('whereLabel names another door or device, and stays quiet for his own screen', () => {
  assert.equal(whereLabel({ via: 'siri' }, { device: 'iPhone' }), 'Siri');
  assert.equal(whereLabel({ via: 'action-button' }, { device: 'iPhone' }), 'Action Button');
  assert.equal(whereLabel({ fromRecord: true, device: 'Mac' }, { device: 'iPhone' }), 'on your Mac');
  assert.equal(whereLabel({ fromRecord: true, device: 'iPhone' }, { device: 'iPhone' }), null);
  assert.equal(whereLabel({ via: 'presence' }, { device: 'iPhone' }), null);
});

// 25 Sep, found in the record: a brief pushes many lines at one Date.now(),
// so device+time+who collided and the same twelve lines went up four times.
test('lines that share a millisecond get distinct ids, and go up once', () => {
  const at = 1790205055484;
  const chat = [
    { at, who: 'nova', text: 'HRV is 68.' },
    { at, who: 'nova', text: '10,181 steps yesterday.' },
    { at, who: 'nova', text: 'Today: 7 timed things.' },
    { at: at + 5, who: 'nova', text: 'Anything else?' },
  ];
  assert.deepEqual(chatIds(chat, DEV), [`${DEV}-${at}-nova`, `${DEV}-${at}-nova-1`, `${DEV}-${at}-nova-2`, `${DEV}-${at + 5}-nova`]);
  const up = pendingTurns(chat, {}, { dev: DEV });
  assert.deepEqual(up.map((r) => r.id), chatIds(chat, DEV));
  // delivered under those ids: nothing pending
  const synced = Object.fromEntries(up.map((r) => [r.id, textKey(r.text)]));
  assert.deepEqual(pendingTurns(chat, synced, { dev: DEV }), []);
  // the old map remembered only ONE of the twins under the base id; a twin
  // whose wording went up under any ordinal is still delivered
  const old = { [`${DEV}-${at}-nova`]: textKey('Today: 7 timed things.') };
  assert.deepEqual(pendingTurns(chat, old, { dev: DEV }).map((r) => r.text), ['HRV is 68.', '10,181 steps yesterday.', 'Anything else?']);
  // the chat's front trimmed: the survivors keep counting as delivered
  const trimmed = chat.slice(1);
  assert.deepEqual(pendingTurns(trimmed, synced, { dev: DEV }), []);
  // the record's copies of the twins are recognised as already held
  const turns = up.map((r) => ({ ...r }));
  assert.equal(mergeRecord(chat, turns, { dev: DEV }), chat);
});

test('a reply answered on his Mac goes up with who answered, and comes back down with its label', async () => {
  const { pendingTurns: pend, mergeRecord: merge, providerNote: note } = await import('../../src/conversationSync.js');
  const chat = [{ at: 1000, who: 'nova', text: 'Free at 14:00.', provider: 'local', fallback: true, reason: 'Claude was at its usage limit' },
    { at: 2000, who: 'nova', text: 'A Claude answer.' }];
  const up = pend(chat, {}, { dev: 'd1' });
  assert.equal(up[0].provider, 'local');
  assert.equal(up[0].fallback, true);
  assert.equal(up[0].reason, 'Claude was at its usage limit');
  assert.equal('provider' in up[1], false);
  const back = merge([], [{ ...up[0], id: 'rec-local-1' }], { dev: 'd2' });
  assert.equal(note(back[0]), 'answered on this Mac · Claude was at its usage limit', 'the label survives a reload');
});

test('a Claude answer this Mac escalated goes up and comes back with "asked Claude · why"; an ordinary Claude answer carries nothing (27 Oct 2026)', async () => {
  const { pendingTurns: pend, mergeRecord: merge, providerNote: note, answeredBy } = await import('../../src/conversationSync.js');
  const reason = 'the model on this Mac could not answer: Ollama is not installed on this Mac';
  const chat = [{ at: 1000, who: 'nova', text: 'Free at 14:00.', provider: 'claude', escalated: true, reason },
    { at: 2000, who: 'nova', text: 'A Claude answer.', provider: 'claude' }];
  const up = pend(chat, {}, { dev: 'd1' });
  assert.equal(up[0].provider, 'claude');
  assert.equal(up[0].escalated, true);
  assert.equal(up[0].reason, reason);
  assert.equal('provider' in up[1], false, 'an ordinary Claude answer sends no provider');
  const back = merge([], [{ ...up[0], id: 'rec-esc-1' }], { dev: 'd2' });
  assert.equal(note(back[0]), `asked Claude · ${reason}`, 'the label survives a reload');
  assert.equal(note({ provider: 'claude', escalated: true, reason: 'Ollama is not running.' }), 'asked Claude · Ollama is not running', 'a proper noun keeps its capital');
  assert.equal(note({ provider: 'claude', escalated: true }), 'asked Claude');
  assert.equal(note({ provider: 'claude' }), null);
  assert.equal(note({ provider: 'local' }), 'answered on this Mac');
  // App.jsx's poll takes the same fields off a job result
  assert.deepEqual(answeredBy({ text: 'x', provider: 'claude', escalated: true, reason, sessionId: 's' }), { provider: 'claude', escalated: true, reason });
  assert.deepEqual(answeredBy({ text: 'x', provider: 'claude', sessionId: 's' }), {});
  assert.deepEqual(answeredBy({ provider: 'local', fallback: false }), { provider: 'local' });
});

// 1 Jan 2027: what the Mac brought back from a handed-off job is told once.
const { isReturned, returnedArrivals } = await import('../../src/conversationSync.js');

test('a returned line is known by the id the Mac gave it, and is news only once and only while recent', () => {
  const now = Date.UTC(2026, 0, 5, 12, 0, 0);
  const turn = (id, minsAgo, text = 'Done, sir.') => ({ id, who: 'nova', text, at: new Date(now - minsAgo * 60_000).toISOString() });
  assert.equal(isReturned({ cid: 'ft-a1b2c3d4' }), true);
  assert.equal(isReturned({ cid: 'ft-a1b2c3d4-r2' }), true);
  assert.equal(isReturned({ cid: `${DEV}-123-nova` }), false);
  assert.equal(isReturned({}), false);

  const chat = [{ who: 'you', at: now - 10 * 60_000, text: 'Watch this' }];
  const merged = mergeRecord(chat, [turn('ft-a1b2c3d4', 2), turn('ft-old00001', 60 * 30), turn('0kteukmv-1-nova', 1, 'Welcome back.')], { dev: DEV });
  const news = returnedArrivals(chat, merged, { now });
  assert.deepEqual(news.map((m) => m.cid), ['ft-a1b2c3d4'], 'the recent returned line only: not the old one, not a plain line');
  // the same record read again brings nothing new
  const again = mergeRecord(merged, [turn('ft-a1b2c3d4', 2)], { dev: DEV });
  assert.equal(again, merged);
  assert.deepEqual(returnedArrivals(merged, again, { now }), []);
});

// 2 Jan 2027, his yes: the receipt said "Done on your word" with a tick while
// the job had only begun.
const { jobState, ACTED_WORDS, cameBack } = await import('../../src/conversationSync.js');
test('a receipt says Started until its job is back, and Done only then', () => {
  const m = { who: 'nova', acted: { title: 'Watcher', job: 'a1b2c3d4' } };
  const back = (text, cid = 'ft-a1b2c3d4') => ({ who: 'nova', cid, text });
  assert.equal(jobState({ acted: { title: 'Timer' } }, []), 'done', 'work done at once is simply done');
  assert.equal(jobState(m, [m]), 'started');
  assert.equal(jobState(m, [m, back('Done, sir. X.', 'ft-ffff0000')]), 'started', 'another job landing is not this one');
  assert.equal(jobState(m, [m, back('Done, sir. X.')]), 'landed');
  const bad = back("Sir, the Watcher's read did not finish: no transcript. Nothing was lost.");
  assert.equal(jobState(m, [m, bad]), 'failed');
  assert.equal(jobState(m, [m, bad, back('Done, sir. X.', 'ft-a1b2c3d4-r1')]), 'landed', 'a retry that landed wins');
  assert.equal(jobState({ ...m, research: { status: 'done' } }, [m]), 'landed', 'a brief shown on its own card');
  assert.equal(jobState({ acted: { job: 'bbbb2222', research: { queued: true } } }, []), 'queued');
  assert.equal(cameBack('a1b2c3d4', [back('x')]), true);
  assert.match(ACTED_WORDS.started, /^Started/);
  assert.match(ACTED_WORDS.landed, /^Done/);
});
