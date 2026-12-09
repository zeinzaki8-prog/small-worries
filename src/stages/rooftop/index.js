import * as THREE from 'three'
import { prefs } from '../../prefs.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { createSky, MOON_DIRECTION } from './sky.js'
import { createCity, ROOF_HEIGHT, RIVER } from './city.js'
import { setReflectionFade } from './cairo.js'
import { createRoof } from './roof.js'
import { createCharacter } from './character.js'
import { createHotspots } from './hotspots.js'
import { createLookControls } from './lookControls.js'
import { createFlock, createCat, createTeacup, createMoths, createPlanes, createMist } from './life.js'
import { createStreetLife } from './street.js'
import { createTouchPad } from './touchPad.js'
import { loadWorries } from '../../content.js'
import { createRadio } from '../../radio.js'

// Resting view: eye level, under the string lights, behind Youssef toward the Nile, turned
// just enough that the Cairo Tower rises across the water on the left
const FLOOR_Y = ROOF_HEIGHT + 0.15
const FOG_DENSITY = 0.00042 // the evening haze over the river, as seen from the roof
const SMOG = new THREE.Color('#2b2030') // the night haze from above: the sky's horizon, a touch of city warmth
const HOME = {
  position: new THREE.Vector3(0.9, FLOOR_Y + 1.75, 4.3),
  target: new THREE.Vector3(-7.8, FLOOR_Y + 1.45, 2.45),
}

// A tiny night world for image-based lighting: violet sky overhead, the city's orange glow
// on the horizon (brightest over the river to the west), dark ground. Pre-filtered once with
// PMREM, it gives every lit surface on the roof soft ambient colour and believable sheen.
function nightEnvironment(renderer) {
  const env = new THREE.Scene()
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(10, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 sky = mix(vec3(0.16, 0.12, 0.22), vec3(0.03, 0.035, 0.09), smoothstep(0.0, 0.6, h));
          float west = clamp(-d.x * 0.5 + 0.5, 0.0, 1.0);
          sky += vec3(0.75, 0.38, 0.16) * exp(-abs(h) * 7.0) * (0.35 + 0.65 * west);
          vec3 ground = vec3(0.07, 0.05, 0.04);
          gl_FragColor = vec4(h > 0.0 ? sky : mix(sky, ground, smoothstep(0.0, 0.15, -h)), 1.0);
        }`,
    }),
  )
  env.add(sphere)
  const pmrem = new THREE.PMREMGenerator(renderer)
  const tex = pmrem.fromScene(env, 0.04).texture
  pmrem.dispose()
  sphere.geometry.dispose()
  sphere.material.dispose()
  return tex
}

/**
 * Stage: the rooftop in Shubra. Physically lit roof in a stylised city, at real scale,
 * looking west over the Nile.
 * Same interface as the other stages: preload / enter / exit / update / setProgress.
 */
export function createRooftopStage({ core, canvas, story, timeline, debug = false }) {
  const scene = new THREE.Scene()
  // near: the eye can get within ~0.2 m of the stairwell door when you stand against it, and
  // the radio close-up is 0.8 m away. Every step
  // up from 0.05 makes the depth buffer finer far away, where the street and the water's
  // light streaks sit centimetres above other surfaces and would otherwise flicker.
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.12, 12000)
  camera.position.copy(HOME.position)
  camera.lookAt(HOME.target)

  let sky, city, roof, youssef, hotspots, controls, content, radio, life
  let watching = false
  let pad = null // on-screen joystick and look pad (touchPad.js)
  let lastTap = { t: 0, x: 0, y: 0 } // for double-tap-to-run
  let flying = false // the journey to orbit is driving the camera
  let altitude = 0 // camera height while flying (metres)
  let pyramids = null
  // What stops being drawn once it's a speck below the climbing camera (meshes, never lights)
  let specksNear = null
  let specksRoof = null
  // Each remembers its own visibility (some are hidden on purpose: click volumes, the pour)
  function drawables(...roots) {
    const out = []
    for (const r of roots) r.traverse((o) => (o.isMesh || o.isPoints || o.isSprite || o.isLine) && out.push({ o, was: o.visible }))
    out.drawn = true
    return out
  }
  function setDrawn(list, on) {
    if (list.drawn === on) return
    list.drawn = on
    for (const it of list) it.o.visible = on ? it.was : false
  }
  let dof = 0 // depth of field, eased in while a close-up is open
  let dofDistance = 1

  // A phone held upright would see a 26°-wide sliver at a fixed 50° vertical FOV. Keep at
  // least ~62° across (up to 80° tall) so Youssef, the river and the lights stay in frame.
  let fittedAspect = 0
  function fitView() {
    if (camera.aspect === fittedAspect) return
    fittedAspect = camera.aspect
    const across = THREE.MathUtils.degToRad(62)
    const tall = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(across / 2) / camera.aspect))
    camera.fov = THREE.MathUtils.clamp(tall, 50, 80)
    camera.updateProjectionMatrix()
  }
  const ui = {
    hud: document.getElementById('hud'),
    hudTools: document.getElementById('hud-tools'),
    watch: document.getElementById('watch'),
    rise: document.getElementById('rise'),
    hintRise: document.getElementById('hint-rise'),
    hintStay: document.getElementById('hint-stay'),
    hint: document.getElementById('hint'),
    hintLine: document.querySelector('#hint .hint-line'),
    radio: document.getElementById('radio'),
    radioToggle: document.getElementById('radio-toggle'),
    radioNext: document.getElementById('radio-next'),
    radioTitle: document.querySelector('#radio .radio-title'),
    radioStation: document.querySelector('#radio .radio-station'),
    radioCredit: document.querySelector('#radio .radio-credit'),
    radioAbout: document.querySelector('#radio .radio-about'),
    turnLeft: document.getElementById('turn-left'),
    turnRight: document.getElementById('turn-right'),
  }

  // Where a pointer meets the roof floor (null if it's off the roof or too far to stroll)
  const floorRay = new THREE.Raycaster()
  const floorNdc = new THREE.Vector2()
  const floorHit = new THREE.Vector3()
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  function floorPoint(e) {
    const r = canvas.getBoundingClientRect()
    floorNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    floorRay.setFromCamera(floorNdc, camera)
    floorPlane.constant = -roof.floor
    if (!floorRay.ray.intersectPlane(floorPlane, floorHit)) return null
    if (Math.abs(floorHit.x) > 7.6 || Math.abs(floorHit.z) > 5.6 || floorHit.distanceTo(camera.position) > 16) return null
    return floorHit
  }

  // The canvas's text alternative follows what's on screen (WCAG 1.1.1)
  const ROOF_LABEL =
    'A rooftop in Shubra, Cairo, at night. Youssef, 22, stands at a gap in the wall looking over the Nile. ' +
    'Across the water the Cairo Tower glows violet among lit glass towers; feluccas and floating restaurants sit on the river. ' +
    'On the roof: string lights, a white plastic chair, an old radio on a stool, and a cat on the wall. ' +
    'Down on the pavement: a hand-painted hummus el-sham cart with its steaming pot, and a liquorice seller walking with a glass jug on his chest.'
  let spokenLabel = ''
  function describe() {
    const c = hotspots.current
    if (watching) return 'The rooftop at night. The view drifts slowly across the river and the sky on its own.'
    if (!c) return ROOF_LABEL
    if (c.id === 'radio') return 'Close-up of the old wooden radio: a cloth speaker grille, a tuning dial with a red needle, and three knobs for power, tuning and volume.'
    if (c.id === 'view') return 'Looking out through the gap in the wall: the Nile at night, the Cairo Tower lit violet across the water, glass towers edged in gold light, boats and the city glowing to the horizon.'
    const w = content.worries[c.id]
    return w ? `Close-up on the roof: ${w.title.toLowerCase()}. ${w.caption}` : ROOF_LABEL
  }

  // --- The opening shot (main.js) ---------------------------------------------------------
  // Cairo from the air while the title is up, drifting slowly; then, on "Come down to the
  // roof", one long glide down onto the roof beside Youssef, where the look controls take
  // over exactly where it ends. The haze, view distance and the rest follow the height, as
  // on the flight (setAltitude).
  const AERIAL = { p: new THREE.Vector3(430, 255, 170), t: new THREE.Vector3(-640, 20, 40) }
  const INTRO_SECONDS = 7.5
  let intro = null // { phase: 'hold' | 'down', t, k, from, home: { p, q } }
  const introLook = new THREE.Vector3()
  const introQ = new THREE.Quaternion()
  const smoother = (k) => k * k * k * (k * (k * 6 - 15) + 10)

  function introPose(dt) {
    intro.t += dt
    if (intro.phase === 'hold') {
      const t = intro.t
      const drift = prefs.reduceMotion ? 0 : 1
      camera.position.set(
        AERIAL.p.x + Math.sin(t * 0.06) * 28 * drift,
        AERIAL.p.y + Math.sin(t * 0.045) * 8 * drift,
        AERIAL.p.z + Math.cos(t * 0.05) * 34 * drift - 34 * drift,
      )
      camera.lookAt(AERIAL.t)
    } else {
      intro.k = Math.min(1, intro.k + dt / INTRO_SECONDS)
      const e = smoother(intro.k)
      // a curve that swoops in from above and behind him, arriving level
      const { from, home } = intro
      const c = intro.control
      const a = 1 - e
      camera.position.set(
        a * a * from.x + 2 * a * e * c.x + e * e * home.p.x,
        a * a * from.y + 2 * a * e * c.y + e * e * home.p.y,
        a * a * from.z + 2 * a * e * c.z + e * e * home.p.z,
      )
      introLook.lerpVectors(AERIAL.t, HOME.target, Math.pow(e, 0.7)) // the eye turns a little before the body
      camera.lookAt(introLook)
      // the last stretch settles onto the exact view the controls will pick up
      if (e > 0.85) camera.quaternion.slerp(home.q, (e - 0.85) / 0.15)
    }
    stage.setAltitude(camera.position.y)
    if (intro.phase === 'down' && intro.k >= 1) {
      camera.position.copy(intro.home.p)
      camera.quaternion.copy(intro.home.q)
      stage.setAltitude(camera.position.y)
      const done = intro.onDone
      intro = null
      controls.enabled = true // picks up the camera exactly here
      hotspots.enabled = true
      ui.hud.inert = ui.hudTools.inert = ui.radio.inert = false
      done?.()
    }
  }

  function setWatching(on) {
    if (on === watching || (on && hotspots?.busy)) return
    watching = on
    document.body.classList.toggle('watching', on)
    hotspots.quiet = on
    controls.setAuto?.(on)
  }

  const stage = {
    name: 'rooftop',
    scene,
    camera,
    lookAt: HOME.target,

    async preload() {
      content = await loadWorries()

      sky = createSky()
      scene.add(sky.object)
      scene.fog = new THREE.FogExp2(sky.fogColor, FOG_DENSITY)

      city = createCity()
      scene.add(city.object)

      roof = createRoof()
      scene.add(roof.object)

      youssef = createCharacter()
      youssef.object.position.set(-6.9, roof.floor, 0.6)
      scene.add(youssef.object)

      // Life: pigeons over the river, the building's cat on the parapet, his tea beside him,
      // moths at the bulbs, planes now and then, mist on the Nile (see life.js)
      const capTop = roof.floor + 1.1 + 0.08
      life = {
        flock: createFlock(),
        cat: createCat({ position: new THREE.Vector3(-8, capTop, -1.55) }),
        teacup: createTeacup({ position: new THREE.Vector3(-7.98, capTop, 1.95) }),
        moths: createMoths({ spots: roof.bulbSpots }),
        planes: createPlanes(),
        mist: createMist({ river: RIVER }),
        street: createStreetLife(), // the hummus el-sham cart and the liquorice seller below
      }
      for (const l of Object.values(life)) scene.add(l.object)

      // Light: cool moonlight (casts the roof's shadows), a dim sky/ground fill, and the
      // warm practicals (string lights, door lamp) that live in roof.js
      const moon = new THREE.DirectionalLight('#a9b8ff', 1.25)
      moon.position.copy(MOON_DIRECTION).multiplyScalar(40).add(new THREE.Vector3(0, ROOF_HEIGHT, 0))
      moon.target.position.set(0, ROOF_HEIGHT, 0)
      moon.castShadow = true
      moon.shadow.mapSize.set(1024, 1024)
      const s = moon.shadow.camera
      s.left = s.bottom = -11
      s.right = s.top = 11
      s.near = 1
      s.far = 90
      moon.shadow.bias = -0.0008
      moon.shadow.normalBias = 0.02
      scene.add(moon, moon.target)
      scene.add(new THREE.HemisphereLight('#3a4580', '#4a3020', 0.35))
      // The city and the river throw a low warm light back up at the roof from the west:
      // it rims Youssef and the parapet facing the Nile
      const bounce = new THREE.DirectionalLight('#ff9a5c', 0.55)
      bounce.position.set(-30, ROOF_HEIGHT + 4, 6)
      bounce.target.position.set(0, ROOF_HEIGHT, 0)
      scene.add(bounce, bounce.target)
      scene.environment = nightEnvironment(core.renderer)
      scene.environmentIntensity = 0.9

      // Look around by turning your head where you stand (see lookControls.js).
      // ?debug keeps a free orbit camera for inspecting the city.
      if (!debug) {
        controls = createLookControls({
          camera,
          canvas,
          canScroll: () => !timeline.locked && !pad?.active, // walking with the joystick: a second finger looks
          canWalk: () => !hotspots?.reading && !watching,
          canStand: roof.canStand,
          atWall: roof.atWall,
        })
      } else {
        controls = new OrbitControls(camera, canvas)
        controls.enableDamping = true
        controls.target.copy(HOME.target)
        controls.maxDistance = 6000
        controls.update()
      }

      // Radio el-Sateh: public-domain songs from Cairo c. 1910, played from the set on the stool
      radio = await createRadio({ position: roof.radio.position })
      radio.onChange((st) => {
        roof.radio.setOn(st.playing)
        roof.radio.setTrack(st.index, radio.trackCount)
        ui.radio.classList.toggle('on', st.playing)
        ui.radioToggle.setAttribute('aria-label', st.playing ? 'Pause the radio' : 'Play the radio')
        ui.radioToggle.setAttribute('aria-pressed', String(st.playing))
        const started = st.playing || st.index > 0
        ui.radioStation.textContent = started ? `${st.track.artist} · ${st.track.year}` : st.station
        ui.radioTitle.textContent = started ? st.track.title : 'Old Cairo songs · press play'
        ui.radioCredit.href = started ? st.track.page : st.creditUrl
        ui.radioCredit.title = st.credit
        // What the song sounds like, in words (WCAG 1.2.1: a text alternative for audio)
        ui.radioAbout.textContent = started ? (st.track.about ?? '') : ''
      })
      ui.radioToggle.addEventListener('click', () => radio.toggle())
      ui.radioNext.addEventListener('click', () => radio.next())

      hotspots = createHotspots({
        hotspots: roof.hotspots,
        // Things that respond but aren't worries: each whispers a line when touched
        extras: [
          // The radio has a close-up of its own: click it, then work the knobs
          {
            id: 'radio', label: 'The radio', meshes: roof.radio.meshes, focus: roof.radio.focus,
            hint: 'Radio el-Sateh. Turn a knob.',
            parts: roof.radio.knobs.map((k) => ({
              label: { power: 'Power', tune: 'Tune', volume: 'Volume' }[k.id],
              meshes: [k.hit, k.knob],
              glow: [k.knob],
              onClick: () => {
                roof.radio.press(k.id)
                if (k.id === 'power') {
                  const wasOn = radio.playing
                  radio.toggle()
                  return wasOn ? 'Click. Off.' : 'It hums, warms up…'
                }
                if (k.id === 'tune') {
                  radio.next()
                  return radio.state.track.title
                }
                return ['Down low.', 'Just right.', 'Up loud.'][radio.cycleVolume()]
              },
            })),
          },
          {
            id: 'cat', label: 'The cat', meshes: life.cat.meshes, group: life.cat.group, anchor: life.cat.anchor,
            lines: ['Mishmish. She belongs to the whole building.', 'She lets you. Briefly.', 'A slow blink. That means she likes you.'],
            onClick: () => life.cat.notice(camera.position),
          },
          {
            id: 'teacup', label: 'His tea', meshes: life.teacup.meshes, group: life.teacup.group, anchor: life.teacup.anchor,
            lines: ['Mint tea, still warm.', 'Two sugars. His mum’s way.', 'He keeps forgetting it’s there.'],
            onClick: () => life.teacup.puff(),
          },
          {
            id: 'youssef', label: 'Youssef', meshes: youssef.meshes, group: youssef.group, anchor: youssef.anchor,
            lines: ['“I’m fine. Just thinking.”', '“Five more minutes.”', '“You can see the whole city from up here.”'],
            onClick: () => youssef.glance(camera.position),
          },
          {
            id: 'flock', label: 'The pigeons', meshes: life.flock.meshes, group: life.flock.object, anchor: life.flock.anchor,
            lines: ['Somebody’s pigeons. Gedo would know whose.', 'They always find their way back to their own roof.'],
            onClick: () => life.flock.scatter(),
          },
          {
            id: 'lantern', label: 'The lantern', meshes: roof.lantern.meshes, group: roof.lantern.group, anchor: roof.lantern.anchor,
            lines: ['Still up from Ramadan.', 'Nobody ever takes it down.'],
            onClick: () => roof.lantern.swing(),
          },
          // Down on the pavement: the hummus el-sham cart and the erq soos seller
          ...life.street.extras,
          // Across the water: the landmarks answer too
          ...city.landmarks.map((l) => ({ ...l, onClick: l.onClick })),
        ],
        content,
        camera,
        controls,
        canvas,
        // Tap the floor to walk there (double-tap / double-click: run); a ring shows where
        onTapEmpty: (e) => {
          const p = floorPoint(e)
          if (!p || debug) return
          const now = performance.now()
          const twice = now - lastTap.t < 420 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40
          lastTap = { t: twice ? 0 : now, x: e.clientX, y: e.clientY }
          controls.walkTo(p.x, p.z, twice || e.shiftKey)
          roof.marker.tap(p)
        },
        onHoverEmpty: (e) => roof.marker.hover(e && !debug ? floorPoint(e) : null),
        onUnlock: () => {
          story.go('unlocked')
          youssef.lookUp()
          ui.hintLine.textContent = content.unlockLine
          ui.hint.classList.add('show')
          timeline.locked = false
          ui.hintRise.focus({ preventScroll: true })
        },
      })

      // The unlock offers a choice: rise now, or stay on the roof (and rise whenever)
      const rise = () => {
        ui.hint.classList.add('dismissed')
        ui.rise.hidden = true
        timeline.glide(1)
      }
      ui.hintRise.addEventListener('click', rise)
      ui.rise.addEventListener('click', rise)
      ui.hintStay.addEventListener('click', () => {
        ui.hint.classList.add('dismissed')
        ui.rise.hidden = false
        ui.rise.focus({ preventScroll: true })
      })

      // Phone-game controls: joystick, look pad, Run (touchPad.js)
      if (!debug) pad = createTouchPad({ controls })
      // The pad sits just above the radio, whose height changes with the song text
      if ('ResizeObserver' in window) {
        new ResizeObserver(() => document.body.style.setProperty('--radio-h', `${Math.ceil(ui.radio.offsetHeight)}px`)).observe(ui.radio)
      }

      // Turn buttons (accessibility panel; on by default on touch screens): hold to keep
      // turning, or press with the keyboard for a step. No dragging needed (WCAG 2.5.7).
      for (const [btn, dir] of [[ui.turnLeft, 1], [ui.turnRight, -1]]) {
        btn.addEventListener('pointerdown', (e) => {
          btn.setPointerCapture?.(e.pointerId)
          controls.hold?.(dir)
        })
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(type, () => controls.hold?.(0))
        btn.addEventListener('click', (e) => e.detail === 0 && controls.nudge?.(dir * 0.4))
      }

      // Watch mode: hide everything and let the view drift. Any touch, click or key comes
      // back (and is swallowed, so it doesn't also click whatever is underneath).
      ui.watch.addEventListener('click', () => setWatching(true))
      const leave = (e) => {
        if (!watching) return
        e.stopPropagation()
        if (e.cancelable && e.type !== 'wheel') e.preventDefault()
        setWatching(false)
      }
      for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, leave, { capture: true, passive: false })

      core.onPixelRatioChange((dpr) => {
        city.setPixelRatio(dpr)
        life.moths.setPixelRatio(dpr)
      })
      city.setPixelRatio(core.pixelRatio)
      life.moths.setPixelRatio(core.pixelRatio)

      core.renderer.shadowMap.enabled = true
      core.renderer.shadowMap.type = THREE.PCFSoftShadowMap
      await core.compileAsync(scene, camera)
      // Upload every texture now: the climb shows parts of the city for the first time, and
      // a first upload mid-flight is a visible hitch
      const seen = new Set()
      scene.traverse((o) => {
        for (const m of [].concat(o.material ?? [])) {
          for (const k in m) if (m[k]?.isTexture && !seen.has(m[k])) seen.add(m[k]) && core.renderer.initTexture(m[k])
          for (const k in m.uniforms ?? {}) if (m.uniforms[k].value?.isTexture && !seen.has(m.uniforms[k].value)) seen.add(m.uniforms[k].value) && core.renderer.initTexture(m.uniforms[k].value)
        }
      })
      // ...and draw the whole city once, offscreen, from high up: compiling doesn't upload
      // geometry, and parts of the city first drawn mid-climb cost 12-19 ms frames
      const warm = new THREE.WebGLRenderTarget(64, 64)
      const eye = new THREE.PerspectiveCamera(85, 1, 1, 20000)
      core.renderer.setRenderTarget(warm)
      for (const [x, y, z, tx, tz] of [[300, 2600, 200, -500, 0], [60, 500, 20, -300, -60]]) {
        eye.position.set(x, y, z)
        eye.lookAt(tx, 0, tz)
        core.renderer.render(scene, eye)
      }
      core.renderer.setRenderTarget(null)
      warm.dispose()
    },

    get radio() {
      return radio
    },

    get hotspots() {
      return hotspots
    },

    enter() {
      spokenLabel = '' // re-describe the roof after coming back from orbit
      if (flying) return // coming back down through the clouds: the flight still has the camera
      controls.enabled = true
      ui.hud.classList.add('show')
      ui.hudTools.classList.add('show')
      ui.hud.inert = ui.hudTools.inert = false
      hotspots.enabled = true
      // Back from orbit: the way up stays one tap away
      if (!timeline.locked && ui.hint.classList.contains('dismissed')) ui.rise.hidden = false
    },

    exit() {
      setWatching(false)
      controls.enabled = false
      ui.hud.classList.remove('show')
      ui.hudTools.classList.remove('show')
      ui.hud.inert = ui.hudTools.inert = true
      hotspots.enabled = false
      core.setDepthOfField(0, 1)
    },

    /** The opening: the camera up over the city, nothing on the roof answering yet */
    startIntro() {
      intro = { phase: 'hold', t: 0, k: 0, home: { p: camera.position.clone(), q: camera.quaternion.clone() } }
      controls.enabled = false
      hotspots.enabled = false
      ui.hud.inert = ui.hudTools.inert = ui.radio.inert = true
      introPose(0)
    },
    /** "Come down to the roof": the glide down (or a cut, with Reduce motion); then onDone */
    playIntro(onDone) {
      if (!intro) return onDone?.()
      intro.onDone = onDone
      intro.phase = 'down'
      intro.from = camera.position.clone()
      intro.control = intro.home.p.clone().add(new THREE.Vector3(150, 70, 60))
      if (prefs.reduceMotion) intro.k = 1
      introPose(0)
    },
    /** While gliding down: where the wind should be (as a scroll position) and how hard */
    get introSound() {
      if (intro?.phase !== 'down') return null
      const k = intro.k
      const pace = 30 * k * k * (1 - k) * (1 - k) // the ease's speed, 0 at both ends, 1.875 at its peak
      return { p: 0.06 + 0.24 * THREE.MathUtils.clamp((camera.position.y - 27) / 230, 0, 1), speed: pace / 1.875 }
    },

    /** dt, t: the scene's clock (stops while motion is paused); realDt: wall time */
    update(dt, t, realDt = dt) {
      fitView()
      if (intro) introPose(realDt)
      if (!flying) {
        const label = describe()
        if (label !== spokenLabel) canvas.setAttribute('aria-label', (spokenLabel = label))
      }
      sky.update(t)
      city.update(t, dt)
      roof.update(t, realDt)
      roof.radio.update(t, realDt)
      youssef.update(dt, t)
      // High above the roof, its little lives can't be seen: skip them
      const near = altitude < 180
      for (const [k, l] of Object.entries(life)) if (near || k === 'flock' || k === 'planes' || k === 'mist') l.update(t, dt)
      if (flying) return
      hotspots.update(realDt, t)
      // Close-ups of things on the roof: ease the background out of focus while a story is
      // open. Not for the view itself, where everything worth seeing is far away.
      const focusAt = hotspots.focusDistance
      const d = focusAt < 20 ? focusAt : 0
      if (d) dofDistance = d
      dof += ((d ? 1 : 0) - dof) * (1 - Math.exp(-3 * Math.min(realDt, 0.1)))
      core.setDepthOfField(prefs.reduceMotion ? (d ? 1 : 0) : dof, dofDistance)
    },

    idleCamera(dt) {
      if (flying || intro) return
      if (!hotspots.busy) controls.update(dt)
    },

    /** The journey takes the camera (true) or hands it back where it left it (false) */
    setFlight(on) {
      if (on === flying) return
      flying = on
      if (on) {
        setWatching(false)
        specksNear = specksRoof = null // remembered afresh for this flight
        controls.enabled = false
        hotspots.quiet = true
        ui.hud.classList.remove('show')
        ui.hudTools.classList.remove('show')
        ui.hud.inert = ui.hudTools.inert = true // invisible buttons mustn't take focus
        ui.radio.inert = true
        for (const id of ['worry-list', 'pad', 'turn-left', 'turn-right']) {
          const el = document.getElementById(id)
          if (el) el.inert = true
        }
        hotspots.enabled = false
        pad?.reset() // let go of the joystick: the journey has the camera
        ui.rise.hidden = true
        core.setDepthOfField(0, 1)
      } else {
        altitude = 0
        scene.fog.density = FOG_DENSITY // back on the roof: the evening haze, the usual view
        scene.fog.color.copy(sky.fogColor)
        sky.setBelow(sky.fogColor)
        camera.near = 0.12
        camera.far = 12000
        camera.updateProjectionMatrix()
        hotspots.quiet = watching
        controls.enabled = true // picks up the camera wherever the flight left it
        ui.hud.classList.add('show')
        ui.hudTools.classList.add('show')
        ui.hud.inert = ui.hudTools.inert = false
        ui.radio.inert = false
        for (const id of ['worry-list', 'pad', 'turn-left', 'turn-right']) {
          const el = document.getElementById(id)
          if (el) el.inert = false
        }
        hotspots.enabled = true
        if (!timeline.locked && ui.hint.classList.contains('dismissed')) ui.rise.hidden = false
        // focus was on something that hid for the journey: give it a sensible home again
        if (document.activeElement === document.body || !document.activeElement) (ui.rise.hidden ? ui.hudTools.querySelector('button') : ui.rise)?.focus({ preventScroll: true })
        spokenLabel = ''
      }
    },

    /** While flying: what changes with height (y = camera height in metres) */
    setAltitude(y) {
      if (!specksNear) {
        specksNear = drawables(life.cat.object, life.teacup.object, life.moths.object, life.street.object)
        specksRoof = drawables(roof.object, youssef.object)
      }
      altitude = y
      // From above, the city runs on (the outer blocks, city.js) until a night haze takes it.
      // The haze thins a little as you climb (less air between you and the ground) and
      // shifts toward the horizon's colour, so every block, near or far, fades into the same
      // haze with distance: no seam, no edge. The sky below the horizon takes the same colour.
      // The near plane moves out with the longer view, so depth precision holds.
      const up = THREE.MathUtils.smoothstep(y, 40, 700)
      scene.fog.density = FOG_DENSITY * (1 - 0.5 * up)
      scene.fog.color.copy(sky.fogColor).lerp(SMOG, up)
      sky.setBelow(scene.fog.color)
      const far = THREE.MathUtils.lerp(12000, 45000, THREE.MathUtils.smoothstep(y, 40, 500))
      const near = THREE.MathUtils.lerp(0.12, 1.5, THREE.MathUtils.smoothstep(y, 60, 400))
      if (far !== camera.far || near !== camera.near) {
        camera.far = far
        camera.near = near
        camera.updateProjectionMatrix()
      }
      // the sky dome and the Moon ride with the camera, so the horizon stays a horizon
      const follow = THREE.MathUtils.smoothstep(y, 30, 200) // eased in, so they never jump
      sky.object.position.copy(camera.position).multiplyScalar(follow)
      sky.setFlight(THREE.MathUtils.smoothstep(y, 40, 260))
      // the pyramids carry their own horizon haze (no fog): from high up they'd float on it
      pyramids ??= scene.getObjectByName('Giza pyramids')
      if (pyramids) {
        const o = 1 - THREE.MathUtils.smoothstep(y, 220, 600)
        pyramids.visible = o > 0.01
        pyramids.children.forEach((m) => (m.material.opacity = o))
      }
      // the Nile's light streaks are aimed at the roof: from above they'd be ribbons
      setReflectionFade(1 - THREE.MathUtils.smoothstep(y, 30, 62))
      // the roof's shadows only matter on the roof
      core.renderer.shadowMap.autoUpdate = y < 60
      // the cart's bulb: off when it's a speck (intensity, not visibility: no recompile)
      life.street.setLit(y < 420)
      // Draw calls are the climb's main cost: stop drawing what has shrunk to a speck.
      // Meshes only: hiding a light changes the light count, and three.js would then
      // recompile every lit material in the scene (a two-second freeze).
      setDrawn(specksNear, y < 420) // the cart is a dot by then
      setDrawn(specksRoof, y < 1300) // the roof only goes once you're inside the cloud
    },

    addDebug(gui) {
      const f = gui.addFolder('Rooftop')
      f.add(scene.fog, 'density', 0, 0.002, 0.00002).name('fog')
      f.add({ unlock: () => document.getElementById('skip').click() }, 'unlock').name('skip to unlock')
      f.add({ get buildings() { return city.buildingCount } }, 'buildings').disable()
      window.rooftop = { stage, controls, roof, youssef, city }
    },
  }
  return stage
}
