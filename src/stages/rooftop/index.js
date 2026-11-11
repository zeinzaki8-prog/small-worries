import * as THREE from 'three'
import { prefs } from '../../prefs.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { createSky, MOON_DIRECTION } from './sky.js'
import { createCity, ROOF_HEIGHT, RIVER } from './city.js'
import { createRoof } from './roof.js'
import { createCharacter } from './character.js'
import { createHotspots } from './hotspots.js'
import { createLookControls } from './lookControls.js'
import { createFlock, createCat, createTeacup, createMoths, createPlanes, createMist } from './life.js'
import { loadWorries } from '../../content.js'
import { createRadio } from '../../radio.js'

// Resting view: eye level, under the string lights, behind Youssef toward the Nile, turned
// just enough that the Cairo Tower rises across the water on the left
const FLOOR_Y = ROOF_HEIGHT + 0.15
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
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 12000)
  camera.position.copy(HOME.position)
  camera.lookAt(HOME.target)

  let sky, city, roof, youssef, hotspots, controls, content, radio, life
  let watching = false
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
    'On the roof: string lights, a white plastic chair, an old radio on a stool, and a cat on the wall.'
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
      scene.fog = new THREE.FogExp2(sky.fogColor, 0.00042)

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
          canScroll: () => !timeline.locked,
          canWalk: () => !hotspots?.reading && !watching,
          canStand: roof.canStand,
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
          // Across the water: the landmarks answer too
          ...city.landmarks.map((l) => ({ ...l, onClick: l.onClick })),
        ],
        content,
        camera,
        controls,
        canvas,
        // Tap the floor to walk there; a ring shows where you'd go
        onTapEmpty: (e) => {
          const p = floorPoint(e)
          if (!p || debug) return
          controls.walkTo(p.x, p.z)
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
      await core.renderer.compileAsync(scene, camera)
    },

    get radio() {
      return radio
    },

    get hotspots() {
      return hotspots
    },

    enter() {
      spokenLabel = '' // re-describe the roof after coming back from orbit
      controls.enabled = true
      ui.hud.classList.add('show')
      ui.hudTools.classList.add('show')
      // Back from orbit: the way up stays one tap away
      if (!timeline.locked && ui.hint.classList.contains('dismissed')) ui.rise.hidden = false
    },

    exit() {
      setWatching(false)
      controls.enabled = false
      ui.hud.classList.remove('show')
      ui.hudTools.classList.remove('show')
      core.setDepthOfField(0, 1)
    },

    /** dt, t: the scene's clock (stops while motion is paused); realDt: wall time */
    update(dt, t, realDt = dt) {
      fitView()
      const label = describe()
      if (label !== spokenLabel) canvas.setAttribute('aria-label', (spokenLabel = label))
      sky.update(t)
      city.update(t, dt)
      roof.update(t, realDt)
      roof.radio.update(t, realDt)
      youssef.update(dt, t)
      for (const l of Object.values(life)) l.update(t, dt)
      hotspots.update(realDt, t)
      // Close-ups of things on the roof: ease the background out of focus while a story is
      // open. Not for the view itself, where everything worth seeing is far away.
      const near = hotspots.focusDistance
      const d = near < 20 ? near : 0
      if (d) dofDistance = d
      dof += ((d ? 1 : 0) - dof) * (1 - Math.exp(-3 * Math.min(realDt, 0.1)))
      core.setDepthOfField(prefs.reduceMotion ? (d ? 1 : 0) : dof, dofDistance)
    },

    idleCamera(dt) {
      if (!hotspots.busy) controls.update(dt)
    },

    /** Transition hook (build step 4): 0 = on the roof, 1 = high above the city */
    setProgress(_p) {},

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
