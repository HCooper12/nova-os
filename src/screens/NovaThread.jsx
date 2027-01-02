import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useDictation, reportTurnEnd, useNudge, NUDGE_LINE } from '../useDictation.js';
import { LocalInput } from '../LocalInput.jsx';
import { useContinuation } from '../useContinuation.js';
import { TextAction } from '../Controls.jsx';
import { TypeText } from '../TypeText.jsx';
import { VoicePanel, SourcesPanel } from '../VoicePanels.jsx';
import { SafeVisual } from '../SafeVisual.jsx';
import { GlassSheet } from '../GlassSheet.jsx';
import { StageCard } from '../StageCard.jsx';
import { useLongPress } from '../longPress.js';
import { useKeptTakes, keepTake, dropTake, patchTake } from '../keptTakes.js';
import { stateOf, threadRows, clock, failedLast } from '../novaThreadFacts.js';
import { Ico, Glyph, Stage, Settled, KeptTake, Proposal } from '../NovaThreadParts.jsx';
import { NovaStage } from '../NovaStage.jsx';
import { LazyMount } from '../LazyMount.jsx';
import { NovaMac } from '../NovaMac.jsx';
import { ONE_NOVA_CHROME } from '../novaStageFacts.js';
import { audioLevel } from '../audioLevel.js';
import { CAPTIONS_KEY, captionsOn } from '../novaFocusFacts.js';
import { ACTED_WORDS } from '../conversationSync.js';
import { FiledRows } from '../motion/FiledRows.jsx';
import { AskTaps } from '../QuickCapture.jsx';
import { VoiceAttach } from '../VoiceAttach.jsx';
import { glassCommand, glassSpoken } from '../glassVoice.js';
import { notify } from '../island.js';

// THE NOVA THREAD (29 Sep 2026) — design/mockups/63-redesign-nova-r2.html,
// variation D · Rising, his pick: "The rising option D mock up seems to be the
// way to go. Just add the option for the Nova icon to be the focus of the
// screen if I were to press on the nova name at the top of the screen so then
// it looks similar to the current layout where the Nova icon is the main
// focus." Voice.jsx hands over to this under `summary` only.
//
// The thread IS the page, newest at the foot, and it opens on the first line
// he has not seen. At rest the head is his name and his state in words, and
// no core (30 Sep, his: "The nova icon at the top of the voice screen
// shouldn't be persistent since I have the nova icon at the bottom corner. It
// should only appear if I tap on the nova name…"). The name opens FOCUS,
// since 3 Oct the full-screen Nova (src/NovaFocus.jsx, his pick after mockup
// 68: A's field for his turn, C's stage while they talk, the core in its
// state colours there), its own history entry. › opens his status and
// settings. While he
// speaks the stage rises from under the head as glass over the thread, which
// blurs and dims behind it, and settles into the thread as a card when he
// finishes. One composer.
// The tab bar's Nova button is the one talk control, and on this page it opens
// this page's microphone. Everything drawn comes from valsNovaThread.js;
// nothing here computes a fact or writes a thing except through it.
//
// ONE NOVA (29 Oct 2026, mockup 106 option A, his approval): the thread and
// the full screen are one page now. The stage (src/NovaStage.jsx) is the foot
// of this one scroll and where the page opens: the real core, sky, plate and
// subtitles. The history is above it; scrolling up carries the core to the
// presenter's spot at the top left, which replaced the head. The full screen
// is no longer a history entry of its own (it stays the Briefing's stage).

const SEEN_KEY = 'novaos.threadSeenAt';
const readCaptions = () => { try { return captionsOn(localStorage.getItem(CAPTIONS_KEY)); } catch { return true; } };
const writeCaptions = (on) => { try { localStorage.setItem(CAPTIONS_KEY, on ? 'on' : 'off'); } catch { /* private mode: this visit only */ } };
const readSeen = () => { try { const n = Number(localStorage.getItem(SEEN_KEY)); return Number.isFinite(n) && n > 0 ? n : null; } catch { return null; } };
const writeSeen = (t) => { if (!Number.isFinite(t)) return; try { if ((readSeen() || 0) < t) localStorage.setItem(SEEN_KEY, String(t)); } catch { /* private mode */ } };
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function NovaThread({ v }) {
  const T = v.novaThread;
  const takes = useKeptTakes();
  const rootRef = useRef(null);
  const fieldRef = useRef(null);
  const mainRef = useRef(null);
  const firstPaint = useRef(true);
  // the stage's subtitles, on unless he turned them off (per device)
  const [captions, setCaptions] = useState(readCaptions);
  const toggleCaptions = () => setCaptions((on) => { writeCaptions(!on); return !on; });
  const [statusOpen, setStatusOpen] = useState(false);
  const [held, setHeld] = useState(null);            // { kind: 'line'|'take', i|id, rect }
  const [openBriefs, setOpenBriefs] = useState(() => new Set()); // brief drop-downs he opened
  const [replay, setReplay] = useState(null);        // { panels, idx } — a settled stage shown again
  const [sheet, setSheet] = useState(null);          // { card, originEl }
  const [retrying, setRetrying] = useState(null);    // the take being resent
  const [typingFor, setTypingFor] = useState(null);  // Type it: the take his typed words replace
  const wasAtFoot = useRef(true);

  // ---- the microphone: the classic Voice screen's wiring, plus the take ----
  const inputRef = useRef('');
  inputRef.current = T.composer.value;
  // THE GLASS OBEYS WORDS (7 Nov 2026, src/glassVoice.js): "maximise the
  // chart", "clear the screen", "put the video away" act on the stage here
  // and never reach a model; anything else is sent on as before
  const glassRef = useRef(null);
  const moveGlass = (t) => {
    const glass = glassRef.current;
    if (!glass) return false;
    let cmd = null;
    try { cmd = glassCommand(t, glass.state()); } catch { cmd = null; }
    if (!cmd) return false;   // not a glass command: the words go to Nova (8 Nov: a missing check here threw on EVERY plain sentence)
    // THE HONEST MISS (mockup 126 state 8): nothing moves; his words show,
    // then Nova's few words, said by code as a line of the glass (the stage
    // keeps its board and never takes it for an answer)
    if (cmd.cmd === 'miss') {
      glass.heard?.(t);
      setTimeout(() => T.sayLine?.(cmd.line, { glassLine: true }), 200);
      return true;
    }
    let ran = false;
    try { ran = glass.run(cmd); } catch { ran = false; }
    if (!ran) return false;
    // WHAT HE SAID, SHOWN (mockup 126 state 7): the stage shows his words as
    // one line under the core for a moment, so he sees what was taken
    glass.heard?.(t);
    // the camera's moves answer with their own line, once the Mac has looked
    if (ran && typeof ran.then === 'function') {
      // a recall's line is the glass's own (mockup 126 state 5: "It's up."):
      // no island, and the stage keeps the board it brought back
      if (cmd.cmd === 'recall') { ran.then((line) => { if (line) T.sayLine?.(line, { glassLine: true }); }).catch(() => {}); return true; }
      ran.then((line) => { if (line) { notify({ id: 'glass-move', title: 'NOVA', message: line, tone: 'nova', duration: 2600 }); T.sayLine?.(line); } }).catch(() => {});
      return true;
    }
    // A MOVE THE SCREEN SHOWS IS SILENT (mockup 126): no receipt spoken, no
    // island notice, so the stage never turns to speaking or re-deals for it
    const line = glassSpoken(cmd);
    if (line) { notify({ id: 'glass-move', title: 'SCREEN', message: line, tone: 'nova', duration: 1800 }); T.sayLine?.(line); }
    return true;
  };
  const sendRef = useRef(v.sendOrb);
  sendRef.current = (t) => { if (!moveGlass(t)) v.sendOrb(t); };
  // dev-only: the instruments send words the way his voice does (through
  // the glass first), never a production path
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    window.__novaSay = (t) => sendRef.current(t);
    // what the glass grammar sees, and what it would do with a sentence
    window.__novaGlass = (t) => { const g = glassRef.current; const st = g ? g.state() : null; return { state: st, cmd: st && t ? glassCommand(t, st) : null }; };
    window.__novaMove = (t) => { try { return moveGlass(t); } catch (e) { return `threw: ${e.message}`; } };
  }
  // a tap on a mic that has heard nothing keeps listening and says so
  const [nudged, nudge] = useNudge();
  // KEEP GOING (27 Oct 2026): the mic stays open after a spoken send for
  // "...oh, and also" (src/useContinuation.js)
  const cont = useContinuation(v);
  const dict = useDictation(
    () => v.takeVoiceSeed(),
    (text) => { inputRef.current = text; v.setOrbInputValue(text); },
    (said) => {
      const t = String(said ?? inputRef.current ?? '').trim();
      if (cont.ended(t)) return;   // a continuation turn: it joined the last one, or went nowhere
      if (t) { sendRef.current(t); cont.opened(); } else v.notifyEmptyListen();
    },
    {
      holdMs: v.voiceHoldMs,
      leadMs: v.voiceLeadMs,
      onError: (err) => v.dictationError(err),
      onTurnEnd: (info) => { v.noteTurnHeard?.(info.heard); reportTurnEnd('voice', v.voiceHold, info); },
      onNudge: nudge,
      // KEPT, NOT LOST (decided 29 Sep): a recording the Mac could not write
      // down stays in the thread as his own bubble, and Try again resends it
      keepFailed: true,
      onKept: (raw) => keepTake(raw),
      // STILL TALKING? the question Nova just asked shapes what "unfinished" is
      getAsked: () => v.lastNovaQuestion?.() || '',
      // his voice in the continuation window claims the turn (Nova falls quiet)
      onSound: cont.sound,
      // the stream stays warm between turns while the conversation runs (src/warmMic.js)
      keepMic: () => v.micConversation?.(),
      // his voice over Nova's, heard by Nova's own ears on the iPhone (src/bargeListen.js)
      bargeListen: v.bargeIn,
    },
  );
  cont.dictRef.current = dict;
  const dictRef = useRef(dict);
  dictRef.current = dict;
  useEffect(() => { v.reportScreenMic?.(dict.on); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dict.on]);
  useEffect(() => () => v.reportScreenMic?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  // "Writing it down" is thinking app-wide too (the tab bar's Nova, Home's core)
  useEffect(() => { v.reportHearing?.('screen', dict.hearing || !!retrying); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [dict.hearing, retrying]);
  useEffect(() => () => v.reportHearing?.('screen', false), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // a continuation mic still open when Nova hands the turn back simply
    // becomes his next turn
    if (v.voiceAutoListenTick > 0 && cont.handBack()) { v.consumeReplyListen?.(); return; }
    if (v.voiceAutoListenTick > 0 && (v.convMode || v.replyListen) && !v.convPaused && dictRef.current.supported && !dictRef.current.on) {
      v.stopSpeaking();
      dictRef.current.toggle({ trigger: v.convMode ? 'auto' : 'reply-window' });
      v.consumeReplyListen?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v.voiceAutoListenTick]);

  // one gesture, everything it needs (as the classic core): unlock audio
  // inside the tap, stop him mid-sentence, open the mic in conversation mode
  const startTalking = () => {
    v.primeSpeech();
    if (dictRef.current.on) { dictRef.current.toggle(); return; }
    v.stopSpeaking();
    v.resumeConv();
    if (!v.convMode) v.toggleConvMode(); else dictRef.current.toggle();
  };
  const talkRef = useRef(startTalking);
  talkRef.current = startTalking;
  // the tab bar's Nova button calls this inside its own tap
  useEffect(() => {
    T.registerTalk(() => talkRef.current());
    return () => T.registerTalk(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // THE DOOR TO THE STAGE (30 Sep, the focus door; since 29 Oct the stage at
  // the foot of this page): the dock's hold (App.holdNovaCore →
  // consumeNovaHold) brings him to the stage, then opens the microphone
  // through the talk registered just above, so the order matters.
  const stageApi = useRef(null);
  useEffect(() => {
    T.registerFocus(() => stageApi.current?.toStage(true));
    return () => T.registerFocus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- the state, once, in words and a shape ----
  const failed = failedLast(T.lines, takes);
  const S = stateOf({
    listening: dict.on, blind: dict.blind, hearing: dict.hearing || !!retrying,
    busy: T.busy, speaking: T.speaking, offline: T.offline, demo: T.demo, failed, lastReplyAt: T.lastReplyAt,
  });

  // ---- the replay of a settled stage (the live one docks on the stage's
  // plate now, src/NovaStage.jsx); it rises under the presenter's spot
  useEffect(() => {
    if (!replay) return undefined;
    const iv = setTimeout(() => {
      setReplay((r) => (r && r.idx + 1 < r.panels.length ? { ...r, idx: r.idx + 1 } : null));
    }, 3200);
    return () => clearTimeout(iv);
  }, [replay]);
  // a replayed light carries the words that named it (kept on the snapshot)
  // and keeps its panel's key, so stepping through the lights relights one
  // panel rather than raising it again
  const replayHero = replay ? replay.panels[replay.idx] : null;
  const replayStage = replay ? {
    hero: replayHero, n: replay.idx + 1, total: replay.panels.length,
    key: replayHero?.hostKey ? `replay:${replayHero.hostKey}` : `replay:${replay.idx}`,
    line: replayHero?.said ? { lit: replayHero.said, later: '' } : null,
    mark: replayHero?.lit ? { name: replayHero.lit.name, hue: replayHero.lit.hue } : null,
    finder: replayHero?.finder ? { words: replayHero.finder, hue: replayHero.hue } : null,
  } : null;
  const shown = replayStage;
  // leaving: the stage that just ended is held one beat longer, fading up
  // into the head, so the card that settles into the thread reads as it
  const [leaving, setLeaving] = useState(null);
  const lastShown = useRef(null);
  useEffect(() => {
    if (shown) { lastShown.current = shown; return undefined; }
    if (!lastShown.current || reduced()) { lastShown.current = null; return undefined; }
    setLeaving(lastShown.current);
    lastShown.current = null;
    const id = setTimeout(() => setLeaving(null), 220);
    return () => clearTimeout(id);
  }, [shown]);

  // ---- the rows ----
  const tk = useMemo(() => takes.map((t) => ({ ...t, time: clock(t.at) })), [takes]);
  // what he had seen when he opened the page decides what folds and where
  // it opens; read once, so a line he reads now does not fold under him
  const seenAtOpen = useMemo(() => readSeen(), []);
  const rows = useMemo(() => threadRows(T.lines, { takes: tk, nameOf: T.nameOf, seenAt: seenAtOpen }), [T.lines, tk, T.nameOf, seenAtOpen]);

  // at the foot of the one scroll (where the stage is). effa24a3 removed this
  // and left its caller: a ReferenceError on every scroll frame (31 Oct)
  const atFoot = () => { const m = mainRef.current; return !m || m.scrollHeight - m.scrollTop - m.clientHeight < 96; };

  // ---- opening: on the stage, the foot of the one scroll (NovaStage puts
  // it there and keeps it there while the history grows above it)
  useLayoutEffect(() => {
    mainRef.current = rootRef.current?.closest('main') || null;
    firstPaint.current = false;
    wasAtFoot.current = true;
  }, []);
  // a new line lands at the foot while he is there: stay with it (never on
  // the first paint, which the opening above has already placed)
  useEffect(() => {
    const m = mainRef.current;
    if (!m) return undefined;
    // looked at once a frame at most, and "seen" written once per newest line,
    // not on every scroll event while he is at the foot (the 4 Oct lag survey)
    let pending = 0;
    let written = null;
    const check = () => {
      pending = 0;
      wasAtFoot.current = atFoot();
      if (wasAtFoot.current && written !== T.newestAt) { writeSeen(T.newestAt); written = T.newestAt; }
    };
    const onScroll = () => { if (!pending) pending = requestAnimationFrame(check); };
    m.addEventListener('scroll', onScroll, { passive: true });
    return () => { m.removeEventListener('scroll', onScroll); cancelAnimationFrame(pending); };
  }, [T.newestAt]);
  useEffect(() => () => { if (wasAtFoot.current) writeSeen(T.newestAt); }, [T.newestAt]);

  // ---- the kept recording: Try again, Type it ----
  const retry = async (t) => {
    if (retrying) return;
    setRetrying(t.id);
    const r = await dictRef.current.resend(t);
    setRetrying(null);
    if (r.ok) dropTake(t.id);
    else if (r.reason !== 'busy' && r.reason !== 'gone') patchTake(t.id, { reason: r.reason, tries: (t.tries || 1) + 1 });
  };
  const typeIt = (t) => { setTypingFor(t.id); requestAnimationFrame(() => fieldRef.current?.focus()); };
  const send = (text) => {
    const words = String(text ?? T.composer.value ?? '').trim();
    if (!words && !(T.composer.attach?.pending || []).length) return;
    if (words && moveGlass(words)) { T.composer.setTyped?.(''); return; }
    T.composer.send(text);
    // his typed words replace the recording he chose to type out
    if (typingFor) { dropTake(typingFor); setTypingFor(null); }
  };

  const openSheet = (card, originEl) => { if (card) setSheet({ card, originEl }); };
  const lineAt = (i) => T.lines[i];

  // ---- the hold menu ----
  const holdLine = (i) => ({ target }) => {
    const m = lineAt(i);
    if (!m || m.who !== 'nova' || !m.text) return;
    setHeld({ kind: 'line', i, rect: target.getBoundingClientRect() });
  };
  const holdTake = (id) => ({ target }) => setHeld({ kind: 'take', id, rect: target.getBoundingClientRect() });

  // THE MAC (1 Nov 2026, mockup 108, approved): at desktop width the page is
  // one window-sized stage with the history in a drawer (src/NovaMac.jsx);
  // the phone below is untouched. The drawer draws the same lines as the
  // thread, with a settled answer's panels as thumbs and "Replay with the glass".
  if (!v.isMobile) {
    const history = ({ settledAs }) => (
      <>
        {rows.length === 0 && !T.busy && (
          <p className="nv-nt-empty">Ask about anything in your vault: training, fuel, notes, the week. Answers come from what is actually written.</p>
        )}
        {rows.map((r) => {
          if (r.type === 'day') return <span key={r.key} className="nv-nt-day">{r.text}</span>;
          if (r.type === 'door') return <span key={r.key} className="nv-nt-day door"><Ico name="nova" />{r.text}</span>;
          if (r.type === 'fold') {
            return r.items.map((i) => <Line key={`${r.key}:${i}`} i={i} m={lineAt(i)} fresh={false} onHold={holdLine(i)} onOpen={openSheet} onReplay={() => {}} settledAs={settledAs} />);
          }
          if (r.type === 'take') {
            const t = tk.find((x) => x.id === r.id);
            if (!t) return null;
            return <TakeRow key={r.key} t={t} busy={retrying === t.id} onRetry={() => retry(t)} onType={() => typeIt(t)} onHold={holdTake(t.id)} />;
          }
          return <Line key={r.key} i={r.i} m={lineAt(r.i)} fresh={false} onHold={holdLine(r.i)} onOpen={openSheet} onReplay={() => {}} settledAs={settledAs} />;
        })}
      </>
    );
    return (
      <div ref={rootRef} className="nv-nt nv-nt-mac" data-screen-label="Voice">
        <VoiceAttach a={v.voiceAttach} where="mac" />
        <NovaMac T={T} S={S} dict={dict} onTalk={startTalking} onSend={send} fieldRef={fieldRef} captions={captions} history={history} glassRef={glassRef}
          onStatus={ONE_NOVA_CHROME.status ? () => setStatusOpen(true) : null} />
        {statusOpen && <StatusSheet T={T} dict={dict} S={S} captions={captions} onCaptions={toggleCaptions} onClose={() => setStatusOpen(false)} />}
        {held && <HoldMenu held={held} T={T} takes={tk} onClose={() => setHeld(null)} onReplay={() => setHeld(null)} />}
        {sheet && (
          <GlassSheet originEl={sheet.originEl} onClose={() => setSheet(null)} label={sheet.card.label || 'Panel'}>
            <div className="nv-nt-sheetbody"><StageCard card={sheet.card} face="summary" /></div>
          </GlassSheet>
        )}
      </div>
    );
  }

  return (
    <div ref={rootRef} className={`nv-nt${v.isMobile ? ' mob' : ''}`} data-screen-label="Voice" data-tabbar={ONE_NOVA_CHROME.tabBar ? '1' : '0'}>
      {/* A REPLAYED STAGE rises under the presenter's spot over the history,
          which steps back behind it (30 Sep, his: "the background should be
          blurred so the amount of visible information on screen is
          focused"); a tap on the dim tucks it, as ⌃ does. A zero-height
          sticky rail pins it without taking room in the thread. */}
      {(shown || leaving) && (
        <div className={`nv-nt-stagedim${!shown ? ' leaving' : ''}`} aria-hidden="true" onClick={() => setReplay(null)} />
      )}
      <div className="nv-nt-stagerail">
        {shown && <Stage s={shown} replay onOpen={openSheet} onTuck={() => setReplay(null)} />}
        {!shown && leaving && <Stage s={leaving} leaving onOpen={() => {}} onTuck={() => {}} />}
      </div>

      <VoiceAttach a={v.voiceAttach} where="mob" />
      <div className="nv-nt-thread">
        {rows.length === 0 && !T.busy && (
          <p className="nv-nt-empty">Ask about anything in your vault: training, fuel, notes, the week. Answers come from what is actually written.</p>
        )}
        {rows.map((r) => {
          if (r.type === 'day') return <span key={r.key} className="nv-nt-day">{r.text}</span>;
          if (r.type === 'door') return <span key={r.key} className="nv-nt-day door"><Ico name="nova" />{r.text}</span>;
          if (r.type === 'fold') {
            // the brief still running stays open; a finished one folds away
            const live = r === rows[rows.length - 1] && (T.speaking || T.busy);
            const open = live || openBriefs.has(r.key);
            return (
              <div key={r.key} className={`nv-nt-brief ${r.kind}${open ? ' open' : ''}`}>
                <button type="button" className="nv-nt-briefhead" aria-expanded={open}
                  onClick={() => setOpenBriefs((o) => { const n = new Set(o); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })}>
                  <Ico name={r.kind === 'brief' ? 'sun' : 'nova'} />
                  <span className="t"><b>{r.title}</b>{r.date && <span>{r.date}</span>}</span>
                  <span className="n">{r.items.length} {r.kind === 'brief' ? (r.items.length === 1 ? 'beat' : 'beats') : (r.items.length === 1 ? 'message' : 'messages')}</span>
                  <Ico name="chev" className="nv-nt-briefchev" />
                </button>
                <div className="nv-nt-briefbody"><div>
                  {open && r.items.map((i) => (
                    <Line key={`${r.key}:${i}`} i={i} m={lineAt(i)} fresh={false} onHold={holdLine(i)} onOpen={openSheet}
                      onReplay={(panels) => setReplay({ panels, idx: 0 })} />
                  ))}
                </div></div>
              </div>
            );
          }
          if (r.type === 'take') {
            const t = tk.find((x) => x.id === r.id);
            if (!t) return null;
            return <TakeRow key={r.key} t={t} busy={retrying === t.id} onRetry={() => retry(t)} onType={() => typeIt(t)} onHold={holdTake(t.id)} />;
          }
          return <Line key={r.key} i={r.i} m={lineAt(r.i)} fresh={!firstPaint.current} onHold={holdLine(r.i)} onOpen={openSheet}
            onReplay={(panels) => setReplay({ panels, idx: 0 })} />;
        })}
        {T.busy && !T.lines.some((m) => m.streaming) && (
          <div className="nv-nt-think" role="status">
            <span className="nv-nt-meta"><Glyph k="thinking" />Reading your vault</span>
            <span className="nv-nt-skel" style={{ width: '92%' }} /><span className="nv-nt-skel" style={{ width: '64%' }} />
          </div>
        )}
        {T.offline && (
          <div className="nv-nt-offl" role="status">
            <Ico name="cloudoff" />
            <span><b>Offline</b><span>Nova answers from your Mac, and it isn’t reachable. The thread above is what this phone last had.</span></span>
          </div>
        )}
      </div>

      {/* PROVENANCE SEAM (not built here): the bench over the composer */}
      {T.bench && <div className="nv-nt-bench" data-seam="bench" />}

      {T.blocked && (
        <div className="nv-nt-strip" role="alert">
          <button type="button" className="pb" onClick={T.blocked.replay} aria-label="Play what Nova said"><Ico name="play" /></button>
          <span className="sx"><b>Tap to hear</b>{T.blocked.message}</span>
          {T.blocked.dismiss && <button type="button" className="x" onClick={T.blocked.dismiss} aria-label="Dismiss"><Ico name="x" /></button>}
        </div>
      )}

      {/* THE STAGE: the foot of this same scroll, where the page opens. The
          brief's question (gold, it waits on his call) sits on it in place of
          the last exchange, where he is, not up in the history. */}
      <NovaStage T={T} S={S} dict={dict} onTalk={startTalking} onOpen={openSheet} chrome={ONE_NOVA_CHROME} glassRef={glassRef}
        onStatus={() => setStatusOpen(true)} captions={captions} apiRef={stageApi}
        close={T.close ? <CloseCard c={T.close} onTalk={startTalking} /> : null} />

      <Composer T={T} dict={dict} fieldRef={fieldRef} onSend={send} onTalk={startTalking} attach={ONE_NOVA_CHROME.attach} typingFor={typingFor} nudged={nudged} continuing={cont.continuing} />

      {statusOpen && <StatusSheet T={T} dict={dict} S={S} captions={captions} onCaptions={toggleCaptions} onClose={() => setStatusOpen(false)} />}
      {held && <HoldMenu held={held} T={T} takes={tk} onClose={() => setHeld(null)}
        onReplay={(panels) => { setHeld(null); setReplay({ panels, idx: 0 }); }} />}
      {sheet && (
        <GlassSheet originEl={sheet.originEl} onClose={() => setSheet(null)} label={sheet.card.label || 'Panel'}>
          <div className="nv-nt-sheetbody"><StageCard card={sheet.card} face="summary" /></div>
        </GlassSheet>
      )}
    </div>
  );
}

// ------------------------------------------------------------ a line --

// his sentence a capture came from, for the words that fly out of it
const youLine = (j) => document.querySelector(`.nv-nt-you[data-line="${j}"]`);

// exported for a project page's thread (Projects T7): the same lines, never a copy
export function Line({ i, m, fresh, onHold, onOpen, onReplay, settledAs = null }) {
  const lp = useLongPress(m?.who === 'nova' && m.text ? onHold : null);
  if (!m) return null;
  const meta = [m.time, m.where].filter(Boolean).join(' · ');
  if (m.who === 'you') {
    return (
      <>
        {m.attached?.length > 0 && (
          <div className="nv-nt-thumbs" data-line={i}>
            {m.attached.map((a, k) => (a.thumb ? <img key={k} src={a.thumb} alt="" /> : <span key={k} className="vid">{a.kind === 'file' ? 'File' : 'Video'} · {a.name}</span>))}
          </div>
        )}
        <div className={`nv-nt-you${fresh ? ' in' : ''}`} data-line={i}>{m.text}</div>
        {meta && <span className="nv-nt-meta r">{meta}</span>}
        {/* NOT WHAT I SAID (27 Oct 2026): his latest spoken line, for a minute */}
        {m.fix && <TextAction compact tone="quiet" onClick={m.fix} title="Put right what Nova heard and send it again" style={{ alignSelf: 'flex-end' }}>Not what I said</TextAction>}
      </>
    );
  }
  if (m.who === 'system') {
    return (
      <div className="nv-nt-fail slim" role="alert" data-line={i}>
        <span className="bang" aria-hidden="true"><Ico name="bang" /></span>
        <span><span>{m.text}</span>{meta && <span className="nv-nt-meta">{meta}</span>}</span>
        {m.retry && <div className="nv-nt-btnrow"><button type="button" className="nv-nt-qbtn" onClick={m.retry}><Ico name="retry" />Retry</button></div>}
      </div>
    );
  }
  return (
    <>
      <div className={`nv-nt-nova${fresh ? ' in' : ''}`} data-line={i} {...lp}>
        {m.agent && <span className="nv-nt-agent">{m.agent}</span>}
        {/* PROVENANCE SEAM (not built here): renders only when a row carries by/from */}
        {m.byline && <span className="nv-nt-by" data-seam="byline">{[m.byline.by, m.byline.from, m.byline.using].filter(Boolean).join(' · ')}</span>}
        <div className="nv-nt-say"><TypeText text={m.text} active={m.typing} /></div>
      </div>
      {meta && !m.streaming && <span className="nv-nt-meta">{meta}</span>}
      {/* the phone's history waits to draw a line's heavy parts until he
          scrolls near them (src/LazyMount.jsx): the brief's real instruments
          mounting out of sight dropped frames on the stage (10 Nov) */}
      {m.panel && (settledAs
        ? <SafeVisual what={`panel:${m.panel.type}`} resetKey={m.at}><div className="nv-nt-vpanel"><VoicePanel panel={m.panel} /></div></SafeVisual>
        : <LazyMount id={`p:${m.at}`} at={m.at}><SafeVisual what={`panel:${m.panel.type}`} resetKey={m.at}><div className="nv-nt-vpanel"><VoicePanel panel={m.panel} /></div></SafeVisual></LazyMount>)}
      {settledAs ? ((m.settled || m.macPanels) && settledAs(m.settled, m)) : (m.settled && <LazyMount id={`s:${m.at}`} at={m.at}><Settled st={m.settled} time={m.time} onOpen={onOpen} onReplay={() => onReplay(m.settled.panels)} /></LazyMount>)}
      {m.notice && (
        <p className="nv-nt-routed">Started as {m.notice.label.toLowerCase()}: {m.notice.why}
          <button type="button" onClick={m.notice.undo}>Just answer it</button></p>
      )}
      {m.evidence && (
        <button type="button" className="nv-nt-erow" onClick={m.evidence.open}>
          <Ico name="chart" /><span className="t">{m.evidence.label}</span><span className="s">Evidence <Ico name="right" /></span>
        </button>
      )}
      {m.more && (
        <button type="button" className="nv-nt-erow nv-nt-more" onClick={m.more.open} aria-label={`The rest of this answer, ${m.more.words} words`}>
          <Ico name="downc" /><span className="t">The rest</span><span className="s">{m.more.words} words · or say “go on”</span>
        </button>
      )}
      {m.research && <Research r={m.research} at={m.at} />}
      {m.acted && (
        <Receipt a={m.acted} />
      )}
      {/* a Wishlist add's one open question, the same taps as Quick Capture */}
      {m.acted?.ask && <div className="nv-nt-ask"><AskTaps ask={m.acted.ask} /></div>}
      {m.filed && <FiledRows f={m.filed} source={youLine} />}
      {m.proposal && <Proposal p={m.proposal} />}
      {m.planReport && <PlanReport r={m.planReport} time={m.time} />}
    </>
  );
}

function TakeRow({ t, busy, onRetry, onType, onHold }) {
  const lp = useLongPress(onHold);
  return <KeptTake t={t} busy={busy} onRetry={onRetry} onType={onType} onHold={lp} />;
}

// THE RECEIPT TELLS THE TRUTH ABOUT WHEN (2 Jan 2027, his yes). A job that has
// only begun wears the working ring and says "Started"; the ring becomes the
// tick when its result is back in this thread (src/conversationSync.js
// jobState). The tick springs in only if he sees it happen.
function Receipt({ a }) {
  const undone = a.status === 'undone';
  const job = undone ? 'done' : a.job || 'done';
  const ticked = job === 'done' || job === 'landed';
  const was = useRef(ticked);
  const [pop, setPop] = useState(false);
  useEffect(() => { if (ticked && !was.current) setPop(true); was.current = ticked; }, [ticked]);
  return (
    <div className={`nv-nt-receipt${a.review ? ' two' : ''}`} data-job={job}>
      {ticked ? <span className={`ok${pop ? ' pop' : ''}`}><Ico name="check" /></span>
        : job === 'started' ? <span className="spin" aria-hidden="true" />
          : <span className={`ok ${job}`}><Ico name={job === 'queued' ? 'moon' : 'bang'} /></span>}
      <span className="rx"><b>{a.title}</b><span>{undone ? 'Undone' : a.review ? 'Ready for your review' : `${ACTED_WORDS[job]}${a.undo ? ' · Undo lives here and in the Inbox' : ''}`}</span></span>
      {a.review && <button type="button" className="nv-nt-undo go" onClick={a.review}>Review</button>}
      {a.undo ? <button type="button" className="nv-nt-undo" onClick={a.undo}>Undo</button> : <span />}
    </div>
  );
}

function Research({ r, at }) {
  if (r.status === 'done') return <SafeVisual what="sources" resetKey={at}><div className="nv-nt-vpanel"><SourcesPanel r={r} /></div></SafeVisual>;
  if (r.status === 'error') {
    return <div className="nv-nt-fail slim" role="alert"><span className="bang" aria-hidden="true"><Ico name="bang" /></span><span><b>Research didn’t complete</b><span>{r.error || 'The Inbox has the record.'}</span></span></div>;
  }
  return (
    <div className="nv-nt-job" role="status">
      {r.status === 'running' ? <span className="spin" aria-hidden="true" /> : <Ico name="moon" />}
      <span className="rx"><b>{r.status === 'running' ? 'Researching' : 'Queued for tonight'}{r.question ? `: ${r.question}` : ''}</b>
        <span>{r.status === 'running' ? 'lands here and in your Inbox' : 'the brief comes back here by morning'}</span></span>
    </div>
  );
}

function PlanReport({ r, time }) {
  if (r.status === 'error') {
    return <div className="nv-nt-fail slim" role="alert"><span className="bang" aria-hidden="true"><Ico name="bang" /></span><span><b>The plan didn’t finish</b><span>The Inbox has what came back.</span></span>
      <div className="nv-nt-btnrow"><button type="button" className="nv-nt-qbtn" onClick={r.openInbox}>Open Inbox</button></div></div>;
  }
  return (
    <div className="nv-sum-card nv-nt-report">
      <span className="nv-nt-meta">Your plan came back{time ? ` · ${time}` : ''}</span>
      <div className="nv-nt-btnrow">
        <button type="button" className="nv-nt-qbtn" onClick={r.walk}>Walk me through it</button>
        <button type="button" className="nv-nt-qbtn" onClick={r.coach}>To the Coach</button>
        {r.status === 'kept' ? <span className="nv-nt-meta"><Ico name="check" />Kept in your vault</span>
          : <button type="button" className="nv-nt-qbtn" onClick={r.keep} disabled={!r.keep}>{r.status === 'keeping' ? 'Keeping…' : 'Keep in vault'}</button>}
      </div>
    </div>
  );
}

// THE CLOSE: the brief's live question, the Coach deck's card, gold because
// it waits on his call. Talk opens the mic; a spoken yes, no or later files it.
function CloseCard({ c, onTalk }) {
  return (
    <div className="nv-nt-decide" role="group" aria-label="Waiting on you">
      <div className="dk"><span>Waiting on you</span><span className="n">{c.idx} of {c.total}</span></div>
      {c.label && <span className="nv-nt-meta">{c.label}</span>}
      <p className="say">{c.question}</p>
      <div className="answer">
        <button type="button" className="yes" onClick={c.yes}><Ico name="check" />Yes</button>
        <button type="button" className="q" onClick={c.later}>Later</button>
        <button type="button" className="q" onClick={onTalk}><Ico name="mic" />Talk</button>
        <button type="button" className="no" onClick={c.no} aria-label="No"><Ico name="x" /></button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ composer --

// THE LISTENING WAVE (mockup 106's .meter): 26 violet bars, tallest in the
// middle, each breathing with his real voice level (audioLevel: his mic on
// every engine that has one); with no level, they lie low and still
function StageMeter() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced()) return undefined;
    const bars = [...el.children];
    const n = bars.length;
    let raf = 0;
    const loop = (now) => {
      const lvl = Math.min(1, audioLevel());
      for (let i = 0; i < n; i++) {
        const c = 1 - Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
        const v = Math.max(0.1, Math.min(1, 0.1 + lvl * 3.2 * (0.35 + 0.65 * c) * (0.65 + 0.35 * Math.sin(now / 90 + i * 1.7))));
        bars[i].style.transform = `scaleY(${v.toFixed(3)})`;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div ref={ref} className="nv-nt-wave" role="img" aria-label="Your voice, live">{Array.from({ length: 26 }, (_, i) => <i key={i} />)}</div>;
}

// NO ANSWER CAME, SAID WHERE HE IS LOOKING (26 Dec 2026). The failed line is up
// in the history; from the stage a failure showed as nothing at all. The same
// card stands above the box until that line itself is on screen.
function FailedAsk({ f }) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = document.querySelector(`.nv-nt-fail[data-line="${f.i}"]`);
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [f.i]);
  if (seen) return null;
  return (
    <div className="nv-nt-fail slim atbox" role="status">
      <span className="bang" aria-hidden="true"><Ico name="bang" /></span>
      <span><b>No answer came</b><span>{f.text}</span></span>
      <button type="button" className="nv-nt-qbtn" onClick={f.run}><Ico name="retry" />Retry</button>
    </div>
  );
}

// THE COMPOSER, as mockup 106: at rest "Type, or hold to talk" and the round
// mic; listening, "× Type", his voice as a wave and the violet "Send now",
// the whole bar outlined in violet. The + (attach) is a switch he kept.
function Composer({ T, dict, fieldRef, onSend, onTalk, attach = true, typingFor, nudged = false, continuing = false }) {
  const C = T.composer;
  const [text, setText] = useState(C.value);
  useEffect(() => { setText(C.value); }, [C.value]);
  const route = text.trim() ? C.route(text) : null;
  const pending = C.attach?.pending || [];
  const canSend = !!(text.trim() || pending.length);
  const note = dict.on ? (nudged ? NUDGE_LINE : dict.extended ? 'Still listening, go on' : continuing ? 'Add to that, or wait' : '') : '';
  return (
    <div className={`nv-nt-composer${dict.on ? ' listening' : ''}${C.offline ? ' off' : ''}`}>
      {/* a tap before he has said anything keeps the mic open; a second ends it */}
      <span className="nv-nt-cnote" role="status" aria-live="polite">{note}</span>
      {!dict.on && C.failed && <FailedAsk f={C.failed} />}
      {!dict.on && pending.length > 0 && (
        <div className="nv-nt-pending">
          {pending.map((p, i) => (
            <span key={i} className="nv-nt-att">
              {p.thumb ? <img src={p.thumb} alt="" /> : <span className="vid">{p.kind === 'file' ? 'File' : 'Video'}</span>}
              <button type="button" onClick={p.remove} aria-label={`Remove ${p.name || 'this attachment'}`}><Ico name="x" /></button>
            </span>
          ))}
          <span className="nv-nt-meta">rides with your next question</span>
        </div>
      )}
      {dict.on ? (
        <div className="nv-nt-bar listen">
          {/* TYPE INSTEAD (29 Oct 2026, his words: "there doesn't seem to be a
              way to cancel the automatic listening without waiting for it to
              fail"). The hold opens the mic; this closes it with nothing sent
              and puts the keyboard up inside the same tap (iOS raises it only
              from a gesture, so the field is rendered before focus). */}
          <button type="button" className="nv-nt-type" aria-label="Stop listening and type instead"
            onClick={() => { flushSync(() => dict.abandon()); fieldRef.current?.focus(); }}>
            <Ico name="x" />Type
          </button>
          <StageMeter />
          <button type="button" className="nv-nt-stop" onClick={dict.toggle}>Send now</button>
        </div>
      ) : (
        <div className="nv-nt-bar">
          {attach && (
            <label className="nv-nt-plus" aria-label="Attach a photo, a video or a file">
              <Ico name="plus" />
              <input type="file" accept="image/*,video/*,application/pdf,text/plain,text/markdown,text/csv,.pdf,.txt,.md,.csv" multiple disabled={!C.attach || C.attach.busy || C.offline}
                onChange={(e) => { C.attach?.pick(e.target.files); e.target.value = ''; }} />
            </label>
          )}
          {/* the route label and the field share one box: it names where the
              words will go, beside the words (audit finding 2) */}
          <div className="nv-nt-field">
            {route && <span className="nv-nt-route" title={route.why}>→ {route.label}</span>}
            <LocalInput ref={fieldRef} value={C.value} data-orb-composer=""
              onChange={(t) => { setText(t); C.setTyped(t); }}
              onSubmit={(t) => onSend(t)}
              onInput={(e) => setText(e.target.value)}
              autoCorrect="on" autoCapitalize="sentences" spellCheck enterKeyHint="send"
              disabled={C.offline}
              aria-label="Message Nova"
              placeholder={C.offline ? 'Reconnect to ask Nova' : typingFor ? 'Type what you said' : pending.length ? 'Ask about what you attached' : 'Ask Nova'} />
          </div>
          {canSend ? (
            <button type="button" className="nv-nt-send" onClick={() => onSend(fieldRef.current?.value ?? text)} aria-label="Send"><Ico name="up" /></button>
          ) : (
            <button type="button" className="nv-nt-mic" onClick={onTalk} disabled={!dict.supported || C.offline} aria-label="Talk to Nova"><Ico name="mic" /></button>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------ status and settings --

// What the classic Station, ⋯ and chips held: status first (answers, voice,
// microphone), then the switches and the doors. An aria-modal root that
// closes on its own backdrop, so the back swipe can take it.
function StatusSheet({ T, dict, S, captions, onCaptions, onClose }) {
  const s = T.status;
  const mic = !dict.supported ? 'Not available here' : dict.on ? 'Listening' : dict.hearing ? 'Writing it down' : 'Ready';
  const go = (fn) => () => { onClose(); fn?.(); };
  return (
    <div role="dialog" aria-modal="true" aria-label="Nova: status and settings" className="nv-nt-sheetroot" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 100 }}>
      <div className="nv-nt-sheet" data-sheet="" onClick={(e) => e.stopPropagation()}>
        <span className="grab" aria-hidden="true" />
        <div className="nv-nt-shead">
          <b>Nova</b>
          <span><Glyph k={S.key} />{S.word}</span>
          <button type="button" className="nv-nt-tuck" data-edge-close onClick={onClose} aria-label="Close"><Ico name="x" /></button>
        </div>
        <div className="nv-nt-group">
          {s.connection && (
            <div className="nv-nt-stat"><span>Your Mac</span>
              <b className="nv-nt-conn" style={{ '--h': s.connection.hue }}><i data-pulse={s.connection.pulse ? '1' : undefined} aria-hidden="true" />{s.connection.word}</b></div>
          )}
          <div className="nv-nt-stat"><span>Answers</span><b>{s.answers}</b></div>
          <div className="nv-nt-stat"><span>Voice</span><b>{s.engine}</b></div>
          {s.engineDetail && <p className="nv-nt-note">{s.engineDetail}</p>}
          <div className="nv-nt-stat"><span>Microphone</span><b>{mic}</b></div>
        </div>
        <div className="nv-nt-group">
          {s.heyNova && (
            <button type="button" className="nv-nt-mi" role="switch" aria-checked={s.heyNova.on} onClick={() => s.heyNova.set(!s.heyNova.on)}>
              <Ico name="mic" /><span>“Hey Nova”</span><span className={`nv-nt-sw${s.heyNova.on ? ' on' : ''}`} aria-hidden="true" />
            </button>
          )}
          {/* the stage's subtitles: the switch the full screen's top right held */}
          <button type="button" className="nv-nt-mi" role="switch" aria-checked={captions} onClick={onCaptions}>
            <Ico name="stage" /><span>Subtitles on the stage</span><span className={`nv-nt-sw${captions ? ' on' : ''}`} aria-hidden="true" />
          </button>
          <button type="button" className="nv-nt-mi" onClick={go(s.briefMe)}><Ico name="brief" /><span>Brief me</span><span className="v" /></button>
          {s.ritual && <button type="button" className="nv-nt-mi" onClick={go(s.ritual.start)}><Ico name="sun" /><span>{s.ritual.label}</span><span className="v" /></button>}
          {s.ambient && <button type="button" className="nv-nt-mi" onClick={go(s.ambient)}><Ico name="moon" /><span>Ambient</span><span className="v">full screen</span></button>}
          {s.undoNewChat ? (
            <button type="button" className="nv-nt-mi" onClick={go(s.undoNewChat.run)}><Ico name="retry" /><span>{s.undoNewChat.label}</span><span className="v">bring it back</span></button>
          ) : s.newChat ? (
            <button type="button" className="nv-nt-mi" onClick={go(s.newChat)}><Ico name="compose" /><span>New chat</span><span className="v">the record keeps it</span></button>
          ) : null}
          {s.endBrief && <button type="button" className="nv-nt-mi" onClick={go(s.endBrief)}><Ico name="x" /><span>End the brief</span><span className="v" /></button>}
          {s.jobs && <button type="button" className="nv-nt-mi" onClick={go(s.jobs.open)}><Ico name="retry" /><span>Running now</span><span className="v">{s.jobs.running ? `${s.jobs.running} working` : `${s.jobs.count} waiting on you`}</span></button>}
          {s.outbox && <button type="button" className="nv-nt-mi" onClick={go(s.outbox.open)}><Ico name="tray" /><span>Waiting to send</span><span className="v">{s.outbox.count} on this phone</span></button>}
          <button type="button" className="nv-nt-mi" onClick={go(s.settings)}><Ico name="gear" /><span>Settings</span><span className="v">voice, hearing and the rest</span></button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ hold menu --

// HOLD A LINE (decided 29 Sep: Remember leaves the page for this). The line
// lifts over the dimmed thread and the menu grows from it: Remember (via the
// Inbox), Play again, Replay the stage (when it showed panels), Copy. A kept
// recording's menu: Try again lives on its card; here, Delete.
function HoldMenu({ held, T, takes, onClose, onReplay }) {
  const [copied, setCopied] = useState(false);
  const m = held.kind === 'line' ? T.lines[held.i] : null;
  const t = held.kind === 'take' ? takes.find((x) => x.id === held.id) : null;
  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const below = held.rect.bottom < vh * 0.55;
  const top = below ? Math.min(held.rect.top, vh * 0.45) : Math.max(96, held.rect.top - 230);
  const copy = () => {
    const done = () => { setCopied(true); setTimeout(onClose, 500); };
    try { navigator.clipboard.writeText(m.text).then(done, done); } catch { done(); }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label="Line actions" className="nv-nt-holdroot" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 101 }}>
      <div className="nv-nt-lift" data-sheet="" style={{ top }} onClick={(e) => e.stopPropagation()}>
        {m && <div className="nv-nt-held">{m.text.length > 280 ? `${m.text.slice(0, 280)}…` : m.text}</div>}
        {t && <div className="nv-nt-held r">Your recording · {t.time}</div>}
        <div className={`nv-nt-cmenu${below ? '' : ' up'}`} role="menu">
          {m?.remember && <button type="button" role="menuitem" className="nv-nt-mi" onClick={() => { m.remember(); onClose(); }}><Ico name="tray" /><span>Remember</span><span className="v">via Inbox</span></button>}
          {m?.playAgain && <button type="button" role="menuitem" className="nv-nt-mi" onClick={() => { m.playAgain(); onClose(); }}><Ico name="speaker" /><span>Play again</span><span className="v" /></button>}
          {m?.settled && <button type="button" role="menuitem" className="nv-nt-mi" onClick={() => onReplay(m.settled.panels)}><Ico name="stage" /><span>Replay the stage</span><span className="v">{m.settled.count}</span></button>}
          {m && <button type="button" role="menuitem" className="nv-nt-mi" onClick={copy}><Ico name={copied ? 'check' : 'copy'} /><span>{copied ? 'Copied' : 'Copy'}</span><span className="v" /></button>}
          {t && <button type="button" role="menuitem" className="nv-nt-mi danger" onClick={() => { dropTake(t.id); onClose(); }}><Ico name="trash" /><span>Delete recording</span><span className="v">from this phone</span></button>}
        </div>
      </div>
    </div>
  );
}
