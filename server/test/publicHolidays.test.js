import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Holidays from 'date-holidays';
import {
  REGION,
  publicHolidaysInYear,
  markedDaysInYear,
  dateSignals,
  easterSunday,
} from '../lib/publicHolidays.js';

const ids = (signals) => signals.map((s) => s.id);
const dates = (signals) => signals.map((s) => s.date);
const holidayOn = (year, date) => publicHolidaysInYear(year).filter((s) => s.date === date);

// ---------- Cross-check against date-holidays (dev only) ----------

// Where our module and date-holidays disagree, our module stands. Each
// entry says what each side reports and why ours is right.
//
// AFL Grand Final Friday, 2027 to 2030. date-holidays works out a Friday
// by rule (the Friday before the last Saturday of September). The real
// date is proclaimed by the Victorian Government once the AFL fixture is
// set, and it moves: it was 23 October in 2020 and 2 October in 2015.
// Sources for 2027 even disagree with that rule (some give 1 October).
// Our module only emits years whose date is known for certain (2026 is in
// its table and matches), so for 2027 to 2030 it emits nothing.
const EXCEPTIONS = {
  2027: { onlyTheirs: ['2027-09-24'], onlyOurs: [] },
  2028: { onlyTheirs: ['2028-09-29'], onlyOurs: [] },
  2029: { onlyTheirs: ['2029-09-28'], onlyOurs: [] },
  2030: { onlyTheirs: ['2030-09-27'], onlyOurs: [] },
};

for (const year of [2026, 2027, 2028, 2029, 2030]) {
  test(`public holidays ${year} match date-holidays except the named exceptions`, () => {
    const hd = new Holidays('AU', 'VIC');
    const theirs = new Set(
      hd.getHolidays(year).filter((h) => h.type === 'public').map((h) => h.date.slice(0, 10)),
    );
    const ours = new Set(dates(publicHolidaysInYear(year)));
    const onlyTheirs = [...theirs].filter((d) => !ours.has(d)).sort();
    const onlyOurs = [...ours].filter((d) => !theirs.has(d)).sort();
    const expected = EXCEPTIONS[year] || { onlyTheirs: [], onlyOurs: [] };
    assert.deepEqual({ onlyTheirs, onlyOurs }, expected);
  });
}

// ---------- Easter ----------

test('Easter Sunday 2026 to 2030', () => {
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(easterSunday(2028), '2028-04-16');
  assert.equal(easterSunday(2029), '2029-04-01');
  assert.equal(easterSunday(2030), '2030-04-21');
});

test('Easter period 2026 is Good Friday to Easter Monday', () => {
  const got = Object.fromEntries(
    publicHolidaysInYear(2026)
      .filter((s) => s.id.includes('easter') || s.id.includes('good-friday'))
      .map((s) => [s.id, s.date]),
  );
  assert.deepEqual(got, {
    [`holiday:${REGION}:good-friday`]: '2026-04-03',
    [`holiday:${REGION}:easter-saturday`]: '2026-04-04',
    [`holiday:${REGION}:easter-sunday`]: '2026-04-05',
    [`holiday:${REGION}:easter-monday`]: '2026-04-06',
  });
});

// ---------- Christmas 2026 (Friday 25, Saturday 26) ----------

test('Christmas 2026: Fri 25, Sat 26 and Mon 28 are public holidays; Sun 27 and Tue 29 are not', () => {
  assert.deepEqual(ids(dateSignals('2026-12-25')), [`holiday:${REGION}:christmas-day`]);
  assert.deepEqual(ids(dateSignals('2026-12-26')), [`holiday:${REGION}:boxing-day`]);
  assert.deepEqual(ids(dateSignals('2026-12-27')), []);
  const mon = dateSignals('2026-12-28');
  assert.deepEqual(ids(mon), [`holiday:${REGION}:boxing-day-additional`]);
  assert.equal(mon[0].kind, 'public-holiday');
  assert.equal(mon[0].label, 'Boxing Day holiday (Monday in place of Saturday)');
  assert.deepEqual(dateSignals('2026-12-29'), []);
  // The whole fortnight, by hand.
  assert.deepEqual(
    publicHolidaysInYear(2026).filter((s) => s.date >= '2026-12-24').map((s) => s.date),
    ['2026-12-25', '2026-12-26', '2026-12-28'],
  );
  assert.deepEqual(ids(dateSignals('2026-12-24')), ['marked:christmas-eve']);
  assert.deepEqual(ids(dateSignals('2026-12-31')), ['marked:new-years-eve']);
  assert.deepEqual(dateSignals('2027-01-02'), []);
});

// ---------- 2027 New Year and Australia Day ----------

test('2027 New Year (Friday) and Australia Day (Tuesday) have no extra days', () => {
  assert.deepEqual(ids(dateSignals('2027-01-01')), [`holiday:${REGION}:new-years-day`]);
  assert.deepEqual(dateSignals('2027-01-04'), []);
  assert.deepEqual(ids(dateSignals('2027-01-26')), [`holiday:${REGION}:australia-day`]);
  assert.deepEqual(dateSignals('2027-01-25'), []);
});

// ---------- Weekend rules ----------

test('Christmas on a Saturday (2027): both days stay, Mon 27 and Tue 28 are added', () => {
  const got = publicHolidaysInYear(2027).filter((s) => s.date >= '2027-12-24');
  assert.deepEqual(got.map((s) => [s.date, s.id.split(':')[2]]), [
    ['2027-12-25', 'christmas-day'],
    ['2027-12-26', 'boxing-day'],
    ['2027-12-27', 'christmas-day-additional'],
    ['2027-12-28', 'boxing-day-additional'],
  ]);
  assert.equal(holidayOn(2027, '2027-12-27')[0].label, 'Christmas Day holiday (Monday in place of Saturday)');
  assert.equal(holidayOn(2027, '2027-12-28')[0].label, 'Boxing Day holiday (Tuesday in place of Sunday)');
});

test('Christmas on a Sunday (2022): Boxing Day is Monday, Christmas Day is added on Tuesday', () => {
  const got = publicHolidaysInYear(2022).filter((s) => s.date >= '2022-12-24');
  assert.deepEqual(got.map((s) => [s.date, s.id.split(':')[2]]), [
    ['2022-12-25', 'christmas-day'],
    ['2022-12-26', 'boxing-day'],
    ['2022-12-27', 'christmas-day-additional'],
  ]);
  assert.equal(holidayOn(2022, '2022-12-27')[0].label, 'Christmas Day holiday (Tuesday in place of Sunday)');
});

test('Anzac Day on a weekend gets no extra day (2026 Saturday, 2027 Sunday)', () => {
  assert.deepEqual(dates(publicHolidaysInYear(2026).filter((s) => s.id.endsWith('anzac-day'))), ['2026-04-25']);
  assert.deepEqual(dates(publicHolidaysInYear(2027).filter((s) => s.id.endsWith('anzac-day'))), ['2027-04-25']);
  assert.deepEqual(dateSignals('2026-04-27'), []);
  assert.deepEqual(dateSignals('2027-04-26'), []);
});

test('New Year on a weekend (2028 Saturday): the day stays and Monday is added', () => {
  assert.deepEqual(ids(dateSignals('2028-01-01')), [`holiday:${REGION}:new-years-day`]);
  const mon = dateSignals('2028-01-03');
  assert.deepEqual(ids(mon), [`holiday:${REGION}:new-years-day-additional`]);
  assert.equal(mon[0].label, "New Year's Day holiday (Monday in place of Saturday)");
});

test('Australia Day on a weekend (2030 Saturday): the day is marked, Monday is the holiday', () => {
  const sat = dateSignals('2030-01-26');
  assert.deepEqual(ids(sat), ['marked:australia-day']);
  assert.equal(sat[0].kind, 'marked-day');
  const mon = dateSignals('2030-01-28');
  assert.deepEqual(ids(mon), [`holiday:${REGION}:australia-day-substitute`]);
  assert.equal(mon[0].kind, 'public-holiday');
});

// ---------- AFL Grand Final Friday ----------

test('Grand Final Friday is emitted only for years with a known date', () => {
  assert.deepEqual(dates(publicHolidaysInYear(2026).filter((s) => s.id.endsWith('afl-grand-final-friday'))), ['2026-09-25']);
  for (const y of [2027, 2028, 2029, 2030, 2040]) {
    assert.equal(publicHolidaysInYear(y).some((s) => s.id.endsWith('afl-grand-final-friday')), false);
  }
});

// ---------- Marked days ----------

const markedOn = (year, slug) => markedDaysInYear(year).find((s) => s.id === `marked:${slug}`)?.date;

test("Mother's Day and Father's Day", () => {
  assert.equal(markedOn(2026, 'mothers-day'), '2026-05-10');
  assert.equal(markedOn(2027, 'mothers-day'), '2027-05-09');
  assert.equal(markedOn(2026, 'fathers-day'), '2026-09-06');
  assert.equal(markedOn(2027, 'fathers-day'), '2027-09-05');
});

test('first day of each season, Australian style', () => {
  assert.equal(markedOn(2027, 'first-day-of-autumn'), '2027-03-01');
  assert.equal(markedOn(2027, 'first-day-of-winter'), '2027-06-01');
  assert.equal(markedOn(2027, 'first-day-of-spring'), '2027-09-01');
  assert.equal(markedOn(2027, 'first-day-of-summer'), '2027-12-01');
});

test('daylight saving changes in 2027', () => {
  const ends = dateSignals('2027-04-04');
  assert.deepEqual(ids(ends), ['marked:daylight-saving-ends']);
  assert.equal(ends[0].label, 'Daylight saving ends (clocks go back an hour)');
  const begins = dateSignals('2027-10-03');
  assert.deepEqual(ids(begins), ['marked:daylight-saving-begins']);
  assert.equal(begins[0].label, 'Daylight saving begins (clocks go forward an hour)');
});

test('the marked list is exactly ten days in an ordinary year', () => {
  assert.equal(markedDaysInYear(2027).length, 10);
});

// ---------- Shape ----------

test('every signal has all five fields with the right source', () => {
  for (const year of [2026, 2027, 2028, 2030]) {
    for (const s of publicHolidaysInYear(year)) {
      // the two solemn days carry one more field, and only they do
      assert.deepEqual(Object.keys(s).filter((k) => k !== 'solemn').sort(), ['date', 'id', 'kind', 'label', 'source']);
      assert.equal(s.kind, 'public-holiday');
      assert.equal(s.source, 'Victorian public holidays');
      assert.match(s.id, /^holiday:au-vic:[a-z]+(-[a-z]+)*$/);
      assert.match(s.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(s.label.length > 0);
    }
    for (const s of markedDaysInYear(year)) {
      assert.deepEqual(Object.keys(s).sort(), ['date', 'id', 'kind', 'label', 'source']);
      assert.equal(s.kind, 'marked-day');
      assert.equal(s.source, 'widely marked days');
      assert.match(s.id, /^marked:[a-z]+(-[a-z]+)*$/);
    }
  }
});

test('lists are sorted by date', () => {
  for (const list of [publicHolidaysInYear(2027), markedDaysInYear(2027)]) {
    assert.deepEqual(dates(list), [...dates(list)].sort());
  }
});

test('ids are unique within a date and public holidays come first', () => {
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= 31; d++) {
      const date = `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const sigs = dateSignals(date);
      assert.equal(new Set(ids(sigs)).size, sigs.length);
      const firstMarked = sigs.findIndex((s) => s.kind === 'marked-day');
      if (firstMarked !== -1) assert.ok(sigs.slice(firstMarked).every((s) => s.kind === 'marked-day'));
    }
  }
});

test('Easter Sunday and a marked day can share a date without clashing (2027-03-28 has one signal)', () => {
  assert.deepEqual(ids(dateSignals('2027-03-28')), [`holiday:${REGION}:easter-sunday`]);
});

test('the same occasion has the same id in different years', () => {
  const a = new Set(ids(publicHolidaysInYear(2027)));
  const b = new Set(ids(publicHolidaysInYear(2029)));
  for (const id of ['new-years-day', 'australia-day', 'labour-day', 'good-friday', 'easter-monday', 'anzac-day',
    'kings-birthday', 'melbourne-cup-day', 'christmas-day', 'boxing-day']) {
    assert.ok(a.has(`holiday:${REGION}:${id}`) && b.has(`holiday:${REGION}:${id}`), id);
  }
  assert.deepEqual(ids(markedDaysInYear(2027)).sort(), ids(markedDaysInYear(2029)).sort());
});

test('an ordinary date has no signals', () => {
  assert.deepEqual(dateSignals('2026-08-12'), []);
  assert.deepEqual(dateSignals('2027-02-10'), []);
});

// ---------- Purity ----------

test('the module has no imports and does no I/O or clock reads', () => {
  const src = readFileSync(new URL('../lib/publicHolidays.js', import.meta.url), 'utf8');
  assert.equal(/^\s*import\s/m.test(src), false);
  assert.equal(/\brequire\s*\(/.test(src), false);
  assert.equal(/\bimport\s*\(/.test(src), false);
  assert.equal(/Date\.now|new Date\(\)|process\.|fetch\(/.test(src), false);
});

test('Anzac Day and Good Friday are marked solemn, and no other holiday is', () => {
  for (const year of [2026, 2027, 2028]) {
    const solemn = publicHolidaysInYear(year).filter((s) => s.solemn === true).map((s) => s.id).sort();
    assert.deepEqual(solemn, ['holiday:au-vic:anzac-day', 'holiday:au-vic:good-friday']);
  }
  assert.equal('solemn' in publicHolidaysInYear(2027).find((s) => s.id === 'holiday:au-vic:christmas-day'), false);
});
