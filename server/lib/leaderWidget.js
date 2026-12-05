import { readLeaderState } from './leader.js';
import { laneEnabled } from './modelPrefs.js';
import { localDateISO } from './localDate.js';

// THE LEADER WIDGETS (his ask, 17 Nov 2026; mockup 123 round two, APPROVED:
// design/mockups/123-the-leader-widget.html). Two home-screen widgets he
// stacks: "Lead", the day's general idea (gold), and "Your situation", the
// thread at work the Leader is following (violet, hidden while locked).
//
// One payload feeds both, read-only, and no model runs on this path: it reads
// the receipts the daily lane already wrote to leader.json.
//
// THE SITUATION HALF IS GONE (mockup 124, plan decision 5): the daily
// question about work was removed, so `situation` is always null. The key
// stays so the Swift widget, which is not touched, reads an honest absence.
//
// THE LEAD CARRIES ITS OWN FIELDS ONLY. An older daily entry still holds a
// situation read; it is never copied into `lead`. Since mockup 124 the
// entry's title is the focus and its line is the line to try.

const clean = (v) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s || null;
};

// The first sentence, as the mockup cuts it: up to the first . ! or ? that
// ends a word (a closing quote may follow it).
export function firstSentence(text) {
  const s = clean(text);
  if (!s) return null;
  const m = s.match(/^.*?[.!?]['"”’]?(?=\s|$)/s);
  return (m ? m[0] : s).trim();
}

const KINDS = ['action', 'idea', 'reminder'];

// The idea, and nothing else. Whitelisted field by field ON PURPOSE: a spread
// of the daily entry would carry its `situation` onto the general widget.
export function leadOf(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const title = clean(entry.title);
  const line = clean(entry.line);
  if (!title || !line || typeof entry.date !== 'string') return null;
  const src = Array.isArray(entry.refs) ? entry.refs.map(clean).find(Boolean) || null : null;
  return {
    date: entry.date,
    kind: KINDS.includes(entry.kind) ? entry.kind : 'idea',
    title,
    line,
    why: clean(entry.why),
    src,
  };
}

const offOf = (lane) => {
  try { return !laneEnabled(lane); } catch { return false; }
};

export function composeLeaderWidget(state, now = new Date(), off = {}) {
  const date = localDateISO(now);
  const daily = (Array.isArray(state?.daily) ? state.daily : [])
    .filter((d) => d && typeof d.date === 'string' && d.date <= date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const today = daily.find((d) => d.date === date) || null;
  const earlier = daily.filter((d) => d.date < date).reverse().map(leadOf).find(Boolean) || null;
  return {
    at: now.toISOString(),
    date,
    lead: leadOf(today),
    previous: earlier,
    situation: null,
    off: { lead: !!off.lead, situation: !!off.situation },
  };
}

export async function buildLeaderWidget({ now = new Date() } = {}) {
  const state = await readLeaderState();
  // The situation is read by the same daily lane, so one switch covers both.
  const dailyOff = offOf('leader-daily');
  return composeLeaderWidget(state, now, { lead: dailyOff, situation: dailyOff });
}
