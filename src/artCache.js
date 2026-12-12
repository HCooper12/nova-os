// The Library shelf's art: book jackets and video posters, ~310 images at
// ~150 KB each. WebKit kept none of them from one launch to the next, a
// week's max-age or not (measured 13 Dec 2026: a reload fetched all 311
// again), so every cold start pulled ~46 MB over Tailscale while Home was
// still loading. They are kept here, in Cache Storage, by what they are.
// A known miss (no art exists, so the generated cover stands) is kept as a
// marker for a day so the shelf stops asking on every launch; any other
// failure is not kept, and the next launch asks again.
export const ART_CACHE = 'nova-art-v1';
export const MISS_TTL_MS = 24 * 3600 * 1000;
const KEY_ORIGIN = 'https://art.nova.invalid'; // a cache key, never fetched

// fetchArt: () => Promise<Response>, the authorised request to the server.
// Resolves to an object URL, or null when there is no art.
export async function cachedArtBlobUrl(fetchArt, pathAndQuery, {
  cacheStorage = typeof caches !== 'undefined' ? caches : null,
  now = Date.now,
} = {}) {
  const key = KEY_ORIGIN + pathAndQuery;
  const store = cacheStorage ? await cacheStorage.open(ART_CACHE).catch(() => null) : null;
  const hit = store ? await store.match(key).catch(() => null) : null;
  if (hit?.status === 200) {
    try { return URL.createObjectURL(await hit.blob()); } catch { /* unreadable entry: ask the server */ }
  } else if (hit && now() - (Number(hit.headers.get('x-missed-at')) || 0) < MISS_TTL_MS) {
    return null;
  }
  const res = await fetchArt();
  if (res.status === 404) {
    store?.put(key, new Response(null, { status: 204, headers: { 'x-missed-at': String(now()) } })).catch(() => {});
    return null;
  }
  if (!res.ok) return null;
  const blob = await res.blob();
  store?.put(key, new Response(blob, { headers: { 'Content-Type': blob.type || 'image/jpeg' } })).catch(() => {});
  return URL.createObjectURL(blob);
}
