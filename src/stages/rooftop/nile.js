import * as THREE from 'three'
import { glow } from './toon.js'

/*
 * What tells you this river is the Nile and this city is Cairo:
 *
 *   pyramids     Giza's three, tiny and hazy on the south-western horizon, one face catching
 *                the floodlights of the evening show. (They really can be seen from high
 *                roofs on a clear night; here they sit closer and a little larger than life.)
 *   restaurants  the big floating restaurants moored along the corniche: two bright decks
 *                of windows, neon along the roofline
 *   rowboats     fishermen's wooden boats near the banks, a lantern in each
 *   reeds        clumps of reed and papyrus at the water's edge
 */

// --- Pyramids: unlit two-tone silhouettes that ignore the scene fog (they carry their own haze)
function pyramid(base, height, lit, dark) {
  const h = base / 2
  const apex = [0, height, 0]
  const c = [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]]
  const pos = []
  const col = []
  for (let i = 0; i < 4; i++) {
    const a = c[i]
    const b = c[(i + 1) % 4]
    pos.push(...a, ...apex, ...b)
    // faces toward +x / -z (the city side, where the floodlights are) are the lit ones
    const tone = i === 0 || i === 1 ? lit : dark
    for (let k = 0; k < 3; k++) col.push(tone.r, tone.g, tone.b)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

function createPyramids() {
  const group = new THREE.Group()
  group.name = 'Giza pyramids'
  // transparent from the start (opacity 1), so fading them on the climb never recompiles
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, transparent: true, forceSinglePass: true })
  const lit = new THREE.Color(0.2, 0.125, 0.075) // sodium floodlight through 15 km of dust
  const dark = new THREE.Color(0.05, 0.034, 0.045)
  // Khufu, Khafre, Menkaure: a diagonal line running south-west, each a little further off
  for (const [x, z, base, height] of [[0, 0, 370, 222], [-330, 270, 345, 218], [-590, 500, 170, 104]]) {
    const m = new THREE.Mesh(pyramid(base, height, lit, dark), mat)
    m.position.set(x, 0, z)
    group.add(m)
  }
  return group
}

// --- Floating restaurants ----------------------------------------------------------------
function deckTexture(seed) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 32
  const x = c.getContext('2d')
  x.fillStyle = '#1a1512'
  x.fillRect(0, 0, 256, 32)
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 3; i < 250; i += 9) {
    const on = rnd() < 0.85
    x.fillStyle = on ? (rnd() < 0.7 ? '#ffd9a0' : '#fff1d8') : '#3a2c22'
    x.fillRect(i, 6, 6, 20)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function restaurant(seed, neon) {
  const g = new THREE.Group()
  const L = 62
  const hull = new THREE.Mesh(new THREE.BoxGeometry(13, 2.6, L), new THREE.MeshLambertMaterial({ color: '#d9d4c8' }))
  hull.position.y = 1.1
  g.add(hull)
  const tex = deckTexture(seed)
  const lit = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(1.7, 1.5, 1.25) })
  const wall = new THREE.MeshLambertMaterial({ color: '#efe8d8' })
  for (const [y, w, len] of [[4.2, 12, L - 6], [7.8, 11, L - 14]]) {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, len), [lit, lit, wall, wall, wall, wall]) // long sides glow
    deck.position.y = y
    g.add(deck)
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 1.6, 0.3, len + 1.6), wall)
    slab.position.y = y + 1.75
    g.add(slab)
  }
  // Neon along both rooflines, and a lit sign block on top
  const neonMat = glow(neon, 3)
  for (const [y, w, len] of [[6.15, 13.7, L - 4.3], [9.75, 12.7, L - 12.3]]) {
    for (const side of [-1, 1]) {
      const tube = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, len), neonMat)
      tube.position.set((side * w) / 2, y, 0)
      g.add(tube)
    }
  }
  const sign = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.2, 12), glow(neon, 2.2))
  sign.position.set(0, 11.4, 4)
  g.add(sign)
  return g
}

// --- Rowboats --------------------------------------------------------------------------
function rowboat() {
  const g = new THREE.Group()
  const wood = new THREE.MeshLambertMaterial({ color: '#6b8a7a', side: THREE.DoubleSide }) // faded green paint
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), wood)
  hull.scale.set(0.75, 0.55, 2.3)
  hull.position.y = 0.5
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.3), new THREE.MeshLambertMaterial({ color: '#5a4634' }))
  bench.position.y = 0.4
  const man = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.45, 3, 6), new THREE.MeshLambertMaterial({ color: '#2a2a30' }))
  man.position.set(0, 0.85, -0.2)
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), glow('#ffc070', 3.5))
  lamp.position.set(0, 0.75, 1.6)
  const oarMat = new THREE.MeshLambertMaterial({ color: '#5a4634' })
  for (const side of [-1, 1]) {
    const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 4), oarMat)
    oar.rotation.z = side * 1.25
    oar.position.set(side * 1.2, 0.5, -0.1)
    g.add(oar)
  }
  g.add(hull, bench, man, lamp)
  return g
}

export function createNileLife({ river, rng }) {
  const group = new THREE.Group()
  group.name = 'Nile life'
  const lights = [] // for reflections on the water

  const pyramids = createPyramids()
  pyramids.position.set(-5200, 0, 1050)
  group.add(pyramids)

  // Floating restaurants: one below us on the east bank, two across the river
  const neons = ['#ff4fa8', '#3fd8ff', '#ffb13f']
  const moorings = [[river.east - 12, -210, 0.02], [river.west + 14, 380, 0.03], [river.west + 13, -520, -0.02]]
  moorings.forEach(([x, z, r], i) => {
    const b = restaurant(11 + i * 7, neons[i])
    b.position.set(x, 0, z)
    b.rotation.y = r
    group.add(b)
    for (let k = -2; k <= 2; k++) lights.push({ x, y: 6, z: z + k * 11, color: '#ffd9a0', intensity: 0.8 })
    lights.push({ x, y: 10, z: z - 22, color: neons[i], intensity: 1 }, { x, y: 10, z: z + 22, color: neons[i], intensity: 1 })
  })

  // Rowboats near both banks
  const boats = []
  for (let i = 0; i < 6; i++) {
    const b = rowboat()
    const east = i % 2 === 0
    b.position.set(east ? river.east - 22 - rng() * 30 : river.west + 24 + rng() * 40, 0, -420 + i * 150 + rng() * 60)
    b.rotation.y = rng() * Math.PI * 2
    group.add(b)
    boats.push({ mesh: b, phase: rng() * 10 })
    lights.push({ x: b.position.x, y: 1, z: b.position.z, color: '#ffc070', intensity: 0.5 })
  }

  // Reeds at the water's edge: thin dark blades in clumps, both banks
  const blade = new THREE.ConeGeometry(0.09, 1, 3)
  blade.translate(0, 0.5, 0)
  const reedCount = 520
  const reeds = new THREE.InstancedMesh(blade, new THREE.MeshLambertMaterial({ color: '#2f4a2c' }), reedCount)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const p = new THREE.Vector3()
  const s = new THREE.Vector3()
  let clumpZ = 0
  let clumpX = 0
  for (let i = 0; i < reedCount; i++) {
    if (i % 13 === 0) {
      const east = rng() < 0.6
      clumpZ = -700 + rng() * 1400
      clumpX = east ? river.east - 1 - rng() * 4 : river.west + 1 + rng() * 4
    }
    const h = 1.6 + rng() * 2.2
    e.set((rng() - 0.5) * 0.35, rng() * 6, (rng() - 0.5) * 0.35)
    m.compose(p.set(clumpX + (rng() - 0.5) * 2.5, 0.1, clumpZ + (rng() - 0.5) * 5), q.setFromEuler(e), s.set(1, h, 1))
    reeds.setMatrixAt(i, m)
  }
  group.add(reeds)

  return {
    object: group,
    lights,
    update(t) {
      for (const b of boats) {
        b.mesh.position.y = Math.sin(t * 1.1 + b.phase) * 0.07
        b.mesh.rotation.z = Math.sin(t * 0.8 + b.phase) * 0.05
      }
    },
  }
}
