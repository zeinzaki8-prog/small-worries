import * as THREE from 'three'
import { prefs } from '../../prefs.js'
import { addHighlight } from './toon.js'
import { onPrefs } from '../../prefs.js'
import { GLOSSARY } from '../../content.js'

const FOCUS_SECONDS = 1.5
// The glow on things you haven't read. One shared colour, so the accessibility panel can
// switch it for every object at once: blue and white stay distinct for colour-blind eyes.
const HIGHLIGHTS = { warm: '#ffb070', blue: '#5fb4ff', white: '#ffffff' }
const GLOW_COLOR = new THREE.Color(HIGHLIGHTS[document.body.dataset.highlight] ?? HIGHLIGHTS.warm)
onPrefs((key, value) => key === 'highlight' && GLOW_COLOR.set(HIGHLIGHTS[value] ?? HIGHLIGHTS.warm))

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

/**
 * Hotspots on the roof. Undiscovered worries breathe with a soft inner glow (the whole object
 * lights up, no floating marker); hovering makes it bloom. A click glides the camera to a
 * close-up and opens a story card that sits beside the object in the scene, tied to it by a
 * thin line. A counter tracks progress; reaching `unlockAt` (or Skip) calls onUnlock once.
 */
export function createHotspots({ hotspots, extras = [], content, camera, controls, canvas, unlockAt = 5, onUnlock, onTapEmpty, onHoverEmpty }) {
  const ui = {
    count: document.getElementById('found-count'),
    total: document.getElementById('found-total'),
    skip: document.getElementById('skip'),
    panel: document.getElementById('panel'),
    card: document.querySelector('#panel .card'),
    gloss: document.querySelector('#panel .card-gloss'),
    arabic: document.querySelector('#panel .card-ar'),
    progress: document.querySelector('#panel .card-progress'),
    caption: document.querySelector('#panel .panel-caption'),
    title: document.querySelector('#panel .panel-title'),
    quote: document.querySelector('#panel .panel-quote'),
    close: document.querySelector('#panel .panel-close'),
    leader: document.getElementById('leader'),
    leaderLine: document.querySelector('#leader line'),
    leaderDot: document.querySelector('#leader circle'),
    list: document.getElementById('hotspot-list'),
    listNav: document.getElementById('worry-list'),
    listToggle: document.getElementById('list-toggle'),
    whisper: document.getElementById('whisper'),
    hideCard: document.querySelector('#panel .panel-hide'),
    inspect: document.getElementById('inspect'),
    inspectHint: document.querySelector('#inspect .inspect-hint'),
    inspectParts: document.querySelector('#inspect .inspect-parts'),
    inspectBack: document.querySelector('#inspect .inspect-back'),
    showCard: document.getElementById('show-card'),
  }

  // The visible "List" button: the same worries as plain buttons, for anyone who can't
  // or would rather not hunt for small objects (touch, low vision, motor, switch access)
  const listOpen = () => ui.listNav.classList.contains('open')
  function setListOpen(open, moveFocus = false) {
    ui.listNav.classList.toggle('open', open)
    document.body.classList.toggle('list-open', open) // the phone pad steps aside for the sheet
    ui.listToggle.setAttribute('aria-expanded', String(open))
    if (open && moveFocus) ui.list.querySelector('button')?.focus({ preventScroll: true })
  }
  // detail 0 = activated from the keyboard: take focus into the list. A tap or click doesn't.
  ui.listToggle.addEventListener('click', (e) => setListOpen(!listOpen(), e.detail === 0))
  const chooseFromList = (fn) => () => {
    if (listOpen()) setListOpen(false)
    fn()
  }
  ui.total.textContent = hotspots.length
  // The counter's string of lights: one bulb per worry, lit as each is read
  const bulbs = document.querySelector('.hud-count .bulbs')
  bulbs?.replaceChildren(...hotspots.map(() => document.createElement('i')))

  const raycaster = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const pickables = []
  const byMesh = new Map()

  // Every lit material of an object shares one glow uniform, so the object lights up as one
  function prepareGlow(h) {
    h.hl = { amount: { value: 0 }, color: { value: GLOW_COLOR } }
    const mats = new Set(h.meshes.flatMap((m) => m.material).filter((mat) => mat.isMeshStandardMaterial)) // flat: a box can carry one material per face
    for (const mat of mats) addHighlight(mat, h.hl)
    h.phase = Math.random() * Math.PI * 2
  }

  for (const h of hotspots) {
    for (const m of h.meshes) {
      pickables.push(m)
      byMesh.set(m, h)
    }
    prepareGlow(h)

    // Keyboard / screen-reader access: one real button per worry
    const li = document.createElement('li')
    const btn = document.createElement('button')
    btn.textContent = content.worries[h.id]?.title ?? h.id
    const state = document.createElement('span')
    state.className = 'list-state'
    btn.append(state)
    h.listButton = btn
    btn.addEventListener('click', chooseFromList(() => focus(h)))
    li.append(btn)
    ui.list.append(li)
  }

  // Extras: things on the roof that aren't worries (the radio, the cat, his tea...). Same
  // hover glow, but a click runs their action and whispers a line beside them instead of
  // opening a story, and they don't count toward 7.
  if (extras.length) {
    const sub = document.createElement('li')
    sub.className = 'list-sub'
    sub.textContent = 'Also around you'
    ui.list.append(sub)
  }
  for (const x of extras) {
    x.isExtra = true
    x.said = 0
    for (const m of x.meshes) {
      pickables.push(m)
      byMesh.set(m, x)
    }
    prepareGlow(x)
    for (const part of x.parts ?? []) {
      part.hl = { amount: { value: 0 }, color: { value: GLOW_COLOR } }
      for (const m of part.glow) addHighlight(m.material, part.hl)
    }
    if (x.listed === false) continue // passing boats: flavour, not something to hunt for
    const li = document.createElement('li')
    const btn = document.createElement('button')
    btn.textContent = x.label
    btn.addEventListener('click', chooseFromList(() => activate(x)))
    li.append(btn)
    ui.list.append(li)
  }

  // A line that appears beside a thing for a few seconds, then fades (also read out politely)
  let whisperFor = null
  let whisperTimer = 0
  function whisper(h, text) {
    ui.whisper.textContent = text
    ui.whisper.classList.remove('show')
    void ui.whisper.offsetWidth // restart the fade-in
    ui.whisper.classList.add('show')
    whisperFor = h
    clearTimeout(whisperTimer)
    whisperTimer = setTimeout(() => {
      ui.whisper.classList.remove('show')
      whisperFor = null
    }, 3600)
  }
  function activate(x) {
    if (!active) return
    if (x.focus) return focus(x) // it has a close-up of its own: go and look
    x.onClick?.()
    if (x.lines?.length) whisper(x, x.lines[x.said++ % x.lines.length])
  }

  const found = new Set()
  let hovered = null
  let focused = null // the hotspot whose story is open
  let spot = null // the one the guided tour is pointing at
  let tween = null // { from:{p,t}, to:{p,t}, k, onDone }
  let unlocked = false
  let homePose = null
  let pointerDown = null
  let quiet = false // just watching: the worries stop calling for attention
  let active = true // false while the journey has the camera: no clicks, hovers or glides start

  function setHover(h) {
    if (hovered === h) return
    hovered = h
    canvas.style.cursor = h ? 'pointer' : ''
  }

  const _v = new THREE.Vector3()
  const TOUCH_SLOP_PX = 36 // a fingertip is ~10 mm: forgive near misses on touch

  function worldAnchor(h, out) {
    if (h.anchor) return h.group.localToWorld(out.copy(h.anchor))
    // extras: centre of their meshes
    return new THREE.Box3().setFromObject(h.meshes[0].parent).getCenter(out)
  }

  /** Where a hotspot sits on screen, in CSS pixels (null if behind the camera) */
  function screenPoint(h) {
    const rect = canvas.getBoundingClientRect()
    worldAnchor(h, _v).project(camera)
    if (_v.z > 1) return null
    return { x: ((_v.x + 1) / 2) * rect.width + rect.left, y: ((1 - _v.y) / 2) * rect.height + rect.top }
  }

  function pick(e) {
    const rect = canvas.getBoundingClientRect()
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    const hit = raycaster.intersectObjects(pickables, false)[0]
    if (hit) return byMesh.get(hit.object)
    if (e.pointerType !== 'touch') return null
    // Missed with a finger: take the nearest worry (or extra) whose anchor is close on screen
    let best = null
    let bestD = TOUCH_SLOP_PX
    for (const h of [...hotspots, ...extras]) {
      const p = screenPoint(h)
      if (!p) continue
      const d = Math.hypot(p.x - e.clientX, p.y - e.clientY)
      if (d < bestD) {
        bestD = d
        best = h
      }
    }
    return best
  }

  function moveCamera(to, onDone) {
    const from = { p: camera.position.clone(), t: controls.target.clone() }
    if (prefs.reduceMotion) {
      camera.position.copy(to.p)
      controls.target.copy(to.t)
      camera.lookAt(to.t)
      onDone?.()
      return
    }
    tween = { from, to, k: 0, onDone }
  }

  // Wide screens: the card sits to the right, so frame the object in the left third.
  // Narrow / short screens: the card rises from the bottom, so frame the object high.
  const sideLayout = () => innerWidth >= 760 && innerHeight > 500

  let returnFocus = null // where keyboard focus goes back to when the story closes

  function focus(h) {
    if (!active || focused || tween) return
    const from = document.activeElement
    returnFocus = from && ui.listNav.contains(from) ? ui.listToggle : from
    setHover(null)
    homePose = { p: camera.position.clone(), t: controls.target.clone() }
    controls.enabled = false
    focused = h
    const p = h.focus.position
    const aim = h.focus.target.clone()
    const dist = p.distanceTo(aim)
    if (h.isExtra) {
      // an object you operate (the radio): keep it dead centre
    } else if (sideLayout()) {
      const forward = aim.clone().sub(p).normalize()
      const right = forward.clone().cross(camera.up).normalize()
      const halfW = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect
      aim.addScaledVector(right, dist * halfW * 0.32)
    } else {
      aim.y -= Math.min(dist * 0.17, 0.45) // capped: the far "view" target stays level
    }
    focusPose = { p: p.clone(), t: aim }
    moveCamera(focusPose, () => (h.isExtra ? openInspect(h) : openPanel(h)))
  }

  // Close-up of something you operate rather than read (the radio): no card, just a hint, a
  // real button for each control (keyboard, screen reader, big thumbs) and a way back.
  // The controls on the object itself glow and can be pressed directly.
  let hoveredPart = null
  function openInspect(x) {
    ui.inspectHint.textContent = x.hint ?? ''
    ui.inspectParts.replaceChildren(
      ...(x.parts ?? []).map((part) => {
        const b = document.createElement('button')
        b.className = 'ghost-button'
        b.textContent = part.label
        b.addEventListener('click', () => pressPart(x, part))
        return b
      }),
    )
    ui.inspect.hidden = false
    document.body.classList.add('inspecting')
    requestAnimationFrame(() => ui.inspect.classList.add('open'))
    ui.inspectBack.focus({ preventScroll: true })
  }
  function pressPart(x, part) {
    const said = part.onClick?.()
    if (said) whisper(x, said)
  }
  function pickPart(e) {
    if (!focused?.parts) return null
    const rect = canvas.getBoundingClientRect()
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndc, camera)
    let best = null
    let bestD = Infinity
    for (const part of focused.parts) {
      const hit = raycaster.intersectObjects(part.meshes, false)[0]
      if (hit && hit.distance < bestD) {
        bestD = hit.distance
        best = part
      }
    }
    return best
  }
  ui.inspectBack.addEventListener('click', () => closePanel())

  // "Hide card": the story steps aside so you can just look. The view is yours to turn
  // (from where the close-up stands); things across the water still answer a tap.
  let focusPose = null
  let cardHidden = false
  function hideCard() {
    if (!focused || tween || cardHidden) return
    cardHidden = true
    ui.panel.classList.add('card-hidden')
    ui.leader.classList.remove('show')
    document.body.classList.add('card-hidden')
    controls.enabled = true
    ui.showCard.hidden = false
    ui.showCard.focus({ preventScroll: true })
  }
  function showCard(after) {
    if (!cardHidden) return after?.()
    cardHidden = false
    controls.enabled = false
    ui.showCard.hidden = true
    document.body.classList.remove('card-hidden')
    ui.panel.classList.remove('card-hidden')
    if (after) return after()
    moveCamera({ p: focusPose.p, t: focusPose.t }, () => {
      placeLeader()
      ui.close.focus({ preventScroll: true })
    })
  }
  ui.hideCard.addEventListener('click', hideCard)
  ui.showCard.addEventListener('click', () => showCard())

  // The quote appears a word at a time, as if he's saying it (CSS staggers each word)
  function setQuote(text) {
    ui.quote.replaceChildren(
      ...text.split(/(\s+)/).map((w, i) => {
        if (/^\s+$/.test(w)) return document.createTextNode(w)
        const s = document.createElement('span')
        s.className = 'word'
        s.style.setProperty('--i', i / 2)
        s.textContent = w
        return s
      }),
    )
  }

  function openPanel(h) {
    const w = content.worries[h.id] ?? { title: h.id, caption: '', quote: '' }
    if (!found.has(h.id)) {
      found.add(h.id)
      ui.count.textContent = found.size
      bulbs?.children[found.size - 1]?.classList.add('lit')
      h.listButton.dataset.found = ''
      h.listButton.querySelector('.list-state').textContent = ' (read)'
    }
    ui.arabic.textContent = w.arabic ?? ''
    // Glossary (shown only when that setting is on): how the name is said, and any Egyptian
    // words in this story
    const words = Object.entries(GLOSSARY).filter(([word]) => new RegExp('\\b' + word + '\\b').test(w.caption + ' ' + w.quote + ' ' + w.title))
    ui.gloss.replaceChildren(
      ...[w.said && [w.arabic, w.said], ...words].filter(Boolean).map(([term, meaning]) => {
        const line = document.createElement('span')
        const b = document.createElement('b')
        b.textContent = term
        if (term === w.arabic) b.lang = 'ar'
        line.append(b, ' ', meaning)
        return line
      }),
    )
    ui.progress.textContent = `${found.size} of ${hotspots.length}`
    ui.caption.textContent = w.caption
    ui.title.textContent = w.title
    setQuote(w.quote)
    ui.panel.classList.toggle('side', sideLayout())
    ui.panel.hidden = false
    document.body.classList.add('panel-open') // hides the hint, dims the edges of the scene
    requestAnimationFrame(() => {
      ui.panel.classList.add('open')
      placeLeader()
    })
    ui.close.focus({ preventScroll: true })
  }

  // The thin line from the object to the card's nearest edge, with a ring on the object
  function placeLeader() {
    if (!focused) return
    const p = screenPoint(focused)
    const r = ui.card.getBoundingClientRect()
    if (!p || !r.width) {
      ui.leader.classList.remove('show')
      return
    }
    const side = ui.panel.classList.contains('side')
    const end = side ? { x: r.left, y: THREE.MathUtils.clamp(p.y, r.top + 28, r.bottom - 28) } : { x: THREE.MathUtils.clamp(p.x, r.left + 28, r.right - 28), y: r.top }
    ui.leaderLine.setAttribute('x1', p.x)
    ui.leaderLine.setAttribute('y1', p.y)
    ui.leaderLine.setAttribute('x2', end.x)
    ui.leaderLine.setAttribute('y2', end.y)
    ui.leaderDot.setAttribute('cx', p.x)
    ui.leaderDot.setAttribute('cy', p.y)
    ui.leader.style.setProperty('--len', Math.hypot(end.x - p.x, end.y - p.y).toFixed(0))
    ui.leader.classList.add('show')
  }
  addEventListener('resize', () => {
    if (!focused || tween) return
    ui.panel.classList.toggle('side', sideLayout())
    requestAnimationFrame(placeLeader)
  })

  function closePanel() {
    if (!focused || tween) return
    if (cardHidden) {
      cardHidden = false
      ui.showCard.hidden = true
      document.body.classList.remove('card-hidden')
      ui.panel.classList.remove('card-hidden')
      controls.enabled = false
    }
    ui.panel.classList.remove('open')
    ui.leader.classList.remove('show')
    document.body.classList.remove('panel-open', 'inspecting')
    ui.inspect.classList.remove('open')
    ui.inspect.hidden = true
    hoveredPart = null
    setTimeout(() => (ui.panel.hidden = !ui.panel.classList.contains('open')), 450)
    const h = focused
    moveCamera(homePose, () => {
      focused = null
      controls.enabled = true
      if (returnFocus instanceof HTMLElement && returnFocus !== document.body) returnFocus.focus({ preventScroll: true })
      returnFocus = null
      if (!unlocked && found.size >= unlockAt) unlock()
    })
    return h
  }

  function unlock() {
    if (unlocked) return
    unlocked = true
    ui.skip.hidden = true
    onUnlock?.()
  }

  ui.close.addEventListener('click', closePanel)
  ui.skip.addEventListener('click', () => {
    if (focused) closePanel()
    unlock()
  })
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.body.classList.contains('touring')) return
    if (listOpen()) {
      setListOpen(false)
      ui.listToggle.focus()
    } else closePanel()
  })

  // Click vs drag: only a short, still press counts as a click (dragging turns the view)
  canvas.addEventListener('pointerdown', (e) => (pointerDown = { x: e.clientX, y: e.clientY }))
  canvas.addEventListener('pointerup', (e) => {
    if (!active) {
      pointerDown = null
      return
    }
    if (!pointerDown) return
    const moved = Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y)
    pointerDown = null
    if (moved > (e.pointerType === 'touch' ? 12 : 6)) return
    if (listOpen()) {
      setListOpen(false) // tapping the scene dismisses the list
      return
    }
    if (focused?.isExtra) {
      // Inside the radio's close-up: taps land on its knobs
      if (tween) return
      const part = pickPart(e)
      if (part) pressPart(focused, part)
      return
    }
    if (focused && cardHidden) {
      // Card put aside: taps can still wake the cat, a felucca, the tower...
      const h = pick(e)
      if (h?.isExtra) activate(h)
      return
    }
    if (focused) {
      closePanel() // clicking the scene while reading = back to the roof
      return
    }
    const h = pick(e)
    if (h?.isExtra) activate(h)
    else if (h) focus(h)
    else onTapEmpty?.(e) // the floor: walk there
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!active) return
    if (focused?.isExtra && !tween && e.pointerType !== 'touch') {
      hoveredPart = pickPart(e)
      canvas.style.cursor = hoveredPart ? 'pointer' : ''
      return
    }
    if ((focused && !cardHidden) || tween || e.buttons || e.pointerType === 'touch') return
    const h = pick(e)
    setHover(focused && h && !h.isExtra ? null : h)
    if (!focused) onHoverEmpty?.(h ? null : e)
  })

  const byId = (id) => [...hotspots, ...extras].find((h) => h.id === id)

  return {
    get found() {
      return found.size
    },
    /** The camera belongs to a close-up (gliding, or a story open with its card showing) */
    get busy() {
      return !!((focused && !cardHidden) || tween)
    },
    /** A story is open (card showing or not): no walking about */
    /** What's in front of the camera right now (for describing the scene) */
    get current() {
      return focused ? { id: focused.id, isExtra: !!focused.isExtra, cardHidden } : null
    },
    get reading() {
      return !!focused
    },
    /** While a story card is up (and the camera has arrived): how far away the object is */
    get focusDistance() {
      return focused && !tween && !cardHidden ? camera.position.distanceTo(worldAnchor(focused, _v)) : 0
    },
    set quiet(v) {
      quiet = v
    },
    /** false while the journey has the camera: input is ignored and every glow goes out */
    set enabled(v) {
      active = v
      if (v) return
      setHover(null)
      hoveredPart = null
      canvas.style.cursor = ''
      for (const h of [...hotspots, ...extras]) {
        h.hl.amount.value = 0
        for (const part of h.parts ?? []) part.hl.amount.value = 0
      }
    },
    /** Close the list and any open story (the journey is starting) */
    close() {
      if (listOpen()) setListOpen(false)
      if (focused) closePanel()
    },
    /** Guided tour: make one object glow brightly (null to stop) */
    spotlight(id) {
      spot = id ? byId(id) : null
    },
    /** Guided tour: where a hotspot is on screen right now */
    screenPoint(id) {
      const h = byId(id)
      return h ? screenPoint(h) : null
    },
    /** Guided tour: an unread worry that's on screen, the big easy-to-read ones first */
    nearestUnread() {
      const margin = 40
      for (const id of ['sketchbook', 'shirt', 'tea', 'pigeons', 'envelope', 'phone']) {
        const h = byId(id)
        if (!h || found.has(id)) continue
        const p = screenPoint(h)
        if (p && p.x > margin && p.x < innerWidth - margin && p.y > margin && p.y < innerHeight - margin) return id
      }
      return null
    },
    update(dt, t) {
      const k = 1 - Math.exp(-8 * Math.min(dt, 0.1))
      for (const h of [...hotspots, ...extras]) {
        // Unread worries breathe; hover blooms; the open one keeps a gentle glow
        let want = 0
        if (!h.isExtra && !found.has(h.id) && !quiet) want = prefs.reduceMotion ? 0.45 : 0.28 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.1 + h.phase))
        if (h === focused) want = h.setGlow || h.isExtra ? 0 : 0.2 // the view's glow would sit in front of the lens
        if (h === hovered) want = 1.3
        if (h === spot) want = 1.1 + (prefs.reduceMotion ? 0 : 0.35 * Math.sin(t * 4))
        h.hl.amount.value += (want - h.hl.amount.value) * k
        h.setGlow?.(h.hl.amount.value)
        // Its controls: lit softly while you're up close, brighter under the pointer
        for (const part of h.parts ?? []) {
          const lit = h === focused && !tween ? (part === hoveredPart ? 1.4 : prefs.reduceMotion ? 0.4 : 0.3 + 0.2 * Math.sin(t * 2.4)) : 0
          part.hl.amount.value += (lit - part.hl.amount.value) * k
        }
      }
      if (whisperFor) {
        // beside the thing, but always on screen (the street is often below the parapet)
        const p = screenPoint(whisperFor) ?? { x: innerWidth / 2, y: innerHeight * 0.82 }
        const x = Math.min(Math.max(p.x, 150), innerWidth - 150)
        const y = Math.min(Math.max(p.y, 120), innerHeight - 40)
        ui.whisper.style.transform = `translate(${x}px, ${y}px)`
      }
      if (tween) {
        tween.k = Math.min(1, tween.k + dt / FOCUS_SECONDS)
        const e = ease(tween.k)
        camera.position.lerpVectors(tween.from.p, tween.to.p, e)
        controls.target.lerpVectors(tween.from.t, tween.to.t, e)
        camera.lookAt(controls.target)
        if (tween.k >= 1) {
          const done = tween.onDone
          tween = null
          done?.()
        }
      }
    },
  }
}
