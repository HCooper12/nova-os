// THE ONE SEAM between a step card and the app (mockup 134). A card is drawn
// by code panels (novaMacFacts.codePanels → NovaMac.CodeBody), which carry
// data only; opening the portal, the connection and Screen Sharing's state
// live on App. App fills this once at boot (App.componentDidMount); a card
// reads it at render. Nothing else goes through here.

let bridge = { open: null, conn: () => null, status: () => null };

export function setPortalBridge(b) { bridge = { ...bridge, ...(b || {}) }; }

/** Open the portal over this screen (rect: the card picture it grows from). */
export function openPortal(opts) { if (bridge.open) bridge.open(opts || {}); }
export function portalConn() { try { return bridge.conn(); } catch { return null; } }
export function portalStatusNow() { try { return bridge.status(); } catch { return null; } }
