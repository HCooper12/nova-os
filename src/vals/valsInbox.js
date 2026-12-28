import { tldrFor } from '../tldr.js';
import { plainMeaning } from '../plainMeaning.js';
import { inboxWords, readableBody, canRead, unmark } from '../inboxWords.js';
import { rebuildGroups, applyOrder, groupSummary, waitingOn, filedDayNames, memberTitle, groupRunLine } from '../inboxGroups.js';
import { runInboxGroup } from '../inboxGroupRun.js';
import { quickCaptureModel } from './quickCapture.js';
import { keptInMind, keptLine } from '../keptInMind.js';
// Nova Inbox domain: the capture composer, filing-mode trust ladder, pending
// approvals, history with undo, and the "proposed rule" nudge (Nova notices
// from real history when a mode change has earned itself and proposes it —
// you Accept or Skip; it never changes its own autonomy).
// Adds to ctx: inboxPendingCount (sidebar badge).
import { dtf } from './fmt.js';
import { clampWords } from '../textClamp.js';
import { digestPending, fileableMembers, undoLine } from '../inboxDigest.js';

// The reasons a declined piece of Coach advice offers, one tap each. Shared
// with the summary Train page's Coach sheet (valsTrainSummary.js), so a no
// given there and a no given here read the same to Pattern Scout, which
// counts them by their words.
export const COACH_DECLINE_REASONS = ['Not now', 'Too aggressive', 'No equipment for it', 'I disagree — my call'];

// WHO MADE THIS. Was a 24-branch ternary ending in 'TYPED', so any kind it
// didn't name was silently attributed to HIM — the program review, the
// program audit, read-next and every Forge job all showed as "TYPED", as
// though he'd written them himself. A map can be read at a glance and
// audited by a test; a ternary chain cannot.
const SOURCE_LABEL = {
  // Projects phase 1 (29 Oct 2026)
  'project-brief': 'PROJECTS', 'project-stage': 'PROJECTS', 'project-settings': 'PROJECTS',
  // phase 2 (1 Nov 2026): research for a project, and the videos it found
  'project-research': 'PROJECT RESEARCH', 'project-watch-candidates': 'PROJECT RESEARCH',
  // phase 3: a queued job's receipt, and a job that stopped to ask him
  'project-job': 'PROJECT WORK', 'project-needs-you': 'PROJECT QUESTION',
  review: 'DAILY REVIEW', dispatch: 'DISPATCH', compost: 'COMPOST', guardian: 'GUARDIAN',
  cfo: 'CFO', 'money-import': 'CFO', money: 'CFO', 'money-write': 'MONEY', 'meal-prep': 'MEAL PREP', 'food-suggestion': 'NUTRITION',
  calendar: 'SCHEDULE', 'training-check': 'TRAINING', 'week-plan': 'COMMANDER',
  'plan-today': 'PLANNER', pattern: 'SCOUT', autonomy: 'TRUST LADDER', distill: 'DISTILLER', ingest: 'VAULT INGEST',
  coach: 'COACH', 'weekly-debrief': 'COACH', 'exercise-research': 'COACH · LIBRARY', research: 'RESEARCHER', video: 'WATCHER',
  'model-choice': 'MODEL CHOICE', 'brain-week': 'BRAIN WEEK', followup: 'CALENDAR',
  studio: 'STUDIO', 'fuel-cross': 'FUEL × TRAINING', study: 'STUDY', briefing: 'BRIEFING',
  // the four that fell through to TYPED
  'coach-program': 'PROGRAM REVIEW', 'coach-audit': 'PROGRAM AUDIT', paper: 'STUDY → PROGRAM',
  // asked once about pain logged in a session or an old Injury Log entry (13 Nov 2026)
  'pain-check': 'PAIN CHECK',
  'read-next': 'LIBRARIAN', 'forge-job': 'FORGE',
  scout: 'SCOUT · PEOPLE', 'leader-reflect': 'LEADER',
  act: 'BY VOICE', browse: 'BROWSER',
  // the delegated-plan family (21 Sep). A plan is NOVA's own work; its two
  // new step-records are the code-built dossier and the Coach's review —
  // named for who did it, matching server/lib/fleetContext.js KIND_AGENT.
  plan: 'NOVA', program: 'PROGRAM DOSSIER', 'coach-review': 'COACH',
  // Practice (27 Sep): the page Prepare wrote, the debrief's receipt, a pause
  'practice-skill': 'PRACTICE', 'practice-session': 'PRACTICE', 'practice-status': 'PRACTICE',
  // his own commit on the Code screen (10 Oct): the rails hold its Undo
  code: 'CODE',
};

// PRACTICE RECORDS (27 Sep). The badge is the kind's own, whatever route the
// decision carries, and the record opens the rehearsal room on its skill. The
// slug is read from wherever the server put it; failing that, the page path
// is matched against the shelf. `undefined` = not a practice record; `null` =
// one whose skill could not be named (the room opens on the shelf).
const PRACTICE_KINDS = new Set(['practice-skill', 'practice-session', 'practice-status']);
// A plan whose run is over (its report is written) with a step that failed or
// was skipped: Retry runs only those steps again (server/lib/planner.js
// retryFailedSteps). Pure.
export function planCanRetry(r) {
  if (r?.kind !== 'plan' || !r.planOk || !r.finishedAt) return false;
  if (r.status !== 'pending' && r.status !== 'filed') return false;
  return (r.plan?.steps || []).some((s) => s.status === 'failed' || s.status === 'skipped');
}

function practiceSlugOf(r, shelf = []) {
  if (!PRACTICE_KINDS.has(r.kind)) return undefined;
  const direct = r.slug || r.meta?.slug || r.decision?.payload?.slug || r.decision?.slug || r.undoData?.slug;
  if (direct) return direct;
  const rel = r.undoData?.relPath || r.decision?.payload?.relPath || r.decision?.relPath || r.meta?.relPath;
  return (rel && shelf.find((s) => s.relPath === rel)?.slug) || null;
}

// exported for the summary Inbox (valsInboxSummary.js), which must tell a
// route this table names from one it does not (the audit's finding 3)
export const ROUTE_META = {
  // Projects phase 1: a new project's brief, a stage move, a settings change
  'project-create': { label: 'NEW PROJECT', hue: '224,178,106' },
  'project-stage': { label: 'PROJECT STAGE', hue: '224,178,106' },
  'project-settings': { label: 'PROJECT SETTING', hue: '224,178,106' },
  // phase 2: two files in the PROJECT's folder, never the library's
  'project-watch-note': { label: 'PROJECT SOURCE', hue: '224,178,106' },
  'project-research': { label: 'PROJECT RESEARCH', hue: '224,178,106' },
  'project-watch-candidates': { label: 'VIDEOS TO WATCH', hue: '224,178,106' },
  // phase 3: what a queued job made in the project's folder, and his answer to one that asked
  'project-job': { label: 'PROJECT WORK', hue: '224,178,106' },
  'project-answer': { label: 'PROJECT QUESTION', hue: '224,178,106' },
  // his answer about a night that recorded far shorter than usual
  // (server/lib/sleepCheck.js, 3 Nov 2026); its Undo asks him again
  health: { label: 'SLEEP CHECK', hue: '89,230,255' },
  shopping: { label: 'SHOPPING', hue: '95,232,168' },
  journal: { label: 'JOURNAL', hue: '143,123,255' },
  todo: { label: 'TO-DO', hue: '89,230,255' },
  note: { label: 'NOTE', hue: '224,178,106' },
  food: { label: 'FOOD LOG', hue: '255,122,217' },
  expense: { label: 'EXPENSE', hue: '224,178,106' },
  'money-import': { label: 'LEDGER IMPORT', hue: '224,178,106' },
  // a money signal (lib/moneySignals.js) and his own Money-screen change (lib/moneyRails.js), in Money's violet
  'money-event': { label: 'MONEY', hue: '143,123,255' },
  'money-write': { label: 'LEDGER', hue: '143,123,255' },
  // a commit he made on the Code screen; its Undo is the commit taken back
  'code-commit': { label: 'COMMIT', hue: '89,230,255' },
  'code-ship': { label: 'SHIP', hue: '89,230,255' },
  idea: { label: 'IDEA', hue: '143,123,255' },
  'idea-outline': { label: 'OUTLINE', hue: '143,123,255' },
  // an iCloud write must never wear a NOTE badge — name what approving does
  calendar: { label: 'CALENDAR', hue: '89,230,255' },
  'plan-note': { label: 'WEEK PLAN', hue: '224,178,106' },
  // 28 Dec 2026: every route a yes can take has a name. These wore "A route
  // Nova does not name" on his phone, on cards that changed his calories, his
  // training block and his taste (server/test/inboxWords.test.js holds the list
  // against fileDecision, so a new route cannot ship without one).
  'goal-target': { label: 'YOUR GOALS', hue: '224,178,106' },
  'training-block': { label: 'TRAINING BLOCK', hue: '89,230,255' },
  'injury-log': { label: 'INJURY LOG', hue: '255,122,122' },
  'exercise-resource': { label: 'FORM GUIDE', hue: '89,230,255' },
  'coach-learning': { label: 'COACH NOTE', hue: '224,178,106' },
  'paused-deficit': { label: 'CALORIE TARGET', hue: '255,122,217' },
  'earned-off': { label: 'CALORIE TARGET', hue: '255,122,217' },
  intake: { label: 'DAILY TARGETS', hue: '255,122,217' },
  taste: { label: 'YOUR TASTE', hue: '143,123,255' },
  repertoire: { label: 'REPERTOIRE', hue: '143,123,255' },
  preference: { label: 'STANDING RULE', hue: '89,230,255' },
  playbook: { label: 'PLAYBOOK', hue: '224,178,106' },
  'rotation-variant': { label: 'MEAL ROTATION', hue: '95,232,168' },
  'browse-commit': { label: 'ON A WEBSITE', hue: '89,230,255' },
  form: { label: 'FORM CHECK', hue: '89,230,255' },
  'profile-section': { label: 'ABOUT YOU', hue: '143,123,255' },
  act: { label: 'DO IT FOR YOU', hue: '89,230,255' },
  recipe: { label: 'RECIPE BANK', hue: '95,232,168' },
  stash: { label: 'STASH', hue: '224,178,106' },
  'routine-edit': { label: 'TRAIN EDIT', hue: '89,230,255' },
  // which day a training day falls on; unnamed here it wore a NOTE badge
  // (cupertino) and "A route Nova does not name" (summary) — 1 Nov 2026
  'schedule-edit': { label: 'TRAIN WEEK', hue: '89,230,255' },
  'meal-plan': { label: 'MEALS', hue: '95,232,168' },
  'progression-tune': { label: 'COACH TUNE', hue: '224,178,106' },
  'train-today': { label: 'TODAY ONLY', hue: '224,178,106' },
  'exercise-remap': { label: 'RE-FILED', hue: '89,230,255' },
  'exercise-rename': { label: 'RENAMED', hue: '89,230,255' },
  // a new lift's drafted muscle mapping: gold, because it waits on his check
  'exercise-audit': { label: 'MUSCLE AUDIT', hue: '224,178,106' },
  reminder: { label: 'REMINDER', hue: '89,230,255' },
  'skill-backlog': { label: 'SKILL IDEA', hue: '224,178,106' },
  // the pattern scout's proposal to make one kind of alert quieter (server/lib/alerts.js)
  'alert-tier': { label: 'QUIETER ALERTS', hue: '224,178,106' },
  'agent-mode': { label: 'TRUST LADDER', hue: '89,230,255' },
  profile: { label: 'ABOUT YOU', hue: '143,123,255' },
  'distill-apply': { label: 'DISTILL', hue: '95,232,168' },
  // the deep weave's receipt — approving already happened in the review UI; this badge is its undo handle
  'ingest-apply': { label: 'VAULT INGEST', hue: '224,178,106' },
  // approving writes TWO files — the badge says so
  'watch-note': { label: 'SOURCE + TRANSCRIPT', hue: '224,178,106' },
  // NOT A FILING AT ALL. Approving this spends more money and resumes work
  // that stopped mid-sentence; the badge must not wear a NOTE's clothes.
  continue: { label: 'PAUSED — YOUR CALL', hue: '224,178,106' },
  // the practice hue (--nv-or, 255,162,87 in the dark themes). A triplet, not
  // the token, because Tag draws `rgb(hue)` — the same contract as every row
  // above.
  'practice-skill': { label: 'PRACTICE PAGE', hue: '255,162,87' },
  'practice-session': { label: 'REHEARSAL', hue: '255,162,87' },
  'practice-status': { label: 'PRACTICE', hue: '255,162,87' },
};

// THE MODEL CHOICE GATE, scheduled-lane half — Pattern Scout/Distill's own
// weekly cron raises this instead of running, and it just needs a model tap
// (server/lib/modelChoice.js). No route/confidence badge fits a decision
// that files nothing itself, so it gets its own tiny meta table instead of
// ROUTE_META.
const MODEL_CHOICE_LANE_LABEL = { 'pattern-scout': 'PATTERN SCOUT', distill: 'DISTILL' };

// THESE ARE BOTH CALLERS AND CLICK HANDLERS, and that broke them silently.
//
// Called from the palette they get a string; wired straight to onClick they
// get a MouseEvent — which is not nullish, so `text ?? st.inboxInput` kept
// the EVENT and `.trim()` threw before a single request was made. RESEARCH,
// WATCH and WATCH + ANALYSE therefore did nothing at all when clicked, with
// no error he could see: he pressed the button and the app sat there.
// Reproduced in a real browser before fixing —
// "TypeError: (text ?? st.inboxInput).trim is not a function".
const asText = (v) => (typeof v === 'string' ? v : undefined);

const MODE_LADDER = [
  { value: 'review-all', label: 'Review everything', hint: 'Nova drafts the filing — you approve every one' },
  { value: 'auto-high', label: 'Auto-file high confidence', hint: 'sure things file themselves; doubts wait for you' },
  { value: 'auto-all', label: 'Auto-file everything', hint: 'full autonomy — history and undo keep the receipts' },
];

// A project's brief, as he needs it to say yes: name, kind, goal, the phases
// and what it may read. Code writes this from the validated brief.
function briefLines(b) {
  if (!b) return '';
  return [
    `${b.name} · ${b.kind}`,
    b.goal,
    b.done ? `Done looks like: ${b.done}` : '',
    (b.phases || []).length ? `Phases: ${(b.phases || []).map((ph, i) => `${i + 1}. ${ph.name}`).join('  ')}` : '',
    `Reads: ${(b.reads || []).length ? b.reads.join(', ') : 'nothing beyond who you are'}`,
  ].filter(Boolean).join('\n');
}

function payloadPreview(decision) {
  if (!decision) return '';
  if (decision.route === 'project-create') return briefLines(decision.payload?.brief);
  if (decision.route === 'project-stage') return `${decision.payload?.from} → ${decision.payload?.to}`;
  // the gate question already renders as item.reason — a preview line would
  // just repeat it (or, without this branch, print an empty " — ")
  if (decision.route === 'model-choice') return '';
  const p = decision.payload || {};
  // an item's amount and its provenance ride the preview — "~1.2kg Chicken breast", "Greek yoghurt (off-plan regular ×4)"
  if (decision.route === 'shopping') return (p.items || []).map((i) => `${i.amount ? `${i.amount} ` : ''}${i.name}${i.source ? ` (${i.source})` : ''}`).join(' · ');
  if (decision.route === 'todo') return (p.items || []).map((it) => (typeof it === 'string' ? it : `${it.text}${it.category ? ` #${it.category}` : ''}`)).join(' · ');
  if (decision.route === 'food') {
    if (p.slot) return `Mark today's ${p.slot} eaten — the planned meal, its real macros`;
    const m = p.macros || {};
    return `${p.name} — ${m.p}P · ${m.c}C · ${m.f}F · ${m.kcal} kcal`;
  }
  if (decision.route === 'journal') return p.text || '';
  if (decision.route === 'reminder') return `"${p.text}" — ${p.whenISO ? new Date(p.whenISO).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}`;
  if (decision.route === 'stash') return `${p.name} → ${p.category}${p.note ? ' — ' + p.note : ''}`;
  if (decision.route === 'routine-edit') return `${p.action === 'swap' ? `${p.removeName} → ${p.addName}` : p.action === 'add' ? `+ ${p.addName}` : p.action === 'remove' ? `− ${p.removeName}` : `${p.removeName} targets`} in ${p.routineName}${p.reason ? ' — ' + p.reason : ''}`;
  if (decision.route === 'taste') return p.text || '';
  if (decision.route === 'agent-mode') return `${p.target}: ${p.from} → ${p.to}`;
  if (decision.route === 'profile') return p.summary || '';
  if (decision.route === 'distill-apply' || decision.route === 'ingest-apply') return `${(p.paths || []).length} files: ${(p.paths || []).slice(0, 3).join(', ')}${(p.paths || []).length > 3 ? '…' : ''}`;
  if (decision.route === 'progression-tune') return `${p.exerciseName}: ${[p.hold ? 'hold progressions' : null, p.stepKg != null ? `step ${p.stepKg}kg` : null, p.repStep != null ? `+${p.repStep} rep` : null, p.focus ? `focus — ${p.focus}` : null].filter(Boolean).join(', ')}${p.reason ? ' — ' + p.reason : ''}`;
  if (decision.route === 'idea') return `${p.title} — ${p.hook} (${p.format})`;
  if (decision.route === 'idea-outline') return (p.text || '').slice(0, 200);
  if (decision.route === 'expense') return `${p.merchant} ${p.amount < 0 ? '−' : '+'}$${Math.abs(p.amount).toFixed(2)}${p.category ? ` · ${p.category}` : ''}`;
  if (decision.route === 'money-import') {
    const list = p.transactions || [];
    const shown = list.slice(0, 4).map((t) => `${t.merchant} ${t.amount < 0 ? '−' : '+'}$${Math.abs(t.amount).toFixed(2)}`).join(' · ');
    return list.length > 4 ? `${shown} · +${list.length - 4} more` : shown;
  }
  if (decision.route === 'calendar') {
    const when = (iso) => iso ? new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
    if (p.action === 'move') return `${p.label}: ${when(p.oldStart)} → ${when(p.newStart)}`;
    if (p.action === 'delete') return `remove ${p.label} (${when(p.startISO)})`;
    return `${p.title} — ${when(p.start)}${p.calendarName ? ` · ${p.calendarName}` : ''}`;
  }
  if (decision.route === 'recipe') {
    // null = filed with its macros not set (a reel that gave none) — said, never "undefinedP"
    if (!p.macros) return `${p.name} — macros not set yet → ${p.category || 'recipe bank'}`;
    const m = p.macros;
    return `${p.name} — ${m.p}P · ${m.c}C · ${m.f}F · ${m.kcal} kcal → ${p.category || 'recipe bank'}`;
  }
  return [p.title, p.body].filter(Boolean).join(' — ');
}

// The FULL filing, for the tap-to-expand view — what approving will actually
// write, uncompressed. Routes whose preview already carries everything fall
// back to it; the text-bearing routes get their whole payload.
function fullPayload(decision) {
  if (!decision) return '';
  if (decision.route === 'project-create') return briefLines(decision.payload?.brief);
  const p = decision.payload || {};
  const route = decision.route;
  if (route === 'journal') return [p.text, p.label && `— filed under ${p.category || 'personal'} · ${p.label}`].filter(Boolean).join('\n');
  if (route === 'plan-note') return p.text || '';
  if (route === 'note' || route === 'watch-note') return [p.title, p.body].filter(Boolean).join('\n\n');
  if (route === 'idea-outline') return p.text || '';
  if (route === 'idea') return [p.title, p.hook, p.format ? `format: ${p.format}` : null].filter(Boolean).join('\n');
  if (route === 'todo') return (p.items || []).map((it) => (typeof it === 'string' ? `• ${it}` : `• ${it.text}${it.category ? `  #${it.category}` : ''}`)).join('\n');
  if (route === 'shopping') return (p.items || []).map((i) => `• ${i.amount ? `${i.amount} ` : ''}${i.name}${i.category ? `  (${i.category})` : ''}${i.source ? `  — ${i.source}` : ''}`).join('\n');
  if (route === 'preference') return p.rule || '';
  if (route === 'taste') return [p.text, p.url].filter(Boolean).join('\n');
  if (route === 'stash') return [p.name, p.url, p.category && `→ ${p.category}`, p.note].filter(Boolean).join('\n');
  return payloadPreview(decision);
}

// WHO SAYS IT (28 Dec 2026): "You typed it" is only for what he typed. A
// record with no kind label used to fall through to TYPED whoever wrote it.
const HIS_OWN = new Set(['text', 'typed', 'capture', 'shortcut', 'telegram', 'share']);
const MADE_BY = { scout: 'SCOUT', 'fuel-paused': 'CHEF', 'fuel-review': 'CHEF', chef: 'CHEF', 'chef-and-coach': 'CHEF AND COACH', guardian: 'GUARDIAN', librarian: 'LIBRARIAN', reminders: 'REMINDERS', wishlist: 'WISHLIST' };
function sourceOf(r) {
  if (r.kind === 'taste' && Array.isArray(r.evidence)) return 'NOVA';
  if (SOURCE_LABEL[r.kind]) return SOURCE_LABEL[r.kind];
  if (r.source === 'coach') return 'COACH';
  if (r.source === 'voice') return 'VOICE';
  if (!r.source || HIS_OWN.has(r.source)) return 'TYPED';
  return MADE_BY[r.source] || 'NOVA';
}

const PREVIEW_CLAMP = 220;

// Memoized per ISO string: this runs for EVERY history record on EVERY
// render (up to ~400), and the un-cached toLocaleDateString inside it was
// 10.7ms/render on real data — most of the app's entire render cost (see
// fmt.js). The label only changes when the calendar day rolls over, so the
// cache carries a day stamp and empties itself at midnight.
const timeLabelCache = new Map();
let timeLabelDay = '';
function timeLabel(iso) {
  if (!iso) return '';
  const today = new Date().toDateString();
  if (today !== timeLabelDay) { timeLabelCache.clear(); timeLabelDay = today; }
  const hit = timeLabelCache.get(iso);
  if (hit !== undefined) return hit;
  const d = new Date(iso);
  const sameDay = d.toDateString() === today;
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const out = sameDay ? hm : dtf('en-GB', { day: '2-digit', month: 'short' }).format(d) + ' ' + hm;
  timeLabelCache.set(iso, out);
  return out;
}

// The generalized proposal engine — every nudge is grounded in real history,
// names its evidence, and only ever PROPOSES; you accept or skip. One
// computation covers the inbox trust ladder, the dispatch ladder, and the
// compost loop. Each proposal carries a stable key so a skip sticks until
// the underlying evidence changes.
function computeProposals(app, st, items, dispatch, compost) {
  const out = [];
  const mode = st.inboxMode;
  const captures = items.filter((r) => !r.kind); // plain captures only
  const resolved = captures.filter((r) => ['filed', 'discarded', 'undone'].includes(r.status));

  // inbox ladder: promote after a clean approval streak
  if (mode === 'auto-high') {
    const reviewed = resolved.filter((r) => r.auto === false || r.status === 'discarded');
    const recent = reviewed.slice(0, 8);
    if (recent.length >= 8 && recent.every((r) => r.status === 'filed' && r.auto === false)) {
      out.push({
        key: `inbox-auto-all@${recent[0].id}`,
        text: `You've approved Nova's last ${recent.length} review calls without changing a thing — let it file everything on its own?`,
        acceptLabel: 'Accept',
        accept: () => app.setInboxMode('auto-all'),
      });
    }
  }
  // inbox ladder: step back after an undo streak
  if (mode === 'auto-all') {
    const autoFiled = resolved.filter((r) => r.auto === true).slice(0, 10);
    const undone = autoFiled.filter((r) => r.status === 'undone').length;
    if (autoFiled.length >= 5 && undone >= 2) {
      out.push({
        key: `inbox-auto-high@${autoFiled[0].id}`,
        text: `${undone} of Nova's last ${autoFiled.length} auto-filings had to be undone — step back to reviewing the uncertain ones?`,
        acceptLabel: 'Accept',
        accept: () => app.setInboxMode('auto-high'),
      });
    }
  }

  // dispatch ladder, per slot: promote to auto after an approval streak,
  // propose pausing after a discard streak
  for (const slot of ['morning', 'evening', 'weekly']) {
    if (dispatch?.config?.[slot]?.mode !== 'draft') continue;
    const name = slot === 'evening' ? 'evening debriefs' : slot === 'weekly' ? 'weekly reviews' : 'morning dispatches';
    const recent = items
      .filter((r) => r.kind === 'dispatch' && (r.slot || 'morning') === slot && ['filed', 'discarded', 'undone'].includes(r.status))
      .slice(0, 3);
    if (recent.length >= 3 && recent.every((r) => r.status === 'filed' && r.auto === false)) {
      out.push({
        key: `dispatch-${slot}-auto@${recent[0].id}`,
        text: `You've approved the last ${recent.length} ${name} as drafted — let them file straight into the journal?`,
        acceptLabel: 'Accept',
        accept: () => app.setDispatchConfig(slot, { mode: 'auto' }),
      });
    }
    if (recent.length >= 3 && recent.every((r) => r.status === 'discarded')) {
      out.push({
        key: `dispatch-${slot}-off@${recent[0].id}`,
        text: `The last ${recent.length} ${name} were discarded unread — pause the loop?`,
        acceptLabel: 'Pause it',
        accept: () => app.setDispatchConfig(slot, { mode: 'off' }),
      });
    }
  }

  // Coach's evening training nudges — one at most. Priority: today's
  // scheduled session went unlogged (rescue); otherwise a LAPSED streak
  // (momentum that stopped on rest-adjacent days). Nudge only — accepting
  // opens Train; a skip holds for tonight and re-arms tomorrow.
  const training = dispatch?.training;
  const now = new Date();
  const dayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (now.getHours() >= 18 && training && !training.loggedToday) {
    if (training.scheduledName) {
      out.push({
        key: `rescue@${dayKey}`,
        text: `${training.scheduledName} was on today's schedule and nothing's logged yet — a shortened session still counts.`,
        acceptLabel: 'Open Train',
        accept: () => { app.navigate('workouts'); app.dismissInboxProposal(`rescue@${dayKey}`); },
      });
    } else {
      const lastDate = st.liveStreaks?.lastWorkoutDate;
      const daysSince = lastDate ? Math.round((new Date(dayKey) - new Date(lastDate)) / 86400000) : null;
      if (daysSince != null && daysSince >= 3 && daysSince <= 7) {
        out.push({
          key: `streak-lapse@${dayKey}`,
          text: `No session in ${daysSince} days (last: ${lastDate}) — momentum is easier kept than rebuilt. A Quick Session fits any window.`,
          acceptLabel: 'Open Train',
          accept: () => { app.navigate('workouts'); app.dismissInboxProposal(`streak-lapse@${dayKey}`); },
        });
      }
    }
  }

  // Calendar follow-ups — task-like events get an evening "did it happen?"
  // (Hayden: "I don't always follow my calendar exactly"). Done files a
  // journal receipt; Move to To-Do carries it forward; Skip lets it go.
  const TASK_HINTS = ['meal prep', 'prep', 'cook', 'clean', 'laundry', 'groceries', 'grocery', 'shopping', 'errand', 'organise', 'organize', 'admin', 'wash', 'tidy', 'pick up', 'drop off', 'book ', 'call ', 'pay ', 'renew', 'study', 'review notes'];
  // five unanswered in a row and Nova stops asking, here as on the server
  // (server/lib/inboxPolicy.js quietQuestions, handed over with the Inbox)
  if (now.getHours() >= 18 && Array.isArray(st.liveCalendar) && !(app._inboxQuiet || []).includes('followup')) {
    // a follow-up record for the event — answered, dismissed, or the server's
    // own pending question (lib/followUps.js) — means the live proposal
    // stands down: the record on the Inbox list is the one question
    const answeredToday = new Set(
      items.filter((r) => r.kind === 'followup' && r.createdAt && new Date(r.createdAt).toDateString() === now.toDateString())
        .map((r) => (r.decision?.payload?.eventLabel || (r.text || '').replace(/^✓ /, '').replace(/^Did “(.*)” happen\??$/, '$1')).toLowerCase()),
    );
    const openTodos = new Set((st.liveTodos?.items || []).filter((t) => !t.checked).map((t) => t.text.toLowerCase()));
    for (const ev of st.liveCalendar) {
      const label = (ev.label || '').trim();
      if (!label) continue;
      const lower = ` ${label.toLowerCase()} `;
      if (!TASK_HINTS.some((h) => lower.includes(h))) continue;
      if (answeredToday.has(label.toLowerCase()) || openTodos.has(label.toLowerCase())) continue;
      const key = `followup@${dayKey}@${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      out.push({
        key,
        text: `“${label}” was on today's calendar${ev.time ? ` at ${ev.time}` : ''} — did it actually happen?`,
        acceptLabel: 'Done ✓',
        accept: () => app.answerFollowupDone(label, ev.time || '', key),
        altLabel: 'Move to To-Do',
        alt: () => app.moveFollowupToTodo(label, key),
      });
    }
  }

  // compost: proposals sitting unactioned for over a week deserve one nudge
  const openCompost = (compost?.proposals || []).filter((p) => p.status === 'open');
  if (openCompost.length) {
    const oldest = openCompost.reduce((a, b) => (a.createdAt < b.createdAt ? a : b));
    if (Date.now() - new Date(oldest.createdAt).getTime() > 7 * 24 * 60 * 60 * 1000) {
      out.push({
        key: `compost-waiting@${oldest.id}`,
        text: `${openCompost.length} compost proposal${openCompost.length === 1 ? ' has' : 's have'} been waiting over a week — worth a minute below.`,
        acceptLabel: 'Fair',
        accept: () => app.dismissInboxProposal(`compost-waiting@${oldest.id}`),
      });
    }
  }

  return out;
}

// Who sorted a record, as the meta line's phrase; '' when Claude sorted it
// in the ordinary way or code did. Pure + exported for tests. The reason is
// the server's own words (lib/textLane.js escalate), first letter lower-cased
// unless it opens on a proper noun, as providerNote does for the chat.
export function inboxProviderNote(r) {
  if (r?.provider === 'claude' && r.escalated === true) {
    const why = typeof r.escalationReason === 'string' ? r.escalationReason.trim().replace(/[.\s]+$/, '') : '';
    const phrase = !why || /^(Claude|Nova|Anthropic|Ollama|I)\b/.test(why) ? why : why.charAt(0).toLowerCase() + why.slice(1);
    return `sorted by Claude${phrase ? ` · ${phrase}` : ''}`;
  }
  if (r?.provider === 'local') return `sorted on this Mac${r.model === 'apple:on-device' ? " · Apple's model" : ''}${r.fallback ? ' · Claude was out of usage' : ''}`;
  return '';
}

// the "Also file to my library" line on a project watch's card, or null
export function libraryFlagOf(r, items, app, st = {}) {
  if (!r || r.kind !== 'video' || !r.projectId || r.status !== 'filed' || r.libraryWorthy?.yes !== true || !r.libraryWorthy.reason) return null;
  const lib = r.libraryRecordId ? (items || []).find((x) => x.id === r.libraryRecordId) : null;
  const done = !!(lib && lib.status === 'filed');
  return {
    reason: r.libraryWorthy.reason,
    done,
    where: done ? (lib.destination || 'your library') : '',
    busy: !!(st.inboxActionBusy || {})[`lib:${r.id}`],
    run: done ? null : () => app.fileProjectWatchToLibrary(r.id),
  };
}

// a filed project research or project watch card can be talked through
export function tellMeOf(r, app) {
  if (!r?.projectId || r.status !== 'filed') return null;
  if (r.kind !== 'project-research' && !(r.kind === 'video' && r.decision?.route === 'project-watch-note')) return null;
  return () => app.tellMeAbout(r.projectId, r.id);
}

// THE REBUILD'S WEEK, as the group card draws it: each day, what it holds
// after the rebuild, how many lifts the rebuild puts in it, and whether the
// rebuild changes it. Unchanged days read from his schedule; unknown says
// nothing rather than "Rest".
const WEEKDAY = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export function rebuildWeek(members = [], schedule = {}, routines = []) {
  const k = (x) => String(x || '').trim().toLowerCase();
  const p = (r) => r?.decision?.payload || {};
  const lifts = new Map();
  for (const r of members) if (r?.decision?.route === 'routine-edit' && p(r).action === 'add') lifts.set(k(p(r).routineName), (lifts.get(k(p(r).routineName)) || 0) + 1);
  const known = Array.isArray(routines) && routines.length > 0;
  return WEEKDAY.map((d) => {
    const ch = members.find((r) => r?.decision?.route === 'schedule-edit' && k(p(r).day) === d);
    const id = schedule?.[d];
    const now = !known ? '' : !id ? 'Rest' : id === 'active-rest' ? 'Active rest' : (routines.find((x) => x.id === id)?.name || '');
    const after = ch ? (!p(ch).routineId ? 'Rest' : p(ch).routineId === 'active-rest' ? 'Active rest' : p(ch).routineName || '') : now;
    const n = lifts.get(k(after)) || 0;
    return { day: d.slice(0, 1).toUpperCase() + d.slice(1, 3), after, before: ch ? (p(ch).beforeName || now) : '', changes: !!ch, lifts: n };
  });
}

export function valsInbox(app, ctx) {
  const st = app.state;
  const { demoMode, isOffline } = ctx;

  const inbox = st.liveInbox;
  const items = inbox?.items || [];
  const pendingCount = inbox ? items.filter((r) => r.status === 'pending').length : 0;
  // NEW is pending and not yet seen (the third verb) — a second number, never
  // a replacement: "waiting for your call" keeps meaning pending everywhere
  const newCount = inbox ? items.filter((r) => r.status === 'pending' && !r.seenAt).length : 0;

  Object.assign(ctx, { inboxPendingCount: pendingCount, inboxNewCount: newCount });
  const practiceShelf = st.livePractice?.skills || [];

  const mkItem = (r) => {
    const words = inboxWords(r);
    // a kind with its own words opens to them; a filing opens to its payload
    const full = unmark(words?.body || fullPayload(r.decision) || readableBody(r));
    const preview = payloadPreview(r.decision);
    const expanded = !!(st.inboxExpanded || {})[r.id];
    // WHAT APPROVE DOES, FIRST AND IN HIS COLOUR. His report, 21 Sep: "I
    // don't actually know what will change or occur after I have clicked
    // approved on something in my inbox." The server now writes that sentence
    // onto the decision (`reason`, starting "Approve ="); a reason that says
    // it leads the card instead of sitting under the body in 62% ink.
    const rawReason = r.decision?.reason || '';
    const saysWhat = /^approve\s*=/i.test(rawReason.trim());
    // THE CONTINUE CARD IS GONE (23 Sep 2026, his instruction that no job carries
    // a cap). Research used to stop at a dollar limit and ask him whether to spend
    // more; nothing writes that route now, so the card cannot be made. The flag is
    // kept as a constant false rather than threaded away, because Inbox.jsx reads
    // it and the two must change together or not at all.
    const isContinue = false;
    // A PLAN AND A REPORT ARE LONG. Both used to spill 220 characters of body
    // under the title before he had read a word of what the card was for.
    const longForm = r.kind === 'plan' ? (r.finishedAt ? 'Read the report' : 'Read the plan')
      : (r.kind === 'coach-review' || r.kind === 'research' || isContinue) ? 'Read the report'
        : null;
    return {
    id: r.id,
    kind: r.kind || null,
    // a practice record opens where it lives: the room, with its skill open
    open: practiceSlugOf(r, practiceShelf) !== undefined ? () => app.openPracticeRoom(practiceSlugOf(r, practiceShelf)) : () => app.openCapture(r.id),
    openPractice: practiceSlugOf(r, practiceShelf) !== undefined && ['filed', 'pending'].includes(r.status) ? () => app.openPracticeRoom(practiceSlugOf(r, practiceShelf)) : null,
    text: r.text,
    time: timeLabel(r.createdAt),
    // the raw stamp too: `time` is a label ("2h ago"), and counting what
    // landed TODAY needs a date, not a phrase
    at: r.filedAt || r.updatedAt || r.createdAt || null,
    // tap-to-expand: collapsed shows a clamped preview; expanded shows what
    // he actually captured AND exactly what approving will file
    expanded,
    // a pending card always opens: its plain meaning is never blank (1 Nov 2026)
    canExpand: !!(full || r.text) || r.status === 'pending',
    // WHAT THIS MEANS, in plain words, written by code from the record's own
    // fields (src/plainMeaning.js), for every card in both idioms
    meaning: plainMeaning(r),
    full,
    captured: r.text || '',
    previewShort: preview.length > PREVIEW_CLAMP ? `${preview.slice(0, PREVIEW_CLAMP)}…` : preview,
    toggleExpand: () => app.toggleInboxExpand(r.id),
    // a Coach card carries no kind of its own, only source 'coach'; it used to
    // fall through to TYPED and read "You typed it" on his phone (1 Nov 2026)
    source: sourceOf(r),
    // HONESTY: a record a lane ran on this Mac says so, in the meta line. The
    // server stamps provider 'local' (and fallback when Claude was out of usage).
    // Since 27 Oct (local first), a record Claude sorted because this Mac could
    // not says that too: provider 'claude', escalated, and escalationReason
    // (server/lib/textLane.js laneVia). An ordinary Claude sort says nothing.
    localNote: inboxProviderNote(r),
    status: r.status,
    route: PRACTICE_KINDS.has(r.kind) ? ROUTE_META[r.kind] : r.decision ? (r.dryRun && ROUTE_META[r.decision.route] && /^project-/.test(r.decision.route) ? { ...ROUTE_META[r.decision.route], label: `${ROUTE_META[r.decision.route].label} · DRY RUN` } : (ROUTE_META[r.decision.route] || ROUTE_META.note)) : null,
    confidence: r.decision?.confidence || null,
    // the two halves of what used to be one `reason` line: the promise about
    // approving leads the card, anything else stays where it was
    approveLine: saysWhat ? rawReason : '',
    reason: words?.reason || (saysWhat ? '' : rawReason),
    // THE TL;DR — derived by code from the shape the record already has
    // (src/tldr.js): the verdict line and the numbered changes for a report
    // or a brief, the one line a Coach flag already is, nothing for a bare
    // capture. His ask, 21 Sep: "a succinct summary of the key actionable
    // steps or information that is an absolute must to know."
    tldr: tldrFor(r),
    isContinue,
    // the money, plainly, from the record's own payload — never estimated here
    spentUsd: null,        // was the spend that tripped a cap; there are no caps
    nextBudgetUsd: null,   // was the next cap offered; there are none
    approveLabel: isContinue ? 'Continue' : r.kind === 'code-ship' ? 'Ship it' : r.kind === 'project-brief' ? (r.dryRun ? 'Create it · dry run' : 'Create it') : 'Approve & file',
    // a change the Builder made: files, checks, the Breaker, the diff and,
    // once he taps Ship it, the steps code takes (lib/codeShip.js)
    ship: r.kind === 'code-ship' ? {
      files: r.decision?.payload?.files || [],
      gates: r.shipGates || r.decision?.payload?.gates || {},
      breaker: r.decision?.payload?.breaker || '',
      diff: r.decision?.payload?.diff || '',
      steps: r.shipSteps || [],
      undoSteps: r.undoSteps || [],
      shipping: r.status === 'shipping',
      refresh: () => app.refreshInbox(),
    } : null,
    discardLabel: isContinue ? 'Stop here' : 'Discard',
    // the disclosure's own words: "see what gets filed" is wrong for a report
    expandLabel: longForm || (r.status === 'pending' ? 'What this means' : 'See what gets filed'),
    // …and a long body does not also get dumped as a 220-character preview
    longForm: !!longForm,
    // a daily review's 1–3 adjustments as markable rows — done / not today
    // write onto the record (POST /inbox/:id/priority dispatches by kind) and
    // tomorrow's review quotes the marks; shown while the review is live
    adjustments: r.kind === 'review' && Array.isArray(r.decision?.payload?.adjustments) && r.decision.payload.adjustments.length && ['pending', 'filed'].includes(r.status)
      ? r.decision.payload.adjustments.map((a, i) => ({
        text: a.do, why: a.why || '', outcome: a.outcome || null,
        mark: (o) => app.setPlanOutcome(r.id, i, a.outcome === o ? null : o, { was: a.outcome || null, label: a.do || '' }),
      }))
      : null,
    // a bare slice(0, 60) cut mid-word and left no ellipsis, so a clipped
    // title read as a rendering fault rather than a clamp (his report, 4 Sep)
    title: words?.title || r.decision?.title || clampWords(r.text, 60),
    // there is more to it than the card holds: the reader sheet opens on it
    readable: canRead(r),
    hasWords: !!words,
    preview: payloadPreview(r.decision),
    destination: r.destination || null,
    auto: !!r.auto,
    // kept on the record and written nowhere, so there is nothing to undo; a
    // brief that rested can still go into his vault (server canStillFile)
    notice: !!r.notice,
    autoReason: r.auto ? (r.autoReason || '') : '',
    canSave: r.status === 'filed' && !!r.notice && r.kept === 'report' && !!r.decision?.route && !r.undoData,
    error: r.error || null,
    undoSummary: r.undoSummary || null,
    busy: !!st.inboxActionBusy[r.id],
    // 'approve' | 'discard' while the card is leaving (finding 13): the
    // screen plays the fall in that verdict's colour before the row goes
    leaving: (st.inboxLeaving || {})[r.id] || null,
    // a pain check he said no to (or undid) can be asked again (15 Nov 2026)
    canUndo: (r.status === 'filed' && !!r.undoData) || (r.kind === 'pain-check' && (r.status === 'undone' || (r.status === 'discarded' && !r.expired && r.reason !== 'retried'))),
    canDiscard: r.status === 'error', // errored records need an exit — they used to be unkillable
    // retry only where the record still carries its full input: a capture's
    // text, a research question, or a video URL. Scheduled drafts re-run on
    // their own.
    canRetry: r.status === 'error' && (!r.kind || r.kind === 'research' || r.kind === 'project-research' || r.kind === 'project-job' || r.kind === 'video' || r.kind === 'study' || r.kind === 'briefing' || r.kind === 'paper' || r.kind === 'repertoire'
      // his 31 Oct report: a failed Weave, recipe import or Wishlist add showed only Dismiss. The server retries each of these (inbox.js retryRecord).
      || (r.kind === 'ingest' && !!r.ingestRetry) || r.kind === 'recipe-video' || r.kind === 'recipe-scan' || r.kind === 'wishlist'
      // a failed build carries its whole brief (server/lib/builder.js retryBuild)
      || (r.kind === 'build' && !!r.buildBrief))
      // a plan that finished with a failed step runs that step again (1 Nov:
      // his mockup step failed and the card offered no way back)
      || planCanRetry(r),
    approve: () => app.inboxAction(r.id, 'approve'),
    // seen: looked at, not decided. A toggle, so a slip is one tap back.
    seen: !!r.seenAt,
    markSeen: r.status === 'pending' ? () => app.inboxSeen(r.id, !r.seenAt) : null,
    // Declining COACH advice asks why — the reason rides the record so the
    // Coach learns from it (and never re-asks). Everything else discards
    // in one tap, same as always.
    ...(() => {
      const COACH_ADVICE = new Set(['progression-tune', 'routine-edit', 'injury-log', 'goal-target', 'training-block']);
      const isAdvice = COACH_ADVICE.has(r.decision?.route) || r.kind === 'fuel-cross';
      // A training check's dismiss is one of four realities, each consumed on
      // the server (server/lib/trainingCheck.js TRAINING_CHECK_REASONS — the
      // same four strings; a shared format).
      const isTrainingCheck = r.kind === 'training-check';
      // A discarded review is the loudest feedback the flagship gets — ask
      // why once; tomorrow's review reads the reason (dailyReview.js
      // yesterday-review section).
      const isReview = r.kind === 'review';
      // a declined day plan steers tomorrow's planner (planToday.js
      // yesterday-plan section quotes the reason)
      const isPlan = r.kind === 'plan-today';
      const asking = st.inboxAskWhy === r.id;
      return {
        // whether ✕ asks for a reason before it discards (the summary Inbox
        // leaves its receipt for the answer, not for the question)
        asksWhy: isAdvice || isTrainingCheck || isReview || isPlan,
        discard: () => (isAdvice || isTrainingCheck || isReview || isPlan ? app.setState({ inboxAskWhy: r.id, inboxWhyText: '' }) : app.inboxAction(r.id, 'discard')),
        askingWhy: asking,
        whyTitle: isTrainingCheck ? 'WHAT HAPPENED? — ONE TAP KEEPS THE RECORD STRAIGHT'
          : isReview ? "WHY PASS? — TOMORROW'S REVIEW READS THIS"
            : isPlan ? "WHY PASS? — TOMORROW'S PLAN READS THIS"
              : 'WHY PASS? — THE COACH LEARNS FROM THIS',
        whyChips: asking
          ? (isTrainingCheck
            ? ["Didn't happen", 'Swapped for active rest', 'Doing it tonight', 'Logged elsewhere']
            : isReview
              ? ['Off-base', 'Already knew', 'Not actionable', 'Too busy today']
              : isPlan
                ? ['Too ambitious', 'Wrong focus', 'Already planned', 'Not today']
                : COACH_DECLINE_REASONS)
          : null,
        whyText: asking ? (st.inboxWhyText || '') : '',
        onWhyText: (e) => app.setState({ inboxWhyText: typeof e === 'string' ? e : e.target.value }),
        submitWhy: (reason) => { app.setState({ inboxAskWhy: null, inboxWhyText: '' }); app.inboxAction(r.id, 'discard', (reason || st.inboxWhyText || '').trim() || undefined); },
        cancelWhy: () => app.setState({ inboxAskWhy: null, inboxWhyText: '' }),
      };
    })(),
    undo: () => app.inboxAction(r.id, r.kind === 'pain-check' && r.status !== 'filed' ? 'reopen' : 'undo'),
    retry: () => app.inboxAction(r.id, 'retry'),
    // a watched video can always go deeper — the full concept weave, from
    // the pending question or after it's filed
    // the Librarian's gap → the Researcher, one tap: the accepted read-next
    // names a concept; the best-regarded books on it are a research brief
    // away, and from that brief the Library's add-book flow is one step
    researchBooks: r.kind === 'read-next' && r.meta?.concept && ['pending', 'filed'].includes(r.status)
      ? () => app.startResearch(`The best-regarded books on ${r.meta.concept} — which one should someone with a strong training and self-improvement bent read first, and why? Cite each recommendation.`)
      : null,
    // a briefing is READ or PLAYED, not skimmed in a card — the card is a door
    openBriefing: r.kind === 'briefing' && ['pending', 'filed', 'classifying'].includes(r.status) ? () => app.openBriefing(r.id) : null,
    // never for a project's video: the weave writes his LIBRARY, and a project
    // watch reaches the library only through "Also file to my library"
    deepAnalyse: r.kind === 'video' && !r.projectId && r.decision?.payload?.url && ['pending', 'filed'].includes(r.status)
      ? () => app.startVideoDeepIngest(r.decision.payload.url)
      : null,
    // ANALYSED — the MARKER, which is not the same thing as deepAnalyse (that
    // is the weave BUTTON, and only a video has one). A lane that genuinely
    // read its source records it on the record itself, from the coverage
    // receipt; the video rule stays for the Watcher, which predates the flag.
    // valsMission carries this same expression, so the strip and the Home card
    // cannot drift into disagreeing about what "analysed" means.
    analysed: !!(r.analysed || (r.kind === 'video' && r.decision?.payload?.url)),
    // PROJECTS phase 2: Nova's flag that a project's video would belong in his
    // library too. Code decides it is shown (a filed project watch, a validated
    // yes with a reason); only his tap files it, as its own record with its own undo.
    libraryFlag: libraryFlagOf(r, items, app, st),
    // "Tell me": the card's document into the project's thread, spoken (App.tellMeAbout)
    tellMe: tellMeOf(r, app),

    // THE MODEL CHOICE GATE, scheduled-lane half — this card doesn't file
    // anything of its own, so it swaps the usual approve/discard for a model
    // tap (discard still works normally underneath — it's the generic
    // "skip this week" path, unchanged).
    isModelChoice: r.kind === 'model-choice',
    modelChoiceLabel: r.kind === 'model-choice' ? (MODEL_CHOICE_LANE_LABEL[r.decision?.payload?.lane] || r.decision?.payload?.lane) : null,
    pickOpus: r.kind === 'model-choice' ? () => app.pickModelChoice(r.id, 'opus') : null,
    // keep = the board's model for the lane, named on the button (25 Sep)
    pickSonnet: r.kind === 'model-choice' ? () => app.pickModelChoice(r.id, 'keep') : null,
    keepLabel: r.kind === 'model-choice' ? (r.decision?.payload?.keepLabel || 'Usual model') : null,
    };
  };

  // MEMOIZED on input identity: building ~300 rich item objects (payload
  // previews, closures, time labels) cost ~4ms on EVERY render — including
  // every keystroke in an unrelated composer, because renderVals computes
  // all domains. The mapping only actually changes when one of these five
  // state slices changes identity (plus the day, for timeLabel's today/date
  // split), so everything else reuses the previous arrays untouched. The
  // closures stay valid across reuse: they capture `app` (stable) and `r`
  // (owned by st.liveInbox, part of the key).
  const itemsKey = [items, st.inboxExpanded, st.inboxActionBusy, st.inboxAskWhy, st.inboxWhyText, new Date().toDateString()];
  let mapped = app._inboxItemsMemo;
  if (!mapped || mapped.key.length !== itemsKey.length || mapped.key.some((k, i) => k !== itemsKey[i])) {
    mapped = {
      key: itemsKey,
      pending: items.filter((r) => r.status === 'pending').map(mkItem),
      history: items.filter((r) => r.status !== 'pending').map(mkItem),
    };
    app._inboxItemsMemo = mapped;
  }
  const pendingItems = mapped.pending;
  // KEPT IN MIND WITHOUT ASKING (mockup 146 frame 7): counted from the same
  // records the filed list shows; "See" narrows that list to exactly them
  const kept = keptInMind(inbox?.items || [], Date.now());
  const keptText = keptLine(kept);
  const keptOnly = !!st.inboxKeptOnly && kept.ids.size > 0;
  const historyItems = keptOnly ? mapped.history.filter((h) => kept.ids.has(h.id)) : mapped.history;

  // WHAT WAITS ON WHAT, AND THE COACH'S REBUILDS AS ONE DECISION (1 Nov 2026,
  // src/inboxGroups.js). A change aimed at a training day another card
  // creates waits for that card; it is only judged once his program has
  // loaded (before that nothing is claimed). A rebuild's cards are one group
  // card in both idioms, applied or discarded through the per-record routes.
  const routinesKnown = Array.isArray(st.liveWorkoutRoutines) && st.liveWorkoutRoutines.length > 0;
  const dayNames = [...(st.liveWorkoutRoutines || []).map((r) => r.name), ...filedDayNames(items)];
  const inboxWaiting = {};
  if (routinesKnown) {
    for (const r of items) {
      const w = r.status === 'pending' ? waitingOn(r, { routineNames: dayNames, records: items }) : null;
      if (w) inboxWaiting[r.id] = w;
    }
  }
  const pendingById = new Map(pendingItems.map((i) => [i.id, i]));
  const inboxGroups = rebuildGroups(items).map((g) => {
    const { order, blocked } = applyOrder(g.members, routinesKnown ? dayNames : g.members.filter((r) => r.decision?.payload?.action === 'create').map((r) => r.decision.payload.routineName));
    const titleOf = (id) => memberTitle(g.members.find((r) => r.id === id));
    const run = (st.inboxGroupRun || {})[g.key] || null;
    const confirm = st.inboxGroupConfirm?.key === g.key ? st.inboxGroupConfirm.kind : null;
    const n = g.ids.length;
    const setConfirm = (kind) => app.setState({ inboxGroupConfirm: kind ? { key: g.key, kind } : null });
    const after = (r) => { if (r) app.toastMsg?.(groupRunLine(r, titleOf)); };
    const blockedIds = new Set(blocked.map((b) => b.id));
    return {
      key: g.key,
      count: n,
      memberIds: g.ids,
      title: "Coach's program rebuild",
      headline: `Coach's program rebuild · ${n} change${n === 1 ? '' : 's'}`,
      summary: groupSummary(g.members),
      captured: g.text,
      time: pendingById.get(g.ids[0])?.time || '',
      at: g.members[0]?.createdAt || null,
      week: rebuildWeek(g.members, st.liveWorkoutSchedule, st.liveWorkoutRoutines),
      members: [...order, ...blocked.map((b) => b.id)].map((id) => {
        const it = pendingById.get(id);
        return {
          id, title: titleOf(id), meaning: it?.meaning || '',
          // handled alone, a lift still waits for its day's card (filed first by Apply all)
          waiting: inboxWaiting[id] || null,
          blocked: blockedIds.has(id) ? blocked.find((b) => b.id === id) : null,
          item: it || null,
        };
      }),
      order,
      blocked,
      open: !!(st.inboxGroupOpen || {})[g.key],
      toggleOpen: () => app.setState((s) => ({ inboxGroupOpen: { ...(s.inboxGroupOpen || {}), [g.key]: !(s.inboxGroupOpen || {})[g.key] } })),
      confirm,
      applyLabel: blocked.length ? `Apply ${order.length} of ${n}` : `Apply all ${n}`,
      confirmQ: blocked.length
        ? `Apply ${order.length} of the ${n} changes to your program? ${blocked.length} cannot go in: ${blocked.map((b) => titleOf(b.id)).join('; ')}.`
        : `Apply all ${n} changes to your program?`,
      orderNote: 'New days first, then the week, then the lifts. Each one can be undone on its own in Filed.',
      askApply: () => setConfirm('apply'),
      askDiscard: () => setConfirm('discard'),
      cancel: () => setConfirm(null),
      apply: () => { setConfirm(null); return runInboxGroup(app, { key: g.key, ids: order, kind: 'approve' }).then(after); },
      reasons: COACH_DECLINE_REASONS,
      discard: (reason) => { setConfirm(null); return runInboxGroup(app, { key: g.key, ids: g.ids, kind: 'discard', reason: reason || undefined }).then(after); },
      running: !!run?.running,
      runLine: run && (run.running || run.failed) ? groupRunLine(run, titleOf) : '',
      failed: !!run?.failed,
    };
  });

  // proposed rules (video-2 trust ladder: Nova proposes, you ratify) — the
  // generalized engine covers inbox, dispatch, and compost nudges
  const dismissed = new Set(st.inboxProposalDismissed);
  const inboxProposals = (!demoMode && inbox ? computeProposals(app, st, items, st.liveDispatch, st.liveCompost) : [])
    .filter((p) => !dismissed.has(p.key))
    .map((p) => ({ ...p, skip: () => app.dismissInboxProposal(p.key) }));

  // loops — daily brief controls, one row per slot
  const dispatch = st.liveDispatch;
  const SLOT_META = {
    morning: { label: 'MORNING DISPATCH', noun: 'dispatch', scope: 'today', defaultHour: 7, hourOptions: [5, 6, 7, 8, 9, 10] },
    evening: { label: 'EVENING DEBRIEF', noun: 'debrief', scope: 'today', defaultHour: 21, hourOptions: [19, 20, 21, 22] },
    weekly: { label: 'WEEKLY REVIEW', noun: 'review', scope: 'this week', defaultHour: 17, hourOptions: [15, 16, 17, 18, 19, 20] },
  };
  const slotStatus = (slot) => {
    const t = dispatch?.today?.[slot];
    const { noun, scope } = SLOT_META[slot];
    if (!t) return slot === 'weekly' ? 'no review yet this week — composes Sundays' : `no ${noun} yet today`;
    if (t.status === 'pending') return `${scope}'s ${noun} is waiting for review below`;
    if (t.status === 'filed') return `${scope}'s ${noun} is filed`;
    if (t.status === 'discarded') return `${scope}'s ${noun} was discarded`;
    if (t.status === 'undone') return `${scope}'s ${noun} was undone`;
    return `${scope}'s ${noun}: ${t.status}`;
  };
  const dispatchSlots = ['morning', 'evening', 'weekly'].map((slot) => ({
    slot,
    label: SLOT_META[slot].label,
    modes: ['off', 'draft', 'auto'].map((m) => ({
      value: m,
      label: m === 'off' ? 'Off' : m === 'draft' ? 'Draft' : 'Auto',
      active: dispatch?.config?.[slot]?.mode === m,
      pick: () => app.setDispatchConfig(slot, { mode: m }),
    })),
    hour: dispatch?.config?.[slot]?.hour ?? SLOT_META[slot].defaultHour,
    hourOptions: SLOT_META[slot].hourOptions,
    setHour: (e) => app.setDispatchConfig(slot, { hour: Number(e.target.value) }),
    status: slotStatus(slot),
    run: () => app.runDispatchNow(slot),
  }));

  // loops — compost proposals
  const compost = st.liveCompost;
  const COMPOST_BADGE = {
    'stale-capture': { label: 'STALE CAPTURE', hue: '224,178,106' },
    'orphan': { label: 'ORPHAN NOTE', hue: '143,123,255' },
    'sweep-todos': { label: 'SWEEP', hue: '89,230,255' },
  };
  const compostProposals = (compost?.proposals || [])
    .filter((p) => p.status === 'open')
    .map((p) => ({
      id: p.id,
      badge: COMPOST_BADGE[p.type] || { label: p.type.toUpperCase(), hue: '232,236,246' },
      title: p.title,
      detail: p.detail,
      actionable: p.type !== 'orphan',
      busy: !!st.compostActionBusy[p.id],
      accept: () => app.compostAction(p.id, 'accept'),
      dismiss: () => app.compostAction(p.id, 'dismiss'),
      open: p.type === 'orphan' && p.data?.noteId
        ? () => { app.selectNote(p.data.noteId); app.navigate('notes'); }
        : null,
    }));

  // loops — the commitment finder. Same card, same two verbs, its own store
  // and its own badge, appended after compost's so the tidy-up proposals and
  // the open promises read as one list of "things the loops noticed".
  const commitmentProposals = (st.liveCommitments?.proposals || [])
    .filter((p) => p.status === 'open')
    .map((p) => ({
      id: p.id,
      badge: { label: 'OPEN PROMISE', hue: '224,178,106' },
      title: p.title,
      detail: p.detail,
      actionable: true,
      acceptLabel: 'Put it on the list',
      busy: !!st.commitmentActionBusy[p.id],
      accept: () => app.commitmentAction(p.id, 'accept'),
      dismiss: () => app.commitmentAction(p.id, 'dismiss'),
      open: p.data?.relPath ? () => { app.selectNote(p.data.relPath.replace(/\.md$/, '')); app.navigate('notes'); } : null,
    }));

  // loops — todoist two-way sync (to-dos mirror into the Todoist Inbox)
  const todoist = st.liveTodoist;
  const tdLast = todoist?.lastResult;
  const tdBits = tdLast && !tdLast.error
    ? [tdLast.pushed && `pushed ${tdLast.pushed}`, tdLast.pulled && `pulled ${tdLast.pulled}`, tdLast.closedInTodoist && `closed ${tdLast.closedInTodoist}`, tdLast.checkedInVault && `checked off ${tdLast.checkedInVault}`].filter(Boolean)
    : [];
  const mealPrepCard = {
    busy: !!st.mealPrepBusy,
    run: () => app.runMealPrepNow(),
  };

  // The Daily Review — the flagship intelligent loop
  const review = st.liveDailyReview;
  const reviewToday = review?.today;
  const reviewCard = {
    modes: ['off', 'draft', 'auto'].map((m) => ({
      value: m, label: m === 'off' ? 'Off' : m === 'draft' ? 'Draft' : 'Auto',
      active: review?.config?.mode === m,
      pick: () => app.setDailyReviewConfig({ mode: m }),
    })),
    hour: review?.config?.hour ?? 8,
    hourOptions: [5, 6, 7, 8, 9, 10, 11],
    setHour: (e) => app.setDailyReviewConfig({ hour: Number(e.target.value) }),
    status: !review ? 'checking…'
      : !reviewToday ? (review.config?.mode === 'off' ? 'off — turn on for a daily coached read across your whole life' : 'no review yet today — composes at the set hour')
      : reviewToday.status === 'classifying' ? 'Nova is reasoning across your day…'
      : reviewToday.status === 'pending' ? "today's review is waiting for you below"
      : reviewToday.status === 'filed' ? "today's review is filed to your journal"
      : reviewToday.status === 'error' ? 'today\'s review hit an error — try RUN NOW'
      : `today's review: ${reviewToday.status}`,
    busy: !!st.reviewBusy,
    run: () => app.runDailyReviewNow(),
  };
  const todoistCard = {
    configured: !!todoist?.configured,
    busy: !!st.todoistBusy,
    status: !todoist ? 'checking…'
      : !todoist.configured ? 'Not connected. Paste your API token into server/.env as TODOIST_TOKEN (Todoist → Settings → Integrations → Developer), then restart Nova.'
      : tdLast?.error ? `Connected, but the last pass hit an error: ${tdLast.error}`
      : todoist.lastSyncAt
        ? `${todoist.linkCount} open item${todoist.linkCount === 1 ? '' : 's'} in step · last pass ${timeLabel(todoist.lastSyncAt)}${tdBits.length ? ' — ' + tdBits.join(', ') : ''}`
        : 'Connected — the first pass runs within ten minutes, or run it now.',
    sync: () => app.runTodoistSyncNow(),
  };

  // loops — Guardian (the integrity agent's latest read-only check run)
  const guardianReport = st.liveGuardian?.lastReport;
  const GUARDIAN_TONE = { ok: 'var(--nv-good)', warn: 'var(--nv-gold)', alert: 'var(--nv-warn)' };
  const guardianCard = {
    loaded: !!guardianReport,
    status: guardianReport?.status || null,
    statusColor: GUARDIAN_TONE[guardianReport?.status] || 'var(--nv-ink40)',
    checkedLabel: guardianReport ? `checked ${timeLabel(guardianReport.at)}` : 'no check run yet',
    checks: (guardianReport?.checks || []).map((c) => ({
      id: c.id, label: c.label, detail: c.detail,
      color: GUARDIAN_TONE[c.status] || 'var(--nv-ink40)',
      statusLabel: c.status.toUpperCase(),
    })),
    busy: !!st.guardianBusy,
    run: () => app.runGuardianNow(),
    report: () => app.guardianReportNow(),
    exportVault: () => app.guardianExportNow(),
    lastExportLabel: st.liveGuardian?.lastExportAt ? `last export ${timeLabel(st.liveGuardian.lastExportAt)}` : 'never exported',
  };

  return {
    wrapInbox: st.isMobile ? { padding: 'calc(48px + env(safe-area-inset-top)) 16px calc(46px + env(safe-area-inset-bottom))' } : { padding: '28px 40px 44px', maxWidth: '980px' },
    inboxHeaderLabel: demoMode
      ? 'Connect a backend to capture'
      : isOffline
        ? 'Offline — showing last-known history'
        : inbox
          ? `${items.length} capture${items.length === 1 ? '' : 's'} · routed by Nova`
          : 'Loading…',
    // capture stays usable OFFLINE — the outbox queues it (a capture you can't
    // type is a thought lost; reachability is the outbox's problem now)
    inboxConnected: !demoMode,
    inboxInput: st.inboxInput,
    setInboxInput: (e) => app.setInboxInput(e),
    inboxCaptureBusy: st.inboxCaptureBusy,
    // Every submit below takes the text as an ARGUMENT, falling back to App
    // state only when called without one (the toolbar buttons). The composer
    // is a LocalInput — its live text hasn't necessarily reached App state
    // when a submit fires, so reading st.inboxInput here would drop the last
    // characters typed. A lost capture is a lost thought; the value travels
    // with the call instead of being looked up.
    // Quick capture (mockup 103): a long-form link takes the full read, the
    // rest sorts code first; the rows and the tag sheet are the Summary's own
    submitInboxCapture: (source, text) => app.quickCapture(source, asText(text) ?? st.inboxInput),
    quickCapture: quickCaptureModel(st, app),
    inboxModes: MODE_LADDER.map((m, i) => ({
      ...m,
      step: i + 1,
      active: st.inboxMode === m.value,
      pick: () => app.setInboxMode(m.value),
    })),
    inboxProposals,
    inboxPending: pendingItems,
    inboxGroups,
    inboxWaiting,
    // A3 — Nova triages first. Deterministic grouping of what is waiting
    // (src/inboxDigest.js): routine filings clear in one tap, a repeating
    // subject is shown as one pattern, the rest are decided one at a time.
    // null when there is nothing to triage (fewer than two items).
    inboxDigest: (() => {
      // a rebuild's cards are one group card, never "routine" filings that a
      // one-tap File all would send in any order (1 Nov 2026)
      const grouped = new Set(inboxGroups.flatMap((g) => g.memberIds));
      const d = digestPending(pendingItems.filter((i) => !grouped.has(i.id)));
      if (!d) return null;
      return {
        ...d,
        // every routine filing goes through the same approve path as a
        // swipe — same rails, same undo, nothing new can write
        // a card waiting on another card would only be refused; it is left
        fileRoutine: () => d.routine.forEach((i) => !inboxWaiting[i.id] && i.approve && i.approve()),
        routineBusy: d.routine.some((i) => i.busy),
        // one "do all" per repeating subject (§2b r8): every member goes
        // through the same approve path as a swipe — same rails, same undo
        patterns: d.patterns.map((p) => {
          // only what approve() can answer counts; a model-choice member is his
          // to choose, and the chip says the real number (inboxDigest.js)
          const fileable = fileableMembers(p.members);
          return {
            ...p,
            fileable: fileable.length,
            fileAll: () => fileable.forEach((i) => i.approve()),
            busy: p.members.some((i) => i.busy),
          };
        }),
      };
    })(),
    inboxHistory: historyItems,
    inboxKept: keptText ? { line: keptText, see: () => app.setState({ inboxKeptOnly: true, inboxSumTab: 'filed', inboxSumFiledLimit: 100 }) } : null,
    inboxKeptOnly: keptOnly ? { count: kept.ids.size, clear: () => app.setState({ inboxKeptOnly: false }) } : null,
    // settled records older than the sync's 14 days, counted by the server
    // and fetched only when he asks
    inboxOlderCount: !st.inboxShowAll ? (inbox?.olderCount || 0) : 0,
    inboxOlderBusy: !!st.inboxOlderBusy,
    inboxLoadOlder: () => app.loadOlderInbox(),
    // the line under the History head, counted from the rows (inboxDigest.js)
    inboxHistoryNote: undoLine(historyItems),
    // DID MY CAPTURE LAND? His report, 15 Sep: "I'm still not seeing it
    // clearly on Nova whether my captures are landing… I need some sort of
    // confirmation notification within nova itself so I can see it's been
    // filed and analysed."
    //
    // The answer existed — but only as a toast that is gone in seconds, and as
    // a History section at the very BOTTOM of this screen, below eleven other
    // panels. Neither survives a capture made from the Shortcut while he is
    // not looking. This is the same record, counted for today and shown
    // directly under the Capture box: capture, and watch it land.
    inboxLanded: (() => {
      const today = new Date().toDateString();
      const settled = historyItems.filter((h) => h.status === 'filed' || h.status === 'discarded' || h.status === 'error');
      const isToday = (h) => h.at && new Date(h.at).toDateString() === today;
      return {
        today: settled.filter(isToday).length,
        filedToday: settled.filter((h) => isToday(h) && h.status === 'filed').length,
        recent: settled.slice(0, 4),
      };
    })(),
    inboxLoaded: inbox != null, // null = still loading — never renders as "nothing captured yet"
    // the skeleton needs to know NOT to shimmer offline (last-known history
    // renders under the offline banner there — a shimmer would promise data
    // that isn't coming)
    isOffline,
    inboxPendingCount: pendingCount,
    inboxNewCount: newCount,
    inboxRefresh: () => app.refreshInbox(),

    // loops
    dispatchLoaded: !!dispatch,
    dispatchSlots,
    dispatchBusy: st.dispatchBusy,
    compostLoaded: !!compost,
    compostLastRun: compost?.lastRunAt ? timeLabel(compost.lastRunAt) : 'never',
    compostProposals,
    compostBusy: st.compostBusy,
    runCompostNow: () => app.runCompostNow(),
    commitmentsLoaded: !!st.liveCommitments,
    commitmentsLastRun: st.liveCommitments?.lastRunAt ? timeLabel(st.liveCommitments.lastRunAt) : 'never',
    commitmentProposals,
    commitmentsBusy: st.commitmentsBusy,
    runCommitmentsNow: () => app.runCommitmentsNow(),
    todoist: todoistCard,
    guardian: guardianCard,
    mealPrep: mealPrepCard,
    dailyReview: reviewCard,
  };
}
