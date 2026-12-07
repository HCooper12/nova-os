// "I'LL REMIND YOU NEXT TIME YOU'RE AT THE MAC" (mockup 134 frame 10).
//
// The portal needs Apple's Screen Sharing, and only a person at the Mac can
// switch it on (macOS refuses it from a script since 12.1). So when the
// portal was WANTED while sharing was off (a step waited, or he asked for his
// Mac), Nova remembers that, and the next time the Mac says he is sitting at
// it (unlocked, a key or the trackpad touched within the last minute) it
// raises ONE alert. Then it is quiet until it is wanted again. Code only;
// the alert goes through lib/alerts.js like everything Nova says first.

import { readFileSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = () => path.join(dataRoot(), 'portal', 'nudge.json');

export const WANT_FOR_MS = 3 * 24 * 3600_000; // a want older than three days has passed
export const PRESENT_IDLE_S = 60;             // touched within the last minute
export const NUDGE_WHAT = "You're at your Mac: turn on Screen Sharing in System Settings, General, Sharing.";

function read() {
  try { return JSON.parse(readFileSync(FILE(), 'utf8')) || {}; } catch { return {}; }
}
let queue = Promise.resolve();
function save(state) {
  queue = queue.then(async () => {
    await mkdir(path.dirname(FILE()), { recursive: true });
    const tmp = `${FILE()}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(state));
    await rename(tmp, FILE());
  }).catch((e) => console.log(`sharing nudge: not saved (${e.message})`));
  return queue;
}

/** The portal was wanted while Screen Sharing was off. */
export async function noteWanted({ now = Date.now() } = {}) {
  const s = read();
  if (s.wantedAt && now - Date.parse(s.wantedAt) < 60_000) return s; // once a minute is plenty
  return save({ ...s, wantedAt: new Date(now).toISOString() }).then(() => read());
}

/** Should Nova remind him now? Pure over the state and the Mac's status. */
export function shouldNudge(state, status, now = Date.now()) {
  const wanted = Date.parse(state?.wantedAt || '');
  if (!Number.isFinite(wanted) || now - wanted > WANT_FOR_MS) return false;
  const reminded = Date.parse(state?.remindedAt || '');
  if (Number.isFinite(reminded) && reminded >= wanted) return false; // this want was answered
  if (status?.sharing !== 'off') return false;
  if (status?.locked !== false) return false; // locked or unknown: he is not at it
  return Number.isFinite(status?.idleSeconds) && status.idleSeconds < PRESENT_IDLE_S;
}

/** One look: wanted, off, and he is at the Mac → one alert. */
export async function nudgeTick({ status, raiseAlert, now = Date.now() } = {}) {
  const state = read();
  if (!shouldNudge(state, status, now)) return false;
  await save({ ...state, remindedAt: new Date(now).toISOString() });
  try {
    await raiseAlert({
      tier: 'now', kind: 'mac-sharing', label: 'YOUR MAC', what: NUDGE_WHAT, where: 'On your Mac', source: 'from Nova',
      dedupeKey: `mac-sharing:${state.wantedAt}`,
    });
  } catch (e) { console.log(`sharing nudge: the alert was not raised (${e.message})`); }
  return true;
}

let timer = null;
/** Every minute, but only while a want is open (no Mac reads otherwise). */
export function startSharingNudge({ everyMs = 60_000, status, raiseAlert } = {}) {
  if (timer) return;
  timer = setInterval(async () => {
    const s = read();
    const wanted = Date.parse(s.wantedAt || '');
    if (!Number.isFinite(wanted) || Date.now() - wanted > WANT_FOR_MS) return;
    if (Number.isFinite(Date.parse(s.remindedAt || '')) && Date.parse(s.remindedAt) >= wanted) return;
    try {
      const st = await (status || (async () => (await import('./macPortal.js')).portalStatus()))();
      await nudgeTick({ status: st, raiseAlert: raiseAlert || (async (a) => (await import('./alerts.js')).raiseAlert(a)) });
    } catch { /* the next minute tries again */ }
  }, everyMs);
  timer.unref?.();
}
export function stopSharingNudge() { if (timer) clearInterval(timer); timer = null; }
