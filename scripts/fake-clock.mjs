// A SCRATCH SERVER ON ANOTHER DAY. Preloaded into node, this starts the
// process's clock at FAKE_NOW and lets it run on from there, so a scratch
// server (scripts/scratch-server.mjs) computes "today", "this week" and its
// schedulers' ticks as of that moment. Used on 13 Dec 2026 to rehearse the
// Monday check-in on a copy of his data the night before it ran: the run
// fired 90 s after boot (fake 07:32), and the rehearsal found a week that
// lost its chart once it moved into the history (6504f5e4).
//
//   FAKE_NOW=2026-12-14T07:31:00+11:00 \
//   NODE_OPTIONS="--import $PWD/scripts/fake-clock.mjs" \
//   node scripts/scratch-server.mjs --port 4179 --scratch /tmp/monday --keep
//
// Only `new Date()` with no arguments and `Date.now()` move; a date built
// from a value is that value. Never preload this into the live server.
const start = Date.parse(process.env.FAKE_NOW || '');
if (!Number.isNaN(start)) {
  const RealDate = Date;
  const offset = start - RealDate.now();
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(RealDate.now() + offset); else super(...a); }
    static now() { return RealDate.now() + offset; }
  }
  globalThis.Date = FakeDate;
}
