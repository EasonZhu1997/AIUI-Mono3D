// Regression from the aa74460 pre-push review: with adaptive pacing and a
// turn cap, the end of a capped turn was read as a 600+ ms stall and the
// cadence dropped to 15 Hz for seconds (3070-9095 ms in the review script).
import test from 'node:test'
import assert from 'node:assert/strict'
import {createPlayback} from '../lib/playback.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {transferStage} from './raster-transfer-fixtures.mjs'

const clip={id:1,count:900,fps:60,poseKey:r=>r}
const perSecond=(frames,n)=>Array.from({length:n},(_,i)=>frames.filter(([ms])=>ms>=i*1000&&ms<(i+1)*1000).length)

function turnRun({adaptive,cap,cost=2,from=1000,to=3000,until=11000}){
  const host=new Clock(),frames=[]
  let turning=false
  const p=createPlayback({host,hz:40,adaptive,turnHz:cap,continuous:()=>turning,
    draw:f=>{frames.push([host.nowMs,f.hz]);host.nowMs+=cost}})
  p.play(clip)
  host.advance(from);turning=true
  host.advance(to);turning=false
  host.advance(until)
  const rates=frames.map(f=>f[1])
  const stats=p.stats()
  p.dispose()
  return {frames,rates,stats}
}

test('adaptive cadence keeps its level across a capped turn instead of reading the turn as a stall',()=>{
  const plain=turnRun({adaptive:false,cap:30}),both=turnRun({adaptive:true,cap:30})
  assert.deepEqual(perSecond(plain.frames,11),[40,30,30,40,40,40,40,40,40,40,40])
  // aa74460: [40,30,30,15,15,15,29,30,30,40,40] with drops at 3070 and 6104 ms.
  assert.deepEqual(perSecond(both.frames,11),[40,30,30,40,40,40,40,40,40,40,40])
  assert(!both.rates.includes(15),'dropped to 15 Hz')
  assert.equal(both.stats.hz,40)
  // A longer turn, two in a row, and a short one.
  for(const [from,to] of [[1000,5000],[500,600],[2000,2100]]){
    const r=turnRun({adaptive:true,cap:30,from,to})
    assert(!r.rates.includes(15),from+'-'+to)
    assert.equal(r.stats.hz,40)
  }
})

test('a level the load earned before the turn is kept after it, not reset to the target',()=>{
  // 22 ms frames: 40 Hz is too much (88%), 30 Hz is sustainable (66%).
  const r=turnRun({adaptive:true,cap:20,cost:22,from:4000,to:6000,until:9000})
  const at=ms=>r.frames.findLast(([t])=>t<ms)?.[1]
  assert.equal(at(3900),30,'settled before the turn')
  assert.equal(at(5000),20,'capped turn')
  for(const ms of [6300,7000,8000,8900])assert.equal(at(ms),30,'after the turn at '+ms)
})

function eyeTurn(defer){
  const host=new Clock(),frames=[]
  const p=createEyePlayback(transferStage(false),eyeKernel('r2'),{host,hz:40,adaptive:true,turnHz:24,zoom:1.025,
    onSubmit:f=>frames.push([host.nowMs,f.hz,f.yaw])})
  p.play(6);host.advance(470)
  p.setView({turn:.4},{defer})
  host.advance(1490)
  p.setView({turn:0,yaw:1.25},{defer})
  host.advance(3200)
  const s=p.stats()
  p.dispose()
  return {frames,errors:s.errors}
}

test('the real eye player: a 24 Hz deferred turn returns to 40 Hz and stays there',()=>{
  for(const defer of [true,false]){
    const {frames,errors}=eyeTurn(defer)
    assert.equal(errors,0)
    // aa74460 with defer: 40 -> 24 -> 40 -> 15 at 1584 ms.
    assert(!frames.some(f=>f[1]===15),'defer '+defer)
    assert.equal(frames.at(-1)[1],40)
    assert(frames.some(f=>f[1]===24))
  }
})
