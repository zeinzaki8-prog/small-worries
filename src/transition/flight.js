import * as THREE from 'three'
import { prefs } from '../prefs.js'
import { createClouds } from './clouds.js'
import { MOON_DIRECTION } from '../stages/rooftop/sky.js'

/*
 * The journey from the roof to orbit, driven by the scroll (0 = the roof, 1 = orbit) and
 * fully reversible: scrolling back is the descent.
 *
 *   0.00-0.07  dolly: from wherever you were standing, in to just behind Youssef
 *   0.07-0.36  rise: the camera pulls up and back, the roof shrinks into its block, the
 *              city opens into a grid of lights along the Nile          (rooftop scene)
 *   0.30-0.45  through the cloud deck: wisps, then nothing but cloud. The stage swap
 *              happens at 0.40, inside it, where there is nothing to see but cloud
 *   0.45-0.50  out on top: a sea of moonlit cloud, the stars                (space scene)
 *   0.50-0.76  climbing fast: the horizon bends, the deck falls away, the night side
 *   0.76-1.00  the pull-out to the orbit shot, Cairo's lights on the dark side
 *
 * Both stages share one frame for the path: "local" metres (the rooftop scene's own: x
 * east, y up, z south, ground at 0). The space stage's camera is placed by converting from
 * it, using Cairo's real position on the globe, so the path, the clouds and the light are
 * continuous across the swap.
 *
 * With "Reduce motion" on there is no flight: the roof fades into cloud and out to orbit.
 */

const R_M = 6371000 // metres per space-scene unit (Earth radius = 1)
const SWAP = 0.4
const ARRIVE = 0.985
const ARRIVE_CALM = 0.6
// Cairo (Shubra, on the Nile's east bank)
const CAIRO = { lat: 30.07, lon: 31.245 }
// Earth's spin when you arrive: Cairo on the night side, low and a little left of centre
const SPIN_AT_ARRIVAL = 3.9

// The low part of the path, in local metres. look = a point the camera faces.
const KEYS = [
  { p: 0.07, pos: [-5.4, 26.3, 0.6], look: [-300, 12, 2] }, // just behind Youssef
  // rising straight up over him and tilting down: keeps heading the same way as the dolly in
  // (a keyframe back east would make the path turn round right at him, a near stop)
  { p: 0.17, pos: [-9, 116, -1.5], look: [-34, 22, -3] },
  { p: 0.235, pos: [105, 290, 50], look: [-90, 0, -20] },
  { p: 0.3, pos: [230, 680, 30], look: [-300, 0, -80] },
  { p: 0.345, pos: [275, 900, 14], look: [-900, 0, -140] },
  { p: 0.38, pos: [300, 1250, 6], look: [-2000, 200, -180] }, // the gaze lifts into the cloud base
  { p: 0.42, pos: [315, 1650, 2], look: [-6000, 1400, -300] }, // deep in the core: the swap
  { p: 0.46, pos: [325, 2250, 0], look: [-9000, 2300, -200] }, // breaking out of the top
  { p: 0.5, pos: [335, 3300, 0], look: [-24000, 3500, 0] },
]
const HIGH = { from: 0.5, to: 0.76 } // above the clouds the gaze tips down toward the Earth
// Height through the whole climb, as one smooth curve in log(height): the speed of the climb
// never jumps or stalls, and it accelerates like a rocket once out of the cloud
const ALTITUDE = [
  [0.07, 27.4], [0.15, 92], // (a slight crane up as you reach him) [0.23, 290], [0.3, 680], [0.345, 953], [0.38, 1239], [0.42, 1673],
  [0.46, 2250], [0.5, 3300], [0.56, 9500], [0.62, 42000], [0.68, 170000], [0.76, 650000],
]

/**
 * C1 cubic through (xs, ys). monotone: Fritsch-Carlson tangents, so it never overshoots
 * (heights only ever climb); otherwise centred finite differences (Catmull-Rom on uneven
 * knots). Velocity is continuous across every knot either way, and zero at the start.
 */
function spline(xs, ys, monotone = false, restAtStart = true) {
  const n = xs.length
  const d = []
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  const m = new Array(n)
  m[0] = restAtStart ? 0 : d[0] // the climb starts from rest, matching the settle before it
  m[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) {
    if (monotone) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (3 * (xs[i + 1] - xs[i - 1])) / ((2 * xs[i + 1] - xs[i] - xs[i - 1]) / d[i - 1] + (xs[i + 1] + xs[i] - 2 * xs[i - 1]) / d[i])
    else m[i] = (ys[i + 1] - ys[i - 1]) / (xs[i + 1] - xs[i - 1])
  }
  return (x) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0])
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1])
    let i = 0
    while (x > xs[i + 1]) i++
    const h = xs[i + 1] - xs[i]
    const t = (x - xs[i]) / h
    const t2 = t * t
    const t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
  }
}


const smooth = (a, b, x) => THREE.MathUtils.smoothstep(x, a, b)
const smoother = (a, b, x) => THREE.MathUtils.smootherstep(x, a, b)

export function createFlight({ core, timeline, story, rooftop, space, canvas, setActive, isSpaceReady }) {
  const clouds = createClouds({ core, lightDir: MOON_DIRECTION })

  // --- The low path: each coordinate a C1 spline over the keyframe times ----------------
  // Rebuilt at the start of every flight with where you were standing as its first knot
  // (p = 0), so the dolly in to Youssef and the climb are one continuous move: no stop at
  // the seam, and the camera eases out of rest. The gaze is heading + pitch (interpolating
  // looked-at points would whip the camera round whenever a point passed close to it).
  let posX, posZ, heading, pitchAt, logHeight
  const _e = new THREE.Euler()
  function buildPath(startPos, startQuat) {
    const knots = []
    if (startPos) {
      _e.setFromQuaternion(startQuat, 'YXZ')
      knots.push({ p: 0, x: startPos.x, z: startPos.z, yaw: _e.y + Math.PI, pitch: _e.x }) // a camera looks down −z
    }
    for (const k of KEYS) {
      const dx = k.look[0] - k.pos[0]
      const dy = k.look[1] - k.pos[1]
      const dz = k.look[2] - k.pos[2]
      knots.push({ p: k.p, x: k.pos[0], z: k.pos[2], yaw: Math.atan2(dx, dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) })
    }
    for (let i = 1; i < knots.length; i++) {
      while (knots[i].yaw - knots[i - 1].yaw > Math.PI) knots[i].yaw -= 2 * Math.PI
      while (knots[i].yaw - knots[i - 1].yaw < -Math.PI) knots[i].yaw += 2 * Math.PI
    }
    const ps = knots.map((k) => k.p)
    posX = spline(ps, knots.map((k) => k.x))
    posZ = spline(ps, knots.map((k) => k.z))
    heading = spline(ps, knots.map((k) => k.yaw))
    pitchAt = spline(ps, knots.map((k) => k.pitch))
    const heights = startPos ? [[0, Math.max(startPos.y, 1)], ...ALTITUDE] : ALTITUDE
    logHeight = spline(heights.map((a) => a[0]), heights.map((a) => Math.log(a[1])), true)
  }
  buildPath(null)

  const _pos = new THREE.Vector3()
  const _look = new THREE.Vector3()
  const _m = new THREE.Matrix4()
  const _q = new THREE.Quaternion()
  const _qk = new THREE.Quaternion()
  const UP = new THREE.Vector3(0, 1, 0)

  /** The camera in local metres at progress p: position + quaternion */
  function localPose(p, outPos, outQuat) {
    const h = Math.exp(logHeight(p))
    if (p <= HIGH.from) {
      outPos.set(posX(p), h, posZ(p))
      const yaw = heading(p)
      const pitch = pitchAt(p)
      _look.set(outPos.x + Math.sin(yaw) * Math.cos(pitch), outPos.y + Math.sin(pitch), outPos.z + Math.cos(yaw) * Math.cos(pitch))
    } else {
      const u = (p - HIGH.from) / (HIGH.to - HIGH.from)
      outPos.set(335 - u * 900, h, 0)
      // the gaze tips from the horizon down toward the Earth
      const pitch = THREE.MathUtils.lerp(Math.atan2(200, 24000), -0.52, smooth(0.08, 1, u))
      _look.set(outPos.x - Math.cos(pitch) * 1000, outPos.y + Math.sin(pitch) * 1000, outPos.z - 120 * u)
    }
    _m.lookAt(outPos, _look, UP)
    outQuat.setFromRotationMatrix(_m)
  }

  // --- Cairo's frame on the globe -------------------------------------------------------
  const cairoLocal = (() => {
    const u = (CAIRO.lon + 180) / 360
    const th = ((90 - CAIRO.lat) / 180) * Math.PI
    return new THREE.Vector3(-Math.cos(2 * Math.PI * u) * Math.sin(th), Math.cos(th), Math.sin(2 * Math.PI * u) * Math.sin(th))
  })()
  const frame = {
    C: new THREE.Vector3(),
    east: new THREE.Vector3(),
    up: new THREE.Vector3(),
    south: new THREE.Vector3(),
    basis: new THREE.Matrix4(), // local axes → space axes (rotation)
    basisQ: new THREE.Quaternion(),
    toLocal: new THREE.Matrix4(), // space world → local metres
  }
  const _axis = new THREE.Vector3()
  function updateFrame(earth) {
    earth.object.updateMatrixWorld(true)
    frame.C.copy(cairoLocal).applyMatrix4(earth.surface.matrixWorld)
    frame.up.copy(frame.C).normalize()
    _axis.set(0, 1, 0).transformDirection(earth.tilted.matrixWorld) // Earth's north axis
    frame.east.crossVectors(_axis, frame.up).normalize()
    frame.south.crossVectors(frame.east, frame.up).normalize()
    frame.basis.makeBasis(frame.east, frame.up, frame.south)
    frame.basisQ.setFromRotationMatrix(frame.basis)
    // toLocal = scale(R) · basisᵀ · translate(−C)
    frame.toLocal.copy(frame.basis).transpose()
    frame.toLocal.multiply(_m.makeTranslation(-frame.C.x, -frame.C.y, -frame.C.z))
    frame.toLocal.premultiply(_m.makeScale(R_M, R_M, R_M))
  }

  // --- State -------------------------------------------------------------------------
  const start = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() } // where you were on the roof
  let flying = false // left the roof (p > 0), not yet arrived
  let arrived = false
  let descentFrom = null // { spin, tilt } of the globe when you started back down
  // Chosen when a flight starts and kept until it ends: Reduce motion, or clouds that never
  // loaded, means the fade instead (switching halfway would jump)
  let calmFlight = null
  // The flight's own progress follows the scroll through a critically damped spring: the
  // scroll's easing has a kink at every wheel notch, which made the camera lurch; through
  // the spring the camera's speed is continuous, like a dolly on rails
  let pf = 0
  let pv = 0
  const STIFFNESS = 5.5 // per second (critically damped: no overshoot, settles in ~0.8 s)
  function follow(target, dt) {
    const x = pf - target
    const e = Math.exp(-STIFFNESS * dt)
    const vx = pv + STIFFNESS * x
    pf = target + (x + vx * dt) * e
    pv = (pv - STIFFNESS * vx * dt) * e
    if (Math.abs(pf - target) < 2e-5 && Math.abs(pv) < 2e-4) {
      pf = target
      pv = 0
    }
  }
  const orbit = { pos: space.restPosition.clone(), quat: new THREE.Quaternion() }
  orbit.quat.setFromRotationMatrix(_m.lookAt(space.restPosition, space.restTarget, UP))

  const IDENTITY = new THREE.Matrix4()
  const rPos = new THREE.Vector3()
  const rQuat = new THREE.Quaternion()
  const sPos = new THREE.Vector3()
  const sQuat = new THREE.Quaternion()

  function describe(p, calm) {
    const down = story.is('descending')
    if (calm) {
      if (down) return p < SWAP ? 'The roof fades back in through the cloud.' : 'Orbit fades into white cloud.'
      return p < SWAP ? 'The roof fades into white cloud.' : 'The Earth from orbit fades in through the cloud.'
    }
    if (down) {
      if (p < 0.3) return 'Coming down over Cairo toward the roof. The grid of lights along the Nile grows into streets.'
      if (p < 0.45) return 'Dropping through the clouds. Grey cloud, lit orange from below by the city.'
      if (p < 0.6) return 'Coming down toward a sea of moonlit cloud.'
      return 'Coming down from orbit. The night side of the Earth fills the view.'
    }
    if (p < 0.3) return 'Rising from the roof. The roof shrinks into its block; the city opens out into a grid of lights along the Nile.'
    if (p < 0.45) return 'Climbing through the clouds. Grey cloud, lit orange from below by the city.'
    if (p < 0.6) return 'Above the clouds: a sea of moonlit cloud under the stars.'
    return 'Climbing toward orbit. The horizon bends; the night side of the Earth falls away below.'
  }
  let spoken = ''

  function beginFlight() {
    flying = true
    spoken = ''
    calmFlight = prefs.reduceMotion || !clouds.ready
    // an ascent from the roof always lands on the composed orbit shot
    orbit.pos.copy(space.restPosition)
    orbit.quat.setFromRotationMatrix(_m.lookAt(space.restPosition, space.restTarget, UP))
    rooftop.hotspots.close?.()
    start.pos.copy(rooftop.camera.position)
    start.quat.copy(rooftop.camera.quaternion)
    buildPath(start.pos, start.quat)
    rooftop.setFlight(true)
    space.setFlight(true)
    core.freezeQuality(true)
    if (story.is('unlocked', 'explore')) story.go('ascending')
    document.body.classList.add('flying')
  }

  function land() {
    flying = false
    calmFlight = null
    spoken = ''
    rooftop.camera.position.copy(start.pos)
    rooftop.camera.quaternion.copy(start.quat)
    rooftop.setAltitude(start.pos.y)
    document.body.classList.remove('flying') // first, so the roof's buttons are visible to focus
    story.go('unlocked')
    rooftop.setFlight(false)
    core.freezeQuality(false)
    clouds.set({})
  }

  function arrive() {
    arrived = true
    spoken = ''
    descentFrom = null
    space.setFlight(false)
    core.freezeQuality(false)
    story.go('orbit')
    document.body.classList.remove('flying')
    canvas.setAttribute('aria-label', 'The Earth from orbit at night. Somewhere on the dark side, the lights of Cairo and the Nile are a thin bright thread.')
    clouds.set({})
  }

  function leaveOrbit() {
    arrived = false
    spoken = ''
    // calmFlight stays as it was on arrival: switching mode here would jump
    // and the descent starts exactly where the (gently drifting) camera is
    orbit.pos.copy(space.camera.position)
    orbit.quat.copy(space.camera.quaternion)
    const e = space.earth
    descentFrom = { spin: e.surface.rotation.y, tilt: e.object.rotation.x }
    space.setFlight(true)
    core.freezeQuality(true)
    story.go('descending')
    document.body.classList.add('flying')
  }

  /** Steer the globe so Cairo is where the path expects it (and back after a free spin) */
  function steerEarth(p) {
    const e = space.earth
    if (!descentFrom) {
      e.surface.rotation.y = SPIN_AT_ARRIVAL
      e.object.rotation.x = 0
      return
    }
    // Calm: the globe is only ever seen at rest, so leave it however it was turned
    if (calmFlight) return
    // Coming down after spinning the globe: ease it back to Cairo over the pull-out
    const k = smoother(0.76, ARRIVE, p)
    const d = Math.atan2(Math.sin(descentFrom.spin - SPIN_AT_ARRIVAL), Math.cos(descentFrom.spin - SPIN_AT_ARRIVAL))
    e.surface.rotation.y = SPIN_AT_ARRIVAL + d * k
    e.object.rotation.x = descentFrom.tilt * k
    if (p < 0.76) descentFrom = null
  }

  return {
    clouds,
    get driving() {
      return flying && !arrived
    },
    /** Call every frame before the stage updates. Returns true while the flight drives the camera. */
    update(dt, sceneT) {
      follow(timeline.value, Math.min(dt, 0.05))
      const p = pf
      const calm = calmFlight ?? prefs.reduceMotion
      const arriveAt = calm ? ARRIVE_CALM : ARRIVE

      // A story or glide in progress on the roof: let it finish before leaving
      if (!flying && !arrived && p > 0) {
        if (rooftop.hotspots.busy || rooftop.hotspots.reading || document.body.classList.contains('touring')) {
          // a story or close-up is open: close it, and keep the journey at the start until
          // the camera is back (the scroll is remembered, not thrown away)
          rooftop.hotspots.close?.()
          timeline.holdAt(0)
          pf = pv = 0
          return false
        }
        beginFlight()
      }
      if (flying && p <= 0 && !arrived) {
        land()
        return false
      }
      if (!flying && !arrived) return false

      // Orbit not loaded yet: wait inside the cloud at the swap, keeping where the scroll (or
      // a glide) is heading, so the journey simply carries on once it has loaded
      if (!isSpaceReady() && pf >= SWAP) {
        if (timeline.value > SWAP) timeline.holdAt(SWAP)
        pf = SWAP
        pv = 0
      }
      if (arrived && p < arriveAt) leaveOrbit()
      if (!arrived && p >= arriveAt && isSpaceReady()) {
        setActive(space)
        arrive()
        return false
      }
      if (arrived) return false

      // --- which stage, and the whiteout that hides the swap ----------------------------
      let whiteout
      if (calm) {
        whiteout = p < SWAP ? smooth(0.2, SWAP, p) : 1 - smooth(SWAP, 0.58, p)
      } else {
        whiteout = smooth(0.378, 0.396, p) * (1 - smooth(0.404, 0.425, p))
      }
      const wantSpace = p >= SWAP && isSpaceReady()
      if (p >= SWAP && !isSpaceReady()) whiteout = 1 // hold in the cloud until orbit has loaded
      setActive(wantSpace ? space : rooftop)

      // --- the camera ------------------------------------------------------------------
      let altitude
      if (!wantSpace) {
        // Rooftop scene: local metres are its world
        if (calm) {
          rPos.copy(start.pos)
          rQuat.copy(start.quat)
        } else {
          localPose(p, rPos, rQuat)
        }
        const cam = rooftop.camera
        cam.position.copy(rPos)
        cam.quaternion.copy(rQuat)
        cam.updateMatrixWorld()
        rooftop.setAltitude(rPos.y)
        clouds.setCamera(cam, IDENTITY)
        altitude = rPos.y
      } else {
        const cam = space.camera
        steerEarth(p)
        updateFrame(space.earth)
        if (calm) {
          sPos.copy(orbit.pos)
          sQuat.copy(orbit.quat)
          altitude = 2e7
        } else {
          localPose(Math.min(p, HIGH.to), rPos, rQuat)
          altitude = rPos.y
          // local metres → space units, on Cairo
          sPos.copy(rPos).multiplyScalar(1 / R_M)
          sPos.applyMatrix4(frame.basis).add(frame.C)
          sQuat.copy(frame.basisQ).multiply(rQuat)
          // the pull-out: swing round to the orbit shot (radius and direction separately,
          // so the path can never cut through the planet)
          const k = smoother(HIGH.to - 0.04, 1, p)
          if (k > 0) {
            const r = THREE.MathUtils.lerp(sPos.length(), orbit.pos.length(), k)
            _pos.copy(sPos).normalize()
            _look.copy(orbit.pos).normalize()
            _q.setFromUnitVectors(_pos, _look)
            _qk.identity().slerp(_q, k) // (slerpQuaternions can't take its output as an input)
            sPos.copy(_pos).applyQuaternion(_qk).multiplyScalar(r)
            sQuat.slerp(orbit.quat, k)
            altitude = (r - 1) * R_M
          }
        }
        cam.position.copy(sPos)
        cam.quaternion.copy(sQuat)
        // near plane follows the height: centimetres of precision near the clouds,
        // the usual 0.01 out in orbit
        const altUnits = Math.max(altitude / R_M, 1e-6)
        cam.near = THREE.MathUtils.clamp(altUnits * 0.3, 2e-5, 0.01)
        cam.updateProjectionMatrix()
        cam.updateMatrixWorld()
        clouds.setCamera(cam, frame.toLocal)
        space.setCloudShellFade(smooth(0.012 * R_M, 0.05 * R_M, altitude))
      }

      // --- the clouds: only while they can be seen ---------------------------------------
      const tier = core.cloudLevel
      const march = !calm && clouds.ready && p > 0.28 && altitude < 520000 && whiteout < 0.999
      clouds.set({
        march,
        whiteout,
        time: sceneT,
        steps: Math.round([44, 40, 32, 24, 20][Math.min(tier, 4)] - 12 * smooth(8000, 40000, altitude)),
        scale: [0.5, 0.5, 0.42, 0.36, 0.32][Math.min(tier, 4)],
        detail: 1 - smooth(20000, 90000, altitude),
        hazeDist: 30000 + altitude * 1.4,
        fade: 1 - smooth(110000, 480000, altitude),
        skyGlow: wantSpace ? 1 - smooth(25000, 120000, altitude) : 0,
        lodBias: 2.2 * smooth(15000, 200000, altitude),
        force: 1 - smooth(6000, 25000, altitude), // the solid patch over the climb dissolves from high up
        ground: wantSpace ? 1 - smooth(70000, 170000, altitude) : 0, // our night ground until the globe's map holds up
      })

      const label = describe(p, calm)
      if (label !== spoken) canvas.setAttribute('aria-label', (spoken = label))
      return true
    },
  }
}
