// THE PRICE READER (server/lib/shopPrices.js): each chain's parser on an
// invented answer shaped like its public search page, the bot-check
// detector, the one-request-at-a-time queue with its delay, the daily cache,
// and the blocked state that stops a chain instead of retrying it. No real
// network: fetch is a stub that answers from server/test/fixtures/shopping.
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.NOVA_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'nova-shopprices-'));

import test from 'node:test';
import assert from 'node:assert/strict';

const P = await import('../lib/shopPrices.js');
P._readEveryChainForTests();
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'shopping');
const fx = (n) => readFile(path.join(FIX, n), 'utf8');

test('Woolworths: products with price, size, unit price and special; unavailable and $0.00 dropped', async () => {
  const out = P.parseWoolworths(await fx('woolworths-search.json'));
  assert.equal(out.length, 4, 'the unavailable onion (no price) and the $0.00 promo are not products');
  const bag = out.find((p) => p.id === '100002');
  assert.equal(bag.chain, 'w');
  assert.equal(bag.price, 2.2);
  assert.equal(bag.size, '1kg');
  assert.equal(bag.unitPrice, '$2.20 / 1KG');
  assert.equal(bag.was, 2.9);
  assert.equal(bag.special, 'Special');
  assert.match(bag.url, /woolworths\.com\.au\/shop\/productdetails\/100002/);
  assert.equal(out.find((p) => p.id === '100001').was, null, 'a was price equal to now is not a special');
});

test('Coles: the page\'s data block read; tiles that are not products skipped', async () => {
  const out = P.parseColes(await fx('coles-search.html'));
  assert.equal(out.length, 4);
  const pack = out.find((p) => p.id === '2000002');
  assert.equal(pack.name, 'Coles Limes Prepacked');
  assert.equal(pack.price, 4);
  assert.equal(pack.was, 5);
  assert.equal(pack.special, 'Save $1.00');
  assert.equal(pack.unitPrice, '$8.00 per 1kg');
  assert.equal(out.find((p) => p.id === '2000004').available, false);
});

test('Aldi: cents read as dollars, the was price as a special', async () => {
  const out = P.parseAldi(await fx('aldi-search.json'));
  assert.equal(out.length, 3);
  assert.equal(out[0].price, 11.99);
  assert.equal(out[0].size, '1kg');
  assert.equal(out[0].name, 'Market Farm Chicken Thigh Fillets 1kg');
  assert.equal(out[1].was, 7.49);
  assert.equal(out[1].special, 'Special');
});

test('a changed page is unreadable, never an empty success', async () => {
  assert.throws(() => P.parseColes('<html></html>'), /data block/);
  assert.throws(() => P.parseWoolworths('<html>not json</html>'), /not its product data/);
  assert.throws(() => P.parseAldi('{"something":1}'), /without a product list/);
});

test('bot checks, rate limits and refusals are recognised', async () => {
  assert.match(P.detectBlock(200, await fx('coles-blocked.html')), /bot check/);
  assert.match(P.detectBlock(403, await fx('woolworths-blocked.html')), /bot check \(403\)/);
  assert.equal(P.detectBlock(429, ''), 'rate limited (429)');
  assert.equal(P.detectBlock(403, 'nope'), 'refused (403)');
  assert.equal(P.detectBlock(200, await fx('coles-search.html')), null);
});

// a stub network: answers by host from the fixtures, counting what it was asked
function stubNet(answers) {
  const calls = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = async (url, init) => {
    inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    calls.push({ url, ua: init?.headers?.['user-agent'], method: init?.method || 'GET' });
    await new Promise((r) => setTimeout(r, 5));
    const host = new URL(url).hostname;
    const a = answers[host] || { status: 404, body: '' };
    inFlight -= 1;
    return { status: a.status, text: async () => a.body };
  };
  return { fetchImpl, calls, max: () => maxInFlight };
}

test('the queue: one request at a time, the delay honoured between every two, an honest user agent, and the reads cached for the day', async () => {
  P._resetForTests();
  const net = stubNet({
    'www.woolworths.com.au': { status: 200, body: await fx('woolworths-search.json') },
    'www.coles.com.au': { status: 200, body: await fx('coles-search.html') },
    'api.aldi.com.au': { status: 200, body: await fx('aldi-search.json') },
  });
  const sleeps = [];
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 8000, sleep: async (ms) => { sleeps.push(ms); } });
  const items = [{ name: 'brown onions' }, { name: 'limes' }, { name: 'Brown Onion', checked: true }];
  const added = await P.readStale(items, { q });
  assert.equal(added, 6, 'two distinct lines × three chains (the second onion is the same product)');
  await q.idle();
  assert.equal(net.calls.length, 6);
  assert.equal(net.max(), 1, 'never two requests in flight');
  assert.equal(sleeps.length, 5, 'a wait before every request but the first');
  assert.ok(sleeps.every((ms) => ms > 7000 && ms <= 8000), `each wait about the delay: ${sleeps}`);
  assert.ok(net.calls.every((c) => /^NovaOS-Personal\/1\.0 \(/.test(c.ua)), 'it says what it is');
  const prices = await P.pricesFor(items);
  assert.equal(prices.chains.w.state, 'ok');
  const onion = prices.reads['brown onion'];
  assert.equal(onion.w.status, 'ok');
  assert.deepEqual(onion.w.products.map((p) => p.id).sort(), ['100001', '100002'], 'only brown onions: red onions and onion powder are not this line');
  assert.equal(prices.reads.lime.c.products.some((p) => /cordial/i.test(p.name)), false, 'lime cordial is not limes');
  // the same day again: nothing to read
  assert.equal(await P.readStale(items, { q }), 0, 'at most one read per product per chain per day');
  await q.idle();
  assert.equal(net.calls.length, 6);
  // the next day: read again
  const tomorrow = new Date(Date.now() + 36 * 3600 * 1000);
  assert.equal(await P.readStale(items, { q, now: tomorrow }), 6);
  await q.idle();
});

test('a blocked chain: recorded with its time, the rest of its queue dropped, no retry storm, tried once the next day', async () => {
  P._resetForTests();
  const net = stubNet({
    'www.woolworths.com.au': { status: 200, body: await fx('woolworths-search.json') },
    'www.coles.com.au': { status: 200, body: await fx('coles-blocked.html') },
    'api.aldi.com.au': { status: 503, body: 'down' },
  });
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 0, sleep: async () => {} });
  const items = ['brown onions', 'limes', 'avocados', 'eggs'].map((name) => ({ name }));
  await P.readStale(items, { q });
  await q.idle();
  const coles = net.calls.filter((c) => c.url.includes('coles'));
  assert.equal(coles.length, 1, 'one bot check stops the chain: three more reads were not sent');
  const aldi = net.calls.filter((c) => c.url.includes('aldi'));
  assert.equal(aldi.length, 1, 'an error stops the chain for the day too: one failed request, not four');
  let prices = await P.pricesFor(items);
  assert.equal(prices.chains.c.state, 'blocked');
  assert.ok(prices.chains.c.since, 'blocked since a real time');
  assert.match(prices.chains.c.detail, /bot check/);
  assert.equal(prices.chains.a.state, 'error');
  assert.equal(prices.reads['brown onion'].c.status, 'blocked');
  assert.equal(prices.reads.lime.c, undefined, 'no read was made, so none is claimed');
  // later the same day: Coles is not touched again
  await P.readStale(items, { q });
  await q.idle();
  assert.equal(net.calls.filter((c) => c.url.includes('coles')).length, 1);
  // the next day: ONE probe, still blocked, and the since time is kept
  const since = prices.chains.c.since;
  await P.readStale(items, { q, now: new Date(Date.now() + 36 * 3600 * 1000) });
  await q.idle();
  assert.equal(net.calls.filter((c) => c.url.includes('coles')).length, 2);
  prices = await P.pricesFor(items);
  assert.equal(prices.chains.c.since, since, 'blocked since the first block, not the latest');
});

test('his Try again sends one request; when the chain answers, the rest follow', async () => {
  P._resetForTests();
  const answers = { 'www.coles.com.au': { status: 200, body: await fx('coles-blocked.html') } };
  const net = stubNet(answers);
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 0, sleep: async () => {} });
  const items = ['limes', 'eggs', 'avocados'].map((name) => ({ name }));
  await P.readStale(items, { q, chains: ['c'] });
  await q.idle();
  assert.equal(net.calls.length, 1);
  answers['www.coles.com.au'] = { status: 200, body: await fx('coles-search.html') };
  await P.retryChain('c', items, { q });
  await q.idle();
  await new Promise((r) => setTimeout(r, 30));
  await q.idle();
  assert.equal(net.calls.length, 4, 'one probe, then the two lines still to read');
  assert.equal((await P.pricesFor(items)).chains.c.state, 'ok');
});

test('an unreadable page says so for that chain', async () => {
  P._resetForTests();
  const net = stubNet({ 'www.coles.com.au': { status: 200, body: await fx('coles-changed.html') } });
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 0, sleep: async () => {} });
  await P.readStale([{ name: 'limes' }], { q, chains: ['c'] });
  await q.idle();
  const prices = await P.pricesFor([{ name: 'limes' }]);
  assert.equal(prices.chains.c.state, 'unreadable');
  assert.equal(prices.reads.lime.c.status, 'unreadable');
  assert.deepEqual(prices.reads.lime.c.products, []);
});

test('a real page that carries its data is an answer, whatever its scripts mention (the live check of 10 Oct)', async () => {
  P._resetForTests();
  const page = (await fx('coles-search.html')).replace('</body>', '<script>window.cfg={recaptcha:"captcha",waf:"Incapsula"}</script></body>');
  const net = stubNet({ 'www.coles.com.au': { status: 200, body: page } });
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 0, sleep: async () => {} });
  await P.readStale([{ name: 'limes' }], { q, chains: ['c'] });
  await q.idle();
  const prices = await P.pricesFor([{ name: 'limes' }]);
  assert.equal(prices.chains.c.state, 'ok');
  assert.equal(prices.reads.lime.c.status, 'ok');
});

test('a chain that hangs is stopped after one request (the live check: Woolworths held three for 20 s each)', async () => {
  P._resetForTests();
  const calls = [];
  const fetchImpl = async (url) => { calls.push(url); const e = new Error('aborted'); e.name = 'AbortError'; throw e; };
  const q = P.createQueue({ fetchImpl, delayMs: 0, sleep: async () => {} });
  await P.readStale([{ name: 'limes' }, { name: 'eggs' }, { name: 'onions' }], { q, chains: ['w'] });
  await q.idle();
  assert.equal(calls.length, 1);
  const prices = await P.pricesFor([{ name: 'limes' }]);
  assert.equal(prices.chains.w.state, 'error');
  assert.match(prices.chains.w.detail, /no answer in 20s/);
});

test('Aldi: no online shop is not "unavailable"; a per-kilo product is flagged', () => {
  const out = P.parseAldi(JSON.stringify({ data: [
    { sku: '1', name: 'Brown Onions per kg', brandName: null, sellingSize: '', notForSale: true, price: { amount: 349 } },
    { sku: '2', name: 'Lime Each', sellingSize: '1 each', notForSale: true, price: { amount: 169 } },
  ] }));
  assert.equal(out.length, 2);
  assert.ok(out.every((p) => p.available));
  assert.equal(out[0].perKg, true);
  assert.equal(out[1].perKg, false);
});

test('a pin: kept per line, returned with the reads, and Undo restores what it replaced', async () => {
  P._resetForTests();
  const a = await P.setPin('Beef mince', { chain: 'w', id: '9', name: 'Lean Beef Mince 5% Fat 1kg' });
  assert.equal(a.prev, null);
  assert.equal((await P.pricesFor([{ name: 'beef mince' }])).pins['beef mince'].name, 'Lean Beef Mince 5% Fat 1kg');
  const b = await P.setPin('beef mince', null);
  assert.equal(b.prev.id, '9');
  assert.equal((await P.pricesFor([{ name: 'beef mince' }])).pins['beef mince'], undefined);
  await P.setPin('beef mince', b.prev);
  assert.equal((await P.pricesFor([{ name: 'beef mince' }])).pins['beef mince'].id, '9');
});

test('Woolworths is asked with a GET carrying the term (a sessionless POST hung for nine days)', () => {
  const { url, init } = P.CHAIN_DEFS.w.request('weet bix');
  assert.equal(init.method ?? 'GET', 'GET');
  assert.equal(init.body, undefined);
  assert.match(url, /^https:\/\/www\.woolworths\.com\.au\/apis\/ui\/Search\/products\?searchTerm=weet%20bix&/);
});

test('a label\'s serving names its piece: "33 g (2 biscuits)" is 16.5 g; "1 serving (31 g)" names nothing', () => {
  assert.equal(P.pieceFromServing('33 g (2 biscuits)'), 16.5);
  assert.equal(P.pieceFromServing('2 biscuits (31 g)'), 15.5);
  assert.equal(P.pieceFromServing('1 bar (29g)'), 29);
  assert.equal(P.pieceFromServing('1 sachet (14 g)'), 14);
  assert.equal(P.pieceFromServing('1 serving (31 g)'), null);
  assert.equal(P.pieceFromServing('2 tbsp (40 g)'), null);
  assert.equal(P.pieceFromServing('250 ml'), null);
  assert.equal(P.pieceFromServing(null), null);
});

test('a Woolworths read asks each product\'s label once, by barcode, and the piece rides on the product', async () => {
  P._resetForTests();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('openfoodfacts')) return new Response(JSON.stringify({ product: { serving_size: '33 g (2 biscuits)' } }), { status: 200 });
    return new Response(JSON.stringify({ Products: [{ Products: [{ Stockcode: 1, Barcode: '9300652010794', DisplayName: 'Weet-Bix Breakfast Cereal 1.2kg', Price: 7, PackageSize: '1.2kg', IsAvailable: true }] }] }), { status: 200 });
  };
  const q = P.createQueue({ fetchImpl, delayMs: 0, sleep: async () => {} });
  q.add('w', 'weet bix');
  await q.idle();
  const s = await P.loadStore();
  assert.equal(s.reads['w|weet bix'].products[0].pieceG, 16.5);
  q.add('w', 'weet bix 2');
  const before = calls.filter((u) => u.includes('openfoodfacts')).length;
  // the same barcode again is never asked twice
  s.reads['w|weet bix'] = undefined;
  q.add('w', 'weet bix');
  await q.idle();
  assert.equal(calls.filter((u) => u.includes('openfoodfacts')).length, before);
});

test('Coles is his to check: never queued, Try again refused, the screen told "self" (his call, 19 Oct)', async () => {
  P._resetForTests();
  P._readEveryChainForTests(false);
  try {
    const calls = [];
    const fetchImpl = async (url) => { calls.push(url); return new Response('{"Products":[],"data":[]}', { status: 200 }); };
    const q = P.createQueue({ fetchImpl, delayMs: 0, sleep: async () => {} });
    await P.readStale([{ name: 'limes' }], { q });
    await q.idle();
    assert.ok(calls.length > 0 && calls.every((u) => !u.includes('coles.com.au')), 'not one request to Coles');
    await assert.rejects(() => P.retryChain('c', [{ name: 'limes' }], { q }), /check it yourself/);
    assert.equal((await P.pricesFor([{ name: 'limes' }])).chains.c.state, 'self');
  } finally { P._readEveryChainForTests(); }
});

test('a recipe line asks the shop for the thing bought; the read stays under the line\'s key and keeps what was asked (8 Dec)', async () => {
  P._resetForTests();
  const net = stubNet({ 'www.woolworths.com.au': { status: 200, body: await fx('woolworths-search.json') } });
  const q = P.createQueue({ fetchImpl: net.fetchImpl, delayMs: 0, sleep: async () => {} });
  const items = [{ name: 'caramelised brown onion (about 5 onions worth)' }];
  await P.readStale(items, { q, chains: ['w'] });
  await q.idle();
  assert.equal(net.calls.length, 1);
  assert.match(net.calls[0].url, /searchTerm=brown%20onion&/, 'asked for "brown onion", not the recipe\'s words');
  const prices = await P.pricesFor(items);
  const r = prices.reads['caramelised brown onion about 5 onion worth']?.w;
  assert.equal(r?.status, 'ok', 'filed under the line\'s unchanged key');
  assert.deepEqual(r.products.map((x) => x.id).sort(), ['100001', '100002'], 'brown onions only: not the powder, not red onions');
  const store = JSON.parse(await readFile(path.join(process.env.NOVA_DATA_DIR, 'shopping-prices.json'), 'utf8'));
  assert.equal(store.reads['w|caramelised brown onion about 5 onion worth'].q, 'brown onion', 'the read keeps what was asked');
});
