import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as drain} from 'node:timers/promises'
import {gymProject} from '../../examples/characters/misa-gym/generate.mjs'
import {Clock,plane} from '../playback-fixtures.mjs'
import {createGym} from '../../examples/characters/misa-gym/gym.js'
import {gymAssets} from '../../examples/characters/misa-gym/source.mjs'
import {SceneCamera} from '../../lib/camera.js'
import {createPlayback} from '../../lib/playback.js'
import {Borrowed,inspectActors,mount,replay,retained,synchronous} from './demand.mjs'

const native=gymAssets(),hd=gymAssets(undefined,2)
for(const assets of [native,hd]){
  const scale=assets.meta.scale
  test('Gym '+scale+'x compares every view, both full planes and the original deadlines',async t=>{
    await inspectActors(async()=>{
      const surface=scale===1?retained:synchronous
      for(const name of ['fixed','paused','micro','turn','switch']){
        const result=await replay(createGym,assets,name,surface)
        const {before,after}=result
        assert(after.rasters<before.rasters)
        if(scale===2)assert.equal(after.copyBytes,0)
        if(name==='paused')assert.deepEqual([after.rasters,after.submissions],[1,1])
        if(name==='micro')assert.equal(after.submissions,43) // initial plus every small turn
        if(name==='fixed')assert.equal(after.submissions,before.submissions)
        t.diagnostic(JSON.stringify(result))
      }
    })
  })
}

test('reusing the same storage does not imply the same view, pose, or cord angle',()=>inspectActors(async()=>{
  const m=[1,0,0,0,0,1,0,0,0,0,1,0],camera=new SceneCamera()
  camera.view=()=>({matrix:m,yaw:camera.yaw,state:'fixed'})
  const keys=[]
  let clip
  const s=mount(native,synchronous,{camera,onSubmit:(frame,data)=>{
    keys.push(data.poseKey)
    clip=frame.clip
  }})
  const {gym:g,host}=s
  try{
    assert(await g.show())
    g.pause()
    g.seek(.002)
    assert.equal(g.status().time,.002)
    assert.equal(g.stats().submissions,1)
    // Change only a borrowed high precision camera component. Even when
    // round-to-f32 would erase the difference it must reach the raster.
    m[0]=1+Number.EPSILON
    g.rotate(0)
    assert.equal(s.rasters,2)
    m[0]=1
    g.rotate(0)
    assert.equal(s.rasters,3)
    assert(await g.select(3,2))
    g.seek(.1)
    const before=Buffer.from(s.screen),pose=keys.at(-1)
    // Synthetic counterexample: hold one real rig sample for two different
    // source rows. The room and actor are identical but the cord is not.
    clip.poseKey=()=>pose
    g.seek(.4)
    assert.deepEqual(keys.at(-1),pose)
    assert(!before.equals(s.screen),'the cord still moves between rows')
    const count=s.rasters
    g.seek(.4)
    assert.equal(s.rasters,count)
    assert(!host.timer&&!host.raf)
  }finally{await g.dispose()}
}))

test('head sampling, calibration and dwell observations continue on a held source row',()=>inspectActors(async()=>{
  const events={},camera=new SceneCamera({clock:()=>s.host.now(),sensor:()=>({
    addEventListener(name,fn){events[name]=fn},removeEventListener(name){delete events[name]},
    start(){},stop(){}
  })})
  const s=mount(native,retained,{camera,layer:{clip:'taichi',asset:'songfeng'}})
  const {gym:g,host}=s
  try{
    assert(await g.show())
    g.view('head')
    for(let i=0;i<=13;i++){
      events.reading({quaternion:[0,0,0,1],timestamp:i})
      host.wake()
    }
    assert.equal(g.status().view,'tracking')
    assert(s.samples.length>s.uploads)
    const previous=g.status().frame,count=s.uploads
    events.reading({quaternion:[0,.01,0,1],timestamp:14})
    g.rotate(0)
    assert.equal(g.status().frame,previous)
    assert.equal(s.uploads,count+1)
    const late=events.reading
    g.pause(true)
    const paused=g.status()
    late({quaternion:[0,.15,0,1],timestamp:15})
    assert.deepEqual(g.status(),paused)
    assert.deepEqual(events,{})
    assert(!host.raf&&!host.timer)
  }finally{await g.dispose()}
}))

test('unowned and transient canvases still submit, and lending requires exact synchronous aliasing',()=>inspectActors(async()=>{
  class Copy extends Borrowed {constructor(data,w,h){super(data.slice(),w,h)}}
  class Refuse {constructor(){throw Error('heap rejected')}}
  for(const [surface,skips,shared] of [[undefined,0,0],[{...synchronous,exclusive:false},0,0],
    [{...synchronous,retained:false},0,3],[{...synchronous,synchronous:false},2,0],
    [{...synchronous,ImageData:Copy},2,0],[{...synchronous,ImageData:Refuse},2,0],[synchronous,2,1]]){
    const s=mount(native,surface),g=s.gym
    try{
      assert(await g.show())
      const original=Buffer.from(s.screen)
      g.pause(true)
      if(!skips)s.screen.fill(0)
      g.rotate(0)
      assert(s.screen.equals(original))
      assert.equal(g.stats().unchanged,skips)
      assert.equal(s.shared,shared)
      assert.equal(s.copies,(3-skips-shared)*original.length)
      assert.equal(g.stats().submissions,3-skips)
    }finally{await g.dispose()}
  }
}))

test('clear, memory replacement, pressure and lost visibility retire both view and upload',()=>inspectActors(async()=>{
  const s=mount(hd,synchronous),{gym:g,host}=s
  try{
    assert(await g.show())
    const late=[host.timer.fn,host.raf]
    g.pause(true)
    g.setLowPower(true)
    const original=Buffer.from(s.screen)
    s.screen.fill(0)
    g.invalidate()
    assert(s.screen.equals(original))
    assert.equal(s.rasters,2)
    s.memory.grow(0)
    g.rotate(0)
    assert.equal(s.rasters,3)
    await g.pressure()
    g.recenter()
    assert.equal(s.rasters,4)
    await g.hide()
    s.screen.fill(0)
    g.invalidate()
    for(const call of late)call()
    assert.equal(s.uploads,4)
    await g.show()
    assert.equal(s.shared,5)
    assert(s.screen.equals(original))
    await g.dispose()
    g.rotate(45);g.invalidate();g.show();g.recenter();g.pause(false)
    for(const call of late)call()
    assert.equal(s.uploads,5)
    assert.equal(g.stats().state,'disposed')
    assert(!host.timer&&!host.raf)
  }finally{await g.dispose()}
}))

for(const hook of ['putImageData','flush']){
  test('failed '+hook+' propagates once and the next opportunity fully repairs the surface',()=>inspectActors(async()=>{
    const s=mount(native,synchronous),{gym:g,ctx}=s
    try{
      assert(await g.show())
      g.pause(true)
      const original=Buffer.from(s.screen),put=ctx.putImageData
      let fail=true
      if(hook==='flush')s.beforeFlush=()=>{
        if(fail){fail=false;throw Error(hook)}
      }
      else ctx.putImageData=(...args)=>{
        if(fail){fail=false;throw Error(hook)}
        put(...args)
      }
      g.rotate(75)
      assert.deepEqual(s.errors,[[hook,'draw',0,1,false]])
      assert.equal(g.stats().submissions,1)
      assert.equal(s.uploads,hook==='flush'?2:1)
      s.screen.fill(0)
      g.rotate(0)
      assert(s.screen.equals(original))
      assert.equal(g.stats().submissions,2)
      assert.equal(g.stats().consecutiveFailures,0)
      assert.equal(s.copies,s.screen.length)
      g.rotate(0)
      assert.equal(g.stats().submissions,2)
    }finally{await g.dispose()}
  }))
}

test('disposal inside ImageData and late character completion cannot publish',()=>inspectActors(async()=>{
  class Stop extends Borrowed {
    constructor(...args){super(...args);s.gym.dispose()}
  }
  const s=mount(native,{...synchronous,ImageData:Stop})
  assert.equal(await s.gym.show(),false)
  assert.equal(s.uploads,0)
  assert.equal(s.gym.report().characters,0)
  const gate=Promise.withResolvers(),started=Promise.withResolvers()
  const late=mount(native,retained,{read(id){
    if(id!=='original')return native.files[id]
    started.resolve()
    return gate.promise
  }})
  assert(await late.gym.show())
  const next=late.gym.select(3,0)
  await started.promise
  await late.gym.dispose()
  assert.equal(await next,false)
  gate.resolve(native.files.original)
  await drain()
  assert.equal(late.uploads,1)
  assert(!late.host.timer&&!late.host.raf)
}))

test('custom scheduler receives the policy unchanged and keeps its original draw contract',async()=>{
  const policy=true
  let config
  const s=mount(native,retained,{performance:policy,schedule:options=>{
    config=options
    return createPlayback({...options,performance:undefined})
  }})
  try{
    assert.equal(config.performance,policy)
    assert(await s.gym.show())
    s.gym.pause(true)
    assert.equal(s.gym.stats().unchanged,0)
  }finally{await s.gym.dispose()}
})

for(const keep of [false,true])test('mounted Ink restores on show and retires timers, retained='+keep,async t=>{
  const dir=mkdtempSync(join(tmpdir(),'mono-gym-mounted-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  gymProject(join(dir,'app'),'zh',undefined,undefined,{retained:keep})
  const pageSource=readFileSync(join(dir,'app/pages/index/index.ink'),'utf8')
  const source=pageSource.match(/<script setup>(.*?)<\/script>/s)[1]
    .replace(/^import .*$/gm,'')
    .replace('export default {','return {')
  const host=new Clock(),ctx=plane(),ready=Promise.withResolvers()
  const globals={wx:{createCanvasContext:()=>ctx},performance:host,
    ...Object.fromEntries(Object.entries(native.files).map(([id,bytes])=>[id,{arrayBuffer:()=>bytes}])),
    ...Object.fromEntries(['setTimeout','clearTimeout','requestAnimationFrame','cancelAnimationFrame']
      .map(k=>[k,host[k].bind(host)]))}
  const page=Function(...Object.keys(globals),source)(...Object.values(globals))
  page.setData=()=>{
    if(page.gym?.status().error)ready.reject(Error('Gym failed to load'))
    if(ctx.flushes)ready.resolve()
  }
  page.onLoad()
  page.onShow()
  const lateBoot=host.timer.fn
  page.onReady()
  await ready.promise
  const gym=page.gym,late=host.timer.fn
  const key=code=>page.onKeyUp({code,preventDefault(){}})
  key('Space');key('KeyR')
  const first=keep?1:4
  assert.equal(ctx.flushes,first)
  assert.equal(gym.stats().unchanged,keep?3:0)
  assert(!host.raf&&!host.timer)
  key('ArrowRight')
  assert.equal(ctx.flushes,first+1)
  const clean=ctx.bytes.slice()
  page.onHide()
  ctx.clearRect()
  page.onShow()
  assert.equal(ctx.flushes,first+2)
  assert.deepEqual(ctx.bytes,clean)
  page.onUnload()
  lateBoot();late()
  assert(!page.gym&&!host.raf&&!host.timer)
  assert.equal(gym.stats().state,'disposed')
  assert.equal(ctx.flushes,first+2)
})

test('a new owner inside put wins over the superseded upload',()=>inspectActors(async()=>{
  const s=mount(native,synchronous),{gym:g,ctx,host}=s
  try{
    assert(await g.show())
    const put=ctx.putImageData
    ctx.putImageData=(...args)=>{
      ctx.putImageData=put
      put(...args)
      g.seek(.5)
    }
    host.wake()
    assert.deepEqual([s.uploads,s.flushes,g.stats().submissions,g.status().frame],[3,2,2,24])
    const committed=Buffer.from(s.screen)
    g.rotate(0)
    assert.equal(s.uploads,3)
    assert(s.screen.equals(committed)&&s.screen.equals(s.rgba))
    assert(host.timer&&host.raf)
  }finally{await g.dispose()}
}))

test('source chunk and screen crossings restore the whole room after a turn away',()=>inspectActors(async()=>{
  for(const assets of [native,hd]){
    const layer={asset:'original',clip:'jog'},reads=[]
    const a=mount(assets,undefined,{layer})
    const b=mount(assets,synchronous,{layer,assets:{readChunk(part){
      reads.push(part.sha256)
      return assets.pack.chunks.get(part.sha256)
    }}})
    try{
      for(const s of [a,b]){
        assert(await s.gym.show())
        s.gym.pause(true)
        s.gym.view('simulate')
      }
      const chunks=assets.meta.manifest.assets.find(t=>t.id==='jog').chunks
      assert(chunks.length>1)
      assert.deepEqual(reads.sort(),chunks.map(p=>p.sha256).sort())
      // Row 48 itself straddles the 64 KiB seam. Move the silhouette
      // across 100px boundaries and completely beyond the edge, then back.
      for(const row of [47,48,49,97,98]){
        for(const s of [a,b])s.gym.seek(row/60)
        const center=Buffer.from(a.screen)
        for(const angle of [.02,.07,.22,.8,-.15,0]){
          for(const s of [a,b])s.gym.simulate([0,Math.sin(angle),0,Math.cos(angle)])
          assert.equal(b.gym.status().frame,row)
          assert(a.screen.equals(b.screen)&&a.depth.equals(b.depth))
          if(angle===.8)assert(!b.depth.some(x=>x!==0))
        }
        assert(center.equals(b.screen))
      }
      assert.deepEqual(b.errors,[])
    }finally{await a.gym.dispose();await b.gym.dispose()}
  }
}))
