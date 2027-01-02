import { bubbleProse } from '../bubbleProse.js';
import { fixOffered } from '../turnSense.js';
import { providerNote, receiptNote, whereLabel, deviceName, jobState, cameBack } from '../conversationSync.js';
import { enrichBody, enrichProgram, activeBeat, lookupCards } from '../glassBeats.js';
import { tabLabel } from '../tabOrder.js';
import { undoLabel } from '../chatUndo.js';
import { clock, panelsOf, settleStage, stageLine, bylineOf, gistOf, newestAt, contestOf } from '../novaThreadFacts.js';
import { filedFor } from '../filedFlight.js';
import { retryOf } from '../askRetry.js';
import { wishlistAsk } from './quickCapture.js';

// THE NOVA THREAD'S VIEW MODEL (29 Sep 2026) — design/mockups/63-redesign-
// nova-r2.html, D · Rising, with his amendment (the name at the top toggles a
// focus mode, the core as the page's centre). src/screens/NovaThread.jsx
// draws it; Voice.jsx hands over to that screen under `summary` only.
//
// It takes the whole merged view model (it goes last in renderVals) and adds
// one key, `novaThread`, null off `summary` and off the Nova tab, so no other
// style can ever see it. Every write it offers is a method the classic Voice
// screen already calls (sendOrb, rememberFromChat via the Inbox capture rail,
// undoVoiceAct, resolveVoiceProposal, the plan report's three, openVerdict,
// undoChatRoute, newVoiceChat and its Undo, setWakeWord, runShow, the close's
// answers); building it calls none of them.

const THIS_DEVICE = deviceName(typeof navigator === 'undefined' ? '' : navigator.userAgent);
const AGENT = { coach: 'Coach', leader: 'Leader' };
// "NOVA · DEFAULT" is the Station's caps; the sheet speaks in sentences
const ENGINE_WORDS = { 'NOVA · DEFAULT': 'Nova’s own voice', ELEVENLABS: 'ElevenLabs', BROWSER: 'This phone’s voice', 'VOICE · READY': 'Ready', '—': 'Not known yet' };

export function valsNovaThread(app, ctx, v) {
  const st = app.state;
  if (st.novaStyle !== 'summary' || st.screen !== 'voice') return { novaThread: null };
  const demo = !!ctx.demoMode;
  const offline = !demo && !!ctx.isOffline;
  const chat = (demo ? st.orbChat : st.voiceChat) || [];
  // demo content never carries a working verb: the classic screen gates the
  // same fields off in demo, and so does this one (NOVA-METHOD: demoMode-only)
  const live = !demo;

  const enrich = (p) => (p.kind === 'body' ? enrichBody(p) : p.kind === 'program' ? enrichProgram(p, st.liveWorkoutRoutines) : p.kind === 'steps' ? { ...p, revealed: (p.items || []).length } : p);
  const settledOf = (m) => {
    const panels = panelsOf(m.glass).map(enrich).filter(Boolean);
    const s = settleStage(panels);
    return s ? { ...s, gists: s.others.map(gistOf), panels } : null;
  };

  const inboxItems = st.liveInbox?.items || null;
  const lastYouIdx = chat.map((m) => m.who).lastIndexOf('you');
  const lines = chat.map((m, i) => {
    const who = m.who === 'you' ? 'you' : m.who === 'system' ? 'system' : 'nova';
    const text = bubbleProse(m.text);
    // a row can carry a stage card instead of running glass — the morning
    // brief does (7 Oct: its panels vanished from this screen after the
    // redesign, because only m.glass was read); it settles the same way
    const settled = who === 'nova' && m.glass ? settledOf(m)
      : who === 'nova' && m.card ? (() => { const s0 = settleStage([m.card]); return s0 ? { ...s0, gists: [], panels: [m.card] } : null; })()
      : null;
    return {
      at: m.at, who, agent: AGENT[m.who] || null, text, brief: m.brief || null, ask: !!m.briefAsk,
      typing: !!m.typing, streaming: !!m.streaming,
      // a line the glass said (a miss, mockup 126): Nova's, but not an answer
      glassLine: !!m.glassLine,
      // HE CUT IN (1 Nov 2026): where his voice came in, so the stage shows
      // only what he heard (novaStageFacts.lastExchange)
      interrupted: who === 'nova' && m.interrupted?.inAir ? { inAir: m.interrupted.inAir } : null,
      time: Number.isFinite(m.at) ? clock(m.at) : null,
      where: [Number.isFinite(m.at) ? whereLabel(m, { device: THIS_DEVICE }) : null, providerNote(m), receiptNote(m)].filter(Boolean).join(' · ') || null,
      via: m.via || null, on: m.on || null,
      attached: m.attached || null,
      // PROVENANCE SEAM (not built here): null until a record row carries
      // `by` / `from`; the byline slot on a message renders nothing then
      byline: bylineOf(m),
      settled,
      acted: live && m.acted ? {
        title: m.acted.title, status: m.acted.status || 'done', job: jobState(m, chat),
        // a weave that is drafted waits for his yes: one tap opens the review
        review: jobState(m, chat) === 'landed' && m.acted.ingest?.jobId && (st.liveIngestJobs || []).some((j) => j.id === m.acted.ingest.jobId && j.status === 'ready')
          ? () => app.openIngestJob(m.acted.ingest.jobId) : null,
        undo: (m.acted.status || 'done') === 'done' && m.acted.undoable ? () => app.undoVoiceAct(m.acted.recordId, m.at) : null,
        // A WISHLIST ADD BY VOICE asks what code could not read, as the same
        // taps Quick Capture shows (vals/quickCapture.js wishlistAsk). The
        // live Inbox record is the truth once it has loaded (an answered
        // question leaves it); until then, the questions the turn carried,
        // less any he has already tapped here
        ask: (m.acted.status || 'done') === 'done' ? wishlistAskFor(m.acted, inboxItems, st.wishlistAnswered, app) : null,
      } : null,
      proposal: live && m.proposal ? {
        recordId: m.proposal.recordId || null, kind: m.proposal.kind || null,
        title: m.proposal.title, status: m.proposal.status, replaced: !!m.proposal.replaced,
        approve: m.proposal.status === 'pending' ? () => app.resolveVoiceProposal(m.proposal.recordId, true) : null,
        dismiss: m.proposal.status === 'pending' ? () => app.resolveVoiceProposal(m.proposal.recordId, false) : null,
      } : null,
      // THE REST it held for "go on" (src/turnFold.js): a tap says it
      more: live && m.more && !m.moreSaid ? { words: String(m.more).split(/\s+/).filter(Boolean).length, open: () => app.revealHeld(m.at) } : null,
      planReport: live && m.planReport ? {
        status: m.planReport.status,
        walk: () => app.walkThroughPlan(),
        coach: () => app.takePlanToCoach(),
        keep: m.planReport.status === 'open' ? () => app.keepPlanReport(m.planReport.recordId, m.at) : null,
        openInbox: () => app.openCapture(m.planReport.recordId),
      } : null,
      // a question queued for tonight stands until its brief is back in the thread
      research: live && m.research && !(m.research.queued && cameBack(m.research.queueId, chat)) ? {
        status: m.research.status, question: m.research.question,
        title: m.research.title || null, body: m.research.body || null, error: m.research.error || null,
      } : null,
      panel: m.panel || null,
      // THE MAC'S BRIEF PANEL (mockup 108): the Researcher's briefs this
      // answer stood on (the line's own research, or a consult's record), so
      // "Open the brief" opens the real Inbox record; none, no button
      macPanels: who === 'nova' && Array.isArray(m.macPanels) && m.macPanels.length ? m.macPanels : null,
      briefIds: who === 'nova' ? (m.briefIds?.length ? m.briefIds : m.research?.recordId ? [m.research.recordId] : null) : null,
      openBrief: live && who === 'nova' && (m.research?.recordId || m.briefIds?.length) ? () => app.openCapture(m.research?.recordId || m.briefIds[0]) : null,
      // TEXT → LAYOUT (15 Oct): what code filed this capture as, read off the
      // Inbox record behind the receipt (src/filedFlight.js). Display only.
      filed: who === 'nova' ? filedFor(chat, i, inboxItems) : null,
      notice: m.notice ? { label: m.notice.label, why: m.notice.why, undo: () => app.undoChatRoute(m.notice) } : null,
      evidence: m.evidence ? { label: m.evidence.label, open: () => app.openVerdict(m.evidence.kind, m.evidence.of) } : null,
      // THE HOLD MENU (decided 29 Sep: Remember leaves the page for a hold on
      // the line). Remember files through the Inbox capture rail, whose Undo
      // lives on the Inbox record; Play again speaks the line; Copy is local.
      remember: live && who === 'nova' && text ? () => app.rememberFromChat(m.text) : null,
      playAgain: who === 'nova' && text && !demo ? () => app.speakTtsSentence(text) : null,
      // NO ANSWER CAME: the same words and photos again (src/askRetry.js)
      retry: live && retryOf(chat, i, { busy: st.voiceBusy, kept: app.keptAsk }) ? () => app.retryAsk(i) : null,
      // NOT WHAT I SAID (27 Oct 2026): his latest spoken line, for a minute,
      // opens the composer with what Nova heard (App.fixHeard)
      fix: live && who === 'you' && m.heard && !m.corrected && i === lastYouIdx && fixOffered({ at: m.at, now: Date.now() }) ? () => app.fixHeard(m.at) : null,
    };
  });

  // THE STAGE, while he speaks: the panel up now, the others behind it, and
  // his sentence with the spoken words lit. The reply being spoken is the
  // newest line of his; its raw text is what glassSpokenTo measures.
  const glass = v.glass;
  const speaking = !!st.voiceSpeaking;
  let stage = null;
  if (glass && speaking) {
    const beats = st.glassBeats || [];
    const idx = activeBeat(beats, st.glassSpokenTo || 0);
    const lastRaw = [...chat].reverse().find((m) => m.who !== 'you' && m.who !== 'system');
    // a data panel counts its LIGHTS ("2 of 3"), keeps its own key across
    // them (a relight is not a new panel), and names the lit part in words
    // in its finder's hue; the sentence saying it is underlined in that hue
    const lit = glass.hero.lit || null;
    stage = {
      hero: glass.hero, rail: glass.rail, gists: glass.rail.map(gistOf),
      n: glass.n ?? idx + 1, total: glass.total ?? beats.length,
      key: glass.key || beats[idx]?.key || glass.hero.label,
      line: lastRaw ? stageLine(lastRaw.text, st.glassSpokenTo || 0) : null,
      mark: lit ? { name: lit.name, hue: lit.hue } : null,
      finder: glass.hero.finder ? { words: glass.hero.finder, hue: glass.hero.hue } : null,
    };
  }

  // THE BRIEF'S STAGE (7 Oct). The morning brief puts each beat's card on
  // the stage (putCard), not into running glass, so while it speaks the
  // stage shows that card, with the beats already said in the rail behind it.
  if (!stage && speaking && st.stageCard) {
    const lastRaw = [...chat].reverse().find((m) => m.who !== 'you' && m.who !== 'system');
    const rail = (st.stageHistory || []).filter(Boolean).slice(0, 3);
    stage = {
      hero: st.stageCard, rail, gists: rail.map(gistOf),
      n: null, total: null,
      key: `stage:${st.stageCard.label || ''}:${lastRaw?.at ?? ''}`,
      line: lastRaw ? stageLine(lastRaw.text, st.glassSpokenTo || 0) : null,
      mark: null, finder: null,
    };
  }

  const bq = v.briefQueue;
  const nameOf = (k) => tabLabel(k);

  return {
    novaThread: {
      demo, offline,
      lines,
      newestAt: newestAt(chat),
      nameOf,
      lastReplyAt: [...chat].reverse().find((m) => m.who === 'nova' && Number.isFinite(m.at))?.at ?? null,
      busy: !!st.voiceBusy,
      speaking,
      // RED WHEN NOVA PUSHES BACK (4 Oct 2026): the sentence being spoken
      // disagrees with what he proposed. It follows the audio on the clock
      // the subtitles read (a sentence's `stance`), and is the same answer
      // the chrome's novaContest gives (novaThreadFacts.contestOf)
      contest: contestOf(st),
      stage,
      // THE WALL (7 Nov 2026, design/ROSE-STUDY.md): the lookup's own cards
      // (pages and clips code put up before the model spoke) and the query,
      // up from the moment the search returns, through thinking and speaking
      lookup: lookupView(st),
      // asleep (standby, lib/standby.js): the wall clears to the core alone
      standby: !!st.liveStandby?.on,
      engine: st.coreStyle,
      // the close (the morning brief's questions): the Coach-deck card, gold
      // because it waits on his call
      close: bq ? {
        idx: bq.idx, total: bq.total, label: bq.label, question: bq.question,
        yes: () => bq.answer('yes'), no: () => bq.answer('no'), later: () => bq.answer('later'), stop: bq.stop,
      } : null,
      blocked: v.speechBlocked,
      // the document the last reply carries, shown on the stage (replyDocument)
      doc: st.voiceDoc || null,
      // Nova's status and settings: what the classic Station, ⋯ and chips held
      status: {
        answers: demo ? 'Demo replies' : offline ? 'Offline' : 'From your vault, read-only',
        engine: ENGINE_WORDS[v.voiceEngineLabel] || v.voiceEngineLabel,
        engineDetail: v.voiceEngineDetail || '',
        heyNova: v.wakeWordSupported ? { on: !!v.wakeWordOn, set: (on) => v.setWakeWord(on) } : null,
        briefMe: v.briefMe,
        ambient: live && !offline ? () => app.navigate('ambient') : null,
        ritual: v.ritualInvite && v.voiceLive ? { label: v.ritualInvite.kind === 'about-you' ? 'Let Nova learn you · 5 min' : v.ritualInvite.kind === 'morning' ? 'Morning brief' : 'Evening reflection', start: () => v.startRitual(v.ritualInvite.kind) } : null,
        newChat: v.voiceContinuing ? v.newVoiceChat : null,
        undoNewChat: v.voiceChatUndo ? { label: undoLabel(v.voiceChatUndo), run: v.undoNewVoiceChat } : null,
        endBrief: bq ? bq.stop : null,
        settings: () => app.navigate('settings'),
        // WHAT THE TOP BAR HELD (30 Oct 2026, his call: the orb gets the whole
        // screen, so this page draws no top bar). The bar's live dot, its
        // running-work chip and its outbox chip are rows here, behind the
        // page's own › button; its ⚙ is the Settings row above, its ✦ Ask
        // opened this very page, and its wordmark is the tab bar's Home.
        connection: connectionOf(v.statusChip),
        jobs: v.jobTray?.jobs?.length ? { count: v.jobTray.jobs.length, running: v.jobTray.running || 0, open: v.jobTray.toggle } : null,
        outbox: v.outboxCount > 0 ? { count: v.outboxCount, open: v.openOutbox } : null,
      },
      composer: {
        value: st.orbInput || '',
        setTyped: (t) => v.setTypedInputValue(t),
        send: (t) => v.sendOrb(t),
        route: (t) => { const r = v.routePreview?.(t); return r && r.lane !== 'ask' ? { label: r.label, why: r.why } : null; },
        attach: v.attach,
        offline,
        // the newest line got no answer: said above the box as well, because
        // the stage shows only words and answers, never the red line above it
        failed: lines.at(-1)?.retry ? { i: lines.length - 1, text: lines.at(-1).text.replace(/^Error:\s*/, ''), run: lines.at(-1).retry } : null,
      },
      // PROVENANCE SEAM (not built here): what is working for him right now,
      // above the composer. Null until that build fills it; renders nothing.
      bench: null,
      // THE TALK DOOR. On this page the tab bar's Nova button opens THIS
      // page's microphone (audit 05 finding 3: it used to open none). The
      // screen registers its own start, and the button calls it inside the
      // tap, so iOS still sees a gesture.
      registerTalk: (fn) => { app.novaThreadTalk = fn; },
      dockTalk: () => { if (typeof app.novaThreadTalk === 'function') app.novaThreadTalk(); else app.startLiveTalk(); },
      // THE FOCUS DOOR (30 Sep; since 29 Oct it brings him to the stage at
      // the foot of the page, src/NovaStage.jsx): first a tap on the name. The screen registers its own setter here so the
      // dock can bring it up too (his "or if I hold the bottom corner nova
      // icon"). Since 1 Oct the dock's hold does (App.holdNovaCore): a hold
      // from another page waits for this registration, then the core comes
      // up with the microphone open. A no-op when the thread is not mounted.
      registerFocus: (fn) => { app.novaThreadFocus = fn; if (fn) app.consumeNovaHold?.(); },
      enterFocus: () => { if (typeof app.novaThreadFocus === 'function') app.novaThreadFocus(); },
      // (the full-screen Nova's own history entry, 3 Oct, retired 29 Oct: the
      // stage is the foot of this page now, src/NovaStage.jsx)
      micOpen: !!st.voiceScreenMic,
      openCapture: v.openCaptureSheet || null,
      // THE MAC (mockup 108): its capsule rail goes to a page, Esc stops
      // Nova mid-sentence, and the agents asked this turn ride the 'ask' poll
      go: (k) => app.navigate(k),
      stop: () => app.stopSpeaking(),
      // a word back from code when his words moved the glass (src/glassVoice.js)
      // a line code says (a glass receipt, a camera's answer): in the chat as Nova's, so the record and the next model turn see it, and spoken when his voice is on
      sayLine: (t, o) => { if (t) app.sayLine(t, o); },
      // a camera frame attached to the next question ("what am I holding?")
      attachSnapshot: (dataUrl) => app.setState((s) => ({ pendingAttach: [...(s.pendingAttach || []), { name: 'camera.jpg', kind: 'image', dataUrl, thumb: dataUrl }].slice(0, 6) })),
      ask: (t) => v.sendOrb(t),
      see: (body) => app.seeFrame(body),
      recallGlass: (cmd) => app.recallGlass(cmd),
      // his phone as the camera (lib/cameraRelay.js)
      cameraState: () => app.cameraState(),
      cameraFrame: () => app.cameraFrameBlob(),
      beamFrame: (image) => app.beamFrame(image),
      signal: (body) => app.cameraSignal(body),
      signalRead: (role, since) => app.cameraSignalRead(role, since),
      consultLane: 'ask',
      // what the Mac's code-built panels read (src/novaMacFacts.js codePanels):
      // his week, the Inbox records, his calendar; and the proposal's Undo
      // on the inbox rails (only when its record carries undoData)
      week: st.liveTrainOverview?.muscleWeek || null,
      inbox: st.liveInbox?.items || null,
      // a draft's own tick and cross on the Mac stage: the Inbox's approve and
      // discard for that record (App.inboxAction, undoable from the Inbox)
      inboxAct: live ? (id, kind) => app.inboxAction(id, kind) : null,
      calendarEvents: st.liveCalendarRange ?? null,
      // the steps on his Mac (lib/macSteps.js), for the stage's step panel
      macSteps: st.macSteps || [],
      loadCalendar: () => app.loadCalendarRange(),
      undoProposal: live ? (id) => app.undoVoiceProposal(id) : null,
      openRecord: live ? (id) => app.openCapture(id) : null,
      notePanels: (at, panels) => app.noteMacPanels(at, panels),
    },
  };
}

function wishlistAskFor(acted, inboxItems, answered, app) {
  const w = acted?.wishlist;
  if (!w?.recordId) return null;
  const rec = (inboxItems || []).find((r) => r.id === w.recordId);
  if (rec) return rec.status === 'filed' ? wishlistAsk(rec.id, rec.decision?.payload?.questions, app) : null;
  const done = (answered && answered[w.recordId]) || [];
  return wishlistAsk(w.recordId, (w.questions || []).filter((q) => !done.includes(q.field)), app);
}

// the top bar's connection chip, in words and a house hue
const CONNECTION = {
  LIVE: { word: 'Live', hue: 'var(--nv-cy)', pulse: true },
  OFFLINE: { word: 'Offline', hue: 'var(--nv-warn)' },
  'DEMO DATA': { word: 'Demo data', hue: 'var(--nv-gold)' },
  'CONNECTING…': { word: 'Connecting…', hue: 'var(--nv-ink50)' },
};
function connectionOf(chip) {
  if (!chip?.label) return null;
  return CONNECTION[chip.label] || { word: chip.label, hue: 'var(--nv-ink50)' };
}

// the lookup as the stage draws it: null until a search has put something
// on the glass or the server has said it is looking
function lookupView(st) {
  const cards = lookupCards(st.glassVisuals);
  const lk = st.askLookup;
  if (!cards.length && !lk) return null;
  return {
    query: lk?.query || null,
    done: lk ? !!lk.done : true,
    pages: lk?.pages || [],
    searchError: lk?.searchError || null,
    // the id of a past lookup brought back by name (App.recallGlass): the
    // stage folds what was up and brings the recalled board in (mockup 126)
    recalled: lk?.recalled || null,
    cards,
  };
}
