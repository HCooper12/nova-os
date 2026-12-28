// THE INBOX SAYS WHAT IS IN IT, AND ASKS ONLY WHAT IS HIS TO ANSWER
// (28 Dec 2026). His words: "There's a lot that comes up I feel like is more
// information for Nova to recognise and use … The descriptions for inbox items
// are also sometimes too vague or I can't open it further." Every fixture here
// is the shape of a card he really cleared that morning, with sample content
// (this repo is public).
//
// NOVA_DATA_DIR is set BEFORE any import (the 30-fake-greetings lesson).
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const dataDir = await mkdtemp(path.join(tmpdir(), 'nova-inboxwords-data-'));
const vault = await mkdtemp(path.join(tmpdir(), 'nova-inboxwords-vault-'));
process.env.NOVA_DATA_DIR = dataDir;
process.env.NOVA_VAULT_GRACE_MS = '0';

import test from 'node:test';
import assert from 'node:assert/strict';

const { inboxWords, readableBody, canRead, sentences, unmark } = await import('../../src/inboxWords.js');
const { tldrFor } = await import('../../src/tldr.js');
const { plainMeaning } = await import('../../src/plainMeaning.js');
const { keptInMind, keptLine } = await import('../../src/keptInMind.js');
const { ROUTE_META, valsInbox } = await import('../../src/vals/valsInbox.js');
const { valsInboxSummary } = await import('../../src/vals/valsInboxSummary.js');
const P = await import('../lib/inboxPolicy.js');
const { approveRecord, undoRecord, expireStaleDrafts } = await import('../lib/inbox.js');
const { createRecord, getRecord, listRecords, updateRecord } = await import('../lib/inboxStore.js');
const { keptLines } = await import('../lib/fleetContext.js');
const { sameRanges } = await import('../lib/coachRanges.js');
const { findReadNextGaps } = await import('../lib/readNext.js');
const { wroteWithoutUndo } = await import('../lib/guardian.js');
const { proposeAlertDemotions } = await import('../lib/alerts.js');

await mkdir(path.join(vault, 'Wiki/Inbox'), { recursive: true });
test.after(async () => {
  await new Promise((r) => setTimeout(r, 100));
  await rm(dataDir, { recursive: true, force: true });
  await rm(vault, { recursive: true, force: true });
});

const NOW = Date.parse('2026-12-28T00:00:00Z');
const daysAgo = (n) => new Date(NOW - n * 86400e3).toISOString();

const cards = {
  audit: {
    id: 'a1', kind: 'coach-audit', source: 'coach', createdAt: daysAgo(0),
    text: "Coach: I ran 3 checks over your program this week; 1 needs a decision: a goal muscle chronically short; 1 came back clean; 1 can't be answered yet.",
    meta: { weekOf: '2026-12-28', checks: [
      { id: 'short', label: 'A goal muscle chronically short', status: 'fired', detail: 'Rear Delts has been under target 2 weeks running, averaging 5 hard sets against 9. That is the gap.' },
      { id: 'mapping', label: 'Lifts filed under the wrong muscle', status: 'clear', detail: 'every name is consistent' },
      { id: 'tenure', label: 'Same lift long enough to be worth rotating', status: 'not-yet', detail: 'needs 16 weeks of history' },
    ] },
  },
  week: {
    id: 'w1', kind: 'week-plan', source: 'nova', text: 'Week plan — 28 December', createdAt: daysAgo(1),
    decision: { route: 'plan-note', title: 'Week plan — 28 December', reason: 'The week ahead, drafted: 2 training days.', payload: {
      relPath: 'Wiki/Plans/Week of 2026-12-28.md', title: 'Week plan — 28 December',
      text: '# Week of 28 December\n\nDrafted by Nova.\n\n## Monday 28 Dec\n\n- **Training:** Active rest — walk / stretch\n- **Calendar:** clear\n\n## Tuesday 29 Dec\n\n- **Training:** Push A (8 exercises)\n- **Calendar:** clear\n- ⚠ **Conflict:** two things at 6pm\n\n## Wednesday 30 Dec\n\n- **Training:** Pull A (8 exercises)\n' } },
  },
  research: {
    id: 'r1', kind: 'research', source: 'researcher', text: 'Research: which watch', createdAt: daysAgo(0),
    decision: { route: 'note', title: 'Two watches', reason: 'Approve = keep this brief in your vault as a note.', payload: { title: 'Two watches',
      body: '## Summary\nThe newest models are the A and the B [1][2]. The B lasts longer [3].\n\n## Key points\n- The sources disagree on one price [1].\n- Both have the same sensors.\n\n## Sources\n1. Maker — https://maker.example.com/a\n2. Shop — https://shop.example.com/b\n3. Test — https://test.example.com/c\n' } },
  },
  pause: {
    id: 'p1', kind: 'paused-deficit', source: 'fuel-paused', text: 'Pause the deficit? Recovery says go lighter', createdAt: daysAgo(0),
    decision: { route: 'paused-deficit', title: 'Pause the deficit? Recovery says go lighter', payload: { deficitKcal: 400, maxDays: 7,
      body: "Your recovery signal: HRV is down 9% on your baseline across the last 5 logged days, a lighter session (−15% loads) protects the trend.\n\nA yes eats at maintenance." } },
  },
  taste: {
    id: 't1', kind: 'taste', source: 'text', text: 'Your taste, from your wishlist', evidence: [{ names: ['Black jacket'] }, { names: ['Ribbed mug'] }], createdAt: daysAgo(0),
    decision: { route: 'taste', title: 'Your taste, from what you have chosen: 2 lines', reason: 'Read from 20 things.', payload: { text: 'Black on black.\nSurfaces you could feel.' } },
  },
  drop: {
    id: 'd1', kind: 'coach-program', source: 'coach', findingKind: 'low-value', createdAt: daysAgo(0),
    text: "Last time I'll raise it, sir: You're running 3 triceps movements in Push B, and Extension is the one not paying for its place — flat across 10 sessions while Pushdown went up 5%. Cutting it would buy back time. Tell me to drop it and I will.",
    originalText: "Coach: You're running 3 triceps movements in Push B, and Extension is the one not paying for its place — flat across 10 sessions while Pushdown went up 5%. Cutting it would buy back time.",
    finding: { kind: 'low-value', name: 'Extension', routineName: 'Push B' }, fix: { action: 'drop', routineId: 'b', exerciseId: 'extension' },
  },
  distill: {
    id: 'x1', kind: 'distill', source: 'nova', text: 'Distillation — 2 pages', createdAt: daysAgo(0),
    decision: { route: 'distill-apply', title: 'Distill 2 captures into the graph (2 files touched)', reason: 'I linked both captures.\n\n## Captures\n\n| Page | What I did |\n|---|---|\n| **Report: Re', payload: { paths: ['Wiki/Concepts/Decision Velocity.md', 'Wiki/Inbox/A note.md'] } },
  },
  tier: {
    id: 'q1', kind: 'pattern', source: 'scout', text: '6 pocket alerts in 14 days, 0 acted on (0%).', createdAt: daysAgo(0),
    decision: { route: 'alert-tier', title: 'Quieter: pocket alerts next → later', reason: '6 pocket alerts in 14 days, 0 acted on (0%).', payload: { kind: 'pocket', from: 'next', to: 'later' } },
  },
};

function cardOf(record, extra = {}) {
  const base = { state: { novaStyle: 'summary', screen: 'inbox', liveInbox: { items: [{ status: 'pending', ...record }] }, inboxActionBusy: {}, inboxProposalDismissed: [], backendUrl: 'x', ...extra } };
  const calls = [];
  const app = new Proxy(base, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && !k.startsWith('_') ? (...a) => { calls.push([k, ...a]); } : undefined), set: (o, k, v) => { o[k] = v; return true; } });
  const v = valsInbox(app, { demoMode: false });
  return { S: valsInboxSummary(app, {}, v).inboxSummary, v, calls };
}

// ------------------------------------------------------------- the words --

test('no headline is cut, and every card says what is in it', () => {
  const says = Object.fromEntries(Object.entries(cards).map(([k, r]) => [k, cardOf(r).S.card]));
  for (const [k, c] of Object.entries(says)) {
    assert.doesNotMatch(c.sentence, /…$/, `${k}: ${c.sentence}`);
    assert.match(c.meaning, /[.?!"]$/, `${k} stops mid-sentence: ${c.meaning}`);
    assert.doesNotMatch(c.meaning, /…/, `${k}: ${c.meaning}`);
    assert.doesNotMatch(c.kindLabel, /does not name/, k);
    assert.doesNotMatch(c.where, /You typed it/, `${k} was not typed by him`);
    assert.doesNotMatch([c.sentence, c.meaning, c.reason].join(' '), /\*\*|\[\d+\]|\|/, `${k}: markdown reached the card`);
  }
  assert.equal(says.audit.sentence, "Coach's weekly check of your program: 1 thing to look at");
  assert.match(says.audit.tldr.items[0], /^A goal muscle chronically short: Rear Delts/);
  assert.equal(says.week.sentence, 'Your week from 28 December: 2 training days, 1 day with a clash');
  assert.deepEqual(says.week.tldr.items, ['Tuesday: Push A (8 exercises)', 'Wednesday: Pull A (8 exercises)']);
  assert.equal(says.research.sentence, 'The newest models are the A and the B. The B lasts longer.', 'the summary leads, not the first bullet');
  assert.equal(says.pause.sentence, 'Eat 400 kcal more a day until your recovery is steady?');
  assert.equal(says.pause.reason, 'HRV is down 9% on your baseline across the last 5 logged days.');
  assert.equal(says.distill.reason, 'I linked both captures.', 'a table never spills into the reason');
  assert.equal(says.tier.sentence, 'Make "workout still open" alerts quieter: in the Inbox only');
});

test('what a yes does is said from the fix, never the headline cut at a character count', () => {
  const m = plainMeaning(cards.drop);
  assert.match(m, /^Takes Extension out of your Push B day\./);
  assert.match(m, /went up 5%\. Cutting it would buy back time\. You can undo it\.$/);
  assert.doesNotMatch(m, /Last time/);
  assert.match(plainMeaning({ ...cards.drop, fix: null }), /Nothing in your program changes\.$/);
  assert.match(plainMeaning(cards.audit), /Nothing here needs an answer/);
});

test('every route a yes can take has a name, so no card reads "A route Nova does not name"', () => {
  // the filing routes of fileDecision that can stand on a waiting card
  const src = readFileSync(new URL('../lib/inbox.js', import.meta.url), 'utf8');
  const at = src.indexOf('export async function fileDecision');
  const body = src.slice(at, src.indexOf('\nexport ', at + 10));
  const routes = [...new Set([...body.matchAll(/\broute === '([a-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(routes.length > 20, `read ${routes.length} routes`);
  assert.deepEqual(routes.filter((r) => !ROUTE_META[r]), []);
});

test('the reader holds the whole record: opened from a waiting card with its verbs, and from Filed without them', () => {
  const { S, calls } = cardOf(cards.week);
  S.card.read.run();
  assert.deepEqual(calls.at(-1), ['openDeeperReport', 'own:w1']);
  const open = cardOf(cards.week, { inboxDeeperReport: 'own:w1' }).S.report;
  assert.equal(open.title, 'Your week from 28 December: 2 training days, 1 day with a clash');
  assert.ok(open.blocks.some((b) => b.type === 'h' && b.text === 'Tuesday 29 Dec'));
  assert.ok(open.verbs.yes && open.verbs.no);

  const filed = cardOf({ ...cards.audit, status: 'filed', auto: true, notice: true, kept: 'report', autoReason: 'Kept.', filedAt: daysAgo(0) }, { inboxSumTab: 'filed', inboxDeeperReport: 'own:a1' }).S;
  const row = filed.filed.groups[0].rows[0];
  assert.equal(row.state, 'Kept');
  assert.ok(row.detail.read, 'a kept report opens in full');
  assert.equal(row.detail.captured, '', 'he did not capture it');
  assert.equal(filed.report.verbs, null);
  assert.equal(filed.report.blocks[0].text, 'To look at', 'a list under its heading keeps its order');
});

test('helpers: whole sentences, markdown taken off, nothing to read on a one-line card', () => {
  assert.equal(sentences('One is 2.5 kg up. Two follows. Three.', { max: 34 }), 'One is 2.5 kg up. Two follows.');
  assert.equal(unmark('## Head\n- **A.** see [[Wiki/X|Page]]'), 'Head\n• A. see Page');
  assert.equal(canRead({ id: 'c', text: 'buy milk', decision: { route: 'shopping', payload: { items: ['milk'] } } }), false);
  assert.equal(inboxWords({ kind: 'coach-audit', text: 'old row with no checks' }), null, 'a record without the field falls back');
  assert.match(readableBody(cards.taste), /- Ribbed mug/);
  assert.equal(tldrFor({ kind: null, text: 'buy milk' }), null);
});

// ------------------------------------------------------------ the policy --

test('a report is filed where his yes would have put it, with an undo that takes it back', async () => {
  const rec = await P.createKept(vault, { ...cards.week, id: 'kept-w' });
  assert.equal(rec.status, 'filed');
  assert.equal(rec.auto, true);
  assert.equal(rec.kept, 'report');
  assert.match(await readFile(path.join(vault, 'Wiki/Plans/Week of 2026-12-28.md'), 'utf8'), /Push A/);
  assert.equal((await undoRecord(vault, 'kept-w')).status, 'undone');
  await assert.rejects(readFile(path.join(vault, 'Wiki/Plans/Week of 2026-12-28.md'), 'utf8'));
});

test('a report that writes nothing is a notice; a filing that fails waits with its reason and is not lost', async () => {
  const n = await P.createKept(vault, { ...cards.audit, id: 'kept-a' });
  assert.equal(n.notice, true);
  assert.equal(wroteWithoutUndo(n), false, 'and Guardian does not call it a write with no undo');
  assert.equal(wroteWithoutUndo({ status: 'filed', kind: 'week-plan', destination: 'Plans', decision: {} }), true);
  const failed = await P.createKept(vault, { ...cards.week, id: 'kept-f' }, { file: async () => { throw new Error('disk full'); } });
  assert.equal(failed.status, 'pending');
  assert.match(failed.error, /disk full/);
  assert.equal(failed.kept, undefined);
});

test('meal prep is kept and never touches the shopping list until he taps Add to list', async () => {
  const src = readFileSync(new URL('../lib/mealPrep.js', import.meta.url), 'utf8');
  assert.match(src, /createKept\(vaultPath, record, \{ hold: true/);
  const rec = { id: 'prep', kind: 'meal-prep', source: 'nova', text: 'Meal prep, week of 4 January', createdAt: daysAgo(0),
    decision: { route: 'shopping', confidence: 'high', title: 'Meal prep, week of 4 January', reason: 'Cook one batch.', payload: { items: [{ name: 'Rice', amount: '1 kg' }, { name: 'Eggs' }] } } };
  const kept = await P.createKept(vault, rec, { hold: true, file: async () => { throw new Error('must not file'); } });
  assert.equal(kept.status, 'filed');
  assert.equal(kept.notice, true);
  assert.equal(kept.undoData, undefined);
  assert.equal(P.canStillFile(kept), true);
  const row = cardOf(kept, { inboxSumTab: 'filed' }).S.filed.groups[0].rows[0];
  assert.equal(row.title, 'Meal prep, week of 4 January: 2 things to buy');
  assert.equal(row.detail.save.label, 'Add to list');
  const added = await approveRecord(vault, 'prep');
  assert.ok(added.undoData, 'his tap adds it, with Undo');
  assert.match(added.destination, /shopping/i);
});

test('a brief waits three days, then rests unfiled; Save to vault files it, and it can be undone', async () => {
  await createRecord({ ...cards.research, id: 'brief', status: 'pending', createdAt: daysAgo(4) });
  await createRecord({ ...cards.research, id: 'fresh', status: 'pending', createdAt: daysAgo(1) });
  await createRecord({ id: 'unrun', kind: 'plan', status: 'pending', createdAt: daysAgo(9), plan: { steps: [{ id: 's1' }] }, decision: { payload: { body: 'x' } } });
  await expireStaleDrafts({ now: new Date(NOW) });
  const rested = await getRecord('brief');
  assert.equal(rested.status, 'filed');
  assert.equal(rested.notice, true);
  assert.equal(rested.undoData, undefined, 'web text never files itself');
  assert.equal((await getRecord('fresh')).status, 'pending');
  assert.equal((await getRecord('unrun')).status, 'pending', 'a plan that has not run is a question');
  const saved = await approveRecord(vault, 'brief');
  assert.equal(saved.notice, false);
  assert.ok(saved.undoData && saved.destination);
  assert.equal((await undoRecord(vault, 'brief')).status, 'undone');
  await assert.rejects(approveRecord(vault, 'kept-a'), /only pending/, 'a notice with nothing to file has no yes');
});

test("a plan's steps stop being cards once its report is written", async () => {
  await createRecord({ ...cards.research, id: 'step', status: 'pending', parentPlanId: 'planA', createdAt: daysAgo(0) });
  await createRecord({ ...cards.research, id: 'other', status: 'pending', parentPlanId: 'planB', createdAt: daysAgo(0) });
  assert.equal(await P.restPlanSteps('planA', { now: NOW }), 1);
  assert.equal((await getRecord('step')).autoReason, P.COVERED_REASON);
  assert.equal((await getRecord('other')).status, 'pending');
});

test('a calorie pause does not outlive its reading, nor a program change its numbers; neither reads as his no', async () => {
  await createRecord({ ...cards.pause, id: 'oldpause', status: 'pending', createdAt: daysAgo(49) });
  await createRecord({ ...cards.drop, id: 'olddrop', status: 'pending', createdAt: daysAgo(30) });
  await createRecord({ ...cards.drop, id: 'putback', status: 'pending', createdAt: daysAgo(30), reopenedAt: daysAgo(2) });
  await createRecord({ ...cards.drop, id: 'newdrop', status: 'pending', createdAt: daysAgo(20) });
  await expireStaleDrafts({ now: new Date(NOW) });
  for (const id of ['oldpause', 'olddrop']) {
    const r = await getRecord(id);
    assert.equal(r.status, 'discarded', id);
    assert.equal(r.expired, true, id);
    assert.ok(r.declineReason, id);
  }
  assert.equal((await getRecord('newdrop')).status, 'pending');
  assert.equal((await getRecord('putback')).status, 'pending', 'one he put back starts again');
});

test('five unanswered in a row and the question stops; an answer, or sixty days, brings it back', () => {
  const asked = (n, extra = {}) => ({ kind: 'training-check', status: 'discarded', expired: true, createdAt: daysAgo(n), ...extra });
  const five = [1, 2, 3, 4, 5].map((n) => asked(n));
  assert.equal(P.askedInVain(five, 'training-check', { now: NOW }), true);
  assert.equal(P.askedInVain(five.slice(1), 'training-check', { now: NOW }), false, 'four is not five');
  assert.equal(P.askedInVain([asked(0, { expired: false, declineReason: 'Doing it tonight' }), ...five], 'training-check', { now: NOW }), false);
  assert.equal(P.askedInVain([asked(0, { status: 'filed', expired: false }), ...five], 'training-check', { now: NOW }), false);
  assert.equal(P.askedInVain(five, 'training-check', { now: NOW + 58 * 86400e3 }), false, 'old evidence ages out');
  assert.deepEqual(P.quietQuestions(five, { now: NOW }), ['training-check']);
});

test('the same question is not put twice: identical ranges, and a quieter-alerts card still waiting', async () => {
  const rows = [{ muscle: 'Lats', low: 12, high: 20 }, { muscle: 'Chest', low: 6, high: 10 }];
  assert.equal(sameRanges(rows, { Lats: [12, 20], Chest: [6, 10], Abs: [4, 8] }), true);
  assert.equal(sameRanges(rows, { Lats: [12, 20], Chest: [6, 12] }), false);
  assert.equal(sameRanges(rows, null), false);
  assert.match(readFileSync(new URL('../lib/alerts.js', import.meta.url), 'utf8'), /\(r\.status === 'pending' \|\| Date\.parse\(r\.createdAt\) >= cut\)/);
  assert.equal(typeof proposeAlertDemotions, 'function');
});

test('a link that names its folder finds its page: no gap is claimed for someone he has a page on', () => {
  const src = (i, link) => ({ id: `Wiki/Sources/S${i}`, title: `S${i}`, type: 'source', links: [link] });
  const mentor = { id: 'Wiki/Mentors/Jane Speaker', title: 'Jane Speaker', type: 'mentor', links: [], raw: 'x'.repeat(900) };
  assert.deepEqual(findReadNextGaps([mentor, ...[1, 2, 3].map((i) => src(i, 'Mentors/Jane Speaker'))]), []);
  const gap = findReadNextGaps([1, 2].map((i) => src(i, 'Concepts/Deep Work')))[0];
  assert.equal(gap.concept, 'Deep Work', 'and a real gap is named without its folder');
});

test('kept reports are counted for him and read by the other agents', () => {
  const filed = { status: 'filed', auto: true, kept: 'report' };
  const recs = [
    { ...cards.audit, ...filed, notice: true, filedAt: daysAgo(0) },
    { ...cards.week, ...filed, filedAt: daysAgo(1) },
    { ...cards.week, ...filed, id: 'w0', createdAt: daysAgo(6), filedAt: daysAgo(6) },
    { ...cards.week, ...filed, id: 'old', createdAt: daysAgo(20), filedAt: daysAgo(20) },
  ];
  const k = keptInMind(recs, NOW);
  assert.equal(k.reports, 3);
  assert.equal(keptLine(k), '3 reports');
  const lines = keptLines(recs, { now: NOW });
  assert.equal(lines.length, 2, 'the newest of each kind');
  assert.match(lines[0], /^- Program Audit, .*Rear Delts/);
  assert.match(lines[1], /Tuesday: Push A/);
  assert.ok(lines.every((l) => l.length < 340));
  assert.deepEqual(keptLines([{ kind: 'read-next', status: 'filed', createdAt: daysAgo(0), meta: { concept: 'Mentors/Jane Speaker', sourceCount: 9 } }], { now: NOW }), [], 'a gap claimed before the fix is not passed on');
});

test('nothing this file made is left waiting without a reason', async () => {
  for (const r of await listRecords()) if (r.status === 'pending') await updateRecord(r.id, { status: 'discarded', expired: true });
});
