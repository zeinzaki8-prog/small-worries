import * as THREE from 'three'
import { prefs } from './prefs.js'

import { createRenderer } from './core/renderer.js'
import { createLoader, webglAvailable } from './core/loader.js'
import { createTimeline } from './core/timeline.js'
import { createStory } from './story.js'
import { createRooftopStage } from './stages/rooftop/index.js'
import { createSpaceStage } from './stages/space/index.js'
import { createTour } from './tour.js'
import { createAmbience } from './ambience.js'
import { createA11yPanel } from './a11y.js'
import { createFlight } from './transition/flight.js'

// ?debug in the URL: free cameras + tuning panel
const params = new URLSearchParams(location.search)
const debug = params.has('debug')

const loader = createLoader()
const canvas = document.getElementById('scene')
const fade = document.getElementById('fade')

async function boot() {
  if (!webglAvailable()) {
    loader.fail('This experience needs WebGL 2, which this browser or device doesn’t support.')
    return
  }

  const core = createRenderer(canvas)
  const timeline = createTimeline()
  // The opening (title, then Cairo from the air, then down to the roof). Skipped for ?debug,
  // ?perf and ?nointro, which want the roof straight away.
  const withIntro = !debug && !params.has('perf') && !params.has('nointro')
  const story = createStory(withIntro ? 'intro' : 'explore')
  document.body.dataset.story = story.state

  // Rooftop first: it's what people see, so it's the only thing we wait for.
  const rooftop = createRooftopStage({ core, canvas, story, timeline, debug })
  await rooftop.preload()

  let active = null
  function setActive(stage) {
    if (active === stage) return
    active?.exit()
    active = stage
    active.camera.aspect = innerWidth / innerHeight
    active.camera.updateProjectionMatrix()
    core.setView(active.scene, active.camera)
    active.enter()
  }
  setActive(rooftop)
  if (withIntro) rooftop.startIntro()

  // Space loads quietly in the background while the visitor explores the roof
  const space = createSpaceStage({ core, canvas, debug })
  let spaceReady = false
  const spaceLoading = space
    .preload()
    .then(() => (spaceReady = true))
    .catch((err) => console.error('Space stage failed to load', err))

  let gui = null
  if (debug) {
    const { default: GUI } = await import('three/addons/libs/lil-gui.module.min.js')
    gui = new GUI({ title: 'Small Worries' })
    const render = gui.addFolder('Render')
    render.add(core.bloom, 'strength', 0, 2, 0.05).name('bloom')
    render.add(core.renderer, 'toneMappingExposure', 0.3, 2, 0.05).name('exposure')
    render.add({ get quality() { return core.qualityLabel } }, 'quality').listen().disable()
    render.add({ get story() { return story.state } }, 'story').listen().disable()
    render.add({ get scroll() { return timeline.value.toFixed(3) } }, 'scroll').listen().disable()
    rooftop.addDebug(gui)
    spaceLoading.then(() => spaceReady && space.addDebug(gui))
    window.app = { core, timeline, story, rooftop, space }
  }

  core.render() // first frame primes the post-processing targets
  loader.done()
  document.body.classList.add('ready')

  // Phones held upright see a "turn sideways" screen. "Stay upright anyway" lets it go for
  // this visit (WCAG 1.3.4: portrait stays possible, for phones mounted in place).
  const rotate = document.getElementById('rotate')
  const upright = matchMedia('(pointer: coarse) and (orientation: portrait) and (max-width: 600px)')
  let stayUpright = false
  try {
    stayUpright = sessionStorage.getItem('small-worries:upright') === '1'
  } catch {
    /* private mode */
  }
  const checkOrientation = () => {
    const show = upright.matches && !stayUpright
    if (show === !rotate.hidden) return
    rotate.hidden = !show
    document.body.classList.toggle('rotate-ask', show)
    if (show) rotate.querySelector('button').focus({ preventScroll: true })
  }
  rotate.querySelector('button').addEventListener('click', () => {
    stayUpright = true
    try {
      sessionStorage.setItem('small-worries:upright', '1')
    } catch {
      /* fine: just this page view */
    }
    checkOrientation()
  })
  upright.addEventListener('change', checkOrientation)
  checkOrientation()

  // The city's sound: off until the speaker button turns it on. If it was on last visit, it
  // comes back with the first touch, click or key (browsers need a gesture for sound).
  const ambience = createAmbience()
  const soundBtn = document.getElementById('sound')
  ambience.onChange((on) => {
    soundBtn.setAttribute('aria-pressed', String(on)) // one name, "City sounds"; pressed says on/off
  })
  soundBtn.addEventListener('click', () => ambience.toggle())
  // The first tap, click or key wakes the audio, so the flight's wind can play (on touch
  // screens only a finger lifting counts, hence pointerup and touchend too). Listening stops
  // once the audio is running.
  const gestures = ['pointerdown', 'pointerup', 'touchend', 'keydown']
  const firstGesture = async (e) => {
    if (e.target instanceof Element && e.target.closest('#sound')) return // that click decides itself
    if (!ambience.started) ambience.start() // the city, only if it was on last visit
    if (await ambience.prime()) for (const type of gestures) removeEventListener(type, firstGesture, true)
  }
  for (const type of gestures) addEventListener(type, firstGesture, true)

  // Accessibility settings (the person-in-a-circle button, top left)
  createA11yPanel()

  // First visit (or ?tour): a short guide to what to do, once you're on the roof
  const tour = createTour({ hotspots: rooftop.hotspots })
  const guide = () => !debug && (!tour.seen || params.has('tour')) && setTimeout(tour.open, prefs.reduceMotion ? 200 : 1200)

  // The opening: "Come down to the roof" (that press also wakes the audio for the wind)
  const intro = document.getElementById('intro')
  const begin = intro.querySelector('.intro-begin')
  intro.querySelector('.intro-a11y').addEventListener('click', () => document.getElementById('a11y-open').click())
  if (withIntro) {
    begin.disabled = false
    if (rotate.hidden) begin.focus({ preventScroll: true }) // (the turn-sideways screen keeps it)
    begin.addEventListener(
      'click',
      () => {
        ambience.prime()
        intro.classList.add('leaving')
        rooftop.playIntro(() => {
          story.go('explore') // the roof's interface fades in
          intro.hidden = true
          guide()
        })
      },
      { once: true },
    )
  } else {
    intro.hidden = true
    guide()
  }

  // The journey: roof → city → through the clouds → orbit, and back down (transition/flight.js)
  const flight = createFlight({ core, timeline, story, rooftop, space, canvas, setActive, isSpaceReady: () => spaceReady })
  fade.style.opacity = '0'
  if (window.app) window.app.flight = flight

  // ?perf: fly the whole journey on its own and report frame times per stretch (perf.js)
  const perf = params.has('perf') ? await import('./perf.js').then((m) => m.createPerfSweep({ core, timeline, spaceLoading, flight })) : null

  const clock = new THREE.Clock()
  // The scene keeps its own clock so "Pause motion" can stop it (WCAG 2.2.2) while anything
  // the visitor does (looking, walking, camera glides, the radio's knobs) runs in real time
  let sceneT = 0
  let lastScroll = timeline.value
  let flySpeed = 0
  core.renderer.setAnimationLoop(() => {
    const rawDt = clock.getDelta()
    core.adapt(rawDt)
    const dt = Math.min(rawDt, 0.1)
    const sceneDt = prefs.pauseMotion ? 0 : dt
    sceneT += sceneDt
    perf?.drive(rawDt)
    timeline.update(dt)
    const flying = flight.update(dt, sceneT)
    // The radio lives on the roof: it fades out as you rise and back in as you return
    ambience.setLevel(1 - THREE.MathUtils.smoothstep(timeline.value, 0.12, 0.5))
    // ...and the wind takes over: how fast the journey moves sets how hard it rushes past
    // (a glide covers 1/20 of the way a second; a brisk scroll a little more)
    if (dt > 0) {
      const rate = Math.abs(timeline.value - lastScroll) / dt / 0.05
      flySpeed += (rate - flySpeed) * (1 - Math.exp(-dt * 4))
      lastScroll = timeline.value
      const down = rooftop.introSound // gliding down in the opening: the wind follows the camera
      ambience.setFlight(down ? down.p : timeline.value, down ? down.speed : flySpeed)
    }
    const radio = rooftop.radio
    if (radio) {
      radio.setSceneLevel(1 - THREE.MathUtils.smoothstep(timeline.value, 0.12, 0.5))
      radio.update(rooftop.camera, dt)
    }
    active.update(sceneDt, sceneT, dt)
    if (!flying) active.idleCamera(dt, sceneT)
    perf?.beforeRender()
    core.render()
    perf?.afterRender()
  })

  addEventListener('resize', () => core.resize(active.camera))
}

boot().catch((err) => loader.fail('Something went wrong while loading. Please refresh the page.', err))
