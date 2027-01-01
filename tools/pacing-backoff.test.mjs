// Test recovery and the rate-change limit. The engine has no backoff.
import assert from 'node:assert/strict'
import test from 'node:test'
import {createPlayback} from '../lib/playback.js'
import {Clock} from './playback-fixtures.mjs'

// The synchronous draw is cheap. A separate host operation prevents delivery
// of the next timer until it finishes. Keep both on the same virtual clock.
function run(hz,busy,releaseAt,hide=false){
  const host=new Clock(),frames=[]
  host.requestAnimationFrame=null
  let free=0,resumed,seed=9
  const random=()=>(seed=(seed*1103515245+12345)&0x7fffffff)/0x7fffffff
  const p=createPlayback({host,hz,adaptive:true,draw(frame){
    host.nowMs+=5*(.95+.1*random())
    free=host.nowMs+(host.nowMs>releaseAt?0:busy)
    frames.push({at:host.nowMs,hz:frame.hz,elapsed:frame.elapsedMs,row:frame.row})
    return {hit:false}
  }})
  try{
    p.play({fps:30,count:300,poseKey:i=>i,loop:true})
    while(host.nowMs<60000){
      const at=Math.max(host.nowMs,host.timer.at,free)+random()*.5
      host.wake(at)
      if(hide&&!resumed&&host.nowMs>releaseAt){
        host.nowMs=free
        p.setPaused(true)
        p.hide()
        assert.equal(host.timer,null)
        const elapsed=p.elapsedMs
        host.nowMs+=10000
        assert.equal(p.elapsedMs,elapsed)
        resumed={at:host.nowMs,index:frames.length}
        p.show()
        p.setPaused(false)
        assert(host.timer)
      }
    }
    assert.equal(p.stats().errors,0)
  }finally{p.dispose()}
  assert.equal(host.timer,null)
  for(const f of frames)assert.equal(f.row,Math.floor(f.elapsed*30/1000+1e-6)%300)
  return {frames,resumed}
}

for(const hz of [30,40]){
  test('timer pacing changes rate at most 32 times per blocked minute at '+hz+' Hz',()=>{
    const {frames}=run(hz,45,Infinity)
    let changes=0
    for(let i=1;i<frames.length&&frames[i].at<60000;i++){
      if(frames[i].hz!==frames[i-1].hz)changes++
    }
    assert(changes<=32,changes+' rate changes in one minute')
  })

  test('timer pacing recovers after blocked callbacks at '+hz+' Hz',()=>{
    const releaseAt=30000
    const {frames:control}=run(hz,0,releaseAt)
    assert(control.every(f=>f.hz===hz))
    const {frames}=run(hz,45,releaseAt)
    assert.equal(frames[0].at,control[0].at)
    assert(frames.some(f=>f.at<releaseAt&&f.hz===15))
    const recovered=frames.find(f=>f.at>=releaseAt&&f.hz===hz)
    assert(recovered&&recovered.at-releaseAt<8000)
    const tail=frames.filter(f=>f.at>=50000&&f.at<60000)
    assert(tail.every(f=>f.hz===hz))
    assert(tail.length>=290)
  })
}

test('timer pacing preserves the held pose and resumes after a blocked host and a hidden interval',()=>{
  const {frames,resumed}=run(40,45,24000,true)
  const {at,index}=resumed
  assert(frames[index].at>=at&&frames[index].at-at<50)
  // show() and unpausing may both repaint the held pose synchronously.
  // Check the first two new source rows driven by the timer.
  const held=frames[index-1]
  assert.equal(frames[index].elapsed,held.elapsed)
  const next=frames.findIndex((f,i)=>i>=index&&f.elapsed>held.elapsed)
  assert(next>index)
  assert.equal(frames[next].row,(held.row+1)%300)
  assert.equal(frames[next+1].row,(held.row+2)%300)
  assert(frames[next+1].at-frames[next].at>=20)
  assert.equal(frames.at(-1).hz,40)
  assert(frames.filter(f=>f.at>=50000&&f.at<60000).length>=290)
})
