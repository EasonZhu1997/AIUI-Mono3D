// Offline opt-in test. Requires the existing misa-live and ink-scenes
// lockfile dependencies. No logged device data or emulator required.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildTurn} from '../examples/characters/misa-eye-v3/turn-build.mjs'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,view,transferStage} from './raster-transfer-fixtures.mjs'
import {source} from './ink-scenes/sources.mjs'
import {inspectPage,limit} from './ink-scenes/codec.mjs'
import {replaceTurn} from './turn-page.mjs'

const read=name=>readFileSync(new URL('../examples/characters/misa-eye-v3/'+name,import.meta.url))
const build=await buildTurn('r2')
const open=()=>new WebAssembly.Instance(new WebAssembly.Module(build.bytes)).exports

test('embedded turn masks select exactly the same 153600 words as the original proof',()=>{
  const w=open()
  w.init()
  const actual=Buffer.from(w.memory.buffer,248384,14528),proof=read('turn.bin'),sectors=read('sectors.bin')
  assert(actual.subarray(0,4800).equals(proof.subarray(0,4800)))
  for(let row=0;row<150;row++)for(let k=0;k<32;k++)for(let i=0;i<32;i++){
    const upper=sectors.readUInt32LE(98304+Math.floor(4*row/150)*4096+k*128+i*4)
    const p=4800+proof[row*32+i]*128+4*k
    assert.equal(actual.readUInt32LE(p)&upper,proof.readUInt32LE(p)&upper)
  }
})

test('the capped 48 Hz timed Jog trace with the turn module still fits in 128 KiB',async t=>{
  const base=await source('eye-r2',{measurement:{reference48:true,trace:true,tag:'LONGSTART123456T',shell:{turnHz:30}}})
  const trial=replaceTurn(base,build)
  const {size}=inspectPage(trial.page,'timed Jog trace')
  t.diagnostic(JSON.stringify({size,free:limit-size}))
  assert(size<=limit)
})

test('full timed R2 preserves each pose, yaw, depth and upload at both cadences and resumes after a stop',()=>{
  const ref=eyeKernel()
  ref.init()
  for(const hz of [44,48])for(const turnHz of [null,30]){
    const host=new Clock(),ctx=transferStage(false),w=open(),frames=[]
    const zoom=hz===44?1.025:.95,turn=Math.PI*24/180
    const p=createEyePlayback(ctx,w,{host,hz,turnHz,zoom,yaw:Math.PI/2,turn,
      onSubmit(f,r){frames.push([host.nowMs,f.clip.id,f.row,f.yaw,r.hit])}})
    p.play(Array.from({length:8},(_,id)=>({id,durationMs:500})))
    const check=()=>{
      const [ms,id,row,yaw,hit]=frames.at(-1)
      assert.equal(id,Math.floor(ms/500)%8)
      assert.equal(row,Math.floor((ms%500)*60/1000+1e-6))
      assert(Math.abs(yaw-(Math.PI/2+Math.min(ms,4000)*turn/1000))<1e-12)
      ref.render(150*id+row,Math.cos(yaw),Math.sin(yaw),1,0,zoom,480,352)
      assert(view(ctx.pixels).equals(color(ref)))
      if(!hit)assert(color(w).equals(color(ref))&&depth(w).equals(depth(ref)))
    }
    check()
    while(host.timer.at<4000){host.wake();check()}
    assert(Math.abs(frames.length-4*(turnHz??hz))<=1)
    host.nowMs=4000
    p.setView({turn:0})
    check()
    assert.equal(frames.at(-1)[0],4000)
    const before=frames.length
    while(host.timer.at<5000){host.wake();check()}
    assert(Math.abs(frames.length-before+1-hz)<=1)
    assert.equal(p.stats().submissions,ctx.traffic.flushes)
    assert.equal(p.stats().errors,0)
    p.dispose()
    assert(!host.timer&&!host.raf)
  }
})
