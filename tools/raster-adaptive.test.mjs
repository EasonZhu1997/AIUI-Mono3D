import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache} from 'aiui-mono3d'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,planeBytes,transferStage,view} from './raster-transfer-fixtures.mjs'

const adaptive={adaptive:true}
const playlist=(ids,offsets=[])=>ids.map((id,i)=>({id,durationMs:400,offsetMs:(offsets[i]??0)*1000/60}))
const hot=playlist([0,1])
const low=playlist([0,1,0,2],[0,0,45,0])
const preheat=playlist([0,1,0,2],[110,0,45,0])
const reference=()=>new Misa360(eyeKernel('misa-eye-v3'))
function exact(ctx,w,ref,frame){
  const {clip,row,yaw,pitch,zoom}=frame
  const pixels=view(ref.frame(clip.id,row/60,yaw,pitch,zoom))
  assert(view(ctx.pixels).equals(pixels),'canvas')
  assert(color(w).equals(pixels),'RGBA')
  assert(depth(w).equals(depth(ref.wasm)),'depth bits')
}

test('adaptive admission counts actual searches and copy bytes, including speculative work',()=>{
  assert.throws(()=>new RasterCache({adaptive:1}),RangeError)
  const c=new RasterCache(adaptive)
  const state={width:4,geometry:1,material:1,lighting:1,depthState:1,generation:1,
    rgba:new Uint32Array(12),depth:new Uint32Array(12),camera:[0]}
  const f=i=>({serial:0,poseKey:Uint8Array.of(i)})
  function render(i){
    state.rgba.fill(0);state.depth.fill(0)
    state.rgba[5]=i;state.depth[5]=0x7fc00000+i
    return {x:1,y:1,w:1,h:1}
  }
  c.draw(f(1),state,()=>render(1))
  assert(c.draw(f(1),state,assert.fail).hit)
  assert(!c.warm(f(2),state,assert.fail))
  assert(c.draw(f(1),state,assert.fail,true).unchanged)
  assert(c.warm(f(2),state,()=>render(2)))
  assert.equal(state.depth[5],0x7fc00001)
  assert(c.draw(f(2),state,assert.fail).warmed)
  assert.equal(state.depth[5],0x7fc00002)
  const s=c.stats()
  assert.deepEqual([s.queries,s.warmQueries,s.warmSkips,s.warmHits,s.unchanged],[4,1,1,1,1])
  assert.deepEqual([s.saves,s.keyBytes,s.savedBytes,s.stagedBytes,s.bytes],[2,2,16,0,530])
  assert.deepEqual([s.restores,s.restoredBytes,s.clearedBytes],[3,24,3*96])
  assert(!c.warm(f(3),state,()=>{render(3);throw Error('bad projection')}))
  assert.equal(state.depth[5],0x7fc00002)
  assert(c.warmBlocked&&!c.blocked&&c.resume())
  c.dispose()
  assert.equal(c.stats().bytes,0)
})

test('adaptive cooldown grows on repeated failures, releases both planes and retries without a timer',()=>{
  const c=new RasterCache(adaptive)
  const s={width:1,geometry:1,material:1,lighting:1,depthState:1,generation:1,
    rgba:new Uint32Array(1),depth:new Uint32Array(1),camera:[0]}
  let renders=0
  function draw(i,n){
    return c.draw({serial:Math.floor(i/16),poseKey:Uint32Array.of(n)},s,()=>{
      renders++
      s.rgba[0]=n;s.depth[0]=0x7fc00000+n
    })
  }
  let t=0
  for(const delay of [96,192,384,384]){
    for(let j=0;j<48;j++,t++)assert(!draw(t,t).hit)
    assert.equal(c.cooldown,delay)
    assert(!c.front&&!c.state&&!c.views&&!c.tables.size&&!c.bytes)
    const queries=c.queries
    for(let j=0;j<delay;j++,t++){
      assert(!draw(t,t).hit)
      assert.equal(s.depth[0],0x7fc00000+t)
    }
    assert.equal(c.queries,queries)
  }
  assert.equal(renders,t)
  assert(!draw(t++,8).hit)
  for(let j=0;j<96;j++,t++)assert(draw(t,8).hit)
  assert.deepEqual([c.backoffs,c.retries,c.cooldown,c.bypassed],[4,4,0,1056])
  c.pressure()
  for(let j=0;j<500;j++)assert(!draw(t++,8).hit)
  assert(c.blocked&&!c.bytes)
  assert(c.resume()&&!draw(t++,8).hit&&draw(t,8).hit)
  c.dispose()
})

for(const name of ['r2','b']){
  for(const [scene,list,turn] of [['two cuts',hot,0],['disjoint rows',low,0],
    ['speculation',preheat,0],['turn',hot,.4]]){
    test(name+' '+scene+' preserves all 384 public submissions, source rows and exact planes',()=>{
      const w=eyeKernel(name),ref=reference(),host=new Clock(),ctx=transferStage()
      let frame
      const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,turn,reuse:adaptive,
        onSubmit(f){frame=f}})
      const active=list===hot&&!turn
      try{
        for(let i=0;i<384;i++){
          frame=null
          // No retained surface was promised. A live fallback also has to
          // replace unknown margins, including when its crop stays fixed.
          ctx.pixels.fill(75);color(w).fill(88);depth(w).fill(21)
          if(!i)p.play(list)
          else host.wake()
          assert(frame,p.stats().lastError?.stack)
          const segment=Math.floor(i/16)%list.length,clip=list[segment]
          assert.deepEqual([frame.elapsedMs,frame.clip.id,frame.row,frame.yaw],
            [25*i,clip.id,Math.round(clip.offsetMs*.06)+Math.floor(i%16*1.5),25*i*turn/1000])
          exact(ctx,w,ref,frame)
          if(i===95)assert.equal(p.cacheStats.queries,active?96:0)
        }
        const {cache:c,errors,submissions,skipped,unchanged}=p.stats()
        assert.deepEqual([errors,submissions,skipped,unchanged,ctx.traffic.puts,ctx.traffic.flushes],
          [0,384,0,0,384,384])
        assert.deepEqual([c.queries,c.hits,c.bypassed,c.saves,c.warmed],
          active?[384,352,0,32,0]:[0,0,384,0,0])
        assert.equal(c.savedBytes,c.nativeSavedBytes*2)
        assert.equal(c.keyBytes,c.saves*648)
        assert.equal(c.bytes,c.savedBytes+c.keyBytes+c.saves*256)
        assert.equal(p.resourceStats().peak,active?11251896:0)
      }finally{
        p.dispose()
        assert(p.resourceStats().disposed&&!p.resourceStats().bytes&&!host.timer&&!host.raf)
      }
    })
  }
}

test('a mixed list recovers after a cold opening without another play or a changed deadline',()=>{
  const w=eyeKernel(),host=new Clock(),ctx=transferStage(),ref=reference()
  const list=[...low,...low,...low,...hot,...hot,...hot,...hot,...hot,...hot]
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
  p.play(list)
  for(let i=0;i<384;i++){
    if(i)host.wake()
    assert.equal(f.elapsedMs,25*i)
    exact(ctx,w,ref,f)
    if(i===47||i===143||i===191)assert.equal(p.cacheBytes,0)
  }
  const c=p.cacheStats
  assert.deepEqual([c.backoffs,c.retries,c.hits],[2,2,128])
  assert(p.cacheBytes>0)
  assert.equal(c.queries+c.bypassed,384)
  assert.equal(p.stats().errors,0)
  p.dispose()
})

test('manual camera updates paint on every command and admit again after the view settles',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
  p.play(hot)
  for(let i=1;i<=96;i++){
    p.setView({yaw:i*.01})
    assert.equal(f.yaw,i*.01)
    assert.equal(f.elapsedMs,0)
    assert.equal(ctx.traffic.flushes,i+1)
    exact(ctx,w,ref,f)
  }
  assert.equal(p.cacheStats.queries,1)
  assert.equal(p.cacheBytes,0)
  host.advance(1600)
  assert(p.cacheStats.hits>0&&p.cacheBytes>0)
  assert.equal(p.stats().errors,0)
  p.dispose()
})

test('circular intervals, manual phase and exact camera tokens only influence admission',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
  function check(list,eligible,settings){
    p.play(list,settings)
    assert.equal(p.stats().eligible,eligible)
    exact(ctx,w,ref,f)
  }
  check(playlist([0,1,0,2],[147,0,3,0]),true)
  check(low,false)
  check(low,true,{offsetMs:750})
  check(low,true,{matchPhase:true})
  check(low,false)
  check(playlist([0,1,0,2]).map((clip,i)=>({...clip,yaw:i===2?-0:0})),false)
  check(playlist([0,1,0,2]),true)
  p.dispose()
})

test('tiny budgets suspend attempts early and explicit pressure cannot self-resume',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:{adaptive:true,limit:2048},onSubmit(frame){f=frame}})
  p.play(hot)
  host.advance(2475)
  assert.deepEqual([p.cacheStats.queries,p.cacheStats.budgetSkips,p.cacheStats.bypassed],[4,4,96])
  p.pressure()
  host.advance(5700)
  assert(p.resourceStats().blocked&&!p.resourceStats().bytes)
  assert.equal(p.cacheStats.queries,4)
  exact(ctx,w,ref,f)
  p.hide();w.memory.grow(0)
  assert(p.resume()&&!host.timer)
  p.show()
  assert.equal(p.cacheStats.queries,5)
  exact(ctx,w,ref,f)
  p.dispose()
})

test('one resource owner accounts for mutually exclusive snapshots and turn strips',()=>{
  for(const [name,reuse] of [['misa-eye-v3',adaptive],['r2',false],['b',adaptive]]){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel(name),stock=!w.present
    const p=createEyePlayback(ctx,w,{host,hz:40,reuse,turnStrips:true})
    p.play(hot)
    host.advance(300)
    const first=p.resourceStats()
    assert.equal(first.limit,stock?0:(reuse?16:32)*1024*1024)
    assert.equal(first.bytes,p.cacheBytes)
    assert.equal(first.bytes>0,!stock)
    p.setView({turn:.4})
    host.advance(650)
    const turn=p.resourceStats()
    assert.equal(turn.bytes>0,!stock)
    assert(turn.bytes<=4*1024*1024&&turn.peak===Math.max(first.peak,turn.bytes))
    p.hide()
    assert(!p.resourceStats().bytes&&!host.timer&&!host.raf)
    p.show()
    p.pressure()
    assert(!p.resourceStats().bytes)
    assert.equal(p.resume(),!stock)
    p.dispose();p.dispose()
    const final=p.resourceStats()
    assert(final.disposed&&!final.bytes&&final.peak>=turn.peak&&!p.resume())
    final.bytes=42
    assert.equal(p.resourceStats().bytes,0)
  }
})

for(const name of ['misa-eye-v3','r2','b']){
  test(name+' live reentry, stale timers and heap renewal cannot replace the current owner',()=>{
    for(const action of ['play','hide','dispose','pressure','throw','grow']){
      const host=new Clock(),ctx=transferStage(),w=eyeKernel(name),ref=reference()
      let f,armed=false,triggered=false
      const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
      const op=w.present?'clearRect':'putImageData',call=ctx[op]
      ctx[op]=(...args)=>{
        call(...args)
        if(!armed)return
        triggered=true
        armed=false
        if(action==='throw')throw Error('interrupted live paint')
        if(action==='play')p.play(3)
        else if(action==='grow')w.memory.grow(0)
        else p[action]()
      }
      p.play(low)
      const stale=host.timer.fn
      f=null;armed=true
      host.wake()
      assert(triggered)
      assert.equal(p.stats().errors,+(action==='throw'))
      if(action==='play')assert.equal(f.clip.id,3)
      else if(action!=='grow')assert(!f)
      if(action==='dispose'){
        stale()
        assert(!host.timer&&!p.resourceStats().bytes)
        continue
      }
      if(action==='hide'){stale();assert(!host.timer);p.show()}
      if(action==='pressure')assert.equal(p.resume(),!!w.present)
      host.wake()
      exact(ctx,w,ref,f)
      assert.equal(ctx.traffic.flushes,p.stats().submissions)
      p.dispose()
    }
  })
}

test('admitted crop creation can replace playback while the outer cache is busy',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
  const create=ctx.createImageData
  ctx.createImageData=(width,height)=>{
    ctx.createImageData=create
    p.play(3)
    return create(width,height)
  }
  p.play(hot)
  assert.equal(f.clip.id,3)
  exact(ctx,w,ref,f)
  host.wake()
  exact(ctx,w,ref,f)
  assert.equal(p.stats().errors,0)
  assert.equal(ctx.traffic.flushes,2)
  p.dispose()
})

test('a failed live allocation releases optional storage, retries only on explicit resume and accepts no clear',()=>{
  const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
  let f,failed=0
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
  const create=ctx.createImageData
  ctx.createImageData=(width,height)=>{
    if(height<352){failed++;throw RangeError('crop unavailable')}
    return create(width,height)
  }
  p.play(low)
  host.advance(400)
  assert.equal(failed,1)
  assert(p.resourceStats().blocked&&!p.resourceStats().bytes)
  exact(ctx,w,ref,f)
  delete ctx.clearRect
  ctx.createImageData=create
  assert(p.resume())
  host.wake()
  assert.equal(ctx.traffic.putBytes>=planeBytes,true)
  exact(ctx,w,ref,f)
  p.dispose()
})

test('public turn strips replace unknown margins and reject a consumed or exchanged backing',()=>{
  for(const action of ['overwrite','consume','replace']){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
    let f
    const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,turn:.001,turnStrips:true,
      onSubmit(frame){f=frame}})
    const put=ctx.putImageData
    ctx.putImageData=(pic,...args)=>{
      put(pic,...args)
      if(pic.h===352&&pic.w<192){
        if(action==='consume')structuredClone(pic.data.buffer,{transfer:[pic.data.buffer]})
        if(action==='replace')pic.data=new Uint8ClampedArray(pic.data.length).fill(27)
      }
    }
    p.play(1)
    for(let i=0;i<12;i++){
      if(action==='overwrite')ctx.pixels.fill(119)
      host.wake()
      assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
      exact(ctx,w,ref,f)
    }
    p.dispose()
  }
})

test('qualified warming restores exact planes unless a newer playback has taken ownership',()=>{
  const clips=[75,400].map(durationMs=>({id:0,offsetMs:110*1000/60,durationMs}))
  for(const mode of ['success','failure','play','hide','pressure']){
    const host=new Clock(),ctx=transferStage(),w=eyeKernel(),ref=reference()
    let f,armed=true
    const p=createEyePlayback(ctx,{...w,present(...args){
      const ptr=w.present(...args)
      if(armed&&args[0]===116){
        armed=false
        if(mode==='failure')throw Error('warm render failed')
        if(mode==='play')p.play(3)
        if(mode==='hide'||mode==='pressure')p[mode]()
      }
      return ptr
    }},{host,hz:40,reuse:adaptive,onSubmit(frame){f=frame}})
    p.play(clips)
    host.advance(150)
    assert(!armed)
    assert.equal(p.cacheStats.warmQueries,1)
    assert.equal(p.cacheStats.warmFailures,+(mode==='failure'))
    assert.equal(p.stats().errors,+(mode==='failure'))
    assert.equal(ctx.traffic.puts,7+(mode==='play'))
    assert.equal(f.clip.id,mode==='play'?3:0)
    exact(ctx,w,ref,f)
    if(mode==='hide')p.show()
    if(mode==='pressure')assert(p.resume())
    host.wake()
    exact(ctx,w,ref,f)
    assert.equal(p.cacheStats.warmHits,+(mode==='success'))
    p.dispose()
  }
})

test('renewing the heap inside native callbacks keeps the submitted key and both planes current',()=>{
  for(const name of ['misa-eye-v3','r2','b'])for(const list of [hot,low]){
    for(const op of ['createImageData','putImageData','flush']){
      const host=new Clock(),ctx=transferStage(),w=eyeKernel(name),ref=reference()
      let f,key
      const p=createEyePlayback(ctx,w,{host,hz:40,reuse:adaptive,onSubmit(frame,r){f=frame;key=r.poseKey}})
      const call=ctx[op]
      ctx[op]=(...args)=>{
        ctx[op]=call
        const result=call(...args)
        w.memory.grow(0)
        return result
      }
      p.play(list)
      assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
      assert.equal(ctx.traffic.flushes,1)
      exact(ctx,w,ref,f)
      assert.equal(key.byteLength,648,name+' '+op)
      assert.equal(key.buffer,w.memory.buffer)
      host.wake()
      exact(ctx,w,ref,f)
      assert.equal(ctx.traffic.flushes,2)
      p.dispose()
    }
  }
})
