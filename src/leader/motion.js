// The Leader's motion, ported from the approved mockup 124's own script:
// a damped spring sampled into a CSS linear() easing (so WAAPI motion is a
// real spring), a spring that drives a number per frame, the sheet that
// opens out of the button that asked for it, the count that rolls, and the
// press that gives under a finger. Plain DOM on purpose: these run per
// frame, outside React. Reduced motion gives the mockup's static or
// cross-faded results.

import { useEffect } from 'react';

export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const f1 = (n) => Math.round(n * 10) / 10;
export const wait = (ms) => new Promise((r) => setTimeout(r, calm() ? 0 : ms));
export const pace = (ms) => new Promise((r) => setTimeout(r, ms));

const LINEAR_OK = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)');
/** A damped spring as a WAAPI { easing, duration }: linear() points sampled at 240 Hz. */
export function spring(k = 190, c = 20) {
  if (!LINEAR_OK) return { easing: 'cubic-bezier(.34,1.3,.64,1)', duration: 560 };
  let x = 0, v = 0; const dt2 = 1 / 240, pts = [0]; let t = 0;
  while (t < 3) {
    for (let i = 0; i < 4; i++) { v += (k * (1 - x) - c * v) * dt2; x += v * dt2; }
    t += 4 * dt2; pts.push(x);
    if (Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break;
  }
  pts[pts.length - 1] = 1; const step = Math.max(1, Math.ceil(pts.length / 60));
  const s = pts.filter((p, i) => i % step === 0 || i === pts.length - 1).map((p) => Math.round(p * 1000) / 1000);
  return { easing: `linear(${s.join(', ')})`, duration: Math.round(t * 1000) };
}
export const SP = { sheet: spring(230, 27), fly: spring(150, 17), land: spring(420, 14), soft: spring(200, 24), fan: spring(260, 21), draw: spring(90, 19) };
// the close of anything that opened on a spring: quick, and accelerating away
export const LEAVE = { duration: 300, easing: 'cubic-bezier(.5,0,.75,0)' };

/** A number driven by a spring per frame (the wipe, the dial's settle). */
export function springNum(st, to, set, k = 200, c = 22) {
  cancelAnimationFrame(st.raf); st.to = to;
  if (calm()) { st.x = to; st.v = 0; set(to); return; }
  let last = performance.now();
  const step = (t) => {
    const d = Math.min(0.032, (t - last) / 1000); last = t;
    st.v += (k * (st.to - st.x) - c * st.v) * d; st.x += st.v * d; set(st.x);
    if (Math.abs(st.v) < 0.0005 && Math.abs(st.to - st.x) < 0.0005) { st.x = st.to; st.v = 0; set(st.x); return; }
    st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}

export const rect = (el) => el.getBoundingClientRect();

const SHEET_CLIP = 'inset(0px 0px 0px 0px round 28px 28px 0px 0px)';
/** A sheet opens out of the button that asked for it (or slides up when that button is gone). */
export function morphFrames(sheet, b) {
  const sr = sheet.getBoundingClientRect();
  if (!b || !b.isConnected || !b.offsetParent) {
    return [{ transform: `translateY(${f1(sr.height)}px)`, clipPath: SHEET_CLIP, opacity: 1 }, { transform: 'translateY(0px)', clipPath: SHEET_CLIP, opacity: 1 }];
  }
  const br = b.getBoundingClientRect();
  return [
    { transform: `translateY(${f1(br.top - sr.top)}px)`, clipPath: `inset(0px ${f1(sr.right - br.right)}px ${f1(sr.height - br.height)}px ${f1(br.left - sr.left)}px round 22px)`, opacity: 0 },
    { transform: 'translateY(0px)', clipPath: SHEET_CLIP, opacity: 1 },
  ];
}
/** Where a sheet is right now, so a close starts from there even mid-open. */
export function sheetNow(sheet) {
  const cs = getComputedStyle(sheet);
  return { transform: cs.transform === 'none' ? 'translateY(0px)' : cs.transform, clipPath: cs.clipPath === 'none' ? SHEET_CLIP : cs.clipPath, opacity: 1 };
}

/** The count rolls when it changed (A): the old number leaves, the new one arrives. */
export function roll(od, from, to, delay = 0) {
  if (!od) return;
  if (calm()) { od.innerHTML = `<span>${to}</span>`; return; }
  const up = to > from;
  od.innerHTML = `<span>${from}</span><span>${to}</span>`; const [a, b] = od.children;
  const o = { ...SP.soft, delay, fill: 'both' };
  a.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${up ? -100 : 100}%)`, opacity: 0 }], o);
  const an = b.animate([{ transform: `translateY(${up ? 100 : -100}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], o);
  an.onfinish = () => { if (od.isConnected) od.innerHTML = `<span>${to}</span>`; };
}

/** Press feedback (G): scale .97 on pointer-down for every button, block and big choice inside the Leader. */
const PRESS = 'button,.blk,.big';
export function usePress() {
  useEffect(() => {
    const down = (e) => { const el = e.target?.closest?.(PRESS); if (el && el.closest('.nvlead')) el.classList.add('prs'); };
    const up = () => document.querySelectorAll('.nvlead .prs').forEach((el) => el.classList.remove('prs'));
    document.addEventListener('pointerdown', down, true);
    const ups = ['pointerup', 'pointercancel', 'dragstart'];
    ups.forEach((t) => document.addEventListener(t, up, true));
    return () => { document.removeEventListener('pointerdown', down, true); ups.forEach((t) => document.removeEventListener(t, up, true)); };
  }, []);
}
