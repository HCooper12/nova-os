// What the calendar alone says about a date, for Victoria, Australia.
// Pure and dependency free: no I/O, no clock. Dates are local calendar
// dates as 'YYYY-MM-DD' strings. Arithmetic runs in UTC on those strings,
// so no time zone can move a day.
//
// This module never decides whether a day matters to anyone. It only
// reports facts. A model judges relevance later.

export const REGION = 'au-vic';

const HOLIDAY_SOURCE = 'Victorian public holidays';
const MARKED_SOURCE = 'widely marked days';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Friday before the AFL Grand Final. Proclaimed each year, so it cannot be
// computed. Only years whose date is known for certain are listed. For any
// other year nothing is emitted. Never add a guessed date here.
// The Victorian Government announces it each year (Business Victoria,
// "Victorian public holidays and daylight saving"). That page could not be
// opened when this table was written on 26 Dec 2026, so these five dates were
// entered from general knowledge and are past already. Add a year only from
// the announcement itself.
//
// The weekend rules below were checked against the date-holidays package for
// 2026 to 2030 (test/publicHolidays.test.js) and not against the Act's text.
const GRAND_FINAL_FRIDAY = {
  2022: '2022-09-23',
  2023: '2023-09-29',
  2024: '2024-09-27',
  2025: '2025-09-26',
  2026: '2026-09-25',
};

function pad(n) {
  return String(n).padStart(2, '0');
}

function iso(year, month, day) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function toUTC(dateISO) {
  const [y, m, d] = dateISO.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUTC(ms) {
  const d = new Date(ms);
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

function addDays(dateISO, n) {
  return fromUTC(toUTC(dateISO) + n * 86400000);
}

function weekday(dateISO) {
  return new Date(toUTC(dateISO)).getUTCDay(); // 0 = Sunday
}

// nth (1-based) given weekday of a month, e.g. second Monday of March.
function nthWeekday(year, month, dow, n) {
  const firstDow = weekday(iso(year, month, 1));
  const day = 1 + ((dow - firstDow + 7) % 7) + (n - 1) * 7;
  return iso(year, month, day);
}

export function easterSunday(year) {
  // Anonymous Gregorian algorithm (Meeus/Jones/Butcher).
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

// `solemn` is a fact about the day itself (a day of remembrance or mourning),
// carried so a fallback that has no model to ask never calls it a celebration.
function holiday(slug, label, date, { solemn = false } = {}) {
  const sig = { id: `holiday:${REGION}:${slug}`, kind: 'public-holiday', label, source: HOLIDAY_SOURCE, date };
  if (solemn) sig.solemn = true;
  return sig;
}

function marked(slug, label, date) {
  return { id: `marked:${slug}`, kind: 'marked-day', label, source: MARKED_SOURCE, date };
}

function bySignalDate(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// The Monday (or Tuesday) that stands in for a weekend day.
function inPlaceLabel(name, target, original) {
  return `${name} holiday (${DAY_NAMES[weekday(target)]} in place of ${DAY_NAMES[weekday(original)]})`;
}

export function publicHolidaysInYear(year) {
  const out = [];
  const easter = easterSunday(year);

  // New Year's Day: the day stays a holiday. On a weekend, the next Monday
  // is an additional holiday.
  const ny = iso(year, 1, 1);
  out.push(holiday('new-years-day', "New Year's Day", ny));
  if (weekday(ny) === 6 || weekday(ny) === 0) {
    const mon = addDays(ny, weekday(ny) === 6 ? 2 : 1);
    out.push(holiday('new-years-day-additional', inPlaceLabel("New Year's Day", mon, ny), mon));
  }

  // Australia Day: on a weekend the holiday moves to the next Monday. The
  // weekend day itself is reported by markedDaysInYear.
  const ad = iso(year, 1, 26);
  if (weekday(ad) === 6 || weekday(ad) === 0) {
    const mon = addDays(ad, weekday(ad) === 6 ? 2 : 1);
    out.push(holiday('australia-day-substitute', inPlaceLabel('Australia Day', mon, ad), mon));
  } else {
    out.push(holiday('australia-day', 'Australia Day', ad));
  }

  out.push(holiday('labour-day', 'Labour Day', nthWeekday(year, 3, 1, 2)));
  out.push(holiday('good-friday', 'Good Friday', addDays(easter, -2), { solemn: true }));
  out.push(holiday('easter-saturday', 'Easter Saturday', addDays(easter, -1)));
  out.push(holiday('easter-sunday', 'Easter Sunday', easter));
  out.push(holiday('easter-monday', 'Easter Monday', addDays(easter, 1)));
  // Anzac Day: no extra day when it falls on a weekend.
  out.push(holiday('anzac-day', 'Anzac Day', iso(year, 4, 25), { solemn: true }));
  out.push(holiday('kings-birthday', "King's Birthday", nthWeekday(year, 6, 1, 2)));
  if (GRAND_FINAL_FRIDAY[year]) {
    out.push(holiday('afl-grand-final-friday', 'Friday before the AFL Grand Final', GRAND_FINAL_FRIDAY[year]));
  }
  out.push(holiday('melbourne-cup-day', 'Melbourne Cup Day', nthWeekday(year, 11, 2, 1)));

  // Christmas and Boxing Day: both days stay holidays. Whichever lands on a
  // weekend gets an additional weekday holiday.
  const xmas = iso(year, 12, 25);
  const boxing = iso(year, 12, 26);
  out.push(holiday('christmas-day', 'Christmas Day', xmas));
  out.push(holiday('boxing-day', 'Boxing Day', boxing));
  const xd = weekday(xmas);
  if (xd === 6) {
    // Christmas Saturday, Boxing Day Sunday.
    const m27 = addDays(xmas, 2);
    const t28 = addDays(xmas, 3);
    out.push(holiday('christmas-day-additional', inPlaceLabel('Christmas Day', m27, xmas), m27));
    out.push(holiday('boxing-day-additional', inPlaceLabel('Boxing Day', t28, boxing), t28));
  } else if (xd === 0) {
    // Christmas Sunday, Boxing Day Monday.
    const t27 = addDays(xmas, 2);
    out.push(holiday('christmas-day-additional', inPlaceLabel('Christmas Day', t27, xmas), t27));
  } else if (xd === 5) {
    // Christmas Friday, Boxing Day Saturday.
    const m28 = addDays(xmas, 3);
    out.push(holiday('boxing-day-additional', inPlaceLabel('Boxing Day', m28, boxing), m28));
  }

  return out.sort(bySignalDate);
}

export function markedDaysInYear(year) {
  const out = [
    marked('christmas-eve', 'Christmas Eve', iso(year, 12, 24)),
    marked('new-years-eve', "New Year's Eve", iso(year, 12, 31)),
    marked('mothers-day', "Mother's Day", nthWeekday(year, 5, 0, 2)),
    marked('fathers-day', "Father's Day", nthWeekday(year, 9, 0, 1)),
    marked('first-day-of-autumn', 'First day of autumn', iso(year, 3, 1)),
    marked('first-day-of-winter', 'First day of winter', iso(year, 6, 1)),
    marked('first-day-of-spring', 'First day of spring', iso(year, 9, 1)),
    marked('first-day-of-summer', 'First day of summer', iso(year, 12, 1)),
    marked('daylight-saving-ends', 'Daylight saving ends (clocks go back an hour)', nthWeekday(year, 4, 0, 1)),
    marked('daylight-saving-begins', 'Daylight saving begins (clocks go forward an hour)', nthWeekday(year, 10, 0, 1)),
  ];
  // Australia Day on a weekend is not the legal holiday that year (the
  // following Monday is), but the day itself is still recognised.
  const ad = iso(year, 1, 26);
  if (weekday(ad) === 6 || weekday(ad) === 0) out.push(marked('australia-day', 'Australia Day', ad));
  return out.sort(bySignalDate);
}

// Both kinds for one date. Public holidays come first.
export function dateSignals(dateISO) {
  const year = Number(String(dateISO).slice(0, 4));
  if (!Number.isInteger(year)) return [];
  return [
    ...publicHolidaysInYear(year).filter((s) => s.date === dateISO),
    ...markedDaysInYear(year).filter((s) => s.date === dateISO),
  ];
}
