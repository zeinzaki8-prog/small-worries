/**
 * Accessibility preferences: one live store the whole site reads from.
 *
 * Defaults come from the visitor's own device settings where there is one (reduced motion,
 * more contrast, a touch screen), so most people never need to open the panel. Choices are
 * remembered in this browser. Each setting is also mirrored as a class on <body>, so CSS can
 * respond without any JavaScript:
 *
 *   pauseMotion   a11y-still     the scene stops moving (WCAG 2.2.2 Pause, Stop, Hide)
 *   reduceMotion  a11y-calm      no camera glides, sway, bob or word-by-word text (2.3.3)
 *   turnButtons   a11y-turn      on-screen arrows to look around without dragging (2.5.7)
 *   touchControls a11y-pad       phone-game controls: joystick to walk, Run button; drag to look
 *   keyWalk       (none)         W A S D walking; can be switched off (2.1.4)
 *   largeText     a11y-large     everything in the interface a size up (1.4.4)
 *   highContrast  a11y-contrast  solid backgrounds, brighter borders and text (1.4.6)
 *   highlight     data-highlight colour of the glow on things you haven't read yet
 *   glossary      a11y-gloss     Egyptian words on the story cards explained (3.1.3)
 *   flightSound   (none)         the wind on the way up; on by default, can be stopped (1.4.2)
 */
const STORAGE_KEY = 'small-worries:a11y'

const media = (q) => typeof matchMedia === 'function' && matchMedia(q).matches

function deviceDefaults() {
  return {
    pauseMotion: false,
    reduceMotion: media('(prefers-reduced-motion: reduce)'),
    turnButtons: false, // on phones you drag to look, like a game; this is the no-drag option
    touchControls: media('(pointer: coarse)'),
    keyWalk: true,
    largeText: false,
    highContrast: media('(prefers-contrast: more)'),
    highlight: 'warm', // 'warm' | 'blue' | 'white'
    glossary: false,
    flightSound: true, // the wind on the way up; a switch so it can be stopped (1.4.2)
  }
}

const CLASSES = {
  pauseMotion: 'a11y-still',
  reduceMotion: 'a11y-calm',
  turnButtons: 'a11y-turn',
  touchControls: 'a11y-pad',
  largeText: 'a11y-large',
  highContrast: 'a11y-contrast',
  glossary: 'a11y-gloss',
}

function load() {
  const base = deviceDefaults()
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}')
    for (const k of Object.keys(base)) if (k in saved && typeof saved[k] === typeof base[k]) base[k] = saved[k]
  } catch {
    /* private mode or bad data: use the device defaults */
  }
  return base
}

const state = load()
const listeners = new Set()

function apply() {
  const body = document.body
  for (const [k, cls] of Object.entries(CLASSES)) body.classList.toggle(cls, !!state[k])
  body.dataset.highlight = state.highlight
  // rem sizes follow the root element, so larger text is set there
  document.documentElement.classList.toggle('a11y-large', state.largeText)
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* fine: just not remembered */
  }
}

/** Live, read-only view: prefs.reduceMotion etc. always gives the current value */
export const prefs = Object.freeze(Object.defineProperties({}, Object.fromEntries(Object.keys(state).map((k) => [k, { get: () => state[k], enumerable: true }]))))

export function setPref(key, value) {
  if (!(key in state) || state[key] === value) return
  state[key] = value
  apply()
  save()
  for (const fn of listeners) fn(key, value, state)
}

/** Back to whatever the device asks for (and forget the saved choices) */
export function resetPrefs() {
  const d = deviceDefaults()
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* nothing saved */
  }
  for (const k of Object.keys(d)) {
    if (state[k] === d[k]) continue
    state[k] = d[k]
    for (const fn of listeners) fn(k, d[k], state)
  }
  apply()
}

export function onPrefs(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

apply()
