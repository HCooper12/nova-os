// STEPS ON HIS MAC (the portal, mockup 134).
//
// Some walls only a person at the Mac can pass: Nova's own browser is signed
// out of Instagram, so the Watcher cannot read the reel he sent. Nova raises
// a STEP: one card on his phone with "Open your Mac", which opens the portal
// on the right window. CODE watches for the step to be done (a cookie
// appears, Screen Sharing starts listening) and marks it done; a model never
// decides that, and never writes here. A step can be raised, completed,
// dismissed or expire, and that is the whole life of it.
//
// Honest degradation: a failed alert never fails the step; a check that
// throws is logged once and tried again; nothing is invented.

import { readFileSync, existsSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DIR = () => path.join(dataRoot(), 'portal');
const FILE = () => path.join(DIR(), 'steps.json');

export const STEPS_MAX = 50;
export const EXPIRE_MS = 24 * 3600_000;
export const SLOW_AFTER_MS = 2 * 60_000;
export const SLOW_EVERY_MS = 10_000;
export const AGENTS = ['watcher', 'nova', 'commander', 'researcher', 'coach', 'librarian', 'mealprep', 'leader', 'practice', 'guardian', 'cfo'];
const SOURCE = { watcher: 'from the Watcher', nova: 'from Nova', commander: 'from the Commander', researcher: 'from the Researcher', coach: 'from Coach', librarian: 'from the Librarian', mealprep: 'from Meal Prep', leader: 'from the Leader', practice: 'from Practice', guardian: 'from the Guardian', cfo: 'from the CFO' };

const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// cut on a word boundary, never mid-word; no ellipsis (these are labels)
export function clipWords(s, max) {
  const t = flat(s);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  if (t[max] === ' ') return cut.trim();
  const at = cut.lastIndexOf(' ');
  return (at > 0 ? cut.slice(0, at) : cut).replace(/[,.;:\s-]+$/, '');
}

/* ------------------------------------------------------------------ deps -- */
const real = {
  now: () => Date.now(),
  raiseAlert: async (a) => (await import('./alerts.js')).raiseAlert(a),
  markActed: async (id, how) => (await import('./alerts.js')).markActed(id, how),
  // launches a whole Chrome on Nova's profile: see PROFILE_EVERY_MS
  profileCookies: async () => (await import('./watchAuth.js')).profileCookies(),
  // tests turn this off: preparing a sign-in step launches Chrome
  openEagerly: true,
  probeSharing: async () => {
    try {
      const { probeRfb } = await import('./rfb.js');
      const r = await probeRfb({ host: '127.0.0.1', port: 5900 });
      return !!r?.listening;
    } catch { return false; }
  },
};
let deps = { ...real };
// tests never launch Chrome unless they ask to (openEagerly: true with a faked launch)
export function _setStepDepsForTests(over = {}) { deps = { ...real, openEagerly: false, ...over }; }

/* ----------------------------------------------------------------- store -- */
let queue = Promise.resolve();
function locked(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}
function read() {
  try {
    if (!existsSync(FILE())) return [];
    const j = JSON.parse(readFileSync(FILE(), 'utf8'));
    return Array.isArray(j?.steps) ? j.steps : [];
  } catch { return []; }
}
async function write(steps) {
  await mkdir(DIR(), { recursive: true });
  const tmp = `${FILE()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ steps: steps.slice(0, STEPS_MAX) }, null, 2));
  await rename(tmp, FILE());
}

const warned = new Set();
function warnOnce(key, msg) { if (warned.has(key)) return; warned.add(key); console.log(`mac steps: ${msg}`); }

/* ------------------------------------------------------------ the kinds -- */
const kinds = new Map(); // kind → { check, onDone, prepare }
export function registerStepKind(kind, impl = {}) { kinds.set(kind, impl); }

// Reading Nova's cookie jar while its window is CLOSED means launching a
// whole Chrome on the profile (watchAuth.profileCookies → withPage): seconds
// of CPU each time, and leftover Chromes have eaten this Mac's cores before
// (23 Nov). So the open window is read every tick (one CDP call), and a
// closed one at most every five minutes from the moment the step was raised,
// plus once right after he closes the window himself.
export const PROFILE_EVERY_MS = 5 * 60_000;
const lastProfileRead = new Map(); // step id → ms of the last launch

const checks = {
  'browser-session': async (step) => {
    const { signedIn } = await import('./watchAuth.js');
    const br = await import('./browserResearch.js');
    const platform = step.check?.platform;
    const w = br.signInWindowState();
    if (w.open) return signedIn(await br.signInCookies(), platform);
    const now = deps.now();
    const last = lastProfileRead.get(step.id) || Date.parse(step.raisedAt) || 0;
    const closedSince = (w.closedAt || 0) > last;
    if (!closedSince && now - last < PROFILE_EVERY_MS) return false;
    lastProfileRead.set(step.id, now);
    return signedIn(await deps.profileCookies(), platform);
  },
  'screen-sharing': async () => deps.probeSharing(),
};
export const CHECKS = checks;

registerStepKind('browser-sign-in', {
  check: checks['browser-session'],
  prepare: async (step) => (await import('./browserResearch.js')).openSignInForStep(step.check?.platform),
  onDone: async () => (await import('./browserResearch.js')).closeSignInWindow(),
});

/* ------------------------------------------------------------------ API -- */
export async function raiseStep(input = {}) {
  const dedupeKey = input.dedupeKey ? String(input.dedupeKey).slice(0, 120) : null;
  return locked(async () => {
    const steps = read();
    if (dedupeKey) {
      const open = steps.find((s) => s.status === 'waiting' && s.dedupeKey === dedupeKey);
      if (open) return open;
    }
    const title = clipWords(input.title, 60);
    if (!title) throw new Error('a step needs a title');
    const agent = AGENTS.includes(input.agent) ? input.agent : 'nova';
    const step = {
      id: `ms_${randomBytes(6).toString('hex')}`,
      kind: String(input.kind || 'step').slice(0, 40),
      title,
      where: clipWords(input.where, 90),
      then: clipWords(input.then, 60),
      agent,
      check: input.check && typeof input.check === 'object' ? input.check : null,
      focus: input.focus || null,
      continueWith: input.continueWith || null,
      dedupeKey,
      status: 'waiting',
      raisedAt: new Date(deps.now()).toISOString(),
      doneAt: null,
      endedBy: null,
      alertId: null,
    };
    try {
      const r = await deps.raiseAlert({
        tier: 'now', kind: 'mac-step', label: 'YOUR MAC', what: title, where: 'On your Mac', source: SOURCE[agent],
        // Home with the portal over it (App.consumeDeepLink reads ?portal=)
        action: { label: 'Open your Mac', open: `#/mission?portal=${step.id}` },
        dedupeKey: `mac-step:${step.id}`,
      });
      step.alertId = r?.id || null;
    } catch (e) { warnOnce('alert', `the alert for a step could not be raised (${String(e.message).slice(0, 80)})`); }
    await write([step, ...steps]);
    return step;
  });
}

export function listSteps({ status } = {}) {
  const now = deps.now();
  return read().map((s) => (s.status === 'waiting' && now - Date.parse(s.raisedAt) >= EXPIRE_MS ? { ...s, status: 'expired' } : s))
    .filter((s) => !status || s.status === status);
}
export function getStep(id) { return listSteps().find((s) => s.id === id) || null; }

async function end(id, status, endedBy, how) {
  const out = await locked(async () => {
    const steps = read();
    const s = steps.find((x) => x.id === id);
    if (!s || s.status !== 'waiting') return null;
    s.status = status;
    s.endedBy = endedBy || null;
    s.doneAt = new Date(deps.now()).toISOString();
    await write(steps);
    return { ...s };
  });
  if (out?.alertId && how) { try { await deps.markActed(out.alertId, how); } catch { /* the receipt is best effort */ } }
  return out;
}
export const completeStep = (id, { endedBy = 'code' } = {}) => end(id, 'done', endedBy, 'tapped');
export const dismissStep = (id) => end(id, 'dismissed', 'him', 'dismissed');

export async function expireSteps() {
  const now = deps.now();
  const old = read().filter((s) => s.status === 'waiting' && now - Date.parse(s.raisedAt) >= EXPIRE_MS);
  for (const s of old) await end(s.id, 'expired', 'time', null);
  return old.length;
}

/* ---------------------------------------------------------------- watch -- */
const lastRun = new Map(); // id → ms of its last check
export async function runChecksOnce() {
  await expireSteps();
  const now = deps.now();
  for (const s of read().filter((x) => x.status === 'waiting')) {
    const impl = kinds.get(s.kind) || {};
    const fn = (s.check?.type && checks[s.check.type]) || impl.check;
    if (!fn) continue;
    const waited = now - Date.parse(s.raisedAt);
    const gap = waited >= SLOW_AFTER_MS ? SLOW_EVERY_MS : 0;
    if (gap && now - (lastRun.get(s.id) || 0) < gap) continue;
    lastRun.set(s.id, now);
    let ok = false;
    try { ok = !!(await fn(s)); } catch (e) { warnOnce(s.id, `a check for "${s.title}" threw (${String(e.message).slice(0, 80)}); trying again`); continue; }
    if (!ok) continue;
    const done = await completeStep(s.id, { endedBy: 'code' });
    lastRun.delete(s.id);
    if (done && impl.onDone) { try { await impl.onDone(done); } catch (e) { warnOnce(`${s.id}:done`, `the follow-up for "${s.title}" failed (${String(e.message).slice(0, 80)})`); } }
  }
}

let timer = null;
export function startStepWatch({ intervalMs = 2000 } = {}) {
  if (timer) return;
  timer = setInterval(() => {
    // runs only while a step waits
    if (!read().some((s) => s.status === 'waiting')) return;
    runChecksOnce().catch(() => {});
  }, intervalMs);
  timer.unref?.();
}
export function stopStepWatch() { if (timer) clearInterval(timer); timer = null; lastRun.clear(); lastProfileRead.clear(); }

/* ------------------------------------------------------- first caller -- */
/** The Watcher found Nova's browser signed out: raise the one step for it. Never throws. */
export async function raiseSignInStep(url) {
  try {
    const { platformOf, PLATFORMS } = await import('./watchAuth.js');
    const before = listSteps({ status: 'waiting' }).length;
    const platform = platformOf(url);
    if (!platform) return null;
    const p = PLATFORMS[platform];
    const reel = platform === 'instagram' && /\/(reel|reels|tv)\//i.test(url);
    const video = reel || platform === 'tiktok' || (platform === 'x' && /\/video\//i.test(url));
    const step = await raiseStep({
      kind: 'browser-sign-in', title: `Sign in to ${p.name}`, where: 'My browser is open on your Mac.',
      then: reel ? 'Then I watch the reel' : video ? 'Then I watch it' : 'Then I read it', agent: 'watcher',
      check: { type: 'browser-session', platform }, continueWith: { type: 'link', url },
      dedupeKey: `browser-sign-in:${platform}`,
    });
    // a NEW step opens Nova's window now, not when he taps Open, so the card's
    // live picture shows the sign-in waiting for him (mockup 134). Never
    // awaited: the turn that met the wall does not wait for Chrome.
    if (step && listSteps({ status: 'waiting' }).length > before && deps.openEagerly) prepareStep(step.id).catch(() => {});
    return step;
  } catch (e) { warnOnce('signin', `could not raise the sign-in step (${String(e.message).slice(0, 80)})`); return null; }
}

/** Keep where the step's window is (screen points), so the card's live
 *  picture and the portal open onto it. */
export async function setStepFocus(id, { focus = null, screen = null } = {}) {
  return locked(async () => {
    const steps = read();
    const s = steps.find((x) => x.id === id);
    if (!s) return null;
    s.focus = focus || null;
    s.screen = screen || null;
    await write(steps);
    return { ...s };
  });
}

export async function prepareStep(id) {
  const s = getStep(id);
  if (!s) return { status: 404, error: 'No such step.' };
  if (s.status !== 'waiting') return { status: 409, error: `That step is already ${s.status}.` };
  const impl = kinds.get(s.kind);
  if (!impl?.prepare) return { status: 200, step: s, focus: s.focus || null, screen: s.screen || null };
  try {
    const r = await impl.prepare(s);
    const kept = r?.focus ? await setStepFocus(s.id, { focus: r.focus, screen: r.screen || null }) : null;
    return { status: 200, step: kept || s, focus: r?.focus || null, screen: r?.screen || null };
  } catch (e) { return { status: 500, error: String(e.message || 'The window could not be opened.').slice(0, 200) }; }
}
