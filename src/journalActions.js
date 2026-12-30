import { api, getConnection, withIdempotencyKey } from './api.js';
import { isOfflineError, newIdempotencyKey } from './outbox.js';
import { tickReceipt } from './receipt.js';
import { holdSending, releaseSending } from './journalDraft.js';
import { isQueuedId, queuedItemId } from './outboxOverlay.js';
import { depthOf } from './edgeBack.js';
import { haptic } from './haptics.js';
import { OPENERS, readRoom, writeRoom } from './journalWays.js';
import { DEMO_DEEP, DEMO_REVIEW, DEMO_LIFE, DEMO_LIFE_SOURCES, demoJournalEntries, journalScenarioFromUrl } from './journalDemo.js';

// HIS JOURNAL'S ACTIONS (mockup 95), installed on App.prototype. `this` is
// the App. Demo mode runs the same paths over an in-memory copy of the demo
// day (journalDemoEntries), so every write is acted out without the network.

export const PROMPT_ORDER = ['host', 'deep', 'review', 'life'];
const TAG_OF = { host: 'deep', deep: 'deep', review: 'life', life: 'life' };
const TAG_WORD = { own: 'Own', life: 'Life', deep: 'Deep' };
const pad = (n) => String(n).padStart(2, '0');
const nowParts = () => { const d = new Date(); return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };

const blankCard = () => ({ status: 'loading', prompt: null, meta: null, turn: 0, error: null });

export const journalActions = {
  journalIsDemo() { return this.state.connectionStatus === 'demo' || !getConnection(); },

  // the demo day, copied once so demo writes can change it
  journalDemoDays() {
    if (this.state.journalDemoEntries) return this.state.journalDemoEntries;
    return demoJournalEntries(journalScenarioFromUrl().jdemo);
  },
  setJournalDemoDays(fn) {
    this.setState((s) => ({ journalDemoEntries: fn(s.journalDemoEntries || demoJournalEntries(journalScenarioFromUrl().jdemo)) }));
  },

  setJournalView(view) {
    if (view === this.state.journalView) return;
    haptic('tick');
    this.setState({ journalView: view, journalFilterOpen: false, journalTagPop: null });
  },

  // ---------------------------------------------------------------- Notion
  refreshNotionJournal() {
    const conn = getConnection();
    if (!conn) return;
    api.journalNotion(conn).then((r) => this.setState({ liveNotionJournal: r, journalLanding: {} })).catch(() => {});
  },
  retryNotionJournal() {
    const conn = getConnection();
    if (!conn) { this.toastMsg('Demo: Retry runs a Notion pass in a real session'); return; }
    this.setState((s) => ({ liveNotionJournal: { ...(s.liveNotionJournal || {}), state: 'syncing' } }));
    api.syncJournalNotion(conn).then((r) => this.setState({ liveNotionJournal: r })).catch(() => {});
    clearTimeout(this.notionPollT);
    this.notionPollT = setTimeout(() => this.refreshNotionJournal(), 6000);
  },
  openJournalPrivacy() {
    this.navigate('settings');
    setTimeout(() => this.openSettingsPage('journal'), 60);
  },
  // the switch waits for the Mac: it must never read private before it is
  setJournalPrivate(on) {
    const conn = getConnection();
    if (!conn || this.state.journalPrivacyBusy) return;
    this.setState({ journalPrivacyBusy: true });
    api.setJournalPrivate(conn, on)
      .then((r) => this.setState((s) => ({ journalPrivacyBusy: false, liveNotionJournal: { ...(s.liveNotionJournal || {}), private: r.private } })))
      .catch((e) => { this.setState({ journalPrivacyBusy: false }); this.toastMsg(`Not changed: ${e.message}`); });
  },
  connectNotion() {
    // the key lives in Settings (notionAuth.js); the page only points there
    this.navigate('settings');
    setTimeout(() => this.openSettingsPage('notion'), 60);
  },

  // ---------------------------------------------------------------- the sheet
  openJournalPicker({ preset = null } = {}) {
    haptic('tick');
    const cards = { host: blankCard(), deep: blankCard(), review: blankCard(), life: blankCard() };
    const index = preset ? PROMPT_ORDER.indexOf(preset) : 0;
    this.setState({ journalPick: { open: true, index: Math.max(0, index), cards, used: preset ? [preset] : [], fromHome: !!preset }, journalTagPop: null });
    // the three are written now, at the tap, never ahead of time
    for (const k of PROMPT_ORDER) this.loadJournalPrompt(k, 0, null);
  },
  closeJournalPicker() {
    this.setState((s) => (s.journalPick ? { journalPick: { ...s.journalPick, open: false } } : null));
  },
  setJournalPickIndex(i) {
    this.setState((s) => (s.journalPick ? { journalPick: { ...s.journalPick, index: Math.max(0, Math.min(PROMPT_ORDER.length - 1, i)) } } : null));
  },
  patchJournalCard(kind, patch) {
    this.setState((s) => {
      if (!s.journalPick) return null;
      return { journalPick: { ...s.journalPick, cards: { ...s.journalPick.cards, [kind]: { ...s.journalPick.cards[kind], ...patch } } } };
    });
  },
  journalAnother(kind) {
    const card = this.state.journalPick?.cards?.[kind];
    if (!card || card.status === 'loading') return;
    haptic('tick');
    this.loadJournalPrompt(kind, (card.turn || 0) + 1, card.prompt);
  },
  loadJournalPrompt(kind, turn, avoid) {
    this.patchJournalCard(kind, { status: 'loading', turn, error: null });
    if (this.journalIsDemo()) {
      setTimeout(() => {
        if (kind === 'host') this.patchJournalCard(kind, { status: 'ready', prompt: OPENERS.host[turn % OPENERS.host.length], meta: { kind, tone: ['curious', 'blunt', 'personal'][turn % 3], demo: true } });
        else if (kind === 'deep') this.patchJournalCard(kind, { status: 'ready', prompt: DEMO_DEEP[turn % DEMO_DEEP.length], meta: { kind, demo: true } });
        else if (kind === 'review') {
          // the same concept the demo Home shows today, so the two agree
          const concept = this.currentReviewItem?.()?.title || DEMO_REVIEW.concept;
          const prompt = concept === DEMO_REVIEW.concept ? DEMO_REVIEW.prompt : `Today's review is ${concept}. Where did it show up in your week, and what would you do differently with it tomorrow?`;
          this.patchJournalCard(kind, { status: 'ready', prompt, meta: { kind, concept, demo: true } });
        }
        else {
          const l = DEMO_LIFE[turn % DEMO_LIFE.length];
          this.patchJournalCard(kind, { status: 'ready', prompt: l.prompt, meta: { kind, source: l.source, from: l.from, sources: DEMO_LIFE_SOURCES, demo: true } });
        }
      }, turn ? 420 : 800);
      return;
    }
    const conn = getConnection();
    // the interview always has a question: one the app keeps, and said so
    const kept = () => { const list = OPENERS.host.filter((q) => q !== avoid); this.patchJournalCard('host', { status: 'ready', prompt: list[Math.floor(Math.random() * list.length)], meta: { kind, kept: true } }); };
    api.journalPrompts(conn, kind, { turn, avoid }).then((r) => {
      if (r.empty) { this.patchJournalCard(kind, { status: 'empty', error: r.reason, meta: r.meta }); return; }
      this.patchJournalCard(kind, { meta: r.meta });
      this.startPoll(`journalPrompt-${kind}`, () => api.journalPromptJob(conn, r.jobId), {
        onReady: (job) => this.patchJournalCard(kind, { status: 'ready', prompt: job.result.prompt, meta: { ...r.meta, ...job.result } }),
        onError: () => (kind === 'host' ? kept() : this.patchJournalCard(kind, { status: 'error', error: "Couldn't write this one." })),
      });
    }).catch((e) => {
      if (kind === 'host') { kept(); return; }
      const off = /off/i.test(e.message || '');
      this.patchJournalCard(kind, { status: off ? 'off' : 'error', error: off ? 'Prompts are off in Settings (the journal-prompt lane).' : "Couldn't write this one." });
    });
  },
  journalToggleUse(kind) {
    const p = this.state.journalPick;
    if (!p || p.cards[kind]?.status !== 'ready') return;
    haptic('tick');
    const used = p.used.includes(kind) ? p.used.filter((k) => k !== kind) : [...p.used, kind];
    this.setState({ journalPick: { ...p, used } });
  },
  // Write: each chosen prompt is answered in turn, each saved as its own entry
  journalWrite() {
    const p = this.state.journalPick;
    if (!p) return;
    const queue = PROMPT_ORDER.filter((k) => p.used.includes(k) && p.cards[k].status === 'ready')
      .map((k) => ({ kind: k, tag: TAG_OF[k], prompt: p.cards[k].prompt, from: p.cards[k].meta?.from || (k === 'review' ? `Daily review: ${p.cards[k].meta?.concept || ''}` : null) }));
    if (!queue.length) return;
    haptic('commit');
    // the interview has follow-ups, so it opens the writing room; any others
    // he chose wait in the box behind it
    const host = queue.find((q) => q.kind === 'host');
    const rest = queue.filter((q) => q.kind !== 'host');
    this.setState({ journalPick: { ...p, open: false }, ...(rest.length ? { journalStep: { queue: rest, i: 0 } } : {}) });
    if (host) this.openJournalRoom({ way: 'host', opener: host.prompt });
  },
  cancelJournalStep() { this.setState({ journalStep: null }); },

  // ---------------------------------------------------------------- the writing room
  // (mockup 155, src/JournalRoom.jsx). A history level of its own, so the back
  // swipe closes it; its words live in the room and on the phone, not here.
  openJournalRoom(begin = null) {
    const st = window.history.state;
    if (st?.novaOverlay !== 'journalRoom') window.history.pushState({ novaDepth: depthOf(st) + 1, novaOverlay: 'journalRoom' }, '');
    this.setState({ journalRoom: { begin } });
  },
  // the saved page closes with the same receipt every entry gets; its Undo
  // takes the entry back and puts his words in the room again
  journalRoomReceipt() {
    const r = this.roomSaved;
    this.roomSaved = null;
    if (!r) return;
    tickReceipt({ key: `journal:${r.novaId}`, label: 'entry', done: true, title: 'Saved to your Journal', undo: () => {
      this.unsaveJournalEntry(r.novaId);
      const room = readRoom();
      if (!room.all[r.way]) writeRoom({ ...room, all: { ...room.all, [r.way]: r.words } });
    } });
  },
  closeJournalRoom() {
    if (window.history.state?.novaOverlay === 'journalRoom') { window.history.back(); return; }
    if (this.state.journalRoom) this.setState({ journalRoom: null }, () => this.journalRoomReceipt());
  },
  journalRoomFromHistory() {
    const on = window.history.state?.novaOverlay === 'journalRoom';
    if (!on && this.state.journalRoom) { setTimeout(() => this.journalRoomReceipt(), 0); return { journalRoom: null }; }
    if (on && !this.state.journalRoom) return { journalRoom: { begin: null } };
    return {};
  },
  // one opening question, or '' in nine seconds: he never waits longer than that
  async askJournalHost() {
    const conn = getConnection();
    if (this.journalIsDemo() || !conn) return '';
    const until = Date.now() + 9000;
    const { jobId } = await api.journalPrompts(conn, 'host', { turn: Math.floor(Math.random() * 3) });
    while (jobId && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 500));
      const job = await api.journalPromptJob(conn, jobId);
      if (job.status === 'ready') return job.result.prompt;
      if (job.status === 'error') return '';
    }
    return '';
  },
  // Rejects only when the Mac refused it. `held` runs once the words are safe
  // in the send queue; `tell` reports each place as it answers.
  async saveJournalRoom(text, body, held, tell, back) {
    const payload = { text, tag: body.tag, ...(body.prompt ? { prompt: body.prompt } : {}), ...(body.promptFrom ? { promptFrom: body.promptFrom } : {}) };
    if (this.journalIsDemo()) {
      const { date, time } = nowParts();
      const entry = { time, category: 'personal', by: 'Hayden', author: 'hayden', tag: body.tag, prompt: body.prompt || null, promptFrom: body.promptFrom || null, words: text, text, novaId: `${date}T${time}-demo${Date.now() % 100000}`, demoNew: true };
      this.setJournalDemoDays((days) => (days.some((d) => d.date === date) ? days.map((d) => (d.date === date ? { ...d, sections: [...d.sections, entry] } : d)) : [{ date, sections: [entry] }, ...days]));
      this.roomSaved = { novaId: entry.novaId, ...back };
      held(); tell({ journal: 'ok', notion: 'ok' });
      return;
    }
    const conn = getConnection();
    const key = newIdempotencyKey('journal');
    if (holdSending(key, payload)) held();
    let entry;
    try {
      ({ entry } = await withIdempotencyKey(key, () => api.addJournalEntry(conn, text, null, body)));
    } catch (e) {
      if (!isOfflineError(e)) { releaseSending(key); throw e; }
      this.enqueueOutbox('journal', text.slice(0, 44), payload, key);
      releaseSending(key); held();
      tell({ journal: 'wait', notion: 'wait' });
      return;
    }
    releaseSending(key); held();
    this.roomSaved = { novaId: entry.novaId, ...back };
    if (!this.state.journalRoom) this.journalRoomReceipt(); // he had already closed it
    this.setState((s) => ({ journalLanding: { ...s.journalLanding, [entry.novaId]: 'busy' } }));
    tell({ journal: 'ok' });
    this.refreshJournalEntries();
    // Notion is ticked when Notion has it
    for (let i = 0; i < 14; i++) {
      await new Promise((r) => setTimeout(r, i ? 1500 : 900));
      const n = await api.journalNotion(conn).catch(() => null);
      if (!n) continue;
      const at = n.entries?.[entry.novaId];
      if (at === 'ok') { this.setState({ liveNotionJournal: n, journalLanding: {} }); tell({ notion: 'ok' }); return; }
      if (n.state === 'not-connected') { this.setState({ liveNotionJournal: n, journalLanding: {} }); tell({ notion: 'off' }); return; }
    }
    this.refreshNotionJournal();
    tell({ notion: 'wait' });
  },

  // ---------------------------------------------------------------- saving
  submitJournalEntry() {
    const text = this.state.journalComposerText.trim();
    if (!text || this.state.journalSaveBusy) return;
    const step = this.state.journalStep;
    const cur = step ? step.queue[step.i] : null;
    const body = cur ? { tag: cur.tag, prompt: cur.prompt, promptFrom: cur.kind } : { tag: 'own' };
    const nextStep = step && step.i + 1 < step.queue.length ? { ...step, i: step.i + 1 } : null;
    const previousText = this.state.journalComposerText;
    haptic('commit');

    if (this.journalIsDemo()) {
      const { date, time } = nowParts();
      const novaId = `${date}T${time}-demo${Date.now() % 100000}`;
      const entry = { time, category: 'personal', by: 'Hayden', author: 'hayden', tag: body.tag, prompt: body.prompt || null, promptFrom: body.promptFrom || null, words: text, text, novaId, demoNew: true };
      this.setJournalDemoDays((days) => {
        const at = days.findIndex((d) => d.date === date);
        if (at === -1) return [{ date, sections: [entry] }, ...days];
        return days.map((d, i) => (i === at ? { ...d, sections: [...d.sections, entry] } : d));
      });
      this.setState({ journalComposerText: '', journalStep: nextStep, journalLanding: { ...this.state.journalLanding, [novaId]: 'busy' } });
      // vault first, then Notion: the glyph turns, says where it is, then rests
      setTimeout(() => this.setState((s) => ({ journalLanding: { ...s.journalLanding, [novaId]: 'wait' } })), 700);
      setTimeout(() => this.setState((s) => ({ journalLanding: { ...s.journalLanding, [novaId]: 'ok' } })), 1800);
      this.journalSavedReceipt(novaId, body.tag, cur);
      return;
    }

    const conn = getConnection();
    if (!conn) return;
    const idemKey = newIdempotencyKey('journal');
    // held on the phone BEFORE the box empties, until the Mac has it
    holdSending(idemKey, { text, ...body });
    this.setState({ journalSaveBusy: true, journalSaveError: null, journalComposerText: '', journalStep: nextStep });
    withIdempotencyKey(idemKey, () => api.addJournalEntry(conn, text, null, body)).then(({ entry }) => {
      releaseSending(idemKey);
      this.setState((s) => ({ journalSaveBusy: false, journalLanding: { ...s.journalLanding, [entry.novaId]: 'busy' } }));
      this.journalSavedReceipt(entry.novaId, body.tag, cur);
      this.refreshJournalEntries();
      // the server pushes to Notion a moment after the write; ask again then
      clearTimeout(this.notionPollT);
      this.notionPollT = setTimeout(() => this.refreshNotionJournal(), 4500);
    }).catch((e) => {
      if (isOfflineError(e)) {
        this.setState({ journalSaveBusy: false });
        this.enqueueOutbox('journal', text.slice(0, 44), { text, ...body }, idemKey);
        releaseSending(idemKey); // the Outbox has it now
        return;
      }
      // a real rejection must never eat what he wrote: it goes back in the
      // box, in front of anything he has typed there since
      this.setState((s) => {
        const since = s.journalComposerText.trim();
        return { journalSaveBusy: false, journalComposerText: since ? `${previousText.trim()}\n\n${since}` : previousText, journalStep: step, journalSaveError: e.message };
      }, () => releaseSending(idemKey));
    });
  },
  journalSavedReceipt(novaId, tag, cur) {
    const notion = this.state.liveNotionJournal?.state;
    const offline = this.state.connectionStatus === 'offline' || journalScenarioFromUrl().jdemo === 'offline';
    const where = offline ? 'Kept on this phone until your Mac answers' : this.journalIsDemo() || (notion && notion !== 'not-connected') ? 'Saved, Journal and Notion' : 'Saved to your Journal';
    tickReceipt({
      key: `journal:${novaId}`, label: 'entry', done: true,
      title: cur ? `Saved as ${TAG_WORD[tag]}${cur.kind === 'review' ? ', from the Daily review' : ''}` : where,
      undo: () => this.unsaveJournalEntry(novaId),
    });
  },
  unsaveJournalEntry(novaId) {
    // a line still waiting in the Outbox is taken back by leaving it
    if (isQueuedId(novaId)) { this.discardOutboxItem(queuedItemId(novaId)); return; }
    if (this.journalIsDemo()) {
      this.setJournalDemoDays((days) => days.map((d) => ({ ...d, sections: d.sections.filter((s) => s.novaId !== novaId) })).filter((d) => d.sections.length));
      return;
    }
    const conn = getConnection();
    api.unsaveJournalEntry(conn, novaId).then(() => this.refreshJournalEntries()).catch((e) => this.toastMsg('Could not take it back: ' + e.message));
  },

  // ---------------------------------------------------------------- tags
  openJournalTagPop(novaId, rect) {
    haptic('tick');
    this.setState({ journalTagPop: { novaId, x: rect.left, y: rect.bottom } });
  },
  closeJournalTagPop() { this.setState({ journalTagPop: null }); },
  retagJournalEntry(novaId, tag, { receipt = true, was = null } = {}) {
    const find = (days) => { for (const d of days || []) for (const s of d.sections) if (s.novaId === novaId) return s; return null; };
    const cur = find(this.journalIsDemo() ? this.journalDemoDays() : this.state.liveJournalEntries);
    const prev = was || cur?.tag || 'own';
    this.setState({ journalTagPop: null });
    if (!cur || prev === tag) return;
    haptic('commit');
    const apply = (days) => days.map((d) => ({ ...d, sections: d.sections.map((s) => (s.novaId === novaId ? { ...s, tag } : s)) }));
    const undo = () => this.retagJournalEntry(novaId, prev, { receipt: false, was: tag });
    if (this.journalIsDemo()) {
      this.setJournalDemoDays(apply);
    } else {
      const conn = getConnection();
      this.setState((s) => ({ liveJournalEntries: apply(s.liveJournalEntries || []) }));
      api.retagJournalEntry(conn, novaId, tag).then(() => {
        clearTimeout(this.notionPollT);
        this.notionPollT = setTimeout(() => this.refreshNotionJournal(), 4500);
      }).catch((e) => { this.toastMsg('Could not retag: ' + e.message); this.refreshJournalEntries(); });
    }
    if (receipt) tickReceipt({ key: `jtag:${novaId}`, label: 'tag', done: true, title: `Tagged ${TAG_WORD[tag]}${this.journalIsDemo() || this.state.liveNotionJournal?.state === 'synced' ? ' · Notion too' : ''}`, undo });
    else this.toastMsg(`Back to ${TAG_WORD[tag]}`);
  },

  // ---------------------------------------------------------------- filters
  toggleJournalFilter(open) { this.setState((s) => ({ journalFilterOpen: open ?? !s.journalFilterOpen })); },
  setJournalTagFilter(t) { this.setState({ journalTagFilter: t }); },
  setJournalWho(w) { this.setState({ journalWho: w }); },
  clearJournalFilters() { this.setState({ journalTagFilter: 'all', journalWho: 'all', journalFilter: 'all' }); },

  // ---------------------------------------------------------------- Home
  // "Write on it": the Journal opens with today's Daily review prompt chosen
  openJournalFromReview() {
    this.navigate('journal');
    setTimeout(() => this.openJournalPicker({ preset: 'review' }), 60);
  },
};
