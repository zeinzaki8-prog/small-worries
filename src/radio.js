import * as THREE from 'three'

/**
 * Radio el-Sateh: songs by the star singers of Cairo's first recording era (acoustic 78s,
 * c. 1909–1920, public domain), streamed from the Internet Archive's Great 78 Project and
 * heard as if from the radio on the roof.
 *
 * Audio graph:  <audio> → speaker EQ (small-radio band) → stereo pan → distance gain → scene
 * fade → output. Pan and distance follow the camera, so turning away from the radio moves it
 * across the stereo field; rising toward orbit fades it out (space stays silent).
 * Nothing plays until the visitor presses play (browsers require a gesture for audio).
 */
export async function createRadio({ url = 'content/radio.json', position }) {
  const data = await fetch(url).then((r) => r.json())
  const tracks = data.tracks
  const audio = new Audio()
  audio.preload = 'none'
  // The files are hotlinked from archive.org (which sends CORS headers). Without this the
  // Web Audio graph below would receive silence from a cross-origin source.
  audio.crossOrigin = 'anonymous'

  let ctx = null
  let pan = null
  let distanceGain = null
  let sceneGain = null
  let volumeGain = null
  // The volume knob steps round these; it starts in the middle
  const VOLUMES = [0.35, 0.75, 1.1]
  let volume = 1
  let index = 0
  let playing = false
  let sceneLevel = 1
  const listeners = new Set()
  const emit = () => listeners.forEach((fn) => fn(state()))

  const state = () => ({ playing, index, track: tracks[index], station: data.station, credit: data.credit, creditUrl: data.creditUrl })

  function buildGraph() {
    if (ctx) return
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    const src = ctx.createMediaElementSource(audio)
    // A little "small radio speaker" colour: trim the extreme lows and highs
    const low = ctx.createBiquadFilter()
    low.type = 'highpass'
    low.frequency.value = 140
    const high = ctx.createBiquadFilter()
    high.type = 'lowpass'
    high.frequency.value = 5200
    const body = ctx.createBiquadFilter()
    body.type = 'peaking'
    body.frequency.value = 1100
    body.gain.value = 3
    body.Q.value = 0.8
    pan = ctx.createStereoPanner()
    distanceGain = ctx.createGain()
    sceneGain = ctx.createGain()
    src.connect(low).connect(high).connect(body).connect(pan).connect(distanceGain).connect(sceneGain)
    volumeGain = ctx.createGain()
    volumeGain.gain.value = VOLUMES[volume]
    sceneGain.connect(volumeGain).connect(ctx.destination)
  }

  function load(i) {
    index = (i + tracks.length) % tracks.length
    audio.src = tracks[index].file
  }

  async function play() {
    buildGraph()
    if (ctx.state === 'suspended') await ctx.resume()
    if (!audio.src) load(index)
    try {
      await audio.play()
      playing = true
    } catch (err) {
      playing = false
      console.warn('Radio could not start', err)
    }
    emit()
  }

  function pause() {
    audio.pause()
    playing = false
    emit()
  }

  audio.addEventListener('ended', () => {
    load(index + 1)
    play()
  })
  audio.addEventListener('error', () => {
    // A track failed to load: skip it rather than going silent
    if (playing) {
      load(index + 1)
      play()
    }
  })

  const toRadio = new THREE.Vector3()
  const right = new THREE.Vector3()

  return {
    get playing() {
      return playing
    },
    get state() {
      return state()
    },
    onChange(fn) {
      listeners.add(fn)
      fn(state())
      return () => listeners.delete(fn)
    },
    toggle() {
      return playing ? pause() : play()
    },
    play,
    pause,
    next() {
      load(index + 1)
      return play()
    },
    /** The volume knob: quiet → medium → loud → quiet. Returns the new step (0, 1, 2). */
    cycleVolume() {
      volume = (volume + 1) % VOLUMES.length
      if (volumeGain) volumeGain.gain.setTargetAtTime(VOLUMES[volume], ctx.currentTime, 0.08)
      return volume
    },
    get trackCount() {
      return tracks.length
    },
    /** 1 on the roof, 0 in orbit: eased per frame in update() */
    setSceneLevel(v) {
      sceneLevel = THREE.MathUtils.clamp(v, 0, 1)
    },
    /** Spatialise against the camera every frame (cheap: two gain/pan values) */
    update(camera, dt) {
      if (!ctx || !position) return
      toRadio.copy(position).sub(camera.position)
      const dist = toRadio.length()
      toRadio.normalize()
      right.set(1, 0, 0).applyQuaternion(camera.quaternion)
      const k = 1 - Math.exp(-6 * Math.min(dt, 0.1))
      pan.pan.value += (THREE.MathUtils.clamp(toRadio.dot(right) * 0.75, -0.75, 0.75) - pan.pan.value) * k
      // Gentle falloff: full within 2 m, never below ~30% anywhere on the roof
      const g = THREE.MathUtils.clamp(2 / Math.max(dist, 2), 0.3, 1)
      distanceGain.gain.value += (g - distanceGain.gain.value) * k
      sceneGain.gain.value += (sceneLevel - sceneGain.gain.value) * (1 - Math.exp(-2 * Math.min(dt, 0.1)))
    },
  }
}
