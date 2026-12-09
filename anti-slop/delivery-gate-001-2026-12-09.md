# Delivery Gate 001 (2026-12-09): interface rebuild

antislop mode: during (session override). Direction: PLAN.md art direction (no DESIGN.md).
Design Read: a quiet, story-led night scene for visitors on laptop and phone, in a
"lamplit Cairo roof" language, dial ENERGY 1 / RHYTHM 2 / MOTION 2.

## Audit 001 findings: what happened

| # | Finding | Outcome |
|---|---------|---------|
| 1 | Em dash before "Youssef" | Fixed: a drawn 18 px pen stroke, no character |
| 2 | Pad and turn buttons stay up in other states | Fixed: one visibility block decides it; measured in 9 states |
| 3 | Pad covers the radio's song text | Fixed: pad follows the radio's measured height (`--radio-h`) |
| 4 | Pad over the List | Fixed: `list-open` hides it |
| 5 | Radio buttons 28/34 px | Fixed: 44 px on every screen |
| 6 | Two "Look up" controls | Fixed: pad arrows are "Tilt view up/down", "Turn left/right" |
| 7 | Unicode arrow glyphs | Fixed: drawn SVG chevrons and runner (not checked on a real iPhone) |
| 8 | Blur on 12 surfaces | Fixed: blur on the story card only |
| 9 | Uppercase, wide tracking everywhere | Fixed: sentence case, 0.01em |
| 10 | Inter without a reason | Fixed: Readex Pro (Latin and Arabic in one design), reason in `styles.css` |
| 11 | Glow on three things | Fixed: the thread and lit bulbs only, each with its reason |
| 12 | Endless loops | Fixed: scroll cue and guide swipe play 3 times; level bars only while sound plays |
| 13 | Two icon languages | Fixed: all drawn SVG |
| 14 | Pill everything, random radii | Fixed: 8 px / 14 px; round only for the radio knobs, thumbstick, Run |
| 15 | Five ambers, no tokens | Fixed: one `--lamp`, tokens with written reasons |
| 16 | Generic controls, no identity | Fixed: the string-of-lights counter; amber means "lit" everywhere |
| 17 | "Skip" says nothing | Fixed: "Skip to the sky" (just "Skip" on narrow phones, full name kept) |
| 18 | Invisible hover, no press feedback | Fixed: real hover fill; 0.97 press scale |
| 19 | Guide copy ignores the pad setting | Fixed: copy follows the On-screen controls setting |

Also fixed on the way: the focus ring failed 3:1 over bright light (1.58:1), now 10.3:1 on
a night band; the guide said "drag down" to lean over the wall, which looks up (now "drag
upward"); the List flashed open at the top left after a mouse click; "City sounds"
changed its name and its pressed state at once (now one name, pressed state only).

User requests during the rebuild (phones): drag to look (free on both axes in game mode),
landscape asked for with a rotate screen, Run as a round runner icon, a compact radio bar.

## Block 1: Hard Gate (all must be no)

- R-02 PASS: no em dash in `index.html`, `styles.css`, `tour.js` (grep: 0). The audit file quotes the old defect only.
- R-03 PASS: 320x640, 375x812, 740x360 and 800 px wide measured: no horizontal overflow (`scrollWidth` = width), no collisions (counter clears tools by 23 px at 320), every target 44 px or more.
- R-17 / R-18 / R-36 / R-38 PASS: no numbers, testimonials or claims. "0 of 7" is the visitor's real progress.
- R-23 PASS: no logo, avatars or people created. The runner and phone icons are function glyphs.
- R-24 PASS: no navigation to missing places.
- R-25 PASS: worst case (plates over pure white): text 12.1, secondary text 7.9, amber 9.1, lit-button text 11.7, card caption 7.6, card secondary 7.1 (all :1). Script: `contrast.mjs` (scratchpad).
- R-26 PASS: every control does something (click-through below).
- R-27 PASS: loader has loading and error states; radio has an error path; the List shows read state as text and bulb.
- R-28 PASS: no FAQ.
- R-32 PASS: guide stepped with Enter and closed with Escape (focus back to "How it works"); settings closed with Escape; visible 2 px amber ring on a night band on every control.
- R-33 PASS: every change made directly in source with the editor; no patch scripts.
- R-34 PASS: one theme; high contrast mode checked on screen (solid plates, white edges).
- R-35 PASS: ran and clicked through, see below. No console errors.
- R-37 PASS: direction from PLAN.md, Design Read declared before the first edit.

## Block 2: Purpose-Gate (technique allowed, reason written)

- R-01 PASS: one gradient left: the card's warm edge, "as if the object's lamp lit the card".
- R-04 PASS: icons are function glyphs (help, person, eye, speaker, chevrons, runner, phone).
- R-06 PASS: Readex Pro, Cormorant, Reem Kufi, each with its reason in `:root`.
- R-07 PASS: no background pattern.
- R-08 PASS: one arrow, "Look up ↑", points where the camera goes.
- R-09 PASS: no badges.
- R-10 PASS: blur on one surface, the story card.
- R-12 PASS: shadows only on overlays (card, guide, settings, list sheet).
- R-13 PASS: glow on two things (thread, lit bulbs), both with reasons.
- R-14 PASS: no feature cards.
- R-19 PASS: motion has purposes (arrivals, press, a bulb lighting, a 3x cue); no endless decoration; all of it stops under Reduce/Pause motion.
- R-22 PASS: no illustrations.

## Block 3: Liveliness (all must be yes)

- Dials declared: yes (1 / 2 / 2). Output matches: yes, calm plates, varied groupings, transitions only.
- Focal point per screen: yes (the scene; on a story, the card; in the guide, the ringed target).
- Whitespace structural: yes (grouped plates, gaps between groups larger than inside them).
- One deliberate accent: yes, amber means lit (next step, on, read).
- Identity motif: yes, the string of lights (counter, guide progress, list bulbs).
- Design Read declared before generation: yes.

## Block 4: Craftsmanship and Quality Locks (all must be no)

- C-1 to C-5: no default-only decisions; no dead controls; no template sections; holds in every state checked; nothing fabricated.
- R-05, R-11, R-15, R-16, R-20, R-21, R-29, R-30, R-31: no template layout; two radii; specific labels; no buzzwords; the bulbs make it this site's; dark is the night itself; one accent; not a clone; every token has a written reason.

## Click-through (R-35)

Desktop (800 px wide):
- Guide (`?tour`): "Show me around", Enter through 7 steps; ring frames the worry, counter, List, tools; Escape closes, focus returns to "How it works".
- List: opens the sheet (bulbs unlit), "The envelope" opens its story; first bulb lights; card reads "1 of 7".
- Story card: words arrive; "Back to the roof" and "Just look" present.
- Settings: Turn buttons, Larger text, High contrast switched on (body classes and screen checked; turn arrows appear); "Use my device settings" resets; Escape closes.
- City sounds: pressed lights the button amber, name stays "City sounds"; pressed again turns off.
- Skip to the sky: unlocks; "Look up." with lit "Look up" and "Stay a while"; "Look up" starts the flight; HUD, tools, radio and hint hidden and inert while flying.
- Radio: plays (a real song loaded: "Sheikh Youssef el-Manyalawi, 1910").

Phone (375x812, 320x640, 740x360, touch emulated):
- Upright: rotate screen shows; "Stay upright anyway" lets it go for the visit.
- Sideways: stick bottom left, runner bottom right, slim radio between; Run lights and reports pressed.
- Touch drag diagonal: view turns and tilts in one gesture. Mouse drag up looks down (lean).
- Pad hidden in: guide, flight, radio close-up, watch mode, List open, story card, orbit; shown with "Just look".
- Pad follows a taller playing radio (12 px gap kept).

Phone sideways (740x360), clicked one by one:
- Guide: all 7 steps measured with transitions off; the card never covers its target (it now
  goes beside the target, narrower if needed, when it fits neither above nor below); Back works.
- List opens, pad steps aside; "The radio" opens the close-up; Power knob turns the radio on;
  "Back to the roof" closes it and the pad returns.
- Next song changes the song. Story card fits with both buttons; "Just look" hides it,
  "Show the card" brings it back, "Back to the roof" closes it (after the camera settles: the
  preview ran at 1.5 fps here, so each glide took about 11 s).
- Watch mode in (pad hidden, plates fade) and out with a tap. Highlight colour Blue, then Warm.
- Upright: "Stay upright anyway" pressed; the screen goes and stays gone for the visit.
- Unlock: "Skip to the sky", then "Stay a while" (focus moves to "Look up"). On short screens
  the unlock line now sits under the top row instead of over it.

Not clicked: high contrast on a story card (seen on the roof only); the orbit line after a
full flight in this pane. Not verified: a real iPhone and Android phone, VoiceOver/TalkBack.

## Added after the gate first ran (user requests)

- Outskirts (`outskirts.js`): one mesh, one draw call, discards over the modelled city and
  the Nile. Greater Cairo's street grid, lit windows, ring road and arterials out to 42 km;
  averages to a glow once a pixel spans blocks (no shimmer). Haze thins with height and the
  far plane extends while flying; both reset on landing. Frame cost not measured: this pane
  renders at 1.5 fps, so only `?perf` on a real GPU can say.
- The Nile from above: a warm fringe along both banks and faint sky on the ripples (it was a
  black slab).
- Flight sound (`ambience.js`): wind rush, buffeting roar in the cloud, a faint drone above
  it, following scroll position and speed; on the City sounds switch like the rest.
  Measured offline: city -43.6 dBFS, brisk climb about -38.8, cloud about -36.5.
- make-interfaces-feel-better pass: font smoothing, concentric radius on the tools plate,
  exits quicker than entrances on the story card, `text-wrap: pretty` on short text, play
  triangle optically centred.
