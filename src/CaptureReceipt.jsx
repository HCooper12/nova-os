import { Interactive } from './Interactive.jsx';
import './captureReceipt.css';

// PROOF THAT A CAPTURE LANDED (mockup 146). Drawn from the one view model
// (src/captureReceipt.js via vals/quickCapture.js) in both Inbox idioms.

const Tick = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>;
const Chev = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>;
const LinkG = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></svg>;

const STATE_WORD = { done: 'done', now: 'in progress', fail: 'stopped here', todo: 'not yet' };

// the four steps on one hairline; a node ticks only when its stage happened
export function ProofRail({ rail }) {
  return (
    <div className="nv-cr-steps" style={{ '--p': rail.fill }} role="list" aria-label="How far it got">
      {rail.nodes.map((n) => (
        <div key={n.key} className="nv-cr-st" data-s={n.state} role="listitem" aria-label={`${n.label}: ${STATE_WORD[n.state]}`}>
          <i aria-hidden="true">{n.state === 'done' ? <Tick key="t" /> : n.state === 'fail' ? '!' : null}</i>
          {n.label}
        </div>
      ))}
    </div>
  );
}

export function ProofSay({ say }) {
  if (!say?.lead && !say?.rest) return null;
  return <p className="nv-cr-say" role="status">{say.lead && <b>{say.lead}</b>}{say.lead && say.rest ? ' ' : ''}{say.rest}</p>;
}

// under any other capture's row (wishlist, shopping, a note…)
export function RowProof({ proof }) {
  if (!proof) return null;
  return (
    <div className="nv-qc-proof" data-hue={proof.hue || undefined} style={proof.hueValue ? { '--h': proof.hueValue } : undefined}>
      <ProofRail rail={proof.rail} />
      <ProofSay say={proof.say} />
    </div>
  );
}

function Hero({ c, eyebrow, small }) {
  return (
    <div className={`nv-cr-hero${small ? ' sm' : ''}`}>
      {c.photo && <img src={c.photo} alt="" />}
      <div className="nv-cr-eb"><i aria-hidden="true" />{eyebrow}</div>
      <h3 className="nv-cr-nm">{c.name}</h3>
    </div>
  );
}

function Saved({ c }) {
  if (c.picking) {
    return (
      <section className="nv-sum-card nv-cr rc" data-hue="fuel" aria-label={`Add ${c.name} to the rotation`}>
        <Hero c={c} eyebrow="Add to the rotation" small />
        <div className="in">
          <div className="nv-cr-slots" role="group" aria-label="Your meal slots">
            {c.slots.map((s) => (
              <Interactive key={s.key} as="button" type="button" className={`nv-cr-slot${s.suggested ? ' on' : ''}`} style={{ '--s': s.hue }}
                onClick={c.busy ? undefined : s.pick} disabled={c.busy} haptic="tick" aria-label={`${s.name}, ${s.sub}`}>
                <i aria-hidden="true">{s.letter}</i><span>{s.name}<small>{s.sub}</small></span>
              </Interactive>
            ))}
          </div>
          {c.fewest && <p className="nv-cr-say">{c.fewest} holds the fewest.</p>}
          {c.error && <p className="nv-cr-err" role="alert">{c.error}</p>}
        </div>
      </section>
    );
  }
  const [ing, lab, mac] = c.counts;
  return (
    <>
      <section className="nv-sum-card nv-cr rc" data-hue="fuel" aria-label={`${c.name}, saved to your recipes`}>
        <Hero c={c} eyebrow="Saved to your recipes" />
        <div className="in">
          <ProofRail rail={c.rail} />
          <div className="nv-cr-meta">
            <div><b>{ing.value}</b><span>{ing.label}</span></div>
            <div><b className={lab.quiet ? 'q' : undefined}>{lab.value}{lab.of && <small> {lab.of}</small>}</b><span>{lab.label}</span></div>
            <div><b className={mac.quiet ? 'q' : undefined}>{mac.value}</b><span>{mac.label}</span></div>
          </div>
          <div className="nv-cr-acts">
            {!c.rotation && c.addToRotation && (
              <Interactive as="button" type="button" className="nv-cr-main" onClick={c.addToRotation} disabled={c.busy} haptic="tick">Add to the rotation</Interactive>
            )}
            {c.rotation && <span className="was">Take it back out of your recipes</span>}
            {c.undo && <Interactive as="button" type="button" className="nv-cr-undo" onClick={c.busy ? undefined : c.undo} haptic="tick" aria-label={`Undo: take ${c.name} back out of your recipes`}>Undo</Interactive>}
          </div>
          {c.error && <p className="nv-cr-err" role="alert">{c.error}</p>}
          <div className="nv-cr-list">
            {c.open && <Interactive as="button" type="button" className="nv-cr-li" onClick={c.open} haptic="tick"><span>Open the recipe</span><Chev /></Interactive>}
            {c.countMacros && <Interactive as="button" type="button" className="nv-cr-li" onClick={c.countMacros} haptic="tick"><span>Count its macros</span>{c.countedNote && <small>{c.countedNote}</small>}<Chev /></Interactive>}
            {c.move && <Interactive as="button" type="button" className="nv-cr-li" onClick={c.move} haptic="tick"><span>Not a recipe? Move it</span><Chev /></Interactive>}
          </div>
        </div>
      </section>
      {c.rotation && (
        <div className="nv-sum-card nv-cr-done" role="status">
          <span className="tk" aria-hidden="true"><Tick /></span>
          <p>In your rotation as {c.rotation.label}<small>On Fuel now, and ready for “Shop this week”.</small></p>
          {c.undoRotation && <Interactive as="button" type="button" className="nv-cr-undo" onClick={c.undoRotation} haptic="tick" aria-label={`Undo: take it back out of ${c.rotation.label}`}>Undo</Interactive>}
        </div>
      )}
    </>
  );
}

export function CaptureReceiptCard({ c }) {
  if (c.mode === 'saved') return <Saved c={c} />;
  return (
    <section className="nv-sum-card nv-cr" data-hue={c.hue || undefined} style={c.hueValue ? { '--h': c.hueValue } : undefined} aria-label="What happened to your capture">
      {c.showLink && c.link && <div className="nv-cr-link"><LinkG /><span>{c.link}</span></div>}
      <ProofRail rail={c.rail} />
      <ProofSay say={c.say} />
      {(c.retry || c.keepLink || c.undo) && (
        <div className="nv-cr-acts">
          {c.retry && <Interactive as="button" type="button" className="nv-cr-main" onClick={c.busy ? undefined : c.retry} disabled={c.busy} haptic="tick">Try again</Interactive>}
          {c.keepLink && <Interactive as="button" type="button" className="nv-cr-go" onClick={c.busy ? undefined : c.keepLink} haptic="tick">Keep as a link<Chev /></Interactive>}
          {c.undo && !c.retry && <><span style={{ flex: 1 }} /><Interactive as="button" type="button" className="nv-cr-undo" onClick={c.undo} haptic="tick">Undo</Interactive></>}
        </div>
      )}
      {c.error && <p className="nv-cr-err" role="alert">{c.error}</p>}
    </section>
  );
}

export function CaptureReceipts146({ q }) {
  if (!q?.receipts?.length) return null;
  return <>{q.receipts.map((c) => <CaptureReceiptCard key={c.key} c={c} />)}</>;
}

// the grey line under Needs you (frame 7)
export function KeptLine({ k }) {
  if (!k) return null;
  return (
    <Interactive as="button" type="button" className="nv-kept" onClick={k.see} haptic="tick" aria-label={`Kept in mind without asking: ${k.line}. See them`}>
      <span className="dot" aria-hidden="true"><Tick /></span>
      <span><b>Kept in mind without asking</b><br />{k.line}</span>
      <span className="see">See<Chev /></span>
    </Interactive>
  );
}

export function NeedsYouLabel({ count }) {
  return <div className="nv-sec" role="heading" aria-level={2}>Needs you <span>{count}</span></div>;
}
