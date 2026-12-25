// The calendar reader's real `allDay` flag (lib/calendar.js toEvent).
//
// Before it, "all day" was guessed from time === '00:00', so a timed event that
// really starts at midnight read as all day. Now a DATE-valued start is marked
// by the parser, and every event the reader returns says which it is.
//
// The calendar is a fake DAV client and the data dir is a temp dir set BEFORE
// any import, so nothing here reaches iCloud or his real data.
import { mkdtempSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-allday-'));
const dataDir = path.join(root, 'data');
mkdirSync(dataDir, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const cal = await import('../lib/calendar.js');

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const wrap = (lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT', 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

// a day well away from today so no other test's cache is involved
const DAY = new Date(2027, 5, 15);
const NEXT = new Date(2027, 5, 16);

function calendarOf(objects) {
  cal.invalidateCalendarCache();
  cal._setCalendarClientForTest({
    fetchCalendars: async () => [{ url: 'https://cal.test/home/', displayName: 'Home' }],
    fetchCalendarObjects: async () => objects.map((data, i) => ({ url: `https://cal.test/home/${i}.ics`, etag: '"1"', data })),
  });
}

test.after(async () => {
  cal._setCalendarClientForTest(null);
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

test('a DATE-valued entry is allDay: true', async () => {
  calendarOf([wrap(['UID:holiday@test', `DTSTART;VALUE=DATE:${ymd(DAY)}`, `DTEND;VALUE=DATE:${ymd(NEXT)}`, 'SUMMARY:Public holiday'])]);
  const events = await cal.fetchEventsForDay(DAY);
  assert.equal(events.length, 1);
  assert.equal(events[0].allDay, true);
  assert.equal(events[0].time, '00:00');
});

test('a timed event that starts exactly at local midnight is allDay: false', async () => {
  const start = new Date(2027, 5, 15, 0, 0, 0, 0);
  const ics = cal.buildEventICal({ uid: 'midnight@test', title: 'Midnight run', start, end: new Date(start.getTime() + 3600e3) });
  calendarOf([ics]);
  const events = await cal.fetchEventsForDay(DAY);
  assert.equal(events.length, 1);
  assert.equal(events[0].time, '00:00', 'it reads as midnight, like an all-day entry');
  assert.equal(events[0].allDay, false, 'but it is a timed event');
});

test('a yearly recurring all-day entry is allDay: true on its occurrence', async () => {
  const first = new Date(2025, 5, 15);
  const nextDay = new Date(2025, 5, 16);
  calendarOf([wrap(['UID:yearly@test', `DTSTART;VALUE=DATE:${ymd(first)}`, `DTEND;VALUE=DATE:${ymd(nextDay)}`, 'RRULE:FREQ=YEARLY', 'SUMMARY:Anniversary'])]);
  const events = await cal.fetchEventsForDay(DAY);
  assert.equal(events.length, 1);
  assert.equal(events[0].recurring, true);
  assert.equal(events[0].allDay, true);
});

test('an ordinary timed event is allDay: false', async () => {
  const start = new Date(2027, 5, 15, 9, 30, 0, 0);
  const ics = cal.buildEventICal({ uid: 'dentist@test', title: 'Dentist', start, end: new Date(start.getTime() + 3600e3) });
  calendarOf([ics]);
  const events = await cal.fetchEventsForDay(DAY);
  assert.equal(events.length, 1);
  assert.equal(events[0].time, '09:30');
  assert.equal(events[0].allDay, false);
});
