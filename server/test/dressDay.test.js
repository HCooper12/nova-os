// The day's dress (mockup 151 v2): who decides the look, when it is worn, his
// switch, and taking it down. Every date is injected and every fixture
// invented; nothing reads a calendar or a model.
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = await mkdtemp(path.join(tmpdir(), 'nova-dress-'));
const dataDir = path.join(root, 'data');
process.env.NOVA_DATA_DIR = dataDir;
process.env.CLAUDE_BIN = path.join(root, 'no-claude-here');

import test from 'node:test';
import assert from 'node:assert/strict';

const S = await import('../lib/dressSpec.js');
const D = await import('../lib/dressDay.js');
const K = await import('../lib/keepsake.js');
const T = await import('../lib/ownTouches.js');
const { validatePlan, buildNoticingPrompt, runNoticing } = await import('../lib/noticing.js');
const { readLedger } = await import('../lib/ownAccordLedger.js');
const { ownAccordToday } = await import('../routes/snapshot.js');
const { _clearStanceCache } = await import('../lib/dayStance.js');

test.beforeEach(async () => { await rm(dataDir, { recursive: true, force: true }); _clearStanceCache(); });
test.after(async () => { await rm(root, { recursive: true, force: true }); });

const XMAS = { id: 'holiday:au-vic:christmas-day', kind: 'public-holiday', label: 'Christmas Day', source: 'Victorian public holidays' };
const NYD = { id: 'holiday:au-vic:new-years-day', kind: 'public-holiday', label: "New Year's Day", source: 'Victorian public holidays' };
const NYD_SUB = { id: 'holiday:au-vic:new-years-day-additional', kind: 'public-holiday', label: "New Year's Day (in place of Saturday)", source: 'Victorian public holidays' };
const AUS = { id: 'holiday:au-vic:australia-day', kind: 'public-holiday', label: 'Australia Day', source: 'Victorian public holidays' };
const ANZAC = { id: 'holiday:au-vic:anzac-day', kind: 'public-holiday', label: 'Anzac Day', source: 'Victorian public holidays', solemn: true };
const BDAY = { id: 'cal:allday:b1', kind: 'calendar-all-day', label: 'Birthday', source: 'his calendar' };
const BEST = { id: 'series:best:squat', kind: 'milestone', label: 'New best squat', source: 'his training log' };
const CUSTOM = { id: 'australia-day', occasion: 'Australia Day', lights: 'bunting', topper: 'sparkler-ring', garland: 'candle-lights', trim: 'silver-stars', backdrop: 'fireworks', palette: 'new-year', headline: 'silver-leaf', chime: 'midnight-bell', arrival: 'standard' };
const VAULT = path.join(root, 'vault');

const writePlan = async (plan) => {
  await mkdir(path.join(dataDir, 'own-accord', 'plans'), { recursive: true });
  await writeFile(path.join(dataDir, 'own-accord', 'plans', `${plan.date}.json`), JSON.stringify(plan));
};
const reading = (date, signals = []) => ({ date, builtAt: `${date}T00:00:00.000Z`, signals: signals.map((s) => ({ ...s, date })), recent: [], ahead: [], sources: { calendar: 'ok' } });

// ---- who decides the look ----------------------------------------------------

test('the prompt offers the kit by its own keys, read from kitSets.js', () => {
  const p = buildNoticingPrompt({ reading: reading('2027-01-26', [AUS]), ledger: null, talk: '' });
  for (const part of S.PART_NAMES) {
    for (const key of S.PARTS[part]) assert.ok(p.includes(`"${key}"`), `${part} ${key}`);
  }
  assert.match(p, /7\. look:/);
  assert.match(p, /"gold-leaf" with "christmas"/);
  assert.match(p, /Every part mixes with every other/);
  assert.match(p, /"look":\{"id"/);
});

test('lookForPlan: the floor dresses Christmas Day, his birthday and New Year\'s Day; nothing else by itself', () => {
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [XMAS] }).look.id, 'christmas');
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [XMAS] }).from, 'kit');
  assert.equal(S.lookForPlan({ kind: 'his-own-day', signals: [BDAY] }).look.id, 'birthday');
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [NYD] }).look.id, 'new-year');
  // the Monday that stands in for New Year's Day is not the day
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [NYD_SUB] }).look, null);
  // another celebration with nothing proposed: undressed
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [AUS] }).look, null);
  // a solemn day, a win, an ordinary day: never
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [ANZAC] }).look, null);
  assert.equal(S.lookForPlan({ kind: 'a-hard-day', signals: [ANZAC], proposed: CUSTOM }).look, null);
  assert.equal(S.lookForPlan({ kind: 'a-win', signals: [BEST], proposed: CUSTOM }).look, null);
  assert.equal(S.lookForPlan({ kind: 'ordinary', signals: [], proposed: CUSTOM }).look, null);
  // one solemn fact is enough, even beside Christmas
  assert.equal(S.lookForPlan({ kind: 'celebration', signals: [XMAS, { ...ANZAC, id: 'x', label: 'A remembrance' }] }).look, null);
  // an accepted proposal wins over the floor
  const p = S.lookForPlan({ kind: 'celebration', signals: [XMAS], proposed: { ...CUSTOM, id: 'xmas-quiet', occasion: 'Christmas' } });
  assert.equal(p.look.id, 'xmas-quiet');
  assert.equal(p.from, 'noticing');
});

test('validatePlan: a look is accepted only through the kit\'s door; a refused one is dropped with its reasons', () => {
  const raw = { kind: 'celebration', evidence: [AUS.id], ease: true, hello: { first: 'Australia Day, sir. A day off.', back: 'Still Australia Day, sir.' }, nod: null, why: 'x' };
  const ok = validatePlan({ ...raw, look: CUSTOM }, reading('2027-01-26', [AUS]));
  assert.equal(ok.plan.look.id, 'australia-day');
  assert.ok(Object.isFrozen(ok.plan.look));
  const bad = validatePlan({ ...raw, look: { ...CUSTOM, backdrop: 'snow' } }, reading('2027-01-26', [AUS]));
  assert.equal(bad.plan.look, null);
  assert.ok(bad.refused.some((r) => r.what === 'look' && /unknown backdrop "snow"/.test(r.reason)));
  const mixed = validatePlan({ ...raw, look: { ...CUSTOM, headline: 'gold-leaf' } }, reading('2027-01-26', [AUS]));
  assert.equal(mixed.plan.look.headline, 'gold-leaf', 'a leaf mixes with any palette (his call, 27 Dec 2026)');
  assert.notEqual(S.HEADLINE_PALETTE['gold-leaf'], CUSTOM.palette);
  const ordinary = validatePlan({ kind: 'ordinary', evidence: [], ease: false, hello: null, nod: null, look: CUSTOM, why: 'x' }, reading('2027-03-10'));
  assert.equal(ordinary.plan.look, null);
  assert.ok(ordinary.refused.some((r) => r.what === 'look' && /ordinary day is never dressed/.test(r.reason)));
  assert.equal(validatePlan(raw, reading('2027-01-26', [AUS])).plan.look, null, 'no look proposed is none');
});

test('runNoticing stores the look: the floor on Christmas Day, a refused proposal undressed elsewhere, Anzac Day never', async () => {
  const run = (date, signals, answer, now) => runNoticing(VAULT, date, { now, deps: { getReading: async () => reading(date, signals), runModel: async () => JSON.stringify(answer), talk: '' } });
  const xmas = await run('2027-12-25', [XMAS], { kind: 'celebration', evidence: [XMAS.id], ease: true, hello: { first: 'Merry Christmas! I have held my reminders for today.', back: 'Still Christmas, sir.' }, nod: null, look: null, why: 'x' }, new Date(2027, 11, 24, 20));
  assert.equal(xmas.look.id, 'christmas');
  assert.equal(xmas.lookFrom, 'kit');
  const rows = await readLedger({ now: new Date(2027, 11, 24, 21) });
  assert.ok(rows.some((r) => r.gesture === 'dress' && r.date === '2027-12-25' && r.what === 'christmas' && r.from === 'kit'));

  const aus = await run('2027-01-26', [AUS], { kind: 'celebration', evidence: [AUS.id], ease: true, hello: { first: 'Australia Day, sir. A day off.', back: 'Still a holiday, sir.' }, nod: null, look: { ...CUSTOM, lights: 'neon' }, why: 'x' }, new Date(2027, 0, 25, 20));
  assert.equal(aus.look, null);
  assert.ok((await readLedger({ now: new Date(2027, 0, 25, 21) })).some((r) => r.gesture === 'refused' && r.label === 'look' && r.date === '2027-01-26'));

  const anzac = await run('2027-04-25', [ANZAC], { kind: 'a-hard-day', evidence: [ANZAC.id], ease: true, hello: { first: 'Anzac Day, sir. A quiet day.', back: 'A quiet day, sir.' }, nod: null, look: CUSTOM, why: 'x' }, new Date(2027, 3, 24, 20));
  assert.equal(anzac.look, null);

  // the model is down on New Year's Day: the table eases it and the floor dresses it
  const ny = await runNoticing(VAULT, '2027-01-01', { now: new Date(2026, 11, 31, 20), deps: { getReading: async () => reading('2027-01-01', [NYD]), runModel: async () => { throw new Error('offline'); }, talk: '' } });
  assert.equal(ny.kind, 'celebration');
  assert.equal(ny.look.id, 'new-year');
});

// ---- when it is worn ---------------------------------------------------------

const DPLAN = (date, look = S.exampleLook('christmas'), over = {}) => ({ date, kind: 'celebration', evidence: [XMAS.id], facts: [XMAS], ease: true, hello: null, look, lookFrom: 'kit', ...over });

test('dressFor: its own day, the night after until 05:00, his switch, a take-down', () => {
  const plan = DPLAN('2027-12-25');
  const at = (h, m = 0, d = 25) => new Date(2027, 11, d, h, m);
  const on = D.dressFor({ now: at(9, 23), today: '2027-12-25', plan, yesterday: null });
  assert.equal(on.look.id, 'christmas');
  assert.equal(on.credit, 'Dressed for Christmas, by Nova');
  assert.equal(on.takenDown, false);
  assert.equal(on.date, '2027-12-25');
  // the tail: 04:59 the next morning it is still up, 05:00 it has come down
  assert.equal(D.dressFor({ now: at(4, 59, 26), today: '2027-12-26', plan: null, yesterday: plan }).date, '2027-12-25');
  assert.equal(D.dressFor({ now: at(5, 0, 26), today: '2027-12-26', plan: null, yesterday: plan }), null);
  assert.equal(D.dressFor({ now: at(9), today: '2027-12-25', plan, yesterday: null, enabled: false }), null);
  assert.equal(D.dressFor({ now: at(9), today: '2027-12-25', plan, yesterday: null, takenDown: ['2027-12-25'] }).takenDown, true);
  // a stored look is judged again on the way out
  assert.equal(D.dressFor({ now: at(9), today: '2027-12-25', plan: DPLAN('2027-12-25', { ...S.exampleLook('christmas'), backdrop: 'snow' }), yesterday: null }), null);
  assert.equal(D.dressFor({ now: at(9), today: '2027-12-25', plan: DPLAN('2027-12-25', undefined, { kind: 'a-win' }), yesterday: null }), null);
  assert.equal(D.dressFor({ now: at(9), today: '2027-12-25', plan: DPLAN('2027-12-25', undefined, { facts: [XMAS, ANZAC] }), yesterday: null }), null);
});

test('creditFor: the mockup\'s words for the three approved looks', () => {
  assert.equal(S.creditFor(S.exampleLook('christmas')), 'Dressed for Christmas, by Nova');
  assert.equal(S.creditFor(S.exampleLook('birthday')), 'For your birthday, by Nova');
  assert.equal(S.creditFor(S.exampleLook('new-year')), 'Dressed for New Year, by Nova');
  assert.equal(S.creditFor(CUSTOM), 'Dressed for Australia Day, by Nova');
});

// ---- the slice ---------------------------------------------------------------

const XPLAN = () => ({
  ...DPLAN('2027-12-25'),
  hello: { id: 'h:2027-12-25:1', first: 'Merry Christmas! I have held my reminders for today.', back: 'Still Christmas, sir.' },
  moment: K.planMoment({ kind: 'celebration', hello: { first: 'Merry Christmas! I have held my reminders for today.' } }, [XMAS]),
  countdown: null,
});

test('the slice carries the dress, and the day\'s card its credit with no label for an older client', async () => {
  await writePlan(XPLAN());
  const s = await ownAccordToday(new Date(2027, 11, 25, 9, 23));
  assert.equal(s.dress.look.id, 'christmas');
  assert.equal(s.dress.credit, 'Dressed for Christmas, by Nova');
  assert.equal(s.dress.takenDown, false);
  assert.deepEqual(s.keepsake.dress, { credit: 'Dressed for Christmas, by Nova', takenDown: false, date: '2027-12-25' });
  assert.equal('label' in s.keepsake.dress, false);
  // the evening before, tomorrow's look rides along for the phone to hold
  const eve = await ownAccordToday(new Date(2027, 11, 24, 21));
  assert.equal(eve.dress, null);
  assert.equal(eve.tomorrow.dress.look.id, 'christmas');
  // his switch off: no look is sent at all
  await T.setOwnTouches({ dress: false });
  const off = await ownAccordToday(new Date(2027, 11, 25, 9, 24));
  assert.equal(off.dress, null);
  assert.equal(off.keepsake.dress, null);
  await T.setOwnTouches({ dress: true });
  // an ordinary day and Anzac Day: nothing
  await writePlan({ date: '2027-04-25', kind: 'a-hard-day', evidence: [ANZAC.id], facts: [ANZAC], ease: true, hello: null, look: S.exampleLook('christmas') });
  assert.equal((await ownAccordToday(new Date(2027, 3, 25, 8, 15))).dress, null);
  assert.equal((await ownAccordToday(new Date(2027, 2, 10, 9))).dress, null);
});

test('his switches: default on, a partial patch, anything but true or false refused', async () => {
  assert.deepEqual(T.getOwnTouches(), { talk: true, dress: true, ease: true });
  assert.deepEqual(await T.setOwnTouches({ dress: false }), { talk: true, dress: false, ease: true });
  assert.deepEqual(T.getOwnTouches(), { talk: true, dress: false, ease: true });
  await assert.rejects(T.setOwnTouches({ dress: 'no' }), /true or false/);
  await assert.rejects(T.setOwnTouches({}), /send one of/);
});

test('a day is read through his switches: no word said, or no easing and no claim of it', async () => {
  const plan = { date: '2027-12-25', kind: 'celebration', ease: true, hello: { id: 'h:2027-12-25:1', first: 'Merry Christmas! I have held my reminders for today.', back: 'Still Christmas.' }, nod: null, moment: { size: 'takeover', line: 'Merry Christmas!', then: 'I have held my reminders for today.' }, look: { id: 'christmas' } };
  const whole = JSON.stringify(plan);
  assert.deepEqual(T.throughHisSwitches(plan, { talk: true, dress: true, ease: true }), plan);
  const quiet = T.throughHisSwitches(plan, { talk: false, dress: true, ease: true });
  assert.deepEqual([quiet.hello, quiet.moment, quiet.countdown], [null, null, null]);
  assert.equal(quiet.ease, true);
  assert.equal(quiet.look.id, 'christmas', 'the dress has its own switch');
  const pushing = T.throughHisSwitches(plan, { talk: true, dress: true, ease: false });
  assert.equal(pushing.ease, false);
  assert.equal(pushing.hello.first, 'Merry Christmas!', 'it does not say reminders are held when they are not');
  assert.equal(pushing.moment.then, null);
  assert.equal(JSON.stringify(plan), whole, 'the stored plan is never changed');
  assert.equal(T.throughHisSwitches(null), null);
});

test('his switches reach the app at once: the word, the arrival and the easing each stop, and come back', async () => {
  await writePlan(XPLAN());
  const now = new Date(2027, 11, 25, 9, 30);
  const on = await ownAccordToday(now);
  assert.ok(on.hello && on.stance.eased);
  await T.setOwnTouches({ talk: false });
  const quiet = await ownAccordToday(now);
  assert.deepEqual([quiet.hello, quiet.moment, quiet.keepsake], [null, null, null]);
  assert.ok(quiet.dress, 'the dress stays up');
  await T.setOwnTouches({ talk: true, ease: false });
  const push = await ownAccordToday(now);
  assert.equal(push.stance.eased, false);
  assert.ok(push.hello);
  await T.setOwnTouches({ ease: true });
  assert.equal((await ownAccordToday(now)).stance.eased, true);
});

// ---- take it down --------------------------------------------------------------

test('take it down: a filed record with its undo, a ledger row each way, twice is once, Undo puts it back', async () => {
  await writePlan(XPLAN());
  const now = new Date(2027, 11, 25, 9, 30);
  const { record, changed, dress } = await D.takeDown(now);
  assert.equal(changed, true);
  assert.equal(record.kind, 'own-accord');
  assert.equal(record.status, 'filed');
  assert.deepEqual(record.undoData, { kind: 'own-accord-take-down', date: '2027-12-25' });
  assert.equal(record.decision.title, 'Taken down. Noted for next time.');
  assert.equal(dress.takenDown, true);
  const again = await D.takeDown(now);
  assert.equal(again.changed, false, 'twice is once');
  assert.equal(again.record.id, record.id);
  const s = await ownAccordToday(now);
  assert.equal(s.dress.takenDown, true);
  assert.equal(s.keepsake.dress.takenDown, true);
  assert.equal(s.keepsake.takenOff, false, 'the card stays; its × still means the card');
  assert.deepEqual((await readLedger({ now })).filter((r) => r.gesture === 'taken-down').map((r) => [r.date, r.what, r.ref]), [['2027-12-25', 'christmas', record.id]]);
  const { undoFiling } = await import('../lib/inbox.js');
  assert.equal(await undoFiling(VAULT, record.undoData), 'put the decorations back up');
  assert.equal((await ownAccordToday(now)).dress.takenDown, false);
  assert.ok((await readLedger({ sinceDays: 800 })).some((r) => r.gesture === 'put-up' && r.date === '2027-12-25'));
  assert.equal(await undoFiling(VAULT, record.undoData), 'left the decorations as they were', 'undo twice is once');
});

test('take it down on a day with nothing up does nothing', async () => {
  const r = await D.takeDown(new Date(2027, 2, 10, 9));
  assert.deepEqual(r, { record: null, changed: false, dress: null });
});

test('said by voice: "take the decorations down" is the same take-down on the verb\'s own receipt, and its undo puts it back', async () => {
  const { parseCommand, runVerb, undoVerb } = await import('../lib/verbs.js');
  const { listRecords } = await import('../lib/inboxStore.js');
  const { todayISO } = await import('../lib/briefState.js');
  assert.deepEqual(parseCommand('take the decorations down'), { verb: 'dress.down', args: {} });
  assert.deepEqual(parseCommand('Take the decorations down.'), { verb: 'dress.down', args: {} });
  // nothing up: nothing to undo, no receipt
  const none = await runVerb(VAULT, 'take the decorations down', { verb: 'dress.down', args: {} });
  assert.equal(none.acted.undoable, false);
  assert.equal(none.acted.recordId, null);
  const today = todayISO(new Date());
  await writePlan(DPLAN(today));
  const r = await runVerb(VAULT, 'take the decorations down', { verb: 'dress.down', args: {} });
  assert.equal(r.acted.said, 'Taken down. Noted for next time.');
  assert.equal(r.acted.undoable, true);
  const records = await listRecords();
  assert.equal(records.filter((x) => x.kind === 'own-accord' && x.undoData?.date === today).length, 0, 'one receipt: the verb\'s');
  assert.equal((await D.dressNow()).takenDown, true);
  const again = await runVerb(VAULT, 'take the decorations down', { verb: 'dress.down', args: {} });
  assert.equal(again.acted.said, 'They are already down.');
  const rec = records.find((x) => x.id === r.acted.recordId);
  await undoVerb(VAULT, rec.undoData);
  assert.equal((await D.dressNow()).takenDown, false);
});
