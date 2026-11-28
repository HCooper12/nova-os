// NEW RECIPE, SAID IN ONE SENTENCE (mockup 127, approved 29 Nov 2026).
//
// His report: a photo of the bacon he was about to use filed a recipe whose
// ingredients were "pork, water, salt", and the old form read the first
// photo the moment he picked it, so he could never add a second. Now:
//   compose  one box ("What's in it?") + any number of photos, each tagged
//            Label / Plate / Card by him (a tap cycles it)
//   reading  his words split into lines at once (code), numbers fill in as
//            the Mac finishes (server/lib/recipeDescribe.js)
//   review   protein the hero, where it comes from as a bar, every line with
//            its source; an amount change rescales on the phone (recipeDraft)
//   save     POST /api/recipes/quick, then the plate photo, then the list
//            opens on Recent with the new row under Today
// A label is ONE ingredient's numbers. The model reads it and says which line
// it belongs to; code does every sum. Nothing is written until Save.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Interactive } from '../Interactive.jsx';
import { useDictation } from '../useDictation.js';
import { useSheetDrag } from '../useSheetDrag.js';
import { FIcon } from '../FuelIcon.jsx';
import { CountUp } from '../CountUp.jsx';
import { lineAt, totalsOf, stepOf, amountText, splitWords, sourceTag, attachLabel, saveBody } from '../recipeDraft.js';

const NO_RING = { outline: 'none' };
// Interactive makes a haptic target position:relative on iPhone; these sit in corners
const ABS = { position: 'absolute' };
const Cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
const MAX_PHOTOS = 8;
const HINTS = ['label', 'plate', 'recipe'];
const HINT_WORD = { label: 'Label', plate: 'Plate', recipe: 'Card' };
const CATS = [['CORE DAILY MEALS', 'Core'], ['ROTATION / SWAP MEALS', 'Rotation'], ['TREATS', 'Treats']];
const r0 = (n) => Math.round(Number(n) || 0);
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// the tiny label drawn in a "Your label" chip and on a label tile's thumb
function LabelGlyph() { return <i className="nv-rn-lg" aria-hidden="true" />; }

function Stepper({ line, onChange }) {
  const step = stepOf(line);
  return (
    <span className="nv-rn-step" role="group" aria-label={`Amount of ${line.food}`}>
      <Interactive as="button" type="button" onClick={() => onChange(Math.max(step, +(line.count - step).toFixed(2)))} haptic="tick" focusStyle={NO_RING} aria-label="Less">−</Interactive>
      <span aria-live="polite">{amountText(line)}</span>
      <Interactive as="button" type="button" onClick={() => onChange(+(line.count + step).toFixed(2))} haptic="tick" focusStyle={NO_RING} aria-label="More">+</Interactive>
    </span>
  );
}

function SrcChip({ source }) {
  return source === 'label'
    ? <span className="nv-rn-src"><LabelGlyph />Your label</span>
    : <span className="nv-rn-src std">{sourceTag(source)}</span>;
}

export function RecipeNewSheet({ n }) {
  const [stage, setStage] = useState('compose');     // compose | reading | review
  const [text, setText] = useState('');
  const [photos, setPhotos] = useState([]);          // [{ id, url, hint }]
  const [adding, setAdding] = useState(0);           // photos still being shrunk
  const [error, setError] = useState(null);
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState([]);              // reading rows: { key, words, line? }
  const [draft, setDraft] = useState(null);
  const [openLine, setOpenLine] = useState(-1);
  const [naming, setNaming] = useState(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pasteNote, setPasteNote] = useState('');
  const alive = useRef(true);
  const pollRef = useRef(null);
  const fieldRef = useRef(null);
  const drag = useSheetDrag(() => n.close(), { threshold: 90 });

  // set on every mount: StrictMode's mount-unmount-mount would otherwise leave it false
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(pollRef.current); }; }, []);
  // the sheet owns scroll while it is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') n.close(); };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; document.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useLayoutEffect(() => { if (stage === 'compose' && !text) fieldRef.current?.focus({ preventScroll: true }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const dict = useDictation(() => text, (t) => setText(t), null);

  // ---- photos --------------------------------------------------------------
  const addFiles = async (fileList) => {
    const files = Array.from(fileList || []).slice(0, Math.max(0, MAX_PHOTOS - photos.length));
    if (!files.length) return;
    setAdding((a) => a + files.length);
    const urls = await Promise.all(files.map((f) => n.shrink(f).catch(() => null)));
    if (!alive.current) return;
    setAdding((a) => Math.max(0, a - files.length));
    // a new photo is a Label unless he says otherwise: that is what most are
    // for here; a tap on the tag changes it, and Nova checks it either way
    setPhotos((p) => [...p, ...urls.filter(Boolean).map((url, i) => ({ id: `${Date.now()}-${i}`, url, hint: 'label' }))].slice(0, MAX_PHOTOS));
  };
  const cycleHint = (id) => setPhotos((p) => p.map((x) => (x.id === id ? { ...x, hint: HINTS[(HINTS.indexOf(x.hint) + 1) % HINTS.length] } : x)));
  const dropPhoto = (id) => setPhotos((p) => p.filter((x) => x.id !== id));

  // ---- build ---------------------------------------------------------------
  const canBuild = (text.trim().length >= 3 || photos.length > 0) && !adding;
  const labelsN = photos.filter((p) => p.hint === 'label').length;
  const build = () => {
    if (!canBuild) return;
    setError(null);
    const words = splitWords(text);
    const foods = Math.max(0, words.length - labelsN);
    setStatus(labelsN ? `Reading ${labelsN} label${labelsN > 1 ? 's' : ''}${foods ? `, looking up ${foods} food${foods > 1 ? 's' : ''}` : ''}` : words.length ? `Looking up ${words.length} food${words.length > 1 ? 's' : ''}` : `Reading ${photos.length} photo${photos.length > 1 ? 's' : ''}`);
    setRows(words.map((w, i) => ({ key: `w${i}`, words: w })));
    setStage('reading');
    n.describe(text.trim(), photos.map((p) => p.url), photos.map((p) => p.hint))
      .then(({ jobId }) => poll(jobId, Date.now()))
      .catch((e) => fail(e.message));
  };
  const fail = (msg) => {
    if (!alive.current) return;
    setError(msg || 'Nova could not read that.');
    setStage('compose');
  };
  const poll = (jobId, t0) => {
    pollRef.current = setTimeout(() => {
      n.job(jobId).then((job) => {
        if (!alive.current) return;
        // the Mac's first word ('Reading 2 photos') says less than the line
        // already shown; take its stage once it is counting real lookups
        if (job.stage && !/^Reading (\d+ photos?|what you wrote)$/.test(job.stage) && job.stage !== 'Done') setStatus(job.stage);
        if (job.status === 'running') { if (Date.now() - t0 > 150_000) fail('Nova took too long to read that. Your words and photos are still here.'); else poll(jobId, t0); return; }
        if (job.status === 'error') { fail(job.error); return; }
        arrive(job.result);
      }).catch((e) => { if (Date.now() - t0 > 150_000) fail(e.message); else poll(jobId, t0); });
    }, 800);
  };
  // the numbers fill into the reading rows, hold, then the review takes over
  const arrive = (res) => {
    const lines = (res.lines || []).map((l) => lineAt(l));
    if (!lines.length) { fail(res.question || 'Nova found nothing to make a recipe from. Say what is in it, with amounts.'); return; }
    setRows(lines.map((l, i) => ({ key: `l${i}`, words: l.food, line: l })));
    setStatus('');
    const d = {
      name: res.name || 'New recipe', category: CATS.some(([k]) => k === res.category) ? res.category : 'CORE DAILY MEALS',
      servings: Math.max(1, r0(res.servings) || 1), lines, method: res.method || [], platePhoto: res.platePhoto ?? null,
      photos: res.photos || [], unmatched: res.unmatchedLabels || [], question: res.question || '',
    };
    setTimeout(() => { if (alive.current) { setDraft(d); setStage('review'); } }, reduced() ? 0 : 1400);
  };

  // ---- review --------------------------------------------------------------
  const sums = useMemo(() => (draft ? totalsOf(draft.lines, draft.servings) : null), [draft]);
  const setCount = (i, c) => setDraft((d) => ({ ...d, lines: d.lines.map((l, j) => (j === i ? lineAt(l, c) : l)) }));
  const pin = (photoIdx, lineIdx) => setDraft((d) => {
    const ph = d.photos.find((p) => p.index === photoIdx);
    return { ...d, lines: d.lines.map((l, j) => (j === lineIdx ? attachLabel(l, ph) : l)), unmatched: d.unmatched.filter((x) => x !== photoIdx) };
  });
  const save = () => {
    if (saving || !draft) return;
    const body = saveBody(draft);
    if (!body.name) { setNaming(true); return; }
    setSaving(true);
    const plate = draft.platePhoto != null ? photos[draft.platePhoto]?.url : null;
    n.save(body, plate).then(() => { if (alive.current) n.close(); }).catch((e) => { if (!alive.current) return; setSaving(false); setError(e.message); });
  };

  const paste = async () => {
    try {
      const t = (await navigator.clipboard.readText()).trim();
      const url = /https?:\/\/\S+/.exec(t)?.[0];
      if (!url) { setPasteNote('There is no link on your clipboard. Copy the reel\'s link first.'); return; }
      await n.link(url);
      n.close();
    } catch { setPasteNote('Nova could not read your clipboard. Share the reel to Nova instead.'); }
  };

  // ---- render --------------------------------------------------------------
  const head = (
    <div className="nv-rn-hd" {...drag.handleProps}>
      <span className="nv-rn-grab" aria-hidden="true" />
      <Interactive as="button" type="button" className="nv-rn-x" onClick={n.close} haptic="tick" focusStyle={NO_RING} aria-label="Close"><FIcon n="x" /></Interactive>
      <span className="nv-rn-lbl">New recipe</span>
      <span />
    </div>
  );

  let body;
  if (stage === 'compose') {
    body = (
      <>
        <div className="nv-rn-body">
          <h2 className="nv-rn-q">What's in it?</h2>
          <div className={`nv-rn-field${dict.on ? ' on' : ''}`}>
            <textarea ref={fieldRef} value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={300}
              placeholder="e.g. chicken, rice and broccoli" aria-label="What's in it?" enterKeyHint="done" />
            {dict.supported && (
              <Interactive as="button" type="button" className={`nv-rn-mic${dict.on ? ' on' : ''}`} style={ABS} onClick={dict.toggle} haptic="tick" focusStyle={NO_RING}
                aria-label={dict.on ? 'Stop dictating' : 'Say it'}><FIcon n="mic" /></Interactive>
            )}
          </div>
          <p className="nv-rn-hint">Amounts help ("3 rashers", "200 g"). Nova fills in anything you leave out and marks it.</p>
          {error && <p className="nv-rn-err" role="alert">{error}</p>}
          <div className="nv-rn-lab"><span>Photos</span><em>labels, the plate, a recipe card</em></div>
          <div className="nv-rn-tiles">
            {photos.map((p) => (
              <div key={p.id} className="nv-rn-tile">
                <img src={p.url} alt="" />
                <Interactive as="button" type="button" className="nv-rn-rm" style={ABS} onClick={() => dropPhoto(p.id)} haptic="tick" focusStyle={NO_RING} aria-label="Remove this photo">×</Interactive>
                <Interactive as="button" type="button" className={`nv-rn-tag ${p.hint}`} style={ABS} onClick={() => cycleHint(p.id)} haptic="tick" focusStyle={NO_RING}
                  aria-label={`Marked as ${HINT_WORD[p.hint]}. Tap to change`}>{HINT_WORD[p.hint]}</Interactive>
              </div>
            ))}
            {Array.from({ length: adding }, (_, i) => <div key={`a${i}`} className="nv-rn-tile sk" aria-label="Adding a photo" />)}
            {photos.length + adding < MAX_PHOTOS && (
              <label className="nv-rn-add">
                <FIcon n="photo" />Add<br />photos
                <input type="file" accept="image/*" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
              </label>
            )}
          </div>
          <div className="nv-rn-links">
            <Interactive as="button" type="button" onClick={paste} haptic="tick" focusStyle={NO_RING}>Paste a link</Interactive>
            <Interactive as="button" type="button" onClick={n.manual} haptic="tick" focusStyle={NO_RING}>Fill in by hand</Interactive>
          </div>
          {pasteNote && <p className="nv-rn-hint">{pasteNote}</p>}
        </div>
        <div className="nv-rn-foot">
          <Interactive as="button" type="button" className="nv-rn-cta" onClick={build} disabled={!canBuild} haptic="commit" focusStyle={NO_RING}>Build it</Interactive>
        </div>
      </>
    );
  } else if (stage === 'reading') {
    body = (
      <>
        <div className="nv-rn-body">
          <div className="nv-rn-quote">{text.trim() || `${photos.length} photo${photos.length > 1 ? 's' : ''}`}</div>
          {status && <div className="nv-rn-status" role="status"><span className="nv-rn-spin" aria-hidden="true" />{status}</div>}
          {!status && <div className="nv-rn-status done" role="status"><FIcon n="check" />Worked out</div>}
          {rows.length > 0 && (
            <div className="nv-sum-card nv-rn-ing">
              {rows.map((r, i) => (
                <div key={r.key} className="nv-rn-irow nv-rn-rise" style={{ '--i': i }}>
                  <div className="nv-rn-ix">
                    <div className="nv-rn-iname">{Cap(r.line ? r.line.food : r.words)}</div>
                    {r.line && <div className="nv-rn-iamt nv-rn-fill" style={{ '--i': i }}>{r.line.guessed && <span className="nv-rn-guess">Nova's guess</span>}{amountText(r.line)} · {r.line.grams} g <SrcChip source={r.line.source} /></div>}
                  </div>
                  <div className="nv-rn-inum">
                    {r.line
                      ? <span className="nv-rn-fill" style={{ '--i': i }}><b>{r0(r.line.macros.p)} g</b><span>{r.line.macros.kcal} kcal</span></span>
                      : <span aria-hidden="true"><i className="nv-rn-shim" /><i className="nv-rn-shim s" /></span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="nv-rn-foot"><span className="nv-rn-cta dim">Build it</span></div>
      </>
    );
  } else if (draft && sums) {
    const per = sums.perServing;
    const pTot = draft.lines.reduce((a, l) => a + l.macros.p, 0) || 1;
    body = (
      <>
        <div className="nv-rn-body rv">
          <div className="nv-rn-nm nv-rn-rise">
            {naming
              ? <input className="nv-rn-name" autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} onBlur={() => setNaming(false)}
                  onKeyDown={(e) => { if (e.key === 'Enter') setNaming(false); }} aria-label="Recipe name" maxLength={80} />
              : <h2>{draft.name}</h2>}
            <Interactive as="button" type="button" className="nv-rn-pen" onClick={() => setNaming(true)} haptic="tick" focusStyle={NO_RING} aria-label="Rename"><svg width="13" height="13" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M8.5 1.8 11.2 4.5 4.4 11.3 1.2 12l.7-3.2z" /></svg></Interactive>
          </div>
          <div className="nv-rn-seg nv-rn-rise" style={{ '--i': 1, '--k': CATS.findIndex(([k]) => k === draft.category) }} role="radiogroup" aria-label="Category">
            {CATS.map(([k, l]) => (
              <Interactive key={k} as="span" role="radio" aria-checked={draft.category === k} className={draft.category === k ? 'on' : ''} onClick={() => setDraft({ ...draft, category: k })} haptic="tick" focusStyle={NO_RING}>{l}</Interactive>
            ))}
          </div>
          <div className="nv-sum-card nv-rn-tot nv-rn-rise" style={{ '--i': 2 }}>
            <div className="nv-rn-top">
              <div>
                <div className="nv-rn-big"><CountUp value={r0(per.p)} fromZero /><small>g</small></div>
                <div className="nv-rn-bigl">protein{draft.servings > 1 ? ' a serve' : ''} · makes {draft.servings > 1 ? `${draft.servings} serves` : '1 plate'}</div>
              </div>
              <div className="nv-rn-side">
                <div className="nv-rn-kc"><CountUp value={per.kcal} fromZero /><small> kcal</small></div>
                <div className="nv-rn-cf">{r0(per.c)} g carbs · {r0(per.f)} g fat</div>
              </div>
            </div>
            <div className="nv-rn-split" aria-hidden="true">
              {draft.lines.map((l, i) => <i key={i} style={{ flex: Math.max(0.0001, l.macros.p / pTot), '--i': i, opacity: 0.45 + 0.55 * ((i + 1) / draft.lines.length) }} />)}
            </div>
            <div className="nv-rn-splitl">
              {draft.lines.map((l, i) => <span key={i} style={{ flex: Math.max(0.0001, l.macros.p / pTot) }}>{Cap(l.food.split(' ')[0])} {r0(l.macros.p)}</span>)}
            </div>
            {draft.question && <p className="nv-rn-qn">{draft.question}</p>}
          </div>
          <div className="nv-sum-card nv-rn-ing nv-rn-rise" style={{ '--i': 3 }}>
            {draft.lines.map((l, i) => {
              const open = openLine === i;
              return (
                <div key={i} className={`nv-rn-irow${open ? ' open' : ''}`}>
                  <Interactive as="div" className="nv-rn-ix" onClick={() => setOpenLine(open ? -1 : i)} haptic="tick" focusStyle={NO_RING} aria-expanded={open}
                    aria-label={`${l.food}, ${amountText(l)}. Tap to change the amount`}>
                    <div className="nv-rn-iname">{Cap(l.food)}</div>
                    <div className="nv-rn-iamt">{!open && l.guessed && <span className="nv-rn-guess">Nova's guess</span>}{!open && `${amountText(l)} · ${l.grams} g `}<SrcChip source={l.source} /></div>
                  </Interactive>
                  <div className="nv-rn-inum"><b>{r0(l.macros.p)} g</b><span>{l.macros.kcal} kcal</span></div>
                  {open && (
                    <div className="nv-rn-detail">
                      <Stepper line={l} onChange={(c) => setCount(i, c)} />
                      <span className="nv-rn-per">{l.grams} g at <b>{r0(l.per100.p)} g protein, {r0(l.per100.kcal)} kcal</b> per 100 g, {l.source === 'label' ? 'from your label' : l.source === 'usda' ? 'standard values' : "Nova's estimate"}</span>
                    </div>
                  )}
                </div>
              );
            })}
            {draft.unmatched.map((idx) => {
              const ph = draft.photos.find((p) => p.index === idx);
              return (
                <div key={`u${idx}`} className="nv-rn-irow un">
                  <div className="nv-rn-ix"><div className="nv-rn-iname">Which line is this label for?</div><div className="nv-rn-iamt">{ph?.product || `Photo ${idx + 1}`}</div></div>
                  <div className="nv-rn-pick">
                    {draft.lines.map((l, j) => <Interactive key={j} as="button" type="button" onClick={() => pin(idx, j)} haptic="tick" focusStyle={NO_RING}>{l.food}</Interactive>)}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="nv-sum-card nv-rn-more nv-rn-rise" style={{ '--i': 4 }}>
            <Interactive as="div" className="nv-rn-mr" onClick={() => setMethodOpen(!methodOpen)} haptic="tick" focusStyle={NO_RING} aria-expanded={methodOpen}>
              <span className="l">Method</span>
              <span className="r">{draft.method.length ? `${draft.method.length} step${draft.method.length > 1 ? 's' : ''}, Nova's suggestion` : 'None yet'}<FIcon n="right" className="nv-fs-cv" /></span>
            </Interactive>
            {methodOpen && (
              <textarea className="nv-rn-method" value={draft.method.join('\n')} rows={Math.max(3, draft.method.length + 1)}
                onChange={(e) => setDraft({ ...draft, method: e.target.value.split('\n') })} aria-label="Method, one step per line" placeholder="One step per line" />
            )}
            <div className="nv-rn-mr">
              <span className="l">Photo</span>
              <span className="r">{draft.platePhoto != null && photos[draft.platePhoto] ? <><img className="nv-rn-pth" src={photos[draft.platePhoto].url} alt="" />Your plate photo</> : 'None'}</span>
            </div>
          </div>
          {error && <p className="nv-rn-err" role="alert">{error}</p>}
        </div>
        <div className="nv-rn-foot">
          <Interactive as="button" type="button" className="nv-rn-cta" onClick={save} disabled={saving} haptic="commit" focusStyle={NO_RING}>{saving ? 'Saving…' : 'Save recipe'}</Interactive>
          <small>Saved to Meal Prep Recipe Collection.md in Obsidian</small>
        </div>
      </>
    );
  }

  return (
    <div className="nv-rn-scrim nv-fs" role="dialog" aria-modal="true" aria-label="New recipe" onClick={n.close}>
      <div ref={drag.sheetRef} className="nv-rn-sheet" data-sheet="" onClick={(e) => e.stopPropagation()}>
        {head}
        <div className="nv-rn-scroll" key={stage}>{body}</div>
      </div>
    </div>
  );
}
