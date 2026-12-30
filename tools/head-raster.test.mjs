// Does a 3DoF head turn re-rasterize today? Measure with the real Wasm
// character and a still pose, in the real Stage scheduler (v0.21 code).
// Content never changes, so any redraw is caused by the camera mode alone.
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

async function window(t,mode,turn){
  let emit
  const sensor=()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})
  const host=new Clock(),ctx=plane(),errors=[]
  const p=createStage(ctx,{meta,host,read:id=>files[id],sensor,
    playback:{hz:40,onDemand:true},scene:{layers:[layer],camera:{mode}},onError:e=>errors.push(e.message)})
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
  return {mode,turn,renderCalls,submissions,view:p.stats().view,readings}
}

test('still content: fixed view sleeps, a live head view redraws every tick whether or not it moves',async t=>{
  const fixed=await window(t,'fixed',false)
  const still=await window(t,'head',false)
  const turning=await window(t,'head',true)
  t.diagnostic(JSON.stringify({fixed,headStill:still,headTurning:turning}))
  assert.equal(fixed.renderCalls,1)
  assert.equal(fixed.submissions,1)
  // A still head redraws as often as a turning head: the cause is the camera
  // mode (the scheduler cannot sleep while tracking), not the head motion.
  assert.equal(still.view,'tracking')
  assert.equal(turning.view,'tracking')
  assert(still.renderCalls>=100,'still head renderCalls '+still.renderCalls)
  assert(Math.abs(still.renderCalls-turning.renderCalls)<=3)
})
