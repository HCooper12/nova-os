#!/usr/bin/env node
// THE WATCH'S PICTURES: every lift in src/watchFigures.js as a looping figure, in two layers.
//   base  the body and the kit, graded to a cool dark blue that sits on black
//   glow  only the working muscles, white on nothing: the watch gives it the muscle's hue
// Two layers because the watch raises the glow with every set logged.
// The muscles are drawn in pure green first (the weight plates are blue) and told apart
// by colour, so the edges are the model's own blend and never a cut-out.
//
//   npx vite --port 5199            (from this folder's repo, so it is this code)
//   PLAYWRIGHT=/path/to/playwright-core node tools/wrist/render.mjs [only,these] [--out dir]
//
// Each picture is a grid of frames, five across. figures.json says how many, and the order that
// plays them as one 3.4 s rep at 30 a second. Needs macOS (sips).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIGURES, figureId } from '../../src/watchFigures.js';
import { MUSCLE_HEX } from '../../src/muscleHue.js';

const { webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = arg('--out') || path.join(HERE, '../../watch/NovaWatch/Figures');
const only = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2].split(',') : null;
const R = 900, SIDE = 280, GLOW = 140, COLS = 5;
mkdirSync(OUT, { recursive: true });

// the same missing muscles on the still body (src/watchFigures.js says why)
const STILL = { front: { 'Side Delts': [[352, 216, 21, 40], [548, 216, 21, 40]], 'Front Delts': [[380, 208, 25, 36], [520, 208, 25, 36]], Adductors: [[431, 560, 17, 62], [469, 560, 17, 62]] } };

const jobs = [
  ...Object.entries(FIGURES).flatMap(([pattern, f]) => f.for.map((muscle) => ({ id: figureId(pattern, muscle), pattern, view: f.view, muscle, patch: f.patch, lit: /^row/.test(pattern) ? 'Lats,Upper Back' : muscle }))), // from the side an upper back alone cannot be seen
  // the still body, both sides, and each muscle's own light on it
  ...['front', 'back'].flatMap((view) => Object.keys(MUSCLE_HEX).filter((m) => !['Full Body', 'Mobility', 'Grip', 'Abductors'].includes(m)).map((muscle) => ({ id: `body-${view}_${muscle.toLowerCase().replace(/[^a-z]+/g, '-')}`, view, muscle, still: true, patch: STILL[view]?.[muscle] && [STILL[view][muscle], STILL[view][muscle]] }))),
].filter((j) => !only || only.some((o) => j.id.startsWith(o)));

const grade = async ({ shots, crop, side, glow, cols, patch, lift, gain }) => {
  const ramp = [[0, [6, 9, 20]], [0.35, [20, 28, 58]], [0.6, [44, 58, 108]], [0.82, [104, 124, 186]], [1, [206, 218, 255]]];
  const tone = (v) => { for (let i = 1; i < ramp.length; i++) if (v <= ramp[i][0]) { const [a, x] = ramp[i - 1], [c, y] = ramp[i], t = (v - a) / (c - a); return x.map((k, m) => k + (y[m] - k) * t); } return ramp.at(-1)[1]; };
  const own = (w, h = w) => { const k = document.createElement('canvas'); k.width = w; k.height = h; return k; };
  const rows = Math.ceil(shots.length / cols), S = own(side * cols, side * rows), G = own(glow * cols, glow * rows);
  let lit = 0;
  for (let f = 0; f < shots.length; f++) {
    // a placed light, soft at its edge, that follows the shoulder through the rep
    const spots = patch?.[0].map((a, i) => a.map((v, k) => (v + (patch[1][i][k] - v) * lift[f] - (k < 2 ? crop[k] : 0)) * side / crop[2]));
    const spot = (i) => { const px = (i / 4) % side, py = Math.floor(i / 4 / side); return Math.max(0, ...spots.map(([cx, cy, rx, ry]) => Math.min(1, 1.9 * (1 - Math.hypot((px - cx) / rx, (py - cy) / ry))))); };
    const im = new Image(); im.src = `data:image/png;base64,${shots[f]}`; await im.decode();
    const x = own(side).getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, crop[0], crop[1], crop[2], crop[2], 0, 0, side, side);
    const d = x.getImageData(0, 0, side, side), g2 = x.createImageData(side, side);
    for (let i = 0; i < d.data.length; i += 4) {
      const r = d.data[i], gg = d.data[i + 1], bb = d.data[i + 2], a = d.data[i + 3], hi = Math.max(r, gg, bb, 1);
      if (r + gg + bb < 12 && a < 200) { d.data[i + 3] = 0; continue; } // the floor's shadow
      const own2 = Math.min(1, Math.max(0, (gg - Math.max(r, bb)) / hi * 2.5 - 0.05));
      const m = spots ? (r > bb + 14 ? spot(i) : 0) : own2;
      const lum = own2 > 0.1 ? hi / 255 : (0.3 * r + 0.59 * gg + 0.11 * bb) / 255;
      // a marked muscle is pure colour, so brighter than skin: bring it back down
      const t = tone(Math.min(1, Math.pow(lum * (1 - 0.34 * Math.min(1, own2 * 1.6)), 1.25) * 1.02 * gain));
      for (let k = 0; k < 3; k++) { d.data[i + k] = t[k]; g2.data[i + k] = 255 * Math.min(1, 0.42 + 0.75 * lum); }
      g2.data[i + 3] = a * m; if (m > 0.5) lit++;
    }
    // a canvas each: WebKit draws late, so one reused for both loses the first
    const cb = own(side), cg = own(side), soft = own(Math.round(side / 14)), at = [f % cols, Math.floor(f / cols)];
    cb.getContext('2d').putImageData(d, 0, 0); S.getContext('2d').drawImage(cb, at[0] * side, at[1] * side);
    cg.getContext('2d').putImageData(g2, 0, 0);
    const z = soft.getContext('2d'); z.imageSmoothingQuality = 'high'; z.drawImage(cg, 0, 0, soft.width, soft.width);
    const y = G.getContext('2d'); y.imageSmoothingQuality = 'high';
    y.globalAlpha = 0.9; y.drawImage(soft, at[0] * glow, at[1] * glow, glow, glow); y.globalAlpha = 1; y.drawImage(cg, at[0] * glow, at[1] * glow, glow, glow);
  }
  return [S.toDataURL('image/png'), G.toDataURL('image/png'), lit / shots.length / side / side];
};

// The camera's square: everything lit and all of the body's upper reach, never the whole machine.
const reach = async (shots) => {
  let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0;
  for (const s of shots) {
    const im = new Image(); im.src = `data:image/png;base64,${s}`; await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = 225; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 225, 225);
    const d = x.getImageData(0, 0, 225, 225).data;
    for (let i = 0; i < d.length; i += 4) {
      const [r, g, b, a] = [d[i], d[i + 1], d[i + 2], d[i + 3]];
      if (a < 200 || !((r > g && g > b && r - b > 30) || g - Math.max(r, b) > 40)) continue; // skin, or a lit muscle
      const px = (i / 4) % 225, py = Math.floor(i / 4 / 225); x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
  }
  return [x0, y0, x1, y1].map((v) => v * 4);
};

const b = await webkit.launch();
const book = existsSync(`${OUT}/figures.json`) ? JSON.parse(readFileSync(`${OUT}/figures.json`, 'utf8')) : {};
// HEIC, because watchOS cannot open a WebP
const heic = (id, png, q) => execFileSync('sips', ['-s', 'format', 'heic', '-s', 'formatOptions', String(q), png, '--out', `${OUT}/${id}.heic`], { stdio: 'ignore' });
const save = (id, url, q) => { const png = `${OUT}/${id}.png`; writeFileSync(png, Buffer.from(url.split(',')[1], 'base64')); heic(id, png, q); return png; };
await Promise.all([0, 1, 2].map(async (lane) => {
  const p = await b.newPage({ viewport: { width: R, height: R }, deviceScaleFactor: 1, reducedMotion: 'reduce' }), g = await b.newPage();
  for (const j of jobs.filter((_, i) => i % 3 === lane)) {
    await p.goto(`http://localhost:${process.env.PORT || 5199}/nova-os/tools/wrist/figure.html?${new URLSearchParams({ size: R, p1: '#00ff00', p2: '#00ff00', pattern: j.pattern || '', view: j.view, primary: j.lit || j.muscle, at: 0 })}`);
    await p.waitForSelector('canvas'); await p.waitForTimeout(1800);
    const { phases, order, lift } = j.still ? { phases: [0], order: [0], lift: [0] } : await p.evaluate((x) => window.timeline(x), j.pattern);
    const shots = [];
    for (const at of phases) { await p.evaluate((v) => window.setPhase(v), at); await p.waitForTimeout(70); shots.push((await p.screenshot({ omitBackground: true })).toString('base64')); }
    let crop = j.still ? [0, 10, 880] : null;
    if (!crop) {
      const [x0, y0, x1, y1] = await g.evaluate(reach, shots), tall = y1 - y0, side = Math.round(Math.max(x1 - x0 + 40, Math.min(tall + 40, 580)));
      const legs = /calf|squat|lunge|deadlift|hinge|adduction/.test(j.pattern);
      const s = legs ? Math.max(side, tall + 40) : side;
      crop = [Math.round((x0 + x1) / 2 - s / 2), Math.max(0, y0 - 24), s];
      // the watch sets its numbers over the lower half: a calf raise is drawn from the knees down
      if (j.pattern === 'calf-raise') { const c = Math.round(tall * 0.52); crop = [Math.round((x0 + x1) / 2 - c / 2), Math.round(y0 + tall * 0.52), c]; }
    }
    const [base, glow, lit] = await g.evaluate(grade, { shots, crop, side: j.still ? 520 : SIDE, glow: j.still ? 260 : GLOW, cols: j.still ? 1 : COLS, patch: j.patch, lift, gain: j.view === 'back' && !j.still ? 1.25 : 1 });
    const made = [];
    if (j.still) {
      if (lit > 0.001) { made.push(save(j.id, glow, 70)); book[j.id] = { lit: Math.round(lit * 1e5) }; }
      if (j.muscle === 'Chest') made.push(save(`body-${j.view}`, base, 75));
    } else {
      book[j.id] = { frames: phases.length, order };
      // a small still for the lists, so a list never opens a whole sheet
      const f = order[Math.floor(order.length * 0.42)];
      for (const [layer, url, s] of [['base', base, SIDE], ['glow', glow, GLOW]]) {
        const png = save(`${j.id}-${layer}`, url, 65), t = `${OUT}/t-${j.id}-${layer}.png`;
        execFileSync('sips', ['-c', s, s, '--cropOffset', Math.floor(f / COLS) * s, (f % COLS) * s, png, '--out', t].map(String), { stdio: 'ignore' });
        execFileSync('sips', ['-z', '112', '112', t], { stdio: 'ignore' });
        heic(`${j.id}-still-${layer}`, t, 75);
        made.push(png, t);
      }
    }
    made.forEach((f) => unlinkSync(f));
    console.log(j.id, phases.length, crop.join(','), `lit ${(lit * 100).toFixed(1)}%`);
  }
}));
await b.close();
writeFileSync(`${OUT}/figures.json`, JSON.stringify(Object.fromEntries(Object.entries(book).sort())));
