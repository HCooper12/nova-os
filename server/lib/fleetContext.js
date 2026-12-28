import { listRecords } from './inboxStore.js';
import { tldrFor } from '../../src/tldr.js';
import { inboxWords } from '../../src/inboxWords.js';
import { clampWords } from '../../src/textClamp.js';

// The shared brain, deterministic edition: every conversational agent gets a
// compact picture of what the REST of the fleet did lately, read straight
// off the inbox rails — receipts, not vibes. No model calls; if the rails
// are quiet the section says nothing rather than inventing activity.

// kind → the agent name Hayden knows from the Ops screen / sidebar.
// Exported: the Stream (activity feed) attributes records with the same map.
// THE FLEET'S SHARED AWARENESS. Every conversational agent reads this block,
// so a kind missing from this map is an agent whose work NO other agent can
// ever mention. Five were missing — the Watcher, the Study lane, the Forge
// and the two deterministic coach detectors all did real work invisibly.
// A kind belongs here whenever a person would say "an agent did that".
export const KIND_AGENT = {
  dispatch: 'Dispatch', review: 'Daily Review', 'plan-today': 'Plan Today',
  'weekly-debrief': 'Weekly Debrief', 'week-plan': 'Week Plan',
  'training-check': 'Training Check', coach: 'Coach',
  'food-suggestion': 'Food Scout', 'meal-prep': 'Chef', intake: 'Numbers Review', 'earned-off': 'Numbers Review', 'paused-deficit': 'Numbers Review',
  // his products carried to his recipes, by code, with Undo (lib/products.js, 8 Dec 2026)
  'recipe-products': 'Chef',
  // a recipe he captured, put into a rotation slot from its receipt (mockup 146, lib/inbox.js addCaptureToRotation)
  'recipe-rotation': 'Chef',
  // a pot he cooked and weighed, or put right (lib/batchCook.js)
  batch: 'Chef',
  // a method learned from videos and podcasts, drafted for his yes (lib/playbookLearn.js)
  playbook: 'Watcher',
  money: 'Money', cfo: 'CFO', research: 'Researcher', studio: 'Studio',
  // his own change on the Money screen, filed with Undo (lib/moneyRails.js)
  'money-write': 'Money',
  // the Stash: his own change filed with Undo (lib/stashRails.js), and its
  // news (a level check, a gift day, a price drop; lib/stashSignals.js)
  'stash-write': 'Stash', stash: 'Stash',
  // his Notion Wishlist: an add read off a link, a status, a star (lib/wishlist.js)
  wishlist: 'Stash',
  // a tier-later alert (lib/alerts.js): the one line Nova raised, Inbox only
  alert: 'Nova',
  // a fact he told Nova about himself, filed to Wiki/Profile.md with Undo (profileTalk.js)
  'profile-fact': 'Nova',
  // his own commit on the Code screen, filed with Undo (lib/codeChanges.js)
  'code-commit': 'Code',
  // a change the Builder made in its own worktree, shipped by code on his tap (lib/codeShip.js)
  'code-ship': 'Builder',
  // his own answer on the Daily review card, filed with Undo (conceptReview.js)
  'concept-recall': 'Daily Review',
  // a delegated multi-step goal — Nova put several agents on one request and
  // wrote the report. Named 'Nova' rather than 'Planner' because that is who
  // he asked, and who comes back with the answer.
  plan: 'Nova',
  // plan steps that file their own records (21 Sep): his program read by
  // code, and the Coach's review as one step of a plan
  program: 'Program dossier', 'coach-review': 'Coach',
  guardian: 'Guardian', compost: 'Compost', pattern: 'Pattern Scout',
  autonomy: 'Trust Ladder', distill: 'Distiller', followup: 'Commander',
  video: 'Watcher', study: 'Study Lane', 'forge-job': 'Forge',
  'coach-program': 'Program Review', 'coach-audit': 'Program Audit', 'pain-check': 'Coach',
  // his answer on reading the chest as upper and mid on the body map
  // (lib/muscleParts.js, mockup 137): Coach counts his sets, so Coach knows
  'muscle-parts': 'Coach',
  'exercise-research': 'Exercise Research',
  'fuel-cross': 'Fuel × Training', 'read-next': 'Librarian',
  'brain-week': 'Brain Week', 'money-import': 'Money Import',
  scout: 'Scout', 'leader-reflect': 'Leader',
  // the Verbs (6-7 Sep): something Nova DID on his word, and the browser hand
  act: 'Nova', browse: 'Hands · browser',
  // pages that existed in the vault and were reachable from nothing, linked
  // back into the index (16 Sep). The Librarian's work — it is the catalogue
  // that was wrong, not the pages — and worth being able to say out loud:
  // "I found 51 pages your index could not reach, and linked them."
  'index-repair': 'Librarian',
  // something Nova MADE, in the projects directory, while he was elsewhere
  build: 'Builder',
  // Projects phase 1 (lib/novaProjects.js, lib/projectIntake.js)
  'project-brief': 'Projects', 'project-stage': 'Projects', 'project-settings': 'Projects',
  // phase 2: research for a project, and the videos it found
  'project-research': 'Researcher', 'project-watch-candidates': 'Researcher',
  // phase 3: a queued job's receipt, and a job that stopped to ask him
  'project-job': 'Projects', 'project-needs-you': 'Projects',
  // the Repertoire (15 Sep): a clip read for its technique, researched
  // outward, and taught back one a day — the other agents can say so
  repertoire: 'Repertoire',
  // the Leader noticing it has fallen behind, and asking
  'leader-followup': 'Leader',
  // the growth loop (mockup 124)
  'leader-focus': 'Leader', 'leader-try': 'Leader', 'leader-skip': 'Leader', 'leader-ask': 'Leader',
  'leader-verdict': 'Leader', 'leader-known': 'Leader', 'leader-work': 'Leader',
  // Practice (27 Sep): a skill prepared into a page, a rehearsed scene's
  // debrief, and a skill paused or landed
  'practice-skill': 'Practice', 'practice-session': 'Practice', 'practice-status': 'Practice',
};

const HOURS = 48;
const MAX_LINES = 8;

function age(iso, now) {
  const h = Math.max(0, Math.round((now - new Date(iso).getTime()) / 3600e3));
  if (h < 1) return 'just now';
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  return `${d}d ago`;
}

// WHAT WAS KEPT WITHOUT ASKING HIM (28 Dec 2026). The weekly reports used to
// wait for a yes and expire, so no agent ever read one. They are kept the
// moment they are written, and this is where the others read them: the newest
// of each kind from the last seven days, in the words his own Inbox shows.
// (a Librarian gap only once marked kept: those raised before 28 Dec could name
// someone he does have a page on, see readNext.js)
const KEPT_KINDS = new Set(['weekly-debrief', 'coach-audit', 'fuel-cross', 'week-plan', 'brain-week', 'guardian', 'research', 'plan', 'coach-review']);
const KEPT_DAYS = 7;
const KEPT_CHARS = 280;
export function keptLines(records = [], { now = Date.now() } = {}) {
  const since = now - KEPT_DAYS * 86400e3;
  const newest = new Map();
  for (const r of records) {
    const at = Date.parse(r?.createdAt || '');
    if (r?.status !== 'filed' || !(r.kept === 'report' || KEPT_KINDS.has(r.kind)) || r.closedFinding || !(at >= since)) continue;
    if (!newest.has(r.kind) || at > Date.parse(newest.get(r.kind).createdAt)) newest.set(r.kind, r);
  }
  return [...newest.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).map((r) => {
    const t = tldrFor(r);
    const title = inboxWords(r)?.title || r.decision?.title || r.text || r.kind;
    const said = [title, t?.line && t.line !== title ? t.line : '', (t?.items || []).join('; ')].filter(Boolean).join(': ').replace(/\?:/g, '?');
    return `- ${KIND_AGENT[r.kind] || 'Nova'}, ${age(r.createdAt, now)}: ${clampWords(said, KEPT_CHARS)}`;
  });
}

export async function fleetContext({ now = Date.now(), since = null, pending: withPending = true } = {}) {
  let records;
  try { records = await listRecords(); } catch { return null; }
  if (!Array.isArray(records) || !records.length) return null;

  // `since` (the doorman's return): only what landed while he was away
  const cutoff = Number.isFinite(since) ? Math.max(since, now - HOURS * 3600e3) : now - HOURS * 3600e3;
  const recent = records
    .filter((r) => r.createdAt && new Date(r.createdAt).getTime() > cutoff && KIND_AGENT[r.kind])
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  // one line per agent — its newest recent receipt, plus how many more
  const byAgent = new Map();
  for (const r of recent) {
    const agent = KIND_AGENT[r.kind];
    if (!byAgent.has(agent)) byAgent.set(agent, { newest: r, count: 0 });
    byAgent.get(agent).count++;
  }
  const lines = [...byAgent.entries()].slice(0, MAX_LINES).map(([agent, { newest, count }]) => {
    const title = newest.decision?.title || newest.text || newest.kind;
    const more = count > 1 ? ` (+${count - 1} more)` : '';
    return `- ${agent}: "${String(title).slice(0, 80)}" — ${newest.status}, ${age(newest.createdAt, now)}${more}`;
  });

  const pending = records.filter((r) => r.status === 'pending');
  const oldestPending = pending.length
    ? Math.round((now - Math.min(...pending.map((r) => new Date(r.createdAt).getTime()))) / 86400e3)
    : 0;
  const pendingLine = withPending && pending.length
    ? `His Inbox holds ${pending.length} pending draft${pending.length === 1 ? '' : 's'} awaiting review${oldestPending >= 2 ? ` (oldest ${oldestPending}d)` : ''}.`
    : null;

  // a return after an hour away is about that hour, not the week
  const kept = Number.isFinite(since) ? [] : keptLines(records, { now });

  if (!lines.length && !pendingLine && !kept.length) return null;
  return [
    Number.isFinite(since)
      ? 'WHILE HE WAS AWAY (other agents\' receipts since he was last here):'
      : `THE FLEET LATELY (other agents' receipts, last ${HOURS}h — reference naturally when relevant, never re-announce wholesale):`,
    ...lines,
    ...(kept.length ? ["KEPT THIS WEEK FOR YOUR USE (his agents' reports; he was not asked about them, so use what bears on the question and never call one unread):", ...kept] : []),
    pendingLine,
  ].filter(Boolean).join('\n');
}
