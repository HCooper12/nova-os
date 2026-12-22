import { useEffect, useLayoutEffect, useRef } from 'react';
import { css } from './css.js';
import { GlassButton } from './GlassButton.jsx';
import { StageCard } from './StageCard.jsx';
import { useSheetDrag } from './useSheetDrag.js';
import { buildIn } from './handoff.js';

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// TAP TO ENLARGE — his ask from the car (14 Sep 2026): a panel on the glass
// should grow into something readable under a thumb, "Apple-like transitions
// too." The card MORPHS from the exact rect he tapped into this sheet with
// FLIP — the same shared-element technique the Library shelf already uses
// (src/useFlipList.js, once Library's useShelfFlip): render the sheet at its FINAL box,
// invert that into a transform that lands it exactly over the tapped card
// (transform-origin pinned to the top-left corner, so translate+scale line up
// exactly), then animate the transform back to none. The box never changes
// SIZE during the animation, only its transform — so it composites instead
// of reflowing.
//
// Drag-to-dismiss reuses the house `useSheetDrag` hook (ExerciseSheet.jsx,
// PortionSheet.jsx) — its own throw-off-the-bottom-or-spring-back physics is
// the established answer to "swipe a sheet down"; a deliberate dismiss
// (scrim tap, Close, Escape) instead reverses the FLIP back into the card it
// grew from, or fades if that card is no longer on screen.
//
// `children` in place of `card` (25 Sep 2026): the same morph, drag and
// dismissal for any surface that grows out of a card, such as the planned
// week behind Train's "Hard sets this week". `label` names the dialog then.
// `title` puts the sheet's name on the Close's own line (mockup 147), with a way
// back beside it when the sheet holds more than one page; `tall` gives it the
// room a page needs.
export function GlassSheet({ card, originEl, onClose, label, children, scrollRef, title, onBack, tall }) {
  const drag = useSheetDrag(onClose, { threshold: 80 });
  const closing = useRef(false);
  const bodyRef = useRef(null);

  // grow in from the tapped card's rect
  useLayoutEffect(() => {
    const el = drag.sheetRef.current;
    if (!el) return;
    el.style.transformOrigin = '0 0';
    const first = originEl && document.body.contains(originEl) ? originEl.getBoundingClientRect() : null;
    if (!first || reducedMotion()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion() ? 1 : 220, easing: 'ease-out' });
      buildIn(bodyRef.current, { startDelay: 60 }); // a no-op under reduced motion
      return;
    }
    const last = el.getBoundingClientRect();
    const dx = first.left - last.left, dy = first.top - last.top;
    const sx = first.width / last.width, sy = first.height / last.height;
    const anim = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.85 },
       { transform: 'none', opacity: 1 }],
      { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'both' },
    );
    // release the animation's hold once it lands, or the drag handlers'
    // direct style.transform writes would be fighting a still-active effect
    anim.finished.catch(() => {}).then(() => anim.cancel());
    // THE SHEET IS BUILT AS IT LANDS (4 Nov 2026, the reel work, round 3):
    // filmed at 5x slow, the sheet popped in at 85% opacity with every panel
    // and bar already finished, a double exposure over the page behind. Now
    // the glass arrives first and its contents rise in after it, the same
    // build the screens use (src/handoff.js; nothing under reduced motion)
    buildIn(bodyRef.current, { startDelay: 90 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // deliberate dismiss: reverse the morph back into the origin card if it's
  // still on screen, otherwise a plain fade — never a hard cut
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    const el = drag.sheetRef.current;
    if (!el) { onClose(); return; }
    // WHERE IT IS, NOT WHERE IT WAS GOING (10 Nov 2026, the "why iPhone feels
    // so smooth" reel, detail five). A close tapped while the sheet was still
    // growing used to start from the finished box: the sheet jumped to full
    // size and then shrank. Read what is on screen, drop the grow, and leave
    // from there.
    const cs = getComputedStyle(el);
    const here = { transform: cs.transform && cs.transform !== 'none' ? cs.transform : 'none', opacity: cs.opacity || 1 };
    el.getAnimations?.().forEach((a) => a.cancel());
    if (reducedMotion()) {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out' }).finished.catch(() => {}).then(onClose);
      return;
    }
    const first = originEl && document.body.contains(originEl) ? originEl.getBoundingClientRect() : null;
    if (!first) {
      // a UI exit eases out, quick (never ease-in: it holds the sheet still
      // for the first beat of a dismiss he asked for; fluidity audit, 2 Nov)
      el.animate([here, { transform: here.transform, opacity: 0 }], { duration: 160, easing: 'cubic-bezier(.23,1,.32,1)' }).finished.catch(() => {}).then(onClose);
      return;
    }
    const last = el.getBoundingClientRect();
    const dx = first.left - last.left, dy = first.top - last.top;
    const sx = first.width / last.width, sy = first.height / last.height;
    el.animate(
      [here,
       { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0.4 }],
      { duration: 300, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' },
    ).finished.catch(() => {}).then(onClose);
  };

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    // the sheet owns scroll while it's open — the station behind it must not move
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!card && !children) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={label || card?.label || 'Expanded panel'} onClick={close}
      style={css('position:fixed;inset:0;z-index:145;display:flex;align-items:flex-end;justify-content:center;background:color-mix(in srgb, var(--nv-void) 70%, transparent);backdrop-filter:blur(10px);animation:fadeIn var(--nv-dur-base) var(--nv-ease)')}>
      <div ref={(el) => { drag.sheetRef.current = el; if (scrollRef) scrollRef.current = el; }} data-sheet="" onClick={(e) => e.stopPropagation()}
        style={css('width:100%;max-width:560px;' + (tall ? 'height:calc(100dvh - 74px);max-height:100dvh;' : 'max-height:86vh;') + 'overflow-y:auto;-webkit-overflow-scrolling:touch;border-radius:var(--nv-radius) var(--nv-radius) 0 0;border:1px solid color-mix(in srgb, var(--nv-ink) 12%, transparent);border-bottom:none;background:var(--nv-bg1);box-shadow:0 -30px 80px -30px rgba(0,0,0,.9);padding:0 16px calc(18px + env(safe-area-inset-bottom))')}>
        {/* the grab zone: handle + close, sticky so it stays under the thumb
            while a tall card scrolls beneath it */}
        {/* the grabber in the middle, Close in its corner (ExerciseSheet's
            review finding 5: a grabber pinned left reads as carelessness).
            Pinned 6px ABOVE the scroll edge (top/margin -6, padding +6):
            at top:0 Chrome left a ~3px seam under the rounded top where
            scrolled content showed through (seen at 375px, 25 Sep). The
            handle sits exactly where it did. */}
        <div {...drag.handleProps} style={{ ...drag.handleProps.style, position: 'sticky', top: '-6px', marginTop: '-6px', zIndex: 2, background: 'var(--nv-bg1)', display: 'grid', gridTemplateColumns: title ? 'minmax(0, 1fr) auto' : '1fr auto 1fr', alignItems: 'center', padding: '16px 0 8px' }}>
          {title && <span aria-hidden="true" style={css('grid-column:1 / -1;justify-self:center;margin:-4px 0 10px;width:36px;height:5px;border-radius:3px;background:color-mix(in srgb, var(--nv-ink) 22%, transparent)')} />}
          {title ? <span style={css('display:flex;align-items:center;gap:10px;min-width:0;font:700 22px var(--nv-font-ui);letter-spacing:-.02em;color:var(--nv-ink)')}>{onBack && <GlassButton glyph="left" size={34} label="Back" onClick={onBack} />}<span style={{ minWidth: 0 }}>{title}</span></span> : <span />}
          {!title && <span aria-hidden="true" style={css('width:36px;height:5px;border-radius:3px;background:color-mix(in srgb, var(--nv-ink) 22%, transparent)')} />}
          <span style={{ justifySelf: 'end' }}>
            {/* a sheet closes with × (mockup 144) */}
            <GlassButton glyph="x" size={34} label="Close" onClick={close} />
          </span>
        </div>
        <div ref={bodyRef} style={css('padding-bottom:10px')}>
          {children || <StageCard card={card} size="full" />}
        </div>
      </div>
    </div>
  );
}
