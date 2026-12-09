import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { lit, glow, PALETTE } from './toon.js'
import { ROOF_HEIGHT } from './city.js'
import { createWear, grimeTexture } from './wear.js'

/*
 * The roof. 16 × 12 m slab on top of an 8-storey corniche building.
 * West (-x) faces the Nile. Top view:
 *
 *        z = -6  ┌──────────── washing line ────────┬─ stairwell ─┐
 *                │ envelope           tank + tea    │   (door → W) │
 *   NILE ← gap   │   Youssef                                       │
 *        (view)  │ phone          chair+sketchbook      pigeon tower│
 *        z = +6  └─────────────────────────────────────────────────┘
 *               x = -8                                         x = +8
 *
 * Materials are physically lit (see lit() in toon.js); soft contact shadows and a strip of
 * shade along every wall base ground things on the floor without a costly AO pass.
 */
export const FLOOR = ROOF_HEIGHT + 0.15
const PARAPET = 1.1
const TOP = FLOOR + PARAPET
const HALF_X = 8
const HALF_Z = 6
const GAP = { z0: -0.4, z1: 1.6 } // opening in the west parapet, facing the river

const v = (x, y, z) => new THREE.Vector3(x, y, z)

// Rounded edges catch the light the way real concrete and plastic do; tiny parts stay boxes
function box(w, h, d, mat, x, y, z) {
  const r = Math.min(0.035, Math.min(w, h, d) * 0.3)
  const geo = r > 0.003 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  return m
}

function cyl(rTop, rBottom, h, mat, x, y, z, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), mat)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  return m
}

function canvasTexture(w, h, draw, { repeat = [1, 1] } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(...repeat)
  tex.anisotropy = 4
  return tex
}

// Cement roof tiles, 40 cm, sun-bleached and stained, with dark grout
function tileTexture(rng) {
  return canvasTexture(256, 256, (x, w) => {
    x.fillStyle = '#6f685e'
    x.fillRect(0, 0, w, w)
    const n = 4
    const s = w / n
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const l = 140 + Math.floor((rng() - 0.5) * 26)
        x.fillStyle = `rgb(${l + 12},${l + 5},${l - 8})`
        x.fillRect(i * s + 2, j * s + 2, s - 4, s - 4)
        for (let k = 0; k < 14; k++) {
          x.fillStyle = `rgba(${rng() < 0.5 ? '40,34,28' : '210,200,180'},${0.04 + rng() * 0.06})`
          x.beginPath()
          x.arc(i * s + rng() * s, j * s + rng() * s, 2 + rng() * 9, 0, Math.PI * 2)
          x.fill()
        }
      }
    }
  }, { repeat: [10, 7.5] })
}

// A flat-woven rug (kilim): bands and diamonds in madder red, indigo and cream
function rugTexture() {
  return canvasTexture(256, 160, (x, w, h) => {
    x.fillStyle = '#8e2f22'
    x.fillRect(0, 0, w, h)
    const bands = ['#2b3a63', '#e8dcc0', '#c9842f', '#2b3a63']
    bands.forEach((c, i) => {
      x.fillStyle = c
      x.fillRect(0, 12 + i * 6, w, 3)
      x.fillRect(0, h - 15 - i * 6, w, 3)
    })
    for (let i = 0; i < 5; i++) {
      const cx = 28 + i * 50
      x.fillStyle = i % 2 ? '#e8dcc0' : '#2b3a63'
      x.beginPath()
      x.moveTo(cx, h / 2 - 34)
      x.lineTo(cx + 20, h / 2)
      x.lineTo(cx, h / 2 + 34)
      x.lineTo(cx - 20, h / 2)
      x.closePath()
      x.fill()
      x.fillStyle = '#c9842f'
      x.fillRect(cx - 4, h / 2 - 4, 8, 8)
    }
  })
}

// Soft shade textures: a round blob (under things) and a strip (along wall bases)
const blobTex = canvasTexture(64, 64, (x) => {
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(0,0,0,1)')
  g.addColorStop(0.5, 'rgba(0,0,0,0.5)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
})
const stripTex = canvasTexture(4, 64, (x) => {
  const g = x.createLinearGradient(0, 0, 0, 64)
  g.addColorStop(0, 'rgba(0,0,0,1)')
  g.addColorStop(1, 'rgba(0,0,0,0)')
  x.fillStyle = g
  x.fillRect(0, 0, 4, 64)
})
function shade(tex, opacity) {
  return new THREE.MeshBasicMaterial({ map: tex, color: '#000000', transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
}

// A hanging wire between two points (catenary-ish sag), with bulbs spaced along it
function stringLights(a, b, sag, spacing = 0.45) {
  const g = new THREE.Group()
  const len = a.distanceTo(b)
  const n = Math.max(2, Math.round(len / spacing))
  const points = []
  for (let i = 0; i <= 32; i++) {
    const t = i / 32
    const p = a.clone().lerp(b, t)
    p.y -= Math.sin(Math.PI * t) * sag
    points.push(p)
  }
  const wire = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: '#1a1714' }))
  g.add(wire)
  // Pear-shaped bulbs hanging from little sockets
  const bulbGeo = new THREE.SphereGeometry(0.034, 10, 8)
  bulbGeo.scale(1, 1.25, 1)
  const bulbs = new THREE.InstancedMesh(bulbGeo, glow('#ffcf8a', 2.6), n - 1)
  const sockets = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.014, 0.018, 0.04, 6), lit('#1d1b19', { roughness: 0.6 }), n - 1)
  const m = new THREE.Matrix4()
  g.userData.bulbs = []
  for (let i = 1; i < n; i++) {
    const t = i / n
    const p = a.clone().lerp(b, t)
    p.y -= Math.sin(Math.PI * t) * sag
    sockets.setMatrixAt(i - 1, m.makeTranslation(p.x, p.y - 0.025, p.z))
    bulbs.setMatrixAt(i - 1, m.makeTranslation(p.x, p.y - 0.075, p.z))
    g.userData.bulbs.push(new THREE.Vector3(p.x, p.y - 0.075, p.z))
  }
  g.add(sockets, bulbs)
  return g
}

function satelliteDish(size = 0.9) {
  const g = new THREE.Group()
  const dish = new THREE.Mesh(
    new THREE.SphereGeometry(size / 2, 24, 8, 0, Math.PI * 2, 0, Math.PI * 0.32),
    lit('#c9c6bd', { roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide }),
  )
  dish.rotation.x = -Math.PI / 2 - 0.5
  dish.position.y = 0.75
  const metal = lit(PALETTE.metal, { roughness: 0.5, metalness: 0.6 })
  const pole = cyl(0.03, 0.03, 0.8, metal, 0, 0.4, 0, 8)
  const arm = cyl(0.015, 0.015, size * 0.6, metal, 0, 0.85, size * 0.22, 6)
  arm.rotation.x = 1.0
  const lnb = box(0.06, 0.05, 0.08, lit('#2a2a2a', { roughness: 0.5 }), 0, 0.98, size * 0.4)
  g.add(dish, pole, arm, lnb)
  g.traverse((o) => (o.castShadow = true))
  return g
}

function plantTin(x, z, s, rng) {
  const g = new THREE.Group()
  const tinMat = lit(rng() < 0.5 ? '#8b8f91' : '#a2553c', { roughness: 0.55, metalness: 0.35 })
  g.add(cyl(0.16 * s, 0.14 * s, 0.32 * s, tinMat, 0, 0.16 * s, 0, 14))
  // A leafy clump: a few faceted lumps at slightly different greens
  const greens = ['#4f7a4a', '#5d8a4f', '#3f6a40']
  for (let i = 0; i < 4; i++) {
    const leaves = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17 * s, 1), lit(greens[i % 3], { roughness: 0.75 }))
    const a = (i / 4) * Math.PI * 2 + rng()
    leaves.position.set(Math.cos(a) * 0.08 * s, (0.42 + rng() * 0.18) * s, Math.sin(a) * 0.08 * s)
    leaves.scale.set(1, 1.3, 1)
    leaves.castShadow = true
    g.add(leaves)
  }
  g.position.set(x, FLOOR, z)
  return g
}

// The fanous: a Ramadan lantern, coloured glass in a tin frame
function fanous() {
  const g = new THREE.Group()
  const tin = lit('#b08a4a', { roughness: 0.35, metalness: 0.8 })
  const glassColors = ['#ff5a3c', '#ffd05a', '#3cc6ff', '#7dff6a', '#ff5ab4', '#ffd05a']
  const R = 0.11
  const H = 0.22
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(R * 1.05, H), glow(glassColors[i], 1.8))
    pane.material.side = THREE.DoubleSide
    pane.position.set(Math.cos(a) * R * 0.87, 0, Math.sin(a) * R * 0.87)
    pane.rotation.y = -a + Math.PI / 2
    g.add(pane)
    g.add(cyl(0.006, 0.006, H + 0.02, tin, Math.cos(a + Math.PI / 6) * R, 0, Math.sin(a + Math.PI / 6) * R, 4))
  }
  const cap = new THREE.Mesh(new THREE.ConeGeometry(R * 1.15, 0.14, 6), tin)
  cap.position.y = H / 2 + 0.07
  const finial = cyl(0.008, 0.008, 0.08, tin, 0, H / 2 + 0.18, 0, 4)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.005, 4, 10), tin)
  ring.position.y = H / 2 + 0.23
  const base = new THREE.Mesh(new THREE.ConeGeometry(R, 0.1, 6), tin)
  base.rotation.x = Math.PI
  base.position.y = -H / 2 - 0.05
  g.add(cap, finial, ring, base)
  return g
}

export function createRoof() {
  const group = new THREE.Group()
  group.name = 'Roof'
  let seed = 11
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  const concrete = lit(PALETTE.concrete, { roughness: 0.95 })
  // Plaster with grime: streaks from the cap, dirt splashed up from the floor
  const parapetMat = lit('#ffffff', { roughness: 0.92, map: grimeTexture(rng) })
  parapetMat.color.set(PALETTE.plaster).multiplyScalar(1.25)
  const capMat = lit(PALETTE.concreteDark, { roughness: 0.9 })
  const metal = lit(PALETTE.metal, { roughness: 0.45, metalness: 0.6 })
  const rust = lit(PALETTE.rust, { roughness: 0.8, metalness: 0.3 })

  // Contact shade under things
  const blob = (x, z, sx, sz = sx, opacity = 0.55) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), shade(blobTex, opacity))
    m.rotation.x = -Math.PI / 2
    m.position.set(x, FLOOR + 0.006, z)
    m.renderOrder = 1
    group.add(m)
  }
  // Shade along a wall base; `toward` is the side the wall is on (darkest there)
  const strip = (x, z, len, toward, depth = 0.7, opacity = 0.45) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, depth), shade(stripTex, opacity))
    m.rotation.order = 'YXZ'
    m.rotation.x = -Math.PI / 2
    m.rotation.y = { '-z': 0, '+z': Math.PI, '-x': Math.PI / 2, '+x': -Math.PI / 2 }[toward]
    const o = depth / 2
    const d = { '-z': [0, o], '+z': [0, -o], '-x': [o, 0], '+x': [-o, 0] }[toward]
    m.position.set(x + d[0], FLOOR + 0.005, z + d[1])
    m.renderOrder = 1
    group.add(m)
  }

  // --- Structure ---------------------------------------------------------------------
  // Slab top sits 0.15 above the building box so the two never share a plane (no z-fighting)
  group.add(box(HALF_X * 2 + 0.2, 0.25, HALF_Z * 2 + 0.2, concrete, 0, FLOOR - 0.125, 0))
  const tiles = new THREE.Mesh(new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2), lit('#ffffff', { roughness: 0.9, map: tileTexture(rng) }))
  tiles.rotation.x = -Math.PI / 2
  tiles.position.y = FLOOR + 0.002
  tiles.receiveShadow = true
  group.add(tiles)

  const t = 0.25
  const wall = (len, x, z, alongX) => {
    group.add(box(alongX ? len : t, PARAPET, alongX ? t : len, parapetMat, x, FLOOR + PARAPET / 2, z))
    group.add(box((alongX ? len : t) + 0.08, 0.08, (alongX ? t : len) + 0.08, capMat, x, TOP + 0.04, z))
  }
  wall(HALF_X * 2, 0, -HALF_Z, true)
  wall(HALF_X * 2, 0, HALF_Z, true)
  wall(HALF_Z * 2, HALF_X, 0, false)
  // West wall in two pieces around the gap that looks out over the Nile
  const wl1 = GAP.z0 + HALF_Z
  const wl2 = HALF_Z - GAP.z1
  wall(wl1, -HALF_X, -HALF_Z + wl1 / 2, false)
  wall(wl2, -HALF_X, GAP.z1 + wl2 / 2, false)
  const inner = t / 2
  strip(0, -HALF_Z + inner, HALF_X * 2, '-z')
  strip(0, HALF_Z - inner, HALF_X * 2, '+z')
  strip(HALF_X - inner, 0, HALF_Z * 2, '+x')
  strip(-HALF_X + inner, -HALF_Z + wl1 / 2, wl1, '-x')
  strip(-HALF_X + inner, GAP.z1 + wl2 / 2, wl2, '-x')

  // Stairwell (Youssef walks back in through this door at the end)
  const stair = { x: 5.4, z: -3.6, w: 3.0, h: 2.8, d: 3.2 }
  group.add(box(stair.w, stair.h, stair.d, parapetMat, stair.x, FLOOR + stair.h / 2, stair.z))
  group.add(box(stair.w + 0.2, 0.12, stair.d + 0.2, capMat, stair.x, FLOOR + stair.h + 0.06, stair.z))
  strip(stair.x - stair.w / 2, stair.z, stair.d, '+x', 0.6, 0.4)
  strip(stair.x, stair.z + stair.d / 2, stair.w, '-z', 0.6, 0.4)
  const doorX = stair.x - stair.w / 2 - 0.03
  const door = box(0.06, 2.05, 0.95, lit('#4b5d55', { roughness: 0.6, metalness: 0.4 }), doorX, FLOOR + 1.025, stair.z)
  door.name = 'Stairwell door'
  group.add(door)
  const frame = lit('#3a3a36', { roughness: 0.7 })
  group.add(box(0.08, 2.15, 0.06, frame, doorX - 0.01, FLOOR + 1.075, stair.z - 0.5))
  group.add(box(0.08, 2.15, 0.06, frame, doorX - 0.01, FLOOR + 1.075, stair.z + 0.5))
  group.add(box(0.08, 0.06, 1.06, frame, doorX - 0.01, FLOOR + 2.15, stair.z))
  const handle = cyl(0.012, 0.012, 0.12, metal, doorX - 0.06, FLOOR + 1.0, stair.z + 0.35, 6)
  handle.rotation.x = Math.PI / 2
  group.add(handle)
  group.add(box(0.12, 0.12, 0.3, glow('#ffd59a', 4), doorX - 0.05, FLOOR + 2.35, stair.z))
  const doorLight = new THREE.PointLight('#ffb870', 6, 9, 2)
  doorLight.position.set(doorX - 0.4, FLOOR + 2.25, stair.z)
  group.add(doorLight)

  // The fanous, hung from the stairwell's roof ledge on a short chain, swaying a little
  const lanternPivot = new THREE.Group()
  lanternPivot.position.set(doorX - 0.18, FLOOR + stair.h, stair.z + 0.95)
  const chain = new THREE.Line(new THREE.BufferGeometry().setFromPoints([v(0, 0, 0), v(0, -0.32, 0)]), new THREE.LineBasicMaterial({ color: '#2a2622' }))
  const lantern = fanous()
  lantern.position.y = -0.5
  lanternPivot.add(chain, lantern)
  group.add(lanternPivot)
  const lanternLight = new THREE.PointLight('#ffb36b', 2.2, 4.5, 2)
  lanternLight.position.set(doorX - 0.3, FLOOR + 2.2, stair.z + 0.95)
  group.add(lanternLight)

  // Water tank on its stand (Cairo roofs: ribbed black plastic tanks on concrete footings)
  const tank = { x: 1.8, z: -3.4 }
  group.add(box(1.7, 0.5, 1.7, concrete, tank.x, FLOOR + 0.25, tank.z)) // the ledge the tea sits on
  blob(tank.x, tank.z, 2.6, 2.6, 0.5)
  for (const [dx, dz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) {
    group.add(box(0.08, 1.2, 0.08, rust, tank.x + dx, FLOOR + 0.5 + 0.6, tank.z + dz))
  }
  const tankProfile = [new THREE.Vector2(0.001, 0)]
  for (let i = 0; i <= 14; i++) tankProfile.push(new THREE.Vector2(0.7 + (i % 2 ? 0.02 : 0) - (i === 14 ? 0.12 : 0), (i / 14) * 1.4))
  tankProfile.push(new THREE.Vector2(0.001, 1.42))
  const tankBody = new THREE.Mesh(new THREE.LatheGeometry(tankProfile, 28), lit('#24282d', { roughness: 0.55 }))
  tankBody.position.set(tank.x, FLOOR + 1.7, tank.z)
  tankBody.castShadow = tankBody.receiveShadow = true
  group.add(tankBody)
  group.add(cyl(0.22, 0.22, 0.08, lit('#2f343a', { roughness: 0.5 }), tank.x, FLOOR + 3.15, tank.z, 16))
  group.add(cyl(0.03, 0.03, 1.8, lit('#9aa0a0', { roughness: 0.4, metalness: 0.5 }), tank.x + 0.75, FLOOR + 0.9, tank.z - 0.3, 8))

  // Satellite dishes and an antenna: every Cairo roof has a small forest of them
  for (const [x, y, z, s, r] of [[5.0, FLOOR + stair.h + 0.12, -4.4, 0.9, 0.4], [6.2, FLOOR + stair.h + 0.12, -2.8, 0.7, 0.9], [-1.0, FLOOR, 5.3, 1.0, -0.3], [7.2, FLOOR, 0.2, 0.8, 1.5]]) {
    const d = satelliteDish(s)
    d.position.set(x, y, z)
    d.rotation.y = r
    group.add(d)
    if (y === FLOOR) blob(x, z, 0.6, 0.6, 0.45)
  }
  group.add(cyl(0.025, 0.035, 3.2, metal, 6.3, FLOOR + stair.h + 1.6, -4.5, 6))
  for (let i = 0; i < 4; i++) group.add(box(0.9 - i * 0.15, 0.02, 0.02, metal, 6.3, FLOOR + stair.h + 2.0 + i * 0.35, -4.5))

  // AC units on the east parapet (with their fans), a pile of bricks, plants in old tins
  const acMat = lit('#d9d6cc', { roughness: 0.5, metalness: 0.2 })
  const fanMat = lit('#3a3a38', { roughness: 0.6 })
  for (const z of [2.2, 3.3]) {
    group.add(box(0.8, 0.55, 0.6, acMat, HALF_X - 0.55, FLOOR + 0.28, z))
    const fan = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), fanMat)
    fan.rotation.y = -Math.PI / 2
    fan.position.set(HALF_X - 0.96, FLOOR + 0.3, z)
    group.add(fan)
    blob(HALF_X - 0.55, z, 1.1, 0.9, 0.5)
  }
  const brickMat = lit(PALETTE.brick, { roughness: 0.95 })
  for (let i = 0; i < 9; i++) {
    group.add(box(0.22, 0.07, 0.11, brickMat, 2.6 + (i % 3) * 0.24, FLOOR + 0.035 + Math.floor(i / 3) * 0.07, 4.9 + ((i * 7) % 3) * 0.02))
  }
  blob(2.84, 4.9, 1.0, 0.5, 0.5)
  for (const [x, z, s] of [[-5.3, 4.9, 1], [-5.9, 5.3, 0.8], [-3.0, 5.4, 1.2], [-7.4, -5.2, 0.9], [0.4, 5.4, 0.7]]) {
    group.add(plantTin(x, z, s, rng))
    blob(x, z, 0.55 * s, 0.55 * s, 0.6)
  }

  // A kilim by the chair and the radio: somebody made this corner theirs
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.06), lit('#ffffff', { roughness: 1, map: rugTexture() }))
  rug.rotation.x = -Math.PI / 2
  rug.rotation.z = 0.25
  rug.position.set(-4.5, FLOOR + 0.008, 3.25)
  rug.receiveShadow = true
  group.add(rug)

  // String lights: an overhead canopy (lowest point ~2.6 m), stairwell → pole by the chair →
  // pigeon tower. High enough that the eye-level camera sits underneath, never among the bulbs.
  const poleA = v(-5.6, FLOOR, 5.5)
  const poleH = 3.1
  const woodDark = lit(PALETTE.woodDark, { roughness: 0.85 })
  group.add(cyl(0.035, 0.04, poleH, woodDark, poleA.x, FLOOR + poleH / 2, poleA.z, 8))
  group.add(box(0.04, poleH, 0.04, woodDark, stair.x - stair.w / 2, FLOOR + stair.h + 0.15, stair.z + stair.d / 2))
  const runA = stringLights(v(stair.x - stair.w / 2, FLOOR + 3.25, stair.z + stair.d / 2), v(poleA.x, FLOOR + poleH - 0.05, poleA.z), 0.45)
  const runB = stringLights(v(poleA.x, FLOOR + poleH - 0.05, poleA.z), v(4.3, FLOOR + 3.4, 3.0), 0.35)
  group.add(runA, runB)
  // A few bulbs (and the lamps) get moths
  const bulbSpots = [...runA.userData.bulbs, ...runB.userData.bulbs].filter((_, i) => i % 4 === 2)
  bulbSpots.push(v(doorX - 0.12, FLOOR + 2.35, stair.z), v(doorX - 0.18, FLOOR + stair.h - 0.5, stair.z + 0.95))
  // The bulbs' warm pools of light: a few point lights along the runs stand in for dozens
  for (const p of [v(-1.0, FLOOR + 2.4, 1.0), v(1.5, FLOOR + 2.6, 4.0), v(-4.6, FLOOR + 2.5, 4.4)]) {
    const l = new THREE.PointLight('#ffc27a', 4.5, 8, 2)
    l.position.copy(p)
    group.add(l)
  }

  // --- The seven worries (hotspots) -----------------------------------------------------
  // Each: id (matches content order), the objects that make it up (every mesh inside is
  // pickable and glows), an anchor (where the story card points) and the close-up camera.
  const hotspots = []
  const hot = (color, opts) => lit(color, { ...opts, unique: true })
  function addHotspot(id, nodes, anchor, focusFrom, focusAt, extra = {}) {
    const g = new THREE.Group()
    g.name = `Worry: ${id}`
    const meshes = []
    for (const n of nodes) {
      g.add(n)
      n.traverse((o) => {
        if (!o.isMesh) return
        o.castShadow = o.receiveShadow = true
        meshes.push(o)
      })
    }
    group.add(g)
    hotspots.push({ id, group: g, meshes, anchor, focus: { position: focusFrom, target: focusAt }, ...extra })
  }

  // 1. The envelope, on the parapet, weighed down by a stone
  {
    const env = box(0.32, 0.006, 0.22, hot(PALETTE.paper, { roughness: 0.9 }), -HALF_X, TOP + 0.085, -3.0)
    env.rotation.y = 0.25
    // The flap: a shallow triangle folded over the back
    const flapShape = new THREE.Shape([new THREE.Vector2(-0.16, 0.11), new THREE.Vector2(0.16, 0.11), new THREE.Vector2(0, -0.02)])
    const flap = new THREE.Mesh(new THREE.ShapeGeometry(flapShape), hot('#e4d9bd', { roughness: 0.9, side: THREE.DoubleSide }))
    flap.rotation.set(-Math.PI / 2, 0, 0.25)
    flap.position.set(-HALF_X, TOP + 0.0895, -3.0)
    const seal = cyl(0.022, 0.022, 0.006, hot('#8a2b22', { roughness: 0.5 }), -HALF_X - 0.004, TOP + 0.092, -3.0, 14)
    const stamp = box(0.07, 0.003, 0.05, hot('#3b5a8a', { roughness: 0.8 }), -HALF_X + 0.09, TOP + 0.0895, -3.07)
    stamp.rotation.y = 0.25
    const stoneGeo = new THREE.IcosahedronGeometry(0.075, 1)
    stoneGeo.scale(1.1, 0.55, 0.9)
    const stone = new THREE.Mesh(stoneGeo, hot('#6e6a63', { roughness: 0.95 }))
    stone.position.set(-HALF_X - 0.06, TOP + 0.125, -2.94)
    addHotspot('envelope', [env, flap, seal, stamp, stone], v(-HALF_X, TOP + 0.1, -3.0), v(-6.0, TOP + 1.1, -1.9), v(-HALF_X, TOP + 0.05, -3.0))
  }

  // 2. The phone, face down on the parapet (it buzzes, see update)
  let phone
  {
    phone = new THREE.Mesh(new RoundedBoxGeometry(0.076, 0.01, 0.16, 2, 0.0045), hot('#1d1f24', { roughness: 0.35, metalness: 0.3 }))
    phone.position.set(-HALF_X + 0.02, TOP + 0.09, 3.1)
    phone.rotation.y = -0.4
    const bump = new THREE.Mesh(new RoundedBoxGeometry(0.026, 0.004, 0.034, 1, 0.0018), hot('#2c2f36', { roughness: 0.3, metalness: 0.5 }))
    bump.position.set(0.016, 0.006, -0.05)
    phone.add(bump)
    // Pulled toward the camera in depth so it never flickers against the parapet cap below
    const leak = new THREE.Mesh(
      new THREE.PlaneGeometry(0.16, 0.24),
      new THREE.MeshBasicMaterial({ color: '#6fa8ff', transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    )
    leak.rotation.x = -Math.PI / 2
    leak.position.set(-HALF_X + 0.02, TOP + 0.083, 3.1)
    leak.rotation.z = -0.4
    phone.userData.leak = leak
    addHotspot('phone', [phone, leak], v(-HALF_X, TOP + 0.1, 3.1), v(-6.1, TOP + 1.0, 1.9), v(-HALF_X, TOP + 0.05, 3.1))
  }

  // 3. The sketchbook, on a white monobloc chair (the plastic chair of every Cairo roof)
  {
    const chairMat = hot(PALETTE.plastic, { roughness: 0.45 })
    const c = { x: -4.2, z: 3.6 }
    const nodes = [box(0.48, 0.04, 0.44, chairMat, c.x, FLOOR + 0.44, c.z)]
    // Splayed legs, thicker at the top
    for (const [dx, dz] of [[-0.21, -0.18], [0.21, -0.18], [-0.21, 0.18], [0.21, 0.18]]) {
      const leg = cyl(0.026, 0.018, 0.45, chairMat, c.x + dx * 1.04, FLOOR + 0.215, c.z + dz * 1.04, 8)
      leg.rotation.z = dx * 0.25
      leg.rotation.x = -dz * 0.25
      nodes.push(leg)
    }
    // Backrest: two uprights and three slats, leaning back; armrests on short posts
    const back = new THREE.Group()
    back.position.set(c.x, FLOOR + 0.46, c.z + 0.21)
    back.rotation.x = -0.14
    for (const dx of [-0.22, 0.22]) back.add(box(0.045, 0.46, 0.035, chairMat, dx, 0.23, 0))
    for (let i = 0; i < 3; i++) back.add(box(0.44, 0.06, 0.025, chairMat, 0, 0.18 + i * 0.1, 0.004))
    nodes.push(back)
    for (const dx of [-0.25, 0.25]) {
      nodes.push(box(0.05, 0.03, 0.42, chairMat, c.x + dx, FLOOR + 0.64, c.z + 0.01))
      nodes.push(box(0.035, 0.2, 0.035, chairMat, c.x + dx, FLOOR + 0.54, c.z - 0.17))
    }
    // Spiral-bound sketchbook, a pencil resting on it
    const book = new THREE.Group()
    book.position.set(c.x - 0.02, FLOOR + 0.47, c.z - 0.04)
    book.rotation.y = 0.35
    // Closed, cover up: a block of cream pages between navy boards
    book.add(box(0.3, 0.004, 0.22, hot('#2f3b52', { roughness: 0.8 }), 0, 0.002, 0))
    book.add(box(0.29, 0.016, 0.21, hot('#f3eee2', { roughness: 0.9 }), 0.004, 0.012, 0))
    book.add(box(0.3, 0.004, 0.22, hot('#3f5578', { roughness: 0.7 }), 0, 0.022, 0))
    const ringMat = hot('#b7b9bd', { roughness: 0.3, metalness: 0.9 })
    for (let i = 0; i < 9; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.0016, 4, 10), ringMat)
      r.position.set(-0.15, 0.013, -0.09 + i * 0.0225)
      r.rotation.y = Math.PI / 2
      book.add(r)
    }
    const pencil = cyl(0.0055, 0.0055, 0.17, hot('#e0b33c', { roughness: 0.6 }), 0.06, 0.03, 0.03, 6)
    pencil.rotation.set(0, 0.5, Math.PI / 2)
    book.add(pencil)
    nodes.push(book)
    blob(c.x, c.z, 0.85, 0.8, 0.5)
    addHotspot('sketchbook', nodes, v(c.x, FLOOR + 0.5, c.z), v(-2.6, FLOOR + 1.6, 2.4), v(c.x, FLOOR + 0.45, c.z))
  }

  // 4. The shirt, ironed, on the washing line (with a few other things for company)
  {
    const lineZ = -5.25
    const a = v(-6.2, FLOOR + 1.95, lineZ)
    const b = v(-0.6, FLOOR + 1.95, lineZ)
    group.add(cyl(0.03, 0.035, 1.95, metal, a.x, FLOOR + 0.975, lineZ, 8))
    group.add(cyl(0.03, 0.035, 1.95, metal, b.x, FLOOR + 0.975, lineZ, 8))
    const sag = (x) => FLOOR + 1.95 - Math.sin(Math.PI * ((x - a.x) / (b.x - a.x))) * 0.18
    const linePts = []
    for (let i = 0; i <= 16; i++) {
      const x = a.x + ((b.x - a.x) * i) / 16
      linePts.push(v(x, sag(x), lineZ))
    }
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(linePts), new THREE.LineBasicMaterial({ color: '#d8d4cc' })))
    // A bare bulb wired to the far post, so the washing isn't lost in the dark corner
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), glow('#ffd9a0', 3))
    bulb.position.set(b.x + 0.12, FLOOR + 2.05, lineZ + 0.1)
    group.add(bulb, cyl(0.01, 0.01, 0.16, metal, b.x + 0.06, FLOOR + 2.1, lineZ + 0.05, 4))
    const lineLight = new THREE.PointLight('#ffcf8f', 3.2, 7, 2)
    lineLight.position.set(b.x - 0.2, FLOOR + 2.0, lineZ + 0.6)
    group.add(lineLight)
    const pegMat = lit('#5aa0d0', { roughness: 0.5 })
    const peg = (x) => group.add(box(0.018, 0.07, 0.03, pegMat, x, sag(x) - 0.01, lineZ))
    const washing = []
    const cloth = (w, h, color, x) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h, 6, 4), lit(color, { roughness: 0.95, side: THREE.DoubleSide }))
      // a soft wave so it reads as fabric, not a card
      const p = m.geometry.attributes.position
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 9) * 0.025 * (0.5 - p.getY(i) / h))
      m.geometry.computeVertexNormals()
      m.geometry.translate(0, -h / 2, 0) // hinge at the top edge
      m.position.set(x, sag(x), lineZ)
      washing.push(m)
      m.castShadow = true
      group.add(m)
      peg(x - w / 2 + 0.05)
      peg(x + w / 2 - 0.05)
    }
    cloth(0.7, 0.9, '#c4654a', -5.3) // a towel
    cloth(0.25, 0.35, '#3d4f7c', -2.2) // socks, sort of
    cloth(0.42, 0.55, '#d9c58a', -1.4) // his sister's scarf

    // The shirt: a real outline (collar, shoulders, long sleeves hanging), pegged at the shoulders
    const sx = -3.7
    const top = sag(sx) - 0.02
    const s = new THREE.Shape()
    s.moveTo(-0.07, 0)
    s.lineTo(-0.24, -0.04)
    s.lineTo(-0.36, -0.66)
    s.lineTo(-0.28, -0.69)
    s.lineTo(-0.22, -0.26)
    s.lineTo(-0.24, -0.8)
    s.quadraticCurveTo(0, -0.84, 0.24, -0.8)
    s.lineTo(0.22, -0.26)
    s.lineTo(0.28, -0.69)
    s.lineTo(0.36, -0.66)
    s.lineTo(0.24, -0.04)
    s.lineTo(0.07, 0)
    s.quadraticCurveTo(0, -0.05, -0.07, 0)
    // Built in its own frame (origin at the collar, on the line) so the wind can swing it
    const shirtGroup = new THREE.Group()
    shirtGroup.position.set(sx, top, lineZ)
    const shirt = new THREE.Mesh(new THREE.ShapeGeometry(s, 8), hot('#f4f1ea', { roughness: 0.85, side: THREE.DoubleSide }))
    shirt.position.z = 0.01
    const trim = hot('#e2ddd2', { roughness: 0.85, side: THREE.DoubleSide })
    const collarL = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-0.075, 0), new THREE.Vector2(-0.005, -0.07), new THREE.Vector2(-0.1, -0.05)])), trim)
    const collarR = collarL.clone()
    collarR.scale.x = -1
    for (const c of [collarL, collarR]) c.position.z = 0.016
    const placket = box(0.03, 0.74, 0.004, trim, 0, -0.44, 0.014)
    const buttonMat = hot('#c9c2b4', { roughness: 0.4 })
    const buttons = [0, 1, 2, 3, 4].map((i) => {
      const bt = cyl(0.007, 0.007, 0.004, buttonMat, 0, -0.12 - i * 0.14, 0.018, 8)
      bt.rotation.x = Math.PI / 2
      return bt
    })
    peg(sx - 0.2)
    peg(sx + 0.2)
    shirtGroup.add(shirt, collarL, collarR, placket, ...buttons)
    washing.push(shirtGroup)
    addHotspot('shirt', [shirtGroup], v(sx, top - 0.35, lineZ), v(-2.9, FLOOR + 1.6, -2.6), v(sx, top - 0.45, lineZ), { washing })
  }

  // 5. The tea: two glasses of shai on a brass tray on the tank's ledge. One drunk, one untouched.
  {
    const base = { x: tank.x - 0.3, y: FLOOR + 0.5, z: tank.z + 0.66 } // clear of the stand's legs
    const brass = hot('#b98a3e', { roughness: 0.3, metalness: 0.85 })
    const tray = cyl(0.17, 0.16, 0.012, brass, base.x, base.y + 0.006, base.z, 28)
    const trayRim = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.006, 6, 28), brass)
    trayRim.rotation.x = Math.PI / 2
    trayRim.position.set(base.x, base.y + 0.014, base.z)
    // The little waisted tea glass (istikan)
    const glassProfile = [[0.001, 0], [0.022, 0], [0.024, 0.004], [0.02, 0.04], [0.023, 0.07], [0.028, 0.088]].map(([r, y]) => new THREE.Vector2(r, y))
    const glassMat = hot('#dfe9ee', { roughness: 0.08, transparent: true, opacity: 0.28, side: THREE.DoubleSide })
    const teaMat = hot('#8a3a0e', { roughness: 0.15, emissive: '#3a1404', emissiveIntensity: 0.6, transparent: true, opacity: 0.9 })
    const nodes = [tray, trayRim]
    const glass = (dx, dz, fill) => {
      const gl = new THREE.Mesh(new THREE.LatheGeometry(glassProfile, 18), glassMat)
      gl.position.set(base.x + dx, base.y + 0.012, base.z + dz)
      const teaProfile = glassProfile.slice(0, -1).map((p) => new THREE.Vector2(Math.max(p.x - 0.002, 0.001), Math.min(p.y, fill)))
      teaProfile.push(new THREE.Vector2(0.001, fill))
      const tea = new THREE.Mesh(new THREE.LatheGeometry(teaProfile, 18), teaMat)
      tea.position.copy(gl.position)
      tea.renderOrder = 1
      gl.renderOrder = 2
      nodes.push(tea, gl)
    }
    glass(-0.06, 0, 0.075) // untouched (Karim's)
    glass(0.07, 0.03, 0.03) // half drunk
    const spoon = box(0.004, 0.003, 0.09, hot('#c0c2c4', { roughness: 0.25, metalness: 0.9 }), base.x + 0.03, base.y + 0.016, base.z + 0.08)
    spoon.rotation.y = 0.8
    nodes.push(spoon)
    addHotspot('tea', nodes, v(base.x, base.y + 0.08, base.z), v(base.x - 0.5, FLOOR + 1.22, base.z + 0.78), v(base.x, base.y + 0.05, base.z))
  }

  // 6. The pigeon tower: Gedo's old wooden coop, tapering, cross-braced, empty now
  {
    const p = { x: 5.2, z: 3.6 }
    const wood = hot(PALETTE.wood, { roughness: 0.9 })
    const woodDarkHot = hot(PALETTE.woodDark, { roughness: 0.9 })
    const nodes = []
    const H = 4.2
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const post = cyl(0.05, 0.06, H, wood, p.x + dx * 0.95, FLOOR + H / 2, p.z + dz * 0.95, 6)
      post.rotation.z = -dx * 0.06
      post.rotation.x = dz * 0.06
      nodes.push(post)
    }
    for (let i = 0; i < 9; i++) {
      const y = FLOOR + 0.4 + i * 0.42
      const w = 1.95 - i * 0.06
      nodes.push(box(w, 0.04, 0.04, wood, p.x, y, p.z - w / 2), box(w, 0.04, 0.04, wood, p.x, y, p.z + w / 2))
      nodes.push(box(0.04, 0.04, w, wood, p.x - w / 2, y, p.z), box(0.04, 0.04, w, wood, p.x + w / 2, y, p.z))
    }
    // Diagonal bracing on two faces
    for (const [x0, z0, x1, z1] of [[-0.95, 0.95, 0.9, 0.95], [-0.95, -0.95, -0.95, 0.9]]) {
      const br = box(0.03, Math.hypot(x1 - x0, z1 - z0, 1.6), 0.03, wood, p.x + (x0 + x1) / 2, FLOOR + 1.2, p.z + (z0 + z1) / 2)
      br.lookAt(br.position.clone().add(v(x1 - x0, 1.6, z1 - z0)))
      br.rotateX(Math.PI / 2)
      nodes.push(br)
    }
    nodes.push(box(1.0, 0.04, 1.0, woodDarkHot, p.x, FLOOR + 1.6, p.z)) // a perch floor
    // Nesting boxes on the perch
    for (const [dx, dz] of [[-0.3, -0.25], [0.25, 0.2]]) nodes.push(box(0.32, 0.22, 0.28, woodDarkHot, p.x + dx, FLOOR + 1.73, p.z + dz))
    const roofCone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.7, 4), woodDarkHot)
    roofCone.position.set(p.x, FLOOR + H + 0.3, p.z)
    roofCone.rotation.y = Math.PI / 4
    nodes.push(roofCone)
    // the stick pigeon-keepers wave from the top, with a scrap of flag
    nodes.push(cyl(0.015, 0.015, 1.6, wood, p.x + 0.3, FLOOR + H + 0.8, p.z, 5))
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.22), hot('#b8332a', { roughness: 0.9, side: THREE.DoubleSide }))
    flag.geometry.translate(0.17, 0, 0) // hinge on the stick
    flag.position.set(p.x + 0.3, FLOOR + H + 1.48, p.z)
    nodes.push(flag)
    blob(p.x, p.z, 2.8, 2.8, 0.4)
    addHotspot('pigeons', nodes, v(p.x, FLOOR + 2.4, p.z), v(1.4, FLOOR + 2.6, 1.6), v(p.x, FLOOR + 2.2, p.z), { flag })
  }

  // 7. The view: the gap in the parapet. An invisible volume to click, and a wide view out.
  // It has no surface to light up, so instead the city's light seems to pour in through it.
  {
    const vol = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, PARAPET + 0.6, GAP.z1 - GAP.z0),
      new THREE.MeshBasicMaterial({ visible: false }),
    )
    vol.position.set(-HALF_X, FLOOR + (PARAPET + 0.6) / 2, (GAP.z0 + GAP.z1) / 2)
    const pourTex = canvasTexture(4, 64, (x) => {
      const g = x.createLinearGradient(0, 0, 0, 64)
      g.addColorStop(0, 'rgba(255,190,120,0)')
      g.addColorStop(0.7, 'rgba(255,190,120,0.5)')
      g.addColorStop(1, 'rgba(255,205,150,1)')
      x.fillStyle = g
      x.fillRect(0, 0, 4, 64)
    })
    const pourMat = new THREE.MeshBasicMaterial({ map: pourTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
    const pour = new THREE.Mesh(new THREE.PlaneGeometry(GAP.z1 - GAP.z0, 1.6), pourMat)
    pour.rotation.y = Math.PI / 2
    pour.position.set(-HALF_X + 0.02, FLOOR + 0.8, (GAP.z0 + GAP.z1) / 2)
    pour.renderOrder = 3
    // ...and spills across the floor tiles toward you
    const sillMat = pourMat.clone()
    sillMat.map = canvasTexture(64, 64, (x) => {
      // brightest at the gap, fading into the roof and out to both sides
      const g = x.createRadialGradient(32, 64, 0, 32, 64, 64)
      g.addColorStop(0, 'rgba(255,205,150,1)')
      g.addColorStop(0.6, 'rgba(255,190,120,0.35)')
      g.addColorStop(1, 'rgba(255,190,120,0)')
      x.fillStyle = g
      x.fillRect(0, 0, 64, 64)
    })
    const sill = new THREE.Mesh(new THREE.PlaneGeometry(GAP.z1 - GAP.z0, 1.4), sillMat)
    sill.rotation.set(-Math.PI / 2, 0, Math.PI / 2)
    sill.position.set(-HALF_X + 0.7, FLOOR + 0.012, (GAP.z0 + GAP.z1) / 2)
    group.add(pour, sill)
    // The close-up stands in the gap beside him and looks out to the horizon (and the tower);
    // the card's thread points at the river
    addHotspot('view', [vol], v(-300, 2, 16), v(-7.55, FLOOR + 1.72, -0.2), v(-300, ROOF_HEIGHT + 2, 18), {
      setGlow(a) {
        pourMat.opacity = Math.min(1, a * 0.9)
        sillMat.opacity = Math.min(1, a * 0.5)
      },
    })
  }

  // --- The radio: an old wooden set on a stool beside the chair (Radio el-Sateh) -----------
  const radio = (() => {
    const s = { x: -4.95, z: 2.75 }
    const g = new THREE.Group()
    g.name = 'Radio'
    const stoolMat = lit(PALETTE.woodDark, { roughness: 0.8 })
    group.add(cyl(0.17, 0.17, 0.04, stoolMat, s.x, FLOOR + 0.42, s.z, 16))
    for (const [dx, dz] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) {
      const leg = cyl(0.015, 0.02, 0.42, stoolMat, s.x + dx, FLOOR + 0.21, s.z + dz, 6)
      leg.rotation.z = dx * 0.6
      leg.rotation.x = -dz * 0.6
      group.add(leg)
    }
    blob(s.x, s.z, 0.6, 0.6, 0.5)
    const top = FLOOR + 0.44
    const caseMat = lit('#6b4a32', { roughness: 0.45, unique: true })
    const body = box(0.36, 0.22, 0.15, caseMat, 0, 0.11, 0)
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.36, 20, 1, false, 0, Math.PI), caseMat)
    crown.rotation.z = Math.PI / 2
    crown.position.set(0, 0.22, 0)
    const grille = box(0.19, 0.15, 0.01, lit('#c9b48a', { roughness: 0.9, unique: true }), -0.06, 0.12, 0.076)
    const slats = []
    for (let i = 0; i < 4; i++) slats.push(box(0.19, 0.008, 0.012, caseMat, -0.06, 0.07 + i * 0.033, 0.079))
    const dialMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#3a2c1c') })
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.045, 24), dialMat)
    dial.position.set(0.1, 0.14, 0.0765)
    // Three bakelite knobs under the dial: power, tuning, volume. Each turns when pressed
    // (a notch shows it), and has a generous invisible disc round it as the touch target.
    const hitMat = new THREE.MeshBasicMaterial({ visible: false })
    const knobs = [['power', 0.045], ['tune', 0.1], ['volume', 0.155]].map(([id, x]) => {
      const pivot = new THREE.Group()
      pivot.position.set(x, 0.05, 0.082)
      const k = cyl(0.017, 0.019, 0.022, lit('#e8dcc0', { roughness: 0.35, unique: true }), 0, 0, 0, 16)
      k.rotation.x = Math.PI / 2
      const notch = box(0.004, 0.012, 0.004, lit('#3a2c1c', { roughness: 0.6 }), 0, 0.009, 0.011)
      const hit = new THREE.Mesh(new THREE.CircleGeometry(0.027, 12), hitMat)
      hit.position.z = 0.013
      pivot.add(k, notch, hit)
      return { id, pivot, knob: k, hit, turn: 0, shown: 0 }
    })
    // The tuning needle on the dial
    const needle = box(0.003, 0.04, 0.002, lit('#b8332a', { roughness: 0.5 }), 0, 0.016, 0)
    const needlePivot = new THREE.Group()
    needlePivot.position.set(0.1, 0.128, 0.0775)
    needlePivot.add(needle)
    let needleWant = -0.9
    const antenna = cyl(0.004, 0.004, 0.42, metal, 0.12, 0.42, -0.04, 5)
    antenna.rotation.z = -0.5
    g.add(body, crown, grille, ...slats, dial, needlePivot, ...knobs.map((k) => k.pivot), antenna)
    g.position.set(s.x, top, s.z)
    g.rotation.y = 0.7 // turned toward the resting view
    g.traverse((o) => (o.castShadow = true))
    group.add(g)

    // A warm glow that spills onto the chair and floor when it's playing
    // In front of the set and low, so it lights the floor and chair, not its own case
    const glowLight = new THREE.PointLight('#ffb35c', 0, 2.4, 2)
    glowLight.position.set(s.x + 0.35, top + 0.05, s.z + 0.45)
    group.add(glowLight)

    const off = new THREE.Color('#3a2c1c')
    const on = new THREE.Color('#ffc477').multiplyScalar(2.2)
    let level = 0
    let target = 0
    return {
      meshes: [body, crown, grille, ...slats, dial],
      position: new THREE.Vector3(s.x, top + 0.12, s.z),
      // Close-up: an arm's length in front of the set, looking at its controls
      focus: {
        position: new THREE.Vector3(s.x + Math.sin(0.7) * 0.8 + 0.03, top + 0.34, s.z + Math.cos(0.7) * 0.8),
        target: new THREE.Vector3(s.x + 0.03, top + 0.15, s.z),
      },
      /** The knobs: { id, knob (the visible mesh, glows), hit (touch target) } */
      knobs,
      /** Turn a knob a notch (visual only; the stage does the rest) */
      press(id) {
        const k = knobs.find((k) => k.id === id)
        if (k) k.turn += id === 'power' ? Math.PI * 0.5 : 0.7
      },
      /** Swing the needle to station i of n */
      setTrack(i, n) {
        needleWant = -0.9 + (1.8 * i) / Math.max(1, n - 1)
      },
      setOn(v) {
        target = v ? 1 : 0
      },
      update(t, dt) {
        const ease = 1 - Math.exp(-10 * Math.min(dt, 0.1))
        for (const k of knobs) {
          k.shown += (k.turn - k.shown) * ease
          k.pivot.rotation.z = -k.shown
        }
        needlePivot.rotation.z += (-needleWant - needlePivot.rotation.z) * ease * 0.4
        level += (target - level) * (1 - Math.exp(-4 * Math.min(dt, 0.1)))
        const flicker = 1 + Math.sin(t * 13) * 0.02 * target
        dialMat.color.copy(off).lerp(on, level * flicker)
        glowLight.intensity = 0.45 * level * flicker
      },
    }
  })()

  // Youssef's own shade
  blob(-6.9, 0.6, 0.8, 0.7, 0.55)

  // Wear and tear: stains, cracks, rust, rebar, cables, junk (wear.js)
  group.add(createWear({ floor: FLOOR, halfX: HALF_X, halfZ: HALF_Z, top: TOP, rng }).object)

  // --- Walking: where you can stand ------------------------------------------------------
  // Inside the parapet (keeping a step back from it) and out of the furniture
  const M = 0.28 // half a body's width
  const boxes = [
    [3.9, 6.9, -5.2, -2.0], // stairwell
    [0.95, 2.65, -4.25, -2.55], // tank stand
    [4.15, 6.25, 2.55, 4.65], // pigeon tower
    [-4.5, -3.9, 3.3, 3.9], // chair
    [-5.15, -4.75, 2.55, 2.95], // radio stool
    [6.95, 8, 1.8, 3.7], // AC units
    [-7.25, -6.55, 0.25, 0.95], // Youssef
    [6.6, 7.3, -1.2, -0.6], // crates
    [5.9, 6.9, 4.6, 5.4], // rubble
  ]
  const posts = [[-6.2, -5.25, 0.1], [-0.6, -5.25, 0.1], [-5.6, 5.5, 0.1], [-1.0, 5.3, 0.45], [7.2, 0.2, 0.45], [-5.3, 4.9, 0.25], [-5.9, 5.3, 0.2], [-3.0, 5.4, 0.3], [0.4, 5.4, 0.2], [-7.4, -5.2, 0.25]]
  /** Standing at the parapet (or in the gap) and facing out over it: room to lean over */
  function atWall(x, z, dirX, dirZ) {
    const ax = x + dirX * 0.7
    const az = z + dirZ * 0.7
    return Math.abs(ax) > HALF_X - 0.3 || Math.abs(az) > HALF_Z - 0.3
  }

  function canStand(x, z) {
    if (Math.abs(x) > HALF_X - 0.5 || Math.abs(z) > HALF_Z - 0.5) return false
    for (const [x0, x1, z0, z1] of boxes) if (x > x0 - M && x < x1 + M && z > z0 - M && z < z1 + M) return false
    for (const [px, pz, pr] of posts) if (Math.hypot(x - px, z - pz) < pr + M) return false
    return true
  }

  // A soft ring on the floor: follows the pointer where you could walk, pulses where you tapped
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd9a8', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending })
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 32), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.renderOrder = 2
  group.add(ring)
  let ringHover = false
  let ringPulse = 0

  const pigeons = hotspots.find((h) => h.id === 'pigeons')
  const shirtSpot = hotspots.find((h) => h.id === 'shirt')
  let swing = 0
  const lanternMeshes = []
  lantern.traverse((o) => o.isMesh && lanternMeshes.push(o))
  return {
    object: group,
    hotspots,
    radio,
    door,
    floor: FLOOR,
    bulbSpots,
    canStand,
    atWall,
    /** Floor marker: hover(point | null) while pointing, tap(point) when you set off */
    marker: {
      hover(p) {
        ringHover = !!p
        if (p && ringPulse <= 0) ring.position.set(p.x, FLOOR + 0.01, p.z)
      },
      tap(p) {
        ring.position.set(p.x, FLOOR + 0.01, p.z)
        ringPulse = 1
      },
    },
    lantern: {
      meshes: lanternMeshes,
      group: lantern,
      anchor: v(0, 0, 0),
      swing() {
        swing = 1
      },
    },
    update(t, dt = 0.016) {
      // The phone buzzes every few seconds: a tiny shiver and a glow leaking from underneath
      const buzz = (t % 6.5) < 0.9
      phone.position.x = -HALF_X + 0.02 + (buzz ? Math.sin(t * 90) * 0.004 : 0)
      phone.userData.leak.material.opacity = buzz ? 0.35 + 0.15 * Math.sin(t * 20) : 0.04
      // The fanous sways on its chain and flickers like a candle; the flag stirs
      // Floor marker: a faint ring under the pointer; a tap blooms and fades
      ringPulse = Math.max(0, ringPulse - dt * 1.2)
      ringMat.opacity += ((ringPulse > 0 ? ringPulse : ringHover ? 0.35 : 0) - ringMat.opacity) * 0.3
      ring.scale.setScalar(1 + (1 - ringPulse) * (ringPulse > 0 ? 0.8 : 0))
      // A breeze off the river, in slow gusts: the washing, the lantern and the flag answer it
      const gust = 0.5 + 0.5 * Math.sin(t * 0.37) * Math.sin(t * 0.11 + 2)
      swing = Math.max(0, swing - dt * 0.35)
      lanternPivot.rotation.z = Math.sin(t * 0.8) * (0.04 + gust * 0.04) + Math.sin(t * 3.4) * swing * 0.35
      lanternPivot.rotation.x = Math.sin(t * 0.55 + 1) * 0.03 + Math.cos(t * 3.4) * swing * 0.12
      shirtSpot.washing.forEach((w, i) => {
        w.rotation.x = -0.04 - gust * 0.12 + Math.sin(t * (1.6 + i * 0.13) + i) * (0.03 + gust * 0.05)
      })
      lanternLight.intensity = 2.2 * (0.92 + 0.08 * Math.sin(t * 9.0) * Math.sin(t * 3.1))
      pigeons.flag.rotation.y = Math.sin(t * 1.7) * 0.35
    },
  }
}
