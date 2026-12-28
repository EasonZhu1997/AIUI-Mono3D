// The plain R2 page uses createDirectShowcase, not the timed player.
// Exercise both its RAF and timer jobs. Fix the selected motion to Jog;
// keep the original incremental rotation, no quantization or UI work.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sha256,sink} from './playback-cost-fixture.mjs'

export async function loadEye(root){
  const bytes=readFileSync(join(root,'examples/characters/misa-eye-v3/r2.wasm'))
  const {createDirectShowcase}=await import(pathToFileURL(join(root,'lib/rg-direct.js')))
  const {DirectMisa}=await import(pathToFileURL(join(root,'examples/characters/misa-360/direct.js')))
  return {createDirectShowcase,DirectMisa,module:new WebAssembly.Module(bytes),hash:sha256(bytes)}
}

export function replay(eye,scene,{trace,counts,observe}={}){
  assert.ok(scene==='side'||scene==='turn')
  const ctx=sink(counts),w=new WebAssembly.Instance(eye.module).exports
  const actor=new eye.DirectMisa(w)
  let tick=0,time=0,previous=0,yaw=90,pulse=null,wake=null,hits=0
  const host={
    now(){return time},
    requestAnimationFrame(fn){
      if(pulse)throw Error('Overlapping display')
      pulse=fn
      return 0
    },
    cancelAnimationFrame(){pulse=null},
    setTimeout(fn,delay){
      if(wake||!(delay>=0))throw Error('Invalid direct deadline')
      wake=fn
      return 0
    },
    clearTimeout(){wake=null}
  }
  // Set up observer views outside allocation counting. Never manufacture a
  // key from a cache slot or the submission index.
  const keys=observe&&Array.from({length:150},(_,i)=>new Int16Array(w.memory.buffer,w.pose(900+i),324))
  let sets=0,setBytes=0,putBytes=0
  const player=eye.createDirectShowcase(ctx,(screen,elapsed)=>{
    trace?.span('sample')
    if(scene==='turn')yaw=(yaw+Math.max(0,elapsed-previous)*24)%360
    previous=elapsed
    const a=yaw*Math.PI/180
    actor.paint(screen,6,elapsed,a,0,.95)
    if(actor.recalled)hits++
    if(counts){
      if(actor.recalled){
        counts.hits++
        counts.hitSets+=counts.sets-sets
        counts.hitSetBytes+=counts.setBytes-setBytes
        counts.hitPutBytes+=counts.putBytes-putBytes
      }
      sets=counts.sets;setBytes=counts.setBytes;putBytes=counts.putBytes
    }
    if(observe){
      const row=actor.sample(6,elapsed,a,0,.95)-900
      observe({elapsedMs:time,row,yaw:a,pitch:0,zoom:.95,clip:{id:6},poseKey:keys[row]},{hit:actor.recalled},ctx,w)
    }
  },{host,trace})
  return {
    step(){
      if(!tick)player.show()
      else{
        time=tick*1000/48+.001
        const display=pulse
        pulse=null
        display()
      }
      const fn=wake
      wake=null
      fn()
      tick++
    },
    check(){
      assert.equal(player.stats().lastError,null)
      assert.equal(ctx.puts,tick)
      assert.equal(ctx.flushes,tick)
      if(scene==='turn')assert.equal(hits,0)
      else if(tick>=600)assert.ok(hits>=tick-154)
      return {draws:ctx.puts,submits:ctx.flushes,hits,cacheBytes:actor.used}
    },
    dispose(){
      player.dispose()
      actor.dispose()
      assert.equal(wake,null)
      assert.equal(pulse,null)
      assert.equal(actor.used,0)
      return actor.used
    }
  }
}
