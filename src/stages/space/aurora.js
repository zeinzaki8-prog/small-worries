import * as THREE from 'three'
import { noiseGLSL, safeColorGLSL } from './shaders/noise.js'
import { EARTH_RADIUS } from './config.js'

// Aurora ovals around both magnetic poles (~67° latitude), night side only.
// Two parts per pole: standing CURTAINS (read beautifully at the horizon/limb) and a
// GLOW band on the surface (reads from above, where curtains are edge-on).
const OVAL_LAT = THREE.MathUtils.degToRad(67)

const common = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform float uIntensity;
  ${noiseGLSL}
  ${safeColorGLSL}

  // Wobbly oval latitude, periodic in longitude
  float ovalLat(float lon, float baseLat) {
    return baseLat
      + 0.035 * sin(lon * 3.0 + uTime * 0.05)
      + 0.018 * sin(lon * 7.0 - uTime * 0.08);
  }

  // Curtain brightness along the oval: periodic in longitude, drifting in time
  float curtains(float lon, float t) {
    vec3 c = vec3(cos(lon), sin(lon), 0.0);
    // Broken into separate patches (folds), each streaked with fine vertical rays
    float broad = fbm3(c * 4.0 + vec3(0.0, 0.0, t * 0.04));
    float folds = noise3(c * 14.0 + vec3(5.0, 0.0, t * 0.08));
    float rays = noise3(c * 90.0 + vec3(0.0, 0.0, t * 0.3));
    float patchy = smoothstep(0.36, 0.76, broad) * smoothstep(0.18, 0.65, folds);
    return patchy * (0.25 + 0.75 * rays * rays * rays) * 1.6;
  }

  float nightMask(vec3 worldPos) {
    return smoothstep(0.12, -0.15, dot(normalize(worldPos), normalize(uSunDir)));
  }
`

const curtainVertex = /* glsl */ `
  attribute float aLon;
  attribute float aHeight;
  uniform float uBaseLat; // signed: + north, - south
  varying float vLon;
  varying float vHeight;
  varying vec3 vWorldPos;
  ${common}
  void main() {
    float lat = ovalLat(aLon, abs(uBaseLat)) * sign(uBaseLat);
    float r = ${EARTH_RADIUS.toFixed(4)} * (1.004 + aHeight * 0.028);
    vec3 p = r * vec3(cos(lat) * cos(aLon), sin(lat), cos(lat) * sin(aLon));
    vLon = aLon;
    vHeight = aHeight;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const curtainFragment = /* glsl */ `
  varying float vLon;
  varying float vHeight;
  varying vec3 vWorldPos;
  ${common}
  void main() {
    float h = vHeight;
    // Sharp bright lower edge, long fade upward
    float vertical = smoothstep(0.0, 0.07, h) * pow(clamp(1.0 - h, 0.0, 1.0), 1.6);
    vec3 green = vec3(0.25, 1.0, 0.5);
    vec3 magenta = vec3(0.75, 0.25, 0.85);
    vec3 col = mix(green, magenta, smoothstep(0.45, 1.0, h));
    col *= curtains(vLon, uTime) * vertical * nightMask(vWorldPos) * uIntensity;
    gl_FragColor = vec4(safeColor(col), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const glowVertex = /* glsl */ `
  varying vec3 vLocal;
  varying vec3 vWorldPos;
  void main() {
    vLocal = position;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`

const glowFragment = /* glsl */ `
  uniform float uBaseLat;
  varying vec3 vLocal;
  varying vec3 vWorldPos;
  ${common}
  void main() {
    vec3 n = normalize(vLocal);
    float lat = asin(clamp(n.y, -1.0, 1.0));
    float lon = atan(n.z, n.x);
    float target = ovalLat(lon, uBaseLat);
    float d = (abs(lat) - target) / 0.02;
    float band = exp(-d * d);
    if (band < 0.01) discard; // most of the planet: no noise work at all
    vec3 col = vec3(0.2, 1.0, 0.45) * band * curtains(lon, uTime) * nightMask(vWorldPos) * uIntensity * 0.3;
    gl_FragColor = vec4(safeColor(col), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

function curtainGeometry(segments = 360) {
  const lon = new Float32Array((segments + 1) * 2)
  const height = new Float32Array((segments + 1) * 2)
  const index = []
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2
    lon[i * 2] = a
    lon[i * 2 + 1] = a
    height[i * 2] = 0
    height[i * 2 + 1] = 1
    if (i < segments) {
      const k = i * 2
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('aLon', new THREE.BufferAttribute(lon, 1))
  g.setAttribute('aHeight', new THREE.BufferAttribute(height, 1))
  // three needs a position attribute to draw; the shader builds the real positions
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lon.length * 3), 3))
  g.setIndex(index)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), EARTH_RADIUS * 1.1)
  return g
}

export function createAurora({ sunDir }) {
  const group = new THREE.Group()
  group.name = 'Aurora'
  const shared = { uTime: { value: 0 }, uSunDir: sunDir, uIntensity: { value: 1.0 } }
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }

  const curtainGeo = curtainGeometry()
  const glowGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.003, 192, 96)

  for (const sign of [1, -1]) {
    const curtain = new THREE.Mesh(
      curtainGeo,
      new THREE.ShaderMaterial({
        vertexShader: curtainVertex,
        fragmentShader: curtainFragment,
        uniforms: { ...shared, uBaseLat: { value: OVAL_LAT * sign } },
        side: THREE.DoubleSide,
        ...additive,
      }),
    )
    const glow = new THREE.Mesh(
      glowGeo,
      new THREE.ShaderMaterial({
        vertexShader: glowVertex,
        fragmentShader: glowFragment,
        uniforms: { ...shared, uBaseLat: { value: OVAL_LAT } },
        ...additive,
      }),
    )
    // The glow sphere covers both hemispheres, so only add it once
    if (sign === 1) group.add(glow)
    group.add(curtain)
  }

  return {
    object: group,
    uniforms: shared,
    update(t) {
      shared.uTime.value = t
    },
  }
}
