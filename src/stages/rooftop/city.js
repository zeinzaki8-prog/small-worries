import * as THREE from 'three'
import { toon, glow, PALETTE } from './toon.js'
import { createCairoTower } from './tower.js'
import { createNileLife } from './nile.js'
import { createCorniche, PAVEMENT_EDGE, GROUND_EDGE } from './corniche.js'
import { MOON_DIRECTION } from './sky.js'
import { createOutskirts } from './outskirts.js'
import { createReflections, createMovingReflections, updateReflections, createFeluccas, createPalms, createMosque, createRoofClutter, createSigns } from './cairo.js'

/*
 * Cairo at night, at real scale (1 unit = 1 m). Layout (top view):
 *
 *   -x = WEST                                                    +x = EAST
 *   west bank (Zamalek / Imbaba) | the Nile (x -70 … -620) | corniche | our roof (origin) | Shubra
 *
 * Our roof is the top of an 8-storey building on the corniche, looking west over the river.
 */
export const RIVER = { east: -70, west: -620 }
export const ROOF_HEIGHT = 24
// The modelled city's ground (its blocks reach x -3200..2200, z ±2600): outskirts.js beyond
const MODELLED = { x0: -3300, x1: 2300, z0: -2700, z1: 2700 }
// Artistic licence: the real tower is ~5 km upriver on Gezira. Brought closer and across
// the water so it stands in the resting view, left of Youssef, like it would in a postcard.
export const TOWER = { x: -900, z: 83 }

function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------------------------------
// Buildings: one instanced box, windows drawn by the shader (lit / unlit / colour per window)
// ---------------------------------------------------------------------------------------
const buildingVertex = /* glsl */ `
  attribute float aSeed;
  attribute vec3 aTint;
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying float vSeed;
  varying vec3 vTint;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal); // instances are unrotated boxes
    vSeed = aSeed;
    vTint = aTint;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const buildingFragment = /* glsl */ `
  uniform vec3 uMoonDir;
  uniform float uLitRatio;
  uniform float uTime;
  varying vec3 vWorldPos;
  varying vec3 vNormalW;
  varying float vSeed;
  varying vec3 vTint;
  #include <fog_pars_fragment>

  float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

  void main() {
    // Seeds are whole numbers; rounding undoes interpolation error that hash() would turn into static
    float seed = floor(vSeed + 0.5);
    vec3 n = normalize(vNormalW);
    // Toon light: two flat bands of moonlight + a warm bounce from the street glow below
    float ndl = dot(n, normalize(uMoonDir));
    float light = 0.22 + 0.22 * step(0.15, ndl) + 0.1 * step(0.6, ndl);
    vec3 col = vTint * light;
    col += vec3(0.16, 0.08, 0.03) * smoothstep(30.0, 0.0, vWorldPos.y); // street glow

    bool roof = n.y > 0.5;
    if (!roof) {
      float u = abs(n.x) > 0.5 ? vWorldPos.z : vWorldPos.x;
      vec2 cellSize = vec2(3.2, 3.0);
      vec2 g = vec2(u, vWorldPos.y) / cellSize;
      vec2 cell = floor(g);
      vec2 f = fract(g);
      // Rounded: interpolated normals wobble per pixel, which turned the window hash into static
      float face = floor(n.x * 3.0 + n.z * 7.0 + 0.5);
      bool inWindow = f.x > 0.24 && f.x < 0.76 && f.y > 0.32 && f.y < 0.82;
      if (vWorldPos.y < 3.2) {
        // Ground floor: shopfronts, mostly lit
        float shop = hash(vec3(cell.x, 0.0, seed + face));
        if (f.y > 0.15 && f.y < 0.85 && shop < 0.6) col = mix(vec3(1.0, 0.75, 0.45), vec3(0.8, 0.95, 1.0), step(0.35, shop)) * 1.6;
      } else if (inWindow) {
        float h = hash(vec3(cell, seed * 13.0 + face));
        float kind = hash(vec3(cell.yx, seed + 2.0 + face));
        if (h < uLitRatio) {
          vec3 warm = vec3(1.0, 0.68, 0.38);
          vec3 tube = vec3(0.78, 0.95, 1.0); // Cairo's fluorescent tubes
          vec3 tv = vec3(0.45, 0.62, 1.0) * (0.75 + 0.25 * sin(uTime * 7.0 + h * 50.0));
          vec3 lit = kind < 0.55 ? warm : (kind < 0.9 ? tube : tv);
          col = lit * (0.9 + 1.1 * hash(vec3(cell, seed + 5.0)));
        } else {
          col *= 0.45; // dark glass
        }
      }
    } else {
      col *= 0.75;
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

function createBuildings(rng) {
  const lots = [] // [x, z, w, d, h]
  // Cairo is sand, ochre and unpainted red brick (with the odd faded pastel)
  const tints = [new THREE.Color('#6b5a46'), new THREE.Color('#7a6248'), new THREE.Color('#6e4c3c'), new THREE.Color('#5f564b'), new THREE.Color('#7b6a52'), new THREE.Color('#6a5a5e')]

  function fill({ x0, x1, z0, z1, step, minH, maxH, keep = 0.82, tall = 0 }) {
    for (let x = x0; x < x1; x += step) {
      for (let z = z0; z < z1; z += step) {
        const ix = Math.round(x / step)
        const iz = Math.round(z / step)
        if (ix % 5 === 0 || iz % 6 === 0) continue // streets
        if (rng() > keep) continue
        const w = step * (0.6 + rng() * 0.3)
        const d = step * (0.6 + rng() * 0.3)
        let h = minH + Math.pow(rng(), 1.6) * (maxH - minH)
        if (rng() < tall) h *= 1.8 + rng() * 0.8
        lots.push([x + (rng() - 0.5) * step * 0.2, z + (rng() - 0.5) * step * 0.2, w, d, h])
      }
    }
  }

  const clearOfRoof = (b) => !(Math.abs(b[0]) < 22 && Math.abs(b[1]) < 18) && Math.hypot(b[0] - TOWER.x, b[1] - TOWER.z) > 55

  // Our own building (the roof slab sits on top of it)
  lots.push([0, 0, 16, 12, ROOF_HEIGHT])
  // Front row on the corniche either side of us: frames the view of the river
  for (let z = -320; z < 320; z += 18) {
    if (Math.abs(z) < 16) continue
    lots.push([-4 + (rng() - 0.5) * 3, z, 12 + rng() * 5, 13 + rng() * 3, 18 + rng() * 22])
  }
  // East bank, near then far (mostly behind and beside us)
  const before = lots.length
  fill({ x0: 14, x1: 380, z0: -400, z1: 400, step: 17, minH: 14, maxH: 42 })
  fill({ x0: 380, x1: 2200, z0: -2600, z1: 2600, step: 40, minH: 12, maxH: 55, keep: 0.7 })
  fill({ x0: -30, x1: 14, z0: -2600, z1: -400, step: 22, minH: 18, maxH: 45 })
  fill({ x0: -30, x1: 14, z0: 400, z1: 2600, step: 22, minH: 18, maxH: 45 })
  // West bank: Zamalek / Imbaba, with a few hotel towers along the water
  fill({ x0: -3200, x1: RIVER.west - 40, z0: -2600, z1: 2600, step: 34, minH: 12, maxH: 42, keep: 0.75, tall: 0.008 })
  for (let i = before; i < lots.length; i++) if (!clearOfRoof(lots[i])) lots.splice(i--, 1)
  // Nothing on our bank stands on the pavement: trim any block that reaches past it (the
  // far rows up and down the river used to poke metres into the street and its lamp posts)
  const kerbLine = PAVEMENT_EDGE + 1
  for (let i = 0; i < lots.length; i++) {
    const [x, z, w, d, h] = lots[i]
    if (x < RIVER.east || x - w / 2 >= kerbLine) continue
    const right = x + w / 2
    if (right - kerbLine < 6) lots.splice(i--, 1)
    else lots[i] = [(kerbLine + right) / 2, z, right - kerbLine, d, h]
  }

  const geometry = new THREE.BoxGeometry(1, 1, 1)
  geometry.translate(0, 0.5, 0)
  const material = new THREE.ShaderMaterial({
    vertexShader: buildingVertex,
    fragmentShader: buildingFragment,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uMoonDir: { value: MOON_DIRECTION.clone() }, uLitRatio: { value: 0.27 }, uTime: { value: 0 } },
    ]),
  })

  // One instanced mesh per set of lots, all sharing the material (one clock, one shader)
  function instanced(list, geo, rng) {
    const mesh = new THREE.InstancedMesh(geo, material, list.length)
    const seeds = new Float32Array(list.length)
    const tintArr = new Float32Array(list.length * 3)
    const m = new THREE.Matrix4()
    list.forEach(([x, z, w, d, h], i) => {
      m.makeScale(w, h, d).setPosition(x, 0, z)
      mesh.setMatrixAt(i, m)
      seeds[i] = Math.floor(rng() * 1000)
      const t = tints[Math.floor(rng() * tints.length)]
      tintArr.set([t.r, t.g, t.b], i * 3)
    })
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
    geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(tintArr, 3))
    return mesh
  }
  const outerGeometry = geometry.clone()
  const mesh = instanced(lots, geometry, rng)
  mesh.name = 'Buildings'
  mesh.receiveShadow = true

  // Beyond the modelled city, more of Cairo out to ~9 km: the same blocks, sparser and lower
  // with distance, so the climb shows real roofs with height and parallax running off into
  // the night haze (a flat picture of lights at that angle only ever looks flat). The Nile
  // and our corniche run on through it. One more draw call; from the roof it's all in fog.
  // (its own random sequence, so the rest of the city's dressing stays exactly where it was)
  const orng = mulberry32(77)
  const outer = []
  const step = 70
  for (let x = -9100; x < 8100; x += step) {
    for (let z = -9100; z < 9100; z += step) {
      if (x > MODELLED.x0 && x < MODELLED.x1 && z > MODELLED.z0 && z < MODELLED.z1) continue
      if (x > RIVER.west - 45 && x < GROUND_EDGE + 12) continue // the river and the corniche
      if (Math.round(x / step) % 5 === 0 || Math.round(z / step) % 6 === 0) continue // streets
      const r = Math.hypot(x + 345, z)
      if (orng() > 0.8 * Math.exp(-(r - 3000) / 4500)) continue
      const h = (9 + Math.pow(orng(), 1.7) * 30) * (0.6 + 0.4 * Math.exp(-(r - 3000) / 6000))
      outer.push([x + (orng() - 0.5) * step * 0.25, z + (orng() - 0.5) * step * 0.25, step * (0.55 + orng() * 0.35), step * (0.55 + orng() * 0.35), h])
    }
  }
  const outerMesh = instanced(outer, outerGeometry, orng)
  outerMesh.name = 'Outer Cairo'

  return { mesh, outerMesh, material, count: lots.length + outer.length, lots }
}

// ---------------------------------------------------------------------------------------
// The Nile: dark water, moon glitter, broken reflections of both banks' lights
// ---------------------------------------------------------------------------------------
const waterVertex = /* glsl */ `
  varying vec3 vWorldPos;
  #include <fog_pars_vertex>
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`
const waterFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uMoonDir;
  uniform vec2 uBanks; // x of east and west bank
  varying vec3 vWorldPos;
  #include <fog_pars_fragment>

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  // The river's surface: a slow swell running with the current (along z), wind chop across
  // it, and fine ripples. \`fine\` fades the small waves out with distance so they don't shimmer.
  float surface(vec2 p, float fine) {
    float t = uTime;
    float h = noise(p * vec2(0.035, 0.012) + vec2(0.0, t * 0.05));
    h += noise(p * vec2(0.11, 0.045) + vec2(t * 0.06, -t * 0.11)) * 0.5;
    h += noise(p * vec2(0.33, 0.16) - vec2(t * 0.15, t * 0.2)) * 0.25 * fine;
    h += noise(p * vec2(0.9, 0.5) + vec2(t * 0.3, -t * 0.35)) * 0.12 * fine * fine;
    return h;
  }

  // The same night sky the dome draws, so the water mirrors what's above it
  vec3 sky(vec3 d) {
    float h = max(d.y, 0.0);
    vec3 col = mix(vec3(0.042, 0.023, 0.058), vec3(0.010, 0.015, 0.065), smoothstep(0.0, 0.22, h));
    col = mix(col, vec3(0.0015, 0.003, 0.014), smoothstep(0.12, 0.75, h));
    col += vec3(0.254, 0.085, 0.03) * (exp(-h * 11.0) + exp(-h * 3.2) * 0.22);
    return col;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    vec3 toEye = cameraPosition - vWorldPos;
    float dist = length(toEye);
    vec3 V = toEye / max(dist, 0.001);

    // Surface normal from the height field (wider steps further away)
    float fine = 1.0 / (1.0 + dist * 0.004);
    float e = 0.6 + dist * 0.006;
    float h0 = surface(p, fine);
    float hx = surface(p + vec2(e, 0.0), fine);
    float hz = surface(p + vec2(0.0, e), fine);
    float steep = 2.2 / (1.0 + dist * 0.0012);
    vec3 N = normalize(vec3(-(hx - h0) / e * steep, 1.0, -(hz - h0) / e * steep));

    // Fresnel: looking down you see into the murky green-brown Nile; at a glancing angle
    // (most of the river from up here) it mirrors the sky and the glow over the city
    float facing = clamp(dot(N, V), 0.0, 1.0);
    float fres = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 deep = vec3(0.004, 0.009, 0.007);
    vec3 col = mix(deep, sky(R), fres);

    // Moonlight breaking into glitter on the wave tops
    float m = clamp(dot(R, normalize(uMoonDir)), 0.0, 1.0);
    col += vec3(0.85, 0.9, 1.0) * (pow(m, 600.0) * 2.5 + pow(m, 60.0) * 0.05);

    // The banks' lights lying on the water: columns of warm light smeared toward the
    // viewer and broken up by the ripples. (Individual lamps add their own streaks on top.)
    float wobble = (h0 - 0.9) * 14.0;
    float colsW = noise(vec2((p.y + wobble) * 0.07, 3.0));
    float colsE = noise(vec2((p.y + wobble) * 0.11, 9.0));
    float broken = smoothstep(0.3, 0.8, noise(vec2(p.y * 0.25, p.x * 0.06 + uTime * 0.45)));
    float nearWest = smoothstep(300.0, 0.0, p.x - uBanks.y);
    float nearEast = smoothstep(110.0, 0.0, uBanks.x - p.x);
    // (aimed at eye level on the roof: from the climbing camera they would smear, so they fade)
    float fromRoof = 1.0 - smoothstep(30.0, 68.0, cameraPosition.y);
    col += vec3(1.0, 0.62, 0.3) * colsW * colsW * broken * nearWest * nearWest * 0.22 * fromRoof;
    col += vec3(1.0, 0.7, 0.4) * colsE * colsE * broken * nearEast * 0.1 * fromRoof;

    // Seen from above, the water would be a black slab: instead the city's glow lies along
    // both banks and the orange sky over Cairo catches on the ripples
    float fromAbove = smoothstep(60.0, 400.0, cameraPosition.y);
    if (fromAbove > 0.0) {
      float banks = exp(-(p.x - uBanks.y) / 32.0) + exp(-(uBanks.x - p.x) / 24.0); // a fringe, not a wash
      float ripple = 0.6 + 0.8 * smoothstep(0.7, 1.4, h0);
      col += (vec3(1.0, 0.55, 0.25) * 0.06 * banks * (0.4 + 0.6 * broken) + vec3(0.0035, 0.0026, 0.0055) * ripple) * fromAbove;
    }

    gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

function createNile() {
  const width = RIVER.east - RIVER.west
  const geo = new THREE.PlaneGeometry(width, 9000, 1, 1)
  geo.rotateX(-Math.PI / 2)
  const material = new THREE.ShaderMaterial({
    vertexShader: waterVertex,
    fragmentShader: waterFragment,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTime: { value: 0 }, uMoonDir: { value: MOON_DIRECTION.clone() }, uBanks: { value: new THREE.Vector2(RIVER.east, RIVER.west) } },
    ]),
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.position.set((RIVER.east + RIVER.west) / 2, 0.2, 0)
  mesh.name = 'Nile'
  return { mesh, material }
}

// ---------------------------------------------------------------------------------------
// Traffic & moving lights: points sliding along straight lanes, all on the GPU
// ---------------------------------------------------------------------------------------
const trafficVertex = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aEnd;
  attribute float aOffset;
  attribute float aSpeed;
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aClear;
  uniform float uTime;
  uniform float uScale;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float len = length(aEnd - aStart);
    float s = fract(aOffset + uTime * aSpeed / len);
    vec3 p = mix(aStart, aEnd, s);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uScale / -mv.z, 1.0, 14.0);
    vColor = aColor;
    vFade = exp(-(-mv.z) * 0.00035) * smoothstep(0.0, 0.03, s) * smoothstep(1.0, 0.97, s);
    // lanes shared with the real cars: no dots where the cars drive, only further off
    if (aClear > 0.0) vFade *= smoothstep(aClear, aClear + 150.0, abs(p.z));
  }
`
const trafficFragment = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(vColor * a * a * vFade, 1.0);
  }
`

function createTraffic(lanes) {
  // lanes: [{ from:[x,y,z], to:[x,y,z], count, speed, color, size, clear }]
  // clear: hide the lights within this many metres of z = 0 (where real cars drive instead)
  const items = []
  for (const lane of lanes) {
    for (let i = 0; i < lane.count; i++) {
      items.push({ ...lane, offset: (i + Math.random() * 0.6) / lane.count, speed: lane.speed * (0.85 + Math.random() * 0.3) })
    }
  }
  const n = items.length
  const g = new THREE.BufferGeometry()
  const f3 = (fn) => new THREE.BufferAttribute(new Float32Array(items.flatMap(fn)), 3)
  const f1 = (fn) => new THREE.BufferAttribute(new Float32Array(items.map(fn)), 1)
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('aStart', f3((it) => it.from))
  g.setAttribute('aEnd', f3((it) => it.to))
  g.setAttribute('aColor', f3((it) => new THREE.Color(it.color).multiplyScalar(it.intensity ?? 2.5).toArray()))
  g.setAttribute('aOffset', f1((it) => it.offset))
  g.setAttribute('aSpeed', f1((it) => it.speed))
  g.setAttribute('aSize', f1((it) => it.size ?? 1.2))
  g.setAttribute('aClear', f1((it) => it.clear ?? 0))
  const material = new THREE.ShaderMaterial({
    vertexShader: trafficVertex,
    fragmentShader: trafficFragment,
    uniforms: { uTime: { value: 0 }, uScale: { value: 400 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const points = new THREE.Points(g, material)
  points.frustumCulled = false
  points.name = 'Traffic'
  return { points, material }
}

// ---------------------------------------------------------------------------------------
// Static light rows (street lamps): one instanced glowing sphere each
// ---------------------------------------------------------------------------------------
function lampRow(positions, color, radius = 0.45, intensity = 4) {
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(radius, 8, 6), glow(color, intensity), positions.length)
  const m = new THREE.Matrix4()
  positions.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p[0], p[1], p[2])))
  return mesh
}

// ---------------------------------------------------------------------------------------
// Landmarks: minarets (with their green lights). The Cairo Tower lives in tower.js
// ---------------------------------------------------------------------------------------
export function minaret(height) {
  const g = new THREE.Group()
  const stone = toon('#7d7266')
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.4, height, 8), stone)
  shaft.position.y = height / 2
  const balcony = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.4, 1.2, 8), stone)
  balcony.position.y = height * 0.72
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.9, 0.25, 6, 24), glow('#3dff7a', 3))
  ring.rotation.x = Math.PI / 2
  ring.position.y = height * 0.72 + 0.8
  const top = new THREE.Mesh(new THREE.ConeGeometry(1.4, 5, 8), stone)
  top.position.y = height + 2.5
  const crescent = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.18, 6, 16, Math.PI * 1.3), glow('#3dff7a', 3))
  crescent.position.y = height + 6.2
  g.add(shaft, balcony, ring, top, crescent)
  return g
}

function bridge(z, rng) {
  const g = new THREE.Group()
  const deckY = 14
  const length = RIVER.east - RIVER.west + 60
  const cx = (RIVER.east + RIVER.west) / 2
  const deck = new THREE.Mesh(new THREE.BoxGeometry(length, 2.2, 24), toon(PALETTE.concreteDark))
  deck.position.set(cx, deckY, z)
  g.add(deck)
  for (let x = RIVER.east - 40; x > RIVER.west; x -= 70) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(6, deckY, 18), toon(PALETTE.concreteDark))
    pier.position.set(x, deckY / 2, z)
    g.add(pier)
  }
  const lamps = []
  for (let x = RIVER.east + 25; x > RIVER.west - 25; x -= 22) lamps.push([x, deckY + 9, z - 11], [x, deckY + 9, z + 11])
  g.add(lampRow(lamps, '#ffb36b', 0.55, 4))
  // The blue LED strips Cairo's Nile bridges wear at night, along both edges under the deck
  const ledMat = glow('#3d8bff', 3.2)
  for (const side of [-1, 1]) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(length, 0.35, 0.35), ledMat)
    led.position.set(cx, deckY - 1.2, z + side * 12.1)
    g.add(led)
  }
  return { group: g, deckY, lamps, z }
}

function partyBoat(color) {
  // Nile party boats: a low hull outlined in bright, cheerful lights
  const g = new THREE.Group()
  const hull = new THREE.Mesh(new THREE.BoxGeometry(6, 2.2, 26), toon('#d8d2c4'))
  hull.position.y = 1.1
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 18), toon('#efe7d6'))
  cabin.position.y = 3.4
  const trimMat = glow(color, 3.5)
  const trimA = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.25, 26.2), trimMat)
  trimA.position.y = 2.3
  const trimB = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.25, 18.2), trimMat)
  trimB.position.y = 4.7
  g.add(hull, cabin, trimA, trimB)
  return g
}

// ---------------------------------------------------------------------------------------

export function createCity({ seed = 3 } = {}) {
  const rng = mulberry32(seed)
  const group = new THREE.Group()
  group.name = 'Cairo'

  // Ground on both banks (dark, so lights carry the scene). Ours starts where the paving
  // ends, under the front row: the promenade, road and pavements are their own surfaces,
  // and a ground plane a few centimetres under them flickers through in the distance.
  // The modelled ground covers the modelled city; beyond it, the outskirts carry the lights
  // on to the horizon (outskirts.js). The two never overlap, so nothing flickers between them.
  const groundMat = toon('#2a2522')
  const east = new THREE.Mesh(new THREE.PlaneGeometry(MODELLED.x1 - GROUND_EDGE, MODELLED.z1 - MODELLED.z0), groundMat)
  east.rotation.x = -Math.PI / 2
  east.position.set((GROUND_EDGE + MODELLED.x1) / 2, 0, 0)
  const west = new THREE.Mesh(new THREE.PlaneGeometry(RIVER.west - MODELLED.x0, MODELLED.z1 - MODELLED.z0), groundMat)
  west.rotation.x = -Math.PI / 2
  west.position.set((RIVER.west + MODELLED.x0) / 2, 0, 0)
  east.receiveShadow = true
  group.add(east, west)
  group.add(createOutskirts({ hole: MODELLED, river: RIVER, riverLength: 4500, cornicheLength: 8968 / 2, bandEast: GROUND_EDGE }))

  const buildings = createBuildings(rng)
  group.add(buildings.mesh, buildings.outerMesh)

  const nile = createNile()
  group.add(nile.mesh)

  // Corniche lamps on the road and the riverside promenade, both banks
  const lamps = []
  for (let z = -4000; z < 4000; z += 28) {
    lamps.push([-40, 8, z], [RIVER.east + 4, 6, z + 14], [RIVER.west - 4, 6, z], [RIVER.west - 34, 8, z + 14])
  }
  group.add(lampRow(lamps, '#ffad5c', 0.45, 4))

  // Bridges: one to the north (right of the view), one to the south (left)
  const north = bridge(-950, rng)
  const south = bridge(1700, rng)
  group.add(north.group, south.group)

  // Moving lights: corniche traffic (headlights one way, tail lights the other) + bridges.
  // Below us the corniche has real cars (corniche.js, within 450 m); these dots only carry
  // the traffic on into the distance beyond them.
  const W = '#fff3dc'
  const R = '#ff3020'
  const traffic = createTraffic([
    { from: [-49, 0.8, -4000], to: [-49, 0.8, 4000], count: 160, speed: 14, color: W, clear: 460 },
    { from: [-55, 0.8, 4000], to: [-55, 0.8, -4000], count: 160, speed: 14, color: R, intensity: 2, clear: 460 },
    { from: [RIVER.west - 20, 0.8, 4000], to: [RIVER.west - 20, 0.8, -4000], count: 120, speed: 12, color: W },
    { from: [RIVER.east + 30, north.deckY + 1.3, -955], to: [RIVER.west - 30, north.deckY + 1.3, -955], count: 22, speed: 11, color: W },
    { from: [RIVER.west - 30, north.deckY + 1.3, -945], to: [RIVER.east + 30, north.deckY + 1.3, -945], count: 22, speed: 11, color: R, intensity: 2 },
    { from: [RIVER.east + 30, south.deckY + 1.3, 1695], to: [RIVER.west - 30, south.deckY + 1.3, 1695], count: 22, speed: 11, color: W },
    { from: [RIVER.west - 30, south.deckY + 1.3, 1705], to: [RIVER.east + 30, south.deckY + 1.3, 1705], count: 22, speed: 11, color: R, intensity: 2 },
    // Aircraft heading into Cairo airport: a few blinking dots, slow and high
    { from: [-6000, 900, -3000], to: [6000, 700, 1500], count: 2, speed: 70, color: '#ffffff', intensity: 3, size: 3 },
  ])
  group.add(traffic.points)

  // Party boats drifting on the Nile
  const boats = []
  const boatColors = ['#ff3fa4', '#3fd3ff', '#9cff3f', '#ffb13f', '#b46bff']
  for (let i = 0; i < 5; i++) {
    const b = partyBoat(boatColors[i])
    const lane = RIVER.east - 80 - rng() * (RIVER.east - RIVER.west - 160)
    b.position.set(lane, 0, -1500 + i * 700)
    boats.push({ mesh: b, color: boatColors[i], z0: b.position.z, speed: (rng() < 0.5 ? -1 : 1) * (2 + rng() * 2.5) })
    group.add(b)
  }

  // Minarets on both banks (their green lights are a signature of Cairo at night)
  const minaretSpots = [
    [180, -420], [260, 520], [620, -1300], [900, 900], [1400, -300], [-900, -1600], [-1200, 300],
    [-760, 1100], [-1700, -600], [-2100, 1500], [60, -1500], [40, 1250],
  ]
  for (const [x, z] of minaretSpots) {
    const m = minaret(45 + rng() * 25)
    m.position.set(x, 0, z)
    group.add(m)
  }

  // The Cairo Tower, lattice lit in slowly changing LED colour
  const tower = createCairoTower()
  tower.object.position.set(TOWER.x, 0, TOWER.z)
  group.add(tower.object)
  const towerPos = new THREE.Vector3(RIVER.west + 6, 0, TOWER.z)
  const towerLights = [-8, 8].map((dz) => ({ position: towerPos.clone().setZ(TOWER.z + dz), y: 40, color: tower.color, intensity: 0.9 }))

  // --- Cairo dressing (cairo.js) ---------------------------------------------------------
  const viewer = { x: 0, z: 0 }

  // Feluccas with their lateen sails, some strung with lights
  const feluccas = createFeluccas({ rng, river: RIVER })
  group.add(feluccas.object)

  // Date palms along both corniches
  const palmSpots = []
  for (let z = -1400; z < 1400; z += 19 + rng() * 10) palmSpots.push([RIVER.east + 9 + rng() * 2, z, 8 + rng() * 5])
  for (let z = -1800; z < 1800; z += 24 + rng() * 12) palmSpots.push([RIVER.west - 14 - rng() * 4, z, 9 + rng() * 6])
  group.add(createPalms({ rng, spots: palmSpots }))

  // Lit mosques across the river, and the Muhammad Ali Mosque on the Citadel far to the
  // south-east (behind you; it shows up when you turn around)
  for (const [x, z, r] of [[-860, -380, 8], [-1180, 760, 9], [-1500, -1200, 7], [420, 980, 7], [700, -760, 8]]) {
    const m = createMosque({ domeR: r, minaretH: 40 + r * 2, minaret })
    m.position.set(x, 0, z)
    m.rotation.y = rng() * Math.PI
    group.add(m)
  }
  const citadelHill = new THREE.Mesh(new THREE.CylinderGeometry(260, 420, 70, 10), toon('#3a3029'))
  citadelHill.position.set(2600, 35, 2400)
  const citadel = createMosque({ domeR: 16, minaretH: 82, minaret, color: '#d8ccb0' })
  citadel.position.set(2600, 70, 2400)
  citadel.rotation.y = -0.6
  group.add(citadelHill, citadel)

  // Satellite dishes, water tanks, stair boxes and rebar on every roof nearby
  group.add(createRoofClutter({ rng, lots: buildings.lots }))

  // The Nile's own cast: pyramids on the horizon, floating restaurants, rowboats, reeds
  const nileLife = createNileLife({ river: RIVER, rng })
  group.add(nileLife.object)

  // Reflections of the far-bank promenade, the bridges, the hotels
  // The corniche road below us, its traffic, the flag, and the towers across the water
  const corniche = createCorniche({ river: RIVER })
  group.add(corniche.object)

  const reflectLights = [...nileLife.lights, ...corniche.lights]
  for (const [x, y, z] of lamps) if (x < RIVER.east && Math.abs(z) < 2600) reflectLights.push({ x, y, z, color: '#ffad5c', intensity: 0.9 })
  for (const b of [north, south]) {
    for (const [x, y, z] of b.lamps) if (x < RIVER.east - 4 && x > RIVER.west + 4) reflectLights.push({ x, y, z: z + (z > b.z ? 2 : -2), color: '#ffb36b', intensity: 1 })
    for (let x = RIVER.east - 30; x > RIVER.west + 20; x -= 18) reflectLights.push({ x, y: b.deckY - 1.2, z: b.z + 13, color: '#3d8bff', intensity: 1.2 })
  }
  // Hotel towers on the far bank: a warm column of windows each
  for (const [bx, bz, , , h] of buildings.lots) {
    if (h > 55 && bx < RIVER.west && bx > RIVER.west - 140) reflectLights.push({ x: RIVER.west, y: h * 0.6, z: bz, color: '#ffd9a0', intensity: 0.7 })
  }
  const reflections = createReflections({ lights: reflectLights, viewer, river: RIVER })
  group.add(reflections)
  const moving = createMovingReflections({ viewer, river: RIVER, count: 20 })
  group.add(moving.mesh)

  // Arabic neon (waits for the font, then appears; its reflections join in)
  let signs = null
  createSigns({ rng, river: RIVER, lots: buildings.lots })
    .then((s) => {
      signs = s
      group.add(s.object)
      group.add(createReflections({ lights: s.lights, viewer, river: RIVER }))
    })
    .catch((err) => console.warn('Signs failed', err))

  // Things across the water that answer when touched (whispered lines, see hotspots.js).
  // The boats aren't in the keyboard list: they come and go, and they're only flavour.
  const meshesOf = (o) => {
    const out = []
    o.traverse((c) => c.isMesh && out.push(c))
    return out
  }
  const landmarks = [
    {
      id: 'tower', label: 'The Cairo Tower', meshes: meshesOf(tower.object), group: tower.object, anchor: new THREE.Vector3(0, 125, 0),
      lines: ['The Cairo Tower. 187 metres, finished in 1961.', 'A lotus in concrete. At night it changes colour.', 'From the top, on a clear day, you can see the Pyramids.'],
    },
    {
      id: 'citadel', label: 'The Citadel', meshes: meshesOf(citadel), group: citadel, anchor: new THREE.Vector3(0, 30, 0),
      lines: ['The Citadel, with Muhammad Ali’s mosque on top.', 'It has watched over the city for nearly two hundred years.'],
    },
    ...boats.map((b, i) => ({
      id: 'party-boat-' + i, label: 'A party boat', listed: false, meshes: meshesOf(b.mesh), group: b.mesh, anchor: new THREE.Vector3(0, 6, 0),
      lines: ['A party boat. Somebody’s wedding, probably.', 'If the wind turns, you can just hear the drums.'],
    })),
    ...feluccas.boats.map((b, i) => ({
      id: 'felucca-' + i, label: 'A felucca', listed: false, meshes: meshesOf(b.mesh), group: b.mesh, anchor: new THREE.Vector3(0, 7, 0),
      lines: ['A felucca. The Nile has carried that shape of sail for centuries.', 'Out on the water, the city goes quiet.'],
    })),
  ]

  return {
    object: group,
    landmarks,
    buildingCount: buildings.count,
    update(t, dt) {
      buildings.material.uniforms.uTime.value = t
      nile.material.uniforms.uTime.value = t
      traffic.material.uniforms.uTime.value = t
      for (const b of boats) {
        b.mesh.position.z += b.speed * dt
        if (b.mesh.position.z > 3000) b.mesh.position.z = -3000
        if (b.mesh.position.z < -3000) b.mesh.position.z = 3000
      }
      feluccas.update(t, dt)
      nileLife.update(t)
      corniche.update(t, dt)
      tower.update(t)
      signs?.update(t)
      updateReflections(t)
      moving.update([...towerLights, ...feluccas.lights(), ...boats.map((b) => ({ position: b.mesh.position, y: 4.7, color: b.color, intensity: 1.3 }))])
    },
    setPixelRatio(dpr) {
      traffic.material.uniforms.uScale.value = 400 * dpr
    },
  }
}
