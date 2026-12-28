import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as drain} from 'node:timers/promises'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {Clock,eyeKernel,plane} from './playback-fixtures.mjs'

// The scheduler suppresses recursive onReset calls. An inner play can
// nevertheless have painted and allocated a fresh owner's first image.
for(const kernel of ['r2','b','misa-eye-v3'])for(const raster of kernel==='misa-eye-v3'?[false]:[true,false]){
  const label=kernel+(raster?' raster':' actor')
  test(label+' nested selection then hide drops the new image and resumes exactly once',async()=>{
    const ctx=plane(),host=new Clock(),w=eyeKernel(kernel),events={}
    const archive=[],shots=[],images=[]
    const allocate=ctx.createImageData
    ctx.createImageData=(w,h)=>{
      const pic=allocate(w,h)
      images.push(new WeakRef(pic.data.buffer))
      return pic
    }
    let resets=0,nestedBytes,heldAt,expected,visibility
    events.onVisibilityChange=fn=>{visibility=fn}
    const p=createEyePlayback(ctx,w,{host,hz:44,zoom:1.025,yaw:Math.PI/2,reuse:raster,events,
      onSubmit:f=>shots.push([f.clip.id,f.row]),onReset(){
        if(++resets!==1)return
        p.play(6)
        if(!raster)for(let i=0;i<7;i++)host.wake()
        nestedBytes=p.resourceStats().bytes
        heldAt=p.elapsedMs
        expected=Buffer.from(ctx.bytes)
        archive.push(host.timer.fn,host.raf)
        if(kernel==='b')visibility(false)
        else p.hide()
      }})
    try{
      p.play(0)
      assert.equal(resets,1)
      assert.equal(p.stats().state,'hidden')
      assert(!host.timer&&!host.raf)
      assert.equal(shots.length,raster?1:8)
      assert.equal(shots.at(-1)[0],6)
      if(kernel!=='misa-eye-v3')assert(nestedBytes>0)
      assert.equal(p.resourceStats().bytes,0)
      assert.equal(p.cacheBytes,0)
      assert.equal(p.stats().writer,null)
      assert(images.length>0)
      if(typeof global.gc==='function'){
        await drain()
        global.gc()
        assert(!images.some(i=>i.deref()),'retired native upload remains reachable')
      }
      const count=shots.length
      p.hide()
      for(const old of archive)old()
      assert.equal(shots.length,count)
      ctx.bytes.fill(187)
      w.memory.grow(0)
      host.nowMs+=5000
      visibility(true)
      p.show()
      assert.equal(shots.length,count+1)
      assert.deepEqual(shots.at(-1),shots.at(-2))
      assert.equal(p.elapsedMs,heldAt)
      assert(expected.equals(Buffer.from(ctx.bytes)))
      assert.equal(resets,2)
      const timer=host.timer
      for(const old of archive)old()
      assert.equal(host.timer,timer)
      assert.equal(shots.length,count+1)
      host.wake()
      assert.equal(shots.length,count+2)
      assert.equal(p.stats().errors,0)
    }finally{p.dispose()}
    visibility(true)
    for(const old of archive)old()
    assert(!host.timer&&!host.raf)
    assert.equal(p.resourceStats().bytes,0)
  })
}

test('a cancellation which reopens inside a reset owns its new pixels, cache and pulse',()=>{
  const ctx=plane(),host=new Clock(),clear=host.clearTimeout.bind(host)
  let nested=false,old,draws=0
  const p=createEyePlayback(ctx,eyeKernel(),{host,hz:44,reuse:true,onSubmit(){draws++},
    onReset(){
      if(nested)return
      nested=true
      p.play(6)
      old=host.timer.fn
      host.clearTimeout=()=>{clear();host.clearTimeout=clear;p.show()}
      p.hide()
    }})
  try{
    p.play(0)
    assert(p.stats().visible)
    assert.equal(draws,2)
    assert(p.resourceStats().bytes>0)
    const timer=host.timer
    old()
    assert.equal(host.timer,timer)
    host.wake()
    assert.equal(draws,3)
    p.hide()
    assert.equal(p.resourceStats().bytes,0)
  }finally{p.dispose()}
})
