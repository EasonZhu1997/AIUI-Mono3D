// Exercise the public direct pages with their real renderer and one host
// clock. RAF is a wake-up signal. Neither it nor flush proves scanout.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import test from 'node:test'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {DirectMisa} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {misaLight} from 'aiui-mono3d/misa-light'
import {MisaTaiChi} from '../examples/characters/misa-taichi/actor.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,transferStage,view} from './raster-transfer-fixtures.mjs'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')

async function mount(t,profile,{raf=true,trace=false,flags=[]}={}){
  const root=mkdtempSync(join(tmpdir(),'direct-page-')),dir=join(root,'project')
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const tai=profile==='taichi',builder=tai?'taichi.mjs':'misa-360.mjs'
  const args=tai?[dir,'zh']:['--eye-v3',dir,'zh',profile,...trace?['--trace']:[],...flags]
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
  return {host,ctx,page,traffic:ctx.traffic,ink,wasm}
}

test('direct R2 turn kernels preserve every stock Jog submission and resume after stopping',async t=>{
  for(const flags of [[],['--turn-hz=30']])for(const optional of [false,true]){
    const a=await mount(t,'r2',{flags:[...flags,'--stock-kernel']})
    const b=await mount(t,'r2',{flags:optional?[...flags,'--turn-kernel']:flags})
    assert.equal(a.ink,b.ink)
    assert.equal(digest(a.wasm),'5bb6049e28b71df0780952058571de844a4c8fd0a31c249c03c6c586c5cef2cb')
    assert.equal(digest(b.wasm),optional?'8520554b673e8065808eb4fc067d9cce5cdc59773b93fa7114af1755bf1abd02':
      'ed262301336b412401a12fb30da0df585f9c07f3f5569d5a05674725332c2288')
    assert.equal(b.page.actor.wasm.turn,undefined)
    const check=()=>{
      assert.equal(a.traffic.flushes,b.traffic.flushes)
      assert.equal(a.page.previous,b.page.previous)
      assert.equal(a.page.yaw,b.page.yaw)
      assert.equal(a.page.actor.recalled,b.page.actor.recalled)
      assert.equal(a.page.actor.used,b.page.actor.used)
      assert(view(a.ctx.pixels).equals(view(b.ctx.pixels)))
      assert(color(a.page.actor.wasm).equals(color(b.page.actor.wasm)))
      assert(depth(a.page.actor.wasm).equals(depth(b.page.actor.wasm)))
    }
    const pulse=at=>{
      for(const {host} of [a,b])host.pulse(at)
      assert.equal(a.host.timer?.at,b.host.timer?.at)
      if(!a.host.timer)return
      a.host.wake()
      b.host.wake()
      check()
    }
    a.host.wake()
    b.host.wake()
    check()
    for(let i=1;i<=6;i++)pulse(i*6000)
    assert.equal(a.page.mode,6)
    const before=a.traffic.flushes
    for(let i=1;i<=96;i++)pulse(36000+i*1000/48)
    assert(Math.abs(a.traffic.flushes-before-(flags.length?60:96))<=1)
    for(const {page} of [a,b])page.onKeyUp({code:'Enter'})
    check()
    assert.equal(a.page.turn,false)
    const stopped=a.traffic.flushes,yaw=a.page.yaw
    for(let i=1;i<=144;i++)pulse(38000+i*1000/48)
    assert.equal(a.page.yaw,yaw)
    assert.equal(a.traffic.flushes-stopped,144)
    assert(a.page.actor.recalled)
    for(const {page} of [a,b])assert.equal(page.loop.stats().lastError,null)
  }
})

test('the R2 page presents the enhanced kernel and switches back at a paused pose',async t=>{
  const a=await mount(t,'r2')
  const b=await mount(t,'r2',{flags:['--light=enhanced']})
  const original=await mount(t,'r2',{flags:['--light=original']})
  assert(original.wasm.equals(a.wasm))
  assert.equal(original.ink,a.ink)
  assert.equal(a.ink,b.ink)
  assert.equal(typeof b.page.actor.wasm.setLightV1,'function')
  for(const p of [a,b])p.host.wake()
  assert(!view(a.ctx.pixels).equals(view(b.ctx.pixels)))
  for(const p of [a,b]){
    p.page.onKeyUp({code:'Enter'})
    p.page.onKeyUp({code:'KeyP'})
  }
  const initial=Buffer.from(b.ctx.pixels)
  const all=misaLight('enhanced')
  for(const mode of [0,all,0]){
    b.page.actor.setLighting(mode)
    b.page.loop.invalidate()
    assert(view(b.ctx.pixels).equals(mode?initial:view(a.ctx.pixels)))
    assert(depth(a.page.actor.wasm).equals(depth(b.page.actor.wasm)))
  }
  assert.throws(()=>a.page.actor.setLighting(all),RangeError)
})

test('stock kernel supports R2 tracing and scheduling but rejects other kernels and profiles',async t=>{
  const flags=['--turn-hz=30','--duty-limit=0.8']
  const a=await mount(t,'r2',{trace:true,flags})
  const b=await mount(t,'r2',{trace:true,flags:[...flags,'--stock-kernel']})
  assert.equal(a.ink,b.ink)
  assert(b.wasm.equals(readFileSync(new URL('../examples/characters/misa-eye-v3/r2.wasm',import.meta.url))))
  const root=mkdtempSync(join(tmpdir(),'stock-rejected-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  for(const [profile,...extra] of [['r2','--light=enhanced'],['r2','--smooth-turn'],['r2','--turn-kernel'],['timed'],['r2-zoom'],['b'],['stock']])
    assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',
      join(root,profile),'zh',profile,'--stock-kernel',...extra],{stdio:'pipe'}),/RangeError: --stock-kernel/)
})

test('turn kernel stays unavailable for other direct and timed variants',t=>{
  const root=mkdtempSync(join(tmpdir(),'turn-rejected-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  for(const profile of ['r2-zoom','b','adaptive','performance']){
    assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',
      join(root,profile),'zh',profile,'--turn-kernel'],{stdio:'pipe'}),/--turn-kernel timed or r2 only/)
  }
})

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

test('smooth-turn follows direct submissions in either row mode, with or without a manual cap',async t=>{
  for(const flags of [[],['--turn-hz=30']]){
    const ref=await mount(t,'r2',{flags})
    const smooth=await mount(t,'r2',{flags:['--smooth-turn',...flags]})
    let cost=1
    for(const {ctx,host} of [ref,smooth]){
      const put=ctx.putImageData
      ctx.putImageData=(...args)=>{put(...args);host.nowMs+=cost}
      host.wake()
    }
    for(const ms of [1,34,1]){
      cost=ms
      const before=smooth.traffic.flushes
      for(let i=0;i<96;i++){
        const at=ref.host.nowMs+(ms===34?6:1000/48)
        for(const {host} of [ref,smooth])host.pulse(at)
        assert.equal(smooth.host.timer?.at,ref.host.timer?.at)
        if(!ref.host.timer)continue
        for(const {host} of [ref,smooth])host.wake()
        assert.equal(smooth.traffic.flushes,ref.traffic.flushes)
        assert.equal(smooth.page.yaw,ref.page.yaw)
      }
      assert.equal(smooth.page.actor.half,ms===34)
      if(ms===1)assert(Math.abs(smooth.traffic.flushes-before-(flags.length?60:96))<=2)
    }
  }
})

test('smooth-turn restores a full frame on pause, stop and resume after hiding',async t=>{
  const {host,page,ctx}=await mount(t,'r2',{flags:['--smooth-turn']})
  const ref=new Misa360(eyeKernel()),put=ctx.putImageData
  ctx.putImageData=(...args)=>{put(...args);host.nowMs+=34}
  function check(half){
    const expected=view(ref.frame(page.mode,page.previous-page.start,page.yaw*Math.PI/180,0,.95))
    if(half&&ref.wasm.band())for(let i=0;i<352;i+=2)expected.copyWithin((i+1)*1920,i*1920,(i+1)*1920)
    assert(view(ctx.pixels).equals(expected))
    assert.equal(page.loop.stats().lastError,null)
  }
  function tick(half,ms=40){
    if(!host.timer)host.pulse(host.nowMs+ms)
    host.wake()
    check(half)
  }
  const key=code=>page.onKeyUp({code})
  for(let i=0;i<16;i++)tick(false)
  for(let id=1;id<=8;id++){
    tick(true,6001)
    assert.equal(page.mode,id%8)
    assert(page.actor.half)
    assert.equal(page.actor.used,0)
    assert.equal(page.loop.stats().detail.turn,undefined)
  }
  key('KeyP')
  check(false)
  assert(!page.actor.half)
  key('KeyP')
  for(let i=0;i<16;i++)tick(false)
  tick(true)
  page.onHide()
  ctx.pixels.fill(199)
  page.onShow()
  for(let i=0;i<16;i++)tick(false)
  tick(true)
  for(let i=0;i<2;i++){
    key('Enter')
    check(false)
    assert(!page.turn&&!page.actor.half)
    key('Space')
    check(false)
    for(let j=0;j<15;j++)tick(false)
    tick(true)
  }
  key('ArrowRight')
  check(false)
  assert(!page.turn&&!page.actor.half)
})

test('opt-in span lighting stays out of fixed and paused frames',async t=>{
  const flags=['--smooth-turn','--span-light']
  const {page,host,ctx}=await mount(t,'r2',{flags})
  const ref=new Misa360(eyeKernel()),put=ctx.putImageData
  ctx.putImageData=(...args)=>{put(...args);host.nowMs+=34}
  function exact(){
    return view(ref.frame(page.mode,page.previous-page.start,page.yaw*Math.PI/180,0,.95))
  }
  for(let i=0;i<17;i++){
    if(!host.timer)host.pulse(host.nowMs+40)
    host.wake()
    if(i<16)assert(view(ctx.pixels).equals(exact()))
  }
  assert(page.actor.half&&!page.actor.used)
  const expected=exact()
  for(let i=0;i<352;i+=2)expected.copyWithin((i+1)*1920,i*1920,(i+1)*1920)
  assert(!view(ctx.pixels).equals(expected))
  for(let i=3;i<expected.length;i+=4)assert.equal(ctx.pixels[i],expected[i])
  for(const code of ['KeyP','KeyP','Enter']){
    page.onKeyUp({code})
    assert(!page.actor.half)
    assert(view(ctx.pixels).equals(exact()))
  }
})

test('smooth-turn with --no-half-rows uses exact short spans and the requested cap',async t=>{
  const preset=await mount(t,'r2',{flags:['--smooth-turn','--no-half-rows','--turn-hz=24']})
  const manual=await mount(t,'r2',{flags:['--turn-hz=24','--turn-kernel']})
  assert.equal(preset.ink,manual.ink)
  assert.equal(digest(preset.wasm),'ed262301336b412401a12fb30da0df585f9c07f3f5569d5a05674725332c2288')
  assert.equal(preset.page.actor.wasm.turn,undefined)
  const {page,host,ctx}=preset
  const put=ctx.putImageData
  ctx.putImageData=(...args)=>{put(...args);host.nowMs+=34}
  host.wake()
  for(let i=0;i<12;i++){
    host.pulse(host.nowMs+10)
    if(host.timer)host.wake()
  }
  assert.equal(page.loop.stats().detail.turn.hz,24)
  assert(page.loop.stats().detail.turn.frames>=10)
  assert(view(ctx.pixels).equals(color(page.actor.wasm)))
  page.onKeyUp({code:'Enter'})
  assert(!page.turn)
  assert(view(ctx.pixels).equals(color(page.actor.wasm)))
})

test('smooth-turn defaults to exact short spans across all eight actions',async t=>{
  const smooth=await mount(t,'r2',{flags:['--smooth-turn']})
  assert.equal(digest(smooth.wasm),'e20ccd189df5f3effe7f6f83dae118f5708f556e17e23d668c2a7fed0715f5e2')
  const manual=await mount(t,'r2',{flags:['--turn-kernel']})
  assert(Buffer.byteLength(smooth.ink)<131072)
  assert.equal(smooth.page.actor.threshold,26)
  let cost=18
  for(const {ctx,host} of [smooth,manual]){
    const put=ctx.putImageData
    ctx.putImageData=(...args)=>{put(...args);host.nowMs+=cost}
  }
  for(let id=0;id<8;id++)for(let i=0;i<12;i++){
    cost=i===5?90:18
    for(const {host,page} of [smooth,manual]){
      if(!host.timer)host.pulse(host.nowMs+(i?40:6001))
      host.wake()
      assert.equal(page.mode,id)
      assert.equal(page.loop.stats().lastError,null)
    }
    assert(!smooth.page.actor.half)
    assert.equal(smooth.page.yaw,manual.page.yaw)
    assert(view(smooth.ctx.pixels).equals(view(manual.ctx.pixels)))
    for(const plane of [color,depth])assert(plane(smooth.page.actor.wasm).equals(plane(manual.page.actor.wasm)))
  }
})

test('smooth-turn accepts a custom threshold and stays within the trace page limit',async t=>{
  const {page,ink,host,ctx}=await mount(t,'r2',{flags:['--smooth-turn','--turn-threshold-ms=35.5'],trace:true})
  assert(Buffer.byteLength(ink)<131072)
  assert.equal(page.actor.threshold,35.5)
  const put=ctx.putImageData
  ctx.putImageData=(...args)=>{put(...args);host.nowMs+=34}
  for(let i=0;i<24;i++){
    if(!host.timer)host.pulse(host.nowMs+40)
    host.wake()
    assert(!page.actor.half)
    assert.equal(page.loop.stats().lastError,null)
  }
})

test('smooth-turn rejects incompatible rates, profiles and threshold combinations',t=>{
  const root=mkdtempSync(join(tmpdir(),'smooth-turn-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',
    join(root,'removed'),'zh','r2','--smooth-turn','--short-spans'],{stdio:'pipe'}),/Error: node tools\/misa-360/)
  for(const [profile,...flags] of [
    ['timed','--smooth-turn'],['b','--smooth-turn'],['r2-zoom','--smooth-turn'],
    ['r2','--smooth-turn','--turn-hz=9'],['r2','--smooth-turn','--turn-hz=24','--turn-hz=30'],
    ['r2','--smooth-turn','--duty-limit=0.8'],
    ['r2','--no-half-rows'],['r2','--turn-threshold-ms=25'],
    ['r2','--span-light'],['r2','--smooth-turn','--no-half-rows','--span-light'],
    ['r2','--smooth-turn','--no-half-rows','--turn-threshold-ms=25'],
    ['r2','--smooth-turn','--turn-threshold-ms=0'],['r2','--smooth-turn','--turn-threshold-ms=NaN'],
    ['r2','--smooth-turn','--turn-threshold-ms=27','--turn-threshold-ms=31']
  ])assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs','--eye-v3',
    join(root,'reject'),'zh',profile,...flags],{stdio:'pipe'}),/RangeError/)
})
