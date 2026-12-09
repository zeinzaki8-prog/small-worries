import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { toon, glow } from './toon.js'

/*
 * Cairo dressing: everything that makes the view read as Cairo and the Nile rather than
 * "a city by a river": feluccas, light reflections on the water, date palms, lit mosques
 * (and the Citadel on the skyline), Arabic neon, and the clutter on every neighbouring roof.
 * All instanced or merged where there are many of a thing, so it stays cheap.
 */

// ---------------------------------------------------------------------------------------
// Reflections: thin shimmering streaks on the water, pointing from each light toward the
// viewer (that's where a real reflection appears). Static ones are baked into one
// InstancedMesh; moving ones (boats) are re-aimed every frame.
// ---------------------------------------------------------------------------------------
const streakVertex = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSeed;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  varying float vDist;
  varying float vX;
  void main() {
    vUv = uv;
    vColor = aColor;
    vSeed = aSeed;
    vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vec4 mv = viewMatrix * wp;
    vDist = -mv.z;
    vX = wp.x;
    gl_Position = projectionMatrix * mv;
  }
`
const streakFragment = /* glsl */ `
  uniform float uTime;
  uniform vec2 uBanks; // x of the east and west bank
  uniform float uFade; // fades out as the camera rises (the streaks are aimed at the roof)
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSeed;
  varying float vDist;
  varying float vX;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  float noise(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  void main() {
    // Reflections live on the water only: a wide streak from a light on the bank would
    // otherwise spill over the wall and the promenade
    if (vX > uBanks.x - 0.3 || vX < uBanks.y + 0.3) discard;
    // u: 0 at the light, 1 toward the viewer. v: across the streak.
    float across = smoothstep(0.0, 1.0, 1.0 - abs(clamp(vUv.y, 0.0, 1.0) * 2.0 - 1.0));
    // Clamped: interpolation can push uv a hair past 1, and pow() of a negative is NaN,
    // which bloom would smear across the whole frame
    float u = clamp(vUv.x, 0.0, 1.0);
    float along = smoothstep(0.0, 0.03, u) * pow(1.0 - u, 2.2);
    // Ripples break the streak into dashes that drift and flicker
    float dash = noise(u * 70.0 + vSeed * 17.0 - uTime * 0.8);
    dash = smoothstep(0.3, 0.75, dash) * (0.6 + 0.4 * noise(uTime * 2.0 + vSeed * 9.0));
    float fade = exp(-max(vDist, 0.0) * 0.00045);
    vec3 c = vColor * across * along * dash * fade * 2.4 * uFade;
    gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
  }
`

let streakMaterial = null
function getStreakMaterial(river) {
  if (streakMaterial) return streakMaterial
  streakMaterial = new THREE.ShaderMaterial({
    vertexShader: streakVertex,
    fragmentShader: streakFragment,
    uniforms: { uTime: { value: 0 }, uBanks: { value: new THREE.Vector2(1e6, -1e6) }, uFade: { value: 1 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    // 12 cm above the water: pulled towards the camera in depth so far streaks don't flicker
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  })
  streakMaterial.uniforms.uBanks.value.set(river.east, river.west)
  return streakMaterial
}

function streakGeometry() {
  const g = new THREE.PlaneGeometry(1, 1)
  g.rotateX(-Math.PI / 2) // flat on the water; local x = along the streak, z = across
  g.translate(0.5, 0, 0) // starts at the light, extends along +x
  return g
}

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _s = new THREE.Vector3()
const _p = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)

/** Matrix for a streak from a light's footprint toward the viewer, clipped to the river */
function streakMatrix(light, viewer, river, lengthScale = 1) {
  const dx = viewer.x - light.x
  const dz = viewer.z - light.z
  const ang = Math.atan2(-dz, dx) // rotate local +x to point at the viewer
  // On rippled water a reflection smears a long way toward the viewer (taller lights
  // further); never past the near bank
  const dist = Math.hypot(dx, dz)
  let len = dist * (0.3 + Math.min(light.y, 40) / 70) * lengthScale
  const dirX = Math.cos(ang)
  if (dirX > 0.001) len = Math.min(len, (river.east - 4 - light.x) / dirX)
  len = Math.max(len, 4)
  const width = 3 + Math.min(light.y, 40) * 0.1
  _q.setFromAxisAngle(_up, ang)
  _s.set(len, 1, width)
  _p.set(light.x, 0.32, light.z)
  return _m.compose(_p, _q, _s)
}

export function createReflections({ lights, viewer, river }) {
  // lights: [{ x, y, z, color }] (static). Only those standing in or at the edge of the river.
  const inRiver = lights.filter((l) => l.x <= river.east + 2 && l.x >= river.west - 60)
  const geo = streakGeometry()
  const mesh = new THREE.InstancedMesh(geo, getStreakMaterial(river), inRiver.length)
  const colors = new Float32Array(inRiver.length * 3)
  const seeds = new Float32Array(inRiver.length)
  const c = new THREE.Color()
  inRiver.forEach((l, i) => {
    // A light on the bank reflects from the water's edge
    const foot = { x: Math.min(Math.max(l.x, river.west + 2), river.east - 2), y: l.y, z: l.z }
    mesh.setMatrixAt(i, streakMatrix(foot, viewer, river))
    c.set(l.color).multiplyScalar(l.intensity ?? 1.1)
    colors.set([c.r, c.g, c.b], i * 3)
    seeds[i] = Math.random() * 100
  })
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3))
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  mesh.name = 'Reflections'
  return mesh
}

/** Reflections that follow moving lights (boats): call update() each frame */
export function createMovingReflections({ viewer, river, count }) {
  const geo = streakGeometry()
  const mesh = new THREE.InstancedMesh(geo, getStreakMaterial(river), count)
  const colors = new Float32Array(count * 3)
  const seeds = new Float32Array(count).map(() => Math.random() * 100)
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3))
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1))
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  mesh.count = 0
  const c = new THREE.Color()
  return {
    mesh,
    /** sources: [{ position: Vector3 (world), y, color, intensity }] */
    update(sources) {
      sources.forEach((s, i) => {
        mesh.setMatrixAt(i, streakMatrix({ x: s.position.x, y: s.y, z: s.position.z }, viewer, river, 0.8))
        c.set(s.color).multiplyScalar(s.intensity ?? 1)
        colors.set([c.r, c.g, c.b], i * 3)
      })
      mesh.count = sources.length
      mesh.instanceMatrix.needsUpdate = true
      geo.attributes.aColor.needsUpdate = true
    },
  }
}

/** 0..1: the streaks fade out as the camera climbs away from the roof */
export function setReflectionFade(v) {
  if (!streakMaterial) return
  streakMaterial.uniforms.uFade.value = v
  streakMaterial.visible = v > 0.001
}

export function updateReflections(t) {
  if (streakMaterial) streakMaterial.uniforms.uTime.value = t
}

// ---------------------------------------------------------------------------------------
// Feluccas: the Nile's sailing boats. Low wooden hull, a tall lateen sail on a long
// diagonal yard. Some carry strings of lights for evening trips.
// ---------------------------------------------------------------------------------------
// A surface lofted through rows of points (each row the same length), with vertex colours
function loft(rows, colors) {
  const n = rows[0].length
  const pos = []
  const col = []
  const idx = []
  rows.forEach((row, r) => {
    row.forEach((p, i) => {
      pos.push(p.x, p.y, p.z)
      const c = colors[i]
      col.push(c.r, c.g, c.b)
    })
    if (r === 0) return
    for (let i = 0; i < n - 1; i++) {
      const a = (r - 1) * n + i
      const b = r * n + i
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// Shared boat materials (lit by the moon and the city's glow like everything on the river)
const boatMats = {}
function boatMat(key, make) {
  return (boatMats[key] ??= make())
}
const lambert = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, ...extra })

function wakeTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 128
  const x = c.getContext('2d')
  // two foam lines spreading from the stern, fading with distance
  for (const side of [-1, 1]) {
    const g = x.createLinearGradient(32, 0, 32 + side * 26, 128)
    g.addColorStop(0, 'rgba(255,255,255,0.55)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.strokeStyle = g
    x.lineWidth = 5
    x.beginPath()
    x.moveTo(32, 0)
    x.quadraticCurveTo(32 + side * 10, 50, 32 + side * 28, 128)
    x.stroke()
  }
  const mid = x.createLinearGradient(0, 0, 0, 90)
  mid.addColorStop(0, 'rgba(255,255,255,0.3)')
  mid.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = mid
  x.fillRect(27, 0, 10, 90)
  return new THREE.CanvasTexture(c)
}

/*
 * A felucca: the shallow wooden sailing boat of the Nile. A long hull with a rising bow and
 * stern, painted white with a band of colour; a short mast raked forward carrying a very
 * long diagonal yard and one big triangular (lateen) sail, bellied by the wind, or rolled
 * up along the yard when the boat is moored. Tourist boats have an awning, cushions,
 * a string of bulbs up the yard and a lantern at the stern.
 */
function felucca(rng, { lit, lightColor, moored }) {
  const g = new THREE.Group()
  const white = new THREE.Color(rng() < 0.5 ? '#e9dfca' : '#dccdae')
  const band = new THREE.Color(['#2f6a8a', '#8a3a2f', '#2f7a55', '#b8862e'][Math.floor(rng() * 4)])
  const wood = new THREE.Color('#6a4a30')

  // Hull: sections from stern (u = 0) to bow (u = 1)
  const L = 10
  const rows = []
  const deckRows = []
  for (let i = 0; i <= 16; i++) {
    const u = i / 16
    const z = (u - 0.47) * L
    const beam = 1.25 * Math.pow(Math.sin(Math.PI * (0.06 + 0.94 * u)), 0.55) * (u > 0.97 ? 0.4 : 1)
    const sheer = 0.72 + 0.75 * Math.pow(Math.abs(2 * u - 1), 2.3) + 0.35 * u * u * u
    const keel = -0.05 + 0.3 * Math.pow(Math.abs(2 * u - 1), 3)
    const P = (x, y) => new THREE.Vector3(x, y, z)
    rows.push([
      P(-beam, sheer), P(-beam * 0.97, sheer - 0.22), P(-beam * 0.97, sheer - 0.22), P(-beam * 0.72, keel + 0.22), P(0, keel),
      P(beam * 0.72, keel + 0.22), P(beam * 0.97, sheer - 0.22), P(beam * 0.97, sheer - 0.22), P(beam, sheer),
    ])
    deckRows.push([P(-beam * 0.93, sheer - 0.28), P(beam * 0.93, sheer - 0.28)])
  }
  const hullMat = boatMat('hull', () => lambert('#ffffff', { vertexColors: true, side: THREE.DoubleSide }))
  g.add(new THREE.Mesh(loft(rows, [band, band, white, white, white, white, white, band, band]), hullMat))
  g.add(new THREE.Mesh(loft(deckRows, [wood, wood]), hullMat))

  const spar = boatMat('spar', () => lambert('#5a4634'))
  // Rudder and tiller
  const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.3, 0.7), spar)
  rudder.position.set(0, 0.45, -L * 0.47 - 0.3)
  const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 5), spar)
  tiller.rotation.x = Math.PI / 2 - 0.2
  tiller.position.set(0, 1.35, -L * 0.47 + 0.5)
  g.add(rudder, tiller)

  // Mast (short, raked forward) and the long lateen yard
  const mastFoot = new THREE.Vector3(0, 0.6, 1.9)
  const mastTop = new THREE.Vector3(0, 7.2, 2.9)
  const stick = (a, b, r) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, a.distanceTo(b), 6), spar)
    m.position.copy(a).add(b).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
    g.add(m)
  }
  stick(mastFoot, mastTop, 0.11)
  const A = new THREE.Vector3(0.1, 2.0, 5.6) // yard's low end, at the bow
  const B = new THREE.Vector3(0.1, 14.5, -3.2) // its peak, high over the stern
  const C = new THREE.Vector3(0.1, 1.9, -3.6) // the sail's loose corner, sheeted aft
  stick(A, B, 0.07)

  if (moored) {
    // Sail rolled up and lashed along the yard
    const furl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, A.distanceTo(B) * 0.92, 7), boatMat('canvas', () => lambert('#d6cab2', { side: THREE.DoubleSide })))
    furl.position.copy(A).add(B).multiplyScalar(0.5)
    furl.position.x += 0.22
    furl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize())
    g.add(furl)
  } else {
    // The sail: a triangle subdivided so the wind can fill it (belly to leeward, +x)
    const n = 8
    const pos = []
    const idx = []
    const at = (i, j) => (i * (2 * n - i + 3)) / 2 + j // index of point (i, j), j <= n - i
    for (let i = 0; i <= n; i++) {
      for (let j = 0; j <= n - i; j++) {
        const a = i / n
        const b = j / n
        const c = 1 - a - b
        const p = new THREE.Vector3().addScaledVector(A, c).addScaledVector(B, a).addScaledVector(C, b)
        p.x += 27 * a * b * c * 1.5 + b * c * 1.2 // fullest in the middle, loose along the foot
        pos.push(p.x, p.y, p.z)
        if (i < n && j < n - i) {
          idx.push(at(i, j), at(i, j + 1), at(i + 1, j))
          if (j < n - i - 1) idx.push(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j))
        }
      }
    }
    const sailGeo = new THREE.BufferGeometry()
    sailGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    sailGeo.setIndex(idx)
    sailGeo.computeVertexNormals()
    g.add(new THREE.Mesh(sailGeo, boatMat('canvas', () => lambert('#d6cab2', { side: THREE.DoubleSide }))))
  }
  // Rigging: stays from the masthead to bow and stern, the sheet from the sail's corner
  const rope = boatMat('rope', () => new THREE.LineBasicMaterial({ color: '#2a2018' }))
  const lines = [mastTop, new THREE.Vector3(0, 1.75, L * 0.5), mastTop, new THREE.Vector3(0, 1.3, -L * 0.45), C, new THREE.Vector3(0, 1.2, -L * 0.4)]
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), rope))

  // Awning over the benches, on four poles; cushions; two or three people
  if (lit) {
    const awning = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.06, 3.4), boatMat('awning' + (band.getHex() % 2), () => lambert(band.getHex() % 2 ? '#b8452e' : '#2e5f8a')))
    awning.position.set(0, 2.55, -1.6)
    g.add(awning)
    for (const [x, z] of [[-0.95, -3.2], [0.95, -3.2], [-0.95, 0], [0.95, 0]]) stick(new THREE.Vector3(x, 0.7, z), new THREE.Vector3(x, 2.55, z), 0.035)
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 3.0), boatMat('cushion', () => lambert('#8a2f3a')))
    cushion.position.set(0, 0.85, -1.6)
    g.add(cushion)
  }
  const person = boatMat('person', () => lambert('#2a2a30'))
  const crew = lit ? 3 : 1
  for (let i = 0; i < crew; i++) {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 3, 6), person)
    body.position.set(i === 0 ? 0.3 : (rng() - 0.5) * 1.2, 1.3, i === 0 ? -L * 0.47 + 0.9 : -0.6 - rng() * 2)
    g.add(body)
  }

  if (lit) {
    const n = 16
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 6, 4), glow(lightColor, 3.5), n)
    for (let i = 0; i < n; i++) {
      const p = A.clone().lerp(B, (i + 0.5) / n)
      bulbs.setMatrixAt(i, _m.makeTranslation(-0.12, p.y - 0.12, p.z))
    }
    g.add(bulbs)
  }
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), glow('#ffcf8a', 3))
  lantern.position.set(0, lit ? 2.3 : 1.6, -3.4)
  g.add(lantern)

  // Wake: foam lines trailing from the stern of a boat under way
  if (!moored) {
    const wake = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 22),
      boatMat('wake', () => new THREE.MeshBasicMaterial({ map: wakeTexture(), transparent: true, opacity: 0.16, depthWrite: false, color: '#cfd8e6', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })),
    )
    wake.rotation.set(-Math.PI / 2, 0, Math.PI) // flat on the water, foam starting at the stern
    wake.position.set(0, 0.36, -L * 0.47 - 10.5)
    wake.renderOrder = 2
    g.add(wake)
  }
  return g
}

export function createFeluccas({ rng, river, count = 9 }) {
  const group = new THREE.Group()
  group.name = 'Feluccas'
  const colors = ['#ffd27a', '#ff8fb8', '#8fd8ff', '#ffd27a', '#b9ff8f']
  const boats = []
  for (let i = 0; i < count; i++) {
    const lit = i % 3 !== 2
    const color = colors[i % colors.length]
    // Moored near the banks or sailing mid-river
    const moored = i >= count - 3
    const f = felucca(rng, { lit, lightColor: color, moored })
    const x = moored ? (i % 2 ? river.east - 14 - rng() * 12 : river.west + 14 + rng() * 12) : river.west + 60 + rng() * (river.east - river.west - 120)
    const z = -1300 + rng() * 2600
    f.position.set(x, 0, z)
    f.rotation.y = (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.25
    group.add(f)
    boats.push({ mesh: f, speed: moored ? 0 : 0.8 + rng() * 1.2, dir: Math.cos(f.rotation.y) > 0 ? 1 : -1, phase: rng() * 10, lit, color, heel: moored ? 0 : 0.07 })
  }
  return {
    object: group,
    boats,
    update(t, dt) {
      for (const b of boats) {
        b.mesh.position.z += b.speed * b.dir * dt
        if (b.mesh.position.z > 2200) b.mesh.position.z = -2200
        if (b.mesh.position.z < -2200) b.mesh.position.z = 2200
        // riding the swell: a slow rise and fall, a roll, and a lean away from the wind
        b.mesh.position.y = Math.sin(t * 0.9 + b.phase) * 0.1
        b.mesh.rotation.z = b.heel + Math.sin(t * 0.7 + b.phase) * 0.03
        b.mesh.rotation.x = Math.sin(t * 0.55 + b.phase * 2) * 0.015
      }
    },
    /** Light sources for the moving reflections */
    lights() {
      return boats.map((b) => ({ position: b.mesh.position, y: b.lit ? 7 : 1.5, color: b.lit ? b.color : '#ffcf8a', intensity: b.lit ? 1.1 : 0.5 }))
    },
  }
}

// ---------------------------------------------------------------------------------------
// Date palms: instanced trunks + crowns (one merged frond geometry)
// ---------------------------------------------------------------------------------------
function crownGeometry() {
  const fronds = []
  const n = 11
  for (let i = 0; i < n; i++) {
    const g = new THREE.PlaneGeometry(0.75, 4.2, 1, 6)
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, 2.1)
    const pos = g.attributes.position
    for (let k = 0; k < pos.count; k++) {
      const z = pos.getZ(k)
      pos.setY(k, pos.getY(k) - Math.pow(z / 4.2, 2) * 1.9 + z * 0.25) // up, then drooping
      pos.setX(k, pos.getX(k) * (1 - z / 5.5)) // tapering leaf
    }
    g.rotateY((i / n) * Math.PI * 2 + (i % 2) * 0.2)
    fronds.push(g)
  }
  const merged = mergeGeometries(fronds)
  merged.computeVertexNormals()
  return merged
}

export function createPalms({ rng, spots }) {
  // spots: [[x, z, height]]
  const trunkGeo = new THREE.CylinderGeometry(0.17, 0.28, 1, 6)
  trunkGeo.translate(0, 0.5, 0)
  const trunks = new THREE.InstancedMesh(trunkGeo, toon('#5a4634'), spots.length)
  const crowns = new THREE.InstancedMesh(crownGeometry(), toon('#2e4a33', { side: THREE.DoubleSide }), spots.length)
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  spots.forEach(([x, z, h], i) => {
    const lean = (rng() - 0.5) * 0.12
    e.set(lean, 0, (rng() - 0.5) * 0.12)
    q.setFromEuler(e)
    trunks.setMatrixAt(i, _m.compose(_p.set(x, 0, z), q, _s.set(1, h, 1)))
    const top = new THREE.Vector3(0, h, 0).applyQuaternion(q).add(_p.set(x, 0, z))
    e.set(0, rng() * Math.PI * 2, 0)
    q.setFromEuler(e)
    const s = 0.85 + rng() * 0.35
    crowns.setMatrixAt(i, _m.compose(top, q, _s.set(s, s, s)))
  })
  const group = new THREE.Group()
  group.name = 'Palms'
  group.add(trunks, crowns)
  return group
}

// ---------------------------------------------------------------------------------------
// Mosques: lit domes and minarets; the Muhammad Ali Mosque on the Citadel far behind
// ---------------------------------------------------------------------------------------
export function createMosque({ domeR = 8, minaretH = 50, minaret, lit = true, color = '#cdbf9f', fog = true }) {
  const g = new THREE.Group()
  const mat = lit ? toon(color, { emissive: '#b08850', emissiveIntensity: 0.9 }) : toon(color)
  if (!fog) mat.fog = false
  const base = new THREE.Mesh(new THREE.BoxGeometry(domeR * 3.2, domeR * 1.6, domeR * 3.2), mat)
  base.position.y = domeR * 0.8
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(domeR * 1.02, domeR * 1.05, domeR * 0.6, 24), mat)
  drum.position.y = domeR * 1.9
  const dome = new THREE.Mesh(new THREE.SphereGeometry(domeR, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), mat)
  dome.position.y = domeR * 2.2
  dome.scale.y = 1.15
  const finial = new THREE.Mesh(new THREE.TorusGeometry(domeR * 0.12, domeR * 0.025, 6, 16, Math.PI * 1.3), glow('#ffd88a', 2.5))
  finial.position.y = domeR * 3.55
  g.add(base, drum, dome, finial)
  // Half-domes on the sides (big mosques)
  if (domeR >= 10) {
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const half = new THREE.Mesh(new THREE.SphereGeometry(domeR * 0.55, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat)
      half.position.set(dx * domeR * 1.15, domeR * 1.6, dz * domeR * 1.15)
      g.add(half)
    }
  }
  for (const side of [-1, 1]) {
    const m = minaret(minaretH)
    m.position.set(side * domeR * 1.9, 0, -domeR * 1.2)
    if (!fog) m.traverse((o) => o.material && (o.material = o.material.clone(), o.material.fog = false))
    g.add(m)
  }
  return g
}

// ---------------------------------------------------------------------------------------
// Rooftop clutter on neighbouring buildings: dishes, blue/black water tanks, stairwell
// boxes and unfinished floors with rebar sticking up (very Cairo).
// ---------------------------------------------------------------------------------------
export function createRoofClutter({ rng, lots, maxDist = 480 }) {
  const near = lots.filter(([x, z, , , h], i) => i > 0 && Math.hypot(x, z) < maxDist && h < 80)
  const dishes = []
  const tanks = []
  const rods = []
  const stairs = []
  for (const [x, z, w, d, h] of near) {
    const spot = () => [x + (rng() - 0.5) * w * 0.75, z + (rng() - 0.5) * d * 0.75]
    const nD = 1 + Math.floor(rng() * 4)
    for (let i = 0; i < nD; i++) dishes.push([...spot(), h, rng() * Math.PI * 2])
    const nT = Math.floor(rng() * 3)
    for (let i = 0; i < nT; i++) tanks.push([...spot(), h, rng()])
    if (rng() < 0.5) stairs.push([x + (rng() - 0.5) * w * 0.5, z + (rng() - 0.5) * d * 0.5, h])
    if (rng() < 0.35) {
      // Unfinished next floor: rebar at the corners and along the edges
      for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
        for (let k = 0; k < 3; k++) rods.push([x + cx * w * 0.45 + (rng() - 0.5) * 0.3, z + cz * d * 0.45 + (rng() - 0.5) * 0.3, h, 1.2 + rng() * 1.4])
      }
    }
  }

  const group = new THREE.Group()
  group.name = 'Roof clutter'
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()

  const dishGeo = new THREE.SphereGeometry(0.5, 10, 4, 0, Math.PI * 2, 0, 0.95)
  dishGeo.rotateX(-Math.PI / 2 - 0.65)
  dishGeo.translate(0, 0.9, 0)
  const dishMesh = new THREE.InstancedMesh(dishGeo, toon('#c9c6bd', { side: THREE.DoubleSide }), dishes.length)
  dishes.forEach(([x, z, h, r], i) => {
    e.set(0, r, 0)
    q.setFromEuler(e)
    dishMesh.setMatrixAt(i, _m.compose(_p.set(x, h, z), q, _s.set(1, 1, 1)))
  })

  const tankGeo = new THREE.CylinderGeometry(0.6, 0.6, 1.3, 10)
  tankGeo.translate(0, 0.65 + 0.8, 0)
  const tankMesh = new THREE.InstancedMesh(tankGeo, toon('#ffffff'), tanks.length)
  const tankColors = [new THREE.Color('#2b3036'), new THREE.Color('#2f5b8a'), new THREE.Color('#2b3036'), new THREE.Color('#3b6f9e')]
  tanks.forEach(([x, z, h, c], i) => {
    tankMesh.setMatrixAt(i, _m.makeTranslation(x, h, z))
    tankMesh.setColorAt(i, tankColors[Math.floor(c * tankColors.length)])
  })

  const rodGeo = new THREE.BoxGeometry(0.035, 1, 0.035)
  rodGeo.translate(0, 0.5, 0)
  const rodMesh = new THREE.InstancedMesh(rodGeo, toon('#6b4a35'), rods.length)
  rods.forEach(([x, z, h, len], i) => {
    e.set((rng() - 0.5) * 0.15, 0, (rng() - 0.5) * 0.15)
    q.setFromEuler(e)
    rodMesh.setMatrixAt(i, _m.compose(_p.set(x, h, z), q, _s.set(1, len, 1)))
  })

  const stairGeo = new THREE.BoxGeometry(2.6, 2.6, 2.6)
  stairGeo.translate(0, 1.3, 0)
  const stairMesh = new THREE.InstancedMesh(stairGeo, toon('#7d6f5e'), stairs.length)
  stairs.forEach(([x, z, h], i) => stairMesh.setMatrixAt(i, _m.makeTranslation(x, h, z)))

  group.add(dishMesh, tankMesh, rodMesh, stairMesh)
  return group
}

// ---------------------------------------------------------------------------------------
// Arabic neon: canvas-drawn signs (self-lit, so they bloom). Rooftop signs on the far bank
// face the viewer across the river; blade signs stick out from the corniche shops.
// ---------------------------------------------------------------------------------------
const ARABIC_FONT = '"Reem Kufi", "Noto Kufi Arabic", "Segoe UI", Tahoma, sans-serif'

function signTexture(text, { color = '#ffd27a', cross = false, w = 512, h = 160 } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const x = c.getContext('2d')
  x.strokeStyle = color
  x.lineWidth = 6
  x.shadowColor = color
  x.shadowBlur = 18
  x.strokeRect(10, 10, w - 20, h - 20)
  x.direction = 'rtl'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.fillStyle = '#ffffff'
  x.shadowBlur = 24
  const size = Math.floor(h * 0.5)
  x.font = `700 ${size}px ${ARABIC_FONT}`
  const tx = cross ? w * 0.42 : w / 2
  x.fillText(text, tx, h * 0.52)
  // Neon tube: coloured glow, then a bright near-white core
  x.fillStyle = color
  x.shadowBlur = 30
  x.fillText(text, tx, h * 0.52)
  x.shadowBlur = 0
  x.globalAlpha = 0.6
  x.fillStyle = '#ffffff'
  x.fillText(text, tx, h * 0.52)
  x.globalAlpha = 1
  if (cross) {
    // The green pharmacy cross every Cairo street has
    const cx = w * 0.84
    const cy = h / 2
    const a = h * 0.16
    x.fillStyle = color
    x.shadowColor = color
    x.shadowBlur = 20
    x.fillRect(cx - a / 2, cy - a * 1.5, a, a * 3)
    x.fillRect(cx - a * 1.5, cy - a / 2, a * 3, a)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function signMesh(text, opts, width) {
  const tex = signTexture(text, opts)
  const aspect = tex.image.width / tex.image.height
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color('#ffffff').multiplyScalar(opts.brightness ?? 1.6), side: THREE.DoubleSide, transparent: true, depthWrite: false })
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, width / aspect), mat)
  m.userData.flicker = opts.flicker ?? 0
  return m
}

export async function createSigns({ rng, river, lots, frontRowX = -11.5 }) {
  // Wait for the Arabic display font so the canvas draws it (falls back to system Arabic)
  try {
    await Promise.race([document.fonts.load(`700 64px "Reem Kufi"`, 'صيدلية القاهرة'), new Promise((r) => setTimeout(r, 2500))])
  } catch {}

  const group = new THREE.Group()
  group.name = 'Signs'
  const lights = [] // for reflections
  const flickering = []

  // Big rooftop neon across the river, facing us (+x)
  const rooftop = [
    { text: 'فندق النيل', color: '#8fd8ff', z: -420, y: 46, w: 48 }, // "Nile Hotel"
    { text: 'القاهرة', color: '#ffc46b', z: -120, y: 38, w: 42 }, // "Cairo"
    { text: 'صيدلية', color: '#5dff8a', z: 160, y: 30, w: 34, cross: true }, // "Pharmacy"
    { text: 'مطعم السمك', color: '#ff7aa8', z: 430, y: 34, w: 42 }, // "Fish restaurant"
    { text: 'حلواني', color: '#7affe9', z: 700, y: 28, w: 30 }, // "Sweet shop"
  ]
  for (const s of rooftop) {
    const m = signMesh(s.text, { color: s.color, cross: s.cross, brightness: 1.5 }, s.w)
    // Stand it on the roof of the waterfront building nearest its spot
    let lot = null
    for (const l of lots) {
      if (l[0] > river.west - 30 || l[0] < river.west - 160) continue
      if (!lot || Math.abs(l[1] - s.z) < Math.abs(lot[1] - s.z)) lot = l
    }
    const [lx, lz, lw, , lh] = lot ?? [river.west - 55, s.z, 20, 20, s.y]
    const signH = s.w / (512 / 160)
    const legH = 3
    const x = lx + lw / 2 - 1
    const y = lh + legH + signH / 2
    m.position.set(x, y, lz)
    m.rotation.y = Math.PI / 2
    // Bolted to the roof on a couple of thin steel legs
    for (const dz of [-0.35, 0.35]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, legH + signH * 0.5, 0.3), toon('#2b2b30'))
      leg.position.set(x - 0.3, lh + (legH + signH * 0.5) / 2, lz + dz * s.w)
      group.add(leg)
    }
    group.add(m)
    lights.push({ x: river.west, y, z: lz, color: s.color, intensity: 0.9 })
  }

  // Blade signs sticking out from the corniche shops, both directions along the street
  const blades = [
    ['صيدلية', '#5dff8a', true],
    ['كشري', '#ffc46b'],
    ['قهوة', '#ffd27a'],
    ['عصير قصب', '#b9ff8f'],
    ['حلاق', '#8fd8ff'],
    ['مكوجي', '#ff9ec4'], // the ironing man (who pressed the interview shirt)
    ['بقالة', '#ffe08a'],
    ['فول وطعمية', '#ffb36b'],
  ]
  let k = 0
  for (const side of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const [text, color, cross] = blades[k++ % blades.length]
      const m = signMesh(text, { color, cross, brightness: 1.8, flicker: rng() < 0.25 ? 1 : 0 }, 2.6)
      const z = side * (24 + i * 26 + rng() * 8)
      m.position.set(frontRowX - 1.4, 4.2 + rng() * 1.2, z)
      // Perpendicular to the facade so it's seen from along the street
      m.rotation.y = 0
      group.add(m)
      if (m.userData.flicker) flickering.push(m)
    }
  }

  return {
    object: group,
    lights,
    update(t) {
      for (const m of flickering) {
        const on = Math.sin(t * 23 + m.position.z) > -0.85 || Math.sin(t * 3.1 + m.position.z) > 0
        m.material.color.setScalar(on ? 1.8 : 0.35)
      }
    },
  }
}
