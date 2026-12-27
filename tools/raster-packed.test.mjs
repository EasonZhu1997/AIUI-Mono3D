import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache,pixelBytes} from 'aiui-mono3d'
import {EyeRaster,eyeLayout} from '../examples/characters/misa-360/direct.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {eyeKernel,plane} from './playback-fixtures.mjs'

const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
const depth=w=>Buffer.from(w.memory.buffer,eyeLayout.depth,pixelBytes)
const packed=w=>Buffer.from(w.memory.buffer,eyeLayout.packed,eyeLayout.bandWidth*eyeLayout.height*4)

for(const name of ['r2','b'])for(const clear of [true,false])
test(name+' saves the existing crop, restores scratch and keeps stock bits, clearRect='+clear,()=>{
  const wasm=eyeKernel(name),ref=new Misa360(eyeKernel('misa-eye-v3'))
  wasm.init()
  const ctx=plane(),cache=new RasterCache()
  if(!clear)delete ctx.clearRect
  let before,rows=0
  const eye=new EyeRaster(ctx,{...wasm,present(...args){
    const ptr=wasm.present(...args)
    before=Buffer.from(packed(wasm))
    return ptr
  }},cache)
  const copy=Uint32Array.prototype.copyWithin
  try{
    Uint32Array.prototype.copyWithin=function(dst,src,end){
      if(this.buffer===wasm.memory.buffer){
        assert.equal(this.byteOffset,eyeLayout.depth)
        assert(src>=0&&end<=pixelBytes/4)
        assert(this.byteOffset+dst*4>=eyeLayout.packed)
        assert(this.byteOffset+(dst+end-src)*4<=eyeLayout.packed+before.length)
        rows++
      }
      return copy.call(this,dst,src,end)
    }
    for(const zoom of [1.025,1.25,1.75]){
      wasm.memory.grow(0)
      const f={clip:{id:0},row:0,serial:0,poseKey:new Int16Array(wasm.memory.buffer,wasm.pose(0),324)}
      const expected=ref.frame(0,0,0,0,zoom)
      rows=0
      assert(!eye.draw(f,0,0,zoom).hit)
      const cropped=cache.front.w!==eyeLayout.width
      assert.equal(!!cache.front.picture,clear&&cropped)
      assert.equal(rows,cropped?cache.front.h:0)
      assert(packed(wasm).equals(before))
      assert(bytes(ctx.bytes).equals(bytes(expected)))
      assert(depth(wasm).equals(depth(ref.wasm)))
      rows=0
      packed(wasm).fill(0x66)
      depth(wasm).fill(0x55)
      eye.pixels.fill(0x22)
      assert(eye.draw(f,0,0,zoom).hit)
      assert.equal(rows,0)
      assert(packed(wasm).every(v=>v===0x66))
      assert(bytes(ctx.bytes).equals(bytes(expected)))
      assert(depth(wasm).equals(depth(ref.wasm)))
      assert(cache.bytes<=cache.limit)
    }
  }finally{
    Uint32Array.prototype.copyWithin=copy
    eye.dispose()
  }
})

function fixture(){
  const buffer=new ArrayBuffer(208)
  const rgba=new Uint32Array(buffer,12,20),depth=new Uint32Array(buffer,100,20)
  const rect={x:1,y:1,w:3,h:2,packedOffset:184}
  const s={rgba,depth,width:5,packedRect:rect,camera:[1],geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const crop=new Uint32Array(buffer,184,6)
  const f={serial:0,poseKey:Uint8Array.of(1)}
  const c=new RasterCache()
  function render(){
    for(let i=0;i<6;i++){
      const j=6+i+(i>=3?2:0)
      rgba[j]=crop[i]=0xff000011+i
      depth[j]=0x7fc00123+i
    }
    return rect
  }
  render()
  return {s,c,f,rect,render,crop,original:new Uint8Array(buffer).slice()}
}

test('a native crop restores every packed color and raw depth word, including NaN payloads',()=>{
  const {s,c,f,rect,crop,original}=fixture()
  s.cropPicture=(w,h)=>({data:new Uint8ClampedArray(w*h*4)})
  assert(!c.draw(f,s,()=>rect).hit)
  assert(c.front.picture)
  assert.deepEqual(c.front.rgba,crop)
  assert.deepEqual([...c.front.depth],Array.from({length:6},(_,i)=>0x7fc00123+i))
  assert.deepEqual(new Uint8Array(s.depth.buffer),original)
  s.rgba.fill(1);s.depth.fill(2);crop.fill(3)
  assert(c.draw(f,s,assert.fail).hit)
  assert.deepEqual(s.rgba,new Uint32Array(original.buffer,12,20))
  assert.deepEqual(s.depth,new Uint32Array(original.buffer,100,20))
  assert(crop.every(v=>v===3))
})

test('only the declared, aligned, disjoint packed span may replace the generic copy',()=>{
  for(const mode of ['packed','unrelated','overlap','unaligned','short','unsupported']){
    const {s,c,f,rect,render,crop,original}=fixture()
    const native=Uint32Array.prototype.copyWithin
    try{
      if(mode==='unrelated'){s.packedRect={...rect};crop.fill(7)}
      if(mode==='overlap')rect.packedOffset=100
      if(mode==='unaligned')rect.packedOffset=181
      if(mode==='short')rect.packedOffset=188
      if(mode==='unsupported')Uint32Array.prototype.copyWithin=undefined
      assert(!c.draw(f,s,()=>rect).hit)
    }finally{Uint32Array.prototype.copyWithin=native}
    s.rgba.fill(42);s.depth.fill(0);crop.fill(0)
    assert(c.draw(f,s,assert.fail).hit)
    assert.deepEqual(s.rgba,new Uint32Array(original.buffer,12,20))
    assert.deepEqual(s.depth,new Uint32Array(original.buffer,100,20))
    s.generation++
    assert(!c.draw(f,s,render).hit)
  }
})

test('a partial depth copy restores scratch, suspends failed warming and leaves no poisoned entry',()=>{
  const {s,c,f,render,crop}=fixture()
  c.draw(f,s,render)
  const next={serial:1,poseKey:Uint8Array.of(2)},before=c.bytes
  const saved=crop.slice(),front=s.depth.slice()
  const native=Uint32Array.prototype.copyWithin
  let calls=0
  try{
    Uint32Array.prototype.copyWithin=function(...args){
      native.apply(this,args)
      calls++
      throw Error('copy defect')
    }
    for(let i=0;i<4;i++)assert(!c.warm(next,s,render))
    assert.equal(calls,1)
    assert(c.warmBlocked&&!c.blocked)
    assert.equal(c.bytes,before)
    assert.deepEqual(crop,saved)
    assert.deepEqual(s.depth,front)
    assert.throws(()=>c.draw(next,s,render),/copy defect/)
    assert.equal(c.bytes,before)
    assert.deepEqual(crop,saved)
    assert(!c.blocked)
  }finally{Uint32Array.prototype.copyWithin=native}
  assert(!c.draw(next,s,render).hit)
  assert(c.draw(next,s,assert.fail).hit)
})

test('packed view reuse follows the active domain, crop length and offset without sharing snapshots',()=>{
  const {s,c,f,rect,render,crop}=fixture()
  const Native=Uint32Array,created=[]
  try{
    globalThis.Uint32Array=new Proxy(Native,{construct(target,args){
      if(args[0]===crop.buffer)created.push(args.slice(1))
      return Reflect.construct(target,args)
    }})
    assert(!c.draw(f,s,render).hit)
    const next={serial:0,poseKey:Uint8Array.of(2)}
    assert(c.warm(next,s,render))
    assert(c.draw(next,s,assert.fail).warmed)
    assert.deepEqual(created,[[100,27],[184,6]])
    // A smaller capture and a relocated capture must never borrow old length or data.
    rect.h=1
    const save=i=>c.draw({serial:0,poseKey:Uint8Array.of(i)},s,()=>{
      s.rgba.fill(0);s.depth.fill(0)
      for(let j=0;j<3;j++){
        s.rgba[6+j]=crop[(rect.packedOffset-184)/4+j]=10*i+j
        s.depth[6+j]=0x7fc00200+i+j
      }
      return rect
    })
    assert(!save(3).hit)
    rect.packedOffset=196
    assert(!save(4).hit)
    assert.deepEqual(Array.from(c.front.rgba),[40,41,42])
    assert.deepEqual(Array.from(c.front.depth),[0x7fc00204,0x7fc00205,0x7fc00206])
    assert.deepEqual(created.slice(2),[[184,3],[196,3]])
    assert(c.draw(f,s,assert.fail).hit)
    assert.equal(s.rgba[6],0xff000011)
    assert.equal(s.depth[6],0x7fc00123)
    c.pressure()
    assert(c.resume())
    assert(!save(4).hit)
    assert.deepEqual(created.slice(4),[[100,27],[196,3]])
  }finally{globalThis.Uint32Array=Native;c.dispose()}
})

test('a failed temporary view is a checked allocation with explicit recovery',()=>{
  const {s,c,f,render,crop}=fixture()
  const Native=Uint32Array
  let attempts=0
  try{
    globalThis.Uint32Array=new Proxy(Native,{construct(target,args){
      if(args[0]===crop.buffer&&args[1]===crop.byteOffset){
        attempts++
        throw RangeError('view allocation')
      }
      return Reflect.construct(target,args)
    }})
    for(let i=0;i<8;i++)assert(!c.draw(f,s,render).hit)
    assert.equal(attempts,1)
    assert.equal(c.blockedReason,'allocation')
    assert.equal(c.bytes,0)
    assert.equal(s.depth[6],0x7fc00123)
  }finally{globalThis.Uint32Array=Native}
  assert(c.resume())
  assert(!c.draw(f,s,render).hit)
  assert(c.draw(f,s,assert.fail).hit)
})
