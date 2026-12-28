import test from 'node:test'
import assert from 'node:assert/strict'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {PlaybackMetrics,GazeController,probeContext,pixelBytes} from 'aiui-mono3d'
import {probeContext as probe} from 'aiui-mono3d/host-capabilities'
import {GazeController as Gaze} from 'aiui-mono3d/input'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'

const depth=w=>Buffer.from(w.memory.buffer,eyeLayout.depth,pixelBytes)
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const repeated=[0,0].map(id=>({id,durationMs:10}))
const high=[0,1].map(id=>({id,durationMs:400}))
const low=[0,1,0,2].map((id,i)=>({id,durationMs:400,offsetMs:i===2?750:0}))
const idle=h=>{assert.equal(h.raf,null);assert.equal(h.timer,null)}
class Shared {
  constructor(data,w,h){Object.assign(this,{data,w,h})}
}

test('public host and rotation-only input adapters resolve through the package',()=>{
  assert.equal(probeContext,probe)
  assert.equal(GazeController,Gaze)
})

test('X7 caps real eye-v3 canvas writes and flushes across 30 ms cuts and rapid view changes',()=>{
  for(const name of ['misa-eye-v3','r2']){
    const host=new Clock(),ctx=plane(),actual=[],reference=plane()
    const actor=new Misa360(eyeKernel('misa-eye-v3'))
    let writes=0
    const put=ctx.putImageData
    ctx.putImageData=(...args)=>{writes++;put(...args)}
    const p=createEyePlayback(ctx,eyeKernel(name),{host,adaptive:true,
      onSubmit(f){
        const at=host.now(),id=Math.floor(at/30)%2,row=Math.floor((at%30)*.06)
        const yaw=Math.max(0,Math.ceil(at/5)-1)*.001
        assert.deepEqual([f.clip.id,f.row,f.elapsedMs,f.yaw],[id,row,at,yaw])
        actor.paint(reference,id,row/60,yaw,0,.95)
        assert(bytes(ctx.bytes).equals(bytes(reference.bytes)))
        actual.push(at)
      }})
    p.play([0,1].map(id=>({id,durationMs:30})))
    p.setLowPower(true)
    for(let i=1;i<=200;i++){
      host.advance(i*5)
      p.setView({yaw:i*.001})
    }
    assert.equal(p.stats().errors,0)
    assert.equal(p.elapsedMs,1000)
    assert.deepEqual(actual,Array.from({length:16},(_,i)=>Math.ceil(i*1000/15)))
    assert.equal(writes,16)
    assert.equal(ctx.flushes,16)
    assert.equal(p.stats().submissions,16)
    p.dispose()
    idle(host)
  }
})

test('stock, live only, direct and zero byte budgets never enter the color/depth cache',()=>{
  for(const [name,options] of [['misa-eye-v3',{reuse:true}],['r2',{}],['b',{liveOnly:true,reuse:true}],
    ['r2',{reuse:{limit:0}}]]){
    const host=new Clock(),ctx=plane(),p=createEyePlayback(ctx,eyeKernel(name),{host,...options})
    p.play(0)
    host.advance(320)
    assert.equal(p.hz,44)
    assert.equal(p.stats().errors,0)
    assert.equal(p.stats().writer,'actor')
    assert.equal(p.cacheStats?.misses??0,0)
    if(options.reuse)assert.equal(p.cacheBytes,0)
    else assert(p.cacheBytes>0)
    assert.equal(p.stats().submissions,ctx.flushes)
    p.pressure()
    assert.equal(p.cacheBytes,0)
    host.advance(520)
    assert.equal(p.cacheBytes,0)
    assert.equal(p.resume(),name!=='misa-eye-v3')
    assert.equal(p.resume(),false)
    p.dispose()
    idle(host)
  }
})

for(const name of ['r2','b']){
  test(name+' declines at 96 unproductive lookups until an explicit play, even after pressure',()=>{
    const host=new Clock(),p=createEyePlayback(plane(),eyeKernel(name),{host,hz:40,reuse:true})
    const playlist=[...low,...low,...high,...high]
    p.play(playlist)
    host.advance(2350)
    assert.equal(p.cacheStats.misses,95)
    assert(p.cacheBytes>0)
    host.wake()
    assert.equal(p.cacheStats.misses,96)
    assert(!p.stats().eligible)
    assert.equal(p.cacheBytes,0)
    host.advance(9599)
    assert.equal(p.stats().submissions,384)
    assert.equal(p.stats().writer,'actor')
    p.invalidate()
    p.hide();p.show()
    p.pressure()
    assert(p.cacheStats.blocked)
    assert(p.resume())
    assert(!p.resume())
    host.advance(11800)
    assert.equal(p.cacheStats.hits,0)
    assert.equal(p.cacheStats.misses,96)
    assert.equal(p.cacheBytes,0)
    p.play(high)
    host.advance(16599)
    assert.equal(p.cacheStats.hits,160)
    assert.equal(p.cacheStats.misses,128)
    assert(p.cacheBytes>0&&p.stats().eligible)
    p.pressure()
    p.play(high,{preserveTime:true})
    assert.equal(p.cacheBytes,0)
    assert.equal(p.stats().writer,'actor')
    p.setPaused(true)
    assert(p.resume())
    assert(p.cacheBytes>0)
    idle(host)
    p.hide()
    p.pressure()
    assert(p.resume())
    assert.equal(p.cacheBytes,0)
    p.show()
    assert(p.cacheBytes>0)
    assert.equal(p.stats().errors,0)
    p.dispose()
    assert(p.cacheStats.disposed)
    assert(!p.resume())
    assert.equal(p.cacheBytes,0)
    idle(host)
  })

  test(name+' matches stock color, depth and submits across writers, cuts and clock discontinuity',()=>{
    const host=new Clock(),w=eyeKernel(name),ctx=plane(),ref=new Misa360(eyeKernel('misa-eye-v3'))
    const metrics=new PlaybackMetrics(),frames=[]
    const p=createEyePlayback(ctx,w,{host,metrics,reuse:true,adaptive:true,turn:.37,zoom:1.025,
      onSubmit(f,state){frames.push({f,state})}})
    const writers=new Set()
    let distance2=0
    function check(){
      assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
      const {f,state}=frames.at(-1)
      const {clip,row,yaw,pitch,zoom}=f
      writers.add(p.stats().writer)
      if(state.distance===2)distance2++
      const expected=ref.frame(clip.id,row/60,yaw,pitch,zoom)
      assert(bytes(ctx.bytes).equals(bytes(expected)))
      assert(Buffer.from(w.memory.buffer,eyeLayout.rgba,pixelBytes).equals(bytes(expected)))
      assert(depth(w).equals(depth(ref.wasm)))
      assert.equal(p.stats().submissions,frames.length)
      assert.equal(ctx.flushes,frames.length)
      assert.equal(metrics.report(state.at).submit.count,frames.length)
    }
    p.play([{id:0,yaw:0,durationMs:200},{id:1,durationMs:200},{id:0,yaw:0,durationMs:200}])
    check()
    for(let i=0;i<40;i++){
      if(i===3||i===25)w.memory.grow(0)
      host.wake()
      check()
    }
    assert.deepEqual([...writers],['raster','actor'])
    p.setView({turn:0,yaw:.05})
    p.play([{id:0,durationMs:200},{id:1,durationMs:200},{id:0,durationMs:200}])
    for(let i=0;i<24;i++){host.wake();check()}
    assert(distance2>0)
    host.wake(host.nowMs+700);check()
    assert.equal(p.hz,40)
    const before=p.cacheBytes
    host.nowMs=-500
    const t=p.elapsedMs
    assert.equal(p.cacheBytes,before)
    host.wake(-480);check()
    assert.equal(p.elapsedMs,t+20)
    p.hide();w.memory.grow(0);p.show();check()
    p.dispose()
    idle(host)
  })
}

test('retained needs exclusivity and skips only a valid submitted surface, including after failed flush',()=>{
  for(const exclusive of [false,true]){
    const host=new Clock(),ctx=plane(),metrics=new PlaybackMetrics(),w=eyeKernel()
    const p=createEyePlayback(ctx,w,{host,metrics,reuse:true,surface:{exclusive,retained:true}})
    p.play(repeated)
    host.advance(20)
    assert.equal(p.stats().unchanged,exclusive?2:0)
    assert.equal(p.stats().raster.uploadBytes,pixelBytes)
    assert.equal(ctx.flushes,exclusive?1:3)
    assert.equal(metrics.report(20).submit.count,ctx.flushes)
    const before=ctx.bytes.slice()
    ctx.clearRect()
    p.invalidate()
    assert(bytes(ctx.bytes).equals(bytes(before)))
    const flush=ctx.flush,prior=ctx.flushes
    ctx.flush=()=>{throw Error('lost')}
    p.invalidate()
    assert.equal(p.stats().lastError.message,'lost')
    assert.equal(p.cacheBytes,0)
    ctx.flush=flush
    host.wake()
    assert.equal(ctx.flushes,prior+1)
    assert.equal(p.stats().submissions,ctx.flushes)
    assert.equal(p.stats().consecutiveFailures,0)
    w.memory.grow(0)
    host.wake()
    assert.equal(ctx.flushes,prior+2)
    p.dispose()
    idle(host)
  }
})

test('only exclusive synchronous uploads with a probed, usable Wasm view can avoid copying',()=>{
  class Copies extends Shared {constructor(data,w,h){super(data.slice(),w,h)}}
  for(const [exclusive,synchronous,ImageData,reject] of [[false,true,Shared],[true,false,Shared],
    [true,true,Copies],[true,true,Shared,true],[true,true,Shared,false]]){
    const host=new Clock(),w=eyeKernel(),ctx=plane(),put=ctx.putImageData
    const shared=exclusive&&synchronous&&ImageData===Shared&&!reject
    let attempts=0
    ctx.putImageData=(img,...args)=>{
      if(img instanceof Shared){
        attempts++
        if(reject)throw TypeError('native objects only')
      }
      put(img,...args)
    }
    const p=createEyePlayback(ctx,w,{host,reuse:true,surface:{exclusive,synchronous,ImageData}})
    p.play(0)
    w.memory.grow(0)
    host.wake()
    assert.equal(p.stats().errors,0)
    assert.equal(p.stats().raster.shared,shared)
    assert.equal(p.stats().raster.uploadBytes,shared?0:2*pixelBytes)
    assert.equal(attempts,shared?2:reject?1:0)
    assert.equal(ctx.flushes,2)
    assert(bytes(ctx.bytes).equals(Buffer.from(w.memory.buffer,eyeLayout.rgba,pixelBytes)))
    p.dispose()
    idle(host)
  }
})

test('speculation errors restore both planes and do not stop foreground playback',()=>{
  const host=new Clock(),w=eyeKernel(),ctx=plane(),events=[]
  let fail=true,before
  const wasm={...w,present(...args){
    if(fail&&args[0]===116){
      fail=false
      before=Buffer.from(depth(w))
      w.present(...args)
      throw Error('speculation')
    }
    return w.present(...args)
  }}
  const p=createEyePlayback(ctx,wasm,{host,hz:60,reuse:true,onError:(e,i)=>events.push([e.message,i.phase,i.fatal])})
  const clip={id:0,offsetMs:110*1000/60}
  p.play(clip)
  host.advance(84)
  assert.equal(events.length,1)
  assert.match(events[0][0],/speculation/)
  assert.deepEqual(events[0].slice(1),['warm',false])
  assert(depth(w).equals(before))
  assert(bytes(ctx.bytes).equals(Buffer.from(w.memory.buffer,eyeLayout.rgba,pixelBytes)))
  assert.equal(p.cacheStats.warmFailures,1)
  assert(p.stats().warmBlocked&&p.cacheStats.warmBlocked&&!p.cacheStats.blocked)
  host.advance(150)
  assert.equal(p.stats().submissions,ctx.flushes)
  assert(p.resume())
  p.play(clip)
  host.advance(300)
  assert(p.cacheStats.warmHits>0&&!p.stats().warmBlocked)
  p.dispose()
  idle(host)
})

test('a disposed warm job cannot restore its front over a newly acquired Wasm instance',()=>{
  for(const name of ['r2','b'])for(const mode of ['reuse','throw','grow','separate']){
    const host=new Clock(),ctx=plane(),w=eyeKernel(name),target=mode==='separate'?eyeKernel(name):w
    let next,expectedDepth,job
    const old=createEyePlayback(ctx,{...w,present(...args){
      const ptr=w.present(...args)
      if(args[0]===116&&!next){
        // Synchronous hand-off after the speculative render, before its
        // caller gets control back. There is never a second live writer.
        old.dispose()
        if(mode==='grow')target.memory.grow(0)
        next=createEyePlayback(ctx,target,{host,hz:48,yaw:Math.PI/2})
        next.play(6)
        job=host.timer
        expectedDepth=Buffer.from(depth(target))
        if(mode==='throw')throw Error('retired render')
      }
      return ptr
    }},{host,hz:60,reuse:true})
    try{
      old.play({id:0,offsetMs:110*1000/60})
      const cancelled=host.timer.fn
      host.advance(84)
      assert(next&&job)
      cancelled()
      assert.equal(host.timer,job)
      assert(old.resourceStats().disposed&&!old.resourceStats().bytes)
      assert(bytes(ctx.bytes).equals(Buffer.from(target.memory.buffer,eyeLayout.rgba,pixelBytes)),name+' '+mode+' color')
      assert(depth(target).equals(expectedDepth),name+' '+mode+' depth')
      host.wake()
      assert.equal(next.stats().errors,0)
      assert.equal(next.stats().submissions,2)
    }finally{old.dispose();next?.dispose();idle(host)}
  }
})

test('independent mixer restores its borrowed row even across memory replacement and interrupted fades',()=>{
  const host=new Clock(),w=eyeKernel(),blendWasm=eyeKernel('misa-eye-v3'),ctx=plane()
  const p=createEyePlayback(ctx,w,{host,hz:40,reuse:true,blendWasm})
  const row=()=>new Int16Array(blendWasm.memory.buffer,blendWasm.pose(0),324)
  const saved=row().slice()
  p.play(0)
  w.memory.grow(0)
  p.play(1,{blendMs:100})
  blendWasm.memory.grow(0)
  host.wake()
  assert.equal(p.stats().writer,'blend')
  assert.deepEqual(row(),saved)
  p.play(2,{blendMs:100})
  host.advance(200)
  assert.equal(p.stats().errors,0,p.stats().lastError?.stack)
  assert.deepEqual(row(),saved)
  assert.equal(p.stats().writer,'raster')
  assert.equal(ctx.flushes,p.stats().submissions)
  p.dispose()
  idle(host)
})

test('a newer hide, disposal or replacement during submission supersedes the older draw',()=>{
  for(const phase of ['putImageData','flush','onSubmit'])for(const action of ['hide','dispose','play']){
    const host=new Clock(),ctx=plane()
    let armed=false,observed=0
    function interrupt(){
      if(!armed)return
      armed=false
      if(action==='play')p.play(1)
      else p[action]()
      throw Error('old frame')
    }
    if(phase!=='onSubmit'){
      const real=ctx[phase]
      ctx[phase]=function(...args){real.apply(ctx,args);interrupt()}
    }
    const p=createEyePlayback(ctx,eyeKernel(),{host,reuse:true,onSubmit(){observed++;if(phase==='onSubmit')interrupt()}})
    p.play(0)
    const stale=host.timer.fn,raf=host.raf
    armed=true
    host.wake()
    const count=observed
    stale();raf()
    assert.equal(observed,count)
    assert.equal(p.stats().errors,0)
    if(action==='play'){
      assert.equal(p.stats().writer,'raster')
      assert(host.timer&&host.raf)
    }else idle(host)
    p.dispose()
    assert.equal(p.cacheBytes,0)
    idle(host)
  }
})

test('fatal logic errors cancel both handles and can recover explicitly',()=>{
  const w=eyeKernel(),host=new Clock(),ctx=plane(),events=[]
  let broken=true
  const p=createEyePlayback(ctx,{...w,present:(...a)=>broken?1:w.present(...a)},{host,reuse:true,
    onError(e,{phase,fatal}){events.push([e.message,phase,fatal]);throw Error('observer')}})
  p.play(0)
  host.advance(200)
  assert.deepEqual(events.map(e=>e[2]),[false,false,true])
  assert(events.every(([message,phase])=>phase==='draw'&&/present address/.test(message)))
  assert.equal(ctx.flushes,0)
  idle(host)
  broken=false
  assert(p.select(0))
  assert.equal(ctx.flushes,1)
  p.dispose()
  idle(host)
})

test('memory, visibility and low power handlers release on detach and ignore late events',()=>{
  const host=new Clock(),handlers={},events={}
  let off=0
  for(const k of ['MemoryWarning','VisibilityChange','LowPower'])
    events['on'+k]=fn=>{handlers[k]=fn;return ()=>off++}
  const p=createEyePlayback(plane(),eyeKernel(),{host,adaptive:true,reuse:true,events})
  p.play(0)
  handlers.LowPower(true)
  assert.equal(p.hz,15)
  handlers.MemoryWarning()
  handlers.VisibilityChange(false)
  idle(host)
  handlers.VisibilityChange(true)
  assert.equal(p.cacheBytes,0)
  assert(p.resume())
  assert(p.cacheBytes>0)
  handlers.LowPower(false)
  assert.equal(p.hz,40)
  p.dispose()
  assert.equal(off,3)
  handlers.VisibilityChange(true)
  idle(host)
})
