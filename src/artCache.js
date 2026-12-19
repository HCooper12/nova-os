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

// RECIPE PHOTOS, KEPT BY VERSION (19 Dec). His phone downloaded every recipe
// photo on every refresh: 5,534 full fetches in one day for 60 photos. The
// list now carries each photo's version (server/lib/recipePhotos.js), so a
// photo is kept here under it and asked for again only when it changes.
export const recipePhotoPath = (id, v) => `/api/recipes/${encodeURIComponent(id)}/photo${v ? `?v=${encodeURIComponent(v)}` : ''}`;

// which photos to ask for: every photo the list has that is not already on
// screen at this version. With no version (an older Mac) it asks every time,
// as before.
export function photosToAsk(recipes, shown = {}) {
  return (recipes || [])
    .filter((r) => r?.hasPhoto && !(r.photoV && shown[r.id] === r.photoV))
    .map((r) => ({ id: r.id, v: r.photoV || null }));
}

// A photo replaced on the Mac leaves its old copy here. Drop the kept copies
// under `prefix` whose version the list no longer names, for the ids the
// list has; an id it does not have is left alone (a stale list costs one
// fetch, never a photo). Returns how many went.
export async function pruneRecipePhotos(recipes, {
  cacheStorage = typeof caches !== 'undefined' ? caches : null,
} = {}) {
  const store = cacheStorage ? await cacheStorage.open(ART_CACHE).catch(() => null) : null;
  if (!store?.keys) return 0;
  const current = new Map();
  for (const r of recipes || []) if (r?.id && r.photoV) current.set(new URL(KEY_ORIGIN + recipePhotoPath(r.id)).pathname, new URL(KEY_ORIGIN + recipePhotoPath(r.id, r.photoV)).href);
  let gone = 0;
  for (const req of await store.keys().catch(() => [])) {
    const url = new URL(typeof req === 'string' ? req : req.url);
    const keep = current.get(url.pathname);
    if (url.origin + '/' === new URL(KEY_ORIGIN).href && keep && url.href !== keep) {
      if (await store.delete(req).catch(() => false)) gone += 1;
    }
  }
  return gone;
}
