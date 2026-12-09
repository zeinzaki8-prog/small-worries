/**
 * The single scroll progress (0 → 1) that will drive the whole journey:
 * rooftop → city → clouds → orbit, and back down in reverse.
 *
 * Virtual scrolling (the page itself never scrolls): wheel, touch drag and keys move a
 * target; the value eases toward it so motion is smooth on every device. Starts locked:
 * the rooftop has to be explored before scrolling opens up.
 */
const WHEEL_SPEED = 0.00035 // progress per wheel pixel (the whole trip ≈ 3,000 px of wheel)
const TOUCH_SPEED = 0.0012
const KEY_STEP = 0.04
const EASE = 3.5 // higher = snappier follow
const AXIS_LOCK_PX = 10 // a swipe commits to an axis after this much travel
const GLIDE_SPEED = 1 / 20 // a glide (the Rise button) takes ~20 s for the whole journey

export function createTimeline({ target = window } = {}) {
  let goal = 0
  let value = 0
  let locked = true
  let touch = null // { x, y, axis: null | 'x' | 'y' }
  let gliding = false // set by glide(); any wheel, swipe or key takes back control
  const listeners = new Set()

  const nudge = (d) => {
    if (locked) return
    if (gliding) goal = value // a glide stops where it is, then the input moves from there
    gliding = false
    goal = Math.min(1, Math.max(0, goal + d))
  }

  target.addEventListener('wheel', (e) => nudge(e.deltaY * WHEEL_SPEED), { passive: true })
  // Touch: only swipes that start on the scene itself (not on the radio, panel or buttons),
  // and only once they read as vertical. Sideways swipes belong to looking around.
  target.addEventListener(
    'touchstart',
    (e) => {
      const t = e.touches[0]
      touch = e.touches.length === 1 && e.target instanceof HTMLCanvasElement ? { x: t.clientX, y: t.clientY, axis: null } : null
    },
    { passive: true },
  )
  target.addEventListener(
    'touchmove',
    (e) => {
      if (!touch || e.touches.length !== 1) return
      const { clientX: x, clientY: y } = e.touches[0]
      if (!touch.axis) {
        const dx = Math.abs(x - touch.x)
        const dy = Math.abs(y - touch.y)
        if (Math.max(dx, dy) < AXIS_LOCK_PX) return
        touch.axis = dy > dx ? 'y' : 'x'
      }
      if (touch.axis === 'y') nudge((touch.y - y) * TOUCH_SPEED)
      touch.x = x
      touch.y = y
    },
    { passive: true },
  )
  const endTouch = () => (touch = null)
  target.addEventListener('touchend', endTouch)
  target.addEventListener('touchcancel', endTouch)
  target.addEventListener('keydown', (e) => {
    // Space / arrows on a focused button or link belong to that control
    if (e.target instanceof Element && e.target.closest('button, a, input, select, textarea, [role="slider"]')) return
    if (['ArrowDown', 'PageDown', ' '].includes(e.key)) nudge(KEY_STEP)
    if (['ArrowUp', 'PageUp'].includes(e.key)) nudge(-KEY_STEP)
  })

  return {
    get value() {
      return value
    },
    get goal() {
      return goal
    },
    get locked() {
      return locked
    },
    set locked(v) {
      locked = v
    },
    /** The current touch swipe has committed to vertical travel (look controls yield to it) */
    get swiping() {
      return !locked && touch?.axis === 'y'
    },
    /** Ease toward p, as if scrolled there (the "Look up" button); ignored while locked */
    glide(p) {
      if (locked) return
      goal = Math.min(1, Math.max(0, p))
      gliding = true
    },
    /** Keep the value at p for this frame without touching where the scroll is heading */
    holdAt(p) {
      value = p
    },
    /** Jump without easing (e.g. starting directly in a later act while developing) */
    set(p) {
      goal = value = Math.min(1, Math.max(0, p))
      gliding = false
    },
    onChange(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    update(dt) {
      const prev = value
      const step = (goal - value) * (1 - Math.exp(-EASE * dt))
      // a glide eases in and out but never faster than GLIDE_SPEED
      value += gliding ? Math.sign(step) * Math.min(Math.abs(step), GLIDE_SPEED * dt) : step
      if (Math.abs(goal - value) < 1e-5) value = goal
      if (value !== prev) for (const fn of listeners) fn(value)
    },
  }
}
