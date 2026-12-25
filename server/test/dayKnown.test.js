// EVERY AGENT KNOWS THE DAY, and the morning show names it (Own Accord 1f + 1g).
//
// The day's stance (lib/dayStance.js) is read by Ask Nova, Coach, Plan Today and
// the Daily Review as one plain line, and by the morning show, which names the
// day in its opening and, on an eased day, keeps its numbers but gives no order.
// On an ordinary day every one of them is exactly what it was before.
//
// Plain dates are used for ordinary days (2027-02-17); with no plan stored a
// real public holiday still eases by the built-in table, so no test depends on
// the real date. Every fixture is invented. No model is called: the Coach test
// uses a stub CLI that only records the text it was sent.
import { mkdtempSync, writeFileSync, chmodSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-dayknown-'));
const logFile = path.join(root, 'spawns.log');
const stubBin = path.join(root, 'claude');
writeFileSync(stubBin, `#!/usr/bin/env node
const fs = require('node:fs');
const argv = process.argv.slice(2);
if (argv[0] === '--help') { process.stdout.write('  --effort <level>  Effort level\\n'); process.exit(0); }
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let text = '';
  try { text = JSON.parse(line).message.content[0].text; } catch {}
  fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ text }) + '\\n');
  const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Answer.' }], usage: { input_tokens: 10, output_tokens: 5 } } });
  say({ type: 'result', is_error: false, result: 'Answer.', total_cost_usd: 0.01, usage: { input_tokens: 10, output_tokens: 5 } });
});
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;
const dataDir = path.join(root, 'data');
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';
process.env.HOME = mkdtempSync(path.join(tmpdir(), 'nova-dayknown-home-'));
mkdirSync(dataDir, { recursive: true });
const vault = path.join(root, 'vault');
mkdirSync(path.join(vault, 'Wiki'), { recursive: true });

import test from 'node:test';
import assert from 'node:assert/strict';

const { readStance, stanceLine, _clearStanceCache } = await import('../lib/dayStance.js');
const { composeShow, daySentence } = await import('../lib/morningShow.js');
const { buildAskContext, } = await import('../lib/askContext.js');
const { buildPlanContexts } = await import('../lib/planToday.js');
const { buildReviewContexts } = await import('../lib/dailyReview.js');
const { startCoachTurn } = await import('../lib/coachTurn.js');
const { NOVA_LENS } = await import('../lib/lens.js');
const { warmBrief, stanceKey } = await import('../lib/briefWarm.js');
const cc = await import('../lib/claudeCode.js');
const { dropAskContextCache } = await import('../lib/askContext.js');

test.after(() => cc._dropAllWarm());

// ---- fixtures ---------------------------------------------------------------

const ORDINARY = '2027-02-17';
const ORD_NOW = new Date(`${ORDINARY}T07:00:00`);
const plansDir = path.join(dataDir, 'own-accord', 'plans');
const storePlan = (date, plan) => {
  mkdirSync(plansDir, { recursive: true });
  writeFileSync(path.join(plansDir, `${date}.json`), JSON.stringify({ date, evidence: plan.facts.map((f) => f.id), source: 'noticing', run: 1, ...plan }));
  _clearStanceCache();
};
const clearPlan = (date) => {
  try { writeFileSync(path.join(plansDir, `${date}.json`), 'null'); } catch { /* none */ }
  _clearStanceCache();
};
const NYD = { id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays' };
const ANZAC = { id: 'holiday:au-vic:anzac-day', kind: 'public-holiday', label: 'Anzac Day', source: 'Victorian public holidays' };
const HIS = { id: 'cal:allday:ab12', kind: 'calendar-all-day', label: 'Beach with the crew', source: 'his calendar' };

const showDeps = (now) => ({
  recentDays: async () => [{ date: '2027-02-16', steps: 8538, hrv: 61, sleepAsleepMinutes: 431 }],
  foodToday: async () => ({ entries: [] }),
  records: async () => [
    { id: 'aaa', kind: 'coach', status: 'pending', createdAt: now.toISOString(), text: 'coach verdict on squats' },
  ],
  eventsForDay: async () => [{ label: 'Push Day', time: '17:30' }],
  panel: async (vp, d) => ({ type: d.panel, data: { stub: true } }),
  instruments: async () => ({
    fuel: { ok: true, planned: 160, floor: 150, eaten: 0 },
    body: { ok: true, session: 'Push', exercises: 6, carryovers: [], streak: 0 },
  }),
  programOpen: async () => [{ id: 'p1', kind: 'coach-program', status: 'pending', createdAt: now.toISOString(), text: 'Coach: add a set of rows.', finding: { kind: 'reported-form', dates: ['2027-02-12', '2027-02-15'] } }],
  stance: (n) => readStance(n),
});
const sayOf = (steps) => steps.map((s) => s.say);

// ---- the morning show ---------------------------------------------------------

test('show, ordinary day: the same beats as without the stance, nothing about the day', async () => {
  clearPlan(ORDINARY);
  const withStance = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
  const without = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, { ...showDeps(ORD_NOW), stance: undefined });
  // the greeting and the closing question rotate by design; every beat between is identical
  assert.deepEqual(withStance.steps.slice(1, -1), without.steps.slice(1, -1));
  assert.equal(withStance.steps.length, without.steps.length);
  assert.deepEqual(withStance.pending, without.pending);
  const all = sayOf(withStance.steps).join(' | ');
  assert.doesNotMatch(all, /Today is/);
  assert.match(all, /Nothing marked eaten yet/);
  assert.match(all, /Say the word and I'll file it/);
  assert.match(all, /One from me, sir/);
  assert.ok(withStance.steps.at(-1).asks, 'the closing question stays');
  assert.ok(withStance.pending, 'the spoken yes stays armed');
});

test('show, a celebration: the opening names the day in one sentence, and stops', async () => {
  storePlan(ORDINARY, { kind: 'celebration', ease: false, facts: [NYD] });
  const { steps } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
  assert.match(steps[0].say, /morning, sir/i);
  assert.equal(steps[1].say, "Today is New Year's Day.");
  assert.equal(steps.filter((s) => /Today is/.test(s.say || '')).length, 1);
});

test('show, a hard day: the label and nothing cheerful after it', async () => {
  storePlan(ORDINARY, { kind: 'a-hard-day', ease: true, facts: [ANZAC] });
  const { steps } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
  assert.equal(steps[1].say, 'Today is Anzac Day.');
  assert.doesNotMatch(sayOf(steps).join(' '), /enjoy|great|happy|congrat|celebrate/i);
});

test('show, his own day: his calendar words, said as written and cleaned', async () => {
  storePlan(ORDINARY, { kind: 'his-own-day', ease: false, facts: [{ ...HIS, label: '  Beach  with "the crew"  ' }] });
  const { steps } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
  assert.equal(steps[1].say, "Today is Beach with 'the crew'.");
});

test('show, a win: the label as a sentence; no label, nothing said', () => {
  assert.equal(daySentence({ kind: 'a-win', label: '100th logged session' }), '100th logged session.');
  assert.equal(daySentence({ kind: 'a-win', label: 'first month of sessions' }), 'First month of sessions.');
  assert.equal(daySentence({ kind: 'celebration', label: null }), '');
  assert.equal(daySentence({ kind: 'celebration', label: '   ' }), '');
  assert.equal(daySentence({ kind: 'ordinary', label: 'x' }), '');
  assert.equal(daySentence(null), '');
});

test('show, an eased day: numbers stay, no order, and it ends on its last informative beat', async () => {
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [NYD] });
  const { steps, pending } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
  const all = sayOf(steps).join(' | ');
  assert.equal(steps[1].say, "Today is New Year's Day.");
  // the numbers stay
  assert.match(all, /8,538 steps yesterday/);
  assert.match(all, /rotation plans 160 grams of protein against your 150 gram floor\./);
  assert.match(all, /Push today .{1,3} 6 exercises/);
  // no order, no reproach, no ask
  assert.doesNotMatch(all, /Nothing marked eaten yet/);
  assert.doesNotMatch(all, /Say the word/);
  assert.doesNotMatch(all, /One from me/);
  assert.doesNotMatch(all, /What would you like|take off your hands|has to happen today/);
  assert.equal(pending, null, 'no spoken yes is armed for a draft nobody was asked about');
  assert.ok(!steps.at(-1).asks, 'the show does not end on a question');
  assert.match(steps.at(-1).say, /Today:/, 'it ends on the calendar beat, its last informative one');
});

test('show, "push me today": the order comes back, the day is still named', async () => {
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [NYD] });
  const { pushAnyway, easeAgain } = await import('../lib/dayStance.js');
  await pushAnyway(ORD_NOW);
  try {
    const { steps } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, showDeps(ORD_NOW));
    assert.equal(steps[1].say, "Today is New Year's Day.");
    assert.match(sayOf(steps).join(' | '), /Say the word and I'll file it/);
    assert.ok(steps.at(-1).asks);
  } finally { await easeAgain(ORD_NOW); }
});

test('show, the evening on an eased day: its close is no order and stays', async () => {
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [NYD] });
  const eve = new Date(`${ORDINARY}T20:00:00`);
  const { steps } = await composeShow('/tmp/vault', { variant: 'evening', now: eve }, showDeps(eve));
  assert.match(steps.at(-1).say, /closes the day|Nothing else needs you/);
});

test('show, a stance that cannot be read changes nothing', async () => {
  clearPlan(ORDINARY);
  const base = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, { ...showDeps(ORD_NOW), stance: undefined });
  const broken = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, { ...showDeps(ORD_NOW), stance: async () => { throw new Error('unreadable'); } });
  assert.deepEqual(broken.steps.slice(1, -1), base.steps.slice(1, -1));
});

// ---- the warm copy -----------------------------------------------------------

test('warm copy: the key moves with the date, the kind, the label, the ease and the override', async () => {
  clearPlan(ORDINARY);
  const k0 = stanceKey(await readStance(ORD_NOW));
  storePlan(ORDINARY, { kind: 'celebration', ease: false, facts: [NYD] });
  const k1 = stanceKey(await readStance(ORD_NOW));
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [NYD] });
  const k2 = stanceKey(await readStance(ORD_NOW));
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [{ ...NYD, label: 'Another Day' }] });
  const k3 = stanceKey(await readStance(ORD_NOW));
  const k4 = stanceKey(await readStance(new Date('2027-02-18T07:00:00')));
  assert.equal(new Set([k0, k1, k2, k3, k4]).size, 5);
  assert.equal(stanceKey(null), 'none');
  assert.equal(typeof warmBrief, 'function');
});

// ---- the four contexts ---------------------------------------------------------

const LINE_CEL = () => stanceLine({ kind: 'celebration', eased: false, evidence: [{ label: "New Year's Day", source: 'Victorian public holidays' }] });
// Every copy of the line goes (the Dispatch may carry its own copy of the
// stance beside this one), then blank lines are squeezed so the comparison
// is about words, not spacing.
const squeeze = (t) => t.replace(/\n{3,}/g, '\n\n').trim();
const without = (text, line) => squeeze(text.split(line).join(''));

test('ask context: ordinary day exactly as before; a special day adds only the stance line', async () => {
  clearPlan(ORDINARY); dropAskContextCache();
  const ordinary = await buildAskContext(vault, null, { now: ORD_NOW });
  assert.doesNotMatch(ordinary, /Today is New Year/);
  storePlan(ORDINARY, { kind: 'celebration', ease: false, facts: [NYD] }); dropAskContextCache();
  const special = await buildAskContext(vault, null, { now: ORD_NOW });
  const line = LINE_CEL();
  assert.ok(line.length > 10 && special.includes(line), 'the stance line is in the context');
  assert.equal(without(special, line), squeeze(ordinary), 'nothing else moved');
  // eased: the line carries the order to hold off
  storePlan(ORDINARY, { kind: 'celebration', ease: true, facts: [NYD] }); dropAskContextCache();
  assert.match(await buildAskContext(vault, null, { now: ORD_NOW }), /easing off today: give no order/);
  dropAskContextCache();
});

for (const [name, build, pick] of [
  ['plan today', buildPlanContexts, 'full'],
  ['plan today (compact)', buildPlanContexts, 'compact'],
  ['daily review', buildReviewContexts, 'full'],
  ['daily review (compact)', buildReviewContexts, 'compact'],
]) {
  test(`${name}: ordinary day exactly as before; a special day adds only the stance line`, async () => {
    clearPlan(ORDINARY);
    const ordinary = (await build(vault, ORD_NOW))[pick];
    storePlan(ORDINARY, { kind: 'celebration', ease: false, facts: [NYD] });
    const special = (await build(vault, ORD_NOW))[pick];
    const line = LINE_CEL();
    assert.ok(special.includes(line), 'the stance line is in the context');
    assert.equal(without(special, line), squeeze(ordinary), 'nothing else moved');
    assert.ok(special.indexOf(line) < 400, 'near the top');
  });
}

test('plan and review: an unreadable stance adds nothing and is not named as a failed section', async () => {
  // a plan file that is not JSON makes the stance unreadable on some paths; here the section must stay quiet either way
  mkdirSync(plansDir, { recursive: true });
  writeFileSync(path.join(plansDir, `${ORDINARY}.json`), '{ not json');
  _clearStanceCache();
  const { full } = await buildPlanContexts(vault, ORD_NOW);
  assert.doesNotMatch(full, /FAILED to load[^\n]*the day/);
  clearPlan(ORDINARY);
});

// ---- Coach ---------------------------------------------------------------------

const spawns = () => (existsSync(logFile) ? readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const waitFor = async (pred, ms = 30_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const r = await pred(); if (r) return r; await new Promise((r2) => setTimeout(r2, 20)); }
  throw new Error('timed out waiting');
};
const ready = (jobId) => waitFor(() => { const j = cc.getMessageJob(jobId); return j && j.status !== 'running' ? j : null; });
const coachText = async (marker, now) => {
  const j = await ready(await startCoachTurn(vault, { question: marker, now, claudeOnly: true }));
  assert.equal(j.status, 'ready', j.error);
  return spawns().filter((x) => typeof x.text === 'string' && x.text.includes(marker)).map((x) => x.text).at(-1);
};

test('Coach: ordinary day exactly as before; a special day adds only the stance line', async () => {
  clearPlan(ORDINARY);
  const ordinary = (await coachText('Q-ordinary-day', ORD_NOW)).replace('Q-ordinary-day', 'Q');
  storePlan(ORDINARY, { kind: 'celebration', ease: false, facts: [NYD] });
  const special = (await coachText('Q-special-day', ORD_NOW)).replace('Q-special-day', 'Q');
  const line = LINE_CEL();
  assert.ok(special.includes(line), 'the stance line is in the Coach context');
  const flat = (t) => t.replace(/\s+/g, ' ').trim();
  const a = flat(without(special, line)); const b = flat(ordinary);
  assert.equal(a, b, 'nothing else moved');
  assert.doesNotMatch(ordinary, /Today is New Year/);
  cc._resetConsultSessions();
});

// ---- the lens ------------------------------------------------------------------

test('the lens tells every agent to honour the day, and the Method carries the same text', () => {
  const sentence = 'When the context says what kind of day it is, or that Nova is easing off, honour it: no orders that day, and a heavy day gets quiet words.';
  assert.ok(sentence.length <= 170);
  assert.ok(NOVA_LENS.includes(`- HONOUR THE DAY. ${sentence}`));
  const method = readFileSync(new URL('../../design/NOVA-METHOD.md', import.meta.url), 'utf8').replace(/\n>\s*/g, ' ');
  assert.ok(method.includes(`**HONOUR THE DAY.** ${sentence}`), 'NOVA-METHOD.md Runtime lens matches lens.js');
});

test('the show names a stand-in holiday the way it is said aloud', async () => {
  const { daySentence } = await import('../lib/morningShow.js');
  assert.equal(daySentence({ kind: 'celebration', label: 'Boxing Day holiday (Monday in place of Saturday)' }), 'Today is the Boxing Day holiday.');
  assert.equal(daySentence({ kind: 'celebration', label: "New Year's Day" }), "Today is New Year's Day.");
  assert.equal(daySentence({ kind: 'a-hard-day', label: 'Anzac Day' }), 'Today is Anzac Day.');
  assert.equal(daySentence({ kind: 'ordinary', label: 'Bin day' }), '');
});

// ---- 26 Dec: the brief says the day's own hello ------------------------------

test('show, a planned hello still unsaid: the brief says it in place of the plain sentence, morning only', async () => {
  const { composeShow, showHello, _setShownHello } = await import('../lib/morningShow.js');
  _setShownHello(null);
  const hello = { id: 'h:2027-03-22:1:first', text: 'A made-up hello, sir.', kind: 'celebration', evidence: ['holiday:au-vic:made-up'] };
  const day = ORD_NOW.toLocaleDateString('en-CA');
  const deps = { ...showDeps(ORD_NOW), stance: async () => ({ date: day, eased: true, kind: 'celebration', label: 'A Made-up Day' }), plannedHello: async () => hello };
  const { steps } = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, deps);
  const said = steps.map((s) => s.say);
  assert.ok(said.includes('A made-up hello, sir.'));
  assert.ok(!said.some((t) => /^Today is A Made-up Day/.test(t)), 'the plain sentence gives way to the hello');
  assert.equal(showHello(day).id, hello.id);
  assert.equal(showHello('1999-01-01'), null, 'only for its own day');

  // the evening show never carries it, and does not disturb the record
  const evening = await composeShow('/tmp/vault', { variant: 'evening', now: ORD_NOW }, deps);
  assert.ok(!evening.steps.some((s) => s.say === 'A made-up hello, sir.'));
  assert.equal(showHello(day).id, hello.id);

  // once it is said (no planned hello offered), the plain sentence is back and nothing is recorded
  const later = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, { ...deps, plannedHello: async () => null });
  assert.ok(later.steps.some((s) => /^Today is A Made-up Day\./.test(s.say)));
  assert.equal(showHello(day), null);

  // a planned hello that cannot be read changes nothing
  const broken = await composeShow('/tmp/vault', { variant: 'morning', now: ORD_NOW }, { ...deps, plannedHello: async () => { throw new Error('unreadable'); } });
  assert.ok(broken.steps.some((s) => /^Today is A Made-up Day\./.test(s.say)));
});
