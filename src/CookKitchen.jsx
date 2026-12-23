import { useEffect, useMemo, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';
import { GlassButton } from './GlassButton.jsx';
import { GlassSheet } from './GlassSheet.jsx';
import { Glyph } from './Glyph.jsx';
import { NumberRoll } from './NumberRoll.jsx';
import { CookStrip } from './CookStrip.jsx';
import { Tubs } from './Tubs.jsx';
import { cookView } from './cookSession.js';
import { batchTotals, checkCooked, mealOf, netWeight, portionLines, macrosOf, shown, yieldWords, lineCounts } from './batchMath.js';
import { haptic } from './haptics.js';
import { primeSfx, previewSfx, sfxEnabled } from './sfx.js';
import './chefCoach.css';
import './cook.css';

// COOKING (mockup 148, his yes 23 Dec 2026). A to D are several recipes in one cook,
// 1 to 7 one pot. Everything drawn is v.kitchen (src/vals/valsKitchen.js); the sums
// are src/batchMath.js, so what he reads while he types is what will be saved.

const NO_RING = {};
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('en-AU');
const hm = (m) => (m >= 60 ? <>{Math.floor(m / 60)}<small>h</small>{m % 60 ? <>{m % 60}<small>min</small></> : null}</> : <>{m}<small>min</small></>);
const hmText = (m) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const clock = (ms) => new Date(ms).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[ap]m$/i, '');
const Let = ({ d, sm }) => <span className={`nv-ck-let${sm ? ' sm' : ''}`} style={{ '--s': `rgb(${d.hue})` }} aria-hidden="true">{d.letter}</span>;

function Main({ children, onClick, disabled, busy, tone = '' }) {
  return <Interactive as="button" type="button" className={`nv-ck-main ${tone}`} onClick={disabled || busy ? undefined : onClick} disabled={disabled || busy} haptic="commit" focusStyle={NO_RING}>{children}</Interactive>;
}
const Foot = ({ children }) => <div className="nv-ck-foot">{children}</div>;
const Pill = ({ on, onClick, children, label }) => <Interactive as="button" type="button" className={`nv-cc-pill${on ? ' on' : ''}`} onClick={onClick} haptic="tick" focusStyle={NO_RING} aria-label={label}>{children}</Interactive>;

/* --------------------------------------------------- A and B: the picker -- */

const KIT = [['ring', 'ring', 'rings', 1, 6], ['oven', 'oven', 'oven', 0, 1], ['airfryer', 'air fryer', 'air fryers', 0, 2], ['microwave', 'microwave', 'microwave', 0, 1], ['slowcooker', 'slow cooker', 'slow cooker', 0, 1]];

function Pick({ p }) {
  const [kitOpen, setKitOpen] = useState(null);
  const plan = p.plan;
  const times = p.view === 'times' && plan;
  // only the kit these dishes use: the rest is nobody's question tonight
  const used = new Set((plan?.rows || []).flatMap((r) => r.uses || []).filter((u) => u !== 'microwave'));
  // when it would be done if he began now, kept honest while he looks at it
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 20_000); return () => clearInterval(t); }, []);
  return (
    <GlassSheet label={times ? 'Check the times' : 'Cook together'} title={times ? 'Check the times' : 'Cook together'} tall onBack={times ? p.back : null} originEl={null} onClose={p.close}>
      {times ? <Times p={p} plan={plan} /> : (
        <div className="nv-ck-body">
          <div className="nv-cc-box">
            {p.dishes.map((d) => (
              <Interactive key={d.id} as="div" className="nv-ck-dr" onClick={d.remove} haptic="tick" focusStyle={NO_RING} role="checkbox" aria-checked="true" aria-label={`${d.title}, ${d.sub}. Tap to leave it out`}>
                <Let d={d} /><p>{d.title}<small>{d.sub}</small></p><em>{d.mins ? `${d.mins} min` : ''}</em><span className="t"><Glyph n="check" /></span>
              </Interactive>
            ))}
            {!p.add.on && p.dishes.length < 6 && <Interactive as="div" className="nv-ck-dr add" onClick={p.add.open} haptic="tick" focusStyle={NO_RING}><span className="nv-ck-let plus"><Glyph n="plus" /></span><p>Add another recipe</p></Interactive>}
          </div>
          {p.add.on && (
            <div className="nv-cc-in nv-ck-add">
              <label className="nv-ck-find"><Glyph n="search" size={16} /><input type="search" value={p.add.q} onChange={(e) => p.add.set(e.target.value)} placeholder="Find a recipe" aria-label="Find a recipe to cook" autoComplete="off" /></label>
              <div className="nv-cc-box">
                {p.add.list.map((r) => <Interactive key={r.id} as="div" className="nv-ck-dr pick" onClick={r.add} haptic="tick" focusStyle={NO_RING}><p>{r.title}{r.sub && <small>{r.sub}</small>}</p><span className="plus"><Glyph n="plus" size={17} /></span></Interactive>)}
                {!p.add.list.length && <p className="nv-cc-cap" style={{ padding: '14px 0' }}>{p.add.q ? `No recipe called “${p.add.q}” with its ingredients written down.` : 'Every recipe with ingredients is already picked.'}</p>}
                {p.add.more > 0 && <Interactive as="div" className="nv-ck-dr add" onClick={p.add.all} haptic="tick" focusStyle={NO_RING}><p>Show all {p.add.more}</p></Interactive>}
              </div>
            </div>
          )}
          {p.loading && !plan && (
            <div className="nv-ck-card" aria-live="polite"><p className="nv-cc-serif" style={{ fontSize: 21 }}>Working out the quickest order.</p><span className="nv-ck-wait" aria-hidden="true"><i /><i /><i /><i /></span><p className="nv-cc-cap">A recipe is read once, the first time you cook it this way. It takes about fifteen seconds.</p></div>
          )}
          {p.error && <div className="nv-ck-card"><p className="nv-cc-cap"><b>{p.error}</b></p><Pill onClick={p.retry}>Try again</Pill></div>}
          {plan && (
            <>
              <div className={`nv-ck-card nv-cc-in${p.loading ? ' stale' : ''}`} key={plan.mins}>
                <div className="nv-ck-tm"><b>{hm(plan.mins)}</b>{plan.dishes.length > 1 && <span>one after another<br />{hmText(plan.apart)}</span>}</div>
                <CookStrip rows={plan.rows} dishes={plan.dishes} mins={plan.mins} />
                <p className="nv-cc-cap"><b>Thick is you, thin is cooking by itself.</b> {plan.best ? (plan.free <= 2 ? 'Your hands are busy the whole way, so no order is quicker than this.' : 'No order is quicker than this.') : 'This is the quickest order I found.'}</p>
              </div>
              {plan.notes.map((n) => <p key={n} className="nv-cc-cap" style={{ padding: '0 4px' }}>{n}</p>)}
            </>
          )}
          {p.kit && p.dishes.length > 0 && (
            <div className="nv-ck-kit">
              {KIT.filter(([k]) => k === 'ring' || used.has(k)).map(([k, one, many]) => <Pill key={k} on={kitOpen === k} onClick={() => setKitOpen(kitOpen === k ? null : k)} label={`Your kitchen: ${p.kit[k]} ${many}. Change it`}>{k === 'ring' || (k !== 'oven' && p.kit[k] > 1) ? `${p.kit[k]} ` : p.kit[k] ? '' : 'No '}{p.kit[k] === 1 || (k !== 'ring' && k !== 'airfryer') ? (k === 'ring' ? one : one[0].toUpperCase() + one.slice(1)) : many}</Pill>)}
              {plan && <Pill onClick={p.times}>Check the times</Pill>}
              {kitOpen && KIT.filter(([k]) => k === kitOpen).map(([k, , many, lo, hi]) => (
                <div key={k} className="nv-ck-kitrow nv-cc-in"><span>How many {many}?</span><GlassButton glyph="minus" size={40} label="One fewer" onClick={() => p.setKit({ [k]: Math.max(lo, (k === 'oven' ? Math.min(1, p.kit[k]) : p.kit[k]) - 1) })} /><b>{k === 'oven' ? Math.min(1, p.kit[k]) : p.kit[k]}</b><GlassButton glyph="plus" size={40} label="One more" onClick={() => p.setKit({ [k]: k === 'oven' ? 2 : Math.min(hi, p.kit[k] + 1) })} /></div>
              ))}
            </div>
          )}
          <Foot><Main tone="am" onClick={p.start} disabled={!plan || p.loading} busy={p.starting}>{p.starting ? 'Starting' : plan ? `Start, done about ${clock(now + plan.mins * 60_000)}` : 'Start'}</Main></Foot>
        </div>
      )}
    </GlassSheet>
  );
}

const FROM = { recipe: ['n', 'the recipe says so'], guess: ['g', 'Nova’s guess'], yours: ['', 'your own time'], set: ['', 'you set it'] };
function Times({ p, plan }) {
  return (
    <div className="nv-ck-body">
      {plan.dishes.map((d) => {
        const steps = plan.steps[d.id] || [], on = p.opened === d.id;
        return (
          <section key={d.id} className="nv-ck-dish">
            <Interactive as="div" className="nv-ck-dh" onClick={() => p.openDish(d.id)} haptic="tick" focusStyle={NO_RING} aria-expanded={on}><Let d={d} sm /><b className={on ? 'on' : ''}>{d.title}</b>{!on && <span>{steps.length} steps</span>}</Interactive>
            {on && <div className="nv-cc-box nv-cc-in">{steps.map((s) => (
              <div key={s.id} className="nv-ck-ln"><p>{s.say}{s.lots ? `, ${s.lots} pans` : ''}<small className={FROM[s.from]?.[0]}><i />{FROM[s.from]?.[1]} · {s.hands <= 0 ? 'nothing to do' : s.hands >= s.mins ? 'you throughout' : s.mind ? `you for ${s.hands}, then stir` : `you for ${s.hands}`}</small></p>
                <Num value={s.mins} unit="min" label={`${s.say}, minutes`} onSet={(m) => p.setTime(d.id, s.id, Math.max(1, Math.round(m)))} /></div>
            ))}</div>}
          </section>
        );
      })}
      <p className="nv-cc-cap">Change one and the order is worked out again. Each time you cook, Nova keeps how long it really took you.</p>
      <Foot><Main tone="am" onClick={p.back} busy={p.loading}>{p.loading ? 'Working it out' : 'Use these'}</Main></Foot>
    </div>
  );
}

/** A figure he can type over. It is his the moment he leaves the box. */
function Num({ value, unit, label, onSet, live = false }) {
  const [t, setT] = useState(null);
  const put = (x) => { const n = Number(String(x).replace(/,/g, '')); if (Number.isFinite(n) && n >= 0 && String(x).trim() !== '' && n !== value) onSet(n); };
  return (
    <label className={`nv-ck-w${t != null ? ' ed' : ''}`}>
      <input inputMode="decimal" aria-label={label} value={t ?? (value == null ? '' : fmt(value))} placeholder="0" size={Math.max(2, String(t ?? fmt(value ?? 0)).length)}
        onFocus={(e) => { setT(value == null ? '' : String(value)); const el = e.target; requestAnimationFrame(() => el.select?.()); }}
        onChange={(e) => { setT(e.target.value); if (live) put(e.target.value); }} onBlur={() => { if (t != null) put(t); setT(null); }} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} />
      <small>{unit}</small>
    </label>
  );
}

/* --------------------------------------------------------- C: cooking it -- */

function useAwake() {
  useEffect(() => {
    let lock = null, on = true;
    const get = async () => { try { if (on && document.visibilityState === 'visible' && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch { /* the phone may say no; nothing else depends on it */ } };
    get(); document.addEventListener('visibilitychange', get);
    return () => { on = false; document.removeEventListener('visibilitychange', get); try { lock?.release(); } catch { /* gone with the page */ } };
  }, []);
}

function Live({ k }) {
  const s = k.session;
  const [now, setNow] = useState(() => Date.now());
  const [menu, setMenu] = useState(false);
  const [counts, setCounts] = useState({});
  useAwake();
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const at = Math.max(now, s.startedAt, ...Object.values(s.began));
  const v = useMemo(() => cookView(s, at), [s, at]);
  const dish = (r) => s.recipes.find((d) => d.r === r);
  const act = k.act;
  // a wait that is over, or a rest that has begun, moves on by itself
  useEffect(() => { act('tick'); }, [now]); // eslint-disable-line react-hooks/exhaustive-deps
  // something has just finished by itself: felt, heard, and said if he has the speaker on
  const heard = useRef(null);
  useEffect(() => {
    const ids = v.off.map((x) => x.id);
    if (heard.current) {
      const fresh = v.off.filter((x) => !heard.current.has(x.id));
      if (fresh.length) { haptic('commit'); if (k.speak) k.say(fresh.map((x) => x.text).join(' ')); else if (sfxEnabled()) previewSfx(); }
    }
    heard.current = new Set([...(heard.current || []), ...ids]);
  }, [v.off]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = v.turn;
  const show = r || v.wait?.row || null;
  const weigh = r?.split === 'weigh' && r.recipeId && !s.weighed[r.recipeId];
  const ask = s.recipes.filter((d) => !d.makes && !s.weighed[d.id]);
  const done = () => { primeSfx(); if (weigh) k.weigh(r.recipeId); else act('done'); };
  const key = v.done ? 'done' : r ? r.id : `wait-${v.wait?.row.id}`;
  return (
    <div className="nv-ck-live" role="dialog" aria-modal="true" aria-label="Cooking" data-edge-page="" data-sheet="off">
      <div className="nv-ck-top">
        <span className="nv-ck-x" data-edge-close=""><GlassButton glyph="x" size={38} label="Leave it cooking and go back" onClick={k.close} /></span>
        <Interactive as="button" type="button" className="nv-ck-end" onClick={() => setMenu(!menu)} haptic="tick" focusStyle={NO_RING} aria-expanded={menu}>{v.done ? 'All done' : `Done at ${clock(v.finishAt)}`}</Interactive>
        <Interactive as="button" type="button" className={`nv-ck-spk${k.speak ? ' on' : ''}`} onClick={k.speakToggle} haptic="tick" focusStyle={NO_RING} aria-pressed={k.speak} aria-label="Read each step out loud"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h3l4.5 3.5v-11L7 10zM15 9.5a3.5 3.5 0 0 1 0 5M17.8 7a7 7 0 0 1 0 10" />{!k.speak && <path d="M4 4l16 16" />}</svg></Interactive>
      </div>
      {menu && <div className="nv-ck-menu nv-cc-in"><Pill onClick={k.stop}>Stop cooking</Pill><span className="nv-cc-cap">Nothing goes in the fridge. You can undo it.</span></div>}
      <CookStrip rows={s.rows} dishes={s.recipes} mins={s.plan.mins} place={v.place} />
      <div className="nv-ck-stp" key={key} aria-live="polite">
        {v.done ? (
          <><p className="sn">{s.recipes.length === 1 ? 'That’s it.' : s.recipes.length === 2 ? 'That’s both.' : `That’s all ${['', '', '', 'three', 'four', 'five', 'six'][s.recipes.length]}.`}</p>
            {ask.length > 0 && <div className="nv-ck-ask">{ask.map((d) => <div key={d.id} className="nv-ck-kitrow"><span>How many {d.word || 'meals'} of {d.title}?</span><GlassButton glyph="minus" size={40} label="One fewer" onClick={() => setCounts((c) => ({ ...c, [d.id]: Math.max(0, (c[d.id] ?? 4) - 1) }))} /><b>{counts[d.id] ?? 4}</b><GlassButton glyph="plus" size={40} label="One more" onClick={() => setCounts((c) => ({ ...c, [d.id]: (c[d.id] ?? 4) + 1 }))} /></div>)}</div>}</>
        ) : show && (
          <>
            <div className="hdx"><Let d={dish(show.for[0])} sm /><span className="nm">{show.for.map((x) => dish(x)?.title).join(' and ')}</span><span>{r ? `${v.mins} min${v.then ? `, then ${v.then}` : ''}` : `in ${v.wait.mins} min`}</span></div>
            <p className="sn">{r ? show.say : 'Nothing to do yet.'}</p>
            <p className="sd">{r ? show.tell : `Next is “${show.say.toLowerCase()}”, in about ${v.wait.mins} minute${v.wait.mins === 1 ? '' : 's'}.`}</p>
          </>
        )}
      </div>
      <div className="nv-ck-rings">
        {v.on.slice(0, 4).map((x) => (
          <Interactive key={x.id} as="button" type="button" className="nv-ck-ring" onClick={() => act('more', { id: x.id, mins: 2 })} haptic="tick" focusStyle={NO_RING} aria-label={`${x.short}, ${x.left} minutes left${x.mind ? ', give it a stir' : ''}. Tap for two more minutes`}>
            <span><svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="26" className="tr" /><circle cx="30" cy="30" r="26" className="f" style={{ stroke: `rgb(${dish(x.r)?.hue})`, strokeDashoffset: 163.4 * (1 - x.share) }} /></svg><NumberRoll value={x.left} /></span>{x.short}{x.mind && <small>stir it</small>}
          </Interactive>
        ))}
      </div>
      <div className="nv-ck-off" aria-live="assertive">{v.off.map((x) => <p key={x.id} className="nv-cc-in"><Glyph n="check" />{x.text}</p>)}</div>
      {!v.done && v.next && <div className="nv-ck-nx">Next <Let d={dish(v.next.for[0])} sm /><b>{v.next.say}</b></div>}
      <div className="nv-ck-act">
        {v.done ? <Main tone="go big" onClick={() => k.finish(Object.fromEntries(ask.map((d) => [d.id, counts[d.id] ?? 4])))} busy={k.finishing}>{k.finishing ? 'Putting it away' : 'See what you made'}</Main> : (
          <div className="pair">
            <Main tone="go big" onClick={done} disabled={!r}>{weigh ? 'Weigh the pot' : r ? 'Done' : `Wait ${v.wait?.mins || 1} min`}</Main>
            <Interactive as="button" type="button" className="nv-ck-z" onClick={r ? () => act('more') : undefined} disabled={!r} haptic="tick" focusStyle={NO_RING}>5 more min</Interactive>
          </div>
        )}
        <Interactive as="button" type="button" className="nv-ck-lk" onClick={v.canBack ? () => act('back') : undefined} disabled={!v.canBack} haptic="tick" focusStyle={NO_RING}>Back a step</Interactive>
      </div>
    </div>
  );
}

/* -------------------------------------------------------- 1 to 3 and 7 -- */

function Steps3({ at, names }) {
  return (
    <div className="nv-ck-t3" style={{ '--p': `${(at / (names.length - 1)) * 100}%`, '--c': names.length }}>
      {names.map((n, i) => <span key={n} className={i < at ? 'dn' : i === at ? 'on' : ''}><i>{i < at ? <Glyph n="check" size={12} stroke={3} /> : i + 1}</i>{n}</span>)}
    </div>
  );
}
function Four({ m }) {
  return <div className="nv-ck-four"><div><b style={{ color: 'var(--nv-cy)' }}><NumberRoll value={m.p} /></b><span>protein</span></div><div><b><NumberRoll value={m.c} /></b><span>carbs</span></div><div><b><NumberRoll value={m.f} /></b><span>fat</span></div><div><b style={{ color: 'var(--nv-good)' }}><NumberRoll value={m.kcal} /></b><span>kcal</span></div></div>;
}
const note = (l) => (!lineCounts(l) ? ['w', l.grams ? 'no figures, so not counted' : 'needs a weight'] : l.was != null && Number(l.grams) !== Number(l.was) ? ['g', `you changed it from ${fmt(l.was)}`] : l.from === 'product' ? ['', 'your label'] : l.guessed ? ['g', 'Nova’s guess, tap to check'] : l.sourced ? ['n', 'food database'] : ['g', 'Nova’s estimate']);

function Goes({ b }) {
  const [spice, setSpice] = useState(false);
  const [text, setText] = useState('');
  const t = batchTotals(b.lines);
  const small = b.lines.filter((l) => l.seasoning), main = b.lines.filter((l) => !l.seasoning);
  const row = (l) => { const [c, w] = note(l); return <div key={l.id} className="nv-ck-ln"><p>{l.name}<small className={c}><i />{w}</small></p><Num value={l.grams} unit="g" label={`${l.name}, grams`} onSet={(g) => b.line(l.id, g)} live /></div>; };
  return (
    <>
      <div className="nv-cc-box">
        {main.map(row)}
        {small.length > 0 && <Interactive as="div" className="nv-ck-ln tap" onClick={() => setSpice(!spice)} haptic="tick" focusStyle={NO_RING} aria-expanded={spice}><p>{small.length} seasoning{small.length === 1 ? '' : 's'}<small>{fmt(small.reduce((n, l) => n + (Number(l.grams) || 0), 0))} g in all</small></p><Glyph n="right" size={14} style={{ transform: spice ? 'rotate(90deg)' : 'none', transition: 'transform .2s ease-out' }} /></Interactive>}
        {spice && small.map(row)}
        {b.adding ? (
          <form className="nv-ck-ln add" onSubmit={(e) => { e.preventDefault(); b.addLine(text); setText(''); }}><input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="150 g peas" aria-label="What else went in, with its weight" /><Pill onClick={() => { b.addLine(text); setText(''); }}>{b.addBusy ? 'Reading' : 'Add'}</Pill></form>
        ) : <Interactive as="div" className="nv-ck-ln tap one" onClick={() => b.patch({ adding: true })} haptic="tick" focusStyle={NO_RING}><p className="cy">Add something</p></Interactive>}
      </div>
      <Foot>
        <div className="nv-ck-sum"><div><b><NumberRoll value={Math.round(t.rawG)} /></b><span>g going in</span></div><div><b><NumberRoll value={Math.round(t.p)} /></b><span>g protein</span></div><div><b><NumberRoll value={Math.round(t.kcal)} /></b><span>kcal</span></div></div>
        <Main tone="am" onClick={() => b.patch({ stage: 'pot' })} disabled={!b.lines.some(lineCounts)}>It’s cooked, weigh it</Main>
        <Interactive as="button" type="button" className="nv-ck-lk" onClick={() => b.patch({ stage: 'count' })} haptic="tick" focusStyle={NO_RING}>It makes pieces: count them</Interactive>
      </Foot>
    </>
  );
}

function Pot({ b }) {
  const [fresh, setFresh] = useState(null);
  const [typing, setTyping] = useState(!b.readings[0]);
  const read = b.readings.reduce((n, x) => n + (Number(x) || 0), 0), goes = b.readings.filter((x) => Number(x) > 0).length;
  const potG = b.zeroed ? 0 : (b.pot?.grams || 0) * goes;
  const net = netWeight(b.zeroed ? { net: read } : { gross: read, pot: potG });
  const t = batchTotals(b.lines), check = read > 0 ? (net == null ? { bad: true, text: 'The pot weighs more than the reading, so there is no food on the scale. Check both.' } : checkCooked(b.lines, net)) : null;
  // the dial fills toward what it should be near: what went in, and half as much again
  const share = Math.max(0, Math.min(1, (net || 0) / Math.max(1, t.rawG * 1.35)));
  const set = (i, x) => b.patch({ readings: b.readings.map((y, k) => (k === i ? x.replace(/[^\d.]/g, '') : y)) });
  return (
    <>
      {/* he types the reading; what it says once he has is the food, the pot taken off */}
      <div className="nv-ck-scale">
        <svg className="dial" viewBox="0 0 262 262" aria-hidden="true"><circle cx="131" cy="131" r="122" className="tr" /><circle cx="131" cy="131" r="122" className="f" style={{ strokeDasharray: `${575 * share} 800`, opacity: share > 0 ? 1 : 0 }} /></svg>
        <label><input inputMode="decimal" autoFocus={!b.readings[0]} value={typing || net == null ? b.readings[0] : fmt(net)} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} onChange={(e) => set(0, e.target.value)} placeholder="0" aria-label={b.zeroed ? 'Weight of the food, grams' : 'Reading on the scale, grams'} style={{ width: `${Math.max(1, String(typing || net == null ? b.readings[0] : fmt(net)).length || 1) * 0.56 + 0.12}em` }} /><small>g</small></label>
        <span>{typing || net == null ? (b.zeroed ? 'of food' : 'on the scale') : 'of food in the pot'}</span>
      </div>
      <div className="nv-ck-math" aria-live="polite">{net != null && !b.zeroed && potG > 0 ? <><span>{fmt(read)} on the scale</span><span>−</span><span>{fmt(potG)} pot</span></> : <span>{b.zeroed ? 'Just the food, the scale zeroed with the pot on it' : b.pot ? 'Leave the food in the pot' : 'Leave the food in the pot, and say which pot it is'}</span>}</div>
      {b.readings.length > 1 ? <div className="nv-ck-kitrow"><span>The second go</span><Num value={Number(b.readings[1]) || null} unit="g" label="The second reading, grams" onSet={(g) => set(1, String(g))} live /></div>
        : <Interactive as="button" type="button" className="nv-ck-lk" onClick={() => b.patch({ readings: [b.readings[0], ''] })} haptic="tick" focusStyle={NO_RING}>Too heavy for your scale? Weigh it in two goes</Interactive>}
      <div className="nv-ck-seg" role="radiogroup" aria-label="How it is weighed">{[[false, 'Pot on the scale'], [true, 'Zeroed first']].map(([z, w]) => <Interactive key={w} as="button" type="button" role="radio" aria-checked={b.zeroed === z} className={b.zeroed === z ? 'on' : ''} onClick={() => b.patch({ zeroed: z })} haptic="tick" focusStyle={NO_RING}>{w}</Interactive>)}</div>
      {!b.zeroed && (
        <div className="nv-ck-pots">
          {b.pots.map((p) => <Interactive key={p.name} as="button" type="button" className={b.pot?.name === p.name ? 'on' : ''} onClick={() => { setFresh(null); b.patch({ pot: p }); }} haptic="tick" focusStyle={NO_RING}>{p.name}<small>{fmt(p.grams)} g</small></Interactive>)}
          <Interactive as="button" type="button" className={`new${fresh ? ' on' : ''}`} onClick={() => setFresh({ name: '', grams: '' })} haptic="tick" focusStyle={NO_RING}>New pot<small>weigh it once</small></Interactive>
        </div>
      )}
      {fresh && !b.zeroed && <div className="nv-ck-newpot nv-cc-in"><input value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} placeholder="Big pot" aria-label="What to call the pot" /><input inputMode="decimal" value={fresh.grams} onChange={(e) => setFresh({ ...fresh, grams: e.target.value.replace(/\D/g, '') })} placeholder="empty, g" aria-label="What it weighs empty, grams" /><Pill onClick={() => { if (fresh.name.trim() && Number(fresh.grams) > 0) { b.patch({ pot: { name: fresh.name.trim(), grams: Number(fresh.grams) }, pots: [{ name: fresh.name.trim(), grams: Number(fresh.grams) }, ...b.pots.filter((p) => p.name !== fresh.name.trim())] }); setFresh(null); } }}>Use it</Pill></div>}
      <p className={`nv-cc-cap${check?.bad ? ' bad' : ''}`} aria-live="polite">{check ? check.text : net ? `Raw it was ${fmt(t.rawG)} g. It ${yieldWords(t.rawG, net)}, so this looks right.` : `${fmt(t.rawG)} g went in raw.`}</p>
      {b.error && <p className="nv-cc-cap bad" role="alert">{b.error}</p>}
      <Foot><Main tone="am" onClick={() => b.patch({ stage: 'meals', net, meals: b.fit?.meals || b.meals || b.makes || 6 })} disabled={!net || !!check?.bad}>Split it into meals</Main></Foot>
    </>
  );
}

function Split({ b, counted }) {
  const t = batchTotals(b.lines);
  const pot = { lines: b.lines, cookedG: counted ? t.rawG : b.net, counted };
  const n = Math.max(1, b.meals || 1), m = mealOf(pot, n);
  const set = (x) => b.patch({ meals: Math.max(1, Math.min(60, x)), split: true });
  const chips = counted ? [] : [b.fit && [b.fit.meals, 'the biggest that fits'], b.makes && b.makes !== b.fit?.meals && [b.makes, 'as the recipe says']].filter(Boolean);
  const day = b.day, swap = day && m ? day.segments.map((s) => (s.slot === day.slot ? { ...s, kcal: m.macros.kcal } : s)) : null;
  const total = swap ? swap.reduce((x, s) => x + s.kcal, 0) : 0, past = swap ? Math.round(total - day.target) : 0;
  const top = swap ? Math.max(day.target * 1.12, total, day.segments.reduce((x, s) => x + s.kcal, 0)) : 1;
  return (
    <>
      {b.split || counted ? (
        <>
          <div className="nv-ck-step"><GlassButton glyph="minus" size={54} label="One fewer" onClick={() => set(n - 1)} /><b><NumberRoll value={n} /><small>{counted ? b.pieces || 'pieces' : `meals of ${fmt(m?.grams)} g`}</small></b><GlassButton glyph="plus" size={54} label="One more" onClick={() => set(n + 1)} /></div>
          <Tubs n={n} />
          <div className="nv-ck-card tight">{m && <Four m={m.macros} />}
            {swap && <><hr /><div className="nv-ck-dl">A training day with one in it<b className={past > 75 ? 'over' : ''}>{past > 75 ? `${fmt(past)} over` : past > 10 ? `${fmt(past)} past, close enough` : past >= -10 ? 'right on it' : `${fmt(-past)} to spare`}</b></div>
              <div className="nv-cc-db" role="img" aria-label={`${fmt(total)} of ${fmt(day.target)} calories`}>{swap.map((s) => <u key={s.slot} className={s.est ? 'est' : ''} style={{ '--s': s.hue || undefined, width: `${(s.kcal / top) * 100}%` }} />)}<span className="tg" style={{ left: `${(day.target / top) * 100}%` }} /></div></>}
          </div>
        </>
      ) : <div className="nv-ck-card"><p className="nv-cc-serif" style={{ fontSize: 22 }}>Weigh each plate as you serve it.</p><p className="nv-cc-cap">{fmt(macrosOf(pot, 100).kcal)} kcal and {(Math.round(macrosOf(pot, 100).p * 10) / 10)} g protein in every 100 g.</p></div>}
      {counted ? (
        <><p className="nv-cc-cap">No scale needed. Burgers, muffins and burritos come in pieces, so what went in is shared out evenly.</p><Interactive as="button" type="button" className="nv-ck-opt" onClick={() => b.patch({ stage: 'pot' })} haptic="tick" focusStyle={NO_RING}>Weigh it instead<small>for a pot or a tray</small></Interactive></>
      ) : (
        <div className="nv-ck-chips">{chips.map(([x, w]) => <Interactive key={w} as="button" type="button" className={b.split && x === n ? 'on' : ''} onClick={() => set(x)} haptic="tick" focusStyle={NO_RING}>{x}<small>{w}</small></Interactive>)}<Interactive as="button" type="button" className={b.split ? '' : 'on'} onClick={() => b.patch({ split: !b.split })} haptic="tick" focusStyle={NO_RING}>Don’t split<small>weigh as you serve</small></Interactive></div>
      )}
      {b.error && <p className="nv-cc-cap bad" role="alert">{b.error}</p>}
      <Foot><Main tone="am" onClick={() => b.save({ counted })} busy={b.saving}>{b.saving ? 'Saving' : counted ? 'Put them in the fridge' : 'Put it in the fridge'}</Main></Foot>
    </>
  );
}

function Batch({ b }) {
  const back = b.stage === 'pot' ? () => b.patch({ stage: 'in' }) : b.stage === 'meals' ? () => b.patch({ stage: 'pot' }) : b.stage === 'count' ? () => b.patch({ stage: 'in' }) : null;
  const names = b.stage === 'count' ? ['What goes in', 'How many'] : ['What goes in', 'The pot', 'The meals'];
  return (
    <GlassSheet label={b.title} title={b.title} tall onBack={back} originEl={null} onClose={b.close}>
      <div className="nv-ck-body">
        <Steps3 at={{ in: 0, pot: 1, count: 1, meals: 2 }[b.stage]} names={names} />
        {b.loading ? <><p className="nv-cc-cap">Looking up what went in. Only the first time for a recipe.</p><div className="nv-cc-box" aria-label="Loading what goes in">{[0, 1, 2, 3].map((i) => <div key={i} className="nv-ck-ln skl"><p><i /><i /></p><b /></div>)}</div></>
          : !b.lines.length ? <div className="nv-ck-card"><p className="nv-cc-cap"><b>{b.error || 'Nothing to weigh.'}</b></p><Pill onClick={b.retry}>Try again</Pill></div>
            : <div className="nv-ck-stage nv-cc-in" key={b.stage}>{b.stage === 'in' ? <Goes b={b} /> : b.stage === 'pot' ? <Pot b={b} /> : <Split b={b} counted={b.stage === 'count'} />}</div>}
      </div>
    </GlassSheet>
  );
}

/* ----------------------------------------------------------- 6: a portion -- */

function Portion({ p }) {
  const g = Number(p.grams) || 0, b = p.pot;
  const m = g > 0 ? shown(macrosOf(b, g)) : { p: 0, c: 0, f: 0, kcal: 0 };
  const day = new Date(b.cookedAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
  const over = g > b.left.grams * 1.1 + 20;
  return (
    <GlassSheet label={p.title} title={p.title} tall originEl={null} onClose={p.close}>
      <div className="nv-ck-body">
        <p className="nv-cc-cap" style={{ margin: '-6px 2px 0' }}>Cooked {day} · {b.counted ? '' : `${fmt(b.left.grams)} g left`}{b.left.meals != null ? `${b.counted ? '' : ', '}${b.left.meals} meal${b.left.meals === 1 ? '' : 's'}${b.counted ? ' left' : ''}` : ''}</p>
        {b.meal && <Tubs n={b.meal.meals} fridge={b.stock?.fridge} freezer={b.stock?.freezer} label={`${b.left.meals} of ${b.meal.meals} left`} />}
        {!b.counted && <>
          <div className="nv-ck-scale small"><label><input inputMode="decimal" autoFocus value={p.grams} onChange={(e) => p.patch({ grams: e.target.value.replace(/[^\d.]/g, '') })} placeholder="0" aria-label="What is on your plate, grams" style={{ width: `${Math.max(1, p.grams.length || 1) * 0.6 + 0.12}em` }} /><small>g</small></label><span>on your plate</span></div>
          <div className="nv-ck-card tight"><Four m={m} /></div>
        </>}
        {b.meal && <Interactive as="button" type="button" className="nv-ck-opt" onClick={() => p.log({ meals: 1 })} haptic="commit" focusStyle={NO_RING}>A whole meal<small>{b.meal.grams ? `${fmt(b.meal.grams)} g, or tick it in the rotation` : 'or tick it in the rotation'}</small></Interactive>}
        <Interactive as="div" className="nv-ck-ln tap one" onClick={() => p.patch({ other: !p.other })} haptic="tick" focusStyle={NO_RING} aria-expanded={!!p.other}><p style={{ fontWeight: 500 }}>Some went another way</p><span className="nv-cc-go">Shared, binned<Glyph n="right" style={{ transform: p.other ? 'rotate(90deg)' : 'none', transition: 'transform .2s ease-out' }} /></span></Interactive>
        {p.other && <div className="nv-ck-kit nv-cc-in">{[['shared', 'One shared'], ['binned', 'One binned'], ['the rest is gone', 'All of it is gone']].map(([why, w]) => <Pill key={why} onClick={() => p.took(why === 'the rest is gone' || !b.meal ? { grams: b.left.grams, why } : { meals: 1, why })}>{w}</Pill>)}</div>}
        {over && <p className="nv-cc-cap bad" role="alert">Only {fmt(b.left.grams)} g is left of it. Check the reading.</p>}
        {!b.counted && <Foot><Main tone="am" onClick={() => p.log({ grams: g })} disabled={!(g > 0) || over || !portionLines(b, g).length} busy={p.saving}>{p.saving ? 'Logging' : g > 0 ? `Log ${fmt(g)} g` : 'Log it'}</Main></Foot>}
      </div>
    </GlassSheet>
  );
}

export function CookKitchen({ k }) {
  return (
    <>
      {k.live && <Live k={k.live} />}
      {k.pick && <Pick p={k.pick} />}
      {k.batch && <Batch key={k.batch.recipeId} b={k.batch} />}
      {k.portion && <Portion key={k.portion.id} p={k.portion} />}
    </>
  );
}
