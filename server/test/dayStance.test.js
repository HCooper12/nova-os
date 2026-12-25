// The day's stance (lib/dayStance.js): what every pusher reads to know
// whether to hold off. Plans are stored through runNoticing with an injected
// reading and model, so nothing here reads a calendar or calls a model.
// Every fixture is invented.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-stance-'));
const dataDir = path.join(root, 'data');
process.env.NOVA_DATA_DIR = dataDir;
process.env.CLAUDE_BIN = path.join(root, 'no-claude-here');

import test from 'node:test';
import assert from 'node:assert/strict';

const { readStance, easedNow, stanceLine, pushAnyway, easeAgain, noteHeld, askPush, askEase, undoAsk, EASE_TAIL_HOUR, _clearStanceCache } = await import('../lib/dayStance.js');
const { runNoticing } = await import('../lib/noticing.js');
const { readLedger } = await import('../lib/ownAccordLedger.js');

const VAULT = path.join(root, 'vault');

test.beforeEach(async () => {
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  _clearStanceCache();
});
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const NYD = {
  date: '2027-01-01', builtAt: '2026-12-31T09:00:00.000Z',
  signals: [{ id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays', date: '2027-01-01' }],
  recent: [], ahead: [], sources: { dates: 'ok', calendar: 'ok', series: {}, presence: 'ok' },
};
const celebration = {
  kind: 'celebration', evidence: ['holiday:au-vic:new-years-day'], ease: true,
  hello: { first: "Happy New Year's Day, sir.", back: 'Still a holiday, sir.' }, nod: null, why: 'A holiday he is marking.',
};
const storeNYD = () => runNoticing(VAULT, '2027-01-01', {
  now: new Date(2026, 11, 31, 20, 30),
  deps: { getReading: async () => structuredClone(NYD), runModel: async () => JSON.stringify(celebration), talk: '' },
});

test('eased from a stored plan, with its kind, label and evidence', async () => {
  await storeNYD();
  const s = await readStance(new Date(2027, 0, 1, 10));
  assert.equal(s.date, '2027-01-01');
  assert.equal(s.eased, true);
  assert.equal(s.kind, 'celebration');
  assert.equal(s.source, 'noticing');
  assert.equal(s.label, "New Year's Day");
  assert.deepEqual(s.evidence, [{ id: 'holiday:au-vic:new-years-day', label: "New Year's Day", source: 'Victorian public holidays' }]);
  assert.equal(s.pushedAnyway, false);
  assert.equal(s.why, 'A holiday he is marking.');
});

test('the 05:00 tail: 01:00 the next day is still eased, 05:30 is not', async () => {
  assert.equal(EASE_TAIL_HOUR, 5);
  await storeNYD();
  const one = await readStance(new Date(2027, 0, 2, 1));
  assert.equal(one.date, '2027-01-02');
  assert.equal(one.eased, true);
  assert.equal(one.kind, 'ordinary', "the kind is today's");
  assert.equal(one.tail.date, '2027-01-01');
  assert.match(stanceLine(one), /^Yesterday was New Year's Day \(from the Victorian public holidays\)\. Nova is still easing off until 05:00/);
  const later = await readStance(new Date(2027, 0, 2, 5, 30));
  assert.equal(later.eased, false);
  assert.equal(stanceLine(later), '');
});

test('push me today flips it, ease again flips it back, each with a ledger row', async () => {
  await storeNYD();
  const now = new Date(2027, 0, 1, 11);
  assert.equal((await readStance(now)).eased, true);
  const pushed = await pushAnyway(now);
  assert.equal(pushed.eased, false);
  assert.equal(pushed.pushedAnyway, true);
  assert.equal(await easedNow(now), false);
  assert.match(stanceLine(pushed), /He has asked to be pushed today anyway, so advise him as on any other day\./);
  const back = await easeAgain(new Date(2027, 0, 1, 12));
  assert.equal(back.eased, true);
  assert.equal(back.pushedAnyway, false);
  const rows = await readLedger({ now });
  const pa = rows.find((r) => r.gesture === 'pushed-anyway');
  assert.ok(pa);
  assert.equal(pa.date, '2027-01-01');
  assert.deepEqual(pa.evidence, ['holiday:au-vic:new-years-day']);
  assert.ok(rows.some((r) => r.gesture === 'eased-again'));
});

test('the override is void on any other date, and the night after a push is not eased', async () => {
  await storeNYD();
  await pushAnyway(new Date(2027, 0, 1, 11));
  const night = await readStance(new Date(2027, 0, 2, 1));
  assert.equal(night.pushedAnyway, false);
  assert.equal(night.eased, false);
});

test('no stored plan on a public holiday still reads eased, from the table', async () => {
  // Australia Day 2027 is a Tuesday: the holiday itself
  const s = await readStance(new Date(2027, 0, 26, 9));
  assert.equal(s.eased, true);
  assert.equal(s.source, 'table');
  assert.equal(s.kind, 'celebration');
  assert.equal(s.label, 'Australia Day');
  assert.equal(stanceLine(s), 'Today is Australia Day (from the Victorian public holidays). Nova is easing off today: give no order to log food, train, reach a step count or clear the Inbox. His numbers stay and may be stated.');
});

test('an ordinary date reads not eased, source none, and no line', async () => {
  const s = await readStance(new Date(2027, 1, 10, 9));
  assert.equal(s.eased, false);
  assert.equal(s.source, 'none');
  assert.equal(s.kind, 'ordinary');
  assert.equal(s.label, null);
  assert.equal(stanceLine(s), '');
  assert.equal(await easedNow(new Date(2027, 1, 10, 9)), false);
});

test("stanceLine wording for each kind, and '' for ordinary", () => {
  const nyd = [{ id: 'holiday:au-vic:new-years-day', label: "New Year's Day", source: 'Victorian public holidays' }];
  assert.equal(stanceLine({ kind: 'celebration', eased: true, evidence: nyd }),
    "Today is New Year's Day (from the Victorian public holidays). Nova is easing off today: give no order to log food, train, reach a step count or clear the Inbox. His numbers stay and may be stated.");
  assert.equal(stanceLine({ kind: 'a-win', eased: false, evidence: [{ id: 'series:sessions:100', label: '100th logged session', source: 'his training log' }] }),
    'Today he reached a milestone: 100th logged session (from his training log).');
  assert.match(stanceLine({ kind: 'his-own-day', eased: true, evidence: [{ id: 'cal:allday:x', label: 'Birthday of a friend', source: 'his calendar' }] }),
    /^Today is his own day: "Birthday of a friend" \(on his calendar, in his words\)\. Nova is easing off today/);
  assert.match(stanceLine({ kind: 'a-hard-day', eased: true, evidence: [{ id: 'holiday:au-vic:anzac-day', label: 'Anzac Day', source: 'Victorian public holidays' }] }),
    /^Today is a heavy day: Anzac Day \(from the Victorian public holidays\)\. Keep any word about it quiet and plain\. Nova is easing off today/);
  assert.equal(stanceLine({ kind: 'celebration', eased: false, pushedAnyway: true, evidence: nyd }),
    "Today is New Year's Day (from the Victorian public holidays). He has asked to be pushed today anyway, so advise him as on any other day.");
  assert.equal(stanceLine({ kind: 'ordinary', eased: false, evidence: [] }), '');
  assert.equal(stanceLine(null), '');
});

test('the cache sees a plan this process stores at once', async () => {
  const now = new Date(2027, 0, 1, 10);
  // New Year's Day from the table first
  assert.equal((await readStance(now)).source, 'table');
  await storeNYD();
  assert.equal((await readStance(now)).source, 'noticing');
});

test('easedNow returns false when the data dir is unreadable, even on a holiday', async () => {
  const file = path.join(root, 'not-a-dir');
  await writeFile(file, 'x');
  const had = process.env.NOVA_DATA_DIR;
  process.env.NOVA_DATA_DIR = file;
  _clearStanceCache();
  try {
    assert.equal(await easedNow(new Date(2027, 0, 26, 9)), false);
    await assert.rejects(() => readStance(new Date(2027, 0, 26, 9)));
  } finally {
    process.env.NOVA_DATA_DIR = had;
    _clearStanceCache();
  }
});

test('noteHeld writes one row per what per day', async () => {
  await storeNYD();
  const now = new Date(2027, 0, 1, 14);
  const a = await noteHeld('coach-nudge', now);
  const b = await noteHeld('coach-nudge', new Date(2027, 0, 1, 16));
  const c = await noteHeld('food-gap', now);
  assert.ok(a);
  assert.equal(b, null);
  assert.ok(c);
  const d = await noteHeld('coach-nudge', new Date(2027, 0, 2, 3));
  assert.ok(d, 'a new day gets its own row');
  const held = (await readLedger({ now })).filter((r) => r.gesture === 'held');
  assert.deepEqual(held.map((r) => `${r.date}|${r.what}`), ['2027-01-01|coach-nudge', '2027-01-01|food-gap', '2027-01-02|coach-nudge']);
  assert.equal(held[0].kind, 'celebration');
});

// ---- his two sentences (askPush, askEase) -----------------------------------
// 17 February 2027 is a plain Wednesday: no holiday, no plan stored.

const gestures = async (now) => (await readLedger({ now })).map((r) => r.gesture);

test('"go easy on me today" eases an ordinary day until midnight, in his name, and undo puts it back', async () => {
  const now = new Date(2027, 1, 17, 10);
  assert.equal(await easedNow(now), false);
  const r = await askEase(now);
  assert.equal(r.said, 'Easing off for today.');
  assert.equal(r.changed, true);
  const s = await readStance(now);
  assert.equal(s.eased, true);
  assert.equal(s.askedEase, true);
  assert.equal(s.kind, 'ordinary');
  assert.match(stanceLine(s), /^He asked Nova to go easy on him today: give no order/);
  // his own word is not one of Nova's gestures: the rarity counts never see it
  assert.deepEqual(await gestures(now), ['asked-ease']);
  // said again: nothing changes and nothing is written
  const again = await askEase(new Date(2027, 1, 17, 11));
  assert.equal(again.said, 'I am already easing off today.');
  assert.equal(again.undo, null);
  assert.deepEqual(await gestures(now), ['asked-ease']);
  // it ends at midnight: no tail for a day he asked for
  assert.equal(await easedNow(new Date(2027, 1, 18, 1)), false);
  // undo
  assert.equal(await undoAsk(r.undo, new Date(2027, 1, 17, 12)), 'back to an ordinary day');
  assert.equal(await easedNow(new Date(2027, 1, 17, 12)), false);
});

test('"push me today" on an ordinary day changes nothing and writes nothing', async () => {
  const now = new Date(2027, 1, 17, 10);
  const r = await askPush(now);
  assert.equal(r.said, 'Today is not eased, so I was pushing anyway.');
  assert.equal(r.changed, false);
  assert.equal(r.undo, null);
  assert.deepEqual(await gestures(now), []);
  assert.equal((await readStance(now)).pushedAnyway, false);
});

test('"push me today" on an eased day is stored once, however often it is said, and undo eases again', async () => {
  await storeNYD();
  const now = new Date(2027, 0, 1, 10);
  const r = await askPush(now);
  assert.equal(r.said, 'Pushing again, as you asked.');
  assert.equal(await easedNow(now), false);
  const twice = await askPush(new Date(2027, 0, 1, 11));
  assert.equal(twice.said, 'You already asked me to push today, so I am.');
  assert.equal((await gestures(now)).filter((g) => g === 'pushed-anyway').length, 1);
  // "ease off again" lifts the push
  const back = await askEase(new Date(2027, 0, 1, 12));
  assert.equal(back.said, 'Easing off again.');
  assert.equal(await easedNow(new Date(2027, 0, 1, 12)), true);
  assert.equal((await readStance(new Date(2027, 0, 1, 12))).askedEase, false, 'the plan eases this day, not his word');
  // undoing that ease puts the push back; undoing the first push eases again
  assert.equal(await undoAsk(back.undo, new Date(2027, 0, 1, 13)), 'pushing again');
  assert.equal(await easedNow(new Date(2027, 0, 1, 13)), false);
  assert.equal(await undoAsk(r.undo, new Date(2027, 0, 1, 14)), 'eased off again');
  assert.equal(await easedNow(new Date(2027, 0, 1, 14)), true);
});

test('a push on a day he asked to be eased, then undone, goes back to his eased day', async () => {
  const now = new Date(2027, 1, 17, 9);
  await askEase(now);
  const p = await askPush(new Date(2027, 1, 17, 10));
  assert.equal(p.said, 'Pushing again, as you asked.');
  assert.equal(await easedNow(new Date(2027, 1, 17, 10)), false);
  assert.equal(await undoAsk(p.undo, new Date(2027, 1, 17, 11)), 'eased off again');
  const s = await readStance(new Date(2027, 1, 17, 11));
  assert.equal(s.eased, true);
  assert.equal(s.askedEase, true);
});

test('an undo that arrives on a later day changes nothing', async () => {
  const r = await askEase(new Date(2027, 1, 17, 10));
  await askEase(new Date(2027, 1, 18, 10));
  assert.equal(await undoAsk(r.undo, new Date(2027, 1, 18, 11)), 'left the day as it was');
  assert.equal(await easedNow(new Date(2027, 1, 18, 11)), true, 'the 18th keeps its own ease');
  assert.equal(await undoAsk(null, new Date(2027, 1, 18, 11)), 'left the day as it was');
});
