import { composeDispatch } from './dispatch.js';
import { profileContext } from './profile.js';
import { preferencesContext } from './learning.js';
import { standingContext } from './standing.js';
import { gatherContext } from './contextSections.js';

// The shared first-turn context for every conversational surface (Voice
// screen, Siri sync ask, Telegram bridge). One builder so the surfaces can
// never drift apart — resumed sessions already carry it and pass ''.
//
// Assembled CONCURRENTLY and on a deadline. Sequentially this took ~20s of
// a ~26s spoken answer, and iOS Shortcuts drops a request that slow ("the
// network connection was lost"). The sections are independent reads, so
// running them together costs nothing in freshness and bounds the wait at
// the slowest one — while a per-section timeout stops a stalled CalDAV or
// vault read from holding the whole conversation hostage. A section that
// times out or throws is NAMED to the model (lib/contextSections.js) — it
// used to be simply absent, and the front door answered "nothing" from a
// ledger it had not actually read.
const SECTION_TIMEOUT_MS = 25_000;
// A SPOKEN ask (Siri, Telegram) is a conversation, not a report: it must
// come back in seconds. The only slow section is the brief, because it
// reaches iCloud over CalDAV; in fast mode it gets a short leash, so a warm
// calendar cache is included and a cold one is simply skipped rather than
// making him stand there. The cheap today-block below always goes, so a
// fast answer still knows his real numbers.
const FAST_DISPATCH_TIMEOUT_MS = 6500;

// THE BRIEF IS THE ONLY SLOW SECTION, AND IT WAS THE WHOLE WAIT. Measured on
// 14 Sep by timing every section of a real cold build: 8,776ms total, of which
// the brief was 8,775ms. Every one of the other eighteen came back in 101ms or
// less. So a new conversation stood him in silence for nearly nine seconds
// waiting on one CalDAV round trip to iCloud, before the model had even been
// handed his question.
//
// It is cached on its own, apart from the rest, for two reasons. His calendar
// and his brief do not change minute to minute, unlike the vault — so this
// cache deliberately SURVIVES the write-invalidation that drops the main
// snapshot (a logged meal does not move a meeting). And once there is one,
// nobody waits for the next: the cached copy is served at once and a fresh one
// is fetched behind it, so the cost is paid once per process rather than on
// every cold turn.
//
// It says how old it is, because a snapshot that does not is a lie
// (NOVA-METHOD: stale data self-labels). Past STALE_MAX it stops being worth
// labelling and he waits for the truth.
const BRIEF_TTL_MS = 10 * 60_000;
const BRIEF_STALE_MAX_MS = 30 * 60_000;
let briefCache = null; // { at, text }
export function dropBriefCache() { briefCache = null; }

// THE FIRST CONVERSATION SHOULD NOT PAY IT EITHER. The cache above means the
// cost is paid once per process instead of on every cold turn — but "once per
// process" was still landing on him, because the process starts when he is not
// looking and the first thing he does with it is ask a question. Boot fills it
// while nobody is waiting. Fire and forget on purpose: if iCloud is not
// reachable yet, the first real ask falls back to fetching it the slow way,
// exactly as before, and nothing here is allowed to delay the server coming up.
export function warmBriefCache(vaultPath) {
  if (briefCache) return;
  (async () => {
    const started = Date.now();
    const [morning, evening] = await Promise.all([
      composeDispatch(vaultPath, 'morning', undefined, { line: false }), // the context states the day itself ('the day')
      composeDispatch(vaultPath, 'evening', undefined, { line: false }),
    ]);
    briefCache = { at: Date.now(), text: `${morning.text}\n\n${evening.text}` };
    console.log(`brief cache warmed at boot in ${Date.now() - started}ms`);
  })().catch((e) => console.log(`brief cache not warmed at boot (${e.message}) — the first ask will fetch it`));
}

// Today from local files only — no network, always instant. This is what
// keeps a fast spoken answer honest about steps, fuel and what's waiting.
//
// Exported because the spoken lane reuses ONE conversation across asks (see
// lib/spokenSession.js): the full context is injected on turn 1 only, so
// every RESUMED turn re-states just this block. It is the volatile part —
// steps and fuel move between one question and the next — and it costs
// nothing to recompute because it never leaves the local disk.
export async function todayLocalContext() {
  const pad = (n) => String(n).padStart(2, '0');
  const d = new Date();
  const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const bits = [];
  let todayBoard = null;
  try {
    const { loadRecentDays } = await import('./healthData.js');
    const days = await loadRecentDays(3);
    const t = days.find((x) => x.date === today);
    const latest = [...days].reverse().find((x) => x.steps != null);
    // the target rides with the number (23 Sep): "steps today 4,200" told
    // Nova nothing about whether that was good
    let stepTarget = null;
    try { const { goalBoard } = await import('./goalBoard.js'); const b = await goalBoard(process.env.VAULT_PATH || ''); const s = b.metrics.find((m) => m.key === 'steps'); stepTarget = s?.target || null; todayBoard = b; } catch { /* optional */ }
    if (t?.steps != null) bits.push(`steps today ${t.steps}${stepTarget ? ` of a ${stepTarget.toLocaleString('en-AU')} target` : ''}`);
    else if (latest) bits.push(`no steps recorded yet today (latest is ${latest.steps} on ${latest.date} — say the date, never call it today's)`);
    const withHrv = [...days].reverse().find((x) => x.hrv != null);
    if (withHrv) bits.push(`HRV ${Math.round(withHrv.hrv)}ms (${withHrv.date})`);
    // Weight rides this block too: it is already in the days just loaded, and
    // on a RESUMED spoken turn this line is the only context the model gets.
    // Without it, "what's my weight?" hedged ("I'd need you to check the
    // actual number") while the figure sat one field away — observed live.
    const withWeight = [...days].reverse().find((x) => x.weightKg != null);
    // dated by the weigh-in, never by the push that repeated it
  if (withWeight) bits.push(`weight ${withWeight.weightKg}kg (last weighed ${withWeight.weightMeasuredOn || withWeight.date})`);
    // a night too short to be his whole night waits on his word (3 Nov 2026)
    const { sleepUnconfirmedLine } = await import('./healthData.js');
    const unsure = sleepUnconfirmedLine(days, today);
    if (unsure) bits.push(unsure);
  } catch { /* optional */ }
  try {
    const { getToday } = await import('./foodLog.js');
    const log = await getToday();
    const p = Math.round((log.entries || []).reduce((s, e) => s + (e.macros?.p || 0), 0));
    const kcal = Math.round((log.entries || []).reduce((s, e) => s + (e.macros?.kcal || 0), 0));
    const pm = todayBoard?.metrics?.find((m) => m.key === 'protein'), km = todayBoard?.metrics?.find((m) => m.key === 'kcal');
    bits.push(`logged today ${p}g protein${pm?.target ? ` of a ${pm.target}g floor` : ''}, ${kcal} kcal${km?.target ? ` of a ${km.target} target` : ''} across ${(log.entries || []).length} entries`);
    if (todayBoard?.headline) bits.push(`goal board: ${todayBoard.headline}`);
  } catch { /* optional */ }
  try {
    const { listRecords } = await import('./inboxStore.js');
    const pending = (await listRecords()).filter((r) => r.status === 'pending').length;
    bits.push(`${pending} draft${pending === 1 ? '' : 's'} waiting in his Inbox`);
  } catch { /* optional */ }
  const live = bits.length ? `TODAY, FROM THE LIVE RECORD (${today}): ${bits.join('; ')}.` : null;
  // What code said with Nova's voice (briefs, reflex answers) — on BOTH
  // lanes, so the model never denies its own spoken lines. See spokenLog.js
  // for the failure that mandated this.
  try {
    const { recentSpokenBlock } = await import('./spokenLog.js');
    const spoken = await recentSpokenBlock();
    if (spoken) return live ? `${live}\n\n${spoken}` : spoken;
  } catch { /* optional */ }
  return live;
}

// The volatile refresh for a RESUMED turn. His Voice conversation persists
// for days (voiceSessionId lives in localStorage), so turn-1 context goes
// stale: a video handed to the Watcher on Tuesday is invisible to a session
// started Monday. The spoken lane already re-states the volatile block each
// turn; this is the same idea for the PWA ask — today's live numbers plus
// the platform ledger, both local-disk instant.
export async function resumedRefreshContext(vaultPath = null) {
  // together, on a short leash — and a section that fails is NAMED, not
  // dropped: a resumed turn answering "nothing" from an unread ledger is the
  // exact confident wrongness this refresh exists to prevent
  const { text } = await gatherContext([
    { label: 'today (local)', load: todayLocalContext },
    { label: 'the platform ledger (what he gave Nova)', load: async () => (await import('./platformActivity.js')).platformActivityContext() },
    { label: 'the inbox digest', load: async () => (await import('./platformActivity.js')).inboxDigestContext() },
    // the plans he delegated, with a finished one's report in full — a
    // conversation days old must still be able to say what the work found
    { label: 'his plans and their reports', load: async () => (await import('./planFollowUp.js')).plansContext() },
    // what he has SAID and what he tends to do reach a live session the
    // turn after he says it — a correction made on Monday used to wait for
    // a new conversation (twin of the turn-1 sections above)
    ...(vaultPath ? [
      { label: 'standing rules (current)', load: () => standingContext(vaultPath) },
      { label: 'injuries (current)', load: async () => (await import('./injuryLog.js')).injuriesContext(vaultPath, { compare: false }) },
      { label: 'learned preferences (current)', load: () => preferencesContext(vaultPath) },
      // a document filed earlier in THIS conversation must be referable by
      // the very next turn, not just the next new conversation
      { label: 'his documents', load: async () => (await import('./artifacts.js')).recentArtifactsContext(vaultPath) },
    ] : []),
  ], { parallel: true, ms: 3000 });
  return text;
}

// A WRITE MAKES THE SNAPSHOT A LIE. The 90s TTL bounded it; now every
// successful write (server/index.js's broadcast chokepoint) drops it, so the
// next new conversation starts from the vault as it is, not as it was a
// minute ago. Cheap: the mic-open prewarm rebuilds it.
export function dropAskContextCache() {
  contextCache = null;
}

// Turn-1 context costs ~2.4s to assemble (measured), almost all of it the
// calendar dispatch reaching iCloud — and it is awaited BEFORE the model
// sees the question, so he hears it as dead air. The mic-open prewarm now
// builds it while he is still speaking and parks it here; the ask that
// follows finds it ready. Short TTL because this block is a snapshot of
// "conversation start", and a stale one would be a lie about today.
const CONTEXT_TTL_MS = 90_000;
let contextCache = null; // { at, text }

// A PROJECT TURN (Projects T7, 29 Oct 2026): the same context, with the
// project's own section appended by code (lib/projectContext.js). Without a
// projectId this is exactly the base context, byte for byte.
// "TELL ME" (phase 2): with a `docRef` too, the card's document follows the
// PROJECT section (lib/projectContext.js projectDocSection). Without one, the
// turn is exactly what it was.
export async function buildAskContext(vaultPath, sessionId, { fast = false, projectId = null, repoRoot, docRef = null, now = new Date() } = {}) {
  if (sessionId) return '';
  const base = await buildBaseAskContext(vaultPath, { fast, now });
  if (!projectId) return base;
  const { projectContextSection, projectDocSection } = await import('./projectContext.js');
  const section = await projectContextSection(vaultPath, projectId, { repoRoot }).catch((e) => `NOTE — the project's context FAILED to load this turn (${e.message}). Say so if it matters.`);
  const withProject = section ? (base ? `${base}\n\n${section}` : section) : base;
  if (!docRef) return withProject;
  const doc = await projectDocSection(vaultPath, projectId, docRef).catch((e) => `NOTE — the document he asked about FAILED to load this turn (${e.message}). Say so.`);
  return withProject ? `${withProject}\n\n${doc}` : doc;
}

async function buildBaseAskContext(vaultPath, { fast = false, now = new Date() } = {}) {
  if (contextCache && Date.now() - contextCache.at < CONTEXT_TTL_MS) return contextCache.text;

  // Order here is the order in the prompt — who he is, what he's said, what
  // today looks like, then the reflective surfaces.
  const sections = [
    { label: 'profile', load: () => profileContext(vaultPath) },
    // WHERE HE STANDS (bodyComp.js): the code-computed body, activity and
    // recovery picture, and the phase verdict; then his Protocols page
    { label: 'where he stands', load: async () => (await import('./bodyComp.js')).standingContext(vaultPath) },
    // the plan Chef and Coach share, short: the figures for a quick question,
    // and who to consult for more (lib/onePlan.js)
    { label: "Chef and Coach's plan", load: async () => (await import('./onePlan.js')).onePlanContext(vaultPath, { short: true }) },
    { label: 'protocols', load: async () => (await import('./protocols.js')).protocolsContext(vaultPath, { budget: 1800 }) },
    { label: 'learned preferences', load: () => preferencesContext(vaultPath) },
    { label: 'standing rules', load: () => standingContext(vaultPath) },
    // what hurts, and what he has closed: Nova raised a closed shoulder through
    // the morning show, a line before Coach did (his three closures, audit #2)
    { label: 'injuries', load: async () => (await import('./injuryLog.js')).injuriesContext(vaultPath, { compare: false }) },
    { label: 'skills', load: async () => (await import('./skills.js')).skillsContext(vaultPath) },
    // his shelf, at the front door: "what did that Huberman episode say about
    // sleep" must not need a special lane. Newest-first here rather than
    // question-ranked, because this context is cached across questions.
    { label: 'his shelf', load: async () => (await import('./sourceShelf.js')).shelfContext(vaultPath, { limit: 5 }) },
    // his filed documents — plans, reports, comparisons already written to
    // Outputs/Nova (lib/artifacts.js). Lets "show me that plan again" and
    // "revise the one from Tuesday" resolve to a real id, never an invented one.
    { label: 'his documents', load: async () => (await import('./artifacts.js')).recentArtifactsContext(vaultPath) },
    // WHAT KIND OF DAY IT IS (lib/dayStance.js), beside the date: empty on an
    // ordinary day, and a stance that cannot be read adds nothing (it must not
    // be named as a failed section)
    { label: 'the day', load: async () => { try { const { readStance, stanceLine } = await import('./dayStance.js'); return stanceLine(await readStance(now)) || null; } catch { return null; } } },
    { label: 'today (local)', load: todayLocalContext },
    {
      label: 'the brief',
      ms: fast ? FAST_DISPATCH_TIMEOUT_MS : SECTION_TIMEOUT_MS,
      load: async () => {
        const age = briefCache ? Date.now() - briefCache.at : Infinity;
        if (age < BRIEF_TTL_MS) return briefCache.text;   // fresh enough to say nothing about
        const fresh = (async () => {
          const [morning, evening] = await Promise.all([
            composeDispatch(vaultPath, 'morning', undefined, { line: false }),
            composeDispatch(vaultPath, 'evening', undefined, { line: false }),
          ]);
          const text = `${morning.text}\n\n${evening.text}`;
          briefCache = { at: Date.now(), text };
          return text;
        })();
        // nothing to fall back on, or what we have is too old to be worth
        // labelling — he waits, on the leash above
        if (age > BRIEF_STALE_MAX_MS) return fresh;
        fresh.catch(() => {});   // refreshed behind him; a failure must not surface as this turn's
        const mins = Math.round(age / 60_000);
        return `${briefCache.text}\n\n(Brief and calendar as of ${mins} minute${mins === 1 ? '' : 's'} ago — say so if it matters to the answer.)`;
      },
    },
    { label: 'open loops', load: async () => (await import('./openLoops.js')).openLoopsContext(vaultPath) },
    // the shared brain: what the rest of the fleet did lately, off the rails
    { label: 'fleet activity', load: async () => (await import('./fleetContext.js')).fleetContext() },
    // the front door's ledger: what HE gave the platform (videos, studies,
    // research) — "what was the last video I gave you?" answers from here
    { label: 'the platform ledger (what he gave Nova)', load: async () => (await import('./platformActivity.js')).platformActivityContext() },
    // the drafts themselves — so "open that Fuel draft and read it" works
    { label: 'the inbox digest', load: async () => (await import('./platformActivity.js')).inboxDigestContext() },
    // THE WORK HE DELEGATED, AND WHAT IT FOUND. A plan used to finish into
    // the Inbox and out of every conversation; its report rides here so
    // "what did you find" and "what should I change" are answered, not
    // deflected (his report, 21 Sep).
    { label: 'his plans and their reports', load: async () => (await import('./planFollowUp.js')).plansContext() },
    // self-knowledge: "how do you work?" gets the real architecture
    { label: 'the fleet roster', load: async () => (await import('./ops.js')).fleetRosterContext() },
    { label: 'reminders', load: async () => (await import('./reminders.js')).remindersContext() },
    // the reflective surfaces are for DISCUSSING out loud, not just reading —
    // hand the latest ones to the conversation so "let's talk about the
    // debrief" needs no re-summarising
    { label: 'the weekly debrief', load: async () => (await import('./weeklyDebrief.js')).latestDebriefContext() },
    { label: 'the daily review', load: async () => {
      const { getDailyReviewStatus } = await import('./dailyReview.js');
      const review = await getDailyReviewStatus();
      return review?.today?.text ? `TODAY'S DAILY REVIEW (engage with its specifics if he brings it up):\n${review.today.text}` : null;
    } },
    // the CFO's own read (10 Oct 2026): budgets, pace, last month to the same
    // day, bills and the alerts waiting on him, every figure computed by code
    // (lib/moneySignals.js). The same block the CFO answers a consult with.
    { label: 'money this month', load: async () => (await import('./moneySignals.js')).moneyContext() },
    // THE STASH (10 Oct 2026, his yes to "ask Nova about the stash"): shelves,
    // restock items with days left, due checks, watched prices, gift days and
    // recent buys, every figure computed by code (lib/stashSignals.js). The
    // same block the Stash source answers a consult with.
    { label: 'the stash', load: async () => (await import('./stashSignals.js')).stashContext({ vaultPath }) },
    { label: "the Leader's idea of the day", load: async () => {
      // the Leader's idea of the day — Nova mentions it in the morning brief
      // conversation and can discuss it; the deeper sit-down lives in the
      // Leader's own chat, and Nova should point there for real depth
      const { readLeaderState, todayLead } = await import('./leader.js');
      const t = todayLead(await readLeaderState());
      // since mockup 124 the day's entry is his focus and the line to try;
      // when he tells Nova how a try went, it is counted by the leader.try verb
      if (t?.kind === 'try') return `HIS LEADERSHIP FOCUS TODAY (from the Leader): he is working on "${t.title}" and trying the line "${t.line}"${t.moment ? `, a good moment being ${t.moment}` : ''}. When he says how a try at it went at work (it landed, half landed or fell flat), count it with ACT leader.try, kind landed, half or flat, and his words as the note. Point him at the Leader for anything deeper.`;
      return t ? `TODAY'S LEADERSHIP IDEA (from the Leader agent — mention it in a morning brief, engage if he raises it, and point him at the Leader chat for the deeper conversation): "${t.title}" — ${t.line}${t.why ? ` (${t.why})` : ''}` : null;
    } },
    // THE CEO READS THE ROOM. Coach and the Leader are Nova's own agents,
    // and he expects talking to Nova to BE talking to the whole org — "what
    // did Coach say", "pass this to the Leader". Their real recent
    // exchanges (read from the CLI's own transcripts, never a second store)
    // land here so Nova answers from what was actually said.
    { label: "Coach's recent conversation", load: async () => (await import('./agentSessions.js')).agentConversationContext('coach', 'Coach') },
    { label: "the Leader's recent conversation", load: async () => (await import('./agentSessions.js')).agentConversationContext('leader', 'the Leader') },
    // HIS OWN CONVERSATION WITH NOVA, from the record every door writes to
    // (lib/conversationLog.js). A fresh session used to start with no memory
    // of yesterday, or of what he said to Siri an hour ago; his ask (25 Sep)
    // was that Nova "can keep referring back to what we have discussed".
    { label: 'his conversation with Nova', load: async () => (await import('./conversationLog.js')).recentConversationBlock() },
  ];

  // together, on a deadline; a section that throws or times out is NAMED in
  // the NOTE rather than dropped as if it were empty
  const startedAt = Date.now();
  const { text, failed, timings } = await gatherContext(sections, { parallel: true, ms: SECTION_TIMEOUT_MS });
  // ONE LINE PER COLD BUILD, slowest first. These run in parallel, so the wait
  // he hears is the slowest section — this names it instead of leaving the
  // next session to guess which of nineteen to blame.
  const slowest = [...timings].sort((a, b) => b.ms - a.ms).slice(0, 6)
    .map((t) => `${t.label} ${t.ms}ms${t.ok ? '' : ' FAILED'}`).join(', ');
  // and the largest: what a first turn costs the model to read, by section
  const largest = [...timings].sort((a, b) => b.chars - a.chars).slice(0, 6)
    .map((t) => `${t.label} ${Math.round(t.chars / 100) / 10}k`).join(', ');
  console.log(`ask context: ${Date.now() - startedAt}ms for ${timings.length} sections — slowest: ${slowest}; ${Math.round(text.length / 1000)}k chars, largest: ${largest}`);
  // never cache a failed assembly — an empty block would be served as though
  // it were his context for the next 90 seconds, and a transient timeout
  // would stay named for that long instead of being retried
  if (text && !failed.length) contextCache = { at: Date.now(), text };
  return text;
}
