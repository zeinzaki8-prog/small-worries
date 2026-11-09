import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { lit } from './toon.js'

/*
 * Wear and tear: what makes a Cairo roof look lived on rather than modelled. Water stains and
 * an AC drip puddle on the tiles, rust bleeding from the tank stand, cracked and missing
 * tiles, grime streaks down the parapet, plaster fallen off to show the brick, rebar left
 * sticking up "for the next floor", sagging satellite cables, and the junk every roof keeps.
 */

function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const tex = new THREE.CanvasTexture(c)
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

// An irregular blotch: overlapping soft circles, darker in the middle, ragged at the edge
function stainTexture(rng, rgb = '0,0,0') {
  return canvasTexture(128, 128, (x) => {
    for (let i = 0; i < 26; i++) {
      const a = rng() * Math.PI * 2
      const r = rng() * 34
      const cx = 64 + Math.cos(a) * r
      const cy = 64 + Math.sin(a) * r
      const rad = 10 + rng() * 22
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad)
      g.addColorStop(0, `rgba(${rgb},0.22)`)
      g.addColorStop(1, `rgba(${rgb},0)`)
      x.fillStyle = g
      x.fillRect(0, 0, 128, 128)
    }
    // a tide line round the edge, where the water dried
    x.strokeStyle = `rgba(${rgb},0.16)`
    x.lineWidth = 1.5
    x.beginPath()
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2
      const r = 44 + Math.sin(a * 3 + rng()) * 8 + rng() * 4
      const px = 64 + Math.cos(a) * r
      const py = 64 + Math.sin(a) * r
      if (i) x.lineTo(px, py)
      else x.moveTo(px, py)
    }
    x.stroke()
  })
}

// A crack: a jagged dark line with a branch or two
function crackTexture(rng) {
  return canvasTexture(128, 128, (x) => {
    x.strokeStyle = 'rgba(20,16,12,0.85)'
    x.lineCap = 'round'
    const line = (px, py, a, len, w) => {
      x.lineWidth = w
      x.beginPath()
      x.moveTo(px, py)
      for (let i = 0; i < 10; i++) {
        a += (rng() - 0.5) * 0.9
        px += Math.cos(a) * len / 10
        py += Math.sin(a) * len / 10
        x.lineTo(px, py)
        if (rng() < 0.15 && w > 0.8) line(px, py, a + (rng() < 0.5 ? 1 : -1), len * 0.4, w * 0.6)
      }
      x.stroke()
    }
    line(6, 64 + (rng() - 0.5) * 30, 0, 120, 2)
  })
}

/** Grime for plaster walls: dark at the foot, rain streaks running down from the top */
export function grimeTexture(rng) {
  const tex = canvasTexture(512, 128, (x, w, h) => {
    x.fillStyle = '#d8ccb6'
    x.fillRect(0, 0, w, h)
    // blotchy patches of older and newer paint
    for (let i = 0; i < 40; i++) {
      const l = 180 + Math.floor((rng() - 0.5) * 40)
      x.fillStyle = `rgba(${l + 8},${l},${l - 14},0.35)`
      x.beginPath()
      x.ellipse(rng() * w, rng() * h, 10 + rng() * 40, 6 + rng() * 20, 0, 0, Math.PI * 2)
      x.fill()
    }
    // soft damp patches and broad, faint drips from the cap
    for (let i = 0; i < 26; i++) {
      const cx = rng() * w
      const cy = rng() * h * 0.7
      const rad = 14 + rng() * 40
      const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad)
      g.addColorStop(0, `rgba(70,58,44,${0.05 + rng() * 0.08})`)
      g.addColorStop(1, 'rgba(70,58,44,0)')
      x.fillStyle = g
      x.fillRect(cx - rad, cy - rad, rad * 2, rad * 2)
    }
    for (let i = 0; i < 9; i++) {
      const sx = rng() * w
      const sw = 10 + rng() * 22
      const len = h * (0.3 + rng() * 0.5)
      const g = x.createLinearGradient(0, 0, 0, len)
      g.addColorStop(0, `rgba(60,48,36,${0.06 + rng() * 0.06})`)
      g.addColorStop(1, 'rgba(60,48,36,0)')
      x.fillStyle = g
      x.beginPath()
      x.ellipse(sx, 0, sw / 2, len, 0, 0, Math.PI)
      x.fill()
    }
    // splash-back dirt along the bottom
    const foot = x.createLinearGradient(0, h, 0, h * 0.7)
    foot.addColorStop(0, 'rgba(50,40,32,0.3)')
    foot.addColorStop(1, 'rgba(50,40,32,0)')
    x.fillStyle = foot
    x.fillRect(0, 0, w, h)
  })
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 1)
  return tex
}

export function createWear({ floor, halfX, halfZ, top, rng }) {
  const group = new THREE.Group()
  group.name = 'Wear and tear'
  const v = (x, y, z) => new THREE.Vector3(x, y, z)

  // --- On the floor: stains, rust, cracks, missing tiles, the AC puddle ------------------
  const decal = (tex, x, z, w, d, opacity = 1, rot = rng() * Math.PI) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    )
    m.rotation.set(-Math.PI / 2, 0, rot)
    m.position.set(x, floor + 0.004, z)
    m.renderOrder = 1
    group.add(m)
    return m
  }
  const water = [stainTexture(rng), stainTexture(rng), stainTexture(rng)]
  for (const [x, z, s] of [[-2.2, -1.5, 2.2], [3.2, 0.8, 1.6], [-5.6, -3.4, 1.8], [0.6, 3.0, 1.3], [6.0, -0.8, 2.4], [-1.0, -4.6, 1.5]]) {
    decal(water[Math.floor(rng() * 3)], x, z, s, s * (0.7 + rng() * 0.5), 0.9)
  }
  const rust = stainTexture(rng, '120,52,18')
  for (const [dx, dz] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) decal(rust, 1.8 + dx * 1.1, -3.4 + dz * 1.1, 0.9, 0.9, 0.8)
  const crack = crackTexture(rng)
  for (const [x, z, s] of [[-3.0, 0.2, 1.4], [1.0, 1.6, 1.1], [4.0, -1.2, 1.6], [-6.4, 3.6, 1.0], [2.6, -0.4, 0.9]]) decal(crack, x, z, s, s, 0.8)
  // Two tiles gone, the grey cement bed showing, edges chipped
  const bed = lit('#5c5750', { roughness: 1 })
  for (const [x, z] of [[-1.8, 2.2], [3.0, 2.6]]) {
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.38), bed)
    hole.rotation.x = -Math.PI / 2
    hole.position.set(x, floor + 0.003, z)
    hole.receiveShadow = true
    group.add(hole)
    // the broken tile, lifted and cracked, lying beside it
    const piece = new THREE.Mesh(new RoundedBoxGeometry(0.2, 0.018, 0.17, 1, 0.004), lit('#9b9284', { roughness: 0.95 }))
    piece.position.set(x + 0.32, floor + 0.012, z + 0.1)
    piece.rotation.set(0.06, rng() * 3, 0.04)
    piece.castShadow = true
    group.add(piece)
  }
  // AC condensation drip: a dark wet patch with a glossy surface that catches the lights
  const puddle = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 24),
    new THREE.MeshStandardMaterial({ color: '#1a1714', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.72, depthWrite: false }),
  )
  puddle.rotation.x = -Math.PI / 2
  puddle.scale.set(1, 0.6, 1)
  puddle.position.set(halfX - 1.2, floor + 0.005, 2.75)
  puddle.renderOrder = 1
  group.add(puddle)
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), lit('#e8e4da', { roughness: 0.5 }))
  pipe.rotation.z = Math.PI / 2.4
  pipe.position.set(halfX - 1.0, floor + 0.32, 2.75)
  group.add(pipe)

  // --- Plaster fallen off the parapet: rough brick showing through -----------------------
  const brickTex = canvasTexture(128, 64, (x, w, h) => {
    x.fillStyle = '#6f5a4a'
    x.fillRect(0, 0, w, h)
    for (let row = 0; row < 6; row++) {
      for (let col = -1; col < 6; col++) {
        const off = row % 2 ? 12 : 0
        const l = 120 + Math.floor((rng() - 0.5) * 40)
        x.fillStyle = `rgb(${l + 30},${l - 20},${l - 40})`
        x.fillRect(col * 24 + off + 1, row * 11 + 1, 22, 9)
      }
    }
    // ragged plaster edge
    x.globalCompositeOperation = 'destination-in'
    const g = x.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2)
    g.addColorStop(0, 'rgba(0,0,0,1)')
    g.addColorStop(0.8, 'rgba(0,0,0,0.9)')
    g.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = g
    x.fillRect(0, 0, w, h)
  })
  const patchMat = new THREE.MeshStandardMaterial({ map: brickTex, transparent: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  for (const [x, y, z, ry, w] of [[2.6, 0.55, -halfZ + 0.126, 0, 0.9], [halfX - 0.126, 0.45, -1.2, -Math.PI / 2, 0.7], [-3.4, 0.62, halfZ - 0.126, Math.PI, 0.8]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.5), patchMat)
    p.position.set(x, floor + y, z)
    p.rotation.y = ry
    p.receiveShadow = true
    group.add(p)
  }

  // --- Rebar: rusted rods left for the floor that was never built --------------------------
  const rebarMat = lit('#5a3422', { roughness: 0.8, metalness: 0.5 })
  const rebar = (x, y, z, h, lean) => {
    const pts = [v(x, y, z), v(x + lean[0] * 0.3, y + h * 0.6, z + lean[1] * 0.3), v(x + lean[0], y + h, z + lean[1])]
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 6, 0.011, 5), rebarMat)
    tube.castShadow = true
    group.add(tube)
  }
  const stairTop = floor + 2.92
  for (const [x, z] of [[3.95, -2.05], [6.85, -2.05], [6.85, -5.15], [3.95, -5.15]]) {
    for (let i = 0; i < 3; i++) rebar(x + (rng() - 0.5) * 0.12, stairTop, z + (rng() - 0.5) * 0.12, 0.5 + rng() * 0.5, [(rng() - 0.5) * 0.25, (rng() - 0.5) * 0.25])
  }
  for (let i = 0; i < 4; i++) rebar(halfX - 0.05 + (rng() - 0.5) * 0.1, top + 0.08, halfZ - 0.05 + (rng() - 0.5) * 0.1, 0.4 + rng() * 0.4, [(rng() - 0.5) * 0.3, (rng() - 0.5) * 0.3])

  // --- Cables: satellite and power, sagging between things, clipped along the wall --------
  const cableMat = lit('#151414', { roughness: 0.6 })
  const cable = (a, b, sag, r = 0.008) => {
    const mid = a.clone().lerp(b, 0.5)
    mid.y -= sag
    const curve = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5).setY((a.y + mid.y) / 2 - sag * 0.15), mid, b.clone().lerp(mid, 0.5).setY((b.y + mid.y) / 2 - sag * 0.15), b])
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, r, 4), cableMat)
    tube.castShadow = true
    group.add(tube)
  }
  // through a list of points (a gentle curve through each)
  const run = (pts, r = 0.009) => {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, r, 4), cableMat)
    tube.castShadow = true
    group.add(tube)
  }
  // up with the string lights: stairwell corner to the pole, then down to the dish by the wall
  cable(v(3.9, floor + 2.75, -2.0), v(-5.6, floor + 2.95, 5.5), 0.55)
  run([v(-5.6, floor + 2.9, 5.5), v(-3.6, floor + 2.1, 5.62), v(-1.6, floor + 1.15, 5.6), v(-1.0, floor + 0.85, 5.3)])
  // from the antenna over the east parapet and down the outside of the building
  run([v(6.3, floor + 3.5, -4.5), v(7.4, floor + 2.0, -4.6), v(halfX + 0.02, top + 0.1, -4.6), v(halfX + 0.2, floor - 1, -4.6), v(halfX + 0.22, floor - 4, -4.5)], 0.01)
  run([v(6.9, floor + 2.4, -3.0), v(7.5, floor + 1.7, -1.0), v(halfX + 0.02, top + 0.1, 1.0), v(halfX + 0.2, floor - 1, 1.1), v(halfX + 0.25, floor - 4, 1.2)], 0.01)
  // a cable run along the floor by the south wall, coiled at one end
  cable(v(-6.5, floor + 0.01, halfZ - 0.2), v(0.5, floor + 0.01, halfZ - 0.2), 0.0, 0.007)
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.008, 4, 20), cableMat)
  coil.rotation.x = Math.PI / 2
  coil.position.set(0.7, floor + 0.01, halfZ - 0.3)
  group.add(coil)

  // --- Junk: a crate, a bucket, an old tyre against the wall, bottles, rubble ------------
  const junk = (mesh, x, y, z, rot = [0, 0, 0]) => {
    mesh.position.set(x, floor + y, z)
    mesh.rotation.set(...rot)
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }
  junk(new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.36, 2, 0.02), lit('#2f6aa8', { roughness: 0.5 })), 6.9, 0.15, -0.9, [0, 0.3, 0])
  junk(new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.36, 2, 0.02), lit('#c9a33a', { roughness: 0.5 })), 6.95, 0.45, -0.95, [0, -0.15, 0.04])
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.28, 16, 1, true), lit('#b8402e', { roughness: 0.5, side: THREE.DoubleSide }))
  junk(bucket, -0.2, 0.14, -5.45)
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.1, 8, 20), lit('#1b1b1b', { roughness: 0.9 }))
  junk(tyre, 1.6, 0.36, halfZ - 0.25, [0.15, 0, 0])
  const bottleMat = lit('#5a8a6a', { roughness: 0.15, transparent: true, opacity: 0.6 })
  for (const [x, z, lie] of [[-6.8, -5.4, 0], [-6.6, -5.45, 1], [2.3, 5.5, 1]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 10), bottleMat)
    junk(b, x, lie ? 0.035 : 0.12, z, lie ? [Math.PI / 2, 0, rng() * 3] : [0, 0, 0])
  }
  const rubbleMat = lit('#8a7f72', { roughness: 1 })
  const brickMat = lit('#9a5b45', { roughness: 0.95 })
  for (let i = 0; i < 14; i++) {
    const s = 0.05 + rng() * 0.09
    const piece = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), i % 3 ? rubbleMat : brickMat)
    piece.scale.y = 0.6
    junk(piece, 6.4 + (rng() - 0.5) * 0.9, s * 0.5, 4.95 + (rng() - 0.5) * 0.7, [rng() * 3, rng() * 3, rng() * 3])
  }

  return { object: group, puddle }
}
