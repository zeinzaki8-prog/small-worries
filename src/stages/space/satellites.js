import * as THREE from 'three'
import { EARTH_RADIUS } from './config.js'

// Satellites as glinting points of light, orbiting entirely on the GPU (orbit elements
// are attributes; position = f(time) in the vertex shader). They vanish in Earth's shadow.
const vertexShader = /* glsl */ `
  attribute float aRadius;
  attribute float aIncl;
  attribute float aRaan;
  attribute float aPhase;
  attribute float aSpeed;
  attribute float aSize;
  attribute float aBright;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uPixelRatio;
  uniform float uPlanetRadius;
  varying float vBright;

  void main() {
    float a = aPhase + uTime * aSpeed;
    vec3 p = vec3(cos(a), 0.0, sin(a)) * aRadius;
    // tilt the orbit (inclination about X), then turn its node (about Y)
    float ci = cos(aIncl), si = sin(aIncl);
    p = vec3(p.x, p.z * si, p.z * ci);
    float cr = cos(aRaan), sr = sin(aRaan);
    p = vec3(p.x * cr + p.z * sr, p.y, -p.x * sr + p.z * cr);

    // In Earth's shadow? (behind the planet relative to the sun, within its radius)
    vec3 L = normalize(uSunDir);
    float along = dot(p, L);
    float off = length(p - along * L);
    float lit = along > 0.0 ? 1.0 : smoothstep(uPlanetRadius * 0.99, uPlanetRadius * 1.03, off);

    // Solar panels catch the sun now and then
    float glint = 0.65 + 0.35 * sin(uTime * (1.5 + aPhase) + aPhase * 17.0);
    vBright = aBright * lit * glint;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uPixelRatio * (0.6 + 0.4 * lit);
  }
`

const fragmentShader = /* glsl */ `
  varying float vBright;
  void main() {
    if (vBright < 0.01) discard;
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    vec3 c = vec3(1.0, 0.96, 0.88) * vBright * core * core * 3.5;
    gl_FragColor = vec4(c, 1.0);
  }
`

function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const deg = THREE.MathUtils.degToRad
const periodToSpeed = (seconds) => (Math.PI * 2) / seconds

export function createSatellites({ sunDir, pixelRatio = 1, count = 22 }) {
  const rng = mulberry32(21)
  const sats = []

  // Scattered satellites at assorted altitudes and inclinations
  for (let i = 0; i < count; i++) {
    sats.push({
      radius: EARTH_RADIUS * (1.04 + rng() * 0.16),
      incl: deg(rng() * 100),
      raan: rng() * Math.PI * 2,
      phase: rng() * Math.PI * 2,
      speed: periodToSpeed(110 + rng() * 220) * (rng() < 0.1 ? -1 : 1),
      size: 1.6 + rng() * 1.2,
      bright: 0.35 + rng() * 0.45,
    })
  }

  // A Starlink "train": freshly launched satellites in a tight line on one orbit
  const train = { radius: EARTH_RADIUS * 1.05, incl: deg(53), raan: deg(200), phase: 0.9, speed: periodToSpeed(90) }
  for (let i = 0; i < 18; i++) {
    sats.push({ ...train, phase: train.phase - i * 0.011, size: 2.0, bright: 0.75 })
  }

  // The ISS: one brighter, slightly golden dot
  sats.push({ radius: EARTH_RADIUS * 1.065, incl: deg(51.6), raan: deg(40), phase: 2.4, speed: periodToSpeed(75), size: 3.6, bright: 1.6 })

  const n = sats.length
  const attr = (key) => new THREE.BufferAttribute(new Float32Array(sats.map((s) => s[key])), 1)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('aRadius', attr('radius'))
  g.setAttribute('aIncl', attr('incl'))
  g.setAttribute('aRaan', attr('raan'))
  g.setAttribute('aPhase', attr('phase'))
  g.setAttribute('aSpeed', attr('speed'))
  g.setAttribute('aSize', attr('size'))
  g.setAttribute('aBright', attr('bright'))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), EARTH_RADIUS * 1.3)

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: sunDir,
      uPixelRatio: { value: pixelRatio },
      uPlanetRadius: { value: EARTH_RADIUS },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })

  const points = new THREE.Points(g, material)
  points.name = 'Satellites'

  return {
    object: points,
    uniforms: material.uniforms,
    update(t) {
      material.uniforms.uTime.value = t
    },
  }
}
