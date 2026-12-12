import { css } from './css.js';
import { muscleVar } from './muscleHue.js';
import { PATTERNS } from './exerciseMotion.js';
import { FRONT, BACK, SILHOUETTE } from './bodyRegions.js';

// The target-muscle diagram — his ask, from a Lyfta screen recording: an
// exercise should SHOW what it trains, not just name the group it is filed
// under.
//
// Drawn here rather than fetched. An owned SVG costs nothing per view, works
// with no connection, themes correctly in one line, and carries no licence
// question — the alternative was embedding somebody else's rendered anatomy.
// It is deliberately stylised: at the size this renders (about 120px tall in
// a chat card) an accurate écorché reads as brown soup, while a clear blocked
// figure reads instantly, which is the entire job.
//
// Region ids are the vocabulary in server/lib/muscles.js. The two must agree:
// a muscle the server can name and this file cannot draw is invisible, which
// is why muscles.js is a closed list and the atlas test pins every id.

// The regions (FRONT, BACK) and the silhouette live in src/bodyRegions.js,
// shared with the week's body map on Train (mockup 137).

// Where each group pivots, in the SVG's own coordinates — the shoulder for an
// arm, the hip for a leg. These are the joints exerciseMotion.js rotates
// about; get one wrong and the limb swings from its elbow like a broken doll.
const JOINTS = { armL: '29px 50px', armR: '71px 50px', legL: '44px 112px', legR: '56px 112px', torso: '50px 108px' };

// One limb group: the silhouette part plus every lit muscle that rides on it,
// so a bicep rotates WITH the arm instead of hovering where the arm used to
// be. Everything not on a moving limb stays in the torso group.
function Group({ name, style, children }) {
  return (
    <g style={{ transformOrigin: JOINTS[name] || '50px 110px', transformBox: 'view-box', ...style }}>{children}</g>
  );
}

function shapesFor(regions, id, limb, side) {
  // a mirrored region belongs to BOTH arms — the left copy to armL, the
  // reflected copy to armR — so each side must be emitted separately
  const out = [];
  for (const sh of regions[id] || []) {
    const rides = sh.limb ? sh.limb + (side === 'R' ? 'R' : 'L') : 'torso';
    if (rides !== (limb === 'torso' ? 'torso' : limb)) continue;
    out.push({ d: sh.d, flip: side === 'R' && !!sh.mx });
    }
  return out;
}

function Paint({ shapes, fill, opacity }) {
  return shapes.map((s, i) => (
    <path key={i} d={s.d} fill={fill} opacity={opacity}
      transform={s.flip ? 'translate(100,0) scale(-1,1)' : undefined} />
  ));
}

function Figure({ view, primary, secondary, height, motion, cycle }) {
  const regions = view === 'front' ? FRONT : BACK;
  const GROUPS = [
    ['torso', null], ['armL', 'L'], ['armR', 'R'], ['legL', 'L'], ['legR', 'R'],
  ];
  const anim = (name) => {
    const to = motion?.[name === 'torso' ? 'torso' : name.startsWith('arm') ? (name === 'armL' ? 'armL' : 'armR') : (name === 'legL' ? 'legL' : 'legR')];
    if (!to) return undefined;
    return { animation: `nvLimb-${name}-${cycle} 2.6s ease-in-out infinite alternate` };
  };
  return (
    <div style={css('display:flex;flex-direction:column;align-items:center;gap:4px')}>
      <svg viewBox="0 0 100 220" height={height} role="img"
        aria-label={`${view} view, highlighted: ${[...primary, ...secondary].join(', ') || 'none'}`}
        style={{ display: 'block', overflow: 'visible' }}>
        {GROUPS.map(([g, side]) => {
          const parts = SILHOUETTE.filter((sp) => sp.part === g);
          // each muscle painted in ITS OWN hue — the same token the 3D
          // figure, the legend and the volume bars use, so coral is always
          // the chest and teal always the back
          const sec = secondary.map((id) => [id, shapesFor(regions, id, g, side)]).filter(([, sh]) => sh.length);
          const pri = primary.map((id) => [id, shapesFor(regions, id, g, side)]).filter(([, sh]) => sh.length);
          if (!parts.length && !sec.length && !pri.length) return null;
          return (
            <Group key={g} name={g} style={anim(g)}>
              {parts.map((sp, i) => <path key={i} d={sp.d} fill="currentColor" opacity="0.15" />)}
              {sec.map(([id, sh]) => <Paint key={`s-${id}`} shapes={sh} fill={muscleVar(id)} opacity={0.42} />)}
              {pri.map(([id, sh]) => <Paint key={`p-${id}`} shapes={sh} fill={muscleVar(id)} opacity={0.92} />)}
            </Group>
          );
        })}
      </svg>
      <span style={css('font:var(--nv-micro-s);letter-spacing:var(--nv-micro-track);opacity:.4')}>{view.toUpperCase()}</span>
    </div>
  );
}

// `views` comes from the server (muscles.js decides which sides are worth
// drawing) so a lift that only trains the front never shows an empty back.
//
// `pattern` is optional and may be null — a lift whose movement we cannot
// classify, or an isometric hold, shows the static diagram. A plausible-
// looking wrong animation would be worse than none, because form is exactly
// what he would copy off it.
export function BodyMap({ muscles, height = 128, pattern = null, animate = true }) {
  if (!muscles || !(muscles.views || []).length) return null;
  const { primary = [], secondary = [], views } = muscles;
  const motion = (animate && pattern && PATTERNS[pattern]) || null;
  const cycle = pattern ? String(pattern).replace(/[^a-z0-9]/gi, '') : 'none';

  // Keyframes are emitted per pattern, next to the figure that uses them.
  // Injecting into a global stylesheet would leak across every card on screen
  // and outlive the one that needed it.
  const keyframes = motion ? ['torso', 'armL', 'armR', 'legL', 'legR']
    .filter((g) => motion[g])
    .map((g) => `@keyframes nvLimb-${g}-${cycle}{from{transform:none}to{transform:${motion[g]}}}`)
    .join('') : '';

  return (
    <div style={css('display:flex;gap:14px;align-items:flex-start')}>
      {/* Motion is a nicety, never the information — anyone who has asked
          their system to stop animating gets the diagram standing still, and
          it still answers the question. */}
      {keyframes && <style>{`@media (prefers-reduced-motion:no-preference){${keyframes}}`}</style>}
      {views.map((v) => (
        <Figure key={v} view={v} primary={primary} secondary={secondary} height={height}
          motion={motion} cycle={cycle} />
      ))}
    </div>
  );
}

// The legend that makes the two colours mean something. Without it a viewer
// has to guess whether magenta is "more" or "less" — and the whole point of
// the card is to answer a question, not pose one.
export function MuscleLegend({ muscles }) {
  if (!muscles) return null;
  // a worked muscle is a solid swatch of its own hue; a supporting one the
  // same hue as an outline — the figure's rule, in the legend's words
  const chip = (label, colour, support) => (
    <span key={label} style={css(`display:inline-flex;align-items:center;gap:5px;font:var(--nv-micro-m);color:${colour};opacity:${support ? .8 : 1}`)}>
      <span style={css(`width:7px;height:7px;border-radius:2px;background:${support ? 'transparent' : colour};box-shadow:inset 0 0 0 1.5px ${colour}`)} />{label}
    </span>
  );
  return (
    <div style={css('display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:6px')}>
      {(muscles.primaryLabels || []).map((l, i) => chip(l, muscleVar(muscles.primary?.[i]), false))}
      {(muscles.secondaryLabels || []).map((l, i) => chip(l, muscleVar(muscles.secondary?.[i]), true))}
    </div>
  );
}
