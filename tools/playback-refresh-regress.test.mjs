// Regression from the aa74460 pre-push review: setView({...},{defer:true})
// on a held end row waited for the next source deadline (5400 ms late at
// 2600 ms) instead of the next cadence step. createPlayback gains refresh().
import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const clip={id:1,count:900,fps:60,poseKey:r=>r}

function heldEnd(inputAt,defer){
  const host=new Clock(),ctx=transferStage(false),frames=[]
  const p=createEyePlayback(ctx,eyeKernel('r2'),{host,hz:44,zoom:1.025,onSubmit:f=>frames.push({ms:host.nowMs,yaw:f.yaw})})
  p.play({id:6,durationMs:8000,loop:false})
  host.advance(inputAt)
  p.setView({yaw:.9},{defer})
  host.advance(inputAt+150)
  const at=frames.find(f=>f.yaw===.9)?.ms
  const pixels=Buffer.from(view(ctx.pixels))
  const draws=p.stats().draws
  host.advance(8010)
  p.dispose()
  return {at,pixels,draws}
}

test('a deferred view on a held end row is drawn within one cadence step, with the same pixels',()=>{
  for(const inputAt of [2490,2600,5000]){
    const now=heldEnd(inputAt,false),later=heldEnd(inputAt,true)
    assert.equal(now.at,inputAt)
    // aa74460: 2600 -> 8000 ms (5400 ms late); 5000 -> 8000 ms.
    assert(later.at!=null&&later.at-inputAt<=1000/44+1,inputAt+': drawn at '+later.at)
    assert(later.pixels.equals(now.pixels),'pixels at '+inputAt)
  }
})

test('many deferred views in one step are drawn once, and the cadence is not raised',()=>{
  const host=new Clock(),frames=[]
  const p=createEyePlayback(transferStage(false),eyeKernel('r2'),{host,hz:44,zoom:1.025,onSubmit:f=>frames.push([host.nowMs,f.yaw])})
  p.play({id:6,durationMs:8000,loop:false})
  host.advance(3000)
  const before=p.stats().draws
  for(let i=1;i<=20;i++){host.nowMs=3000+i*.5;p.setView({yaw:i/20},{defer:true})}
  host.advance(3100)
  assert.equal(p.stats().draws-before,1)
  assert.equal(frames.at(-1)[1],1)
  assert.equal(p.stats().deferredViews,20)
  p.dispose()
})

test('refresh on a repeated pose draws at the next step; it honours low power and the turn cap',()=>{
  // A 10 fps source at 40 Hz: the next sample is 100 ms away, the next step 25 ms.
  const slow={id:2,count:50,fps:10,poseKey:r=>r}
  function run(setup){
    const host=new Clock(),starts=[]
    let moving=false
    const p=createPlayback({host,hz:40,turnHz:20,lowPowerHz:10,continuous:()=>moving,draw:()=>{starts.push(host.nowMs)}})
    p.play(slow)
    host.advance(1000)
    setup?.(p,v=>{moving=v},host)
    host.advance(1210)
    const last=starts.at(-1)
    assert.equal(p.refresh(),true)
    host.advance(1600)
    const r={first:starts.find(t=>t>1210),last}
    p.dispose()
    return r
  }
  const plain=run()
  assert(plain.first-plain.last<=26,JSON.stringify(plain))
  const power=run(p=>p.setLowPower(true))
  assert(power.first-power.last>=99,'low power '+JSON.stringify(power))
  const turning=run((p,set)=>set(true))
  assert(turning.first-turning.last>=49,'turn cap '+JSON.stringify(turning))
})

test('refresh reports false when nothing is pending, so callers keep the immediate path',()=>{
  const host=new Clock()
  const p=createPlayback({host,hz:40,draw(){}})
  assert.equal(p.refresh(),false)
  p.play(clip)
  host.advance(100)
  p.setPaused(true)
  assert.equal(p.refresh(),false)
  p.setPaused(false)
  assert.equal(p.refresh(),true)
  p.hide()
  assert.equal(p.refresh(),false)
  p.dispose()
  assert.equal(p.refresh(),false)
  // The eye player falls back to an immediate repaint while paused.
  const h=new Clock(),e=createEyePlayback(transferStage(false),eyeKernel('r2'),{host:h,zoom:1.025})
  e.play(6);h.wake();e.setPaused(true)
  const d=e.stats().draws
  e.setView({yaw:1},{defer:true})
  assert.equal(e.stats().draws,d+1)
  e.dispose()
})
