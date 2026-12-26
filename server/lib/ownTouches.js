// NOVA'S OWN TOUCHES, HIS SWITCHES (mockup 151 frame D, Settings › Nova's
// own touches). Server-side with the other prefs (the quietHours.js pattern:
// a small file in the data dir, read on demand, written atomically), because
// the look is chosen and served from the Mac: a switch kept only on the
// phone would be a lie on his other devices.
//
// Only the switches whose feature is built live here. Today that is three:
//   dress  "Dressing the app": with it off no look is ever sent (dressDay.js).
//   talk   "A word for the day": with it off the day's own hello, the word a
//          few days ahead, the arrival and the card are never said or shown.
//          He is still greeted, as on any other day.
//   ease   "Easing off on days you mark": with it off Nova never eases by
//          himself. "Go easy on me" still works: that is him asking.
// Everything that speaks or shows a day's plan reads it by readAllowedPlan;
// only the Noticing, which writes the plan, reads it whole.
// A missing or broken file is the default, never an error.

import { readFileSync, existsSync } from 'node:fs';
import { mkdir, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const PREFS_PATH = () => path.join(dataRoot(), 'own-touches.json');

export const DEFAULT_OWN_TOUCHES = Object.freeze({ talk: true, dress: true, ease: true });
const KEYS = Object.keys(DEFAULT_OWN_TOUCHES);

export function getOwnTouches() {
  try {
    if (!existsSync(PREFS_PATH())) return { ...DEFAULT_OWN_TOUCHES };
    const raw = JSON.parse(readFileSync(PREFS_PATH(), 'utf8'));
    const out = {};
    for (const k of KEYS) out[k] = typeof raw?.[k] === 'boolean' ? raw[k] : DEFAULT_OWN_TOUCHES[k];
    return out;
  } catch {
    return { ...DEFAULT_OWN_TOUCHES };
  }
}

// "I have held my reminders for today": true only while he lets Nova ease off
const HELD_RE = /\b(?:held|hold|holding|pausing|paused|easing|eased)\b[^.!?]*\b(?:reminders?|nudges?|push(?:ing)?|orders?)\b|\b(?:reminders?|nudges?|orders?)\b[^.!?]*\b(?:held|on hold|paused|waits?|waiting)\b/i;
const withoutHeld = (t) => (typeof t === 'string' ? (t.match(/[^.!?]+[.!?]*\s*/g) || []).filter((x) => !HELD_RE.test(x)).join('').trim() || null : t ?? null);

/** PURE. A stored plan as his switches let it be said. */
export function throughHisSwitches(plan, touches = getOwnTouches()) {
  if (!plan) return plan;
  let p = plan;
  if (!touches.ease && p.ease) {
    p = { ...p, ease: false };
    if (p.hello) p.hello = { ...p.hello, first: withoutHeld(p.hello.first), back: withoutHeld(p.hello.back) };
    if (p.moment) p.moment = { ...p.moment, then: withoutHeld(p.moment.then) };
  }
  if (!touches.talk) p = { ...p, hello: null, nod: null, moment: null, countdown: null };
  return p;
}

export async function readAllowedPlan(dateISO) {
  const { readPlan } = await import('./noticing.js');
  return throughHisSwitches(await readPlan(dateISO));
}

let version = 0;
/** Moves when a switch does, so a cached stance is not kept past it. */
export const touchesVersion = () => version;

/** A partial patch, validated: anything but true or false is refused. */
export async function setOwnTouches(patch = {}) {
  const next = getOwnTouches();
  let any = false;
  for (const k of KEYS) {
    if (patch?.[k] === undefined) continue;
    if (typeof patch[k] !== 'boolean') throw new Error(`${k} must be true or false`);
    next[k] = patch[k];
    any = true;
  }
  if (!any) throw new Error(`send one of: ${KEYS.join(', ')}`);
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${PREFS_PATH()}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
  await rename(tmp, PREFS_PATH());
  version++;
  return next;
}
