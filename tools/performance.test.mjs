import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createPlayback,createTimeline,createResourceBudget,performanceProfile,PlaybackMetrics} from 'aiui-mono3d'
import {createResourceBudget as scopedBudget} from 'aiui-mono3d/resource-budget'
import {qualityProfile,createQualityStage} from 'aiui-mono3d/quality'
import {createQualityEye} from 'aiui-mono3d/quality/eye'
import {createStage} from 'aiui-mono3d/stage'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {createSpatialLayer} from '../lib/spatial.js'
import {bindContext} from '../lib/host-capabilities.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

const clip={count:600,fps:60,poseKey:i=>i}
const fast={afterMs:1000,recoveryMs:2000}
const read=path=>readFileSync(new URL('../examples/characters/'+path,import.meta.url))

test('cache admission cannot wrap a short one-shot playlist past its last element',()=>{
  for(const repeat of [false,true]){
    const host=new Clock(),ctx=plane(),eye=createEyePlayback(ctx,eyeKernel(),{
      reuse:{adaptive:true},host,warmMs:0})
    try{
      eye.play([6,1].map(id=>({id,durationMs:10})),{repeat})
      const {eligible,cache,errors}=eye.stats()
      assert.equal(eligible,repeat)
      assert.equal(cache.queries,Number(repeat))
      assert.equal(cache.bytes>0,repeat)
      assert.equal(ctx.flushes,1)
      assert.equal(errors,0)
      eye.play([6,1].map(id=>({id,durationMs:10})),{preserveTime:true})
      assert.equal(eye.stats().eligible,repeat)
      const short={id:1,durationMs:250}
      for(const shape of [short,[short]]){
        eye.play(shape,{repeat})
        assert.equal(eye.stats().eligible,repeat)
        assert.equal(eye.resourceStats().bytes>0,repeat)
      }
      eye.play([{...short,loop:repeat}])
      assert.equal(eye.stats().eligible,repeat)
    }finally{eye.dispose()}
  }
})

test('explicit display vetoes prevent Eye alias probes, masked flushes and destructive spatial clears',()=>{
  const host=new Clock(),ctx=plane()
  host.probeContext=()=>({drawImage:false,flush:false,imageDataView:false})
  const denied=[]
  for(const key of ['flush','drawImage'])Object.defineProperty(ctx,key,{get(){
    denied.push(key);throw Error(key)
  }})
  ctx.clearRect=()=>denied.push('clear')
  const eye=createEyePlayback(ctx,eyeKernel(),{host,reuse:true,surface:{
    exclusive:true,retained:true,synchronous:true,
    get ImageData(){denied.push('ImageData');throw Error('constructor veto')}
  }})
  try{
    eye.play(6)
    assert.equal(eye.stats().submissions,1)
    assert.equal(eye.stats().errors,0)
    assert(!eye.stats().raster.shared)
    // A crop may need to clear its own canvas before the first upload.
    assert(denied.every(key=>key==='clear'))
  }finally{eye.dispose()}
  denied.length=0
  const spatial=createSpatialLayer(ctx,{x:0,y:0,width:1,height:1},{host,
    snapshot:false,view:()=>null,surface:()=>({getContext:()=>({putImageData(){}})})})
  try{
    spatial.upload({})
    assert.throws(()=>spatial.compose(),/Spatial drawing unavailable/)
    assert.deepEqual(denied,[])
  }finally{spatial.dispose()}
})

test('a spatial binder carries explicit vetoes before clearing, with or without a legacy probe',()=>{
  for(const mode of ['legacy','bound','mixed','allow']){
    let pixel=11,reads=0,clears=0
    const screen={clearRect(){clears++;pixel=0},get drawImage(){
      reads++
      if(mode!=='allow')throw Error('vetoed drawing')
      return function(tile,x,y,w,h){
        assert.equal(this,screen)
        assert.deepEqual([x,y,w,h],[3,5,1,1])
        pixel=tile.pixel
      }
    }}
    const mask={drawImage:mode==='allow',desynchronized:false,flush:false}
    const host=mode==='legacy'?{probeContext:()=>mask}:{
      bindContext:(ctx,requested)=>bindContext(ctx,globalThis,{...requested,...mask}),
      ...(mode==='mixed'&&{probeContext:assert.fail})
    }
    const layer=createSpatialLayer(screen,{x:3,y:5,width:1,height:1},{
      host,view:()=>null,snapshot:false,surface:()=>{
        const tile={getContext:()=>({putImageData(image){tile.pixel=image.data[0]}})}
        return tile
      }})
    try{
      layer.upload({data:Uint8Array.of(47)})
      if(mode==='allow'){
        layer.compose()
        assert.deepEqual([pixel,clears],[47,1])
      }else{
        assert.throws(()=>layer.compose(),/Spatial drawing unavailable/)
        assert.deepEqual([pixel,reads,clears],[11,0,0])
      }
    }finally{layer.dispose()}
  }
})

test('Eye alias checks on a bound context touch only the requested pixel capabilities',()=>{
  const host=new Clock(),ctx=plane(),probes=[]
  class ImageData{constructor(data){this.data=data}}
  host.bindContext=c=>bindContext(c,{ImageData},{drawImage:false,beginPath:false})
  for(const name of ['drawImage','beginPath'])Object.defineProperty(ctx,name,{
    get(){probes.push(name);throw Error(name)}
  })
  const eye=createEyePlayback(ctx,eyeKernel(),{host,reuse:true,surface:{
    exclusive:true,retained:true,synchronous:true,ImageData}})
  try{
    eye.play(6)
    assert.equal(eye.stats().submissions,1)
    assert.deepEqual(probes,[])
  }finally{eye.dispose()}
})

test('a failed crop allocation can resume directly or through the public resource owner',async()=>{
  for(const viaOwner of [false,true]){
    const host=new Clock(),ctx=plane(),create=ctx.createImageData
    let failed=false
    ctx.createImageData=(width,height)=>{
      if(!failed&&width<480){failed=true;throw RangeError('allocation')}
      return create(width,height)
    }
    const eye=createQualityEye(ctx,{read,host,ownsSurface:true,profile:{
      character:'eye-v3',kernel:'r2',cacheBytes:4194304,adaptiveCache:true}})
    const owner=createResourceBudget([{resource:eye,kind:'cache'}])
    try{
      assert(eye.play(6)&&failed)
      function check(blocked){
        assert.equal(eye.stats().cache.blocked,blocked)
        assert.equal(eye.stats().quality.blocked,blocked)
        assert.equal(eye.resourceStats().blocked,blocked)
        assert.equal(owner.stats().blocked,blocked)
      }
      check(true)
      eye.hide()
      eye.show()
      check(true)
      assert.equal(eye.resourceStats().cacheBytes,0)
      if(viaOwner)await owner.resume()
      else assert(eye.resume())
      check(false)
      assert(eye.resourceStats().cacheBytes>0)
      assert.equal(eye.stats().errors,0)
      eye.hide()
      const before=ctx.flushes
      assert.equal(eye.resume(),false)
      assert.equal(ctx.flushes,before)
      assert(!host.timer&&!host.raf)
    }finally{await owner.dispose()}
    assert.equal(eye.resume(),false)
  }
})

test('an uncacheable key is a foreground miss without a table query',()=>{
  const eye=createQualityEye(plane(),{host:new Clock(),read,ownsSurface:true,
    profile:{character:'eye-v3',kernel:'r2',cacheBytes:1,adaptiveCache:true}})
  try{
    assert(eye.play(6))
    const s=eye.stats()
    assert.deepEqual([s.cache.queries,s.cache.skippedKeys,s.cache.misses],[0,1,1])
    assert.deepEqual([s.lookups,s.hitRate,s.quality.hitRate],[1,0,0])
    for(const data of [s.cache,s.quality])assert.deepEqual([data.requestHitRate,data.queryHitRate],[0,null])
    assert.deepEqual(new PlaybackMetrics(4).report(0,s).raster,
      {requests:1,queries:0,requestHitRate:0,queryHitRate:null})
  }finally{eye.dispose()}
})

function run(host,ms){
  const until=host.now()+ms
  for(let i=0;host.now()<until;i++){
    assert(i<20000&&host.timer&&host.raf)
    host.wake()
  }
}

test('renewing Eye memory during flush cannot manufacture or erase a pose change',()=>{
  for(const kernel of ['misa-eye-v3','r2','b']){
    const host=new Clock(),ctx=plane(),metrics=new PlaybackMetrics(4),w=eyeKernel(kernel)
    const poses=[]
    ctx.flush=()=>{if(++ctx.flushes>1)w.memory.grow(0)}
    const player=createEyePlayback(ctx,w,{host,metrics,hz:40,reuse:{adaptive:true},
      onSubmit(frame,info){poses.push(info.poseKey.slice())}})
    try{
      player.play(6)
      player.setView({yaw:.1})
      const same=metrics.report(0,player.stats())
      assert.equal(poses.length,2)
      assert.equal(poses[1].byteLength,648)
      assert.deepEqual(poses[1],poses[0])
      assert.deepEqual([same.submit.count,same.pose.count,same.firstToChangeMs],[2,0,null])
      host.wake()
      assert.notDeepEqual(poses[2],poses[1])
      assert(host.now()>0)
      player.setView({yaw:.2})
      assert.deepEqual(poses[2],poses[3])
      const changed=metrics.report(host.now(),player.stats())
      assert.deepEqual([changed.submit.count,changed.pose.count,changed.firstToChangeMs],[4,1,host.now()])
      assert.equal(player.stats().errors,0)
    }finally{player.dispose()}
  }
})

test('independent cadence, admission and load switches select the same real Eye poses',()=>{
  const list=[0,1,0,2].map((id,i)=>({id,durationMs:400,offsetMs:i===2?750:0}))
  for(const adaptive of [false,true]){
    let reference
    for(const kernel of ['stock','r2','b']){
      for(const adaptiveCache of kernel==='stock'?[false]:[false,true]){
        for(const performance of [false,true]){
          const host=new Clock(),ctx=plane(),frames=[]
          const profile={character:'eye-v3',kernel,adaptive,adaptiveCache,performance,hz:40,
            cacheBytes:kernel==='stock'?0:8388608}
          const eye=createQualityEye(ctx,{read,host,profile,ownsSurface:true,
            onSubmit(f){frames.push([host.now(),f.elapsedMs,f.clip.id,f.row,f.hz])}})
          try{
            assert(eye.play(list))
            host.advance(450)
            const s=eye.stats()
            assert.equal(s.errors,0)
            assert.equal(s.profile.adaptive,adaptive)
            assert.equal(!!s.performance,performance)
            if(kernel!=='stock'){
              assert.equal(s.cache.adaptive,adaptiveCache)
              assert.equal(s.cache.queries===0,adaptiveCache)
            }
            assert.equal(ctx.flushes,frames.length)
            assert(frames.length>16)
            reference??={frames,pixels:Buffer.from(ctx.bytes)}
            assert.deepEqual(frames,reference.frames)
            assert(reference.pixels.equals(new Uint8Array(ctx.bytes.buffer)))
          }finally{eye.dispose()}
        }
      }
    }
  }
})

test('the optional policy is strict, immutable, portable and absent from legacy snapshots',()=>{
  for(const value of [null,0,'auto',NaN,[],{cpu:1},{busyRatio:1.1},{afterMs:999},
    {recoveryRatio:.8},{busyRatio:0},{recoveryMs:Infinity}]){
    assert.throws(()=>createPlayback({draw(){},performance:value}),RangeError)
    assert.throws(()=>qualityProfile({performance:value}),RangeError)
  }
  const input={...fast}
  const profile=qualityProfile({performance:input,onDemand:true,sustainedLoad:true})
  input.afterMs=2
  assert.deepEqual(profile.performance,performanceProfile(fast))
  assert(Object.isFrozen(profile.performance)&&Object.isFrozen(profile.sustainedLoad))
  assert.deepEqual(qualityProfile(JSON.parse(JSON.stringify(profile))),profile)
  assert.throws(()=>qualityProfile({adaptiveCache:true}),RangeError)
  const host=new Clock(),p=createPlayback({host,draw(){host.nowMs+=22},performance:false,hz:40})
  p.play(clip)
  run(host,8000)
  assert.equal(p.hz,40)
  assert(!('performance' in p.stats())&&!('performance' in p.stats().profile))
  p.dispose()
})

test('cost steps down, tests the higher rate before release, and never changes source time',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(32),time=createTimeline(clip)
  const seen=[],rates=[]
  let cost=22
  const p=createPlayback({host,hz:40,performance:true,metrics,draw(f){
    seen.push([host.now(),f.elapsedMs,f.row])
    if(rates.at(-1)!==f.hz)rates.push(f.hz)
    host.nowMs+=cost
    return {hit:true}
  }})
  p.play(clip)
  run(host,1500)
  assert.equal(p.hz,40)
  p.play(clip,{preserveTime:true})
  run(host,1000)
  assert.equal(p.hz,30)
  cost=16
  run(host,7000)
  const first=p.stats().performance
  assert(first.duty<.55&&first.projected>.55)
  assert.equal(p.hz,30)
  cost=49
  run(host,5800)
  assert.equal(p.hz,15)
  assert(p.stats().lowPower)
  cost=3
  run(host,3200)
  assert.equal(p.hz,15)
  run(host,12000)
  assert.equal(p.hz,40)
  assert.deepEqual(rates,[40,30,20,15,20,30,40])
  for(const [at,elapsed,row] of seen){
    assert.equal(elapsed,Math.max(0,at-22))
    assert.equal(row,time.sample(elapsed).row)
  }
  const s=p.stats(),r=metrics.report(p.now(),s)
  assert.deepEqual(s.performance,r.performance)
  assert.equal(s.performance.downs,3)
  assert.equal(s.performance.ups,3)
  assert.equal(s.performance.samples,s.submissions)
  assert.equal(s.performance.activeMs,host.now())
  assert.equal(r.submit.count,s.submissions)
  assert(r.overflow&&!r.layer)
  assert.equal(first.ups,0)
  p.dispose()
  assert(!host.timer&&!host.raf)
})

test('gaps, errors, retries, pauses, hints and rollback cannot manufacture recovery',()=>{
  const host=new Clock()
  let cost=22,fail=false
  const p=createPlayback({host,hz:40,performance:fast,draw(){
    host.nowMs+=cost
    if(fail==='throw')throw Error('failed upload')
    if(fail)return false
  }})
  p.play(clip)
  run(host,1200)
  assert.equal(p.hz,30)
  cost=1
  for(const action of ['hide','pause','hint','rollback','error','retry','gap']){
    run(host,1150)
    assert.equal(p.hz,30,action)
    if(action==='hide'){p.hide();host.nowMs+=8000;p.show()}
    if(action==='pause'){p.setPaused(true);host.nowMs+=8000;p.setPaused(false)}
    if(action==='hint'){
      p.setLowPower(true)
      assert.equal(p.hz,15)
      run(host,5000)
      p.setLowPower(false)
    }
    if(action==='rollback'){host.nowMs-=100;p.stats();host.wake()}
    if(action==='error'){fail='throw';host.wake();fail=false}
    if(action==='retry'){fail=true;run(host,4000);fail=false}
    if(action==='gap')host.wake(host.now()+900)
    assert.equal(p.stats().performance.coolMs,0,action)
    assert.equal(p.hz,30)
  }
  run(host,3300)
  assert.equal(p.hz,40)
  assert.equal(p.stats().errors,1)
  assert.equal(p.stats().performance.ups,1)
  p.dispose()
})

test('one stall or a slow source is insufficient load evidence, even without host signals',()=>{
  for(const fps of [8,30,32,60]){
    const host=new Clock()
    let n=0
    const p=createPlayback({host,hz:40,performance:fast,draw(){host.nowMs+=++n===4?3000:2}})
    p.play({...clip,fps})
    run(host,11000)
    assert.equal(p.stats().performance.downs,0)
    assert.equal(p.hz,40)
    p.dispose()
  }
})

test('a carried ceiling cannot turn a slow fixed view into extra drawing opportunities',()=>{
  for(const moving of [false,true]){
    const host=new Clock()
    let cost=22
    const p=createPlayback({host,hz:40,performance:fast,continuous:moving,draw(){host.nowMs+=cost}})
    p.play(clip)
    run(host,1200)
    assert.equal(p.hz,30)
    cost=0
    const before=p.stats().draws
    p.play({count:8,fps:8})
    host.advance(host.now()+999)
    // The last return from the previous clip still counts against the
    // rolling 30-return limit until exactly the next second.
    assert.equal(p.stats().draws-before,moving?29:8)
    host.advance(host.now()+1)
    assert.equal(p.stats().draws-before,moving?30:9)
    p.dispose()
  }
})

test('a slow adaptive tier and a hard power budget cannot be promoted by another hold',()=>{
  const host=new Clock()
  let cost=90
  const p=createPlayback({host,hz:30,adaptive:true,performance:fast,sustainedLoad:fast,
    draw(){host.nowMs+=cost}})
  p.play(clip)
  run(host,3200)
  assert.equal(p.hz,10)
  assert(p.stats().load.limited)
  p.setLowPower(true)
  cost=1
  run(host,4000)
  p.setLowPower(false)
  assert.equal(p.hz,10)
  run(host,3200)
  assert.equal(p.hz,30)
  assert.equal(p.stats().load.exits,1)
  p.dispose()
})

test('quality eye responds to real R2 submissions and isolates manual, host and thermal holds',()=>{
  const host=new Clock(),ctx=plane(),events={},handlers={}
  for(const name of ['onThermal','onLowPower'])events[name]=fn=>{handlers[name]=fn;return ()=>{}}
  let cost=22
  const eye=createQualityEye(ctx,{host,ownsSurface:true,read,events,
    profile:{character:'eye-v3',kernel:'r2',performance:fast,hz:40,warm:true,cacheBytes:4194304},
    onSubmit(){host.nowMs+=cost}})
  assert(eye.prepare(6))
  assert(eye.play(6))
  for(const value of [98,-10,NaN,{state:'unknown'},{temperature:90},null])handlers.onThermal(value)
  handlers.onLowPower('on')
  assert.equal(eye.stats().hz,40)
  run(host,1200)
  const s=eye.stats()
  assert.equal(s.hz,30)
  assert.equal(s.submissions,ctx.flushes)
  const r=eye.resourceStats()
  assert(r.cacheBytes>0&&r.wasmBytes>0)
  assert.equal(r.bytes,r.cacheBytes+r.wasmBytes)
  handlers.onThermal({androidStatus:4})
  eye.setLowPower(true)
  handlers.onThermal({androidStatus:2})
  handlers.onLowPower(true)
  assert.deepEqual(eye.stats().powerHints,{manual:true,thermal:true,host:true})
  eye.setLowPower(false)
  handlers.onLowPower(false)
  cost=1
  run(host,3000)
  assert.equal(eye.stats().hz,15)
  handlers.onThermal('nominal')
  assert.equal(eye.stats().hz,30)
  assert.equal(eye.stats().warms,s.warms)
  eye.pressure()
  assert.equal(eye.resourceStats().bytes,r.wasmBytes)
  assert(eye.resume())
  run(host,3200)
  assert.equal(eye.stats().hz,40)
  assert.equal(eye.stats().errors,0)
  eye.dispose()
  handlers.onThermal('severe')
  assert.equal(eye.resourceStats().bytes,0)
  assert(!host.timer&&!host.raf)
})

test('Stage playback and quality profiles route the same policy to the live Gym scheduler',async()=>{
  const {meta,files}=gymAssets()
  for(const quality of [true,false]){
    const host=new Clock(),ctx=plane()
    const config={hz:40,performance:fast}
    const options={meta,read:key=>files[key],host,scene:{layers:[{asset:'original',clip:'jog'}]}}
    ctx.flush=()=>{ctx.flushes++;host.nowMs+=22}
    const player=quality?createQualityStage(ctx,{...options,profile:config}):
      createStage(ctx,{...options,playback:config})
    try{
      assert(await player.show())
      run(host,1200)
      const s=player.stats()
      assert.equal(s.hz,30)
      assert.equal(s.performance.downs,1)
      assert.equal(s.submissions,ctx.flushes)
      assert.equal(s.errors,0)
      if(quality){
        assert.equal(s.quality.currentHz,30)
        const r=player.resourceStats()
        assert.equal(r.actorBytes,r.reservedActorBytes)
        assert.equal(r.bytes,r.surfaceBytes+r.poseBuffers+r.reservedActorBytes)
        assert(r.poseBuffers&&r.surfaceBytes)
        await player.hide()
        assert.equal(player.resourceStats().bytes,0)
      }else assert(!('resourceStats' in player))
    }finally{await player.dispose()}
    if(quality)assert.deepEqual([player.resourceStats().disposed,player.resourceStats().bytes],[true,0])
    assert(!host.timer&&!host.raf)
  }
})

test('a power hold retires a speculative Stage checkout without cancelling a foreground show',async t=>{
  const {meta,files}=gymAssets(),host=new Clock(),ctx=plane()
  let stalled=true
  const stage=createQualityStage(ctx,{meta,host,scene:{layers:[{asset:'original',clip:'jog'}]},
    profile:{warm:true,performance:true},read:key=>stalled?new Promise(()=>{}):files[key]})
  t.after(()=>stage.dispose())
  const preparing=stage.prepare()
  stage.setLowPower(true)
  assert(!await preparing)
  assert(!await stage.prepare())
  assert.equal(stage.resourceStats().bytes,0)
  assert.equal(ctx.flushes,0)
  stalled=false
  stage.setLowPower(false)
  const next=stage.prepare(),visible=stage.show()
  stage.setLowPower(true)
  await next
  assert(await visible)
  assert.equal(stage.stats().hz,15)
  assert.equal(ctx.flushes,1)
  stage.setLowPower(false)
  assert.equal(stage.stats().hz,44)
})

test('the public budget trims real eye rasters while retaining the live timeline and borrowed Stage',async t=>{
  assert.equal(scopedBudget,createResourceBudget)
  const host=new Clock(),ctx=plane(),{files,meta}=gymAssets()
  const stage=createQualityStage(plane(),{host:new Clock(),meta,read:key=>files[key],
    scene:{layers:[{asset:'original',clip:'jog'}]},profile:{warm:true}})
  t.after(()=>stage.dispose())
  assert(await stage.prepare())
  const eye=createQualityEye(ctx,{host,read,ownsSurface:true,profile:{
    character:'eye-v3',kernel:'r2',performance:true,cacheBytes:4194304,adaptiveCache:true}})
  assert(eye.play(6))
  const {wasmBytes}=eye.resourceStats(),limitBytes=wasmBytes
  const budget=createResourceBudget([
    {resource:eye,kind:'cache',name:'eye'},
    {resource:stage,kind:'cache',name:'stage',owned:false}
  ],{limitBytes})
  t.after(()=>budget.dispose())
  const before=budget.stats()
  assert.equal(before.bytes,eye.resourceStats().bytes)
  assert.equal(before.borrowedBytes,stage.resourceStats().bytes)
  assert(before.overBytes>0&&before.borrowedBytes>0&&!before.incomplete)
  const trimmed=await budget.enforce()
  assert.equal(trimmed.bytes,wasmBytes)
  assert.equal(trimmed.overBytes,0)
  assert(trimmed.blocked)
  run(host,120)
  assert.equal(eye.resourceStats().cacheBytes,0)
  assert.equal(ctx.flushes,eye.stats().submissions)
  assert(eye.stats().elapsedMs>=120)
  await budget.resume()
  run(host,120)
  assert(eye.resourceStats().cacheBytes>0)
  await budget.dispose()
  assert.equal(budget.stats().bytes,0)
  assert(eye.resourceStats().disposed)
  assert(!host.timer&&!host.raf)
  assert.equal(stage.resourceStats().bytes,before.borrowedBytes)
})
