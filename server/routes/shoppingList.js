import { Router } from 'express';
import { loadShoppingList, toggleItem, confirmCompletion, startAddItems, getAddItemsJob, clearAll, restoreItems, setItemQty, removeItemsReturning, takenOffToday, itemId, normalizeQty, SHOPPING_CATEGORIES } from '../lib/shoppingList.js';
import { labelPack } from '../../src/shopFood.js';
import { shelfName } from '../../src/labelNames.js';
import { writeStatus } from '../lib/requestErrors.js';

// HIS LABELS, BY FOOD (mockup 142): a saved label whose name says its pack
// size ("Woolworths Lean Beef Mince 1 kg") lets the list count packs, on the
// phone and with no signal, for a food already on the list or one a recipe
// adds later. Every food he has a label for; a label with no size in its
// name gives no count, never a guessed one.
async function labelsFor() {
  const { readLinks, listProducts } = await import('../lib/products.js');
  const [links, products] = await Promise.all([readLinks().catch(() => ({})), listProducts().catch(() => [])]);
  const out = {};
  for (const [k, l] of Object.entries(links || {})) {
    const p = l?.productId ? products.find((x) => x.id === l.productId) : null;
    const pack = p ? labelPack(p.name) : null;
    if (pack) out[k] = { name: shelfName(p.name), ...pack, productId: p.id };
  }
  return out;
}

export function shoppingListRouter(vaultPath) {
  const router = Router();

  router.get('/shopping-list', async (req, res, next) => {
    try {
      const list = await loadShoppingList(vaultPath);
      // what the phone needs to plan an add with no signal (mockup 142): the
      // aisles his list has learned, and his labels' pack sizes
      const { loadCategoryMemory } = await import('../lib/shoppingCategory.js');
      const [aisles, labels] = await Promise.all([loadCategoryMemory().catch(() => ({})), labelsFor().catch(() => ({}))]);
      res.json({ ...list, aisles, labels });
    } catch (err) {
      next(err);
    }
  });

  router.post('/shopping-list/items', async (req, res, next) => {
    try {
      const items = req.body?.items;
      if (!Array.isArray(items) || !items.length) return res.status(400).json({ error: 'at least one item is required' });
      if (items.length > 60) return res.status(400).json({ error: 'up to 60 items per add' });
      for (const it of items) {
        if (!it || typeof it.name !== 'string' || !it.name.trim()) return res.status(400).json({ error: 'each item needs a name' });
      }
      // PLANNED ON THE PHONE (mockup 142): every item carries the id the
      // phone gave it, its amount and, when the phone was sure, its aisle.
      // The add is done before the answer, and an id already on the list is
      // not added again, so a retried send is harmless.
      const planned = items.every((it) => itemId(it.id));
      const jobId = startAddItems(vaultPath, items.map((it) => ({
        name: it.name.trim().slice(0, 160),
        source: it.source ? String(it.source).trim().slice(0, 160) : null,
        ...(planned ? {
          id: itemId(it.id),
          amount: typeof it.amount === 'string' && it.amount.trim() ? it.amount.trim().slice(0, 24) : null,
          category: SHOPPING_CATEGORIES.includes(it.category) ? it.category : null,
          qty: normalizeQty(it.qty),
        } : {}),
      })));
      if (!planned) return res.json({ jobId });
      const job = await getAddItemsJob(jobId).done;
      if (job.status !== 'ready') return res.status(500).json({ error: job.error || 'the list could not be written' });
      res.json({ jobId, items: job.items, added: job.added.map((i) => i.id) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/shopping-list/add-items/:jobId', (req, res) => {
    const job = getAddItemsJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'job not found' });
    res.json({ status: job.status, items: job.items, error: job.error });
  });

  router.post('/shopping-list/toggle', async (req, res, next) => {
    try {
      const { id, checked } = req.body || {};
      if (!id) return res.status(400).json({ error: 'id is required' });
      const items = await toggleItem(vaultPath, id, !!checked);
      res.json({ items });
    } catch (err) {
      // a refused vault read is the Mac's, not his: 503, kept on the phone
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/shopping-list/confirm-completion', async (req, res, next) => {
    try {
      const items = await confirmCompletion(vaultPath, { via: 'app' });
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  // CLEAR ALL — one button instead of ticking twenty things off. The
  // response carries everything it removed so the client can offer a real
  // undo rather than an apology.
  router.post('/shopping-list/clear', async (req, res, next) => {
    try {
      const cleared = await clearAll(vaultPath, { via: 'app' });
      res.json({ items: [], cleared, count: cleared.length });
    } catch (err) {
      next(err);
    }
  });

  // TAKEN OFF TODAY (mockup 118): what left the list since midnight, each
  // with its time and the door that took it off; Undo is /restore with it
  router.get('/shopping-list/taken-off', async (req, res, next) => {
    try {
      res.json({ items: await takenOffToday(vaultPath) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/shopping-list/restore', async (req, res, next) => {
    try {
      const items = await restoreItems(vaultPath, (req.body || {}).items);
      res.json({ items });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // REMOVE some lines (a swipe left, "Clear the N you got"). The answer
  // carries exactly what left, so Undo is /shopping-list/restore with it.
  router.post('/shopping-list/remove', async (req, res) => {
    try {
      const ids = (req.body || {}).ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > 200) return res.status(400).json({ error: 'ids is required' });
      // an add taken back by its own Undo (mockup 142) is not "taken off"
      res.json(await removeItemsReturning(vaultPath, ids.map(String), { via: req.body?.via === 'undo' ? 'undo' : 'app' }));
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // MEND THE AMOUNTS THE OLD READER BROKE (mockup 142). In the server's own
  // process, so the Inbox record and the list write go through the same
  // stores everything else does. {apply:false} says what it would change;
  // {apply:true} writes it and files one record whose Undo puts every line
  // back as it was. Code reads the recipes; nothing here is a model's.
  router.post('/shopping-list/mend', async (req, res) => {
    try {
      const { mendItems } = await import('../lib/shoppingList.js');
      const { loadRecipeData } = await import('../lib/recipes.js');
      const { recipes } = await loadRecipeData(vaultPath);
      const apply = req.body?.apply === true;
      const fixes = await mendItems(vaultPath, recipes, { dryRun: !apply });
      if (!apply || !fixes.length) return res.json({ applied: false, fixes });
      const { createRecord } = await import('../lib/inboxStore.js');
      const { randomUUID } = await import('node:crypto');
      const now = new Date().toISOString();
      const record = await createRecord({
        id: randomUUID().slice(0, 8),
        kind: 'shopping-mend',
        text: `Mended ${fixes.length} shopping line${fixes.length === 1 ? '' : 's'} the old amount reader broke: ${fixes.map((f) => `${f.after.name}${f.after.amount ? `, ${f.after.amount}` : ''}`).join('; ')}.`,
        source: 'code',
        mode: 'auto',
        status: 'filed',
        auto: true,
        destination: 'Shopping list',
        undoData: { route: 'shopping-mend', items: fixes.map((f) => ({ id: f.id, ...f.before })) },
        createdAt: now,
        filedAt: now,
      });
      const { items } = await loadShoppingList(vaultPath);
      res.json({ applied: true, fixes, recordId: record.id, items });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  router.post('/shopping-list/qty', async (req, res, next) => {
    try {
      const { id, qty } = req.body || {};
      if (!id) return res.status(400).json({ error: 'id is required' });
      const items = await setItemQty(vaultPath, id, qty);
      res.json({ items });
    } catch (err) {
      res.status(writeStatus(err)).json({ error: err.message });
    }
  });

  // ONE LIST WITH REMINDERS (lib/remindersShop.js): where it stands, and a
  // pass now rather than in 20 s
  router.get('/shopping-list/reminders', async (req, res) => {
    const { remindersShopStatus } = await import('../lib/remindersShop.js');
    res.json(await remindersShopStatus());
  });
  router.post('/shopping-list/reminders/sync', async (req, res) => {
    const { syncNow } = await import('../lib/remindersShop.js');
    try { res.json(await syncNow(vaultPath)); } catch (err) { res.status(502).json({ error: err.message }); }
  });

  return router;
}
