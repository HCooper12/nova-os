// THE PORTAL'S KEYS AND ENDINGS (mockup 134, design/PORTAL-STUDY.md).
//
// Apple's Screen Sharing speaks RFB, and RFB keys are X11 keysyms: printable
// Latin-1 is its own code point, everything else in Unicode is 0x01000000 +
// the code point, and the named keys (Esc, Tab, Return, the arrows, Command)
// have their own numbers. His phone keyboard types characters; this turns
// each one into what the Mac expects. Pure; tested in
// server/test/portalClient.test.js.

export const KEYSYM = {
  esc: 0xff1b,
  tab: 0xff09,
  ret: 0xff0d,
  backspace: 0xff08,
  left: 0xff51,
  up: 0xff52,
  right: 0xff53,
  down: 0xff54,
  shift: 0xffe1,
  // Super_L: what a Mac's Screen Sharing usually takes as Command. Not yet
  // checked against his Mac (Screen Sharing was off when this was written).
  cmd: 0xffeb,
};

/** The keysym for one typed character, or null for a control character
 *  with no meaning on the Mac. */
export function keysymFor(ch) {
  if (typeof ch !== 'string' || !ch) return null;
  if (ch === '\n' || ch === '\r') return KEYSYM.ret;
  if (ch === '\t') return KEYSYM.tab;
  const cp = ch.codePointAt(0);
  if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) return cp;
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return null;
  return 0x01000000 + cp;
}

/** Split typed text into characters the way the Mac receives them (one
 *  keysym per code point, so an emoji is one key, never two halves). */
export function keysymsFor(text) {
  const out = [];
  for (const ch of String(text || '')) {
    const k = keysymFor(ch);
    if (k !== null) out.push(k);
  }
  return out;
}

// WHY IT ENDED. The relay (server/lib/macPortal.js) closes the socket with
// one of these codes; every ending says why, in his words (mockup 134, "The
// words"). `again` says whether "Open it again" makes sense; `password`
// sends him back to the password sheet; `silent` ends without a word (he
// closed it, or a live picture on a card reached its limit and reconnects).
export const ENDINGS = {
  4401: { text: "Your Mac didn't accept that password.", password: true },
  4404: { text: 'Your Mac stopped sharing its screen.', again: false, off: true },
  4408: { text: 'Closed after 10 quiet minutes. Open it again when you need it.', again: true },
  4409: { text: 'Opened on another device, so this one closed.', again: true },
  4410: { text: 'An hour is the limit. Open it again to carry on.', again: true },
  4415: { text: "Your Mac's Screen Sharing asks for a sign-in Nova does not speak yet.", again: false },
  4502: { text: "Your Mac's Screen Sharing answered in a way Nova did not expect.", again: true },
  4504: { text: "Your Mac's Screen Sharing did not answer.", again: true },
};

/** What to say when the portal's socket closes. `byHim` when he closed it. */
export function endingFor(code, { byHim = false, everLive = false } = {}) {
  if (byHim || code === 1000) return { text: '', silent: true };
  const known = ENDINGS[code];
  if (known) {
    // Screen Sharing off before anything was shown is the setup state, not
    // an ending: the portal shows how to turn it on instead
    if (code === 4404 && !everLive) return { ...known, text: '', setup: true };
    return known;
  }
  if (code === 4400) return { text: '', silent: true };
  if (code === 1006 || code === 1001) return { text: 'I lost the connection to your Mac.', again: true };
  return { text: `The connection to your Mac closed (${code || 'no code'}).`, again: true };
}
