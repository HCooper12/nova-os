// WHERE HIS MAC SITS ON HIS PHONE (mockup 134). Pure geometry for the
// portal: the Mac's framebuffer (its pixels, `fb`) is drawn into the
// portal's box (`view`, CSS pixels) with one pose { k, tx, ty }:
//   a point on the phone = a point on the Mac * k + (tx, ty).
// A tap is a click at the inverse of that. Tested in
// server/test/portalClient.test.js.

const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

/** The scale that shows the whole Mac screen in the box. */
export function fitScale(fb, view) {
  if (!fb?.w || !fb?.h || !view?.w || !view?.h) return 1;
  return Math.min(view.w / fb.w, view.h / fb.h);
}

/** How far he may zoom: out to the whole screen, in to two phone pixels per
 *  Mac pixel at most (beyond that a Retina screen only gets blurrier). */
export function zoomLimits(fb, view) {
  const min = fitScale(fb, view);
  return { min, max: Math.max(min, 2) };
}

/** Keep the Mac inside the box: never a gap at an edge it could fill, and
 *  centred along any axis where it is smaller than the box. `avail` is the
 *  part of the box he can see (the keyboard and the keys cover the rest). */
export function clampPose(pose, fb, view, avail = null) {
  const top = avail?.top ?? 0;
  const bottom = avail?.bottom ?? view.h;
  const w = fb.w * pose.k;
  const h = fb.h * pose.k;
  const seen = bottom - top;
  const tx = w <= view.w ? (view.w - w) / 2 : clampN(pose.tx, view.w - w, 0);
  const ty = h <= seen ? top + (seen - h) / 2 : clampN(pose.ty, bottom - h, top);
  return { k: pose.k, tx, ty };
}

/** The whole screen, centred. */
export function fitPose(fb, view) {
  const k = fitScale(fb, view);
  return clampPose({ k, tx: 0, ty: 0 }, fb, view);
}

/** The pose that opens onto what needs him: the Mac's full height fills the
 *  box (so a dialog or a sign-in form is large enough to tap), centred
 *  across on the window Nova knows about. `focus` is in framebuffer pixels. */
export function focusPose(fb, view, focus) {
  if (!focus || !(focus.w > 0) || !(focus.h > 0)) return fitPose(fb, view);
  const { min, max } = zoomLimits(fb, view);
  const k = clampN(view.h / fb.h, min, max);
  const cx = focus.x + focus.w / 2;
  const cy = focus.y + focus.h / 2;
  return clampPose({ k, tx: view.w / 2 - cx * k, ty: view.h / 2 - cy * k }, fb, view);
}

/** Zoom by `factor` about a point on the phone (a pinch's midpoint), so the
 *  Mac point under his fingers stays under them. */
export function zoomAround(pose, factor, px, py, fb, view, avail = null) {
  const { min, max } = zoomLimits(fb, view);
  const k = clampN(pose.k * factor, min, max);
  const mx = (px - pose.tx) / pose.k;
  const my = (py - pose.ty) / pose.k;
  return clampPose({ k, tx: px - mx * k, ty: py - my * k }, fb, view, avail);
}

/** Move the view by a finger's travel. */
export function panBy(pose, dx, dy, fb, view, avail = null) {
  return clampPose({ k: pose.k, tx: pose.tx + dx, ty: pose.ty + dy }, fb, view, avail);
}

/** The Mac pixel under a point on the phone, inside the screen. */
export function toFb(pose, px, py, fb) {
  return {
    x: clampN(Math.round((px - pose.tx) / pose.k), 0, Math.max(0, fb.w - 1)),
    y: clampN(Math.round((py - pose.ty) / pose.k), 0, Math.max(0, fb.h - 1)),
  };
}

/** When the keyboard rises, keep the point he last touched in sight: move
 *  the view up just enough that it sits a third of the way down what is
 *  still visible. Never moves it down. */
export function keepInView(pose, py, fb, view, avail) {
  const target = avail.top + (avail.bottom - avail.top) / 3;
  if (py <= avail.bottom - 24 && py >= avail.top + 8) return clampPose(pose, fb, view, avail);
  return clampPose({ ...pose, ty: pose.ty + (target - py) }, fb, view, avail);
}

/** Nova's focus (screen points, from the step) in framebuffer pixels: the
 *  framebuffer may be the Retina backing (twice the points) or the points. */
export function focusToFb(focus, screen, fb) {
  if (!focus || !screen?.w || !screen?.h || !fb?.w) return null;
  const sx = fb.w / screen.w;
  const sy = fb.h / screen.h;
  return { x: focus.x * sx, y: focus.y * sy, w: focus.w * sx, h: focus.h * sy };
}

/** The card's crop (mockup 134): the window that needs him, nearly the
 *  card's width, its upper part (where a sign-in form or a dialog's words
 *  sit) in the middle; with no window known, the whole screen covering the
 *  card. `box` is the card picture in CSS pixels. */
export function cardPose(fb, box, focus) {
  if (!fb?.w || !fb?.h || !box?.w || !box?.h) return { k: 1, tx: 0, ty: 0 };
  if (!focus || !(focus.w > 0)) {
    const k = Math.max(box.w / fb.w, box.h / fb.h);
    return { k, tx: (box.w - fb.w * k) / 2, ty: (box.h - fb.h * k) / 2 };
  }
  const k = box.w / (focus.w * 1.07);
  const cx = focus.x + focus.w / 2;
  const cy = focus.y + focus.h * 0.375;
  return clampPose({ k, tx: box.w / 2 - cx * k, ty: box.h / 2 - cy * k }, fb, box);
}
