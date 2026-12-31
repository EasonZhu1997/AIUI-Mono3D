import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createDutyLimit} from '../lib/playback-jobs.js'
import {createPlayback} from '../lib/playback.js'
import {createDirectShowcase} from '../lib/rg-direct.js'
import {Clock} from './playback-fixtures.mjs'

const loop={id:'loop',count:6000,fps:60,poseKey:k=>k}

test('the limiter validates its option, attacks fast and decays slowly',()=>{
  assert.equal(createDutyLimit(null),null)
  assert.equal(createDutyLimit(undefined),null)
  assert.equal(createDutyLimit(false),null)
  for(const bad of [0,.1,1.1,'.8',NaN,true])assert.throws(()=>createDutyLimit(bad),RangeError,String(bad))
  const d=createDutyLimit(.8)
  assert.equal(d.spacing(),0)
  d.observe(20)
  assert.equal(d.spacing(),25)
  d.observe(0)
  assert(d.spacing()>0&&d.spacing()<25)
  d.observe(-1);d.observe(NaN)
  assert(Number.isFinite(d.spacing()))
  d.reset()
  assert.equal(d.spacing(),0)
})

// Run a direct loop for `seconds` of virtual time at 60 Hz display pulses.
function directRun(costMs,options,{raf=true,seconds=10}={}){
  const host=new Clock(),starts=[]
  if(!raf){host.requestAnimationFrame=undefined;host.cancelAnimationFrame=undefined}
  const p=createDirectShowcase({},()=>{starts.push(host.nowMs);host.nowMs+=costMs},{host,...options})
  p.show()
  if(host.timer)host.wake()
  const end=seconds*1000
  for(let t=host.nowMs;t<end;){
    if(raf){
      t=Math.max(t+1000/60,host.nowMs)
      host.pulse(t)
      if(host.timer&&host.timer.at<=host.nowMs)host.wake()
    }else{
      if(!host.timer)break
      host.wake()
      t=host.nowMs
    }
  }
  const stats=p.stats()
  p.dispose()
  return {starts,stats}
}
const spacing=starts=>(starts.at(-1)-starts[0])/(starts.length-1)

test('direct loop: default output is identical with and without the option',()=>{
  for(const raf of [true,false])for(const cost of [4,19,30]){
    const a=directRun(cost,{},{raf}),b=directRun(cost,{dutyLimit:null},{raf})
    assert.deepEqual(a.starts,b.starts)
    assert.equal(a.stats.detail.duty,undefined)
  }
})

test('direct loop: a heavy frame is spaced to the duty limit on both timer and RAF drivers',()=>{
  for(const raf of [true,false]){
    const base=directRun(30,{},{raf}),limited=directRun(30,{dutyLimit:.8},{raf})
    // 30 ms of work every 30 ms is a 100% duty cycle.
    assert(30/spacing(base.starts)>.95,String(spacing(base.starts)))
    const duty=30/spacing(limited.starts)
    assert(duty<=.8+.02,raf+' duty '+duty)
    assert(duty>=.55,raf+' over-throttled '+duty)
    assert(limited.stats.detail.duty.held>0)
    assert(limited.starts.length<base.starts.length)
  }
})

test('direct loop: a frame already inside the limit is not slowed',()=>{
  for(const raf of [true,false]){
    const base=directRun(4,{},{raf}),limited=directRun(4,{dutyLimit:.8},{raf})
    assert.deepEqual(limited.starts,base.starts)
    assert.equal(limited.stats.detail.duty.held,0)
  }
})

test('direct loop: the limit relaxes when frames get cheap again',()=>{
  const host=new Clock(),starts=[]
  let cost=30
  const p=createDirectShowcase({},()=>{starts.push(host.nowMs);host.nowMs+=cost},{host,dutyLimit:.8})
  p.show();if(host.timer)host.wake()
  let t=host.nowMs
  const tick=until=>{while(t<until){t=Math.max(t+1000/60,host.nowMs);host.pulse(t);if(host.timer&&host.timer.at<=host.nowMs)host.wake()}}
  tick(3000)
  const heavy=starts.length
  cost=3;starts.length=0
  tick(6000)
  p.dispose()
  assert(starts.length>heavy*1.5,'cheap frames resumed: '+starts.length+' vs '+heavy)
  assert(spacing(starts.slice(10))<26)
})

// Playback: the clip clock runs on the host clock, draw adds `cost`.
function playbackRun(cost,options,seconds=10){
  const host=new Clock(),starts=[],rows=[]
  const p=createPlayback({host,hz:44,...options,draw:f=>{starts.push(host.nowMs);rows.push(f.row);host.nowMs+=cost}})
  p.play(loop)
  while(host.timer&&host.nowMs<seconds*1000)host.wake()
  const stats=p.stats()
  p.dispose()
  return {starts,rows,stats}
}

test('createPlayback: default settings and timing are unchanged',()=>{
  const a=playbackRun(19,{}),b=playbackRun(19,{dutyLimit:null})
  assert.deepEqual(a.starts,b.starts)
  assert.equal(a.stats.duty,undefined)
  assert.equal('dutyLimit' in a.stats.profile,false)
})

test('createPlayback: submissions stay within the duty limit and motion time is unaffected',()=>{
  const base=playbackRun(30,{}),limited=playbackRun(30,{dutyLimit:.8})
  assert(30/spacing(base.starts)>.95)
  const duty=30/spacing(limited.starts)
  assert(duty<=.8+.02,'duty '+duty)
  assert(duty>=.55)
  assert(limited.stats.duty.held>0)
  assert.equal(limited.stats.profile.dutyLimit,.8)
  // The clip clock is on the host clock: the same row is reached at the same time.
  const lastBase=base.rows.at(-1),lastLimited=limited.rows.at(-1)
  assert(Math.abs(lastBase-lastLimited)<=6,lastBase+' '+lastLimited)
  assert(limited.starts.length<base.starts.length)
  const cheap=playbackRun(4,{dutyLimit:.8}),free=playbackRun(4,{})
  assert.deepEqual(cheap.starts,free.starts)
  assert.throws(()=>playbackRun(4,{dutyLimit:2}),RangeError)
})

test('generated pages carry the limit only when asked, and bad flags are rejected',async t=>{
  const {buildTimed,turnFor}=await import('./timed-readout.mjs')
  const {execFileSync}=await import('node:child_process')
  const plain=buildTimed(),limited=buildTimed('--duty-limit=0.8')
  t.after(()=>{plain.dispose();limited.dispose()})
  assert(!plain.ink.includes('dutyLimit:'))
  assert(limited.ink.includes('hz:44,dutyLimit:0.8'))
  assert(limited.bytes<=131072)
  const run=await limited.open()
  assert.equal(run.app.loop.stats().profile.dutyLimit,.8)
  run.app.onUnload()
  const fail=(...args)=>assert.throws(()=>execFileSync(process.execPath,['tools/misa-360.mjs',...args],
    {stdio:'pipe',cwd:new URL('../',import.meta.url)}))
  fail('--eye-v3',join(tmpdir(),'never-created-f'),'zh','timed','--duty-limit=0.1')
  fail('--eye-v3',join(tmpdir(),'never-created-g'),'zh','timed','--duty-limit=2')
  fail('--eye-v3',join(tmpdir(),'never-created-h'),'zh','stock','--duty-limit=0.8')
  fail(join(tmpdir(),'never-created-i'),'zh','stock','--duty-limit=0.8')
})
