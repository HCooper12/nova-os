# Nova on the wrist (watchOS)

The first iteration of the native watch app, built to mockup 119
(`design/mockups/119-nova-wrist-round-two.html`): Talk (Home), Fuel,
Estimate, the Digital Crown portion, "Kept on the watch", "I can't reach
the Mac", and mockup 149 (`design/mockups/149-watch-meals-and-session.html`):
today's planned meals to tick, and the workout from begin to finish. Plus complications and Smart Stack cards. Watch-only: it talks
HTTPS straight to the wrist door on the Mac; there is no iPhone companion.

## Generate and build

The Xcode project is generated from `project.yml` and is not committed.

```sh
brew install xcodegen          # once
cd watch
xcodegen generate              # writes NovaWatch.xcodeproj
xcodebuild -project NovaWatch.xcodeproj -scheme NovaWatch \
  -destination 'platform=watchOS Simulator,name=<simulator>' build
xcodebuild -project NovaWatch.xcodeproj -scheme NovaWatch \
  -destination 'platform=watchOS Simulator,name=<simulator>' test
```

Targets: `NovaWatch` (app, `com.haydencooper.novaos.watch`),
`NovaWatchWidgets` (WidgetKit, `.widgets`), `NovaWatchTests` (Swift Testing).
Team `Q4N3XZ4J9T` (free personal team), App Group
`group.com.haydencooper.novaos.watch`, Keychain group
`$(AppIdentifierPrefix)com.haydencooper.novaos.watch.shared`. watchOS 26.0,
Swift 6 language mode, complete concurrency checking.

## Where the watch connects

Set by build configuration, never typed on the watch (`Config/*.xcconfig`
→ `NovaDoorURL` in Info.plist):

- Debug: `http://127.0.0.1:4195`, the scratch server's door
  (`node scripts/scratch-server.mjs --port 4174`). Debug alone allows local
  networking (`Info-Debug.plist`).
- Release: `https://haydens-macbook-pro.taild050ac.ts.net:10000`.

## Proof fixtures (Debug only)

`-novaFixture <name>` draws one screen with the mockup's exact content so
it can be photographed beside the mockup. The code is in
`NovaWatch/Debug/FixtureModels.swift`, inside `#if DEBUG`; a Release build
contains none of it.

```sh
xcrun simctl launch <udid> com.haydencooper.novaos.watch -novaFixture fuel
```

Names: `talk-rest`, `talk-listening`, `talk-thinking`, `talk-speaking`,
`talk-done`, `fuel`, `estimate`, `portion`, `offline-kept`, `unreachable`,
`pairing`, `widgets` (the face, w15), `widgets-stack` (w16).

Two more Debug-only arguments drive a live walk against the scratch server:
`-novaDoorURL <url>` (a dead port, to show the Mac out of reach) and
`-novaAction log-first|fuel`.

`w1` to `w4` are mockup 149's meal frames, `w10` a rest day, `w11` a finished day
with a best; the `g-` names are mockup 153's
workout, one per screen (`Debug/FixtureModels.swift`). `g-pace` and `g-rec-stack|bar|cup|first|all`
are the personal bests; `-novaAt 0.6` holds one at that second.

`-novaAction gym:<steps>` walks a workout by itself against the scratch server
(steps are listed in `AppModel.walk`; a number waits that many seconds), which is
how it is filmed: `xcrun simctl io <udid> recordVideo`.

`NovaWatchTouch` is the scheme with the touch tests. `LiveWalk` in it does a whole
workout by hand, Apple's Health sheets included, and is skipped unless
`TEST_RUNNER_NOVA_LIVE=1`: it logs real sets, so only ever against a scratch server.

## Meals and the workout: written here first, sent second

Every tick and every set is put in the queue on disk before it is sent
(`Shared/Store.swift`), so a dead spot in the gym, a sleeping Mac or a closed app
costs nothing. The workout is one session shared with the phone; how the two are
kept from undoing each other is `src/sessionMerge.js`. The extended session
(`physical-therapy`) keeps the app up with the wrist down for an hour at a time,
and a local notice taps the wrist if watchOS puts the app away in a rest.

## Recording to Apple Health (mockup 153)

`NovaWatch/WorkoutRecorder.swift` runs one HealthKit strength session beside Nova's
own sets, for heart rate, energy and the saved workout. Nova's sets never wait on it:
with Health off, or the session taken, the workout goes on and says so.

- watchOS allows one workout session at a time. Starting Apple's Workout app ends
  ours, and ours ends Apple's.
- The phone asks iOS to open the watch app when a workout begins there
  (`ios/App/App/NovaHealthPlugin.swift`). If the watch never answers, the phone says so.
- The free signing team can carry the HealthKit entitlement.

**The figures** (`NovaWatch/Figures/`) are pictures of Train's own 3D body, drawn by
`tools/wrist/render.mjs` and played at 30 a second. They are HEIC because watchOS
cannot open a WebP. A lift with no reel shows the still body with its muscle lit:
presses, leg machines, pull-ups and a few others move wrongly in the 3D figure
itself, so they are left out until that is fixed.

**The crown** turns the pages by itself: they are watchOS's own vertical pager, inside
the sideways one that holds the controls. A number is changed on a screen of its own
(`EditView`, a full-screen cover), with minus, plus and the crown, so the pager has no
claim on it. A weight or reps changed on the phone before the set is done is followed
(`Cursor.following`).

**The colour** is `NovaWatch/Field.swift`: every screen is filled edge to edge, a muscle
at full strength in its own part of the wheel. `FieldTests` keeps white readable on all of
them. `containerBackground(for: .tabView)` does nothing for a pager inside another, and
page positions read with `onGeometryChange` stick, so each page carries its own field and
`PageFields` lies under them. Its `Type` is the only type on these screens: one rounded
face, six sizes, nothing under 13.5. What is pressed stands on a solid tile of the field
(`Ink.tile`), and the figure goes behind it. A figure is an overlay on nothing (`Hero`):
given a size of its own it pushed the whole screen off the right edge.

## The face

- **Log food** (`nova.fuel`) opens Fuel; **Protein** does too; **Steps** opens the
  steps screen; the core opens Talk, listening.
- **Steps are the watch's own.** The motion chip is read on the face and in the app
  (`Shared/Steps.swift`) and added to Apple Health's last figure, so nothing waits
  for the phone. It needs Motion & Fitness allowed once, in the app.
- **The living core.** watchOS runs no animation in a complication, but it ticks a
  timer's text once a second, and `Shared/Fonts/NovaOrbit.ttf` draws the seconds as
  electrons (made by `make_orbit_font.py`). Wrist down, or Reduce Motion, it is still.

## Words that differ from the mockup on purpose

- 149 frame 6 (Rest) gains a round undo button beside "+30 s", for a Done tapped
  by mistake (his "consider any other refinements too", 23 Dec).

- w17 says "Your phone is out of reach." The watch reaches the Mac
  directly, so live it says "I can't reach the Mac. I will send this when
  it is back." (the fixture shows the mockup's sentence).
- w18 says "Logging and capture still work here." Capture is not built
  yet, so live it says "Logging still works here."
