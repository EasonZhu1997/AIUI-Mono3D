import test from 'node:test'
import assert from 'node:assert/strict'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {color,depth,transferStage,turnInputs,view} from './raster-transfer-fixtures.mjs'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {DirectMisa,EyeRaster} from '../examples/characters/misa-360/direct.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {RasterCache} from '../lib/raster-cache.js'

const stock=()=>new Misa360(eyeKernel('misa-eye-v3'))
const cuts=[0,1].map(id=>({id,durationMs:400}))
function compare(ctx,w,ref,f){
  const pixels=view(ref.frame(f.clip.id,f.row/60,f.yaw,f.pitch,f.zoom))
  assert(view(ctx.pixels).equals(pixels))
  assert(color(w).equals(pixels))
  assert(depth(w).equals(depth(ref.wasm)))
}

for(const name of ['r2','b'])test(name+' adaptive uploads use admitted native pictures immediately, including cold, low and hot cuts',()=>{
  const ctx=transferStage(),host=new Clock(),w=eyeKernel(name),ref=stock()
  let f
  const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:{adaptive:true},warmMs:0,onSubmit(frame){f=frame}})
  try{
    for(let i=0;i<160;i++){
      ctx.pixels.fill(21);color(w).fill(32);depth(w).fill(43)
      if(i===0)p.play(cuts)
      else host.wake()
      assert.deepEqual([f.clip.id,f.row,f.elapsedMs],[Math.floor(i/16)%2,Math.floor(i%16*1.5),25*i])
      compare(ctx,w,ref,f)
    }
    const {nativeSaves,hits,nativeSavedBytes}=p.cacheStats
    assert.deepEqual([nativeSaves,hits],[32,128])
    assert.equal(ctx.traffic.setBytes,0)
    assert.equal(ctx.traffic.putBytes,5*nativeSavedBytes)
    assert.equal(ctx.traffic.flushes,160)
    p.pressure()
    assert.equal(p.cacheBytes,0)
    assert(p.resume())
    p.hide()
    w.memory.grow(0);ctx.pixels.fill(255)
    p.show()
    compare(ctx,w,ref,f)
    delete ctx.clearRect
    p.invalidate()
    compare(ctx,w,ref,f)
    assert(ctx.traffic.fullSets>0)
    assert.equal(p.stats().errors,0)
  }finally{p.dispose()}
  assert(!host.timer&&!host.raf&&!p.resourceStats().bytes)
})

test('adaptive cold upload drops exchanged or consumed native color before reuse and recovers on the next paint',()=>{
  for(const mode of ['consume','exchange','grow','replace','throw']){
    const ctx=transferStage(),host=new Clock(),w=eyeKernel(),ref=stock()
    let f,triggered=false
    const p=createEyePlayback(ctx,w,{host,hz:40,zoom:1.025,reuse:{adaptive:true},warmMs:0,onSubmit(frame){f=frame}})
    const put=ctx.putImageData
    ctx.putImageData=(picture,...args)=>{
      put(picture,...args)
      if(triggered||picture.w===480)return
      triggered=true
      if(mode==='consume')structuredClone(picture.data.buffer,{transfer:[picture.data.buffer]})
      if(mode==='exchange')picture.data=new Uint8ClampedArray(picture.data.length).fill(74)
      if(mode==='grow')w.memory.grow(0)
      if(mode==='replace')p.play(6)
      if(mode==='throw')throw Error('cold submit lost')
    }
    p.play(cuts)
    assert(triggered)
    if(mode==='throw'){
      assert.equal(p.cacheBytes,0)
      assert.equal(p.stats().errors,1)
    }else{
      if(mode==='replace')assert.equal(f.clip.id,6)
      compare(ctx,w,ref,f)
    }
    for(let i=0;i<34;i++){host.wake();compare(ctx,w,ref,f)}
    assert.equal(p.stats().errors,+(mode==='throw'))
    p.dispose()
  }
})

test('direct camera cache does not recall a detached or exchanged crop',()=>{
  for(const mode of ['consume','exchange']){
    const ctx=transferStage(),actor=new DirectMisa(eyeKernel()),ref=stock()
    const args=[6,0,Math.PI/2,0,.95],put=ctx.putImageData
    let swapped=0
    ctx.putImageData=(pic,...xy)=>{
      put(pic,...xy)
      if(pic.h<352&&!swapped++){
        if(mode==='consume')structuredClone(pic.data.buffer,{transfer:[pic.data.buffer]})
        else pic.data=new Uint8ClampedArray(pic.data.length).fill(14)
      }
    }
    for(let i=0;i<10;i++){
      actor.paint(ctx,...args)
      assert(view(ctx.pixels).equals(view(ref.frame(...args))))
    }
    assert(swapped>0)
    actor.dispose()
    assert.equal(actor.resourceStats().bytes,0)
  }
})

test('fixed side run cannot save pictures sharing a native backing store',()=>{
  const ctx=transferStage(),actor=new DirectMisa(eyeKernel()),ref=stock()
  const make=ctx.createImageData,buffers=new Map()
  let pooled=0
  ctx.createImageData=(w,h)=>{
    const pic=make(w,h),bytes=w*h*4
    if(buffers.has(bytes)){
      pic.data=new Uint8ClampedArray(buffers.get(bytes))
      pooled++
    }else buffers.set(bytes,pic.data.buffer)
    return pic
  }
  for(const [i,args] of turnInputs({turn:false,count:240}).entries()){
    actor.paint(ctx,...args)
    assert(view(ctx.pixels).equals(view(ref.frame(...args))),'pooled frame '+i)
  }
  assert(pooled>0)
  assert.equal(actor.resourceStats().bytes,0)
  actor.dispose()
})

test('fixed side run with two-plane reuse restores every color and depth bit after outside writes',()=>{
  const ctx=transferStage(),w=eyeKernel(),ref=stock()
  w.init()
  const cache=new RasterCache({limit:32*1024*1024}),eye=new EyeRaster(ctx,w,cache)
  const clip={id:6}
  for(const args of turnInputs({turn:false,count:480})){
    const [,t,yaw,pitch,zoom]=args,k=ref.sample(...args)
    const frame={clip,row:k-900,serial:Math.floor(t/2.5),poseKey:new Int16Array(w.memory.buffer,w.pose(k),324)}
    ctx.pixels.fill(21);color(w).fill(32);depth(w).fill(43)
    eye.draw(frame,yaw,pitch,zoom)
    compare(ctx,w,ref,{...frame,yaw,pitch,zoom})
  }
  assert.equal(cache.stats().hits,360)
  eye.dispose()
  assert.equal(cache.stats().bytes,0)
})

test('crop restoration covers short rows, eight-word blocks and tails with exact NaN payloads and transparent edges',()=>{
  const c=new RasterCache()
  for(const w of [1,2,7,8,9,15,16,23,119,192]){
    c.clear()
    const n=(w+6)*6
    const s={width:w+6,rgba:new Uint32Array(n),depth:new Uint32Array(n),camera:[1],
      geometry:1,material:1,lighting:1,depthState:1,generation:w}
    const frame={serial:0,poseKey:Uint8Array.of(w)}
    const render=()=>{
      for(let y=1;y<=4;y++)for(let x=3;x<w+3;x++){
        const i=y*s.width+x
        s.rgba[i]=i%4?0xff006600:0
        s.depth[i]=0x7fc00000+i
      }
      return {x:3,y:1,w,h:4}
    }
    c.draw(frame,s,render)
    const a=s.rgba.slice(),b=s.depth.slice()
    s.rgba.fill(45);s.depth.fill(52)
    assert(c.draw(frame,s,assert.fail).hit)
    assert.deepEqual(s.rgba,a);assert.deepEqual(s.depth,b)
  }
  c.dispose()
})
