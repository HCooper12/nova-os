import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './journalRoom.css';
import { Interactive } from './Interactive.jsx';
import { WAYS, DOORS, SPANS, OPENERS, saidAt, anySaid, hintsFor, nameOf, composeEntry, readRoom, writeRoom } from './journalWays.js';

// THE WRITING ROOM (mockup 155): what brings him here, one question at a
// time, read back, saved. It keeps its own state, so a keystroke renders this
// page and nothing else, and stores every keystroke (src/journalWays.js).

const I = ({ d }) => <svg className="nv-jr-ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={d} /></svg>;
const X = 'M7 7l10 10M17 7 7 17';
const CHEV = 'm9.5 6 6 6-6 6';
const TICK = 'm5 12.5 4.5 4.5L19 7.5';
const Btn = ({ haptic: h = 'tick', ...p }) => <Interactive as="button" type="button" haptic={h} {...p} />;
const fresh = (way) => ({ ans: WAYS[way].steps.map(() => ''), qi: 0, opener: '', name: '', line: '' });

export function JournalRoom({ r }) {
  const [room, setRoom] = useState(readRoom);
  const [view, setView] = useState('ways');
  const [way, setWay] = useState('mind');
  const [spans, setSpans] = useState(false);
  const [help, setHelp] = useState(false);
  const [hint, setHint] = useState(0);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const [landed, setLanded] = useState(null);
  const box = useRef(null);
  const root = useRef(null);
  const live = useRef(true);
  const cur = room.all[way] || fresh(way);
  const steps = WAYS[way].steps;
  const qi = cur.qi;
  const said = saidAt(way, cur.ans, qi);
  const any = anySaid(way, cur.ans);
  const last = qi === steps.length - 1;

  // stored before it is drawn: an app closed on the next frame has it
  const roomRef = useRef(room);
  const change = (fn) => {
    const next = fn(roomRef.current);
    roomRef.current = next;
    writeRoom(next);
    setRoom(next);
  };
  const patch = (k, p) => change((s) => ({ ...s, all: { ...s.all, [k]: { ...(s.all[k] || fresh(k)), ...p } } }));

  const opener = (k) => {
    const list = OPENERS[k];
    if (k === 'deep') { const t = roomRef.current.turn; change((s) => ({ ...s, turn: t + 1 })); patch(k, { opener: list[t % list.length] }); return; }
    setAsking(true);
    r.askHost().catch(() => '').then((q) => {
      if (!live.current) return;
      setAsking(false);
      if (!roomRef.current.all[k]?.opener) patch(k, { opener: q || list[Math.floor(Math.random() * list.length)] });
    });
  };
  const start = (k, q = '') => {
    const had = roomRef.current.all[k];
    setWay(k); setView('ask'); setHelp(false); setErr('');
    if (had && anySaid(k, had.ans)) { if (q && q !== had.opener) r.toast('Your unfinished interview is still here. Save it, then start the new one.'); return; }
    patch(k, { ...fresh(k), opener: q });
    if (WAYS[k].opener && !q) opener(k);
  };
  useEffect(() => {
    live.current = true;
    if (r.begin) start(r.begin.way, r.begin.opener);
    const k = (e) => { if (e.key === 'Escape') r.close(); };
    window.addEventListener('keydown', k);
    return () => { live.current = false; window.removeEventListener('keydown', k); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // above the keyboard: iOS lays a fixed page out behind it
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const fit = () => {
      const el = root.current;
      if (!el) return;
      const up = window.innerHeight - vv.height > 120;
      el.classList.toggle('kb', up);
      el.style.height = up ? `${Math.round(vv.height)}px` : '';
      el.style.transform = up && vv.offsetTop ? `translateY(${Math.round(vv.offsetTop)}px)` : '';
    };
    fit();
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit);
    return () => { vv.removeEventListener('resize', fit); vv.removeEventListener('scroll', fit); };
  }, []);

  const to = (i) => { patch(way, { qi: i }); setHelp(false); setHint(0); };
  const next = () => { if (!last) to(qi + 1); else if (any) read(); else r.close(); };
  const read = () => {
    const c = roomRef.current.all[way];
    if (!c.name.trim()) patch(way, { name: autoName(c.ans) });
    setView('read');
  };
  // the name follows his first sentence until he changes it himself
  const autoName = (ans) => nameOf(steps.map((_, i) => saidAt(way, ans, i)).find(Boolean));
  const write = (t) => { const ans = [...cur.ans]; ans[qi] = t; patch(way, { ans, ...(cur.name === autoName(cur.ans) ? { name: '' } : {}) }); setHelp(false); };
  const begin = () => {
    const s = steps[qi][3].replace('…', ' ');
    write(s);
    requestAnimationFrame(() => { const b = box.current; if (b) { b.focus(); b.setSelectionRange(s.length, s.length); } });
  };
  const save = () => {
    const c = roomRef.current.all[way];
    const text = composeEntry({ way, ...c });
    if (!text) return;
    setErr(''); setLanded({ name: c.name || nameOf(text), journal: 'busy', notion: 'busy' }); setView('kept');
    // held for sending by the app before this page lets go of it
    const drop = () => change((s) => { const all = { ...s.all }; delete all[way]; return { ...s, all }; });
    r.save(text, { tag: WAYS[way].tag, prompt: WAYS[way].opener ? c.opener : null, promptFrom: way === 'host' ? 'host' : way === 'deep' ? 'deep' : null }, drop, (p) => { if (live.current) setLanded((l) => ({ ...l, ...p })); }, { way, words: c })
      .catch((e) => {
        change((s) => ({ ...s, all: { ...s.all, [way]: c } }));
        if (live.current) { setErr(e.message); setView('read'); } else r.toast(`Not saved: ${e.message}. Your words are under Help me write.`);
      });
  };

  const hints = said ? hintsFor(said) : [];
  const h = hints[hint % (hints.length || 1)];
  const question = steps[qi][1] || cur.opener;
  const page = (id, kids) => <section key={id} className={`nv-jw-s ${id}`} data-view={id}>{kids}</section>;

  return createPortal(
    <div ref={root} className="nv-jr nv-jw" role="dialog" aria-modal="true" aria-label="Help me write" data-edge-page="" data-sheet="off">
      <button type="button" className="nv-jw-edge" data-edge-close="" tabIndex={-1} aria-hidden="true" onClick={r.close} />
      {view === 'ways' && page('ways', <>
        <div className="nv-jw-top"><h2 className="nv-jw-q">What brings you here?</h2><Btn className="nv-jw-x" onClick={r.close} aria-label="Close"><I d={X} /></Btn></div>
        <div className="nv-jw-card nv-jw-ways">
          {DOORS.map((k) => (
            <Btn key={k} className="nv-jw-way" onClick={() => start(k)}>
              <span><b>{WAYS[k].label}</b><small>{room.all[k] && anySaid(k, room.all[k].ans) ? 'Unfinished. Carry on where you stopped' : WAYS[k].sub}</small></span><I d={CHEV} />
            </Btn>
          ))}
          <Btn className="nv-jw-way" aria-expanded={spans} onClick={() => setSpans(!spans)}><span><b>Looking back</b><small>On a week, a month or a year</small></span><I d={CHEV} /></Btn>
          <div className={`nv-jw-span${spans ? ' on' : ''}`} inert={!spans ? true : undefined}>{SPANS.map(([k, l]) => <Btn key={k} onClick={() => start(k)}>{l}</Btn>)}</div>
        </div>
        <div className="nv-jw-foot end"><Btn className="nv-jw-txt on" onClick={r.close}>I&apos;ll just write</Btn></div>
      </>)}

      {view === 'ask' && page('ask', <>
        <div className="nv-jw-top">
          <div className="nv-jw-thread">
            {steps.map((s, i) => (
              <span key={s[0]} className="nv-jw-leg">
                {i > 0 && <u className={i <= qi ? 'past' : ''} />}
                <Btn className={`${saidAt(way, cur.ans, i) ? 'done' : ''}${i === qi ? ' now' : ''}`} onClick={() => to(i)} aria-label={`Step ${i + 1}: ${s[0]}`} aria-current={i === qi ? 'step' : undefined}><i /></Btn>
              </span>
            ))}
          </div>
          <Btn className="nv-jw-x" onClick={r.close} aria-label="Close. Your words are kept"><I d={X} /></Btn>
        </div>
        <div className="nv-jw-swap" key={`${way}-${qi}-${question}`}>
          {question ? <h2 className="nv-jw-q">{question}</h2> : <div className="nv-jw-wait" role="status" aria-label={asking ? 'Thinking of a question' : 'Loading'}><span className="nv-jr-loadq" /><span className="nv-jr-loadq" style={{ width: '64%' }} /></div>}
          <p className="nv-jw-how">{steps[qi][2]}</p>
        </div>
        <textarea key={`${way}${qi}`} ref={box} className="nv-jw-box" value={cur.ans[qi]} onChange={(e) => write(e.target.value)} aria-label="Your answer" placeholder={way === 'host' ? 'Say it badly first.' : 'Write it badly first.'} autoCapitalize="sentences" autoCorrect="on" spellCheck />
        <div className={`nv-jw-help${help ? ' on' : ''}`} inert={!help ? true : undefined}><div className="nv-jw-card">
          {said && h ? <>
            <p className="hint" key={hint}>{h.word ? <>You wrote “<em>{h.word}</em>”. </> : null}{h.text}</p>
            <Btn className="more" onClick={() => setHint(hint + 1)}>Ask me something else</Btn>
          </> : <>
            <p>Finish this line, then keep going.</p>
            <Btn className="line" onClick={begin}>{steps[qi][3]}</Btn>
            <Btn className="more" onClick={next}>Not this one. Move on.</Btn>
          </>}
        </div></div>
        <div className="nv-jw-foot">
          <Btn className="nv-jw-pill" aria-expanded={help} onClick={() => setHelp(!help)}>{said ? 'Help me go on' : 'Help me start'}</Btn>
          <span className="sp" />
          <Btn className={`nv-jw-txt${any && !last ? ' on' : ''}`} onClick={read}>Finish here</Btn>
          <Btn className={`nv-jw-pill go${said || (last && any) ? '' : ' soft'}`} onClick={next}>{last ? (any ? 'Read it back' : 'Close') : said ? 'Next' : 'Skip'}</Btn>
        </div>
      </>)}

      {view === 'read' && page('read', <>
        <div className="nv-jw-top">
          <label className="nv-jw-name"><span>Its name. Change it if you like</span><textarea rows={2} value={cur.name} onChange={(e) => patch(way, { name: e.target.value.replace(/\n/g, ' ') })} /></label>
          <Btn className="nv-jw-x" onClick={() => setView('ask')} aria-label="Back to writing"><I d={X} /></Btn>
        </div>
        <div className="nv-jw-read">
          {cur.opener && WAYS[way].opener ? <p className="ask">{cur.opener}</p> : null}
          {steps.map((s, i) => { const t = saidAt(way, cur.ans, i); return t ? <div key={s[0]}><h3>{s[0]}</h3><p>{t}</p></div> : null; })}
        </div>
        {err ? <p className="nv-jw-err" role="alert">Not saved: {err}. Your words are still here.</p> : null}
        <label className="nv-jw-card nv-jw-keep"><span>Leave yourself a line for next time, if you like</span><input value={cur.line} onChange={(e) => patch(way, { line: e.target.value })} autoComplete="off" /></label>
        <div className="nv-jw-foot"><Btn className="nv-jw-pill" onClick={() => setView('ask')}>Keep writing</Btn><span className="sp" /><Btn className="nv-jw-pill go" haptic="commit" onClick={save}>Save</Btn></div>
      </>)}

      {view === 'kept' && landed && page('kept', <>
        <h2 className="nv-jw-q big" aria-live="polite">{landed.journal === 'busy' ? 'Saving it' : landed.journal === 'wait' ? 'It is kept.' : 'It is written.'}</h2>
        <ul className="nv-jw-places">
          <Place s={landed.journal} i={0} t="Your Journal" d={landed.journal === 'wait' ? 'On this phone until your Mac answers' : 'In Nova, private from the agents'} />
          <Place s={landed.journal} i={1} t="Obsidian" d={landed.journal === 'wait' ? 'As soon as your Mac answers' : "In today's page, with your headings"} />
          <Place s={landed.notion} i={2} t="Notion" d={landed.notion === 'off' ? 'Not connected' : landed.notion === 'wait' ? 'On its way. The entry shows a tick when it lands' : `Its own page, “${landed.name}”`} />
        </ul>
        <div className="nv-jw-foot end"><Btn className="nv-jw-pill go" onClick={r.close}>Done</Btn></div>
      </>)}
    </div>,
    document.body,
  );
}
// a tick is a place that has answered, never a place that was only asked
function Place({ s, i, t, d }) {
  return <li className={s === 'ok' ? 'in' : ''} style={{ '--i': i }}><span className="tk"><I d={TICK} /></span><span>{t}<small>{d}</small></span></li>;
}
