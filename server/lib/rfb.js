// THE MAC'S SCREEN, IN ITS OWN PROTOCOL (8 Dec 2026, the Mac portal, mockup 134).
//
// Apple's Screen Sharing (screensharingd) is an RFB server on 127.0.0.1:5900.
// This file speaks the CLIENT side of it and nothing else: no Express, no
// state, no files, no logging. lib/macPortal.js holds the sessions; this
// file holds the bytes.
//
//   probeRfb              Is Screen Sharing on, and which sign-ins does it
//                         offer? It reads the offer and hangs up. It never
//                         signs in.
//   connectAuthenticated  Signs in with Apple's own scheme (security type 30,
//                         "ARD": Diffie-Hellman, then the account name and
//                         password AES-encrypted under the shared key), byte
//                         for byte as noVNC's _negotiateARDAuth does it, so
//                         the phone never holds the Mac's password.
//   createClientMessageParser
//                         Cuts the phone's bytes into whole RFB client
//                         messages, so a view-only session drops input by
//                         knowing what each message is, not by guessing.
//
// The password exists here in one place: the 128-byte block that is
// encrypted and then zeroed. No error, message or return value carries it.

import net from 'node:net';
import crypto from 'node:crypto';

export const ARD = 30;
export const CLIENT_VERSION = 'RFB 003.008\n';
const VERSION_RE = /^RFB (\d{3})\.(\d{3})\n$/;
// a reason string is a sentence; anything longer is not one
const MAX_REASON = 4096;

const tcp = ({ host, port }) => net.createConnection({ host, port });

function rfbError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, rfb: true }, extra);
}

// Control characters out, so a reason from the Mac is safe to show and log.
function printable(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    out += c < 32 || c === 127 ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}

// Exact-length reads over a socket. One read at a time, which is all a
// handshake needs. `detach` hands the socket back PAUSED, with whatever
// arrived past the last read, so the next owner loses nothing.
function byteReader(socket) {
  let buf = Buffer.alloc(0);
  let want = null;
  let failure = null;
  const settle = () => {
    if (!want) return;
    if (buf.length >= want.n) {
      const out = Buffer.from(buf.subarray(0, want.n));
      buf = buf.subarray(want.n);
      const w = want;
      want = null;
      clearTimeout(w.timer);
      w.resolve(out);
    } else if (failure) {
      const w = want;
      want = null;
      clearTimeout(w.timer);
      w.reject(failure);
    }
  };
  const onData = (d) => { buf = buf.length ? Buffer.concat([buf, d]) : d; settle(); };
  const onEnd = () => { if (!failure) failure = Object.assign(new Error('the other side hung up'), { code: 'EOF' }); settle(); };
  const onError = (e) => { if (!failure) failure = e; settle(); };
  socket.on('data', onData);
  socket.on('end', onEnd);
  socket.on('close', onEnd);
  socket.on('error', onError);
  return {
    // `within` ms: resolve null rather than wait longer (a reason the Mac
    // may or may not send must never turn a clear answer into a timeout)
    read(n, { within = 0 } = {}) {
      return new Promise((resolve, reject) => {
        if (want) { reject(new Error('one read at a time')); return; }
        want = { n, resolve, reject, timer: null };
        if (within) {
          want.timer = setTimeout(() => {
            if (!want) return;
            const w = want;
            want = null;
            w.resolve(null);
          }, within);
        }
        settle();
      });
    },
    abort(err) {
      if (!failure) failure = err;
      settle();
      socket.destroy();
    },
    detach() {
      socket.pause();
      socket.off('data', onData);
      socket.off('end', onEnd);
      socket.off('close', onEnd);
      socket.off('error', onError);
      // an error between owners must never reach the process as an
      // unhandled 'error' event; 'close' still follows it for the next owner
      socket.on('error', () => {});
      const rest = Buffer.from(buf);
      buf = Buffer.alloc(0);
      return rest;
    },
  };
}

function parseVersion(b) {
  const m = b.toString('latin1').match(VERSION_RE);
  if (!m) throw rfbError('protocol', 'that port does not speak RFB');
  return `${m[1]}.${m[2]}`;
}

// A u32 length and that many bytes, or null when the Mac sends none in time.
async function readReason(r, within) {
  try {
    const head = await r.read(4, { within });
    if (!head) return null;
    const len = head.readUInt32BE(0);
    if (!len || len > MAX_REASON) return null;
    const body = await r.read(len, { within });
    return body ? printable(body.toString('utf8')).slice(0, 200) || null : null;
  } catch {
    return null;
  }
}

function classify(e) {
  if (e?.rfb) return e;
  if (e?.code === 'ECONNREFUSED') return rfbError('sharing-off', 'nothing is listening for Screen Sharing on that port');
  if (e?.code === 'EOF') return rfbError('protocol', 'the Mac hung up in the middle of signing in');
  return rfbError('protocol', `the connection to the Mac failed (${e?.code || e?.message || 'no reason given'})`);
}

function probeWhy(e) {
  if (e?.code === 'ECONNREFUSED') return 'refused';
  if (e?.code === 'timeout') return 'timeout';
  if (e?.code === 'EOF') return 'closed';
  return String(e?.code || e?.message || 'unknown');
}

/**
 * Is an RFB server listening, and what does it offer? Never signs in.
 * → { listening:false, error } when refused ('refused'), silent ('timeout')
 *   or not RFB; else { listening:true, version:'003.889', securityTypes:[30,…] }
 *   (an empty offer carries the server's reason as `error`).
 */
export async function probeRfb({ host = '127.0.0.1', port = 5900, timeoutMs = 1500, connect = tcp } = {}) {
  let socket;
  try { socket = connect({ host, port }); } catch (e) { return { listening: false, error: probeWhy(e) }; }
  const r = byteReader(socket);
  const timer = setTimeout(() => r.abort(rfbError('timeout', `no answer within ${timeoutMs} ms`)), timeoutMs);
  try {
    const version = parseVersion(await r.read(12));
    socket.write(CLIENT_VERSION);
    const [count] = await r.read(1);
    if (count === 0) {
      const reason = await readReason(r, 500);
      return { listening: true, version, securityTypes: [], error: reason || 'the Mac offered no way to sign in' };
    }
    return { listening: true, version, securityTypes: [...await r.read(count)] };
  } catch (e) {
    return { listening: false, error: probeWhy(e) };
  } finally {
    clearTimeout(timer);
    r.detach();
    socket.destroy();
  }
}

function leftPad(buf, n) {
  if (buf.length > n) throw rfbError('protocol', 'a key longer than the prime');
  return Buffer.concat([Buffer.alloc(n - buf.length), buf]);
}

const toBytes = (x) => (Buffer.isBuffer(x) ? x : Buffer.from(String(x ?? ''), 'utf8'));

/**
 * Apple's ARD answer (security type 30), as noVNC computes it: a DH key pair
 * on the Mac's generator and prime, the shared secret left-padded to the key
 * length, MD5 of it as the AES-128 key, and a 128-byte block (random filler;
 * the account name at 0 and the password at 64, each at most 63 bytes and
 * NUL-ended) encrypted with AES-128-ECB, no padding.
 * → { ciphertext (128 bytes), clientPublic (keyLength bytes) }
 */
export function ardCredentials({ generator, prime, serverPublic, username, password }) {
  const keyLength = prime.length;
  const dh = crypto.createDiffieHellman(Buffer.from(prime), Buffer.from(generator));
  const clientPublic = leftPad(dh.generateKeys(), keyLength);
  const secret = leftPad(dh.computeSecret(Buffer.from(serverPublic)), keyLength);
  const key = crypto.createHash('md5').update(secret).digest();
  secret.fill(0);
  const block = crypto.randomBytes(128);
  const u = toBytes(username).subarray(0, 63);
  const p = toBytes(password).subarray(0, 63);
  u.copy(block, 0);
  block[u.length] = 0;
  p.copy(block, 64);
  block[64 + p.length] = 0;
  const cipher = crypto.createCipheriv('aes-128-ecb', key, null);
  cipher.setAutoPadding(false);
  const ciphertext = Buffer.concat([cipher.update(block), cipher.final()]);
  block.fill(0);
  key.fill(0);
  return { ciphertext, clientPublic };
}

/**
 * Sign in to the Mac's Screen Sharing with ARD (type 30).
 * → { socket (paused), leftover:Buffer, securityType:30, serverVersion }
 * Rejects with an Error whose `.code` is 'sharing-off' (refused), 'timeout',
 * 'no-supported-auth' (`.offered` lists what was), 'refused' (`.reason` is
 * Apple's words when it sent some; `.stage` 'connect' or 'auth') or
 * 'protocol'. The password is never in any of them.
 */
export async function connectAuthenticated({ host = '127.0.0.1', port = 5900, username, password, timeoutMs = 8000, connect = tcp } = {}) {
  const user = Buffer.from(typeof username === 'string' ? username : '', 'utf8');
  const pass = Buffer.from(typeof password === 'string' ? password : '', 'utf8');
  try {
    if (user.length < 1 || user.length > 63 || pass.length < 1 || pass.length > 63 || user.includes(0) || pass.includes(0)) {
      throw rfbError('refused', 'the account name and password must each be 1 to 63 bytes', { stage: 'input' });
    }
    let socket;
    try { socket = connect({ host, port }); } catch (e) { throw classify(e); }
    const r = byteReader(socket);
    const timer = setTimeout(() => r.abort(rfbError('timeout', `the Mac did not finish signing in within ${timeoutMs} ms`)), timeoutMs);
    try {
      const serverVersion = parseVersion(await r.read(12));
      socket.write(CLIENT_VERSION);
      const [count] = await r.read(1);
      if (count === 0) {
        const reason = await readReason(r, 1000);
        throw rfbError('refused', `the Mac refused the connection${reason ? `: ${reason}` : ''}`, { reason, stage: 'connect' });
      }
      const offered = [...await r.read(count)];
      if (!offered.includes(ARD)) {
        throw rfbError('no-supported-auth', `the Mac offers sign-in types ${offered.join(', ')}; Nova signs in with type 30, Apple's own`, { offered });
      }
      socket.write(Buffer.from([ARD]));
      const head = await r.read(4);
      const generator = head.subarray(0, 2);
      const keyLength = head.readUInt16BE(2);
      if (keyLength < 16 || keyLength > 1024) throw rfbError('protocol', `the Mac sent a ${keyLength}-byte key, which is not one Nova can use`);
      const prime = await r.read(keyLength);
      const serverPublic = await r.read(keyLength);
      let answer;
      try {
        answer = ardCredentials({ generator, prime, serverPublic, username: user, password: pass });
      } catch (e) {
        throw rfbError('protocol', `the Mac's key exchange did not add up (${e?.code || 'bad key'})`);
      }
      socket.write(Buffer.concat([answer.ciphertext, answer.clientPublic]));
      let status;
      try {
        status = (await r.read(4)).readUInt32BE(0);
      } catch (e) {
        if (e?.code === 'timeout') throw e;
        throw rfbError('protocol', 'the Mac hung up before saying whether it accepted the password');
      }
      if (status !== 0) {
        const reason = await readReason(r, 1000);
        throw rfbError('refused', `the Mac did not accept that account name and password${reason ? ` (${reason})` : ''}`, { reason, stage: 'auth' });
      }
      clearTimeout(timer);
      return { socket, leftover: r.detach(), securityType: ARD, serverVersion };
    } catch (e) {
      clearTimeout(timer);
      r.detach();
      socket.destroy();
      throw classify(e);
    }
  } finally {
    user.fill(0);
    pass.fill(0);
  }
}

// ------------------------------------------------- the phone's messages
//
// The client-to-server messages a viewer sends: RFC 6143 §7.5, the rfbproto
// community table for the extensions, and noVNC's own encoders (core/rfb.js,
// RFB.messages), which are the ground truth for what the phone sends. Each
// entry answers how long the message is from the bytes at hand: a length
// once it can tell, MORE while it cannot, UNKNOWN for a message it does not
// recognise.
const MORE = -1;
const UNKNOWN = -2;
export const MAX_CUT_TEXT = 8 * 1024 * 1024;

const SIZES = {
  0: () => 20, // SetPixelFormat
  2: (b) => (b.length < 4 ? MORE : 4 + 4 * b.readUInt16BE(2)), // SetEncodings
  3: () => 10, // FramebufferUpdateRequest
  4: () => 8, // KeyEvent
  // PointerEvent; noVNC's extended form (ExtendedMouseButtons) sets the
  // marker bit 0x80 and adds one byte. noVNC masks that bit off otherwise.
  5: (b) => (b.length < 2 ? MORE : (b[1] & 0x80 ? 7 : 6)),
  6: (b) => { // ClientCutText; a negative length is the extended clipboard
    if (b.length < 8) return MORE;
    const n = Math.abs(b.readInt32BE(4));
    return n > MAX_CUT_TEXT ? UNKNOWN : 8 + n;
  },
  150: () => 10, // EnableContinuousUpdates
  248: (b) => (b.length < 9 ? MORE : (b[8] > 64 ? UNKNOWN : 9 + b[8])), // ClientFence
  250: () => 4, // xvp (power: shutdown, reboot, reset)
  251: (b) => (b.length < 8 ? MORE : 8 + 16 * b[6]), // SetDesktopSize
  255: (b) => (b.length < 2 ? MORE : (b[1] === 0 ? 12 : UNKNOWN)), // QEMU; subtype 0 is the extended key event
};
const NAMES = {
  0: 'SetPixelFormat', 2: 'SetEncodings', 3: 'FramebufferUpdateRequest', 4: 'KeyEvent', 5: 'PointerEvent',
  6: 'ClientCutText', 150: 'EnableContinuousUpdates', 248: 'ClientFence', 250: 'xvp', 251: 'SetDesktopSize', 255: 'QEMUExtendedKeyEvent',
};
// input: he did something (a key, the pointer, the clipboard)
const INPUT = new Set([4, 5, 6, 255]);
// acts: it changes the Mac (input, plus xvp power and the desktop size);
// a view-only session drops every one of these
const ACTS = new Set([4, 5, 6, 255, 250, 251]);

/**
 * The phone's RFB client messages, whole. `push(buf)` → [{ type, name,
 * bytes, input, acts }] for each message completed so far; a partial one
 * waits for the next push. An unknown type switches the parser to
 * unparsed mode for good: every later byte comes back as
 * { unparsed:true, input:true, acts:true }, so the relay can only treat it
 * as input (forward it in a controlling session, close a view-only one).
 * Expects the bytes AFTER ClientInit.
 */
export function createClientMessageParser() {
  let pending = Buffer.alloc(0);
  let unparsed = false;
  const raw = (bytes) => ({ type: null, name: 'unparsed', bytes, input: true, acts: true, unparsed: true });
  return {
    get unparsed() { return unparsed; },
    get buffered() { return pending.length; },
    push(chunk) {
      if (!chunk || !chunk.length) return [];
      const incoming = Buffer.from(chunk);
      if (unparsed) return [raw(incoming)];
      pending = pending.length ? Buffer.concat([pending, incoming]) : incoming;
      const out = [];
      while (pending.length) {
        const size = SIZES[pending[0]];
        const need = size ? size(pending) : UNKNOWN;
        if (need === UNKNOWN) {
          unparsed = true;
          out.push(raw(pending));
          pending = Buffer.alloc(0);
          break;
        }
        if (need === MORE || pending.length < need) break;
        const bytes = pending.subarray(0, need);
        pending = pending.subarray(need);
        const type = bytes[0];
        out.push({ type, name: NAMES[type], bytes, input: INPUT.has(type), acts: ACTS.has(type) });
      }
      return out;
    },
  };
}
