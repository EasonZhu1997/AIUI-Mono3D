// Head view on still content: with onDemand + holdStill the Stage keeps the last frame
// while neither the head matrix nor any layer changes. Same sensor stream,
// same clock: the canvas must match the redraw-every-tick reference.
// Adapted from the spatial branch's tools/head-raster.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {buildAssets} from './assets.mjs'
import {packMotions,digest} from './character.mjs'
import {characterTag} from '../lib/character.js'
import {createStage} from '../lib/stage.js'
import {SceneCamera} from '../lib/camera.js'

const {meta,files}=gymAssets()
const jog=meta.tracks.find(t=>t.id==='jog')
const memory=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory
const row=Buffer.from(memory.buffer,jog.offset,1344)
const hold=Buffer.concat(Array(4).fill(row))
const motion=packMotions([{id:'hold',bytes:hold,fps:40}])
const still={...meta,tracks:[meta.tracks[0],...motion.records],
  files:{...meta.files,motion:{tag:characterTag(motion.bytes),bytes:motion.bytes.length,sha256:digest(motion.bytes)}},
  manifest:buildAssets({version:meta.version,assets:{hold}}).manifest}
const stillFiles={...files,motion:motion.bytes}
const sha=b=>createHash('sha1').update(b).digest('hex')

// degPerSec: head yaw rate after 0.4 s; sensorHz: reading rate.
async function run(t,{onDemand,degPerSec,sensorHz=60,seconds=3,clip='hold',source='still',hotspots,noiseDeg=0}){
  let seed=12345
  const noise=()=>noiseDeg*Math.PI/180*(((seed=Math.imul(seed,1103515245)+12345>>>0)/4294967296)-.5)
  let emit
  const sensor=()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})
  const host=new Clock(),ctx=plane(),errors=[],frames=[]
  const layer={asset:'original',clip,transform:{x:125}}
  const p=createStage(ctx,{meta:source==='still'?still:meta,host,read:id=>(source==='still'?stillFiles:files)[id],sensor,
    playback:{hz:40,onDemand,holdStill:true},scene:{layers:[layer],camera:{mode:'head'},...hotspots&&{hotspots}},onError:e=>errors.push(e.message)})
  t.after(async()=>{await p.dispose();assert.deepEqual(errors,[])})
  assert(await p.show())
  const step=1000/sensorHz
  let next=step
  for(let ms=5;ms<=seconds*1000;ms+=5){
    host.advance(ms)
    host.nowMs=ms
    if(ms>=next){
      next+=step
      const a=(ms>400?(ms-400)*degPerSec*Math.PI/180/1000/2:0)+noise()/2
      emit({timestamp:ms,quaternion:[0,Math.sin(a),0,Math.cos(a)]})
    }
    if(host.raf)host.pulse(ms)
    if(ms%25===0)frames.push(sha(ctx.bytes))
  }
  const s=p.stats()
  return {renderCalls:s.renderCalls,submissions:s.submissions,held:s.heldFrames??0,view:s.view,frames,flushes:ctx.flushes}
}

for(const [name,degPerSec] of [['still',0],['slow 0.5 deg/s',.5],['fast 60 deg/s',60]])
test('head view, '+name+': same canvas as redrawing every tick, fewer rasters when nothing moved',async t=>{
  const ref=await run(t,{onDemand:false,degPerSec}),held=await run(t,{onDemand:true,degPerSec})
  assert.equal(ref.view,'tracking')
  assert.equal(held.view,'tracking')
  assert.equal(held.frames.length,ref.frames.length)
  for(let i=0;i<ref.frames.length;i++)assert.equal(held.frames[i],ref.frames[i],'canvas differs at '+i*25+' ms')
  t.diagnostic(JSON.stringify({case:name,reference:{renderCalls:ref.renderCalls,submissions:ref.submissions},
    onDemand:{renderCalls:held.renderCalls,submissions:held.submissions,heldFrames:held.held}}))
  assert(ref.renderCalls>=110)
  if(degPerSec===0)assert(held.renderCalls<=3,'still head rasters '+held.renderCalls)
  else assert(held.renderCalls<=ref.renderCalls)
  assert.equal(held.renderCalls+held.held,ref.renderCalls)
})

test('a 20 Hz sensor during a fast turn rasters at most once per reading',async t=>{
  const ref=await run(t,{onDemand:false,degPerSec:60,sensorHz:20}),held=await run(t,{onDemand:true,degPerSec:60,sensorHz:20})
  assert.deepEqual(held.frames,ref.frames)
  t.diagnostic(JSON.stringify({reference:ref.renderCalls,onDemand:held.renderCalls}))
  assert(held.renderCalls<=62,String(held.renderCalls))
  assert(ref.renderCalls>=110)
})

test('a still head with sensor noise changes the matrix on every reading, so nothing is held',async t=>{
  const ref=await run(t,{onDemand:false,degPerSec:0,noiseDeg:.02}),held=await run(t,{onDemand:true,degPerSec:0,noiseDeg:.02})
  assert.deepEqual(held.frames,ref.frames)
  t.diagnostic(JSON.stringify({reference:ref.renderCalls,onDemand:held.renderCalls,held:held.held}))
})

test('moving content keeps redrawing every tick even with a still head',async t=>{
  const ref=await run(t,{onDemand:false,degPerSec:0,clip:'jog',source:'gym'}),held=await run(t,{onDemand:true,degPerSec:0,clip:'jog',source:'gym'})
  assert.deepEqual(held.frames,ref.frames)
  assert.equal(held.renderCalls,ref.renderCalls)
  assert.equal(held.held,0)
})

test('the camera returns the same matrix array while the orientation is unchanged',()=>{
  let emit,now=0
  const c=new SceneCamera({clock:()=>now,sensor:()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})})
  c.setMode('head');c.show()
  const read=(ms,a)=>{now=ms;emit({timestamp:ms,quaternion:[0,Math.sin(a),0,Math.cos(a)]})}
  for(let ms=10;ms<=400;ms+=10)read(ms,0)
  const v1=c.view()
  assert.equal(v1.state,'tracking')
  read(410,0)
  assert.equal(c.view().matrix,v1.matrix)
  read(420,.2)
  const v3=c.view()
  assert.notEqual(v3.matrix,v1.matrix)
  assert.notDeepEqual([...v3.matrix],[...v1.matrix])
  // No new reading: same array. A smoothed tracker can still move by an ulp
  // on each identical reading, which counts as a change (no dead band).
  now=425
  assert.equal(c.view().matrix,v3.matrix)
  let moved=0
  for(let ms=430;ms<=600;ms+=10){const before=c.view().matrix;read(ms,.2);if(c.view().matrix!==before)moved++}
  assert(moved>0)
  c.dispose()
})
