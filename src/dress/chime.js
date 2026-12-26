// THE DRESS KIT'S CHIMES, played the way Nova's other effect sounds are
// (src/sfx.js): synthesised with Web Audio, on iOS's AMBIENT audio session
// (audioSession.claimForEffects), so a chime sounds alongside his music and
// never pauses it, and the ring switch silences it. Only when his sound
// effects are on (sfxEnabled), and never while the microphone holds the
// session.
//
// Never autoplay: iOS lets only a gesture start audio. unlockChimes() must be
// called inside a tap (or armChimesOnGesture() wires a one-time listener that
// does it on the first tap). playChime() before that stays silent and says so
// by returning false. Silent is always a valid outcome; nothing here throws.

import { sfxEnabled } from '../sfx.js';
import { claimForEffects } from '../audioSession.js';
import { CHIME_SCORES, BELL_PARTIALS, chimeLength } from './chimeScore.js';

let ctx = null;
let unlocked = false;
let sleepTimer = null;

function contextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

// Call INSIDE a tap. Creates (or wakes) the context so a later chime, such as
// the arrival's at 2.4 s, can sound. Returns whether audio is now unlocked.
export function unlockChimes() {
  const AC = contextClass();
  if (!AC) return false;
  try {
    if (!ctx) ctx = new AC();
    if (ctx.state !== 'running') ctx.resume()?.catch?.(() => {});
    // a silent one-sample buffer: the iOS idiom that proves the gesture
    const b = ctx.createBuffer(1, 1, ctx.sampleRate), s = ctx.createBufferSource();
    s.buffer = b; s.connect(ctx.destination); s.start(0);
    unlocked = true;
    sleepAfter(ctx.currentTime + 0.5);
    return true;
  } catch { return false; }
}

// One-time listener: the first tap anywhere unlocks the chimes. Returns a
// function that removes the listener.
export function armChimesOnGesture(target = typeof document !== 'undefined' ? document : null) {
  if (!target) return () => {};
  const once = () => { unlockChimes(); off(); };
  const off = () => { target.removeEventListener('pointerdown', once, true); target.removeEventListener('touchend', once, true); };
  target.addEventListener('pointerdown', once, true);
  target.addEventListener('touchend', once, true);
  return off;
}

export function chimesUnlocked() { return unlocked && !!ctx; }

function sleepAfter(atSec) {
  clearTimeout(sleepTimer);
  const ac = ctx;
  const ms = Math.max(0, (atSec - ac.currentTime) * 1000);
  sleepTimer = setTimeout(() => { try { ac.suspend()?.catch?.(() => {}); } catch { /* gone */ } }, ms);
}

// Play one approved chime now. `key` is a chime key from the kit
// ('christmas-bells' | 'music-box' | 'midnight-bell'). Returns true when it
// was scheduled, false when it stays silent (effects off, mic busy, no
// gesture yet, unknown key, no Web Audio).
export function playChime(key, { force = false } = {}) {
  const score = CHIME_SCORES[key];
  if (!score) return false;
  if (!force && !sfxEnabled()) return false;
  if (!chimesUnlocked()) return false;
  if (!claimForEffects()) return false;
  try {
    const ac = ctx;
    clearTimeout(sleepTimer);
    if (ac.state !== 'running') ac.resume()?.catch?.(() => {});
    const now = ac.currentTime + 0.03, out = ac.createGain();
    out.gain.value = 0.85;
    out.connect(ac.destination);
    const tone = (f, t0, dur, g) => {
      const o = ac.createOscillator(), e = ac.createGain();
      o.type = 'sine'; o.frequency.value = f;
      e.gain.setValueAtTime(0, t0);
      e.gain.linearRampToValueAtTime(g, t0 + 0.005);
      e.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(e); e.connect(out);
      o.start(t0); o.stop(t0 + dur + 0.05);
    };
    const bell = (f, t0, dur, g) => { for (const [m, d, k] of BELL_PARTIALS) tone(f * m, t0, dur * d, g * k); };
    // the shimmer's noise is seeded, so a chime sounds the same every time
    const shimmer = (t0, n, gap) => {
      let seed = 13;
      for (let i = 0; i < n; i++) {
        const s = ac.createBufferSource(), b = ac.createBuffer(1, Math.round(ac.sampleRate * 0.08), ac.sampleRate), d = b.getChannelData(0);
        for (let k = 0; k < d.length; k++) { seed = (seed * 16807) % 2147483647; d[k] = ((seed / 2147483647) * 2 - 1) * Math.exp(-k / (ac.sampleRate * 0.012)); }
        s.buffer = b;
        const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
        const e = ac.createGain(); e.gain.value = 0.05;
        s.connect(hp); hp.connect(e); e.connect(out);
        s.start(t0 + i * gap);
      }
    };
    for (const ev of score) {
      if (ev.bell) bell(ev.bell, now + ev.at, ev.dur, ev.gain);
      else if (ev.tone) tone(ev.tone, now + ev.at, ev.dur, ev.gain);
      else if (ev.shimmer) shimmer(now + ev.at, ev.shimmer, ev.gap);
    }
    sleepAfter(now + chimeLength(key) + 0.3);
    return true;
  } catch { return false; }
}

// test hook
export function _resetChimes() { ctx = null; unlocked = false; clearTimeout(sleepTimer); }
