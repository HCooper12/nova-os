// DAY SENSE (lib/daySense.js), and the greeting that reads it.
//
// The failure these pin, 25 Dec 2026: "CHRISTMAS!!" was an all-day entry on
// his calendar and the hello never knew, because the greeting found occasions
// with a word list that had no "christmas" in it. Now the day's all-day
// entries reach the greeting as he wrote them and the model judges them.
//
// The calendar is a fake DAV client, CLAUDE_BIN is a stub that records the
// prompt it was sent, the data dir and the vault are temp dirs set BEFORE any
// import, and the greeting lane is pinned to the stub, so nothing here reaches
// iCloud, Claude, the model on this Mac or his real data.
import { mkdtempSync, writeFileSync, chmodSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-daysense-'));
const dataDir = path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_OLLAMA_NO_SPAWN = '1';
process.env.NOVA_VAULT_GRACE_MS = '0';
const vault = path.join(root, 'vault');
mkdirSync(path.join(vault, 'Wiki'), { recursive: true });

// every prompt the stub is sent, one JSON string per line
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
  say({ type: 'result', is_error: false, result: 'A hello.' });
});
`);
chmodSync(stubBin, 0o755);
process.env.CLAUDE_BIN = stubBin;

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const { isAllDay, allDayEntries, occasionFact, makeOccasionOffer, ALL_DAY_SHOWN } = await import('../lib/daySense.js');
const { leisureEventToday } = await import('../lib/morningShow.js');
const cal = await import('../lib/calendar.js');
const { voiceRouter } = await import('../routes/voice.js');
const { getMessageJob, _dropAllWarm } = await import('../lib/claudeCode.js');
const { setLanePref } = await import('../lib/modelPrefs.js');
const { getBriefState, todayISO } = await import('../lib/briefState.js');

/* ------------------------------------------------------------ the pure half --- */

const allDay = (label) => ({ label, time: '00:00' });

test('the word list that missed it: an all-day "CHRISTMAS!!" is not a leisure word, and is an all-day entry', () => {
  const day = [{ label: 'Pull B', time: '06:45' }, allDay('CHRISTMAS!!')];
  assert.equal(leisureEventToday(day), null, 'this is why the hello never knew');
  assert.deepEqual(allDayEntries(day), ['CHRISTMAS!!'], 'and this is what now carries it');
});

test('all-day entries: only entries with no clock time, each once, as he wrote them', () => {
  assert.equal(isAllDay({ time: '00:00' }), true);
  assert.equal(isAllDay({ time: '09:00' }), false);
  assert.equal(isAllDay(null), false);
  assert.deepEqual(allDayEntries(null), [], 'a calendar that could not be read is no entries, never a throw');
  assert.deepEqual(allDayEntries([{ label: 'Dentist', time: '09:00' }]), []);
  assert.deepEqual(
    allDayEntries([allDay('CHRISTMAS!!'), allDay('Christmas'), allDay('  christmas  ')]),
    ['CHRISTMAS!!'],
    'the same day on two calendars is one entry, and the first spelling is kept',
  );
  assert.deepEqual(allDayEntries([allDay('🎄'), allDay('🎂')]), ['🎄', '🎂'], 'an entry that is only a picture is still an entry');
  assert.deepEqual(allDayEntries([allDay(''), allDay('   ')]), [], 'an empty label is nothing to say');
  assert.deepEqual(allDayEntries([allDay('Say "cheese" day')]), ["Say 'cheese' day"], 'the fact quotes each label, so a label keeps no double quote of its own');
  assert.equal(allDayEntries([allDay('x'.repeat(300))])[0].length, 80, 'a label is capped, so one entry cannot swamp the prompt');
});

test('an entry the leisure line already names is not put to the greeting twice', () => {
  const dayOff = allDay('Day off');
  assert.deepEqual(allDayEntries([dayOff, allDay('Anniversary')], { skip: dayOff }), ['Anniversary']);
  assert.equal(occasionFact([dayOff], { skip: dayOff }), null);
});

test('the fact: null with nothing to say, his own words when there is, and an honest count past the cap', () => {
  assert.equal(occasionFact([]), null);
  assert.equal(occasionFact([{ label: 'Dentist', time: '09:00' }]), null);
  const one = occasionFact([allDay('CHRISTMAS!!')]);
  assert.equal(one.text, 'All-day entries on his calendar today, as he wrote them: "CHRISTMAS!!".');
  assert.deepEqual(one.labels, ['CHRISTMAS!!']);
  const many = occasionFact(['a', 'b', 'c', 'd', 'e', 'f'].map(allDay));
  assert.equal(many.labels.length, 6, 'every entry is kept for the record');
  assert.equal(ALL_DAY_SHOWN, 4);
  assert.match(many.text, /"a", "b", "c", "d", and 2 more not listed here\.$/, 'never a silent cut');
});

test('the fact also carries what the date itself is, and his entries read exactly as before', () => {
  const boxing = { id: 'holiday:au-vic:boxing-day', kind: 'public-holiday', label: 'Boxing Day', source: 'Victorian public holidays' };
  const eve = { id: 'marked:christmas-eve', kind: 'marked-day', label: 'Christmas Eve', source: 'widely marked days' };
  const day = occasionFact([], { dateFacts: [boxing] });
  assert.equal(day.text, 'What today is, from the calendar of dates: a public holiday in Victoria, "Boxing Day".');
  assert.deepEqual(day.labels, ['Boxing Day']);
  assert.equal(occasionFact([], { dateFacts: [eve] }).text, 'What today is, from the calendar of dates: widely marked, "Christmas Eve".');
  const both = occasionFact([allDay('Family lunch')], { dateFacts: [boxing] });
  assert.equal(both.text, 'What today is, from the calendar of dates: a public holiday in Victoria, "Boxing Day". All-day entries on his calendar today, as he wrote them: "Family lunch".');
  assert.deepEqual(both.labels, ['Boxing Day', 'Family lunch'], 'the date first, then his own words');
  assert.equal(occasionFact([allDay('CHRISTMAS!!')], { dateFacts: [] }).text, occasionFact([allDay('CHRISTMAS!!')]).text);
  assert.equal(occasionFact([], { dateFacts: [] }), null);
  assert.equal(occasionFact([], { dateFacts: [{ kind: 'public-holiday', label: '  ' }] }), null, 'a fact with no words is no fact');
});

test('the offer: a delivery takes the offer of its own greeting, once, and only on its own day', () => {
  const offer = makeOccasionOffer();
  assert.equal(offer.take('2026-12-25'), null, 'nothing was offered');
  offer.note('2026-12-25', ['CHRISTMAS!!']);
  assert.deepEqual(offer.take('2026-12-25'), { labels: ['CHRISTMAS!!'] });
  assert.equal(offer.take('2026-12-25'), null, 'taken once');
  offer.note('2026-12-25', ['CHRISTMAS!!']);
  assert.equal(offer.take('2026-12-26'), null, 'a hello that lands after midnight does not mark the new day');
  offer.note('2026-12-25', ['CHRISTMAS!!']);
  offer.clear();
  assert.equal(offer.take('2026-12-25'), null, 'the next greeting carried no entries');
});

test('isAllDay: the flag decides when the calendar reader set it', () => {
  assert.equal(isAllDay({ allDay: true, time: '00:00' }), true);
  assert.equal(isAllDay({ allDay: true, time: '09:00' }), true);
  assert.equal(isAllDay({ allDay: false, time: '00:00' }), false, 'a timed event that starts at midnight is timed');
  assert.equal(isAllDay({ allDay: false, time: '09:00' }), false);
});

test('isAllDay: an event built before the flag existed falls back to the 00:00 reading', () => {
  assert.equal(isAllDay({ time: '00:00' }), true);
  assert.equal(isAllDay({ time: '09:30' }), false);
  assert.equal(isAllDay(null), false);
});

/* ------------------------------------------------------- the greeting route --- */

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'entry';
// an entry with a date and no time, the way a calendar app writes "all day"
function allDayICS(title, day = new Date()) {
  const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT',
    `UID:${slug(title)}@test`, 'DTSTAMP:20260101T000000Z',
    `DTSTART;VALUE=DATE:${ymd(day)}`, `DTEND;VALUE=DATE:${ymd(next)}`,
    `SUMMARY:${title}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}
function timedICS(title, hour) {
  const start = new Date(); start.setHours(hour, 0, 0, 0);
  return cal.buildEventICal({ uid: `${slug(title)}@test`, title, start, end: new Date(start.getTime() + 3600e3) });
}
// his calendar for the test: these ICS objects, whatever range is asked for
function calendarOf(objects) {
  cal._setCalendarClientForTest({
    fetchCalendars: async () => [{ url: 'https://cal.test/home/', displayName: 'Home' }],
    fetchCalendarObjects: async () => objects.map((data, i) => ({ url: `https://cal.test/home/${i}.ics`, etag: '"1"', data })),
  });
}

const servers = [];
// a fresh router is a fresh arrival: its own greet claim, its own offer
// `dateFacts` is what the date itself is. It is empty unless a test says so,
// so this suite reads the same on a real public holiday as on any other day.
function door(dateFacts = []) {
  const app = express();
  app.use(express.json());
  app.use('/api', voiceRouter(vault, { dateFacts: async () => dateFacts }));
  return new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => {
      servers.push(s);
      resolve((p, body = {}) => fetch(`http://127.0.0.1:${s.address().port}/api${p}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }).then((r) => r.json()));
    });
  });
}
const prompts = () => (existsSync(promptLog) ? readFileSync(promptLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
// start a greeting and hand back the prompt the model was sent for it
async function greet(post, gap = 'new-day') {
  const before = prompts().length;
  const { jobId, standDown } = await post('/greet', { gap });
  assert.ok(jobId, `a greeting started (standDown: ${standDown})`);
  for (let i = 0; i < 400; i++) {
    const j = getMessageJob(jobId);
    if (j && j.status !== 'running') { assert.equal(j.status, 'ready', j.error); break; }
    await new Promise((r) => setTimeout(r, 25));
  }
  const sent = prompts();
  assert.equal(sent.length, before + 1, 'one prompt per greeting');
  return sent.at(-1);
}

const ENTRIES = /All-day entries on his calendar today, as he wrote them: /;
const RULE = /TODAY MAY BE AN OCCASION/;

test.before(async () => {
  // the stub answers every greeting: no test here may reach the model on this Mac
  await setLanePref('greeting', { provider: 'claude' });
});
test.beforeEach(async () => {
  await rm(path.join(dataDir, 'brief-state.json'), { force: true });
});
test.after(async () => {
  _dropAllWarm();
  cal._setCalendarClientForTest(null);
  for (const s of servers) { s.closeAllConnections?.(); await new Promise((r) => s.close(r)); }
  await new Promise((r) => setTimeout(r, 200)); // fire-and-forget writes (ledger, spoken log) land first
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

test('"CHRISTMAS!!" on his calendar reaches the greeting as he wrote it, and no word list decided it', async () => {
  calendarOf([allDayICS('CHRISTMAS!!'), timedICS('Dentist', 9)]);
  const prompt = await greet(await door());
  assert.match(prompt, /All-day entries on his calendar today, as he wrote them: "CHRISTMAS!!"\./);
  assert.match(prompt, RULE, 'and the model is asked to judge it');
  assert.doesNotMatch(prompt, /Dentist/, 'an entry with a time is not an all-day entry');
});

const BOXING = [{ id: 'holiday:au-vic:boxing-day', kind: 'public-holiday', label: 'Boxing Day', source: 'Victorian public holidays' }];
const DATES = /What today is, from the calendar of dates: a public holiday in Victoria, "Boxing Day"\./;

test('a public holiday with nothing on his calendar still reaches the greeting, and is stamped when it lands', async () => {
  calendarOf([timedICS('Dentist', 9)]);
  const post = await door(BOXING);
  const prompt = await greet(post);
  assert.match(prompt, DATES);
  assert.match(prompt, RULE, 'and the model is asked to judge it');
  assert.doesNotMatch(prompt, ENTRIES, 'he wrote nothing for the day, so nothing is put in his mouth');
  const state = await post('/brief-state/greeted');
  assert.deepEqual(state.occasion.labels, ['Boxing Day']);
});

test('a public holiday reaches the greeting on a morning his calendar cannot be read', async () => {
  cal._setCalendarClientForTest({
    fetchCalendars: async () => { throw new Error('iCloud refused'); },
    fetchCalendarObjects: async () => { throw new Error('iCloud refused'); },
  });
  cal.invalidateCalendarCache?.();
  const prompt = await greet(await door(BOXING));
  assert.match(prompt, DATES, 'the date cannot be refused');
  assert.match(prompt, RULE);
  assert.doesNotMatch(prompt, ENTRIES);
});

test('a day with no all-day entry gets the ordinary greeting: no entries, no occasion rule', async () => {
  calendarOf([timedICS('Dentist', 9)]);
  const prompt = await greet(await door());
  assert.doesNotMatch(prompt, ENTRIES);
  assert.doesNotMatch(prompt, RULE);
});

test('the day is offered until a hello that carried it has landed, then never again that day', async () => {
  calendarOf([allDayICS('CHRISTMAS!!')]);
  // a hello that never landed: he closed Nova before the words arrived
  assert.match(await greet(await door()), ENTRIES);
  assert.equal((await getBriefState()).occasion, null, 'starting a greeting marks nothing');
  // so the next arrival is offered the day again, and this one lands
  const second = await door();
  assert.match(await greet(second), ENTRIES);
  const landed = await second('/brief-state/greeted');
  assert.equal(landed.greet.date, todayISO());
  assert.deepEqual(landed.occasion, { date: todayISO(), labels: ['CHRISTMAS!!'] });
  // a return later the same day is an ordinary hello
  const back = await greet(await door(), 'return');
  assert.doesNotMatch(back, ENTRIES);
  assert.doesNotMatch(back, RULE);
});

test('a return is offered the day too, when no hello has carried it yet', async () => {
  calendarOf([allDayICS('CHRISTMAS!!')]);
  const prompt = await greet(await door(), 'return');
  assert.match(prompt, ENTRIES);
  assert.match(prompt, RULE);
  assert.match(prompt, /under 15 words/, 'and it is still a short hello');
});

test('a hello that carried no entries does not mark the day as said', async () => {
  calendarOf([]);
  const first = await door();
  await greet(first);
  assert.equal((await first('/brief-state/greeted')).occasion, null);
  // he adds the entry later; the next hello is offered it
  calendarOf([allDayICS('Anniversary')]);
  assert.match(await greet(await door(), 'return'), /as he wrote them: "Anniversary"\./);
});

test('a calendar that cannot be read leaves an ordinary greeting, never a broken one', async () => {
  cal._setCalendarClientForTest({
    fetchCalendars: async () => { throw new Error('iCloud is not answering'); },
    fetchCalendarObjects: async () => { throw new Error('iCloud is not answering'); },
  });
  const prompt = await greet(await door());
  assert.doesNotMatch(prompt, ENTRIES);
  assert.doesNotMatch(prompt, RULE);
});
