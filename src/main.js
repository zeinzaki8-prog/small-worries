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
  const story = createStory('explore') // the "enter" screen (intro) arrives in build step 7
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

  // The city's sound: off until the speaker button turns it on. If it was on last visit, it
  // comes back with the first touch, click or key (browsers need a gesture for sound).
  const ambience = createAmbience()
  const soundBtn = document.getElementById('sound')
  ambience.onChange((on) => {
    soundBtn.setAttribute('aria-pressed', String(on))
    soundBtn.setAttribute('aria-label', on ? 'Mute the city' : 'Hear the city')
  })
  soundBtn.addEventListener('click', () => ambience.toggle())
  const firstGesture = (e) => {
    if (e.target instanceof Element && e.target.closest('#sound')) return // that click decides itself
    removeEventListener('pointerdown', firstGesture, true)
    removeEventListener('keydown', firstGesture, true)
    if (!ambience.started) ambience.start()
  }
  addEventListener('pointerdown', firstGesture, true)
  addEventListener('keydown', firstGesture, true)

  // Accessibility settings (the person-in-a-circle button, top left)
  createA11yPanel()

  // First visit (or ?tour): a short guide to what to do, once the loader has faded
  const tour = createTour({ hotspots: rooftop.hotspots })
  if (!debug && (!tour.seen || params.has('tour'))) setTimeout(tour.open, prefs.reduceMotion ? 200 : 1600)

  // --- TEMPORARY transition (until build steps 4–6) -------------------------------------
  // Scrolling past halfway cuts through black to orbit; scrolling back returns to the roof.
  // The real flight (roof → city → clouds → space) replaces this.
  function placeholderTransition() {
    const v = timeline.value
    const black = Math.max(0, 1 - Math.abs(v - 0.5) * 7)
    fade.style.opacity = black.toFixed(3)
    if (v >= 0.5 && active === rooftop && spaceReady) {
      setActive(space)
      story.go('orbit')
      canvas.setAttribute('aria-label', 'The Earth from orbit at night. Somewhere on the dark side, the lights of Cairo and the Nile are a thin bright thread.')
    } else if (v < 0.5 && active === space) {
      setActive(rooftop)
      story.go('unlocked')
    } else if (v >= 0.5 && !spaceReady) {
      fade.style.opacity = '1' // still loading: hold on black
    }
  }

  const clock = new THREE.Clock()
  // The scene keeps its own clock so "Pause motion" can stop it (WCAG 2.2.2) while anything
  // the visitor does (looking, walking, camera glides, the radio's knobs) runs in real time
  let sceneT = 0
  core.renderer.setAnimationLoop(() => {
    const rawDt = clock.getDelta()
    core.adapt(rawDt)
    const dt = Math.min(rawDt, 0.1)
    const sceneDt = prefs.pauseMotion ? 0 : dt
    sceneT += sceneDt
    timeline.update(dt)
    placeholderTransition()
    // The radio lives on the roof: it fades out as you rise and back in as you return
    ambience.setLevel(1 - THREE.MathUtils.smoothstep(timeline.value, 0.12, 0.5))
    const radio = rooftop.radio
    if (radio) {
      radio.setSceneLevel(1 - THREE.MathUtils.smoothstep(timeline.value, 0.12, 0.5))
      radio.update(rooftop.camera, dt)
    }
    active.update(sceneDt, sceneT, dt)
    active.idleCamera(dt, sceneT)
    core.render()
  })

  addEventListener('resize', () => core.resize(active.camera))
}

boot().catch((err) => loader.fail('Something went wrong while loading. Please refresh the page.', err))
