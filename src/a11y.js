import { prefs, setPref, resetPrefs, onPrefs } from './prefs.js'

/**
 * The accessibility panel: a modal dialog of switches bound to prefs.js. Built from real
 * form controls (checkboxes with role="switch", radio buttons), so keyboards, screen readers
 * and voice control get labels, states and Space/arrow keys for free.
 *
 * Opening moves focus into the dialog; Tab stays inside; Escape or Done closes it and focus
 * goes back to the button that opened it.
 */
export function createA11yPanel() {
  const root = document.getElementById('a11y')
  const opener = document.getElementById('a11y-open')
  const switches = [...root.querySelectorAll('input[data-pref]')]
  const radios = [...root.querySelectorAll('input[name="highlight"]')]
  let returnFocus = null

  function sync() {
    for (const s of switches) s.checked = !!prefs[s.dataset.pref]
    for (const r of radios) r.checked = r.value === prefs.highlight
  }

  for (const s of switches) s.addEventListener('change', () => setPref(s.dataset.pref, s.checked))
  for (const r of radios) r.addEventListener('change', () => r.checked && setPref('highlight', r.value))
  root.querySelector('.a11y-reset').addEventListener('click', resetPrefs)
  onPrefs(sync)

  function open() {
    if (!root.hidden) return
    returnFocus = document.activeElement
    sync()
    root.hidden = false
    document.body.classList.add('a11y-open')
    requestAnimationFrame(() => root.classList.add('open'))
    switches[0].focus({ preventScroll: true })
  }

  function close() {
    if (root.hidden) return
    root.classList.remove('open')
    document.body.classList.remove('a11y-open')
    root.hidden = true
    const back = returnFocus instanceof HTMLElement && returnFocus !== document.body && document.contains(returnFocus) ? returnFocus : opener
    back.focus({ preventScroll: true })
  }

  opener.addEventListener('click', open)
  root.querySelector('.a11y-close').addEventListener('click', close)
  // A click on the dimmed backdrop (outside the card) closes it too
  root.addEventListener('click', (e) => e.target === root && close())

  root.addEventListener('keydown', (e) => {
    // Keys pressed in here stay in here: the camera, the journey and the story listen on window
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (e.key !== 'Tab') return
    const items = [...root.querySelectorAll('input, button')].filter((el) => !el.disabled && el.offsetParent !== null)
    // radio groups count as one stop: only the checked one is in the tab order
    const stops = items.filter((el) => el.type !== 'radio' || el.checked)
    const i = stops.indexOf(document.activeElement.type === 'radio' ? stops.find((el) => el.name === 'highlight') : document.activeElement)
    if (e.shiftKey && i <= 0) {
      e.preventDefault()
      stops.at(-1).focus()
    } else if (!e.shiftKey && i === stops.length - 1) {
      e.preventDefault()
      stops[0].focus()
    }
  })

  return { open, close }
}
