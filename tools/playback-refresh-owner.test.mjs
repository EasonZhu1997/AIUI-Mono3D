// A running schedule may own the current callback instead of a timer.
// Deferred input must never nest a draw or revive a retired owner.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {createDirectSchedule} from '../lib/direct-schedule.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {transferStage} from './raster-transfer-fixtures.mjs'

test('defer in onSubmit coalesces without nesting, including on a held last row',()=>{
  for(const start of [100,2500]){
    const host=new Clock(),frames=[]
    let depth=0,max=0,bursts=0
    const p=createEyePlayback(transferStage(false),eyeKernel(),{host,hz:40,onSubmit:f=>{
      max=Math.max(max,++depth)
      frames.push([host.nowMs,f.yaw])
      if(host.nowMs>=start&&bursts<3){
        const yaw=++bursts
        for(let i=4;i>=0;i--)p.setView({yaw:yaw-i/10},{defer:true})
      }
      depth--
    }})
    p.play({id:6,loop:false,durationMs:8000})
    host.advance(start+90)
    assert.equal(max,1)
    assert.deepEqual(frames.filter(([at])=>at>=start),[0,1,2,3].map(i=>[start+25*i,i]))
    assert.equal(p.stats().deferredViews,15)
    assert.equal(p.stats().errors,0)
    p.dispose()
  }
})

test('an invalidation during draw survives commit, even when the pose can sleep',()=>{
  const host=new Clock(),draws=[]
  const p=createPlayback({host,hz:40,onDemand:true,draw(){
    draws.push(host.nowMs)
    if(draws.length===1)assert.equal(p.refresh(),true)
  }})
  p.play({count:1,fps:1,poseKey:()=>1})
  host.advance(100)
  assert.deepEqual(draws,[0,25])
  assert.equal(p.stats().errors,0)
  assert.equal(p.stats().state,'idle')
  assert.equal(p.refresh(),false)
  p.dispose()
})

test('direct player without refresh keeps its own cadence across 120 Hz readings',()=>{
  const host=new Clock(),frames=[]
  const p=createEyePlayback(transferStage(false),eyeKernel(),{host,hz:48,schedule:createDirectSchedule,
    onSubmit:f=>frames.push(f.yaw)})
  p.play(6)
  for(let i=0;i<120;i++){
    const ms=1000*i/120
    host.advance(ms)
    if(!(i%2))host.pulse(ms)
    const count=frames.length
    p.setView({yaw:i/100},{defer:true})
    assert.equal(frames.length,count)
  }
  host.advance(1000);host.pulse(1000);host.advance(1010)
  assert.equal(frames.at(-1),1.19)
  assert.equal(p.stats().deferredViews,120)
  assert.equal(p.stats().errors,0)
  p.dispose()
})

for(const hook of ['clearTimeout','cancelAnimationFrame','now'])for(const action of ['hide','dispose','pause','play']){
  test('refresh yields to '+action+' inside '+hook,()=>{
    const host=new Clock(),draws=[]
    const p=createPlayback({host,hz:40,draw:f=>draws.push([host.nowMs,f.clip.id])})
    const slow={id:2,count:50,fps:10,poseKey:r=>r}
    p.play(slow)
    host.advance(1010)
    const original=host[hook].bind(host)
    host[hook]=(...args)=>{
      host[hook]=original
      const ret=original(...args)
      if(action==='play')p.play({...slow,id:3})
      else if(action==='pause')p.setPaused(true)
      else p[action]()
      return ret
    }
    p.refresh()
    const count=draws.length
    if(action==='play'){
      assert.equal(host.timer.at,1110)
      assert.equal(draws.at(-1)[1],3)
    }else{
      assert.equal(host.timer,null)
      assert.equal(host.raf,null)
    }
    host.advance(1100)
    assert.equal(draws.length,count)
    assert.equal(p.stats().errors,0)
    p.dispose()
  })
}
