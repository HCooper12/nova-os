// THE MAC PORTAL (8 Dec 2026, mockup 134): his Mac's own screen on his
// phone, for the moments he is away from it and something only a person can
// do is waiting there: "Open" on a macOS security dialog, or a sign-in to a
// site an agent cannot sign in to.
//
// WHAT DRAWS AND WHAT CLICKS. Apple's Screen Sharing (screensharingd, an RFB
// server on 127.0.0.1:5900 that he switches on in System Settings) draws the
// screen and takes the input. Nova captures nothing and injects nothing. The
// phone runs noVNC over a WebSocket; this file carries the bytes between
// that WebSocket and screensharingd, and signs in to the Mac itself
// (lib/rfb.js, Apple's ARD Diffie-Hellman) so the phone never holds the
// Mac's password. To the phone this looks like a plain RFB 3.8 server with
// no sign-in of its own.
//
// THE DOOR. A browser cannot put the Bearer header on a WebSocket, so the
// phone first asks POST /api/portal/open (Bearer-checked like every route)
// for a ticket: 32 random bytes, one use, 30 seconds. /api/portal/socket
// redeems it or answers 401. Only the two listeners that already carry the
// API (localhost, which tailscale serve fronts, and the tailnet address) take
// the socket; the wrist door, which Funnel may put on the internet, never
// does. The relay only ever dials THIS Mac: NOVA_PORTAL_TARGET (a fake screen
// for proofs) is refused unless its host is 127.0.0.1 or localhost.
//
// THE PASSWORD. In his login Keychain only (service "Nova Portal"), written
// by /usr/bin/security with the password on stdin as hex (argv is visible to
// `ps`, and hex needs no quoting), then read back once to prove it landed
// exactly. When he chooses not to remember it, it lives in memory for one
// ticket and is dropped when the ticket is used or expires. Never a file, a
// log line, an error message or a receipt.
//
// THE LIMITS. One controlling session: a new one closes the old (4409). Two
// view-only live thumbnails, 90 seconds each (4410). A controlling session
// closes after 10 minutes without his input (4408) and after an hour
// regardless (4410). A view-only session cannot act on the Mac: its key,
// pointer, clipboard, power and resize messages are dropped here by parsing
// them (lib/rfb.js), and bytes that cannot be parsed close it (4400) rather
// than pass. Every session asks the Mac to SHARE (ClientInit shared=1), so a
// viewer never pushes anyone else off.
//
// WAKING, NOT UNLOCKING. A controlling session declares user activity
// (`caffeinate -u -t 2`) so a dark display lights. It does not unlock: he
// types his password at the lock screen through the portal, as at the desk.
//
// RECEIPTS. One line per session in data/portal/sessions.jsonl (the last
// 500): when, how it ended, inputs and bytes counted. Never screen content,
// never keystrokes.

import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { probeRfb, connectAuthenticated, createClientMessageParser, CLIENT_VERSION } from './rfb.js';

const SECURITY = '/usr/bin/security';
const IOREG = '/usr/sbin/ioreg';
const CAFFEINATE = '/usr/bin/caffeinate';

export const SERVICE = 'Nova Portal';
// what he reads in Keychain Access; plain words only, nothing a command-line
// parser could take for a quote
const COMMENT = 'Used by Nova to open the screen of this Mac on your phone';
export const SOCKET_PATH = '/api/portal/socket';
export const TICKET_MS = 30_000;
export const RECEIPT_KEEP = 500;
export const LIMITS = Object.freeze({
  idleMs: 10 * 60_000, // a controlling session with no input from him
  capMs: 60 * 60_000, // a controlling session, whatever happens
  viewOnlyMs: 90_000, // a live thumbnail on a card
  maxViewOnly: 2,
  handshakeMs: 10_000, // the phone's own RFB handshake
});
const DEFAULT_TARGET = Object.freeze({ host: '127.0.0.1', port: 5900 });
// the Mac's frames queue for the phone up to here before the Mac is paused
const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;
// what a phone may send before its session is spliced (the handshake is 13 bytes)
const PRE_SPLICE_MAX = 64 * 1024;

// The close codes the phone reads (the WebSocket private range). The reason
// is what he is shown, so it says what happened in his words.
export const CLOSE = Object.freeze({
  him: { code: 4000, reason: 'Closed from Nova' },
  phoneProtocol: { code: 4400, reason: 'The viewer did not speak RFB 3.8' },
  viewUnparsed: { code: 4400, reason: 'A view cannot send that, so it closed' },
  needsPassword: { code: 4401, reason: "Nova needs your Mac's password once" },
  refused: { code: 4401, reason: 'Your Mac did not accept that password' },
  badTarget: { code: 4403, reason: 'The portal only opens this Mac' },
  sharingOff: { code: 4404, reason: 'Screen Sharing is off on your Mac' },
  idle: { code: 4408, reason: 'Closed after 10 quiet minutes' },
  phoneSlow: { code: 4408, reason: 'The viewer did not answer in time' },
  replaced: { code: 4409, reason: 'Opened on another device' },
  viewReplaced: { code: 4409, reason: 'A newer live view took its place' },
  cap: { code: 4410, reason: 'An hour is the limit; open it again' },
  viewCap: { code: 4410, reason: 'A live view lasts 90 seconds' },
  noAuth: { code: 4415, reason: 'Your Mac does not offer the sign-in Nova uses' },
  error: { code: 4500, reason: 'The portal hit a fault and closed' },
  keychain: { code: 4501, reason: "Nova could not read your Mac's password from the Keychain" },
  protocol: { code: 4502, reason: "Your Mac's Screen Sharing answered in a way Nova does not understand" },
  mac: { code: 4503, reason: 'Your Mac ended the session' },
  timeout: { code: 4504, reason: "Your Mac's Screen Sharing did not answer in time" },
});

const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const RECEIPTS = () => path.join(dataRoot(), 'portal', 'sessions.jsonl');

// ------------------------------------------------------------- the runner

function execP(file, args, { timeout = 10_000, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(file, args, { timeout, maxBuffer: 8_000_000 }, (err, stdout, stderr) => {
      if (err) { err.stdout = String(stdout || ''); err.stderr = String(stderr || ''); reject(err); return; }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
    // stdin always closes: a tool left waiting on an open stdin hangs. The
    // password, when there is one, goes HERE and never into argv.
    child.stdin.on('error', () => {});
    child.stdin.end(input == null ? undefined : input);
  });
}

// Tests swap it, so no test ever reads his Keychain, wakes his display or
// runs ioreg (the macHand.js rule).
let runner = execP;
export function _setRunnerForTests(fn) { runner = fn || execP; }

// ---------------------------------------------------------- small helpers

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);

function hasControl(s) {
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

// A label from the phone (device, step id): a short single line, or null.
function label(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s || hasControl(s)) return null;
  return s.slice(0, max);
}

// A WebSocket close reason is at most 123 bytes of UTF-8.
function clip(s) {
  let out = String(s || '');
  while (Buffer.byteLength(out, 'utf8') > 123) out = out.slice(0, -1);
  return out;
}

// Whatever a tool printed, with the secret taken out, first meaningful line.
function toolSaid(e, secrets = []) {
  const lines = `${e?.stderr || ''}\n${e?.message || ''}`.split('\n')
    .map((l) => l.replace(/^(security>\s*)+/, '').trim())
    .filter((l) => l && !/^Command failed:/i.test(l));
  let first = (lines[0] || 'no reason given').slice(0, 160);
  for (const s of secrets) if (s) first = first.split(s).join('[withheld]');
  return first;
}

// ----------------------------------------------------- where it connects

/**
 * The Screen Sharing server the portal dials: 127.0.0.1:5900, or an
 * override from NOVA_PORTAL_TARGET (or the attach option, for tests) that
 * must be 127.0.0.1 or localhost. Anything else throws (code 'bad-target'):
 * the relay never dials another machine.
 */
export function portalTarget(raw = process.env.NOVA_PORTAL_TARGET) {
  if (raw == null || (typeof raw === 'string' && raw.trim() === '')) return { ...DEFAULT_TARGET };
  const text = typeof raw === 'object' ? `${raw.host}:${raw.port ?? DEFAULT_TARGET.port}` : String(raw).trim();
  const m = text.match(/^(127\.0\.0\.1|localhost)(?::(\d{1,5}))?$/i);
  const port = m ? Number(m[2] ?? DEFAULT_TARGET.port) : NaN;
  if (!m || !(port >= 1 && port <= 65535)) {
    throw Object.assign(new Error(`the portal only opens this Mac: "${text.slice(0, 60)}" is not 127.0.0.1 or localhost`), { code: 'bad-target' });
  }
  // localhost is pinned to IPv4: screensharingd and the test fakes listen there
  return { host: '127.0.0.1', port };
}

// ------------------------------------------------------------ the Keychain

/** Null when usable, else the reason in his words. */
export function validateCredential({ username, password } = {}) {
  if (typeof username !== 'string' || typeof password !== 'string') return "your Mac's account name and password are both needed";
  const ub = Buffer.byteLength(username, 'utf8');
  const pb = Buffer.byteLength(password, 'utf8');
  if (ub < 1 || ub > 63 || username.trim() !== username) return "your Mac's account name must be 1 to 63 characters, with no spaces at either end";
  if (hasControl(username)) return 'the account name has a character a Mac sign-in cannot carry';
  if (pb < 1 || pb > 63) return "the password must be 1 to 63 bytes: that is as long as Apple's Screen Sharing sign-in carries";
  if (password.includes('\u0000')) return 'the password has a character a Mac sign-in cannot carry';
  return null;
}

// security(1)'s interactive mode reads a command line: double quotes group,
// a backslash escapes the next character.
const quote = (s) => `"${String(s).replace(/[\\"]/g, (c) => `\\${c}`)}"`;

const notFound = (e) => e?.code === 44 || /could not be found/i.test(String(e?.stderr || ''));

function keychainError(e) {
  return new Error(`your Mac's Keychain did not answer: ${toolSaid(e)}`);
}

// `"acct"<blob>="hayden"`, or the hex form security prints for bytes it
// will not print raw.
function parseAccount(stdout) {
  const line = String(stdout || '').split('\n').find((l) => /^\s*"acct"<blob>=/.test(l));
  if (!line) return null;
  const val = line.replace(/^\s*"acct"<blob>=/, '');
  const hex = val.match(/^0x([0-9A-Fa-f]+)/);
  if (hex) return Buffer.from(hex[1], 'hex').toString('utf8');
  const quoted = val.match(/^"(.*)"\s*$/);
  return quoted ? quoted[1].replace(/\\(["\\])/g, '$1') : null;
}

/** Is a "Nova Portal" item in his login Keychain? Reads no secret. */
export async function hasCredential({ exec } = {}) {
  try {
    await (exec || runner)(SECURITY, ['find-generic-password', '-s', SERVICE], { timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * The remembered account name and password, or null when there is none.
 * The -g form says whether security printed the password as hex (it does
 * for bytes it will not print raw); a printable one is then read with -w,
 * which prints it exactly, unescaped.
 */
export async function readCredential({ exec } = {}) {
  const run = exec || runner;
  let found;
  try {
    found = await run(SECURITY, ['find-generic-password', '-s', SERVICE, '-g'], { timeout: 10_000 });
  } catch (e) {
    if (notFound(e)) return null;
    throw keychainError(e);
  }
  const username = parseAccount(found.stdout);
  // security prints this line on stderr; both streams are read in case that ever moves
  const line = `${found.stderr || ''}\n${found.stdout || ''}`.split('\n').find((l) => l.startsWith('password:'));
  if (!username || line == null) return null;
  const hex = line.match(/^password: 0x([0-9A-Fa-f]+)/);
  let password;
  if (hex) {
    password = Buffer.from(hex[1], 'hex').toString('utf8');
  } else {
    let w;
    try {
      w = await run(SECURITY, ['find-generic-password', '-s', SERVICE, '-a', username, '-w'], { timeout: 10_000 });
    } catch (e) {
      if (notFound(e)) return null;
      throw keychainError(e);
    }
    password = String(w.stdout || '').replace(/\r?\n$/, '');
  }
  return password ? { username, password } : null;
}

/** Remove every "Nova Portal" item. → { removed } */
export async function forgetCredential({ exec } = {}) {
  const run = exec || runner;
  let removed = 0;
  for (let i = 0; i < 10; i++) {
    try {
      await run(SECURITY, ['delete-generic-password', '-s', SERVICE], { timeout: 10_000 });
      removed += 1;
    } catch (e) {
      if (notFound(e)) return { removed };
      throw keychainError(e);
    }
  }
  return { removed };
}

/**
 * Keep his Mac's account name and password in his login Keychain, and only
 * there. One item: any older one goes first. The command reaches security
 * on stdin with the password as hex (-X), so it is never in argv and never
 * needs quoting, and the item is read back to prove it landed exactly.
 */
export async function rememberCredential({ username, password } = {}, { exec } = {}) {
  const bad = validateCredential({ username, password });
  if (bad) throw new Error(bad);
  const run = exec || runner;
  const hex = Buffer.from(password, 'utf8').toString('hex');
  await forgetCredential({ exec: run });
  const line = `add-generic-password -U -s ${quote(SERVICE)} -a ${quote(username)} -l ${quote(SERVICE)} -j ${quote(COMMENT)} -X ${hex}\n`;
  try {
    await run(SECURITY, ['-i'], { timeout: 15_000, input: line });
  } catch (e) {
    throw new Error(`your Mac's Keychain did not keep it: ${toolSaid(e, [password, hex])}`);
  }
  let back = null;
  try { back = await readCredential({ exec: run }); } catch { back = null; }
  if (!back || back.username !== username || back.password !== password) {
    await forgetCredential({ exec: run }).catch(() => {});
    throw new Error("your Mac's Keychain did not keep it exactly, so nothing is remembered");
  }
  return { remembered: true };
}

// ---------------------------------------------------------------- tickets

const tickets = new Map(); // ticket -> { viewOnly, stepId, device, credential, issuedAt, expiresAt, timer }

function dropTicket(t) {
  const e = tickets.get(t);
  if (!e) return;
  clearTimeout(e.timer);
  e.credential = null;
  tickets.delete(t);
}

function sweepTickets(now = Date.now()) {
  for (const [t, e] of tickets) if (now > e.expiresAt) dropTicket(t);
}

/**
 * A one-use, 30-second ticket for /api/portal/socket. `credential` rides
 * along in memory ONLY when he gave one for this session without asking
 * Nova to remember it; it is dropped on redeem or expiry.
 * → { ticket, expiresInMs }
 */
export function issueTicket({ credential = null, viewOnly = false, stepId = null, device = null, now = Date.now() } = {}) {
  sweepTickets(now);
  const ticket = crypto.randomBytes(32).toString('hex');
  const entry = {
    viewOnly: viewOnly === true,
    stepId: label(stepId, 120),
    device: label(device, 60),
    credential: credential ? { username: String(credential.username), password: String(credential.password) } : null,
    issuedAt: now,
    expiresAt: now + TICKET_MS,
    timer: null,
  };
  // the real clock drops it (and any credential) even if nobody redeems it
  entry.timer = setTimeout(() => dropTicket(ticket), TICKET_MS + 1000);
  entry.timer.unref?.();
  tickets.set(ticket, entry);
  return { ticket, expiresInMs: TICKET_MS };
}

/** The ticket's entry, once; null when unknown, used or expired. */
export function redeemTicket(t, { now = Date.now() } = {}) {
  if (typeof t !== 'string' || !/^[0-9a-f]{64}$/.test(t)) return null;
  const e = tickets.get(t);
  if (!e) return null;
  const out = { viewOnly: e.viewOnly, stepId: e.stepId, device: e.device, credential: e.credential, issuedAt: e.issuedAt, expiresAt: e.expiresAt };
  dropTicket(t);
  if (now > out.expiresAt) { out.credential = null; return null; }
  return out;
}

// --------------------------------------------------------------- receipts

let receiptQueue = Promise.resolve();

export function writeReceipt(r) {
  receiptQueue = receiptQueue.then(async () => {
    const file = RECEIPTS();
    await mkdir(path.dirname(file), { recursive: true });
    let lines = [];
    try { lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean); } catch { /* the first one */ }
    lines.push(JSON.stringify(r));
    if (lines.length > RECEIPT_KEEP) lines = lines.slice(-RECEIPT_KEEP);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, `${lines.join('\n')}\n`, 'utf8');
    await rename(tmp, file);
  }).catch((e) => console.error(`portal: a session receipt was not written: ${e.message}`));
  return receiptQueue;
}
export function _flushReceiptsForTests() { return receiptQueue; }

/** The newest session receipts first. */
export function readSessions({ limit = 20 } = {}) {
  const n = Math.max(1, Math.min(RECEIPT_KEEP, Math.floor(Number(limit)) || 20));
  let lines;
  try { lines = readFileSync(RECEIPTS(), 'utf8').split('\n').filter(Boolean); } catch { return []; }
  const out = [];
  for (let i = lines.length - 1; i >= 0 && out.length < n; i--) {
    try { out.push(JSON.parse(lines[i])); } catch { /* a torn line */ }
  }
  return out;
}

// --------------------------------------------------------------- sessions

const live = new Set(); // every session from its socket opening to its end
let controlling = null;
const viewers = []; // view-only sessions, oldest first

function wakeDisplay() {
  runner(CAFFEINATE, ['-u', '-t', '2'], { timeout: 6_000 })
    .catch((e) => console.log(`portal: could not wake the display (${e?.code || e?.message || 'no reason given'})`));
}

function endSession(s, endedBy, close = {}) {
  if (s.ended) return false;
  s.ended = true;
  clearTimeout(s.idleTimer);
  clearTimeout(s.capTimer);
  clearTimeout(s.handshakeTimer);
  live.delete(s);
  if (controlling === s) controlling = null;
  const at = viewers.indexOf(s);
  if (at >= 0) viewers.splice(at, 1);
  const code = Number.isInteger(close.code) ? close.code : 1005;
  try {
    if (s.ws.readyState === s.ws.OPEN) {
      if (code === 1000 || (code >= 3000 && code <= 4999)) s.ws.close(code, clip(close.reason || ''));
      else s.ws.close();
    }
  } catch {
    try { s.ws.terminate(); } catch { /* already gone */ }
  }
  if (s.mac) { try { s.mac.destroy(); } catch { /* already gone */ } }
  s.phone?.drop();
  writeReceipt({
    id: s.id, startedAt: iso(s.started), endedAt: iso(Date.now()), endedBy, code,
    viewOnly: s.viewOnly, stepId: s.stepId, device: s.device,
    clicks: s.clicks, dropped: s.dropped, bytesToPhone: s.bytesToPhone, bytesToMac: s.bytesToMac,
  });
  console.log(`portal: ${s.viewOnly ? 'live view' : 'session'} ${s.id} ended by ${endedBy} (${code}) after ${Math.round((Date.now() - s.started) / 1000)}s, ${s.clicks} click(s)${s.dropped ? `, ${s.dropped} dropped` : ''}`);
  return true;
}

// The phone's bytes: exact reads for the handshake, then a straight pipe.
function phoneSource(ws, onFault) {
  let buf = Buffer.alloc(0);
  let want = null;
  let gone = false;
  let sink = null;
  const settle = () => {
    if (!want) return;
    if (buf.length >= want.n) {
      const out = Buffer.from(buf.subarray(0, want.n));
      buf = buf.subarray(want.n);
      const w = want;
      want = null;
      w.resolve(out);
    } else if (gone) {
      const w = want;
      want = null;
      w.reject(new Error('the phone closed the socket'));
    }
  };
  ws.on('message', (data, isBinary) => {
    if (gone) return;
    // noVNC only ever sends binary frames; a text frame is not RFB
    if (!isBinary) { onFault(); return; }
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data);
    if (sink) { sink(chunk); return; }
    buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
    if (buf.length > PRE_SPLICE_MAX) { onFault(); return; }
    settle();
  });
  ws.on('close', () => { gone = true; settle(); });
  return {
    read(n) { return new Promise((resolve, reject) => { want = { n, resolve, reject }; settle(); }); },
    splice(fn) {
      sink = fn;
      const rest = buf;
      buf = Buffer.alloc(0);
      if (rest.length) fn(rest);
    },
    drop() { gone = true; buf = Buffer.alloc(0); settle(); },
  };
}

function relayToPhone(s, d) {
  if (s.ended) return;
  s.bytesToPhone += d.length;
  s.ws.send(d, { binary: true }, () => {
    if (s.macPaused && !s.ended && s.ws.bufferedAmount < LOW_WATER) {
      s.macPaused = false;
      s.mac.resume();
    }
  });
  if (!s.macPaused && s.ws.bufferedAmount > HIGH_WATER) {
    s.macPaused = true;
    s.mac.pause();
  }
}

function relayToMac(s, b) {
  // an empty frame must not take the ClientInit byte's place
  if (s.ended || !b.length) return;
  const out = [];
  let rest = b;
  if (!s.sawInit) {
    // ClientInit is one byte, the shared flag. Always 1: a thumbnail must
    // never ask the Mac to push his controlling session off.
    s.sawInit = true;
    out.push(Buffer.from([1]));
    rest = b.subarray(1);
  }
  for (const m of s.parser.push(rest)) {
    if (m.unparsed && s.viewOnly) { endSession(s, 'error', CLOSE.viewUnparsed); return; }
    if (s.viewOnly && m.acts) { s.dropped += 1; continue; }
    out.push(m.bytes);
    if (m.input) { s.inputs += 1; s.lastInputAt = Date.now(); }
    // a CLICK is a button going down (a PointerEvent's mask, the low three
    // bits); the receipt counts these and never keys: a key count would say
    // how long a password he typed was
    if (m.type === 5 && m.bytes.length >= 2) {
      const b = m.bytes[1] & 0x07;
      if (b && !s.lastButtons) s.clicks += 1;
      s.lastButtons = b;
    }
  }
  if (!out.length) return;
  const data = out.length === 1 ? out[0] : Buffer.concat(out);
  s.bytesToMac += data.length;
  if (!s.mac.write(data) && !s.phonePaused) {
    s.phonePaused = true;
    s.ws.pause();
    s.mac.once('drain', () => {
      s.phonePaused = false;
      if (!s.ended) s.ws.resume();
    });
  }
}

function armIdle(s, idleMs) {
  const check = () => {
    if (s.ended) return;
    const quiet = Date.now() - s.lastInputAt;
    if (quiet >= idleMs) { endSession(s, 'idle', CLOSE.idle); return; }
    s.idleTimer = setTimeout(check, idleMs - quiet);
    s.idleTimer.unref?.();
  };
  s.idleTimer = setTimeout(check, idleMs);
  s.idleTimer.unref?.();
}

function register(s, limits) {
  s.openedAt = Date.now();
  if (s.viewOnly) {
    while (viewers.length && viewers.length >= Math.max(1, limits.maxViewOnly)) endSession(viewers[0], 'replaced', CLOSE.viewReplaced);
    viewers.push(s);
    s.capTimer = setTimeout(() => endSession(s, 'cap', CLOSE.viewCap), limits.viewOnlyMs);
    s.capTimer.unref?.();
  } else {
    if (controlling && controlling !== s) endSession(controlling, 'replaced', CLOSE.replaced);
    controlling = s;
    s.lastInputAt = Date.now();
    armIdle(s, limits.idleMs);
    s.capTimer = setTimeout(() => endSession(s, 'cap', CLOSE.cap), limits.capMs);
    s.capTimer.unref?.();
    wakeDisplay();
  }
  console.log(`portal: ${s.viewOnly ? 'live view' : 'session'} ${s.id} open${s.device ? ` on ${s.device}` : ''}${s.stepId ? ` for ${s.stepId}` : ''}`);
}

const fault = (close) => Object.assign(new Error(close.reason), { close });

// The phone's side: a plain RFB 3.8 server whose only security type is None.
async function phoneHandshake(s, limits) {
  s.handshakeTimer = setTimeout(() => endSession(s, 'error', CLOSE.phoneSlow), limits.handshakeMs);
  s.handshakeTimer.unref?.();
  try {
    s.ws.send(Buffer.from(CLIENT_VERSION, 'latin1'), { binary: true });
    const version = (await s.phone.read(12)).toString('latin1');
    if (version !== CLIENT_VERSION) throw fault(CLOSE.phoneProtocol);
    s.ws.send(Buffer.from([1, 1]), { binary: true });
    const [choice] = await s.phone.read(1);
    if (choice !== 1) throw fault(CLOSE.phoneProtocol);
    s.ws.send(Buffer.from([0, 0, 0, 0]), { binary: true });
  } finally {
    clearTimeout(s.handshakeTimer);
  }
}

function closeForRfb(e) {
  switch (e?.code) {
    case 'sharing-off': return CLOSE.sharingOff;
    case 'refused':
      return e.stage === 'connect' && e.reason ? { code: CLOSE.refused.code, reason: `Your Mac refused the connection: ${e.reason}` } : CLOSE.refused;
    case 'no-supported-auth': return CLOSE.noAuth;
    case 'timeout': return CLOSE.timeout;
    default: return CLOSE.protocol;
  }
}

async function startSession(ws, entry, opts) {
  const s = {
    id: crypto.randomBytes(5).toString('hex'),
    started: Date.now(), openedAt: null,
    viewOnly: entry.viewOnly, stepId: entry.stepId, device: entry.device,
    inputs: 0, clicks: 0, lastButtons: 0, dropped: 0, bytesToPhone: 0, bytesToMac: 0,
    ws, mac: null, phone: null, parser: createClientMessageParser(),
    ended: false, sawInit: false, macPaused: false, phonePaused: false,
    lastInputAt: 0, idleTimer: null, capTimer: null, handshakeTimer: null,
  };
  live.add(s);
  s.phone = phoneSource(ws, () => endSession(s, 'error', CLOSE.phoneProtocol));
  ws.on('close', (code) => endSession(s, 'him', { code }));
  ws.on('error', () => { /* 'close' follows */ });
  let credential = entry.credential;
  entry.credential = null;
  try {
    let target;
    try {
      target = portalTarget(opts.target ?? undefined);
    } catch (e) {
      console.log(`portal: refused to dial: ${e.message}`);
      endSession(s, 'error', CLOSE.badTarget);
      return;
    }
    if (!credential) {
      try {
        credential = await readCredential();
      } catch (e) {
        console.log(`portal: ${e.message}`);
        endSession(s, 'error', CLOSE.keychain);
        return;
      }
      if (s.ended) return;
      if (!credential) { endSession(s, 'error', CLOSE.needsPassword); return; }
    }
    let conn;
    try {
      conn = await connectAuthenticated({ host: target.host, port: target.port, username: credential.username, password: credential.password });
    } catch (e) {
      console.log(`portal: ${s.id} did not reach the screen: ${e.message}`);
      endSession(s, 'error', closeForRfb(e));
      return;
    } finally {
      credential = null;
    }
    if (s.ended) { conn.socket.destroy(); return; }
    s.mac = conn.socket;
    s.mac.on('error', () => { /* 'close' follows */ });
    s.mac.on('close', () => endSession(s, 'mac', CLOSE.mac));
    await phoneHandshake(s, opts.limits);
    if (s.ended) return;
    register(s, opts.limits);
    if (conn.leftover.length) relayToPhone(s, conn.leftover);
    // a fault inside an event handler would otherwise reach the process
    s.mac.on('data', (d) => { try { relayToPhone(s, d); } catch { endSession(s, 'error', CLOSE.error); } });
    s.phone.splice((b) => { try { relayToMac(s, b); } catch { endSession(s, 'error', CLOSE.error); } });
    s.mac.resume();
  } catch (e) {
    endSession(s, 'error', e?.close || CLOSE.error);
  }
}

let wss = null;
const sockets = () => wss || (wss = new WebSocketServer({ noServer: true, maxPayload: 1 << 20, perMessageDeflate: false, closeTimeout: 5_000 }));

function refuse(socket, status, text) {
  socket.on('error', () => {});
  socket.once('finish', () => socket.destroy());
  try { socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); } catch { socket.destroy(); }
}

/**
 * Take /api/portal/socket on this http.Server. Other upgrade paths are left
 * to their own listeners; when there are none, they get a 404 rather than a
 * socket that hangs. `target` and `limits` are for tests (the target is
 * still loopback only). → a function that detaches it.
 */
export function attachPortalSocket(httpServer, { target, limits } = {}) {
  const opts = { target, limits: { ...LIMITS, ...(limits || {}) } };
  const onUpgrade = (req, socket, head) => {
    let url = null;
    try { url = new URL(req.url || '/', 'http://portal.invalid'); } catch { url = null; }
    if (!url || url.pathname !== SOCKET_PATH) {
      if (httpServer.listenerCount('upgrade') <= 1) refuse(socket, 404, 'Not Found');
      return;
    }
    const entry = redeemTicket(url.searchParams.get('ticket'));
    if (!entry) { refuse(socket, 401, 'Unauthorized'); return; }
    try {
      sockets().handleUpgrade(req, socket, head, (ws) => {
        startSession(ws, entry, opts).catch(() => {});
      });
    } catch {
      entry.credential = null;
      socket.destroy();
    }
  };
  httpServer.on('upgrade', onUpgrade);
  return () => httpServer.off('upgrade', onUpgrade);
}

/** Close every portal session (and void every unused ticket). → how many closed */
export function closePortal(reason) {
  const close = { code: CLOSE.him.code, reason: typeof reason === 'string' && reason.trim() ? reason.trim() : CLOSE.him.reason };
  let n = 0;
  for (const s of [...live]) if (endSession(s, 'him', close)) n += 1;
  for (const t of [...tickets.keys()]) dropTicket(t);
  return n;
}

// Closes every session and voids every ticket. It leaves the runner alone:
// a test's fake must never fall back to the real one between tests.
export function _resetForTests() {
  closePortal('reset');
  probeMemo = { at: 0, value: null };
}

// One look at Screen Sharing serves every status asked within 15 s (each look
// is a connection to screensharingd), and none is needed while a session is
// live: sharing is plainly on.
export const PROBE_TTL_MS = 15_000;
let probeMemo = { at: 0, value: null };
const account = () => { try { return os.userInfo().username || null; } catch { return null; } };

// ------------------------------------------------------------------ status

/** Locked: the console session's CGSSessionScreenIsLocked, or the console
 *  itself (IOConsoleLocked, which also covers the login window after a
 *  restart). Absent keys mean unlocked; output that is not a plist, null. */
export function parseLocked(xml) {
  const s = String(xml || '');
  if (!s.includes('<plist')) return null;
  return /<key>CGSSessionScreenIsLocked<\/key>\s*<true\s*\/>/.test(s) || /<key>IOConsoleLocked<\/key>\s*<true\s*\/>/.test(s);
}

/** Seconds since his last keyboard, mouse or trackpad input, from HIDIdleTime (ns). */
export function parseIdleSeconds(text) {
  const m = String(text || '').match(/"HIDIdleTime"\s*=\s*(\d+)/);
  return m ? Number(BigInt(m[1]) / 1_000_000_000n) : null;
}

/**
 * What the phone needs before it opens the portal: is Screen Sharing on,
 * can Nova sign in to it, is the screen locked, how long has the Mac been
 * idle, is a password remembered, and is a session open now.
 */
export async function portalStatus({ probe, exec, now = Date.now() } = {}) {
  const run = exec || runner;
  sweepTickets(now);
  let target = null;
  let targetError = null;
  try { target = portalTarget(); } catch (e) { targetError = e.message; }
  const look = async () => {
    if (!target) return { listening: false, error: targetError };
    if (!probe && controlling) return { listening: true, securityTypes: probeMemo.value?.securityTypes || [30] };
    if (!probe && probeMemo.value && now - probeMemo.at < PROBE_TTL_MS) return probeMemo.value;
    const v = await (probe || probeRfb)({ host: target.host, port: target.port }).catch((e) => ({ listening: false, error: e?.message || 'unknown' }));
    if (!probe) probeMemo = { at: now, value: v };
    return v;
  };
  const [p, locked, idleSeconds, remembered] = await Promise.all([
    look(),
    run(IOREG, ['-n', 'Root', '-d1', '-a'], { timeout: 6_000 }).then((o) => parseLocked(o.stdout), () => null),
    run(IOREG, ['-c', 'IOHIDSystem'], { timeout: 6_000 }).then((o) => parseIdleSeconds(o.stdout), () => null),
    hasCredential({ exec: run }),
  ]);
  const securityTypes = p?.listening && Array.isArray(p.securityTypes) ? p.securityTypes : [];
  const sharing = p?.listening ? 'on' : p?.error === 'refused' ? 'off' : 'unknown';
  return {
    sharing,
    sharingError: sharing === 'on' && securityTypes.length ? null : (p?.error || null),
    securityTypes,
    canSignIn: securityTypes.includes(30),
    locked,
    idleSeconds,
    remembered,
    // the Mac account Screen Sharing signs in as, so the password sheet can fill it in
    account: account(),
    session: { open: !!controlling, since: controlling ? iso(controlling.openedAt) : null, viewOnlyCount: viewers.length },
  };
}
