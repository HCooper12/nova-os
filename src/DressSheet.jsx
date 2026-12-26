/* eslint-disable react/no-danger */
import { useSheetDrag } from './useSheetDrag.js';
import { useExit } from './useExit.js';
import { Button } from './Controls.jsx';
import { sheetIconMarkup } from './dress/kit.js';
import './keepsake.css';

// THE SHEET OVER A DRESSED DAY (mockup 151 frame E): what is up today, when
// it comes down by itself, Take it down and Leave it up, over a 60% dim.
// Opened from the credit row on the day's card. Every word comes from the
// dress model (src/dressView.js `sheetFor`); the small pictures are the
// kit's own (markup only from the kit's constants).
export function DressSheet({ dress, onDown, onClose }) {
  const drag = useSheetDrag(onClose, { threshold: 80 });
  const exit = useExit(onClose);
  const s = dress?.sheet;
  if (!s) return null;
  return (
    <div ref={exit.scrimRef} className="nv-dsh" onClick={exit.close}>
      <div ref={(el) => { drag.sheetRef.current = el; exit.panelRef.current = el; }} className="nv-dsh-p" data-sheet=""
        role="dialog" aria-modal="true" aria-label="Today's decorations" onClick={(e) => e.stopPropagation()}>
        <div className="nv-dsh-grab" {...drag.handleProps} style={{ ...drag.handleProps.style }}><i aria-hidden="true" /></div>
        <h3>{s.title}</h3>
        <p className="nv-dsh-lead">{s.lead}</p>
        <ul>
          {s.items.map((it) => (
            <li key={it.part}>
              <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: sheetIconMarkup(dress.look, it.part) }} />
              <span>{it.label}{it.sub ? <small>{it.sub}</small> : null}</span>
            </li>
          ))}
        </ul>
        <Button onClick={onDown} haptic="commit"
          style={{ width: '100%', height: 50, minHeight: 50, borderRadius: 25, border: 0, font: '600 16.5px var(--nv-font-ui)', color: '#fff', background: 'linear-gradient(180deg, #e23b4e, #b1202f)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.25)', justifyContent: 'center' }}>
          Take it down
        </Button>
        <Button variant="ghost" onClick={exit.close}
          style={{ width: '100%', height: 44, minHeight: 44, marginTop: 8, border: 0, background: 'none', boxShadow: 'none', font: '600 15.5px var(--nv-font-ui)', color: 'var(--nv-dress-d3, var(--nv-gold))', justifyContent: 'center' }}>
          Leave it up
        </Button>
      </div>
    </div>
  );
}
