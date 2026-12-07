// THE PORTAL'S PHONE SIDE, PURE PARTS (mockup 134): keys, endings, the view's
// geometry, the step's words and receipt, and the stage's step panel.
// NOVA_DATA_DIR is set BEFORE any import (house rule), though nothing here writes.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-portal-client-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const K = await import('../../src/portal/portalKeys.js');
const V = await import('../../src/portal/portalView.js');
const F = await import('../../src/portal/stepFacts.js');
const { stepLine } = await import('../../src/vals/valsPortal.js');
const { stepPanel, codePanels } = await import('../../src/novaMacFacts.js');

test('keys: Latin-1 is its own code, the rest of Unicode is 0x01000000 + code point', () => {
  assert.equal(K.keysymFor('a'), 0x61);
  assert.equal(K.keysymFor('A'), 0x41);
  assert.equal(K.keysymFor('@'), 0x40);
  assert.equal(K.keysymFor('é'), 0xe9);
  assert.equal(K.keysymFor('€'), 0x01000000 + 0x20ac);
  assert.equal(K.keysymFor('\n'), K.KEYSYM.ret);
  assert.equal(K.keysymFor('\t'), K.KEYSYM.tab);
  assert.equal(K.keysymFor('\u0007'), null);
  // an emoji is one key, never two halves of a surrogate pair
  assert.deepEqual(K.keysymsFor('a😀'), [0x61, 0x01000000 + 0x1f600]);
});

test('endings: every close says why, in his words', () => {
  assert.deepEqual(K.endingFor(1000), { text: '', silent: true });
  assert.equal(K.endingFor(4404, { everLive: false }).setup, true, 'off before anything showed is the setup state');
  assert.equal(K.endingFor(4404, { everLive: true }).text, 'Your Mac stopped sharing its screen.');
  assert.equal(K.endingFor(4401).password, true);
  assert.match(K.endingFor(4408).text, /10 quiet minutes/);
  assert.match(K.endingFor(4409).text, /another device/);
  assert.match(K.endingFor(4410).text, /An hour is the limit/);
  assert.match(K.endingFor(1006).text, /lost the connection/);
  assert.equal(K.endingFor(4408, { byHim: true }).silent, true);
});

const FB = { w: 3024, h: 1964 }; // a 14-inch Retina Mac, pixels
const VIEW = { w: 390, h: 844 }; // his iPhone 14

test('view: fit shows the whole screen, centred; a tap lands on the Mac pixel under it', () => {
  const p = V.fitPose(FB, VIEW);
  assert.ok(Math.abs(p.k - 390 / 3024) < 1e-9);
  assert.equal(p.tx, 0);
  assert.ok(p.ty > 0, 'letterboxed top and bottom');
  const f = V.toFb(p, 195, 422, FB);
  assert.ok(Math.abs(f.x - 1512) <= 1 && Math.abs(f.y - 982) <= 1, 'the middle of the phone is the middle of the Mac');
  assert.deepEqual(V.toFb(p, -50, -50, FB), { x: 0, y: 0 }, 'never outside the screen');
});

test('view: focus fills the height and centres on the window that needs him (mockup 134)', () => {
  const focusPts = { x: 296, y: 60, w: 920, h: 640 };
  const fbFocus = V.focusToFb(focusPts, { w: 1512, h: 982 }, FB);
  assert.deepEqual(fbFocus, { x: 592, y: 120, w: 1840, h: 1280 });
  const p = V.focusPose(FB, VIEW, fbFocus);
  assert.ok(Math.abs(p.k - 844 / 1964) < 1e-9, 'the whole height');
  const centre = V.toFb(p, 195, 422, FB);
  assert.ok(Math.abs(centre.x - (592 + 920)) <= 2, 'the window centred across');
});

test('view: zoom keeps the point under his fingers; pans stop at the edges; the keyboard keeps the field in sight', () => {
  const p0 = V.focusPose(FB, VIEW, { x: 1000, y: 800, w: 400, h: 300 });
  const before = V.toFb(p0, 100, 300, FB);
  const z = V.zoomAround(p0, 1.5, 100, 300, FB, VIEW);
  const after = V.toFb(z, 100, 300, FB);
  assert.ok(Math.abs(after.x - before.x) <= 1 && Math.abs(after.y - before.y) <= 1);
  const far = V.panBy(z, 100000, 100000, FB, VIEW);
  assert.equal(far.tx, 0);
  assert.equal(far.ty, 0);
  const kb = { top: 0, bottom: 844 - 291 - 60 };
  const kept = V.keepInView(far, 700, FB, VIEW, kb);
  const yNow = 700 + (kept.ty - far.ty);
  assert.ok(yNow < kb.bottom, 'the tapped field rises above the keyboard');
  assert.equal(V.zoomLimits(FB, VIEW).max, 2);
});

test('the card crop: the window nearly its width, its upper part in the middle; no window, the screen covers the card', () => {
  const box = { w: 326, h: 126 };
  const win = V.focusToFb({ x: 296, y: 60, w: 920, h: 640 }, { w: 1512, h: 982 }, FB);
  const p = V.cardPose(FB, box, win);
  assert.ok(Math.abs(win.w * p.k - 326 / 1.07) < 0.5);
  const c = V.cardPose(FB, box, null);
  assert.ok(FB.w * c.k >= box.w - 0.01 && FB.h * c.k >= box.h - 0.01, 'covers, no gaps');
});

test('step words: the Home line, the done words, the receipt counts taps and never keys', () => {
  assert.equal(stepLine({ where: 'My browser is open on your Mac.', then: 'Then I watch the reel' }), 'My browser is open on your Mac. Then I watch the reel you sent.');
  assert.equal(stepLine({ where: 'My browser is open on your Mac.', then: 'Then I read it' }), 'My browser is open on your Mac. Then I read it.');
  assert.deepEqual(F.stepDoneWords({ kind: 'browser-sign-in' }), { done: 'Signed in', after: 'I closed my window' });
  assert.equal(F.stepDoneLine({ kind: 'browser-sign-in', then: 'Then I watch the reel' }), "I closed my window, and I'm watching the reel.");
  const start = '2026-12-08T09:11:00Z';
  assert.equal(F.receiptLine({ startedAt: start, endedAt: '2026-12-08T09:12:10Z', taps: 7, inputs: 41 }), '1 min on your Mac · 7 taps');
  assert.equal(F.receiptLine({ startedAt: start, endedAt: '2026-12-08T09:12:10Z', taps: 1 }), '1 min on your Mac · 1 tap');
  assert.equal(F.receiptLine({ startedAt: start, endedAt: '2026-12-08T09:12:10Z' }), '1 min on your Mac');
  assert.equal(F.receiptLine(null), '');
  assert.equal(F.waitingFor(start, Date.parse('2026-12-08T09:14:30Z')), 'Waiting 3 min');
});

test('the stage: the turn that raised the step shows it; a later answer that speaks of it shows it while it waits; else nothing', () => {
  const at = Date.parse('2026-12-08T09:11:40Z');
  const step = { id: 'ms_abc123', status: 'waiting', agent: 'watcher', raisedAt: '2026-12-08T09:11:20Z', title: 'Sign in to Instagram' };
  const said = "I can't watch that one yet. My browser on your Mac is signed out of Instagram, and signing in is yours to do.";
  const p = stepPanel({ answer: said, steps: [step], at });
  assert.equal(p.key, 'mac:step:ms_abc123');
  assert.equal(p.macKind, 'step');
  assert.equal(p.title, '', 'the card draws its own title under the picture');
  assert.equal(p.head.tag, 'Watcher · on your Mac');
  assert.equal(p.head.hue, 'var(--nv-m-calves)');
  assert.ok(codePanels({ answer: said, steps: [step], at }).some((c) => c.macKind === 'step'));
  const later = at + 3600_000;
  assert.equal(stepPanel({ answer: 'Push day is tomorrow.', steps: [step], at: later }), null);
  assert.equal(stepPanel({ answer: 'You still need to sign in on your Mac.', steps: [step], at: later }).step.id, step.id);
  assert.equal(stepPanel({ answer: said, steps: [{ ...step, status: 'done' }], at: later }), null, 'a done step is not raised again by talk');
  assert.equal(stepPanel({ answer: said, steps: [], at }), null);
});
