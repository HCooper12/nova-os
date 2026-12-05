#!/usr/bin/env node
// HOW QUICKLY DID HE HEAR SOMETHING? (15 Oct 2026)
//
// His note, off E.V. in Brand New Day: "I especially like how quickly Peter's
// AI responds. A lot of the time it doesn't feel like Nova does that." This
// reads the receipts the app now posts for every ask (surface 'ask' in
// server/data/voice/turns.json, server/lib/voiceTurns.js) and prints the
// waits, so "is it quicker?" is a number rather than a feeling:
//
//   ackMs         the ask leaving the device → the ack starting to play
//   firstTextMs   → the first words of the reply arriving
//   firstAudioMs  → the reply's first sentence starting to play
//
// and, from the 18 Oct build on, when the receipts carry them:
//   preAskMs          his words back from the Mac → the ask leaving (client time)
//   firstSpeakableMs  → the first text that is not a withheld VIS/document body
//   droppedSentences  sentences shown as text with no voice (a sum, not a wait)
//
// by device (iPhone vs Mac, from the user agent) and lane (nova, coach,
// leader, reflex), then by place (gym, driving, desk, phone; src/where.js).
// p50 and p95, with the count each is drawn from, and an
// honest line when there is nothing to read.
//
// From 18 Oct it opens with a LISTENING table per device: per trigger (what
// opened the mic), the heard rate, how the turns ended, the median time for
// the mic to open, and how many never opened.
//
// From 22 Nov it ends with THE NETWORK AGAINST THE MAIN THREAD (src/turnNet.js),
// per spoken ask that carries it: for the upload and the ask, the time the
// code waited / the network's own time (their difference sat waiting for the
// main thread); the polls until the first reply (how many, the summed and
// worst main-thread wait, how many opened a new connection); the 100 ms
// watchdog's worst and summed lateness; and what refreshed beside the turn.
//
//   node scripts/voice-latency.mjs                 # server/data/voice/turns.json
//   node scripts/voice-latency.mjs --file x.json   # another copy
//   node scripts/voice-latency.mjs --since 2026-10-15
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const dataDir = process.env.NOVA_DATA_DIR || path.join(ROOT, 'server', 'data');
const file = opt('--file') || path.join(dataDir, 'voice', 'turns.json');
const since = opt('--since');

if (!existsSync(file)) {
  console.log(`No receipts yet: ${file} does not exist. Ask Nova something from the app, then run this again.`);
  process.exit(0);
}
let turns = [];
try { turns = JSON.parse(readFileSync(file, 'utf8')).turns || []; } catch (e) {
  console.log(`Could not read ${file}: ${e.message}`);
  process.exit(1);
}
const inRange = (t) => !since || String(t.at || '') >= since;
// THE LISTENING TABLE (18 Oct 2026): per trigger (what opened the mic), how
// often it heard him, how the turns ended, and the median wait for the mic to
// open. Receipts from before the listening fields read as trigger '?'.
// `deaf` leaves out the mics Nova opened by itself and the turns he tapped
// shut (server/lib/voiceTurns.js listeningTable).
const { listeningTable } = await import(path.join(ROOT, 'server', 'lib', 'voiceTurns.js'));
const listening = listeningTable(turns.filter(inRange));
if (listening.turns) {
  const device = (ua = '') => (/iPhone|iPad/.test(ua) ? 'iPhone' : /Macintosh/.test(ua) ? 'Mac' : 'other');
  const printTable = (label, tbl) => {
    if (!tbl.turns) return;
    console.log(`listening, ${label}: ${tbl.turns} turn(s), ${tbl.deaf} heard nothing on a mic he opened (the health count)`);
    console.log(`  ${'trigger'.padEnd(13)} ${'n'.padStart(4)} ${'heard'.padStart(9)}  ${'mic open p50'.padEnd(13)} ${'never'.padStart(5)}  ended by`);
    for (const g of tbl.groups) {
      const rate = `${g.heard}/${g.n}`.padStart(5) + ` ${String(Math.round((100 * g.heard) / g.n)).padStart(3)}%`;
      const open = g.micOpenMedianMs === null ? '—' : `${g.micOpenMedianMs}ms`;
      const ended = Object.entries(g.endedBy).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
      console.log(`  ${g.trigger.padEnd(13)} ${String(g.n).padStart(4)} ${rate}  ${open.padEnd(13)} ${String(g.neverOpened).padStart(5)}  ${ended}`);
    }
    console.log('');
  };
  const scoped = turns.filter(inRange);
  for (const d of ['iPhone', 'Mac', 'other']) printTable(d, listeningTable(scoped.filter((t) => device(t.ua) === d)));
}

const asks = turns.filter((t) => t.surface === 'ask' && inRange(t));
if (!asks.length) {
  console.log(`${turns.length} receipt(s) in ${file}, none of them an ask${since ? ` since ${since}` : ''}. The app posts one per question from the 15 Oct build on.`);
  process.exit(0);
}

const device = (ua = '') => (/iPhone|iPad/.test(ua) ? 'iPhone' : /Macintosh/.test(ua) ? 'Mac' : 'other');
const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
// the newer columns appear only once some receipt carries them, so a file
// from before 18 Oct prints exactly as it did
const NEWER = ['preAskMs', 'firstSpeakableMs'];
const FIELDS = ['ackMs', 'firstTextMs', 'firstAudioMs', ...NEWER.filter((f) => asks.some((t) => Number.isFinite(t[f])))];
const fmt = (vals) => {
  if (!vals.length) return '        —        ';
  const s = [...vals].sort((a, b) => a - b);
  return `${String(pct(s, 50)).padStart(6)} ${String(pct(s, 95)).padStart(6)} n=${String(s.length).padEnd(3)}`;
};

const groups = new Map();
for (const t of asks) {
  const key = `${device(t.ua)} · ${t.lane || '?'}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(t);
}
// WHERE HE WAS (src/where.js, from the 15 Oct place build on): the same
// waits by place. A receipt from before it has no place and reads '?'.
const places = new Map();
for (const t of asks) {
  const key = t.place || '?';
  if (!places.has(key)) places.set(key, []);
  places.get(key).push(t);
}
const first = asks[0].at?.slice(0, 16) || '?';
const last = asks.at(-1).at?.slice(0, 16) || '?';
console.log(`${asks.length} ask(s), ${first} → ${last} UTC (he is AEST, +10)\n`);
console.log(`${'device · lane'.padEnd(20)} ${FIELDS.map((f) => `${f.padEnd(10)} p50    p95`.padEnd(26)).join(' ')}`);
for (const [key, rows] of [...groups.entries()].sort()) {
  const cols = FIELDS.map((f) => fmt(rows.map((r) => r[f]).filter((v) => Number.isFinite(v))).padEnd(26));
  console.log(`${`${key} (${rows.length})`.padEnd(20)} ${cols.join(' ')}`);
}
console.log(`\n${'place'.padEnd(20)} ${FIELDS.map((f) => `${f.padEnd(10)} p50    p95`.padEnd(26)).join(' ')}`);
for (const [key, rows] of [...places.entries()].sort()) {
  const cols = FIELDS.map((f) => fmt(rows.map((r) => r[f]).filter((v) => Number.isFinite(v))).padEnd(26));
  console.log(`${`${key} (${rows.length})`.padEnd(20)} ${cols.join(' ')}`);
}
// HIS LAST WORD → NOVA'S FIRST WORD (9 Nov 2026). His Siri recording that
// day was the bar: Siri began answering inside a second of his last word.
// For each spoken turn on Nova's own ears that an ask followed within 30 s:
//   tailMs (the hold he sat through) + txMs (the Mac writing it down)
//   + preAskMs (the client) + firstAudioMs (ack or first sentence playing)
// is the silence he heard. Older receipts carry no tailMs and are left out.
const voice = turns.filter((t) => t.surface === 'voice' && t.heard && Number.isFinite(t.tailMs) && inRange(t));
const chain = [];
for (const v of voice) {
  const vAt = Date.parse(v.at);
  const ask = asks.find((a) => { const d = Date.parse(a.at) - a.ms - vAt; return d >= -2000 && d <= 30_000; });
  if (!ask) continue;
  const first = Number.isFinite(ask.firstAudioMs) ? ask.firstAudioMs : Number.isFinite(ask.ackMs) ? ask.ackMs : null;
  if (first === null) continue;
  chain.push({ at: v.at, route: v.micRoute || '?', tail: v.tailMs, tx: v.txMs || 0, pre: ask.preAskMs || 0, first, total: v.tailMs + (v.txMs || 0) + (ask.preAskMs || 0) + first });
}
if (chain.length) {
  const s = chain.map((c) => c.total).sort((a, b) => a - b);
  console.log(`\nHIS LAST WORD → NOVA'S FIRST WORD, ${chain.length} turn(s) with the full chain: p50 ${pct(s, 50)}ms, p95 ${pct(s, 95)}ms (Siri on 9 Nov: under 1000ms)`);
  console.log(`  ${'when (UTC)'.padEnd(17)} ${'mic'.padEnd(10)} ${'hold'.padStart(6)} ${'ears'.padStart(6)} ${'client'.padStart(6)} ${'first audio'.padStart(11)} ${'total'.padStart(7)}`);
  for (const c of chain.slice(-12)) console.log(`  ${c.at.slice(0, 16).padEnd(17)} ${c.route.padEnd(10)} ${String(c.tail).padStart(6)} ${String(c.tx).padStart(6)} ${String(c.pre).padStart(6)} ${String(c.first).padStart(11)} ${String(c.total).padStart(7)}`);
} else {
  console.log('\nHIS LAST WORD → NOVA\'S FIRST WORD: no receipt carries tailMs yet (the 9 Nov build adds it); the next spoken turn on the new build will.');
}
const acked = asks.filter((t) => t.ackText);
const heard = acked.filter((t) => Number.isFinite(t.ackMs));
if (acked.length) console.log(`\n${acked.length} ask(s) came with an ack; ${heard.length} of them were heard (the rest were dropped because the answer caught up, or speech was off).`);
const withDrops = asks.filter((t) => Number.isFinite(t.droppedSentences));
if (withDrops.length) {
  const dropped = withDrops.reduce((n, t) => n + t.droppedSentences, 0);
  const turnsHit = withDrops.filter((t) => t.droppedSentences > 0).length;
  console.log(`droppedSentences: ${dropped} sentence(s) shown without a voice, across ${turnsHit} of ${withDrops.length} ask(s) that report it.`);
}
const slow = asks.filter((t) => typeof t.preAskSlowest === 'string');
if (slow.length) {
  const by = new Map();
  for (const t of slow) { const k = t.preAskSlowest.split(':')[0]; by.set(k, (by.get(k) || 0) + 1); }
  console.log(`preAskSlowest (the slowest step before the ask left, when it took 50ms or more): ${[...by.entries()].map(([k, n]) => `${k} ${n}`).join(', ')}`);
}

// THE NETWORK AGAINST THE MAIN THREAD (22 Nov 2026, src/turnNet.js). Which of
// three things costs the seconds: a slow path (net is long), a busy main
// thread (rt well above net, and the watchdog late), or a dead connection
// being re-made (new connections on the polls, a long connect). Receipts from
// before the 22 Nov build carry none of these and are left out, not zeroed.
const measured = asks.filter((t) => ['txRtMs', 'askRtMs', 'pollN', 'stallMaxMs', 'sync'].some((k) => t[k] !== undefined));
if (measured.length) {
  const pair = (rt, net) => (Number.isFinite(rt) ? `${rt}/${Number.isFinite(net) ? net : '?'}` : '—');
  const held = (rt, net) => (Number.isFinite(rt) && Number.isFinite(net) ? Math.max(0, rt - net) : null);
  const or = (v) => (Number.isFinite(v) ? String(v) : '—');
  console.log(`\nTHE NETWORK AGAINST THE MAIN THREAD, ${measured.length} spoken ask(s) measured (ms; rt/net = what the code waited / what the network took)`);
  console.log(`  ${'when (UTC)'.padEnd(17)} ${'lane'.padEnd(7)} ${'upload rt/net'.padStart(13)} ${'ask rt/net'.padStart(11)} ${'polls'.padStart(5)} ${'poll held sum/max'.padStart(17)} ${'new conn'.padStart(8)} ${'stall max/sum'.padStart(13)}  sync`);
  for (const t of measured.slice(-12)) {
    const polls = Number.isFinite(t.pollN) ? String(t.pollN) + (Number.isFinite(t.pollNetN) && t.pollNetN < t.pollN ? `*` : '') : '—';
    const pheld = Number.isFinite(t.pollHeldSumMs) ? `${t.pollHeldSumMs}/${or(t.pollHeldMaxMs)}` : '—';
    const conn = Number.isFinite(t.pollConnectN) ? `${t.pollConnectN}${Number.isFinite(t.pollConnectMaxMs) && t.pollConnectN ? ` (${t.pollConnectMaxMs})` : ''}` : '—';
    const stall = Number.isFinite(t.stallMaxMs) ? `${t.stallMaxMs}/${or(t.stallSumMs)}` : '—';
    const sync = `${t.sync || '?'}${t.syncDeferred ? `, ${t.syncDeferred} held` : ''}${t.syncAborted ? ', one called off' : ''}`;
    console.log(`  ${String(t.at || '?').slice(0, 16).padEnd(17)} ${String(t.lane || '?').padEnd(7)} ${pair(t.txRtMs, t.txNetMs).padStart(13)} ${pair(t.askRtMs, t.askNetMs).padStart(11)} ${polls.padStart(5)} ${pheld.padStart(17)} ${conn.padStart(8)} ${stall.padStart(13)}  ${sync}`);
  }
  const med = (xs) => { const v = xs.filter((x) => x !== null && Number.isFinite(x)).sort((a, b) => a - b); return v.length ? `${pct(v, 50)} (n=${v.length})` : '—'; };
  console.log(`  p50 main-thread wait: upload ${med(measured.map((t) => held(t.txRtMs, t.txNetMs)))}, ask ${med(measured.map((t) => held(t.askRtMs, t.askNetMs)))}, polls summed ${med(measured.map((t) => (Number.isFinite(t.pollHeldSumMs) ? t.pollHeldSumMs : null)))}; worst watchdog lateness ${med(measured.map((t) => (Number.isFinite(t.stallMaxMs) ? t.stallMaxMs : null)))}`);
  if (measured.some((t) => Number.isFinite(t.pollN) && Number.isFinite(t.pollNetN) && t.pollNetN < t.pollN)) console.log('  * some polls had no network time read (the observer missed them); their wait is left out of the held sums');
} else {
  console.log("\nTHE NETWORK AGAINST THE MAIN THREAD: no ask carries these numbers yet (the 22 Nov build adds them); the next spoken turn on it will.");
}

// WHERE EACH TURN'S AUDIO TIME WENT (5 Dec 2026, src/turnNet.js clip). On 4 Dec
// the Mac made a turn's clips in 0.7 s and the first word still reached him
// about 20 s later; nothing said whether the phone's fetch or its decode held
// it. For the ack and the first two answer clips: the fetch (request to blob),
// the blob's size, the decode (ms, and ok / deadline / failed), then the
// turn's count of decodes given up on after 1.5 s and the first audio.
// Receipts from before the 5 Dec build carry none and are left out.
const clipped = asks.filter((t) => ['ackFetchMs', 'clip1FetchMs', 'clip2FetchMs', 'decodeDeadlineN'].some((k) => t[k] !== undefined));
if (clipped.length) {
  const num = (v) => (Number.isFinite(v) ? String(v) : '—');
  const kb = (v) => (Number.isFinite(v) ? `${Math.round(v / 1024)}K` : '—');
  const clipCell = (t, n) => `${num(t[`clip${n}FetchMs`])} ${kb(t[`clip${n}Bytes`])} ${num(t[`clip${n}DecodeMs`])}${t[`clip${n}Decode`] && t[`clip${n}Decode`] !== 'ok' ? ` ${t[`clip${n}Decode`]}` : ''}`;
  console.log(`\nWHERE THE AUDIO TIME WENT, ${clipped.length} spoken ask(s) measured (ms; clip = fetch, size, decode)`);
  console.log(`  ${'when (UTC)'.padEnd(17)} ${'lane'.padEnd(7)} ${'ack fetch'.padStart(9)}  ${'clip 1 fetch/size/decode'.padEnd(30)} ${'clip 2 fetch/size/decode'.padEnd(30)} ${'deadlines'.padStart(9)} ${'first audio'.padStart(11)}`);
  for (const t of clipped.slice(-12)) {
    console.log(`  ${String(t.at || '?').slice(0, 16).padEnd(17)} ${String(t.lane || '?').padEnd(7)} ${num(t.ackFetchMs).padStart(9)}  ${clipCell(t, 1).padEnd(30)} ${clipCell(t, 2).padEnd(30)} ${num(t.decodeDeadlineN).padStart(9)} ${num(t.firstAudioMs).padStart(11)}`);
  }
  const medClip = (xs) => { const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return v.length ? `${pct(v, 50)} (n=${v.length})` : '—'; };
  console.log(`  p50: ack fetch ${medClip(clipped.map((t) => t.ackFetchMs))}, clip 1 fetch ${medClip(clipped.map((t) => t.clip1FetchMs))}, clip 1 decode ${medClip(clipped.map((t) => t.clip1DecodeMs))}; decodes given up on: ${clipped.reduce((n, t) => n + (t.decodeDeadlineN || 0), 0)}`);
} else {
  console.log('\nWHERE THE AUDIO TIME WENT: no ask carries these numbers yet (the 5 Dec build adds them); the next spoken turn on it will.');
}

// EVERY SNAPSHOT THAT STARTED BESIDE THE TURN (5 Dec 2026, src/snapshotLog.js).
// The `sync` column above is the heaviest refresh the turn's own instrument
// saw; on 4 Dec it said none while whole snapshots from the phone were on the
// Mac. This counts each /api/snapshot request that began between the ask
// leaving and the first sound, whatever sent it: how many, how many whole,
// the slowest, and each one as trigger, whole (F) or targeted (s), when it
// began after the ask and how long it ran. `*` marks one still running at the
// receipt. Receipts from before the 5 Dec build carry none and are left out.
const snapped = asks.filter((t) => Number.isFinite(t.snapN));
if (snapped.length) {
  const num = (v) => (Number.isFinite(v) ? String(v) : '—');
  const one = (s) => `${s.trigger} ${s.full ? 'F' : 's'} @${s.startMs} ${s.ms}ms${s.open ? '*' : ''}`;
  console.log(`\nSNAPSHOTS BESIDE THE TURN, ${snapped.length} spoken ask(s) measured; ${snapped.filter((t) => t.snapN > 0).length} had one start between the ask and the first sound (ms)`);
  console.log(`  ${'when (UTC)'.padEnd(17)} ${'lane'.padEnd(7)} ${'n'.padStart(3)} ${'whole'.padStart(5)} ${'slowest'.padStart(8)}  each (trigger, F whole / s targeted, @start after the ask, duration)`);
  for (const t of snapped.slice(-12)) {
    const each = Array.isArray(t.snaps) ? t.snaps.map(one).join('; ') : '';
    console.log(`  ${String(t.at || '?').slice(0, 16).padEnd(17)} ${String(t.lane || '?').padEnd(7)} ${num(t.snapN).padStart(3)} ${num(t.snapFullN).padStart(5)} ${num(t.snapMaxMs).padStart(8)}  ${each}`);
  }
  const by = new Map();
  for (const t of snapped) for (const s of t.snaps || []) by.set(s.trigger, (by.get(s.trigger) || 0) + 1);
  if (by.size) console.log(`  by trigger: ${[...by.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
} else {
  console.log('\nSNAPSHOTS BESIDE THE TURN: no ask carries these numbers yet (the 5 Dec build adds them); the next spoken turn on it will.');
}
