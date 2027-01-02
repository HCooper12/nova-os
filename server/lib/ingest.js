import { keptBecause } from './plainCause.js';
import { spawn } from 'node:child_process';
import { mkdir, cp, readFile, writeFile, rm, rename } from 'node:fs/promises';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { randomUUID, createHash } from 'node:crypto';
import { modelFor, laneEnabled, laneOffError, effortArgs } from './modelPrefs.js';
import { stampPriors, applyChanges, undoChanges } from './stagedPass.js';
import { mergeText } from './threeWayMerge.js';
import { createRecord, updateRecord } from './inboxStore.js';
import { boundaryArgs } from './spawnBoundary.js';
import { registerJobMap } from './jobRegistry.js';
import { recordRun, fromEnvelope } from './modelSpend.js';
import { profileContext } from './profile.js';
import { goalsBlock } from './profileFacts.js';
import { readJsonRetry, readJsonRetrySync } from './readJsonRetry.js';

// .nova-backups is Nova's own pre-write copies (backup.js): staging them let
// the model's sandbox grow backups of its own edits, which the diff then
// reported as "new pages". Internal artefacts, never a change.
const SKIP = new Set(['.obsidian', '.claude', '.DS_Store', '.nova-backups']);
// NO MORE DYING NEARLY-DONE. A dollar ceiling was once set for a pasted note
// and then applied to full vault weaves, so a video with a lot of real ideas
// in it spent $3.08, was killed, and wrote NOTHING — he paid for the work and
// got none of it, twice. A cap that discards completed work is worse than no
// cap, which is why this pass now runs uncapped: no working session budget,
// no wall clock. It takes as long as it needs to.
// Mirrors watcher.js's own threshold — imported lazily there, so name it
// here rather than reaching into that module at load time.
const SINGLE_PASS_MAX_CHARS_ING = 150_000;
// A cache key must be a safe filename AND stable across re-uploads of the
// same book, so a retry reads yesterday's notes instead of re-paying.
const slugKey = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

// The routing decision, pure and exported so it can be tested without
// spawning a model: is this text too big for one vault pass, and what key
// does its digest cache under? The bug this replaces was a decision buried
// inside the video-fetch branch, where a book could never reach it.
export function needsDigest(text) {
  return !!text && text.length > SINGLE_PASS_MAX_CHARS_ING;
}
export function digestCacheKey(book, text) {
  return book
    ? `book-${slugKey(`${book.title}-${book.author}`)}`
    : `text-${createHash('sha1').update(text).digest('hex').slice(0, 16)}`;
}
// launchd services don't inherit the interactive shell's PATH, so `claude` (installed
// under ~/.local/bin) wouldn't resolve via a bare spawn('claude', ...) — use the
// absolute path. Override with CLAUDE_BIN in .env if it lives somewhere else.
const CLAUDE_BIN = process.env.CLAUDE_BIN || path.join(os.homedir(), '.local/bin/claude');
const jobs = registerJobMap('ingest', new Map());

// Jobs persist to disk (the Distiller's pattern) so a ready weave survives a
// server restart — a $6 diff died in this Map twice before this existed, and
// its approval had to be applied out-of-band from the surviving staging tree.
// One file per job, single-writer, so there is no shared-cache clobber risk.
// The in-memory Map stays the fast path; disk is the recovery path.
const jobsDir = () => path.join(process.env.NOVA_DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data'), 'ingest');

async function persistJob(job) {
  try {
    await mkdir(jobsDir(), { recursive: true });
    const { id, status, summary, cost, changes, error, vaultPath, workDir, stagingVault, digested, createdAt, book, person, progress, heartbeatAt, appliedAt, undoneAt, receiptId, merged, stagedMerged, keptAs, keptWhy } = job;
    const full = path.join(jobsDir(), `${id}.json`);
    const tmp = `${full}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp,
      JSON.stringify({ id, status, summary, cost, changes, error, vaultPath, workDir, stagingVault, digested, createdAt, book, person, progress, heartbeatAt, appliedAt, undoneAt, receiptId, merged, stagedMerged, keptAs, keptWhy }), 'utf8');
    await rename(tmp, full);
  } catch (e) {
    console.error(`ingest job ${job.id} failed to persist:`, e.message);
  }
  // one he asked for in the chat comes back to the chat (lib/followThrough.js)
  import('./followThrough.js').then(({ onJobChange }) => onJobChange(job.id)).catch((e) => console.log(`follow-through ${job.id}: ${e.message}`));
}

const TERMINAL = ['ready', 'error', 'applied', 'undone'];

/** What the work was about, from the work itself: the book, the person, or the
 *  source page the weave wrote for a video or an article. Pure. */
export function weaveTitle(job) {
  if (job.book?.title) return `${job.book.title}${job.book.author ? ` by ${job.book.author}` : ''}`;
  if (job.person?.label) return job.person.label;
  const page = (job.changes || []).find((c) => c.kind === 'new' && /(^|\/)Sources\/[^/]+\.md$/.test(c.path || ''));
  return page ? path.basename(page.path, '.md').replace(/^Source\s*[—–-]\s*/, '') : null;
}

/** This job in the shape of an Inbox record, for the follow-through rail. */
export async function followView(jobId) {
  const live = jobs.get(jobId);
  const job = live || await loadJobFromDisk(jobId);
  if (!job) return null;
  const base = { id: job.id, createdAt: job.createdAt, decision: { title: weaveTitle(job), payload: { body: '' } } };
  // its process went with a restart; nothing was written and nothing was kept
  if (!live && !TERMINAL.includes(job.status)) return { ...base, status: 'error', error: 'Interrupted — the server restarted', retryWords: 'Nothing was written. Ask me again and I will start it over.' };
  if (job.status === 'error') {
    // what he can retry is still being put in the Inbox: wait for it, so the
    // line never points at a card that is not there
    if (live?.keeping) return { ...base, status: 'classifying' };
    return { ...base, status: 'error', error: job.keptWhy || job.error, ...(job.keptAs ? {} : { retryWords: 'Nothing was written. Ask me again and I will start it over.' }) };
  }
  const n = (job.changes || []).length;
  const settled = { ...base, decision: { title: base.decision.title, payload: { text: job.summary || '' } } };
  if (job.status === 'ready') return { ...settled, status: 'pending', waitingWords: `${n} page${n === 1 ? ' is' : 's are'} drafted, waiting for your yes. Nothing is written until then.` };
  if (job.status === 'applied') return { ...settled, status: 'filed', destination: `your vault, ${n} page${n === 1 ? '' : 's'}` };
  return { ...base, status: job.status === 'undone' ? 'undone' : 'classifying' };
}

async function loadJobFromDisk(jobId) {
  if (!/^[a-f0-9-]+$/i.test(jobId)) return null; // job ids are uuid slices — never a path
  try {
    return await readJsonRetry(path.join(jobsDir(), `${jobId}.json`));
  } catch {
    return null;
  }
}

async function removeJobFile(jobId) {
  await rm(path.join(jobsDir(), `${jobId}.json`), { force: true }).catch(() => {});
}

// Only Wiki/ + CLAUDE.md need to exist in the staging copy — the ingest workflow
// reads/writes wiki pages, not old Raw/ transcripts. Copying the whole vault would
// force iCloud to download every previously-evicted file, which can hang for minutes.
// What the staging copied, hashed — the pass's baseline. It sits at the
// staging root, outside Wiki/ and Raw/, so the diff never walks it.
const MANIFEST = '.nova-staging-manifest.json';
const sha = (s) => createHash('sha256').update(s).digest('hex');

// WHAT THE MODEL STARTED FROM, kept verbatim — a hash says a file moved, and
// only the text says whether the two edits collide. A SIBLING of the staging
// vault, never inside it: a second copy of the whole Wiki within the model's
// own working tree is something a pass would read, grep, and occasionally
// edit. It goes when the workDir goes (cleanup).
export const stagingBaseDir = (stagingVault) => path.join(path.dirname(stagingVault), 'base');

// EVICTED FILES (23 Oct 2026). iCloud's "Optimise Mac Storage" turns an old
// page into a dataless placeholder, and fs.cp's copyfile on one fails with
// errno -11 (EDEADLK) instead of fetching it — one evicted journal page
// failed every ingest for two days. A plain read makes iCloud download the
// file, so the Wiki is copied by read + write, never by copyfile.
export async function copyFromICloud(src, dest) {
  await writeFile(dest, await readFile(src));
}

export async function copyTreeFromICloud(src, dest) {
  await mkdir(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyTreeFromICloud(from, to);
    else if (entry.isFile()) await copyFromICloud(from, to);
  }
}

export async function stageVault(vaultPath, stagingVault) {
  await mkdir(stagingVault, { recursive: true });
  const claudeMd = path.join(vaultPath, 'CLAUDE.md');
  if (existsSync(claudeMd)) await copyFromICloud(claudeMd, path.join(stagingVault, 'CLAUDE.md'));
  const wikiDir = path.join(vaultPath, 'Wiki');
  if (existsSync(wikiDir)) await copyTreeFromICloud(wikiDir, path.join(stagingVault, 'Wiki'));
  await mkdir(path.join(stagingVault, 'Raw', 'assets'), { recursive: true });
  // The baseline. The live vault keeps moving while a pass runs — the
  // Guardian files its report, Coach writes an observation — and a diff
  // against the vault *now* read every one of those as a change the model
  // made, carrying the stale staged copy that would have reverted them (a
  // real September draft would have deleted five pages' worth). Wiki/ is
  // hashed from the staged copies (exactly what the model starts from);
  // Raw/ is not staged, so its live files are the baseline.
  const manifest = {};
  for (const rel of listFiles(path.join(stagingVault, 'Wiki'))) {
    manifest[path.join('Wiki', rel)] = sha(readFileSync(path.join(stagingVault, 'Wiki', rel), 'utf8'));
  }
  for (const rel of listFiles(path.join(vaultPath, 'Raw'))) {
    manifest[path.join('Raw', rel)] = sha(readFileSync(path.join(vaultPath, 'Raw', rel), 'utf8'));
  }
  await writeFile(path.join(stagingVault, MANIFEST), JSON.stringify(manifest), 'utf8');
  // A local copy of a local copy: 6.5 MB of markdown, never an iCloud fetch,
  // and it is the only thing that can tell a real collision from a race.
  const stagedWiki = path.join(stagingVault, 'Wiki');
  if (existsSync(stagedWiki)) await cp(stagedWiki, path.join(stagingBaseDir(stagingVault), 'Wiki'), { recursive: true });
}

function listFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else out.push(path.relative(base, full));
  }
  return out;
}

// The model's changes, and the files it must NOT land on. A staged file
// identical to its baseline was never touched — whatever the live vault did
// meanwhile is none of this pass's business. A file the model did change
// whose live copy has ALSO moved since staging is a conflict: the staged
// copy is stale and applying it would drop the concurrent edit, so it is
// left out and named (conflictNote), never merged by guesswork.
export function diffTreesReport(originalDir, stagingDir, { merge = false } = {}) {
  let manifest = null;
  try { manifest = readJsonRetrySync(path.join(stagingDir, MANIFEST)); } catch { manifest = null; }
  // Raw/ is not staged (see stageVault), but the REAL Raw/ still decides
  // new-vs-updated: without it, rewriting an existing transcript reads as a
  // brand-new file and an identical rewrite shows as a change that isn't one.
  const before = new Set([
    ...listFiles(path.join(originalDir, 'Wiki')).map((p) => path.join('Wiki', p)),
    ...listFiles(path.join(originalDir, 'Raw')).map((p) => path.join('Raw', p)),
  ]);
  const after = [
    ...listFiles(path.join(stagingDir, 'Wiki')).map((p) => path.join('Wiki', p)),
    ...listFiles(path.join(stagingDir, 'Raw')).map((p) => path.join('Raw', p)),
  ];
  const changes = [];
  const conflicts = [];
  const merged = [];
  for (const rel of after) {
    const newContent = readFileSync(path.join(stagingDir, rel), 'utf8');
    const liveContent = before.has(rel) ? readFileSync(path.join(originalDir, rel), 'utf8') : null;
    if (!manifest) {
      // a staging made before the baseline existed: the old live compare
      if (liveContent === null) changes.push({ path: rel, kind: 'new', content: newContent });
      else if (liveContent !== newContent) changes.push({ path: rel, kind: 'updated', content: newContent });
      continue;
    }
    const base = manifest[rel]; // undefined → did not exist when staged
    if (base !== undefined && base === sha(newContent)) continue; // the model left it alone
    const liveHash = liveContent === null ? undefined : sha(liveContent);
    if (liveHash !== base) {
      // MOVED IN THE LIVE VAULT MID-PASS — and that is a race far more often
      // than a collision. Every weave edits Wiki/index.md and Wiki/log.md;
      // every journal entry edits both; a pass runs for minutes. On 13 Sep a
      // real weave (job 16f1ec46) wrote seven pages and silently dropped both,
      // so new Concepts and an Entity landed in the vault unlinked from the
      // index and absent from the log.
      //
      // The 12 Sep merge fixed the refusal at APPROVAL and never reached here,
      // one stage earlier, where the loss is quieter: no refusal to read, just
      // a line in a summary. Same remedy, same code: reconcile against what
      // the model started from, and refuse only a genuine collision.
      const reconciled = merge ? mergeStaged(stagingDir, rel, base, liveContent, newContent) : null;
      if (!reconciled) { conflicts.push(rel); continue; }
      // merged against the LIVE text, so stampPriors' live read is the right
      // prior for it and approval's own drift check still covers what happens
      // between now and his yes
      changes.push({ path: rel, kind: 'updated', content: reconciled.text });
      if (reconciled.merges) merged.push(rel);
      continue;
    }
    changes.push({ path: rel, kind: base === undefined ? 'new' : 'updated', content: newContent });
  }
  return { changes, conflicts, merged };
}

// The three-way reconcile for one drifted file, or null to refuse it. Null
// covers every case where the honest answer is "left out": no baseline kept
// (a staging made by an older server, or a Raw/ file, which is never staged),
// a file deleted live, or a real collision.
function mergeStaged(stagingDir, rel, base, liveContent, newContent) {
  if (base === undefined || liveContent === null) return null;
  const baseFile = path.join(stagingBaseDir(stagingDir), rel);
  if (!existsSync(baseFile)) return null;
  let baseText;
  try { baseText = readFileSync(baseFile, 'utf8'); } catch { return null; }
  const r = mergeText(baseText, liveContent, newContent);
  return r.ok ? r : null;
}
export function diffTrees(originalDir, stagingDir) {
  return diffTreesReport(originalDir, stagingDir).changes;
}

// The honest opening line for a summary when files were left out — it LEADS
// the summary (a record's reason keeps only the first 300 characters, so a
// tail would never be read); '' when nothing was.
export function conflictNote(conflicts) {
  if (!conflicts?.length) return '';
  const n = conflicts.length;
  return `⚠ Left out — ${n} page${n === 1 ? '' : 's'} changed in your vault while this pass ran, so the draft's cop${n === 1 ? 'y was' : 'ies were'} stale: ${conflicts.join(', ')}. Rerun to weave ${n === 1 ? 'it' : 'them'}.`;
}

// The other half of the honest summary: what was RECONCILED rather than left
// out. Silence here would be the same fault in a better disguise — he has no
// other way to know a page he was reading changed under the weave.
export function mergeNote(merged) {
  if (!merged?.length) return '';
  const n = merged.length;
  return `✓ Reconciled — ${n} page${n === 1 ? '' : 's'} changed in your vault while this pass ran and ${n === 1 ? 'was' : 'were'} merged, keeping both sets of edits: ${merged.join(', ')}.`;
}

// The header a fetched-video transcript carries into the ingest pass — the
// metadata is the toolchain's, composed in code, so the model starts from
// true facts about what it is reading. Pure: exported for the test.
// `body` overrides the transcript when a long video was condensed to notes
// (the label says so honestly; the verbatim full transcript still lands in
// Raw/ regardless, written by code below).
export function composeFetchedTranscript(report, sourceUrl, body = null) {
  const head = [
    `${report.title || sourceUrl}${report.uploader ? ` — ${report.uploader}` : ''}${report.duration ? ` (${report.duration})` : ''}`,
    `Source: ${sourceUrl}`,
    body
      ? `This video is long, so what follows is Nova's condensed timestamped notes over the full transcript (via ${report.transcriptSource || 'captions'}) — the verbatim transcript is stored separately in Raw/:`
      : `Timestamped video transcript, via ${report.transcriptSource || 'captions'}:`,
  ].join('\n');
  return `${head}\n\n${body ?? report.transcript}`;
}

// Match on the VIDEO ID, not the URL: the same video arrives as youtu.be/ID,
// watch?v=ID, with or without a ?si= tracking tail, so URL equality would
// miss the duplicate it is meant to catch.
export function videoIdOf(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : null;
}

// What this video ALREADY has in the vault — the guard against a second copy
// of a podcast he has watched before. Scans only where a video's own pages
// land (Sources + Raw), so it stays cheap.
// `dirs` (Projects phase 2): a project's own Sources + Raw instead of the
// library's, so a project dedupes against itself and never against his Wiki.
// A link with no video id (Instagram, TikTok) then matches on the link itself,
// query and fragment dropped. Without `dirs` this is exactly as before.
export function videoLinkKey(url) {
  const id = videoIdOf(url);
  if (id) return id;
  const s = String(url || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
  return /^https?:\/\/\S+$/.test(s) ? s.replace(/^https?:\/\/(www\.)?/i, '') : null;
}

export async function findExistingVideoPages(vaultPath, url, { dirs = null } = {}) {
  const id = dirs ? videoLinkKey(url) : videoIdOf(url);
  const out = { pages: [], transcriptRel: null };
  if (!id) return out;
  const where = dirs || ['Wiki/Sources', 'Raw'];
  for (const rel of where) {
    const dir = path.join(vaultPath, rel);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.md')) continue;
      const relPath = `${rel}/${name}`;
      let head;
      try {
        head = readFileSync(path.join(dir, name), 'utf8').slice(0, 4000);
      } catch { continue; }
      if (!head.includes(id)) continue;
      if (rel === 'Raw' || /\/Raw$/.test(rel)) out.transcriptRel ||= relPath;
      else out.pages.push(relPath);
    }
  }
  return out;
}

// NOTHING HE SENT IS LOST (18 Oct 2026). When the weave cannot run (Claude's
// usage ran out, the lane is off, the model failed) the link and any pasted
// text are kept on an inbox record he can retry from the stream: kind
// 'ingest', status 'error', the whole input on `ingestRetry`. Retrying
// re-runs the weave exactly as first asked and retires this copy.
// The message names the real cause (plainCause), never a guessed one.
export function keptMessage({ sourceUrl, book }, reason = '') {
  const what = sourceUrl ? 'the link' : book ? 'the book' : 'what you pasted';
  return keptBecause(reason, `Nova kept ${what} and will weave it when you retry.`);
}

export async function keepIngestForRetry({ text = null, sourceUrl = null, book = null, opts = {}, fromJob = null }, reason = '') {
  const label = sourceUrl || (book ? `${book.title} — ${book.author}` : String(text || '').trim().slice(0, 80));
  const record = {
    id: randomUUID().slice(0, 8),
    kind: 'ingest',
    text: `Weave: ${label}`,
    source: 'capture',
    mode: 'draft',
    status: 'error',
    createdAt: new Date().toISOString(),
    error: keptMessage({ sourceUrl, text, book }, reason),
    ingestRetry: {
      text: text && String(text).trim() ? String(text) : null,
      sourceUrl: sourceUrl || null,
      book: book || null,
      autoApply: !!opts.autoApply,
      notifyLabel: opts.notifyLabel || null,
      ...(fromJob ? { fromJob } : {}),
      reason: String(reason || '').slice(0, 300),
    },
  };
  await createRecord(record);
  return record;
}

/** Retry for a kept weave: runs it again from the kept input, retires this record. */
export async function retryIngest(vaultPath, record) {
  const k = record.ingestRetry;
  if (!k || (!k.text && !k.sourceUrl && !k.book)) throw new Error('this record kept nothing to weave');
  const jobId = startIngest(vaultPath)(k.text || null, k.sourceUrl || undefined, k.book || null, null, { autoApply: !!k.autoApply, notifyLabel: k.notifyLabel || null });
  // asked for in the chat the first time: this run comes back there as well
  if (k.fromJob) import('./followThrough.js').then(({ followRetry }) => followRetry(k.fromJob, { id: jobId, lane: 'ingest' })).catch(() => {});
  return updateRecord(record.id, { status: 'discarded', discardedAt: new Date().toISOString(), reason: 'retried', retriedAs: jobId, error: null });
}

export function startIngest(vaultPath) {
  // `book` = {title, author, notes?}: no text and no URL — Nova's Librarian
  // researches the book first (lib/librarian.js) and the resulting dossier
  // rides this exact rail from there. One rail, one review UI, one undo.
  // `person` = a Scout subject (see lib/scout.js): the same shape of work as
  // a book — research first, then this rail weaves it. One rail, one review
  // UI, one undo, however the knowledge arrived.
  return function run(transcriptText, sourceUrl, book = null, person = null, opts = {}) {
    if (!laneEnabled('ingest')) throw laneOffError('ingest');
    if (book && !laneEnabled('librarian')) throw laneOffError('librarian');
    if (person && !laneEnabled('scout')) throw laneOffError('scout');
    if (book && (!String(book.title || '').trim() || !String(book.author || '').trim())) {
      throw new Error('a book needs both a title and an author');
    }
    const jobId = randomUUID().slice(0, 8);
    const workDir = path.join(os.tmpdir(), 'nova-ingest', jobId);
    const stagingVault = path.join(workDir, 'vault');
    const job = { id: jobId, status: 'staging', summary: '', cost: 0, changes: [], error: null, stagingVault, workDir, vaultPath, autoApply: !!opts.autoApply, notifyLabel: opts.notifyLabel || null, createdAt: new Date().toISOString(), ...(book ? { book: { title: String(book.title).trim(), author: String(book.author).trim(), ...(book.reading ? { reading: book.reading } : {}) } } : {}), ...(person ? { person } : {}) };
    jobs.set(jobId, job);
    persistJob(job);

    // a failed weave keeps its input on a retryable inbox record (a scout
    // dossier is regenerated by its own lane, so it is not kept here)
    const keep = (why) => {
      if (person || opts.noKeep) return;
      job.keeping = true;
      keepIngestForRetry({ text: transcriptText, sourceUrl, book, opts, fromJob: jobId }, why).then((rec) => {
        job.keptAs = rec.id;
        job.keptWhy = why;
        job.error = keptMessage({ sourceUrl, text: transcriptText, book }, why);
      }).catch(() => {}).finally(() => { job.keeping = false; persistJob(job); });
    };

    (async () => {
      // BOOK MODE: research before the weave. The dossier is Nova's own
      // authored synthesis (researched, never the book's text), so it is
      // safe — and right — to keep verbatim in Raw/ as provenance.
      const bookProvided = !!(book && transcriptText && transcriptText.trim());
      if (book && !bookProvided) {
        job.status = 'researching';
        persistJob(job);
        const { runBookResearch, composeBookDossier } = await import('./librarian.js');
        await mkdir(workDir, { recursive: true });
        const { dossier, cost } = await runBookResearch({ ...job.book, notes: book.notes || '', model: book.model }, workDir);
        job.cost += cost;
        transcriptText = composeBookDossier(job.book, dossier);
        job.status = 'staging';
        persistJob(job);
      }
      // PERSON MODE: the Scout researches an individual or an account, and
      // its dossier rides this same rail. Like the book dossier it is Nova's
      // OWN synthesis — researched, never their work reproduced — so keeping
      // it verbatim in Raw/ as provenance is both safe and right.
      if (person) {
        job.status = 'researching';
        persistJob(job);
        const { runPersonResearch, composePersonDossier } = await import('./scout.js');
        await mkdir(workDir, { recursive: true });
        const { dossier, cost } = await runPersonResearch(vaultPath, person, { notes: person.notes || '', model: person.model, workDir });
        job.cost += cost;
        transcriptText = composePersonDossier(person, dossier);
        job.status = 'staging';
        persistJob(job);
      }
      // No pasted text + a link = fetch the transcript ourselves via the
      // Watcher's toolchain, then ingest exactly as if he had pasted it.
      let fetched = false;
      let verbatimOverride = null;
      if ((!transcriptText || !transcriptText.trim()) && sourceUrl) {
        fetched = true;
        job.status = 'fetching';
        const { fetchVideoTranscript, digestTranscriptCached, SINGLE_PASS_MAX_CHARS } = await import('./watcher.js');
        const report = await fetchVideoTranscript(sourceUrl, path.join(workDir, 'watch'));
        if (!report.transcript) {
          throw new Error('no transcript available — the video has no captions and Whisper could not transcribe it');
        }
        // A multi-hour transcript can't survive the single vault pass — the
        // model gets condensed notes; Raw/ still gets the full verbatim text.
        if (report.transcript.length > SINGLE_PASS_MAX_CHARS) {
          job.status = 'digesting';
          job.digested = true;
          const notes = await digestTranscriptCached(vaultPath, report, path.join(workDir, 'digest'), '', videoIdOf(sourceUrl));
          transcriptText = composeFetchedTranscript(report, sourceUrl, notes);
          verbatimOverride = composeFetchedTranscript(report, sourceUrl);
        } else {
          transcriptText = composeFetchedTranscript(report, sourceUrl);
        }
        job.status = 'staging';
      }
      // LONG IS LONG, WHATEVER IT CAME FROM.
      //
      // The "too big for one pass" branch above lives inside the VIDEO
      // fetch, so it could only ever fire for a link. A book he uploads
      // arrives as text with no sourceUrl, skips it entirely, and gets the
      // $3 single-pass cap — while a 4-hour podcast gets $8. Atomic Habits
      // is 495,673 characters, over three times the single-pass threshold
      // and comparable to that podcast: the weave died at $3.13 having
      // written nothing, which is his money spent for zero pages.
      //
      // Any over-long text now takes the same condensed-notes path, with
      // the verbatim kept for targeted reads. The digest is cached under a
      // stable key so a retry NEVER re-pays for it — that lesson is already
      // written in blood for videos.
      if (!job.digested && needsDigest(transcriptText)) {
        job.status = 'digesting';
        job.digested = true;
        persistJob(job);
        const { digestTranscriptCached } = await import('./watcher.js');
        const key = digestCacheKey(book ? job.book : null, transcriptText);
        const notes = await digestTranscriptCached(
          vaultPath,
          { title: book ? `${job.book.title} — ${job.book.author}` : 'Pasted text', transcript: transcriptText },
          path.join(workDir, 'digest'),
          '',
          key,
          // A book digest is 15-40 minutes. Without this the job looked
          // identical to a dead one, which is precisely how a WORKING
          // analysis read as another failure to him.
          ({ done, total }) => {
            job.progress = { done, total, of: 'parts read' };
            job.heartbeatAt = new Date().toISOString();
            persistJob(job);
          },
        );
        verbatimOverride = transcriptText; // Raw/ still gets every word
        transcriptText = notes;
        job.status = 'staging';
      }
      // Already in the vault? A watch filing (or an earlier weave) may have
      // left a Source page and the verbatim transcript. Re-running must
      // DEEPEN those pages, never mint a parallel set.
      let existing = { pages: [], transcriptRel: null };
      if (sourceUrl) existing = await findExistingVideoPages(vaultPath, sourceUrl);
      else if (book) {
        // same contract as videos: a re-research must DEEPEN the earlier
        // pages, never mint a parallel set under a variant title
        const { findExistingBookPages } = await import('./librarian.js');
        existing = { ...(findExistingBookPages(vaultPath, job.book.title, job.book.author)), transcriptRel: null };
      } else if (person) {
        // researching someone twice must deepen what he already holds on
        // them — the same contract, extended to people
        const { findExistingPersonPages } = await import('./scout.js');
        existing = { ...findExistingPersonPages(vaultPath, person), transcriptRel: null };
      }
      job.existing = existing;

      await stageVault(vaultPath, stagingVault);
      const transcriptPath = path.join(workDir, 'transcript.txt');
      await writeFile(transcriptPath, transcriptText, 'utf8');

      // Claude paraphrases copyrighted third-party transcripts into Raw/ per CLAUDE.md's
      // own rule — this writes the exact original text too, at a path we control (so it
      // doesn't depend on Claude picking a matching filename), so the verbatim text stays
      // reachable regardless of whether this turns out to be a Source, Journal entry, etc.
      // When the transcript is ALREADY in Raw/, we reuse that file instead —
      // a second 500k-character copy of the same podcast helps nobody.
      const verbatimRelPath = existing.transcriptRel || path.join('Raw', `Original - ${jobId}.md`);
      if (!existing.transcriptRel) {
        await writeFile(
          path.join(stagingVault, verbatimRelPath),
          `${book ? (bookProvided ? "Text/notes of a book supplied by Hayden from his own copy via Nova OS" : "Research dossier authored by Nova's Librarian (Nova's own synthesis from public sources — not the book's text)") : person ? ("Research dossier authored by Nova's Scout (Nova's own synthesis about a person's public work — not their words reproduced)") : fetched ? "Verbatim video transcript fetched by Nova's Watcher from the link Hayden submitted" : 'Verbatim original text pasted by Hayden via Nova OS'}, received ${new Date().toISOString().slice(0, 10)}.${sourceUrl ? `\nSource URL: ${sourceUrl}` : ''}\n\n---\n\n${verbatimOverride ?? transcriptText}`,
          'utf8'
        );
      }
      const verbatimName = path.basename(verbatimRelPath, '.md');
      // Readable copy in the work dir: Raw/ is never staged, so when the
      // transcript already lives in the real vault the model still needs a
      // path it can actually open. The vault path is for LINKING only.
      const verbatimReadPath = path.join(workDir, 'verbatim.txt');
      await writeFile(verbatimReadPath, verbatimOverride ?? transcriptText, 'utf8');
      job.status = 'running';
      persistJob(job); // carries the digested flag into the durable copy

      const bookRules = book ? (await import('./librarian.js')).bookWeaveRules(job.book, bookProvided) : '';
      const personRules = person ? (await import('./scout.js')).personWeaveRules(person) : '';
      // what he is working toward, so a page is minted against it (audit #5)
      const goals = goalsBlock(await profileContext(vaultPath, { only: ['toward', 'training'] }).catch(() => ''));
      const prompt = `${goals ? `${goals}\n\n` : ''}New content to add to the vault — ${book ? bookProvided ? `the text/notes of the book "${job.book.title}" by ${job.book.author}, supplied by Hayden from his own copy` : `a research dossier Nova's Librarian compiled about the book "${job.book.title}" by ${job.book.author}, which Hayden asked to add to his vault` : fetched ? 'a timestamped video transcript Nova fetched from a link Hayden submitted' : person ? `a research dossier Nova's Scout compiled about ${person.label}, whom Hayden asked to research` : 'pasted by Hayden via Nova OS'}, saved at ${transcriptPath}.${bookRules}${personRules} This could be an external source (a podcast/video transcript, article, etc.) or it could be Hayden's own note, idea, or reflection that just came to mind — read it and use your own judgement, per this vault's root CLAUDE.md, to pick the right page type (Source, Concept, Entity, Topic, or Analysis; never a Journal page: Wiki/Journal is written by code and closed to you) rather than assuming it's a Source. Follow CLAUDE.md exactly, in batch mode (process fully in one pass, no per-item discussion — just do the work).

The exact verbatim original text ${existing.transcriptRel ? 'is ALREADY in the vault' : 'is already saved in the vault'} at ${verbatimRelPath}${existing.transcriptRel ? ' (do NOT write another copy of it — it is not in this staged tree because Raw/ is not staged, and it must stay exactly as it is)' : ''}. If this is third-party copyrighted material needing the paraphrase treatment per CLAUDE.md's copyright rule, link to this file from whatever page you create (e.g. "Verbatim original: [[${verbatimName}]]" — the vault path is ${verbatimRelPath}). If it's Hayden's own writing, that rule already allows storing it verbatim directly — no need to paraphrase it, just fold it in or reference this file as you see fit.
${existing.pages.length ? `\nALREADY IN THE VAULT — DO NOT DUPLICATE. This exact ${book ? 'book' : 'video'} already has ${existing.pages.length === 1 ? 'this page' : 'these pages'}, present in the staged tree:\n${existing.pages.map((p) => `- ${p}`).join('\n')}\nRead ${existing.pages.length === 1 ? 'it' : 'them'} FIRST and EDIT in place to deepen ${existing.pages.length === 1 ? 'it' : 'them'} — never create a second page for the same ${book ? 'book' : 'video'} under a variant title. Preserve what is already written (and its frontmatter) while adding what is missing; the same rule applies to any Concept/Entity/Topic page that already exists — extend it rather than forking a near-duplicate.\n` : ''}
${job.digested ? `\nThis ${book ? 'BOOK' : 'video'} was LONG, so the text at ${transcriptPath} is Nova's condensed notes over the full ${book ? 'text' : 'transcript'}, structured in parts. Treat the notes as the map, not the territory: while drafting each page, Read the relevant sections of the full ${book ? 'book text' : 'verbatim transcript'} at ${verbatimReadPath} (targeted slices around the passages the notes point at — never the whole file at once) so specifics, phrasings, and nuances survive into the paraphrase. Hayden's standing requirement: NO concept or idea from the ${book ? 'book' : 'conversation'} is lost — cover every idea the notes enumerate, including minor ones, not just the headline themes.\n` : ''}
${sourceUrl ? `\nSource URL: ${sourceUrl} — include this as a \`url:\` field in whatever page's frontmatter is most relevant, so it's directly linkable.\n` : ''}
PASSED-ON LINES: when you put a line in quotation marks on a page and the speaker is passing on SOMEBODY ELSE'S words (they say whose it is, e.g. "as Carl Jung put it"), write the original author straight after the closing mark in exactly this form: "the line" (originally Carl Jung). Do this ONLY when the transcript itself names whose words they are, at that point in the conversation. Never add a name from your own knowledge; if the speaker does not say whose line it is, leave the mark off.

When done, give a concise final summary: pages created, pages updated, and any contradictions or open questions flagged.`;

      // A long transcript rides a SEPARATE lane, so it can be switched off (or
      // moved to a cheaper model) without touching short pasted ingests.
      if (job.digested && !laneEnabled('ingest-digest')) throw laneOffError('ingest-digest');

      const child = spawn(CLAUDE_BIN, [
        '-p', prompt,
        '--permission-mode', 'bypassPermissions',
        ...boundaryArgs('Read,Write,Edit,Glob,Grep'),
        '--output-format', 'json',
        // Digested weaves write pages FROM exhaustive notes — structured
        // transformation, not judgment. Short pasted ingests default to
        // Opus — there, one pass is doing all the thinking. Both are named
        // lanes rather than an implicit fall-through to the account.
        '--model', job.digested ? modelFor('ingest-digest') : modelFor('ingest'),
        ...effortArgs(job.digested ? 'ingest-digest' : 'ingest'),
        '--no-session-persistence',
        // stdin must be closed, not an open pipe: the CLI waits 3s for stdin
        // data it will never get, warns on stderr, and that warning then
        // masqueraded as the job's error message.
      ], { cwd: stagingVault, stdio: ['ignore', 'pipe', 'pipe'] });

      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d; });
      child.stderr.on('data', (d) => { stderr += d; });
      child.on('close', (code) => {
        let result = null;
        try { result = JSON.parse(stdout); } catch { /* not JSON — handled below */ }
        if (result) {
          recordRun(job.digested ? 'ingest-digest' : 'ingest', fromEnvelope(result));
          // ADD, don't assign: a book job already spent its research cost
          // before the weave started (measured: the ready total showed $1.75
          // after $3.91 of research — the overwrite was hiding real money).
          job.cost += result.total_cost_usd || 0;
          job.summary = result.result || '(no summary returned)';
        }
        if (code !== 0 || result?.is_error) {
          const spent = Number(result?.total_cost_usd);
          job.status = 'error';
          job.error = (result?.is_error && result?.result)
            || stderr.trim() || `claude exited with code ${code}${Number.isFinite(spent) ? ` after $${spent.toFixed(2)}` : ''}`;
        }
        if (!result) job.summary = stdout.trim();
        if (job.status === 'error') keep(job.error);
        if (job.status !== 'error') {
          try {
            // each change carries the exact prior it was computed against —
            // the staged pass's drift check at approval depends on it
            // `merge: true` for the weave only — same opt-in as the approval
            // check, for the same reason: its targets are prose, bullet lists
            // and an append-only log. The Distiller keeps the strict compare.
            const report = diffTreesReport(vaultPath, stagingVault, { merge: true });
            job.changes = stampPriors(vaultPath, report.changes);
            job.conflicts = report.conflicts;
            job.stagedMerged = report.merged; // reconciled DURING the pass, distinct from at approval
            job.summary = [conflictNote(report.conflicts), mergeNote(report.merged), job.summary || ''].filter(Boolean).join('\n\n');
            job.status = 'ready';
            // A weave he never asked to review applies itself (his decision,
            // 7 Sep) — and says so, with a link to what it wrote. Deferred to
            // the next tick so the job is persisted as 'ready' first: if the
            // apply throws, the review card is still there to fall back on.
            if (job.autoApply) setImmediate(() => autoApply(job).catch(() => {}));
          } catch (e) {
            job.status = 'error';
            job.error = 'Failed to compute changes: ' + e.message;
            keep(job.error);
          }
        }
        persistJob(job); // ready (with full changes) or error — durable either way
      });
      child.on('error', (err) => {
        job.status = 'error';
        job.error = err.message;
        persistJob(job);
        keep(err.message);
      });
    })().catch((e) => {
      job.status = 'error';
      job.error = e.message;
      persistJob(job);
      keep(e.message);
    });

    return jobId;
  };
}

function redact(job) {
  return { id: job.id, status: job.status, summary: job.summary, cost: job.cost, error: job.error,
    changes: (job.changes || []).map((c) => ({ path: c.path, kind: c.kind, content: c.content })) };
}

// EVERY JOB WORTH HIS ATTENTION, FROM ANY DEVICE.
//
// A finished analysis was only reachable if the client that STARTED it still
// remembered its id, so a reload — or simply starting it on the phone and
// opening the Mac — orphaned 22 staged pages he had paid $3.53 for. A ready
// job is a fact about the platform, not about one browser tab; the server is
// the only place that can say so.
//
// Deliberately light: ids and statuses, never the staged content (one job
// file is 700KB — a list carrying those would be a slow, useless payload).
export async function listOpenJobs() {
  const out = [];
  let names = [];
  try { names = readdirSync(jobsDir()).filter((f) => f.endsWith('.json')); } catch { return out; }
  for (const f of names) {
    let d = null;
    try { d = readJsonRetrySync(path.join(jobsDir(), f)); } catch { continue; }
    if (!d?.id) continue;
    // In-memory beats disk: a job still running has a live status the file
    // may not have caught up with yet.
    const live = jobs.get(d.id);
    const status = live?.status || d.status;
    if (!['ready', 'running', 'staging', 'digesting', 'researching', 'fetching', 'reading'].includes(status)) continue;
    // On disk but NOT in memory and not finished = its process died with a
    // restart. Say so here too, rather than advertising a ghost as running.
    const orphaned = !live && !['ready'].includes(status);
    out.push({
      id: d.id,
      status: orphaned ? 'error' : status,
      error: orphaned ? 'the server restarted mid-job — start it again (a cached digest makes the re-run cheap)' : (d.error || null),
      createdAt: d.createdAt || null,
      cost: d.cost || 0,
      changes: (d.changes || []).length,
      progress: live?.progress || d.progress || null,
      label: d.book ? `${d.book.title} — ${d.book.author}` : d.person ? d.person.label : 'Pasted content',
    });
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export async function getJob(jobId) {
  const job = jobs.get(jobId);
  if (job) return redact(job);
  const disk = await loadJobFromDisk(jobId);
  if (!disk) return null;
  // On disk but not in memory = the server restarted. A ready/error job is
  // fully recoverable (changes travel in the file); a mid-flight one lost
  // its process — say so instead of showing an eternal spinner.
  if (!['ready', 'error', 'applied', 'undone'].includes(disk.status)) {
    return { ...redact(disk), status: 'error', error: 'the server restarted mid-job — start it again (a cached digest makes the re-run cheap)' };
  }
  return redact(disk);
}

async function loadJobAnywhere(jobId) {
  return jobs.get(jobId) || await loadJobFromDisk(jobId);
}

// THE STAGED PASS, at its most powerful consumer (lib/stagedPass.js). This
// used to be the one vault write outside the rails: backup-first per file,
// then a wholesale overwrite with no drift check, no priors, no undo and no
// receipt — recovery from a regretted $6 weave was an evening in Guardian's
// time machine, page by page. Now: every file drift-checked before any write,
// all written or none, a receipt on the rails whose undo restores every prior
// verbatim, and the job file kept as that undo's memory.
export async function approveJob(jobId) {
  const job = await loadJobAnywhere(jobId);
  if (!job) throw new Error('job not found');
  if (job.status === 'applied') throw new Error('that weave was already applied');
  if (job.status !== 'ready') throw new Error('job not ready');
  // A weave staged by an older server carries no priors. Stamp it now: drift
  // since its diff can't be detected, but undo still gets its priors — a paid
  // weave is never discarded for having been staged before a deploy.
  if (job.changes.some((c) => c.prior === undefined)) job.changes = stampPriors(job.vaultPath, job.changes);
  // MERGE, don't refuse, when the vault moved somewhere else (threeWayMerge.js).
  // His report, 12 Sep 2026: a weave refused over Wiki/index.md because Nova's
  // own journal bookkeeping had upserted a bullet in the `## Journal` section
  // between the diff and his yes — a file the weave only ever adds bullets to,
  // in other sections. Every weave touches index.md and log.md, and every
  // journal entry touches both, so the race was structural and the price was a
  // $2-3.50 pass thrown away. A real collision still refuses, naming the file.
  const { merged } = await applyChanges(job.vaultPath, job.changes, {
    what: 'this weave',
    remedy: 'discard it and run the ingest again (a cached digest makes the re-run cheap)',
    merge: true,
  });
  // Both stages, one list. Merged-while-the-pass-ran and merged-at-approval
  // are the same fact to him: this page moved, and nothing was lost.
  job.merged = [...new Set([...(job.stagedMerged || []), ...merged])];
  job.status = 'applied';
  job.appliedAt = new Date().toISOString();
  await persistJob(job); // the truth about the vault first, durable
  // RULE 2, NO EXCEPTIONS: the weave rides the rails like every other write
  let receipt = null;
  try {
    receipt = await createRecord(receiptFor(job));
    job.receiptId = receipt.id;
    await persistJob(job);
  } catch (e) {
    // the vault IS written — say so truthfully rather than report a failure
    console.error(`ingest ${job.id}: applied, but its receipt did not file:`, e.message);
  }
  await cleanup(job);
  jobs.delete(jobId);
  await pruneSettledJobs().catch(() => {});
  return { applied: job.changes.length, merged, recordId: receipt?.id || null };
}

const labelOf = (job) => (job.book ? `${job.book.title} — ${job.book.author}` : job.person ? job.person.label : 'pasted content');

function receiptFor(job) {
  const n = job.changes.length;
  const files = `${n} file${n === 1 ? '' : 's'}`;
  const now = new Date().toISOString();
  return {
    id: randomUUID().slice(0, 8),
    kind: 'ingest',
    text: `Wove ${labelOf(job)} into the vault`,
    source: 'nova',
    mode: 'review-all', // every weave is approved in the review UI first
    status: 'filed',
    createdAt: now,
    filedAt: now,
    auto: false,
    destination: `${files} written to the vault`
      + ((job.merged || []).length ? ` (${job.merged.length} merged with edits made while this ran: ${job.merged.join(', ')})` : ''),
    decision: {
      route: 'ingest-apply',
      confidence: 'high',
      title: `Vault ingest — ${labelOf(job)} (${files})`,
      reason: String(job.summary || '').slice(0, 300),
      // who did the work rides the receipt, so Ops can attribute it: a book
      // weave is the Librarian's, a person dossier the Scout's — the text
      // alone ("Wove X into the vault") could not say (audit [57] item 2)
      payload: { jobId: job.id, paths: job.changes.map((c) => c.path), cost: job.cost || 0, ...((job.merged || []).length ? { merged: job.merged } : {}), ...(job.book ? { book: job.book.title } : {}), ...(job.person ? { person: job.person.label } : {}) },
    },
    undoData: { route: 'ingest-apply', jobId: job.id },
  };
}

// The receipt's undo. Applied jobs live only on disk (approval drops the
// in-memory copy), and they carry every prior.
export async function undoIngestJob(vaultPath, jobId) {
  const job = await loadJobFromDisk(jobId);
  if (!job) throw new Error(`that weave's job file is gone — an applied weave keeps its undo for ${SETTLED_KEEP_DAYS} days; restore the pages from Guardian's time machine`);
  if (job.status !== 'applied') throw new Error(`only an applied weave can be undone (this one is ${job.status})`);
  const { restored } = await undoChanges(vaultPath, job.changes);
  job.status = 'undone';
  job.undoneAt = new Date().toISOString();
  await persistJob(job);
  return { restored };
}

// Applied and undone jobs are the undo's memory, so they stay — but not
// forever: a weave file can be 700KB, and after a month the time machine's
// snapshots are the honest fallback. Swept on each approval.
const SETTLED_KEEP_DAYS = 30;
async function pruneSettledJobs() {
  let names = [];
  try { names = readdirSync(jobsDir()).filter((f) => f.endsWith('.json')); } catch { return; }
  const cutoff = Date.now() - SETTLED_KEEP_DAYS * 86400e3;
  for (const f of names) {
    let d = null;
    try { d = readJsonRetrySync(path.join(jobsDir(), f)); } catch { continue; }
    if (!['applied', 'undone'].includes(d?.status)) continue;
    const settledAt = new Date(d.undoneAt || d.appliedAt || d.createdAt || 0).getTime();
    if (settledAt < cutoff) await rm(path.join(jobsDir(), f), { force: true }).catch(() => {});
  }
}

export async function discardJob(jobId) {
  const job = await loadJobAnywhere(jobId);
  if (!job) throw new Error('job not found');
  await cleanup(job);
  jobs.delete(jobId);
  await removeJobFile(jobId);
}

async function cleanup(job) {
  // the tmp workDir may already be gone after a restart or reboot — fine
  if (job.workDir) await rm(job.workDir, { recursive: true, force: true }).catch(() => {});
}

// The weave applies itself, then tells him what landed. Any failure leaves the
// job exactly where it was — 'ready', with its review card — so the worst case
// is the behaviour he had before.
async function autoApply(job) {
  try {
    const out = await approveJob(job.id);
    const { sendPush } = await import('./push.js');
    const label = job.notifyLabel || labelOf(job);
    await sendPush({
      title: 'Woven into your vault — Nova',
      body: `${label} — ${out.applied} page${out.applied === 1 ? '' : 's'} written. Tap to see them.`,
      tag: `woven-${job.id}`,
      url: out.recordId ? `./#/inbox?open=${out.recordId}` : './#/inbox',
    });
  } catch (e) {
    console.error(`ingest ${job.id}: auto-apply failed, left for review:`, e.message);
  }
}
