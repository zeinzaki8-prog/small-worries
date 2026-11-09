import * as THREE from 'three'

// Toon shading: a 4-step light ramp instead of smooth falloff gives the painterly,
// cel-shaded read. Outlines come in build step 3 with the real props.
let ramp = null
function gradientRamp() {
  if (ramp) return ramp
  const steps = new Uint8Array([70, 135, 200, 255])
  ramp = new THREE.DataTexture(steps, steps.length, 1, THREE.RedFormat)
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter
  ramp.generateMipmaps = false
  ramp.needsUpdate = true
  return ramp
}

const cache = new Map()

/** Shared toon material per colour (pass { unique: true } for one you'll tint on hover) */
export function toon(color, { emissive = '#000000', emissiveIntensity = 1, unique = false, side } = {}) {
  const key = `${color}|${emissive}|${emissiveIntensity}|${side ?? ''}`
  if (!unique && cache.has(key)) return cache.get(key)
  const m = new THREE.MeshToonMaterial({
    color,
    emissive,
    emissiveIntensity,
    gradientMap: gradientRamp(),
    side: side ?? THREE.FrontSide,
  })
  if (!unique) cache.set(key, m)
  return m
}

/** Self-lit material for bulbs, lamps, signs (blooms) */
export function glow(color, intensity = 3) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: true })
}

// Rooftop palette: sun-faded Cairo concrete and plaster under a violet night
export const PALETTE = {
  concrete: '#8d8579',
  concreteDark: '#6c655c',
  plaster: '#b9a68a',
  rust: '#8a5a3c',
  brick: '#9a5b45',
  metal: '#7f8a93',
  wood: '#7a5a3e',
  woodDark: '#5a412c',
  plastic: '#e8e2d4',
  plant: '#4f7a4a',
  cloth: '#e9e5dc',
  paper: '#efe6cf',
  skin: '#c89a74',
  shirt: '#3e5a7a',
  trousers: '#2c2f3a',
  hair: '#1f1814',
}

const litCache = new Map()

/**
 * Physically lit material for the roof and Youssef. Up close, a toon ramp looked flat and
 * plasticky; this picks up soft highlights from the string lights and the night-sky
 * environment, while the distant city keeps its cheap stylised shaders.
 * Pass { unique: true } for anything that will glow on its own (the worries).
 */
export function lit(color, { roughness = 0.85, metalness = 0, emissive = '#000000', emissiveIntensity = 1, unique = false, side, transparent = false, opacity = 1, map = null } = {}) {
  const key = `${color}|${roughness}|${metalness}|${emissive}|${emissiveIntensity}|${side ?? ''}|${transparent}|${opacity}`
  if (!unique && !map && litCache.has(key)) return litCache.get(key)
  const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive, emissiveIntensity, side: side ?? THREE.FrontSide, transparent, opacity, map })
  if (transparent) m.depthWrite = false
  if (!unique && !map) litCache.set(key, m)
  return m
}

/**
 * Makes the whole object light up from within instead of floating a marker over it: a warm
 * emissive wash plus a stronger rim where surfaces turn away from the eye, so the silhouette
 * glows (and blooms). `hl` = { amount: { value }, color: { value } }, shared by every
 * material of one object so they glow together.
 */
export function addHighlight(material, hl) {
  const prev = material.onBeforeCompile
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer)
    shader.uniforms.uHl = hl.amount
    shader.uniforms.uHlColor = hl.color
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uHl;\nuniform vec3 uHlColor;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // clamped: pow() of a negative is NaN, and bloom smears NaN over the whole frame
          float facing = clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0);
          float rim = pow(1.0 - facing, 2.0);
          totalEmissiveRadiance += uHlColor * uHl * (0.3 + 1.6 * rim);
        }`,
      )
  }
  material.customProgramCacheKey = () => 'highlight'
}
