// Exercise the exported player and genuine R2 + stock kernels. The clock and
// upload receiver are controlled, neither of them determines the expected pose.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createEyePlayback} from 'aiui-mono3d/misa-eye-v3/playback'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,transferStage,view} from './raster-transfer-fixtures.mjs'

test('Eye fallback keeps the course clock, unrounded yaw and exact pixels across a paused cut, hide and stale wake',()=>{
  const host=new Clock(),stage=transferStage(),ref=eyeKernel('misa-eye-v3'),frames=[]
  ref.init()
  const yaw=0.31415927,turn=24*Math.PI/180,zoom=0.95
  const eye=createEyePlayback(stage,eyeKernel('r2'),{host,yaw,turn,zoom,
    onSubmit:f=>frames.push([f.clip.id,f.row,f.yaw,f.elapsedMs])})
  const check=(ms,angle)=>{
    const id=ms<127?6:2
    const row=Math.floor((ms-(id===6?0:127))*60/1000)
    const [actual,r,a,t]=frames.at(-1)
    assert.deepEqual([actual,r,t,eye.elapsedMs],[id,row,ms,ms])
    assert(Math.abs(a-angle)<1e-12)
    ref.render(id*150+row,Math.cos(angle),Math.sin(angle),1,0,zoom,480,352)
    assert(view(stage.pixels).equals(color(ref)),'full composite '+ms)
    assert.equal(frames.length,stage.traffic.flushes)
    assert.equal(eye.stats().errors,0)
  }
  try{
    eye.play([{id:6,durationMs:127},{id:2,durationMs:321}])
    check(0,yaw)
    host.advance(104)
    const stale=host.timer.fn
    eye.setPaused(true)
    check(104,yaw+turn*0.104)
    const precise=-0.003139
    eye.setView({yaw:precise},{defer:true})
    check(104,precise)
    eye.hide()
    eye.hide()
    const frozen=frames.length
    host.advance(5317)
    stale()
    stale()
    assert.equal(frames.length,frozen)
    assert(!host.raf&&!host.timer)
    stage.pixels.fill(0)
    eye.show()
    eye.show()
    assert.equal(eye.stats().state,'paused')
    assert.equal(frames.length,frozen+1)
    check(104,precise)
    assert(!host.raf&&!host.timer)
    eye.setPaused(false)
    const first=host.timer
    stale()
    assert.equal(host.timer,first)
    host.advance(5352)
    eye.setPaused(true)
    check(139,precise+turn*0.035)
    eye.setPaused(false)
    const last=host.timer.fn,n=frames.length
    eye.dispose()
    last()
    stale()
    assert.equal(frames.length,n)
    assert(!host.raf&&!host.timer)
  }finally{eye.dispose()}
})
