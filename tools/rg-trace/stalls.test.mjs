import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPlayback,createPlaybackTrace} from 'aiui-mono3d'
import {createPlaybackTrace as exported} from 'aiui-mono3d/playback-trace'
import {createDirectShowcase} from '../../lib/rg-direct.js'
import {readStalls} from './read-stalls.mjs'
import {Clock,plane} from '../playback-fixtures.mjs'

test('bounded recorder separates timer lag, allocation, copy, upload, submit observer and speculation',()=>{
  assert.equal(exported,createPlaybackTrace)
  const host=new Clock(),now=()=>host.now()
  const original=host.setTimeout.bind(host)
  host.setTimeout=(fn,ms)=>{host.nowMs+=.25;return original(fn,ms)}
  const trace=exported({now,seconds:3,thresholdMs:3})
  const target=trace.surface(Object.freeze({
    createImageData(){host.nowMs+=4;return {data:{set(){host.nowMs+=5}}}},
    putImageData(){host.nowMs+=6},
    flush(){host.nowMs+=7}
  }))
  let first=true,observer=true
  const player=createPlayback({host,trace,hz:40,draw(){
    if(first){
      const image=target.createImageData()
      trace.copy(image.data,null)
      target.putImageData(image,0,0)
      target.flush()
      first=false
    }
    return {hit:true}
  },onSubmit(){if(observer){host.nowMs+=80;observer=false}},
  warm(){host.nowMs+=7}})
  player.play({count:150,fps:60,poseKey:i=>i})
  host.wake(455.8)
  host.wake(480.8)
  player.dispose()
  trace.stop()
  const result=trace.snapshot()
  assert.equal(result.invalid,0)
  for(const [kind,ms] of Object.entries({schedule:.25,allocate:4,copy:5,upload:6,flush:7,
    draw:22,callback:80,warm:7,submitGap:433.8,wake:352.8}))
    assert(Math.abs(result.summary[kind].maxMs-ms)<1e-6,kind+' '+result.summary[kind].maxMs)
  assert.deepEqual(result.perSecond,[3,2,0,0,0,0])
  assert.equal(result.hits,3)
  assert(result.slow.some(e=>e.phase==='wake'&&e.endMs===455.8))
})

test('display waits include accepted RAF deliveries, not canceled handles',()=>{
  const host=new Clock(),trace=exported({now:()=>host.now()})
  const p=createPlayback({host,trace,draw(){return {poseKey:1}}})
  p.play({count:150,fps:60})
  host.pulse(16)
  const late=host.raf
  p.hide()
  late()
  const {displayWait}=trace.snapshot().summary
  assert.equal(displayWait.count,1)
  assert.equal(displayWait.maxMs,16)
  assert(!host.timer&&!host.raf)
  p.dispose()
})

test('fixed trace capacity, invalid clocks, torn pose keys, unknown poses and stop are explicit',()=>{
  const now=()=>12000
  const trace=exported({now,capacity:2,thresholdMs:0,seconds:1})
  const key=new Uint8Array([1,2])
  trace.submit(12000,key,true)
  key[0]=5
  trace.submit(12001,key,false)
  trace.submit(12002,key,false)
  trace.submit(13001,key)
  trace.span('unknown',1,2)
  trace.span('draw',2,1)
  trace.submit(12999,key)
  const old=trace.snapshot()
  assert.equal(old.changes,1)
  assert.equal(old.dropped,1)
  assert.equal(old.invalid,3)
  assert.equal(old.missedBins,1)
  assert.deepEqual(old.perSecond,[3,1])
  trace.submit(13005,null)
  trace.stop()
  const final=trace.snapshot()
  assert.equal(final.changes,null)
  assert.equal(final.unknown,1)
  trace.submit(13010,key)
  trace.span('wake',13001,13005)
  assert.deepEqual(trace.snapshot(),final)
})

test('disabled or failing instrumentation leaves motion, deadlines and errors alone',()=>{
  const fail=()=>{throw Error('observer fault')}
  for(const direct of [false,true]){
    function run(trace){
      const host=new Clock(),seen=[]
      host.requestAnimationFrame=null
      const draw=(f,x)=>{seen.push([host.now(),direct?x:f.row]);return {poseKey:seen.length}}
      const p=direct?createDirectShowcase({},draw,{host,trace}):createPlayback({host,trace,draw})
      if(direct)p.show()
      else p.play({count:150,fps:60})
      host.advance(1200)
      p.dispose()
      assert.equal(p.stats().lastError,null)
      return seen
    }
    assert.deepEqual(run({now:fail,submit:fail,span:fail}),run())
  }
})

for(const profile of ['timed','r2'])test(profile+' debug and normal Ink agree on every sampled pixel and deadline',async t=>{
  const root=mkdtempSync(join(tmpdir(),'trace-canvas-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const run=async(trace,compare)=>{
    const dir=join(root,trace?'observe':'control')
    execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',dir,'zh',profile,...trace?['--trace']:[]])
    const page=String(readFileSync(join(dir,'pages/index/index.ink')))
    assert.equal(page.includes('M3D summary'),trace)
    assert(Buffer.byteLength(page)<=128*1024,'single-page limit '+Buffer.byteLength(page))
    const script=page.split('<script setup>')[1].split('</script>')[0]
      .replace(/^import .+$/gm,'').replace('export default {','return {')
    const host=new Clock(),ctx=plane(),log=[]
    const model={arrayBuffer:()=>readFileSync(join(dir,'assets/misa360.wasm'))}
    const launch=Function('wx','model','performance','setTimeout','clearTimeout','console',script)
    const app=launch({createCanvasContext:()=>ctx},model,host,
      host.setTimeout.bind(host),host.clearTimeout.bind(host),{log:s=>log.push(s)})
    app.setData=data=>Object.assign(app.data,data)
    app.onShow()
    if(app.open)await app.open()
    else await app.onReady()
    const frames=[]
    for(let i=0;i<14;i++){
      if(i===8)app.onMemoryWarning()
      const at=host.timer.at
      host.wake(at+(i===5?433.8:0))
      if(compare){
        assert.equal(compare[i].at,at)
        assert(compare[i].bytes.equals(Buffer.from(ctx.bytes)))
      }else frames.push({at,bytes:Buffer.from(ctx.bytes)})
    }
    app.onKeyUp({code:'KeyT'})
    app.onUnload()
    if(!trace){assert.equal(log.length,0);return frames}
    const summary=JSON.parse(log.find(s=>s.startsWith('M3D summary ')).slice(12))
    assert.equal(summary.submits,ctx.flushes)
    assert.equal(summary.unknown,0)
    assert.equal(summary.invalid,0)
    assert(summary.changes>0)
    assert(summary.summary.wake.maxMs>=433)
    for(const key of ['upload','allocate','copy','draw','flush','pressure','sample','callback'])assert(summary.summary[key].count,key)
    assert(log.some(s=>s.startsWith('M3D spans ')))
    assert(log.some(s=>s.startsWith('M3D seconds ')))
    const parsed=readStalls(log.join('\n'))
    assert(parsed.sessions[0].slow.some(e=>e.phase==='wake'))
    assert.throws(()=>readStalls(log.slice(0,-1).join('\n')),RangeError)
    assert(!host.timer)
  }
  await run(true,await run(false))
})

for(const lang of ['zh','en','ja','fr'])for(const profile of ['timed','adaptive','performance']){
  test(lang+' '+profile+' keeps the traced Ink page within the transport limit',t=>{
    const root=mkdtempSync(join(tmpdir(),'trace-budget-'))
    t.after(()=>rmSync(root,{recursive:true,force:true}))
    const dir=join(root,'app')
    execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',dir,lang,profile,'--trace'])
    const page=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
    for(const marker of ['AIUI Canvas Boost','M3D begin','M3D summary','M3D seconds','M3D spans'])
      assert(page.includes(marker),marker)
    assert(Buffer.byteLength(page)<=131072,'single-page limit '+Buffer.byteLength(page))
  })
}
