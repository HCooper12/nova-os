// ONE CALENDAR REFUSED IS NOT AN EMPTY DAY (26 Dec 2026).
//
// iCloud sometimes refuses a single calendar while the others answer. The
// read skips it and carries on, which is right for the screen, but a reader
// that judges the day must not take "one calendar refused" for "nothing is
// on". The read now remembers what it skipped, the day's reading says
// `calendar: 'partial'`, and the Noticing is told.
//
// The calendar is a fake DAV client. The data dir is a temp dir set BEFORE
// any import.
import { mkdtempSync, mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = mkdtempSync(path.join(tmpdir(), 'nova-calpartial-'));
const dataDir = path.join(root, 'data');
const vault = path.join(root, 'vault');
mkdirSync(dataDir, { recursive: true });
mkdirSync(vault, { recursive: true });
process.env.NOVA_DATA_DIR = dataDir;

import test from 'node:test';
import assert from 'node:assert/strict';

const cal = await import('../lib/calendar.js');
const { buildReading, clearReadingCache } = await import('../lib/daySense.js');
const { factsText } = await import('../lib/noticing.js');

const wrap = (lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//nova test//EN', 'BEGIN:VEVENT', 'DTSTAMP:20260101T000000Z', ...lines, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
const allDay = (uid, ymd, next, title) => wrap([`UID:${uid}`, `DTSTART;VALUE=DATE:${ymd}`, `DTEND;VALUE=DATE:${next}`, `SUMMARY:${title}`]);

// calendars: [{ name, objects, refuses }]
function calendarOf(...calendars) {
  cal.invalidateCalendarCache();
  clearReadingCache();
  cal._setCalendarClientForTest({
    fetchCalendars: async () => calendars.map((c, i) => ({ url: `https://cal.test/c${i}/`, displayName: c.name })),
    fetchCalendarObjects: async ({ calendar }) => {
      const c = calendars[Number(calendar.url.match(/c(\d)/)[1])];
      if (c.refuses) throw new Error('iCloud said no');
      return c.objects.map((data, i) => ({ url: `${calendar.url}${i}.ics`, etag: '"1"', data }));
    },
  });
}

test.after(async () => {
  cal._setCalendarClientForTest(null);
  await rm(root, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

const DAY = '2027-06-15'; // a plain Tuesday: no public holiday, no marked day
const from = new Date(2027, 5, 15, 12);

test('every calendar answered: nothing was skipped and the reading says ok', async () => {
  calendarOf({ name: 'Home', objects: [allDay('a@test', '20270615', '20270616', 'A day out')] }, { name: 'Work', objects: [] });
  const r = await buildReading(vault, DAY, { now: from });
  assert.equal(r.sources.calendar, 'ok');
  assert.equal('calendarSkipped' in r.sources, false);
  assert.deepEqual(cal.rangeReadHealth(22, from).skipped, []);
  assert.ok(r.signals.some((s) => s.label === 'A day out'));
});

test('one calendar refused: the rest is still read, and the reading says partial and names it', async () => {
  calendarOf({ name: 'Home', objects: [allDay('a@test', '20270615', '20270616', 'A day out')] }, { name: 'Family', refuses: true });
  const r = await buildReading(vault, DAY, { now: from });
  assert.ok(r.signals.some((s) => s.label === 'A day out'), 'what could be read is still there');
  assert.equal(r.sources.calendar, 'partial');
  assert.deepEqual(r.sources.calendarSkipped, ['Family']);
  assert.match(factsText(r), /Part of his calendar could not be read, so something of his may be missing here/);
});

test('it clears by itself once the calendar answers again', async () => {
  calendarOf({ name: 'Home', objects: [] }, { name: 'Family', refuses: true });
  assert.equal((await buildReading(vault, DAY, { now: from })).sources.calendar, 'partial');
  calendarOf({ name: 'Home', objects: [] }, { name: 'Family', objects: [allDay('b@test', '20270615', '20270616', 'A birthday')] });
  const r = await buildReading(vault, DAY, { now: from });
  assert.equal(r.sources.calendar, 'ok');
  assert.ok(r.signals.some((s) => s.label === 'A birthday'));
});

test('a range this process never read reports nothing skipped', () => {
  assert.deepEqual(cal.rangeReadHealth(3, new Date(2031, 0, 1)).skipped, []);
});
