// Sensor-driven setView({yaw}) on the eye player. Default: each call repaints
// immediately, so draws = ticks + readings. {defer:true}: the scheduled tick
// paints the latest view. Both canvases equal the stock render of row and yaw.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {transferStage,view,color} from './raster-transfer-fixtures.mjs'

function run({sensorHz,defer,seconds=4,hz=44,opts={}}){
  const host=new Clock(),ctx=transferStage(false),frames=[]
  const p=createEyePlayback(ctx,eyeKernel('r2'),{host,hz,zoom:1.025,...opts,
    onSubmit:f=>frames.push({row:f.row,yaw:f.yaw,pixels:Buffer.from(view(ctx.pixels))})})
  p.play(6)
  let next=0,yaw=0
  for(let ms=0;ms<seconds*1000;ms++){
    if(host.timer&&host.timer.at<=ms)host.wake(host.timer.at)
    host.nowMs=ms
    if(sensorHz&&ms>=next){next+=1000/sensorHz;yaw+=24*Math.PI/180/sensorHz;p.setView({yaw},{defer})}
  }
  const s=p.stats()
  p.dispose()
  return {draws:s.draws,submissions:s.submissions,deferred:s.deferredViews??0,frames}
}

test('per-reading setView repaints on every call by default; defer keeps the cadence',t=>{
  const rows={}
  for(const sensorHz of [0,20,60,120]){
    const now=run({sensorHz,defer:false}),later=run({sensorHz,defer:true})
    rows[sensorHz]={defaultDraws:now.draws,deferDraws:later.draws,deferred:later.deferred}
    if(!sensorHz)assert.equal(later.draws,now.draws)
    else{
      assert(now.draws>=4*44+sensorHz*4*.6,JSON.stringify(rows))
      assert(Math.abs(later.draws-4*44)<=3,JSON.stringify(rows))
    }
  }
  t.diagnostic(JSON.stringify(rows))
})

test('a deferred view is painted with the exact pose and yaw',()=>{
  const ref=eyeKernel('misa-eye-v3')
  ref.init()
  const {frames}=run({sensorHz:60,defer:true,seconds:2})
  assert(frames.length>80)
  for(const f of frames){
    ref.render(900+f.row,Math.cos(f.yaw),Math.sin(f.yaw),1,0,1.025,480,352)
    assert(f.pixels.equals(color(ref)),'row '+f.row)
  }
})

test('defer still repaints at once when playback is paused',()=>{
  const host=new Clock(),ctx=transferStage(false)
  const p=createEyePlayback(ctx,eyeKernel('r2'),{host,zoom:1.025})
  p.play(6)
  host.wake()
  p.setPaused(true)
  const before=p.stats().draws
  p.setView({yaw:1},{defer:true})
  assert.equal(p.stats().draws,before+1)
  p.dispose()
})
