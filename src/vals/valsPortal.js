// THE PORTAL AND THE WAITING STEP (mockup 134, design/PORTAL-STUDY.md).
// The portal is an overlay over whatever screen he is on (App.openPortal, its
// own history level, like the document viewer). The waiting step is a Home
// moment, in every idiom from this one model (NOVA-METHOD §2b rule 1), and a
// code panel on the stage (novaMacFacts.stepPanel reads the same records).

export function stepLine(step) {
  if (!step) return '';
  const where = String(step.where || '').trim();
  let then = String(step.then || '').trim();
  if (then && /watch the reel$/i.test(then)) then += ' you sent';
  if (then && !/[.!?]$/.test(then)) then += '.';
  return [where, then].filter(Boolean).join(' ');
}

export function valsPortal(app) {
  const st = app.state;
  const out = { portalOverlay: null, macStep: null };
  if (st.portalOpen) {
    out.portalOverlay = {
      key: st.portalOpen.at,
      stepId: st.portalOpen.stepId || null,
      rect: st.portalOpen.rect || null,
      close: () => app.closePortal(),
      toast: (t) => app.toastMsg(t),
    };
  }
  // demo mode never shows a step: it would be a fiction about his Mac
  const waiting = st.demoMode ? null : (st.macSteps || []).find((s) => s.status === 'waiting') || null;
  if (waiting) {
    out.macStep = {
      id: waiting.id,
      title: waiting.title,
      where: waiting.where || '',
      then: waiting.then || '',
      line: stepLine(waiting),
      agent: waiting.agent || 'nova',
      raisedAt: waiting.raisedAt,
      focus: waiting.focus || null,
      screen: waiting.screen || null,
      sharing: st.portalStatus?.sharing || 'unknown',
      open: (rect) => app.openPortal({ stepId: waiting.id, rect: rect || null }),
    };
  }
  return out;
}
