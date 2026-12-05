// THE DAILY LINE (mockup 124, plan decision 3): the daily lead is the focus
// line. The prompt, the code checks on the model's answer, and the lane end to
// end with the model, the calendar and Telegram stubbed. Temp data dir and
// temp vault BEFORE any import; every word is invented.
import { mkdtemp, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-dailyline-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-dailyline-vault-'));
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

const NOW = new Date(2026, 11, 10, 6, 30); // 10 Dec 2026, 06:30 local
const TODAY = '2026-12-10';
const CAL = [{ time: '09:00', label: 'Invented standup' }, { time: '14:00', label: 'One-to-one with Robin' }];
const focus = (id, catalogueId, startedOn) => ({ id, catalogueId, strand: F.focusById(catalogueId).strand, startedOn, at: `${startedOn}T08:00:00.000Z` });

async function seed({ growth = {}, daily = [], profile = { struggles: [], working: [] } } = {}) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, 'leader.json'), JSON.stringify({ profile, research: [], daily, spacing: {} }), 'utf8');
  await writeFile(path.join(dataDir, 'leader-growth.json'), JSON.stringify({ ...G.EMPTY_GROWTH(), ...growth }), 'utf8');
}
const sent = [];
const run = (reply) => {
  const calls = [];
  const fn = async (args) => { calls.push(args); if (reply instanceof Error) throw reply; return reply; };
  fn.calls = calls;
  return fn;
};
const gen = (runImpl, extra = {}) => L.generateDailyLead(vault, { now: NOW, runImpl, calendarImpl: async () => CAL, notify: async (t) => { sent.push(t); }, ...extra });

/* ------------------------------- the prompt -------------------------------- */

test('the prompt carries the focus, the calendar and his tries, and keeps work in the background', () => {
  const p = L.buildDailyPrompt({
    focus: F.focusById('say-early'), day: 4, calendar: CAL,
    recent: [{ date: '2026-12-09', kind: 'half', line: 'An invented earlier line.', note: 'an invented note' }],
    given: ['An invented earlier line.'],
    practice: [{ title: 'Invented page', moves: ['Invented move'], scenes: ['Invented scene'] }],
    work: [{ id: 's-1234abcd', text: 'An invented rota clash' }],
    now: NOW,
  });
  assert.match(p, /THE FOCUS: "Say the hard thing early\." Raise a problem while it is still small\./);
  assert.match(p, /Its moves: Name it in one sentence; Say why it matters; Ask what they see\./);
  assert.match(p, /day 4 of 14/);
  assert.match(p, /- 14:00 One-to-one with Robin/);
  assert.match(p, /half landed, trying "An invented earlier line\."\. He said: "an invented note"/);
  assert.match(p, /BACKGROUND ONLY[\s\S]*\[s-1234abcd\] An invented rota clash/);
  assert.match(p, /at most 14 words/);
  assert.match(p, /exactly "the next conversation where it fits"/);
  assert.match(p, /"replies" is what the Leader says back after he taps how it went[^\n]*at most 14 words/);
  assert.match(p, /"replies":\{"landed":"\.\.\.","half":"\.\.\.","flat":"\.\.\."\}/);
  assert.ok(!/SITUATION|question/i.test(p.slice(p.indexOf('You are the LEADER'))), 'no daily question about work');
  const fixed = L.buildDailyPrompt({ focus: F.focusById('say-early'), day: 5, fixedLine: 'An invented line.', returnOf: null, now: NOW });
  assert.match(fixed, /TODAY'S LINE IS FIXED[\s\S]*"An invented line\." again, word for word/);
  const back = L.buildDailyPrompt({ focus: F.focusById('grow-ask'), returnOf: { month: 'September' }, now: NOW });
  assert.match(back, /AN OLD ONE BACK FOR ONE TRY TODAY/);
  assert.match(back, /He worked on this in September/);
});

/* ------------------------------ code checks -------------------------------- */

test('a usable line is kept; a long or empty one is refused', () => {
  const ok = L.normaliseFocusLine({ line: '"I\'d rather raise this now, while it is small."', moment: 'your 2pm one-to-one', why: 'An invented why.', rehearse: null, refs: [] }, { calendar: CAL });
  assert.equal(ok.line, "I'd rather raise this now, while it is small.");
  assert.equal(ok.moment, 'your 2pm one-to-one', 'the time says which event');
  assert.equal(L.normaliseFocusLine({ line: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen' }, { calendar: CAL }), null);
  assert.equal(L.normaliseFocusLine({ line: '' }, { calendar: CAL }), null);
  assert.equal(L.normaliseFocusLine(null, {}), null);
});

test('the moment must be a real event today, else the next conversation where it fits', () => {
  const m = (moment, calendar = CAL) => L.normaliseFocusLine({ line: 'An invented line here.', moment }, { calendar }).moment;
  assert.equal(m('the invented standup'), 'the invented standup');
  assert.equal(m('your one-to-one with Robin'), 'your one-to-one with Robin');
  assert.equal(m('your 9am'), 'your 9am');
  assert.equal(m('the board dinner tonight'), L.MOMENT_ELSEWHERE, 'not on the calendar');
  assert.equal(m('your 3pm'), L.MOMENT_ELSEWHERE);
  assert.equal(m('a very long moment that goes on for far too many words today'), L.MOMENT_ELSEWHERE);
  assert.equal(m('the invented standup', []), L.MOMENT_ELSEWHERE, 'no calendar, no claimed event');
});

test('the rehearsal partner is a role, or a name that is really in his data', () => {
  const r = (who, context = '') => L.normaliseFocusLine({ line: 'An invented line here.', rehearse: { who, want: 'An invented want.' } }, { calendar: CAL, context }).rehearse;
  assert.deepEqual(r('your manager'), { who: 'your manager', want: 'An invented want.' });
  assert.deepEqual(r('Dana, your manager'), { who: 'your manager', want: 'An invented want.' }, 'a name he never mentioned is dropped');
  assert.deepEqual(r('Robin, your manager', 'One-to-one with Robin'), { who: 'Robin, your manager', want: 'An invented want.' });
  assert.equal(r('Dana Smith'), null);
  assert.equal(L.normaliseFocusLine({ line: 'An invented line here.', rehearse: { who: 'your manager' } }, {}).rehearse, null, 'no want, no rehearsal');
});

test('the three replies: each a short line fitted to the line, else the fixed one', () => {
  const r = L.cleanReplies({ landed: '"Good. Next time, try it with someone senior to you."', half: 'x', flat: 'this reply runs on for far too many words to ever be a short line back' });
  assert.equal(r.landed, 'Good. Next time, try it with someone senior to you.');
  assert.equal(r.half, F.TRY_REPLIES.half, 'one word is not a reply');
  assert.equal(r.flat, 'That is how it gets learned. Same line tomorrow.');
  assert.deepEqual(L.cleanReplies(null), { ...F.TRY_REPLIES });
  assert.deepEqual(F.TRY_REPLIES, {
    landed: 'Good. Keep it in your pocket for the next one.',
    half: 'Half counts. Try it a little earlier next time.',
    flat: 'That is how it gets learned. Same line tomorrow.',
  });
  assert.ok(Object.isFrozen(F.TRY_REPLIES));
});

test('refs keep only the work ids that were offered; dashes are mended', () => {
  const out = L.normaliseFocusLine({ line: 'Say it early \u2014 and kindly.', why: 'Because \u2013 it is small.', refs: ['[s-1]', 's-9', 'w-2'] }, { work: [{ id: 's-1' }, { id: 'w-2' }] });
  assert.deepEqual(out.refs, ['s-1', 'w-2']);
  assert.equal(out.line, 'Say it early, and kindly.');
  assert.equal(out.why, 'Because, it is small.');
  const fixed = L.normaliseFocusLine({ line: 'A different line.', moment: 'x' }, { fixedLine: 'The fixed invented line.' });
  assert.equal(fixed.line, 'The fixed invented line.');
});

/* ------------------------------- the lane ---------------------------------- */

test('no focus started: no generation, no entry, nothing sent', async () => {
  await seed();
  sent.length = 0;
  const r = run({ line: 'Never used.' });
  const out = await gen(r);
  assert.equal(out.skipped, true);
  assert.match(out.reason, /no focus/);
  assert.equal(r.calls.length, 0, 'the model is never asked');
  assert.deepEqual((await L.readLeaderState()).daily, []);
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(sent.length, 0);
});

test('a focus running: the entry is the focus line, with a moment, a rehearsal and no situation', async () => {
  const at = new Date(2026, 11, 8).toISOString();
  await seed({ growth: { focuses: [focus('f1', 'say-early', '2026-12-07')] }, profile: { struggles: [{ text: 'An invented rota clash', at }], working: [] } });
  sent.length = 0;
  const workId = G.workItemId('struggles', { text: 'An invented rota clash', at });
  const r = run({ line: "I'd rather raise the roster now, while it is small.", moment: 'your 2pm one-to-one', why: 'An invented why.', rehearse: { who: 'your manager', want: 'To raise it early.' }, refs: [workId, 'nope'], replies: { landed: 'Good. Tomorrow, try it with someone senior to you.', half: 'Invented half reply here.', flat: 'Invented flat reply here.' } });
  const { lead } = await gen(r);
  assert.equal(r.calls.length, 1);
  const args = r.calls[0];
  assert.equal(args[args.indexOf('--model') + 1] != null, true);
  assert.ok(args.includes('--allowedTools'));
  assert.equal(lead.kind, 'try');
  assert.equal(lead.date, TODAY);
  assert.equal(lead.focusId, 'f1');
  assert.equal(lead.title, 'Say the hard thing early.');
  assert.equal(lead.line, "I'd rather raise the roster now, while it is small.");
  assert.equal(lead.moment, 'your 2pm one-to-one');
  assert.deepEqual(lead.rehearse, { who: 'your manager', want: 'To raise it early.' });
  assert.deepEqual(lead.refs, [workId]);
  assert.equal(lead.returnOf, null);
  assert.equal(lead.situation, null);
  assert.equal(lead.fallback, undefined);
  assert.deepEqual(lead.replies, { landed: 'Good. Tomorrow, try it with someone senior to you.', half: 'Invented half reply here.', flat: 'Invented flat reply here.' });
  const stored = L.todayLead(await L.readLeaderState(), NOW);
  assert.equal(stored.line, lead.line);
  // the growth view reads it, and the work item it used says so
  const view = G.growthView(await G.readGrowth(), await L.readLeaderState(), NOW);
  assert.equal(view.line.text, lead.line);
  assert.equal(view.work[0].usedToday, true);
  // the brief and the live line speak the new shape
  assert.equal(await L.leadLineForBrief(NOW), `**Lead.** Say the hard thing early. Try today: "${lead.line}" Good moment: your 2pm one-to-one.`);
  assert.match(await L.leaderLiveLine(NOW), /today's line to try is "I'd rather raise the roster now, while it is small\.", for his focus "Say the hard thing early\."/);
  await new Promise((res) => setTimeout(res, 5));
  assert.equal(sent.length, 1);
  assert.match(sent[0], /"I'd rather raise the roster now, while it is small\."/);
  // an existing day is left alone unless forced
  assert.equal((await gen(run({ line: 'Another invented line.' }))).skipped, true);
});

test('the model failing gives the seed line, whenever it fits today, and no rehearsal', async () => {
  await seed({ growth: { focuses: [focus('f1', 'stand-silence', '2026-12-07')] } });
  const { lead } = await gen(run(new Error('invented outage')));
  assert.equal(lead.line, 'Let me think about that for a second.');
  assert.equal(lead.moment, 'whenever it fits today');
  assert.equal(lead.rehearse, null);
  assert.equal(lead.why, 'Pause instead of filling the gap.');
  assert.equal(lead.fallback, true);
  assert.deepEqual(lead.replies, { ...F.TRY_REPLIES }, 'the fixed replies when the model fails');
  // an unusable line is a failure too
  await seed({ growth: { focuses: [focus('f1', 'stand-silence', '2026-12-07')] } });
  const { lead: long } = await gen(run({ line: 'this line runs on and on and on for far more than fourteen words in all today' }));
  assert.equal(long.line, 'Let me think about that for a second.');
});

test('yesterday skipped: today is the same line again, whatever the model says', async () => {
  const yesterday = { date: '2026-12-09', kind: 'try', focusId: 'f1', title: 'Say the hard thing early.', line: 'An invented line from yesterday.', moment: 'x', why: 'y', returnOf: null, rehearse: null, refs: [], situation: null };
  await seed({ growth: { focuses: [focus('f1', 'say-early', '2026-12-07')], skips: [{ id: 'k1', date: '2026-12-09', focusId: 'f1' }] }, daily: [yesterday] });
  const r = run({ line: 'A brand new invented line.', moment: 'the invented standup', why: 'An invented why.' });
  const { lead } = await gen(r);
  assert.equal(lead.line, 'An invented line from yesterday.');
  assert.equal(lead.moment, 'the invented standup', 'the moment is today\'s');
  assert.equal(lead.repeatOf, '2026-12-09');
  assert.match(r.calls[0][1], /TODAY'S LINE IS FIXED/);
  // tried yesterday after all: no repeat
  await seed({ growth: { focuses: [focus('f1', 'say-early', '2026-12-07')], skips: [{ id: 'k1', date: '2026-12-09', focusId: 'f1' }], tries: [{ id: 't', date: '2026-12-09', kind: 'landed', via: 'tap', focusId: 'f1', strand: 'say', at: '2026-12-09T09:00:00.000Z' }] }, daily: [yesterday] });
  assert.equal((await gen(run({ line: 'A brand new invented line.' }))).lead.line, 'A brand new invented line.');
});

test('a return day: the line is for the old focus, the entry carries returnOf, and the return is recorded', async () => {
  // f0 ran 1 to 14 Nov; f1 is day 7 today; 26 days since f0 ended
  await seed({ growth: { focuses: [focus('f0', 'grow-ask', '2026-11-01'), focus('f1', 'say-early', '2026-12-04')] } });
  const r = run({ line: 'What would you try first here?', moment: 'the invented standup', why: 'An invented why.' });
  const { lead } = await gen(r);
  assert.deepEqual(lead.returnOf, { focusId: 'f0', title: 'Ask before you answer.', strand: 'grow', month: 'November' });
  assert.equal(lead.title, 'Ask before you answer.');
  assert.equal(lead.focusId, 'f1');
  assert.match(r.calls[0][1], /AN OLD ONE BACK FOR ONE TRY TODAY/);
  assert.deepEqual((await G.readGrowth()).returns, [{ date: TODAY, focusId: 'f0' }]);
  // a try today counts under the old focus's strand, and the reply is the line's own
  const t = await G.recordTry(vault, { kind: 'landed' }, { now: NOW });
  assert.equal(t.strand, 'grow');
  assert.equal(t.focusId, 'f0');
  const view = G.growthView(await G.readGrowth(), await L.readLeaderState(), NOW);
  assert.equal(view.todayTry.reply, F.TRY_REPLIES.landed, 'no replies came back, so the fixed one');
});

test('planDailyLine: no focus, a repeat, a return, or the focus itself', () => {
  const st = (o) => ({ ...G.EMPTY_GROWTH(), ...o });
  assert.equal(G.planDailyLine(st({}), { daily: [] }, TODAY), null);
  const plain = G.planDailyLine(st({ focuses: [focus('f1', 'say-early', '2026-12-08')] }), { daily: [] }, TODAY);
  assert.equal(plain.lineFocusId, 'f1');
  assert.equal(plain.returnOf, null);
  assert.equal(plain.newReturn, false);
});

test('the daily lane switched off: code still writes the line, with no model, no calendar and no push', async () => {
  const { setLanePref } = await import('../lib/modelPrefs.js');
  await setLanePref('leader-daily', { enabled: false });
  const log = console.log;
  console.log = () => {};
  try {
    await seed({ growth: { focuses: [focus('f1', 'stand-silence', '2026-12-07')] } });
    sent.length = 0;
    const r = run({ line: 'A model line that must never be asked for.' });
    let cal = 0;
    const { lead } = await gen(r, { calendarImpl: async () => { cal += 1; return CAL; } });
    assert.equal(r.calls.length, 0, 'no model');
    assert.equal(cal, 0, 'no calendar read');
    assert.equal(lead.line, 'Let me think about that for a second.', 'the catalogue seed line');
    assert.equal(lead.moment, 'whenever it fits today');
    assert.equal(lead.focusId, 'f1');
    assert.deepEqual(lead.replies, { ...F.TRY_REPLIES });
    assert.equal(lead.fallback, true);
    const view = G.growthView(await G.readGrowth(), await L.readLeaderState(), NOW);
    assert.equal(view.line.text, 'Let me think about that for a second.', 'Home has a line to tap');
    await new Promise((res) => setTimeout(res, 5));
    assert.equal(sent.length, 0, 'no Telegram push from a lane he switched off');
    // a skipped yesterday still repeats word for word
    const yesterday = { date: '2026-12-09', kind: 'try', focusId: 'f1', title: 'Leave the silence.', line: 'An invented line from yesterday.', moment: 'x', why: 'y', returnOf: null, rehearse: null, refs: [], situation: null };
    await seed({ growth: { focuses: [focus('f1', 'stand-silence', '2026-12-07')], skips: [{ id: 'k1', date: '2026-12-09', focusId: 'f1' }] }, daily: [yesterday] });
    assert.equal((await gen(r)).lead.line, 'An invented line from yesterday.');
    // no focus: nothing is written
    await seed();
    const none = await gen(r);
    assert.equal(none.skipped, true);
    assert.deepEqual((await L.readLeaderState()).daily, []);
  } finally {
    console.log = log;
    await setLanePref('leader-daily', { enabled: true });
  }
});
