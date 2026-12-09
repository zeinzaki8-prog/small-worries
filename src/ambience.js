/**
 * The sound of Cairo from eight floors up, synthesised live (no audio files):
 *
 *   hum      the city's low roar: deep filtered noise, breathing slowly
 *   traffic  the corniche below: mid-band noise in long swells, drifting left and right
 *   breeze   wind off the river, a whistle that comes and goes in gusts
 *   horns    Cairo's horns, short two-tone beeps far off, now and then a double
 *
 * And the journey up (setFlight, from the scroll position and its speed):
 *
 *   rush     wind tearing past: a band of noise that rises in pitch and level with speed,
 *            swinging slowly between the ears
 *   roar     a low rumble under it, buffeting hard inside the cloud
 *   hush     above the cloud it all thins away to a faint, deep drone: the quiet of height
 *
 * The city sits low in the mix under the radio and never starts on its own: only the
 * speaker button turns it on (and the choice is remembered for next time). The flight's
 * wind plays by default, from the first time the visitor taps or presses a key (browsers
 * allow no sound before that), and has its own switch in the accessibility panel.
 */
import { prefs } from './prefs.js'
const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
const STORAGE_KEY = 'small-worries:city-sound'

export function createAmbience() {
  let ctx = null
  let master = null
  let level = 1 // scene level (fades out toward orbit)
  let on = false
  let started = false
  let hornTimer = 0
  let hornOut = null
  let fly = null // the flight's nodes (build)
  const flyTarget = {} // last values sent, so each frame only touches what changed
  const listeners = new Set()

  function wanted() {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'on' // off unless they chose it
    } catch {
      return false
    }
  }
  function remember(v) {
    try {
      localStorage.setItem(STORAGE_KEY, v ? 'on' : 'off')
    } catch {
      /* fine: it just won't be remembered */
    }
  }

  function noiseBuffer(seconds = 4) {
    // Brown-ish noise: random walk, gently leaky so it stays centred
    const len = ctx.sampleRate * seconds
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch)
      let last = 0
      let peak = 0
      for (let i = 0; i < len; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) * 0.995
        d[i] = last
        peak = Math.max(peak, Math.abs(last))
      }
      for (let i = 0; i < len; i++) d[i] *= 0.25 / peak // normalised: quiet, never clipping
    }
    return buf
  }

  function loop(buffer, offset) {
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    src.start(0, offset)
    return src
  }

  // A value that wanders between lo and hi, retargeting every few seconds
  function wander(param, lo, hi, minS, maxS) {
    const step = () => {
      if (!ctx) return
      const s = minS + Math.random() * (maxS - minS)
      param.setTargetAtTime(lo + Math.random() * (hi - lo), ctx.currentTime, s / 3)
      setTimeout(step, s * 1000)
    }
    step()
  }

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)()
    master = ctx.createGain()
    master.gain.value = 0
    // No compressor: its automatic make-up gain pumped the rumble up. The levels are low
    // and the noise is normalised, so nothing can clip.
    master.connect(ctx.destination)
    const noise = noiseBuffer()

    // Hum
    const hum = ctx.createBiquadFilter()
    hum.type = 'lowpass'
    hum.frequency.value = 160
    const humGain = ctx.createGain()
    humGain.gain.value = 0.3
    loop(noise, 0).connect(hum).connect(humGain).connect(master)
    wander(humGain.gain, 0.2, 0.35, 4, 9)

    // Traffic swells
    const traffic = ctx.createBiquadFilter()
    traffic.type = 'bandpass'
    traffic.frequency.value = 520
    traffic.Q.value = 0.6
    const trafficGain = ctx.createGain()
    trafficGain.gain.value = 0.12
    const trafficPan = ctx.createStereoPanner()
    loop(noise, 1.3).connect(traffic).connect(trafficGain).connect(trafficPan).connect(master)
    wander(trafficGain.gain, 0.04, 0.16, 2.5, 7)
    wander(trafficPan.pan, -0.6, 0.6, 5, 11)
    wander(traffic.frequency, 380, 760, 4, 9)

    // Breeze
    const breeze = ctx.createBiquadFilter()
    breeze.type = 'bandpass'
    breeze.frequency.value = 900
    breeze.Q.value = 1.4
    const breezeGain = ctx.createGain()
    breezeGain.gain.value = 0.03
    loop(noise, 2.6).connect(breeze).connect(breezeGain).connect(master)
    wander(breezeGain.gain, 0.0, 0.05, 3, 8)
    wander(breeze.frequency, 600, 1400, 3, 7)

    // Horns go through a little echo, as if bouncing between buildings far away
    const hornBus = ctx.createGain()
    hornBus.gain.value = 0.5
    const hornTone = ctx.createBiquadFilter()
    hornTone.type = 'lowpass'
    hornTone.frequency.value = 1300
    const echo = ctx.createDelay(1)
    echo.delayTime.value = 0.17
    const feedback = ctx.createGain()
    feedback.gain.value = 0.28
    hornBus.connect(hornTone).connect(master)
    hornTone.connect(echo).connect(feedback).connect(echo)
    echo.connect(master)
    hornOut = hornBus

    // The flight has its own bus: the city's fades as you rise, this one takes over
    const flyOut = ctx.createGain()
    flyOut.gain.value = 0
    flyOut.connect(ctx.destination)
    const rushBand = ctx.createBiquadFilter()
    rushBand.type = 'bandpass'
    rushBand.frequency.value = 500
    rushBand.Q.value = 0.7
    const rushGain = ctx.createGain()
    rushGain.gain.value = 0
    const rushPan = ctx.createStereoPanner()
    loop(noise, 0.7).connect(rushBand).connect(rushGain).connect(rushPan).connect(flyOut)
    wander(rushPan.pan, -0.45, 0.45, 2, 5)
    const roarTone = ctx.createBiquadFilter()
    roarTone.type = 'lowpass'
    roarTone.frequency.value = 240
    const buffet = ctx.createGain() // the cloud's turbulence: quick, uneven swells
    buffet.gain.value = 1
    const roarGain = ctx.createGain()
    roarGain.gain.value = 0
    loop(noise, 3.1).connect(roarTone).connect(buffet).connect(roarGain).connect(flyOut)
    const droneGain = ctx.createGain()
    droneGain.gain.value = 0
    droneGain.connect(flyOut)
    for (const f of [55, 82.7]) {
      const o = ctx.createOscillator()
      o.frequency.value = f
      o.connect(droneGain)
      o.start()
    }
    fly = { out: flyOut, rushBand, rushGain, roarGain, buffet, droneGain }
  }

  // Turbulence while inside the cloud: swells every fraction of a second
  let buffeting = 0
  function buffetStep() {
    if (!fly || buffeting <= 0) return
    const depth = 0.65 * buffeting
    fly.buffet.gain.setTargetAtTime(1 - depth + Math.random() * depth * 1.6, ctx.currentTime, 0.06 + Math.random() * 0.08)
    setTimeout(buffetStep, 120 + Math.random() * 260)
  }

  function horn() {
    if (!ctx || !on) return
    const t0 = ctx.currentTime + 0.05
    const base = [330, 370, 392, 415, 440, 466][Math.floor(Math.random() * 6)]
    const pan = ctx.createStereoPanner()
    pan.pan.value = Math.random() * 1.6 - 0.8
    pan.connect(hornOut)
    const loud = 0.006 + Math.random() * 0.012 // far away, a few streets over
    const beeps = Math.random() < 0.35 ? 2 : Math.random() < 0.1 ? 3 : 1
    for (let b = 0; b < beeps; b++) {
      const start = t0 + b * 0.22
      const len = beeps > 1 ? 0.14 : 0.18 + Math.random() * 0.4
      const env = ctx.createGain()
      env.gain.setValueAtTime(0, start)
      env.gain.linearRampToValueAtTime(loud, start + 0.015)
      env.gain.setValueAtTime(loud, start + len)
      env.gain.linearRampToValueAtTime(0, start + len + 0.06)
      env.connect(pan)
      for (const f of [base, base * 1.26]) {
        const o = ctx.createOscillator()
        o.type = 'square'
        o.frequency.value = f
        o.connect(env)
        o.start(start)
        o.stop(start + len + 0.1)
      }
    }
  }

  function scheduleHorns() {
    clearTimeout(hornTimer)
    const next = () => {
      horn()
      hornTimer = setTimeout(next, 2500 + Math.random() * 7000)
    }
    hornTimer = setTimeout(next, 1500)
  }

  function apply() {
    if (!ctx) return
    master.gain.setTargetAtTime(on ? 0.35 * level : 0, ctx.currentTime, on ? 2 : 0.2)
  }

  const emit = () => listeners.forEach((fn) => fn(on))

  return {
    get on() {
      return on
    },
    /** Call from the first user gesture: wakes the audio (city still silent) for the flight */
    async prime() {
      if (!ctx) build()
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {})
      return ctx.state === 'running'
    },
    /** Call from a user gesture. Respects a remembered "off" unless force is set. */
    async start(force = false) {
      if (!force && !wanted()) return
      if (!ctx) build()
      if (ctx.state === 'suspended') await ctx.resume()
      on = true
      started = true
      remember(true)
      scheduleHorns()
      apply()
      emit()
    },
    stop() {
      on = false
      remember(false)
      clearTimeout(hornTimer)
      apply()
      emit()
    },
    toggle() {
      return on ? this.stop() : this.start(true)
    },
    get started() {
      return started
    },
    /**
     * The journey's sound. p: scroll position (0 roof ... 0.4 inside the cloud ... 1 orbit);
     * speed: how fast it is moving (0 still, 1 a brisk scroll).
     */
    setFlight(p, speed) {
      if (!fly) return
      const s = Math.min(speed, 1.5)
      const climb = smooth(0.06, 0.18, p) * (1 - smooth(0.56, 0.74, p)) // over the city, up to the top of the cloud
      const cloud = smooth(0.33, 0.37, p) * (1 - smooth(0.46, 0.52, p)) // inside it
      const space = smooth(0.55, 0.8, p) // above it all
      const want = {
        out: prefs.flightSound ? 0.32 : 0,
        // measured against the city (-44 dBFS): a brisk climb about 5 dB over it, the cloud 7
        rush: climb * (0.12 + 0.88 * s) * 2.2 + cloud * 0.6,
        pitch: 380 + 950 * s + 450 * cloud - 150 * space,
        roar: climb * (0.15 + 0.55 * s) * 0.6 + cloud * 0.4,
        drone: space * (1 - smooth(0.95, 1, p) * 0.4) * 0.035,
      }
      const t = ctx.currentTime
      const set = (key, param, value, tau) => {
        if (Math.abs((flyTarget[key] ?? -1) - value) < 0.004 * Math.max(1, value)) return
        flyTarget[key] = value
        param.setTargetAtTime(value, t, tau)
      }
      set('out', fly.out.gain, want.out, want.out ? 0.4 : 0.15)
      set('rush', fly.rushGain.gain, want.rush, 0.25)
      set('pitch', fly.rushBand.frequency, want.pitch, 0.35)
      set('roar', fly.roarGain.gain, want.roar, 0.3)
      set('drone', fly.droneGain.gain, want.drone, 1.5)
      const wasBuffeting = buffeting > 0
      buffeting = cloud * Math.min(1, 0.4 + s)
      if (buffeting > 0 && !wasBuffeting) buffetStep()
    },
    /** 1 on the roof, 0 in orbit */
    setLevel(v) {
      if (Math.abs(v - level) < 0.01) return
      level = v
      apply()
    },
    onChange(fn) {
      listeners.add(fn)
      fn(on)
      return () => listeners.delete(fn)
    },
  }
}
