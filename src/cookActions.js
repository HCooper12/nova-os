import { api, getConnection } from './api.js';
import { tickReceipt } from './receipt.js';
import { haptic } from './haptics.js';
import { cookAct } from './cookSession.js';
import { netWeight } from './batchMath.js';

// COOKING (mockup 148), installed on App.prototype like the Journal's actions. Two
// things: a pot weighed once and split (frames 1 to 7), and several recipes in one
// cook (frames A to D). While he cooks, a tap happens here first and is sent behind
// it; the cook is on this phone and on the Mac, so a closed app or a sleeping Mac
// loses nothing.

const KEY = 'novaos.cook';
const SPEAK = 'novaos.cookSpeak';
const keep = (session, acts) => { try { if (session) localStorage.setItem(KEY, JSON.stringify({ session, acts })); else localStorage.removeItem(KEY); } catch { /* the Mac has it too */ } };
export const cookFromDevice = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
export const cookSpeaks = () => { try { return localStorage.getItem(SPEAK) === 'on'; } catch { return false; } };
const need = (app) => { const c = getConnection(); if (!c) app.toastMsg('Your recipes live on the Mac. Reconnect and try again.'); return c; };

export const cookActions = {
  // ---------------------------------------------------------- the picker --
  openCook(ids = []) {
    if (this.state.liveCook) { this.setState({ cookOpen: true }); return; }
    if (!need(this)) return;
    const want = [...new Set(ids)].slice(0, 6);
    this.setState({ cookSheet: { view: 'pick', ids: want, plan: null, loading: false, error: '', q: '' } }, () => { if (want.length) this.cookPlan(); });
  },
  closeCookSheet() { this.cookPlanTok = null; this.setState({ cookSheet: null }); },
  patchCookSheet(p) { this.setState((s) => (s.cookSheet ? { cookSheet: { ...s.cookSheet, ...p } } : null)); },
  cookToggle(id) {
    const c = this.state.cookSheet;
    if (!c) return;
    haptic('tick');
    const on = c.ids.includes(id);
    if (!on && c.ids.length >= 6) { this.toastMsg('Six dishes is as many as one cook can hold.'); return; }
    this.setState({ cookSheet: { ...c, ids: on ? c.ids.filter((x) => x !== id) : [...c.ids, id], adding: false, q: '' } }, () => this.cookPlan());
  },
  // the plan for what is picked; the first time a recipe is used Claude reads it
  cookPlan() {
    const conn = getConnection(), c = this.state.cookSheet;
    if (!conn || !c) return;
    const tok = this.cookPlanTok = {};
    if (!c.ids.length) { this.patchCookSheet({ plan: null, loading: false, error: '' }); return; }
    this.patchCookSheet({ loading: true, error: '' });
    api.cookPlan(conn, c.ids).then((plan) => { if (this.cookPlanTok === tok) this.patchCookSheet({ plan, loading: false }); })
      .catch((e) => { if (this.cookPlanTok === tok) this.patchCookSheet({ loading: false, error: e.message, plan: null }); });
  },
  cookKit(kit) {
    const conn = need(this);
    if (!conn) return;
    this.patchCookSheet({ plan: this.state.cookSheet?.plan ? { ...this.state.cookSheet.plan, kit: { ...this.state.cookSheet.plan.kit, ...kit } } : null, kit: { ...(this.state.cookSheet?.kit || {}), ...kit } });
    clearTimeout(this.cookKitT);
    this.cookKitT = setTimeout(() => api.cookKit(conn, kit).then(() => this.cookPlan()).catch((e) => this.toastMsg(`Could not save that: ${e.message}`)), 350);
  },
  cookTime(recipeId, stepId, mins) {
    const conn = need(this);
    if (!conn || !(mins > 0)) return;
    const c = this.state.cookSheet;
    if (c?.plan?.steps) this.patchCookSheet({ plan: { ...c.plan, steps: { ...c.plan.steps, [recipeId]: c.plan.steps[recipeId].map((s) => (s.id === stepId ? { ...s, mins, from: 'set' } : s)) } } });
    api.cookTimes(conn, recipeId, { [stepId]: mins }).then(() => this.cookPlan()).catch((e) => { this.toastMsg(`Could not save that time: ${e.message}`); this.cookPlan(); });
  },
  cookStart() {
    const conn = need(this), c = this.state.cookSheet;
    if (!conn || !c?.plan?.ready || c.starting) return;
    haptic('commit');
    this.patchCookSheet({ starting: true });
    api.cookStart(conn, c.ids, Date.now()).then(({ session }) => {
      this.cookTouched = Date.now();
      this.cookNow = session;
      this.cookActs = [];
      keep(session, []);
      this.setState({ liveCook: session, cookSheet: null, cookOpen: true });
      this.cookSay(session);
      // what each dish weighs raw is looked up now, not when he is holding the pot
      session.recipes.reduce((p, d) => p.then(() => api.batchStart(conn, d.id)).catch(() => {}), Promise.resolve());
    }).catch((e) => { this.patchCookSheet({ starting: false }); this.toastMsg(e.message); });
  },

  // --------------------------------------------------------- while he cooks --
  /** What the Mac says is cooking; a tap still on its way here is newer. */
  takeCook(session) {
    if ((this.cookActs || []).length) { this.cookFlush(); return; }
    const mine = this.state.liveCook;
    // an answer that set out before his last tap would put that tap back
    if (this.cookActedAt && Date.now() - this.cookActedAt < 4000 && session?.id === mine?.id) return;
    // an answer the Mac gave before the cook began (or before it ended) is old news
    if (this.cookTouched && Date.now() - this.cookTouched < 12_000 && (session?.id || null) !== (mine?.id || null)) return;
    this.cookNow = session || null;
    keep(session, []);
    this.setState({ liveCook: session || null, ...(session ? {} : { cookOpen: false }) });
  },
  cookDo(type, more = {}) {
    // two acts in one breath (weighed, then done): the second must see the first,
    // and React has not painted it yet
    const s = this.cookNow?.id && this.cookNow.id === this.state.liveCook?.id ? this.cookNow : this.state.liveCook;
    if (!s) return;
    const act = { key: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, type, at: Date.now(), ...more };
    const next = cookAct(s, act);
    if (next === s) return;
    this.cookNow = next;
    this.cookActedAt = Date.now();
    if (type === 'done') haptic('tick');
    this.cookActs = [...(this.cookActs || []), act];
    keep(next, this.cookActs);
    this.setState({ liveCook: next });
    if (next.turn && next.turn !== s.turn) this.cookSay(next);
    clearTimeout(this.cookFlushT);
    this.cookFlushT = setTimeout(() => this.cookFlush(), 250);
  },
  cookFlush() {
    const conn = getConnection(), s = this.state.liveCook, acts = this.cookActs || [];
    if (!conn || !s || !acts.length || this.cookSending) return Promise.resolve();
    this.cookSending = true;
    return api.cookAct(conn, s.id, acts).then((r) => {
      const sent = new Set(acts.map((a) => a.key));
      this.cookActs = (this.cookActs || []).filter((a) => !sent.has(a.key));
      if (r.gone) { this.cookActs = []; keep(null); this.setState({ liveCook: r.session || null, cookOpen: !!r.session && this.state.cookOpen }); return; }
      keep(this.state.liveCook, this.cookActs);
    }).catch(() => { /* kept: the next tap, or the next look, sends them */ }).finally(() => { this.cookSending = false; if ((this.cookActs || []).length && getConnection()) { clearTimeout(this.cookFlushT); this.cookFlushT = setTimeout(() => this.cookFlush(), 4000); } });
  },
  cookSpeakToggle() {
    const on = !this.state.cookSpeak;
    try { localStorage.setItem(SPEAK, on ? 'on' : 'off'); } catch { /* this cook only */ }
    haptic('tick');
    this.setState({ cookSpeak: on }, () => { if (on) this.cookSay(this.state.liveCook); });
  },
  cookSay(session, line = null) {
    if (!this.state.cookSpeak || !session) return;
    const r = session.rows.find((x) => x.id === session.turn);
    const text = line || (r ? `${r.say}. ${r.tell}` : null);
    if (text) { try { this.speakTtsSentence(text); } catch { /* it is on the screen */ } }
  },
  cookStop() {
    const conn = need(this), s = this.state.liveCook;
    if (!conn || !s) return;
    this.cookActs = []; keep(null); this.cookTouched = Date.now();
    this.setState({ liveCook: null, cookOpen: false });
    api.cookStop(conn, s.id).then(() => tickReceipt({ key: `cook-stop:${s.id}`, label: 'The cook', done: true, title: 'Stopped cooking', undo: () => {
      api.cookResume(conn, s.id).then(({ session }) => { keep(session, []); this.cookTouched = Date.now(); this.setState({ liveCook: session, cookOpen: true }); }).catch((e) => this.toastMsg(e.message));
    } })).catch((e) => { this.setState({ liveCook: s }); this.toastMsg(`Could not stop it: ${e.message}`); });
  },
  // the pot, when its turn comes: the same screens as one pot on its own
  cookWeigh(recipeId) { this.openBatch(recipeId, { stage: 'pot', fromCook: true }); },
  cookFinish(counts) {
    const conn = need(this), s = this.state.liveCook;
    if (!conn || !s || this.state.cookFinishing) return;
    haptic('commit');
    this.setState({ cookFinishing: true });
    this.cookFlush().then(() => api.cookFinish(conn, s.id, counts, Date.now())).then((r) => {
      this.cookActs = []; keep(null); this.cookTouched = Date.now();
      this.setState({ liveCook: null, cookOpen: false, cookFinishing: false, cookReceipt: { ...r, session: s }, ...(r.batches ? { liveBatches: r.batches } : {}) });
      this.reloadFridge();
      this.navigate('recipes');
    }).catch((e) => { this.setState({ cookFinishing: false }); this.toastMsg(`Could not finish it: ${e.message}`); });
  },
  cookUndo() {
    const conn = need(this), r = this.state.cookReceipt;
    if (!conn || !r?.recordId) return;
    this.setState({ cookReceipt: null });
    api.inboxUndo(conn, r.recordId).then(() => api.cook(conn)).then(({ session }) => { keep(session, []); this.cookTouched = Date.now(); this.setState({ liveCook: session }); this.reloadFridge(); this.toastMsg('Out of the fridge again. The cook is still open'); })
      .catch((e) => { this.setState({ cookReceipt: r }); this.toastMsg(`Could not undo: ${e.message}`); });
  },
  clearCookReceipts() { if (this.state.cookReceipt || this.state.batchReceipt) this.setState({ cookReceipt: null, batchReceipt: null }); },

  // ---------------------------------------------------------------- one pot --
  openBatch(recipeId, { stage = 'in', fromCook = false } = {}) {
    const conn = need(this);
    if (!conn) return;
    const name = (this.state.liveRecipes || []).find((r) => r.id === recipeId)?.name || '';
    this.setState({ batchSheet: { recipeId, name, stage, fromCook, loading: true, lines: [], pots: [], zeroed: false, readings: [''], pot: null, meals: null, split: true, error: '' } });
    api.batchStart(conn, recipeId).then((b) => {
      // the pot he used last is the pot he is likely using now
      this.patchBatch({ loading: false, name: b.name, lines: b.lines.map((l, i) => ({ ...l, id: i, was: l.grams })), pots: b.pots, pot: b.pots[0] || null, makes: b.makes, fit: b.fit, last: b.last, meals: b.meals || b.fit?.meals || 6 }, recipeId);
    }).catch((e) => this.patchBatch({ loading: false, error: e.message }, recipeId));
  },
  patchBatch(p, recipeId = null) { this.setState((s) => (s.batchSheet && (!recipeId || s.batchSheet.recipeId === recipeId) ? { batchSheet: { ...s.batchSheet, ...(typeof p === 'function' ? p(s.batchSheet) : p) } } : null)); },
  closeBatch() { this.setState({ batchSheet: null }); },
  batchLine(id, grams) { this.patchBatch((b) => ({ lines: b.lines.map((l) => (l.id === id ? { ...l, grams } : l)) })); },
  batchAdd(text) {
    const conn = need(this), b = this.state.batchSheet;
    if (!conn || !b || !text.trim() || b.addBusy) return;
    this.patchBatch({ addBusy: true });
    api.batchLineFor(conn, b.recipeId, text.trim()).then(({ line }) => this.patchBatch((x) => ({ lines: [...x.lines, { ...line, seasoning: false, id: `n${x.lines.length}`, was: line.grams, added: true }], adding: false, addBusy: false })))
      .catch((e) => { this.patchBatch({ addBusy: false }); this.toastMsg(e.message); });
  },
  // the card's own count, put right: "it was seven tubs"
  batchCount(id, meals) {
    const conn = need(this);
    if (!conn || !(meals > 0)) return;
    this.setState((s) => (s.liveBatches ? { liveBatches: { ...s.liveBatches, open: s.liveBatches.open.map((b) => (b.id === id ? { ...b, meals, meal: b.meal ? { ...b.meal, meals } : null } : b)) } } : null));
    clearTimeout(this.batchCountT);
    this.batchCountT = setTimeout(() => api.batchEdit(conn, id, { meals }).then(({ batch }) => { this.setState((s) => (s.liveBatches ? { liveBatches: { ...s.liveBatches, open: s.liveBatches.open.map((b) => (b.id === id ? batch : b)) } } : null)); this.reloadFridge(); }).catch((e) => { this.toastMsg(`Could not change it: ${e.message}`); this.reloadFridge(); }), 700);
  },
  saveBatch({ counted = false } = {}) {
    const conn = need(this), b = this.state.batchSheet;
    if (!conn || !b || b.saving) return;
    haptic('commit');
    this.patchBatch({ saving: true, error: '' });
    const gross = b.readings.reduce((n, x) => n + (Number(x) || 0), 0);
    const cooked = b.zeroed ? { net: gross } : { gross, pot: (b.pot?.grams || 0) * b.readings.filter((x) => Number(x) > 0).length, potName: b.pot?.name || '' };
    api.batchCreate(conn, { recipeId: b.recipeId, name: b.name, lines: b.lines.map(({ name, grams, per100, source, sourced }) => ({ name, grams: Number(grams) || null, per100, source, sourced })), counted, meals: counted || b.split ? b.meals : null, ...(counted ? {} : { cooked: b.zeroed ? cooked : { net: netWeight(cooked), pot: b.pot?.grams || 0, potName: b.pot?.name || '' } }) }).then((r) => {
      const fromCook = b.fromCook;
      this.setState({ batchSheet: null, ...(fromCook ? {} : { batchReceipt: { batch: r.batch, recordId: r.recordId, covers: r.covers, check: r.check } }) });
      if (fromCook) { this.cookDo('weighed', { id: b.recipeId, mins: r.batch.id }); this.cookDo('done'); } else this.navigate('recipes');
      this.reloadFridge();
    }).catch((e) => this.patchBatch({ saving: false, error: e.message }));
  },
  batchUndo() {
    const conn = need(this), r = this.state.batchReceipt;
    if (!conn || !r?.recordId) return;
    this.setState({ batchReceipt: null });
    api.inboxUndo(conn, r.recordId).then(() => this.reloadFridge()).catch((e) => { this.setState({ batchReceipt: r }); this.toastMsg(`Could not undo: ${e.message}`); });
  },
  reloadFridge() {
    const conn = getConnection();
    if (!conn) return;
    this.noteLocalWrite?.('rotation');
    this.refreshSlices(['batches', 'rotation', 'onePlan', 'foodLog', 'inbox']);
  },

  // -------------------------------------------------------- eating from one --
  openPortion(batchId) { this.setState({ potSheet: { id: batchId, grams: '', other: false } }); },
  patchPortion(p) { this.setState((s) => (s.potSheet ? { potSheet: { ...s.potSheet, ...p } } : null)); },
  closePortion() { this.setState({ potSheet: null }); },
  logPortion({ grams = null, meals = null }) {
    const conn = need(this), p = this.state.potSheet;
    if (!conn || !p || p.saving) return;
    haptic('commit');
    this.patchPortion({ saving: true });
    api.batchLog(conn, p.id, { grams, meals }).then(({ entry, day }) => {
      this.setState({ potSheet: null });
      this.reloadFridge();
      tickReceipt({ key: `pot:${entry.id}`, label: entry.name, done: true, title: `Logged ${entry.name}`, undo: () => api.deleteFoodLogEntry(conn, entry.id, day.date).then(() => this.reloadFridge()).catch((e) => this.toastMsg(`Could not undo: ${e.message}`)) });
    }).catch((e) => { this.patchPortion({ saving: false }); this.toastMsg(e.message); });
  },
  takeFromPot(id, body) {
    const conn = need(this);
    if (!conn) return;
    api.batchTake(conn, id, body).then(({ batch, recordId }) => {
      this.setState({ potSheet: null }); this.reloadFridge();
      tickReceipt({ key: `take:${recordId}`, label: batch.name, done: true, title: `${batch.name}: ${batch.left.meals ?? 0} left`, undo: () => api.inboxUndo(conn, recordId).then(() => this.reloadFridge()).catch((e) => this.toastMsg(`Could not undo: ${e.message}`)) });
    }).catch((e) => this.toastMsg(e.message));
  },
  // one across from the freezer, the night before
  thawOne(id) {
    const conn = need(this);
    if (!conn || this.state.thawing === id) return;
    haptic('commit');
    this.setState({ thawing: id });
    api.batchThaw(conn, id).then(({ batch, recordId }) => {
      this.setState((s) => ({ thawing: null, liveBatches: s.liveBatches ? { ...s.liveBatches, open: s.liveBatches.open.map((b) => (b.id === id ? batch : b)) } : s.liveBatches }));
      tickReceipt({ key: `thaw:${recordId}`, label: batch.name, done: true, title: 'In the fridge for tomorrow', undo: () => api.inboxUndo(conn, recordId).then(() => this.reloadFridge()).catch((e) => this.toastMsg(`Could not undo: ${e.message}`)) });
    }).catch((e) => { this.setState({ thawing: null }); this.toastMsg(e.message); });
  },
};
