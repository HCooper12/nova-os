// THE HELLO READY BEFORE HE ARRIVES, AND THE HELLO THAT SURVIVES (26 Dec 2026).
//
// The failure these pin: on Christmas Day the app opened four times and no
// hello reached him. A hello took about 9 seconds to compose, a late one was
// shown however old it was, and the spoken log said Nova had greeted him when
// the words never landed. Now: the Noticing's planned hello is the greeting
// on a day worth a word (no model asked), an ordinary hello can be kept ready
// by the model on this Mac, landing is what writes the spoken log, and the
// lead-up nod rides the first hello of an ordinary day once.
//
// The data dir and vault are temp dirs set BEFORE any import, CLAUDE_BIN is a
// stub that records every prompt it is sent, the greeting lane is pinned to
// the stub, the calendar is a fake, and the keeper's composer is injected, so
// nothing here reaches iCloud, Claude, the model on this Mac or his real data.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-helloready-'));
const dataDir = path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_OLLAMA_NO_SPAWN = '1';
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = path.join(root, 'vault');
mkdirSync(path.join(vault, 'Wiki'), { recursive: true });

const promptLog = path.join(root, 'prompts.log');
const stubBin = path.join(root, 'claude');
writeFileSync(stubBin, `#!/usr/bin/env node
const rl = require('node:readline').createInterface({ input: process.stdin });
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
rl.on('line', (line) => {
  if (!line.trim()) return;
  let text = '';
  try { text = JSON.parse(line).message.content.map((c) => c.text).join(''); } catch {}
  require('node:fs').appendFileSync(${JSON.stringify(promptLog)}, JSON.stringify(text) + '\\n');
  say({ type: 'result', is_error: false, result: 'A live hello.' });
});
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const cal = await import('../lib/calendar.js');
const { voiceRouter, endOfDay } = await import('../routes/voice.js');
const { snapshotRouter, ownAccordToday } = await import('../routes/snapshot.js');
const { getMessageJob, _dropAllWarm } = await import('../lib/claudeCode.js');
const { setLanePref } = await import('../lib/modelPrefs.js');
const { getBriefState, todayISO } = await import('../lib/briefState.js');
const { _clearStanceCache } = await import('../lib/dayStance.js');
const { addDaysISO } = await import('../lib/noticing.js');
const { appendLedger, readLedger } = await import('../lib/ownAccordLedger.js');
const H = await import('../lib/helloLog.js');
const A = await import('../lib/helloAhead.js');
const { gatherGreetingFacts } = await import('../lib/greetingFacts.js');

/* ------------------------------------------------------------- fixtures --- */

const TODAY = todayISO();
const plansDir = path.join(dataDir, 'own-accord', 'plans');
const spokenFile = path.join(dataDir, 'spoken-log.json');
const ORDINARY_STANCE = async () => ({ date: TODAY, eased: false, kind: 'ordinary', label: null, evidence: [], pushedAnyway: false, tail: null });
const noDates = async () => [];

async function writePlan(plan, date = TODAY) {
  await mkdir(plansDir, { recursive: true });
  await writeFile(path.join(plansDir, `${date}.json`), JSON.stringify({ date, run: 1, source: 'noticing', evidence: [], facts: [], ease: false, hello: null, nod: null, ...plan }), 'utf8');
  _clearStanceCache();
}
const HOLIDAY_FACT = { id: 'holiday:test:boxing', kind: 'public-holiday', label: 'Boxing Day', source: 'Victorian public holidays' };
const PLANNED = {
  kind: 'celebration', evidence: [HOLIDAY_FACT.id], facts: [HOLIDAY_FACT], ease: true,
  hello: { id: `h:${TODAY}:1`, first: 'A merry Boxing Day to you, sir.', back: 'Welcome back, sir. Still a holiday.' },
};
const NOD = { id: `n:${TODAY}:1`, about: 'cal:dentist', text: 'The dentist is on Tuesday, sir.' };

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'entry';
function allDayICS(title, day = new Date()) {
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT',
    `UID:${slug(title)}@test`, 'DTSTAMP:20260101T000000Z', `DTSTART;VALUE=DATE:${ymd(day)}`, `DTEND;VALUE=DATE:${ymd(next)}`,
    `SUMMARY:${title}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function calendarOf(objects) {
  cal._setCalendarClientForTest({
    fetchCalendars: async () => [{ url: 'https://cal.test/home/', displayName: 'Home' }],
    fetchCalendarObjects: async () => objects.map((data, i) => ({ url: `https://cal.test/home/${i}.ics`, etag: '"1"', data })),
  });
  cal.invalidateCalendarCache?.();
}

const servers = [];
async function listen(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => { servers.push(s); resolve(s); });
  });
}
// a fresh router is a fresh arrival: its own greet claim, its own offer
async function door({ dateFacts = noDates, readStance = ORDINARY_STANCE, laneIsLocal = async () => false } = {}) {
  const app = express();
  app.use(express.json());
  app.use('/api', voiceRouter(vault, { dateFacts, readStance, laneIsLocal }));
  const s = await listen(app);
  return (p, body = {}) => fetch(`http://127.0.0.1:${s.address().port}/api${p}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).then((r) => r.json());
}
const prompts = () => (existsSync(promptLog) ? readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
async function settle(jobId) {
  for (let i = 0; i < 400; i++) {
    const j = getMessageJob(jobId);
    if (j && j.status !== 'running') return j;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error('the greeting never settled');
}
const spoken = () => {
  try { return JSON.parse(readFileSync(spokenFile, 'utf8')).lines.filter((l) => l.source === 'greeting'); } catch { return []; }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  // the stub answers every live greeting: no test here may reach the model on this Mac
  await setLanePref('greeting', { provider: 'claude' });
});
test.beforeEach(async () => {
  await rm(path.join(dataDir, 'brief-state.json'), { force: true });
  await rm(path.join(dataDir, 'own-accord'), { recursive: true, force: true });
  await rm(spokenFile, { force: true });
  H._clearComposed();
  A._clearKept();
  _clearStanceCache();
  calendarOf([]);
});
test.after(async () => {
  _dropAllWarm();
  cal._setCalendarClientForTest(null);
  for (const s of servers) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  await wait(200);
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

/* ---------------------------------------------------- B + C: the planned hello --- */

test('a planned hello is returned inline and as a finished job, and no model is asked', async () => {
  await writePlan(PLANNED);
  const before = prompts().length;
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'planned');
  assert.equal(r.text, PLANNED.hello.first);
  assert.equal(r.helloId, `h:${TODAY}:1:first`);
  assert.equal(r.validUntil, endOfDay(new Date()).toISOString(), 'a planned hello holds until the end of the day');
  const job = getMessageJob(r.jobId);
  assert.equal(job.status, 'ready', 'the deployed client gets it on its first poll');
  assert.equal(job.result.text, PLANNED.hello.first);
  assert.equal(job.result.helloId, r.helloId);
  assert.equal(job.result.validUntil, r.validUntil);
  await wait(50);
  assert.equal(prompts().length, before, 'no model was asked');
});

test('first, then back, then live: each planned version is said once a day', async () => {
  await writePlan(PLANNED);
  const first = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(first.how, 'planned');
  const landed = await (await door())('/brief-state/greeted', { helloId: first.helloId });
  assert.deepEqual(landed.hellosSaid, ['first']);
  const back = await (await door())('/greet', { gap: 'return' });
  assert.equal(back.how, 'planned');
  assert.equal(back.text, PLANNED.hello.back);
  assert.equal(back.helloId, `h:${TODAY}:1:back`);
  assert.deepEqual((await (await door())('/brief-state/greeted', { helloId: back.helloId })).hellosSaid, ['first', 'back']);
  const before = prompts().length;
  const live = await (await door())('/greet', { gap: 'return' });
  assert.equal(live.how, 'live');
  assert.equal(live.helloId, `live:${live.jobId}`);
  assert.equal((await settle(live.jobId)).result.text, 'A live hello.');
  assert.equal(prompts().length, before + 1, 'both versions said, so the doorman composes');
  assert.doesNotMatch(prompts().at(-1), /TODAY MAY BE AN OCCASION/, 'the day was wished when the planned hello landed');
  // a first-arrival request after the first version landed is live too
  const again = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(again.how, 'live');
  await settle(again.jobId);
});

test('a planned version that was handed out but never landed is offered again', async () => {
  await writePlan(PLANNED);
  const a = await (await door())('/greet', { gap: 'new-day' });
  const b = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(a.how, 'planned');
  assert.equal(b.how, 'planned', 'he closed the app before the words arrived');
});

test("a second device's request inside the two-minute claim still stands down", async () => {
  await writePlan(PLANNED);
  const post = await door();
  assert.equal((await post('/greet', { gap: 'new-day' })).how, 'planned');
  assert.deepEqual(await post('/greet', { gap: 'new-day' }), { standDown: true });
});

test('the occasion is stamped only when the planned hello lands', async () => {
  await writePlan(PLANNED);
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  assert.equal((await getBriefState()).occasion, null, 'handing it out marks nothing');
  const st = await post('/brief-state/greeted', { helloId: r.helloId });
  assert.deepEqual(st.occasion, { date: TODAY, labels: ['Boxing Day'] });
  const rows = (await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'hello');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ref, r.helloId);
  assert.equal(rows[0].kind, 'celebration');
  assert.deepEqual(rows[0].evidence, [HOLIDAY_FACT.id]);
  // the same landing again writes no second row
  await post('/brief-state/greeted', { helloId: r.helloId });
  assert.equal((await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'hello').length, 1);
});

test('a planned landing the server no longer holds (a restart) is still read from its id', async () => {
  await writePlan(PLANNED);
  const r = await (await door())('/greet', { gap: 'new-day' });
  H._clearComposed();
  const st = await (await door())('/brief-state/greeted', { helloId: r.helloId, text: r.text });
  assert.deepEqual(st.hellosSaid, ['first']);
  assert.deepEqual(st.occasion.labels, ['Boxing Day']);
  assert.equal(spoken().length, 1, 'the words the client sent are logged');
  assert.equal(spoken()[0].text, PLANNED.hello.first);
});

test('a day judged worth a word with no usable hello is composed live, and offered the occasion until it is wished', async () => {
  await writePlan({ ...PLANNED, hello: null });
  calendarOf([allDayICS('CHRISTMAS!!')]);
  const r = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'live');
  await settle(r.jobId);
  assert.match(prompts().at(-1), /as he wrote them: "CHRISTMAS!!"/);
});

/* ------------------------------------------- B: the judge's word on an ordinary day --- */

const ENTRIES = /All-day entries on his calendar today, as he wrote them: /;
const RULE = /TODAY MAY BE AN OCCASION/;

test('a plan that says ordinary hides the all-day entries and the date from the doorman; the leisure line stays', async () => {
  await writePlan({ kind: 'ordinary' });
  calendarOf([allDayICS('CHRISTMAS!!'), allDayICS('Day off')]);
  const r = await (await door({ dateFacts: async () => [HOLIDAY_FACT] }))('/greet', { gap: 'new-day' });
  await settle(r.jobId);
  const p = prompts().at(-1);
  assert.doesNotMatch(p, ENTRIES, 'a judge already said the day is ordinary');
  assert.doesNotMatch(p, /What today is, from the calendar of dates/);
  assert.doesNotMatch(p, RULE);
  assert.match(p, /Today's calendar includes "Day off"/, 'the older leisure line stays');
});

test('no plan stored: the doorman is offered the day exactly as before', async () => {
  calendarOf([allDayICS('CHRISTMAS!!')]);
  const r = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'live');
  await settle(r.jobId);
  assert.match(prompts().at(-1), /as he wrote them: "CHRISTMAS!!"\./);
  assert.match(prompts().at(-1), RULE);
});

test("the day's stance reaches a live hello on an eased day, and stays out on an ordinary one", async () => {
  await writePlan({ ...PLANNED, hello: null });
  // the real stance reader, from the plan just written
  const { readStance } = await import('../lib/dayStance.js');
  const r = await (await door({ readStance }))('/greet', { gap: 'return' });
  await settle(r.jobId);
  assert.match(prompts().at(-1), /Nova is easing off today: give no order/);
  // an ordinary today after an ordinary yesterday (so no tail eases the small hours)
  await writePlan({ kind: 'ordinary' }, addDaysISO(TODAY, -1));
  await writePlan({ kind: 'ordinary' });
  const o = await (await door({ readStance }))('/greet', { gap: 'return' });
  await settle(o.jobId);
  assert.doesNotMatch(prompts().at(-1), /give no order to log food/);
});

/* -------------------------------------------------- E: landing is the truth --- */

test('the spoken log is written on landing and not at compose', async () => {
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  const job = await settle(r.jobId);
  assert.equal(job.result.helloId, r.helloId, 'the poll result names the hello');
  assert.ok(Date.parse(job.result.validUntil) > Date.now(), 'and says how long it may still be said');
  await wait(100);
  assert.equal(spoken().length, 0, 'composed is not said');
  await post('/brief-state/greeted', { helloId: r.helloId, at: new Date().toISOString() });
  assert.deepEqual(spoken().map((l) => l.text), ['A live hello.']);
  await post('/brief-state/greeted', { helloId: r.helloId });
  assert.equal(spoken().length, 1, 'a second landing of the same hello logs nothing more');
});

test('the deployed client: a landing with no body logs the newest unlogged hello, once', async () => {
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  assert.ok(r.jobId);
  const job = await settle(r.jobId);
  assert.equal(job.result.text, 'A live hello.', 'the job it polls is unchanged');
  const st = await post('/brief-state/greeted');
  assert.equal(st.greet.date, TODAY);
  assert.deepEqual(spoken().map((l) => l.text), ['A live hello.']);
  await post('/brief-state/greeted');
  assert.equal(spoken().length, 1, 'nothing unlogged is left to log');
});

test('a landing the server cannot place and that carries no words writes no line', async () => {
  const post = await door();
  await post('/brief-state/greeted', { helloId: 'live:gone' });
  assert.equal(spoken().length, 0);
});

/* -------------------------------------------------- D: the hello kept ready --- */

const local = async () => true;

test('a kept hello is used when it is fresh and the facts match, and no model is asked at the request', async () => {
  const composed = [];
  const tick = await A.helloAheadTick(vault, {
    deps: { laneIsLocal: local, compose: async (facts, gap) => { composed.push({ facts, gap }); return 'Morning, sir.'; }, dateFacts: noDates, readStance: ORDINARY_STANCE },
  });
  assert.deepEqual(tick, { kept: true, why: 'composed' });
  assert.equal(composed[0].gap, 'new-day', 'he has not been greeted today, so a first hello is kept');
  const before = prompts().length;
  const r = await (await door({ laneIsLocal: local }))('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'kept');
  assert.equal(r.text, 'Morning, sir.');
  assert.match(r.helloId, /^kept:[0-9a-f]{8}$/);
  const v = Date.parse(r.validUntil) - Date.now();
  assert.ok(v > 2 * 60e3 && v <= 3 * 60e3, 'a kept hello holds for three minutes');
  assert.equal(getMessageJob(r.jobId).status, 'ready');
  assert.equal(A.keptHello(), null, 'said once');
  await wait(50);
  assert.equal(prompts().length, before);
});

test('a kept hello is refused when the facts changed, and the doorman composes live', async () => {
  await A.helloAheadTick(vault, { deps: { laneIsLocal: local, compose: async () => 'Morning, sir.', dateFacts: noDates, readStance: ORDINARY_STANCE } });
  calendarOf([allDayICS('Day off')]);
  const r = await (await door({ laneIsLocal: local }))('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'live');
  await settle(r.jobId);
});

test('a kept hello is refused when it is old, or kept for the other gap', async () => {
  const now = new Date();
  const { facts } = await gatherGreetingFacts(vault, { gap: 'new-day', now, deps: { dateFacts: noDates, readStance: ORDINARY_STANCE } });
  const key = A.factsKey(facts, now);
  A._setKept({ id: 'aaaa0000', gap: 'new-day', text: 'Old.', key, date: TODAY, composedAt: now.getTime() - A.KEEP_MAX_AGE_MS - 1 });
  assert.equal(A.takeKept({ gap: 'new-day', key, now }).why, 'too old');
  A._setKept({ id: 'aaaa0001', gap: 'return', text: 'Back.', key, date: TODAY, composedAt: now.getTime() });
  assert.equal(A.takeKept({ gap: 'new-day', key, now }).why, 'kept for return');
  A._setKept({ id: 'aaaa0002', gap: 'new-day', text: 'Old.', key, date: TODAY, composedAt: now.getTime() - A.KEEP_MAX_AGE_MS - 1 });
  const r = await (await door({ laneIsLocal: local }))('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'live');
  await settle(r.jobId);
});

test('the keeper never composes when the greeting lane is on Claude, or off', async () => {
  let called = 0;
  const compose = async () => { called++; return 'x'; };
  const r = await A.helloAheadTick(vault, { deps: { compose, dateFacts: noDates, readStance: ORDINARY_STANCE } });
  assert.equal(r.kept, false);
  assert.match(r.why, /not on this Mac/);
  await setLanePref('greeting', { provider: 'local', enabled: false });
  assert.equal(await A.laneIsLocal(), false, 'a lane switched off is not composed for');
  await setLanePref('greeting', { provider: 'claude', enabled: true });
  assert.equal(called, 0);
});

test('the keeper stands down on a planned day, right after a hello, and on a day with an occasion', async () => {
  let called = 0;
  const deps = { laneIsLocal: local, compose: async () => { called++; return 'x'; }, dateFacts: noDates, readStance: ORDINARY_STANCE };
  await writePlan(PLANNED);
  assert.match((await A.helloAheadTick(vault, { deps })).why, /planned first hello is not said/);
  await rm(plansDir, { recursive: true, force: true });
  calendarOf([allDayICS('CHRISTMAS!!')]);
  assert.match((await A.helloAheadTick(vault, { deps })).why, /occasion/);
  calendarOf([]);
  const { markGreeted } = await import('../lib/briefState.js');
  await markGreeted();
  assert.match((await A.helloAheadTick(vault, { deps })).why, /a return is hours away/);
  assert.equal(called, 0);
  // three hours on, a return hello is what is kept
  const later = new Date(Date.now() + 3 * 3600e3);
  if (todayISO(later) === TODAY) {
    const r = await A.helloAheadTick(vault, { now: later, deps: { ...deps, readStance: async () => ({ ...(await ORDINARY_STANCE()) }) } });
    assert.equal(r.kept, true);
    assert.equal(A.keptHello().gap, 'return');
  }
});

test('the key leaves out the clock and the receipt ages, and keeps the part of the day', () => {
  const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d; };
  const f = (now, age) => `Local time: ${now.getHours()}:${now.getMinutes()} on Saturday.\n\nThis is his FIRST arrival today.\n\n- Coach: "x" — pending, ${age}`;
  assert.equal(A.factsKey(f(at(6, 10), '2h ago'), at(6, 10)), A.factsKey(f(at(11, 50), '7h ago'), at(11, 50)), 'a morning hello is still a morning hello');
  assert.notEqual(A.factsKey(f(at(11, 50), '2h ago'), at(11, 50)), A.factsKey(f(at(12, 10), '2h ago'), at(12, 10)), 'noon starts a new part of the day');
  assert.equal(A.partOfDay(at(4, 59)), 'night');
  assert.equal(A.partOfDay(at(5, 0)), 'morning');
  assert.equal(A.partOfDay(at(17, 0)), 'evening');
});

/* ------------------------------------------------------------ F: the nod --- */

test('the nod rides the first hello of an ordinary day word for word, once; its landing writes the ledger row', async () => {
  await writePlan({ kind: 'ordinary', nod: NOD });
  const occasionDate = addDaysISO(TODAY, 3);
  await appendLedger({ date: TODAY, gesture: 'nod', evidence: [NOD.about], label: 'Dentist', text: NOD.text, occasion: occasionDate, ref: NOD.id });
  // a return carries no nod
  const back = await (await door())('/greet', { gap: 'return' });
  assert.equal(back.nod, undefined);
  await settle(back.jobId);
  const r = await (await door())('/greet', { gap: 'new-day' });
  assert.deepEqual(r.nod, { id: NOD.id, text: NOD.text });
  const job = await settle(r.jobId);
  assert.equal(job.result.text, `A live hello. ${NOD.text}`, 'code joins it, word for word');
  assert.deepEqual(job.result.nod, { id: NOD.id, text: NOD.text });
  assert.doesNotMatch(prompts().at(-1), /dentist/i, 'the model is never handed the nod');
  await (await door())('/brief-state/greeted', { helloId: r.helloId, nodId: NOD.id });
  const rows = (await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'nod');
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].evidence, [NOD.about]);
  assert.equal(rows[0].occasion, occasionDate);
  assert.equal(rows[0].ref, NOD.id);
  assert.deepEqual(spoken().map((l) => l.text), [`A live hello. ${NOD.text}`], 'the spoken log holds what he heard');
  // never again
  await rm(path.join(dataDir, 'brief-state.json'), { force: true });
  const next = await (await door())('/greet', { gap: 'new-day' });
  assert.equal(next.nod, undefined);
  assert.equal((await settle(next.jobId)).result.text, 'A live hello.');
});

test('the deployed client lands a nod by landing its hello, with no body', async () => {
  await writePlan({ kind: 'ordinary', nod: NOD });
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  await settle(r.jobId);
  await post('/brief-state/greeted');
  const rows = (await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'nod');
  assert.equal(rows.length, 1);
});

test('a kept hello carries the nod too', async () => {
  await writePlan({ kind: 'ordinary', nod: NOD });
  await A.helloAheadTick(vault, { deps: { laneIsLocal: local, compose: async () => 'Morning, sir.', dateFacts: noDates, readStance: ORDINARY_STANCE } });
  const r = await (await door({ laneIsLocal: local }))('/greet', { gap: 'new-day' });
  assert.equal(r.how, 'kept');
  assert.equal(r.text, `Morning, sir. ${NOD.text}`);
  assert.equal(getMessageJob(r.jobId).result.text, r.text);
  assert.deepEqual(r.nod, { id: NOD.id, text: NOD.text });
});

/* ------------------------------------------------------ G: the snapshot slice --- */

test('the ownAccord slice: today and tomorrow, and what has been said', async () => {
  await writePlan(PLANNED);
  const tomorrow = addDaysISO(TODAY, 1);
  await writePlan({ ...PLANNED, hello: { id: `h:${tomorrow}:1`, first: 'Tomorrow first.', back: 'Tomorrow back.' } }, tomorrow);
  const { markHelloSaid } = await import('../lib/briefState.js');
  await markHelloSaid('first');
  const s = await ownAccordToday(new Date());
  // `dress` (mockup 151): the day's look, null on an undressed day
  assert.deepEqual(Object.keys(s).sort(), ['date', 'dress', 'hello', 'keepsake', 'moment', 'stance', 'tomorrow']);
  assert.equal(s.date, TODAY);
  assert.deepEqual(Object.keys(s.stance).sort(), ['askedEase', 'eased', 'kind', 'label', 'pushedAnyway', 'tail']);
  assert.equal(s.stance.askedEase, false);
  assert.equal(s.stance.eased, true);
  assert.equal(s.stance.kind, 'celebration');
  assert.equal(s.stance.label, 'Boxing Day');
  assert.equal(s.stance.tail, false);
  assert.deepEqual(s.hello, { id: PLANNED.hello.id, first: PLANNED.hello.first, back: PLANNED.hello.back, said: ['first'], validUntil: endOfDay(new Date()).toISOString() });
  assert.equal(s.tomorrow.date, tomorrow);
  assert.equal(s.tomorrow.hello.first, 'Tomorrow first.');
  assert.ok(Date.parse(s.tomorrow.hello.validUntil) > Date.parse(s.hello.validUntil));
  // an ordinary day has no hello to hold
  await writePlan({ kind: 'ordinary' });
  assert.equal((await ownAccordToday(new Date())).hello, null);
});

test('the ownAccord slice rides the snapshot, and is null on any fault', async () => {
  await writePlan(PLANNED);
  const app = express();
  const s = await listen(app);
  app.use('/api', snapshotRouter({ port: s.address().port, token: 't' }));
  const snap = () => fetch(`http://127.0.0.1:${s.address().port}/api/snapshot?only=ownAccord`).then((r) => r.json());
  const ok = await snap();
  assert.equal(ok.slices.ownAccord.hello.id, PLANNED.hello.id);
  // the plans folder becomes a file: every read of it fails
  await rm(plansDir, { recursive: true, force: true });
  await writeFile(plansDir, 'not a folder', 'utf8');
  _clearStanceCache();
  assert.equal(await ownAccordToday(new Date()), null);
  const bad = await snap();
  assert.equal(bad.slices.ownAccord, null, 'a fault is null, never a throw');
  await rm(plansDir, { force: true });
});

/* -------------------------------------------------------------- the hello log --- */

test('the hello log: a row per request with how long it took, and a row per landing', async () => {
  await writePlan(PLANNED);
  const post = await door();
  const r = await post('/greet', { gap: 'new-day' });
  await post('/brief-state/greeted', { helloId: r.helloId, at: new Date(Date.now() + 1500).toISOString() });
  const rows = await H.readHelloLog();
  const req = rows.find((x) => x.helloId === r.helloId && !x.landed);
  assert.equal(req.gap, 'new-day');
  assert.equal(req.how, 'planned');
  assert.ok(Number.isFinite(req.readyMs) && req.readyMs >= 0);
  assert.ok(req.at);
  const land = rows.find((x) => x.helloId === r.helloId && x.landed === true);
  assert.ok(land.landedMs >= 1500, 'from the request to the words on his screen');
  // a live hello's row is written when its words are ready
  await writePlan({ kind: 'ordinary' });
  const live = await (await door())('/greet', { gap: 'return' });
  await settle(live.jobId);
  await wait(50);
  const liveRow = (await H.readHelloLog()).find((x) => x.helloId === live.helloId);
  assert.equal(liveRow.how, 'live');
  assert.ok(liveRow.readyMs > 0);
});

test('the hello log keeps at most its last rows', async () => {
  const lines = Array.from({ length: H.MAX_ROWS + 5 }, (_, i) => JSON.stringify({ at: 'x', helloId: `r${i}` })).join('\n') + '\n';
  await mkdir(path.dirname(H.helloLogPath()), { recursive: true });
  await writeFile(H.helloLogPath(), lines, 'utf8');
  await H.appendHelloLog({ helloId: 'last' });
  const rows = await H.readHelloLog();
  assert.equal(rows.length, H.MAX_ROWS);
  assert.equal(rows.at(-1).helloId, 'last');
  assert.equal(rows[0].helloId, 'r6');
});

/* ------------------------------------------------------------ the measured cost --- */

test('gathering the facts is fast enough to do on the request', async () => {
  calendarOf([allDayICS('Day off')]);
  await gatherGreetingFacts(vault, { gap: 'new-day', deps: { dateFacts: noDates, readStance: ORDINARY_STANCE } });
  const times = [];
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    await gatherGreetingFacts(vault, { gap: 'new-day', deps: { dateFacts: noDates, readStance: ORDINARY_STANCE } });
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  console.log(`gatherGreetingFacts on a temp fixture: median ${times[2].toFixed(1)} ms, max ${times[4].toFixed(1)} ms`);
  assert.ok(times[2] < 500);
});

/* ------------------------------------- the brief says the day's hello (the Mac) --- */
test("the morning brief carries the day's planned hello while unsaid; delivered is its landing, once", async () => {
  const { plannedHelloFor, showHello, _setShownHello } = await import('../lib/morningShow.js');
  await writePlan(PLANNED);
  const offered = await plannedHelloFor(new Date());
  assert.equal(offered.id, `${PLANNED.hello.id}:first`);
  assert.equal(offered.text, PLANNED.hello.first);
  assert.equal(offered.kind, 'celebration');

  const post = await door();
  // a brief that did not carry the hello marks nothing said
  _setShownHello(null);
  assert.deepEqual((await post('/brief-state/delivered', { variant: 'morning' })).hellosSaid, []);
  assert.equal((await readLedger()).filter((x) => x.gesture === 'landed').length, 0);

  // a brief that carried it: delivered marks the first version said and writes the landing
  _setShownHello({ date: TODAY, id: offered.id, kind: offered.kind, evidence: offered.evidence });
  const st = await post('/brief-state/delivered', { variant: 'morning' });
  assert.deepEqual(st.hellosSaid, ['first']);
  assert.equal(st.briefedToday, true);
  const rows = (await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'hello');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ref, offered.id);
  assert.equal(rows[0].via, 'brief');
  assert.equal(showHello(TODAY), null);

  // said now: the brief is offered nothing, the doorman does not say the first version again
  assert.equal(await plannedHelloFor(new Date()), null);
  await post('/brief-state/delivered', { variant: 'morning' });
  assert.equal((await readLedger()).filter((x) => x.gesture === 'landed' && x.what === 'hello').length, 1);

  // the evening brief never lands a hello
  _setShownHello({ date: TODAY, id: offered.id, kind: offered.kind, evidence: [] });
  await rm(path.join(dataDir, 'brief-state.json'), { force: true });
  assert.deepEqual((await post('/brief-state/delivered', { variant: 'evening' })).hellosSaid, []);
  _setShownHello(null);
});

test('no plan, an ordinary plan, or a plan with no words: the brief is offered no hello', async () => {
  const { plannedHelloFor } = await import('../lib/morningShow.js');
  assert.equal(await plannedHelloFor(new Date()), null);
  await writePlan({ ...PLANNED, kind: 'ordinary', hello: null, ease: false, evidence: [] });
  assert.equal(await plannedHelloFor(new Date()), null);
  await writePlan({ ...PLANNED, hello: null });
  assert.equal(await plannedHelloFor(new Date()), null);
});

test("a return on a day whose first version is unsaid hears the first, not its 'again'", async () => {
  await writePlan(PLANNED);
  const post = await door();
  const r = await post('/greet', { gap: 'return' });
  assert.equal(r.how, 'planned');
  assert.equal(r.helloId, `${PLANNED.hello.id}:first`);
  assert.equal(r.text, PLANNED.hello.first);
  await post('/brief-state/greeted', { helloId: r.helloId });
  // the next return, from a fresh door (its own claim), hears the return version
  const again = await (await door())('/greet', { gap: 'return' });
  assert.equal(again.helloId, `${PLANNED.hello.id}:back`);
});
