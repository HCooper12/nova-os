// THE DAY READING (lib/daySense.js buildReading / getReading), its route, and
// the arrival record the greeting leaves. Data dir, vault and the model stub
// are temp, set BEFORE any import. The calendar is a fake DAV client.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-dayreading-'));
const dataDir = path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_OLLAMA_NO_SPAWN = '1';
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = path.join(root, 'vault');
mkdirSync(path.join(vault, 'Wiki/Health/Workouts'), { recursive: true });
mkdirSync(path.join(vault, 'Wiki/Journal'), { recursive: true });

const stubBin = path.join(root, 'claude');
writeFileSync(stubBin, `#!/usr/bin/env node
const rl = require('node:readline').createInterface({ input: process.stdin });
rl.on('line', (line) => { if (line.trim()) process.stdout.write(JSON.stringify({ type: 'result', is_error: false, result: 'A hello.' }) + '\\n'); });
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import matter from 'gray-matter';

const { buildReading, getReading, clearReadingCache, AHEAD_DAYS, RECENT_DAYS } = await import('../lib/daySense.js');
const cal = await import('../lib/calendar.js');
const { noteArrival, readPresence } = await import('../lib/presence.js');
const { daySenseRouter } = await import('../routes/daySense.js');
const { voiceRouter } = await import('../routes/voice.js');
const { getMessageJob, _dropAllWarm } = await import('../lib/claudeCode.js');
const { setLanePref } = await import('../lib/modelPrefs.js');
const { todayISO } = await import('../lib/briefState.js');

const DATE = '2027-01-01'; // New Year's Day
const AHEAD_HOLIDAY = '2027-01-26'; // Australia Day, 25 days away (see below)

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const at = (iso, h = 12) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, h, 0, 0); };
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'entry';
function allDayICS(title, iso, uid = slug(title)) {
  const day = at(iso);
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT',
    `UID:${uid}@test`, 'DTSTAMP:20260101T000000Z', `DTSTART;VALUE=DATE:${ymd(day)}`, `DTEND;VALUE=DATE:${ymd(next)}`,
    `SUMMARY:${title}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
const timedICS = (title, iso, hour) => cal.buildEventICal({ uid: `${slug(title)}@test`, title, start: at(iso, hour), end: at(iso, hour + 1) });
let reads = 0;
function calendarOf(objects) {
  reads = 0;
  cal._setCalendarClientForTest({
    fetchCalendars: async () => { reads++; return [{ url: 'https://cal.test/home/', displayName: 'Home' }]; },
    fetchCalendarObjects: async () => objects.map((data, i) => ({ url: `https://cal.test/home/${i}.ics`, etag: '"1"', data })),
  });
}
function calendarRefused() {
  reads = 0;
  cal._setCalendarClientForTest({
    fetchCalendars: async () => { reads++; throw new Error('iCloud refused'); },
    fetchCalendarObjects: async () => { throw new Error('iCloud refused'); },
  });
}

// vault: a first session two days before DATE, a first journal entry on DATE
writeFileSync(path.join(vault, 'Wiki/Health/Workouts/2026-12-30 Push.md'), matter.stringify('', {
  type: 'workout-session', id: 'a1', date: '2026-12-30', routineId: 'push', routineName: 'Push',
  exercises: [{ exerciseId: 'bench', name: 'Bench Press', sets: [{ weight: 60, reps: 8 }] }], finishedAt: '2026-12-30T08:00:00.000Z',
}));
writeFileSync(path.join(vault, 'Wiki/Journal/2027-01-01.md'), '---\nupdated: 2027-01-01\n---\n\n## 09:00 · personal\n\nWords.\n');

const presenceFile = path.join(dataDir, 'presence.json');
const resetPresence = () => rm(presenceFile, { recursive: true, force: true });

const servers = [];
test.before(async () => { await setLanePref('greeting', { provider: 'claude' }); });
test.beforeEach(async () => { clearReadingCache(); await resetPresence(); });
test.after(async () => {
  _dropAllWarm();
  cal._setCalendarClientForTest(null);
  for (const s of servers) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  await new Promise((r) => setTimeout(r, 200));
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

const ids = (list) => list.map((s) => s.id);

test('a reading: shape, order, ids, inDays, holidays on the date and ahead, labels cleaned and listed once', async () => {
  calendarOf([
    allDayICS('Say "hi" day', DATE, 'a'),
    allDayICS("SAY 'HI' DAY", DATE, 'b'),
    timedICS('Dentist', DATE, 9),
    allDayICS('Trip away', '2027-01-06'),
  ]);
  const r = await buildReading(vault, DATE, { now: new Date('2027-01-01T01:00:00Z') });
  assert.deepEqual(Object.keys(r).sort(), ['ahead', 'builtAt', 'date', 'recent', 'signals', 'sources']);
  assert.equal(r.builtAt, '2027-01-01T01:00:00.000Z');
  assert.deepEqual(r.sources, { dates: 'ok', calendar: 'ok', series: { sessions: 'ok', journal: 'ok', 'food-days': 'ok' }, presence: 'ok' });
  // order: public holiday, calendar entries, milestones
  assert.deepEqual(r.signals.map((s) => s.kind), ['public-holiday', 'calendar-all-day', 'milestone']);
  assert.equal(r.signals[0].date, DATE);
  const entry = r.signals[1];
  assert.equal(entry.label, "Say 'hi' day", 'double quotes become a single quote');
  assert.equal(entry.source, 'his calendar');
  assert.equal(entry.calendar, 'Home');
  assert.equal(entry.recurring, false);
  assert.match(entry.id, /^cal:allday:/);
  assert.equal(r.signals.filter((s) => s.kind === 'calendar-all-day').length, 1, 'the same label twice is listed once');
  assert.equal(r.signals[2].id, 'series:journal:first');
  assert.equal(new Set(ids(r.signals)).size, r.signals.length, 'ids are unique');
  assert.ok(!r.signals.some((s) => s.label === 'Dentist'), 'a timed event is ignored');
  // recent: the first session two days before keeps its own date
  assert.deepEqual(r.recent.map((s) => [s.id, s.date]), [['series:sessions:first', '2026-12-30']]);
  assert.ok(!ids(r.signals).includes('series:sessions:first'));
  // ahead: sorted, with inDays, calendar entry five days out
  const trip = r.ahead.find((s) => s.label === 'Trip away');
  assert.equal(trip.inDays, 5);
  assert.equal(trip.date, '2027-01-06');
  assert.ok(r.ahead.every((s) => s.inDays >= 1 && s.inDays <= AHEAD_DAYS));
  assert.ok(r.ahead.every((s) => ['public-holiday', 'marked-day', 'calendar-all-day'].includes(s.kind)));
  assert.deepEqual(r.ahead.map((s) => s.date), [...r.ahead.map((s) => s.date)].sort());
  assert.ok(!r.ahead.some((s) => s.kind === 'milestone' || s.kind === 'presence'), 'milestones cannot be known ahead');
});

test('a public holiday inside the 21 days ahead appears with its inDays', async () => {
  calendarOf([]);
  const r = await buildReading(vault, '2027-01-05', { now: new Date() }); // 21 days to 26 Jan
  const h = r.ahead.find((s) => s.kind === 'public-holiday' && s.date === AHEAD_HOLIDAY);
  assert.ok(h, 'Australia Day is ahead');
  assert.equal(h.inDays, 21);
  assert.equal(RECENT_DAYS, 3);
});

test('a calendar that cannot be read: unreadable, no calendar signals, the holiday still listed, nothing thrown', async () => {
  calendarRefused();
  const r = await buildReading(vault, DATE);
  assert.equal(r.sources.calendar, 'unreadable');
  assert.ok(!r.signals.some((s) => s.kind === 'calendar-all-day'));
  assert.ok(!r.ahead.some((s) => s.kind === 'calendar-all-day'));
  assert.ok(r.signals.some((s) => s.kind === 'public-holiday'));
  assert.equal(r.sources.series.sessions, 'ok');
});

test('a bad date throws a plain error', async () => {
  await assert.rejects(() => buildReading(vault, '2027-02-30'), /YYYY-MM-DD/);
  await assert.rejects(() => buildReading(vault, 'tomorrow'), /YYYY-MM-DD/);
});

test('a milestone dated the date is in signals, one two days before is only in recent', async () => {
  calendarOf([]);
  const r = await buildReading(vault, DATE);
  assert.ok(ids(r.signals).includes('series:journal:first'));
  assert.ok(!ids(r.recent).includes('series:journal:first'));
  const earlier = await buildReading(vault, '2026-12-31');
  assert.ok(ids(earlier.recent).includes('series:sessions:first'));
  assert.ok(!ids(earlier.signals).includes('series:sessions:first'));
});

test('presence: a back-after signal for the date is in signals, and an earlier one is in recent', async () => {
  calendarOf([]);
  await noteArrival(at('2026-12-20', 9));
  await noteArrival(at(DATE, 9));
  const r = await buildReading(vault, DATE);
  assert.ok(ids(r.signals).includes('presence:back-after:11'));
  assert.equal(r.signals.at(-1).kind, 'presence', 'presence comes last');
  const next = await buildReading(vault, '2027-01-03');
  assert.ok(next.recent.some((s) => s.id === 'presence:back-after:11' && s.date === DATE));
  assert.ok(!ids(next.signals).includes('presence:back-after:11'));
});

test('the cache: a second call reads nothing again, fresh does, an unreadable one expires after 30 s, a healthy one after 5 min', async () => {
  const T = new Date('2027-01-01T01:00:00Z');
  const plus = (ms) => new Date(T.getTime() + ms);
  calendarOf([]);
  const a = await getReading(vault, DATE, { now: T });
  assert.equal(reads, 1);
  cal.invalidateCalendarCache(); // so a rebuild would show as a client read
  const b = await getReading(vault, DATE, { now: plus(1000) });
  assert.equal(reads, 1, 'cached');
  assert.deepEqual(b, a);
  await getReading(vault, DATE, { now: plus(2000), fresh: true });
  assert.equal(reads, 2, 'fresh rebuilds');
  cal.invalidateCalendarCache();
  await getReading(vault, DATE, { now: plus(2000 + 5 * 60 * 1000 - 1) });
  assert.equal(reads, 2, 'still healthy just under 5 minutes');
  await getReading(vault, DATE, { now: plus(2000 + 5 * 60 * 1000) });
  assert.equal(reads, 3, 'expired at 5 minutes');

  clearReadingCache();
  calendarRefused();
  const bad = await getReading(vault, DATE, { now: T });
  assert.equal(bad.sources.calendar, 'unreadable');
  assert.equal(reads, 1);
  await getReading(vault, DATE, { now: plus(29_999) });
  assert.equal(reads, 1, 'cached for 29.999 s');
  await getReading(vault, DATE, { now: plus(30_000) });
  assert.equal(reads, 2, 'an unreadable reading expires at 30 s');
});

test('the cache keeps at most 40 readings', async () => {
  calendarOf([]);
  const T = new Date('2027-01-01T01:00:00Z');
  const day = (i) => new Date(Date.UTC(2027, 1, i)).toISOString().slice(0, 10);
  for (let i = 1; i <= 45; i++) await getReading(vault, day(i), { now: T });
  reads = 0;
  cal.invalidateCalendarCache();
  await getReading(vault, '2027-02-01', { now: T }); // the oldest was evicted
  assert.equal(reads, 1);
});

/* --------------------------------------------------------------- the route --- */

function serve(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => { servers.push(s); resolve(`http://127.0.0.1:${s.address().port}/api`); });
  });
}
async function daySenseServer() {
  const app = express();
  app.use('/api', daySenseRouter(vault));
  return serve(app);
}

test('the route: default date is today, an explicit date, fresh=1 rebuilds, a malformed date is 400', async () => {
  calendarOf([]);
  const base = await daySenseServer();
  const get = async (q) => { const r = await fetch(`${base}/day-sense${q}`); return { status: r.status, body: await r.json() }; };
  const today = await get('');
  assert.equal(today.status, 200);
  assert.equal(today.body.date, todayISO());
  const given = await get(`?date=${DATE}`);
  assert.equal(given.body.date, DATE);
  assert.equal(given.body.signals[0].kind, 'public-holiday');
  const readsBefore = reads;
  cal.invalidateCalendarCache();
  await get(`?date=${DATE}`);
  assert.equal(reads, readsBefore, 'second call is cached');
  await get(`?date=${DATE}&fresh=1`);
  assert.equal(reads, readsBefore + 1, 'fresh=1 reads again');
  for (const bad of ['?date=tomorrow', '?date=2027-13-01', '?date=2027-02-30']) {
    const r = await get(bad);
    assert.equal(r.status, 400, bad);
    assert.match(r.body.error, /YYYY-MM-DD/);
  }
});

/* ---------------------------------------------------- arrivals via /greet --- */

async function greetDoor() {
  const app = express();
  app.use(express.json());
  app.use('/api', voiceRouter(vault, { dateFacts: async () => [] }));
  const base = await serve(app);
  return async () => {
    const r = await fetch(`${base}/greet`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"gap":"new-day"}' });
    return r.json();
  };
}
const settle = () => new Promise((r) => setTimeout(r, 150));

test('/greet records an arrival: count 1, then 2', async () => {
  calendarOf([]);
  const first = await (await greetDoor())();
  assert.ok(first.jobId);
  await settle();
  assert.equal((await readPresence()).days[todayISO()].count, 1);
  const second = await (await greetDoor())();
  assert.ok(second.jobId);
  await settle();
  assert.equal((await readPresence()).days[todayISO()].count, 2);
  for (const j of [first.jobId, second.jobId]) for (let i = 0; i < 100 && getMessageJob(j)?.status === 'running'; i++) await new Promise((r) => setTimeout(r, 25));
});

test('a failing arrival record does not change the greeting', async () => {
  calendarOf([]);
  // presence.json is a directory, so reading falls back to empty and the write is refused
  mkdirSync(presenceFile, { recursive: true });
  const body = await (await greetDoor())();
  assert.ok(body.jobId, 'the greeting still starts');
  await settle();
  assert.equal(body.error, undefined);
  await rm(presenceFile, { recursive: true, force: true });
  for (let i = 0; i < 100 && getMessageJob(body.jobId)?.status === 'running'; i++) await new Promise((r) => setTimeout(r, 25));
});
