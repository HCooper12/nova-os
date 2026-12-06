import { Router } from 'express';
import {
  readGrowthView, startFocus, recordTry, recordSkip, recordAsk, setVerdict, setKnownFor, markGuideSeen, sortWork, promoteNext,
} from '../lib/leaderGrowth.js';

// THE LEADER, BUILT AROUND HIS GROWTH (mockup 124; the contract is in
// design/LEADER-124-BUILD.md). One read and eight writes. Every write but
// guide-seen files an Inbox record and returns its id as `receiptId`, so the
// screen's Undo is the Inbox's own undo; each also hands back the whole view
// as `growth`, so the screen redraws from one answer.
//
//   GET  /leader/growth
//   POST /leader/growth/focus      {catalogueId, when?: 'next'}
//
// A focus he chose to start "when this focus ends" starts on the day after
// that one's 14th, at the first read or write that day (or the daily run).
//   POST /leader/growth/try        {kind: landed|half|flat, note?}
//   POST /leader/growth/skip       {note?}
//   POST /leader/growth/ask        {question, answer}
//   POST /leader/growth/verdict    {lookBackId, key: strength|blind|style, verdict: y|n|null, tell?}
//   POST /leader/growth/known      {text}
//   POST /leader/growth/guide-seen {}
//   POST /leader/growth/work       {id, action: sorted|wrong}
export function leaderGrowthRouter(vaultPath) {
  const router = Router();
  const body = (req) => (req.body && typeof req.body === 'object' ? req.body : {});
  // the next focus, due today, starts before anything is read or written
  const promote = () => promoteNext(vaultPath).catch((e) => { if (e?.unreadable) throw e; console.error(`leader: the next focus could not start: ${e?.message || e}`); });
  const write = (fn) => async (req, res) => {
    try {
      await promote();
      const out = await fn(body(req));
      let growth = null;
      try { growth = await readGrowthView(); } catch { /* the write stands; the screen reads again */ }
      res.json({ ...out, growth });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message });
    }
  };

  router.get('/leader/growth', async (req, res) => {
    try {
      await promote();
      res.json(await readGrowthView());
    } catch (err) { res.status(err.status || 500).json({ ok: false, error: err.message }); }
  });

  router.post('/leader/growth/focus', write((b) => startFocus(vaultPath, { catalogueId: b.catalogueId, when: b.when ?? null })));
  router.post('/leader/growth/try', write((b) => recordTry(vaultPath, { kind: b.kind, note: typeof b.note === 'string' ? b.note : '', via: 'tap' })
    .then(({ undoData: _u, ...out }) => out)));
  router.post('/leader/growth/skip', write((b) => recordSkip(vaultPath, { note: typeof b.note === 'string' ? b.note : '' })));
  router.post('/leader/growth/ask', write((b) => recordAsk(vaultPath, { question: b.question, answer: b.answer })));
  router.post('/leader/growth/verdict', write((b) => setVerdict(vaultPath, {
    lookBackId: b.lookBackId, key: b.key, verdict: b.verdict ?? null, tell: typeof b.tell === 'string' ? b.tell : '',
  })));
  router.post('/leader/growth/known', write((b) => setKnownFor(vaultPath, { text: b.text })));
  router.post('/leader/growth/guide-seen', write(() => markGuideSeen()));
  router.post('/leader/growth/work', write((b) => sortWork(vaultPath, { id: b.id, action: b.action })));

  return router;
}
