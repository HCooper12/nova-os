import { sentLine } from '../videoDrop.js';
import { quickCaptureModel } from './quickCapture.js';
import { digestPending, subjectOf } from '../inboxDigest.js';
import { isCoachSuggestion, buildSuggestion, staleLine } from '../coachSuggestions.js';
import { ROUTE_META } from './valsInbox.js';
import {
  dayGroups, clockLabel, subjectCards, digestLine, deeperState, agoLabel, reportParts,
  railMarks, sentenceCase,
} from '../inboxSummaryFacts.js';
import { readableBody, sentences } from '../inboxWords.js';
import { briefingGrowKey } from '../motion/growKeys.js';

// THE SUMMARY INBOX'S VIEW MODEL (27 Sep 2026, design/mockups/60-redesign-
// inbox-r2.html, his pick: "Inbox is looking great with enhanced features.
// Ensure that all the features … are present."). Spread LAST in renderVals,
// after valsIndex, because it reads the merged view model: the Inbox's own
// rows (valsInbox mkItem), its loops, ladder and proposals, and Train's
// routines for the Coach cards. Null under every style but `summary`, so
// cupertino and command never see a field of it.
//
// It computes nothing the other builders already did. It reshapes: the pile
// into one card at a time with its subjects, the history into days, the
// loops into rows. Every verb calls an existing app method; the one new
// write in the whole redesign is Look deeper (App.startInboxDeeper → POST
// /api/inbox/:id/deeper), and it files nothing.

// Seen, without a button: one write per record, ever (autoSeenDue's rule,
// in the screen). The set survives re-renders; the server's seenAt survives
// reloads, and a seen card is never marked again.
const autoSeenOnce = new Set();

const TRAIN_ROUTES = new Set(['routine-edit', 'schedule-edit', 'progression-tune', 'exercise-remap', 'exercise-rename', 'injury-log', 'goal-target', 'training-block', 'exercise-resource', 'coach-learning', 'train-today', 'exercise-audit', 'meal-plan']);
const TRAIN_KINDS = new Set(['coach', 'coach-program', 'coach-audit', 'training-check', 'weekly-debrief', 'coach-review', 'exercise-research', 'paper', 'pain-check']);
const PRACTICE_KINDS = new Set(['practice-skill', 'practice-session', 'practice-status']);
const REPORT_KINDS = new Set(['research', 'coach-review', 'plan', 'program', 'briefing']);
const GLYPH_BY_ROUTE = {
  journal: 'book', todo: 'todo', shopping: 'bag', stash: 'link', calendar: 'cal', reminder: 'cal',
  food: 'fork', recipe: 'fork', expense: 'coin', 'money-import': 'coin', 'agent-mode': 'steps',
};
const MODE_SHORT = { 'review-all': 'Review all', 'auto-high': 'Auto high', 'auto-all': 'Auto all' };
const MODE_HINT = {
  'review-all': 'Nova drafts every filing and you approve each one.',
  'auto-high': 'Sure things file themselves; doubts wait for you.',
  'auto-all': 'Nova files everything; history and Undo keep the receipts.',
};

// the first letter up, the rest as written (a status line can carry a name)
// THE READER (28 Dec 2026): any record with more in it than its card can hold
// opens in the sheet Look deeper's reports already use. The sheet is keyed by
// a record id; this prefix says "the record's own words", not a report on it.
const OWN = 'own:';
const HIS_SOURCES = ['voice', 'text', 'telegram', 'shortcut', 'typed'];

const cap1 = (s) => { const t = String(s || '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };

// A tile: the route's domain hue only where the domain owns one (Train,
// Journal, Practice), the vault ink otherwise, a dashed "?" for a route the
// table does not name (finding 3), red for an error.
function tileOf(r) {
  if (!r) return { tone: 'vault', glyph: 'doc' };
  if (r.status === 'error') return { tone: 'err', glyph: 'bang' };
  const route = r.decision?.route;
  if (PRACTICE_KINDS.has(r.kind)) return { tone: 'practice', glyph: 'practice' };
  if (r.kind === 'model-choice') return { tone: 'vault', glyph: 'chip' };
  if (r.kind === 'video') return { tone: 'vault', glyph: 'play' };
  if (r.kind === 'read-next') return { tone: 'vault', glyph: 'books' };
  if (TRAIN_ROUTES.has(route) || TRAIN_KINDS.has(r.kind)) return { tone: 'train', glyph: 'dumbbell' };
  if (r.kind === 'alert' || route === 'alert-tier') return { tone: 'vault', glyph: 'bell' };
  if (r.kind === 'fuel-cross' || r.kind === 'paused-deficit') return { tone: 'vault', glyph: 'fork' };
  if (r.kind === 'followup') return { tone: 'journal', glyph: 'cal' };
  if (route === 'journal' || r.kind === 'review' || r.kind === 'dispatch') return { tone: 'journal', glyph: 'book' };
  if (REPORT_KINDS.has(r.kind)) return { tone: 'vault', glyph: 'doc' };
  if (route && !ROUTE_META[route]) return { tone: 'none', glyph: 'q' };
  if (!r.decision && r.status !== 'pending' && r.status !== 'classifying') return { tone: 'none', glyph: 'q' };
  return { tone: 'vault', glyph: GLYPH_BY_ROUTE[route] || 'doc' };
}

function kindLabelOf(r, item) {
  if (!r) return '';
  if (r.kind === 'model-choice') return 'Model choice';
  if (r.kind === 'code-ship') return 'A change to Nova';
  if (r.kind === 'research') return 'Research brief';
  if (PRACTICE_KINDS.has(r.kind)) return sentenceCase(ROUTE_META[r.kind]?.label);
  const route = r.decision?.route;
  if (route && ROUTE_META[route]) return sentenceCase(ROUTE_META[route].label);
  return sentenceCase(item?.source || '');
}

// Where approving lands it, in his words. Only what the payload says.
function destinationOf(r) {
  const route = r?.decision?.route;
  const p = r?.decision?.payload || {};
  if (PRACTICE_KINDS.has(r?.kind)) return 'Practice';
  if (r?.kind === 'model-choice') return `This week's ${String(p.lane || 'run').replace(/-/g, ' ')}, once you pick`;
  if (r?.kind === 'code-ship') return 'Your phone: committed, deployed, then checked live';
  switch (route) {
    case 'routine-edit': return p.routineName ? `${p.routineName}, your program` : 'Your program';
    case 'schedule-edit': return 'Your training week';
    case 'meal-plan': return 'Your meal plan';
    case 'alert-tier': return 'How your alerts reach you';
    case 'train-today': return p.routineName ? `Today's ${p.routineName}` : "Today's session";
    case 'progression-tune': return p.exerciseName ? `${p.exerciseName}'s progression` : 'Your progression';
    case 'exercise-remap': return 'Your exercise library';
    case 'exercise-rename': return 'Your exercise library';
    case 'exercise-audit': return p.exerciseName ? `${p.exerciseName}, in your exercise library` : 'Your exercise library';
    case 'journal': return 'Your journal';
    case 'todo': return 'Your to-do list';
    case 'shopping': return 'Your shopping list';
    case 'note': return 'A note in your vault';
    case 'watch-note': return 'A source note and its transcript';
    case 'idea': return 'Your ideas';
    case 'idea-outline': return 'An outline in your vault';
    case 'calendar': return p.calendarName ? `${p.calendarName}, your calendar` : 'Your calendar';
    case 'food': return "Today's food log";
    case 'expense': case 'money-import': return 'Your ledger';
    case 'recipe': return 'Your recipe bank';
    case 'stash': return p.category ? `Your stash · ${p.category}` : 'Your stash';
    case 'reminder': return 'Apple Reminders';
    case 'plan-note': return 'Your week plan';
    case 'agent-mode': return 'The trust ladder';
    case 'profile': return 'About you';
    case 'skill-backlog': return 'Skill ideas';
    case 'distill-apply': case 'ingest-apply': return 'Your vault';
    // 28 Dec 2026: these read "A route Nova does not name" on his phone
    case 'goal-target': return 'Your training goals';
    case 'training-block': return 'Your training block';
    case 'injury-log': return 'Your injury log';
    case 'exercise-resource': return p.exerciseName ? `${p.exerciseName}, in your exercise library` : 'Your exercise library';
    case 'coach-learning': return 'What works for you, which Coach reads';
    case 'paused-deficit': case 'earned-off': case 'intake': return 'Your daily calorie target';
    case 'taste': case 'profile-section': return 'About you';
    case 'repertoire': return 'Your Repertoire';
    case 'preference': return 'Your standing rules, which every agent reads';
    case 'playbook': return 'Your playbooks';
    case 'rotation-variant': return 'Your meal rotation';
    // any other route is named by its label alone; a blank says nothing false
    default: return '';
  }
}

// "WHY PASS? — THE COACH LEARNS FROM THIS" → "Why pass?" / "The Coach learns from this."
function whyHead(title) {
  const [q, rest] = String(title || '').split(/\s+—\s+/);
  const fix = (s) => sentenceCase(s).replace(/\bcoach\b/g, 'Coach');
  return { q: fix(q), rest: rest ? `${fix(rest)}.` : '' };
}

// WHAT THE TICK DOES, ON THE TICK (28 Dec 2026). "File it" under a question
// about his calories said nothing about what a yes would do.
const YES_BY_ROUTE = {
  'paused-deficit': 'Yes, eat more', 'earned-off': 'Yes, turn it off', intake: 'Yes, change it', 'alert-tier': 'Quieter',
  taste: 'Add them', repertoire: 'Add them', 'distill-apply': 'Link them', shopping: 'Add to list', todo: 'Add to list',
  calendar: 'Add it', reminder: 'Remind me', preference: 'Yes, always', playbook: 'Keep it', 'agent-mode': 'Yes, change it', 'skill-backlog': 'Add it',
};

const yesFor = (r) => (r.decision?.route === 'calendar' && ['move', 'delete'].includes(r.decision.payload?.action) ? 'Yes, change it' : YES_BY_ROUTE[r.decision?.route]);

// the Coach deck's verb on the tick: "Yes, swap it"
function yesLabel(headline) {
  const verb = String(headline || '').split(/\s+/)[0].toLowerCase();
  return ['swap', 'add', 'drop', 'move', 'start', 'log', 'count'].includes(verb) ? `Yes, ${verb} it` : 'Yes';
}

export function valsInboxSummary(app, ctx, v) {
  const st = app.state;
  if (st.novaStyle !== 'summary') return { inboxSummary: null, openCaptureSheet: null };

  const now = Date.now();
  const raw = st.liveInbox?.items || [];
  const byId = new Map(raw.map((r) => [r.id, r]));
  const kids = new Map();
  for (const r of raw) {
    if (!r.parentId) continue;
    if (!kids.has(r.parentId)) kids.set(r.parentId, []);
    kids.get(r.parentId).push(r);
  }
  const pendingAll = v.inboxPending || [];
  const historyAll = v.inboxHistory || [];
  const itemById = new Map([...pendingAll, ...historyAll].map((i) => [i.id, i]));
  const connected = !!v.inboxConnected;

  // ------------------------------------------------------------ capture --
  const landed = v.inboxLanded || { today: 0, filedToday: 0, recent: [] };
  const capture = {
    open: !!st.captureSheetOpen,
    close: (then) => app.closeCaptureSheet(then),
    connected,
    offline: !!v.isOffline,
    text: v.inboxInput || '',
    setText: (t) => v.setInboxInput(t),
    busy: !!v.inboxCaptureBusy,
    submit: (source, text) => v.submitInboxCapture(source, text),
    placeholder: connected ? 'Anything: "buy tomatoes", "ate a protein bar", "idea: the drone-shot open"' : 'Connect a backend in Settings to capture',
    landed: {
      line: landed.today > 0 ? `${landed.today} today · ${landed.filedToday} filed` : 'Nothing yet today; the most recent',
      rows: (landed.recent || []).map((h) => ({
        id: h.id, title: h.title, status: h.status, analysed: !!h.analysed,
        where: h.status === 'filed' ? (h.destination || 'Filed') : h.status === 'error' ? 'Failed' : 'Left alone',
        // the sheet closes first (its history entry goes), then the row opens
        open: () => app.closeCaptureSheet(() => h.open && h.open()),
      })),
    },
  };

  const onInbox = st.screen === 'inbox';
  const onOps = st.screen === 'ops';
  if (!onInbox && !onOps) {
    return { openCaptureSheet: () => app.openCaptureSheet(), inboxSummary: { capture } };
  }

  // ----------------------------------------------------------- the pile --
  // A report asked for with Look deeper rides its card while the card waits;
  // it is not a second card in the deck.
  const pendingIds = new Set(pendingAll.map((i) => i.id));
  const folded = pendingAll.filter((i) => { const p = byId.get(i.id)?.parentId; return p && pendingIds.has(p); });
  const foldedIds = new Set(folded.map((i) => i.id));
  const deckFlat = pendingAll.filter((i) => !foldedIds.has(i.id));
  // A COACH REBUILD IS ONE CARD (1 Nov 2026): its members leave the deck and
  // the group stands where its first member stood (valsInbox inboxGroups)
  const groups = v.inboxGroups || [];
  const groupOf = new Map(groups.flatMap((g) => g.memberIds.map((id) => [id, g])));
  const waitingMap = v.inboxWaiting || {};
  const deck = [];
  const placedGroups = new Set();
  for (const i of deckFlat) {
    const g = groupOf.get(i.id);
    if (!g) { deck.push(i); continue; }
    if (placedGroups.has(g.key)) continue;
    placedGroups.add(g.key);
    deck.push({ id: g.key, isGroup: true, group: g });
  }
  const digest = digestPending(deck.filter((i) => !i.isGroup));
  const nGroups = placedGroups.size;
  const groupBit = nGroups ? `${nGroups} program rebuild${nGroups === 1 ? '' : 's'}` : '';
  const pileLine = () => [groupBit, digestLine(digest, deck.length - nGroups)].filter(Boolean).join(' · ');

  const decidedIds = (st.inboxSumDecided || []).filter((id) => !pendingIds.has(id));
  const setReceipt = (ids, verdict, title) => app.setState((s) => ({
    inboxSumReceipt: { ids, verdict, title, at: Date.now() },
    inboxSumDecided: [...new Set([...(s.inboxSumDecided || []), ...ids])],
  }));

  // ------------------------------------------------------------ a card --
  const routines = st.liveWorkoutRoutines || [];
  const routinesLoaded = Array.isArray(st.liveWorkoutRoutines) && st.liveWorkoutRoutines.length > 0;
  const schedule = st.liveWorkoutSchedule || {};
  const buildCard = (item) => {
    if (!item) return null;
    if (item.isGroup) return buildGroupCard(item.group);
    const r = byId.get(item.id) || { id: item.id, status: item.status };
    const sug = isCoachSuggestion(r) ? buildSuggestion(r, { routines, schedule, now }) : null;
    // "no longer in your program" is only true once the program has loaded;
    // before that a Coach card keeps its tick rather than claim a loss
    const stale = routinesLoaded ? (sug?.stale || null) : null;
    const tile = tileOf(r);
    const kindLabel = kindLabelOf(r, item);
    const sentence = sug?.headline || (item.tldr?.line ? sentences(item.tldr.line, { max: 170 }) : '') || item.title || '';
    const who = sentenceCase(item.source);
    const whoPhrase = r.kind === 'code-ship' ? "Nova's Builder, from your request" : who === 'Typed' ? 'You typed it' : who === 'Voice' ? 'You said it' : who ? `From ${who === 'Coach' || who === 'Nova' ? who : `the ${who.toLowerCase()}`}` : '';
    const where = sug?.routine
      ? `${sug.routine.name}${sug.routine.days?.length ? ` · ${sug.routine.days.join(', ')}` : ''}`
      : item.isModelChoice ? sentenceCase(item.modelChoiceLabel || 'Scheduled run') : whoPhrase;
    const whereLine = item.localNote ? `${where} · ${item.localNote}` : where;
    const approveWhat = item.approveLine ? item.approveLine.replace(/^\s*approve\s*=\s*/i, '') : '';
    const dest = destinationOf(r);
    const change = sug
      ? { kind: 'diff', diff: sug.diff, sets: sug.sets, stale }
      : item.isModelChoice || !item.route ? null
        : { kind: 'route', from: who || 'You', to: kindLabel, tone: tile.tone, low: item.confidence === 'low' };
    const willLines = [
      dest || null,
      sug ? (sug.sets ? `${sug.sets.before} → ${sug.sets.after} sets` : sug.routine ? 'The set count stays the same' : null)
        : (approveWhat ? cap1(approveWhat) : item.previewShort || null),
    // a preview with no words in it (" — ") is not a line
    ].filter((l) => l && /\w/.test(l));
    const willFull = [approveWhat ? `Approving will ${approveWhat.replace(/^\w/, (c) => c.toLowerCase())}` : '', item.full || ''].filter(Boolean).join('\n\n');

    const approveRun = () => { if (item.busy) return; setReceipt([item.id], 'approve', sentence); item.approve(); };
    const keepRun = () => { if (item.busy) return; setReceipt([item.id], 'keep', sentence); item.pickSonnet?.(); };
    const opusRun = () => { if (item.busy) return; setReceipt([item.id], 'opus', sentence); item.pickOpus?.(); };
    // an ask-why kind opens its reasons first (valsInbox decides which), and
    // its receipt comes with the answer, so the last receipt and its Undo stay
    const discardRun = () => { if (item.busy) return; if (!item.asksWhy) setReceipt([item.id], 'discard', sentence); item.discard(); };

    // TALK ABOUT IT: the kind's own door where it has one (Practice and a
    // briefing open where they live), Coach's own conversation for a Coach
    // change (the Train deck's Discuss), otherwise a conversation with Nova
    // that starts from this card. A model choice's second answer sits here.
    const talk = item.isModelChoice
      ? { label: 'Opus, deeper', run: opusRun, open: false, plain: true }
      : item.openPractice ? { label: 'Open', run: item.openPractice, open: true }
        : item.openBriefing ? { label: 'Open', run: item.openBriefing, open: true, grow: briefingGrowKey(item.id) }
          : sug ? { label: 'Talk about it', run: () => { app.navigate('workouts'); app.discussCoachSuggestion(item.id); }, open: false }
            : { label: 'Talk about it', open: false, run: () => app.talkAboutInbox(`Talk me through this card in my Inbox: “${sentence}”.${approveWhat ? ` Approving it would ${approveWhat.replace(/^\w/, (c) => c.toLowerCase()).replace(/\.$/, '')}.` : ''} Why is it here, and what would you do?`) };

    // LOOK DEEPER. A video's deeper look is the Deep weave and a read-next's
    // is Research the books: both research jobs already, moved to this slot
    // under their own names. Everything else sends the Researcher after this
    // card's own question, and the report grows here.
    const ds0 = deeperState(kids.get(item.id) || [], now);
    const stoppedAt = (st.inboxDeeperStopped || {})[item.id];
    const ds = ds0.state === 'running' && stoppedAt && Date.parse(ds0.startedAt || '') <= stoppedAt ? { ...ds0, state: 'stopped' } : ds0;
    const deeper = item.isModelChoice ? null
      : item.deepAnalyse ? { mode: 'door', label: 'Deep weave', start: item.deepAnalyse, state: 'none' }
        : item.researchBooks ? { mode: 'door', label: 'Research the books', start: item.researchBooks, state: 'none' }
          : {
            mode: 'report', label: 'Look deeper', ...ds,
            busy: !!(st.inboxDeeperBusy || {})[item.id],
            when: ds.askedAt ? agoLabel(ds.askedAt, now) : '',
            start: () => app.startInboxDeeper(item.id),
            stop: () => app.stopInboxDeeper(item.id),
            openReport: () => app.openDeeperReport(item.id),
          };

    const why = item.askingWhy ? whyHead(item.whyTitle) : null;
    // WAITING ON ANOTHER CARD (1 Nov 2026): the server refuses this yes until
    // the day it names exists, so the card says so, names the card that
    // creates it, offers to go there, and its tick waits rather than vanishes
    const w = waitingMap[item.id] || null;
    const parentAt = w?.parentId ? (groupOf.get(w.parentId)?.key || w.parentId) : null;
    const waiting = w ? {
      name: w.name,
      line: w.parentId
        ? `${w.name} has to be created first. That is another card waiting here; say yes to it and this one can go in.`
        : `${w.name} does not exist yet, and no card waiting here creates it. Clear this one with ✕, or talk about it.`,
      go: parentAt ? () => app.setState({ inboxSumJump: parentAt, inboxSumFocus: null }) : null,
    } : null;
    return {
      id: item.id,
      tile, kindLabel, where: whereLine, when: item.time, sentence,
      low: item.confidence === 'low',
      tldr: item.tldr?.items?.length ? { items: item.tldr.items.slice(0, 3), more: (item.tldr.more || 0) + Math.max(0, item.tldr.items.length - 3) } : null,
      change,
      // an agent's own summary line is already the card; it is not repeated here
      captured: item.captured && item.captured !== sentence && (item.source === 'TYPED' || item.source === 'VOICE' || !(item.readable || item.hasWords)) ? item.captured : '',
      // WHAT THIS MEANS (1 Nov 2026): code's plain sentence, opened in place
      meaning: item.meaning || '',
      // his words where they are his; an agent's product says what started it
      capturedLabel: !r.source || HIS_SOURCES.includes(r.source) ? 'You captured' : 'What started it',
      read: item.readable ? { label: 'Read it in full', run: () => app.openDeeperReport(OWN + item.id) } : null,
      // where a yes puts it. The words themselves are one tap away in the
      // reader, so a readable card names the place and does not print them twice
      will: { label: item.isModelChoice ? 'What it runs' : item.readable ? 'Where it goes' : REPORT_KINDS.has(r.kind) ? 'Will be kept' : 'Will be filed', lines: item.readable ? willLines.slice(0, dest ? 1 : 0) : willLines, full: item.readable ? '' : willFull },
      // the reason, else (a Coach card) where the change came from
      reason: sug?.why || item.reason || sug?.source || '',
      stale,
      // "waiting on another card" or "already changed", said as what it is
      staleLine: waiting ? null : staleLine(stale),
      adjustments: item.adjustments || null,
      ship: item.ship || null,
      error: item.error || null,
      busy: !!item.busy,
      leaving: item.leaving || null,
      seen: !!item.seen,
      // seen, without a button: three seconds on top, once (the screen times it)
      markSeen: () => {
        if (item.seen || autoSeenOnce.has(item.id) || !connected) return;
        autoSeenOnce.add(item.id);
        app.inboxSeen(item.id, true);
      },
      waiting,
      verbs: {
        yes: waiting ? { label: `Waiting on ${waiting.name}`, aria: `Waiting on ${waiting.name}: that card has to be filed first`, disabled: true, run: () => {} }
          : stale ? null : item.isModelChoice
          ? { label: `Keep ${item.keepLabel || 'the usual model'}`, aria: `Keep ${item.keepLabel || 'the usual model'} for ${sentence}`, run: keepRun }
          : { label: item.ship ? 'Ship it' : sug ? yesLabel(sentence) : REPORT_KINDS.has(r.kind) ? 'Keep it' : yesFor(r) || 'File it', aria: `${item.approveLabel}: ${sentence}`, run: approveRun },
        // a pending plan with a failed step reruns just that step (valsInbox planCanRetry)
        retry: item.canRetry && item.retry ? { label: 'Retry', aria: `Retry: ${sentence}`, run: item.retry } : null,
        talk,
        no: { label: item.isModelChoice ? 'Skip this week' : stale ? 'Clear it' : 'Discard', run: discardRun },
      },
      ask: why ? {
        q: why.q, rest: why.rest, chips: item.whyChips || [], text: item.whyText || '', onText: item.onWhyText,
        submit: (reason) => { setReceipt([item.id], 'discard', sentence); item.submitWhy(reason); },
        cancel: item.cancelWhy,
      } : null,
      deeper,
      // right files (never a model choice: that needs his pick), left passes
      // a code ship goes out only on his tap of Ship it, never a swipe
      swipe: { right: item.isModelChoice || stale || waiting || item.ship ? null : approveRun, left: discardRun },
    };
  };

  // THE REBUILD AS ONE CARD: the summary, Apply all (two taps, in order), Discard
  // all (one reason on every member), and each change one tap away
  function buildGroupCard(g) {
    return {
      id: g.key, isGroup: true, group: g,
      tile: { tone: 'train', glyph: 'dumbbell' },
      kindLabel: 'Program rebuild',
      where: 'From Coach',
      when: g.time,
      sentence: g.headline,
      seen: true, markSeen: () => {},
      leaving: null,
      busy: g.running,
      // right asks to apply (it never applies on a swipe), left asks why
      swipe: { right: g.order.length && !g.running ? g.askApply : null, left: g.running ? null : g.askDiscard },
      receiptFor: (kind) => setReceipt(kind === 'discard' ? g.memberIds : g.order, kind === 'discard' ? 'discard' : 'approve', g.title),
    };
  }

  // --------------------------------------------------------- the subjects --
  const subjects = subjectCards(digest).map((s0) => ({ ...s0, fileable: s0.runnable.filter((m) => !waitingMap[m.id]).length })).map((s) => ({
    key: s.key, name: s.name, count: s.count, fileable: s.fileable, keep: s.keep,
    // the dot wears the subject's domain hue, as its cards' tiles do
    tone: s.key === 'routine' ? 'vault' : tileOf(byId.get(s.members[0]?.id)).tone,
    aria: s.keep ? `Keep the usual model for all ${s.fileable}` : `File all ${s.fileable} from ${s.name}`,
    open: () => app.setState({ inboxSumFocus: s.key }),
    all: s.fileable > 0 ? () => {
      // a card waiting on another card would only be refused, so it is left
      const run = s.runnable.filter((m) => !waitingMap[m.id]);
      setReceipt(run.map((m) => m.id), s.keep ? 'keep' : 'approve', `${run.length} from ${s.name}`);
      run.forEach((m) => (s.keep ? m.pickSonnet() : m.approve()));
    } : null,
    busy: s.members.some((m) => m.busy),
  }));
  const focusKey = st.inboxSumFocus || null;
  const focusMembers = focusKey === 'routine' ? (digest?.routine || [])
    : focusKey ? deck.filter((i) => `s:${subjectOf(i)}` === focusKey) : [];
  const focusOn = !!(focusKey && focusMembers.length);
  const shown0 = focusOn ? focusMembers : deck;
  // "Go to that card": the card a waiting one names comes to the top
  const jump = st.inboxSumJump;
  const shown = jump && shown0.some((i) => i.id === jump) ? [shown0.find((i) => i.id === jump), ...shown0.filter((i) => i.id !== jump)] : shown0;
  const card = onInbox ? buildCard(shown[0]) : null;
  const rail = focusOn ? railMarks(0, shown.length) : railMarks(decidedIds.length, deck.length);

  // ---------------------------------------------------------- the receipt --
  const rc = st.inboxSumReceipt;
  const receipt = (() => {
    if (!rc || !Array.isArray(rc.ids) || !rc.ids.length) return null;
    const recs = rc.ids.map((id) => byId.get(id)).filter(Boolean);
    if (!recs.length) return null;
    if (recs.some((r) => r.status === 'pending' && !r.pendingLocally)) {
      // an ask-why that was cancelled, or an answer that failed and came back
      return null;
    }
    const one = recs.length === 1 ? recs[0] : null;
    const it = one ? itemById.get(one.id) : null;
    const settled = recs.every((r) => !r.pendingLocally);
    const sub = `${rc.title || ''}${rc.title ? ' · ' : ''}${agoLabel(new Date(rc.at).toISOString(), now)}`;
    if (!settled) return { at: rc.at, tone: 'busy', title: rc.verdict === 'discard' ? 'Discarding…' : 'Filing…', sub, undo: null };
    if (one && one.status === 'filed') {
      return { at: rc.at, tone: 'filed', title: `Filed to ${one.destination || kindLabelOf(one, it) || 'your vault'}`, sub, undo: it?.canUndo ? { run: it.undo, busy: !!it.busy } : null };
    }
    if (one && one.status === 'undone') return { at: rc.at, tone: 'undone', title: 'Undone', sub: one.undoSummary || sub, undo: null };
    if (one && one.status === 'discarded') return { at: rc.at, tone: 'discard', title: 'Discarded', sub, undo: null };
    if (one && one.status === 'error') return { at: rc.at, tone: 'discard', title: 'That did not file', sub: one.error || sub, undo: null };
    if (one && one.status === 'classifying') return { at: rc.at, tone: 'filed', title: rc.verdict === 'opus' ? 'Running on Opus' : 'Running on the usual model', sub, undo: null };
    const filed = recs.filter((r) => r.status === 'filed').length;
    return { at: rc.at, tone: 'filed', title: `Filed ${filed} of ${recs.length}`, sub: `${sub} · each can be undone in Filed`, undo: null };
  })();

  // -------------------------------------------------------------- Filed --
  const limit = st.inboxSumFiledLimit || 25;
  const rowsShown = historyAll.slice(0, limit);
  const older = historyAll.length - rowsShown.length;
  const filedAll = historyAll.filter((h) => h.status === 'filed');
  // a record that wrote nothing has nothing to undo, and its row says Kept
  const noUndo = filedAll.filter((h) => !h.canUndo && !h.notice).length;
  const STATUS_WORD = { discarded: 'Discarded', undone: 'Undone', withdrawn: 'Taken back', classifying: 'Routing…' };
  const filedRow = (h) => {
    const r = byId.get(h.id) || { id: h.id, status: h.status };
    const onRecord = h.status === 'filed';
    const detailLine = h.status === 'filed' && h.notice ? (h.autoReason || 'Kept for reference. Nothing was written.')
      : h.status === 'filed' ? (h.destination ? `${h.auto ? 'Filed by Nova' : 'You approved it'} → ${h.destination}` : (h.auto ? 'Filed by Nova' : 'You approved it'))
      : h.status === 'undone' ? (h.undoSummary || 'Reverted')
        : h.status === 'error' ? (h.error || 'It could not be routed')
          : h.status === 'classifying' ? 'Nova is routing this…'
            : h.status === 'discarded' ? 'Discarded without writing'
              : h.status === 'withdrawn' ? 'Coach took this back before you answered' : '';
    return {
      id: h.id, time: clockLabel(h.at), title: h.title, at: h.at,
      tile: tileOf(r), kindLabel: kindLabelOf(r, h),
      tick: onRecord && tileOf(r).tone !== 'none',
      dim: ['discarded', 'undone', 'withdrawn'].includes(h.status),
      // a project video Nova thinks belongs in his library too: shown on the
      // row itself (not in the disclosure), a light tick beside the reason
      library: h.libraryFlag || null,
      action: h.canUndo ? { label: 'Undo', run: h.undo, busy: !!h.busy }
        : h.canRetry ? { label: 'Retry', run: h.retry, busy: !!h.busy } : null,
      state: h.canUndo || h.canRetry ? '' : h.status === 'filed' ? (h.notice ? 'Kept' : 'no undo') : (STATUS_WORD[h.status] || (h.status === 'error' ? 'Error' : '')),
      expanded: !!h.expanded,
      toggle: h.toggleExpand,
      detail: {
        line: detailLine,
        // what an agent wrote is not something he captured
        captured: !h.readable || h.source === 'TYPED' || h.source === 'VOICE' ? h.captured || '' : '',
        capturedLabel: !r.source || HIS_SOURCES.includes(r.source) || r.source === 'capture' ? 'You captured' : 'In short',
        // long enough to read: the points here, the whole of it in the sheet
        line2: h.readable && h.tldr?.line && h.tldr.line !== h.title ? h.tldr.line : '',
        items: h.readable ? (h.tldr?.items || []).slice(0, 3) : [],
        more: h.readable ? (h.tldr?.more || 0) + Math.max(0, (h.tldr?.items?.length || 0) - 3) : 0,
        read: h.readable ? { run: () => app.openDeeperReport(OWN + h.id) } : null,
        save: h.canSave ? { label: r.decision?.route === 'shopping' ? 'Add to list' : 'Save to vault', run: () => app.inboxAction(h.id, 'approve'), busy: !!h.busy } : null,
        full: h.readable ? '' : h.full || '',
        fullLabel: h.status === 'filed' ? 'What was filed' : 'The filing',
        dismiss: h.canDiscard ? { run: h.discard, busy: !!h.busy } : null,
        weave: h.deepAnalyse && h.status === 'filed' ? { run: h.deepAnalyse, busy: !!h.busy } : null,
        tellMe: h.tellMe || null,
        ship: h.ship || null,
      },
    };
  };
  const filed = onInbox && (st.inboxSumTab || 'waiting') === 'filed' ? {
    count: historyAll.length,
    sub: older > 0 ? `the ${rowsShown.length} newest shown · ${older} older` : historyAll.length ? `all ${historyAll.length} shown` : '',
    honest: !filedAll.length ? '' : noUndo === 0
      ? (filedAll.some((h) => h.notice) ? 'Undo shows on everything that was written. A row marked Kept wrote nothing.' : 'Undo shows on every filing here: Nova kept what each one changed.')
      : `Undo shows where Nova kept what it changed. ${noUndo} filing${noUndo === 1 ? '' : 's'} kept nothing to undo; ${noUndo === 1 ? 'its row says' : 'their rows say'} no undo.`,
    groups: dayGroups(rowsShown.map(filedRow), new Date(now)),
    older,
    moreLabel: older > 0 ? `Show ${Math.min(100, older)} more · ${older} older` : '',
    showMore: () => app.setState({ inboxSumFiledLimit: limit + 100 }),
    empty: !connected ? 'Connect a backend in Settings. Captures write to your real vault.'
      : !v.inboxLoaded ? '' : 'Nothing captured yet. Hold Nova to drop your first thought.',
  } : null;

  // --------------------------------------------------------- the report --
  const reportFor = st.inboxDeeperReport || null;
  const ownReport = (id) => {
    const r = byId.get(id);
    const it = itemById.get(id);
    if (!r || !it) return null;
    const parts = reportParts(readableBody(r));
    const waiting = it.status === 'pending' ? buildCard(it) : null;
    // the first paragraph leads only where it comes first; a list that opens
    // under its own heading keeps its order
    const leads = parts.blocks[0]?.type === 'p';
    return {
      open: true, ready: true, title: it.title,
      meta: [waiting ? waiting.kindLabel : kindLabelOf(r, it), agoLabel(r.createdAt, now)].filter(Boolean).join(' · '),
      onCard: '',
      lead: leads ? parts.blocks[0].text : '',
      blocks: leads ? parts.blocks.slice(1) : parts.blocks,
      sources: parts.sources.map((s) => ({ ...s, open: s.url ? () => { try { window.open(s.url, '_blank', 'noopener'); } catch { /* no window */ } } : null })),
      verbs: waiting ? waiting.verbs : null,
      answered: waiting ? '' : it.notice ? (it.autoReason || 'Kept for reference.') : it.destination ? `${it.auto ? 'Filed by Nova' : 'You approved it'}: ${it.destination}` : '',
      close: (then) => app.closeDeeperReport(then),
    };
  };
  const report = !onInbox || !reportFor ? null : reportFor.startsWith(OWN) ? ownReport(reportFor.slice(OWN.length)) : (() => {
    const parent = itemById.get(reportFor);
    const ds = deeperState(kids.get(reportFor) || [], now);
    const child = ds.state === 'ready' ? byId.get(ds.id) : null;
    const parts = child ? reportParts(child.decision?.payload?.body || '') : null;
    const parentCard = parent && parent.status === 'pending' ? buildCard(parent) : null;
    return {
      open: true,
      ready: !!child,
      title: ds.title || 'The report',
      meta: child ? `Report · ${parts.sources.length} source${parts.sources.length === 1 ? '' : 's'} · asked ${ds.askedAt ? agoLabel(ds.askedAt, now) : ''}`.trim() : '',
      onCard: parent ? (parentCard?.sentence || parent.title) : '',
      lead: parts?.lead || '',
      // the lead is drawn on its own, in the serif; the rest follow it
      blocks: parts ? parts.blocks.filter((b, i) => i !== parts.blocks.findIndex((x) => x.type === 'p')) : [],
      sources: (parts?.sources || []).map((s) => ({ ...s, open: s.url ? () => { try { window.open(s.url, '_blank', 'noopener'); } catch { /* no window */ } } : null })),
      verbs: parentCard ? parentCard.verbs : null,
      answered: parent && parent.status !== 'pending' ? 'You have answered this card.' : '',
      close: (then) => app.closeDeeperReport(then),
    };
  })();

  // ------------------------------------------ Agents & Operations, on top --
  const dr = v.dailyReview || {};
  const drRaw = st.liveDailyReview;
  const drToday = drRaw?.today;
  const dispatch = st.liveDispatch;
  const proposalsRaw = v.inboxProposals || [];
  const dispatchProps = proposalsRaw.filter((p) => /^dispatch-/.test(p.key));
  const slotsPending = (v.dispatchSlots || []).filter((s) => dispatch?.today?.[s.slot]?.status === 'pending');
  const slotsFiled = (v.dispatchSlots || []).filter((s) => dispatch?.today?.[s.slot]?.status === 'filed');
  const slotName = (s) => sentenceCase(s.label).replace(/ (dispatch|debrief|review)$/, '');
  const todo = v.todoist || {};
  const tdRaw = st.liveTodoist;
  const g = v.guardian || {};
  const gAlerts = (st.liveGuardian?.lastReport?.checks || []).filter((c) => c.status === 'alert').length;
  const gWarns = (st.liveGuardian?.lastReport?.checks || []).filter((c) => c.status === 'warn').length;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const loops = [
    {
      // DISPLAY ONLY: the evening model read (server/lib/dailyReview.js) is
      // now shown as "Day read" (his decision, 11 Oct) — the Daily review
      // name belongs to the forgetting-curve card. The stored kind/label on
      // disk is untouched (journal.js, commitments.js, weeklyDebrief.js all
      // read it), so this loop's `key` stays 'review' on purpose.
      key: 'review', name: 'Day read', loading: !drRaw,
      dot: !drRaw ? 'idle' : drRaw.config?.mode === 'off' ? 'idle' : drToday?.status === 'pending' ? 'wait' : drToday?.status === 'error' ? 'alert' : drToday?.status === 'filed' ? 'ok' : 'idle',
      line: !drRaw ? '' : drRaw.config?.mode === 'off' ? 'Off'
        : !drToday ? `Composes at ${String(drRaw.config?.hour ?? 8).padStart(2, '0')}:00`
          : drToday.status === 'classifying' ? 'Reasoning across your day'
            : drToday.status === 'pending' ? 'Waiting for you in the Inbox'
              : drToday.status === 'filed' ? 'Filed to your journal'
                : drToday.status === 'error' ? 'Hit an error; run it again' : cap1(drToday.status),
      em: drToday?.status === 'pending',
      run: { label: dr.busy ? 'Reasoning…' : 'Run now', go: dr.run, busy: !!dr.busy },
    },
    {
      key: 'briefs', name: 'Briefs', loading: !dispatch,
      dot: !dispatch ? 'idle' : slotsPending.length || dispatchProps.length ? 'wait' : slotsFiled.length ? 'ok' : 'idle',
      line: !dispatch ? '' : dispatchProps.length ? `${plural(dispatchProps.length, 'proposal')} · ${slotsFiled.length ? `${slotsFiled.map(slotName).join(', ').toLowerCase()} filed` : 'three slots'}`
        : slotsPending.length ? `${slotsPending.length} waiting in the Inbox` : slotsFiled.length ? `${cap1(slotsFiled.map(slotName).join(', ').toLowerCase())} filed today` : 'Morning, evening and weekly',
      em: !!(dispatchProps.length || slotsPending.length),
      run: { label: 'Open', go: null, busy: false },
    },
    {
      key: 'compost', name: 'Compost', loading: !st.liveCompost,
      dot: !st.liveCompost ? 'idle' : (v.compostProposals || []).length ? 'wait' : 'ok',
      line: !st.liveCompost ? '' : (v.compostProposals || []).length ? `${(v.compostProposals || []).length} for you · weekly` : `Nothing to tidy · last pass ${v.compostLastRun}`,
      em: !!(v.compostProposals || []).length,
      run: { label: v.compostBusy ? 'Scanning…' : 'Run now', go: v.runCompostNow, busy: !!v.compostBusy },
    },
    {
      key: 'promises', name: 'Open promises', loading: !v.commitmentsLoaded,
      dot: !v.commitmentsLoaded ? 'idle' : (v.commitmentProposals || []).length ? 'wait' : 'ok',
      line: !v.commitmentsLoaded ? '' : (v.commitmentProposals || []).length ? `${(v.commitmentProposals || []).length} still open · fortnightly` : 'None left hanging · fortnightly',
      em: !!(v.commitmentProposals || []).length,
      run: { label: v.commitmentsBusy ? 'Scanning…' : 'Run now', go: v.runCommitmentsNow, busy: !!v.commitmentsBusy },
    },
    {
      key: 'todoist', name: 'Todoist', loading: !tdRaw,
      dot: !tdRaw ? 'idle' : !tdRaw.configured ? 'idle' : tdRaw.lastResult?.error ? 'alert' : 'ok',
      line: !tdRaw ? '' : !tdRaw.configured ? 'Not connected'
        : tdRaw.lastResult?.error ? 'The last pass hit an error'
          : tdRaw.lastSyncAt ? `${tdRaw.linkCount ?? 0} in step · last pass ${clockLabel(tdRaw.lastSyncAt)}` : 'Connected; the first pass is due',
      run: todo.configured ? { label: todo.busy ? 'Syncing…' : 'Sync now', go: todo.sync, busy: !!todo.busy } : null,
    },
    {
      key: 'mealprep', name: 'Meal prep', loading: false, dot: 'idle',
      line: 'Thursdays · same meals by design',
      run: { label: v.mealPrep?.busy ? 'Composing…' : 'Run now', go: v.mealPrep?.run, busy: !!v.mealPrep?.busy },
    },
    {
      key: 'guardian', name: 'Guardian', loading: false,
      dot: !g.loaded ? 'idle' : gAlerts || gWarns ? 'alert' : 'ok',
      line: !g.loaded ? 'No check run yet'
        : `${gAlerts ? plural(gAlerts, 'alert') : gWarns ? plural(gWarns, 'warning') : 'All clear'}${gAlerts && gWarns ? ` · ${plural(gWarns, 'warning')}` : ''} · ${g.checkedLabel}`,
      run: { label: g.busy ? 'Checking…' : 'Run checks', go: g.run, busy: !!g.busy },
    },
  ].map((l) => ({ ...l, open: () => app.setState({ inboxSumLoop: l.key }) }));

  const ladderProp = proposalsRaw.find((p) => /^inbox-auto-/.test(p.key));
  const ladderTarget = ladderProp ? (ladderProp.key.startsWith('inbox-auto-all') ? 'auto-all' : 'auto-high') : null;
  const activeMode = (v.inboxModes || []).find((m) => m.active);
  const proposalView = (p) => {
    const k = p.key || '';
    const kind = /^inbox-auto-/.test(k) ? { label: 'Filing ladder', glyph: 'steps' }
      : /^dispatch-/.test(k) ? { label: 'Briefs', glyph: 'loop' }
        : /^(rescue|streak-lapse)@/.test(k) ? { label: 'Training', glyph: 'dumbbell' }
          : /^followup@/.test(k) ? { label: 'Calendar', glyph: 'cal' }
            : /^compost-/.test(k) ? { label: 'Compost', glyph: 'loop' } : { label: 'Nova', glyph: 'loop' };
    return {
      key: k, ...kind,
      // the compost nudge points "below", where the loop's card sat on the
      // old page; here its proposals are in the Compost loop's sheet
      say: /^compost-/.test(k) ? String(p.text || '').replace(/\s*[—-]\s*worth a minute below\.?$/, '. They are in the Compost loop below.') : p.text,
      ladder: /^inbox-auto-/.test(k) && activeMode ? { from: MODE_SHORT[activeMode.value], to: MODE_SHORT[ladderTarget] } : null,
      accept: { label: p.acceptLabel || 'Accept', run: p.accept },
      alt: p.altLabel ? { label: p.altLabel, run: p.alt } : null,
      skip: p.skip,
      talk: () => app.talkAboutInbox(`Talk me through this proposal from Nova: “${p.text}” What would change if I accept it?`),
      // a Briefs proposal opens its loop, where it sits with the slots it
      // would change (mockup 60's note); any other opens on its own
      open: () => app.setState(/^dispatch-/.test(k) ? { inboxSumLoop: 'briefs' } : { inboxSumProposal: k }),
    };
  };
  const proposals = proposalsRaw.map(proposalView);
  const ops = {
    live: connected,
    waiting: {
      count: pendingAll.length,
      line: pileLine(),
      open: () => app.navigate('inbox'),
    },
    proposals,
    proposalOpen: proposals.find((p) => p.key === st.inboxSumProposal) || null,
    closeProposal: () => app.setState({ inboxSumProposal: null }),
    loops,
    loopOpen: st.inboxSumLoop || null,
    closeLoop: () => app.setState({ inboxSumLoop: null }),
    // the loops' own controls, for their sheets: the objects valsInbox built
    controls: {
      review: { ...dr, status: cap1(String(dr.status || '').replace(/ below$/, ' in the Inbox').replace(/RUN NOW/, 'Run now')) },
      briefs: (v.dispatchSlots || []).map((s) => ({ ...s, name: slotName(s), status: cap1(String(s.status || '').replace(/ below$/, ' in the Inbox')) })),
      briefsBusy: !!v.dispatchBusy,
      briefsProposals: proposals.filter((p) => /^dispatch-/.test(p.key)),
      compost: { proposals: v.compostProposals || [], lastRun: v.compostLastRun, busy: !!v.compostBusy, run: v.runCompostNow },
      promises: { proposals: v.commitmentProposals || [], lastRun: v.commitmentsLastRun, busy: !!v.commitmentsBusy, run: v.runCommitmentsNow, loaded: !!v.commitmentsLoaded },
      todoist: todo,
      mealPrep: v.mealPrep || {},
      guardian: g,
    },
    ladder: {
      options: (v.inboxModes || []).map((m) => ({ value: m.value, label: MODE_SHORT[m.value] || m.label, active: !!m.active, next: m.value === ladderTarget, pick: m.pick })),
      hint: activeMode ? `${MODE_SHORT[activeMode.value]}: ${MODE_HINT[activeMode.value].replace(/^\w/, (c) => c.toLowerCase())}${ladderTarget ? ' The dashed step is the one Nova proposes above.' : ''}` : '',
    },
    dots: loops.map((l) => l.dot),
    summary: `${loops.length} loops${loops.some((l) => l.dot === 'alert') ? ` · ${plural(loops.filter((l) => l.dot === 'alert').length, 'alert')}` : ''}${proposals.length ? ` · ${plural(proposals.length, 'proposal')} wait there` : ''}`,
    openOps: () => app.navigate('ops'),
  };

  const tab = (st.inboxSumTab || 'waiting') === 'filed' ? 'filed' : 'waiting';
  return {
    openCaptureSheet: () => app.openCaptureSheet(),
    inboxSummary: {
      capture,
      ops,
      tab,
      setTab: (t) => app.setState({ inboxSumTab: t === 'filed' ? 'filed' : 'waiting', ...(t === 'filed' ? {} : { inboxKeptOnly: false }) }),
      // mockup 146 frame 7: the grey line, and the filed list narrowed to it
      kept: v.inboxKept || null,
      keptOnly: v.inboxKeptOnly || null,
      connected,
      offline: !!v.isOffline,
      loading: !v.inboxLoaded && connected && !v.isOffline,
      count: pendingAll.length,
      digestLine: [pileLine(), folded.length ? `${plural(folded.length, 'report')} on ${folded.length === 1 ? 'its card' : 'their cards'}` : ''].filter(Boolean).join(' · '),
      rail,
      position: shown.length ? (focusOn ? `1 of ${shown.length}` : `${decidedIds.length + 1} of ${decidedIds.length + deck.length}`) : '',
      subjects: focusOn ? [] : subjects,
      focus: focusOn ? { name: subjects.find((s) => s.key === focusKey)?.name || '', count: shown.length, clear: () => app.setState({ inboxSumFocus: null }) } : null,
      card,
      ghosts: Math.max(0, Math.min(2, shown.length - 1)),
      receipt,
      filed,
      report,
      openCapture: () => app.openCaptureSheet(),
      // QUICK CAPTURE (18 Oct 2026, mockup 103): one box for anything, where the
      // Send-a-link card stood; a link still takes the link lanes
      quickCapture: {
        ...quickCaptureModel(st, app),
        value: v.inboxInput || '',
        setText: (text) => v.setInboxInput?.(text) ?? app.setState({ inboxInput: text }),
        submit: (source, text) => app.quickCapture(source, text),
        enabled: connected,
        links: (st.inboxVideoSent || []).map((e) => ({ key: e.at, ...sentLine(e) })),
      },
      // the batch is this visit's: the screen clears it when it mounts
      resetBatch: () => { if ((st.inboxSumDecided || []).length || st.inboxSumFocus) app.setState({ inboxSumDecided: [], inboxSumFocus: null }); },
    },
  };
}
