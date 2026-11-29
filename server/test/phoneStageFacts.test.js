// THE LIVING STAGE ON THE PHONE (10 Nov 2026, mockup 114's .ph): the pure
// facts the phone stage is laid out and ordered by, at the mockup's numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PH, PHONE_CORE_SCALE, CAP_MAX, phoneGeometry, phoneOrder, railX, phoneColumns, openTop, capSentence, phoneFace, countWords, enlargeTo, sideBySide } from '../../src/phoneStageFacts.js';

test('on the mockup\'s own 402 x 874, the derived numbers are the mockup\'s', () => {
  const g = phoneGeometry(402, 874);
  assert.equal(g.col, 180);
  assert.equal(g.openW, 370);
  assert.equal(g.countAllDy, -438);
  assert.equal(g.dealX, 95);
  assert.equal(g.dealY, 246);
  assert.ok(Math.abs(g.miniScale - 0.5714) < 0.0001);
  assert.ok(Math.abs(g.colScale - 0.6429) < 0.0001);
  assert.ok(Math.abs(PHONE_CORE_SCALE - 0.595) < 0.001);
});

test('his phone and the smallest: the columns fit with the gutters, the count row still lands on the grid', () => {
  for (const [w, h] of [[390, 844], [375, 812]]) {
    const g = phoneGeometry(w, h);
    assert.equal(g.col * 2 + PH.gap + PH.side * 2, w);
    assert.equal(h - PH.countBottom - PH.countH + g.countAllDy, PH.gridTop - PH.countH);
  }
});

test('the newest panel is the hero; the rest wait in the rail, newest first', () => {
  assert.deepEqual(phoneOrder([]), { hero: null, rail: [] });
  assert.deepEqual(phoneOrder(['a']), { hero: 'a', rail: [] });
  assert.deepEqual(phoneOrder(['a', 'b', 'c', 'd']), { hero: 'd', rail: ['c', 'b', 'a'] });
  assert.equal(railX(0), 0);
  assert.equal(railX(2), 340);
});

test('See all: each panel to the shorter column, the left on a tie, dealt from the hero\'s room toward the centre', () => {
  const out = phoneColumns([{ key: 'a', h: 100 }, { key: 'b', h: 60 }, { key: 'c', h: 30 }, { key: 'd', h: 40 }], { dealX: 95, dealY: 246 });
  assert.deepEqual(out.map((o) => [o.key, o.col, o.top]), [['a', 0, 0], ['b', 1, 0], ['c', 1, 70], ['d', 0, 110]]);
  assert.equal(out[0].dx, 95);
  assert.equal(out[1].dx, -95);
  assert.equal(out[0].dy, 246 - 0 - 50);
  assert.equal(out[2].dy, 246 - 70 - 15);
});

test('an opened panel is centred and never higher than 64', () => {
  assert.equal(openTop(300, 874), 287);
  assert.equal(openTop(800, 844), 64);
});

test('the caption is the sentence being said, its spoken words lit, nothing after it', () => {
  assert.deepEqual(capSentence({ lit: 'Morning. Steps have', later: ' landed four days out of seven. Protein was under.' }), { lit: 'Morning. Steps have', rest: ' landed four days out of seven.' });
  assert.deepEqual(capSentence({ lit: 'Two of them need your word.', later: ' Next one.' }), { lit: 'Two of them need your word.', rest: '' });
  assert.deepEqual(capSentence({ lit: '', later: 'Pull day at six, lats first' }), { lit: '', rest: 'Pull day at six, lats first' });
  assert.equal(capSentence(null), null);
  // a long sentence keeps the spoken point in view, cut at words, never past three lines' worth
  const long = capSentence({ lit: 'You have flagged your own form on Cable Hammer Curls 3 times across your recent sessions, "Dropped weight to work on form and pull', later: ' the rope higher." Do you want me to keep that on your list, or let it go?' });
  assert.ok(long.lit.startsWith('…') && long.lit.endsWith('and pull'));
  assert.ok(long.lit.length + long.rest.length <= CAP_MAX + 1);
  assert.ok(long.rest.length >= 20);
  assert.equal(capSentence({ lit: ' ', later: '' }), null);
});

test('the face: rest with nothing, the hero while he is spoken to, everything once the voice has stopped, and his tap wins', () => {
  assert.equal(phoneFace({}), 'rest');
  assert.equal(phoneFace({ turning: true }), 'turn');
  assert.equal(phoneFace({ speaking: true, panels: 3 }), 'hero');
  assert.equal(phoneFace({ panels: 3, held: false }), 'hero');
  assert.equal(phoneFace({ panels: 3, held: true }), 'all');
  assert.equal(phoneFace({ turning: true, panels: 3, held: true }), 'all', 'the reply window keeps what the answer raised');
  assert.equal(phoneFace({ speaking: true, panels: 3, forced: 'all' }), 'all');
  assert.equal(phoneFace({ panels: 3, held: true, forced: 'hero' }), 'hero');
});

test('the count row says what a tap does, in plain words', () => {
  assert.deepEqual(countWords('hero', 1), { from: 'From this answer', act: '' });
  assert.deepEqual(countWords('hero', 4), { from: 'From this answer', act: 'See all 4' });
  assert.deepEqual(countWords('all', 4), { from: 'Everything from this answer', act: 'Show latest' });
});

test('mockup 126: the enlarge goes to the middle of the grid\'s room at 1.4 times the column', () => {
  const g = phoneGeometry(402, 874);
  assert.equal(g.focusX, 201); assert.equal(g.focusY, 511); assert.equal(g.room, 534);
  assert.equal(PH.bigScale, 1.4); assert.equal(PH.moveMs, 560); assert.equal(PH.dimTo, 0.1); assert.equal(PH.dimDelayMs, 120); assert.equal(PH.dimMs, 240);
  // the sleep panel of the mockup: left column, 154 tall at the column's scale, 244 below the grid's top
  const cell = { col: 0, top: 244, h: 154 };
  const m = enlargeTo(cell, { colW: g.col, focusX: g.focusX, focusY: g.focusY, room: g.room });
  // its centre lands on 201, 511 of the screen: the grid starts at 16, 244
  assert.equal(16 + 90 + m.dx, 201); assert.equal(244 + 244 + 77 + m.dy, 511); assert.equal(m.k, 1.4);
  // the right column comes left by the same rule; a scrolled grid keeps the screen's middle
  const r = enlargeTo({ col: 1, top: 0, h: 100 }, { colW: 180, scroll: 40 });
  assert.equal(16 + 190 + 90 + r.dx, 201); assert.equal(244 + 50 + r.dy - 40, 511);
  // at 375 x 812 the middle moves with the screen
  const s = phoneGeometry(375, 812);
  assert.equal(s.focusX, 187.5); assert.equal(s.focusY, 480);
  // taller than the room: its top stays in view
  const t = enlargeTo({ col: 0, top: 300, h: 500 }, { colW: 180, room: 534 });
  assert.equal(300 + 250 + t.dy - 350, 8);
  assert.equal(enlargeTo(null), null);
});

test('mockup 126 state 7: his command\'s words, 200 ms in, held 1.6 s, 300 ms out, on the phone and the Mac', async () => {
  const { STAGE_BIG } = await import('../../src/wallFacts.js');
  for (const m of [PH, STAGE_BIG]) { assert.equal(m.heardInMs, 200); assert.equal(m.heardHoldMs, 1600); assert.equal(m.heardOutMs, 300); }
  // the thread hands the stage his words once a command has run, before any line is said
  const { readFileSync } = await import('node:fs');
  const thread = readFileSync(new URL('../../src/screens/NovaThread.jsx', import.meta.url), 'utf8');
  const a = thread.indexOf('if (!ran) return false;');
  const b = thread.indexOf('glass.heard?.(t);', a);
  assert.ok(a > 0 && b > a && b < thread.indexOf('glassSpoken(cmd)', a), 'heard runs after a command ran, before its line');
});

test('mockup 126 state 4: a panel arrives in its own place, out of blur, on the phone and the Mac', async () => {
  const { readFileSync } = await import('node:fs');
  const ph = readFileSync(new URL('../../src/novaPhone.css', import.meta.url), 'utf8');
  const mac = readFileSync(new URL('../../src/novaMac.css', import.meta.url), 'utf8');
  // the phone: three single-property animations with the mockup's values; no flight, no spark
  assert.match(ph, /@keyframes nvPhArriveO \{ from \{ opacity: 0; \} \}/);
  assert.match(ph, /@keyframes nvPhArriveS \{ from \{ transform: scale\(\.94\); \} \}/);
  assert.match(ph, /@keyframes nvPhArriveB \{ from \{ filter: blur\(12px\); \} \}/);
  assert.match(ph, /\.nv-ph-heroin \{[^}]*nvPhArriveO \.32s var\(--nv-ease\) both, nvPhArriveS \.56s var\(--nv-spring-smooth\) both, nvPhArriveB \.42s var\(--nv-ease\) both/);
  assert.doesNotMatch(ph, /nvPhHeroIn|nv-ph-spark|translate3d\(0, -300px/);
  // the board: in place, 45 ms apart, capped at 315
  assert.match(ph, /\.nv-ph-c \{[^}]*transform: scale\(\.94\); filter: blur\(12px\)/);
  assert.match(ph, /\.nv-ph\.all \.nv-ph-c\.in \{[^}]*--at: calc\(min\(var\(--i\), 7\) \* 45ms\);\s*transition: opacity \.32s var\(--nv-ease\) var\(--at\), transform \.56s var\(--nv-spring-smooth\) var\(--at\), filter \.42s var\(--nv-ease\) var\(--at\)/);
  // the Mac: the same values, and no rise from the core
  assert.match(mac, /\.nv-mac-sslot \{[^}]*opacity: 0; transform: scale\(\.94\); filter: blur\(12px\)/);
  assert.match(mac, /\.nv-mac-sslot\.in \{[^}]*transition: opacity \.32s var\(--nv-ease\) var\(--at\), transform \.56s var\(--nv-spring-smooth\) var\(--at\), filter \.42s var\(--nv-ease\) var\(--at\)/);
  assert.doesNotMatch(mac, /\.nv-mac-sslot \{[^}]*var\(--ex/);
});

test('mockup 126 state 5: a recall folds the old board away, then the recalled board arrives', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../../src/${f}`, import.meta.url), 'utf8');
  const ph = read('novaPhone.css'); const mac = read('novaMac.css');
  // out: 220 ms on the exit curve, to .96 and 6 px of blur; in: 270 ms later, the arrival's values
  for (const [css, p] of [[ph, 'Ph'], [mac, 'Mac']]) {
    assert.match(css, new RegExp(`@keyframes nv${p}FoldO \\{ to \\{ opacity: 0; \\} \\}`));
    assert.match(css, new RegExp(`@keyframes nv${p}FoldS \\{ to \\{ transform: scale\\(\\.96\\); \\} \\}`));
    assert.match(css, new RegExp(`@keyframes nv${p}FoldB \\{ to \\{ filter: blur\\(6px\\); \\} \\}`));
    assert.match(css, new RegExp(`nv${p}FoldO \\.22s var\\(--nv-ease-exit\\) both, nv${p}FoldS \\.22s var\\(--nv-ease-exit\\) both, nv${p}FoldB \\.22s var\\(--nv-ease-exit\\) both`));
  }
  assert.match(ph, /\.nv-ph-c\.in\.rin \{ --rd: calc\(270ms \+ min\(var\(--i\), 7\) \* 45ms\);/);
  assert.match(mac, /\[data-recall\] \.nv-mac-sslot\.in \{ --at: calc\(270ms \+ min\(var\(--i, 0\), 7\) \* 45ms\); \}/);
  // the stage hears of a recall (the vals pass the id), and the answer's panels are put away, never dropped
  assert.match(read('vals/valsNovaThread.js'), /recalled: lk\?\.recalled \|\| null/);
  assert.match(read('PhoneStage.jsx'), /const answer = was\.items\.filter\(\(x\) => !String\(x\.key\)\.startsWith\('lk:'\)\)[\s\S]{0,120}setGone\(\(s\) => new Set\(\[\.\.\.s, \.\.\.answer\]\)\)/);
  assert.match(read('NovaMac.jsx'), /const answer = was\.filter\(\(x\) => !String\(x\.key\)\.startsWith\('lk:'\)\)[\s\S]{0,80}putAwayRef\.current\?\.\(answer\)/);
  assert.equal(PH.recallOutMs, 220); assert.equal(PH.recallInMs, 270);
});

// SIDE BY SIDE (mockup 126, slice 2): on the mockup's 402 each is 0.66 of the
// 280 panel (184.8 wide), the panel's left edge at 11.2 and the twin's at
// 206, both centred 20 px below the enlarge's focus (511 + 20)
test('side by side on the phone: the mockup\'s 0.66, 10 px apart, 20 px below the focus; it fits at 375', () => {
  const g = phoneGeometry(402, 874);
  const cell = { col: 1, top: 105, h: 139 };
  const p = sideBySide(cell, 150, { width: 402, colW: g.col, focusX: g.focusX, focusY: g.focusY, room: g.room });
  const cx = PH.side + g.col + PH.gap + g.col / 2;
  const w = g.col * p.a.k;
  assert.ok(Math.abs(w - 184.8) < 0.1, `width ${w}`);
  assert.ok(Math.abs(cx + p.a.dx - w / 2 - 11.2) <= 1, 'the panel, left');
  assert.ok(Math.abs(cx + p.b.dx - w / 2 - 206) <= 1, 'the twin, right');
  assert.ok(Math.abs(PH.gridTop + cell.top + cell.h / 2 + p.a.dy - 531) <= 0.5);
  assert.ok(Math.abs(PH.gridTop + cell.top + 75 + p.b.dy - 531) <= 0.5);
  // 375: both inside the screen with the same 10 px between them
  const s = phoneGeometry(375, 812);
  const q = sideBySide({ col: 0, top: 0, h: 120 }, 120, { width: 375, colW: s.col, focusX: s.focusX, focusY: s.focusY, room: s.room });
  const ws = s.col * q.a.k;
  const left = PH.side + s.col / 2 + q.a.dx - ws / 2;
  const right = PH.side + s.col / 2 + q.b.dx + ws / 2;
  assert.ok(left >= 8 && right <= 367, `${left} to ${right}`);
  assert.ok(Math.abs((PH.side + s.col / 2 + q.b.dx - ws / 2) - (left + ws) - 10) <= 1.5);
  assert.equal(sideBySide(null, 1), null);
});
