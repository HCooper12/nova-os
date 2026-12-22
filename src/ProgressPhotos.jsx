import { useRef } from 'react';
import { Interactive } from './Interactive.jsx';
import { Glyph } from './Glyph.jsx';
import { MenuButton } from './GlassButton.jsx';

// PROGRESS PHOTOS (mockup 145 frame 5): a card on Your program. The rail is
// by date for the view he is on, the next photo peeking at the edge so he
// knows there is more; the + grows open (mockup 144) into "Take one now"
// (the camera) and "From your photos" (the library). A new photo asks which
// view it is before it is kept. Tapping two photos picks them for Compare.
//
// PRIVATE: every image here is a blob URL fetched with his token (App.
// fetchPhotoUrls), revoked when the page closes; nothing is cached.

export function ProgressPhotos({ ph, i }) {
  const camRef = useRef(null);
  const libRef = useRef(null);
  const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) ph.file(f); };
  return (
    <section className="nv-sum-card nv-pg-c nv-sum-rise nv-pp" style={{ '--i': i, '--h': 'var(--nv-cy)' }} aria-label="Progress photos">
      <div className="nv-pg-hd">
        <span className="nv-pg-tile" style={{ '--h': 'var(--nv-cy)' }} aria-hidden="true"><Glyph n="camera" size={18} stroke={2} /></span>
        <b>Progress photos</b>
        <MenuButton glyph="plus" label="Add a progress photo" size={30} width={214} style={{ color: 'var(--nv-cy)' }} items={[
          { key: 'cam', label: 'Take one now', glyph: 'camera', hue: 'var(--nv-cy)', run: () => camRef.current?.click() },
          { key: 'lib', label: 'From your photos', glyph: 'plus', hue: 'var(--nv-vi)', run: () => libRef.current?.click() },
        ]} />
      </div>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={libRef} type="file" accept="image/*" hidden onChange={pick} />

      {ph.pending && <Pending p={ph.pending} />}

      {ph.loading && <div className="nv-pp-rail" aria-busy="true" aria-label="Reading your photos">{[0, 1, 2].map((k) => <div key={k} className="nv-pp-ph"><span className="nv-pp-im nv-pg-skel" /></div>)}</div>}
      {ph.error && <p className="nv-pg-cap">{ph.error}</p>}
      {!ph.loading && !ph.error && (
        ph.rail.length ? (
          <ol className="nv-pp-rail" aria-label={`${ph.chips.find((c) => c.on)?.label} photos, oldest first`}>
            {ph.rail.map((p, k) => (
              <li key={p.id} className="nv-pp-ph" style={{ '--k': k }}>
                <Interactive as="button" type="button" className={`nv-pp-im${p.picked ? ' on' : ''}`} onClick={p.toggle} haptic="tick" aria-pressed={p.picked} aria-label={p.aria} activeStyle={{ transform: 'scale(.97)' }}>
                  {p.url ? <img src={p.url} alt="" draggable={false} /> : p.failed ? <em>Could not load</em> : <span className="nv-pg-skel fill" />}
                  <span className="v">{p.view}</span>
                  {p.picked && <span className="ok" aria-hidden="true"><Glyph n="check" size={12} stroke={3} /></span>}
                </Interactive>
                <b>{p.label}</b>
                <small>{p.sub}</small>
              </li>
            ))}
          </ol>
        ) : (
          <div className="nv-pp-rail">
            <button type="button" className="nv-pp-ph add" onClick={() => libRef.current?.click()} aria-label="Add your first photo from your library">
              <span className="nv-pp-im"><Glyph n="plus" size={22} stroke={2} /></span>
            </button>
            <p className="nv-pg-cap nv-pp-empty">{ph.empty}</p>
          </div>
        )
      )}

      <div className="nv-pg-chips" role="group" aria-label="Which view">
        {ph.chips.map((c) => (
          <button key={c.key} type="button" className={`nv-pg-chip nv-pp-chip${c.on ? ' on' : ''}`} aria-pressed={c.on} onClick={c.pick}>{c.label}</button>
        ))}
      </div>
      {ph.hint && <p className="nv-pg-cap">{ph.hint}</p>}
      <Interactive as="button" type="button" className="nv-pp-main" onClick={ph.compare || undefined} disabled={!ph.compare} haptic="tick" activeStyle={{ transform: 'scale(.98)' }}
        aria-label={ph.compare ? 'Compare two photos' : 'Compare two, which needs two photos of this view'}>
        Compare two
      </Interactive>
    </section>
  );
}

// a photo he just took or picked, waiting for him to say which view it is
function Pending({ p }) {
  return (
    <div className="nv-pp-pend" role="group" aria-label="Which view is this photo?">
      <img src={p.src} alt="The photo you just chose" />
      <div>
        <b>Which view is this?</b>
        <div className="nv-pp-pendv">
          {p.views.map((v) => (
            <Interactive key={v.key} as="button" type="button" className={`nv-pg-chip nv-pp-chip${v.key === p.view ? ' on' : ''}`} onClick={v.keep} disabled={p.busy} haptic="commit">{v.label}</Interactive>
          ))}
        </div>
        <button type="button" className="nv-pp-cancel" onClick={p.cancel} disabled={p.busy}>{p.busy ? 'Keeping it…' : 'Not this one'}</button>
      </div>
    </div>
  );
}
