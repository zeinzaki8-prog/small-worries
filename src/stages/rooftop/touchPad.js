/**
 * On-screen controls, like a phone game (accessibility panel: "On-screen controls"; on by
 * default on touch screens):
 *
 *   joystick   bottom left: drag the knob to walk that way, push it to the rim to run.
 *              A second finger looks around: drag anywhere else on the scene, like a game.
 *   Run        bottom right: a round thumb button, lit while running.
 *   look pad   only with the Turn buttons setting: arrows to turn and tilt without dragging
 *              (hold to keep turning; looking down at the wall leans you over it).
 *
 * WCAG 2.2: the joystick needs a drag, so it is not the only way to do anything (2.5.7):
 * tap the floor to walk, the look arrows need no drag, Run is a toggle (it also makes a
 * tap-to-walk a run). Every button is a real <button> with a name, at least 46 px (2.5.8),
 * pressable from the keyboard (one step per press). The joystick itself is hidden from
 * assistive tech: everything it does has a keyboard and single-tap equivalent.
 */
import { onPrefs } from '../../prefs.js'

export function createTouchPad({ controls }) {
  const stick = document.getElementById('stick')
  const knob = stick?.querySelector('.knob')
  if (!stick || !knob) return { reset() {} }

  // --- the joystick -----------------------------------------------------------------
  let pointer = null
  let cx = 0
  let cy = 0
  function radius() {
    return stick.clientWidth * 0.36
  }
  function place(dx, dy) {
    const r = radius()
    const d = Math.hypot(dx, dy)
    const k = d > r ? r / d : 1
    dx *= k
    dy *= k
    knob.style.transform = `translate(${dx}px, ${dy}px)`
    // x: right, y: down (screen). The controls take forward as negative y, like W A S D.
    controls.setStick?.(dx / r, dy / r)
  }
  function release() {
    pointer = null
    stick.classList.remove('active')
    knob.style.transform = ''
    controls.setStick?.(0, 0)
  }
  stick.addEventListener('pointerdown', (e) => {
    if (pointer !== null) return
    pointer = e.pointerId
    try {
      stick.setPointerCapture(e.pointerId)
    } catch {
      /* not capturable: moves still arrive while over the stick */
    }
    const rect = stick.getBoundingClientRect()
    cx = rect.left + rect.width / 2
    cy = rect.top + rect.height / 2
    stick.classList.add('active')
    place(e.clientX - cx, e.clientY - cy)
    e.preventDefault()
  })
  stick.addEventListener('pointermove', (e) => {
    if (e.pointerId === pointer) place(e.clientX - cx, e.clientY - cy)
  })
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    stick.addEventListener(type, (e) => e.pointerId === pointer && release())
  }

  // --- the look pad: hold to keep looking, a key press is one step ----------------------
  const look = [
    ['look-up', () => controls.holdPitch?.(1), () => controls.holdPitch?.(0), () => controls.nudgePitch?.(0.18)],
    ['look-down', () => controls.holdPitch?.(-1), () => controls.holdPitch?.(0), () => controls.nudgePitch?.(-0.18)],
    ['look-left', () => controls.hold?.(1), () => controls.hold?.(0), () => controls.nudge?.(0.4)],
    ['look-right', () => controls.hold?.(-1), () => controls.hold?.(0), () => controls.nudge?.(-0.4)],
  ]
  for (const [id, start, stop, step] of look) {
    const btn = document.getElementById(id)
    if (!btn) continue
    btn.addEventListener('pointerdown', (e) => {
      try {
        btn.setPointerCapture(e.pointerId)
      } catch {
        /* fine */
      }
      start()
    })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(type, stop)
    btn.addEventListener('click', (e) => e.detail === 0 && step()) // keyboard / switch access: one step
  }

  // --- run: a toggle, so it needs no holding -------------------------------------------
  const run = document.getElementById('run-toggle')
  run?.addEventListener('click', () => {
    const on = run.getAttribute('aria-pressed') !== 'true'
    run.setAttribute('aria-pressed', String(on))
    controls.setRun?.(on)
  })

  // switching the controls off (or resetting the panel) also stops a run they started
  onPrefs((key, on) => {
    if ((key === 'touchControls' || key === '*') && !on && run) {
      run.setAttribute('aria-pressed', 'false')
      controls.setRun?.(false)
      if (pointer !== null) release()
    }
  })

  return {
    /** A thumb is on the joystick (a second finger's vertical drag then looks, not travels) */
    get active() {
      return pointer !== null
    },
    /** Let go of everything (the journey is starting, a story opened...) */
    reset() {
      if (pointer !== null) release()
      controls.holdPitch?.(0)
      controls.hold?.(0)
    },
  }
}
