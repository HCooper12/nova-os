import { loadSessions } from './workoutSessions.js';
import { listEntries, isHisOwnEntry } from './journal.js';
import { loadRecentDays } from './foodLog.js';

// SERIES: things Nova already counts, and the milestones found in them by rule.
//
// A series is one registry entry: a noun, a source name, and a reader that
// returns the dated events. Three generic detectors run over every series, so
// a new series brings its milestones with no new detector code. There is no
// list of occasions here. This module only supplies facts. Whether a fact
// deserves a word is for the model to judge.

// The ladder a count can cross. Every 500 after 1000.
export const ROUND_NUMBERS = (() => {
  const out = [10, 25, 50, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
  for (let n = 1500; n <= 20000; n += 500) out.push(n);
  return out;
})();

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

function ladderUpTo(max) {
  if (max <= ROUND_NUMBERS[ROUND_NUMBERS.length - 1]) return ROUND_NUMBERS;
  const out = [...ROUND_NUMBERS];
  for (let n = out[out.length - 1] + 500; n <= max; n += 500) out.push(n);
  return out;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'best';

// PURE. Signals for one date from one series' data. Answers only for that date.
export function detectMilestones(series, data, dateISO) {
  if (!series || !series.id || !DAY_RE.test(String(dateISO))) return [];
  const dates = (data?.dates || []).filter((d) => typeof d === 'string' && DAY_RE.test(d));
  const signals = [];
  const base = { kind: 'milestone', source: series.source || series.id, date: dateISO };

  // counts: events up to the end of the day before, and up to the end of the date
  let before = 0;
  let upTo = 0;
  for (const d of dates) {
    if (d < dateISO) { before++; upTo++; } else if (d === dateISO) upTo++;
  }

  if (before === 0 && upTo >= 1) {
    signals.push({ id: `series:${series.id}:first`, ...base, label: `First ${series.noun}` });
  }
  if (upTo > before) {
    for (const n of ladderUpTo(upTo)) {
      if (before < n && upTo >= n) signals.push({ id: `series:${series.id}:${n}`, ...base, label: `${ordinal(n)} ${series.noun}` });
    }
  }

  // bests: the value on the date beats every earlier value, and there is one
  const best = (data?.best || []).filter((b) => b && DAY_RE.test(String(b.date)) && Number.isFinite(Number(b.value)));
  const labels = [...new Set(best.filter((b) => b.date === dateISO).map((b) => b.label))];
  for (const label of labels) {
    const same = best.filter((b) => b.label === label);
    const today = Math.max(...same.filter((b) => b.date === dateISO).map((b) => Number(b.value)));
    const earlier = same.filter((b) => b.date < dateISO).map((b) => Number(b.value));
    if (earlier.length && today > Math.max(...earlier)) {
      signals.push({ id: `series:${series.id}:best:${slug(label)}`, ...base, label: `New best ${label}: ${today}` });
    }
  }
  return signals;
}

const sortedUnique = (a) => [...new Set(a)].sort();

// THE REAL SERIES. Each reuses an existing reader.
export const SERIES = [
  {
    // one event per finished workout session (two in a day are two)
    id: 'sessions',
    noun: 'logged session',
    source: 'his training log',
    async read(vaultPath) {
      const sessions = await loadSessions(vaultPath);
      return { dates: sessions.map((s) => s.date).filter((d) => typeof d === 'string') };
    },
  },
  {
    // one event per entry he wrote himself; entries filed by Nova or an agent do not count
    id: 'journal',
    noun: 'journal entry',
    source: 'his journal',
    async read(vaultPath) {
      const days = await listEntries(vaultPath);
      const dates = [];
      for (const day of days) {
        for (const sec of day.sections) if (isHisOwnEntry(sec)) dates.push(day.date);
      }
      return { dates };
    },
  },
  {
    // one event per day with at least one food entry (the log is in server data, not the vault)
    id: 'food-days',
    noun: 'day with food logged',
    source: 'his food log',
    async read() {
      const days = await loadRecentDays(100000);
      return { dates: sortedUnique(days.filter((d) => Array.isArray(d.entries) && d.entries.length).map((d) => d.date)) };
    },
  },
];

// Reads each series once, runs the detectors for every date.
export async function milestoneSignalsForDates(vaultPath, dates, { series = SERIES } = {}) {
  const sources = {};
  const loaded = [];
  for (const s of series) {
    try {
      const data = await s.read(vaultPath);
      sources[s.id] = 'ok';
      loaded.push([s, data || {}]);
    } catch {
      sources[s.id] = 'unreadable';
    }
  }
  const byDate = {};
  for (const date of dates) byDate[date] = loaded.flatMap(([s, data]) => detectMilestones(s, data, date));
  return { byDate, sources };
}

export async function milestoneSignals(vaultPath, dateISO, opts = {}) {
  const { byDate, sources } = await milestoneSignalsForDates(vaultPath, [dateISO], opts);
  return { signals: byDate[dateISO] || [], sources };
}
