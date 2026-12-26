# The dress kit

Nova decorates his own app for an occasion from approved parts (mockup 151
version 2, approved 26 Dec 2026; `design/OWN-ACCORD-PLAN.md` 6.4). A look is
data; this folder is the only code that draws one.

| File | What it is |
|---|---|
| `kitSets.js` | The nine parts and their closed sets, and the three approved looks. Shared with the server. |
| `spec.js` | `validateLook(spec)` → `{ look }` or `{ refused: [reasons] }`; `lookForDay(day, spec)` and `isSolemn(day)` (a solemn day gets no look, ever); `exampleLook(name)`. Pure. |
| `kit.js` | The drawings, ported from the mockup's own builders. Pure; markup only from the kit's constants. |
| `parts.jsx` | The parts as React components. |
| `Dress.jsx` | The one layer. |
| `dress.css` | All motion and placement. Transform and opacity only. |
| `chimeScore.js`, `chime.js` | The three chimes, on iOS's ambient session. |

The server's door is `server/lib/dressSpec.js` (`acceptProposedLook(raw, day)`), which imports the same sets and validator.

## The look

```js
{ id, occasion, lights, topper, garland, trim, backdrop, palette, headline, chime, arrival }
```

`id` is lower case letters, digits and hyphens (up to 40); `occasion` a plain
label (up to 60). Every part is required:

| Part | Keys |
|---|---|
| `lights` | `coloured-bulbs` (with a gold star and a bauble), `fairy-lights` (with a mirror ball), `bunting` (with a rosette) |
| `topper` | `wreath`, `candles`, `sparkler-ring` |
| `garland` | `pine`, `silver-tinsel`, `candle-lights` |
| `trim` | `gold-tinsel`, `rose-ribbon`, `silver-stars` |
| `backdrop` | `summer-night`, `candle-dusk`, `fireworks` |
| `palette` | `christmas`, `birthday`, `new-year` |
| `headline` | `gold-leaf`, `rose-gold`, `silver-leaf` |
| `chime` | `christmas-bells`, `music-box`, `midnight-bell` |
| `arrival` | `standard` |

One combination rule: a headline goes only with its own palette
(`gold-leaf` with `christmas`, `rose-gold` with `birthday`, `silver-leaf` with
`new-year`), because the mockup drew each leaf and its glow as one piece with
its palette. Everything else mixes freely.

## Mounting

```jsx
<Dress look={spec} phase="arriving|up|coming-down|off" onDown={fn}
       onSettled={fn} onRefused={fn} momentSettled={bool}
       reducedMotion={bool|undefined} zTop={n} zEdge={n} ref={ref} />
```

- Mount once, at the app root. Renders nothing while `phase` is `off` or the look is refused.
- `arriving`: night, then the lights one by one from 0.35 s. The furniture waits. When the app's own arrival moment settles, call `ref.current.settle()` (or set `momentSettled`); 0.35 s later the decorations spring on and the palette swaps; `onSettled` fires when the last one lands (about 2.5 s).
- `up`: dressed and held. Going to `up` from `off` or `coming-down` is Undo: everything back at once, no arrival.
- `coming-down`: bulbs out right to left, parts lift away, palette back at 0.6 s, `onDown` at about 1.15 s. Set `phase` to `off` after it.
- `reducedMotion`: `undefined` follows the OS setting. Dressed and still, one fade in, one fade out.
- `zTop` / `zEdge`: z-index of the lights layer and of the scroll edge (defaults are the top of the stack).

While a look is up, `<html>` carries `data-nv-dress` (the state), `data-nv-dress-pal` (palette on), `data-nv-dress-rm`, `data-nv-dress-hidden`, and the `--nv-dress-*` custom properties. All are removed when it comes down. Nothing is saved.

## The hooks the wiring step must add

Add the attribute to the real element. Several values can share one attribute, space separated (`data-dress="card day"`). Every decoration the kit adds is `pointer-events: none` and `aria-hidden`.

| Attribute | Put it on | What the kit does |
|---|---|---|
| `data-dress="sky"` | The house sky, `.nv-sky` (App.jsx, the summary sky). | Appends the backdrop inside it, covering the house sky for the day. |
| `data-dress="core"` | The wrapper round Nova's button in the dock: a positioned box exactly the size of the round button, with no `overflow: hidden`. | Appends the topper, 24% outside the box on each side. |
| `data-dress="tabbar"` | The tab bar pill (positioned, no `overflow: hidden`). | Appends the garland along its top edge, 8 px in from each end, 8 px above. |
| `data-dress="card"` | Each Home card's outer glass box (positioned, rounded, no `overflow: hidden`). Add `day` on the day's own card: `data-dress="card day"`. | Sets `isolation: isolate`; appends the rim and glow under the card's content, and a bow (day card) or a corner piece that hangs off the top right corner. Sets `--t1`/`--t2` to the day's glow colours (only matters if the card reads them). |
| `data-dress="headline"` | The greeting ("Good morning"), the element holding only its text. | Lays a copy of the same words over it in the day's leaf. Makes it `position: relative`. |
| `data-dress="standfirst"` | The line under the greeting. | The same, in the day's second leaf. |
| `data-dress="accent"` | House-accent text and icons: the wordmark's "·OS", the evidence icon, the credit row's glyph. | Colour becomes the day's accent while the palette is on. |
| `data-dress="accent-pill"` | Accent pills with a tinted ground: the Ask button. | Colour and a 16% tint of the day's accent. |
| `data-dress="accent-soft"` | The active tab, the ease card's hold circle. | Colour and a 15% tint. |
| `data-dress="switch"` | Settings switches (`aria-checked`). | An on switch takes the day's accent. |
| `data-dress="scroll"` | Each scroll container of a page (Home's scroller). | While it is scrolled, the top of the page fades into the night under the lights. |

The palette also overrides the root tokens `--nv-sum-tab-on` and `--nv-sum-tab-on-bg`. It never touches data colours: give no hook to rings, bars, figures or muscle hues.

Hooks may come and go: the layer watches the document and re-attaches its decorations when the app re-renders. An element whose only child is text that React replaces wholesale loses its decoration for one frame; prefer the hook on a wrapper.

## The chimes

```js
import { playChime, unlockChimes, armChimesOnGesture } from './chime.js';
armChimesOnGesture();          // once at start: the first tap unlocks audio
playChime('christmas-bells');  // true if scheduled; false if silent
```

Follows `src/sfx.js`: Web Audio, the ambient session via `claimForEffects()`, only when `sfxEnabled()`, never while the mic holds the session, never before a tap has unlocked audio. The arrival's chime is played by the caller at 2.4 s, when the wish starts to light.

## Performance

No canvas, no per-frame script, no animated blur. While a look is up the only continuous animations are the twinkle layers, one opacity keyframe each: Christmas 10, birthday 11, New Year 12 (`twinkleCount()`), paused while the page is hidden, none under reduced motion.

## Proof

`design/harness/` holds a static copy of his Home as the mockup draws it with the real `<Dress>` over it. It is never in the app bundle. Run `npx vite --config design/harness/vite.harness.config.js --port 5191` and open `/dress-harness.html`.
