import * as THREE from 'three'
import { prefs } from '../prefs.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

// The camera's own imperfections, after tone mapping: a little film grain (stronger in the
// shadows, the way a phone or film camera shows it at night), a hint of colour fringing
// toward the corners, and a soft lens vignette. Pass-through cheap: three texture reads.
const LensShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.045 }, uFringe: { value: 0.0022 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrain;
    uniform float uFringe;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * uFringe * r2 * 4.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float n = hash(floor(gl_FragCoord.xy) + fract(uTime) * 61.0) - 0.5;
      col += n * uGrain * (1.0 - 0.7 * luma);
      col *= 1.0 - 0.28 * smoothstep(0.12, 0.6, r2);
      gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    }`,
}

/**
 * One renderer + post-processing chain shared by every stage, with automatic quality.
 * Stages are swapped in with setView(scene, camera).
 */
export function createRenderer(canvas) {
  // No canvas antialiasing: everything renders into the composer's own MSAA buffer,
  // so canvas AA would only cost time. No stencil either.
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    stencil: false,
    powerPreference: 'high-performance',
  })
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0

  // --- Quality tiers (best first), de-duplicated for this screen ---------------------
  const maxDpr = Math.min(devicePixelRatio, 2)
  const tiers = [
    { dpr: Math.min(maxDpr, 2), samples: 4 },
    { dpr: Math.min(maxDpr, 1.5), samples: 4 },
    { dpr: Math.min(maxDpr, 1.25), samples: 2 },
    { dpr: Math.min(maxDpr, 1), samples: 2 },
    { dpr: 0.85, samples: 0 },
  ].filter((t, i, all) => all.findIndex((o) => o.dpr === t.dpr && o.samples === t.samples) === i)
  // Phones and tablets start one step lighter (small screens, hot GPUs); the adaptive
  // loop below still climbs if there is headroom
  const coarse = matchMedia('(pointer: coarse)').matches
  let tier = Math.min(coarse ? 2 : 1, tiers.length - 1)

  renderer.setPixelRatio(tiers[tier].dpr)
  renderer.setSize(innerWidth, innerHeight)

  // --- Post-processing -----------------------------------------------------------------
  // HalfFloat keeps bright city lights from banding; MSAA because canvas AA is off.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: tiers[tier].samples })
  const composer = new EffectComposer(renderer, target)
  const renderPass = new RenderPass(new THREE.Scene(), new THREE.PerspectiveCamera())
  composer.addPass(renderPass)
  // Depth of field for close-ups: the object stays sharp, the city behind melts into bokeh.
  // It re-renders the scene's depth, so it only runs while a stage asks for it, and only on
  // the better quality tiers.
  const bokeh = new BokehPass(new THREE.Scene(), new THREE.PerspectiveCamera(), { focus: 1, aperture: 0, maxblur: 0 })
  bokeh.enabled = false
  composer.addPass(bokeh)
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.5, 0.82)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())
  const lens = new ShaderPass(LensShader)
  composer.addPass(lens)
  // EffectComposer takes a handed-in target's size as already-scaled and multiplies by the
  // DPR again when sizing passes, which made bloom start at 2.25x the pixels. Size it explicitly.
  composer.setPixelRatio(tiers[tier].dpr)
  composer.setSize(innerWidth, innerHeight)

  const pixelRatioListeners = new Set()

  function applyTier(next) {
    tier = next
    const { dpr, samples } = tiers[tier]
    renderer.setPixelRatio(dpr)
    renderer.setSize(innerWidth, innerHeight)
    // The composer ping-pongs between two targets; MSAA only changes on reallocation
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      rt.samples = samples
      rt.dispose()
    }
    composer.setPixelRatio(dpr)
    composer.setSize(innerWidth, innerHeight)
    for (const fn of pixelRatioListeners) fn(dpr)
  }

  // --- Adaptive quality ----------------------------------------------------------------
  // Judge frame time against the screen's own refresh (the fastest steady interval we've
  // seen), so a 60 Hz screen or a battery-throttled 30 fps laptop isn't mistaken for "slow".
  // Only drop below ~50 fps of real work. Climb when frames are pinned at the refresh rate;
  // if a climb makes it slow again, that tier becomes the ceiling so it never flip-flops.
  let windowSum = 0
  let windowCount = 0
  let cooldown = 2
  let goodStreak = 0
  let bestInterval = Infinity
  let ceiling = 0 // best (lowest-index) tier allowed
  let justClimbed = false

  let frozen = false // during the flight: a tier change would reallocate targets mid-climb
  function adapt(rawDt) {
    if (frozen || document.hidden || rawDt <= 0) return
    if (cooldown > 0) {
      cooldown -= rawDt
      return
    }
    windowSum += rawDt
    windowCount++
    if (windowSum < 1.5) return
    const avg = windowSum / windowCount
    windowSum = 0
    windowCount = 0
    bestInterval = Math.min(bestInterval, avg)

    const slowLimit = Math.max(1 / 50, bestInterval * 1.3)
    if (avg > slowLimit && tier < tiers.length - 1) {
      // Stepping up made it slow: never try this tier again
      if (justClimbed) ceiling = tier + 1
      applyTier(tier + 1)
      goodStreak = 0
      justClimbed = false
      cooldown = 1.5
    } else if (avg <= bestInterval * 1.08 && tier > ceiling) {
      if (++goodStreak >= 4) {
        applyTier(tier - 1)
        goodStreak = 0
        justClimbed = true
        cooldown = 1.5
      }
    } else {
      goodStreak = 0
      justClimbed = false
    }
  }

  function resize(camera) {
    if (camera) {
      camera.aspect = innerWidth / innerHeight
      camera.updateProjectionMatrix()
    }
    renderer.setSize(innerWidth, innerHeight)
    composer.setSize(innerWidth, innerHeight)
    cooldown = 1
  }

  return {
    renderer,
    composer,
    bloom,
    get pixelRatio() {
      return tiers[tier].dpr
    },
    get tier() {
      return tier
    },
    /** 0 (best) .. 4 (lightest), counted from the bottom of this screen's tier list, so the
     *  weakest tier always gets the lightest clouds however many tiers the screen has */
    get cloudLevel() {
      return Math.min(4, Math.max(0, 4 - (tiers.length - 1 - tier)))
    },
    /**
     * compileAsync with a render target bound: three picks the program variant (tone mapping,
     * output colour space) from the current target, and everything here renders into the
     * composer's targets, never straight to the screen
     */
    compileAsync(scene, camera) {
      const prev = renderer.getRenderTarget()
      renderer.setRenderTarget(target)
      const p = renderer.compileAsync(scene, camera)
      renderer.setRenderTarget(prev)
      return p
    },
    /** Hold the quality tier (and stop judging frame times) while true */
    freezeQuality(on) {
      frozen = on
      windowSum = 0
      windowCount = 0
      cooldown = on ? cooldown : 1.5
    },
    get qualityLabel() {
      return `${tier} (dpr ${tiers[tier].dpr}, msaa ${tiers[tier].samples})`
    },
    onPixelRatioChange(fn) {
      pixelRatioListeners.add(fn)
      return () => pixelRatioListeners.delete(fn)
    },
    setView(scene, camera) {
      renderPass.scene = bokeh.scene = scene
      renderPass.camera = bokeh.camera = camera
    },
    /** amount 0..1 (eased by the caller), focus distance in metres */
    setDepthOfField(amount, distance) {
      const on = amount > 0.01 && tier <= 2
      bokeh.enabled = on
      if (!on) return
      bokeh.uniforms.focus.value = distance
      bokeh.uniforms.aperture.value = 0.012 * amount
      bokeh.uniforms.maxblur.value = 0.009 * amount
    },
    adapt,
    resize,
    render() {
      if (!prefs.reduceMotion && !prefs.pauseMotion) lens.uniforms.uTime.value = performance.now() / 1000 // else the grain holds still
      composer.render()
    },
  }
}
