import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { createRunner } from '../skills/aiui-mono3d/assets/mono3d-runner.js'

const script = fileURLToPath(new URL('../skills/aiui-mono3d/scripts/create.mjs', import.meta.url))
function demo(t) {
  const root = mkdtempSync(join(tmpdir(), 'mono3d test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return {
    generate: (...args) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' }),
    read: name => readFileSync(join(root, 'demo', name), 'utf8'),
    root,
  }
}
test('French skill preview and Ink project use the same four characters', t => {
  const { generate, read } = demo(t)
  const result = generate('demo', '--style', 'space', '--lang', 'fr')
  assert.equal(result.status, 0, result.stderr)
  assert.match(read('preview.html'), /lang="fr"/)
  assert.match(read('app/pages/index/index.ink'), /Touchez pour changer de personnage/)
  for (const path of ['preview.html', 'app/pages/index/index.ink']) {
    const source = read(path)
    for (const name of ['Misa', 'Singe', 'Cosmonaute', 'Tianyi']) assert.ok(source.includes(name))
    assert.doesNotMatch(source, /\p{Script=Han}/u)
  }
})
function canvas() {
  const ctx = { ops: [] }
  for (const fn of ['beginPath','moveTo','lineTo','arc','stroke','fill','save','restore','clearRect','flush']) {
    ctx[fn] = (...coords) => {
      assert.ok(coords.every(Number.isFinite))
      ctx.ops.push([fn, ...coords])
    }
  }
  return ctx
}

test('runner styles share a moving pose without clearing or submitting their host canvas', () => {
  const ctx = canvas(), actor = createRunner(ctx)
  function frame(t, yaw) {
    ctx.ops = []
    actor.draw(t, yaw)
    assert.equal(ctx.ops[0][0], 'save')
    assert.equal(ctx.ops.at(-1)[0], 'restore')
    assert.ok(!ctx.ops.some(([op]) => op === 'clearRect' || op === 'flush'))
    return JSON.stringify(ctx.ops)
  }
  const styles = new Set()
  for (const style of ['misa','monkey','space','tianyi']) {
    actor.setStyle(style)
    const still = frame(.2, 0)
    assert.notEqual(still, frame(.6, 0))
    assert.notEqual(still, frame(.2, -.3))
    assert.equal(still, frame(.2, 0))
    styles.add(still)
  }
  assert.equal(styles.size, 4)
  assert.throws(() => actor.setStyle('missing'), RangeError)
})

test('generator validates arguments and never overwrites an existing output', t => {
  const { generate, read, root } = demo(t)
  assert.notEqual(generate('demo', '--style', 'missing').status, 0)
  for (const fps of ['0','241','1.5','abc']) assert.notEqual(generate('demo', '--fps', fps).status, 0)
  const first = generate('demo', '--style', 'monkey')
  assert.equal(first.status, 0, first.stderr)
  const manifest = read('app/agent.json')
  assert.match(JSON.parse(manifest).id, /^develop\.rokid\.agent\./)
  assert.deepEqual(JSON.parse(read('app/app.json')).pages, ['pages/index/index'])
  assert.notEqual(generate('demo').status, 0)
  assert.equal(read('app/agent.json'), manifest)
  mkdirSync(join(root, 'untouched'))
  assert.notEqual(generate('untouched').status, 0)
  assert.equal(read('LICENSE'), readFileSync(new URL('../LICENSE', import.meta.url), 'utf8'))
  assert.equal(read('mono3d-runner.js'), readFileSync(new URL('../skills/aiui-mono3d/assets/mono3d-runner.js', import.meta.url), 'utf8'))
  const html = read('preview.html')
  const js = html.split('<script>')[1].split('</script>')[0]
  assert.doesNotThrow(() => new Function(js))
})

test('generated page has one animation loop, cycles four actors and resumes without a time jump', t => {
  const { generate, read } = demo(t)
  const run = generate('demo', '--style', 'space')
  assert.equal(run.status, 0, run.stderr)
  const ink = read('app/pages/index/index.ink')
  const js = ink.split('<script setup>')[1].split('</script>')[0]
    .replace("import wx from 'wx'", '').replace('export default', 'const page =')
  const ctx = canvas(), jobs = new Map()
  let id = 0, now = 0
  const page = runInNewContext(js + '\npage', {
    wx: { createCanvasContext: () => ctx },
    performance: { now: () => now },
    requestAnimationFrame(fn) { jobs.set(++id, fn); return id },
    cancelAnimationFrame(key) { jobs.delete(key) },
  })
  page.setData = data => Object.assign(page.data, data)
  page.onShow()
  assert.equal(jobs.size, 0)
  page.onReady()
  page.onShow()
  assert.equal(jobs.size, 1)
  assert.equal(page.data.label, '太空伙伴')
  for (const label of ['天翼', 'Misa', '小猴子', '太空伙伴']) {
    page.next()
    assert.equal(page.data.label, label)
  }
  now = 250
  const [key, tick] = jobs.entries().next().value
  jobs.delete(key)
  tick()
  assert.equal(page.seconds, .25)
  assert.equal(ctx.ops.filter(([op]) => op === 'flush').length, 2)
  page.onHide()
  assert.equal(jobs.size, 0)
  now += 8000
  page.onShow()
  assert.equal(page.seconds, .25)
  assert.equal(jobs.size, 1)
  page.onUnload()
  assert.equal(jobs.size, 0)
  assert.equal(page.runner, null)
})

for (const fps of [1, 240]) test(`generator accepts ${fps} FPS in both templates`, t => {
  const { generate, read } = demo(t)
  const result = generate('demo', '--fps', String(fps))
  assert.equal(result.status, 0, result.stderr)
  for (const file of ['preview.html', 'app/pages/index/index.ink']) {
    assert.match(read(file), new RegExp(`const TARGET_FPS = ${fps}\\b`))
  }
})

for (const fps of [40, 30, 60]) test(`generated animation loops: ${fps} FPS`, t => {
  const { generate, read } = demo(t)
  const result = generate('demo', ...(fps === 40 ? [] : ['--fps', String(fps)]))
  assert.equal(result.status, 0, result.stderr)
  for (const hz of [60, 120]) for (const preview of [false, true]) {
    let now = 0, next, frames = 0
    const ctx = new Proxy({ clearRect() { frames++ } }, { get: (obj, key) => obj[key] ?? (() => {}) })
    const element = { getContext: () => ctx, append() {}, setAttribute() {}, value: 0 }
    const env = {
      performance: { now: () => now }, wx: { createCanvasContext: () => ctx },
      requestAnimationFrame(fn) { next = fn; return 1 }, cancelAnimationFrame() { next = null },
      matchMedia: () => ({ matches: false }),
      document: { getElementById: () => element, createElement: () => element,
        querySelectorAll: () => [], addEventListener() {} },
    }
    const script = preview
      ? read('preview.html').split('<script>')[1].split('</script>')[0] + '\n;({ seconds:()=>time, pause:()=>{playing=false;sync()}, resume:()=>{playing=true;sync()} })'
      : read('app/pages/index/index.ink').split('<script setup>')[1].split('</script>')[0]
        .replace("import wx from 'wx'", '').replace('export default', 'const page =') +
        '\n;page.onReady(); ({ seconds:()=>page.seconds, pause:()=>page.onHide(), resume:()=>page.onShow() })'
    const loop = runInNewContext(script, env)
    const start = loop.seconds()
    if (preview) frames = 0 // Exclude the static style selection before playback.
    for (let i = preview ? 0 : 1; i < hz * 10; i++) {
      now = i * 1000 / hz
      next(now)
    }
    t.diagnostic(`${preview ? 'preview' : 'ink'} ${hz} Hz: ${frames} draws in 10 s`)
    assert.equal(frames, fps * 10)
    assert.ok(Math.abs(loop.seconds() - start - 10) <= 1 / fps + 1e-6)
    const before = loop.seconds()
    loop.pause()
    assert.equal(next, null)
    now += 8000
    loop.resume()
    if (preview) next(now)
    assert.equal(loop.seconds(), before)
  }
})

// Exercise the generated script with a host that keeps old callbacks.
function inkHost(t, reserve) {
  const { generate, read } = demo(t)
  const result = generate('demo')
  assert.equal(result.status, 0, result.stderr)
  const source = read('app/pages/index/index.ink').split('<script setup>')[1].split('</script>')[0]
    .replace("import wx from 'wx'", '').replace('export default', 'const page =')
  const ctx = canvas(), jobs = new Map(), callbacks = [], cancelled = []
  const host = { ctx, jobs, callbacks, cancelled, now: 0 }
  const performance = { now() { assert.equal(this, performance); return host.now } }
  host.performance = performance
  host.app = runInNewContext(source + '\npage', {
    wx: { createCanvasContext() { host.mount?.(); return ctx } },
    performance, Date: { now: () => host.now },
    requestAnimationFrame(fn) {
      if (reserve) return reserve(host, fn)
      const handle = callbacks.length ? Object.freeze({ id: callbacks.length }) : 0
      callbacks.push(fn)
      host.register?.(fn)
      jobs.set(handle, fn)
      return handle
    },
    cancelAnimationFrame(handle) {
      cancelled.push(handle)
      jobs.delete(handle)
      host.drop?.()
    }
  })
  host.wake = now => {
    host.now = now
    assert.equal(jobs.size, 1)
    const [id, wake] = jobs.entries().next().value
    jobs.delete(id)
    wake()
  }
  return host
}

test('generated Ink calls the current flush without reading properties on the callable', t => {
  const h = inkHost(t), p = h.app, events = []
  function submit() {
    assert.equal(this, h.ctx)
    assert.equal(arguments.length, 0)
    events.push(p.hidden ? 'stale' : 'live')
  }
  for (const name of ['call', 'apply']) Object.defineProperty(submit, name, { get() {
    events.push(name)
    p.onHide()
    return Function.prototype[name]
  } })
  function replacement() {
    assert.equal(this, h.ctx)
    assert.equal(arguments.length, 0)
    events.push(p.hidden ? 'stale' : 'replacement')
    p.onHide()
  }
  let reads = 0
  Object.defineProperty(h.ctx, 'flush', { get() { return ++reads === 1 ? submit : replacement } })
  p.onReady()
  assert.deepEqual(events, ['live'])
  h.wake(25)
  for (const fn of h.callbacks) fn()
  assert.deepEqual(events, ['live', 'replacement'])
  assert.deepEqual([reads, h.jobs.size, p.hidden, p.playing], [2, 0, true, false])
  p.onUnload()
})

test('generated Ink fences late and duplicate frames across reentrant cancellation and unload', t => {
  const h = inkHost(t), p = h.app
  p.onReady()
  h.drop = () => { h.drop = null; h.now = 900; p.onShow() }
  p.onHide()
  assert.deepEqual(h.cancelled, [0])
  h.now = 925
  const n = h.ctx.ops.length
  h.callbacks[0]()
  assert.equal(h.jobs.size, 1)
  assert.equal(h.ctx.ops.length, n)
  h.wake(925)
  assert.equal(p.seconds, .025)
  const next = [...h.jobs.keys()][0]
  h.callbacks[1]()
  assert.deepEqual([...h.jobs.keys()], [next])
  p.onUnload()
  p.onReady(); p.onShow()
  for (const fn of h.callbacks.slice()) fn()
  assert.deepEqual(h.cancelled, [0, next])
  assert.equal(h.jobs.size, 0)
  assert.equal(p.runner, null)
})

test('generated Ink cancels a handle returned after synchronous hide and fences stale submission', t => {
  const h = inkHost(t), p = h.app
  h.register = () => { h.register = null; p.onHide() }
  p.onReady()
  assert.deepEqual(h.cancelled, [0])
  assert.equal(h.jobs.size, 0)
  assert.equal(h.ctx.ops.length, 0)
  let calls = 0, reads = 0
  Object.defineProperty(h.ctx, 'flush', { get() {
    if (++reads === 1) { p.onHide(); p.onShow() }
    return function() { assert.equal(this, h.ctx); calls++ }
  } })
  p.onShow()
  assert.equal(calls, 1)
  assert.equal(reads, 2)
  assert.equal(h.jobs.size, 1)
  p.onUnload()
  assert.equal(h.jobs.size, 0)
})

test('generated Ink uses a missing optional clock fallback and rebases a rollback without a jump', t => {
  const h = inkHost(t), p = h.app
  let reads = 0
  Object.defineProperty(h.performance, 'now', { get() { reads++; throw Error('denied') } })
  p.onReady()
  h.wake(50)
  h.wake(5)
  h.wake(30)
  assert.equal(reads, 1)
  assert(Math.abs(p.seconds - .075) < 1e-10)
  assert.equal(h.ctx.ops.filter(x => x[0] === 'flush').length, 3)
  p.onUnload()
  assert.equal(h.jobs.size, 0)
})

test('generated Ink surfaces bad calls, drops their frames and can restart explicitly', t => {
  const h = inkHost(t), p = h.app
  const read = h.performance.now
  h.performance.now = () => { throw Error('clock fault') }
  assert.throws(() => p.onReady(), /clock fault/)
  h.performance.now = () => NaN
  assert.throws(() => p.onShow(), /clock/)
  assert.equal(h.ctx.ops.length, 0)
  h.performance.now = read
  h.register = () => { throw Error('no pulse') }
  assert.throws(() => p.onShow(), /no pulse/)
  h.register = null
  const submit = h.ctx.flush
  h.ctx.flush = () => { throw Error('submit fault') }
  assert.throws(() => p.onShow(), /submit fault/)
  assert.equal(h.jobs.size, 0)
  h.ctx.flush = submit
  p.onShow()
  h.wake(25)
  assert.equal(h.ctx.ops.filter(x => x[0] === 'flush').length, 2)
  h.drop = () => { throw Error('drop') }
  assert.throws(() => p.onUnload(), /drop/)
  for (const fn of h.callbacks) fn()
  assert.equal(h.jobs.size, 0)
  assert.equal(p.ctx, null)
})

test('generated Ink does not mount a context returned after unload', t => {
  const h = inkHost(t), p = h.app
  h.mount = () => p.onUnload()
  p.onReady()
  assert.equal(p.ctx, null)
  assert.equal(p.runner, null)
  assert.equal(h.jobs.size, 0)
  assert.equal(h.ctx.ops.length, 0)
})

// Retire a registration before reusing its ID. No two live callbacks share it.
function ticketHost(t, kind, beforeReturn) {
  const shared = kind === 'zero' ? 0 : Object.freeze({})
  return inkHost(t, (h, fn) => {
    const id = kind === 'different' ? Object.freeze({}) : shared
    assert.equal(h.jobs.size, 0)
    h.jobs.set(id, Object.freeze(fn))
    h.callbacks.push(fn)
    beforeReturn?.(h, id, fn, h.callbacks.length)
    return id
  })
}

function staleTickets(h) {
  const before = [h.ctx.ops.length, h.app.seconds, h.callbacks.length, h.cancelled.length]
  const armed = [...h.jobs.entries()]
  for (const fn of h.callbacks.slice()) if (fn !== armed[0]?.[1]) { fn(); fn() }
  assert.deepEqual([h.ctx.ops.length, h.app.seconds, h.callbacks.length, h.cancelled.length], before)
  assert.deepEqual([...h.jobs.entries()], armed)
}

for (const kind of ['zero', 'object', 'different']) for (const depth of [1, 2]) {
  test('late Ink handle ' + kind + ' preserves the successor at reentry depth ' + depth, t => {
    const h = ticketHost(t, kind, (h, id, fn, n) => {
      if (n > depth) return
      assert(h.jobs.delete(id))
      h.app.onHide()
      h.now += 500
      h.app.onShow()
    })
    h.app.onReady()
    assert.equal(h.cancelled.length, kind === 'different' ? depth : 0)
    assert.equal(h.jobs.size, 1)
    assert.equal(h.jobs.get(h.app.frame), h.callbacks[depth])
    staleTickets(h)
    h.wake(h.now + 25)
    assert.equal(h.app.seconds, .025)
    assert.equal(h.jobs.size, 1)
    assert.equal(h.ctx.ops.filter(x => x[0] === 'flush').length, 2)
    h.app.onUnload()
    assert.equal(h.jobs.size, 0)
    staleTickets(h)
  })
}

for (const action of ['active', 'hide', 'reopen', 'unload']) {
  test('synchronous Ink delivery never cancels a consumed handle on ' + action, t => {
    const h = ticketHost(t, 'zero', (h, id, fn, n) => {
      if (n > 1) return
      if (action === 'hide') h.app.onHide()
      assert(h.jobs.delete(id))
      fn(); fn()
      if (action === 'reopen') { h.app.onHide(); h.app.onShow() }
      if (action === 'unload') h.app.onUnload()
    })
    if (action === 'active') assert.throws(() => h.app.onReady(), /Synchronous animation frame/)
    else h.app.onReady()
    assert.deepEqual(h.cancelled, [])
    assert.equal(h.jobs.size, action === 'reopen' ? 1 : 0)
    staleTickets(h)
    h.app.onShow()
    if (action !== 'unload') {
      h.wake(25)
      assert.equal(h.app.seconds, .025)
    }
    h.app.onUnload()
    assert.equal(h.jobs.size, 0)
    staleTickets(h)
  })
}

test('late unconsumed Ink handle remains cancellable after unload', t => {
  const h = ticketHost(t, 'object', h => h.app.onUnload())
  h.app.onReady()
  assert.equal(h.cancelled.length, 1)
  assert.equal(h.jobs.size, 0)
  assert.equal(h.app.ctx, null)
  h.app.onShow()
  staleTickets(h)
  assert.equal(h.callbacks.length, 1)
})

test('Ink cancellation can reopen repeatedly with the same ID and archived callbacks', t => {
  const h = ticketHost(t, 'zero', (h, id, fn, n) => {
    if (n === 1) h.app.onHide()
  })
  h.drop = () => { h.now += 500; h.app.onShow() }
  h.app.onReady()
  for (let i = 0; i < 12; i++) {
    assert.equal(h.jobs.size, 1)
    staleTickets(h)
    h.wake(h.now + 25)
    assert.equal(h.jobs.size, 1)
    assert(Math.abs(h.app.seconds - .025 * (i + 1)) < 1e-10)
    h.app.onHide()
  }
  h.app.onUnload()
  assert.equal(h.jobs.size, 0)
  assert.equal(h.cancelled.length, 14)
  assert.equal(h.app.slot, null)
  staleTickets(h)
})
