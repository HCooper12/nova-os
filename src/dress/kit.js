// THE DRESS KIT'S DRAWINGS (pure). Every part of mockup 151 version 2, ported
// from the mockup's own builders so the build draws the approved shapes point
// for point. Each builder returns SVG/HTML markup made only from constants in
// this file (never from text a person or a model wrote), so the components
// can set it as inner HTML safely.
//
// Inline SVG and CSS only. Nothing here animates by itself: dress.css moves
// transform and opacity on the class names these builders emit.

// ---------------------------------------------------------------- palettes
// The house accents for the day (d1/d2 card glows, d3 the accent, d4 cream),
// the bulb colours, and the headline leaf. Data colours (rings, bars) are not
// here and never change.
export const PALETTES = {
  christmas: {
    d1: '#e23b4e', d2: '#1f9d5a', d3: '#f5c451', d4: '#fff4dc', bulbs: ['#ff4057', '#ffc53d', '#2fe07f', '#fff1cf'],
    trimglow: 'inset 0 0 26px -10px rgba(226,59,78,.7), -16px -12px 44px -18px rgba(226,59,78,.75), 16px 14px 44px -18px rgba(31,157,90,.8)',
  },
  birthday: {
    d1: '#ff6f91', d2: '#ffb347', d3: '#ffc97a', d4: '#fff1d6', bulbs: ['#ffd08a', '#ffb347', '#ffe6b8', '#ffc97a'],
    trimglow: 'inset 0 0 26px -10px rgba(255,111,145,.6), -16px -12px 44px -18px rgba(255,111,145,.75), 16px 14px 44px -18px rgba(255,179,71,.75)',
  },
  'new-year': {
    d1: '#9fb4ff', d2: '#f3d9a4', d3: '#e9dcb8', d4: '#f4f6ff', bulbs: ['#fff6e0', '#fff1cf', '#ffffff', '#ffe9c4'],
    trimglow: 'inset 0 0 26px -10px rgba(159,180,255,.45), -16px -12px 44px -18px rgba(159,180,255,.6), 16px 14px 44px -18px rgba(243,217,164,.6)',
  },
};

// The headline treatments: the greeting's leaf and glow, the line under it.
export const HEADLINES = {
  'gold-leaf': { gfoil: 'linear-gradient(180deg, #fff6d8 8%, #f5c451 46%, #c98a1b 72%, #ffe7a0 100%)', gglow: 'rgba(245,196,81,.45)', sfoil: 'linear-gradient(90deg, #ff6b7b, #ffc53d 55%, #fff1cf)' },
  'rose-gold': { gfoil: 'linear-gradient(180deg, #fff1d6 5%, #ffc97a 45%, #ff8a6b 75%, #ff6f91 100%)', gglow: 'rgba(255,179,71,.45)', sfoil: 'linear-gradient(90deg, #ff8fab, #ffc97a 60%, #fff1d6)' },
  'silver-leaf': { gfoil: 'linear-gradient(180deg, #ffffff 10%, #dfe6f5 45%, #9aa6c4 70%, #f3d9a4 100%)', gglow: 'rgba(223,230,245,.35)', sfoil: 'linear-gradient(90deg, #dfe6f5, #f3d9a4 60%, #ffffff)' },
};

// The card rims, by trim.
export const RIMS = {
  'gold-tinsel': 'repeating-conic-gradient(from 8deg, #f5c451 0 6deg, #fff4dc 6deg 7.5deg, #d99a2b 7.5deg 12deg, #ff4a5e 12deg 13.2deg)',
  'rose-ribbon': 'linear-gradient(135deg, #ff6f91, #ffc97a 40%, #fff1d6 55%, #ff6f91)',
  'silver-stars': 'repeating-conic-gradient(from 0deg, #ffffff 0 4deg, #9aa6c4 4deg 9deg, #dfe6f5 9deg 13deg)',
};

const FLAGS = ['#ff6f91', '#ffb347', '#fff1d6', '#b06ad8', '#4fd1c5'];

// The CSS custom properties a look sets on the document root while it is up.
export function paletteVars(L) {
  const P = PALETTES[L.palette], H = HEADLINES[L.headline];
  return {
    '--nv-dress-d1': P.d1, '--nv-dress-d2': P.d2, '--nv-dress-d3': P.d3, '--nv-dress-d4': P.d4,
    '--nv-dress-gfoil': H.gfoil, '--nv-dress-gglow': H.gglow, '--nv-dress-sfoil': H.sfoil,
    '--nv-dress-rim': RIMS[L.trim], '--nv-dress-trimglow': P.trimglow,
  };
}

// ---------------------------------------------------------------- helpers
const rng = (seed) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };
export function starD(pts, R, r) {
  let d = '';
  for (let k = 0; k < pts * 2; k++) { const a = -Math.PI / 2 + k * Math.PI / pts, rr = k % 2 ? r : R; d += (k ? 'L' : 'M') + (Math.cos(a) * rr).toFixed(2) + ' ' + (Math.sin(a) * rr).toFixed(2); }
  return d + 'Z';
}
const twGroups = (groups, cls, style = '') => groups.filter((g) => g.length).map((g, i) => `<div class="nvd-tw ${cls}${i}"${style}>${g.join('')}</div>`).join('');

// Gradients the parts reference, mounted once by <Dress>.
export const DEFS = `<linearGradient id="nvd-gold-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#f5c451"/><stop offset="1" stop-color="#b87a14"/></linearGradient>
<radialGradient id="nvd-bauble-r" cx=".36" cy=".34" r=".75"><stop offset="0" stop-color="#ff9aa6"/><stop offset=".35" stop-color="#e23b4e"/><stop offset="1" stop-color="#6e0f1c"/></radialGradient>
<radialGradient id="nvd-ball-s" cx=".38" cy=".34" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".4" stop-color="#c9d2e6"/><stop offset="1" stop-color="#4a5470"/></radialGradient>
<radialGradient id="nvd-sg"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;

// ---------------------------------------------------------------- the string across the top
// One shared path hugging the notch: quadratic [x0,y0, cx,cy, x1,y1, items, scale, t from, t to]
const SEGS = [
  [34, 3, 72, 12, 110, 3, 4, .62, 0, 1],
  [119, 36, 150, 80, 195, 56, 6, 1, .2, .96],
  [195, 56, 240, 80, 271, 36, 6, 1, .04, .8],
  [280, 3, 318, 12, 356, 3, 4, .62, 0, 1],
];
const WIRE_D = `M${SEGS[0][0]} ${SEGS[0][1]} Q${SEGS[0][2]} ${SEGS[0][3]} ${SEGS[0][4]} ${SEGS[0][5]} C 116 4, 112 30, ${SEGS[1][0]} ${SEGS[1][1]} Q${SEGS[1][2]} ${SEGS[1][3]} ${SEGS[1][4]} ${SEGS[1][5]} Q${SEGS[2][2]} ${SEGS[2][3]} ${SEGS[2][4]} ${SEGS[2][5]} C 278 30, 274 4, ${SEGS[3][0]} ${SEGS[3][1]} Q${SEGS[3][2]} ${SEGS[3][3]} ${SEGS[3][4]} ${SEGS[3][5]}`;
const q = (s, t) => { const [x0, y0, cx, cy, x1, y1] = s, u = 1 - t; return { x: u * u * x0 + 2 * u * t * cx + t * t * x1, y: u * u * y0 + 2 * u * t * cy + t * t * y1, a: Math.atan2(2 * u * (cy - y0) + 2 * t * (y1 - cy), 2 * u * (cx - x0) + 2 * t * (x1 - cx)) }; };
export function stringPoints(mult = 1) {
  const out = [];
  for (const s of SEGS) { const n = Math.round(s[6] * mult); const a = s[8], b = s[9]; for (let k = 1; k <= n; k++) { const p = q(s, a + (b - a) * k / (n + 1)); out.push({ ...p, k: s[7] }); } }
  return out;
}

const C9 = (c, on) => on
  ? `<svg viewBox="-7 -1 14 20"><rect x="-2.4" y="0" width="4.8" height="4.6" rx="1.1" fill="#173a26"/><path d="M0 3.6C4.6 5.4 5.4 11 0 17.5C-5.4 11 -4.6 5.4 0 3.6Z" fill="${c}"/><path d="M0 3.6C4.6 5.4 5.4 11 0 17.5" fill="rgba(0,0,0,.18)"/><ellipse cx="-1.6" cy="8.6" rx="1" ry="2.8" fill="rgba(255,255,255,.7)"/></svg>`
  : `<svg viewBox="-7 -1 14 20"><rect x="-2.4" y="0" width="4.8" height="4.6" rx="1.1" fill="#173a26"/><path d="M0 3.6C4.6 5.4 5.4 11 0 17.5C-5.4 11 -4.6 5.4 0 3.6Z" fill="#2a2e3c" stroke="rgba(255,255,255,.18)" stroke-width=".6"/></svg>`;
const FAIRY = (c, on) => on ? `<svg viewBox="-7 -1 14 20"><circle cx="0" cy="4" r="2.6" fill="${c}"/><circle cx="-.8" cy="3.2" r=".9" fill="#fff"/></svg>` : `<svg viewBox="-7 -1 14 20"><circle cx="0" cy="4" r="2.6" fill="#2a2e3c"/></svg>`;

export function lightsMarkup(L) {
  const P = PALETTES[L.palette], groups = [[], [], [], []]; let items = '';
  if (L.lights === 'bunting') {
    const pts = stringPoints(1.2); const n = pts.length;
    pts.forEach((p, i) => { const r = (p.a * 180 / Math.PI) * .5, c = FLAGS[i % FLAGS.length]; items += `<i class="nvd-flag" style="left:${p.x.toFixed(1)}px;top:${(p.y - 1).toFixed(1)}px;--r:${r.toFixed(1)}deg;--k:${p.k};--i:${i};--n:${n}"><svg viewBox="-9 -1 18 22"><path d="M-8 0H8L0 19Z" fill="${c}"/><path d="M0 0H8L0 19Z" fill="rgba(0,0,0,.14)"/></svg></i>`; });
    const fp = stringPoints(.6); fp.forEach((p, i) => groups[i % 4].push(`<i class="nvd-gl" style="left:${p.x.toFixed(1)}px;top:${(p.y + 2).toFixed(1)}px;--c:${P.bulbs[i % 4]};--k:${(p.k * .45).toFixed(2)};--i:${i * 2};--n:${n}"></i>`));
  } else {
    const fairy = L.lights === 'fairy-lights', pts = stringPoints(fairy ? 2 : 1), n = pts.length;
    pts.forEach((p, i) => {
      const r = (p.a * 180 / Math.PI) * .35, c = P.bulbs[i % 4], k = fairy ? p.k * 1.1 : p.k, rad = r * Math.PI / 180, dy = (fairy ? 4 : 10) * k;
      items += `<i class="nvd-bulb" style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;--r:${r.toFixed(1)}deg;--k:${k};--i:${i};--n:${n}"><span class="nvd-off">${(fairy ? FAIRY : C9)(c, false)}</span><span class="nvd-on">${(fairy ? FAIRY : C9)(c, true)}</span></i>`;
      groups[i % 4].push(`<i class="nvd-gl" style="left:${(p.x - Math.sin(rad) * dy).toFixed(1)}px;top:${(p.y + Math.cos(rad) * dy).toFixed(1)}px;--c:${c};--k:${(fairy ? .5 : k * 1.05).toFixed(2)};--i:${i};--n:${n}"></i>`);
    });
  }
  const wire = L.lights === 'fairy-lights' ? '#c9b98f' : L.lights === 'bunting' ? '#e8d6b0' : '#123222';
  return `${twGroups(groups, 'g')}<svg class="nvd-wire" viewBox="0 0 390 140"><path d="${WIRE_D}" fill="none" stroke="${wire}" stroke-width="${L.lights === 'coloured-bulbs' ? 1.6 : 1}" stroke-linecap="round" opacity=".95"/></svg>${items}${peakMarkup(L)}`;
}

function peakMarkup(L) {
  if (L.lights === 'coloured-bulbs') return `<span class="nvd-orn nvd-furn nvd-bauble" style="left:183px;top:58px"><svg width="24" height="58" viewBox="0 0 24 58"><path d="M12 0V31" stroke="#d9b56f" stroke-width="1"/><rect x="8.6" y="30" width="6.8" height="5" rx="1.2" fill="url(#nvd-gold-g)"/><circle cx="12" cy="45.5" r="11.5" fill="url(#nvd-bauble-r)"/><path d="M1.5 43.5C7 47 17 47 22.5 43.5" fill="none" stroke="#f5c451" stroke-width="1.6" opacity=".9"/><path d="M2.4 49C8 52 16 52 21.6 49" fill="none" stroke="#fff4dc" stroke-width=".8" opacity=".5"/><ellipse cx="7.6" cy="40.6" rx="2.4" ry="3.6" fill="rgba(255,255,255,.55)" transform="rotate(-25 7.6 40.6)"/></svg></span>`
    + `<span class="nvd-orn nvd-furn nvd-peak" style="left:183px;top:43px"><svg width="24" height="24" viewBox="-12 -12 24 24"><path d="${starD(5, 11.5, 4.8)}" fill="url(#nvd-gold-g)" stroke="#fff3c4" stroke-width=".7"/></svg></span>`;
  if (L.lights === 'bunting') return `<span class="nvd-orn nvd-furn nvd-bauble" style="left:181px;top:52px"><svg width="28" height="60" viewBox="0 0 28 60"><path d="M10 34L5 58L11 53L14 59ZM18 34L23 58L17 53L14 59Z" fill="#ff6f91"/><circle cx="14" cy="22" r="13" fill="#ffb347"/>${Array.from({ length: 14 }, (_, i) => { const a = i / 14 * Math.PI * 2; return `<path d="M14 22L${(14 + Math.cos(a) * 13).toFixed(1)} ${(22 + Math.sin(a) * 13).toFixed(1)}" stroke="#ff8a3d" stroke-width="1"/>`; }).join('')}<circle cx="14" cy="22" r="7.5" fill="#fff1d6"/><path d="M10.5 22.5l2.4 2.4 4.6-5" stroke="#ff6f91" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
  return `<span class="nvd-orn nvd-furn nvd-bauble" style="left:181px;top:56px"><svg width="28" height="60" viewBox="0 0 28 60"><path d="M14 0V30" stroke="#c9b98f" stroke-width="1"/><circle cx="14" cy="44" r="13" fill="url(#nvd-ball-s)"/><g fill="none" stroke="rgba(40,48,70,.5)" stroke-width=".6"><ellipse cx="14" cy="44" rx="13" ry="4.5"/><ellipse cx="14" cy="44" rx="13" ry="9"/><ellipse cx="14" cy="44" rx="4.5" ry="13"/><ellipse cx="14" cy="44" rx="9" ry="13"/><path d="M1 44H27M14 31V57"/></g><path d="${starD(4, 6, 1.2)}" transform="translate(8 38)" fill="#fff"/></svg></span>`
    + `<span class="nvd-orn nvd-furn nvd-peak" style="left:185px;top:46px"><svg width="20" height="20" viewBox="-10 -10 20 20"><path d="${starD(4, 9, 2)}" fill="#fff6e0"/></svg></span>`;
}

// ---------------------------------------------------------------- the garland on the tab bar
// Drawn to a 274 wide bar and stretched to the real one (preserveAspectRatio none).
export function garlandMarkup(L, W = 274) {
  const P = PALETTES[L.palette], g = [[], [], [], []];
  let body = '';
  if (L.garland === 'pine') {
    const rnd = rng(41); let needles = '';
    for (let x = 4; x < W - 2; x += 2.2) { const y = 10 + Math.sin(x / W * Math.PI * 4) * 2.4; for (let j = 0; j < 3; j++) { const a = (rnd() - .5) * 2.4, l = 4 + rnd() * 3.5; needles += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.sin(a) * l).toFixed(1)} ${(-Math.cos(a) * l * (j === 1 ? -1 : 1)).toFixed(1)}" stroke="${rnd() < .5 ? '#1f7a45' : '#2c9a58'}" stroke-width="1.5"/>`; } }
    body = `<path d="M2 10 ${Array.from({ length: 30 }, (_, i) => { const x = 2 + i * (W - 4) / 29; return `L${x.toFixed(1)} ${(10 + Math.sin(x / W * Math.PI * 4) * 2.4).toFixed(1)}`; }).join(' ')}" stroke="#0f4a2b" stroke-width="5"/>${needles}`;
    for (let i = 0; i < 12; i++) { const x = 12 + i * (W - 24) / 11, y = 10 + Math.sin(x / W * Math.PI * 4) * 2.4; body += `<circle cx="${x.toFixed(1)}" cy="${(y - 1).toFixed(1)}" r="2.3" fill="${P.bulbs[i % 4]}"/>`; g[i % 4].push(`<i class="nvd-gl" style="left:${(x / W * 100).toFixed(2)}%;top:${(y - 1).toFixed(1)}px;--c:${P.bulbs[i % 4]};--k:.5"></i>`); }
    [W * .25, W * .75].forEach((x) => { body += `<circle cx="${x.toFixed(1)}" cy="12" r="3" fill="#e23b4e"/><circle cx="${(x + 4).toFixed(1)}" cy="13" r="2.6" fill="#c42639"/>`; });
  } else if (L.garland === 'silver-tinsel') {
    const rnd = rng(77); let s = '';
    for (let x = 3; x < W - 2; x += 1.6) { const y = 10 + Math.sin(x / W * Math.PI * 3) * 2.2; for (let j = 0; j < 2; j++) { const a = (rnd() - .5) * 3, l = 3 + rnd() * 4.5; s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(Math.sin(a) * l).toFixed(1)} ${(Math.cos(a) * l * (j ? 1 : -1)).toFixed(1)}" stroke="${['#ffffff', '#cfd6e8', '#9aa6c4', '#f3d9a4'][Math.floor(rnd() * 4)]}" stroke-width=".9"/>`; } }
    body = s;
    for (let i = 0; i < 8; i++) { const x = 18 + i * (W - 36) / 7, y = 10 + Math.sin(x / W * Math.PI * 3) * 2.2; g[i % 4].push(`<i class="nvd-gl" style="left:${(x / W * 100).toFixed(2)}%;top:${y.toFixed(1)}px;--c:#ffffff;--k:.42"></i>`); }
  } else {
    body = `<path d="M2 8 Q${W / 4} 16 ${W / 2} 8 T${W - 2} 8" fill="none" stroke="#e8d6b0" stroke-width="1"/>`;
    for (let i = 0; i < 16; i++) { const t = i / 15, x = 2 + t * (W - 4), y = 8 + Math.abs(Math.sin(t * Math.PI * 2)) * 6.5; body += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2" fill="${P.bulbs[i % 4]}"/>`; g[i % 4].push(`<i class="nvd-gl" style="left:${(x / W * 100).toFixed(2)}%;top:${y.toFixed(1)}px;--c:${P.bulbs[i % 4]};--k:.5"></i>`); }
  }
  return `<svg viewBox="0 0 ${W} 20" preserveAspectRatio="none" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>${twGroups(g, 'g', ' style="inset:0"')}`;
}

// ---------------------------------------------------------------- toppers for Nova's button
// An 86 box round a 58 core.
export function topperMarkup(L) {
  const c = 43; let s = '';
  const pct = (v) => `${(v / 86 * 100).toFixed(2)}%`;
  if (L.topper === 'wreath') {
    const rnd = rng(5);
    for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2 + rnd() * .1, r = 35 + (i % 2) * 2.5, x = c + Math.cos(a) * r, y = c + Math.sin(a) * r, rot = a * 180 / Math.PI + 90 + (i % 2 ? 35 : -35); s += `<path d="M0 -6.5C3 -4 3.6 -1 2.2 1.5C4 3 3 5.5 0 7C-3 5.5 -4 3 -2.2 1.5C-3.6 -1 -3 -4 0 -6.5Z" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(0)})" fill="${i % 3 ? '#1f8a4c' : '#2fb066'}" stroke="#0d4a29" stroke-width=".5"/>`; }
    for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + .3, x = c + Math.cos(a) * 36, y = c + Math.sin(a) * 36; s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4" fill="#e23b4e"/><circle cx="${(x - .7).toFixed(1)}" cy="${(y - .7).toFixed(1)}" r=".7" fill="#ffb0b8"/>`; }
    s += `<g transform="translate(${c} 81)"><path d="M0 0C-9 -8 -14 -1 -11 3C-8 6 -3 3 0 0C3 3 8 6 11 3C14 -1 9 -8 0 0Z" fill="#e23b4e"/><path d="M-2 0L-7 11M2 0L7 11" stroke="#c42639" stroke-width="3" stroke-linecap="round"/><circle r="2.6" fill="#b1202f"/></g>`;
    s += `<path d="${starD(5, 9, 3.8)}" transform="translate(${c} 6)" fill="url(#nvd-gold-g)" stroke="#fff3c4" stroke-width=".6"/>`;
    return `<svg viewBox="0 0 86 86">${s}</svg><div class="nvd-tw g1" style="inset:0"><i class="nvd-gl" style="left:${pct(43)};top:${pct(6)};--c:#f5c451;--k:.9"></i></div>`;
  }
  if (L.topper === 'candles') {
    const flames = [[], []];
    [-58, -29, 0, 29, 58].forEach((d, i) => {
      const a = (d - 90) * Math.PI / 180, x = c + Math.cos(a) * 31, y = c + Math.sin(a) * 31;
      s += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${d})"><rect x="-2.6" y="-12" width="5.2" height="13" rx="1.4" fill="${FLAGS[i]}"/><path d="M-2.6 -9l5.2 -2.4M-2.6 -5l5.2 -2.4M-2.6 -1l5.2 -2.4" stroke="rgba(255,255,255,.5)" stroke-width=".8"/><path d="M0 -12v-2" stroke="#3a2a20" stroke-width=".8"/><path d="M0 -21C2.6 -17.5 2.4 -14.6 0 -13.6C-2.4 -14.6 -2.6 -17.5 0 -21Z" fill="#ffd36b"/><path d="M0 -18.6C1.2 -16.8 1 -15.2 0 -14.6C-1 -15.2 -1.2 -16.8 0 -18.6Z" fill="#fff6dc"/></g>`;
      const fx = c + Math.cos(a) * 31 + Math.sin(d * Math.PI / 180) * 17, fy = c + Math.sin(a) * 31 - Math.cos(d * Math.PI / 180) * 17;
      flames[i % 2].push(`<i class="nvd-gl" style="left:${pct(fx)};top:${pct(fy)};--c:#ffc04d;--k:.75"></i>`);
    });
    return `<svg viewBox="0 0 86 86">${s}</svg>${twGroups(flames, 'g', ' style="inset:0"')}`;
  }
  const rays = [[], [], []]; let base = '';
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, r1 = 33, r2 = i % 2 ? 39 : 43, col = i % 3 === 0 ? '#f3d9a4' : '#ffffff'; base += `<path d="M${(c + Math.cos(a) * r1).toFixed(1)} ${(c + Math.sin(a) * r1).toFixed(1)}L${(c + Math.cos(a) * r2).toFixed(1)} ${(c + Math.sin(a) * r2).toFixed(1)}" stroke="${col}" stroke-width="1.6" stroke-linecap="round"/>`; rays[i % 3].push(`<i class="nvd-gl" style="left:${pct(c + Math.cos(a) * r2)};top:${pct(c + Math.sin(a) * r2)};--c:${col};--k:.32"></i>`); }
  return `<svg viewBox="0 0 86 86">${base}</svg>${twGroups(rays, 'g', ' style="inset:0"')}`;
}

// ---------------------------------------------------------------- card trims
const HOLLY = `<svg width="34" height="24" viewBox="0 0 34 24"><path d="M17 12C11 4 4 6 1 4C3 8 2 12 5 14C3 16 5 19 9 18C11 21 15 19 17 12Z" fill="#1f8a4c" stroke="#0d4a29" stroke-width=".6"/><path d="M17 12C23 4 30 6 33 4C31 8 32 12 29 14C31 16 29 19 25 18C23 21 19 19 17 12Z" fill="#2fb066" stroke="#0d4a29" stroke-width=".6"/><circle cx="14.5" cy="13" r="3" fill="#e23b4e"/><circle cx="19.5" cy="13" r="3" fill="#c42639"/><circle cx="17" cy="9.4" r="3" fill="#ff4057"/><circle cx="16.2" cy="8.6" r=".9" fill="#ffc0c6"/></svg>`;
export const BOW = (c1, c2) => `<svg width="46" height="30" viewBox="0 0 46 30"><path d="M23 13C14 1 2 3 4 11C6 18 16 17 23 13Z" fill="${c1}"/><path d="M23 13C32 1 44 3 42 11C40 18 30 17 23 13Z" fill="${c1}"/><path d="M23 13C17 8 9 8 8 11M23 13C29 8 37 8 38 11" stroke="rgba(0,0,0,.2)" stroke-width="1.2" fill="none"/><path d="M21 14L15 29L19 26L21 30ZM25 14L31 29L27 26L25 30Z" fill="${c2}"/><rect x="19.5" y="9.5" width="7" height="7.5" rx="2.4" fill="${c2}"/></svg>`;
const STARLET = `<svg width="22" height="22" viewBox="-11 -11 22 22"><path d="${starD(4, 10, 2.2)}" fill="#ffffff"/><path d="${starD(4, 5, 1.3)}" transform="translate(7 6)" fill="#f3d9a4"/></svg>`;
const CONF = `<svg width="30" height="20" viewBox="0 0 30 20"><rect x="2" y="4" width="5" height="3" rx="1" fill="#ff6f91" transform="rotate(-20 4 5)"/><circle cx="13" cy="4" r="2" fill="#ffc97a"/><rect x="18" y="9" width="5" height="3" rx="1" fill="#4fd1c5" transform="rotate(30 20 10)"/><circle cx="26" cy="5" r="1.6" fill="#b06ad8"/><rect x="8" y="12" width="4" height="2.6" rx="1" fill="#fff1d6" transform="rotate(15 10 13)"/></svg>`;

// kind: 'day' (the day's own card: a bow, or a star for silver) or 'corner'.
export function trimMarkup(L, kind, j = 0) {
  const t = L.trim; let dec;
  if (kind === 'day') dec = t === 'gold-tinsel' ? `<span class="nvd-cdec nvd-furn nvd-dz" style="left:calc(50% - 4px);top:-15px;--j:0">${BOW('#e23b4e', '#b1202f')}</span>` : t === 'rose-ribbon' ? `<span class="nvd-cdec nvd-furn nvd-dz" style="left:calc(50% - 4px);top:-15px;--j:0">${BOW('#ff6f91', '#d9466f')}</span>` : `<span class="nvd-cdec nvd-furn nvd-dz" style="left:calc(50% + 6px);top:-11px;--j:0">${STARLET}</span>`;
  else dec = t === 'gold-tinsel' ? `<span class="nvd-cdec nvd-furn nvd-dz" style="right:-7px;top:-12px;--j:${j}">${HOLLY}</span>` : t === 'rose-ribbon' ? `<span class="nvd-cdec nvd-furn nvd-dz" style="right:-4px;top:-9px;--j:${j}">${CONF}</span>` : `<span class="nvd-cdec nvd-furn nvd-dz" style="right:-6px;top:-9px;--j:${j}">${STARLET}</span>`;
  return `<i class="nvd-trim nvd-furn nvd-dz"></i>${dec}`;
}

// The small glyph a credit row may show for the look (the mockup's MARKGL).
export function markGlyph(L) {
  const d = { 'gold-tinsel': `<path d="${starD(5, 9.5, 4)}" transform="translate(12 12.5)" fill="currentColor" stroke="none"/>`, 'rose-ribbon': '<path d="M12 21C5 15 3 11 3 8a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1c0 3-2 7-9 13z" fill="currentColor" stroke="none"/>', 'silver-stars': `<path d="${starD(4, 10, 2.4)}" transform="translate(12 12)" fill="currentColor" stroke="none"/>` };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${d[L.trim]}</svg>`;
}

// ---------------------------------------------------------------- backdrops
// The Southern Cross (Gacrux, Mimosa, Delta, Epsilon, Acrux order as drawn)
// and its two pointers, to the right of the greeting.
const CRUX = [[338, 104, 2.4], [341, 152, 2.8], [319, 132, 2.5], [356, 121, 1.9], [349, 139, 1.3]];
const POINTERS = [[289, 146, 2.3], [262, 160, 2.9]];
function starsSVG(count, s0) {
  const rnd = rng(s0), groups = [[], [], []]; let base = '';
  for (let i = 0; i < count; i++) {
    const top = i % 10 < 7, x = rnd() * 390, y = top ? rnd() * 250 : 250 + rnd() * 560, r = top ? .35 + Math.pow(rnd(), 3) * 1.3 : .3 + rnd() * .4, o = top ? .35 + rnd() * .6 : .2 + rnd() * .3;
    if (top && x < 262 && y > 98 && y < 240) continue;
    if (r > 1 && i % 3 === 0) groups[i % 3].push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${o.toFixed(2)}"/>`);
    else base += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="${rnd() < .2 ? '#ffe9c4' : '#fff'}" opacity="${o.toFixed(2)}"/>`;
  }
  return { base, groups, rnd };
}
const glint = (x, y, r, col = '#fff') => `<circle cx="${x}" cy="${y}" r="${r * 3.2}" fill="url(#nvd-sg)"/><path d="M${x - r * 4.5} ${y}H${x + r * 4.5}M${x} ${y - r * 4.5}V${y + r * 4.5}" stroke="${col}" stroke-width=".6" opacity=".7"/><circle cx="${x}" cy="${y}" r="${r}" fill="${col}"/>`;
const GUM = '<path d="M0 844V806C14 800 18 788 30 790C38 780 52 784 56 794C66 788 74 796 80 804C96 802 104 812 118 812C126 800 142 796 150 808C164 806 176 814 190 816C204 812 212 800 228 802C236 790 252 790 258 800C270 796 280 806 290 810C306 806 318 794 334 798C342 786 360 788 366 800C376 798 384 804 390 808V844Z" fill="#03040a"/>';
export const BACKDROP_GRADS = {
  'summer-night': 'radial-gradient(120% 34% at 50% 104%, rgba(255,150,80,.34), transparent 62%), radial-gradient(60% 30% at 85% 18%, rgba(120,140,255,.16), transparent 70%), linear-gradient(118deg, transparent 32%, rgba(190,205,255,.07) 44%, rgba(255,236,214,.1) 51%, rgba(190,205,255,.06) 58%, transparent 70%), linear-gradient(180deg, #02040e 0%, #050a22 26%, #0a1238 52%, #17174a 74%, #34193f 90%, #4d2134 100%)',
  'candle-dusk': 'radial-gradient(90% 40% at 50% 100%, rgba(255,170,80,.55), transparent 65%), radial-gradient(70% 40% at 10% 30%, rgba(255,111,145,.28), transparent 70%), radial-gradient(60% 30% at 90% 55%, rgba(255,179,71,.22), transparent 70%), linear-gradient(180deg, #0d0614 0%, #1e0b26 30%, #3a1430 58%, #5c2232 80%, #7a3a2a 100%)',
  fireworks: 'radial-gradient(80% 30% at 50% 104%, rgba(243,217,164,.22), transparent 62%), linear-gradient(180deg, #02030c 0%, #060a24 35%, #0c1236 70%, #141a40 100%)',
};
export function backdropMarkup(L) {
  const st = starsSVG(L.backdrop === 'candle-dusk' ? 50 : 120, L.backdrop === 'fireworks' ? 23 : 9);
  let extra = '';
  if (L.backdrop === 'summer-night') {
    extra = CRUX.map(([x, y, r]) => glint(x, y, r)).join('') + POINTERS.map(([x, y, r]) => glint(x, y, r, '#fff6e6')).join('') + GUM;
  } else if (L.backdrop === 'candle-dusk') {
    const rnd = rng(3);
    for (let i = 0; i < 16; i++) { const x = rnd() * 390, y = 180 + rnd() * 640, r = 10 + rnd() * 26; extra += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(0)}" fill="${['#ffb347', '#ff6f91', '#ffe6b8'][i % 3]}" opacity="${(.05 + rnd() * .09).toFixed(2)}"/>`; }
  } else {
    const burst = (cx, cy, R, col, n) => { let s = ''; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, r1 = R * .28, r2 = R * (i % 2 ? .82 : 1); s += `<path d="M${(cx + Math.cos(a) * r1).toFixed(1)} ${(cy + Math.sin(a) * r1).toFixed(1)}L${(cx + Math.cos(a) * r2).toFixed(1)} ${(cy + Math.sin(a) * r2).toFixed(1)}" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/><circle cx="${(cx + Math.cos(a) * (r2 + 4)).toFixed(1)}" cy="${(cy + Math.sin(a) * (r2 + 4)).toFixed(1)}" r="1.3" fill="${col}"/>`; } return s; };
    extra = `<g>${burst(322, 128, 33, '#f3d9a4', 22)}${burst(262, 106, 15, '#cfe0ff', 14)}${burst(384, 420, 34, '#ffd0e0', 16)}${burst(4, 600, 30, '#f3d9a4', 14)}</g>` + CRUX.map(([x, y, r]) => `<circle cx="${x}" cy="${y + 560}" r="${r * .8}" fill="#fff" opacity=".8"/>`).join('');
  }
  const svg = (inner) => `<svg viewBox="0 0 390 844" preserveAspectRatio="xMidYMin slice">${inner}</svg>`;
  return `<div class="nvd-grad" style="background:${BACKDROP_GRADS[L.backdrop]}"></div>${svg(st.base + extra)}${st.groups.filter((g) => g.length).map((g, i) => `<div class="nvd-tw s${i}">${svg(g.join(''))}</div>`).join('')}`;
}

// How many elements animate continuously while a look is up: each twinkle
// layer is one element with one opacity keyframe. Nova's own core is not
// counted (it moves on every day).
export function twinkleCount(L) {
  const count = (m) => (m.match(/class="nvd-tw /g) || []).length;
  return count(lightsMarkup(L)) + count(garlandMarkup(L)) + count(topperMarkup(L)) + count(backdropMarkup(L));
}

// ---------------------------------------------------------------- the sheet's small pictures
// One 40 by 32 picture per decoration in the sheet that lists today's look
// (mockup 151 frame E). The Christmas five are the mockup's own; the others
// are drawn the same way from the same parts' colours.
const SKY_STARS = CRUX.map(([x, y, r]) => `<circle cx="${((x - 300) * .5 + 6).toFixed(1)}" cy="${((y - 100) * .42 + 5).toFixed(1)}" r="${(r * .6).toFixed(2)}" fill="#fff"/>`).join('');
export function sheetIconMarkup(L, part) {
  const P = PALETTES[L.palette];
  const v = (inner) => `<svg viewBox="0 0 40 32" fill="none" aria-hidden="true">${inner}</svg>`;
  const key = L[part];
  if (part === 'lights') {
    if (key === 'bunting') return v(`<path d="M2 6Q20 16 38 6" stroke="#e8d6b0" stroke-width="1"/>${[7, 15, 23, 31].map((x, i) => `<path d="M${x - 3.5} ${8 + (i === 1 || i === 2 ? 3 : 0)}h7l-3.5 8z" fill="${FLAGS[i]}"/>`).join('')}`);
    if (key === 'fairy-lights') return v(`<path d="M2 6Q20 20 38 6" stroke="#c9b98f" stroke-width="1"/>${[6, 12, 18, 24, 30, 35].map((x, i) => `<circle cx="${x}" cy="${(6 + Math.sin((x - 2) / 36 * Math.PI) * 7).toFixed(1)}" r="2" fill="${P.bulbs[i % 4]}"/>`).join('')}`);
    return v(`<path d="M2 6Q20 20 38 6" stroke="#123222" stroke-width="1.4"/>${[8, 15, 22, 30].map((x, i) => `<path d="M${x} ${10 + (i === 1 || i === 2 ? 3 : 0)}c3 1.5 3.6 5 0 9c-3.6 -4 -3 -7.5 0 -9z" fill="${P.bulbs[i]}"/>`).join('')}`);
  }
  if (part === 'topper') {
    if (key === 'candles') return v([12, 20, 28].map((x, i) => `<rect x="${x - 2.2}" y="13" width="4.4" height="13" rx="1.2" fill="${FLAGS[i]}"/><path d="M${x} 4C${x + 2.4} 7.5 ${x + 2.2} 10.4 ${x} 11.4C${x - 2.2} 10.4 ${x - 2.4} 7.5 ${x} 4Z" fill="#ffd36b"/>`).join(''));
    if (key === 'sparkler-ring') return v(Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2, r2 = i % 2 ? 12 : 14; return `<path d="M${(20 + Math.cos(a) * 8).toFixed(1)} ${(16 + Math.sin(a) * 8).toFixed(1)}L${(20 + Math.cos(a) * r2).toFixed(1)} ${(16 + Math.sin(a) * r2).toFixed(1)}" stroke="${i % 3 ? '#ffffff' : '#f3d9a4'}" stroke-width="1.6" stroke-linecap="round"/>`; }).join(''));
    return v(`<circle cx="20" cy="16" r="11" stroke="#1f8a4c" stroke-width="5"/><circle cx="12" cy="10" r="2" fill="#e23b4e"/><circle cx="28" cy="21" r="2" fill="#e23b4e"/><path d="${starD(5, 5, 2.1)}" transform="translate(20 4)" fill="url(#nvd-gold-g)"/>`);
  }
  if (part === 'trim') {
    if (key === 'silver-stars') return v(`<g transform="translate(20 16)"><path d="${starD(4, 10, 2.2)}" fill="#ffffff"/><path d="${starD(4, 5, 1.3)}" transform="translate(7 6)" fill="#f3d9a4"/></g>`);
    const [c1, c2] = key === 'rose-ribbon' ? ['#ff6f91', '#d9466f'] : ['#e23b4e', '#b1202f'];
    return v(`<g transform="translate(-3 3) scale(.75)">${BOW(c1, c2).replace(/<\/?svg[^>]*>/g, '')}</g>`);
  }
  if (part === 'garland') {
    if (key === 'silver-tinsel') return v(`<path d="M2 16Q20 24 38 16" stroke="#cfd6e8" stroke-width="5" stroke-dasharray="1.2 1.4"/>${[8, 20, 32].map((x, i) => `<circle cx="${x}" cy="${i === 1 ? 20 : 18}" r="2" fill="#ffffff"/>`).join('')}`);
    if (key === 'candle-lights') return v(`<path d="M2 14Q20 24 38 14" stroke="#e8d6b0" stroke-width="1"/>${[8, 14, 20, 26, 32].map((x, i) => `<circle cx="${x}" cy="${(14 + Math.sin((x - 2) / 36 * Math.PI) * 5).toFixed(1)}" r="2.2" fill="${P.bulbs[i % 4]}"/>`).join('')}`);
    return v(`<path d="M2 16Q20 24 38 16" stroke="#1f7a45" stroke-width="6"/>${[8, 20, 32].map((x, i) => `<circle cx="${x}" cy="${i === 1 ? 20 : 18}" r="2.2" fill="${P.bulbs[i]}"/>`).join('')}`);
  }
  if (part === 'backdrop') {
    if (key === 'candle-dusk') return v(`<defs><linearGradient id="nvd-dusk-i" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e0b26"/><stop offset="1" stop-color="#7a3a2a"/></linearGradient></defs><rect x="2" y="2" width="36" height="28" rx="7" fill="url(#nvd-dusk-i)"/><circle cx="13" cy="19" r="5" fill="#ffb347" opacity=".35"/><circle cx="27" cy="13" r="4" fill="#ff6f91" opacity=".3"/>`);
    if (key === 'fireworks') return v(`<rect x="2" y="2" width="36" height="28" rx="7" fill="#060a24"/>${Array.from({ length: 10 }, (_, i) => { const a = i / 10 * Math.PI * 2; return `<path d="M${(24 + Math.cos(a) * 2.5).toFixed(1)} ${(13 + Math.sin(a) * 2.5).toFixed(1)}L${(24 + Math.cos(a) * 7).toFixed(1)} ${(13 + Math.sin(a) * 7).toFixed(1)}" stroke="#f3d9a4" stroke-width="1.1" stroke-linecap="round"/>`; }).join('')}<circle cx="10" cy="22" r=".9" fill="#fff"/><circle cx="14" cy="9" r=".7" fill="#fff"/>`);
    return v(`<rect x="2" y="2" width="36" height="28" rx="7" fill="#0a1238"/>${SKY_STARS}`);
  }
  return '';
}
