import * as THREE from 'three'
import { prefs } from '../../prefs.js'
import { lit, glow } from './toon.js'

/*
 * Life on and around the roof: the things that move so the night doesn't feel paused.
 *
 *   flock     someone's pigeons wheeling over the river (click: they scatter, then regroup)
 *   cat       Mishmish, the building's cat, on the parapet (click: she looks at you)
 *   teacup    Youssef's mint tea beside him, steaming (click: a puff of steam)
 *   moths     specks circling the bulbs
 *   planes    navigation lights crossing the sky: an approach, a high overflight, a climb-out
 *   mist      a low drift of haze on the Nile, for depth
 *
 * Everything is a handful of draw calls; birds and moths are instanced / GPU-animated.
 */

const rand = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// ---------------------------------------------------------------------------------------
// Pigeons: three instanced meshes (body, left wing, right wing), posed every frame
// ---------------------------------------------------------------------------------------
export function createFlock({ count = 22, center = new THREE.Vector3(-45, 36, -8), radius = 30 } = {}) {
  const rng = rand(5)
  const bodyGeo = new THREE.SphereGeometry(0.1, 8, 6)
  bodyGeo.scale(1, 0.9, 1.9) // along +z (forward)
  const headGeo = new THREE.SphereGeometry(0.055, 6, 5)
  headGeo.translate(0, 0.05, 0.2)
  const tailGeo = new THREE.BoxGeometry(0.1, 0.015, 0.12)
  tailGeo.translate(0, 0, -0.22)
  const body = mergeSimple([bodyGeo, headGeo, tailGeo])
  // A wing: a tapered plane hinged at the body (x = 0), reaching out along +x
  const wing = new THREE.BufferGeometry()
  wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.09, 0, 0, -0.08, 0.34, 0, -0.03, 0.34, 0, -0.03, 0.3, 0, 0.04, 0, 0, 0.09], 3))
  wing.computeVertexNormals()
  const wingR = wing.clone()
  wingR.scale(-1, 1, 1)

  const mat = lit('#b9b8bf', { roughness: 0.85, emissive: '#2a2018', unique: true, side: THREE.DoubleSide })
  const bodies = new THREE.InstancedMesh(body, mat, count)
  const left = new THREE.InstancedMesh(wing, mat, count)
  const right = new THREE.InstancedMesh(wingR, mat, count)
  for (const m of [bodies, left, right]) {
    m.frustumCulled = false
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }
  const group = new THREE.Group()
  group.name = 'Pigeons'
  group.add(bodies, left, right)

  const birds = Array.from({ length: count }, (_, i) => ({
    lag: i * 0.045 + rng() * 0.04, // trailing along the flock's path
    r: (rng() - 0.5) * 9,
    h: (rng() - 0.5) * 4,
    flap: 11 + rng() * 4,
    phase: rng() * Math.PI * 2,
  }))

  let scatter = 0 // 1 right after a click, easing back to 0
  let time = 0
  const p = new THREE.Vector3()
  const ahead = new THREE.Vector3()
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const qWing = new THREE.Quaternion()
  const qa = new THREE.Quaternion()
  const e = new THREE.Euler()
  const one = new THREE.Vector3(1, 1, 1)
  const look = new THREE.Matrix4()
  const up = new THREE.Vector3(0, 1, 0)

  // Where the flock's path is at time s (a wobbly loop over the river), plus a bird's offset
  function pathAt(s, b, out) {
    const spread = 1 + scatter * 1.6
    const a = s * 0.16
    const rr = radius + b.r * spread + Math.sin(s * 0.3) * 6
    return out.set(
      center.x + Math.cos(a) * rr,
      center.y + b.h * spread + Math.sin(a * 2 + 1) * 5 + scatter * 6,
      center.z + Math.sin(a) * rr * 0.75,
    )
  }

  return {
    object: group,
    meshes: [bodies, left, right],
    anchor: center,
    /** Startle them: they spread out and climb, then gather again */
    scatter() {
      scatter = 1
    },
    update(t, dt) {
      const speed = 1 + scatter * 1.8
      time += dt * speed * (prefs.reduceMotion ? 0.5 : 1)
      scatter = Math.max(0, scatter - dt * 0.25)
      birds.forEach((b, i) => {
        const s = time - b.lag * 10
        pathAt(s, b, p)
        pathAt(s + 0.05, b, ahead)
        look.lookAt(ahead, p, up) // +z (the bird's nose) points along the path
        q.setFromRotationMatrix(look)
        // Bank into the turn
        e.set(0, 0, -0.5 - scatter * 0.3)
        q.multiply(qWing.setFromEuler(e))
        m.compose(p, q, one)
        bodies.setMatrixAt(i, m)
        // Flap, with stretches of gliding
        const gliding = Math.sin(time * 0.7 + b.phase) > 0.55 && scatter < 0.2
        const beat = gliding ? 0.12 : 0.75 + scatter * 0.2
        const angle = Math.sin(t * b.flap * (1 + scatter * 0.6) + b.phase) * beat
        e.set(0, 0, angle)
        m.compose(p, qa.copy(q).multiply(qWing.setFromEuler(e)), one)
        left.setMatrixAt(i, m)
        e.set(0, 0, -angle)
        m.compose(p, qa.copy(q).multiply(qWing.setFromEuler(e)), one)
        right.setMatrixAt(i, m)
      })
      bodies.instanceMatrix.needsUpdate = left.instanceMatrix.needsUpdate = right.instanceMatrix.needsUpdate = true
    },
  }
}

// Merge a few non-indexed-or-indexed geometries with the same attributes (position + normal)
function mergeSimple(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g))
  const pos = []
  const nor = []
  for (const g of parts) {
    pos.push(...g.attributes.position.array)
    nor.push(...g.attributes.normal.array)
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  return out
}

// ---------------------------------------------------------------------------------------
// Mishmish: a ginger cat sitting on the parapet, tail hanging down the inside of the wall
// ---------------------------------------------------------------------------------------
export function createCat({ position, facing = -Math.PI / 2 }) {
  const root = new THREE.Group()
  root.name = 'Mishmish'
  root.position.copy(position)
  root.rotation.y = facing // the model is built facing +z
  const fur = lit('#b0682e', { roughness: 0.9, unique: true })
  const cream = lit('#e2c8a2', { roughness: 0.9, unique: true })
  const dark = lit('#2a1d16', { roughness: 0.6, unique: true })
  const meshes = []
  const add = (geo, mat, x, y, z, parent = root) => {
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    parent.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  const ball = (r, sx, sy, sz) => new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz)

  // Sitting: round haunches, an upright chest, front legs straight down
  add(ball(0.11, 1.1, 0.85, 1.25), fur, 0, 0.085, -0.03)
  add(ball(0.09, 0.95, 1.35, 0.95), fur, 0, 0.17, 0.04)
  add(ball(0.05, 1, 1.3, 0.6), cream, 0, 0.16, 0.11) // bib
  for (const x of [-0.035, 0.035]) add(new THREE.CylinderGeometry(0.018, 0.02, 0.15, 6), fur, x, 0.075, 0.1)
  for (const x of [-0.035, 0.035]) add(ball(0.024, 1, 0.6, 1.3), cream, x, 0.01, 0.12)

  // Head on a pivot so she can turn to look
  const neck = new THREE.Group()
  neck.position.set(0, 0.27, 0.07)
  root.add(neck)
  add(ball(0.072, 1.1, 0.95, 1), fur, 0, 0.03, 0, neck)
  add(ball(0.035, 1.2, 0.8, 1), cream, 0, 0.005, 0.06, neck) // muzzle
  add(new THREE.SphereGeometry(0.008, 6, 4), dark, 0, 0.018, 0.093, neck) // nose
  for (const x of [-0.042, 0.042]) {
    const ear = add(new THREE.ConeGeometry(0.026, 0.055, 4), fur, x, 0.1, -0.005, neck)
    ear.rotation.z = -x * 4
  }
  // Eyes catch the light (cats' eyes shine at night)
  const eyeMat = glow('#d8ff8a', 1.6)
  const eyes = [-0.03, 0.03].map((x) => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 6), eyeMat)
    eye.position.set(x, 0.045, 0.058)
    neck.add(eye)
    return eye
  })

  // Tail: a chain of segments, each a little bend on the last, hanging off the back
  const tail = []
  let parent = root
  const segLen = 0.045
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Group()
    seg.position.set(0, i === 0 ? 0.04 : -segLen, i === 0 ? -0.15 : 0)
    parent.add(seg)
    add(new THREE.CylinderGeometry(0.016 - i * 0.0012, 0.018 - i * 0.0012, segLen + 0.01, 6).translate(0, -segLen / 2, 0), i === 7 ? dark : fur, 0, 0, 0, seg)
    tail.push(seg)
    parent = seg
  }
  tail[0].rotation.x = 1.35 // out behind her; the rest bend down to hang along the wall

  let lookT = 0 // > 0 while she's looking at the visitor
  let lookYaw = 0
  let flick = 0
  let blink = 0
  const toCam = new THREE.Vector3()
  return {
    object: root,
    meshes,
    anchor: new THREE.Vector3(0, 0.3, 0),
    group: root,
    /** Turn to look at whoever's there (camera position, world) */
    notice(camPos) {
      root.worldToLocal(toCam.copy(camPos))
      lookYaw = THREE.MathUtils.clamp(Math.atan2(toCam.x, toCam.z), -1.4, 1.4)
      lookT = 4
      flick = 1
    },
    update(t, dt) {
      const calm = prefs.reduceMotion ? 0.3 : 1
      lookT = Math.max(0, lookT - dt)
      flick = Math.max(0, flick - dt * 0.8)
      // Idle: watches the river, now and then the pigeons, ears turning
      const idleYaw = Math.sin(t * 0.13) * 0.35 + (Math.sin(t * 0.05) > 0.8 ? 0.5 : 0)
      const wantYaw = lookT > 0 ? lookYaw : idleYaw * calm
      const wantPitch = lookT > 0 ? -0.1 : Math.sin(t * 0.21) * 0.08
      const k = 1 - Math.exp(-4 * dt)
      neck.rotation.y += (wantYaw - neck.rotation.y) * k
      neck.rotation.x += (wantPitch - neck.rotation.x) * k
      // Tail: a slow sway, quicker and bigger for a moment after she's noticed you
      const amp = (0.12 + flick * 0.35) * calm
      const freq = 1.1 + flick * 3
      tail.forEach((seg, i) => {
        if (i > 0) seg.rotation.x = -0.18 + Math.sin(t * freq - i * 0.5) * amp * 0.3
        seg.rotation.z = Math.sin(t * freq * 0.8 - i * 0.6) * amp
      })
      // Slow blinks (the friendly kind)
      blink = (t % 5.3) < 0.18 || (lookT > 0 && (lookT % 2) < 0.25) ? 1 : 0
      for (const eye of eyes) eye.scale.y = blink ? 0.15 : 1
    },
  }
}

// ---------------------------------------------------------------------------------------
// Youssef's tea: a cup and saucer on the parapet, with steam curling off it
// ---------------------------------------------------------------------------------------
function steamTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,0.9)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.3)')
  g.addColorStop(1, 'rgba(255,255,255,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

export function createTeacup({ position }) {
  const g = new THREE.Group()
  g.name = 'Teacup'
  g.position.copy(position)
  const china = lit('#f1ece2', { roughness: 0.25, unique: true })
  const gold = lit('#c9a14a', { roughness: 0.3, metalness: 0.9, unique: true })
  const meshes = []
  const add = (mesh) => {
    mesh.castShadow = true
    g.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  const cupProfile = [[0.001, 0], [0.026, 0], [0.03, 0.006], [0.036, 0.03], [0.042, 0.058], [0.044, 0.064], [0.041, 0.064], [0.034, 0.03], [0.026, 0.01], [0.001, 0.01]].map(([r, y]) => new THREE.Vector2(r, y))
  const cup = add(new THREE.Mesh(new THREE.LatheGeometry(cupProfile, 24), china))
  cup.position.y = 0.008
  const rim = add(new THREE.Mesh(new THREE.TorusGeometry(0.0435, 0.0018, 4, 32), gold))
  rim.rotation.x = Math.PI / 2
  rim.position.y = 0.071
  const handle = add(new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0045, 6, 12, Math.PI * 1.2), china))
  handle.position.set(0.045, 0.04, 0)
  handle.rotation.z = -Math.PI * 0.6
  const tea = add(new THREE.Mesh(new THREE.CircleGeometry(0.039, 24), lit('#7a3a10', { roughness: 0.1, emissive: '#2a1004', unique: true })))
  tea.rotation.x = -Math.PI / 2
  tea.position.y = 0.062
  const mint = add(new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4).scale(1.4, 0.3, 1), lit('#3f7a3a', { roughness: 0.6, unique: true })))
  mint.position.set(-0.01, 0.064, 0.008)
  const saucerProfile = [[0.001, 0], [0.04, 0], [0.07, 0.008], [0.075, 0.012], [0.07, 0.012], [0.04, 0.005], [0.001, 0.005]].map(([r, y]) => new THREE.Vector2(r, y))
  add(new THREE.Mesh(new THREE.LatheGeometry(saucerProfile, 28), china))
  const spoon = add(new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.003, 0.08), gold))
  spoon.position.set(0.035, 0.013, 0.035)
  spoon.rotation.y = 0.7

  // Steam: soft sprites rising, swelling and fading on a loop
  const tex = steamTexture()
  const puffs = Array.from({ length: 7 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#fff6ec', transparent: true, opacity: 0, depthWrite: false }))
    s.renderOrder = 4
    g.add(s)
    return { s, offset: i / 7 }
  })
  let puff = 0

  return {
    object: g,
    meshes,
    group: g,
    anchor: new THREE.Vector3(0, 0.08, 0),
    /** A breath of steam, as if he'd just lifted it */
    puff() {
      puff = 1
    },
    update(t, dt) {
      puff = Math.max(0, puff - dt * 0.4)
      const rate = prefs.reduceMotion ? 0.12 : 0.28
      for (const { s, offset } of puffs) {
        const k = (t * rate + offset) % 1
        const rise = 0.07 + k * (0.32 + puff * 0.2)
        s.position.set(Math.sin(t * 1.3 + offset * 9) * 0.02 * k + k * 0.03, rise, Math.cos(t * 0.9 + offset * 7) * 0.015 * k)
        s.scale.setScalar(0.03 + k * (0.13 + puff * 0.08))
        s.material.opacity = Math.sin(Math.PI * k) * (0.13 + puff * 0.25)
      }
    },
  }
}

// ---------------------------------------------------------------------------------------
// Moths round the lights: GPU-animated points
// ---------------------------------------------------------------------------------------
export function createMoths({ spots, perSpot = 4 }) {
  const n = spots.length * perSpot
  const g = new THREE.BufferGeometry()
  const centers = new Float32Array(n * 3)
  const seeds = new Float32Array(n)
  const rng = rand(9)
  spots.forEach((p, i) => {
    for (let k = 0; k < perSpot; k++) {
      centers.set([p.x, p.y, p.z], (i * perSpot + k) * 3)
      seeds[i * perSpot + k] = rng() * 100
    }
  })
  g.setAttribute('position', new THREE.BufferAttribute(centers, 3))
  g.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 300 } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime;
      uniform float uScale;
      varying float vFade;
      void main() {
        float t = uTime * (1.4 + fract(aSeed) * 0.8) + aSeed;
        // loops round the bulb with sudden darts
        vec3 p = position + vec3(sin(t * 2.1) * 0.22 + sin(t * 7.3) * 0.05, sin(t * 1.7) * 0.14 - 0.04 + sin(t * 9.1) * 0.03, cos(t * 2.3) * 0.22 + cos(t * 6.7) * 0.05);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.03 * uScale / -mv.z, 1.0, 6.0);
        vFade = 0.6 + 0.4 * sin(t * 13.0);
      }`,
    fragmentShader: /* glsl */ `
      varying float vFade;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d);
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * a * vFade, 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const points = new THREE.Points(g, material)
  points.frustumCulled = false
  points.name = 'Moths'
  return {
    object: points,
    setPixelRatio(dpr) {
      material.uniforms.uScale.value = 300 * dpr
    },
    update(t) {
      material.uniforms.uTime.value = t
    },
  }
}

// ---------------------------------------------------------------------------------------
// Planes. Cairo's sky is busy: one airliner on approach, low and slow with its landing
// lights on; one passing high over; one climbing out. Each is a real (low-poly) aircraft,
// 38 m long, so against the glow you see a fuselage, wings and a row of cabin windows,
// not only blinking dots. Navigation lights: red on the left wingtip, green on the right,
// a white strobe, a red beacon under the belly.
// ---------------------------------------------------------------------------------------
const FLIGHTS = [
  { from: [-2600, 520, -2400], to: [700, 260, 2600], period: 80, offset: 0, landing: 1 },
  { from: [3800, 1700, -900], to: [-4200, 1550, 1300], period: 120, offset: 45, landing: 0.15 },
  { from: [-2400, 300, 2600], to: [2600, 950, -2000], period: 95, offset: 22, landing: 0.5 },
]

function cabinTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 8
  const x = c.getContext('2d')
  x.fillStyle = '#000'
  x.fillRect(0, 0, 256, 8)
  x.fillStyle = '#ffe6b0'
  for (let i = 4; i < 252; i += 6) if ((i * 7) % 11 !== 0) x.fillRect(i, 2, 3, 4) // a few blinds down
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

let airlinerParts = null
function airliner() {
  // Built nose toward +z. Geometry and materials are shared by every plane.
  if (!airlinerParts) {
    const body = new THREE.MeshLambertMaterial({ color: '#c9ccd2', emissive: '#16110e', side: THREE.DoubleSide }) // mirrored wings flip their faces
    const dark = new THREE.MeshLambertMaterial({ color: '#3a3d44' })
    const windows = new THREE.MeshBasicMaterial({ map: cabinTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    const tailLit = new THREE.MeshBasicMaterial({ color: new THREE.Color('#dfe6f2').multiplyScalar(0.9) }) // logo lights on the fin
    const fuselage = new THREE.CapsuleGeometry(1.95, 30, 6, 14)
    fuselage.rotateX(Math.PI / 2)
    // A swept wing as a flat outline, extruded thin (root at x = 0, tip out along +x)
    const wingShape = new THREE.Shape([new THREE.Vector2(0, 3.2), new THREE.Vector2(0, -3.4), new THREE.Vector2(17, -7.2), new THREE.Vector2(17, -5.4)])
    const wing = new THREE.ExtrudeGeometry(wingShape, { depth: 0.35, bevelEnabled: false })
    wing.rotateX(Math.PI / 2) // shape's y → z (fore-aft), thickness → y
    const stabShape = new THREE.Shape([new THREE.Vector2(0, 1.6), new THREE.Vector2(0, -1.4), new THREE.Vector2(6.2, -3.2), new THREE.Vector2(6.2, -2.2)])
    const stab = new THREE.ExtrudeGeometry(stabShape, { depth: 0.22, bevelEnabled: false })
    stab.rotateX(Math.PI / 2)
    const finShape = new THREE.Shape([new THREE.Vector2(2.6, 0), new THREE.Vector2(-2.2, 0), new THREE.Vector2(-4.6, 6.4), new THREE.Vector2(-2.8, 6.4)])
    const fin = new THREE.ExtrudeGeometry(finShape, { depth: 0.25, bevelEnabled: false })
    fin.rotateY(-Math.PI / 2) // shape's x → z, y stays up
    const engine = new THREE.CylinderGeometry(1.05, 0.9, 4.2, 12)
    engine.rotateX(Math.PI / 2)
    const strip = new THREE.PlaneGeometry(26, 0.5)
    airlinerParts = { body, dark, windows, tailLit, fuselage, wing, stab, fin, engine, strip }
  }
  const P = airlinerParts
  const g = new THREE.Group()
  g.add(new THREE.Mesh(P.fuselage, P.body))
  for (const side of [1, -1]) {
    const wing = new THREE.Mesh(P.wing, P.body)
    wing.scale.x = side
    wing.position.set(side * 1.5, -0.6, 1)
    wing.rotation.z = side * 0.09 // dihedral
    const stab = new THREE.Mesh(P.stab, P.body)
    stab.scale.x = side
    stab.position.set(side * 1.2, 0.5, -15)
    const engine = new THREE.Mesh(P.engine, P.dark)
    engine.position.set(side * 6.2, -1.9, 2.6)
    const strip = new THREE.Mesh(P.strip, P.windows)
    strip.position.set(side * 1.97, 0.45, 1)
    strip.rotation.y = side * Math.PI / 2
    g.add(wing, stab, engine, strip)
  }
  const fin = new THREE.Mesh(P.fin, P.tailLit)
  fin.position.set(0.12, 1.6, -15.5)
  g.add(fin)
  return g
}

export function createPlanes({ flights = FLIGHTS } = {}) {
  const group = new THREE.Group()
  group.name = 'Planes'
  const n = flights.length * 5
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3))
  const points = new THREE.Points(g, new THREE.PointsMaterial({ size: 3.4, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  points.frustumCulled = false
  group.add(points)
  const paths = flights.map((f) => {
    const from = new THREE.Vector3(...f.from)
    const to = new THREE.Vector3(...f.to)
    const dir = to.clone().sub(from).normalize()
    const model = airliner()
    model.lookAt(dir) // nose (+z) along the flight path, from the origin
    group.add(model)
    return { ...f, from, dir, length: from.distanceTo(to), side: new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize(), model }
  })
  const p = new THREE.Vector3()
  const q = new THREE.Vector3()
  const RED = [3, 0.25, 0.2]
  const GREEN = [0.25, 3, 0.6]
  const WHITE = [3, 3, 3]
  const OFF = [0, 0, 0]
  return {
    object: group,
    update(t) {
      const pos = g.attributes.position
      const col = g.attributes.color
      paths.forEach((f, i) => {
        const k = ((t + f.offset) % f.period) / f.period
        const show = k > 0.02 && k < 0.98
        p.copy(f.from).addScaledVector(f.dir, f.length * k)
        f.model.position.copy(p)
        f.model.visible = show
        const o = i * 5
        // wingtips 18.5 m either side (red to port, green to starboard), strobe on the tail,
        // landing light at the nose, beacon under the belly
        pos.setXYZ(o, ...q.copy(p).addScaledVector(f.side, -18.5).addScaledVector(f.dir, -5).toArray())
        pos.setXYZ(o + 1, ...q.copy(p).addScaledVector(f.side, 18.5).addScaledVector(f.dir, -5).toArray())
        pos.setXYZ(o + 2, ...q.copy(p).addScaledVector(f.dir, -19).toArray())
        pos.setXYZ(o + 3, ...q.copy(p).addScaledVector(f.dir, 17).toArray())
        pos.setXYZ(o + 4, ...q.copy(p).setY(p.y - 2.2).toArray())
        const strobe = (t + i * 0.47) % 1.3 < 0.07
        const beacon = (t + i * 0.2) % 1.1 < 0.12
        const lights = [RED, GREEN, strobe ? WHITE : OFF, [2.6 * f.landing, 2.4 * f.landing, 2 * f.landing], beacon ? RED : OFF]
        lights.forEach((c, j) => col.setXYZ(o + j, ...(show ? c : OFF)))
      })
      pos.needsUpdate = col.needsUpdate = true
    },
  }
}

// ---------------------------------------------------------------------------------------
// Mist on the Nile: a slow drift of haze just above the water (it's what gives the far
// bank its distance)
// ---------------------------------------------------------------------------------------
export function createMist({ river }) {
  const width = river.east - river.west
  const geo = new THREE.PlaneGeometry(width, 7000, 1, 1)
  geo.rotateX(-Math.PI / 2)
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uBanks: { value: new THREE.Vector2(river.east, river.west) } }]),
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uBanks;
      varying vec3 vWorld;
      #include <fog_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = vWorld.xz * 0.006 + vec2(uTime * 0.012, uTime * 0.03);
        float n = noise(p) * 0.6 + noise(p * 2.3 + 7.0) * 0.3 + noise(p * 5.1 - 3.0) * 0.1;
        float banks = smoothstep(0.0, 60.0, uBanks.x - vWorld.x) * smoothstep(0.0, 60.0, vWorld.x - uBanks.y);
        float near = smoothstep(80.0, 400.0, length(vWorld.xz - cameraPosition.xz)); // thin up close
        float a = smoothstep(0.35, 0.85, n) * 0.22 * banks * near;
        a *= 1.0 - smoothstep(30.0, 68.0, cameraPosition.y); // a haze seen across the water, not from above
        gl_FragColor = vec4(vec3(0.62, 0.52, 0.6), clamp(a, 0.0, 1.0));
        #include <fog_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.position.set((river.east + river.west) / 2, 3, 0)
  mesh.renderOrder = 3
  mesh.name = 'Nile mist'
  return {
    object: mesh,
    update(t) {
      material.uniforms.uTime.value = t
    },
  }
}
