import { useState } from 'react';
import { BodyFatEstimator } from './screens/NumbersEditor.jsx';
import './settings.css';

// LOOK AGAIN (mockup 147 frame 6): the same photo guide he used the first time,
// opened from the finish line it moves. One pick and the plan is worked out again.
export default function LookAgain({ look, onDone }) {
  const [state, setState] = useState('');
  const f = look.facts;
  return (
    <div className="nv-cc-sheet nv-cc-in">
      <p className="nv-cc-cap">Go by the mirror today. Picking the same one again still counts: you weigh less now, so it means something new.</p>
      {/* the guide's sizes and accent are settings.css's, kept on .nv-set */}
      <div className="nv-set" style={{ padding: 0, margin: 0, background: 'none', minHeight: 0 }}><BodyFatEstimator sex={f.sex} heightCm={f.heightCm} start={f} onClose={onDone}
        onUse={(change) => { setState('saving'); look.save(change).then(onDone, (e) => setState(`Not saved: ${e?.message || 'the Mac did not answer'}`)); }} /></div>
      {state && <p className="nv-cc-cap" role="status">{state === 'saving' ? 'Saving and working the plan out again' : state}</p>}
    </div>
  );
}
