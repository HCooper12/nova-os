// THE FACTS A HELLO IS MADE FROM (26 Dec 2026).
//
// Everything the doorman is told, gathered in one place: the time, the arrival
// gap, the fleet's receipts, the overnight line, a night too short to be his
// whole night, the projects line, the leisure entry on his calendar, the day's
// occasion, and the day's stance. The /greet route asks for these on the
// request, and the hello keeper (lib/helloAhead.js) asks for the same ones
// ahead of time, so a kept hello and a live one are made from one recipe.
//
// Code supplies every fact. A source that cannot be read says nothing rather
// than breaking the hello. Nothing here writes anything.
//
// The Noticing is the judge once it has judged (design/OWN-ACCORD-PLAN.md).
// `plan` is today's stored plan: undefined means "read it here", null means
// none is stored yet. A plan that says the day is ordinary hands the doorman
// no occasion fact at all, because a judge has already looked at the day. No
// plan stored is the older behaviour: the doorman is offered the all-day
// entries and the date's own facts, and the model judges them.

const pad = (n) => String(n).padStart(2, '0');
const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The prompt's first line. The keeper leaves it out of its hash. */
export function localTimeLine(now) {
  return `Local time: ${now.toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })} on ${now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}.`;
}

async function readPlanSafe(dateISO) {
  try {
    const { readAllowedPlan: readPlan } = await import('./ownTouches.js');
    return await readPlan(dateISO);
  } catch { return null; }
}

/**
 * → { facts, occasion: { labels, text } | null, gap, plan, stance, leisure }
 * `since` is a time in ms (a return's window), or null.
 * `deps.dateFacts(dateISO)` is what the date itself is (the holiday table);
 * `deps.readStance(now)` is the day's stance (lib/dayStance.js). A test
 * passes its own of each, so a suite run on a real holiday reads the same.
 */
export async function gatherGreetingFacts(vaultPath, { gap = 'new-day', since = null, now = new Date(), deps = {}, plan } = {}) {
  const g = gap === 'return' ? 'return' : 'new-day';
  const dateFactsFor = deps.dateFacts || (async (dateISO) => (await import('./publicHolidays.js')).dateSignals(dateISO));
  const today = isoOf(now);
  const stored = plan === undefined ? await readPlanSafe(today) : plan;
  const judgedOrdinary = !!stored && stored.kind === 'ordinary';

  const bits = [
    localTimeLine(now),
    g === 'return' ? 'He is RETURNING after a few hours away today.' : 'This is his FIRST arrival today.',
  ];
  try {
    const { fleetContext } = await import('./fleetContext.js');
    // a return: only receipts since he left, and no Inbox count; the
    // count lives on the Inbox, and said at every hello it was noise
    // (fifteen times on 20 Oct, "seven drafts wait in your Inbox")
    const fleet = g === 'return'
      ? await fleetContext({ now: now.getTime(), since: since ?? now.getTime() - 3 * 3600e3, pending: false })
      : await fleetContext({ now: now.getTime() });
    if (fleet) bits.push(fleet);
  } catch { /* quiet rails, quiet greeting */ }
  try {
    const { overnightMorningLine } = await import('./overnight.js');
    const line = await overnightMorningLine();
    if (line && g === 'new-day') bits.push(line);
  } catch { /* optional */ }
  // A NIGHT TOO SHORT TO BE HIS WHOLE NIGHT (3 Nov 2026): the first hello
  // of the day asks, rather than greeting him with a 1h night as fact
  try {
    if (g === 'new-day') {
      const { loadRecentDays, sleepUnconfirmedLine } = await import('./healthData.js');
      const line = sleepUnconfirmedLine(await loadRecentDays(2), today);
      if (line) bits.push(`Health: ${line}.`);
    }
  } catch { /* optional */ }
  try {
    const { projectsMorningLine } = await import('./projectScheduler.js');
    const line = g === 'new-day' ? await projectsMorningLine(vaultPath) : null;
    if (line) bits.push(line);
  } catch { /* optional */ }
  // His ask (24 Aug): notice something like a movie marathon or a day
  // off on today's calendar and say a warm word about it. Deterministic: the
  // real event, found by keyword (leisureEventToday, shared with the brief).
  // HIS ASK (25 Dec): "CHRISTMAS!!" was on his calendar all day and no word
  // in that list matched it. The day's all-day entries now go to the
  // greeting as he wrote them, and Nova judges whether one is an occasion
  // (lib/daySense.js). They are offered until a hello that carried them has
  // landed, so the day is wished once and not at every return.
  let occasion = null;
  let leisure = null;
  try {
    const { getBriefState } = await import('./briefState.js');
    const { leisureEventToday } = await import('./morningShow.js');
    const { occasionFact } = await import('./daySense.js');
    // His calendar can be refused. The date cannot, so a public holiday
    // still reaches the hello on a morning iCloud says no.
    let events = [];
    try {
      const { fetchEventsForDay } = await import('./calendar.js');
      events = await fetchEventsForDay(now);
    } catch { /* an unreadable calendar says nothing */ }
    leisure = leisureEventToday(events);
    if (leisure) bits.push(`Today's calendar includes "${leisure.label}" — worth a warm word if it genuinely fits, never forced.`);
    // the Noticing judged the day ordinary: nothing is put to the doorman to judge again
    // and with "A word for the day" off, no day is put to him at all
    if (!judgedOrdinary && (await import('./ownTouches.js')).getOwnTouches().talk) {
      const dateFacts = await dateFactsFor(today);
      occasion = (await getBriefState()).occasion ? null : occasionFact(events, { skip: leisure, dateFacts });
      if (occasion) bits.push(occasion.text);
    }
  } catch { /* quiet rails, quiet greeting */ }

  // THE DAY'S STANCE: on an eased day a later hello gives no orders either
  let stance = '';
  try {
    const { readStance, stanceLine } = await import('./dayStance.js');
    stance = stanceLine(await (deps.readStance || readStance)(now));
    if (stance) bits.push(stance);
  } catch { /* an unreadable stance is an ordinary day */ }

  return { facts: bits.join('\n\n'), occasion, gap: g, plan: stored, stance, leisure };
}
