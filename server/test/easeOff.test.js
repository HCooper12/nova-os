// EASED DAYS, THE PUSHERS (design/OWN-ACCORD-PLAN.md step 1e). On a day Nova has
// eased off, every code-written pusher holds and records one `held` row; on an
// ordinary day it sends exactly as before; after "push me today" it sends
// again; and a stance that cannot be read counts as an ordinary day. The
// Dispatch keeps each line's fact and drops its order, and an ordinary day's
// text is character for character what it was.
// Temp data dir and temp vault BEFORE any import. Telegram has a token but no
// chat id, so nothing can leave the machine, and fetch is blocked besides.
// Every word and number is invented.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-easeoff-'));
const dataDir = path.join(root, 'data');
const vault = path.join(root, 'vault');
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';
process.env.TELEGRAM_BOT_TOKEN = 'test-token-not-real';
delete process.env.TELEGRAM_CHAT_ID;
delete process.env.ICLOUD_USERNAME;
delete process.env.ICLOUD_APP_PASSWORD;
globalThis.fetch = async () => { throw new Error('network is blocked in this test'); };

import test from 'node:test';
import assert from 'node:assert/strict';

await mkdir(path.join(vault, 'Wiki/Health'), { recursive: true });
await mkdir(dataDir, { recursive: true });

const { easedNow, readStance, pushAnyway, easeAgain, _clearStanceCache } = await import('../lib/dayStance.js');
const { readLedger } = await import('../lib/ownAccordLedger.js');
const { todayISO } = await import('../lib/briefState.js');
const { addCustomExercise, loadExerciseLibrary } = await import('../lib/exercises.js');
const { createRoutine, setScheduleDay, WEEKDAYS } = await import('../lib/workouts.js');
const C = await import('../lib/coachCadence.js');
const { goalBoard } = await import('../lib/goalBoard.js');
const { runTrainingCheck } = await import('../lib/trainingCheck.js');
const { generateDailyLead } = await import('../lib/leader.js');
const G = await import('../lib/leaderGrowth.js');
const F = await import('../lib/leaderFocus.js');
const { deliverOutreach } = await import('../lib/coachReflection.js');
const { composeDispatch, easeDispatchLine } = await import('../lib/dispatch.js');
const { parseCommand, runVerb, undoVerb, verbFor } = await import('../lib/verbs.js');
const { listRecords } = await import('../lib/inboxStore.js');

// a routine on every day of the week, so "today's session" does not depend on
// the real weekday the cadence reads
const ex = await addCustomExercise(vault, 'Invented Press', 'Chest', 'weight_reps');
const lib = async () => (await loadExerciseLibrary(vault)).exercises;
const routine = await createRoutine(vault, await lib(), 'Invented Day', [{ exerciseId: ex.id, targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 }]);
for (const day of WEEKDAYS) await setScheduleDay(vault, await lib(), day, routine.id);

const plansDir = path.join(dataDir, 'own-accord', 'plans');
const stateFile = path.join(dataDir, 'coach-cadence.json');

test.beforeEach(async () => {
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await rm(stateFile, { force: true });
  await rm(path.join(dataDir, 'health'), { recursive: true, force: true });
  _clearStanceCache();
});
test.after(async () => { await rm(root, { recursive: true, force: true }); });

// ---- helpers ---------------------------------------------------------------

const at = (date, h = 15, m = 0) => { const [y, mo, d] = date.split('-').map(Number); return new Date(y, mo - 1, d, h, m); };

async function easeDay(date) {
  await mkdir(plansDir, { recursive: true });
  await writeFile(path.join(plansDir, `${date}.json`), JSON.stringify({
    date, kind: 'celebration', ease: true, evidence: ['holiday:au-vic:new-years-day'],
    facts: [{ id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays' }],
    source: 'noticing', run: 1,
  }));
  _clearStanceCache();
}

async function seedSteps(date, steps) {
  await mkdir(path.join(dataDir, 'health'), { recursive: true });
  await writeFile(path.join(dataDir, 'health', `${date}.json`), JSON.stringify({ date, steps, hrv: 55 }));
}

async function held(what, now) {
  // the hold is written in the background, so give it a moment
  for (let i = 0; i < 40; i++) {
    const rows = (await readLedger({ sinceDays: 2, now })).filter((r) => r.gesture === 'held' && r.what === what);
    if (rows.length) { await new Promise((r) => setTimeout(r, 20)); break; }
    await new Promise((r) => setTimeout(r, 10));
  }
  return (await readLedger({ sinceDays: 2, now })).filter((r) => r.gesture === 'held' && r.what === what);
}

// a stance that cannot be read: the override store is a folder, so reading it throws
async function breakStance() {
  await mkdir(path.join(dataDir, 'own-accord', 'state.json'), { recursive: true });
  _clearStanceCache();
}

test('the harness: a written plan eases the day, a plain date does not, pushAnyway lifts it', async () => {
  const eased = '2027-02-16';
  assert.equal(await easedNow(at('2027-02-17')), false);
  await easeDay(eased);
  assert.equal(await easedNow(at(eased)), true);
  await pushAnyway(at(eased));
  assert.equal(await easedNow(at(eased)), false);
  await easeAgain(at(eased));
  assert.equal(await easedNow(at(eased)), true);
});

// ---- goalBoard -------------------------------------------------------------

test('goalBoard: an ordinary day carries the steps nudge and no eased flag', async () => {
  const d = '2027-03-01';
  await seedSteps(d, 1000);
  const board = await goalBoard(vault, { now: at(d, 15) });
  assert.ok(board.nudges.some((n) => n.key === 'goal-steps-afternoon'));
  assert.equal(board.eased, undefined);
});

test('goalBoard: an eased day has no nudges, every number unchanged, one held row', async () => {
  const d = '2027-03-02';
  await seedSteps(d, 1000);
  const ordinary = await goalBoard(vault, { now: at(d, 15) });
  await easeDay(d);
  const board = await goalBoard(vault, { now: at(d, 15) });
  await goalBoard(vault, { now: at(d, 15) });
  assert.deepEqual(board.nudges, []);
  assert.equal(board.eased, true);
  assert.deepEqual(board.metrics, ordinary.metrics, 'his numbers are untouched');
  assert.equal(board.headline, ordinary.headline);
  const rows = await held('goal-nudges', at(d));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, d);
});

test('goalBoard: after pushAnyway the nudges are back; an unreadable stance is an ordinary day', async () => {
  const d = '2027-03-03';
  await seedSteps(d, 1000);
  await easeDay(d);
  await pushAnyway(at(d));
  assert.ok((await goalBoard(vault, { now: at(d, 15) })).nudges.length > 0);
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await easeDay(d);
  await breakStance();
  const board = await goalBoard(vault, { now: at(d, 15) });
  assert.ok(board.nudges.length > 0);
  assert.equal(board.eased, undefined);
});

// ---- coachCadence ----------------------------------------------------------

test('morning readiness: ordinary sends, eased holds once, pushed sends, unreadable sends', async () => {
  const ordinary = await C.morningReadiness(vault, { now: at('2027-03-04', 8) });
  assert.match(ordinary, /Invented Day is on today's card/);

  await rm(stateFile, { force: true });
  const d = '2027-03-05';
  await easeDay(d);
  assert.equal(await C.morningReadiness(vault, { now: at(d, 8) }), null);
  assert.equal(await C.morningReadiness(vault, { now: at(d, 8) }), null);
  assert.equal((await held('coach-morning', at(d, 8))).length, 1);

  await pushAnyway(at(d, 8));
  assert.match(await C.morningReadiness(vault, { now: at(d, 8) }), /Invented Day/);

  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await rm(stateFile, { force: true });
  await easeDay(d);
  await breakStance();
  assert.match(await C.morningReadiness(vault, { now: at(d, 8) }), /Invented Day/);
});

test('missed-session nudge: ordinary sends, eased holds once, pushed sends, unreadable sends', async () => {
  const ordinary = await C.missedSessionNudge(vault, { now: at('2027-02-23', 17) });
  assert.match(ordinary, /Invented Day hasn't been logged yet/);

  await rm(stateFile, { force: true });
  const d = '2027-03-09';
  await easeDay(d);
  assert.equal(await C.missedSessionNudge(vault, { now: at(d, 17) }), null);
  assert.equal(await C.missedSessionNudge(vault, { now: at(d, 17) }), null);
  assert.equal((await held('coach-missed', at(d, 17))).length, 1);

  await pushAnyway(at(d, 17));
  assert.match(await C.missedSessionNudge(vault, { now: at(d, 17) }), /hasn't been logged/);

  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await rm(stateFile, { force: true });
  await easeDay(d);
  await breakStance();
  assert.match(await C.missedSessionNudge(vault, { now: at(d, 17) }), /hasn't been logged/);
});

test('goal nudges over Telegram: ordinary sends, eased sends nothing and holds once, pushed sends', async () => {
  const o = '2027-03-10';
  await seedSteps(o, 1000);
  assert.deepEqual(await C.goalNudges(vault, { now: at(o, 15) }), ['goal-steps-afternoon']);

  await rm(stateFile, { force: true });
  const d = '2027-03-11';
  await seedSteps(d, 1000);
  await easeDay(d);
  assert.deepEqual(await C.goalNudges(vault, { now: at(d, 15) }), []);
  assert.deepEqual(await C.goalNudges(vault, { now: at(d, 15) }), []);
  assert.equal((await held('goal-nudges', at(d))).length, 1);

  await pushAnyway(at(d, 15));
  assert.deepEqual(await C.goalNudges(vault, { now: at(d, 15) }), ['goal-steps-afternoon']);

  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await rm(stateFile, { force: true });
  await easeDay(d);
  await breakStance();
  assert.deepEqual(await C.goalNudges(vault, { now: at(d, 15) }), ['goal-steps-afternoon']);
});

// ---- trainingCheck ---------------------------------------------------------

test('the evening training check: ordinary asks, eased holds once, pushed asks, unreadable asks', async () => {
  const askedOn = async (date) => (await listRecords()).filter((r) => r.kind === 'training-check' && r.decision?.payload?.date === date).length;

  const o = '2027-03-12';
  const ordinary = await runTrainingCheck(vault, { now: at(o, 19, 30) });
  assert.equal(ordinary.proposed, true);

  const d = '2027-03-15';
  await easeDay(d);
  const out = await runTrainingCheck(vault, { now: at(d, 19, 30) });
  assert.equal(out.skipped, 'the day is eased');
  await runTrainingCheck(vault, { now: at(d, 20, 30) });
  assert.equal(await askedOn(d), 0, 'no check record was filed');
  assert.equal((await held('training-check', at(d))).length, 1);

  await pushAnyway(at(d, 19, 30));
  assert.equal((await runTrainingCheck(vault, { now: at(d, 19, 45) })).proposed, true);

  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  const u = '2027-03-24';
  await easeDay(u);
  await breakStance();
  assert.equal((await runTrainingCheck(vault, { now: at(u, 19, 45) })).proposed, true);
});

// ---- the Leader's daily line ----------------------------------------------

async function seedLeader() {
  await writeFile(path.join(dataDir, 'leader.json'), JSON.stringify({ profile: { struggles: [], working: [] }, research: [], daily: [], spacing: {} }), 'utf8');
  const f = { id: 'f1', catalogueId: 'stand-silence', strand: F.focusById('stand-silence').strand, startedOn: '2027-03-14', at: '2027-03-14T08:00:00.000Z' };
  await writeFile(path.join(dataDir, 'leader-growth.json'), JSON.stringify({ ...G.EMPTY_GROWTH(), focuses: [f] }), 'utf8');
}
const lead = async (now, sent) => generateDailyLead(vault, { now, runImpl: async () => ({ line: 'An invented line.' }), calendarImpl: async () => [], notify: async (t) => { sent.push(t); } });
const settle = () => new Promise((r) => setTimeout(r, 30));

test('the Leader line: ordinary pushes it, eased writes it for Home but holds the push, pushed sends, unreadable sends', async () => {
  const sent = [];
  await seedLeader();
  await lead(at('2027-03-16', 6, 30), sent); await settle();
  assert.equal(sent.length, 1, 'an ordinary day sends');

  sent.length = 0;
  const d = '2027-03-17';
  await easeDay(d);
  await seedLeader();
  const out = await lead(at(d, 6, 30), sent); await settle();
  assert.ok(out.lead?.line, 'the line is still written, so Home has it');
  assert.equal(sent.length, 0);
  assert.equal((await held('leader-daily', at(d))).length, 1);

  await pushAnyway(at(d, 6, 30));
  await seedLeader();
  await lead(at(d, 6, 31), sent); await settle();
  assert.equal(sent.length, 1);

  sent.length = 0;
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await easeDay(d);
  await breakStance();
  await seedLeader();
  await lead(at(d, 6, 32), sent); await settle();
  assert.equal(sent.length, 1);
});

// ---- the Coach's outreach --------------------------------------------------

test('the Coach outreach: ordinary is delivered, eased is held once and filed nowhere, pushed is delivered', async () => {
  const askedInbox = async () => (await listRecords()).filter((r) => r.kind === 'coach').length;
  // Telegram has a token here, so the ordinary route is 'telegram'; the chat id is absent, so nothing leaves
  assert.equal(await deliverOutreach('An invented word for tonight.', at('2027-03-18', 21)), 'telegram');

  const d = '2027-03-19';
  await easeDay(d);
  assert.equal(await deliverOutreach('An invented word for tonight.', at(d, 21)), 'held');
  assert.equal(await deliverOutreach('An invented word for tonight.', at(d, 21)), 'held');
  assert.equal((await held('coach-outreach', at(d))).length, 1);
  assert.equal(await askedInbox(), 0);

  await pushAnyway(at(d, 21));
  assert.equal(await deliverOutreach('An invented word for tonight.', at(d, 21)), 'telegram');

  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await easeDay(d);
  await breakStance();
  assert.equal(await deliverOutreach('An invented word for tonight.', at(d, 21)), 'telegram');
});

// ---- the Dispatch ----------------------------------------------------------

test('easeDispatchLine: each line keeps its fact and drops its order', () => {
  assert.equal(easeDispatchLine('Protein is short by 30 g: eat a chicken wrap.'), 'Protein is short by 30 g.');
  assert.equal(
    easeDispatchLine("**Steps gap.** Yesterday (2027-02-16) never arrived — the overnight push didn't land. Tap the Steps ring → yesterday to enter it from Pedometer++."),
    "**Steps gap.** Yesterday (2027-02-16) never arrived — the overnight push didn't land.",
  );
  assert.equal(easeDispatchLine("**Steps gap.** Yesterday shows 4,000 — a partial from 14:05, not the day's total. Tap the Steps ring to correct it."), "**Steps gap.** Yesterday shows 4,000 — a partial from 14:05, not the day's total.");
  assert.equal(easeDispatchLine('**Lead.** Try today: "An invented line."'), null, 'a line that is only an order is left out');
  assert.equal(easeDispatchLine('**Fuel check.** Tap the Fuel card.'), null);
  assert.equal(easeDispatchLine('**Carry-overs.** Bench (overdue) — waiting on Train.'), '**Carry-overs.** Bench (overdue).');
  assert.equal(easeDispatchLine('**Conflicts.** 10:00 clash — ask Nova on Home to move one.'), '**Conflicts.** 10:00 clash.');
  assert.equal(easeDispatchLine('**Training.** Invented Day is scheduled — 4 exercises. Coach\'s advisory: HRV is low.'), '**Training.** Invented Day is scheduled — 4 exercises.');
  // his own names are never cut, even when they start like an order
  assert.equal(easeDispatchLine('**To-dos.** 2 open: Get milk; Ring Sam.'), '**To-dos.** 2 open: Get milk; Ring Sam.');
  assert.equal(easeDispatchLine('**Training.** Get Strong A is scheduled — 6 exercises.'), '**Training.** Get Strong A is scheduled — 6 exercises.');
  assert.equal(easeDispatchLine('**Recovery.** HRV averaging 74 ms over 5 days; sleep 7.5h a night. Eat more.'), '**Recovery.** HRV averaging 74 ms over 5 days; sleep 7.5h a night.', 'a decimal point is not a sentence end');
  assert.equal(easeDispatchLine('**Movement.** 9,000 steps today.'), '**Movement.** 9,000 steps today.');
});

test('the Dispatch: an ordinary day is character for character what it was; an eased day adds the stance and loses the orders', async () => {
  const d = '2027-03-22';
  await seedSteps(d, 3000); // today's data, yesterday's missing: a real "Steps gap" line with an order in it
  const now = at(d, 7, 30);

  const baseline = await composeDispatch(vault, 'morning', now, { stance: null });
  const read = await composeDispatch(vault, 'morning', now);
  assert.equal(read.text, baseline.text, 'no stance, no change');
  assert.equal(read.stance, undefined);
  assert.match(baseline.text, /Tap the Steps ring/, 'the fixture really does carry an order');

  await easeDay(d);
  const eased = await composeDispatch(vault, 'morning', now);
  const lines = eased.text.split('\n');
  assert.equal(lines[0], baseline.text.split('\n')[0], 'the title stays first');
  assert.match(lines[2], /^Today is New Year's Day \(from the Victorian public holidays\)\. Nova is easing off today/);
  assert.equal(eased.stance.eased, true);
  assert.match(eased.text, /Steps gap\.\*\* Yesterday .* never arrived/, 'the fact stays');
  assert.doesNotMatch(eased.text, /Tap the Steps ring/, 'the order goes');
  // nothing else changed: take the stance line out and drop the order, the rest is the same
  const rest = lines.filter((l, i) => i !== 2).slice(2);
  const expected = baseline.text.split('\n').slice(2).map((l) => easeDispatchLine(l)).filter((l) => l !== null);
  assert.deepEqual(rest, expected);

  // embedded in an agent's context, which states the day itself: the lines
  // are still eased, and the day's own line is left out so it is not said twice
  const embedded = await composeDispatch(vault, 'morning', now, { line: false });
  assert.doesNotMatch(embedded.text, /Nova is easing off today/);
  assert.doesNotMatch(embedded.text, /Tap the Steps ring/);
  assert.deepEqual(embedded.text.split('\n').slice(2), expected);

  await pushAnyway(now);
  const pushed = await composeDispatch(vault, 'morning', now);
  assert.match(pushed.text, /Tap the Steps ring/, 'asked to be pushed: the order is back');
});

// ---- the verbs -------------------------------------------------------------

test('the verbs: "push me today" lifts the easing, "ease off again" restores it, each undoes the other', async () => {
  const realToday = todayISO(new Date());
  await easeDay(realToday);

  assert.deepEqual(parseCommand('push me today'), { verb: 'day.push', args: {} });
  assert.deepEqual(parseCommand('ease off again'), { verb: 'day.ease', args: {} });
  assert.equal(verbFor('day.push').tier, 'act');
  assert.equal(verbFor('day.ease').tier, 'act');

  const pushed = await runVerb(vault, 'push me today', { verb: 'day.push', args: {} });
  assert.equal(pushed.acted.said, 'Pushing again, as you asked.');
  assert.equal(pushed.acted.undoable, true);
  assert.equal(await easedNow(), false);

  const eased = await runVerb(vault, 'ease off again', { verb: 'day.ease', args: {} });
  assert.equal(eased.acted.said, 'Easing off again.');
  assert.equal(await easedNow(), true);

  // undo of the ease puts the push back; undo of the push puts the easing back
  const rec = (await listRecords()).find((r) => r.id === eased.acted.recordId);
  await undoVerb(vault, rec.undoData);
  assert.equal(await easedNow(), false);
  const rec2 = (await listRecords()).find((r) => r.id === pushed.acted.recordId);
  await undoVerb(vault, rec2.undoData);
  assert.equal(await easedNow(), true);

  const rows = (await readLedger({ sinceDays: 2 })).map((r) => r.gesture);
  assert.ok(rows.includes('pushed-anyway') && rows.includes('eased-again'));
});

test('the verbs: on an ordinary day they say so instead of pretending', async () => {
  _clearStanceCache();
  const stance = await readStance(new Date());
  if (stance.eased) return; // today's real date is a holiday: covered by the test above
  const pushed = await runVerb(vault, 'push me today', { verb: 'day.push', args: {} });
  assert.match(pushed.acted.said, /not eased/);
  // "go easy on me" on an ordinary day is his own word: it eases the day
  const eased = await runVerb(vault, 'go easy on me today', { verb: 'day.ease', args: {} });
  assert.equal(eased.acted.said, 'Easing off for today.');
  assert.equal(await easedNow(), true);
});
