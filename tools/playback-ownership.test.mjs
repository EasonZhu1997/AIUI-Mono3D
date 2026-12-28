import test from 'node:test'
import assert from 'node:assert/strict'
import {createTimeline,createPlayback} from '../lib/playback.js'
import {createLoopJobs} from '../lib/playback-jobs.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const sampleKeys=['clip','timeMs','row','phase','poseKey','nextRowMs']
const frameKeys=[...sampleKeys,'elapsedMs','segment','serial','segmentMs','ended','nextSegmentMs','weight','from']
const clip={count:4,fps:40,poseKey:i=>i}

test('delivery snapshots a private target and clears its slot before reentrant replacement',()=>{
  const callbacks=[],deliveries=[]
  const {timer}=createLoopJobs({setTimeout(fn){callbacks.push(fn);return 0},clearTimeout(){}},()=>0)
  const record=(...args)=>deliveries.push(args)
  timer.queue(record,1,50,0)
  timer.cancel()
  timer.queue((at,token)=>{
    deliveries.push([at,token])
    timer.queue(record,1,90,2)
  },1,60,0)
  callbacks[0]()
  callbacks[1].at=-1
  callbacks[1]()
  callbacks[1]()
  callbacks[2]()
  timer.queue(record,1)
  callbacks[3]()
  assert.deepEqual(deliveries,[[60,0],[90,2],[]])
  assert.equal(timer.job,null)
})

test('timeline frames and blend sources keep their shape and separate identity',()=>{
  const timeline=createTimeline([clip,{...clip,blendMs:50}],{repeat:false})
  const a=timeline.sample(125),b=timeline.sample(125)
  assert.deepEqual(Object.keys(a),frameKeys)
  assert.deepEqual(Object.keys(a.from),sampleKeys)
  assert.deepEqual(a,b)
  assert.notEqual(a,b)
  assert.notEqual(a.from,b.from)
  assert.deepEqual([a.row,a.serial,a.segmentMs,a.nextSegmentMs,a.weight,a.from.row],[1,1,25,75,.5,1])
  Object.freeze(a.from)
  Object.freeze(a)
  const end=timeline.sample(500)
  assert.deepEqual([end.elapsedMs,end.row,end.serial,end.ended,end.nextSegmentMs,end.from],[200,3,1,true,0,null])
  assert.deepEqual(a,b)
})

test('retained playback frames survive nested play, stale timers, hide and new owners',()=>{
  const host=new Clock(),seen=[]
  let old
  const p=createPlayback({host,hz:40,draw(frame){
    Object.freeze(frame)
    return {hit:true}
  },onSubmit(frame,info){
    seen.push([frame,Object.freeze(info)])
    if(seen.length===2)p.play({...clip,fps:20})
  }})
  p.play(clip)
  old=host.timer.fn
  host.wake()
  old()
  assert.equal(seen.length,3)
  assert.equal(host.timer.at,75)
  const pending=host.timer.fn
  p.hide()
  pending()
  assert.equal(host.timer,null)
  p.show()
  pending()
  host.wake()
  assert.equal(p.stats().errors,0)
  assert.equal(new Set(seen.map(row=>row[0])).size,seen.length)
  assert.equal(new Set(seen.map(row=>row[1])).size,seen.length)
  assert.deepEqual(seen.slice(0,3).map(([f,r])=>[f.clip.fps,f.row,f.hz,r.at]),[[40,0,40,0],[40,1,40,25],[20,0,40,25]])
  p.dispose()
  assert.equal(host.timer,null)
})

test('early timer and display observations keep their own captured deadline and generation',()=>{
  const host=new Clock(),times=[],waits=[]
  let p
  const trace={now:()=>host.now(),submit(){},span(name,start){
    if(name!=='displayWait')return
    waits.push(start)
    if(waits.length===1)p.play({...clip,fps:20})
  }}
  p=createPlayback({host,trace,hz:40,draw:()=>times.push(host.now())})
  p.play(clip)
  const old=host.timer.fn
  old.at=-1
  host.wake(10)
  assert.equal(host.timer.at,25)
  const cancelled=host.timer.fn
  host.pulse(15)
  old();cancelled()
  assert.deepEqual(times,[0,15])
  assert.equal(host.timer.at,65)
  host.pulse(65)
  assert.deepEqual(times,[0,15,65])
  assert.deepEqual(waits,[0,15])
  p.dispose()
})

for(const kernel of ['r2','b'])
  test(kernel+' populated stills are released on hide and rebuilt only by the new owner',()=>{
    const ctx=transferStage(false),host=new Clock(),w=eyeKernel(kernel)
    const p=createEyePlayback(ctx,w,{host,hz:48,yaw:Math.PI/2})
    try{
      p.play(6)
      for(let i=0;i<130;i++)host.wake()
      const peak=p.resourceStats().bytes,stale=host.timer.fn
      assert.ok(p.stats().hits>0&&peak>0)
      p.hide()
      assert.equal(p.resourceStats().bytes,0)
      p.pressure()
      w.memory.grow(0)
      assert.ok(p.resume())
      stale()
      assert.equal(host.timer,null)
      p.show()
      const current=host.timer
      stale()
      assert.equal(host.timer,current)
      for(let i=0;i<8;i++)host.wake()
      assert.ok(p.resourceStats().bytes>0)
      assert.equal(p.stats().errors,0)
      p.dispose()
      const final=p.resourceStats()
      assert.ok(final.disposed&&final.peak>=peak)
      assert.equal(final.bytes,0)
    }finally{p.dispose()}
  })

for(const kernel of ['misa-eye-v3','r2','b'])
  test(kernel+' delayed pixels survive a failed flush, another instance, growth, hide and disposal',()=>{
    function instance(){
      const host=new Clock(),ctx=transferStage(false),w=eyeKernel(kernel),put=ctx.putImageData
      const state={host,ctx,w}
      ctx.putImageData=(pic,x,y)=>{state.data=pic.data;put(pic,x,y)}
      state.p=createEyePlayback(ctx,w,{host,hz:48,turn:.4,surface:{retainsUploads:true},
        onSubmit(frame){state.last=frame}})
      state.p.play(6)
      return state
    }
    const a=instance(),b=instance()
    try{
      const held=a.data,expected=held.slice(),key=a.last.poseKey,other=b.last.poseKey
      assert.notEqual(held.buffer,b.data.buffer)
      assert.notEqual(key.buffer,other.buffer)
      const flush=a.ctx.flush
      a.ctx.flush=()=>{throw Error('lost surface')}
      a.host.wake()
      assert.equal(a.p.stats().errors,1)
      assert.equal(a.p.stats().submissions,1)
      a.ctx.flush=flush
      a.w.memory.grow(0)
      a.host.wake()
      assert.equal(a.p.stats().submissions,2)
      assert.equal(a.last.poseKey.buffer,a.w.memory.buffer)
      assert.equal(other.buffer,b.w.memory.buffer)
      assert.notEqual(a.data.buffer,held.buffer)
      a.p.hide()
      a.p.pressure()
      assert.equal(a.host.timer,null)
      assert.equal(a.p.cacheBytes,0)
      b.host.wake()
      assert.equal(b.p.stats().errors,0)
      a.p.resume()
      assert.equal(a.host.timer,null)
      a.p.show()
      a.host.wake()
      assert.equal(a.p.stats().errors,1)
      a.p.dispose()
      assert.equal(a.p.resourceStats().bytes,0)
      assert.ok(view(held).equals(view(expected)))
    }finally{a.p.dispose();b.p.dispose()}
  })

test('display rescue ignores host annotations on a pending timer',()=>{
  const host=new Clock(),times=[]
  const p=createPlayback({host,hz:40,continuous:true,draw:()=>times.push(host.now())})
  p.play(clip)
  const stale=host.timer.fn
  stale.at=-1
  host.pulse(5)
  assert.deepEqual(times,[0])
  assert.equal(host.timer.at,25)
  stale.at=Infinity
  host.pulse(25)
  stale()
  assert.deepEqual(times,[0,25])
  assert.equal(host.timer.at,50)
  p.dispose()
})

test('host annotations cannot postpone the stale display watchdog',()=>{
  const host=new Clock()
  const p=createPlayback({host,hz:40,continuous:true,draw(){}})
  p.play(clip)
  const stale=host.raf
  stale.at=Infinity
  host.advance(100)
  assert.notEqual(host.raf,stale)
  const next=host.timer
  stale()
  assert.equal(host.timer,next)
  p.dispose()
})
