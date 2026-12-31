// Does a 3DoF head turn re-rasterize? Measure with the real Wasm character and
// a still pose, in the real Stage scheduler. Content never changes, so any
// redraw is caused by the camera mode alone. v0.21 redrew a head view every
// tick; an opted-in onDemand head page holds the frame while neither the
// matrix nor a layer changed. onDemand:false keeps the v0.21 behaviour.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {buildAssets} from './assets.mjs'
import {packMotions,digest} from './character.mjs'
import {characterTag} from '../lib/character.js'
import {createStage} from '../lib/stage.js'

const {meta,files}=gymAssets()
const jog=meta.tracks.find(t=>t.id==='jog')
const memory=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory
const row=Buffer.from(memory.buffer,jog.offset,1344)
const hold=Buffer.concat(Array(4).fill(row))
const motion=packMotions([{id:'hold',bytes:hold,fps:40}])
files.motion=motion.bytes
meta.files.motion={tag:characterTag(motion.bytes),bytes:motion.bytes.length,sha256:digest(motion.bytes)}
meta.tracks=[meta.tracks[0],...motion.records]
meta.manifest=buildAssets({version:meta.version,assets:{hold}}).manifest
const layer={asset:'original',clip:'hold',transform:{x:125}}

async function window(t,mode,turn,onDemand=true){
  let emit
  const sensor=()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})
  const host=new Clock(),ctx=plane(),errors=[]
  const p=createStage(ctx,{meta,host,read:id=>files[id],sensor,
    playback:{hz:40,onDemand,holdStill:true},scene:{layers:[layer],camera:{mode}},onError:e=>errors.push(e.message)})
  t.after(async()=>{await p.dispose();assert.deepEqual(errors,[])})
  assert(await p.show())
  let readings=0
  // 20 Hz sensor, 3 s: calibrate (first ~0.3 s still), then hold or turn.
  for(let ms=50;ms<=3000;ms+=50){
    host.advance(ms)
    host.nowMs=ms
    if(mode==='head'){
      const a=turn&&ms>400?(ms-400)*2e-5:0
      emit({timestamp:ms,quaternion:[0,Math.sin(a),0,Math.cos(a)]})
      readings++
    }
    if(host.raf)host.pulse(ms)
  }
  const {renderCalls,submissions}=p.stats()
  return {mode,turn,onDemand,renderCalls,submissions,view:p.stats().view,readings,held:p.stats().heldFrames??0,stage:p,host}
}

test('still content, onDemand + holdStill: fixed sleeps, a still head holds the frame, a turning head redraws on new readings',async t=>{
  const fixed=await window(t,'fixed',false)
  const still=await window(t,'head',false)
  const turning=await window(t,'head',true)
  const {stage:_a,host:_d,...f}=fixed,{stage:_b,host:_e,...h}=still,{stage:_c,host:_f,...r}=turning
  t.diagnostic(JSON.stringify({fixed:f,headStill:h,headTurning:r}))
  assert.equal(fixed.renderCalls,1)
  assert.equal(fixed.submissions,1)
  assert.equal(still.view,'tracking')
  assert.equal(turning.view,'tracking')
  // holdStill: nothing changed, so the held frame is not rasterized or submitted again.
  assert(still.renderCalls<=3,'still head renderCalls '+still.renderCalls)
  assert(still.submissions<=3,'still head submissions '+still.submissions)
  assert(still.held>=100,'held '+still.held)
  // The 20 Hz sensor moves the matrix once per reading (about 53 in 3 s); the 40 Hz ticks in between hold.
  assert(turning.renderCalls>=45&&turning.renderCalls<=turning.readings,'turning head renderCalls '+turning.renderCalls)
  assert(turning.held>0)
})

test('still content, onDemand:false keeps the v0.21 behaviour: a head view redraws every tick whether or not it moves',async t=>{
  const still=await window(t,'head',false,false)
  const turning=await window(t,'head',true,false)
  assert.equal(still.view,'tracking')
  assert(still.renderCalls>=100,'still head renderCalls '+still.renderCalls)
  assert.equal(still.held,0)
  assert(Math.abs(still.renderCalls-turning.renderCalls)<=3)
})

test('a recenter on a held head view draws the next frame again',async t=>{
  const w=await window(t,'head',false)
  const before=w.stage.stats().renderCalls
  assert(before<=3)
  w.stage.recenter()
  for(let ms=3050;ms<=3300;ms+=50){w.host.advance(ms);w.host.nowMs=ms;if(w.host.raf)w.host.pulse(ms)}
  assert(w.stage.stats().renderCalls>before,'recenter must be followed by a redraw')
})

test('spaceCamera fixed/restore never yields two consecutive views the Stage hold would treat as equal',async()=>{
  const {SceneCamera}=await import('../lib/camera.js')
  const {spaceCamera}=await import('../lib/xr-space.js')
  let emit,now=0
  const c=new SceneCamera({clock:()=>now,sensor:()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})})
  c.setMode('head');c.show()
  const read=ms=>{now=ms;emit({timestamp:ms,quaternion:[0,0,0,1]})}
  for(let ms=10;ms<=400;ms+=10)read(ms)
  const same=(a,b)=>a.matrix===b.matrix&&a.yaw===b.yaw&&a.state===b.state
  const seen=[c.view()]
  assert.equal(seen[0].state,'tracking')
  const space=spaceCamera(c)
  assert(space.enter())
  seen.push(c.view())
  assert.equal(seen[1].state,'fixed')
  assert(space.leave())
  assert.equal(c.mode,'head')
  seen.push(c.view())
  for(let ms=410;ms<=800;ms+=10){read(ms);if(c.view().state!==seen.at(-1).state)seen.push(c.view())}
  assert.equal(seen.at(-1).state,'tracking')
  // Every transition (tracking, fixed, calibrating, tracking) differs in state, so the hold cannot match.
  for(let i=1;i<seen.length;i++)assert(!same(seen[i-1],seen[i]),'views '+(i-1)+' and '+i+' compare equal')
  assert(seen.map(v=>v.state).join()==='tracking,fixed,calibrating,tracking')
  c.dispose()
})
