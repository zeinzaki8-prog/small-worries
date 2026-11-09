import * as THREE from 'three'
import { MILKY_WAY_NORMAL } from './config.js'

const vertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aColor;
  uniform float uTime;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    vColor = aColor;
    vTwinkle = 0.75 + 0.25 * sin(uTime * (0.6 + aPhase) + aPhase * 40.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio;
  }
`

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vTwinkle;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor * vTwinkle, core * core);
  }
`

// Deterministic random so the sky is the same on every visit
function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createStarfield({ count = 9000, radius = 400, pixelRatio = 1 } = {}) {
  const rng = mulberry32(7)
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const phases = new Float32Array(count)

  // A tilted band where stars bunch up, a hint of the Milky Way
  const bandNormal = MILKY_WAY_NORMAL
  const v = new THREE.Vector3()
  const warm = new THREE.Color('#ffd2a6')
  const cool = new THREE.Color('#b9cdff')
  const white = new THREE.Color('#ffffff')
  const c = new THREE.Color()

  for (let i = 0; i < count; i++) {
    do {
      v.set(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1)
    } while (v.lengthSq() > 1 || v.lengthSq() < 0.01)
    v.normalize()
    if (i % 2 === 0) {
      const off = v.dot(bandNormal)
      v.addScaledVector(bandNormal, -off * 0.85).normalize()
    }
    v.multiplyScalar(radius)
    positions.set([v.x, v.y, v.z], i * 3)

    const b = rng()
    sizes[i] = b > 0.995 ? 4.0 : b > 0.96 ? 2.6 : b > 0.8 ? 1.7 : 1.1
    const t = rng()
    c.copy(t < 0.12 ? warm : t > 0.82 ? cool : white).multiplyScalar(0.35 + rng() * 0.65)
    colors.set([c.r, c.g, c.b], i * 3)
    phases[i] = rng()
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: pixelRatio } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })

  const points = new THREE.Points(geometry, material)
  points.frustumCulled = false
  points.name = 'Starfield'

  return {
    object: points,
    update(time) {
      material.uniforms.uTime.value = time
    },
  }
}
