import * as THREE from 'three'

/**
 * The opening screen while the city loads, and the error screen if it can't. Tracks
 * everything loaded through three's default LoadingManager (textures, models), so stages
 * don't have to report progress themselves: the title's string of bulbs lights up with it.
 */
export function createLoader() {
  const el = document.getElementById('intro')
  const bulbs = [...el.querySelectorAll('.intro-bulbs i')]
  const status = el.querySelector('.intro-status')
  let finished = false
  const light = (ratio) => {
    const n = Math.floor(ratio * bulbs.length + 0.001)
    bulbs.forEach((b, i) => b.classList.toggle('lit', i < n))
  }

  // the last bulb waits for the whole city; after that, orbit's textures load quietly behind
  THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => finished || light(total ? Math.min(loaded / total, 6 / 7) : 0)

  return {
    done() {
      finished = true
      light(1)
      status.textContent = 'Ready.'
      el.classList.add('ready')
    },
    fail(message, detail) {
      el.classList.add('error')
      status.textContent = message
      if (detail) console.error(detail)
    },
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return !!c.getContext('webgl2')
  } catch {
    return false
  }
}
