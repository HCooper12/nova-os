import { NOVA_STYLES, NOVA_THEMES, NOVA_MATERIALS, NOVA_CORES, NOVA_GLOWS } from '../theme.js';
import { REST_CHOICES } from '../sessionSummaryFacts.js';
import { hapticCapability, hapticDiagnostic } from '../haptics.js';
import { isStandalone } from '../edgeBack.js';
import { getConnection } from '../api.js';
import { keepsakeModel } from '../keepsakeView.js';
import { localDateISO } from '../localDate.js';
import {
  cleanPath, pageTitle, lookName, notifValue, talkOver, bareName, dockSlots, tabsCopy, SPOKEN,
} from '../settingsModel.js';
import { demoSettingsSeed, demoBoard, DEMO_NUMBERS, DEMO_LADDER, DEMO_SECTIONS, DEMO_REACH, DEMO_INTERVIEW } from '../settingsDemo.js';
import { normaliseSections, knowsOf } from '../profileSections.js';

// The CLI's effort levels, in his words (server/lib/modelPrefs.js EFFORT_LEVELS).
const EFFORT_CHOICES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'xhigh', label: 'Extra high' },
  { value: 'max', label: 'Max' },
];

// SETTINGS' VIEW MODEL, direction A (his pick, 7 Oct 2026; mockup 72 A).
// The root's rows with their values, and each page's controls. Takes the
// merged view model, like the Index (valsIndex.js), because it reads the
// voice slice (valsMisc), the settings slice (valsChrome) and the rest timer
// (valsSessionSummary). Null off the Settings screen.
//
// EVERY VALUE IS READ, NEVER MADE. A row's value comes from state another
// builder or the Mac already holds; when nothing true can be said the value
// is empty and the row shows its name alone, or the page says so in words.
// What comes from the Mac carries `loading` (a skeleton until it lands) and,
// offline, `stale` (what it last said, with the time it said it). Demo mode
// shows src/settingsDemo.js, labelled demo, as Home shows its sample data.

const HEAR_LABEL = { auto: 'Automatic', nova: 'Nova’s ears', browser: 'Dictation' };
const SILENT_SUB = {
  duck: 'Your music dips for a sentence; the ring switch silences Nova.',
  speak: 'Nova speaks over the ring switch; your music pauses instead of dipping.',
};
const CORE_LINE = { hologram: 'Tilted rings round a living globe', filament: 'The original circuit-arc nebula' };
const REST_LABEL = { 60: '60 s', 90: '90 s', 120: '2 min', 180: '3 min' };

// HH:MM on this device's clock; the day too when it was not today
function clockOf(t) {
  if (t == null) return null;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  const hm = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return hm;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${hm}`;
}

// A DEV-ONLY SEAM, the same family as novaos.forceStandalone (edgeBack.js):
// demo mode has no Mac, so the Loading and Offline states the rows must
// carry could not otherwise be looked at. Compiled out of the build he runs;
// it only ever reshapes demo data.
function devState() {
  try {
    if (!import.meta.env?.DEV) return null;
    const s = localStorage.getItem('novaos.settingsState');
    return s === 'loading' || s === 'offline' ? s : null;
  } catch { return null; }
}

export function valsSettings(app, ctx, v) {
  const st = app.state;
  if (st.screen !== 'settings') return { settingsPage: null };

  const demo = !!ctx.demoMode;
  const seam = demo ? devState() : null;
  const offline = !!ctx.isOffline || seam === 'offline';
  const seamLoading = seam === 'loading';
  const connected = !demo && !!getConnection();
  const staleAt = offline ? (seam === 'offline' ? clockOf(Date.now() - 150 * 60000) : clockOf(st.lastSyncAt)) : null;
  const D = demo ? (st.settingsDemo || demoSettingsSeed()) : null;
  const setDemo = (fn) => app.setState((s) => ({ settingsDemo: fn(s.settingsDemo || demoSettingsSeed()) }));

  // a thing the Mac holds: still loading, said offline, or simply known
  const macWhy = offline ? 'The Mac is offline. This waits until it is back' : 'Still reading this from the Mac';
  const held = (has, error = false) => {
    const loading = seamLoading || (!has && !error && !offline && connected);
    return { loading, stale: offline && has, locked: offline || loading, why: macWhy };
  };
  const mv = (text, h) => ({ text: h.loading ? '' : text, loading: h.loading, stale: h.stale && !!text });

  const path = cleanPath(st.settingsPath);
  const top = path[path.length - 1] || 'root';
  const go = (id, lit) => app.openSettingsPage(id, lit);

  // ---------------------------------------------------------------- voice --
  const speakOn = !!v.speakOn;
  const engine = st.liveTts;
  const speakSub = !speakOn ? 'Replies stay on the screen.'
    : engine?.configured && engine.engine === 'local' ? 'In Nova’s own voice, made on your Mac.'
      : engine?.configured && engine.engine === 'elevenlabs' ? 'In the ElevenLabs voice you chose.'
        : engine && !engine.configured ? 'In this device’s built-in voice.'
          : 'Spoken aloud.';
  const serverVoices = (v.voiceOptions || []).length > 0;
  const browserVoices = !serverVoices && v.usingBrowserVoice && (v.systemVoices || []).length > 0;
  const voicePick = serverVoices ? {
    value: v.voiceVoiceId || '',
    options: [{ value: '', label: v.voiceDefaultLabel || 'Account default' }, ...v.voiceOptions.map((o) => ({ value: o.id, label: o.name }))],
    pick: (id) => v.setVoiceId({ target: { value: id } }),
    title: 'Voice',
  } : browserVoices ? {
    value: v.speechVoiceURI || '',
    options: [{ value: '', label: 'System default' }, ...v.systemVoices.map((o) => ({ value: o.uri, label: o.name }))],
    pick: (uri) => v.setSpeechVoice({ target: { value: uri } }),
    title: 'Voice on this device',
  } : null;
  const voiceFoot = [
    'iOS has no setting that dips your music and speaks over the ring switch at once, so silent is a choice.',
    browserVoices ? 'More free voices: iOS Settings › Accessibility › Spoken Content › Voices; download one and it appears here.' : '',
    v.voiceEngineDetail ? 'For Nova’s own voice, add NOVA_TTS_LOCAL=1 (or an ElevenLabs key) to server/.env on the Mac.' : '',
  ].filter(Boolean).join(' ');
  const wakeSupported = v.wakeWordSupported !== false;
  const barge = talkOver({ supported: wakeSupported, wakeOn: !!v.wakeWordOn, bargeOn: !!v.bargeInOn, ownEars: v.hearingNow === 'nova' });
  const bare = bareName({ supported: wakeSupported, wakeOn: !!v.wakeWordOn, bareOn: !!v.wakeBareOn });
  const hearingChoice = v.hearing || 'auto';
  const hearingHint = (v.hearingOptions || []).find((o) => o.value === hearingChoice)?.hint || '';
  const hearingSub = v.hearingNow == null
    ? 'Nothing on this device can hear you: no speech engine, and no connection to the Mac to write a recording down.'
    : hearingHint;
  const holdOn = wakeSupported || v.hearingNow === 'nova';
  const hold = (v.voiceHoldOptions || []).find((o) => o.value === v.voiceHold) || null;
  const voice = {
    speak: { on: speakOn, toggle: v.toggleSpeak, sub: speakSub },
    voicePick,
    foot: voiceFoot,
    silent: {
      value: v.audioDucks ? 'duck' : 'speak',
      options: [{ value: 'duck', label: 'Duck music' }, { value: 'speak', label: 'Speak anyway' }],
      pick: (val) => v.setAudioDucks(val === 'duck'),
      sub: v.audioDucks ? SILENT_SUB.duck : SILENT_SUB.speak,
    },
    sfx: { on: !!v.sfxOn, set: v.setSfxOn },
    wake: {
      on: !!v.wakeWordOn && wakeSupported, disabled: !wakeSupported, set: v.setWakeWord,
      text: wakeSupported ? 'Say it anywhere in Nova and the conversation starts.' : 'This browser has no speech recognition, so the wake word can’t run here.',
      why: 'This browser has no speech recognition, so the wake word can’t run here',
    },
    barge: { ...barge, set: v.setBargeIn },
    bare: { ...bare, set: v.setWakeBare },
    hearing: {
      value: hearingChoice,
      options: (v.hearingOptions || []).map((o) => ({ value: o.value, label: HEAR_LABEL[o.value] || o.label })),
      pick: v.setHearing,
      sub: hearingSub,
    },
    hold: holdOn && hold ? {
      value: hold.value,
      seconds: hold.holdMs / 1000,
      options: v.voiceHoldOptions.map((o) => ({ value: o.value, label: o.label })),
      pick: v.setVoiceHold,
      // every preset also waits longer on an unfinished sentence (turnSense.js, 27 Oct)
      sub: `${hold.hint} Nova waits longer when you stop mid-sentence.`,
    } : null,
  };

  // -------------------------------------------------------- notifications --
  const push = demo ? D.push : st.pushState;
  const qv = v.quietHours;
  const quietPrefs = demo ? D.quiet : qv?.prefs || null;
  const quietHeld = demo ? held(true) : held(!!quietPrefs, !!qv?.error);
  const notif = {
    push: {
      state: push,
      on: push === 'on',
      loading: push === 'checking',
      // there is no unsubscribe: once allowed, iOS Settings is where it is
      // turned off, and the switch says so rather than pretending
      disabled: push === 'unsupported' || push === 'native' || push === 'on' || push === 'checking',
      why: push === 'on' ? 'To turn notifications off, use iOS Settings › Nova › Notifications'
        : push === 'native' ? 'Arrive through the Home Screen Nova; this app cannot receive them yet'
        : push === 'unsupported' ? 'Add Nova to the Home Screen first (Safari › Share › Add to Home Screen)'
          : 'Still checking whether this phone can be reached',
      sub: push === 'denied' ? 'Blocked. Allow them in iOS Settings › Nova.'
        : push === 'native' ? 'Arrive through the Home Screen Nova; this app cannot receive them yet.'
        : push === 'unsupported' ? 'Add Nova to the Home Screen first (Safari › Share › Add to Home Screen).'
          : 'Drafts, research outlines and Guardian alerts. iPhone mirrors them to your Watch.',
      enable: demo ? () => setDemo((d) => ({ ...d, push: 'on' })) : () => app.enablePushNotifications(),
    },
    test: push === 'on' ? (demo ? () => app.toastMsg('Demo: no phone is subscribed, so nothing is sent') : v.pushSettings?.test) : null,
    quiet: {
      prefs: quietHeld.loading ? null : quietPrefs,
      ...quietHeld,
      error: !demo && !!qv?.error && !quietPrefs,
      retry: () => app.loadQuietHours(),
      times: (qv?.times || []).length ? qv.times : Array.from({ length: 48 }, (_, i) => {
        const t = `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`;
        return { value: t, label: t };
      }),
      set: demo ? (patch) => setDemo((d) => ({ ...d, quiet: { ...d.quiet, ...patch } })) : (patch) => app.saveQuietHours(patch),
      busy: !!qv?.busy,
    },
  };

  // ----------------------------------------------------------- appearance --
  const style = st.novaStyle;
  const theme = st.novaTheme;
  const material = st.material || 'glass';
  const look = { style, theme, material, calm: !!st.calmMode };
  const app_ = {
    look,
    name: lookName(look),
    styles: ['summary', 'cupertino', 'apple', 'command'].map((s) => {
      const o = NOVA_STYLES.find((x) => x.value === s);
      return { value: s, label: o?.label || s, on: style === s, pick: () => app.setNovaStyle(s) };
    }),
    themes: NOVA_THEMES.map((t) => ({
      value: t.value, label: t.label, on: theme === t.value,
      disabled: !!t.appleOnly && style === 'command',
      pick: () => app.setNovaTheme(t.value),
    })),
    themeSub: style === 'command' ? 'Daylight and Sky are drawn for the Apple styles.' : '',
    // the glow (13 Oct, mockup 101): its own control under Material
    glow: {
      value: st.glow || 'off',
      options: NOVA_GLOWS.map((g) => ({ value: g.value, label: g.label })),
      pick: (g) => app.setGlow(g),
      off: style !== 'summary',
      session: { on: st.glowQuiet?.session !== false, toggle: () => app.setGlowQuiet('session', st.glowQuiet?.session === false) },
      back: { on: st.glowQuiet?.back !== false, toggle: () => app.setGlowQuiet('back', st.glowQuiet?.back === false) },
    },
    materials: ['glass', 'solid'].map((m) => {
      const o = NOVA_MATERIALS.find((x) => x.value === m);
      return { value: m, label: o?.label || m, on: material === m, disabled: style !== 'summary', pick: () => app.setMaterial(m) };
    }),
    materialSub: style === 'summary' ? '' : 'Material belongs to the Summary style.',
    cores: NOVA_CORES.map((c) => ({ value: c.value, label: c.label, line: CORE_LINE[c.value] || '', on: st.coreStyle === c.value, pick: () => app.setCoreStyle(c.value) })),
    calm: { on: !!st.calmMode, toggle: () => app.setCalmMode(!st.calmMode) },
    // picking Command Core while a light palette is on falls the theme back
    // (App.setNovaStyle); the page says so when it happens
    fallsBack: (s) => s === 'command' && (theme === 'daylight' || theme === 'sky'),
  };

  // ----------------------------------------------------------- check nova --
  const cap = hapticCapability();
  const diag = hapticDiagnostic();
  const buildLine = [
    cap.path === 'switch' ? 'iOS web' : cap.path === 'native' ? 'Native shell' : 'Browser',
    isStandalone() ? 'installed' : 'in a tab',
    demo ? 'demo' : offline ? 'offline' : 'connected',
  ].join(' · ');
  const swipe = v.backSwipe || {};
  const check = {
    voiceTest: v.voiceTest, runVoiceTest: v.runVoiceTest,
    micCheck: v.micCheck, runMicCheck: v.runMicCheck,
    earsTest: v.earsTest, runEarsTest: v.runEarsTest,
    glassTest: v.glassTest, runGlassTest: v.runGlassTest,
    // the swipe facts are read when he asks, as stages like the others
    swipeStages: [
      { ok: !!swipe.standalone, stage: 'Installed to the Home Screen', detail: swipe.standalone ? 'the gesture is listening' : 'running in a browser tab, where Safari owns the edge' },
      { ok: (swipe.depth || 0) > 0, stage: 'Somewhere to go back to', detail: `${swipe.depth || 0} screen${swipe.depth === 1 ? '' : 's'} deep this session` },
      { ok: !!swipe.last, stage: 'Last swipe Nova saw', detail: swipe.last || 'none yet: try one, then run this again' },
    ],
    haptics: {
      path: cap.path,
      label: cap.path === 'switch'
        ? 'iOS web: tick and threshold are one pulse, commit two, celebrate and warn three. Press each.'
        : cap.path === 'native' ? 'Native shell: the full Taptic vocabulary, all five distinct. Press each.'
          : cap.path === 'vibrate' ? 'Vibration API: patterned, so the five feel different. Press each.'
            : 'This device has no haptics Nova can reach.',
      tiers: v.hapticTiers?.verdict ?? null,
      setTiers: v.hapticTiers?.set,
    },
    build: v.novaBuild,
    buildLine,
    // the line a report needs (the old haptics card's "send me this line")
    copyLine: `Build ${v.novaBuild} · ${buildLine} · iOS ${diag.iosReported} (as reported) · ${diag.browser} · overlay ${diag.overlayPath ? 'on' : 'off'} · switches ${diag.switchesOnScreen} · vibrate ${diag.vibrate ? 'yes' : 'no'}`,
  };

  // ------------------------------------------------------------------ you --
  const profile = v.profile;
  const learning = v.learning;
  const aboutView = demo ? D.about : profile?.view || null;
  const you = {
    name: ctx.userName || 'You',
    demo,
    readOnly: offline,
    connected: demo || !!profile,
    numbers: demo ? DEMO_NUMBERS : profile?.numbers || null,
    setNumbers: demo ? () => app.toastMsg('Demo: the Intake runs once the Mac is connected') : profile?.setNumbers,
    // the edit without the interview, and the weekly review (26 Oct 2026)
    applyNumbers: demo ? () => { app.toastMsg('Demo: nothing is written'); return Promise.resolve(); } : profile?.applyNumbers,
    loadNumbersContext: demo ? null : profile?.loadNumbersContext,
    runNumbersReview: demo ? null : profile?.runNumbersReview,
    about: aboutView ? {
      focus: aboutView.focus || '',
      priorities: aboutView.priorities || [],
      bestSelf: aboutView.bestSelf || '',
      notes: aboutView.notes || '',
    } : null,
    aboutSet: demo ? true : !!profile?.set,
    // demo mode edits the demo copy in place; nothing is written anywhere
    editing: !!st.profileEditing && (demo || !!profile),
    saving: !demo && !!profile?.saving,
    draft: demo ? st.profileDraft : profile?.draft || null,
    startEdit: demo
      ? () => app.setState({ profileEditing: true, profileDraft: { focus: D.about.focus, priorities: D.about.priorities.join('\n'), bestSelf: D.about.bestSelf, notes: D.about.notes } })
      : profile?.startEdit,
    cancelEdit: demo ? () => app.setState({ profileEditing: false }) : profile?.cancelEdit,
    setField: demo ? (field) => (e) => app.setProfileField(field, e.target.value) : profile?.setField,
    save: demo
      ? () => {
        const d = st.profileDraft || {};
        setDemo((x) => ({ ...x, about: { focus: d.focus || '', priorities: String(d.priorities || '').split('\n').map((t) => t.trim()).filter(Boolean), bestSelf: d.bestSelf || '', notes: d.notes || '' } }));
        app.setState({ profileEditing: false });
        app.toastMsg('Demo: kept on this screen only. Connected, it saves to About you in your vault');
      }
      : profile?.save,
    // the twelve parts of About you, always twelve, in order (an older server
    // that sends none shows twelve empty parts and a ring at nought)
    sections: normaliseSections(demo ? DEMO_SECTIONS : profile?.sections),
    knows: knowsOf(demo ? null : profile?.knows, demo ? DEMO_SECTIONS : profile?.sections),
    saveSection: demo ? () => { app.toastMsg('Demo: nothing is written'); return Promise.resolve(null); } : profile?.saveSection,
    confirmSection: demo ? () => { app.toastMsg('Demo: nothing is written'); return Promise.resolve(null); } : profile?.confirmSection,
    startTalk: demo ? () => app.toastMsg('Demo: the conversation runs once the Mac is connected') : profile?.startTalk,
    toggleOption: demo ? () => { app.toastMsg('Demo: nothing is written'); return Promise.resolve(null); } : profile?.toggleOption,
    appendSection: demo ? () => { app.toastMsg('Demo: nothing is written'); return Promise.resolve(null); } : profile?.appendSection,
    loadReach: demo ? () => Promise.resolve(DEMO_REACH) : profile?.loadReach,
    loadInterview: demo ? () => Promise.resolve(DEMO_INTERVIEW) : profile?.loadInterview,
    ladder: demo ? DEMO_LADDER : (learning?.enoughData ? (learning.lanes || []) : []),
    noticed: demo ? [] : (learning?.enoughData && !(learning.lanes || []).length ? learning.noticed || [] : []),
    ladderLoaded: demo || !!learning?.loaded,
  };

  // ------------------------------------------------------------ calendars --
  const cs = v.calendarSettings;
  const calList = demo ? D.calendars : cs?.calendars || [];
  const calHeld = demo ? held(true) : held(!!cs?.loaded, !!cs?.error);
  const cals = {
    ...calHeld,
    demo,
    connected: demo || !!cs,
    error: !demo && !!cs?.error,
    empty: !calHeld.loading && !(demo || cs?.error) && !!cs?.loaded && calList.length === 0,
    list: calHeld.loading ? [] : calList.map((c) => ({
      name: c.name, url: c.url, on: !c.hidden, color: c.color || null,
      toggle: demo
        ? () => setDemo((d) => ({ ...d, calendars: d.calendars.map((x) => (x.url === c.url ? { ...x, hidden: !x.hidden } : x)) }))
        : (cs.calendars.find((x) => x.url === c.url)?.toggle),
    })),
    refresh: demo ? () => app.toastMsg('Demo: these calendars are invented') : cs?.load,
  };
  const shown = calList.filter((c) => !c.hidden).length;

  // --------------------------------------------------------------- models --
  const ms = v.modelSettings;
  const board = demo ? demoBoard(D) : ms;
  const boardHeld = demo ? held(true) : held(!!ms?.loaded, !!ms?.error);
  const loc = board?.local || null;
  const providerOptions = [
    { value: 'claude', label: 'Claude' },
    { value: 'local', label: loc?.label || 'This Mac', disabled: !loc?.configured, hint: loc?.configured ? null : 'No local model is set up' },
  ];
  const noRoom = !!loc?.headroom && loc.headroom.ok === false;
  // "Qwen3.5 4B · Ollama · ready" / "… · not loaded · 3.3 GB" / the reason
  // there is no room to load it, in the server's own numbers
  const backendName = loc?.backend === 'mlx' ? 'MLX' : loc?.backend === 'ollama' ? 'Ollama' : null;
  const localModels = Array.isArray(loc?.models) ? loc.models : [];
  const modelShown = (m) => [m.name || m.id, m.sizeGB != null ? `${m.sizeGB} GB` : ''].filter(Boolean).join(' · ');
  const current = localModels.find((m) => m.id === loc?.model) || null;
  const roomLine = () => {
    const h = loc.headroom;
    if (h.freeMB != null && h.needMB != null) return `no room to load: ${h.freeMB} MB free, needs ${h.needMB} MB`;
    if (h.swapFreeMB != null) return `no memory headroom (${h.swapFreeMB} MB swap free)`;
    return 'no memory headroom';
  };
  const localLine = !loc ? null
    : !loc.configured ? (loc.backend === 'ollama' ? 'Ollama is not installed on this Mac' : 'No local model set up on this Mac')
      : [
        String(loc.label || '').replace(/ on this Mac$/, '') || loc.model || 'Local model',
        backendName,
        noRoom ? roomLine() : loc.ready ? 'ready' : current?.sizeGB != null ? `not loaded · ${current.sizeGB} GB` : 'not loaded',
      ].filter(Boolean).join(' · ');
  const fb = board?.fallback || null;
  const models = {
    ...boardHeld,
    local: !loc ? null : {
      line: localLine,
      configured: !!loc.configured,
      ready: !!loc.ready,
      noRoom,
      canWarm: !!loc.configured && !noRoom && !loc.ready,
      warm: demo ? () => app.toastMsg('Demo: the local model would start on the Mac') : board && ms ? ms.warm : null,
      warming: !demo && !!ms?.busyWarm,
      // LOCAL FIRST (27 Oct 2026): the lanes that can run here do, and ask
      // Claude only when this Mac cannot answer
      first: {
        on: loc.first !== false,
        toggle: demo ? () => setDemo((d) => ({ ...d, localFirst: d.localFirst === false })) : () => ms?.setLocalPrefs?.({ first: loc.first === false }),
        busy: !demo && !!ms?.busyLocal,
        blocked: !loc.configured,
      },
      // which pulled model runs; no menu when the Mac lists none (MLX, or
      // Ollama not answering), rather than a menu of nothing
      models: localModels.length ? {
        options: localModels.map((m) => ({ value: m.id, label: modelShown(m) })),
        value: loc.model,
        shown: current ? modelShown(current) : (loc.model || ''),
        pick: demo ? (id) => setDemo((d) => ({ ...d, localModel: id })) : (id) => ms?.setLocalPrefs?.({ model: id }),
        busy: !demo && !!ms?.busyLocal,
      } : null,
    },
    fallback: !fb ? null : {
      on: !!fb.enabled,
      laneNames: (fb.lanes || []).map((id) => {
        for (const g of board.groups || []) { const hit = (g.lanes || []).find((x) => x.id === id); if (hit) return hit.label; }
        return id;
      }),
      toggle: demo ? () => setDemo((d) => ({ ...d, fallbackEnabled: !d.fallbackEnabled })) : () => ms?.setFallback(!fb.enabled),
      busy: !demo && !!ms?.busyFallback,
      blocked: !loc?.configured,
    },
    demo,
    connected: demo || !!ms,
    error: !demo && !!ms?.error,
    retry: ms?.load,
    total: boardHeld.loading ? null : (board?.spendTotal || null),
    laneCount: board?.laneCount || 0,
    offCount: board?.offCount || 0,
    watchLine: board?.watchLine || null,
    outdated: demo ? [] : ms?.outdatedLaneLabels || [],
    anyChanged: !!board && (board.customisedCount + board.offCount) > 0,
    resetAll: demo
      ? () => { const prev = { laneOff: D.laneOff, laneModel: D.laneModel, laneProvider: D.laneProvider, laneLocalModel: D.laneLocalModel, fallbackEnabled: D.fallbackEnabled }; setDemo((d) => ({ ...d, laneOff: {}, laneModel: {}, laneProvider: {}, laneLocalModel: {} })); return () => setDemo((d) => ({ ...d, ...prev })); }
      : ms ? () => { const prev = ms.snapshot; ms.resetAll(); return () => ms.restore(prev); } : null,
    busyAll: !demo && !!ms?.busyAll,
    groups: boardHeld.loading ? [] : (board?.groups || []).map((g) => ({
      id: g.id, label: g.label, hint: g.hint, count: g.count, offCount: g.offCount,
      usd: g.usd || null, share: g.share || 0,
      lanes: (g.lanes || []).map((l) => ({
        id: l.id, label: l.label, deterministic: !!l.deterministic, enabled: !!l.enabled,
        busy: !!l.busy, offEffect: l.offEffect || 'Off.',
        model: l.model, defaultModel: l.defaultModel,
        options: (board.models || []).map((m) => ({ value: m.value, label: m.value === l.defaultModel ? `${m.label} · default` : m.label })),
        modelLabel: (() => {
          const m = (board.models || []).find((x) => x.value === l.model);
          const name = m?.label || l.model || '';
          return l.model === l.defaultModel ? `${name} · default` : name;
        })(),
        toggle: demo ? () => setDemo((d) => ({ ...d, laneOff: { ...d.laneOff, [l.id]: !d.laneOff[l.id] } })) : l.toggle,
        pick: demo
          ? (val) => setDemo((d) => { const lm = { ...d.laneModel }; if (val === l.defaultModel) delete lm[l.id]; else lm[l.id] = val; return { ...d, laneModel: lm }; })
          : (val) => l.setModel({ target: { value: val } }),
        reset: demo ? null : l.reset,
        spend: demo ? null : l.spend || null,
        // THINKING, beside the model (18 Oct 2026): how hard the lane thinks
        // before it speaks. Only lanes that pass --effort have one; the rest
        // think at the account's level, and say nothing rather than offer a
        // picker that would change nothing.
        effort: l.defaultEffort ? (l.effort || l.defaultEffort) : null,
        effortOptions: l.defaultEffort ? EFFORT_CHOICES.map((e) => ({ value: e.value, label: e.value === l.defaultEffort ? `${e.label} · default` : e.label })) : [],
        effortLabel: l.defaultEffort ? (() => {
          const cur = l.effort || l.defaultEffort;
          const name = EFFORT_CHOICES.find((e) => e.value === cur)?.label || cur;
          return `Thinking: ${name}${cur === l.defaultEffort ? ' · default' : ''}`;
        })() : null,
        pickEffort: demo || !l.setEffort ? null : (val) => l.setEffort(val),
        // WHERE it runs: Claude or this Mac. Only lanes the server says can.
        canRunLocal: !!l.canRunLocal && !l.deterministic,
        provider: l.provider || 'claude',
        providerOptions: l.canRunLocal ? providerOptions : [],
        // the place only once a lane can carry its own model (3 Nov 2026): the
        // board's label named the 4B on a lane that runs the 9B
        providerLabel: l.canRunLocal ? `Runs on: ${l.provider === 'local' ? (localModels.length ? 'This Mac' : (board.local?.label || 'This Mac')) : 'Claude'}` : null,
        setProvider: !l.canRunLocal ? null : demo
          ? (val) => setDemo((d) => { const lp = { ...d.laneProvider }; if (val === (l.defaultProvider || 'claude')) delete lp[l.id]; else lp[l.id] = val; return { ...d, laneProvider: lp }; })
          : (val) => l.setProvider?.(val),
        // WHICH model on this Mac (3 Nov 2026, his call: each lane on the
        // model it was measured to do well with). Only where the lane can run
        // here and the Mac lists what it has; "(default)" when he has not
        // picked one, so the 9B on the debrief reads as shipped, not chosen.
        // Picking the lane's default clears his pick rather than pinning it.
        localModel: !(l.canRunLocal && !l.deterministic && localModels.length) ? null : (() => {
          const resolved = l.localModelResolved || l.localModelDefault || loc?.model || '';
          const fallbackId = l.localModelDefault || loc?.model || '';
          const name = (id) => { const m = localModels.find((x) => x.id === id); return m ? (m.name || m.id) : id; };
          return {
            value: resolved,
            options: localModels.map((m) => ({ value: m.id, label: m.id === fallbackId ? `${modelShown(m)} · default` : modelShown(m) })),
            shown: `On this Mac with: ${name(resolved)}${l.localModel ? '' : ' (default)'}`,
            pick: demo
              ? (val) => setDemo((d) => { const lm = { ...(d.laneLocalModel || {}) }; if (val === fallbackId) delete lm[l.id]; else lm[l.id] = val; return { ...d, laneLocalModel: lm }; })
              : (val) => l.setLocalModel?.(val === fallbackId ? null : val),
          };
        })(),
      })),
    })),
  };

  // ------------------------------------------------------------ snapshots --
  const tm = v.timeMachine;
  const snapHeld = demo ? held(true) : held(!!tm?.loaded);
  const snap = {
    ...snapHeld,
    demo,
    connected: demo || !!tm,
    loaded: demo || !!tm?.loaded,
    load: tm?.load,
    files: snapHeld.loading ? [] : demo
      ? D.files.map((f, i) => ({ key: `demo-${i}`, file: f.file, exists: true, stamp: f.stamp, rel: `demo:${i}` }))
      : (tm?.files || []).flatMap((f) => (f.backups || []).map((b, i) => ({
        key: b.backupRel, file: f.file, exists: f.exists, stamp: snapClock(b.stamp), rel: b.backupRel, older: i > 0,
      }))),
    restore: demo
      ? (rel) => { const f = D.files[Number(String(rel).split(':')[1])]; app.toastMsg(`Demo: the ${f?.stamp} copy of ${String(f?.file || '').split('/').pop()} would be restored, and the current one kept`); }
      : (rel) => tm?.restore(rel),
  };

  // -------------------------------------------------------------- the mac --
  const status = st.connectionStatus;
  const mac = {
    demo,
    status: demo ? 'Demo data' : offline ? `Offline since ${staleAt || 'the last sync'}` : status === 'connecting' ? 'Connecting' : 'Connected',
    ok: !demo && !offline && status === 'connected',
    url: v.settingsBaseUrl || '',
    setUrl: v.setSettingsBaseUrl,
    token: v.settingsToken || '',
    setToken: v.setSettingsToken,
    test: v.testSettingsConnection,
    testStatus: v.settingsTestStatus,
    testMessage: v.settingsTestMessage,
    save: v.saveSettingsConnection,
    disconnect: v.disconnectSettings,
    connected: !!v.connectionActive || (!demo && !!getConnection()),
  };

  // -------------------------------------------------------------- browser --
  const bs = demo ? D.browser : st.liveBrowserStatus;
  const browserHeld = demo ? held(true) : held(!!bs);
  const browserValue = !bs ? '' : bs.chrome === false ? 'No Chrome on the Mac' : bs.profileExists ? 'Profile set up' : 'Not set up yet';
  const browser = {
    ...browserHeld,
    value: mv(browserValue, browserHeld),
    signIn: demo ? () => app.toastMsg('Demo: a sign-in window opens on your Mac once it is connected') : v.browserSignIn?.open,
    busy: !!v.browserSignIn?.busy,
  };

  // --------------------------------------------------------------- notion --
  // HIS KEY. The Mac holds the secret (server/lib/notionAuth.js); this reads
  // only the honest summary it will give back: connected or not, and
  // whether the Journal database has been shared with the connection yet.
  const ns = demo ? D.notion : st.liveNotionStatus;
  const notionHeld = demo ? held(true) : held(!!ns, !!st.notionStatusError);
  const notionValue = !ns ? '' : !ns.connected ? (ns.rejected ? 'Key no longer accepted' : 'Not connected') : ns.journalShared ? 'Connected · Journal shared' : 'Connected · tick Journal in Notion';
  const notion = {
    ...notionHeld,
    demo,
    value: mv(notionValue, notionHeld),
    connected: !!ns?.connected,
    journalShared: !!ns?.journalShared,
    botName: ns?.botName || null,
    workspaceName: ns?.workspaceName || null,
    saving: !!st.notionSaving,
    saveError: st.notionSaveError || '',
    save: demo
      ? () => { app.toastMsg('Demo: this would be checked with Notion and saved on the Mac'); return Promise.resolve(); }
      : (token) => app.saveNotionToken(token),
    disconnect: demo
      ? () => app.toastMsg('Demo: nothing is connected to disconnect')
      : () => app.disconnectNotion(),
  };

  // -------------------------------------------------------------- tab bar --
  const slots = dockSlots({ style, isMobile: !!st.isMobile });
  const items = v.tabOrderItems || [];
  const tabs = {
    items,
    slots: slots || 4,
    copy: tabsCopy(slots),
    setOrder: v.setTabOrder,
    value: slots ? items.slice(0, slots).map((t) => t.label).join(', ') : 'Sorts the sidebar',
  };

  // ---------------------------------------------------------------- train --
  const rt = v.restTimerSetting;
  const train = rt ? {
    on: !!rt.on,
    seconds: rt.seconds,
    label: REST_LABEL[rt.seconds] || rt.label,
    toggle: rt.toggle,
    options: REST_CHOICES.map((s) => ({ value: String(s), label: REST_LABEL[s] || `${s} s` })),
    pick: (s) => (rt.choices.find((c) => String(c.value) === String(s)) || {}).pick?.(),
    sub: rt.on ? 'After each tick, the ring counts down on the tick’s own spot. Tap it to skip.' : 'Off. The tick stays put after every set.',
  } : null;

  // ----------------------------------------------------------- apple watch --
  const wl = demo ? D.watches : st.liveWatches;
  const watchHeld = demo ? held(true) : held(!!wl, !!st.watchesError);
  const day = (t) => new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const wp = st.watchPair || null;
  const watch = {
    value: mv(!wl ? '' : wl.length ? (wl.length === 1 ? 'Paired' : `${wl.length} paired`) : 'Not paired', watchHeld),
    list: (wl || []).map((d) => ({ id: d.id, name: d.name, sub: `Paired ${day(d.createdAt)}${d.lastSeenAt ? ` · last here ${day(d.lastSeenAt)} ${new Date(d.lastSeenAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : ''}`, unpair: demo ? () => app.toastMsg('Demo: this would unpair the watch') : () => app.unpairWatch(d.id) })),
    open: !!wp?.open, busy: !!wp?.busy, approved: !!wp?.approved, done: wp?.done || null, error: wp?.error || '',
    start: demo ? () => app.toastMsg('Demo: pairing needs your Mac') : () => app.openWatchPairing(),
    close: () => app.closeWatchPairing(),
    approve: (code) => app.approveWatch(code),
  };

  // ----------------------------------------------------------------- rows --
  const macTile = demo || offline ? 'grey' : 'good';
  const macText = mac.status;
  const rows = {
    voice: { value: speakOn ? 'Speaks aloud' : 'Text only' },
    notif: { value: mv(notifValue(push, quietPrefs), quietHeld) },
    app: { value: app_.name },
    tabs: { value: tabs.value },
    train: train ? { value: train.on ? `Rest timer · ${train.label}` : 'Rest timer off' } : null,
    mac: { value: { text: macText, loading: false, stale: false }, ok: mac.ok, tile: macTile },
    watch: { value: watch.value },
    cals: { value: mv(cals.connected && calList.length ? `${shown} of ${calList.length} shown` : '', calHeld) },
    browser: { value: browser.value },
    notion: { value: notion.value },
    models: { value: mv(board ? `${board.laneCount} lanes · ${board.offCount} off` : '', boardHeld) },
    snap: { value: 'Before every write' },
    check: { value: '5 tests' },
  };

  // NOVA'S OWN TOUCHES (mockup 151 frame D): his switches, on the Mac. Only
  // what is built has a switch: his word, the dress, easing off. "Take everything off now"
  // takes down today's decorations and the day's card, whichever are up.
  const tv = st.ownTouches;
  const dressUp = demo ? null : app.dressNow?.() || null;
  const ksNow = demo ? { card: null } : keepsakeModel({ held: st.liveOwnAccord, today: localDateISO(new Date()), local: st.ksLocal || {} });
  const anythingUp = !!(dressUp && !dressUp.takenDown) || !!(ksNow.card && !ksNow.card.takenOff);
  const touches = {
    connected,
    offline: st.connectionStatus === 'offline',
    loading: connected && !tv && !st.ownTouchesError,
    error: st.ownTouchesError || null,
    retry: () => app.loadOwnTouches(),
    ...Object.fromEntries(['talk', 'dress', 'ease'].map((k) => [k, { on: tv ? tv[k] !== false : true, toggle: () => app.saveOwnTouches({ [k]: !(tv ? tv[k] !== false : true) }) }])),
    anythingUp,
    takeAll: () => app.takeEverythingOff(),
  };

  // WHO MAY READ HIS JOURNAL (server/lib/journalWall.js)
  const jp = demo ? true : st.liveNotionJournal?.private;
  const journal = {
    connected: demo || connected,
    offline: st.connectionStatus === 'offline',
    known: typeof jp === 'boolean',
    on: jp !== false,
    value: typeof jp !== 'boolean' ? '' : jp ? 'Private' : 'Agents can read it',
    busy: !!st.journalPrivacyBusy,
    load: () => app.refreshNotionJournal(),
    set: (on) => (demo ? app.toastMsg('Demo: this is kept on the Mac once it is connected') : app.setJournalPrivate(on)),
  };

  // WHAT NOVA BELIEVES: the server's read of what the agents act on (lib/beliefs.js).
  // A short list per group, then "Show all N". A row keeps its place while it
  // plays its tick or cross (beliefsRows), so a change is acted out, not stated.
  const bv = st.beliefsView;
  const brows = st.beliefsRows || {};
  const SHORT_LIST = 3;
  const beliefsShowAll = !!st.beliefsShowAll;
  const bGroups = (bv?.groups || []).map((g) => {
    const items = g.items.map((r) => ({ ...r, phase: brows[r.id]?.phase || null, said: brows[r.id]?.said || null }));
    const shown = beliefsShowAll ? items : items.slice(0, SHORT_LIST);
    return { key: g.key, title: g.title, hue: g.hue, count: g.count, n: g.n, items: shown, hidden: items.length - shown.length };
  });
  const bHidden = bGroups.reduce((n, g) => n + g.hidden, 0);
  // the editor lives on the You page: back to it when it is the parent, else push it
  const toYou = (lit) => {
    if (path[path.length - 2] === 'you') { app.closeSettingsPage(); setTimeout(() => app.setState({ settingsLit: lit }), 90); } else go('you', lit);
  };
  const beliefs = {
    connected: !demo && connected,
    offline,
    loading: connected && !bv && !st.beliefsError,
    error: st.beliefsError || null,
    total: bv?.total ?? 0,
    worth: bv?.worthChecking ?? st.liveBeliefsHome?.count ?? 0,
    groups: bGroups,
    showAllLabel: bHidden > 0 ? `Show all ${bv?.total}` : null,
    showAll: beliefsShowAll,
    toggleAll: () => app.setState({ beliefsShowAll: !beliefsShowAll }),
    load: () => app.loadBeliefs(),
    tick: (id) => app.tickBelief(id),
    cross: (id) => app.crossBelief(id),
    undo: (id) => app.undoBeliefCross(id),
    // a derived row links to the editor that owns it
    editors: {
      numbers: { label: 'Change in Your numbers', run: () => toYou('numbers') },
      profile: { label: 'Change in About you', run: () => toYou('about') },
      ladder: { label: 'See what Nova has noticed', run: () => toYou('ladder') },
    },
  };

  const names = { you: you.name };
  for (const g of models.groups) names[`mg:${g.id}`] = g.label;
  // the numeral the sidebar gives Settings, read off the sidebar's own row
  const numeral = [...(v.navMain || []), ...(v.navVault || []), ...(v.navSystem || [])].find((n) => n.screen === 'settings')?.numeral || null;

  return {
    settingsPage: {
      path,
      top,
      lit: st.settingsLit || null,
      go,
      back: () => app.closeSettingsPage(),
      title: (id) => pageTitle(id, names),
      ensure: () => app.ensureSettingsData(),
      state: seamLoading ? 'loading' : offline ? 'offline' : 'live',
      offline,
      staleAt,
      banner: offline ? `The Mac is offline. What comes from it shows as it was ${staleAt ? `at ${staleAt}` : 'when it was last read'}, and waits until it is back.` : '',
      // under Command Core the page keeps its numeral, read from the same
      // list the sidebar numbers itself from (finding 4: it said XIV, the
      // sidebar XV)
      numeral: style === 'command' ? numeral : null,
      demo,
      spoken: { count: SPOKEN.count, phrases: SPOKEN.phrases, build: v.novaBuild },
      openVoice: v.openPalette,
      isMobile: !!st.isMobile,
      summary: style === 'summary',
      coreStyle: st.coreStyle,
      statusBanner: !!v.statusBanner,
      beliefs, touches, journal, you, rows, voice, notif, app: app_, check, cals, models, snap, mac, watch, browser, notion, tabs, train,
      wake: voice.wake,
      calm: app_.calm,
    },
  };
}

// the snapshot's stamp (an ISO time, server/lib/guardian.js), on his clock
function snapClock(stamp) {
  const d = new Date(String(stamp || ''));
  return Number.isNaN(d.getTime()) ? String(stamp || '') : clockOf(d);
}
