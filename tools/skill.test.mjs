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
