/*
 * ?perf — flies the whole journey on its own (roof → orbit in 30 s) and reports, for each
 * twentieth of the way: frame-interval median / 95th percentile / worst, draw calls and
 * triangles per frame. Frame intervals include the GPU (the browser waits for it), but on a
 * fast machine they just show the screen's refresh rate.
 *
 * Where the browser allows GPU timer queries (EXT_disjoint_timer_query_webgl2), it also
 * measures the GPU time itself: the whole frame on even frames, the cloud pass alone on odd
 * ones (timer queries can't nest).
 *
 * Results: a table on screen, console.table, and window.__perf.
 */
const DURATION = 30
const BUCKETS = 20

export function createPerfSweep({ core, timeline, spaceLoading, flight }) {
  const frames = Array.from({ length: BUCKETS }, () => [])
  const gpuFrame = Array.from({ length: BUCKETS }, () => [])
  const gpuClouds = Array.from({ length: BUCKETS }, () => [])
  const calls = new Array(BUCKETS).fill(0)
  const tris = new Array(BUCKETS).fill(0)
  const info = core.renderer.info
  info.autoReset = false // count every pass of the frame, not just the last
  let running = false
  let start = 0
  let bucket = -1
  let lastDt = 0
  let frameNo = 0
  let frameQuery = null

  const gl = core.renderer.getContext()
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending = []
  if (ext) {
    const pass = flight.clouds.pass
    const render = pass.render.bind(pass)
    pass.render = (...args) => {
      if (!running || frameNo % 2 === 0) return render(...args)
      const q = gl.createQuery()
      gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
      render(...args)
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      pending.push({ q, list: gpuClouds[bucket] })
    }
  }
  function poll() {
    for (let i = pending.length - 1; i >= 0; i--) {
      const { q, list } = pending[i]
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) list.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(q)
      pending.splice(i, 1)
    }
  }

  Promise.all([spaceLoading, flight.clouds.loading]).then(() =>
    setTimeout(() => {
      timeline.locked = false
      start = performance.now()
      running = true
    }, 1500),
  )

  const pct = (a, q) => {
    if (!a.length) return 0
    const s = [...a].sort((x, y) => x - y)
    return s[Math.min(s.length - 1, Math.floor(q * s.length))]
  }

  function report() {
    const rows = frames.map((f, i) => ({
      progress: `${(i / BUCKETS).toFixed(2)}-${((i + 1) / BUCKETS).toFixed(2)}`,
      frames: f.length,
      'median ms': +pct(f, 0.5).toFixed(1),
      'p95 ms': +pct(f, 0.95).toFixed(1),
      'worst ms': +Math.max(0, ...f).toFixed(1),
      calls: f.length ? Math.round(calls[i] / f.length) : 0,
      triangles: f.length ? Math.round(tris[i] / f.length) : 0,
      'gpu frame ms': +pct(gpuFrame[i], 0.5).toFixed(2),
      'gpu clouds ms': +pct(gpuClouds[i], 0.5).toFixed(2),
    }))
    const meta = {
      gpuTimers: !!ext,
      quality: core.qualityLabel,
      canvas: `${core.renderer.domElement.width}x${core.renderer.domElement.height}`,
      clouds: `${flight.clouds.pass.target.width}x${flight.clouds.pass.target.height}`,
    }
    window.__perf = { meta, rows }
    console.log('perf', meta)
    console.table(rows)
    const cols = ['progress', 'frames', 'median ms', 'p95 ms', 'worst ms', 'calls', 'triangles', 'gpu frame ms', 'gpu clouds ms']
    const pre = document.createElement('pre')
    pre.style.cssText = 'position:fixed;inset:12px auto auto 12px;z-index:99;max-height:90vh;overflow:auto;padding:12px 14px;background:rgba(6,6,14,.92);color:#e8edf7;font:12px/1.45 ui-monospace,monospace;border-radius:10px'
    pre.textContent =
      `quality ${meta.quality} · canvas ${meta.canvas} · cloud target ${meta.clouds} · GPU timers ${meta.gpuTimers ? 'on' : 'unavailable'}\n\n` +
      cols.map((c) => c.padStart(c === 'progress' ? 0 : 12)).join('') +
      '\n' +
      rows.map((r) => cols.map((c) => String(r[c]).padStart(c === 'progress' ? 9 : 12)).join('')).join('\n')
    document.body.append(pre)
  }

  return {
    drive(rawDt) {
      if (!running) return
      lastDt = rawDt
      const p = Math.min(1, (performance.now() - start) / 1000 / DURATION)
      timeline.set(p)
      bucket = Math.min(BUCKETS - 1, Math.floor(p * BUCKETS))
      if (p >= 1) {
        running = false
        // give the last timer queries a moment to come back
        setTimeout(() => {
          if (ext) poll()
          report()
        }, 300)
      }
    },
    beforeRender() {
      info.reset()
      frameNo++
      if (ext && running && frameNo % 2 === 0) {
        frameQuery = gl.createQuery()
        gl.beginQuery(ext.TIME_ELAPSED_EXT, frameQuery)
      }
    },
    afterRender() {
      if (frameQuery) {
        gl.endQuery(ext.TIME_ELAPSED_EXT)
        pending.push({ q: frameQuery, list: gpuFrame[bucket] })
        frameQuery = null
      }
      if (ext) poll()
      if (!running || bucket < 0) return
      frames[bucket].push(lastDt * 1000)
      calls[bucket] += info.render.calls
      tris[bucket] += info.render.triangles
    },
  }
}
