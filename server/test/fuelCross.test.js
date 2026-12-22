// The cross-reference agent's honesty contract: findings only from real
// joins, silence when the data is thin, and no finding without the targets
// it depends on. analyze() is the pure decision core — every threshold is
// exercised here without a vault.

import { test } from 'node:test';
import { localDateISO } from '../lib/localDate.js';
import assert from 'node:assert/strict';
import { analyze, crossContext } from '../lib/fuelCross.js';

const iso = (daysAgo) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); return localDateISO(d); };
const day = (daysAgo, p, kcal) => ({ date: iso(daysAgo), entries: [{ macros: { p, c: 100, f: 40, kcal } }] });
const keys = (f) => f.map((x) => x.key);

const PROFILE = { proteinFloorG: 150, targetKcal: 2600 };

test('rotation undershooting the floor is a high finding; within 10g stays silent', () => {
  const hit = analyze({ profile: PROFILE, rotationTotals: { p: 120, c: 0, f: 0, kcal: 0 } });
  assert.deepEqual(keys(hit), ['rotation-protein-floor']);
  assert.equal(hit[0].severity, 'high');
  assert.match(hit[0].line, /120g against the 150g floor/);
  const close = analyze({ profile: PROFILE, rotationTotals: { p: 145, c: 0, f: 0, kcal: 0 } });
  assert.deepEqual(close, []);
});

test('no profile floor → structural findings stay silent (missing target, not zero)', () => {
  assert.deepEqual(analyze({ profile: null, rotationTotals: { p: 20 } }), []);
});

test('training days underfuelled vs floor AND no better than rest days → finding', () => {
  const sessions = [0, 2, 4, 6].map((d) => ({ date: iso(d) }));
  const days = [
    day(0, 110, 2400), day(2, 115, 2400), day(4, 120, 2400), day(6, 110, 2400), // trained
    day(1, 118, 2400), day(3, 112, 2400), day(5, 120, 2400), // rest — same protein
  ];
  const f = analyze({ sessions, days, profile: { proteinFloorG: 150 } });
  assert.ok(keys(f).includes('training-day-protein'));
  assert.match(f.find((x) => x.key === 'training-day-protein').line, /4 logged/);
});

test('training days clearly OUT-eating rest days earns silence even under the floor', () => {
  const sessions = [0, 2, 4].map((d) => ({ date: iso(d) }));
  const days = [
    day(0, 130, 2400), day(2, 132, 2400), day(4, 131, 2400), // trained, floor-short but...
    day(1, 100, 2000), day(3, 98, 2000), day(5, 102, 2000), // ...far above rest days
  ];
  const f = analyze({ sessions, days, profile: { proteinFloorG: 150 } });
  assert.ok(!keys(f).includes('training-day-protein')); // he IS fuelling training days harder
});

test('fewer than 3 logged days on either side silences the day-type comparison', () => {
  const sessions = [0, 2].map((d) => ({ date: iso(d) }));
  const days = [day(0, 80, 2400), day(2, 85, 2400), day(1, 80, 2400), day(3, 82, 2400), day(5, 81, 2400)];
  const f = analyze({ sessions, days, profile: { proteinFloorG: 150 } });
  assert.ok(!keys(f).includes('training-day-protein'));
});

test('partial logs (under 800 kcal) are excluded as evidence', () => {
  const sessions = [0, 2, 4].map((d) => ({ date: iso(d) }));
  const days = [
    day(0, 30, 400), day(2, 25, 350), day(4, 28, 300), // "trained days" that are really unlogged
    day(1, 160, 2600), day(3, 158, 2600), day(5, 162, 2600),
  ];
  assert.deepEqual(analyze({ sessions, days, profile: { proteinFloorG: 150 } }), []);
});

test('gain goal + training days short of the kcal target → medium finding; no gain goal → silence', () => {
  const sessions = [0, 2, 4].map((d) => ({ date: iso(d) }));
  const days = [
    day(0, 160, 2100), day(2, 158, 2150), day(4, 161, 2050),
    day(1, 160, 2600), day(3, 158, 2600), day(5, 162, 2600),
  ];
  const gain = analyze({ sessions, days, profile: PROFILE, goal: 'build muscle' });
  assert.deepEqual(keys(gain), ['training-day-kcal']);
  assert.equal(gain[0].severity, 'medium');
  // a cut goal has no gain finding — but the same numbers (rest days 2600 vs
  // training ~2100) are exactly the cut join: rest days out-eating training days
  const cut = analyze({ sessions, days, profile: PROFILE, goal: 'lean out' });
  assert.deepEqual(keys(cut), ['rest-outeats-training']);
});

test('floor missed on 60%+ of fully-logged days → pattern finding', () => {
  const days = [day(0, 100, 2400), day(1, 105, 2400), day(2, 110, 2400), day(3, 160, 2600), day(4, 95, 2400)];
  const f = analyze({ days, profile: { proteinFloorG: 150 } });
  assert.deepEqual(keys(f), ['floor-most-days']);
  assert.match(f[0].line, /4 of the last 5/);
});

test('crossContext: empty when nothing true to say, one line per finding otherwise', () => {
  assert.equal(crossContext(null), '');
  assert.equal(crossContext({ findings: [] }), '');
  const out = crossContext({ findings: [
    { key: 'a', severity: 'high', line: 'Line one.' },
    { key: 'b', severity: 'medium', line: 'Line two.' },
  ] });
  assert.match(out, /FUEL × TRAINING CROSS-CHECK/);
  assert.match(out, /\[high\] Line one\./);
  assert.equal(out.split('\n').length, 3); // header + two findings, no padding
});

// ---- the couldn't-look state: a source that could not be read is named,
// never mistaken for an empty one -------------------------------------------
test('crossCheck: an unreadable food log is named in couldntLook; findings from the sources that DID load still stand', async () => {
  const { crossCheck } = await import('../lib/fuelCross.js');
  const result = await crossCheck('/scratch', {
    loadSessions: async () => [],
    loadRecentDays: async () => { throw new Error('ENOENT: food-log.json'); },
    loadRecipeData: async () => ({ profile: PROFILE, recipes: [] }),
    getFitnessGoals: async () => ({ goal: '' }),
    loadRotation: async () => ({ totals: { p: 120, c: 0, f: 0, kcal: 0 } }),
  });
  assert.equal(result.sources.ok, false);
  assert.deepEqual(result.sources.failed.map((f) => f.source), ['foodLog']);
  assert.match(result.couldntLook, /couldn't check fuel × training — food log unreadable \(ENOENT/);
  assert.deepEqual(keys(result.findings), ['rotation-protein-floor'], 'the rotation join needs no food log — it still speaks');
  // the model is told first, in capitals, before any finding
  const ctx = crossContext(result);
  assert.match(ctx, /^NOTE: couldn't check fuel × training/);
  assert.match(ctx, /NOT checked today/);
  assert.match(ctx, /rotation .* 120g against the 150g floor/s);
});

test('crossCheck: every source readable → ok, no couldntLook, and an empty result is still the silent empty string', async () => {
  const { crossCheck } = await import('../lib/fuelCross.js');
  const result = await crossCheck('/scratch', {
    loadSessions: async () => [],
    loadRecentDays: async () => [],
    loadRecipeData: async () => null,
    getFitnessGoals: async () => null,
  });
  assert.equal(result.sources.ok, true);
  assert.equal(result.couldntLook, null);
  assert.deepEqual(result.findings, []);
  assert.equal(crossContext(result), '');
});

// ---- [03] plan 2: the joins for a CUT goal; a recomp matches both sides ----
test('cut goal: rest days out-eating training days by 300+ kcal, and training days 250+ over target, each earn a medium finding; a gain goal stays silent on both', async () => {
  const { analyze, goalWantsCut } = await import('../lib/fuelCross.js');
  assert.equal(goalWantsCut('Lean muscle gain with simultaneous fat loss'), true, 'a recomp is a cut too');
  assert.equal(goalWantsCut('Build muscle and strength'), false);
  const day = (date, kcal, p) => ({ date, entries: [{ name: 'x', macros: { kcal, p, c: 0, f: 0 } }] });
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateISO(d); };
  const sessions = [1, 3, 5].map((n) => ({ date: iso(n) }));
  const days = [day(iso(1), 1900, 150), day(iso(3), 1850, 150), day(iso(5), 1950, 150), day(iso(2), 2800, 150), day(iso(4), 2900, 150), day(iso(6), 2950, 150)];
  const cut = analyze({ sessions, days, profile: { proteinFloorG: 150, targetKcal: 2200 }, goal: 'fat loss' });
  const rest = cut.find((f) => f.key === 'rest-outeats-training');
  assert.ok(rest, 'rest days 2883 vs training 1900');
  assert.equal(rest.severity, 'medium');
  assert.equal(rest.data.kind, 'kcal-days');
  assert.ok(rest.metric >= 900);
  assert.ok(!cut.find((f) => f.key === 'cut-training-kcal-over'), 'training days are UNDER target here');
  const over = analyze({ sessions, days: [day(iso(1), 2600, 150), day(iso(3), 2550, 150), day(iso(5), 2500, 150), day(iso(2), 2500, 150), day(iso(4), 2450, 150), day(iso(6), 2500, 150)], profile: { proteinFloorG: 150, targetKcal: 2200 }, goal: 'cutting' });
  assert.ok(over.find((f) => f.key === 'cut-training-kcal-over'), 'training days 350 over target on a cut');
  const gain = analyze({ sessions, days, profile: { proteinFloorG: 150, targetKcal: 2200 }, goal: 'build muscle' });
  assert.ok(!gain.find((f) => f.key === 'rest-outeats-training') && !gain.find((f) => f.key === 'cut-training-kcal-over'), 'no cut goal, no cut findings');
});

// ---- [03] plan 5: the floor pattern draws its own numbers ----
test('floor-most-days carries data + metric like its siblings', async () => {
  const { analyze } = await import('../lib/fuelCross.js');
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateISO(d); };
  const days = [1, 2, 3, 4, 5].map((n) => ({ date: iso(n), entries: [{ name: 'x', macros: { kcal: 2000, p: n === 1 ? 160 : 100, c: 0, f: 0 } }] }));
  const [f] = analyze({ sessions: [], days, profile: { proteinFloorG: 150 }, goal: '' }).filter((x) => x.key === 'floor-most-days');
  assert.deepEqual(f.data, { kind: 'floor-pattern', under: 4, of: 5, floor: 150 });
  assert.equal(f.metric, 80);
});

// ---- [03] plan 6: protein after the session, timed entries only ----
test('post-training protein: half or more of timed training days under 25g within 3h → finding; untimed days are not evidence; fewer than 5 timed days stays silent', async () => {
  const { analyze } = await import('../lib/fuelCross.js');
  const iso = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateISO(d); };
  const finishedAt = (n, h) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  const entry = (time, p) => ({ name: 'x', time, macros: { kcal: 400, p, c: 0, f: 0 } });
  // 6 training days, finish 14:00; protein lands at 19:00 on five of them, at 15:00 on one
  const sessions = [1, 2, 3, 4, 5, 6].map((n) => ({ date: iso(n), finishedAt: finishedAt(n, 14) }));
  const days = [1, 2, 3, 4, 5].map((n) => ({ date: iso(n), entries: [entry('09:00', 30), entry('12:00', 10), entry('19:00', 60)] }));
  days.push({ date: iso(6), entries: [entry('09:00', 10), entry('12:00', 10), entry('15:00', 40)] });
  const out = analyze({ sessions, days, profile: null, goal: '' });
  const f = out.find((x) => x.key === 'post-training-protein');
  assert.ok(f, 'five of six timed training days missed the window');
  assert.deepEqual(f.data, { kind: 'post-training', low: 5, of: 6, grams: 25 });
  assert.equal(f.severity, 'low', 'timing is small next to the day’s total: it never leads');
  assert.match(f.line, /logged as he ate/);
  // retro logs (no time) are not evidence: with only 3 timed days the join stays silent
  const untimed = days.map((d, i) => (i < 3 ? d : { date: d.date, entries: [{ name: 'x', macros: { kcal: 400, p: 10, c: 0, f: 0 } }] }));
  assert.ok(!analyze({ sessions, days: untimed, profile: null, goal: '' }).find((x) => x.key === 'post-training-protein'));
  // 22 Dec 2026: he types most days in together at night. Those times are the
  // typing, and they used to read as "nothing within three hours of training"
  const typed = days.map((d) => ({ date: d.date, entries: [entry('22:51', 30), entry('22:52', 20), entry('22:54', 60), entry('22:58', 40)] }));
  assert.ok(!analyze({ sessions, days: typed, profile: null, goal: '' }).find((x) => x.key === 'post-training-protein'), 'a day typed at 11 pm says nothing about 2 pm');
});

// ---- 7 Oct 2026: the morning after daylight saving began ----
// The cut and post-training tests failed only before 11:00 local in the
// fortnight after 4 Oct: dates were made by local arithmetic and printed in
// UTC, so two different days printed as the same date, and the lookback
// cutoff was a UTC date. Pinned to that morning, the joins must still see
// six distinct training and rest days.
test('his local days, not UTC days, on the morning after daylight saving starts', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-06T23:30:00Z') });
  const { analyze } = await import('../lib/fuelCross.js');
  const local = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateISO(d); };
  const dates = [1, 2, 3, 4, 5, 6].map(local);
  assert.equal(new Set(dates).size, 6, 'two days printed as one date');
  const dayOf = (n, kcal) => ({ date: local(n), entries: [{ name: 'x', macros: { kcal, p: 150, c: 0, f: 0 } }] });
  const out = analyze({
    sessions: [1, 3, 5].map((n) => ({ date: local(n) })),
    days: [dayOf(1, 1900), dayOf(3, 1850), dayOf(5, 1950), dayOf(2, 2800), dayOf(4, 2900), dayOf(6, 2950)],
    profile: { proteinFloorG: 150, targetKcal: 2200 }, goal: 'fat loss',
  });
  assert.ok(out.find((f) => f.key === 'rest-outeats-training'), 'rest days out-eat training days on a cut');
});
