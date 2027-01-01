// The live wire: long-lived streaming responses the app listens on, and a
// broadcast() every write path calls. This is what makes a health push from
// the phone appear in an open Nova within a second instead of at the next
// 5-minute poll. SSE line format over plain fetch (EventSource can't send
// the Authorization header, so the client reads the stream itself).

import { slicesForKind } from './writeSlices.js';

const clients = new Map(); // res → { remote }

// `remote` is the address the stream came from (index.js passes the same one
// the request log prints), so the server can tell his phone from the Mac.
export function subscribe(res, { remote } = {}) {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders?.();
  res.write(`data: {"kind":"hello"}\n\n`);
  clients.set(res, { remote: String(remote || '').split(',')[0].trim() });
  res.on('close', () => clients.delete(res));
}

// The server itself may listen too: `onBroadcast` hears every change whichever
// door it came through (a request, a voice command that ran after its request
// answered, an approved card). lib/chefCoach.js is why it exists.
const watchers = new Set();
export function onBroadcast(fn) {
  watchers.add(fn);
  return () => watchers.delete(fn);
}

// `slices` names what the write actually touched (see lib/writeSlices.js) so
// the client can pull those instead of a whole snapshot. Omitted or null means
// "unknown" and the client resyncs everything — the old behaviour, unchanged.
export function broadcast(kind, meta = null) {
  // A caller that didn't pass slices may still be nameable from its kind
  // (broadcast('todos') and friends) — otherwise this stays absent and the
  // client resyncs everything, exactly as before.
  const slices = meta?.slices || slicesForKind(kind);
  for (const fn of watchers) {
    try { fn(kind, slices || null); } catch { /* a listener never costs a phone its nudge */ }
  }
  const line = `data: ${JSON.stringify({ kind, at: Date.now(), ...(meta || {}), ...(slices ? { slices } : {}) })}\n\n`;
  for (const res of clients.keys()) {
    try {
      res.write(line);
    } catch {
      clients.delete(res);
    }
  }
}

// keep intermediaries from timing the streams out
setInterval(() => {
  for (const res of clients.keys()) {
    try {
      res.write(': ping\n\n');
    } catch {
      clients.delete(res);
    }
  }
}, 25_000).unref?.();

export function clientCount() {
  return clients.size;
}

// IS HE LOOKING AT NOVA ON HIS PHONE? (1 Jan 2027) The app closes this stream
// the moment it leaves the screen, so a stream from anywhere but this Mac
// means Nova is open in his hand, and a notice would only repeat what he can
// see. The Mac's own tab can sit open all day with nobody at it, so loopback
// (and an address nobody passed) does not count.
const LOOPBACK = new Set(['', '127.0.0.1', '::1', '::ffff:127.0.0.1']);
export function phoneWatching() {
  for (const { remote } of clients.values()) if (!LOOPBACK.has(remote)) return true;
  return false;
}
