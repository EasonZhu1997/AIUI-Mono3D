import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as drain} from 'node:timers/promises'
import {batteryPower,createPowerHints,createPlayback,PlaybackMetrics,createMono3DPlayer} from 'aiui-mono3d'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {createGym} from 'aiui-mono3d/misa-gym'
import {gymAssets} from 'aiui-mono3d/misa-gym/build'
import {Clock,plane,eyeKernel} from './playback-fixtures.mjs'

const clips=[0,1].map(id=>({id,fps:60,count:4,durationMs:30}))
const policy={afterMs:3000,recoveryMs:2000}
function until(host,end){
  while(host.now()<end){
    assert(host.timer&&host.raf)
    host.wake()
  }
}

test('load control is opt-in and validates finite, non-overlapping hysteresis windows',()=>{
  const host=new Clock(),draw=()=>{host.nowMs+=22}
  for(const value of [null,0,1,[],{afterMs:999},{recoveryMs:NaN},{busyRatio:2},
    {recoveryRatio:-1},{busyRatio:.6,recoveryRatio:.6},{busyRatio:Infinity}])
    assert.throws(()=>createPlayback({host,draw,sustainedLoad:value}),RangeError)
  const p=createPlayback({host,hz:40,draw})
  p.play(clips)
  until(host,130000)
  assert.equal(p.hz,40)
  assert(!p.stats().lowPower)
  assert(!('load' in p.stats()))
  p.dispose()
})

test('a power request never raises a 10 Hz adaptive overload tier',()=>{
  const host=new Clock(),p=createPlayback({host,adaptive:true,hz:30,
    draw(){host.nowMs+=90}})
  p.play({count:600,fps:60})
  until(host,2000)
  assert.equal(p.hz,10)
  p.setLowPower(true)
  assert.equal(p.hz,10)
  p.play(clips)
  until(host,4000)
  assert.equal(p.hz,10)
  p.dispose()
})

test('an idle or completed frame remains in the load report without charging the subsequent wait',()=>{
  const host=new Clock(),p=createPlayback({host,hz:40,onDemand:true,sustainedLoad:true,
    draw(){host.nowMs+=10}})
  p.play({count:1,fps:60})
  assert(!host.timer&&!host.raf)
  host.nowMs+=3600000
  p.play({count:2,fps:40,loop:false})
  while(host.timer)host.wake()
  const s=p.stats()
  assert.equal(s.load.phases.normal.submissions,s.submissions)
  assert(s.load.phases.normal.activeMs<=100)
  assert.equal(s.load.windows,0)
  p.dispose()
})

test('two minutes of real foreground work trigger a cap across cuts, with sustained recovery at full demand',()=>{
  const host=new Clock(),metrics=new PlaybackMetrics(32)
  let cost=21,warms=0
  const p=createPlayback({host,hz:40,profile:{sustainedLoad:true},metrics,
    warm(){warms++},draw(f){
      assert.equal(f.serial,Math.floor(f.elapsedMs/30))
      host.nowMs+=cost
      return {hit:true,poseKey:f.serial}
    }})
  p.play(clips)
  // A selection change is not a chance to erase prior foreground load.
  until(host,61000)
  p.play(clips,{preserveTime:true})
  until(host,119000)
  assert(!p.stats().load.limited)
  until(host,122000)
  const first=p.stats()
  assert(first.load.limited&&first.lowPower)
  assert.equal(first.hz,15)
  assert.equal(first.load.entries,1)
  assert(first.load.phases.normal.activeMs>=120000)
  const warmBefore=warms
  until(host,190000)
  const held=p.stats()
  assert(held.load.limited)
  assert(held.load.duty<.4&&held.load.projected>.8)
  assert.equal(held.load.entries,1)
  assert.equal(warmBefore,warms)
  cost=3
  until(host,245000)
  assert.equal(p.hz,15)
  until(host,255000)
  const recovered=p.stats()
  assert.equal(recovered.hz,40)
  assert.equal(recovered.load.entries,1)
  assert.equal(recovered.load.exits,1)
  assert(!recovered.lowPower)
  assert.equal(recovered.errors,0)
  const report=metrics.report(p.now(),recovered)
  assert.deepEqual(report.load,recovered.load)
  assert.equal(report.layer,null)
  assert(report.overflow)
  const phases=Object.values(recovered.load.phases)
  assert.equal(phases.reduce((n,s)=>n+s.submissions,0),recovered.submissions)
  assert(phases.every(s=>s.activeMs>=s.workMs))
  assert(first.load.phases.limited.submissions<recovered.load.phases.limited.submissions)
  assert(warms>warmBefore)
  p.dispose()
  assert(!host.timer&&!host.raf)
})

test('pauses, long gaps, clock rollback and external holds cannot create load or fake recovery',()=>{
  const host=new Clock()
  let cost=22
  const p=createPlayback({host,hz:40,sustainedLoad:policy,draw(){host.nowMs+=cost}})
  p.play({count:60,fps:60})
  until(host,2100)
  assert(p.stats().load.highMs>0)
  host.wake(host.now()+700)
  assert.equal(p.stats().load.highMs,0)
  until(host,host.now()+1200)
  host.nowMs-=100
  p.stats()
  host.wake()
  assert.equal(p.stats().load.highMs,0)
  p.setPaused(true)
  p.hide()
  host.nowMs+=300000
  p.show()
  p.setPaused(false)
  assert.equal(p.hz,40)
  until(host,host.now()+3400)
  assert.equal(p.hz,15)
  p.setLowPower(true)
  cost=1
  until(host,host.now()+60000)
  assert(p.stats().load.limited)
  p.setLowPower(false)
  assert.equal(p.hz,15)
  p.hide()
  host.nowMs+=300000
  p.show()
  assert.equal(p.hz,15)
  until(host,host.now()+3500)
  const stats=p.stats()
  assert.equal(stats.hz,40)
  assert.equal(stats.load.exits,1)
  assert(stats.load.phases.hint.activeMs>=59000)
  assert(stats.load.phases.normal.activeMs<20000)
  assert.equal(stats.errors,0)
  p.dispose()
})

test('thermal adapters do not mistake temperatures or missing states for a release',()=>{
  const values=[],p=createPowerHints(x=>values.push(x))
  for(const v of [undefined,'unknown',-1,42,{},NaN,{get state(){throw Error()}}])p.onThermal(v)
  assert.deepEqual(values,[])
  p.onThermal({androidStatus:3})
  for(const v of [2,'moderate',null,'cold',100,null])p.onThermal(v)
  assert.deepEqual(values,[true])
  p.onLowPower(true)
  p.onThermal(0)
  p.setLowPower(true)
  p.onLowPower(false)
  assert.deepEqual(p.stats(),{manual:true,host:false,thermal:false})
  p.setLowPower(false)
  assert.deepEqual(values,[true,false])
  p.onThermal({state:'SERIOUS'})
  p.onThermal({status:'fair'})
  assert.deepEqual(values,[true,false,true,false])
})

test('a real scene and eye player merge thermal, host and manual limits across hide, recovery and detach',async()=>{
  const {meta,files}=gymAssets()
  for(const scene of [false,true]){
    const host=new Clock(),ctx=plane(),events={},handlers={}
    let off=0
    for(const key of ['Thermal','LowPower','VisibilityChange'])
      events['on'+key]=f=>{handlers[key]=f;return ()=>{off++;handlers.Thermal('hot')}}
    const opts={adaptive:true,lowPowerHz:12,sustainedLoad:policy}
    const player=scene?createMono3DPlayer(ctx,{host,events,playback:opts,
      scene:{layers:[{asset:'songfeng',clip:'taichi'}]},
      mount:(surface,options)=>createGym(surface,{...options,meta,read:key=>files[key]})}):
      createEyePlayback(ctx,eyeKernel(),{host,events,...opts})
    if(scene)await player.show()
    else player.play(6)
    assert.equal(player.stats().hz,40)
    handlers.Thermal('hot')
    const n=ctx.flushes
    host.advance(1000)
    assert.equal(player.stats().hz,12)
    assert(ctx.flushes-n<=12&&ctx.flushes-n>=11)
    handlers.VisibilityChange(false)
    handlers.LowPower(true)
    handlers.Thermal('nominal')
    player.setLowPower(true)
    handlers.LowPower(false)
    assert.deepEqual(player.stats().powerHints,{manual:true,host:false,thermal:false})
    assert(!host.timer&&!host.raf)
    host.advance(5000)
    await handlers.VisibilityChange(true)
    assert.equal(player.stats().hz,12)
    player.setLowPower(false)
    assert.equal(player.stats().hz,40)
    host.advance(5500)
    assert(player.stats().load.phases.hint.submissions>=11)
    await player.dispose()
    handlers.Thermal(4)
    handlers.VisibilityChange(true)
    assert.equal(off,3)
    assert(!host.timer&&!host.raf)
  }
})

test('Ink/Web battery adapter unsubscribes, ignores late resolution and reports denied access once',async()=>{
  const battery=Object.assign(new EventTarget(),{level:.14,charging:false})
  const states=[],errors=[]
  const subscribe=batteryPower({getBattery:async()=>battery},{onError:e=>errors.push(e)})
  const off=subscribe(v=>states.push(v))
  await drain()
  assert.deepEqual(states,[true])
  const level=v=>{battery.level=v;battery.dispatchEvent(new Event('levelchange'))}
  level(.19);level(.24);level(NaN);level(.25);level(.10)
  battery.charging=true
  battery.dispatchEvent(new Event('chargingchange'))
  assert.deepEqual(states,[true,false,true,false])
  off();off()
  battery.charging=false
  level(.09)
  subscribe(assert.fail)()
  await drain()
  assert.equal(states.length,4)
  assert.equal(errors.length,0)
  const denied=batteryPower({getBattery(){return Promise.reject(Error('unavailable'))}},
    {onError:e=>errors.push(e)})
  denied(assert.fail)
  await drain()
  assert.equal(errors.length,1)
  assert.throws(()=>batteryPower({},{exit:.15}),RangeError)
})
