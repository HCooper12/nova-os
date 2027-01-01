import express from 'express';
import { sendJson } from '../lib/compressJson.js';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { setSeen, startCapture, approveRecord, discardRecord, undoRecord, redoRecord, reopenRecord, retryRecord, rerouteRecord, addCaptureToRotation, keepAsLink, MODES } from '../lib/inbox.js';
import { listRecords, getRecord, recentInbox } from '../lib/inboxStore.js';
import { quietQuestions } from '../lib/inboxPolicy.js';
import { hearClosure } from '../lib/concernClose.js';

// What the Shortcut says back (mockup 146). Words only for what has really
// happened: a record that exists has reached the Mac; nothing is "saved"
// until the record says it was. Pure, so the tests read the same sentences.
const READING = {
  'recipe-video': 'Nova has it, reading the recipe now. A notification says when it is saved.',
  video: 'Nova has it, watching it now. It files itself when it is done.',
  study: 'Nova has it, reading the channel now. The study lands in your Inbox.',
  ingest: 'Nova has it, reading it now. It lands in your Inbox.',
};
export function syncWordsNow(record) {
  if (!record || record.status !== 'classifying') return null;
  return READING[record.kind] || null;
}
export function syncWordsDone(r) {
  if (r.status === 'filed') return `Saved: ${r.destination || 'filed'}.`;
  if (r.status === 'pending') return `Drafted as "${r.decision?.title || 'a capture'}". Say yes in the app or approve it in your Inbox.`;
  const cause = r.stages?.read?.cause || r.stages?.saved?.cause || r.error || 'it stopped without saying why';
  return `That didn't save: ${String(cause).replace(/\.$/, '')}. It is kept in your Inbox.`;
}

export function inboxRouter(vaultPath) {
  const router = express.Router();

  router.post('/inbox/capture', async (req, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) return res.status(400).json({ error: 'text is required' });
      if (text.length > 4000) return res.status(400).json({ error: 'capture is too long (4000 chars max)' });
      const mode = MODES.includes(req.body?.mode) ? req.body.mode : 'auto-high';
      const source = req.body?.source === 'voice' ? 'voice' : 'text';
      const dest = req.body?.dest === 'wishlist' ? 'wishlist' : null;
      // a share-sheet Shortcut says so with `door: "share"` (mockup 146): a
      // recipe it becomes earns its one "Recipe saved" push and island receipt
      const door = req.body?.door === 'share' ? 'share' : null;
      // "my shoulder is fine" typed into the box closes it, rather than filing a note about it
      const closing = await hearClosure(vaultPath, text, { source }).catch(() => null);
      if (closing?.whole && closing.acted) return res.json({ id: closing.acted.recordId, status: 'filed', kind: 'act' });
      const record = await startCapture(vaultPath, { text, source, mode, dest, door });
      // `kind` says which lane took it (a recipe import, a video watch, a channel study, research), so a door can say what Nova decided
      res.json({ id: record.id, status: record.status, kind: record.kind || null });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // Spoken capture for the Siri Shortcut: same rails as /inbox/capture, but
  // holds the connection (with a whitespace drip so iOS never sees silence)
  // until the classifier settles, then answers with a SPEAKABLE `text` —
  // "filed as…", "drafted — approve it", or the honest error. One request
  // in, one sentence out.
  router.post('/inbox/capture/sync', async (req, res) => {
    try {
      const text = String(req.body?.text || '').trim();
      if (!text) return res.status(400).json({ error: 'text is required', text: 'Nova heard nothing to capture.' });
      if (text.length > 4000) return res.status(400).json({ error: 'too long', text: 'Keep a spoken capture shorter, sir.' });
      // the Shortcuts placeholder trap, said OUT LOUD instead of filed as a
      // mystery draft: this exact literal means the text field holds typed
      // words where the blue variable chip should be
      if (/^provided input$/i.test(text)) {
        return res.status(400).json({ error: 'placeholder input', text: 'Your Shortcut sent the literal words Provided Input — in the text field, delete them and insert Provided Input as the blue variable chip instead.' });
      }
      const closing = await hearClosure(vaultPath, text, { direct: true }).catch(() => null);
      if (closing?.whole && closing.acted) return res.json({ id: closing.acted.recordId, status: 'filed', text: closing.said });
      // door 'share' (mockup 146): it came from another app, so a recipe it
      // becomes earns its one "Recipe saved" push (lib/notifyPolicy.js)
      const record = await startCapture(vaultPath, { text, source: 'voice', mode: req.body?.mode === 'review-all' ? 'review-all' : 'auto-high', door: 'share' });
      // A LINK THAT TAKES A WHILE answers at once, with the truth (mockup 146
      // frame 4): it has reached the Mac and is being read. "Sent to Nova"
      // used to stand for all of it before anything had happened.
      const now = syncWordsNow(record);
      if (now) return res.json({ id: record.id, status: record.status, kind: record.kind || null, text: now });

      res.set('Content-Type', 'application/json');
      res.flushHeaders();
      const keepalive = setInterval(() => { try { res.write(' '); } catch { /* client gone */ } }, 3000);
      const finish = (payload) => { clearInterval(keepalive); res.end(JSON.stringify(payload)); };

      const deadline = Date.now() + 60_000;
      while (Date.now() < deadline) {
        if (res.writableEnded || res.destroyed) { clearInterval(keepalive); return; }
        const r = await getRecord(record.id);
        if (r && r.status !== 'classifying') {
          return finish({ id: r.id, status: r.status, text: syncWordsDone(r) });
        }
        await new Promise((s) => setTimeout(s, 500));
      }
      finish({ id: record.id, status: 'classifying', text: 'Nova has it and is still filing it. Check the Inbox in a moment.' });
    } catch (e) {
      if (res.headersSent) { try { res.end(JSON.stringify({ error: e.message, text: `That didn't work: ${e.message}` })); } catch { /* gone */ } return; }
      res.status(500).json({ error: e.message, text: `That didn't work: ${e.message}` });
    }
  });

  // Calendar follow-up answered "done" → deterministic journal receipt on
  // the rails (filed immediately — the tap IS the approval — and undoable).
  router.post('/followups', async (req, res) => {
    try {
      const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 120) : '';
      if (!label) return res.status(400).json({ error: 'label is required' });
      const time = typeof req.body?.time === 'string' ? req.body.time.slice(0, 5) : '';
      const { fileDecision } = await import('../lib/inbox.js');
      const { createRecord, updateRecord } = await import('../lib/inboxStore.js');
      const { randomUUID } = await import('node:crypto');
      const decision = {
        route: 'journal',
        confidence: 'high',
        title: `✓ ${label}`,
        reason: 'Calendar follow-up — confirmed done.',
        payload: { text: `✓ ${label}${time ? ` (${time} on the calendar)` : ''} — done.`, category: 'system', author: 'nova', label: 'Calendar follow-up' },
      };
      const record = await createRecord({
        id: randomUUID().slice(0, 8),
        kind: 'followup',
        text: `✓ ${label}`,
        source: 'calendar',
        mode: 'auto',
        status: 'pending',
        createdAt: new Date().toISOString(),
        decision,
      });
      const { destination, undo } = await fileDecision(vaultPath, decision);
      res.json({ record: await updateRecord(record.id, { status: 'filed', destination, undoData: undo, filedAt: new Date().toISOString(), auto: true }) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/research', async (req, res) => {
    try {
      const { startResearch } = await import('../lib/researcher.js');
      // model: the client already asked "Opus or Sonnet?" via the
      // model-choice gate before sending this request — 'opus'/'sonnet' only.
      // his words, typed to the Researcher himself: they count when its
      // merge consults the Coach (lib/consult.js markHisWords; 3 Oct). The
      // lane trims the question, and the trimmed string is what it carries.
      const { markHisWords } = await import('../lib/consult.js');
      markHisWords(String(req.body?.question || '').trim());
      const record = await startResearch(vaultPath, req.body?.question, { model: req.body?.model });
      // asked in the conversation (the app says so): the brief comes back
      // there when it lands (lib/followThrough.js, 1 Jan 2027)
      if (req.body?.chat === true) {
        import('../lib/followThrough.js').then(({ promiseIfRunning }) => promiseIfRunning(record.id, { ask: req.body?.question, what: 'the research', verb: 'research.run', door: 'voice' })).catch(() => {});
      }
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Watch a video: accepts {url, question} or a raw {text} holding both.
  // Same rails as /research — explicit trigger, note lands pending.
  router.post('/video', async (req, res) => {
    try {
      const { startVideoWatch, extractVideoUrl } = await import('../lib/watcher.js');
      let url = String(req.body?.url || '').trim();
      let question = String(req.body?.question || '').trim();
      if (!url && req.body?.text) {
        const found = extractVideoUrl(req.body.text);
        if (!found) return res.status(400).json({ error: 'no video link found — paste the URL' });
        url = found.url;
        question = question || found.question;
      }
      const record = await startVideoWatch(vaultPath, url, question, { model: req.body?.model });
      if (req.body?.chat === true) {
        import('../lib/followThrough.js').then(({ promiseIfRunning }) => promiseIfRunning(record.id, { ask: question || url, what: "the Watcher's read", verb: 'video.watch', door: 'voice' })).catch(() => {});
      }
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // The Forge: build something from one spoken sentence. Answers IMMEDIATELY
  // with a spoken-friendly acknowledgment — the caller is usually a Shortcut
  // on his wrist, and the job reports its progress through the inbox rails
  // (agent lights, SSE) rather than by holding the request open.
  router.post('/forge', async (req, res) => {
    try {
      const { startForge } = await import('../lib/forge.js');
      const prompt = String(req.body?.prompt || req.body?.text || '').trim();
      const started = await startForge(prompt, { model: req.body?.model });
      res.json({ ...started, text: 'The Forge has it — I\'ll tell you when it\'s built.' });
    } catch (e) {
      // `text` so a spoken caller hears the reason rather than silence.
      res.status(400).json({ error: e.message, text: `I couldn't start that build: ${e.message}` });
    }
  });

  router.post('/forge/:id/stop', async (req, res) => {
    try {
      const { stopForge } = await import('../lib/forge.js');
      res.json(await stopForge(req.params.id));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/forge', async (req, res) => {
    try {
      const { listJobs } = await import('../lib/forge.js');
      res.json({ jobs: await listJobs() });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // The proof image for a finished job. Served from the job data dir, and the
  // id is pattern-checked so a crafted id can't walk out of it.
  router.get('/forge/:id/proof', async (req, res) => {
    try {
      if (!/^[a-f0-9]{6,12}$/i.test(req.params.id)) return res.status(400).json({ error: 'bad job id' });
      const { JOBS_DIR } = await import('../lib/forge.js');
      const png = path.join(JOBS_DIR, `${req.params.id}.png`);
      if (!existsSync(png)) return res.status(404).json({ error: 'no proof image for that job' });
      res.sendFile(png);
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/inbox', async (req, res) => {
    try {
      const all = await listRecords();
      const pendingCount = all.filter((r) => r.status === 'pending').length;
      // the questions Nova stopped asking, read from the whole record
      const quiet = quietQuestions(all);
      // ?recent=14 — the sync's copy (lib/inboxStore.js recentInbox); none = everything
      const days = Number(req.query.recent);
      if (Number.isFinite(days) && days > 0) {
        const { items, olderCount } = recentInbox(all, { days });
        return await sendJson(req, res, { items, pendingCount, olderCount, quiet });
      }
      await sendJson(req, res, { items: all, pendingCount, quiet });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // jobPoller-compatible: "running" while classifying, then "ready"/"error"
  router.get('/inbox/item/:id', async (req, res) => {
    try {
      const record = await getRecord(req.params.id);
      if (!record) return res.status(404).json({ error: 'not found' });
      const status = record.status === 'classifying' ? 'running' : record.status === 'error' ? 'error' : 'ready';
      res.json({ status, error: record.error || null, record });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // THE ONE-TIME SWEEP (22 Dec 2026, lib/inboxPolicy.js): what was already
  // pending under the old rules is set right. Body { dryRun: true } returns
  // exactly what it would do and touches nothing; dryRun defaults to true,
  // so only an explicit { dryRun: false } changes a record. Never at boot.
  router.post('/inbox/sweep', async (req, res) => {
    try {
      const { sweepInbox } = await import('../lib/inboxPolicy.js');
      res.json(await sweepInbox(vaultPath, { dryRun: req.body?.dryRun !== false }));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/inbox/:id/approve', async (req, res) => {
    try {
      const record = await approveRecord(vaultPath, req.params.id);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // seen: he looked, and is not deciding yet. Body { seen: false } takes it
  // back. The record stays pending either way.
  router.post('/inbox/:id/seen', async (req, res) => {
    try {
      const via = typeof req.body?.via === 'string' && /^[a-z-]{1,16}$/.test(req.body.via) ? req.body.via : null;
      const record = await setSeen(req.params.id, req.body?.seen !== false, { via });
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/inbox/:id/discard', async (req, res) => {
    try {
      const record = await discardRecord(req.params.id, req.body?.reason, { vaultPath });
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // THE MODEL CHOICE GATE, scheduled-lane half: Pattern Scout/Distill raise
  // a pending 'model-choice' card instead of running when their weekly cron
  // fires (server/lib/modelChoice.js) — this is what actually runs the
  // week's job once he picks. Discarding the SAME card (the generic
  // /discard route above already handles any pending kind) skips the week.
  router.post('/inbox/:id/model-choice', async (req, res) => {
    try {
      const { resolveWeeklyModelChoice } = await import('../lib/modelChoice.js');
      const { record } = await resolveWeeklyModelChoice(vaultPath, req.params.id, req.body?.model);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Which surfaces should still ask "Opus, or is X fine?" given his board,
  // and what "keep it" runs — read by the client's gate (App.gateModelChoice)
  router.get('/model-gates', async (req, res) => {
    try {
      const { modelGates } = await import('../lib/modelChoice.js');
      res.json({ gates: modelGates() });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // HIS TAP ONLY (Projects phase 2): a project watch Nova flagged as worth his
  // library is filed there too, as its own record with its own undo. Never
  // the weave; never without this request.
  router.post('/inbox/:id/file-to-library', async (req, res) => {
    try {
      const { fileProjectWatchToLibrary } = await import('../lib/novaProjects.js');
      res.json(await fileProjectWatchToLibrary(vaultPath, req.params.id));
    } catch (e) {
      res.status(e.code === 'missing' ? 404 : 400).json({ error: e.message, code: e.code || null });
    }
  });

  router.post('/inbox/:id/retry', async (req, res) => {
    try {
      const record = await retryRecord(vaultPath, req.params.id);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // the day plan's completion loop: done / skipped per priority, on the record itself
  router.post('/inbox/:id/priority', async (req, res) => {
    try {
      const outcome = req.body?.outcome == null ? null : String(req.body.outcome);
      const rec = await getRecord(req.params.id);
      if (rec?.kind === 'review') {
        // the same loop for a daily review's adjustments (dailyReview.setAdjustmentOutcome)
        const { setAdjustmentOutcome } = await import('../lib/dailyReview.js');
        res.json({ record: await setAdjustmentOutcome(req.params.id, req.body?.index, outcome) });
        return;
      }
      const { setPriorityOutcome } = await import('../lib/planToday.js');
      res.json({ record: await setPriorityOutcome(req.params.id, req.body?.index, outcome, { vaultPath }) });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // LOOK DEEPER (the summary Inbox, 27 Sep): the Researcher, sent after this
  // card's own question, its record carrying parentId = this card. The job id
  // IS the research record's id: poll /inbox/item/:jobId as for any research.
  // There is no stop route: a Researcher run cannot be called back once sent
  // (researcher.js keeps no handle on its children), so Stop in the app only
  // stops watching, and says so.
  router.post('/inbox/:id/deeper', async (req, res) => {
    try {
      const { startDeeper } = await import('../lib/inboxDeeper.js');
      const out = await startDeeper(vaultPath, req.params.id, { model: req.body?.model });
      res.json(out);
    } catch (e) {
      res.status(e.status || 400).json({ error: e.message });
    }
  });

  // the tag on a capture: move it to another place, or add a detail (mockup 103)
  router.post('/inbox/:id/reroute', async (req, res) => {
    try {
      const record = await rerouteRecord(vaultPath, req.params.id, { route: req.body?.route || null, detail: req.body?.detail || '' });
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // a saved recipe capture into a rotation slot (mockup 146 frame 3)
  router.post('/inbox/:id/rotation', async (req, res) => {
    try {
      const slot = String(req.body?.slot || '').trim();
      if (!slot) return res.status(400).json({ error: 'slot is required' });
      res.json(await addCaptureToRotation(vaultPath, req.params.id, slot));
    } catch (e) {
      res.status(/not found|not a recipe/.test(e.message) ? 404 : 409).json({ error: e.message });
    }
  });

  // a recipe link that could not be read, kept as a note (mockup 146 frame 6)
  router.post('/inbox/:id/keep-link', async (req, res) => {
    try {
      res.json({ record: await keepAsLink(vaultPath, req.params.id) });
    } catch (e) {
      res.status(/not found|not a recipe/.test(e.message) ? 404 : 409).json({ error: e.message });
    }
  });

  router.post('/inbox/:id/undo', async (req, res) => {
    try {
      const record = await undoRecord(vaultPath, req.params.id);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // what an Undo took off, put back exactly (lib/inbox.js redoRecord says
  // which records can be)
  router.post('/inbox/:id/redo', async (req, res) => {
    try {
      const record = await redoRecord(vaultPath, req.params.id);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // a Coach change he turned down (or approved, then undid) asked again —
  // the deck's Undo; lib/inbox.js reopenRecord says what may be reopened
  router.post('/inbox/:id/reopen', async (req, res) => {
    try {
      const record = await reopenRecord(req.params.id);
      res.json({ record });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}
