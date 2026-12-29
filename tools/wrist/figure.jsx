// ONE LIFT, ONE FIGURE, ON NOTHING: what the watch's pictures are made from.
// The same Body3D as the app, its own muscles lit in their own hue, on a
// transparent page, with the phase driven from outside (render.mjs).
//   figure.html?name=Incline%20Dumbbell%20Curl&primary=Biceps&secondary=Forearms
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import Body3D from '../../src/Body3D.jsx';
import { anatomyOf, MUSCLE_HEX } from '../../src/muscleHue.js';
import { patternFor, poseAt, REP_SECONDS } from '../../src/exercise3d.js';

const q = new URLSearchParams(location.search);
const groups = (k) => (q.get(k) || '').split(',').filter(Boolean);
const ids = (k) => groups(k).flatMap((g) => anatomyOf(g) || []);
const size = Number(q.get('size') || 400);
const hue = q.get('hue') || MUSCLE_HEX[groups('primary')[0]];
const muscles = { primary: ids('primary'), secondary: ids('secondary') };

// THE TORSO STAYS A TORSO. In the model, skin down the side of the ribs is tied to the upper
// arm, so a raised arm drags it out and the back swells to twice its width. Here skin that is
// far from the arm's own bone is handed to the chest, softly, before anything is drawn.
// Only for the lifts that open the arms: with the elbows in it would take from the biceps.
const OPENS = /face-pull|fly|raise-lateral|pec-deck/.test(q.get('pattern') || '');
const NEAR = Number(q.get('near') || 0.03), FAR = Number(q.get('far') || 0.048);
const load = GLTFLoader.prototype.load;
GLTFLoader.prototype.load = function (url, done, ...rest) {
  return load.call(this, url, (g) => { if (OPENS && /body/.test(url)) g.scene.traverse((o) => o.isSkinnedMesh && steady(o)); done(g); }, ...rest);
};
function steady(o) {
  const bones = o.skeleton.bones, no = (n) => bones.findIndex((b) => b.name === n);
  const at = (n) => new THREE.Vector3().setFromMatrixPosition(o.skeleton.boneInverses[no(n)].clone().invert());
  const chest = no('chest'), tall = at('head').y - at('footL').y;
  const { position: P, skinIndex: I, skinWeight: W } = o.geometry.attributes, v = new THREE.Vector3(), c = new THREE.Vector3();
  if (I.steady) return;
  I.steady = true;
  const arms = ['L', 'R'].map((s) => ({ ids: [no(`upperarm${s}`), no(`deltoid${s}`)], line: new THREE.Line3(at(`upperarm${s}`), at(`forearm${s}`)) }));
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(o.bindMatrix);
    let moved = 0;
    for (const { ids, line } of arms) {
      // the arm hangs beside the ribs in the model's resting pose, so only its own thickness
      // counts as near; up at the shoulder, where the two really join, more does
      const far = line.closestPointToPoint(v, true, c).distanceTo(v) / tall;
      const join = 0.045 * (1 - THREE.MathUtils.smoothstep(line.closestPointToPointParameter(v, true), 0, 0.35));
      const outer = (v.x - c.x) * Math.sign(line.start.x) / tall; // the arm's own outside is never the ribs
      const keep = Math.max(THREE.MathUtils.smoothstep(outer, -0.022, -0.006), 1 - THREE.MathUtils.smoothstep(far, NEAR + join, FAR + join));
      for (let k = 0; k < 4; k++) if (ids.includes(I.getComponent(i, k))) { const w = W.getComponent(i, k); W.setComponent(i, k, w * keep); moved += w * (1 - keep); }
    }
    if (!moved) continue;
    // to the chest's own slot if it has one, else the lightest
    let slot = [0, 1, 2, 3].find((k) => I.getComponent(i, k) === chest && W.getComponent(i, k) > 0);
    if (slot === undefined) { slot = [0, 1, 2, 3].reduce((a, k) => (W.getComponent(i, k) < W.getComponent(i, a) ? k : a), 0); moved += W.getComponent(i, slot); W.setComponent(i, slot, 0); I.setComponent(i, slot, chest); }
    W.setComponent(i, slot, W.getComponent(i, slot) + moved);
  }
  W.needsUpdate = I.needsUpdate = true;
}

// The rep as it really moves, at 30 a second: which phases need drawing, and which of
// them each tick shows. Up and down pass through the same poses, so each is drawn once.
window.timeline = (pattern) => {
  const n = Math.round(REP_SECONDS * 30), at = Array.from({ length: n }, (_, k) => poseAt(pattern, k / n));
  const keys = Object.keys(at[0]).filter((k) => typeof at[0][k] === 'number');
  const span = keys.reduce((s, k) => s + Math.max(...at.map((p) => p[k])) - Math.min(...at.map((p) => p[k])), 0) || 1;
  const gap = (a, b) => keys.reduce((s, k) => s + Math.abs(a[k] - b[k]), 0) / span;
  const phases = [], order = [];
  at.forEach((p, k) => {
    let best = -1, d = Infinity;
    phases.forEach((q, i) => { const g = gap(p, at[q]); if (g < d) { d = g; best = i; } });
    if (d > 0.013) { phases.push(k); best = phases.length - 1; }
    order.push(best);
  });
  const lift = at.map((p) => gap(p, at[0])), top = Math.max(...lift);
  return { phases: phases.map((k) => k / n), order, lift: phases.map((k) => lift[k] / top) };
};

function Figure() {
  const [phase, setPhase] = useState(Number(q.get('at') || 0));
  window.setPhase = setPhase;
  window.about = { pattern: patternFor(q.get('name') || ''), muscles, hue };
  return <Body3D muscles={muscles} name={q.get('name') || ''} pattern={q.get('pattern') || undefined} height={size} phase={phase}
    view={q.get('view') || 'three-quarter'} layer={q.get('layer') || 'skin'} glass={q.get('glass') === '1'} muscleFocus={q.get('close') === '1' ? muscles.primary : null} chrome={false} palette={{ primary: q.get('p1') || hue, secondary: q.get('p2') || hue }} />;
}
createRoot(document.getElementById('root')).render(<div style={{ width: size, height: size }}><Figure /></div>);
