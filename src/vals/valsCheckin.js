import { checkinCached } from '../checkinFacts.js';
import { localDateISO } from '../localDate.js';

// THE MONDAY CHECK-IN'S PAGE AND DOOR (mockup 136, approved 13 Dec 2026).
// Style-independent: the page is pushed over Fuel in either idiom (the
// summary Fuel draws it, and so does the cupertino one), from the same
// model Home's card reads (valsMission's checkinCard, src/checkinFacts.js).
// (a stage's signature; it reads only App state)
export function valsCheckin(app, _ctx, _v) {
  const st = app.state;
  const data = st.fuelCheckin;
  const model = data ? checkinCached(data, localDateISO()) : null;
  const L = model?.latest || null;
  const recId = L?.next?.proposal?.id || null;
  return {
    checkinPage: {
      open: st.fuelView === 'checkin' && st.screen === 'recipes',
      state: st.fuelCheckinState || 'idle',
      error: st.fuelCheckinError || null,
      model,
      busy: !!st.checkinBusy,
      // the idiom's own card surface: Summary's glass, or the cupertino pane
      pane: st.novaStyle !== 'summary',
      back: () => app.closeFuelRecipes(),
      answer: (kind) => app.checkinAnswer(recId, kind),
      reopen: (id) => app.checkinAnswer(id, 'reopen'),
      talk: recId ? () => app.talkAboutCheckin(L) : null,
    },
    checkinDoor: L ? { sub: model.door.sub, wait: L.status === 'wait', open: () => app.openFuelCheckin() } : null,
  };
}
