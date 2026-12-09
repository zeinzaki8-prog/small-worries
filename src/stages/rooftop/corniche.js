import * as THREE from 'three'
import { glow } from './toon.js'

/*
 * The corniche below the roof, and the bright towers across the water.
 *
 *   road        two carriageways of worn asphalt with lane markings, each lamp throwing a
 *               warm pool on it; pavements either side; the riverside promenade with its
 *               railing; proper lamp posts
 *   traffic     cars, white taxis and microbuses with head- and tail-lights (the far
 *               traffic stays as points of light; these are the ones you can make out)
 *   towers      glass high-rises on the far bank with gold LED edges and lit crowns, like
 *               the Nile-side towers at night, and a red LED billboard
 */

const ROAD = { x0: -58, x1: -44 } // asphalt
const PROM = { x0: -70, x1: -58 } // riverside promenade (the palms stand on it)
const WALK = { x0: -44, x1: -35 } // pavement along the kerb, under the lamps
const FRONT = { x0: -35, x1: -6 } // the wide paved frontage from there to the buildings
/** Buildings stand back of this line (the kerb-side pavement stays clear) */
export const PAVEMENT_EDGE = WALK.x1
/** Where the paving ends and the city's bare ground begins (under the front row) */
export const GROUND_EDGE = FRONT.x1
const LAMP_GAP = 28 // metres between lamps (they already exist as glowing bulbs in city.js)
// As long as the city's ground (9 km), since the ground no longer runs underneath it.
// Half of it is 4 m past a whole number of lamp gaps, like the old 3200, so the painted
// light pools still land under the lamps.
const LENGTH = 8968

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  return tex
}

let seed = 21
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// One lamp-gap of ground, seen from above: u across (river side → building side), v along.
// The light pools are painted in, so the road is lit without any real lights down there.
function groundTexture({ base, pools, markings, size = [256, 512] }) {
  return canvasTexture(size[0], size[1], (x, w, h) => {
    x.fillStyle = base
    x.fillRect(0, 0, w, h)
    // wear: patches, tyre-dark lanes, oil
    for (let i = 0; i < 90; i++) {
      x.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '70,62,54'},${0.04 + rnd() * 0.07})`
      x.beginPath()
      x.ellipse(rnd() * w, rnd() * h, 4 + rnd() * 26, 8 + rnd() * 50, 0, 0, Math.PI * 2)
      x.fill()
    }
    markings?.(x, w, h)
    for (const [u, v, r, a] of pools) {
      for (const dv of [-1, 0, 1]) {
        const g = x.createRadialGradient(u * w, (v + dv) * h, 0, u * w, (v + dv) * h, r * w)
        g.addColorStop(0, `rgba(255,176,96,${a})`)
        g.addColorStop(0.5, `rgba(255,150,70,${a * 0.35})`)
        g.addColorStop(1, 'rgba(255,150,70,0)')
        x.globalCompositeOperation = 'lighter'
        x.fillStyle = g
        x.fillRect(0, 0, w, h)
        x.globalCompositeOperation = 'source-over'
      }
    }
  })
}

function strip({ x0, x1, y, tex }) {
  const w = x1 - x0
  const geo = new THREE.PlaneGeometry(w, LENGTH)
  geo.rotateX(-Math.PI / 2)
  tex.repeat.set(1, LENGTH / LAMP_GAP)
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }))
  m.position.set((x0 + x1) / 2, y, 8) // shifted so each tile starts under a lamp
  return m
}

// --- Traffic you can make out ------------------------------------------------------------
function createCars() {
  const kinds = [
    { size: [1.8, 1.35, 4.2], colors: ['#d9d9d6', '#1c1c20', '#8a8f96', '#7a1f1f', '#22344f'], n: 18 },
    { size: [1.8, 1.4, 4.3], colors: ['#f1f1ec'], n: 8, taxi: true }, // Cairo's white taxis
    { size: [1.95, 2.1, 5.2], colors: ['#eeeeea', '#dfe4ea'], n: 8 }, // microbuses
  ]
  const group = new THREE.Group()
  group.name = 'Corniche traffic'
  const cars = []
  const body = new THREE.BoxGeometry(1, 1, 1)
  body.translate(0, 0.5, 0)
  const lightGeo = new THREE.BoxGeometry(0.34, 0.16, 0.08)
  const total = kinds.reduce((s, k) => s + k.n, 0)
  const bodies = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#0c0806' }), total)
  const cabins = new THREE.InstancedMesh(body, new THREE.MeshBasicMaterial({ color: '#0d1014' }), total)
  const heads = new THREE.InstancedMesh(lightGeo, glow('#fff1d6', 4), total * 2)
  const tails = new THREE.InstancedMesh(lightGeo, glow('#ff2a1c', 3), total * 2)
  // the patch of road each car lights ahead of itself: a soft oval (the plane is long and
  // narrow) that fades out inside the square, so no edge of the plane ever shows
  const beamTex = canvasTexture(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 30)
    g.addColorStop(0, 'rgba(255,240,210,0.8)')
    g.addColorStop(0.45, 'rgba(255,240,210,0.3)')
    g.addColorStop(1, 'rgba(255,240,210,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 64, 64)
  })
  beamTex.wrapS = beamTex.wrapT = THREE.ClampToEdgeWrapping
  const beamGeo = new THREE.PlaneGeometry(3.4, 9)
  beamGeo.rotateX(-Math.PI / 2)
  const beams = new THREE.InstancedMesh(beamGeo, new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), total)
  for (const mesh of [bodies, cabins, heads, tails, beams]) {
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    group.add(mesh)
  }
  const c = new THREE.Color()
  let i = 0
  for (const k of kinds) {
    for (let j = 0; j < k.n; j++, i++) {
      const dir = i % 2 ? 1 : -1 // drive on the right: +z lane nearer the buildings
      const lane = dir > 0 ? -47.5 + (rnd() < 0.5 ? 0 : 2.2) : -54.5 + (rnd() < 0.5 ? 0 : 2.2)
      cars.push({ size: k.size, dir, x: lane, z: (rnd() - 0.5) * 900, speed: 9 + rnd() * 7 })
      bodies.setColorAt(i, c.set(k.colors[Math.floor(rnd() * k.colors.length)]))
    }
  }
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const flip = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  return {
    object: group,
    update(dt) {
      cars.forEach((car, n) => {
        car.z += car.speed * car.dir * dt
        if (car.z > 450) car.z -= 900
        if (car.z < -450) car.z += 900
        const [w, h, l] = car.size
        q.copy(car.dir > 0 ? q.identity() : flip)
        bodies.setMatrixAt(n, m.compose(p.set(car.x, 0.25, car.z), q, s.set(w, h * 0.62, l)))
        cabins.setMatrixAt(n, m.compose(p.set(car.x, 0.25 + h * 0.6, car.z - car.dir * l * 0.04), q, s.set(w * 0.9, h * 0.4, l * 0.62)))
        for (const side of [-1, 1]) {
          const k = n * 2 + (side > 0 ? 1 : 0)
          heads.setMatrixAt(k, m.compose(p.set(car.x + side * w * 0.33, 0.25 + h * 0.42, car.z + car.dir * l * 0.5), q, one))
          tails.setMatrixAt(k, m.compose(p.set(car.x + side * w * 0.33, 0.25 + h * 0.46, car.z - car.dir * l * 0.5), q, one))
        }
        beams.setMatrixAt(n, m.compose(p.set(car.x, 0.2, car.z + car.dir * (l * 0.5 + 4.5)), q, one))
      })
      for (const mesh of [bodies, cabins, heads, tails, beams]) mesh.instanceMatrix.needsUpdate = true
    },
  }
}

// --- Towers across the water ---------------------------------------------------------------
function glassTexture(tint, litRatio) {
  return canvasTexture(64, 256, (x, w, h) => {
    x.fillStyle = '#05080f'
    x.fillRect(0, 0, w, h)
    for (let r = 0; r < 64; r++) {
      for (let c = 0; c < 8; c++) {
        const v = rnd()
        if (v > litRatio) continue
        x.fillStyle = v < litRatio * 0.25 ? '#ffe2b0' : tint
        x.globalAlpha = 0.35 + rnd() * 0.65
        x.fillRect(c * 8 + 1, r * 4 + 1, 6, 2.2)
      }
    }
    x.globalAlpha = 1
  })
}

function tower({ w, d, h, tint, edge, crown }) {
  const g = new THREE.Group()
  const tex = glassTexture(tint, 0.55)
  tex.repeat.set(Math.max(1, Math.round(w / 12)), Math.max(1, Math.round(h / 60)))
  const glass = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.5, 1.5, 1.5) }))
  glass.position.y = h / 2
  g.add(glass)
  // LED strips up every corner and round the roofline
  const led = glow(edge, 2.8)
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.9, h, 0.9), led)
    s.position.set((sx * w) / 2, h / 2, (sz * d) / 2)
    g.add(s)
  }
  const mid = new THREE.Mesh(new THREE.BoxGeometry(1.2, h * 0.94, 0.6), led) // one up the river face
  mid.position.set(w / 2 + 0.2, h * 0.47, 0)
  g.add(mid)
  const roofline = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.9, d + 1), led)
  roofline.position.y = h
  g.add(roofline)
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.6, 3.5, d * 0.6), glow(crown, 3))
  sign.position.set(w / 2 + 0.4, h + 3, 0)
  g.add(sign)
  return g
}

export function createCorniche({ river }) {
  const group = new THREE.Group()
  group.name = 'Corniche'
  const lights = [] // for reflections on the water

  // Ground: promenade paving, asphalt, pavement. Lamps stand at x = -66 (z offset half a gap)
  // and x = -40, so the pools are painted there.
  const asphalt = groundTexture({
    base: '#1b1a1c',
    pools: [[1.05, 0, 0.75, 0.42], [-0.35, 0.5, 0.6, 0.2]],
    markings: (x, w, h) => {
      x.fillStyle = 'rgba(215,205,180,0.5)'
      x.fillRect(w * 0.02, 0, 3, h) // edge lines
      x.fillRect(w * 0.98 - 3, 0, 3, h)
      x.fillStyle = 'rgba(210,180,70,0.45)'
      x.fillRect(w * 0.5 - 4, 0, 3, h) // double centre line
      x.fillRect(w * 0.5 + 2, 0, 3, h)
      x.fillStyle = 'rgba(215,205,180,0.45)'
      for (const u of [0.26, 0.74]) for (let v = 0; v < h; v += h / 4) x.fillRect(w * u - 1.5, v, 3, h / 9) // lane dashes
    },
  })
  const paving = groundTexture({
    base: '#3a342e',
    pools: [[0.33, 0.5, 0.8, 0.5]],
    markings: (x, w, h) => {
      x.strokeStyle = 'rgba(0,0,0,0.25)'
      x.lineWidth = 1
      for (let i = 0; i <= 8; i++) {
        x.beginPath()
        x.moveTo((i * w) / 8, 0)
        x.lineTo((i * w) / 8, h)
        x.stroke()
      }
      for (let j = 0; j <= 24; j++) {
        x.beginPath()
        x.moveTo(0, (j * h) / 24)
        x.lineTo(w, (j * h) / 24)
        x.stroke()
      }
    },
  })
  const pavement = groundTexture({ base: '#2e2a27', pools: [[0.45, 0, 0.9, 0.45]] })
  // The frontage: big worn tiles out to the buildings, the lamps' glow reaching in from the
  // kerb side and warm light spilling from shop doorways along the building side
  const frontage = groundTexture({
    base: '#332d28',
    size: [512, 512],
    pools: [[-0.2, 0, 0.45, 0.3], [0.82, 0.18, 0.12, 0.38], [0.8, 0.55, 0.09, 0.3], [0.84, 0.8, 0.13, 0.42], [0.6, 0.4, 0.07, 0.12]], // shop fronts at u ~0.8 (x ~ -11)
    markings: (x, w, h) => {
      x.strokeStyle = 'rgba(0,0,0,0.22)'
      x.lineWidth = 1.5
      for (let i = 0; i <= 29; i++) {
        x.beginPath()
        x.moveTo((i * w) / 29, 0)
        x.lineTo((i * w) / 29, h)
        x.stroke()
      }
      for (let j = 0; j <= 28; j++) {
        x.beginPath()
        x.moveTo(0, (j * h) / 28)
        x.lineTo(w, (j * h) / 28)
        x.stroke()
      }
      // broken and patched tiles
      for (let k = 0; k < 40; k++) {
        x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(120,110,95,0.12)'
        x.fillRect(Math.floor(rnd() * 29) * (w / 29), Math.floor(rnd() * 28) * (h / 28), w / 29, h / 28)
      }
    },
  })
  group.add(
    strip({ ...PROM, y: 0.32, tex: paving }),
    strip({ ...ROAD, y: 0.12, tex: asphalt }),
    strip({ ...WALK, y: 0.32, tex: pavement }),
    strip({ ...FRONT, y: 0.32, tex: frontage }),
  )
  // kerbs: on the road side of each edge, so their tops never lie a hair above the pavement
  const kerbMat = new THREE.MeshBasicMaterial({ color: '#4a443c' })
  for (const [x, inward] of [[ROAD.x0, 1], [ROAD.x1, -1]]) {
    const k = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, LENGTH), kerbMat)
    k.position.set(x + inward * 0.175, 0.2, 8)
    group.add(k)
  }
  // The promenade railing along the water, and the embankment wall under it
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, LENGTH), new THREE.MeshBasicMaterial({ color: '#6a665e' }))
  rail.position.set(PROM.x0 + 0.3, 1.45, 8)
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.0, LENGTH), new THREE.MeshBasicMaterial({ color: '#2b2824' }))
  wall.position.set(PROM.x0 + 0.3, 0.2, 8)
  group.add(rail, wall)
  const postCount = 400
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 1.2, 0.1), new THREE.MeshBasicMaterial({ color: '#5a564e' }), postCount)
  const m = new THREE.Matrix4()
  for (let i = 0; i < postCount; i++) posts.setMatrixAt(i, m.makeTranslation(PROM.x0 + 0.3, 0.9, -600 + i * 3))
  group.add(posts)
  // Lamp posts (the glowing heads are city.js's bulbs at 8 m and 6 m)
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.14, 1, 6)
  poleGeo.translate(0, 0.5, 0)
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshBasicMaterial({ color: '#34322f' }), 120)
  const s = new THREE.Vector3()
  const p = new THREE.Vector3()
  const q = new THREE.Quaternion()
  for (let i = 0; i < 60; i++) {
    const z = -840 + i * LAMP_GAP
    poles.setMatrixAt(i * 2, m.compose(p.set(-40, 0, z), q, s.set(1, 8, 1)))
    poles.setMatrixAt(i * 2 + 1, m.compose(p.set(river.east + 4, 0, z + 14), q, s.set(1, 6, 1)))
  }
  group.add(poles)

  const cars = createCars()
  group.add(cars.object)

  // Towers on the far bank, a little right of where you look when you first arrive
  const far = river.west - 34
  const specs = [
    { z: -470, w: 34, d: 30, h: 150, tint: '#58c8ff', edge: '#ffc23a', crown: '#3dff7a' },
    { z: -400, w: 30, d: 28, h: 118, tint: '#4fb0ff', edge: '#ffc23a', crown: '#3dff7a' },
    { z: -338, w: 26, d: 26, h: 86, tint: '#ffd9a0', edge: '#ffb13f', crown: '#ffffff' },
    { z: -285, w: 24, d: 24, h: 70, tint: '#ffd9a0', edge: '#ffb13f', crown: '#ff5a3c' },
    { z: 520, w: 40, d: 26, h: 64, tint: '#ffe2b0', edge: '#8fd8ff', crown: '#8fd8ff' }, // a hotel, upriver
  ]
  for (const t of specs) {
    const b = tower(t)
    b.position.set(far, 0, t.z)
    group.add(b)
    // each tower lays long ribbons on the water: its gold edges and its lit glass
    for (const dz of [-t.d / 2, 0, t.d / 2]) lights.push({ x: river.west, y: 40, z: t.z + dz, color: t.edge, intensity: 1.4 })
    lights.push({ x: river.west, y: 40, z: t.z + t.d / 4, color: t.tint, intensity: 1.1 }, { x: river.west, y: 40, z: t.z - t.d / 4, color: t.tint, intensity: 1.1 })
  }
  // A red LED billboard on a low block beside them
  const board = new THREE.Mesh(new THREE.BoxGeometry(1, 12, 30), glow('#ff2a3c', 3))
  board.position.set(far + 4, 46, -232)
  const block = new THREE.Mesh(new THREE.BoxGeometry(26, 40, 34), new THREE.MeshBasicMaterial({ map: glassTexture('#ffd9a0', 0.4) }))
  block.position.set(far - 8, 20, -232)
  group.add(board, block)
  for (const dz of [-10, 0, 10]) lights.push({ x: river.west, y: 40, z: -232 + dz, color: '#ff2a5c', intensity: 1.5 })

  return {
    object: group,
    lights,
    update(_t, dt) {
      cars.update(dt)
    },
  }
}
