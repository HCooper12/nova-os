import { css } from './css.js';
import { Interactive } from './Interactive.jsx';
import { glowPanel } from './glowPanel.js';
import { leaderAccent } from './leaderAccent.js';

// THE LEADER BOX: one face (mockup 124, approved 6 Dec 2026).
//
// The Leader was rebuilt around his growth: one focus at a time, one line to
// try each day. So Home holds that and nothing else: the focus strand's hue,
// the focus title and today's line, and a tap opens the Leader. The second
// face (his situation, with its daily question about work) is gone with the
// question itself; work stays in the background.
//
// ONE component, every idiom. The screens differ in their furniture (the
// Apple twin's grouped card, Command's bracketed frame, the summary card), so
// `variant` swaps the chrome and `head`/`door` let a surface with its own
// card grammar draw those parts its way; the face lives here once, from one
// view model (valsMission `leaderBox`).

const UI = 'var(--nv-font-ui)';
const S = 'var(--nv-font-serif)';

export function LeaderBox({ box, variant = 'apple', mob = false, bare = false, head: headFn = null, door = null }) {
  if (!box) return null;
  const face = box.face;
  const accent = leaderAccent(box);
  const apple = variant === 'apple';

  const head = headFn ? headFn({ label: face.label, chip: face.chip || null, soon: box.soon ? `${box.soon.label} ${box.soon.words}` : null, dots: null, accent: `var(${accent})` }) : (
    <div style={css('display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', ...(apple
        ? { font: `600 10.5px ${UI}`, letterSpacing: '.08em', textTransform: 'uppercase', color: `var(${accent})` }
        : { font: 'var(--nv-micro-m)', letterSpacing: 'var(--nv-micro-track)', color: `var(${accent})`, textTransform: 'uppercase' }) }}
      >
        {/* the strand's own block, as his Leader page draws it */}
        {face.strand && <i aria-hidden="true" style={{ width: '10px', height: '10px', borderRadius: '3px', background: `var(${accent})`, flex: 'none' }} />}
        {face.label}
      </span>
      {/* WHY IT IS AT THE TOP. Inside the hour before a work block this card
          jumps the Home order (src/workBlock.js); without a word saying so,
          a panel that reorders itself reads as a layout bug. */}
      {box.soon && (
        <span style={{ font: apple ? `600 10.5px ${UI}` : 'var(--nv-micro-m)', letterSpacing: '.06em',
          textTransform: 'uppercase', color: 'var(--nv-gold)' }}>
          {box.soon.label} {box.soon.words}
        </span>
      )}
      {face.chip && <span style={{ font: apple ? `600 10px var(--nv-font-mono)` : 'var(--nv-micro-s)', letterSpacing: '.1em', color: 'var(--nv-ink60)', textTransform: 'uppercase' }}>{face.chip}</span>}
    </div>
  );

  // the face: the focus title, today's line in the serif, and where it fits
  const body = (
    <Interactive as="div" onClick={box.openLeader || undefined} role={box.openLeader ? 'button' : undefined}
      aria-label={box.openLeader ? `${face.title}. Open the Leader` : undefined}
      base={{ cursor: box.openLeader ? 'pointer' : 'default', marginTop: '9px' }}>
      <div style={{ animation: 'fadeUp var(--nv-dur-fast) var(--nv-ease)' }}>
        <div style={{ font: apple ? `600 17px ${UI}` : `500 19px ${S}`, lineHeight: 1.25, color: 'var(--nv-ink)' }}>{face.title}</div>
        {face.line && <p style={{ margin: '8px 0 0', font: `italic 450 15px/1.45 ${S}`, color: 'var(--nv-ink)' }}>{face.line}</p>}
        {face.foot && <p style={{ margin: '7px 0 0', font: `450 12px/1.5 ${UI}`, color: 'var(--nv-ink60)' }}>{face.foot}</p>}
      </div>
    </Interactive>
  );

  const actions = !box.openLeader ? null : door ? <div style={{ marginTop: '12px' }}>{door(box.openLeader)}</div> : (
    <div style={css('margin-top:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap')}>
      <Interactive as="span" onClick={box.openLeader}
        base={{ cursor: 'pointer', font: apple ? `600 13px ${UI}` : 'var(--nv-micro-m)', letterSpacing: apple ? '.01em' : 'var(--nv-micro-track)', padding: apple ? '9px 18px' : '8px 13px', borderRadius: apple ? '999px' : '7px', background: apple ? 'rgba(255,255,255,.07)' : 'transparent', color: 'var(--nv-ink60)', border: '1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent)' }}
        hoverStyle={{ color: 'var(--nv-ink)' }}
      >{apple ? 'Open the Leader' : 'OPEN THE LEADER'}</Interactive>
    </div>
  );

  // BARE: the same head, face and door without this lit panel, for a
  // surface that supplies its own card material (the summary Home's
  // .nv-sum-card). Every other caller leaves it off and keeps the panel.
  if (bare) return <div style={{ minWidth: 0 }}>{head}{body}{actions}</div>;

  return (
    <section
      className="nv-glow"
      style={{
        marginTop: '18px',
        padding: mob ? '15px 16px 13px' : '18px 20px 16px',
        ...glowPanel(accent, { radius: apple ? '16px' : 'var(--nv-radius)' }).style,
      }}
    >
      {head}
      {body}
      {actions}
    </section>
  );
}
