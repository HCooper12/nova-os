// The /api token gate, lifted out of index.js (22 Dec 2026) so a test can
// run the REAL gate in front of a router (progress photos must answer 401 to
// a request without his token; test/progressPhotos.test.js). index.js mounts
// exactly this; nothing about the gate changed in the move.
//
// Compare digests rather than the raw strings: timingSafeEqual needs
// equal-length inputs, and hashing first removes any timing signal from
// length or content.
import { createHash, timingSafeEqual } from 'node:crypto';

export function apiAuth(token) {
  const tokenDigest = createHash('sha256').update(String(token)).digest();
  return (req, res, next) => {
    const auth = req.headers.authorization || '';
    const provided = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const providedDigest = createHash('sha256').update(provided).digest();
    if (!timingSafeEqual(providedDigest, tokenDigest)) {
      // Enough shape to diagnose a mismatch from the log, never enough to
      // leak the secret: length + first 4 chars. "He re-pasted it twice"
      // is the moment guessing has to stop.
      console.log(`auth reject ${req.method} ${req.path}: header ${req.headers.authorization ? `present, scheme "${String(req.headers.authorization).split(' ')[0]}", token len ${provided.length}, starts "${provided.slice(0, 4)}"` : 'MISSING entirely'}`);
      // the spoken surface must FAIL AUDIBLY: its Shortcut speaks the `text`
      // field, and a bare 401 left Siri silently mute for a whole morning
      if (req.path === '/ask/sync' || req.path === '/ask/audio') return res.status(401).json({ error: 'unauthorized', text: 'Nova cannot verify this Shortcut — the token does not match. Recopy it from Settings.' });
      return res.status(401).json({ error: 'unauthorized' });
    }
    next();
  };
}
