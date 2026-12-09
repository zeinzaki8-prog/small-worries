import * as THREE from 'three'
import { EARTH_RADIUS, SUN_DIRECTION, EARTH_SPIN, CLOUD_DRIFT, TEXTURES, CLOUD_CHANNEL } from './config.js'

const ATMOSPHERE_BLUE = new THREE.Color('#4d9dff')
const ATMOSPHERE_LOW = new THREE.Color('#9fd4ff') // dense air at the surface: pale cyan
const ATMOSPHERE_HIGH = new THREE.Color('#1f4fd6') // thin air higher up: deep blue
const ATMOSPHERE_SHELL = 1.06 // outer edge of the glow, in Earth radii
const TWILIGHT = new THREE.Color('#ff8a4c')

const shaderUrl = (name) => new URL(`./shaders/${name}`, import.meta.url)
const loadShader = (name) => fetch(shaderUrl(name)).then((r) => r.text())

async function loadTextures(renderer) {
  const loader = new THREE.TextureLoader()
  const entries = await Promise.all(
    Object.entries(TEXTURES).map(async ([key, url]) => [key, await loader.loadAsync(url)]),
  )
  const maps = Object.fromEntries(entries)
  maps.day.colorSpace = THREE.SRGBColorSpace
  maps.night.colorSpace = THREE.SRGBColorSpace
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  for (const tex of Object.values(maps)) {
    tex.anisotropy = aniso
    tex.wrapS = THREE.RepeatWrapping // the cloud UV offset wraps around the globe
  }
  return maps
}

/**
 * Builds the Earth: surface (day/night/lights/glint), cloud shell, atmosphere glow.
 * Returns { object, uniforms, update(dt) }.
 */
export async function createEarth(renderer, { initialRotation = 0 } = {}) {
  const [maps, earthVert, earthFrag, simpleVert, cloudsFrag, atmosphereFrag] = await Promise.all([
    loadTextures(renderer),
    loadShader('earth.vert.glsl'),
    loadShader('earth.frag.glsl'),
    loadShader('simple.vert.glsl'),
    loadShader('clouds.frag.glsl'),
    loadShader('atmosphere.frag.glsl'),
  ])

  const sunDir = { value: SUN_DIRECTION.clone() }
  const sunIntensity = { value: 1.1 }

  // holder: the user's grab/tilt (pitch) lives here, so it never fights the axial tilt
  //   └ tilted: axial tilt (23.4°), so the daily spin happens around the tilted axis
  const holder = new THREE.Group()
  holder.name = 'Earth'
  const root = new THREE.Group()
  // Northern winter: the North Pole leans away from the sun (into the night side, where
  // the aurora shows) and a little toward the camera
  root.rotation.set(THREE.MathUtils.degToRad(14), 0, THREE.MathUtils.degToRad(-23.4))
  holder.add(root)

  // --- Surface ---------------------------------------------------------------
  const surfaceUniforms = {
    uDayMap: { value: maps.day },
    uNightMap: { value: maps.night },
    uNormalMap: { value: maps.normal },
    uSpecularMap: { value: maps.specular },
    uCloudMap: { value: maps.clouds },
    uCloudChannel: { value: CLOUD_CHANNEL },
    uSunDir: sunDir,
    uSunIntensity: sunIntensity,
    uNightIntensity: { value: 1.6 },
    uNormalStrength: { value: 0.3 },
    uCloudUvOffset: { value: 0 },
    uAtmosphereColor: { value: ATMOSPHERE_BLUE },
    uTwilightColor: { value: TWILIGHT },
  }
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_RADIUS, 320, 160),
    new THREE.ShaderMaterial({ vertexShader: earthVert, fragmentShader: earthFrag, uniforms: surfaceUniforms }),
  )
  surface.rotation.y = initialRotation
  root.add(surface)

  // --- Clouds ----------------------------------------------------------------
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_RADIUS, 256, 128),
    new THREE.ShaderMaterial({
      vertexShader: simpleVert,
      fragmentShader: cloudsFrag,
      uniforms: { uCloudMap: { value: maps.clouds }, uCloudChannel: { value: CLOUD_CHANNEL }, uSunDir: sunDir, uSunIntensity: sunIntensity, uFade: { value: 1 } },
      transparent: true,
      depthWrite: false,
    }),
  )
  clouds.scale.setScalar(1.008)
  root.add(clouds)

  // --- Atmosphere glow ---------------------------------------------------------
  const atmosphereUniforms = {
    uSunDir: sunDir,
    uCenter: { value: new THREE.Vector3() }, // Earth sits at the world origin
    uPlanetRadius: { value: EARTH_RADIUS },
    uShellRadius: { value: EARTH_RADIUS * ATMOSPHERE_SHELL },
    uColorLow: { value: ATMOSPHERE_LOW },
    uColorHigh: { value: ATMOSPHERE_HIGH },
    uTwilightColor: { value: TWILIGHT },
    uIntensity: { value: 1.6 },
    uScaleHeight: { value: 0.22 },
  }
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(EARTH_RADIUS, 128, 64),
    new THREE.ShaderMaterial({
      vertexShader: simpleVert,
      fragmentShader: atmosphereFrag,
      uniforms: atmosphereUniforms,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  )
  atmosphere.scale.setScalar(ATMOSPHERE_SHELL)
  root.add(atmosphere)

  let cloudDrift = 0
  const TAU = Math.PI * 2
  function update(dt, { autoSpin = true } = {}) {
    if (autoSpin) surface.rotation.y += EARTH_SPIN * dt
    surface.rotation.y %= TAU
    cloudDrift = (cloudDrift + CLOUD_DRIFT * dt) % TAU
    clouds.rotation.y = surface.rotation.y + cloudDrift
    surfaceUniforms.uCloudUvOffset.value = cloudDrift / (Math.PI * 2)
  }

  return {
    object: holder,
    tilted: root, // follows the axial tilt but not the daily spin (aurora lives here)
    sunDir,
    surface,
    radius: EARTH_RADIUS * ATMOSPHERE_SHELL,
    /** Turn the globe around its own (tilted) axis, e.g. from a drag */
    spin(angle) {
      surface.rotation.y += angle
    },
    clouds,
    uniforms: { sunIntensity, surface: surfaceUniforms, atmosphere: atmosphereUniforms, clouds: clouds.material.uniforms },
    update,
  }
}
