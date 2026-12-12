// The shelf's jackets and posters are kept between launches: WebKit
// refetched all 311 (~46 MB) on every cold start, measured 13 Dec 2026.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedArtBlobUrl, MISS_TTL_MS } from '../../src/artCache.js';

// Cache Storage as the browser has it: a miss is undefined, and every match
// hands back its own copy of the stored response
function fakeCaches() {
  const map = new Map();
  const store = { match: async (k) => map.get(k)?.clone(), put: async (k, r) => { map.set(k, r); } };
  return { open: async () => store, map };
}
const jpeg = () => new Response(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), { status: 200 });
const counted = (respond) => { const f = async () => { f.calls++; return respond(); }; f.calls = 0; return f; };
const settle = () => new Promise((r) => setTimeout(r, 0));

test('a poster is fetched once and served from the phone on the next launch', async () => {
  const cacheStorage = fakeCaches();
  const fetchArt = counted(jpeg);
  const first = await cachedArtBlobUrl(fetchArt, '/api/library/poster?url=a', { cacheStorage });
  await settle();
  const second = await cachedArtBlobUrl(fetchArt, '/api/library/poster?url=a', { cacheStorage });
  assert.match(first, /^blob:/);
  assert.match(second, /^blob:/);
  assert.equal(fetchArt.calls, 1);
});

test('no art is remembered for a day, then asked again', async () => {
  const cacheStorage = fakeCaches();
  let t = 1_000_000;
  const now = () => t;
  const fetchArt = counted(() => new Response(null, { status: 404 }));
  assert.equal(await cachedArtBlobUrl(fetchArt, '/api/library/cover?title=x', { cacheStorage, now }), null);
  await settle();
  assert.equal(await cachedArtBlobUrl(fetchArt, '/api/library/cover?title=x', { cacheStorage, now }), null);
  assert.equal(fetchArt.calls, 1, 'the second launch did not ask');
  t += MISS_TTL_MS + 1;
  assert.equal(await cachedArtBlobUrl(fetchArt, '/api/library/cover?title=x', { cacheStorage, now }), null);
  assert.equal(fetchArt.calls, 2, 'a day later it asks again');
});

test('a server fault is not remembered, and no Cache Storage means plain fetches', async () => {
  const cacheStorage = fakeCaches();
  const failing = counted(() => new Response('boom', { status: 500 }));
  assert.equal(await cachedArtBlobUrl(failing, '/api/library/poster?url=b', { cacheStorage }), null);
  await settle();
  assert.equal(cacheStorage.map.size, 0);
  await cachedArtBlobUrl(failing, '/api/library/poster?url=b', { cacheStorage });
  assert.equal(failing.calls, 2);

  const plain = counted(jpeg);
  assert.match(await cachedArtBlobUrl(plain, '/api/library/poster?url=c', { cacheStorage: null }), /^blob:/);
  assert.match(await cachedArtBlobUrl(plain, '/api/library/poster?url=c', { cacheStorage: null }), /^blob:/);
  assert.equal(plain.calls, 2);
});
