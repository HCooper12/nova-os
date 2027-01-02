// THE VOICE CHAT AND THE RECORD — pure helpers, so the rules are testable
// outside the 9,000-line App.
//
// His ask, 25 Sep 2026: "Anything that I speak with Nova about should always
// appear in this voice chat as a historical record." The voice chat was each
// device's own localStorage; the record (server/lib/conversationLog.js) is
// the one history every door writes to. Two directions:
//   up:   every settled line in the voice chat is mirrored to the record,
//         keyed by an id made from this device + the line's own time + who,
//         so a retry or an edit never duplicates;
//   down: the Voice screen merges in the record's lines it does not have
//         (another device, Siri, the Action Button), in time order.
//
// LINES THAT SHARE A MILLISECOND (25 Sep, found in the record itself). A
// brief pushes a dozen lines into the chat in one setState, all stamped the
// same `Date.now()`, so device+time+who collided: the delivered map could
// remember one of them, the others were "pending" forever and went up again
// on every sync (twelve lines, four times over, in the file). An id now also
// carries the line's ordinal among its same-time twins, and a line counts as
// delivered when its wording went up under ANY ordinal, so a trim of the
// chat's front never re-posts a group.

const WHO = new Set(['you', 'nova', 'system']);
// A specialist's line in the voice chat (who: 'coach' | 'leader') is the
// platform answering: it goes up as a 'nova' row with `by` naming who spoke
// (29 Sep, the consult rail). Before, those lines never reached the record.
const AGENT_WHO = new Set(['coach', 'leader']);

// 'iPhone' / 'iPad' / 'Mac' / 'Windows' / '' from a user agent. Named on each
// line so "which device did I say that on" is answerable.
export function deviceName(ua = '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return '';
}

// A per-device id, made once and kept. Never derived from anything personal.
export function deviceId(storage) {
  try {
    const have = storage?.getItem('novaos.deviceId');
    if (have && /^[a-z0-9]{6,16}$/.test(have)) return have;
    const made = Math.random().toString(36).slice(2, 10).padEnd(8, '0');
    storage?.setItem('novaos.deviceId', made);
    return made;
  } catch {
    return 'nostore0';
  }
}

// The ids of every line in the chat, in order: a line's own `cid` (a line
// that came down from the record) or device-time-who, with `-<n>` for the
// second and later lines that share a time and a speaker.
export function chatIds(chat, dev) {
  const seen = new Map();
  return (chat || []).map((m) => {
    if (m?.cid) return m.cid;
    const base = `${dev}-${m?.at}-${m?.who}`;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  });
}

export const cidOf = (m, dev) => m.cid || `${dev}-${m.at}-${m.who}`;

// Small, stable fingerprint of a line's text, so "already sent this version"
// is remembered without storing his words twice on the device.
export function textKey(text) {
  const s = String(text || '');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length}:${h.toString(36)}`;
}

// Was this wording delivered under this id, or under any twin of it?
function delivered(synced, id, key) {
  if (!synced) return false;
  if (synced[id] === key) return true;
  const base = id.replace(/-\d+$/, '');
  if (synced[base] === key) return true;
  const prefix = `${base}-`;
  for (const k in synced) if (k.startsWith(prefix) && /^\d+$/.test(k.slice(prefix.length)) && synced[k] === key) return true;
  return false;
}

// The lines the record does not yet have in their current wording. A line
// still streaming or typing is not settled; a line with no clock or no words
// is not a line anyone said.
export function pendingTurns(chat, synced, { dev, device = '' } = {}) {
  const out = [];
  const ids = chatIds(chat, dev);
  (chat || []).forEach((m, i) => {
    if (!m || m.streaming || m.typing || !(WHO.has(m.who) || AGENT_WHO.has(m.who))) return;
    if (typeof m.text !== 'string' || !m.text.trim() || !Number.isFinite(m.at)) return;
    const id = ids[i];
    if (delivered(synced, id, textKey(m.text))) return;
    const agent = AGENT_WHO.has(m.who);
    out.push({
      id, at: new Date(m.at).toISOString(), who: agent ? 'nova' : m.who, text: m.text,
      via: m.via || 'voice',
      ...((m.device || device) ? { device: m.device || device } : {}),
      ...(agent ? { by: m.who } : (m.by ? { by: m.by } : {})),
      ...(Array.isArray(m.from) && m.from.length ? { from: m.from } : {}),
      ...answeredBy(m),
      // a line about a project attached to the conversation (1 Nov 2026):
      // the record files it to that project's transcript too
      ...(typeof m.projectId === 'string' && /^([0-9a-f]{8}|repo|atlas|wren)$/.test(m.projectId) ? { projectId: m.projectId } : {}),
    });
  });
  return out;
}

// The record's lines merged into the local chat: anything the chat already
// holds (by id) is left exactly as it is, so a line with its panels and
// buttons is never replaced by the plain record copy.
export function mergeRecord(chat, turns, { dev } = {}) {
  const local = chat || [];
  const have = new Set(chatIds(local, dev));
  const incoming = [];
  for (const t of turns || []) {
    if (!t?.id || have.has(t.id) || !WHO.has(t.who)) continue;
    const at = Date.parse(t.at);
    if (!Number.isFinite(at)) continue;
    incoming.push({
      at, who: t.who, text: t.text, via: t.via, device: t.device, cid: t.id, fromRecord: true,
      ...(t.by ? { by: t.by } : {}), ...(Array.isArray(t.from) ? { from: t.from } : {}),
      ...answeredBy(t),
    });
  }
  if (!incoming.length) return local;
  // stable by time; a local line with no clock keeps its place at the front
  return [...local, ...incoming].map((m, i) => ({ m, i }))
    .sort((a, b) => ((a.m.at ?? -Infinity) - (b.m.at ?? -Infinity)) || (a.i - b.i))
    .map(({ m }) => m);
}

// AN ANSWER THE MAC BROUGHT BACK (1 Jan 2027). A job he handed off (a reel
// watched, a brief researched) finishes on the Mac, which writes its result
// into the record under `ft-<record>` (server/lib/followThrough.js). His
// report: he asks, leaves, comes back, and nothing is there. Such a line is
// an answer to him however late it lands, so the thread never folds it away
// (src/novaThreadFacts.js lineKinds) and the app says so once when it arrives.
export const isReturned = (m) => /^ft-[a-z0-9]/i.test(String(m?.cid || ''));

// The returned lines a merge has just brought into this thread, oldest
// first. Old ones are not news: a fresh install reading months of record
// must not announce every job he ever ran. Pure.
export const RETURNED_NEWS_MS = 24 * 3600_000;
export function returnedArrivals(before, after, { now = Date.now(), keepMs = RETURNED_NEWS_MS } = {}) {
  const had = new Set((before || []).filter(isReturned).map((m) => m.cid));
  return (after || []).filter((m) => isReturned(m) && !had.has(m.cid) && m.who === 'nova'
    && Number.isFinite(m.at) && now - m.at >= 0 && now - m.at < keepMs);
}

// WHAT BECAME OF A JOB HE STARTED (2 Jan 2027, his yes: the card said "Done on
// your word" with a green tick while the work had only begun). The server puts
// the job's id on the receipt while it runs (`acted.job`, lib/verbs.js), and
// the line it comes back on carries the same id. A receipt without one did its
// work at once and is simply done. Pure.
//   'done' | 'queued' | 'started' | 'landed' | 'failed'
const jobOfLine = (m) => (isReturned(m) ? String(m.cid).slice(3).replace(/-r\d+$/, '') : null);
export const cameBack = (job, lines) => !!job && (lines || []).some((x) => jobOfLine(x) === job);
const FAILED_LINE = /^Sir, .+ did not finish: /;
export function jobState(m, lines) {
  const job = m?.acted?.job;
  if (!job) return 'done';
  // a brief shown on its own card in this thread leaves no returned line
  if (m.research?.status === 'done') return 'landed';
  const back = (lines || []).filter((x) => jobOfLine(x) === job).pop(); // a retry's line is the later one
  if (back) return FAILED_LINE.test(String(back.text || '')) ? 'failed' : 'landed';
  if (m.research?.status === 'error') return 'failed';
  return m.acted.research?.queued ? 'queued' : 'started';
}

// The receipt's second line, in both voice screens.
export const ACTED_WORDS = {
  done: 'Done on your word', landed: 'Done on your word', started: 'Started on your word',
  queued: 'Queued for tonight, on your word', failed: 'Started on your word, did not finish',
};

const VIA_WORDS = { siri: 'Siri', 'action-button': 'Action Button' };

// Where a line came from, for the voice chat's small time label — only when
// it is not this device's own screen, so his own thread stays quiet.
export function whereLabel(m, { device = '' } = {}) {
  if (VIA_WORDS[m?.via]) return VIA_WORDS[m.via];
  if (m?.fromRecord && m.device && m.device !== device) return `on your ${m.device}`;
  return null;
}

// WHO ANSWERED, the fields a line carries (and the record keeps): a local
// answer says so, with the reason when it stood in for Claude; since 27 Oct
// an answer Claude gave because this Mac could not (local first, escalated:
// server/lib/textLane.js, askDispatch.js) says so too, with why. An ordinary
// Claude answer carries none of these, so the line shape it always had is
// unchanged. One function for both directions (pendingTurns up, mergeRecord
// down) and for App.jsx's poll, so the three cannot drift apart; the
// server's mirror is cleanVia in server/lib/conversationLog.js.
export function answeredBy(m) {
  if (!m || typeof m !== 'object') return {};
  const reason = typeof m.reason === 'string' && m.reason.trim() ? m.reason.trim() : '';
  if (m.provider === 'local') return { provider: 'local', ...(m.fallback ? { fallback: true } : {}), ...(reason ? { reason } : {}) };
  if (m.provider === 'claude' && m.escalated === true) return { provider: 'claude', escalated: true, ...(reason ? { reason } : {}) };
  return {};
}

// The server's reason, first letter lower-cased unless it opens on a proper noun.
function reasonPhrase(m) {
  const r = typeof m.reason === 'string' ? m.reason.trim().replace(/[.\s]+$/, '') : '';
  if (!r) return '';
  return /^(Claude|Nova|Anthropic|Ollama|I)\b/.test(r) ? r : r.charAt(0).toLowerCase() + r.slice(1);
}

// Which engine answered, as a small meta phrase: a local answer says so, and
// so does a Claude answer this Mac handed up ("asked Claude · why"); an
// ordinary Claude answer says nothing. A fallback adds the server's reason.
export function providerNote(m) {
  if (m?.provider === 'claude' && m.escalated === true) {
    const r = reasonPhrase(m);
    return `asked Claude${r ? ` · ${r}` : ''}`;
  }
  if (m?.provider !== 'local') return null;
  const r = reasonPhrase(m);
  return `answered on this Mac${m.fallback && r ? ` · ${r}` : ''}`;
}

// What code did beside the reply, said quietly in the same meta line and
// never spoken: "took back 2 cards: …" (server/lib/coachProposals.js
// withdrawnNote). Absent on every other line.
export function receiptNote(m) {
  const r = typeof m?.receipt === 'string' ? m.receipt.trim() : '';
  return r || null;
}

// A job's consult roster (server/lib/consult.js) trimmed to what the record
// keeps: who was asked, what, how long, whether it answered, and the answer.
// Mirrors trimForRecord on the server, which the client cannot import.
export function trimConsult(roster) {
  if (!Array.isArray(roster) || !roster.length) return null;
  return roster.map((a) => ({
    agent: a.agent,
    question: String(a.question || '').slice(0, 500),
    ms: Number.isFinite(a.ms) ? a.ms : null,
    ok: a.ok === true,
    answer: a.ok ? String(a.answer || '').slice(0, 4000) : String(a.error || 'no answer').slice(0, 500),
  }));
}
