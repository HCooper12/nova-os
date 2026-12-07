import { useEffect, useState } from 'react';
import { usePress } from './motion.js';
import { useGrowth, useLeaderNav } from './useGrowth.js';
import { LeaderHome, HomeSkeleton } from './LeaderHome.jsx';
import { Page, GuideBody, LookBackBody, WorkBody } from './LeaderPages.jsx';
import { RehearseBody } from './LeaderRehearse.jsx';
import './leader.css';

// THE LEADER, BUILT AROUND HIS GROWTH (mockup 124, round six, approved 6 Dec
// 2026; design/LEADER-124-BUILD.md). Its own printed language, colour on top,
// the same in every Nova style and theme (he approved leaving the house look
// for it). Home sits in the screen; the guide, Rehearse, the look back and
// work are pages of their own over it, and the two sheets are history levels
// too, so Back and the edge swipe always close the top one.

export function Leader({ v }) {
  const S = v.leaderScreen || {};
  const mob = !!v.isMobile;
  const wide = !mob;
  usePress();
  const data = useGrowth({ seed: S.seed || null, onLanded: S.landed || null });
  const nav = useLeaderNav();
  const { g } = data;
  const [starting, setStarting] = useState(false);
  const [startErr, setStartErr] = useState(null);

  // A tap on a Leader widget lands as #/leader/ask or #/leader/idea (both now
  // mean today's line, on Home); #/leader/back opens the look back. Read once,
  // then the hash goes back to #/leader.
  useEffect(() => {
    const take = () => {
      const m = /^#\/leader\/(ask|idea|back)(?:[?/]|$)/.exec(window.location.hash);
      if (!m) return;
      try { window.history.replaceState(window.history.state, '', '#/leader'); } catch { /* sandboxed */ }
      if (m[1] === 'back') nav.push('back');
    };
    take();
    window.addEventListener('hashchange', take);
    return () => window.removeEventListener('hashchange', take);
  }, [nav]);

  // Escape closes the top layer, where there is a keyboard
  useEffect(() => {
    const on = (e) => { if (e.key === 'Escape' && nav.stack.length) { e.preventDefault(); nav.back(); } };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [nav]);

  const cls = `nvlead home${mob ? ' mob' : ''}${wide ? ' wide' : ''}`;
  const layer = (name) => nav.stack.includes(name);
  const zOf = (name) => 73 + Math.max(0, nav.stack.indexOf(name));

  if (!g) {
    const demo = !S.connected && !data.fixture;
    return (
      <div className={cls} data-screen-label="Leader">
        {data.ready && (demo || data.error) ? (
          <div className="scr">
            <div className="cap ink small"><span className="strand">Leader</span><h3 className="hl disp">{demo ? 'Demo data' : 'The Leader could not be read'}</h3></div>
            <div className="bd plain">
              {demo ? (
                <div><p>The Leader reads your focus and your tries from your Mac.</p><small>In demo there is nothing of yours to show, so nothing is invented here.</small></div>
              ) : (
                <div>
                  <p>{data.error === 'none' ? 'Offline. Requires Mac connection.' : data.error}</p>
                  <small>Nothing you have done was lost. It shows here once your Mac answers.</small>
                  <div className="acts" style={{ marginTop: '18px' }}><button className="btn pri" type="button" onClick={() => data.load()}>Try again</button></div>
                </div>
              )}
            </div>
          </div>
        ) : <HomeSkeleton />}
      </div>
    );
  }

  // the first time: how the Leader works, then the proposal on Home
  const startFirst = async () => {
    if (starting) return;
    setStarting(true); setStartErr(null);
    try { await data.write('guide-seen', {}, (x) => ({ ...x, guideSeen: true })); } catch (e) { setStartErr(e?.message || String(e)); } finally { setStarting(false); }
  };
  if (!g.guideSeen) {
    return (
      <div className={cls} data-screen-label="Leader">
        <div className="scr"><GuideBody onStart={startFirst} starting={starting} err={startErr} /></div>
      </div>
    );
  }

  const activeFocus = !!(g.focus && !g.focus.done);
  return (
    <div className={cls} data-screen-label="Leader">
      <LeaderHome data={data} nav={nav} mob={mob} wide={wide} onRehearse={() => nav.push('rehearse')} />
      <Page open={layer('guide')} label="How the Leader works" z={zOf('guide')} mob={mob} wide={wide} onBack={nav.back}>
        <GuideBody onStart={activeFocus ? null : nav.back} />
      </Page>
      <Page open={layer('rehearse')} label="Rehearse" z={zOf('rehearse')} mob={mob} wide={wide} onBack={nav.back}>
        <RehearseBody data={data} onDone={nav.back} onPage={nav.push} mob={mob} wide={wide} />
      </Page>
      <Page open={layer('back')} label="Look back" z={zOf('back')} mob={mob} wide={wide} onBack={nav.back}>
        <LookBackBody data={data} open={layer('back')} />
      </Page>
      <Page open={layer('work')} label="What I know about work" z={zOf('work')} mob={mob} wide={wide} onBack={nav.back}>
        <WorkBody data={data} />
      </Page>
    </div>
  );
}
