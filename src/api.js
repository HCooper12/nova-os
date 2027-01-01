import { isMacDevice } from './macTargets.js';
import { PLACES, boundWhere } from './where.js';
import { cachedArtBlobUrl, recipePhotoPath } from './artCache.js';
const STORAGE_KEY = 'novaos.connection';

export function getConnection() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const conn = JSON.parse(raw);
    return conn?.baseUrl && conn?.token ? conn : null;
  } catch {
    return null;
  }
}

export function setConnection(conn) {
  if (!conn) localStorage.removeItem(STORAGE_KEY);
  else localStorage.setItem(STORAGE_KEY, JSON.stringify(conn));
}

function baseOf(conn) {
  return conn.baseUrl.replace(/\/$/, '');
}

// Every request carries a timeout. Without one, a half-open TCP connection
// (routine on phone↔Tailscale network transitions) is a fetch that NEVER
// settles — and one of those used to freeze the whole sync pipeline forever
// while the chip still said LIVE. Long-poll paths pass a bigger budget.
const REQUEST_TIMEOUT_MS = 20_000;
function reqSignal(ms = REQUEST_TIMEOUT_MS) {
  try { return AbortSignal.timeout(ms); } catch { return undefined; } // older WebKit — degrade to no timeout
}
// A READ THE CALLER CAN CALL OFF (22 Nov 2026). `signal`, or `conn.signal`
// when a caller hands one connection to a whole batch of reads: that is how
// App.refreshLiveData calls off its snapshot, its retry and its per-slice
// fallback together when a spoken turn begins (src/turnPhase.js). The
// timeout still applies; whichever fires first aborts the request, and a
// timeout keeps its own name (macFetch below), so a caller's abort is never
// mistaken for one. Shared by call() and callSaying().
function readSignal(conn, timeoutMs, signal) {
  const timeout = reqSignal(timeoutMs);
  const own = signal || conn?.signal || null;
  if (!own) return timeout;
  if (!timeout) return own;
  try { if (typeof AbortSignal.any === 'function') return AbortSignal.any([timeout, own]); } catch { /* below */ }
  const ctl = new AbortController();
  const follow = (s) => {
    if (s.aborted) ctl.abort(s.reason);
    else s.addEventListener('abort', () => ctl.abort(s.reason), { once: true });
  };
  follow(timeout);
  follow(own);
  return ctl.signal;
}

// What any feature that needs the Mac says when there is no network (his
// wording, 14 Oct 2026). A network failure is rethrown as a TypeError with
// this message, so isOfflineError still sees it and the Outbox still queues;
// App.toastMsg shows it alone rather than after a feature's "X failed:".
// A timeout keeps its own error: the Mac may be there and merely slow.
export const OFFLINE_MESSAGE = 'Offline. Requires Mac connection.';
// A request that hit its own timeout (27 Oct 2026). Safari words it "Fetch is
// aborted", which reached him raw on Home ("Your day could not be read: Fetch
// is aborted.") the morning Tailscale on the Mac had switched off. The error
// keeps its name (AbortError/TimeoutError: outbox.js isOfflineError and every
// caller test the name) and only its words change, to what happened. A
// caller's own abort (a cancelled request) is not a timeout and is left as is.
export const TIMEOUT_MESSAGE = 'No answer from your Mac (the request timed out)';
async function macFetch(url, opts) {
  try {
    return await fetch(url, opts);
  } catch (e) {
    const timedOut = e?.name === 'TimeoutError' || (e?.name === 'AbortError' && opts?.signal?.reason?.name === 'TimeoutError');
    if (timedOut) {
      const err = new Error(TIMEOUT_MESSAGE);
      err.name = e.name;
      err.cause = e;
      throw err;
    }
    if (!(e instanceof TypeError)) throw e;
    const err = new TypeError(OFFLINE_MESSAGE);
    err.cause = e;
    throw err;
  }
}

async function call(conn, path, { timeoutMs, signal } = {}) {
  const res = await macFetch(baseOf(conn) + path, {
    headers: { Authorization: `Bearer ${conn.token}` },
    signal: readSignal(conn, timeoutMs, signal),
  });
  if (!res.ok) {
    // the status travels with the error: a 404 on a job means the server
    // FORGOT it (a restart), which the poller must not mistake for a blip
    const err = new Error(`${path} failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// A GET whose failure carries the server's own sentence (its JSON `error`),
// so a screen can say the real cause rather than "failed: 500". Used by the
// mentor pages; a network failure is the same OFFLINE/TIMEOUT error as call().
async function callSaying(conn, path, { timeoutMs, signal } = {}) {
  const res = await macFetch(baseOf(conn) + path, {
    headers: { Authorization: `Bearer ${conn.token}` },
    signal: readSignal(conn, timeoutMs, signal),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    const err = new Error(detail?.error || `the Mac answered ${res.status} to ${path}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ONE WRITE, HOWEVER MANY TIMES IT IS SENT (offline mode, 2 Nov 2026). A
// write the Outbox may replay carries an Idempotency-Key, the same on the
// first try and on every replay, and the server answers a repeat with the
// first answer (server/lib/idempotency.js). Set for exactly one call:
// `withIdempotencyKey(key, () => api.addFoodLogEntry(conn, entry))`. post()
// takes the key synchronously, before its first await, so no other request
// can pick it up.
let nextIdempotencyKey = null;
export function withIdempotencyKey(key, fn) {
  nextIdempotencyKey = key || null;
  try { return fn(); } finally { nextIdempotencyKey = null; }
}

async function post(conn, path, body, { timeoutMs } = {}) {
  const idemKey = nextIdempotencyKey;
  nextIdempotencyKey = null;
  const res = await macFetch(baseOf(conn) + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json', ...(idemKey ? { 'Idempotency-Key': idemKey } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: reqSignal(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    const err = new Error(detail?.error || `${path} failed: ${res.status}`);
    // the body travels too: a 409 from the Stash carries the item it already has
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return res.json();
}

async function put(conn, path, body, { timeoutMs } = {}) {
  const res = await macFetch(baseOf(conn) + path, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: reqSignal(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error || `${path} failed: ${res.status}`);
  }
  return res.json();
}

async function patch(conn, path, body, { timeoutMs } = {}) {
  const res = await macFetch(baseOf(conn) + path, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: reqSignal(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error || `${path} failed: ${res.status}`);
  }
  return res.json();
}

async function del(conn, path, { timeoutMs } = {}) {
  const res = await macFetch(baseOf(conn) + path, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${conn.token}` },
    signal: reqSignal(timeoutMs),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.error || `${path} failed: ${res.status}`);
  }
  return res.json();
}

export async function testConnection(baseUrl, token) {
  const base = baseUrl.replace(/\/$/, '');
  const health = await fetch(base + '/api/health');
  if (!health.ok) throw new Error('server unreachable');
  const notes = await fetch(base + '/api/notes', { headers: { Authorization: `Bearer ${token}` } });
  if (notes.status === 401) throw new Error('token rejected');
  if (!notes.ok) throw new Error(`vault read failed: ${notes.status}`);
  const data = await notes.json();
  return { noteCount: data.notes.length };
}

export const api = {
  // the glass meter's run, from his phone (src/glassMeter.js, server/routes/perf.js)
  reportGlass: (conn, report) => post(conn, '/api/perf/glass', report),
  // WORKING ON THIS MAC — every Claude Code session across every project.
  // Its own small endpoint rather than a slice of /api/ops, because the Ops
  // screen polls it every 20 seconds and recomputing the whole ops payload
  // that often would read the record ledger twenty times a minute.
  macSessions: (conn) => call(conn, '/api/ops/sessions'),
  showMacSession: (conn, sessionId) => post(conn, '/api/ops/sessions/show', { sessionId }),
  closeMacSession: (conn, sessionId) => post(conn, '/api/ops/sessions/close', { sessionId }),
  // control (13 Oct 2026): read, message, stop, start (lib/claudeSessionsLive.js)
  macSessionConversation: (conn, sessionId) => call(conn, `/api/ops/sessions/conversation?sessionId=${encodeURIComponent(sessionId)}&limit=12`),
  // a minute: stop + resume can take ~45 s on the Mac, and a client timeout
  // does not cancel the server, so a short one would call a success a failure
  messageMacSession: (conn, sessionId, text) => post(conn, '/api/ops/sessions/message', { sessionId, text }, { timeoutMs: 60_000 }),
  stopMacSession: (conn, sessionId) => post(conn, '/api/ops/sessions/stop', { sessionId }, { timeoutMs: 60_000 }),
  startMacSession: (conn, workspace, text) => post(conn, '/api/ops/sessions/start', { workspace, text }, { timeoutMs: 60_000 }),
  notes: (conn) => call(conn, '/api/notes'),
  library: (conn) => call(conn, '/api/library'),
  // DOCUMENTS (28 Sep 2026): what Coach, Nova and the Leader wrote as a thing
  // he can open, filed in the vault (server/lib/artifacts.js). Delete moves a
  // document to the trash; restore brings it back — the Undo rides that.
  artifacts: (conn, params = {}) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') q.set(k, String(v));
    const qs = q.toString();
    return call(conn, `/api/artifacts${qs ? `?${qs}` : ''}`);
  },
  artifact: (conn, id) => call(conn, `/api/artifacts/${encodeURIComponent(id)}`),
  pinArtifact: (conn, id, pinned) => post(conn, `/api/artifacts/${encodeURIComponent(id)}/pin`, { pinned: !!pinned }),
  trashArtifact: (conn, id) => del(conn, `/api/artifacts/${encodeURIComponent(id)}`),
  restoreArtifact: (conn, id) => post(conn, `/api/artifacts/${encodeURIComponent(id)}/restore`),
  libraryItem: (conn, id) => call(conn, `/api/library/item?id=${encodeURIComponent(id)}`),
  noteDetail: (conn, id) => call(conn, `/api/notes/detail?id=${encodeURIComponent(id)}`),
  recall: (conn, q) => call(conn, `/api/recall?q=${encodeURIComponent(q)}`),
  // K1 (mockup 117): the line, its marks, a date, words apart from meaning. `half` is 'words' | 'meaning' | 'both'.
  recallNotes: (conn, q, half = 'both') => call(conn, `/api/recall/notes?q=${encodeURIComponent(q)}&half=${half}`),
  learning: (conn) => call(conn, '/api/learning'),
  profile: (conn) => call(conn, '/api/profile'),
  setProfile: (conn, body) => put(conn, '/api/profile', body),
  // ABOUT YOU, BY SECTION (26 Oct 2026): one section replaced or confirmed,
  // filed on the Inbox rails (undo = inboxUndo with the recordId it returns)
  // `append: true` adds one line of his own words under what is there
  profileSection: (conn, key, text, confirm, append) => put(conn, '/api/profile/section', { key, text, confirm, ...(append ? { append: true } : {}) }),
  // one option phrase on or off in a section (27 Oct): its `- phrase` line, on the same rails
  profileOption: (conn, key, phrase, on) => put(conn, '/api/profile/option', { key, phrase, on }),
  // every Nova agent that reads his profile, so the page can show who uses it
  profileReach: (conn) => call(conn, '/api/profile/reach'),
  // the back-and-forth that fills About you: an interview (Nova picks the
  // questions) or one section; code files what he learned
  profileTalkStart: (conn, { mode = 'interview', key = null } = {}) => post(conn, '/api/profile/talk/start', { mode, key }, { timeoutMs: 60_000 }),
  // retract: his correction of a misheard answer; continued: he kept talking (27 Oct)
  // `note`: the cut he made in Nova's last line (src/interruptTurn.js), beside his words, never in them
  profileTalk: (conn, history, text, { mode = 'interview', questionId = null, retract = false, continued = false, note = null } = {}) => post(conn, '/api/profile/talk', { history, text, mode, questionId, ...(retract ? { retract: true } : {}), ...(continued ? { continued: true } : {}), ...(note ? { note } : {}) }, { timeoutMs: 120_000 }),
  // where the interview stands: { pending: {q, key, askedAt} | null, learnedThisWeek, sessions }
  profileInterview: (conn) => call(conn, '/api/profile/interview'),
  startNoteSummary: (conn, id) => post(conn, '/api/notes/summary', { id }),
  noteSummaryJob: (conn, jobId) => call(conn, `/api/notes/summary/${encodeURIComponent(jobId)}`),
  activity: (conn) => call(conn, '/api/activity'),
  graph: (conn) => call(conn, '/api/graph'),
  recipes: (conn) => call(conn, '/api/recipes'),
  addRecipe: (conn, recipe) => post(conn, '/api/recipes', recipe),
  scanRecipe: (conn, images) => post(conn, '/api/recipes/scan', { images }, { timeoutMs: 90_000 }), // photo uploads over cellular need headroom
  scanRecipeJob: (conn, jobId) => call(conn, `/api/recipes/scan/${encodeURIComponent(jobId)}`),
  // mockup 127: one sentence + any number of photos (labels, the plate, a
  // card) → lines with amounts, every sum done by code on the Mac
  describeRecipe: (conn, text, images, hints) => post(conn, '/api/recipes/describe', { text, images, hints }, { timeoutMs: 120_000 }),
  describeRecipeJob: (conn, jobId) => call(conn, `/api/recipes/describe/${encodeURIComponent(jobId)}`),
  // the Recent view: recipes by the day they were added, and reels that did not land
  recipesRecent: (conn, days = 30) => call(conn, `/api/recipes/recent?days=${days}`),
  // the recipe editor's label pass: photos + grams + servings → per-serving macros to review
  labelMacros: (conn, labels, servings) => post(conn, '/api/recipes/label-macros', { labels, servings }, { timeoutMs: 90_000 }),
  labelMacrosJob: (conn, jobId) => call(conn, `/api/recipes/label-macros/${encodeURIComponent(jobId)}`),
  editRecipe: (conn, id, body) => post(conn, `/api/recipes/${encodeURIComponent(id)}/edit`, body),
  tweakRecipe: (conn, id, request, prior, images) => post(conn, `/api/recipes/${encodeURIComponent(id)}/tweak`, { request, prior, ...(images?.length ? { images } : {}) }),
  tweakRecipeJob: (conn, jobId) => call(conn, `/api/recipes/tweak/${encodeURIComponent(jobId)}`),
  addAlternate: (conn, id, alt) => post(conn, `/api/recipes/${encodeURIComponent(id)}/alternates`, alt),
  addRecipePhoto: (conn, id, imageDataUrl) => post(conn, `/api/recipes/${encodeURIComponent(id)}/photo`, { image: imageDataUrl }, { timeoutMs: 90_000 }),
  // by version, a photo is kept on the phone and fetched once (artCache.js);
  // with no version it is fetched as before. null = no photo yet
  recipePhotoBlobUrl: async (conn, id, v = null) => {
    const pq = recipePhotoPath(id, v);
    const ask = () => fetch(baseOf(conn) + pq, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (v) return cachedArtBlobUrl(ask, pq);
    const res = await ask();
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  // jackets and posters are kept on the phone between launches (artCache.js);
  // null = no art, and the generated cover stands
  bookCoverBlobUrl: async (conn, title, author) => {
    const q = new URLSearchParams({ title: title || '' });
    if (author) q.set('author', author);
    const pq = `/api/library/cover?${q}`;
    return cachedArtBlobUrl(() => fetch(baseOf(conn) + pq, { headers: { Authorization: `Bearer ${conn.token}` } }), pq);
  },
  sourcePosterBlobUrl: async (conn, url) => {
    const pq = `/api/library/poster?url=${encodeURIComponent(url || '')}`;
    return cachedArtBlobUrl(() => fetch(baseOf(conn) + pq, { headers: { Authorization: `Bearer ${conn.token}` } }), pq);
  },
  // MENTORS (slice 1, 22 Nov 2026): the people Nova studies, read for the
  // Library tiles and a mentor's own page; the pictures come through
  // mediaBlobUrl (the cut-out, the wall's sprite, a video's frame)
  mentors: (conn) => callSaying(conn, '/api/mentors'),
  mentor: (conn, id) => callSaying(conn, `/api/mentors/${encodeURIComponent(id)}`),
  mentorQueue: (conn) => callSaying(conn, '/api/mentors/queue'),
  mentorWall: (conn, id) => callSaying(conn, `/api/mentors/${encodeURIComponent(id)}/wall`),
  mentorBook: (conn, id) => callSaying(conn, `/api/mentors/${encodeURIComponent(id)}/book`, { timeoutMs: 40_000 }),
  mentorPause: (conn, id, paused) => post(conn, `/api/mentors/${encodeURIComponent(id)}/${paused ? 'pause' : 'resume'}`),
  mentorQueuePause: (conn, paused) => post(conn, '/api/mentors/queue/pause', { paused }),
  mentorRetrySource: (conn, key) => post(conn, '/api/mentors/source/retry', { key }),
  // MENTORS NEWS (slice 2, 25 Nov 2026): the feed, the review items and his
  // calls on them, a brief of one video, the transcript around a mark, the
  // newest weave taken back, a stopped weave tried again
  mentorNews: (conn) => callSaying(conn, '/api/mentors/news'),
  mentorTranscript: (conn, key, at) => callSaying(conn, `/api/mentors/source/transcript?key=${encodeURIComponent(key)}${at == null ? '' : `&at=${Math.round(at)}`}&rest=1`),
  mentorResearch: (conn, id, rid, kind, question) => post(conn, `/api/mentors/${encodeURIComponent(id)}/raised/${encodeURIComponent(rid)}/research`, { kind, question }),
  mentorRaisedStatus: (conn, id, rid, status) => post(conn, `/api/mentors/${encodeURIComponent(id)}/raised/${encodeURIComponent(rid)}`, { status }),
  mentorBrief: (conn, key) => post(conn, '/api/mentors/source/brief', { key }),
  mentorWeaveUndo: (conn, batchId) => post(conn, '/api/mentors/weave/undo', { batchId }),
  mentorWeaveRetry: (conn, id) => post(conn, `/api/mentors/${encodeURIComponent(id)}/weave/retry`),
  shoppingList: (conn) => call(conn, '/api/shopping-list'),
  // PROJECTS (phase 1, 29 Oct 2026): the kernel's records + the linked three
  projects: (conn) => call(conn, '/api/projects'),
  project: (conn, id) => call(conn, `/api/projects/${encodeURIComponent(id)}`),
  projectIntake: (conn, text, sessionId) => post(conn, '/api/projects/intake', { text, sessionId: sessionId || null }),
  projectIntakeJob: (conn, jobId) => call(conn, `/api/projects/intake/${encodeURIComponent(jobId)}`),
  projectStage: (conn, id, to, reason) => post(conn, `/api/projects/${encodeURIComponent(id)}/stage`, { to, reason: reason || '' }),
  projectArchive: (conn, id) => post(conn, `/api/projects/${encodeURIComponent(id)}/archive`, {}),
  projectSettings: (conn, id, patch) => post(conn, `/api/projects/${encodeURIComponent(id)}/settings`, patch),
  // phase 2: research for a project, a video for it, and his "Watch them" on found videos
  projectResearch: (conn, id, question, model) => post(conn, `/api/projects/${encodeURIComponent(id)}/research`, { question, ...(model ? { model } : {}) }),
  projectWatch: (conn, id, { url, lens, question } = {}) => post(conn, `/api/projects/${encodeURIComponent(id)}/watch`, { url, ...(lens ? { lens } : {}), ...(question ? { question } : {}) }),
  // phase 3: the queue. `now` is his yes; projectQueueRun is his press (one project, or all)
  projectJob: (conn, id, { kind, input, now = false, origin = 'button' } = {}) => post(conn, `/api/projects/${encodeURIComponent(id)}/jobs`, { kind, input, now, origin }),
  projectJobRetry: (conn, id, jobId) => post(conn, `/api/projects/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobId)}/retry`, {}),
  projectJobCancel: (conn, id, jobId) => post(conn, `/api/projects/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobId)}/cancel`, {}),
  projectJobAnswer: (conn, id, jobId, answer) => post(conn, `/api/projects/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobId)}/answer`, { answer }),
  projectQueueRun: (conn, projectId = null) => post(conn, '/api/projects/queue/run', projectId ? { projectId } : {}),
  projectCandidatesWatch: (conn, id, recordId, urls) => post(conn, `/api/projects/${encodeURIComponent(id)}/candidates/${encodeURIComponent(recordId)}/watch`, { urls }),
  // his products in his recipes (mockup 109)
  products: (conn, line) => call(conn, `/api/products${line ? `?for=${encodeURIComponent(line)}` : ''}`),
  productSearch: (conn, q) => call(conn, `/api/products/search?q=${encodeURIComponent(q)}`),
  productSave: (conn, product) => post(conn, '/api/products', product),
  productLabel: (conn, image) => post(conn, '/api/products/label', { image }),
  productLabelJob: (conn, jobId) => call(conn, `/api/products/label/${encodeURIComponent(jobId)}`),
  recipeProducts: (conn, id) => call(conn, `/api/recipes/${encodeURIComponent(id)}/products`),
  // what each line of the editor counts (mockup 141); the first time a line is seen the Mac breaks it down once
  recipeCount: (conn, id, ingredients, servings) => post(conn, `/api/recipes/${encodeURIComponent(id)}/count`, { ingredients, servings }, { timeoutMs: 90_000 }),
  recipeProductLink: (conn, id, line, productId, scope = 'all') => post(conn, `/api/recipes/${encodeURIComponent(id)}/products`, { line, productId, scope }),
  productApplyJob: (conn, jobId) => call(conn, `/api/products/apply/${encodeURIComponent(jobId)}`),
  // the label photo kept with a product (mockup 135): fetched with his token, shown as a blob
  productPhotoBlobUrl: async (conn, id) => {
    const res = await fetch(baseOf(conn) + `/api/products/${encodeURIComponent(id)}/photo`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  stash: (conn) => call(conn, '/api/stash'),
  stashAdd: (conn, item) => post(conn, '/api/stash/items', item),
  stashRemove: (conn, raw) => post(conn, '/api/stash/items/remove', { raw }),
  // THE STASH REBUILD (10 Oct 2026): every other write through one door, each
  // answering with the record whose Undo takes it back (server/lib/stashRails.js)
  stashAct: (conn, raw, action, args = {}) => post(conn, '/api/stash/items/act', { raw, action, ...args }),
  stashShelf: (conn, name, date) => post(conn, '/api/stash/shelves', { name, date: date || null }),
  // reads the page once on the Mac (the polite queue): its name and picture, or the duplicate
  stashPreview: (conn, url) => post(conn, '/api/stash/preview', { url }, { timeoutMs: 30000 }),
  stashOpened: (conn, url) => post(conn, '/api/stash/opened', { url }),
  stashPlace: (conn, url, para) => post(conn, '/api/stash/place', { url, para }),
  stashReader: (conn, url) => post(conn, '/api/stash/reader', { url }, { timeoutMs: 30000 }),
  stashImageBlobUrl: async (conn, file) => {
    const res = await fetch(baseOf(conn) + `/api/stash/image/${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  renameCurrentVersion: (conn, recipeId, label) => post(conn, `/api/recipes/${encodeURIComponent(recipeId)}/rename-current`, { label }),
  renameAlternate: (conn, recipeId, altId, label) => post(conn, `/api/recipes/${encodeURIComponent(recipeId)}/alternates/rename`, { altId, label }),
  describeFood: (conn, text) => post(conn, '/api/food-log/describe', { text }),
  // correct an estimate in words — the plate and his sentence, never the photo again
  refineFood: (conn, body) => post(conn, '/api/food-log/refine', body),
  addShoppingItems: (conn, items) => post(conn, '/api/shopping-list/items', { items }),
  // an add planned on the phone (mockup 142): every item carries its own id,
  // so the answer is the list with them on it, and a retry adds nothing twice
  addShoppingPlanned: (conn, items) => post(conn, '/api/shopping-list/items', { items }),
  addShoppingItemsJob: (conn, jobId) => call(conn, `/api/shopping-list/add-items/${encodeURIComponent(jobId)}`),
  toggleShoppingItem: (conn, id, checked) => post(conn, '/api/shopping-list/toggle', { id, checked }),
  confirmShoppingCompletion: (conn) => post(conn, '/api/shopping-list/confirm-completion'),
  // A book he owns: the FILE goes up as bytes (EPUB/PDF are binary — reading
  // them as text destroys them), and the server extracts and weaves it.
  uploadBookFile: async (conn, file, { title, author } = {}) => {
    const q = new URLSearchParams({ filename: file.name });
    if (title) q.set('title', title);
    if (author) q.set('author', author);
    // baseOf(conn), NOT conn.url — conn has no `url` property. The undefined
    // interpolated into a RELATIVE path, so every book upload was POSTed to
    // the app's own origin (GitHub Pages) instead of his server: an instant
    // 404-shaped failure with nothing in the server log, on every attempt,
    // since the day this shipped.
    let res;
    try {
      res = await fetch(`${baseOf(conn)}/api/ingest/book-file?${q}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/octet-stream' },
        body: file,
      });
    } catch (err) {
      // A rejected fetch has no status and a useless message ("Failed to
      // fetch"). Say where the upload was going — a blocked request and a
      // down server read identically without it.
      throw new Error(`the upload never left the browser (${err.message}) — Nova at ${baseOf(conn)} was never reached. Check Settings → connection, then pick the file again.`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `upload failed (${res.status})`);
    return data;
  },
  setShoppingQty: (conn, id, qty) => post(conn, '/api/shopping-list/qty', { id, qty }),
  clearShoppingList: (conn) => post(conn, '/api/shopping-list/clear'),
  shopTakenOff: (conn) => call(conn, '/api/shopping-list/taken-off'),
  restoreShoppingList: (conn, items) => post(conn, '/api/shopping-list/restore', { items }),
  // the summary Shopping screen (mockup 92): a line removed with its Undo set,
  // prices read from the chains, rewards offers from his saved emails, logos
  removeShoppingItems: (conn, ids, via = null) => post(conn, '/api/shopping-list/remove', { ids, ...(via ? { via } : {}) }),
  shopPrices: (conn) => call(conn, '/api/shopping/prices'),
  shopRetry: (conn, chain) => post(conn, '/api/shopping/prices/retry', { chain }),
  shopOffers: (conn) => call(conn, '/api/shopping/offers'),
  shopPin: (conn, key, product) => post(conn, '/api/shopping/pins', { key, product }),
  shopOfferMark: (conn, id, body) => post(conn, `/api/shopping/offers/${encodeURIComponent(id)}/mark`, body),
  shopLogos: (conn) => call(conn, '/api/shopping/logos'),
  shopLogoBlobUrl: async (conn, key) => {
    const res = await fetch(baseOf(conn) + `/api/shopping/logo/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null; // no logo cached: the drawn mark stands
    return URL.createObjectURL(await res.blob());
  },
  rotation: (conn) => call(conn, '/api/rotation'),
  setRotationSlot: (conn, slot, recipeId) => post(conn, '/api/rotation', { slot, recipeId }),
  setRotationVariant: (conn, slot, altId, recipeId = null) => post(conn, '/api/rotation/variant', { slot, altId, recipeId }),
  promoteRecipeAlternate: (conn, id, altId) => post(conn, `/api/recipes/${encodeURIComponent(id)}/promote`, { altId }),
  setRotationConsumed: (conn, slot, consumed) => post(conn, '/api/rotation/consume', { slot, consumed }),
  // rotation v2 (7 Sep): several options per slot, one in focus, each tickable; extra meals; cooked portions
  setRotationOption: (conn, slot, recipeId, on) => post(conn, '/api/rotation/option', { slot, recipeId, on }),
  setRotationFocus: (conn, slot, recipeId) => post(conn, '/api/rotation/focus', { slot, recipeId }),
  // `date` (a past YYYY-MM-DD) lands the tick on that day's log; the reply is then { rotation, day, date }
  setRotationEaten: (conn, slot, recipeId, eaten, date) => post(conn, '/api/rotation/eaten', { slot, recipeId, eaten, ...(date ? { date } : {}) }),
  addRotationSlot: (conn, label) => post(conn, '/api/rotation/slot', { label }),
  renameRotationSlot: (conn, key, label) => post(conn, `/api/rotation/slot/${encodeURIComponent(key)}/rename`, { label }),
  removeRotationSlot: (conn, key) => post(conn, `/api/rotation/slot/${encodeURIComponent(key)}/remove`, {}),
  setPortions: (conn, recipeId, count, name, frozen) => post(conn, '/api/portions', { recipeId, count, name, ...(frozen ? { frozen: true } : {}) }),
  adjustPortions: (conn, recipeId, delta, name) => post(conn, '/api/portions/adjust', { recipeId, delta, name }),
  foodLog: (conn, date) => call(conn, `/api/food-log${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  nutritionMonth: (conn) => call(conn, '/api/nutrition-month'),
  nutritionWeek: (conn) => call(conn, '/api/nutrition-week'),
  deleteRecipe: (conn, id) => del(conn, `/api/recipes/${encodeURIComponent(id)}`),
  foodHistory: (conn, days = 45) => call(conn, `/api/food-log/history?days=${days}`),
  foodRecent: (conn, days = 90) => call(conn, `/api/food-log/recent?days=${days}`),
  // PICK IT UP — the chain + supermarket catalogue, searched against what is
  // left of today. Blank budget fields are OMITTED, never sent as 0: a 0 kcal
  // budget is a claim, a missing one means "ignore this macro".
  eatOut: (conn) => call(conn, '/api/eat-out'),
  eatOutFits: (conn, params = {}) => {
    const qs = Object.entries(params)
      .filter(([, v]) => v != null && String(v).trim() !== '' && !(Array.isArray(v) && !v.length))
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(Array.isArray(v) ? v.join(',') : String(v).trim())}`)
      .join('&');
    return call(conn, `/api/eat-out/fits${qs ? `?${qs}` : ''}`);
  },
  eatOutRefresh: (conn) => post(conn, '/api/eat-out/refresh', {}),
  eatOutRefreshJob: (conn, id) => call(conn, `/api/eat-out/refresh/${encodeURIComponent(id)}`),
  addFoodLogEntry: (conn, entry) => post(conn, '/api/food-log', entry),
  editFoodLogEntry: (conn, id, body) => patch(conn, `/api/food-log/${encodeURIComponent(id)}`, body),
  deleteFoodLogEntry: (conn, id, date) => del(conn, `/api/food-log/${encodeURIComponent(id)}${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  // the whole-entry undo: the entry verbatim, back where it sat in the day
  restoreFoodLogEntry: (conn, id, body) => post(conn, `/api/food-log/${encodeURIComponent(id)}/restore`, body),
  // MAKE-UP DAY — this date is finishing a prior session, not a standard one
  setMakeupDay: (conn, date, routineId) => post(conn, '/api/workouts/makeup', { date, routineId }),
  clearMakeupDay: (conn, date) => del(conn, `/api/workouts/makeup/${encodeURIComponent(date)}`),
  // TWO WORKOUTS ON ONE DAY, that date only (mockup 104): the reply carries `prior` for Undo
  dayPlans: (conn, from) => call(conn, `/api/workouts/day-plans${from ? `?from=${encodeURIComponent(from)}` : ''}`),
  setDayPlan: (conn, date, routineIds) => put(conn, `/api/workouts/day-plans/${encodeURIComponent(date)}`, { routineIds }),
  // FORM CHECK — the protocol first, then one clip of one working set
  formCheckProtocol: (conn, exercise) => call(conn, `/api/form-check/protocol?exercise=${encodeURIComponent(exercise || '')}`),
  formCheckStart: (conn, body) => post(conn, '/api/form-check', body, { timeoutMs: 180_000 }),
  formCheckJob: (conn, jobId) => call(conn, `/api/form-check/${encodeURIComponent(jobId)}`),
  // THE ITEMISED PLATE — one line off a meal, and its undo
  removeFoodLogItem: (conn, id, itemId, date) => del(conn, `/api/food-log/${encodeURIComponent(id)}/item/${encodeURIComponent(itemId)}${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  restoreFoodLogItem: (conn, id, body) => post(conn, `/api/food-log/${encodeURIComponent(id)}/item/restore`, body),
  startFoodScan: (conn, mode, images, note) => post(conn, '/api/food-log/scan', { mode, images, note }, { timeoutMs: 90_000 }),
  foodScanJob: (conn, jobId) => call(conn, `/api/food-log/scan/${encodeURIComponent(jobId)}`),
  plateWeight: (conn) => call(conn, '/api/food-log/plate'),
  setPlateWeight: (conn, body) => put(conn, '/api/food-log/plate', body),
  lookupBarcode: (conn, code) => call(conn, `/api/food-log/barcode/${encodeURIComponent(code)}`),
  addQuickRecipe: (conn, body) => post(conn, '/api/recipes/quick', body),
  // opts pass-through: the post-snapshot straggler fetch needs a longer
  // timeout (a genuinely cold CalDAV read can run past the 20s default)
  calendarToday: (conn, opts) => call(conn, '/api/calendar/today', opts),
  calendars: (conn) => call(conn, '/api/calendar/calendars'),
  setHiddenCalendars: (conn, hidden) => post(conn, '/api/calendar/calendars/hidden', { hidden }),
  // 60s: interpretation spawns the CLI and measured ~18s on a real request —
  // the 20s default aborted it at 19.9s and the ask silently did nothing
  calendarCommand: (conn, text) => post(conn, '/api/calendar/command', { text }, { timeoutMs: 60_000 }),
  calendarRange: (conn, days = 14) => call(conn, `/api/calendar/range?days=${days}`),
  workoutExercises: (conn) => call(conn, '/api/workouts/exercises'),
  addWorkoutExercise: (conn, name, muscleGroup, trackingType) => post(conn, '/api/workouts/exercises', { name, muscleGroup, trackingType }),
  // where an exercise should start if added to the session in progress
  trainToday: (conn) => call(conn, '/api/train/today'),
  exerciseNext: (conn, id) => call(conn, `/api/workouts/exercises/${encodeURIComponent(id)}/next`),
  workoutRoutines: (conn) => call(conn, '/api/workouts/routines'),
  createWorkoutRoutine: (conn, name, exercises) => post(conn, '/api/workouts/routines', { name, exercises }),
  updateWorkoutRoutine: (conn, id, patch) => put(conn, `/api/workouts/routines/${encodeURIComponent(id)}`, patch),
  archiveWorkoutRoutine: (conn, id) => post(conn, `/api/workouts/routines/${encodeURIComponent(id)}/archive`, {}),
  restoreWorkoutRoutine: (conn, id) => post(conn, `/api/workouts/routines/${encodeURIComponent(id)}/restore`, {}),
  reorderWorkoutRoutines: (conn, ids) => post(conn, '/api/workouts/routines/order', { ids }),
  // mockup 128: his show/hide/order call for Train's routine tiles
  setRoutineRotation: (conn, changes) => post(conn, '/api/workouts/routines/rotation', { changes }),
  setExerciseRest: (conn, id, restSeconds) => patch(conn, `/api/workouts/exercises/${encodeURIComponent(id)}`, { restSeconds }),
  deleteWorkoutRoutine: (conn, id) => del(conn, `/api/workouts/routines/${encodeURIComponent(id)}`),
  setWorkoutScheduleDay: (conn, day, routineId) => post(conn, '/api/workouts/schedule', { day, routineId }),
  workoutSessions: (conn, params) => call(conn, `/api/workouts/sessions${params ? '?' + new URLSearchParams(params).toString() : ''}`),
  // each lift's best before today, for the live session's record banner
  workoutBests: (conn, ids) => call(conn, `/api/workouts/bests?ids=${encodeURIComponent(ids.join(','))}`),
  completeWorkoutSession: (conn, session) => post(conn, '/api/workouts/sessions', session),
  workoutGoals: (conn) => call(conn, '/api/workouts/goals'),
  setWorkoutGoals: (conn, body) => put(conn, '/api/workouts/goals', body),
  askCoach: (conn, question, sessionId, liveSession, attachmentId = null) => post(conn, '/api/workouts/coach', { question, sessionId, liveSession, attachmentId }),
  quickSession: (conn, minutes, note) => post(conn, '/api/workouts/quick-session', { minutes, note }),
  quickSessionPrepare: (conn, plan) => post(conn, '/api/workouts/quick-session/prepare', { plan }),
  updateWorkoutSession: (conn, id, body) => put(conn, `/api/workouts/sessions/${encodeURIComponent(id)}`, body),
  deleteWorkoutSession: (conn, id) => del(conn, `/api/workouts/sessions/${encodeURIComponent(id)}`),
  // `only` narrows the sync to named slices — used by the targeted resync a
  // tagged write nudge triggers. Omit it for the full sync.
  coachApply: (conn, body) => post(conn, '/api/workouts/coach-apply', body),
  coachApplyJob: (conn, jobId) => call(conn, `/api/workouts/coach-apply/${encodeURIComponent(jobId)}`),
  // a few bytes that prove the Mac is there: asked when the big sync stalls,
  // so a slow download on mobile data is never mistaken for no Mac at all
  ping: (conn) => call(conn, '/api/health', { timeoutMs: 8_000 }),
  // `place` (src/where.js): where this device is, so the alerts slice can
  // say which cards may show, speak or wait. The closed set only.
  snapshot: (conn, { only, place } = {}) => {
    const q = [only?.length ? `only=${encodeURIComponent(only.join(','))}` : '', PLACES.includes(place) ? `place=${place}` : ''].filter(Boolean).join('&');
    return call(conn, q ? `/api/snapshot?${q}` : '/api/snapshot', { timeoutMs: 30_000 });
  },
  getInboxConfig: (conn) => call(conn, '/api/inbox-config'),
  setInboxConfigMode: (conn, mode) => put(conn, '/api/inbox-config', { mode }),
  // the model board — one lane per write, so a toggle never rewrites a model
  modelPrefs: (conn) => call(conn, '/api/model-prefs'),
  // which surfaces should still ask "Opus, or is X fine?" given his board
  modelGates: (conn) => call(conn, '/api/model-gates'),
  setModelLane: (conn, lane, patch) => put(conn, '/api/model-prefs', { lane, ...patch }),
  setLaneProvider: (conn, lane, provider) => put(conn, '/api/model-prefs', { lane, provider }),
  setModelFallback: (conn, enabled) => put(conn, '/api/model-prefs/fallback', { enabled }),
  warmLocalModel: (conn) => post(conn, '/api/model-prefs/local/warm', {}),
  // local first, and which model on this Mac: { first?, model? }
  setLocalPrefs: (conn, patch) => put(conn, '/api/model-prefs/local', patch),
  resetModelLane: (conn, lane) => post(conn, '/api/model-prefs/reset', lane ? { lane } : {}),
  saveSessionDraft: (conn, body) => put(conn, '/api/workouts/session-draft', body),
  getSessionDraft: (conn, since) => call(conn, `/api/workouts/session-draft${since ? `?since=${since}` : ''}`),
  wristDevices: (conn) => call(conn, '/api/wrist/devices'),
  wristPairOpen: (conn) => post(conn, '/api/wrist/pair/open', {}),
  wristPairClose: (conn) => post(conn, '/api/wrist/pair/close', {}),
  wristPairApprove: (conn, code) => post(conn, '/api/wrist/pair/approve', { code }),
  wristUnpair: (conn, id) => del(conn, `/api/wrist/devices/${encodeURIComponent(id)}`),
  clearSessionDraft: (conn, reason) => del(conn, `/api/workouts/session-draft${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`),
  getDiscardedDraft: (conn) => call(conn, '/api/workouts/session-draft/discarded'),
  restoreDiscardedDraft: (conn) => post(conn, '/api/workouts/session-draft/restore'),
  workoutCarryovers: (conn) => call(conn, '/api/workouts/carryovers'),
  addCarryover: (conn, body) => post(conn, '/api/workouts/carryovers', body),
  rescheduleCarryover: (conn, id, forDate) => post(conn, `/api/workouts/carryovers/${encodeURIComponent(id)}/reschedule`, { forDate }),
  removeCarryover: (conn, id) => del(conn, `/api/workouts/carryovers/${encodeURIComponent(id)}`),
  // mockup 128: "Keep it separate", and a make-up day demoted to plain debt
  setCarryoverFlags: (conn, id, flags) => post(conn, `/api/workouts/carryovers/${encodeURIComponent(id)}/flags`, flags),
  journalEntries: (conn, limit) => call(conn, `/api/journal/entries${limit ? '?limit=' + limit : ''}`),
  addJournalEntry: (conn, text, linkedTitle, opts = {}) => post(conn, '/api/journal/entries', { text, linkedTitle, ...opts }),
  startJournalPrompt: (conn, seedTitle, seedExcerpt) => post(conn, '/api/journal/prompt', { seedTitle, seedExcerpt }),
  journalPromptJob: (conn, jobId) => call(conn, `/api/journal/prompt/${encodeURIComponent(jobId)}`),
  // his Journal, mockup 95: a prompt of one kind written at the tap, a retag, the Undo on a save, and Notion
  journalPrompts: (conn, kind, opts = {}) => post(conn, '/api/journal/prompts', { kind, ...opts }),
  retagJournalEntry: (conn, novaId, tag) => patch(conn, `/api/journal/entries/${encodeURIComponent(novaId)}`, { tag }),
  unsaveJournalEntry: (conn, novaId) => del(conn, `/api/journal/entries/${encodeURIComponent(novaId)}`),
  setJournalPrivate: (conn, on) => put(conn, '/api/journal/privacy', { private: on }),
  journalNotion: (conn) => call(conn, '/api/journal/notion'),
  syncJournalNotion: (conn) => post(conn, '/api/journal/notion/sync'),
  startClaudeCodeMessage: (conn, text, sessionId, model, workspace) => post(conn, '/api/claude-code/message', { text, sessionId, model, workspace }),
  claudeCodeJob: (conn, jobId) => call(conn, `/api/claude-code/message/${encodeURIComponent(jobId)}`),
  // the Leader — leadership development: daily idea, chat, reflection intake
  // THE FORGE — built, cost-capped, verified live in August with a real
  // snake game, and until now reachable only by curl: src/api.js had no
  // forge methods at all, so no screen could start, stop or read a job.
  forgeJobs: (conn) => call(conn, '/api/forge'),
  forgeStart: (conn, prompt, model) => post(conn, '/api/forge', { prompt, model }),
  forgeStop: (conn, id) => post(conn, `/api/forge/${encodeURIComponent(id)}/stop`),
  forgeProofUrl: (conn, id) => `${conn.baseUrl.replace(/\/$/, '')}/api/forge/${encodeURIComponent(id)}/proof`,
  // the Scout — research a person or a social account into the vault
  researchPerson: (conn, subject, notes, model) => post(conn, '/api/ingest/person', { subject, notes, model }),
  openIngestJobs: (conn) => call(conn, '/api/ingest'),
  browserStatus: (conn) => call(conn, '/api/browser/status'),
  browserSignIn: (conn, url) => post(conn, '/api/browser/sign-in', { url }),
  // NOTION, HIS KEY: a status read (never the token itself), a save that the
  // Mac checks with Notion before it ever lands on disk, and a disconnect.
  notionStatus: (conn) => call(conn, '/api/integrations/notion'),
  saveNotionToken: (conn, token) => post(conn, '/api/integrations/notion', { token }),
  disconnectNotion: (conn) => del(conn, '/api/integrations/notion'),
  briefState: (conn) => call(conn, '/api/brief-state'),
  markBriefDelivered: (conn, variant) => post(conn, '/api/brief-state/delivered', { variant }),
  // the landing of a named hello: { helloId, text?, at?, nodId? }. With no
  // body (an older answer with no helloId) the server's old behaviour holds.
  markGreeted: (conn, body = null) => post(conn, '/api/brief-state/greeted', body || undefined),
  markRitualDone: (conn, kind) => post(conn, '/api/brief-state/ritual-done', { kind }),
  // the day's stance and the keepsake (mockup 150): "Push me anyway", its
  // Undo, and "Take it off" (a filed record; its Undo is inboxUndo)
  dayStancePush: (conn) => post(conn, '/api/day-stance/push'),
  dayStanceEase: (conn) => post(conn, '/api/day-stance/ease'),
  takeOffKeepsake: (conn) => post(conn, '/api/own-accord/take-off'),
  // the day's dress (mockup 151): take it down (undo is the record's inbox undo),
  // and his switches on Settings › Nova's own touches
  takeDownDress: (conn) => post(conn, '/api/own-accord/take-down'),
  ownTouches: (conn) => call(conn, '/api/own-accord/touches'),
  setOwnTouches: (conn, patch) => put(conn, '/api/own-accord/touches', patch),
  leader: (conn) => call(conn, '/api/leader'),
  // the briefing, ready to read or play (or its progress while agents run)
  briefing: (conn, id) => call(conn, `/api/briefing/${encodeURIComponent(id)}`),
  // the browser hand, live: its steps and the windows it has opened
  browseLive: (conn, id) => call(conn, `/api/browse/${encodeURIComponent(id)}/live`),
  // open a page FOR REAL — in Nova's own visible browser on the Mac
  browseOpen: (conn, url) => post(conn, '/api/browse/open', { url }),
  // WRAP THE DAY — one counted sentence about today's food (server/lib/wrapDay.js)
  wrapDay: (conn) => call(conn, '/api/wrap'),

  // THE REPERTOIRE — one technique a day, and the tap that says he practised
  // it (server/lib/repertoire.js). `today` records the day's pick on first
  // read, which is what keeps Home and the spoken brief agreeing.
  // his answer to what the Leader asked — typed or spoken, taken in place
  // A MODEL LANE CANNOT LIVE ON THE 20s DEFAULT. This one did, and it ran for
  // ~40s, so his phone aborted every time — while the server, which Express
  // does not cancel when a socket closes, filed the answer anyway. He saw
  // failure, sent it again, and the second pass resolved a struggle the first
  // had just written. Every lane below that spawns a model gets room.
  leaderAnswer: (conn, text) => post(conn, '/api/leader/situation/answer', { text }, { timeoutMs: 120_000 }),
  repertoireToday: (conn) => call(conn, '/api/repertoire/today'),
  repertoire: (conn) => call(conn, '/api/repertoire'),
  // `result` ('landed' | 'missed' | null) only when Wrap the day asks; absent
  // keeps whatever he already said (server/lib/repertoire.js logPractice)
  repertoirePractice: (conn, outcome, note, result) => post(conn, '/api/repertoire/practice', result === undefined ? { outcome, note } : { outcome, note, result }),
  repertoireAnalyse: (conn, url, prose) => post(conn, '/api/repertoire/analyse', { url, prose }),
  // THE INTAKE — the interview runs on the glass; the server knows, parses, proposes
  intakePrefill: (conn) => call(conn, '/api/intake/prefill'),
  intakeAnswer: (conn, key, text) => post(conn, '/api/intake/answer', { key, text }),
  intakePropose: (conn, facts) => post(conn, '/api/intake/propose', { facts }),
  intakeApply: (conn, change) => post(conn, '/api/intake/apply', { change }),
  intakeReview: (conn) => call(conn, '/api/intake/review'),
  intakeReviewRun: (conn) => post(conn, '/api/intake/review'),
  // THE MONDAY CHECK-IN (mockup 136): the latest week as figures, the weeks before it, the targets
  fuelCheckin: (conn) => call(conn, '/api/fuel/checkin'),
  browseShotBlobUrl: async (conn, id, file) => {
    const res = await fetch(baseOf(conn) + `/api/browse/${encodeURIComponent(id)}/shot/${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  // A PICTURE FROM NOVA'S OWN ORIGIN (8 Nov 2026): the glass's page covers,
  // video posters and images are served under /api, which needs the token,
  // and the PWA's origin is not the Mac's, so an <img src="/api/…"> can
  // never load. The bytes are fetched with the token and kept as a blob URL,
  // once per path (src/MediaImg.jsx).
  mediaBlobUrl: async (conn, apiPath) => {
    if (!conn || !/^\/api\//.test(String(apiPath || ''))) return null;
    const res = await fetch(baseOf(conn) + apiPath, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  briefingMediaBlobUrl: async (conn, key) => {
    const res = await fetch(baseOf(conn) + `/api/briefing/media/${encodeURIComponent(key)}`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  leaderRun: (conn, kind, force) => post(conn, '/api/leader/run', { kind, force }),
  // `quote`: the item he is talking about (Blend 1), kept with his line
  askLeader: (conn, question, sessionId, quote) => post(conn, '/api/leader/chat', quote ? { question, sessionId, quote } : { question, sessionId }),
  leaderReflect: (conn, body) => post(conn, '/api/leader/reflect', body),
  // the seen mark: once, when he opens the Leader with that reply on top
  leaderSeen: (conn, id) => post(conn, '/api/leader/seen', { id }),
  // THE LEADER, BUILT AROUND HIS GROWTH (mockup 124; design/LEADER-124-BUILD.md).
  // One read for the whole screen; every write rides the inbox rails and
  // returns a receiptId, undone with inboxUndo. The read carries the
  // server's own sentence when it fails, so the screen can say the cause.
  leaderGrowth: (conn) => callSaying(conn, '/api/leader/growth'),
  // when 'next' (the look back's Start it): with a focus running it waits and
  // starts when that one ends (the answer says `queued`); with none it starts now
  leaderGrowthFocus: (conn, catalogueId, when = null) => post(conn, '/api/leader/growth/focus', when ? { catalogueId, when } : { catalogueId }),
  // kind landed | half | flat; note: what he said happened, in his words
  leaderGrowthTry: (conn, kind, note) => post(conn, '/api/leader/growth/try', note ? { kind, note } : { kind }),
  leaderGrowthSkip: (conn, note) => post(conn, '/api/leader/growth/skip', note ? { note } : {}),
  leaderGrowthAsk: (conn, question, answer) => post(conn, '/api/leader/growth/ask', { question, answer }),
  // key strength | blind | style; verdict y | n | null; tell: what is wrong with it
  leaderGrowthVerdict: (conn, body) => post(conn, '/api/leader/growth/verdict', body),
  leaderGrowthKnown: (conn, text) => post(conn, '/api/leader/growth/known', { text }),
  leaderGrowthGuideSeen: (conn) => post(conn, '/api/leader/growth/guide-seen', {}),
  // action sorted | wrong
  leaderGrowthWork: (conn, id, action) => post(conn, '/api/leader/growth/work', { id, action }),
  // PRACTICE — a skill he is rehearsing (server/lib/practice.js). Prepare and
  // rehearse both return at once: the model work runs on the server as a job
  // (prepare: poll `practice()` until `preparing` empties; rehearse: poll
  // claudeCodeJob with the jobId), so the default timeout is room enough.
  practice: (conn) => call(conn, '/api/practice'),
  practicePrepare: (conn, body) => post(conn, '/api/practice/prepare', body),
  practiceRehearse: (conn, body) => post(conn, '/api/practice/rehearse', body),
  // A SCENE WITH NO PAGE (the Leader's Rehearse it first, mockup 124): the
  // set-up travels as `adhoc` {who, want, pressure 0|1|2, moves[], focusId};
  // its turns and its end go by sessionId like any other scene
  practiceRehearseAdhoc: (conn, adhoc) => post(conn, '/api/practice/rehearse', { adhoc }),
  practiceStatus: (conn, slug, status) => post(conn, `/api/practice/skills/${encodeURIComponent(slug)}/status`, { status }),
  // THE DAILY REVIEW — the forgetting-curve queue (server/lib/conceptReview.js).
  // The pick lives on the server alone now; this is the only read.
  reviewToday: (conn) => call(conn, '/api/review/today'),
  // the structured summary (mockup 98): { summary } from cache, else { jobId }
  reviewSummary: (conn, id) => post(conn, '/api/review/summary', { id }),
  reviewSummaryJob: (conn, jobId) => call(conn, `/api/review/summary/${encodeURIComponent(jobId)}`),
  reviewAnswer: (conn, pageId, grade) => post(conn, '/api/review/answer', { pageId, grade }),
  // "Not for me" (mockup 116): passed by; nothing is written to the Review Log
  reviewSkip: (conn, pageId) => post(conn, '/api/review/skip', { pageId }),
  // lane 'body': sleep, stress and health science (conceptReview.js bodyLane)
  reviewDraw: (conn, lane = 'mind') => call(conn, `/api/review/draw${lane === 'body' ? '?lane=body' : ''}`),
  reviewItem: (conn, id) => call(conn, `/api/review/item?id=${encodeURIComponent(id)}`),
  // The Line widget's day (server/lib/lineWidget.js): the same line his home screen shows
  widgetLine: (conn) => call(conn, '/api/widget/line'),
  healthInsight: (conn) => call(conn, '/api/health-insight'),
  streaks: (conn) => call(conn, '/api/streaks'),
  healthData: (conn, days) => call(conn, `/api/health-data${days ? '?days=' + days : ''}`),
  // manual:true marks a HUMAN edit — exempt from the past-day steps guard
  // that blocks unfiltered Shortcut re-pushes from clobbering settled days
  saveHealthDay: (conn, date, metrics) => post(conn, '/api/health-data', { date, ...metrics, manual: true }),
  // Nova's own Apple Health reading (src/healthSync.js): exact dates, never manual
  pushHealthKitDay: (conn, date, metrics) => post(conn, '/api/health-data', { date, metrics, source: 'healthkit' }),
  // his answer about a night far shorter than his usual (server/lib/sleepCheck.js):
  // filed on the Inbox rails, undone with inboxUndo(recordId)
  sleepCheck: (conn, date, verdict, minutes) => post(conn, '/api/health-data/sleep-check', { date, verdict, ...(minutes != null ? { minutes } : {}) }),
  sleepCheckDismiss: (conn, date) => post(conn, '/api/health-data/sleep-check/dismiss', { date }),
  startIngest: (conn, text, sourceUrl, book) => post(conn, '/api/ingest', { text, sourceUrl, ...(book ? { book } : {}) }),
  ingestJob: (conn, jobId) => call(conn, `/api/ingest/${encodeURIComponent(jobId)}`),
  approveIngest: (conn, jobId) => post(conn, `/api/ingest/${encodeURIComponent(jobId)}/approve`),
  discardIngest: (conn, jobId) => post(conn, `/api/ingest/${encodeURIComponent(jobId)}/discard`),
  // `recent`: days of settled history to carry (the sync's 14); none = all of it
  inbox: (conn, { recent } = {}) => call(conn, recent ? `/api/inbox?recent=${recent}` : '/api/inbox'),
  dispatchStatus: (conn) => call(conn, '/api/dispatch'),
  todoistStatus: (conn) => call(conn, '/api/todoist'),
  todoistSync: (conn) => post(conn, '/api/todoist/sync', {}),
  money: (conn, month) => call(conn, `/api/money${month ? `?month=${month}` : ''}`),
  moneyAdd: (conn, txn) => post(conn, '/api/money/transaction', txn),
  moneyRemove: (conn, id) => post(conn, `/api/money/transaction/${encodeURIComponent(id)}/remove`, {}),
  moneyCategory: (conn, id, category) => post(conn, `/api/money/transaction/${encodeURIComponent(id)}/category`, { category }),
  moneyBudget: (conn, category, amount) => post(conn, '/api/money/budget', { category, amount }),
  // the line sheet: { category?, note?, rule? } — rule files every line from the merchant that way
  moneyEdit: (conn, id, patch) => post(conn, `/api/money/transaction/${encodeURIComponent(id)}/edit`, patch),
  // the merchant's other lines by category: what the switch would move
  moneyMerchant: (conn, id) => call(conn, `/api/money/transaction/${encodeURIComponent(id)}/merchant`),
  // a money card answered: keep | noted | cancel (a price rise → a To-Do with Undo)
  moneyEventAnswer: (conn, id, answer) => post(conn, `/api/money/event/${encodeURIComponent(id)}/answer`, { answer }),
  moneyImportRun: (conn) => post(conn, '/api/money/import/run', {}),
  moneyReport: (conn) => post(conn, '/api/money/report', {}),
  moneyScanStatement: (conn, images, note) => post(conn, '/api/money/scan-statement', { images, note }),
  moneyScanJob: (conn, jobId) => call(conn, `/api/money/scan/${encodeURIComponent(jobId)}`),
  moneyScanFile: (conn, transactions) => post(conn, '/api/money/scan-file', { transactions }),
  moneyExportUrl: (conn, fy) => `${conn.baseUrl.replace(/\/$/, '')}/api/money/export/${fy}`,
  // the specialists' session ids ride along so the front door can hand a
  // question to the Coach or the Leader IN the conversation (Verbs, phase 2)
  // 45s, not the 20s default: a NEW conversation assembles ~17 sections of
  // live context on the server with a 25s ceiling (askContext.js), so the
  // default aborted the request before the server had given up — a cold first
  // turn in the car failed on the client while the Mac was still working.
  // `device`: whether he is at the Mac Nova runs on — the Mac verbs (server
  // verbs.js parseMac) only claim "open X" / "pause" when he is (src/macTargets.js)
  // `where` rides every ask (src/where.js): { place, why }, bounded here and
  // again on the Mac. Absent, the server treats it as 'unknown'.
  ask: (conn, question, sessionId, agents = {}) => {
    const { where, ...rest } = agents || {};
    return post(conn, '/api/ask', { question, sessionId, device: isMacDevice() ? 'mac' : 'other', ...rest, ...(where ? { where: boundWhere(where) } : {}) }, { timeoutMs: 45_000 });
  },
  // "I'm back" by a tap on the island (server/lib/standby.js) — the same end
  // his words reach: { text, standby: { on: false, landed } }
  endStandby: (conn) => post(conn, '/api/voice/standby/end', {}),
  // the alert layer's receipt (server/lib/alerts.js): 'tapped' | 'dismissed' | 'spoken-only'
  alertActed: (conn, id, how) => post(conn, `/api/alerts/${encodeURIComponent(id)}/acted`, { how }),
  // a fault's "one thing first" line was said: not again today (src/firstLine.js)
  firstLineHeard: (conn, id) => post(conn, '/api/alerts/first-line/heard', { id }),
  // THE CONVERSATION RECORD (server/lib/conversationLog.js): every settled
  // voice-chat line goes up; the Voice screen reads the whole record back
  conversation: (conn, { limit = 150, since = null } = {}) => call(conn, `/api/conversation?limit=${limit}${since ? `&since=${encodeURIComponent(since)}` : ''}`),
  saveConversation: (conn, turns) => post(conn, '/api/conversation', { turns }),
  // one project's thread (Projects T7): the same record, filtered by projectId
  projectThread: (conn, projectId) => call(conn, `/api/conversation?limit=200&projectId=${encodeURIComponent(projectId)}`),
  // photos/videos with a question — stored first, named by id on the ask
  attach: (conn, files) => post(conn, '/api/attachments', { files }, { timeoutMs: 180_000 }),
  // one camera frame → labelled boxes, or the thing being held (lib/see.js)
  see: (conn, body) => post(conn, '/api/see', body, { timeoutMs: 40_000 }),
  // his phone as the camera (lib/cameraRelay.js): frames up, the latest down
  cameraFrame: (conn, image) => post(conn, '/api/camera/frame', { image, from: 'phone' }, { timeoutMs: 4000 }),
  cameraState: (conn) => call(conn, '/api/camera/state'),
  cameraSignal: (conn, body) => post(conn, '/api/camera/signal', body, { timeoutMs: 6000 }),
  cameraSignalRead: (conn, role, since) => call(conn, `/api/camera/signal?role=${role}&since=${since || 0}`),
  cameraFrameBlob: async (conn) => {
    const res = await fetch(baseOf(conn) + `/api/camera/frame?t=${Date.now()}`, { headers: { Authorization: `Bearer ${conn.token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  // fired the moment the mic opens, before a question exists — boots the
  // conversation's process (and a cold session's context) while he talks.
  // Failure is silently fine: it only ever costs him latency, never an answer.
  prewarmAsk: (conn, sessionId) => post(conn, '/api/ask/prewarm', { sessionId }).catch(() => null),
  trainOverview: (conn) => call(conn, '/api/train/overview'),
  // YOUR PROGRAM (mockup 145): the page's one read, and his tick or cross on
  // a finding by its key (the server files the change it computed)
  trainProgram: (conn) => call(conn, '/api/train/program'),
  trainProgramDecide: (conn, keys, yes) => post(conn, '/api/train/program/decide', { keys, yes: !!yes }, { timeoutMs: 45_000 }),
  // PROGRESS PHOTOS (mockup 145 frames 5 and 6), PRIVATE: the list is
  // metadata only; a photo's bytes come by id, with his token, never cached
  // (no artCache, no service worker: /api is not in workbox's runtime cache)
  // and shown from a blob URL the page revokes when it closes
  progressPhotos: (conn) => call(conn, '/api/train/photos'),
  progressPhotoBlob: async (conn, id) => {
    const res = await macFetch(baseOf(conn) + `/api/train/photos/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${conn.token}` }, cache: 'no-store' });
    if (!res.ok) throw new Error(`that photo could not be read (${res.status})`);
    return URL.createObjectURL(await res.blob());
  },
  addProgressPhoto: (conn, dataUrl, view, date) => post(conn, '/api/train/photos', { dataUrl, view, date }, { timeoutMs: 90_000 }),
  // Coach's eye: only on his tap, only these two photos, one Claude answer
  coachLookAtPhotos: (conn, ids) => post(conn, '/api/train/photos/look', { ids }, { timeoutMs: 150_000 }),
  // the body map's chest (mockup 137): his yes or no on reading it as upper
  // and mid, filed on the inbox rails (undo = inboxUndo with record.id)
  trainParts: (conn, { muscle, answer }) => post(conn, '/api/train/parts', { muscle, answer }),
  fuelCross: (conn) => call(conn, '/api/train/fuel-cross'),
  earned: (conn) => call(conn, '/api/fuel/earned'),
  // the plan Chef and Coach share (mockup 147): the read, his yes, his no and its
  // way back, and "look now" after a change he has just made
  // cooking (mockup 148): one pot weighed and split, and several recipes in one cook
  batches: (conn) => call(conn, '/api/batches'),
  batchStart: (conn, recipeId) => call(conn, `/api/batches/start?recipeId=${encodeURIComponent(recipeId)}`),
  batchLineFor: (conn, recipeId, text) => post(conn, '/api/batches/line', { recipeId, text }),
  batchEdit: (conn, id, body) => post(conn, `/api/batches/${encodeURIComponent(id)}`, body),
  batchCreate: (conn, body) => post(conn, '/api/batches', body),
  batchLog: (conn, id, body) => post(conn, `/api/batches/${encodeURIComponent(id)}/log`, body),
  batchTake: (conn, id, body) => post(conn, `/api/batches/${encodeURIComponent(id)}/take`, body),
  batchThaw: (conn, id) => post(conn, `/api/batches/${encodeURIComponent(id)}/thaw`, {}),
  cook: (conn) => call(conn, '/api/cook'),
  cookPlan: (conn, recipeIds) => post(conn, '/api/cook/plan', { recipeIds }),
  cookKit: (conn, kit) => post(conn, '/api/cook/kit', kit),
  cookTimes: (conn, recipeId, times) => post(conn, '/api/cook/times', { recipeId, times }),
  cookStart: (conn, recipeIds, at) => post(conn, '/api/cook/start', { recipeIds, at }),
  cookAct: (conn, id, acts) => post(conn, '/api/cook/act', { id, acts }),
  cookStop: (conn, id) => post(conn, '/api/cook/stop', { id }),
  cookResume: (conn, id) => post(conn, '/api/cook/resume', { id }),
  cookFinish: (conn, id, counts, at) => post(conn, '/api/cook/finish', { id, counts, at }),
  onePlan: (conn) => call(conn, '/api/one-plan'),
  onePlanYes: (conn, sign) => post(conn, '/api/one-plan/yes', { sign }),
  onePlanNo: (conn, sign, undo) => post(conn, '/api/one-plan/no', { sign, undo: !!undo }),
  onePlanLook: (conn) => post(conn, '/api/one-plan/look', {}),
  // mockup 143: the last 30 logged days, slim (the gap model's rail), and a declared break
  foodDays: (conn) => call(conn, '/api/food-log/recent?days=30&slim=1'),
  fuelBreak: (conn) => call(conn, '/api/fuel/break'),
  setFuelBreak: (conn, over) => post(conn, '/api/fuel/break', { over }),
  clearFuelBreak: (conn) => del(conn, '/api/fuel/break'),
  // the Code screen (round 3): every write names the ticked paths; the server
  // checks each one (server/lib/codeChanges.js) before git runs
  codeChanges: (conn, workspace, sessionId) => call(conn, `/api/claude-code/changes?workspace=${encodeURIComponent(workspace || 'repo')}${sessionId ? `&sessionId=${encodeURIComponent(sessionId)}` : ''}`),
  codeFileDiff: (conn, workspace, path) => call(conn, `/api/claude-code/diff?workspace=${encodeURIComponent(workspace || 'repo')}&path=${encodeURIComponent(path)}`),
  // the folders the screen can commit in: Nova OS, the Vault (read-only),
  // and those named in server/data/code-workspaces.json (Science Atlas, Wren)
  codeWorkspaces: (conn) => call(conn, '/api/claude-code/workspaces'),
  codeCommits: (conn, workspace, since) => call(conn, `/api/claude-code/commits?workspace=${encodeURIComponent(workspace || 'repo')}&since=${encodeURIComponent(since || 0)}`),
  codeCommit: (conn, workspace, message, paths) => post(conn, '/api/claude-code/commit', { workspace, message, paths }),
  codeUndoCommit: (conn, workspace, sha) => post(conn, '/api/claude-code/undo', { workspace, sha }),
  codeShelve: (conn, workspace, paths) => post(conn, '/api/claude-code/shelve', { workspace, paths }),
  codeUnshelve: (conn, workspace, sha) => post(conn, '/api/claude-code/unshelve', { workspace, sha }),
  verdict: (conn, kind, of) => call(conn, `/api/verdict/${encodeURIComponent(kind)}${of ? `?of=${encodeURIComponent(of)}` : ''}`),
  sendIntent: (conn, text, lane) => post(conn, '/api/intent', lane ? { text, lane } : { text }),
  // a job verb that waited on the model-choice gate, sent back with his answer
  // (server/routes/voice.js /act; the same registry every door's words reach)
  act: (conn, verb, args) => post(conn, '/api/act', { verb, args, gateAnswered: true, device: isMacDevice() ? 'mac' : 'other' }),
  // a request that is several jobs — proposes a plan, never runs one
  proposePlan: (conn, text, model) => post(conn, '/api/plan', model ? { text, model } : { text }),
  // a chat panel on demand — the exercise sheet on Train uses the same builder the chat does
  panel: (conn, directive) => post(conn, '/api/panel', directive),
  runPlan: (conn, id) => post(conn, `/api/plan/${encodeURIComponent(id)}/run`),
  // 60s: the brief reads health, calendar (CalDAV), the vault and the rails.
  // At the 20s default it aborted mid-compose and the morning brief silently
  // never arrived — observed in the harness, ERR_ABORTED on /api/show.
  glassToday: (conn) => call(conn, '/api/glass/today'),
  // a past lookup's cards by his words for it (lib/wallRecall.js)
  glassRecall: (conn, q) => call(conn, `/api/glass/recall?q=${encodeURIComponent(q)}`),
  show: (conn, variant) => post(conn, '/api/show', { variant }, { timeoutMs: 60_000 }),
  greet: (conn, gap, since = null) => post(conn, '/api/greet', since ? { gap, since } : { gap }),
  askRitual: (conn, kind, sessionId) => post(conn, '/api/ask/ritual', { kind, sessionId }),
  // stuck promises (server/lib/planObserve.js): his answer, and starting one with Nova
  answerStuck: (conn, key, action, text) => post(conn, '/api/plan-today/stuck', { key, action, text }),
  askStart: (conn, item, days, sessionId) => post(conn, '/api/ask/start', { item, days, sessionId }),
  overnight: (conn) => call(conn, '/api/overnight'),
  overnightAdd: (conn, question) => post(conn, '/api/overnight', { question }),
  overnightAddOutline: (conn, ideaId) => post(conn, '/api/overnight', { kind: 'outline', ideaId }),
  overnightRemove: (conn, id) => post(conn, '/api/overnight/remove', { id }),
  overnightRun: (conn) => post(conn, '/api/overnight/run'),
  // model: the model-choice gate's answer ('opus'/'sonnet') — omitted, the
  // lane's own standing default runs, same as always.
  // `chat`: asked in the conversation, so the Mac brings the brief back there
  // when it lands, app open or not (server/lib/followThrough.js, 1 Jan 2027)
  research: (conn, question, model, { chat = false } = {}) => post(conn, '/api/research', { question, model, ...(chat ? { chat: true } : {}) }),
  // a project set up by voice (1 Nov 2026): a new intake from his words, and calling one off
  voiceIntakeStart: (conn, text) => post(conn, '/api/voice/intake', { text }),
  voiceIntakeCancel: (conn, sessionId) => post(conn, '/api/voice/intake/cancel', { sessionId }),
  videoWatch: (conn, text, model) => post(conn, '/api/video', { text, model }),
  // the gate already has url/question split (a voice directive, a played
  // offer) — this skips the text-sniffing /api/video does for the other form
  // Both callers are the conversation, so the read comes back to it (`chat`).
  videoWatchDirect: (conn, url, question, model) => post(conn, '/api/video', { url, question, model, chat: true }),
  followupDone: (conn, label, time) => post(conn, '/api/followups', { label, time }),
  studioSetStatus: (conn, id, status) => post(conn, `/api/studio/idea/${encodeURIComponent(id)}/status`, { status }),
  studioOutline: (conn, id) => post(conn, `/api/studio/idea/${encodeURIComponent(id)}/outline`, {}),
  ttsStatus: (conn) => call(conn, '/api/tts/status'),
  ttsAudio: async (conn, text, voiceId) => {
    const res = await fetch(baseOf(conn) + '/api/tts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${conn.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voiceId }),
      // two sentences are in flight at a time now, so a request that never
      // settles would hold the reply's voice; the server's own backstop is 90s
      signal: reqSignal(60_000),
    });
    if (!res.ok) {
      const detail = await res.json().catch(() => null);
      const err = new Error(detail?.error || `/api/tts failed: ${res.status}`);
      err.status = res.status;
      // a booting engine says when to ask again (503 + Retry-After, routes/voice.js)
      const after = Number(res.headers.get('Retry-After'));
      if (Number.isFinite(after) && after > 0) err.retryAfterMs = after * 1000;
      throw err;
    }
    return res.blob();
  },
  mealPrepRun: (conn, force) => post(conn, '/api/mealprep/run', { force }),
  dailyReview: (conn) => call(conn, '/api/daily-review'),
  dailyReviewConfig: (conn, patch) => post(conn, '/api/daily-review/config', patch),
  dailyReviewRun: (conn, force) => post(conn, '/api/daily-review/run', { force }),
  guardian: (conn) => call(conn, '/api/guardian'),
  guardianRun: (conn) => post(conn, '/api/guardian/run', {}),
  guardianReport: (conn) => post(conn, '/api/guardian/report', {}),
  guardianExport: (conn) => post(conn, '/api/guardian/export', {}),
  guardianBackups: (conn) => call(conn, '/api/guardian/backups'),
  pushKey: (conn) => call(conn, '/api/push/key'),
  pushSubscribe: (conn, subscription) => post(conn, '/api/push/subscribe', { subscription }),
  pushTest: (conn) => post(conn, '/api/push/test', {}),
  // QUIET HOURS (3 Oct 2026): his window, on his Melbourne clock, held on the
  // Mac where the pushes are sent. { enabled, start, end, waiting }
  quietHours: (conn) => call(conn, '/api/prefs/quiet-hours'),
  setQuietHours: (conn, patch) => put(conn, '/api/prefs/quiet-hours', patch),
  pocketPing: (conn, body) => post(conn, '/api/pocket', body),
  pocketDisarm: (conn, key, ended = false) => post(conn, '/api/pocket/disarm', { key, ended }),
  guardianRestore: (conn, backup) => post(conn, '/api/guardian/restore', { backup }),
  todos: (conn) => call(conn, '/api/todos'),
  todoAdd: (conn, text, category) => post(conn, '/api/todos', { text, category }),
  todoToggle: (conn, line) => post(conn, '/api/todos/toggle', { line }),
  todoSetCategory: (conn, line, category) => post(conn, '/api/todos/category', { line, category }),
  dispatchConfig: (conn, slot, patch) => post(conn, '/api/dispatch/config', { slot, ...patch }),
  dispatchRun: (conn, slot, force) => post(conn, '/api/dispatch/run', { slot, force }),
  compost: (conn) => call(conn, '/api/compost'),
  compostRun: (conn) => post(conn, '/api/compost/run'),
  compostAccept: (conn, id) => post(conn, `/api/compost/${encodeURIComponent(id)}/accept`),
  compostDismiss: (conn, id) => post(conn, `/api/compost/${encodeURIComponent(id)}/dismiss`),
  commitments: (conn) => call(conn, '/api/commitments'),
  instruments: (conn) => call(conn, '/api/instruments'),
  commitmentsRun: (conn) => post(conn, '/api/commitments/run'),
  commitmentAccept: (conn, id) => post(conn, `/api/commitments/${encodeURIComponent(id)}/accept`),
  commitmentDismiss: (conn, id) => post(conn, `/api/commitments/${encodeURIComponent(id)}/dismiss`),
  sparStart: (conn, workspace, focus) => post(conn, '/api/claude-code/spar', { workspace, focus }),
  inboxItem: (conn, id) => call(conn, `/api/inbox/item/${encodeURIComponent(id)}`),
  inboxCapture: (conn, text, mode, source, dest) => post(conn, '/api/inbox/capture', { text, mode, source, ...(dest ? { dest } : {}) }),
  inboxApprove: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/approve`),
  inboxSeen: (conn, id, seen = true, via = null) => post(conn, `/api/inbox/${encodeURIComponent(id)}/seen`, { seen, ...(via ? { via } : {}) }),
  planPriorityOutcome: (conn, id, index, outcome) => post(conn, `/api/inbox/${encodeURIComponent(id)}/priority`, { index, outcome }),
  inboxDiscard: (conn, id, reason) => post(conn, `/api/inbox/${encodeURIComponent(id)}/discard`, reason ? { reason } : undefined),
  inboxRetry: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/retry`),
  // the scheduled-lane half of the model-choice gate (Pattern Scout, Distill)
  inboxModelChoice: (conn, id, model) => post(conn, `/api/inbox/${encodeURIComponent(id)}/model-choice`, { model }),
  inboxUndo: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/undo`),
  // mockup 146: a saved recipe capture into a rotation slot (filed, with its Undo), and a link that could not be read kept as a note
  inboxRotation: (conn, id, slot) => post(conn, `/api/inbox/${encodeURIComponent(id)}/rotation`, { slot }),
  inboxKeepLink: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/keep-link`, {}),
  // what an Undo took off, put back exactly (only records whose undo keeps it)
  inboxRedo: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/redo`),
  // WHAT NOVA BELIEVES (server/lib/beliefs.js): the read, a tick, a cross (a receipt on the inbox rails), the Home card's quiet week
  beliefs: (conn) => call(conn, '/api/beliefs'),
  beliefsHome: (conn) => call(conn, '/api/beliefs/home'),
  beliefTick: (conn, id) => post(conn, `/api/beliefs/${encodeURIComponent(id)}/confirm`),
  beliefCross: (conn, id) => post(conn, `/api/beliefs/${encodeURIComponent(id)}/drop`),
  beliefsQuiet: (conn) => post(conn, '/api/beliefs/home/quiet'),
  // a project's video, also into his library: only ever from his tap (Projects phase 2)
  inboxFileToLibrary: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/file-to-library`),
  // the tag on a capture: move it, or re-read it with a detail (mockup 103)
  inboxReroute: (conn, id, route, detail) => post(conn, `/api/inbox/${encodeURIComponent(id)}/reroute`, { route: route || null, detail: detail || '' }),
  // his Notion Wishlist: the tap that answers an add's open question (id = the add's inbox record)
  wishlistAnswer: (conn, id, field, value) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/answer`, { field, value }),
  // the Wishlist page (mockup 107): the list, and his taps on it; each write
  // answers with the Inbox record whose Undo takes it back
  wishlist: (conn) => call(conn, '/api/wishlist'),
  wishlistStatus: (conn, id, status) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/status`, { status }),
  wishlistStar: (conn, id, stars) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/star`, { stars }),
  wishlistEdit: (conn, id, fields) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/edit`, fields),
  wishlistPicture: (conn, id, body) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/picture`, body, { timeoutMs: 45000 }),
  wishlistRemove: (conn, id) => post(conn, `/api/wishlist/${encodeURIComponent(id)}/remove`, {}),
  wishlistAdd: (conn, url, said = '') => post(conn, '/api/wishlist/add', { url, said }, { timeoutMs: 45000 }),
  // the photos are kept on his Mac behind the token, so they come as blobs (the Stash's way)
  wishlistImageBlobUrl: async (conn, file) => {
    const res = await fetch(baseOf(conn) + `/api/wishlist/image/${encodeURIComponent(file)}`, { headers: { Authorization: `Bearer ${conn.token}` } });
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  },
  // THE SKILL SETS (mockup 97): read, and his tick / cross / undo on a suggestion
  skillSets: (conn) => call(conn, '/api/skillsets'),
  skillSuggestion: (conn, id, verb) => post(conn, `/api/skillsets/suggestions/${encodeURIComponent(id)}/${verb}`),
  inboxReopen: (conn, id) => post(conn, `/api/inbox/${encodeURIComponent(id)}/reopen`),
  // LOOK DEEPER (the summary Inbox): the Researcher after this card's own
  // question; the answer's jobId is the research record, polled via inboxItem
  inboxDeeper: (conn, id, model) => post(conn, `/api/inbox/${encodeURIComponent(id)}/deeper`, model ? { model } : undefined),
  // THE PORTAL: his Mac's screen on his phone (mockup 134, design/PORTAL-STUDY.md).
  // status says whether Screen Sharing is on and the Mac locked; open trades
  // the token for a 30-second, single-use ticket the socket carries (a browser
  // cannot put a Bearer header on a WebSocket); a 409 { needsPassword } means
  // the Mac's own password is needed once.
  portalStatus: (conn) => callSaying(conn, '/api/portal/status', { timeoutMs: 8000 }),
  portalOpen: (conn, body) => post(conn, '/api/portal/open', body || {}, { timeoutMs: 12000 }),
  portalClose: (conn) => post(conn, '/api/portal/close', {}),
  portalForget: (conn) => post(conn, '/api/portal/forget', {}),
  portalSteps: (conn, status) => call(conn, status ? `/api/portal/steps?status=${encodeURIComponent(status)}` : '/api/portal/steps'),
  // opens what the step needs on the Mac (Nova's sign-in window, centred) and
  // says where it is, so the portal can open onto it
  portalStepOpen: (conn, id) => post(conn, `/api/portal/steps/${encodeURIComponent(id)}/open`, {}, { timeoutMs: 30000 }),
  portalStepDismiss: (conn, id) => post(conn, `/api/portal/steps/${encodeURIComponent(id)}/dismiss`, {}),
  portalSocketUrl: (conn, ticket, path = '/api/portal/socket') => `${baseOf(conn).replace(/^http/i, 'ws')}${path}?ticket=${encodeURIComponent(ticket)}`,
};
