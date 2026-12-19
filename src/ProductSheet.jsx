import { useLayoutEffect, useRef, useState } from 'react';
import { Interactive } from './Interactive.jsx';

// THE PRODUCT SHEET (mockup 109, approved 1 Nov 2026: frames B and C; mockup
// 135, approved 8 Dec 2026: the product a line counts). One tap on an
// ingredient line, on the recipe or any version, opens it over the recipe (a
// 60% scrim, so the question stands alone). A line that counts his product
// opens ON it: his label photo, what was read per 100 g, what this line comes
// to, and where it counts (every recipe, or only this meal). A bare line asks
// which one he uses: his products that fit, then "Photograph a new label";
// Search and Type it in sit under it. Every number is code's
// (src/vals/valsRecipes.js productSheetOf, server/lib/products.js).

const KEYS = [['p', 'g protein', 'p'], ['c', 'g carbs', ''], ['f', 'g fat', ''], ['kcal', 'kcal', 'k']];

function Camera({ size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" fill="none" stroke="currentColor" strokeWidth={size > 20 ? 1.8 : 2} strokeLinejoin="round" /></svg>;
}
function Zoom() {
  return <svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm9.5 15.5-4.6-4.6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>;
}

function Row({ name, sub, onUse, busy }) {
  return (
    <Interactive as="button" type="button" className="nv-ps-row" onClick={busy ? undefined : onUse} haptic="tick" aria-label={`Use ${name}`}>
      <span className="nv-ps-rowtx"><span className="nv-ps-rowname">{name}</span><span className="nv-ps-rowsub">{sub}</span></span>
      <span className="nv-ps-use">Use</span>
    </Interactive>
  );
}

// the label photo, small; it opens full size from where it sits
function Thumb({ t }) {
  if (!t.has) {
    return <div className="nv-ps-nophoto" role="img" aria-label="No photo kept"><Camera size={22} />No photo kept</div>;
  }
  return (
    <Interactive as="button" type="button" className="nv-ps-thumb" haptic="tick" aria-label="See the label you photographed"
      onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); t.open({ left: r.left, top: r.top, width: r.width, height: r.height }); }}>
      {t.url ? <img src={t.url} alt="" /> : <span className="nv-ps-thumbwait" aria-hidden="true" />}
      <span className="nv-ps-zoom" aria-hidden="true"><Zoom /></span>
    </Interactive>
  );
}

// where it counts: one pill that slides (a spring), the sentence under it says so
function Seg({ seg, busy }) {
  return (
    <div className="nv-ps-scope">
      <div className="nv-ps-seg" data-on={seg.on} aria-busy={busy || undefined}>
        <span className="nv-ps-pill" aria-hidden="true" />
        <button type="button" aria-pressed={seg.on === 'all'} onClick={() => seg.set('all')}>Every recipe<small>{seg.allSub}</small></button>
        <button type="button" aria-pressed={seg.on === 'meal'} onClick={() => seg.set('meal')}>Only this meal{seg.mealSub !== null && <small>{seg.mealSub || 'and its versions'}</small>}</button>
      </div>
      <p className="nv-ps-why" aria-live="polite">{seg.why}</p>
    </div>
  );
}

function Act({ a, primary, busy }) {
  const cls = primary ? 'nv-ps-primary' : 'nv-ps-text';
  if (a.photo) {
    return (
      <label className={cls} aria-busy={busy || undefined}>
        <input type="file" accept="image/*" capture="environment" onChange={a.photo} style={{ display: 'none' }} />
        {primary && <Camera />}{a.label}
      </label>
    );
  }
  return <Interactive as="button" type="button" className={cls} onClick={busy ? undefined : a.run} haptic="tick">{a.label}</Interactive>;
}

function Current({ c, busy }) {
  return (
    <>
      <div className="nv-ps-card">
        <Thumb t={c.thumb} />
        <div className="nv-ps-ctx">
          {c.chip && <span className="nv-ps-chip">{c.chip}</span>}
          <div className="nv-ps-cname">{c.name}</div>
          <div className="nv-ps-cfrom">{c.from}</div>
          <div className="nv-ps-per">
            {c.per.map((x) => (
              <button key={x.k} type="button" className="nv-ps-percell" onClick={c.correct} aria-label={`${x.v} ${x.label} per 100 grams. Tap to correct it`}>
                <b className={x.tone}>{x.v}</b><span>{x.label}</span>
              </button>
            ))}
          </div>
          {c.caption && <div className="nv-ps-cfrom">{c.caption}</div>}
        </div>
      </div>
      {c.meaning && (
        <div className="nv-ps-meaning">{c.meaning.lead}<b className="p">{c.meaning.p} g protein</b>, {c.meaning.c} g carbs, {c.meaning.f} g fat, <b className="k">{c.meaning.kcal} kcal</b>.</div>
      )}
      {c.seg && <Seg seg={c.seg} busy={busy} />}
      {c.note && <p className="nv-ps-note">{c.note}</p>}
      <Act a={c.primary} primary busy={busy} />
      {c.alt && <div className="nv-ps-alts"><Act a={c.alt} busy={busy} /></div>}
    </>
  );
}

// THE LABEL HE PHOTOGRAPHED (mockup 135 frame 3): over the sheet, grown out
// of the thumbnail and shrunk back into it; the cells the numbers were read
// from are marked when the reader placed them sensibly (products.cleanCells)
function Viewer({ v }) {
  const cardRef = useRef(null);
  const rootRef = useRef(null);
  const [ar, setAr] = useState(null);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  // the whole photo card flies, so it reads as the thumbnail itself growing
  const fly = (forward) => {
    const el = cardRef.current;
    const from = v.from;
    if (!el || !from || reduced || typeof el.animate !== 'function') return null;
    const to = el.getBoundingClientRect();
    if (!to.width || !to.height) return null;
    const at = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
    const spring = getComputedStyle(document.documentElement).getPropertyValue('--nv-spring-snappy').trim();
    const frames = [{ transformOrigin: 'top left', transform: at, opacity: 0.6 }, { transformOrigin: 'top left', transform: 'none', opacity: 1 }];
    return el.animate(forward ? frames : frames.reverse(), forward
      ? { duration: 640, easing: spring || 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'backwards' }
      : { duration: 280, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' });
  };
  useLayoutEffect(() => { if (ar) fly(true); }, [ar]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = (e) => {
    e?.stopPropagation?.();
    rootRef.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: reduced ? 160 : 280, easing: 'ease-out', fill: 'forwards' });
    const a = fly(false);
    if (a) a.onfinish = () => v.close();
    else setTimeout(() => v.close(), reduced ? 160 : 0);
  };
  const p = v.per100;
  return (
    <div ref={rootRef} className="nv-ps-viewer" role="dialog" aria-label={`The label of ${v.name}`} onClick={close}>
      <div className="nv-ps-vhead" onClick={(e) => e.stopPropagation()}>
        <div><b>{v.name}</b><span>{v.when}</span></div>
        <Interactive as="button" type="button" className="nv-ps-vclose" onClick={close} haptic="tick" aria-label="Close">×</Interactive>
      </div>
      <div ref={cardRef} className="nv-ps-vphoto" style={ar ? undefined : { visibility: 'hidden' }} onClick={(e) => e.stopPropagation()}>
        <div className="nv-ps-vframe" style={ar ? { '--ar': ar } : undefined}>
          {v.url && <img src={v.url} alt={`The label of ${v.name}, as photographed`} onLoad={(e) => setAr(e.currentTarget.naturalWidth / Math.max(1, e.currentTarget.naturalHeight))} />}
          {ar && v.cells && Object.entries(v.cells).map(([k, b]) => (
            <span key={k} className="nv-ps-mark" style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }} />
          ))}
        </div>
      </div>
      <p className="nv-ps-vread" onClick={(e) => e.stopPropagation()}>
        Nova read the per 100 g column: <b>{p.p} g protein, {p.c} g carbs, {p.f} g fat, {p.kcal} kcal</b>.{v.cells ? ' The highlighted cells are where each number came from.' : ''} If one is wrong, tap it on the sheet to correct it.
      </p>
    </div>
  );
}

export function ProductSheet({ s }) {
  const photoInput = (
    <label className="nv-ps-primary" aria-busy={s.busy || undefined}>
      <input type="file" accept="image/*" capture="environment" onChange={s.photo} style={{ display: 'none' }} />
      <Camera />{s.stage === 'label' && s.busy ? 'Reading the label…' : s.matches?.length ? 'Photograph a new label' : 'Photograph the label'}
    </label>
  );
  const heading = s.stage === 'current' && s.current ? s.current.title
    : s.stage === 'which' ? 'Which label?'
    : s.stage === 'label' && s.read ? 'Read from your label' : s.stage === 'search' ? 'Find it' : s.stage === 'type' ? 'Type it in' : 'Which one do you use?';
  return (
    <div role="dialog" aria-modal="true" aria-label={`Your product for ${s.line}`} className="nv-ps-scrim" data-sheet-close="" onClick={s.close}>
      <div data-sheet="" className="nv-ps-sheet nv-deck-rise" onClick={(e) => e.stopPropagation()}>
        <div className="nv-ps-grabber" aria-hidden="true" />
        <div className="nv-ps-head">
          <div style={{ minWidth: 0 }}>
            <div className="nv-ps-eyebrow">{s.title}</div>
            <h2>{heading}</h2>
          </div>
          {s.stage === 'current' && s.current
            ? <Interactive as="button" type="button" className="nv-ps-text" onClick={s.close}>Done</Interactive>
            : s.stage === 'which' ? <Interactive as="button" type="button" className="nv-ps-text" onClick={s.close}>Cancel</Interactive>
              : s.back && <Interactive as="button" type="button" className="nv-ps-text" onClick={s.back}>Back</Interactive>}
        </div>

        {s.stage === 'current' && s.current && <Current c={s.current} busy={s.busy} />}

        {/* WHICH LABEL (mockup 141 frame 4): from the recipe editor, his saved
            labels for one line, the ones that fit first; then the camera */}
        {s.stage === 'which' && s.which && (
          <>
            <label className="nv-ps-find">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></svg>
              <input type="search" value={s.which.query} onChange={s.which.setQuery} aria-label="Search your saved labels" enterKeyHint="search" />
            </label>
            {s.which.loading && <div className="nv-ps-skel" aria-label="Looking through your labels" />}
            {s.which.note && <p className="nv-ps-whichnote">{s.which.note}</p>}
            {s.which.rows.length > 0 && (
              <div className="nv-ps-lrows">
                {s.which.rows.map((r) => (
                  <Interactive key={r.id} as="button" type="button" className={`nv-ps-lrow${r.best ? ' best' : ''}`} onClick={s.busy ? undefined : r.use} haptic="tick" aria-label={`Use ${r.name}`}>
                    <span className={`nv-ps-lth${r.photo == null ? ' none' : ''}`} aria-hidden="true">{r.photo ? <img src={r.photo} alt="" /> : null}</span>
                    <span className="nv-ps-ltx"><span className="nv-ps-lname">{r.name}</span><span className="nv-ps-lper">{r.per}</span></span>
                    <span className="nv-ps-luse">Use</span>
                  </Interactive>
                ))}
              </div>
            )}
            {s.which.more && <Interactive as="button" type="button" className="nv-ps-text" onClick={s.which.more.run}>{s.which.more.label}</Interactive>}
            <label className="nv-ps-primary" aria-busy={s.busy || undefined}>
              <input type="file" accept="image/*" capture="environment" onChange={s.photo} style={{ display: 'none' }} />
              {s.which.photoLabel}
            </label>
            <Seg seg={s.which.seg} busy={s.busy} />
          </>
        )}

        {s.stage === 'pick' && (
          <>
            {s.matches == null && <div className="nv-ps-skel" aria-label="Looking through your products" />}
            {s.matches?.length > 0 && (
              <div className="nv-ps-list">
                <div className="nv-ps-label">From your products</div>
                {s.matches.map((m) => <Row key={m.id} name={m.name} sub={m.sub} onUse={m.use} busy={s.busy} />)}
              </div>
            )}
            {photoInput}
            <div className="nv-ps-alts">
              <Interactive as="button" type="button" className="nv-ps-text" onClick={s.toSearch}>Search</Interactive>
              <Interactive as="button" type="button" className="nv-ps-text" onClick={s.toType}>Type it in</Interactive>
            </div>
          </>
        )}

        {s.stage === 'label' && !s.read && (
          <>
            {s.busy ? <div className="nv-ps-skel" aria-label="Reading the label" /> : null}
            {!s.busy && photoInput}
          </>
        )}

        {s.stage === 'label' && s.read && (
          <>
            <label className="nv-ps-field"><span>Product</span>
              <input value={s.read.name} onChange={s.read.setName} aria-label="Product name" />
            </label>
            <div className="nv-ps-grid">
              {KEYS.map(([k, label, tone]) => (
                <label key={k} className={`nv-ps-cell ${tone}`}>
                  <input inputMode="decimal" value={String(s.read.per100[k])} onChange={(e) => s.read.setValue(k, e.target.value)} aria-label={`${label} per 100 grams`} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="nv-ps-note">Per 100 g, as printed{s.read.question ? `. ${s.read.question}` : ''}. Tap a number to correct it.</p>
            {s.read.meaning && <div className="nv-ps-meaning">{s.read.meaning}</div>}
            <Interactive as="button" type="button" className="nv-ps-primary" onClick={s.busy ? undefined : s.read.use} haptic="commit">{s.busy ? 'Saving…' : 'Use this'}</Interactive>
            <p className="nv-ps-foot">Kept in your products, and used for this in every recipe that has it.</p>
          </>
        )}

        {s.stage === 'search' && (
          <>
            <div className="nv-ps-searchrow">
              <input className="nv-ps-input" value={s.search.query} onChange={s.search.set} placeholder="Brand and product" aria-label="Search for a product"
                onKeyDown={(e) => { if (e.key === 'Enter') s.search.go(); }} />
              <Interactive as="button" type="button" className="nv-ps-text" onClick={s.search.go}>Search</Interactive>
            </div>
            {s.busy && <div className="nv-ps-skel" aria-label="Searching" />}
            {!s.busy && s.search.results.length > 0 && <div className="nv-ps-list">{s.search.results.map((r) => <Row key={r.key} name={r.name} sub={r.sub} onUse={r.use} />)}</div>}
            {!s.busy && s.search.searched && !s.search.results.length && <p className="nv-ps-note">Nothing found for “{s.search.searched}”. The label photo is the sure way.</p>}
          </>
        )}

        {s.stage === 'type' && (
          <>
            <label className="nv-ps-field"><span>Product</span>
              <input value={s.type.form.name || ''} onChange={s.type.set('name')} aria-label="Product name" placeholder="Brand and product" />
            </label>
            <div className="nv-ps-grid">
              {KEYS.map(([k, label, tone]) => (
                <label key={k} className={`nv-ps-cell ${tone}`}>
                  <input inputMode="decimal" value={s.type.form[k] || ''} onChange={s.type.set(k)} aria-label={`${label} per 100 grams`} placeholder="0" />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <p className="nv-ps-note">Per 100 g, from the panel.</p>
            {s.type.meaning && <div className="nv-ps-meaning">{s.type.meaning}</div>}
            <Interactive as="button" type="button" className="nv-ps-primary" onClick={s.type.use && !s.busy ? s.type.use : undefined} aria-disabled={!s.type.use || undefined}>{s.busy ? 'Saving…' : 'Use this'}</Interactive>
          </>
        )}

        {s.error && <p className="nv-ps-error">{s.error}</p>}
      </div>
      {s.viewer && <Viewer v={s.viewer} />}
    </div>
  );
}
