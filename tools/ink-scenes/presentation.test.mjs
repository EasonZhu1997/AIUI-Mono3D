import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Clock,plane} from '../playback-fixtures.mjs'
import {inspectActors,mount,retained} from '../gym-present/demand.mjs'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {openCube} from '../../examples/cube-lab/scene.js'
import {orbitTest} from '../../examples/replay.js'
import {scanout} from '../../examples/scanout.js'

const kernel=readFileSync(new URL('../../assets/mono3d.wasm',import.meta.url))
const native=gymAssets(),layer={clip:'rope',asset:'original'}
const cycleBytes=16*1024*1024

test('a held rig still advances the rope on a normal timed draw',()=>inspectActors(async()=>{
  let clip
  const s=mount(native,retained,{layer,onSubmit:f=>{clip=f.clip}})
  try{
    await s.gym.show()
    const initial=Buffer.from(s.screen),pose=clip.poseKey(0)
    clip.poseKey=()=>pose
    s.host.wake()
    assert.equal(s.gym.status().frame,1)
    assert(!initial.equals(s.screen))
    assert.equal(s.uploads,2)
    assert.equal(s.gym.report().playback.pose.count,0)
  }finally{await s.gym.dispose()}
}))

test('rope cycles avoid re-rasterizing but still repair an unowned surface, depth and exact views',()=>inspectActors(async()=>{
  const a=mount(native,false,{layer}),b=mount(native,false,{layer,cycleBytes})
  const compare=()=>{
    assert(a.screen.equals(b.screen))
    assert(a.depth.equals(b.depth))
    assert(a.screen.equals(b.rgba))
    assert.equal(a.uploads,b.uploads)
    assert.equal(a.host.timer?.at,b.host.timer?.at)
    assert.deepEqual(a.gym.status(),b.gym.status())
  }
  async function step(task){
    for(const s of [a,b])await task(s)
    compare()
  }
  try{
    await step(s=>s.gym.show())
    for(let i=0;i<96;i++){
      b.screen.fill(17)
      await step(s=>s.host.wake())
    }
    assert(b.rasters<=31 && a.rasters>96)
    const stats=b.gym.report().cycle
    assert(stats.hits>60 && stats.bytes<=cycleBytes && stats.bytes>0)
    await step(s=>s.gym.view('simulate'))
    for(const y of [1e-9,.01,.3,0])await step(s=>s.gym.simulate([0,y,0,1]))
    await step(s=>s.gym.rotate(90))
    await step(s=>s.gym.view('fixed'))
    await step(s=>s.gym.rotate(0))
    await step(s=>s.gym.seek(0))
    b.memory.grow(0)
    await step(s=>s.gym.seek(0))
    await step(s=>s.gym.invalidate())
    await step(s=>s.gym.select(1,2))
    await step(s=>s.gym.select(3,0))
    for(let i=0;i<30;i++)await step(s=>s.host.wake())
    await step(s=>s.gym.pressure())
    assert.equal(b.gym.report().cycle.bytes,0)
    await step(s=>s.gym.hide())
    await step(s=>s.gym.show())
  }finally{for(const s of [a,b])await s.gym.dispose()}
}))

test('Cube pause survives a lost surface and reentrant hide cancels the old flush',async()=>{
  const host=new Clock(),ctx=plane(),p=await openCube(ctx,kernel,{host})
  try{
    p.show()
    host.wake()
    const saved=ctx.bytes.slice()
    p.setPaused(true)
    p.hide()
    ctx.bytes.fill(42)
    p.show()
    assert(Buffer.from(saved).equals(Buffer.from(ctx.bytes)),'paint the exact held view after show')
    const put=ctx.putImageData.bind(ctx),before=ctx.flushes
    ctx.putImageData=(...args)=>{put(...args);p.hide()}
    p.setPaused(false)
    if(host.timer)host.wake()
    assert.equal(ctx.flushes,before)
    assert(!host.timer&&!host.raf)
  }finally{p.dispose()}
})

test('Cube and recording obey an explicitly disabled flush even on sealed native contexts',async()=>{
  const host=new Clock(),ctx=plane()
  host.probeContext=()=>({flush:false})
  let reads=0
  Object.defineProperty(ctx,'flush',{get(){reads++;throw Error('disabled hook touched')}})
  const p=await openCube(ctx,kernel,{host})
  try{
    p.show()
    assert.equal(p.stats().submissions,1)
    const tick=await orbitTest(kernel,ctx,()=>0,()=>{},true,{host})
    tick(0)
    assert.equal(reads,0)
  }finally{p.dispose()}
})

test('cache budgets and pressure release private planes without disabling ordinary animation',()=>inspectActors(async()=>{
  assert.throws(()=>mount(native,false,{layer,cycleBytes:cycleBytes+1}),RangeError)
  const s=mount(native,false,{layer,cycleBytes:1500000})
  try{
    assert(await s.gym.show())
    for(let i=0;i<85;i++)s.host.wake()
    const c=s.gym.report().cycle
    assert(c.blocked&&c.peak<=c.limit)
    assert.equal(c.bytes,0)
    assert.equal(s.uploads,86)
    await s.gym.pressure()
    s.host.wake()
    assert.equal(s.uploads,87)
  }finally{await s.gym.dispose()}
}))

const pixels=new Uint8ClampedArray(480*352*4)
test('only a retained, exclusive, clean surface accepts a proven band',()=>{
  for(const flags of [undefined,{exclusive:true},{retained:true},retained,
    {...retained,host:{bindContext:()=>({capabilities:{retained:false}})}}]){
    const ctx=plane(),heights=[]
    ctx.putImageData=({h})=>heights.push(h)
    const d=scanout(ctx,flags,40)
    for(const inside of [true,true,false,true,true])assert(d.write(pixels,inside))
    d.invalidate()
    assert(d.write(pixels,true))
    assert.deepEqual(heights,flags===retained?[352,272,352,352,272,352]:Array(6).fill(352))
  }
})

test('bound submit retains its receiver, explicit veto wins and live methods can be replaced',()=>{
  for(const flush of [false,true]){
    let called=0
    const adapter={capabilities:{flush},get submit(){
      assert(flush)
      return function(){assert.equal(this,adapter);called++}
    }}
    const ctx=plane(),d=scanout(ctx,{host:{bindContext:()=>adapter}})
    assert(d.write(pixels,false))
    assert.equal(called,Number(flush))
    assert.equal(ctx.flushes,0)
  }
  const ctx=plane(),d=scanout(ctx)
  ctx.flush=function(){this.flushes+=4}
  d.write(pixels,true)
  assert.equal(ctx.flushes,4)
})

test('only retry a narrow allocation before entering put, recover after loss or failed flush',()=>{
  for(const fail of ['create','put','flush']){
    const ctx=plane(),heights=[],d=scanout(ctx,retained,40),create=ctx.createImageData
    let exits=0
    ctx.putImageData=({h})=>{heights.push(h);if(h<352&&fail==='put')throw Error(fail)}
    ctx.createImageData=(w,h)=>{if(h<352&&fail==='create')throw Error(fail);return create(w,h)}
    ctx.flush=()=>{exits++;if(exits===2&&fail==='flush')throw Error(fail)}
    assert(d.write(pixels,true))
    if(fail==='create')assert(d.write(pixels,true))
    else assert.throws(()=>d.write(pixels,true),new RegExp(fail))
    assert(d.write(pixels,true))
    assert.deepEqual(heights,[352,fail==='create'?352:272,352])
    assert.equal(exits,fail==='put'?2:3)
  }
})

test('nested invalidation supersedes both the pending write and pending flush',()=>{
  const ctx=plane(),sent=[]
  let pending='valid'
  const d=scanout(ctx,{...retained,valid(){if(pending==='valid')d.invalidate();return true}},40)
  ctx.putImageData=({h})=>{sent.push(h);if(pending==='put')d.invalidate()}
  assert.equal(d.write(pixels,true),false)
  pending='put'
  assert.equal(d.write(pixels,true),false)
  pending=null
  assert(d.write(pixels,true))
  assert.deepEqual(sent,[352,352])
  assert.equal(ctx.flushes,1)
})
