// THE MAC PORTAL (lib/rfb.js, lib/macPortal.js, routes/portal.js) against a
// fake Mac screen (test/fixtures/fakeRfbServer.js): the ARD sign-in, the
// relay end to end with a real WebSocket doing the phone's side, view-only
// dropping input, tickets, the limits, the Keychain through an injected
// runner (never his real one), status, receipts with no secrets, and the
// routes. NOVA_DATA_DIR is set BEFORE any server import, every macOS
// command goes to the fake below, and no test dials port 5900.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-portal-'));
process.env.NOVA_DATA_DIR = dataDir;
delete process.env.NOVA_PORTAL_TARGET;

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import express from 'express';
import { WebSocket } from 'ws';
import { startFakeRfb, OAKLEY_GROUP_2 } from './fixtures/fakeRfbServer.js';

const R = await import('../lib/rfb.js');
const P = await import('../lib/macPortal.js');
const { portalRouter } = await import('../routes/portal.js');

const RECEIPTS = path.join(dataDir, 'portal', 'sessions.jsonl');
const CRED = { username: 'sample', password: 'sample-password' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (b, n) => Buffer.concat([Buffer.alloc(Math.max(0, n - b.length)), b]);

async function waitFor(fn, ms = 3000, what = 'the condition') {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(15);
  }
}

async function freePort() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

// ------------------------------------------------------- the fake Mac's tools
//
// Every command the portal runs goes through here. The Keychain is a list;
// ioreg answers in the shape this Mac really printed on 8 Dec (screen
// locked, idle ~21.6 h); caffeinate only records. Anything else throws, so a
// test can never fall through to a real command.

const NOT_FOUND = 'security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.';

const rootPlist = (locked) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
\t<key>IOConsoleLocked</key>
\t<${locked}/>
\t<key>IOConsoleUsers</key>
\t<array>
\t\t<dict>
${locked ? '\t\t\t<key>CGSSessionScreenIsLocked</key>\n\t\t\t<true/>\n\t\t\t<key>CGSSessionScreenLockedTime</key>\n\t\t\t<integer>1796601424</integer>\n' : ''}\t\t\t<key>kCGSSessionOnConsoleKey</key>
\t\t\t<true/>
\t\t\t<key>kCGSSessionUserIDKey</key>
\t\t\t<integer>501</integer>
\t\t\t<key>kCGSessionLoginDoneKey</key>
\t\t\t<true/>
\t\t</dict>
\t</array>
</dict>
</plist>
`;

// security -i reads a command line: double quotes group, backslash escapes
function splitSecurityLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  let escaped = false;
  let has = false;
  for (const ch of line.replace(/\n$/, '')) {
    if (escaped) { cur += ch; escaped = false; has = true; continue; }
    if (ch === '\\') { escaped = true; continue; }
    if (ch === '"') { quoted = !quoted; has = true; continue; }
    if (!quoted && /\s/.test(ch)) { if (has) { out.push(cur); cur = ''; has = false; } continue; }
    cur += ch;
    has = true;
  }
  if (has) out.push(cur);
  return out;
}

const printable = (b) => [...b].every((c) => c >= 0x20 && c <= 0x7e);

function fakeMac({ locked = true, idleNs = '77922063464000', addSucceeds = true, failIoreg = false } = {}) {
  const calls = [];
  const items = []; // { service, account, data }
  const miss = () => Object.assign(new Error('Command failed: /usr/bin/security'), { code: 44, stdout: '', stderr: `${NOT_FOUND}\n` });
  const flag = (args, f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
  async function run(file, args, opts = {}) {
    calls.push({ file, args: [...args], input: opts.input ?? null });
    if (file === '/usr/bin/caffeinate') return { stdout: '', stderr: '' };
    if (file === '/usr/sbin/ioreg') {
      if (failIoreg) throw Object.assign(new Error('Command failed: /usr/sbin/ioreg'), { code: 1, stderr: '' });
      if (args.includes('Root')) return { stdout: rootPlist(locked), stderr: '' };
      return { stdout: `+-o IOHIDSystem  <class IOHIDSystem, id 0x100000449>\n    | | |   "HIDIdleTime" = ${idleNs}\n`, stderr: '' };
    }
    if (file !== '/usr/bin/security') throw new Error(`the test runner was asked to run ${file}`);
    if (args[0] === '-i') {
      const words = splitSecurityLine(String(opts.input || ''));
      if (words[0] !== 'add-generic-password') throw new Error(`unexpected interactive command ${words[0]}`);
      if (addSucceeds) {
        const service = flag(words, '-s');
        const account = flag(words, '-a');
        const data = flag(words, '-X') != null ? Buffer.from(flag(words, '-X'), 'hex') : Buffer.from(flag(words, '-w') ?? '', 'utf8');
        const at = items.findIndex((x) => x.service === service && x.account === account);
        if (at >= 0) items.splice(at, 1);
        items.push({ service, account, data });
      }
      return { stdout: 'security> security> ', stderr: '' };
    }
    const service = flag(args, '-s');
    const account = flag(args, '-a');
    const hit = items.find((x) => x.service === service && (account == null || x.account === account));
    if (args[0] === 'find-generic-password') {
      if (!hit) throw miss();
      if (args.includes('-w')) return { stdout: `${printable(hit.data) ? hit.data.toString('latin1') : hit.data.toString('hex')}\n`, stderr: '' };
      const stdout = `keychain: "/Users/sample/Library/Keychains/login.keychain-db"\nversion: 512\nclass: "genp"\nattributes:\n    "acct"<blob>="${hit.account}"\n    "svce"<blob>="${hit.service}"\n`;
      const shown = printable(hit.data)
        ? `"${hit.data.toString('latin1').replace(/["\\]/g, (c) => `\\${c}`)}"`
        : `0x${hit.data.toString('hex').toUpperCase()}  "${[...hit.data].map((c) => (c >= 0x20 && c <= 0x7e ? String.fromCharCode(c) : `\\${c.toString(8).padStart(3, '0')}`)).join('')}"`;
      return { stdout, stderr: args.includes('-g') ? `password: ${shown}\n` : '' };
    }
    if (args[0] === 'delete-generic-password') {
      if (!hit) throw miss();
      items.splice(items.indexOf(hit), 1);
      return { stdout: '', stderr: '' };
    }
    throw new Error(`unexpected security command ${args[0]}`);
  }
  return { run, calls, items };
}

let mac = fakeMac();
P._setRunnerForTests(mac.run);
test.beforeEach(() => {
  mac = fakeMac();
  P._setRunnerForTests(mac.run);
  P._resetForTests();
  delete process.env.NOVA_PORTAL_TARGET;
});
test.after(async () => {
  P._resetForTests();
  await P._flushReceiptsForTests();
  await rm(dataDir, { recursive: true, force: true });
});

// ------------------------------------------------ the phone, as a test sees it

function phone(url) {
  const ws = new WebSocket(url);
  let buf = Buffer.alloc(0);
  let want = null;
  const settle = () => {
    if (!want || buf.length < want.n) return;
    const out = Buffer.from(buf.subarray(0, want.n));
    buf = buf.subarray(want.n);
    const w = want;
    want = null;
    clearTimeout(w.timer);
    w.resolve(out);
  };
  ws.on('message', (d) => { buf = Buffer.concat([buf, d]); settle(); });
  ws.on('error', () => {});
  const closed = new Promise((resolve) => ws.on('close', (code, reason) => resolve({ code, reason: reason.toString() })));
  const opened = new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('close', () => reject(new Error('closed before opening'))); });
  opened.catch(() => {});
  return {
    ws,
    closed,
    opened,
    read(n, ms = 4000) {
      return new Promise((resolve, reject) => {
        want = { n, resolve, timer: setTimeout(() => { want = null; reject(new Error(`timed out waiting for ${n} bytes (have ${buf.length})`)); }, ms) };
        settle();
      });
    },
    send(bytes) { ws.send(Buffer.from(bytes)); },
    close() { try { ws.terminate(); } catch { /* already gone */ } },
  };
}

// The phone's side of RFB 3.8 with security None, then ClientInit.
async function handshake(p, { shared = 1 } = {}) {
  await p.opened;
  assert.equal((await p.read(12)).toString('latin1'), 'RFB 003.008\n');
  p.send(Buffer.from('RFB 003.008\n'));
  assert.deepEqual([...await p.read(2)], [1, 1]);
  p.send([1]);
  assert.deepEqual([...await p.read(4)], [0, 0, 0, 0]);
  p.send([shared]);
  const head = await p.read(24);
  const name = (await p.read(head.readUInt32BE(20))).toString('utf8');
  return { width: head.readUInt16BE(0), height: head.readUInt16BE(2), bpp: head[4], name };
}

async function readFrame(p, width, height, bytes = 4) {
  const head = await p.read(4);
  assert.equal(head[0], 0, 'a FramebufferUpdate');
  assert.equal(head.readUInt16BE(2), 1, 'one rectangle');
  const rect = await p.read(12);
  assert.deepEqual([rect.readUInt16BE(4), rect.readUInt16BE(6), rect.readInt32BE(8)], [width, height, 0]);
  return p.read(width * height * bytes, 8000);
}

const pointer = (x, y, mask = 1) => { const b = Buffer.alloc(6); b[0] = 5; b[1] = mask; b.writeUInt16BE(x, 2); b.writeUInt16BE(y, 4); return b; };
const extPointer = (x, y, mask) => { const b = Buffer.alloc(7); b[0] = 5; b[1] = (mask & 0x7f) | 0x80; b.writeUInt16BE(x, 2); b.writeUInt16BE(y, 4); b[6] = (mask >> 7) & 0xff; return b; };
const key = (keysym, down = true) => { const b = Buffer.alloc(8); b[0] = 4; b[1] = down ? 1 : 0; b.writeUInt32BE(keysym, 4); return b; };
const cutText = (text) => { const t = Buffer.from(text, 'latin1'); const b = Buffer.alloc(8); b[0] = 6; b.writeInt32BE(t.length, 4); return Buffer.concat([b, t]); };
const extendedCut = (payload) => { const b = Buffer.alloc(8); b[0] = 6; b.writeInt32BE(-payload.length, 4); return Buffer.concat([b, payload]); };
const fbur = (incremental, w, h) => { const b = Buffer.alloc(10); b[0] = 3; b[1] = incremental ? 1 : 0; b.writeUInt16BE(w, 6); b.writeUInt16BE(h, 8); return b; };
const setEncodings = (list) => { const b = Buffer.alloc(4 + 4 * list.length); b[0] = 2; b.writeUInt16BE(list.length, 2); list.forEach((e, i) => b.writeInt32BE(e, 4 + i * 4)); return b; };
// noVNC's own: 32 bpp, depth 24, little-endian, true colour, red at 0, green 8, blue 16
const setPixelFormat = (shifts = [0, 8, 16]) => Buffer.from([0, 0, 0, 0, 32, 24, 0, 1, 0, 255, 0, 255, 0, 255, ...shifts, 0, 0, 0]);
const xvp = (op) => Buffer.from([250, 0, 1, op]);
const setDesktopSize = (w, h) => { const b = Buffer.alloc(24); b[0] = 251; b.writeUInt16BE(w, 2); b.writeUInt16BE(h, 4); b[6] = 1; b.writeUInt16BE(w, 16); b.writeUInt16BE(h, 18); return b; };
const qemuKey = (keysym, keycode) => { const b = Buffer.alloc(12); b[0] = 255; b.writeUInt16BE(1, 2); b.writeUInt32BE(keysym, 4); b.writeUInt32BE(keycode, 8); return b; };
const fence = (payload) => { const b = Buffer.alloc(9); b[0] = 248; b.writeUInt32BE(0x80000003, 4); b[8] = payload.length; return Buffer.concat([b, payload]); };
const continuous = () => Buffer.from([150, 1, 0, 0, 0, 0, 0, 64, 0, 48]);

function upgradeStatus(url) {
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    ws.on('unexpected-response', (req, res) => { resolve(res.statusCode); req.destroy(); });
    ws.on('open', () => { resolve(101); ws.terminate(); });
    ws.on('error', () => {});
  });
}

// A fake Mac screen, the relay on a fresh http.Server, and phones to open.
async function world(t, { fake: fakeOpts = {}, limits, target, useEnv = false } = {}) {
  const fake = await startFakeRfb(fakeOpts);
  const server = http.createServer((req, res) => { res.statusCode = 404; res.end(); });
  const conns = new Set();
  server.on('connection', (s) => { conns.add(s); s.on('close', () => conns.delete(s)); });
  const detach = P.attachPortalSocket(server, useEnv ? { limits } : { target: target ?? `127.0.0.1:${fake.port}`, limits });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const phones = [];
  const urlFor = (ticket) => `ws://127.0.0.1:${port}${P.SOCKET_PATH}?ticket=${ticket}`;
  const track = (p) => { phones.push(p); return p; };
  const open = (ticketOpts = {}) => {
    const { ticket } = P.issueTicket({ credential: CRED, ...ticketOpts });
    return track(phone(urlFor(ticket)));
  };
  t.after(async () => {
    P._resetForTests();
    for (const p of phones) p.close();
    detach();
    await fake.close();
    for (const s of conns) s.destroy();
    await new Promise((r) => server.close(() => r()));
  });
  return { fake, server, port, urlFor, open, track };
}

const statusProbe = (r) => async () => r;

// ------------------------------------------------------------------- rfb.js

test('the fake speaks the real RFC 2409 Oakley Group 2 prime', () => {
  assert.ok(OAKLEY_GROUP_2.equals(crypto.getDiffieHellman('modp2').getPrime()));
});

test('probeRfb: refused when nothing listens, the offer when something does, the reason for an empty offer', async (t) => {
  assert.deepEqual(await R.probeRfb({ port: await freePort() }), { listening: false, error: 'refused' });
  const fake = await startFakeRfb();
  t.after(() => fake.close());
  assert.deepEqual(await R.probeRfb({ port: fake.port }), { listening: true, version: '003.889', securityTypes: [30, 33] });
  assert.deepEqual(fake.signIns, [], 'a probe never signs in');
  const empty = await startFakeRfb({ types: [] });
  t.after(() => empty.close());
  assert.deepEqual(await R.probeRfb({ port: empty.port }), { listening: true, version: '003.889', securityTypes: [], error: 'No security types are available' });
});

test('probeRfb: a silent port times out and a non-RFB port is said to be so', async (t) => {
  const silent = net.createServer(() => {});
  const chatty = net.createServer((s) => s.end('HTTP/1.1 400\r\n'));
  for (const s of [silent, chatty]) await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(() => { silent.close(); chatty.close(); });
  assert.deepEqual(await R.probeRfb({ port: silent.address().port, timeoutMs: 150 }), { listening: false, error: 'timeout' });
  assert.deepEqual(await R.probeRfb({ port: chatty.address().port }), { listening: false, error: 'protocol' });
});

test('ardCredentials builds the block noVNC builds: name at 0, password at 64, NUL-ended, under MD5 of the padded secret', () => {
  const mac = crypto.createDiffieHellman(OAKLEY_GROUP_2, Buffer.from([2]));
  const serverPublic = pad(mac.generateKeys(), 128);
  const password = 'x'.repeat(63);
  const { ciphertext, clientPublic } = R.ardCredentials({ generator: Buffer.from([0, 2]), prime: OAKLEY_GROUP_2, serverPublic, username: 'sample', password });
  assert.equal(ciphertext.length, 128);
  assert.equal(clientPublic.length, 128);
  const key = crypto.createHash('md5').update(pad(mac.computeSecret(clientPublic), 128)).digest();
  const d = crypto.createDecipheriv('aes-128-ecb', key, null);
  d.setAutoPadding(false);
  const block = Buffer.concat([d.update(ciphertext), d.final()]);
  assert.equal(block.subarray(0, 6).toString(), 'sample');
  assert.equal(block[6], 0);
  assert.equal(block.subarray(64, 127).toString(), password);
  assert.equal(block[127], 0);
});

test('connectAuthenticated signs in with ARD (a UTF-8 password too) and hands back a paused, working socket', async (t) => {
  const fake = await startFakeRfb({ password: 'pässwörd€ with spaces' });
  t.after(() => fake.close());
  const c = await R.connectAuthenticated({ port: fake.port, username: 'sample', password: 'pässwörd€ with spaces' });
  t.after(() => c.socket.destroy());
  assert.equal(c.securityType, 30);
  assert.equal(c.serverVersion, '003.889');
  assert.equal(c.leftover.length, 0);
  assert.deepEqual(fake.signIns, [{ username: 'sample', ok: true }]);
  let got = Buffer.alloc(0);
  c.socket.on('data', (d) => { got = Buffer.concat([got, d]); });
  c.socket.write(Buffer.from([1]));
  c.socket.resume();
  await waitFor(() => got.length >= 34, 2000, 'the ServerInit');
  assert.equal(got.subarray(24, 34).toString(), 'Sample Mac');
});

test('connectAuthenticated: a wrong password is "refused" with Apple\'s reason, and the password is nowhere in the error', async (t) => {
  const fake = await startFakeRfb();
  t.after(() => fake.close());
  await assert.rejects(R.connectAuthenticated({ port: fake.port, username: 'sample', password: 'n0t-the-one' }), (e) => {
    assert.equal(e.code, 'refused');
    assert.equal(e.stage, 'auth');
    assert.equal(e.reason, 'Authentication failed');
    assert.ok(!`${e.message} ${e.stack} ${JSON.stringify(e)}`.includes('n0t-the-one'));
    return true;
  });
});

test('connectAuthenticated: no type 30, sharing off, silence, not RFB, an empty offer, an impossible password', async (t) => {
  const noArd = await startFakeRfb({ types: [33, 2] });
  const empty = await startFakeRfb({ types: [] });
  const fake = await startFakeRfb();
  const silent = net.createServer(() => {});
  const chatty = net.createServer((s) => s.end('HELLO WORLD!'));
  for (const s of [silent, chatty]) await new Promise((r) => s.listen(0, '127.0.0.1', r));
  t.after(async () => { await Promise.all([noArd.close(), empty.close(), fake.close()]); silent.close(); chatty.close(); });
  const code = async (args) => {
    try { await R.connectAuthenticated({ username: 'sample', password: 'sample-password', ...args }); return 'resolved'; } catch (e) { return e; }
  };
  const a = await code({ port: noArd.port });
  assert.equal(a.code, 'no-supported-auth');
  assert.deepEqual(a.offered, [33, 2]);
  assert.equal((await code({ port: await freePort() })).code, 'sharing-off');
  assert.equal((await code({ port: silent.address().port, timeoutMs: 200 })).code, 'timeout');
  assert.equal((await code({ port: chatty.address().port })).code, 'protocol');
  const e = await code({ port: empty.port });
  assert.equal(e.code, 'refused');
  assert.equal(e.stage, 'connect');
  assert.equal(e.reason, 'No security types are available');
  const long = await code({ port: fake.port, password: 'p'.repeat(64) });
  assert.equal(long.code, 'refused');
  assert.equal(long.stage, 'input');
  assert.equal(fake.accepted(), 0, 'an impossible password never dials');
});

test('the message parser cuts whole messages from split, batched and ragged chunks', () => {
  const msgs = [
    setPixelFormat(), setEncodings([7, 0, -223]), fbur(true, 64, 48), key(0x61), pointer(3, 4), extPointer(3, 4, 0x81),
    cutText('hello'), extendedCut(Buffer.from([0, 0, 0, 1])), continuous(), qemuKey(0x61, 30), fence(Buffer.from('abcd')),
    setDesktopSize(800, 600), xvp(2),
  ];
  const all = Buffer.concat(msgs);
  const run = (chunks) => {
    const p = R.createClientMessageParser();
    const out = [];
    for (const c of chunks) out.push(...p.push(c));
    return { out, p };
  };
  const ragged = [];
  for (let i = 0, k = 1; i < all.length; k = ((k * 7 + 3) % 23) + 1) { ragged.push(all.subarray(i, i + k)); i += k; }
  const batch = run([all]);
  for (const { out, p } of [run([...all].map((b) => Buffer.from([b]))), batch, run(ragged)]) {
    assert.deepEqual(out.map((m) => [m.type, m.bytes.length]), msgs.map((m) => [m[0], m.length]));
    assert.ok(Buffer.concat(out.map((m) => m.bytes)).equals(all));
    assert.equal(p.unparsed, false);
    assert.equal(p.buffered, 0);
  }
  assert.deepEqual(batch.out.map((m) => [m.name, m.input, m.acts]), [
    ['SetPixelFormat', false, false], ['SetEncodings', false, false], ['FramebufferUpdateRequest', false, false],
    ['KeyEvent', true, true], ['PointerEvent', true, true], ['PointerEvent', true, true],
    ['ClientCutText', true, true], ['ClientCutText', true, true], ['EnableContinuousUpdates', false, false],
    ['QEMUExtendedKeyEvent', true, true], ['ClientFence', false, false], ['SetDesktopSize', false, true], ['xvp', false, true],
  ]);
});

test('an unknown message switches the parser to unparsed for good; odd lengths do too', () => {
  const p = R.createClientMessageParser();
  const out = p.push(Buffer.concat([pointer(1, 1), Buffer.from([99, 1, 2]), key(0x61)]));
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'PointerEvent');
  assert.equal(out[1].unparsed, true);
  assert.equal(out[1].input, true);
  assert.equal(out[1].bytes.length, 3 + 8);
  assert.equal(p.unparsed, true);
  const later = p.push(pointer(2, 2));
  assert.equal(later.length, 1);
  assert.equal(later[0].unparsed, true);
  const bigCut = Buffer.alloc(8);
  bigCut[0] = 6;
  bigCut.writeInt32BE(R.MAX_CUT_TEXT + 1, 4);
  for (const odd of [Buffer.from([255, 1, 0, 0]), fence(Buffer.alloc(65)), bigCut, Buffer.from([1])]) {
    assert.equal(R.createClientMessageParser().push(odd)[0].unparsed, true, `type ${odd[0]}`);
  }
});

// ------------------------------------------------------------- tickets, target

test('a ticket is one use and 30 seconds, and hands over its in-memory password once', () => {
  const now = Date.now();
  const { ticket, expiresInMs } = P.issueTicket({ credential: { username: 'sample', password: 'pw' }, now });
  assert.equal(expiresInMs, 30_000);
  assert.match(ticket, /^[0-9a-f]{64}$/);
  assert.deepEqual(P.redeemTicket(ticket, { now: now + 29_999 }).credential, { username: 'sample', password: 'pw' });
  assert.equal(P.redeemTicket(ticket, { now: now + 1 }), null, 'used');
  const late = P.issueTicket({ now });
  assert.equal(P.redeemTicket(late.ticket, { now: now + 30_001 }), null, 'expired');
  assert.equal(P.redeemTicket(late.ticket, { now }), null, 'and gone after the late try');
  for (const bad of [undefined, null, '', 'nope', 'A'.repeat(64)]) assert.equal(P.redeemTicket(bad), null);
  const labelled = P.issueTicket({ device: 'iPhone\nInjected', stepId: '  step-4  ', viewOnly: 'yes', now });
  const e = P.redeemTicket(labelled.ticket, { now });
  assert.equal(e.device, null);
  assert.equal(e.stepId, 'step-4');
  assert.equal(e.viewOnly, false);
  assert.equal(e.credential, null);
});

test('the portal only dials this Mac: NOVA_PORTAL_TARGET must be 127.0.0.1 or localhost', () => {
  for (const bad of ['10.0.0.5:5900', 'example.com:5900', '127.0.0.2:5900', '127.0.0.1.example.com', '[::1]:5900', '127.0.0.1:0', '127.0.0.1:70000', 'http://127.0.0.1:5900', '0.0.0.0', { host: '192.168.1.2', port: 5900 }]) {
    assert.throws(() => P.portalTarget(bad), (e) => e.code === 'bad-target', JSON.stringify(bad));
  }
  assert.deepEqual(P.portalTarget(), { host: '127.0.0.1', port: 5900 });
  assert.deepEqual(P.portalTarget('127.0.0.1:5901'), { host: '127.0.0.1', port: 5901 });
  assert.deepEqual(P.portalTarget('localhost:5902'), { host: '127.0.0.1', port: 5902 });
  assert.deepEqual(P.portalTarget('LOCALHOST'), { host: '127.0.0.1', port: 5900 });
  process.env.NOVA_PORTAL_TARGET = '127.0.0.1:5999';
  try { assert.deepEqual(P.portalTarget(), { host: '127.0.0.1', port: 5999 }); } finally { delete process.env.NOVA_PORTAL_TARGET; }
});

// ---------------------------------------------------------------- the relay

test('the relay: the phone sees plain RFB 3.8, the Mac gets the click and the key, the display wakes once', async (t) => {
  const w = await world(t);
  const p = w.open({ device: 'iPhone', stepId: 'step-2' });
  assert.deepEqual(await handshake(p), { width: 64, height: 48, bpp: 32, name: 'Sample Mac' });
  p.send(Buffer.concat([setEncodings([0]), fbur(false, 64, 48)]));
  // the Mac's own format first: little-endian, red at 16, so B G R 0
  assert.deepEqual([...(await readFrame(p, 64, 48)).subarray(0, 4)], [0xdb, 0x6f, 0x2a, 0]);
  // noVNC's format: red at 0, so R G B 0
  p.send(Buffer.concat([setPixelFormat(), fbur(false, 64, 48)]));
  assert.deepEqual([...(await readFrame(p, 64, 48)).subarray(0, 4)], [0x2a, 0x6f, 0xdb, 0]);
  p.send(pointer(10, 20, 1));
  p.send(key(0x61));
  await waitFor(() => w.fake.events.length >= 2, 3000, 'the Mac to get two inputs');
  assert.deepEqual(w.fake.events, [{ type: 'pointer', mask: 1, x: 10, y: 20 }, { type: 'key', down: true, keysym: 0x61 }]);
  assert.deepEqual(w.fake.inits, [1]);
  assert.deepEqual(mac.calls.filter((c) => c.file === '/usr/bin/caffeinate').map((c) => c.args), [['-u', '-t', '2']]);
  const status = await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: true, version: '003.889', securityTypes: [30, 33] }) });
  assert.equal(status.session.open, true);
  assert.match(status.session.since, /^\d{4}-\d{2}-\d{2}T/);
  p.ws.close(1000);
  const [r] = await waitFor(() => { const s = P.readSessions(); return s.length && s[0].endedBy ? s : null; }, 3000, 'the receipt');
  assert.equal(r.endedBy, 'him');
  assert.equal(r.code, 1000);
  assert.equal(r.viewOnly, false);
  assert.equal(r.device, 'iPhone');
  assert.equal(r.stepId, 'step-2');
  assert.equal(r.clicks, 1);
  assert.equal(r.dropped, 0);
  assert.ok(r.bytesToPhone > 2 * 64 * 48 * 4);
  assert.ok(r.bytesToMac > 0);
});

test('view-only: input, clipboard, power and resize are dropped, the screen still arrives, nobody is pushed off', async (t) => {
  const w = await world(t);
  const p = w.open({ viewOnly: true, device: 'iPhone' });
  await handshake(p, { shared: 0 }); // it asks for exclusive; the relay asks the Mac to share
  p.send(Buffer.concat([pointer(5, 5), key(0x61), cutText('his clipboard'), qemuKey(0x61, 30), xvp(2), setDesktopSize(800, 600), fbur(false, 64, 48)]));
  // the frame answers a request sent AFTER the dropped ones: had any been
  // forwarded, the Mac would have recorded it before answering
  await readFrame(p, 64, 48);
  assert.deepEqual(w.fake.events, []);
  assert.deepEqual(w.fake.inits, [1]);
  assert.equal(mac.calls.some((c) => c.file === '/usr/bin/caffeinate'), false, 'a view never wakes the display');
  p.ws.close(1000);
  const [r] = await waitFor(() => { const s = P.readSessions(); return s.length && s[0].viewOnly ? s : null; }, 3000, 'the receipt');
  assert.equal(r.viewOnly, true);
  assert.equal(r.dropped, 6);
  assert.equal(r.clicks, 0);
});

test('view-only: bytes it cannot parse close it (4400) instead of reaching the Mac', async (t) => {
  const w = await world(t);
  const p = w.open({ viewOnly: true });
  await handshake(p);
  p.send([99, 1, 2, 3]);
  assert.deepEqual(await p.closed, { code: 4400, reason: 'A view cannot send that, so it closed' });
  assert.deepEqual(w.fake.events, []);
});

test('an empty frame before ClientInit changes nothing: the view still opens', async (t) => {
  const w = await world(t);
  const p = w.open({ viewOnly: true });
  await p.opened;
  await p.read(12);
  p.send(Buffer.from('RFB 003.008\n'));
  await p.read(2);
  p.send([1]);
  await p.read(4);
  p.send(Buffer.alloc(0));
  p.send([1]); // ClientInit
  const head = await p.read(24);
  assert.equal(head.readUInt16BE(0), 64);
  assert.equal((await p.read(head.readUInt32BE(20))).toString(), 'Sample Mac');
});

test('controlling: unparsed bytes are forwarded as input; the Mac hanging up closes the phone (4503)', async (t) => {
  const w = await world(t);
  const p = w.open();
  await handshake(p);
  p.send([99, 1, 2, 3]); // the fake, like a real server, hangs up on a type it does not know
  assert.deepEqual(await p.closed, { code: 4503, reason: 'Your Mac ended the session' });
  const [r] = await waitFor(() => { const s = P.readSessions(); return s.length && s[0].endedBy === 'mac' ? s : null; }, 3000, 'the receipt');
  assert.equal(r.clicks, 0);
});

test('the Mac ending the session (Screen Sharing off, the Mac asleep) closes the phone with 4503', async (t) => {
  const w = await world(t);
  const p = w.open();
  await handshake(p);
  w.fake.kick();
  assert.deepEqual(await p.closed, { code: 4503, reason: 'Your Mac ended the session' });
});

test('a second controlling session closes the first with 4409, and the second drives the Mac', async (t) => {
  const w = await world(t);
  const a = w.open({ device: 'iPad' });
  await handshake(a);
  const b = w.open({ device: 'iPhone' });
  await handshake(b);
  assert.deepEqual(await a.closed, { code: 4409, reason: 'Opened on another device' });
  b.send(pointer(1, 2));
  await waitFor(() => w.fake.events.length === 1, 3000, 'the second session to drive');
  const ended = await waitFor(() => P.readSessions().find((r) => r.endedBy === 'replaced'), 3000, 'the receipt');
  assert.equal(ended.device, 'iPad');
});

test('at most two live views: a third closes the oldest (4409)', async (t) => {
  const w = await world(t);
  const v1 = w.open({ viewOnly: true });
  await handshake(v1);
  const v2 = w.open({ viewOnly: true });
  await handshake(v2);
  const v3 = w.open({ viewOnly: true });
  await handshake(v3);
  assert.deepEqual(await v1.closed, { code: 4409, reason: 'A newer live view took its place' });
  const s = await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: false, error: 'refused' }) });
  assert.deepEqual(s.session, { open: false, since: null, viewOnlyCount: 2 });
});

test('the socket: a missing, wrong, used or voided ticket gets 401; another path is left to its owner, or 404', async (t) => {
  const w = await world(t);
  for (const q of ['', '?ticket=', `?ticket=${'0'.repeat(64)}`]) {
    assert.equal(await upgradeStatus(`ws://127.0.0.1:${w.port}${P.SOCKET_PATH}${q}`), 401, q);
  }
  const { ticket } = P.issueTicket({ credential: CRED });
  const p = w.track(phone(w.urlFor(ticket)));
  await handshake(p);
  assert.equal(await upgradeStatus(w.urlFor(ticket)), 401, 'used');
  assert.equal(await upgradeStatus(`ws://127.0.0.1:${w.port}/api/portal/socket/?ticket=x`), 404, 'not exactly the path');
  assert.equal(await upgradeStatus(`ws://127.0.0.1:${w.port}/api/other`), 404, 'nobody owns it');
  const other = (req, socket) => {
    if (req.url === '/api/other') socket.end("HTTP/1.1 418 I'm a teapot\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  };
  w.server.on('upgrade', other);
  t.after(() => w.server.off('upgrade', other));
  assert.equal(await upgradeStatus(`ws://127.0.0.1:${w.port}/api/other`), 418, 'its owner answers');
});

test('no password anywhere: the socket closes with 4401 and asks for it once', async (t) => {
  const w = await world(t);
  const p = w.open({ credential: null });
  assert.deepEqual(await p.closed, { code: 4401, reason: "Nova needs your Mac's password once" });
  assert.equal(w.fake.accepted(), 0, 'nothing dialled');
  const r = await waitFor(() => P.readSessions().find((x) => x.code === 4401), 3000, 'the receipt');
  assert.equal(r.endedBy, 'error');
});

test('a remembered password opens the session from the Keychain', async (t) => {
  const w = await world(t);
  await P.rememberCredential(CRED);
  const p = w.open({ credential: null });
  await handshake(p);
  assert.deepEqual(w.fake.signIns, [{ username: 'sample', ok: true }]);
});

test('the Mac says no, Screen Sharing is off, or the target is not this Mac: each closes with its own code', async (t) => {
  const w = await world(t);
  const wrong = w.open({ credential: { username: 'sample', password: 'not-it' } });
  assert.deepEqual(await wrong.closed, { code: 4401, reason: 'Your Mac did not accept that password' });

  const off = await world(t, { target: `127.0.0.1:${await freePort()}` });
  const p = off.open();
  assert.deepEqual(await p.closed, { code: 4404, reason: 'Screen Sharing is off on your Mac' });

  process.env.NOVA_PORTAL_TARGET = '10.0.0.5:5900';
  t.after(() => { delete process.env.NOVA_PORTAL_TARGET; });
  const away = await world(t, { useEnv: true });
  const q = away.open();
  assert.deepEqual(await q.closed, { code: 4403, reason: 'The portal only opens this Mac' });
  assert.equal(away.fake.accepted(), 0);
  const s = await P.portalStatus({ exec: mac.run, probe: async () => { throw new Error('must not probe'); } });
  assert.equal(s.sharing, 'unknown');
  assert.match(s.sharingError, /only opens this Mac/);
});

test('the phone must speak RFB 3.8 and choose None; text frames and silence close it', async (t) => {
  const w = await world(t, { limits: { handshakeMs: 400 } });
  const a = w.open();
  await a.opened;
  await a.read(12);
  a.send(Buffer.from('RFB 003.003\n'));
  assert.equal((await a.closed).code, 4400);
  const b = w.open();
  await b.opened;
  await b.read(12);
  b.send(Buffer.from('RFB 003.008\n'));
  await b.read(2);
  b.send([2]);
  assert.equal((await b.closed).code, 4400);
  const c = w.open();
  await c.opened;
  await c.read(12);
  c.ws.send('RFB 003.008\n');
  assert.equal((await c.closed).code, 4400);
  const d = w.open();
  assert.deepEqual(await d.closed, { code: 4408, reason: 'The viewer did not answer in time' });
});

test('a controlling session stays open while he acts, and closes after the quiet limit (4408)', async (t) => {
  const w = await world(t, { limits: { idleMs: 600 } });
  const p = w.open();
  await handshake(p);
  for (let i = 0; i < 12; i++) { p.send(pointer(i, i)); await sleep(100); } // twice the limit, never quiet for long
  assert.equal(p.ws.readyState, WebSocket.OPEN);
  assert.deepEqual(await p.closed, { code: 4408, reason: 'Closed after 10 quiet minutes' });
  const r = await waitFor(() => P.readSessions().find((x) => x.endedBy === 'idle'), 3000, 'the receipt');
  assert.equal(r.clicks, 1, 'twelve moves with the button held are one click');
});

test('the hard caps: a controlling session at its hour (4410), a live view at its 90 seconds (4410)', async (t) => {
  const w = await world(t, { limits: { capMs: 300, viewOnlyMs: 300 } });
  const p = w.open();
  await handshake(p);
  const v = w.open({ viewOnly: true });
  await handshake(v);
  p.send(pointer(1, 1)); // input does not extend the cap
  assert.deepEqual(await p.closed, { code: 4410, reason: 'An hour is the limit; open it again' });
  assert.deepEqual(await v.closed, { code: 4410, reason: 'A live view lasts 90 seconds' });
  await waitFor(() => P.readSessions().filter((r) => r.endedBy === 'cap').length === 2, 3000, 'two cap receipts');
});

test('closePortal closes every session (4000) and voids unused tickets', async (t) => {
  const w = await world(t);
  const a = w.open();
  await handshake(a);
  const v = w.open({ viewOnly: true });
  await handshake(v);
  const { ticket } = P.issueTicket({ credential: CRED });
  assert.equal(P.closePortal(), 2);
  assert.deepEqual(await a.closed, { code: 4000, reason: 'Closed from Nova' });
  assert.deepEqual(await v.closed, { code: 4000, reason: 'Closed from Nova' });
  assert.equal(await upgradeStatus(w.urlFor(ticket)), 401);
});

test('a slow phone pauses the Mac, and every frame still arrives once it reads again', async (t) => {
  const w = await world(t, { fake: { width: 640, height: 480 } });
  const p = w.open();
  await handshake(p);
  p.ws.pause();
  for (let i = 0; i < 6; i++) p.ws.send(fbur(false, 640, 480)); // ~7 MB of screen for a phone not reading
  await sleep(300);
  p.ws.resume();
  for (let i = 0; i < 6; i++) await readFrame(p, 640, 480);
});

test('no secret reaches a receipt or a log line', async (t) => {
  const logs = [];
  const orig = { log: console.log, error: console.error };
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));
  t.after(() => { console.log = orig.log; console.error = orig.error; });
  const w = await world(t, { fake: { password: 'Tr1cky-Secret' } });
  const good = P.issueTicket({ credential: { username: 'sample', password: 'Tr1cky-Secret' }, device: 'iPhone' });
  const bad = P.issueTicket({ credential: { username: 'sample', password: 'Wr0ng-Secret' } });
  const p = w.track(phone(w.urlFor(good.ticket)));
  await handshake(p);
  p.send(Buffer.concat([pointer(1, 1), cutText('clipboard words')]));
  await waitFor(() => w.fake.events.length === 2, 3000, 'the inputs');
  p.ws.close(1000);
  const q = w.track(phone(w.urlFor(bad.ticket)));
  assert.equal((await q.closed).code, 4401);
  await waitFor(() => P.readSessions().filter((r) => r.code === 1000 || r.code === 4401).length >= 2, 3000, 'both receipts');
  await P._flushReceiptsForTests();
  const raw = await readFile(RECEIPTS, 'utf8');
  for (const secret of ['Tr1cky-Secret', 'Wr0ng-Secret', good.ticket, bad.ticket, 'clipboard words']) {
    assert.ok(!raw.includes(secret), `receipts hold ${secret}`);
    assert.ok(!logs.join('\n').includes(secret), `logs hold ${secret}`);
  }
  assert.deepEqual(Object.keys(P.readSessions()[0]).sort(), ['bytesToMac', 'bytesToPhone', 'clicks', 'code', 'device', 'dropped', 'endedAt', 'endedBy', 'id', 'startedAt', 'stepId', 'viewOnly']);
});

test('receipts: one JSON line per session, the newest first, the last 500 kept', async () => {
  await P._flushReceiptsForTests();
  for (let i = 0; i < 505; i++) P.writeReceipt({ id: `r${i}`, endedBy: 'him' });
  await P._flushReceiptsForTests();
  const lines = (await readFile(RECEIPTS, 'utf8')).trim().split('\n');
  assert.equal(lines.length, 500);
  assert.equal(JSON.parse(lines[0]).id, 'r5');
  assert.deepEqual(P.readSessions({ limit: 3 }).map((r) => r.id), ['r504', 'r503', 'r502']);
  assert.equal(P.readSessions().length, 20);
  assert.equal(P.readSessions({ limit: 'lots' }).length, 20);
});

// ------------------------------------------------------------------ Keychain

test('Keychain: the password reaches security on stdin as hex, never argv, and is proven by reading it back', async () => {
  const pw = 'p@ss "quoted" \\ back slash ünï €';
  const hex = Buffer.from(pw, 'utf8').toString('hex');
  assert.deepEqual(await P.rememberCredential({ username: 'sample', password: pw }), { remembered: true });
  for (const c of mac.calls) {
    assert.ok(!c.args.some((a) => a.includes(pw) || a.includes(hex) || a.includes('ünï')), `argv of ${c.args[0]}`);
  }
  const add = mac.calls.find((c) => c.args[0] === '-i');
  assert.equal(add.file, '/usr/bin/security');
  assert.match(add.input, /^add-generic-password -U -s "Nova Portal" -a "sample" /);
  assert.ok(add.input.includes(` -X ${hex}\n`));
  assert.ok(!add.input.includes(pw));
  assert.deepEqual(await P.readCredential(), { username: 'sample', password: pw }, 'the hex form read back');
  // a printable one with quotes and backslashes comes back exactly (read with -w, not the escaped -g line)
  const plain = 'a"b\\c d';
  await P.rememberCredential({ username: 'Hayden Sample', password: plain });
  assert.equal(mac.items.length, 1, 'one item, never two');
  assert.deepEqual(await P.readCredential(), { username: 'Hayden Sample', password: plain });
  assert.equal(await P.hasCredential(), true);
  assert.deepEqual(await P.forgetCredential(), { removed: 1 });
  assert.equal(await P.hasCredential(), false);
  assert.equal(await P.readCredential(), null);
  assert.deepEqual(await P.forgetCredential(), { removed: 0 });
});

test('Keychain: a write that does not land is said plainly, and an error never carries the password', async () => {
  const lossy = fakeMac({ addSucceeds: false });
  await assert.rejects(P.rememberCredential(CRED, { exec: lossy.run }), /did not keep it exactly/);
  assert.equal(lossy.items.length, 0);
  const hex = Buffer.from(CRED.password).toString('hex');
  const loud = async (file, args, opts) => {
    if (args[0] === '-i') throw Object.assign(new Error('Command failed: /usr/bin/security -i'), { code: 1, stderr: `security> add-generic-password: bad data ${hex} ${CRED.password}\n` });
    return mac.run(file, args, opts);
  };
  await assert.rejects(P.rememberCredential(CRED, { exec: loud }), (e) => {
    assert.match(e.message, /did not keep it/);
    assert.ok(!e.message.includes(hex) && !e.message.includes(CRED.password), e.message);
    return true;
  });
  await assert.rejects(P.rememberCredential({ username: 'sample', password: '' }), /1 to 63 bytes/);
  assert.equal(mac.calls.filter((c) => c.args[0] === '-i').length, 0, 'an invalid one never reaches security');
});

test('validateCredential says what is wrong in his words', () => {
  assert.equal(P.validateCredential(CRED), null);
  assert.match(P.validateCredential({ username: 'sample' }), /both needed/);
  assert.match(P.validateCredential({ username: '', password: 'x' }), /account name/);
  assert.match(P.validateCredential({ username: ' sample', password: 'x' }), /no spaces at either end/);
  assert.match(P.validateCredential({ username: 'sam\nple', password: 'x' }), /cannot carry/);
  assert.match(P.validateCredential({ username: 'sample', password: 'é'.repeat(32) }), /1 to 63 bytes/);
  assert.match(P.validateCredential({ username: 'sample', password: 'a\u0000b' }), /cannot carry/);
  assert.equal(P.validateCredential({ username: 'sample', password: 'x'.repeat(63) }), null);
});

// -------------------------------------------------------------------- status

test('status: sharing on, off or unknown; the sign-in offered; locked and idle from ioreg; remembered', async () => {
  const on = await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: true, version: '003.889', securityTypes: [30, 33] }) });
  assert.deepEqual(on, {
    sharing: 'on', sharingError: null, securityTypes: [30, 33], canSignIn: true, locked: true, idleSeconds: 77922,
    remembered: false, account: on.account, session: { open: false, since: null, viewOnlyCount: 0 },
  });
  const off = await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: false, error: 'refused' }) });
  assert.equal(off.sharing, 'off');
  assert.equal(off.sharingError, 'refused');
  assert.equal(off.canSignIn, false);
  assert.equal((await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: false, error: 'timeout' }) })).sharing, 'unknown');
  const apple = await P.portalStatus({ exec: mac.run, probe: statusProbe({ listening: true, version: '003.889', securityTypes: [33, 36] }) });
  assert.equal(apple.canSignIn, false);
  await P.rememberCredential(CRED);
  const unlocked = fakeMac({ locked: false, idleNs: '1500000000' });
  unlocked.items.push(...mac.items);
  const u = await P.portalStatus({ exec: unlocked.run, probe: statusProbe({ listening: false, error: 'refused' }) });
  assert.equal(u.locked, false);
  assert.equal(u.idleSeconds, 1);
  assert.equal(u.remembered, true);
  const broken = await P.portalStatus({ exec: fakeMac({ failIoreg: true }).run, probe: statusProbe({ listening: false, error: 'refused' }) });
  assert.equal(broken.locked, null);
  assert.equal(broken.idleSeconds, null);
});

test('status probes the same target the relay dials (a fake here, never 5900)', async (t) => {
  const fake = await startFakeRfb();
  t.after(() => fake.close());
  process.env.NOVA_PORTAL_TARGET = `127.0.0.1:${fake.port}`;
  t.after(() => { delete process.env.NOVA_PORTAL_TARGET; });
  const s = await P.portalStatus({ exec: mac.run });
  assert.equal(s.sharing, 'on');
  assert.deepEqual(s.securityTypes, [30, 33]);
  assert.equal(s.canSignIn, true);
  assert.deepEqual(fake.signIns, []);
});

test('parseLocked and parseIdleSeconds read what this Mac prints', () => {
  assert.equal(P.parseLocked(rootPlist(true)), true);
  assert.equal(P.parseLocked(rootPlist(false)), false);
  // the login window after a restart: no user session, the console locked
  assert.equal(P.parseLocked('<plist version="1.0"><dict><key>IOConsoleLocked</key>\n\t<true/></dict></plist>'), true);
  assert.equal(P.parseLocked('<plist version="1.0"><dict></dict></plist>'), false);
  assert.equal(P.parseLocked('ioreg: error'), null);
  assert.equal(P.parseIdleSeconds('    | | |   "HIDIdleTime" = 77922063464000'), 77922);
  assert.equal(P.parseIdleSeconds('"HIDIdleTime" = 999999999'), 0);
  assert.equal(P.parseIdleSeconds('nothing here'), null);
});

// -------------------------------------------------------------------- routes

async function api(t) {
  const { idempotency } = await import('../lib/idempotency.js');
  const app = express();
  app.use(express.json());
  app.use('/api', idempotency());
  app.use('/api', portalRouter());
  const srv = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => new Promise((r) => srv.close(() => r())));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  return async (method, p, body, headers = {}) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, headers: res.headers, body: await res.json() };
  };
}

test('POST /portal/open: 409 until a password exists; a given one rides the ticket; a remembered one goes to the Keychain', async (t) => {
  const logs = [];
  const orig = { log: console.log, error: console.error };
  console.log = (...a) => logs.push(a.join(' '));
  console.error = (...a) => logs.push(a.join(' '));
  t.after(() => { console.log = orig.log; console.error = orig.error; });
  const call = await api(t);
  const none = await call('POST', '/portal/open', {});
  assert.equal(none.status, 409);
  assert.equal(none.body.needsPassword, true);
  assert.equal((await call('POST', '/portal/open', { username: 'sample' })).status, 400);
  assert.equal((await call('POST', '/portal/open', { password: 'only-this' })).status, 400);
  const once = await call('POST', '/portal/open', { ...CRED, viewOnly: true, device: 'iPhone', stepId: 's-1' }, { 'Idempotency-Key': 'portal-open-test-1' });
  assert.equal(once.status, 200);
  assert.match(once.body.ticket, /^[0-9a-f]{64}$/);
  assert.equal(once.body.expiresInMs, 30_000);
  assert.equal(once.body.path, '/api/portal/socket');
  assert.equal(once.body.remembered, false);
  assert.equal(once.headers.get('cache-control'), 'no-store');
  const e1 = P.redeemTicket(once.body.ticket);
  assert.deepEqual(e1.credential, CRED);
  assert.equal(e1.viewOnly, true);
  assert.equal(e1.device, 'iPhone');
  assert.equal(e1.stepId, 's-1');
  assert.equal(mac.items.length, 0, 'not remembered');
  const kept = await readFile(path.join(dataDir, 'idempotency.json'), 'utf8').catch(() => '');
  assert.ok(!kept.includes(once.body.ticket), 'the idempotency store never keeps a ticket');
  const remember = await call('POST', '/portal/open', { ...CRED, remember: true });
  assert.equal(remember.body.remembered, true);
  assert.equal(mac.items.length, 1);
  assert.equal(P.redeemTicket(remember.body.ticket).credential, null, 'a remembered password never rides the ticket');
  const after = await call('POST', '/portal/open', {});
  assert.equal(after.status, 200);
  assert.match(after.body.ticket, /^[0-9a-f]{64}$/);
  assert.equal(after.body.remembered, undefined);
  assert.ok(!logs.join('\n').includes(CRED.password), 'no route logs the password');
});

test('POST /portal/open with remember, when the Keychain will not keep it: the session still opens, and it says so', async (t) => {
  P._setRunnerForTests(fakeMac({ addSucceeds: false }).run);
  const call = await api(t);
  const r = await call('POST', '/portal/open', { ...CRED, remember: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.remembered, false);
  assert.match(r.body.rememberError, /did not keep it exactly/);
  assert.deepEqual(P.redeemTicket(r.body.ticket).credential, CRED);
});

test('GET /portal/status, POST /portal/forget, POST /portal/close and GET /portal/sessions', async (t) => {
  const fake = await startFakeRfb();
  t.after(() => fake.close());
  process.env.NOVA_PORTAL_TARGET = `127.0.0.1:${fake.port}`;
  t.after(() => { delete process.env.NOVA_PORTAL_TARGET; });
  const call = await api(t);
  const status = await call('GET', '/portal/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.sharing, 'on');
  assert.equal(status.body.canSignIn, true);
  assert.equal(status.body.locked, true);
  await P.rememberCredential(CRED);
  assert.deepEqual((await call('POST', '/portal/forget')).body, { ok: true, removed: 1 });
  assert.deepEqual((await call('POST', '/portal/close')).body, { closed: 0 });
  P.writeReceipt({ id: 'route-check', endedBy: 'him' });
  await P._flushReceiptsForTests();
  const sessions = await call('GET', '/portal/sessions?limit=1');
  assert.deepEqual(sessions.body.sessions.map((s) => s.id), ['route-check']);
});

// THE RECEIPT COUNTS CLICKS, NEVER KEYS (review, 8 Dec): a count of keys in
// a session where he signed in would say how long his password is.
test('the receipt counts clicks (a button going down) and never keys', async (t) => {
  const w = await world(t);
  const p = w.open({ device: 'clicks-test' });
  await handshake(p);
  p.send(Buffer.concat([pointer(5, 5, 1), pointer(5, 5, 0), pointer(6, 6, 1), pointer(7, 7, 1), pointer(7, 7, 0), key(0x61), key(0x61, false), key(0x62), key(0x62, false)]));
  await waitFor(() => w.fake.events.length >= 9, 3000, 'the inputs');
  p.ws.close(1000);
  const r = await waitFor(() => P.readSessions().find((x) => x.device === 'clicks-test' && x.endedBy), 3000, 'the receipt');
  assert.equal(r.clicks, 2);
  assert.equal('inputs' in r, false);
});

test('status: the account to sign in as, and one look at Screen Sharing per 15 s', async () => {
  let looks = 0;
  const realProbe = async () => { looks += 1; return { listening: false, error: 'refused' }; };
  // the injected probe is never cached (each test asks its own); the account is the Mac's
  const s = await P.portalStatus({ exec: async () => ({ stdout: '' }), probe: realProbe });
  assert.equal(typeof s.account, 'string');
  assert.ok(s.account.length > 0);
  assert.equal(s.sharing, 'off');
  assert.equal(looks, 1);
});
