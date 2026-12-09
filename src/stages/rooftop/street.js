import * as THREE from 'three'
import { lit, glow } from './toon.js'
import { prefs } from '../../prefs.js'

/*
 * Street life on the pavement below the roof, the bit of Cairo you'd hear before you saw it:
 *
 *   cart      a hand-painted hummus el-sham cart (hot chickpeas in their broth, lemon, cumin,
 *             chilli): red and yellow panels lettered in Ruqaa, spoked wheels, a steaming
 *             steel pot, a glowing marbled sign box and one bare bulb. Its vendor and two
 *             customers stand round it.
 *   erq soos  the liquorice seller: a big glass jug of it on his chest, the silver spout over
 *             his shoulder, brass cups clacking in his hand. He walks the pavement, and now
 *             and then (or when you click him) turns, bows and pours from over his shoulder.
 *
 * Both are seen from 25 m up and 30-40 m away, so they're built for silhouette and colour
 * rather than close detail. Each has its own materials, so the hover glow lights only it.
 */

const PAVEMENT_Y = 0.32 // corniche.js: the pavement in front of the buildings
// On the paved frontage, in front of the gap in the parapet: the wall hides the ground this
// close to the building, but through the gap (where Youssef stands) you look right down on them
const CART_AT = new THREE.Vector3(-24, PAVEMENT_Y, 3)
const WALK_X = -27.5 // the seller's line along the frontage
const WALK_Z = [-30, 30] // and how far he goes each way
// A touch over life size: from 25 m up, real size reads as tiny
const SCALE = 1.25

const RUQAA = '"Aref Ruqaa", "Reem Kufi", "Noto Kufi Arabic", "Segoe UI", Tahoma, serif'

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  const paint = () => {
    draw(c.getContext('2d'), w, h)
    tex.needsUpdate = true
  }
  paint()
  return { tex, paint }
}

/** A material factory whose materials belong to one object only (for its hover glow) */
function materials() {
  const made = new Map()
  return (color, opts = {}) => {
    const key = color + JSON.stringify(opts)
    if (!made.has(key)) made.set(key, lit(color, { ...opts, unique: true }))
    return made.get(key)
  }
}

// --- Painted panels ------------------------------------------------------------------------
function lettered(x, text, cx, cy, size, fill, maxW) {
  x.save()
  x.direction = 'rtl'
  x.textAlign = 'center'
  x.textBaseline = 'middle'
  x.font = `700 ${size}px ${RUQAA}`
  const w = x.measureText(text).width
  if (w > maxW) x.font = `700 ${Math.floor((size * maxW) / w)}px ${RUQAA}`
  x.lineWidth = size * 0.08
  x.strokeStyle = 'rgba(0,0,0,0.35)'
  x.strokeText(text, cx, cy)
  x.fillStyle = fill
  x.fillText(text, cx, cy)
  x.restore()
}

function panel(x, px, py, pw, ph, bg, text, ink) {
  x.fillStyle = bg
  x.fillRect(px, py, pw, ph)
  x.strokeStyle = 'rgba(255,255,255,0.9)'
  x.lineWidth = 4
  x.strokeRect(px + 9, py + 9, pw - 18, ph - 18)
  // little painted flowers in the corners
  for (const [fx, fy] of [[px + 24, py + 24], [px + pw - 24, py + 24], [px + 24, py + ph - 24], [px + pw - 24, py + ph - 24]]) {
    x.fillStyle = '#ffffff'
    for (let k = 0; k < 5; k++) {
      x.beginPath()
      x.arc(fx + Math.cos((k * Math.PI * 2) / 5) * 6, fy + Math.sin((k * Math.PI * 2) / 5) * 6, 3.5, 0, Math.PI * 2)
      x.fill()
    }
    x.fillStyle = '#f2c230'
    x.beginPath()
    x.arc(fx, fy, 3, 0, Math.PI * 2)
    x.fill()
  }
  lettered(x, text, px + pw / 2, py + ph / 2 + 4, ph * 0.42, ink, pw - 60)
}

function frame(x, w, h) {
  x.fillStyle = '#1d6a3a' // the green frame
  x.fillRect(0, 0, w, h)
  // a band of painted scallops along the top and bottom
  for (const y of [0, h - 16]) {
    for (let i = 0; i < w; i += 20) {
      x.fillStyle = i % 40 ? '#f2c230' : '#ffffff'
      x.beginPath()
      x.arc(i + 10, y + 8, 7, 0, Math.PI * 2)
      x.fill()
    }
  }
}

function frontPanels() {
  return canvasTexture(1024, 350, (x, w, h) => {
    frame(x, w, h)
    const top = 24
    const ph = h - 48
    panel(x, 20, top, 300, ph, '#c8202a', 'الحمد لله', '#ffffff')
    panel(x, 336, top, 352, ph, '#f2c230', 'حمص الشام', '#c8202a')
    panel(x, 704, top, 300, ph, '#c8202a', 'صلي على النبي', '#ffffff')
  })
}

function sidePanel() {
  return canvasTexture(470, 350, (x, w, h) => {
    frame(x, w, h)
    panel(x, 20, 24, w - 40, h - 48, '#c8202a', 'بالهنا والشفا', '#ffffff')
  })
}

// The glass sign box on top: marbled colour behind the name, lit from inside
function marbledSign() {
  let s = 5
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const marble = document.createElement('canvas')
  marble.width = 512
  marble.height = 220
  const m = marble.getContext('2d')
  m.fillStyle = '#efe2bf'
  m.fillRect(0, 0, 512, 220)
  for (let i = 0; i < 70; i++) {
    m.strokeStyle = ['#c8202a', '#1d6a3a', '#2a4f9a', '#d9a63a', '#7a1f2a'][Math.floor(r() * 5)]
    m.globalAlpha = 0.25 + r() * 0.4
    m.lineWidth = 2 + r() * 12
    m.beginPath()
    const y = r() * 220
    m.moveTo(-20, y)
    m.bezierCurveTo(130, y + (r() - 0.5) * 160, 380, y + (r() - 0.5) * 160, 532, y + (r() - 0.5) * 60)
    m.stroke()
  }
  m.globalAlpha = 1
  return canvasTexture(512, 220, (x, w, h) => {
    x.drawImage(marble, 0, 0)
    x.fillStyle = 'rgba(255,255,255,0.35)'
    x.fillRect(w * 0.12, h * 0.2, w * 0.76, h * 0.6)
    lettered(x, 'حمص الشام', w / 2, h / 2 + 4, 104, '#c8202a', w * 0.7)
    x.strokeStyle = '#d9d9d9'
    x.lineWidth = 8
    x.strokeRect(4, 4, w - 8, h - 8)
  })
}

function steamTexture() {
  return canvasTexture(64, 64, (x) => {
    const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,0.9)')
    g.addColorStop(0.5, 'rgba(255,255,255,0.3)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 64, 64)
  }).tex
}

// --- People --------------------------------------------------------------------------------
/**
 * A person at real height (about 1.72 m) from simple shapes, built facing +z. The upper body
 * hangs off a hip pivot so they can bow; arms and legs swing from shoulder and hip pivots.
 */
function person(mat, { skin, shirt, trousers, shoes, robe, cap, capColor = '#f4f1ea', wideLegs = false, height = 1 }) {
  const root = new THREE.Group()
  const meshes = []
  const add = (geo, m, x, y, z, parent) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  const body = new THREE.Group() // everything, scaled to this person's height
  body.scale.setScalar(height)
  root.add(body)

  const legs = [-1, 1].map((side) => {
    const hip = new THREE.Group()
    hip.position.set(side * 0.1, 0.9, 0)
    body.add(hip)
    add(new THREE.CapsuleGeometry(wideLegs ? 0.12 : 0.075, wideLegs ? 0.62 : 0.72, 4, 8), mat(trousers), 0, -0.44, 0, hip)
    add(new THREE.BoxGeometry(0.11, 0.09, 0.24), mat(shoes), 0, -0.86, 0.04, hip)
    return hip
  })
  if (robe) {
    // a galabeya: one long fall of cloth from the shoulders to the ankles
    const g = add(new THREE.CylinderGeometry(0.2, 0.3, 1.28, 12, 1, true), mat(robe, { side: THREE.DoubleSide }), 0, 0.78, 0, body)
    g.scale.z = 0.8
  }

  const upper = new THREE.Group()
  upper.position.y = 0.9
  body.add(upper)
  const torso = add(new THREE.CapsuleGeometry(0.19, 0.36, 4, 10), mat(robe ?? shirt), 0, 0.26, 0, upper)
  torso.scale.z = 0.72
  const arms = [-1, 1].map((side) => {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 0.26, 0.5, 0)
    upper.add(shoulder)
    add(new THREE.CapsuleGeometry(0.055, 0.5, 4, 8), mat(robe ?? shirt), 0, -0.27, 0, shoulder)
    const hand = add(new THREE.SphereGeometry(0.05, 8, 6), mat(skin), 0, -0.58, 0.01, shoulder)
    return { shoulder, hand }
  })
  const neck = new THREE.Group()
  neck.position.y = 0.57
  upper.add(neck)
  add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), mat(skin), 0, 0.03, 0, neck)
  const head = add(new THREE.SphereGeometry(0.112, 14, 10), mat(skin), 0, 0.16, 0.01, neck)
  head.scale.set(0.92, 1.05, 1)
  add(new THREE.SphereGeometry(0.118, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), mat('#1c1612'), 0, 0.18, -0.01, neck) // hair
  if (cap === 'taqiyah') add(new THREE.SphereGeometry(0.122, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), mat(capColor), 0, 0.2, 0, neck)
  if (cap === 'imma') {
    // a scarf wound into a turban
    const t = add(new THREE.TorusGeometry(0.1, 0.045, 6, 14), mat(capColor), 0, 0.25, 0, neck)
    t.rotation.x = Math.PI / 2
    add(new THREE.SphereGeometry(0.1, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), mat(capColor), 0, 0.25, 0, neck)
  }
  return { root, body, upper, legs, arms, neck, meshes }
}

/** Swing arms and legs: phase in radians, amount 0 (standing) to 1 (striding) */
function stride(p, phase, amount) {
  const s = Math.sin(phase) * 0.42 * amount
  p.legs[0].rotation.x = s
  p.legs[1].rotation.x = -s
  p.body.position.y = Math.abs(Math.cos(phase)) * 0.025 * amount
}

// --- The cart --------------------------------------------------------------------------------
function createCart() {
  const mat = materials()
  const g = new THREE.Group()
  g.name = 'Hummus el-sham cart'
  const meshes = []
  const add = (geo, m, x, y, z, parent = g) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  const textures = [frontPanels(), sidePanel(), marbledSign()]
  const [front, side, sign] = textures

  // Built with its length along x and the customers' side at +z; turned to the kerb below.
  const red = mat('#b3282a', { roughness: 0.6 })
  const steel = mat('#c9cdd2', { roughness: 0.3, metalness: 0.85 })
  const potSteel = mat('#7d848c', { roughness: 0.38, metalness: 0.8 }) // darker, so the pot reads round
  const green = mat('#1d6a3a', { roughness: 0.7 })

  // Wheels: big ones at the back, small at the front, painted red with spokes
  for (const [wx, r] of [[-0.62, 0.42], [0.72, 0.32]]) {
    for (const wz of [-0.57, 0.57]) {
      const wheel = new THREE.Group()
      wheel.position.set(wx, r, wz)
      g.add(wheel)
      add(new THREE.TorusGeometry(r - 0.03, 0.035, 6, 20), red, 0, 0, 0, wheel)
      for (let k = 0; k < 4; k++) {
        const spoke = add(new THREE.BoxGeometry(0.03, (r - 0.03) * 2, 0.025), red, 0, 0, 0, wheel)
        spoke.rotation.z = (k * Math.PI) / 4
      }
      const hub = add(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 10), mat('#3a2a20'), 0, 0, 0, wheel)
      hub.rotation.x = Math.PI / 2
    }
    const axle = add(new THREE.CylinderGeometry(0.025, 0.025, 1.14, 6), mat('#3a2a20'), wx, r, 0)
    axle.rotation.x = Math.PI / 2
  }
  // Chassis and the painted body
  add(new THREE.BoxGeometry(2.3, 0.07, 1.04), green, 0, 0.58, 0)
  const paint = (tex) => lit('#ffffff', { roughness: 0.75, map: tex, unique: true })
  const sideMat = paint(side.tex)
  const frontMat = paint(front.tex)
  add(new THREE.BoxGeometry(2.2, 0.72, 1.0), [sideMat, sideMat, green, green, frontMat, frontMat], 0, 0.98, 0)
  // Counter: a steel top with a lip
  add(new THREE.BoxGeometry(2.34, 0.05, 1.1), steel, 0, 1.365, 0)
  // Handles to push it by
  for (const hz of [-0.42, 0.42]) {
    const h = add(new THREE.CylinderGeometry(0.025, 0.025, 0.6, 6), green, 1.38, 0.95, hz)
    h.rotation.z = Math.PI / 2 + 0.35
  }

  // The pot of hummus el-sham, its lid and ladle, steam rising
  add(new THREE.CylinderGeometry(0.27, 0.25, 0.44, 18), potSteel, -0.55, 1.61, -0.08)
  for (const hz of [-0.37, 0.21]) add(new THREE.TorusGeometry(0.05, 0.012, 4, 10), potSteel, -0.55, 1.74, hz) // handles
  const lid = add(new THREE.SphereGeometry(0.27, 18, 6, 0, Math.PI * 2, 0, Math.PI * 0.18), potSteel, -0.55, 1.75, -0.08)
  lid.scale.y = 1.4
  add(new THREE.SphereGeometry(0.03, 8, 6), mat('#1c1612'), -0.55, 1.86, -0.08)
  const ladle = add(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 6), steel, -0.36, 1.92, -0.05)
  ladle.rotation.z = -0.55

  // The marbled sign box, lit from inside so it carries at night
  const signMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: sign.tex, emissive: '#ffffff', emissiveMap: sign.tex, emissiveIntensity: 0.55, roughness: 0.35 })
  const glassSide = mat('#e6dcc0', { roughness: 0.3, emissive: '#6a5a3a' })
  add(new THREE.BoxGeometry(1.05, 0.46, 0.62), [glassSide, glassSide, steel, steel, signMat, signMat], 0.48, 1.62, -0.08)
  // Bowls on top of it: lemons, green chillies, cumin
  const bowls = [[0.16, '#f1cf2a'], [0.48, '#4f9a3a'], [0.8, '#8a5a2a']]
  for (const [bx, color] of bowls) {
    add(new THREE.CylinderGeometry(0.13, 0.09, 0.07, 14), steel, bx, 1.885, -0.08)
    for (let k = 0; k < 4; k++) add(new THREE.SphereGeometry(0.045, 8, 6), mat(color, { roughness: 0.5 }), bx + Math.cos(k * 1.6) * 0.06, 1.93, -0.08 + Math.sin(k * 1.6) * 0.06)
  }
  // A row of glasses waiting on the counter's front edge
  const cupMat = mat('#efe6d0', { roughness: 0.2, transparent: true, opacity: 0.7 })
  for (let k = 0; k < 6; k++) add(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 10), cupMat, -0.95 + k * 0.13, 1.435, 0.43)

  // One bare bulb on a bent pole: the only real light down on the street
  const iron = mat('#2a2a2a')
  const rod = (from, to, r) => {
    const m = add(new THREE.CylinderGeometry(r, r, from.distanceTo(to), 6), iron, 0, 0, 0)
    m.position.copy(from).add(to).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())
  }
  const foot = new THREE.Vector3(-1.05, 1.39, -0.42)
  const top = new THREE.Vector3(-1.05, 2.68, -0.42)
  const over = new THREE.Vector3(-0.5, 2.68, -0.12)
  rod(foot, top, 0.02) // the pole
  rod(top, over, 0.015) // the arm
  rod(over, new THREE.Vector3(-0.5, 2.56, -0.12), 0.006) // the flex down to the bulb
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), glow('#ffd9a0', 6))
  bulb.position.set(-0.5, 2.5, -0.12)
  g.add(bulb)
  const light = new THREE.PointLight('#ffb36b', 7, 11, 2)
  light.position.copy(bulb.position).y -= 0.08
  g.add(light)

  const tex = steamTexture()
  const puffs = Array.from({ length: 8 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#fff3e2', transparent: true, opacity: 0, depthWrite: false }))
    g.add(s)
    return { s, offset: i / 8 }
  })

  // The vendor behind the counter, and two customers on the pavement side
  const vendor = person(mat, { skin: '#8a5a3c', shirt: '#d8d2c4', trousers: '#2a2a30', shoes: '#1a1a1a', cap: 'taqiyah' })
  vendor.root.position.set(-0.4, 0, -0.85)
  const sipper = person(mat, { skin: '#9a6a48', shirt: '#4a5a7a', trousers: '#2c3a5a', shoes: '#3a2a20', height: 0.98 })
  sipper.root.position.set(0.35, 0, 0.98)
  sipper.root.rotation.y = Math.PI - 0.2
  const elder = person(mat, { skin: '#7a4e32', robe: '#5a4a3a', trousers: '#3a2e24', shoes: '#2a1e16', cap: 'imma', capColor: '#e8e4da' })
  elder.root.position.set(-0.75, 0, 1.0)
  elder.root.rotation.y = Math.PI + 0.25
  // the sipper's cup
  add(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 8), cupMat, 0, -0.62, 0.04, sipper.arms[1].shoulder)
  for (const p of [vendor, sipper, elder]) {
    g.add(p.root)
    meshes.push(...p.meshes)
  }
  elder.arms[0].shoulder.rotation.x = -0.5 // his hand on the counter

  let serving = 0 // > 0 while the vendor ladles a cup
  let sip = 0

  return {
    object: g,
    meshes,
    textures,
    light,
    /** Ladle a cup: steam billows as the lid comes off */
    serve() {
      serving = 1
    },
    update(t, dt) {
      serving = Math.max(0, serving - dt * 0.35)
      const busy = Math.sin(Math.PI * Math.min(1, serving * 1.2))
      lid.position.y = 1.75 + busy * 0.12
      lid.rotation.z = busy * 0.5
      // the vendor's right arm ladles; otherwise he leans on the counter
      vendor.arms[1].shoulder.rotation.x = -0.9 - busy * Math.abs(Math.sin(t * 5)) * 0.6
      vendor.arms[0].shoulder.rotation.x = -0.7
      vendor.neck.rotation.y = Math.sin(t * 0.3) * 0.4
      // the customer lifts his cup now and then
      sip = (t * 0.12) % 1
      const lift = Math.max(0, Math.sin(sip * Math.PI * 2)) ** 2
      sipper.arms[1].shoulder.rotation.x = -0.5 - lift * 1.6
      sipper.neck.rotation.x = -lift * 0.25
      elder.neck.rotation.y = Math.sin(t * 0.21 + 1) * 0.3
      for (const p of [vendor, sipper, elder]) p.body.position.y = Math.sin(t * 1.3 + p.root.position.x) * 0.004
      // steam
      const rate = prefs.reduceMotion ? 0.1 : 0.22
      for (const { s, offset } of puffs) {
        const k = (t * rate + offset) % 1
        s.position.set(-0.55 + Math.sin(t * 0.8 + offset * 9) * 0.1 * k, 1.85 + k * (0.9 + busy * 0.6), -0.08 + Math.cos(t * 0.6 + offset * 7) * 0.08 * k)
        s.scale.setScalar(0.25 + k * (0.7 + busy * 0.5))
        s.material.opacity = Math.sin(Math.PI * k) * (0.2 + busy * 0.25)
      }
      light.intensity = 7 * (0.96 + Math.sin(t * 13) * 0.02 + Math.sin(t * 2.1) * 0.02) // a cheap bulb on a car battery
    },
  }
}

// --- The liquorice seller -----------------------------------------------------------------------
function createErqSoos() {
  const mat = materials()
  const p = person(mat, { skin: '#8a5634', shirt: '#cdbfa4', trousers: '#34477e', shoes: '#e8b62a', cap: 'taqiyah', wideLegs: true })
  p.root.name = 'Erq soos seller'
  const meshes = p.meshes
  const add = (geo, m, x, y, z, parent) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  const brass = mat('#c9a14a', { roughness: 0.3, metalness: 0.9 })
  const silver = mat('#dfe3e8', { roughness: 0.22, metalness: 0.9 })

  // A leather apron-pouch and the strap that holds the jug
  add(new THREE.BoxGeometry(0.36, 0.3, 0.06), mat('#6a5a2a', { roughness: 0.8 }), 0, 0.02, 0.15, p.upper)
  const strap = add(new THREE.TorusGeometry(0.2, 0.018, 5, 20), mat('#3a2a1c'), 0, 0.22, 0.02, p.upper)
  strap.rotation.x = Math.PI / 2
  strap.scale.y = 0.72 // hugs the chest (the torus' y becomes depth once it's laid flat)

  // The glass jug on his chest, two-thirds full of dark amber liquorice
  const jug = new THREE.Group()
  jug.position.set(0.04, 0.05, 0.3)
  jug.rotation.z = -0.15
  p.upper.add(jug)
  const profile = [[0.01, 0], [0.12, 0.01], [0.2, 0.1], [0.215, 0.2], [0.19, 0.3], [0.12, 0.38], [0.055, 0.43], [0.05, 0.48]]
  add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 18), mat('#d6ecf2', { roughness: 0.05, transparent: true, opacity: 0.18 }), 0, 0, 0, jug)
  const liquid = profile.slice(0, 5).map(([r, y]) => new THREE.Vector2(Math.max(0.005, r - 0.012), Math.min(y, 0.27)))
  add(new THREE.LatheGeometry(liquid, 18), mat('#5a2a0a', { roughness: 0.25, emissive: '#6a2c08', emissiveIntensity: 0.6 }), 0, 0.005, 0, jug)
  add(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 12), silver, 0, 0.48, 0, jug) // the silver collar
  add(new THREE.TorusGeometry(0.205, 0.012, 5, 22), silver, 0, 0.2, 0, jug).rotation.x = Math.PI / 2 // its chain band
  // A rolled red-and-white cloth tucked by the collar
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.28, 10), mat('#d24a4a'), 0.13, 0.5, -0.05, jug).rotation.z = 0.5

  // The spout: up from the collar, over his left shoulder, the nozzle reaching forward
  const spoutPath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.04, 0.55, 0.3),
    new THREE.Vector3(-0.08, 0.66, 0.2),
    new THREE.Vector3(-0.2, 0.74, 0.04),
    new THREE.Vector3(-0.27, 0.76, 0.2),
    new THREE.Vector3(-0.3, 0.72, 0.42),
  ])
  add(new THREE.TubeGeometry(spoutPath, 20, 0.022, 6), silver, 0, 0, 0, p.upper)
  const nozzle = add(new THREE.ConeGeometry(0.035, 0.12, 8), silver, -0.3, 0.71, 0.46, p.upper)
  nozzle.rotation.x = Math.PI / 2 + 0.25
  const tip = new THREE.Object3D()
  tip.position.set(-0.3, 0.7, 0.53)
  p.upper.add(tip)

  // Brass cups: a stack at his belt, and a pair in his right hand that he clacks together
  for (let k = 0; k < 3; k++) add(new THREE.CylinderGeometry(0.04, 0.034, 0.08, 10), brass, 0.21, -0.02 + k * 0.035, 0.12, p.upper)
  const hand = p.arms[1].shoulder
  const cymbalA = add(new THREE.CylinderGeometry(0.04, 0.034, 0.08, 10), brass, 0, -0.6, 0.06, hand)
  const cymbalB = add(new THREE.CylinderGeometry(0.04, 0.034, 0.08, 10), brass, 0, -0.6, 0.06, hand)
  // the cup he pours into, in his left hand
  add(new THREE.CylinderGeometry(0.04, 0.034, 0.08, 10), brass, 0, -0.62, 0.05, p.arms[0].shoulder)
  const cupTop = new THREE.Object3D()
  cupTop.position.set(0, -0.58, 0.05)
  p.arms[0].shoulder.add(cupTop)

  // The pour: a thin amber stream from the nozzle into the cup
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.006, 1, 5), glow('#9a5418', 1.4))
  stream.visible = false

  // Walking up and down the pavement; now and then he turns to the street, bows and pours
  let z = -10
  let dir = 1
  let yaw = 0
  let phase = 0
  let state = 'walk' // walk | turn | pour
  let stateT = 0
  let pourT = 0
  let nextPour = 14
  const _a = new THREE.Vector3()
  const _b = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)

  function startPour() {
    if (state === 'pour') return
    state = 'pour'
    pourT = 0
  }

  p.root.position.set(WALK_X, PAVEMENT_Y, z)

  return {
    object: p.root,
    stream,
    meshes,
    /** Stop, turn to the street and pour a cup */
    pour: startPour,
    update(t, dt) {
      const walkYaw = dir > 0 ? 0 : Math.PI
      let target = walkYaw
      let amount = 0
      if (state === 'walk') {
        z += dir * 1.05 * dt
        amount = 1
        nextPour -= dt
        if (z > WALK_Z[1] || z < WALK_Z[0]) {
          z = THREE.MathUtils.clamp(z, WALK_Z[0], WALK_Z[1])
          dir = -dir
          state = 'turn'
          stateT = 0
        } else if (nextPour <= 0) {
          nextPour = 18 + Math.random() * 16
          startPour()
        }
      } else if (state === 'turn') {
        stateT += dt
        target = dir > 0 ? 0 : Math.PI
        if (stateT > 1.2) state = 'walk'
      }
      let bow = 0
      let pouring = false
      if (state === 'pour') {
        pourT += dt
        // he stops where he is, side-on to the roof, so the bow reads from up there:
        // pause (0-0.8 s), bow and pour (0.8-3.4 s), straighten (3.4-4.2 s)
        bow = THREE.MathUtils.smoothstep(pourT, 0.8, 1.5) * (1 - THREE.MathUtils.smoothstep(pourT, 3.4, 4.2))
        pouring = pourT > 1.4 && pourT < 3.4
        if (pourT > 4.6) state = 'walk'
      }
      // turn smoothly the short way round
      let d = target - yaw
      d = Math.atan2(Math.sin(d), Math.cos(d))
      yaw += d * Math.min(1, dt * 4)
      p.root.rotation.y = yaw
      p.root.position.z = z

      phase += dt * 6.2 * amount
      stride(p, phase, amount)
      // arms: a natural swing while walking; the clacking hand up by his chest
      p.arms[0].shoulder.rotation.x = -Math.sin(phase) * 0.35 * amount - bow * 0.9
      p.arms[1].shoulder.rotation.x = -0.75 + bow * 0.3
      p.arms[1].shoulder.rotation.z = 0.25
      const clack = state === 'pour' ? 0 : Math.abs(Math.sin(t * 9))
      cymbalA.position.y = -0.6 + clack * 0.05
      cymbalB.position.y = -0.6 - clack * 0.05
      p.upper.rotation.x = bow * 0.95
      p.neck.rotation.x = -bow * 0.5

      stream.visible = pouring
      if (pouring) {
        p.root.updateMatrixWorld(true)
        tip.getWorldPosition(_a)
        cupTop.getWorldPosition(_b)
        const len = _a.distanceTo(_b)
        stream.position.copy(_a).add(_b).multiplyScalar(0.5)
        stream.scale.set(1, len, 1)
        stream.quaternion.setFromUnitVectors(up, _b.sub(_a).normalize())
      }
    },
  }
}

export function createStreetLife() {
  const group = new THREE.Group()
  group.name = 'Street life'
  let lit = true
  const cart = createCart()
  cart.object.position.copy(CART_AT)
  cart.object.rotation.y = Math.PI / 2 // its length along the street, customers on the building side
  cart.object.scale.setScalar(SCALE)
  const seller = createErqSoos()
  seller.object.scale.setScalar(SCALE)
  // The bulb's pool of light on the tiles (the paving is painted, not lit, so it's a decal)
  const poolTex = canvasTexture(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,180,105,0.75)')
    g.addColorStop(0.35, 'rgba(255,160,85,0.3)')
    g.addColorStop(0.7, 'rgba(255,150,70,0.08)')
    g.addColorStop(1, 'rgba(255,150,70,0)')
    x.fillStyle = g
    x.fillRect(0, 0, 128, 128)
  }).tex
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(9, 9),
    new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
  )
  pool.rotation.x = -Math.PI / 2
  pool.position.set(CART_AT.x, PAVEMENT_Y + 0.02, CART_AT.z)
  group.add(cart.object, seller.object, seller.stream, pool)

  // Repaint the lettering once the Ruqaa font has arrived (falls back to system Arabic)
  if (document.fonts?.load) {
    Promise.race([document.fonts.load(`700 64px "Aref Ruqaa"`, 'حمص الشام'), new Promise((r) => setTimeout(r, 3000))])
      .then(() => cart.textures.forEach((t) => t.paint()))
      .catch(() => {})
  }

  return {
    object: group,
    cart,
    seller,
    update(t, dt) {
      cart.update(t, dt)
      seller.update(t, dt)
      if (!lit) cart.light.intensity = 0
    },
    /** The cart's bulb lights the street (true) or rests (false, while flying high) */
    setLit(on) {
      lit = on
      if (!on) cart.light.intensity = 0 // (update() stops running once the cart is a speck)
    },
    /** For hotspots.js: they answer when touched, like the cat and the tea */
    extras: [
      {
        id: 'hummus-cart', label: 'The hummus el-sham cart', meshes: cart.meshes, group: cart.object, anchor: new THREE.Vector3(0, 2.4, 0),
        lines: [
          'Hummus el-sham: hot chickpeas in their broth, with lemon, cumin and chilli.',
          'A glass of it on a cold night warms your hands before it warms you.',
          '“Bel hana wel shefa,” he says with every cup. Enjoy it, in good health.',
        ],
        onClick: () => cart.serve(),
      },
      {
        id: 'erq-soos', label: 'The liquorice seller', meshes: seller.meshes, group: seller.object, anchor: new THREE.Vector3(0, 2.0, 0),
        lines: [
          'Erq soos: cold liquorice, carried in the glass jug on his chest.',
          'You hear him before you see him: the clack of his brass cups.',
          'He bows and pours from over his shoulder, and never spills a drop.',
        ],
        onClick: () => seller.pour(),
      },
    ],
  }
}
