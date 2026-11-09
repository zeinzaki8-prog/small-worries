# Small Worries — build plan

**Feeling:** whatever is worrying you is smaller than it seems.
**Shape of the experience:** close and personal → vast and quiet → back home, a little lighter.

## Decisions so far
| | |
|---|---|
| Character | Fictional |
| Setting | City rooftop, at night |
| Context | Uni module project |
| Tech | Plain three.js (r169) via CDN import map, no build step. Spline/Blender only as asset tools |
| Look | Rooftop **stylized**; transition **almost photoreal** with **volumetric clouds**; space **photoreal** |
| Ending | A line of text in orbit → zoom back down to the roof → the guy walks back inside |
| Optional | Visitor types a worry and watches it shrink (demo later) |
| Sound | Yes |

---

## Phase 0 — fixes from the review (do first)

| # | Issue | Fix |
|---|---|---|
| 0.1 | Bloom pass starts at 2.25× the pixels it needs (EffectComposer applies DPR twice when handed a render target) and stays that way until a resize or quality change | `composer.setSize(innerWidth, innerHeight)` right after adding passes |
| 0.2 | Absolute paths (`/public/...`, `/src/...`) break on GitHub Pages or any sub-folder host | Make every asset path relative |
| 0.3 | No loading screen and no error handling: a failed texture = black screen forever | Loader with progress + "couldn't load / WebGL unavailable" message |
| 0.4 | Aurora glow runs 5-octave noise on *every* pixel of the Earth's disc, though it only shows in a thin band | Compute the band first, `discard` early outside it |
| 0.5 | Milky Way runs ~30 noise lookups per pixel, full screen, every frame, but never changes | Render it once into a cubemap at startup, use that as the background |
| 0.6 | `clouds.png` is 4.9 MB (palette PNG) | Re-encode the density as a ~0.5 MB greyscale JPG |
| 0.7 | 5 unused textures (~2.1 MB) in `public/textures` | Delete |
| 0.8 | Quality manager can't step up on 60 Hz screens and over-drops when a laptop on battery throttles to 30 fps; tiers duplicate on low-DPR screens | Judge against the measured refresh rate; de-dupe tiers |
| 0.9 | Cloud drift / spin angles grow forever (float precision after long sessions) | Wrap modulo 2π |
| 0.10 | Camera pointer-parallax keeps moving while you drag the globe | Pause parallax during a drag |
| 0.11 | The orbit is getting busy (aurora + moon + satellites + meteors + nebulae) and fights the "quiet" feeling | Tone down: rarer meteors, dimmer nebulae; let stillness do the work |

---

## Architecture (needed before the rooftop)

Today `main.js` *is* the space scene. Three scenes plus a transition need structure:

```
src/
  core/        renderer, composer, quality, loop, loader (progress), audio, input
  timeline.js  ONE scroll progress 0 → 1 drives everything (virtual, damped scroll)
  story.js     state machine: intro → explore → unlocked → ascending → orbit → descending → ending
  stages/
    rooftop/   stylized scene, character, hotspots, info panels
    city/      the "carpet of lights" seen from altitude
    clouds/    volumetric cloud deck (full-screen raymarch pass)
    space/     what exists today, wrapped as a stage
```
Every stage exposes `preload()`, `enter()`, `exit()`, `update(dt, t)`, `setProgress(p)`.
**Loading order:** rooftop first (fast first paint). City + space load in the background
while the visitor explores the roof (a minute or more: plenty of time for the 8 MB).

## Act 1 — Rooftop (stylized)

- **Art direction:** night, navy-violet sky gradient, warm practical lights (string lights,
  stairwell door lamp), cool moonlight rim. The same Moon as in orbit, for continuity.
- **Set:** roof slab + parapet, water tank, AC units, antenna, **stairwell door** (needed for
  the ending), string lights, plants, a chair, laundry line, maybe a cat.
- **City around it:** instanced blocks with a procedural lit-window shader, fog to the
  horizon, slow traffic lights on the streets below, a few blinking aircraft lights.
- **The guy:** rigged stylized character. Animations: idle, look around, **look up** (the
  unlock cue), **turn + walk** (the ending).
- **Hotspots (6–8):** hover glow; click → camera eases to the object and an HTML panel opens
  with text (+ optional voice/sound). Progress "3 / 7" and a skip button.
- **Concept proposal:** each hotspot is one of his worries (an unopened letter, a phone with
  unread messages, an exam timetable, a sketchbook he stopped drawing in...). From orbit
  none of them can be seen, and that's the payoff. The closing line can name it.
- **Unlock:** after N of 7, he looks up → the scroll hint fades in.

## Act 2 — The transition (scroll-driven, reversible)

| Scroll | What you see | Under the hood |
|---|---|---|
| 0 – 0.15 | Camera pulls up and back from him; the roof shrinks into its block | Rooftop stage; camera on a spline path |
| 0.15 – 0.40 | The city becomes a grid of lights; the style drifts from stylized to real | City stage: windows → instanced light points; fog thins |
| 0.40 – 0.55 | Up **through the cloud deck** (whiteout, moonlit tops, orange city glow from below) | Volumetric raymarch; **the scene swap happens inside the whiteout** |
| 0.55 – 1.0 | Break above the clouds → curvature → the orbit shot | Space stage; camera starts over the city's real lat/long and pulls out |

Key techniques:
- **Real location:** the roof sits in a real city, so the lights you rise out of are that
  city's real lights in the NASA night map. During the climb Earth's rotation is *driven by
  the timeline* (no auto-spin), so the path always lands on the composed orbit shot.
- **Volumetric clouds:** full-screen pass, 3D noise texture generated at startup,
  half resolution + upscale, only runs during 0.35–0.6 (zero cost otherwise).
- **Depth precision across scales:** per-stage near/far planes (no single scene spans 2 m → 12,000 km).
- **Scroll:** virtual scroll with damping (wheel / touch / keys), locked until unlocked,
  fully reversible. Scrolling back = the descent.
- **Ending:** scrolling back to 0 lands on the roof → he turns, walks to the stairwell,
  the door closes, light under the door, fade, title.

## Sound
Rooftop: city hum, distant traffic, wind, a far siren → clouds: wind rush builds →
orbit: near-silence + a soft pad. Hotspot clicks get small sounds. Crossfades are driven by
the same timeline. An "Enter (headphones recommended)" screen unlocks audio (browser
autoplay rule) and doubles as the loading screen. All audio CC0 or properly licensed.

## Build order
1. Phase 0 fixes + architecture refactor (space becomes a stage)
2. Rooftop greybox + camera + hotspot system (placeholder props, capsule for the guy)
3. Character + animations; real props; rooftop lighting and look
4. Scroll timeline + rooftop → city pull-out
5. Volumetric cloud deck + scene swap
6. Space entry over the real city → orbit; reverse descent
7. Ending sequence, sound, loading/enter screen
8. Polish, mobile pass, accessibility (reduced motion, keyboard), performance on a weak laptop

## Status
- [x] Space: Earth (4K NASA maps), day/night shader, city lights, ocean glint, cloud shadows, scattering atmosphere, starfield, bloom
- [x] Space extras: Milky Way + nebulae, shooting stars, aurora, Moon, satellites (Starlink train + ISS), drag-to-turn globe, adaptive quality
- [x] Step 1: Phase 0 fixes (all 11) + architecture: core/ (renderer, loader, timeline), story.js, space as a stage
- [x] Step 2: rooftop greybox: Cairo at real scale (9k buildings, Nile, bridges, traffic, boats, minarets, Cairo Tower), roof + 7 worry props, placeholder Youssef, toon lighting, constrained camera, hotspot system (hover, focus, panel, counter, skip, keyboard list), unlock at 5/7 → "Look up.", worries read live from content/worries.md, TEMPORARY fade-cut to orbit on scroll
- [ ] Build order steps 3–8
- [ ] Worry input (optional, later)

## Assets still needed
- Stylized character, rigged, with idle / look-up / walk animations
- Rooftop props (water tank, AC units, antenna, plants, chair, stairwell door) — or built procedurally
- Ambient audio (city at night, wind, a space pad) with licences that allow a uni submission

## Answered (2026-10-14)
- Style: toon / painterly with outlines ("Ghibli at night")
- Character: Quaternius (CC0)
- City: **Cairo** (Shubra rooftop, Nile view)
- Worries: drafted in [content/worries.md](content/worries.md), awaiting edits

## Run
```
npm run dev
```
No install needed: three.js loads from jsDelivr. Open `http://localhost:5173/?debug` for orbit controls + the tuning panel.
