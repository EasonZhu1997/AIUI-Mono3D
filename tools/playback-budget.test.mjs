import test from 'node:test'
import assert from 'node:assert/strict'
import {PlaybackMetrics} from '../lib/playback-metrics.js'
import {createPlayback,createTimeline} from '../lib/playback.js'
import {createDynamicPlayer} from '../lib/dynamic.js'
import {PoseCache} from '../lib/pose-cache.js'
import {Clock} from './playback-fixtures.mjs'

const clip={fps:60,count:3600,poseKey:i=>i}

const short={count:8,fps:40},policy={afterMs:1000,recoveryMs:1000}
function through(host,ms){
  for(let n=0;host.timer&&host.nowMs<ms;n++){
    assert(n<200)
    host.wake(Math.max(host.nowMs,host.timer.at))
  }
}
for(const startLoop of [false,true]){
  test('short onEnd cuts preserve '+(startLoop?'recovery':'entry and recovery')+' without duplicate samples',()=>{
    const host=new Clock(),limited=[]
    let ends=0,cost=24,work=0,lastFrames=0
    const next=()=>p.play(short,{repeat:false})
    const p=createPlayback({host,hz:40,sustainedLoad:policy,
      draw(f){host.nowMs+=cost;work+=cost;if(f.ended)lastFrames++},
      onSubmit(f,{at}){if(p.stats().lowPower)limited.push(at)},
      onEnd(){ends++;next();throw Error('superseded notification')}})
    p.play(short,{repeat:startLoop})
    through(host,2200)
    assert.equal(p.hz,15)
    assert.equal(p.stats().load.entries,1)
    assert.equal(p.stats().load.windows,2)
    cost=3
    if(startLoop)next()
    through(host,4500)
    const s=p.stats(),{normal,limited:cap}=s.load.phases
    assert.equal(s.hz,40)
    assert.equal(s.load.exits,1)
    assert.equal(s.errors,0)
    assert.equal(ends,lastFrames)
    assert(ends>0&&host.timer&&host.raf)
    assert.equal(normal.activeMs+cap.activeMs,host.nowMs)
    assert.equal(normal.workMs+cap.workMs,work)
    assert.equal(normal.samples+cap.samples,s.draws)
    assert.equal(normal.submissions+cap.submissions,s.submissions)
    assert(limited.length>=16)
    for(let i=15;i<limited.length;i++)assert(limited[i]-limited[i-15]>=1000)
    p.dispose()
  })
}

test('short onEnd chains discard partial evidence at a real interruption',async()=>{
  for(const stop of ['stop','microtask','hide','pause','gap','rollback','idle']){
    const host=new Clock()
    let ends=0
    const next=()=>p.play(short,{repeat:false})
    const p=createPlayback({host,hz:40,onDemand:true,sustainedLoad:policy,
      draw(){host.nowMs+=24},onEnd(){
        if(++ends===5)return
        // Three short segments plus another two cross the one-second
        // threshold only if the interruption is incorrectly ignored.
        if(ends===3){
          if(stop==='stop')return
          if(stop==='microtask'){queueMicrotask(next);return}
          if(stop==='hide'){p.hide();host.nowMs+=150;p.show()}
          if(stop==='pause'){p.setPaused(true);host.nowMs+=150;p.setPaused(false)}
          if(stop==='gap')host.nowMs+=600
          if(stop==='rollback')host.nowMs-=1
          if(stop==='idle')p.play({count:1,fps:40})
        }
        next()
      }})
    next()
    through(host,3000)
    if(stop==='stop'||stop==='microtask'){
      assert.equal(ends,3)
      assert(!host.timer&&!host.raf)
      host.nowMs+=150
      if(stop==='stop')next()
      else await Promise.resolve()
      through(host,3000)
    }
    const s=p.stats()
    assert.equal(ends,5,stop)
    assert.equal(s.state,'ended',stop)
    assert.equal(s.load.windows,0,stop)
    assert.equal(s.load.entries,0,stop)
    assert.equal(s.errors,0,stop)
    assert(!host.timer&&!host.raf)
    p.dispose()
  }
})

test('short onEnd retry charges only actual submissions under a rolling power cap',()=>{
  const host=new Clock(),returns=[]
  let ends=0,retry=true
  const p=createPlayback({host,hz:40,sustainedLoad:policy,
    draw(f){
      host.nowMs+=f.ended?24:2
      if(f.ended&&retry){retry=false;return false}
    },
    onSubmit(f,{at}){returns.push(at)},
    onEnd(){if(++ends<10)p.play(short,{repeat:false})}})
  p.setLowPower(true)
  p.play(short,{repeat:false})
  const timer=host.timer.fn,raf=host.raf
  through(host,5000)
  timer();raf()
  const s=p.stats()
  assert.equal(ends,10)
  assert.equal(s.state,'ended')
  assert.equal(s.draws,returns.length+1)
  assert.equal(s.load.phases.hint.submissions,returns.length)
  assert.equal(s.load.phases.hint.samples,s.draws)
  assert.equal(s.load.windows+s.errors,0)
  assert(returns.length>=16&&!host.timer&&!host.raf)
  for(let i=15;i<returns.length;i++)assert(returns[i]-returns[i-15]>=1000)
  p.dispose()
})

test('capture has independent bounded series and exact full-interval rates after overflow',()=>{
  const m=new PlaybackMetrics(2)
  m.submit(0,0,{hit:false,costMs:2})
  m.submit(1,0,{hit:true,costMs:3})
  assert.equal(m.overflow,false)
  m.submit(2,1,{hit:true})
  assert.equal(m.overflow,true)
  assert.deepEqual(Array.from(m.submissions),[0,1])
  const a=m.report(2)
  assert(a.overflow&&a.submit.truncated&&!a.pose.truncated)
  assert.equal(a.p95DrawMs,3)
  m.present(3)
  m.present(3)
  m.present(4)
  assert(!m.report(4).layer.truncated)
  for(let i=5;i<100005;i++){
    m.submit(i,i,{hit:true,costMs:i})
    m.present(i)
  }
  const b=m.report(100005)
  assert.equal(b.capacity,2)
  assert.equal(b.hitRateScope,'all')
  assert.equal(b.hitRate,100002/100003)
  assert.equal(b.submit.count,100003)
  assert.equal(b.pose.count,100001)
  assert.equal(b.layer.count,100002)
  assert.equal(b.p95DrawMs,null)
  assert(b.pose.truncated&&b.layer.truncated)
  assert.throws(()=>m.submit(1,0))
  assert.throws(()=>m.present(1))
  m.reset()
  assert(!m.overflow&&!m.report(1).overflow)
})

test('unchanged is a fulfilled display request, never a fake submit or layer present',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(),submitted=[]
  const player=createPlayback({host,metrics,hz:40,onSubmit:f=>submitted.push(f.row),
    draw:f=>({unchanged:f.row<3,hit:f.row===1})})
  player.play(clip)
  host.advance(75)
  const s=player.stats(),r=metrics.report(75)
  assert.deepEqual(submitted,[3,4])
  assert.equal(s.elapsedMs,75)
  assert.equal(s.draws,4)
  assert.equal(s.unchanged,2)
  assert.equal(s.submissions,2)
  assert.equal(s.hitRate,.25)
  assert.equal(r.submit.count,2)
  assert.equal(r.inputToFirstMs,50)
  assert.equal(r.layer,null)
  player.dispose()
})

test('on-demand static holds release both handles until dirty, without suppressing live views or cuts',()=>{
  const host=new Clock(),frames=[]
  const still={count:1,fps:60,poseKey:()=>0}
  let moving=false,ended=0
  const p=createPlayback({host,hz:40,onDemand:true,continuous:()=>moving,
    draw:f=>frames.push(f.segment),onEnd(){ended++}})
  p.play(still)
  host.advance(4000)
  assert(!host.timer&&!host.raf&&p.stats().idle)
  assert.deepEqual(frames,[0])
  p.invalidate()
  assert.equal(frames.length,2)
  p.hide()
  host.advance(6000)
  assert.equal(p.stats().state,'hidden')
  assert.equal(p.stats().runtimeMs,4000)
  p.show()
  assert(p.stats().idle)
  moving=true
  p.invalidate()
  host.advance(6200)
  assert.equal(frames.length,12)
  moving=false
  host.wake()
  assert(!host.timer&&!host.raf)
  p.play([still,still].map(f=>({...f,durationMs:50})))
  host.advance(6325)
  assert.deepEqual(frames.slice(-3),[0,1,0])
  p.play({...still,durationMs:100,loop:false})
  host.advance(6426)
  assert.equal(ended,1)
  assert.equal(p.stats().state,'ended')
  p.dispose()
  assert.equal(p.stats().state,'disposed')
})

test('power hints cap display work, preserve source time and never resume a hidden or paused clip',()=>{
  const host=new Clock(),frames=[]
  let warmed=0
  const profile={adaptive:true,hz:40,lowPowerHz:15}
  const p=createPlayback({host,profile,draw(f){frames.push([host.now(),f.row]);return {hit:true}},
    warm(){warmed++}})
  p.play(clip)
  host.advance(1000)
  assert.equal(p.hz,40)
  const before=warmed,n=frames.length
  assert(before>0)
  p.setLowPower(true)
  host.advance(3000)
  assert.equal(p.hz,15)
  assert.equal(frames.length-n,30)
  assert.equal(warmed,before)
  for(const [t,i] of frames)assert.equal(i,Math.floor(t*60/1000+1e-6))
  p.setPaused(true)
  p.setLowPower(false)
  assert(!host.timer&&!host.raf&&p.stats().paused)
  p.hide()
  host.advance(5000)
  p.setLowPower(true)
  assert(!host.timer&&!host.raf)
  p.show()
  p.setPaused(false)
  p.setLowPower(false)
  host.advance(6000)
  assert.equal(p.stats().hz,40)
  assert.equal(p.stats().runtimeMs,4000)
  p.play({...clip},{preserveTime:true})
  host.advance(6200)
  p.play(clip)
  assert.equal(p.stats().runtimeMs,4200)
  assert.equal(p.stats().elapsedMs,0)
  assert.equal(p.stats().profile.hz,40)
  assert(warmed>before)
  p.dispose()
  assert.throws(()=>createPlayback({host,draw(){},lowPowerHz:60}),RangeError)
})

test('X7: a power budget spans short cuts and blends, with the source clock still in charge',()=>{
  for(const fps of [30,32,60])for(const count of [1,2,17])for(const early of [false,true]){
    const host=new Clock(),drawn=[],submitted=[]
    const list=Array.from({length:count},(_,id)=>({id,count:2,fps,
      durationMs:count===17?3+id%3:30,blendMs:count===17?3:0}))
    const track=createTimeline(list)
    const p=createPlayback({host,adaptive:true,continuous:count===17,lowPowerHz:15,
      draw:f=>drawn.push(f),onSubmit:(f,info)=>submitted.push(info.at)})
    if(early)p.setLowPower(true)
    p.play(list)
    p.setLowPower(true)
    host.advance(3000)
    assert.equal(p.hz,15)
    assert.equal(p.elapsedMs,3000)
    assert.equal(submitted.length,46)
    assert.equal(p.stats().submissions,drawn.length)
    for(let i=0;i<submitted.length;i++){
      const at=Math.ceil(i*1000/15)
      assert.equal(submitted[i],at)
      const actual=drawn[i],expected=track.sample(at)
      for(const key of ['serial','segment','row','phase','weight','elapsedMs','timeMs'])
        assert.equal(actual[key],expected[key],key)
      assert.equal(actual.from?.row,expected.from?.row)
    }
    p.dispose()
    assert(!host.timer&&!host.raf)
  }
})

test('X7: a fast upload following a slow one cannot squeeze an extra return into a rolling second',()=>{
  for(const fps of [30,32,60])for(const early of [true,false]){
    const host=new Clock(),actual=[],times=[]
    const list=[0,1].map(id=>({id,fps,count:2,durationMs:30}))
    const reference=createTimeline(list)
    const p=createPlayback({host,adaptive:true,lowPowerHz:15,
      draw:f=>{
        const expected=reference.sample(f.elapsedMs)
        assert.deepEqual([f.serial,f.clip.id,f.row,f.phase],[expected.serial,expected.clip.id,expected.row,expected.phase])
        host.nowMs+=[18,3,6.5,2,3,4,7,6][actual.length%8]
        actual.push(host.now())
      },onSubmit:(f,s)=>times.push(s.at)})
    if(early)p.setLowPower(true)
    p.play(list)
    p.setLowPower(true)
    while(host.now()<6000)host.wake()
    assert.equal(p.stats().errors,0)
    assert.deepEqual(times,actual)
    assert(actual.length>=85)
    for(let i=15;i<actual.length;i++)assert(actual[i]-actual[i-15]>=1000,
      '16 completed uploads in '+(actual[i]-actual[i-15])+' ms')
    assert.equal(p.elapsedMs,host.now()-actual[0])
    p.dispose()
  }
})

test('power coalesces dense play, preserveTime and camera requests without losing the most recent cut',()=>{
  const host=new Clock(),seen=[]
  const p=createPlayback({host,hz:40,draw:f=>seen.push([host.now(),f.clip.id,f.row,f.elapsedMs])})
  p.setLowPower(true)
  p.play({...clip,id:0})
  for(let i=1;i<=200;i++){
    host.advance(i*5)
    const old=host.timer.fn,pulse=host.raf
    p.play({...clip,id:i},{preserveTime:i%20!==0})
    p.invalidate()
    old();pulse()
    assert(host.timer&&host.raf)
  }
  assert.equal(seen.length,16)
  assert.equal(p.elapsedMs,0)
  host.advance(1067)
  assert.equal(p.stats().runtimeMs,1067)
  for(const [at,id,row,ms] of seen.slice(1)){
    assert.equal(id,Math.min(200,Math.ceil(at/5)-1))
    assert.equal(ms,at-Math.floor(id/20)*100)
    assert.equal(row,Math.floor(ms*60/1000+1e-6))
  }
  p.dispose()
})

test('power cannot catch up after a stalled timer, a stale pulse or a hidden and paused interval',()=>{
  const host=new Clock(),seen=[]
  let ended=0
  const p=createPlayback({host,hz:40,draw:f=>seen.push([host.now(),f.elapsedMs,f.row]),
    onEnd:f=>{ended++;assert(f.ended)}})
  p.play(clip)
  const old=host.timer.fn
  p.setLowPower(true)
  host.pulse(35)
  old()
  assert.equal(seen.length,1)
  host.pulse(132)
  assert.deepEqual(seen.at(-1),[132,132,7])
  host.advance(198)
  assert.equal(seen.length,2)
  host.wake(950)
  assert.deepEqual(seen.at(-1),[950,950,57])
  const stale=host.timer.fn,rescue=host.raf
  host.advance(970)
  p.setPaused(true)
  p.hide()
  host.advance(6000)
  stale();rescue()
  assert.equal(p.elapsedMs,970)
  assert(!host.timer&&!host.raf)
  p.show()
  p.setPaused(false)
  const n=seen.length
  host.advance(7000)
  assert.equal(seen.length-n,15)
  assert.equal(p.elapsedMs,1970)
  p.play([{count:2,fps:60,durationMs:30},{count:2,fps:60,durationMs:30}],{repeat:false})
  host.advance(7200)
  assert.equal(ended,1)
  assert.equal(p.elapsedMs,60)
  assert.equal(seen.length-n,16)
  assert.deepEqual(seen.at(-1),[7067,60,1])
  assert(!host.timer&&!host.raf)
  p.dispose()
})

test('pose memory can recover explicitly after pressure, never repopulates on a stale allocation',()=>{
  let reset=true
  const cache=new PoseCache({allocate(n){
    if(reset){reset=false;cache.reset()}
    return new Uint8Array(n)
  }})
  cache.start(2,1)
  assert(!cache.put(0,Uint8Array.of(4)))
  assert.equal(cache.bytes,0)
  cache.start(2,1)
  assert(cache.put(0,Uint8Array.of(6)))
  cache.pressure()
  assert.equal(cache.stats().peak,1)
  assert(!cache.start(2,1))
  assert(cache.resume()&&cache.start(2,1))
  cache.dispose()
  assert(!cache.resume()&&!cache.start(2,1))
  assert(cache.stats().disposed)
  const host=new Clock()
  let bad=true
  const p=createDynamicPlayer({clips:[{count:3,maxBytes:1,fps:40}],clock:()=>host.now(),
    request:f=>host.requestAnimationFrame(f),cancel:id=>host.cancelAnimationFrame(id),
    allocate(n){if(bad)throw Error('allocator');return new Uint8Array(n)},
    open:()=>({render:i=>Uint8Array.of(i),present(){},compose(){}})})
  p.show()
  assert.equal(p.stats().cacheError.message,'allocator')
  host.pulse(25)
  assert.equal(p.stats().bytes,0)
  bad=false
  assert(p.resumeCache())
  for(let i=2;i<=5;i++)host.pulse(i*25)
  assert.equal(p.stats().bytes,3)
  p.hide()
  assert.equal(p.stats().bytes,0)
  p.dispose()
  assert(!p.resumeCache())
})

test('four simulated hours and 720 timeline swaps retain one timer, one pulse and bounded capture',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(128)
  let commits=0,lastRow=-1
  const p=createPlayback({host,metrics,adaptive:true,draw(f){commits++;lastRow=f.row}})
  p.play(clip)
  for(let i=0;i<720;i++){
    const stale=host.timer.fn,raf=host.raf
    host.advance(host.now()+20000)
    p.setPaused(true)
    p.hide()
    assert(!host.timer&&!host.raf)
    host.nowMs+=5000
    p.show()
    p.setPaused(false)
    p.play({...clip},{preserveTime:true})
    stale();raf()
    assert(host.timer&&host.raf)
    assert.equal(p.hz,40)
    assert.equal(lastRow,(i+1)*1200%3600)
  }
  const r=p.stats()
  assert.equal(r.runtimeMs,14400000)
  assert.equal(r.errors,0)
  assert.equal(r.submissions,commits)
  assert(commits>=576000&&metrics.overflow)
  assert.equal(metrics.submissions.length,128)
  p.dispose()
  assert(!host.timer&&!host.raf)
})
