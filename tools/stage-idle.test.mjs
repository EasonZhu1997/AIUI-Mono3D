import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,plane} from './playback-fixtures.mjs'
import {gymAssets} from '../examples/characters/misa-gym/source.mjs'
import {buildAssets} from './assets.mjs'
import {packMotions,digest} from './character.mjs'
import {characterTag} from '../lib/character.js'
import {createStage} from '../lib/stage.js'
import {markClip,eventsBetween} from './authoring/markers.js'

// The Gym format requires at least two rows. Use a real packaged jog pose
// repeated byte for byte, and a second clip that moves only on the last row.
const {meta,files}=gymAssets()
const jog=meta.tracks.find(t=>t.id==='jog')
const memory=new WebAssembly.Instance(new WebAssembly.Module(files.motion)).exports.memory
const row=n=>Buffer.from(memory.buffer,jog.offset+n*1344,1344)
const hold=Buffer.concat(Array(4).fill(row(0)))
const assets={hold,move:Buffer.concat([hold.subarray(0,3*1344),row(18)]),rope:hold}
const motion=packMotions(Object.entries(assets).map(([id,bytes])=>({id,bytes,fps:40})))
files.motion=motion.bytes
meta.files.motion={tag:characterTag(motion.bytes),bytes:motion.bytes.length,sha256:digest(motion.bytes)}
meta.tracks=[meta.tracks[0],...motion.records]
meta.manifest=buildAssets({version:meta.version,assets}).manifest

const first={asset:'original',clip:'hold',transform:{x:125}}
const other={asset:'boxing',clip:'hold',transform:{x:355}}
const hotspots=[{id:'go',x:210,y:145,width:60,height:60,dwellMs:50}]
const triggers=[{hotspot:'go',layer:'0',clip:'move'}]
function run(t,scene={},options={}){
  const host=new Clock(),ctx=plane(),errors=[]
  let timers=0,pulses=0
  host.setTimeout=(...args)=>{timers++;return Clock.prototype.setTimeout.apply(host,args)}
  host.requestAnimationFrame=f=>{pulses++;return Clock.prototype.requestAnimationFrame.call(host,f)}
  const p=createStage(ctx,{meta,host,read:id=>files[id],playback:{hz:40,onDemand:true},
    scene:{layers:[first],...scene},onError:e=>errors.push(e.message),...options})
  t.after(async()=>{await p.dispose();assert(!host.timer&&!host.raf);assert.deepEqual(errors,[])})
  function counts(){
    const {renderCalls,submissions}=p.stats()
    return {renderCalls,submissions,timers,pulses}
  }
  return {p,ctx,host,counts,errors}
}

for(const layers of [[first],[first,other]])test('opt-in idle for '+layers.length+' still layer(s) only',async t=>{
  const runOnce=async playback=>{
    const {p,ctx,host,counts}=run(t,{layers},{playback})
    assert(await p.show())
    const screen=ctx.bytes.slice()
    host.advance(200)
    assert(Buffer.from(screen.buffer).equals(Buffer.from(ctx.bytes.buffer)))
    t.diagnostic(JSON.stringify({layers:layers.length,playback,...counts()}))
    return {screen,p,ctx,host,counts}
  }
  const old=await runOnce({hz:40})
  assert.equal(old.counts().submissions,9)
  await old.p.dispose()
  const {p,ctx,host,counts}=await runOnce(layers.length===1?{hz:40,onDemand:true}:{profile:{onDemand:true,hz:40}})
  assert(Buffer.from(old.screen.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  assert.equal(p.stats().state,'idle')
  assert.deepEqual(counts(),{renderCalls:layers.length,submissions:1,timers:0,pulses:0})
  host.advance(60000)
  await p.hide()
  ctx.bytes.fill(71)
  host.advance(90000)
  assert(await p.show())
  assert.equal(ctx.flushes,2)
  assert(Buffer.from(old.screen.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  assert(!host.timer&&!host.raf)
})

test('a touch wakes an idle camera, moving layers keep their own clocks and a cut retires stale callbacks',async t=>{
  const {p,ctx,host}=run(t,{layers:[first,other],hotspots,triggers})
  assert(await p.show())
  assert(!host.timer&&!host.raf)
  const still=ctx.bytes.slice()
  host.advance(1025)
  assert(p.dispatch('tap',{x:240,y:176}))
  assert(host.timer&&host.raf)
  host.advance(1100)
  assert.deepEqual(p.stats().layers.map(l=>l.row),[3,0])
  assert(!Buffer.from(still.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  const stale=host.timer.fn,pulse=host.raf
  assert(p.select('0','hold'))
  const n=ctx.flushes
  stale();pulse()
  assert.equal(ctx.flushes,n)
  assert(Buffer.from(still.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  assert(!host.timer&&!host.raf)
  p.setPaused(true)
  const paused=ctx.flushes
  host.advance(3000)
  assert.equal(ctx.flushes,paused)
  assert(p.select('1','move'))
  assert.equal(ctx.flushes,paused+1)
  assert(!host.timer&&!host.raf)
  p.setPaused(false)
  assert(host.timer&&host.raf)
})

test('simulated turns repaint on input, timed gaze and yaw continue without another sample',async t=>{
  const camera={mode:'simulate'}
  const {p,ctx,host}=run(t,{camera})
  assert(await p.show())
  const straight=ctx.bytes.slice(),q=[0,.08,0,1]
  assert(p.simulate(q))
  assert(!Buffer.from(straight.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  assert(!host.timer&&!host.raf)
  p.recenter()
  assert(Buffer.from(straight.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  for(const gaze of [true,false]){
    const {p,host}=run(t,gaze?{camera,hotspots,triggers}:
      {camera,triggers:[{layer:'0',clip:'move',axis:'yaw',degrees:5,dwellMs:50}]})
    assert(await p.show())
    if(!gaze)assert(p.simulate(q))
    host.advance(50)
    assert.equal(p.stats().layers[0].clip,'move',gaze?'gaze':'yaw')
  }
})

test('a live camera never sleeps, including calibration, using only an injected fake source',async t=>{
  let emit
  const sensor=()=>({addEventListener(type,f){if(type==='reading')emit=f},removeEventListener(){},start(){},stop(){}})
  const {p,host,ctx}=run(t,{camera:{mode:'head'}},{sensor})
  assert(await p.show())
  const start=ctx.bytes.slice()
  for(const ms of [0,100,200,300,350]){
    host.nowMs=ms
    emit({timestamp:ms,quaternion:[0,ms===350?.08:0,0,1]})
    if(ms)host.wake(ms)
  }
  assert.equal(p.stats().view,'tracking')
  assert(!Buffer.from(start.buffer).equals(Buffer.from(ctx.bytes.buffer)))
  assert(host.timer&&host.raf)
})

test('procedural rope, a late changing row and a looping marker sidecar must keep ticking',async t=>{
  for(const clip of ['rope','move']){
    const {p,host,ctx}=run(t,{layers:[{...first,clip}]})
    assert(await p.show())
    const initial=ctx.bytes.slice()
    host.advance(75)
    assert(!Buffer.from(initial.buffer).equals(Buffer.from(ctx.bytes.buffer)))
    assert.equal(p.stats().layers[0].row,3)
  }
  const seen=[],hold=markClip({count:4,fps:40},[{id:'cue',row:0}])
  const {p,host}=run(t,{},{markers:{tracks:{hold},eventsBetween},
    plugins:[{onEvent:e=>{if(e.type==='marker')seen.push(e.cycle)}}]})
  assert(await p.show())
  host.wake(250)
  await p.hide()
  host.advance(4250)
  assert(await p.show())
  host.advance(4300)
  assert.deepEqual(seen,[0,1,2,3])
})

test('mixed layers keep the original 30 Hz source phase on a 40 Hz display',async t=>{
  const slow={...meta,tracks:meta.tracks.map(track=>({...track,fps:30}))}
  const layers=[{...first,clip:'move'},other]
  async function deadlines(onDemand){
    const {p,host}=run(t,{layers},{meta:slow,playback:{hz:40,phaseMs:7,onDemand}})
    assert(await p.show())
    const times=[]
    while(host.timer&&host.timer.at<=250){
      times.push(Math.round(host.timer.at*1000))
      host.wake()
    }
    await p.dispose()
    return times
  }
  const normal=await deadlines(false),optIn=await deadlines(true)
  t.diagnostic(JSON.stringify({normal,optIn}))
  assert.deepEqual(optIn,normal)
})

test('failed upload retries before sleeping, and a replacement from a frame callback owns the next tick',async t=>{
  const {p,ctx,host,errors}=run(t)
  const put=ctx.putImageData
  ctx.putImageData=()=>{ctx.putImageData=put;throw Error('retry')}
  assert(await p.show())
  assert.deepEqual(errors.splice(0),['retry'])
  assert.equal(ctx.flushes,0)
  host.wake()
  assert.equal(ctx.flushes,1)
  assert(!host.timer&&!host.raf)
  let cut=false
  const active=run(t,{triggers,hotspots},{plugins:[{onFrame(){
    if(!cut){cut=true;active.p.select('0','move')}
  }}]})
  assert(await active.p.show())
  active.host.advance(75)
  assert.equal(active.p.stats().layers[0].row,3)
  assert(active.host.timer&&active.host.raf)
})
