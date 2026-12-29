// Exercise the public direct pages with their real renderer and one host
// clock. RAF is a wake-up signal. Neither it nor flush proves scanout.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {MisaTaiChi} from '../examples/characters/misa-taichi/actor.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {depth,transferStage,view} from './raster-transfer-fixtures.mjs'

async function mount(t,profile,{raf=true,trace=false}={}){
  const root=mkdtempSync(join(tmpdir(),'direct-page-')),dir=join(root,'project')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const tai=profile==='taichi',builder=tai?'taichi.mjs':'misa-360.mjs'
  const args=tai?[dir,'zh']:['--eye-v3',dir,'zh',profile,...trace?['--trace']:[]]
  execFileSync(process.execPath,[fileURLToPath(new URL(builder,import.meta.url)),...args])
  const ink=readFileSync(join(dir,'pages/index/index.ink'),'utf8')
  const wasm=readFileSync(join(dir,'assets',tai?'taichi.wasm':'misa360.wasm'))
  const body=ink.split('<script setup>')[1].split('</script>')[0]
    .replace(/^import .+$/gm,'').replace('export default {','return {')
  const launch=Function('wx','model','performance','requestAnimationFrame','cancelAnimationFrame',
    'setTimeout','clearTimeout','console',body)
  const host=new Clock(),ctx=transferStage()
  const page=launch({createCanvasContext:()=>ctx},{arrayBuffer:()=>wasm},host,
    raf?host.requestAnimationFrame.bind(host):null,raf?host.cancelAnimationFrame.bind(host):null,
    host.setTimeout.bind(host),host.clearTimeout.bind(host),{log(){}})
  page.setData=data=>Object.assign(page.data,data)
  page.onShow()
  await page.onReady()
  assert(page.loop)
  t.after(()=>page.onUnload())
  return {host,ctx,page,traffic:ctx.traffic}
}

test('direct only waits for the remaining budget after a late RAF or submit callback',()=>{
  const host=new Clock(),starts=[],sent=[]
  const p=createDirectShowcase({},(_,seconds)=>{
    starts.push(seconds)
    host.nowMs+=14
  },{host,onSubmit(at,id){
    sent.push([at,id])
    if(id===3)host.nowMs+=433.8
  }})
  try{
    p.show()
    host.wake()
    host.pulse(17)
    assert.equal(host.timer.at,20) // still early, retain the original 3 ms ceiling
    host.wake()
    host.pulse(60)
    assert.equal(host.timer.at,60)
    const pending=host.timer
    for(const at of [61,62,63])host.pulse(at)
    assert.equal(host.timer,pending)
    host.wake(70)
    host.pulse(host.nowMs)
    assert.equal(host.timer.at,host.nowMs)
    host.wake()
    assert.deepEqual(starts.map(s=>Math.round(s*1e6)),[0,20000,70000,517800])
    assert.deepEqual(sent,[[14,1],[34,2],[84,3],[531.8,4]])
  }finally{p.dispose()}
  assert(!host.raf&&!host.timer)
})

test('a faster display cannot accumulate a multi-second gap on timer handoff',()=>{
  const host=new Clock(),request=host.requestAnimationFrame.bind(host)
  let requests=0,paints=0
  host.requestAnimationFrame=fn=>{
    if(++requests===601)throw Error('display unavailable')
    return request(fn)
  }
  const p=createDirectShowcase({},()=>{paints++;host.nowMs+=8},{host})
  try{
    p.show()
    host.wake()
    for(let i=1;i<=600;i++){
      host.pulse(i*1000/60)
      host.wake()
    }
    assert.equal(paints,601)
    assert(!host.raf&&host.timer)
    assert.equal(p.stats().lastErrorPhase,'requestAnimationFrame')
    assert(host.timer.at-host.nowMs<=13,'extra wait '+(host.timer.at-host.nowMs))
    host.advance(host.nowMs+100)
    assert(paints>=605)
  }finally{p.dispose()}
})

test('only explicit discards suppress flush, including during an immediate RAF handoff',()=>{
  const host=new Clock(),ctx=transferStage(),sent=[]
  const request=host.requestAnimationFrame.bind(host)
  let fail=false,attempt=0
  host.requestAnimationFrame=fn=>{
    if(fail)throw Error('late failure')
    return request(fn)
  }
  const p=createDirectShowcase(ctx,()=>++attempt===2?{discarded:true}:false,
    {host,onSubmit:(at,id)=>sent.push([at,id])})
  try{
    p.show()
    host.wake()
    host.pulse(25)
    host.wake()
    assert.equal(ctx.traffic.flushes,1)
    assert.equal(p.stats().detail.discarded,1)
    fail=true
    p.invalidate()
    assert(!host.raf)
    assert.equal(host.timer.at,46)
    host.wake()
    assert.deepEqual(sent,[[0,1],[25,2],[46,3]])
    assert.equal(ctx.traffic.flushes,3)
  }finally{p.dispose()}
})

test('R2 interactive turn has one immediate upload and takes the next sample on display wake',async t=>{
  const {host,page,ctx,traffic}=await mount(t,'r2')
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  host.wake()
  host.pulse(10)
  const old=host.timer.fn,oldRAF=host.raf
  page.onKeyUp({code:'ArrowRight'})
  old();oldRAF()
  host.advance(13)
  assert.equal(traffic.puts,2)
  assert.equal(traffic.flushes,2)
  assert(host.raf&&!host.timer)
  for(const at of [30,60,493.8]){
    host.pulse(at)
    host.wake()
    assert.equal(page.yaw,45)
    assert(Math.abs(page.previous-host.nowMs/1000)<1e-9)
    assert(view(ctx.pixels).equals(view(ref.frame(0,page.previous,Math.PI/4,0,.95))))
    assert(depth(page.actor.wasm).equals(depth(ref.wasm)))
  }
  assert.equal(traffic.flushes,5)
  assert.equal(traffic.puts,5)
  assert.equal(traffic.alloc,2)
})

test('R2 restores the last Hello row on a cleared paused surface, then wraps on source time',async t=>{
  const {host,page,ctx,traffic}=await mount(t,'r2')
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  host.wake()
  host.pulse(2499)
  host.wake()
  const verify=row=>{
    const args=[0,page.previous,page.yaw*Math.PI/180,0,.95]
    assert.equal(ref.sample(...args),row)
    assert(view(ctx.pixels).equals(view(ref.frame(...args))))
    assert(depth(page.actor.wasm).equals(depth(ref.wasm)))
  }
  verify(149)
  const stale=host.raf
  page.onKeyUp({code:'KeyP'})
  const before=traffic.flushes
  page.onHide()
  ctx.pixels.fill(173)
  host.nowMs+=9000
  page.onShow()
  page.onShow()
  stale()
  assert.equal(traffic.flushes,before+1)
  assert(!host.timer&&!host.raf)
  verify(149)
  page.onKeyUp({code:'KeyP'})
  host.wake(host.nowMs+2)
  verify(0)
  assert(Math.abs(page.previous-2.501)<1e-9)
})

test('Jog keeps each requested direction once while the next RAF is held',t=>{
  const host=new Clock(),ctx=transferStage(),actor=new DirectMisa(eyeKernel())
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  let yaw=0
  const p=createDirectShowcase(ctx,(s,seconds)=>actor.paint(s,6,seconds,yaw,0,.95),{host})
  try{
    p.show()
    host.wake()
    for(let i=1;i<=16;i++){
      host.nowMs=i*50
      yaw=(i%8)*Math.PI/4
      actor.invalidate()
      p.invalidate()
      host.advance(host.nowMs+3)
      assert(view(ctx.pixels).equals(view(ref.frame(6,i*.05,yaw,0,.95))))
      assert(depth(actor.wasm).equals(depth(ref.wasm)))
    }
    t.diagnostic(JSON.stringify(ctx.traffic))
    const {puts,flushes,sets,alloc,putBytes,setBytes}=ctx.traffic
    assert.deepEqual([puts,flushes,sets,alloc],[17,17,17,17])
    assert.equal(putBytes,17*192*352*4)
    assert.equal(setBytes,putBytes)
  }finally{p.dispose();actor.dispose()}
})

for(const trace of [false,true])test('B interrupted allocation cannot flush or report a missing upload, trace='+trace,async t=>{
  const {page,ctx,host,traffic}=await mount(t,'b',{trace})
  const make=ctx.createImageData
  ctx.createImageData=(...args)=>{
    ctx.createImageData=make
    page.onMemoryWarning()
    return make(...args)
  }
  host.wake()
  assert.equal(traffic.puts,0)
  assert.equal(traffic.clears,0)
  assert.equal(traffic.flushes,0)
  assert.equal(page.loop.stats().detail.discarded,1)
  if(trace)assert.equal(page.trace.snapshot().submits,0)
  host.pulse(25)
  host.wake()
  assert.equal(traffic.puts,1)
  assert.equal(traffic.flushes,1)
  if(trace)assert.equal(page.trace.snapshot().submits,1)
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  assert(view(ctx.pixels).equals(view(ref.frame(0,page.previous,0,0,1.025))))
  assert.equal(page.loop.stats().lastError,null)
})

for(const profile of ['r2','b'])test(profile+' keeps the last animation image when the pause upload is interrupted',async t=>{
  const {page,ctx,host,traffic}=await mount(t,profile)
  host.wake()
  const held=Buffer.from(ctx.pixels),clears=traffic.clears,make=ctx.createImageData
  ctx.createImageData=(...args)=>{
    ctx.createImageData=make
    page.onMemoryWarning()
    return make(...args)
  }
  page.onKeyUp({code:'KeyP'})
  assert(page.paused&&!host.timer&&!host.raf)
  assert.equal(page.loop.stats().detail.discarded,1)
  assert.equal(traffic.puts,1)
  assert.equal(traffic.flushes,1)
  assert.equal(traffic.clears,clears)
  assert(view(ctx.pixels).equals(held))
  page.onKeyUp({code:'ArrowRight'})
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  assert(view(ctx.pixels).equals(view(ref.frame(0,0,Math.PI/4,0,profile==='b'?1.025:.95))))
  assert.equal(traffic.flushes,2)
})

for(const profile of ['r2','b'])for(const full of [false,true]){
  test(profile+' recovers when the host rejects a borrowed '+(full?'full':'band')+' image',async t=>{
    const {page,ctx,host,traffic}=await mount(t,profile)
    const ref=new Misa360(eyeKernel('misa-eye-v3')),put=ctx.putImageData
    if(full)delete ctx.clearRect
    host.wake()
    const held=page.actor.pic
    assert.equal(held.w,full?480:192)
    const failure=Error('upload rejected')
    let expected
    ctx.putImageData=pic=>{
      assert.equal(pic,held)
      expected=Buffer.from(pic.data)
      if(profile==='b')structuredClone(pic.data.buffer,{transfer:[pic.data.buffer]})
      throw failure
    }
    host.pulse(40)
    host.wake()
    assert.equal(page.loop.stats().lastError,failure)
    assert.equal(traffic.flushes,1)
    ctx.putImageData=put
    // The B kernel can switch from a guarded band to a full projection.
    const repaired=new Set()
    for(const at of [80,120]){
      host.pulse(at)
      host.wake()
      assert.equal(page.loop.stats().consecutiveFailures,0)
      assert.notEqual(page.actor.pic,held)
      repaired.add(page.actor.pic.w)
      if(profile==='r2')assert(view(held.data).equals(expected))
      const frame=ref.frame(0,page.previous,page.yaw*Math.PI/180,0,profile==='b'?1.025:.95)
      assert(view(ctx.pixels).equals(view(frame)))
      assert(depth(page.actor.wasm).equals(depth(ref.wasm)))
    }
    assert.deepEqual([traffic.alloc,traffic.puts,traffic.flushes],[1+repaired.size,3,3])
  })
}

test('a failed full put cannot leave pixels outside the next guarded band',()=>{
  const actor=new DirectMisa(eyeKernel('b')),ctx=transferStage(),put=ctx.putImageData
  const ref=new Misa360(eyeKernel('misa-eye-v3')),first=[0,0,0,0,1.025]
  try{
    assert(actor.paint(ctx,...first)&&actor.narrow)
    ctx.putImageData=(pic,...xy)=>{
      assert.equal(pic.w,480)
      put(pic,...xy)
      throw Error('failure after native write')
    }
    assert.throws(()=>actor.paint(ctx,0,.12,0,0,1.025),/after native write/)
    ctx.putImageData=put
    assert(actor.paint(ctx,...first))
    assert(view(ctx.pixels).equals(view(ref.frame(...first))))
    assert.equal(ctx.traffic.clears,2)
  }finally{actor.dispose()}
})

test('a nested direct turn cannot borrow the image still inside the native put',()=>{
  const actor=new DirectMisa(eyeKernel()),ctx=transferStage(),put=ctx.putImageData
  const ref=new Misa360(eyeKernel('misa-eye-v3'))
  const turn=[6,.2,Math.PI/2,0,.95]
  ctx.putImageData=pic=>{
    ctx.putImageData=put
    const held=Buffer.from(pic.data)
    assert(actor.paint(ctx,...turn))
    assert(view(pic.data).equals(held))
  }
  try{
    assert.equal(actor.paint(ctx,6,0),false)
    assert(view(ctx.pixels).equals(view(ref.frame(...turn))))
    assert.equal(ctx.traffic.puts,1)
  }finally{actor.dispose()}
})

for(const raf of [false,true])test('Tai Chi pause, restore and camera each submit a single full image, RAF='+raf,async t=>{
  const {page,ctx,host,traffic}=await mount(t,'taichi',{raf})
  if(raf)host.wake()
  const image=Buffer.from(ctx.pixels)
  page.onKeyUp({code:'KeyP'})
  assert.equal(traffic.flushes,2)
  assert(!host.raf&&!host.timer)
  page.onHide()
  ctx.pixels.fill(71)
  host.nowMs=500
  page.onShow()
  assert.equal(traffic.flushes,3)
  assert(view(ctx.pixels).equals(image))
  page.onKeyUp({code:'ArrowRight'})
  assert(!view(ctx.pixels).equals(image))
  assert.equal(traffic.flushes,4)
  assert(!host.raf&&!host.timer)
  page.onKeyUp({code:'KeyP'})
  host.advance(503)
  assert.equal(traffic.flushes,5)
  assert.equal(traffic.puts,5)
  assert.equal(traffic.fullSets,5)
  assert.equal(page.time,0)
})

function taiChi(options){
  const bytes=readFileSync(new URL('../examples/characters/misa-taichi/taichi.wasm',import.meta.url))
  return new MisaTaiChi(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports,options)
}

test('Tai Chi page retries a failed allocation and recovers from transfer and Wasm renewal',async t=>{
  const {page,ctx,host,traffic}=await mount(t,'taichi')
  const make=ctx.createImageData,put=ctx.putImageData,ref=taiChi()
  ctx.createImageData=(...args)=>{
    ctx.createImageData=make
    throw RangeError('allocation')
  }
  ctx.putImageData=(pic,...xy)=>{
    put(pic,...xy)
    if(traffic.puts===1)structuredClone(pic.data.buffer,{transfer:[pic.data.buffer]})
    if(traffic.puts===2)page.actor.wasm.memory.grow(0)
  }
  host.wake()
  assert.equal(page.loop.stats().consecutiveFailures,1)
  assert.equal(traffic.flushes,0)
  for(let i=1;i<=4;i++){
    host.pulse(i*40)
    host.wake()
    assert.equal(traffic.flushes,i)
    assert.equal(page.loop.stats().consecutiveFailures,0)
    assert(view(ctx.pixels).equals(view(ref.frame(page.time,0,121))))
  }
  assert.equal(traffic.alloc,2)
})

test('Tai Chi keeps queued uploads intact across the final source row and loop boundary',()=>{
  const actor=taiChi({retainsUploads:true}),ref=taiChi(),ctx=transferStage(),pending=[]
  ctx.putImageData=image=>pending.push(image)
  const times=[314.94,314.98,315,315.04,315.08,315.12]
  for(const time of times)actor.paint(ctx,time,0,121)
  assert.equal(pending.length,times.length)
  for(const [i,pic] of pending.entries())
    assert(view(pic.data).equals(view(ref.frame(times[i],0,121))),'held image '+i)
})

test('a rejected Tai Chi upload cannot be mutated by the next frame',()=>{
  const actor=taiChi(),ctx=transferStage(),put=ctx.putImageData
  let pending
  ctx.putImageData=pic=>{pending=pic;throw Error('rejected upload')}
  assert.throws(()=>actor.paint(ctx,0),/rejected upload/)
  const first=Buffer.from(pending.data)
  ctx.putImageData=put
  actor.paint(ctx,.3)
  assert(view(pending.data).equals(first))
  assert(!view(ctx.pixels).equals(first))
})

test('Tai Chi refuses pooled native storage still held by the host',()=>{
  const actor=taiChi({retainsUploads:true}),ctx=transferStage()
  const initial=ctx.createImageData(480,352)
  ctx.createImageData=()=>({...initial,data:new Uint8ClampedArray(initial.data.buffer)})
  actor.paint(ctx,0)
  const first=Buffer.from(initial.data)
  assert.throws(()=>actor.paint(ctx,.2),/Reused Tai Chi/)
  assert.equal(ctx.traffic.puts,1)
  assert(view(initial.data).equals(first))
})

test('Tai Chi retires native writes on hide or unload and restores once',async t=>{
  const {page,ctx,host,traffic}=await mount(t,'taichi')
  const make=ctx.createImageData,put=ctx.putImageData
  ctx.createImageData=(...args)=>{
    ctx.createImageData=make
    page.onHide()
    return make(...args)
  }
  host.wake()
  assert.equal(traffic.puts,0)
  assert(!host.timer&&!host.raf)
  page.onShow()
  host.wake()
  assert.equal(traffic.puts,1)
  assert.equal(traffic.flushes,1)
  Object.defineProperty(ctx,'putImageData',{get(){
    page.onUnload()
    return put
  }})
  host.pulse(40)
  host.wake()
  assert.equal(traffic.puts,1)
  assert.equal(traffic.flushes,1)
  assert(!host.timer&&!host.raf&&!page.loop)
})
