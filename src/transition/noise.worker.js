/*
 * Builds the tileable 3D noise the clouds are carved from, off the main thread so the roof
 * never stutters while it's made. 64³ voxels, two channels:
 *
 *   R  Perlin-Worley: soft rolling Perlin noise pushed into Worley's round cells, which
 *      gives clouds their billowing, cauliflower shapes (Schneider, "The real-time
 *      volumetric cloudscapes of Horizon: Zero Dawn", 2015)
 *   G  Worley fBm at higher frequency: eats into the edges for the wispy detail
 *
 * Everything wraps at the edges, so the texture repeats without seams.
 */

const N = 64

function mulberry32(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- Worley (cellular): distance to the nearest random point, cells wrap -----------------
function worleyOctave(cells, rng) {
  const pts = new Float32Array(cells * cells * cells * 3)
  for (let i = 0; i < pts.length; i++) pts[i] = rng()
  return (x, y, z) => {
    // x, y, z in 0..1
    const fx = x * cells
    const fy = y * cells
    const fz = z * cells
    const cx = Math.floor(fx)
    const cy = Math.floor(fy)
    const cz = Math.floor(fz)
    let best = 9
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ix = (cx + dx + cells) % cells
          const iy = (cy + dy + cells) % cells
          const iz = (cz + dz + cells) % cells
          const k = ((iz * cells + iy) * cells + ix) * 3
          const px = cx + dx + pts[k] - fx
          const py = cy + dy + pts[k + 1] - fy
          const pz = cz + dz + pts[k + 2] - fz
          const d = px * px + py * py + pz * pz
          if (d < best) best = d
        }
      }
    }
    return Math.max(0, 1 - Math.sqrt(best)) // inverted: 1 at the points, the "puffs"
  }
}

// --- Perlin (gradient) noise with a period ------------------------------------------------
function perlinOctave(period, rng) {
  const g = new Float32Array(period * period * period * 3)
  for (let i = 0; i < g.length; i += 3) {
    // random unit vector
    const u = rng() * 2 - 1
    const a = rng() * Math.PI * 2
    const s = Math.sqrt(1 - u * u)
    g[i] = s * Math.cos(a)
    g[i + 1] = s * Math.sin(a)
    g[i + 2] = u
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)
  const dotG = (ix, iy, iz, x, y, z) => {
    const k = (((iz % period) * period + (iy % period)) * period + (ix % period)) * 3
    return g[k] * x + g[k + 1] * y + g[k + 2] * z
  }
  return (x, y, z) => {
    const fx = x * period
    const fy = y * period
    const fz = z * period
    const ix = Math.floor(fx)
    const iy = Math.floor(fy)
    const iz = Math.floor(fz)
    const tx = fx - ix
    const ty = fy - iy
    const tz = fz - iz
    const u = fade(tx)
    const v = fade(ty)
    const w = fade(tz)
    const lerp = (a, b, t) => a + (b - a) * t
    const x0 = lerp(dotG(ix, iy, iz, tx, ty, tz), dotG(ix + 1, iy, iz, tx - 1, ty, tz), u)
    const x1 = lerp(dotG(ix, iy + 1, iz, tx, ty - 1, tz), dotG(ix + 1, iy + 1, iz, tx - 1, ty - 1, tz), u)
    const x2 = lerp(dotG(ix, iy, iz + 1, tx, ty, tz - 1), dotG(ix + 1, iy, iz + 1, tx - 1, ty, tz - 1), u)
    const x3 = lerp(dotG(ix, iy + 1, iz + 1, tx, ty - 1, tz - 1), dotG(ix + 1, iy + 1, iz + 1, tx - 1, ty - 1, tz - 1), u)
    return lerp(lerp(x0, x1, v), lerp(x2, x3, v), w) // about -0.9..0.9
  }
}

const remap = (v, a, b, c, d) => c + ((v - a) / (b - a)) * (d - c)
const clamp01 = (v) => Math.min(1, Math.max(0, v))

function build(seed = 7) {
  const rng = mulberry32(seed)
  const p = [perlinOctave(4, rng), perlinOctave(8, rng), perlinOctave(16, rng)]
  const wShape = [worleyOctave(4, rng), worleyOctave(8, rng), worleyOctave(16, rng)]
  const wDetail = [worleyOctave(8, rng), worleyOctave(16, rng), worleyOctave(32, rng)]
  const out = new Uint8Array(N * N * N * 2)
  const raw = new Float32Array(N * N * N * 2)
  for (let z = 0; z < N; z++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x + 0.5) / N
        const v = (y + 0.5) / N
        const w = (z + 0.5) / N
        const perlin = clamp01(0.5 + 0.5 * (p[0](u, v, w) * 0.6 + p[1](u, v, w) * 0.28 + p[2](u, v, w) * 0.12) * 1.3)
        const wf = wShape[0](u, v, w) * 0.625 + wShape[1](u, v, w) * 0.25 + wShape[2](u, v, w) * 0.125
        const pw = clamp01(remap(perlin, wf - 1, 1, 0, 1))
        const detail = wDetail[0](u, v, w) * 0.625 + wDetail[1](u, v, w) * 0.25 + wDetail[2](u, v, w) * 0.125
        const i = ((z * N + y) * N + x) * 2
        raw[i] = pw
        raw[i + 1] = detail
      }
    }
  }
  // Stretch each channel to the full 0..1 range: the shapes need contrast for the
  // coverage threshold to carve gaps instead of a featureless overcast
  for (let c = 0; c < 2; c++) {
    let lo = Infinity
    let hi = -Infinity
    for (let i = c; i < raw.length; i += 2) {
      lo = Math.min(lo, raw[i])
      hi = Math.max(hi, raw[i])
    }
    for (let i = c; i < raw.length; i += 2) out[i] = Math.round(((raw[i] - lo) / Math.max(hi - lo, 1e-6)) * 255)
  }
  return out
}

// eslint-disable-next-line no-undef
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (e) => {
    const data = build(e.data?.seed)
    self.postMessage({ size: N, data }, [data.buffer])
  }
}

// Also usable directly (fallback when module workers aren't available)
export { build, N }
