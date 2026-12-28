// Local contract checks. No wall time, real host, transport or benchmark.
import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {FramePacer} from '../lib/pacing.js'
import {createPlayback,createTimeline} from '../lib/playback.js'
import {PlaybackMetrics} from '../lib/playback-metrics.js'
import {AssetSlot} from '../lib/assets.js'
import {Clock} from './playback-fixtures.mjs'

test('equal timer stamps keep the loaded window and the next earlier sample starts a new one',()=>{
  const p=new FramePacer({rates:[40,30,15],recoveryMs:1500})
  for(let i=0;i<30;i++)p.sample(i*25,24,i,60)
  const window=()=>[p.hz,p.n,p.span,p.work,p.last,p.due,p.repeated,p.spare,p.skips,p.pose]
  const before=window()
  assert.equal(p.hz,30)
  assert(p.n>0&&p.span>0)
  assert.equal(p.sample(725,200,999,60),30)
  assert.deepEqual(window(),before)
  assert.equal(p.sample(724,1,17,60),40)
  assert.deepEqual(window(),[40,0,0,0,724,null,0,0,0,17])
  p.sample(749,1,18,60)
  assert.deepEqual(window(),[40,1,25,1,749,null,0,0,0,18])
})

test('timer recovery keeps 1499 ms of work, closes at 1500, and starts a fresh window at 1501',()=>{
  const p=new FramePacer({rates:[40,20],recoveryMs:1500})
  p.sample(0,1,0)
  assert.equal(p.sample(600,1,1),20) // urgent, even before the recovery boundary
  for(let i=1;i<30;i++)p.sample(600+i*50,1,i+1)
  p.sample(2099,1,31)
  assert.deepEqual([p.hz,p.n,p.span,p.work,p.skips,p.spare],[20,30,1499,30,0,0])
  p.sample(2100,1,32)
  assert.deepEqual([p.hz,p.n,p.span,p.work,p.due],[40,0,0,0,2125])
  p.sample(2101,1,33)
  assert.deepEqual([p.hz,p.n,p.span,p.work,p.skips,p.spare],[40,1,1,1,0,0])
})

test('display recovery requires real unused pulses even at the same work and span',()=>{
  for(const spare of [false,true]){
    const p=new FramePacer({rates:[40,20],recoveryMs:1500})
    assert(p.ready(0));p.submit(1,0)
    assert(p.ready(600));p.submit(1,1)
    assert.equal(p.hz,20)
    for(let i=1;i<=30;i++){
      const now=600+i*50
      if(spare)assert.equal(p.ready(now-20),false)
      assert(p.ready(now))
      p.submit(1,i+1)
      if(i===29)assert.deepEqual([p.span,p.skips,p.spare],[1450,0,spare?29:0])
    }
    assert.deepEqual([p.hz,p.n,p.span,p.spare],[spare?40:20,0,0,0])
  }
})

test('replacement proceeds before an abort-ignoring loader settles, with a late failure fenced',async()=>{
  const slot=new AssetSlot('prior'),gate=Promise.withResolvers(),calls=[]
  const loader={load(id,{signal}){
    calls.push([id,signal])
    return id==='slow'?gate.promise:'fresh'
  }}
  const stale=slot.select(loader,'slow').catch(e=>e.name)
  const fresh=slot.select(loader,'new')
  await drain()
  // Capture the state while the old promise is still pending, then clean up
  // even on an older implementation that serializes both loads.
  const during=[calls.map(([id])=>id),calls[0][1].aborted,slot.current]
  gate.reject(Error('late'))
  const after=await Promise.all([stale,fresh])
  assert.deepEqual(during,[['slow','new'],true,'fresh'])
  assert.deepEqual(after,['AbortError','fresh'])
  assert.equal(slot.current,'fresh')
  assert.equal(slot.generation,1)
  assert.equal(slot.loading,null)
})

test('a malformed matchPhase target raises RangeError without sampling the old clip or retiring its timer',()=>{
  const host=new Clock()
  let calls=0
  const player=createPlayback({host,draw(){}})
  try{
    player.play({count:90,fps:60,poseKey:i=>{calls++;return i}})
    const timer=host.timer
    assert.throws(()=>player.play({},{matchPhase:true}),{constructor:RangeError,message:'Invalid clip'})
    assert.equal(calls,1)
    assert.equal(host.timer,timer)
    host.wake()
    assert(calls>1)
  }finally{player.dispose()}
})

const clip={count:90,fps:60}
for(const [kind,fn] of [
  ['clip',()=>createTimeline({...clip,loop:'false'})],
  ['repeat',()=>createTimeline(clip,{repeat:1})],
  ['transition source',()=>createTimeline(clip,{from:{},blendMs:10})],
  ['transition source row',()=>createTimeline(clip,{from:{clip,row:90},blendMs:10})]
])test('timeline rejects invalid '+kind+' with RangeError',()=>{
  assert.throws(fn,{constructor:RangeError,message:'Invalid '+kind.replace(' row','')})
})

test('the first excess submission preserves counts and invalidates only the overfull series',()=>{
  const m=new PlaybackMetrics(2)
  m.submit(0,0,{hit:false,costMs:3})
  m.submit(1,0,{hit:true})
  m.present(0);m.present(1);m.present(1)
  const full=m.report(1)
  assert(!full.submit.truncated&&!full.layer.truncated)
  assert.equal(full.layer.count,2)
  m.submit(2,1,{hit:true,costMs:4})
  const first=m.report(2)
  assert.deepEqual([first.submit.count,first.submit.truncated,first.submit.p95GapMs],[3,true,null])
  assert.deepEqual([first.pose.count,!!first.pose.truncated,first.p95DrawMs,first.hitRate],[1,false,4,2/3])
  assert.deepEqual([...m.submissions],[0,1])
  m.submit(3,2,{costMs:5});m.present(3)
  const next=m.report(3)
  assert.deepEqual([next.p95DrawMs,next.pose.count,!!next.pose.truncated,next.layer.truncated],[null,2,false,true])
  m.submit(4,3)
  assert.equal(m.report(4).pose.truncated,true)
  assert.throws(()=>m.submit(3,0),RangeError)
  assert.throws(()=>m.present(2),RangeError)
  assert.deepEqual([...m.costs],[3,4])
  assert.deepEqual([...m.changes],[2,3])
  assert.deepEqual([...m.layers],[0,1])
})

test('a layer-only overflow is explicit before any draw and reset clears the flag',()=>{
  const m=new PlaybackMetrics(1)
  m.present(0);m.present(0)
  assert.equal(m.report(0).overflow,false)
  m.present(1)
  const r=m.report(1)
  assert.deepEqual([r.overflow,r.layer.count,r.layer.truncated,r.submit.count],[true,2,true,0])
  m.reset()
  assert.equal(m.report(1).overflow,false)
  for(const bad of [0,-1,1.5,NaN])assert.throws(()=>new PlaybackMetrics(bad),RangeError)
})
