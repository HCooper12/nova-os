// KEPT IN MIND WITHOUT ASKING (mockup 146 frame 7). Since 22 Dec the Inbox
// holds only his decisions (server/lib/inboxPolicy.js): a Coach learning is
// filed at once (auto, decision.route 'coach-learning') and a later-tier
// alert is recorded as a notice (kind 'alert', notice: true). The grey line
// under "Needs you" counts what was kept that way in the last seven days and
// opens the filed list narrowed to exactly those records. Since 28 Dec the
// reports are kept the same way (`kept: 'report'`), and are counted first. Pure: records in,
// counts and ids out, so the line and the list can never disagree.

export const KEPT_DAYS = 7;

const whenOf = (r) => Date.parse(r?.filedAt || r?.createdAt || '');

export const isKeptLearning = (r) => r?.status === 'filed' && !!r.auto && r?.decision?.route === 'coach-learning';
export const isKeptNotice = (r) => r?.status === 'filed' && r?.kind === 'alert' && r?.notice === true;

export const isKeptReport = (r) => r?.status === 'filed' && !!r.auto && r?.kept === 'report';

/** { learnings, notices, reports, ids:Set } over the last KEPT_DAYS days. */
export function keptInMind(records, now = Date.now()) {
  const since = now - KEPT_DAYS * 86400e3;
  const ids = new Set();
  let learnings = 0;
  let notices = 0;
  let reports = 0;
  for (const r of records || []) {
    const at = whenOf(r);
    if (!Number.isFinite(at) || at < since || at > now + 60e3) continue;
    if (isKeptLearning(r)) { learnings += 1; ids.add(r.id); } else if (isKeptNotice(r)) { notices += 1; ids.add(r.id); } else if (isKeptReport(r)) { reports += 1; ids.add(r.id); }
  }
  return { learnings, notices, reports, ids };
}

/** "4 reports · 42 Coach notes · 30 notices", or null when nothing was kept. */
export function keptLine({ learnings, notices, reports = 0 }) {
  const parts = [];
  if (reports) parts.push(`${reports} report${reports === 1 ? '' : 's'}`);
  if (learnings) parts.push(`${learnings} Coach note${learnings === 1 ? '' : 's'}`);
  if (notices) parts.push(`${notices} notice${notices === 1 ? '' : 's'}`);
  return parts.length ? parts.join(' · ') : null;
}
