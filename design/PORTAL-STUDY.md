# Your Mac from your phone: the portal study (8 Dec 2026)

Source: instagram.com/reel/DgjETGTBTBA (@loya, 42 s, "day 51 of building an
ADE that mogs claude desktop to oblivion"). The second Loya OS reel he has
sent; the first is `design/LOYA-OS-STUDY.md`. The 1080p file was pulled and
read at two frames a second (84 frames) for the words on screen; the speech
was transcribed. The reel is a phone held in front of a laptop, so some
strings are cut off at the phone's edge. Anything I could not read is left
out, never guessed.

His brief (8 Dec): analyse the reel, then build this capability into Nova,
working backwards from the final product shown in the reel.

---

## 1 · What the reel shows, beat by beat

**0:00 to 0:03, the card in the chat (phone).** The CEO chat, header "Jobs ·
1 working". Under the assistant's message sits a card with a glowing edge: a
pill "● Live · your Mac" over a live picture of the Mac's whole screen, a
close ×, and below it the step in two lines, "Open button" / "On your Mac",
with one button, "Open". The message above it is the agent proposing its own
next change: "on the Mac, that card becomes a plain 'Do this on your Mac'
step with an Open button, and it stays in the chat marked done instead of
disappearing. Your phone keeps the portal exactly as it is now."

**0:03 to 0:06, what is waiting on the Mac.** A job chat, "Set up Loom". The
agent installed Loom with Homebrew and macOS put up its own box: "'Loom' is an
app downloaded from the Internet. Are you sure you want to open it? …Apple
checked it for malicious software and none was detected." Cancel / Open. The
job shows a checklist with a counter, "1/5 DONE": Installed (ticked), Opened
past the macOS box (the current step, ringed), Signed in with Google;
Screen, camera, mic allowed; 5-second test. Under it, "Running in the
background: loom's window to appear · 15 min", and the line "Next: I'm
watching for Loom's window and will start the Google sign-in as soon as it
opens."

**0:06 to 0:12, the portal (phone).** Open fills the phone with the Mac's
screen, zoomed so the box is large enough to tap. Top left: × and a "● Live"
pill. Along the foot, a floating key row: keyboard, Esc, Tab, Return, ⌘, ‹,
›, and a fit button. He taps Open on the box through the phone and the box
goes on the Mac. Behind it, the job's own card reads "Click Open on the Loom
box · On your Mac", and the agent's reason for not doing it itself:

> I'm leaving that click to you, for two reasons. It's macOS's own security
> check asking a person to OK an app from the internet. And you're at the Mac
> right now, so your rules say I don't touch your mouse or keys. Clearing the
> quarantine flag to skip the box would just get around that same check, so
> I won't do that either.

**0:13 to 0:17, the next step arrives.** Zoomed out, the whole Mac screen fits
the phone (letterboxed). Loom's "Log in to Loom" window opens on the Mac (Log
in / Sign up). He zooms in and taps through it from the phone.

**0:17 to 0:22, general use.** He drives Chrome on the Mac from the phone:
his own web dashboards, a calendar of posts. The portal is not limited to the
job's window.

**0:22 to 0:42, why he built it (speech).** "What I know this is most useful
for is if you need to sign in to some kind of website or something, but
you're not at your Mac, or if you need to allow some kind of permission.
That's basically why I built it, because I was sick of Claude telling me,
hey, I can't sign in."

## 2 · The behaviours underneath, in order of value to him

1. **A wall only a person can pass stops being a dead end when he is away.**
   Sign-ins, macOS permission and security boxes, a two-factor code. The
   agent names the step, he does it from wherever he is, the job carries on.
2. **The step arrives where he already is**, as a card in the conversation
   with a live picture of the Mac and one button. No separate app, no
   separate sign-in, no hunting for the window.
3. **The portal is his hand, not the agent's.** The agent says plainly that it
   will not take that click, and why: it is a check meant for a person, and
   it will not get around the check by another road (the quarantine flag).
4. **Code watches for the result** ("I'm watching for Loom's window") and the
   job moves on by itself; the step stays in the thread marked done.
5. **A phone-sized control surface for a desktop:** zoom onto what matters,
   tap to click, the keys a phone keyboard lacks (Esc, Tab, Return, ⌘,
   arrows), fit to see everything.
6. **Presence.** The agent knows whether he is at the Mac and behaves
   differently (it does not touch the mouse while he is there).

## 3 · Where Nova stands (read in code, 8 Dec)

- **The wall already exists in Nova, and today it needs him at the Mac.**
  `server/lib/watchAuth.js` lends Nova's browser cookies to the Watcher; when
  `~/.nova-browser` is signed out of Instagram, `signInHint()` says "It needs a
  one-time Instagram sign-in in Nova's own browser window on the Mac, then
  send the link again". `POST /api/browser/sign-in` (`server/routes/ingest.js`)
  opens that window with `openSignInWindow()` (`server/lib/browserResearch.js`,
  a visible Chrome on Nova's profile, "his hands on the keyboard"). From his
  phone, that window is unreachable. This is the reel's exact case, and the
  first real caller.
- **The second wall: macOS asking.** `server/lib/macHand.js` (Clicky): the
  first time Nova drives Music, macOS asks "node wants access to control
  Music" and nothing works until he clicks OK; the outcome is kept in
  `data/mac-hand.json`. Same shape: a box only a person can answer.
- **Doctrine already matches the reel's refusal.** macHand's header: "no
  clicking on the screen: that would make the model the actor on his real
  desktop, which is a different decision, and his." The portal keeps that
  line. The model never drives the pointer; the portal carries his taps
  only.
- **Frames through the server have a precedent.** `server/lib/cameraRelay.js`
  carries his phone's camera to the Mac as JPEG frames. The portal is the
  other direction, and it needs input too, so it is a different pipe.
- **Saying something first has a door.** `server/lib/alerts.js` (tier now:
  island, push, first spoken line; one action) is where "your Mac needs you"
  goes, so it obeys quiet hours, the notification policy and the demotion
  bar like everything else.
- **Presence half exists.** The client tells the server when he is at the Mac
  (`ctx.fromMac`, `server/lib/verbs.js`). The Mac itself can say how long since
  its keyboard or mouse was touched (`ioreg` HIDIdleTime): 76,932 s (21 h) at
  08:15 on 8 Dec, while he was talking to me from elsewhere.
- **The Mac was locked** at 08:16 on 8 Dec (`CGSSessionScreenIsLocked` true).
  Any design that cannot show and pass the lock screen fails on the first
  day.
- **Screen Sharing is off** (nothing on 127.0.0.1:5900). There is no click
  tool on the Mac (no `cliclick`). The server runs as `/usr/local/bin/node`
  under launchd (`com.novaos.server`).

## 4 · The engine: Apple's Screen Sharing, relayed by Nova

Two ways to put the Mac's screen on his phone:

- **Nova captures and clicks itself** (a helper using ScreenCaptureKit and
  synthetic events). It needs the Screen Recording and Accessibility grants,
  which only a person at the Mac can give. Since macOS 15, third-party screen
  capture is also asked about again periodically (my understanding: monthly,
  not checked on macOS 27), and only a person at the Mac can answer, which is
  the exact moment the portal exists for. A locked screen shows nothing and
  takes no password.
- **Apple's own Screen Sharing** (screensharingd, a standard RFB/VNC server)
  does the capture and the input. It shows the lock screen and accepts his
  password there, wakes the display, and is Apple's to maintain. It needs one
  switch in System Settings, once, at the Mac.

**Chosen: Apple's.** Nova's server signs in to it on 127.0.0.1:5900 (Apple
Remote Desktop authentication, security type 30, his Mac account) and relays
the stream to the phone over a WebSocket, behind the same token as every
route plus a single-use ticket. The phone draws it with noVNC (MPL-2.0), and
Nova draws everything around it. The phone never sees the Mac password after
the first time; the Mac keeps it in its own Keychain.

Not checked until Screen Sharing is on: that macOS 27 still offers type 30
(macOS 13 and 14 did); how fast the picture is over the tailnet away from
home (Apple's server sends the full Retina frame to third-party clients);
how ⌘ maps (Apple usually takes Meta or Super as Command).

## 5 · What to take, and what to leave

**Take:**
- The card: "● Live · your Mac", a live picture, the step in his words,
  where ("On your Mac"), one button. In the thread where the job spoke, and
  on Home while it waits (a moment, not a banner).
- The portal: the Mac full screen on the phone, opening zoomed onto the
  window that needs him when Nova knows where it is; pinch, double-tap to
  fit; tap is a click; the key row (keyboard, Esc, Tab, Return, ⌘, ← →,
  fit).
- The two refusals, as Nova's own rule: Nova never takes a click meant for
  a person, and never gets around a check by another road.
- Code watches for the result and marks the step done in place; the job
  continues; the card stays in the thread, done.
- General use: "show me my Mac" opens the portal with no step attached.

**Leave:**
- The model driving the pointer. Not in the reel either, and not Nova's.
- A portal that stays open: it closes itself after 10 quiet minutes and
  after an hour, and a second device replaces the first.
- Anything that stores the screen. The receipt says when, how long, how
  many taps; never what was on screen or what he typed.

## 6 · The most powerful door Nova will have

Whoever opens the portal controls the Mac. The fences, all in code:
the Bearer token (every route), a 30-second single-use ticket for the socket
(browsers cannot send the header on a WebSocket), the relay only ever dials
127.0.0.1, one controlling session at a time, idle and hour limits, a receipt
per session (`data/portal/sessions.jsonl`), Apple's own Screen Sharing
indicator in the Mac's menu bar while anyone is in, the Mac password only in
the macOS Keychain, and the portal is never on the Funnel door (the wrist door
on 10000 is the only public one). A view-only connection (the card's live
picture) has its taps dropped by the server, not just by the phone.

## 7 · Built from the end backwards

1. **The finished moment** (mockup 134): the step card in the thread and on
   Home, the portal with the key row, the done state, and the honest states
   (Screen Sharing off, the Mac's password once, the Mac locked).
2. **The relay** (`server/lib/rfb.js`, `server/lib/macPortal.js`,
   `server/routes/portal.js`): status, the Keychain sign-in, tickets,
   sessions, receipts, the socket.
3. **The steps** (`server/lib/macSteps.js`): any lane raises "a step on your
   Mac" with a check code can run; the check marks it done; the alert carries
   the one action, Open.
4. **The first callers:** Nova's browser sign-in (Instagram, TikTok, X), and a
   macOS permission box from the Mac hand.
5. **The phone:** the card, the portal screen, "show me my Mac".

What only he can do: switch Screen Sharing on, once, at the Mac.
