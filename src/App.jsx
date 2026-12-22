import { Component, createRef, lazy, Suspense, startTransition } from 'react';
import { Button } from './Controls.jsx';
import { ExerciseSheet } from './ExerciseSheet.jsx';
import { chatDispatchesHere, planWorthy } from './chatLanes.js';
import { classifyLink, RECIPE_WORDS_RE } from './linkKind.js';
import { reportOpening } from './planCard.js';
import { claimForSpeech, setDuckingPreference, ducksOtherAudio } from './audioSession.js';
import { sfxEnabled, setSfxEnabled, previewSfx, primeSfx, releaseSfx } from './sfx.js';
import { hearingChoice, setHearingChoice } from './hearingEngine.js';
import { runEarsTest } from './earsTest.js';
import { unspokenTexts, resumeVerdict } from './speechResume.js';
import { DEFAULT_HOLD, holdTiming } from './turnEnd.js';
import { offerVerdictFor } from './verdictOffer.js';
import { parseVisualStream } from './visualBeats.js';
import { lintSpoken } from './spokenLint.js';
import { voiceAskExtras, intakeAfter, afterApproval, tellMeLine } from './projectVoice.js';
import { stanceOfSpan } from './glassBeats.js';
import { speakableText, parseArtifactBlocks } from './artifactBlocks.js';
import { replyDocument } from './novaStageFacts.js';
import { streamShown, sameWidthTokens, rememberArtifacts, OPEN_EVENT } from './artifactClient.js';
import { cutHeld, asksForRest, HELD_UNHEARD_LINE, budgetCut, spokenBudget } from './turnFold.js';
import { greetDue, standsDown, notePresence } from './greetDue.js';
import { firstClauseCut, artifactOpenerLine, ttsFetchesToStart, ttsFailureAction, resumeAt, decodeWithDeadline } from './voicePacing.js';
import { toSpokenProse } from './spokenProse.js';
import { UNDO_KEY, stashOf, usableUndo } from './chatUndo.js';
import { forceLayout, degrees, GALAXY_MAX_NODES, zoomAt, panBy, recencyAlpha } from './galaxyLayout.js';
import { flushSync } from 'react-dom';
import { recipes, notes, basePlan, reviews, galaxyNamed, galaxyLinks } from './data.js';
import { css } from './css.js';
import { api, getConnection, setConnection, testConnection, OFFLINE_MESSAGE, withIdempotencyKey } from './api.js';
import { pollJob } from './jobPoller.js';
import { replyOnReturn, pendingWorthResuming, unheardRest } from './replyReturn.js';
import { orbReply, coachReply, recipeReply } from './mockAssistants.js';
import { loadLiveCache, saveLiveCache, clearLiveCache, hasLiveCache, idbGet, idbSet } from './liveStore.js';
import { queuedPatch, historyWithQueued, isQueuedId, queuedItemId, localDay } from './outboxOverlay.js';
import { photosToAsk, pruneRecipePhotos } from './artCache.js';
import { alreadyOn, onAmount } from './shopAsk.js';
import { planAdd } from './shopReceipt.js';
import { portionNoun } from './recipeEditDiff.js';
import { planWeek, nextBatches } from './shopWeek.js';
import { gapFromState, todayFood, firstFoodToday } from './foodGapState.js';
import { shortDate } from './foodGap.js';
import { OfflineMark } from './OfflineCard.jsx';
import { loadOutbox, saveOutbox, isOfflineError, macUnreachable, makeOutboxItem, newIdempotencyKey, drainItems, idemSafe } from './outbox.js';
import { snapshotPass } from './syncPass.js';
import { createTurnPhase, createSyncGate, bindTurnPhase } from './turnPhase.js';
import { createNetRing, createTurnNet, watchResources, bindTurnNet, STALL_TICK_MS } from './turnNet.js';
import { createSnapshotLog, snapshotFields } from './snapshotLog.js';
import { loadBests, mergeBests, saveBests, pickBests, routineLiftIds } from './bestsCache.js';
import { pauseSession, resumeSession, isPaused, setSessionMinutes } from './sessionClock.js';
import { syncHealth } from './healthSync.js';
import { syncWidgets } from './widgetBridge.js';
import { applyAppearance, getNovaTheme, getCalm, getCoreStyle, saveCoreStyle, getNovaStyle, getMaterial, getGlow, getGlowQuiet, applyGlow } from './theme.js';
import { getTabOrder, saveTabOrder } from './tabOrder.js';
import { savePinned } from './pinned.js';
import { getFuelCards, saveFuelCards } from './fuelCards.js';
import { logDate as viewedLogDate, loggedLine, dayWord, removalFor } from './fuelDay.js';
import { depthOf, edgeDragInProgress, isStandalone } from './edgeBack.js';
import { readGuidesSeen, markGuideSeen } from './guides.js';
import { whereAmI, readWhereInputs } from './where.js';
import { playPush, playPop } from './settingsNav.js';
import { freeze, grow, shrink, noteTap, takeTap, scrollToTop } from './pageMotion.js';
import { leave as handLeave, arrive as handArrive, discard as handDiscard } from './handoff.js';
import { opensSessionFrom } from './sessionReopen.js';
import { measure as settleMeasure, play as settlePlay, noteInput as settleNoteInput } from './settle.js';
import { growTapFor, foldFrom } from './motion/briefingGrow.js';
import { watchConsult } from './motion/consultFeed.js';
import { pageMove, pageKey } from './pageMoveRule.js';
import { startSkyRest } from './skyRest.js';
import { EdgeBack } from './EdgeBack.jsx';
import { NOTE_TYPE_COLOR } from './vals/shared.js';
import { wishChip } from './vals/quickCapture.js';
import { CURRENT_VERSION, eatOutParams, eatOutHasBudget, ingredientNoun } from './vals/valsRecipes.js';
import { startDecision, tickedSets } from './sessionGuard.js';
import { PRACTICE_SCENE_KEY, stripPracticeDirective, stillPreparing, shorten as shortenPractice } from './vals/valsPractice.js';
import { parseBriefingVoice, explainQuestion } from './briefingVoice.js';
import { scaleMacros, portionName, validPortion } from './portion.js';
import { linkify as todoLabel } from './vals/valsTodos.js';
import { stashFromHistory } from './stashActions.js';
import { createValsMemo, verifyVals } from './vals/compose.js';
import { glassSnapshot, bindGlassSentences } from './novaThreadFacts.js';
import { wishlistFromHistory } from './wishlistActions.js';
import { upsertInboxRecord, omitKey } from './inboxSummaryFacts.js';
import { READ_MS, unreadOnScreen, openedNow } from './readSignal.js';
import { SCREEN_KEYS } from './screenKeys.js';
import { Sidebar } from './Sidebar.jsx';
// THE DAILY FIVE — statically imported, never lazy. These are what a session
// actually opens on: Mission (the default screen), Voice (where the morning
// brief lands), Inbox, Recipes/Fuel and Train. Making any of them lazy would
// put a Suspense fallback in front of the first thing he sees.
import { MissionControl } from './screens/MissionControl.jsx';
import { Inbox } from './screens/Inbox.jsx';
import { Voice } from './screens/Voice.jsx';
import { Recipes } from './screens/Recipes.jsx';
import { Workouts } from './screens/Workouts.jsx';
import { MobileChrome } from './MobileChrome.jsx';
import { RecordMoment } from './RecordMoment.jsx';
import { confirmedRecords } from './recordKit.js';
import { FloatingCore } from './FloatingCore.jsx';
import { DynamicIsland } from './DynamicIsland.jsx';
import { notify, dismissIsland } from './island.js';
import { islandReceiptDue, sharedLine, ISLAND_RECEIPT_MS } from './captureReceipt.js';
import { tickReceipt } from './receipt.js';
import { moveDays, demotesOn, makeupBody, makeupTitle } from './makeupMenu.js';
import { makeupsToday, dayLine } from './makeupJoin.js';
import { PROFILE_SECTIONS, normaliseSections, knowsOf, sectionTitle, isProfileTalkVoice, isProfileResumeVoice, isProfileStopVoice, profilePauseLine } from './profileSections.js';
import { profileCoverage } from '../server/lib/profileCoverage.js';
import { plainCause } from '../server/lib/plainCause.js';
import { fitSets, applyDrops } from './fitSets.js';
import { readVideoLink, readLink } from './videoDrop.js';
import { isLongForm } from './captureTag.js';
import { journalActions } from './journalActions.js';
import { pickReviewItem } from './reviewPick.js';
import { GAPS as REVIEW_GAPS, nextStep as nextReviewStep, shiftISO, localISO, demoDrawn, DEMO_UNREVIEWED } from './reviewDemo.js';
import { loadCode, codeFromHistory, commit as codeCommit, shelve as codeShelve, restore as codeRestore, switchWorkspace as codeSwitchWorkspace, newSession as codeNewSession } from './codeActions.js';
import { demoMoneyState, demoVariant, demoWrites } from './moneyDemo.js';
import { demoShopState, shopDemoVariant, demoTurn } from './shopDemo.js';
import { budgetFromInput } from './moneyParse.js';
import { catOf } from './moneyModel.js';
import { noteScreen } from './arrival.js';
import { crossFadeLook } from './lookFade.js';
import { newStages, jobSettled } from './jobBeats.js';
import { bareOpen, webTarget, isMacDevice } from './macTargets.js';
import { setPortalBridge } from './portal/portalBridge.js';
import { previewLine } from './islandCore.js';
import { coachSuggestions } from './coachSuggestions.js';
import { nowPlayingSpeaking, nowPlayingIdle } from './nowPlaying.js';
import { ContextMenuHost } from './ContextMenu.jsx';
import { HoldLabelHost } from './GlassButton.jsx';
import { VoicePresence } from './VoicePresence.jsx';
import { deviceName, deviceId, textKey, pendingTurns, mergeRecord, trimConsult, answeredBy } from './conversationSync.js';
import { heardOn, dayKey } from './firstLine.js';
import { firstThingNow, pickFirstThing, heardWith } from './firstThingTurn.js';
import { ReplySheet } from './ReplySheet.jsx';
import { Interactive } from './Interactive.jsx';
import { WakeWord } from './WakeWord.jsx';
import { reportBargeIn, reportTurnEnd } from './useDictation.js';
import { markListen, lastListenEnd, noteNovaSpeaking, novaSpeakingNow } from './listenCause.js';
import { isContinuation, continueWindowClosed, isCorrection, stripEcho, FIX_MS } from './turnSense.js';
import { echoScore, contentWords } from './bargeIn.js';
import { captureInterrupt, interruptNote, interruptFresh, replyInAir, lineSpeaks, capUnsaid, airWithBrowser } from './interruptTurn.js';
import { briefCounts, briefDoneLine, briefCard } from './briefCounts.js';
import { countsAsEmpty, afterEmpty } from './listenRules.js';
import { runMicCheck } from './micCheck.js';
import { measureGlass, glassSummary } from './glassMeter.js';
import { applyTrainToday, todayPlanFor } from './trainToday.js';
import { IslandFeed } from './IslandFeed.jsx';
import { ModelChoicePrompt } from './ModelChoicePrompt.jsx';
import { CoachApplySheet } from './CoachApplySheet.jsx';
import { PortionSheet } from './PortionSheet.jsx';
import { Boot } from './Boot.jsx';
import { haptic, isNativeShell } from './haptics.js';
import { lineKey } from './productKey.js';
import { leaveMs, prefersReducedMotion } from './inboxLeave.js';
import { parseInSession, parseStart, applyInSession, matchRoutine } from './gymVoice.js';
import { parseSettings } from './settingsVoice.js';
import { cleanPath } from './settingsModel.js';
// 0.05s of silence — a REAL source, so iOS accepts the gesture and unlocks
// the element for the reply that arrives seconds later.
// two /api/tts requests in flight per reply: one rendering, one ready behind
// it (src/voicePacing.js; the server's own line is NOVA_TTS_CONCURRENCY)
const TTS_MAX_IN_FLIGHT = 2;
const SILENT_WAV = 'data:audio/wav;base64,UklGRjIAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQ4AAAAAAAAAAAAAAAAAAAAAAA==';

import { attachSpeechElement, resumeAudioGraph, releaseAudioGraph, decodeSpeech, playSpeechBuffer, graphRunning, holdSyntheticSpeech, warmAudioGraph } from './audioLevel.js';
import { noteSpokenSentence, cutSpeech, beginReply, onSpeech, stanceNow } from './speechClock.js';
import { watchForUpdate, applyUpdate, attemptsFor } from './buildCheck.js';
import { kcalFromMacros } from './fuelRead.js';
import { stampArea } from './areaHue.js';

// Code-split: ZXing (barcode decoding) is a sizeable dependency that only
// the food-log barcode flow needs — no reason to ship it in everyone's
// initial bundle when most loads never touch it.
const BarcodeScanner = lazy(() => import('./BarcodeScanner.jsx').then((m) => ({ default: m.BarcodeScanner })));

// THE LAZY SCREENS. One 968KB chunk meant every cold start — and iOS reclaims
// a backgrounded PWA often — parsed the whole app before first paint. These
// nine are heavy and rarely the screen a session STARTS on, so they load on
// demand. `prefetchScreens()` below then pulls them in during idle, so the
// only load that ever waits is one that beat the idle callback: after that,
// navigation is as instant as it was when everything shipped up front.
// Each import resolves the NAMED export to a default — same shape the
// BarcodeScanner split above already uses.
const lazyScreen = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));
const SCREEN_LOADERS = {
  galaxy: () => import('./screens/Galaxy.jsx'),
  money: () => import('./screens/Money.jsx'),
  ops: () => import('./screens/Ops.jsx'),
  journal: () => import('./screens/Journal.jsx'),
  settings: () => import('./screens/Settings.jsx'),
  stash: () => import('./screens/Stash.jsx'),
  wishlist: () => import('./screens/Wishlist.jsx'),
  shopping: () => import('./screens/Shopping.jsx'),
  ambient: () => import('./screens/Ambient.jsx'),
  code: () => import('./screens/ClaudeCode.jsx'),
  projects: () => import('./screens/Projects.jsx'),
  todos: () => import('./screens/Todos.jsx'),
  notes: () => import('./screens/Notes.jsx'),
  library: () => import('./screens/Library.jsx'),
  // the Leader, built around his growth (mockup 124, 6 Dec 2026); the Blend 1
  // page (screens/Leader.jsx) is retired from the route, not yet deleted
  leader: () => import('./leader/LeaderScreen.jsx'),
  practice: () => import('./screens/Practice.jsx'),
  briefing: () => import('./screens/Briefing.jsx'),
  index: () => import('./screens/Index.jsx'),
  documents: () => import('./screens/Documents.jsx'),
};
const Galaxy = lazyScreen(SCREEN_LOADERS.galaxy, 'Galaxy');
const Money = lazyScreen(SCREEN_LOADERS.money, 'Money');
const Ops = lazyScreen(SCREEN_LOADERS.ops, 'Ops');
const Journal = lazyScreen(SCREEN_LOADERS.journal, 'Journal');
const Settings = lazyScreen(SCREEN_LOADERS.settings, 'Settings');
const Stash = lazyScreen(SCREEN_LOADERS.stash, 'Stash');
const Wishlist = lazyScreen(SCREEN_LOADERS.wishlist, 'Wishlist');
const Shopping = lazyScreen(SCREEN_LOADERS.shopping, 'Shopping');
const Ambient = lazyScreen(SCREEN_LOADERS.ambient, 'Ambient');
const ClaudeCode = lazyScreen(SCREEN_LOADERS.code, 'ClaudeCode');
const Projects = lazyScreen(SCREEN_LOADERS.projects, 'Projects');
const Todos = lazyScreen(SCREEN_LOADERS.todos, 'Todos');
const Notes = lazyScreen(SCREEN_LOADERS.notes, 'Notes');
const Library = lazyScreen(SCREEN_LOADERS.library, 'Library');
const Leader = lazyScreen(SCREEN_LOADERS.leader, 'Leader');
const Practice = lazyScreen(SCREEN_LOADERS.practice, 'Practice');
const Briefing = lazyScreen(SCREEN_LOADERS.briefing, 'Briefing');
const Index = lazyScreen(SCREEN_LOADERS.index, 'Index');
const Documents = lazyScreen(SCREEN_LOADERS.documents, 'Documents');

// The OVERLAYS — every one is conditionally rendered (a modal, a sheet, an
// overlay), so none of them is ever part of a first paint. RecipeOverlay
// alone is 33KB of the initial bundle for a view that only exists after a
// recipe is tapped. Same lazy treatment, same idle prefetch below.
const OVERLAY_LOADERS = {
  recipeOverlay: () => import('./RecipeOverlay.jsx'),
  recipeSheet: () => import('./RecipeSheet.jsx'),
  addRecipeModal: () => import('./AddRecipeModal.jsx'),
  recipeNewSheet: () => import('./screens/RecipeNewSheet.jsx'),
  ingestModal: () => import('./IngestModal.jsx'),
  ingestReview: () => import('./IngestReview.jsx'),
  outboxView: () => import('./OutboxView.jsx'),
  verdictCard: () => import('./VerdictCard.jsx'),
  artifactViewer: () => import('./ArtifactViewer.jsx'),
  // THE PORTAL (mockup 134): his Mac over any screen; noVNC loads with it
  portal: () => import('./portal/PortalScreen.jsx'),
  reviewSheet: () => import('./ReviewSheet.jsx'),
  mentorPage: () => import('./mentors/MentorPage.jsx'),
  mentorNews: () => import('./mentors/NewsPage.jsx'),
};
const RecipeOverlay = lazyScreen(OVERLAY_LOADERS.recipeOverlay, 'RecipeOverlay');
const RecipeSheet = lazyScreen(OVERLAY_LOADERS.recipeSheet, 'RecipeSheet');
const AddRecipeModal = lazyScreen(OVERLAY_LOADERS.addRecipeModal, 'AddRecipeModal');
const RecipeNewSheet = lazyScreen(OVERLAY_LOADERS.recipeNewSheet, 'RecipeNewSheet');
const IngestModal = lazyScreen(OVERLAY_LOADERS.ingestModal, 'IngestModal');
const IngestReview = lazyScreen(OVERLAY_LOADERS.ingestReview, 'IngestReview');
const OutboxView = lazyScreen(OVERLAY_LOADERS.outboxView, 'OutboxView');
const VerdictCard = lazyScreen(OVERLAY_LOADERS.verdictCard, 'VerdictCard');
const ArtifactViewer = lazyScreen(OVERLAY_LOADERS.artifactViewer, 'ArtifactViewer');
const PortalScreen = lazyScreen(OVERLAY_LOADERS.portal, 'PortalScreen');
const ReviewSheet = lazyScreen(OVERLAY_LOADERS.reviewSheet, 'ReviewSheet');
const MentorPage = lazyScreen(OVERLAY_LOADERS.mentorPage, 'MentorPage');
const NewsPage = lazyScreen(OVERLAY_LOADERS.mentorNews, 'NewsPage');
// the clock src/turnNet.js sets against Resource Timing's (the same timeline)
const perfNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

// What a not-yet-parsed screen shows. Deliberately quiet: a chunk parse is
// tens of milliseconds after the idle prefetch, so anything busier than this
// would flash. Not a spinner — spinners read as "something is wrong".
function ScreenFallback() {
  return (
    <div style={css('display:flex;align-items:center;justify-content:center;min-height:60vh')}>
      <span style={css('width:9px;height:9px;border-radius:50%;background:var(--nv-acc);opacity:.5;animation:novaPulse 1.4s ease-in-out infinite;animation-play-state:var(--nv-anim)')}></span>
    </div>
  );
}

// Pull every lazy chunk in the background once boot has settled. The service
// worker precaches them all (globPatterns covers **/*.js), so this is about
// having them PARSED and in module cache before he taps, not about network.
// requestIdleCallback is unavailable in Safari — feature-detected, with a
// timeout fallback rather than an assumption.
// The audio graph costs a desktop browser ~240 ms of main thread to build
// (audioLevel.js). Two seconds after boot has settled, in an idle slice, so it
// lands on a still screen and not on the Home entrance or the first listen.
function warmAudioGraphWhenStill() {
  setTimeout(() => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => warmAudioGraph(), { timeout: 4000 });
    else warmAudioGraph();
  }, 2000);
}
let screensPrefetched = false;
function prefetchScreens() {
  if (screensPrefetched) return;
  screensPrefetched = true;
  const run = () => { for (const load of [...Object.values(SCREEN_LOADERS), ...Object.values(OVERLAY_LOADERS)]) load().catch(() => {}); warmAudioGraphWhenStill(); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 6000 });
  else setTimeout(run, 3000);
}
// Nav intent: pointerdown on a nav row warms that screen's chunk before the
// tap even completes. Harmless when already loaded — import() is memoized.
function warmScreen(screen) {
  const load = SCREEN_LOADERS[screen];
  if (load) load().catch(() => {});
}

// Personalization — appearance now lives in src/theme.js (Settings picks the
// theme + calm mode at runtime; tokens are CSS custom properties in index.css).
const USER_NAME = 'Hayden';
const WAKE_WORD = true;
// one definition of "the recipe is closed", for the ✕ and for a back
// the Coach sheet's own asking state (summary Train), let go when it closes
const TRAIN_COACH_CLOSED = { trainSumAskWhy: null, trainSumWhyPick: null, trainSumWhyText: '', trainSumPassed: null };
const RECIPE_CLOSED = { openRecipeId: null, recipeRemovals: [], recipeRemovalPrompt: false, recipeEdit: null, recipeEditError: null, recipeReceipt: null, shopReceipt: null };
// the shopping list's writes, one family in the Outbox: a tick or an Undo
// never overtakes the add it belongs to (mockup 142)
const SHOP_KINDS = new Set(['shopping', 'shopTick', 'shopRemove', 'shopQty']);
// what he ate, one family too: an un-tick never overtakes its tick
const FOOD_KINDS = new Set(['food', 'rotationEaten', 'rotationConsumed']);
// THE MAC ANSWERED BUT COULD NOT (iCloud refused its vault read, a 5xx, a
// timeout, a rate limit): his write is not wrong. A 4xx is a real refusal.
const macCouldNot = (e) => { const s = Number(e?.status); return s >= 500 || s === 408 || s === 429; };
const heldKey = (kind) => (FOOD_KINDS.has(kind) ? 'foodHeldError' : 'shopHeldError');

// Hash-routed screens (#/recipes etc.) so deep links and the back button work
// on GitHub Pages without a server-side router.
// EVERY screen the render block below can actually draw lives in SCREEN_KEYS
// (src/screenKeys.js, moved there in P3 so the Index's test can read it). That
// list and the render block are one contract: a key there with no renderer, or
// a renderer whose key is missing there, is a blank page — and NOTHING is
// logged. server/test/indexRows.test.js holds the two to each other.

// An unknown key is a bug in the caller, not something to render around. Send
// him somewhere real, and say so in the console so the bad call is findable —
// silence is what made the original take a screenshot to notice.
// the pages pushed over Fuel, by their history entry (Recipes, the Monday check-in)
const FUEL_VIEWS = { fuelRecipes: 'recipes', fuelCheckin: 'checkin' };
const fuelViewOf = (hs) => FUEL_VIEWS[hs?.novaView] || null;

export function resolveScreen(key) {
  if (SCREEN_KEYS.includes(key)) return key;
  console.warn(`navigate: no screen called "${key}" — falling back to mission`);
  return 'mission';
}

const ACTIVE_SESSION_KEY = 'novaos.activeSession';
const QUICK_PLAN_KEY = 'novaos.quickPlan';
// A logged-but-unsaved workout is a DRAFT, not disposable state. The old 20h
// TTL silently DELETED the session on expiry — an evening workout reopened
// after ~2pm the next day was gone, ticked sets and all (it bit twice). Now:
// kept for 7 days; a fresh session (<12h) drops you straight back into it,
// an older one waits as the RESUME card on Train with its age shown.
const SESSION_KEEP_MS = 7 * 24 * 3600_000;
const SESSION_REOPEN_MS = 12 * 3600_000;

function restoreActiveSession() {
  const out = {};
  try {
    const saved = JSON.parse(localStorage.getItem(ACTIVE_SESSION_KEY) || 'null');
    if (saved?.workoutSession && Date.now() - (saved.savedAt || 0) < SESSION_KEEP_MS) {
      out.workoutSession = saved.workoutSession;
      out.editingSessionId = saved.editingSessionId || null;
      out.workoutSessionSavedAt = saved.savedAt || null;
      if (Date.now() - (saved.savedAt || 0) < SESSION_REOPEN_MS) {
        // mid-workout: pick up right where he left off, on the logger itself.
        // The installed app reopens at its start URL (no hash, so Home): a
        // workout he is in the middle of opens instead, unless he came in
        // through a link to somewhere else (a Shortcut, the capture icon).
        out.workoutsView = 'session';
        out.trainTab = 'gym';
        if (opensSessionFrom(typeof location === 'undefined' ? '' : location.hash)) out.screen = 'workouts';
      }
      out.restoredSession = true;
    } else if (saved) {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
    const plan = JSON.parse(localStorage.getItem(QUICK_PLAN_KEY) || 'null');
    if (plan?.quickPlan && Date.now() - (plan.savedAt || 0) < SESSION_KEEP_MS) {
      out.quickPlan = plan.quickPlan;
    } else if (plan) {
      localStorage.removeItem(QUICK_PLAN_KEY);
    }
  } catch { /* corrupt storage — start clean */ }
  return out;
}
// Chat transcripts survive an iOS tab reclaim — the conversation (and the UI
// promise "CONTINUES ACROSS DAYS") used to live only in memory, so backgrounding
// the app could eat the thread AND any in-flight answer's context.
const CHATS_KEY = 'novaos.chats';
const CHAT_KEEP = 40; // messages per chat — enough thread, bounded storage
// The conversation record (src/conversationSync.js): which versions of which
// lines this device has delivered, and where "New chat" last started a page.
const CONV_SYNCED_KEY = 'novaos.convSynced';
const CONV_SYNCED_KEEP = 400;
const CONV_FROM_KEY = 'novaos.voiceChatFrom';
// THE CODE RUNS IN FLIGHT, by job id, so a relaunch can finish them
// (pollCodeRun / resumeCodeRuns). A day old is a run nobody is waiting on.
const CODE_RUNS_KEY = 'novaos.codeRuns.pending';
const CODE_RUN_LOST = 'Nova lost track of this run: the server restarted before it could hand the answer back. Anything it changed is in Changes below, for you to keep or shelve.';
function pendingCodeRuns() {
  try {
    const d = JSON.parse(localStorage.getItem(CODE_RUNS_KEY) || '{}') || {};
    const out = {};
    for (const k of ['code', 'spar']) {
      const r = d[k];
      if (r && typeof r.jobId === 'string' && Date.now() - (r.sentAt || 0) < 24 * 3600_000) out[k] = r;
    }
    return out;
  } catch { return {}; }
}
function rememberCodeRun(kind, run) {
  try { localStorage.setItem(CODE_RUNS_KEY, JSON.stringify({ ...pendingCodeRuns(), [kind]: run })); } catch { /* private mode: this visit still polls */ }
}
function forgetCodeRun(kind) {
  try { const d = pendingCodeRuns(); delete d[kind]; localStorage.setItem(CODE_RUNS_KEY, JSON.stringify(d)); } catch { /* private mode */ }
}
function restoreChats() {
  try {
    const d = JSON.parse(localStorage.getItem(CHATS_KEY) || 'null');
    if (!d || Date.now() - (d.savedAt || 0) > SESSION_KEEP_MS) return {};
    const out = {};
    for (const k of ['voiceChat', 'coachChat', 'codeChat']) {
      if (Array.isArray(d[k]) && d[k].length) out[k] = d[k];
    }
    return out;
  } catch { return {}; }
}

// Composer drafts (capture box, journal entry) survive a reclaim/refresh the
// same way the workout session does — typed thoughts are never disposable.
const DRAFTS_KEY = 'novaos.drafts';
function restoreDrafts() {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFTS_KEY) || 'null');
    if (!d || Date.now() - (d.savedAt || 0) > SESSION_KEEP_MS) return {};
    const out = {};
    if (d.inboxInput) out.inboxInput = d.inboxInput;
    if (d.journalComposerText) out.journalComposerText = d.journalComposerText;
    return out;
  } catch { return {}; }
}

function screenFromHash() {
  // #/projects/<id> is the Projects screen with a project open: the screen is the first segment
  const h = (typeof window !== 'undefined' ? window.location.hash : '').replace(/^#\/?/, '').split('?')[0].split('/')[0];
  return SCREEN_KEYS.includes(h) ? h : 'mission';
}

// A notification carries a deep link — "#/inbox?open=<recordId>" — so tapping
// "Watched and filed" lands ON the thing that was filed, not on a list he has
// to search. Anything Nova files without asking has to be one tap from being
// seen; that is the trade for not asking.
function hashParams() {
  const q = (typeof window !== 'undefined' ? window.location.hash : '').split('?')[1];
  if (!q) return {};
  const out = {};
  for (const [k, v] of new URLSearchParams(q)) out[k] = v;
  return out;
}

// The live* state keys that survive a backend outage: saved to localStorage on
// every successful sync, hydrated back when the server can't be reached.
// Note details and photo blob URLs are deliberately excluded (blobs don't
// serialize; details re-fetch on demand).
// Photos staged for a food scan, kept where an iOS eviction cannot reach them.
// See persistFoodScanPhotos() for why this is session- and not local-storage.
const FOOD_PHOTO_KEY = 'novaos.foodScanPhotos';
// THE LIVE SCENE, BACK AFTER A RELOAD. iOS reclaims a backgrounded PWA often,
// and a rehearsal is exactly the thing he puts the phone down in the middle
// of. What was said and which lamps lit come back with the session id, so
// the next line continues the same scene on the server. A reply that was
// still on its way when the page died is not recoverable from here; the
// script says so rather than waiting on it forever.
const PRACTICE_WHO = new Set(['you', 'partner', 'system', 'nova']);
function restorePracticeScene() {
  const empty = { practiceScene: null, practiceScript: [], practiceLit: {} };
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(PRACTICE_SCENE_KEY);
    const s = raw ? JSON.parse(raw) : null;
    if (!s || !s.sessionId || !s.slug) return empty;
    const script = (Array.isArray(s.script) ? s.script : [])
      .filter((l) => l && typeof l.text === 'string' && PRACTICE_WHO.has(l.who))
      .map(({ who, text, at }) => ({ who, text, at }))
      .slice(-80);
    if (script.length && script[script.length - 1].who === 'you') {
      script.push({ who: 'system', text: 'Nova reloaded while that line was on its way. If no answer arrives, say it again.', at: Date.now() });
    }
    return {
      practiceScene: { slug: s.slug, scenario: s.scenario || null, sessionId: s.sessionId, setting: s.setting || '', other: s.other || '', moves: Array.isArray(s.moves) ? s.moves : [] },
      practiceScript: script,
      practiceLit: s.lit && typeof s.lit === 'object' ? s.lit : {},
      practiceOpen: s.slug,
    };
  } catch { return empty; }
}

export function restoreFoodScanPhotos() {
  try {
    const raw = sessionStorage.getItem(FOOD_PHOTO_KEY);
    const list = raw ? JSON.parse(raw) : null;
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x.startsWith('data:')).slice(0, 5) : [];
  } catch { return []; }
}

const CACHED_LIVE_KEYS = [
  'liveNotes', 'liveLibrary', 'liveLeader', 'livePractice', 'liveCalendar', 'liveRecipes', 'liveRecipeProfile', 'liveRotation',
  'liveFoodLog', 'liveFoodHistory', 'liveFoodRecent', 'liveFoodDays', 'liveFuelBreak', 'liveNutritionMonth', 'liveNutritionWeek', 'liveShoppingList', 'liveStash', 'liveProjects', 'liveBeliefsHome', 'liveHealthInsight', 'liveHealthDays', 'liveStreaks',
  'liveWorkoutExercises', 'liveWorkoutMuscleGroups', 'liveWorkoutTrackingTypes',
  'liveWorkoutRoutines', 'liveWorkoutArchived', 'liveWorkoutSchedule', 'liveWorkoutWeekdays', 'liveWorkoutProgressions', 'liveWorkoutGoals', 'liveGoalBoard', 'liveCarryovers', 'liveTrainOverview',
  'liveJournalEntries', 'liveGraph', 'liveInbox', 'liveDispatch', 'liveCompost', 'liveTodoist', 'liveTodos', 'liveGuardian', 'liveMoney',
  // fetched every sync anyway — excluding them just blanked flagship surfaces
  // (About You, Daily Review card, learning panel) on every phone reload
  'liveDailyReview', 'liveProfile', 'liveLearning', 'liveReviewToday',
  // the surfaces added this week — omitted here they went BLANK the moment the
  // Mac slept, which is exactly when the phone is all he has
  'liveOps', 'liveOvernight', 'liveSkills', 'livePulse',
  // the daily technique — cached so the card survives the Mac sleeping
  'liveRepertoire',
  // offline mode (2 Nov 2026): Train's "on today's card", Fuel's check against
  // training and the evening wrap read these, and each went blank with no Mac
  'liveTrainToday', 'liveFuelCross', 'liveWrap', 'liveInstruments', 'liveCommitments',
  'liveStuck',
  // the Stream self-labels with timestamps, so a cached copy degrades honestly
  'liveOpsStream',
  // the Leader's growth record (mockup 124): Home's box draws from it
  'liveLeaderGrowth',
];

const INBOX_MODE_KEY = 'novaos.inboxMode';
const INBOX_MODES = ['review-all', 'auto-high', 'auto-all'];

// "…and play it in the browser" — the hand's final page opens for real when the run lands
const OPEN_WHEN_DONE_RE = /\b(?:play|open|put|watch|read|show)\b[^.?!]{0,80}?\bin (?:the|a|your|nova'?s|its own) browser\b|\bfor real\b|\bso i can (?:watch|read|see|listen)\b|\bplaying in (?:a|the|your) browser\b|\bopen(?:ed)? (?:it |that )?(?:up )?properly\b/i;
// "wrap the day" — a counting question, answered by code, never the model
const WRAP_RE = /^\s*(?:hey nova[,\s]+)?(?:can you |could you |please )?(?:wrap (?:up )?(?:the |my |today'?s? )?day|wrap (?:it |things )?up|wrap today|how did (?:today|my day) go|how did i (?:do|go|eat) today|did i (?:hit|make) (?:my )?(?:the )?(?:protein|floor|protein floor|targets?)(?: today)?)[.?!\s]*$/i;
// The wrap on the glass: the three numbers, then the one thing tomorrow needs.
function wrapStageCard(w) {
  const f = w?.facts || {};
  const items = [];
  if (f.targets?.kcal) items.push({ name: `${Math.round(f.eaten?.kcal || 0).toLocaleString()} / ${f.targets.kcal.toLocaleString()} kcal`, note: f.kcalLeft > 0 ? `${Math.round(f.kcalLeft).toLocaleString()} LEFT` : f.kcalLeft < 0 ? `${Math.round(-f.kcalLeft).toLocaleString()} OVER` : 'ON TARGET' });
  else items.push({ name: `${Math.round(f.eaten?.kcal || 0).toLocaleString()} kcal logged`, note: 'NO TARGET' });
  if (f.targets?.protein) items.push({ name: `${f.eaten?.p || 0} / ${f.targets.protein} g protein`, note: f.floorMet ? 'FLOOR' : `${f.proteinShort} G SHORT`, tone: f.floorMet ? 'good' : 'gold' });
  else items.push({ name: `${f.eaten?.p || 0} g protein`, note: 'NO FLOOR' });
  if (w?.closer) items.push({ name: `${w.closer.name} ${w.closer.inFridge ? '· in the fridge' : '· on the plan'}`, note: `+${w.closer.protein}G`, tone: 'good' });
  if (w?.ask?.text) items.push({ name: `Tomorrow: ${w.ask.text}`, note: null });
  return { kind: 'list', label: 'WRAP THE DAY', tone: f.floorMet === false ? 'gold' : 'good', items, foot: f.date || null };
}

const INTAKE_LABEL = { sex: 'Sex', age: 'Age', heightCm: 'Height (cm)', weightKg: 'Weight (kg)', bodyFatPct: 'Body fat (%)', activity: 'Activity', goal: 'Goal', pace: 'Pace', eating: 'Eating style' };

// THE WALL STAYS BETWEEN TURNS (8 Nov 2026): the lookup's cards (keys lk:…)
// are his references until a new lookup replaces them, "clear the screen"
// or sleep; the model's own panels start fresh each turn.
const keepLookupVisuals = (vis) => Object.fromEntries(Object.entries(vis || {}).filter(([k]) => k.startsWith('lk:')));
const dropLookupVisuals = (vis) => Object.fromEntries(Object.entries(vis || {}).filter(([k]) => !k.startsWith('lk:')));

export const POCKET_CARD_MS = 7000;

export default class App extends Component {
  constructor(props) {
    super(props);
    // A callback ref, not createRef: Galaxy is a lazy chunk, so on the
    // componentDidUpdate that switches screens its canvas does not exist yet
    // and startGalaxy bails — the first visit after a cold load stayed blank
    // until some unrelated state change retried it. The ref fires when the
    // canvas actually mounts, which is the moment the loop can start.
    this.galaxyRef = (el) => {
      this.galaxyRef.current = el;
      if (el && this.state.screen === 'galaxy') this.startGalaxy();
    };
    this.galaxyRef.current = null;
    // the Galaxy's view (pinch-zoom + pan) lives here, not in state: a gesture
    // moves it every frame and the whole app must not re-render for that
    this.gView = { s: 1, tx: 0, ty: 0 };
    this.gPtrs = new Map();
    this.mainRef = createRef();
    this.ivs = [];
    this.pollers = {};
    this.recipes = recipes;
    this.notes = notes;
    this.basePlan = basePlan;
    this.reviews = reviews;
  }

  state = {
    screen: screenFromHash(), booted: false,
    // demo → no backend configured; connecting → configured, first fetch pending;
    // connected → last sync succeeded; offline → configured but unreachable.
    connectionStatus: typeof window !== 'undefined' && getConnection() ? 'connecting' : 'demo',
    lastSyncAt: null,
    liveGraph: null,
    paletteOpen: false, recallResults: [],
    micOn: true, orbInput: '',
    voiceChat: [], voiceBusy: false, voiceSpeaking: false, liveTts: null,
    // 'contest' while the sentence in the air pushes back (4 Oct 2026):
    // mirrored from the captions' clock (speechClock.stanceNow), null otherwise
    voiceStance: null,
    briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0,
    updateReady: null, // a newer Nova is deployed than the one running
    updateTries: 0, updateStage: null, // the tap's progress (buildCheck.applyUpdate)
    voiceConvMode: false, voiceConvPaused: false, voiceAutoListenTick: 0,
    voiceSessionId: typeof localStorage === 'undefined' ? null : (localStorage.getItem('novaos.voiceSession') || null),
    speechVoices: [], speechVoiceURI: typeof localStorage === 'undefined' ? '' : (localStorage.getItem('novaos.speechVoiceURI') || ''),
    coachSessionId: typeof localStorage === 'undefined' ? null : (localStorage.getItem('novaos.coachSession') || null),
    // photos/videos waiting to ride with the next question (data URLs + a
    // thumbnail each); one list, whichever composer he is in
    pendingAttach: [],
    attachBusy: false,
    // the Leader — leadership development: state mirror + its conversation
    liveLeader: null, leaderChat: [], leaderInput: '', leaderBusy: false,
    liveLeaderGrowth: null, // GET /api/leader/growth: the focus, the line, the rows (mockup 124)
    leaderFace: 0, // which face of the Home Leader box he swiped to
    // the Leader page, Blend 1: whom the running turn is asking (the job's
    // roster), his answer just taken (the card holds the Leader's line back
    // for a few seconds), and what he set down this visit, each with its
    // receipt so Undo sits where it happened
    leaderConsult: null, leaderAnswered: null, leaderReceipts: [],
    // PRACTICE — the rehearsal room (design/PRACTICE-PLAN.md): the server's
    // skills, the one opened on the shelf, and the live scene. The scene
    // survives a reload (novaos.practiceScene) until its debrief lands.
    livePractice: null, practiceOpen: null,
    ...restorePracticeScene(),
    practiceDebrief: null, practiceBusy: false, practiceEnding: false, practiceInput: '',
    practiceAddDraft: '', practiceAdding: false, practiceListening: false,
    situationAnswer: '', situationAnswerBusy: false, situationAnswerSaid: null,
    hapticTick: 0, // his haptic reading changed — re-render the row that states it
    // the briefing reader: the loaded document, its playback, listen|read
    briefing: null, briefingLoading: false, briefingError: null, briefingPlay: null, briefingMode: 'listen',
    // round 2 (9 Oct 2026): the end card's save row ({ id, state }, briefingFacts.SAVE_STATES)
    // and an Ask on the stage ({ scope: 'mid' | 'end', at }) while it is open
    briefingSave: null, briefingAsk: null,
    briefingMediaUrls: {}, // key → blob URL, fetched when the briefing opens so the glass never buffers
    liveForge: null, forgeInput: '', forgeBusy: false, browserSignInBusy: false, liveIngestJobs: [],
    leaderSessionId: typeof localStorage === 'undefined' ? null : (localStorage.getItem('novaos.leaderSession') || null),
    voiceSpeak: typeof localStorage === 'undefined' ? true : localStorage.getItem('novaos.voiceSpeak') !== '0',
    // Talking over Nova. On by default: the whole point of a spoken assistant
    // is that it can be interrupted, and the filter errs toward leaving Nova
    // alone (bargeIn.js). Off is one tap away in Settings.
    bargeInOn: typeof localStorage === 'undefined' ? true : localStorage.getItem('novaos.bargeIn') !== '0',
    // 18 Sep: he could only hear Nova off silent or on earphones. The mixing
    // session type the gym fix asked for is the one the ring switch silences.
    audioDucks: ducksOtherAudio(),
    // the reveal's ticks and chime (src/sfx.js) — on unless he turned them off
    sfxOn: sfxEnabled(),
    // which ears: Nova's own (record → the Mac writes it down) or the
    // browser's speech engine. Per device; src/hearingEngine.js
    hearing: hearingChoice(),
    // opt-in (see setWakeWord) and remembered per device
    wakeWordOn: typeof localStorage === 'undefined' ? false : localStorage.getItem('novaos.wakeWord') === '1',
    // bare "Nova, …" as an address (the E.V. study §4B): opt-in, default OFF,
    // and only ever on top of the wake word (src/wakePhrase.js)
    wakeBareOn: typeof localStorage === 'undefined' ? false : localStorage.getItem('novaos.wakeBare') === '1',
    // "take five" (server/lib/standby.js): { on, until } from the snapshot
    // and from the turn that set it; while on, Nova starts nothing aloud
    liveStandby: null,
    // how long a pause has to be before it ends his turn — his choice, because
    // the browser's own endpointer cut him off mid-sentence and offers no knob
    voiceHold: typeof localStorage === 'undefined' ? DEFAULT_HOLD : (localStorage.getItem('novaos.voiceHold') || DEFAULT_HOLD),
    // THE GLASS: the panels a spoken reply raises as it talks. `glassBeats`
    // is what the model named, `glassVisuals` what the server has fetched so
    // far, and `glassSpokenTo` how far the VOICE has got — which is what
    // decides which panel is the hero. See src/glassBeats.js.
    glassBeats: [], glassVisuals: {}, glassSpokenTo: 0,
    // the lookup running for this turn (lib/lookupSprint.js): its query and
    // which pages were read, never the page bodies
    askLookup: null,
    // what "New chat" cleared, so the tap that ends a days-long conversation
    // is undoable like everything else here (his 9 Sep report)
    voiceChatUndo: (() => {
      if (typeof localStorage === 'undefined') return null;
      try { return usableUndo(JSON.parse(localStorage.getItem(UNDO_KEY) || 'null')); } catch { return null; }
    })(),
    sidebarHidden: typeof localStorage === 'undefined' ? false : localStorage.getItem('novaos.sidebarHidden') === '1',
    voiceVoiceId: typeof localStorage === 'undefined' ? '' : (localStorage.getItem('novaos.voiceId') || ''),
    orbChat: [
      { who: 'nova', text: 'Good morning, sir. Sleep recovery is complete and push day is locked for 17:30.' },
      { who: 'you', text: 'Anything I should know before deep work?' },
      { who: 'nova', text: 'Two things: Studio finished your cold-open draft, and you are 84 g short on protein pace. The burrito bowl at 12:30 covers it.' },
      { who: 'you', text: 'When am I free this afternoon?' },
      { who: 'nova', text: 'Claude is out of reach for now, so this one is mine alone: your next free hour is 14:00, after the 13:30 call.', provider: 'local', fallback: true, reason: 'Claude was at its usage limit' },
    ],
    recipeFilter: 'All', openRecipeId: null, servings: 1, recipeInput: '', recipeChat: [],
    recipeAltSelected: null,
    recipeTweakInput: '', recipeTweakBusy: false, recipeTweakError: null, recipeTweakPreview: null, recipeTweakPhotos: [],
    recipeEdit: null, recipeEditBusy: false, recipeEditError: null, recipeReceipt: null,
    coachInput: '', planNote: null,
    // DOCUMENTS (28 Sep 2026): the list loads when the screen opens, never at
    // boot; the viewer is open exactly when artifactOpenId is set
    documents: null, docQuery: '', docFilter: 'all', docSearch: null, artifactOpenId: null,
    // the scripted opener is demo fiction — a live backend starts the real
    // coach conversation clean
    coachChat: (typeof localStorage !== 'undefined' && localStorage.getItem('novaos.connection'))
      ? []
      : [{ who: 'coach', text: "Push day is set — 6 lifts, ~42 minutes. Bench is at 82.5 kg; if bar speed holds on set two, we take the PR single. Ask me for any changes." }],
    plan: null,
    codeInput: '', codeBusy: false,
    codeChat: [],
    codeSessionId: null, codeWorkspace: 'repo', codeModel: 'sonnet',
    codeChanges: null, codeChangesOpen: false, codeCommitMsg: '', codeChangeBusy: false, codeShelf: null,
    // THE CODE SCREEN, round 3 (mockup 89): the review per workspace, his
    // ticks, the receipt while Undo can reach it, today's commits, the runs
    // a switch or New session closed (kept, with Undo), and the project
    // page, a history entry of its own (src/codeActions.js)
    codeChangesBy: {}, codeTicks: {}, codeReceipt: null, codeCommits: [], codeOpenFiles: {}, codeRunOpen: {},
    codeRuns: (() => { try { const r = JSON.parse(localStorage.getItem('novaos.codeRuns') || '[]'); return Array.isArray(r) ? r.slice(0, 12) : []; } catch { return []; } })(),
    codeProject: (() => { try { return screenFromHash() === 'code' && window.history.state?.novaView === 'code' ? (window.history.state.codeProject || null) : null; } catch { return null; } })(),
    codeSection: null, codeSheet: false, codeAway: false, codeSeenAt: null, codeFixture: null, codeBusyAt: null, sparBusyAt: null,
    liveHealthInsight: null, liveHealthDays: null, liveStreaks: null,
    stepsOverlayOpen: false, stepsOverlayMode: 'steps', stepEditDate: null, stepEditValue: '', stepEditWeight: '', moneyRemoveConfirm: null,
    tabOrder: getTabOrder(),
    // the summary Home's Edit Pinned sheet (its own history entry, like the
    // recipe), and a tick that re-renders Home when the pinned order changes
    // (the order itself lives in localStorage, src/pinned.js)
    pinnedEditOpen: false, pinnedTick: 0,
    // the bottom of Fuel in his order, and its Edit sheet (src/fuelCards.js)
    fuelCards: getFuelCards(), fuelCardsEditOpen: false,
    // the summary Fuel page's Recipes list (mockup 59 A · 2): its own history
    // entry on the same #/recipes URL, so the back swipe returns to Fuel
    fuelView: null,
    // THE MONDAY CHECK-IN (mockup 136): GET /api/fuel/checkin, read on Fuel and Home
    fuelCheckin: null, fuelCheckinState: 'idle', fuelCheckinError: null, checkinBusy: false,
    // the body map (mockup 137): the muscle whose sheet is open, and his
    // chest answer while it is on its way to the server
    bodyPart: null, bodyPartsLocal: {}, bodyPartsBusy: false,
    // the one-time feature guides (src/guides.js): which he has already tapped Got it on
    guidesSeen: readGuidesSeen(),
    focusSession: (() => {
      try {
        const f = JSON.parse(localStorage.getItem('novaos.focus') || 'null');
        return f && Date.now() - f.endsAt < 2 * 3600_000 ? f : null;
      } catch { return null; }
    })(),
    liveReviewSummaries: {}, liveReviewStructured: {}, reviewGradesOpen: false,
    liveFoodLog: null, liveFoodHistory: null, liveFoodRecent: null, liveNutritionMonth: null, foodHistoryOpen: false,
    // mockup 143: the slim last 30 logged days (Home's gap rail) and a declared break; the first-log-back receipt
    liveFoodDays: null, liveFuelBreak: null, foodBackReceipt: null, fuelBreakReceipt: null,
    // PICK IT UP — the chain + supermarket finder on Fuel. Budget fields are
    // strings ('' = blank = ignored); until he edits one, the vals prefill
    // them from what is really left of today (eatOutTouched false).
    liveEatOut: null, eatOutOpen: false, eatOutBudget: { kcal: '', p: '', c: '', f: '' }, eatOutTouched: false,
    eatOutBrands: [], eatOutKind: 'all', eatOutMode: 'single', eatOutResults: null, eatOutBusy: false, eatOutRefreshJob: null,
    // retro tracking: null = today; a past YYYY-MM-DD flips the log view and
    // its adds/removes to that day, while today's gauges keep liveFoodLog
    foodLogDate: null, liveFoodLogView: null,
    liveBeliefsHome: null, beliefsView: null, beliefsError: null, beliefsRows: {}, beliefsShowAll: false,
    liveProjects: null, projectsShowAll: false, projectOpen: (() => { try { const m = window.location.hash.match(/^#\/projects\/([0-9a-z]{4,12})/); return m ? m[1] : null; } catch { return null; } })(), projectDetail: null, projectDetailError: null,
    projectThreads: {}, projectSessions: {}, projectAskText: '', projectAskBusy: false,
    // THE VOICE CONVERSATION'S PROJECT (1 Nov 2026): {id, name} while one is
    // attached (every Voice ask carries its projectId), and {sessionId} while a
    // project is being set up by voice (every Voice ask is the intake's turn)
    voiceProject: null, voiceIntake: null,
    projectIntakeText: '', projectIntakeSession: null, projectIntakeBusy: false, projectIntakeTurns: [], projectIntakeError: null, projectIntakeFiled: null,
    liveWishlist: null, wishlistDemo: null, wishlistUi: null, wishlistError: null, wishlistAnswered: null,
    liveStash: null, liveStashFull: null, stashUi: null, stashDemo: null, stashReader: null, stashAddCategory: '', stashAddName: '', stashAddUrl: '', stashAddNote: '', stashAddBusy: false, stashAddError: null, stashRemoveConfirm: null,
    foodLogExtra: null, // optional facts about what is being logged: his words, a barcode, an fdcId, fibre/sugar/sodium
    foodLogItems: null, foodItemUndo: null, // THE ITEMISED PLATE: the lines a scan produced, and the last one dropped
    foodEntryUndo: null, // the last whole meal removed with its ×, held 30s for Undo
    // a rotation dish ticked or un-ticked from Fuel (the strip, or a log row's
    // delete), and the last add, each held 30s with its Undo (src/fuelDay.js)
    rotationReceipt: null, foodLoggedReceipt: null,
    formCheck: null, // FORM CHECK: { exerciseId, exerciseName, protocol, rubric, stage, jobId, result, error }
    foodLogName: '', foodLogP: '', foodLogC: '', foodLogF: '', foodLogKcal: '', foodLogBusy: false, foodLogError: null,
    foodScanNote: '', foodScanPhotos: restoreFoodScanPhotos(), foodScanBusy: false, foodScanSlow: false, foodScanError: null, foodScanQuestion: null, foodLogFillSource: null,
    foodDescribeInput: '',
    // a low-confidence scan's clarifying question stays ANSWERABLE: the photos
    // + note that produced it are kept so an answer can re-run the same scan
    foodScanQAPhotos: [], foodScanQANote: '', foodScanAnswer: '',
    // THE ESTIMATE AS A PLATE, and the conversation that corrects it (26 Sep):
    // every line (even one), his corrections so far, and what he is typing
    foodEstimateLines: null, foodRefineThread: [], foodRefineInput: '',
    barcodeScannerOpen: false,
    noteQuery: '', noteType: 'All', openNoteId: 'n1',
    galaxySel: null, galaxyTypes: null, galaxyOverlay: null, galaxyZoomed: false, reviewIdx: 0,
    ctxMenu: null, // the long-press / right-click menu: { x, y, title?, items }
    verdict: null, verdictBusy: false, // A1 — a question answered as a card
    jobTrayOpen: false, // C3 — in-flight work, visible
    prCelebration: null, // D2 — the star moment when a save contains PRs (recordKit.confirmedRecords, one per lift)
    prIndex: 0, // which of them is playing; each waits for his dismissal
    // NOVA LIVE — native conversation from the orb, on any screen
    liveTalkOn: false, liveInput: '', liveAsk: '', liveReply: '', liveVerdictOffer: null, liveVerdict: null,
    // the transcript pop-up is OPT-IN (long-press the core) — his ask: the
    // icon alone, no text box interrupting what he's doing. liveMicOpen is
    // the mic's TRUE state, reported up from the dictation hook, so the orb
    // can colour itself listening without lying (the old `micOn` is a
    // settings flag that defaults on — it said "listening" permanently).
    liveTextOpen: false, liveMicOpen: false, voiceScreenMic: false, voicePendingOffer: null,
    // his recorded words being written down by the Mac, per microphone
    // ({ presence, screen }), reported up like the mic (novaThreadFacts.thinkingOf)
    voiceHearing: {},
    intake: null, // THE INTAKE interview in progress: { facts, idx, questions, known }
    profileTalk: null, // ABOUT YOU, TALKED THROUGH: { history, learned, focusKey } while Nova is getting to know him
    liveWrap: null, wrapDismissedOn: null, // WRAP THE DAY — the evening card on Home
    liveRepertoire: null, // THE REPERTOIRE — today's technique on Home
    liveStuck: null, // what the day plan keeps listing and nothing closes (planObserve.js)
    stuckUndo: null, // his last answer on a stuck item, undoable until the next one
    repertoireBookOpen: false, repertoireTab: 'techniques', repertoireOpenReport: null, liveRepertoireAll: null,
    // THE REVEAL (25 Sep): the day a new technique was opened on this device,
    // and the day whose reel is spinning right now
    techniqueRevealedOn: (() => { try { return localStorage.getItem('novaos.reveal.technique'); } catch { return null; } })(),
    techniqueSpin: null,
    // DID IT LAND? (Wrap the day, 25 Sep): the house tick's state, his line
    // about what happened, a reopened answer, and the day he answered here
    techniqueTick: 'idle', techniqueNoteDraft: '', techniqueReopen: null, techniqueAnsweredOn: null,
    // set when a reply was composed but the device refused to play it —
    // silence must never also be invisible
    speechBlocked: null,
    // THE MODEL CHOICE GATE — { lane: 'research'|'watch', run(model) } while
    // a reasoning-heavy job is waiting on "Opus or Sonnet?"; null the rest
    // of the time. One at a time, same as a pending proposal.
    modelChoicePending: null,
    modelGates: null, // per surface: { ask, keepLabel, question } from the server — see gateModelChoice
    // THE GLASS — the card for the line Nova is speaking RIGHT NOW, and the
    // ones it has already spoken past (newest first). Set as each beat's
    // audio starts, never before: the visual must track the voice.
    stageCard: null, stageHistory: [], stageFocus: false,
    exerciseSheet: null, // { name, loading, panel, error } — the Train screen's exercise card
    isMobile: typeof window !== 'undefined' && window.innerWidth < 760,
    novaTheme: getNovaTheme(), calmMode: getCalm(), coreStyle: getCoreStyle(), novaStyle: getNovaStyle(), material: getMaterial(), glow: getGlow(), glowQuiet: getGlowQuiet(),

    // nova inbox (capture → classify → file) + the loops riding its rails
    liveInbox: null, inboxInput: '', inboxCaptureBusy: false, inboxActionBusy: {},
    // QUICK CAPTURE (mockup 103): this visit's captures, the tag sheet, its detail line
    qcRecent: [], qcWish: false, qcSheetId: null, qcDetail: '', qcBusy: false, qcError: null,
    qcRotate: null, qcReceiptBusy: {}, qcReceiptError: {}, inboxKeptOnly: false,
    inboxAskWhy: null, inboxWhyText: '', // decline-asks-why on Coach advice
    inboxMode: (typeof window !== 'undefined' && INBOX_MODES.includes(localStorage.getItem(INBOX_MODE_KEY))) ? localStorage.getItem(INBOX_MODE_KEY) : 'auto-high',
    inboxProposalDismissed: (() => { try { const a = JSON.parse(localStorage.getItem('novaos.proposalsDismissed') || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } })(),
    liveDispatch: null, liveCompost: null, liveTodoist: null, liveTodos: null, liveGuardian: null, liveDailyReview: null, liveOps: null,
    liveOvernight: null, overnightInput: '', liveSkills: null, livePulse: null, opsOpenAgentId: null, liveOpsStream: null,
    // THE SKILL SETS (mockup 97): Ops' second view, its payload, the open
    // sheet (a history level), and his answers to suggestions this session
    opsView: 'orgmap', liveSkillSets: null, skillSetsError: null, skillSheetId: null, skillFocusId: null, skillAnswers: {},
    // REPLY IN PLACE (21 Sep ask): the banner he is answering, held open over
    // whatever screen he is on. { key, text, title, source, recordId, speak, draft, busy, status }
    replyTo: null,
    liveMacSessions: null, macSessionBusyId: null, macSessionConfirmId: null, macSessionNote: null,
    dispatchBusy: false, compostBusy: false, compostActionBusy: {}, todoistBusy: false, guardianBusy: false, reviewBusy: false,
    commitmentsBusy: false, commitmentActionBusy: {},
    instrumentsBusy: false, instrumentsError: null,
    todoInput: '', todoEditCategoryKey: null,
    editingSessionId: null, sessionDeleteConfirmId: null,
    liveCarryovers: null, finishMissed: null, finishMissedDate: '', finishMissedRoutine: '', carryoverRescheduleId: null,
    liveWorkoutGoals: null, liveGoalBoard: null, goalsEditing: false, goalsDraft: { goal: '', focus: '', daysPerWeek: '', equipment: '', limitations: '', notes: '', stepsTarget: '', proteinTarget: '', kcalTarget: '' }, coachBusy: false,
    mealPrepBusy: false,
    quickMinutes: '45', quickNote: '', quickBusy: false, quickPlan: null,
    liveBackups: null, restoreConfirm: null, pushState: 'checking',
    // SETTINGS, direction A (7 Oct 2026): the pages pushed over the root,
    // oldest first, and the row a search hit lights on arrival. Each page is
    // a history entry of its own (openSettingsPage), so the back swipe and
    // the browser's Back pop it. Quiet hours and the research browser's
    // profile are read from the Mac when Settings opens.
    settingsPath: (() => { try { return screenFromHash() === 'settings' && window.history.state?.novaView === 'settings' ? cleanPath(window.history.state.settingsPath) : []; } catch { return []; } })(),
    settingsLit: null, settingsDemo: null,
    liveQuietHours: null, quietHoursError: false, quietHoursBusy: false, liveBrowserStatus: null,
    // NOTION, HIS KEY (Settings › Notion): read-only status from the Mac
    // (server/lib/notionAuth.js never hands the key itself to the client).
    liveNotionStatus: null, notionStatusError: false, notionSaving: false, notionSaveError: '',
    liveProfile: null, profileEditing: false, profileDraft: { focus: '', priorities: '', bestSelf: '', notes: '' }, profileSaving: false,
    liveLearning: null,
    // offline outbox — writes queued while the backend is unreachable
    outbox: typeof localStorage !== 'undefined' ? loadOutbox() : [],
    nudgeDismissed: {},
    ritualDone: (() => { try { return JSON.parse(localStorage.getItem('novaos.ritualDone')) || {}; } catch { return {}; } })(),
    outboxOpen: false,
    liveMoney: null, moneyBusy: false, moneyScanBusy: false, moneyScanError: null, moneyScanQuestion: null,
    moneyAddMerchant: '', moneyAddAmount: '', moneyAddIsSpend: true, moneyEditCategoryId: null,
    // the summary Money page (10 Oct 2026): its one open sheet, its pushed
    // page, the pace card's mode, the Mac's selected line, the list search,
    // and the demo's invented month in memory (demoMode only)
    moneySheet: null, moneyPage: null, moneyCompare: false, moneyLineSel: null, moneySearch: '', moneyDemo: null, moneyMerchant: null,
    sparBusy: false,

    // live-data connection (Settings screen)
    settingsBaseUrl: '', settingsToken: '',
    settingsTestStatus: 'idle', settingsTestMessage: '',
    portionSheet: null, // { name, macros, source } — log any meal/variant, from anywhere
    coachApplyPending: null, coachApplyNote: '', coachApplyBusy: false,
    // Coach's suggestions deck (CoachSuggestions.jsx): per-card answer state
    // while the tick draws and the card folds, and the one being discussed
    coachSug: {}, coachDiscuss: null,
    foodEditId: null, foodEditName: '', foodEditP: '', foodEditC: '', foodEditF: '', foodEditKcal: '',
    foodRecipePickerOpen: false, foodRecipePickerQuery: '', foodRecipePick: null, foodPortionFactor: 1, foodPortionCustom: '',
    liveNotes: null, liveNoteDetails: {},
    // THE DAILY REVIEW — the server's forgetting-curve queue (null until
    // the first fetch returns; [] items with total 0 is the honest "nothing
    // due" state, never confused with "not loaded yet")
    liveReviewToday: null, reviewOpenId: null, reviewDrawnExtra: null, reviewSheetOpen: false,
    reviewJust: null, reviewDemoAnswers: {},
    // YOUR PROGRAM (mockup 145): the page's read, whether it is open, the
    // rows he ticked or crossed (held, acted out, until the page closes),
    // and the compare page over it (phase 2)
    liveTrainProgram: null, programError: null, programOpen: false, programHeld: {}, programBusy: {},
    liveLibrary: null, liveLibraryDetails: {}, liveBookCoverUrls: {}, libraryFilter: 'all', libraryQuery: '', libraryOpenId: null, liveMentors: null, mentorOpenId: null, mentorNewsOpen: false,
    libraryView: (() => { try { return localStorage.getItem('novaos.libraryView') === 'spines' ? 'spines' : 'grid'; } catch { return 'grid'; } })(), liveCalendar: null, liveCalendarList: null, calCmdText: '', calCmdBusy: false,
    // the model board (Settings): null until loaded, so "not loaded" and
    // "loaded and empty" can never be confused
    // groups render OPEN by default — the whole point is seeing every lane's
    // state at a glance; this map holds only the ones he has collapsed
    liveModelPrefs: null, modelPrefsError: false, modelPrefsBusy: null, modelPrefsCollapsed: {},
    calendarViewOpen: false, liveCalendarRange: null, calendarRangeError: false, calendarListError: false, liveRecipes: null, liveRecipesEmpty: false,
    liveRotation: null, liveRecipeProfile: null, rotationShowExtra: false,

    // add recipe (writes back to the real vault file)
    // mockup 127: the New recipe sheet, the Recent view's data, the row just added (its Undo)
    recipeNewOpen: false, recipesRecent: null, recipesRecentState: 'idle', recipeJustAdded: null,
    recipeAddOpen: false, recipeAddName: '', recipeAddCategory: 'CORE DAILY MEALS', recipeAddMakes: '',
    recipeAddP: '', recipeAddC: '', recipeAddF: '', recipeAddKcal: '', recipeAddKj: '',
    recipeAddIngredients: '', recipeAddMethod: '', recipeAddBusy: false, recipeAddError: null,
    recipeAddPhotoDataUrl: null,
    liveRecipePhotoUrls: {}, recipePhotoUploadBusy: {},
    recipeScanBusy: false, recipeScanError: null,

    // shopping list
    liveShoppingList: null,
    shoppingAddInput: '', shoppingAddBusy: false, shoppingAddError: null,
    shoppingClearArmed: false, shoppingClearBusy: false, shoppingCleared: [],
    // the summary Shopping screen (mockup 92): prices, offers, logos, its sheet
    liveShopPrices: null, liveShopOffers: null, liveShopLogos: {}, shopDemo: null, shopSheet: null, shopGroup: 'aisle', shopAdding: false,

    // workouts
    liveWorkoutExercises: null, liveWorkoutMuscleGroups: null, liveWorkoutTrackingTypes: null,
    liveWorkoutRoutines: null, liveWorkoutArchived: null, routineRenameId: null, routineRenameName: '', liveWorkoutSchedule: null, liveWorkoutWeekdays: null, liveWorkoutProgressions: null,
    workoutsView: 'routines', openRoutineId: null,
    // "what does this session actually train?" — collapsed by default so
    // today's card stays a card, expandable to the per-exercise breakdown
    gymTargetsOpen: false,
    routineCreating: false, routineNewName: '',
    // mockup 104: the day sheet, the dated two-a-day plans, and Edit mode
    dayPlanSheet: null, liveDayPlans: [], routineEditing: null, routineEditName: '', routineEditNote: null, exercisePickerSwapId: null,
    inboxVideoUrl: '', inboxVideoQuestion: '', inboxVideoAsk: false, inboxVideoBusy: false, inboxVideoError: null, inboxVideoSent: [],
    routineDeleteConfirm: false,
    exercisePickerOpen: false, exercisePickerQuery: '', exercisePickerMuscle: 'Any', exercisePickerShowAll: false,
    exercisePickerCreateMuscle: '', exercisePickerCreateTrackingType: 'weight_reps',
    // 'routine' (default, writes to the vault template) or 'session' (his
    // 21-Aug ask: a one-off extra lift for TODAY only, never the program)
    exercisePickerMode: 'routine',
    workoutSession: null, workoutSessionSavedAt: null, sessionCancelConfirm: false,
    liveWorkoutHistory: null, historyRoutineId: null,
    discardedDraft: null, // a discarded workout still inside its 7-day window

    // daily review + journal
    // Draw one early, mid-spin: its rows frozen at the tap (drawReviewEarly)
    reviewSpin: null,
    reviewReflectOpen: false, reviewReflectText: '', reviewReflectBusy: false, reviewReflectError: null,
    reviewReflectPromptBusy: false, reviewReflectPromptText: null,
    liveJournalEntries: null,
    journalComposerText: '', journalSaveBusy: false, journalSaveError: null,
    journalPromptBusy: false, journalPromptText: null,
    journalOpenDate: null, journalFilter: 'all',
    // his Journal, mockup 95 (src/journalActions.js)
    journalView: 'mine', journalTagFilter: 'all', journalWho: 'all', journalFilterOpen: false,
    journalPick: null, journalStep: null, journalTagPop: null, journalLanding: {},
    liveNotionJournal: null, journalDemoEntries: null,

    // transcript ingest
    ingestModalOpen: false, ingestText: '', ingestSourceUrl: '', ingestBookTitle: '', ingestBookAuthor: '',
    ingestJobId: null, ingestStatus: 'idle', ingestPreview: null, ingestError: null, ingestFile: null, ingestPerson: '', ingestProgress: null,
    // WHAT THE DEVICE KEPT, RESTORED LAST, ON PURPOSE (4 Nov 2026). An
    // in-progress workout must survive tab reclaim / refresh / app kill, and
    // typed drafts and chats with it. These spreads used to sit in the MIDDLE
    // of this object, and the defaults written after them (`workoutSession:
    // null`, `workoutsView: 'routines'`, `journalComposerText: ''`) silently
    // overwrote what they restored. Measured in WebKit: reopened with the Mac
    // unreachable, the workout was in device storage and NOT on screen; it
    // came back only when the Mac answered with its server copy. That was
    // his "takes a while to resume" at the gym. Anything restored from the
    // device goes here, after every default (server/test/sessionRestore.test.js).
    ...restoreActiveSession(),
    ...restoreDrafts(),
    ...restoreChats(),
  };

  // THE ARRIVAL COUNT asks which screen it is on (src/arrival.js). This runs
  // before the new screen's figures lay out, so a quick return to a page is
  // known to be one by the time they ask whether to count again.
  //
  // THE PAGE MOVES (13 Oct 2026, mockup 101's motion list): a page pushed
  // over its screen slides in, Back slides it off, the live session grows out
  // of the card he tapped and shrinks back when he leaves. Decided here, from
  // the state change itself (src/pageMoveRule.js), so every caller moves the
  // same way: a tap, a Back, a finish, a discard. The picture of the page
  // being left is taken now, while it is still on screen; componentDidUpdate
  // plays the move. An edge swipe slides its own layers, so it is left alone.
  getSnapshotBeforeUpdate(prevProps, prevState) {
    if (prevState.screen !== this.state.screen) noteScreen(this.state.screen);
    const move = edgeDragInProgress() ? null : pageMove(prevState, this.state);
    if (!move) {
      // a change he did not cause (late data, a sync) settles into place
      // instead of jumping (src/settle.js); the live session keeps its own
      if (prevState.screen !== this.state.screen || edgeDragInProgress()) return null;
      if (this.state.screen === 'workouts' && this.state.workoutsView === 'session') return null;
      const settle = settleMeasure();
      return settle ? { settle } : null;
    }
    const main = this.mainRef?.current;
    if (main) { this.pageScrolls = this.pageScrolls || {}; this.pageScrolls[pageKey(prevState).id] = main.scrollTop; }
    return { move, snap: freeze(), tap: move === 'grow' ? takeTap() : null, toKey: pageKey(this.state).id, routineId: prevState.workoutSession?.routineId || null };
  }
  playPageMove({ move, snap, tap, toKey, routineId }) {
    const main = this.mainRef?.current;
    // a new page starts at its top; one he comes back to, where he left it.
    // Written only when it moves: a scrollTop write lays the new page out
    // inside the commit, 9.5 ms at 4x entering a session from a Train that
    // was already at its top (fluidity round 4, 3 Nov 2026). The page being
    // left was read before the update (snap.scrollTop), so no read is needed.
    const want = move === 'push' || move === 'grow' ? 0 : (this.pageScrolls?.[toKey] || 0);
    if (main && (snap?.scrollTop ?? -1) !== want) main.scrollTop = want;
    if (move === 'push') playPush(snap);
    else if (move === 'pop') playPop(snap);
    else if (move === 'grow') grow(snap, tap);
    else {
      // the session closes onto the card it belongs to: its routine's tile,
      // else Train's hero, whichever is wholly in view (a tile peeking under
      // the dock is no place to land); neither, and it cross-fades
      const inView = (el) => {
        const r = el?.getBoundingClientRect();
        return !!r && r.height > 8 && r.top >= 40 && r.bottom <= window.innerHeight - 90;
      };
      const q = (sel) => (typeof document === 'undefined' ? null : document.querySelector(sel));
      const tile = routineId ? q(`[data-grow="routine:${CSS.escape(String(routineId))}"]`) : null;
      const hero = q('[data-grow="hero"]');
      shrink(snap, [tile, hero].find(inView) || null);
    }
  }

  componentDidMount() {
    // each area in its own colour (mockup 133): the root names the area he opened on
    stampArea(this.state.screen);
    // the step cards reach the portal through this one seam (src/portal/portalBridge.js)
    setPortalBridge({ open: (o) => this.openPortal(o), conn: () => getConnection(), status: () => this.state.portalStatus || null });
    this.refreshMacSteps();
    this.macStepsTimer = setInterval(() => this.refreshMacSteps(), 20_000);
    // A SPOKEN TURN IS NEVER SHARED WITH A SYNC (22 Nov 2026, src/turnPhase.js):
    // the voice code marks the turn's phase; while it is live the whole-app
    // sync waits, and while he talks or waits the targeted ones wait too.
    // Bound first, so no mark can land before the gate exists.
    this.turnPhase = createTurnPhase({ onChange: (next, prev, why) => this.onTurnPhase(next, prev, why) });
    this.syncGate = createSyncGate({
      phase: () => this.turnPhase.phase(),
      run: (c) => (c.bulk ? this.refreshLiveData('owed') : this.refreshSlices(c.slices, 'owed')),
    });
    this.unbindTurnPhase = bindTurnPhase(this.turnPhase);
    // THE TURN'S TWO CLOCKS (22 Nov 2026, src/turnNet.js): the API's own
    // Resource Timing entries in a small ring, set against what the code
    // waited for each voice-turn request; numbers only, on the ask receipt
    this.netRing = createNetRing();
    // every /api/snapshot this phone asks for, by trigger, so a turn's receipt can say which ran beside it (src/snapshotLog.js)
    this.snapLog = createSnapshotLog();
    this.stopNetWatch = watchResources({
      Observer: typeof PerformanceObserver === 'function' ? PerformanceObserver : null,
      origin: () => { try { const c = getConnection(); return c ? new URL(c.baseUrl).origin : ''; } catch { return ''; } },
      onEntry: (e) => this.netRing.add(e),
    });
    this.unbindTurnNet = bindTurnNet((kind, timing) => this.turnNet?.request(kind, timing || {}));
    // APPLE HEALTH, READ BY NOVA ITSELF (14 Oct, src/healthSync.js): on open
    // and on every return to the front; a no-op outside the native shell
    this.healthSyncNow();
    this.healthVisH = () => { if (document.visibilityState === 'visible') this.healthSyncNow(); };
    document.addEventListener('visibilitychange', this.healthVisH);
    // the view model's minute, rebuilt in idle time just after it turns, so
    // a tap never pays for it (src/vals/compose.js, 2 Nov 2026)
    if (!this.valsMemo) this.valsMemo = createValsMemo();
    this.stopValsWarm = this.valsMemo.warmEachMinute(() => this.renderVals());
    noteScreen(this.state.screen);
    try { const d = localStorage.getItem('novaos.wrap.dismissed'); if (d) this.setState({ wrapDismissedOn: d }); } catch { /* private mode */ }
    if (import.meta.env.DEV) window.__novaApp = this; // dev-only introspection hook
    // a cold open straight onto #/recipes never passes through navigate(),
    // so the Pick-it-up summary is read here for that one case
    if (this.state.screen === 'recipes') this.loadEatOut();
    // Boot policy — stale-while-revalidate: a returning session with cached
    // real data boots straight onto it after a launch-screen blink, and the
    // refresh swaps live truth in behind the status chip (CONNECTING… → LIVE
    // or the offline banner). Holding the splash is only for cases where
    // dropping it early would flash the WRONG content: a first-ever connect
    // (no cache yet — wait for real data, capped so an unreachable backend
    // can't hang the splash forever) and demo mode (the scripted intro).
    const bootConn = getConnection();
    // the copy itself lives in IndexedDB (liveStore.js); whether there IS one
    // is known synchronously, which is all the splash timing needs
    const cached = bootConn ? hasLiveCache() : false;
    const minBootTime = new Promise((resolve) => { this.bootT = setTimeout(resolve, cached ? 350 : 1700); });
    let dataReady = Promise.resolve();
    if (bootConn) {
      this.setState({ settingsBaseUrl: bootConn.baseUrl, settingsToken: bootConn.token });
      // Hydrate last-known-good data BEFORE the first sync starts, so an
      // unreachable backend shows real (stale) content, never demo data, and
      // a fast sync can never be overwritten by the older copy landing late.
      // The Outbox's queued rows are drawn back in (outboxOverlay.js).
      const hydrated = loadLiveCache().catch(() => null).then((copy) => {
        if (!copy) return;
        const hydrate = { lastSyncAt: copy.syncedAt || copy.savedAt };
        for (const key of CACHED_LIVE_KEYS) if (copy.slices[key] !== undefined) hydrate[key] = copy.slices[key];
        return new Promise((resolve) => this.setState(hydrate, () => { this.applyQueuedRows(); resolve(); }));
      });
      const fetchDone = hydrated.then(() => this.refreshLiveData('boot'));
      // the voice chat is the record's window: bring in what other devices
      // and Siri added, and send up anything this device never delivered
      this.loadConversationRecord();
      this.syncConversationSoon();
      this.loadModelGates();
      if (!cached) {
        const fetchTimeout = new Promise((resolve) => setTimeout(resolve, 5000));
        dataReady = Promise.race([fetchDone, fetchTimeout]);
      } else {
        // the copy is a local read (~tens of ms); capped so a stuck
        // IndexedDB can never hold the splash
        dataReady = Promise.race([hydrated, new Promise((resolve) => setTimeout(resolve, 1500))]);
      }
    }
    // A BOOK ANALYSIS SURVIVES A RELOAD. A 15-40 minute read must not become
    // invisible because he closed the app — resume the poll on boot so it
    // reappears, still running, exactly where it got to. If the server
    // restarted underneath it, getJob answers 'error' and he sees THAT
    // rather than an eternal spinner.
    if (getConnection()) this.resumeCodeRuns();
    try {
      const pending = localStorage.getItem('novaos.ingestJob');
      if (pending && getConnection()) {
        this.setState({ ingestStatus: 'reading', ingestJobId: pending });
        this.pollIngest(pending);
      } else if (getConnection()) {
        // Nothing remembered here — ask the SERVER what is open, and put it
        // in the WORKING panel. Deliberately NOT opened as a modal:
        //   - Two ready jobs meant the "Approve — write to vault" sheet
        //     ambushed him on EVERY launch, which is its own kind of broken.
        //   - Worse, setting status 'ready' without a preview crashed the
        //     app to a black screen (IngestReview read .summary off null).
        // Work he can see and choose to open beats work that seizes the
        // screen. He taps it in the panel when he wants it.
        api.openIngestJobs(getConnection())
          .then(({ jobs }) => this.setState({ liveIngestJobs: jobs || [] }))
          .catch(() => { /* offline — the panel simply shows nothing */ });
      }
    } catch { /* private mode */ }
    Promise.all([minBootTime, dataReady]).then(() => this.setState({ booted: true }));
    // the reopen landed on the workout: the address says so, so Back and a
    // hashchange agree with what is on screen
    if (this.state.restoredSession && this.state.screen === 'workouts' && screenFromHash() !== 'workouts') {
      try { window.history.replaceState(window.history.state, '', '#/workouts'); } catch { /* sandboxed */ }
    }
    if (this.state.restoredSession) {
      setTimeout(() => this.toastMsg(this.state.workoutsView === 'session'
        ? 'Restored your in-progress workout — nothing was lost'
        : 'Your unsaved workout is waiting as a draft on Train — nothing was lost'), 1200);
    } else if (getConnection()) {
      // no local draft — check the server-side mirror (survives storage
      // eviction and reinstalls; the localStorage copy alone proved lossy)
      api.getSessionDraft(getConnection()).then(({ draft }) => {
        this.serverDraftChecked = true;
        if (!draft?.workoutSession || this.state.workoutSession) return;
        this.setState({
          workoutSession: draft.workoutSession,
          editingSessionId: draft.editingSessionId || null,
          workoutSessionSavedAt: draft.savedAt || null,
          // a recent one opens straight into the logger, exactly like a device
          // restore: leaving him on Train beside a Begin card is how the
          // recovered session was written over on 26 Sep
          ...(Date.now() - (draft.savedAt || 0) < SESSION_REOPEN_MS ? { workoutsView: 'session' } : {}),
        });
        this.toastMsg('Recovered your workout draft from the server — nothing was lost');
      }).catch(() => {
        // an UNREACHABLE server is not "no draft" — say so, and the
        // reconnect re-check retries the moment the backend answers. Said in
        // the feed, in the offline card (his call, 4 Nov 2026: the toast rode
        // over every offline reopen), never silently
        this.setState({ draftCheckWaiting: true });
      });
    }
    // opening straight onto the Code screen (a reload, a deep link) must
    // still show what's uncommitted — navigate() only fires on a CHANGE
    if (this.state.screen === 'code') this.refreshCodeChanges();
    if (this.state.screen === 'ops') this.refreshForge();
    this.checkPushState();
    // Boot has settled — pull the lazy screen chunks in the background so the
    // first navigation to any of them never waits on a parse.
    prefetchScreens();
    this.syncInboxMode(); // pull the system-wide autonomy mode from the server
    // an answer that was in flight when the app was reclaimed — pick the poll back up
    try {
      const pending = JSON.parse(localStorage.getItem('novaos.askJob') || 'null');
      const conn = getConnection();
      // A DAY, NOT TEN MINUTES (1 Nov 2026): iOS can hold the app closed far
      // longer than that, and the Mac keeps a settled answer on disk; the
      // reply comes back to the chat on the next launch (src/replyReturn.js)
      if (conn && pendingWorthResuming(pending, Date.now())) {
        this.setState({ voiceBusy: true });
        // THE LANE RIDES WITH THE JOB (18 Oct 2026 audit): a Coach answer picked
        // up after a reclaim was re-attached with no agent, so its session id
        // was saved as Nova's and three later Nova turns ran inside the Coach's
        // session (184k and 239k cold tokens, $3.30 and $7.63).
        // It was last known running when he asked: found finished later than
        // a minute on, it is shown, not spoken
        this.attachAskPoll(conn, pending.jobId, { agent: pending.agent || null, lastRunningAt: pending.askedAt });
      } else if (pending) {
        localStorage.removeItem('novaos.askJob');
      }
    } catch { /* best-effort */ }
    // A DELEGATED PLAN THAT WAS STILL RUNNING when the tab went away. Same
    // reclaim rail as the ask above: the report has to come back to the
    // conversation he set it from, and a reload must not be what loses it.
    try {
      const pendingPlan = JSON.parse(localStorage.getItem('novaos.planRun') || 'null');
      if (pendingPlan?.recordId && getConnection() && Date.now() - (pendingPlan.startedAt || 0) < 40 * 60_000) {
        this.watchPlanRun(pendingPlan.recordId);
      } else if (pendingPlan) {
        localStorage.removeItem('novaos.planRun');
      }
    } catch { /* best-effort */ }
    // and a quick session the Coach was still building (1 Nov 2026)
    try {
      const pendingQuick = JSON.parse(localStorage.getItem('novaos.quickJob') || 'null');
      if (getConnection() && pendingWorthResuming(pendingQuick, Date.now())) {
        this.setState({ quickBusy: true });
        this.attachQuickPoll(getConnection(), pendingQuick.jobId);
      } else if (pendingQuick) {
        localStorage.removeItem('novaos.quickJob');
      }
    } catch { /* best-effort */ }
    // same reclaim, for a food scan/describe that was mid-flight — see
    // persistFoodScanJob for why this exists at all
    try {
      const pendingFood = JSON.parse(localStorage.getItem('novaos.foodScanJob') || 'null');
      const conn2 = getConnection();
      if (pendingFood?.jobId && conn2 && Date.now() - (pendingFood.startedAt || 0) < 10 * 60_000) {
        this.attachFoodScanPoll(conn2, pendingFood.jobId, pendingFood);
      } else if (pendingFood) {
        localStorage.removeItem('novaos.foodScanJob');
      }
    } catch { /* best-effort */ }
    // load the device's free system voices for the voice picker (they arrive
    // async on iOS, so listen for the change too)
    const loadVoices = () => { try { this.setState({ speechVoices: window.speechSynthesis.getVoices() }); } catch { /* unsupported */ } };
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      loadVoices();
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
    // Keep live data fresh: re-sync when the tab regains focus (the common
    // "reopen the PWA on the phone" path) and on a slow background cadence.
    this.visH = () => {
      if (document.visibilityState === 'visible') {
        // A long-lived installed PWA only checks for new versions on
        // navigation or every 24h — Hayden's Mac app sat on a stale bundle
        // for days. Ask the SW to check on every resume; when a new version
        // takes control, the controllerchange reload below applies it.
        try { navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {}); } catch { /* unsupported */ }
        this.settleSpeechAcrossBackground();
        if (getConnection()) {
          this.refreshLiveData('resume');
          this.startEventStream();
        }
      } else {
        // He may be walking away mid-brief. Record what is still unspoken —
        // whether the audio survives the background is the device's call, and
        // settleSpeechAcrossBackground() measures the answer on the way back
        // rather than guessing it here.
        const left = unspokenTexts(this.ttsNowSaying, this.ttsQueue);
        this.leftMidSpeech = left.length ? left : null;
        this.stopEventStream(); // save battery while backgrounded
        // a deferred update applies now — backgrounded, nothing to interrupt
        if (this.swPendingReload && !this.state.workoutSession && !this.swReloading) {
          this.swReloading = true;
          window.location.reload();
        }
      }
    };
    document.addEventListener('visibilitychange', this.visH);
    // an answer in flight is looked at the instant he is back (attachAskPoll)
    // and the conversation record too (1 Nov 2026): a reply another door
    // finished, or one this phone committed before iOS froze it, is in the
    // thread the moment he is back (a GET; mergeRecord keeps what is here)
    this.askVisH = () => { if (document.visibilityState === 'visible') { this.pollAskNow(); this.loadConversationRecord(); } };
    document.addEventListener('visibilitychange', this.askVisH);
    window.addEventListener('pageshow', this.askVisH);
    // HE IS HERE (src/greetDue.js): a touch, a key, or the page coming into
    // view is presence, and a return after three quiet hours is greeted on
    // the spot. Opening the app on his phone is presence too; on the Mac a
    // page can sit visible all night with nobody at it, so there boot is not.
    this.presenceH = (e) => {
      if (e?.type === 'pointerdown' || e?.type === 'keydown') settleNoteInput(); // his own changes keep their own motion
      if (document.visibilityState === 'visible') this.notePresenceNow();
    };
    window.addEventListener('pointerdown', this.presenceH, { capture: true, passive: true });
    window.addEventListener('keydown', this.presenceH, { capture: true, passive: true });
    document.addEventListener('visibilitychange', this.presenceH);
    if (!isMacDevice() && document.visibilityState === 'visible') this.notePresenceNow();
    // Apply updates the moment the new service worker takes over — but only
    // on a real handover (skip the first-ever install claim), and only once.
    // Resume is the safe moment: drafts are mirrored and boot is ~0.4s.
    try {
      if (navigator.serviceWorker) {
        this.swHadController = !!navigator.serviceWorker.controller;
        this.swCtrlH = () => {
          if (!this.swHadController) { this.swHadController = true; return; }
          if (this.swReloading) return;
          // NEVER reload over an in-flight workout (or any unsaved surface a
          // reload could race) — it refreshed Hayden mid-set. Defer to the
          // next backgrounding; the update applies invisibly then.
          if (this.state.workoutSession) { this.swPendingReload = true; return; }
          this.swReloading = true;
          window.location.reload();
        };
        navigator.serviceWorker.addEventListener('controllerchange', this.swCtrlH);
      }
    } catch { /* unsupported */ }
    // Last-chance flush: an immediate reload can outrun async storage — on
    // pagehide, synchronously re-mirror the active session so the draft's
    // localStorage copy is as fresh as WebKit allows.
    this.pagehideH = () => {
      try {
        const s = this.state.workoutSession;
        if (s) localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify({ workoutSession: s, editingSessionId: this.state.editingSessionId, savedAt: Date.now() }));
      } catch { /* best-effort */ }
    };
    window.addEventListener('pagehide', this.pagehideH);
    this.refreshIv = setInterval(() => { if (getConnection()) this.refreshLiveData('timer'); }, 5 * 60_000);
    this.startEventStream();
    // Zombie-stream watchdog: a half-open event stream delivers nothing and
    // throws nothing — "live" calendar updates silently stopped until the
    // 5-minute timer. The server pings every 25s, so >75s of silence while
    // visible means the stream is dead: kill it and reconnect.
    this.streamWatchIv = setInterval(() => {
      if (document.visibilityState !== 'visible' || !this.eventAbort) return;
      if (Date.now() - (this.lastStreamActivity || 0) > 75_000) {
        this.stopEventStream();
        this.startEventStream();
        this.refreshLiveData('watchdog'); // catch up on whatever the dead stream missed
      }
    }, 30_000);
    // Network coming back is the outbox's moment — drain immediately rather
    // than waiting for the next sync tick.
    this.onlineH = () => { if (getConnection()) { this.drainOutbox(); this.refreshLiveData('online'); } };
    window.addEventListener('online', this.onlineH);
    // ANY FIRST TAP UNLOCKS THE VOICE — not just the one on the little bar.
    //
    // An automatic brief has no gesture behind it, so iOS refuses playback
    // outright (NotAllowed) and the brief goes silent. The recovery already
    // existed, but it depended on him NOTICING a thin "TAP TO HEAR" strip at
    // the bottom of the screen and hitting it specifically — while the
    // obvious thing to tap, and the thing the card itself tells him to tap,
    // is anywhere at all. Every tap now re-primes the audio path inside the
    // gesture (cheap and idempotent) and, if lines are sitting blocked,
    // starts them. The guard stops a tap ON the bar from playing twice.
    this.tapUnlockH = () => {
      // ONLY when there is blocked speech to replay. Priming on every tap
      // claimed the phone's audio session and paused his music at the gym —
      // a gesture that LEADS to speech (mic, send, brief, ritual) primes on
      // its own; a tap on the Train screen must not.
      if (this.replayGuard || !this.state.speechBlocked) return;
      this.primeSpeech();
      this.replayGuard = true;
      this.replayBlockedSpeech();
      setTimeout(() => { this.replayGuard = false; }, 900);
    };
    window.addEventListener('pointerdown', this.tapUnlockH, { passive: true });
    // the card under his finger, so a page can grow out of it (src/pageMotion.js)
    this.noteTapH = (e) => noteTap(e);
    window.addEventListener('pointerdown', this.noteTapH, { passive: true, capture: true });
    // Back/forward navigation re-derives the screen from the hash.
    // BACK ANIMATES LIKE FORWARD. navigate() has always run its screen change
    // through withTransition (the View Transition API); popstate swapped
    // instantly, so the back swipe cut where a tap dissolved. His note, 22
    // Sep: "the animation needs to be refined like it is with Apple" — and
    // the refined animation already existed, on the other direction only.
    this.popH = (e) => {
      // ONE BACK IS HANDLED ONCE. A hash Back fires popstate and then
      // hashchange, both wired here; the second call found the screen already
      // changed and ran a whole-page view transition over the new screen's
      // rise (found 4 Oct 2026, verifying mockup 70's change).
      if (e?.type === 'hashchange' && this.popSeen?.hash === location.hash && performance.now() - this.popSeen.at < 1000) return;
      if (e?.type === 'popstate') this.popSeen = { hash: location.hash, at: performance.now() };
      // A SWIPE IS ITS OWN TRANSITION. The edge gesture animates two layers by
      // hand and navigates underneath them; running a view transition at the
      // same moment would cross-fade the thing it is already sliding.
      // A NEW SCREEN RISES LIKE A TAB TAP (his call, 4 Oct 2026, mockup 70):
      // the whole-page transition photographs the glass chrome, which is what
      // doubled and washed out on 17 Sep. Back to another screen now arrives
      // as the live <main> rising, exactly like a tab; only a back that stays
      // on this screen (an overlay or sheet closing) keeps the transition, so
      // a recipe still morphs back into its card.
      const dragged = edgeDragInProgress();
      const changed = screenFromHash() !== this.state.screen;
      // a Settings page slides itself (src/settingsNav.js): the whole-page
      // transition would photograph the slide it is about to play
      const settingsHop = !changed && this.state.screen === 'settings';
      // the Leader's pages and sheets play their own exits (src/leader/)
      const leaderHop = !changed && this.state.screen === 'leader';
      // a page pushed over Fuel or Train slides itself back (getSnapshotBeforeUpdate)
      const hs = window.history.state;
      const pageHop = !changed && ((this.state.screen === 'recipes' && (this.state.fuelView || null) !== fuelViewOf(hs))
        || (this.state.screen === 'workouts' && (hs?.novaView === 'trainPage' || ['routine', 'history'].includes(this.state.workoutsView))));
      // the briefing folds back into the pill it grew from (src/motion/briefingGrow.js)
      const fold = changed && !dragged ? foldFrom(this.state.screen, screenFromHash()) : null;
      // a back to another screen hands off like a tab (src/handoff.js); the
      // briefing's fold and the edge swipe play their own moves instead
      const handSnap = changed && !dragged && !fold ? handLeave() : null;
      const apply = () => this.setState({ screen: screenFromHash(), ...this.recipeFromHistory(), ...this.pagesFromHistory() }, () => {
        if (!changed || dragged) { handDiscard(handSnap); return; }
        if (fold?.play()) { handDiscard(handSnap); return; }
        handArrive(handSnap, { build: this.handBuilds(this.state.screen) });
      });
      // the portal (mockup 134) closes with its history entry: its own small
      // state change, so the pages line above stays as the tests pin it
      const portalNow = this.portalFromHistory();
      if (portalNow.portalOpen === null) this.setState(portalNow);
      if (dragged || changed || settingsHop || pageHop || leaderHop) apply(); else this.withTransition(apply);
      this.consumeDeepLink();
    };
    window.addEventListener('popstate', this.popH);
    // a document card anywhere (deep inside ChatMarkdown) opens the viewer
    // through one window event, so no chat surface has to thread a prop
    this.openArtH = (e) => this.openArtifact(e?.detail?.id);
    window.addEventListener(OPEN_EVENT, this.openArtH);
    window.addEventListener('hashchange', this.popH);
    // the sky rests five seconds after his last touch, scroll or key (src/skyRest.js)
    this.stopSkyRest = startSkyRest();
    // RED WHEN NOVA PUSHES BACK (4 Oct 2026): the sentence in the air, from
    // the captions' own clock, so the core and the label change exactly when
    // the subtitles do (novaContest, novaThread.contest); one small render
    // per change, never per sentence
    this.offSpeechStance = onSpeech((list) => {
      const v = stanceNow(list);
      if ((this.state.voiceStance || null) !== v) this.setState({ voiceStance: v });
    });
    // a notification tap lands here on a cold start too
    this.consumeDeepLink();
    this.keyH = (e) => {
      // ⌘K keeps its meaning — "summon Nova" — and now opens the conversation,
      // which is the front door (Phase 4, 5 Sep). The palette it used to open
      // was a parallel door only it could reach.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); this.navigate('voice'); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') { e.preventDefault(); this.toggleSidebar(); }
      else if (e.key === 'Escape') { this.stopPoll('recipeTweak'); if (this.state.openRecipeId) this.closeRecipe(); this.setState({ paletteOpen: false, galaxySel: null }); }
    };
    window.addEventListener('keydown', this.keyH);
    this.resizeH = () => {
      const m = window.innerWidth < 760;
      if (m !== this.state.isMobile) {
        if (this.state.screen === 'galaxy') { this.stopGalaxy(); this.gNodes = null; }
        this.setState({ isMobile: m });
      }
    };
    window.addEventListener('resize', this.resizeH);
    this.setState({ reviewIdx: Math.floor(Math.random() * this.reviews.length) });
  }
  componentWillUnmount() {
    clearInterval(this.macStepsTimer);
    this.unbindTurnPhase?.();
    this.unbindTurnNet?.();
    this.stopNetWatch?.();
    this.endTurnNet();
    this.turnPhase?.dispose();
    this.syncGate?.dispose();
    if (this.healthVisH) document.removeEventListener('visibilitychange', this.healthVisH);
    if (this.stopValsWarm) this.stopValsWarm();
    clearTimeout(this.bootT); clearInterval(this.refreshIv); clearInterval(this.streamWatchIv);
    clearTimeout(this.convSyncT); clearTimeout(this.convRetryT);
    clearTimeout(this.eatOutDebounce); clearTimeout(this.eatOutPoll);
    clearTimeout(this.practicePollT);
    Object.values(this.pollers || {}).forEach((p) => p.cancel());
    window.removeEventListener('keydown', this.keyH);
    window.removeEventListener('resize', this.resizeH);
    window.removeEventListener('popstate', this.popH);
    window.removeEventListener('hashchange', this.popH);
    this.stopSkyRest?.();
    this.offSpeechStance?.();
    window.removeEventListener(OPEN_EVENT, this.openArtH);
    window.removeEventListener('online', this.onlineH);
    window.removeEventListener('pointerdown', this.tapUnlockH);
    window.removeEventListener('pointerdown', this.noteTapH, { capture: true });
    window.removeEventListener('pagehide', this.pagehideH);
    document.removeEventListener('visibilitychange', this.visH);
    document.removeEventListener('visibilitychange', this.askVisH);
    window.removeEventListener('pageshow', this.askVisH);
    window.removeEventListener('pointerdown', this.presenceH, { capture: true });
    window.removeEventListener('keydown', this.presenceH, { capture: true });
    document.removeEventListener('visibilitychange', this.presenceH);
    try { if (this.swCtrlH) navigator.serviceWorker?.removeEventListener('controllerchange', this.swCtrlH); } catch { /* unsupported */ }
    this.ivs.forEach(clearInterval);
    if (this.gRaf) cancelAnimationFrame(this.gRaf);
  }
  // ---------- navigation (hash-routed) ----------
  // What he actually opens, counted locally. The dock holds four screens; the
  // More sheet leads with the ones he reaches for most, so the fifth-favourite
  // is one tap rather than a hunt through fifteen.
  noteScreenVisit(screen) {
    try {
      const raw = JSON.parse(localStorage.getItem('novaos.screenVisits') || '{}');
      raw[screen] = (raw[screen] || 0) + 1;
      localStorage.setItem('novaos.screenVisits', JSON.stringify(raw));
      this.screenVisits = raw;
    } catch { /* counting is a convenience, never a requirement */ }
  }
  // Shared-element transitions. Where the browser supports the View
  // Transitions API (Safari 18+, Chrome), a state change can be wrapped so
  // matching elements MORPH between states instead of one thing vanishing and
  // another appearing — a recipe card becoming its own detail view. Degrades
  // to an ordinary setState everywhere else, and is skipped entirely when the
  // system asks for reduced motion.
  withTransition(fn) {
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || typeof document === 'undefined' || !document.startViewTransition) { fn(); return; }
    try {
      const t = document.startViewTransition(() => { flushSync(() => fn()); });
      // A transition started while another is mid-flight SUPERSEDES it, and
      // the superseded one rejects `.finished`/`.updateCallbackDone` with
      // AbortError: "Transition was skipped". That is normal, expected
      // behaviour on a fast tab-hop — but unhandled it surfaces as an
      // unhandled promise rejection (3 of them in a 16-screen walk). The
      // navigation itself is unaffected (verified: the last tap still wins);
      // this only silences the noise. The try/catch above cannot do it —
      // these are async rejections, not synchronous throws.
      t?.finished?.catch(() => {});
      t?.updateCallbackDone?.catch(() => {});
      // A DUPLICATE NAME ABORTS THE WHOLE TRANSITION, not just its own morph.
      // Measured in Safari 26.5 on 16 Sep: two elements sharing a
      // view-transition-name rejects `ready` with InvalidStateError ("Multiple
      // elements found with view-transition-name: …") and the page cuts
      // instead of animating. `finished` still RESOLVES, so neither catch
      // above sees it — it surfaced as an unhandled rejection.
      //
      // Swallowed in production (the navigation itself is fine), but said out
      // loud in dev with the offending name. Silence is how the Library's
      // broken pair survived: it looked like a transition that just wasn't
      // very good. The guard is `vtStyle(prefix, id, openId)` in vtName.js —
      // the open row has to release the name the detail is about to take.
      t?.ready?.catch((e) => {
        if (import.meta.env.DEV && e?.name === 'InvalidStateError') {
          console.warn('[nova] view transition skipped —', e.message);
        }
      });
    } catch { fn(); }
  }
  // Which screens are BUILT block by block as they arrive (src/handoff.js).
  // Voice keeps its own conversation motion and Ambient is one wall; a live
  // session holds fixed bars inside <main>, and a moving ancestor would
  // become their containing block. Those still get the dissolve.
  handBuilds(screen) {
    if (screen === 'voice' || screen === 'ambient') return false;
    if (screen === 'workouts' && this.state.workoutSession) return false;
    return true;
  }
  navigate(rawScreen, extra = {}) {
    const screen = resolveScreen(rawScreen);
    // EVERY SCREEN CHANGE RISES LIKE A TAB TAP (his call, 4 Oct 2026,
    // mockup 70). Tabs stopped using the whole-page view transition on 17 Sep
    // (it photographs the glass chrome, which doubles and washes out); card
    // taps and every other hop now do the same. Morphs that carry a shared
    // name call withTransition themselves (openLibraryItem, the overlays).
    // `instant` is still accepted from callers and no longer changes anything;
    // the one exception to the rise is a Home card growing into its page.
    const { instant: _instant, ...extraState } = extra;
    const changed = this.state.screen !== screen;
    // the week's receipt belongs to the page it grew on (mockup 143)
    if (changed && this.state.shopWeek) this.setState({ shopWeek: null });
    // LEAVING THE BRIEF'S QUESTIONS (12 Oct, his report): walking away from
    // the conversation while a brief question waits ends the queue, so its
    // card stops riding over every other screen. Each question is an Inbox
    // record already, so nothing is lost.
    if (changed && this.state.screen === 'voice' && this.state.briefQueue) this.endBriefQueue();
    // SCROLL RESTORATION. One shared scroller means leaving a screen loses
    // your place in it — a reset to 0 was the old fix, and it's why coming
    // back to a long list always dumped you at the top. Positions live on a
    // plain instance field (not state: zero re-renders) and are session-only
    // by design — a reload starts fresh, which is what iOS does after it
    // kills an app. A screen never visited restores to 0, same as before.
    //
    // Voice and Ambient opt out: Voice owns its own auto-scroll-to-bottom
    // (restoring a stale offset would fight it mid-conversation), and
    // Ambient is a single non-scrolling wall view.
    const NO_RESTORE = new Set(['voice', 'ambient']);
    if (changed && this.mainRef?.current) {
      this.scrollPositions = this.scrollPositions || {};
      this.scrollPositions[this.state.screen] = this.mainRef.current.scrollTop;
    }
    // the new screen is handed off rather than cut (src/handoff.js, after the scroll is restored).
    // A HOME CARD OPENS INTO ITS PAGE (13 Oct 2026, mockup 101's motion
    // list): leaving Home from a card he just tapped, the page grows out of
    // that card (src/pageMotion.js) instead of rising; a tab still rises.
    // Off Home, the briefing's pill grows into the briefing (src/motion/briefingGrow.js).
    const growTap = changed ? growTapFor(this.state.screen, screen) : null;
    const growSnap = growTap ? freeze() : null;
    // THE HAND-OFF (4 Nov 2026, his two reels): a picture of the page being
    // left, laid over <main> before anything changes, so the new page can be
    // built under it while it dissolves: no blank frame, no single-sheet fade
    const handSnap = changed && !growSnap ? handLeave() : null;
    // the summary Fuel page's Recipes list belongs to Fuel: leaving the
    // screen leaves it, so a tab hop back lands on Fuel itself
    const apply = () => this.setState({ screen, ...(changed && this.state.fuelView ? { fuelView: null } : {}), ...(changed && screen === 'journal' ? { journalView: 'mine', journalFilterOpen: false } : {}), ...(changed && (this.state.settingsPath || []).length ? { settingsPath: [], settingsLit: null } : {}), ...extraState }, () => {
      if (!changed || !this.mainRef?.current) return;
      const saved = NO_RESTORE.has(screen) ? 0 : (this.scrollPositions?.[screen] || 0);
      this.mainRef.current.scrollTop = saved;
      // A lazy screen's content mounts a frame or two later (Suspense
      // resolving), and setting scrollTop before the content exists clamps
      // it to 0 — so re-apply once after paint. Cheap, and a no-op when the
      // first assignment already stuck.
      if (saved > 0) requestAnimationFrame(() => {
        if (this.state.screen === screen && this.mainRef?.current) this.mainRef.current.scrollTop = saved;
      });
      if (growSnap) grow(growSnap, growTap); else handArrive(handSnap, { build: this.handBuilds(screen) });
    });
    // A screen switch renders as a transition (2 Nov 2026, fluidity audit
    // finding 4/5): the touch's own frame, the lens under the tabs and the
    // press, paints first and the 120-199 ms commit (at 4x) follows. A card
    // that grows into its page stays urgent: freeze() has already photographed
    // the frame it grows from. renderVals cannot yield partway, so this moves
    // the cost after the first paint rather than removing it (finding 2).
    if (changed && !growSnap) startTransition(apply); else apply();
    if (changed) this.noteScreenVisit(screen);
    if (changed && screen === 'voice') this.maybeGreet('voice');
    if (changed && screen === 'voice') this.loadConversationRecord();
    if (changed && screen === 'code') { this.setState(codeFromHistory(this, 'code')); this.refreshCodeChanges(); } // the diff is the first thing he wants to see
    if (changed && screen === 'ops') this.refreshForge(); // arriving at Ops is when the fleet's jobs matter
    if (changed && screen === 'practice') this.refreshPractice(); // the shelf is read on arrival
    if (changed && screen === 'leader') this.refreshLeader(); // the order rule runs on every open (Blend 1)
    // The quick-log rail sits at the TOP of Fuel and is the fastest path to
    // logging anything he has eaten before, so its data cannot wait for him to
    // open a disclosure at the bottom of the screen — it loads on arrival.
    // (Log again's days are re-read on every arrival: the cached copy lets the
    // rail draw at once, offline too, and this brings it up to date)
    if (changed && screen === 'recipes') this.loadFoodHistory();
    // the Pick-it-up catalogue summary is read on arrival too, never at boot:
    // it is only ever looked at here
    if (changed && screen === 'recipes' && this.state.liveEatOut == null) this.loadEatOut();
    const want = '#/' + screen;
    // pushState (not location.hash=) so this doesn't also fire hashchange and
    // double-set state; popstate covers the back button.
    //
    // THE DEPTH RIDES ON THE ENTRY. An installed PWA has no back button, so
    // the edge-swipe (src/edgeBack.js) is the only way back — and it must not
    // fire on the entry Nova booted with, where "back" means leaving the app.
    // Stamping the entry is exact, survives a reload, and needs no listener
    // guessing which way a popstate went.
    if (window.location.hash !== want) {
      window.history.pushState({ novaDepth: depthOf(window.history.state) + 1 }, '', want);
    }
  }
  // ---------- the wall (Ambient, mockup 86) ----------
  // THE WAY OUT GOES BACK. The wall was pushed on top of wherever he opened
  // it from, so Done (and Esc, and the swipe down) pops that entry: he lands
  // where he was, and Back from there can never bring the wall back. The
  // old exit pushed Home on top of the wall, so Back from Home reopened it
  // (audit 21 §2.1). Arrived cold (a reload on #/ambient), there is nothing
  // under it to go back to, so the entry is REPLACED with Home instead.
  exitAmbient() {
    if (this.state.screen !== 'ambient') return;
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/ambient') && depthOf(window.history.state) > 0) {
      window.history.back();
      return;
    }
    this.leaveWallTo('mission');
  }
  // Onward from the wall to another screen, in place of the wall's entry:
  // Back from the Inbox or the conversation returns to where he was before
  // the wall, never to the wall itself.
  leaveWallTo(screen, extra = {}, then) {
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/ambient')) {
      window.history.replaceState({ ...(window.history.state || {}), novaDepth: depthOf(window.history.state) }, '', '#/' + screen);
    }
    // navigate() finds the hash already there, so it pushes nothing, and it
    // still runs everything an arrival runs (the rise, the screen's loads)
    this.navigate(screen, extra);
    then?.();
  }
  // An ask on the wall opens the Inbox at that card (the deep link's own
  // rule: the record expanded); the sheet's "Open the Inbox" opens it plain.
  wallOpenInbox(id) {
    this.leaveWallTo('inbox', id ? { inboxExpanded: { ...(this.state.inboxExpanded || {}), [id]: true } } : {});
  }
  // "Talk it through": Nova, with the asks in hand (talkAboutInbox's rails)
  wallTalk(subject) {
    this.leaveWallTo('voice', {}, () => this.talkAboutInbox(subject));
  }
  // ---------- job polling (shared) ----------
  startPoll(name, fetchJob, handlers) {
    this.stopPoll(name);
    // the roster of agents a job is asking rides every poll; kept per poll
    // name, outside React state, for the consult map (src/motion/consultFeed.js)
    this.pollers[name] = watchConsult(name, handlers, (h) => pollJob(fetchJob, h));
  }
  stopPoll(name) {
    if (this.pollers?.[name]) {
      this.pollers[name].cancel();
      delete this.pollers[name];
    }
  }
  // ---------- offline outbox (queue writes while the backend is away) ----
  // One drain function per queued kind — each replays the EXACT api call the
  // live path makes, so the server sees identical requests either way.
  outboxDrainFns() {
    return {
      // sent from the Outbox: its receipt joins Quick Capture's (mockup 146 frame 6)
      capture: (conn, p) => api.inboxCapture(conn, p.text, p.mode, p.source, p.dest).then((r) => {
        if (r?.id) this.setState((st) => ({ qcRecent: [r.id, ...st.qcRecent.filter((x) => x !== r.id)].slice(0, 5) }));
        return r;
      }),
      // items ride along (14 Oct): an itemised plate logged offline used to
      // land as bare totals, losing the lines he could drop or restore
      food: (conn, p) => api.addFoodLogEntry(conn, { name: p.name, macros: p.macros, source: p.source, items: p.items, words: p.words, barcode: p.barcode, fdcId: p.fdcId, fibreG: p.fibreG, sugarG: p.sugarG, sodiumMg: p.sodiumMg, date: p.date }),
      todo: (conn, p) => api.todoAdd(conn, p.text),
      // planned on the phone (mockup 142): the answer is the list with them
      // on it, so the rows stop waiting the moment it lands
      shopping: (conn, p) => (p.planned
        ? api.addShoppingPlanned(conn, p.items).then((r) => { this.landShoppingItems(r?.items); return r; })
        : api.addShoppingItems(conn, p.items)),
      // the server SETS checked, so a replay is harmless
      // one at a time, and the list the Mac sends back is the one drawn: a
      // tick made offline stays ticked the moment it lands (mockup 142)
      shopTick: async (conn, p) => {
        let last = null;
        for (const id of p.ids || []) last = await api.toggleShoppingItem(conn, id, p.checked);
        this.landShoppingItems(last?.items);
        return last;
      },
      shopRemove: (conn, p) => api.removeShoppingItems(conn, p.ids, p.via || null).then((r) => { this.landShoppingItems(r?.items); if (p.via !== 'undo') this.refreshShopTakenOff(); return r; }),
      shopQty: (conn, p) => api.setShoppingQty(conn, p.id, p.qty).then((r) => { this.landShoppingItems(r?.items); return r; }),
      journal: (conn, p) => api.addJournalEntry(conn, p.text, null, { tag: p.tag, prompt: p.prompt, promptFrom: p.promptFrom }),
      healthDay: (conn, p) => api.saveHealthDay(conn, p.date, p.metrics),
      session: (conn, p) => api.completeWorkoutSession(conn, p.payload)
        .then((r) => { if (p.carryoverId) api.removeCarryover(conn, p.carryoverId).catch(() => {}); if (p.joinedClear?.length) this.clearJoinedMakeups(conn, p.joinedClear); return r; }),
      carryover: (conn, p) => api.addCarryover(conn, { forDate: p.forDate, sourceRoutineName: p.sourceRoutineName, exercises: p.exercises }),
      stash: (conn, p) => api.stashAdd(conn, p),
      rotationConsumed: (conn, p) => api.setRotationConsumed(conn, p.slot, p.consumed),
      rotationEaten: (conn, p) => api.setRotationEaten(conn, p.slot, p.recipeId, p.eaten, p.date),
      // a break said with no Mac (mockup 143): the last word wins, set or cleared
      fuelBreak: (conn, p) => (p.over ? api.setFuelBreak(conn, p.over) : api.clearFuelBreak(conn)),
      recipe: (conn, p) => (p.macroOnly
        ? api.addQuickRecipe(conn, { name: p.name, category: p.category, makes: p.makes, macros: p.macros })
        : api.addRecipe(conn, { name: p.name, category: p.category, makes: p.makes, macros: p.macros, ingredients: p.ingredients, method: p.method })),
    };
  }
  // A newer build is deployed (buildCheck.watchForUpdate). If a tap already
  // reached for this same build and the reload still came up old, finish the
  // job without asking again: being asked twice for one update is what made
  // the button feel fake (his report, 29 Oct). One automatic retry only, so a
  // build that will not take can never loop the app through reloads.
  onNewerBuild(deployed) {
    if (this.state.updateApplying) return;
    const tries = attemptsFor(deployed);
    this.setState({ updateReady: deployed, updateTries: tries });
    if (tries === 1) this.takeUpdate(deployed);
  }
  takeUpdate(target) {
    if (this.state.updateApplying) return;
    this.setState({ updateApplying: true, updateStage: null });
    applyUpdate({ target, onStage: (stage) => this.setState({ updateStage: stage }) });
  }
  // keep the phone's copy of his bests current for every lift in his routines,
  // so a session started with no signal still has its record banner (14 Oct)
  warmBests() {
    const conn = getConnection();
    if (!conn || Date.now() - (this.bestsWarmedAt || 0) < 6 * 3600_000) return;
    const ids = routineLiftIds(this.state.liveWorkoutRoutines);
    if (!ids.length) return;
    this.bestsWarmedAt = Date.now();
    // the route answers at most 40 lifts a call (routes/workouts.js)
    const chunks = [];
    for (let i = 0; i < ids.length; i += 40) chunks.push(ids.slice(i, i + 40));
    Promise.all(chunks.map((c) => api.workoutBests(conn, c)))
      .then((answers) => saveBests(answers.reduce((kept, r) => mergeBests(kept, r?.bests), loadBests())))
      .catch(() => { this.bestsWarmedAt = 0; });
  }
  enqueueOutbox(kind, label, payload, key = null, { quiet = false, silent = false, drain = false } = {}) {
    const item = makeOutboxItem(kind, label, payload, key, { silent });
    this.setState((s) => {
      const outbox = [...s.outbox, item];
      saveOutbox(outbox);
      return { outbox };
    }, () => {
      this.applyQueuedRows();
      this.saveOfflineCopy();
      // sent now when there is a signal: the drain reads the Outbox as it is
      // AFTER this item is in it (a drain called beside setState saw none)
      if (drain) this.drainOutbox();
    });
    // Notes-like (his ask, 2 Nov): it is saved, and the screen still shows it
    if (!quiet) this.toastMsg(`“${item.label}” is saved on this phone. It files when your Mac is back.`);
    return item;
  }
  // what is waiting in the Outbox, drawn back into its list (outboxOverlay.js)
  applyQueuedRows() {
    this.setState((s) => {
      const p = queuedPatch(s);
      return Object.keys(p).length ? p : null;
    });
  }
  // The phone's copy follows a write made with no Mac, so the meal he just
  // logged is still on the plate after the app is killed and reopened. Only
  // once there is a real copy in state (hydrated or synced): saving the empty
  // boot state would overwrite the good copy with nothing.
  saveOfflineCopy() {
    if (!this.state.lastSyncAt) return;
    const slices = {};
    for (const key of CACHED_LIVE_KEYS) slices[key] = this.state[key];
    saveLiveCache(slices, this.state.lastSyncAt);
  }
  // Drain FIFO, single-flight (outbox.js drainItems). Connectivity failure
  // stops the drain (retry on the next reconnect); a server REJECTION marks
  // that item failed-for-review and moves on — never a silent drop, never an
  // infinite retry. Every replay carries the item's Idempotency-Key.
  async drainOutbox() {
    // a write queued while a drain runs goes out right after it, in order
    if (this.outboxDraining) { this.outboxDrainAgain = true; return; }
    const conn = getConnection();
    if (!conn || !this.state.outbox.some((i) => i.status === 'queued')) return;
    this.outboxDraining = true;
    const fns = this.outboxDrainFns();
    const bound = Object.fromEntries(Object.entries(fns).map(([k, fn]) => [k, (p) => fn(conn, p)]));
    let sent = 0;
    let loud = 0;
    let result = null;
    try {
      result = await drainItems([...this.state.outbox], bound, {
        send: (key, run) => withIdempotencyKey(key, run),
        onSent: (item) => {
          if (!item.silent) loud += 1;
          this.setState((s) => {
            const outbox = s.outbox.filter((i) => i.id !== item.id);
            saveOutbox(outbox);
            const k = heldKey(item.kind);
            return { outbox, ...((SHOP_KINDS.has(item.kind) || FOOD_KINDS.has(item.kind)) && s[k] ? { [k]: null } : {}) };
          });
          if (item.kind === 'shopping') this.shopReceiptStage(item.id, 'sent');
        },
        onFailed: (item, e) => {
          this.setState((s) => {
            const outbox = s.outbox.map((i) => (i.id === item.id ? { ...i, status: 'failed', error: e.message } : i));
            saveOutbox(outbox);
            return { outbox };
          }, () => this.applyQueuedRows());
          if (item.kind === 'shopping') this.shopReceiptStage(item.id, 'failed', e);
        },
        // HELD (mockup 142): the Mac answered but could not write the list.
        // His lines stay on the phone, in order, and the receipt says why
        // and what he ate (10 Dec: three meal ticks lost to a refused read)
        hold: (item, e) => (SHOP_KINDS.has(item.kind) || FOOD_KINDS.has(item.kind)) && !(e?.status >= 400 && e?.status < 500 && e.status !== 408 && e.status !== 429),
        onHeld: (item, e) => {
          this.setState({ [heldKey(item.kind)]: plainCause(e) });
          if (item.kind === 'shopping') this.shopReceiptStage(item.id, 'held', e);
        },
        family: (k) => (SHOP_KINDS.has(k) ? 'shop' : FOOD_KINDS.has(k) ? 'food' : k),
      });
      ({ sent } = result);
    } finally {
      this.outboxDraining = false;
      if (result?.stopped) this.shopReceiptStage(null, 'offline');
      // the list's line at the top reads this (mockup 142): the phone knows
      // it is off its Mac the moment a write could not reach it
      const off = !!result?.stopped;
      if (result && off !== !!this.state.outboxOffline) this.setState({ outboxOffline: off });
      if (loud) this.toastMsg(`Outbox synced — ${loud} item${loud === 1 ? '' : 's'} filed ✓`);
      if (sent) this.refreshLiveData('outbox');
      const again = this.outboxDrainAgain;
      this.outboxDrainAgain = false;
      if (again && !result?.stopped && !result?.held) setTimeout(() => this.drainOutbox(), 0);
    }
  }
  discardOutboxItem(id) {
    this.setState((s) => {
      const outbox = s.outbox.filter((i) => i.id !== id);
      saveOutbox(outbox);
      return { outbox };
    }, () => { this.applyQueuedRows(); this.saveOfflineCopy(); });
  }
  retryOutboxItem(id) {
    this.setState((s) => {
      const outbox = s.outbox.map((i) => (i.id === id ? { ...i, status: 'queued', error: null } : i));
      saveOutbox(outbox);
      return { outbox };
    }, () => this.drainOutbox());
  }

  // ---------- rotation variants + promote (today's version vs the recipe) --
  setRotationVariant(slot, altId, recipeId = null) {
    const conn = getConnection();
    if (!conn) return;
    api.setRotationVariant(conn, slot, altId, recipeId).then((rotation) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
      this.toastMsg(altId ? "Applied as today's version — the stored recipe is untouched" : 'Back to the original for today');
    }).catch((e) => this.toastMsg('Could not set today’s version: ' + e.message));
  }
  promoteRecipeAlternate(recipeId, altId) {
    const conn = getConnection();
    if (!conn) return;
    api.promoteRecipeAlternate(conn, recipeId, altId).then(({ recipe }) => {
      this.setState((s) => ({
        liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r))),
        recipeAltSelected: null,
      }));
      this.refreshLiveData(); // rotation totals inherit the new primary macros
      this.toastMsg(`${recipe.name} updated — the old version is kept as "Original"`);
    }).catch((e) => this.toastMsg('Could not make it primary: ' + e.message));
  }

  // Delete a recipe from the bank. Two-tap confirm (armed state on the
  // button), and the server clears any rotation slot pointing at it first.
  deleteRecipe(recipeId, name) {
    const conn = getConnection();
    if (!conn) return;
    api.deleteRecipe(conn, recipeId).then(() => {
      this.setState((s) => ({
        liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.filter((r) => r.id !== recipeId)),
        recipeOverlay: null, recipeAltSelected: null, recipeDeleteArmed: null,
      }));
      if (this.state.openRecipeId === recipeId) this.closeRecipe();
      this.refreshLiveData();
      this.toastMsg(`${name} removed from the bank`);
    }).catch((e) => { this.setState({ recipeDeleteArmed: null }); this.toastMsg('Could not delete: ' + e.message); });
  }

  // Rename a variant. Its id is the slug of its name, so the server migrates
  // any today-variant override with it; selection follows the new id.
  startRenameAlternate(altId, currentLabel) {
    this.setState({ recipeRenameAltId: altId, recipeRenameValue: currentLabel, recipeRenameError: null });
  }
  cancelRenameAlternate() {
    this.setState({ recipeRenameAltId: null, recipeRenameValue: '', recipeRenameError: null });
  }
  commitRenameAlternate() {
    const conn = getConnection();
    const { openRecipeId, recipeRenameAltId, recipeRenameValue } = this.state;
    const label = (recipeRenameValue || '').trim();
    if (!conn || !openRecipeId || !label) return;
    // THE CURRENT VERSION renames through its own route. It has no altId
    // because it isn't an alternate — it's the recipe's main block — and
    // that is exactly why it could never be renamed before: the rename UI
    // keys off an altId, so the version actually in use was skipped and
    // whatever he typed was lost the moment he switched away.
    if (recipeRenameAltId === CURRENT_VERSION) {
      api.renameCurrentVersion(conn, openRecipeId, label).then(({ recipe }) => {
        this.setState((s) => ({
          liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r))),
          recipeRenameAltId: null, recipeRenameValue: '', recipeRenameError: null,
        }));
        this.toastMsg(`Renamed to “${label}”`);
      }).catch((e) => this.setState({ recipeRenameError: e.message }));
      return;
    }
    if (!recipeRenameAltId) return;
    api.renameAlternate(conn, openRecipeId, recipeRenameAltId, label).then(({ recipe, rotation }) => {
      const renamed = (recipe.alternates || []).find((a) => a.label === label);
      this.setState((s) => ({
        liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r))),
        liveRotation: (this.noteLocalWrite('rotation'), rotation || s.liveRotation),
        recipeAltSelected: s.recipeAltSelected === recipeRenameAltId ? (renamed?.id || null) : s.recipeAltSelected,
        recipeRenameAltId: null, recipeRenameValue: '', recipeRenameError: null,
      }));
      this.toastMsg(`Renamed to “${label}”`);
    }).catch((e) => this.setState({ recipeRenameError: e.message }));
  }

  // ---------- editing what's actually in a meal ---------------------------
  // Any recipe, any variant: his own, one Nova scanned, or a saved tweak. The
  // form starts from exactly what's on screen, so "edit" never means "retype".
  startRecipeEdit(seed) {
    this.setState({
      recipeEdit: {
        ingredients: (seed.ingredients || []).join('\n'),
        method: (seed.method || []).join('\n'),
        p: String(seed.macros?.p ?? ''), c: String(seed.macros?.c ?? ''),
        f: String(seed.macros?.f ?? ''), kcal: String(seed.macros?.kcal ?? ''),
        // macros from the labels: the photos he adds, grams each, servings the
        // recipe makes, and the last result (kept so he can see the breakdown)
        servings: String(seed.servings || 1), labels: [], labelBusy: false, labelResult: null, labelError: null,
        // the recipe's macros are not set yet: four blank fields keep them unset
        pending: !!seed.pending,
        // WHAT EACH LINE COUNTS (mockup 141): the Mac's count of the lines as
        // they stand in the editor, and which of the four boxes Nova filled
        recipeId: seed.recipeId || null, servingsNoun: seed.servingsNoun || null, count: null, filled: {}, showSeasonings: false,
      },
      recipeEditError: null, recipeEditBusy: false, recipeReceipt: null,
    });
    if (seed.recipeId) this.countRecipeEdit();
  }
  cancelRecipeEdit() { this.stopPoll('labelMacros'); clearTimeout(this.editCountTimer); this.editCountTimer = null; this.setState({ recipeEdit: null, recipeEditError: null, recipeEditBusy: false }); }
  // ---- what each line counts (mockup 141, approved 19 Dec 2026) ----
  // His ask: the labels he has already given should fill a recipe's macros,
  // without photographing them again. The Mac counts every line in the
  // editor: his label where the ingredient has one, Nova's estimate
  // otherwise. It runs when the editor opens and again a moment after he
  // stops changing the lines. The count only says; "Fill in these numbers"
  // fills the four boxes, and Save is still his.
  countRecipeEdit({ delay = 0 } = {}) {
    clearTimeout(this.editCountTimer);
    this.editCountTimer = setTimeout(() => {
      this.editCountTimer = null;
      const e = this.state.recipeEdit;
      if (!e?.recipeId) return;
      const conn = getConnection();
      const setCount = (count) => this.setState((s) => (s.recipeEdit && s.recipeEdit.recipeId === e.recipeId ? { recipeEdit: { ...s.recipeEdit, count } } : null));
      const lines = String(e.ingredients || '').split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return setCount(null);
      if (!conn) return setCount({ status: 'off' });
      const text = e.ingredients;
      const servings = Number(e.servings) > 0 ? Number(e.servings) : null;
      // the last count stays on screen while the new one is worked out
      setCount({ ...(e.count || {}), status: 'busy' });
      api.recipeCount(conn, e.recipeId, lines, servings).then((r) => {
        this.setState((s) => {
          const cur = s.recipeEdit;
          if (!cur || cur.recipeId !== e.recipeId || cur.ingredients !== text) return null;
          // the lines moved after a fill: the boxes keep their numbers, the edge goes
          const moved = cur.count?.status === 'ready' && cur.count.text !== text;
          return { recipeEdit: { ...cur, count: { status: 'ready', text, ...r }, filled: moved ? {} : cur.filled } };
        });
      }).catch((err) => setCount({ status: isOfflineError(err) ? 'off' : 'error', error: err?.message || String(err) }));
    }, delay);
  }
  // the four numbers roll into the boxes (keynote-motion §1, as a count),
  // then keep a cyan edge until he saves or types over one
  fillRecipeEditFromCount() {
    const e = this.state.recipeEdit;
    const per = e?.count?.status === 'ready' ? e.count.perServing : null;
    if (!per) return;
    const keys = ['p', 'c', 'f', 'kcal'];
    const filled = { p: true, c: true, f: true, kcal: true };
    haptic('commit');
    if (prefersReducedMotion()) {
      this.setState((s) => (s.recipeEdit ? { recipeEdit: { ...s.recipeEdit, ...Object.fromEntries(keys.map((k) => [k, String(per[k])])), filled }, recipeEditError: null } : null));
      return;
    }
    const from = Object.fromEntries(keys.map((k) => [k, Number(e[k]) || 0]));
    const t0 = performance.now();
    const ms = 520;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / ms);
      const k1 = 1 - Math.pow(1 - t, 3);
      this.setState((s) => (s.recipeEdit ? { recipeEdit: { ...s.recipeEdit, ...Object.fromEntries(keys.map((k) => [k, String(t < 1 ? Math.round(from[k] + (per[k] - from[k]) * k1) : per[k])])), filled }, recipeEditError: null } : null));
      if (t < 1 && this.state.recipeEdit) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  toggleRecipeEditSeasonings() { this.setState((s) => (s.recipeEdit ? { recipeEdit: { ...s.recipeEdit, showSeasonings: !s.recipeEdit.showSeasonings } } : null)); }
  // "Use a label" on a line: the product sheet, opened on his saved labels
  // (mockup 141 frame 4); a label used there is his for that ingredient, as
  // on the recipe page, and the editor counts again
  openEditLabelPick(line) {
    const conn = getConnection();
    const e = this.state.recipeEdit;
    if (!conn || !e?.recipeId) return;
    const noun = ingredientNoun(line);
    this.setState({ productSheet: { recipeId: e.recipeId, line, stage: 'which', fromEditor: true, scope: 'all', viewer: null, matches: null, all: null, showAll: false, busy: false, error: null, results: [], query: noun.split(' ').pop(), read: null, form: { name: '', p: '', c: '', f: '', kcal: '' } } });
    api.products(conn, line)
      .then((r) => {
        this.setState((s) => (s.productSheet?.line === line && s.productSheet.stage === 'which' ? { productSheet: { ...s.productSheet, all: r.products || [], matches: r.matches || [] } } : null));
        for (const p of r.products || []) if (p.photo) this.loadProductPhoto(p.id);
      })
      .catch((err) => this.patchProductSheet({ all: [], matches: [], error: isOfflineError(err) ? 'Your saved labels are on your Mac, which isn’t reachable right now.' : err.message }));
  }
  // ---- macros from nutrition labels (the editor's label pass) ----
  // Each label is downscaled like every other photo path; grams default to
  // blank so he has to say how much the recipe uses — a guessed weight would
  // be exactly the kind of number this feature exists to replace.
  async addRecipeEditLabels(files) {
    const list = Array.from(files || []).filter((f) => /^image\//.test(f.type || '')).slice(0, 12);
    if (!list.length) return;
    const dataUrls = await Promise.all(list.map((f) => this.downscaleImageFile(f)));
    this.setState((s) => s.recipeEdit ? ({ recipeEdit: { ...s.recipeEdit, labelError: null,
      labels: [...(s.recipeEdit.labels || []), ...dataUrls.map((image, i) => ({ image, name: list[i].name.replace(/\.[a-z0-9]+$/i, ''), grams: '' }))].slice(0, 12) } }) : null);
  }
  setRecipeEditLabel(index, patch) {
    this.setState((s) => s.recipeEdit ? ({ recipeEdit: { ...s.recipeEdit, labelError: null, labels: s.recipeEdit.labels.map((l, i) => (i === index ? { ...l, ...patch } : l)) } }) : null);
  }
  removeRecipeEditLabel(index) {
    this.setState((s) => s.recipeEdit ? ({ recipeEdit: { ...s.recipeEdit, labels: s.recipeEdit.labels.filter((_, i) => i !== index) } }) : null);
  }
  // model reads the per-100g columns, the server does the sums, and the
  // result only FILLS the four fields — Save is still his press
  computeRecipeEditFromLabels() {
    const conn = getConnection();
    const e = this.state.recipeEdit;
    if (!conn || !e) return;
    const setEdit = (patch) => this.setState((s) => s.recipeEdit ? ({ recipeEdit: { ...s.recipeEdit, ...patch } }) : null);
    if (!e.labels?.length) return setEdit({ labelError: 'Add a photo of each nutrition label first.' });
    const missing = e.labels.find((l) => !(Number(l.grams) > 0));
    if (missing) return setEdit({ labelError: `How many grams of ${missing.name || 'that one'} go into the recipe?` });
    const servings = Number(e.servings);
    if (!(servings > 0)) return setEdit({ labelError: 'How many servings does the whole recipe make?' });
    setEdit({ labelBusy: true, labelError: null, labelResult: null });
    api.labelMacros(conn, e.labels.map((l) => ({ image: l.image, grams: Number(l.grams), name: l.name })), servings).then(({ jobId }) => {
      this.startPoll('labelMacros', () => api.labelMacrosJob(conn, jobId), {
        intervalMs: 900,
        onReady: (job) => {
          const r = job.result;
          setEdit({ labelBusy: false, labelResult: r,
            p: String(r.perServing.p), c: String(r.perServing.c), f: String(r.perServing.f), kcal: String(r.perServing.kcal) });
          this.toastMsg(r.confidence === 'low' ? 'Worked out from the labels — one was hard to read, check the fields' : 'Worked out from the labels — check the fields, then Save');
        },
        onError: (err) => setEdit({ labelBusy: false, labelError: err.message || String(err) }),
      });
    }).catch((err) => setEdit({ labelBusy: false, labelError: err.message }));
  }
  setRecipeEditField(field, value) {
    this.setState((s) => {
      const filled = ['p', 'c', 'f', 'kcal'].includes(field) && s.recipeEdit?.filled?.[field] ? { ...s.recipeEdit.filled, [field]: false } : s.recipeEdit?.filled;
      return { recipeEdit: { ...s.recipeEdit, [field]: value, filled }, recipeEditError: null };
    });
    if (field === 'ingredients' || field === 'servings') this.countRecipeEdit({ delay: 1100 });
  }
  commitRecipeEdit(recipeId, altId) {
    const conn = getConnection();
    const e = this.state.recipeEdit;
    if (!conn || !recipeId || !e) return;
    const lines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const ingredients = lines(e.ingredients);
    const method = lines(e.method);
    if (!ingredients.length) return this.setState({ recipeEditError: 'A meal needs at least one ingredient.' });
    // A BLANK FIELD IS NOT A ZERO. Number('') is 0, so a recipe whose macros
    // are not set yet (filed from a reel with none) would have saved 0/0/0/0
    // the first time he fixed a typo in its ingredients. Four blanks on such a
    // recipe keep them unset; a partial set is refused.
    const blank = [e.p, e.c, e.f, e.kcal].map((n) => String(n ?? '').trim() === '');
    const leaveUnset = e.pending && blank.every(Boolean);
    if (!leaveUnset && blank.some(Boolean)) {
      return this.setState({ recipeEditError: e.pending ? 'Fill in all four macros, or leave all four blank for now.' : 'Fill in all four macros.' });
    }
    const nums = [e.p, e.c, e.f, e.kcal].map((n) => Number(n));
    if (!leaveUnset && nums.some((n) => !Number.isFinite(n) || n < 0)) {
      return this.setState({ recipeEditError: 'Macros must be numbers.' });
    }
    this.setState({ recipeEditBusy: true, recipeEditError: null });
    const macros = leaveUnset ? null : { p: nums[0], c: nums[1], f: nums[2], kcal: nums[3] };
    const servings = Number(e.servings) > 0 ? Number(e.servings) : null;
    const servingsNoun = e.servingsNoun || null;
    api.editRecipe(conn, recipeId, {
      ingredients,
      // no steps is legitimate — a variant is cooked like its parent
      method: method.length ? method : undefined,
      macros: macros || undefined,
      alt: altId || undefined,
    }).then(({ recipe, warning, receipt }) => {
      // THE RECEIPT (mockup 143 frame 10): the editor folds into a receipt in
      // the page, with what changed and its way back. The server files the
      // write on the Inbox, so Undo outlives the ring; with the receipt there
      // is nothing for the island to say. A save that changed nothing, or a
      // Mac too old to send one, keeps the old toasts.
      const recipeReceipt = receipt?.recordId ? {
        key: `${receipt.recordId}:${Date.now()}`, recordId: receipt.recordId, recipeId, altId: altId || null, at: Date.now(),
        name: recipe.name, servings, noun: portionNoun(servingsNoun, receipt.before?.ingredients || ingredients),
        before: receipt.before || { ingredients: [], method: [], macros: null },
        after: { ingredients, method: method.length ? method : (receipt.before?.method || []), macros: macros || receipt.before?.macros || null },
        held: warning && macros ? { busy: false, error: null } : null,
      } : null;
      this.setState((s) => ({
        liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r))),
        recipeEdit: null, recipeEditBusy: false, recipeEditError: null, recipeReceipt,
      }));
      if (recipeReceipt) { haptic('commit'); return; }
      if (warning) this.toastMsg(warning); // ingredients moved, numbers didn't
      this.toastMsg('Saved to the vault');
    }).catch((err) => this.setState({ recipeEditBusy: false, recipeEditError: err.message }));
  }

  // "Recount" on the receipt's gold line: count the lines with 141's rules
  // (his label where the ingredient has one, Nova's estimate otherwise) and
  // save the four numbers through the same edit route, as a second change on
  // the SAME receipt (the Inbox record is joined, so one Undo takes back both).
  // Nova never writes a count he could not finish: lines he could not work
  // out leave the numbers as they were and say so.
  recountRecipeEdit() {
    const conn = getConnection();
    const rc = this.state.recipeReceipt;
    if (!conn || !rc?.held || rc.held.busy) return;
    const setHeld = (held, extra = {}) => this.setState((s) => (s.recipeReceipt && s.recipeReceipt.key === rc.key ? { recipeReceipt: { ...s.recipeReceipt, ...extra, held } } : null));
    setHeld({ busy: true, error: null });
    api.recipeCount(conn, rc.recipeId, rc.after.ingredients, rc.servings).then((r) => {
      const per = r?.perServing;
      const left = (r?.unresolved || []).length;
      if (!per || !(Number(per.kcal) > 0)) return setHeld({ busy: false, error: 'Nova couldn’t count these lines, so the numbers stay as they were.' });
      if (left) return setHeld({ busy: false, error: `Nova couldn’t work out ${left} line${left === 1 ? '' : 's'}, so the numbers stay as they were.` });
      const macros = { p: Number(per.p), c: Number(per.c), f: Number(per.f), kcal: Number(per.kcal) };
      return api.editRecipe(conn, rc.recipeId, { macros, alt: rc.altId || undefined, receipt: rc.recordId }).then(({ recipe }) => {
        this.setState((s) => ({
          liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((x) => (x.id === recipe.id ? recipe : x))),
          recipeReceipt: s.recipeReceipt && s.recipeReceipt.key === rc.key ? { ...s.recipeReceipt, after: { ...s.recipeReceipt.after, macros }, held: null } : s.recipeReceipt,
        }));
        haptic('commit');
      });
    }).catch((err) => setHeld({ busy: false, error: isOfflineError(err) ? 'Your Mac isn’t reachable, so it can’t be counted yet.' : err.message }));
  }

  // Undo on the receipt: the Inbox's own undo for the record the save filed,
  // then the recipe is read again so the page shows what the file holds.
  undoRecipeEditReceipt() {
    const conn = getConnection();
    const rc = this.state.recipeReceipt;
    if (!conn || !rc) return;
    api.inboxUndo(conn, rc.recordId)
      .then(() => api.recipes(conn))
      .then((d) => {
        this.noteLocalWrite('recipes');
        this.setState((s) => ({ liveRecipes: d?.recipes?.length ? d.recipes : s.liveRecipes, recipeReceipt: s.recipeReceipt?.key === rc.key ? null : s.recipeReceipt }));
        haptic('tick');
      })
      .catch((err) => this.toastMsg(`Couldn’t undo that: ${err.message}`));
  }

  // ---------- THE RECIPE PAGE (29 Sep 2026): serves · prep · cook, set in place ----
  // His Osta reel: a recipe page says how many it makes and how long it takes,
  // and he sets either where he reads it. One field at a time through the
  // existing edit route (server-side, only the fields passed are touched). The
  // page shows the new value at once; if the vault refuses it, the old value
  // comes back and the toast says why. Scaling the batch is NOT this: that is
  // a view (st.recipeScaleView) and never writes.
  saveRecipeMeta(recipeId, patch) {
    const conn = getConnection();
    const prior = (this.state.liveRecipes || []).find((r) => r.id === recipeId);
    if (!conn || !prior || !patch || !Object.keys(patch).length) return;
    const keys = Object.keys(patch);
    const was = Object.fromEntries(keys.map((k) => [k, prior[k] ?? null]));
    this.noteLocalWrite('recipes');
    this.setState((s) => ({ liveRecipes: s.liveRecipes.map((r) => (r.id === recipeId ? { ...r, ...patch } : r)) }));
    api.editRecipe(conn, recipeId, patch).then(({ recipe } = {}) => {
      if (!recipe?.id) return;
      this.noteLocalWrite('recipes');
      this.setState((s) => ({ liveRecipes: s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r)) }));
    }).catch((err) => {
      this.setState((s) => ({ liveRecipes: s.liveRecipes.map((r) => (r.id === recipeId ? { ...r, ...was } : r)) }));
      this.toastMsg(`Couldn't save that to the recipe: ${err.message}`);
    });
  }

  // ---------- stash (categorised restock/reference links, vault-backed) ----
  setStashField(field, e) {
    this.setState({ [field]: e.target.value, stashAddError: null });
  }
  addStashItem() {
    const conn = getConnection();
    const item = {
      category: this.state.stashAddCategory.trim(),
      name: this.state.stashAddName.trim(),
      url: this.state.stashAddUrl.trim(),
      note: this.state.stashAddNote.trim() || undefined,
    };
    if (!conn || !item.category || !item.name || !item.url) {
      this.setState({ stashAddError: 'Category, name, and link are all needed.' });
      return;
    }
    // OPTIMISTIC: the link appears under its category immediately and the
    // form clears. The server's reply carries every category, replacing the
    // list wholesale — so the temp row is superseded, never merged, and
    // duplication is impossible by construction (same shape as the food log).
    const previousStash = this.state.liveStash;
    const previousForm = { stashAddName: this.state.stashAddName, stashAddUrl: this.state.stashAddUrl, stashAddNote: this.state.stashAddNote };
    if (previousStash) {
      haptic('commit');
      const optimistic = previousStash.map((c) => (c.name === item.category
        ? { ...c, items: [...c.items, { ...item, raw: `pending-${Date.now()}`, pending: true }] }
        : c));
      this.setState({ liveStash: optimistic });
    }
    this.setState({ stashAddBusy: true, stashAddError: null, stashAddName: '', stashAddUrl: '', stashAddNote: '' });
    api.stashAdd(conn, item).then((r) => {
      this.setState({ liveStash: r.categories, stashAddBusy: false });
      this.toastMsg(`${item.name} stashed ✓ — saved to Obsidian too`);
    }).catch((e) => {
      if (previousStash) this.setState({ liveStash: previousStash });
      if (isOfflineError(e)) {
        // queued, not lost — the form stays clear
        this.setState({ stashAddBusy: false });
        this.enqueueOutbox('stash', item.name, item);
        return;
      }
      // a real rejection: hand back exactly what he typed
      this.setState({ ...previousForm, stashAddBusy: false, stashAddError: e.message });
    });
  }
  removeStashItem(raw) {
    const conn = getConnection();
    if (!conn) return;
    // optimistic removal — the row goes now, and returns if the server says no
    const previousStash = this.state.liveStash;
    if (previousStash) {
      haptic('tick');
      this.setState({ stashRemoveConfirm: null, liveStash: previousStash.map((c) => ({ ...c, items: c.items.filter((i) => i.raw !== raw) })) });
    } else {
      this.setState({ stashRemoveConfirm: null });
    }
    api.stashRemove(conn, raw).then((r) => this.setState({ liveStash: r.categories }))
      .catch((e) => {
        if (previousStash) this.setState({ liveStash: previousStash });
        this.toastFail('Could not remove: ' + e.message);
      });
  }

  // ---------- appearance (theme + calm mode, persisted) ----------
  // THE ONE WAY THE LOOK CHANGES (9 Oct 2026, his call: the theme change
  // cross-fades the whole app). Theme, style, material and calm all come
  // here; src/lookFade.js dissolves the old frame into the new one (a cut
  // under reduced motion).
  //   - the look is merged into `pendingLook` first, so two setters in one
  //     tick (a theme switch then a calm toggle) never stamp a stale value
  //   - a theme, calm or material change is the root's attributes alone, so
  //     those are stamped inside the fade and React's state follows once the
  //     new frame is captured: the whole-tree render stays out of the frame
  //     the fade waits on (50 ms at 4x CPU with it inside)
  //   - a style change redraws Home's very shape, so React renders inside
  //     the fade (flushed) and the attributes are stamped with it
  changeLook(patch) {
    const look = { novaTheme: this.state.novaTheme, calmMode: this.state.calmMode, novaStyle: this.state.novaStyle, material: this.state.material, ...(this.pendingLook || {}), ...patch };
    this.pendingLook = look;
    const stamp = () => applyAppearance(look.novaTheme, look.calmMode, look.novaStyle, look.material);
    const redraws = 'novaStyle' in patch;
    crossFadeLook(redraws ? () => { flushSync(() => this.setState(patch)); stamp(); } : stamp, {
      after: () => {
        if (!redraws) this.setState(patch);
        if (this.pendingLook === look) this.pendingLook = null;
      },
    });
  }
  setNovaTheme(theme) {
    if (theme === this.state.novaTheme) return;
    this.changeLook({ novaTheme: theme });
  }
  setCalmMode(calm) {
    if (!!calm === !!this.state.calmMode) return;
    this.changeLook({ calmMode: calm });
  }
  setNovaStyle(style) {
    // Daylight and Sky are Apple-family palettes — returning to Command Core
    // falls the theme back too, so the HUD never renders on a white or system-
    // colour ground built for the Apple styles.
    if (style === this.state.novaStyle) return;
    const next = { novaStyle: style };
    if (style === 'command' && (this.state.novaTheme === 'daylight' || this.state.novaTheme === 'sky')) next.novaTheme = 'command';
    this.changeLook(next);
  }
  setMaterial(material) {
    if (material === this.state.material) return;
    this.changeLook({ material });
  }
  setCoreStyle(core) {
    saveCoreStyle(core);
    this.setState({ coreStyle: core });
  }
  // the glow (13 Oct): its own setting, stamped on <html> like the material
  setGlow(glow) {
    if (glow === this.state.glow) return;
    crossFadeLook(() => applyGlow(glow, this.state.glowQuiet), { after: () => this.setState({ glow }) });
  }
  setGlowQuiet(key, on) {
    const glowQuiet = { ...this.state.glowQuiet, [key]: !!on };
    applyGlow(this.state.glow, glowQuiet);
    this.setState({ glowQuiet });
  }
  setTabOrder(order) {
    saveTabOrder(order);
    this.setState({ tabOrder: order });
  }

  // ---------- live data (Obsidian + Calendar) ----------
  // One sync pass over every live slice. Failures never null a slice — the
  // last-known value (in-memory or hydrated from the cache) stays visible and
  // the connection banner reports the outage; falling back to demo data would
  // silently show fiction. Runs all fetches in parallel.
  // The live wire: hold a streaming /api/events response open and re-sync
  // the moment the server announces a change (health push, filing, brief).
  // fetch + reader because EventSource can't carry the Bearer header.
  startEventStream() {
    const conn = getConnection();
    if (!conn || this.eventAbort || document.visibilityState !== 'visible') return;
    const abort = new AbortController();
    this.eventAbort = abort;
    fetch(conn.baseUrl.replace(/\/$/, '') + '/api/events', {
      headers: { Authorization: `Bearer ${conn.token}` },
      signal: abort.signal,
    }).then(async (res) => {
      if (!res.ok || !res.body) throw new Error('stream unavailable');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      this.lastStreamActivity = Date.now();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        // EVERY chunk counts as liveness — the server pings every 25s, so a
        // healthy stream is never silent longer than that. A half-open TCP
        // stream (Tailscale network hops) pends forever with no error; the
        // liveness watchdog uses this timestamp to detect and kill it.
        this.lastStreamActivity = Date.now();
        const chunk = decoder.decode(value, { stream: true });
        if (!chunk.includes('data:')) continue;
        // A chunk can carry more than one event; read every one, because each
        // carries its own slice tag and dropping one loses that tag.
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue;
          let payload = null;
          try { payload = JSON.parse(line.slice(5)); } catch { /* not JSON — treat as untagged */ }
          if (payload?.kind === 'hello') continue; // the stream handshake, not a write
          // the browser hand took a step — put it on the glass, not in a resync
          if (payload?.kind === 'browseLive' && payload.id) { this.pullBrowseLive(payload.id); continue; }
          this.queueStreamRefresh(payload);
        }
      }
      throw new Error('stream ended');
    }).catch(() => {
      if (this.eventAbort !== abort) return; // deliberately stopped
      this.eventAbort = null;
      // reconnect with backoff while visible
      clearTimeout(this.eventRetryT);
      this.eventRetryT = setTimeout(() => this.startEventStream(), 15_000);
    });
  }
  stopEventStream() {
    clearTimeout(this.eventRetryT);
    // a queued nudge must not wake a backgrounded app to sync; the pending
    // tags stay in the set and the resume path does a full sync anyway
    clearTimeout(this.streamRefreshT);
    this.streamRefreshT = null;
    if (this.eventAbort) {
      const a = this.eventAbort;
      this.eventAbort = null;
      a.abort();
    }
  }
  componentDidUpdate(prevProps, prevState, motion) {
    // each area in its own colour (mockup 133, src/areaHue.js): re-stamped only when the screen changes
    if (prevState.screen !== this.state.screen) stampArea(this.state.screen);
    // the first log after a gap (mockup 143 frame 7)
    if (prevState.liveFoodLog !== this.state.liveFoodLog || prevState.liveRotation !== this.state.liveRotation) this.noteFirstLogBack(prevState);
    // the Monday check-in: read as Fuel or Home comes up (at most every 10 minutes)
    if (prevState.screen !== this.state.screen && (this.state.screen === 'recipes' || this.state.screen === 'mission')) this.loadFuelCheckin();
    // the read signal (src/readSignal.js): quiet, and only ever a stamp
    if (prevState.screen !== this.state.screen || prevState.liveInbox !== this.state.liveInbox) this.armReadSignal();
    if (prevState.inboxExpanded !== this.state.inboxExpanded) this.markRead(openedNow(this.state.inboxExpanded, prevState.inboxExpanded, this.state.liveInbox?.items));
    // the after-read waits for the frame: rAF runs before that frame's paint,
    // so the layout it reads is the one the paint needed anyway
    if (motion?.settle) requestAnimationFrame(() => settlePlay(motion.settle));
    else if (motion) this.playPageMove(motion);
    // THE LIVE SESSION'S BESTS (13 Oct, mockup 101's record banner): read once
    // per session and its set of lifts; a failure just means no banner
    {
      const ws = this.state.workoutSession;
      const ids = this.state.workoutsView === 'session' && ws?.exercises ? [...new Set(ws.exercises.map((x) => x.exerciseId).filter(Boolean))] : null;
      const key = ids ? `${ws.startedAt}:${ids.join(',')}` : null;
      if (key && key !== this.sessionBestsKey && getConnection()) {
        this.sessionBestsKey = key;
        api.workoutBests(getConnection(), ids)
          .then((r) => {
            saveBests(mergeBests(loadBests(), r?.bests));
            if (this.sessionBestsKey === key) this.setState({ sessionBests: r?.bests || {} });
          })
          // no Mac: the bests kept on the phone (bestsCache.js); a lift never
          // seen has no banner rather than a guessed one
          .catch(() => { if (this.sessionBestsKey === key) this.setState({ sessionBests: pickBests(loadBests(), ids) }); });
      }
    }
    if (this.state.screen === 'galaxy') this.startGalaxy(); else this.stopGalaxy();
    // entering Settings — pull the calendar list once so the toggles are ready
    if (this.state.screen === 'settings' && prevState.screen !== 'settings' && this.state.liveCalendarList == null && getConnection()) {
      this.loadCalendarList();
    }
    // …and the model board, for the same reason
    if (this.state.screen === 'settings' && prevState.screen !== 'settings' && this.state.liveModelPrefs == null && getConnection()) {
      this.loadModelPrefs();
    }
    // the Code screen's closed runs survive a reload (kept, never deleted by a switch)
    if (prevState.codeRuns !== this.state.codeRuns) {
      try { localStorage.setItem('novaos.codeRuns', JSON.stringify((this.state.codeRuns || []).slice(0, 12).map((r) => ({ ...r, chat: r.chat.slice(-CHAT_KEEP) })))); } catch { /* storage full: the runs just won't persist */ }
    }
    // mirror chat transcripts (trimmed) — a reclaim must not eat the thread
    if (prevState.voiceChat !== this.state.voiceChat || prevState.coachChat !== this.state.coachChat || prevState.codeChat !== this.state.codeChat) {
      try {
        const trim = (c) => (c || []).slice(-CHAT_KEEP);
        const payload = { voiceChat: trim(this.state.voiceChat), coachChat: trim(this.state.coachChat), codeChat: trim(this.state.codeChat), savedAt: Date.now() };
        if (payload.voiceChat.length || payload.coachChat.length || payload.codeChat.length) {
          localStorage.setItem(CHATS_KEY, JSON.stringify(payload));
        } else {
          localStorage.removeItem(CHATS_KEY);
        }
      } catch { /* storage full — chats just won't persist */ }
    }
    // …and every settled voice-chat line goes to the conversation record,
    // whichever of the many paths above wrote it (conversationSync.js)
    if (prevState.voiceChat !== this.state.voiceChat) this.syncConversationSoon();
    // mirror composer drafts — typed-but-unsubmitted text survives a refresh
    if (prevState.inboxInput !== this.state.inboxInput || prevState.journalComposerText !== this.state.journalComposerText) {
      try {
        if (this.state.inboxInput || this.state.journalComposerText) {
          localStorage.setItem(DRAFTS_KEY, JSON.stringify({ inboxInput: this.state.inboxInput, journalComposerText: this.state.journalComposerText, savedAt: Date.now() }));
        } else {
          localStorage.removeItem(DRAFTS_KEY);
        }
      } catch { /* storage full — drafts just won't persist */ }
    }
    // mirror the in-progress workout to device storage on every change —
    // this is what survives Chrome reclaiming the tab mid-treadmill
    if (prevState.workoutSession !== this.state.workoutSession || prevState.editingSessionId !== this.state.editingSessionId) {
      try {
        if (this.state.workoutSession) {
          const savedAt = Date.now();
          localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify({
            workoutSession: this.state.workoutSession,
            editingSessionId: this.state.editingSessionId,
            savedAt,
          }));
          // THE EXACT STAMP IS KEPT HERE; THE STATE ONE MOVES BY THE MINUTE
          // (fluidity round 4, 3 Nov 2026). Setting it on every change cost a
          // second whole-app commit after every tick. Its readers judge it in
          // minutes and hours (the lock-screen card's 45-minute "touched",
          // the draft's age label), so a stamp up to a minute old reads the
          // same to them; the server mirror takes the exact one.
          this.sessionSavedAt = savedAt;
          const shown = this.state.workoutSessionSavedAt;
          if (!Number.isFinite(shown) || savedAt - shown >= 60_000) this.setState({ workoutSessionSavedAt: savedAt });
          // second line of defense: mirror the draft to the SERVER (debounced) —
          // survives storage eviction, reinstalls, and reconnect cycles
          clearTimeout(this.draftUploadT);
          this.draftUploadT = setTimeout(() => {
            const conn = getConnection();
            const s = this.state.workoutSession;
            if (!conn || !s) return;
            api.saveSessionDraft(conn, { workoutSession: s, editingSessionId: this.state.editingSessionId, capturedAt: this.sessionSavedAt || this.state.workoutSessionSavedAt || Date.now() })
              // the weekly volume bars count the live session now, so once the
              // draft has landed, pull the overview again — the bars move as he
              // ticks instead of only when he finishes (his ask, mid-workout)
              .then(() => api.trainOverview(conn))
              .then((r) => this.setState({ liveTrainOverview: r }))
              .catch(() => {});
          }, 1500);
        } else {
          localStorage.removeItem(ACTIVE_SESSION_KEY);
          // the session ended on purpose (finish/discard) — clear the server
          // draft too, saying WHICH: a finished workout is in the vault and
          // must not come back as "discarded — still recoverable"
          clearTimeout(this.draftUploadT);
          const conn = getConnection();
          const reason = this.sessionEndReason || 'discarded';
          this.sessionEndReason = null;
          if (conn) api.clearSessionDraft(conn, reason).catch(() => {});
        }
      } catch { /* storage full/blocked — in-memory still works */ }
    }
    if (prevState.quickPlan !== this.state.quickPlan) {
      try {
        if (this.state.quickPlan) localStorage.setItem(QUICK_PLAN_KEY, JSON.stringify({ quickPlan: this.state.quickPlan, savedAt: Date.now() }));
        else localStorage.removeItem(QUICK_PLAN_KEY);
      } catch { /* best-effort */ }
    }
  }
  // Apply a bundled /api/snapshot payload — the same per-slice handling the
  // individual fetch tasks perform, fed from ONE round-trip. Returns how many
  // slices applied (the connected/offline quorum works the same way).
  // A snapshot in flight can return state read BEFORE a write that has since
  // landed; applying it blindly reverted the fresh value — the "I logged it
  // and it didn't stay" glitch. A slice written locally after the request
  // began is skipped (it still counts as synced; our copy is the newer one).
  noteLocalWrite(key) {
    this.localWrites = { ...(this.localWrites || {}), [key]: Date.now() };
  }
  applySnapshot(slices, startedAt = 0) {
    let ok = 0;
    const apply = (key, fn) => {
      if (slices[key] === undefined) return;
      if (startedAt && (this.localWrites?.[key] || 0) > startedAt) { ok++; return; }
      try { fn(slices[key]); ok++; } catch { /* slice shape surprise — skip it */ }
    };
    apply('notes', (r) => {
      this.setState({ liveNotes: r.notes });
      if (r.notes[0] && !this.state.liveNoteDetails[this.state.openNoteId]) this.selectNote(r.notes[0].id, { quiet: true });
      this.refreshReviewToday();
    });
    apply('library', (r) => { this.setState({ liveLibrary: r.items }); this.refreshBookCovers(r.items); });
    apply('leader', (r) => this.setState({ liveLeader: r }));
    apply('leaderGrowth', (r) => this.setState({ liveLeaderGrowth: r }));
    apply('standby', (r) => this.setStandbyLive(r));
    apply('alerts', (r) => { this.setAlertsLive(r.alerts); this.firstLineLive = r.firstLine || null; });
    apply('practice', (r) => this.setPracticeLive(r));
    apply('journal', (r) => { this.setState({ liveJournalEntries: r.entries }); this.refreshNotionJournal(); });
    apply('healthInsight', (r) => this.setState({ liveHealthInsight: r }));
    apply('healthData', (r) => this.setState({ liveHealthDays: r.days.length ? r.days : null }));
    apply('streaks', (r) => this.setState({ liveStreaks: r }));
    apply('calendar', (r) => this.setState({ liveCalendar: r.events }));
    apply('recipes', (r) => {
      // an empty bank stays null (usingLiveRecipes keys off it) but is FLAGGED,
      // so the grid can say "none yet" instead of reading as not-loaded
      this.setState({ liveRecipes: r.recipes.length ? r.recipes : null, liveRecipesEmpty: !r.recipes.length, liveRecipeProfile: r.profile || null });
      this.refreshRecipePhotos(r.recipes);
    });
    apply('rotation', (r) => this.setState({ liveRotation: r }));
    apply('carryovers', (r) => this.setState({ liveCarryovers: r.carryovers }));
    apply('foodLog', (r) => this.setState({ liveFoodLog: r }));
    apply('nutritionMonth', (r) => this.setState({ liveNutritionMonth: r }));
    apply('nutritionWeek', (r) => this.setState({ liveNutritionWeek: r }));
    apply('trainOverview', (r) => this.setState({ liveTrainOverview: r }));
    apply('trainToday', (r) => this.setState({ liveTrainToday: r?.today || null }));
    apply('fuelCross', (r) => this.setState({ liveFuelCross: r }));
    apply('earned', (r) => this.setState({ liveEarned: r }));
    apply('foodDays', (r) => { if (Array.isArray(r?.days)) this.setState({ liveFoodDays: r.days }); });
    apply('fuelBreak', (r) => this.setState({ liveFuelBreak: r?.break || null }));
    apply('stash', (r) => this.setState({ liveStash: r.categories, liveStashFull: r }));
    apply('projects', (r) => this.setState({ liveProjects: r.projects || [] }));
    apply('beliefsHome', (r) => this.setState({ liveBeliefsHome: r }));
    apply('shoppingList', (r) => this.setState({ liveShoppingList: r }));
    apply('workoutExercises', (r) => this.setState({ liveWorkoutExercises: r.exercises, liveWorkoutMuscleGroups: r.muscleGroups, liveWorkoutTrackingTypes: r.trackingTypes }));
    apply('workoutRoutines', (r) => this.setState({ liveWorkoutRoutines: r.routines, liveWorkoutArchived: r.archived || [], liveWorkoutSchedule: r.schedule, liveWorkoutWeekdays: r.weekdays, liveWorkoutProgressions: r.progressions || {}, liveWorkoutReach: r.reach || {}, liveWorkoutReachRule: r.reachRule || null }));
    apply('workoutGoals', (r) => this.setState({ liveWorkoutGoals: r.goals, liveGoalBoard: r.board || null }));
    apply('graph', (r) => { this.setState({ liveGraph: r }); this.gNodes = null; });
    apply('repertoire', (r) => this.setState({ liveRepertoire: r }));
    apply('stuck', (r) => this.setState({ liveStuck: r }));
    apply('inbox', (r) => { const merged = this.inboxFromSync(r); this.setState({ liveInbox: merged }); this.narrateJobs(merged); this.landCaptureRecipes(merged); this.dropCaptureReceipts(merged); });
    apply('dispatch', (r) => this.setState({ liveDispatch: r }));
    apply('compost', (r) => this.setState({ liveCompost: r }));
    apply('commitments', (r) => this.setState({ liveCommitments: r }));
    apply('instruments', (r) => this.setState({ liveInstruments: r }));
    apply('todoist', (r) => this.setState({ liveTodoist: r }));
    apply('todos', (r) => this.setState({ liveTodos: r }));
    apply('guardian', (r) => this.setState({ liveGuardian: r }));
    apply('tts', (r) => this.setState({ liveTts: r }));
    apply('money', (r) => this.setState({ liveMoney: r }));
    apply('profile', (r) => this.setState({ liveProfile: r.profile }));
    apply('learning', (r) => this.setState({ liveLearning: r }));
    apply('dailyReview', (r) => this.setState({ liveDailyReview: r }));
    apply('ops', (r) => this.setState({ liveOps: r }));
    apply('modelPrefs', (r) => this.setState({ liveModelPrefs: r }));
    apply('opsStream', (r) => this.setState({ liveOpsStream: r }));
    apply('overnight', (r) => this.setState({ liveOvernight: r }));
    apply('skills', (r) => this.setState({ liveSkills: r.departments }));
    apply('pulse', (r) => this.setState({ livePulse: r.topics }));
    // the server's lists replace the slices wholesale; what is still waiting
    // in the Outbox goes back into them (outboxOverlay.js)
    this.applyQueuedRows();
    return ok;
  }
  // A write nudge arrived. If the server told us WHICH slices it touched
  // (lib/writeSlices.js) we can pull three instead of thirty — a todo
  // checkbox, or every set of a workout, no longer costs a whole snapshot.
  //
  // Two rules keep this honest:
  //   - An untagged nudge poisons the whole batch into a full sync. Unknown
  //     means unknown; we never narrow on a guess.
  //   - Coalesced events must ACCUMULATE, never drop. The old code discarded
  //     any nudge landing within 3s of the last refresh, which was harmless
  //     when every refresh was a full one — with targeted syncs, a dropped
  //     tag is a slice that silently never updates. So the burst is queued
  //     and flushed at the end of the window instead.
  queueStreamRefresh(payload) {
    if (!this.pendingSlices) this.pendingSlices = new Set();
    const tagged = Array.isArray(payload?.slices) && payload.slices.length > 0;
    if (tagged) for (const s of payload.slices) this.pendingSlices.add(s);
    else this.pendingFullSync = true;
    if (this.streamRefreshT) return; // a flush is already scheduled — it will pick this up
    // A single write usually emits TWO events: the route's own domain
    // broadcast and the generic one from the write chokepoint. Flushing on
    // the first would sync twice for one change (measured: two identical
    // ?only=todos requests), so always wait a beat and let siblings merge.
    // 150ms is below the threshold where a screen update reads as delayed.
    const wait = Math.max(150, 3000 - (Date.now() - (this.lastEventRefresh || 0)));
    this.streamRefreshT = setTimeout(() => {
      this.streamRefreshT = null;
      this.lastEventRefresh = Date.now();
      const full = this.pendingFullSync;
      const only = [...this.pendingSlices];
      this.pendingFullSync = false;
      this.pendingSlices.clear();
      if (full || !only.length) this.refreshLiveData('event');
      else this.refreshSlices(only, 'event');
    }, wait);
  }

  // Targeted sync: the same snapshot endpoint, narrowed. Any failure falls
  // back to the full pass, so the worst case is the behaviour we had before.
  async refreshSlices(only, trigger = 'action') {
    const conn = getConnection();
    if (!conn) return;
    if (this.refreshInFlight) return; // a full sync is already running and covers these
    // while he talks or waits for the answer it is owed, never lost; while
    // Nova speaks it runs (src/turnPhase.js)
    if (this.syncGate && !this.syncGate.allow('slices', only)) { this.turnNet?.sync('deferred'); return; }
    this.turnNet?.sync('slices');
    this.slicesInFlight = (this.slicesInFlight || 0) + 1;
    try {
      const startedAt = Date.now();
      const snapDone = this.snapLog?.begin(trigger, false);
      let slices;
      try { ({ slices } = await api.snapshot(conn, { only, place: this.whereNow().place })); } finally { snapDone?.(); }
      this.applySnapshot(slices, startedAt);
      this.setState({ connectionStatus: 'connected', lastSyncAt: new Date().toISOString() }, () => {
        // keep the offline cache current too, or a reload would show the
        // pre-write copy of a slice that did update on screen
        const cached = {};
        for (const key of CACHED_LIVE_KEYS) cached[key] = this.state[key];
        saveLiveCache(cached);
        // a write just landed (a meal, a set): the widgets show it now
        syncWidgets(conn, { force: true });
      });
    } catch {
      this.refreshLiveData('fallback');
    } finally {
      this.slicesInFlight = Math.max(0, (this.slicesInFlight || 1) - 1);
    }
  }

  async refreshLiveData(trigger = 'action') {
    const plain = getConnection();
    if (!plain) return;
    if (this.refreshInFlight) return this.refreshInFlight;
    // A SPOKEN TURN IS LIVE (src/turnPhase.js): the whole-app sync is owed
    // and runs as one call once the turn is over, never beside it
    if (this.syncGate && !this.syncGate.allow('bulk')) { this.turnNet?.sync('deferred'); return; }
    // ONE SIGNAL FOR THE WHOLE PASS (api.js readSignal): every read below
    // carries it, so his turn beginning calls off the snapshot, its retry or
    // the per-slice fallback, whichever is on the wire (abortBulkForTurn)
    const ctl = new AbortController();
    const conn = { ...plain, signal: ctl.signal };
    const tasks = [
      async () => { const r = await api.stash(conn); this.setState({ liveStash: r.categories, liveStashFull: r }); },
      async () => {
        const notesRes = await api.notes(conn);
        this.setState({ liveNotes: notesRes.notes });
        if (notesRes.notes[0] && !this.state.liveNoteDetails[this.state.openNoteId]) this.selectNote(notesRes.notes[0].id, { quiet: true });
      },
      async () => this.refreshReviewToday(),
      async () => { const r = await api.library(conn); this.setState({ liveLibrary: r.items }); this.refreshBookCovers(r.items); },
      async () => { const r = await api.mentors(conn); this.setState({ liveMentors: r.people || [] }); },
      async () => this.setState({ liveLeader: await api.leader(conn) }),
      async () => this.setPracticeLive(await api.practice(conn)),
      async () => {
        const { entries } = await api.journalEntries(conn, 30);
        this.setState({ liveJournalEntries: entries });
        this.refreshNotionJournal();
      },
      async () => this.setState({ liveHealthInsight: await api.healthInsight(conn) }),
      async () => {
        const healthRes = await api.healthData(conn, 7);
        this.setState({ liveHealthDays: healthRes.days.length ? healthRes.days : null });
      },
      async () => this.setState({ liveStreaks: await api.streaks(conn) }),
      async () => this.setState({ liveCalendar: (await api.calendarToday(conn)).events }),
      async () => {
        const recipesRes = await api.recipes(conn);
        this.setState({ liveRecipes: recipesRes.recipes.length ? recipesRes.recipes : null, liveRecipesEmpty: !recipesRes.recipes.length, liveRecipeProfile: recipesRes.profile || null });
        this.refreshRecipePhotos(recipesRes.recipes);
      },
      async () => this.setState({ liveRotation: await api.rotation(conn) }),
      async () => this.setState({ liveFoodLog: await api.foodLog(conn) }),
      async () => { const r = await api.foodDays(conn); if (Array.isArray(r?.days)) this.setState({ liveFoodDays: r.days }); },
      async () => this.setState({ liveFuelBreak: (await api.fuelBreak(conn))?.break || null }),
      async () => this.setState({ liveWrap: await api.wrapDay(conn) }),
      async () => this.setState({ liveRepertoire: await api.repertoireToday(conn) }),
      // carry-overs and make-up days ride the sync: the week strip and Today's
      // card read them, and until now nothing loaded them on arrival — the
      // marker existed server-side and the planner stayed blind to it
      async () => this.setState({ liveCarryovers: (await api.workoutCarryovers(conn)).carryovers }),
      async () => this.setState({ liveNutritionMonth: await api.nutritionMonth(conn) }),
      async () => this.setState({ liveNutritionWeek: await api.nutritionWeek(conn) }),
      async () => this.setState({ liveTrainOverview: await api.trainOverview(conn) }),
      async () => this.setState({ liveTrainProgram: await api.trainProgram(conn), programError: null }),
      async () => this.setState({ liveTrainToday: (await api.trainToday(conn))?.today || null }),
      async () => this.setState({ liveFuelCross: await api.fuelCross(conn) }),
      // the Monday check-in (mockup 136): Home's card the morning it runs
      async () => { await this.loadFuelCheckin({ force: true }); },
      async () => this.setState({ liveShoppingList: await api.shoppingList(conn) }),
      async () => {
        const exercisesRes = await api.workoutExercises(conn);
        this.setState({ liveWorkoutExercises: exercisesRes.exercises, liveWorkoutMuscleGroups: exercisesRes.muscleGroups, liveWorkoutTrackingTypes: exercisesRes.trackingTypes });
        const routinesRes = await api.workoutRoutines(conn);
        this.setState({ liveWorkoutRoutines: routinesRes.routines, liveWorkoutArchived: routinesRes.archived || [], liveWorkoutSchedule: routinesRes.schedule, liveWorkoutWeekdays: routinesRes.weekdays, liveWorkoutProgressions: routinesRes.progressions || {}, liveWorkoutReach: routinesRes.reach || {}, liveWorkoutReachRule: routinesRes.reachRule || null });
        api.workoutGoals(conn).then(({ goals, board }) => this.setState({ liveWorkoutGoals: goals, liveGoalBoard: board || null })).catch(() => {});
      },
      async () => {
        const graph = await api.graph(conn);
        this.setState({ liveGraph: graph });
        this.gNodes = null; // rebuilt from the fresh graph next time the galaxy renders
      },
      async () => { const r = this.inboxFromSync(await api.inbox(conn, { recent: 14 })); this.setState({ liveInbox: r }); this.narrateJobs(r); this.landCaptureRecipes(r); this.dropCaptureReceipts(r); },
      async () => this.setState({ liveDispatch: await api.dispatchStatus(conn) }),
      async () => this.setState({ liveCompost: await api.compost(conn) }),
      async () => this.setState({ liveCommitments: await api.commitments(conn) }),
      async () => this.setState({ liveInstruments: await api.instruments(conn) }),
      async () => this.setState({ liveTodoist: await api.todoistStatus(conn) }),
      async () => this.setState({ liveTodos: await api.todos(conn) }),
      async () => this.setState({ liveGuardian: await api.guardian(conn) }),
      async () => this.setState({ liveTts: await api.ttsStatus(conn) }),
      async () => this.setState({ liveMoney: await api.money(conn) }),
      async () => this.setState({ liveProfile: (await api.profile(conn)).profile }),
      async () => this.setState({ liveLearning: await api.learning(conn) }),
      async () => this.setState({ liveDailyReview: await api.dailyReview(conn) }),
    ];
    // THIS PASS'S GENERATION (src/syncPass.js). The watchdog below can free
    // the flag under a pass iOS froze mid-flight; when that pass wakes and
    // fails, a newer generation means it steps aside instead of running the
    // per-slice fallback beside the newer sync (18 Nov, the double refresh).
    const gen = (this.syncGen = (this.syncGen || 0) + 1);
    const isCurrent = () => this.syncGen === gen && !ctl.signal.aborted;
    // Watchdog: per-request timeouts (api.js) make a hung pass near-impossible,
    // but if one ever slips through, the flag self-clears so the NEXT sync can
    // run — one bad pass must never freeze the pipeline forever again.
    const watchdog = setTimeout(() => {
      if (this.refreshInFlight === inFlight) this.refreshInFlight = null;
    }, 120_000);
    const inFlight = (async () => {
      // ONE round-trip via /api/snapshot when the server supports it (the
      // ~25-requests-per-pass sync was latency + battery over Tailscale);
      // a failure is retried once, then falls back to the individual fetches.
      let okCount = 0;
      let total = tasks.length;
      // REACHABLE IS NOT THE SAME AS FULLY SYNCED. A snapshot that answered
      // 200 with half its slices missing (a cold server after a reload — each
      // slice has a 6s budget) used to read as "Backend unreachable" for up
      // to five minutes, which was a lie about a server that had just spoken.
      let reachable = false;
      // A FAILED SNAPSHOT (22 Nov 2026, src/syncPass.js): a sync a newer one
      // has overtaken steps aside silently; a current one pings, retries the
      // snapshot once on a good ping, and only then falls back. OFFLINE is
      // still only ever said after a failed ping.
      let startedAt = 0;
      const pass = await snapshotPass({
        isCurrent,
        snapshot: () => {
          startedAt = Date.now();
          this.turnNet?.sync('snapshot');
          const snapDone = this.snapLog?.begin(trigger, true);
          return api.snapshot(conn, { place: this.whereNow().place }).finally(() => snapDone?.());
        },
        ping: () => api.ping(conn).then(() => true),
        unreachable: macUnreachable,
      });
      if (pass.outcome === 'abandon') return;
      if (pass.outcome === 'offline') { this.setState({ connectionStatus: 'offline' }); return; }
      if (pass.outcome === 'ok') {
        const { slices } = pass.value;
        reachable = true;
        okCount = this.applySnapshot(slices, startedAt);
        // The snapshot no longer waits on a slow slice (a cold CalDAV
        // calendar was holding EVERY sync to ~5-10s) — a slice that missed
        // its server-side budget arrives absent. The calendar is the only
        // slice that realistically misses; fetch the straggler directly,
        // unbudgeted, so today's events land seconds behind the fast sync
        // instead of a whole sync-cycle later. Cached data covers the gap.
        // Practice is not a snapshot slice (yet): read it beside the sync
        if (slices.practice === undefined) this.refreshPractice();
        // the Leader's growth record is not a snapshot slice either
        if (slices.leaderGrowth === undefined) this.refreshLeaderGrowth();
        // nor the Monday check-in (mockup 136): read beside it, at most every 10 minutes
        this.loadFuelCheckin();
        if (slices.calendar === undefined) {
          api.calendarToday(conn, { timeoutMs: 30_000 })
            .then((r) => this.setState({ liveCalendar: r.events }))
            .catch(() => {}); // next sync tries again; the cached copy stands
        }
      } else {
        // no network at all said OFFLINE above, rather than letting the
        // fallback's self-swallowing fetches pass for a Mac that answered.
        // A STALLED SYNC IS NOT NO MAC (his report, 14 Oct evening: OFFLINE
        // over and over on mobile data with the Mac fine): only a failed
        // ping says OFFLINE, and here the Mac answered.
        this.turnNet?.sync('fallback');
        const results = await Promise.allSettled(tasks.map((t) => t()));
        this.refreshLeaderGrowth();
        // a newer sync started while these ran: its answer is the one that
        // counts, so this one sets no chip and asks for no degraded retry
        if (!isCurrent()) return;
        okCount = results.filter((r) => r.status === 'fulfilled').length;
        total = results.length;
        reachable = okCount > 0;
      }
      // Honest chip: LIVE requires most slices actually syncing. One lucky
      // fetch out of 24 used to keep the chip green while everything else
      // (calendar included) silently failed.
      if (okCount > total / 2) {
        const now = new Date().toISOString();
        this.setState({ connectionStatus: 'connected', lastSyncAt: now, syncDegraded: null }, () => {
          const slices = {};
          for (const key of CACHED_LIVE_KEYS) slices[key] = this.state[key];
          saveLiveCache(slices);
          syncWidgets(conn); // the Home Screen widgets redraw with what just landed
          this.drainOutbox(); // the backend is answering — flush queued writes
          this.warmBests();
          this.warmHistory();
          // the doorman meets him at whatever door he came in — the due
          // check (once a day / 3h gap) keeps this from re-greeting on the
          // routine syncs that also land here
          // FIRST OPEN OF THE DAY: the full morning brief takes precedence
          // over the doorman's hello — it IS the greeting, and a longer one.
          // Watch for a newer deploy than the bundle we are executing.
          // Started here because this is the point the app is genuinely live.
          if (!this.updateWatch) {
            this.updateWatch = watchForUpdate((deployed) => this.onNewerBuild(deployed));
          }
          // standing by: the brief waits for a sync after he is back
          if (!this.briefChecked && !this.standbyOn()) {
            this.briefChecked = true;
            this.maybeMorningBrief();
          }
          this.maybeGreet('arrive');
          // a session draft on the server must survive even a localStorage
          // wipe + an offline boot: re-check once per page load on the first
          // successful sync (the boot check fails silently at the gym)
          // a discard is undoable for 7 days — surface it on Train so an
          // accidental one (his, or a stray tap) is never terminal
          if (!this.discardedChecked) {
            this.discardedChecked = true;
            api.getDiscardedDraft(conn)
              .then(({ draft }) => { if (draft) this.setState({ discardedDraft: draft }); })
              .catch(() => { this.discardedChecked = false; });
          }
          if (!this.serverDraftChecked && !this.state.workoutSession) {
            this.serverDraftChecked = true;
            api.getSessionDraft(conn).then(({ draft }) => {
              if (this.state.draftCheckWaiting) this.setState({ draftCheckWaiting: false });
              if (!draft?.workoutSession || this.state.workoutSession) return;
              this.setState({
                workoutSession: draft.workoutSession,
                editingSessionId: draft.editingSessionId || null,
                workoutSessionSavedAt: draft.savedAt || null,
                ...(Date.now() - (draft.savedAt || 0) < SESSION_REOPEN_MS ? { workoutsView: 'session' } : {}),
              });
              this.toastMsg('Found your unfinished workout on the server — resume from Train or the nudge');
            }).catch(() => { this.serverDraftChecked = false; /* retry next sync */ });
          }
        });
      } else if (reachable) {
        // the backend spoke but most sections did not make it: say THAT, keep
        // the chip live, and come back for the rest in a few seconds rather
        // than waiting a whole sync cycle (bounded so a genuinely broken
        // server cannot hold a retry loop)
        const tries = (this.state.syncDegraded?.tries || 0) + 1;
        this.setState({ connectionStatus: 'connected', syncDegraded: { ok: okCount, total, tries } });
        if (tries <= 3) { clearTimeout(this.degradedT); this.degradedT = setTimeout(() => { if (getConnection()) this.refreshLiveData('retry'); }, 5000); }
      } else {
        this.setState({ connectionStatus: 'offline' });
      }
    })().finally(() => {
      clearTimeout(watchdog);
      if (this.refreshInFlight === inFlight) this.refreshInFlight = null;
      if (this.bulkAbort === ctl) this.bulkAbort = null;
    });
    this.refreshInFlight = inFlight;
    this.bulkAbort = ctl;
    return this.refreshInFlight;
  }
  // HIS TURN BEGAN WITH A WHOLE-APP SYNC ON THE WIRE (src/turnPhase.js): it
  // is called off, and owed. The generation moves on, so the called-off pass
  // steps aside without its fallback (src/syncPass.js), and the flag is freed
  // now, so the owed sync can start the moment the turn is over.
  abortBulkForTurn() {
    const ctl = this.bulkAbort;
    if (!ctl || !this.refreshInFlight) return false;
    this.bulkAbort = null;
    this.syncGen = (this.syncGen || 0) + 1;
    this.refreshInFlight = null;
    try { ctl.abort(); } catch { /* already done */ }
    this.syncGate?.owe('bulk');
    this.turnNet?.sync('aborted');
    return true;
  }
  // The phase changed (the tracker's onChange): listening calls off a bulk
  // sync on the wire; the gate runs what was owed when the phase lets it.
  // A turn starting (his mic, or a question from it out of idle) gets a
  // fresh instrument (src/turnNet.js); one ended by a mark is closed, while
  // one the 30 s fall-back idled stays open for its reply's receipt.
  onTurnPhase(next, prev, why) {
    if (next === 'listen' || (next === 'wait' && prev === 'idle')) this.startTurnNet();
    if (next === 'listen') this.abortBulkForTurn();
    if (next === 'idle' && why === 'mark') this.endTurnNet();
    this.syncGate?.onPhase(next);
  }
  startTurnNet() {
    this.endTurnNet();
    const net = createTurnNet({ ring: this.netRing || undefined });
    this.turnNet = net;
    if ((this.slicesInFlight || 0) > 0) net.sync('slices');   // already on the wire as the turn began
    // the watchdog: a 100 ms timer firing late is the main thread busy
    const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
    net.tick(perfNow(), hidden());
    this.turnNetIv = setInterval(() => net.tick(perfNow(), hidden()), STALL_TICK_MS);
    this.turnNetCap = setTimeout(() => { if (this.turnNet === net) this.endTurnNet(); }, 10 * 60_000);
  }
  endTurnNet() {
    clearInterval(this.turnNetIv);
    clearTimeout(this.turnNetCap);
    this.turnNetIv = null;
    this.turnNet = null;
  }
  // the snapshots that STARTED from the ask leaving until its first sound (or
  // until now, when nothing was heard): count, whole ones, slowest, and each
  // one's trigger and time (src/snapshotLog.js)
  turnSnapshotFields(turn) {
    if (!turn?.askAt) return {};
    try { return snapshotFields(this.snapLog, turn.askAt, turn.firstAudioAt || Date.now()); } catch { return {}; }
  }
  // the receipt's numbers for this ask's turn, read once; the watchdog stops
  turnNetFields(turn) {
    const net = turn?.net;
    if (!net) return {};
    let f = {};
    try { f = net.fields(); } catch { f = {}; }
    if (this.turnNet === net) this.endTurnNet();
    return f;
  }
  // THE TURN'S OWN MARKS, made by the ask that came from his microphone
  // (askNova stamps turn.phase). The reply's sounds keep it at 'speak'; a
  // reply that began after the 30 s fall-back reclaims an idle phase; its end
  // makes the phase idle only while this turn still owns it, so a reply
  // finishing late never ends a turn he started over it.
  turnSpeaking(turn) {
    const t = this.turnPhase;
    if (!t || !turn?.phase) return;
    const next = t.markIf(turn.phase, 'speak') || (t.phase() === 'idle' ? t.mark('speak') : null);
    if (next) turn.phase = next;
  }
  turnDone(turn) {
    if (!this.turnPhase || !turn?.phase) return;
    this.turnPhase.markIf(turn.phase, 'idle');
    turn.phase = null;
  }
  refreshWorkoutRoutines() {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    this.loadCarryovers();
    return api.workoutRoutines(conn).then((r) => {
      this.setState({ liveWorkoutRoutines: r.routines, liveWorkoutArchived: r.archived || [], liveWorkoutSchedule: r.schedule, liveWorkoutWeekdays: r.weekdays, liveWorkoutProgressions: r.progressions || {}, liveWorkoutReach: r.reach || {}, liveWorkoutReachRule: r.reachRule || null });
    }).catch(() => {});
  }
  // ROTATION v2 (7 Sep 2026): a slot holds OPTIONS. The recipe card's slot
  // chip toggles membership; the rotation card flicks focus and ticks each
  // option on its own; extra meals are slots he adds; the fridge count rides
  // the tick. Every write lands the resolved rotation back into state.
  applyRotation(promise, failLabel) {
    return promise.then((rotation) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
      return rotation;
    }).catch((e) => this.toastMsg(`${failLabel}: ${e.message}`));
  }
  toggleRotationSlot(slot, recipeId) {
    const conn = getConnection();
    if (!conn) return;
    const on = !(this.state.liveRotation?.options?.[slot] || []).some((d) => d.id === recipeId);
    // a recipe whose macros are not set yet can't join the plan (the server
    // refuses too — rotation.js requireCountable); say it before the round trip
    const recipe = on ? (this.state.liveRecipes || []).find((r) => r.id === recipeId) : null;
    if (recipe && !recipe.macros) { haptic('warn'); this.toastMsg('Add its macros first — the plan can’t count it without them'); return; }
    haptic('tick');
    this.applyRotation(api.setRotationOption(conn, slot, recipeId, on), 'Rotation update failed');
  }
  setRotationFocus(slot, recipeId) {
    const conn = getConnection();
    if (!conn) return;
    haptic('tick');
    this.applyRotation(api.setRotationFocus(conn, slot, recipeId), 'Could not switch the meal');
  }
  // cycle the focused option by ±1 — the swipe / the arrows on the card
  cycleRotationFocus(slot, dir = 1) {
    const opts = this.state.liveRotation?.options?.[slot] || [];
    if (opts.length < 2) return;
    const i = Math.max(0, opts.findIndex((d) => d.focus));
    const next = opts[(i + dir + opts.length) % opts.length];
    this.setRotationFocus(slot, next.id);
  }
  // a tick on a meal whose last tick still waits on the phone goes behind
  // it, so an un-tick can never reach the Mac before the tick it undoes
  tickWaiting(slot, recipeId) {
    return this.state.outbox.some((i) => i.status === 'queued' && i.kind === 'rotationEaten' && i.payload?.slot === slot && i.payload?.recipeId === recipeId);
  }
  toggleOptionEaten(slot, recipeId, eaten) {
    const conn = getConnection();
    if (!conn) return;
    haptic(eaten ? 'commit' : 'tick');
    // optimistic, like the slot tick: he is standing in a kitchen
    const rot = this.state.liveRotation;
    if (rot?.options?.[slot]) {
      const options = rot.options[slot].map((d) => (d.id === recipeId ? { ...d, eaten, consumed: eaten } : d));
      const focused = options.find((d) => d.focus) || options[0] || null;
      this.setState({ liveRotation: { ...rot, options: { ...rot.options, [slot]: options }, slots: { ...rot.slots, [slot]: focused ? { ...focused, options, optionCount: options.length, eatenCount: options.filter((d) => d.eaten).length } : null } } });
    }
    if (this.tickWaiting(slot, recipeId)) {
      const dish = (rot?.options?.[slot] || []).find((d) => d.id === recipeId);
      this.enqueueOutbox('rotationEaten', `${eaten ? 'Ate' : 'Un-ate'} ${slot}`, { slot, recipeId, eaten, date: localDay(), name: dish?.name || null, macros: dish?.macros || null }, null, { quiet: true, drain: true });
      return Promise.resolve('queued');
    }
    // returns whether the write landed, so a caller (tickRotation) can
    // follow it with the log and the receipt
    return api.setRotationEaten(conn, slot, recipeId, eaten).then((rotation) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
      return true;
    }).catch((e) => {
      if (this.keptOnPhone(e, 'foodHeldError')) {
        // the day it was ticked rides along, so a tick held past midnight
        // still lands on the day he ate it; name and macros draw it meanwhile
        const dish = (rot?.options?.[slot] || []).find((d) => d.id === recipeId);
        this.noteLocalWrite('rotation');
        this.enqueueOutbox('rotationEaten', `${eaten ? 'Ate' : 'Un-ate'} ${slot}`, { slot, recipeId, eaten, date: localDay(), name: dish?.name || null, macros: dish?.macros || null }, null, { quiet: true });
        this.heldToast(dish?.name || slot, e);
        return 'queued';
      }
      this.toastMsg('Could not update: ' + plainCause(e));
      return false;
    });
  }
  // ---------- WHICH DAY A FUEL WRITE LANDS ON (3 Oct 2026) ----------
  // His report: back on yesterday to log the lasagne he ate then, he ticked
  // it from the rotation and it went onto TODAY. Every add below asks this
  // one method for its day: the day the log is showing, or undefined (today).
  logDate() {
    return viewedLogDate(this.state);
  }
  // A ROTATION TICK FROM FUEL, routed by the day in view. Today: the
  // rotation's own tick (toggleOptionEaten), then the log re-read so the row
  // and the plate agree. A past day: the server writes that day's log and
  // leaves today's ticks alone (server/lib/rotationRetro.js). Either way it
  // leaves a receipt with its Undo, and the Undo is the opposite tick on the
  // SAME day, whatever day is in view by then.
  tickRotation(slot, recipeId, eaten, { date = this.logDate(), receipt = true } = {}) {
    const conn = getConnection();
    if (!conn || !slot || !recipeId) return;
    const st = this.state;
    const dish = (st.liveRotation?.options?.[slot] || []).find((d) => d.id === recipeId)
      || (st.liveRecipes || []).find((r) => r.id === recipeId) || null;
    const name = dish?.name || 'That meal';
    const macros = dish?.macros || null;
    const leave = () => { if (receipt) this.setRotationReceipt({ kind: eaten ? 'tick' : 'untick', slot, recipeId, name, macros, date, portionsLeft: dish?.portionsLeft ?? null }); };
    // the log row moves in the same frame as the tick (a pending row; the
    // server's whole day replaces it), and comes back if the write fails
    const viewing = date ? (st.foodLogDate === date ? st.liveFoodLogView : null) : st.liveFoodLog;
    const isRow = (e) => e.source === 'rotation' && e.slot === slot && (e.recipeId === recipeId || !e.recipeId);
    const optimistic = viewing?.entries ? {
      ...viewing,
      entries: eaten
        ? [...viewing.entries.filter((e) => !isRow(e)), { id: `pending-rot-${Date.now()}`, name, macros: macros || { p: 0, c: 0, f: 0, kcal: 0 }, source: 'rotation', slot, recipeId, pending: true }]
        : viewing.entries.filter((e) => !isRow(e)),
    } : null;
    const put = (day) => (date ? this.setState((s) => (s.foodLogDate === date ? { liveFoodLogView: day } : null)) : this.setState({ liveFoodLog: day }));
    if (optimistic) put(optimistic);
    if (!date) {
      return this.toggleOptionEaten(slot, recipeId, eaten).then((ok) => {
        if (!ok) { if (viewing) put(viewing); return; }
        leave();
        if (ok === 'queued') return;
        this.noteLocalWrite('foodLog');
        api.foodLog(conn).then((day) => this.setState({ liveFoodLog: day })).catch(() => {});
      });
    }
    haptic(eaten ? 'commit' : 'tick');
    if (this.tickWaiting(slot, recipeId)) {
      this.enqueueOutbox('rotationEaten', `${eaten ? 'Ate' : 'Un-ate'} ${slot} on ${date}`, { slot, recipeId, eaten, date, name, macros }, null, { quiet: true, drain: true });
      leave();
      return Promise.resolve();
    }
    return api.setRotationEaten(conn, slot, recipeId, eaten, date).then((out) => {
      this.noteLocalWrite('rotation');
      this.noteLocalWrite('foodLog');
      if (out?.rotation) this.setState({ liveRotation: out.rotation });
      if (out?.day) put(out.day);
      leave();
    }).catch((e) => {
      if (this.keptOnPhone(e, 'foodHeldError')) {
        this.noteLocalWrite('foodLog');
        this.enqueueOutbox('rotationEaten', `${eaten ? 'Ate' : 'Un-ate'} ${slot} on ${date}`, { slot, recipeId, eaten, date, name, macros }, null, { quiet: true });
        this.heldToast(name, e);
        leave();
        return;
      }
      if (viewing) put(viewing);
      this.toastFail('Could not update: ' + plainCause(e));
    });
  }
  setRotationReceipt(r) {
    const rec = { ...r, at: Date.now() };
    this.setState({ rotationReceipt: rec });
    clearTimeout(this.rotationReceiptT);
    this.rotationReceiptT = setTimeout(() => this.setState((s) => (s.rotationReceipt === rec ? { rotationReceipt: null } : null)), 30000);
    // the first log after a gap already has its receipt under the plate,
    // with the Undo (mockup 143 frame 7): one log, one Undo, no island too
    const back = this.state.foodBackReceipt;
    if (r.kind === 'tick' && back?.first && Date.now() - back.at < 30000) return;
    const word = dayWord(r.date);
    const title = r.kind === 'tick' ? loggedLine(r.name, r.date) : `Took ${r.name} off ${word || 'today'}`;
    tickReceipt({ key: `rot:${r.slot}:${r.recipeId}:${r.date || ''}`, label: r.name, done: r.kind === 'tick', title,
      undo: () => this.undoRotationReceipt(rec) });
  }
  undoRotationReceipt(rec = this.state.rotationReceipt) {
    if (!rec) return;
    if (this.state.rotationReceipt === rec) { clearTimeout(this.rotationReceiptT); this.setState({ rotationReceipt: null }); }
    this.tickRotation(rec.slot, rec.recipeId, rec.kind !== 'tick', { date: rec.date, receipt: false });
  }
  // EVERY LOG ROW COMES OFF (3 Oct 2026: the lasagne he could not delete).
  // A rotation row un-ticks its slot for that day, so the plate and the
  // rotation agree; any other row is the plain delete and its Undo. A
  // rotation dish that has since left today's slot cannot be un-ticked
  // there, so today it is deleted plainly instead.
  removeFoodLogRow(entry) {
    // a meal still waiting in the Outbox comes off by leaving the Outbox
    if (isQueuedId(entry?.id)) { this.discardOutboxItem(queuedItemId(entry.id)); return; }
    const plan = removalFor(entry);
    const date = this.logDate();
    if (plan.kind === 'untick' && (date || (this.state.liveRotation?.options?.[plan.slot] || []).some((d) => d.id === plan.recipeId))) {
      this.tickRotation(plan.slot, plan.recipeId, false, { date });
      return;
    }
    this.deleteFoodLogEntry(entry.id);
  }
  // THE RECEIPT FOR AN ADD: it names the day whenever that is not today
  // ("Logged Lasagne to yesterday") and carries its own Undo. addEntry
  // appends under the server's write lock, so the day's last entry is the
  // one this add made.
  loggedReceipt(name, day, date) {
    const added = day?.entries?.at(-1);
    const mine = added && added.name === name ? added : null;
    const title = loggedLine(name, date);
    if (mine) {
      const rec = { entry: mine, date: day.date || date, title, at: Date.now() };
      this.setState({ foodLoggedReceipt: rec });
      clearTimeout(this.foodLoggedT);
      this.foodLoggedT = setTimeout(() => this.setState((s) => (s.foodLoggedReceipt === rec ? { foodLoggedReceipt: null } : null)), 30000);
    }
    this.toastMsg({
      id: mine ? `food-logged:${mine.id}` : undefined, tone: 'done', duration: 6000, title: `${title} ✓`,
      ...(mine ? { action: { label: 'Undo', run: () => this.undoLoggedReceipt(mine, day.date || date) } } : {}),
    });
  }
  undoLoggedReceipt(entry, date) {
    if (this.state.foodLoggedReceipt?.entry?.id === entry?.id) { clearTimeout(this.foodLoggedT); this.setState({ foodLoggedReceipt: null }); }
    this.undoRelogFoodItem(entry, date);
  }
  addRotationSlot(label) {
    const conn = getConnection();
    if (!conn) return;
    haptic('commit');
    this.applyRotation(api.addRotationSlot(conn, label || ''), 'Could not add a meal');
  }
  removeRotationSlot(key) {
    const conn = getConnection();
    if (!conn) return;
    this.applyRotation(api.removeRotationSlot(conn, key), 'Could not remove that meal');
  }
  renameRotationSlot(key, label) {
    const conn = getConnection();
    if (!conn || !label) return;
    this.applyRotation(api.renameRotationSlot(conn, key, label), 'Could not rename that meal');
  }
  // the fridge: an absolute count (null = stop counting) or a delta
  setPortions(recipeId, count, name) {
    const conn = getConnection();
    if (!conn) return;
    haptic('commit');
    api.setPortions(conn, recipeId, count, name).then(({ rotation }) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
    }).catch((e) => this.toastMsg('Could not set portions: ' + e.message));
  }
  adjustPortions(recipeId, delta, name) {
    const conn = getConnection();
    if (!conn || !delta) return;
    haptic('tick');
    api.adjustPortions(conn, recipeId, delta, name).then(({ rotation }) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
    }).catch((e) => this.toastMsg('Could not adjust portions: ' + e.message));
  }
  toggleSlotConsumed(slot, consumed) {
    const conn = getConnection();
    if (!conn) return;
    haptic('tick');
    // Optimistic + queued: ticking a meal off is what he does standing in a
    // kitchen with the Mac asleep at home. The tick lands immediately, the
    // write rides the Outbox, and the protein gauge stays honest meanwhile.
    const optimistic = this.state.liveRotation && this.state.liveRotation.slots?.[slot]
      ? { ...this.state.liveRotation, slots: { ...this.state.liveRotation.slots, [slot]: { ...this.state.liveRotation.slots[slot], consumed } } }
      : null;
    api.setRotationConsumed(conn, slot, consumed).then((rotation) => {
      this.noteLocalWrite('rotation');
      this.setState({ liveRotation: rotation });
      this.refreshWrap(); // ticking a meal changes what is left to close the floor
    }).catch((e) => {
      if (isOfflineError(e)) {
        this.noteLocalWrite('rotation');
        if (optimistic) this.setState({ liveRotation: optimistic });
        this.enqueueOutbox('rotationConsumed', `${consumed ? 'Ate' : 'Un-ate'} ${slot}`, { slot, consumed });
        return;
      }
      this.toastMsg('Could not update: ' + e.message);
    });
  }
  setFoodLogField(field, e) {
    // Typing over a macro makes the scan's lines a lie — they no longer add
    // up to what he is about to log. Same rule the server applies on edit.
    const val = typeof e === 'string' ? e : e.target.value;
    const drops = field !== 'foodLogName' && this.state.foodLogItems;
    const ex = this.state.foodLogExtra;
    const keepIdentity = field !== 'foodLogName' && ex ? { foodLogExtra: { words: ex.words, barcode: ex.barcode, fdcId: ex.fdcId } } : {};
    this.setState({ [field]: val, ...keepIdentity, ...(drops ? { foodLogItems: null } : {}), ...(field !== 'foodLogName' ? { foodEstimateLines: null } : {}) });
    if (drops) this.toastMsg('Your number now — the itemised lines were dropped');
  }
  // Retro tracking: flip the food log to a past day. The list, adds, and
  // removes all address THAT day; today's gauges keep reading liveFoodLog.
  setFoodLogDate(date) {
    const conn = getConnection();
    this.setState({ foodLogDate: date, liveFoodLogView: null, foodLogError: null });
    if (!conn || !date) return;
    api.foodLog(conn, date)
      .then((day) => this.setState((s) => (s.foodLogDate === date ? { liveFoodLogView: day } : null)))
      .catch((e) => this.toastMsg(e.message));
  }
  // one place decides which state slice a food-log day belongs in
  applyFoodLogDay(day) {
    if (this.state.foodLogDate && day.date === this.state.foodLogDate) this.setState({ liveFoodLogView: day });
    else if (!this.state.foodLogDate) this.setState({ liveFoodLog: day });
    // every logged meal changes the wrap — a stale one would name a gap he
    // has already closed, which is exactly the kind of fiction Nova refuses
    this.refreshWrap();
  }
  refreshWrap() {
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'offline') return;
    api.wrapDay(conn).then((w) => this.setState({ liveWrap: w })).catch(() => {});
  }
  // "wrap the day" — spoken, and put on the glass as the same three numbers
  tryWrapVoice(q) {
    if (!WRAP_RE.test(q)) return false;
    const conn = getConnection();
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    if (!conn || this.state.connectionStatus === 'offline') {
      this.sayLine('I need the Mac to wrap the day — the numbers live in your vault.');
      return true;
    }
    api.wrapDay(conn).then((w) => {
      this.setState({ liveWrap: w });
      this.putCard(wrapStageCard(w));
      this.sayLine(w.line);
    }).catch((e) => this.sayLine(`I could not wrap the day: ${e?.message || e}`));
    return true;
  }
  speakWrap() {
    const w = this.state.liveWrap;
    if (!w?.line) return;
    this.navigate('voice');
    this.putCard(wrapStageCard(w));
    this.sayLine(w.line);
  }
  // THE REPERTOIRE — he marks today's technique tried or passed. Optimistic,
  // because the tap must feel instant on a card he is meant to use daily; the
  // server's reply carries the corrected tally and streak and wins.
  // ANSWERING THE SITUATION. The question goes into the Leader chat as his
  // opening line, because that conversation ALREADY knows how to turn what he
  // says into struggles/working/resolved (the REFLECT directive). A second
  // bespoke answer path would be a second thing to keep in step with it.
  // HIS ANSWER, TAKEN IN PLACE. His report, 16 Sep: there was no easy way to
  // reply to what the Leader asked — the only route was opening a chat and
  // steering it, when all he wanted was to say the one thing. Typed or spoken,
  // it goes straight to the record.
  submitSituationAnswer() {
    const conn = getConnection();
    const text = (this.state.situationAnswer || '').trim();
    if (!conn || !text || this.state.situationAnswerBusy) return;
    haptic('tick');
    this.setState({ situationAnswerBusy: true, situationAnswerSaid: null });
    api.leaderAnswer(conn, text).then((r) => {
      const n = (r.added?.struggles?.length || 0) + (r.added?.working?.length || 0) + (r.added?.resolved?.length || 0);
      if (n) haptic('commit');
      this.setState((s) => ({
        situationAnswerBusy: false, situationAnswer: '', situationAnswerSaid: r.acknowledged || 'Noted.',
        // the Leader page (Blend 1) holds the Leader's line back in its card,
        // then keeps the receipt as a row with Undo
        leaderAnswered: { at: Date.now(), ack: r.acknowledged || 'Noted.', added: r.added || null, receiptId: r.receiptId || null },
        leaderReceipts: r.receiptId && (r.added?.resolved?.length || r.added?.working?.length)
          ? [{ key: r.receiptId, receiptId: r.receiptId, kind: 'answer', at: Date.now(), resolved: r.added.resolved || [], working: r.added.working || [] }, ...s.leaderReceipts]
          : s.leaderReceipts,
      }));
      // the card reads the record, so it has to re-read it
      api.leader(conn).then((L) => this.setState({ liveLeader: L })).catch(() => {});
    }).catch((e) => {
      this.setState({ situationAnswerBusy: false });
      // A TIMEOUT HERE IS NOT A FAILURE, AND SAYING SO WAS THE BUG.
      // The server does not stop working when the socket closes, so an
      // aborted answer is very often already on the record. Telling him it
      // failed is what made him send it again — and the second pass resolved
      // a struggle the first had just written. So: say what is actually
      // true, keep his words in the box, and re-read the record.
      const aborted = /abort|timeout|timed out|network/i.test(e.message || '');
      if (aborted) {
        this.toastFail('That is taking longer than usual. Nova may still be recording it — do not send it twice; the Leader will show it.');
        const c = getConnection();
        if (c) setTimeout(() => api.leader(c).then((L) => this.setState({ liveLeader: L })).catch(() => {}), 20_000);
      } else {
        this.toastFail('Could not record that: ' + e.message);
      }
    });
  }
  answerSituation() {
    const sit = this.state.liveLeader?.situation;
    this.navigate('leader');
    if (sit?.question) {
      this.setState({ leaderInput: '' }, () => {
        this.setState((st) => ({
          leaderChat: [...st.leaderChat, { at: Date.now(), who: 'system', text: `Nova asked: ${sit.question}` }],
        }));
      });
    }
  }
  // OPEN THE WHOLE THING. The catalogue and the research are one fetch, made
  // when he asks for it rather than on every sync — it carries the full report
  // bodies and nothing on Home needs them.
  openRepertoireBook() {
    // the card morphs into the book rather than the book cutting over it
    this.withTransition(() => this.setState({ repertoireBookOpen: true }));
    const conn = getConnection();
    if (!conn) return;
    api.repertoire(conn).then((r) => this.setState({ liveRepertoireAll: r })).catch(() => {});
  }
  // THE REVEAL (25 Sep, from the Hormozi reel). His tap is the gesture iOS
  // needs before it will play the ticks, so the sound is armed HERE, before
  // the reel mounts a render later (sfx.js). Nova mid-sentence keeps it quiet.
  revealTechnique() {
    const r = this.state.liveRepertoire;
    if (!r?.technique || !r.date || this.state.techniqueSpin) return;
    primeSfx({ busy: !!(this.ttsPlaying || this.state.voiceSpeaking) });
    this.setState({ techniqueSpin: r.date });
  }
  // The reel has landed and held: remember the day on this device, and open
  // the card around the name (same view-transition name, so it morphs).
  finishTechniqueReveal() {
    const on = this.state.techniqueSpin || this.state.liveRepertoire?.date || null;
    try { if (on) localStorage.setItem('novaos.reveal.technique', on); } catch { /* private mode */ }
    this.withTransition(() => this.setState({ techniqueSpin: null, techniqueRevealedOn: on }));
  }
  // outcome null takes the day's mark back (the receipt's Undo of a first
  // mark; server/lib/repertoire.js logPractice clears the day and its line)
  markPractice(outcome, note = '', { receipt = true } = {}) {
    const conn = getConnection();
    const cur = this.state.liveRepertoire;
    if (!cur?.technique) return;
    const was = cur.outcome || null;
    if (was === outcome && !note) return;
    const name = cur.technique.name || 'today’s technique';
    // a pass takes a result with it (only what he tried can have landed)
    this.setState({ liveRepertoire: { ...cur, outcome, ...(outcome !== 'tried' ? { result: null } : {}) } });
    const leave = () => {
      if (!receipt || !outcome) return;
      tickReceipt({ key: `practice:${cur.date || ''}`, label: name, done: true, title: outcome === 'tried' ? `Practised ${name}` : `Passed on ${name} today`, undo: () => this.markPractice(was, '', { receipt: false }) });
    };
    if (!conn) { leave(); return; }
    api.repertoirePractice(conn, outcome, note)
      .then((r) => { this.setState((st) => ({ liveRepertoire: { ...st.liveRepertoire, outcome: r.outcome, result: r.result ?? null, tried: r.tried, streak: r.streak } })); leave(); })
      .catch((e) => {
        // it flipped under his thumb and is flipping back — say so, and buzz.
        // A silent revert is the worst version of an optimistic write.
        this.setState((st) => ({ liveRepertoire: { ...st.liveRepertoire, outcome: cur.outcome, result: cur.result ?? null } }));
        this.toastFail('Could not mark that: ' + e.message);
      });
  }
  // DID IT LAND? — Wrap the day's answer for today's technique (25 Sep, the
  // report-back half of the Hormozi reel's loop). A result means he tried it,
  // so it goes as 'tried' + result in ONE write, with his line about what
  // happened. "It landed" plays the house tick (pill → spinner → the tick
  // draws) before the row becomes its receipt; "didn't land" is immediate;
  // null is "didn't try it", a pass. Reversible in place: Change reopens it
  // and answering again corrects the tally (server/lib/repertoire.js).
  // WAS THAT YOUR WHOLE NIGHT? (3 Nov 2026; src/sleepCheckCard.js). The
  // answer files on the Inbox rails; the card shows its receipt with Undo,
  // holds it, then settles out. `sleepCheck` is this device's card state:
  // { phase, draft, tick, answered, recordId, leaving, dismissedOn }.
  answerSleepCheck(verdict, date, draft = null) {
    const conn = getConnection();
    const sc = this.state.sleepCheck || {};
    if (!conn || !date || (sc.tick && sc.tick !== 'idle')) return;
    const minutes = verdict === 'corrected' ? draft : null;
    this.setState({ sleepCheck: { ...sc, date, tick: 'working', pick: verdict } });
    api.sleepCheck(conn, date, verdict, minutes)
      .then((r) => {
        this.setState((st) => ({
          liveHealthDays: r.days?.length ? r.days : st.liveHealthDays,
          sleepCheck: { ...st.sleepCheck, tick: 'done', answered: { date, verdict, minutes }, recordId: r.recordId || null },
        }));
        // the after-state is held long enough to read and to take back, then
        // the card settles out (the .nv-sleepq-leave spring) and is gone
        clearTimeout(this._sleepCheckTimer);
        this._sleepCheckTimer = setTimeout(() => {
          this.setState((st) => ({ sleepCheck: { ...st.sleepCheck, leaving: true } }));
          this._sleepCheckTimer = setTimeout(() => this.setState({ sleepCheck: { date, gone: true } }), 520);
        }, 4200);
      })
      .catch((e) => {
        this.setState((st) => ({ sleepCheck: { ...st.sleepCheck, tick: 'idle', pick: null } }));
        this.toastFail('Could not save that: ' + e.message);
      });
  }
  undoSleepCheck() {
    const conn = getConnection();
    const sc = this.state.sleepCheck || {};
    if (!conn || !sc.recordId) return;
    clearTimeout(this._sleepCheckTimer);
    api.inboxUndo(conn, sc.recordId)
      .then(() => api.healthData(conn))
      .then((r) => this.setState({ liveHealthDays: r.days.length ? r.days : null, sleepCheck: { date: sc.date, phase: 'asking', draft: sc.draft } }))
      .catch((e) => this.toastFail('Could not undo that: ' + e.message));
  }
  dismissSleepCheck(date) {
    const conn = getConnection();
    if (!date) return;
    this.setState({ sleepCheck: { date, dismissedOn: date, gone: true } });
    if (conn) api.sleepCheckDismiss(conn, date).catch(() => { /* this device already put it away */ });
  }
  answerTechnique(result) {
    const conn = getConnection();
    const cur = this.state.liveRepertoire;
    if (!conn || !cur?.technique || this.state.techniqueTick !== 'idle') return;
    const note = (this.state.techniqueNoteDraft || '').trim();
    if (!result) {
      this.setState({ techniqueReopen: null, techniqueNoteDraft: '', techniqueAnsweredOn: cur.date || null });
      // an answer to Wrap the day's question, not a one-tap tick: its row
      // is its receipt, and Change reopens it
      this.markPractice('skipped', note, { receipt: false });
      return;
    }
    const landed = result === 'landed';
    this.setState(landed
      ? { techniqueTick: 'working' }
      : { liveRepertoire: { ...cur, outcome: 'tried', result, note: note || null }, techniqueReopen: null, techniqueNoteDraft: '', techniqueAnsweredOn: cur.date || null });
    api.repertoirePractice(conn, 'tried', note, result)
      .then((r) => {
        this.setState((st) => ({
          liveRepertoire: { ...st.liveRepertoire, outcome: r.outcome, result: r.result ?? result, note: note || null, tried: r.tried, landed: r.landed, streak: r.streak },
          ...(landed ? { techniqueTick: 'done', techniqueAnsweredOn: cur.date || null } : {}),
        }));
        // the tick has drawn; the row becomes its receipt
        if (landed) setTimeout(() => this.setState({ techniqueTick: 'idle', techniqueReopen: null, techniqueNoteDraft: '' }), 950);
      })
      .catch((e) => {
        this.setState((st) => ({ techniqueTick: 'idle', liveRepertoire: { ...st.liveRepertoire, outcome: cur.outcome, result: cur.result ?? null, note: cur.note ?? null } }));
        this.toastFail('Could not log that: ' + e.message);
      });
  }
  dismissWrap(date) {
    // the day is passed in when the card is the technique-only one (there may
    // be no wrap facts at all that evening)
    const on = date || this.state.liveWrap?.facts?.date || this.state.liveRepertoire?.date || new Date().toISOString().slice(0, 10);
    try { localStorage.setItem('novaos.wrap.dismissed', on); } catch { /* private mode */ }
    this.setState({ wrapDismissedOn: on });
  }
  submitFoodLog() {
    const conn = getConnection();
    const name = this.state.foodLogName.trim();
    const macros = { p: Number(this.state.foodLogP) || 0, c: Number(this.state.foodLogC) || 0, f: Number(this.state.foodLogF) || 0, kcal: Number(this.state.foodLogKcal) || kcalFromMacros(this.state.foodLogP, this.state.foodLogC, this.state.foodLogF) };
    const date = this.logDate();
    if (!conn || !name) return Promise.resolve('skipped');
    const source = this.state.foodLogFillSource || 'manual';
    // the plate's lines, when a scan or a description produced them
    const items = this.state.foodLogItems || undefined;
    const extra = this.state.foodLogExtra || {};
    // OPTIMISTIC: the entry appears (and the macro gauges move) in the same
    // frame, and the form clears so the next thing can be typed immediately.
    // Duplication is impossible by construction — the server's reply carries
    // the WHOLE day and applyFoodLogDay replaces it wholesale, so the temp
    // row is superseded rather than merged. A failure removes it again and
    // puts his numbers back in the form so nothing typed is lost.
    const previousDay = this.state.foodLogDate ? this.state.liveFoodLogView : this.state.liveFoodLog;
    const previousForm = {
      foodLogName: this.state.foodLogName, foodLogP: this.state.foodLogP, foodLogC: this.state.foodLogC,
      foodLogF: this.state.foodLogF, foodLogKcal: this.state.foodLogKcal, foodLogFillSource: this.state.foodLogFillSource, foodLogExtra: this.state.foodLogExtra,
    };
    const clearForm = {
      foodLogBusy: false, foodLogName: '', foodLogP: '', foodLogC: '', foodLogF: '', foodLogKcal: '', foodLogFillSource: null, foodLogItems: null, foodLogExtra: null,
      foodScanQuestion: null, foodScanQAPhotos: [], foodScanQANote: '', foodScanAnswer: '',
      foodEstimateLines: null, foodRefineThread: [], foodRefineInput: '',
    };
    if (previousDay?.entries) {
      haptic('commit');
      this.noteLocalWrite('foodLog');
      this.applyFoodLogDay({ ...previousDay, entries: [...previousDay.entries, { id: `pending-${Date.now()}`, name, macros, source, pending: true }] });
    }
    this.setState({ ...clearForm, foodLogBusy: true, foodLogError: null });
    // one key for the try AND any replay: a timed-out log that landed is not filed twice
    const idemKey = newIdempotencyKey('food');
    // resolves 'ok' | 'queued' | 'failed' so the read card can act out the real outcome
    return withIdempotencyKey(idemKey, () => api.addFoodLogEntry(conn, { name, macros, source, date, items, ...extra })).then((day) => {
      this.noteLocalWrite('foodLog');
      this.applyFoodLogDay(day); // whole-day replace — the temp row is gone
      this.setState({ foodLogBusy: false });
      // a past day says where it landed, with its Undo; today the row itself is the receipt
      if (date) this.loggedReceipt(name, day, date);
      this.loadFoodHistory(); // the rail is always on screen, so it always re-reads
      return 'ok';
    }).catch((e) => {
      // the optimistic row goes either way — it was never real
      if (previousDay) this.applyFoodLogDay(previousDay);
      if (isOfflineError(e)) {
        // Queue it and leave the form CLEAR: the entry is not lost, it is
        // waiting in the Outbox, and re-showing his numbers would imply it
        // still needs re-typing. `source` is the captured value, not a state
        // read — the form has already been cleared by this point.
        this.setState({ foodLogBusy: false });
        this.enqueueOutbox('food', name, { name, macros, source, date, items, ...extra }, idemKey);
        return 'queued';
      }
      // a real rejection: give him his numbers back so nothing typed is lost
      this.setState({ ...previousForm, foodLogBusy: false, foodLogError: e.message });
      return 'failed';
    });
  }
  deleteFoodLogEntry(id) {
    if (isQueuedId(id)) { this.discardOutboxItem(queuedItemId(id)); return; }
    const conn = getConnection();
    if (!conn) return;
    const date = this.logDate();
    // optimistic removal — the row goes now, and comes back if the server says no
    const previousDay = this.state.foodLogDate ? this.state.liveFoodLogView : this.state.liveFoodLog;
    // EVERYTHING WRITEABLE IS UNDOABLE (the Fuel audit, finding 7): the ×
    // on one line of a plate had a 30-second Undo and the × on the whole
    // meal had none. What goes back is the entry verbatim (its id, clock
    // time, lines and provenance) and the place it held in the day.
    const index = previousDay?.entries ? previousDay.entries.findIndex((en) => en.id === id) : -1;
    const removed = index >= 0 ? previousDay.entries[index] : null;
    if (previousDay?.entries) {
      haptic('tick');
      this.noteLocalWrite('foodLog');
      this.applyFoodLogDay({ ...previousDay, entries: previousDay.entries.filter((en) => en.id !== id) });
    }
    api.deleteFoodLogEntry(conn, id, date)
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(day);
        // a pending row never reached the server, so there is nothing to put back
        if (!removed || String(removed.id).startsWith('pending-')) return;
        const undo = { date: day.date || date, entry: removed, index, at: Date.now() };
        this.setState({ foodEntryUndo: undo });
        clearTimeout(this.foodEntryUndoT);
        this.foodEntryUndoT = setTimeout(() => this.setState({ foodEntryUndo: null }), 30000);
        // the toast's Undo is bound to THIS meal, even if another goes after it
        this.toastMsg({ id: `food-entry:${removed.id}`, tone: 'info', title: `Removed ${removed.name}`, duration: 6000,
          action: { label: 'Undo', run: () => this.undoFoodLogEntry(undo) } });
      })
      .catch((e) => {
        if (previousDay) this.applyFoodLogDay(previousDay);
        this.toastFail('Could not remove entry: ' + e.message);
      });
  }
  // The whole-entry undo, beside the line undo below and on the same rails:
  // the server puts the entry back (POST /food-log/:id/restore) and the whole
  // day comes back with it, so the totals on screen stay the server's sum.
  undoFoodLogEntry(u = this.state.foodEntryUndo) {
    const conn = getConnection();
    if (!conn || !u) return;
    api.restoreFoodLogEntry(conn, u.entry.id, { date: u.date, entry: u.entry, index: u.index })
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDayIfShown(day);
        if (this.state.foodEntryUndo === u) { clearTimeout(this.foodEntryUndoT); this.setState({ foodEntryUndo: null }); }
        this.toastMsg(`${u.entry.name || 'That meal'} is back`);
      })
      .catch((e) => this.toastFail('Could not put it back: ' + e.message));
  }
  // An undo can land after he has moved the log to another day. With today
  // in view, applyFoodLogDay would put ANY day it is handed into today's
  // slot, so a past day restored late is left for its own view to reload.
  applyFoodLogDayIfShown(day) {
    const today = this.state.liveFoodLog?.date;
    if (!this.state.foodLogDate && day?.date && today && day.date !== today) return;
    this.applyFoodLogDay(day);
  }
  // THE ITEMISED PLATE — drop one line of a meal. The whole day comes back
  // from the server, so the total on screen is always the server's sum.
  deleteFoodLogItem(entryId, itemId) {
    const conn = getConnection();
    if (!conn) return;
    const date = this.logDate();
    haptic('tick');
    api.removeFoodLogItem(conn, entryId, itemId, date)
      .then((out) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(out.day);
        this.setState({ foodItemUndo: { entryId, date, item: out.removed, index: out.index, entry: out.entry, at: Date.now() } });
        clearTimeout(this.foodItemUndoT);
        this.foodItemUndoT = setTimeout(() => this.setState({ foodItemUndo: null }), 30000);
        this.toastMsg(`Removed ${out.removed?.name || 'that line'}${out.entryRemoved ? ' — the meal went with it' : ''}`);
      })
      .catch((e) => this.toastMsg('Could not remove that line: ' + e.message));
  }
  undoFoodLogItem() {
    const conn = getConnection();
    const u = this.state.foodItemUndo;
    if (!conn || !u) return;
    api.restoreFoodLogItem(conn, u.entryId, { date: u.date, item: u.item, index: u.index, entry: u.entry })
      .then((r) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(r.day);
        this.setState({ foodItemUndo: null });
        this.toastMsg(`${u.item?.name || 'That line'} is back`);
      })
      .catch((e) => this.toastMsg('Could not put it back: ' + e.message));
  }
  // ---------- FORM CHECK (server/lib/formCheck.js) ----------
  // The protocol comes FIRST — he reads what to film before he films it,
  // because a clip shot the wrong way is refused, and being refused after
  // the fact is the worst version of this feature.
  openFormCheck(exerciseId, exerciseName) {
    const conn = getConnection();
    this.setState({ formCheck: { exerciseId, exerciseName, stage: 'protocol', protocol: [], rubric: null, jobId: null, result: null, error: null } });
    if (!conn) return;
    api.formCheckProtocol(conn, exerciseName)
      .then((r) => this.setState((s) => (s.formCheck?.exerciseName === exerciseName
        ? { formCheck: { ...s.formCheck, protocol: r.protocol || [], rubric: r.rubric || null } } : null)))
      .catch(() => {});
  }
  closeFormCheck() {
    clearInterval(this.formPoll); this.formPoll = null;
    this.setState({ formCheck: null });
  }
  // one clip, one working set — read as a data URL like every other attachment
  submitFormCheckClip(fileList, sessionId = null) {
    const conn = getConnection();
    const fc = this.state.formCheck;
    const file = Array.from(fileList || [])[0];
    if (!conn || !fc || !file) return;
    if (!/^video\//.test(file.type || '')) { this.toastMsg('That is not a video — film the set first'); return; }
    if (file.size > 25 * 1024 * 1024) { this.toastMsg(`${file.name} is over 25MB — trim it to one set`); return; }
    this.setState({ formCheck: { ...fc, stage: 'uploading', error: null, result: null } });
    this.readFileAsDataUrl(file)
      .then((dataUrl) => api.formCheckStart(conn, { video: dataUrl, exerciseId: fc.exerciseId, exerciseName: fc.exerciseName, sessionId }))
      .then((r) => {
        this.setState((s) => (s.formCheck ? { formCheck: { ...s.formCheck, stage: 'checking the clip', jobId: r.jobId } } : null));
        clearInterval(this.formPoll);
        this.formPoll = setInterval(() => this.pollFormCheck(r.jobId), 2500);
        this.pollFormCheck(r.jobId);
      })
      .catch((e) => this.setState((s) => (s.formCheck ? { formCheck: { ...s.formCheck, stage: 'idle', error: e.message } } : null)));
  }
  pollFormCheck(jobId) {
    const conn = getConnection();
    if (!conn || !jobId) return;
    api.formCheckJob(conn, jobId).then((job) => {
      if (job.status === 'running') {
        this.setState((s) => (s.formCheck ? { formCheck: { ...s.formCheck, stage: job.stage || 'reading the set' } } : null));
        return;
      }
      clearInterval(this.formPoll); this.formPoll = null;
      this.setState((s) => (s.formCheck ? { formCheck: { ...s.formCheck, stage: job.status, result: job.result || null, error: job.error || null } } : null));
      if (job.status === 'done') { this.refreshInbox?.(); haptic('commit'); }
    }).catch(() => {});
  }
  // MAKE-UP DAY — "today is finishing Monday's Pull", declared while planning
  // the week. The leftovers come from his real sessions, server-side.
  markMakeupDay(date, routineId) {
    const conn = getConnection();
    if (!conn || !date || !routineId) return;
    api.setMakeupDay(conn, date, routineId)
      .then((r) => {
        this.loadCarryovers();
        haptic('commit');
        this.toastMsg(`${date}: make-up — ${r.makeup.exercises.length} left from ${r.makeup.sourceRoutineName}`);
      })
      .catch((e) => this.toastMsg(e.message));
  }
  clearMakeupDay(date) {
    const conn = getConnection();
    if (!conn || !date) return;
    api.clearMakeupDay(conn, date)
      .then(() => { this.loadCarryovers(); this.toastMsg('Back to the scheduled session'); })
      .catch((e) => this.toastMsg(e.message));
  }
  // ---------- THE DAY SHEET (mockup 104, 26 Oct 2026) ----------
  // Tap a day: tick each workout for it. Two or more are that DATE only (a
  // dated record, server/lib/extraWorkouts.js); one sets the weekday as the
  // week plan always did; a make-up, rest or active rest stand alone.
  // `picked` holds the sheet's values in the order he ticked them.
  openDayPlan({ date, day, picked }) {
    this.setState({ dayPlanSheet: { date, day, picked: picked || [], showAll: false } });
  }
  closeDayPlan() { this.setState({ dayPlanSheet: null }); }
  toggleDayPlanPick(value) {
    this.setState((s) => {
      const sh = s.dayPlanSheet;
      if (!sh) return null;
      const alone = (v) => v === '' || v === 'active-rest' || String(v).startsWith('makeup:');
      let picked = sh.picked.includes(value) ? sh.picked.filter((x) => x !== value)
        : alone(value) ? [value] : [...sh.picked.filter((x) => !alone(x)), value];
      // four workouts at most; the make-ups beside them are not counted
      const isW = (x) => x && x !== 'active-rest' && !String(x).startsWith('carry:');
      while (picked.filter(isW).length > 4) picked.splice(picked.findIndex(isW), 1);
      return { dayPlanSheet: { ...sh, picked } };
    });
    haptic('tick');
  }
  showAllDayPlan() { this.setState((s) => (s.dayPlanSheet ? { dayPlanSheet: { ...s.dayPlanSheet, showAll: true } } : null)); }
  // the write, and its Undo: the date's record as it was and the weekday as
  // it was, put back through the same two calls
  commitDayPlan() {
    const conn = getConnection();
    const sh = this.state.dayPlanSheet;
    if (!conn || !sh) return;
    const { date, day, picked } = sh;
    const prevTemplate = (this.state.liveWorkoutSchedule || {})[day] || null;
    const prevPlan = (this.state.liveDayPlans || []).find((p) => p.date === date) || null;
    this.setState({ dayPlanSheet: null });
    const refresh = () => { this.loadCarryovers(); api.trainOverview(conn).then((r) => this.setState({ liveTrainOverview: r })).catch(() => {}); };
    const dayName = day.charAt(0).toUpperCase() + day.slice(1);
    const mk = picked.find((x) => String(x).startsWith('makeup:'));
    if (mk) {
      (prevPlan ? api.setDayPlan(conn, date, []) : Promise.resolve()).then(() => { this.markMakeupDay(date, mk.slice(7)); refresh(); });
      return;
    }
    // THE MAKE-UPS (mockup 128): ticked ones are this date's (moved here if
    // they were another's); an unticked one on this date is dropped. Beside a
    // workout a make-up DAY becomes plain debt that joins it; alone, the date
    // is a make-up day. Each step has its reverse for the one Undo.
    const all = this.state.liveCarryovers || [];
    const kept = picked.filter((x) => String(x).startsWith('carry:')).map((x) => all.find((c) => `carry:${c.id}` === x)).filter(Boolean);
    const ids = picked.filter((x) => x && x !== 'active-rest' && !String(x).startsWith('carry:'));
    const moved = kept.filter((c) => c.forDate !== date);
    const dropped = all.filter((c) => c.forDate === date && !kept.includes(c));
    const withWorkout = ids.length > 0 || picked.includes('active-rest');
    const demote = withWorkout ? kept.filter((c) => c.plannedAs === 'day') : [];
    const promote = !withWorkout && !picked.includes('') && kept.length && !kept.some((c) => c.plannedAs === 'day') ? kept[0] : null;
    const carryOnly = !withWorkout && kept.length > 0;
    const re = (c) => ({ forDate: c.forDate, sourceRoutineName: c.sourceRoutineName, exercises: c.exercises, ...(c.sourceRoutineId ? { sourceRoutineId: c.sourceRoutineId } : {}), ...(c.plannedAs ? { plannedAs: c.plannedAs, sourceDate: c.sourceDate || null } : {}) });
    const carryWrite = () => Promise.all([
      ...moved.map((c) => api.rescheduleCarryover(conn, c.id, date)),
      ...dropped.map((c) => api.removeCarryover(conn, c.id)),
      ...demote.map((c) => api.setCarryoverFlags(conn, c.id, { plannedAs: null })),
    ]).then(() => (promote ? api.addCarryover(conn, { ...re(promote), forDate: date, plannedAs: 'day', sourceDate: promote.sourceDate || null }) : null));
    const carryUndo = () => Promise.all([
      ...moved.map((c) => api.rescheduleCarryover(conn, c.id, c.forDate)),
      ...dropped.map((c) => api.addCarryover(conn, re(c))),
      ...demote.map((c) => api.addCarryover(conn, re(c))),
      ...(promote ? [api.setCarryoverFlags(conn, promote.id, { plannedAs: null })] : []),
    ]);
    const carryChanged = moved.length || dropped.length || demote.length || promote;
    const undo = () => {
      carryUndo()
        .then(() => api.setDayPlan(conn, date, prevPlan?.routineIds || []))
        .then(() => (((this.state.liveWorkoutSchedule || {})[day] || null) !== prevTemplate ? api.setWorkoutScheduleDay(conn, day, prevTemplate) : null))
        .then((r) => { if (r?.schedule) this.setState({ liveWorkoutSchedule: r.schedule }); refresh(); })
        .catch((e) => this.toastMsg('Could not put the day back: ' + e.message));
    };
    const routineName = (id) => (this.state.liveWorkoutRoutines || []).find((r) => r.id === id)?.name || 'Workout';
    // the receipt says the day as one line ("Sunday: Legs A, plus 1 lift from Push B")
    const said = (workouts) => {
      const line = workouts.length === 1 ? dayLine(workouts[0], kept) : workouts.length ? [workouts.join(', then '), ...kept.map((c) => `the ${c.sourceRoutineName} make-up`)].join(', then ') : null;
      return line || (kept.length ? kept.map((c) => `${c.sourceRoutineName} make-up`).join(', then ') : null);
    };
    if (ids.length >= 2) {
      const names = ids.map(routineName);
      carryWrite().then(() => api.setDayPlan(conn, date, ids)).then(() => {
        refresh();
        haptic('commit');
        tickReceipt({ key: `day-plan:${date}`, label: dayName, done: true, title: `${dayName}: ${said(names)}`, undo });
      }).catch((e) => { refresh(); this.toastMsg('Could not plan the day: ' + e.message); });
      return;
    }
    // a make-up alone leaves the weekday as it is: only this date changes
    const next = carryOnly ? prevTemplate : ids[0] || (picked.includes('active-rest') ? 'active-rest' : null);
    carryWrite()
      .then(() => (prevPlan ? api.setDayPlan(conn, date, []) : null))
      .then(() => (next !== prevTemplate ? api.setWorkoutScheduleDay(conn, day, next) : null))
      .then((r) => {
        if (r?.schedule) this.setState({ liveWorkoutSchedule: r.schedule });
        refresh();
        if (!prevPlan && next === prevTemplate && !carryChanged) return;
        haptic('commit');
        const label = next === 'active-rest' ? 'Active rest' : next ? routineName(next) : 'Rest';
        const title = carryOnly ? `${dayName}: ${said([])}`
          : kept.length && next && next !== 'active-rest' ? `${dayName}: ${said([label])}`
            : next !== prevTemplate ? `${dayName}s: ${label}`
              : dropped.length && !moved.length ? `${dropped.map((c) => `${c.sourceRoutineName} make-up`).join(' and ')} dropped`
                : `${dayName}: ${[label, ...kept.map((c) => `${c.sourceRoutineName} make-up`)].join(', then ')}`;
        tickReceipt({ key: `day-plan:${date}`, label: dayName, done: true, title, undo });
      })
      .catch((e) => { refresh(); this.toastMsg('Could not update schedule: ' + e.message); });
  }
  // BEGIN ON A TWO-WORKOUT DAY ASKS WHICH FIRST (mockup 104). Each runs as
  // its own session, so each keeps its own history.
  beginDayPlan(routines, at) {
    const open = routines.filter(Boolean);
    if (open.length <= 1) { if (open[0]) this.startWorkoutSession(open[0]); return; }
    this.openContextMenu({
      x: at?.x ?? 200, y: at?.y ?? 300, title: 'WHICH FIRST?',
      items: open.map((r) => ({ label: r.name, hint: `${r.exercises.length} lift${r.exercises.length === 1 ? '' : 's'}`, onSelect: () => { this.setState({ trainTab: 'gym' }); this.startWorkoutSession(r); } })),
    });
  }
  setFoodScanNote(e) {
    this.setState({ foodScanNote: e.target.value });
  }
  // Stage photos for a scan without analyzing yet — several labels, or a label
  // plus a photo of the actual portion, get sent together so the estimate can
  // reconcile them. Downscaled on the way in (upload speed, no accuracy cost).
  async addFoodScanPhotos(fileList) {
    // Snapshot the FileList SYNCHRONOUSLY. It is a live view onto the input,
    // and the caller clears that input as soon as we yield.
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const room = 5 - (this.state.foodScanPhotos || []).length;
    if (room <= 0) { this.toastMsg('Up to 5 photos per scan'); return; }
    const taking = files.slice(0, room);
    if (files.length > room) this.toastMsg('Up to 5 photos per scan');

    this.setState({ foodScanError: null });
    let urls = [];
    try {
      urls = await Promise.all(taking.map((f) => this.downscaleImageFile(f)));
    } catch {
      urls = [];
    }
    const good = urls.filter(Boolean);
    // A PHOTO THAT DID NOT LAND MUST NOT LOOK LIKE A PHOTO HE DID NOT TAKE.
    // This is the whole of his "isn't always working" report: every failure
    // used to be filtered away in silence, so the screen after a failed
    // capture was identical to the screen before he opened the camera.
    const lost = taking.length - good.length;
    if (lost > 0) {
      this.setState({ foodScanError: lost === taking.length
        ? `That photo could not be read${taking.length > 1 ? ' — none of them could' : ''}. Try taking it again, or pick it from your library instead.`
        : `${lost} of ${taking.length} photos could not be read — the rest are staged.` });
    }
    if (!good.length) return;
    this.setState((s) => {
      const next = [...s.foodScanPhotos, ...good];
      this.persistFoodScanPhotos(next);
      return { foodScanPhotos: next };
    });
  }
  removeFoodScanPhoto(idx) {
    this.setState((s) => {
      const next = s.foodScanPhotos.filter((_, i) => i !== idx);
      this.persistFoodScanPhotos(next);
      return { foodScanPhotos: next };
    });
  }
  clearFoodScanPhotos() {
    this.persistFoodScanPhotos([]);
    this.setState({ foodScanPhotos: [] });
  }
  // STAGED PHOTOS SURVIVE THE APP BEING THROWN AWAY.
  //
  // The other half of "isn't always working". Opening the camera from an
  // installed PWA backgrounds the web app, and iOS reclaims a backgrounded
  // web app under memory pressure — the same eviction already documented
  // above for scan jobs, which is why those were moved out of memory. When it
  // happens, the app reloads the instant he comes back with the photo, the
  // staged array is empty, and from where he is sitting the camera simply did
  // nothing. Taking a photo is the moment the device is under the MOST memory
  // pressure, so this is not a rare path.
  //
  // sessionStorage, not localStorage: this is one composing session's work,
  // and it should not still be sitting there next week. Quota is real (a few
  // downscaled JPEGs is on the order of a megabyte) so a failure to persist is
  // caught and left alone — the photos are still staged in memory, they just
  // will not survive an eviction, which is strictly what happened before.
  persistFoodScanPhotos(list) {
    try {
      if (!list || !list.length) sessionStorage.removeItem(FOOD_PHOTO_KEY);
      else sessionStorage.setItem(FOOD_PHOTO_KEY, JSON.stringify(list));
    } catch { /* over quota or blocked — in-memory staging still works */ }
  }
  // A food-scan/describe job used to live ONLY in memory: `this.pollers` and
  // the poll's closure. A slow one (a real web search can run well past a
  // minute) regularly outlived the tab — iOS reclaims a backgrounded PWA
  // under memory pressure, which wipes all JS state — and the answer, sitting
  // finished on the server the whole time, was never seen again. Reload,
  // still says "Analyzing…" a second ago and now shows nothing: indistin-
  // guishable from "the search doesn't work" (his exact report). Persist
  // just enough to reattach, the same mechanism novaos.askJob already proved
  // for Ask Nova.
  persistFoodScanJob(jobId, meta) {
    try { localStorage.setItem('novaos.foodScanJob', JSON.stringify({ jobId, ...meta, startedAt: Date.now() })); } catch { /* best-effort */ }
  }
  clearFoodScanJob() {
    try { localStorage.removeItem('novaos.foodScanJob'); } catch { /* best-effort */ }
  }
  // Shared by a fresh dispatch AND a reattach after reload — meta.kind picks
  // which fields the result fills. `photos`/`note` are the SCAN continuation
  // (his answer to a low-confidence question); they exist only in memory, so
  // a reattach after a real reload loses them same as it always would — this
  // fix is about not losing the ANSWER, not about surviving every follow-up.
  attachFoodScanPoll(conn, jobId, meta) {
    this.setState({ foodScanBusy: true, foodScanSlow: false });
    clearTimeout(this.foodScanSlowTimer);
    this.foodScanSlowTimer = setTimeout(() => this.setState({ foodScanSlow: true }), 5000);
    this.startPoll('foodScan', () => api.foodScanJob(conn, jobId), {
      intervalMs: meta.kind === 'describe' ? 900 : 800,
      onReady: (job) => {
        clearTimeout(this.foodScanSlowTimer);
        this.clearFoodScanJob();
        const r = job.result;
        const asks = r.confidence === 'low' && r.question;
        const plate = r.components?.length ? r.components : (r.name ? [{ name: r.name, macros: r.macros }] : null);
        if (meta.kind === 'refine') {
          // a correction landed: the plate, the fields and the thread move
          // together, and nothing is logged until he taps Add
          this.setState((st) => ({
            foodScanBusy: false, foodScanError: null,
            foodEstimateLines: plate,
            foodLogItems: r.components?.length > 1 ? r.components : null,
            foodScanQuestion: r.question || null,
            foodRefineThread: [...(st.foodRefineThread || []), { said: meta.said, changes: r.changes || '', removed: r.diff?.removed || [], added: r.diff?.added || [], kcalDelta: r.diff?.kcalDelta ?? 0 }],
            foodLogName: r.name || st.foodLogName,
            foodLogP: r.macros?.p != null ? String(r.macros.p) : st.foodLogP,
            foodLogC: r.macros?.c != null ? String(r.macros.c) : st.foodLogC,
            foodLogF: r.macros?.f != null ? String(r.macros.f) : st.foodLogF,
            foodLogKcal: r.macros?.kcal != null ? String(r.macros.kcal) : st.foodLogKcal,
          }));
          haptic('tick');
          return;
        }
        if (meta.kind === 'describe') {
          this.setState({
            foodEstimateLines: plate, foodRefineThread: [], foodRefineInput: '',
            foodScanBusy: false, foodScanError: null, foodDescribeInput: '',
            foodLogFillSource: 'described',
            foodLogExtra: { words: meta.text },
            foodLogItems: r.components?.length > 1 ? r.components : null,
            foodScanQuestion: asks ? r.question : null,
            foodScanQAPhotos: [], foodScanQANote: asks ? meta.text : '',
            foodLogName: r.name || meta.text,
            foodLogP: r.macros?.p != null ? String(r.macros.p) : '',
            foodLogC: r.macros?.c != null ? String(r.macros.c) : '',
            foodLogF: r.macros?.f != null ? String(r.macros.f) : '',
            foodLogKcal: r.macros?.kcal != null ? String(r.macros.kcal) : '',
          });
          this.toastMsg(asks ? 'Estimated — rough, check the fields below' : 'Estimated — check the fields below before adding');
        } else {
          this.setState({
            foodEstimateLines: plate, foodRefineThread: [], foodRefineInput: '',
            foodScanBusy: false, foodScanError: null,
            foodScanPhotos: [], foodScanNote: '',
            foodLogFillSource: 'scan', // provenance survives to the log entry
            foodLogExtra: r.barcode ? { barcode: r.barcode, fdcId: r.fdcId, fibreG: r.fibreG, sugarG: r.sugarG, sodiumMg: r.sodiumMg } : null,
            foodLogItems: r.components?.length > 1 ? r.components : null,
            foodScanQuestion: asks ? r.question : null,
            // keep what produced the question so an answer can re-estimate
            // (answering is optional — the fields below are always saveable)
            foodScanQAPhotos: asks ? (meta.photos || []) : [],
            foodScanQANote: asks ? (meta.note || '') : '',
            foodLogName: r.name || '',
            foodLogP: r.macros?.p != null ? String(r.macros.p) : '',
            foodLogC: r.macros?.c != null ? String(r.macros.c) : '',
            foodLogF: r.macros?.f != null ? String(r.macros.f) : '',
            foodLogKcal: r.macros?.kcal != null ? String(r.macros.kcal) : '',
          }, () => {
            // the same write Add makes (submitFoodLog), once the fields hold the
            // read, so it lands on the log as any entry does and comes off the same way
            if (meta.auto && !asks && r.name && r.macros) this.submitFoodLog();
          });
          if (meta.auto && !asks && r.name && r.macros) {
            this.toastMsg(`Logged from the photo: ${r.name}.${r.barcodeNote ? ` ${r.barcodeNote}` : ''} Tap it in the log to correct or remove it`);
          } else {
            this.toastMsg(`${r.confidence === 'low' ? 'Analyzed — rough estimate, check the fields below' : 'Analyzed — check the fields below before saving'}${r.barcodeNote ? `. ${r.barcodeNote}` : ''}`);
          }
        }
      },
      onError: (msg) => { clearTimeout(this.foodScanSlowTimer); this.clearFoodScanJob(); this.setState({ foodScanBusy: false, foodScanError: msg }); },
    });
  }
  // `auto` (13 Oct, mockup 101, "hold the camera"): a confident read is
  // logged the moment it lands; a question still stops for his answer
  runFoodScan(photosArg, noteArg, { auto = false } = {}) {
    const conn = getConnection();
    const photos = photosArg || this.state.foodScanPhotos || [];
    const note = noteArg != null ? noteArg : this.state.foodScanNote.trim();
    if (!conn || !photos.length) return;
    this.setState({ foodScanBusy: true, foodScanError: null, foodScanQuestion: null, foodScanAnswer: '' });
    // 'auto' fuses however many photos there are (labels and/or the food) with the note
    // THE UPLOAD IS THE FRAGILE PART (26 Sep, "Load failed"): a photo over
    // mobile data can drop before it reaches the Mac. Try once more after a
    // breath, and if it still fails say what happened — the photos stay staged.
    const start = () => api.startFoodScan(conn, 'auto', photos, note);
    start()
      .catch((e) => (isOfflineError(e) ? new Promise((r) => setTimeout(r, 2500)).then(start) : Promise.reject(e)))
      .then(({ jobId }) => {
        this.persistFoodScanJob(jobId, { kind: 'scan', note });
        this.attachFoodScanPoll(conn, jobId, { kind: 'scan', photos, note, auto });
      })
      .catch((e) => this.setState({ foodScanBusy: false, foodScanError: isOfflineError(e)
        ? 'Couldn’t reach your Mac to send the photo (twice). It’s still here — tap Analyze to try again.'
        : e.message }));
  }
  // CORRECT THE ESTIMATE IN WORDS, AS OFTEN AS HE LIKES (26 Sep). His report:
  // a vegetarian rissole read as beef, and no way to say so after the first
  // answer. This sends the plate as it stands and his sentence — never the
  // photo — so it is quick, works on a weak signal, and can go round again.
  refineFoodEstimate(textArg) {
    const conn = getConnection();
    // guard by type, not nullishness — a Button's onClick hands this its
    // MouseEvent when called bare, and that is not a string of his words
    const said = String((typeof textArg === 'string' && textArg) || this.state.foodRefineInput || '').trim();
    if (!conn || !said || this.state.foodScanBusy) return;
    const fields = {
      p: Number(this.state.foodLogP) || 0, c: Number(this.state.foodLogC) || 0,
      f: Number(this.state.foodLogF) || 0, kcal: Number(this.state.foodLogKcal) || 0,
    };
    const lines = this.state.foodEstimateLines?.length ? this.state.foodEstimateLines : null;
    if (!lines && !this.state.foodLogName.trim()) return;
    const history = (this.state.foodRefineThread || []).map((t) => t.said);
    this.setState({ foodScanBusy: true, foodScanError: null, foodRefineInput: '' });
    const send = () => api.refineFood(conn, { name: this.state.foodLogName.trim(), lines: lines || [], macros: fields, correction: said, history });
    send()
      .catch((e) => (isOfflineError(e) ? new Promise((r) => setTimeout(r, 1500)).then(send) : Promise.reject(e)))
      .then(({ jobId }) => {
        this.persistFoodScanJob(jobId, { kind: 'refine', said });
        this.attachFoodScanPoll(conn, jobId, { kind: 'refine', said });
      })
      // his words go back in the box — a failure never costs him the sentence
      .catch((e) => this.setState({ foodScanBusy: false, foodRefineInput: said, foodScanError: isOfflineError(e) ? 'Couldn’t reach your Mac — your correction is still in the box. Try again in a moment.' : e.message }));
  }
  // Describe it in words — "1 large movie popcorn from Village Cinemas". Same
  // job/preview path as a photo scan; it just fills the fields from words
  // instead of pixels, and nothing is logged until he taps Add.
  describeFoodSearch(said) {
    const conn = getConnection();
    // a LocalInput-composed Enter hands the live text straight through —
    // state may be a debounce behind it (see LocalInput.jsx)
    const text = (typeof said === 'string' && said.trim()) || (this.state.foodDescribeInput || '').trim();
    if (!conn || !text) return;
    this.setState({ foodScanBusy: true, foodScanError: null, foodScanQuestion: null, foodScanAnswer: '' });
    api.describeFood(conn, text)
      .then(({ jobId }) => {
        this.persistFoodScanJob(jobId, { kind: 'describe', text });
        this.attachFoodScanPoll(conn, jobId, { kind: 'describe', text });
      })
      .catch((e) => this.setState({ foodScanBusy: false, foodScanError: e.message }));
  }
  // Answer Nova's clarifying question: re-run the SAME photos with the Q&A
  // folded into the note — the scan prompt already honors notes, so accuracy
  // improves with zero server changes. May legitimately ask a follow-up.
  answerFoodScan() {
    const answer = this.state.foodScanAnswer.trim();
    const q = this.state.foodScanQuestion;
    if (!answer || !q) return;
    // with a plate on screen, an answer is just a correction in words (26 Sep)
    if (this.state.foodEstimateLines?.length || this.state.foodLogName.trim()) {
      this.setState({ foodScanQuestion: null, foodScanAnswer: '' });
      this.refineFoodEstimate(`You asked: "${q}" — ${answer}`);
      return;
    }
    const photos = this.state.foodScanQAPhotos || [];
    if (!photos.length) return;
    const base = this.state.foodScanQANote ? `${this.state.foodScanQANote}. ` : '';
    this.runFoodScan(photos, `${base}You previously asked: "${q}" — the user's answer: "${answer}". Fold this into the estimate.`);
  }
  dismissFoodScanQuestion() {
    this.setState({ foodScanQuestion: null, foodScanQAPhotos: [], foodScanQANote: '', foodScanAnswer: '' });
  }
  // Cross-day history of off-plan foods, for the "recent foods" list + re-log.
  loadFoodHistory() {
    const conn = getConnection();
    if (!conn) return;
    api.foodHistory(conn).then(({ items }) => this.setState({ liveFoodHistory: items })).catch(() => {});
    // Log again's raw days (mockup 110), re-read with the history every time
    api.foodRecent(conn).then(({ days }) => { if (Array.isArray(days)) this.setState({ liveFoodRecent: days }); }).catch(() => {});
  }
  // PICK IT UP — the finder's actions. `prefill` is handed in by the vals
  // with every action (the real day's { kcal, p }), and the params are built
  // by the SAME helper the screen reads, so what the rings show is what is
  // searched. Kept on the instance for the debounced search.
  loadEatOut() {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    return api.eatOut(conn).then((r) => this.setState({ liveEatOut: r })).catch(() => {});
  }
  openEatOut(prefill) {
    if (prefill) this.eatOutPrefill = prefill;
    this.setState({ eatOutOpen: true }, () => this.findEatOut());
    if (this.state.liveEatOut == null) this.loadEatOut();
  }
  setEatOutBudget(field, value, prefill) {
    if (prefill) this.eatOutPrefill = prefill;
    const clean = String(value ?? '').replace(/[^0-9.]/g, '').slice(0, 5);
    this.setState((st) => {
      // the first edit freezes today's figures into the other fields, so
      // changing the carbs does not blank the calories he never touched
      const pre = this.eatOutPrefill || {};
      const base = st.eatOutTouched ? st.eatOutBudget : { kcal: pre.kcal != null ? String(pre.kcal) : '', p: pre.p != null ? String(pre.p) : '', c: '', f: '' };
      return { eatOutTouched: true, eatOutBudget: { ...base, [field]: clean } };
    });
    clearTimeout(this.eatOutDebounce);
    this.eatOutDebounce = setTimeout(() => this.findEatOut(), 350);
  }
  toggleEatOutBrand(key, prefill) {
    if (prefill) this.eatOutPrefill = prefill;
    const cur = this.state.eatOutBrands || [];
    this.setState({ eatOutBrands: cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key] }, () => this.findEatOut());
  }
  setEatOutKind(kind, prefill) {
    if (prefill) this.eatOutPrefill = prefill;
    if (kind === this.state.eatOutKind) return;
    // a brand of the other kind stays selected out of sight otherwise, and
    // silently narrows a search he can no longer see the reason for
    const brands = this.state.liveEatOut?.brands || [];
    const keep = (this.state.eatOutBrands || []).filter((k) => kind === 'all' || brands.find((b) => b.key === k)?.kind === kind);
    this.setState({ eatOutKind: kind, eatOutBrands: keep }, () => this.findEatOut());
  }
  setEatOutMode(mode, prefill) {
    if (prefill) this.eatOutPrefill = prefill;
    if (mode === this.state.eatOutMode) return;
    this.setState({ eatOutMode: mode }, () => this.findEatOut());
  }
  findEatOut() {
    const conn = getConnection();
    if (!conn) return;
    clearTimeout(this.eatOutDebounce);
    const params = eatOutParams(this.state, this.eatOutPrefill);
    // a blank budget is not a search — the screen says so, and results from
    // an older budget must not sit under a blank one pretending to answer it
    if (!eatOutHasBudget(params)) { this.setState({ eatOutResults: null, eatOutBusy: false }); return; }
    const seq = (this.eatOutSeq = (this.eatOutSeq || 0) + 1);
    this.setState({ eatOutBusy: true });
    api.eatOutFits(conn, params)
      .then((r) => { if (seq === this.eatOutSeq) this.setState({ eatOutResults: r, eatOutBusy: false }); })
      .catch((e) => { if (seq === this.eatOutSeq) { this.setState({ eatOutBusy: false }); this.toastMsg('Could not search the catalogue: ' + e.message); } });
  }
  refreshEatOut() {
    const conn = getConnection();
    if (!conn || this.state.eatOutRefreshJob) return;
    api.eatOutRefresh(conn).then(({ jobId }) => {
      this.setState({ eatOutRefreshJob: jobId });
      const poll = () => {
        this.eatOutPoll = setTimeout(() => {
          api.eatOutRefreshJob(conn, jobId).then((j) => {
            if (j.status === 'running') { poll(); return; }
            this.setState({ eatOutRefreshJob: null });
            if (j.status === 'error') { this.toastMsg('Catalogue refresh failed: ' + (j.error || 'unknown error')); return; }
            this.loadEatOut().then(() => {
              const s = this.state.liveEatOut;
              this.toastMsg(s && s.total > 0
                ? `Catalogue refreshed: ${s.total.toLocaleString()} items across ${s.brands.length} brand${s.brands.length === 1 ? '' : 's'}`
                : 'Catalogue refresh finished, but nothing was added.');
              if (this.state.eatOutOpen) this.findEatOut();
            });
          }).catch((e) => {
            // a 404 means the server forgot the job (a restart) — stop, say so
            if (e.status === 404) { this.setState({ eatOutRefreshJob: null }); this.toastMsg('The catalogue refresh was lost (the server restarted). Try again.'); return; }
            poll();
          });
        }, 4000);
      };
      poll();
    }).catch((e) => this.toastMsg('Could not start the catalogue refresh: ' + e.message));
  }
  // A result goes on the plate through the SAME portion sheet a recipe does
  // (undoable, on the food log rails). A pair is one sheet with the summed
  // macros and the joined name.
  logEatOut(entry) {
    if (!entry) return;
    if (Array.isArray(entry.items)) {
      const name = entry.items.map((it) => `${it.brand} · ${it.name}`).join(' + ');
      const macros = entry.macros || entry.items.reduce((a, it) => ({ p: a.p + (it.macros?.p || 0), c: a.c + (it.macros?.c || 0), f: a.f + (it.macros?.f || 0), kcal: a.kcal + (it.macros?.kcal || 0) }), { p: 0, c: 0, f: 0, kcal: 0 });
      this.openPortionSheet({ name, macros, source: 'eat-out' });
      return;
    }
    this.openPortionSheet({ name: `${entry.brand} · ${entry.name}`, macros: entry.macros, source: 'eat-out' });
  }
  toggleFoodHistory() {
    const open = !this.state.foodHistoryOpen;
    this.setState({ foodHistoryOpen: open });
    if (open) this.loadFoodHistory();
  }
  // Log part of a recipe he already has — his ask: a bag stored as one full
  // serving, eaten a third at a time, without re-entering it as a new food.
  // LOG ANY MEAL, FROM ANYWHERE. His ask: he saved an alternative Bacon Egg
  // Fold and could not log it without promoting it to primary — a variant he
  // eats sometimes should not have to become the recipe. This takes any
  // {name, macros} (a recipe, a saved variant, a scanned meal) and opens the
  // portion chooser over it, so the same fractions/custom/past-day machinery
  // serves every surface instead of each one needing its own button wired by
  // hand.
  openPortionSheet(item) {
    if (!item?.macros) return;
    this.setState({ portionSheet: { name: item.name, macros: item.macros, source: item.source || 'recipe' }, foodPortionFactor: 1, foodPortionCustom: '' });
  }
  closePortionSheet() {
    this.setState({ portionSheet: null, foodPortionCustom: '' });
  }
  confirmPortionSheet() {
    const conn = getConnection();
    const item = this.state.portionSheet;
    if (!conn || !item) return;
    const custom = this.state.foodPortionCustom.trim();
    const factor = custom ? Number(custom) : this.state.foodPortionFactor;
    if (!validPortion(factor)) { this.toastMsg('That portion doesn’t look right — try something between a sliver and 20 servings.'); return; }
    const name = portionName(item.name, factor);
    const macros = scaleMacros(item.macros, factor);
    const date = this.logDate();
    this.setState({ portionSheet: null, foodPortionCustom: '' });
    api.addFoodLogEntry(conn, { name, macros, source: item.source, date })
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(day);
        this.loggedReceipt(name, day, date);
      })
      .catch((e) => this.toastMsg('Could not log that: ' + e.message));
  }
  openFoodRecipePicker() {
    this.setState({ foodRecipePickerOpen: true, foodRecipePickerQuery: '', foodRecipePick: null, foodPortionFactor: 1, foodPortionCustom: '' });
  }
  closeFoodRecipePicker() {
    this.setState({ foodRecipePickerOpen: false, foodRecipePick: null, foodPortionCustom: '' });
  }
  pickFoodRecipe(recipe) {
    this.setState({ foodRecipePick: recipe, foodPortionFactor: 1, foodPortionCustom: '' });
  }
  logRecipePortion() {
    const conn = getConnection();
    const pick = this.state.foodRecipePick;
    if (!conn || !pick) return;
    const custom = this.state.foodPortionCustom.trim();
    const factor = custom ? Number(custom) : this.state.foodPortionFactor;
    if (!validPortion(factor)) { this.toastMsg('That portion doesn’t look right — try something between a sliver and 20 servings.'); return; }
    const name = portionName(pick.name, factor);
    const macros = scaleMacros(pick.macros, factor);
    const date = this.logDate();
    this.closeFoodRecipePicker();
    // optimistic, like every other food write — the day updates instantly and
    // the server's copy replaces it when it lands. One key for the try and
    // any replay, so a slow answer that landed is never filed twice.
    const idemKey = newIdempotencyKey('food');
    const payload = { name, macros, source: 'recipe', date: date || localDay() };
    withIdempotencyKey(idemKey, () => api.addFoodLogEntry(conn, { name, macros, source: 'recipe', date }))
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(day);
        this.loggedReceipt(name, day, date);
      })
      .catch((e) => {
        if (this.keptOnPhone(e, 'foodHeldError')) { this.enqueueOutbox('food', name, payload, idemKey, { quiet: true }); this.heldToast(name, e); return; }
        this.toastMsg('Could not log that: ' + plainCause(e));
      });
  }
  // Edit an entry already logged — his ask, and it also covers "I put the
  // wrong amount in". The server has always supported this (PATCH
  // /food-log/:id, editEntryOn) and marks the entry `edited` so an amended
  // number is never mistaken for the original estimate; only the client was
  // missing. Works on any day, including past ones.
  startFoodEntryEdit(entry) {
    this.setState({
      foodEditId: entry.id,
      foodEditName: entry.name,
      foodEditP: String(entry.p), foodEditC: String(entry.c),
      foodEditF: String(entry.f), foodEditKcal: String(entry.kcal),
    });
  }
  cancelFoodEntryEdit() {
    this.setState({ foodEditId: null });
  }
  // Rescale every macro by the same factor — "I only ate half of what I
  // logged" without arithmetic. Applied to the FIELDS, so he still sees the
  // numbers before committing.
  scaleFoodEntryEdit(factor) {
    const n = (v) => Math.round((Number(v) || 0) * factor);
    this.setState((s) => ({
      foodEditP: String(n(s.foodEditP)), foodEditC: String(n(s.foodEditC)),
      foodEditF: String(n(s.foodEditF)), foodEditKcal: String(n(s.foodEditKcal)),
    }));
  }
  saveFoodEntryEdit() {
    const conn = getConnection();
    const id = this.state.foodEditId;
    if (!conn || !id) return;
    const name = this.state.foodEditName.trim();
    if (!name) { this.toastMsg('Give it a name.'); return; }
    const macros = {
      p: Math.max(0, Number(this.state.foodEditP) || 0),
      c: Math.max(0, Number(this.state.foodEditC) || 0),
      f: Math.max(0, Number(this.state.foodEditF) || 0),
      kcal: Math.max(0, Number(this.state.foodEditKcal) || 0),
    };
    const date = this.logDate();
    this.setState({ foodEditId: null });
    api.editFoodLogEntry(conn, id, { name, macros, date })
      .then((day) => { this.noteLocalWrite('foodLog'); this.applyFoodLogDay(day); })
      .catch((e) => this.toastMsg('Could not update: ' + e.message));
  }
  relogFoodItem(item) {
    const conn = getConnection();
    if (!conn) return;
    const date = this.logDate();
    const idemKey = newIdempotencyKey('food');
    withIdempotencyKey(idemKey, () => api.addFoodLogEntry(conn, { name: item.name, macros: item.macros, source: 'history', date }))
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDay(day);
        this.loadFoodHistory();
        // One tap on the rail writes at once, so the receipt carries its own
        // way back (the Fuel audit, finding 7), and names the day it landed on.
        this.loggedReceipt(item.name, day, date);
      })
      .catch((e) => {
        if (this.keptOnPhone(e, 'foodHeldError')) { this.enqueueOutbox('food', item.name, { name: item.name, macros: item.macros, source: 'history', date: date || localDay() }, idemKey, { quiet: true }); this.heldToast(item.name, e); return; }
        this.toastMsg('Could not log: ' + plainCause(e));
      });
  }
  // LOG AGAIN (mockup 110): one food at an amount. The name and macros are
  // src/relogFacts.js's (amountName / amountMacros); this only writes, and
  // hands back what landed so the rail or the sheet can show its own receipt
  // with the amount still changeable. No toast: the receipt is on screen.
  relogAt(name, macros) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('Not connected to your Mac'));
    const date = this.logDate();
    const idemKey = newIdempotencyKey('food');
    return withIdempotencyKey(idemKey, () => api.addFoodLogEntry(conn, { name, macros, source: 'history', date })).then((day) => {
      this.noteLocalWrite('foodLog');
      this.applyFoodLogDay(day);
      this.loadFoodHistory();
      const added = day?.entries?.at(-1);
      return { entry: added && added.name === name ? added : null, day, date: day?.date || date };
    }).catch((e) => {
      // kept, not lost: it waits on the phone as a row and files later; no
      // entry comes back yet, so the rail shows no amount tray for it
      if (this.keptOnPhone(e, 'foodHeldError')) {
        const day = date || localDay();
        this.enqueueOutbox('food', name, { name, macros, source: 'history', date: day }, idemKey, { quiet: true });
        this.heldToast(name, e);
        return { entry: null, day: null, date: day, queued: true };
      }
      this.toastFail('Could not log: ' + plainCause(e));
      throw e;
    });
  }
  // the amount changed after the log: the same entry, edited in place
  relogChange(entry, date, name, macros) {
    const conn = getConnection();
    if (!conn || !entry?.id) return Promise.reject(new Error('Not connected to your Mac'));
    return api.editFoodLogEntry(conn, entry.id, { name, macros, date }).then((day) => {
      this.noteLocalWrite('foodLog');
      this.applyFoodLogDayIfShown(day);
      this.loadFoodHistory();
      return { entry: (day?.entries || []).find((e) => e.id === entry.id) || null, day, date: day?.date || date };
    }).catch((e) => { this.toastFail('Could not change it: ' + e.message); throw e; });
  }
  // Undo for several at once (Log all): each comes off, the day re-read after
  relogUndoMany(entries, date) {
    const conn = getConnection();
    if (!conn) return;
    const ids = (entries || []).filter((e) => e?.id);
    ids.reduce((p, e) => p.then(() => api.deleteFoodLogEntry(conn, e.id, date)), Promise.resolve(null))
      .then((day) => {
        this.noteLocalWrite('foodLog');
        if (day) this.applyFoodLogDayIfShown(day);
        this.loadFoodHistory();
        this.toastMsg(ids.length === 1 ? `Took ${ids[0].name} back off the log` : `Took ${ids.length} things back off the log`);
      })
      .catch((e) => this.toastFail('Could not undo that: ' + e.message));
  }
  undoRelogFoodItem(entry, date) {
    const conn = getConnection();
    if (!conn || !entry?.id) return;
    api.deleteFoodLogEntry(conn, entry.id, date)
      .then((day) => {
        this.noteLocalWrite('foodLog');
        this.applyFoodLogDayIfShown(day);
        this.loadFoodHistory();
        this.toastMsg(`Took ${entry.name} back off the log`);
      })
      .catch((e) => this.toastFail('Could not undo that: ' + e.message));
  }
  // Pre-fill the Add Recipe modal from a scanned/logged food so it can be saved
  // to the recipe bank without re-entering anything (macro-only is allowed).
  openAddRecipeFrom({ name, macros }) {
    if (!getConnection()) { this.toastMsg('Connect a backend in Settings first'); return; }
    const num = (n) => (n != null && !Number.isNaN(Number(n)) ? String(Math.round(Number(n))) : '');
    this.setState({
      recipeAddOpen: true, recipeAddName: name || '', recipeAddCategory: 'ROTATION / SWAP MEALS', recipeAddMakes: '',
      recipeAddP: num(macros?.p), recipeAddC: num(macros?.c), recipeAddF: num(macros?.f), recipeAddKcal: num(macros?.kcal), recipeAddKj: '',
      recipeAddIngredients: '', recipeAddMethod: '', recipeAddError: null,
      recipeScanBusy: false, recipeScanError: null, recipeAddPhotoDataUrl: null,
    });
  }
  openBarcodeScanner() {
    if (!getConnection()) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({ barcodeScannerOpen: true, foodScanError: null });
  }
  closeBarcodeScanner() {
    this.setState({ barcodeScannerOpen: false });
  }
  onBarcodeDetected(code) {
    const conn = getConnection();
    if (!conn) { this.setState({ barcodeScannerOpen: false }); this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({ barcodeScannerOpen: false, foodScanBusy: true, foodScanError: null, foodScanQuestion: null });
    api.lookupBarcode(conn, code).then((r) => {
      this.setState({
        foodScanBusy: false,
        foodLogFillSource: 'barcode',
        foodLogExtra: { barcode: r.barcode || code, fdcId: r.fdcId, fibreG: r.fibreG, sugarG: r.sugarG, sodiumMg: r.sodiumMg },
        foodLogName: r.name || '',
        foodLogP: r.macros?.p != null ? String(r.macros.p) : '',
        foodLogC: r.macros?.c != null ? String(r.macros.c) : '',
        foodLogF: r.macros?.f != null ? String(r.macros.f) : '',
        foodLogKcal: r.macros?.kcal != null ? String(r.macros.kcal) : '',
      });
      this.toastMsg('Barcode matched — check the fields below before saving');
    }).catch((e) => this.setState({ foodScanBusy: false, foodScanError: e.message }));
  }
  // NEW RECIPE (mockup 127): "+ New" opens the say-it sheet; the old form
  // stays one link away inside it ("Fill in by hand", openAddRecipeManual)
  openAddRecipe() {
    if (!getConnection()) { this.toastMsg('Connect a backend in Settings first'); return; }
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'recipeNew') window.history.replaceState({ ...st }, '');
      else window.history.pushState({ ...(st || {}), novaDepth: depthOf(st) + 1, novaOverlay: 'recipeNew' }, '');
    }
    this.setState({ recipeNewOpen: true });
  }
  closeRecipeNew() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'recipeNew') { window.history.back(); return; }
    this.setState({ recipeNewOpen: false });
  }
  recipeNewFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'recipeNew';
    if (!onEntry && this.state.recipeNewOpen) return { recipeNewOpen: false };
    if (onEntry && !this.state.recipeNewOpen) return { recipeNewOpen: true };
    return {};
  }
  // the sheet hands over to the old form, keeping nothing it can't carry
  openAddRecipeManual() {
    this.closeRecipeNew();
    this.openAddRecipeForm();
  }
  // a reel link pasted in the sheet rides the same intake as a share
  recipeFromLink(url) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('Nova is not connected'));
    return api.inboxCapture(conn, url, 'auto-high', 'text').then(() => this.toastMsg('Nova is reading that reel. It shows in Recent when it lands.'));
  }
  // SAVE A DESCRIBED RECIPE: the quick route (ingredients and method are
  // optional there), then the plate photo, then Recent with the row under Today
  saveDescribedRecipe(body, plateDataUrl) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('Nova is not connected'));
    return api.addQuickRecipe(conn, body).then(({ recipe }) => {
      const photo = plateDataUrl ? api.addRecipePhoto(conn, recipe.id, plateDataUrl).catch(() => this.toastFail('The recipe saved, but its photo did not. Add it from the recipe page.')) : Promise.resolve();
      return photo.then(() => {
        this.noteLocalWrite('recipes');
        this.setState({ recipeJustAdded: { id: recipe.id, name: recipe.name, at: Date.now() }, recipeFilter: 'Recent', recipeSearch: '' });
        this.refreshLiveData();
        this.loadRecipesRecent();
      });
    });
  }
  describeRecipe(text, images, hints) {
    const conn = getConnection();
    return conn ? api.describeRecipe(conn, text, images, hints) : Promise.reject(new Error('Nova is not connected'));
  }
  describeRecipeJob(id) {
    const conn = getConnection();
    return conn ? api.describeRecipeJob(conn, id) : Promise.reject(new Error('Nova is not connected'));
  }
  undoRecipeJustAdded() {
    const conn = getConnection();
    const j = this.state.recipeJustAdded;
    if (!conn || !j) return;
    api.deleteRecipe(conn, j.id).then(() => {
      this.setState({ recipeJustAdded: null });
      this.toastMsg(`Took ${j.name} back out`);
      this.refreshLiveData();
      this.loadRecipesRecent();
    }).catch((e) => this.toastFail('Could not undo that: ' + e.message));
  }
  loadRecipesRecent() {
    const conn = getConnection();
    if (!conn) return;
    this.setState((s) => ({ recipesRecentState: s.recipesRecent ? 'ready' : 'loading' }));
    api.recipesRecent(conn, 30)
      .then((data) => this.setState({ recipesRecent: data, recipesRecentState: 'ready' }))
      .catch((e) => this.setState((s) => ({ recipesRecentState: s.recipesRecent ? 'ready' : 'error', recipesRecentError: e.message })));
  }
  openAddRecipeForm() {
    if (!getConnection()) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({
      recipeAddOpen: true, recipeAddName: '', recipeAddCategory: 'CORE DAILY MEALS', recipeAddMakes: '',
      recipeAddP: '', recipeAddC: '', recipeAddF: '', recipeAddKcal: '', recipeAddKj: '',
      recipeAddIngredients: '', recipeAddMethod: '', recipeAddError: null,
      recipeScanBusy: false, recipeScanError: null,
      recipeAddPhotoDataUrl: null,
    });
  }
  // Real jackets for the shelf's books. Same shape as refreshRecipePhotos:
  // fetched through the server (which caches, so this is one network trip per
  // book ever), and a miss simply leaves the generated cover in place.
  refreshBookCovers(items) {
    const conn = getConnection();
    if (!conn) return;
    for (const it of items || []) {
      // a book has a jacket; a video has the frame it actually opens on.
      // Both land in the same slot, because the shelf only cares that a
      // source has REAL art rather than a generated stand-in.
      const wants = it.kind === 'book' && it.title ? 'jacket'
        : it.url ? 'poster' : null;
      if (!wants) continue;
      if (this.state.liveBookCoverUrls[it.id] !== undefined) continue; // done, or known-missing
      if (!this.bookCoverTried) this.bookCoverTried = new Set();
      if (this.bookCoverTried.has(it.id)) continue;
      this.bookCoverTried.add(it.id);
      const fetching = wants === 'jacket'
        ? api.bookCoverBlobUrl(conn, it.title, it.author)
        : api.sourcePosterBlobUrl(conn, it.url);
      fetching.then((url) => {
        // null is a REAL answer ("no art exists") — store it so the shelf
        // stops asking, and so the generated cover stands permanently
        this.setState((s) => ({ liveBookCoverUrls: { ...s.liveBookCoverUrls, [it.id]: url || null } }));
      }).catch(() => {});
    }
  }
  // Only the photos not already on screen at their version are asked for,
  // and those come from the phone's own copy first (artCache.js). Before
  // this every refresh downloaded all 60 again (19 Dec: 5,534 in a day).
  refreshRecipePhotos(recipes) {
    const conn = getConnection();
    if (!conn) return;
    const shown = (this.recipePhotoShown ||= {});
    const asking = (this.recipePhotoAsking ||= new Set());
    // on screen = shown at that version AND still drawn (a disconnect clears
    // the pictures, and they must come back from the phone's copy)
    const onScreen = Object.fromEntries(Object.entries(shown).filter(([id]) => this.state.liveRecipePhotoUrls[id]));
    for (const { id, v } of photosToAsk(recipes, onScreen)) {
      const key = `${id}|${v}`;
      if (asking.has(key)) continue;
      asking.add(key);
      api.recipePhotoBlobUrl(conn, id, v).then((url) => {
        if (!url) return;
        if (v) shown[id] = v;
        this.showRecipePhoto(id, url);
      }).catch(() => {}).finally(() => asking.delete(key));
    }
    // once a launch: the old copy of a photo replaced on the Mac goes
    if (!this.recipePhotosPruned && recipes?.some((r) => r.photoV)) {
      this.recipePhotosPruned = true;
      pruneRecipePhotos(recipes).catch(() => {});
    }
  }
  // the old picture is let go a minute later, never while it may still be
  // drawn (an <img> mid-swap to the new one)
  showRecipePhoto(id, url) {
    this.setState((s) => {
      const prev = s.liveRecipePhotoUrls[id];
      if (prev && prev !== url) setTimeout(() => URL.revokeObjectURL(prev), 60_000);
      return { liveRecipePhotoUrls: { ...s.liveRecipePhotoUrls, [id]: url } };
    });
  }
  readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }
  // Shrink an image to the model's vision sweet spot (≤~1568px long edge) before
  // upload. Claude downscales past this server-side regardless, so there's no
  // accuracy cost — but a multi-MB Instagram screenshot becomes a few hundred KB,
  // and the slow leg (phone → Tailscale) shrinks with it. Falls back to the raw
  // file if anything about canvas encoding fails — a speedup must never cost a scan.
  // ATTACH photos or a short video to the next question — Nova's or the
  // Coach's. Images are downscaled like every other photo path; a video is
  // sent as-is (the server extracts stills). Nothing is sent until he asks.
  attachFiles(fileList) {
    const files = Array.from(fileList || []).slice(0, 6);
    if (!files.length) return;
    const tooBig = files.find((f) => f.size > 25 * 1024 * 1024);
    if (tooBig) { this.toastMsg(`${tooBig.name} is over 25MB`); return; }
    this.setState({ attachBusy: true });
    Promise.all(files.map(async (f) => {
      const isVideo = /^video\//.test(f.type || '');
      // A DOCUMENT (1 Oct, every door): a PDF or a text file rides the turn as
      // it is — the server stores it and Nova reads it with the Read tool
      const isDoc = /^(?:application\/pdf|text\/(?:plain|markdown|csv)|application\/json)$/.test(f.type || '') || /\.(?:pdf|txt|md|csv|json)$/i.test(f.name || '');
      if (isDoc) {
        const raw = await this.readFileAsDataUrl(f);
        // some browsers type a .md as octet-stream: name it by its extension
        const ext = (String(f.name || '').match(/\.(pdf|txt|md|csv|json)$/i) || [])[1]?.toLowerCase();
        const mime = { pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json' }[ext] || f.type;
        const dataUrl = raw ? raw.replace(/^data:[^;,]*(;charset=[\w-]+)?;base64,/, `data:${mime};base64,`) : '';
        return dataUrl ? { name: f.name, kind: 'file', dataUrl, thumb: null } : null;
      }
      const dataUrl = isVideo ? await this.readFileAsDataUrl(f) : await this.downscaleImageFile(f);
      return dataUrl ? { name: f.name, kind: isVideo ? 'video' : 'image', dataUrl, thumb: isVideo ? null : dataUrl } : null;
    })).then((items) => {
      this.setState((s) => ({ attachBusy: false, pendingAttach: [...s.pendingAttach, ...items.filter(Boolean)].slice(0, 6) }));
    }).catch((e) => { this.setState({ attachBusy: false }); this.toastMsg('Could not read that file: ' + e.message); });
  }
  removePendingAttach(i) { this.setState((s) => ({ pendingAttach: s.pendingAttach.filter((_, k) => k !== i) })); }
  // upload what is pending, hand back the id (or null when nothing pending)
  // NOVA'S EYES (8 Nov 2026, lib/see.js): one camera frame to the Mac
  seeFrame(body) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('the Mac is not reachable'));
    return api.see(conn, body);
  }
  cameraState() { const conn = getConnection(); return conn ? api.cameraState(conn) : Promise.resolve({ live: false }); }
  cameraFrameBlob() { const conn = getConnection(); return conn ? api.cameraFrameBlob(conn) : Promise.resolve(null); }
  beamFrame(image) { const conn = getConnection(); return conn ? api.cameraFrame(conn, image) : Promise.reject(new Error('the Mac is not reachable')); }
  cameraSignal(body) { const conn = getConnection(); return conn ? api.cameraSignal(conn, body) : Promise.reject(new Error('the Mac is not reachable')); }
  cameraSignalRead(role, since) { const conn = getConnection(); return conn ? api.cameraSignalRead(conn, role, since) : Promise.resolve({ seq: since, candidates: [] }); }
  async flushAttachments(conn) {
    const pending = this.state.pendingAttach;
    if (!pending.length) return null;
    const r = await api.attach(conn, pending.map((p) => p.dataUrl));
    this.setState({ pendingAttach: [] });
    const failed = (r.items || []).filter((i) => i.error);
    if (failed.length) this.toastMsg('A video could not be read into frames — Nova will say so');
    return r.id;
  }
  // Shrink an image to the model's vision sweet spot before upload, and — the
  // part that was missing (22 Sep 2026, "the camera option isn't always
  // working either to add or take a photo") — do it in a way that a photo
  // straight off an iPhone camera can actually survive.
  //
  // Three things were wrong for that file in particular:
  //
  //  1. `new Image()` + an object URL is the one decode path iOS will refuse
  //     for a fresh camera capture whose backing file it has already released.
  //     `createImageBitmap(file)` reads the Blob directly, decodes off the
  //     main thread, and handles HEIC, which is what his camera writes by
  //     default. It is tried first now, with the <img> path kept beneath it.
  //  2. A photo already under the long edge took the `fallback()` branch — the
  //     RAW read. A 12MP HEIC is then base64'd whole into memory and posted at
  //     something like 4MB. Under-size now means re-encode without resizing,
  //     which is the same pixels at a tenth of the bytes.
  //  3. Every failure resolved to '' and was silently dropped by the caller's
  //     filter, so a photo that did not land looked exactly like a photo he
  //     had not taken. It still resolves '' — five call sites depend on that —
  //     but the food path now counts the blanks and says so.
  async downscaleImageFile(file, maxEdge = 1568) {
    if (!file) return '';
    if (!/^image\//.test(file.type || '')) return this.readFileAsDataUrl(file).catch(() => '');

    const encode = (src, w, h) => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w));
      canvas.height = Math.max(1, Math.round(h));
      canvas.getContext('2d').drawImage(src, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', 0.85);
    };
    const fit = (w, h) => { const s = Math.max(w, h) > maxEdge ? maxEdge / Math.max(w, h) : 1; return [w * s, h * s]; };

    // 1 — the Blob, decoded directly. No object URL to be released underneath us.
    if (typeof createImageBitmap === 'function') {
      let bmp = null;
      try {
        bmp = await createImageBitmap(file);
        return encode(bmp, ...fit(bmp.width, bmp.height));
      } catch { /* fall through to the <img> path */ }
      finally { try { bmp?.close?.(); } catch { /* not every engine has close */ } }
    }

    // 2 — the classic path, for an engine without createImageBitmap
    const viaImg = await new Promise((resolve) => {
      let url = '';
      try { url = URL.createObjectURL(file); } catch { resolve(''); return; }
      const img = new Image();
      const done = (out) => { try { URL.revokeObjectURL(url); } catch { /* already gone */ } resolve(out); };
      img.onload = () => { try { done(encode(img, ...fit(img.width, img.height))); } catch { done(''); } };
      img.onerror = () => done('');
      img.src = url;
    });
    if (viaImg) return viaImg;

    // 3 — nothing could decode it. Send the bytes as they are rather than
    // nothing at all: the model may still read a format this browser cannot.
    return this.readFileAsDataUrl(file).catch(() => '');
  }
  onRecipeAddPhotoFile(fileList) {
    const file = fileList && fileList[0];
    if (!file) return;
    this.readFileAsDataUrl(file).then((dataUrl) => this.setState({ recipeAddPhotoDataUrl: dataUrl }));
  }
  onRecipePhotoFile(recipeId, fileList) {
    const conn = getConnection();
    const file = fileList && fileList[0];
    if (!conn || !file) return;
    this.setState((s) => ({ recipePhotoUploadBusy: { ...s.recipePhotoUploadBusy, [recipeId]: true } }));
    this.readFileAsDataUrl(file)
      .then((dataUrl) => api.addRecipePhoto(conn, recipeId, dataUrl))
      .then(() => api.recipePhotoBlobUrl(conn, recipeId))
      .then((url) => {
        // the next list carries this photo's new version, and fetches it once
        if (this.recipePhotoShown) delete this.recipePhotoShown[recipeId];
        if (url) this.showRecipePhoto(recipeId, url);
        this.setState((s) => ({ recipePhotoUploadBusy: { ...s.recipePhotoUploadBusy, [recipeId]: false } }));
        this.toastMsg('Photo saved ✓');
      })
      .catch((e) => {
        this.setState((s) => ({ recipePhotoUploadBusy: { ...s.recipePhotoUploadBusy, [recipeId]: false } }));
        this.toastMsg('Could not save photo: ' + e.message);
      });
  }
  closeAddRecipe() {
    this.stopPoll('recipeScan');
    this.setState({ recipeAddOpen: false });
  }
  setRecipeAddKj(e) {
    const kj = e.target.value;
    const kjNum = parseFloat(kj);
    // Australian labels often only list kJ — 1 kcal = 4.184 kJ.
    this.setState((s) => ({
      recipeAddKj: kj,
      recipeAddKcal: Number.isNaN(kjNum) ? s.recipeAddKcal : String(Math.round(kjNum / 4.184)),
    }));
  }
  submitAddRecipe() {
    const conn = getConnection();
    if (!conn) return;
    const st = this.state;
    const name = st.recipeAddName.trim();
    const ingredients = st.recipeAddIngredients.split('\n').map((s) => s.trim()).filter(Boolean);
    const method = st.recipeAddMethod.split('\n').map((s) => s.trim()).filter(Boolean);
    const macros = { p: parseFloat(st.recipeAddP), c: parseFloat(st.recipeAddC), f: parseFloat(st.recipeAddF), kcal: parseFloat(st.recipeAddKcal) };
    if (!name || [macros.p, macros.c, macros.f, macros.kcal].some((n) => Number.isNaN(n))) {
      this.setState({ recipeAddError: 'Fill in a name and all four macros.' });
      return;
    }
    this.setState({ recipeAddBusy: true, recipeAddError: null });
    const pendingPhoto = st.recipeAddPhotoDataUrl;
    // No ingredients/method → a macro-only "quick" recipe (e.g. a snack promoted
    // from a scan). Otherwise a full recipe. Both write to the vault collection.
    const macroOnly = !ingredients.length && !method.length;
    const save = macroOnly
      ? api.addQuickRecipe(conn, { name, category: st.recipeAddCategory, makes: st.recipeAddMakes.trim() || undefined, macros })
      : api.addRecipe(conn, { name, category: st.recipeAddCategory, makes: st.recipeAddMakes.trim() || undefined, macros, ingredients, method });
    save
      .then(({ recipe }) => (pendingPhoto ? api.addRecipePhoto(conn, recipe.id, pendingPhoto) : Promise.resolve()))
      .then(() => {
        this.setState({ recipeAddOpen: false, recipeAddBusy: false, recipeAddPhotoDataUrl: null });
        this.toastMsg(`${name} added ✓ — saved to Obsidian too`);
        this.refreshLiveData();
      })
      .catch((e) => {
        if (isOfflineError(e)) {
          this.setState({ recipeAddOpen: false, recipeAddBusy: false, recipeAddPhotoDataUrl: null });
          // the photo can't ride along (storage quota) — the recipe itself queues
          this.enqueueOutbox('recipe', name, { macroOnly, name, category: st.recipeAddCategory, makes: st.recipeAddMakes.trim() || undefined, macros, ingredients, method });
          if (pendingPhoto) this.toastMsg('Recipe queued — re-add the photo once Nova reconnects');
          return;
        }
        this.setState({ recipeAddBusy: false, recipeAddError: e.message });
      });
  }
  onRecipeScanFiles(fileList) {
    const conn = getConnection();
    if (!conn) return;
    const files = Array.from(fileList || []).slice(0, 4);
    if (!files.length) return;
    this.setState({ recipeScanBusy: true, recipeScanError: null });
    Promise.all(files.map((f) => this.downscaleImageFile(f)))
      .then((images) => api.scanRecipe(conn, images.filter(Boolean)))
      .then(({ jobId }) => {
        this.startPoll('recipeScan', () => api.scanRecipeJob(conn, jobId), {
          intervalMs: 800, // OCR-shaped scans finish fast — don't sit on the result for 2s
          onReady: (job) => {
            const r = job.result;
            this.setState({
              recipeScanBusy: false, recipeScanError: null,
              recipeAddName: r.name || '', recipeAddCategory: r.category || 'CORE DAILY MEALS',
              recipeAddMakes: r.makes || '',
              recipeAddP: r.macros?.p != null ? String(r.macros.p) : '',
              recipeAddC: r.macros?.c != null ? String(r.macros.c) : '',
              recipeAddF: r.macros?.f != null ? String(r.macros.f) : '',
              recipeAddKcal: r.macros?.kcal != null ? String(r.macros.kcal) : '',
              recipeAddKj: '',
              recipeAddIngredients: (r.ingredients || []).join('\n'),
              recipeAddMethod: (r.method || []).join('\n'),
            });
            this.toastMsg('Photo analyzed — check the fields below before saving');
          },
          onError: (msg) => this.setState({ recipeScanBusy: false, recipeScanError: msg }),
        });
      })
      .catch((e) => {
        this.setState({ recipeScanBusy: false, recipeScanError: e.message });
      });
  }
  // A RECIPE IS A PAGE, so it gets a history entry of its own. Without one
  // the back swipe went back a TAB underneath it and left it open (his
  // recording, 25 Sep). Same URL: only the entry's state says "recipe".
  openRecipe(id, servings = 1) {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'recipe') window.history.replaceState({ ...st, recipeId: id }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'recipe', recipeId: id }, '');
    }
    this.recipeTransition(() => this.setState({
      openRecipeId: id, servings, recipeChat: [], recipeInput: '',
      recipeAltSelected: null, recipeTweakInput: '', recipeTweakBusy: false,
      recipeTweakError: null, recipeTweakPreview: null, recipeTweakPhotos: [],
      recipeRemovals: [], recipeRemovalPrompt: false,
      recipeRenameAltId: null, recipeRenameValue: '', recipeRenameError: null,
      productSheet: null, productReceipt: null, shopReceipt: null,
    }));
    this.loadRecipeLineProducts(id);
  }
  // HIS PRODUCTS IN THE RECIPE (mockup 109, 1 Nov 2026). Which lines carry
  // his product; one tap on a line opens the sheet; a product used recomputes
  // the recipe by code on the Mac and lands with a receipt and Undo.
  loadRecipeLineProducts(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    api.recipeProducts(conn, id).then((r) => { if (this.state.openRecipeId === id) this.setState({ recipeLineProducts: { id, lines: r.lines || {}, ingredients: r.ingredients || {}, moved: r.moved || null } }); }).catch(() => {});
  }
  // the line's product as the Mac last said (mockup 135): what it counts, where
  lineProductOf(recipeId, line) {
    const lp = this.state.recipeLineProducts;
    return lp?.id === recipeId ? lp.lines?.[lineKey(line)] || null : null;
  }
  loadProductPhoto(productId, { fresh = false } = {}) {
    const conn = getConnection();
    if (!conn || !productId || (!fresh && this.state.productPhotoUrls?.[productId])) return;
    api.productPhotoBlobUrl(conn, productId)
      .then((url) => { if (url) this.setState((s) => ({ productPhotoUrls: { ...(s.productPhotoUrls || {}), [productId]: url } })); })
      .catch(() => {});
  }
  openProductSheet(recipeId, line) {
    const conn = getConnection();
    if (!conn) return;
    // a line that counts his product opens ON it (mockup 135); a bare line asks which one
    const info = this.lineProductOf(recipeId, line);
    this.setState({ productSheet: { recipeId, line, stage: info ? 'current' : 'pick', scope: info?.scope === 'meal' ? 'meal' : 'all', viewer: null, matches: null, busy: false, error: null, results: [], query: '', read: null, form: { name: '', p: '', c: '', f: '', kcal: '' } } });
    if (info?.photo) this.loadProductPhoto(info.productId);
    api.products(conn, line).then((r) => this.setState((s) => (s.productSheet?.line === line ? { productSheet: { ...s.productSheet, matches: r.matches || [] } } : null))).catch(() => this.setState((s) => (s.productSheet ? { productSheet: { ...s.productSheet, matches: [] } } : null)));
  }
  closeProductSheet() { this.stopPoll('productLabel'); this.setState({ productSheet: null }); }
  productStage(stage) { this.setState((s) => (s.productSheet ? { productSheet: { ...s.productSheet, stage, error: null } } : null)); }
  patchProductSheet(patch) { this.setState((s) => (s.productSheet ? { productSheet: { ...s.productSheet, ...patch } } : null)); }
  // WHERE IT COUNTS (mockup 135's switch). On a meal with its own product,
  // Every recipe puts this meal back on his usual one at once (or, with no
  // usual yet, makes this one his usual: a meal with its own keeps its own
  // either way, his condition of 8 Dec). Otherwise the switch only says how
  // the next product chosen applies.
  productScope(v) {
    const ps = this.state.productSheet;
    if (!ps || ps.busy) return;
    const info = this.lineProductOf(ps.recipeId, ps.line);
    if (info?.scope === 'meal' && v === 'all') {
      const usual = this.state.recipeLineProducts?.ingredients?.[info.ingredient]?.usual || null;
      this.patchProductSheet({ scope: 'all' });
      this.linkProductTo(usual ? usual.id : info.productId, usual ? 'usual' : 'all', { keepSheet: true });
      if (usual) this.loadProductPhoto(usual.id);
      return;
    }
    this.patchProductSheet({ scope: v === 'meal' ? 'meal' : 'all', error: null });
  }
  // a number on the card was wrong: the read form, filled with what is kept;
  // saving makes a corrected product that keeps the photo
  productCorrect() {
    const ps = this.state.productSheet;
    const info = ps && this.lineProductOf(ps.recipeId, ps.line);
    if (!info) return;
    this.patchProductSheet({ stage: 'label', labelJob: null, replaces: info.productId, photoFrom: info.photo ? info.productId : null, read: { name: info.product, per100: { ...info.per100 }, servingGrams: null, question: '', cells: info.cells || null }, error: null });
  }
  // a product chosen (his, or just read, found or typed): link it, recompute
  useProduct(productId) {
    const ps = this.state.productSheet;
    if (!ps) return;
    this.linkProductTo(productId, ps.scope === 'meal' ? 'meal' : 'all');
  }
  linkProductTo(productId, scope, { keepSheet = false } = {}) {
    const conn = getConnection();
    const ps = this.state.productSheet;
    if (!conn || !ps || !productId) return;
    this.patchProductSheet({ busy: true, error: null });
    api.recipeProductLink(conn, ps.recipeId, ps.line, productId, scope)
      .then((r) => {
        haptic('commit');
        // 8 Dec: a product is his for the INGREDIENT, in every recipe and
        // version; the receipt says where it reached, as the Mac reports it
        const was = r.was ? ` Was ${r.was.p} g protein, ${Math.round(r.was.kcal)} kcal.` : '';
        const versions = (r.versions || []).filter((v) => v.altId && v.status === 'move').length;
        const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
        const here = `Recalculated from your products${versions ? `, with ${plural(versions, 'version')}` : ''}.${was}`;
        const away = r.jobId ? ` Now updating ${plural((r.others || []).length, 'other recipe')} with ${r.key}.` : '';
        this.setState((s) => ({
          productSheet: keepSheet && s.productSheet ? { ...s.productSheet, busy: false, stage: 'current', viewer: null } : null,
          productReceipt: { id: ps.recipeId, text: `${here}${away}`, recordId: r.recordId },
          liveRecipes: (s.liveRecipes || []).map((x) => (x.id === ps.recipeId ? { ...x, macros: r.macros } : x)),
        }));
        this.loadRecipeLineProducts(ps.recipeId);
        // from the editor (mockup 141): it counts again, and boxes still
        // holding the numbers the recipe just moved from take the new ones
        if (this.state.recipeEdit?.recipeId === ps.recipeId) {
          if (r.was && r.macros) {
            this.setState((s) => {
              const e = s.recipeEdit;
              if (!e) return null;
              const same = ['p', 'c', 'f', 'kcal'].every((k) => Number(e[k]) === Number(r.was[k]));
              return same ? { recipeEdit: { ...e, p: String(r.macros.p), c: String(r.macros.c), f: String(r.macros.f), kcal: String(r.macros.kcal) } } : null;
            });
          }
          this.countRecipeEdit();
        }
        const reload = () => api.recipes(conn).then((d) => { if (d?.recipes?.length) this.setState({ liveRecipes: d.recipes }); }).catch(() => {});
        reload();
        if (r.jobId) {
          this.startPoll('productApply', () => api.productApplyJob(conn, r.jobId), {
            intervalMs: 2000,
            onReady: (j) => {
              const n = new Set((j.result?.updated || []).map((u) => u.id)).size;
              const left = new Set((j.result?.skipped || []).map((x) => x.id)).size;
              const said = j.result?.stopped ? ' Stopped: the choice was undone.' : ` ${n ? `${plural(n, 'other recipe')} updated` : 'No other recipe needed a change'}${left ? `; ${plural(left, 'recipe')} left as written` : ''}.`;
              this.setState((s) => (s.productReceipt?.recordId === r.recordId ? { productReceipt: { ...s.productReceipt, text: `${here}${said}` } } : null));
              reload();
            },
            onError: () => {},
          });
        }
      })
      .catch((e) => this.patchProductSheet({ busy: false, error: e.message || 'That did not save', ...(keepSheet ? { scope: 'meal' } : {}) }));
  }
  // a new product from what he gave (read off a label, found, or typed), then used
  saveAndUseProduct(product, source) {
    const conn = getConnection();
    const ps = this.state.productSheet;
    if (!conn || !ps) return;
    this.patchProductSheet({ busy: true, error: null });
    // the label photo it was read from is kept with it, and where its numbers
    // sat (8 Dec); `replaces` is the product he photographed again or corrected
    const labelJob = source === 'label' ? ps.labelJob || null : null;
    api.productSave(conn, { name: product.name, per100: product.per100, servingGrams: product.servingGrams ?? null, source, labelJob, cells: product.cells || null, replaces: ps.replaces || null, photoFrom: ps.photoFrom || null })
      .then((r) => {
        if (r.same) {
          // the product he already had: every recipe keeps it, and it gains the photo
          haptic('commit');
          this.patchProductSheet({ busy: false, stage: 'current', read: null, replaces: null, photoFrom: null, labelJob: null });
          this.loadRecipeLineProducts(ps.recipeId);
          this.loadProductPhoto(r.product.id, { fresh: true });
          return;
        }
        this.patchProductSheet({ replaces: null, photoFrom: null });
        this.useProduct(r.product.id);
      })
      .catch((e) => this.patchProductSheet({ busy: false, error: e.message || 'That did not save' }));
  }
  async readProductLabel(files) {
    const conn = getConnection();
    const file = files && files[0];
    if (!conn || !file) return;
    this.patchProductSheet({ stage: 'label', busy: true, error: null, read: null });
    try {
      const image = await this.downscaleImageFile(file);
      const { jobId } = await api.productLabel(conn, image);
      this.patchProductSheet({ labelJob: jobId });
      this.startPoll('productLabel', () => api.productLabelJob(conn, jobId), {
        intervalMs: 1200,
        onReady: (j) => {
          const r = j.result;
          if (!r?.per100) { this.patchProductSheet({ busy: false, error: j.error || 'The label could not be read. Try again with the whole panel in frame.' }); return; }
          this.patchProductSheet({ busy: false, read: { name: r.name || '', per100: r.per100, servingGrams: r.servingGrams ?? null, cells: r.cells || null, question: r.confidence === 'low' ? r.question : '' } });
        },
        onError: (msg) => this.patchProductSheet({ busy: false, error: msg }),
      });
    } catch (e) { this.patchProductSheet({ busy: false, error: e.message || 'The photo could not be sent' }); }
  }
  searchProducts() {
    const conn = getConnection();
    const q = String(this.state.productSheet?.query || '').trim();
    if (!conn || !q) return;
    this.patchProductSheet({ busy: true, error: null });
    api.productSearch(conn, q)
      .then((r) => this.patchProductSheet({ busy: false, results: r.results || [], searched: q }))
      .catch((e) => this.patchProductSheet({ busy: false, error: e.message || 'Search did not answer' }));
  }
  // `recordId`: a choice made on ANOTHER recipe's page (mockup 141 frame 5,
  // "Your mince label now counts in…"), which has no receipt in memory here
  undoProductLink(recipeId, recordId = null) {
    const rec = this.state.productReceipt || { id: recipeId, recordId };
    const conn = getConnection();
    const rid = recordId || rec?.recordId;
    if (!conn || !rid) return;
    api.inboxUndo(conn, rid)
      .then(() => {
        this.setState({ productReceipt: null });
        // the recipe's numbers as the Mac now has them
        api.recipes?.(conn).then((d) => { if (d?.recipes) this.setState({ liveRecipes: d.recipes }); }).catch(() => {});
        this.loadRecipeLineProducts(recipeId);
      })
      .catch((e) => this.setState({ productReceipt: { ...rec, id: recipeId, lead: null, tone: null, text: `Undo did not go through: ${e.message}` } }));
  }
  // On its own entry, closing IS going back: popH closes it, and no dead
  // entry is left behind for the next swipe to spend itself on.
  closeRecipe() {
    this.stopPoll('recipeTweak');
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'recipe') { window.history.back(); return; }
    this.recipeTransition(() => this.setState(RECIPE_CLOSED));
  }
  // THE RECIPE'S OWN MOVE (9 Oct 2026, the motion audit's budget fixes).
  // Under `summary` the recipe is a sheet (RecipeSheet) that rises and falls
  // by itself and carries no shared name, so the view transition around it
  // morphed nothing and cost a synchronous first render (flushSync) for its
  // snapshot: 52 to 59 ms frames at 4x. It is a plain setState there. The
  // cupertino overlay keeps the card-into-page morph it was built for.
  recipeTransition(fn) {
    if (this.state.novaStyle === 'summary') fn();
    else this.withTransition(fn);
  }
  // popstate's half: leaving the recipe's entry closes it; returning to one
  // (a browser's Forward) reopens it
  recipeFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'recipe';
    if (!onEntry && this.state.openRecipeId) { this.stopPoll('recipeTweak'); return RECIPE_CLOSED; }
    if (onEntry && !this.state.openRecipeId && st.recipeId) return { openRecipeId: st.recipeId };
    return {};
  }
  // EDIT PINNED (the summary Home, P2-B) gets a history entry of its own for
  // the recipe's reason: the back swipe must close the sheet, not go back a
  // tab underneath it. Same URL; only the entry's state says "pinned".
  openPinnedEdit() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'pinned') window.history.replaceState({ ...st }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'pinned' }, '');
    }
    this.setState({ pinnedEditOpen: true });
  }
  // On its own entry, closing IS going back; popH does the closing.
  closePinnedEdit() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'pinned') { window.history.back(); return; }
    this.setState({ pinnedEditOpen: false });
  }
  // popstate's half: leaving the sheet's entry closes it, returning reopens it
  pinnedFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'pinned';
    if (!onEntry && this.state.pinnedEditOpen) return { pinnedEditOpen: false };
    if (onEntry && !this.state.pinnedEditOpen) return { pinnedEditOpen: true };
    return {};
  }
  // THE FUEL EDIT SHEET (3 Oct 2026, "edit the bottom section of fuel like I
  // can for the home screen"): the same sheet and the same history level as
  // Pinned, so the back swipe closes it rather than leaving Fuel under it.
  openFuelCardsEdit() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'fuelCards') window.history.replaceState({ ...st }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'fuelCards' }, '');
    }
    this.setState({ fuelCardsEditOpen: true });
  }
  closeFuelCardsEdit() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'fuelCards') { window.history.back(); return; }
    this.setState({ fuelCardsEditOpen: false });
  }
  fuelCardsFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'fuelCards';
    if (!onEntry && this.state.fuelCardsEditOpen) return { fuelCardsEditOpen: false };
    if (onEntry && !this.state.fuelCardsEditOpen) return { fuelCardsEditOpen: true };
    return {};
  }
  // Order and switches persist at once; Fuel re-renders behind the sheet.
  setFuelCards(list) {
    saveFuelCards(list);
    this.setState({ fuelCards: list });
  }
  // THE COACH DOOR (summary Train, redesign variation A, 27 Sep): under the
  // `summary` style Coach is a sheet over the Train page, not a tab, and the
  // sheet is open exactly when trainTab is 'coach' — so every flow that
  // already "opens the Coach" (Discuss, a volume question, a plateau card, a
  // chat forward from another screen) opens the sheet with no change of its
  // own. It gets a history entry for the recipe's reason: the back swipe
  // closes it rather than going back a tab underneath it. The sheet asks for
  // its entry when it mounts, so the flows that open it by state alone get
  // one too. UI state only; nothing here writes.
  trainCoachEntry() {
    if (typeof window === 'undefined' || this.state.novaStyle !== 'summary') return;
    const st = window.history.state;
    if (st?.novaOverlay !== 'traincoach') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'traincoach' }, '');
  }
  openTrainCoach() {
    this.trainCoachEntry();
    this.setState({ trainTab: 'coach' });
  }
  // On its own entry, closing IS going back; popH does the closing.
  closeTrainCoach() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'traincoach') { window.history.back(); return; }
    this.setState({ trainTab: 'gym', ...TRAIN_COACH_CLOSED });
  }
  // popstate's half: leaving the sheet's entry closes it, returning reopens
  // it. Summary only — under the other styles trainTab is a real tab.
  trainCoachFromHistory() {
    if (this.state.novaStyle !== 'summary') return {};
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'traincoach';
    if (!onEntry && this.state.trainTab === 'coach') return { trainTab: 'gym', ...TRAIN_COACH_CLOSED };
    if (onEntry && this.state.trainTab !== 'coach') return { trainTab: 'coach' };
    return {};
  }
  // THE RECIPES LIST (summary Fuel, mockup 59 A · 2) is a page pushed over
  // Fuel on the same URL: its own history entry, so the edge swipe and the
  // browser's Back return to Fuel rather than leaving the tab.
  openFuelRecipes() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaView !== 'fuelRecipes') window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'fuelRecipes' }, '');
    }
    // the page slides in from the right and starts at its top (playPageMove)
    this.setState({ fuelView: 'recipes' });
    if (this.state.recipeFilter === 'Recent') this.loadRecipesRecent();
  }
  // On its own entry, closing IS going back; popH does the closing.
  closeFuelRecipes() {
    if (typeof window !== 'undefined' && ['fuelRecipes', 'fuelCheckin'].includes(window.history.state?.novaView) && window.history.state?.novaOverlay == null) { window.history.back(); return; }
    this.setState({ fuelView: null });
  }
  // THE MONDAY CHECK-IN (mockup 136, approved 13 Dec 2026): a page pushed
  // over Fuel like Recipes, its own history entry, read fresh as it opens.
  openFuelCheckin() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaView !== 'fuelCheckin') window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'fuelCheckin' }, '');
    }
    this.setState({ fuelView: 'checkin' });
    this.loadFuelCheckin({ force: true });
  }
  // from Home's card: Fuel first, then the page over it
  openCheckinFromHome() {
    this.navigate('recipes');
    let tries = 0;
    const go = () => {
      if (this.state.screen === 'recipes') this.openFuelCheckin();
      else if (++tries < 40) setTimeout(go, 25);
    };
    setTimeout(go, 0);
  }
  dismissGuide(key) {
    this.setState((s) => ({ guidesSeen: markGuideSeen(key, s.guidesSeen || []) }));
  }
  loadFuelCheckin({ force = false } = {}) {
    const conn = getConnection();
    if (!conn) return Promise.resolve(null);
    const fresh = this.fuelCheckinAt && Date.now() - this.fuelCheckinAt < 10 * 60 * 1000;
    if (!force && fresh && this.state.fuelCheckin) return Promise.resolve(this.state.fuelCheckin);
    // a plain read joins the one in flight; a forced read (after his answer)
    // starts its own, and only the newest request's answer is kept, so a slow
    // read from before his answer can never land over it
    if (this.fuelCheckinLoading && !force) return this.fuelCheckinLoading;
    if (!this.state.fuelCheckin) this.setState({ fuelCheckinState: 'loading' });
    const seq = (this.fuelCheckinSeq = (this.fuelCheckinSeq || 0) + 1);
    const req = api.fuelCheckin(conn)
      .then((data) => {
        if (seq !== this.fuelCheckinSeq) return data;
        this.fuelCheckinAt = Date.now();
        this.setState({ fuelCheckin: data, fuelCheckinState: 'ready', fuelCheckinError: null });
        return data;
      })
      .catch((e) => {
        if (seq === this.fuelCheckinSeq) this.setState({ fuelCheckinState: this.state.fuelCheckin ? 'ready' : 'error', fuelCheckinError: e.message });
        return null;
      })
      .finally(() => { if (this.fuelCheckinLoading === req) this.fuelCheckinLoading = null; });
    this.fuelCheckinLoading = req;
    return req;
  }
  // his answer on a week that moves, on the inbox rails: yes applies the new
  // numbers, no declines, Undo takes either back; a retired card reopens
  checkinAnswer(id, kind) {
    const conn = getConnection();
    if (!conn || !id) return Promise.reject(new Error('offline'));
    const rec = this.state.fuelCheckin?.latest?.record;
    // Undo puts the card back to waiting, as the approved frame does: a yes
    // is undone first (his old numbers come back), then it reopens. His last
    // answer here is remembered, so an Undo never waits on the re-read.
    const saidYes = this.checkinSaid?.id === id ? this.checkinSaid.kind === 'approve' : rec?.id === id && rec.status === 'approved';
    // a yes he undid in the Inbox is not pending, so the server refuses an
    // answer to it: bring it back to waiting first
    const reopenFirst = rec?.id === id && rec.status === 'undone' && (kind === 'approve' || kind === 'discard');
    this.setState({ checkinBusy: true });
    const finish = () => {
      this.refreshInbox?.();
      return this.loadFuelCheckin({ force: true });
    };
    const run = async () => {
      if (kind === 'undo' && saidYes) {
        await api.inboxUndo(conn, id);
        // his old numbers are back: the memory of his yes is stale from here
        this.checkinSaid = null;
        api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
        try { await api.inboxReopen(conn, id); } catch (e) {
          await finish();
          this.toastFail(`Your old numbers are back, but the card could not reopen: ${plainCause(e)}`);
          return null;
        }
        return finish();
      }
      if (reopenFirst) await api.inboxReopen(conn, id);
      if (kind === 'approve') await api.inboxApprove(conn, id);
      else if (kind === 'discard') await api.inboxDiscard(conn, id);
      else if (kind === 'reopen') await api.inboxReopen(conn, id);
      else await api.inboxReopen(conn, id);
      this.checkinSaid = kind === 'approve' || kind === 'discard' ? { id, kind } : null;
      if (kind === 'approve' || kind === 'undo') api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
      return finish();
    };
    return run()
      .catch(async (e) => {
        // whatever landed, the page shows the server's word, not a guess
        if (reopenFirst) await this.loadFuelCheckin({ force: true });
        this.toastFail(`Could not ${kind === 'approve' ? 'change your numbers' : kind === 'discard' ? 'turn it down' : 'undo'}: ${e.message}`);
        throw e;
      })
      .finally(() => this.setState({ checkinBusy: false }));
  }
  // THE BODY MAP (mockup 137): a tapped muscle's sheet is UI state only
  openBodyPart(muscle) { this.setState({ bodyPart: muscle || null }); }
  closeBodyPart() { this.setState({ bodyPart: null }); }
  // his answer on reading the chest as upper and mid, on the inbox rails:
  // yes or no files a record (server/lib/muscleParts.js), Undo takes it back.
  // The answer shows at once; the server's word replaces it when it lands.
  bodyPartsAnswer(muscle, answer) {
    const conn = getConnection();
    if (!conn) { this.toastFail('Could not save that: Nova is offline'); return Promise.resolve(); }
    const prev = this.state.bodyPartsLocal || {};
    const without = (s) => { const next = { ...(s.bodyPartsLocal || {}) }; delete next[muscle]; return next; };
    // the server's own word: the overview read again, with his local answer dropped.
    // Never throws; null when the read failed (and then nothing is changed).
    const reread = () => api.trainOverview(conn)
      .then((r) => { this.setState((s) => ({ liveTrainOverview: r, bodyPartsLocal: without(s) })); return r; })
      .catch(() => null);
    const revert = () => this.setState({ bodyPartsLocal: prev });
    if (answer === 'undo') {
      const id = (prev[muscle] || this.state.liveTrainOverview?.muscleParts?.[muscle])?.recordId;
      if (!id) return Promise.resolve();
      this.setState({ bodyPartsBusy: true, bodyPartsLocal: { ...prev, [muscle]: { answer: null } } });
      return api.inboxUndo(conn, id)
        .then(() => { this.refreshInbox?.(); return reread(); }) // a failed re-read leaves his Undo showing: it did land
        .catch(async (e) => {
          // a write that timed out on the phone may have saved: ask the server before reverting
          const r = await reread();
          if (r && !r.muscleParts?.[muscle]?.answer) { this.refreshInbox?.(); return; }
          if (!r) revert();
          this.toastFail(`Could not undo: ${plainCause(e)}`);
        })
        .finally(() => this.setState({ bodyPartsBusy: false }));
    }
    this.setState({ bodyPartsBusy: true, bodyPartsLocal: { ...prev, [muscle]: { answer, recordId: null } } });
    return api.trainParts(conn, { muscle, answer })
      .then((r) => {
        this.setState((s) => ({
          liveTrainOverview: s.liveTrainOverview ? { ...s.liveTrainOverview, muscleParts: r.parts || {} } : s.liveTrainOverview,
          bodyPartsLocal: without(s),
        }));
        this.refreshInbox?.();
      })
      .catch(async (e) => {
        // it may have saved before the phone gave up: read the truth first
        const r = await reread();
        if (r && r.muscleParts?.[muscle]?.answer === answer) { this.refreshInbox?.(); return; }
        if (!r) revert();
        this.toastFail(`Could not ${answer === 'yes' ? 'split the chest' : 'keep the chest as one'}: ${plainCause(e)}`);
      })
      .finally(() => this.setState({ bodyPartsBusy: false }));
  }
  viewFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const want = fuelViewOf(st);
    // the Fuel page's Edit sheet is the other history level over Fuel
    // the Money page's sheet and pushed page are its other two levels (10 Oct 2026)
    return { ...wishlistFromHistory(this), ...this.settingsFromHistory(), ...codeFromHistory(this, screenFromHash()), ...((this.state.fuelView || null) === want ? {} : { fuelView: want }), ...this.trainPageFromHistory(), ...this.briefingReadFromHistory(), ...this.fuelCardsFromHistory(), ...this.moneyFromHistory(), ...stashFromHistory(this), ...this.shopFromHistory(), ...this.recipeNewFromHistory() };
  }
  // SETTINGS' PAGES (direction A, 7 Oct 2026). Each push is a history entry
  // carrying the whole path, so popstate restores exactly the page he was on
  // and the edge swipe (src/edgeBack.js) has somewhere to go back to. UI
  // state only; nothing here writes.
  openSettingsPage(id, lit = null) {
    const next = cleanPath([...(this.state.settingsPath || []), id]);
    if (next.length === (this.state.settingsPath || []).length) return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'settings', settingsPath: next }, '');
    }
    this.setState({ settingsPath: next, settingsLit: lit || null });
  }
  // On its own entry, closing IS going back; popH does the closing.
  closeSettingsPage() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    if (st?.novaView === 'settings' && (st.settingsPath || []).length) { window.history.back(); return; }
    this.setState((s) => ({ settingsPath: (s.settingsPath || []).slice(0, -1), settingsLit: null }));
  }
  settingsFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const want = screenFromHash() === 'settings' && st?.novaView === 'settings' ? cleanPath(st.settingsPath) : [];
    const have = this.state.settingsPath || [];
    if (want.length === have.length && want.every((p, i) => p === have[i])) return {};
    return { settingsPath: want, settingsLit: null };
  }
  // popstate's half for everything that is a history entry of its own over a
  // screen: Edit Pinned, the Coach sheet on the summary Train page, the
  // Recipes list over the summary Fuel page, the summary Inbox's report
  // and capture sheets, the Documents viewer, and the personal-best moment.
  // One helper, because server/test/edgeBack.test.js reads popH through a
  // short window.
  pagesFromHistory() {
    return { ...this.pinnedFromHistory(), ...this.trainCoachFromHistory(), ...this.viewFromHistory(), ...this.deeperReportFromHistory(), ...this.captureSheetFromHistory(), ...this.captureTagFromHistory(), ...this.documentsFromHistory(), ...this.recordFromHistory(), ...this.reviewSheetFromHistory(), ...this.programFromHistory() };
  }
  // (THE FULL-SCREEN NOVA's own history entry, 3 Oct 2026, is retired since
  // 29 Oct: the stage is the foot of the Nova page itself, src/NovaStage.jsx,
  // design/mockups/106-one-nova.html option A. An old 'novafocus' entry left
  // in his history is now just a step back on the same page.)
  // ---------- DOCUMENTS (28 Sep 2026) ----------
  // What Coach, Nova and the Leader wrote as a thing he can open. The list is
  // read when the Documents screen opens (never at boot); the viewer is a page
  // of its own with a history entry, for the recipe's reason — the back swipe
  // must close it, not go back a tab underneath it. Every write here is the
  // server's (pin, trash, restore on server/lib/artifacts.js), and the one
  // destructive one, Delete, is a move to the trash with an Undo.
  loadDocuments() {
    const conn = getConnection();
    if (!conn) { this.setState({ documents: { items: [], total: 0, offline: true } }); return; }
    api.artifacts(conn, { limit: 200 })
      .then(({ items = [], total } = {}) => {
        rememberArtifacts(items);
        this.setState({ documents: { items, total: Number.isFinite(total) ? total : items.length, loadedAt: Date.now() } });
      })
      .catch((e) => this.setState((s) => ({ documents: { items: s.documents?.items || [], total: s.documents?.total || 0, error: e.message } })));
  }
  // The typed search filters what is loaded at once; past two letters the
  // server is asked too (it can read the bodies), and its answer wins when it
  // lands for the words still in the box.
  searchDocuments(q) {
    const text = String(q ?? '');
    const query = text.trim();
    this.setState({ docQuery: text });
    clearTimeout(this.docSearchT);
    const conn = getConnection();
    if (!conn || query.length < 2) { if (this.state.docSearch) this.setState({ docSearch: null }); return; }
    this.docSearchT = setTimeout(() => {
      api.artifacts(conn, { q: query, limit: 100 })
        .then(({ items = [] } = {}) => { if (this.state.docQuery.trim() === query) this.setState({ docSearch: { q: query, items } }); })
        .catch(() => { /* the local filter still answers */ });
    }, 280);
  }
  openArtifact(id) {
    if (!id || typeof id !== 'string') return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'artifact') window.history.replaceState({ ...st, artifactId: id }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'artifact', artifactId: id }, '');
    }
    this.setState({ artifactOpenId: id });
  }
  // On its own entry, closing IS going back; popH does the closing.
  closeArtifact() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'artifact') { window.history.back(); return; }
    this.setState({ artifactOpenId: null });
  }
  // THE PORTAL (mockup 134, src/portal/): his Mac over whatever screen he is
  // on, its own history level, so back (and iOS's edge swipe) closes it.
  // `rect` is the card picture it grows out of, when it opened from one.
  openPortal({ stepId = null, rect = null } = {}) {
    if (this.state.demoMode) { this.toastMsg('Your Mac is not shown in demo mode.'); return; }
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'portal') window.history.replaceState({ ...st, portalStep: stepId }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'portal', portalStep: stepId }, '');
    }
    const r = rect ? { top: rect.top, left: rect.left, right: rect.right, bottom: rect.bottom } : null;
    this.setState({ portalOpen: { stepId, rect: r, at: Date.now() } });
  }
  closePortal() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'portal') { window.history.back(); return; }
    this.setState({ portalOpen: null });
    this.refreshMacSteps();
  }
  // leaving the portal's entry closes it; coming back to it does NOT reopen
  // a live connection to his Mac by itself
  portalFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    if (st?.novaOverlay !== 'portal' && this.state.portalOpen) { setTimeout(() => this.refreshMacSteps(), 0); return { portalOpen: null }; }
    return {};
  }
  // the waiting steps (lib/macSteps.js) and whether Screen Sharing is on:
  // read now and then, never while the app is hidden; quiet on failure
  async refreshMacSteps() {
    const conn = getConnection();
    if (!conn || this.state.demoMode || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
    try {
      const { steps } = await api.portalSteps(conn);
      const recent = (steps || []).filter((s) => s.status === 'waiting' || (s.doneAt && Date.now() - Date.parse(s.doneAt) < 6 * 3600_000));
      const waiting = recent.some((s) => s.status === 'waiting');
      const status = waiting ? await api.portalStatus(conn).catch(() => null) : this.state.portalStatus || null;
      this.setState({ macSteps: recent, portalStatus: status });
    } catch { /* the next read tries again */ }
  }
  // "show me my Mac" (mockup 134 frame 7): the portal with no step. Not at
  // the Mac itself, where it would only show the same screen.
  tryPortalVoice(q) {
    if (isMacDevice()) return false;
    if (!/^\s*(?:nova[,\s]+)?(?:(?:can you\s+)?(?:show|open|bring up|pull up)\s+(?:me\s+)?my mac|let me see my mac)\b[\s.!?]*$/i.test(String(q || ''))) return false;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }, { at: Date.now() + 1, who: 'nova', text: 'Here is your Mac.' }], orbInput: '' }));
    this.openPortal({});
    return true;
  }
  // popstate's half: leaving the viewer's entry closes it, returning reopens it
  documentsFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'artifact';
    if (!onEntry && this.state.artifactOpenId) return { artifactOpenId: null };
    if (onEntry && !this.state.artifactOpenId && st.artifactId) return { artifactOpenId: st.artifactId };
    return {};
  }
  // the list and the card cache agree about a document's pin at once; the
  // server's answer is the truth, and a refusal puts it back
  patchDocument(id, patch) {
    this.setState((s) => (s.documents ? { documents: { ...s.documents, items: s.documents.items.map((m) => (m.id === id ? { ...m, ...patch } : m)) } } : null));
  }
  pinArtifact(meta, pinned) {
    const conn = getConnection();
    if (!conn || !meta?.id) return Promise.resolve(null);
    this.patchDocument(meta.id, { pinned });
    rememberArtifacts([{ ...meta, pinned }]);
    return api.pinArtifact(conn, meta.id, pinned)
      .then((m) => { if (m?.id) { rememberArtifacts([m]); this.patchDocument(m.id, m); } return m; })
      .catch((e) => {
        this.patchDocument(meta.id, { pinned: !pinned });
        rememberArtifacts([{ ...meta, pinned: !pinned }]);
        notify({ title: pinned ? "Couldn't pin that" : "Couldn't unpin that", message: `${e.message}. Nothing changed.`, tone: 'warn' });
        return null;
      });
  }
  // Delete is a MOVE TO THE TRASH, undoable from the island for as long as it
  // shows; restore puts the file back and the row back where it was.
  trashArtifact(meta) {
    const conn = getConnection();
    if (!conn || !meta?.id) return;
    const before = this.state.documents?.items || null;
    this.setState((s) => ({
      artifactOpenId: s.artifactOpenId === meta.id ? null : s.artifactOpenId,
      documents: s.documents ? { ...s.documents, items: s.documents.items.filter((m) => m.id !== meta.id), total: Math.max(0, (s.documents.total || 1) - 1) } : s.documents,
    }));
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'artifact') window.history.back();
    api.trashArtifact(conn, meta.id)
      .then(() => {
        notify({
          id: `doc-trash:${meta.id}`, tone: 'info', title: 'Moved to the trash', message: meta.title || 'The document', duration: 6000,
          action: { label: 'Undo', run: () => this.restoreArtifact(meta) },
        });
      })
      .catch((e) => {
        if (before) this.setState((s) => ({ documents: s.documents ? { ...s.documents, items: before, total: before.length } : s.documents }));
        notify({ title: "Couldn't delete that", message: `${e.message}. It is still there.`, tone: 'warn' });
      });
  }
  restoreArtifact(meta) {
    const conn = getConnection();
    if (!conn || !meta?.id) return;
    api.restoreArtifact(conn, meta.id)
      .then((m) => {
        const back = m?.id ? m : meta;
        rememberArtifacts([back]);
        this.setState((s) => (s.documents && !s.documents.items.some((x) => x.id === back.id)
          ? { documents: { ...s.documents, items: [back, ...s.documents.items].sort((a, b) => String(b.created).localeCompare(String(a.created))), total: (s.documents.total || 0) + 1 } }
          : null));
        notify({ id: `doc-trash:${meta.id}`, tone: 'info', title: 'Restored', message: back.title || 'The document is back', duration: 3000 });
      })
      .catch((e) => notify({ title: "Couldn't restore that", message: `${e.message}. It is in the trash on your Mac.`, tone: 'warn' }));
  }
  // ASK ABOUT THIS: the right conversation, with the question framed and left
  // in the box for him to finish — Coach for a Coach document, Nova for the
  // rest. The vault path goes with it so the agent reads the same file.
  askAboutArtifact(meta) {
    if (!meta) return;
    const where = meta.path ? ` (${meta.path})` : '';
    const framed = `About the document “${meta.title || 'Untitled'}”${where}: `;
    const go = () => {
      if (meta.agent === 'coach') {
        // under `summary` the Coach is a sheet that takes its own history entry on mount
        this.navigate('workouts', { trainTab: 'coach', coachInput: framed });
      } else {
        this.navigate('voice', { orbInput: framed });
      }
    };
    // leave the viewer's own history entry first, then move — so the back
    // swipe from the chat returns to where he was, not to a closed viewer
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'artifact') { this.afterPop(go); window.history.back(); } else go();
  }
  // The Pinned order and switches persist straight away (src/pinned.js); the
  // tick re-renders Home behind the sheet, so each change shows as he makes it.
  setPinned(list) {
    savePinned(list);
    this.setState((s) => ({ pinnedTick: (s.pinnedTick || 0) + 1 }));
  }
  // Home's edit mode (the iPhone's jiggle): entered by holding any card,
  // left by Done, a tap on the page outside the cards, or leaving Home
  setHomeEditing(on) {
    if (!!this.state.homeEditing === !!on) return;
    this.setState({ homeEditing: !!on });
  }
  // The ✕-an-ingredient flow: marks collect, one save, a popup asks whether
  // it's today-only or a keepable alternative — then the existing tweak
  // pipeline recomputes macros and the existing save paths commit. The
  // model recalculates; code files; nothing changes until the choice.
  toggleIngredientRemoval(name) {
    this.setState((s) => ({
      recipeRemovals: s.recipeRemovals.includes(name)
        ? s.recipeRemovals.filter((n) => n !== name)
        : [...s.recipeRemovals, name],
    }));
  }
  confirmRemovalSave(mode, slotKey) {
    const conn = getConnection();
    const st = this.state;
    const removals = st.recipeRemovals;
    if (!conn || !st.openRecipeId || !removals.length) return;
    const request = `Remove ${removals.join(', ')}. Keep everything else identical and recompute the macros honestly.`;
    this.setState({ recipeRemovalPrompt: false, recipeTweakBusy: true, recipeTweakError: null, recipeTweakPreview: null });
    api.tweakRecipe(conn, st.openRecipeId, request)
      .then(({ jobId }) => {
        this.startPoll('recipeTweak', () => api.tweakRecipeJob(conn, jobId), {
          intervalMs: 2500,
          onReady: (job) => this.setState({ recipeTweakBusy: false, recipeTweakPreview: job.result, recipeRemovals: [] }, () => {
            this.saveRecipeTweak(mode === 'today' ? slotKey : undefined);
          }),
          onError: (msg) => this.setState({ recipeTweakBusy: false, recipeTweakError: msg }),
        });
      })
      .catch((e) => this.setState({ recipeTweakBusy: false, recipeTweakError: e.message }));
  }
  selectAlternate(altId) {
    // an open edit belongs to the variant it was started from — drop it
    this.setState({ recipeAltSelected: altId, recipeTweakPreview: null, recipeTweakError: null, recipeEdit: null, recipeEditError: null, recipeReceipt: null });
  }
  submitRecipeTweak(byVoice = false, said = null) {
    const conn = getConnection();
    const st = this.state;
    // a spoken request arrives with its words; state may be a render behind
    const request = (typeof said === 'string' && said.trim() ? said : st.recipeTweakInput).trim();
    if (!conn || !st.openRecipeId || !request) return;
    // If a preview is already on screen this is a REFINEMENT — send it along
    // so "keep the two whole eggs and suggest something else" builds on what
    // he can see rather than silently starting from the stored recipe. It also
    // stays on screen while Nova thinks, so he can see what he's refining.
    const prior = st.recipeTweakPreview || null;
    // his ask: a photo of a DIFFERENT ingredient (a substitute's packaging,
    // its nutrition label, the item itself) considered alongside the request
    const photos = st.recipeTweakPhotos;
    this.setState({ recipeTweakBusy: true, recipeTweakError: null });
    api.tweakRecipe(conn, st.openRecipeId, request, prior, photos)
      .then(({ jobId }) => {
        this.startPoll('recipeTweak', () => api.tweakRecipeJob(conn, jobId), {
          intervalMs: 2500,
          onReady: (job) => {
            this.setState({ recipeTweakBusy: false, recipeTweakPreview: job.result, recipeTweakInput: '', recipeTweakPhotos: [] });
            if (byVoice) this.speakTweak(job.result);
          },
          onError: (msg) => this.setState({ recipeTweakBusy: false, recipeTweakError: msg }),
        });
      })
      .catch((e) => {
        this.setState({ recipeTweakBusy: false, recipeTweakError: e.message });
      });
  }
  // Stage a photo for the NEXT tweak request without asking anything yet —
  // his ask: photograph a different ingredient (a substitute's packaging,
  // its label, the product itself) so the macro recalculation reads the
  // real numbers instead of guessing. Same downscale-on-the-way-in as the
  // Fuel scan photos (upload speed, no accuracy cost — Claude downscales
  // past this edge length server-side regardless).
  addRecipeTweakPhotos(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const room = 4 - (this.state.recipeTweakPhotos || []).length;
    if (room <= 0) { this.toastMsg('Up to 4 photos per tweak'); return; }
    Promise.all(files.slice(0, room).map((f) => this.downscaleImageFile(f)))
      .then((urls) => this.setState((s) => ({ recipeTweakPhotos: [...s.recipeTweakPhotos, ...urls.filter(Boolean)] })));
    if (files.length > room) this.toastMsg('Up to 4 photos per tweak');
  }
  removeRecipeTweakPhoto(idx) {
    this.setState((s) => ({ recipeTweakPhotos: s.recipeTweakPhotos.filter((_, i) => i !== idx) }));
  }
  // Asked out loud → answered out loud. Reads only what's actually on screen,
  // so the spoken version can never claim something the preview doesn't show.
  speakTweak(result) {
    if (!result) return;
    const m = result.macros || {};
    const macros = [m.p, m.c, m.f, m.kcal].every((n) => typeof n === 'number')
      ? ` ${Math.round(m.p)} protein, ${Math.round(m.c)} carbs, ${Math.round(m.f)} fat, ${Math.round(m.kcal)} calories.`
      : '';
    this.speak(`${result.label}.${macros} Save it, or tell me what else to change.`);
  }

  saveRecipeTweak(useTodaySlot) {
    const conn = getConnection();
    const st = this.state;
    const preview = st.recipeTweakPreview;
    if (!conn || !st.openRecipeId || !preview) return;
    api.addAlternate(conn, st.openRecipeId, preview).then(({ recipe }) => {
      const newAlt = recipe.alternates[recipe.alternates.length - 1] || null;
      this.setState((s) => ({
        liveRecipes: (this.noteLocalWrite('recipes'), s.liveRecipes.map((r) => (r.id === recipe.id ? recipe : r))),
        recipeTweakPreview: null,
        recipeAltSelected: newAlt?.id || null,
      }));
      // one-tap "this is what I'm actually eating today"
      if (useTodaySlot && newAlt) {
        this.setRotationVariant(useTodaySlot, newAlt.id);
      } else {
        this.toastMsg('Saved as an alternative ✓');
      }
    }).catch((e) => {
      this.setState({ recipeTweakError: e.message });
    });
  }
  discardRecipeTweak() {
    this.setState({ recipeTweakPreview: null, recipeTweakError: null });
  }
  addToShoppingList(items, source, { force = false, quiet = false, receipt = false, already = null } = {}) {
    const conn = getConnection();
    if (!conn || !items.length) return null;
    // ALREADY ON THE LIST (mockup 118): a recipe's lines that are on the list,
    // unticked, for this same recipe are asked about before a second copy goes on
    if (!force && source) {
      const { on, missing } = alreadyOn(this.state.liveShoppingList?.items, items, source);
      if (on.length) {
        haptic('tick');
        if (items.length === 1) {
          const same = (this.state.liveShoppingList?.items || []).filter((i) => !i.checked && i.source === source && i.name === on[0].item.name).length;
          this.setState({ shopAskLine: { line: items[0], source, amount: onAmount(on[0].item), copies: same, done: null } });
        } else {
          this.setState({ shopAsk: { lines: items, source, on: on.map(({ item }) => ({ id: item.id, name: item.name, amount: onAmount(item), cat: item.category })), missing, done: null, receipt } });
        }
        return null;
      }
    }
    return this.planShoppingAdd(items, source, { receipt, already, quiet });
  }
  // EVERY LINE, ACCOUNTED FOR (mockup 142, his yes 19 Dec 2026). The add is
  // planned here, on the phone, line by line (src/shopReceipt.js): each
  // line's amount, its aisle from what his list has learned, the same food
  // already on the list. The plan goes on the list at once (the Outbox
  // overlay draws it into its aisles) and to the Mac through the Outbox:
  // now when there is a signal, when the Mac is back when there is not. The
  // recipe page's receipt is this same plan, so what it says went on is
  // exactly what did.
  planShoppingAdd(lines, source, { receipt = false, already = null, quiet = false } = {}) {
    const list = this.state.liveShoppingList;
    const rand = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`);
    const plan = planAdd({ lines, source, items: list?.items || [], memory: list?.aisles || {}, newId: rand });
    if (!plan.items.length) return null;
    haptic('commit');
    const payload = {
      planned: true,
      items: plan.items.map((it) => ({ id: it.id, name: it.name, amount: it.amount, source: it.source, qty: 1, ...(it.sure ? { category: it.category } : { plannedCategory: it.category }) })),
    };
    const label = `${plan.items[0].name}${plan.items.length > 1 ? ` +${plan.items.length - 1}` : ''}`;
    const offlineNow = this.state.connectionStatus === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false);
    const item = this.enqueueOutbox('shopping', label, payload, null, { quiet: true, silent: true, drain: true });
    if (receipt) {
      this.setState({ shopReceipt: { key: item.id, source: source || null, plan, outboxId: item.id, stage: 'list', offline: offlineNow, error: null, already, expanded: false } });
    } else if (!quiet) {
      // one line, or an add from outside a recipe page: one pill with Undo
      const r0 = plan.rows[0];
      const title = plan.items.length === 1
        ? (r0.join?.total ? `${r0.name} joins: ${r0.join.food}, ${r0.join.total}` : `${r0.name} is on your list`)
        : `${plan.items.length} lines are on your list`;
      tickReceipt({ key: `shop-add:${item.id}`, title, undo: () => this.takeBackShoppingAdd(item.id, plan.items.map((i) => i.id)) });
    }
    return { plan, outboxId: item.id };
  }
  // the Mac's answer to an add or an Undo: the list as it now is, with what
  // still waits drawn back in
  landShoppingItems(items) {
    if (!Array.isArray(items)) return;
    this.noteLocalWrite('shoppingList');
    this.setState((s) => ({ liveShoppingList: { ...(s.liveShoppingList || {}), items } }), () => { this.applyQueuedRows(); this.saveOfflineCopy(); });
  }
  // where the receipt's add is: sent (in the vault), held (the Mac could not
  // write it, and why), failed (the Mac refused it), or no signal
  shopReceiptStage(outboxId, what, err = null) {
    this.setState((s) => {
      const r = s.shopReceipt;
      let out = null;
      if (r) {
        if (what === 'offline') {
          const waiting = s.outbox.some((i) => i.id === r.outboxId && i.status === 'queued');
          if (waiting && r.stage !== 'vault') out = { shopReceipt: { ...r, offline: true } };
        } else if (r.outboxId === outboxId) {
          out = what === 'sent'
            ? { shopReceipt: { ...r, stage: 'vault', offline: false, error: null } }
            : { shopReceipt: { ...r, offline: false, error: plainCause(err) } };
        }
      }
      // the week's receipt (mockup 143): in the vault when every write it
      // made has been filed by the Mac
      const w = s.shopWeek;
      if (w) {
        if (what === 'offline') {
          const waiting = s.outbox.some((i) => w.pending.includes(i.id) && i.status === 'queued');
          if (waiting && w.stage !== 'vault') out = { ...out, shopWeek: { ...w, offline: true } };
        } else if (w.pending.includes(outboxId)) {
          const pending = what === 'sent' ? w.pending.filter((x) => x !== outboxId) : w.pending;
          out = { ...out, shopWeek: what === 'sent'
            ? { ...w, pending, stage: pending.length ? w.stage : 'vault', offline: false, error: null }
            : { ...w, offline: false, error: plainCause(err) } };
        }
      }
      return out;
    });
  }
  // UNDO ON THE RECEIPT: exactly what this tap added comes off, and the
  // joined mince goes back to what it was. Still on the phone, the add is
  // simply not sent; on the Mac, it is taken off by its ids, through the
  // Outbox so it waits behind its own add.
  undoShopReceipt() {
    const r = this.state.shopReceipt;
    if (!r) return;
    haptic('commit');
    const n = this.takeBackShoppingAdd(r.outboxId, r.plan.items.map((i) => i.id));
    this.setState({ shopReceipt: null });
    tickReceipt({ key: `shop-undo:${r.outboxId}`, title: `${n === 1 ? 'The line is' : `All ${n} are`} off your list again` });
  }
  takeBackShoppingAdd(outboxId, ids) {
    const waiting = this.state.outbox.find((i) => i.id === outboxId && i.status === 'queued');
    if (waiting && !this.outboxDraining) {
      // never sent: the add, and any tick or count made on its lines, simply
      // never go
      const mine = new Set(ids);
      const own = (i) => i.status === 'queued' && ((i.kind === 'shopTick' && (i.payload?.ids || []).every((x) => mine.has(x))) || (i.kind === 'shopQty' && mine.has(i.payload?.id)));
      this.setState((s) => {
        const outbox = s.outbox.filter((i) => i.id !== outboxId && !own(i));
        saveOutbox(outbox);
        return { outbox };
      }, () => { this.applyQueuedRows(); this.saveOfflineCopy(); });
    } else {
      this.enqueueOutbox('shopRemove', `Undo ${ids.length}`, { ids, via: 'undo' }, null, { quiet: true, silent: true, drain: true });
    }
    return ids.length;
  }
  // SHOP THIS WEEK, ONE TAP (mockup 143 frame 9, his yes 19 Dec 2026). The
  // cart on the rotation's heading plans every dish with 142's own rules
  // (src/shopWeek.js) and files the whole tap as ONE Outbox write, so with
  // no signal it all lands on the list at once and files when the Mac is
  // back. A dish's batches (x1 to x3), taking a dish off, and Add again each
  // re-plan that dish alone: its lines come off by their ids and the new ones
  // go on, both through the Outbox.
  shopWeekId(tap) { return (slot, gen, n) => `w${tap}${slot.replace(/[^A-Za-z0-9]/g, '').slice(0, 8)}${gen}x${n}`; }
  shopThisWeek(dishes) {
    if (this.state.shopWeek) { haptic('tick'); return; }
    const conn = getConnection();
    if (!conn || !dishes?.length) return;
    const list = this.state.liveShoppingList;
    const tap = (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`).slice(0, 8);
    const w0 = { key: tap, tap, dishes, base: list?.items || [], memory: list?.aisles || {}, cfg: {}, filed: {}, pending: [], stage: 'list', offline: false, error: null };
    const plan = planWeek(w0, this.shopWeekId(tap));
    haptic('commit');
    if (!plan.items.length) { this.setState({ shopWeek: { ...w0, stage: 'vault' } }); return; }
    const offlineNow = this.state.connectionStatus === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false);
    const item = this.fileWeekItems(plan.items);
    const filed = {};
    for (const d of plan.dishes) if (d.items.length) filed[d.key] = { outboxId: item.id, ids: d.items.map((i) => i.id) };
    this.setState({ shopWeek: { ...w0, filed, pending: [item.id], offline: offlineNow } });
  }
  fileWeekItems(items) {
    const payload = {
      planned: true,
      items: items.map((it) => ({ id: it.id, name: it.name, amount: it.amount, source: it.source, qty: it.qty || 1, ...(it.sure ? { category: it.category } : { plannedCategory: it.category }) })),
    };
    const label = `${items[0].name}${items.length > 1 ? ` +${items.length - 1}` : ''}`;
    return this.enqueueOutbox('shopping', label, payload, null, { quiet: true, silent: true, drain: true });
  }
  // some of an add's lines come off: still waiting in the Outbox, they simply
  // never go; already sent, they come off by their ids behind it
  retractWeekItems(outboxId, ids) {
    const waiting = this.state.outbox.find((i) => i.id === outboxId && i.status === 'queued');
    if (waiting && !this.outboxDraining) {
      const mine = new Set(ids);
      const own = (i) => i.status === 'queued' && ((i.kind === 'shopTick' && (i.payload?.ids || []).every((x) => mine.has(x))) || (i.kind === 'shopQty' && mine.has(i.payload?.id)));
      this.setState((s) => {
        const outbox = s.outbox.flatMap((i) => {
          if (own(i)) return [];
          if (i.id !== outboxId) return [i];
          const left = (i.payload?.items || []).filter((x) => !mine.has(x.id));
          return left.length ? [{ ...i, payload: { ...i.payload, items: left } }] : [];
        });
        saveOutbox(outbox);
        return { outbox, shopWeek: s.shopWeek ? { ...s.shopWeek, pending: s.shopWeek.pending.filter((x) => outbox.some((i) => i.id === x)) } : null };
      }, () => { this.applyQueuedRows(); this.saveOfflineCopy(); });
    } else {
      this.enqueueOutbox('shopRemove', `Undo ${ids.length}`, { ids, via: 'undo' }, null, { quiet: true, silent: true, drain: true });
    }
  }
  editShopWeek(slot, patch) {
    const w = this.state.shopWeek;
    if (!w) return;
    haptic('tick');
    const was = w.cfg[slot] || {};
    const cfg = { ...w.cfg, [slot]: { ...was, ...patch, gen: (was.gen || 0) + 1 } };
    const plan = planWeek({ ...w, cfg }, this.shopWeekId(w.tap));
    const filed = { ...w.filed };
    const old = filed[slot];
    if (old) { this.retractWeekItems(old.outboxId, old.ids); delete filed[slot]; }
    const d = plan.dishes.find((x) => x.key === slot);
    let added = null;
    if (d?.items.length) {
      const item = this.fileWeekItems(d.items);
      filed[slot] = { outboxId: item.id, ids: d.items.map((i) => i.id) };
      added = item.id;
    }
    // queued after the retract's own update, so `pending` is already trimmed
    this.setState((s) => (s.shopWeek ? { shopWeek: { ...s.shopWeek, cfg, filed, pending: added ? [...s.shopWeek.pending, added] : s.shopWeek.pending, ...(added ? { stage: 'list' } : null) } } : null));
  }
  shopWeekBatches(slot) { const c = this.state.shopWeek?.cfg?.[slot]; this.editShopWeek(slot, { batches: nextBatches(c?.batches || 1), again: c?.again || false }); }
  shopWeekAgain(slot) { this.editShopWeek(slot, { again: true, batches: this.state.shopWeek?.cfg?.[slot]?.batches || 1 }); }
  shopWeekTakeOff(slot) { this.editShopWeek(slot, { removed: true }); }
  undoShopWeek() {
    const w = this.state.shopWeek;
    if (!w) return;
    haptic('commit');
    const by = new Map();
    for (const f of Object.values(w.filed || {})) by.set(f.outboxId, [...(by.get(f.outboxId) || []), ...f.ids]);
    let n = 0;
    for (const [id, ids] of by) { this.retractWeekItems(id, ids); n += ids.length; }
    this.setState({ shopWeek: null });
    if (n) tickReceipt({ key: `shop-week-undo:${w.tap}`, title: `${n === 1 ? 'The line is' : `All ${n} are`} off your list again` });
  }
  openListFromWeek() { haptic('tick'); this.navigate('shopping'); }
  expandShopReceipt() { this.setState((s) => (s.shopReceipt ? { shopReceipt: { ...s.shopReceipt, expanded: true } } : null)); }
  // Open the list › : the recipe closes the way it came, then the list
  openListFromReceipt() {
    haptic('tick');
    const go = () => this.navigate('shopping');
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'recipe') { this.afterPop(go); window.history.back(); return; }
    this.recipeTransition(() => this.setState(RECIPE_CLOSED, go));
  }
  // his answer to the ask: only what is missing, or another batch
  shopAskChoose(kind) {
    const a = this.state.shopAsk;
    if (!a || a.done) return;
    if (kind === 'cancel') { this.setState({ shopAsk: null }); return; }
    haptic('commit');
    const lines = kind === 'missing' ? a.missing : a.lines;
    // the receipt counts what was already there too (mockup 142): all of the
    // recipe is on the list, and it says which were there before
    this.addToShoppingList(lines, a.source, { force: true, quiet: true, receipt: a.receipt, already: kind === 'missing' && a.on.length ? { count: a.on.length, names: a.on.map((o) => o.name).join(', ') } : null });
    this.setState({ shopAsk: { ...a, done: kind } });
    const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => this.setState((s) => (s.shopAsk === a || s.shopAsk?.done === kind ? { shopAsk: null } : null)), reducedMotion ? 300 : 900);
  }
  // the one held line: add its amount again, or leave it
  shopAskLineChoose(kind) {
    const a = this.state.shopAskLine;
    if (!a || a.done) return;
    if (kind === 'more') { haptic('commit'); this.addToShoppingList([a.line], a.source, { force: true, quiet: true }); }
    this.setState({ shopAskLine: { ...a, done: kind } });
    setTimeout(() => this.setState((s) => (s.shopAskLine?.line === a.line && s.shopAskLine?.done ? { shopAskLine: null } : null)), 2600);
  }
  pollShoppingAdd(conn, jobId) {
    this.startPoll('shoppingAdd', () => api.addShoppingItemsJob(conn, jobId), {
      intervalMs: 2500,
      onReady: (job) => {
        this.noteLocalWrite('shoppingList');
        this.setState((s) => ({ liveShoppingList: { ...s.liveShoppingList, items: job.items }, shoppingAddBusy: false, shoppingAddInput: '' }));
        this.toastMsg('Added to shopping list ✓');
      },
      onError: (msg) => {
        this.setState({ shoppingAddBusy: false, shoppingAddError: msg });
        this.toastMsg('Could not add to shopping list: ' + msg);
      },
    });
  }
  setShoppingAddInput(e) {
    this.setState({ shoppingAddInput: e.target.value });
  }
  submitShoppingAdd() {
    const conn = getConnection();
    const text = this.state.shoppingAddInput;
    const items = text.split('\n').map((x) => x.trim()).filter(Boolean);
    if (!conn || !items.length) return;
    // PLANNED ON THE PHONE (mockup 142). He typed the names, and the aisle
    // is read here from what his list has learned, so the lines go into
    // their aisles at once, with or without a signal, and nothing sits under
    // a spinner. A name code cannot place waits in Household until the Mac's
    // sorter moves it, as before.
    this.setState({ shoppingAddInput: '', shoppingAddBusy: false, shoppingAddError: null });
    this.planShoppingAdd(items, null, { quiet: true });
  }
  // the receipt's Undo is the same call with the opposite value: the server
  // sets `checked`, it does not flip it, so a repeat is harmless
  toggleShoppingItem(id, checked, { receipt = true } = {}) {
    const conn = getConnection();
    const item = this.state.liveShoppingList?.items?.find((i) => i.id === id);
    if (!item) { if (!receipt) this.toastMsg('That item has left the list, so there is nothing to undo'); return; }
    haptic('tick');
    this.setState((s) => ({
      liveShoppingList: (this.noteLocalWrite('shoppingList'), { ...s.liveShoppingList, items: s.liveShoppingList.items.map((i) => (i.id === id ? { ...i, checked } : i)) }),
    }));
    const leave = () => { if (receipt) tickReceipt({ key: `shop:${id}`, label: item.name, done: checked, title: checked ? `Got ${item.name}` : `${item.name} back on the list`, undo: () => this.toggleShoppingItem(id, !checked, { receipt: false }) }); };
    if (!conn) { leave(); return; }
    // a line still on its way to the Mac (mockup 142): the tick follows it
    // through the Outbox, so it can never arrive before the line does
    if (item.queued) {
      this.enqueueOutbox('shopTick', item.name, { ids: [id], checked }, null, { quiet: true, silent: true, drain: true });
      leave();
      return;
    }
    api.toggleShoppingItem(conn, id, checked).then(({ items }) => {
      // the Mac's list, with what still waits on the phone drawn back in
      this.landShoppingItems(items);
      leave();
    }).catch((e) => {
      // with no Mac the tick waits in the Outbox and shows as waiting (mockup 118)
      if (this.keepShopWrite(e)) { this.enqueueOutbox('shopTick', item.name, { ids: [id], checked }, null, { quiet: true }); leave(); return; }
      this.toastFail('Could not update item: ' + e.message);
    });
  }
  // THE MAC ANSWERED BUT COULD NOT (iCloud refused its vault read, so a
  // 503). His tick, count or removal is not wrong, so it waits on the phone
  // like an offline one, the list says why, and the next live refresh sends
  // it. His meal ticks were dropped this way on 10 Dec. A 4xx is a real
  // refusal (the line is gone) and still says so.
  keepShopWrite(e) {
    return this.keptOnPhone(e, 'shopHeldError');
  }
  // the same rule for any write: true when it should wait on the phone, and
  // a Mac that answered but could not leaves its cause where the screen reads it
  keptOnPhone(e, errorKey) {
    if (isOfflineError(e)) return true;
    if (!macCouldNot(e)) return false;
    this.setState({ [errorKey]: plainCause(e) });
    return true;
  }
  // one tap that wrote nothing yet says so, and why, in the moment
  // he has just tapped it, so the line spends its room on why (the island
  // shows three lines, and iCloud's cause alone is ~75 characters)
  heldToast(name, e) {
    if (isOfflineError(e)) this.toastMsg(`“${name}” is saved on this phone. It files when your Mac is back.`);
    else this.toastMsg(`Kept on this phone. ${plainCause(e)}. It files by itself.`);
  }
  confirmShoppingCompletion() {
    const conn = getConnection();
    if (!conn) return;
    api.confirmShoppingCompletion(conn).then(({ items }) => {
      this.noteLocalWrite('shoppingList');
      this.setState((s) => ({ liveShoppingList: { ...s.liveShoppingList, items } }));
      this.toastMsg('Shopping list updated ✓');
    }).catch((e) => this.toastMsg('Could not confirm completion: ' + e.message));
  }

  // CLEAR THE WHOLE LIST. Ticking twenty things off to empty a list is
  // bookkeeping, not shopping. This wipes unchecked items too — which is the
  // point — so it confirms first, and the cleared items are held in memory so
  // UNDO restores the exact list (same ids, same checked state) rather than a
  // reconstruction of it. Nothing here is irreversible until he navigates on.
  // Quantity is part of the item, not a note on it — "7 × yoghurt" is one
  // decision he makes in the shop, so it edits in place on the row.
  setShoppingQty(id, qty) {
    const conn = getConnection();
    if (!conn) return;
    const item = this.state.liveShoppingList?.items?.find((i) => i.id === id);
    // with no Mac, or a line still on its way to it: the count waits in the
    // Outbox behind the line (mockup 142), drawn on the row meanwhile
    const queue = () => this.enqueueOutbox('shopQty', item?.name || 'count', { id, qty }, null, { quiet: true, silent: true, drain: true });
    if (item?.queued) { queue(); return; }
    api.setShoppingQty(conn, id, qty).then(({ items }) => this.landShoppingItems(items)).catch((e) => {
      if (this.keepShopWrite(e)) { queue(); return; }
      this.toastMsg('Could not change the quantity: ' + e.message);
    });
  }
  clearShoppingList() {
    const conn = getConnection();
    if (!conn) return;
    // OPTIMISTIC. Clearing is the one write where he already knows the answer
    // exactly: the ticked things go. He is usually standing at a checkout or
    // putting shopping away, so the list emptying a round trip later is the
    // worst moment for it.
    const previous = this.state.liveShoppingList;
    const ticked = (previous?.items || []).filter((i) => i.checked);
    this.setState({ shoppingClearBusy: true });
    this.optimisticWrite({
      tag: 'shoppingList',
      hapticWord: 'commit',
      snapshot: () => ({ liveShoppingList: previous, shoppingClearArmed: false, shoppingClearBusy: false }),
      apply: () => this.setState((st) => ({
        shoppingClearArmed: false,
        liveShoppingList: st.liveShoppingList
          ? { ...st.liveShoppingList, items: (st.liveShoppingList.items || []).filter((i) => !i.checked) }
          : st.liveShoppingList,
      })),
      call: (c) => api.clearShoppingList(c),
      onServer: ({ items, cleared, count }) => {
        // the server's list and its undo set win over the local guess
        this.setState((st) => ({
          liveShoppingList: { ...st.liveShoppingList, items },
          shoppingCleared: cleared || ticked,
          shoppingClearBusy: false,
        }), () => this.applyQueuedRows());
        this.toastMsg(count ? `Cleared ${count} item${count === 1 ? '' : 's'} — undo at the top` : 'Nothing to clear');
      },
      failMessage: 'Could not clear the list',
    }).catch(() => { /* snapshot already restored it, and toastFail spoke */ });
  }
  undoShoppingClear() {
    const conn = getConnection();
    const cleared = this.state.shoppingCleared || [];
    if (!conn || !cleared.length) return;
    api.restoreShoppingList(conn, cleared).then(({ items }) => {
      this.landShoppingItems(items);
      this.setState({ shoppingCleared: [] });
      this.toastMsg('List restored ✓');
    }).catch((e) => this.toastMsg('Could not restore the list: ' + e.message));
  }
  dismissShoppingClearUndo() { this.setState({ shoppingCleared: [] }); }

  // THE SUMMARY SHOPPING SCREEN (mockup 92, built 10 Oct 2026). The list is
  // the vault's; prices are the server's polite daily reads of the chains'
  // public pages; offers come from his saved rewards emails; logos are read
  // once and kept on the Mac. Every write here is one pill with Undo through
  // its own reverse path. Demo: the same changes to the invented week in
  // memory (src/shopDemo.js), never a server.
  shopDemoState() { return this.state.shopDemo || demoShopState(shopDemoVariant()); }
  shopIsDemo() { return this.state.connectionStatus === 'demo'; }
  setShopDemo(next) { this.setState({ shopDemo: next }); }
  // TAKEN OFF TODAY (mockup 118): the lines removed since midnight
  refreshShopTakenOff() {
    const conn = getConnection();
    if (!conn || this.shopIsDemo()) return;
    api.shopTakenOff(conn).then((r) => this.setState({ liveShopTakenOff: r.items || [] })).catch(() => {});
  }
  // Undo on one of them: back on the list as it was, same id, same meal
  shopPutBack(item) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Offline: putting it back waits until Nova is back'); return; }
    haptic('commit');
    const back = { id: item.id, name: item.name, amount: item.amount || null, source: item.for || null, category: item.category, qty: item.qty || 1, checked: false };
    this.setState((s) => ({ shopTakenBack: { ...(s.shopTakenBack || {}), [item.id]: true } }));
    api.restoreShoppingList(conn, [back]).then(({ items }) => {
      this.landShoppingItems(items);
      setTimeout(() => this.refreshShopTakenOff(), 2400);
    }).catch((e) => {
      this.setState((s) => { const b = { ...(s.shopTakenBack || {}) }; delete b[item.id]; return { shopTakenBack: b }; });
      this.toastMsg('Could not put it back: ' + e.message);
    });
  }
  refreshShopExtras() {
    if (this.shopIsDemo()) return;
    const conn = getConnection();
    if (!conn) return;
    api.shopPrices(conn).then((p) => this.setState({ liveShopPrices: p })).catch(() => {});
    api.shopOffers(conn).then((o) => this.setState({ liveShopOffers: o })).catch(() => {});
    this.refreshShopTakenOff();
    if (!this.shopLogosAt || Date.now() - this.shopLogosAt > 10 * 60 * 1000) {
      this.shopLogosAt = Date.now();
      api.shopLogos(conn).then(async (view) => {
        const urls = { ...(this.state.liveShopLogos || {}) };
        for (const [k, l] of Object.entries(view || {})) {
          if (!l?.has || urls[k]) continue;
          const u = await api.shopLogoBlobUrl(conn, k).catch(() => null);
          if (u) urls[k] = u;
        }
        this.setState({ liveShopLogos: urls });
      }).catch(() => { this.shopLogosAt = 0; });
    }
  }
  // a sheet is one history level, so the back swipe closes it
  openShopSheet(sheet) {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'shopSheet') window.history.replaceState({ ...st }, '');
      else window.history.pushState({ ...(st || {}), novaDepth: depthOf(st) + 1, novaOverlay: 'shopSheet' }, '');
    }
    this.setState({ shopSheet: sheet });
  }
  closeShopSheet(then) {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'shopSheet') {
      if (typeof then === 'function') this.afterPop(then);
      window.history.back();
      return;
    }
    this.setState({ shopSheet: null }, typeof then === 'function' ? then : undefined);
  }
  shopFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    return st?.novaOverlay !== 'shopSheet' && this.state.shopSheet ? { shopSheet: null } : {};
  }
  // a line ticked: every item of that name, one pill
  shopTick(ids, checked, name) {
    haptic('tick');
    const title = checked ? `Got ${name}` : `${name} back on the list`;
    if (this.shopIsDemo()) {
      const before = this.shopDemoState();
      this.setShopDemo({ ...before, items: before.items.map((i) => (ids.includes(i.id) ? { ...i, checked } : i)) });
      tickReceipt({ key: `shop:${ids[0]}`, label: name, done: checked, title, undo: () => this.setShopDemo({ ...this.shopDemoState(), items: this.shopDemoState().items.map((i) => (ids.includes(i.id) ? { ...i, checked: !checked } : i)) }) });
      return;
    }
    for (const id of ids) this.toggleShoppingItem(id, checked, { receipt: false });
    tickReceipt({ key: `shop:${ids[0]}`, label: name, done: checked, title, undo: () => ids.forEach((id) => this.toggleShoppingItem(id, !checked, { receipt: false })) });
  }
  // lines removed (a swipe left, Clear the N you got, Clear everything):
  // the server hands back exactly what left, and Undo puts that back
  shopRemove(ids, title) {
    if (!ids.length) return;
    haptic('commit');
    if (this.shopIsDemo()) {
      const before = this.shopDemoState();
      this.setShopDemo({ ...before, items: before.items.filter((i) => !ids.includes(i.id)) });
      tickReceipt({ key: `shop-rm:${ids.join(',')}`, title, undo: () => this.setShopDemo({ ...this.shopDemoState(), items: [...this.shopDemoState().items, ...before.items.filter((i) => ids.includes(i.id))] }) });
      return;
    }
    const conn = getConnection();
    if (!conn) { this.toastMsg('Offline: removing waits until Nova is back'); return; }
    const was = this.state.liveShoppingList;
    const snapshot = (was?.items || []).filter((i) => ids.includes(i.id)).map(({ queued: _q, pending: _p, tickQueued: _t, ...i }) => i);
    // WITH NO MAC, or a line still on its way to it (mockup 142): the
    // removal waits in the Outbox behind the add, and the rows leave now
    const viaOutbox = () => {
      const q = this.enqueueOutbox('shopRemove', title, { ids }, null, { quiet: true, silent: true, drain: true });
      tickReceipt({
        key: `shop-rm:${ids.join(',')}`, title,
        undo: () => {
          if (this.state.outbox.some((i) => i.id === q.id && i.status === 'queued') && !this.outboxDraining) { this.discardOutboxItem(q.id); return; }
          api.restoreShoppingList(conn, snapshot).then(({ items: back }) => this.landShoppingItems(back)).catch((e) => this.toastMsg('Could not undo: ' + e.message));
        },
      });
    };
    if (snapshot.some((i) => (was?.items || []).find((x) => x.id === i.id)?.queued)) { viaOutbox(); return; }
    if (was) this.setState({ liveShoppingList: { ...was, items: (was.items || []).filter((i) => !ids.includes(i.id)) } });
    api.removeShoppingItems(conn, ids).then(({ items, removed }) => {
      this.landShoppingItems(items);
      this.refreshShopTakenOff();
      tickReceipt({
        key: `shop-rm:${ids.join(',')}`, title,
        undo: () => api.restoreShoppingList(conn, removed).then(({ items: back }) => this.landShoppingItems(back)).catch((e) => this.toastMsg('Could not undo: ' + e.message)),
      });
    }).catch((e) => {
      if (this.keepShopWrite(e)) { viaOutbox(); return; }
      if (was) this.setState({ liveShoppingList: was });
      this.toastMsg('Could not remove it: ' + e.message);
    });
  }
  shopQty(id, qty) {
    const n = Math.max(1, Math.min(99, Math.round(qty)));
    if (this.shopIsDemo()) { const b = this.shopDemoState(); this.setShopDemo({ ...b, items: b.items.map((i) => (i.id === id ? { ...i, qty: n } : i)) }); return; }
    this.setState((s) => (s.liveShoppingList ? { liveShoppingList: { ...s.liveShoppingList, items: s.liveShoppingList.items.map((i) => (i.id === id ? { ...i, qty: n } : i)) } } : null));
    this.setShoppingQty(id, n);
  }
  // "I activated it" / "Not for me": his marks, each with Undo
  shopMark(id, patch, title) {
    haptic('tick');
    if (this.shopIsDemo()) {
      const before = this.shopDemoState();
      const offers = before.offers || { offers: [] };
      this.setShopDemo({ ...before, offers: { ...offers, offers: offers.offers.map((o) => (o.id === id ? { ...o, ...patch } : o)) } });
      tickReceipt({ key: `shop-mark:${id}:${Object.keys(patch).join()}`, title, undo: () => this.setShopDemo({ ...this.shopDemoState(), offers }) });
      return;
    }
    const conn = getConnection();
    if (!conn) { this.toastMsg('Offline: that waits until Nova is back'); return; }
    const was = this.state.liveShopOffers;
    if (was) this.setState({ liveShopOffers: { ...was, offers: (was.offers || []).map((o) => (o.id === id ? { ...o, ...patch } : o)) } });
    api.shopOfferMark(conn, id, patch).then(({ prev }) => {
      tickReceipt({ key: `shop-mark:${id}:${Object.keys(patch).join()}`, title, undo: () => api.shopOfferMark(conn, id, { restore: prev || {} }).then(() => this.refreshShopExtras()).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
      this.refreshShopExtras();
    }).catch((e) => { if (was) this.setState({ liveShopOffers: was }); this.toastMsg('Could not mark it: ' + e.message); });
  }
  // Pin the one I buy / Unpin, with Undo
  shopPin(key, product, title) {
    haptic('tick');
    if (this.shopIsDemo()) {
      const before = this.shopDemoState();
      const pins = { ...(before.prices?.pins || {}) };
      if (product) pins[key] = { ...product }; else delete pins[key];
      this.setShopDemo({ ...before, prices: before.prices && { ...before.prices, pins } });
      tickReceipt({ key: `shop-pin:${key}`, title, undo: () => this.setShopDemo({ ...this.shopDemoState(), prices: before.prices }) });
      return;
    }
    const conn = getConnection();
    if (!conn) { this.toastMsg('Offline: that waits until Nova is back'); return; }
    api.shopPin(conn, key, product).then(({ prev }) => {
      this.refreshShopExtras();
      tickReceipt({ key: `shop-pin:${key}`, title, undo: () => api.shopPin(conn, key, prev).then(() => this.refreshShopExtras()).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
    }).catch((e) => this.toastMsg('Could not pin it: ' + e.message));
  }
  // his Try again on a chain that failed: one request, then the rest follow
  shopRetry(chain, name) {
    if (this.shopIsDemo()) {
      const b = this.shopDemoState();
      const prices = b.prices && { ...b.prices, chains: { ...b.prices.chains, [chain]: { state: 'ok', lastAt: new Date().toISOString() } } };
      this.setShopDemo({ ...b, prices });
      this.toastMsg(`${name} answered; its prices are back`);
      return;
    }
    const conn = getConnection();
    if (!conn) return;
    api.shopRetry(conn, chain).then(() => {
      this.toastMsg(`Asking ${name} once`);
      setTimeout(() => this.refreshShopExtras(), 12000);
    }).catch((e) => this.toastMsg('Could not ask again: ' + e.message));
  }
  // lines added from the add bar or a dish: the same path every add takes
  shopAdd(names, source) {
    const list = (names || []).map((n) => String(n).trim()).filter(Boolean);
    if (!list.length) return;
    if (this.shopIsDemo()) {
      const b = this.shopDemoState();
      const stamp = Date.now();
      const added = list.map((name, n) => ({ id: `n${stamp}${n}`, name, category: 'Household & Other', checked: false, qty: 1, amount: null, source: source || null, pending: true }));
      this.setShopDemo({ ...b, items: [...(b.items || []), ...added] });
      setTimeout(() => {
        const guess = (x) => (/carrot|coriander|onion|lime|spinach|berr|banana|tomato|garlic/.test(x) ? 'Produce' : /beef|chicken|mince|steak/.test(x) ? 'Meat & Protein' : /yoghurt|egg|milk|cheese/.test(x) ? 'Dairy & Eggs' : /frozen/.test(x) ? 'Frozen' : 'Pantry & Seasonings');
        const now = this.shopDemoState();
        this.setShopDemo({ ...now, items: now.items.map((i) => (added.some((a) => a.id === i.id) ? { ...i, pending: false, category: guess(i.name.toLowerCase()) } : i)) });
        tickReceipt({ key: `shop-add:${stamp}`, title: `Added ${list.length === 1 ? list[0] : `${list.length} lines`}`, undo: () => this.setShopDemo({ ...this.shopDemoState(), items: this.shopDemoState().items.filter((i) => !added.some((a) => a.id === i.id)) }) });
      }, 1100);
      return;
    }
    if (source) { this.addToShoppingList(list, source); return; }
    this.setState({ shoppingAddInput: list.join('\n') }, () => this.submitShoppingAdd());
  }
  // the Wednesday turn, acted out in demo (dev hook: window.__shopTurn)
  shopTurn() {
    if (!this.shopIsDemo()) return false;
    const b = this.shopDemoState();
    const next = demoTurn(b);
    if (!next) { this.toastMsg('Nothing ends this week'); return false; }
    this.setShopDemo(next);
    const n = (b.offers.offers.length - next.offers.offers.length);
    tickReceipt({ key: `shop-turn:${Date.now()}`, title: `${n} offer${n === 1 ? '' : 's'} ended and left`, undo: () => this.setShopDemo(b) });
    return true;
  }

  // ---------- workouts (Train) ----------
  currentRoutine() {
    const st = this.state;
    return (st.liveWorkoutRoutines || []).find((r) => r.id === st.openRoutineId) || null;
  }
  startCreateRoutine() {
    this.setState({ routineCreating: true, routineNewName: '' });
  }
  cancelCreateRoutine() {
    this.setState({ routineCreating: false, routineNewName: '' });
  }
  setRoutineNewName(e) {
    this.setState({ routineNewName: e.target.value });
  }
  submitCreateRoutine() {
    const conn = getConnection();
    const name = this.state.routineNewName.trim();
    if (!conn || !name) return;
    api.createWorkoutRoutine(conn, name, []).then(({ routine }) => {
      this.setState({ routineCreating: false, routineNewName: '' });
      this.refreshWorkoutRoutines().then(() => this.setState({ workoutsView: 'routine', openRoutineId: routine.id }));
    }).catch((e) => this.toastMsg('Could not create routine: ' + e.message));
  }
  // MAKE IT HIS (16 Oct 2026): rename, reorder, archive. An archived routine
  // sits on a shelf under the list, whole, and Undo (or a tap on the shelf)
  // puts it back; nothing here deletes a lift or a session.
  startRenameRoutine(id) {
    const r = (this.state.liveWorkoutRoutines || []).find((x) => x.id === id);
    if (r) this.setState({ routineRenameId: id, routineRenameName: r.name, routineCreating: false });
  }
  setRoutineRenameName(e) { this.setState({ routineRenameName: e.target.value }); }
  cancelRenameRoutine() { this.setState({ routineRenameId: null, routineRenameName: '' }); }
  submitRenameRoutine() {
    const conn = getConnection();
    const { routineRenameId: id, routineRenameName } = this.state;
    const name = routineRenameName.trim();
    const cur = (this.state.liveWorkoutRoutines || []).find((x) => x.id === id);
    if (!conn || !id || !name) return;
    if (cur && cur.name === name) { this.cancelRenameRoutine(); return; }
    api.updateWorkoutRoutine(conn, id, { name }).then(() => {
      this.cancelRenameRoutine();
      return this.refreshWorkoutRoutines();
    }).catch((e) => this.toastMsg(e.message || 'Could not rename routine'));
  }
  archiveRoutine(id) {
    const conn = getConnection();
    const r = (this.state.liveWorkoutRoutines || []).find((x) => x.id === id);
    if (!conn || !r) return;
    api.archiveWorkoutRoutine(conn, id).then(() => this.refreshWorkoutRoutines()).then(() => {
      tickReceipt({ key: `routine-archive:${id}`, label: r.name, done: true, title: `${r.name} archived`, undo: () => this.restoreRoutine(id, { receipt: false }) });
    }).catch((e) => this.toastMsg('Could not archive routine: ' + e.message));
  }
  restoreRoutine(id, { receipt = true } = {}) {
    const conn = getConnection();
    if (!conn) return;
    const was = (this.state.liveWorkoutArchived || []).find((x) => x.id === id);
    api.restoreWorkoutRoutine(conn, id).then(() => this.refreshWorkoutRoutines()).then(() => {
      if (receipt) tickReceipt({ key: `routine-restore:${id}`, label: was?.name || 'Routine', done: true, title: `${was?.name || 'Routine'} is back on Train`, undo: () => this.archiveRoutine(id) });
    }).catch((e) => this.toastMsg('Could not restore routine: ' + e.message));
  }
  // one step earlier (-1) or later (+1); the list moves at once and the server follows
  moveRoutine(id, dir) {
    const conn = getConnection();
    const list = this.state.liveWorkoutRoutines || [];
    const i = list.findIndex((x) => x.id === id);
    const j = i + dir;
    if (!conn || i < 0 || j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    this.setState({ liveWorkoutRoutines: next });
    api.reorderWorkoutRoutines(conn, next.map((x) => x.id)).catch((e) => { this.toastMsg('Could not reorder: ' + e.message); this.refreshWorkoutRoutines(); });
  }
  // YOUR ROTATION FIRST (mockup 128, 29 Nov 2026). Show, hide and his own
  // order for Train's routine tiles: the list changes at once, the server
  // follows, and a failure puts the list back as the server has it. Hide
  // leaves Undo; Show is its own undo, in reach under Other routines.
  setRoutineRotation(changes, { receipt = null } = {}) {
    const conn = getConnection();
    if (!conn || !changes?.length) return;
    const patch = new Map(changes.map((c) => [c.id, c]));
    this.setState((s) => ({ liveWorkoutRoutines: (s.liveWorkoutRoutines || []).map((r) => {
      const c = patch.get(r.id);
      if (!c) return r;
      const next = { ...r };
      if (c.rotation !== undefined) { if (c.rotation) next.rotation = c.rotation; else delete next.rotation; }
      if (c.rank !== undefined) { if (c.rank == null) delete next.rotationRank; else next.rotationRank = c.rank; }
      return next;
    }) }));
    api.setRoutineRotation(conn, changes)
      .then(() => { if (receipt) tickReceipt(receipt); })
      .catch((e) => { this.toastMsg('Could not change the routines: ' + e.message); this.refreshWorkoutRoutines(); });
  }
  hideRoutineTile(id) {
    const r = (this.state.liveWorkoutRoutines || []).find((x) => x.id === id);
    if (!r) return;
    const was = { id, rotation: r.rotation || null, rank: Number.isFinite(r.rotationRank) ? r.rotationRank : null };
    this.setRoutineRotation([{ id, rotation: 'out', rank: null }], {
      receipt: { key: `routine-hide:${id}`, label: r.name, done: true, title: `${r.name} is under Other routines`, undo: () => this.setRoutineRotation([was]) },
    });
  }
  // shown at the end of the leading tiles, as they stand: the ones there take
  // their places in that order, so the new one cannot jump ahead of them
  showRoutineTile(id, leading = []) {
    const ids = leading.filter((x) => x !== id);
    this.setRoutineRotation([...ids.map((x, i) => ({ id: x, rank: i })), { id, rotation: 'in', rank: ids.length }]);
  }
  // a drag in Edit: the leading tiles in the order he left them
  orderRoutineTiles(ids) {
    this.setRoutineRotation(ids.map((id, i) => ({ id, rank: i })));
  }
  // TRAIN'S PAGES (13 Oct 2026, mockup 101's motion list): a routine and its
  // history are pages pushed over Train, each its own history entry as
  // Fuel's Recipes is, so the edge swipe and Back return to Train rather than
  // leaving the tab. The slide itself is getSnapshotBeforeUpdate's.
  pushTrainEntry(page, id) {
    if (typeof window === 'undefined' || this.state.screen !== 'workouts') return;
    const st = window.history.state;
    if (st?.novaView === 'trainPage' && st.page === page && (st.id ?? null) === (id ?? null)) return;
    window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'trainPage', page, id: id ?? null }, '');
  }
  // popstate's half: the entry says which page; leaving them all is Train itself.
  // A live session is never a page in this stack, so it is never touched.
  trainPageFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const cur = this.state.workoutsView;
    if (cur === 'session') return {};
    if (st?.novaView === 'trainPage') {
      if (st.page === 'routine' && (cur !== 'routine' || this.state.openRoutineId !== st.id)) return { workoutsView: 'routine', openRoutineId: st.id, routineDeleteConfirm: false, exercisePickerOpen: false };
      if (st.page === 'history' && (cur !== 'history' || (this.state.historyRoutineId || null) !== (st.id ?? null))) {
        setTimeout(() => this.loadWorkoutHistory(st.id), 0);
        return { workoutsView: 'history', historyRoutineId: st.id ?? null, liveWorkoutHistory: null };
      }
      return {};
    }
    return cur === 'routine' || cur === 'history' ? { workoutsView: 'routines', openRoutineId: null, routineDeleteConfirm: false, exercisePickerOpen: false } : {};
  }
  openRoutine(id) {
    this.pushTrainEntry('routine', id);
    this.setState({ workoutsView: 'routine', openRoutineId: id, routineDeleteConfirm: false, exercisePickerOpen: false });
  }
  // on its own entry, going back IS Back (popH does it); otherwise straight there
  // TAP THE ACTIVE TAB, OR THE TOP BAR (13 Oct 2026, mockup 101's motion
  // list), as iOS does: a page pushed over the screen goes back to it first,
  // and a screen already at its root scrolls to the top. A live session is
  // never closed by a tap on a tab.
  reselectTab(screen) {
    if (this.state.screen !== screen) { this.navigate(screen); return; }
    if (screen === 'recipes' && this.state.fuelView) { this.closeFuelRecipes(); return; }
    if (screen === 'workouts' && ['routine', 'history'].includes(this.state.workoutsView)) {
      if (window.history.state?.novaView === 'trainPage' && window.history.state?.novaOverlay == null) { window.history.go(-1); return; }
      this.setState({ workoutsView: 'routines', openRoutineId: null, routineDeleteConfirm: false, exercisePickerOpen: false });
      return;
    }
    scrollToTop();
  }
  toTop() { scrollToTop(); }
  backToRoutines() {
    if (typeof window !== 'undefined' && window.history.state?.novaView === 'trainPage' && window.history.state?.novaOverlay == null) { window.history.back(); return; }
    this.setState({ workoutsView: 'routines', openRoutineId: null, routineDeleteConfirm: false, exercisePickerOpen: false });
  }
  requestDeleteRoutine() {
    this.setState({ routineDeleteConfirm: true });
  }
  cancelDeleteRoutine() {
    this.setState({ routineDeleteConfirm: false });
  }
  confirmDeleteRoutine(id) {
    const conn = getConnection();
    if (!conn) return;
    api.deleteWorkoutRoutine(conn, id).then(() => {
      this.setState({ workoutsView: 'routines', openRoutineId: null, routineDeleteConfirm: false });
      this.refreshWorkoutRoutines();
    }).catch((e) => this.toastMsg('Could not delete routine: ' + e.message));
  }
  updateRoutineExercises(entries) {
    const conn = getConnection();
    const routine = this.currentRoutine();
    if (!conn || !routine) return;
    api.updateWorkoutRoutine(conn, routine.id, { exercises: entries }).then(() => {
      this.refreshWorkoutRoutines();
    }).catch((e) => this.toastMsg('Could not update routine: ' + e.message));
  }
  routineEntriesFrom(routine) {
    return routine.exercises.map((e) => ({ exerciseId: e.exerciseId, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh, ...(e.dropSets ? { dropSets: e.dropSets } : {}), ...(e.note ? { note: e.note } : {}) }));
  }
  // ---------- EDIT MODE (mockup 104, 26 Oct 2026) ----------
  // Every edit is one write of the routine's entries (or its name), and each
  // leaves a receipt whose Undo re-PUTs exactly what was there before. The
  // routine keeps its id through all of it, and sessions file under the id,
  // so a rename keeps every past session and record linked.
  editRoutine(entries, title, { name } = {}) {
    const conn = getConnection();
    const routine = this.currentRoutine();
    if (!conn || !routine) return Promise.resolve();
    const prior = { exercises: this.routineEntriesFrom(routine), name: routine.name };
    const patch = { ...(entries ? { exercises: entries } : {}), ...(name ? { name } : {}) };
    return api.updateWorkoutRoutine(conn, routine.id, patch).then(() => this.refreshWorkoutRoutines()).then(() => {
      tickReceipt({ key: `routine-edit:${routine.id}:${Date.now()}`, label: routine.name, done: true, title,
        undo: () => api.updateWorkoutRoutine(conn, routine.id, { exercises: prior.exercises, ...(name ? { name: prior.name } : {}) })
          .then(() => this.refreshWorkoutRoutines())
          .catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
    }).catch((e) => this.toastMsg(e.message || 'Could not update routine'));
  }
  startRoutineEdit() {
    const r = this.currentRoutine();
    if (r) this.setState({ routineEditing: r.id, routineEditName: r.name, routineEditNote: null, exercisePickerOpen: false });
  }
  setRoutineEditName(e) { this.setState({ routineEditName: typeof e === 'string' ? e : e.target.value }); }
  // Done: the title saves here, once, if it changed
  finishRoutineEdit() {
    const r = this.currentRoutine();
    const name = String(this.state.routineEditName || '').trim();
    this.setState({ routineEditing: null, routineEditNote: null, exercisePickerOpen: false });
    if (r && name && name !== r.name) this.editRoutine(null, `Renamed to "${name}"`, { name });
  }
  // a lift dragged to a new place (or stepped up/down): one write
  moveExerciseTo(exerciseId, to) {
    const r = this.currentRoutine();
    if (!r) return;
    const entries = this.routineEntriesFrom(r);
    const from = entries.findIndex((e) => e.exerciseId === exerciseId);
    const at = Math.max(0, Math.min(entries.length - 1, to));
    if (from < 0 || from === at) return;
    const [moving] = entries.splice(from, 1);
    entries.splice(at, 0, moving);
    const name = r.exercises[from]?.name || 'Lift';
    this.editRoutine(entries, `Moved ${name} to ${at + 1}`);
  }
  // −/+ on sets, or the rep range moved as a whole
  stepRoutineEntry(exerciseId, field, by) {
    const r = this.currentRoutine();
    if (!r) return;
    const entries = this.routineEntriesFrom(r);
    const i = entries.findIndex((e) => e.exerciseId === exerciseId);
    if (i < 0) return;
    const e = { ...entries[i] };
    if (field === 'sets') {
      e.targetSets = Math.max(1, Math.min(12, (Number(e.targetSets) || 1) + by));
      if (e.dropSets) e.dropSets = Math.min(e.dropSets, e.targetSets - 1) || undefined;
      if (!e.dropSets) delete e.dropSets;
    } else {
      const lo = Math.max(1, (Number(e.targetRepsLow) || 1) + by);
      const span = Math.max(0, (Number(e.targetRepsHigh) || lo) - (Number(e.targetRepsLow) || lo));
      e.targetRepsLow = lo; e.targetRepsHigh = lo + span;
    }
    if (e.targetSets === entries[i].targetSets && e.targetRepsLow === entries[i].targetRepsLow) return;
    entries[i] = e;
    const nm = r.exercises[i]?.name || 'Lift';
    this.editRoutine(entries, `${nm}: ${e.targetSets} × ${e.targetRepsLow === e.targetRepsHigh ? e.targetRepsLow : `${e.targetRepsLow}–${e.targetRepsHigh}`}`);
  }
  setRoutineEntryNote(exerciseId, text) {
    const r = this.currentRoutine();
    this.setState({ routineEditNote: null });
    if (!r) return;
    const entries = this.routineEntriesFrom(r);
    const i = entries.findIndex((e) => e.exerciseId === exerciseId);
    if (i < 0) return;
    const note = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if ((entries[i].note || '') === note) return;
    const next = { ...entries[i] };
    if (note) next.note = note; else delete next.note;
    entries[i] = next;
    this.editRoutine(entries, note ? `Note on ${r.exercises[i]?.name || 'the lift'}` : `Note removed from ${r.exercises[i]?.name || 'the lift'}`);
  }
  removeRoutineEntry(exerciseId) {
    const r = this.currentRoutine();
    if (!r) return;
    const name = r.exercises.find((e) => e.exerciseId === exerciseId)?.name || 'Lift';
    this.editRoutine(this.routineEntriesFrom(r).filter((e) => e.exerciseId !== exerciseId), `Removed ${name}`);
  }
  // swap a lift: the same picker, and the slot keeps its sets and reps
  openSwapPicker(exerciseId) {
    this.setState({ exercisePickerOpen: true, exercisePickerMode: 'swap', exercisePickerSwapId: exerciseId, exercisePickerQuery: '', exercisePickerMuscle: 'Any', exercisePickerShowAll: false, exercisePickerCreateMuscle: '', exercisePickerCreateTrackingType: 'weight_reps' });
  }
  duplicateRoutine() {
    const conn = getConnection();
    const r = this.currentRoutine();
    if (!conn || !r) return;
    const taken = new Set((this.state.liveWorkoutRoutines || []).map((x) => String(x.name).toLowerCase()));
    let name = `${r.name} copy`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${r.name} copy ${n}`;
    api.createWorkoutRoutine(conn, name, this.routineEntriesFrom(r)).then(({ routine }) => this.refreshWorkoutRoutines().then(() => {
      this.setState({ routineEditing: null });
      this.openRoutine(routine.id);
      tickReceipt({ key: `routine-dup:${routine.id}`, label: name, done: true, title: `Made ${name}`,
        undo: () => api.deleteWorkoutRoutine(conn, routine.id).then(() => { this.backToRoutines(); return this.refreshWorkoutRoutines(); }).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
    })).catch((e) => this.toastMsg('Could not duplicate: ' + e.message));
  }
  // a new routine opens straight into Edit, its title ready to type
  newRoutineFromEdit() {
    const conn = getConnection();
    if (!conn) return;
    const taken = new Set((this.state.liveWorkoutRoutines || []).map((x) => String(x.name).toLowerCase()));
    let name = 'New routine';
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `New routine ${n}`;
    api.createWorkoutRoutine(conn, name, []).then(({ routine }) => this.refreshWorkoutRoutines().then(() => {
      this.openRoutine(routine.id);
      this.setState({ routineEditing: routine.id, routineEditName: '', routineEditNote: null });
      tickReceipt({ key: `routine-new:${routine.id}`, label: name, done: true, title: 'New routine',
        undo: () => api.deleteWorkoutRoutine(conn, routine.id).then(() => { this.setState({ routineEditing: null }); this.backToRoutines(); return this.refreshWorkoutRoutines(); }).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
    })).catch((e) => this.toastMsg('Could not create routine: ' + e.message));
  }
  addExerciseToRoutine(exerciseId) {
    const routine = this.currentRoutine();
    if (!routine) return;
    // SWAP (edit mode): the picked lift takes the old one's place, sets and reps
    if (this.state.exercisePickerMode === 'swap' && this.state.exercisePickerSwapId) {
      const entries = this.routineEntriesFrom(routine);
      const i = entries.findIndex((e) => e.exerciseId === this.state.exercisePickerSwapId);
      this.setState({ exercisePickerOpen: false, exercisePickerQuery: '', exercisePickerMode: 'routine', exercisePickerSwapId: null });
      if (i < 0 || entries.some((e) => e.exerciseId === exerciseId)) return;
      const was = routine.exercises[i]?.name || 'the lift';
      const { note, ...keep } = entries[i]; // a note about the old lift is not about the new one
      void note;
      entries[i] = { ...keep, exerciseId };
      const nm = (this.state.liveWorkoutExercises || []).find((e) => e.id === exerciseId)?.name || 'a new lift';
      this.editRoutine(entries, `Swapped ${was} for ${nm}`);
      return;
    }
    // in edit mode, an added lift leaves a receipt like every other edit
    if (this.state.routineEditing === routine.id) {
      const nm = (this.state.liveWorkoutExercises || []).find((e) => e.id === exerciseId)?.name || 'a lift';
      this.editRoutine([...this.routineEntriesFrom(routine), { exerciseId, targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 }], `Added ${nm}`);
      this.setState({ exercisePickerOpen: false, exercisePickerQuery: '' });
      return;
    }
    const entries = [...this.routineEntriesFrom(routine), { exerciseId, targetSets: 3, targetRepsLow: 8, targetRepsHigh: 10 }];
    this.updateRoutineExercises(entries);
    this.setState({ exercisePickerOpen: false, exercisePickerQuery: '' });
  }
  removeExerciseFromRoutine(exerciseId) {
    const routine = this.currentRoutine();
    if (!routine) return;
    const entries = this.routineEntriesFrom(routine).filter((e) => e.exerciseId !== exerciseId);
    this.updateRoutineExercises(entries);
  }
  moveExerciseInRoutine(exerciseId, dir) {
    const routine = this.currentRoutine();
    if (!routine) return;
    const entries = this.routineEntriesFrom(routine);
    const idx = entries.findIndex((e) => e.exerciseId === exerciseId);
    const swapWith = idx + dir;
    if (idx === -1 || swapWith < 0 || swapWith >= entries.length) return;
    [entries[idx], entries[swapWith]] = [entries[swapWith], entries[idx]];
    this.updateRoutineExercises(entries);
  }
  setExerciseTarget(exerciseId, field, value) {
    const routine = this.currentRoutine();
    if (!routine) return;
    const entries = this.routineEntriesFrom(routine);
    const idx = entries.findIndex((e) => e.exerciseId === exerciseId);
    if (idx === -1) return;
    const n = Math.max(1, Math.round(Number(value)) || 1);
    entries[idx] = { ...entries[idx], [field]: n };
    this.updateRoutineExercises(entries);
  }
  openExercisePicker() {
    this.setState({ exercisePickerOpen: true, exercisePickerMode: 'routine', exercisePickerQuery: '', exercisePickerMuscle: 'Any', exercisePickerShowAll: false, exercisePickerCreateMuscle: '', exercisePickerCreateTrackingType: 'weight_reps' });
  }
  // A TEMPORARY exercise for the session he is in right now — his 21-Aug
  // ask: an extra lift that never touches the program (no writeRoutine
  // call, nothing filed to the vault). Reuses the same picker UI; only the
  // mode and the destination of onAdd differ.
  openSessionExercisePicker() {
    this.setState({ exercisePickerOpen: true, exercisePickerMode: 'session', exercisePickerQuery: '', exercisePickerMuscle: 'Any', exercisePickerShowAll: false, exercisePickerCreateMuscle: '', exercisePickerCreateTrackingType: 'weight_reps' });
  }
  addExerciseToSession(exerciseOrId) {
    const session = this.state.workoutSession;
    if (!session) return;
    // an id when he picks from the list; the object itself when it was just
    // created and the library state has not caught up yet
    const lib = typeof exerciseOrId === 'string'
      ? (this.state.liveWorkoutExercises || []).find((e) => e.id === exerciseOrId)
      : exerciseOrId;
    if (!lib?.id) { this.toastMsg('Could not add that exercise.'); return; }
    if (session.exercises.some((e) => e.exerciseId === lib.id)) {
      this.toastMsg(`${lib.name} is already in this session.`);
      this.setState({ exercisePickerOpen: false, exercisePickerQuery: '' });
      return;
    }
    // It appears at once with the house default, so the tap never waits on
    // the network; then it is filled with what the server knows (his report,
    // 25 Sep: Face Pull arrived as 0 kg × 8 when he had done 29.5 kg × 11 on
    // the 16th). The fill lands only on an entry he has not touched yet.
    const targetRepsLow = 8, targetRepsHigh = 12, targetSets = 3;
    const fresh = Array.from({ length: targetSets }, () => ({ weight: 0, reps: targetRepsLow, done: false }));
    const entry = {
      exerciseId: lib.id, name: lib.name, muscleGroup: lib.muscleGroup, trackingType: lib.trackingType,
      targetSets, targetRepsLow, targetRepsHigh, coach: null, last: null, focusNote: null,
      adhoc: true, // this session only — never written to the routine
      sets: fresh,
    };
    this.setState((s) => ({
      workoutSession: { ...s.workoutSession, exercises: [...s.workoutSession.exercises, entry] },
      exercisePickerOpen: false, exercisePickerQuery: '',
    }));
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'demo') { this.toastMsg(`${lib.name} added — this session only.`); return; }
    api.exerciseNext(conn, lib.id).then((p) => {
      let filled = false;
      this.setState((s) => {
        const ws = s.workoutSession;
        const i = ws?.exercises?.findIndex((e) => e.exerciseId === lib.id && e.adhoc) ?? -1;
        if (i === -1 || ws.exercises[i].sets !== fresh || !p?.sets?.length) return null; // gone, or already his
        filled = true;
        const next = { ...ws.exercises[i], targetSets: p.targetSets, targetRepsLow: p.targetRepsLow, targetRepsHigh: p.targetRepsHigh,
          coach: p.coach || null, last: p.last || null, focusNote: p.focusNote || null, sets: p.sets,
          startFrom: p.variantOf ? p.from?.[0] || null : null };
        return { workoutSession: { ...ws, exercises: ws.exercises.map((e, j) => (j === i ? next : e)) } };
      }, () => this.toastMsg(filled && p.from?.length
        ? `${lib.name} added — this session only, from ${p.from.join(' + ')}.`
        : `${lib.name} added — this session only.`));
    }).catch(async () => {
      // no Mac: the last sets of this lift from the history kept on this
      // phone (warmHistory), said as such; nothing known, nothing guessed
      const copy = await this.readHistoryCopy();
      const last = (copy?.sessions || []).find((x) => (x.exercises || []).some((e) => e.exerciseId === lib.id && e.sets?.length));
      const ex = last?.exercises.find((e) => e.exerciseId === lib.id);
      let filled = false;
      if (ex) {
        this.setState((s) => {
          const ws = s.workoutSession;
          const i = ws?.exercises?.findIndex((e) => e.exerciseId === lib.id && e.adhoc) ?? -1;
          if (i === -1 || ws.exercises[i].sets !== fresh) return null;
          filled = true;
          const sets = ex.sets.map((x) => ({ weight: x.weight, reps: x.reps, done: false }));
          const next = { ...ws.exercises[i], targetSets: sets.length, sets, last: { date: last.date, sets: ex.sets.map((x) => ({ weight: x.weight, reps: x.reps })) } };
          return { workoutSession: { ...ws, exercises: ws.exercises.map((e, j) => (j === i ? next : e)) } };
        }, () => this.toastMsg(filled ? `${lib.name} added — this session only, from your ${last.date} sets kept on this phone.` : `${lib.name} added — this session only.`));
        return;
      }
      this.toastMsg(`${lib.name} added — this session only.`);
    });
  }
  // A LIFT'S OWN REST (16 Oct 2026, his ask: "if I change bench press to 2
  // minutes rest it should save and apply to that exercise on all days").
  // It lives on the exercise in the vault, so every routine, every day and
  // every device reads the same time. The list shows it at once; the write
  // follows a beat after the last tap so a held + is one write, and a failed
  // one puts the old time back and says so.
  setLiftRest(exerciseId, seconds) {
    const conn = getConnection();
    if (!conn || !exerciseId) return;
    const was = (this.state.liveWorkoutExercises || []).find((x) => x.id === exerciseId)?.restSeconds ?? null;
    const apply = (val) => this.setState((s) => ({ liveWorkoutExercises: (s.liveWorkoutExercises || []).map((x) => {
      if (x.id !== exerciseId) return x;
      const { restSeconds: _r, ...rest } = x;
      return val ? { ...rest, restSeconds: val } : rest;
    }) }));
    apply(seconds || null);
    this.restWrites = this.restWrites || new Map();
    const pending = this.restWrites.get(exerciseId);
    if (pending) clearTimeout(pending.timer);
    const before = pending ? pending.was : was;
    this.restWrites.set(exerciseId, { was: before, timer: setTimeout(() => {
      this.restWrites.delete(exerciseId);
      api.setExerciseRest(conn, exerciseId, seconds || null).catch((e) => { apply(before); this.toastMsg('Could not save that rest time: ' + e.message); });
    }, 450) });
  }
  // Reorder a lift in the live session (16 Oct 2026). The session, its draft
  // and the filed record all keep the array's order, so this is saved with
  // them. `atIdx` is the lift he is on, so the card follows it to its new
  // place; every index-keyed bit of the page (set, pad, receipt) is dropped
  // rather than left pointing at a different lift.
  moveSessionExercise(exIdx, dir, atIdx) {
    this.setState((s) => {
      const ws = s.workoutSession;
      const j = exIdx + dir;
      if (!ws || exIdx < 0 || j < 0 || j >= ws.exercises.length) return null;
      const exercises = [...ws.exercises];
      [exercises[exIdx], exercises[j]] = [exercises[j], exercises[exIdx]];
      const follow = (i) => (i === exIdx ? j : i === j ? exIdx : i);
      const next = { ...ws, exercises };
      if (Number.isInteger(ws.voiceCursor)) next.voiceCursor = follow(ws.voiceCursor);
      return { workoutSession: next, sessionSumLift: follow(Number.isInteger(atIdx) ? atIdx : exIdx), sessionSumSel: null, sessionSumPad: null, sessionSumReceipt: null, sessionPain: null };
    });
  }
  // "Keep this order for next time": the routine takes the session's order
  // for the lifts it owns (extras added today are not part of it, and a
  // routine lift not in today's session stays after the others). One write,
  // and Undo puts the old order back.
  keepSessionOrder() {
    const conn = getConnection();
    const ws = this.state.workoutSession;
    const routine = (this.state.liveWorkoutRoutines || []).find((r) => r.id === ws?.routineId);
    if (!conn || !ws || !routine) { this.toastMsg('This session is not one of your routines, so there is no order to keep.'); return; }
    const entries = this.routineEntriesFrom(routine);
    const pool = [...entries];
    const ordered = [];
    for (const ex of ws.exercises) {
      if (ex.adhoc) continue;
      const k = pool.findIndex((e) => e.exerciseId === ex.exerciseId);
      if (k >= 0) ordered.push(...pool.splice(k, 1));
    }
    const next = [...ordered, ...pool];
    if (next.every((e, i) => e.exerciseId === entries[i].exerciseId)) { this.toastMsg(`${routine.name} already runs in this order.`); return; }
    api.updateWorkoutRoutine(conn, routine.id, { exercises: next }).then(() => this.refreshWorkoutRoutines()).then(() => {
      tickReceipt({ key: `routine-order:${routine.id}`, label: routine.name, done: true, title: `${routine.name} will start in this order`,
        undo: () => api.updateWorkoutRoutine(conn, routine.id, { exercises: entries }).then(() => this.refreshWorkoutRoutines()) });
    }).catch((e) => this.toastMsg('Could not save the order: ' + e.message));
  }
  // Only an adhoc entry can be pulled out whole — a PROGRAMMED exercise is
  // skipped (spec'd, undoable, stays visible), never deleted outright.
  removeExerciseFromSession(exIdx) {
    this.setState((s) => {
      const ex = s.workoutSession?.exercises?.[exIdx];
      if (!ex?.adhoc) return null;
      const exercises = s.workoutSession.exercises.filter((_, i) => i !== exIdx);
      return { workoutSession: { ...s.workoutSession, exercises } };
    });
  }
  closeExercisePicker() {
    this.setState((s) => ({ exercisePickerOpen: false, ...(s.exercisePickerMode === 'swap' ? { exercisePickerMode: 'routine', exercisePickerSwapId: null } : {}) }));
  }
  setExercisePickerQuery(e) {
    this.setState({ exercisePickerQuery: e.target.value });
  }
  setExercisePickerMuscle(m) {
    this.setState({ exercisePickerMuscle: m });
  }
  setExercisePickerCreateMuscle(m) {
    this.setState({ exercisePickerCreateMuscle: m });
  }
  setExercisePickerCreateTrackingType(t) {
    this.setState({ exercisePickerCreateTrackingType: t });
  }
  createAndAddExercise(name, muscleGroup, trackingType) {
    const conn = getConnection();
    if (!conn || !name.trim() || !muscleGroup) return;
    // WHERE it goes depends on which picker asked. This ignored the mode and
    // always routed to the routine, so creating a brand-new exercise
    // mid-session filed it in the library and then added it NOWHERE (no open
    // routine → silent early return) — or, worse, wrote it into his actual
    // program if a routine happened to be open behind the session.
    const toSession = this.state.exercisePickerMode === 'session' && this.state.workoutSession;
    api.addWorkoutExercise(conn, name.trim(), muscleGroup, trackingType).then(({ exercise }) => {
      if (!exercise?.id) throw new Error('the server did not return the new exercise');
      this.setState((s) => ({ liveWorkoutExercises: [...(s.liveWorkoutExercises || []), exercise] }));
      // pass the exercise ITSELF, never look it back up: the setState above
      // has not applied yet, so a lookup by id would find nothing
      if (toSession) this.addExerciseToSession(exercise);
      else this.addExerciseToRoutine(exercise.id);
    }).catch((e) => this.toastMsg('Could not add exercise: ' + e.message));
  }
  assignScheduleDay(day, routineId) {
    const conn = getConnection();
    if (!conn) return;
    api.setWorkoutScheduleDay(conn, day, routineId || null).then(({ schedule }) => {
      this.setState({ liveWorkoutSchedule: schedule });
    }).catch((e) => this.toastMsg('Could not update schedule: ' + e.message));
  }
  // Every start path asks first (src/sessionGuard.js): the 26 Sep loss was a
  // Begin button writing a fresh session over a recovered one.
  guardSessionStart(want) {
    const cur = this.state.workoutSession;
    const d = startDecision(cur, want);
    if (d === 'start') return false;
    this.setState({ trainTab: 'gym', workoutsView: 'session', sessionCancelConfirm: false });
    if (d === 'keep') {
      const n = tickedSets(cur);
      this.toastMsg(`${cur.routineName} is still open with ${n} set${n === 1 ? '' : 's'} logged — finish or discard it before starting another`);
    }
    return true;
  }
  // A MAKE-UP JOINS TODAY'S SESSION (mockup 128, his pick 29 Nov 2026): one
  // to three lifts due today go at the end of today's one workout, each
  // marked with the make-up it came from. `{ join: false }` is "Keep it
  // separate" in a hurry; src/makeupJoin.js is the rule.
  makeupJoinsFor(routine) {
    return makeupsToday({ routineId: routine?.id, schedule: this.state.liveWorkoutSchedule || {}, dayPlans: this.state.liveDayPlans || [], carryovers: this.state.liveCarryovers || [] }).join;
  }
  carryoverExercises(carryover) {
    const routines = this.state.liveWorkoutRoutines || [];
    const lastSetsFor = (exId) => {
      for (const r of routines) { const e = r.exercises.find((x) => x.exerciseId === exId); if (e?.lastSets?.length) return e.lastSets; }
      for (const r of routines) { const e = r.exercises.find((x) => x.exerciseId === exId); if (e?.startSets?.length) return e.startSets; }
      return null;
    };
    const lib = this.state.liveWorkoutExercises || [];
    return carryover.exercises.map((e) => {
      const last = lastSetsFor(e.exerciseId);
      const sets = last && last.length
        ? last.map((s) => ({ weight: s.weight, reps: s.reps, done: false }))
        : Array.from({ length: e.targetSets }, () => ({ weight: 0, reps: e.targetRepsLow || 0, done: false }));
      // a carry-over row keeps no muscle of its own; the library's is the truth
      const muscleGroup = e.muscleGroup || lib.find((x) => x.id === e.exerciseId)?.muscleGroup || '';
      return { exerciseId: e.exerciseId, name: e.name, muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh, coach: null,
        last: last && last.length ? { date: null, sets: last.map((s) => ({ weight: s.weight, reps: s.reps })) } : null,
        sets };
    });
  }
  startWorkoutSession(routine, { join = true } = {}) {
    if (this.guardSessionStart({ routineId: routine.id })) return;
    const progressions = this.state.liveWorkoutProgressions || {};
    const exercises = routine.exercises.map((e) => {
      // never done under this name: its grip/width variant's last sets
      // (server startSets, labelled startFrom), else the honest empty default
      const base = e.lastSets?.length ? e.lastSets : e.startSets?.length ? e.startSets : null;
      let sets = fitSets(base, e.targetSets)?.map((s) => ({ weight: s.weight, reps: s.reps, done: false }))
        || Array.from({ length: e.targetSets }, () => ({ weight: 0, reps: e.targetRepsLow, done: false }));
      // Coach progression: earned suggestions nudge the PREFILL only — what
      // gets logged is whatever actually happens on the floor.
      const coach = progressions[`${routine.id}:${e.exerciseId}`] || null;
      // a 'quality' prescription deliberately changes NO number — the whole
      // point is the same weight done better, so the prefill is left alone
      if (coach && coach.kind !== 'quality') {
        sets = sets.map((s) => coach.kind === 'weight'
          ? { ...s, weight: Math.round((Number(s.weight) + coach.delta) * 10) / 10 }
          : { ...s, reps: Number(s.reps) + coach.delta });
      }
      // DROP SETS: the routine's last n sets are drops, stepping down from the
      // top set (src/fitSets.js); Coach's weight nudge moves the top, so the
      // drops are re-derived from it rather than kept
      if (e.dropSets) sets = applyDrops(sets, e.dropSets, { keepRecorded: coach && coach.kind === 'weight' ? 0 : (base ? base.length : 0) });
      return { exerciseId: e.exerciseId, name: e.name, muscleGroup: e.muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh, ...(e.dropSets ? { dropSets: e.dropSets } : {}), coach,
        // last time's truth rides along — with a coach-nudged prefill the
        // comparison is otherwise invisible mid-session
        last: e.lastSets && e.lastSets.length ? { date: e.lastDate || null, sets: e.lastSets.map((s) => ({ weight: s.weight, reps: s.reps })) } : null,
        focusNote: e.tune?.focus || null,
        cues: e.cues || null,
        startFrom: !e.lastSets?.length && e.startSets?.length ? e.startFrom || null : null,
        sets };
    });
    // A SESSION GROWS OUT OF THE CARD HE TAPPED (13 Oct 2026, his call:
    // "the card grows into the session ... Apple fitness like"). The move is
    // getSnapshotBeforeUpdate's, as for every way into a session; no view
    // transition (its flushSync made the first render one 58 ms frame).
    // TODAY ONLY: the Coach card he said yes to changes this one session
    // (src/trainToday.js); the routine is as written for the next one
    const today = todayPlanFor(this.state.liveTrainToday, routine.id);
    const joins = join ? this.makeupJoinsFor(routine) : [];
    const planned = [...applyTrainToday(exercises, today),
      ...joins.flatMap((c) => this.carryoverExercises(c).map((x) => ({ ...x, joinedFrom: { carryoverId: c.id, routineName: c.sourceRoutineName } })))];
    // ONE COMMIT IN (fluidity round 4): the page's own state is adopted for
    // this session here (the keys SessionSummary's adopt() would set a commit
    // later, src/vals/valsSessionSummary.js), and the saved-at stamp starts
    // with it, so entering does not re-render the whole app twice more
    const startedAt = Date.now();
    this.setState({
      workoutsView: 'session',
      workoutSession: { routineId: routine.id, routineName: routine.name, exercises: planned, startedAt, ...(today ? { todayPlan: true } : {}),
        // the make-ups riding at the end: saving clears each one he did
        ...(joins.length ? { joined: joins.map((c) => ({ carryoverId: c.id, sourceRoutineName: c.sourceRoutineName, sourceRoutineId: c.sourceRoutineId || null, forDate: c.forDate, plannedAs: c.plannedAs || null, exercises: c.exercises })) } : {}) },
      sessionCancelConfirm: false,
      workoutSessionSavedAt: startedAt,
      sessionSumKey: String(startedAt), sessionSumLift: null, sessionSumSel: null, sessionSumPad: null,
      sessionRest: null, sessionSumVoice: null, sessionSumReceipt: null, sessionSumSheet: null, sessionSumGlance: null,
    });
  }
  // cockpit: exercise-level fields (note / anomaly / pain) — same immutable
  // update pattern as sets; unknown fields flow through to the save intact
  updateSessionExerciseField(exIdx, field, value) {
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => (i !== exIdx ? e : { ...e, [field]: value })),
      },
    }));
  }
  // The PAIN flow's hand-off: compose the physio-grade question and put it
  // to the Coach WITH the live session attached (doCoach does that), so the
  // triage lands in the mid-session pane where he's standing.
  askPainCoach(exIdx) {
    const p = this.state.sessionPain;
    const ex = this.state.workoutSession?.exercises?.[exIdx];
    if (!p?.area || !ex) return;
    const desc = `${p.area}${p.side ? ` (${p.side})` : ''}${p.when ? `, ${p.when}` : ''}${p.detail ? ` — ${p.detail}` : ''}`;
    this.updateSessionExerciseField(exIdx, 'pain', desc);
    this.setState({ sessionPain: null });
    this.doCoach(`PAIN report, mid-session on ${ex.name}: ${desc}. Triage this like a leading physio + S&C coach: should I stop this lift today, stretch/mobilise, or substitute a same-muscle alternative (name it)? Be honest if this is see-a-professional territory. If it's worth tracking, PROPOSE logging it to my Injury Log.`);
  }
  updateSessionSet(exIdx, setIdx, field, value) {
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => i !== exIdx ? e : {
          ...e, sets: e.sets.map((set, j) => j !== setIdx ? set : { ...set, [field]: value }),
        }),
      },
    }));
  }
  // PAUSE (his ask, 14 Oct): the clock stops; sets, rest and the draft carry
  // on as they are. The mirror to device + server rides the normal
  // workoutSession write, so a pause survives a relaunch.
  healthSyncNow() {
    const conn = getConnection();
    if (!conn) return;
    syncHealth({
      send: (date, metrics) => api.pushHealthKitDay(conn, date, metrics),
      // what the numbers feed: the health slice, the instruments, streaks, Train
      onSent: () => this.refreshSlices(['healthData', 'instruments', 'streaks', 'trainOverview']),
    });
  }
  pauseWorkoutClock() {
    if (!this.state.workoutSession || this.state.editingSessionId) return;
    this.setState((s) => ({ workoutSession: pauseSession(s.workoutSession, Date.now()), workoutSessionSavedAt: Date.now() }));
  }
  // he corrects the clock (the phone died mid-session and it kept counting)
  setWorkoutMinutes(minutes) {
    if (!this.state.workoutSession || this.state.editingSessionId) return;
    this.setState((s) => ({ workoutSession: setSessionMinutes(s.workoutSession, Date.now(), minutes), workoutSessionSavedAt: Date.now() }));
  }
  resumeWorkoutClock() {
    if (!this.state.workoutSession) return;
    this.setState((s) => ({ workoutSession: resumeSession(s.workoutSession, Date.now()), workoutSessionSavedAt: Date.now() }));
  }
  toggleSessionSetDone(exIdx, setIdx, { receipt = true } = {}) {
    // ticking a set is training: a paused clock starts again on its own
    if (isPaused(this.state.workoutSession) && !this.state.workoutSession?.exercises?.[exIdx]?.sets?.[setIdx]?.done) this.resumeWorkoutClock();
    // THE MOST TACTILE THING HE DOES. Mid-set, one hand, not looking — the hand
    // is the only sense available, and this screen had no haptic anywhere.
    const session = this.state.workoutSession;
    const ex = session?.exercises?.[exIdx];
    const set = ex?.sets?.[setIdx];
    if (!set) return;
    haptic('tick');
    if (receipt) {
      // local state only, so the Undo is the same toggle, but only on the set
      // it ticked: the same session, and that set still reading as ticked
      const done = !set.done;
      const startedAt = session.startedAt ?? null;
      const name = ex.name || 'that lift';
      tickReceipt({ key: `set:${startedAt}:${exIdx}:${setIdx}`, label: `${name}, set ${setIdx + 1}`, done, undo: () => {
        const now = this.state.workoutSession;
        if ((now?.startedAt ?? null) !== startedAt || !!now?.exercises?.[exIdx]?.sets?.[setIdx]?.done !== done) { this.toastMsg('That set changed since, so there is nothing to undo'); return; }
        this.toggleSessionSetDone(exIdx, setIdx, { receipt: false });
      } });
    }
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => i !== exIdx ? e : {
          ...e, sets: e.sets.map((set, j) => j !== setIdx ? set : { ...set, done: !set.done }),
        }),
      },
    }));
  }
  addSessionSet(exIdx) {
    haptic('tick');
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => {
          if (i !== exIdx) return e;
          const last = e.sets[e.sets.length - 1];
          return { ...e, sets: [...e.sets, { weight: last ? last.weight : 0, reps: last ? last.reps : e.targetRepsLow, done: false }] };
        }),
      },
    }));
  }
  removeSessionSet(exIdx, setIdx) {
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => i !== exIdx ? e : { ...e, sets: e.sets.filter((_, j) => j !== setIdx) }),
      },
    }));
  }
  // Drop an exercise from THIS session only — the program is untouched, and
  // it's reversible until the session is saved. Unticked sets already leave
  // no trace in history; this just gets it off the screen mid-workout when
  // he swaps in something else or cuts it short.
  toggleSessionExerciseSkipped(exIdx) {
    this.setState((s) => ({
      workoutSession: {
        ...s.workoutSession,
        exercises: s.workoutSession.exercises.map((e, i) => (i !== exIdx ? e : { ...e, skipped: !e.skipped })),
      },
    }));
  }
  requestCancelSession() {
    this.setState({ sessionCancelConfirm: true });
  }
  cancelSessionCancel() {
    this.setState({ sessionCancelConfirm: false });
  }
  restoreDiscardedSession() {
    const conn = getConnection();
    if (!conn) return;
    api.restoreDiscardedDraft(conn).then(({ draft }) => {
      this.setState({
        workoutSession: draft.workoutSession,
        editingSessionId: draft.editingSessionId || null,
        workoutSessionSavedAt: draft.savedAt || null,
        discardedDraft: null,
        workoutsView: 'session',
        trainTab: 'gym',
      });
      this.toastMsg('Workout restored — nothing was lost');
      // a restore over a session with logged sets is a swap: the server kept
      // that one as 'replaced', so offer it back the same way
      api.getDiscardedDraft(conn).then(({ draft: d }) => { if (d) this.setState({ discardedDraft: d }); }).catch(() => {});
    }).catch((e) => this.toastMsg('Could not restore: ' + e.message));
  }
  discardWorkoutSession() {
    this.sessionEndReason = 'discarded';
    const routineId = this.state.workoutSession?.routineId;
    // abandoning a history edit returns to history untouched
    if (this.state.editingSessionId) {
      this.setState({ workoutsView: 'history', workoutSession: null, editingSessionId: null, sessionCancelConfirm: false });
      return;
    }
    this.setState({ workoutsView: 'routine', openRoutineId: routineId, workoutSession: null, sessionCancelConfirm: false });
  }
  finishWorkoutSession() {
    const conn = getConnection();
    const session = this.state.workoutSession;
    if (!conn || !session) return;
    // ONE FINISH PER SESSION, decided synchronously (16 Oct 2026). His Pull
    // on 14 Oct was filed twice, 3.6 s apart, under two fresh keys: the
    // sessionFinishing lock is React state, so a second tap inside the same
    // frame got past it. The flag below holds before any re-render does.
    if (this.finishingSessionAt === session.startedAt) return;
    // Only ticked sets are history — an exercise with nothing ticked was
    // skipped and must not appear in the record at all.
    const exercises = session.exercises
      .filter((e) => !e.skipped) // dropped for today — never enters history
      .map((e) => ({
        exerciseId: e.exerciseId,
        name: e.name,
        // EVERY cockpit field rides the save — rir/setType/note/anomaly/pain
        // were being captured on screen and silently dropped here (found
        // 20 Aug while wiring the PR moment; the server validated them all
        // along). Data he typed must never evaporate between UI and disk.
        sets: e.sets.filter((s) => s.done).map((s) => ({
          weight: Number(s.weight) || 0, reps: Number(s.reps) || 0,
          rpe: s.rpe ? Number(s.rpe) : undefined, done: true,
          ...(s.rir !== '' && s.rir != null ? { rir: Number(s.rir) } : {}),
          ...(s.setType && s.setType !== 'working' ? { setType: s.setType } : {}),
        })),
        ...(e.note ? { note: e.note } : {}),
        ...(e.anomaly ? { anomaly: true } : {}),
        ...(e.pain ? { pain: e.pain } : {}),
      }))
      .filter((e) => e.sets.length);
    if (!exercises.length) {
      // a refusal — his finger did something and nothing happened
      this.toastFail('Nothing ticked yet — tick the sets you actually did, then finish');
      return;
    }
    haptic('commit');
    if (this.state.editingSessionId) {
      api.updateWorkoutSession(conn, this.state.editingSessionId, { exercises }).then(() => {
        this.sessionEndReason = 'finished';
        this.setState({ workoutsView: 'history', workoutSession: null, editingSessionId: null, sessionCancelConfirm: false });
        this.openWorkoutHistory(this.state.historyRoutineId);
        this.refreshWorkoutRoutines();
      }).catch((e) => this.toastMsg('Could not update session: ' + e.message));
      return;
    }
    // exercises with nothing ticked are "missed" — offer to push them to a day
    // (a joined make-up's untouched lifts are already owed on their own row)
    const missed = session.exercises
      .filter((e) => !e.joinedFrom && !e.sets.some((s) => s.done))
      .map((e) => ({ exerciseId: e.exerciseId, name: e.name, muscleGroup: e.muscleGroup, trackingType: e.trackingType, targetSets: e.targetSets, targetRepsLow: e.targetRepsLow, targetRepsHigh: e.targetRepsHigh }));
    const carryoverId = session.carryoverId || null;
    // THE MAKE-UPS THAT RODE AT THE END (mockup 128): each one he did any of
    // is cleared, and what he left of it stays owed on the same day
    const joinedClear = (session.joined || []).map((j) => {
      const mine = session.exercises.filter((e) => e.joinedFrom?.carryoverId === j.carryoverId);
      const did = new Set(mine.filter((e) => e.sets.some((x) => x.done)).map((e) => e.exerciseId));
      if (!did.size) return null;
      return { ...j, left: (j.exercises || []).filter((e) => !did.has(e.exerciseId)) };
    }).filter(Boolean);
    const payload = { routineId: session.routineId, routineName: session.routineName, exercises,
      // Stamped ONCE per finish, before either send path can run: the direct
      // POST and the offline-outbox replay below share this object, so the
      // server sees the same key twice and files the workout once. Without it
      // a lost RESPONSE (the request having landed) filed a second session.
      // The key is the SESSION's, not the tap's: a second finish of the same
      // workout (a double tap, a retry) sends the same key, and the server's
      // clientKey check files it once. A fresh UUID per call is what let the
      // 14 Oct Pull through twice.
      clientKey: session.clientKey || `session-${session.routineId}-${session.startedAt || Date.now()}`,
      // the finishing-early reason (cockpit chips) rides the record so the
      // Coach can notice the pattern and open the restructure conversation
      ...(this.state.sessionCutShort ? { cutShort: this.state.sessionCutShort } : {}),
      // a quick session's WHY (Coach's one-line rationale) is part of its record
      ...(session.rationale ? { rationale: session.rationale } : {}),
      // a make-up names the routine it finished, so the day stays made up
      // after the carry-over row is gone (his report, 26 Sep)
      ...(session.routineId === 'carryover' && session.sourceRoutineName ? { sourceRoutineName: session.sourceRoutineName, ...(session.sourceRoutineId ? { sourceRoutineId: session.sourceRoutineId } : {}) } : {}) };
    // THE TAP IS THE ONLY GESTURE the record's chime will ever get: iOS lets
    // only a tap start audio, and the server's answer arrives a moment later.
    // So Finish arms the effects context here; a confirmed record plays its
    // triad on it, and a finish with none lets it go.
    primeSfx();
    // the Finish button shows it is saving and cannot be tapped twice (13 Oct)
    this.setState({ sessionFinishing: true });
    this.finishingSessionAt = session.startedAt;
    withIdempotencyKey(idemSafe(payload.clientKey), () => api.completeWorkoutSession(conn, payload)).finally(() => { this.finishingSessionAt = null; this.setState({ sessionFinishing: false }); }).then(({ prs } = {}) => {
      // THE PERSONAL-BEST MOMENT (src/RecordMoment.jsx): the server's records,
      // compared at the resolution shown and joined to this session's lifts
      // for the hue and the kit. It stays until he dismisses it — no timer
      // (his instruction, 29 Sep) — and each lift gets its own moment.
      const records = confirmedRecords(prs, session.exercises);
      if (records.length) this.openRecordMoment(records);
      else releaseSfx();
      // finishing a makeup session consumes its carry-over
      if (carryoverId) api.removeCarryover(conn, carryoverId).then(() => this.loadCarryovers()).catch(() => {});
      const madeUp = joinedClear.length ? this.clearJoinedMakeups(conn, joinedClear) : null;
      const t = new Date(); t.setDate(t.getDate() + 1);
      const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
      this.sessionEndReason = 'finished'; // saved — the draft is a tombstone, not a discard
      this.setState({
        workoutsView: 'routines', openRoutineId: null, workoutSession: null, sessionCancelConfirm: false,
        finishMissed: missed.length ? missed : null,
        finishMissedDate: tomorrow,
        finishMissedRoutine: session.sourceRoutineName || session.routineName,
      });
      this.refreshWorkoutRoutines();
      if (madeUp) {
        // "Legs A saved · Push B made up", with Undo putting the make-up back
        tickReceipt({ key: `made-up:${session.startedAt}`, label: session.routineName, done: true,
          title: `${session.routineName} saved · ${madeUp.names} made up`, undo: madeUp.undo });
        // (lifts left undone are offered in their own card below; a toast
        // here would take the island from the receipt)
        return;
      }
      this.toastMsg(missed.length ? `Saved ✓ — ${missed.length} exercise${missed.length === 1 ? '' : 's'} not done; push ${missed.length === 1 ? 'it' : 'them'} to a day below` : 'Workout saved ✓');
    }).catch((e) => {
      releaseSfx(); // nothing will play on the context Finish armed
      if (isOfflineError(e)) {
        // the finished session lives in the persisted outbox now — safe to
        // close the active-session UI; it files the moment Nova reconnects.
        // The missed-exercise push-forward is offered offline too (14 Oct,
        // offline mode): its choice rides the Outbox behind the session.
        const t = new Date(); t.setDate(t.getDate() + 1);
        const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
        this.sessionEndReason = 'finished';
        this.setState({
          workoutsView: 'routines', openRoutineId: null, workoutSession: null, sessionCancelConfirm: false,
          finishMissed: missed.length ? missed : null,
          finishMissedDate: tomorrow,
          finishMissedRoutine: session.sourceRoutineName || session.routineName,
        });
        this.enqueueOutbox('session', `${session.routineName} session`, { payload, carryoverId, joinedClear }, idemSafe(payload.clientKey));
        this.noteOfflineSets(payload);
        this.toastMsg(missed.length
          ? `Saved on this phone; it files when your Mac is back. ${missed.length} exercise${missed.length === 1 ? '' : 's'} not done; push ${missed.length === 1 ? 'it' : 'them'} to a day below`
          : 'Saved on this phone; it files when your Mac is back');
        return;
      }
      this.toastMsg('Could not save workout: ' + e.message);
    });
  }
  // ---------- THE PERSONAL-BEST MOMENT (29 Sep 2026) ----------
  // Its own history entry, like the other sheets: the back swipe dismisses
  // it rather than going back a tab underneath it, and it carries the records
  // so a forward returns to it. UI state only; nothing here writes.
  openRecordMoment(records) {
    if (!Array.isArray(records) || !records.length) return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'record') window.history.replaceState({ ...st, records }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'record', records }, '');
    }
    this.setState({ prCelebration: records, prIndex: 0 });
  }
  // his dismissal of the one playing (outside the card, the ✕, the swipe,
  // Escape, Next): the next lift's moment, or, after the last, closed
  nextRecord() {
    const list = this.state.prCelebration || [];
    const i = this.state.prIndex || 0;
    if (i + 1 < list.length) { this.setState({ prIndex: i + 1 }); return; }
    this.closeRecordMoment();
  }
  // Skip all, and the end of the last: on its own entry, closing IS going
  // back; popH does the closing.
  closeRecordMoment() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'record') { window.history.back(); return; }
    this.setState({ prCelebration: null, prIndex: 0 });
  }
  // popstate's half: leaving the entry closes it, returning reopens it
  recordFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'record';
    if (!onEntry && this.state.prCelebration) return { prCelebration: null, prIndex: 0 };
    if (onEntry && !this.state.prCelebration && Array.isArray(st.records) && st.records.length) return { prCelebration: st.records, prIndex: 0 };
    return {};
  }
  // Park an in-progress session without finalizing it — stays fully
  // resumable (it's already mirrored to device storage) via the RESUME card.
  saveWorkoutForLater() {
    if (!this.state.workoutSession) return;
    this.setState({ workoutsView: 'routines', openRoutineId: null, sessionCancelConfirm: false });
    this.toastMsg('Progress saved — resume it any time from the card up top');
  }
  resumeWorkoutSession() {
    if (this.state.workoutSession) this.setState({ workoutsView: 'session' });
  }
  loadCarryovers() {
    const conn = getConnection();
    if (!conn) return;
    api.workoutCarryovers(conn).then(({ carryovers }) => this.setState({ liveCarryovers: carryovers })).catch(() => {});
    // the dated two-a-day plans from today on (mockup 104), for the day sheet
    const d = new Date();
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    api.dayPlans(conn, from).then(({ plans }) => this.setState({ liveDayPlans: plans || [] })).catch(() => {});
  }
  pushMissedToDay() {
    const conn = getConnection();
    if (!conn || !this.state.finishMissed) return;
    const idemKey = newIdempotencyKey('carryover');
    withIdempotencyKey(idemKey, () => api.addCarryover(conn, { forDate: this.state.finishMissedDate, sourceRoutineName: this.state.finishMissedRoutine, exercises: this.state.finishMissed }))
      .then(() => { const d = this.state.finishMissedDate; this.setState({ finishMissed: null }); this.loadCarryovers(); this.toastMsg(`Pushed to ${d} — it's waiting on Train`); })
      .catch((e) => {
        if (isOfflineError(e)) {
          // offline: the push waits in the Outbox behind the session it came
          // from, and reaches Train when the Mac answers (14 Oct)
          const d = this.state.finishMissedDate;
          this.enqueueOutbox('carryover', `Push to ${d}`, { forDate: d, sourceRoutineName: this.state.finishMissedRoutine, exercises: this.state.finishMissed }, idemKey);
          this.setState({ finishMissed: null });
          this.toastMsg(`Saved on this phone; it reaches Train for ${d} when your Mac is back`);
          return;
        }
        this.toastMsg('Could not push: ' + e.message);
      });
  }
  // A filed session's joined make-ups: each row goes, and a lift he left is
  // written back for the same day (one row per date and routine still holds,
  // workoutCarryover.js). Undo puts each row back as it was.
  clearJoinedMakeups(conn, cleared) {
    const back = (j, exercises) => api.addCarryover(conn, { forDate: j.forDate, sourceRoutineName: j.sourceRoutineName, exercises, ...(j.sourceRoutineId ? { sourceRoutineId: j.sourceRoutineId } : {}) });
    Promise.all(cleared.map((j) => api.removeCarryover(conn, j.carryoverId).then(() => (j.left?.length ? back(j, j.left) : null))))
      .then(() => this.loadCarryovers()).catch(() => this.loadCarryovers());
    return {
      names: [...new Set(cleared.map((j) => j.sourceRoutineName))].join(' and '),
      undo: () => {
        // the leftover rows first, so a restated row merges rather than doubles
        const live = this.state.liveCarryovers || [];
        Promise.all(cleared.map((j) => {
          const left = live.find((c) => c.forDate === j.forDate && c.sourceRoutineName === j.sourceRoutineName);
          return (left ? api.removeCarryover(conn, left.id) : Promise.resolve()).then(() => back(j, j.exercises));
        })).then(() => this.loadCarryovers()).catch((e) => this.toastMsg('Could not put the make-up back: ' + e.message));
      },
    };
  }
  dismissFinishMissed() { this.setState({ finishMissed: null }); }
  setFinishMissedDate(date) { this.setState({ finishMissedDate: date }); }
  startCarryoverSession(carryover) {
    if (this.guardSessionStart({ carryoverId: carryover.id })) return;
    const exercises = this.carryoverExercises(carryover);
    this.setState({ workoutsView: 'session', editingSessionId: null, workoutSession: { routineId: 'carryover', startedAt: Date.now(), routineName: `${carryover.sourceRoutineName} — makeup`,
      // the UNDERLYING routine, so a second push-forward names the routine and
      // not the display title — "Push — makeup — makeup" was breaking the
      // one-row-per-date-and-routine match in workoutCarryover.js
      sourceRoutineName: carryover.sourceRoutineName, sourceRoutineId: carryover.sourceRoutineId || null, carryoverId: carryover.id, exercises }, sessionCancelConfirm: false });
  }
  // "KEEP IT SEPARATE" (mockup 128): the make-up runs on its own after the
  // day's workout. The card changes at once; Undo joins it again.
  keepMakeupSeparate(id, separate = true) {
    const conn = getConnection();
    const c = (this.state.liveCarryovers || []).find((x) => x.id === id);
    if (!conn || !c) return;
    this.setState((s) => ({ liveCarryovers: (s.liveCarryovers || []).map((x) => (x.id !== id ? x : separate ? { ...x, separate: true } : (({ separate: _s, ...rest }) => rest)(x))) }));
    api.setCarryoverFlags(conn, id, { separate }).then(() => {
      this.loadCarryovers();
      if (separate) tickReceipt({ key: `makeup-separate:${id}`, label: c.sourceRoutineName, done: true, title: `${c.sourceRoutineName} make-up runs on its own`, undo: () => this.keepMakeupSeparate(id, false) });
    }).catch((e) => { this.toastMsg('Could not change the make-up: ' + e.message); this.loadCarryovers(); });
  }
  rescheduleCarryoverTo(id, forDate) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ carryoverRescheduleId: null });
    api.rescheduleCarryover(conn, id, forDate).then(() => { this.loadCarryovers(); })
      .catch((e) => this.toastMsg('Could not reschedule: ' + e.message));
  }
  removeCarryoverItem(id) {
    const conn = getConnection();
    if (!conn) return;
    api.removeCarryover(conn, id).then(() => { this.loadCarryovers(); })
      .catch((e) => this.toastMsg('Could not clear: ' + e.message));
  }
  // HOLD A MAKE-UP (his ask, 8 Dec 2026: "hold and select the makeup
  // sessions to then remove or change days", with no new section). In the
  // week, a held make-up opens the house long-press menu (spec #13, a bottom
  // sheet on the phone): move it to a day, or remove it. Each change rides
  // the island receipt with its one Undo. The day sheet's rules (mockup 128):
  // a make-up DAY moved onto a day with a workout becomes the make-up that
  // joins it, never a replacement for that workout; a day already holding
  // this routine's make-up is not offered (the server would merge the two,
  // and Undo could not split them again).
  dayHolds(iso) {
    const DAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const plan = (this.state.liveDayPlans || []).find((p) => p.date === iso);
    const ids = plan ? (plan.routineIds || []) : [(this.state.liveWorkoutSchedule || {})[DAY[new Date(`${iso}T12:00:00`).getDay()]]].filter(Boolean);
    const routines = this.state.liveWorkoutRoutines || [];
    const names = ids.filter((id) => id !== 'active-rest').map((id) => routines.find((r) => r.id === id)?.name).filter(Boolean);
    return { workout: names.length > 0, words: names.length ? names.join(' and ') : ids.includes('active-rest') ? 'Active rest' : 'Rest' };
  }
  openMakeupMenu(c, { x = 0, y = 0 } = {}) {
    if (!c || !getConnection() || this.state.demoMode) return;
    const days = moveDays(c, this.state.liveCarryovers || []);
    this.openContextMenu({
      x, y, title: makeupTitle(c),
      items: [
        ...days.map((d) => ({ label: `Move to ${d.word}`, hint: this.dayHolds(d.at).words, onSelect: () => this.moveMakeup(c, d.at, d.word) })),
        { label: 'Remove this make-up', danger: true, onSelect: () => this.removeMakeup(c) },
      ],
    });
  }
  makeupRefresh(conn) {
    this.loadCarryovers();
    api.trainOverview(conn).then((r) => this.setState({ liveTrainOverview: r })).catch(() => {});
  }
  moveMakeup(c, forDate, word) {
    const conn = getConnection();
    if (!conn) return;
    const name = `${c.sourceRoutineName} make-up`;
    const demote = demotesOn(c, this.dayHolds(forDate));
    api.rescheduleCarryover(conn, c.id, forDate)
      .then(() => (demote ? api.setCarryoverFlags(conn, c.id, { plannedAs: null }) : null))
      .then(() => {
        this.makeupRefresh(conn);
        tickReceipt({
          key: `mk-move:${c.id}`, label: name, done: true, title: `${name} moved to ${word}`,
          // back to its own day, and a make-up DAY again if it was one (the
          // flags route only clears the mark; adding it back restates it)
          undo: () => api.rescheduleCarryover(conn, c.id, c.forDate)
            .then(() => (demote ? api.addCarryover(conn, makeupBody(c)) : null))
            .then(() => this.makeupRefresh(conn))
            .catch((e) => this.toastMsg('Could not put it back: ' + e.message)),
        });
      })
      .catch((e) => { this.makeupRefresh(conn); this.toastMsg('Could not move it: ' + e.message); });
  }
  removeMakeup(c) {
    const conn = getConnection();
    if (!conn) return;
    const name = `${c.sourceRoutineName} make-up`;
    api.removeCarryover(conn, c.id)
      .then(() => {
        this.makeupRefresh(conn);
        tickReceipt({
          key: `mk-remove:${c.id}`, label: name, done: true, title: `Removed ${name}`,
          undo: () => api.addCarryover(conn, makeupBody(c))
            .then(() => this.makeupRefresh(conn))
            .catch((e) => this.toastMsg('Could not bring it back: ' + e.message)),
        });
      })
      .catch((e) => this.toastMsg('Could not remove it: ' + e.message));
  }
  editHistorySession(session) {
    // opening a past session in the editor must not write over live logged sets either
    if (this.state.editingSessionId !== session.id && this.guardSessionStart({ routineId: `edit:${session.id}` })) return;
    // Load a past session into the editor: every recorded set arrives
    // ticked (it happened); untick to remove it from the record on save.
    const exercises = session.exercises.map((e) => ({
      exerciseId: e.exerciseId, name: e.name,
      muscleGroup: e.muscleGroup || '', trackingType: e.trackingType || 'weight_reps',
      targetSets: e.sets.length, targetRepsLow: 0, targetRepsHigh: 0, coach: null,
      sets: e.sets.map((s) => ({ weight: s.weight, reps: s.reps, done: true })),
    }));
    this.setState({
      workoutsView: 'session', editingSessionId: session.id,
      workoutSession: { routineId: session.routineId, routineName: session.routineName, exercises },
      sessionCancelConfirm: false,
    });
  }
  deleteHistorySession(sessionId) {
    const conn = getConnection();
    if (!conn) return;
    api.deleteWorkoutSession(conn, sessionId).then(() => {
      this.openWorkoutHistory(this.state.historyRoutineId);
      this.refreshWorkoutRoutines();
      this.toastMsg('Session deleted — exercise prefills recomputed');
    }).catch((e) => this.toastMsg('Could not delete: ' + e.message));
  }
  openWorkoutHistory(routineId) {
    this.pushTrainEntry('history', routineId || null);
    this.setState({ workoutsView: 'history', historyRoutineId: routineId || null, liveWorkoutHistory: null });
    this.loadWorkoutHistory(routineId);
  }
  loadWorkoutHistory(routineId) {
    const conn = getConnection();
    if (!conn) return;
    // no routineId → ALL sessions, which is the only way impromptu ('impromptu')
    // and makeup ('carryover') sessions are visible/editable at all
    // OFFLINE MODE (2 Nov 2026): a failed read used to set an empty history,
    // which the screen rendered as "No sessions logged yet" — a false
    // sentence about 80+ real sessions. Now a miss falls back to the copy
    // kept on this phone (warmHistory), says how old it is, or says there is
    // none here yet. Sessions finished offline join it, marked.
    api.workoutSessions(conn, routineId ? { routineId } : undefined)
      .then(({ sessions }) => {
        this.setState((s) => ({ liveWorkoutHistory: historyWithQueued(sessions, s.outbox, routineId), workoutHistoryOffline: null }));
        if (!routineId) this.keepHistory(sessions);
      })
      .catch(() => this.historyFromCopy(routineId));
  }
  keepHistory(sessions) {
    if (!Array.isArray(sessions)) return;
    this.historyCopy = { savedAt: new Date().toISOString(), sessions };
    idbSet('workoutHistory', this.historyCopy).catch(() => {});
  }
  async readHistoryCopy() {
    if (this.historyCopy) return this.historyCopy;
    try { this.historyCopy = await idbGet('workoutHistory'); } catch { this.historyCopy = null; }
    return this.historyCopy;
  }
  async historyFromCopy(routineId) {
    const copy = await this.readHistoryCopy();
    if (!copy?.sessions) { this.setState((s) => ({ liveWorkoutHistory: historyWithQueued([], s.outbox, routineId), workoutHistoryOffline: { savedAt: null } })); return; }
    const list = routineId ? copy.sessions.filter((x) => x.routineId === routineId) : copy.sessions;
    this.setState((s) => ({ liveWorkoutHistory: historyWithQueued(list, s.outbox, routineId), workoutHistoryOffline: { savedAt: copy.savedAt } }));
  }
  // the phone keeps his whole history after a sync (at most every 6 h), so
  // Train's history, an added lift's prefill and its card work with no Mac
  warmHistory() {
    const conn = getConnection();
    if (!conn || Date.now() - (this.historyWarmedAt || 0) < 6 * 3600_000) return;
    this.historyWarmedAt = Date.now();
    api.workoutSessions(conn).then(({ sessions }) => this.keepHistory(sessions)).catch(() => { this.historyWarmedAt = 0; });
  }
  // A session finished with no Mac moves the next prefill now, the way the
  // Mac would once it files: each lift's last sets become what he just did.
  // The next real sync replaces this with the Mac's own numbers.
  noteOfflineSets(payload) {
    const done = new Map((payload?.exercises || []).map((e) => [e.exerciseId, e.sets.map((x) => ({ weight: x.weight, reps: x.reps }))]));
    if (!done.size) return;
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    this.setState((s) => ({
      liveWorkoutRoutines: (s.liveWorkoutRoutines || []).map((r) => (!(r.exercises || []).some((e) => done.has(e.exerciseId)) ? r : {
        ...r, exercises: r.exercises.map((e) => (done.has(e.exerciseId) ? { ...e, lastSets: done.get(e.exerciseId), lastDate: today } : e)),
      })),
    }), () => this.saveOfflineCopy());
  }
  backFromWorkoutHistory() {
    if (typeof window !== 'undefined' && window.history.state?.novaView === 'trainPage' && window.history.state?.page === 'history' && window.history.state?.novaOverlay == null) { window.history.back(); return; }
    this.setState({ workoutsView: this.state.historyRoutineId ? 'routine' : 'routines' });
  }
  selectNote(id, { quiet = false } = {}) {
    // note card → reader morphs like a recipe card → its detail. A choice
    // made FOR him (the sync preselecting the newest note) is quiet: it ran
    // a whole-page view transition on every sync, on whatever screen he was
    // on, photographing the glass chrome mid-cross-fade (the doubled, dimmed
    // frame filmed on Home on 4 Nov; the 17 Sep glass rule). Off the Notes
    // screen there is no card to morph from either: the hand-off carries him
    // there (src/handoff.js)
    if (quiet || this.state.screen !== 'notes') this.setState({ openNoteId: id });
    else this.withTransition(() => this.setState({ openNoteId: id }));
    this.ensureNoteDetail(id);
  }
  // Library: open a source — the cover morphs into the detail header. The
  // detail is cached per id and single-flighted, same pattern (and same
  // reasoning) as ensureNoteDetail above.
  openLibraryItem(id) {
    this.withTransition(() => this.setState({ libraryOpenId: id, screen: 'library' }));
    this.ensureLibraryDetail(id);
  }
  closeLibraryItem() {
    this.withTransition(() => this.setState({ libraryOpenId: null }));
  }
  // MENTORS (slice 1, 22 Nov 2026): the people Nova studies, as Library tiles
  // (GET /api/mentors), and a mentor's own page, a history level of its own
  // so the back swipe closes it (the recipe's reason). The page reads and
  // refreshes its own data (src/mentors/MentorPage.jsx).
  loadMentors() {
    const conn = getConnection();
    if (!conn || this.mentorsInFlight) return;
    this.mentorsInFlight = api.mentors(conn)
      .then((r) => this.setState({ liveMentors: r.people || [] }))
      .catch(() => {})
      .finally(() => { this.mentorsInFlight = null; });
  }
  openMentor(id) {
    if (!id) return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'mentor') window.history.replaceState({ ...st, mentorId: id }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'mentor', mentorId: id }, '');
    }
    this.setState({ mentorOpenId: id });
  }
  closeMentor() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'mentor') { window.history.back(); return; }
    this.setState({ mentorOpenId: null });
    this.loadMentors();
  }
  // popstate's half: leaving the page's entry closes it; Forward reopens it
  mentorFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'mentor';
    const news = this.mentorNewsFromHistory();
    if (!onEntry && this.state.mentorOpenId) { this.loadMentors(); return { mentorOpenId: null, ...news }; }
    if (onEntry && !this.state.mentorOpenId && st.mentorId) return { mentorOpenId: st.mentorId, ...news };
    return news;
  }
  // MENTORS NEWS (slice 2, 25 Nov 2026): the News page, opened from Library ›
  // Mentors; a history level of its own, the same recipe as a mentor's page
  openMentorNews() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay !== 'mentorNews') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'mentorNews' }, '');
    }
    this.setState({ mentorNewsOpen: true });
  }
  closeMentorNews() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'mentorNews') { window.history.back(); return; }
    this.setState({ mentorNewsOpen: false });
    this.loadMentors();
  }
  mentorNewsFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'mentorNews';
    if (!onEntry && this.state.mentorNewsOpen) { this.loadMentors(); return { mentorNewsOpen: false }; }
    if (onEntry && !this.state.mentorNewsOpen) return { mentorNewsOpen: true };
    return {};
  }
  ensureLibraryDetail(id, force = false) {
    if (!id) return;
    const have = this.state.liveLibraryDetails[id];
    if (have && !have.error && !force) return;
    const conn = getConnection();
    if (!conn) return;
    if (!this.libraryDetailInFlight) this.libraryDetailInFlight = new Set();
    if (this.libraryDetailInFlight.has(id)) return;
    this.libraryDetailInFlight.add(id);
    if (force) this.setState((s) => { const d = { ...s.liveLibraryDetails }; delete d[id]; return { liveLibraryDetails: d }; });
    api.libraryItem(conn, id).then((detail) => {
      this.setState((s) => ({ liveLibraryDetails: { ...s.liveLibraryDetails, [id]: detail } }));
    }).catch(() => {
      this.setState((s) => ({ liveLibraryDetails: { ...s.liveLibraryDetails, [id]: { error: true } } }));
    }).finally(() => this.libraryDetailInFlight.delete(id));
  }
  ensureNoteDetail(id) {
    // a stored error sentinel counts as "not loaded" so re-selecting retries
    if (!id || (this.state.liveNoteDetails[id] && !this.state.liveNoteDetails[id].error)) return;
    const conn = getConnection();
    if (!conn) return;
    // SINGLE-FLIGHT. Now that pointerdown prefetches and the click still calls
    // this, one tap reaches here twice — and the second call arrives before
    // the first response has landed in state, so the "already loaded" guard
    // above cannot see it. Without this key, intent-prefetch would double
    // every note fetch instead of speeding it up.
    if (!this.noteDetailInFlight) this.noteDetailInFlight = new Set();
    if (this.noteDetailInFlight.has(id)) return;
    this.noteDetailInFlight.add(id);
    api.noteDetail(conn, id).then((detail) => {
      this.setState((s) => ({ liveNoteDetails: { ...s.liveNoteDetails, [id]: detail } }));
    }).catch(() => {
      // an error sentinel — the silent catch left the pane on "Loading…" forever
      this.setState((s) => ({ liveNoteDetails: { ...s.liveNoteDetails, [id]: { error: true } } }));
    }).finally(() => this.noteDetailInFlight.delete(id));
  }
  // THE STRUCTURED SUMMARY first (mockup 98, server/lib/reviewSummary.js):
  // written once per page body and cached on the Mac. If it fails or its
  // output does not validate, the plain note summary stands in, with no
  // structure faked around it.
  ensureReviewSummary(pageId) {
    const conn = getConnection();
    const have = this.state.liveReviewStructured?.[pageId];
    if (!conn || !pageId || have !== undefined) return;
    const put = (v) => this.setState((s) => ({ liveReviewStructured: { ...s.liveReviewStructured, [pageId]: v } }));
    const fail = () => { put(''); this.ensurePlainReviewSummary(pageId); };
    put(null); // null = loading
    api.reviewSummary(conn, pageId).then((res) => {
      if (res.summary) { put(res.summary); return; }
      if (!res.jobId) { fail(); return; }
      this.startPoll(`rvsum:${pageId}`, () => api.reviewSummaryJob(conn, res.jobId), {
        intervalMs: 1500,
        onReady: (job) => put(job.result.summary),
        onError: fail,
      });
    }).catch(fail);
  }
  ensurePlainReviewSummary(pageId) {
    const conn = getConnection();
    if (!conn || !pageId || this.state.liveReviewSummaries[pageId] !== undefined) return;
    this.setState((s) => ({ liveReviewSummaries: { ...s.liveReviewSummaries, [pageId]: null } })); // null = loading
    api.startNoteSummary(conn, pageId).then((res) => {
      if (res.summary) {
        this.setState((s) => ({ liveReviewSummaries: { ...s.liveReviewSummaries, [pageId]: res.summary } }));
      } else if (res.jobId) {
        this.pollReviewSummary(pageId, res.jobId);
      }
    }).catch(() => this.setState((s) => ({ liveReviewSummaries: { ...s.liveReviewSummaries, [pageId]: '' } })));
  }
  pollReviewSummary(pageId, jobId) {
    const conn = getConnection();
    if (!conn) return;
    this.startPoll(`summary:${pageId}`, () => api.noteSummaryJob(conn, jobId), {
      intervalMs: 1200,
      onReady: (job) => this.setState((s) => ({ liveReviewSummaries: { ...s.liveReviewSummaries, [pageId]: job.result.summary } })),
      // '' = failed, the UI falls back to the page title
      onError: () => this.setState((s) => ({ liveReviewSummaries: { ...s.liveReviewSummaries, [pageId]: '' } })),
    });
  }
  // THE DAILY REVIEW — the forgetting-curve queue (server/lib/conceptReview.js).
  // The pick lives on the server alone now: no date-hash twin to keep in
  // sync with dispatch.js, nothing to drift.
  async refreshReviewToday() {
    const conn = getConnection();
    if (!conn) return;
    try {
      const today = await api.reviewToday(conn);
      this.setState({ liveReviewToday: today });
      const open = this.currentReviewItem(today);
      if (open) { this.ensureNoteDetail(open.id); this.ensureReviewSummary(open.id); }
    } catch { /* the card shows its own "Mac unreachable" state from liveReviewToday staying null/stale */ }
  }
  // Which item is on screen: his own tap (reviewOpenId) if it's still in
  // today's queue, a drawn-early extra, else the first not-yet-answered
  // item, else simply the first — never undefined while items exist.
  currentReviewItem(today = this.state.liveReviewToday) {
    return pickReviewItem({ items: today?.items, drawnExtra: this.state.reviewDrawnExtra, openId: this.state.reviewOpenId });
  }
  openReviewItem(id) {
    this.setState({ reviewOpenId: id, reviewDrawnExtra: null });
  }
  // ---------- YOUR PROGRAM (mockup 145, 22 Dec 2026) ----------
  // A page over Train with its own history entry (the review sheet's
  // pattern): the edge swipe and Back close it; closing IS going back on
  // its entry, and popH does the closing. Nothing here writes on its own:
  // a tick or cross goes to the server by the finding's key, and the
  // server files the change it computed, on the inbox rails with Undo.
  loadTrainProgram() {
    const conn = getConnection();
    if (!conn) return Promise.resolve(null);
    return api.trainProgram(conn)
      .then((r) => { this.setState({ liveTrainProgram: r, programError: null }); return r; })
      .catch((e) => { this.setState({ programError: plainCause(e) }); return null; });
  }
  openProgram() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay !== 'program') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'program' }, '');
    }
    if (!this.state.programOpen) this.setState({ programOpen: true, programHeld: {} });
    this.loadTrainProgram();
  }
  closeProgram() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'program') { window.history.back(); return; }
    if (this.state.programOpen) this.setState({ programOpen: false, programHeld: {} });
  }
  // leave the page, then do something on Train (open a routine, ask Coach):
  // the page's entry is popped first so the next entry lands on Train's
  leaveProgramThen(fn) {
    this.closeProgram();
    setTimeout(fn, 220);
  }
  programFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'program';
    if (!onEntry && this.state.programOpen) return { programOpen: false, programHeld: {} };
    if (onEntry && !this.state.programOpen) return { programOpen: true };
    return {};
  }
  // his tick (yes) or cross (no) on one finding or several ("Yes to all").
  // The rows are held where they stood, acted out, and the receipt's Undo
  // takes back every change the server filed.
  decideProgram(rows, yes) {
    const conn = getConnection();
    const list = (rows || []).filter(Boolean);
    if (!conn || !list.length) return;
    const keys = list.map((r) => r.key);
    if (keys.some((k) => this.state.programBusy[k])) return;
    haptic(yes ? 'commit' : 'tick');
    this.setState((s) => ({ programBusy: { ...s.programBusy, ...Object.fromEntries(keys.map((k) => [k, yes ? 'yes' : 'no'])) } }));
    const settle = () => this.setState((s) => ({ programBusy: Object.fromEntries(Object.entries(s.programBusy).filter(([k]) => !keys.includes(k))) }));
    api.trainProgramDecide(conn, keys, yes).then(({ results = [] }) => {
      settle();
      const ok = results.filter((r) => r.ok);
      const failed = results.filter((r) => !r.ok);
      const prev = this.state.liveTrainProgram;
      const order = [...(prev?.coach?.rows || []), ...(prev?.findings || [])].map((f) => f.key);
      this.setState((s) => ({ programHeld: { ...s.programHeld, ...Object.fromEntries(ok.map((r) => {
        const row = list.find((x) => x.key === r.key);
        return [r.key, { yes: !!yes, row, at: order.indexOf(r.key), ids: (r.filed || []).map((f) => f.id) }];
      })) } }));
      const ids = ok.flatMap((r) => (r.filed || []).filter((f) => !f.research).map((f) => f.id));
      if (ok.length) {
        const one = list.find((x) => x.key === ok[0].key);
        const title = ok.length > 1 ? `${ok.length} changes ${yes ? 'made' : 'set aside'}`
          : (ok[0].filed || []).length ? String(ok[0].filed[0].title || '').replace(/^Coach:\s*/, '') : yes ? 'Done' : 'Set aside';
        tickReceipt({ key: `program:${keys.join('|')}:${yes ? 'y' : 'n'}`, label: one?.bold || 'Your program', done: true, title, undo: ids.length ? () => this.undoProgram(ids, ok.map((r) => r.key)) : undefined });
      }
      if (failed.length) this.toastMsg(failed[0].error);
      // the change shows everywhere it lands: the rotation's days, the block, Train
      this.loadTrainProgram();
      this.refreshWorkoutRoutines();
      api.trainOverview(conn).then((r) => this.setState({ liveTrainOverview: r })).catch(() => {});
    }).catch((e) => { settle(); this.toastMsg(plainCause(e)); });
  }
  undoProgram(ids, keys = []) {
    const conn = getConnection();
    if (!conn) return;
    Promise.all(ids.map((id) => api.inboxUndo(conn, id)))
      .then(() => {
        this.setState((s) => ({ programHeld: Object.fromEntries(Object.entries(s.programHeld).filter(([k]) => !keys.includes(k))) }));
        this.loadTrainProgram();
        this.refreshWorkoutRoutines();
        api.trainOverview(conn).then((r) => this.setState({ liveTrainOverview: r })).catch(() => {});
      })
      .catch((e) => this.toastMsg(`Could not undo: ${plainCause(e)}`));
  }
  // THE SHEET (mockup 96 Part 3) — "Open the page" on the card. Its own
  // history entry, the novaFocus pattern: closing IS going back on its own
  // entry, popH does the closing on a swipe or Back elsewhere.
  openReviewSheet() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay !== 'reviewSheet') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'reviewSheet' }, '');
    }
    const item = this.currentReviewItem();
    if (item) this.ensureNoteDetail(item.id); // demo mode has no live item — the sheet shows its scripted content instead
    if (!this.state.reviewSheetOpen) this.setState({ reviewSheetOpen: true });
  }
  closeReviewSheet() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'reviewSheet') { window.history.back(); return; }
    if (this.state.reviewSheetOpen) this.setState({ reviewSheetOpen: false });
  }
  reviewSheetFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'reviewSheet';
    // the Skill sets sheet (mockup 97) rides along: its own entry, same rule;
    // and a mentor's page (Mentors, slice 1), the same way
    const skill = { ...this.skillSheetFromHistory(), ...this.mentorFromHistory() };
    if (!onEntry && this.state.reviewSheetOpen) return { reviewSheetOpen: false, ...skill };
    if (onEntry && !this.state.reviewSheetOpen) return { reviewSheetOpen: true, ...skill };
    return skill;
  }
  // "DRAW ONE EARLY" (his call, 11 Oct): the shuffle reel survives only
  // here, once the day's reviews are done. The draw is real (the server's
  // never-logged pool; the demo's invented one), the reel spins through
  // pages that have never been reviewed and lands on it, and it enters as
  // new the moment he answers it.
  drawReviewEarly(demo = false, lane = 'mind') {
    if (this.state.reviewDrawBusy || this.state.reviewSpin) return;
    const land = (item, pool) => {
      const others = pool.filter((t) => t && t !== item.title);
      for (let i = others.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [others[i], others[j]] = [others[j], others[i]]; }
      const rows = [...others.slice(0, 8), item.title];
      haptic('tick');
      this.setState({ reviewDrawBusy: false, reviewSpin: { rows, item } });
    };
    if (demo) { land(demoDrawn(localISO(), this.state.reviewDemoAnswers), DEMO_UNREVIEWED); return; }
    const conn = getConnection();
    const today = this.state.liveReviewToday;
    if (!conn || !today || today.total === 0 || today.doneCount < today.total) return;
    this.setState({ reviewDrawBusy: true });
    api.reviewDraw(conn, lane).then(({ item }) => {
      this.ensureNoteDetail(item.id);
      this.ensureReviewSummary(item.id);
      const pool = (this.state.liveNotes || []).filter((n) => /^(concept|topic)$/i.test(n.type || '')).map((n) => n.title);
      land(item, pool);
    }).catch((e) => { this.setState({ reviewDrawBusy: false }); this.toastMsg(lane === 'body' && e.status === 404 ? 'Every body page has been reviewed already' : 'Could not draw a concept: ' + e.message); });
  }
  finishReviewSpin() {
    const spin = this.state.reviewSpin;
    if (!spin) return;
    this.setState({ reviewSpin: null, reviewDrawnExtra: spin.item, reviewOpenId: spin.item.id, reviewJust: null });
  }
  // ONE TAP after reading (mockup 96). Got it / Fuzzy / Forgot are acted out
  // at once: `reviewJust` holds the grade and the page's step before it, so
  // the card shows where the page went and stays on that page until Next.
  // Next before answering records 'read' (his call: answering is optional)
  // and moves straight on. The write rides the Inbox rails; the pill's Undo
  // takes it back. Demo mode answers its own invented day the same way.
  answerReview(item, grade, before = {}) {
    if (!item?.id) return;
    const step = nextReviewStep(before.step || 0, grade);
    const due = shiftISO(localISO(), REVIEW_GAPS[step]);
    const title = `${item.title} · back ${new Date(`${due}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '')}`;
    const held = grade === 'read' ? null : { id: item.id, grade, step: before.step || 0, due: before.due || null };
    haptic('commit');
    if (item.demo) {
      const prev = this.state.reviewDemoAnswers || {};
      this.setState({ reviewDemoAnswers: { ...prev, [item.id]: grade }, reviewJust: held, reviewOpenId: held ? item.id : null, ...(held ? {} : { reviewDrawnExtra: null }) });
      tickReceipt({
        key: `review:${item.id}`, label: item.title, title,
        undo: () => {
          const { [item.id]: _gone, ...rest } = this.state.reviewDemoAnswers || {};
          this.setState({ reviewDemoAnswers: rest, reviewJust: null, reviewOpenId: item.id });
        },
      });
      return;
    }
    const conn = getConnection();
    if (!conn) return;
    this.setState({ reviewJust: held, reviewOpenId: held ? item.id : null, ...(held ? {} : { reviewDrawnExtra: null }) });
    api.reviewAnswer(conn, item.id, grade).then(({ record }) => {
      this.refreshReviewToday();
      tickReceipt({
        key: `review:${item.id}`, label: item.title, title,
        undo: () => {
          if (!record?.id) return;
          this.setState((s) => (s.reviewJust?.id === item.id ? { reviewJust: null, reviewOpenId: item.id } : null));
          api.inboxUndo(conn, record.id).then(() => this.refreshReviewToday()).catch((e) => this.toastMsg('Could not undo: ' + e.message));
        },
      });
    }).catch((e) => {
      this.setState((s) => (s.reviewJust?.id === item.id ? { reviewJust: null } : null));
      this.toastMsg(`Could not save that answer: ${e.message}`);
    });
  }
  // "···" on the Home card (mockup 98, his call): the three recall grades
  // sit behind it; the full view always shows them
  toggleReviewGrades() {
    haptic('tick');
    this.setState((s) => ({ reviewGradesOpen: !s.reviewGradesOpen }));
  }
  // SHUFFLE, in the full view only (his call, mockup 98): another of
  // today's unanswered pages if there is one, else one drawn from the
  // never-reviewed pool, which enters as new the moment he answers it
  shuffleReview(nextId, demo = false) {
    haptic('tick');
    if (nextId) {
      this.setState({ reviewOpenId: nextId, reviewDrawnExtra: null, reviewJust: null, reviewGradesOpen: false });
      this.ensureNoteDetail(nextId); this.ensureReviewSummary(nextId);
      return;
    }
    if (demo) {
      const item = demoDrawn(localISO(), this.state.reviewDemoAnswers);
      this.setState({ reviewDrawnExtra: item, reviewOpenId: item.id, reviewJust: null, reviewGradesOpen: false });
      return;
    }
    const conn = getConnection();
    if (!conn || this.state.reviewDrawBusy) return;
    this.setState({ reviewDrawBusy: true });
    api.reviewDraw(conn).then(({ item }) => {
      this.ensureNoteDetail(item.id); this.ensureReviewSummary(item.id);
      this.setState({ reviewDrawBusy: false, reviewDrawnExtra: item, reviewOpenId: item.id, reviewJust: null, reviewGradesOpen: false });
    }).catch((e) => { this.setState({ reviewDrawBusy: false }); this.toastMsg('Could not draw another concept: ' + e.message); });
  }
  // Next after an answer: only moves on (the answer is already written)
  reviewNext() {
    this.setState((s) => ({ reviewGradesOpen: false, reviewJust: null, reviewOpenId: null, reviewDrawnExtra: s.reviewJust && s.reviewDrawnExtra?.id === s.reviewJust.id ? null : s.reviewDrawnExtra }));
  }
  openDailyReview() {
    const item = this.currentReviewItem();
    if (item) { this.selectNote(item.id); this.navigate('notes'); } else this.navigate('notes');
  }
  toggleReviewReflect() {
    this.setState((s) => ({ reviewReflectOpen: !s.reviewReflectOpen, reviewReflectText: '', reviewReflectError: null, reviewReflectPromptText: null }));
  }
  setReviewReflectText(e) {
    this.setState({ reviewReflectText: typeof e === 'string' ? e : e.target.value });
  }
  generateReviewReflectPrompt() {
    const conn = getConnection();
    const item = this.currentReviewItem();
    if (!conn || !item) return;
    this.setState({ reviewReflectPromptBusy: true });
    api.startJournalPrompt(conn, item.title, item.gist || '').then(({ jobId }) => {
      this.startPoll('reviewPrompt', () => api.journalPromptJob(conn, jobId), {
        onReady: (job) => this.setState({ reviewReflectPromptBusy: false, reviewReflectPromptText: job.result.prompt }),
        onError: (msg) => {
          this.setState({ reviewReflectPromptBusy: false });
          this.toastMsg('Could not generate a prompt: ' + msg);
        },
      });
    }).catch((e) => {
      this.setState({ reviewReflectPromptBusy: false });
      this.toastMsg('Could not generate a prompt: ' + e.message);
    });
  }
  saveReviewReflection() {
    const conn = getConnection();
    const text = this.state.reviewReflectText.trim();
    const page = this.currentReviewItem();
    if (!conn || !text || !page) return;
    this.setState({ reviewReflectBusy: true });
    api.addJournalEntry(conn, text, page.title).then(() => {
      this.setState({ reviewReflectBusy: false, reviewReflectOpen: false, reviewReflectText: '', reviewReflectPromptText: null });
      this.toastMsg('Reflection saved to your journal ✓');
      this.refreshJournalEntries();
    }).catch((e) => {
      this.setState({ reviewReflectBusy: false });
      this.toastMsg('Could not save reflection: ' + e.message);
    });
  }
  refreshJournalEntries() {
    const conn = getConnection();
    if (!conn) return;
    api.journalEntries(conn, 30).then(({ entries }) => this.setState({ liveJournalEntries: entries })).catch(() => {});
  }
  setJournalComposerText(e) {
    this.setState({ journalComposerText: typeof e === 'string' ? e : e.target.value });
  }
  generateJournalPrompt() {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ journalPromptBusy: true });
    api.startJournalPrompt(conn, null, null).then(({ jobId }) => {
      this.startPoll('journalPrompt', () => api.journalPromptJob(conn, jobId), {
        onReady: (job) => this.setState({ journalPromptBusy: false, journalPromptText: job.result.prompt }),
        onError: (msg) => {
          this.setState({ journalPromptBusy: false });
          this.toastMsg('Could not generate a prompt: ' + msg);
        },
      });
    }).catch((e) => {
      this.setState({ journalPromptBusy: false });
      this.toastMsg('Could not generate a prompt: ' + e.message);
    });
  }
  // submitJournalEntry and the rest of his Journal live in src/journalActions.js
  toggleJournalDay(date) {
    this.setState((s) => ({ journalOpenDate: s.journalOpenDate === date ? null : date }));
  }
  async testSettingsConnection() {
    this.setState({ settingsTestStatus: 'testing', settingsTestMessage: 'Testing…' });
    try {
      const { noteCount } = await testConnection(this.state.settingsBaseUrl, this.state.settingsToken);
      this.setState({ settingsTestStatus: 'ok', settingsTestMessage: `Connected — ${noteCount} notes found.` });
    } catch (e) {
      this.setState({ settingsTestStatus: 'error', settingsTestMessage: e.message || 'Connection failed.' });
    }
  }
  saveSettingsConnection() {
    const { settingsBaseUrl, settingsToken } = this.state;
    if (!settingsBaseUrl || !settingsToken) { this.toastMsg('Enter a backend URL and token first'); return; }
    setConnection({ baseUrl: settingsBaseUrl, token: settingsToken });
    // scripted demo conversations must not linger inside a now-live session
    this.setState({ connectionStatus: 'connecting', coachChat: [], voiceChat: [], recipeChat: [] });
    this.toastMsg('Saved — loading your real vault…');
    this.refreshLiveData();
  }
  disconnectSettings() {
    setConnection(null);
    clearLiveCache();
    const cleared = {};
    for (const key of CACHED_LIVE_KEYS) cleared[key] = null;
    this.setState({
      ...cleared,
      connectionStatus: 'demo', lastSyncAt: null,
      settingsBaseUrl: '', settingsToken: '', settingsTestStatus: 'idle', settingsTestMessage: '',
      liveNoteDetails: {}, liveReviewSummaries: {}, liveReviewStructured: {}, liveRecipePhotoUrls: {}, liveRecipesEmpty: false,
      rotationShowExtra: false, recipeAddOpen: false, openNoteId: 'n1',
      // workoutSession deliberately NOT cleared: nulling it here made the
      // mirror delete the draft — a reconnect cycle (the PWA's occasional
      // "shows demo data, re-enter the token" glitch) silently destroyed an
      // in-progress workout. A draft survives disconnects.
      workoutsView: 'routines', openRoutineId: null, liveWorkoutHistory: null,
    });
    this.gNodes = null; // rebuild the galaxy from mock data
    this.toastMsg('Disconnected — back to demo data (your workout draft is kept)');
  }

  // ---------- transcript ingest ----------
  openIngestModal() {
    if (!getConnection()) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({ ingestModalOpen: true, ingestText: '', ingestSourceUrl: '', ingestBookTitle: '', ingestBookAuthor: '', ingestFile: null, ingestPerson: '' });
  }
  closeIngestModal() {
    this.setState({ ingestModalOpen: false });
  }
  onIngestFile(e) {
    const file = e.target.files?.[0];
    // Clear the input NOW: a file input keeps its value, so picking the SAME
    // file after a failure fires no change event and the retry silently does
    // nothing — which is exactly what his second Atomic Habits attempt did.
    e.target.value = '';
    if (!file) return;
    // EPUB and PDF are BINARY — FileReader.readAsText mangles every byte of
    // them, which is why picking a book here used to do nothing useful. They
    // go up as bytes and the server extracts the text (macOS PDFKit / unzip).
    if (/\.(epub|pdf)$/i.test(file.name)) {
      // STAGED, NOT FIRED. Picking a file used to start the upload that
      // instant — while "Add to vault" ran a completely different path.
      // His stated mental model is the honest design: attach the file
      // and/or fill the fields, then ONE button does the work.
      this.setState({ ingestFile: file, ingestError: null });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => this.setState({ ingestText: String(reader.result || '') });
    reader.readAsText(file);
  }
  submitIngest() {
    const text = this.state.ingestText.trim();
    const sourceUrl = this.state.ingestSourceUrl.trim();
    const title = this.state.ingestBookTitle.trim();
    const author = this.state.ingestBookAuthor.trim();
    // A STAGED BOOK FILE is the deepest path — his own copy, read in full,
    // pages carrying provenance: read. One button, like everything else.
    const file = this.state.ingestFile;
    if (file) {
      const conn = getConnection();
      if (!conn) { this.toastMsg('Connect a backend first'); return; }
      // PDFs almost never carry usable title/author metadata (his Atomic
      // Habits copy has neither) and the server rightly refuses to file a
      // book it cannot name — say so HERE, before megabytes travel to an
      // error. EPUBs carry their own; the server falls back to it.
      // No title or author typed: the server names it from the file's own
      // metadata, its title page, then its filename (lib/bookName.js), and
      // says when it guessed (his report, 3 Oct: "It should be capable of
      // just obtaining that from the front page itself").
      this.setState({ ingestModalOpen: false, ingestStatus: 'reading', ingestError: null, ingestPreview: null });
      api.uploadBookFile(conn, file, { title, author }).then(({ jobId, title: t, author: a, chars, guessed }) => {
        this.setState({ ingestJobId: jobId, ingestFile: null });
        this.toastMsg(`Reading “${t}” by ${a} — ${Math.round(chars / 1000)}k characters${guessed ? ' · named from the file; fix it in the review if it is wrong' : ''}`);
        this.pollIngest(jobId);
      }).catch((err) => {
        // 'error', NEVER null: null once rendered the review sheet blank
        // with the reason thrown away — three failures with no words.
        this.setState({ ingestStatus: 'error', ingestError: err.message });
      });
      return;
    }
    // A PERSON to research — checked before the book path, since a name in
    // the person field is unambiguous about what he wants.
    const person = this.state.ingestPerson.trim();
    if (person && !text) {
      this.gateModelChoice('scout', (model) => {
        const conn = getConnection();
        if (!conn) return;
        this.setState({ ingestModalOpen: false, ingestStatus: 'researching', ingestError: null, ingestPreview: null });
        api.researchPerson(conn, person, this.state.ingestText.trim(), model).then(({ jobId, subject }) => {
          this.toastMsg(`Researching ${subject?.label || person} — this takes a few minutes`);
          this.pollIngest(jobId);
        }).catch((e) => this.setState({ ingestStatus: 'error', ingestError: e.message }));
      });
      return;
    }
    // A book with no pasted text is a Librarian research run — model-gated
    // like research and watch (deep research is a cost decision, his call).
    if (title && author && !text && !sourceUrl) {
      this.gateModelChoice('book', (model) => this.beginIngestJob(null, null, { title, author, model }));
      return;
    }
    if (!text && !sourceUrl) return;
    // title+author WITH text = his own copy/notes of the book — no research
    // run (nothing to gate), and the weave marks the pages provenance: read
    this.beginIngestJob(text, sourceUrl, title && author ? { title, author } : undefined);
  }
  // THE BROWSER SIGN-IN. Opens a real Chrome window on his Mac so HIS hands
  // type the credentials — Nova never sees or enters one. After this, Scout
  // reads Instagram/TikTok/X/LinkedIn as him instead of being refused.
  openBrowserSignIn() {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({ browserSignInBusy: true });
    api.browserSignIn(conn).then((r) => {
      this.setState({ browserSignInBusy: false });
      this.toastMsg(r?.text || 'A browser window is open on your Mac — sign in there, then close it');
    }).catch((e) => {
      this.setState({ browserSignInBusy: false });
      this.toastMsg(`Couldn't open the browser: ${e.message}`);
    });
  }
  // Open a staged job HE chose to look at. Goes through the poll, which
  // fetches the changes and sets ingestPreview BEFORE the sheet is asked to
  // render 'ready' — the ordering whose absence turned his phone black.
  // "#/inbox?open=<recordId>" — where a notification tap lands. The record
  // opens EXPANDED, because the point of the tap is to see what Nova wrote
  // without him hunting for it. The query is stripped afterwards so a reload
  // or a back-tap does not re-open it forever.
  consumeDeepLink() {
    const { open, id, portal } = hashParams();
    // "#/mission?portal=<stepId>" — a step on his Mac (lib/macSteps.js): the
    // alert's Open lands on Home with the portal over it. The query is
    // stripped so a reload does not reopen it.
    if (portal && /^ms_[0-9a-f]{6,24}$/.test(portal)) {
      if (typeof window !== 'undefined') window.history.replaceState(window.history.state, '', window.location.hash.split('?')[0] || '#/mission');
      this.openPortal({ stepId: portal });
      return;
    }
    // "#/line": a tap on The Line widget (novaos://open/line). It is not a
    // screen: it lands on Home with today's line open on its page, the same
    // sheet "Open the page" raises. The widget's own route names the line, so
    // the phone and the home screen can never disagree about which one it is.
    if (typeof window !== 'undefined' && /^#\/?line(\?|$)/.test(window.location.hash)) {
      window.history.replaceState(window.history.state, '', '#/mission');
      const conn = getConnection();
      if (!conn || this.state.demoMode) return;
      api.widgetLine(conn)
        .then((w) => { const lineId = w?.line?.id || w?.previous?.id; if (!lineId) throw new Error('no line today'); return api.reviewItem(conn, lineId); })
        .then(({ item }) => {
          this.ensureReviewSummary(item.id);
          this.setState({ reviewDrawnExtra: item, reviewOpenId: item.id, reviewJust: null, reviewGradesOpen: false }, () => this.openReviewSheet());
        })
        .catch((e) => this.toastMsg('Could not open the line: ' + e.message));
      return;
    }
    // "#/briefing?id=<recordId>" — the notification's tap lands on the
    // briefing itself, loading it if this is a cold start
    if (screenFromHash() === 'briefing') {
      // A bare "#/briefing" — a reload, or a cold open — reopens the LAST
      // briefing rather than sitting on "Opening…" forever (the live run: the
      // hash change consumed the deep link and stripped its id, and the
      // reload that followed booted with no id and no document).
      let last = null;
      try { last = localStorage.getItem('novaos.briefing.last'); } catch { /* fine */ }
      const target = id || (!this.state.briefing ? last : null);
      if (target) this.openBriefing(target);
      if (id && typeof window !== 'undefined') window.history.replaceState(null, '', '#/briefing');
      return;
    }
    if (!open) return;
    this.setState((st) => ({ inboxExpanded: { ...(st.inboxExpanded || {}), [open]: true } }));
    if (typeof window !== 'undefined') {
      const clean = window.location.hash.split('?')[0];
      window.history.replaceState(null, '', clean || '#/inbox');
    }
  }
  // THE BRIEFING BY VOICE (src/briefingVoice.js). Only while a briefing is
  // open — the transport words run here, instantly; "explain that again"
  // pauses, hands the sentence he just heard to Nova as a grounded question,
  // and the answer lands in the conversation. Anything else falls through.
  tryBriefingVoice(q) {
    const doc = this.state.briefing;
    const play = this.state.briefingPlay;
    // The briefing owns its transport words while it is on screen, OR while it
    // was playing within the last ten minutes — leaving for the Voice screen
    // flushes the speech queue and flips playback to paused a moment before
    // "explain that again" arrives, which closed the old `playing` gate.
    const recent = play?.id === doc?.id && play?.current >= 0 && Date.now() - (play?.at || 0) < 10 * 60_000;
    const open = this.state.screen === 'briefing' || recent;
    if (!doc?.beats?.length || !open) return false;
    const cmd = parseBriefingVoice(q);
    if (!cmd) return false;
    const cur = play?.id === doc.id ? (play.current ?? -1) : -1;
    const beats = doc.beats;
    const say = (line) => {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }, { at: Date.now() + 1, who: 'nova', text: line }], orbInput: '' }));
    };
    const sectionStart = (i) => { const sec = beats[Math.max(0, i)]?.section; return beats.findIndex((b) => b.section === sec); };
    if (cmd.kind === 'pause') { this.pauseBriefing(); say('Paused.'); }
    else if (cmd.kind === 'resume') { this.playBriefing(Math.max(0, cur)); say('Carrying on.'); }
    else if (cmd.kind === 'restart') { this.playBriefing(0); say('From the top.'); }
    else if (cmd.kind === 'again') { this.playBriefing(Math.max(0, cur)); say('Again.'); }
    else if (cmd.kind === 'next') {
      const sec = beats[Math.max(0, cur)]?.section ?? -1;
      const next = beats.findIndex((b) => b.section > sec);
      if (next < 0) { this.pauseBriefing(); say("That was the last part."); }
      else { this.playBriefing(next); say(`Skipping to ${doc.briefing.sections[beats[next].section]?.heading || 'the next part'}.`); }
    } else if (cmd.kind === 'back') {
      const start = sectionStart(cur);
      // "back" from the middle of a part goes to its start; from its start, to the previous part
      const target = cur > start ? start : sectionStart(Math.max(0, start - 1));
      this.playBriefing(Math.max(0, target));
      say('Going back.');
    } else if (cmd.kind === 'close') { this.closeBriefing(); say('Closed.'); }
    else if (cmd.kind === 'explain') {
      this.pauseBriefing();
      const b = beats[Math.max(0, cur)];
      const heading = b?.kind === 'summary' ? 'the summary' : (doc.briefing.sections[b?.section]?.heading || '');
      this.setState({ orbInput: '' });
      // ON THE STAGE (round 2, 9 Oct 2026): asked from the Briefing itself,
      // the answer is spoken on the same stage (its captions read the one
      // speech clock); from anywhere else it lands in the conversation
      if (this.state.screen !== 'briefing') this.navigate('voice');
      // The offer to carry on must land AFTER the answer, not now: the queue is
      // empty at this instant, so a finalizer queued here fires immediately
      // and the offer is buried under the reply (the first live run). The
      // ask poll picks this up when the reply is on screen and queued.
      this.briefingAfterAsk = { id: doc.id, from: Math.max(0, cur) };
      this.askNova(explainQuestion({ say: b?.say || '', heading, title: doc.briefing.title, ask: cmd.ask }));
    }
    haptic('commit');
    return true;
  }
  // ---------- THE BRIEFING READER ----------
  // Playback rides the SAME queue as every other spoken thing: one mp3 per
  // beat, strict FIFO, and the beat's visual lands at the instant its audio
  // starts (onPlay) — the honest clock. Beats are enqueued in a window of
  // three rather than all at once, so a 40-beat briefing is not 40 parallel
  // TTS fetches thrashing the sidecar, and pause is instant because little
  // is in flight. A barge-in (talking to Nova) flushes the queue; the
  // generation check turns that into a pause rather than a silent stall.
  openBriefing(id, { silent = false } = {}) {
    const conn = getConnection();
    if (!conn || !id) return;
    try { localStorage.setItem('novaos.briefing.last', id); } catch { /* best-effort */ }
    // A HISTORY ENTRY OF ITS OWN (round 2; audit finding 9): navigate, so
    // Close, Decide later and the edge swipe return to where he came from
    if (!silent) {
      const same = this.state.briefing?.id === id;
      this.navigate('briefing', { briefingLoading: true, briefingError: null, briefing: same ? this.state.briefing : null, briefingMode: 'listen', briefingAsk: null, ...(same ? {} : { briefingSave: null }) });
    }
    api.briefing(conn, id)
      .then((doc) => {
        // a briefing he left half-way opens with RESUME at that beat, not
        // Play-from-the-top — the same courtesy a podcast app extends
        let restored = null;
        try {
          const at = Number(localStorage.getItem(`novaos.briefing.${doc.id}`));
          if (Number.isInteger(at) && at > 0 && doc.beats && at < doc.beats.length - 1) restored = at;
        } catch { /* fine */ }
        this.setState((s) => ({
          briefing: doc, briefingLoading: false,
          briefingPlay: s.briefingPlay?.id === doc.id ? s.briefingPlay : (restored != null ? { id: doc.id, playing: false, current: restored, gen: null } : s.briefingPlay),
        }));
        this.prefetchBriefingMedia(doc);
      })
      .catch((e) => this.setState({ briefingLoading: false, briefingError: e.message }));
  }
  // Every image and clip poster the briefing will show, fetched into memory
  // now — a visual that arrives a second after its sentence is a visual that
  // reads as broken. Served from Nova's own origin, so nothing leaks and it
  // works offline once cached.
  prefetchBriefingMedia(doc) {
    const conn = getConnection();
    if (!conn || !doc?.beats) return;
    const keys = new Set();
    for (const b of doc.beats) {
      const v = b.visual;
      if (v?.kind === 'image' && v.key) keys.add(v.key);
      if (v?.kind === 'clip' && v.posterKey) keys.add(v.posterKey);
    }
    for (const key of keys) {
      if (this.state.briefingMediaUrls[key]) continue;
      api.briefingMediaBlobUrl(conn, key)
        .then((url) => { if (url) this.setState((s) => ({ briefingMediaUrls: { ...s.briefingMediaUrls, [key]: url } })); })
        .catch(() => { /* the typographic glass stands in for this beat */ });
    }
  }
  // CLOSE RETURNS TO WHERE HE CAME FROM (round 2; audit finding 9). The
  // Briefing is a history entry of its own (openBriefing navigates), so
  // closing is going back: past the Read entry too when he closes from it.
  // Opened cold (a notification's deep link, a reload), there is nowhere to
  // go back to inside Nova, so it lands on the Inbox as before. Nothing is
  // written: an undecided briefing waits in the Inbox, which is what Decide
  // later says.
  closeBriefing() {
    this.pauseBriefing();
    this.setState({ briefingAsk: null });
    const st = typeof window === 'undefined' ? null : window.history.state;
    const steps = st?.novaView === 'briefingRead' ? 2 : 1;
    if (typeof window !== 'undefined' && screenFromHash() === 'briefing' && depthOf(st) >= steps) { window.history.go(-steps); return; }
    this.navigate('inbox');
  }
  // READ IS A PAGE OVER THE STAGE (B's page, round 2): its own history
  // entry, so the edge swipe and "Stage" both come back to the stage, and
  // Nova keeps talking from the player at the foot. UI state only.
  openBriefingRead() {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaView !== 'briefingRead') window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'briefingRead' }, '');
    }
    if (this.state.briefingMode !== 'read') this.setState({ briefingMode: 'read' });
  }
  closeBriefingRead() {
    if (typeof window !== 'undefined' && window.history.state?.novaView === 'briefingRead') { window.history.back(); return; }
    if (this.state.briefingMode !== 'listen') this.setState({ briefingMode: 'listen' });
  }
  briefingReadFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const want = screenFromHash() === 'briefing' && st?.novaView === 'briefingRead' ? 'read' : 'listen';
    return (this.state.briefingMode || 'listen') === want ? {} : { briefingMode: want };
  }
  playBriefing(from = 0) {
    const doc = this.state.briefing;
    if (!doc?.beats?.length) return;
    this.stopSpeaking(); // clears anything else Nova was saying, and bumps ttsGen
    const gen = this.ttsGen || 0;
    const beats = doc.beats;
    const WINDOW = 3;
    let queued = from;
    // a part's play button on the Read page keeps him reading: Nova talks
    // from the player at its foot (round 2), so the mode is left as it is
    this.setState({ briefingPlay: { id: doc.id, playing: true, current: from, gen, at: Date.now() }, briefingAsk: null });
    const enqueue = (i) => {
      if (i >= beats.length) return;
      this.speakTtsSentence(beats[i].say, () => {
        // flushed by something else (a barge-in): do not fight it, just stop
        if ((this.ttsGen || 0) !== gen) return;
        this.setState({ briefingPlay: { id: doc.id, playing: true, current: i, gen, at: Date.now() } });
        try { localStorage.setItem(`novaos.briefing.${doc.id}`, String(i)); } catch { /* best-effort */ }
        // keep the window full
        while (queued < Math.min(beats.length, i + 1 + WINDOW)) enqueue(queued++);
        if (i === beats.length - 1) {
          this.queueTtsFinalize(() => {
            if ((this.ttsGen || 0) !== gen) return;
            this.setState((s) => ({ briefingPlay: { ...(s.briefingPlay || {}), playing: false } }));
          });
        }
      });
    };
    while (queued < Math.min(beats.length, from + WINDOW)) enqueue(queued++);
    // a flush from elsewhere is a pause, not a stall: watch the generation
    clearInterval(this.briefingWatch);
    this.briefingWatch = setInterval(() => {
      if ((this.ttsGen || 0) !== gen) {
        clearInterval(this.briefingWatch);
        this.setState((s) => (s.briefingPlay?.playing ? { briefingPlay: { ...s.briefingPlay, playing: false } } : null));
      }
    }, 500);
  }
  pauseBriefing() {
    clearInterval(this.briefingWatch);
    if (this.state.briefingPlay?.playing) {
      this.stopSpeaking();
      this.setState((s) => ({ briefingPlay: { ...(s.briefingPlay || {}), playing: false } }));
    }
  }
  seekBriefing(i) { this.playBriefing(Math.max(0, i)); }
  // Next part from the last part: the end, where the parts become boards
  // (round 2). Stops the voice and parks the clock on the last sentence.
  endBriefing() {
    const doc = this.state.briefing;
    if (!doc?.beats?.length) return;
    this.pauseBriefing();
    this.setState({ briefingPlay: { id: doc.id, playing: false, current: doc.beats.length - 1, gen: null, at: Date.now() }, briefingAsk: null });
  }
  // THE END CARD'S VERBS (round 2, src/briefingFacts.js BRIEFING_VERBS).
  // Save files the record through its route, 'note', which writes one page to
  // Wiki/Inbox; the row itself turns into the receipt with Undo on it, so no
  // toast says "Kept" one screen away from its Undo.
  fileBriefing(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    this.setState({ briefingSave: { id, state: 'saving' } });
    api.inboxApprove(conn, id)
      .then(() => { this.setState({ briefingSave: { id, state: 'saved' } }); this.openBriefing(id, { silent: true }); this.refreshInbox(); })
      .catch((e) => { this.setState({ briefingSave: null }); this.toastMsg(e.message || 'Could not save it'); });
  }
  // Undo, on the same row: the note filer's own undo, which deletes the page
  // only if it is byte for byte what was filed. An edited page is left in
  // place, and the row says so in his words rather than the server's.
  undoFileBriefing(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    this.setState({ briefingSave: { id, state: 'undoing' } });
    api.inboxUndo(conn, id)
      .then(() => { this.setState({ briefingSave: { id, state: 'undone' } }); this.openBriefing(id, { silent: true }); this.refreshInbox(); })
      .catch((e) => {
        const edited = /edited since filing/i.test(e.message || '');
        this.setState({ briefingSave: { id, state: edited ? 'edited' : 'saved' } });
        if (!edited) this.toastMsg(e.message || 'Could not undo it');
      });
  }
  // Discard writes nothing and has no undo (only a Coach card reopens;
  // his call 5), and the line under the button says so before he taps it.
  discardBriefing(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    api.inboxDiscard(conn, id)
      .then(() => { this.toastMsg('Discarded. Nothing was written.'); this.refreshInbox(); this.closeBriefing(); })
      .catch((e) => this.toastMsg(e.message || 'Could not discard it'));
  }
  // ASK, ON THE STAGE (round 2). Mid-briefing it is "explain that again" with
  // a button: the briefing pauses where it is, the stage's microphone opens,
  // and his words reach Nova with the sentence just spoken (askAboutBriefing,
  // from doOrb), then "Shall I carry on?". At the end it is "Ask about it",
  // with the whole briefing in hand. The microphone is the stage's own
  // (Briefing.jsx), so this only pauses and marks the ask.
  askBriefing(scope = 'mid') {
    if (!this.state.briefing?.beats?.length) return;
    this.primeSpeech();
    this.pauseBriefing();
    this.setState({ briefingAsk: { scope: scope === 'end' ? 'end' : 'mid', at: Date.now() } });
  }
  endBriefingAsk() {
    if (this.state.briefingAsk) this.setState({ briefingAsk: null });
  }
  // His words, asked from the Briefing: the briefing travels with them as the
  // ask's context, built here by code (never hoped for from the model), and
  // a mid-briefing ask offers to carry on once the answer has been spoken.
  askAboutBriefing(q) {
    const doc = this.state.briefing;
    const b = doc?.briefing;
    if (!b || !doc.beats?.length) return false;
    const play = this.state.briefingPlay;
    const cur = play?.id === doc.id ? (play.current ?? -1) : -1;
    const atEnd = cur >= doc.beats.length - 1 && !play?.playing;
    const scope = this.state.briefingAsk?.scope || (atEnd || cur < 0 ? 'end' : 'mid');
    let context;
    if (scope === 'mid' && cur >= 0) {
      const beat = doc.beats[cur];
      const heading = beat?.kind === 'summary' ? 'the summary' : (b.sections[beat?.section]?.heading || '');
      context = `[Briefing context: you are reading him your briefing "${b.title}", in the part called "${heading}". The sentence you just said: "${beat?.say || ''}". His words below are about it. Answer from the briefing and its sources, briefly and plainly; he will carry on listening after.]`;
      this.briefingAfterAsk = { id: doc.id, from: Math.max(0, cur) };
    } else {
      const parts = b.sections.map((s, i) => `${i + 1}. ${s.heading}`).join('; ');
      context = `[Briefing context: he has just heard your briefing "${b.title}". In brief: ${b.summary || '(no summary)'} Its parts: ${parts}. His words below are about this briefing. Answer from it and its sources, briefly and plainly.]`;
    }
    this.setState({ orbInput: '' });
    this.askNova(q, context);
    return true;
  }
  // Clear a job that FAILED. Nothing was written to the vault (an errored
  // weave never reaches the apply step), so this is a card he is throwing
  // away, not work — it just has to be possible, which it was not: an
  // "Atomic Habits" job that died on 27 Aug was still on his home screen on
  // 7 Sep, counted as running.
  dismissIngestJob(jobId) {
    const conn = getConnection();
    if (!conn || !jobId) return;
    this.setState((st) => ({ liveIngestJobs: (st.liveIngestJobs || []).filter((j) => j.id !== jobId) }));
    api.discardIngest(conn, jobId)
      .then(() => this.refreshIngestJobs())
      .catch((e) => { this.toastMsg(e.message || "Could not clear that job"); this.refreshIngestJobs(); });
  }
  refreshIngestJobs() {
    const conn = getConnection();
    if (!conn) return;
    api.openIngestJobs(conn)
      .then(({ jobs }) => this.setState({ liveIngestJobs: jobs || [] }))
      .catch(() => { /* offline — the panel simply shows nothing */ });
  }
  // OPENING A FINISHED JOB IS A READ, not a run. This used to set 'staging'
  // ("Preparing a scratch copy of your vault…") and hand off to the poller,
  // whose first look is 3 s out: a ready proposal took 6+ s to appear behind a
  // message that described work nobody was doing (his recording, 12 Oct). Ask
  // once, now; only a job still working goes to the poller.
  openIngestJob(jobId) {
    const conn = getConnection();
    if (!conn || !jobId) return;
    this.stopPoll('ingest');
    this.setState({ ingestStatus: 'opening', ingestJobId: jobId, ingestPreview: null, ingestError: null, ingestProgress: null });
    api.ingestJob(conn, jobId).then((job) => {
      if (this.state.ingestJobId !== jobId) return; // he moved on
      if (job.status === 'ready') {
        try { localStorage.setItem('novaos.ingestJob', jobId); } catch { /* private mode */ }
        this.setState({ ingestStatus: 'ready', ingestPreview: { summary: job.summary, cost: job.cost, changes: job.changes } });
      } else if (job.status === 'error') {
        this.setState({ ingestStatus: 'error', ingestError: job.error || 'The job failed.' });
      } else {
        this.setState({ ingestStatus: job.status, ingestProgress: job.progress || null });
        this.pollIngest(jobId);
      }
    }).catch((e) => {
      if (this.state.ingestJobId !== jobId) return;
      this.setState({ ingestStatus: 'error', ingestError: e.status === 404 ? 'That job is gone from the server (it may have been approved or discarded on another device). Nothing was written.' : `Could not open it: ${e.message}` });
    });
  }
  // ---------- the Forge ----------
  refreshForge() {
    const conn = getConnection();
    if (!conn) return;
    api.forgeJobs(conn).then(({ jobs }) => this.setState({ liveForge: jobs })).catch(() => {});
  }
  startForgeBuild(prompt) {
    const conn = getConnection();
    const p = String(prompt ?? this.state.forgeInput).trim();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    if (!p) { this.toastMsg('Describe what you want built'); return; }
    this.setState({ forgeInput: '', forgeBusy: true });
    api.forgeStart(conn, p).then(() => {
      this.toastMsg('The Forge has it — it will tell you when it\'s built');
      this.setState({ forgeBusy: false });
      this.refreshForge();
    }).catch((e) => {
      this.setState({ forgeBusy: false });
      this.toastMsg(`Couldn't start that build: ${e.message}`);
    });
  }
  stopForgeBuild(id) {
    const conn = getConnection();
    if (!conn) return;
    api.forgeStop(conn, id)
      .then(() => { this.toastMsg('Stopped — receipts kept'); this.refreshForge(); })
      .catch((e) => this.toastMsg(`Couldn't stop it: ${e.message}`));
  }
  // THE SCOUT — "research this person / this account". Rides the same ingest
  // rail as a book: research, stage, diff, his yes. The review sheet and undo
  // are the ones he already knows.
  researchPerson(subject, notes = '') {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    const who = String(subject || '').trim();
    if (!who) { this.toastMsg('Give me a name, a handle, or a link'); return; }
    this.setState({ ingestModalOpen: false, ingestJobId: null, ingestStatus: 'researching', ingestPreview: null, ingestError: null });
    api.researchPerson(conn, who, notes).then(({ jobId, subject: s }) => {
      this.toastMsg(`Researching ${s?.label || who} — this takes a few minutes`);
      this.pollIngest(jobId);
    }).catch((e) => this.setState({ ingestStatus: 'error', ingestError: e.message }));
  }
  // Watch & analyse: a video link straight into the deep vault weave — the
  // same job Add-to-vault runs, minus the modal.
  startVideoDeepIngest(url) {
    this.beginIngestJob('', url);
  }
  beginIngestJob(text, sourceUrl, book) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ ingestModalOpen: false, ingestJobId: null, ingestStatus: book ? 'researching' : 'staging', ingestPreview: null, ingestError: null });
    // A HUNG START MUST NOT LOOK LIKE A LONG RUN. The status was set before
    // this request, so if it never settled (a dropped Tailscale route, a
    // route that hung) the spinner ran forever with no job behind it and no
    // way to cancel. Half an hour of "researching" with nothing on the
    // server is what that looked like.
    const startGuard = setTimeout(() => {
      if (!this.state.ingestJobId) {
        this.setState({ ingestStatus: 'error', ingestError: 'Nova never got the job started — check the backend connection and try again. Nothing was written.' });
      }
    }, 45_000);
    api.startIngest(conn, text || undefined, sourceUrl || undefined, book || undefined)
      .then(({ jobId }) => { clearTimeout(startGuard); this.pollIngest(jobId); })
      .catch((e) => { clearTimeout(startGuard); this.setState({ ingestStatus: 'error', ingestError: e.message }); });
  }
  // One poller for every ingest, however it started — pasted text, a link, or
  // a book file he uploaded. A second copy would be a second thing to fix.
  pollIngest(jobId) {
    const conn = getConnection();
    if (!conn) return;
    // REMEMBERED ACROSS RELOADS. The job id lived only in memory, so closing
    // the sheet or reloading the app orphaned a RUNNING analysis from his
    // view forever — a book that was working looked exactly like one that
    // had failed, which is why a 40-minute read read as another failure.
    try { localStorage.setItem('novaos.ingestJob', jobId); } catch { /* private mode */ }
    this.setState({ ingestJobId: jobId });
    this.startPoll('ingest', () => api.ingestJob(conn, jobId), {
      intervalMs: 3000,
      timeoutMs: 30 * 60_000, // a 4h video's digest + weave legitimately runs past 15m
      onReady: (job) => this.setState({ ingestStatus: 'ready', ingestPreview: { summary: job.summary, cost: job.cost, changes: job.changes } }),
      onError: (msg) => this.setState({ ingestStatus: 'error', ingestError: msg }),
      onProgress: (job) => this.setState({ ingestStatus: job.status, ingestProgress: job.progress || null }),
    });
  }
  // CLOSING IS NOT DISCARDING. A ready review used to discard on close, so a
  // stray tap on the dim backdrop threw away a finished proposal (15 pages,
  // $1.40) with no undo. Now it only closes: the job stays on the server and
  // comes back as a "Ready for review" row in the tray. Discard is its own
  // button, inside the sheet.
  closeIngestReview() {
    const wasReady = this.state.ingestStatus === 'ready';
    this.stopPoll('ingest');
    try { localStorage.removeItem('novaos.ingestJob'); } catch { /* private mode */ }
    this.setState({ ingestStatus: 'idle', ingestJobId: null, ingestPreview: null, ingestError: null });
    if (wasReady) this.refreshIngestJobs();
  }
  approveIngest() {
    const conn = getConnection();
    const jobId = this.state.ingestJobId;
    if (!conn || !jobId) return;
    this.setState({ ingestStatus: 'applying' });
    api.approveIngest(conn, jobId).then(() => {
      try { localStorage.removeItem('novaos.ingestJob'); } catch { /* private mode */ }
    this.setState({ ingestStatus: 'idle', ingestJobId: null, ingestPreview: null });
      this.toastMsg('Written to your vault ✓');
      this.refreshLiveData();
    }).catch((e) => {
      this.setState({ ingestStatus: 'ready' });
      this.toastMsg('Approve failed: ' + e.message);
    });
  }
  discardIngest() {
    const conn = getConnection();
    const jobId = this.state.ingestJobId;
    try { localStorage.removeItem('novaos.ingestJob'); } catch { /* private mode */ }
    this.setState({ ingestStatus: 'idle', ingestJobId: null, ingestPreview: null, ingestError: null });
    if (conn && jobId) api.discardIngest(conn, jobId).catch(() => {});
    // the proposal leaving the screen is the receipt — no toast
  }

  // the day plan's completion loop (and the daily review's adjustments —
  // same route, dispatched by kind) — a mark is a receipt, so it is never
  // optimistic: the row changes when the server's record comes back
  // `was` and `label` come from the row: the receipt's Undo puts back
  // exactly the mark that was there (the route sets, it does not toggle)
  setPlanOutcome(id, index, outcome, { was = null, label = '', receipt = true } = {}) {
    const conn = getConnection();
    if (!conn) return;
    api.planPriorityOutcome(conn, id, index, outcome)
      .then(() => {
        this.refreshInbox();
        if (!receipt) return;
        const what = label || `priority ${index + 1}`;
        tickReceipt({ key: `plan:${id}:${index}`, label: what, done: !!outcome, title: outcome === 'done' ? `Done: ${what}` : outcome ? `Not today: ${what}` : `Cleared: ${what}`,
          undo: () => this.setPlanOutcome(id, index, was, { receipt: false }) });
      })
      .catch((e) => this.toastMsg('Could not mark it: ' + e.message));
  }
  // ---------- nova inbox (capture → classify → file) ----------
  // The sync carries open records + 14 days of history (his yes, 14 Oct
  // 2026: the full 426 were half the sync). Once he has asked for the older
  // ones, a sync keeps them rather than snapping the list back.
  inboxFromSync(r) {
    const prev = this.state.liveInbox;
    if (!r?.olderCount || !this.state.inboxShowAll || !prev?.items) return r;
    const have = new Set((r.items || []).map((x) => x.id));
    const older = prev.items.filter((x) => !have.has(x.id));
    const items = [...(r.items || []), ...older].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return { ...r, items, olderCount: 0 };
  }
  loadOlderInbox() {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ inboxOlderBusy: true });
    api.inbox(conn)
      .then((data) => this.setState({ liveInbox: data, inboxShowAll: true, inboxOlderBusy: false }))
      .catch((e) => { this.setState({ inboxOlderBusy: false }); this.toastMsg('Could not load older history: ' + e.message); });
  }
  // ---- PROJECTS (phase 1, 29 Oct 2026; design/PROJECTS-PLAN.md §4) --------
  // The list rides the snapshot ('projects' slice); a project's page is read
  // when it opens. Every write is a server call whose answer is re-read, so the
  // screen never shows a state the kernel did not reach.
  openProject(id) {
    this.setState({ projectOpen: id, projectDetail: null, projectDetailError: null });
    if (this.state.screen !== 'projects') this.navigate('projects', { projectOpen: id });
    try { window.history.replaceState({ ...(window.history.state || {}) }, '', `#/projects/${encodeURIComponent(id)}`); } catch { /* no window */ }
    this.loadProject(id);
  }
  closeProject() {
    this.setState({ projectOpen: null, projectDetail: null });
    try { window.history.replaceState({ ...(window.history.state || {}) }, '', '#/projects'); } catch { /* no window */ }
  }
  loadProject(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    api.project(conn, id)
      .then((d) => { if (this.state.projectOpen === id) this.setState({ projectDetail: d, projectDetailError: null }); })
      .catch((e) => { if (this.state.projectOpen === id) this.setState({ projectDetailError: e.message || 'Could not read the project' }); });
    api.projectThread(conn, id)
      .then((r) => this.setState((s) => ({ projectThreads: { ...s.projectThreads, [id]: (r.turns || []).map((t) => ({ who: t.who === 'you' ? 'you' : 'nova', text: t.text, at: t.at })) } })))
      .catch(() => {});
  }
  // THE PROJECT'S THREAD (Projects T7): one Nova, on the ordinary /ask path,
  // with projectId so the server appends the project's own context (code-read:
  // the brief, phases, log tail and its reads pages). The answer streams into
  // the page; both lines go to the conversation record carrying projectId.
  // TALKING is the Voice conversation's (his call, 1 Nov 2026): this typed
  // box answers in text on the page; Tell me and Talk about this open Voice.
  sendProjectAsk(opts = {}) {
    const conn = getConnection();
    const id = opts.projectId || this.state.projectOpen;
    const text = String(opts.text ?? this.state.projectAskText ?? '').trim();
    if (!conn || !id || !text || this.state.projectAskBusy) return;
    const at = new Date().toISOString();
    const push = (turn) => this.setState((s) => ({ projectThreads: { ...s.projectThreads, [id]: [...(s.projectThreads[id] || []), turn] } }));
    const settle = (patch) => this.setState((s) => {
      const list = [...(s.projectThreads[id] || [])];
      const last = list.length - 1;
      if (last >= 0 && list[last].streaming) list[last] = { ...list[last], ...patch };
      else list.push({ who: 'nova', at: new Date().toISOString(), ...patch });
      return { projectThreads: { ...s.projectThreads, [id]: list } };
    });
    push({ who: 'you', text, at });
    this.setState(opts.text != null ? { projectAskBusy: true } : { projectAskText: '', projectAskBusy: true });
    const sid = (this.state.projectSessions || {})[id] || null;
    const done = (reply, sessionId) => {
      settle({ text: reply, streaming: false, typing: false });
      this.setState((s) => ({ projectAskBusy: false, ...(sessionId ? { projectSessions: { ...s.projectSessions, [id]: sessionId } } : {}) }));
      api.saveConversation(conn, [{ who: 'you', text, at, via: 'app', projectId: id }, { who: 'nova', text: reply, at: new Date().toISOString(), via: 'app', projectId: id }]).catch(() => {});
    };
    const fail = (msg) => { settle({ who: 'system', text: msg, streaming: false }); this.setState({ projectAskBusy: false }); };
    api.ask(conn, text, sid, { projectId: id })
      .then((resp) => {
        if (resp.text) { done(resp.text, resp.sessionId || sid); return; }
        if (!resp.jobId) { fail('Nova could not take that one. Try again.'); return; }
        push({ who: 'nova', text: '', at: new Date().toISOString(), streaming: true, typing: true });
        this.startPoll('projectAsk', () => api.claudeCodeJob(conn, resp.jobId), {
          timeoutMs: 120_000, intervalMs: 700,
          onProgress: (job) => { if (job.partial) settle({ text: String(job.partial), streaming: true, typing: true }); },
          onReady: (job) => done(job.result?.text || 'Nothing came back for that.', job.result?.sessionId || job.sessionId || sid),
          onError: (msg) => fail(`That failed: ${msg}`),
        });
      })
      .catch((e) => fail(`That failed: ${e.message}`));
  }
  // "TELL ME" (T8, his call 1 Nov 2026): the Voice conversation, with the
  // project AND this card's document attached, and one seed turn that is his
  // tap, shown as his line. Nova answers the Voice way (spoken, short turns,
  // barge-in). The document rides the first turn as docRef and the turns
  // after as heldDocRef (src/projectVoice.js); detach or New chat drops it.
  tellMeAbout(projectId, recordId) {
    if (!projectId || !recordId) return;
    const r = (this.state.liveInbox?.items || []).find((x) => x.id === recordId);
    const title = String(r?.decision?.title || 'this document').slice(0, 80);
    const name = (this.state.liveProjects || []).find((p) => p.id === projectId)?.name || this.state.voiceProject?.name || 'this project';
    if (this.state.voiceSpeak) this.primeSpeech();   // inside his tap, the one moment iOS allows
    this.voiceDocSent = null;
    this.setState({ voiceProject: { id: projectId, name: String(name).slice(0, 60), doc: { id: recordId, title } }, voiceIntake: null }, () => {
      this.navigate('voice');
      this.askNova(tellMeLine(title));
    });
  }
  // PHASE 2: a question researched FOR the project. The record it returns is
  // the job; it narrates on the wire and lands in the Research feed.
  sendProjectResearch(projectId) {
    const conn = getConnection();
    const q = String(this.state.projectResearchText || '').trim();
    if (!conn || !projectId || !q || this.state.projectResearchBusy) return;
    this.setState({ projectResearchBusy: true, projectResearchError: null });
    api.projectResearch(conn, projectId, q)
      .then(() => { this.setState({ projectResearchText: '', projectResearchBusy: false }); haptic('commit'); this.refreshInbox(); })
      .catch((e) => this.setState({ projectResearchBusy: false, projectResearchError: e.message || 'That did not start' }));
  }
  // PHASE 3, THE QUEUE: a job tonight or now, his press on the queue, calling
  // a job off, and his own answer to one that stopped to ask. Each is a server
  // call whose answer the page re-reads (loadProject).
  queueProjectJob(projectId, { now = false } = {}) {
    const conn = getConnection();
    const input = String(this.state.projectJobText || '').trim();
    const pick = this.state.projectJobKind;
    const kind = pick && pick.id === projectId ? pick.kind : null;
    if (!conn || !projectId || !kind || (kind !== 'test' && !input) || this.state.projectJobBusy) return;
    this.setState({ projectJobBusy: true, projectJobError: null });
    api.projectJob(conn, projectId, { kind, input, now })
      .then((r) => {
        this.setState({ projectJobText: '', projectJobBusy: false, projectQueueNote: { id: projectId, text: now ? (r.started ? 'Started.' : `Queued, not started: ${r.held}.`) : 'Queued for tonight.' } });
        haptic('commit');
        this.loadProject(projectId);
        this.refreshInbox();
      })
      .catch((e) => this.setState({ projectJobBusy: false, projectJobError: e.message || 'That was not queued' }));
  }
  runProjectQueue(projectId) {
    const conn = getConnection();
    if (!conn || !projectId || this.state.projectQueueBusy) return;
    this.setState({ projectQueueBusy: true, projectJobError: null });
    api.projectQueueRun(conn, projectId)
      .then((r) => {
        const held = (r.held || []).find((h) => h.projectId === projectId);
        this.setState({ projectQueueBusy: false, projectQueueNote: { id: projectId, text: r.started?.length ? `Started ${r.started.map((x) => x.kind).join(' and ')}.` : held ? `Nothing started: ${held.why}.` : 'Nothing is ready to start.' } });
        if (r.started?.length) haptic('commit');
        this.loadProject(projectId);
        this.refreshInbox();
      })
      .catch((e) => this.setState({ projectQueueBusy: false, projectJobError: e.message || 'The queue did not run' }));
  }
  retryProjectJob(projectId, jobId) {
    const conn = getConnection();
    if (!conn) return;
    api.projectJobRetry(conn, projectId, jobId)
      .then((r) => { this.setState({ projectQueueNote: { id: projectId, text: r.started ? 'Running again.' : `Back in the queue: ${r.held || 'it starts when there is room'}.` } }); this.loadProject(projectId); this.refreshInbox(); })
      .catch((e) => this.setState({ projectJobError: e.message || 'That job could not run again' }));
  }
  cancelProjectJob(projectId, jobId) {
    const conn = getConnection();
    if (!conn) return;
    api.projectJobCancel(conn, projectId, jobId)
      .then(() => this.loadProject(projectId))
      .catch((e) => this.setState({ projectJobError: e.message || 'That job could not be called off' }));
  }
  answerProjectJob(projectId, jobId) {
    const conn = getConnection();
    const answer = String((this.state.projectJobAnswer || {})[jobId] || '').trim();
    if (!conn || !answer) return;
    api.projectJobAnswer(conn, projectId, jobId, answer)
      .then(() => { this.setState((s) => ({ projectJobAnswer: { ...(s.projectJobAnswer || {}), [jobId]: '' } })); haptic('commit'); this.loadProject(projectId); this.refreshInbox(); })
      .catch((e) => this.setState({ projectJobError: e.message || 'The answer did not reach it' }));
  }
  // a video for the project, through the lens he picked (the project's own by default)
  sendProjectVideo(projectId) {
    const conn = getConnection();
    const url = String(this.state.projectVideoUrl || '').trim();
    if (!conn || !projectId || !url || this.state.projectVideoBusy) return;
    const pick = this.state.projectVideoLens;
    const lens = pick && pick.id === projectId ? pick.lens : undefined;
    this.setState({ projectVideoBusy: true, projectVideoError: null });
    api.projectWatch(conn, projectId, { url, lens })
      .then(() => { this.setState({ projectVideoUrl: '', projectVideoBusy: false }); haptic('commit'); this.refreshInbox(); })
      .catch((e) => this.setState({ projectVideoBusy: false, projectVideoError: e.message || 'That did not start' }));
  }
  // a light tick or cross on one found video (kept on this device until he answers the card)
  toggleProjectCandidate(recordId, url) {
    this.setState((s) => {
      const cur = { ...((s.projectCandidateCross || {})[recordId] || {}) };
      if (cur[url]) delete cur[url]; else cur[url] = true;
      return { projectCandidateCross: { ...(s.projectCandidateCross || {}), [recordId]: cur } };
    });
  }
  // HIS "Watch them": the kept links, one after another, into the project only
  watchProjectCandidates(projectId, recordId, urls) {
    const conn = getConnection();
    if (!conn || !urls?.length) return;
    this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [recordId]: true } }));
    api.projectCandidatesWatch(conn, projectId, recordId, urls)
      .then(() => { haptic('commit'); this.toastMsg(`Watching ${urls.length} for the project, one at a time`); })
      .catch((e) => this.toastMsg(e.message || 'That did not start'))
      .finally(() => { this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [recordId]: false } })); this.refreshInbox(); if (this.state.projectOpen) this.loadProject(this.state.projectOpen); });
  }
  // "Talk about this": the Voice conversation, with the project attached
  talkAboutProject(p) {
    if (!p?.id) return;
    this.attachVoiceProject({ id: p.id, name: p.name || 'this project' });
    this.navigate('voice');
  }
  attachVoiceProject(p) {
    this.setState({ voiceProject: p ? { id: p.id, name: String(p.name || '').slice(0, 60) } : null });
  }
  refreshProjects() {
    const conn = getConnection();
    if (!conn) return;
    api.projects(conn).then((r) => this.setState({ liveProjects: r.projects || [] })).catch(() => {});
  }
  projectWrite(call, done) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect to your Mac first'); return; }
    call(conn)
      .then((r) => { if (done) this.toastMsg(done); this.refreshProjects(); this.refreshInbox(); if (this.state.projectOpen) this.loadProject(this.state.projectOpen); return r; })
      .catch((e) => this.toastMsg(e.message || 'That did not go through'));
  }
  setProjectSetting(id, patch) { this.projectWrite((c) => api.projectSettings(c, id, patch), 'Saved'); }
  proposeProjectStage(id, to) { this.projectWrite((c) => api.projectStage(c, id, to), 'A card is waiting for your yes'); }
  archiveProject(id) { this.projectWrite((c) => api.projectArchive(c, id), 'Archived'); }
  decideProjectCard(recordId, answer) {
    this.projectWrite((c) => (answer === 'approve' ? api.inboxApprove(c, recordId) : api.inboxDiscard(c, recordId)), answer === 'approve' ? 'Done' : 'Discarded');
  }
  openProjectCode(p) {
    const ws = p.linked ? p.workspace : p.workspace;
    if (!ws) return;
    this.navigate('code');
    this.setCodeWorkspace(ws);
  }
  // THE INTAKE: his words to Nova, a turn polled like a code job. The brief
  // lands in the Inbox as a card; nothing exists until he approves it.
  sendProjectIntake() {
    const conn = getConnection();
    const text = String(this.state.projectIntakeText || '').trim();
    if (!conn || !text || this.state.projectIntakeBusy) return;
    const turns = [...(this.state.projectIntakeTurns || []), { who: 'him', text }];
    this.setState({ projectIntakeBusy: true, projectIntakeText: '', projectIntakeTurns: turns, projectIntakeError: null });
    api.projectIntake(conn, text, this.state.projectIntakeSession)
      .then(({ jobId, sessionId }) => {
        this.setState({ projectIntakeSession: sessionId });
        this.startPoll('project-intake', () => api.projectIntakeJob(conn, jobId), {
          // the server reads his links first (lib/linkRead.js): say so while it does
          onProgress: (job) => { if ((job.stage || null) !== (this.state.projectIntakeStage || null)) this.setState({ projectIntakeStage: job.stage || null }); },
          onReady: (job) => {
            const r = job.result || {};
            this.setState({
              projectIntakeBusy: false,
              projectIntakeStage: null,
              projectIntakeTurns: [...(this.state.projectIntakeTurns || []), { who: 'nova', text: r.text || '' }],
              projectIntakeFiled: r.stage === 'filed' ? { recordId: r.recordId, name: r.brief?.name || 'the project' } : null,
            });
            if (r.recordId) this.refreshInbox();
          },
          onError: (msg) => this.setState({ projectIntakeBusy: false, projectIntakeStage: null, projectIntakeError: typeof msg === 'string' ? msg : 'Nova could not answer' }),
        });
      })
      .catch((e) => this.setState({ projectIntakeBusy: false, projectIntakeError: e.message || 'Could not reach Nova', projectIntakeText: text }));
  }

  refreshInbox() {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    // approvals can file to-dos — keep the To-Do tab in step with the queue
    api.todos(conn).then((data) => this.setState({ liveTodos: data })).catch(() => {});
    return api.inbox(conn, { recent: 14 }).then((raw) => {
      const data = this.inboxFromSync(raw);
      this.setState({ liveInbox: data });
      this.updateAppBadge(data);
      this.attachRunningPlan(data);
      this.narrateJobs(data);
      this.landCaptureRecipes(data);
      this.dropCaptureReceipts(data);
    }).catch(() => {});
  }
  // THE SERVER MAY HAVE BEEN THE ONE THAT STARTED IT — a plan approved from
  // the Inbox, from another device, or resumed after a restart. Once per boot,
  // the first inbox that arrives re-attaches the run watch to whichever plan
  // is actually in flight, so the report still comes back to the chat.
  attachRunningPlan(inbox) {
    if (this.planRunBooted || this.state.demoMode) return;
    this.planRunBooted = true;
    const live = (inbox?.items || []).find((r) => r.kind === 'plan' && r.status === 'classifying' && Array.isArray(r.plan?.steps) && r.plan.steps.length);
    if (live) this.watchPlanRun(live.id);
  }
  // THE WORKING GLASS (25 Sep 2026, from the "make me five ads" reel he
  // sent): a job Nova is running narrates its own stages — one spoken line
  // and one panel per stage, the way Jarvis reports "YETI's winners" then
  // "brand DNA, locked in" then "all five are ready". The stages are derived
  // by code from the record's REAL progress fields (src/jobBeats.js), never
  // written by a model, and each is said exactly once as the record advances
  // on the live wire. The first inbox after boot is seeded silently: a job
  // that finished while the app was closed is not re-narrated as news.
  narrateJobs(inbox) {
    if (this.state.demoMode) return;
    // a project's research and its watches narrate too (src/jobBeats.js projectResearchStages)
    const items = (inbox?.items || []).filter((r) => (r.kind === 'research' && !r.parentPlanId) || (r.projectId && (r.kind === 'project-research' || r.kind === 'video' || r.kind === 'project-job')));
    const seen = (this.jobSeen = this.jobSeen || new Map());
    const booting = !this.jobsBooted;
    this.jobsBooted = true;
    for (const r of items) {
      if (!seen.has(r.id) && jobSettled(r)) { seen.set(r.id, null); continue; } // settled before we ever saw it
      const { fresh, seen: next } = newStages(r, seen.get(r.id) || undefined);
      seen.set(r.id, next);
      if (booting || !fresh.length) continue;
      const speak = !!this.state.voiceSpeak && this.ttsUsable?.();
      const onVoice = this.state.screen === 'voice';
      fresh.forEach((stage) => {
        const put = () => this.putCard(stage.card, { focus: false, replaceSame: true });
        // voice leads, glass follows — the panel rises as its line begins;
        // reading rather than listening, it rises now
        if (speak) this.speakTtsSentence(stage.say, put); else put();
        // the island carries the line on every other screen (the stage card
        // is drawn on the Voice screen and in the presence surface only)
        if (!onVoice) notify(stage.say);
      });
      // the outcome joins the conversation like the browser hand's does;
      // the stages in between live on the glass, not in the log
      const last = fresh[fresh.length - 1];
      if (last.key === 'ready' || last.key === 'error') {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: last.say }] }));
      }
    }
  }
  // pending approvals on the app icon (Badging API — installed PWAs)
  updateAppBadge(inbox) {
    try {
      const count = (inbox?.items || []).filter((r) => r.status === 'pending').length;
      if (!('setAppBadge' in navigator)) return;
      if (count > 0) navigator.setAppBadge(count).catch(() => {});
      else navigator.clearAppBadge().catch(() => {});
    } catch { /* unsupported */ }
  }
  // Recall — vault search behind the palette, debounced so typing stays
  // smooth. The palette input owns its text locally (P8: a keystroke must
  // not rebuild the whole app), so the staleness guard is an instance
  // field, not state — late results for an abandoned query stay out.
  queueRecall(query) {
    clearTimeout(this.recallT);
    const q = (query || '').trim();
    this.recallFor = q;
    const conn = getConnection();
    if (!conn || q.length < 3) {
      if (this.state.recallResults.length) this.setState({ recallResults: [] });
      return;
    }
    this.recallT = setTimeout(() => {
      api.recall(conn, q).then(({ results }) => {
        if (this.recallFor === q) this.setState({ recallResults: results });
      }).catch(() => {});
    }, 250);
  }
  advanceIdeaStatus(id, current) {
    const conn = getConnection();
    if (!conn) return;
    const STATUSES = ['seed', 'outlining', 'scripting', 'shipped'];
    const next = STATUSES[(STATUSES.indexOf(current) + 1) % STATUSES.length];
    api.studioSetStatus(conn, id, next).then(() => {
      this.toastMsg(`Idea moved to ${next.toUpperCase()}`);
      this.refreshNoteDetail(id);
    }).catch((e) => this.toastMsg(e.message));
  }
  refreshNoteDetail(id) {
    const conn = getConnection();
    if (!conn) return;
    api.noteDetail(conn, id).then((detail) => {
      this.setState((s) => ({ liveNoteDetails: { ...s.liveNoteDetails, [id]: detail } }));
    }).catch(() => {});
  }
  draftIdeaOutline(id) {
    const conn = getConnection();
    if (!conn || this.state.studioOutlineBusy) return;
    this.setState({ studioOutlineBusy: true });
    api.studioOutline(conn, id).then(() => {
      this.setState({ studioOutlineBusy: false });
      this.toastMsg('Studio is drafting — the outline lands in the Inbox for review');
      this.refreshInbox();
    }).catch((e) => {
      this.setState({ studioOutlineBusy: false });
      this.toastMsg('Outline failed to start: ' + e.message);
    });
  }
  answerFollowupDone(label, time, key) {
    const conn = getConnection();
    if (!conn) return;
    // dismissed on the RECEIPT, not the tap — a failed POST used to lose the question
    api.followupDone(conn, label, time).then(() => {
      this.dismissInboxProposal(key);
      this.toastMsg(`Logged ✓ ${label} — journaled (undoable in history)`);
      this.refreshInbox();
    }).catch((e) => this.toastMsg('Could not log it: ' + e.message));
  }
  moveFollowupToTodo(label, key) {
    const conn = getConnection();
    if (!conn) return;
    api.todoAdd(conn, label).then((data) => {
      this.dismissInboxProposal(key);
      this.setState({ liveTodos: data });
      this.toastMsg(`"${label}" moved to the To-Do list`);
    }).catch((e) => this.toastMsg(e.message));
  }
  startResearch(question) {
    const conn = getConnection();
    const q = (question || '').trim();
    if (!conn || !q) return;
    this.gateModelChoice('research', (model) => {
      api.research(conn, q, model).then(() => {
        this.toastMsg('Researcher dispatched — the brief lands in the Inbox for review');
        this.refreshInbox();
      }).catch((e) => this.toastMsg('Research failed to start: ' + e.message));
    });
  }
  // OPEN THIS ONE. A confirmation that cannot be opened is a receipt he has to
  // take on trust — his ask, 15 Sep. From the Inbox strip it expands in place;
  // from Home it lands on the Inbox with that record already open and scrolled
  // to, which is the same thing the #/inbox?open= deep link has always done.
  openCapture(id) {
    if (!id) return;
    this.setState((st) => ({ inboxExpanded: { ...(st.inboxExpanded || {}), [id]: true } }));
    // the summary Inbox splits Waiting from Filed: open the half it lives in
    if (this.state.novaStyle === 'summary') {
      const rec = (this.state.liveInbox?.items || []).find((r) => r.id === id);
      this.setState({ inboxSumTab: rec?.status === 'pending' ? 'waiting' : 'filed' });
    }
    if (this.state.screen !== 'inbox') this.navigate('inbox');
    // after the screen has painted; a record can be far down the history
    clearTimeout(this.openCaptureTimer);
    this.openCaptureTimer = setTimeout(() => {
      try {
        const el = document.querySelector(`[data-record="${id}"]`);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch { /* the expand already happened; scrolling is the nicety */ }
    }, 260);
  }
  toggleInboxExpand(id) {
    // The inbox card expands IN PLACE rather than opening a detail screen, so
    // there is no pair to morph — but it was the one expansion in the app that
    // JUMPED: the card doubled in height and every row below it snapped down.
    // A view transition makes the growth readable, which is the whole point the
    // reel was making about not losing your place. `withTransition` already
    // opts out under prefers-reduced-motion and degrades where unsupported.
    this.withTransition(() => this.setState((s) => ({
      inboxExpanded: { ...s.inboxExpanded, [id]: !(s.inboxExpanded || {})[id] },
    })));
  }
  // ---------- the summary Inbox (27 Sep 2026, design/mockups/60) ----------
  // LOOK DEEPER. The card's own question goes to the Researcher through the
  // same model gate every research ask passes (gateModelChoice), and the
  // research record carries this card's id (parentId, server/lib/
  // inboxDeeper.js), so its report grows on the card. The watch is the Voice
  // research message's (watchVoiceResearch): one record, every 5s, slow after
  // 8 minutes. Nothing here files anything; the decision is still his.
  startInboxDeeper(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    this.gateModelChoice('research', (model) => {
      this.setState((s) => ({
        inboxDeeperBusy: { ...(s.inboxDeeperBusy || {}), [id]: true },
        inboxDeeperStopped: omitKey(s.inboxDeeperStopped, id),
      }));
      api.inboxDeeper(conn, id, model).then(({ record }) => {
        this.setState((s) => ({ inboxDeeperBusy: omitKey(s.inboxDeeperBusy, id), liveInbox: upsertInboxRecord(s.liveInbox, record) }));
        this.watchInboxDeeper(conn, id, record.id);
      }).catch((e) => {
        this.setState((s) => ({ inboxDeeperBusy: omitKey(s.inboxDeeperBusy, id) }));
        this.toastFail('Could not look deeper: ' + e.message);
      });
    });
  }
  watchInboxDeeper(conn, parentId, recordId) {
    const land = (record) => { if (record) this.setState((s) => ({ liveInbox: upsertInboxRecord(s.liveInbox, record) })); };
    this.startPoll(`inboxDeeper:${parentId}`, () => api.inboxItem(conn, recordId), {
      intervalMs: 5000, timeoutMs: 8 * 60_000,
      onProgress: (job) => land(job.record),
      onReady: ({ record }) => land(record),
      // the record says what went wrong; the list brings it in
      onError: () => this.refreshInbox(),
    });
  }
  // STOP WATCHING. A Researcher run cannot be called back once it is sent
  // (researcher.js keeps no handle on its children, and there is no stop
  // route), so this stops the watch and says so on the card. If the run
  // finishes anyway, its report still lands on the card: it is his record.
  stopInboxDeeper(parentId) {
    this.stopPoll(`inboxDeeper:${parentId}`);
    this.setState((s) => ({ inboxDeeperStopped: { ...(s.inboxDeeperStopped || {}), [parentId]: Date.now() } }));
  }
  // A popstate that lands a sheet's close, then whatever was waiting on it.
  // App's own popstate listener was added first, so the state has settled.
  afterPop(then) {
    if (typeof then !== 'function' || typeof window === 'undefined') return;
    let done = false;
    const run = () => { if (done) return; done = true; window.removeEventListener('popstate', run); setTimeout(then, 0); };
    window.addEventListener('popstate', run);
    setTimeout(run, 700);
  }
  // THE REPORT SHEET is its own history entry, for the Edit sheet's reason
  // (openPinnedEdit): the back swipe closes the sheet, not the tab under it.
  openDeeperReport(parentId) {
    if (!parentId) return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'deeper') window.history.replaceState({ ...st, parentId }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'deeper', parentId }, '');
    }
    this.setState({ inboxDeeperReport: parentId });
  }
  closeDeeperReport(then) {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'deeper') { this.afterPop(then); window.history.back(); return; }
    this.setState({ inboxDeeperReport: null }, typeof then === 'function' ? then : undefined);
  }
  deeperReportFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'deeper';
    if (!onEntry && this.state.inboxDeeperReport) return { inboxDeeperReport: null };
    if (onEntry && !this.state.inboxDeeperReport && st.parentId) return { inboxDeeperReport: st.parentId };
    return {};
  }
  // CAPTURE, from the Nova button's hold under `summary` (mockup 60 #5): the
  // composer rises over whatever is on screen. Its own history entry too.
  openCaptureSheet() {
    if (this.state.captureSheetOpen) return;
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay !== 'capture') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'capture' }, '');
    }
    this.setState({ captureSheetOpen: true });
  }
  closeCaptureSheet(then) {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'capture') { this.afterPop(then); window.history.back(); return; }
    this.setState({ captureSheetOpen: false }, typeof then === 'function' ? then : undefined);
  }
  captureSheetFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'capture';
    if (!onEntry && this.state.captureSheetOpen) return { captureSheetOpen: false };
    if (onEntry && !this.state.captureSheetOpen) return { captureSheetOpen: true };
    return {};
  }
  // TALK ABOUT IT, for a card with no conversation of its own: the card
  // opens a real conversation and Nova speaks first, the way "Talk it
  // through" does for a health insight (askAboutInsight). His words, the
  // record and the reply all ride the conversation's existing rails.
  talkAboutInbox(subject) {
    const q = String(subject || '').trim();
    if (!q) return;
    this.navigate('voice');
    this.setState({ liveInput: q }, () => this.sendLiveTalk());
  }
  // THE LINK DROP in the Inbox (17 Oct 2026): a link, then "Send it" (Nova works
  // out what it is: a reel with a recipe in its caption goes into the recipe
  // bank with its Undo, a video gets a quick look, a recipe page is read in) or
  // "Full read" (the deep weave, reviewed as a diff). The same capture rails the
  // share sheet uses; the box is only a quicker door. Empty field: the
  // clipboard is read, so "copy, open Inbox, tap" is the whole gesture.
  setInboxVideoUrl(text) { this.setState({ inboxVideoUrl: text, inboxVideoError: null }); }
  setInboxVideoQuestion(text) { this.setState({ inboxVideoQuestion: text }); }
  toggleInboxVideoAsk() { this.setState((s) => ({ inboxVideoAsk: !s.inboxVideoAsk })); }
  async pasteInboxVideo() {
    try {
      const text = await navigator.clipboard.readText();
      const r = readLink(text);
      this.setState({ inboxVideoUrl: r.ok ? r.url : String(text || '').trim().slice(0, 300), inboxVideoError: r.ok ? null : r.reason });
      return r.ok ? r.url : null;
    } catch {
      this.setState({ inboxVideoError: 'Nova could not read the clipboard. Paste into the field instead.' });
      return null;
    }
  }
  async sendInboxVideo(mode) {
    const conn = getConnection();
    if (!conn) { this.setState({ inboxVideoError: 'Connect a backend in Settings first.' }); return; }
    if (this.state.inboxVideoBusy) return;
    let text = this.state.inboxVideoUrl;
    if (!text.trim()) { const got = await this.pasteInboxVideo(); if (!got) return; text = got; }
    const deep = mode === 'deep';
    const r = deep ? readVideoLink(text) : readLink(text);
    if (!r.ok) { this.setState({ inboxVideoError: r.reason }); return; }
    const note = this.state.inboxVideoQuestion.trim();
    const sent = (kind) => this.setState((s) => ({
      inboxVideoBusy: false, inboxVideoUrl: '', inboxVideoQuestion: '', inboxVideoAsk: false, inboxVideoError: null,
      inboxVideoSent: [{ at: Date.now(), url: r.url, host: r.host, mode: deep ? 'deep' : 'auto', kind: kind || null }, ...s.inboxVideoSent].slice(0, 3),
    }));
    const failed = (e) => this.setState({ inboxVideoBusy: false, inboxVideoError: `Could not start that: ${e.message}` });
    this.setState({ inboxVideoBusy: true, inboxVideoError: null });
    if (deep) {
      // the same job the Deep weave button starts; its progress and review ride the ingest tray
      this.beginIngestJob(null, r.url);
      sent();
      return;
    }
    // his note (if any) rides with the link, so "add to my recipes" in it forces the recipe lane
    api.inboxCapture(conn, note ? `${note}\n${r.url}` : r.url, 'auto-high', 'text')
      .then((res) => { sent(res?.kind); this.refreshInbox(); })
      .catch(failed);
  }
  startVideoWatch(text) {
    const conn = getConnection();
    const t = (text || '').trim();
    if (!conn || !t) return;
    this.gateModelChoice('watch', (model) => {
      api.videoWatch(conn, t, model).then(() => {
        this.toastMsg("Watcher dispatched — the video's read lands in the Inbox for review");
        this.refreshInbox();
      }).catch((e) => this.toastMsg('Watch failed to start: ' + e.message));
    });
  }
  setDailyReviewConfig(patch) {
    const conn = getConnection();
    if (!conn) return;
    api.dailyReviewConfig(conn, patch).then(({ config }) => {
      this.setState((s) => ({ liveDailyReview: { ...(s.liveDailyReview || {}), config } }));
    }).catch((e) => this.toastMsg('Could not update: ' + e.message));
  }
  runDailyReviewNow() {
    const conn = getConnection();
    if (!conn || this.state.reviewBusy) return;
    this.setState({ reviewBusy: true });
    api.dailyReviewRun(conn, true).then((res) => {
      this.setState({ reviewBusy: false });
      if (res.skipped && res.reason === 'off') this.toastMsg('Daily Review is off — turn it on first');
      else { this.toastMsg('Nova is reasoning across your day — the review lands in the Inbox shortly'); this.refreshInbox(); setTimeout(() => { const c = getConnection(); if (c) api.dailyReview(c).then((d) => this.setState({ liveDailyReview: d })).catch(() => {}); }, 1500); }
    }).catch((e) => {
      this.setState({ reviewBusy: false });
      this.toastMsg('Daily Review failed: ' + e.message);
    });
  }
  runMealPrepNow() {
    const conn = getConnection();
    if (!conn || this.state.mealPrepBusy) return;
    this.setState({ mealPrepBusy: true });
    api.mealPrepRun(conn, true).then((res) => {
      this.setState({ mealPrepBusy: false });
      if (res.record) { this.toastMsg('Meal-prep proposal drafted — waiting in the Inbox'); this.refreshInbox(); }
      else this.toastMsg(res.reason === 'rotation empty' ? 'The rotation has no meals set — pick recipes first' : 'This week’s meal-prep proposal already exists');
    }).catch((e) => {
      this.setState({ mealPrepBusy: false });
      this.toastMsg('Meal prep failed: ' + e.message);
    });
  }
  // OPTIMISTIC, like toggleTodoItem below. Adding used to lock the whole
  // list behind a round-trip busy lock, so over Tailscale the typed
  // item hung in the box for 100-600ms and a second add was impossible until
  // the first returned. The row now appears in the same frame; the server's
  // list replaces it, and a rejection (a duplicate, say) reverts with the
  // reason. The category is left for the server to decide — guessing it
  // client-side would be a second copy of guessTodoCategory drifting out of
  // sync with the real one.
  addTodoItem(said) {
    const conn = getConnection();
    // a LocalInput-composed Enter hands the live text straight through —
    // state may be a debounce behind it (see LocalInput.jsx)
    const text = (typeof said === 'string' && said.trim()) || this.state.todoInput.trim();
    if (!conn || !text) return;
    const previous = this.state.liveTodos;
    const tempRaw = `__pending__${Date.now()}__${text}`;
    haptic('tick');
    this.setState((s) => {
      if (!s.liveTodos?.items) return { todoInput: '' };
      this.noteLocalWrite('todos'); // a racing snapshot must not clobber this
      return {
        todoInput: '',
        liveTodos: { ...s.liveTodos, items: [...s.liveTodos.items, { raw: tempRaw, text, checked: false, category: null, pending: true }] },
      };
    });
    const idemKey = newIdempotencyKey('todo');
    withIdempotencyKey(idemKey, () => api.todoAdd(conn, text)).then((data) => {
      this.noteLocalWrite('todos');
      this.setState({ liveTodos: data });
    }).catch((e) => {
      if (isOfflineError(e)) { this.enqueueOutbox('todo', text, { text }, idemKey); return; } // the queued row takes its place (outboxOverlay.js)
      this.setState({ liveTodos: previous, todoInput: text }); // give the words back
      haptic('warn');
      this.toastMsg('Could not add: ' + e.message);
    });
  }
  setTodoItemCategory(rawLine, category) {
    const conn = getConnection();
    if (!conn) return;
    api.todoSetCategory(conn, rawLine, category).then((data) => this.setState({ liveTodos: data, todoEditCategoryKey: null }))
      .catch((e) => { this.toastMsg(e.message); this.setState({ todoEditCategoryKey: null }); });
  }
  // OPTIMISTIC (mirrors toggleSlotConsumed, the house pattern): ticking a
  // to-do used to sit behind a full round trip with the whole list locked by
  // a busy lock — 100-600ms of dead UI per tap over Tailscale, and no
  // second tick until it returned. The tick now lands in the same frame; the
  // server's answer replaces it, and a failure reverts with the reason.
  // THE RECEIPT (9 Oct 2026, his call): every tick leaves a pill with Undo
  // (src/receipt.js), raised once the write has landed. The Undo is the same
  // toggle again on the line as it reads NOW, found by its words, so a line
  // ticked or edited elsewhere since says so instead of flipping a stranger.
  // Demo mode has no server: the tick and its Undo change only what is on
  // screen.
  toggleTodoItem(rawLine, { receipt = true } = {}) {
    const conn = getConnection();
    const previous = this.state.liveTodos;
    const item = previous?.items?.find((t) => t.raw === rawLine);
    if (!item) return;
    const done = !item.checked;
    // named the way its row names it: a bare link reads as where it goes
    // (found by the break-ui pass: the pill showed a URL's tracking query)
    const leave = () => { if (receipt) tickReceipt({ key: `todo:${item.text}`, label: todoLabel(item.text), done, undo: () => this.undoTodoTick(item.text, done) }); };
    haptic('tick');
    this.setState((s) => {
      if (!s.liveTodos?.items) return null;
      this.noteLocalWrite('todos'); // a racing snapshot must not clobber this
      return { liveTodos: { ...s.liveTodos, items: s.liveTodos.items.map((t) => (t.raw === rawLine ? { ...t, checked: !t.checked } : t)) } };
    });
    if (!conn) { leave(); return; }
    api.todoToggle(conn, rawLine).then((data) => {
      this.noteLocalWrite('todos');
      this.setState({ liveTodos: data });
      leave();
    }).catch((e) => {
      // revert to exactly what was on screen before the tap, then say why
      this.setState({ liveTodos: previous });
      this.toastFail('Could not update that to-do: ' + e.message);
    });
  }
  undoTodoTick(text, done) {
    const now = this.state.liveTodos?.items?.find((t) => t.text === text && t.checked === done);
    if (!now) { this.toastMsg('That to-do changed since, so there is nothing to undo'); return; }
    this.toggleTodoItem(now.raw, { receipt: false });
  }
  setInboxInput(value) {
    this.setState({ inboxInput: typeof value === 'string' ? value : value.target.value });
  }
  setInboxMode(mode) {
    // system-wide trust ladder: the server copy is authoritative; localStorage
    // stays as the offline fallback so the mode survives without a connection
    try { localStorage.setItem(INBOX_MODE_KEY, mode); } catch { /* best-effort */ }
    this.setState({ inboxMode: mode });
    const conn = getConnection();
    if (conn) api.setInboxConfigMode(conn, mode).catch(() => this.toastMsg('Mode saved on this device — server unreachable, will differ across devices until it syncs'));
  }
  syncInboxMode() {
    const conn = getConnection();
    if (!conn) return;
    api.getInboxConfig(conn).then(({ mode }) => {
      if (mode && mode !== this.state.inboxMode) {
        this.setState({ inboxMode: mode });
        try { localStorage.setItem(INBOX_MODE_KEY, mode); } catch { /* best-effort */ }
      }
    }).catch(() => {});
  }
  dismissInboxProposal(key) {
    const next = [...this.state.inboxProposalDismissed, key].slice(-20);
    try { localStorage.setItem('novaos.proposalsDismissed', JSON.stringify(next)); } catch { /* best-effort */ }
    this.setState({ inboxProposalDismissed: next });
  }
  // ---------- loops (dispatch · compost · sparring) ----------
  setDispatchConfig(slot, patch) {
    const conn = getConnection();
    if (!conn) return;
    api.dispatchConfig(conn, slot, patch).then(({ config }) => {
      this.setState((s) => ({ liveDispatch: { ...(s.liveDispatch || {}), config } }));
      const name = slot === 'evening' ? 'Debrief' : 'Dispatch';
    }).catch((e) => this.toastMsg('Could not update: ' + e.message));
  }
  runDispatchNow(slot) {
    const conn = getConnection();
    if (!conn || this.state.dispatchBusy) return;
    this.setState({ dispatchBusy: true });
    api.dispatchRun(conn, slot, true).then(({ record }) => {
      this.setState({ dispatchBusy: false });
      this.refreshInbox();
      api.dispatchStatus(conn).then((d) => this.setState({ liveDispatch: d })).catch(() => {});
      const name = slot === 'evening' ? 'Debrief' : 'Dispatch';
      this.toastMsg(record.status === 'filed' ? name + ' filed ✓ — ' + record.destination : name + ' drafted — waiting in the Inbox');
    }).catch((e) => {
      this.setState({ dispatchBusy: false });
      this.toastMsg('Brief failed: ' + e.message);
    });
  }
  runTodoistSyncNow() {
    const conn = getConnection();
    if (!conn || this.state.todoistBusy) return;
    this.setState({ todoistBusy: true });
    api.todoistSync(conn).then(({ result }) => {
      this.setState({ todoistBusy: false });
      api.todoistStatus(conn).then((t) => this.setState({ liveTodoist: t })).catch(() => {});
      if (!result.configured) this.toastMsg('Todoist is not connected yet — add TODOIST_TOKEN in server/.env');
      else if (result.error) this.toastMsg('Todoist sync hit an error: ' + result.error);
      else {
        const bits = [result.pushed && `${result.pushed} pushed`, result.pulled && `${result.pulled} pulled`, result.closedInTodoist && `${result.closedInTodoist} closed`, result.checkedInVault && `${result.checkedInVault} checked off`].filter(Boolean);
        this.toastMsg(bits.length ? `Todoist synced — ${bits.join(', ')}` : 'Todoist synced — already in step');
      }
    }).catch((e) => {
      this.setState({ todoistBusy: false });
      this.toastMsg('Todoist sync failed: ' + e.message);
    });
  }
  refreshMoney(month) {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    return api.money(conn, month).then((data) => this.setState({ liveMoney: data })).catch(() => {});
  }
  setMoneyMonth(month) {
    if (this.state.connectionStatus === 'demo') {
      // demo: the invented September stands in for any earlier month
      const base = demoMoneyState(demoVariant());
      this.setState({ moneyDemo: month && month !== '2026-10' ? { ...demoMoneyState('past'), month } : base });
      return;
    }
    this.refreshMoney(month);
  }
  // THE SUMMARY MONEY PAGE'S LAYERS (10 Oct 2026). A sheet (the menu, add,
  // a budget, a line, the budget app, an import) is one history level, so
  // the back swipe closes it; a pushed page (every line, every recurring
  // charge) is its own view on the same URL, as Fuel's Recipes is.
  openMoneySheet(sheet) {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'moneySheet') window.history.replaceState({ ...st }, '');
      else window.history.pushState({ ...(st || {}), novaDepth: depthOf(st) + 1, novaOverlay: 'moneySheet' }, '');
    }
    this.setState({ moneySheet: sheet });
  }
  closeMoneySheet(then) {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'moneySheet') {
      if (typeof then === 'function') this.afterPop(then);
      window.history.back();
      return;
    }
    this.setState({ moneySheet: null }, typeof then === 'function' ? then : undefined);
  }
  openMoneyPage(page) {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaView !== 'moneyPage') window.history.pushState({ novaDepth: depthOf(st) + 1, novaView: 'moneyPage', moneyPage: page }, '');
    }
    this.setState({ moneyPage: page, moneySearch: '' });
    if (this.mainRef?.current) this.mainRef.current.scrollTop = 0;
  }
  closeMoneyPage() {
    if (typeof window !== 'undefined' && window.history.state?.novaView === 'moneyPage' && window.history.state?.novaOverlay == null) { window.history.back(); return; }
    this.setState({ moneyPage: null });
  }
  moneyFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const out = {};
    if (st?.novaOverlay !== 'moneySheet' && this.state.moneySheet) out.moneySheet = null;
    const page = st?.novaView === 'moneyPage' ? (st.moneyPage || null) : null;
    if ((this.state.moneyPage || null) !== page) out.moneyPage = page;
    return out;
  }
  // DISCUSS: the Nova conversation, opened with the money event quoted (the
  // house door, talkAboutInbox). A sheet in the way closes first.
  moneyDiscuss(subject) {
    // demo has no Mac to send to: the thread takes his words and answers
    // with its demo replies, so the door can still be seen working
    const go = () => (this.state.connectionStatus === 'demo'
      ? (this.navigate('voice'), this.doOrb(subject))
      : this.talkAboutInbox(subject));
    if (this.state.moneySheet) this.closeMoneySheet(go); else go();
  }
  // EVERY MONEY WRITE, ONE PATH (10 Oct 2026; the audit's findings 2, 5, 6).
  // Live: the server writes AND files a record with undoData
  // (server/lib/moneyRails.js); the row changes at once (optimistic), the
  // figures count to the server's values when the month reloads, and ONE
  // pill offers Undo through /api/inbox/:id/undo. Demo: the same change to
  // the invented month in memory, and the same pill. Offline: refused, in
  // words, because nothing could keep it.
  moneyWrite(kind, a, b) {
    const st = this.state;
    if (st.connectionStatus === 'offline') { this.toastMsg('Offline: Money is read only until Nova is back'); return Promise.resolve(false); }
    if (kind === 'budget' && budgetFromInput(b) === undefined) {
      this.toastMsg(`Could not read "${String(b).slice(0, 24)}" as an amount. The budget is unchanged.`);
      return Promise.resolve(false);
    }
    if (st.connectionStatus === 'demo') {
      const before = st.moneyDemo || demoMoneyState(demoVariant());
      const line = (id) => before.lines.find((t) => t.id === id);
      let next = before;
      let title = '';
      if (kind === 'add') { next = demoWrites.add(before, a); title = `Added ${a.merchant}`; }
      else if (kind === 'remove') { next = demoWrites.remove(before, a); title = `Deleted ${line(a)?.merchant || 'the line'}`; }
      else if (kind === 'edit') {
        next = demoWrites.edit(before, a, b || {});
        const moved = b?.rule ? next.lines.filter((t, i) => t.id !== a && t.category !== before.lines[i]?.category).length : 0;
        const after = next.lines.find((t) => t.id === a);
        title = Array.isArray(b?.parts) && after?.parts
          ? `Split ${after.merchant} · ${after.parts.map((p) => `$${Math.abs(p.amount).toFixed(2)} ${catOf(p.category).label}`).join(' · ')}`
          : b?.parts === null ? `Joined ${line(a)?.merchant} into ${catOf(after?.category).label}`
          : b?.category && b.category !== line(a)?.category
          ?`${moved ? 'Moved' : 'Changed'} ${line(a)?.merchant} to ${catOf(b.category).label}${b?.rule ? (moved ? `, with ${moved} past ${moved === 1 ? 'line' : 'lines'} and every future one` : ', and every future line from it') : ''}`
          : `Changed the note on ${line(a)?.merchant}`;
      }
      else if (kind === 'budget') { const v = budgetFromInput(b); next = demoWrites.budget(before, a, v); title = v ? `${catOf(a).label} budget $${v}` : `Cleared the ${catOf(a).label.toLowerCase()} budget`; }
      this.setState({ moneyDemo: next });
      if (kind === 'edit') this.flashMoneyLine(a);
      tickReceipt({ key: `money:${kind}:${Date.now()}`, title, undo: () => this.setState({ moneyDemo: before }) });
      return Promise.resolve(true);
    }
    const conn = getConnection();
    if (!conn) return Promise.resolve(false);
    const month = st.liveMoney?.month;
    const was = st.liveMoney;
    if (was) {
      // the row moves now; the totals follow when the month reloads
      if (kind === 'remove') this.setState({ liveMoney: { ...was, transactions: (was.transactions || []).filter((t) => t.id !== a) } });
      if (kind === 'edit') { try { this.setState({ liveMoney: { ...was, transactions: demoWrites.edit({ lines: was.transactions || [] }, a, b || {}).lines } }); } catch { /* the server says why */ } }
      if (kind === 'budget') { const v = budgetFromInput(b); this.setState({ liveMoney: { ...was, byCategory: (was.byCategory || []).map((c) => (c.category === a ? { ...c, budget: v || null } : c)) } }); }
    }
    const call = kind === 'add' ? api.moneyAdd(conn, a)
      : kind === 'remove' ? api.moneyRemove(conn, a)
        : kind === 'edit' ? api.moneyEdit(conn, a, b || {})
          : api.moneyBudget(conn, a, b);
    return call.then(({ record }) => {
      if (kind === 'edit') this.flashMoneyLine(a);
      this.refreshMoney(month);
      if (record) {
        tickReceipt({
          key: `money:${record.id}`, label: record.text, title: record.text,
          undo: () => api.inboxUndo(conn, record.id).then(() => this.refreshMoney(month)).catch((e) => this.toastMsg('Could not undo: ' + e.message)),
        });
      }
      return true;
    }).catch((e) => {
      if (was) this.setState({ liveMoney: was });
      this.toastMsg(`${kind === 'budget' ? 'Budget' : 'Money'} change failed: ${e.message}`);
      return false;
    });
  }
  // the row a change just landed on lights once (mockup 90: Save, then the
  // row shows its new parts with a brief violet wash)
  flashMoneyLine(id) {
    clearTimeout(this._moneyFreshTimer);
    this.setState({ moneyFreshId: id });
    this._moneyFreshTimer = setTimeout(() => this.setState({ moneyFreshId: null }), 1300);
  }
  // WHAT THE MERCHANT SWITCH WOULD MOVE (his call 10 Oct 2026): the line
  // sheet asks once as it opens, so it can say "moves 12 past lines" before
  // he saves. Live: every month on the Mac; demo: the invented list.
  loadMoneyMerchant(id) {
    const st = this.state;
    if (st.connectionStatus === 'demo') {
      this.setState({ moneyMerchant: demoWrites.merchant(st.moneyDemo || demoMoneyState(demoVariant()), id) });
      return;
    }
    const conn = getConnection();
    if (!conn || st.connectionStatus === 'offline') { this.setState({ moneyMerchant: null }); return; }
    this.setState({ moneyMerchant: null });
    api.moneyMerchant(conn, id).then((info) => this.setState({ moneyMerchant: info })).catch(() => this.setState({ moneyMerchant: null }));
  }
  // A MONEY CARD ANSWERED: keep / noted (nothing written), cancel (a To-Do
  // to cancel a risen subscription, with Undo), file or discard an import.
  moneyAnswer(ids, answer) {
    const list = Array.isArray(ids) ? ids : [ids];
    const st = this.state;
    if (st.connectionStatus === 'offline') { this.toastMsg('Offline: answer it when Nova is back'); return; }
    if (st.connectionStatus === 'demo') {
      const before = st.moneyDemo || demoMoneyState(demoVariant());
      let next = before;
      for (const id of list) {
        const rec = before.records.find((r) => r.id === id);
        if (answer === 'file' && rec?.kind === 'money-import') {
          for (const t of rec.decision.payload.transactions) next = demoWrites.add(next, t);
        }
        next = demoWrites.resolve(next, id);
      }
      const rec = before.records.find((r) => r.id === list[0]);
      const title = answer === 'cancel' ? `Cancel ${rec?.event?.merchant || 'it'} is on To-Do`
        : answer === 'file' ? `Filed ${rec?.decision?.payload?.transactions?.length || 0} lines`
          : answer === 'discard' ? 'Left the file where it is' : list.length > 1 ? `${list.length} noted` : 'Noted';
      this.setState({ moneyDemo: next });
      tickReceipt({ key: `money-answer:${list.join(',')}`, title, undo: () => this.setState({ moneyDemo: before }) });
      return;
    }
    const conn = getConnection();
    if (!conn) return;
    const month = st.liveMoney?.month;
    for (const id of list) {
      const call = answer === 'file' ? api.inboxApprove(conn, id)
        : answer === 'discard' ? api.inboxDiscard(conn, id)
          : api.moneyEventAnswer(conn, id, answer);
      call.then(({ record }) => {
        this.refreshInbox();
        this.refreshMoney(month);
        const undoable = record && record.status === 'filed' && record.undoData;
        const title = answer === 'cancel' ? (record?.destination ? record.destination.replace(/^To-Do\s*[—-]\s*/, 'On To-Do: ') : 'On To-Do')
          : answer === 'file' ? (record?.destination || 'Filed') : answer === 'discard' ? 'Left the file where it is' : 'Noted';
        tickReceipt({
          key: `money-answer:${id}`, label: title, title,
          undo: undoable ? () => api.inboxUndo(conn, id).then(() => { this.refreshInbox(); this.refreshMoney(month); }).catch((e) => this.toastMsg('Could not undo: ' + e.message)) : undefined,
        });
      }).catch((e) => this.toastMsg('That did not go through: ' + e.message));
    }
  }
  // the classic panels' doors, now on the same write path
  submitMoneyAdd() {
    const merchant = this.state.moneyAddMerchant.trim();
    const raw = Number(this.state.moneyAddAmount);
    if (!merchant || !Number.isFinite(raw) || raw === 0 || this.state.moneyBusy) return;
    const amount = this.state.moneyAddIsSpend ? -Math.abs(raw) : Math.abs(raw);
    this.setState({ moneyBusy: true });
    this.moneyWrite('add', { merchant, amount }).then((ok) => {
      this.setState(ok ? { moneyBusy: false, moneyAddMerchant: '', moneyAddAmount: '' } : { moneyBusy: false });
    });
  }
  // a delete is one tap now: the row leaves and the pill offers Undo (it used
  // to be a 16pt cross confirmed by a toast, and nothing brought it back)
  removeMoneyTransaction(id) {
    this.moneyWrite('remove', id);
  }
  setMoneyCategory(id, category) {
    this.setState({ moneyEditCategoryId: null });
    // the classic door keeps its old meaning: the merchant follows, said in the pill
    this.moneyWrite('edit', id, { category, rule: true });
  }
  setMoneyBudget(category, raw) {
    this.moneyWrite('budget', category, raw);
  }
  runMoneyImportNow() {
    const conn = getConnection();
    if (!conn || this.state.moneyBusy) return;
    this.setState({ moneyBusy: true });
    api.moneyImportRun(conn).then(({ records }) => {
      this.setState({ moneyBusy: false });
      this.refreshInbox();
      const pending = (records || []).filter((r) => r.status === 'pending').length;
      this.toastMsg(pending ? `${pending} import${pending === 1 ? '' : 's'} drafted — waiting in the Inbox` : 'Imports folder checked — nothing new');
    }).catch((e) => {
      this.setState({ moneyBusy: false });
      this.toastMsg('Import scan failed: ' + e.message);
    });
  }
  cfoReportNow() {
    const conn = getConnection();
    if (!conn || this.state.moneyBusy) return;
    this.setState({ moneyBusy: true });
    api.moneyReport(conn).then((res) => {
      this.setState({ moneyBusy: false });
      if (res.skipped) this.toastMsg('This month’s CFO report is already on the rails');
      else { this.toastMsg('CFO report drafted — waiting in the Inbox'); this.refreshInbox(); }
    }).catch((e) => {
      this.setState({ moneyBusy: false });
      this.toastMsg('Report failed: ' + e.message);
    });
  }
  onStatementScanFiles(fileList) {
    const conn = getConnection();
    if (!conn) return;
    const files = Array.from(fileList || []).slice(0, 3);
    if (!files.length) return;
    this.setState({ moneyScanBusy: true, moneyScanError: null, moneyScanQuestion: null });
    Promise.all(files.map((f) => this.readFileAsDataUrl(f)))
      .then((images) => api.moneyScanStatement(conn, images, ''))
      .then(({ jobId }) => {
        this.startPoll('moneyScan', () => api.moneyScanJob(conn, jobId), {
          timeoutMs: 3 * 60_000,
          onReady: (job) => {
            const r = job.result;
            if (!r.transactions.length) {
              this.setState({ moneyScanBusy: false, moneyScanError: r.question || 'No transactions found in the photo' });
              return;
            }
            // put the extracted lines on the rails as a pending money-import
            api.moneyScanFile(getConnection(), r.transactions).then(({ record, duplicates }) => {
              this.setState({ moneyScanBusy: false, moneyScanQuestion: r.confidence === 'low' && r.question ? r.question : null });
              this.refreshInbox();
              this.toastMsg(record
                ? `${record.decision.payload.transactions.length} transaction${record.decision.payload.transactions.length === 1 ? '' : 's'} drafted — review in the Inbox`
                : `All ${duplicates} already in the ledger — nothing to file`);
            }).catch((e) => this.setState({ moneyScanBusy: false, moneyScanError: e.message }));
          },
          onError: (msg) => this.setState({ moneyScanBusy: false, moneyScanError: msg }),
        });
      })
      .catch((e) => this.setState({ moneyScanBusy: false, moneyScanError: e.message }));
  }
  downloadMoneyExport(fy) {
    const conn = getConnection();
    if (!conn) return;
    fetch(`${conn.baseUrl.replace(/\/$/, '')}/api/money/export/${fy}`, { headers: { Authorization: `Bearer ${conn.token}` } })
      .then((res) => {
        if (!res.ok) throw new Error(`export failed: ${res.status}`);
        const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || `nova-money-fy${fy}.csv`;
        return res.blob().then((blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = name;
          a.click();
          URL.revokeObjectURL(url);
        });
      })
      .catch((e) => this.toastMsg('Export failed: ' + e.message));
  }
  runGuardianNow() {
    const conn = getConnection();
    if (!conn || this.state.guardianBusy) return;
    this.setState({ guardianBusy: true });
    api.guardianRun(conn).then(({ report }) => {
      this.setState({ guardianBusy: false, liveGuardian: { lastReport: report } });
      this.toastMsg(report.status === 'ok' ? 'Guardian: all checks clean ✓' : `Guardian: ${report.status.toUpperCase()} — see the card`);
    }).catch((e) => {
      this.setState({ guardianBusy: false });
      this.toastMsg('Guardian run failed: ' + e.message);
    });
  }
  // Web Push: real notifications on the installed PWA (mirrors to the Watch)
  async enablePushNotifications() {
    const conn = getConnection();
    if (!conn) return;
    try {
      // the Xcode app's web view has no Web Push; native push needs APNs
      // (the paid developer account, native/README.md)
      if (isNativeShell()) {
        this.toastMsg('Notifications arrive through the Home Screen Nova. This app cannot receive them yet');
        return;
      }
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        this.toastMsg('This browser can\'t do push — install Nova to the Home Screen from Safari first');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        this.toastMsg('Notifications were declined — enable them in iOS Settings → Nova');
        this.setState({ pushState: 'denied' });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const { key } = await api.pushKey(conn);
      const subscription = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api.pushSubscribe(conn, subscription.toJSON());
      this.setState({ pushState: 'on' });
      this.toastMsg('Notifications are on — drafts and alerts reach your phone (and Watch)');
    } catch (e) {
      this.toastMsg('Push setup failed: ' + e.message);
    }
  }
  async checkPushState() {
    try {
      if (isNativeShell()) return this.setState({ pushState: 'native' });
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return this.setState({ pushState: 'unsupported' });
      if (Notification.permission === 'denied') return this.setState({ pushState: 'denied' });
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      this.setState({ pushState: sub ? 'on' : 'off' });
    } catch {
      this.setState({ pushState: 'unsupported' });
    }
  }
  testPush() {
    const conn = getConnection();
    if (!conn) return;
    api.pushTest(conn).then(({ sent }) => {
      this.toastMsg(sent ? `Test sent to ${sent} device${sent === 1 ? '' : 's'} — check the lock screen` : 'No devices subscribed yet — tap ENABLE first');
    }).catch((e) => this.toastMsg('Test failed: ' + e.message));
  }
  startProfileEdit() {
    const p = this.state.liveProfile;
    this.setState({
      profileEditing: true,
      profileDraft: {
        focus: p?.focus || '',
        priorities: (p?.priorities || []).join('\n'),
        bestSelf: p?.bestSelf || '',
        notes: p?.notes || '',
      },
    });
  }
  setProfileField(field, value) {
    this.setState((s) => ({ profileDraft: { ...s.profileDraft, [field]: value } }));
  }
  saveProfile() {
    const conn = getConnection();
    const d = this.state.profileDraft;
    if (!conn || this.state.profileSaving) return;
    if (!d.focus.trim() && !d.priorities.trim() && !d.bestSelf.trim() && !d.notes.trim()) {
      this.toastMsg('Add something first — a focus line, a priority, anything');
      return;
    }
    this.setState({ profileSaving: true });
    api.setProfile(conn, {
      focus: d.focus,
      priorities: d.priorities.split('\n').map((x) => x.trim()).filter(Boolean),
      bestSelf: d.bestSelf,
      notes: d.notes,
    }).then(({ profile }) => {
      this.setState({ profileSaving: false, profileEditing: false, liveProfile: profile });
      this.toastMsg('Profile saved — every Nova agent reasons from this now');
    }).catch((e) => {
      this.setState({ profileSaving: false });
      this.toastMsg('Could not save: ' + e.message);
    });
  }
  loadBackups() {
    const conn = getConnection();
    if (!conn) return;
    api.guardianBackups(conn).then(({ files }) => this.setState({ liveBackups: files }))
      .catch((e) => this.toastMsg('Could not list snapshots: ' + e.message));
  }
  // The full calendar list (with hidden flags) for the Settings toggles. A 501
  // (iCloud not configured) or any error just yields an empty list, not a crash.
  loadCalendarList() {
    const conn = getConnection();
    if (!conn || this.calendarListLoading) return;
    this.calendarListLoading = true;
    api.calendars(conn)
      .then(({ calendars }) => this.setState({ liveCalendarList: calendars || [], calendarListError: false }))
      .catch(() => this.setState({ liveCalendarList: null, calendarListError: true })) // error ≠ "no calendars found"
      .finally(() => { this.calendarListLoading = false; });
  }
  toggleCalendarHidden(url) {
    const conn = getConnection();
    if (!conn) return;
    const next = (this.state.liveCalendarList || []).map((c) => (c.url === url ? { ...c, hidden: !c.hidden } : c));
    const hidden = next.filter((c) => c.hidden).map((c) => c.url);
    this.setState({ liveCalendarList: next }); // optimistic — reflect the tap instantly
    api.setHiddenCalendars(conn, hidden)
      .then(() => this.refreshLiveData()) // re-pull today's events without the hidden calendars
      .catch((e) => { this.toastMsg('Could not update calendars: ' + e.message); this.loadCalendarList(); });
  }
  // ------------------------------ model board ------------------------------
  // Which Claude model each Nova lane runs on, and whether it runs. Server-
  // held, so the phone and the Mac's schedulers can never disagree about it.
  loadModelPrefs() {
    const conn = getConnection();
    if (!conn || this.modelPrefsLoading) return;
    this.modelPrefsLoading = true;
    api.modelPrefs(conn)
      .then((prefs) => this.setState({ liveModelPrefs: prefs, modelPrefsError: false }))
      .catch(() => this.setState({ liveModelPrefs: null, modelPrefsError: true })) // a failed load is NOT "no lanes"
      .finally(() => { this.modelPrefsLoading = false; });
  }
  // EVERYTHING THE SETTINGS ROWS READ FROM THE MAC, once Settings is on
  // screen (it mounts on arrival, and on a boot straight into #/settings,
  // which the arrival hook in componentDidUpdate never sees). Each loader
  // refuses a second request while one is in flight. Reads only.
  // ---------- What Nova believes (server/lib/beliefs.js) ----------
  // The page is a read of what the agents act on. A tick stamps a date and the
  // row holds its after-state for a beat before it leaves Worth checking; a
  // cross goes through the verb registry, so it has a receipt and the Undo is
  // the Inbox's own. `beliefsRows` carries each row's short life: ticking,
  // ticked, crossing, crossed (with the one line said back), leaving.
  loadBeliefs() {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    return api.beliefs(conn)
      .then((d) => this.setState({ beliefsView: d, beliefsError: null }))
      .catch((e) => this.setState({ beliefsError: e.message }));
  }
  setBeliefRow(id, row) {
    this.setState((s) => {
      const rows = { ...(s.beliefsRows || {}) };
      if (row) rows[id] = row; else delete rows[id];
      return { beliefsRows: rows };
    });
  }
  // after the row has held its after-state, fold it away, then ask again
  settleBeliefRow(id, holdMs) {
    setTimeout(() => {
      const cur = this.state.beliefsRows?.[id];
      if (!cur) return;
      this.setBeliefRow(id, { ...cur, phase: 'leaving' });
      setTimeout(() => { this.loadBeliefs().then(() => this.setBeliefRow(id, null)); }, 320);
    }, holdMs);
  }
  tickBelief(id) {
    const conn = getConnection();
    if (!conn || this.state.beliefsRows?.[id]) return;
    this.setBeliefRow(id, { phase: 'ticked' });
    api.beliefTick(conn, id)
      .then(() => { this.settleBeliefRow(id, 1300); this.refreshBeliefsHome(); })
      .catch((e) => { this.setBeliefRow(id, null); this.toastMsg(`Could not mark that as still true: ${e.message}`); });
  }
  crossBelief(id) {
    const conn = getConnection();
    if (!conn || this.state.beliefsRows?.[id]) return;
    this.setBeliefRow(id, { phase: 'crossing' });
    api.beliefCross(conn, id)
      .then((r) => {
        this.setBeliefRow(id, { phase: 'crossed', recordId: r.recordId, said: r.said });
        this.settleBeliefRow(id, 6500);
        this.refreshBeliefsHome();
      })
      .catch((e) => { this.setBeliefRow(id, null); this.toastMsg(`Could not change that: ${e.message}. Nothing changed.`); });
  }
  undoBeliefCross(id) {
    const conn = getConnection();
    const row = this.state.beliefsRows?.[id];
    if (!conn || !row?.recordId) return;
    this.setBeliefRow(id, { ...row, phase: 'undoing' });
    api.inboxUndo(conn, row.recordId)
      .then(() => this.loadBeliefs().then(() => { this.setBeliefRow(id, null); this.refreshBeliefsHome(); }))
      .catch((e) => { this.setBeliefRow(id, row); this.toastMsg(`Could not undo: ${e.message}`); });
  }
  refreshBeliefsHome() {
    const conn = getConnection();
    if (!conn) return;
    api.beliefsHome(conn).then((h) => this.setState({ liveBeliefsHome: h })).catch(() => {});
  }
  // The Home card was tapped or dismissed: quiet for seven days
  quietBeliefsHome(open = false) {
    const conn = getConnection();
    this.setState((s) => ({ liveBeliefsHome: s.liveBeliefsHome ? { ...s.liveBeliefsHome, show: false } : s.liveBeliefsHome }));
    if (conn) api.beliefsQuiet(conn).catch(() => {});
    if (open) this.openBeliefs();
  }
  openBeliefs() {
    this.navigate('settings');
    setTimeout(() => { this.openSettingsPage('you'); setTimeout(() => this.openSettingsPage('beliefs'), 40); }, 60);
  }
  ensureSettingsData() {
    if (!getConnection() || this.state.connectionStatus === 'offline') return;
    if (this.state.liveCalendarList == null) this.loadCalendarList();
    if (this.state.liveModelPrefs == null) this.loadModelPrefs();
    this.loadQuietHours();
    this.loadBrowserStatus();
    this.loadNotionStatus();
  }
  // One lane, one field. The server answers with the whole board, so what
  // renders after a write is always the server's truth rather than a guess.
  setModelLane(lane, patch) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ modelPrefsBusy: lane });
    api.setModelLane(conn, lane, patch)
      .then((prefs) => { this.setState({ liveModelPrefs: prefs, modelPrefsBusy: null }); this.loadModelGates(); })
      .catch((e) => {
        this.setState({ modelPrefsBusy: null });
        this.toastMsg('Could not change that lane: ' + e.message);
        this.loadModelPrefs(); // never leave the screen showing a change that didn't land
      });
  }
  setModelFallback(enabled) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ modelPrefsBusy: 'fallback' });
    api.setModelFallback(conn, enabled)
      .then((prefs) => { this.setState({ liveModelPrefs: prefs, modelPrefsBusy: null }); })
      .catch((e) => { this.setState({ modelPrefsBusy: null }); this.toastMsg('Could not change that: ' + e.message); this.loadModelPrefs(); });
  }
  // LOCAL FIRST and which model on this Mac (27 Oct 2026): { first?, model? }.
  // The server answers with the whole board, as every board write does.
  setLocalPrefs(patch) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ modelPrefsBusy: 'local' });
    api.setLocalPrefs(conn, patch)
      .then((prefs) => { this.setState({ liveModelPrefs: prefs, modelPrefsBusy: null }); })
      .catch((e) => { this.setState({ modelPrefsBusy: null }); this.toastMsg('Could not change that: ' + e.message); this.loadModelPrefs(); });
  }
  warmLocalModel() {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ modelPrefsBusy: 'warm' });
    api.warmLocalModel(conn)
      .then((prefs) => { this.setState({ liveModelPrefs: prefs, modelPrefsBusy: null }); this.toastMsg('The local model is warm'); })
      .catch((e) => { this.setState({ modelPrefsBusy: null }); this.toastMsg('Could not start the local model: ' + e.message); this.loadModelPrefs(); });
  }
  resetModelLane(lane) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ modelPrefsBusy: lane || '*' });
    api.resetModelLane(conn, lane)
      .then((prefs) => { this.setState({ liveModelPrefs: prefs, modelPrefsBusy: null }); this.loadModelGates(); })
      .catch((e) => {
        this.setState({ modelPrefsBusy: null });
        this.toastMsg('Could not reset: ' + e.message);
        this.loadModelPrefs();
      });
  }
  // THE UNDO FOR "RESET EVERY LANE" (Settings A, 7 Oct 2026). `before` is the
  // board's lanes as they were; every lane that the reset changed is put
  // back, one write each, through the same route a single lane uses, and the
  // board is read again afterwards so the screen shows the server's truth.
  restoreModelLanes(before) {
    const conn = getConnection();
    if (!conn || !Array.isArray(before)) return;
    const now = new Map((this.state.liveModelPrefs?.lanes || []).map((l) => [l.id, l]));
    const writes = before.filter((l) => {
      const n = now.get(l.id);
      return n && (n.model !== l.model || n.enabled !== l.enabled);
    });
    if (!writes.length) return;
    this.setState({ modelPrefsBusy: '*' });
    writes.reduce((p, l) => p.then(() => api.setModelLane(conn, l.id, { model: l.model, enabled: l.enabled })), Promise.resolve())
      .then(() => { this.setState({ modelPrefsBusy: null }); this.toastMsg('Every lane is back as it was'); this.loadModelPrefs(); this.loadModelGates(); })
      .catch((e) => { this.setState({ modelPrefsBusy: null }); this.toastMsg('Could not put the lanes back: ' + e.message); this.loadModelPrefs(); });
  }
  // QUIET HOURS, read and written from Settings (moved into App state on 7 Oct
  // 2026 so the root row can say the window). The shape the row always had:
  // optimistic, rolled back on a failure, and a failed read said in words.
  loadQuietHours() {
    const conn = getConnection();
    if (!conn || this.quietHoursLoading) return;
    this.quietHoursLoading = true;
    this.setState({ quietHoursError: false });
    api.quietHours(conn)
      .then((q) => this.setState({ liveQuietHours: q, quietHoursError: false }))
      .catch(() => this.setState({ quietHoursError: true }))
      .finally(() => { this.quietHoursLoading = false; });
  }
  saveQuietHours(patch) {
    const conn = getConnection();
    const before = this.state.liveQuietHours;
    if (!conn || !before || this.state.quietHoursBusy) return;
    this.setState({ liveQuietHours: { ...before, ...patch }, quietHoursBusy: true });
    api.setQuietHours(conn, patch)
      .then((q) => this.setState({ liveQuietHours: q, quietHoursBusy: false }))
      .catch((e) => { this.setState({ liveQuietHours: before, quietHoursBusy: false }); this.toastMsg(`Quiet hours not saved: ${e.message}`); });
  }
  // whether the Scout's own browser profile exists on the Mac. Deliberately
  // not "signed in": the profile existing proves only that a page loaded
  // once (server/routes/ingest.js says why)
  loadBrowserStatus() {
    const conn = getConnection();
    if (!conn) return;
    api.browserStatus(conn).then((b) => this.setState({ liveBrowserStatus: b })).catch(() => {});
  }
  // NOTION, HIS KEY (Settings › Notion). The status read is honest and
  // read-only; the Mac holds the secret (server/lib/notionAuth.js), this
  // never sees it. Saving refuses before asking the Mac to check it with
  // Notion, so a typo never gets as far as "stored".
  loadNotionStatus() {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ notionStatusError: false });
    api.notionStatus(conn)
      .then((s) => this.setState({ liveNotionStatus: s, notionStatusError: false }))
      .catch(() => this.setState({ notionStatusError: true }));
  }
  saveNotionToken(token) {
    const conn = getConnection();
    if (!conn || this.state.notionSaving) return;
    this.setState({ notionSaving: true, notionSaveError: '' });
    api.saveNotionToken(conn, token)
      .then((s) => { this.setState({ notionSaving: false, liveNotionStatus: s }); this.toastMsg('Notion connected'); })
      .catch((e) => this.setState({ notionSaving: false, notionSaveError: e.message || 'Notion did not accept that key' }));
  }
  disconnectNotion() {
    const conn = getConnection();
    if (!conn) return;
    api.disconnectNotion(conn)
      .then(() => this.setState({ liveNotionStatus: { connected: false, botName: null, workspaceName: null, journalShared: false } }))
      .then(() => this.toastMsg('Notion disconnected'))
      .catch((e) => this.toastMsg(`Could not disconnect Notion: ${e.message}`));
  }

  // The ask poll, attachable from a fresh boot too — an iOS reclaim used to
  // eat the in-flight answer along with the poll.
  // `turn`: the receipt this ask is stamping (askNova), so the wait he sat
  // through is measured where it happens; absent on a re-attach after boot.
  // `lastRunningAt`: when the job was last known to be running (a re-attach
  // after a relaunch passes when he asked); a reply found finished more than
  // a minute after that is shown at once and offered, never spoken
  // (src/replyReturn.js, 1 Nov 2026).
  // `projectId`: the project this turn was about; the reply's line carries it,
  // so the conversation record files it to that project's transcript
  attachAskPoll(conn, jobId, { onDelivered, agent = null, meta = null, turn = null, lastRunningAt = Date.now(), projectId = null, question = '' } = {}) {
    const clearJob = () => { try { localStorage.removeItem('novaos.askJob'); } catch { /* best-effort */ } };
    // THE REPLY IS STILL ARRIVING. voiceBusy clears at the first partial so
    // he can barge in, which left nothing saying "more sentences are coming":
    // between one spoken sentence ending and the next being generated,
    // speechActive hit zero, maybeAutoListen reopened the mic, and the next
    // sentence talked over him while the screen said LISTENING. His report,
    // 14 Sep. The job id, not a boolean, so a late delivery from an older
    // job cannot clear a newer one's flag.
    this.replyStreaming = jobId;
    // the rest this reply holds for "go on", known once it lands; until then
    // a cut has none to carry (App.captureCut)
    this.replyHeldInAir = '';
    // STREAMING: the reply renders word-by-word from job.partial, and (on
    // the browser speech path) complete sentences are spoken AS they arrive
    // — Nova starts talking while still thinking, like a person does.
    // `stances`: where this reply pushes back (the latest parse), so each
    // sentence queued for the voice can carry its own (glassBeats.stanceOfSpan)
    const stream = { spokenUpTo: 0, saidText: '', stances: [], lastRunningAt };
    this.resetGlass();   // last turn's panels do not belong to this one
    beginReply();        // …nor do its captions (the full-screen Nova, speechClock.js)
    const elevenPath = this.ttsUsable();
    // Trailing SHOW/PROPOSE/RESEARCH lines are typed directives for the
    // server, not prose — keep them out of the render (and out of the voice)
    const stripShow = (t) => t.replace(/(^|\n)\s*(SHOW|PROPOSE|RESEARCH|CONSULT)\s*(\{[\s\S]*)?$/, '');
    const applyPartial = (text) => this.setState((s) => {
      const chat = [...s.voiceChat];
      const idx = chat.map((m) => !!m.streaming).lastIndexOf(true);
      if (idx === -1) chat.push({ at: Date.now(), who: agent || 'nova', text, streaming: true });
      else chat[idx] = { ...chat[idx], text };
      return { voiceChat: chat };
    });
    // Both engines speak sentence-by-sentence as the reply streams: the
    // configured engine through the parallel-fetch FIFO (speakTtsSentence),
    // the browser voice inline. Waiting for the whole reply before the
    // first sound was the single biggest cost in how slow Nova FELT.
    //
    // Reveal-with-speech: on the spoken path the TEXT of each sentence
    // appears only when its audio starts — voice leads, words follow. Text
    // arriving seconds early made every reply feel like pressing play on
    // something already written.
    const spokenReveal = elevenPath && this.state.voiceSpeak;
    // never the same words twice (1 Nov 2026, his screenshot: a Coach reply
    // shown three times): a sentence already on the line is not appended again
    const reveal = (t) => {
      const have = stream.revealed || '';
      const piece = String(t || '');
      if (piece.trim().length >= 12 && have.includes(piece.trim())) return;
      stream.revealed = have + piece;
      applyPartial(stream.revealed);
    };
    // `from` is where this sentence starts in the reply, so the panel whose
    // prose begins inside it can be raised at the instant its audio does —
    // voice leads, glass follows, exactly as the text reveal already does.
    // `stance`: 'contest' when this sentence pushes back (4 Oct 2026); it
    // rides the queue to the captions' clock (speechClock.js)
    const say = (t, from = null, stance = null) => {
      // he is adding to his question: this reply is held silent, and dropped
      // if the continuation lands (App.claimContinuation / sendContinuation)
      if (turn && this.lastSent?.claimed && this.lastSent.turn === turn) return;
      const onPlay = () => { if (spokenReveal) reveal(t); if (from != null) this.raiseGlass(from + t.length); };
      // HE CUT INTO THIS REPLY (1 Nov 2026): what it is still writing is
      // shown, never spoken over him; the note his next ask carries says it
      // was not heard (App.keepInterrupt, below at delivery)
      if (this.cutJob && this.cutJob === jobId) { onPlay(); return; }
      // the reply's first sound, stamped when its audio really starts; every
      // sentence's start keeps the turn at 'speak' (src/turnPhase.js)
      const onStart = turn ? () => { if (!turn.firstAudioAt) turn.firstAudioAt = Date.now(); this.turnSpeaking(turn); } : null;
      // What is SPOKEN is stripped of markdown; what is stored stays raw, so
      // the glass's character offsets into it never move. (spokenProse.js)
      // …and a document is never read aloud: its card is not a sentence.
      // The opener a model reaches for ("Sure,", "Great question.") is taken
      // off what he HEARS (src/spokenLint.js, 15 Oct 2026); never emptied.
      const heard = lintSpoken(toSpokenProse(speakableText(t, { final: true })));
      if (!heard.trim()) { onPlay(); return; }   // a fenced block alone is nothing to say
      stream.anySaid = true; // the first clause cut and the document line are for the reply's opening only
      if (elevenPath) this.speakTtsSentence(heard, onPlay, { stance, onStart });
      else { this.speakIncremental(heard, { stance }); onStart?.(); onPlay(); }
    };
    // NO FILLER ON A TIMER (15 Oct 2026). A long think used to get "Still
    // with you, sir." at 4 s whatever was happening; his note was that the
    // same lines got old and felt premeditated. Silence now, while the glass
    // shows the lane working, and ONE code-written line when the state says
    // something slow has started (job.stageLine, below).
    // The receipt for this ask: posted once, when the reply has been heard
    // (or cut short, or failed), with whatever the turn stamped.
    const postTurn = () => {
      // the answer is over (heard, cut short, or failed): the mic may open
      this.endAnswer(turn);
      if (!turn || turn.posted) { this.turnDone(turn); return; }
      turn.posted = true;
      const rel = (at) => (at && turn.askAt ? at - turn.askAt : undefined);
      reportTurnEnd('ask', this.state.voiceHold, {
        ms: Date.now() - (turn.askAt || Date.now()), restarts: 0, heard: true,
        lane: turn.lane || '', ackText: turn.ackText || '', ackId: turn.ackId || '', place: turn.place || '',
        ackMs: rel(turn.ackAt), firstTextMs: rel(turn.firstTextAt), firstAudioMs: rel(turn.firstAudioAt),
        // 18 Oct 2026: the first text that is not a withheld VIS/ARTIFACT body,
        // the client's own time between his words arriving and the ask leaving,
        // and the sentences shown as text with no voice after their retry
        firstSpeakableMs: rel(turn.firstSpeakableAt),
        ...(Number.isFinite(turn.preAskMs) ? { preAskMs: turn.preAskMs } : {}),
        ...(turn.preAskSlowest ? { preAskSlowest: turn.preAskSlowest } : {}),
        droppedSentences: Math.max(0, (this.ttsDropped || 0) - (turn.droppedBase || 0)),
        // this ask carried the note of a reply he cut into (interruptTurn.js)
        ...(turn.interrupted ? { interrupted: true } : {}),
        // the network against the main thread, for this turn (src/turnNet.js)
        ...this.turnNetFields(turn),
        // every snapshot that started between the ask leaving and the first sound (src/snapshotLog.js)
        ...this.turnSnapshotFields(turn),
        // the thinking level the answer really ran at (the poll's `effort`, 5 Dec 2026)
        ...(turn.effort ? { effort: turn.effort } : {}),
      });
      // the turn is over; what it held back may run (src/turnPhase.js)
      this.turnDone(turn);
    };
    const speakNewSentences = (text, flushAll) => {
      // READING RATHER THAN LISTENING. The glass is driven by the voice, so
      // with speech off nothing ever raised a panel — a silent reply showed
      // an empty glass, which is the surface he is most likely to be reading
      // carefully. Follow the TEXT instead when there is no audio to follow.
      if (!this.state.voiceSpeak) { this.raiseGlass(text.length); return; }
      const fresh = text.slice(stream.spokenUpTo);
      if (!fresh) return;
      const startedAt = stream.spokenUpTo;
      // SPEAK SOONER (18 Oct 2026): the first sound used to wait for the
      // first full stop. A long first sentence now starts on its first clause
      // ("Your sleep was short this week," while the rest is still arriving;
      // src/voicePacing.js firstClauseCut). Once per reply.
      if (!stream.anySaid && !stream.clauseCut) {
        const cut = firstClauseCut(fresh);
        if (cut > 0) {
          stream.clauseCut = true;
          const clause = fresh.slice(0, cut);
          say(clause, startedAt, stanceOfSpan(stream.stances, text, startedAt, startedAt + clause.length));
          stream.spokenUpTo += cut;
          speakNewSentences(text, flushAll); // the rest of what has arrived, as today
          return;
        }
      }
      if (flushAll) {
        // Sentence-sized pieces even here: a whole brief in one /api/tts
        // call is 20-30s of synthesis — it hit the sidecar timeout and the
        // reply went silent after the ack. Small chunks start sounding in
        // ~1s and CANNOT time out. (This path carries the entire reply when
        // a job never streamed partials.)
        const pieces = fresh.match(/[^.!?]*[.!?]+[\s]*|[^.!?]+$/g) || [fresh];
        let off = startedAt;
        for (const p of pieces) { if (p.trim()) say(p, off, stanceOfSpan(stream.stances, text, off, off + p.length)); off += p.length; }
        stream.spokenUpTo = text.length;
        return;
      }
      const m = fresh.match(/[\s\S]*[.!?](?=\s|$)/);
      if (m) {
        // ONE SENTENCE PER PIECE (3 Oct 2026): a fast poll tick can carry two
        // finished sentences, and spoken as one piece the glass moved once
        // for both, so a light bound to the first sentence never showed (a
        // data panel's mark lights only while its own sentence is heard).
        let off = startedAt;
        for (const p of m[0].match(/[\s\S]*?[.!?](?=\s|$)\s*/g) || [m[0]]) { if (p.trim()) say(p, off, stanceOfSpan(stream.stances, text, off, off + p.length)); off += p.length; }
        stream.spokenUpTo += m[0].length;
      }
    };
    // SURVIVE SUSPENSION (18 Oct 2026 audit). iOS froze the poll for 35 to
    // 450 s on 4 of 15 model turns while the answer sat finished on the Mac,
    // and a real Coach run took 391 s against the old three-minute budget.
    // No wall-clock cap while the server still says `running` (his no-caps
    // rule): the poll gives up only when the server says done or error, or
    // when the Mac has been unreachable for more than 60 s in a row.
    let failingSince = 0;
    // every poll until the first reply is timed (src/turnNet.js)
    const pollUrl = `${conn.baseUrl.replace(/\/$/, '')}/api/claude-code/message/${encodeURIComponent(jobId)}`;
    const fetchAskJob = () => {
      const net = turn?.net && !turn.firstTextAt ? turn.net : null;
      const t0 = net ? perfNow() : 0;
      const stamp = () => { if (net) net.request('poll', { url: pollUrl, t0, t1: perfNow() }); };
      return fetchAskJobOnce().then((job) => { stamp(); return job; }, (e) => { stamp(); throw e; });
    };
    const fetchAskJobOnce = () => api.claudeCodeJob(conn, jobId).then((job) => {
      failingSince = 0;
      // seen still running, with him in front of it: the reply lands after this
      if (job?.status === 'running' && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) stream.lastRunningAt = Date.now();
      return job;
    }, (e) => {
      if (e?.status !== 404) {
        const now = Date.now();
        if (!failingSince) failingSince = now;
        if (now - failingSince > 60_000 && this.askPollJob === jobId) {
          this.stopPoll('ask');
          this.askPollJob = null;
          askHandlers.onError(`Lost contact with the Mac for over a minute: ${e?.message || 'network error'}. The answer may still be in the conversation when you reconnect.`);
        }
      }
      throw e;
    });
    const askHandlers = {
      timeoutMs: Infinity,
      ceilingMs: Infinity,
      // conversation cadence: the first spoken sentence rides this tick, so
      // it is pure added latency on every reply. 150ms costs a few cheap
      // local requests and takes ~200ms off the wait.
      intervalMs: 150,
      onProgress: (job) => {
        if (turn && !turn.effort && job.effort) turn.effort = job.effort;   // for the receipt (postTurn)
        if (job.visuals) this.absorbVisuals(job.visuals);
        if (job.lookup) this.setState((s) => {
          if (JSON.stringify(s.askLookup) === JSON.stringify(job.lookup)) return null;
          // a NEW lookup replaces the last one's cards on the wall; the same lookup growing keeps them
          const fresh = s.askLookup && s.askLookup.query && job.lookup.query && s.askLookup.query !== job.lookup.query;
          return { askLookup: job.lookup, ...(fresh ? { glassVisuals: dropLookupVisuals(s.glassVisuals) } : {}) };
        });
        // A SLOW AGENT STARTED (the Researcher): the server's code-written
        // line, said once per line per reply, and shown in the island under
        // that agent's name. State-driven: no slow ask, nothing said.
        if (job.stageLine && !(stream.stagesSaid || []).includes(job.stageLine)) {
          stream.stagesSaid = [...(stream.stagesSaid || []), job.stageLine];
          notify({ id: 'ask-stage', title: String(job.stageAgent || agent || 'nova').toUpperCase(), message: job.stageLine, tone: 'nova', duration: 3200 });
          if (this.state.voiceSpeak) this.speakTtsSentence(job.stageLine, null, { stance: 'ack' });
        }
        if (!job.partial) return;
        if (turn && !turn.firstTextAt) turn.firstTextAt = Date.now();
        // A REPLY THAT OPENS WITH A DOCUMENT IS NOT SILENCE (18 Oct 2026): it
        // said nothing until the document closed, 12.6 to 18.6 s on four
        // turns. Code says ONE line the moment the document starts, by name
        // when the title has arrived (src/voicePacing.js artifactOpenerLine).
        if (this.state.voiceSpeak && !stream.anySaid && !stream.docLineSaid) {
          const doc = artifactOpenerLine(job.partial);
          if (doc) {
            stream.docSeenAt = stream.docSeenAt || Date.now();
            if (doc.titled || doc.settled || Date.now() - stream.docSeenAt > 800) {
              stream.docLineSaid = true;
              const onStart = turn && !turn.firstAudioAt ? () => { if (!turn.firstAudioAt) turn.firstAudioAt = Date.now(); this.turnSpeaking(turn); } : null;
              if (elevenPath) this.speakTtsSentence(doc.line, null, { onStart });
              else { this.speakIncremental(doc.line); onStart?.(); }
            }
          }
        }
        // ONE parser, shared with the server (src/visualBeats.js): it takes
        // the VIS directives out — a half-typed one withheld whole, so Nova
        // never reads JSON aloud — and says where each panel's prose begins.
        // DOCUMENTS FIRST (28 Sep 2026): a document's body is cut out before
        // the glass parser sees it, so a VIS directive inside a document can
        // never raise a panel, and its body is never shown or spoken
        const seen = parseVisualStream(streamShown(job.partial));
        this.setGlassBeats(seen.beats);
        // where it pushes back: the same offsets, never a beat (4 Oct 2026);
        // each sentence queued below carries its own stance to the captions
        stream.stances = seen.stances;
        // THE TURN, NOT THE REST (src/turnFold.js): nothing after a MORE line
        // is shown or spoken while it streams; it arrives held on the line
        const shown = stripShow(cutHeld(seen.text));
        if (!shown) return;
        if (turn && !turn.firstSpeakableAt && speakableText(shown, { final: false }).trim()) turn.firstSpeakableAt = Date.now();
        if (!spokenReveal) applyPartial(shown); // spoken path: reveal() renders, in step with the voice
        // THE SPOKEN BUDGET (src/turnFold.js): nothing past the cut the server
        // will fold at is spoken while the reply arrives; the turn's question
        // and receipts come with the finished reply
        const cap = budgetCut(shown, spokenBudget(question));
        const speakable = cap === -1 ? shown : shown.slice(0, cap);
        // a rewrite replaced the answer: carry on from the first new sentence
        stream.spokenUpTo = resumeAt(stream.saidText, speakable, stream.spokenUpTo);
        speakNewSentences(speakable, false);
        stream.saidText = speakable.slice(0, stream.spokenUpTo);
      },
      onReady: (job) => {
        if (turn && !turn.firstTextAt) turn.firstTextAt = Date.now();
        if (turn && !turn.effort && job.effort) turn.effort = job.effort;
        const text = job.result.text;
        // the documents this reply filed: their cards draw at once
        rememberArtifacts(job.result.artifacts);
        // and the one it carries is on the stage he is looking at, not only
        // up in the history (src/novaStageFacts.js replyDocument)
        const docId = replyDocument(text, job.result.artifacts);
        if (docId) this.setState({ voiceDoc: { id: docId, at: Date.now() } });
        // the speech path measured the streamed text with "[[artifact:pending]]"
        // where the finished reply has a real id of another length; measure the
        // finished one the same way, or the tail would be sliced off-by-some
        // a document body is never spoken, even one the server failed to file
        const spokenText = sameWidthTokens(parseArtifactBlocks(text, { final: true }).text);
        stream.spokenUpTo = resumeAt(stream.saidText, spokenText, stream.spokenUpTo);
        // the conversation continues across turns AND app restarts — the
        // specialist's session is its own thread, kept under its own key
        if (job.result.sessionId) {
          if (agent === 'coach') { localStorage.setItem('novaos.coachSession', job.result.sessionId); this.setState({ coachSessionId: job.result.sessionId }); }
          else if (agent === 'leader') { localStorage.setItem('novaos.leaderSession', job.result.sessionId); this.setState({ leaderSessionId: job.result.sessionId }); }
          else { localStorage.setItem('novaos.voiceSession', job.result.sessionId); this.setState({ voiceSessionId: job.result.sessionId }); }
        }
        const panel = job.result.panel || undefined;
        const proposal = job.result.proposal ? { ...job.result.proposal, status: 'pending' } : undefined;
        const acted = job.result.acted ? { ...job.result.acted, status: 'done' } : undefined;
        const research = job.result.research
          ? { ...job.result.research, status: job.result.research.queued ? 'queued' : 'running' }
          : undefined;
        const commit = () => {
          // The job id persists until the reply is ON SCREEN, not merely
          // fetched: a reload during the spoken window (SW update mid-
          // deploy, an iOS reclaim) used to eat the answer — the poll had
          // already cleared its receipt, so boot had nothing to re-attach.
          // Watched happen live 18 Aug: reply + panel vanished silently.
          clearJob();
          // the reply is on screen — the one moment a once-a-day mark may burn
          try { onDelivered?.(); } catch { /* best-effort */ }
          // a briefing interrupted by "explain that again": offer to carry on
          // once the explanation has actually been spoken
          if (this.briefingAfterAsk) {
            const resume = this.briefingAfterAsk;
            this.briefingAfterAsk = null;
            this.queueTtsFinalize(() => {
              if (this.state.briefing?.id !== resume.id) return;
              const line = 'Shall I carry on with the briefing?';
              this.setState((s) => ({ voicePendingOffer: { kind: 'briefing-resume', id: resume.id, from: resume.from }, voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
              if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
            });
          }
          this.setState((s) => {
            const chat = [...s.voiceChat];
            const idx = chat.map((m) => !!m.streaming).lastIndexOf(true);
            // his ask: show the information Nova is referring to, so the
            // two of us are on the same page. A deterministic keyword match
            // offers the matching EVIDENCE card; code still computes it.
            const evidence = this.offerVerdictFor(text, agent);
            const who = agent || 'nova';
            // whom this answer consulted, trimmed for the record (server/lib/consult.js)
            const from = trimConsult(job.result.consult);
            // WHAT IT SHOWED, KEPT WITH WHAT IT SAID (29 Sep, the Nova thread):
            // the glass state is cleared by the next question, so the reply
            // carries a copy and the thread can settle its stage into a card.
            // Additive: no reader of the old line shape looks at `glass`, and
            // the record (conversationSync) never sends it.
            const glass = glassSnapshot(s.glassBeats, s.glassVisuals) || undefined;
            // each light keeps the sentence that named it, for Replay after a reload
            bindGlassSentences(glass, spokenText);
            // who answered: a local answer says so, and so does a Claude
            // answer this Mac escalated (src/conversationSync.js answeredBy;
            // the meta line reads it); an ordinary Claude answer carries none
            const via = answeredBy(job.result);
            // the rest it held for "go on" rides the line (src/turnFold.js)
            const more = job.result.more || undefined;
            // the Researcher's briefs this answer was built on, for the Mac's
            // brief panel ("Open the brief"); kept on the line only, never
            // in the conversation record. A card the Coach took back is a
            // quiet receipt under the reply, never spoken (coachProposals.js)
            const briefIds = (Array.isArray(job.result.consult) ? job.result.consult : []).filter((a) => a?.agent === 'researcher' && a.recordId).map((a) => a.recordId);
            // a line he cut into while it streamed keeps where his voice came in
            const cutAt = idx !== -1 ? chat[idx].interrupted : null;
            const line = { at: Date.now(), who, text, more, panel, proposal, acted, research, evidence, glass, ...(briefIds.length ? { briefIds } : {}), ...(from ? { from } : {}), ...(job.result.receipt ? { receipt: String(job.result.receipt) } : {}), ...(Array.isArray(job.result.usedPlaybooks) && job.result.usedPlaybooks.length ? { usedPlaybooks: job.result.usedPlaybooks.map(String) } : {}), ...(projectId ? { projectId } : {}), ...(cutAt ? { interrupted: cutAt } : {}), ...via, ...(meta || {}) };
            if (idx === -1) chat.push(line);
            else chat[idx] = line;
            return { voiceChat: chat, voicePendingProposal: proposal ? { recordId: proposal.recordId, title: proposal.title } : s.voicePendingProposal };
          });
          // THE GLASS: any spoken answer with a shape puts its card up — his
          // ask that this works "for anything I ask Nova verbally".
          this.putCard(job.result.card);
          // Nova offered to digest what it just put on — arm the offer so a
          // plain "yes" hands it to the Watcher, no second sentence needed.
          if (job.result.played?.url) {
            this.setState({ voicePendingOffer: { kind: 'watch', url: job.result.played.url, title: job.result.played.title } });
          }
          if (research && !research.queued) this.watchVoiceResearch(conn, research.recordId);
          // THE MODEL CHOICE GATE: the reply just asked "Opus or Sonnet?" —
          // arm it so a tap on the popup OR the next spoken turn (see
          // askNova) dispatches the research/watch that's actually waiting.
          // what a model's ACT started (the research is already watched above)
          this.followActed(job.result.acted, { research: false });
          // a project being set up by voice: continued, or over
          if (job.result.intake) this.setState((s) => ({ voiceIntake: intakeAfter(job.result, s.voiceIntake) }));
          const mc = job.result.modelChoicePending;
          if (mc?.kind === 'act') this.armActGate(mc);
          else if (mc) {
            this.gateModelChoice(mc.kind, (model) => {
              if (mc.kind === 'research') {
                api.research(conn, mc.question, model).then(({ record }) => {
                  const line = 'On it — the brief lands in your Inbox.';
                  this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line, research: { recordId: record.id, question: mc.question, status: 'running' } }] }));
                  if (this.state.voiceSpeak) this.speak(line);
                  this.watchVoiceResearch(conn, record.id);
                }).catch((e) => {
                  const line = `I couldn't start that research: ${e.message}`;
                  this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: line }] }));
                });
              } else if (mc.kind === 'watch') {
                api.videoWatchDirect(conn, mc.url, mc.question, model).then(() => {
                  const line = "On it — the Watcher has it. The read lands in your Inbox.";
                  this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
                  if (this.state.voiceSpeak) this.speak(line);
                }).catch((e) => {
                  const line = `I couldn't hand that video to the Watcher: ${e.message}`;
                  this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: line }] }));
                });
              }
            });
          }
        };
        // FOUND FINISHED ON HIS RETURN (1 Nov 2026, his report: the reply
        // was not in the chat until much later, or never). On the spoken path
        // the words reached the screen only as their audio played, and iOS
        // had frozen the audio with the page. A reply that landed while he
        // was away is put in the chat NOW, whole, and not spoken: one tap on
        // the strip plays what he has not heard (src/replyReturn.js).
        const visible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
        if (replyOnReturn({ now: Date.now(), lastRunningAt: stream.lastRunningAt, visible }) === 'show') {
          if (this.replyStreaming === jobId) this.replyStreaming = null;
          // what this reply had queued before he left is stale now
          if (stream.spokenUpTo > 0 && (this.speechActive || 0) > 0) this.stopSpeaking();
          this.setState({ voiceBusy: false });
          commit();
          const rest = this.state.voiceSpeak ? lintSpoken(toSpokenProse(speakableText(unheardRest(spokenText, stream.spokenUpTo), { final: true }))) : '';
          if (rest.trim()) this.noteSpeechUnavailable([rest], 'you were away when it arrived');
          // not spoken, so neither is "one thing first": it stays due
          this.sayFirstThingAfter(turn?.seq, 'answered', { away: true });
          postTurn();
          return;
        }
        if (this.replyStreaming === jobId) this.replyStreaming = null; // every sentence is now queued or spoken
        this.setState({ voiceBusy: false }, () => {
          // The last sentence may already have been spoken from a partial
          // before delivery landed — then endSpeech ran while the flag was
          // still up and nobody will call this again. Nudge it once.
          if (spokenReveal && (this.speechActive || 0) === 0) this.maybeAutoListen();
        });
        // the rest of this answer is not spoken (he cut in, or he is adding to
        // his question: say() holds it): nor is "one thing first"
        const answerHeld = (!!this.cutJob && this.cutJob === jobId) || !!(turn && this.lastSent?.claimed && this.lastSent.turn === turn);
        // A REPLY HE CUT INTO WHILE IT WAS STILL BEING WRITTEN: the words that
        // arrived after his voice came in were never said, and neither was
        // the held rest; both join the kept cut if his next ask has not yet
        // taken it (src/interruptTurn.js)
        if (this.cutJob === jobId && this.lastInterrupt?.job === jobId) {
          const late = speakableText(unheardRest(spokenText, stream.spokenUpTo), { final: true });
          const rec = this.lastInterrupt.rec;
          this.lastInterrupt = { ...this.lastInterrupt, rec: { ...rec, unsaid: capUnsaid([rec.unsaid, late, job.result.more || ''].filter(Boolean).join(' ')) } };
        }
        if (spokenReveal) {
          // the line still streams while these play: a cut before the commit
          // lands takes the held rest from here (App.captureCut)
          this.replyHeldInAir = String(job.result.more || '');
          // remaining sentences queue with reveal-on-play; the commit rides
          // the queue as a barrier, landing when the last word is spoken
          // (or instantly if he interrupts — resetTtsQueue runs finalizers)
          speakNewSentences(spokenText, true);
          this.queueTtsFinalize(commit);
          // "one thing first" after the answer's last sentence (his 5 Dec
          // order); before the receipt, so the turn covers it
          this.sayFirstThingAfter(turn?.seq, 'answered', { held: answerHeld });
          this.queueTtsFinalize(postTurn); // after the last word, or at once if he cuts in
        } else {
          commit();
          // Flush whatever trails the last sentence-ender; if nothing ever
          // streamed (non-streaming job), this speaks the whole reply.
          if (this.state.voiceSpeak) { speakNewSentences(spokenText, true); this.sayFirstThingAfter(turn?.seq, 'answered', { held: answerHeld }); }
          else { this.endAnswer(turn); this.maybeAutoListen(); }
          postTurn();
        }
      },
      // no answer is coming: "one thing first" may follow the ack, as before
      onError: (msg) => { clearJob(); this.sayFirstThingAfter(turn?.seq, 'failed'); postTurn(); if (this.replyStreaming === jobId) this.replyStreaming = null; this.setState((s) => ({ voiceBusy: false, voiceChat: [...s.voiceChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: 'Error: ' + msg }] })); },
    };
    // back from the background (the app switcher, or the push that said the
    // answer is ready): look NOW and start the poll's clock afresh. The same
    // handlers carry on, so the reply's stream picks up where it was.
    const settle = (fn) => (...a) => { if (this.askPollJob === jobId) this.askPollJob = null; return fn(...a); };
    askHandlers.onReady = settle(askHandlers.onReady);
    askHandlers.onError = settle(askHandlers.onError);
    this.askPollJob = jobId;
    this.askPollRestart = () => { if (this.askPollJob === jobId) this.startPoll('ask', fetchAskJob, askHandlers); };
    this.startPoll('ask', fetchAskJob, askHandlers);
  }
  // visibilitychange → visible and pageshow both land here (componentDidMount)
  pollAskNow() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try { this.askPollRestart?.(); } catch { /* the poll is best-effort */ }
  }

  // ---------- focus blocks (the "Engage next block" timer) ----------
  startFocusBlock(label, minutes) {
    const endsAt = Date.now() + Math.max(5, Math.min(180, minutes)) * 60000;
    const focusSession = { label: label.slice(0, 80), startedAt: Date.now(), endsAt };
    this.setState({ focusSession });
    try { localStorage.setItem('novaos.focus', JSON.stringify(focusSession)); } catch { /* best-effort */ }
  }
  logFocusBlock() {
    const f = this.state.focusSession;
    const conn = getConnection();
    if (!f) return;
    this.dismissFocusBlock();
    if (!conn) { this.toastMsg('Offline — the block ended but could not be journaled'); return; }
    const mins = Math.round((Math.min(Date.now(), f.endsAt) - f.startedAt) / 60000);
    api.addJournalEntry(conn, `Focus block: ${f.label} — ${mins} min.`, null, { category: 'personal', label: 'Focus block' })
      .then(() => { this.toastMsg('Focus block journaled ✓'); this.refreshLiveData(); })
      .catch((e) => this.toastMsg('Could not journal the block: ' + e.message));
  }
  dismissFocusBlock() {
    this.setState({ focusSession: null });
    try { localStorage.removeItem('novaos.focus'); } catch { /* best-effort */ }
  }

  setCalCmd(e) { this.setState({ calCmdText: e.target.value }); }
  // Ask Nova to schedule something in natural language. It only DRAFTS a
  // proposal — the event isn't written until Hayden approves it in the inbox
  // ("always ask first"). The interpret step runs the model, so it takes a beat.
  sendCalendarCommand() {
    const conn = getConnection();
    const text = (this.state.calCmdText || '').trim();
    if (!conn || !text || this.state.calCmdBusy) return;
    this.setState({ calCmdBusy: true });
    api.calendarCommand(conn, text)
      .then((r) => {
        this.setState({ calCmdBusy: false });
        if (r.proposed) {
          this.setState({ calCmdText: '' });
          // one request can produce several drafts ("push X and move Y")
          const n = r.count || 1;
          this.toastMsg(
            (n > 1 ? `Nova drafted ${n} changes — approve them in your inbox` : 'Nova drafted it — approve in your inbox to add it to your calendar')
            + (r.partial ? ` (${r.partial})` : ''),
          );
          this.refreshLiveData();
        } else {
          this.toastMsg(r.reason || "Couldn't turn that into an event");
        }
      })
      .catch((e) => { this.setState({ calCmdBusy: false }); this.toastMsg('Could not reach Nova: ' + e.message); });
  }
  openCalendarView() { this.setState({ calendarViewOpen: true, calendarRangeError: false }); this.loadCalendarRange(); }
  loadCalendarRange() {
    const conn = getConnection();
    if (!conn) return;
    // a fetch failure is an ERROR state, never an empty calendar — "[] on
    // catch" once made a network blip read as an empty fortnight
    api.calendarRange(conn, 14)
      .then(({ events }) => this.setState({ liveCalendarRange: events || [], calendarRangeError: false }))
      .catch(() => this.setState({ liveCalendarRange: null, calendarRangeError: true }));
  }
  // Manually correct a day's steps (e.g. when the phone automation missed a
  // night). Upserts through the normal health path and re-pulls the week.
  saveStepEdit() {
    const conn = getConnection();
    const date = this.state.stepEditDate;
    const steps = Math.round(Number(this.state.stepEditValue));
    const weight = parseFloat(this.state.stepEditWeight);
    const hasWeight = !Number.isNaN(weight) && weight > 0;
    const hasSteps = !Number.isNaN(steps) && steps >= 0 && this.state.stepEditValue !== '';
    if (!conn || !date || (!hasSteps && !hasWeight)) { this.toastMsg('Enter a step count or a bodyweight'); return; }
    const metrics = {};
    if (hasSteps) metrics.steps = steps;
    if (hasWeight) metrics.weightKg = weight; // manual bodyweight logging — the Shortcut fills this automatically once Body Mass is added
    api.saveHealthDay(conn, date, metrics)
      // no days override — the server's 14-day default matches the weight
      // view/trend window; a 7-day refetch here used to truncate it
      .then(() => api.healthData(conn))
      .then((r) => { this.setState({ liveHealthDays: r.days.length ? r.days : null, stepEditDate: null, stepEditValue: '', stepEditWeight: '' }); this.toastMsg(`${date} saved ✓`); })
      .catch((e) => {
        if (isOfflineError(e)) {
          this.setState({ stepEditDate: null, stepEditValue: '', stepEditWeight: '' });
          this.enqueueOutbox('healthDay', `${date} steps/weight`, { date, metrics }); // day-file upsert — replay-safe
          return;
        }
        this.toastMsg('Could not save: ' + e.message);
      });
  }
  restoreBackupNow(backupRel) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ restoreConfirm: null });
    api.guardianRestore(conn, backupRel).then(({ file }) => {
      this.toastMsg(`Restored ${file} — undo is in the Inbox history`);
      this.loadBackups();
      this.refreshInbox();
      this.refreshLiveData();
    }).catch((e) => this.toastMsg('Restore failed: ' + e.message));
  }
  guardianExportNow() {
    const conn = getConnection();
    if (!conn || this.state.guardianBusy) return;
    this.setState({ guardianBusy: true });
    api.guardianExport(conn).then(({ dest }) => {
      this.setState({ guardianBusy: false });
      api.guardian(conn).then((g) => this.setState({ liveGuardian: g })).catch(() => {});
      this.toastMsg('Exported to ' + dest);
    }).catch((e) => {
      this.setState({ guardianBusy: false });
      this.toastMsg('Export failed: ' + e.message);
    });
  }
  guardianReportNow() {
    const conn = getConnection();
    if (!conn || this.state.guardianBusy) return;
    this.setState({ guardianBusy: true });
    api.guardianReport(conn).then((res) => {
      this.setState({ guardianBusy: false });
      if (res.skipped) this.toastMsg('This month’s Guardian report is already on the rails');
      else { this.toastMsg('Guardian report drafted — waiting in the Inbox'); this.refreshInbox(); }
    }).catch((e) => {
      this.setState({ guardianBusy: false });
      this.toastMsg('Report failed: ' + e.message);
    });
  }
  runCompostNow() {
    const conn = getConnection();
    if (!conn || this.state.compostBusy) return;
    this.setState({ compostBusy: true });
    api.compostRun(conn).then((data) => {
      this.setState({ compostBusy: false, liveCompost: data });
      this.toastMsg(data.proposals.length ? `Compost pass done — ${data.proposals.length} proposal${data.proposals.length === 1 ? '' : 's'}` : 'Compost pass done — the vault is tidy');
    }).catch((e) => {
      this.setState({ compostBusy: false });
      this.toastMsg('Compost run failed: ' + e.message);
    });
  }
  compostAction(id, kind) {
    const conn = getConnection();
    if (!conn) return;
    this.setState((s) => ({ compostActionBusy: { ...s.compostActionBusy, [id]: true } }));
    const fn = kind === 'accept' ? api.compostAccept : api.compostDismiss;
    fn(conn, id).then((res) => {
      this.setState((s) => ({
        compostActionBusy: { ...s.compostActionBusy, [id]: false },
        liveCompost: s.liveCompost
          ? { ...s.liveCompost, proposals: s.liveCompost.proposals.map((p) => (p.id === id ? res.proposal : p)) }
          : s.liveCompost,
      }));
      if (kind === 'accept') { this.refreshInbox(); this.toastMsg('Done ✓ — ' + (res.record?.destination || res.proposal.title)); }
    }).catch((e) => {
      this.setState((s) => ({ compostActionBusy: { ...s.compostActionBusy, [id]: false } }));
      this.toastMsg('Could not apply: ' + e.message);
    });
  }
  // THE COMMITMENT FINDER — promises he made in writing and never closed.
  // Same two verbs as compost, against its own store; accepting writes one
  // undoable to-do server-side, so the client only has to refresh the inbox.
  runCommitmentsNow() {
    const conn = getConnection();
    if (!conn || this.state.commitmentsBusy) return;
    this.setState({ commitmentsBusy: true });
    api.commitmentsRun(conn).then((data) => {
      this.setState({ commitmentsBusy: false, liveCommitments: data });
      const n = data.proposals.length;
      this.toastMsg(n ? `${n} open promise${n === 1 ? '' : 's'} found` : 'Nothing left open — every promise is closed or tracked');
    }).catch((e) => {
      this.setState({ commitmentsBusy: false });
      this.toastMsg('Commitment scan failed: ' + e.message);
    });
  }
  commitmentAction(id, kind) {
    const conn = getConnection();
    if (!conn) return;
    this.setState((s) => ({ commitmentActionBusy: { ...s.commitmentActionBusy, [id]: true } }));
    const fn = kind === 'accept' ? api.commitmentAccept : api.commitmentDismiss;
    fn(conn, id).then((res) => {
      this.setState((s) => ({
        commitmentActionBusy: { ...s.commitmentActionBusy, [id]: false },
        liveCommitments: s.liveCommitments
          ? { ...s.liveCommitments, proposals: s.liveCommitments.proposals.map((p) => (p.id === id ? res.proposal : p)) }
          : s.liveCommitments,
      }));
      if (kind === 'accept') { this.refreshInbox(); this.refreshTodos?.(); this.toastMsg('Done ✓ — ' + (res.record?.destination || res.proposal.title)); }
    }).catch((e) => {
      this.setState((s) => ({ commitmentActionBusy: { ...s.commitmentActionBusy, [id]: false } }));
      this.toastMsg('Could not apply: ' + e.message);
    });
  }
  // The console is derived on every call, so it is re-read rather than cached
  refreshInstruments() {
    const conn = getConnection();
    if (!conn || this.state.instrumentsBusy) return;
    this.setState({ instrumentsBusy: true, instrumentsError: null });
    api.instruments(conn)
      .then((r) => this.setState({ liveInstruments: r, instrumentsBusy: false }))
      .catch((e) => this.setState({ instrumentsBusy: false, instrumentsError: e.message }));
  }
  setLibraryView(view) {
    try { localStorage.setItem('novaos.libraryView', view); } catch { /* best effort */ }
    this.setState({ libraryView: view });
  }
  startSpar() {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    if (this.state.sparBusy) return;
    const target = { repo: 'Nova OS', vault: 'the Vault', atlas: 'Science Atlas', wren: 'Wren' }[this.state.codeWorkspace] || this.state.codeWorkspace;
    const sentAt = Date.now();
    this.setState((s) => ({ sparBusy: true, sparBusyAt: sentAt, codeChat: [...s.codeChat, { at: sentAt, who: 'system', text: `The Breaker is reading ${target}. It changes nothing.` }] }));
    const focus = [...this.state.codeChat].reverse().find((m) => m.who === 'you')?.text || '';
    api.sparStart(conn, this.state.codeWorkspace, focus).then(({ jobId }) => {
      rememberCodeRun('spar', { jobId, sentAt });
      this.pollSparRun(jobId, { sentAt });
    }).catch((e) => {
      this.setState((s) => ({ sparBusy: false, codeChat: [...s.codeChat, { at: Date.now(), who: 'system', text: 'Breaker failed: ' + e.message }] }));
    });
  }
  // QUICK CAPTURE (18 Oct 2026, mockup 103): one box for anything. A long-form
  // video or podcast episode gets the full read by itself (his ask: a Diary of
  // a CEO episode is transcribed, woven into the vault and connected); a reel,
  // a short or a page goes through the link lanes; words are sorted, code first.
  quickCapture(source = 'text', said) {
    const t = String((typeof said === 'string' && said) || this.state.inboxInput || '').trim();
    if (!t) return;
    // the Wishlist chip: one link marked for his Wishlist skips the link lanes
    const dest = wishChip(t, this.state.qcWish).dest;
    const r = dest ? { ok: false } : readLink(t);
    if (r.ok) {
      if (/open\.spotify\.com/i.test(r.url)) { this.setState({ qcError: "Spotify episodes can't be read. Paste the YouTube or Apple Podcasts link for that episode." }); return; }
      if (isLongForm(r.url)) {
        this.beginIngestJob(null, r.url);
        this.setState((s) => ({ inboxInput: '', qcError: null, inboxVideoSent: [{ at: Date.now(), url: r.url, host: r.host, mode: 'deep', kind: null }, ...s.inboxVideoSent].slice(0, 3) }));
        return;
      }
    }
    this.setState({ qcError: null, qcWish: false });
    this.captureToInbox(t, source, dest);
  }
  // ---- PROOF THAT A CAPTURE LANDED (mockup 146) ----
  // a recipe a capture saved, into one of his rotation slots: the server
  // files it on the inbox rails (with its own Undo) through the rotation's
  // own write, which refuses a recipe whose macros are not set, plainly
  addCaptureToRotation(recordId, slot) {
    const conn = getConnection();
    if (!conn || this.state.qcReceiptBusy?.[recordId]) return;
    haptic('tick');
    const setBusy = (on, error = null) => this.setState((s) => ({ qcReceiptBusy: { ...s.qcReceiptBusy, [recordId]: on }, qcReceiptError: { ...s.qcReceiptError, [recordId]: error } }));
    setBusy(true);
    api.inboxRotation(conn, recordId, slot).then((r) => {
      haptic('commit');
      setBusy(false);
      this.setState({ qcRotate: null, ...(r?.rotation ? { liveRotation: r.rotation } : {}) });
      this.refreshInbox();
    }).catch((e) => setBusy(false, e.message));
  }
  // "Count its macros": the recipe opens with its editor, which counts its
  // lines against his labels (mockup 141)
  countCaptureMacros(recipeId) {
    const r = (this.state.liveRecipes || []).find((x) => x.id === recipeId);
    this.openRecipe(recipeId);
    if (!r) return;
    const lines = (r.ingredients || []).map((i) => (typeof i === 'string' ? i : (i.qty ? `${i.qty} ${i.name}` : i.name))).filter(Boolean);
    this.startRecipeEdit({ recipeId, ingredients: lines, method: r.method || [], macros: r.macros || null, servings: Number(r.servings) > 0 ? Number(r.servings) : 1, pending: !r.macros });
  }
  // a recipe link that could not be read, kept as a note with its Undo
  keepCaptureAsLink(recordId) {
    const conn = getConnection();
    if (!conn || this.state.qcReceiptBusy?.[recordId]) return;
    haptic('tick');
    this.setState((s) => ({ qcReceiptBusy: { ...s.qcReceiptBusy, [recordId]: true } }));
    api.inboxKeepLink(conn, recordId)
      .then(() => this.setState((s) => ({ qcReceiptBusy: { ...s.qcReceiptBusy, [recordId]: false }, qcReceiptError: { ...s.qcReceiptError, [recordId]: null } })))
      .catch((e) => this.setState((s) => ({ qcReceiptBusy: { ...s.qcReceiptBusy, [recordId]: false }, qcReceiptError: { ...s.qcReceiptError, [recordId]: e.message } })))
      .finally(() => this.refreshInbox());
  }
  // A RECIPE HE SHARED FROM ANOTHER APP, SAVED (frame 5): on the next open
  // the receipt drops from the island once per record (remembered as the
  // alert ids are), for about seven seconds; the full receipt stays at the
  // top of the Inbox. Its recipe and photo are read in first.
  captureShownSet() {
    if (!this.captureShown) {
      try { this.captureShown = new Set(JSON.parse(localStorage.getItem('novaos.captureShown') || '[]')); } catch { this.captureShown = new Set(); }
    }
    return this.captureShown;
  }
  dropCaptureReceipts(inbox) {
    if (this.state.demoMode) return;
    const items = inbox?.items || [];
    const byId = new Map(items.map((r) => [r.id, r]));
    const shown = this.captureShownSet();
    // a receipt drawn in Quick Capture this visit needs no island
    const here = new Set(this.state.qcRecent || []);
    const due = items.filter((r) => !here.has(r.id) && islandReceiptDue(r, byId.get(r.receipt?.cardId) || null, shown));
    if (!due.length) return;
    const r = due[0];
    for (const d of due) shown.add(d.id);
    try { localStorage.setItem('novaos.captureShown', JSON.stringify([...shown].slice(-60))); } catch { /* best-effort */ }
    const recipeId = r.receipt.recipeId;
    const conn = getConnection();
    if (conn && !(this.state.liveRecipes || []).some((x) => x.id === recipeId)) {
      api.recipes(conn).then((d) => { if (d?.recipes?.length) { this.setState({ liveRecipes: d.recipes }); this.refreshRecipePhotos(d.recipes); } }).catch(() => {});
    }
    notify({
      id: `capture:${r.id}`,
      duration: ISLAND_RECEIPT_MS,
      card: {
        label: 'RECIPE SAVED',
        what: r.receipt.name,
        where: sharedLine(r),
        actions: [
          { label: 'Add to the rotation', tone: 'fill', run: () => { this.setState((s) => ({ qcRecent: [r.id, ...s.qcRecent.filter((x) => x !== r.id)].slice(0, 5), qcRotate: r.id })); this.navigate('inbox'); } },
          { label: 'Open', run: () => this.openRecipe(recipeId) },
          { label: 'Undo', tone: 'undo', run: () => this.inboxAction(r.receipt.cardId, 'undo') },
        ],
        onAction: (a) => a?.run?.(),
      },
    });
  }
  // a recipe receipt this visit that has just saved: its recipe, photo and
  // the rotation are read in, so the hero shows the real dish
  landCaptureRecipes(inbox) {
    const conn = getConnection();
    if (!conn) return;
    const recent = new Set(this.state.qcRecent || []);
    const ids = (inbox?.items || []).filter((r) => recent.has(r.id) && r.kind === 'recipe-video' && r.receipt?.saved && r.receipt.recipeId).map((r) => r.receipt.recipeId);
    const missing = ids.filter((id) => !(this.state.liveRecipes || []).some((x) => x.id === id) && !(this.capLanded ||= new Set()).has(id));
    if (!missing.length) return;
    missing.forEach((id) => this.capLanded.add(id));
    api.recipes(conn).then((d) => { if (d?.recipes?.length) { this.setState({ liveRecipes: d.recipes }); this.refreshRecipePhotos(d.recipes); } }).catch(() => {});
    api.rotation(conn).then((rot) => this.setState({ liveRotation: rot })).catch(() => {});
  }
  // a history level, so the back swipe closes the sheet, not the tab
  openCaptureTag(id) {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay !== 'qctag') window.history.pushState({ novaDepth: depthOf(window.history.state) + 1, novaOverlay: 'qctag' }, '');
    this.setState({ qcSheetId: id, qcDetail: '', qcError: null });
  }
  closeCaptureTag() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'qctag') { this.afterPop(() => this.setState({ qcSheetId: null, qcDetail: '' })); window.history.back(); return; }
    this.setState({ qcSheetId: null, qcDetail: '' });
  }
  captureTagFromHistory() {
    const onEntry = typeof window !== 'undefined' && window.history.state?.novaOverlay === 'qctag';
    return !onEntry && this.state.qcSheetId ? { qcSheetId: null, qcDetail: '' } : {};
  }
  rerouteCapture(route) {
    const conn = getConnection();
    const id = this.state.qcSheetId;
    const detail = this.state.qcDetail.trim();
    if (!conn || !id || this.state.qcBusy || (!route && !detail)) return;
    haptic('tick');
    this.setState({ qcBusy: true, qcError: null });
    api.inboxReroute(conn, id, route, detail).then(() => {
      this.setState({ qcBusy: false });
      this.closeCaptureTag();
      this.refreshInbox();
    }).catch((e) => this.setState({ qcBusy: false, qcError: e.message }));
  }
  // HIS NOTION WISHLIST: a tap on an add's open question (category, colour or
  // size) writes it to the Notion row; the refresh drops the answered question
  answerWishlist(recordId, field, value) {
    const conn = getConnection();
    if (!conn || this.state.qcBusy) return;
    haptic('tick');
    this.setState({ qcBusy: true, qcError: null });
    api.wishlistAnswer(conn, recordId, field, value).then(() => {
      // the Nova thread's receipt reads this until the Inbox refresh lands
      this.setState((s) => ({ qcBusy: false, wishlistAnswered: { ...(s.wishlistAnswered || {}), [recordId]: [...((s.wishlistAnswered || {})[recordId] || []), field] } }));
      this.refreshInbox();
    }).catch((e) => { this.setState({ qcBusy: false, qcError: e.message }); if (this.state.screen !== 'inbox') this.toastMsg(`The Wishlist did not change: ${e.message}`); });
  }
  captureToInbox(text, source = 'text', dest = null) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    const t = (text || '').trim();
    if (!t) return;
    // OPTIMISTIC. The words are his — only the ROUTING is a model call, so the
    // card goes on the board in the same frame as "Nova is routing this…"
    // rather than after a round trip. The refresh below replaces the whole list
    // with the server's, which is what cleans the provisional row up: it simply
    // is not in what comes back.
    const localId = `local-${Date.now()}`;
    const provisional = {
      id: localId, kind: null, text: t, status: 'classifying',
      source, mode: this.state.inboxMode, createdAt: new Date().toISOString(),
      pendingLocally: true,
    };
    haptic('tick');
    this.noteLocalWrite('inbox');
    this.setState((st) => ({
      inboxCaptureBusy: true,
      inboxInput: '',
      liveInbox: st.liveInbox
        ? { ...st.liveInbox, items: [provisional, ...(st.liveInbox.items || [])] }
        : st.liveInbox,
    }));
    const dropProvisional = () => this.setState((st) => ({
      liveInbox: st.liveInbox
        ? { ...st.liveInbox, items: (st.liveInbox.items || []).filter((r) => r.id !== localId) }
        : st.liveInbox,
    }));
    const idemKey = newIdempotencyKey('capture');
    withIdempotencyKey(idemKey, () => api.inboxCapture(conn, t, this.state.inboxMode, source, dest)).then(({ id }) => {
      this.setState((st) => ({ qcRecent: [id, ...st.qcRecent.filter((x) => x !== id)].slice(0, 5) }));
      this.refreshInbox();
      this.startPoll('inboxCapture:' + id, () => api.inboxItem(conn, id), {
        intervalMs: 1500,
        onReady: ({ record }) => {
          this.setState({ inboxCaptureBusy: false });
          this.refreshInbox();
          if (record.status === 'filed') this.toastMsg('Filed ✓ — ' + record.destination);
          else if (record.status === 'pending') this.toastMsg('Needs your call — waiting in the Inbox');
        },
        onError: (msg) => {
          this.setState({ inboxCaptureBusy: false });
          this.refreshInbox();
          this.toastMsg('Capture failed: ' + msg);
        },
      });
    }).catch((e) => {
      // the card came back off the board — it was never real
      dropProvisional();
      this.setState({ inboxCaptureBusy: false });
      if (isOfflineError(e)) { this.enqueueOutbox('capture', t, { text: t, mode: this.state.inboxMode, source, dest }, idemKey); return; }
      this.toastFail('Capture failed: ' + e.message);
    });
  }
  // WAS IT READ (audit #4). Three seconds on the screen an auto-delivered record
  // lands on, with the page in front of him, and it takes its one stamp. Never
  // optimistic and never a toast: a measure must not be felt.
  armReadSignal() {
    clearTimeout(this.readTimer);
    if (!unreadOnScreen(this.state.screen, this.state.liveInbox?.items).length) return;
    this.readTimer = setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      this.markRead(unreadOnScreen(this.state.screen, this.state.liveInbox?.items));
    }, READ_MS + 40);
  }
  markRead(list) {
    const conn = getConnection();
    if (!conn || !list?.length || this.state.connectionStatus === 'demo') return;
    this.readSent ||= new Set();
    for (const { id, via } of list) {
      if (this.readSent.has(id)) continue;
      this.readSent.add(id);
      api.inboxSeen(conn, id, true, via).catch(() => { this.readSent.delete(id); });
    }
  }
  // SEEN — the third verb. Optimistic (it is metadata, not a filing, and the
  // server's record replaces it a moment later); the record stays pending.
  inboxSeen(id, seen = true) {
    const conn = getConnection();
    if (!conn || !this.state.liveInbox?.items) return;
    const stamp = seen ? new Date().toISOString() : null;
    const patch = (items) => items.map((r) => (r.id === id ? { ...r, seenAt: stamp } : r));
    this.setState((s) => ({ liveInbox: s.liveInbox ? { ...s.liveInbox, items: patch(s.liveInbox.items) } : s.liveInbox }));
    api.inboxSeen(conn, id, seen).then(({ record }) => {
      this.setState((s) => ({ liveInbox: s.liveInbox ? { ...s.liveInbox, items: s.liveInbox.items.map((r) => (r.id === id ? record : r)) } : s.liveInbox }));
    }).catch((e) => {
      this.setState((s) => ({ liveInbox: s.liveInbox ? { ...s.liveInbox, items: s.liveInbox.items.map((r) => (r.id === id ? { ...r, seenAt: seen ? null : r.seenAt } : r)) } : s.liveInbox }));
      this.toastMsg(`Couldn't mark it seen — ${e.message}`);
    });
  }

  // HIS TAP: a project's video Nova flagged, also into his library. Never
  // optimistic (it writes his library): the tick turns green only when the
  // server's new record is back; that record carries its own Undo.
  fileProjectWatchToLibrary(id) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect to your Mac first'); return; }
    const key = `lib:${id}`;
    this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [key]: true } }));
    api.inboxFileToLibrary(conn, id)
      .then(({ record }) => { haptic('commit'); this.toastMsg(`In your library: ${record?.destination || 'filed'}`); })
      .catch((e) => this.toastMsg(e.message || 'That did not file'))
      .finally(() => { this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [key]: false } })); this.refreshInbox(); });
  }
  inboxAction(id, kind, reason) {
    const conn = getConnection();
    if (!conn) return;
    const fn = kind === 'approve' ? api.inboxApprove : kind === 'discard' ? api.inboxDiscard : kind === 'retry' ? api.inboxRetry : kind === 'reopen' ? api.inboxReopen : api.inboxUndo;
    // OPTIMISTIC for approve/discard — the two that are "the daily action".
    // The row leaves the pending list in the same frame; the server's real
    // record (with its destination and undo data) replaces this a moment
    // later. Deliberately NOT optimistic for retry/undo: retry is a dispatch
    // whose outcome is genuinely unknown until it runs, and undo must never
    // claim to have reverted a vault write before the server says it did.
    //
    // The optimistic record carries NO undoData and NO destination — those
    // are receipts, and a receipt for something that hasn't happened is the
    // one lie this codebase must never tell. The UI reads them as absent
    // until the server's record lands.
    const previousInbox = this.state.liveInbox;
    if ((kind === 'approve' || kind === 'discard') && previousInbox?.items) {
      haptic('tick');
      this.noteLocalWrite('inbox');
      const optimisticStatus = kind === 'approve' ? 'filed' : 'discarded';
      // ACTED OUT (finding 13): the card is marked leaving first, so the
      // screen can play its fall in the verdict's colour; the status swap
      // that removes it from the pending list follows one beat later
      // (src/inboxLeave.js), or at once under reduced motion.
      const items = previousInbox.items.map((r) => (r.id === id ? { ...r, status: optimisticStatus, pendingLocally: true } : r));
      const swap = () => this.setState((s) => ({
        inboxLeaving: Object.fromEntries(Object.entries(s.inboxLeaving || {}).filter(([k]) => k !== id)),
        liveInbox: { items, pendingCount: items.filter((r) => r.status === 'pending').length },
      }));
      const wait = leaveMs(prefersReducedMotion());
      if (wait > 0) {
        this.setState((s) => ({ inboxLeaving: { ...(s.inboxLeaving || {}), [id]: kind } }));
        setTimeout(swap, wait);
      } else {
        swap();
      }
    }
    this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [id]: true } }));
    (kind === 'discard' ? api.inboxDiscard(conn, id, reason) : fn(conn, id)).then(({ record }) => {
      this.noteLocalWrite('inbox');
      this.setState((s) => ({
        inboxActionBusy: { ...s.inboxActionBusy, [id]: false },
        liveInbox: s.liveInbox
          ? { items: s.liveInbox.items.map((r) => (r.id === id ? record : r)), pendingCount: s.liveInbox.items.map((r) => (r.id === id ? record : r)).filter((r) => r.status === 'pending').length }
          : s.liveInbox,
      }));
      if (kind === 'approve') this.toastMsg('Filed ✓ — ' + record.destination);
      else if (kind === 'discard') { /* the card leaving is the receipt — no toast */ }
      else if (kind === 'retry') {
        this.toastMsg('Retrying — Nova is running this again…');
        // a plan's failed step running again: its new report comes back to
        // the conversation, as the first run's did
        if (record?.kind === 'plan') this.watchPlanRun(id);
      }
      else if (kind === 'reopen') this.toastMsg('Asked again: it is back in your inbox');
      else this.toastMsg('Undone ✓ — ' + (record.undoSummary || 'reverted'));
    }).catch((e) => {
      // Put the row back exactly where it was — an optimistic approve that
      // failed must return to pending, not sit in history looking filed.
      this.setState((s) => ({
        inboxActionBusy: { ...s.inboxActionBusy, [id]: false },
        liveInbox: previousInbox || s.liveInbox,
      }));
      this.toastFail(kind === 'undo' ? 'Could not undo: ' + e.message : 'Action failed: ' + e.message);
      this.refreshInbox(); // and re-sync, so the truth wins over both guesses
    });
  }
  // The scheduled-lane half of the model-choice gate: Pattern Scout/Distill
  // raised a pending 'model-choice' card instead of running when their
  // weekly cron fired — this is what actually runs the week's job.
  pickModelChoice(id, model) {
    const conn = getConnection();
    if (!conn) return;
    this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [id]: true } }));
    api.inboxModelChoice(conn, id, model).then(({ record }) => {
      this.setState((s) => ({
        inboxActionBusy: { ...s.inboxActionBusy, [id]: false },
        liveInbox: s.liveInbox
          ? { items: s.liveInbox.items.map((r) => (r.id === id ? record : r)), pendingCount: s.liveInbox.items.map((r) => (r.id === id ? record : r)).filter((r) => r.status === 'pending').length }
          : s.liveInbox,
      }));
      if (record.status === 'error') this.toastMsg("Couldn't start it: " + record.error);
      else this.toastMsg(`Running on ${model === 'opus' ? 'Opus' : 'Sonnet'} — it'll land in your Inbox when it's done.`);
    }).catch((e) => {
      this.setState((s) => ({ inboxActionBusy: { ...s.inboxActionBusy, [id]: false } }));
      this.toastMsg('Could not start it: ' + e.message);
      this.refreshInbox();
    });
  }

  // ---------- galaxy ----------
  buildGalaxy(w, h) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    const graph = this.state.liveGraph;
    if (graph && graph.nodes.length) {
      // Real vault graph: every page a star, wikilinks as constellation lines.
      // Capped so a huge vault stays renderable on a phone canvas (the stats
      // label says so when the cap bites). Positions come from a seeded force
      // layout run ONCE here (src/galaxyLayout.js) — clusters, hubs and fringe
      // orphans emerge instead of a random ring; stars are sized by their
      // link count, so a hub reads as a hub.
      const nodes = graph.nodes.slice(0, GALAXY_MAX_NODES);
      this.gLinks = graph.links.filter(([a, b]) => a < nodes.length && b < nodes.length);
      const laid = forceLayout(nodes.length, this.gLinks, { width: w, height: h, seed: nodes.length * 31 + this.gLinks.length });
      const deg = degrees(nodes.length, this.gLinks);
      const base = nodes.length > 120 ? 2.4 : 3.8;
      this.gNodes = nodes.map((n, i) => {
        const type = (n.type || 'note').toLowerCase();
        return {
          label: n.title, type, desc: `${type} · ${(n.date || '').slice(0, 10)} · ${deg[i]} link${deg[i] === 1 ? '' : 's'}`, target: 'note:' + n.id,
          color: NOTE_TYPE_COLOR[type] || '#ece5da',
          bx: laid[i].x, by: laid[i].y, deg: deg[i], id: n.id, date: n.date || null,
          ph: rnd(0, 6.28), sp: rnd(.3, .8), r: base + Math.min(6, Math.sqrt(deg[i]) * 1.1) + rnd(0, .6),
        };
      });
    } else {
      const types = { note: '#ece5da', podcast: '#8a6ad1', recipe: '#d8b573', training: '#5aa87c', agent: '#6be5f5', idea: '#e08f6f' };
      this.gNodes = galaxyNamed.map((n, i) => {
        const ang = (i / galaxyNamed.length) * Math.PI * 2 + rnd(-.4, .4);
        const rad = rnd(.16, .4) * Math.min(w, h);
        return { label: n[0], type: n[1], desc: n[2], target: n[3], color: types[n[1]], bx: w / 2 + Math.cos(ang) * rad * (w / h), by: h / 2 + Math.sin(ang) * rad, ph: rnd(0, 6.28), sp: rnd(.3, .8), r: rnd(4, 6.5) };
      });
      this.gLinks = galaxyLinks;
    }
    this.gDust = Array.from({ length: 130 }, () => ({ x: rnd(0, w), y: rnd(0, h), r: rnd(.4, 1.4), ph: rnd(0, 6.28), sp: rnd(.5, 1.5) }));
  }
  startGalaxy() {
    if (this.gRaf) return;
    const cv = this.galaxyRef.current; if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    const ctx = cv.getContext('2d');
    this.gBox = { width: w, height: h };
    this.gWarn = (getComputedStyle(cv).getPropertyValue('--nv-warn') || '').trim() || '#e08383';
    if (!this.gNodes) this.buildGalaxy(w, h);
    this.gPos = [];
    // wheel zoom needs preventDefault, which React's passive wheel listener
    // cannot give — so it is a native listener, removed in stopGalaxy
    this.gWheel = (e) => {
      e.preventDefault();
      const r = cv.getBoundingClientRect();
      this.setGalaxyView(zoomAt(this.gView, Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top, this.gBox));
    };
    cv.addEventListener('wheel', this.gWheel, { passive: false });
    const loop = () => {
      // A live-data refresh nulls gNodes to force a rebuild — rebuild inside
      // the frame loop so the swap to fresh graph data is seamless.
      if (!this.gNodes) this.buildGalaxy(w, h);
      const t = performance.now() / 1000;
      const { s, tx, ty } = this.gView;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * tx, dpr * ty); // world → screen: the view
      this.gDust.forEach(d => { ctx.globalAlpha = .25 + .45 * Math.abs(Math.sin(t * d.sp + d.ph)); ctx.fillStyle = '#ece5da'; ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.29); ctx.fill(); });
      ctx.globalAlpha = 1;
      // the wobble rides on the frozen layout — a few pixels, so clusters stay clusters
      const pos = this.gNodes.map(n => ({ x: n.bx + Math.sin(t * n.sp * .5 + n.ph) * 5, y: n.by + Math.cos(t * n.sp * .4 + n.ph) * 4 }));
      this.gPos = pos;
      // SELECTION LIGHTS ITS NEIGHBOURHOOD — the local-graph question ("what
      // does this connect to?") answered in place: its edges and neighbours
      // at full strength, everything else dimmed.
      const selLabel = this.state.galaxySel?.label;
      const selIdx = selLabel ? this.gNodes.findIndex(n => n.label === selLabel) : -1;
      const nbr = new Set();
      if (selIdx >= 0) for (const [a, b] of this.gLinks) { if (a === selIdx) nbr.add(b); else if (b === selIdx) nbr.add(a); }
      // FILTERS AND OVERLAYS — what he asked to see. A legend type that is
      // off fades to a ghost; the recency overlay brightens by the page's
      // own date; the compost overlay lights the candidates and dims the rest.
      const types = this.state.galaxyTypes;
      const typeOn = (n) => !types || types.includes(n.type);
      const overlay = this.state.galaxyOverlay;
      const compost = overlay === 'compost' ? this.galaxyCompostSet() : null;
      const nowMs = Date.now();
      const starAlpha = (n, i) => {
        if (!typeOn(n)) return .08;
        let a = 1;
        if (overlay === 'recency') a *= recencyAlpha(n.date, nowMs);
        if (compost) a *= compost.has(i) ? 1 : .3;
        return a;
      };
      ctx.lineWidth = 1 / s; // hairlines stay hairlines at any zoom
      this.gLinks.forEach(l => {
        const lit = selIdx >= 0 && (l[0] === selIdx || l[1] === selIdx);
        const off = !typeOn(this.gNodes[l[0]]) || !typeOn(this.gNodes[l[1]]);
        ctx.strokeStyle = lit ? this.gNodes[selIdx].color : 'rgba(236,229,218,.13)';
        ctx.globalAlpha = off ? .03 : selIdx >= 0 ? (lit ? .7 : .05) : 1;
        ctx.beginPath(); ctx.moveTo(pos[l[0]].x, pos[l[0]].y); ctx.lineTo(pos[l[1]].x, pos[l[1]].y); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      // Stars grow with zoom, but slowly — linear scaling turned a 3× view
      // into confetti. Screen radius = r × (1 + 0.25·(s−1)), expressed in
      // world units for the transformed context.
      const rs = (n) => (n.r * (1 + 0.25 * (s - 1))) / s;
      const vx0 = -tx / s, vx1 = (w - tx) / s, vy0 = -ty / s, vy1 = (h - ty) / s; // the visible world
      const faintIdx = new Set();
      this.gNodes.forEach((n, i) => {
        const p = pos[i];
        const sel = i === selIdx;
        const isNbr = nbr.has(i);
        const dimmed = selIdx >= 0 && !sel && !isNbr;
        const base = starAlpha(n, i);
        const faint = dimmed || base < .5;
        if (faint) faintIdx.add(i);
        const color = compost && compost.has(i) ? this.gWarn : n.color;
        const rr = rs(n);
        ctx.globalAlpha = base * (dimmed ? .28 : 1);
        ctx.shadowColor = color; ctx.shadowBlur = faint ? 0 : sel ? 26 : 14;
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, sel ? rr + 2 / s : rr, 0, 6.29); ctx.fill();
        ctx.shadowBlur = 0;
        if (!faint) { ctx.globalAlpha = .18 * base; ctx.beginPath(); ctx.arc(p.x, p.y, rr + 9 / s, 0, 6.29); ctx.strokeStyle = color; ctx.stroke(); }
        ctx.globalAlpha = 1;
      });
      // LABELS WITH ROOM. With a real vault (hundreds of stars) labels
      // everywhere are unreadable, and turning them all on past a zoom
      // threshold just made a heap at 3×. So: candidates in order of
      // importance — the selection, its best-connected neighbours, then the
      // hubs on screen (small graphs and zoomed views only) — placed greedily
      // in screen space and skipped when they would overlap one already
      // placed. A zoomed cluster names its hubs; the rest stay stars.
      const byDeg = (a, b) => (this.gNodes[b].deg || 0) - (this.gNodes[a].deg || 0);
      const onScreen = (i) => { const p = pos[i]; return p.x >= vx0 && p.x <= vx1 && p.y >= vy0 && p.y <= vy1; };
      const candidates = [];
      if (selIdx >= 0) { candidates.push(selIdx); [...nbr].sort(byDeg).slice(0, 8).forEach(i => candidates.push(i)); }
      if (this.gNodes.length <= 80 || s >= 1.8) {
        const chosen = new Set(candidates);
        this.gNodes.map((_, i) => i).filter(i => !chosen.has(i) && !faintIdx.has(i) && onScreen(i)).sort(byDeg).slice(0, 40).forEach(i => candidates.push(i));
      }
      ctx.font = `${10 / s}px "JetBrains Mono", monospace`;
      const lineH = 12 / s;
      const placed = [];
      for (const i of candidates) {
        if (!onScreen(i) && i !== selIdx) continue;
        const n = this.gNodes[i], p = pos[i];
        const tw = ctx.measureText(n.label).width;
        // kept inside the visible canvas — a long name near either edge slides in rather than being cut
        const x = Math.max(vx0 + 6 / s, Math.min(vx1 - 6 / s - tw, p.x + rs(n) + 8 / s));
        const y = p.y + 3 / s;
        const rect = { x0: x, y0: y - lineH, x1: x + tw, y1: y + 2 / s };
        if (i !== selIdx && placed.some(q => rect.x0 < q.x1 && rect.x1 > q.x0 && rect.y0 < q.y1 && rect.y1 > q.y0)) continue;
        placed.push(rect);
        ctx.fillStyle = i === selIdx ? '#ece5da' : 'rgba(236,229,218,.6)';
        ctx.fillText(n.label, x, y);
      }
      // THE HUD, in screen space: what the view is doing, said on the canvas
      // itself — no React render per frame.
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = '9.5px "JetBrains Mono", monospace';
      const hud = (text, y) => {
        const tw = ctx.measureText(text).width;
        ctx.fillStyle = 'rgba(6,7,13,.62)'; ctx.beginPath(); ctx.roundRect(10, y - 11, tw + 12, 16, 5); ctx.fill();
        ctx.fillStyle = 'rgba(236,229,218,.55)'; ctx.fillText(text, 16, y);
      };
      let hudY = h - 14;
      if (s > 1.01) { hud(`${s.toFixed(1)}× · DOUBLE-TAP RESETS`, hudY); hudY -= 20; }
      if (overlay === 'recency') hud('RECENCY · BRIGHT = THIS WEEK · DIM = OLD OR UNDATED', hudY);
      if (compost) {
        // a type filter can hide candidates — say so rather than claim they are lit
        const inFilter = types ? [...compost].filter(i => typeOn(this.gNodes[i])).length : compost.size;
        hud(`${compost.size} COMPOST CANDIDATE${compost.size === 1 ? '' : 'S'}${types ? ` · ${inFilter} IN THIS FILTER` : ' LIT'}`, hudY);
      }
      this.gRaf = requestAnimationFrame(loop);
    };
    this.gRaf = requestAnimationFrame(loop);
  }
  stopGalaxy() {
    if (this.gRaf) { cancelAnimationFrame(this.gRaf); this.gRaf = null; }
    const cv = this.galaxyRef.current;
    if (cv && this.gWheel) cv.removeEventListener('wheel', this.gWheel);
    this.gWheel = null;
    this.gPtrs.clear();
  }
  // Which stars the Compost currently proposes to prune — matched by page id,
  // else by title; cached on the identity of both inputs so the frame loop
  // never rebuilds it.
  galaxyCompostSet() {
    const src = this.state.liveCompost;
    if (this.gCompostSrc === src && this.gCompostNodes === this.gNodes) return this.gCompost;
    const open = (src?.proposals || []).filter((p) => p.status === 'open');
    const ids = new Set(open.map((p) => p.data?.noteId).filter(Boolean));
    const titles = new Set(open.map((p) => String(p.title || '').toLowerCase()));
    const set = new Set();
    this.gNodes.forEach((n, i) => { if ((n.id && ids.has(n.id)) || titles.has(String(n.label).toLowerCase())) set.add(i); });
    this.gCompostSrc = src; this.gCompostNodes = this.gNodes; this.gCompost = set;
    return set;
  }
  // ---- the view: pinch-zoom + pan (the arithmetic is galaxyLayout.js's, tested) ----
  setGalaxyView(view) {
    this.gView = view;
    const zoomed = view.s > 1.01;
    if (zoomed !== this.state.galaxyZoomed) this.setState({ galaxyZoomed: zoomed }); // one render per crossing, not per frame
  }
  galaxyResetView() { this.setGalaxyView({ s: 1, tx: 0, ty: 0 }); }
  galaxyPointerDown(e) {
    const r = e.currentTarget.getBoundingClientRect();
    this.gPtrs.set(e.pointerId, { x: e.clientX - r.left, y: e.clientY - r.top });
    if (this.gPtrs.size === 1) { this.gMoved = false; this.gTravel = 0; }
    if (this.gPtrs.size === 2) {
      const [a, b] = [...this.gPtrs.values()];
      this.gPinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: this.gView.s };
    }
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a pointer that does not capture */ }
  }
  galaxyPointerMove(e) {
    const prev = this.gPtrs.get(e.pointerId);
    if (!prev) return;
    const r = e.currentTarget.getBoundingClientRect();
    const cur = { x: e.clientX - r.left, y: e.clientY - r.top };
    this.gPtrs.set(e.pointerId, cur);
    if (this.gPtrs.size === 2 && this.gPinch) {
      const [a, b] = [...this.gPtrs.values()];
      const target = this.gPinch.s * (Math.hypot(a.x - b.x, a.y - b.y) / this.gPinch.dist);
      this.setGalaxyView(zoomAt(this.gView, target / this.gView.s, (a.x + b.x) / 2, (a.y + b.y) / 2, this.gBox));
      this.gMoved = true;
    } else if (this.gPtrs.size === 1) {
      const dx = cur.x - prev.x, dy = cur.y - prev.y;
      this.gTravel += Math.hypot(dx, dy);
      if (this.gTravel > 6) this.gMoved = true; // a drag is not a tap
      if (this.gView.s > 1) this.setGalaxyView(panBy(this.gView, dx, dy, this.gBox));
    }
  }
  galaxyPointerUp(e) {
    this.gPtrs.delete(e.pointerId);
    if (this.gPtrs.size < 2) this.gPinch = null;
    if (this.gPtrs.size === 0 && !this.gMoved) {
      const now = performance.now();
      if (now - (this.gLastTap || 0) < 320 && this.gView.s > 1) { this.galaxyResetView(); this.gSkipClick = true; }
      this.gLastTap = now;
    }
  }

  // ---------- helpers ----------
  // Every toast now drops out of the Dynamic Island (DynamicIsland.jsx). It
  // no longer touches App state: a setState here re-rendered the whole app
  // for a sentence, twice (in, and 3.6s later, out). Tone is read from the
  // sentence by islandCore.toneOf; a caller that knows better passes an object.
  toastMsg(text) {
    // "Coach failed: Offline. Requires Mac connection." says it once, plainly
    if (typeof text === 'string' && text.includes(OFFLINE_MESSAGE)) text = OFFLINE_MESSAGE;
    notify(typeof text === 'object' && text ? text : String(text));
  }
  // AN ANSWER HE IS NOT LOOKING AT. A Claude Code turn runs up to ten
  // minutes, a Coach or Leader answer three; each used to land silently in a
  // chat he had walked away from. When it finishes and he is elsewhere (or the
  // app is in his pocket), the island says so and a tap takes him there. When
  // he is already looking at it, it says nothing — the answer is on screen.
  announceAway({ here, title, text, tone = 'done', go }) {
    if (here && !document.hidden) return;
    // a reply that filed a document carries its token; the island says words
    const message = previewLine(speakableText(String(text ?? ''), { final: true }));
    notify({ title, message, tone, duration: 7000, onPress: go, actions: go ? [{ label: 'Open', run: go }] : [] });
  }
  // THE POCKET (IslandFeed.jsx, server/lib/pocket.js): a live workout checks
  // in while Nova is on screen; if the check-ins stop, the Mac sends ONE
  // lock-screen notification that opens the session again.
  pocketPing(p) {
    const conn = getConnection();
    if (!conn || !p?.key) return;
    api.pocketPing(conn, p).catch(() => { /* the next check-in retries */ });
  }
  // The workout ended: tell the Mac there is nothing to come back to, and take
  // back the lock-screen notice if it already went — a stale "in progress" on
  // the lock screen is a small lie.
  pocketDone(key) {
    const conn = getConnection();
    // ended = no workout left at all (finished or discarded), not merely parked
    const ended = !this.state.workoutSession;
    if (conn) api.pocketDisarm(conn, key, ended).catch(() => { /* it expires with the session */ });
    try {
      navigator.serviceWorker?.ready
        .then((reg) => reg.getNotifications({ tag: 'pocket-workout' }))
        .then((list) => list.forEach((note) => note.close()))
        .catch(() => { /* no worker, nothing to close */ });
    } catch { /* unsupported */ }
  }
  // ONE OPTIMISTIC WRITE, written once. Six places had hand-rolled this shape
  // (the to-do toggle, the inbox approve, the shopping toggle, the food log,
  // the stash, the rotation) and each had to remember all five beats: answer
  // the hand, show the result now, guard against a racing snapshot, let the
  // server's answer win, and put it back honestly if it failed. The seventh
  // hand-rolled copy is where one of those beats gets forgotten.
  //
  // `snapshot` returns a setState patch that restores exactly what was on
  // screen — the caller decides what "before" means, because only it knows.
  optimisticWrite({ tag, snapshot, apply, call, onServer, failMessage, hapticWord = 'tick' }) {
    const conn = getConnection();
    if (!conn) return Promise.resolve();
    const before = snapshot();
    haptic(hapticWord);
    if (tag) this.noteLocalWrite(tag);
    apply();
    return call(conn).then((res) => {
      if (tag) this.noteLocalWrite(tag);
      onServer?.(res);
      return res;
    }).catch((e) => {
      this.setState(before);
      this.toastFail(`${failMessage}: ${e.message}`);
      throw e;
    });
  }
  // THE ACTION DID NOT HAPPEN. Used where an optimistic write is TAKEN BACK —
  // the row flipped under his thumb and is now flipping back. The hand is the
  // sense that was answered first, so it is the sense that has to be told, and
  // `warn` is the one word in the vocabulary that had never once been fired.
  toastFail(text) {
    haptic('warn');
    this.toastMsg(text);
  }
  // ---------- Nova Live: native conversation from the orb ----------
  // Tapping the core toggles the conversation: a second tap ends it, the way
  // pressing the side button twice dismisses Siri. Nothing but the core is
  // ever drawn for it — the words are a long-press away.
  startLiveTalk() {
    if (!getConnection()) {
      // it used to silently navigate to Voice, which reads as "the button
      // did something" when in fact Nova cannot answer at all
      this.toastMsg('Not connected to your Mac — check Settings.');
      this.navigate('settings');
      return;
    }
    if (!this.state.voiceSpeak) this.toastMsg('Spoken replies are OFF — turn them on in Settings → Voice.');
    if (this.state.liveTalkOn) { this.endLiveTalk(); return; }
    this.stopSpeaking();
    this.primeSpeech();
    this.prewarmAsk(); // the process boots while he speaks his first sentence
    this.setState({ liveTalkOn: true, voiceConvMode: true, voiceConvPaused: false, liveInput: '', liveAsk: '', liveReply: '', liveVerdictOffer: null });
  }
  // HOLD THE CORE, AND NOVA IS LISTENING (1 Oct 2026, his words: "Holding
  // the nova core should allow me to capture anything through nova no
  // matter how I speak with it"). Under `summary` the hold on the tab bar's
  // Nova used to raise the capture composer; capture is now something he
  // SAYS to Nova (the capture.add verb, and every other one), so the hold
  // opens the Nova page on its stage (since 29 Oct the foot of the page
  // itself, src/NovaStage.jsx) with the microphone open.
  // The composer is still one tap away, on the Inbox's hint line.
  //
  // The thread registers its focus and its talk when it mounts; a hold from
  // another page leaves the wish here, and the thread takes it the moment it
  // registers (valsNovaThread registerFocus → consumeNovaHold).
  holdNovaCore() {
    if (!getConnection()) {
      this.toastMsg('Not connected to your Mac — check Settings.');
      this.navigate('settings');
      return;
    }
    this.primeSpeech(); // inside the hold, the closest thing to a gesture it has
    this.pendingNovaHold = { at: Date.now() };
    if (this.state.screen === 'voice' && typeof this.novaThreadFocus === 'function') { this.consumeNovaHold(); return; }
    this.navigate('voice');
  }
  consumeNovaHold() {
    const p = this.pendingNovaHold;
    if (!p || typeof this.novaThreadFocus !== 'function') return;
    this.pendingNovaHold = null;
    if (Date.now() - p.at > 5000) return; // a stale wish is not his hold
    this.novaThreadFocus();
    // already listening (a second hold) leaves the mic as it is
    if (!this.state.voiceScreenMic && typeof this.novaThreadTalk === 'function') this.novaThreadTalk();
  }
  // Long-press the core: the transcript pop-up. It also STARTS a conversation
  // if none is running, so holding is a complete gesture on its own.
  toggleLiveText() {
    const open = !this.state.liveTextOpen;
    this.setState({ liveTextOpen: open });
    if (open && !this.state.liveTalkOn && getConnection()) {
      this.primeSpeech();
      this.setState({ liveTalkOn: true, voiceConvMode: true, voiceConvPaused: false });
    }
  }
  // Nova speaking anywhere SHOWS the presence — his ask: "the voice icon
  // popping up on the screen when communicating verbally so I know it's
  // talking". Never on the Voice/Ambient screens, which are already the core.
  showPresenceForSpeech() {
    // The core is ALWAYS on screen now (the tab orb on the phone, the
    // floating core on the Mac) and it animates itself while Nova speaks —
    // so "show the presence" needs no panel, and must never open the text
    // box he asked to keep out of his way. Left as the single hook that
    // marks a conversation live wherever speech starts.
    if (this.state.screen === 'voice' || this.state.screen === 'ambient') return;
    if (!this.state.liveTalkOn) this.setState({ liveTalkOn: true });
  }
  endLiveTalk() {
    this.setState({ liveTalkOn: false, liveTextOpen: false, liveMicOpen: false, voiceConvMode: false, liveInput: '', liveVerdictOffer: null, liveVerdict: null });
    this.stopSpeaking();
  }
  // The reply is scanned for a verdict Nova can SHOW — his ask: the pop-up
  // information card should appear while talking, so the thing being
  // referred to is on screen. Deterministic keyword match; the card itself
  // is still computed by code, never by the model.
  // The rule lives in verdictOffer.js — an evidence card is a reading of his
  // BODY, so it has to be earned by the subject, not by one matching word.
  offerVerdictFor(text, agent) {
    return offerVerdictFor(text, { agent });
  }
  // "Talk it through" on a health insight: the observation becomes a
  // conversation in one tap — the insight text IS the question's subject,
  // so the transcript reads honestly as what he asked.
  // the week's calories card hands Nova the real numbers, so the answer
  // starts from the week as logged (18 Oct 2026, his ask)
  // A BREAK FROM LOGGING (mockup 143). Home's "Taking a break" settles the
  // gap until he next logs: the card folds into a receipt with Undo for 30
  // seconds and nothing asks again. Kept on the phone at once (the offline
  // copy carries liveFuelBreak) and filed through the Outbox, so it holds
  // with no Mac; the next log ends it by itself (src/foodGap.js).
  declareFoodBreak() {
    const g = gapFromState(this.state, localDay(), { targetKcal: this.state.liveRecipeProfile?.targetKcal ?? null });
    if (!g?.lastLog || g.todayLogged) return;
    const brk = { over: g.lastLog.date, at: new Date().toISOString() };
    const prior = this.state.liveFuelBreak || null;
    haptic('commit');
    this.setState({ liveFuelBreak: brk, fuelBreakReceipt: { over: brk.over, at: Date.now(), prior } }, () => this.saveOfflineCopy());
    clearTimeout(this.fuelBreakT);
    this.fuelBreakT = setTimeout(() => this.setState((s) => (s.fuelBreakReceipt?.over === brk.over ? { fuelBreakReceipt: null } : null)), 30000);
    this.enqueueOutbox('fuelBreak', `On a break since ${shortDate(brk.over)}`, { over: brk.over }, null, { quiet: true, silent: true, drain: true });
  }
  undoFoodBreak() {
    const r = this.state.fuelBreakReceipt;
    clearTimeout(this.fuelBreakT);
    haptic('tick');
    const back = r?.prior || null;
    this.setState({ liveFuelBreak: back, fuelBreakReceipt: null }, () => this.saveOfflineCopy());
    this.enqueueOutbox('fuelBreak', back ? `On a break since ${shortDate(back.over)}` : 'Not on a break', { over: back?.over || null }, null, { quiet: true, silent: true, drain: true });
  }
  // "Something's wrong": a conversation with Nova about it, starting from
  // the log's own facts, so the answer begins from what is true
  askAboutFoodGap() {
    const g = gapFromState(this.state, localDay());
    if (!g?.lastLog) return;
    this.navigate('voice');
    this.setState({ liveInput: `Nothing has reached my food log since ${g.sinceLong}${g.lastLog.time ? ` (the last entry was at ${g.lastLog.label.split(', ')[1]})` : ''}, ${g.daysSince} days ago. I think logging may have stopped working. Can you check what is wrong?` }, () => this.sendLiveTalk());
  }
  // THE FIRST LOG BACK (mockup 143 frame 7): when food lands today after a
  // gap, a receipt names the day it follows and keeps Undo. Watched from
  // componentDidUpdate, so a log, a tick, a relog or a queued log all count.
  noteFirstLogBack(prevState) {
    const today = localDay();
    const was = todayFood({ log: prevState.liveFoodLog, rotation: prevState.liveRotation, today });
    if (was.logged || !prevState.liveFoodLog) return;
    const now = todayFood({ log: this.state.liveFoodLog, rotation: this.state.liveRotation, today });
    if (!now.logged) return;
    const g = gapFromState(prevState, today);
    if (!g || !(g.active || g.onBreak) || !g.lastLog) return;
    const first = firstFoodToday(now);
    const rec = { since: g.sinceLong, at: Date.now(), first };
    // one log, one Undo: the island's own "Logged …" for it steps aside
    if (first?.kind === 'entry' && first.entry?.id) dismissIsland(`food-logged:${first.entry.id}`);
    this.setState({ foodBackReceipt: rec });
    clearTimeout(this.foodBackT);
    this.foodBackT = setTimeout(() => this.setState((s) => (s.foodBackReceipt === rec ? { foodBackReceipt: null } : null)), 30000);
  }
  undoFirstLogBack() {
    const r = this.state.foodBackReceipt;
    if (!r?.first) return;
    clearTimeout(this.foodBackT);
    this.setState({ foodBackReceipt: null });
    haptic('tick');
    // silent, as the house's other Undos are: the plate going back to its
    // dashes is the answer, never a second receipt with an Undo of its own
    // the receipt may hold the optimistic row ("pending-…"); by Undo the
    // server has given it a real id, so it is found again by what it is
    const held = r.first.kind === 'entry' ? r.first.entry : null;
    const rows = (this.state.liveFoodLog?.entries || []).filter((x) => !x.pending);
    const kcalOf = (x) => Math.round(Number(x?.macros?.kcal) || 0);
    const e = held && (rows.find((x) => x.id === held.id)
      || (held.pending ? [...rows].reverse().find((x) => x.name === held.name && kcalOf(x) === kcalOf(held)) : null)
      || held);
    const plan = e ? removalFor(e) : { kind: 'untick', slot: r.first.slot, recipeId: r.first.recipeId };
    const rot = this.state.rotationReceipt;
    if (rot && rot.slot === plan.slot && rot.recipeId === plan.recipeId) { clearTimeout(this.rotationReceiptT); this.setState({ rotationReceipt: null }); }
    if (plan.kind === 'untick' && plan.slot && plan.recipeId) { this.tickRotation(plan.slot, plan.recipeId, false, { receipt: false }); return; }
    if (isQueuedId(e?.id)) { this.discardOutboxItem(queuedItemId(e.id)); return; }
    const conn = getConnection();
    if (!conn || !e?.id) return;
    if (e.pending) { this.toastMsg('Still saving that log. Undo it from the log in a moment.'); return; }
    if (this.state.foodLoggedReceipt?.entry?.id === e.id) { clearTimeout(this.foodLoggedT); this.setState({ foodLoggedReceipt: null }); }
    dismissIsland(`food-logged:${e.id}`);
    api.deleteFoodLogEntry(conn, e.id, localDay())
      .then((day) => { this.noteLocalWrite('foodLog'); this.applyFoodLogDayIfShown(day); this.loadFoodHistory(); })
      .catch((err) => this.toastFail('Could not undo that: ' + plainCause(err)));
  }
  askAboutWeekCalories(w) {
    if (!w || w.budget == null) return;
    const days = w.days.filter((d) => d.kcal != null).map((d) => `${d.letter} ${d.kcal}`).join(', ');
    const where = w.over > 0 ? `I am ${w.over} kcal over the week's ${w.budget} budget` : `I have ${w.left} kcal left of the week's ${w.budget} budget, about ${w.perDay} a day`;
    // a day he did not log is said as not logged, so the answer never plans
    // around it as a day he ate nothing (mockup 143)
    const gapDays = w.days.filter((d) => d.state === 'gap').map((d) => d.letter);
    const gaps = gapDays.length ? ` ${gapDays.length === 1 ? 'One day' : `${gapDays.length} days`} (${gapDays.join(', ')}) ${gapDays.length === 1 ? 'was' : 'were'} not logged, so ${gapDays.length === 1 ? 'it is' : 'they are'} left out of the budget, not counted as zero.` : '';
    this.navigate('voice');
    this.setState({ liveInput: `My calories this week: ${days}. ${where}, with ${w.remainingDays} ${w.remainingDays === 1 ? 'day' : 'days'} to go.${gaps} Help me plan the rest of the week.` }, () => this.sendLiveTalk());
  }
  // "Talk it over" on a check-in that moves his numbers (mockup 136): the
  // week's own figures as the question, so the answer starts from them
  talkAboutCheckin(L) {
    const p = L?.next?.proposal;
    if (!p) return;
    const why = (L.reason || []).map((s) => s.t).join('').trim();
    this.navigate('voice');
    this.setState({ liveInput: `Talk me through my Monday check-in. It says: "${L.headline}" ${why} It would take me from ${p.keep} to ${p.kcal} kcal a day. Should I say yes?` }, () => this.sendLiveTalk());
  }
  askAboutInsight(text) {
    if (!text) return;
    this.navigate('voice');
    this.setState({ liveInput: `Talk me through this insight: "${text}" — what does it mean for today, and what's the one thing to do about it?` }, () => this.sendLiveTalk());
  }
  // `said` is the turn's own words, handed over by the dictation hook. State
  // is only the fallback (a typed send, a programmatic one): on the Nova-ears
  // path it is a render behind, and reading it dropped his 25 Sep question.
  //
  // THE SAME NOVA FROM EVERY DOOR (1 Oct 2026, his words: "it doesn't matter
  // … where I speak with it"). This door used to post his words straight to
  // /api/ask and stop there: no yes to a waiting proposal, no gym words, no
  // attachments, no Coach or Leader session, and none of the jobs the chat
  // could start. It was a smaller Nova. Now it runs the one pipeline every
  // conversation door runs (doOrb → askNova → the server's verbs and lanes);
  // the presence keeps only what is its own: the words he said, shown where
  // he said them, and the page the exchange happened on.
  sendLiveTalk(said) {
    const q = (typeof said === 'string' ? said : this.state.liveInput || '').trim();
    const conn = getConnection();
    if (!q || !conn) return;
    if (this.maybeStandDown(q)) return;
    // one turn at a time, as in the thread — but his words are kept, never
    // dropped: they wait in the box, and he is told
    if (this.state.voiceBusy && !this.state.modelChoicePending) {
      this.setState({ liveInput: q });
      this.toastMsg('Nova is still answering — say it again in a moment.');
      return;
    }
    // "Said on Fuel, with the Nova button" (29 Sep, mockup 63 D · 8): the
    // rows of this turn carry the door and the page
    this.presenceTurn = { via: 'presence', on: this.state.screen, at: Date.now() };
    // spoken through the dictation hook, typed through the live text box
    this.spokenInput = typeof said === 'string';
    // doOrb clears the Nova thread's composer; a draft he left there is his
    const draft = this.state.orbInput;
    this.setState({ liveAsk: q, liveInput: '', liveReply: '', liveVerdictOffer: null });
    this.doOrb(q);
    this.presenceTurn = null; // askNova took it synchronously, or nothing did
    if (draft) this.setState({ orbInput: draft });
  }
  // The door a row came in by, for the one turn it belongs to: consumed by
  // the first question row written after a presence send, so a later turn
  // typed in the thread is never mislabelled.
  takePresenceMeta() {
    const m = this.presenceTurn;
    this.presenceTurn = null;
    return m && Date.now() - m.at < 10_000 ? { via: m.via, on: m.on } : null;
  }
  // A turn from the icon that got no answer. The pop-up that used to carry
  // "Error: …" is hidden unless he long-presses, so on its own this failure
  // was silent: he heard nothing and saw nothing. It is said aloud and kept
  // in the voice chat, where the record picks it up.
  // `logged`: the failure is already a row in the voice chat (askNova wrote
  // it), so only the presence's line and the spoken reason are added here.
  liveTalkFailed(msg, { logged = false } = {}) {
    const reason = String(msg || 'the request failed');
    const spoken = /usage limit/i.test(reason) ? reason : "That one didn't get an answer. The reason is in the voice chat.";
    this.setState((s) => ({ voiceBusy: false, liveReply: `Error: ${reason}`, voiceChat: logged ? s.voiceChat : [...s.voiceChat, { at: Date.now(), who: 'system', text: `That didn't get an answer: ${reason}`, via: 'presence', on: this.state.screen }] }));
    if (this.state.voiceSpeak) this.speak(spoken); else this.toastMsg(spoken);
  }
  // ---------- verdict cards (A1) ----------
  openVerdict(kind, of) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend first'); return; }
    this.setState({ verdictBusy: true });
    api.verdict(conn, kind, of)
      .then(({ verdict }) => this.setState({ verdict, verdictBusy: false }))
      .catch((e) => { this.setState({ verdictBusy: false }); this.toastMsg('Could not build that verdict: ' + e.message); });
  }
  // ---------- the front door (C1) ----------
  // The preview is computed LOCALLY from the same rules the server uses, so
  // the lane chip appears as he types with no round-trip (and still works
  // offline); the dispatch itself goes to the server, which owns the lanes.
  routeIntentLocal(text) {
    const raw = String(text || '').trim();
    if (raw.length < 3) return null;
    const urls = raw.match(/https?:\/\/[^\s<>"']+/gi) || [];
    const study = /\b(analyse|analyze|study|research) (this |their |the )?(creator|channel|account|profile|competitor)\b|\bevery video\b/i.test(raw);
    const L = (lane, label, why) => ({ lane, label, why });
    // THE MAC'S OWN HAND (25 Sep 2026, "Clicky") — mirrors server/lib/verbs.js
    // parseMac: at the Mac, a bare "open X" whose X is a site or an address
    // opens in HIS browser on this screen (the verbs fast path), instead of
    // sending Nova's headless browser off to read it. Every other "open"
    // routes exactly as before. One reading of X, shared: src/macTargets.js.
    if (isMacDevice()) {
      const open = bareOpen(raw);
      if (open && webTarget(open.target)) return L('ask', 'ON YOUR MAC', 'opens on this Mac, in your browser');
    }
    // mirror of the server's PAPER_RE — a study aimed at HIS program, before research
    if (/\b(?:(?:this|that|the|a) (?:study|paper|article|trial|meta[- ]analysis|research)\b[\s\S]{0,80}?\b(?:my|his) (?:program|programme|training|block|plan|routine|split)\b|\b(?:apply|bring|take|use) (?:this|that|the) (?:study|paper|article|findings?)\b[\s\S]{0,40}?\b(?:program|programme|training|block|plan|routine)\b|\bwhat (?:would|does|should) (?:this|that|it) (?:change|mean)\b[\s\S]{0,40}?\b(?:my )?(?:program|programme|training|block|plan|routine)\b)/i.test(L) && !/\b(analyse|analyze|study|research) (this |their |the )?(creator|channel|account|profile|competitor|person|guy|team)\b/i.test(L)) return { lane: 'paper', label: 'STUDY → PROGRAM' };
    // mirrors server/lib/intentRouter.js BROWSE_MEDIA_RE (7 Sep 2026): a thing
    // he wants to SEE — "open the Diary of a CEO channel", "show me the latest
    // video", "find the most popular video with X and Y" — goes to the browser
    // hand and is shown live on the glass. "play"/"put on" still opens the
    // Mac's browser directly; a sentence carrying a URL keeps its own lane.
    if (!urls.length && !/^\s*(?:play|put on)\b/i.test(raw)
      && /\b(?:open(?: up)?|show me|find(?: me)?|search(?: for)?|look up|bring up)\b[\s\S]{0,80}?\b(?:youtube|channel|videos?|episodes?|podcasts?|clips?|website|site|page)\b/i.test(raw)) {
      return L('browse', 'BROWSER', 'something to be shown — Nova opens its own browser and you watch it work on your screen');
    }
    // mirrors server/lib/intentRouter.js BROWSE_RE — an explicit instruction
    // to USE a browser, checked before the url→research fallback
    if (/\b(?:go to|open)\s+(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|com\.au|co\.uk|org|net|io|co|au)\b)|\b(?:in|on|using)\s+(?:the|my)\s+browser\b|\bbrowse\s+(?:to|for)\b|\bfill\s+(?:in|out)\b|\bcheck\s+(?:my|the)\s+(?:order|booking|reservation|delivery|account|balance)\b|\blog\s?in\s+to\b/i.test(raw)) {
      return L('browse', 'BROWSER', "Nova opens its own Chrome — and stops before anything that buys, sends or deletes");
    }
    if (urls.length) {
      const u = urls[0];
      const channel = /youtube\.com\/(@|c\/|channel\/|user\/)|tiktok\.com\/@[^/]+\/?$/i.test(u) && !/watch\?v=|youtu\.be\/|\/reel\/|\/shorts\//i.test(u);
      if (study || channel || urls.length > 1) return L('study', 'STUDY', 'a body of work — Nova enumerates it, then compares');
      // A RECIPE — a reel he asks to keep, or a recipe page (1 Oct). Not a
      // mirror: src/linkKind.js is the SAME module the server's router reads,
      // so this chip can no longer say WATCH over a recipe the server imports.
      const prose = raw.replace(/https?:\/\/[^\s<>"']+/gi, ' ').trim();
      const link = classifyLink(u, prose);
      if (link.kind === 'recipe-reel' || (link.kind === 'recipe-page' && (RECIPE_WORDS_RE.test(prose) || !prose.replace(/[\s:—–-]+/g, '')))) {
        return L('recipe', 'RECIPE', 'a recipe — Nova reads it into your recipe collection');
      }
      if (/(youtube\.com|youtu\.be|vimeo|tiktok|instagram|twitch|x\.com|twitter)/i.test(u) && /watch\?v=|youtu\.be\/|\/reel\/|\/shorts\/|\/video\/|\/p\/|\/status\//i.test(u)) {
        // mirrors server/lib/intentRouter.js WEAVE_RE — "watch and analyse
        // fully" is the deep vault weave, reachable by words since the Inbox
        // button went (Phase 4, 5 Sep)
        if (/\b(weave|into (my|the) vault|every (concept|idea|person)|deep[- ]?dive|full (breakdown|analysis)|analy[sz]e (this |it |the video )?(fully|deeply|in depth|properly)|add (this|it) to (my|the) vault)\b/i.test(raw)) {
          return L('weave', 'WEAVE INTO VAULT', 'a video to weave into the vault — transcript, then every concept and person as draft pages for review');
        }
        return L('watch', 'WATCH', 'a video — the Watcher pulls the transcript and drafts a verdict');
      }
      return L('research', 'RESEARCH', 'a link to read — the Researcher cites what it finds');
    }
    // mirrors server/lib/intentRouter.js PRACTICE_RE (27 Sep 2026) — a skill
    // he wants to rehearse, in the server's order: after the link lanes,
    // before the book rule ("practise the ideas in the book X by Y" is a
    // skill) and before research ("…research it" is a page that may search
    // the web). A reminder to practise stays a reminder; "my bench" is the
    // Coach's.
    if (/\b(?:(?:i (?:want|would like|'d like|need|wanna) to|let'?s|help me|can we|could we|we should|i(?:'m| am) going to)\s+(?:practi[cs]e|rehearse|role[- ]?play)\b|\b(?:practi[cs]e|rehearse|role[- ]?play)\s+(?:this|that|these|those|it|them|with (?:you|nova|me)|the |my )|\brun (?:a|the|that) scene\b|\bspar with me\b)/i.test(raw)
      && !/^\s*(?:remind me|todo:|note:)/i.test(raw) && !/\bmy (?:bench|squat|deadlift|press|pull-?ups?|lifts?|form)\b/i.test(raw)) {
      return L('practice', 'PRACTICE', 'a skill to rehearse — Nova prepares the page, then plays the other person');
    }
    // mirrors server/lib/intentRouter.js parseBookIntent — before research
    // and capture, or "add book X by Y" would land in the Inbox as a todo
    const bookM = /\b(?:add|ingest|research|get|read|pull in|bring in)\b[^.?!]{0,30}?\bbook\b\s+(.+?)\s+by\s+(.+?)\s*[.?!]?\s*$/i.exec(raw);
    if (bookM) {
      const strip = (s) => s.trim().replace(/^["'“”]+|["'“”]+$/g, '').trim();
      const title = strip(bookM[1]); const author = strip(bookM[2]);
      if (title && author) return { ...L('book', 'LIBRARIAN', `the Librarian researches "${title}" and weaves it into your vault`), book: { title, author } };
    }
    if (study) return L('study', 'STUDY', 'a creator/catalogue analysis');
    // AN ORDER, NOT A THOUGHT (the reel test, 8 Nov 2026): "I think we should
    // build something with it" went to the Code screen. A build request is
    // imperative (optionally "Nova, can you …"), or names the codebase.
    if (/^(?:(?:hey |ok |okay |so |right )?nova[,:]?\s*)?(?:can you |could you |would you |please |go and |just )?(?:build|implement|refactor|fix the bug|write a (?:script|test|function)|add a (?:feature|test)|deploy|commit)\b/i.test(raw)
      || /\b(codebase|in nova|to nova|the repo)\b/i.test(raw)) return L('code', 'CLAUDE CODE', 'a build request — runs as a Claude Code session inside Nova');
    if (/\b(research|look up|find out|dig into|sources? on)\b/i.test(raw)) return L('research', 'RESEARCH', 'research with citations');
    if (/\b(my (bench|squat|deadlift|press|pull-?ups?|lift|program|routine|volume|macros|protein)|should i (train|deload|lift|eat)|reps?|sets?|rpe|deload)\b/i.test(raw)) return L('coach', 'COACH', 'a training question — the Coach has your full history');
    if (/^(remind me|remember|note:|todo:|add|buy|log)\b/i.test(raw)) return L('capture', 'INBOX', 'a thing to file');
    return L('ask', 'ASK NOVA', 'answered from your vault');
  }
  // ---------- THE FRONT DOOR, FROM THE CONVERSATION ----------
  //
  // His ask: "I want to be able to just go to the Nova chat and either
  // verbally ask it or copy and paste links and the command for it to then
  // do it." Until now the deterministic router (server/lib/intentRouter.js,
  // mirrored in routeIntentLocal) had exactly ONE caller — the command
  // palette — so pasting a video link into the conversation did nothing
  // agentic. The machinery was built; the chat simply never reached it.
  //
  // Only the lanes that START A JOB are dispatched from here. 'ask' and
  // 'coach' are conversation and stay conversation; 'code' and 'play' change
  // screens, which would yank him out of a chat he is in the middle of;
  // 'capture' is deliberately excluded because its rule fires on a bare
  // leading "add", and "add some context on why that happened" is a question,
  // not a shopping item. Those follow once the plan layer can ask.
  //
  // HIS DECISION, 4 Sep: the chat stays a conversation and routing is
  // invisible until it matters. So a job lane does not stop to ask
  // permission — it announces what it did and leaves an undo.
  //
  // SINCE 1 OCT (every door) this starts only what needs this device's own
  // screen — a plan's proposal, the browser hand's live glass, the Code
  // screen (chatLanes.js CHAT_CLIENT_LANES). Every other job is a verb on the
  // server, which every door reaches the same way; its receipt carries the
  // undo this announcement used to.
  routeFromChat(q) {
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'offline') return false;
    // Several jobs, not one. His example — watch it, analyse it, compare it
    // against the research — is three agents and a synthesis, and the
    // single-lane router would call it 'watch' and drop the rest of the
    // sentence. A plan is PROPOSED and waits: his decision, because it spends
    // real money across several agents.
    if (planWorthy(q)) {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
      api.proposePlan(conn, q)
        .then((r) => {
          this.setState((st) => ({
            voiceChat: [...st.voiceChat, { at: Date.now(), who: 'nova', text: r.said || 'Working out who should do what — I will show you the plan before anything runs.' }],
          }));
          if (r.record?.id) this.watchPlanProposal(r.record.id);
        })
        .catch((e) => this.setState((st) => ({
          voiceChat: [...st.voiceChat, { at: Date.now(), who: 'nova', text: `I couldn't plan that: ${e.message}` }],
        })));
      return true;
    }
    const preview = this.routeIntentLocal(q);
    // every other job — a recipe, a video, research, a book, a briefing — is a
    // verb on the server now, reached by askNova like any question (1 Oct)
    if (!preview || !chatDispatchesHere(preview.lane)) return false;

    const say = (text, notice) => this.setState((s) => ({
      voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text, notice: notice || null }],
    }));
    // his words land in the log first, exactly as they would for a question
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    const notice = (recordId) => ({ label: preview.label, why: preview.why, recordId: recordId || null, text: q });
    if (preview.lane === 'code') {
      // the palette's one screen-changing dispatch, inherited by the chat
      // when the palette was folded in: the diff is the first thing he
      // wants to see, so the session runs on the Code screen
      say(`Taking that to the Code screen — the session runs there so you can see the diff.`, notice(null));
      this.navigate('code');
      this.setState({ codeInput: q }, () => this.doCode());
      return true;
    }
    // the browser hand: its windows land on this device's glass as it works
    api.sendIntent(conn, q, 'browse')
      .then((r) => {
        if (r.record?.kind === 'browse') this.watchBrowse(r.record.id, q); say(r.said || 'Opening the browser — I will stop before anything that commits.', notice(r.record?.id)); this.refreshInbox?.(); })
      .catch((e) => say(`I couldn't open the browser: ${e.message}`));
    return true;
  }

  // "Not that — just answer it." The undo half of the announcement: bin the
  // record the dispatch created (so a job he did not want leaves no trace on
  // the rails) and hand the same words to Ask Nova instead.
  undoChatRoute(notice) {
    const conn = getConnection();
    if (notice?.recordId && conn) api.inboxDiscard(conn, notice.recordId, 'routed from chat by mistake').catch(() => {});
    this.setState((s) => ({
      voiceChat: s.voiceChat.map((m) => (m.notice === notice ? { ...m, notice: null, text: 'Understood — answering it instead.' } : m)),
    }), () => { this.refreshInbox?.(); this.askNova(notice.text); });
  }

  sendIntent(text) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend first'); return; }
    const preview = this.routeIntentLocal(text);
    this.setState({ paletteOpen: false });
    // the code lane runs through the SAME path the Code screen uses, so the
    // session lands in his chat with streaming — not an orphan job he can't see
    if (preview?.lane === 'code') {
      this.toastMsg(`${preview?.label || 'Routing'} — dispatching…`);
      this.navigate('code');
      this.setState({ codeInput: text }, () => this.doCode());
      return;
    }
    // research/watch are model-choice-gated lanes — ask before dispatching,
    // same as the Inbox composer and Ask Nova's voice directive. Bypasses
    // /api/intent for these two and calls their own routes directly, same
    // as the code lane already bypasses it above.
    // a book is a Librarian research run — gated like research/watch, and it
    // rides the ingest job UI (review → approve/undo) rather than the inbox
    if (preview?.lane === 'book' && preview.book) {
      this.gateModelChoice('book', (model) => {
        this.beginIngestJob(null, null, { ...preview.book, model });
        this.toastMsg(`Librarian — researching "${preview.book.title}"`);
      });
      return;
    }
    if (preview?.lane === 'research' || preview?.lane === 'watch') {
      this.gateModelChoice(preview.lane, (model) => {
        const dispatch = preview.lane === 'research' ? api.research(conn, text, model) : api.videoWatch(conn, text, model);
        dispatch.then(() => {
          this.toastMsg(`${preview.label} — on it`);
          this.refreshInbox?.();
        }).catch((e) => this.toastMsg('Could not route that: ' + e.message));
      });
      return;
    }
    this.toastMsg(`${preview?.label || 'Routing'} — dispatching…`);
    api.sendIntent(conn, text).then((r) => {
      if (r.record?.kind === 'browse') this.watchBrowse(r.record.id, r.record.task || text);
      if (r.forward?.screen === 'workouts') { this.navigate('workouts', { trainTab: 'coach' }); this.doCoach(r.forward.question); return; }
      if (r.forward?.screen === 'voice') { this.navigate('voice'); this.askNova(r.forward.question); return; }
      // a sentence naming a skill he already has: the room, and the scene
      if (r.forward?.screen === 'practice') {
        this.navigate('practice');
        if (r.forward.slug) this.startRehearsal(r.forward.slug, r.forward.scenario || null);
        else this.refreshPractice();
        return;
      }
      if (r.lane === 'practice') this.refreshPractice(); // a page being prepared shows on Home at once
      if (r.lane === 'code') { this.navigate('code'); }
      this.toastMsg(r.said || `${r.label} — on it`);
      this.refreshInbox?.();
    }).catch((e) => this.toastMsg('Could not route that: ' + e.message));
  }
  // ---------- THE BROWSER HAND, ON THE GLASS ----------
  // His vision, 7 Sep: "open the Diary of a CEO channel" and WATCH it happen —
  // windows appearing as Nova opens them, the last one sliding into the rail
  // when the next lands. Each screenshot the hand takes becomes a 'shot' card
  // via putCard, so the stage's own history rail is the Iron Man side rail.
  // The live wire nudges a pull per step; a 2.5 s poll stands in when the
  // stream is not connected, and stops the moment the run is done.
  watchBrowse(id, task = '') {
    if (!id) return;
    this.browseSeen = this.browseSeen || {};
    this.browseSeen[id] = this.browseSeen[id] || { shots: new Set(), steps: 0, done: false };
    // "…and play it in the browser" / "open it up so I can watch it": the
    // final page opens for real, in Nova's own browser, the moment the run lands
    this.browseOpenWhenDone = this.browseOpenWhenDone || {};
    if (OPEN_WHEN_DONE_RE.test(task)) this.browseOpenWhenDone[id] = true;
    this.setState({ browseLive: { id, task, caption: 'Opening the browser…', done: false } });
    this.pullBrowseLive(id);
    clearInterval(this.browsePoll); this.browsePoll = null;
    this.browsePoll = setInterval(() => this.pullBrowseLive(id), 2500);
  }
  pullBrowseLive(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    if (this.browsePulling) return; // one in flight — a slow shot fetch must not stack
    this.browsePulling = true;
    api.browseLive(conn, id).then(async (live) => {
      if (!live.done && !this.browsePoll) this.browsePoll = setInterval(() => this.pullBrowseLive(id), 2500);
      const seen = (this.browseSeen = this.browseSeen || {})[id] || (this.browseSeen[id] = { shots: new Set(), steps: 0, done: false });
      const steps = live.steps || [];
      // the caption is the hand's latest own words, or its latest move
      const said = [...steps].reverse().find((s) => s.kind === 'say' || s.kind === 'navigate');
      const caption = said ? said.text : 'Working…';
      // every NEW window lands on the glass, in order
      for (const file of live.shots || []) {
        if (seen.shots.has(file)) continue;
        seen.shots.add(file);
        const src = await api.browseShotBlobUrl(conn, id, file).catch(() => null);
        if (!src) continue;
        // the words spoken just before this window were about this window
        // by stem: the model asks for shot-1.png, headless Chrome saves shot-1.jpeg
        const stem = file.replace(/\.\w+$/, '');
        const idx = steps.findIndex((s) => s.kind === 'shot' && String(s.shot || '').replace(/\.\w+$/, '') === stem);
        const before = idx > 0 ? [...steps.slice(0, idx)].reverse().find((s) => s.kind === 'say' || s.kind === 'navigate') : null;
        // the page this window shows — the last place the hand went before it
        const nav = idx > 0 ? [...steps.slice(0, idx)].reverse().find((s) => s.kind === 'navigate' && s.url) : null;
        const url = nav?.url || live.lastUrl || null;
        this.putCard({ kind: 'shot', label: 'BROWSER', src, caption: (before || said)?.text || caption, foot: (live.task || '').slice(0, 90), url, onOpen: url ? (u) => this.openBrowserUrl(u) : null });
      }
      this.setState({ browseLive: { id, task: live.task || '', caption, done: !!live.done, error: live.error || null, lastUrl: live.lastUrl || null, stoppedBefore: live.stoppedBefore || null } });
      if (live.done && !seen.done) {
        seen.done = true;
        clearInterval(this.browsePoll); this.browsePoll = null;
        const line = live.error
          ? `The browser run hit a problem: ${live.error}`
          : live.stoppedBefore
            ? `I stopped in front of "${live.stoppedBefore}" — it is in your Inbox; your yes presses it.`
            : (String(live.summary || '').split('\n').find((l) => l.trim()) || 'Done — the run is in your Inbox.');
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speakTtsSentence(line.slice(0, 400), () => {});
        this.refreshInbox?.();
        // stopped in front of a button: his "yes" presses it from the glass
        if (live.stoppedBefore && !live.error) this.setState({ voicePendingOffer: { kind: 'browse-press', recordId: id, title: live.stoppedBefore } });
        // he asked for it opened: open the final page for real, now
        else if (this.browseOpenWhenDone?.[id] && live.lastUrl && !live.error) { delete this.browseOpenWhenDone[id]; this.openBrowserUrl(live.lastUrl); }
      }
    }).catch((e) => { console.warn('browse live pull:', e?.message || e); }).finally(() => { this.browsePulling = false; });
  }
  // ---------- open it for real / press it from the glass (8 Sep 2026) ----------
  openBrowserUrl(url) {
    const conn = getConnection();
    if (!conn || !url) return;
    api.browseOpen(conn, url).then((r) => {
      const line = r?.said || 'Open in Nova\'s browser.';
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
      if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
    }).catch((e) => {
      const line = `I could not open it: ${e?.message || e}`;
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
    });
  }
  pressFromGlass(recordId, title) {
    const conn = getConnection();
    if (!conn || !recordId) return;
    api.inboxApprove(conn, recordId).then(() => {
      const line = `Pressing "${title}".`;
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
      if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
      // the outcome lands on the same record — keep watching it
      this.watchBrowse(recordId, this.state.browseLive?.task || '');
      this.refreshInbox?.();
    }).catch((e) => {
      const line = `The press did not go through: ${e?.message || e}`;
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
    });
  }
  // "open it" / "play it" / "open that in the browser" after the hand has a page
  tryBrowseVoice(q) {
    const live = this.state.browseLive;
    if (!live?.lastUrl) return false;
    if (!/^\s*(?:open|play|show|put)\s+(?:it|that|this|the (?:video|page|it))(?:\s+(?:up|for real|properly|in (?:the|a|your|nova'?s) browser|so i can (?:watch|read|see) it))?[.!\s]*$/i.test(q)) return false;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    this.openBrowserUrl(live.lastUrl);
    return true;
  }

  // ---------- THE INTAKE (design/ATHLETE-AI-PLAN.md #1; server/lib/intake.js) ----------
  // One question at a time, in the chat, by voice or typing. Code parses each
  // answer; code computes the plan; the plan lands as a pending card whose
  // body is the arithmetic, and his yes writes the targets every reader uses.
  tryIntakeVoice(q) {
    if (!/\b(?:(?:set|redo|work out|calculate|figure out|do|update|recalculate|fix) my (?:numbers|calories|macros|targets|intake|calorie target)|start (?:the|my) intake|what should my calories be|how many calories should i (?:eat|be eating))\b/i.test(q)) return false;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    this.startIntake();
    return true;
  }
  startIntake() {
    const conn = getConnection();
    if (!conn) { this.sayLine('I need the Mac to be reachable to work your numbers out — they live in your vault.'); return; }
    api.intakePrefill(conn).then((pre) => {
      const known = pre.known || {};
      const cur = known.currentTargets;
      // a redo keeps what does not change (26 Oct 2026, his ask): sex and
      // height always, age while the last Intake is under a year old
      const prior = known.intake;
      const kept = {};
      if (prior?.facts) {
        for (const k of pre.stable || ['sex', 'heightCm']) if (prior.facts[k] != null) kept[k] = prior.facts[k];
        if (prior.facts.age != null && prior.on && Date.now() - new Date(prior.on).getTime() < 365 * 86400000) kept.age = prior.facts.age;
      }
      const left = (pre.questions || []).filter((qq) => kept[qq.key] == null).length;
      if (Object.keys(kept).length) {
        this.sayLine(`I kept ${[kept.sex, kept.heightCm && `${kept.heightCm} cm`, kept.age && `${kept.age}`].filter(Boolean).join(', ')} from your last Intake, so ${left} questions. To change just your pace, say "make my cut gentle", or use Settings › You.`);
        this.setState({ intake: { facts: kept, idx: 0, questions: pre.questions || [], known }, voicePendingProposal: null, briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0 }, () => this.askIntake(0));
        return;
      }
      const intro = cur
        ? `Let's work your numbers out properly. Right now the collection says ${cur.targetKcal} kcal and a ${cur.proteinFloorG} g protein floor — typed once, never derived. ${(pre.questions || []).length} quick questions; say "stop" any time.`
        : `Let's work your numbers out properly. ${(pre.questions || []).length} quick questions; say "stop" any time.`;
      this.sayLine(intro);
      // the interview owns the chat: a brief-close queue running alongside would
      // fight it for his yes (seen live, 8 Sep) — its questions stay in the Inbox
      this.setState({ intake: { facts: kept, idx: 0, questions: pre.questions || [], known }, voicePendingProposal: null, briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0 }, () => this.askIntake(0));
    }).catch((e) => this.sayLine(`I could not start the intake: ${e?.message || e}`));
  }
  askIntake(idx) {
    const it = this.state.intake;
    if (!it) return;
    const q = it.questions[idx];
    if (!q) return this.finishIntake();
    if ((q.key === 'pace' && it.facts.goal === 'maintain') || Object.hasOwn(it.facts, q.key)) { this.setState({ intake: { ...it, idx: idx + 1 } }, () => this.askIntake(idx + 1)); return; }
    let ask = q.ask;
    const k = it.known?.[q.key];
    if (k?.value != null) ask = `${q.ask.replace(/ I have your last weigh-in if you want to use it\./, '').replace(/ Say "skip" if not\./, '')} I have ${k.value}${q.unit === 'cm' ? ' cm' : q.unit === 'kg' ? ' kg' : q.unit === '%' ? '%' : ''} from ${k.from} — say "use it" or give me the number.`;
    this.setState({ intake: { ...it, idx } });
    const done = Object.keys(it.facts).length;
    this.putCard({ kind: 'list', label: 'THE INTAKE', tone: 'gold', items: [...Object.entries(it.facts).filter(([kk]) => INTAKE_LABEL[kk]).map(([kk, v]) => ({ name: `${INTAKE_LABEL[kk] || kk}: ${v === '' || v == null ? '—' : v}`, note: '✓' })), { name: `${idx + 1}. ${INTAKE_LABEL[q.key] || q.key}`, note: 'NOW', tone: 'gold' }], foot: `${done} of ${it.questions.length} answered` });
    this.sayLine(ask);
  }
  answerIntake(q) {
    const it = this.state.intake;
    if (!it) return false;
    const text = String(q || '').trim();
    if (/^(stop|cancel|quit|leave it|not now|never mind|nevermind)[.!\s]*$/i.test(text)) {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text }], orbInput: '', intake: null }));
      this.sayLine('Stopped — nothing was written. Say "set my numbers" whenever you want to pick it up.');
      return true;
    }
    const question = it.questions[it.idx];
    if (!question) return false;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text }], orbInput: '' }));
    const known = it.known?.[question.key];
    const useKnown = known?.value != null && /^(use it|use that|yes|yep|yeah|that's right|thats right|correct|same|keep it)[.!\s]*$/i.test(text);
    const settle = (value, also = null) => {
      const facts = { ...it.facts, [question.key]: value, ...(also || {}) };
      this.setState({ intake: { ...it, facts, idx: it.idx + 1 } }, () => this.askIntake(it.idx + 1));
    };
    if (useKnown) { settle(known.value); return true; }
    const conn = getConnection();
    if (!conn) { this.sayLine('The Mac is unreachable — I cannot check that answer.'); return true; }
    api.intakeAnswer(conn, question.key, text).then((r) => {
      if (r?.error) { this.sayLine(`I need ${r.error}.`); return; }
      settle(r.value, r.also);
    }).catch((e) => this.sayLine(`I could not read that: ${e?.message || e}`));
    return true;
  }
  finishIntake() {
    const it = this.state.intake;
    if (!it) return;
    const conn = getConnection();
    this.setState({ intake: null });
    if (!conn) return;
    api.intakePropose(conn, it.facts).then((r) => {
      const p = r.plan;
      this.putCard({ kind: 'metric', label: 'YOUR NUMBERS · A YES WRITES THEM', tone: 'gold', value: p.targetKcal, unit: 'kcal', sub: `${p.proteinG} g protein · ${p.fatG} g fat · ${p.carbsG} g carbs · TDEE ${p.tdee}`, foot: 'the arithmetic is in the Inbox card' });
      const lines = (r.lines || []).map((l) => `• ${l}`).join('\n');
      const line = `Here they are: ${p.targetKcal} kcal a day, a ${p.proteinG} gram protein floor, ${p.fatG} grams of fat, ${p.carbsG} of carbs. Every step is written out — say yes and I write them to the recipe collection and your profile, or no to leave everything as it is.`;
      this.setState((s) => ({
        voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: `${line}\n\n${lines}` }],
        voicePendingProposal: { recordId: r.record.id, title: r.title },
      }));
      if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
      this.refreshInbox?.();
    }).catch((e) => this.sayLine(`I could not compute the plan: ${e?.message || e}`));
  }
  // YOUR NUMBERS, EDITED (26 Oct 2026, his ask): change what changed and keep
  // the rest. It files at once on the Intake's own approve path, so the
  // receipt's Undo is the Inbox undo that restores the previous targets.
  applyNumbers(change) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('The Mac is unreachable — your numbers live in your vault'); return Promise.reject(new Error('offline')); }
    return api.intakeApply(conn, change).then((r) => {
      const refresh = () => api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
      tickReceipt({ key: `numbers:${r.record?.id}`, label: 'Your numbers', done: true,
        title: `${r.plan.targetKcal.toLocaleString('en-AU')} kcal · ${r.plan.proteinG} g protein from today`,
        undo: () => api.inboxUndo(conn, r.record.id).then(refresh).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
      // resolve only once the page shows the saved numbers, so the editor never flicks back to the old ones
      return refresh().then(() => r);
    }).catch((e) => { this.toastMsg(`Could not change your numbers: ${e.message}`); throw e; });
  }
  loadNumbersContext() {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('offline'));
    return Promise.all([api.intakePrefill(conn), api.intakeReview(conn).catch(() => null)])
      .then(([pre, review]) => ({ known: pre?.known || {}, review }));
  }
  runNumbersReview() {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('offline'));
    return api.intakeReviewRun(conn).then((r) => { this.refreshInbox?.(); return r; })
      .catch((e) => { this.toastMsg(`The review could not run: ${e.message}`); throw e; });
  }
  // "make my cut aggressive", "set my pace to gentle": one change by voice,
  // without the interview — the same apply the Settings page uses
  tryNumbersPaceVoice(q) {
    const m = q.match(/\b(?:set|change|switch|make|move|put)\s+(?:my\s+)?(?:pace|cut|deficit|diet|calories)\b.*?\b(gentle|slow|steady|moderate|normal|aggressive|fast|hard)\b/i);
    if (!m || !this.state.liveProfile?.intake) return false;
    const pace = { gentle: 'gentle', slow: 'gentle', steady: 'steady', moderate: 'steady', normal: 'steady', aggressive: 'aggressive', fast: 'aggressive', hard: 'aggressive' }[m[1].toLowerCase()];
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    this.applyNumbers({ pace }).then((r) => this.sayLine(`Done: ${pace} from today. ${r.plan.targetKcal} kcal and ${r.plan.proteinG} grams of protein. Past days keep their own targets, and Undo is on the receipt.`)).catch(() => {});
    return true;
  }
  // ---------- ABOUT YOU, TALKED THROUGH (26 Oct 2026, his ask) ----------
  // A plain back-and-forth: Nova asks, he talks, and the server files each
  // thing it learned into a part of About you on the Inbox rails. Code says
  // the opener for a chosen part and the closing count; the model only
  // interprets. Every filing gets a receipt whose Undo is the Inbox undo.
  tryProfileTalkVoice(q) {
    // "resume the interview" first: it picks up the question still waiting
    const resume = isProfileResumeVoice(q);
    if (!resume && !isProfileTalkVoice(q)) return false;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    this.startProfileTalk(resume ? 'resume' : 'interview');
    return true;
  }
  // mode 'interview': Nova asks, random or pointed, like getting to know
  // someone; mode 'section': one part, from its tile's "Discuss with Nova".
  // The server picks each question and hands back its id, which goes back
  // with his answer so it knows what he was answering.
  startProfileTalk(mode = 'interview', key = null) {
    if (this.state.screen !== 'voice') this.navigate('voice');
    const conn = getConnection();
    if (!conn) { this.sayLine('I need the Mac to be reachable for this. About you lives in your vault.'); return; }
    const focus = mode === 'section' && key ? PROFILE_SECTIONS.find((p) => p.key === key) : null;
    const m = focus ? 'section' : 'interview';
    const focusKey = focus?.key || null;
    // 'resume' (27 Oct): the server picks up the question still waiting, or
    // opens fresh when there is none; either way the talk is an interview
    const ask = mode === 'resume' && !focus ? 'resume' : m;
    // the talk owns the chat, as the Intake does: a brief queue alongside
    // would fight it for his words; its questions stay in the Inbox
    const base = { voicePendingProposal: null, briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0, intake: null };
    this.setState({ ...base, profileTalk: { history: [], learned: [], focusKey, mode: m, questionId: null } });
    this.putProfileTalkCard(this.state.liveProfile, [], focusKey, { mode: m });
    api.profileTalkStart(conn, { mode: ask, key: focusKey }).then((r) => {
      if (!this.state.profileTalk) return; // he stopped before the opener came back
      if (r?.profile) this.setState({ liveProfile: r.profile });
      const say = String(r?.say || '').trim() || focus?.ask || 'Tell me about yourself. Anything you like, and I will keep what matters.';
      this.setState((s) => (s.profileTalk ? { profileTalk: { ...s.profileTalk, questionId: r?.questionId ?? null, history: [...s.profileTalk.history, { who: 'nova', text: say }] } } : null));
      this.sayLine(say);
      this.putProfileTalkCard(r?.profile || this.state.liveProfile, [], focusKey, { replaceSame: true, mode: m });
    }).catch((e) => {
      this.setState({ profileTalk: null });
      this.sayLine(`I couldn't start that: ${e?.message || e}`);
    });
  }
  // the glass while they talk: the twelve parts, a tick on each he has
  // confirmed, the ones filed in this talk named as new
  putProfileTalkCard(profile, learnedKeys = [], focusKey = null, opts = {}) {
    const { mode = this.state.profileTalk?.mode || 'interview', retracted = [], ...cardOpts } = opts;
    const parts = normaliseSections(profile?.sections);
    const k = knowsOf(profile?.knows, profile?.sections);
    const fresh = new Set(learnedKeys);
    const items = parts.map((p) => ({
      name: p.title,
      note: fresh.has(p.key) ? 'NEW ✓' : p.text && !p.drafted ? '✓' : p.drafted ? 'DRAFT' : focusKey === p.key ? 'NOW' : '',
      ...(fresh.has(p.key) || focusKey === p.key ? { tone: 'gold' } : {}),
    }));
    // facts taken back after a misheard answer: struck through at the top for
    // a moment, then gone (StageCard `gone`, index.css .nv-list-gone)
    const gone = (retracted || []).map((x) => ({ name: x.text || x.title, note: 'TAKEN BACK', gone: true }));
    if (gone.length) items.unshift(...gone);
    const label = mode === 'section' && focusKey ? `ABOUT YOU · ${sectionTitle(focusKey).toUpperCase()}` : 'INTERVIEW';
    this.putCard({ kind: 'list', label, tone: 'gold', items, foot: `Nova knows ${k.confirmed} of ${k.total}` }, cardOpts);
  }
  // { retract }: his correction of the answer before (a misheard one): the
  // server undoes what it filed, then takes this as the real answer.
  // { continued }: he kept talking after the turn was sent.
  answerProfileTalk(q, { retract = false, continued = false } = {}) {
    const pt = this.state.profileTalk;
    if (!pt) return false;
    const text = String(q || '').trim();
    if (!text) return false;
    // HIS SPOKEN ANSWER (27 Oct 2026, src/turnSense.js): it offers "Not what
    // I said" for a minute and opens the continuation window; a spoken "no,
    // I said..." is a retraction of the answer before.
    const heard = !!this.spokenInput;
    if (!retract && !continued && heard && pt.history.some((h) => h.who === 'you') && isCorrection(text)) retract = true;
    const youAt = Date.now();
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: youAt, who: 'you', text, ...(heard ? { heard: true } : {}) }], orbInput: '' }));
    if (heard) this.offerFixFor(youAt);
    this.lastSent = heard && !continued && !retract ? { kind: 'profile', text, sentAt: youAt, youAt, turn: null, replySpeakingAt: null, claimed: false } : null;
    // a newer answer makes an older reply stale: it still files, it is not said
    const seq = (this.profileTalkSeq = (this.profileTalkSeq || 0) + 1);
    // HE CUT IN HERE TOO (1 Nov 2026, src/interruptTurn.js). The About-you
    // conversation builds its own prompt, so the note askNova sends never
    // reached it: cut off mid-question, Nova lost what it had not said. The
    // same record rides this turn once, as `note`, beside his words and never
    // in them: the history row and the transcript keep only what he said.
    if (replyInAir(this.airNow())) this.stopSpeaking();
    const cut = interruptFresh(this.lastInterrupt) ? this.lastInterrupt.rec : null;
    this.lastInterrupt = null;
    const note = interruptNote(cut) || null;
    if (!retract && !continued && isProfileStopVoice(text)) {
      this.closeProfileTalk();
      return true;
    }
    const conn = getConnection();
    if (!conn) { this.sayLine("The Mac is unreachable, so I can't write that down. Say it again once it's back."); return true; }
    const history = pt.history;
    this.setState({ profileTalk: { ...pt, history: [...history, { who: 'you', text }] } });
    const refresh = () => api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
    api.profileTalk(conn, history, text, { mode: pt.mode || 'interview', questionId: pt.questionId ?? null, retract, continued, note }).then((r) => {
      if (!this.state.profileTalk) return; // he said stop while this was thinking
      const stale = seq !== this.profileTalkSeq;
      if (r?.error) { if (!stale) this.sayLine(`I couldn't take that in: ${r.error}`); return; }
      const filed = [...(r.learned || []), ...(r.confirmed || [])];
      const retracted = Array.isArray(r.retracted) ? r.retracted : [];
      for (const f of filed) {
        if (!f?.recordId) continue;
        tickReceipt({
          key: `profile:${f.recordId}`, label: f.title || f.key, done: true,
          title: f.text ? `Noted: ${f.text}` : `Confirmed: ${f.title || f.key}`,
          undo: () => api.inboxUndo(conn, f.recordId).then(refresh).catch((e) => this.toastMsg('Could not undo: ' + e.message)),
        });
      }
      const say = stale ? '' : String(r.say || '').trim();
      if (say && this.lastSent?.kind === 'profile' && this.lastSent.youAt === youAt) this.lastSent.replySpeakingAt = Date.now();
      // a taken-back fact leaves the count: one key off per fact removed
      const kept = [...this.state.profileTalk.learned];
      for (const x of retracted) { const at = kept.lastIndexOf(x.key); if (at >= 0) kept.splice(at, 1); }
      const learned = [...kept, ...filed.map((f) => f.key).filter(Boolean)];
      this.setState((s) => (s.profileTalk ? {
        profileTalk: { ...s.profileTalk, learned, questionId: r.questionId ?? s.profileTalk.questionId, history: say ? [...s.profileTalk.history, { who: 'nova', text: say }] : s.profileTalk.history },
        ...(r.profile ? { liveProfile: r.profile } : {}),
      } : null));
      // held silent while he is adding to his answer (claimContinuation)
      if (say && !(this.lastSent?.claimed && this.lastSent.youAt === youAt)) this.sayLine(say);
      this.putProfileTalkCard(r.profile || this.state.liveProfile, learned, this.state.profileTalk?.focusKey || null, { replaceSame: true, retracted });
      refresh();
      if (r.done && !stale) this.closeProfileTalk();
    }).catch((e) => {
      if (this.state.profileTalk && seq === this.profileTalkSeq) this.sayLine(`I couldn't take that in: ${e?.message || e}`);
    });
    return true;
  }

  // ---------- KEEP GOING, AND NOT WHAT I SAID (27 Oct 2026) ----------
  // His report: no way to add to a turn once it had gone, and no way to put
  // right a turn the dictation misheard. `lastSent` is his latest spoken turn
  // while its continuation window is open (src/turnSense.js says when);
  // the Voice screen keeps the mic open through it and claims it on his voice.
  // with speech off nothing will ever speak, so the window is the 3 s alone
  replySpeakingOf(ls) { return !this.state.voiceSpeak ? (ls?.sentAt ?? null) : ls?.turn?.firstAudioAt ?? ls?.replySpeakingAt ?? null; }
  continueWindowOpen() {
    const ls = this.lastSent;
    return !!ls && !ls.claimed && !continueWindowClosed({ sentAt: ls.sentAt, replySpeakingAt: this.replySpeakingOf(ls), now: Date.now() });
  }
  continueWindowClosedNow() {
    const ls = this.lastSent;
    if (!ls) return true;
    if (ls.claimed) return false;
    return continueWindowClosed({ sentAt: ls.sentAt, replySpeakingAt: this.replySpeakingOf(ls), now: Date.now() });
  }
  // His voice, heard in the window while Nova is silent: the turn is his
  // again. Nova stops talking (a reply that started early) and the reply in
  // flight is held silent until the continuation lands.
  claimContinuation(at = Date.now()) {
    const ls = this.lastSent;
    if (!ls) return false;
    if (ls.claimed) return true;
    if (!isContinuation({ sentAt: ls.sentAt, replySpeakingAt: this.replySpeakingOf(ls), now: at, novaSpeaking: novaSpeakingNow() })) return false;
    ls.claimed = true;
    // not a cut: the answer is dropped and asked again whole (sendContinuation)
    this.stopSpeaking({ interrupt: false });
    return true;
  }
  releaseContinuation() { this.lastSent = null; }
  // The continuation's words. False when there was nothing of his in them
  // (silence, or the ack leaking into the mic): the first answer stands.
  sendContinuation(text) {
    const ls = this.lastSent;
    this.lastSent = null;
    if (!ls?.claimed) return false;
    const said = ls.turn?.ackText || '';
    const more = stripEcho(String(text || ''), said).trim();
    if (!more || !contentWords(more).length || (said && echoScore(more, said) >= 0.5)) return false;
    if (ls.kind === 'profile') {
      // the server joins it to his last answer (continued: true)
      this.spokenInput = true;
      this.answerProfileTalk(more, { continued: true });
      return true;
    }
    // Ask Nova: one question, one answer. The answer in flight is dropped
    // (there is no server cancel for an ask job, so it is ignored here and
    // its lines taken off the chat) and the whole thing is asked again.
    this.dropAnswerInFlight(ls, () => {
      this.spokenInput = true;
      // the first ask's cut rides the whole question again (interruptTurn.js)
      if (ls.cut) this.lastInterrupt = { at: Date.now(), rec: ls.cut };
      this.askNova(`${ls.text} ${more}`.replace(/\s+/g, ' ').trim());
    });
    return true;
  }
  // Stop listening for an answer and take its lines off the chat, from his
  // question at `ls.youAt` on (when given). `then` runs once the chat is clear.
  dropAnswerInFlight(ls = null, then = null) {
    this.askSeq = (this.askSeq || 0) + 1;   // a reflex answer still on its way is stale
    this.stopPoll('ask');
    this.askPollJob = null;
    this.replyStreaming = null;
    try { localStorage.removeItem('novaos.askJob'); } catch { /* best-effort */ }
    this.stopSpeaking({ interrupt: false });
    if (ls?.turn) this.endAnswer(ls.turn);
    this.setState((s) => {
      const idx = ls?.youAt ? s.voiceChat.findIndex((m) => m.who === 'you' && m.at === ls.youAt) : -1;
      return { voiceBusy: false, ...(idx >= 0 ? { voiceChat: s.voiceChat.slice(0, idx) } : {}) };
    }, () => { if (then) then(); });
  }
  // "Not what I said" lives a minute on his latest spoken line; a render at
  // the minute takes it away even if nothing else changes.
  offerFixFor(at) {
    clearTimeout(this.fixTimer);
    this.fixTimer = setTimeout(() => this.setState({ fixTick: Date.now() }), FIX_MS + 50);
    return at;
  }
  // The tap: the composer opens with what Nova heard, focused, for him to
  // edit and resend. The resend is a correction (doOrb reads `fixing`).
  fixHeard(at) {
    const m = (this.state.voiceChat || []).find((x) => x.who === 'you' && x.at === at);
    if (!m) return;
    this.lastSent = null;   // a correction is not a continuation
    this.spokenInput = false;
    this.setState({ orbInput: m.text, fixing: { at, text: m.text, kind: this.state.profileTalk ? 'profile' : 'ask' } }, () => {
      if (typeof document === 'undefined') return;
      const el = document.querySelector('[data-orb-composer]');
      if (!el) return;
      try { el.focus(); const n = String(el.value || '').length; el.setSelectionRange?.(n, n); } catch { /* focus is a nicety */ }
    });
  }
  // The question Nova last put to him, when his last line was one.
  lastNovaQuestion() {
    const m = [...(this.state.voiceChat || [])].reverse().find((x) => x.who && x.who !== 'you' && x.who !== 'system' && !x.handoff);
    return m && /\?\s*$/.test(String(m.text || '')) ? String(m.text) : '';
  }
  // the closing line is code's: how many things this talk left in his
  // profile (taken-back facts excluded), the next thinnest part, and how to
  // pick it up again. Every fact filed the moment it was heard, so a pause
  // loses nothing but the open question, which the server keeps.
  closeProfileTalk() {
    const pt = this.state.profileTalk;
    if (!pt) return;
    const n = pt.learned.length;
    const lp = this.state.liveProfile;
    const next = profileCoverage({ sections: normaliseSections(lp?.sections) }).nextFocus;
    this.setState({ profileTalk: null });
    this.sayLine(profilePauseLine(n, next?.title || null));
  }
  // his correction of the previous answer, said or typed (the voice path
  // calls answerProfileTalk with { retract: true } directly)
  correctProfileTalk(text) {
    return this.answerProfileTalk(text, { retract: true });
  }
  // where the interview stands, for the About you hero's Resume
  loadProfileInterview() {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('offline'));
    return api.profileInterview(conn);
  }
  // one part of About you, saved or confirmed from Settings › You
  saveProfileSection(key, text, confirm) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('The Mac is unreachable — About you lives in your vault'); return Promise.reject(new Error('offline')); }
    const title = PROFILE_SECTIONS.find((p) => p.key === key)?.title || key;
    return api.profileSection(conn, key, text, confirm).then((r) => {
      const refresh = () => api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
      if (r?.profile) this.setState({ liveProfile: r.profile }); else refresh();
      if (r?.recordId) {
        tickReceipt({ key: `profile:${r.recordId}`, label: title, done: true,
          title: text == null ? `${title}: confirmed` : `${title}: saved in your words`,
          undo: () => api.inboxUndo(conn, r.recordId).then(refresh).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
      }
      return r;
    }).catch((e) => { this.toastMsg(`Could not save ${title}: ${e.message}`); throw e; });
  }
  // one option on or off (27 Oct): the chip has already flipped on screen;
  // this files it, raises the receipt, and rejects with the real cause so the
  // chip can flip back and say why
  toggleProfileOption(key, phrase, on) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('The Mac is unreachable, so nothing was written'));
    const title = sectionTitle(key);
    return api.profileOption(conn, key, phrase, on).then((r) => {
      const refresh = () => api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
      if (r?.profile) this.setState({ liveProfile: r.profile }); else refresh();
      if (r?.recordId) {
        tickReceipt({ key: `profile-opt:${r.recordId}`, label: title, done: true,
          title: on ? `${title}: ${phrase}` : `${title}: took off ${phrase}`,
          undo: () => api.inboxUndo(conn, r.recordId).then(refresh).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
      }
      return r;
    });
  }
  // one line of his own words added under a section ("Add your own")
  appendProfileSection(key, text) {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('The Mac is unreachable, so nothing was written'));
    const title = sectionTitle(key);
    return api.profileSection(conn, key, text, false, true).then((r) => {
      const refresh = () => api.profile(conn).then(({ profile }) => this.setState({ liveProfile: profile })).catch(() => {});
      if (r?.profile) this.setState({ liveProfile: r.profile }); else refresh();
      if (r?.recordId) {
        tickReceipt({ key: `profile-add:${r.recordId}`, label: title, done: true, title: `${title}: added "${text}"`,
          undo: () => api.inboxUndo(conn, r.recordId).then(refresh).catch((e) => this.toastMsg('Could not undo: ' + e.message)) });
      }
      return r;
    });
  }
  // who reads About you: every agent the server says takes it in
  loadProfileReach() {
    const conn = getConnection();
    if (!conn) return Promise.reject(new Error('offline'));
    return api.profileReach(conn).then((r) => (Array.isArray(r?.readers) ? r.readers : Promise.reject(new Error('no readers list'))));
  }
  // one line from Nova into the chat, spoken if he has voice on
  // `glassLine`: said by the glass about itself (a miss, mockup 126); the
  // stage keeps its board and never takes it for an answer
  sayLine(line, { glassLine = false } = {}) {
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line, ...(glassLine ? { glassLine: true } : {}) }] }));
    if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
  }

  // ---------- long-press / right-click context menus (spec #13) ----------
  openContextMenu(spec) {
    const items = (spec.items || []).filter(Boolean);
    if (!items.length && !spec.note) return;
    this.setState({ ctxMenu: { x: spec.x ?? 0, y: spec.y ?? 0, title: spec.title || null, note: spec.note || null, items } });
  }
  closeContextMenu() {
    this.setState({ ctxMenu: null });
  }
  // Streaming bubbles (shared by Coach + Code; Voice keeps its own variant
  // with speech): upsert the in-flight reply so the answer appears while
  // it's still being written — job.partial arrives from the shared poll.
  // ---------- the glass (9 Sep 2026) ----------
  // His report: a Leader answer full of research he did not want shortened,
  // and no way to follow it by ear. Panels now rise as Nova speaks. These
  // three keep the state small and quiet — each returns null from the
  // updater when nothing actually changed, because they run on a 150ms poll
  // and a whole-app re-render per tick is the thing P7 fixed.
  resetGlass() {
    // THE WALL STAYS BETWEEN TURNS (the reel test, 8 Nov 2026): the lookup's
    // cards are his references until a new lookup replaces them, "clear the
    // screen", or sleep. Clearing them here emptied the wall at the start of
    // "what's on the screen", so Nova said nothing was up and "clear them,
    // all but the Wired page" had nothing to match. The beats and the model's
    // own panels are the turn's; those still start fresh.
    this.setState((s) => ({ glassBeats: [], glassVisuals: keepLookupVisuals(s.glassVisuals), glassSpokenTo: 0 }));
  }
  setGlassBeats(beats) {
    this.setState((s) => {
      const cur = s.glassBeats || [];
      if (cur.length === beats.length && cur.every((b, i) => b.key === beats[i].key && b.at === beats[i].at)) return null;
      return { glassBeats: beats };
    });
  }
  // BRING BACK WHAT I SHOWED YOU (8 Nov 2026): the server's record of a past
  // lookup (lib/wallRecall.js) puts its cards back on the wall or the rail
  // under their own lk: keys, as a new lookup would; the line is code's.
  async recallGlass(cmd) {
    const q = String(cmd?.raw || '').trim();
    if (!q) return '';
    try {
      const conn = getConnection();
      if (!conn) return 'The Mac is not connected, sir.';
      const r = await api.glassRecall(conn, q);
      if (r?.entry?.cards && Object.keys(r.entry.cards).length) {
        const entry = r.entry;
        this.setState((s) => ({ askLookup: { query: entry.query, name: entry.name, recalled: entry.id, done: true }, glassVisuals: { ...dropLookupVisuals(s.glassVisuals), ...entry.cards } }));
        // the board is the answer (mockup 126 state 5): two words, said by the glass
        return "It's up.";
      }
      return r?.line || '';
    } catch (e) {
      return `I couldn't reach the record, sir: ${e.message}.`;
    }
  }

  absorbVisuals(v) {
    const keys = Object.keys(v || {});
    if (!keys.length) return;
    this.setState((s) => {
      const cur = s.glassVisuals || {};
      if (keys.every((k) => cur[k])) return null;
      return { glassVisuals: { ...cur, ...v } };
    });
  }
  // the VOICE moves the glass, never the clock: this is called from the TTS
  // queue's onPlay, at the instant a sentence's audio begins
  raiseGlass(spokenTo) {
    this.setState((s) => ((s.glassSpokenTo || 0) >= spokenTo ? null : { glassSpokenTo: spokenTo }));
  }
  applyStreamPartial(chatKey, who, text) {
    this.setState((s) => {
      const chat = [...s[chatKey]];
      const idx = chat.map((m) => !!m.streaming).lastIndexOf(true);
      if (idx === -1) chat.push({ who, text, streaming: true });
      else chat[idx] = { ...chat[idx], text };
      return { [chatKey]: chat };
    });
  }
  finalizeStream(chatKey, msg, extra) {
    this.setState((s) => {
      const chat = [...s[chatKey]];
      const idx = chat.map((m) => !!m.streaming).lastIndexOf(true);
      if (idx === -1) chat.push(msg);
      else chat[idx] = msg;
      return { [chatKey]: chat, ...extra };
    });
  }
  typeIn(key, who, text, after) {
    // P7 closed: two setStates per message (push + typing-flag clear), not
    // one per tick — the reveal animation runs inside the TypeText leaf,
    // so a demo reply no longer reconciles the whole tree ~12×/sec.
    this.setState(s => ({ [key]: [...s[key], { who, text, typing: true }] }));
    const ms = Math.ceil(text.length / 12) * 80 + 160;
    const t = setTimeout(() => {
      this.setState(s => {
        const arr = s[key].slice();
        const last = arr[arr.length - 1];
        if (last && last.typing) arr[arr.length - 1] = { ...last, typing: false };
        return { [key]: arr };
      });
      if (after) after();
    }, ms);
    this.ivs.push(t);
  }

  // The view-model for every screen, composed from per-domain builders in
  // src/vals/. Order matters: earlier builders add shared derived values to
  // ctx (rotation, todayRoutine, reviewPage, shoppingItems, ...) that later
  // builders consume — valsMission reads from all three data domains, and
  // valsChrome builds the nav counts last. The order and the composition live
  // in src/vals/compose.js; since 2 Nov 2026 (fluidity audit finding 2) a
  // builder whose inputs did not change since the last commit is not run
  // again: its last result is handed back. composeVals() there is the old
  // every-builder version, kept as the reference the memo is tested against.
  renderVals() {
    const st = this.state;
    const ctx = {
      st,
      userName: USER_NAME,
      wakeWord: WAKE_WORD,
      // connection truth — everything user-visible about live/demo/offline hangs off these
      demoMode: st.connectionStatus === 'demo',
      isOffline: st.connectionStatus === 'offline',
      lastSyncLabel: st.lastSyncAt
        ? new Date(st.lastSyncAt).toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' })
        : null,
      // Every nav path (sidebar, dock, More sheet, palette) funnels through
      // this one factory, so warming the target's chunk here covers all of
      // them at once. Called on the CLICK — by then idle prefetch has almost
      // always already loaded it and this is a no-op (import() is memoized);
      // it only earns its keep on a tap that beat the prefetch.
      // a tab or sidebar hop is INSTANT, the way iOS switches tabs — the
      // cross-fade stays for programmatic navigations (a chat route landing
      // on Code, a job tray row), where the app is moving him, not he it
      // `instant` is back, and it means "no page SNAPSHOT" — not "no motion".
      // Turning view transitions on for navigation made the dock glitch: a
      // snapshot of a backdrop-filtered element bakes in the backdrop it had
      // when it was captured, so while the page changed underneath, the dock
      // was showing stale blurred content and then hard-cutting back to live
      // glass. Naming the chrome to exclude it only moved the problem — it
      // still gets its own snapshot, and that snapshot is still wrong.
      // Glass and snapshots are incompatible, and no amount of naming fixes
      // it. The content animates instead (see navigate()), which leaves the
      // bar and dock as live DOM that is never captured at all.
      // (2 Nov 2026) made once per instance, not per render: a builder that
      // reads ctx.go would otherwise see a new function on every commit and
      // could never be skipped (src/vals/compose.js).
      go: this.ctxGo || (this.ctxGo = (screen) => () => { warmScreen(screen); this.navigate(screen, { paletteOpen: false, instant: true }); }),
      // …and again on pointerdown, which lands ~100ms before the click. Idle
      // prefetch has usually loaded everything already, so both are normally
      // no-ops (import() is memoized) — this only earns its keep on a tap
      // that beats the prefetch, which is exactly the cold-boot tap that
      // used to stall on a chunk parse.
      warm: this.ctxWarm || (this.ctxWarm = (screen) => () => warmScreen(screen)),
    };
    if (!this.valsMemo) this.valsMemo = createValsMemo();
    // the in-app proof (scripts/fluidity.mjs --verify): build it the old way
    // too, from the same untouched ctx, and record any difference; off unless
    // the flag is set
    const verify = typeof window !== 'undefined' && !!window.__novaValsVerify;
    const pristine = verify ? { ...ctx } : null;
    const v = this.valsMemo.compose(this, ctx);
    if (verify) verifyVals(this, pristine, v);
    return v;
  }

  // A research job dispatched from the conversation: poll the SAME pending
  // record the Inbox shows. When the brief lands, the message grows a
  // sources panel + the normal confirm chip (approving files the note).
  // NOT approving by voice here — the brief arrives minutes later and a
  // "yes" then could belong to anything; the chip is the confirm surface.
  watchVoiceResearch(conn, recordId) {
    const patch = (fn) => this.setState((s) => ({ voiceChat: s.voiceChat.map((m) => (m.research?.recordId === recordId ? fn(m) : m)) }));
    this.startPoll(`voiceResearch:${recordId}`, () => api.inboxItem(conn, recordId), {
      intervalMs: 5000, timeoutMs: 8 * 60_000,
      onReady: ({ record }) => {
        patch((m) => ({
          ...m,
          research: { ...m.research, status: 'done', title: record.decision.title, body: record.decision.payload.body },
          proposal: { recordId, title: `File "${record.decision.title}" into the vault`, status: 'pending' },
        }));
        // FINISHED WORK COMES BACK BY ITSELF (the Rose study §2.5, 8 Nov 2026):
        // while he is on Nova's page with the voice on, the brief is SAID with
        // its counts and one offer; a plain "yes" puts it on the glass. The
        // island (hidden while a wall is up) is for when he is elsewhere.
        const title = record.decision.title;
        const body = record.decision.payload?.body || '';
        if (this.state.screen === 'voice' && this.state.voiceSpeak && !document.hidden) {
          this.sayLine(briefDoneLine(title, briefCounts(body)));
          this.setState({ voicePendingOffer: { kind: 'brief-show', recordId, title, body } });
        } else {
          this.announceAway({ here: this.state.screen === 'voice', title: 'Research brief ready', text: title, tone: 'nova', go: () => this.navigate('voice') });
        }
      },
      onError: (msg) => patch((m) => ({ ...m, research: { ...m.research, status: 'error', error: msg } })),
    });
  }
  // The map drawn — tap an agent on the Ops fleet to expand its detail
  // (skills owned + last receipts); tapping again, or another agent, moves it.
  toggleOpsAgent(id) {
    this.setState({ opsOpenAgentId: this.state.opsOpenAgentId === id ? null : id });
  }
  // THE SKILL SETS (mockup 97). Ops' "Org map | Skill sets" switch on the
  // phone; the sidebar's agents on the Mac open it on that agent. The
  // payload is fetched when the view opens and after every answer, never on
  // the sync: nothing on it changes between looks.
  setOpsView(view) {
    this.setState({ opsView: view === 'skillsets' ? 'skillsets' : 'orgmap' });
    if (view === 'skillsets') this.loadSkillSets();
  }
  openSkillSets(agentId = null) {
    this.navigate('ops');
    this.setState({ opsView: 'skillsets', skillFocusId: agentId || null });
    this.loadSkillSets();
  }
  loadSkillSets() {
    if (this.state.connectionStatus === 'demo') return;
    const conn = getConnection();
    if (!conn) return;
    api.skillSets(conn)
      .then((r) => this.setState({ liveSkillSets: r, skillSetsError: null }))
      .catch((e) => this.setState({ skillSetsError: e.message || 'unreachable' }));
  }
  // The open sheet is a history level, for the recipe's reason: the back
  // swipe and Back close it rather than leaving Ops underneath it.
  openSkillSheet(id) {
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (st?.novaOverlay === 'skillsheet') window.history.replaceState({ ...st, skillSheetId: id }, '');
      else window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'skillsheet', skillSheetId: id }, '');
    }
    this.setState({ skillSheetId: id, skillFocusId: id });
  }
  closeSkillSheet() {
    if (typeof window !== 'undefined' && window.history.state?.novaOverlay === 'skillsheet') { window.history.back(); return; }
    this.setState({ skillSheetId: null });
  }
  skillSheetFromHistory() {
    const st = typeof window === 'undefined' ? null : window.history.state;
    const onEntry = st?.novaOverlay === 'skillsheet';
    if (!onEntry && this.state.skillSheetId) return { skillSheetId: null };
    if (onEntry && st.skillSheetId && this.state.skillSheetId !== st.skillSheetId) return { skillSheetId: st.skillSheetId };
    return {};
  }
  // HIS ANSWER TO A SUGGESTED SKILL. A tick files it on the build list (an
  // Inbox record on the skill-backlog route, with Undo); a cross retires it
  // for 60 days, with Undo. Neither grants a skill. Demo answers stay on
  // this screen and write nothing.
  skillSuggestion(verb, s, agentId) {
    const put = (patch) => this.setState((p) => {
      const next = { ...p.skillAnswers };
      if (patch === null) delete next[s.id]; else next[s.id] = { ...(next[s.id] || {}), ...patch };
      return { skillAnswers: next };
    });
    const state = verb === 'accept' ? 'accepted' : verb === 'dismiss' ? 'dismissed' : null;
    if (this.state.connectionStatus === 'demo') { put(state ? { state, agent: agentId, skill: s.skill } : null); return; }
    const conn = getConnection();
    if (!conn) return;
    put(state ? { state, agent: agentId, skill: s.skill, busy: true, error: null } : { busy: true });
    api.skillSuggestion(conn, s.id, verb)
      .then(() => {
        put(state ? { busy: false } : null);
        this.loadSkillSets();
        if (verb !== 'dismiss') this.refreshInbox();
      })
      .catch((e) => {
        if (state) put(null); else put({ busy: false });
        this.toastMsg(`That didn’t go through: ${e.message}`);
      });
  }
  talkAboutSkill(s, agentId) {
    const name = { mealprep: 'Chef', cfo: 'CFO' }[agentId] || (agentId ? agentId[0].toUpperCase() + agentId.slice(1) : 'an agent');
    this.talkAboutInbox(`Talk me through a skill you suggested for ${name}: “${s.skill}”.${s.count ? ` The evidence: ${s.count} ${s.evidence} (${s.source}).` : ''} Is it worth building, and what would it take?`);
  }
  // WORKING ON THIS MAC. The Ops screen polls its own small endpoint while
  // it is open and stops the moment it is not — a list of live windows is
  // only worth refreshing while someone is looking at it, and it is the one
  // slice on the screen that genuinely changes minute to minute.
  //
  // The FIRST paint comes from the ops payload's `sessions` slice (already
  // cached offline), so the section is never blank while the first poll is
  // in flight; every poll after that replaces it.
  startMacSessionsPoll() {
    const tick = async () => {
      const conn = getConnection();
      if (!conn) return;
      try {
        this.setState({ liveMacSessions: await api.macSessions(conn) });
      } catch (e) {
        // an unreachable Mac is honest absence, not an empty list
        this.setState({ liveMacSessions: { error: 'Nova could not read what is running on the Mac just now.', groups: [], summary: 'Nova could not read what is running on the Mac just now.', detail: e.message } });
      }
    };
    tick();
    if (this.macSessionsTimer) clearInterval(this.macSessionsTimer);
    this.macSessionsTimer = setInterval(tick, 20_000);
  }
  stopMacSessionsPoll() {
    if (this.macSessionsTimer) clearInterval(this.macSessionsTimer);
    this.macSessionsTimer = null;
  }
  async showMacSession(sessionId) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ macSessionBusyId: sessionId, macSessionNote: null });
    try {
      const r = await api.showMacSession(conn, sessionId);
      this.setState({ macSessionNote: r.how === 'attached'
        ? 'Opening it in a new Terminal window.'
        : r.how === 'terminal'
          ? 'Nova could not find its window, so it opened Terminal for you.'
          : 'It is in front of you now.' });
    } catch (e) {
      this.setState({ macSessionNote: e.message });
    } finally {
      this.setState({ macSessionBusyId: null });
    }
  }
  // CONTROL FROM NOVA (13 Oct 2026): open a session to read its last words,
  // message it, stop it, or start a new one. The server holds the rules
  // (lib/claudeSessionsLive.js); this only asks and reports what it said.
  toggleMacSession(sessionId) {
    clearInterval(this.macTalkTimer);
    if (this.state.macSessionOpenId === sessionId) {
      this.setState({ macSessionOpenId: null, macSessionTalk: null, macSessionDraft: '' });
      return;
    }
    this.setState({ macSessionOpenId: sessionId, macSessionTalk: { loading: true, turns: [] }, macSessionDraft: '', macSessionNote: null });
    this.loadMacSessionTalk(sessionId);
    // its words keep arriving while it is open; stops when it is closed
    this.macTalkTimer = setInterval(() => {
      if (this.state.macSessionOpenId !== sessionId) { clearInterval(this.macTalkTimer); return; }
      if (!document.hidden) this.loadMacSessionTalk(sessionId);
    }, 6000);
  }
  async loadMacSessionTalk(sessionId) {
    const conn = getConnection();
    if (!conn) return;
    try {
      const { turns } = await api.macSessionConversation(conn, sessionId);
      if (this.state.macSessionOpenId === sessionId) this.setState({ macSessionTalk: { loading: false, turns: turns || [] } });
    } catch (e) {
      if (this.state.macSessionOpenId === sessionId) this.setState((s) => ({ macSessionTalk: { loading: false, turns: s.macSessionTalk?.turns || [], error: e.message } }));
    }
  }
  async sendMacSession(sessionId) {
    const conn = getConnection();
    const text = (this.state.macSessionDraft || '').trim();
    if (!conn || !text || this.state.macSessionSending) return;
    this.setState({ macSessionSending: true, macSessionNote: null });
    try {
      const r = await api.messageMacSession(conn, sessionId, text);
      this.setState({ macSessionDraft: '', macSessionNote: r.how === 'copied'
        ? 'Sent, but Claude Code started a copy of it rather than continuing it. The copy is listed as its own session.'
        : r.how === 'moved'
          ? 'Sent. Its window on your Mac closed and it carries on in the background; its reply lands here.'
          : 'Sent. Its reply lands here.' });
      this.startMacSessionsPoll();
      setTimeout(() => this.loadMacSessionTalk(sessionId), 2500);
    } catch (e) {
      this.setState({ macSessionNote: e.message });
    } finally {
      this.setState({ macSessionSending: false });
    }
  }
  async stopMacSession(sessionId) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ macSessionBusyId: sessionId, macSessionNote: null });
    try {
      await api.stopMacSession(conn, sessionId);
      this.setState({ macSessionNote: 'Stopped. Its conversation is kept, and a message carries it on.' });
      this.startMacSessionsPoll();
    } catch (e) {
      this.setState({ macSessionNote: e.message });
    } finally {
      this.setState({ macSessionBusyId: null });
    }
  }
  async startMacSession(workspace) {
    const conn = getConnection();
    const text = (this.state.macSessionStartDraft || '').trim();
    if (!conn || !text || this.state.macSessionStarting) return;
    this.setState({ macSessionStarting: true, macSessionNote: null });
    try {
      await api.startMacSession(conn, workspace, text);
      this.setState({ macSessionStartDraft: '', macSessionStartFor: null, macSessionNote: 'Started on your Mac. It is listed below; open it to follow along.' });
      this.startMacSessionsPoll();
    } catch (e) {
      this.setState({ macSessionNote: e.message });
    } finally {
      this.setState({ macSessionStarting: false });
    }
  }
  async closeMacSession(sessionId) {
    const conn = getConnection();
    if (!conn) return;
    this.setState({ macSessionBusyId: sessionId, macSessionConfirmId: null, macSessionNote: null });
    try {
      const r = await api.closeMacSession(conn, sessionId);
      // The server says what actually happened; a clear it could not make is reported as such.
      this.setState({ macSessionNote: r.ok === false ? (r.error || 'Nova could not close that one.') : r.how === 'cleared' ? 'Cleared.' : 'Closed. The conversation is kept.' });
      this.startMacSessionsPoll();
    } catch (e) {
      this.setState({ macSessionNote: e.message });
    } finally {
      this.setState({ macSessionBusyId: null });
    }
  }
  // The overnight queue — work handed to Nova for the 03:30 window.
  overnightAdd(question) {
    const conn = getConnection();
    const q = (question ?? this.state.overnightInput).trim();
    if (!conn || !q) return;
    api.overnightAdd(conn, q).then((r) => {
      this.setState({ liveOvernight: r, overnightInput: '' });
      this.toastMsg('Queued for tonight — the brief lands in your Inbox by morning');
    }).catch((e) => this.toastMsg(e.message));
  }
  // Studio's overnight work — the outline drafts in the 03:30 window and is
  // pending in the Inbox by morning. Queued from the idea page, by him.
  queueIdeaOutlineOvernight(id) {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    api.overnightAddOutline(conn, id).then((r) => {
      this.setState({ liveOvernight: r });
      this.toastMsg('Queued for tonight — the outline is in your Inbox by morning');
    }).catch((e) => this.toastMsg(e.message));
  }
  overnightRemove(id) {
    const conn = getConnection();
    if (!conn) return;
    api.overnightRemove(conn, id).then((r) => this.setState({ liveOvernight: r })).catch((e) => this.toastMsg(e.message));
  }
  overnightRunNow() {
    const conn = getConnection();
    if (!conn) return;
    api.overnightRun(conn).then(() => {
      this.toastMsg('Running the queue now — briefs land in the Inbox as they finish');
      setTimeout(() => { const c = getConnection(); if (c) api.overnight(c).then((r) => this.setState({ liveOvernight: r })).catch(() => {}); }, 2000);
    }).catch((e) => this.toastMsg(e.message));
  }
  // Voice-confirmed actions: approving is DETERMINISTIC — the same Inbox
  // approve endpoint the rails already trust; the model never writes.
  // "Yes" to the offer Nova made: hand the video it just opened to the
  // Watcher, on the existing rails (transcript pulled locally, the read
  // review-gated in his Inbox).
  acceptWatchOffer(offer) {
    const conn = getConnection();
    if (!conn || !offer?.url) return;
    this.gateModelChoice('watch', (model) => {
      api.videoWatchDirect(conn, offer.url, '', model).then(() => {
        const line = 'On it — the Watcher has it. The read lands in your Inbox.';
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speak(line);
        this.refreshLiveData();
      }).catch((e) => {
        const line = `I couldn't hand that to the Watcher: ${e.message}`;
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: line }] }));
      });
    });
  }
  // Coach proposed a program change; he answered. Approving APPLIES it (a
  // re-filed exercise moves every past set with it) and leaves an undo in
  // the Inbox; declining closes it so it stops being raised.
  // COACH CHANGES THE PLAN — always via this confirm sheet (his rule: the
  // button must confirm, and give him room to type "add the new one but
  // keep the old one" before anything moves).
  openCoachApply({ recordId = null, fix = null, proposal = '' }) {
    this.setState({ coachApplyPending: { recordId, fix, proposal }, coachApplyNote: '', coachApplyBusy: false });
  }
  cancelCoachApply() {
    if (this.state.coachApplyBusy) return; // a running change can't be un-asked
    this.setState({ coachApplyPending: null, coachApplyNote: '' });
  }
  confirmCoachApply() {
    const conn = getConnection();
    const p = this.state.coachApplyPending;
    if (!conn || !p || this.state.coachApplyBusy) return;
    const note = this.state.coachApplyNote.trim();
    this.setState({ coachApplyBusy: true });
    const done = (msg) => {
      this.setState({ coachApplyPending: null, coachApplyNote: '', coachApplyBusy: false });
      if (msg) this.toastMsg(msg);
      this.refreshLiveData();
    };
    api.coachApply(conn, { recordId: p.recordId || undefined, fix: p.fix || undefined, proposal: p.proposal || undefined, note: note || undefined })
      .then((r) => {
        if (r.jobId) {
          // Coach is reading his note — poll; the plan updates when it lands
          this.toastMsg('Coach is working your note into the plan…');
          this.startPoll('coachApply', () => api.coachApplyJob(conn, r.jobId), {
            intervalMs: 1500,
            timeoutMs: 3 * 60_000,
            onReady: (job) => done(job.result?.summary || 'Done — the plan is updated. Undo lives in your Inbox.'),
            onError: (msg) => { this.setState({ coachApplyBusy: false }); this.toastMsg('Coach could not apply that: ' + msg); },
          });
          return;
        }
        done(`${r.summary} — undo lives in your Inbox.`);
      })
      .catch((e) => { this.setState({ coachApplyBusy: false }); this.toastMsg('Could not apply: ' + e.message); });
  }
  resolveCoachAsk(recordId, approve) {
    const conn = getConnection();
    if (!conn) return;
    const call = approve ? api.inboxApprove(conn, recordId) : api.inboxDiscard(conn, recordId);
    call.then(() => {
      this.toastMsg(approve ? 'Done — your weekly volume just re-counted. Undo lives in your Inbox.' : 'Noted — Coach will leave it.');
      this.refreshLiveData();
    }).catch((e) => this.toastMsg('Could not apply that: ' + e.message));
  }
  // ─── COACH'S SUGGESTIONS (25 Sep 2026) ───────────────────────────────────
  // His ask: approve, discuss or turn down each change in Train, and SEE it
  // happen. The answer rides the same rails as the Inbox (approve applies —
  // every one-tap fix now acts — discard declines), so nothing here writes
  // on its own. The card animates on OUR state; the record is the truth.
  coachSuggestionCards() {
    return coachSuggestions(this.state.liveInbox?.items || [], {
      routines: this.state.liveWorkoutRoutines || [], schedule: this.state.liveWorkoutSchedule || {},
    });
  }
  setCoachSug(id, patch) {
    this.setState((s) => ({ coachSug: { ...(s.coachSug || {}), [id]: { ...((s.coachSug || {})[id] || {}), ...patch } } }));
  }
  openCoachSuggestions() {
    this.setState({ trainTab: 'coach' }, () => requestAnimationFrame(() => {
      document.querySelector('[data-coach-deck]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  }
  // Resolves once the answer is ON THE RECORD (the tick never draws before
  // the change is made); the fold-away runs on its own after.
  async answerCoachSuggestion(id, verdict) {
    const conn = getConnection();
    const cards = this.coachSuggestionCards();
    const index = cards.findIndex((c) => c.id === id);
    const card = cards[index];
    if (!conn || !card) return false;
    const now = (this.state.coachSug || {})[id]?.state;
    // one answer per card while it is in flight; a card whose record is
    // pending again after it folded ('gone') is a fresh question
    if (now && !['open', 'error', 'gone'].includes(now)) return false;
    const yes = verdict === 'yes';
    // this answer's number: an Undo that brings the card back bumps it, and
    // the fold-away timers below stand down when it no longer matches
    const seq = (this.sugSeq = (this.sugSeq || 0) + 1);
    const still = () => (this.state.coachSug || {})[id]?.seq === seq;
    this.setCoachSug(id, { state: yes ? 'working' : 'declining', verdict, card, index, seq });
    if (this.state.coachDiscuss === id) this.setState({ coachDiscuss: null });
    const started = performance.now();
    try {
      if (yes) await api.inboxApprove(conn, id);
      else await api.inboxDiscard(conn, id);
    } catch (e) {
      // the server's reason stays on the card ("X is no longer in Push"), not only in a toast
      this.setCoachSug(id, { state: 'error', verdict: null, error: String(e.message || '').replace(/[.\s]+$/, '') });
      notify({ title: yes ? "That change didn't go through" : "Couldn't turn that down", message: `${e.message}. Nothing changed.`, tone: 'warn' });
      return false;
    }
    // the closing pill reads for a beat before the tick, even on a fast Mac
    const beat = Math.max(0, 380 - (performance.now() - started));
    if (beat) await new Promise((r) => setTimeout(r, beat));
    this.setCoachSug(id, { state: yes ? 'done' : 'declined' });
    if (yes && card.via === 'draft') {
      // an observation with no one-tap edit: the yes asks Coach to draft the
      // concrete change, which arrives as new cards on this deck
      this.setState({ trainTab: 'coach' });
      this.doCoach(`Yes — make this a change: ${card.headline}.${card.why ? ` ${card.why}` : ''} Propose the exact edits.`);
    } else if (yes) {
      notify({
        id: `sug:${id}`, tone: 'done', title: 'Coach made the change',
        message: `${card.headline}${card.routine ? ` · ${card.routine.name}` : ''}`, duration: 6000,
        action: { label: 'Undo', run: () => this.reopenCoachSuggestion(id, { undo: true }) },
      });
    } else if (!yes) {
      notify({
        id: `sug:${id}`, tone: 'info', title: 'Turned down', message: card.headline, duration: 5000,
        action: { label: 'Undo', run: () => this.reopenCoachSuggestion(id) },
      });
    }
    setTimeout(() => { if (still()) this.setCoachSug(id, { state: 'leaving' }); }, yes ? 950 : 420);
    setTimeout(() => {
      if (!still()) return;
      this.setCoachSug(id, { state: 'gone' });
      this.refreshInbox();
      if (yes) this.refreshLiveData();
    }, yes ? 1300 : 760);
    return true;
  }
  // One do-all: every one-tap change, in order, each ticking as it lands.
  // Observations stay — they are a conversation, not a tap.
  async answerAllCoachSuggestions() {
    const open = this.coachSuggestionCards().filter((c) => c.via === 'approve' && !['working', 'done', 'declining', 'declined', 'leaving'].includes((this.state.coachSug || {})[c.id]?.state));
    for (const c of open) {
      // eslint-disable-next-line no-await-in-loop -- sequential on purpose: one routine file, one change at a time
      await this.answerCoachSuggestion(c.id, 'yes');
    }
  }
  // UNDO, from the island: the card comes back waiting, where it was. A yes
  // is undone first (his plan is put back), then asked again; a no is simply
  // asked again. Until the refresh lands, the card shows from its snapshot.
  async reopenCoachSuggestion(id, { undo = false } = {}) {
    const conn = getConnection();
    if (!conn) return;
    const headline = (this.state.coachSug || {})[id]?.card?.headline || 'That change';
    if (undo) {
      try { await api.inboxUndo(conn, id); } catch (e) {
        notify({ title: "Couldn't undo that", message: `${e.message}. Nothing changed.`, tone: 'warn' });
        return;
      }
    }
    try { await api.inboxReopen(conn, id); } catch (e) {
      notify(undo
        ? { title: 'Undone', message: `Your plan is back as it was, but the card could not come back: ${e.message}.`, tone: 'warn' }
        : { title: "Couldn't bring it back", message: `${e.message}.`, tone: 'warn' });
      this.refreshInbox();
      if (undo) this.refreshLiveData();
      return;
    }
    this.sugSeq = (this.sugSeq || 0) + 1;
    this.setCoachSug(id, { state: 'open', verdict: null, seq: this.sugSeq });
    this.refreshInbox();
    if (undo) this.refreshLiveData();
    notify({ id: `sug:${id}`, tone: 'info', title: undo ? 'Undone' : 'Back on the deck', message: `${headline} is waiting on you again.`, duration: 3600 });
  }
  // DISCUSS STARTS THE CONVERSATION (his report, 25 Sep: tapping Discuss
  // "didn't actually seem to let me discuss apart from me typing into the
  // chat manually"). It only focused the box and waited, so a tap that
  // promised a conversation opened a blank page. Now Coach speaks first: what
  // the change does, why, what it costs, and one question back to him. What
  // he says next goes with the card (doCoach's `about`). If Coach is already
  // mid-answer, the box is focused as before and he is told why.
  discussCoachSuggestion(id) {
    const card = this.coachSuggestionCards().find((c) => c.id === id);
    const live = getConnection() && this.state.connectionStatus !== 'demo';
    this.setState({ coachDiscuss: id, trainTab: 'coach' }, () => {
      if (card && live && !this.state.coachBusy) {
        this.doCoach(`Talk me through this one: ${card.headline}`, { opening: true });
        return;
      }
      if (this.state.coachBusy) notify({ tone: 'info', title: 'Coach is still answering', message: 'Say what you think about this change once that answer lands; it will go to Coach with the card.', duration: 3600 });
      requestAnimationFrame(() => {
        const el = document.querySelector('[data-coach-input]');
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { el?.focus({ preventScroll: true }); } catch { /* old engine */ }
      });
    });
  }
  clearCoachDiscuss() { this.setState({ coachDiscuss: null }); }

  // Accept (or decline) a Coach proposal from inside the conversation. YES
  // approves the record on the rails — the SAME deterministic apply the
  // Inbox performs, with the same undo — so nothing new writes to his plan;
  // the only thing that changed is where he is allowed to say yes.
  // ONE "DO ALL" (his standing rule: decisions are a tick or a cross each,
  // and one do-all). Applies every still-open change on that message in
  // order, each on its own rails with its own undo, then says so once.
  async applyAllCoachProposals(at) {
    const conn = getConnection();
    const msg = this.state.coachChat.find((m) => m.at === at);
    const open = (msg?.proposals || []).filter((p) => p.status === 'open');
    if (!conn || !open.length) return;
    let done = 0;
    const failed = [];
    for (const p of open) {
      this.setState((s) => ({ coachChat: s.coachChat.map((m) => (m.at !== at ? m : { ...m, proposals: m.proposals.map((x) => (x.recordId === p.recordId ? { ...x, status: 'working' } : x)) })) }));
      try {
        await api.inboxApprove(conn, p.recordId);
        done += 1;
        this.setState((s) => ({ coachChat: s.coachChat.map((m) => (m.at !== at ? m : { ...m, proposals: m.proposals.map((x) => (x.recordId === p.recordId ? { ...x, status: 'done' } : x)) })) }));
      } catch (e) {
        failed.push(`${p.title}: ${e.message}`);
        this.setState((s) => ({ coachChat: s.coachChat.map((m) => (m.at !== at ? m : { ...m, proposals: m.proposals.map((x) => (x.recordId === p.recordId ? { ...x, status: 'error', error: e.message } : x)) })) }));
      }
    }
    this.refreshLiveData();
    this.refreshInbox();
    const line = `Done — ${done} change${done === 1 ? '' : 's'} in your program; each one's undo is in your Inbox.${failed.length ? ` ${failed.length} didn't apply and ${failed.length === 1 ? 'is' : 'are'} still waiting there: ${failed.join('; ')}.` : ''}`;
    this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'coach', text: line }] }));
  }
  resolveCoachChatProposal(recordId, approve) {
    const conn = getConnection();
    if (!conn || !recordId) return;
    const mark = (status, extra) => this.setState((s) => ({
      coachChat: s.coachChat.map((m) => {
        const hit = m.proposal?.recordId === recordId || m.proposals?.some((p) => p.recordId === recordId);
        if (!hit) return m;
        return {
          ...m,
          proposal: m.proposal?.recordId === recordId ? { ...m.proposal, status, ...extra } : m.proposal,
          proposals: m.proposals?.map((p) => (p.recordId === recordId ? { ...p, status, ...extra } : p)),
        };
      }),
    }));
    mark('working');
    const call = approve ? api.inboxApprove(conn, recordId) : api.inboxDiscard(conn, recordId);
    call.then(() => {
      mark(approve ? 'done' : 'dismissed');
      if (approve) { this.refreshLiveData(); this.refreshInbox(); }
      const line = approve
        ? "Done — it's in your program. Undo is in your Inbox."
        : 'Left it alone — your program is unchanged.';
      this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'coach', text: line }] }));
    }).catch((e) => {
      mark('error', { error: e.message });
      this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'system', text: `Couldn't ${approve ? 'apply' : 'dismiss'} that: ${e.message}. It's still pending in your Inbox.` }] }));
    });
  }
  // ——— THE BRIEF'S CLOSE: one question at a time ———
  // Each step speaks its own question, puts its own card on the glass, and
  // waits. Yes/no can be tapped or spoken (the existing spoken-yes gate
  // handles the words). Answering files it on the rails — the same
  // approve/discard the Inbox screen uses, same undo — and the next question
  // follows. LATER leaves it pending and moves on, which has to stay
  // frictionless or the whole ritual becomes something to dread.
  startBriefQueue(decisions, remaining = 0) {
    if (!decisions?.length) return;
    // never interrupt the Intake mid-interview — the questions stay in the Inbox
    if (this.state.intake) return;
    // Ask from the setState CALLBACK, and hand the list down explicitly.
    // Reading this.state.briefQueue straight after setState finds the OLD
    // value (React has not committed yet), so the first question silently
    // did nothing: no card, no words, just an answer bar for a question he
    // was never asked.
    this.setState(
      { briefQueue: decisions, briefQueueIdx: 0, briefQueueRemaining: remaining },
      () => this.askBriefQuestion(0, decisions),
    );
  }
  askBriefQuestion(idx, list) {
    const q = (list || this.state.briefQueue || [])[idx];
    if (!q) return;
    this.putCard(q.card);
    this.setState((s) => ({
      briefQueueIdx: idx,
      voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: q.question, briefAsk: { recordId: q.recordId, idx } }],
      // the spoken-yes gate already understands one pending proposal — point
      // it at whichever question is live, so "yes" works without a tap
      voicePendingProposal: { recordId: q.recordId, title: q.label },
    }));
    if (this.state.voiceSpeak) this.speakTtsSentence(q.question, () => {});
  }
  answerBriefQuestion(recordId, answer) {
    const { briefQueue, briefQueueIdx } = this.state;
    if (!briefQueue) return;
    if (answer === 'later') {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: 'Later' }] }));
    } else {
      this.resolveVoiceProposal(recordId, answer === 'yes');
    }
    this.advanceBriefQueue(briefQueueIdx + 1);
  }
  advanceBriefQueue(next) {
    const { briefQueue, briefQueueRemaining } = this.state;
    if (!briefQueue) return;
    if (next < briefQueue.length) {
      // a beat of air between answering and the next question, so it reads as
      // a conversation rather than a form
      clearTimeout(this.briefQueueT);
      this.briefQueueT = setTimeout(() => this.askBriefQuestion(next), 700);
      return;
    }
    const left = briefQueueRemaining;
    const line = left > 0
      ? `That's the important ones, sir. ${left} more ${left === 1 ? 'is' : 'are'} waiting in your Inbox whenever you want them.`
      : "That's everything that needed you, sir. Nothing else is waiting.";
    this.setState((s) => ({
      briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0,
      voicePendingProposal: null,
      voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }],
    }));
    this.clearStage();
    if (this.state.voiceSpeak) this.speakTtsSentence(line, () => {});
  }
  endBriefQueue() {
    clearTimeout(this.briefQueueT);
    this.setState({ briefQueue: null, briefQueueIdx: 0, briefQueueRemaining: 0, voicePendingProposal: null });
    this.clearStage();
  }
  // A plan is decomposed by a model AFTER the chat acknowledged it. Watch
  // the record until it is pending, then put the plan itself in the
  // transcript with the same yes/no chip a proposal carries — so "yes"
  // (spoken or typed) approves it, and nothing runs before he has read it.
  //
  // THE WATCH COUNTS ITS OWN POLLS, NOT THE CLOCK (1 Nov 2026). It gave up
  // four minutes after it began by wall time; his phone slept from 00:00:28 to
  // 00:04:25 while the revised plan was drawn, the first tick after waking was
  // past the deadline, and the plan never came up. Timers do not run while iOS
  // has the page frozen, so a tick budget only spends time he was here for.
  // `quiet`: the line he just heard (a status answer) already said it is on
  // screen. `redraw`: he said he cannot see it, so it is drawn even if an
  // earlier line already holds it.
  watchPlanProposal(recordId, { quiet = false, redraw = false } = {}) {
    const conn = getConnection();
    if (!conn) return;
    if (!redraw && this.planProposalWatch === recordId) return; // already on it
    this.planProposalWatch = recordId;
    let ticks = 0;
    const tick = async () => {
      if (this.planProposalWatch !== recordId) return; // a newer plan took over
      if ((ticks += 1) > 120) { this.planProposalWatch = null; return; }
      let rec = null;
      try { rec = await api.inboxItem(conn, recordId); } catch { /* keep polling */ }
      rec = rec?.record || rec;
      if (!rec || rec.status === 'classifying') { setTimeout(tick, 2000); return; }
      this.planProposalWatch = null;
      if (rec.status !== 'pending') return; // errored: the Inbox says why
      // never two copies of one plan, unless he asked to see it again
      if (!redraw && (this.state.voiceChat || []).some((m) => m.proposal?.recordId === recordId)) return;
      const title = rec.decision?.title || 'The plan';
      const body = rec.decision?.body || '';
      const proposal = rec.planOk ? { recordId, title, status: 'pending', kind: 'plan' } : undefined;
      this.setState((s) => ({
        voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: body ? `${title}\n${body}` : title, proposal }],
        voicePendingProposal: proposal ? { recordId, title } : s.voicePendingProposal,
      }));
      if (!quiet && this.state.voiceSpeak && rec.planOk) this.speakTtsSentence('The plan is on screen, sir — say yes to run it.');
    };
    setTimeout(tick, redraw ? 0 : 1500);
  }
  // THE REPORT COMES BACK TO THE CONVERSATION.
  //
  // His report, 21 Sep: a plan he delegated from the chat finished into the
  // Inbox as "approve to file a note" — "this does not give me a succinct
  // response from Nova itself about what actions to actually take … Nova
  // should then be telling me that it is ready to continue the conversation."
  // He approved it in the chat; the chat never mentioned it again.
  //
  // So: once a plan is RUNNING, watch it, and when it settles come back to
  // the room he set it from. Three ways out — walk me through it, take it to
  // the Coach, keep it — because the report is the START of a decision, not
  // a filing job. (A step used to be able to pause at a dollar limit and point
  // at a card; no job carries a cap since 23 Sep 2026, so it cannot.)
  //
  // The watch survives a reclaim (localStorage, the same mechanism
  // novaos.askJob proved) and the server may have started the run without
  // this tab — boot re-attaches to any plan that is still classifying.
  watchPlanRun(recordId) {
    const conn = getConnection();
    if (!conn || !recordId) return;
    if (this.planRunWatch === recordId) return; // already on it
    this.planRunWatch = recordId;
    try { localStorage.setItem('novaos.planRun', JSON.stringify({ recordId, startedAt: Date.now() })); } catch { /* best-effort */ }
    const started = Date.now();
    const stop = () => {
      if (this.planRunWatch === recordId) this.planRunWatch = null;
      try { localStorage.removeItem('novaos.planRun'); } catch { /* best-effort */ }
    };
    const say = (text, planReport) => {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text, planReport }] }));
      this.refreshInbox();
    };
    const tick = async () => {
      if (this.planRunWatch !== recordId) return; // superseded or stopped
      // A real plan runs in minutes, not hours. Past forty the watcher lets
      // go rather than polling a dead record forever — the Inbox still holds
      // whatever happened, and says so honestly.
      if (Date.now() - started > 40 * 60_000) { stop(); return; }
      let rec = null;
      try { rec = await api.inboxItem(conn, recordId); } catch { setTimeout(tick, 5000); return; }
      rec = rec?.record || rec;
      if (!rec || rec.id !== recordId) { stop(); return; }
      if (rec.status === 'error') {
        stop();
        say(`The plan stopped before it finished — ${rec.error || 'no reason was recorded'}. Its card in your Inbox has what it did get.`, { recordId, status: 'error' });
        return;
      }
      if (rec.finishedAt) {
        stop();
        const opening = reportOpening(rec.decision?.payload?.body || '');
        // a step that failed can run again, and he is told how in one line
        // (server/routes/voice.js: "retry" on a finished plan)
        const failed = (rec.plan?.steps || []).filter((s) => s.status === 'failed' || s.status === 'skipped').length;
        const retryLine = failed ? `Say retry to run the failed step${failed === 1 ? '' : 's'} again.` : '';
        say(['The report is back.', opening, retryLine].filter(Boolean).join('\n'), { recordId, status: 'open' });
        if (this.state.voiceSpeak) this.speakTtsSentence('The report is back, sir — say the word and I will walk you through it.');
        return;
      }
      setTimeout(tick, 5000);
    };
    // a plan that is ALREADY finished (a re-attach, or an approve of one that
    // ran while he was away) answers on the first look
    setTimeout(tick, 2000);
  }
  // THE QUESTION HE ACTUALLY HAS about a finished plan, asked for him. The
  // report ends in a numbered "What I would change"; this is the sentence
  // that turns it into a conversation, and both the chat chip and the Home
  // card send exactly it, so the two cannot drift.
  planWalkThroughQuestion() {
    // THE JARVIS WALK-THROUGH (his ask, 21 Sep; design/JARVIS-REPORT-PLAN.md).
    // The glass contract already teaches the body and program panels; this
    // sentence asks for them by name so the report is SHOWN as it is read —
    // the muscle on the figure, his program with the drop, the changes he
    // can tick — rather than left to the model's discretion on a long turn.
    return 'Walk me through what the plan found, the way Jarvis would: the two or three things that matter, then the concrete changes you would make to my program and why. As you go, put each muscle you judge on screen with a body panel, then the routine it comes from as a program panel with the exercise you would drop and the one the evidence protects, and finish with the numbered changes as steps I can tick.';
  }
  walkThroughPlan() {
    this.navigate('voice');
    // after the screen swap, so the answer lands in a transcript he is looking at
    clearTimeout(this.planWalkTimer);
    this.planWalkTimer = setTimeout(() => this.askNova(this.planWalkThroughQuestion()), 250);
  }
  // The same question, to the Coach, on the Coach's own screen — the existing
  // forward rail (sendIntent's r.forward) rather than a second path.
  takePlanToCoach() {
    this.navigate('workouts', { trainTab: 'coach' });
    this.doCoach(this.planWalkThroughQuestion());
  }
  // KEEP IT — the ordinary Inbox approve, from the chat, with the chip
  // flipping only once the server has confirmed the write.
  keepPlanReport(recordId, at) {
    const conn = getConnection();
    if (!conn) return;
    const mark = (status) => this.setState((s) => ({
      voiceChat: s.voiceChat.map((m) => (m.at === at ? { ...m, planReport: { ...m.planReport, status } } : m)),
    }));
    mark('keeping');
    api.inboxApprove(conn, recordId).then(() => {
      mark('kept');
      this.refreshInbox();
      haptic('commit');
    }).catch((e) => {
      mark('open');
      this.toastMsg(`Couldn't keep it: ${e.message}`);
    });
  }
  // Undo something done by voice: the same rail as the Inbox's undo. The
  // strip flips only when the server confirms the revert.
  undoVoiceAct(recordId, at) {
    const conn = getConnection();
    if (!conn) return;
    api.inboxUndo(conn, recordId).then(() => {
      this.setState((s) => ({ voiceChat: s.voiceChat.map((m) => (m.at === at && m.acted ? { ...m, acted: { ...m.acted, status: 'undone' } } : m)) }));
      this.refreshInbox?.();
    }).catch((e) => this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: `Couldn't undo that: ${e.message}` }] })));
  }
  // SETTINGS BY VOICE (src/settingsVoice.js). Appearance and speech are
  // client state — no server verb can reach them — so they run here, through
  // the same setters the Settings screen calls. Strict: only a phrasing that
  // names a real setting AND a real value matches; everything else is a
  // conversation and goes to Nova.
  trySettingsVoice(q) {
    const cmd = parseSettings(q);
    if (!cmd) return false;
    if (cmd.kind === 'theme') {
      // Daylight is an Apple-family palette; asking for it carries the style
      if (cmd.needsAppleStyle && this.state.novaStyle === 'command') this.setNovaStyle('cupertino');
      this.setNovaTheme(cmd.value);
    } else if (cmd.kind === 'style') this.setNovaStyle(cmd.value);
    else if (cmd.kind === 'core') this.setCoreStyle(cmd.value);
    else if (cmd.kind === 'calm') this.setCalmMode(cmd.value);
    else if (cmd.kind === 'speak') this.setVoiceSpeak(cmd.value);
    else if (cmd.kind === 'wake') this.setWakeWord(cmd.value);
    else return false;
    haptic('commit');
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }, { at: Date.now() + 1, who: 'nova', text: cmd.said }], orbInput: '' }));
    // speaking the confirmation of "stop speaking" would be a joke at his expense
    if (this.state.voiceSpeak && !(cmd.kind === 'speak' && cmd.value === false)) this.speakTtsSentence(cmd.said);
    return true;
  }
  // THE GYM BY VOICE (src/gymVoice.js — phase 3 of the Verbs plan). A live
  // workout is this client's state, so "80 for 8", "next", "skip it",
  // "finish" run HERE, instantly, and the cockpit on Train shows the set as
  // it is spoken. Outside a session, "start push day" starts one. Anything
  // the parser is not sure about falls through to the normal front door.
  tryGymVoice(q) {
    const s = this.state;
    const say = (text, extra = {}) => {
      this.setState((st) => ({ voiceChat: [...st.voiceChat, { at: Date.now(), who: 'you', text: q }, { at: Date.now() + 1, who: 'nova', text, ...extra }], orbInput: '' }));
      if (s.voiceSpeak) this.speakTtsSentence(text);
    };
    const live = s.workoutSession && !s.editingSessionId;
    if (live) {
      const cmd = parseInSession(q);
      if (!cmd) return false;
      const out = applyInSession(cmd, s.workoutSession);
      if (out.finish) {
        this.setState({ voicePendingOffer: { kind: 'gym-finish' } });
        say(out.said);
        return true;
      }
      if (out.later) { this.saveWorkoutForLater(); say(out.said); return true; }
      if (!out.said) return false;
      if (out.session !== s.workoutSession) {
        this.setState({ workoutSession: out.session });
        haptic(out.undoable ? 'commit' : 'tick');
      }
      say(out.said, { gym: true });
      return true;
    }
    const start = parseStart(q);
    if (!start) return false;
    const routines = s.liveWorkoutRoutines || [];
    if (!routines.length) return false; // demo or offline — the front door answers
    let routine = null;
    if (start.today) {
      const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()];
      const id = s.liveWorkoutSchedule?.[day];
      routine = routines.find((r) => r.id === id) || null;
      if (!routine) { say(id === 'active-rest' ? 'Today is an active-rest day — nothing scheduled to start.' : "Nothing is scheduled today — name the routine and I'll start it."); return true; }
    } else {
      const m = matchRoutine(routines, start.name);
      if (!m.hit) { if (/which one/.test(m.why)) { say(m.why); return true; } return false; } // a miss is not a gym command
      routine = m.hit;
    }
    this.startWorkoutSession(routine);
    haptic('commit');
    const first = routine.exercises?.[0];
    say(`${routine.name} started${first ? ` — ${first.name} first` : ''}. Say the weight and reps as you go; "next", "skip it", "finish".`, { gym: true });
    return true;
  }
  resolveVoiceProposal(recordId, approve) {
    const conn = getConnection(); if (!conn) return;
    const mark = (status, extra) => this.setState((s) => ({
      voicePendingProposal: s.voicePendingProposal?.recordId === recordId ? null : s.voicePendingProposal,
      voiceChat: s.voiceChat.map((m) => (m.proposal?.recordId === recordId ? { ...m, proposal: { ...m.proposal, status, ...extra } } : m)),
    }));
    // A PLAN IS NOT A FILING. Approving one starts minutes of work whose
    // report has to come back HERE (watchPlanRun) — and "Undo lives in your
    // Inbox" would be a lie about a thing that has not happened yet.
    const isPlan = (this.state.voiceChat || []).some((m) => m.proposal?.recordId === recordId && m.proposal.kind === 'plan');
    const isProject = (this.state.voiceChat || []).some((m) => m.proposal?.recordId === recordId && m.proposal.projectBrief);
    const call = approve ? api.inboxApprove(conn, recordId) : api.inboxDiscard(conn, recordId);
    call.then((resp) => {
      mark(approve ? 'done' : 'dismissed');
      // a project's brief: its own line, from the record his yes just made
      if (isProject && approve) { this.afterProjectApproved(resp?.record); return; }
      if (isProject) {
        const line = 'Not made. Tell me what to change, or say never mind.';
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speak(line);
        return;
      }
      if (approve && isPlan) this.watchPlanRun(recordId);
      if (approve) { this.refreshLiveData(); this.refreshCalendarCard(); }
      const line = approve
        ? (isPlan ? 'Running it now, sir — I’ll bring the report back here the moment it lands.' : 'Done — it’s in. Undo lives in your Inbox.')
        : 'Left alone — nothing changed.';
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
      if (this.state.voiceSpeak) this.speak(line);
    }).catch((e) => {
      mark('error', { error: e.message });
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: `Couldn’t ${approve ? 'approve' : 'dismiss'} that: ${e.message}. It’s still pending in your Inbox.` }] }));
    });
  }
  // THE MAC'S CODE PANELS, NOTED ON THE LINE THEY RODE (1 Nov 2026): kind,
  // title and source only, for the history drawer's thumbs. conversationSync
  // picks the record's fields by name, so this never reaches the record.
  noteMacPanels(at, panels) {
    if (!Number.isFinite(at) || !Array.isArray(panels)) return;
    this.setState((s) => ({ voiceChat: s.voiceChat.map((m) => (m.at === at && m.who !== 'you' ? { ...m, macPanels: panels } : m)) }));
  }
  // UNDO A PROPOSAL HE SAID YES TO, from where he said it (the Mac's
  // calendar panel, 1 Nov 2026): the inbox rails' own undo (the record's
  // undoData), never a second path. The line says it was taken back.
  undoVoiceProposal(recordId) {
    const conn = getConnection(); if (!conn || !recordId) return;
    api.inboxUndo(conn, recordId)
      .then(() => {
        this.setState((s) => ({ voiceChat: s.voiceChat.map((m) => (m.proposal?.recordId === recordId ? { ...m, proposal: { ...m.proposal, status: 'undone' } } : m)) }));
        this.refreshInbox(); this.loadCalendarRange();
      })
      .catch((e) => this.toastMsg('Could not undo: ' + e.message));
  }
  // `text`: the live value handed over by the LocalInput composer, which may
  // not have reached App state yet (see LocalInput.jsx). Called without one
  // — the SEND button, a programmatic send — it falls back to state, which
  // is correct there because a click blurs the field and flushes it first.
  doOrb(text) {
    let q = (typeof text === 'string' ? text : this.state.orbInput).trim(); if (!q) return;
    this.lastSent = null;   // a new turn: the last one's continuation window is gone
    // NOT WHAT I SAID, RESENT (27 Oct 2026): the line he corrected stops
    // offering the fix; the interview undoes what the misheard answer filed
    // and files this instead; Ask Nova hears it as a correction in the same
    // conversation, with any answer to the misheard words dropped.
    const fix = this.state.fixing;
    if (fix) {
      this.setState((s) => ({ fixing: null, voiceChat: s.voiceChat.map((m) => (m.who === 'you' && m.at === fix.at ? { ...m, corrected: true } : m)) }));
      if (fix.kind === 'profile' && this.state.profileTalk) { this.answerProfileTalk(q, { retract: true }); return; }
      q = `Correction: ${q}`;
      if (this.state.voiceBusy || this.replyStreaming) { const fixed = q; this.setState({ orbInput: '' }); this.dropAnswerInFlight(null, () => this.askNova(fixed)); return; }
    }
    // THE PRE-ASK CLOCK (18 Oct 2026): 1.4 to 2.3 s passed on the phone between
    // his words coming back from the Mac and /api/ask leaving, on 3 of 4
    // measured turns. It starts when the words landed (noteTurnHeard; the
    // bottom-bar mic has no such hook, so it starts here) and each step up to
    // the send is timed, so the receipt names the slow one.
    this.turnWordsAt = this.heardAt && Date.now() - this.heardAt < 5000 ? this.heardAt : Date.now();
    this.heardAt = 0;
    this.preAskMarks = [];
    const mark = (name, t0) => { this.preAskMarks.push([name, Date.now() - t0]); };
    this.noteHeardHim();  // he answered, so whatever opened this turn was right
    this.resumeConv(); // anything sent un-pauses the conversation loop
    // inside the user gesture — unlocks audio on iOS. A turn that ended on
    // his silence has no gesture to spend, so the unlock waits until the ask
    // has left (askNova): it sets the audio session, which is not free on iOS
    // and never needed before the request goes.
    const gesture = typeof navigator === 'undefined' || !navigator.userActivation || navigator.userActivation.isActive;
    if (gesture) { const t0 = Date.now(); this.primeSpeech(); mark('prime', t0); } else { this.primeAfterAsk = true; setTimeout(() => this.flushPrime(), 0); }
    const tRoutes = Date.now();
    // A short plain yes/no right after a proposal is a CONFIRMATION, not a
    // question — approve or dismiss deterministically, no model in the loop.
    // an offer Nova just made ("shall I have the Watcher digest it?") takes
    // the yes first — it is the most recent thing said, so it is what "yes"
    // means. Anything else moves the conversation on and the offer lapses.
    // mid-Intake, his words are answers — the interview owns them until it ends
    if (this.state.intake && this.answerIntake(q)) return;
    // talking About you through: his words are answers until he says stop
    if (this.state.profileTalk && this.answerProfileTalk(q)) return;
    const offer = this.state.voicePendingOffer;
    if (offer && getConnection() && this.state.connectionStatus !== 'offline') {
      const yes = /^(yes|yep|yeah|sure|ok|okay|do it|go ahead|please do|go on|yes please)[.!\s]*$/i.test(q);
      const no = /^(no|nope|nah|don't|dont|leave it|skip|skip it|not now|no thanks)[.!\s]*$/i.test(q);
      if (yes || no) {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '', voicePendingOffer: null }));
        if (yes && offer.kind === 'gym-finish') this.finishWorkoutSession();
        else if (yes && offer.kind === 'browse-press') this.pressFromGlass(offer.recordId, offer.title);
        else if (yes && offer.kind === 'browse-open') this.openBrowserUrl(offer.url);
        else if (yes && offer.kind === 'brief-show') { const card = briefCard(offer.title, offer.body); if (card) { this.putCard(card); this.sayLine('On screen, sir.'); } else this.sayLine('There is nothing in it to show yet, sir.'); }
        else if (yes && offer.kind === 'briefing-resume') { this.navigate('briefing'); this.playBriefing(offer.from || 0); }
        else if (yes && offer.kind === 'project-first-move') this.startProjectFirstMove(offer);
        else if (yes && offer.kind === 'project-start-another') this.startAnotherProject(offer.text);
        else if (yes) this.acceptWatchOffer(offer);
        else {
          const line = 'As you wish, sir.';
          this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
          if (this.state.voiceSpeak) this.speak(line);
        }
        return;
      }
      this.setState({ voicePendingOffer: null });
    }
    // "go on" after a turn that held its rest: code says the rest at once,
    // no model call (src/turnFold.js). A bare yes counts only when the turn
    // ended by asking and no decision is waiting on that yes.
    const heldLine = this.latestReply();
    if (asksForRest(q, heldLine, { pending: !!this.state.voicePendingProposal })) {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
      this.revealHeld(heldLine.at);
      return;
    }
    if (this.tryBriefingVoice(q)) return;
    // asked on the Briefing's own stage (round 2): the briefing rides along
    if (this.state.screen === 'briefing' && this.state.briefingAsk && this.askAboutBriefing(q)) return;
    if (this.tryBrowseVoice(q)) return;
    if (this.tryPortalVoice(q)) return;
    if (this.tryWrapVoice(q)) return;
    if (this.tryNumbersPaceVoice(q)) return;
    if (this.tryProfileTalkVoice(q)) return;
    if (this.tryIntakeVoice(q)) return;
    if (this.tryGymVoice(q)) return;
    if (this.trySettingsVoice(q)) return;
    const pending = this.state.voicePendingProposal;
    if (pending && getConnection() && this.state.connectionStatus !== 'offline') {
      // "just make the changes and implement them" (1 Nov 2026, 20:56): his
      // instruction to apply what the Coach has waiting IS his yes
      const yes = /^(yes|yep|yeah|sure|ok|okay|do it|go ahead|confirm|approve|approved|yes please|please do|go for it|make it so|lock it in)[.!\s]*$/i.test(q)
        || /^(?:(?:all ?right|alright|ok(?:ay)?|cool|yes|yep|sure|no worries)[,.! ]+)*(?:just )?(?:make|apply|implement|do|put in|go ahead (?:and|with)|lock in) (?:the |those |these |all (?:the |of the )?)?(?:changes?|updates?|them|it|that)\b/i.test(q);
      const no = /^(no|nope|nah|don't|dont|leave it|skip|skip it|cancel|not now|never mind|nevermind)[.!\s]*$/i.test(q);
      const later = /^(later|not now|skip|hold it|come back to (it|that)|leave it for now)[.!\s]*$/i.test(q);
      if (yes || no || later) {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
        // during the brief's close, an answer also moves to the next question
        if (this.state.briefQueue) this.answerBriefQuestion(pending.recordId, later ? 'later' : yes ? 'yes' : 'no');
        else this.resolveVoiceProposal(pending.recordId, yes);
        return;
      }
      // Anything else mid-close is a QUESTION ABOUT THE DECISION, not a
      // change of subject. This used to (a) kill the whole queue, (b) drop
      // the pending decision, and (c) hand his words to Ask Nova with no
      // mention of the question Nova had asked FOUR SECONDS EARLIER — so
      // "what's the point of leaving it on my list?" was answered with
      // "what specifically? The drafts in Inbox, one of the pending
      // videos…". A conversation that cannot follow its own question is
      // the failure he named. Now: the queue PAUSES (the answer bar stays,
      // yes/no/later still files it), and the ask carries the live decision
      // as context — deterministically, code deciding what Nova must know,
      // never hoping the model guesses.
      if (this.state.briefQueue) {
        const cur = this.state.briefQueue[this.state.briefQueueIdx];
        const preamble = `[Mid-brief decision context: you just asked him — "${cur?.question || pending.title}" (pending draft: "${pending.title}"). His message below is a follow-up about THAT decision. Answer it directly from the real data, briefly. Then remind him a yes, no, or later files it — the question is still open.]`;
        this.setState({ orbInput: '' });
        this.askNova(q, preamble);
        return;
      }
      // Outside the queue the pending draft used to be DISCARDED here — so a
      // clarifying question about a proposal threw the proposal away, and
      // the answer came back blind for the same reason the queue's did. It
      // now stays live: the ask's situation block names it, and his yes/no
      // still files it after the digression. The yes-regex is strict full-
      // sentence matching, so a "yes" buried in a later remark can't trip it.
    }
    // a configured backend → the real Ask Nova pipeline, even while the
    // status is still 'connecting' (the ask itself proves the connection);
    // ONLY demo mode gets the scripted preview
    const conn = getConnection();
    if (conn) {
      if (this.state.connectionStatus === 'offline') {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: q }, { at: Date.now(), who: 'system', text: 'Offline — reconnect to the Mac to ask Nova.' }], orbInput: '' }));
        return;
      }
      // a project being set up by voice owns his words (the intake's turn),
      // as the interview does: no front-door job takes them
      if (this.state.voiceIntake) { this.setState({ orbInput: '' }); this.askNova(q); this.flushPrime(); return; }
      // the front door first: a link or a command starts the job it names,
      // and only what is left is a question for Ask Nova
      if (this.routeFromChat(q)) { this.flushPrime(); return; }
      mark('routes', tRoutes);
      this.setState({ orbInput: '' });
      this.askNova(q);
      this.flushPrime();
      return;
    }
    this.setState(s => ({ orbChat: [...s.orbChat, { at: Date.now(), who: 'you', text: q }], orbInput: '' }));
    setTimeout(() => this.typeIn('orbChat', 'nova', orbReply(q)), 480);
  }
  // THE MIC IS OPENING — boot the answer's machinery now, while he talks.
  // Spawning the conversation's process costs ~2.2s and assembling a cold
  // conversation's context ~2.4s; both used to land after his last word.
  // Called from every path that opens the microphone.
  prewarmAsk() {
    const conn = getConnection();
    if (!conn) return;
    const now = Date.now();
    if (this.lastPrewarm && now - this.lastPrewarm < 4000) return; // one per turn, not per keystroke
    this.lastPrewarm = now;
    api.prewarmAsk(conn, this.state.voiceSessionId || null);
    // Warm the SPEAKING side too, while he is still talking. The ElevenLabs
    // path already prewarms; the browser path paid its voice-list resolve on
    // the first sentence instead. Resolving here moves that off the critical
    // path — and it is safe to call unconditionally because it only reads.
    this.resolveSpeechVoice();
  }
  // "STAND DOWN" — the spoken way out. A conversation he can't end by
  // talking isn't a conversation; it's a machine that has to be tapped.
  // Matched on the CLIENT and never sent to the model: this is about the
  // microphone, and a round-trip to be told to stop listening is absurd.
  // Deliberately narrow — it must never eat a real question that happens to
  // contain the words.
  // "go to sleep" is NOT here (8 Nov 2026): it is the server's standby (lib/standby.js),
  // which darkens the wall and answers "are you there?"; a stand-down only closed the mic
  static STAND_DOWN = /^\s*(?:ok(?:ay)?|alright|right|hey nova)?[,\s]*(?:nova[,\s]*)?(?:stand down|stop listening|that'?s all|that'?ll be all|nothing else|never ?mind|dismissed|thank you,? that'?s all)\s*[.!]?\s*$/i;
  // REPLY IN PLACE — his ask, 21 Sep 2026 (src/ReplySheet.jsx carries the
  // why). A banner, a nudge or a report can open the one composer over the
  // current screen with its own words as the situation, so his answer lands
  // as a follow-on rather than a fresh question Nova has to guess the
  // subject of. `speak` opens the mic with the sheet, for a banner that was
  // read to him aloud.
  openReply({ text, title = null, source = 'banner', recordId = null, speak = false } = {}) {
    if (!text) return;
    if (!getConnection()) { this.toastMsg('Not connected to your Mac — check Settings.'); return; }
    this.stopSpeaking();
    this.setState({ replyTo: { key: Date.now(), text: String(text), title, source, recordId, speak: !!speak && !!this.state.voiceSpeak, draft: '', busy: false, status: null } });
    dismissIsland('greet');
  }
  closeReply() { this.setState({ replyTo: null }); }
  setReplyDraft(draft) { this.setState((s) => (s.replyTo ? { replyTo: { ...s.replyTo, draft } } : null)); }
  // The banner's full text rides in front of his words, in the same bracketed
  // situation block Ask Nova already reads as ground truth and never repeats
  // back. The reply shows where he is — the presence pop-up — and in the
  // transcript, so the conversation stays one conversation.
  sendReply(text) {
    const r = this.state.replyTo;
    const q = String(text || r?.draft || '').trim();
    if (!r || !q) return;
    const context = `[He is replying to something you showed him as a banner${r.title ? ` ("${r.title}")` : ''}. Its full text was: "${r.text}". Treat his next words as his answer to it and carry straight on — do not restate the banner or ask what he means by "this".]`;
    this.setState({ replyTo: null, liveTalkOn: true, liveTextOpen: true, liveAsk: q, liveReply: '' });
    this.primeSpeech();
    this.askNova(q, context);
  }
  // NOT NOW IS NOT SILENCE. A reminder for nine tomorrow, filed by the verbs'
  // deterministic path (lib/verbs.js reminder.set), and Nova's receipt read
  // back — never a dropped banner.
  replyNotNow() {
    const r = this.state.replyTo;
    const conn = getConnection();
    if (!r || !conn) return;
    const what = (r.title || r.text).replace(/\s+/g, ' ').trim().slice(0, 90);
    this.setState((s) => ({ replyTo: { ...s.replyTo, busy: true, status: 'Filing a reminder…' } }));
    api.ask(conn, `remind me about ${what} tomorrow at 9`).then((resp) => {
      const said = resp?.text || "I'll remind you tomorrow morning.";
      this.setState({ replyTo: null, liveTalkOn: true, liveTextOpen: true, liveAsk: 'Not now', liveReply: said });
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: `Not now — ${what}` }, { at: Date.now(), who: 'nova', text: said }] }));
      if (this.state.voiceSpeak) this.speakTtsSentence(said, () => {});
    }).catch((e) => {
      this.setState((s) => ({ replyTo: s.replyTo ? { ...s.replyTo, busy: false, status: `Could not file it — ${e.message}` } : null }));
    });
  }
  maybeStandDown(text) {
    if (!App.STAND_DOWN.test(String(text || ''))) return false;
    this.stopSpeaking({ interrupt: false });
    this.lastInterrupt = null;   // he told Nova to stop: nothing unsaid is owed
    this.setState({
      voiceConvMode: false, voiceConvPaused: true, voiceReplyWindow: false,
      liveTalkOn: false, liveTextOpen: false, liveMicOpen: false, liveInput: '', orbInput: '',
      modelChoicePending: null, // "stop" cancels a pending research/watch model choice too
    });
    this.toastMsg('Standing down, sir.');
    return true;
  }
  // Put a card on the glass as its line begins. The one it replaces slides
  // into the rail — the reference's history stack, so the numbers he has
  // already heard stay readable while the brief runs on.
  putCard(card, { focus = true, replaceSame = false } = {}) {
    if (!card) return;
    this.setState((s) => ({
      stageCard: card,
      // his 21-Aug note: the chat beside it is distracting — when Nova puts
      // something on the glass, everything else blurs back, exactly like the
      // reel, so one thing at a time has his attention. A job narrating its
      // own progress (narrateJobs) passes focus:false — a two-minute research
      // run must not blur the app five times while he is doing something else.
      stageFocus: focus ? true : s.stageFocus,
      // replaceSame: a panel with the hero's own label is that panel updated
      // (the research panel as each worker returns), not a new one — it
      // takes the hero's place instead of pushing five copies into the rail
      stageHistory: s.stageCard && !(replaceSame && s.stageCard.label === card.label) ? [s.stageCard, ...s.stageHistory].slice(0, 6) : s.stageHistory,
    }));
  }
  clearStage() { this.setState({ stageCard: null, stageHistory: [], stageFocus: false }); }
  // Tap a spent card in the rail to bring it back to the middle. The one it
  // displaces goes into the rail, so nothing is ever lost by looking.
  // THE EXERCISE SHEET. His report, 5 Sep: the 3D figure was nowhere in the
  // exercise library — it existed only as a chat panel. This pulls the same
  // panel from the same builder and shows it in a sheet over Train.
  // `vtKey` is the shared-element name the ROW that opened this was wearing, so
  // the sheet can morph out of it. Passed in rather than derived: four surfaces
  // open this sheet and all key by name, and two elements sharing a
  // view-transition-name aborts the transition outright.
  openExerciseCard(name, vtKey = null) {
    const conn = getConnection();
    if (!conn || !name) return;
    // The answer can beat the sheet: withTransition defers the open, and with
    // no Mac the request fails at once, so the failure found no sheet to land
    // in and the skeleton spun forever (found by the offline walk, 2 Nov).
    // Whichever comes second reads the other's result.
    this.exerciseSheetResult = null;
    this.withTransition(() => this.setState(() => ({
      exerciseSheet: this.exerciseSheetResult?.name === name ? this.exerciseSheetResult : { name, vtKey, loading: true, panel: null, error: null },
    })));
    const land = (result) => {
      this.exerciseSheetResult = result;
      this.setState((s) => (s.exerciseSheet?.name === name ? { exerciseSheet: result } : null));
    };
    // every card he has opened is kept on this phone, so with no Mac it
    // opens as it was, saying when (offline mode, 2 Nov 2026)
    const kept = `panel:exercise:${name.toLowerCase()}`;
    api.panel(conn, { panel: 'exercise', name })
      .then((panel) => { land({ name, vtKey, loading: false, panel, error: null }); idbSet(kept, { savedAt: new Date().toISOString(), panel }).catch(() => {}); })
      .catch(async (e) => {
        const copy = isOfflineError(e) ? await idbGet(kept).catch(() => null) : null;
        land(copy?.panel
          ? { name, vtKey, loading: false, panel: copy.panel, error: null, asOf: copy.savedAt }
          : { name, vtKey, loading: false, panel: null, error: e.message });
      });
  }
  closeExerciseCard() { this.setState({ exerciseSheet: null }); }
  focusCard(card) {
    if (!card) return;
    this.setState((s) => ({
      stageCard: card,
      stageFocus: true,
      stageHistory: [s.stageCard, ...s.stageHistory.filter((c) => c !== card)].filter(Boolean).slice(0, 6),
    }));
  }
  dismissStage() { this.setState({ stageFocus: false }); }
  // A card is a snapshot of the moment it was spoken — so anything that
  // CHANGES the calendar has to re-pull it, or the glass keeps showing times
  // Nova itself just moved (his 21-Aug bug, screenshot attached to the ask).
  refreshCalendarCard() {
    const conn = getConnection();
    if (!conn) return;
    const isCal = (c) => c && c.kind === 'list' && /ON THE CALENDAR/.test(c.label || '');
    const { stageCard, stageHistory } = this.state;
    if (!isCal(stageCard) && !(stageHistory || []).some(isCal)) return;
    api.glassToday(conn).then(({ card }) => {
      if (!card) return;
      this.setState((s) => ({
        stageCard: isCal(s.stageCard) ? card : s.stageCard,
        stageHistory: (s.stageHistory || []).map((c) => (isCal(c) ? card : c)),
      }));
    }).catch(() => { /* the stale card is better than a broken screen; the vault is still truth */ });
  }

  // THE MORNING BRIEF, on the first open of the day. His ask: Nova opens the
  // day itself — the fleet's overnight work, the shape of the day, what it
  // wants him to keep in mind, and a question to help him prepare. It opens
  // the Voice screen because that is where the conversation lives, and it
  // leaves the mic open at the end so he can just answer.
  maybeMorningBrief() {
    if (!getConnection() || this.state.demoMode) return;
    // NOT ON HIS PHONE (his instruction, 8 Dec 2026: "stop the automatic brief
    // when I open Nova on my phone"). Opening Nova there lands where he left
    // it and stays quiet; the brief is one tap away (BRIEF). The Mac keeps
    // its morning brief.
    if (!isMacDevice()) return;
    const today = new Date().toDateString();
    let last = null;
    try { last = localStorage.getItem('novaos.morningBrief'); } catch { /* private mode */ }
    if (last === today) return;
    // ONE TRUTH, NOT ONE PER DEVICE. This flag lived only in localStorage, so
    // being briefed on his phone left the Mac certain he hadn't been — and it
    // briefed him again, on top of a book analysis he was running. Ask the
    // server, which is the only place that knows about every device.
    const conn0 = getConnection();
    if (conn0) {
      api.briefState(conn0).then((st) => {
        if (st?.briefedToday) {
          try { localStorage.setItem('novaos.morningBrief', today); } catch { /* private mode */ }
          clearTimeout(this.morningT);
        }
        // the sibling once-a-day memories ride the same answer: greeted today
        // on any device stands the doorman down here; a ritual done anywhere
        // is done here
        if (st?.greet?.date === st?.today) {
          try { localStorage.setItem('novaos.voiceGreet', JSON.stringify({ date: today, at: Date.parse(st.greet.at) || Date.now() })); } catch { /* private mode */ }
        }
        const doneElsewhere = Object.entries(st?.rituals || {}).filter(([, d]) => d === st?.today).map(([k]) => k);
        if (doneElsewhere.length) {
          const done = { ...(this.state.ritualDone || {}) };
          for (const k of doneElsewhere) done[k] = today;
          try { localStorage.setItem('novaos.ritualDone', JSON.stringify(done)); } catch { /* private mode */ }
          this.setState({ ritualDone: done });
        }
      }).catch(() => { /* offline: the local flag still guards the common case */ });
    }
    const h = new Date().getHours();
    if (h < 4 || h >= 12) return; // a "morning" brief at 9pm is a nuisance, not a briefing
    // THE DAY IS NOT MARKED BRIEFED HERE. It used to be, and that is why he
    // opened Nova, watched it land on Voice and sit there loading, and then
    // had to press BRIEF himself: the flag was committed BEFORE the brief
    // ran, so every failure downstream (offline at the 2.2s mark, voiceBusy
    // when runShow fired, a stalled /api/show) burned the whole day silently
    // and there was no second attempt. Mark it only once it has actually
    // spoken — see markBriefedToday().
    // let the app settle and the connection prove itself before it speaks
    this.morningT = setTimeout(() => {
      if (this.state.connectionStatus === 'offline') return;
      // the brief IS the greeting today — stand the doorman down BEFORE we
      // land on Voice, or Nova says hello over the top of its own brief
      try {
        localStorage.setItem('novaos.voiceGreet', JSON.stringify({ date: today, at: Date.now() }));
      } catch { /* private mode */ }
      this.navigate('voice');
      this.prewarmAsk();
      setTimeout(() => this.runShow('morning', { auto: true }), 700);
    }, 2200);
  }
  // Committed only when the brief has real content on screen. Keeping this
  // separate from maybeMorningBrief is the whole point: "we tried" and "he
  // was briefed" are different facts and must not share a flag.
  markBriefedToday() {
    const today = new Date().toDateString();
    try { localStorage.setItem('novaos.morningBrief', today); } catch { /* private mode */ }
    // and tell the server, so his other devices stop counting down to a
    // brief he has already heard
    const conn = getConnection();
    if (conn) api.markBriefDelivered(conn, 'morning').catch(() => {});
  }
  // iOS gates audio behind a user gesture: playing a muted element and an
  // empty utterance during the tap unlocks both paths for the async reply.
  // the deferred unlock (doOrb): runs once, after the ask has left
  flushPrime() {
    if (!this.primeAfterAsk) return;
    this.primeAfterAsk = false;
    this.primeSpeech();
  }
  primeSpeech() {
    // ONCE PER TAP (11 Nov 2026). The core's tap reaches here twice in one
    // task (NovaThread.startTalking, then toggleConvMode), and each pass
    // claims the session and plays the silent clip: double the audio work in
    // the very moment the microphone is about to be asked for.
    const at = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.primedAt && at - this.primedAt < 80) return;
    this.primedAt = at;
    try {
      claimForSpeech(); // the session type is HIS choice — see audioSession.js
      resumeAudioGraph(); // inside the gesture — the one moment iOS lets a suspended graph wake
      if (!this.sharedAudio) {
        // THE UNLOCK MUST PLAY SOMETHING REAL. `new Audio()` with no src
        // rejects play() instantly on iOS (NotSupportedError), which spends
        // the gesture on nothing — the element stays locked, every later
        // play() is refused, and the catch turns that into SILENCE with the
        // text still appearing. That was Nova saying nothing on his phone.
        // A tiny silent WAV is a real source, so the unlock actually takes.
        this.sharedAudio = new Audio(SILENT_WAV);
        this.sharedAudio.playsInline = true;
        this.sharedAudio.preload = 'auto';
      }
      // THE UNLOCK MUST PLAY SILENCE — and by this point it usually would
      // not have. drainTtsQueue reassigns sharedAudio.src to each TTS blob as
      // it plays, so this element is left holding the LAST SENTENCE NOVA
      // SPOKE. Calling play() on it to "unlock audio" therefore replayed that
      // sentence, at full volume, on every gesture: tapping the core on his
      // phone repeated the same greeting word for word every single time
      // (byte-identical, because it was the same blob), and the mic could not
      // open over the top of it — "Dictation: aborted".
      //
      // Only reset when nothing is genuinely playing, or a gesture mid-reply
      // would cut Nova off in the middle of a sentence.
      if (!this.ttsPlaying && this.sharedAudio.src !== SILENT_WAV) {
        try { this.sharedAudio.pause(); } catch { /* already idle */ }
        this.sharedAudio.src = SILENT_WAV;
      }
      // Re-play the silent clip on EVERY gesture, not just the first: iOS
      // re-locks the element after an interruption (a call, a route change,
      // the screen locking), and each gesture is a free chance to reclaim it.
      const unlock = this.sharedAudio.play();
      if (unlock?.then) {
        unlock.then(() => { this.audioUnlocked = true; })
          .catch(() => { this.audioUnlocked = false; });
      } else this.audioUnlocked = true;
      if (window.speechSynthesis && !this.speechPrimed) {
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
        this.speechPrimed = true;
      }
    } catch { /* best-effort */ }
  }
  // The Morning Show / Evening Debrief: prepared receipts played as a
  // narrated sequence — each beat's text and pane reveal AS its audio
  // starts, and the closing pending item arms the spoken-yes gate. The
  // reel's morning scene, on Nova's rails.
  runShow(variant, opts = {}) {
    const conn = getConnection();
    if (!conn) return;
    // Something else is already speaking. The automatic brief must WAIT for
    // it rather than drop itself on the floor — this silent return, paired
    // with the day already being marked briefed, is the other half of why
    // his morning brief never arrived.
    if (this.state.voiceBusy) {
      const tries = opts.tries || 0;
      if (opts.auto && tries < 6) {
        clearTimeout(this.morningRetryT);
        this.morningRetryT = setTimeout(() => this.runShow(variant, { ...opts, tries: tries + 1 }), 1500);
      }
      return;
    }
    // THE BRIEF USED TO RACE THE TTS STATUS AND LOSE ON HIS PHONE.
    // `spoken` is decided from this.state.liveTts, which is fetched in the
    // startup batch. The automatic brief fires ~2.9s after open; on the Mac
    // that fetch has landed by then, on a phone over Tailscale it often has
    // not — so liveTts was still null, `spoken` came out false, every beat
    // was dumped on screen at once with no audio, and Nova never tried to
    // speak at all. That is the exact "works on my MacBook, silent on my
    // phone" split. Wait for the answer before deciding.
    if (!this.state.liveTts) {
      const waited = opts.ttsWaited || 0;
      if (waited < (opts.auto ? 12 : 4)) {
        clearTimeout(this.morningRetryT);
        this.morningRetryT = setTimeout(() => this.runShow(variant, { ...opts, ttsWaited: waited + 1 }), 1000);
        return;
      }
      // 12s and still no answer — proceed silently rather than not at all
    }
    this.stopSpeaking();
    this.primeSpeech();
    this.setState({ voiceBusy: true });
    // A stalled request used to leave the Voice screen spinning forever with
    // no error and no way back — his exact report: "looked like it was
    // loading and didn't do anything". .catch never fires on a hang.
    clearTimeout(this.showWatchdogT);
    this.showWatchdogT = setTimeout(() => {
      if (!this.state.voiceBusy) return;
      this.setState({ voiceBusy: false });
      this.toastMsg('Brief timed out — press BRIEF to retry.');
    }, 40000);
    api.show(conn, variant).then(({ steps, pending, decisions, remaining }) => {
      clearTimeout(this.showWatchdogT);
      this.setState({ voiceBusy: false });
      if (!steps?.length) { this.toastMsg('Nothing to brief right now.'); return; }
      const spoken = this.state.voiceSpeak && this.ttsUsable();
      // A brief that cannot speak used to just... not speak. No sound, no
      // reason, nothing to tap — which is how "it didn't speak again" ends up
      // being the whole bug report. Say WHICH of the three reasons it was,
      // and offer the one tap that fixes two of them (a tap is the gesture
      // iOS wants, and by then the engine status has usually arrived).
      if (!spoken) {
        const why = !this.state.voiceSpeak
          ? 'spoken replies are switched off in Settings'
          : !this.state.liveTts
            ? "Nova hadn't heard back from your Mac about the voice engine yet"
            : this.state.liveTts.ready === false
              ? 'your Mac\'s voice is still starting up — this brief is in the browser\'s voice'
              : 'no speech engine is configured on your Mac';
        this.noteSpeechUnavailable(steps.map((st) => st.say).filter(Boolean), why);
      }
      // THE DAY IS BRIEFED WHEN HE ACTUALLY HEARS IT — not when the steps
      // arrive. On his phone an automatic brief has NO user gesture behind
      // it (it fires on a timer after the app opens), and iOS refuses audio
      // outside a gesture: every line was blocked, yet the day was already
      // stamped briefed, so it never tried again and the automatic brief
      // simply never spoke. Marking on genuine playback means a blocked
      // morning retries on the next open instead of being written off.
      // When speech is off entirely, reading it IS the brief.
      // ONCE A DAY, FULL STOP — HIS INSTRUCTION.
      //
      // This used to mark the day briefed only when audio genuinely PLAYED,
      // so that a morning iOS silently blocked would retry on the next open.
      // Reasonable in theory; in practice an auto-brief on his phone has no
      // gesture behind it and is blocked almost every time, so the retry
      // fired on EVERY launch — reading the brief over the top of whatever
      // he was doing, repeatedly. The content is on screen and one tap
      // replays the audio; re-delivering the whole brief is the worse
      // failure by far.
      if (opts.auto) this.markBriefedToday();
      this.clearStage();
      // THE FIRST BEAT NEVER WAITS FOR AUDIO.
      //
      // Every beat used to be revealed by its own onPlay callback, i.e. when
      // its audio BEGAN. On a cold cache the first sentence took 5.9s to
      // synthesize (measured, 27 Aug), so the brief opened onto a blank
      // screen and sat there — no words, no card, nothing to look at — until
      // the voice arrived. That silence is the whole of "it didn't work and
      // the animations didn't appear": the app was working perfectly and
      // showing him nothing while it did.
      //
      // The opening beat now renders the instant the steps land, and its
      // audio catches up to it. Later beats still follow the voice, because
      // that choreography is right once talking has started — it is only the
      // opening gap that reads as broken.
      steps.forEach((st, i) => {
        const show = () => {
          // the beat's card rides on its own row as well as the stage: the
          // summary Nova thread draws panels from rows, never the stage, and
          // the brief's glass went missing there after the redesign (7 Oct)
          this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: st.say, panel: st.panel || undefined, card: st.card || undefined, brief: variant || 'morning' }] }));
          this.putCard(st.card); // the glass keeps up with the voice
        };
        if (!spoken) { show(); return; }
        if (i === 0) {
          show();
          // still pass a callback: it marks the utterance reply-worthy, which
          // is what earns the no-button reply window when speaking ends
          this.speakTtsSentence(st.say, () => {});
        } else {
          this.speakTtsSentence(st.say, show);
        }
      });
      // THE CLOSE — his ask: rather than leaving him to remember a wall of
      // analysis and act on it later, walk the open decisions one at a time.
      // Queued behind the narration so the first question lands after Nova
      // has finished speaking, not over the top of it.
      if (steps.length && Array.isArray(decisions) && decisions.length) {
        const startQueue = () => this.startBriefQueue(decisions, remaining || 0);
        if (spoken) this.queueTtsFinalize(startQueue); else startQueue();
      } else if (pending) {
        // The brief is the strongest nav signal in the app: when it ends on a
        // proposal, the next tap is almost always into the Inbox to answer it.
        // Warm that chunk while Nova is still talking, so the screen he was
        // just told to visit is already parsed when he gets there.
        // (The plan called for a Brief→Train prefetch; the brief has no Train
        // beat — its beats point at the Inbox. Warming what it actually names.)
        warmScreen('inbox');
        const arm = () => this.setState({ voicePendingProposal: { recordId: pending.recordId, title: pending.title } });
        if (spoken) this.queueTtsFinalize(arm); else arm();
      }
      // his turn, hands-free — conversation mode ON so the brief ends in a
      // conversation rather than a monologue with a button at the end
      if (spoken) this.queueTtsFinalize(() => {
        this.setState((s) => ({ voiceConvMode: true, voiceConvPaused: false, voiceAutoListenTick: s.voiceAutoListenTick + 1 }));
      });
    }).catch((e) => {
      clearTimeout(this.showWatchdogT);
      this.setState({ voiceBusy: false });
      this.toastMsg('Brief failed: ' + e.message);
    });
  }
  // WHAT IS ON HIS SCREEN, AS TEXT — the model's eyes.
  //
  // "Context and flow everywhere" fails at one specific joint: he says
  // "this", "that", "the first one", and the model has never been told what
  // is in front of him. Every surface that showed him something the voice
  // couldn't answer questions about — the card on the glass, an undecided
  // proposal, a workout in progress, the screen he's standing on — is
  // assembled HERE, deterministically, and rides with every ask. The block
  // is self-describing (its instruction travels inside it), so it works in
  // sessions minted before this existed and needs no prompt-version dance.
  // Code decides what Nova must know; the model never has to guess what
  // "it" is again.
  buildAskSituation({ skipProposal = false } = {}) {
    const s = this.state;
    const bits = [];
    const card = s.stageCard;
    if (card?.label) {
      let detail = '';
      if (card.kind === 'metric') detail = ` showing ${card.value ?? ''}${card.unit || ''}${card.caption ? ` (${card.caption})` : ''}`;
      else if (card.kind === 'list' && card.items?.length) detail = `: ${card.items.slice(0, 7).map((it) => it.name + (it.note ? ` [${it.note}]` : '')).join('; ')}`;
      else if (card.kind === 'bars' && card.bars?.length) detail = `, a chart of ${card.bars.slice(0, 8).map((b) => b.name).filter(Boolean).join(', ')}`;
      bits.push(`A card titled "${card.label}" is on his screen${detail}${card.foot ? ` — footnote: ${card.foot}` : ''}`);
    }
    if (!skipProposal && s.voicePendingProposal?.title) {
      bits.push(`An undecided draft is open: "${s.voicePendingProposal.title}" — his yes/no/later files it`);
    }
    const ws = s.workoutSession;
    if (ws?.routineName) {
      const done = ws.exercises.filter((e) => e.skipped || (e.sets || []).every((x) => x.done)).length;
      const current = ws.exercises.find((e) => !e.skipped && (e.sets || []).some((x) => !x.done));
      bits.push(`A live workout is in progress: ${ws.routineName}, ${done}/${ws.exercises.length} exercises done${current ? `, currently on ${current.name}` : ''}`);
    }
    // THE WALL, COUNTED (the Rose study §2.7, 8 Nov 2026): Rose knows
    // "Report's up, 13 blocks on the HUD" and "nothing's in front of you".
    // The lookup's cards and the panels on screen are named here so "what's
    // on the screen", "the Wired one", "clear the rest" resolve. The words
    // are his (8 Nov): never "the glass"; references, pages, videos, links.
    // The model echoes this block's nouns, so they are the nouns he wants.
    const entries = Object.entries(s.glassVisuals || {}).filter(([, v]) => v && v.kind);
    const lk = entries.filter(([k]) => k.startsWith('lk:')).map(([, v]) => v);
    const vis = entries.filter(([k]) => !k.startsWith('lk:')).map(([, v]) => v);
    if (lk.length || vis.length) {
      const name = (c) => `${c.kind === 'video' ? 'a video' : c.kind === 'page' ? 'a page' : `a ${c.kind}`}${c.host ? ` from ${c.host}` : c.channel ? ` by ${c.channel}` : ''}${c.title ? ` "${String(c.title).slice(0, 60)}"` : c.label ? ` "${String(c.label).slice(0, 60)}"` : ''}`;
      const all = [...lk, ...vis];
      const what = lk.length && !vis.length ? 'reference' : 'panel';
      bits.push(`On his screen now: ${all.length} ${what}${all.length === 1 ? '' : 's'} (${all.slice(0, 12).map(name).join('; ')}${all.length > 12 ? '; …' : ''}). Call them references, pages, videos or links, never "the glass"`);
    } else if (s.screen === 'voice' && !card?.label) {
      bits.push('Nothing is on his screen');
    }
    if (s.screen && s.screen !== 'voice') bits.push(`He is on the ${s.screen} screen`);
    if (!bits.length) return null;
    return `[On his screen right now — resolve "this/that/it/the first one" against it and answer from it; never read this block back: ${bits.join('. ')}.]`;
  }
  // THE TURN AND THE REST (src/turnFold.js). The newest settled reply from
  // any agent: the one "go on" means.
  latestReply() {
    return [...(this.state.voiceChat || [])].reverse().find((m) => m.who && m.who !== 'you' && m.who !== 'system' && !m.streaming && !m.handoff) || null;
  }
  // Say the rest a turn held, as the next line under the same agent's name:
  // a tap on More or "go on". Marked said first, so a double tap says it once.
  revealHeld(at) {
    const line = (this.state.voiceChat || []).find((m) => m.at === at);
    if (!line?.more || line.moreSaid) return;
    const rest = { at: Date.now(), who: line.who, text: line.more, heldFrom: at };
    this.setState((s) => ({ voiceChat: [...s.voiceChat.map((m) => (m.at === at ? { ...m, moreSaid: true } : m)), rest] }));
    if (this.state.voiceSpeak) {
      this.stopSpeaking({ interrupt: false });   // he asked for the rest: not a cut
      // sentence-sized pieces, as a reply's flush speaks them: a held Coach
      // answer can run to hundreds of words, and one /api/tts call that long
      // times out into silence
      for (const p of line.more.match(/[^.!?]*[.!?]+\s*|[^.!?]+$/g) || [line.more]) if (p.trim()) this.speakTtsSentence(p.trim(), null, {});
      this.queueTtsFinalize(() => this.maybeAutoListen());
    } else this.maybeAutoListen();
  }
  // `context`, when present, is a bracketed situational preamble a CALLER
  // decided Nova needs (the live brief decision). The screen situation is
  // added here regardless — one choke point, every ask has eyes. Both travel
  // with the request and never appear in the transcript: his words are what
  // he said, not what the plumbing wrapped around them.
  askNova(question, context) {
    const conn = getConnection();
    if (!conn || this.state.voiceBusy) return;
    if (this.maybeStandDown(question)) return;
    // which ask this is: a continuation or a correction drops the one before
    // it, and that one's answer must not land (dropAnswerInFlight)
    const askSeq = (this.askSeq = (this.askSeq || 0) + 1);
    // a new question: the last reply's document leaves the stage
    if (this.state.voiceDoc) this.setState({ voiceDoc: null });
    // Answering the model-choice gate is not a new question for Nova to
    // reason about — intercept it here, before it ever reaches Ask Nova.
    if (this.state.modelChoicePending) { this.resolveModelChoiceFromSpeech(question); return; }
    // the door this turn came in by (the Nova button on another page), on
    // both of its rows — the thread says where it was said
    const meta = this.takePresenceMeta() || undefined;
    const attached = this.state.pendingAttach.map((p) => ({ kind: p.kind, thumb: p.thumb, name: p.name }));
    const tBuild = Date.now();
    // THE RECEIPT FOR THIS ASK (15 Oct 2026): when it left, when the ack was
    // heard, the first words, the first sound. Stamped in place, posted once
    // the reply has been heard (attachAskPoll postTurn).
    // WHERE HE IS rides the ask (src/where.js): it switches the register
    // lines and, driving, the glass; the receipt records the place too
    const where = this.whereNow();
    // `seq`: which ask this is, so the answer's end can say this turn's
    // "one thing first" line (sayFirstThingAfter) and no other's
    const turn = { askAt: null, lane: null, place: where.place, droppedBase: this.ttsDropped || 0, seq: askSeq };
    // A QUESTION FROM HIS MICROPHONE (src/turnPhase.js): until its answer has
    // been heard, the phone's syncs wait. 'wait' now; turnSpeaking at the
    // reply's first sound; turnDone when the receipt posts or the ask fails
    if (this.spokenInput && this.turnPhase) turn.phase = this.turnPhase.mark('wait');
    if (turn.phase) turn.net = this.turnNet || null;   // its two clocks (src/turnNet.js)
    // caller context already names the pending decision when present —
    // don't say it twice
    const situation = this.buildAskSituation({ skipProposal: !!context });
    // HE CUT IN (1 Nov 2026, src/interruptTurn.js). A reply still in the air
    // as he asks (typed over it) is cut here, so this ask carries the note;
    // a cut kept by a tap or his voice (stopSpeaking) rides this ask, once.
    // The note goes in `sent` only: `raw` and the transcript are his words.
    if (replyInAir(this.airNow())) this.stopSpeaking();
    const cut = interruptFresh(this.lastInterrupt) ? this.lastInterrupt.rec : null;
    this.lastInterrupt = null;
    const cutNote = interruptNote(cut) || null;
    if (cutNote) turn.interrupted = true;
    // the last reply held its rest and he did not ask for it: the model
    // wrote that rest, so it is told he never heard it (src/turnFold.js).
    // After a cut the note already carries that rest: never both.
    const last = this.latestReply();
    const heldNote = !cutNote && last?.more && !last.moreSaid ? HELD_UNHEARD_LINE : null;
    const sent = [context, situation, cutNote || heldNote, question].filter(Boolean).join('\n\n');
    // `raw` is his sentence undressed: the server matches the reflex, the
    // verbs and the lane against it, while the model still gets the
    // situation block. Without it, anything on screen silently disabled all
    // three (live audit, 7 Sep).
    // WHO SPOKE LAST rides with the ask, so a plain follow-up stays with the
    // agent he is actually answering (intentRouter.followUpLane). The Leader
    // answered him at 01:04; his 01:17 rebuttal went to Nova, who had never
    // seen it. Streaming placeholders don't count — only a reply that landed.
    const lastSpeaker = [...(this.state.voiceChat || [])].reverse().find((m) => m.who && m.who !== 'you' && m.who !== 'system' && !m.streaming) || null;
    // A reply he will HEAR has a harder length rule than one he will read — a
    // hundred words is fifty seconds of being talked at. Spoken means: it came
    // from the microphone and speech is on.
    const spoken = !!this.spokenInput && !!this.state.voiceSpeak;
    (this.preAskMarks = this.preAskMarks || []).push(['build', Date.now() - tBuild]);
    // THE ASK LEAVES FIRST (18 Oct 2026). Everything that does not shape the
    // request (the chat line, the stop, "one thing first", the audio unlock)
    // now runs after it is sent; nothing awaits before api.ask unless there
    // are attachments to upload. `voiceId`: the voice this device will ask
    // /api/tts for, so the server can synthesize the ack in that voice.
    const send = (attachmentId) => {
      turn.askAt = Date.now();
      turn.sentAt = turn.askAt;
      this.beginAnswer(turn);
      if (spoken && this.turnWordsAt) {
        turn.transcribedAt = this.turnWordsAt;
        turn.preAskMs = Math.max(0, turn.sentAt - turn.transcribedAt);
        const slow = (this.preAskMarks || []).reduce((a, b) => (b[1] > (a?.[1] ?? -1) ? b : a), null);
        if (slow && slow[1] >= 50) turn.preAskSlowest = `${slow[0]}:${slow[1]}`;
      }
      this.turnWordsAt = 0;
      // A PROJECT IN THE CONVERSATION (src/projectVoice.js): the intake's
      // session while one is being set up, else the attached project's id;
      // nothing at all when neither is set
      const proj = voiceAskExtras({ voiceProject: this.state.voiceProject, voiceIntake: this.state.voiceIntake, sentProjectId: this.voiceProjectSent || null, sentDocId: this.voiceDocSent || null });
      if (proj.projectId) this.voiceProjectSent = proj.projectId;
      if (proj.docRef) this.voiceDocSent = proj.docRef;
      const t0 = perfNow();
      return api.ask(conn, sent, this.state.voiceSessionId || null, { coachSessionId: this.state.coachSessionId || null, leaderSessionId: this.state.leaderSessionId || null, attachmentId, raw: question, spoken, lastAgent: lastSpeaker?.who || null, lastAgentAt: lastSpeaker?.at || null, voiceId: this.state.voiceVoiceId || undefined, where, ...proj })
        .then((resp) => { turn.net?.request('ask', { url: `${conn.baseUrl.replace(/\/$/, '')}/api/ask`, t0, t1: perfNow() }); return resp; });
    };
    const asked = this.state.pendingAttach.length ? this.flushAttachments(conn).then(send) : send(null);
    // HIS SPOKEN LINE: it offers "Not what I said" for a minute, and opens the
    // continuation window ("...oh, and also"), src/turnSense.js
    const heardIt = !!this.spokenInput && !context;
    const youAt = Date.now();
    // his line about the attached project files to its transcript too
    const aboutProject = !this.state.voiceIntake && this.state.voiceProject?.id ? this.state.voiceProject.id : null;
    this.askProjectId = aboutProject;
    this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: youAt, who: 'you', text: question, attached: attached.length ? attached : undefined, ...(heardIt ? { heard: true } : {}), ...(aboutProject ? { projectId: aboutProject } : {}), ...(meta || {}) }], voiceBusy: true }));
    if (heardIt) { this.offerFixFor(youAt); this.lastSent = { kind: 'ask', text: question, sentAt: youAt, youAt, turn, replySpeakingAt: null, claimed: false, cut }; }
    this.stopSpeaking();
    // THE ANSWER COMES FIRST (his call, 5 Dec 2026, replacing 29 Oct's "the
    // ack, then the line"): a "one thing first" line is said after the
    // answer's last sentence (sayFirstThingAfter at the answer's end), or
    // after the ack when no answer comes (src/firstThingTurn.js)
    if (spoken) { this.lastSpokenTurnAt = Date.now(); this.firstThingDue = askSeq; this.firstThingWords = question; }
    asked.then((resp) => {
      if (askSeq !== this.askSeq) return;   // dropped for a continuation or a correction
      if (resp.text) {
        // THE REFLEX ANSWERED. This is now the common case — five of his six
        // commonest asks land here in single-digit milliseconds — and the
        // server sends no ack with it: the answer IS the fast reply.
        turn.lane = 'reflex';
        turn.firstTextAt = Date.now();
        // Reflex answer — code replied from the live record, no job to poll.
        // Voice leads here too: the text lands when the audio starts. The
        // number it spoke is drawn by the same code (resp.card).
        this.setState({ voiceBusy: false });
        // "take five" / "I'm back": the quiet state changes BEFORE the line is
        // spoken, so the mic does not reopen after "Standing by."
        if (resp.standby) this.setStandbyLive(resp.standby, { said: true });
        if (resp.card) this.putCard(resp.card);
        // A CORRECTION RE-PLANNED (server/lib/planFollowUp.js). His words
        // amended a plan he had not approved; the server has discarded the old
        // record and is drawing a new one. Say so ON the old card — a chip
        // still offering "Yes, do it" for a plan that no longer exists is the
        // exact confusion this whole change is against — and watch the new one
        // in, so the revised plan lands in this same conversation.
        if (resp.plan?.recordId) {
          const replaces = resp.plan.replaces || null;
          if (replaces) this.setState((s) => ({
            voiceChat: s.voiceChat.map((m) => (m.proposal?.recordId === replaces
              ? { ...m, proposal: { ...m.proposal, status: 'dismissed', replaced: true } } : m)),
            voicePendingProposal: s.voicePendingProposal?.recordId === replaces ? null : s.voicePendingProposal,
          }));
          // HIS QUESTION ABOUT THE PLAN (server/lib/planFollowUp.js
          // planStatusLine) re-attaches the watch his phone may have slept
          // through: a run is followed to its report; a proposal is drawn
          // (again, when he says he cannot see it), and the status line he
          // just heard already said it is on screen
          if (resp.plan.run) this.watchPlanRun(resp.plan.recordId);
          else if (resp.plan.status !== 'finished' && resp.plan.status !== 'failed' && resp.plan.status !== 'refused') {
            this.watchPlanProposal(resp.plan.recordId, { quiet: !!resp.plan.status, redraw: !!resp.plan.show });
          }
        }
        const acted = resp.acted ? { ...resp.acted, status: 'done' } : undefined;
        const proposal = resp.proposal ? { ...resp.proposal, status: 'pending' } : undefined;
        // a job the verbs started carries its research, so the brief lands
        // on this line exactly as a model-dispatched one does
        const research = resp.acted?.research ? { ...resp.acted.research, status: resp.acted.research.queued ? 'queued' : 'running' } : undefined;
        const show = () => this.setState((s) => ({
          voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: resp.text, acted, proposal, research, evidence: this.offerVerdictFor(resp.text, 'nova'), ...(meta || {}) }],
          voicePendingProposal: proposal ? { recordId: proposal.recordId, title: proposal.title } : s.voicePendingProposal,
        }));
        // the job it started, followed: the research watched, the weave's
        // review polled, the screen it named opened; a job that waits on the
        // model choice asks it here
        this.followActed(resp.acted);
        if (resp.modelChoicePending?.kind === 'act') this.armActGate(resp.modelChoicePending);
        const reflexReceipt = () => {
          this.endAnswer(turn);   // the reflex answer has been heard: the mic may open
          const net = this.turnNetFields(turn);
          this.turnDone(turn);
          reportTurnEnd('ask', this.state.voiceHold, {
            ...net,
            ms: Date.now() - turn.askAt, restarts: 0, heard: true, lane: 'reflex',
            firstTextMs: turn.firstTextAt - turn.askAt, firstAudioMs: turn.firstAudioAt ? turn.firstAudioAt - turn.askAt : undefined,
            ...(Number.isFinite(turn.preAskMs) ? { preAskMs: turn.preAskMs } : {}),
            ...(turn.preAskSlowest ? { preAskSlowest: turn.preAskSlowest } : {}),
            droppedSentences: Math.max(0, (this.ttsDropped || 0) - (turn.droppedBase || 0)),
            ...(turn.interrupted ? { interrupted: true } : {}),
            ...this.turnSnapshotFields(turn),
          });
        };
        // held silent while he is adding to the question (claimContinuation)
        if (this.state.voiceSpeak && !(this.lastSent?.claimed && this.lastSent.turn === turn)) {
          this.speakTtsSentence(resp.text, show, { onStart: () => { turn.firstAudioAt = Date.now(); this.turnSpeaking(turn); } });
          this.sayFirstThingAfter(askSeq, 'reflex');
          this.queueTtsFinalize(reflexReceipt);
        } else { show(); this.endAnswer(turn); this.maybeAutoListen(); reflexReceipt(); }
        return;
      }
      const { jobId, agent, ack, deepLine } = resp;
      turn.lane = agent === 'coach' ? 'coach' : agent === 'leader' ? 'leader' : 'nova';
      // survive a reclaim mid-answer: the job id persists so boot can
      // re-attach the poll instead of losing the in-flight reply
      try { localStorage.setItem('novaos.askJob', JSON.stringify({ jobId, askedAt: Date.now(), agent: agent || null })); } catch { /* best-effort */ }
      // a specialist took the question: say so in one breath, then their
      // answer lands in this same transcript under their own name
      if (agent) this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: agent === 'coach' ? 'Handing that to the Coach.' : 'Handing that to the Leader.', handoff: true }] }));
      // HIS NOUN, SAID BACK, AT ONCE (server/lib/acks.js): the server composed
      // it from his words for the lane that is answering, and has already
      // put it in the voice. Spoken now, before the poll, as the head of
      // this reply's queue.
      if (ack?.text) this.speakAckLine(ack, agent, turn);
      // ("one thing first" waits for the answer's end: attachAskPoll)
      // A DEEP ASK SAYS SO (18 Oct 2026): 're-evaluate my program' runs the
      // Coach at high effort; server/lib/intentRouter.js marks it and the
      // route sends one code-written line to speak after the ack, so the
      // longer think is announced, never a silence.
      if (deepLine && this.state.voiceSpeak) this.speakTtsSentence(deepLine, null, { stance: 'ack', ack: true });
      this.attachAskPoll(conn, jobId, { agent, meta, turn, projectId: this.askProjectId || null, question });
    }).catch((e) => {
      if (askSeq !== this.askSeq) return;
      this.endAnswer(turn);
      this.turnDone(turn);
      this.setState((s) => ({ voiceBusy: false, voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: 'Error: ' + e.message, ...(meta || {}) }] }));
      // the presence says a failed turn aloud (the words are hidden there)
      if (meta?.via === 'presence') this.liveTalkFailed(e.message, { logged: true });
    });
  }
  // WHAT A VERB STARTED, FOLLOWED (1 Oct 2026, every door). The server's
  // verbs hand back what the door needs to show the job: the research to
  // watch land on its line, the weave whose review he approves, the screen
  // he asked for. Both reply paths (the fast verb reply and a model's ACT)
  // come through here, so it is followed the same way whichever it was.
  followActed(acted, { research = true } = {}) {
    if (!acted) return;
    const conn = getConnection();
    if (research && conn && acted.research?.recordId && !acted.research.queued) this.watchVoiceResearch(conn, acted.research.recordId);
    if (acted.ingest?.jobId) this.pollIngest(acted.ingest.jobId);
    // A SPOKEN SET THAT BEAT HIS BEST gets the same moment a finished workout does
    if (acted.prs?.length) {
      primeSfx();
      const records = confirmedRecords(acted.prs, acted.prExercises || []);
      if (records.length) this.openRecordMoment(records); else releaseSfx();
    }
    if (acted.open) this.openFromNova(acted.open);
    if (acted.browse?.recordId) this.watchBrowse(acted.browse.recordId, acted.browse.task || '');
    if (acted.record || acted.watch || acted.research || acted.ingest) this.refreshInbox?.();
    // PROJECTS BY VOICE: project.start opened an intake (its first question is
    // the next reply, after this one has been heard); a second project while
    // one is attached is asked about first; research or a watch filed for it
    if (acted.intake?.jobId) this.followIntake(acted.intake);
    if (acted.offer?.kind === 'project-start-another') this.setState({ voicePendingOffer: acted.offer });
    if (acted.intake?.stage === 'cancelled') this.setState({ voiceIntake: null });
    if (acted.projectResearch || acted.projectWatch) this.refreshInbox?.();
  }
  // THE INTAKE'S TURN, SPOKEN LIKE ANY NOVA TURN: the same poll, the same
  // FIFO, after the reply that started it has been heard
  followIntake(intake) {
    const conn = getConnection();
    if (!conn || !intake?.jobId) return;
    this.setState({ voiceIntake: { sessionId: intake.sessionId } });
    this.queueTtsFinalize(() => {
      this.setState({ voiceBusy: true });
      this.attachAskPoll(conn, intake.jobId, { agent: null });
    });
  }
  // the chip's ×, or New chat, during a spoken project setup
  cancelVoiceIntake({ say = true } = {}) {
    const sid = this.state.voiceIntake?.sessionId;
    this.setState({ voiceIntake: null });
    const conn = getConnection();
    if (!sid || !conn) return;
    api.voiceIntakeCancel(conn, sid).then(() => this.refreshInbox()).catch(() => {});
    if (say) {
      const line = 'Dropped. Nothing was made.';
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
      if (this.state.voiceSpeak) this.speak(line);
    }
  }
  // HIS YES ON A BRIEF MADE BY VOICE: the project now exists. Nova says where
  // it lives and its first move, from the real record (src/projectVoice.js),
  // and the conversation is now about it.
  afterProjectApproved(record) {
    const conn = getConnection();
    const id = record?.undoData?.id;
    this.setState({ voiceIntake: null });
    if (!conn || !id) return;
    api.project(conn, id).then(({ project }) => {
      if (!project) return;
      // attached: the next ask carries its section once (projectFresh), since
      // the conversation's own session never heard the intake
      this.attachVoiceProject({ id: project.id, name: project.name });
      const { say, offer } = afterApproval(project);
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: say, projectId: project.id }], ...(offer ? { voicePendingOffer: offer } : {}) }));
      if (this.state.voiceSpeak) this.speak(say);
      this.refreshProjects();
    }).catch(() => {
      const line = 'It is made. It is in Projects.';
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
      if (this.state.voiceSpeak) this.speak(line);
    });
  }
  // "Shall I start with that?" — yes: the first move. Research by the door the
  // project page's Research box uses; a draft or code (phase 3) as a job in
  // the project's queue, started now because his yes is his press.
  startProjectFirstMove(offer) {
    const conn = getConnection();
    if (!conn) return;
    const kind = offer.jobKind || 'research';
    const go = kind === 'research'
      ? api.projectResearch(conn, offer.projectId, offer.question).then(() => 'Researching it now. It lands on the project page.')
      : api.projectJob(conn, offer.projectId, { kind, input: offer.question, now: true, origin: 'spoken' })
        .then((r) => (r.started ? `${kind === 'code' ? 'Building' : 'Writing'} it now. It lands on the project page.` : `It is queued, not started yet: ${r.held || 'another job goes first'}.`));
    go
      .then((line) => {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speak(line);
        this.refreshInbox();
      })
      .catch((e) => {
        const line = `I could not start it: ${e.message}. Nothing ran.`;
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speak(line);
      });
  }
  // yes to "start a separate new project?": the intake opens with his words
  startAnotherProject(text) {
    const conn = getConnection();
    if (!conn || !text) return;
    api.voiceIntakeStart(conn, text)
      .then(({ jobId, intake }) => { this.attachVoiceProject(null); this.followIntake({ jobId, sessionId: intake?.sessionId }); })
      .catch((e) => {
        const line = `I could not start setting it up: ${e.message}.`;
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line }] }));
        if (this.state.voiceSpeak) this.speak(line);
      });
  }
  // A screen a verb named (screen.open, quick.session, practice.prepare).
  openFromNova(open) {
    if (!open?.screen) return;
    if (open.screen === 'practice') {
      this.navigate('practice');
      if (open.slug) this.startRehearsal(open.slug, open.scenario || null);
      else this.refreshPractice?.();
      return;
    }
    if (open.quick) {
      this.navigate('workouts');
      this.setState({ quickMinutes: open.quick.minutes, quickNote: open.quick.note || '' }, () => this.buildQuickSession());
      return;
    }
    this.navigate(open.screen);
  }
  // A job verb that waited on the model-choice gate (lib/verbs.js runVerb):
  // his answer, here or spoken, sends the same verb back with the model
  // chosen. "Keep it" sends none, and the board's model runs it.
  armActGate(mc) {
    const conn = getConnection();
    if (!conn || !mc?.verb) return;
    this.gateModelChoice(mc.lane, (model) => {
      api.act(conn, mc.verb, { ...(mc.args || {}), ...(model ? { model } : {}) }).then((r) => {
        const acted = r.acted ? { ...r.acted, status: 'done' } : undefined;
        const research = r.acted?.research ? { ...r.acted.research, status: r.acted.research.queued ? 'queued' : 'running' } : undefined;
        const line = r.text || 'Done.';
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'nova', text: line, acted, research }] }));
        if (this.state.voiceSpeak) this.speak(line);
        this.followActed(r.acted);
      }).catch((e) => {
        this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: `I couldn't start that: ${e.message}` }] }));
      });
    });
  }
  // The doorman: a DETERMINISTIC greeting when he arrives at the Voice
  // screen — first arrival of the day gets the time of day, a return after
  // a real gap gets "Welcome back." Code speaks it instantly (no model, no
  // latency); the prompt's register keeps the address going from there.
  maybeGreet(origin = 'arrive') {
    // WHEN a greeting is due stays deterministic (first arrival of the day,
    // or a return after 3+ quiet hours). The WORDS are generated fresh every
    // time from real receipts — Hayden's rule: nothing Nova says is
    // templated. If the model can't be reached, Nova stays quiet; a canned
    // fallback line would be exactly the thing this replaced.
    // The doorman greets at ANY door: on the Voice screen it streams into
    // the transcript; anywhere else it arrives as a HUD banner (and still
    // lands in the transcript for when he opens Voice).
    if (this.state.demoMode || !getConnection() || this.state.connectionStatus === 'offline') return;
    if (this.greetInFlight) return;
    // standing by: no doorman. The greeting is still due when he is back.
    if (this.standbyOn()) return;
    // a greeting that FAILED does not consume the morning any more — but it
    // does not retry on every screen change either: one attempt a quarter hour
    if (this.greetFailedAt && Date.now() - this.greetFailedAt < 15 * 60e3) return;
    const now = Date.now();
    const today = new Date().toDateString();
    let last = {};
    try { last = JSON.parse(localStorage.getItem('novaos.voiceGreet')) || {}; } catch { /* fresh */ }
    // DUE ONLY ON AN ARRIVAL (src/greetDue.js, 21 Oct 2026): he is here
    // now, and it is his first arrival today or a return after three hours
    // with no presence at all. It used to be three hours since the last
    // greeting, so an open Mac greeted an empty room every three hours.
    const gap = greetDue({ now, today, last, presenceAt: this.presenceAt || 0, awayFrom: this.awayFrom || 0, visible: document.visibilityState === 'visible' });
    if (!gap) return;
    this.greetInFlight = true;
    const conn = getConnection();
    // GREETED-STATE IS WRITTEN ON DELIVERY, NOT HERE. It used to be stamped
    // before the job ran, so a failed new-day greeting silenced the doorman
    // until a 3h gap re-armed it. And a new day asks the SERVER first: the
    // once-a-day memory lived in this device's localStorage, so the Mac said
    // hello again after his phone already had — the brief's own documented
    // lesson (briefState.js), finally applied to its sibling. Offline, the
    // local memory decides, as before.
    // a return asks too (21 Oct): his other device may have said hello
    // to this same arrival a minute ago
    const decide = api.briefState(conn).then((st) => (standsDown(gap, st, now) ? 'stand-down' : gap)).catch(() => gap);
    const since = gap === 'return' && this.awayFrom ? new Date(this.awayFrom).toISOString() : null;
    decide.then((verdict) => {
      if (verdict === 'stand-down') {
        this.greetInFlight = false;
        this.awayFrom = 0;
        try { localStorage.setItem('novaos.voiceGreet', JSON.stringify({ date: today, at: now })); } catch { /* best-effort */ }
        return;
      }
      this.greetJob(conn, verdict, origin, today, since);
    });
  }
  // a presence on this device (src/greetDue.js notePresence), kept across a
  // reload so a phone iOS killed overnight still knows how long he was gone
  notePresenceNow() {
    const now = Date.now();
    let prevAt = this.presenceAt || 0;
    if (!prevAt) { try { prevAt = Number(localStorage.getItem('novaos.presenceAt')) || 0; } catch { /* fresh */ } }
    const next = notePresence({ now, prevAt, awayFrom: this.awayFrom || 0 });
    const opened = next.awayFrom && next.awayFrom !== this.awayFrom;
    this.presenceAt = next.presenceAt;
    this.awayFrom = next.awayFrom;
    if (now - (this.presenceSavedAt || 0) > 60e3) {
      this.presenceSavedAt = now;
      try { localStorage.setItem('novaos.presenceAt', String(now)); } catch { /* best-effort */ }
    }
    // back after a real gap, or the first presence of a new day: greet now,
    // rather than waiting on the next sync
    if (opened || !prevAt || new Date(prevAt).toDateString() !== new Date(now).toDateString()) {
      if (this.state.connectionStatus === 'connected') this.maybeGreet('arrive');
    }
  }
  greetJob(conn, gap, origin, today, since = null) {
    api.greet(conn, gap, since).then(({ jobId, standDown }) => {
      // his other device started this arrival's hello a moment ago (server/lib/greetClaim.js)
      if (standDown) {
        this.greetInFlight = false;
        this.awayFrom = 0;
        try { localStorage.setItem('novaos.voiceGreet', JSON.stringify({ date: today, at: Date.now() })); } catch { /* best-effort */ }
        return;
      }
      this.startPoll('greet', () => api.claudeCodeJob(conn, jobId), {
        timeoutMs: 45_000,
        intervalMs: 700,
        onProgress: (job) => {
          if (job.partial && this.state.screen === 'voice') this.applyStreamPartial('voiceChat', 'nova', job.partial);
        },
        onReady: (job) => {
          this.greetInFlight = false;
          // delivered — NOW it counts, here and for his other devices
          try { localStorage.setItem('novaos.voiceGreet', JSON.stringify({ date: today, at: Date.now() })); } catch { /* best-effort */ }
          // every delivered hello is stamped for his other devices (21 Oct):
          // a return used to be this device's secret, so both said it
          api.markGreeted(conn).catch(() => {});
          this.awayFrom = 0;
          const text = job.result.text;
          this.finalizeStream('voiceChat', { at: Date.now(), who: 'nova', text });
          if (this.state.screen !== 'voice') {
            // The doorman speaks from the island: tap to open the Voice
            // screen, Reply to answer in place (21 Sep ask), throw it up to
            // let it go. It holds 30s as the banner did; if something else
            // arrives it still gets 5s before giving way — and the words are
            // in the Voice transcript either way.
            notify({
              id: 'greet', tone: 'nova', title: 'Nova', message: text, serif: true,
              duration: 30_000, minShow: 5_000,
              onPress: () => this.navigate('voice'),
              action: { label: 'Reply', run: () => this.openReply({ text, title: 'Nova', source: 'greeting', speak: true }) },
            });
          }
          // best-effort speech: browsers may block un-gestured audio; the
          // banner and transcript carry the words either way
          if (this.state.voiceSpeak) { if (origin === 'voice') this.primeSpeech(); this.speak(text); }
        },
        onError: () => {
          this.greetInFlight = false;
          this.greetFailedAt = Date.now();
          this.setState((s) => ({ voiceChat: s.voiceChat.filter((m) => !m.streaming) }));
        },
      });
    }).catch(() => { this.greetInFlight = false; this.greetFailedAt = Date.now(); /* quiet — never a scripted stand-in */ });
  }
  // Rituals — tapped invitations, never interruptions. The transcript shows
  // a clean label; the structured instruction is composed server-side.
  startRitual(kind) {
    const conn = getConnection();
    if (!conn || this.state.voiceBusy || this.state.connectionStatus === 'offline') return;
    this.primeSpeech();
    api.askRitual(conn, kind, this.state.voiceSessionId || null).then(({ jobId, label }) => {
      try { localStorage.setItem('novaos.askJob', JSON.stringify({ jobId, askedAt: Date.now() })); } catch { /* best-effort */ }
      this.setState((s) => ({ voiceBusy: true, voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: label }] }));
      this.stopSpeaking();
      // done when the reply is ON SCREEN, not when the job was dispatched — a
      // failed morning brief used to consume the day's invitation
      this.attachAskPoll(conn, jobId, { onDelivered: () => this.markRitualDone(kind) });
    }).catch((e) => {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: 'Error: ' + e.message }] }));
    });
  }
  // START IT WITH ME. A stuck promise, and Nova taking the first two minutes
  // with him on the Voice screen, in the conversation he already has.
  startStuck(item) {
    const conn = getConnection();
    if (!conn || this.state.voiceBusy || this.state.connectionStatus === 'offline') return;
    this.primeSpeech();
    this.navigate('voice');
    api.askStart(conn, item.todo ? `${item.text} (the to-do: ${item.todo})` : item.text, item.days || 0, this.state.voiceSessionId || null).then(({ jobId, label }) => {
      try { localStorage.setItem('novaos.askJob', JSON.stringify({ jobId, askedAt: Date.now() })); } catch { /* best-effort */ }
      this.setState((s) => ({ voiceBusy: true, voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: `${label}: ${item.text}` }] }));
      this.stopSpeaking();
      this.attachAskPoll(conn, jobId);
    }).catch((e) => {
      this.setState((s) => ({ voiceChat: [...s.voiceChat, { at: Date.now(), who: 'system', text: 'Error: ' + e.message }] }));
    });
  }
  // NOT NOW / LET IT GO. Server-side state, so every device agrees; the row
  // leaves at once and one Undo brings back exactly what was there.
  answerStuck(item, action) {
    const conn = getConnection();
    if (!conn) return;
    const before = this.state.liveStuck;
    const drop = (list) => (list || []).filter((x) => x.key !== item.key);
    this.setState({
      liveStuck: before ? { ...before, stuck: drop(before.stuck), staleTodos: drop(before.staleTodos) } : before,
      stuckUndo: { item, action, before },
    });
    api.answerStuck(conn, item.key, action, item.text).catch((e) => {
      this.setState({ liveStuck: before, stuckUndo: null });
      this.toastMsg('Could not save that: ' + e.message);
    });
  }
  undoStuck() {
    const conn = getConnection();
    const u = this.state.stuckUndo;
    if (!conn || !u) return;
    this.setState({ liveStuck: u.before, stuckUndo: null });
    api.answerStuck(conn, u.item.key, 'restore', u.item.text).catch((e) => this.toastMsg('Could not undo: ' + e.message));
  }
  // A ritual counts as done when its reply landed — and for every device, not
  // this one: per-device localStorage was the brief's documented lesson
  // (briefState.js), here applied to its sibling.
  markRitualDone(kind) {
    const done = { ...(this.state.ritualDone || {}), [kind]: new Date().toDateString() };
    try { localStorage.setItem('novaos.ritualDone', JSON.stringify(done)); } catch { /* best-effort */ }
    this.setState({ ritualDone: done });
    const conn = getConnection();
    if (conn) api.markRitualDone(conn, kind).catch(() => {});
  }
  // ONE TAP IN THE CORNER used to end a conversation the label itself says
  // CONTINUES ACROSS DAYS, with nothing to press afterwards. His 9 Sep
  // report. It stashes now — the words AND the session id, because restoring
  // the transcript without the session would leave Nova with no memory of a
  // conversation he can still see.
  newVoiceChat() {
    const stash = stashOf(this.state.voiceChat, this.state.voiceSessionId || localStorage.getItem('novaos.voiceSession'));
    if (stash) { try { localStorage.setItem(UNDO_KEY, JSON.stringify(stash)); } catch { /* best-effort */ } }
    localStorage.removeItem('novaos.voiceSession');
    // A fresh page, not a deleted past: the record keeps every line and Nova
    // still reads it; this device just stops merging lines from before now.
    try { localStorage.setItem(CONV_FROM_KEY, new Date().toISOString()); } catch { /* best-effort */ }
    this.stopSpeaking({ interrupt: false });
    this.lastInterrupt = null;   // a new chat answers nothing that was cut
    // a new chat is about nothing yet: the attached project goes, and a
    // project being set up is called off (its pending card withdrawn)
    if (this.state.voiceIntake) this.cancelVoiceIntake({ say: false });
    this.voiceProjectSent = null;
    this.voiceDocSent = null;
    this.setState({ voiceSessionId: null, voiceChat: [], voiceChatUndo: stash, voiceProject: null });
  }
  undoNewVoiceChat() {
    let stash = this.state.voiceChatUndo;
    if (!stash) { try { stash = JSON.parse(localStorage.getItem(UNDO_KEY) || 'null'); } catch { stash = null; } }
    const ok = usableUndo(stash);
    if (!ok) { this.toastMsg('That conversation is no longer recoverable here'); return; }
    if (ok.sessionId) localStorage.setItem('novaos.voiceSession', ok.sessionId);
    try { localStorage.removeItem(UNDO_KEY); localStorage.removeItem(CONV_FROM_KEY); } catch { /* fine */ }
    this.setState({ voiceChat: ok.chat, voiceSessionId: ok.sessionId || null, voiceChatUndo: null });
    this.toastMsg(ok.sessionId ? 'Conversation restored — Nova picks up where you left off' : 'Transcript restored');
  }
  // ——— THE CONVERSATION RECORD ———
  // His 25 Sep ask: everything he says to Nova "should always appear in this
  // voice chat as a historical record". Up: every settled line, from any of
  // the paths that write the voice chat, is delivered once per wording. Down:
  // the record's lines this device lacks (another device, Siri, the Action
  // Button) are merged in. The rules live in conversationSync.js.
  convDevice() {
    if (!this.convDev) {
      this.convDev = deviceId(typeof localStorage === 'undefined' ? null : localStorage);
      this.convDeviceName = deviceName(typeof navigator === 'undefined' ? '' : navigator.userAgent);
    }
    return this.convDev;
  }
  convSynced() {
    if (!this.convSyncedMap) {
      try { this.convSyncedMap = JSON.parse(localStorage.getItem(CONV_SYNCED_KEY) || '{}') || {}; } catch { this.convSyncedMap = {}; }
    }
    return this.convSyncedMap;
  }
  markConvSynced(rows) {
    const map = this.convSynced();
    for (const r of rows) { delete map[r.id]; map[r.id] = textKey(r.text); } // re-insert = newest last
    const keys = Object.keys(map);
    for (const k of keys.slice(0, Math.max(0, keys.length - CONV_SYNCED_KEEP))) delete map[k];
    try { localStorage.setItem(CONV_SYNCED_KEY, JSON.stringify(map)); } catch { /* the record dedupes anyway */ }
  }
  // Streaming replies rewrite the chat many times a second; wait for it to
  // settle rather than post every frame.
  syncConversationSoon() {
    clearTimeout(this.convSyncT);
    this.convSyncT = setTimeout(() => this.syncConversation(), 1200);
  }
  async syncConversation() {
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'demo') return;
    if (this.convSyncing) { this.convSyncAgain = true; return; }
    const dev = this.convDevice();
    const rows = pendingTurns(this.state.voiceChat, this.convSynced(), { dev, device: this.convDeviceName });
    if (!rows.length) return;
    this.convSyncing = true;
    try {
      for (let i = 0; i < rows.length; i += 200) {
        const batch = rows.slice(i, i + 200);
        await api.saveConversation(conn, batch);
        this.markConvSynced(batch);
      }
    } catch {
      // offline or the Mac asleep: nothing is lost, the lines stay pending
      // and the next change (or this retry) delivers them
      clearTimeout(this.convRetryT);
      this.convRetryT = setTimeout(() => this.syncConversation(), 30_000);
    } finally {
      this.convSyncing = false;
      if (this.convSyncAgain) { this.convSyncAgain = false; this.syncConversationSoon(); }
    }
  }
  async loadConversationRecord() {
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'demo') return;
    let since = null;
    try { since = localStorage.getItem(CONV_FROM_KEY); } catch { /* none */ }
    try {
      const { turns } = await api.conversation(conn, { limit: 150, since });
      const dev = this.convDevice();
      // what came down is already in the record: never send it back up
      this.markConvSynced((turns || []).map((t) => ({ id: t.id, text: t.text })));
      this.setState((s) => {
        const merged = mergeRecord(s.voiceChat, turns, { dev });
        return merged === s.voiceChat ? null : { voiceChat: merged };
      });
    } catch { /* the local chat stands; the next open tries again */ }
  }
  rememberFromChat(text) {
    const conn = getConnection();
    if (!conn) return;
    this.captureToInbox(`Remember this (from a Nova conversation): ${text.slice(0, 1200)}`, 'text');
    this.toastMsg('Sent to the Inbox — Nova will file it into the vault');
  }
  // Speak an answer aloud: ElevenLabs through the server proxy when the key
  // is configured, otherwise the browser's built-in speech engine — never
  // silent unless the SPEAK toggle is off.
  // ---- speech queue: one counter for whole-text AND incremental chunks,
  // so "finished speaking" is a single truthful event the conversation loop
  // can hang off (auto-reopen the mic when Nova stops talking).
  // WHAT THE ROOM HAS HEARD NOVA SAY, this reply. The open microphone is
  // picking this up through the speaker, so it is the yardstick barge-in
  // measures against. A rolling window rather than just the current sentence:
  // an interim transcript accumulates across sentence boundaries, and the
  // words of the sentence before are still echo, not him.
  noteSpokenAloud(said) {
    if (!said) return;
    const next = `${this.ttsSaidWindow || ''} ${said}`.trim();
    this.ttsSaidWindow = next.length > 900 ? next.slice(next.length - 900) : next;
  }
  setBargeIn(on) {
    localStorage.setItem('novaos.bargeIn', on ? '1' : '0');
    this.setState({ bargeInOn: on });
  }
  // What Nova's own ears judge a read against (src/bargeListen.js), read at
  // the moment of judgement: the room's recent words and the sentence in the
  // air (the window already carries it once it has started; never twice).
  bargeSayingNow() {
    const win = this.ttsSaidWindow || '';
    const now = this.ttsNowSaying || '';
    return now && !win.includes(now) ? `${win} ${now}`.trim() : win;
  }
  // The ear is listening (or stopped): the wake word's engine stands aside
  // while it does, so the phone never has two microphones open.
  setBargeListening(on) {
    if (!!this.state.bargeListening === !!on) return;
    this.setState({ bargeListening: !!on });
  }

  // DUCK his other audio, or SPEAK over the ring switch. Not both — iOS has
  // no mixable category that survives the silent switch, and audioSession.js
  // carries the whole reasoning. The module owns the localStorage key so the
  // very first prime of a session reads his choice, not a default.
  setAudioDucks(duck) {
    setDuckingPreference(duck);
    this.setState({ audioDucks: duck });
  }
  // Sound effects on or off. Switching them ON plays the reveal's sound once,
  // under his finger — a setting he cannot hear is a setting he has to trust.
  setSfx(on) {
    setSfxEnabled(on);
    this.setState({ sfxOn: on });
    if (on) previewSfx();
  }
  // The hook reads the stored choice at every render, so the next turn
  // uses it; the state is only here so Settings re-renders.
  setHearing(value) {
    setHearingChoice(value);
    this.setState({ hearing: value });
  }
  // ten seconds that say whether the recording path hears him (src/earsTest.js)
  runEarsTest() {
    if (this.state.earsTest?.running) return;
    this.primeSpeech();
    runEarsTest((u) => this.setState({ earsTest: u }));
  }
  // HE TALKED OVER NOVA. Same landing as the wake word — stop, and give him
  // the floor — but with no phrase to say and no button to find, which is the
  // difference between a conversation and a recital. The words that triggered
  // it are not carried into the turn: the microphone reopens on his next
  // breath, and he is mid-sentence anyway. `why` is for the console, so a
  // false cut-off can be diagnosed rather than guessed at.
  // `info` (1 Nov 2026): Nova's own ears add which ears, the echo share and
  // the clip (src/useDictation.js), for the row; the browser engine sends none.
  onBargeIn(heard, why, info = null) {
    if (!this.state.bargeInOn) return;
    console.log(`[barge-in] ${why} — heard ${JSON.stringify(String(heard).slice(0, 80))}`);
    reportBargeIn(heard, why, info); // the console is not readable from a car
    this.lastTurnWasBargeIn = true; // if the turn it opens hears nothing, this was wrong
    // his interrupting words start the turn: they are demonstrably not echo,
    // which is the whole reason this fired
    this.onWakeWord(heard);
    markListen('barge');   // after onWakeWord's own 'wake' mark: this turn is a barge-in
  }
  beginSpeech() {
    this.speechActive = (this.speechActive || 0) + 1;
    noteNovaSpeaking(this.speechActive);   // the turn receipt's novaSpeaking
    if (!this.state.voiceSpeaking) this.setState({ voiceSpeaking: true });
    this.showPresenceForSpeech(); // the icon appears the moment Nova talks
  }
  endSpeech() {
    this.speechActive = Math.max(0, (this.speechActive || 0) - 1);
    noteNovaSpeaking(this.speechActive);
    if (this.speechActive === 0) {
      // A BEAT BEFORE THE MICROPHONE OPENS. Opening it on the same tick as the
      // last word means the tail of Nova's own audio is still in the room, and
      // the engine hears it as his first syllable — a turn that starts with
      // Nova's words in it. Long enough for the speaker to fall quiet, short
      // enough that the hand-back still feels immediate.
      // (a stance ends with the speaking: the next utterance starts unmarked
      // until its own first sentence is in the air)
      this.setState({ voiceSpeaking: false, voiceStance: null }, () => {
        clearTimeout(this.handoverTimer);
        this.handoverTimer = setTimeout(() => this.maybeAutoListen(), 300);
      });
      // The reply window: Nova just finished SPEAKING to him — talking back
      // should need no button, conversation mode or not. One-shot mic for
      // ~12s on the Voice screen; a reply routes like any spoken ask, and
      // silence closes it quietly. (He spoke back to a brief and nothing
      // registered — a voice that talks AT you is not a companion.)
      if (this.replyWorthy && this.state.voiceSpeak && !this.state.voiceConvMode && !this.state.voiceBusy && !this.replyStreaming && !this.answerPendingNow()) {
        clearTimeout(this.replyWindowTimer);
        this.setState((s) => ({ voiceReplyWindow: true, voiceAutoListenTick: s.voiceAutoListenTick + 1 }));
        this.replyWindowTimer = setTimeout(() => this.setState({ voiceReplyWindow: false }), 12_000);
      }
      this.replyWorthy = false;
      // after a quiet 3s, hand the audio session back (his music resumes);
      // any new speech or gesture re-claims it instantly
      clearTimeout(this.audioReleaseTimer);
      this.audioReleaseTimer = setTimeout(() => {
        if ((this.speechActive || 0) === 0 && !this.ttsPlaying && !(this.ttsQueue || []).length) { releaseAudioGraph(); nowPlayingIdle(); }
      }, 3000);
    }
  }
  // HE CUT IN (1 Nov 2026, src/interruptTurn.js). Before the queue is
  // dropped, what he heard start and what was never said are kept for his
  // next ask (askNova sends them as a note), and the reply line is stamped
  // with where his voice came in. `{ interrupt: false }` is a stop that is
  // not him cutting in (a new chat, a voice preview, a continuation that
  // re-asks): nothing is kept. A click event passed straight in is a cut.
  stopSpeaking(opts) {
    cutSpeech(); // the captions stop where his voice did: the rest was never said
    const cut = opts?.interrupt === false ? null : this.captureCut();   // the queue is still whole here
    try { window.speechSynthesis.cancel(); } catch { /* unsupported */ }
    this.browserSaying = [];   // the phone's own voice was cancelled with it
    try { this.currentAudio?.pause(); } catch { /* fine */ }
    this.currentAudio = null;
    try { this.currentSource?.stop(); } catch { /* already ended */ }
    this.currentSource = null;
    this.resetTtsQueue(); // in-flight sentence fetches land against a stale generation and vanish
    if (cut) this.keepInterrupt(cut);
    this.speechActive = 0;
    noteNovaSpeaking(0);
    nowPlayingIdle();
    if (this.state.voiceSpeaking || this.state.voiceStance) this.setState({ voiceSpeaking: false, voiceStance: null });
    // a stopped answer does not end with "one thing first": the line stays
    // unmarked, due on his next spoken turn (src/firstThingTurn.js)
    this.firstThingDue = null;
    clearTimeout(this.audioReleaseTimer);
    this.audioReleaseTimer = setTimeout(() => {
      if ((this.speechActive || 0) === 0 && !this.ttsPlaying) releaseAudioGraph();
    }, 3000);
  }
  // The cut, read from the queue as it stands: null unless a reply he could
  // be answering was genuinely in the air. The line is the reply being
  // spoken (the streaming one, else the newest settled reply); speech that
  // is not that line's (a greeting, the Morning Show) makes no record,
  // because the model never wrote it. The held rest comes from the reply
  // still being spoken (replyHeldInAir, set at delivery) or the line itself.
  captureCut() {
    const air = this.airNow();
    if (!replyInAir(air)) return null;
    const line = this.lineInAir(this.state.voiceChat);
    if (!line || line.brief) return null;
    const base = captureInterrupt(air);
    if (!base || !lineSpeaks(line.text, base)) return null;
    const held = line.streaming ? (this.replyHeldInAir || '') : (line.more && !line.moreSaid ? line.more : '');
    return captureInterrupt({ ...air, more: held });
  }
  // WHAT IS IN THE AIR, whichever voice is speaking: the engine's queue
  // (ttsNowSaying + ttsQueue), else the phone's own voice, whose sentences
  // never enter that queue (speakIncremental keeps them in browserSaying).
  // One shape for captureCut and every replyInAir check (interruptTurn.js).
  airNow() {
    return airWithBrowser({ nowSaying: this.ttsNowSaying, nowAck: !!this.ttsNowAck, queue: this.ttsQueue || [] }, this.browserSaying || []);
  }
  lineInAir(chat = []) {
    const list = chat || [];
    for (let i = list.length - 1; i >= 0; i--) if (list[i]?.streaming && list[i].who !== 'you' && list[i].who !== 'system') return list[i];
    return [...list].reverse().find((m) => m.who && m.who !== 'you' && m.who !== 'system' && !m.handoff) || null;
  }
  // Kept for his next ask (once, while fresh), and stamped on the line after
  // the queue's finalizers have committed it (an updater queued behind theirs).
  keepInterrupt(rec) {
    // a reply still being written when he cut in: the rest of it is held
    // silent (attachAskPoll's say) and joins this record when it lands
    const job = this.replyStreaming || null;
    this.cutJob = job;
    this.lastInterrupt = { at: Date.now(), rec, job };
    this.replyHeldInAir = '';
    this.setState((s) => {
      const chat = s.voiceChat || [];
      const line = this.lineInAir(chat);
      if (!line || !lineSpeaks(line.text, rec)) return null;
      return { voiceChat: chat.map((m) => (m === line ? { ...m, interrupted: rec } : m)) };
    });
  }
  // THE ACK THAT HEARD HIM (15 Oct 2026). His words: the prebuilt replies
  // that "pretend" to be quick "get old quickly and become too expected and
  // premeditated because it is the same responses". The old ack was five
  // fixed lines on a 900 ms timer. This one is composed by the server from
  // his own words, for the lane that is answering (server/lib/acks.js:
  // "Checking your sleep this week."), never the same frame twice in a day,
  // and arrives with the job id, so it is spoken the moment the ask returns.
  //
  // It is the head of this reply's queue and part of the reply (ONE VOICE:
  // its voice is the reply's voice). If the first real sentence's audio is
  // ready before the ack has started, the ack is dropped in drainTtsQueue:
  // a receipt after the answer has begun is noise. A stop or a barge-in
  // flushes it with everything else.
  speakAckLine(ack, agent, turn = null) {
    const title = agent === 'coach' ? 'COACH' : agent === 'leader' ? 'LEAD' : 'NOVA';
    notify({ id: 'ask-ack', title, message: ack.text, tone: 'nova', duration: 2400 });
    if (turn) { turn.ackText = ack.text; turn.ackId = ack.id || ''; }
    if (!this.state.voiceSpeak) return;
    this.speakTtsSentence(ack.text, null, { stance: 'ack', ack: true, onStart: () => { if (turn && !turn.ackAt) turn.ackAt = Date.now(); } });
  }
  // CONFIGURED IS NOT READY, and the gap between them is thirteen hours of
  // silence. `configured` says an engine is set up; `ready` says it can make a
  // sound right now. On 13 Sep the local sidecar lay dead from 06:57 while
  // `configured` stayed true, so every reply committed to an engine that could
  // not answer instead of falling back to the browser's voice. Every PATH
  // decision takes this; the engine LABEL still takes `configured`, because
  // which engine is installed is a different question from whether it is up.
  //
  // A server too old to send `ready` omits the field: absent is not false, so
  // it behaves exactly as it did rather than dropping the whole app onto the
  // browser voice while he waits for a launchd reload.
  ttsUsable() {
    const t = this.state.liveTts;
    return !!t?.configured && t.ready !== false;
  }
  // browser-synth chunk — used to speak sentences AS the reply streams in
  //
  // A CUT ON THE PHONE'S OWN VOICE IS A CUT TOO (1 Nov 2026). With no TTS
  // engine, every sentence goes straight to window.speechSynthesis, which
  // keeps its own queue: nothing entered ttsQueue, so captureCut saw nothing
  // in the air and his interruption left no record. Each sentence handed to
  // the phone is kept here in order (`started` once its audio begins, gone
  // when it ends), so airNow reads it as the engine's queue is read: the one
  // being uttered, and the remainder still queued behind it.
  // `onHeard`: runs when the phone's voice really starts this sentence, never
  // for one cancelled before it began (speakTtsSentence's onHeard)
  speakIncremental(text, { stance = null, ack = false, onHeard = null } = {}) {
    if (!this.state.voiceSpeak || !text.trim()) return;
    this.beginSpeech();
    const entry = { said: text.trim(), ack: !!ack, started: false };
    (this.browserSaying = this.browserSaying || []).push(entry);
    const done = () => {
      this.browserSaying = (this.browserSaying || []).filter((e) => e !== entry);
      this.endSpeech();
    };
    this.speakFallback(text, done, { stance, onStart: () => { entry.started = true; onHeard?.(); } });
  }
  // conversation mode: when Nova finishes speaking (and nothing is running),
  // reopen the mic — the turn passes back without a tap
  maybeAutoListen() {
    if (!this.state.voiceConvMode || this.state.voiceConvPaused) return;
    // standing by: the turn does not pass back; the wake word still listens
    if (this.standbyOn()) return;
    this.prewarmAsk(); // his turn is starting — get the process ready for it
    if ((this.state.screen !== 'voice' && !this.state.liveTalkOn) || this.state.voiceBusy) return;
    if ((this.speechActive || 0) > 0) return;
    if (this.replyStreaming) return; // more of the reply is coming — the mic waits for the end of it, not a gap in it
    if (this.answerPendingNow()) return; // the ack has played, the answer has not: not his turn yet
    this.setState((s) => ({ voiceAutoListenTick: s.voiceAutoListenTick + 1 }));
  }
  // THE ACK GAP (18 Oct 2026). A 5-byte recording on his phone: the ack
  // finished, maybeAutoListen opened the mic, the reply's first audio landed
  // 0.2 s later and the capture died. Neither voiceBusy (cleared at the first
  // partial) nor replyStreaming (the poll's flag) spans the whole stretch from
  // the ask leaving to the last word of its answer. This does: set when the
  // ask is sent, cleared when its receipt posts (the answer heard, cut short,
  // or failed). Keyed to the turn, so an older answer finishing late cannot
  // clear a newer one; ten minutes is the ceiling, so a path that never
  // clears it cannot leave the mic shut for good.
  beginAnswer(turn) {
    this.answerPending = { turn, at: Date.now() };
  }
  endAnswer(turn) {
    if (this.answerPending && (!turn || this.answerPending.turn === turn)) this.answerPending = null;
  }
  answerPendingNow() {
    const p = this.answerPending;
    if (!p) return false;
    if (Date.now() - p.at > 10 * 60_000) { this.answerPending = null; return false; }
    return true;
  }
  toggleConvMode() {
    this.convEmpties = 0;
    const turningOn = !this.state.voiceConvMode;
    if (turningOn) {
      markListen('conv-start');   // the receipt's trigger for the mic this opens
      // Like raising Siri: the tap IS the start of the conversation. Cut any
      // speech (its speechActive would gate maybeAutoListen), unlock audio
      // inside this gesture, and open the mic unconditionally — not through
      // maybeAutoListen's politeness checks.
      this.stopSpeaking();
      this.primeSpeech();
      this.prewarmAsk();
    }
    // one commit: mode + listen tick together — every extra render is a
    // beat between his tap and the mic opening
    this.setState((s) => ({
      voiceConvMode: !s.voiceConvMode,
      voiceConvPaused: false,
      voiceAutoListenTick: turningOn ? s.voiceAutoListenTick + 1 : s.voiceAutoListenTick,
    }));
  }
  resumeConv() {
    this.convEmpties = 0;
    if (this.state.voiceConvPaused) this.setState({ voiceConvPaused: false });
  }
  // two silent listens in a row → pause the loop politely (it's an offer,
  // not surveillance); anything sent resumes it
  // WHAT NOVA ACTUALLY OBSERVED, kept apart from what it concluded. `heard`
  // is false when rec.onresult never fired — not one interim, not one word.
  // On his phone that was EVERY turn for four days while Nova told him the
  // conversation was paused because he was not ready. The two are different
  // facts and the message below now says which one it has.
  noteTurnHeard(heard) {
    this.deafTurns = heard ? 0 : (this.deafTurns || 0) + 1;
    // his words have just come back from the Mac: the start of the client's
    // own pre-ask time on this turn's receipt (askNova preAskMs)
    if (heard) this.heardAt = Date.now();
  }

  notifyEmptyListen() {
    // A TURN HE ENDED HIMSELF IS NOT AN EMPTY LISTEN (18 Oct 2026), and nor is
    // one the screen ended or whose mic never opened (listenRules.countsAsEmpty):
    // none of them says he has nothing to add, so none counts toward pausing.
    const end = lastListenEnd();
    if (end && !countsAsEmpty(end)) return;
    // THE SAME VALVE FOR BARE "NOVA, …": a bare wake whose turn heard nothing
    // was the room saying the name. Twice running and the bare form is off
    // for this session (the setting stays as he left it), said once.
    if (this.lastTurnWasBareWake) {
      this.lastTurnWasBareWake = false;
      this.bareMisses = (this.bareMisses || 0) + 1;
      if (this.bareMisses >= 2 && !this.state.wakeBareSessionOff) {
        this.bareMisses = 0;
        this.setState({ wakeBareSessionOff: true });
        notify({ id: 'wake-bare-off', tone: 'info', title: 'Answering to “Hey Nova” only', message: '“Nova, …” woke me twice with nobody there. Back on next time you open Nova.' });
      }
    }
    // A BARGE-IN FOLLOWED BY SILENCE IS A BARGE-IN THAT WAS WRONG. Nova stopped
    // mid-sentence, opened the microphone, and nobody was there — which means
    // it cut itself off on its own echo. Once is a mishearing. Twice running is
    // a room this filter cannot cope with (a loud speaker, a noisy car), and
    // the honest thing is to stop doing it and SAY so, rather than keep
    // interrupting itself while he wonders what is happening.
    //
    // It stays off until he turns it back on, because a setting that
    // resurrects itself is worse than one that does not work.
    if (this.lastTurnWasBargeIn) {
      this.lastTurnWasBargeIn = false;
      this.bargeMisses = (this.bargeMisses || 0) + 1;
      if (this.bargeMisses >= 2 && this.state.bargeInOn) {
        this.bargeMisses = 0;
        this.setBargeIn(false);
        this.toastMsg('Talking over Nova kept cutting it off with nobody there, so it’s off. Settings turns it back on.');
      }
    }
    this.convEmpties = (this.convEmpties || 0) + 1;
    // ONE OPEN, NOT TWO (18 Oct 2026). A mic Nova opened by itself after
    // speaking, that heard nothing, used to be opened a second time before
    // the loop paused: 19 of the week's 48 iPhone turns were those pairs. Now
    // a silent conversation-mode reopen pauses at once and quietly; the
    // one-shot reply window just closes; a turn he started keeps the old two.
    const next = afterEmpty({ trigger: end?.trigger || 'tap', empties: this.convEmpties });
    if (next === 'rest') return;
    if (next === 'pause' && end?.trigger === 'auto' && (this.deafTurns || 0) < 2) {
      this.setState({ voiceConvPaused: true });
      return;
    }
    if (next === 'pause') {
      this.setState({ voiceConvPaused: true });
      // TWO TURNS WITH NO RESULT EVENT AT ALL is not the same fact as two
      // turns of silence, and Nova cannot tell them apart from here — it has
      // no level meter open during dictation on iOS by design. So it says
      // what it saw and hands him the one thing that CAN tell them apart,
      // rather than describing his behaviour to him.
      this.toastMsg((this.deafTurns || 0) >= 2
        ? 'Nothing reached Nova from the microphone — not a word, either turn. Settings → “Can Nova hear you?” says why.'
        : 'Conversation paused — tap the mic when you’re ready');
    } else {
      this.maybeAutoListen();
    }
  }
  // ——— The streamed voice: sentence-level TTS pipelining ———
  // A whole-reply round trip means silence for the full compose time PLUS
  // the full synthesis time. Instead each finished sentence goes to /api/tts
  // the moment it exists, fetches run in parallel, and playback drains a
  // strict FIFO through the one gesture-unlocked element — Nova starts
  // talking seconds before he has finished thinking. A generation counter
  // makes a stop/new-turn flush every in-flight fetch harmless.
  resetTtsQueue() {
    // Flushing must never eat words or a reply's completion: reveal any
    // text that hadn't played yet and run any pending finalizer, THEN drop
    // the queue. An interrupted reply shows instantly instead of vanishing.
    for (const e of this.ttsQueue || []) {
      try { if (!e.revealed) e.onPlay?.(); e.finalize?.(); } catch { /* reveal is best-effort */ }
    }
    for (const e of this.ttsQueue || []) clearTimeout(e.retryTimer);
    this.ttsGen = (this.ttsGen || 0) + 1;
    this.ttsQueue = [];
    this.ttsInFlight = 0; // the old generation's fetches land and are ignored
    this.ttsPlaying = false; this.ttsNowSaying = null; this.ttsNowAck = false;
    this.ttsVoiceLock = null; // the next reply chooses its voice afresh
    this.ttsSaidWindow = '';  // nothing has been spoken into the room yet
  }
  // onPlay fires when this sentence's AUDIO starts (or when it provably
  // can't) — it is how text is revealed in sync with speech instead of
  // seconds ahead of it. He named the failure exactly: text-first feels
  // like pressing play on something already written.
  // `stance` (4 Oct 2026): 'contest' when the sentence pushes back; it reaches
  // the captions' clock with the sentence, whichever voice speaks it
  // `ack` (15 Oct 2026): this entry is the reply's ack, dropped if a real
  // sentence is ready before it has started. `onStart` runs only when the
  // audio truly starts (never on a flush, unlike onPlay): the receipts'
  // clock (askNova's turn). `onHeard` (5 Dec 2026): runs only when this
  // sentence's audio truly starts on EITHER voice (onStart runs at once on the
  // phone's own voice, for the receipts' clock); what marks a line as heard
  // (sayFirstThingAfter) hangs here, so a flushed line is marked nothing.
  speakTtsSentence(text, onPlay, { stance = null, ack = false, onStart = null, onHeard = null } = {}) {
    const clean = (text || '').trim().slice(0, 2400);
    if (!clean) return;
    const conn = getConnection();
    if (!conn || !this.ttsUsable()) { onPlay?.(); this.speakIncremental(clean, { stance, ack, onHeard }); onStart?.(); return; }
    if (onHeard) { const clock = onStart; onStart = () => { clock?.(); onHeard(); }; }
    const gen = this.ttsGen || 0;
    // conversational output (replies, briefs, greetings) carries a reveal
    // callback; previews/acks/fillers don't — only the former earns a
    // no-button reply window when the speaking ends
    if (onPlay) this.replyWorthy = true;
    const entry = { done: false, buffer: null, blob: null, onPlay, revealed: false, said: clean, stance, ack, onStart };
    // this turn's instrument (src/turnNet.js): the clip's fetch and decode land on its receipt
    entry.net = this.turnNet || null;
    entry.clipNo = entry.net ? entry.net.clipSlot(ack ? 'ack' : 'answer') : 0;
    (this.ttsQueue = this.ttsQueue || []).push(entry);
    this.beginSpeech(); // matched by endSpeech when the entry plays out or drops
    // A reply already committed to the browser voice does not go back to the
    // engine sentence by sentence — see the ONE VOICE rule in drainTtsQueue.
    if (this.ttsVoiceLock === 'browser') { entry.done = true; entry.failed = true; entry.fetchState = 'none'; this.drainTtsQueue(gen); return; }
    // TWO AT A TIME, IN ORDER (18 Oct 2026 audit). Every sentence used to
    // fetch at once; the serial engine answered six and refused the rest, and
    // 469 sentences in a week were shown as text with no voice. The fetches
    // now go two at a time in queue order (pumpTtsFetches), and a sentence
    // the engine refuses is asked for again once before it falls back.
    entry.conn = conn;
    entry.fetchState = 'waiting';
    entry.tries = 0;
    this.pumpTtsFetches(gen);
  }
  pumpTtsFetches(gen) {
    if (gen !== (this.ttsGen || 0)) return;
    const queue = this.ttsQueue || [];
    const now = Date.now();
    for (const e of ttsFetchesToStart(queue, { max: TTS_MAX_IN_FLIGHT, inFlight: this.ttsInFlight || 0, playing: !!this.ttsPlaying, now })) this.fetchTtsEntry(e, gen);
    // a refused sentence at the head waits out its retry time, then goes again
    const head = queue[0];
    if (head?.fetchState === 'retry' && !this.ttsPlaying && head.retryAt > now && !head.retryTimer) {
      head.retryTimer = setTimeout(() => { head.retryTimer = null; this.pumpTtsFetches(gen); }, head.retryAt - now);
    }
  }
  fetchTtsEntry(entry, gen) {
    entry.fetchState = 'fetching';
    entry.tries += 1;
    this.ttsInFlight = (this.ttsInFlight || 0) + 1;
    // where this clip's time goes (src/turnNet.js clip): from its first request
    if (entry.fetchT0 === undefined) entry.fetchT0 = perfNow();
    api.ttsAudio(entry.conn, entry.said, this.state.voiceVoiceId || undefined)
      .then(async (blob) => {
        // decode NOW, while earlier sentences play — playback then starts
        // from pre-decoded samples on the audio thread, jitter-proof
        // keep the blob EITHER WAY — the decoded buffer can only play through
        // the audio graph, and on iOS the graph is often suspended by then
        entry.blob = blob;
        // A DECODE HAS A DEADLINE (5 Dec 2026): 1.5 s, then the clip is done
        // with no buffer and plays through the <audio> element, as a failed
        // decode already does. A decode that lands later is ignored.
        const fetchMs = perfNow() - entry.fetchT0;
        const decoded = await decodeWithDeadline(async () => decodeSpeech(await blob.arrayBuffer()));
        entry.buffer = decoded.buffer;
        entry.net?.clip(entry.ack ? 'ack' : 'answer', { n: entry.clipNo, fetchMs, bytes: blob.size, decodeMs: decoded.ms, outcome: decoded.outcome });
        entry.fetchState = 'ok';
        entry.done = true;
      })
      .catch((e) => {
        // ONE RETRY. A request that dropped (a cellular blip) goes straight
        // back in line; a sentence the engine refused (400, or 503 while it
        // boots) waits until the sentence before it has finished, so a busy
        // engine gets a breath. A second failure falls back as before.
        const next = ttsFailureAction(e, entry.tries);
        if (next === 'retry-now') { entry.fetchState = 'waiting'; return; }
        if (next === 'retry-later') {
          entry.fetchState = 'retry';
          entry.retryAt = Date.now() + (e?.status === 503 ? Math.min(3000, e.retryAfterMs || 1500) : 0);
          return;
        }
        entry.fetchState = 'failed';
        entry.failed = true;
        entry.done = true;
        entry.net?.clip(entry.ack ? 'ack' : 'answer', { n: entry.clipNo, fetchMs: perfNow() - entry.fetchT0, outcome: 'nofetch' });
      })
      .finally(() => {
        if (gen !== (this.ttsGen || 0)) return; // flushed: resetTtsQueue zeroed the count
        this.ttsInFlight = Math.max(0, (this.ttsInFlight || 0) - 1);
        this.drainTtsQueue(gen);
        this.pumpTtsFetches(gen);
      });
  }
  // A completion barrier: runs when the queue reaches it — i.e. after every
  // sentence queued before it has spoken. Carries a reply's final commit
  // (panel, proposal, streaming:false) so those land WITH the voice, not
  // ahead of it.
  queueTtsFinalize(fn) {
    (this.ttsQueue = this.ttsQueue || []).push({ done: true, finalize: fn });
    this.drainTtsQueue(this.ttsGen || 0);
  }
  drainTtsQueue(gen) {
    if (gen !== (this.ttsGen || 0)) return; // flushed mid-flight — the fetch's beginSpeech was already zeroed
    if (this.ttsPlaying) return;
    const head = (this.ttsQueue || [])[0];
    // A STALE ACK NEVER PLAYS. The ack heads the queue; if its audio is still
    // coming while a real sentence behind it is ready, the answer has caught
    // up and the receipt is dropped (it was never heard, so it releases its
    // speech count and sets no voice for the reply).
    if (head && head.ack && !head.done && (this.ttsQueue || []).some((e) => e !== head && e.done && !e.ack && !e.finalize && !e.failed)) {
      this.ttsQueue.shift();
      head.dropped = true;
      this.endSpeech();
      this.drainTtsQueue(gen);
      return;
    }
    if (!head || !head.done) { this.pumpTtsFetches(gen); return; } // strict order: nothing plays past an unfinished head (a refused head may now go again)
    this.ttsQueue.shift();
    if (head.finalize) { try { head.finalize(); } catch { /* commit is best-effort */ } this.drainTtsQueue(gen); return; }
    const engineFailed = head.failed || (!head.buffer && !head.blob);
    if (engineFailed || this.ttsVoiceLock === 'browser') {
      // ONE VOICE PER REPLY. His report, 14 Sep, driving: the voice "began to
      // change in between each of the voices as it was responding" — Nova's
      // British male one sentence, the phone's Australian female the next.
      // That was the first version of this branch: it sent every sentence the
      // engine failed to the browser voice, and over cellular the engine fails
      // sentences at random. Alternating voices is worse than either voice.
      //
      // So a reply commits to one voice at its FIRST sentence and keeps it:
      //   - the engine spoke first → a later failed sentence (after its retry)
      //     is revealed as text and skipped; the voice never changes mid-reply.
      //   - the engine failed first → the whole reply goes to the browser voice,
      //     including sentences whose audio did arrive. Audible and consistent,
      //     which in the car is what matters; the voice test names the cause.
      try { head.onPlay?.(); head.revealed = true; } catch { /* best-effort */ }
      // shown as text with no voice, after its retry: counted on the turn's
      // receipt (droppedSentences), so a dropped sentence is never silent twice
      if (this.ttsVoiceLock === 'server') { if (!head.ack) this.ttsDropped = (this.ttsDropped || 0) + 1; this.endSpeech(); this.drainTtsQueue(gen); return; }
      // a failed ACK is skipped, never the reason the reply changes voice:
      // the receipt is not worth the phone's voice for every sentence after it
      if (head.ack && this.ttsVoiceLock !== 'browser') { this.endSpeech(); this.drainTtsQueue(gen); return; }
      this.ttsVoiceLock = 'browser';
      if (this.state.voiceSpeak && head.said) {
        this.ttsPlaying = true;          // the queue HOLDS: order survives
        this.ttsNowSaying = head.said;   // still owed to him if he leaves mid-sentence
        this.ttsNowAck = !!head.ack;     // an ack in the air is not the reply (interruptTurn.js)
        this.noteSpokenAloud(head.said);
        try { head.onStart?.(); } catch { /* a receipt is best-effort */ }
        this.speakFallback(head.said, () => {
          if (gen !== (this.ttsGen || 0)) return; // a stop flushed this generation
          this.ttsPlaying = false; this.ttsNowSaying = null;
          this.endSpeech(); this.drainTtsQueue(gen);
        }, { stance: head.stance });
        return;
      }
      this.endSpeech(); this.drainTtsQueue(gen); return;
    }
    if (!this.ttsVoiceLock) this.ttsVoiceLock = 'server'; // the engine spoke first: this reply is his
    this.ttsPlaying = true;
    // the sentence in the air — half of what an interrupted brief still owes
    // him (the queue behind it is the other half)
    this.ttsNowSaying = head.said || null;
    this.ttsNowAck = !!head.ack;
    this.noteSpokenAloud(head.said);
    // his name and face in the iPhone's own Dynamic Island if he leaves while
    // he is talking (nowPlaying.js) — the island's pause stops him
    nowPlayingSpeaking(head.said, () => this.stopSpeaking());
    resumeAudioGraph(); // a suspended graph plays SILENTLY — resume before every chunk
    // ...but resume() only lands near a gesture, and a reply arrives from the
    // network. If the graph is still not running, the decoded buffer CANNOT
    // be heard — fall through to the gesture-unlocked <audio> element, which
    // plays through the OS directly. (Nova went silent on his phone for
    // exactly this reason; the watchdog made it look like it had spoken.)
    if (head.buffer && graphRunning()) {
      // the crisp path: pre-decoded samples straight onto the audio thread
      const src = playSpeechBuffer(head.buffer, () => {
        if (this.currentSource === src) this.currentSource = null;
        if (gen !== (this.ttsGen || 0)) return;
        this.ttsPlaying = false; this.ttsNowSaying = null; this.endSpeech();
        this.drainTtsQueue(gen);
      });
      this.currentSource = src;
      // the captions' clock: this sentence's audio starts now and lasts
      // exactly the decoded buffer (speechClock.js, the full-screen Nova)
      noteSpokenSentence(head.said, head.buffer.duration * 1000, { stance: head.stance });
      try { head.onStart?.(); } catch { /* a receipt is best-effort */ }
      try { head.onPlay?.(); head.revealed = true; } catch { /* best-effort */ }
      return;
    }
    const url = URL.createObjectURL(head.blob);
    const audio = this.sharedAudio || new Audio();
    this.currentAudio = audio;
    const detachMeter = attachSpeechElement(audio); // the core hears every sentence
    // no meter available (unwired element on iOS) → the core rides the
    // synthetic envelope so it still visibly speaks
    const synthetic = !graphRunning();
    if (synthetic) holdSyntheticSpeech(true);
    let settled = false; // ended/error/rejected-play can ALL fire for one chunk on a src swap
    const done = () => {
      if (settled) return;
      settled = true;
      if (synthetic) holdSyntheticSpeech(false);
      URL.revokeObjectURL(url); detachMeter();
      if (gen !== (this.ttsGen || 0)) return; // a stop flushed this generation — don't touch live state
      this.ttsPlaying = false; this.ttsNowSaying = null; this.endSpeech();
      this.drainTtsQueue(gen);
    };
    audio.src = url;
    audio.onended = done;
    audio.onerror = done;
    audio.play().then(() => {
      // audio is genuinely rolling — NOW the words may appear
      this.noteSpeechHeard();
      // the captions' clock: the element's own length (estimated if the
      // browser has not read it, and the sentence says so)
      noteSpokenSentence(head.said, Number.isFinite(audio.duration) ? audio.duration * 1000 : null, { stance: head.stance });
      try { head.onStart?.(); } catch { /* a receipt is best-effort */ }
      try { head.onPlay?.(); head.revealed = true; } catch { /* best-effort */ }
    }).catch((err) => {
      // The reply exists but the device refused to play it. NEVER let that
      // be silent AND invisible — that is exactly how "I heard nothing"
      // happened with no way to tell why.
      this.noteSpeechBlocked(head.said, err);
      try { head.onPlay?.(); head.revealed = true; } catch { /* best-effort */ }
      done();
    });
  }
  // VOICE SELF-TEST. "I heard nothing" has half a dozen possible causes and
  // no way to tell them apart from the couch. This walks the real path —
  // replies enabled, engine reachable, audio fetched, audio actually
  // PLAYED — and names the stage that failed, from inside his tap.
  // THE MIC CHECK — the other direction. runVoiceTest asks whether he can hear
  // Nova; this asks whether Nova can hear HIM, which is the half that has been
  // broken on his phone since before anything started keeping receipts.
  //
  // It lives here rather than in micCheck.js so the answer is not only a toast:
  // the finished report goes to the same rail the turn receipts do, so the next
  // session reads the verdict instead of re-deriving it from ten silent turns.
  async runMicCheck() {
    if (this.state.micCheck?.running) return;
    this.setState({ micCheck: { running: true, stages: [], prompt: '', verdict: null } });
    const report = await runMicCheck({
      onStage: (stage, ok, detail) => this.setState((st) => ({
        micCheck: { ...(st.micCheck || {}), stages: [...((st.micCheck || {}).stages || []), { stage, ok, detail }] },
      })),
      // what he should be DOING right now — a check he sits silently through
      // measures his silence and proves nothing
      onSay: (prompt) => this.setState((st) => ({ micCheck: { ...(st.micCheck || {}), prompt } })),
    }).catch((e) => ({ verdict: { cause: `The check itself failed: ${e?.message || e}`, fix: 'Run it again.', settled: false } }));
    this.setState((st) => ({ micCheck: { ...(st.micCheck || {}), running: false, prompt: '', verdict: report.verdict } }));
    // a receipt, on the same rail as the turn endings — fire and forget
    reportTurnEnd('mic-check', this.state.voiceHold, {
      reason: report.verdict?.settled ? 'mic-check-settled' : 'mic-check',
      ms: 0, restarts: 0,
      heard: (report.continuousResults || 0) + (report.singleResults || 0) > 0,
      why: report.verdict?.cause || '',
      text: JSON.stringify({
        permission: report.permission, peak: report.peakLevel,
        cont: report.continuousResults, single: report.singleResults,
        audioSession: report.audioSession,
      }),
    });
  }

  // THE GLASS METER (3 Nov 2026, src/glassMeter.js): Home, Train and Fuel
  // scrolled with the glass on and off, timed on HIS phone, then back to the
  // Check page with the result; the run also goes to the Mac
  // (server/data/perf/glass.jsonl) so a session can read what his phone drew.
  async runGlassTest() {
    if (this.state.glassTest?.running) return;
    this.setState({ glassTest: { running: true, stage: 'Starting', lines: null } });
    let report = null;
    try {
      report = await measureGlass({
        screens: ['mission', 'workouts', 'recipes'],
        go: (id) => this.navigate(id),
        onStage: (stage) => this.setState((st) => ({ glassTest: { ...(st.glassTest || {}), stage } })),
      });
    } catch (e) {
      report = { screens: [], error: String(e?.message || e) };
    }
    this.navigate('settings');
    setTimeout(() => {
      this.openSettingsPage('check');
      // the answer is what he waited 25 s for: bring it into view
      setTimeout(() => document.querySelector('[data-set-key="glass"]')?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 450);
    }, 60);
    const lines = report.error ? [{ id: 'glass', ok: false, line: `The meter itself failed: ${report.error}` }] : glassSummary(report);
    this.setState({ glassTest: { running: false, stage: '', lines } });
    const conn = getConnection();
    if (conn && !report.error) api.reportGlass(conn, { ...report, style: this.state.novaStyle, material: this.state.material }).catch(() => {});
  }

  async runVoiceTest() {
    const conn = getConnection();
    const set = (stage, ok, detail) => this.setState((s) => ({
      voiceTest: { ...(s.voiceTest || {}), running: true, stages: [...((s.voiceTest || {}).stages || []), { stage, ok, detail }] },
    }));
    this.setState({ voiceTest: { running: true, stages: [] } });
    this.primeSpeech(); // inside the gesture
    set('Spoken replies', !!this.state.voiceSpeak, this.state.voiceSpeak ? 'on' : 'OFF — turn it on above');
    set('Connected to your Mac', !!conn, conn ? 'yes' : 'no — set the backend URL in Settings');
    if (!conn) { this.setState((s) => ({ voiceTest: { ...s.voiceTest, running: false } })); return; }
    // CONFIGURED, NOT READY is its own stage result: the engine is installed
    // and cannot speak. Reporting it as the engine's name is what let a dead
    // sidecar pass this test all day.
    const engineUp = this.ttsUsable();
    set('Speech engine', engineUp,
      engineUp ? (this.state.liveTts.engine || 'ready')
        : this.state.liveTts?.configured
          ? `${this.state.liveTts.engine || 'the local engine'} is installed but not answering — starting it now; the browser voice covers this reply`
          : 'not configured — the browser voice will be used');
    let blob = null;
    try {
      blob = await api.ttsAudio(conn, 'Voice test. If you can hear this, sir, everything is working.', this.state.voiceVoiceId || undefined);
      set('Audio received', true, `${Math.round(blob.size / 1024)} KB`);
    } catch (e) {
      set('Audio received', false, e.message);
      this.setState((s) => ({ voiceTest: { ...s.voiceTest, running: false } }));
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = this.sharedAudio || new Audio();
    audio.src = url;
    try {
      await audio.play();
      set('Playing', true, 'you should be hearing it now');
    } catch (e) {
      set('Playing', false, `${e?.name || 'refused'} — check the silent switch, the volume, and that Nova is allowed to play sound`);
    }
    audio.onended = () => URL.revokeObjectURL(url);
    this.setState((s) => ({ voiceTest: { ...s.voiceTest, running: false } }));
  }
  // Speech genuinely reached his ears — clear any standing warning.
  noteSpeechHeard() {
    this.speechEverPlayed = true;
    this.speechBlockedTexts = [];
    // the automatic brief only counts as delivered once a line truly played
    if (this.state.speechBlocked) this.setState({ speechBlocked: null });
  }
  // It didn't. Say so, and keep the words so one tap can play them: a tap is
  // a gesture, which is the very thing iOS wants before it will make sound.
  // A multi-sentence sequence (the morning brief is the extreme case — a
  // dozen lines queued back to back) blocks EVERY sentence the same way, one
  // after another; the banner used to just get overwritten by whichever line
  // failed last, so one tap only ever replayed the tail of a brief. Lines
  // are now collected on an INSTANCE FIELD (not read back from this.state)
  // for the whole speaking generation (ttsGen — the same counter
  // stopSpeaking()/resetTtsQueue() already use to know what's stale):
  // consecutive blocked sentences can land in the same React batch, where
  // this.state.speechBlocked would still read its pre-batch value for all of
  // them — reading back state to decide whether to accumulate would silently
  // drop everything but the last line, the exact bug this replaces.
  noteSpeechBlocked(said, err) {
    const reason = /NotAllowed/i.test(String(err?.name || err || ''))
      ? 'your phone blocked the audio'
      : /NotSupported/i.test(String(err?.name || err || '')) ? 'the audio format was refused' : 'the audio could not start';
    const gen = this.ttsGen || 0;
    if (this.speechBlockedGen !== gen) { this.speechBlockedTexts = []; this.speechBlockedGen = gen; }
    this.speechBlockedTexts.push(said || '');
    this.setState({ speechBlocked: { texts: this.speechBlockedTexts.slice(), reason } });
  }
  // Speech was never ATTEMPTED (engine off, replies off, status not in yet) —
  // distinct from attempted-and-refused, but it costs him the same silence,
  // so it earns the same visible bar and the same one-tap replay.
  noteSpeechUnavailable(texts, reason) {
    if (!texts?.length) return;
    this.speechBlockedTexts = texts.slice();
    this.speechBlockedGen = this.ttsGen || 0;
    this.setState({ speechBlocked: { texts: texts.slice(), reason } });
  }
  // He left mid-brief and came back. Whether iOS kept the audio running while
  // the app was backgrounded is not knowable from here — so this measures it
  // instead of assuming: if not one queued sentence advanced while he was
  // away, the audio is dead and those words are owed to him. It earns the
  // SAME bar as blocked speech, because it costs him the same silence.
  //
  // A stalled queue is also a queue that will never drain on its own — the
  // 'ended' event that would advance it is never coming — so it is cleared
  // before the replay is offered, or the next reply would queue behind a
  // corpse. Order matters: stopSpeaking() bumps ttsGen, and the replay must
  // be stamped with the NEW generation to survive.
  settleSpeechAcrossBackground() {
    const before = this.leftMidSpeech;
    this.leftMidSpeech = null;
    if (!before) return;
    const after = unspokenTexts(this.ttsNowSaying, this.ttsQueue);
    if (resumeVerdict(before, after) !== 'stalled') return; // still talking, or finished
    this.stopSpeaking({ interrupt: false });   // iOS cut it, not him
    this.noteSpeechUnavailable(before, 'the audio stopped when you left');
  }
  // Replay what he never heard, from inside the tap.
  replayBlockedSpeech() {
    const b = this.state.speechBlocked;
    if (!b) return;
    this.speechBlockedTexts = [];
    this.primeSpeech();
    this.setState({ speechBlocked: null });
    this.stopSpeaking({ interrupt: false });
    for (const t of b.texts) { if (t) this.speakTtsSentence(t, () => {}); }
  }
  // ——— THE MODEL CHOICE GATE ———
  // Before a reasoning-heavy job runs on its default model, ask whether this
  // ONE run should use Opus instead (his ask, 24 Aug). `run` is held until
  // answered — a tap on the popup, a spoken reply while on the Voice screen,
  // or a cancel — and never fires on its own; that IS the "hard gate".
  //
  // THE BOARD DECIDES WHETHER THERE IS A QUESTION (25 Sep 2026). His model
  // board already runs the Researcher, the Watcher, Scout and the Librarian
  // on Opus; asking "Opus, or is Sonnet fine?" there offered no real choice,
  // and "fine" ran them on Sonnet, below his own setting. The server says per
  // surface whether asking means anything (GET /api/model-gates); when it
  // does not, the job simply runs on the board's model. Unknown (an older
  // server, not loaded yet) keeps asking, which is the safe side.
  loadModelGates() {
    const conn = getConnection();
    if (!conn || this.state.connectionStatus === 'demo') return;
    api.modelGates(conn).then(({ gates }) => this.setState({ modelGates: gates || null })).catch(() => { /* keep asking */ });
  }
  gateModelChoice(lane, run) {
    const g = this.state.modelGates?.[lane];
    if (g && g.ask === false) { run(undefined); return; }
    this.setState({ modelChoicePending: { lane, run } });
  }
  // 'keep' = the lane's board model (the run gets no override); 'opus' = this
  // one run on Opus. A literal 'sonnet' is no longer sent from here.
  resolveModelChoice(model) {
    const p = this.state.modelChoicePending;
    if (!p) return;
    this.setState({ modelChoicePending: null });
    p.run(model === 'keep' ? undefined : model);
  }
  // An explicit "no" — the request itself is abandoned, not defaulted. A
  // silent auto-run on dismiss would make the gate decorative.
  cancelModelChoice() {
    if (!this.state.modelChoicePending) return;
    this.setState({ modelChoicePending: null });
    this.toastMsg('Cancelled — nothing was dispatched.');
  }
  // A spoken reply to the gate is not a new question — parsed locally and
  // instantly (no model round-trip to tell "opus" from "sonnet" apart).
  // Genuinely ambiguous replies fall back to the safe default rather than
  // asking again: a hard gate that can never resolve would leave the
  // original request unanswered forever, which is worse than proceeding.
  resolveModelChoiceFromSpeech(question) {
    const pending = this.state.modelChoicePending;
    const t = String(question || '').toLowerCase();
    const choice = /\b(opus|deeper|stronger|the strong one|go big|more thorough|go deep|really dig in)\b/.test(t) ? 'opus'
      : /\b(sonnet|haiku|no|nah|nope|fine|default|quick|as.is|go ahead|that'?s fine|keep it|normal|standard)\b/.test(t) ? 'keep'
      : null;
    // "keep" runs what his board says for this lane, and is named as such
    const keepLabel = this.state.modelGates?.[pending?.lane]?.keepLabel || 'the usual model';
    const said = choice === 'opus' ? 'Opus it is.' : choice ? `${keepLabel} it is.` : `Not sure I caught that, sir — I'll go with ${keepLabel}.`;
    this.setState((s) => ({
      voiceChat: [...s.voiceChat, { at: Date.now(), who: 'you', text: question }, { at: Date.now(), who: 'nova', text: said }],
      modelChoicePending: null,
    }));
    if (this.state.voiceSpeak) this.speak(said);
    pending.run(choice === 'opus' ? 'opus' : undefined);
  }
  // ONE PLAYER, ALWAYS. This used to fetch and play its own audio element,
  // completely outside the sentence FIFO that every other spoken thing goes
  // through — so the doorman's greeting and the morning brief were two
  // independent players, and on 15 Sep he opened Nova and heard BOTH AT ONCE.
  // Anything that can start while something else is speaking has to queue
  // behind it, which is the entire point of the queue.
  //
  // speakTtsSentence carries the engine path, the one-retry, the
  // one-voice-per-reply lock and the browser fallback — everything this hand-
  // rolled copy had, minus the second player.
  speak(text) {
    if (!this.state.voiceSpeak) { this.maybeAutoListen(); return; }
    this.speakTtsSentence(String(text || '').slice(0, 2400));
  }
  // The chosen SpeechSynthesisVoice, resolved once and kept. getVoices() plus
  // three fallback scans ran on EVERY sentence of a spoken reply, and on this
  // machine the list is ~200 voices — work repeated per sentence for an answer
  // that never changes mid-reply. Re-resolves only when his pick changes or
  // the engine's voice list does (it loads asynchronously, and on iOS it can
  // arrive empty and fill in later).
  resolveSpeechVoice() {
    let voices = [];
    try { voices = window.speechSynthesis.getVoices() || []; } catch { return null; }
    const key = `${this.state.speechVoiceURI || ''}|${voices.length}`;
    if (this.speechVoiceKey === key) return this.speechVoiceCached;
    const chosen = this.state.speechVoiceURI && voices.find((v) => v.voiceURI === this.state.speechVoiceURI);
    const picked = chosen || voices.find((v) => v.lang === 'en-AU') || voices.find((v) => (v.lang || '').startsWith('en')) || null;
    // don't cache a miss from an empty list — that's "not loaded yet", not "none"
    if (voices.length) { this.speechVoiceKey = key; this.speechVoiceCached = picked; }
    return picked;
  }
  speakFallback(text, finish, { stance = null, onStart = null } = {}) {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = this.resolveSpeechVoice();
      // the captions' clock: the phone's own voice reports no length, so the
      // sentence is paced on an estimate and marked as one (speechClock.js)
      u.onstart = () => noteSpokenSentence(text, null, { stance });
      // the phone's own queue (speakIncremental): this sentence is now the one in the air
      if (onStart) { const clock = u.onstart; u.onstart = () => { try { onStart(); } catch { /* bookkeeping only */ } clock(); }; }
      u.onend = finish;
      u.onerror = finish;
      window.speechSynthesis.speak(u);
    } catch {
      finish();
    }
  }
  setSpeechVoice(uri) {
    localStorage.setItem('novaos.speechVoiceURI', uri || '');
    this.setState({ speechVoiceURI: uri || '' });
    // a short preview so he hears the choice immediately
    this.stopSpeaking({ interrupt: false });
    if (this.state.voiceSpeak) setTimeout(() => this.speakFallback('This is how Nova will sound.', () => {}), 60);
  }
  setVoiceSpeak(on) {
    localStorage.setItem('novaos.voiceSpeak', on ? '1' : '0');
    this.setState({ voiceSpeak: on });
    if (!on) this.stopSpeaking({ interrupt: false });   // he will read it: not a cut
  }
  // "Hey Nova" — opt-in, because it holds the mic open. Nothing in Nova
  // turns a microphone on without him saying so.
  setWakeWord(on) {
    localStorage.setItem('novaos.wakeWord', on ? '1' : '0');
    this.setState({ wakeWordOn: on });
  }
  // bare "Nova, …" (opt-in, under the wake word). Turning it on by hand also
  // lifts this session's false-wake valve: he has said he wants it.
  setWakeBare(on) {
    try { localStorage.setItem('novaos.wakeBare', on ? '1' : '0'); } catch { /* best-effort */ }
    this.bareMisses = 0;
    this.setState({ wakeBareOn: on, wakeBareSessionOff: false });
  }
  // STANDBY ("take five", server/lib/standby.js). The server owns the state
  // and its expiry; this mirrors it so nothing on this device starts talking
  // while he has asked for quiet. `standbyLive` is kept on the instance as
  // well as in state, because the sync reads it in the same tick it lands.
  // Expiry is by the clock: a timer only redraws the island when it passes.
  standbyOn() {
    const s = this.standbyLive;
    return !!(s?.on && s.until && Date.parse(s.until) > Date.now());
  }
  // the island's "I'm back": ends it on the Mac, and says the same line
  endStandby() {
    const conn = getConnection();
    this.setStandbyLive({ on: false });
    if (!conn) return;
    api.endStandby(conn).then((r) => {
      this.setStandbyLive(r?.standby || { on: false }, { said: true });
      if (r?.text && this.state.voiceSpeak) this.speak(r.text);
    }).catch(() => this.toastMsg('Couldn’t reach the Mac to end standby. Say “I’m back” and it will.'));
  }
  // THE ALERT LAYER (server/lib/alerts.js, src/AlertCard.jsx). The server
  // writes every word; this only decides WHEN this device shows and says it.
  //   now  — drops out of the island at once; if he is in a voice session
  //          (speech on, a spoken turn in the last five minutes, Nova not
  //          already talking) its one code-written line is said first, as
  //          its own reply on the TTS queue
  //   next — drops out of the island on the next sync he sees (not while he
  //          has stood Nova by), and closes his next spoken turn's answer
  //          with "One thing first: …" (sayFirstThingAfter, 5 Dec 2026)
  // Each alert drops once per device. The card stays until he taps it (its
  // action), taps it away or throws it up; each is a receipt on the Mac.
  alertsShownSet() {
    if (!this.alertsShown) {
      try { this.alertsShown = new Set(JSON.parse(localStorage.getItem('novaos.alertsShown') || '[]')); } catch { this.alertsShown = new Set(); }
    }
    return this.alertsShown;
  }
  rememberAlertShown(id) {
    const set = this.alertsShownSet();
    set.add(id);
    try { localStorage.setItem('novaos.alertsShown', JSON.stringify([...set].slice(-60))); } catch { /* best-effort */ }
  }
  alertActed(id, how) {
    const conn = getConnection();
    if (!conn || !id) return;
    this.alertsAnswered = this.alertsAnswered || new Set();
    if (how !== 'spoken-only') {
      if (this.alertsAnswered.has(id)) return;
      this.alertsAnswered.add(id);
    }
    api.alertActed(conn, id, how).catch(() => { /* a lost receipt is a lost row, never an error in his face */ });
  }
  // WHERE HE IS (src/where.js): read from this device's real state each
  // time, never cached. The native shell counts as the installed app.
  whereNow() {
    let native = false;
    try { native = !!window.Capacitor?.isNativePlatform?.(); } catch { /* not the shell */ }
    return whereAmI(readWhereInputs(this.state, { mac: isMacDevice(), standalone: isStandalone() || native }));
  }
  voiceSessionLive() {
    return !!this.state.voiceSpeak && Date.now() - (this.lastSpokenTurnAt || 0) < 5 * 60_000;
  }
  runAlertAction(alert, action) {
    if (!action) return;
    this.alertActed(alert.id, 'tapped');
    if (action.open) {
      try { window.location.hash = action.open.replace(/^#/, ''); } catch { /* no window */ }
      return;
    }
    const conn = getConnection();
    if (!conn || !action.verb) return;
    api.act(conn, action.verb, action.args || {})
      .then((r) => { const line = r?.text || r?.said; if (line) { if (this.state.voiceSpeak && this.voiceSessionLive()) this.speakTtsSentence(line, () => {}); else this.toastMsg(line); } })
      .catch((e) => this.toastMsg(`Couldn’t run that: ${e.message}`));
  }
  setAlertsLive(list) {
    const alerts = Array.isArray(list) ? list.filter((a) => a && a.id && (a.tier === 'now' || a.tier === 'next')) : [];
    this.alertsLive = alerts;
    const shown = this.alertsShownSet();
    for (const a of alerts) {
      if (shown.has(a.id)) continue;
      // standby holds tier next; tier now gets through (his call, 15 Oct)
      if (a.tier === 'next' && this.standbyOn()) continue;
      // BY PLACE (server/lib/alerts.js allowedTiers): at the gym and in the
      // car tier next waits, untouched, for a sync from somewhere else.
      // `waits` / `showCard` absent (an older server) is the old behaviour.
      if (a.waits) continue;
      const canSay = a.tier === 'now' && a.speak !== false && !a.spokenAt && a.spoken && this.voiceSessionLive() && !this.state.voiceSpeaking && !this.state.voiceBusy;
      // driving: spoken only. One it cannot say now stays unshown, so it
      // drops when he is somewhere he can see it (the push already went)
      if (a.showCard === false && !canSay) continue;
      this.rememberAlertShown(a.id);
      if (canSay) {
        this.speakTtsSentence(a.spoken, () => {});
        this.alertActed(a.id, 'spoken-only');
        a.spokenAt = new Date().toISOString();
      }
      if (a.showCard === false) continue;
      notify({
        id: `alert:${a.id}`,
        card: { ...a, onAction: (action) => this.runAlertAction(a, action) },
        // THE WORKOUT'S OWN CARD FOLDS AWAY (his yes, 22 Dec 2026). The live
        // workout already sits in the island as a pill; this card parked over
        // the top band of every screen (Fuel's +, the titles) until thrown.
        // It shows for seven seconds he is looking (the island's clock stops
        // while the app is hidden), then the pill is what remains. Every
        // other alert still stays until he puts it away.
        duration: a.kind === 'pocket' ? POCKET_CARD_MS : null,
        // a tap on the card (not its action) or a throw up into the island:
        // seen, and put away. alertActed ignores it after a tap.
        onClose: () => this.alertActed(a.id, 'dismissed'),
      });
    }
  }
  // "One thing first: …": at most ONE line per spoken turn, code-written on
  // the Mac, never repeated. Since his 5 Dec call it is said AFTER the
  // answer's last sentence (`moment` 'reflex' or 'answered'), or after the ack
  // when no answer comes ('failed'); src/firstThingTurn.js holds the rules.
  //  - A FAULT HE HAS NOT HEARD TODAY goes first (1 Nov 2026, Wren's
  //    preflight first line; server/lib/firstLineFaults.js names the faults),
  //    once per day per fault, in the source's own words through lintSpoken.
  //    Tier now: it passes standby and every place, as a tier-now alert does.
  //  - else a tier-next alert, said at most once; a reading of his body (HRV)
  //    only into a turn about his body (src/firstThingFit.js, 1 Nov).
  // Nothing due, nothing said. It is marked heard (the server's heard list,
  // this device's memory, the alert's spokenAt and receipt) only when its
  // audio starts: a flushed line is marked nothing and stays due.
  sayFirstThingAfter(seq, moment, { held = false, away = false } = {}) {
    const due = seq != null && this.firstThingDue === seq;
    if (due) this.firstThingDue = null;   // this turn's one chance, taken or not
    if (!firstThingNow(moment, { due, held, away }) || !this.state.voiceSpeak) return;
    const now = Date.now();
    const fl = this.firstLineLive;
    const pick = pickFirstThing({
      faults: fl?.faults,
      heardToday: heardOn(dayKey(now), fl ? { day: fl.day, ids: fl.heard } : null, this.firstLineHeardHere || null),
      alerts: this.alertsLive || [],
      hisWords: this.firstThingWords || '',
      standby: this.standbyOn(),
      now,
    });
    if (!pick) return;
    this.speakTtsSentence(pick.kind === 'fault' ? lintSpoken(pick.line) : pick.line, null, { onHeard: () => this.firstThingHeard(pick) });
  }
  // The line's audio has started: now it counts as heard, once. A fault goes
  // on the server's heard list and this device remembers it until the next
  // sync brings that list back; an alert is marked said here and on the Mac.
  firstThingHeard(pick) {
    if (!pick || pick.heard) return;
    pick.heard = true;
    if (pick.kind === 'fault') {
      const fl = this.firstLineLive;
      this.firstLineHeardHere = heardWith(pick, fl ? { day: fl.day, ids: fl.heard } : null, this.firstLineHeardHere || null);
      const conn = getConnection();
      if (conn) api.firstLineHeard(conn, pick.id).catch(() => { /* this device still remembers it for today */ });
      if (pick.alertId) this.alertActed(pick.alertId, 'spoken-only');
      return;
    }
    // the alert as the latest sync holds it (a sync may have replaced the object)
    const at = new Date().toISOString();
    for (const a of this.alertsLive || []) if (a.id === pick.id) a.spokenAt = at;
    this.alertActed(pick.id, 'spoken-only');
  }
  setStandbyLive(next, { said = false } = {}) {
    const was = this.standbyOn();
    const s = next && next.on && next.until ? { on: true, until: String(next.until) } : { on: false, until: null };
    this.standbyLive = s;
    clearTimeout(this.standbyTimer);
    if (s.on) {
      const left = Date.parse(s.until) - Date.now();
      if (left > 0 && left < 13 * 3600e3) this.standbyTimer = setTimeout(() => this.setStandbyLive({ on: false }), left + 250);
    }
    const prev = this.state.liveStandby;
    if (prev?.on !== s.on || prev?.until !== s.until) this.setState({ liveStandby: s });
    // a standby that started on ANOTHER device drops here once, so he can see
    // why this one is quiet; the turn that set it here already said so aloud
    if (s.on && !was && !said) {
      const d = new Date(s.until);
      const h = ((d.getHours() + 11) % 12) + 1;
      notify({ id: 'standby', tone: 'nova', title: 'STANDING BY', message: `until ${h}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`, duration: 3200 });
    }
    // back by his word: what was held, as one card under the spoken count
    const landed = Array.isArray(next?.landed) ? next.landed.filter((x) => x?.text) : [];
    if (!s.on && said && landed.length) {
      notify({ id: 'standby-back', tone: 'nova', title: `${landed.length} WHILE YOU WERE OUT`, message: landed.slice(-3).map((x) => x.text).join(' · '), duration: 9000, onPress: () => this.navigate('inbox') });
    }
  }
  // How long he may pause before Nova takes the pause as the end of his turn.
  // Stored per device, because it is about how he talks on that device.
  setVoiceHold(value) {
    const chosen = holdTiming(value).value;
    localStorage.setItem('novaos.voiceHold', chosen);
    this.setState({ voiceHold: chosen });
  }
  // Heard its name. Two jobs, in this order: CUT NOVA OFF (barge-in — the
  // whole point of being able to say its name mid-reply), then open the mic
  // exactly as a tap on the core does. Nothing here starts listening on its
  // own: the mic opens because he said the words or touched the icon.
  // THE WORDS THAT OPENED THE TURN. Said after the wake word, or said over the
  // top of Nova — either way they are the start of what he is telling it, and
  // dropping them made him repeat himself. Consumed once, by whichever
  // microphone opens next; a seed nobody collects is cleared by the next turn.
  takeVoiceSeed() {
    const seed = this.pendingVoiceSeed || '';
    this.pendingVoiceSeed = '';
    return seed;
  }
  // He answered, so whatever opened that turn was right. Called on every send.
  noteHeardHim() {
    this.lastTurnWasBargeIn = false;
    this.bargeMisses = 0;
    this.lastTurnWasBareWake = false;
    this.bareMisses = 0;
  }
  onWakeWord(rest, { bare = false } = {}) {
    // a bare "Nova, …" wake that hears nothing is counted (notifyEmptyListen)
    if (bare) this.lastTurnWasBareWake = true;
    markListen('wake');
    this.pendingVoiceSeed = String(rest || '').slice(0, 400);
    this.stopSpeaking();
    this.prewarmAsk();
    if (this.state.liveTalkOn || this.state.screen === 'voice') {
      this.setState((s) => ({ voiceConvMode: true, voiceConvPaused: false, voiceBusy: false, voiceAutoListenTick: s.voiceAutoListenTick + 1 }));
      return;
    }
    this.startLiveTalk();
  }
  // The Mac's full-screen mode: the sidebar folds away behind a themed
  // chevron (⌘B also toggles it), and the arrow to bring it back rides the
  // left edge so the way out is never hidden.
  toggleSidebar() {
    const hidden = !this.state.sidebarHidden;
    try { localStorage.setItem('novaos.sidebarHidden', hidden ? '1' : '0'); } catch { /* best-effort */ }
    this.setState({ sidebarHidden: hidden });
  }
  setVoiceId(id) {
    localStorage.setItem('novaos.voiceId', id);
    // hear the choice immediately — a short statement in the NEW voice, so
    // picking is never guesswork (and never a question he isn't answering).
    // Debounced: flicking through the list previews only where he LANDS —
    // rapid stop/queue cycles on the shared element raced and went mute.
    this.setState({ voiceVoiceId: id }, () => {
      this.stopSpeaking({ interrupt: false });
      clearTimeout(this.voicePreviewTimer);
      this.voicePreviewTimer = setTimeout(() => {
        if (this.state.voiceVoiceId !== id) return; // he moved on — preview the final pick only
        if (this.state.voiceSpeak && this.ttsUsable()) this.speakTtsSentence('This is how I sound, sir.');
      }, 300);
    });
  }
  doCoach(preset, { opening = false } = {}) {
    const q = (preset || this.state.coachInput).trim(); if (!q) return;
    const conn = getConnection();
    // THE STUDY LANE: a paper handed to the Coach with a link goes through the
    // lane (Researcher reads it, Coach judges it against his block), not into
    // a plain chat turn that would answer from memory of the abstract.
    if (conn && this.state.connectionStatus !== 'demo' && /https?:\/\//.test(q) && this.routeIntentLocal(q)?.lane === 'paper') {
      this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'you', text: q }], coachInput: '' }));
      api.sendIntent(conn, q, 'paper').then((r) => {
        this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'coach', text: r.said || 'On it — the study is being read against your block. Any change lands in the Inbox.' }] }));
        this.refreshInbox?.();
      }).catch((e) => this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'coach', text: `I could not start on that study: ${e.message}` }] })));
      return;
    }
    // live backend → the real evidence-based coach; demo keeps the script
    if (conn && this.state.connectionStatus !== 'demo') {
      if (this.state.coachBusy) return;
      this.setState((s) => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'you', text: q }], coachInput: '', coachBusy: true }));
      // a live session travels with the question — the Coach answers for the
      // gym floor when one is in progress (never for a history edit)
      const ws = this.state.workoutSession;
      // WHICH LIFT IS OPEN: the card he is looking at (the same choice the
      // session screen makes, valsSessionSummary), so "this exercise" means it
      const okIdx = (i) => Number.isInteger(i) && i >= 0 && i < (ws?.exercises?.length || 0);
      const sumKey = ws ? String(ws.startedAt ?? `${ws.routineId}:${ws.routineName}`) : null;
      const viewing = !ws ? null
        : this.state.sessionSumKey === sumKey && okIdx(this.state.sessionSumLift) ? this.state.sessionSumLift
          : okIdx(ws.voiceCursor) && !ws.exercises[ws.voiceCursor].skipped ? ws.voiceCursor : null;
      const liveSession = ws && !this.state.editingSessionId
        ? { routineName: ws.routineName, ...(viewing != null ? { viewing } : {}), exercises: ws.exercises.map((e) => ({ name: e.name, skipped: !!e.skipped, sets: e.sets.map((s) => ({ weight: s.weight, reps: s.reps, rpe: s.rpe || null, done: !!s.done })) })) }
        : null;
      // a trailing PROPOSE line is a typed directive for the server, not
      // prose — keep it out of the streamed render
      const stripDirective = (t) => t.replace(/(^|\n)\s*(SHOW|PROPOSE|RESEARCH|CONSULT|WITHDRAW)\s*(\{[\s\S]*)?$/, '');
      // DISCUSSING A SUGGESTION (the deck's Discuss, 25 Sep): his words go to
      // Coach with the card they are about; the chat shows only what he typed
      const about = this.state.coachDiscuss ? this.coachSuggestionCards().find((c) => c.id === this.state.coachDiscuss) : null;
      // A revised change REPLACES the card: Coach takes its own card back
      // (WITHDRAW, lib/coachProposals.js) instead of leaving him to turn it
      // down — "Turn down both pending curl cards" was his chore on 25 Sep.
      const opener = opening
        ? ' He has just tapped Discuss on this card and said nothing else yet, so open the conversation: in plain words, what the change does to his week (which session, which sets), why you suggested it and what you based it on, what he would give up, and a real alternative if there is one. Then ask him one direct question about it. Short enough to read on his phone.'
        : '';
      const sendQ = about
        ? `[He is talking about one of your suggested changes, still waiting on his answer in Train: card ${about.id}, "${about.headline}"${about.routine ? ` (${about.routine.name})` : ''}${about.why ? ` — your reason: "${about.why}"` : ''}. Answer him about it.${opener} If you would now change it, PROPOSE the revised change and end with WITHDRAW {"ids":["${about.id}"]} to take this card back yourself; never ask him to turn it down.]\n\n${q}`
        : q;
      this.flushAttachments(conn).then((attachmentId) => api.askCoach(conn, sendQ, this.state.coachSessionId || null, liveSession, attachmentId)).then(({ jobId }) => {
        this.startPoll('coach', () => api.claudeCodeJob(conn, jobId), {
          // past this a careful answer is SLOW, not failed (jobPoller.js)
          timeoutMs: 3 * 60_000,
          intervalMs: 700,
          onSlow: () => {
            // say it in Coach's own bubble, which the real words replace the
            // moment they start streaming — never a red SYSTEM line for a job
            // that is simply thinking hard
            if (!this.state.coachChat.some((m) => m.streaming)) {
              this.applyStreamPartial('coachChat', 'coach', 'Still working on this. A detailed answer can take a few minutes; it will land right here, and the island will tell you if you are elsewhere.');
            }
          },
          onLost: (msg) => {
            // the server forgot the job (a restart): say so, and hand him his
            // question back so asking again is one tap
            this.setState((s) => ({
              coachBusy: false,
              coachInput: s.coachInput || q,
              coachChat: [...s.coachChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: `${msg} Your question is back in the box: tap Ask.` }],
            }));
            this.announceAway({ here: this.state.screen === 'workouts' && this.state.trainTab === 'coach', title: 'Coach lost that answer', text: 'Your Mac restarted mid-answer. Your question is back in the box.', tone: 'warn', go: () => this.navigate('workouts', { trainTab: 'coach' }) });
          },
          onProgress: (job) => {
            if (!job.partial) return;
            // a half-arrived document shows as "writing", never its body, and
            // no VIS line (a panel, a mark, a stance) is ever words: the one
            // glass parser takes them out here too (4 Oct 2026; the Coach log
            // showed them raw until the finished answer replaced it)
            const shown = stripDirective(parseVisualStream(streamShown(job.partial)).text);
            if (shown) this.applyStreamPartial('coachChat', 'coach', shown);
          },
          onReady: (job) => {
            rememberArtifacts(job.result.artifacts);
            if (job.result.sessionId) {
              localStorage.setItem('novaos.coachSession', job.result.sessionId);
              this.setState({ coachSessionId: job.result.sessionId });
            }
            // keep the panel: a Coach answer with a figure on screen is the
            // whole point — dropping it here is how the sweep stayed incomplete
            // The proposal rides the MESSAGE, so he can accept it right here.
            // It used to land as a pending record and a toast telling him to
            // go to the Inbox — which is why asking Coach to change something
            // read as "Coach can't edit my program". It always could; there
            // was simply no way to say yes without leaving the conversation.
            this.finalizeStream('coachChat', {
              who: 'coach', text: job.result.text,
              panel: job.result.panel || undefined,
              // an INSTRUCTED change arrives already applied (status 'done'); a suggestion is open for his tap
              proposal: job.result.proposal ? { ...job.result.proposal, status: job.result.proposal.status || 'open' } : undefined,
              // every change Coach proposed, each its own card (coach.js parseCoachProposals)
              proposals: job.result.proposals?.length > 1 ? job.result.proposals.map((p) => ({ ...p, status: p.status || 'open' })) : undefined,
              // who answered, said in the meta line under the reply: this Mac, or
              // Claude after this Mac could not (src/conversationSync.js
              // answeredBy; an ordinary Claude answer carries none)
              ...answeredBy(job.result),
            }, { coachBusy: false });
            // new cards, or Coach taking one back: the deck redraws either way
            if (job.result.proposal || job.result.withdrawn?.length) this.refreshInbox();
            // the program changed under him (an instructed change applied) — redraw it
            if ((job.result.proposals || [job.result.proposal]).some((p) => p?.status === 'done')) this.refreshLiveData();
            this.announceAway({
              here: this.state.screen === 'workouts' && this.state.trainTab === 'coach',
              title: job.result.proposal ? 'Coach answered, with a change to look at' : 'Coach answered',
              text: job.result.text, go: () => this.navigate('workouts', { trainTab: 'coach' }),
            });
          },
          // NO ANSWER MEANS HIS QUESTION COMES BACK. At Claude's usage limit
          // (25 Sep, 10:12) his question vanished and he retyped it at 11:01;
          // any failed turn now leaves it in the box, one tap from asking again.
          onError: (msg) => this.setState((s) => ({
            coachBusy: false,
            coachInput: s.coachInput || q,
            coachChat: [...s.coachChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: `${/^Claude's usage limit/.test(msg) ? msg : `Error: ${String(msg).replace(/[.\s]*$/, '.')}`} Your question is back in the box.` }],
          })),
        });
      }).catch((e) => {
        this.setState((s) => ({ coachBusy: false, coachInput: s.coachInput || q, coachChat: [...s.coachChat, { at: Date.now(), who: 'system', text: `Error: ${String(e.message).replace(/[.\s]*$/, '.')} Your question is back in the box.` }] }));
      });
      return;
    }
    this.setState(s => ({ coachChat: [...s.coachChat, { at: Date.now(), who: 'you', text: q }], coachInput: '' }));
    const r = coachReply(q);
    setTimeout(() => this.typeIn('coachChat', 'coach', r.text, () => {
      if (!r.mod) return;
      let plan = (this.state.plan || this.basePlan).slice();
      if (r.mod === 'trim') plan = plan.filter(x => x.name !== 'Cable fly');
      if (r.mod === 'hard') plan = plan.map(x => x.name.includes('bench') || x.name.includes('Bench') ? Object.assign({}, x, { scheme: '5 × 6 · 82.5 kg' }) : x);
      if (r.mod === 'swap') plan = plan.map(x => x.name === 'Seated shoulder press' ? { name: 'Landmine press', scheme: '3 × 8 · 40 kg', pr: false } : x);
      this.setState({ plan, planNote: r.note });
      // demo never claims a vault write happened — that's the honesty rule
      this.toastMsg('Coach updated the demo plan (demo mode — nothing written)');
    }), 520);
  }
  buildQuickSession() {
    const conn = getConnection();
    if (!conn || this.state.quickBusy) return;
    this.setState({ quickBusy: true, quickPlan: null });
    api.quickSession(conn, Number(this.state.quickMinutes), this.state.quickNote.trim()).then(({ jobId }) => {
      // kept on the phone until it lands (1 Nov 2026): iOS closing the app
      // mid-build no longer loses the session; boot picks it up again
      try { localStorage.setItem('novaos.quickJob', JSON.stringify({ jobId, startedAt: Date.now() })); } catch { /* best-effort */ }
      this.attachQuickPoll(conn, jobId);
    }).catch((e) => {
      this.setState({ quickBusy: false });
      this.toastMsg('Quick session failed: ' + e.message);
    });
  }
  attachQuickPoll(conn, jobId) {
    const clearJob = () => { try { localStorage.removeItem('novaos.quickJob'); } catch { /* best-effort */ } };
    this.startPoll('quick', () => api.claudeCodeJob(conn, jobId), {
      timeoutMs: 3 * 60_000,
      onReady: (job) => {
        clearJob();
        api.quickSessionPrepare(conn, job.result.plan).then(({ session }) => {
          this.setState({ quickBusy: false, quickPlan: session });
          this.announceAway({ here: this.state.screen === 'workouts', title: 'Your quick session is ready', text: session.name || '', go: () => this.navigate('workouts') });
        }).catch((e) => {
          this.setState({ quickBusy: false });
          this.toastMsg('Plan came back unusable: ' + e.message);
        });
      },
      onError: (msg) => {
        clearJob();
        this.setState({ quickBusy: false });
        this.toastMsg('Coach could not build the session: ' + msg);
      },
    });
  }
  startQuickPlanSession() {
    const plan = this.state.quickPlan;
    if (!plan) return;
    // a quick session is never "the same" as what is open, so only the keep rule applies
    if (this.guardSessionStart({ routineId: 'impromptu:new' })) return;
    this.setState({
      workoutsView: 'session',
      editingSessionId: null,
      // the WHY rides the session into the record — the debrief quotes it (server persists ≤300 chars)
      workoutSession: { routineId: 'impromptu', startedAt: Date.now(), routineName: plan.name, exercises: plan.exercises, ...(plan.rationale ? { rationale: plan.rationale } : {}) },
      quickPlan: null, quickNote: '',
      sessionCancelConfirm: false,
    });
  }
  newCoachChat() {
    localStorage.removeItem('novaos.coachSession');
    this.setState({ coachSessionId: null, coachChat: [] });
  }
  // ---------- the Leader ----------
  refreshLeader() {
    const conn = getConnection();
    if (!conn) return;
    api.leader(conn).then((r) => this.setState({ liveLeader: r })).catch(() => {});
  }
  // THE LEADER'S GROWTH RECORD (mockup 124): read beside the sync so Home's
  // box shows the focus and today's line; the Leader screen reads its own
  // and hands each answer back here. An older server has no such route: the
  // cached copy stands and nothing is said.
  refreshLeaderGrowth() {
    const conn = getConnection();
    if (!conn || this.leaderGrowthInFlight) return;
    this.leaderGrowthInFlight = api.leaderGrowth(conn)
      .then((r) => this.setState({ liveLeaderGrowth: r }))
      .catch(() => {})
      .finally(() => { this.leaderGrowthInFlight = null; });
  }
  // ---------- the Leader page, Blend 1 (design/mockups/82-redesign-leader-r2.html) ----------
  // SET IT DOWN — the round-up's tick, or from the drawn picture. The same
  // resolved path the chat's REFLECT directive uses, so it files the same
  // undoable leader-reflect receipt; its id comes back so Undo sits where it
  // happened. DEMO: nothing is sent; the change is acted out on the demo
  // record in memory only, so the page can be looked at without a server.
  // demo is derived from the connection status (valsX ctx.demoMode); there is
  // no state.demoMode, so the Leader's writes ask this instead
  leaderDemo() { return this.state.connectionStatus === 'demo'; }
  async leaderSetDown(text) {
    if (!text) return null;
    const stamp = new Date().toISOString();
    if (this.leaderDemo()) {
      this.setState((s) => {
        const L = s.liveLeader; if (!L?.picture) return null;
        const hit = L.picture.open.find((o) => o.text === text); if (!hit) return null;
        const rc = { key: `demo-${Date.now()}`, receiptId: null, demo: true, kind: 'down', at: Date.now(), resolved: [text], working: [] };
        return {
          liveLeader: { ...L, picture: { ...L.picture, open: L.picture.open.filter((o) => o.text !== text), resolved: [{ text, at: hit.at, resolvedAt: stamp }, ...L.picture.resolved], resolvedCount: (L.picture.resolvedCount || 0) + 1, lastToldAt: stamp, lastToldDays: 0 } },
          leaderReceipts: [rc, ...s.leaderReceipts],
        };
      });
      return true;
    }
    const conn = getConnection();
    if (!conn) return null;
    try {
      const r = await api.leaderReflect(conn, { resolved: [text] });
      haptic('commit');
      if (r.receiptId) this.setState((s) => ({ leaderReceipts: [{ key: r.receiptId, receiptId: r.receiptId, kind: 'down', at: Date.now(), resolved: r.added?.resolved || [text], working: [] }, ...s.leaderReceipts] }));
      this.refreshLeader();
      return r;
    } catch (e) {
      this.toastFail(`Could not set that down: ${e.message}`);
      this.refreshLeader();
      return null;
    }
  }
  // STILL OPEN — the round-up's cross: he looked, and it is not done. Stamps
  // checkedAt on the same rails (an Inbox receipt with its own undo).
  async leaderStillOpen(text) {
    if (!text) return null;
    const stamp = new Date().toISOString();
    if (this.leaderDemo()) {
      this.setState((s) => {
        const L = s.liveLeader; if (!L?.picture) return null;
        return { liveLeader: { ...L, picture: { ...L.picture, open: L.picture.open.map((o) => (o.text === text ? { ...o, checkedAt: stamp } : o)), lastToldAt: stamp, lastToldDays: 0 } } };
      });
      return true;
    }
    const conn = getConnection();
    if (!conn) return null;
    try {
      const r = await api.leaderReflect(conn, { checked: [text] });
      this.refreshLeader();
      return r;
    } catch (e) {
      this.toastFail(`Could not mark that: ${e.message}`);
      return null;
    }
  }
  // UNDO, WHERE IT HAPPENED: the receipt's own inbox undo (the exact reversal)
  async leaderUndo(rc) {
    if (!rc) return;
    if (rc.demo) {
      this.setState((s) => {
        const L = s.liveLeader;
        const back = (L?.picture?.resolved || []).filter((x) => rc.resolved.includes(x.text));
        return {
          leaderReceipts: s.leaderReceipts.filter((x) => x.key !== rc.key),
          liveLeader: L?.picture ? { ...L, picture: { ...L.picture, open: [...L.picture.open, ...back.map((x) => ({ text: x.text, at: x.at, checkedAt: null }))], resolved: L.picture.resolved.filter((x) => !rc.resolved.includes(x.text)), resolvedCount: Math.max(0, (L.picture.resolvedCount || 0) - back.length) } } : L,
        };
      });
      return;
    }
    const conn = getConnection();
    if (!conn || !rc.receiptId) return;
    try {
      await api.inboxUndo(conn, rc.receiptId);
      haptic('tick');
      this.setState((s) => ({ leaderReceipts: s.leaderReceipts.filter((x) => x.key !== rc.key) }));
    } catch (e) {
      this.toastFail(`Could not undo that: ${e.message}`);
    }
    this.refreshLeader();
  }
  // THE SEEN MARK — once per reply, never in demo, never a model
  leaderSeen(id) {
    if (!id || this.leaderDemo()) return;
    const conn = getConnection();
    if (!conn) return;
    this.leaderSeenSent = this.leaderSeenSent || new Set();
    if (this.leaderSeenSent.has(id)) return;
    this.leaderSeenSent.add(id);
    api.leaderSeen(conn, id).catch(() => { this.leaderSeenSent.delete(id); });
  }
  // HIS ANSWER, FROM THE PAGE'S ONE COMPOSER (the same send as Home's box)
  leaderAnswer(text) {
    const t = String(text || '').trim();
    if (!t) return;
    if (this.leaderDemo()) { this.toastMsg('Demo data: your answer is recorded once Nova is connected to your Mac'); return; }
    this.setState({ situationAnswer: t }, () => this.submitSituationAnswer());
  }
  // "Mark handled" from a WORKING AGAINST chip — the same resolved path the
  // chat's REFLECT directive uses, so it files the same undoable receipt.
  async leaderResolve(text) {
    const conn = getConnection();
    if (!conn || !text || this.state.leaderResolving) return;
    this.setState({ leaderResolving: text });
    try {
      await api.leaderReflect(conn, { resolved: [text] });
      this.toastMsg('Marked handled — undo is in the Inbox history');
      this.refreshLeader();
    } catch (e) {
      this.toastMsg(`Couldn't mark that handled: ${e.message}`);
    } finally {
      this.setState({ leaderResolving: null });
    }
  }
  doLeaderChat(preset, quote = null) {
    const q = (typeof preset === 'string' && preset.trim()) || this.state.leaderInput.trim();
    if (!q || this.state.leaderBusy) return;
    const conn = getConnection();
    if (!conn) { this.toastMsg(this.leaderDemo() ? 'Demo data: the Leader answers once Nova is connected to your Mac' : 'Connect a backend in Settings first'); return; }
    this.setState((s) => ({ leaderChat: [...s.leaderChat, { at: Date.now(), who: 'you', text: q, ...(quote ? { quote } : {}) }], leaderInput: '', leaderBusy: true, leaderConsult: null }));
    // a trailing REFLECT line is a typed directive for the server, not prose
    const stripDirective = (t) => t.replace(/(^|\n)\s*(REFLECT|CONSULT)\s*(\{[\s\S]*)?$/, '');
    api.askLeader(conn, q, this.state.leaderSessionId || null, quote).then(({ jobId }) => {
      this.startPoll('leader', () => api.claudeCodeJob(conn, jobId), {
        timeoutMs: 3 * 60_000,
        intervalMs: 700,
        onSlow: () => {
          if (!this.state.leaderChat.some((m) => m.streaming)) this.applyStreamPartial('leaderChat', 'leader', 'Still working on this. It will land right here, and the island will tell you if you are elsewhere.');
        },
        onProgress: (job) => {
          // whom the Leader is asking, as the job records it (the seats on the page)
          if (job.consult) this.setState({ leaderConsult: job.consult });
          if (!job.partial) return;
          // a half-arrived document shows as "writing", never its body, and
          // a VIS line never shows at all (the one glass parser, as above)
          const shown = stripDirective(parseVisualStream(streamShown(job.partial)).text);
          if (shown) this.applyStreamPartial('leaderChat', 'leader', shown);
        },
        onReady: (job) => {
          rememberArtifacts(job.result.artifacts);
          if (job.result.sessionId) {
            localStorage.setItem('novaos.leaderSession', job.result.sessionId);
            this.setState({ leaderSessionId: job.result.sessionId });
          }
          this.finalizeStream('leaderChat', { who: 'leader', text: job.result.text }, { leaderBusy: false });
          // authorship on every reply: whom it asked rides on the line, and
          // the kept copy (server thread) is re-read so a reload shows it
          this.setState((s) => {
            const chat = [...s.leaderChat];
            const i = chat.map((m) => m.who).lastIndexOf('leader');
            if (i > -1) chat[i] = { ...chat[i], consult: trimConsult(job.result.consult), threadId: job.result.threadId || null };
            return { leaderChat: chat, leaderConsult: null };
          });
          // landing in front of him on the Leader is reading it
          if (this.state.screen === 'leader' && job.result.threadId) this.leaderSeen(job.result.threadId);
          this.refreshLeader();
          this.announceAway({ here: this.state.screen === 'leader', title: 'Leader answered', text: job.result.text, go: () => this.navigate('leader') });
          // a reflection landed — the profile the daily idea steers by changed
          if (job.result.reflected) this.refreshLeader();
        },
        onError: (msg) => this.setState((s) => ({ leaderBusy: false, leaderConsult: null, leaderChat: [...s.leaderChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: 'Error: ' + msg }] })),
      });
    }).catch((e) => {
      this.setState((s) => ({ leaderBusy: false, leaderChat: [...s.leaderChat, { at: Date.now(), who: 'system', text: 'Error: ' + e.message }] }));
    });
  }
  newLeaderChat() {
    localStorage.removeItem('novaos.leaderSession');
    // the boundary the kept thread is read from (this device's)
    try { localStorage.setItem('novaos.leaderSince', new Date().toISOString()); } catch { /* per-device convenience */ }
    this.setState({ leaderSessionId: null, leaderChat: [] });
  }
  // ---------- Practice (design/PRACTICE-PLAN.md) ----------
  // The server's receipt, and the one poll it needs: while a page is being
  // prepared the shelf and Home read again every 8s. The poll stops itself
  // the moment nothing is preparing — a job that stopped with an error is
  // not preparing, so it cannot keep the poll alive forever.
  setPracticeLive(r) {
    if (!r || typeof r !== 'object') return;
    const prev = this.state.livePractice;
    const before = (prev?.preparing || []).filter(stillPreparing);
    const now = (r.preparing || []).filter(stillPreparing);
    this.setState({ livePractice: r });
    const gone = before.filter((b) => !now.some((n) => n.id === b.id));
    const failed = gone.filter((g) => (r.preparing || []).some((p) => p.id === g.id && p.status === 'error'));
    if (gone.length > failed.length) {
      // a page landed: say so once, and a tap opens it on the shelf
      const known = new Set((prev?.skills || []).map((s) => s.slug));
      const fresh = (r.skills || []).find((s) => !known.has(s.slug));
      const go = () => this.openPracticeRoom(fresh?.slug || null);
      notify({ tone: 'done', title: 'Practice page ready', message: fresh?.title || 'Your practice page is on the shelf', duration: 7000, onPress: go, actions: [{ label: 'Open', run: go }] });
    }
    clearTimeout(this.practicePollT);
    if (now.length) this.practicePollT = setTimeout(() => this.refreshPractice(), 8000);
  }
  refreshPractice() {
    const conn = getConnection();
    if (!conn) return;
    api.practice(conn).then((r) => this.setPracticeLive(r)).catch(() => { /* the next sync reads it again; the cached shelf stands */ });
  }
  openPracticeRoom(slug) {
    if (this.state.screen !== 'practice') this.navigate('practice');
    if (slug) this.setState({ practiceOpen: slug });
  }
  // tap a skill on the shelf: it opens below the rail; tap again, it closes
  openPracticeSkill(slug) {
    if (this.state.screen !== 'practice') this.navigate('practice');
    this.setState((st) => ({ practiceOpen: st.practiceOpen === slug ? null : slug }));
  }
  // the page is his to read and edit — Notes, with it selected
  openPracticePage(relPath) {
    if (!relPath) return;
    this.selectNote(relPath.replace(/\.md$/, ''));
    this.navigate('notes');
  }
  // What a reload needs to resume the scene: written at the end of each turn
  // (never mid-stream), cleared when the debrief lands or he leaves.
  savePracticeScene() {
    const sc = this.state.practiceScene;
    if (!sc?.sessionId) return;
    try {
      const script = this.state.practiceScript.filter((l) => !l.streaming).slice(-80).map(({ who, text, at }) => ({ who, text, at }));
      localStorage.setItem(PRACTICE_SCENE_KEY, JSON.stringify({ ...sc, script, lit: this.state.practiceLit }));
    } catch { /* storage full or blocked — the scene just won't survive a reload */ }
  }
  practiceSay(text, extra = {}) {
    this.setState((st) => ({ practiceScript: [...st.practiceScript.filter((l) => !l.streaming), { who: 'system', text, at: Date.now() }], ...extra }));
  }
  startRehearsal(slug, scenario) {
    if (!slug) return;
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    if (this.state.practiceScene && this.state.practiceBusy) { this.toastMsg('A line is still on its way. Let it land, then start the next scene.'); return; }
    this.stopPoll('practice');
    try { localStorage.removeItem(PRACTICE_SCENE_KEY); } catch { /* nothing to clear */ }
    const skill = (this.state.livePractice?.skills || []).find((s) => s.slug === slug);
    const sc = scenario ? (skill?.scenarios || []).find((x) => x.name === scenario) : null;
    if (this.state.screen !== 'practice') this.navigate('practice');
    this.setState({
      practiceOpen: slug,
      practiceScene: { slug, scenario: scenario || null, sessionId: null, setting: sc?.setting || '', other: sc?.other || '', moves: [] },
      practiceScript: [], practiceLit: {}, practiceDebrief: null, practiceBusy: true, practiceEnding: false, practiceInput: '',
    });
    api.practiceRehearse(conn, scenario ? { slug, scenario } : { slug }).then(({ jobId, sessionId, scene }) => {
      if (this.state.practiceScene?.slug !== slug) return; // he left before the stage was set
      this.setState((st) => ({ practiceScene: { ...st.practiceScene, ...(scene || {}), slug, sessionId: sessionId || st.practiceScene?.sessionId || null } }), () => this.savePracticeScene());
      this.pollPracticeTurn(conn, jobId, false);
    }).catch((e) => this.practiceSay(`The scene could not start: ${e.message}`, { practiceBusy: false }));
  }
  // One turn's job, polled exactly like the Leader's: the partial streams
  // into the script with the NOTE/DEBRIEF directive stripped, the result
  // lands whole. A slow or lost answer is said as what it is — the turn may
  // still be landing — never as a failure it might not be.
  pollPracticeTurn(conn, jobId, ending) {
    const who = ending ? 'nova' : 'partner';
    this.startPoll('practice', () => api.claudeCodeJob(conn, jobId), {
      timeoutMs: 3 * 60_000,
      intervalMs: 700,
      onProgress: (job) => {
        if (!job.partial) return;
        const shown = stripPracticeDirective(job.partial);
        if (shown) this.applyStreamPartial('practiceScript', who, shown);
      },
      onReady: (job) => (ending ? this.landPracticeDebrief(job.result || {}) : this.landPracticeTurn(job.result || {})),
      onError: (msg, info) => {
        const text = info?.lost
          ? 'Your Mac restarted while that turn was running, so it was lost. Say it again.'
          : /lost contact|very long time/i.test(msg || '')
            ? 'That turn may still be landing. The Mac did not answer in time; give it a moment and say it again only if nothing arrives.'
            : `Nova could not play that turn: ${msg}`;
        this.practiceSay(text, { practiceBusy: false, practiceEnding: false });
      },
    });
  }
  landPracticeTurn(r) {
    const text = stripPracticeDirective(r.text || '');
    const hits = (r.notes?.moves || []).filter((m) => m && m.hit && m.name);
    this.setState((st) => {
      const script = [...st.practiceScript];
      const idx = script.map((l) => !!l.streaming).lastIndexOf(true);
      const line = { who: 'partner', text, at: Date.now() };
      if (idx === -1) { if (text) script.push(line); } else if (text) script[idx] = line; else script.splice(idx, 1);
      // a lamp lit earlier stays lit, with the words that first lit it
      const lit = { ...st.practiceLit };
      for (const h of hits) if (!lit[h.name]) lit[h.name] = String(h.quote || '').trim();
      return {
        practiceScript: script, practiceLit: lit, practiceBusy: false,
        practiceScene: r.sessionId && st.practiceScene ? { ...st.practiceScene, sessionId: r.sessionId } : st.practiceScene,
      };
    }, () => this.savePracticeScene());
    if (text && this.state.voiceSpeak) this.speakTtsSentence(text);
    if (text) this.announceAway({ here: this.state.screen === 'practice', title: 'Your scene partner answered', text, go: () => this.navigate('practice') });
    if (r.sceneOver || r.notes?.sceneOver) {
      this.practiceSay('The scene has run its course.');
      this.endRehearsal(true);
    }
  }
  practiceTurn(text) {
    const t = String(text || '').trim();
    const sc = this.state.practiceScene;
    if (!t || !sc?.sessionId || this.state.practiceBusy || this.state.practiceEnding || this.state.practiceDebrief) return;
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState((st) => ({ practiceScript: [...st.practiceScript, { who: 'you', text: t, at: Date.now() }], practiceInput: '', practiceBusy: true }), () => this.savePracticeScene());
    api.practiceRehearse(conn, { slug: sc.slug, scenario: sc.scenario, sessionId: sc.sessionId, text: t }).then(({ jobId, sessionId }) => {
      if (sessionId && sessionId !== sc.sessionId) this.setState((st) => ({ practiceScene: st.practiceScene ? { ...st.practiceScene, sessionId } : st.practiceScene }));
      this.pollPracticeTurn(conn, jobId, false);
    }).catch((e) => this.practiceSay(/abort|time/i.test(e.message || '')
      ? 'That line may still be landing — the Mac was slow to take it. Wait a moment before saying it again.'
      : `That line did not reach Nova: ${e.message}. Say it again.`, { practiceBusy: false }));
  }
  // "pause" is his turn: the partner steps out for one exchange, then back in
  pauseRehearsal() { this.practiceTurn('pause'); }
  endRehearsal(auto = false) {
    const sc = this.state.practiceScene;
    if (!sc?.sessionId || this.state.practiceEnding || this.state.practiceDebrief) return;
    if (this.state.practiceBusy && !auto) { this.toastMsg('Let their line land first, then end the scene.'); return; }
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState((st) => ({ practiceBusy: true, practiceEnding: true, practiceScript: [...st.practiceScript, { who: 'system', text: 'Scene. Nova is writing the debrief.', at: Date.now() }] }));
    api.practiceRehearse(conn, { slug: sc.slug, scenario: sc.scenario, sessionId: sc.sessionId, end: true }).then(({ jobId }) => {
      this.pollPracticeTurn(conn, jobId, true);
    }).catch((e) => this.practiceSay(`The debrief could not start: ${e.message}`, { practiceBusy: false, practiceEnding: false }));
  }
  landPracticeDebrief(r) {
    const text = stripPracticeDirective(r.text || '');
    const d = r.debrief && typeof r.debrief === 'object' ? r.debrief : null;
    const recordId = r.record?.id || null;
    if (!d) {
      // NOTHING WAS FILED (the server could not read its own DEBRIEF line, and
      // says so in the text). The scene stays open so "End scene" can ask
      // again — clearing it here would throw away the only way to retry.
      this.setState((st) => {
        const script = [...st.practiceScript];
        const idx = script.map((l) => !!l.streaming).lastIndexOf(true);
        const line = { who: 'nova', text: text || 'The debrief did not come back as a receipt, so nothing was filed. End the scene again to retry.', at: Date.now() };
        if (idx === -1) script.push(line); else script[idx] = line;
        return { practiceScript: script, practiceBusy: false, practiceEnding: false };
      }, () => this.savePracticeScene());
      if (text && this.state.voiceSpeak) this.speakTtsSentence(text);
      return;
    }
    this.setState((st) => {
      const script = [...st.practiceScript];
      const idx = script.map((l) => !!l.streaming).lastIndexOf(true);
      const line = { who: 'nova', text, at: Date.now() };
      if (idx === -1) { if (text) script.push(line); } else if (text) script[idx] = line; else script.splice(idx, 1);
      const lit = { ...st.practiceLit };
      for (const l of d?.landed || []) if (l?.move && !lit[l.move]) lit[l.move] = String(l.quote || '').trim();
      return {
        practiceScript: script, practiceLit: lit, practiceBusy: false, practiceEnding: false,
        practiceDebrief: {
          parsed: !!d,
          landed: Array.isArray(d?.landed) ? d.landed : [],
          missed: Array.isArray(d?.missed) ? d.missed.filter((m) => m && m.move) : [],
          best: d?.best ? String(d.best) : '',
          work: d?.work ? String(d.work) : '',
          next: d?.next ? String(d.next) : null,
          notes: Array.isArray(d?.notes) ? d.notes.map(String) : [],
          recordId,
          documentId: r?.document?.id || null,
        },
      };
    });
    try { localStorage.removeItem(PRACTICE_SCENE_KEY); } catch { /* nothing to clear */ }
    if (text && this.state.voiceSpeak) this.speakTtsSentence(text);
    if (text) this.announceAway({ here: this.state.screen === 'practice', title: 'Your debrief is ready', text, go: () => this.navigate('practice') });
    if (recordId) {
      notify({ id: `practice:${recordId}`, tone: 'done', title: 'Filed', message: 'The rehearsal is on the practice page', duration: 8000,
        action: { label: 'Undo', run: () => this.undoPracticeRecord(recordId) } });
    }
    this.refreshPractice();
  }
  undoPracticeRecord(id) {
    const conn = getConnection();
    if (!conn || !id) return;
    api.inboxUndo(conn, id).then(() => {
      this.toastMsg('Undone — the rehearsal is off the page');
      this.setState((st) => (st.practiceDebrief?.recordId === id ? { practiceDebrief: { ...st.practiceDebrief, recordId: null } } : null));
      this.refreshPractice();
      this.refreshInbox?.();
    }).catch((e) => this.toastMsg(`Couldn't undo that: ${e.message}`));
  }
  leaveRehearsal() {
    this.stopPoll('practice');
    try { localStorage.removeItem(PRACTICE_SCENE_KEY); } catch { /* nothing to clear */ }
    this.setState({ practiceScene: null, practiceScript: [], practiceLit: {}, practiceDebrief: null, practiceBusy: false, practiceEnding: false, practiceInput: '' });
    this.refreshPractice();
  }
  practicePrepare(text) {
    const t = String(typeof text === 'string' ? text : this.state.practiceAddDraft || '').trim();
    if (!t || this.state.practiceAdding) return;
    const conn = getConnection();
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    this.setState({ practiceAdding: true });
    api.practicePrepare(conn, { text: t }).then(({ record } = {}) => {
      const id = record?.id || `local-${Date.now()}`;
      this.setState((st) => ({
        practiceAdding: false, practiceAddDraft: '',
        livePractice: { skills: [], today: null, ...(st.livePractice || {}), preparing: [...(st.livePractice?.preparing || []).filter((p) => p.id !== id), { id, text: t, status: record?.status || 'classifying' }] },
      }));
      this.toastMsg(`Preparing “${shortenPractice(t, 40)}” — the page lands on the shelf, with the web too if your sources need it.`);
      clearTimeout(this.practicePollT);
      this.practicePollT = setTimeout(() => this.refreshPractice(), 4000);
    }).catch((e) => { this.setState({ practiceAdding: false }); this.toastMsg(`Couldn't start that: ${e.message}`); });
  }
  setPracticeStatus(slug, status) {
    const conn = getConnection();
    if (!conn || !slug) return;
    api.practiceStatus(conn, slug, status).then(() => {
      this.toastMsg(status === 'paused' ? 'Paused — Home stops offering it. Undo is in the Inbox.' : 'Back on — it is rehearsable again.');
      this.refreshPractice();
    }).catch((e) => this.toastMsg(`Couldn't change that: ${e.message}`));
  }
  saveFitnessGoals() {
    const conn = getConnection();
    const d = this.state.goalsDraft;
    if (!conn || !d.goal.trim()) { this.toastMsg('A goal is required — one sentence is enough'); return; }
    api.setWorkoutGoals(conn, { goal: d.goal, focus: d.focus, daysPerWeek: d.daysPerWeek ? Number(d.daysPerWeek) : null, equipment: d.equipment, limitations: d.limitations, notes: d.notes, stepsTarget: d.stepsTarget || null, proteinTarget: d.proteinTarget || null, kcalTarget: d.kcalTarget || null })
      .then(({ goals, board }) => {
        this.setState({ liveWorkoutGoals: goals, liveGoalBoard: board || null, goalsEditing: false });
        this.toastMsg('Goals saved to the vault — the Coach reads these now');
      })
      .catch((e) => this.toastMsg('Could not save goals: ' + e.message));
  }
  doCode() {
    const conn = getConnection();
    const q = this.state.codeInput.trim();
    if (!q) return;
    if (!conn) { this.toastMsg('Connect a backend in Settings first'); return; }
    // the model this message went with, for the Builder's authored line
    const model = this.state.codeModel;
    const sentAt = Date.now();
    this.setState(s => ({ codeChat: [...s.codeChat, { at: sentAt, who: 'you', text: q }], codeInput: '', codeBusy: true, codeBusyAt: sentAt }));
    api.startClaudeCodeMessage(conn, q, this.state.codeSessionId, this.state.codeModel, this.state.codeWorkspace).then(({ jobId }) => {
      rememberCodeRun('code', { jobId, sentAt, model });
      this.pollCodeRun(jobId, { sentAt, model });
    }).catch((e) => {
      this.setState(s => ({ codeBusy: false, codeChat: [...s.codeChat, { at: Date.now(), who: 'system', text: 'Error: ' + e.message }] }));
    });
  }
  // ONE POLL FOR A BUILDER TURN, whether it was sent a second ago or before
  // iOS closed the app (resumeCodeRuns, at boot). 12 Oct: the job id lived
  // only in this poll, so a relaunch kept the chat's "working" line and lost
  // the one thing that could finish it. The answer had landed at 22:4x.
  pollCodeRun(jobId, { sentAt, model }) {
    const conn = getConnection();
    if (!conn) return;
    this.startPoll('code', () => api.claudeCodeJob(conn, jobId), {
      // a checked run is the turn, Nova's checks, fixes and the Breaker:
      // minutes, sometimes many (13 Oct)
      timeoutMs: 45 * 60_000,
      intervalMs: 700,
      onProgress: (job) => {
        if (job.partial) this.applyStreamPartial('codeChat', 'claude', job.partial);
        if ((job.stage || null) !== (this.state.codeStage || null)) this.setState({ codeStage: job.stage || null });
      },
      onReady: (job) => {
        forgetCodeRun('code');
        this.setState({ codeStage: null });
        const r = job.result;
        this.finalizeStream('codeChat', { at: Date.now(), who: 'claude', text: r.text, model, startedAt: r.startedAt || sentAt, endedAt: r.endedAt || Date.now(), files: Array.isArray(r.files) ? r.files.length : undefined }, { codeBusy: false, codeSessionId: r.sessionId || this.state.codeSessionId });
        this.announceAway({ here: this.state.screen === 'code', title: 'Claude Code finished', text: job.result.text, go: () => this.navigate('code') });
        this.refreshCodeChanges(); // the diff is the point — surface it the moment the turn lands
      },
      onLost: () => {
        forgetCodeRun('code');
        this.setState(s => ({ codeBusy: false, codeChat: [...s.codeChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: CODE_RUN_LOST }] }));
        this.refreshCodeChanges();
      },
      onError: (msg) => {
        forgetCodeRun('code');
        this.setState(s => ({ codeBusy: false, codeChat: [...s.codeChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: 'Error: ' + msg }] }));
        this.announceAway({ here: this.state.screen === 'code', title: 'Claude Code stopped with an error', text: msg, tone: 'warn', go: () => this.navigate('code') });
      },
    });
  }
  pollSparRun(jobId, { sentAt }) {
    const conn = getConnection();
    if (!conn) return;
    this.startPoll('spar', () => api.claudeCodeJob(conn, jobId), {
      timeoutMs: 10 * 60_000,
      onReady: (job) => {
        forgetCodeRun('spar');
        this.setState((s) => ({ sparBusy: false, codeChat: [...s.codeChat, { at: Date.now(), who: 'breaker', text: job.result.text, startedAt: job.result.startedAt || sentAt, endedAt: job.result.endedAt || Date.now() }] }));
        this.announceAway({ here: this.state.screen === 'code', title: 'The Breaker finished its pass', text: job.result.text, go: () => this.navigate('code') });
      },
      onLost: () => {
        forgetCodeRun('spar');
        this.setState((s) => ({ sparBusy: false, codeChat: [...s.codeChat, { at: Date.now(), who: 'system', text: 'Nova lost track of the Breaker\'s pass (the server restarted before it finished). Nothing was changed: the Breaker only reads. Run it again if you still want it.' }] }));
      },
      onError: (msg) => { forgetCodeRun('spar'); this.setState((s) => ({ sparBusy: false, codeChat: [...s.codeChat, { at: Date.now(), who: 'system', text: 'Breaker failed: ' + msg }] })); },
    });
  }
  // At boot: pick up any run this phone started and has not heard the end of.
  // A chat restored with a "working" line and NO run to finish it is told so,
  // never left pretending.
  resumeCodeRuns() {
    const runs = pendingCodeRuns();
    if (runs.code) {
      this.setState({ codeBusy: true, codeBusyAt: runs.code.sentAt || Date.now() });
      this.pollCodeRun(runs.code.jobId, runs.code);
    } else if ((this.state.codeChat || []).some((m) => m.streaming)) {
      this.setState((s) => ({ codeBusy: false, codeChat: [...s.codeChat.filter((m) => !m.streaming), { at: Date.now(), who: 'system', text: CODE_RUN_LOST }] }));
    }
    if (runs.spar) {
      this.setState({ sparBusy: true, sparBusyAt: runs.spar.sentAt || Date.now() });
      this.pollSparRun(runs.spar.jobId, runs.spar);
    }
  }
  // THE CODE SCREEN'S WRITES live in src/codeActions.js (round 3): Commit
  // takes only the ticked files, Undo takes back an unpushed commit, Shelve
  // and Restore go by the shelf's sha, and a switch or New session keeps the
  // run in Runs with Undo. These names stay for the voice verbs and older
  // callers.
  refreshCodeChanges() { loadCode(this); }
  commitCodeChanges() { codeCommit(this); }
  shelveCodeChanges() { codeShelve(this); }
  unshelveCodeChanges() { if (this.state.codeShelf?.sha) codeRestore(this, this.state.codeShelf.sha); }
  setCodeWorkspace(workspace) { codeSwitchWorkspace(this, workspace); }
  newClaudeCodeSession() { codeNewSession(this); }
  // DEV ONLY: invented state in memory, so the screen can be looked at and
  // recorded without a Mac (src/dev/codeFixtures.js). A production build
  // never reaches the import.
  setCodeFixture(name) {
    if (!import.meta.env.DEV) return;
    import('./dev/codeFixtures.js').then(({ applyCodeFixture }) => applyCodeFixture(this, name));
  }
  // THE RECIPE CHAT WAS A MOCK. It answered from mockAssistants.js whether
  // or not he was connected — it looked like Nova and replied like a demo.
  // Connected, it is now the real Ask Nova path, with the open recipe named
  // as context so "can I make this higher protein?" resolves to THIS dish.
  // Demo mode keeps the scripted preview, which is what demo mode is for.
  doRecipeAsk(said) {
    // a LocalInput-composed Enter hands the live text straight through —
    // state may be a debounce behind it (see LocalInput.jsx)
    const q = ((typeof said === 'string' && said.trim()) || this.state.recipeInput.trim());
    if (!q) return;
    const id = this.state.openRecipeId;
    const live = (this.state.liveRecipes || []).find((x) => x.id === id);
    const r = live || this.recipes.find((x) => x.id === id);
    if (!r) return;
    this.setState((s) => ({ recipeChat: [...s.recipeChat, { at: Date.now(), who: 'you', text: q }], recipeInput: '' }));
    const conn = getConnection();
    if (!conn || this.state.demoMode) {
      setTimeout(() => this.typeIn('recipeChat', 'nova', recipeReply(q, r)), 480);
      return;
    }
    const macros = r.macros ? ` (per serve: ${[r.macros.kcal && `${r.macros.kcal} kcal`, r.macros.p && `${r.macros.p}g protein`].filter(Boolean).join(', ')})`
      : live ? ' (its macros are NOT SET yet: never quote or estimate them as if they were known)' : '';
    const context = `[He is looking at the recipe "${r.name || r.title}"${macros} in his Fuel screen and is asking about THAT dish. Answer for this recipe specifically; its full page is in his vault.]`;
    api.ask(conn, `${context}\n\n${q}`, this.state.voiceSessionId || null).then((resp) => {
      if (resp.text) { this.typeIn('recipeChat', 'nova', resp.text); return; }
      if (!resp.jobId) { this.typeIn('recipeChat', 'nova', 'I could not reach the vault for that one, sir.'); return; }
      this.startPoll('recipeAsk', () => api.claudeCodeJob(conn, resp.jobId), {
        timeoutMs: 90_000, intervalMs: 700,
        onReady: (job) => this.typeIn('recipeChat', 'nova', job.result?.text || 'Nothing came back for that, sir.'),
        onError: (msg) => this.typeIn('recipeChat', 'nova', `That failed: ${msg}`),
      });
    }).catch((e) => this.typeIn('recipeChat', 'nova', `That failed: ${e.message}`));
  }

  render() {
    const v = this.renderVals();
    return (
      <div style={css("position:relative;min-height:100lvh;color:var(--nv-ink);background:radial-gradient(1200px 800px at 60% -18%, var(--nv-bg2) 0%, var(--nv-bg1) 45%, var(--nv-void) 100%)")}>
        {/* starfield — themes opt in via --nv-stars-op (Observatory keeps its sky) */}
        <div style={css("position:fixed;inset:0;pointer-events:none;opacity:var(--nv-stars-op);background-image:radial-gradient(1.5px 1.5px at 110px 90px, rgba(236,229,218,.32), transparent 100%),radial-gradient(1px 1px at 320px 40px, rgba(236,229,218,.22), transparent 100%),radial-gradient(1.5px 1.5px at 520px 150px, rgba(216,181,115,.28), transparent 100%),radial-gradient(1px 1px at 640px 70px, rgba(236,229,218,.26), transparent 100%),radial-gradient(1px 1px at 790px 210px, rgba(107,229,245,.3), transparent 100%),radial-gradient(1.5px 1.5px at 850px 50px, rgba(236,229,218,.24), transparent 100%),radial-gradient(1px 1px at 420px 260px, rgba(236,229,218,.16), transparent 100%),radial-gradient(1px 1px at 180px 330px, rgba(138,106,209,.28), transparent 100%);background-size:920px 460px")}></div>
        {/* HUD grid — Command/Ember (--nv-grid-op), masked toward the center */}
        <div style={css("position:fixed;inset:0;pointer-events:none;opacity:var(--nv-grid-op);background-image:linear-gradient(var(--nv-gridline) 1px,transparent 1px),linear-gradient(90deg,var(--nv-gridline) 1px,transparent 1px);background-size:52px 52px;-webkit-mask-image:radial-gradient(72% 62% at 50% 40%,#000 30%,transparent 100%);mask-image:radial-gradient(72% 62% at 50% 40%,#000 30%,transparent 100%)")}></div>
        {/* aurora — hue pair per theme, paused in calm mode; never mounted under
            `summary`, whose sky replaces it (it ran there blurred, animated and invisible) */}
        {!v.summary && <div style={css("position:fixed;inset:-14%;pointer-events:none;filter:blur(34px);opacity:var(--nv-aurora-op);background:radial-gradient(640px 400px at 16% 12%, var(--nv-aur1), transparent 62%),radial-gradient(600px 440px at 84% 26%, var(--nv-aur2), transparent 60%);animation:auroraDrift 26s ease-in-out infinite alternate;animation-play-state:var(--nv-anim)")}></div>}
        {/* the summary sky (design/HOME-REDESIGN-PLAN.md §2): the aurora/void
            ambience above is themed for Command's HUD; under `summary` it
            hands off to a per-theme, per-hour sky instead (index.css) */}
        {v.summary && <div className="nv-sky" aria-hidden="true"></div>}

        <div style={css("position:relative;display:flex;height:100dvh;max-width:1560px;margin:0 auto")}>
          {v.showSidebar && <Sidebar v={v} />}
          {/* ONE toggle, ONE position — the same tab on the left edge whether
              the sidebar is open or folded, so his hand goes there without
              thinking. Only the arrow flips. ⌘B does the same thing. */}
          {v.sidebarToggle && (
            <Interactive onClick={v.sidebarToggle.toggle}
              aria-label={v.sidebarToggle.open ? 'Hide the sidebar (⌘B)' : 'Show the sidebar (⌘B)'}
              title={`${v.sidebarToggle.open ? 'Hide' : 'Show'} the sidebar — ⌘B`}
              base={css('position:fixed;left:0;top:50%;transform:translateY(-50%);z-index:74;cursor:pointer;width:18px;height:66px;display:flex;align-items:center;justify-content:center;border:1px solid var(--nv-edge);border-left:none;border-radius:0 9px 9px 0;background:color-mix(in srgb, var(--nv-void) 88%, black);color:color-mix(in srgb, var(--nv-cy) 65%, transparent);font:400 12px var(--nv-font-mono)')}
              hoverStyle="border-color:var(--nv-acc-border);color:var(--nv-cy)">{v.sidebarToggle.open ? '‹' : '›'}</Interactive>
          )}
          {/* the left-edge back swipe — standalone only, see src/edgeBack.js */}
          <EdgeBack />
          <main ref={this.mainRef} style={css("flex:1;overflow-y:auto;overflow-x:hidden;min-width:0;overscroll-behavior-y:contain;touch-action:manipulation")}>
            {/* ONE boundary around the screen switch. The daily five are
                static so they never reach it; the lazy nine hit it only on a
                navigation that beat the idle prefetch. ScreenFallback is a
                calm centred pulse (never a white flash), and it honours calm
                mode / reduced motion like every other animation here. */}
            <OfflineMark m={v.offlineMark} />
            <Suspense fallback={<ScreenFallback />}>
              {v.isMission && <MissionControl v={v} />}
              {v.isInbox && <Inbox v={v} />}
              {v.isVoice && <Voice v={v} />}
              {v.isGalaxy && <Galaxy v={v} />}
              {v.isCode && <ClaudeCode v={v} />}
              {v.isProjects && <Projects v={v} />}
              {v.isRecipes && <Recipes v={v} />}
              {v.isShopping && <Shopping v={v} />}
              {v.isStash && <Stash v={v} />}
              {v.isWishlist && <Wishlist v={v} />}
              {v.isOps && <Ops v={v} />}
              {v.isAmbient && <Ambient v={v} />}
              {v.isTodos && <Todos v={v} />}
              {v.isWorkouts && <Workouts v={v} />}
              {v.isNotes && <Notes v={v} />}
              {v.isLibrary && <Library v={v} />}
              {v.isLeader && <Leader v={v} />}
              {v.isPractice && <Practice v={v} />}
              {v.isBriefing && <Briefing v={v} />}
              {v.isIndex && <Index v={v} />}
              {v.isDocuments && <Documents v={v} />}
              {v.isJournal && <Journal v={v} />}
              {v.isMoney && <Money v={v} />}
              {v.isSettings && <Settings v={v} />}
            </Suspense>
          </main>
        </div>

        {v.presence && <VoicePresence v={v} />}
        {/* "Hey Nova" — headless, opt-in, and never while a mic is already in use */}
        {/* THE WAKE WORD IS THE ONLY THING THAT OPENS A MICROPHONE HERE.
            Barge-in rides it and cannot summon one of its own — rendering this
            for barge-in alone left a component polling a gate that could never
            open, and one edit away from asking his phone for the microphone
            every time Nova spoke. Which is exactly what happened on 15 Sep. */}
        {v.wakeWord?.on && (
          <WakeWord enabled blocked={v.wakeWord.blocked} onWake={v.wakeWord.wake} onError={v.wakeWord.error} bare={v.wakeWord.bare}
            bargeIn={v.bargeIn?.on} speaking={v.bargeIn?.speaking} saying={v.bargeIn?.saying} onBargeIn={v.bargeIn?.fire} />
        )}
        {this.state.prCelebration && (
          <RecordMoment key={this.state.prIndex || 0} records={this.state.prCelebration} index={this.state.prIndex || 0}
            onDismiss={() => this.nextRecord()} onSkipAll={() => this.closeRecordMoment()} />
        )}
        {this.state.verdict && (
          <Suspense fallback={null}>
            <VerdictCard v={this.state.verdict}
              onClose={() => this.setState({ verdict: null })}
              onSpeak={(text) => { if (this.ttsUsable()) this.speakTtsSentence(text); else this.speakIncremental(text); }} />
          </Suspense>
        )}
        {/* A NEWER NOVA IS DEPLOYED THAN THE ONE RUNNING. Top of the screen,
            above everything, on every surface — because the entire point is
            that he should never again have to wonder whether he is looking at
            an old build, or force-quit the app to find out. */}
        {v.updateReady && (
          <div style={css(`position:fixed;top:0;left:0;right:0;z-index:200;display:flex;align-items:center;gap:10px;padding:calc(8px + env(safe-area-inset-top)) 14px 10px;background:color-mix(in srgb, var(--nv-gold) 16%, var(--nv-void));border-bottom:1px solid color-mix(in srgb, var(--nv-gold) 45%, transparent);box-shadow:0 10px 30px rgba(0,0,0,.5)`)}>
            <span style={css('flex:1;min-width:0;font-size:12.5px;line-height:1.4;color:var(--nv-ink)')}>{v.updateReady.message}</span>
            <Button compact haptic="commit" onClick={v.updateReady.apply} disabled={v.updateReady.applying}
              style={{ flex: 'none' }}>{v.updateReady.applying ? 'UPDATING…' : v.updateReady.action}</Button>
            {!v.updateReady.applying && <Interactive as="span" onClick={v.updateReady.dismiss}
              base={css('cursor:pointer;flex:none;font:var(--nv-micro-m);letter-spacing:.1em;padding:8px 10px;border-radius:8px;color:color-mix(in srgb, var(--nv-ink) 50%, transparent)')}
              hoverStyle="color:var(--nv-ink)">LATER</Interactive>}
          </div>
        )}
        <ContextMenuHost menu={this.state.ctxMenu} isMobile={v.isMobile} close={() => this.closeContextMenu()} />
        <HoldLabelHost />

        {/* offline is said quietly in the page now (OfflineMark, or the
            screen's own line); the pill stays for the slow-sync and demo truths */}
        {v.statusBanner && this.state.connectionStatus !== 'offline' && !(v.isMission && v.offlineCard) && (
          <div style={{
            position: 'fixed', left: 0, right: 0, marginInline: 'auto', width: 'fit-content',
            bottom: v.isMobile ? 'calc(76px + env(safe-area-inset-bottom))' : '18px', zIndex: 80,
            font: "500 10.5px var(--nv-font-mono2)", letterSpacing: '.06em', padding: '8px 16px',
            borderRadius: '20px', whiteSpace: 'nowrap', maxWidth: '92vw', overflow: 'hidden', textOverflow: 'ellipsis',
            color: v.statusBanner.tone === 'warn' ? '#f0b8b8' : 'rgba(236,229,218,.75)',
            background: v.statusBanner.tone === 'warn' ? 'rgba(120,40,40,.55)' : 'rgba(0,0,0,.55)',
            border: v.statusBanner.tone === 'warn' ? '1px solid rgba(201,111,111,.5)' : '1px solid rgba(216,181,115,.35)',
            backdropFilter: 'blur(8px)',
          }} role="status">{v.statusBanner.text}</div>
        )}
        {v.isMobile && <MobileChrome v={v} />}
        {v.floatingCore && <FloatingCore s={v.floatingCore} />}
        {/* fallback={null}: an overlay appearing a frame later reads as
            normal modal timing — a placeholder card would be worse than
            nothing. Idle prefetch means they're almost always already in. */}
        {v.exerciseSheet && <ExerciseSheet v={v} />}
        {/* under `summary` a recipe is a sheet (mockup 59 A · 3); the overlay
            stays exactly as it was for cupertino and command */}
        {v.recipeOpen && <Suspense fallback={null}>{v.fuelSummary?.recipeSheet ? <RecipeSheet v={v} /> : <RecipeOverlay v={v} />}</Suspense>}
        {v.recipeAddOpen && <Suspense fallback={null}><AddRecipeModal v={v} /></Suspense>}
        {v.recipeNew && <Suspense fallback={null}><RecipeNewSheet n={v.recipeNew} /></Suspense>}
        {v.barcodeScannerOpen && (
          <Suspense fallback={null}>
            <BarcodeScanner onDetected={v.onBarcodeDetected} onClose={v.closeBarcodeScanner} />
          </Suspense>
        )}
        {v.ingestModalOpen && <Suspense fallback={null}><IngestModal v={v} /></Suspense>}
        {v.ingestStatus !== 'idle' && <Suspense fallback={null}><IngestReview v={v} /></Suspense>}
        <IslandFeed feed={v.island} jobs={v.jobTray.jobs} app={this} />
        {v.replyTo && <ReplySheet v={v} />}
        {v.modelChoicePrompt && <ModelChoicePrompt v={v.modelChoicePrompt} />}
        {v.coachApply && <CoachApplySheet c={v.coachApply} />}
        {v.portionSheet && <PortionSheet p={v.portionSheet} />}
        {v.outboxView && <Suspense fallback={null}><OutboxView v={v.outboxView} /></Suspense>}
        {/* a document, opened from a chat card or the Documents screen — a
            page of its own with a history entry, so the back swipe closes it */}
        {v.artifactViewer && <Suspense fallback={null}><ArtifactViewer key={v.artifactViewer.id} d={v.artifactViewer} /></Suspense>}
        {v.portalOverlay && <Suspense fallback={null}><PortalScreen key={v.portalOverlay.key} p={v.portalOverlay} /></Suspense>}
        {/* a mentor's own page (Library › Mentors), a history level of its own */}
        {this.state.mentorOpenId && (
          <Suspense fallback={null}>
            <MentorPage key={this.state.mentorOpenId} id={this.state.mentorOpenId}
              person={(this.state.liveMentors || []).find((p) => p.id === this.state.mentorOpenId) || null}
              onClose={() => this.closeMentor()} />
          </Suspense>
        )}
        {/* Mentors News (Library › Mentors › News), a history level of its own */}
        {this.state.mentorNewsOpen && (
          <Suspense fallback={null}>
            <NewsPage onClose={() => this.closeMentorNews()} />
          </Suspense>
        )}
        {/* THE DAILY REVIEW's sheet (mockup 96 Part 3) — "Open the page" on
            the card; its own history entry, closed by the back swipe */}
        {v.review?.sheetOpen && <Suspense fallback={null}><ReviewSheet v={v} /></Suspense>}
        <DynamicIsland />
        {v.showBoot && <Boot info={v.bootInfo} />}
      </div>
    );
  }
}

// his Journal (mockup 95): the composer, the prompt sheet, tags and Notion
Object.assign(App.prototype, journalActions);
