import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { muscleHexStatic } from './muscleHue.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { poseAt, PATTERNS, equipmentFor, patternFor, gripFor, fatigueAt, tire, REP_SECONDS } from './exercise3d.js';
import * as GYM from './gym3d.js';
import * as JOINT from './rig3d.js';
import { css } from './css.js';

// THE FIGURE — a real body, performing the lift, with the muscles it trains lit.
//
// What this replaced, and why. The first version was capsules and spheres on a
// joint hierarchy, driven by the flat figure's CSS transform strings: a squat
// was `scaleY(0.86)`, so the legs SHRANK instead of the hips and knees
// flexing. Hayden, 8 Sep 2026: "terrible… most of the exercises are completely
// wrong with how the movement is actually meant to be carried out."
//
// Now: an anatomically modelled male (Blender's CC0 Human Base Meshes, given
// his proportions and segmented per muscle by tools/anatomy/) driven by real
// joint angles from `exercise3d.js`, holding the equipment the lift actually
// uses. The rig's bones are the ones a body has — pelvis, spine, chest, and a
// thigh/shin/foot and clavicle/upperarm/forearm/hand per side — so a hip hinge
// hinges at the hip.

// TWO LAYERS OF THE SAME BODY, on the same rig: the skin, and the muscles
// with the skin taken off. Same bones, same weighting rule, so switching is a
// switch and not a jump — the figure keeps doing the lift underneath.
const MODEL_URL = `${import.meta.env.BASE_URL}models/body.glb`;

/* THE MUSCLE LAYER IS THE SAME BODY, READ AS MUSCLE.
 *
 * His reference was an anatomical figure — bellies, fibre direction, tendon at
 * the attachments. The first attempt at it lofted the 159 muscle volumes into
 * geometry and came out stringy, with daylight between every belly, because
 * those volumes were authored to EMBOSS a skin surface: thin ridges just under
 * it, not full bellies that fill a limb. Five iterations chasing that, and it
 * is the same dead end this pipeline already paid for once.
 *
 * The form was never the missing part. The body mesh IS the right shape and
 * the relief pass has already cut a groove between every muscle. What it
 * lacked was colour and fibre — so the muscle layer is this same surface, read
 * as meat instead of as skin. Nothing new to download, and it cannot drift
 * away from the skinned figure because it IS the skinned figure.
 *
 * The feather does the anatomy: it is zero where two muscles meet and one deep
 * in a belly, which is exactly where fascia runs and where the meat is.
 */
const MEAT = new THREE.Color(0x8e2b28);
const MEAT_DEEP = new THREE.Color(0x5e1614);
const FASCIA = new THREE.Color(0xd8cfb4);
// A WORKING MUSCLE IS ENGORGED, NOT PINK. On skin the highlight can be any
// colour the design language likes; on meat it has to stay meat, or the view
// stops being anatomy and goes back to a diagram with stickers on it. Primary
// is a muscle flushed with blood, secondary one doing quieter work.
const MEAT_PRIMARY = new THREE.Color(0xe04a2a);
const MEAT_SECONDARY = new THREE.Color(0xb03a3a);

const PRIMARY = new THREE.Color(0xff7ad9);   // --nv-mg
const SECONDARY = new THREE.Color(0x59e6ff); // --nv-cy
// SKIN, not a swatch. A body rendered in flat lavender reads as a diagram of a
// person; the point of this figure is that it IS a person, doing the lift. The
// resting surface is a real mid skin tone under image-based light, and a lit
// muscle is that skin pushed toward the highlight rather than replaced by it —
// so the anatomy still reads and the body still looks like a body.
const SKIN = new THREE.Color(0xb98a6d);
const SKIN_DEEP = new THREE.Color(0x8f6047);  // frame: bone and joint, a shade under
const SUBSURFACE = new THREE.Color(0xd8674a); // the red that light takes coming back out

const cached = {};   // the parsed GLBs, shared across every card that opens

function loadModel() {
  if (!cached.skin) {
    cached.skin = new Promise((resolve, reject) => {
      new GLTFLoader().load(MODEL_URL, (g) => resolve(g), undefined, reject);
    }).catch((e) => { delete cached.skin; throw e; });
  }
  return cached.skin;
}

/* ------------------------------- equipment -------------------------------
 * What each equipment id puts in the scene, and how the body relates to it:
 *   obj      a single object; `prop` means it stands in the world, otherwise
 *            the hands carry it
 *   perHand  one built per hand (dumbbells)
 *   hold     'hands' | 'traps' | 'front-rack' — where a carried bar rides
 *   cable    { from } — run a cable from that anchor to whatever is held, and
 *            re-aim it every frame. A cable machine whose cable does not move
 *            is furniture.
 */
const RIG = {
  'barbell-back': () => ({ obj: GYM.barbell(), hold: 'traps' }),
  'barbell-front': () => ({ obj: GYM.barbell(), hold: 'front-rack' }),
  'barbell-hands': () => ({ obj: GYM.barbell(), hold: 'hands' }),
  'barbell-floor': () => ({ obj: GYM.barbell(), hold: 'hands', floorRests: true }),
  'barbell-ez': () => ({ obj: GYM.ezBar(), hold: 'hands' }),
  'trap-bar': () => ({ obj: GYM.trapBar(), hold: 'hands', floorRests: true }),
  'smith-bar': () => ({ obj: GYM.barbell(10, { centreKnurl: false }), hold: 'hands', extraProp: GYM.smithRack() }),
  dumbbells: () => ({ obj: null, perHand: GYM.dumbbell }),
  'dumbbell-single': () => ({ obj: null, perHand: GYM.dumbbell, single: true }),
  'bench-flat': () => ({ obj: GYM.bench(0), prop: true, extra: GYM.barbell(), hold: 'hands' }),
  'bench-flat-db': () => ({ obj: GYM.bench(0), prop: true, perHand: GYM.dumbbell }),
  // a pullover: ONE dumbbell cupped in both hands over a flat bench. Held
  // like a bar (between the fists, along the line joining them), never in
  // one hand: in one hand the other hung empty beside it (measured 19 Dec)
  'bench-flat-db-single': () => ({ obj: GYM.bench(0), prop: true, extra: GYM.dumbbell(), hold: 'hands' }),
  'bench-incline': () => ({ obj: GYM.bench(30), prop: true, extra: GYM.barbell(), hold: 'hands' }),
  'bench-incline-db': () => ({ obj: GYM.bench(30), prop: true, perHand: GYM.dumbbell }),
  'bench-thrust': () => ({ obj: GYM.bench(0), prop: true, extra: GYM.barbell(), hold: 'hands' }),
  // cables: the station stands behind him, the handle is in his hands, and the
  // cable runs between the two
  'cable-high': () => cableRig(2.05, GYM.straightAttachment(0.5), -1.05),
  'cable-mid': () => cableRig(1.20, GYM.dHandle(), -1.05),
  'cable-low': () => cableRig(0.28, GYM.straightAttachment(0.5), -1.05),
  'cable-rope': () => cableRig(2.05, GYM.ropeAttachment(), -1.05),
  'lat-pulldown': () => {
    const st = GYM.latPulldown();
    st.position.set(0, 0, -0.62);
    return {
      obj: st, prop: true, extra: GYM.latBar(), hold: 'hands',
      cableFrom: st.userData.anchor.clone().add(st.position), wheel: st.userData.wheel,
    };
  },
  'pullup-bar': () => {
    const rig = GYM.pullupRig();
    const b = rig.userData.bar.position;
    return { obj: rig, prop: true, hangAt: new THREE.Vector3(b.x, b.y - 0.035, b.z) };
  },
  'machine-legcurl': () => ({ obj: GYM.legCurl(), prop: true }),
  'machine-legext': () => ({ obj: GYM.legExtension(), prop: true }),
  // The three machines whose moving parts ride the body: each turns its arms
  // to the limb every frame (`update`, below), from pivots where the real
  // machine has them.
  'machine-adductor': () => {
    const m = GYM.adductorMachine();
    return { obj: m, prop: true, update: ({ bones, gripPoint, root }) => m.userData.follow(bones, gripPoint, root) };
  },
  'machine-pecdeck': () => {
    const m = GYM.pecDeck();
    return { obj: m, prop: true, update: ({ bones, gripPoint }) => m.userData.follow(bones, gripPoint) };
  },
  // the same machine for the forward fly, his back to the pad (gym3d.pecDeck)
  'machine-pecdeck-fly': () => {
    const m = GYM.pecDeck({ facing: 'out' });
    return { obj: m, prop: true, update: ({ bones, gripPoint }) => m.userData.follow(bones, gripPoint) };
  },
  // a face pull's rope, on a pulley at face height IN FRONT of him (the
  // stations above all stand behind); the cable ends on the rope's clip
  'cable-face-rope': () => {
    const st = GYM.cableStation(1.66);
    st.position.set(0, 0, 1.55);
    st.rotation.y = Math.PI;
    st.updateMatrixWorld(true);
    const rope = GYM.faceRope();
    const from = st.localToWorld(st.userData.anchor.clone());
    return {
      obj: st, prop: true, extraProp: rope, cableFrom: from, wheel: st.userData.wheel,
      update: ({ gripPoint }) => rope.userData.aim(from, gripPoint('L'), gripPoint('R')),
    };
  },
  'machine-legpress': () => {
    const m = GYM.legPress();
    // the machine is placed against the BODY, not the other way round: the
    // seat under his hips, the sled where his feet actually end up
    m.position.set(0, 0.10, -0.34);
    return { obj: m, prop: true };
  },
  none: () => ({ obj: null }),
};

function cableRig(anchorY, attachment, z) {
  const st = GYM.cableStation(anchorY);
  st.position.set(0, 0, z);
  return {
    obj: st, prop: true, extra: attachment, hold: 'hands',
    cableFrom: st.userData.anchor.clone().add(st.position), wheel: st.userData.wheel,
  };
}

/* --------------------------------- posing -------------------------------- */

// Rotate a bone by `deg` about a WORLD axis, on top of its rest pose. Doing it
// in world terms means the data can say "the hip flexes 100°" and mean it,
// whatever direction the bone happens to point in its rest orientation.
// The base mesh stands in an A-pose: each arm is already ~40° abducted. Pose
// data is written in ANATOMICAL terms (0° = the arm hanging at the side), so
// the rest abduction has to be subtracted or every overhead lift sweeps the
// arms inward until they cross over the head — which is what it did.
function restAbduction(bones, side, root = null) {
  const sh = bones[`upperarm${side}`];
  const el = bones[`forearm${side}`];
  if (!sh || !el) return 0;
  const a = new THREE.Vector3(); const b = new THREE.Vector3();
  sh.getWorldPosition(a); el.getWorldPosition(b);
  const v = b.sub(a);
  // in the BODY's frame, not the world's — measured against world x and y it
  // read the wrong angle for every lift that is not performed standing up
  if (root) v.applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).invert());
  return THREE.MathUtils.radToDeg(Math.atan2(Math.abs(v.x), Math.abs(v.y)));
}

/* THE POSE, JOINT BY JOINT.
 *
 * Every rotation below goes through `src/rig3d.js`, which means two things it
 * did not mean before: each joint turns about an axis belonging to the BONE
 * ABOVE IT rather than to the room, and each is bounded by the range a real
 * one has. An elbow is a hinge whose axis runs through the humerus from one
 * epicondyle to the other and travels with the arm; rotating the forearm about
 * the body's lateral axis instead swung it through a plane the elbow does not
 * have, which is what "bent like spaghetti" looks like.
 */
function applyPose(bones, rest, frames, pose, restAbduct = { L: 0, R: 0 }) {
  if (!pose) return;
  const F = (n) => frames[n];
  // TWO SIGN CONVENTIONS MEET HERE, and mixing them silently cost a rebuild.
  // The DATA says what the body does — "the elbow flexes 95°", "the hip flexes
  // 100°" (written negative, historically) — while the RENDERER needs which
  // way to turn a bone. The range of motion belongs to the first: clamped
  // against the rotation instead, 95° of elbow flexion came out as 5° and
  // every arm in the app hung dead straight.
  const j = (name, axis, anat, rom, dir = -1) =>
    JOINT.hinge(bones[name], rest[name], F(name), axis, dir * JOINT.clampTo(anat, rom), null);

  // TRUNK, root down — a child's frame is only meaningful once its parent is posed
  j('pelvis', 'lateral', pose.hipTilt || 0, JOINT.ROM.spine, 1);
  j('spine', 'lateral', pose.spine || 0, JOINT.ROM.spine);
  JOINT.roll(bones.spine, pose.spineTwist || 0, JOINT.ROM.spineTwist);
  j('chest', 'lateral', pose.chest || 0, JOINT.ROM.chest);
  j('neck', 'lateral', pose.neck || 0, JOINT.ROM.neck);
  JOINT.roll(bones.neck, pose.neckTurn || 0, JOINT.ROM.neckTurn);
  // The head goes through here too, even though no pose names it. Every bone
  // this function touches gets reset to rest first; a bone it does not touch
  // keeps whatever the last frame left on it — and levelGaze and secondary
  // both PREMULTIPLY onto the head. It was accumulating a few degrees per
  // frame for as long as the panel stayed open, so the longer he looked at
  // the figure the further its head tipped back. Silent, and it looked like a
  // posing fault every time.
  j('head', 'lateral', pose.headPitch || 0, JOINT.ROM.neck);

  for (const side of ['L', 'R']) {
    const s = side === 'L' ? 1 : -1;
    // THIS side's channels: a single-arm lift poses each arm on its own
    // (`elbow_R` overrides `elbow` on the right only; see rig3d sidePose)
    const sp = JOINT.sidePose(pose, side);
    // the scapula takes its share of the elevation; the humerus takes the rest
    const { scap, keep } = JOINT.scapularShare(sp);
    // sign MEASURED, not assumed: as the arm went up the shoulder joint fell
    // ten centimetres, so the scapula's share was being subtracted from the
    // elevation instead of added to it, and an overhead press topped out at
    // ear height. See the note above hinge() about clamping the anatomy first.
    JOINT.hinge(bones[`clavicle${side}`], rest[`clavicle${side}`], F(`clavicle${side}`),
      'anterior', s * scap, null);
    const abd = ((sp.shoulderAbduct != null ? sp.shoulderAbduct : 0) * keep) - restAbduct[side];

    // SHOULDER — a ball joint, composed the way a clinician measures it:
    // flexion, then abduction, then rotation about the arm itself.
    const spec = [
      ['lateral', -JOINT.clampTo((sp.shoulder || 0) * keep, JOINT.ROM.shoulder), null],
      ['anterior', s * abd, null],
      ['long', s * JOINT.clampTo(sp.shoulderRotate || 0, JOINT.ROM.shoulderRotate), null],
    ];
    JOINT.ball(bones[`upperarm${side}`], rest[`upperarm${side}`], F(`upperarm${side}`), spec);
    // the deltoid helper takes half the rotation — the cap follows the arm,
    // the chest and trap stay where they belong
    JOINT.ball(bones[`deltoid${side}`], rest[`deltoid${side}`], F(`deltoid${side}`),
      spec.map(([ax, d, r]) => [ax, d * 0.5, r]));
    // ...and the humerus turned about its OWN length, which none of the three
    // above is (see ROM.shoulderRoll). The rear-delt sweep needs it to keep a
    // vertical handle vertical as the arm goes back to a T, and the face pull
    // to keep the forearms pointing in at the rope as the elbows flare. Sign
    // MEASURED: +60 on the bone turned a T-pose forearm DOWN, so external is
    // the negative turn.
    if (sp.shoulderRoll) {
      const roll = JOINT.clampTo(sp.shoulderRoll, JOINT.ROM.shoulderRoll);
      JOINT.roll(bones[`upperarm${side}`], -s * roll, null);
      JOINT.roll(bones[`deltoid${side}`], -s * roll * 0.5, null);
    }

    // ELBOW — a hinge on the humerus, and the reason rig3d.js exists
    j(`forearm${side}`, 'lateral', sp.elbow || 0, JOINT.ROM.elbow);
    // pronation is progressive along a real forearm; all of it at the elbow
    // corkscrews the mesh, so it is split with the wrist
    JOINT.roll(bones[`forearm${side}`], s * (sp.forearmTwist || 0) * 0.45, JOINT.ROM.forearmTwist);
    j(`hand${side}`, 'lateral', sp.wrist || 0, JOINT.ROM.wrist);
    JOINT.roll(bones[`hand${side}`], s * (sp.forearmTwist || 0) * 0.55, JOINT.ROM.forearmTwist);
    JOINT.closeHand(bones, rest, frames, side, sp.grip, sp.gripStyle, sp.gripSpread);

    // HIP — a ball joint like the shoulder. The data writes flexion NEGATIVE
    // here, so the range is read against its opposite.
    const back = side === 'R' && sp.hipBack != null;
    const hipFlex = -(back ? (sp.hipBack || 0) : (sp.hip || 0));
    JOINT.ball(bones[`thigh${side}`], rest[`thigh${side}`], F(`thigh${side}`), [
      ['lateral', -JOINT.clampTo(hipFlex, JOINT.ROM.hip), null],
      ['anterior', s * JOINT.clampTo(sp.hipAbduct || 0, JOINT.ROM.hipAbduct), null],
      ['long', s * JOINT.clampTo(sp.hipRotate || 0, JOINT.ROM.hipRotate), null],
    ]);
    // KNEE and ANKLE — hinges on the bone above, so they bend in the leg's
    // own plane however the leg is turned
    j(`shin${side}`, 'lateral', back ? (sp.kneeBack || 0) : (sp.knee || 0), JOINT.ROM.knee, 1);
    // Sign MEASURED, not assumed: with +1 a plantarflexed foot turned toes-UP,
    // and a calf raise sank him two centimetres instead of lifting him.
    j(`foot${side}`, 'lateral', sp.ankle || 0, JOINT.ROM.ankle, -1);

    // the shrug is a translation, not a rotation — and absent means back to
    // rest, not "leave it"
    const c = bones[`clavicle${side}`];
    if (c && rest[`clavicle${side}_pos`]) {
      c.position.y = rest[`clavicle${side}_pos`].y + 0.035 * (sp.shoulderShrug || 0);
      c.updateMatrixWorld(true);
    }
  }
}

/* ------------------------------ standing on -------------------------------
 * A STANDING LIFT IS A CLOSED CHAIN. The rig is rooted at the pelvis, so
 * posing the hip and knee folds the legs while the pelvis stays exactly where
 * it was — the figure squatted by sitting down onto an invisible chair, torso
 * bolt upright, feet swinging in the air, the bar never descending. Hayden,
 * 9 Sep 2026: "some extra stretching… that does not make it look anatomically
 * correct and like a human actually moves."
 *
 * The body does not hang from its pelvis. It stands on the floor. So after
 * every pose, the whole figure is rotated and dropped until the feet are back
 * where physics puts them:
 *
 *   1. LEAN — turn the body about X until the shin sits at the angle the
 *      ankle is dorsiflexed to. This is where a squat's forward torso lean
 *      comes from; it was never in the joint data because it is not a joint.
 *   2. PLANT — drop the body until the lower sole touches the floor, and slide
 *      it so the feet stay over the same spot instead of walking away.
 *
 * Everything the lift moves then follows for free: the bar descends because
 * the traps descend, the head stays over the feet, the hips travel back.
 */
/* How far a camera has to stand from a box, along `eye`, for every corner of
 * it to land inside the frustum. Exact rather than approximate: a point sits
 * inside when its offsets across the view are within the frustum's half-widths
 * at its own depth, so each corner sets a minimum distance and the largest of
 * those wins. */
function fitDistance(box, centre, eye, camera) {
  const vTan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const hTan = vTan * Math.max(0.2, camera.aspect);
  const right = new THREE.Vector3().crossVectors(eye, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, eye).normalize();
  const p = new THREE.Vector3();
  let need = 0.4;
  for (let i = 0; i < 8; i++) {
    p.set(i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y,
      i & 4 ? box.max.z : box.min.z).sub(centre);
    need = Math.max(need,
      p.dot(eye) + Math.abs(p.dot(right)) / hTan,
      p.dot(eye) + Math.abs(p.dot(up)) / vTan);
  }
  return need;
}

/* SOFT EDGES ON THE MUSCLE HIGHLIGHTS.
 *
 * The body arrives split into one mesh per muscle group, and tinting a whole
 * group at once makes every border a hard cut along quad edges — a staircase
 * about a centimetre a step, which at the size the app actually draws him
 * reads as a texture bug rather than as anatomy. Anatomy has no edges like
 * that: a muscle fades into the fascia around it.
 *
 * So each vertex gets how deep inside its own group it sits, and the shader
 * fades the highlight out with it. A vertex on a border is one that shares its
 * position with a vertex in a DIFFERENT group's mesh — which is exactly what a
 * shared border is once the surface has been split — and depth is how many
 * edges away the nearest of those is.
 *
 * Done here rather than in the Blender pipeline on purpose: baked into the
 * vertex colour's spare channel, the glTF exporter kept it for the first
 * primitive and flattened it to 1 for the other eighteen. Computing it at load
 * costs about fifty milliseconds once and cannot be silently dropped.
 */
// WHERE A SET OF MUSCLES IS, on the rig as loaded. Each region is a material
// named `mus_<id>`; a mesh may carry one material or a list of them with
// index groups. The centroid of every vertex those groups own, in world
// space — read from the geometry rather than assumed from a table, so a
// re-export of the model cannot silently move the camera onto the wrong
// place. Null when none of the ids is on this rig, and the caller keeps the
// whole-body frame.
function muscleCentre(root, ids) {
  const want = new Set((ids || []).map((id) => `mus_${id}`));
  const sum = new THREE.Vector3();
  let n = 0;
  const v = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const pos = o.geometry.getAttribute('position');
    if (!pos) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const index = o.geometry.getIndex();
    o.updateWorldMatrix(true, false);
    mats.forEach((m, mi) => {
      if (!want.has(m?.name)) return;
      const groups = o.geometry.groups?.length ? o.geometry.groups.filter((g) => g.materialIndex === mi) : [{ start: 0, count: index ? index.count : pos.count }];
      for (const g of groups) {
        // every 7th vertex is plenty for a centroid and keeps this under a
        // millisecond on the 22k-vertex rig
        for (let i = g.start; i < g.start + g.count; i += 7) {
          const vi = index ? index.getX(i) : i;
          v.fromBufferAttribute(pos, vi).applyMatrix4(o.matrixWorld);
          sum.add(v); n++;
        }
      }
    });
  });
  return n ? sum.multiplyScalar(1 / n) : null;
}

function featherEdges(root, rings = 4) {
  const meshes = [];
  const seen = new Map();                       // quantised position -> mesh id
  root.traverse((o) => { if (o.isMesh && o.geometry.getAttribute('position')) meshes.push(o); });
  if (meshes.length < 2) return;
  const key = (p, i) => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  meshes.forEach((m, mi) => {
    const p = m.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = key(p, i);
      const had = seen.get(k);
      if (had === undefined) seen.set(k, mi);
      else if (had !== mi) seen.set(k, -1);      // -1: shared with another group
    }
  });
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position');
    const idx = m.geometry.getIndex();
    const n = p.count;
    const dist = new Int16Array(n).fill(-1);
    const queue = [];
    for (let i = 0; i < n; i++) {
      if (seen.get(key(p, i)) === -1) { dist[i] = 0; queue.push(i); }
    }
    if (queue.length && idx) {
      // neighbours straight off the triangle list — no adjacency to build
      const adj = new Map();
      const link = (a, b) => {
        let l = adj.get(a); if (!l) { l = []; adj.set(a, l); } if (!l.includes(b)) l.push(b);
      };
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t); const b = idx.getX(t + 1); const c = idx.getX(t + 2);
        link(a, b); link(b, a); link(b, c); link(c, b); link(c, a); link(a, c);
      }
      for (let h = 0; h < queue.length; h++) {
        const v = queue[h];
        if (dist[v] >= rings) continue;
        for (const w of adj.get(v) || []) {
          if (dist[w] === -1) { dist[w] = dist[v] + 1; queue.push(w); }
        }
      }
    }
    const f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = dist[i] === -1 ? 1 : Math.min(dist[i], rings) / rings;
    m.geometry.setAttribute('aFeather', new THREE.BufferAttribute(f, 1));
  }
}

function restContacts(bones) {
  // Two points per foot, in the FOOT bone's own space: the floor under the
  // ankle, and the floor under the BALL. Two, because a calf raise pivots on
  // the ball and a squat sits on the whole sole — tracking one point put the
  // toes through the floor the moment the heel came up.
  //
  // BALL, not tip, and not `localToWorld(0, 1, 0)` — that is a point one METRE
  // along the foot bone, five times past the end of the foot. A calf raise
  // pivoting there lifted him 27 cm off the ground instead of 11. The ball of
  // the foot sits about 13 cm in front of the ankle on a 180 cm figure, and it
  // is the joint a heel actually rises over.
  const BALL = 0.13;
  const out = { z0: 0 };
  let z = 0; let n = 0;
  for (const side of ['L', 'R']) {
    const f = bones[`foot${side}`];
    if (!f) continue;
    const ankle = f.getWorldPosition(new THREE.Vector3());
    // BALL is 13 cm FORWARD of the ankle, measured horizontally — not 13 cm
    // along the foot bone. This rig's foot bone drops steeply from the ankle
    // and reaches the floor after about 15 cm, so a distance along it buys
    // only 6.6 cm of lever, and a calf raise lifted him under two centimetres
    // however far the foot turned. Anatomy puts the metatarsal heads roughly
    // that far in front of the ankle, and that is the arm the heel rises over.
    const fore = f.localToWorld(new THREE.Vector3(0, 1, 0)).sub(ankle);
    fore.y = 0;
    if (fore.lengthSq() > 1e-8) fore.normalize(); else fore.set(0, 0, 1);
    const toe = ankle.clone().addScaledVector(fore, BALL);
    out[side] = {
      heel: f.worldToLocal(new THREE.Vector3(ankle.x, 0, ankle.z)),
      toe: f.worldToLocal(new THREE.Vector3(toe.x, 0, toe.z)),
    };
    z += ankle.z; n += 1;
  }
  out.z0 = n ? z / n : 0;
  return out;
}

const WORLD_X = new THREE.Vector3(1, 0, 0);

function pitchOf(v, fwd) {
  // + when the far end points ANTERIOR of straight down
  return Math.atan2(v.dot(fwd), -v.y);
}

function segPitch(bones, a, b, fwd) {
  const A = bones[a]; const B = bones[b];
  if (!A || !B) return 0;
  return pitchOf(B.getWorldPosition(new THREE.Vector3()).sub(A.getWorldPosition(new THREE.Vector3())), fwd);
}

function footPitch(bones, side, fwd) {
  const f = bones[`foot${side}`];
  if (!f) return 0;
  const head = f.getWorldPosition(new THREE.Vector3());
  return pitchOf(f.localToWorld(new THREE.Vector3(0, 1, 0)).sub(head), fwd);
}

// Turn something about the world X axis until a measured angle hits its target.
// Three sign conventions meet in this file — Blender's bone axes, the glTF
// Y-up conversion, and this file's flexion signs — and reasoning through all
// three produced a squat that reclined backwards. So the correction checks
// itself: apply it, measure again, and if the error grew, take the other way.
function turnUntil(obj, measure, target) {
  const err = () => measure() - target;
  let d = err();
  if (Math.abs(d) < 1e-4) return;
  // First step doubles as the sign check.
  obj.rotateOnWorldAxis(WORLD_X, -d);
  obj.updateMatrixWorld(true);
  if (Math.abs(err()) > Math.abs(d)) {
    obj.rotateOnWorldAxis(WORLD_X, 2 * d);
    obj.updateMatrixWorld(true);
  }
  // ...then converge. One step is exact only when the thing being turned lies
  // square to world X, and a stance is toed out: a calf raise asked for 34
  // degrees of plantarflexion and got 14, so he rose an inch onto his toes.
  for (let i = 0; i < 5; i++) {
    const e = err();
    if (Math.abs(e) < 2e-3) break;
    obj.rotateOnWorldAxis(WORLD_X, -e);
    obj.updateMatrixWorld(true);
    if (Math.abs(err()) > Math.abs(e)) {          // overshot: take it back
      obj.rotateOnWorldAxis(WORLD_X, e);
      obj.updateMatrixWorld(true);
      break;
    }
    d = e;
  }
}

/* A HANG IS A CONTACT TOO.
 *
 * A pull-up is the mirror of a squat: the hands are the fixed point and the
 * body travels. Placed at a guessed height the figure stood beside the frame
 * with its arms up, and nothing about the rep read as rising to a bar. So the
 * hands are pinned to the bar and the body hangs from them — which makes the
 * chin clearing the bar the actual output of the joint angles, not a promise.
 */
function hangFrom(root, bones, bar, grip) {
  const l = grip ? grip('L') : bones.handL;
  const r = grip ? grip('R') : bones.handR;
  if (!l || !r || !bar) return;
  // ALL THREE AXES. Pinning only the height let the hands drift forward as the
  // shoulder angle closed, so at the top of a pull-up he was holding thin air
  // a foot in front of the bar. The hands are the fixed point; the body is
  // what travels.
  // the GRIP, not the wrist: pinned by the hand bone the bar ran through his
  // forearm and the fingers hung in the air past it
  const m = (l.isBone ? l.getWorldPosition(new THREE.Vector3()) : l.clone())
    .add(r.isBone ? r.getWorldPosition(new THREE.Vector3()) : r.clone()).multiplyScalar(0.5);
  root.position.add(new THREE.Vector3(bar.x - m.x, bar.y - m.y, bar.z - m.z));
  root.updateMatrixWorld(true);
}

/* A LYING LIFT RESTS ON A PAD.
 *
 * The same fault as the standing one, wearing different clothes: the stances
 * placed the body with hand-tuned offsets, so a bench press floated a hand's
 * width above the bench and an incline press hung in the air beside it. A body
 * on a bench is in contact with it. So the contact point — the back of the
 * chest, or the glutes when seated — is measured once against the actual pad
 * plane and held there through the whole lift.
 */
const PAD = {
  // plane the body rests on: a point on it and its normal. These come from
  // bench(), so if the bench moves the body moves with it.
  // `depth` is how far the bone sits INSIDE the body from the surface it
  // rests on, measured along that surface's normal. It used to be a world
  // offset, which is the same thing only while the surface is level: on a
  // 30-degree incline the pad cut straight through his back.
  supine: { bone: 'chest', depth: 0.105, p: [0, 0.485, 0], n: [0, 1, 0] },
  incline30: { bone: 'chest', depth: 0.100, p: [0, 0.485, 0], n: [0, 0.866, 0.5] },
  prone: { bone: 'chest', depth: 0.105, p: [0, 0.485, 0], n: [0, 1, 0] },
  thrust: { bone: 'chest', depth: 0.105, p: [0, 0.485, 0], n: [0, 1, 0] },
  seated: { bone: 'pelvis', depth: 0.095, p: [0, 0.485, 0], n: [0, 1, 0] },
  'seated-back': { bone: 'pelvis', depth: 0.095, p: [0, 0.400, 0], n: [0, 1, 0] },
};

/* A bar that rests on the body decides where the hands must go, not the other
 * way round. Grip width and elbow direction are what actually distinguish a
 * back squat from a front rack, so they are the only two things this varies.
 *
 *   traps       hands out wide, elbows down and back, fingers over the bar
 *   front-rack  hands just outside the shoulders, elbows driven UP and forward,
 *               the bar carried on the delts with the fingers under it
 */
// a switch for the motion check, not for the app: ?debug=rig prints where
// each hand was ASKED to go and where it actually went
const RIG_DEBUG = typeof location !== 'undefined'
  && /(\?|&)debug=rig(&|$)/.test(location.search);

const GRIP_WIDTH = { traps: 2.60, 'front-rack': 1.15, 'floor-bar': 1.35 };

function reachToBar(bones, frames, barCentre, hold, fwd) {
  const up = new THREE.Vector3(0, 1, 0);
  // ALONG THE BAR, and the bar lies across the SHOULDERS — so measure the
  // lateral axis there, between the two of them. Deriving it from `fwd` put it
  // 25 degrees out, because `fwd` is the direction a toe points and a squat
  // stance is toed out; the right hand slid off the bar and forward, and that
  // arm came back across his chest.
  const shL = bones.upperarmL; const shR = bones.upperarmR;
  if (!shL || !shR) return;
  const lat = shL.getWorldPosition(new THREE.Vector3())
    .sub(shR.getWorldPosition(new THREE.Vector3()));
  lat.y = 0;
  if (lat.lengthSq() < 1e-6) return;
  lat.normalize();
  // and forward comes from the torso, not from a toe — see bodyAnterior()
  const ant = JOINT.bodyAnterior(bones, frames)
    || fwd.clone().addScaledVector(lat, -fwd.dot(lat)).normalize();
  const rack = hold === 'front-rack';
  const floor = hold === 'floor-bar';
  // HALF THE SHOULDER SPAN, once, for both hands — not each shoulder's own
  // distance to the bar. The bar sits a couple of centimetres off centre, and
  // measuring per side multiplied that by the grip factor into an eight
  // centimetre difference: one hand out by the plate, the other near the knurl.
  const span = Math.abs(
    shL.getWorldPosition(new THREE.Vector3())
      .sub(shR.getWorldPosition(new THREE.Vector3())).dot(lat)) / 2;
  if (span < 1e-4) return;
  const reach = span * (GRIP_WIDTH[hold] || 1.4);
  for (const side of ['L', 'R']) {
    const sh = bones[`upperarm${side}`];
    if (!sh) continue;
    const S = sh.getWorldPosition(new THREE.Vector3());
    const sign = Math.sign(S.clone().sub(barCentre).dot(lat)) || (side === 'L' ? 1 : -1);
    const out = lat.clone().multiplyScalar(sign);
    let target = barCentre.clone().addScaledVector(out, reach);
    // ...but never closer to the shoulder than a fully folded elbow reaches.
    // A front rack asked for a hand almost at its own shoulder, and the solver
    // obliged by folding the arm through itself into a pair of stumps.
    const dmin = JOINT.minReach(bones, side) * 1.03;
    if (target.distanceTo(S) < dmin) {
      target = JOINT.slideOut(S, barCentre, out, dmin) || target;
    }
    // where the elbow wants to be: hanging down and back under a squat bar,
    // driven forward and high under a front rack
    let pole;
    if (rack) pole = S.clone().addScaledVector(ant, 0.90).addScaledVector(up, 0.12);
    // hanging off a floor bar the elbow points down and a little outward, and
    // the arm is very nearly straight — the pole barely matters, but it must
    // not send the elbow forward into his own shins
    else if (floor) pole = S.clone().addScaledVector(up, -0.90).addScaledVector(out, 0.20);
    else pole = S.clone().addScaledVector(ant, -0.30).addScaledVector(up, -0.60);
    const got = JOINT.reachTo(bones, frames, side, target, pole);
    if (RIG_DEBUG) {
      const h = bones[`hand${side}`].getWorldPosition(new THREE.Vector3());
      console.log(`[rig] ${hold} ${side}`,
        'shoulder', S.toArray().map((v) => v.toFixed(3)).join(','),
        'target', target.toArray().map((v) => v.toFixed(3)).join(','),
        'hand', h.toArray().map((v) => v.toFixed(3)).join(','),
        'miss', h.distanceTo(target).toFixed(3), got);
    }
  }
}

function padContact(bones, stance, onFurniture = true, surface = null) {
  const cfg = PAD[stance];
  const b = cfg && bones[cfg.bone];
  if (!b) return null;
  // The equipment publishes the surface it offers; PAD's own numbers are the
  // fallback for anything that does not. Hand-written, they went stale the
  // moment the bench was rebuilt and the incline press floated above its pad.
  let p = surface ? surface.p.clone() : new THREE.Vector3(...cfg.p);
  const n = (surface ? surface.n.clone() : new THREE.Vector3(...cfg.n)).normalize();
  if (!onFurniture) { p = new THREE.Vector3(0, 0.02, 0); n.set(0, 1, 0); }
  const world = b.getWorldPosition(new THREE.Vector3()).addScaledVector(n, -cfg.depth);
  return { local: b.worldToLocal(world.clone()), bone: cfg.bone, p, n };
}

function rest_on(root, bones, pad) {
  if (!pad) return;
  const b = bones[pad.bone];
  if (!b) return;
  const world = b.localToWorld(pad.local.clone());
  // signed distance from the pad plane, pushed back along the normal
  const gap = world.clone().sub(pad.p).dot(pad.n);
  root.position.addScaledVector(pad.n, -gap);
  root.updateMatrixWorld(true);
}

/* A STANDING LIFT IS A CLOSED CHAIN.
 *
 * The rig is rooted at the pelvis, so posing the hip and knee folds the legs
 * while the pelvis stays exactly where it was: the figure squatted by sitting
 * down onto an invisible chair, torso bolt upright, feet in the air, the bar
 * never descending. Hayden, 9 Sep 2026 — "some extra stretching… that does not
 * make it look anatomically correct and like a human actually moves."
 *
 * A body does not hang from its pelvis; it stands on the floor. So after every
 * pose, three things are solved in order:
 *
 *   1. LEAN — turn the whole figure until the SHIN sits where the ankle angle
 *      says it should. This is where a squat's forward torso lean comes from,
 *      and it was never in the joint data because it is not a joint.
 *   2. ANKLE — turn each foot until it is flat on the floor, or, when the lift
 *      plantarflexes, until the heel has lifted by exactly that much.
 *   3. PLANT — drop until the lowest contact point (heel or toe) touches, and
 *      slide so the feet stay over the same spot instead of walking off.
 *
 * Everything else follows for free: the bar descends because the traps do, the
 * hips travel back, the head stays over the feet.
 */
/* BALANCE — the ankle answers for the load.
 *
 * Posed from joint angles alone the figure's centre of mass can sit anywhere:
 * a squatter over his heels, a man holding a barbell out in front and not
 * moving an inch to answer for it. Nobody watching knows the physics and
 * everybody sees the result. So the combined centre of mass — body AND bar —
 * is computed, and a few degrees of ankle dorsiflexion bring it back over the
 * middle of the foot. That is the ankle strategy, the first thing a standing
 * person actually uses, and because the foot is planted the correction moves
 * everything above it and nothing below.
 */
function balance(root, bones, pose, contacts, fwd, base, load) {
  if (!contacts || !contacts.L) return 0;
  const midfoot = () => {
    const p = new THREE.Vector3();
    let n = 0;
    for (const side of ['L', 'R']) {
      const f = bones[`foot${side}`];
      if (!f || !contacts[side]) continue;
      p.add(f.localToWorld(contacts[side].heel.clone()))
        .add(f.localToWorld(contacts[side].toe.clone()));
      n += 2;
    }
    return n ? p.divideScalar(n) : p;
  };
  // RELATIVE to how he stands with nothing in his hands. The ankle joint sits
  // behind the middle of the foot, so a standing body's mass is always a few
  // centimetres back of it — chase that absolute number and the figure bows
  // forward permanently, which is what the first attempt did. What balance
  // actually is, is not DRIFTING from your own neutral as the load moves.
  // How far his mass has drifted from where it sits at rest, with the load
  // included. Measured against the neutral stance because the ankle joint sits
  // behind the middle of the foot — a standing body's mass is always a few
  // centimetres back of it, and chasing that absolute number bows the figure
  // forward permanently, which is what the first attempt did.
  const baseline = base.comErr != null ? base.comErr : 0;
  const drift = JOINT.centreOfMass(bones, load).sub(midfoot()).dot(fwd) - baseline;

  // THE TRUNK ANSWERS, NOT THE ANKLE. An ankle has about 25° to give and it
  // fights the ground solver, which re-plants the feet and moves the reference
  // along with the body — so the loop just walked to its clamp with nothing to
  // show. A lifter balances a loaded squat by leaning the trunk, and that is
  // both the real mechanism and the one with the authority.
  //
  // Bounded and proportional rather than solved: the segment masses here are
  // Dempster's fractions placed at bone heads, which is good enough to say
  // WHICH WAY and ROUGHLY HOW MUCH a load pulls him, and not good enough to
  // claim a true centre of mass. What it buys is the thing that was missing —
  // the lean answers to the load and to the depth instead of being a constant.
  const lean = THREE.MathUtils.clamp(-drift * 34, -13, 13);
  if (Math.abs(lean) > 0.15) {
    settle(root, bones, { ...pose, spine: (pose.spine || 0) + lean }, contacts, fwd, base);
    JOINT.hinge(bones.spine, base.restSpine, base.frameSpine, 'lateral',
      -((pose.spine || 0) + lean), JOINT.ROM.spine);
  }
  return lean;
}

function settle(root, bones, pose, contacts, fwd, base) {
  if (!contacts || !contacts.L || !bones.footL) return;
  const ankle = pose?.ankle || 0;
  // Positive `ankle` is DORSIFLEXION — the shin travels forward over a planted
  // foot. Negative is plantarflexion, where the heel leaves the floor and the
  // shin stays put; a squat's shin must lean, a calf raise's must not.
  turnUntil(root, () => segPitch(bones, 'shinL', 'footL', fwd),
    -THREE.MathUtils.degToRad(Math.max(ankle, 0)));

  // FOOT FLAT is a constraint for a foot that is ON the floor, and that is the
  // only case it belongs in. Dorsiflexed, the shin travels over a planted foot
  // and the foot must be held to its rest pitch. PLANTARFLEXED, the heel has
  // left the floor and the pose has already turned the foot — forcing an
  // absolute pitch on top of that fought it, and a calf raise that asked for
  // 34 degrees came out with 14, so he rose an inch onto his toes. Let the
  // pose stand; the contact points below lift him over the ball.
  if (ankle >= 0) {
    for (const side of ['L', 'R']) {
      const f = bones[`foot${side}`];
      if (f) turnUntil(f, () => footPitch(bones, side, fwd), base.pitch[side]);
    }
  }

  let low = Infinity; let z = 0; let n = 0;
  for (const side of ['L', 'R']) {
    const f = bones[`foot${side}`];
    if (!f || !contacts[side]) continue;
    for (const k of ['heel', 'toe']) {
      const p = f.localToWorld(contacts[side][k].clone());
      low = Math.min(low, p.y);
      if (k === 'heel') { z += p.z; n += 1; }
    }
  }
  if (!n || !Number.isFinite(low)) return;
  root.position.y -= low - base.floor;
  root.position.z -= (z / n) - contacts.z0;
  root.updateMatrixWorld(true);
}

export default function Body3D({ muscles, pattern, name = '', height = 260,
  phase: frozen = null, view = 'three-quarter', chrome = true, focus = null,
  // LAYER — 'skin' is the body as you see it; 'muscle' takes the skin off and
  // shows the muscles themselves, each belly with its own tendon and fibre
  // direction. Same rig underneath, so the lift carries on either way.
  layer = 'skin',
  // THE SET HE ACTUALLY DID. Reps and RPE shape how the demonstration tires:
  // at RPE 10 the last rep grinds, at RPE 6 he never gets there. Defaults are
  // a normal working set, so a card with no logged set still looks like one.
  reps = 8, rpe = 8,
  // GLASS — the console's reading of the same figure. Everything that is not
  // being worked goes translucent and stops writing depth, so the lit muscles
  // read THROUGH the body from any angle instead of being occluded by skin.
  // The rim comes free from the sheen this material already carries: sheen is
  // view-dependent, which is exactly what a fresnel edge is.
  glass = false,
  // MUSCLE FOCUS — the spoken report's camera. A list of anatomy ids: the
  // figure frames the whole body first, then EASES IN on those regions while
  // Nova says the figure (design/JARVIS-REPORT-PLAN.md, beat two). The ease
  // is the point: a cut to a close-up is a different picture, a move into
  // one is the same body being looked at more closely. Reduced motion jumps.
  muscleFocus = null,
  // PALETTE — the same anatomy answers different questions. Training asks
  // what today works; Fuel asks what is waiting to be rebuilt, and debt is
  // not the same colour as a plan.
  palette = null }) {
  // The flat figure's pattern ids overlap with these but are coarser (it has
  // one "squat" for squats, leg presses and lunges). When the name resolves to
  // a 3D pattern, that wins — the whole point is that the movement is right.
  const pat = patternFor(name) || (pattern && PATTERNS[pattern] ? pattern : null);
  const mount = useRef(null);
  const [state, setState] = useState('loading');

  // the focus list compared by value, so a re-render with the same regions
  // does not rebuild the scene
  const focusKey = (muscleFocus || []).join(',');
  useEffect(() => {
    const el = mount.current;
    if (!el) return undefined;
    let raf = 0;
    let disposed = false;
    const width = el.clientWidth || 300;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ACES, not linear: three lamps and a linear response is what makes a
    // real-time figure look like plastic. A film response curve rolls the
    // highlights off the way skin actually behaves.
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 40);
    camera.position.set(1.9, 1.35, 2.9);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.0, 0);
    controls.enablePan = false;
    // a muscle close-up stands nearer than the whole-body floor allows
    controls.minDistance = muscleFocus?.length ? 0.3 : 1.6;
    controls.maxDistance = 6;
    controls.enableDamping = true;

    // IMAGE-BASED LIGHT. The single biggest step from "3D model" to
    // "photograph of a person": every point on the skin gathers light from a
    // whole room instead of from three lamps, so the shoulders, the ribs and
    // the inside of an arm are all lit differently and correctly. Generated,
    // not downloaded — no asset to ship and nothing to go stale.
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.62;

    const key = new THREE.DirectionalLight(0xfff2e2, 2.3);
    key.position.set(2.4, 3.4, 2.2);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 12;
    key.shadow.camera.left = -1.6;
    key.shadow.camera.right = 1.6;
    key.shadow.camera.top = 2.6;
    key.shadow.camera.bottom = -0.6;
    key.shadow.bias = -0.0012;
    key.shadow.normalBias = 0.018;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xbcd4ff, 0.45);
    fill.position.set(-2.6, 1.4, 1.8);
    scene.add(fill);
    const rim = new THREE.DirectionalLight(0x9fdcff, 1.15);
    rim.position.set(-1.6, 2.2, -2.8);
    scene.add(rim);

    // A body with no shadow floats. This plane shows nothing but the shadow
    // that lands on it, so the card's own background still shows through.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 6),
      new THREE.ShadowMaterial({ opacity: 0.34 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const primary = new Set(muscles?.primary || []);
    const secondary = new Set(muscles?.secondary || []);
    const PRI = palette?.primary ? new THREE.Color(palette.primary) : PRIMARY;
    const SEC = palette?.secondary ? new THREE.Color(palette.secondary) : SECONDARY;
    // EACH MUSCLE IN ITS OWN HUE (22 Sep 2026). With no palette handed in, a
    // lit chest is coral, a lit lat is teal, a lit tricep is violet — the same
    // tokens the volume bars, the legend and the report's rail wear, so the
    // colour means the muscle everywhere he sees it. A supporting muscle
    // wears the same hue pulled halfway toward skin-grey: still identifiably
    // itself, visibly not the muscle doing the work. A caller with its own
    // question (Fuel's debt colour) still passes a palette and gets it.
    const perMuscle = !palette?.primary;
    const GREY = new THREE.Color(0x8a8a96);
    const hueFor = (group, support) => {
      const hex = perMuscle ? muscleHexStatic(group) : null;
      if (!hex) return support ? SEC : PRI;
      const c = new THREE.Color(hex);
      return support ? c.lerp(GREY, 0.5) : c;
    };

    loadModel().then((gltf) => {
      if (disposed) return;
      // the camera's move into a muscle, while it lasts — declared HERE,
      // above the framing that starts it, because a `let` further down the
      // same scope is a temporal-dead-zone ReferenceError at the assignment,
      // which the catch below turned into a silently blank figure (23 Sep)
      let ease = null;
      // SkeletonUtils, not Object3D.clone: a plain clone of a SkinnedMesh keeps
      // pointing at the ORIGINAL skeleton, so the copy poses nothing and draws
      // nothing — the model was in the scene, correctly scaled, and invisible.
      const root = cloneSkinned(gltf.scene);
      scene.add(root);
      featherEdges(root);

      // tint each muscle group's own material — the segmentation the model was
      // built with IS the highlight, so a lit muscle is the real muscle
      root.traverse((o) => {
        if (!o.isMesh) return;
        o.frustumCulled = false;
        o.castShadow = true;
        o.receiveShadow = true;
        const wasArray = Array.isArray(o.material);
        const mats = wasArray ? o.material : [o.material];
        const tinted = mats.map((m) => {
          const group = (m.name || '').replace(/^mus_/, '');
          const isMeat = layer === 'muscle';
          const lit = primary.has(group) ? (isMeat ? MEAT_PRIMARY : hueFor(group, false))
            : secondary.has(group) ? (isMeat ? MEAT_SECONDARY : hueFor(group, true)) : null;
          // SKIN, physically. Sheen is the peach-fuzz rim you see on a real
          // arm against a light; the low specular and high-ish roughness stop
          // it reading as wet plastic; the faint red emissive stands in for
          // subsurface scatter, which is what makes skin look alive and is far
          // too expensive to compute per pixel on a phone.
          const meat = isMeat;
          const mat = new THREE.MeshPhysicalMaterial({
            // Ambient occlusion is baked into the mesh as a vertex colour, and
            // vertexColors multiplies it into the base — so the creases, the
            // armpit, the line under the pec all darken the way they do on a
            // real body, with no texture to ship.
            vertexColors: true,
            color: (meat
              ? (group === 'frame' ? MEAT_DEEP : MEAT)
              : (group === 'frame' ? SKIN_DEEP : SKIN)).clone(),
            roughness: 0.58,
            metalness: 0.0,
            sheen: 0.5,
            sheenRoughness: 0.75,
            sheenColor: new THREE.Color(0xffd9c4),
            specularIntensity: 0.32,
            envMapIntensity: 0.95,
            emissive: SUBSURFACE.clone(),
            emissiveIntensity: 0.055,
          });
          mat.name = m.name;
          if (meat) {
            // FASCIA AND FIBRE. The feather is zero where two muscles meet, so
            // it draws the pale cord of connective tissue exactly along the
            // line the relief pass already grooved — and fibres run along the
            // belly, which is the thing that tells you which way a muscle
            // pulls before you can name it. Both are procedural: no texture to
            // ship, no UV layout to keep valid through a decimate.
            mat.sheen = 0.25;
            mat.sheenColor = new THREE.Color(0xd8a08a);
            mat.roughness = 0.72;
            mat.specularIntensity = 0.18;
            mat.emissive = MEAT_DEEP.clone();
            mat.emissiveIntensity = 0.10;
            mat.onBeforeCompile = (shader) => {
              shader.uniforms.uFascia = { value: FASCIA.clone() };
              shader.vertexShader = shader.vertexShader
                .replace('void main() {',
                  'attribute float aFeather;\nvarying float vFeather;\nvarying vec3 vLocal;\nvoid main() {')
                .replace('#include <begin_vertex>',
                  '#include <begin_vertex>\n  vFeather = aFeather;\n  vLocal = position;');
              shader.fragmentShader = shader.fragmentShader
                .replace('void main() {',
                  'uniform vec3 uFascia;\nvarying float vFeather;\nvarying vec3 vLocal;\nvoid main() {')
                .replace('#include <color_fragment>', `
                  #include <color_fragment>
                  float fib = 0.90 + 0.10 * sin(dot(vLocal, vec3(210.0, 190.0, 230.0)));
                  diffuseColor.rgb *= fib;
                  float cord = 1.0 - smoothstep(0.0, 0.38, vFeather);
                  diffuseColor.rgb = mix(diffuseColor.rgb, uFascia, 0.62 * cord);
                `);
            };
            mat.customProgramCacheKey = () => 'meat';
          }
          if (lit) {
            // A lit muscle is skin TINTED, not skin replaced. Emissive is
            // unlit by definition, so leaning on it flattened the highlight
            // into a pastel sticker with no form at all — the shoulder and the
            // rib underneath it came out the same flat pink. Most of the
            // highlight now rides on sheen, which is view-dependent and so
            // keeps the shading, with just enough emissive to lift it.
            // The base takes a DEEPER version of the highlight — the token
            // colours are already light, so tinting light skin with them gave
            // a pastel sticker with no shading. The brightness rides on sheen,
            // which is view-dependent and so still shows the form underneath.
            // A HIGHLIGHT THAT FADES INTO THE SKIN AROUND IT.
            //
            // Tinting the whole group at once made every boundary a hard cut
            // along quad edges — a staircase a centimetre a step, which reads
            // as a texture bug at the size the app actually draws him. The
            // mesh carries how deep each vertex sits inside its group in the
            // alpha channel (zero on a boundary), so the mix rides that and a
            // 1 cm staircase becomes a 3 cm gradient. Anatomy does not have
            // edges like a cut-out; a muscle fades into the fascia around it.
            mat.onBeforeCompile = (shader) => {
              shader.uniforms.uLit = { value: lit.clone().multiplyScalar(0.52) };
              shader.fragmentShader = shader.fragmentShader
                .replace('#include <color_fragment>', `
                  #include <color_fragment>
                  diffuseColor.rgb = mix(diffuseColor.rgb, uLit, 0.92 * vFeather);
                  // ...and the crease between two muscles. On a lean body the
                  // separation between one belly and the next reads as a fine
                  // shadow, not a colour change — the feather is zero exactly
                  // there, so it draws the line the relief pass already carved
                  // and the muscles stop being flat areas of tint.
                  diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.30, vFeather));
                `)
                // the glow has to fade with it too, or it paints the old hard
                // edge straight back over the gradient
                .replace('#include <emissivemap_fragment>', `
                  #include <emissivemap_fragment>
                  totalEmissiveRadiance *= vFeather;
                `)
                .replace('void main() {',
                  'uniform vec3 uLit;\nvarying float vFeather;\nvoid main() {');
              shader.vertexShader = shader.vertexShader
                .replace('void main() {',
                  'attribute float aFeather;\nvarying float vFeather;\nvoid main() {')
                .replace('#include <begin_vertex>',
                  '#include <begin_vertex>\n  vFeather = aFeather;');
            };
            mat.customProgramCacheKey = () => `lit-${lit.getHexString()}`;
            mat.emissive = lit.clone();
            mat.emissiveIntensity = 0.10;
            // sheen is a whole-material property with no per-vertex path, so it
            // stays neutral: tinted, it redrew the hard border every frame
            mat.sheen = 0.55;
            mat.sheenRoughness = 0.38;
            mat.roughness = 0.44;
            mat.envMapIntensity = 0.62;
          }
          if (!lit && !meat) {
            // The same crease on the tissue that is NOT being worked. Without
            // it only the highlighted muscles had separation and the rest of
            // the body went back to being a smooth mannequin — which is the
            // half of the figure that carries the anatomy the rest of the time.
            mat.onBeforeCompile = (shader) => {
              shader.fragmentShader = shader.fragmentShader
                .replace('#include <color_fragment>', `
                  #include <color_fragment>
                  diffuseColor.rgb *= 1.0 - 0.20 * (1.0 - smoothstep(0.0, 0.30, vFeather));
                `)
                .replace('void main() {', 'varying float vFeather;\nvoid main() {');
              shader.vertexShader = shader.vertexShader
                .replace('void main() {',
                  'attribute float aFeather;\nvarying float vFeather;\nvoid main() {')
                .replace('#include <begin_vertex>',
                  '#include <begin_vertex>\n  vFeather = aFeather;');
            };
            mat.customProgramCacheKey = () => 'skin-crease';
          }
          // GLASS: the shell and the unworked tissue become something you see
          // INTO. Only lit muscle keeps writing depth, which is what puts it
          // in front of the body rather than behind it.
          if (glass && !lit) {
            mat.transparent = true;
            mat.opacity = group === 'frame' ? 0.19 : 0.22;
            mat.depthWrite = false;
            mat.roughness = 0.30;
            mat.metalness = 0.0;
            mat.sheen = 1.0;                       // the rim, for free
            mat.sheenRoughness = 0.18;
            mat.sheenColor = new THREE.Color(0x9fc4ff);
            mat.emissive = new THREE.Color(0x1b2450);
            mat.emissiveIntensity = 0.5;
            mat.envMapIntensity = 1.5;
            o.castShadow = false;                  // glass does not throw a hard shadow
          } else if (glass && lit) {
            // the subject, and it should look lit from within rather than
            // merely tinted, because it is the only solid thing left
            mat.emissiveIntensity = 0.22;
            mat.sheen = 0.85;
            mat.envMapIntensity = 1.1;
            o.renderOrder = 2;
          }
          return mat;
        });
        // Keep the SHAPE of material: each mesh here carries exactly one, and
        // assigning a one-element ARRAY makes three.js look for geometry groups
        // that do not exist — the model was present, lit and invisible.
        o.material = wasArray ? tinted : tinted[0];
      });

      const bones = {};
      const rest = {};
      root.traverse((o) => {
        if (o.isBone) {
          bones[o.name] = o;
          rest[o.name] = o.quaternion.clone();
          rest[`${o.name}_pos`] = o.position.clone();
        }
      });

      // STANCE — where the body IS. A bench press lies down, a pull-up hangs,
      // a leg extension sits. Posing joints alone left every lift standing at
      // the origin, which read as a man doing a bench press in mid-air.
      const stance = (pat && PATTERNS[pat] && PATTERNS[pat].stance) || 'standing';
      const BENCH_TOP = 0.49;      // pad height, matching bench()
      if (stance === 'supine') {
        root.rotation.x = -Math.PI / 2;      // on his back, head toward -Z
        root.position.set(0, BENCH_TOP, 0.30);
      } else if (stance === 'incline30') {
        root.rotation.x = -Math.PI / 2 + THREE.MathUtils.degToRad(30);
        root.position.set(0, BENCH_TOP + 0.10, 0.20);
      } else if (stance === 'prone') {
        root.rotation.x = Math.PI / 2;
        root.position.set(0, BENCH_TOP, -0.42);
      } else if (stance === 'hanging') {
        root.position.set(0, 0.30, 0);       // feet clear of the floor
      } else if (stance === 'seated') {
        root.position.set(0, BENCH_TOP - 0.44, 0.10);
      } else if (stance === 'seated-back') {
        root.rotation.x = -THREE.MathUtils.degToRad(55);
        root.position.set(0, 0.62, 0.34);
      } else if (stance === 'thrust') {
        root.rotation.x = -Math.PI / 2;
        root.position.set(0, BENCH_TOP - 0.06, 0.10);
      }
      root.updateMatrixWorld(true);
      // measured in the rest pose, in the stance the lift is performed in
      const GROUNDED = stance === 'standing';
      // A pad only exists if the lift actually has one. A crunch on 'supine'
      // was being seated on an invisible bench half a metre up.
      const onFurniture = /bench|machine|thrust/.test(equipmentFor(name, pat) || '');
      // measured with the skeleton untouched, so a hinge can turn about an
      // axis that belongs to its limb rather than to the room
      const frames = JOINT.restFrames(bones, root);
      // and the corrective shapes, found once — declared here because the
      // framing pass poses the figure and needs them too
      const corrective = JOINT.correctiveTargets(root);
      // where the load actually sits, and how heavy it is relative to him —
      // so a bar on the back leans him forward and a light dumbbell does not
      /* WHEN THE BAR IS ON THE FLOOR, THE FLOOR IS CARRYING IT.
       *
       * Balance leans the trunk away from a load held in front — correct while
       * he is holding it, and wrong at the bottom of a deadlift, where the bar
       * is still on the ground and he has not taken its weight yet. The solver
       * was leaning him back off a bar he was not yet carrying, which is
       * exactly what stopped his shoulders getting over it.
       *
       * So the load transfers as the bar breaks the floor. Driven by HIP
       * EXTENSION, not by the bar's own height — that was circular: the bar
       * sat high because balance leaned him back, balance leaned him back
       * because the load read as borne, and the load read as borne because the
       * bar sat high. The hips are the thing that actually breaks a bar off
       * the ground, and they are known before any of this is placed.
       *
       * Over the first quarter of the pull, because once a bar is moving the
       * lifter has all of it.
       */
      const startHip = (pat && PATTERNS[pat]?.start?.hip) || 0;
      const loadOf = (sp, bs, id, po) => {
        const mass = JOINT.LOAD_MASS[id] || 0;
        if (!mass) return null;
        const ride = anchor[sp.hold];
        const at = ride && bs.chest ? bs.chest.localToWorld(ride.clone())
          : (gripPoint('L') && gripPoint('R')
            ? gripPoint('L').add(gripPoint('R')).multiplyScalar(0.5) : null);
        if (!at) return null;
        if (!sp.floorRests || !startHip) return { mass, at };
        const pulled = 1 - ((po?.hip || 0) / startHip);       // 0 at the floor
        const borne = Math.max(0, Math.min(1, pulled / 0.25));
        return borne > 0 ? { mass: mass * borne, at } : null;
      };

      const contacts = restContacts(bones);
      const fwd = (() => {
        // Which way the toes point, measured off the rig rather than assumed:
        // a Blender bone's local +Y runs head → tail and the foot bone's tail
        // is the toe. Guessing it from an axis convention is how a figure ends
        // up squatting backwards.
        const f = bones.footL || bones.footR;
        if (!f) return new THREE.Vector3(0, 0, 1);
        const d = f.localToWorld(new THREE.Vector3(0, 1, 0)).sub(f.getWorldPosition(new THREE.Vector3()));
        d.y = 0;
        return d.lengthSq() < 1e-9 ? new THREE.Vector3(0, 0, 1) : d.normalize();
      })();
      // MEASURED ON THE REST BODY, before a single joint is touched. When the
      // framing pass started posing the figure, this line still sat after it
      // and read the A-pose abduction off an arm already holding a barbell —
      // every arm in every lift was then rotated from a fiction.
      const restAbduct = { L: restAbduction(bones, 'L', root), R: restAbduction(bones, 'R', root) };
      // Where a bar RIDES the body — across the traps, or racked on the front
      // delts. Anchored in the chest bone's own space, worked out once from the
      // rest pose, so the bar follows the torso through the lift instead of
      // hanging at a fixed world height while the man squats away beneath it.
      // Where a hand actually holds something: the middle of the closed fist,
      // not the wrist and not the midpoint between the two hands. A bar placed
      // at the hand BONE passes behind the fingers, which is what it had been
      // doing.
      const gripPoint = (sideTag) => {
        const h = bones[`hand${sideTag}`];
        if (!h) return null;
        const a = h.getWorldPosition(new THREE.Vector3());
        // the middle finger's knuckle IS the grip: a bar crosses the palm
        // there, and the fingers close over it from that line
        const k = bones[`middle1${sideTag}`] || bones[`index1${sideTag}`];
        if (!k) return a;
        return a.lerp(k.getWorldPosition(new THREE.Vector3()), 0.92);
      };
      const anchor = {};
      const bodyUp = new THREE.Vector3(0, 1, 0)
        .applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion())).normalize();
      if (bones.chest) {
        // measured off the body, not written as coordinates: a front rack is
        // "in front of the collarbones", and hardcoding +Z for that put the bar
        // behind his head
        const c = bones.chest.getWorldPosition(new THREE.Vector3());
        anchor.traps = bones.chest.worldToLocal(
          c.clone().addScaledVector(bodyUp, 0.190).addScaledVector(fwd, -0.055));
        anchor['front-rack'] = bones.chest.worldToLocal(
          c.clone().addScaledVector(bodyUp, 0.140).addScaledVector(fwd, 0.105));
      }

      const baseTransform = {
        pos: root.position.clone(), quat: root.quaternion.clone(), floor: 0,
        pitch: { L: footPitch(bones, 'L', fwd), R: footPitch(bones, 'R', fwd) },
      };
      // how his own mass sits over his feet with nothing in his hands — the
      // zero that balance is measured against
      baseTransform.restSpine = rest.spine;
      baseTransform.frameSpine = frames.spine;
      baseTransform.comErr = (() => {
        const p = new THREE.Vector3();
        let n = 0;
        for (const side of ['L', 'R']) {
          const f = bones[`foot${side}`];
          if (!f || !contacts[side]) continue;
          p.add(f.localToWorld(contacts[side].heel.clone()))
            .add(f.localToWorld(contacts[side].toe.clone()));
          n += 2;
        }
        if (!n) return 0;
        return JOINT.centreOfMass(bones, null).sub(p.divideScalar(n)).dot(fwd);
      })();

      // equipment
      const eq = equipmentFor(name, pat);
      // RIG.none, not JOINT.none — rig3d.js has never exported `none`, so this
      // fallback was `undefined is not a function`: the one path meant to
      // survive an unknown lift was the one guaranteed to throw. (The build
      // had been saying so, as IMPORT_IS_UNDEFINED, for as long as it existed.)
      // Nothing reaches it today — every value equipmentFor can return has a
      // rig, and all 26 patterns declare one — which is exactly why it went
      // unnoticed, and exactly what makes it worth fixing: the next equipment
      // key added without a rig draws the lift bare instead of blanking the
      // figure. RIG.none is the no-equipment rig the bodyweight lifts already
      // use, so "unknown" and "nothing to hold" render the same way.
      if (!RIG[eq] && RIG_DEBUG) console.warn(`[rig] no equipment rig for "${eq}" — drawing it bare`);
      const spec = (RIG[eq] || RIG.none)();
      // Where the equipment says its surface is, in world terms — and declared
      // HERE, after `spec` exists. Reaching for it earlier is the same
      // temporal-dead-zone trap that has cost this file three sessions:
      // a bare ReferenceError, an empty panel, and a clean-looking console.
      const surface = (() => {
        const u = spec.obj?.userData?.pad;
        if (!u) return null;
        return { p: u.p.clone().add(spec.obj.position), n: u.n.clone() };
      })();
      const pad = PAD[stance] ? padContact(bones, stance, onFurniture, surface) : null;
      const hand = pat ? gripFor(pat, eq) : { grip: 0.18, forearmTwist: 0, wrist: 0 };
      const held = [];
      if (spec.obj) {
        scene.add(spec.obj);
        if (!spec.prop) held.push(spec.obj);
      }
      if (spec.extraProp) scene.add(spec.extraProp);
      let cableMesh = null;
      if (spec.cableFrom) {
        cableMesh = GYM.cable();
        scene.add(cableMesh);
      }
      if (spec.extra) { scene.add(spec.extra); held.push(spec.extra); }
      if (spec.perHand) {
        for (const side of spec.single ? ['L'] : ['L', 'R']) {
          const d = spec.perHand();
          d.userData.hand = side;
          scene.add(d);
          held.push(d);
        }
      }

      // Frame what is actually there, so a lying figure is not half off-screen.
      // The box is taken at the WORKING end of the rep, not the rest pose: a
      // squat's rest pose is a standing man and framing on that cropped his
      // head off at the bottom of the descent.
      {
        const box = new THREE.Box3();
        for (const ph of [0, 0.5, 1]) {
          root.position.copy(baseTransform.pos);
          root.quaternion.copy(baseTransform.quat);
          root.updateMatrixWorld(true);
          if (pat) {
            const po = Object.assign(poseAt(pat, ph), hand);
            JOINT.applyCorrectives(corrective, po);
            applyPose(bones, rest, frames, po, restAbduct);
            JOINT.secondary(bones, rest, frames, po, {}, ph);
            if (GROUNDED) {
              settle(root, bones, po, contacts, fwd, baseTransform);
              balance(root, bones, po, contacts, fwd, baseTransform, loadOf(spec, bones, eq, po));
            }
            else if (pad) rest_on(root, bones, pad);
            else if (spec.hangAt) hangFrom(root, bones, spec.hangAt, gripPoint);
            JOINT.levelGaze(bones, frames);
            for (const side of ['L', 'R']) JOINT.plumbUpperArm(bones, frames, side, JOINT.sidePose(po, side));
          }
          box.union(new THREE.Box3().setFromObject(root));
          // ...and what the hands are holding. Framed on the body alone, an
          // overhead press pushed its bar clean out of the top of the picture
          // at exactly the moment the lift is about.
          for (const side of ['L', 'R']) {
            const h = bones[`hand${side}`];
            if (h) box.expandByPoint(h.getWorldPosition(new THREE.Vector3()));
          }
          if (bones.chest && anchor[spec.hold]) {
            box.expandByPoint(bones.chest.localToWorld(anchor[spec.hold].clone()));
          }
        }
        // A plate is 450 mm across, so leave its radius ABOVE and BELOW the
        // hands — an overhead press must not have its bar clipped at the top.
        // Sideways, no: the bar is 2.2 m of steel and framing all of it shrinks
        // the lifter to nothing. A photograph of a squat lets the plates run
        // off the edges, and so does this.
        if (spec.obj && !spec.prop) box.expandByVector(new THREE.Vector3(0.06, 0.23, 0.06));
        let c = box.getCenter(new THREE.Vector3());
        const DIR = {
          'three-quarter': [1.15, 0.45, 1.75],
          front: [0.0, 0.30, 2.1],
          side: [2.1, 0.30, 0.0],
          back: [0.0, 0.30, -2.1],
        }[view] || [1.15, 0.45, 1.75];
        const eye = new THREE.Vector3(...DIR).normalize();
        // How far back the camera has to stand for the whole box to be inside
        // the frustum — worked out from the frustum, not from a factor on the
        // box's longest side. That factor was tuned on standing lifts, where a
        // held bar adds a quarter metre of slack in every direction; the lifts
        // that sit or lie down get no such expansion, and it cropped their
        // heads and feet off in every recording.
        let radius = fitDistance(box, c, eye, camera) * 1.06;
        // `focus` frames one joint instead of the whole body. A wrist that does
        // not work is invisible at full height and obvious at arm's length,
        // and the check has to be able to get close enough to see it.
        if (focus && bones[focus]) {
          c = bones[focus].getWorldPosition(new THREE.Vector3());
          radius = 0.26;
        }
        controls.target.copy(c);
        camera.position.copy(c).addScaledVector(eye, radius);
        camera.near = 0.05;
        camera.far = 60;
        camera.updateProjectionMatrix();
        controls.update();
        // the muscle, if one was asked for: where the lit regions actually
        // sit on THIS rig, read off their vertices rather than assumed
        const fc = muscleFocus?.length ? muscleCentre(root, muscleFocus) : null;
        // a receipt for the recorder and the probe: where the camera was asked
        // to go, so a blank frame can be read as a number rather than guessed at
        if (typeof window !== 'undefined') {
          window.__NOVA_FOCUS = { asked: muscleFocus || null, centre: fc ? [fc.x, fc.y, fc.z].map((v) => Math.round(v * 1000) / 1000) : null,
            body: [c.x, c.y, c.z].map((v) => Math.round(v * 1000) / 1000), radius: Math.round(radius * 1000) / 1000 };
        }
        if (fc) {
          const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
          const toTarget = fc.clone();
          // 0.82 m: close enough that the lit muscle is the subject, far enough
          // that it is a highlight ON A BODY. At 0.46 the chest filled the
          // frame and its region boundary read as jagged geometry rather than
          // a muscle (recorded 23 Sep).
          const toPos = fc.clone().addScaledVector(eye, 0.82);
          if (reduced) {
            controls.target.copy(toTarget); camera.position.copy(toPos); controls.update();
          } else {
            ease = { t0: null, ms: 1100, from: { target: controls.target.clone(), pos: camera.position.clone() }, to: { target: toTarget, pos: toPos } };
          }
        }
      }
      // The motion check needs to read the rig it is judging, not guess from
      // pixels. Costs one array entry; makes every future check measurable.
      if (typeof window !== 'undefined' && window.__NOVA_MOTION) {
        window.__NOVA_MOTION.push({ root, bones, pat, frozen, contacts, fwd, base: baseTransform });
      }
      const clock = new THREE.Clock();
      // A SET, NOT A REP ON REPEAT. Each rep through the set is slower than
      // the one before and gives back a little range, so the eighth looks like
      // an eighth. Frozen frames (the motion sheet, the recorder) stay on the
      // first rep, or every still would be a different lift.
      const tmp = new THREE.Vector3();
      let phase = 0;
      let repIndex = 0;
      let lastT = 0;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        if (frozen != null) { phase = frozen; repIndex = 0; }
        else if (pat) {
          const now = clock.getElapsedTime();
          const dt = Math.min(0.1, Math.max(0, now - lastT));
          lastT = now;
          // the concentric is what slows; a tired lifter still lowers the bar
          // at much the same speed, they just cannot drive it back as fast
          const tired = fatigueAt(repIndex, reps, rpe);
          phase += dt / (REP_SECONDS * (1 + 0.34 * tired));
          while (phase >= 1) { phase -= 1; repIndex = (repIndex + 1) % Math.max(1, reps); }
        }
        if (pat) {
          const f = frozen != null ? 0 : fatigueAt(repIndex, reps, rpe);
          const pose = Object.assign(tire(poseAt(pat, phase), pat, f, phase), hand);
          // how fast each joint is moving THROUGH THE REP, not through the
          // clock — so a frozen frame in the motion sheet shows the same
          // secondary motion the moving figure has
          const back = poseAt(pat, (phase + 0.98) % 1);
          const dPose = {};
          for (const k of Object.keys(pose)) {
            if (typeof pose[k] === 'number' && typeof back[k] === 'number') dPose[k] = pose[k] - back[k];
          }
          // from the same starting transform every frame, or the corrections
          // below compound and the figure walks out of shot
          root.position.copy(baseTransform.pos);
          root.quaternion.copy(baseTransform.quat);
          root.updateMatrixWorld(true);
          JOINT.applyCorrectives(corrective, pose);
          applyPose(bones, rest, frames, pose, restAbduct);
          JOINT.secondary(bones, rest, frames, pose, dPose, phase);
          if (GROUNDED) {
            settle(root, bones, pose, contacts, fwd, baseTransform);
            balance(root, bones, pose, contacts, fwd, baseTransform, loadOf(spec, bones, eq, pose));
          }
          else if (pad) rest_on(root, bones, pad);
          else if (spec.hangAt) hangFrom(root, bones, spec.hangAt, gripPoint);
          // last, because they answer to where the trunk ACTUALLY ended up
          JOINT.levelGaze(bones, frames);
          for (const side of ['L', 'R']) JOINT.plumbUpperArm(bones, frames, side, JOINT.sidePose(pose, side));
        }

        // put whatever is held where the hands are
        for (const obj of held) {
          const hand = obj.userData.hand;
          if (hand) {
            const p = gripPoint(hand);
            if (p) {
              obj.position.copy(p);
              // A HANDLE LIES ALONG THE KNUCKLES. That is the axis a fist
              // closes around, and it is measurable: index knuckle to little
              // knuckle. Left world-aligned the dumbbell stayed horizontal
              // through 140 degrees of curl while the fist turned around it;
              // taken from the hand bone's own frame it ran off into depth,
              // because that frame's axes are the rig's convenience, not the
              // palm's. A dumbbell is symmetric about its handle, so this one
              // direction is the whole orientation — there is no roll to get
              // wrong.
              const kIn = bones[`index1${hand}`];
              const kOut = bones[`little1${hand}`];
              if (kIn && kOut) {
                const axis = kOut.getWorldPosition(new THREE.Vector3())
                  .sub(kIn.getWorldPosition(new THREE.Vector3()));
                if (axis.lengthSq() > 1e-8) {
                  obj.quaternion.setFromUnitVectors(
                    new THREE.Vector3(1, 0, 0), axis.normalize());
                } else obj.quaternion.identity();
              } else obj.quaternion.identity();
            }
          } else {
            const a = gripPoint('L'); const b2 = gripPoint('R');
            if (a && b2) {
              obj.position.copy(a).add(b2).multiplyScalar(0.5);
              const ride = anchor[spec.hold];
              if (ride && bones.chest) {
                obj.position.copy(bones.chest.localToWorld(ride.clone()));
                // The bar is placed by where it SITS — on the traps, on the
                // front delts — so now the hands have to come to it. Posed by
                // angle alone they sat in front of his chest with the fingers
                // open and the bar floating behind his head.
                reachToBar(bones, frames, obj.position, spec.hold, fwd);
              }
              // A loaded bar rests on its plates: it cannot go below their
              // radius, and at the bottom of a deadlift it should be sitting
              // on the floor rather than sunk into it.
              // A LOADED BAR RESTS ON ITS PLATES. It cannot go below their
              // radius — and when it stops there, the hands are what move: a
              // deadlift starts from a bar that is already on the floor, so he
              // reaches down to it rather than it floating up to meet him.
              if (spec.floorRests && obj.position.y < 0.225) {
                obj.position.y = 0.225;
                reachToBar(bones, frames, obj.position, 'floor-bar', fwd);
                const a2 = gripPoint('L'); const b3 = gripPoint('R');
                if (a2 && b3) obj.position.copy(a2).add(b3).multiplyScalar(0.5);
              }
              // ...and it lies along the line between the two fists. Left
              // world-horizontal, one hand higher than the other left the bar
              // passing through neither of them.
              obj.quaternion.identity();
              if (!ride) {
                const axis = b2.clone().sub(a);
                if (axis.lengthSq() > 1e-6) {
                  obj.quaternion.setFromUnitVectors(new THREE.Vector3(-1, 0, 0), axis.normalize());
                }
              }
            }
          }
        }
        // a machine whose parts ride the body moves them now that the hands
        // are placed: an adductor's knee pads, a rear-delt machine's arms, a
        // face-pull rope spread between the fists (which says where its
        // cable ends)
        const cableEnd = spec.update ? spec.update({ bones, gripPoint, root }) : null;
        // the cable follows the hands, and the pulley turns with it
        if (cableMesh && spec.cableFrom) {
          const l = bones.handL; const r = bones.handR;
          if (l && r) {
            const to = cableEnd || l.getWorldPosition(new THREE.Vector3())
              .add(r.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
            GYM.aimCable(cableMesh, spec.cableFrom, to);
            if (spec.wheel) spec.wheel.rotation.x = -to.y * 6;
          }
        }
        if (ease) {
          const now = performance.now();
          if (ease.t0 == null) ease.t0 = now + 260;          // a beat of the whole body first
          const k = Math.min(1, Math.max(0, (now - ease.t0) / ease.ms));
          const e = 1 - Math.pow(1 - k, 3);                   // ease-out cubic — arrives, never overshoots
          controls.target.copy(ease.from.target).lerp(ease.to.target, e);
          camera.position.copy(ease.from.pos).lerp(ease.to.pos, e);
          if (k >= 1) {
            ease = null;
            if (typeof window !== 'undefined' && window.__NOVA_FOCUS) {
              window.__NOVA_FOCUS.arrived = { pos: camera.position.toArray().map((v) => Math.round(v * 1000) / 1000), target: controls.target.toArray().map((v) => Math.round(v * 1000) / 1000), triangles: renderer.info.render.triangles, near: camera.near, far: camera.far };
            }
          }
        }
        controls.update();
        renderer.render(scene, camera);
      };
      setState('ready');
      tick();
    }).catch((err) => {
      // This used to swallow the reason, so a plain ReferenceError in the
      // setup showed up as an empty panel with a clean console.
      console.error('[Body3D] could not build the figure', err);
      setState('error');
    });

    // The sheet animates in, so clientWidth at mount was 46px and the canvas
    // rendered as a 92px stamp. Watch the element instead of trusting one read.
    const fit = () => {
      const w = Math.max(160, el.clientWidth || el.parentElement?.clientWidth || width);
      renderer.setSize(w, height);
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (ro) ro.observe(el);
    const onResize = fit;
    window.addEventListener('resize', onResize);
    setTimeout(fit, 60);
    setTimeout(fit, 400);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      if (ro) ro.disconnect();
      controls.dispose();
      pmrem.dispose();
      envRT.dispose();
      renderer.dispose();
      // dispose() frees three.js's own objects but NOT the WebGL context, and a
      // browser keeps only about sixteen. Every opened-and-closed exercise
      // sheet leaked one, so after a dozen the figure simply stopped drawing —
      // a white panel, no error. The motion sheet hit it first because React's
      // StrictMode mounts each card twice.
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [muscles, pat, name, height, frozen, view, focus, glass, layer, reps, rpe, palette?.primary, palette?.secondary, focusKey]);

  const p = pat ? PATTERNS[pat] : null;
  return (
    <div>
      <div ref={mount} style={{ width: '100%', height: `${height}px`, borderRadius: '12px', overflow: 'hidden' }} />
      {!chrome ? null : (
      <div style={css('margin-top:6px;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap')}>
        <span style={css('font:var(--nv-micro-s);letter-spacing:var(--nv-micro-track);color:color-mix(in srgb, var(--nv-ink) 38%, transparent)')}>
          {state === 'error' ? 'THE MODEL COULD NOT LOAD' : 'DRAG TO TURN'}
        </span>
        {p && <span style={css('font-size:11.5px;color:color-mix(in srgb, var(--nv-ink) 55%, transparent)')}>{p.label}</span>}
      </div>
      )}
      {chrome && p?.cue && (
        <div style={css('margin-top:4px;font-size:11.5px;line-height:1.5;color:color-mix(in srgb, var(--nv-ink) 45%, transparent)')}>{p.cue}</div>
      )}
    </div>
  );
}
