import { useRef } from 'react';
import { prefersReducedMotion } from './inboxLeave.js';

// THE BODY MAP'S TAP (mockup 137), shared by both idioms' Train cards.
/**
 * A tap on the figure: a muscle with a sheet opens it; one with nothing this
 * week points at its line in Last worked, which lights for a moment.
 */
const LIT_MS = 1600; // nvBwLit's duration (index.css)
export function useBodyTap(b) {
  const lwRef = useRef(null);
  const onTap = (g) => {
    if (b.hasSheet(g)) { b.open(g); return; }
    const rows = [...(lwRef.current?.querySelectorAll('li[data-muscles]') || [])];
    const row = rows.find((li) => li.dataset.muscles.split(',').includes(g));
    if (!row) return;
    row.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    row.classList.remove('lit');
    void row.offsetWidth;
    row.classList.add('lit');
    // the highlight is a moment, not a state: it leaves after its own time,
    // and under reduced motion (a plain tint) it would otherwise stay for good
    clearTimeout(row._litTimer);
    row._litTimer = setTimeout(() => row.classList.remove('lit'), LIT_MS);
  };
  return { lwRef, onTap };
}

