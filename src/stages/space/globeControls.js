import * as THREE from 'three'

const MAX_PITCH = 0.9 // radians the user can tilt the globe toward/away from themselves
const INERTIA_DECAY = 2.5 // higher = spin stops sooner after release
const RETURN_DELAY = 3 // seconds idle before the tilt eases back to the resting shot
const RETURN_RATE = 0.6

/**
 * "Hold it and turn it": drag the globe to spin (left/right) and tilt (up/down).
 * Rotation is scaled by the globe's on-screen radius so the spot you grab stays
 * under the pointer. Momentum on release; auto-spin resumes once it settles.
 */
export function createGlobeControls({ canvas, camera, earth }) {
  const raycaster = new THREE.Raycaster()
  const sphere = new THREE.Sphere(new THREE.Vector3(), earth.radius)
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()

  let dragging = false
  let enabled = true
  let pointerId = null
  let lastX = 0
  let lastY = 0
  let lastMoveTime = 0
  let spinVelocity = 0 // rad/s
  let pitchVelocity = 0
  let idle = RETURN_DELAY

  canvas.style.touchAction = 'none'

  function overGlobe(e) {
    const rect = canvas.getBoundingClientRect()
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    return raycaster.ray.intersectSphere(sphere, hit) !== null
  }

  // Pixels -> radians: one globe-radius of drag on screen = one radian of turn
  function radiansPerPixel() {
    const dist = camera.position.length()
    const fov = THREE.MathUtils.degToRad(camera.fov)
    const radiusPx = (earth.radius / dist / Math.tan(fov / 2)) * (canvas.clientHeight / 2)
    return 1 / Math.max(radiusPx, 1)
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!enabled || dragging || !overGlobe(e)) return
    dragging = true
    pointerId = e.pointerId
    canvas.setPointerCapture(pointerId)
    lastX = e.clientX
    lastY = e.clientY
    lastMoveTime = performance.now()
    spinVelocity = 0
    pitchVelocity = 0
    canvas.style.cursor = 'grabbing'
  })

  canvas.addEventListener('pointermove', (e) => {
    if (!enabled) return
    if (!dragging) {
      canvas.style.cursor = overGlobe(e) ? 'grab' : ''
      return
    }
    if (e.pointerId !== pointerId) return
    const now = performance.now()
    const dt = Math.max((now - lastMoveTime) / 1000, 1 / 240)
    const k = radiansPerPixel()
    const spin = (e.clientX - lastX) * k
    const pitch = (e.clientY - lastY) * k

    earth.spin(spin)
    earth.object.rotation.x = THREE.MathUtils.clamp(earth.object.rotation.x + pitch, -MAX_PITCH, MAX_PITCH)

    // Smoothed velocity for the release fling
    spinVelocity = THREE.MathUtils.lerp(spinVelocity, spin / dt, 0.5)
    pitchVelocity = THREE.MathUtils.lerp(pitchVelocity, pitch / dt, 0.5)
    lastX = e.clientX
    lastY = e.clientY
    lastMoveTime = now
    idle = 0
  })

  function release(e) {
    if (!dragging || e.pointerId !== pointerId) return
    dragging = false
    canvas.releasePointerCapture(pointerId)
    pointerId = null
    // Holding still before letting go means no fling
    if (performance.now() - lastMoveTime > 80) {
      spinVelocity = 0
      pitchVelocity = 0
    }
    canvas.style.cursor = overGlobe(e) ? 'grab' : ''
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)

  return {
    get dragging() {
      return dragging
    },
    get enabled() {
      return enabled
    },
    set enabled(v) {
      enabled = v
      if (!v) {
        dragging = false
        canvas.style.cursor = ''
        spinVelocity = pitchVelocity = 0 // a fling mustn't wake up again on the next arrival
      }
    },
    /** Call every frame. Returns true while the user (or their fling) is in control. */
    update(dt) {
      if (dragging) return true

      const decay = Math.exp(-INERTIA_DECAY * dt)
      spinVelocity *= decay
      pitchVelocity *= decay
      earth.spin(spinVelocity * dt)
      earth.object.rotation.x = THREE.MathUtils.clamp(
        earth.object.rotation.x + pitchVelocity * dt,
        -MAX_PITCH,
        MAX_PITCH,
      )

      const flinging = Math.abs(spinVelocity) > 0.02 || Math.abs(pitchVelocity) > 0.02
      if (flinging) {
        idle = 0
        return true
      }

      // Settle the tilt back to the composed shot after a pause
      idle += dt
      if (idle > RETURN_DELAY) {
        earth.object.rotation.x *= Math.exp(-RETURN_RATE * dt)
      }
      return false
    },
  }
}
