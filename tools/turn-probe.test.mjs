// Explicit offline smoke test. Does not require a device or wasm3.
import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'

test('local R2 diagnostic uses the real turn, bounds the work and cancels while hidden',async t=>{
  const root=mkdtempSync(join(tmpdir(),'turn-probe-')),dir=join(root,'probe')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  execFileSync(process.execPath,[fileURLToPath(new URL('turn-probe.mjs',import.meta.url)),dir])
  const page=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  assert(Buffer.byteLength(page)<=131072)
  const bytes=readFileSync(join(dir,'assets/probe.wasm'))
  const open=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
  const ref=open((await buildTurn('r2',{half:true})).bytes),w=open(bytes)
  ref.init();w.init()
  assert.equal(w.memory.buffer.byteLength,43*65536)
  assert.equal(ref.probeMath,undefined)
  assert.equal(w.probeMath(1234),-75950772)
  assert.equal(w.probeFill(1234),7216)
  assert.equal(w.probeRandom(1234),516745275)
  for(const a of [ref,w])assert.equal(a.turn(928,.8,.6,1,0,.95),2540000)
  for(const [p,n] of [[280000,337920],[2540000,270336]])
    assert(Buffer.from(w.memory.buffer,p,n).equals(Buffer.from(ref.memory.buffer,p,n)))

  const body=page.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('model','performance','setTimeout','clearTimeout',body)
  function host(clock=performance,model={arrayBuffer:()=>bytes}){
    let timer
    const p=launch(model,clock,fn=>{assert(!timer);timer=fn;return 1},()=>{timer=null})
    p.setData=data=>Object.assign(p.data,data)
    p.onShow()
    return {p,pending:()=>!!timer,tick(){const fn=timer;timer=null;fn()}}
  }
  const {p,pending,tick}=host()
  await p.onReady()
  tick()
  p.onHide()
  assert(!pending())
  p.onShow();p.onShow()
  for(let i=1;i<32;i++)tick()
  assert(!pending())
  assert.equal(p.data.status,'7 轮中位数')
  assert.match(p.data.turn,/ ms +1\.000×$/)
  for(const row of p.samples)assert(row.length===7&&row.every(n=>n>0))
  t.diagnostic(JSON.stringify(p.data))
  p.onUnload()
  const stalled=host({now:()=>0})
  await stalled.p.onReady()
  stalled.tick()
  assert(!stalled.pending()&&stalled.p.data.status.includes('失败'))
  const bad=host(performance,{arrayBuffer(){throw Error('read')}})
  await bad.p.onReady()
  assert(!bad.pending()&&bad.p.data.status.includes('失败'))
  const late=host(),ready=late.p.onReady()
  late.p.onUnload()
  await ready
  assert(!late.pending()&&!late.p.jobs)
})
