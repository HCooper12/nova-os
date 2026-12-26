// The Noticing (lib/noticing.js): the prompt, the validator, the table
// fallback, the run cap, the ledger rows and the schedule. The reading and
// the model are both injected (deps.getReading, deps.runModel), so nothing
// here reads a calendar or calls a model. Every fixture is invented.
import { mkdtemp, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-noticing-'));
const dataDir = path.join(root, 'data');
process.env.NOVA_DATA_DIR = dataDir;
// a guard only: a real spawn would hit this and fail, never the real CLI
const stub = path.join(root, 'claude-stub.sh');
await writeFile(stub, '#!/bin/sh\nexit 3\n');
await chmod(stub, 0o755);
process.env.CLAUDE_BIN = stub;

import test from 'node:test';
import assert from 'node:assert/strict';

const N = await import('../lib/noticing.js');
const {
  KINDS, MAX_RUNS_PER_DATE, fingerprint, needsJudge, buildNoticingPrompt, factsText, validatePlan, planByTable,
  runNoticing, readPlan, noticingTick,
} = N;
const { NOVA_LENS } = await import('../lib/lens.js');
const { readLedger, appendLedger } = await import('../lib/ownAccordLedger.js');
const { setLanePref, resetLanePref } = await import('../lib/modelPrefs.js');

const VAULT = path.join(root, 'vault');

test.beforeEach(async () => {
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await resetLanePref();
});
test.after(async () => { await rm(root, { recursive: true, force: true }); });

// ---- fixtures --------------------------------------------------------------

const NYD_ID = 'holiday:au-vic:new-years-day';
const reading = (over = {}) => ({
  date: '2027-01-01',
  builtAt: '2026-12-31T09:00:00.000Z',
  signals: [
    { id: NYD_ID, kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays', date: '2027-01-01' },
    { id: 'cal:allday:ab12', kind: 'calendar-all-day', label: 'Beach with the crew', source: 'his calendar', date: '2027-01-01', recurring: true },
  ],
  recent: [
    { id: 'series:sessions:100', kind: 'milestone', label: '100th logged session', source: 'his training log', date: '2026-12-30' },
  ],
  ahead: [
    { id: 'cal:allday:cd34', kind: 'calendar-all-day', label: 'Bin day', source: 'his calendar', date: '2027-01-05', inDays: 4 },
    { id: 'marked:test-ten', kind: 'marked-day', label: 'Some marked day', source: 'widely marked days', date: '2027-01-11', inDays: 10 },
    { id: 'holiday:au-vic:australia-day', kind: 'public-holiday', label: 'Australia Day', source: 'Victorian public holidays', date: '2027-01-26', inDays: 25 },
  ],
  sources: { dates: 'ok', calendar: 'ok', series: {}, presence: 'ok' },
  ...over,
});
const EMPTY = (date = '2027-02-10') => ({ date, builtAt: '2027-02-09T09:00:00.000Z', signals: [], recent: [], ahead: [], sources: { dates: 'ok', calendar: 'ok', series: {}, presence: 'ok' } });
// an ordinary day with something close ahead, so a model is asked
const QUIET = (date = '2027-01-22') => ({
  ...EMPTY(date),
  ahead: [{ id: 'holiday:au-vic:australia-day', kind: 'public-holiday', label: 'Australia Day', source: 'Victorian public holidays', date: '2027-01-26', inDays: 4 }],
});

const celebration = {
  kind: 'celebration', evidence: [NYD_ID], ease: true,
  hello: { first: "Happy New Year's Day, sir. A fresh one, and a good one to start slow.", back: 'Still a holiday, sir.' },
  nod: null, why: 'A public holiday he is plainly marking.',
};
const modelSaying = (answer, calls) => async (prompt) => { calls.push(prompt); return typeof answer === 'string' ? answer : JSON.stringify(answer); };
const depsFor = (r, answer, calls) => ({ getReading: async () => structuredClone(r), runModel: modelSaying(answer, calls), talk: 'Dry, brief. Calls him sir.' });

const reasons = (refused) => refused.map((r) => r.reason).join(' | ');

// ---- the prompt ------------------------------------------------------------

test('the prompt begins with the lens, names every fact id, the weekday and the talk text', () => {
  const p = buildNoticingPrompt({ reading: reading(), ledger: null, talk: 'Dry, brief. Calls him sir.' });
  assert.ok(p.startsWith(`${NOVA_LENS}\n\n`));
  for (const id of [NYD_ID, 'cal:allday:ab12', 'series:sessions:100', 'cal:allday:cd34', 'holiday:au-vic:australia-day']) assert.ok(p.includes(`[${id}]`), id);
  assert.match(p, /deserves anything from you\. /);
  assert.match(p, /Friday 1 January 2027/);
  assert.match(p, /Wednesday 30 December: \[series:sessions:100\]/);
  assert.match(p, /- in 4 days, Tuesday 5 January: \[cal:allday:cd34\] On his calendar, all day, in his words: "Bin day"/);
  assert.match(p, /in his words: "Beach with the crew" \(repeats\)/);
  assert.match(p, /- \[holiday:au-vic:new-years-day\] A public holiday in Victoria: New Year's Day/);
  assert.match(p, /- \[series:sessions:100\] From his training log: 100th logged session|From his training log: 100th logged session/);
  assert.match(p, /HOW HE LIKES TO BE SPOKEN TO:\nDry, brief\. Calls him sir\./);
  assert.match(p, /WHAT YOU HAVE DONE BY YOURSELF LATELY \(stay rare\):\n- Nothing yet\./);
});

test('empty blocks say "Nothing." and an absent talk text has the default', () => {
  const p = buildNoticingPrompt({ reading: EMPTY(), ledger: null, talk: '' });
  assert.match(p, /THAT DAY \(every fact has an id in square brackets\):\n- Nothing\./);
  assert.match(p, /THE THREE DAYS BEFORE[^\n]*\n- Nothing\./);
  assert.match(p, /COMING UP IN THE NEXT 21 DAYS:\n- Nothing\./);
  assert.match(p, /Short, warm, dry\. He is addressed as sir\./);
  assert.match(p, /Wednesday 10 February 2027/);
});

test('the ledger block counts this month and lists the latest', () => {
  const ledger = { thisMonth: { say: 1, ease: 1, nod: 0 }, last: [{ date: '2026-12-25', gesture: 'say', kind: 'celebration', label: 'Christmas Day' }], noddedFor: {} };
  const p = buildNoticingPrompt({ reading: EMPTY(), ledger, talk: '' });
  assert.match(p, /- This month: 1 hello, 1 eased day, 0 nods\./);
  assert.match(p, /- Friday 25 December: a hello \(celebration\): Christmas Day/);
});

// ---- pure helpers ----------------------------------------------------------

test('needsJudge: empty is false; 6 days ahead is true; 12 days ahead alone is false', () => {
  assert.equal(needsJudge(EMPTY()), false);
  assert.equal(needsJudge({ ...EMPTY(), ahead: [{ id: 'x', inDays: 6 }] }), true);
  assert.equal(needsJudge({ ...EMPTY(), ahead: [{ id: 'x', inDays: 12 }] }), false);
  assert.equal(needsJudge({ ...EMPTY(), recent: [{ id: 'presence:back-after:4', date: '2027-02-08' }] }), true);
  assert.equal(needsJudge(reading()), true);
});

test('fingerprint is stable under order and changes with the facts', () => {
  const a = reading();
  const b = reading({ signals: [...reading().signals].reverse() });
  assert.equal(fingerprint(a), fingerprint(b));
  const c = reading({ signals: [...reading().signals, { id: 'cal:allday:zz9', kind: 'calendar-all-day', label: 'x' }] });
  assert.notEqual(fingerprint(a), fingerprint(c));
  assert.equal(fingerprint(reading({ ahead: [] })), fingerprint(a), 'ahead is not part of it');
});

test('planByTable: a public holiday eases; anything else is ordinary', () => {
  assert.deepEqual(planByTable(reading()), {
    kind: 'celebration', evidence: [NYD_ID], ease: true, hello: null, nod: null,
    why: 'A public holiday, from the table. No model judged this day.',
  });
  const p = planByTable(EMPTY());
  assert.equal(p.kind, 'ordinary');
  assert.equal(p.ease, false);
  assert.deepEqual(p.evidence, []);
  assert.equal(planByTable({ signals: [{ id: 'marked:christmas-eve', kind: 'marked-day' }] }).kind, 'ordinary');
});

// ---- the validator, one rule at a time --------------------------------------

test('validator: a good plan passes whole, with every field', () => {
  const { plan, refused, fallback } = validatePlan(celebration, reading());
  assert.deepEqual(refused, []);
  assert.equal(fallback, false);
  assert.deepEqual(Object.keys(plan).sort(), ['ease', 'evidence', 'hello', 'kind', 'look', 'nod', 'why']);
  assert.equal(plan.look, null, 'no look proposed is none (mockup 151)');
  assert.equal(plan.hello.first, celebration.hello.first);
});

test('validator: a kind outside the five refuses the whole plan and the table stands', () => {
  const { plan, refused, fallback } = validatePlan({ ...celebration, kind: 'party' }, reading());
  assert.equal(fallback, true);
  assert.match(reasons(refused), /is not one of the five kinds/);
  assert.deepEqual(plan, planByTable(reading()));
  assert.ok(KINDS.includes(plan.kind));
});

test('validator: an answer that is not an object is refused whole', () => {
  assert.match(reasons(validatePlan('hello', reading()).refused), /not a JSON object/);
  assert.match(reasons(validatePlan(null, reading()).refused), /not a JSON object/);
});

test('validator: an unknown evidence id is dropped and listed', () => {
  const { plan, refused } = validatePlan({ ...celebration, evidence: [NYD_ID, 'cal:allday:made-up'] }, reading());
  assert.deepEqual(plan.evidence, [NYD_ID]);
  assert.match(reasons(refused), /that id is not in the facts for the day/);
  assert.ok(refused.some((r) => r.what.includes('cal:allday:made-up')));
});

test('validator: an id from "ahead" is not evidence for the day', () => {
  const { plan, refused } = validatePlan({ ...celebration, evidence: [NYD_ID, 'holiday:au-vic:australia-day'] }, reading());
  assert.deepEqual(plan.evidence, [NYD_ID]);
  assert.match(reasons(refused), /not in the facts/);
});

test('validator: a celebration left with no evidence falls back to the table', () => {
  const r = EMPTY('2027-01-22');
  const { plan, refused, fallback } = validatePlan({ ...celebration, evidence: ['holiday:au-vic:made-up'] }, r);
  assert.equal(fallback, true);
  assert.match(reasons(refused), /a celebration day was left with no evidence/);
  assert.equal(plan.kind, 'ordinary');
  assert.equal(plan.ease, false);
});

test('validator: an ordinary plan loses its evidence, its ease and its hello', () => {
  // a day with no public holiday on it: a public holiday is never ordinary
  const { plan, refused } = validatePlan({ kind: 'ordinary', evidence: [NYD_ID], ease: true, hello: { first: 'Hello sir.', back: 'Hi.' }, nod: null, why: 'x' }, reading({ signals: [{ id: NYD_ID, kind: 'calendar-all-day', label: 'Bin day', source: 'his calendar', date: '2027-01-01' }] }));
  assert.deepEqual(plan.evidence, []);
  assert.equal(plan.ease, false);
  assert.equal(plan.hello, null);
  const r = reasons(refused);
  assert.match(r, /an ordinary day stands on no evidence/);
  assert.match(r, /an ordinary day never eases/);
  assert.match(r, /an ordinary day has no hello/);
});

test('validator: ease must be a boolean', () => {
  const { plan, refused } = validatePlan({ ...celebration, ease: 'yes' }, reading());
  assert.equal(plan.ease, false);
  assert.match(reasons(refused), /ease was not true or false/);
});

test('validator: a win never eases', () => {
  const r = reading();
  const { plan, refused } = validatePlan({ kind: 'a-win', evidence: ['series:sessions:100'], ease: true, hello: { first: 'One hundred logged sessions, sir. That is the 100th.', back: 'The 100th, sir.' }, nod: null, why: 'x' }, r);
  assert.equal(plan.ease, false);
  assert.match(reasons(refused), /a win never eases the day/);
  assert.ok(plan.hello, 'the number 100 is in the facts, so the hello stands');
});

test('validator: a hello with a number that is not in the facts is dropped whole', () => {
  const { plan, refused } = validatePlan({ ...celebration, hello: { first: 'Happy New Year, sir. Day 1 of 365.', back: 'Still a holiday.' } }, reading());
  assert.equal(plan.hello, null);
  assert.match(reasons(refused), /the first hello was dropped: it says 365, which is not in the facts/);
});

test('validator: the date itself grounds a number in the hello', () => {
  const { plan } = validatePlan({ ...celebration, hello: { first: 'The first of January 2027, sir. Happy New Year.', back: 'Happy 2027, sir.' } }, reading());
  assert.ok(plan.hello);
});

test('validator: a hello with an emoji is dropped whole', () => {
  const { plan, refused } = validatePlan({ ...celebration, hello: { first: 'Happy New Year, sir.', back: 'Cheers 🎉' } }, reading());
  assert.equal(plan.hello, null);
  assert.match(reasons(refused), /the return hello was dropped: it has an emoji or a pictograph/);
});

test('validator: markdown, a line break, an empty or overlong hello is dropped', () => {
  const r = reading();
  const tryHello = (first, back = 'Still a holiday, sir.') => reasons(validatePlan({ ...celebration, hello: { first, back } }, r).refused);
  assert.match(tryHello('**Happy** New Year, sir.'), /markdown marker/);
  assert.match(tryHello('Happy New Year.\nSir.'), /line break/);
  assert.match(tryHello('   '), /it is empty/);
  assert.match(tryHello(Array.from({ length: 41 }, () => 'word').join(' ')), /41 words, over the limit of 40/);
  assert.match(tryHello('Happy New Year.', Array.from({ length: 23 }, () => 'word').join(' ')), /over the limit of 22/);
});

test('validator: a hello passes through the spoken lint', () => {
  const { plan } = validatePlan({ ...celebration, hello: { first: "Good question, sir. Happy New Year's Day.", back: 'Still a holiday, sir.' } }, reading());
  assert.ok(plan.hello);
  assert.equal(typeof plan.hello.first, 'string');
});

test('validator: a nod on an ordinary day about something 4 days out stands', () => {
  const r = QUIET();
  const { plan, refused } = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'holiday:au-vic:australia-day', text: 'A long weekend is close, sir.' }, why: 'x' }, r);
  assert.deepEqual(refused, []);
  assert.deepEqual(plan.nod, { about: 'holiday:au-vic:australia-day', text: 'A long weekend is close, sir.' });
});

test('validator: a nod about something 10 days out is refused', () => {
  const { plan, refused } = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'marked:test-ten', text: 'Coming soon, sir.' }, why: 'x' }, reading({ signals: [{ id: NYD_ID, kind: 'calendar-all-day', label: 'Bin day', source: 'his calendar', date: '2027-01-01' }] }));
  assert.equal(plan.nod, null);
  assert.match(reasons(refused), /is 10 days away, past the 7 days a nod may reach/);
});

test('validator: a nod about an id not coming up is refused', () => {
  const { refused } = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'cal:allday:nope', text: 'Soon.' }, why: 'x' }, reading({ signals: [{ id: NYD_ID, kind: 'calendar-all-day', label: 'Bin day', source: 'his calendar', date: '2027-01-01' }] }));
  assert.match(reasons(refused), /is not in what is coming up/);
});

test('validator: a second nod for the same occasion is refused', () => {
  const ledger = { noddedFor: { 'holiday:au-vic:australia-day@2027-01-26': true } };
  const { plan, refused } = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'holiday:au-vic:australia-day', text: 'A long weekend is close, sir.' }, why: 'x' }, QUIET(), { ledger });
  assert.equal(plan.nod, null);
  assert.match(reasons(refused), /already nodded to holiday:au-vic:australia-day/);
});

test('validator: a nod on a day that is not ordinary is refused', () => {
  const { plan, refused } = validatePlan({ ...celebration, nod: { about: 'cal:allday:cd34', text: 'Bins soon.' } }, reading());
  assert.equal(plan.nod, null);
  assert.match(reasons(refused), /a nod is only for an ordinary day/);
});

test('validator: a nod with a loose number is refused', () => {
  const { plan, refused } = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'holiday:au-vic:australia-day', text: 'Three days off in 9 days, sir.' }, why: 'x' }, QUIET());
  assert.equal(plan.nod, null);
  assert.match(reasons(refused), /the nod was dropped: it says 9/);
});

test('factsText is the facts block only', () => {
  const f = factsText(reading());
  assert.match(f, /^WHAT CODE KNOWS ABOUT THAT DAY/);
  assert.doesNotMatch(f, /NOVA OPERATING LENS/);
});

// ---- running it ------------------------------------------------------------

test('an ordinary day with no facts calls no model and stores source "empty"', async () => {
  const calls = [];
  const plan = await runNoticing(VAULT, '2027-02-10', { now: new Date(2027, 1, 10, 8), deps: depsFor(EMPTY(), celebration, calls) });
  assert.equal(calls.length, 0);
  assert.equal(plan.source, 'empty');
  assert.equal(plan.kind, 'ordinary');
  assert.equal(plan.hello, null);
  assert.equal(plan.model, null);
  assert.deepEqual(await readPlan('2027-02-10'), plan);
  assert.deepEqual(await readLedger({ now: new Date(2027, 1, 10, 8) }), []);
});

test('a judged celebration is stored with its ids, and writes one say and one ease row', async () => {
  const calls = [];
  const now = new Date(2026, 11, 31, 20, 30);
  const plan = await runNoticing(VAULT, '2027-01-01', { now, reason: 'evening', deps: depsFor(reading(), celebration, calls) });
  assert.equal(calls.length, 1);
  assert.equal(plan.source, 'noticing');
  assert.equal(plan.run, 1);
  assert.equal(plan.model, 'haiku');
  assert.equal(plan.hello.id, 'h:2027-01-01:1');
  assert.equal(plan.fingerprint, fingerprint(reading()));
  assert.equal(plan.readingAt, reading().builtAt);
  assert.deepEqual(plan.facts, [{ id: NYD_ID, kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays' }]);
  const rows = await readLedger({ now });
  // New Year's Day wears the kit's approved look by code (mockup 151, lib/dressSpec.js)
  assert.deepEqual(rows.map((r) => r.gesture).sort(), ['dress', 'ease', 'keepsake', 'say']);
  assert.equal(plan.look.id, 'new-year');
  assert.equal(rows.find((r) => r.gesture === 'say').label, "New Year's Day");
  // the moment and the card are code's, from the checked hello (lib/keepsake.js)
  assert.equal(plan.moment.size, 'takeover');
  assert.equal(plan.moment.variant, 'quiet');
  assert.equal(plan.moment.title, "New Year's Day");
  assert.deepEqual(plan.moment.evidence, { lead: 'From', text: "Victoria's public holidays" });
  assert.equal(plan.countdown, null);

  // the same decision again writes no duplicate rows
  const again = await runNoticing(VAULT, '2027-01-01', { now, deps: depsFor(reading(), celebration, calls) });
  assert.equal(again.run, 2);
  assert.equal(again.hello.id, 'h:2027-01-01:2');
  assert.deepEqual((await readLedger({ now })).map((r) => r.gesture).sort(), ['dress', 'ease', 'keepsake', 'say']);
});

test('the run cap: a fourth run for a date changes nothing', async () => {
  const calls = [];
  const now = new Date(2027, 0, 1, 9);
  for (let i = 0; i < MAX_RUNS_PER_DATE; i++) await runNoticing(VAULT, '2027-01-01', { now, deps: depsFor(reading(), celebration, calls) });
  const third = await readPlan('2027-01-01');
  assert.equal(third.run, 3);
  const fourth = await runNoticing(VAULT, '2027-01-01', { now: new Date(2027, 0, 1, 15), deps: depsFor(reading(), { ...celebration, kind: 'ordinary' }, calls) });
  assert.equal(calls.length, 3);
  assert.deepEqual(fourth, third);
  assert.deepEqual(await readPlan('2027-01-01'), third);
});

test('a model that answers garbage gives the table: the holiday still eases, and a refused row names the cause', async () => {
  const calls = [];
  const now = new Date(2027, 0, 1, 9);
  const plan = await runNoticing(VAULT, '2027-01-01', { now, deps: depsFor(reading(), 'I think it is a lovely day!', calls) });
  assert.equal(plan.source, 'table');
  assert.equal(plan.kind, 'celebration');
  assert.equal(plan.ease, true);
  assert.equal(plan.hello, null);
  const rows = await readLedger({ now });
  const refused = rows.filter((r) => r.gesture === 'refused');
  assert.equal(refused.length, 1);
  assert.match(refused[0].reason, /the answer held no JSON, so the table decided/);
  assert.ok(rows.some((r) => r.gesture === 'ease'));
});

test('a model that times out gives the table: an ordinary day stays ordinary', async () => {
  const calls = [];
  const now = new Date(2027, 0, 22, 9);
  const deps = { getReading: async () => QUIET(), talk: '', runModel: async () => { calls.push(1); throw Object.assign(new Error('Claude gave no answer within 90 seconds, so the run was stopped.'), { timedOut: true }); } };
  const plan = await runNoticing(VAULT, '2027-01-22', { now, deps });
  assert.equal(calls.length, 1);
  assert.equal(plan.source, 'table');
  assert.equal(plan.kind, 'ordinary');
  assert.equal(plan.ease, false);
  const refused = (await readLedger({ now })).filter((r) => r.gesture === 'refused');
  assert.match(refused[0].reason, /the model gave no answer in time/);
});

test('a model that fails to start gives the table and says why', async () => {
  const now = new Date(2027, 0, 1, 9);
  const deps = { getReading: async () => reading(), talk: '', runModel: async () => { throw new Error('spawn ENOENT'); } };
  const plan = await runNoticing(VAULT, '2027-01-01', { now, deps });
  assert.equal(plan.source, 'table');
  assert.equal(plan.ease, true);
  const refused = (await readLedger({ now })).filter((r) => r.gesture === 'refused');
  assert.match(refused[0].reason, /the model could not answer: spawn ENOENT/);
});

test('the lane switched off gives the table and calls no model', async () => {
  await setLanePref('noticing', { enabled: false });
  const calls = [];
  const now = new Date(2027, 0, 1, 9);
  const plan = await runNoticing(VAULT, '2027-01-01', { now, deps: depsFor(reading(), celebration, calls) });
  assert.equal(calls.length, 0);
  assert.equal(plan.source, 'table');
  assert.equal(plan.ease, true);
  assert.equal(plan.model, null);
  const refused = (await readLedger({ now })).filter((r) => r.gesture === 'refused');
  assert.match(refused[0].reason, /switched off in Settings/);
});

test('a validator refusal is a ledger row, and the rest of the plan stands', async () => {
  const calls = [];
  const now = new Date(2027, 0, 1, 9);
  const plan = await runNoticing(VAULT, '2027-01-01', { now, deps: depsFor(reading(), { ...celebration, evidence: [NYD_ID, 'cal:allday:ghost'] }, calls) });
  assert.equal(plan.source, 'noticing');
  assert.deepEqual(plan.evidence, [NYD_ID]);
  const rows = await readLedger({ now });
  assert.ok(rows.some((r) => r.gesture === 'refused' && /not in the facts/.test(r.reason)));
});

test('a nod is stored and written once; once it has reached him, the next day refuses a second', async () => {
  const calls = [];
  const answer = { kind: 'ordinary', evidence: [], ease: false, hello: null, nod: { about: 'holiday:au-vic:australia-day', text: 'A long weekend is close, sir.' }, why: 'x' };
  const now = new Date(2027, 0, 22, 9);
  const p1 = await runNoticing(VAULT, '2027-01-22', { now, deps: depsFor(QUIET(), answer, calls) });
  assert.equal(p1.nod.about, 'holiday:au-vic:australia-day');
  assert.equal(p1.nod.id, 'n:2027-01-22:1');
  const nods = (await readLedger({ now })).filter((r) => r.gesture === 'nod');
  assert.equal(nods.length, 1);
  assert.equal(nods[0].occasion, '2027-01-26');
  // he never opened the app that day, so it was never said: the next day may offer it again
  const q = { ...QUIET('2027-01-23'), ahead: [{ ...QUIET().ahead[0], inDays: 3 }] };
  const p2 = await runNoticing(VAULT, '2027-01-23', { now: new Date(2027, 0, 23, 9), deps: depsFor(q, answer, calls) });
  assert.equal(p2.nod.about, 'holiday:au-vic:australia-day', 'a nod that never reached him is not spent');
  // this one reaches him (the row the greeting writes on landing)
  await appendLedger({ date: '2027-01-23', gesture: 'landed', what: 'nod', evidence: ['holiday:au-vic:australia-day'], occasion: '2027-01-26', ref: p2.nod.id, at: new Date(2027, 0, 23, 9, 5).toISOString() });
  const q3 = { ...QUIET('2027-01-24'), ahead: [{ ...QUIET().ahead[0], inDays: 2 }] };
  const p3 = await runNoticing(VAULT, '2027-01-24', { now: new Date(2027, 0, 24, 9), deps: depsFor(q3, answer, calls) });
  assert.equal(p3.nod, null);
  const rows = await readLedger({ now: new Date(2027, 0, 24, 9) });
  assert.ok(rows.some((r) => r.gesture === 'refused' && /already nodded/.test(r.reason)));
});

// ---- the schedule ----------------------------------------------------------

function world() {
  const readings = { '2027-01-01': reading(), '2027-01-02': QUIET('2027-01-02') };
  const calls = [];
  const deps = {
    getReading: async (v, date) => structuredClone(readings[date] || EMPTY(date)),
    runModel: async (prompt) => { calls.push(prompt); return JSON.stringify(prompt.includes('Friday 1 January 2027') ? celebration : { kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, why: 'x' }); },
    talk: '',
  };
  return { readings, calls, deps };
}

test('tick: first wake runs today, then nothing while the facts stand, then once more when they change', async () => {
  const { readings, calls, deps } = world();
  let out = await noticingTick(VAULT, new Date(2027, 0, 1, 9), deps);
  assert.deepEqual(out, [{ date: '2027-01-01', ran: true, why: 'first-wake' }]);
  assert.equal(calls.length, 1);

  out = await noticingTick(VAULT, new Date(2027, 0, 1, 9, 30), deps);
  assert.deepEqual(out, []);
  assert.equal(calls.length, 1);

  readings['2027-01-01'] = reading({ signals: [...reading().signals, { id: 'cal:allday:new1', kind: 'calendar-all-day', label: 'Lunch at the beach', source: 'his calendar', date: '2027-01-01' }] });
  out = await noticingTick(VAULT, new Date(2027, 0, 1, 10), deps);
  assert.deepEqual(out, [{ date: '2027-01-01', ran: true, why: 'facts-changed' }]);
  assert.equal(calls.length, 2);
  assert.equal((await readPlan('2027-01-01')).run, 2);

  out = await noticingTick(VAULT, new Date(2027, 0, 1, 10, 30), deps);
  assert.deepEqual(out, []);
});

test('tick: at 19:00 tomorrow waits; at 20:00 it is judged', async () => {
  const { calls, deps } = world();
  await noticingTick(VAULT, new Date(2027, 0, 1, 9), deps);
  assert.equal(calls.length, 1);
  let out = await noticingTick(VAULT, new Date(2027, 0, 1, 19), deps);
  assert.deepEqual(out, []);
  assert.equal(await readPlan('2027-01-02'), null);
  out = await noticingTick(VAULT, new Date(2027, 0, 1, 20), deps);
  assert.deepEqual(out, [{ date: '2027-01-02', ran: true, why: 'evening' }]);
  assert.equal(calls.length, 2);
  assert.equal((await readPlan('2027-01-02')).reason, 'evening');
});

test('tick: never two model calls in one tick; the second waits for the next', async () => {
  const { calls, deps } = world();
  let out = await noticingTick(VAULT, new Date(2027, 0, 1, 20, 30), deps);
  assert.equal(calls.length, 1);
  assert.deepEqual(out, [
    { date: '2027-01-01', ran: true, why: 'first-wake' },
    { date: '2027-01-02', ran: false, why: 'waits for the next tick: one model call a tick' },
  ]);
  out = await noticingTick(VAULT, new Date(2027, 0, 1, 21), deps);
  assert.deepEqual(out, [{ date: '2027-01-02', ran: true, why: 'evening' }]);
  assert.equal(calls.length, 2);
});

test('tick: an empty day runs with no model, so a second due run may follow in the same tick', async () => {
  const { readings, calls, deps } = world();
  readings['2027-01-01'] = EMPTY('2027-01-01');
  const out = await noticingTick(VAULT, new Date(2027, 0, 1, 20, 30), deps);
  assert.deepEqual(out.map((r) => r.ran), [true, true]);
  assert.equal(calls.length, 1);
});

test('tick: a reading that throws never throws out of the tick', async () => {
  const deps = { getReading: async () => { throw new Error('calendar down'); }, runModel: async () => '{}', talk: '' };
  const out = await noticingTick(VAULT, new Date(2027, 0, 1, 9), deps);
  assert.equal(out.length, 1);
  // the run still happened and fell back to the table over the holiday list
  const plan = await readPlan('2027-01-01');
  assert.equal(plan.source, 'table');
  assert.equal(plan.ease, true);
});

test('the table never calls a solemn holiday a celebration, and still eases it', () => {
  const anzac = { id: 'holiday:au-vic:anzac-day', kind: 'public-holiday', label: 'Anzac Day', source: 'Victorian public holidays', date: '2027-04-25', solemn: true };
  const plan = planByTable({ date: '2027-04-25', signals: [anzac], recent: [], ahead: [] });
  assert.equal(plan.kind, 'a-hard-day');
  assert.equal(plan.ease, true);
  assert.equal(plan.hello, null);
  assert.match(factsText({ date: '2027-04-25', signals: [anzac], recent: [], ahead: [] }), /Anzac Day \(a solemn day\)/);
  const ny = { id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays', date: '2027-01-01' };
  assert.equal(planByTable({ signals: [ny] }).kind, 'celebration');
});

test('a public holiday is a fact: the model may not call it ordinary, or call a solemn one a celebration', () => {
  const cup = { id: 'holiday:au-vic:melbourne-cup', kind: 'public-holiday', label: 'Melbourne Cup Day', source: 'Victorian public holidays', date: '2027-11-02' };
  const bins = { id: 'cal:allday:b1', kind: 'calendar-all-day', label: 'Bin day', source: 'his calendar', date: '2027-11-02' };
  const day = { date: '2027-11-02', signals: [cup, bins], recent: [], ahead: [] };
  const v = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, why: 'only a chore' }, day);
  assert.equal(v.fallback, true);
  assert.equal(v.plan.kind, 'celebration');
  assert.equal(v.plan.ease, true);
  assert.equal(v.plan.hello, null);
  assert.match(v.refused[0].reason, /a public holiday is never an ordinary day/);

  const anzac = { id: 'holiday:au-vic:anzac-day', kind: 'public-holiday', label: 'Anzac Day', source: 'Victorian public holidays', date: '2027-04-25', solemn: true };
  const solemnDay = { date: '2027-04-25', signals: [anzac], recent: [], ahead: [] };
  const w = validatePlan({ kind: 'celebration', evidence: [anzac.id], ease: true, hello: { first: 'Happy Anzac Day, sir.', back: 'Happy Anzac Day.' }, nod: null, why: 'a holiday' }, solemnDay);
  assert.equal(w.fallback, true);
  assert.equal(w.plan.kind, 'a-hard-day');
  assert.equal(w.plan.hello, null, 'the cheerful hello goes with the refused plan');
  // and the right call passes untouched
  const ok = validatePlan({ kind: 'a-hard-day', evidence: [anzac.id], ease: true, hello: { first: 'Today is Anzac Day, sir.', back: 'Anzac Day, sir.' }, nod: null, why: 'solemn' }, solemnDay);
  assert.equal(ok.fallback, false);
  assert.equal(ok.plan.hello.first, 'Today is Anzac Day, sir.');
});

test('a hello that names Nova is dropped: he speaks as I', () => {
  const ny = { id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays', date: '2027-01-01' };
  const day = { date: '2027-01-01', signals: [ny], recent: [], ahead: [] };
  const v = validatePlan({ kind: 'celebration', evidence: [ny.id], ease: true, hello: { first: "Happy New Year's Day, sir. Nova will keep quiet today.", back: 'Happy New Year, sir.' }, nod: null, why: 'a holiday' }, day);
  assert.equal(v.fallback, false);
  assert.equal(v.plan.kind, 'celebration');
  assert.equal(v.plan.ease, true, 'the day still eases');
  assert.equal(v.plan.hello, null);
  assert.ok(v.refused.some((r) => /names Nova/.test(r.reason)));
});

// ---- 26 Dec: two more floors on the hello, and one more ask -----------------

const STAND_IN = () => ({
  ...EMPTY('2026-12-28'),
  signals: [{ id: 'holiday:au-vic:boxing-day-additional', kind: 'public-holiday', label: 'Boxing Day holiday (Monday in place of Saturday)', source: 'Victorian public holidays', date: '2026-12-28' }],
});
const standInPlan = (first, back = 'Still the day off, sir.') => ({ kind: 'celebration', evidence: ['holiday:au-vic:boxing-day-additional'], ease: true, hello: { first, back }, nod: null, why: 'A day off.' });

test('validator: a hello that makes a promise is dropped', () => {
  for (const line of ['Happy New Year, sir. I will keep quiet today.', "Happy New Year, sir. I won't bother you.", "Happy New Year, sir. I'll stay out of the way."]) {
    const v = validatePlan({ ...celebration, hello: { first: line, back: 'Still a holiday, sir.' } }, reading());
    assert.equal(v.plan.hello, null, line);
    assert.match(reasons(v.refused), /makes a promise/);
    assert.equal(v.plan.ease, true, 'the day still eases');
  }
  // "will" that is not his promise stays
  const ok = validatePlan({ ...celebration, hello: { first: 'Happy New Year, sir. The year will keep.', back: 'Still a holiday, sir.' } }, reading());
  assert.equal(ok.plan.hello.first, 'Happy New Year, sir. The year will keep.');
});

test('validator: a stand-in day off is not wished as the holiday it stands in for', () => {
  const wished = validatePlan(standInPlan('Happy Boxing Day, sir. A quiet one.'), STAND_IN());
  assert.equal(wished.plan.hello, null);
  assert.match(reasons(wished.refused), /already passed/);
  assert.equal(wished.plan.kind, 'celebration');
  assert.equal(wished.plan.ease, true);
  const still = validatePlan(standInPlan('A day off, sir. Enjoy it.', 'Still Boxing Day, sir.'), STAND_IN());
  assert.equal(still.plan.hello, null, 'either version naming the past day drops the hello');
  const named = validatePlan(standInPlan('The Boxing Day holiday, sir. A day off, and well earned.'), STAND_IN());
  assert.equal(named.plan.hello.first, 'The Boxing Day holiday, sir. A day off, and well earned.');
  // the day itself may be wished
  const onTheDay = validatePlan({ ...celebration, hello: { first: 'Happy New Year, sir.', back: 'Still a holiday, sir.' } }, reading());
  assert.equal(onTheDay.plan.hello.first, 'Happy New Year, sir.');
});

test('a refused hello is asked for once more, with the reason, and the second answer is used', async () => {
  const calls = [];
  const answers = [
    { ...celebration, hello: { first: 'Happy New Year, sir. I will keep quiet today.', back: 'Still a holiday, sir.' } },
    { ...celebration, hello: { first: 'Happy New Year, sir. A slow start suits it.', back: 'Still a holiday, sir.' } },
  ];
  const deps = { getReading: async () => structuredClone(reading()), talk: '', runModel: async (prompt) => { calls.push(prompt); return JSON.stringify(answers[calls.length - 1]); } };
  const plan = await runNoticing(VAULT, '2027-01-01', { now: new Date(2027, 0, 1, 6), deps });
  assert.equal(calls.length, 2);
  assert.match(calls[1], /its hello was refused:\n- the first hello was dropped: it makes a promise/);
  assert.equal(plan.hello.first, 'Happy New Year, sir. A slow start suits it.');
  assert.equal(plan.source, 'noticing');
});

test('a hello refused twice leaves the day eased with no planned hello, and asks no third time', async () => {
  const calls = [];
  const bad = { ...celebration, hello: { first: 'Happy New Year, sir. I will keep quiet today.', back: 'Still a holiday, sir.' } };
  const deps = { getReading: async () => structuredClone(reading()), talk: '', runModel: async (prompt) => { calls.push(prompt); return JSON.stringify(bad); } };
  const plan = await runNoticing(VAULT, '2027-01-01', { now: new Date(2027, 0, 1, 6, 30), deps });
  assert.equal(calls.length, 2);
  assert.equal(plan.hello, null);
  assert.equal(plan.ease, true);
  assert.equal(plan.kind, 'celebration');
});

// ---- 26 Dec: a wish belongs to its own day ----------------------------------

const BOXING = () => ({
  ...EMPTY('2026-12-26'),
  signals: [{ id: 'holiday:au-vic:boxing-day', kind: 'public-holiday', label: 'Boxing Day', source: 'Victorian public holidays', date: '2026-12-26' }],
});
const boxingPlan = (first, back = 'Enjoy the rest of today, sir.') => ({ kind: 'celebration', evidence: ['holiday:au-vic:boxing-day'], ease: true, hello: { first, back }, nod: null, why: 'A public holiday.' });

test('strayWish: a wish needs its own day among the labels; a mention in passing is fine', () => {
  const { strayWish } = N;
  assert.equal(strayWish('Merry Christmas, sir.', ['Boxing Day']), 'christmas');
  assert.equal(strayWish('A very merry Christmas to you, sir.', ['Boxing Day']), 'christmas', 'a longer wish is still a wish');
  assert.equal(strayWish('The quiet end of Christmas, sir.', ['Boxing Day']), null, 'a mention is no wish');
  assert.equal(strayWish('Merry Christmas, sir.', ['Christmas Day']), null);
  assert.equal(strayWish('Merry Christmas, sir.', ['CHRISTMAS!!']), null);
  assert.equal(strayWish('Happy New Year, sir.', ["New Year's Day"]), null);
  assert.equal(strayWish('Happy New Year, sir.', ['Boxing Day']), 'new year');
  assert.equal(strayWish('Happy birthday, sir.', ['My birthday']), null);
  assert.equal(strayWish('Happy birthday, sir.', ['Bin day']), 'birthday');
  assert.equal(strayWish('Happy Boxing Day, sir. The quiet end of Christmas.', ['Boxing Day']), null);
  assert.equal(strayWish('Happy to see you, sir.', ['Boxing Day']), null);
  assert.equal(strayWish('Happy Mother\u2019s Day.', ["Mother's Day"]), null);
});

test('validator: the hello that greeted Boxing Day with "Merry Christmas" is dropped, and the day still eases', () => {
  const v = validatePlan(boxingPlan('Merry Christmas, sir. I hope today is a proper day off.'), BOXING());
  assert.equal(v.plan.hello, null);
  assert.match(reasons(v.refused), /wishes him "christmas", which is not this day/);
  assert.equal(v.plan.kind, 'celebration');
  assert.equal(v.plan.ease, true);
  const ok = validatePlan(boxingPlan('Boxing Day, sir. The quiet end of Christmas, and a day off.'), BOXING());
  assert.equal(ok.plan.hello.first, 'Boxing Day, sir. The quiet end of Christmas, and a day off.');
  const back = validatePlan(boxingPlan('Boxing Day, sir.', 'Merry Christmas again, sir.'), BOXING());
  assert.equal(back.plan.hello, null, 'the return version is checked too');
});

test('the prompt ties each greeting to its own day', () => {
  const p = buildNoticingPrompt({ reading: BOXING(), ledger: { thisMonth: { say: 0, ease: 0, nod: 0 }, last: [], noddedFor: {} }, talk: '' });
  assert.match(p, /never another day's/);
  assert.match(p, /Boxing Day is not Christmas Day/);
});

// ---- 26 Dec: the exclamation mark is for a big day --------------------------

test('dressWish: Christmas and a birthday of his open with the wish alone and the mark; nothing else carries one', () => {
  const { dressWish, bigDay } = N;
  assert.equal(dressWish('Merry Christmas, sir. I hope today is a good one.', ['Christmas Day']), 'Merry Christmas! I hope today is a good one.');
  assert.equal(dressWish('Merry Christmas, sir! Enjoy it!', ['CHRISTMAS!!']), 'Merry Christmas! Enjoy it.');
  assert.equal(dressWish('merry christmas. A fine day for it, sir.', ['Christmas Day']), 'Merry Christmas! A fine day for it, sir.');
  assert.equal(dressWish('Happy birthday, sir. Today is yours.', ['My birthday']), 'Happy birthday! Today is yours.');
  assert.equal(dressWish('Happy New Year, sir! A clean page.', ["New Year's Day"]), 'Happy New Year, sir. A clean page.');
  assert.equal(dressWish('Boxing Day, sir! Enjoy the day off.', ['Boxing Day']), 'Boxing Day, sir. Enjoy the day off.');
  assert.equal(dressWish('A quiet word today, sir.', ['Christmas Day']), 'A quiet word today, sir.');
  assert.equal(bigDay(["King's Birthday"]), false);
  assert.equal(bigDay(['Christmas Eve']), false);
  assert.equal(bigDay(['Boxing Day']), false);
});

test('validator: the stored Christmas hello reads "Merry Christmas!", and the return version carries no mark', () => {
  const reading = { ...EMPTY('2027-12-25'), signals: [{ id: 'holiday:au-vic:christmas-day', kind: 'public-holiday', label: 'Christmas Day', source: 'Victorian public holidays', date: '2027-12-25' }] };
  const v = validatePlan({ kind: 'celebration', evidence: ['holiday:au-vic:christmas-day'], ease: true, hello: { first: 'Merry Christmas, sir. I hope today is a good one.', back: 'Still Christmas, sir!' }, nod: null, why: 'Christmas.' }, reading);
  assert.equal(v.plan.hello.first, 'Merry Christmas! I hope today is a good one.');
  assert.equal(v.plan.hello.back, 'Still Christmas, sir.');
});
