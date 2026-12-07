// STEPS ON HIS MAC: raise/dedupe, bounds, code-only completion, back-off,
// expiry, the sign-in kind, the routes. NOVA_DATA_DIR is set BEFORE any import;
// no Chrome, no window, no network.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-macsteps-'));
process.env.NOVA_DATA_DIR = dataDir;

import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

const S = await import('../lib/macSteps.js');
const BR = await import('../lib/browserResearch.js');
const WA = await import('../lib/watchAuth.js');
const { macStepsRouter } = await import('../routes/macSteps.js');

let clock, alerts, acted;
beforeEach(async () => {
  S.stopStepWatch();
  await rm(path.join(dataDir, 'portal'), { recursive: true, force: true });
  clock = Date.parse('2026-12-08T00:00:00Z');
  alerts = []; acted = [];
  S._setStepDepsForTests({
    now: () => clock,
    raiseAlert: async (a) => { alerts.push(a); return { id: `al${alerts.length}` }; },
    markActed: async (id, how) => { acted.push([id, how]); },
    probeSharing: async () => false,
  });
});

const base = (o = {}) => ({ kind: 'k', title: 'Do a thing', where: 'Here', then: 'Then', agent: 'nova', dedupeKey: 'k:1', ...o });

test('raise creates one step and one alert; the same dedupeKey while waiting returns it', async () => {
  const a = await S.raiseStep(base());
  const b = await S.raiseStep(base());
  assert.equal(a.id, b.id);
  assert.match(a.id, /^ms_[0-9a-f]{12}$/);
  assert.equal(alerts.length, 1);
  // Home with the portal over it: 'mission' is a screen the alert layer accepts
  assert.equal(alerts[0].action.open, `#/mission?portal=${a.id}`);
  assert.equal(alerts[0].kind, 'mac-step');
  assert.equal(a.alertId, 'al1');
  assert.equal(S.listSteps({ status: 'waiting' }).length, 1);
});

test('a failed alert never fails the step', async () => {
  S._setStepDepsForTests({ now: () => clock, raiseAlert: async () => { throw new Error('nope'); } });
  const s = await S.raiseStep(base({ dedupeKey: 'k:2' }));
  assert.equal(s.status, 'waiting');
  assert.equal(s.alertId, null);
});

test('bounds clip on a word boundary, never mid-word', async () => {
  const long = 'alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november';
  const s = await S.raiseStep(base({ title: long, where: long + ' ' + long, then: long, agent: 'bogus' }));
  assert.ok(s.title.length <= 60 && s.where.length <= 90 && s.then.length <= 60);
  for (const f of [s.title, s.where, s.then]) assert.ok(long.split(' ').includes(f.split(' ').pop()), f);
  assert.equal(s.agent, 'nova');
});

test('a check that flips true completes the step once, endedBy code, and onDone runs once', async () => {
  let flag = false; let done = 0;
  S.registerStepKind('flip', { check: async () => flag, onDone: async () => { done += 1; } });
  const s = await S.raiseStep(base({ kind: 'flip', dedupeKey: 'flip:1' }));
  await S.runChecksOnce();
  assert.equal(S.getStep(s.id).status, 'waiting');
  flag = true;
  await S.runChecksOnce();
  await S.runChecksOnce();
  const g = S.getStep(s.id);
  assert.equal(g.status, 'done');
  assert.equal(g.endedBy, 'code');
  assert.ok(g.doneAt);
  assert.equal(done, 1);
  assert.deepEqual(acted, [['al1', 'tapped']]);
});

test('a throwing check does not crash and is retried next tick', async () => {
  let n = 0;
  S.registerStepKind('boom', { check: async () => { n += 1; if (n < 3) throw new Error('flaky'); return true; } });
  const s = await S.raiseStep(base({ kind: 'boom', dedupeKey: 'boom:1' }));
  await S.runChecksOnce(); await S.runChecksOnce();
  assert.equal(S.getStep(s.id).status, 'waiting');
  await S.runChecksOnce();
  assert.equal(S.getStep(s.id).status, 'done');
  assert.equal(n, 3);
});

test('the screen-sharing check follows probeSharing', async () => {
  const s = await S.raiseStep(base({ kind: 'ss', dedupeKey: 'ss:1', check: { type: 'screen-sharing' } }));
  await S.runChecksOnce();
  assert.equal(S.getStep(s.id).status, 'waiting');
  S._setStepDepsForTests({ now: () => clock, raiseAlert: async () => ({ id: 'x' }), markActed: async () => {}, probeSharing: async () => true });
  await S.runChecksOnce();
  assert.equal(S.getStep(s.id).status, 'done');
});

test('after 2 minutes a step is checked only every 10 s', async () => {
  let n = 0;
  S.registerStepKind('slow', { check: async () => { n += 1; return false; } });
  await S.raiseStep(base({ kind: 'slow', dedupeKey: 'slow:1' }));
  await S.runChecksOnce(); clock += 2000; await S.runChecksOnce(); clock += 2000; await S.runChecksOnce();
  assert.equal(n, 3); // fast phase: every call
  clock += 2 * 60_000; await S.runChecksOnce(); // first slow-phase check
  assert.equal(n, 4);
  clock += 2000; await S.runChecksOnce();
  clock += 2000; await S.runChecksOnce();
  assert.equal(n, 4);
  clock += 10_000; await S.runChecksOnce();
  assert.equal(n, 5);
});

test('a step expires after 24 hours', async () => {
  const s = await S.raiseStep(base({ dedupeKey: 'exp:1' }));
  clock += 24 * 3600_000 + 1;
  assert.equal(S.getStep(s.id).status, 'expired');
  await S.runChecksOnce();
  assert.equal(S.listSteps({ status: 'expired' }).length, 1);
  assert.equal(S.listSteps({ status: 'waiting' }).length, 0);
});

test('dismiss marks the alert dismissed, and a second dismiss does nothing', async () => {
  const s = await S.raiseStep(base({ dedupeKey: 'dis:1' }));
  const d = await S.dismissStep(s.id);
  assert.equal(d.status, 'dismissed');
  assert.deepEqual(acted, [['al1', 'dismissed']]);
  assert.equal(await S.dismissStep(s.id), null);
});

test('only the last 50 steps are kept', async () => {
  for (let i = 0; i < 53; i += 1) await S.raiseStep(base({ dedupeKey: `m:${i}` }));
  assert.equal(S.listSteps().length, 50);
});

test('browser sign-in kind: waiting while signed out, done when the session cookie appears, window closed', async () => {
  let cookies = [{ name: 'csrftoken', value: 'x', domain: '.instagram.com' }];
  let windowOpen = true; let closed = 0;
  // the managed window, faked at the Chrome launch seam: one page whose CDP serves `cookies`
  BR._setSignInLaunchForTests(async () => {
    const page = {
      evaluate: async () => ({ w: 1440, h: 900, left: 0, top: 0 }),
      goto: async () => {}, bringToFront: async () => {},
      target: () => ({ createCDPSession: async () => ({
        send: async (m) => (m === 'Network.getAllCookies' ? { cookies } : m === 'Browser.getWindowForTarget' ? { windowId: 1 } : {}),
        detach: async () => {},
      }) }),
    };
    return { pages: async () => [page], newPage: async () => page, on() {}, isConnected: () => windowOpen, close: async () => { closed += 1; windowOpen = false; } };
  });
  const r = await S.raiseSignInStep('https://www.instagram.com/reel/abc123/');
  assert.equal(r.title, 'Sign in to Instagram');
  assert.equal(r.then, 'Then I watch the reel');
  assert.equal(r.agent, 'watcher');
  assert.equal((await S.raiseSignInStep('https://www.instagram.com/reel/abc123/')).id, r.id);
  assert.equal(alerts.length, 1);

  // window not open yet: the profile reader decides (signed out)
  WA._setWatchAuthDepsForTest({});
  const prep = await S.prepareStep(r.id);
  assert.equal(prep.status, 200);
  assert.deepEqual(prep.focus, { x: 260, y: 130, w: 920, h: 640 });
  assert.deepEqual(prep.screen, { w: 1440, h: 900 });
  assert.equal(BR.signInWindowState().open, true);

  await S.runChecksOnce();
  assert.equal(S.getStep(r.id).status, 'waiting');
  cookies = [...cookies, { name: 'sessionid', value: 'abc', domain: '.instagram.com' }];
  await S.runChecksOnce();
  assert.equal(S.getStep(r.id).status, 'done');
  assert.equal(closed, 1);
  assert.equal(BR.signInWindowState().open, false);
  assert.deepEqual(await BR.signInCookies(), []);
  BR._setSignInLaunchForTests(null);
});

test('prepare failure and the existing signInHint strings', async () => {
  BR._setSignInLaunchForTests(async () => { throw new Error('Chrome is not installed where Nova expects it'); });
  const s = await S.raiseSignInStep('https://www.tiktok.com/@a/video/1');
  // a TikTok video is watched, but it is not a reel
  assert.equal(s.then, 'Then I watch it');
  const p = await S.prepareStep(s.id);
  assert.equal(p.status, 500);
  assert.match(p.error, /not installed/);
  BR._setSignInLaunchForTests(null);
  const raw = 'Instagram sent an empty media response';
  const url = 'https://www.instagram.com/reel/abc/';
  assert.match(WA.signInHint(url, raw), /only shows this post to a signed-in account/);
  assert.match(WA.signInHint(url, raw, { lent: true }), /refused this post even with Nova's sign-in/);
});

test('routes: list, open (404/409/200), dismiss', async () => {
  const app = express();
  app.use('/api', macStepsRouter());
  const server = http.createServer(app).listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const j = async (m, u) => { const r = await fetch(base + u, { method: m }); return [r.status, await r.json()]; };
  try {
    S.registerStepKind('plain', {});
    const s = await S.raiseStep(base_({ kind: 'plain', dedupeKey: 'r:1' }));
    assert.equal((await j('GET', '/portal/steps?status=waiting'))[1].steps.length, 1);
    assert.equal((await j('POST', '/portal/steps/ms_nope/open'))[0], 404);
    assert.equal((await j('POST', `/portal/steps/${s.id}/open`))[0], 200);
    assert.equal((await j('POST', `/portal/steps/${s.id}/dismiss`))[1].step.status, 'dismissed');
    assert.equal((await j('POST', `/portal/steps/${s.id}/open`))[0], 409);
    assert.equal((await j('POST', `/portal/steps/${s.id}/dismiss`))[0], 409);
    assert.equal((await j('POST', '/portal/steps/ms_nope/dismiss'))[0], 404);
  } finally { server.close(); }
});
function base_(o) { return { title: 'Do a thing', where: 'Here', then: 'Then', agent: 'nova', ...o }; }


// THE COST GUARD (review, 8 Dec): with the sign-in window closed, reading the
// cookie jar launches a whole Chrome on Nova's profile. It must not happen
// every tick: not in the first five minutes after the step was raised (the
// Watcher has just found the profile signed out), then once every five.
test('a closed window reads the profile at most every five minutes', async () => {
  // far from the real clock, so a window closed earlier in this file does not count as "just closed"
  let t = Date.now() + 365 * 24 * 3600_000;
  let launches = 0;
  S._setStepDepsForTests({ now: () => t, raiseAlert: async () => ({ id: 'al' }), markActed: async () => {}, profileCookies: async () => { launches += 1; return []; } });
  try {
    const s = await S.raiseStep({ kind: 'browser-sign-in', title: 'Sign in to X', where: 'In my browser, on your Mac.', agent: 'watcher', check: { type: 'browser-session', platform: 'x' }, dedupeKey: 'cost:x' });
    const check = S.CHECKS['browser-session'];
    assert.equal(BR.signInWindowState().open, false);
    for (let i = 0; i < 100; i += 1) { t += 2000; assert.equal(await check(s), false); }
    assert.equal(launches, 0, 'no Chrome in the first 200 s');
    t += 120_000; await check(s);
    assert.equal(launches, 1, 'one read once five minutes have passed');
    for (let i = 0; i < 50; i += 1) { t += 2000; await check(s); }
    assert.equal(launches, 1, 'and not again for five minutes');
    t += S.PROFILE_EVERY_MS; await check(s);
    assert.equal(launches, 2);
  } finally { S._setStepDepsForTests({}); S.stopStepWatch(); }
});
