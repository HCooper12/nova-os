// THE MAC'S GLASS TELLS THE TRUTH, AS THE PHONE'S (23 Nov 2026, src/NovaMac.jsx,
// mockup 126). Runs the real source text of the Mac's glass api (state and
// run) against stubbed state, since NovaMac needs a DOM, the way
// phoneGlassRun.test.js runs the phone's. A command that claims success must
// have moved something; one that cannot returns false, and his words go to
// Nova. The two run contracts are checked against each other at the end.
import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { glassCommand, glassSpoken } from '../../src/glassVoice.js';

const src = readFileSync(new URL('../../src/NovaMac.jsx', import.meta.url), 'utf8');
const a0 = src.indexOf('glassApi.current = {');
const a1 = src.indexOf('\n  };\n', a0) + 5;
assert.ok(a0 > 0 && a1 > a0, 'found the Mac glass api block');
const apiText = src.slice(a0, a1);
const NAMES = ['wallOn', 'wallAll', 'docked', 'bigKey', 'litShown', 'openKey', 'wallHistory', 'asNamed', 'setTidy', 'putAway', 'setOpenKey', 'setBig', 'putBack', 'enlarge',
  'stageOn', 'setHist', 'setCamera', 'T', 'setBoxes', 'setCamSource', 'camera', 'camSource', 'peerStream', 'peerVideo', 'snapshotOf', 'snapshot', 'phoneFrame', 'phoneFrameDataUrl',
  'setGone', 'gone', 'lookupCards', 'allModel', 'setBrought', 'arrivals', 'sideBy'];
const makeApi = new Function(...NAMES, `const glassApi = { current: null }; ${apiText} return glassApi.current;`);

const asNamed = (w) => ({ key: w.key, kind: w.card.kind, title: w.card.title || '', label: w.card.label || '', host: w.card.host || '', channel: w.card.channel || '', ...(w.twin ? { twin: true } : {}) });
const CHART = { key: 'v1', card: { kind: 'bars', title: 'Headset share', label: 'HEADSET SHARE' } };
const VIDEO = { key: 'lk:v1', card: { kind: 'video', title: 'Busy Bar review', channel: 'Reviewer' } };
const PAGE = { key: 'lk:p1', card: { kind: 'page', title: 'Busy Bar page', host: 'theverge.com' } };

// a Mac stage with its own state, so commands chain the way he says them
function mac({ panels = [CHART, VIDEO, PAGE], stageOn = true, openKey = null } = {}) {
  const s = { panels, gone: new Set(), history: [], openKey, big: null, enlarged: [], putBack: 0, hist: false, tidy: false, brought: new Map() };
  const view = () => {
    const wallAll = s.panels.filter((p) => !s.gone.has(p.key) || s.brought.has(p.key));
    const bigKey = s.big && wallAll.some((w) => w.key === s.big) ? s.big : null;
    const set = (k) => (v) => { s[k] = typeof v === 'function' ? v(s[k]) : v; };
    return makeApi(true, wallAll, wallAll, bigKey, null, s.openKey, s.history, asNamed,
      set('tidy'),
      (keys) => { const cards = wallAll.filter((w) => keys.includes(w.key)); s.history = [...cards, ...s.history.filter((x) => !keys.includes(x.key))]; keys.forEach((k) => { s.gone.add(k); s.brought.delete(k); }); if (keys.includes(s.big)) s.big = null; },
      set('openKey'), set('big'),
      () => { s.putBack += 1; s.big = null; },
      (k) => { s.enlarged.push(k); s.big = k; s.openKey = null; },
      stageOn, set('hist'), () => {}, { recallGlass: undefined }, () => {}, () => {}, false, 'mac', null, { current: null }, null, null, null, null,
      (f) => { s.gone = f(s.gone); }, s.gone, [], [], (f) => { s.brought = f(s.brought); }, s.arrivals || [],
      (k) => { const w = wallAll.find((x) => x.key === k); if (!stageOn || !w?.twin) return false; s.big = k; s.side = k; return true; });
  };
  const say = (words) => {
    const api = view();
    const cmd = glassCommand(words, api.state());
    if (!cmd) return { cmd: null, ran: null, heard: '' };
    const ran = api.run(cmd);
    return { cmd, ran, heard: ran ? glassSpoken(cmd) : '' };
  };
  return { s, view, say };
}

test('Mac: "put it back" with nothing enlarged or open is false, so the words go to Nova', () => {
  const t = mac();
  const r = t.say('put it back');
  assert.equal(r.cmd.cmd, 'restore'); assert.equal(r.ran, false); assert.equal(t.s.putBack, 0);
  assert.equal(t.say('restore').ran, false);
});
test('Mac: enlarge on the stage, then put it back: true each time, and silent', () => {
  const t = mac();
  const a = t.say('maximise the headset share chart');
  assert.equal(a.ran, true); assert.deepEqual(t.s.enlarged, ['v1']); assert.equal(t.s.openKey, null); assert.equal(a.heard, '');
  const b = t.say('put it back');
  assert.equal(b.ran, true); assert.equal(t.s.putBack, 1); assert.equal(t.s.big, null); assert.equal(b.heard, '');
  assert.equal(t.say('put it back').ran, false);
});
test('Mac: a panel opened by a tap still closes on "put it back"', () => {
  const t = mac({ openKey: 'v1' });
  assert.equal(t.say('put it back').ran, true); assert.equal(t.s.openKey, null);
});
test('Mac: off the stage (the squared wall, the column) maximise opens full size, as before', () => {
  const t = mac({ stageOn: false });
  t.say('maximise the headset share chart');
  assert.equal(t.s.openKey, 'v1'); assert.deepEqual(t.s.enlarged, []);
});
test('Mac: bring back a panel that is still up is false; one put away comes back, true', () => {
  const t = mac();
  const up = t.say('bring up the chart');
  assert.equal(up.cmd.cmd, 'bring'); assert.equal(up.ran, false);
  assert.equal(t.say('put the video away').ran, true);
  const r = t.say('bring back the review video');
  assert.equal(r.cmd.key, 'lk:v1'); assert.equal(r.ran, true); assert.equal(t.s.gone.has('lk:v1'), false);
});
test('Mac: "make that bigger" with nothing lit takes the panel that came up last, not the last by key', () => {
  const t = mac({ panels: [PAGE, VIDEO, CHART] });
  t.s.arrivals = [{ key: 'v1' }, { key: 'lk:v1' }, { key: 'lk:p1' }];
  t.say('make that bigger');
  assert.deepEqual(t.s.enlarged, ['lk:p1']);
});
test('Mac: a bring for a key that was never up or put away is false', () => {
  assert.equal(mac().view().run({ cmd: 'bring', key: 'nope', title: 'x' }), false);
});

// THE TWO RUN CONTRACTS ARE ONE (the brief: "keep the Mac and phone run
// contracts the same"): what each says to the same words, from the same
// panels, on the stage and the dealt board
const phoneSrc = readFileSync(new URL('../../src/PhoneStage.jsx', import.meta.url), 'utf8');
const p0 = phoneSrc.indexOf('glassApi.current = {');
const p1 = phoneSrc.indexOf('\n  };\n', p0) + 5;
const makePhone = new Function('ordered', 'away', 'hero', 'openKey', 'closing', 'closeOpen', 'setGone', 'setOpenKey', 'openIt', 'setForced', 'T', 'all', 'bigKey', 'enlarge', 'putBack', 'sideBy',
  `const glassApi = { current: null }; ${phoneSrc.slice(p0, p1)} return glassApi.current;`);
function phone({ panels = [CHART, VIDEO, PAGE] } = {}) {
  const s = { gone: new Set(), big: null, openKey: null, putBack: 0 };
  const view = () => {
    const ordered = panels.filter((p) => !s.gone.has(p.key));
    const away = [...s.gone].reverse().map((k) => [CHART, VIDEO, PAGE].find((p) => p.key === k)).filter(Boolean);
    return makePhone(ordered, away, ordered[ordered.length - 1], s.openKey, false, () => { s.openKey = null; }, (f) => { s.gone = f(s.gone); }, (k) => { s.openKey = k; }, (k) => { s.openKey = k; }, () => {}, {},
      true, s.big && ordered.some((p) => p.key === s.big) ? s.big : null, (k) => { s.big = k; }, () => { s.putBack += 1; s.big = null; },
      (k) => { if (!ordered.find((x) => x.key === k)?.twin) return false; s.big = k; return true; });
  };
  return { s, say: (w) => { const api = view(); const cmd = glassCommand(w, api.state()); return cmd ? api.run(cmd) : null; } };
}
test('the Mac and the phone answer the same words the same way', () => {
  const m = mac(); const p = phone();
  for (const w of ['put it back', 'maximise the headset share chart', 'put it back', 'put it back', 'bring up the chart', 'put the video away', 'bring back the review video', 'make that bigger', 'make it smaller', 'restore']) {
    assert.equal(m.say(w).ran, p.say(w), w);
  }
});

// SIDE BY SIDE (mockup 126, slice 2): a panel a follow-up changed keeps
// what it showed as its twin; "put them side by side" brings both forward,
// "put them back" takes both home; with no twin up it is the honest miss
const TWINNED = { ...CHART, card: { ...CHART.card, bars: [{ name: 'a', value: 2, pct: 100 }] }, twin: { ...CHART.card, bars: [{ name: 'a', value: 1, pct: 100 }] } };
test('Mac: side by side brings the panel and its twin forward, silent; put them back takes both home', () => {
  const t = mac({ panels: [TWINNED, VIDEO, PAGE] });
  const r = t.say('Put them side by side.');
  assert.deepEqual(r.cmd, { cmd: 'side', key: 'v1', title: 'Headset share' });
  assert.equal(r.ran, true); assert.equal(t.s.big, 'v1'); assert.equal(t.s.side, 'v1'); assert.equal(r.heard, '');
  const b = t.say('put them back');
  assert.equal(b.cmd.cmd, 'restore'); assert.equal(b.ran, true); assert.equal(t.s.big, null); assert.equal(t.s.putBack, 1);
});
test('Mac: side by side with no twin up moves nothing and says so in a few words', () => {
  const t = mac();
  assert.deepEqual(t.say('compare them').cmd, { cmd: 'miss', what: '', line: "There's no earlier one to compare." });
  assert.equal(t.s.big, null);
  assert.deepEqual(mac({ panels: [CHART] }).say('side by side').cmd, { cmd: 'miss', what: '', line: "There's only one up." });
});
test('Mac and phone: side by side, then back, the same way', () => {
  const m = mac({ panels: [TWINNED, VIDEO, PAGE] }); const p = phone({ panels: [TWINNED, VIDEO, PAGE] });
  for (const w of ['put them side by side', 'put them back', 'put them back', 'side by side', 'make it smaller']) assert.equal(m.say(w).ran, p.say(w), w);
});

// RECALL AS A BOARD (mockup 126 state 5): the board is the answer, so Nova
// says two words, as a line of the glass (no island; the stage keeps the
// board it brought back), and the phone deals it straight into the columns
test('recall: "It\'s up." said by the glass, and the phone deals the board', () => {
  const app = readFileSync(new URL('../../src/App.jsx', import.meta.url), 'utf8');
  const r0 = app.indexOf('async recallGlass(cmd)');
  assert.ok(r0 > 0 && app.slice(r0, r0 + 1200).includes(`return "It's up.";`));
  const thread = readFileSync(new URL('../../src/screens/NovaThread.jsx', import.meta.url), 'utf8');
  assert.match(thread, /cmd\.cmd === 'recall'\) \{ ran\.then\(\(line\) => \{ if \(line\) T\.sayLine\?\.\(line, \{ glassLine: true \}\)/);
  assert.match(phoneSrc, /seenRecall\.current = recalled;[\s\S]{0,60}setForced\('all'\)/);
});
