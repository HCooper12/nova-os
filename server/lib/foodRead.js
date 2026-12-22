// WHAT THE FOOD LOG CAN SAY, in one voice for every agent (22 Dec 2026).
//
// A half-logged day is not a day he barely ate. A day with one yoghurt on it and
// a day with only breakfast on it, averaged with the rest, told Coach he was
// eating about half his protein. Asked how to lose fat faster, the Coach on this
// Mac said exactly that. The log never did.
//
// So a day counts only when it is fully logged (the bar every other reader here
// already uses: at least half the target, never under 1,000 kcal), a partly
// logged day is named as one, and a run of empty days is said as "nothing
// logged". src/foodGap.js decides what a break is; this decides what an average is.

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const said = (iso) => { const [, m, d] = String(iso).split('-').map(Number); return `${d} ${MON[m - 1]}`; };
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const dayGap = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86_400_000);
export const ENOUGH_DAYS = 5; // fewer full days than this is not an average

/** Was this day logged fully enough to say what he ate? Pure. */
export function fullyLogged(day) {
  const kcal = Number(day?.kcal) || 0;
  return kcal >= Math.max(1000, 0.5 * (Number(day?.targetKcal) || 0));
}

/** The log over a window, as facts. `days`: [{ date, p, kcal, floorMet, targetKcal }]. Pure. */
export function readFood(days = [], { today }) {
  const past = days.filter((d) => d?.date && d.date < today && Number(d.kcal) > 0).sort((a, b) => a.date.localeCompare(b.date));
  const full = past.filter(fullyLogged);
  const part = past.filter((d) => !fullyLogged(d));
  const todayRow = days.find((d) => d?.date === today && Number(d.kcal) > 0);
  const last = past.length ? past[past.length - 1].date : null;
  const mean = (k) => Math.round(full.reduce((s, d) => s + (Number(d[k]) || 0), 0) / full.length);
  return {
    full, part, last,
    quietDays: !todayRow && last ? dayGap(last, today) - 1 : 0,
    enough: full.length >= ENOUGH_DAYS,
    avg: full.length ? { p: mean('p'), kcal: mean('kcal') } : null,
    met: full.filter((d) => d.floorMet === true).length,
  };
}

/** The same, as the line every agent's prompt carries. */
export function foodReadText(days, { today, window }) {
  const r = readFood(days, { today });
  const out = [`FOOD LOG, the last ${window} days (code's read; a day counts only when it is fully logged):`];
  if (!r.full.length && !r.part.length) return `${out[0]} nothing was logged. That is a gap in the log, never days he ate nothing: do not say he is under on protein or calories.`;
  if (r.enough) out.push(`${r.full.length} full days, average ${fmt(r.avg.p)} g protein and ${fmt(r.avg.kcal)} kcal; the protein floor was met on ${r.met}.`);
  else if (r.full.length) out.push(`only ${r.full.length} full day${r.full.length === 1 ? '' : 's'} (${r.full.map((d) => `${said(d.date)}: ${fmt(d.p)} g, ${fmt(d.kcal)} kcal`).join('; ')}), too few to judge his protein or calories.`);
  else out.push('no full day, so his protein and calories cannot be judged.');
  if (r.part.length) out.push(`Partly logged, so they say nothing about what he ate: ${listWords(r.part.map((d) => said(d.date)))}. Never average them or call them short.`);
  if (r.quietDays >= 2) out.push(`Nothing logged since ${said(r.last)}. Those days are unknown, never zero.`);
  return out.join(' ');
}

/** Read the log and say it. */
export async function foodReadLine({ now = new Date(), window = 14 } = {}) {
  const { loadCalendarDays } = await import('./nutritionLog.js');
  const { localDateISO } = await import('./localDate.js');
  return foodReadText(await loadCalendarDays(window), { today: localDateISO(now), window });
}
