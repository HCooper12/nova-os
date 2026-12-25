// A multi-day all-day entry shows on every day it covers.
//
// Before this, only the entry's first day carried it: a three-day "Trip" was
// on Nova's calendar on the 14th and gone on the 15th and 16th. Now each
// covered day inside the asked range gets its own event.
//
// The calendar is a fake DAV client (it returns every object whatever range
// is asked, so it cannot prove that the real server returns an entry that
// began earlier; that rests on the CalDAV time-range rule). The data dir is a
// temp dir set BEFORE any import.
import { mkdtempSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = mkdtempSync(path.join(tmpdir(), 'nova-multiday-'));
const dataDir = path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const cal = await import('../lib/calendar.js');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const wrap = (lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT', 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
// the id an entry's first day had before the change
const oldId = (uid, startISO) => createHash('sha1').update(`${uid}|${startISO}`).digest('base64url').slice(0, 12);

const D = (day) => new Date(2027, 5, day); // June 2027
const tripICS = (uid = 'trip@test', title = 'Trip') => wrap([`UID:${uid}`, `DTSTART;VALUE=DATE:${ymd(D(14))}`, `DTEND;VALUE=DATE:${ymd(D(17))}`, `SUMMARY:${title}`]);

function calendarOf(...calendars) {
  cal.invalidateCalendarCache();
  cal._setCalendarClientForTest({
    fetchCalendars: async () => calendars.map((c, i) => ({ url: `https://cal.test/c${i}/`, displayName: c.name })),
    fetchCalendarObjects: async ({ calendar }) => {
      const c = calendars[Number(calendar.url.match(/c(\d)/)[1])];
      return c.objects.map((data, i) => ({ url: `${calendar.url}${i}.ics`, etag: '"1"', data }));
    },
  });
}
const one = (objects, name = 'Home') => calendarOf({ name, objects });

test.after(async () => {
  cal._setCalendarClientForTest(null);
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

test('a three-day entry is absent the day before, present on each of its days, absent the day after', async () => {
  one([tripICS()]);
  assert.deepEqual(await cal.fetchEventsForDay(D(13)), []);
  for (const [day, n] of [[14, 1], [15, 2], [16, 3]]) {
    const events = await cal.fetchEventsForDay(D(day));
    assert.equal(events.length, 1, `day ${day}`);
    const e = events[0];
    assert.equal(e.date, `2027-06-${pad(day)}`);
    assert.equal(e.time, '00:00');
    assert.equal(e.allDay, true);
    assert.equal(e.label, 'Trip');
    assert.equal(e.calendar, 'Home');
    assert.equal(e.spanStart, '2027-06-14');
    assert.equal(e.spanEnd, '2027-06-16', 'the last covered day, inclusive');
    assert.equal(e.spanDay, n);
    assert.equal(e.spanDays, 3);
  }
  assert.deepEqual(await cal.fetchEventsForDay(D(17)), [], 'DTEND is exclusive');
});

test('the first day keeps the id it always had, later days get their own stable ids', async () => {
  one([tripICS()]);
  const first = (await cal.fetchEventsForDay(D(14)))[0];
  assert.equal(first.id, oldId('trip@test', D(14).toISOString()));
  const second = (await cal.fetchEventsForDay(D(15)))[0];
  const third = (await cal.fetchEventsForDay(D(16)))[0];
  assert.equal(new Set([first.id, second.id, third.id]).size, 3);
  one([tripICS()]);
  assert.equal((await cal.fetchEventsForDay(D(15)))[0].id, second.id, 'stable across reads');
  assert.equal((await cal.fetchEventsForRange(7, D(13))).filter((e) => e.label === 'Trip')[1].id, second.id, 'and the same from a range');
});

test('a week range lists the entry three times, once per day, each with its own date', async () => {
  one([tripICS()]);
  const trips = (await cal.fetchEventsForRange(7, D(12))).filter((e) => e.label === 'Trip');
  assert.deepEqual(trips.map((e) => e.date), ['2027-06-14', '2027-06-15', '2027-06-16']);
  assert.deepEqual(trips.map((e) => e.spanDay), [1, 2, 3]);
});

test('a range that starts in the middle of the entry still lists the days it covers', async () => {
  one([tripICS()]);
  const trips = await cal.fetchEventsForRange(3, D(15));
  assert.deepEqual(trips.map((e) => [e.date, e.spanDay]), [['2027-06-15', 2], ['2027-06-16', 3]]);
});

test('a one-day all-day entry and a timed event carry no span fields at all', async () => {
  const oneDay = wrap(['UID:holiday@test', `DTSTART;VALUE=DATE:${ymd(D(15))}`, `DTEND;VALUE=DATE:${ymd(D(16))}`, 'SUMMARY:Holiday']);
  const noEnd = wrap(['UID:noend@test', `DTSTART;VALUE=DATE:${ymd(D(15))}`, 'SUMMARY:No end']);
  const start = new Date(2027, 5, 15, 9, 0);
  const timed = cal.buildEventICal({ uid: 'dentist@test', title: 'Dentist', start, end: new Date(start.getTime() + 3600e3) });
  one([oneDay, noEnd, timed]);
  const events = await cal.fetchEventsForDay(D(15));
  assert.equal(events.length, 3);
  for (const e of events) {
    for (const f of ['spanStart', 'spanEnd', 'spanDay', 'spanDays']) assert.ok(!(f in e), `${e.label} has no ${f}`);
  }
});

test('a timed event that crosses midnight is unchanged: one event, on its start day only', async () => {
  const start = new Date(2027, 5, 15, 22, 0);
  const night = cal.buildEventICal({ uid: 'night@test', title: 'Night shift', start, end: new Date(2027, 5, 16, 6, 0) });
  one([night]);
  const day1 = await cal.fetchEventsForDay(D(15));
  assert.equal(day1.length, 1);
  assert.equal(day1[0].time, '22:00');
  assert.equal(day1[0].allDay, false);
  assert.ok(!('spanDays' in day1[0]));
  assert.deepEqual(await cal.fetchEventsForDay(D(16)), []);
});

test('a write addressed to a later day id reaches the same entry, never another one', async () => {
  const other = wrap(['UID:other@test', `DTSTART;VALUE=DATE:${ymd(D(15))}`, `DTEND;VALUE=DATE:${ymd(D(16))}`, 'SUMMARY:Other']);
  one([tripICS(), other]);
  // the calendar command looks an event up with events.find((e) => e.id === op.id) over this list
  const raw = await cal.fetchEventsForRangeRaw(7, D(12));
  const trips = raw.filter((e) => e.label === 'Trip');
  assert.equal(trips.length, 3);
  const later = raw.find((e) => e.id === trips[2].id);
  assert.equal(later.label, 'Trip');
  assert.equal(later.objectUrl, trips[0].objectUrl);
  assert.equal(later.etag, trips[0].etag);
  assert.equal(later.raw, trips[0].raw);
  assert.equal(later.startISO, trips[0].startISO, 'the entry is addressed by its real start, not the day');
  assert.notEqual(later.objectUrl, raw.find((e) => e.label === 'Other').objectUrl);
  assert.equal(new Set(raw.map((e) => e.id)).size, raw.length, 'every id on the list is unique');
});

test('dedupe keeps each day of one entry, and still collapses the same entry seen through two calendars', async () => {
  calendarOf({ name: 'Home', objects: [tripICS('trip@a')] }, { name: 'Shared', objects: [tripICS('trip@b')] });
  const trips = await cal.fetchEventsForRange(7, D(12));
  assert.deepEqual(trips.map((e) => e.date), ['2027-06-14', '2027-06-15', '2027-06-16'], 'one per day, the twin collapsed on each');
  one([tripICS()]);
  assert.equal((await cal.fetchEventsForRange(7, D(12))).length, 3, 'days of one entry are not collapsed into one');
});

test('a yearly two-day all-day entry shows on both days, including from a range that starts on the second', async () => {
  const yearly = wrap(['UID:anniv@test', `DTSTART;VALUE=DATE:${ymd(new Date(2025, 5, 14))}`, `DTEND;VALUE=DATE:${ymd(new Date(2025, 5, 16))}`, 'RRULE:FREQ=YEARLY', 'SUMMARY:Reunion']);
  one([yearly]);
  const both = await cal.fetchEventsForRange(4, D(13));
  assert.deepEqual(both.map((e) => [e.date, e.spanDay, e.spanDays, e.recurring]), [['2027-06-14', 1, 2, true], ['2027-06-15', 2, 2, true]]);
  assert.equal(both[0].id, oldId('anniv@test', both[0].startISO));
  const second = await cal.fetchEventsForDay(D(15));
  assert.equal(second.length, 1);
  assert.equal(second[0].spanDay, 2);
  assert.equal(second[0].allDay, true);
  assert.deepEqual(await cal.fetchEventsForDay(D(16)), []);
  assert.deepEqual(await cal.fetchEventsForDay(D(13)), []);
});
