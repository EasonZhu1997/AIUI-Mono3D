// AIUI Canvas Boost · MIT · Copyright (c) 2026 Steven
// https://github.com/1977744311/aiui-canvas-boost
// One renderer owns one mounted 2D context. Draw a complete, synchronous frame.
// wx stays in the page. Ink can bind timer functions outside globalThis.
function platform() {
  return {
    now: () => performance.now(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: id => clearTimeout(id),
    requestAnimationFrame: typeof requestAnimationFrame === 'function'
      ? fn => requestAnimationFrame(fn) : null,
    cancelAnimationFrame: typeof cancelAnimationFrame === 'function'
      ? id => cancelAnimationFrame(id) : null,
    createCanvas: (w, h) => typeof Canvas === 'function' ? new Canvas(w, h) : null
  }
}

function slot(host, width, height) {
  const canvas = host.createCanvas(width, height)
  if (!canvas) throw new Error('Canvas unavailable')
  let ctx
  try { ctx = canvas.getContext('2d', { desynchronized: true }) }
  catch { /* Some Ink versions accept one argument. */ }
  if (!ctx) ctx = canvas.getContext('2d')
  if (!ctx || typeof ctx.flush !== 'function') throw new Error('Offscreen flush unavailable')
  return { canvas, ctx, id: 0 }
}

function clean(ctx, w, h) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, w, h)
  ctx.beginPath()
}

// Collect only when requested. Sorting belongs in getStats(), never in the draw path.
function profiler() {
  const series = { update: [], draw: [], blit: [], flush: [], submitGap: [] }
  return {
    add(key, ms) {
      const samples = series[key]
      if (samples.length === 120) samples.shift()
      samples.push(Math.max(0, ms))
    },
    snapshot() {
      const result = {}
      for (const key of Object.keys(series)) {
        const values = series[key].slice().sort((a, b) => a - b)
        const n = values.length
        result[key] = { samples: n, meanMs: n ? values.reduce((s, v) => s + v, 0) / n : 0,
          p95Ms: values[Math.ceil(n * .95) - 1] || 0, maxMs: values[n - 1] || 0 }
      }
      return result
    }
  }
}

// Probe a disposable surface only. Some hosts change antialiasing after readback.
function probeStrokes(host) {
  try {
    const ctx = host.createCanvas(16, 16).getContext('2d')
    if (!ctx.getImageData || !ctx.flush) return 'unavailable'
    let first
    for (let i = 0; i < 3; i++) {
      ctx.clearRect(0, 0, 16, 16)
      ctx.strokeStyle = 'rgba(64,255,128,0.66)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(.37, .78)
      ctx.lineTo(14.34, 7.62)
      ctx.moveTo(1.04, 5.66)
      ctx.lineTo(5.038, 2.19)
      ctx.stroke()
      ctx.flush()
      const data = ctx.getImageData(0, 0, 16, 16).data
      if (data.length !== 1024) return 'unavailable'
      if (!first) first = data.slice()
      else for (let j = 0; j < data.length; j++) if (first[j] !== data[j]) return 'unstable'
    }
    return first.some(v => v !== 0) ? 'stable' : 'unavailable'
  } catch { return 'unavailable' }
}

/**
 * @param {object} options
 * @param {object} options.context Page context from wx.createCanvasContext(id)
 * @param {number} options.width Canvas width in pixels
 * @param {number} options.height Canvas height in pixels
 * @param {boolean} [options.doubleBuffer=true] Rotate two script-owned canvases
 * @param {number} [options.fps] Optional maximum rate. Omit to follow the display.
 * @param {Function} [options.update] Synchronous (nowMs, dt, seconds) before choosing a target.
 * @param {boolean} [options.refillAfterInput=false] Allow one extra preparation after urgent input.
 * @param {boolean} [options.releaseOnPause=false] Drop owned offscreen contexts when paused.
 * @param {boolean} [options.adaptivePresent=false] Enable synchronous checkpoints during draw.
 * @param {boolean} [options.checkStrokes=false] Probe repeated antialiased strokes on a temporary canvas.
 * @param {boolean} [options.profile=false] Collect recent CPU and submission timings.
 * @param {Function} [options.onSubmit] (nowMs, frameId) after the page flush returns
 * @param {object} [options.host] Optional clock, scheduling and Canvas adapter
 */
export function createRenderer(options = {}) {
  let { context: screen, width, height, doubleBuffer = true, fps, update, onSubmit, host = platform(),
    refillAfterInput = false, releaseOnPause = false, profile = false, adaptivePresent = false, checkStrokes = false } = options
  if (!screen || typeof screen.flush !== 'function') throw new TypeError('Use a mounted 2D context with flush()')
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0)) throw new RangeError('Invalid canvas dimensions')
  if (fps !== undefined && (!Number.isFinite(fps) || fps < 1 || fps > 240)) throw new RangeError('Expected 1–240 FPS')
  if (typeof doubleBuffer !== 'boolean') throw new TypeError('doubleBuffer must be boolean')
  if ([refillAfterInput, releaseOnPause, profile, adaptivePresent, checkStrokes].some(v => typeof v !== 'boolean')) throw new TypeError('Expected boolean option')
  if (update != null && typeof update !== 'function') throw new TypeError('Invalid update')
  if (onSubmit != null && typeof onSubmit !== 'function') throw new TypeError('Invalid onSubmit')
  const period = fps === undefined ? 0 : 1000 / fps
  // Keep the target phase through an early wakeup. Never catch up after a stall.
  const tolerance = Math.min(6, period * .36)
  const meter = profile ? profiler() : null
  let refillTask = null, lastTick = null, cadence = 0, resetPhase = false, noPattern = false, fallbackCount = 0
  let strokeStatus = 'skipped', flushedAt = 0, waitMs = 0, fastest = Infinity, earlySubmits = 0
  let synced = typeof host.requestAnimationFrame === 'function' && typeof host.cancelAnimationFrame === 'function'
  let state = 'idle', generation = 0, draw = null, raf = null, job = null
  let buffers = null, queued = null, index = 0, urgent = false, fallback = null
  let lastDraw = null, elapsed = 0, due = null, lastSubmit = null, sampleStart = null
  let drawn = 0, submitted = 0, discarded = 0, sampleCount = 0, submitFps = 0

  function discard() {
    if (queued) discarded++
    queued = null
  }

  function disable(reason) {
    fallbackCount++
    discard()
    buffers = null
    fallback = reason
  }

  function allocate() {
    if (!doubleBuffer || buffers || fallback) return
    if (checkStrokes && strokeStatus === 'skipped') {
      strokeStatus = probeStrokes(host)
      if (strokeStatus === 'unstable') return disable('unstable-strokes')
    }
    try {
      if (!screen.createPattern && !screen.drawImage) return disable('no-blit')
      const a = slot(host, width, height), b = slot(host, width, height)
      if (a.ctx === b.ctx || a.ctx === screen || b.ctx === screen) return disable('shared-context')
      buffers = [a, b]
    } catch { disable('no-offscreen') }
  }

  function cancel() {
    generation++
    if (raf !== null) {
      if (synced) host.cancelAnimationFrame(raf)
      else host.clearTimeout(raf)
    }
    if (job !== null) host.clearTimeout(job)
    raf = job = refillTask = null
    discard()
    urgent = false
    waitMs = 0
    lastTick = null
    resetPhase = false
    cadence = 0
    due = lastDraw = lastSubmit = sampleStart = null
    sampleCount = submitFps = 0
  }

  function pause() {
    if (state !== 'running') return
    state = 'paused'
    cancel()
    if (releaseOnPause) buffers = null
  }

  function destroy() {
    if (state === 'destroyed') return
    state = 'destroyed'
    cancel()
    buffers = draw = update = onSubmit = screen = host = null
  }

  function count(id) {
    const now = host.now()
    if (meter && lastSubmit !== null) meter.add('submitGap', now - lastSubmit)
    if (sampleStart === null) sampleStart = now
    else sampleCount++
    const span = now - sampleStart
    if (span >= 1000) {
      submitFps = 1000 * sampleCount / span
      sampleCount = 0
      sampleStart = now
    }
    submitted++
    lastSubmit = now
    if (onSubmit) onSubmit(now, id)
  }

  function flushScreen() {
    const start = meter && host.now()
    screen.flush()
    if (meter) meter.add('flush', host.now() - start)
  }

  // A slow snapshot can mean the raster thread is still busy. Let later checkpoints do more work first.
  function present(prev) {
    const start = (meter || adaptivePresent) && host.now()
    screen.save()
    try {
      clean(screen, width, height)
      let copied = false
      if (!noPattern && typeof screen.createPattern === 'function') {
        try {
          const pattern = screen.createPattern(prev.canvas, 'no-repeat')
          if (pattern) {
            screen.fillStyle = pattern
            screen.fillRect(0, 0, width, height)
            copied = true
          }
        } catch {
          // A failed fill may have written part of the screen. Do not replay draw().
          clean(screen, width, height)
        }
        if (!copied) { noPattern = true; fallbackCount++ }
      }
      if (!copied) {
        screen.fillStyle = '#fff'
        screen.drawImage(prev.canvas, 0, 0)
      }
    } finally { screen.restore() }
    if (meter || adaptivePresent) {
      const cost = host.now() - start
      if (meter) meter.add('blit', cost)
      if (adaptivePresent) {
        fastest = Math.min(fastest, cost)
        const excess = cost - fastest
        waitMs = noPattern ? 0 : excess > 1
          ? Math.min(period || 1000 / 60, start - flushedAt + excess)
          : Math.max(0, waitMs - .25)
      }
    }
    flushScreen()
  }

  function submitPrevious(prev) {
    try { present(prev) }
    catch {
      // A business callback must never run twice because a host operation failed.
      disable('blit-failed')
      return false
    }
    queued = null
    return true
  }

  function paint(ticket) {
    const now = host.now()
    const dt = lastDraw === null ? 0 : Math.max(0, (now - lastDraw) / 1000)
    lastDraw = now
    elapsed += dt
    if (update) {
      const value = update(now, dt, elapsed)
      if (value && typeof value.then === 'function') throw new TypeError('Update synchronously')
      if (ticket !== generation) return
      if (meter) meter.add('update', host.now() - now)
    }
    const direct = urgent || !buffers
    const refill = refillAfterInput && urgent && queued && synced && cadence > 0
    urgent = false
    if (direct) { discard(); waitMs = 0 }
    const target = direct ? null : buffers[index]
    const ctx = direct ? screen : target.ctx
    const id = ++drawn
    const start = meter && host.now()
    const previous = queued
    let checkpoint, inDraw = true, earlyMs = 0
    if (adaptivePresent && previous) {
      checkpoint = () => {
        if (!inDraw || ticket !== generation || previous !== queued || urgent ||
            host.now() < flushedAt + waitMs) return false
        const at = meter && host.now()
        if (!submitPrevious(previous)) return false
        earlySubmits++
        count(previous.id)
        if (meter && ticket === generation) earlyMs = host.now() - at
        return true
      }
    }
    ctx.save()
    try {
      clean(ctx, width, height)
      const result = checkpoint ? draw(ctx, dt, elapsed, id, checkpoint) : draw(ctx, dt, elapsed, id)
      if (result && typeof result.then === 'function') throw new TypeError('Draw synchronously')
    } finally { inDraw = false; ctx.restore() }
    if (ticket !== generation) { discarded++; return }
    if (meter) meter.add('draw', host.now() - start - earlyMs)
    if (direct) {
      flushScreen()
      count(id)
      // Opt-in: preparing one more frame also calls update and draw again.
      if (refill && ticket === generation && !urgent && job === null) {
        const budget = Math.min(cadence, period || cadence)
        const spent = host.now() - now
        if (spent < budget * .6) {
          try {
            const task = {}
            job = host.setTimeout(() => {
              if (ticket !== generation || refillTask !== task) return
              job = refillTask = null
              if (!urgent && host.now() < now + budget * .9) run(ticket)
            }, Math.max(0, budget / 2 - spent))
            refillTask = task
          } catch { /* Regular refresh will refill the queue. */ }
        }
      }
      return
    }
    const prev = queued
    if (!buffers || (prev && !submitPrevious(prev))) { discarded++; return }
    target.id = id
    queued = target
    index ^= 1
    if (prev) count(prev.id)
  }

  function schedule(ticket) {
    if (synced) {
      try {
        raf = host.requestAnimationFrame(() => tick(ticket))
        return
      } catch { synced = false }
    }
    raf = host.setTimeout(() => tick(ticket), 16)
  }

  function run(ticket) {
    if (ticket !== generation) return
    job = null
    try { paint(ticket) }
    catch (error) { pause(); throw error }
  }

  function tick(ticket) {
    if (ticket !== generation) return
    raf = null
    // Queue at most one task. A busy device never accumulates catch-up draws.
    schedule(ticket)
    const now = host.now()
    if (period || refillAfterInput) {
      cadence = lastTick === null ? 0 : Math.min(34, Math.max(0, now - lastTick))
      lastTick = now
    }
    if (refillTask) {
      host.clearTimeout(job)
      job = refillTask = null
    }
    if (job !== null) return
    if (period && !urgent) {
      const early = resetPhase ? 0 : Math.min(tolerance, Math.max(.001, cadence - period * .35))
      if (due !== null && now + early < due) return
      resetPhase = due !== null && now - due >= period
      if (due === null || resetPhase) due = now
      due += period
    }
    if (urgent || !buffers) return run(ticket)
    if (queued) {
      try { queued.ctx.flush(); if (adaptivePresent) flushedAt = host.now() }
      catch { disable('flush-failed'); return run(ticket) }
    }
    try { job = host.setTimeout(() => run(ticket), 0) }
    catch { disable('post-failed'); run(ticket) }
  }

  function resume() {
    if (state !== 'paused') return
    allocate()
    state = 'running'
    schedule(generation)
  }

  function start(callback) {
    if (state !== 'idle') throw new Error('Call start once; use resume after pause')
    if (typeof callback !== 'function') throw new TypeError('Expected a draw function')
    draw = callback
    state = 'paused'
    resume()
  }

  function requestImmediate() {
    if (state === 'running') urgent = true
  }

  function getStats() {
    return {
      state, mode: buffers ? 'buffered' : 'direct', fallback,
      scheduler: synced ? 'raf' : 'timer', drawn, submitted, discarded,
      pending: queued ? 1 : 0, submitFps, lastSubmitMs: lastSubmit, fallbackCount,
      blit: !buffers ? null : noPattern || !screen.createPattern ? 'drawImage' : 'pattern',
      strokeStatus, earlySubmits, waitMs, profile: meter ? meter.snapshot() : null
    }
  }

  return { start, pause, resume, requestImmediate, getStats, destroy }
}
