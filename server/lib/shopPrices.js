import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { productMatches, lineKey, shopTerm } from '../../src/shopPrice.js';
import { foodRows } from '../../src/shopFood.js';

// THE PRICE READER (10 Oct 2026). His call, in his words: "Option A / nova
// confirms from their websites". Nova reads Woolworths, Coles and Aldi from
// the same public search pages anyone's browser loads, for the lines on his
// list only. It is his informed call against both chains' terms
// (design/audits/redesign-2026-09/14-shopping-stash-r2-research.md), so the
// reader is built to be the most polite visitor those sites will see:
//
//   - only his list's products: one search per line name per chain
//   - at most one read per product per chain per day, cached in server/data
//   - ONE request at a time across every chain, with a delay between them
//   - an honest user agent that says what it is, and nothing else dressed up
//   - one attempt per read; a failure is recorded, never retried in a loop
//   - a bot check, CAPTCHA, rate limit or block is NEVER evaded: no browser
//     fingerprinting, no rotating addresses, no solving challenges. The chain
//     is marked "blocked since …", the rest of its queue is dropped for the
//     day, and the screen says so. It is tried again once the next day, or
//     when he presses Try again (one request).
//
// Every product carries its chain, its own words for its size, its price,
// its unit price and any special the page showed, and every read carries
// when it happened. A line with no fresh read shows no price; nothing here
// ever guesses one.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataRoot = () => process.env.NOVA_DATA_DIR || path.join(__dirname, '..', 'data');
const STORE = () => path.join(dataRoot(), 'shopping-prices.json');

// says what it is; carries nothing about who he is
export const USER_AGENT = 'NovaOS-Personal/1.0 (a personal shopping-list price check; at most one read per product per day)';
export const DELAY_MS = 8000;
export const TIMEOUT_MS = 20000;
const KEEP_PRODUCTS = 6;

/* --------------------------------------------------------- the chains -- */

export const CHAIN_DEFS = {
  w: {
    name: 'Woolworths',
    // the JSON the public search page itself loads, asked as a GET: the
    // same endpoint silently drops a POST that carries no browser session
    // (every read from 10 to 19 Oct hung for 20 s), and answers a GET in
    // under a second. Nothing is solved or faked to get there.
    request: (term) => ({
      url: `https://www.woolworths.com.au/apis/ui/Search/products?searchTerm=${encodeURIComponent(term)}&pageNumber=1&pageSize=24&sortType=TraderRelevance`,
      init: { headers: { accept: 'application/json' } },
    }),
    parse: (body) => parseWoolworths(body),
  },
  c: {
    name: 'Coles',
    // the public search page; its products ride in the page's own data block
    request: (term) => ({ url: `https://www.coles.com.au/search/products?q=${encodeURIComponent(term)}`, init: { headers: { accept: 'text/html' } } }),
    parse: (body) => parseColes(body),
  },
  a: {
    name: 'Aldi',
    // the product search the public results page loads
    request: (term) => ({ url: `https://api.aldi.com.au/v3/product-search?currency=AUD&serviceType=walk-in&q=${encodeURIComponent(term)}&limit=24&offset=0&sort=relevance`, init: { headers: { accept: 'application/json' } } }),
    parse: (body) => parseAldi(body),
  },
};

// The chains Nova reads. Coles walls every read from this Mac (19 Oct: even
// a real Chrome window, and even with its own cookies kept), and he chose to
// leave it rather than pay a scraper to get past the wall: "Leave coles".
// Coles stays in CHAIN_DEFS (its parser, its tests) but is never queued; the
// screen links each line to Coles' own search for him to check himself.
let SELF_CHECK = new Set(['c']);
const readChains = () => Object.keys(CHAIN_DEFS).filter((c) => !SELF_CHECK.has(c));
// the queue's own tests use Coles as their worked chain
export function _readEveryChainForTests(on = true) { SELF_CHECK = on ? new Set() : new Set(['c']); }

/* -------------------------------------------------------- the parsers -- */

const num = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
};
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
class Unreadable extends Error {}

export function parseWoolworths(body) {
  let json = body;
  if (typeof body === 'string') {
    try { json = JSON.parse(body); } catch { throw new Unreadable('Woolworths answered with something that is not its product data'); }
  }
  const groups = json?.Products;
  if (!Array.isArray(groups)) throw new Unreadable('Woolworths answered without a product list');
  const out = [];
  for (const g of groups) {
    for (const p of (Array.isArray(g?.Products) ? g.Products : [g])) {
      if (!p) continue;
      const price = num(p.Price ?? p.InstorePrice);
      if (price == null || !(price > 0)) continue; // not sold online right now, or a $0.00 that is not a price
      const unit = clean(p.Unit);
      let size = clean(p.PackageSize);
      const perKg = /^kg$/i.test(unit) && (!size || /per\s*kg/i.test(size));
      const was = num(p.WasPrice);
      out.push({
        chain: 'w',
        id: String(p.Stockcode ?? ''),
        barcode: p.Barcode ? String(p.Barcode) : null,
        name: clean(p.DisplayName || p.Name),
        size,
        price,
        unitPrice: clean(p.CupString) || null,
        was: was && was > price ? was : null,
        special: p.IsHalfPrice ? 'Half price' : (p.IsOnSpecial || p.InstoreIsOnSpecial) ? 'Special' : null,
        perKg,
        url: p.Stockcode ? `https://www.woolworths.com.au/shop/productdetails/${p.Stockcode}${p.UrlFriendlyName ? `/${p.UrlFriendlyName}` : ''}` : null,
        available: p.IsAvailable !== false,
      });
    }
  }
  return out;
}

export function parseColes(body) {
  const html = String(body || '');
  const m = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Unreadable('Coles answered without its product data block');
  let data;
  try { data = JSON.parse(m[1]); } catch { throw new Unreadable('Coles\' product data block did not read'); }
  const results = data?.props?.pageProps?.searchResults?.results;
  if (!Array.isArray(results)) throw new Unreadable('Coles answered without a results list');
  const out = [];
  for (const p of results) {
    if (!p || (p._type && p._type !== 'PRODUCT')) continue;
    const pr = p.pricing || {};
    const price = num(pr.now);
    if (price == null || !(price > 0)) continue;
    const was = num(pr.was);
    const multi = pr.multiBuyPromotion ? clean(pr.multiBuyPromotion.description || pr.multiBuyPromotion.type) : '';
    const special = pr.promotionType === 'SPECIAL' || pr.onlineSpecial || pr.specialType ? (clean(pr.priceDescription) || 'Special') : multi || null;
    out.push({
      chain: 'c',
      id: String(p.id ?? ''),
      name: clean([p.brand, p.name].filter(Boolean).join(' ')),
      size: clean(p.size),
      price,
      unitPrice: clean(pr.comparable) || null,
      was: was && was > price ? was : null,
      special,
      perKg: /\bper\s?kg\b/i.test(`${p.name} ${p.size}`),
      url: p.id ? `https://www.coles.com.au/product/${String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${p.id}` : null,
      available: p.availability !== false,
    });
  }
  return out;
}

export function parseAldi(body) {
  let json = body;
  if (typeof body === 'string') {
    try { json = JSON.parse(body); } catch { throw new Unreadable('Aldi answered with something that is not its product data'); }
  }
  const list = json?.data;
  if (!Array.isArray(list)) throw new Unreadable('Aldi answered without a product list');
  const out = [];
  for (const p of list) {
    const pr = p?.price || {};
    // Aldi gives cents as a whole number; its display string is the check
    const cents = num(pr.amount);
    const price = cents != null ? cents / 100 : num(pr.amountRelevantDisplay);
    if (price == null || !(price > 0)) continue;
    const was = num(pr.wasPriceDisplay);
    out.push({
      chain: 'a',
      id: String(p.sku ?? ''),
      name: clean([p.brandName, p.name].filter(Boolean).join(' ')),
      size: clean(p.sellingSize),
      price,
      unitPrice: clean(pr.comparisonDisplay) || null,
      was: was && was > price ? was : null,
      special: was && was > price ? 'Special' : null,
      url: p.urlSlugText && p.sku ? `https://www.aldi.com.au/product/${p.urlSlugText}-${p.sku}` : null,
      // Aldi has no online shop: every product is "not for sale" online, and
      // in the store all the same (the live check of 10 Oct)
      available: true,
      perKg: /\bper\s?kg\b/i.test(`${p.name} ${p.sellingSize}`),
    });
  }
  return out;
}

// A bot check, a CAPTCHA, a rate limit or a block. Recognised, never answered.
const BLOCK_MARKS = [
  /_incapsula_resource|incapsula incident/i, /pardon our interruption/i, /access denied[\s\S]{0,200}reference #/i,
  /captcha/i, /cf-chl|challenge-platform|just a moment\.\.\./i, /px-captcha|perimeterx/i, /request unsuccessful/i,
  /bm-verify|akamai.*bot/i, /are you a robot|unusual traffic|automated (access|requests)/i,
];
export function detectBlock(status, body) {
  if (status === 429) return 'rate limited (429)';
  const text = typeof body === 'string' ? body.slice(0, 20000) : '';
  const marked = BLOCK_MARKS.find((re) => re.test(text));
  if (status === 403 || status === 401) return marked ? `a bot check (${status})` : `refused (${status})`;
  if (marked) return 'a bot check';
  return null;
}

/* ----------------------------------------------------- the piece label -- */

// What one piece of a boxed food weighs, from its own label's serving size:
// "33 g (2 biscuits)" → 16.5. Stores state a box's weight, never how many
// pieces are in it; the label's serve does (his 19 Oct ask: every food that
// is not one item). A serve stated only as "1 serving" or in spoons, cups or
// scoops is not a piece, and gives nothing.
const NOT_A_PIECE = /^(servings?|serves?|portions?|cups?|tbsps?|tsps?|tablespoons?|teaspoons?|scoops?|g|grams?|ml|handfuls?|x)$/;
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, '½': 0.5 };
export function pieceFromServing(text) {
  const s = String(text || '').toLowerCase().replace(/,/g, '.');
  const g = s.match(/(\d+(?:\.\d+)?)\s*g\b/);
  if (!g) return null;
  const m = s.replace(g[0], ' ').match(/(\d+(?:\.\d+)?|one|two|three|four|five|six|half|½)\s+([a-z][a-z-]*)/);
  if (!m || NOT_A_PIECE.test(m[2])) return null;
  const n = WORDNUM[m[1]] ?? Number(m[1]);
  const grams = Number(g[1]);
  if (!(n > 0) || !(grams > 0)) return null;
  return Math.round((grams / n) * 10) / 10;
}

export const OFF_URL = (code) => `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=serving_size`;
const LABELS_PER_READ = 3;

// Each barcode is asked once, ever; the answer (or that there was none) is
// kept in the store. A failure is not kept, so it is asked again next read.
async function addPieces(products, s, fetchImpl) {
  s.servings ||= {};
  let asked = 0;
  for (const p of products) {
    if (!p.barcode) continue;
    if (!(p.barcode in s.servings) && asked < LABELS_PER_READ) {
      asked += 1;
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 10000);
        const res = await fetchImpl(OFF_URL(p.barcode), { headers: { 'user-agent': USER_AGENT, accept: 'application/json' }, signal: ctl.signal }).finally(() => clearTimeout(timer));
        if (res.ok) {
          const says = (await res.json())?.product?.serving_size || null;
          s.servings[p.barcode] = { says, g: pieceFromServing(says) };
        }
      } catch { /* not kept: asked again next read */ }
    }
    const lab = s.servings[p.barcode];
    if (lab?.g) { p.pieceG = lab.g; p.pieceSays = lab.says; }
  }
}

/* ----------------------------------------------------------- the store -- */

const melDay = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
export const dayOf = (iso) => melDay(new Date(iso));

const emptyStore = () => ({ version: 1, reads: {}, chains: {}, pins: {} });
let cache = null;
export async function loadStore() {
  if (cache) return cache;
  try { cache = { ...emptyStore(), ...JSON.parse(await readFile(STORE(), 'utf8')) }; } catch { cache = emptyStore(); }
  return cache;
}
async function saveStore(s) {
  await mkdir(dataRoot(), { recursive: true });
  const tmp = `${STORE()}.tmp`;
  await writeFile(tmp, JSON.stringify(s, null, 1));
  await rename(tmp, STORE());
}
export function _resetForTests() { cache = null; queue = null; try { rmSync(STORE()); } catch { /* none yet */ } }

/* ------------------------------------------------------------ the queue -- */

// ONE queue for every chain: one request in flight, ever, with a delay
// between any two. A job is (chain, term); a term already read today for
// that chain is never queued twice.
export function createQueue({ fetchImpl = globalThis.fetch, delayMs = DELAY_MS, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => new Date(), onRead } = {}) {
  const jobs = [];
  const queued = new Set();
  let running = null;
  let lastAt = 0;
  const stats = { requests: 0, inFlight: 0, maxInFlight: 0 };

  async function runOne(job) {
    const s = await loadStore();
    const def = CHAIN_DEFS[job.chain];
    const wait = lastAt ? Math.max(0, delayMs - (Date.now() - lastAt)) : 0;
    if (wait && stats.requests > 0) await sleep(wait);
    // the shop is asked for the thing bought, not the recipe's wording
    // ("honey 15 g about 1 tbsp drizzled" asked for "honey", 8 Dec); the read
    // stays filed under the line's key and keeps what was asked
    const asked = shopTerm(job.term);
    const { url, init } = def.request(asked);
    const at = now().toISOString();
    let status = 0;
    let body = '';
    let rec;
    stats.inFlight += 1;
    stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
    stats.requests += 1;
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : null;
      try {
        const res = await fetchImpl(url, { ...init, headers: { 'user-agent': USER_AGENT, 'accept-language': 'en-AU', ...(init?.headers || {}) }, redirect: 'follow', signal: ctl?.signal });
        status = res.status;
        body = await res.text();
      } finally { if (timer) clearTimeout(timer); }
      // A page that carries its product data is an answer, whatever its
      // scripts mention (Coles' real page names CAPTCHA and Incapsula in its
      // own code: the live check of 10 Oct read it as a block). Only a page
      // WITHOUT the data is checked for a bot wall.
      const refused = status === 401 || status === 403 || status === 429;
      let all = null;
      let parseErr = null;
      if (!refused && status >= 200 && status < 300) {
        try { all = def.parse(body); } catch (e) { parseErr = e; }
      }
      if (all) {
        const products = all.filter((p) => p.available !== false && productMatches(job.term, p.name)).slice(0, KEEP_PRODUCTS);
        rec = { status: products.length ? 'ok' : 'none', products, seen: all.length };
        if (products.some((p) => p.barcode)) await addPieces(products, s, fetchImpl);
      } else {
        const blocked = detectBlock(status, body);
        if (blocked) rec = { status: 'blocked', detail: blocked };
        else if (status < 200 || status >= 300) rec = { status: 'error', detail: `answered ${status}` };
        else rec = { status: 'unreadable', detail: parseErr?.message || 'no product data' };
      }
    } catch (e) {
      rec = { status: 'error', detail: e.name === 'AbortError' ? `no answer in ${TIMEOUT_MS / 1000}s` : String(e.message || e).slice(0, 160) };
    } finally {
      stats.inFlight -= 1;
      lastAt = Date.now();
    }
    const key = `${job.chain}|${job.term}`;
    s.reads[key] = { chain: job.chain, term: job.term, q: asked, at, day: melDay(new Date(at)), ...rec };
    const ch = s.chains[job.chain] || {};
    if (rec.status === 'blocked' || rec.status === 'error' || rec.status === 'unreadable') {
      s.chains[job.chain] = { ...ch, state: rec.status, since: ch.state === rec.status && ch.since ? ch.since : at, lastAt: at, detail: rec.detail, triedDay: melDay(new Date(at)) };
      // ONE failure stops the chain for the day: a site that hangs, refuses
      // or changed its page will do the same for the next line (the live
      // check of 10 Oct: Woolworths held three requests for 20 s each). The
      // rest wait for tomorrow or his Try again.
      for (let i = jobs.length - 1; i >= 0; i -= 1) if (jobs[i].chain === job.chain) { queued.delete(`${jobs[i].chain}|${jobs[i].term}`); jobs.splice(i, 1); }
    } else {
      s.chains[job.chain] = { state: 'ok', lastAt: at, triedDay: melDay(new Date(at)) };
    }
    await saveStore(s);
    onRead?.(key, s.reads[key]);
  }

  async function drain() {
    while (jobs.length) {
      const job = jobs.shift();
      queued.delete(`${job.chain}|${job.term}`);
      try { await runOne(job); } catch (e) { console.error('price read failed:', e.message); }
    }
    running = null;
  }

  return {
    stats,
    pending: () => jobs.map((j) => `${j.chain}|${j.term}`),
    add(chain, term) {
      const k = `${chain}|${term}`;
      if (queued.has(k) || !CHAIN_DEFS[chain] || !term) return false;
      queued.add(k);
      jobs.push({ chain, term });
      if (!running) running = drain();
      return true;
    },
    idle: () => running || Promise.resolve(),
  };
}

let queue = null;
function sharedQueue() { if (!queue) queue = createQueue(); return queue; }

/* ------------------------------------------------------------- the API -- */

// the terms his list asks for: one per row of the list (src/shopFood.js),
// rows still to get first. A row of one name asks for that name, as before;
// a food joined from several recipes ("Dovers beef mince" + "extra lean beef
// mince", mockup 142) asks for the food once, so its price is for the whole.
export function termsFor(items) {
  const rows = foodRows(items).filter((r) => r.term && !/^(pending|id):/.test(r.term));
  const seen = new Set();
  const out = [];
  for (const r of [...rows.filter((x) => !x.got), ...rows.filter((x) => x.got)]) {
    if (seen.has(r.term)) continue;
    seen.add(r.term);
    out.push(r.term);
  }
  return out;
}

// Queue every read that is not already today's. A blocked chain is tried
// once a day (its first job), never more, until it answers.
export async function readStale(items, { q = sharedQueue(), now = new Date(), chains = readChains() } = {}) {
  const s = await loadStore();
  const today = melDay(now);
  let added = 0;
  for (const chain of chains) {
    const ch = s.chains[chain];
    const failed = ch && ['blocked', 'error', 'unreadable'].includes(ch.state);
    if (failed && ch.triedDay === today) continue;
    for (const term of termsFor(items)) {
      const r = s.reads[`${chain}|${term}`];
      if (r && r.day === today && (r.status === 'ok' || r.status === 'none')) continue;
      if (q.add(chain, term)) added += 1;
      // a chain that failed gets ONE probe; the rest follow if it answers
      if (failed) break;
    }
  }
  return added;
}

// His Try again: one request for that chain, today, whatever its state.
export async function retryChain(chain, items, { q = sharedQueue() } = {}) {
  if (!CHAIN_DEFS[chain]) throw new Error('unknown chain');
  if (SELF_CHECK.has(chain)) throw new Error(`${CHAIN_DEFS[chain].name} is not read: you check it yourself from each line`);
  const term = termsFor(items)[0];
  if (!term) return false;
  const s = await loadStore();
  if (s.chains[chain]) s.chains[chain] = { ...s.chains[chain], triedDay: null };
  const ok = q.add(chain, term);
  // when it answers, the rest of the list follows through readStale
  q.idle().then(async () => {
    const st = await loadStore();
    if (st.chains[chain]?.state === 'ok') await readStale(items, { q, chains: [chain] });
  }).catch(() => {});
  return ok;
}

// What the screen reads: each chain's state, and every read for the list.
export async function pricesFor(items) {
  const s = await loadStore();
  const reads = {};
  for (const term of termsFor(items)) {
    for (const chain of readChains()) {
      const r = s.reads[`${chain}|${term}`];
      if (!r) continue;
      (reads[term] ||= {})[chain] = { at: r.at, day: r.day, status: r.status, detail: r.detail || null, products: r.products || [] };
    }
  }
  const chains = {};
  for (const chain of Object.keys(CHAIN_DEFS)) {
    const c = s.chains[chain];
    if (SELF_CHECK.has(chain)) { chains[chain] = { state: 'self' }; continue; }
    chains[chain] = c ? { state: c.state, since: c.since || null, lastAt: c.lastAt || null, detail: c.detail || null } : { state: 'never' };
  }
  const q = queue;
  const pins = {};
  for (const term of termsFor(items)) if (s.pins?.[term]) pins[term] = s.pins[term];
  return { chains, reads, pins, pending: q ? q.pending().length : 0, today: melDay(new Date()) };
}

// "Pin the one I buy": from then on only that product prices the line. His
// choice of product, kept with the reads it steers; returns what it replaced
// so the pill's Undo puts exactly that back.
export async function setPin(term, product) {
  const key = lineKey(term);
  if (!key) throw new Error('which line?');
  const s = await loadStore();
  s.pins ||= {};
  const prev = s.pins[key] || null;
  if (product && CHAIN_DEFS[product.chain] && product.name) {
    s.pins[key] = { chain: product.chain, id: String(product.id || ''), name: String(product.name).slice(0, 160), at: new Date().toISOString() };
  } else delete s.pins[key];
  await saveStore(s);
  return { pin: s.pins[key] || null, prev };
}

export { lineKey };
