import { prefs } from './prefs.js'
/**
 * First-visit guide: a short, skippable walk through what to do on the roof. Each step can
 * point at something: a worry in the 3D scene (it glows, and a ring follows it on screen),
 * a piece of the interface (the counter, List, the radio), or nothing (a centred card).
 *
 * It's a modal dialog: focus moves into it, Tab stays inside, Escape skips, and the step text
 * is announced. Shown once (remembered per browser); the "?" button replays it.
 */
const STORAGE_KEY = 'small-worries:tour-seen'

const STEPS = [
  {
    kicker: 'Small Worries',
    title: 'Late night, a roof in Shubra.',
    body: 'This is Youssef, 22. He comes up here because it’s the only place nobody asks him anything. Tonight his head is full.',
    next: 'Show me around',
  },
  {
    target: { worry: true },
    kicker: '1 · Find',
    title: 'Things that glow are on his mind.',
    body: '<span class="for-pointer">Click</span><span class="for-touch">Tap</span> one to hear what it’s about. There are seven, scattered around the roof, and every one is also in the <strong>List</strong> (top right), if they’re hard to spot.',
  },
  {
    gesture: true,
    kicker: '2 · Look, walk',
    title: 'Look around. Walk about.',
    body: '<span class="for-pointer">Drag to turn your head; click the floor (or use W A S D) to walk, and hold Shift or double-click to run.</span><span class="for-touch"><span class="if-pad">Walk with the joystick (push it all the way, or tap the runner, to run) and drag anywhere else to look; or tap the floor to walk there, double-tap to run.</span><span class="if-nopad">Drag to look around; tap the floor to walk there, double-tap to run.</span></span> Some worries are behind you, and the cat, the pigeons, even the tower across the river answer if you touch them.<span class="for-pointer"> At the wall, drag upward (or hold F) to lean over it and see the street below.</span><span class="for-touch"> At the wall, drag upward to lean over it and see the street below.</span>',
  },
  {
    target: { el: '.hud-count' },
    kicker: '3 · Read five',
    title: 'Five of seven, then look up.',
    body: 'A light comes on here for every worry you read. After five, the night opens up and you can rise above the city. <strong>Skip</strong> goes straight there.',
  },
  {
    target: { el: '#list-toggle' },
    kicker: 'Can’t spot one?',
    title: 'Everything is in the list.',
    body: 'The same seven worries as plain buttons, for keyboards, screen readers, or tired eyes.',
  },
  {
    target: { el: '#hud-tools' },
    kicker: 'Just watch, just listen',
    title: 'Or do nothing at all.',
    body: 'The eye hides everything and lets the night play on its own. The speaker turns the city’s sounds on or off; it lights up while they play. The person in a circle opens <strong>accessibility settings</strong>: pause motion, larger text, on-screen controls, highlight colour and more.',
  },
  {
    target: { el: '#radio' },
    kicker: 'Radio el-Sateh',
    title: 'Old Cairo on the radio.',
    body: 'Songs by the city’s first recording stars, around 1910. Public domain, crackle and all. Optional, but it helps.',
    next: 'Start',
  },
]

export function createTour({ hotspots, onStart, onEnd }) {
  const root = document.getElementById('tour')
  const ring = root.querySelector('.tour-ring')
  const card = root.querySelector('.tour-card')
  const kicker = root.querySelector('.tour-kicker')
  const title = root.querySelector('.tour-title')
  const body = root.querySelector('.tour-body')
  const dots = root.querySelector('.tour-dots')
  const nextBtn = root.querySelector('.tour-next')
  const backBtn = root.querySelector('.tour-back')
  const skipBtn = root.querySelector('.tour-skip')
  const gesture = root.querySelector('.tour-gesture')
  const help = document.getElementById('help')

  dots.replaceChildren(...STEPS.map(() => document.createElement('i')))

  let step = -1
  let worryId = null
  let raf = 0
  let returnFocus = null

  function seen() {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
      return false
    }
  }
  function remember() {
    try {
      localStorage.setItem(STORAGE_KEY, '1')
    } catch {
      /* private mode: it'll just show again next time */
    }
  }

  function targetRect(s) {
    if (s.target?.worry) {
      const p = worryId && hotspots.screenPoint(worryId)
      if (!p) return null
      const r = Math.max(46, Math.min(innerWidth, innerHeight) * 0.09)
      return { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2, round: true }
    }
    if (s.target?.el) {
      const el = document.querySelector(s.target.el)
      if (!el) return null
      const b = el.getBoundingClientRect()
      const pad = 8
      return { x: b.left - pad, y: b.top - pad, w: b.width + pad * 2, h: b.height + pad * 2, round: false }
    }
    return null
  }

  // Keep the ring on its target and the card beside it (worries move a little as the view breathes)
  function layout() {
    const s = STEPS[step]
    const r = targetRect(s)
    root.classList.toggle('has-target', !!r)
    const margin = 16
    const cw = card.offsetWidth
    const ch = card.offsetHeight
    if (r) {
      ring.style.transform = `translate(${r.x}px, ${r.y}px)`
      ring.style.width = `${r.w}px`
      ring.style.height = `${r.h}px`
      ring.classList.toggle('round', r.round)
      // Card below the target if there's room, otherwise above it, otherwise beside it (phones
      // on their side are too short for either), so it never covers what it points at
      const below = r.y + r.h + 14
      const above = r.y - 14 - ch
      let x = Math.min(Math.max(r.x + r.w / 2 - cw / 2, margin), innerWidth - cw - margin)
      let y
      let width = ''
      if (below + ch < innerHeight - margin) y = below
      else if (above >= margin) y = above
      else {
        y = Math.min(Math.max(r.y + r.h / 2 - ch / 2, margin), innerHeight - ch - margin)
        const roomR = innerWidth - margin - (r.x + r.w + 14)
        const roomL = r.x - 14 - margin
        const room = Math.max(roomR, roomL)
        const w = Math.min(cw, Math.max(220, Math.floor(room))) // narrower if neither side fits it
        if (w < cw || card.style.width) width = `${w}px`
        x = roomR >= roomL ? r.x + r.w + 14 : Math.max(margin, r.x - 14 - w)
      }
      if (card.style.width !== width) card.style.width = width
      card.style.transform = `translate(${x}px, ${y}px)`
    } else {
      if (card.style.width) card.style.width = ''
      card.style.transform = `translate(${(innerWidth - cw) / 2}px, ${Math.max(margin, (innerHeight - ch) / 2)}px)`
    }
    raf = requestAnimationFrame(layout)
  }

  function show(i) {
    step = i
    const s = STEPS[i]
    if (s.target?.worry) worryId = hotspots.nearestUnread() ?? 'envelope'
    hotspots.spotlight(s.target?.worry ? worryId : null)
    kicker.textContent = s.kicker
    title.textContent = s.title
    body.innerHTML = s.body
    nextBtn.textContent = s.next ?? 'Next'
    backBtn.hidden = i === 0
    skipBtn.textContent = i === STEPS.length - 1 ? 'Close' : 'Skip the guide'
    gesture.hidden = !s.gesture
    ;[...dots.children].forEach((d, k) => d.classList.toggle('on', k === i))
    root.dataset.step = i
    nextBtn.focus({ preventScroll: true })
  }

  function open() {
    if (!root.hidden) return
    returnFocus = document.activeElement
    root.hidden = false
    document.body.classList.add('touring')
    onStart?.()
    requestAnimationFrame(() => root.classList.add('open'))
    show(0)
    cancelAnimationFrame(raf)
    layout()
  }

  function close() {
    if (root.hidden) return
    remember()
    hotspots.spotlight(null)
    root.classList.remove('open')
    document.body.classList.remove('touring')
    cancelAnimationFrame(raf)
    setTimeout(() => (root.hidden = true), prefs.reduceMotion ? 0 : 350)
    onEnd?.()
    if (returnFocus instanceof HTMLElement && returnFocus !== document.body) returnFocus.focus({ preventScroll: true })
    else help.focus({ preventScroll: true })
  }

  nextBtn.addEventListener('click', () => (step < STEPS.length - 1 ? show(step + 1) : close()))
  backBtn.addEventListener('click', () => step > 0 && show(step - 1))
  skipBtn.addEventListener('click', close)
  help.addEventListener('click', open)

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
    // Keep Tab inside the dialog
    if (e.key === 'Tab') {
      const items = [...root.querySelectorAll('button:not([hidden])')]
      const i = items.indexOf(document.activeElement)
      if (e.shiftKey && i <= 0) {
        e.preventDefault()
        items.at(-1).focus()
      } else if (!e.shiftKey && i === items.length - 1) {
        e.preventDefault()
        items[0].focus()
      }
    }
  })
  // Keys pressed in the guide stay in it: the camera (arrows) and the story (Escape) listen on window
  root.addEventListener('keydown', (e) => e.stopPropagation())

  return {
    open,
    close,
    get seen() {
      return seen()
    },
  }
}
