// RECIPE PHOTOS ARE KEPT ON THE PHONE BY VERSION (19 Dec, his yes).
//
// His phone downloaded every recipe photo on every refresh: 5,534 full
// GETs in one day (all his phone, all 200s) for 60 photos. The list now
// carries each photo's version; the phone keeps a photo under it and asks
// again only when the photo changed.
import { mkdtemp, mkdir, writeFile, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'nova-photo-cache-'));
const vaultDir = await mkdtemp(path.join(os.tmpdir(), 'nova-photo-cache-vault-'));
process.env.NOVA_DATA_DIR = dataDir;

const test = (await import('node:test')).default;
const assert = (await import('node:assert/strict')).default;
const express = (await import('express')).default;
const { recipesRouter } = await import('../routes/recipes.js');
const { listPhotoVersions } = await import('../lib/recipePhotos.js');
const { photosToAsk, pruneRecipePhotos, recipePhotoPath, cachedArtBlobUrl } = await import('../../src/artCache.js');

const RECIPES = path.join(vaultDir, 'Wiki/Health/Meal Prep Recipe Collection.md');
const PHOTOS = path.join(vaultDir, 'Wiki/Health/Recipe Photos');
await mkdir(PHOTOS, { recursive: true });
await writeFile(RECIPES, `# Meal Prep Recipe Collection

# PART 1 — CORE DAILY MEALS

## 5. Chicken Burrito Bowl

**Macros:** 45g P / 50g C / 12g F / 480 kcal
**Makes:** 4 servings

### Ingredients (makes 4 servings)
- 500g chicken breast

### Method
1. Cook it.
`);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

async function server() {
  const app = express();
  app.use(express.json());
  app.use('/api', recipesRouter(vaultDir));
  return new Promise((resolve) => { const srv = app.listen(0, '127.0.0.1', () => resolve({ srv, base: `http://127.0.0.1:${srv.address().port}` })); });
}

test('the list names each photo by version, and a photo asked for by it is kept a year', async () => {
  const { srv, base } = await server();
  try {
    const list0 = await (await fetch(`${base}/api/recipes`)).json();
    const bowl0 = list0.recipes[0];
    assert.ok(bowl0, 'the recipe parsed');
    assert.equal(bowl0.hasPhoto, false);
    assert.equal(bowl0.photoV, undefined, 'no photo, no version');

    await writeFile(path.join(PHOTOS, `${bowl0.id}.jpg`), JPEG);
    await utimes(path.join(PHOTOS, `${bowl0.id}.jpg`), new Date('2026-12-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z'));
    const bowl = (await (await fetch(`${base}/api/recipes`)).json()).recipes[0];
    assert.equal(bowl.hasPhoto, true);
    assert.match(bowl.photoV, /^[0-9a-z]+-[0-9a-z]+$/);

    const kept = await fetch(base + recipePhotoPath(bowl.id, bowl.photoV));
    assert.equal(kept.status, 200);
    assert.match(kept.headers.get('cache-control'), /max-age=31536000/);
    assert.equal(kept.headers.get('etag'), `"${bowl.photoV}"`);
    const plain = await fetch(base + recipePhotoPath(bowl.id));
    assert.match(plain.headers.get('cache-control'), /no-cache/, 'asked for with no version, it is checked every time');
    const again = await fetch(base + recipePhotoPath(bowl.id), { headers: { 'If-None-Match': `"${bowl.photoV}"` } });
    assert.equal(again.status, 304, 'unchanged: no bytes');

    // he replaces the photo: a new version, so the phone asks once more
    await writeFile(path.join(PHOTOS, `${bowl.id}.jpg`), Buffer.concat([JPEG, JPEG]));
    const bowl2 = (await (await fetch(`${base}/api/recipes`)).json()).recipes[0];
    assert.notEqual(bowl2.photoV, bowl.photoV);
    assert.deepEqual(photosToAsk([bowl2], { [bowl.id]: bowl.photoV }), [{ id: bowl.id, v: bowl2.photoV }]);
    assert.deepEqual(photosToAsk([bowl2], { [bowl.id]: bowl2.photoV }), [], 'on screen at this version: nothing asked');
  } finally {
    srv.close();
  }
});

test('versions follow the file getPhoto serves and ignore what it cannot serve', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'nova-photo-v-'));
  const photos = path.join(dir, 'Wiki/Health/Recipe Photos');
  await mkdir(photos, { recursive: true });
  await writeFile(path.join(photos, 'a.png'), JPEG);
  await writeFile(path.join(photos, 'a.jpg'), Buffer.concat([JPEG, JPEG]));
  await writeFile(path.join(photos, 'b.heic'), JPEG);
  await writeFile(path.join(photos, '.DS_Store'), 'x');
  const v = await listPhotoVersions(dir);
  assert.deepEqual([...v.keys()], ['a']);
  assert.match(v.get('a'), /-e$/, 'the .jpg (14 bytes), the one getPhoto serves first');
  assert.equal((await listPhotoVersions(path.join(dir, 'nowhere'))).size, 0);
});

// Cache Storage as WebKit has it, with keys() and delete()
function fakeCaches() {
  const map = new Map();
  const store = {
    match: async (k) => map.get(new URL(k).href)?.clone(),
    put: async (k, r) => { map.set(new URL(k).href, r); },
    keys: async () => [...map.keys()].map((url) => ({ url })),
    delete: async (req) => map.delete(req.url),
  };
  return { open: async () => store, map };
}
const jpeg = () => new Response(new Blob([JPEG], { type: 'image/jpeg' }), { status: 200 });

test('a photo is fetched once per version, and the old copy of a replaced photo is let go', async () => {
  const cacheStorage = fakeCaches();
  let calls = 0;
  const ask = async () => { calls += 1; return jpeg(); };
  // the copy is put away after the answer, as in the browser: let it land
  const settle = () => new Promise((r) => setTimeout(r, 0));
  await cachedArtBlobUrl(ask, recipePhotoPath('bowl', 'v1'), { cacheStorage });
  await settle();
  await cachedArtBlobUrl(ask, recipePhotoPath('bowl', 'v1'), { cacheStorage });
  await cachedArtBlobUrl(ask, recipePhotoPath('oats', 'k9'), { cacheStorage });
  await cachedArtBlobUrl(ask, '/api/library/cover?title=x', { cacheStorage });
  assert.equal(calls, 3, 'bowl, oats and a cover: the second ask for bowl v1 came from the phone');
  await cachedArtBlobUrl(ask, recipePhotoPath('bowl', 'v2'), { cacheStorage });
  await settle();
  assert.equal(calls, 4, 'a new version is fetched');
  const gone = await pruneRecipePhotos([{ id: 'bowl', hasPhoto: true, photoV: 'v2' }, { id: 'oats', hasPhoto: true, photoV: 'k9' }], { cacheStorage });
  assert.equal(gone, 1, 'only bowl v1 went');
  const left = [...cacheStorage.map.keys()].map((u) => new URL(u)).map((u) => u.pathname + u.search).sort();
  assert.deepEqual(left, ['/api/library/cover?title=x', '/api/recipes/bowl/photo?v=v2', '/api/recipes/oats/photo?v=k9']);
  // a recipe the list does not have keeps its photo (a stale list never costs one)
  assert.equal(await pruneRecipePhotos([{ id: 'bowl', hasPhoto: true, photoV: 'v2' }], { cacheStorage }), 0);
  // no Cache Storage: nothing to prune, nothing thrown
  assert.equal(await pruneRecipePhotos([], { cacheStorage: null }), 0);
});

test('with no version (an older Mac) every photo is asked for, as before', () => {
  assert.deepEqual(photosToAsk([{ id: 'a', hasPhoto: true }, { id: 'b', hasPhoto: false }], { a: 'x' }), [{ id: 'a', v: null }]);
  assert.deepEqual(photosToAsk(null), []);
});
