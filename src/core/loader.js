import * as THREE from 'three'

/**
 * Loading screen + error screen. Tracks everything loaded through three's default
 * LoadingManager (textures, models), so stages don't have to report progress themselves.
 */
export function createLoader() {
  const el = document.getElementById('loader')
  const bar = el.querySelector('.loader-bar span')
  const label = el.querySelector('.loader-label')

  THREE.DefaultLoadingManager.onProgress = (_url, loaded, total) => {
    bar.style.transform = `scaleX(${total ? loaded / total : 0})`
  }

  return {
    done() {
      bar.style.transform = 'scaleX(1)'
      el.classList.add('hidden')
    },
    fail(message, detail) {
      el.classList.add('error')
      label.textContent = message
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
