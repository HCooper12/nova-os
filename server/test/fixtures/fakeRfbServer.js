// A FAKE MAC SCREEN (8 Dec 2026, the Mac portal): the SERVER side of RFB the
// way Apple's screensharingd speaks it, for tests and for UI proofs (a
// sample screenshot served to the real noVNC on the phone, through the
// relay, with NOVA_PORTAL_TARGET pointed here).
//
// It sends ProtocolVersion 003.889, offers the security types it is given
// (30 and 33 by default, as a Mac does), signs a client in with ARD (type 30:
// the RFC 2409 Oakley Group 2 prime, generator 2, 128-byte keys, MD5 of the
// shared secret as the AES-128-ECB key), answers ClientInit with a
// ServerInit ("Sample Mac", 32-bit true colour), answers a
// FramebufferUpdateRequest with one Raw rectangle of its RGBA image in
// whatever pixel format the client set, and records every key, pointer,
// clipboard, power and resize message it receives. It acts on none of them.
// It reads the client with its OWN parser, independent of lib/rfb.js, and
// hangs up on a message type it does not know, as a real server does.
//
// startFakeRfb({ username, password, types, width, height, rgba })
//   → { port, events, signIns, inits, close(), kick(), setImage(rgba), accepted() }
import net from 'node:net';
import crypto from 'node:crypto';

// RFC 2409 §6.2, the Second Oakley Group: the 1024-bit prime a Mac sends.
export const OAKLEY_GROUP_2 = Buffer.from(
  'FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD1'
  + '29024E088A67CC74020BBEA63B139B22514A08798E3404DD'
  + 'EF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245'
  + 'E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7ED'
  + 'EE386BFB5A899FA5AE9F24117C4B1FE649286651ECE65381'
  + 'FFFFFFFFFFFFFFFF',
  'hex',
);

// 32 bits per pixel, depth 24, little-endian, true colour, 8 bits a channel,
// red at bit 16, green at 8, blue at 0: what a Mac announces.
const SERVER_PIXEL_FORMAT = Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0]);
const DEFAULT_COLOUR = [0x2a, 0x6f, 0xdb, 0xff];

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; };
const pad = (buf, n) => Buffer.concat([Buffer.alloc(Math.max(0, n - buf.length)), buf]);
const cstr = (b) => { const z = b.indexOf(0); return b.subarray(0, z < 0 ? b.length : z).toString('utf8'); };

export function solidRgba(width, height, [r, g, b, a] = DEFAULT_COLOUR) {
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = a; }
  return out;
}

function parsePixelFormat(b) {
  return {
    bpp: b[0], depth: b[1], bigEndian: b[2] !== 0, trueColour: b[3] !== 0,
    redMax: b.readUInt16BE(4), greenMax: b.readUInt16BE(6), blueMax: b.readUInt16BE(8),
    redShift: b[10], greenShift: b[11], blueShift: b[12],
  };
}

// Exact reads for the server's own loop; rejects once the client is gone.
function reader(sock) {
  let buf = Buffer.alloc(0);
  let want = null;
  let done = false;
  const settle = () => {
    if (!want) return;
    if (buf.length >= want.n) {
      const out = Buffer.from(buf.subarray(0, want.n));
      buf = buf.subarray(want.n);
      const w = want;
      want = null;
      w.resolve(out);
    } else if (done) {
      const w = want;
      want = null;
      w.reject(new Error('client gone'));
    }
  };
  sock.on('data', (d) => { buf = Buffer.concat([buf, d]); settle(); });
  const end = () => { done = true; settle(); };
  sock.on('end', end);
  sock.on('close', end);
  sock.on('error', end);
  return { read: (n) => new Promise((resolve, reject) => { want = { n, resolve, reject }; settle(); }) };
}

export async function startFakeRfb({
  username = 'sample',
  password = 'sample-password',
  types = [30, 33],
  width = 64,
  height = 48,
  rgba = null,
  name = 'Sample Mac',
  refusal = 'No security types are available',
  host = '127.0.0.1',
  port = 0,
} = {}) {
  const events = []; // what the client asked the Mac to do, in order
  const signIns = []; // { username, ok } per ARD attempt; never the password
  const inits = []; // the shared flag of each ClientInit
  const sockets = new Set();
  const screens = new Set(); // signed-in sessions, for setImage
  let accepted = 0;
  let image = rgba ? Buffer.from(rgba) : solidRgba(width, height);
  if (image.length !== width * height * 4) throw new Error(`rgba must be ${width}x${height}x4 bytes`);

  function frame(st) {
    const pf = st.pf;
    const bytes = pf.bpp / 8;
    const head = Buffer.alloc(16);
    head[0] = 0; // FramebufferUpdate
    head.writeUInt16BE(1, 2); // one rectangle
    head.writeUInt16BE(width, 8);
    head.writeUInt16BE(height, 10);
    head.writeInt32BE(0, 12); // Raw
    const px = Buffer.alloc(width * height * bytes);
    const scale = (c, max) => Math.round((c * max) / 255);
    for (let i = 0; i < width * height; i++) {
      const v = ((scale(image[i * 4], pf.redMax) << pf.redShift)
        | (scale(image[i * 4 + 1], pf.greenMax) << pf.greenShift)
        | (scale(image[i * 4 + 2], pf.blueMax) << pf.blueShift)) >>> 0;
      if (bytes === 4) { if (pf.bigEndian) px.writeUInt32BE(v, i * 4); else px.writeUInt32LE(v, i * 4); }
      else if (bytes === 2) { if (pf.bigEndian) px.writeUInt16BE(v & 0xffff, i * 2); else px.writeUInt16LE(v & 0xffff, i * 2); }
      else px[i] = v & 0xff;
    }
    st.sock.write(Buffer.concat([head, px]));
  }

  async function ardSignIn(sock, r) {
    const dh = crypto.createDiffieHellman(OAKLEY_GROUP_2, Buffer.from([2]));
    const pub = pad(dh.generateKeys(), 128);
    const head = Buffer.alloc(4);
    head.writeUInt16BE(2, 0); // the generator, two bytes
    head.writeUInt16BE(128, 2); // the key length
    sock.write(Buffer.concat([head, OAKLEY_GROUP_2, pub]));
    const answer = await r.read(256);
    const secret = pad(dh.computeSecret(answer.subarray(128)), 128);
    const key = crypto.createHash('md5').update(secret).digest();
    const d = crypto.createDecipheriv('aes-128-ecb', key, null);
    d.setAutoPadding(false);
    const block = Buffer.concat([d.update(answer.subarray(0, 128)), d.final()]);
    const u = cstr(block.subarray(0, 64));
    const ok = u === username && cstr(block.subarray(64, 128)) === password;
    signIns.push({ username: u, ok });
    return ok;
  }

  async function message(st, r) {
    const [type] = await r.read(1);
    switch (type) {
      case 0: { st.pf = parsePixelFormat((await r.read(19)).subarray(3)); return; }
      case 2: { const h = await r.read(3); await r.read(4 * h.readUInt16BE(1)); return; }
      case 3: { const b = await r.read(9); if (b[0]) st.held = true; else frame(st); return; }
      case 4: { const b = await r.read(7); events.push({ type: 'key', down: b[0] === 1, keysym: b.readUInt32BE(3) }); return; }
      case 5: {
        const b = await r.read(5);
        const extra = b[0] & 0x80 ? (await r.read(1))[0] : 0;
        events.push({ type: 'pointer', mask: (b[0] & 0x7f) | (extra << 7), x: b.readUInt16BE(1), y: b.readUInt16BE(3) });
        return;
      }
      case 6: {
        const h = await r.read(7);
        const text = await r.read(Math.abs(h.readInt32BE(3)));
        events.push({ type: 'clipboard', text: text.toString('latin1') });
        return;
      }
      case 150: { await r.read(9); return; }
      case 248: { const h = await r.read(8); await r.read(h[7]); return; }
      case 250: { const b = await r.read(3); events.push({ type: 'power', op: b[2] }); return; }
      case 251: {
        const h = await r.read(7);
        await r.read(16 * h[5]);
        events.push({ type: 'resize', width: h.readUInt16BE(1), height: h.readUInt16BE(3) });
        return;
      }
      case 255: {
        const [sub] = await r.read(1);
        if (sub !== 0) throw new Error(`QEMU subtype ${sub}`);
        const b = await r.read(10);
        events.push({ type: 'key', down: b.readUInt16BE(0) === 1, keysym: b.readUInt32BE(2), keycode: b.readUInt32BE(6) });
        return;
      }
      default:
        throw new Error(`unknown client message ${type}`);
    }
  }

  async function serve(sock) {
    const r = reader(sock);
    sock.write('RFB 003.889\n');
    const version = (await r.read(12)).toString('latin1');
    if (!/^RFB 003\.00[378]\n$/.test(version)) { sock.destroy(); return; }
    if (!types.length) {
      sock.end(Buffer.concat([Buffer.from([0]), u32(Buffer.byteLength(refusal)), Buffer.from(refusal)]));
      return;
    }
    sock.write(Buffer.from([types.length, ...types]));
    const [choice] = await r.read(1);
    if (!types.includes(choice) || (choice !== 30 && choice !== 1)) { sock.destroy(); return; }
    const ok = choice === 1 || await ardSignIn(sock, r);
    if (!ok) {
      const why = 'Authentication failed';
      sock.end(Buffer.concat([u32(1), u32(why.length), Buffer.from(why)]));
      return;
    }
    sock.write(u32(0));
    const [shared] = await r.read(1);
    inits.push(shared);
    sock.write(Buffer.concat([
      (() => { const b = Buffer.alloc(4); b.writeUInt16BE(width, 0); b.writeUInt16BE(height, 2); return b; })(),
      SERVER_PIXEL_FORMAT,
      u32(Buffer.byteLength(name)),
      Buffer.from(name),
    ]));
    const st = { sock, pf: parsePixelFormat(SERVER_PIXEL_FORMAT), held: false };
    screens.add(st);
    sock.on('close', () => screens.delete(st));
    for (;;) await message(st, r);
  }

  const server = net.createServer((sock) => {
    accepted += 1;
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => {});
    serve(sock).catch(() => sock.destroy());
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  return {
    port: server.address().port,
    events,
    signIns,
    inits,
    accepted: () => accepted,
    // the Mac ends every session (Screen Sharing switched off, the Mac asleep)
    kick() { for (const s of sockets) s.destroy(); },
    // a new screen: any client waiting on an incremental update gets it now
    setImage(next) {
      if (!next || next.length !== width * height * 4) throw new Error(`rgba must be ${width}x${height}x4 bytes`);
      image = Buffer.from(next);
      for (const st of screens) if (st.held) { st.held = false; frame(st); }
    },
    close() {
      for (const s of sockets) s.destroy();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
