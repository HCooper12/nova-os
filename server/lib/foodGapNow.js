// A BREAK IN THE LOG, FOR THE AGENTS (mockup 143, approved 19 Dec 2026). The
// phone stops saying "166 g under" over days he did not log; the agents that
// advise him must stop too. One line, built by code from the log's own dates
// (src/foodGap.js, the same model the phone runs) and the break he declared
// (lib/fuelBreak.js), riding the profile context every advising agent reads.
import { foodGap } from '../../src/foodGap.js';

const localDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function foodGapNow(now = new Date()) {
  const { loadRecentDays, getToday } = await import('./foodLog.js');
  const { readBreak } = await import('./fuelBreak.js');
  const [recent, day, brk] = await Promise.all([loadRecentDays(30), getToday(), readBreak()]);
  return foodGap({ recent, todayLog: day, today: localDay(now), brk });
}

// null when the log is not in a break: nothing to say, nothing said
export function gapLine(g) {
  if (!g?.lastLog || !(g.active || g.onBreak)) return null;
  return `- Food log: NOTHING LOGGED since ${g.sinceLong} (last entry ${g.lastLog.label}), ${g.daysSince} days.${g.onBreak ? ' He told Nova he is taking a break from logging.' : ''} Those days are NOT LOGGED, never days he ate nothing: do not read them as zero, do not tell him he is under protein or calories for them, and leave them out of any average. If food matters to the answer, ask what he has been eating.`;
}
