import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache,pixelBytes} from 'aiui-mono3d'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {DirectMisa,EyeRaster,eyeLayout} from '../examples/characters/misa-360/direct.js'
import {eyeKernel,plane} from './playback-fixtures.mjs'

class SharedImage {
  constructor(data,w,h){this.data=data;this.w=w;this.h=h}
}
function sample(wasm,id,row,serial=0){
  const poseKey=new Int16Array(wasm.memory.buffer,wasm.pose(150*id+row),324)
  return {clip:{id},row,poseKey,serial}
}
const view=data=>Buffer.from(data.buffer,data.byteOffset,data.byteLength)
const depth=wasm=>Buffer.from(wasm.memory.buffer,eyeLayout.depth,pixelBytes)
const color=wasm=>Buffer.from(wasm.memory.buffer,eyeLayout.rgba,pixelBytes)

for(const variant of ['r2','b'])test(variant+' packed crop, band and full frame restore stock color and depth',()=>{
  const ref=new Misa360(eyeKernel('misa-eye-v3')),w=eyeKernel(variant)
  w.init()
  const ctx=plane(),cache=new RasterCache(),r=new EyeRaster(ctx,w,cache,{ImageData:SharedImage})
  let checks=0
  function verify(){
    assert(view(ctx.bytes).equals(view(ref.pixels)))
    assert(color(w).equals(view(ref.pixels)))
    assert(depth(w).equals(depth(ref.wasm)))
    checks++
  }
  for(const [yaw,pitch,zoom] of [[0,0,.95],[0,0,1.025],[0,0,1.25],[0,0,1.75],[.25,.3,4],
    [Math.PI/2,0,1.025],[Math.PI/2+1e-12,-.05,.85]]){
    const draw=(id,row,serial)=>{
      const result=r.draw(sample(w,id,row,serial),yaw,pitch,zoom)
      ref.frame(id,row/60,yaw,pitch,zoom)
      verify()
      return result
    }
    r.invalidate()
    assert(!draw(0,0,0).hit)
    if(!yaw&&!pitch){
      if(zoom===1.25)assert.equal(cache.front.w,eyeLayout.bandWidth)
      else if(zoom===1.75)assert.equal(cache.front.w,eyeLayout.width)
      else assert(cache.front.w<eyeLayout.bandWidth)
    }
    const state=r.state,submits=r.submits
    assert(r.warm(sample(w,1,10,1),yaw,pitch,zoom))
    assert.equal(r.submits,submits)
    verify()
    assert(draw(1,10,1).warmed)
    assert.equal(draw(0,0,2).distance,2)
    // Public mode must recover from external changes, even on a repeat.
    ctx.bytes.fill(13);depth(w).fill(11);color(w).fill(22)
    assert(draw(0,0,2).hit)
    assert.equal(r.state,state)
    for(let id=0;id<8;id++){
      const row=(id===7?299:149)-id
      assert(!draw(id,row,3+id).hit)
      assert(draw(id,row,3+id).hit)
      assert(cache.bytes<=cache.limit)
    }
  }
  assert.equal(r.uploadBytes,0)
  assert.equal(r.skips,0)
  console.log({variant,checks,submits:r.submits,rgbaDiff:0,depthDiff:0,uploadCopyBytes:r.uploadBytes})
  r.dispose()
  assert.equal(cache.bytes,0)
  assert.equal(r.state,null)
})

test('retained submission skips an identical pose only while the same owner has a valid surface',()=>{
  const w=eyeKernel(),ctx=plane(),cache=new RasterCache()
  w.init()
  const r=new EyeRaster(ctx,w,cache,{retained:true})
  const draw=(row=112,yaw=0)=>r.draw(sample(w,0,row),yaw,0,1)
  assert(!draw().hit)
  const bytes=ctx.bytes.slice()
  assert(draw(113).unchanged)
  assert.equal(r.submits,1)
  assert.equal(r.uploadBytes,pixelBytes)
  const first=cache.front
  assert(!draw(114).hit)
  const second=cache.front
  const begin=b=>480*b.y+b.x,end=b=>begin(b)+480*(b.h-1)+b.w
  const span=4*(Math.max(end(first),end(second))-Math.min(begin(first),begin(second)))
  assert(span<pixelBytes)
  const back=draw(113)
  assert(back.hit&&!back.unchanged&&back.distance===0)
  assert.equal(r.uploadBytes,pixelBytes+span)
  assert.deepEqual(ctx.bytes,bytes)
  assert(!draw(113,1e-9).hit)
  assert.equal(r.submits,4)
  r.invalidate()
  ctx.bytes.fill(222)
  assert(!draw().hit)
  assert.deepEqual(ctx.bytes,bytes)
  w.memory.grow(0)
  assert(!draw().hit)
  assert.deepEqual(ctx.bytes,bytes)
  assert.equal(r.skips,1)
  cache.pressure()
  assert(!draw().hit&&!draw().hit)
  assert.equal(cache.bytes,0)
  cache.resume()
  assert(!draw().hit&&draw().unchanged)
  assert.equal(r.uploadBytes,(r.submits-2)*pixelBytes+span)
  r.dispose()
})

test('missing, copying and rejected shared ImageData use a native replacement without a retry loop',()=>{
  for(const failure of ['missing','constructor','copied','submit']){
    const ctx=plane(),w=eyeKernel(),cache=new RasterCache()
    w.init()
    let attempts=0,puts=0
    class TryImage extends SharedImage {
      constructor(data,w,h){
        attempts++
        if(failure==='constructor')throw TypeError('unsupported')
        super(failure==='copied'?data.slice():data,w,h)
      }
    }
    const put=ctx.putImageData
    ctx.putImageData=(pic,...xy)=>{
      if(pic instanceof TryImage)throw TypeError('context-local only')
      puts++;put(pic,...xy)
    }
    const r=new EyeRaster(ctx,w,cache,{ImageData:failure==='missing'?null:TryImage})
    let begin=pixelBytes,end=0
    for(const row of [0,1,0]){
      r.draw(sample(w,0,row),0,0,.95)
      assert(view(ctx.bytes).equals(color(w)))
      const {x,y,w:width,h}=cache.front
      begin=Math.min(begin,(480*y+x)*4)
      end=Math.max(end,(480*(y+h-1)+x+width)*4)
    }
    assert.equal(attempts,failure==='missing'?0:1)
    assert.equal(puts,3)
    // A failed shared probe left the first entry without a native crop.
    assert.equal(!!cache.front.picture,failure==='missing')
    assert.equal(r.uploadBytes,pixelBytes+(failure==='missing'?1:2)*(end-begin))
    assert.equal(cache.hits,1)
    r.dispose()
  }
})

test('ordinary canvases resubmit matching pixels without another full ImageData copy',()=>{
  const w=eyeKernel(),ctx=plane(),cache=new RasterCache()
  w.init()
  const r=new EyeRaster(ctx,w,cache)
  const f=sample(w,0,0)
  assert(!r.warm(null,0,0,1))
  assert.throws(()=>r.draw({...f,row:-1},0,0,1),/sample/)
  r.draw(f,0,0,.95)
  const pixels=ctx.bytes.slice()
  ctx.bytes.fill(88)
  color(w).fill(0)
  assert(r.draw(f,0,0,.95).hit)
  assert.equal(r.submits,2)
  assert.equal(r.uploadBytes,pixelBytes)
  assert.deepEqual(ctx.bytes,pixels)
  assert(view(pixels).equals(color(w)))
  r.dispose()
  assert(!r.warm(f,0,0,1))
})

test('a failed optional native crop falls back to live output until resumed',()=>{
  const w=eyeKernel(),ctx=plane(),actor=new DirectMisa(w),allocate=ctx.createImageData
  let failures=0
  ctx.createImageData=(width,height)=>{
    if(height!==eyeLayout.height){failures++;throw RangeError('crop allocation failed')}
    return allocate(width,height)
  }
  for(let i=0;i<15;i++){
    actor.paint(ctx,0,i/60)
    assert(view(ctx.bytes).equals(color(w)))
  }
  assert.equal(failures,1)
  assert(actor.stats().blocked&&!actor.stats().bytes)
  assert.match(actor.stats().lastError,/allocation/)
  ctx.createImageData=allocate
  assert(actor.resume())
  for(let i=0;i<6;i++)actor.paint(ctx,0,0)
  assert(actor.recalled)
  actor.dispose()
})

test('reject unknown present offsets and malformed crops before submission or cache insertion',()=>{
  const w=eyeKernel()
  w.init()
  const fake={...w,present:()=>12345}
  const ctx=plane(),cache=new RasterCache(),r=new EyeRaster(ctx,fake,cache)
  const f=sample(w,0,0)
  assert.throws(()=>r.draw(f,0,0,1),/address/)
  assert.throws(()=>new DirectMisa(fake).paint(ctx,0,0),/address/)
  const box=new Int32Array(w.memory.buffer,eyeLayout.box,4)
  fake.present=()=>eyeLayout.box
  for(const v of [[-1,0,2,2],[479,0,2,1],[0,0,480,352],[0,0,0,0]]){
    box.set(v)
    assert.throws(()=>r.draw(f,0,0,1),/rectangle/)
  }
  assert.equal(cache.bytes,0)
  assert(!cache.blocked)
  assert.equal(r.submits,0)
  fake.present=w.present
  assert(!r.draw(f,0,0,1).hit)
  const before=ctx.bytes.slice()
  fake.present=()=>-1
  assert(!r.warm(sample(w,0,2),0,0,1))
  assert(!cache.blocked)
  assert.match(cache.lastError,/address/)
  assert(view(before).equals(color(w)))
  assert(r.draw(f,0,0,1).hit)
  r.dispose()
})

test('direct presentation drops native pictures on pressure and Wasm buffer change',()=>{
  const w=eyeKernel(),ctx=plane(),actor=new DirectMisa(w)
  function repeat(){
    for(let j=0;j<8;j++)actor.paint(ctx,0,0)
    assert(view(ctx.bytes).equals(color(w)))
  }
  repeat()
  assert(actor.recalled&&actor.stats().bytes>0)
  const peak=actor.stats().peak
  w.memory.grow(0)
  actor.paint(ctx,0,0)
  assert(!actor.recalled&&!actor.used)
  actor.pressure()
  repeat()
  assert(!actor.recalled&&actor.stats().blocked)
  assert.equal(actor.used,0)
  assert(actor.resume())
  repeat()
  assert(actor.recalled)
  assert.equal(actor.stats().peak,peak)
  actor.dispose()
  assert(!actor.resume()&&!actor.used)
})
