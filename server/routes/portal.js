// /api/portal: his Mac's screen on his phone (lib/macPortal.js). These
// routes are Bearer-checked like every other; the WebSocket itself is opened
// with the one-use ticket POST /portal/open hands back. No route here ever
// logs or echoes a body: /portal/open can carry his Mac's password.
import { Router } from 'express';

export function portalRouter({ portal } = {}) {
  const router = Router();
  const lib = async () => portal || import('../lib/macPortal.js');

  router.get('/portal/status', async (req, res) => {
    try {
      const s = await (await lib()).portalStatus();
      // the phone asks only when a step waits or he opens his Mac: wanted while
      // off, so Nova reminds him the next time he is at it (lib/sharingNudge.js)
      if (s?.sharing === 'off') import('../lib/sharingNudge.js').then((n) => n.noteWanted()).catch(() => {});
      res.json(s);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // A ticket for /api/portal/socket. With his account name and password:
  // `remember` keeps them in his login Keychain (the ticket then carries
  // nothing), otherwise the ticket carries them in memory for this one
  // session. Without them, a remembered pair must exist, else 409.
  router.post('/portal/open', async (req, res) => {
    try {
      const P = await lib();
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const given = (v) => typeof v === 'string' && v !== '';
      const viewOnly = body.viewOnly === true;
      const ticketArgs = { viewOnly, stepId: body.stepId ?? null, device: body.device ?? null };
      const extra = {};
      let issued;
      if (given(body.username) || given(body.password)) {
        const bad = P.validateCredential({ username: body.username, password: body.password });
        if (bad) return res.status(400).json({ error: bad });
        let remembered = false;
        if (body.remember === true) {
          try {
            await P.rememberCredential({ username: body.username, password: body.password });
            remembered = true;
          } catch (e) {
            // the session still opens on the password he just gave; the
            // answer says plainly that it was not kept
            extra.rememberError = e.message;
          }
        }
        extra.remembered = remembered;
        issued = P.issueTicket({ ...ticketArgs, credential: remembered ? null : { username: body.username, password: body.password } });
      } else {
        if (!(await P.hasCredential())) return res.status(409).json({ needsPassword: true, error: "Nova needs your Mac's password once" });
        issued = P.issueTicket(ticketArgs);
      }
      // send, not json: lib/idempotency.js keeps json answers on disk to
      // replay them, and a ticket is one use and must never be kept
      res.set('Cache-Control', 'no-store');
      res.status(200).type('application/json').send(JSON.stringify({ ...issued, path: P.SOCKET_PATH, ...extra }));
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/portal/forget', async (req, res) => {
    try {
      const { removed } = await (await lib()).forgetCredential();
      res.json({ ok: true, removed });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/portal/close', async (req, res) => {
    try {
      res.json({ closed: (await lib()).closePortal() });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/portal/sessions', async (req, res) => {
    try {
      res.json({ sessions: (await lib()).readSessions({ limit: req.query.limit ?? 20 }) });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  return router;
}
