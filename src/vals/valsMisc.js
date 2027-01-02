import { valsProjects } from './valsProjects.js';
import { getConnection } from '../api.js';
import { valsCode } from './valsCode.js';
import { valsStash } from './valsStash.js';
import { stashWrite } from '../stashActions.js';
import { isStandalone, lastEdgeGesture, depthOf } from '../edgeBack.js';
import { GALAXY_MAX_NODES, toWorld } from '../galaxyLayout.js';
import { orbReply } from '../mockAssistants.js';
import { NOTE_TYPE_COLOR } from './shared.js';
import { speechRecognitionSupported } from '../useDictation.js';
import { HEARING_CHOICES, resolveHearing } from '../hearingEngine.js';
import { recorderSupported } from '../recorder.js';
import { holdTiming, HOLD_PRESETS } from '../turnEnd.js';
import { fixOffered } from '../turnSense.js';
// the bubble's prose cleaner lives in its own module since 29 Sep, so the
// Nova thread's view model reads the same rule (src/bubbleProse.js)
import { bubbleProse } from '../bubbleProse.js';
import { dtf } from './fmt.js';
import { providerNote, receiptNote, whereLabel, deviceName, jobState } from '../conversationSync.js';

// this device, named once: a record line from another one says where it was said
const THIS_DEVICE = deviceName(typeof navigator === 'undefined' ? '' : navigator.userAgent);
import { RUNNING_BUILD } from '../buildCheck.js';

// The update banner's one line, by where the update has got to.
function updateLine(st) {
  if (st.updateApplying) {
    if (st.updateStage === 'downloading') return 'Downloading the newer Nova. It reloads by itself once it is in.';
    if (st.updateStage === 'clearing') return 'Clearing the old copy and reloading from the network.';
    return 'Updating Nova.';
  }
  if ((st.updateTries || 0) >= 2) return 'The newer Nova has not taken yet. Try once more, or close Nova from the app switcher and reopen it.';
  return 'A newer Nova is ready — you’re running an older build.';
}
import { buildShopView, waitingFeed } from '../shopModel.js';
import { demoShopState, shopDemoVariant, demoShopRotation, demoShopRecipes } from '../shopDemo.js';
import { filedFor } from '../filedFlight.js';
import { retryOf } from '../askRetry.js';
import { voiceAttachOf } from '../projectVoice.js';

// The smaller screens: Voice (concept preview), Memory Galaxy, Shopping List,
// Claude Code, and transcript ingest. Adds to ctx: shoppingItems (nav count).
export function valsMisc(app, ctx) {
  const st = app.state;
  const { wakeWord, demoMode, isOffline } = ctx;

  // shopping list — grouped by category (matching a typical supermarket layout)
  const shoppingItems = st.liveShoppingList?.items || [];
  const shoppingCategoryOrder = st.liveShoppingList?.categories || [];
  const shoppingCategories = shoppingCategoryOrder
    .map((cat) => ({
      name: cat,
      items: shoppingItems.filter((i) => i.category === cat).map((i) => ({
        id: i.id, name: i.name, source: i.source, checked: i.checked,
        // on the list already, still being sorted into an aisle — the row says so
        pending: !!i.pending,
        // legacy items carry no qty — one of a thing is the honest default
        qty: Math.max(1, Number(i.qty) || 1),
        // what the recipe called for ("1kg") — the thing he needs at the shops
        amount: i.amount || null,
        onToggle: () => app.toggleShoppingItem(i.id, !i.checked),
        incQty: () => app.setShoppingQty(i.id, Math.min(99, (Number(i.qty) || 1) + 1)),
        decQty: () => app.setShoppingQty(i.id, Math.max(1, (Number(i.qty) || 1) - 1)),
        checkboxStyle: {
          width: '21px', height: '21px', borderRadius: '6px', flex: 'none',
          border: i.checked ? '1px solid var(--nv-cy)' : '1px solid color-mix(in srgb, var(--nv-ink) 25%, transparent)',
          background: i.checked ? 'var(--nv-cy)' : 'transparent',
          color: 'var(--nv-on-acc)', display: 'grid', placeItems: 'center',
          transition: 'background-color var(--nv-dur-fast) var(--nv-ease), border-color var(--nv-dur-fast) var(--nv-ease)',
        },
        nameStyle: {
          fontSize: '13.5px',
          color: i.checked ? 'color-mix(in srgb, var(--nv-ink) 35%, transparent)' : 'var(--nv-ink)',
          textDecoration: i.checked ? 'line-through' : 'none',
        },
      })),
    }))
    .filter((c) => c.items.length > 0);
  const shoppingCheckedCount = shoppingItems.filter((i) => i.checked).length;

  // galaxy — real vault graph when available
  const NOTE_TYPE_PLURAL = { entity: 'entities', analysis: 'analyses' }; // "entitys" is not a word
  const liveGraphOn = !!(st.liveGraph && st.liveGraph.nodes.length);
  const galaxyStatsLabel = liveGraphOn
    ? (st.liveGraph.nodes.length > GALAXY_MAX_NODES
      ? `${GALAXY_MAX_NODES} OF ${st.liveGraph.nodes.length} STARS · ${st.liveGraph.links.length} LINKS` // the cap, said out loud
      : `${st.liveGraph.nodes.length} STARS · ${st.liveGraph.links.length} LINKS`)
    : '385 STARS · 1,227 LINKS · DEMO';
  // LEGEND CHIPS ARE FILTERS — tap a type to fade the others (the smallest
  // honest version of Obsidian's filter panel); tap it again to clear.
  const galaxyTypes = st.galaxyTypes; // null = everything
  const toggleType = (type) => {
    const cur = st.galaxyTypes;
    const next = !cur ? [type] : cur.includes(type) ? cur.filter((t) => t !== type) : [...cur, type];
    app.setState({ galaxyTypes: next.length ? next : null });
  };
  const legendItem = (type, label, color) => ({ label, color, type, active: !galaxyTypes || galaxyTypes.includes(type), toggle: () => toggleType(type) });
  const galaxyLegend = liveGraphOn
    ? Object.entries(NOTE_TYPE_COLOR).filter(([t]) => t !== 'raw').map(([t, color]) => legendItem(t, NOTE_TYPE_PLURAL[t] || t + 's', color))
    : [
        legendItem('note', 'notes', 'var(--nv-ink)'), legendItem('podcast', 'podcasts', 'var(--nv-vi)'), legendItem('recipe', 'recipes', 'var(--nv-gold)'),
        legendItem('training', 'training', '#5aa87c'), legendItem('agent', 'agents', 'var(--nv-cy)'),
      ];
  // OVERLAYS — Nova's edge over Obsidian's graph: recency from each page's
  // own date, and the Compost's live candidates. A review-due overlay is NOT
  // offered: no due data reaches the app yet, and a chip that never lights
  // would be a dashboard lie.
  const compostOpen = st.liveCompost ? (st.liveCompost.proposals || []).filter((p) => p.status === 'open').length : null;
  const toggleOverlay = (key) => app.setState({ galaxyOverlay: st.galaxyOverlay === key ? null : key });
  const galaxyOverlays = [
    { key: 'recency', label: 'RECENCY', on: st.galaxyOverlay === 'recency', disabled: false, toggle: () => toggleOverlay('recency') },
    {
      key: 'compost',
      label: compostOpen == null ? 'COMPOST · NOT LOADED' : `COMPOST · ${compostOpen}`,
      on: st.galaxyOverlay === 'compost',
      disabled: compostOpen == null,
      toggle: () => toggleOverlay('compost'),
    },
  ];

  // shared with valsChrome (nav count)
  Object.assign(ctx, { shoppingItems });

  // THE INSTRUMENTS — the morning brief drawn, now the summary Home's
  // morning card ("Your day, drawn", mockup 86). The payload is derived on
  // the server from live sources, so the client never computes a health
  // number; it only arranges what arrived and shows absences as absences.
  const instruments = st.liveInstruments || null;
  // his latest line in the Voice chat: the only one that offers "Not what I said"
  const lastYouIdx = (st.voiceChat || []).map((m) => m.who).lastIndexOf('you');

  const out = {
    instruments,
    instrumentsBusy: !!st.instrumentsBusy,
    instrumentsError: st.instrumentsError || null,
    refreshInstruments: () => app.refreshInstruments(),
    // shopping list
    shoppingHeaderLabel: st.liveShoppingList ? `${shoppingItems.length} item${shoppingItems.length === 1 ? '' : 's'} · live from Obsidian` : 'Connect a backend in Settings',
    shoppingCategories,
    shoppingCheckedCount,
    shoppingAddInput: st.shoppingAddInput,
    setShoppingAddInput: (e) => app.setShoppingAddInput(e),
    submitShoppingAdd: () => app.submitShoppingAdd(),
    shoppingAddBusy: st.shoppingAddBusy,
    shoppingAddError: st.shoppingAddError,
    confirmShoppingCompletion: () => app.confirmShoppingCompletion(),
    // CLEAR ALL — emptying a list by ticking twenty things off one at a time
    // is bookkeeping, not shopping. Confirms first (it wipes unchecked items
    // too, which is the point) and the toast carries a real undo.
    shoppingCanClear: shoppingItems.length > 0,
    shoppingClearArmed: !!st.shoppingClearArmed,
    armShoppingClear: () => app.setState({ shoppingClearArmed: true }),
    cancelShoppingClear: () => app.setState({ shoppingClearArmed: false }),
    confirmShoppingClear: () => app.clearShoppingList(),
    shoppingClearBusy: !!st.shoppingClearBusy,
    shoppingClearedCount: (st.shoppingCleared || []).length,
    undoShoppingClear: () => app.undoShoppingClear(),
    dismissShoppingClearUndo: () => app.dismissShoppingClearUndo(),

    // voice — Ask Nova: live = real read-only answers from the vault (+ TTS);
    // demo keeps the scripted preview; offline says so instead of pretending
    voiceLive: !demoMode && !isOffline,
    voiceBadge: demoMode
      ? { text: 'CONCEPT PREVIEW · DEMO REPLIES', tone: '#e08f6f' }
      : isOffline
        ? { text: 'OFFLINE — RECONNECT FOR ANSWERS', tone: 'var(--nv-gold)' }
        : { text: 'LIVE · READ-ONLY ANSWERS FROM YOUR VAULT', tone: 'var(--nv-cy)' },
    voiceBusy: st.voiceBusy,
    // WHAT THE CONVERSATION IS ABOUT (1 Nov 2026): a project being set up by
    // voice, or the project attached to it; the chip's × lets it go
    voiceAttach: voiceAttachOf(st, app),
    voiceSpeaking: st.voiceSpeaking,
    // Name an engine ONLY when the server names it — a guessed label is
    // false information wearing a confident face (it happened: an old
    // bundle showed ELEVENLABS while Kokoro spoke).
    voiceEngineLabel: !st.liveTts ? '—' : !st.liveTts.configured ? 'BROWSER'
      : st.liveTts.engine === 'local' ? 'NOVA · DEFAULT'
        : st.liveTts.engine === 'elevenlabs' ? 'ELEVENLABS' : 'VOICE · READY',
    voiceEngineDetail: !st.liveTts ? '' : st.liveTts.configured ? '' : 'add ELEVENLABS_API_KEY or NOVA_TTS_LOCAL=1 in server/.env for a real voice',
    // the picker's caption names the ACTUAL engine, never a brand it isn't
    voicePickerLabel: st.liveTts?.engine === 'local' ? 'NOVA VOICE' : st.liveTts?.engine === 'elevenlabs' ? 'ELEVENLABS VOICE' : 'VOICE',
    voiceDefaultLabel: st.liveTts?.engine === 'local' ? 'Nova (default)' : 'Account default',
    speakOn: st.voiceSpeak,
    // HIS HAPTIC READING. Nothing in code can feel a haptic, so the answer is
    // his to give; the tick is only there to re-render the row once he has.
    hapticTiers: {
      verdict: (() => { try { const v = localStorage.getItem('novaos.hapticTiers'); return v === 'yes' ? true : v === 'no' ? false : null; } catch { return null; } })(),
      set: (val) => {
        try {
          if (val === null) localStorage.removeItem('novaos.hapticTiers');
          else localStorage.setItem('novaos.hapticTiers', val ? 'yes' : 'no');
        } catch { /* private mode — the row just keeps asking */ }
        app.setState({ hapticTick: (st.hapticTick || 0) + 1 });
      },
    },
    toggleSpeak: () => app.setVoiceSpeak(!st.voiceSpeak),
    voiceOptions: (st.liveTts?.voices || []).map((v) => ({ id: v.id, name: v.name })),
    voiceVoiceId: st.voiceVoiceId,
    setVoiceId: (e) => app.setVoiceId(e.target.value),
    // free on-device voices — shown when not using ElevenLabs
    usingBrowserVoice: !st.liveTts?.configured,
    systemVoices: (st.speechVoices || []).filter((v) => (v.lang || '').toLowerCase().startsWith('en')).map((v) => ({ uri: v.voiceURI, name: `${v.name} · ${v.lang}` })),
    speechVoiceURI: st.speechVoiceURI,
    setSpeechVoice: (e) => app.setSpeechVoice(e.target.value),
    wakeWordLabel: wakeWord,
    // "Hey Nova" — the Settings toggle and the Voice screen's status row
    wakeWordOn: !!st.wakeWordOn,
    bargeInOn: !!st.bargeInOn,
    takeVoiceSeed: () => app.takeVoiceSeed(),
    setBargeIn: (on) => app.setBargeIn(on),
    // true = his music ducks and the ring switch silences Nova;
    // false = Nova speaks over silent and other audio pauses
    audioDucks: !!st.audioDucks,
    setAudioDucks: (on) => app.setAudioDucks(on),
    // the reveal's ticks and chime — ambient, so never over his music (sfx.js)
    sfxOn: st.sfxOn !== false,
    setSfxOn: (on) => app.setSfx(on),
    // WHICH EARS — the stored choice, and what it resolves to on THIS device
    hearing: st.hearing || 'auto',
    hearingOptions: HEARING_CHOICES,
    setHearing: (value) => app.setHearing(value),
    earsTest: st.earsTest || null,
    runEarsTest: () => app.runEarsTest(),
    glassTest: st.glassTest || null,
    runGlassTest: () => app.runGlassTest(),
    hearingNow: resolveHearing({
      choice: st.hearing || 'auto',
      ios: typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent),
      speech: speechRecognitionSupported(),
      recorder: recorderSupported(),
      connected: !!getConnection(),
    }),
    wakeWordSupported: speechRecognitionSupported(),
    setWakeWord: (on) => app.setWakeWord(on),
    // bare "Nova, …" — opt-in, under the wake word (src/wakePhrase.js)
    wakeBareOn: !!st.wakeBareOn,
    setWakeBare: (on) => app.setWakeBare(on),
    // How long a pause is allowed to last before it counts as the end of his
    // turn. The surfaces read the milliseconds; Settings reads the choices.
    voiceHold: holdTiming(st.voiceHold).value,
    voiceHoldMs: holdTiming(st.voiceHold).holdMs,
    voiceLeadMs: holdTiming(st.voiceHold).leadMs,
    voiceHoldOptions: HOLD_PRESETS,
    setVoiceHold: (value) => app.setVoiceHold(value),
    voiceTest: st.voiceTest || null,
    runVoiceTest: () => app.runVoiceTest(),
    // the other direction: can Nova hear HIM. See src/micCheck.js for why
    // this exists and what stages 4 and 5 are actually settling.
    // THE BACK SWIPE, as facts rather than "it isn't working". The first cut
    // shipped verified on synthetic touch events and failed on his phone with
    // no way to find out why — the same hole that hid the dictation fault for
    // four days. See src/edgeBack.js.
    backSwipe: (() => {
      const g = lastEdgeGesture();
      const depth = typeof window === 'undefined' ? 0 : depthOf(window.history.state);
      const standalone = isStandalone();
      return {
        standalone,
        depth,
        // the one that decides whether the gesture is even listening
        armed: standalone,
        reason: !standalone
          ? 'Off — Nova is in a browser tab, where Safari already owns the edge. Add it to your Home Screen and this turns on.'
          : depth === 0
            ? 'On, but you are on the first screen of this session — there is nothing behind it to go back to yet.'
            : 'On. Drag right from the very left edge.',
        last: g ? `${g.call} · started ${g.startX}px in · moved ${g.dx}×${g.dy}` : null,
      };
    })(),
    micCheck: st.micCheck || null,
    runMicCheck: () => app.runMicCheck(),
    // the Voice screen's dictation is local to that screen — App needs to
    // know, so the wake word never competes with it for the microphone
    briefQueue: st.briefQueue ? {
      idx: st.briefQueueIdx + 1,
      total: st.briefQueue.length,
      remaining: st.briefQueueRemaining,
      recordId: st.briefQueue[st.briefQueueIdx]?.recordId || null,
      question: st.briefQueue[st.briefQueueIdx]?.question || '',
      label: st.briefQueue[st.briefQueueIdx]?.label || '',
      answer: (a) => app.answerBriefQuestion(st.briefQueue[st.briefQueueIdx]?.recordId, a),
      stop: () => app.endBriefQueue(),
    } : null,
    // "Am I running your fix?" — answered by the app, not by guesswork
    novaBuild: RUNNING_BUILD,
    updateReady: st.updateReady ? {
      deployed: st.updateReady,
      // THE TAP MUST LOOK TAKEN, AND SAY WHAT IT IS DOING. The tap now waits
      // for the new service worker (buildCheck.applyUpdate), which can take a
      // while on a phone, so the line names the step instead of sitting there.
      // And a build already reached for is never offered as if it were new
      // (his report, 29 Oct: three taps for one update).
      applying: !!st.updateApplying,
      message: updateLine(st),
      action: (st.updateTries || 0) >= 2 ? 'TRY AGAIN' : 'UPDATE',
      apply: () => app.takeUpdate(st.updateReady),
      dismiss: () => app.setState({ updateReady: null }),
    } : null,
    stageCard: st.stageCard || null,
    stageHistory: st.stageHistory || [],
    // count > 1 means a whole sequence (e.g. the morning brief) was blocked
    // line by line — say so, rather than naming just the last sentence.
    speechBlocked: st.speechBlocked ? {
      // a line the Mac brought back is named by its own first words
      message: st.speechBlocked.says ? st.speechBlocked.says : st.speechBlocked.texts.length > 1
        ? `Nova has ${st.speechBlocked.texts.length} lines ready but ${st.speechBlocked.reason}.`
        : `Nova answered but ${st.speechBlocked.reason}.`,
      replay: () => app.replayBlockedSpeech(),
      // HE CAN PUT IT DOWN (review finding 6; apple-design §16 Agency). The
      // strip used to park over the middle of whatever screen was open with
      // no way out but playing audio he may not want — on a phone, in public,
      // the reason it was blocked in the first place.
      dismiss: () => app.setState({ speechBlocked: null }),
    } : null,
    // THE MODEL CHOICE GATE — mirrors server/lib/modelChoice.js's phrasing
    // client-side (the voice path's question already arrived embedded in
    // the spoken reply; this is what the popup shows for every path,
    // including that one, so looking at the screen tells the same story as
    // listening to it).
    // Since 25 Sep the question comes from the server (GET /api/model-gates)
    // and names what "keep it" runs on his board; the fixed lines are only
    // for an older server.
    modelChoicePrompt: st.modelChoicePending ? {
      question: st.modelGates?.[st.modelChoicePending.lane]?.question || {
        research: 'Want Opus for this research, or keep the usual model?',
        watch: 'Want Opus for this video, or keep the usual model?',
        book: 'Want Opus on this book? Deeper research finds more of its ideas and connections — or keep the usual model.',
      }[st.modelChoicePending.lane] || 'Want Opus for this, or keep the usual model?',
      keepLabel: st.modelGates?.[st.modelChoicePending.lane]?.keepLabel || 'Usual model',
      pickOpus: () => app.resolveModelChoice('opus'),
      pickKeep: () => app.resolveModelChoice('keep'),
      cancel: () => app.cancelModelChoice(),
    } : null,
    // the glass has his attention: the rest of the station blurs behind it
    stageFocus: !!(st.stageFocus && st.stageCard),
    dismissStage: () => app.dismissStage(),
    focusCard: (card) => app.focusCard(card),
    reportScreenMic: (on) => { if (!!st.voiceScreenMic !== !!on) app.setState({ voiceScreenMic: !!on }); },
    orbMsgs: (!demoMode ? st.voiceChat : st.orbChat).map((m, i, arr) => ({
      // TEXT → LAYOUT (15 Oct): what code filed this capture as (display only)
      filed: m.who !== 'you' ? filedFor(arr, i, st.liveInbox?.items || null) : null,
      text: bubbleProse(m.text), typing: m.typing, panel: m.panel || null,
      attached: m.attached || null,
      // The announcement strip on a message where the chat STARTED A JOB
      // rather than answered. It names the lane it chose and offers the one
      // way back — because routing that is invisible until it matters still
      // has to be visible the moment it gets it wrong.
      notice: m.notice ? {
        label: m.notice.label, why: m.notice.why,
        undo: () => app.undoChatRoute(m.notice),
      } : null,
      evidence: m.evidence ? { ...m.evidence, open: () => app.openVerdict(m.evidence.kind, m.evidence.of) } : null,
      // when this was said — only for messages that carry a real stamp
      // (restored pre-stamp history shows nothing rather than a guess)
      time: m.at ? dtf('', { hour: '2-digit', minute: '2-digit' }).format(new Date(m.at)) : null,
      // said through Siri, the Action Button or another device: the record
      // brought it here, and the label says where it was actually said
      where: [m.at ? whereLabel(m, { device: THIS_DEVICE }) : null, providerNote(m), receiptNote(m)].filter(Boolean).join(' · ') || null,
      daySep: m.at && (!arr[i - 1]?.at || new Date(arr[i - 1].at).toDateString() !== new Date(m.at).toDateString())
        ? dtf('', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(m.at)) : null,
      // Something Nova DID on his word — a verb from the registry, already
      // written, receipted on the rails. The strip says what, and offers the
      // undo that rides the same rail as the Inbox's.
      acted: !demoMode && m.acted ? {
        title: m.acted.title, status: m.acted.status || 'done', job: jobState(m, arr),
        undo: (m.acted.status || 'done') === 'done' && m.acted.undoable ? () => app.undoVoiceAct(m.acted.recordId, m.at) : null,
      } : null,
      proposal: !demoMode && m.proposal ? {
        title: m.proposal.title, status: m.proposal.status,
        // a plan his correction re-drew is not "dismissed" — he did not
        // decline it, he changed it, and the chip has to say which
        replaced: !!m.proposal.replaced,
        approve: m.proposal.status === 'pending' ? () => app.resolveVoiceProposal(m.proposal.recordId, true) : null,
        dismiss: m.proposal.status === 'pending' ? () => app.resolveVoiceProposal(m.proposal.recordId, false) : null,
      } : null,
      // THE REPORT, BACK IN THE ROOM IT WAS SET FROM. Three ways on, because
      // a finished report is the start of a decision, not a filing job: talk
      // it through here, take the same question to the Coach, or keep it.
      planReport: !demoMode && m.planReport ? {
        status: m.planReport.status,
        walk: () => app.walkThroughPlan(),
        coach: () => app.takePlanToCoach(),
        keep: m.planReport.status === 'open' ? () => app.keepPlanReport(m.planReport.recordId, m.at) : null,
        openInbox: () => app.openCapture(m.planReport.recordId),
      } : null,
      research: !demoMode && m.research ? {
        status: m.research.status, question: m.research.question,
        title: m.research.title || null, body: m.research.body || null, error: m.research.error || null,
      } : null,
      tag: m.who === 'nova' ? '» NOVA' : m.who === 'coach' ? '» COACH' : m.who === 'leader' ? '» LEADER' : m.who === 'system' ? '» SYSTEM' : '» YOU',
      tagStyle: { color: m.who === 'nova' || m.who === 'coach' ? 'var(--nv-cy)' : m.who === 'leader' ? 'var(--nv-gold)' : m.who === 'system' ? 'var(--nv-warn)' : 'color-mix(in srgb, var(--nv-ink) 50%, transparent)', fontWeight: 500 },
      remember: !demoMode && m.who === 'nova' ? () => app.rememberFromChat(m.text) : null,
      // NOT WHAT I SAID (27 Oct 2026): his latest spoken line, for a minute,
      // opens the composer with what Nova heard so he can put it right
      fix: !demoMode && m.who === 'you' && m.heard && !m.corrected && i === lastYouIdx && fixOffered({ at: m.at, now: Date.now() })
        ? () => app.fixHeard(m.at) : null,
      // NO ANSWER CAME: the same words and photos again (src/askRetry.js)
      retry: !demoMode && retryOf(arr, i, { busy: st.voiceBusy, kept: app.keptAsk }) ? () => app.retryAsk(i) : null,
      // THE REST it held for "go on" (src/turnFold.js)
      more: !demoMode && m.more && !m.moreSaid ? () => app.revealHeld(m.at) : null,
    })),
    voiceContinuing: !demoMode && !!st.voiceSessionId,
    newVoiceChat: () => app.newVoiceChat(),
    // what that tap cleared, still there to be pressed back
    voiceChatUndo: st.voiceChatUndo || null,
    undoNewVoiceChat: () => app.undoNewVoiceChat(),
    // ritual invitations — time-windowed, once a day, tapped never pushed
    ritualInvite: (() => {
      if (demoMode || st.voiceBusy) return null;
      const h = new Date().getHours();
      const doneToday = (k) => (st.ritualDone || {})[k] === new Date().toDateString();
      // an empty profile outranks the daily rituals: every agent reasons
      // from it, and Nova's own agents keep flagging the gap. liveProfile is
      // null BOTH before the first sync and when no page exists — so gate on
      // a live connection before treating null as "truly empty".
      const p = st.liveProfile;
      const profileEmpty = st.connectionStatus === 'connected'
        && (p == null || (!p.focus && !(p.priorities || []).length && !p.bestSelf && !p.notes));
      if (profileEmpty && !doneToday('about-you')) return { kind: 'about-you', label: '◈ LET NOVA LEARN YOU · 5 MIN' };
      if (h < 10 && !doneToday('morning')) return { kind: 'morning', label: '☀ MORNING BRIEF' };
      if (h >= 19 && !doneToday('evening')) return { kind: 'evening', label: '☾ EVENING REFLECTION' };
      return null;
    })(),
    startRitual: (kind) => app.startRitual(kind),
    // photos/videos for the next question (both composers read the same list)
    attach: {
      pending: (st.pendingAttach || []).map((p, i) => ({ kind: p.kind, thumb: p.thumb, name: p.name, remove: () => app.removePendingAttach(i) })),
      busy: !!st.attachBusy,
      pick: (fileList) => app.attachFiles(fileList),
    },
    orbInput: st.orbInput,
    setOrbInput: (e) => app.setState({ orbInput: e.target.value }),
    // SPOKEN OR TYPED. The same endpoint serves the Voice screen and the
    // composer, so the prompt could not tell a conversation from a chat and
    // one length rule had to serve both. Dictation marks its text as spoken;
    // the keyboard marks its own as typed.
    setOrbInputValue: (t) => { app.spokenInput = true; app.setState({ orbInput: t }); },
    setTypedInputValue: (t) => { app.spokenInput = false; app.setState({ orbInput: t }); },
    dictationError: (err) => app.toastMsg(err === 'not-allowed'
      ? 'Microphone blocked — allow it in iOS Settings → Nova'
      // Nova's own ears fail in sentences (the Mac's reason), the engine in codes
      : String(err).includes(' ') ? `Nova couldn’t hear that: ${err}`
      : `Dictation stopped (${err}) — tap the mic to retry`),
    orbKey: (e) => { if (e.key === 'Enter') app.doOrb(); },
    // takes the live value from the LocalInput composer; without one it
    // falls back to App state (the SEND button path — a click blurs first)
    sendOrb: (text) => app.doOrb(text),
    // KEEP GOING (27 Oct 2026, src/turnSense.js): after a spoken send the mic
    // stays open for the continuation window; his voice in it claims the turn
    continueOpen: () => !demoMode && app.continueWindowOpen(),
    continueClosed: () => app.continueWindowClosedNow(),
    claimContinuation: (at) => app.claimContinuation(at),
    sendContinuation: (text) => app.sendContinuation(text),
    releaseContinuation: () => app.releaseContinuation(),
    // the question Nova just put to him, for "still talking?" (turnSense)
    lastNovaQuestion: () => app.lastNovaQuestion(),
    primeSpeech: () => app.primeSpeech(),
    // conversation mode — the hands-free back-and-forth loop
    convMode: st.voiceConvMode,
    convPaused: st.voiceConvPaused,
    // THE WARM MICROPHONE (src/warmMic.js): is the spoken conversation still
    // going right now? Read live at the end of each turn, never from a render.
    // Conversation mode on and not paused or stood by, or the continuation
    // window open after his spoken send.
    micConversation: () => !demoMode && ((!!app.state.voiceConvMode && !app.state.voiceConvPaused && !app.standbyOn()) || app.continueWindowOpen()),
    // the no-button reply window after Nova speaks (see App.endSpeech)
    replyListen: !demoMode && !!st.voiceReplyWindow,
    consumeReplyListen: () => app.setState({ voiceReplyWindow: false }),
    voiceAutoListenTick: st.voiceAutoListenTick,
    toggleConvMode: () => app.toggleConvMode(),
    notifyEmptyListen: () => app.notifyEmptyListen(),
    // observed, not concluded — see App.noteTurnHeard
    noteTurnHeard: (heard) => app.noteTurnHeard(heard),
    resumeConv: () => app.resumeConv(),
    stopSpeaking: () => app.stopSpeaking(),
    briefMe: () => {
      // the composed show: deterministic receipts, spoken beat-by-beat with
      // panes — evening variant after 5pm (day receipts + tomorrow's shape)
      if (!demoMode && !isOffline) { app.runShow(new Date().getHours() >= 17 ? 'evening' : 'morning'); return; }
      app.setState(s => ({ orbChat: [...s.orbChat, { who: 'you', text: 'Brief me.' }] }));
      setTimeout(() => app.typeIn('orbChat', 'nova', orbReply('brief')), 450);
    },

    // galaxy
    galaxyStatsLabel,
    galaxyLegend,
    galaxyRef: app.galaxyRef,
    galaxyClick: (e) => {
      if (!app.gPos) return;
      if (app.gSkipClick) { app.gSkipClick = false; return; } // the double-tap that reset the view
      if (app.gMoved) return; // a drag or pinch is not a tap
      const r = e.currentTarget.getBoundingClientRect();
      const { x, y } = toWorld(app.gView, e.clientX - r.left, e.clientY - r.top); // screen → world
      const reach = 16 / app.gView.s; // a finger's worth, in world units
      let hit = null;
      app.gPos.forEach((p, i) => { if (Math.hypot(p.x - x, p.y - y) < reach) hit = app.gNodes[i]; });
      app.setState({ galaxySel: hit ? { label: hit.label, type: hit.type.toUpperCase(), desc: hit.desc, color: hit.color, target: hit.target } : null });
    },
    galaxyPointerDown: (e) => app.galaxyPointerDown(e),
    galaxyPointerMove: (e) => app.galaxyPointerMove(e),
    galaxyPointerUp: (e) => app.galaxyPointerUp(e),
    galaxyZoomed: !!st.galaxyZoomed,
    galaxyResetView: () => app.galaxyResetView(),
    galaxyOverlays,
    galaxyFilterOn: !!galaxyTypes,
    galaxyClearFilter: () => app.setState({ galaxyTypes: null }),
    galaxySelOn: !!st.galaxySel,
    galaxySelLabel: st.galaxySel ? st.galaxySel.label : '',
    galaxySelType: st.galaxySel ? st.galaxySel.type : '',
    galaxySelDesc: st.galaxySel ? st.galaxySel.desc : '',
    galaxySelColor: st.galaxySel ? st.galaxySel.color : 'var(--nv-gold)',
    galaxyClear: () => app.setState({ galaxySel: null }),
    galaxyOpen: () => {
      const t = st.galaxySel && st.galaxySel.target;
      if (!t) return;
      if (t.startsWith('note:')) { app.selectNote(t.slice(5)); app.navigate('notes', { galaxySel: null }); }
      else if (t.startsWith('n')) app.navigate('notes', { openNoteId: t, galaxySel: null });
      else if (t.startsWith('r')) app.navigate('recipes', { openRecipeId: t, servings: 1, recipeChat: [], galaxySel: null });
      else app.navigate(t, { galaxySel: null });
    },

    // code: round 3 (mockup 89) builds the whole screen's model in
    // src/vals/valsCode.js from the model list below (see the end of this
    // function)
    // Aliases, not pinned ids: this picker is a per-message override and
    // should follow whatever is newest in each family. The labels track the
    // model board's (server/lib/modelPrefs.js) — change both together.
    // ('Opus 4.8' sat here after Opus 5 shipped; that is the drift this
    // comment exists to prevent.)
    // served from the model board (MODEL_CHOICES, via the boot snapshot) — a
    // hand copy here is what drifted; the list below stands in only until
    // the first sync lands
    codeModelOptions: (st.liveModelPrefs?.models || []).some((m) => m.alias)
      ? st.liveModelPrefs.models.filter((m) => m.alias).map(({ value, label }) => ({ value, label }))
      // before the first sync: the family and "newest", never a version
      // number typed by hand (it said "Fable 5" after 5.1 shipped; 10 Oct)
      : [
        { value: 'sonnet', label: 'Sonnet (newest)' },
        { value: 'opus', label: 'Opus (newest)' },
        { value: 'fable', label: 'Fable (newest)' },
        { value: 'haiku', label: 'Haiku (newest)' },
      ],
    codeSessionActive: !!st.codeSessionId,

    // ingest
    ingestModalOpen: st.ingestModalOpen,
    openIngestModal: () => app.openIngestModal(),
    closeIngestModal: () => app.closeIngestModal(),
    ingestText: st.ingestText,
    setIngestText: (e) => app.setState({ ingestText: e.target.value }),
    ingestSourceUrl: st.ingestSourceUrl,
    setIngestSourceUrl: (e) => app.setState({ ingestSourceUrl: e.target.value }),
    ingestBookTitle: st.ingestBookTitle,
    setIngestBookTitle: (e) => app.setState({ ingestBookTitle: e.target.value }),
    ingestBookAuthor: st.ingestBookAuthor,
    setIngestBookAuthor: (e) => app.setState({ ingestBookAuthor: e.target.value }),
    ingestProgress: st.ingestProgress && st.ingestProgress.total
      ? `part ${st.ingestProgress.done} of ${st.ingestProgress.total} read`
      : null,
    browserSignIn: { busy: !!st.browserSignInBusy, open: () => app.openBrowserSignIn() },
    ingestPerson: st.ingestPerson,
    setIngestPerson: (e) => app.setState({ ingestPerson: e.target.value }),
    onIngestFile: (e) => app.onIngestFile(e),
    ingestFile: st.ingestFile ? { name: st.ingestFile.name, size: `${(st.ingestFile.size / 1048576).toFixed(1)} MB` } : null,
    clearIngestFile: () => app.setState({ ingestFile: null }),
    submitIngest: () => app.submitIngest(),
    ingestStatus: st.ingestStatus,
    ingestPreview: st.ingestPreview,
    ingestError: st.ingestError,
    closeIngestReview: () => app.closeIngestReview(),
    approveIngest: () => app.approveIngest(),
    discardIngest: () => app.discardIngest(),

    // stash — categorised restock/reference links (vault: Wiki/Library/Stash.md)
    stashLoaded: st.liveStash != null,
    stashHeaderLabel: ctx.demoMode
      ? 'Connect a backend to stash links'
      : ctx.isOffline
        ? 'Offline — showing last-known · adds queue to the Outbox'
        : st.liveStash
          ? `${st.liveStash.reduce((n, c) => n + c.items.length, 0)} link${st.liveStash.reduce((n, c) => n + c.items.length, 0) === 1 ? '' : 's'} · live from Obsidian`
          : 'Loading…',
    stashCategories: (st.liveStash || []).map((c) => ({
      name: c.name,
      items: c.items.map((it) => ({
        ...it,
        confirming: st.stashRemoveConfirm === it.raw,
        askRemove: () => app.setState({ stashRemoveConfirm: it.raw }),
        cancelRemove: () => app.setState({ stashRemoveConfirm: null }),
        // one write path with the summary page: a pill with Undo, no confirm
        remove: () => stashWrite(app, 'remove', it.raw),
        host: (() => { try { return new URL(it.url).hostname.replace(/^www\./, ''); } catch { return it.url; } })(),
      })),
    })),
    stashCategoryNames: (st.liveStash || []).map((c) => c.name),
    stashConnected: !ctx.demoMode,
    stashAddCategory: st.stashAddCategory,
    stashAddName: st.stashAddName,
    stashAddUrl: st.stashAddUrl,
    stashAddNote: st.stashAddNote,
    setStashField: (f) => (e) => app.setStashField(f, e),
    stashAddBusy: st.stashAddBusy,
    stashAddError: st.stashAddError,
    submitStashAdd: () => app.addStashItem(),
  };
  return out;
}

// THE SCREEN-ONLY MODELS, a stage of their own (2 Nov 2026, fluidity audit
// finding 2). Each is built only while its screen shows; while they lived
// inside valsMisc, their st.screen reads made all of valsMisc (~1.7 ms on his
// data) rebuild on every tab switch. The same four keys, the same values:
// runs first of the stages in src/vals/compose.js, before anything reads the
// merged model.
export function valsMiscScreens(app, ctx, v) {
  const st = app.state;
  const { demoMode, isOffline } = ctx;
  return {
    // THE SUMMARY SHOPPING PAGE (mockup 92, built 10 Oct 2026): everything it
    // draws is computed by src/shopModel.js from the list, the day's price
    // reads, the rewards offers and the rotation; demo draws the invented week
    // (src/shopDemo.js). Under cupertino and command the classic list stays.
    shopSum: st.novaStyle === 'summary' && st.screen === 'shopping' ? shopSummary(app, st, { demoMode, isOffline }) : null,
    // the Code screen (round 3): one model, built only while it is on screen
    code: st.screen === 'code' ? valsCode(app, ctx, { modelOptions: v.codeModelOptions }) : null,
    // Projects (phase 1): one model, built only while it is on screen
    projects: st.screen === 'projects' ? valsProjects(app) : null,
    // the summary Stash (10 Oct 2026): one model, built only while it is on screen
    stashSum: st.screen === 'stash' ? valsStash(app, ctx) : null,
  };
}

function shopSummary(app, st, { demoMode, isOffline }) {
  const ds = demoMode ? (st.shopDemo || demoShopState(shopDemoVariant())) : null;
  const list = demoMode ? (ds.items ? { items: ds.items } : null) : st.liveShoppingList;
  const synced = st.lastSyncAt ? new Date(st.lastSyncAt) : new Date();
  const view = buildShopView({
    list,
    prices: demoMode ? ds.prices : st.liveShopPrices,
    offers: demoMode ? ds.offers : st.liveShopOffers,
    rotation: demoMode ? demoShopRotation() : st.liveRotation,
    recipes: demoMode ? demoShopRecipes() : st.liveRecipes,
    logos: demoMode ? {} : (st.liveShopLogos || {}),
    offline: isOffline || !!ds?.offline,
    demo: demoMode,
    syncedLabel: synced.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }),
    outboxCount: (st.outbox || []).length,
    group: st.shopGroup || 'aisle',
    // what is waiting on this phone, said once at the top (mockup 142)
    waiting: demoMode ? null : waitingFeed(st.outbox, { offline: isOffline || !!st.outboxOffline, error: st.shopHeldError || null }),
  });
  // stable doors for effects (the page loads on arrival and every 45 s)
  if (!app._shopLoad) app._shopLoad = () => app.refreshShopExtras();
  if (!app._shopTurn) app._shopTurn = () => app.shopTurn();
  const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const all = (view.groups || []).flatMap((g) => g.rows).concat(view.sorting || []);
  return {
    view,
    demo: demoMode,
    sheet: st.shopSheet || null,
    logos: demoMode ? {} : (st.liveShopLogos || {}),
    adding: !!st.shopAdding,
    addText: st.shoppingAddInput || '',
    load: app._shopLoad,
    turn: app._shopTurn,
    back: () => app.navigate('index'),
    openFuel: () => app.navigate('recipes'),
    openSheet: (sheet) => app.openShopSheet(sheet),
    closeSheet: (then) => app.closeShopSheet(then),
    setGroup: (g) => app.setState({ shopGroup: g }),
    jump: (id) => {
      const el = typeof document !== 'undefined' ? document.getElementById(`nv-sh-${id}`) : null;
      if (el) el.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    },
    // TAKEN OFF TODAY (mockup 118): newest first, each with its door and time
    gone: demoMode ? [] : (st.liveShopTakenOff || []).map((g) => {
      const how = g.via === 'reminders' ? 'taken off in Reminders' : g.via === 'voice' ? 'cleared by voice' : g.ticked ? 'cleared as got' : g.via === 'app' ? 'taken off here' : 'taken off';
      const amt = g.amount ? `${g.amount}${g.qty > 1 ? ` × ${g.qty}` : ''}` : g.qty > 1 ? `× ${g.qty}` : '';
      return {
        key: g.id, name: g.name, amt, how, back: !!st.shopTakenBack?.[g.id],
        at: new Date(g.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'Australia/Melbourne' }).replace(/\s?[ap]m$/i, ''),
        undo: () => app.shopPutBack(g),
      };
    }),
    tick: (r) => app.shopTick(r.ids, !r.got, r.name),
    // a count with no unit (mockup 142): its recipe, opened over the list
    fix: demoMode ? null : (name) => {
      const r = (st.liveRecipes || []).find((x) => x.name === name);
      if (r) app.openRecipe(r.id);
      else app.toastMsg(`${name} is not in your recipes any more`);
    },
    // one meal's share of a line (mockup 118): its own items, its own pill
    tickShare: (m, line) => app.shopTick(m.ids, !m.got, `${line} for ${m.name}`),
    remove: (r) => app.shopRemove(r.ids, `Removed ${r.name}`),
    step: (r, d) => { if (r.stepItem) app.shopQty(r.stepItem, r.stepQty + d); },
    qty: (id, n) => app.shopQty(id, n),
    clearGot: () => app.shopRemove(view.got || [], `Cleared the ${view.gotLines} you got`),
    clearAll: () => app.shopRemove(all.flatMap((r) => r.ids), `Cleared all ${all.length}`),
    retry: (chain, name) => app.shopRetry(chain, name),
    mark: (id, patch, title) => app.shopMark(id, patch, title),
    pin: (key, product, title) => app.shopPin(key, product, title),
    openApp: (p) => { try { window.open(p === 'er' ? 'https://www.everyday.com.au/' : 'https://experience.flybuys.com.au/', '_blank', 'noopener'); } catch { /* blocked */ } },
    add: (names, source) => app.shopAdd(names, source),
    addWeek: (missing) => {
      const bySource = new Map();
      for (const m of missing) { if (!bySource.has(m.from)) bySource.set(m.from, []); bySource.get(m.from).push(m.raw); }
      for (const [from, names] of bySource) app.shopAdd(names, from);
    },
    setAdding: (on) => app.setState({ shopAdding: !!on }),
    setAddText: (t) => app.setState({ shoppingAddInput: t }),
    commitAdd: () => {
      const names = String(st.shoppingAddInput || '').split('\n').map((x) => x.trim()).filter(Boolean);
      app.setState({ shopAdding: false, ...(demoMode ? { shoppingAddInput: '' } : {}) });
      if (names.length) app.shopAdd(names, null);
    },
  };
}
