/**
 * The story's states, in order. Only one is active at a time; stages and UI react to it.
 *
 *  intro       loading done, "enter" screen (unlocks audio)
 *  explore     on the roof, clicking his worries; scroll locked
 *  unlocked    enough found: he looks up, scroll hint appears
 *  ascending   scrolling up: roof → city → clouds → space
 *  orbit       arrived; the closing line
 *  descending  scrolling back down to the roof
 *  ending      he walks inside, door closes, title
 */
export const STATES = ['intro', 'explore', 'unlocked', 'ascending', 'orbit', 'descending', 'ending']

export function createStory(initial = 'intro') {
  let state = initial
  const listeners = new Set()
  return {
    get state() {
      return state
    },
    is: (...names) => names.includes(state),
    go(next) {
      if (!STATES.includes(next)) throw new Error(`Unknown story state "${next}"`)
      if (next === state) return
      const prev = state
      state = next
      document.body.dataset.story = next
      for (const fn of listeners) fn(next, prev)
    },
    onChange(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
