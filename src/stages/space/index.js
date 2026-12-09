import * as THREE from 'three'
import { prefs, onPrefs } from '../../prefs.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

import { createEarth } from './earth.js'
import { createStarfield } from './starfield.js'
import { createGlobeControls } from './globeControls.js'
import { createMilkyWay } from './milkyway.js'
import { createShootingStars } from './shootingStars.js'
import { createAurora } from './aurora.js'
import { createMoon } from './moon.js'
import { createSatellites } from './satellites.js'

// The resting shot: Earth's horizon arc across the lower part of the frame.
const CAMERA_POS = new THREE.Vector3(0.15, 0.5, 3.0)
const LOOK_AT = new THREE.Vector3(0.0, 0.78, 0)

/**
 * Stage: orbit. Photoreal Earth, sky, and everything moving around it.
 * Interface shared by all stages: preload / enter / exit / update / setProgress.
 */
export function createSpaceStage({ core, canvas, debug = false }) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 2000)
  camera.position.copy(CAMERA_POS)
  camera.lookAt(LOOK_AT)
  scene.add(camera) // shooting stars ride along with the camera

  let earth, stars, aurora, satellites, moon, shootingStars, milkyWay, globe
  let debugControls = null
  let flying = false // the journey drives the camera and the globe
  const pointer = new THREE.Vector2()
  const drift = new THREE.Vector3()

  // The Milky Way never changes, so render it ONCE into a cubemap and use that as the
  // background, instead of running ~30 noise lookups per pixel every frame.
  const skyTarget = new THREE.WebGLCubeRenderTarget(1024, {
    colorSpace: THREE.SRGBColorSpace, // sRGB storage: 8-bit without banding
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  })
  const skyCamera = new THREE.CubeCamera(1, 2000, skyTarget)
  const skyScene = new THREE.Scene()
  function bakeSky() {
    skyCamera.update(core.renderer, skyScene)
  }

  function onPointerMove(e) {
    pointer.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  }

  function driftCamera(t, dt) {
    // Slow "breathing" drift plus a little pointer parallax (paused while holding the globe)
    const still = prefs.reduceMotion
    const parallax = globe?.dragging ? 0 : 1
    drift.set(
      CAMERA_POS.x + (still ? 0 : Math.sin(t * 0.05) * 0.04 + pointer.x * 0.05 * parallax),
      CAMERA_POS.y + (still ? 0 : Math.sin(t * 0.07) * 0.02 + pointer.y * 0.03 * parallax),
      CAMERA_POS.z + (still ? 0 : Math.sin(t * 0.03) * 0.05),
    )
    camera.position.lerp(drift, 1 - Math.exp(-1.5 * dt))
    camera.lookAt(LOOK_AT)
  }

  const stage = {
    name: 'space',
    scene,
    camera,
    lookAt: LOOK_AT,
    restPosition: CAMERA_POS,
    restTarget: LOOK_AT,
    get earth() {
      return earth
    },
    /** The journey takes over (true): no grabbing, no auto-spin, no drift */
    setFlight(on) {
      flying = on
      if (globe) globe.enabled = !on && !debug
      if (debugControls) debugControls.enabled = !on
      if (!on) {
        camera.near = 0.01
        camera.updateProjectionMatrix()
        earth.uniforms.clouds.uFade.value = 1
      }
    },
    /** The globe's own cloud layer fades in as you climb out of the deck */
    setCloudShellFade(v) {
      earth.uniforms.clouds.uFade.value = v // (faded, never hidden: a visibility flip cost a frame)
    },

    async preload() {
      milkyWay = createMilkyWay()
      skyScene.add(milkyWay.object)
      bakeSky()
      scene.background = skyTarget.texture

      stars = createStarfield({ pixelRatio: core.pixelRatio })
      scene.add(stars.object)

      earth = await createEarth(core.renderer, { initialRotation: 3.7 })
      scene.add(earth.object)

      aurora = createAurora({ sunDir: earth.sunDir })
      earth.tilted.add(aurora.object) // tilts with the planet, doesn't spin with the ground

      satellites = createSatellites({ sunDir: earth.sunDir, pixelRatio: core.pixelRatio })
      scene.add(satellites.object)

      moon = createMoon({ sunDir: earth.sunDir, sunIntensity: earth.uniforms.sunIntensity, camera, lookAt: LOOK_AT })
      scene.add(moon.object)

      shootingStars = createShootingStars({ camera })
      shootingStars.enabled = !prefs.reduceMotion
      onPrefs((key, on) => key === 'reduceMotion' && (shootingStars.enabled = !on))

      core.onPixelRatioChange((dpr) => {
        stars.object.material.uniforms.uPixelRatio.value = dpr
        satellites.uniforms.uPixelRatio.value = dpr
      })

      // Compile shaders and upload the 4K textures before the first visible frame,
      // so there's no hitch on load or the first time a texture turns into view.
      await core.compileAsync(scene, camera)
      scene.traverse((o) => {
        const u = o.material?.uniforms
        if (!u) return
        for (const k in u) if (u[k].value?.isTexture) core.renderer.initTexture(u[k].value)
      })
      // Draw it once offscreen too: compiling doesn't upload geometry, and the globe's first
      // real frame (inside the cloud, mid-journey) cost ~27 ms
      const warm = new THREE.WebGLRenderTarget(64, 64)
      core.renderer.setRenderTarget(warm)
      core.renderer.render(scene, camera)
      core.renderer.setRenderTarget(null)
      warm.dispose()
    },

    enter() {
      camera.aspect = innerWidth / innerHeight
      camera.updateProjectionMatrix()
      if (debug) {
        // ?debug: free orbit camera instead of grabbing the globe
        debugControls ??= new OrbitControls(camera, canvas)
        debugControls.target.copy(LOOK_AT)
        debugControls.enableDamping = true
        debugControls.enabled = !flying
      } else {
        globe ??= createGlobeControls({ canvas, camera, earth })
        globe.enabled = !flying
      }
      addEventListener('pointermove', onPointerMove)
    },

    exit() {
      if (debugControls) debugControls.enabled = false
      if (globe) globe.enabled = false
      removeEventListener('pointermove', onPointerMove)
    },

    update(dt, t) {
      const userHolding = globe?.enabled ? globe.update(dt) : false
      earth.update(dt, { autoSpin: !userHolding && !flying })
      stars.update(t)
      aurora.update(t)
      satellites.update(t)
      shootingStars.update(dt)
    },

    /** Camera behaviour when nothing else (debug orbit, the transition) is driving it */
    idleCamera(dt, t) {
      if (flying) return
      if (debugControls) debugControls.update()
      else driftCamera(t, dt)
    },

    /** Transition hook: 0 = just above the clouds over Cairo, 1 = the resting orbit shot */
    setProgress(_p) {
      // Implemented in build step 6 (space entry over the real city)
    },

    addDebug(gui) {
      const u = earth.uniforms
      const f = gui.addFolder('Earth')
      f.add(u.sunIntensity, 'value', 0, 4, 0.05).name('sun')
      f.add(u.surface.uNightIntensity, 'value', 0, 5, 0.05).name('city lights')
      f.add(u.surface.uNormalStrength, 'value', 0, 3, 0.05).name('terrain relief')
      f.add(u.atmosphere.uIntensity, 'value', 0, 4, 0.05).name('atmosphere')
      f.add(u.atmosphere.uScaleHeight, 'value', 0.05, 0.6, 0.01).name('atmosphere thickness')
      f.addColor({ c: '#' + u.atmosphere.uColorLow.value.getHexString() }, 'c')
        .name('air (low)')
        .onChange((v) => u.atmosphere.uColorLow.value.set(v))
      f.addColor({ c: '#' + u.atmosphere.uColorHigh.value.getHexString() }, 'c')
        .name('air (high)')
        .onChange((v) => u.atmosphere.uColorHigh.value.set(v))
      f.add(earth.surface.rotation, 'y', 0, Math.PI * 2, 0.01).name('earth rotation').listen()

      const sky = gui.addFolder('Space')
      sky.add(milkyWay.uniforms.uBandIntensity, 'value', 0, 0.2, 0.005).name('milky way').onFinishChange(bakeSky)
      sky.add(aurora.uniforms.uIntensity, 'value', 0, 4, 0.05).name('aurora')
      sky.add(satellites.object, 'visible').name('satellites')
      sky.add(moon.object, 'visible').name('moon')
      sky.add(shootingStars, 'enabled').name('shooting stars')
      sky.add(shootingStars, 'spawn').name('↳ launch one now')
      window.space = { stage, earth, shootingStars, aurora, satellites, moon, milkyWay, camera }
    },
  }
  return stage
}
