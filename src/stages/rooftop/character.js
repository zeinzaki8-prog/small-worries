import * as THREE from 'three'
import { lit, PALETTE } from './toon.js'

/**
 * Youssef, placeholder. Simple primitives at real height (1.75 m) so the layout,
 * camera and the "look up" beat can be judged. Replaced by the Quaternius rig in step 3,
 * which will expose the same API: update(dt, t), lookUp(), object.
 */
export function createCharacter() {
  const root = new THREE.Group()
  root.name = 'Youssef'

  const skin = lit(PALETTE.skin, { roughness: 0.7 })
  const shirt = lit(PALETTE.shirt, { roughness: 0.9 })
  const trousers = lit(PALETTE.trousers, { roughness: 0.9 })
  const hairMat = lit(PALETTE.hair, { roughness: 0.8 })

  const add = (geo, mat, x, y, z, parent = root) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    parent.add(m)
    return m
  }

  // Legs, torso, arms
  add(new THREE.CapsuleGeometry(0.075, 0.72, 4, 8), trousers, -0.1, 0.45, 0)
  add(new THREE.CapsuleGeometry(0.075, 0.72, 4, 8), trousers, 0.1, 0.45, 0)
  const torso = add(new THREE.CapsuleGeometry(0.19, 0.38, 4, 10), shirt, 0, 1.15, 0)
  torso.scale.z = 0.7
  const armL = add(new THREE.CapsuleGeometry(0.055, 0.55, 4, 8), shirt, -0.26, 1.12, 0.02)
  const armR = add(new THREE.CapsuleGeometry(0.055, 0.55, 4, 8), shirt, 0.26, 1.12, 0.02)
  armL.rotation.z = 0.08
  armR.rotation.z = -0.08

  // Head on a neck pivot, so it can tilt up
  const neck = new THREE.Group()
  neck.rotation.order = 'YXZ' // turn, then nod: his chin lifts the way he's facing
  neck.position.set(0, 1.47, 0)
  root.add(neck)
  add(new THREE.CylinderGeometry(0.05, 0.06, 0.1, 8), skin, 0, 0.03, 0, neck)
  const head = add(new THREE.SphereGeometry(0.115, 16, 12), skin, 0, 0.16, 0.01, neck)
  head.scale.set(0.92, 1.05, 1)
  const hair = add(new THREE.SphereGeometry(0.122, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat, 0, 0.18, -0.005, neck)
  hair.rotation.x = -0.25

  // Facing -x (the Nile). The model is built facing +z.
  root.rotation.y = -Math.PI / 2

  let lookUpT = -1 // < 0: not looking up yet
  const base = { neck: 0 }
  let glanceT = 0 // > 0 while he's looking back over his shoulder
  let glanceYaw = 0
  const meshes = []
  root.traverse((o) => o.isMesh && meshes.push(o))
  const toCam = new THREE.Vector3()

  return {
    object: root,
    meshes,
    group: root,
    anchor: new THREE.Vector3(0, 1.62, 0),
    /** A look back over his shoulder at whoever's there */
    glance(camPos) {
      root.worldToLocal(toCam.copy(camPos))
      glanceYaw = Math.sign(toCam.x || 1) * 1.15
      glanceT = 3.2
    },
    lookUp() {
      if (lookUpT >= 0) return
      base.neck = neck.rotation.x // start from wherever his head is now: no snap
      lookUpT = 0
    },
    update(dt, t) {
      glanceT = Math.max(0, glanceT - dt)
      neck.rotation.y += ((glanceT > 0 ? glanceYaw : 0) - neck.rotation.y) * (1 - Math.exp(-3.5 * dt))
      torso.rotation.y = neck.rotation.y * 0.25
      // Idle: slow breathing, a little weight shift
      torso.scale.y = 1 + Math.sin(t * 1.4) * 0.012
      root.rotation.z = Math.sin(t * 0.35) * 0.008

      if (lookUpT >= 0) {
        lookUpT = Math.min(1, lookUpT + dt / 2.2)
        const e = lookUpT < 0.5 ? 4 * lookUpT ** 3 : 1 - (-2 * lookUpT + 2) ** 3 / 2
        neck.rotation.x = THREE.MathUtils.lerp(base.neck, -0.55, e) // chin up toward the sky
      } else {
        // Before that: looking out over the river, the odd glance down at the street
        neck.rotation.x = 0.12 + Math.max(0, Math.sin(t * 0.11)) * 0.18
      }
    },
  }
}
