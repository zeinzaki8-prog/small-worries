import * as THREE from 'three'
import { prefs } from '../../prefs.js'

const PITCH_MIN = THREE.MathUtils.degToRad(-25)
const PITCH_MAX = THREE.MathUtils.degToRad(35)
// At the parapet, facing out, you can bend over it and look down at the street
const LEAN_PITCH_MIN = THREE.MathUtils.degToRad(-62)
const LEAN_REACH = 0.5 // metres the head travels forward over the wall
const LEAN_FROM = THREE.MathUtils.degToRad(-14) // start bending once you look this far down...
const LEAN_FULL = THREE.MathUtils.degToRad(-40) // ...fully over by here
const INERTIA = 5 // per second: how fast a flick settles
const KEY_SPEED = THREE.MathUtils.degToRad(70) // degrees per second while an arrow is held
const MAX_SPIN = 4 // rad/s: a hard flick coasts ~45°, never spins you round and round
const WALK_SPEED = 2.1 // m/s, a brisk stroll
const RUN_SPEED = 4.6 // m/s, with Shift held (or a double-click on the floor)
const SPEED_EASE = 7 // per second: how quickly walking picks up into a run and back
const MOVE_KEYS = { w: 'fwd', s: 'back', a: 'left', d: 'right', ArrowUp: 'fwd', ArrowDown: 'back' }

/**
 * Stand on the roof and look around: turn your head, don't fly.
 *
 * - Grab the world: the point under the pointer stays under it while dragging.
 * - Momentum after a flick, frame-rate independent (same feel at 30 or 165 fps).
 * - Pitch clamped; arrow keys for keyboard users.
 * - When idle: a slight drift toward the pointer and a slow breathing sway (off with
 *   prefers-reduced-motion).
 *
 * Exposes the bits the hotspot camera glide relies on: `target`, `enabled`, `update()`.
 *
 * On touch, a swipe commits to an axis after a few pixels. Once the journey is unlocked,
 * vertical swipes belong to it (`canScroll`), so looking around is sideways-only there.
 *
 * Walking: W A S D (and ↑ ↓ until the journey opens, when they belong to it) or walkTo()
 * from a tap on the floor. Hold Shift to run, or double-click / double-tap the floor. `canStand(x, z)` keeps you on the roof and out of the furniture;
 * blocked moves slide along whatever is in the way.
 *
 * Leaning: standing at the wall and facing out (`atWall(x, z, dirX, dirZ)`), looking down
 * bends you over it: the head eases forward over the parapet and the view can tip much
 * further down, so the street right below comes into sight.
 */
export function createLookControls({ camera, canvas, canScroll = () => false, canWalk = () => true, canStand = () => true, atWall = () => false }) {
  const target = new THREE.Vector3()
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  let yaw = 0
  let pitch = 0
  let velYaw = 0
  let velPitch = 0
  let dragging = false
  let pointerId = null
  let lastX = 0
  let lastY = 0
  let lastT = 0
  let touchAxis = null // null until a touch swipe commits: 'x' | 'y'
  let startX = 0
  let startY = 0
  let enabled = true
  const keys = new Set()
  const hover = new THREE.Vector2() // pointer position, -1..1
  const sway = { yaw: 0, pitch: 0 }
  const basePos = new THREE.Vector3()
  let time = 0
  // Watch mode: the head turns on its own, slowly, across the river and up to the sky
  let auto = null // { yaw, pitch, t } where it started
  const moving = new Set()
  let walkGoal = null // { x, z } from a tap on the floor
  let stride = 0 // distance walked, drives the step bob
  let running = false // Shift held
  let runToggle = false // the on-screen Run button
  const stick = new THREE.Vector2() // on-screen joystick: x right, y down, length 0..1
  let pitchHold = 0 // on-screen look up (+1) / down (-1) held
  let speed = WALK_SPEED // eased toward walk or run speed
  const step = new THREE.Vector2()
  let pitchMin = PITCH_MIN // lower while you're at the wall
  let lean = 0 // 0 upright .. 1 bent over the wall

  // What update() last added to the feet to place the eye (lean, breath, step bob), and where
  // that put the camera: handing the camera back at that same spot restores the feet exactly
  const lastOffset = new THREE.Vector3()
  const lastPlaced = new THREE.Vector3(NaN, NaN, NaN)
  let saved = null // { placed, base } while a glide (a story, the flight) has the camera
  function syncFromCamera() {
    euler.setFromQuaternion(camera.quaternion, 'YXZ')
    yaw = euler.y
    pitch = THREE.MathUtils.clamp(euler.x, LEAN_PITCH_MIN, PITCH_MAX)
    basePos.copy(camera.position)
    if (saved && camera.position.distanceToSquared(saved.placed) < 1e-6) {
      basePos.copy(saved.base) // back where we were taken from: the feet exactly as they were
      saved = null
    } else if (camera.position.distanceToSquared(lastPlaced) < 1e-6) basePos.sub(lastOffset)
    velYaw = velPitch = 0
  }
  syncFromCamera()

  // Radians per pixel so the grabbed point tracks the pointer
  const radPerPx = () => THREE.MathUtils.degToRad(camera.fov) / Math.max(canvas.clientHeight, 1)

  canvas.addEventListener('pointerdown', (e) => {
    if (!enabled || e.button > 0) return
    dragging = true
    pointerId = e.pointerId
    lastX = e.clientX
    lastY = e.clientY
    lastT = performance.now()
    startX = e.clientX
    startY = e.clientY
    // A touch swipe picks one axis, so a sideways look doesn't drift. With the on-screen
    // controls on, it's a game: drag looks freely, unless an upward swipe can start the journey.
    touchAxis = e.pointerType === 'touch' && !(prefs.touchControls && !canScroll()) ? null : 'free'
    velYaw = velPitch = 0
    try {
      canvas.setPointerCapture(pointerId)
    } catch {
      /* a pointer the browser isn't tracking (synthetic events): dragging still works */
    }
  })
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect()
    if (e.pointerType !== 'touch') hover.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1))
    if (!dragging || e.pointerId !== pointerId) return
    if (!touchAxis) {
      const dx = Math.abs(e.clientX - startX)
      const dy = Math.abs(e.clientY - startY)
      if (Math.max(dx, dy) < 10) return
      touchAxis = dy > dx ? 'y' : 'x'
      lastX = e.clientX
      lastY = e.clientY
      lastT = performance.now()
    }
    if (touchAxis === 'y' && canScroll()) return // this swipe travels, it doesn't look
    const now = performance.now()
    const dt = Math.max((now - lastT) / 1000, 1 / 240)
    const k = radPerPx()
    const dYaw = (e.clientX - lastX) * k
    const dPitch = touchAxis === 'x' ? 0 : (e.clientY - lastY) * k
    yaw += dYaw
    pitch = THREE.MathUtils.clamp(pitch + dPitch, Math.min(pitchMin, pitch), PITCH_MAX) // eases up, never snaps
    // Smoothed velocity for the release flick
    velYaw = THREE.MathUtils.clamp(THREE.MathUtils.lerp(velYaw, dYaw / dt, 0.4), -MAX_SPIN, MAX_SPIN)
    velPitch = THREE.MathUtils.clamp(THREE.MathUtils.lerp(velPitch, dPitch / dt, 0.4), -MAX_SPIN, MAX_SPIN)
    lastX = e.clientX
    lastY = e.clientY
    lastT = now
  })
  const release = (e) => {
    if (!dragging || e.pointerId !== pointerId) return
    dragging = false
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    if (performance.now() - lastT > 90) velYaw = velPitch = 0 // held still before letting go
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('pointerleave', () => hover.set(0, 0))

  addEventListener('keydown', (e) => {
    running = e.shiftKey
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) return
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) keys.add(e.key)
    // single-letter look keys follow the same switch as W A S D (WCAG 2.1.4)
    if (prefs.keyWalk && !e.ctrlKey && !e.metaKey && !e.altKey && ['r', 'f'].includes(e.key.toLowerCase())) keys.add(e.key.toLowerCase())
    const move = MOVE_KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    // W A S D can be switched off in the accessibility panel (WCAG 2.1.4); the arrows stay
    if (move && !e.key.startsWith('Arrow') && !prefs.keyWalk) return
    if (move && !(e.key.startsWith('Arrow') && canScroll())) {
      if (e.key.startsWith('Arrow') && e.target instanceof Element && e.target.closest('button, a')) return
      moving.add(move)
      walkGoal = null
    }
  })
  addEventListener('keyup', (e) => {
    running = e.shiftKey
    keys.delete(e.key)
    keys.delete(e.key.toLowerCase())
    const move = MOVE_KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key]
    if (move) moving.delete(move)
  })
  addEventListener('blur', () => {
    keys.clear()
    moving.clear()
    running = false
    stick.set(0, 0)
    pitchHold = 0
  })

  // Try to move by (dx, dz); if blocked, slide along the obstacle on one axis
  function tryMove(dx, dz) {
    const x = basePos.x
    const z = basePos.z
    if (canStand(x + dx, z + dz)) basePos.x += dx, basePos.z += dz
    else if (canStand(x + dx, z)) basePos.x += dx
    else if (canStand(x, z + dz)) basePos.z += dz
    else return false
    return true
  }

  return {
    target,
    get enabled() {
      return enabled
    },
    set enabled(v) {
      if (!v && enabled && !saved) saved = { placed: lastPlaced.clone(), base: basePos.clone() }
      if (v && !enabled) syncFromCamera() // pick up wherever a camera glide left us
      enabled = v
      if (!v) dragging = false
    },
    get dragging() {
      return dragging
    },
    /** On-screen turn buttons: hold(-1 | 1) while pressed, hold(0) on release */
    hold(dir) {
      keys.delete('ArrowLeft')
      keys.delete('ArrowRight')
      if (dir > 0) keys.add('ArrowLeft') // + is left, as in nudge()
      if (dir < 0) keys.add('ArrowRight')
    },
    /** On-screen joystick: x right, y down, each -1..1 (0, 0 to stop) */
    setStick(x, y) {
      stick.set(x, y)
    },
    /** On-screen look up (1) / down (-1) held; 0 to stop */
    holdPitch(dir) {
      pitchHold = dir
    },
    /** A single step of looking up (+) or down (−), radians (keyboard press on a look button) */
    nudgePitch(angle) {
      pitch = THREE.MathUtils.clamp(pitch + angle, Math.min(pitchMin, pitch), PITCH_MAX)
    },
    /** The on-screen Run toggle */
    setRun(on) {
      runToggle = on
    },
    /** A single step of turning (keyboard press on a turn button): radians, + is left */
    nudge(angle) {
      if (prefs.reduceMotion) yaw += angle
      else velYaw = angle * INERTIA // coasts to a stop after turning about `angle`
    },
    /** Stroll to a point on the floor (world x, z); run: jog there instead */
    walkTo(x, z, run = false) {
      walkGoal = { x, z, run }
    },
    get walking() {
      return !!walkGoal || moving.size > 0
    },
    /** Let the view drift by itself (true) or hand it back (false) */
    setAuto(on) {
      auto = on ? { yaw, pitch, t: 0 } : null
      velYaw = velPitch = 0
    },
    update(dt) {
      dt = Math.min(dt, 0.1)
      time += dt
      if (!enabled) return

      if (auto) {
        // Long, slow sweeps: ±40° round where it started, the gaze rising and settling
        auto.t += prefs.reduceMotion ? 0 : dt // Reduce motion: watch mode holds the view still
        const wantYaw = auto.yaw + Math.sin(auto.t * 0.07) * 0.7
        const wantPitch = THREE.MathUtils.clamp(0.04 + Math.sin(auto.t * 0.043 + 1) * 0.12, PITCH_MIN, PITCH_MAX)
        const k = 1 - Math.exp(-0.8 * dt)
        yaw += (wantYaw - yaw) * k
        pitch += (wantPitch - pitch) * k
      }
      // Walking: keys move relative to where you're looking; a tap glides you to its spot
      let walked = 0
      if (canWalk() && !auto) {
        // ease between walking and running so the pace never jumps
        // the joystick pushed to its rim runs, like a phone game
        const stickLen = Math.min(1, stick.length())
        const want = running || runToggle || walkGoal?.run || stickLen > 0.92 ? RUN_SPEED : WALK_SPEED
        speed += (want - speed) * (1 - Math.exp(-SPEED_EASE * dt))
        step.set(0, 0)
        if (moving.has('fwd')) step.y -= 1
        if (moving.has('back')) step.y += 1
        if (moving.has('left')) step.x -= 1
        if (moving.has('right')) step.x += 1
        if (step.lengthSq() === 0 && stickLen > 0.12) {
          // analog: a gentle push strolls, further walks; the same frame as W A S D
          walkGoal = null
          step.copy(stick).normalize()
          const pace = speed * Math.min(1, (stickLen - 0.12) / 0.6)
          step.multiplyScalar(pace * dt).rotateAround(new THREE.Vector2(), -yaw)
          if (tryMove(step.x, step.y)) walked = pace * dt
        } else if (step.lengthSq() > 0) {
          step.normalize().multiplyScalar(speed * dt).rotateAround(new THREE.Vector2(), -yaw)
          if (tryMove(step.x, step.y)) walked = speed * dt
        } else if (walkGoal) {
          const dx = walkGoal.x - basePos.x
          const dz = walkGoal.z - basePos.z
          const d = Math.hypot(dx, dz)
          if (d < 0.05) walkGoal = null
          else {
            const k = Math.min(1, (speed * dt * Math.min(1, d / 0.6 + 0.3)) / d)
            if (tryMove(dx * k, dz * k)) walked = d * k
            else walkGoal = null
          }
        }
      } else {
        walkGoal = null
      }
      stride += walked

      // At the wall and facing out, the view may tip further down; step away or turn and
      // it eases back up rather than snapping
      const faceX = -Math.sin(yaw)
      const faceZ = -Math.cos(yaw)
      const wall = !auto && atWall(basePos.x, basePos.z, faceX, faceZ)
      pitchMin = wall ? LEAN_PITCH_MIN : PITCH_MIN
      if (pitch < pitchMin) pitch += (pitchMin - pitch) * (1 - Math.exp(-4 * dt))
      const wantLean = wall ? THREE.MathUtils.clamp((LEAN_FROM - pitch) / (LEAN_FROM - LEAN_FULL), 0, 1) : 0
      lean += (wantLean - lean) * (1 - Math.exp(-5 * dt))

      if (keys.has('ArrowLeft')) yaw += KEY_SPEED * dt
      if (keys.has('ArrowRight')) yaw -= KEY_SPEED * dt
      // R / F: look up / down (and so lean over the wall) without dragging
      if (keys.has('r') || pitchHold > 0) pitch = Math.min(PITCH_MAX, pitch + KEY_SPEED * 0.6 * dt)
      if (keys.has('f') || pitchHold < 0) pitch = Math.max(Math.min(pitchMin, pitch), pitch - KEY_SPEED * 0.6 * dt)

      if (!dragging) {
        const decay = Math.exp(-INERTIA * dt)
        yaw += velYaw * dt
        pitch = THREE.MathUtils.clamp(pitch + velPitch * dt, Math.min(pitchMin, pitch), PITCH_MAX)
        velYaw *= decay
        velPitch *= decay
      }

      // Idle life: lean a few degrees toward the pointer, plus a slow breath
      const alive = prefs.reduceMotion || prefs.pauseMotion ? 0 : 1
      const wantYaw = dragging ? sway.yaw : -hover.x * 0.035 * alive
      const wantPitch = dragging ? sway.pitch : hover.y * 0.02 * alive
      const s = 1 - Math.exp(-2 * dt)
      sway.yaw += (wantYaw - sway.yaw) * s
      sway.pitch += (wantPitch - sway.pitch) * s
      // a running step lands harder than a walking one
      const stepBob = 0.022 * (1 + 0.7 * THREE.MathUtils.clamp((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1))
      const breath = Math.sin(time * 0.9) * 0.004 * alive + Math.abs(Math.sin(stride * 2.4)) * stepBob * alive

      euler.set(THREE.MathUtils.clamp(pitch + sway.pitch, Math.min(pitchMin, pitch), PITCH_MAX), yaw + sway.yaw, 0, 'YXZ')
      camera.quaternion.setFromEuler(euler)
      const reach = lean * LEAN_REACH
      lastOffset.set(faceX * reach, breath - lean * 0.06, faceZ * reach)
      camera.position.copy(basePos).add(lastOffset)
      lastPlaced.copy(camera.position)

      // Keep a target just ahead of the eye (the hotspot glide reads it as its start point)
      target.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position)
    },
  }
}
