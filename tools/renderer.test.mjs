import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadMono3D, pixelBytes, workBytes, focalFor, reproject} from '../lib/mono3d.js'
import {transform} from '../lib/matrix.js'
import {createSpatialLayer} from '../lib/spatial.js'

const kernel=new WebAssembly.Module(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url)))
const scratch=65536,out=scratch+workBytes(2)
const memory=()=>new WebAssembly.Memory({initial:70,maximum:70})
const mesh={vertices:4096,indices:8192,count:3,length:3,solid:0}
async function fixture(){
  const mem=memory()
  const r=await loadMono3D(kernel,mem,scratch,out)
  new Uint16Array(mem.buffer,mesh.indices,3).set([0,1,2])
  new Float32Array(mem.buffer,mesh.vertices,12).set([-.5,-.25,-2,211,.5,-.25,-2,211,0,.35,-2,211])
  return r
}

test('bad frame offsets are rejected before Wasm can clear user memory',async()=>{
  const mem=memory(),bytes=new Uint8Array(mem.buffer)
  bytes.fill(0x5a)
  for(const bad of [NaN,undefined,Infinity,4.25,'0',null,-4,2,2**32]){
    for(const [ptr,dst] of [[bad,out],[scratch,bad]]){
      await assert.rejects(async()=>{(await loadMono3D(kernel,mem,ptr,dst)).begin()},RangeError)
    }
  }
  const r=await loadMono3D(kernel,mem,scratch,scratch+workBytes(1))
  assert.throws(()=>r.begin(2),RangeError)
  assert.equal(bytes.findIndex(x=>x!==0x5a),-1)
})

test('span ordering keeps empty and exact-end ranges valid after memory growth',async()=>{
  const mem=new WebAssembly.Memory({initial:70,maximum:71})
  const r=await loadMono3D(kernel,mem,scratch,mem.buffer.byteLength-pixelBytes)
  r.begin()
  const end=mem.buffer.byteLength
  assert.equal(r.meshSpan(4,0,4),false)
  assert.equal(r.meshSpan(0,0,4),true)
  assert.equal(r.meshSpan(end,end,4),true)
  assert.equal(r.meshSpan(end,end+4,4),false)
  assert.equal(r.meshSpan(0x80000000,0x80000000,4),false)
  assert.equal(r.meshSpan(0xfffffffc,0x100000000,4),false)
  r.draw({...mesh,vertices:0,count:0,length:0},transform(),500)
  assert.equal(r.finish(),0)
  const detached=r.pixels
  mem.grow(1)
  assert.equal(detached.byteLength,0)
  r.begin()
  assert.equal(r.pixels.buffer,mem.buffer)
  assert.equal(r.pixels.byteOffset,end-pixelBytes)
  assert.equal(r.meshSpan(end,end+4,4),true)
  assert.equal(r.meshSpan(end+4,end,4),false)
  assert.equal(r.finish(),0)
})

test('a bad mesh descriptor never projects or reads a partial triangle',async()=>{
  const r=await fixture()
  for(const scale of [1,2]){
    r.begin(scale)
    const bytes=new Uint8Array(r.memory.buffer),before=bytes.slice()
    for(const changes of [{length:1},{length:3.5},{solid:1},{solid:6},{solid:-3},
      {vertices:NaN},{indices:8193},{indices:undefined},{count:-1},{count:Infinity},{indices:mesh.vertices+4},
      {vertices:scratch-4},{indices:out+pixelBytes-2},{vertices:out},{indices:scratch},
      {vertices:bytes.length-4},{indices:bytes.length-4},{length:2**32+2}]){
      assert.throws(()=>r.draw({...mesh,...changes},transform(),500),RangeError,JSON.stringify(changes))
    }
    assert.equal(Buffer.compare(bytes,before),0)
    assert.equal(r.finish(),0)
  }
})

test('projection requires a frame, finite 3x4 transform and positive focal length',async()=>{
  const r=await fixture()
  assert.throws(()=>r.draw(mesh,transform(),500),/begin/)
  assert.throws(()=>r.finish(),/begin/)
  r.begin()
  const bytes=new Uint8Array(r.memory.buffer),before=bytes.slice()
  for(const m of [[],transform().slice(1),transform(NaN),transform(1e40),transform().concat(0)]){
    assert.throws(()=>r.draw(mesh,m,500),RangeError)
  }
  for(const f of [0,-1,NaN,Infinity,1e40])assert.throws(()=>r.draw(mesh,transform(),f),RangeError)
  for(const angle of [-1,0,180,NaN,Infinity])assert.throws(()=>focalFor(angle),RangeError)
  assert.equal(Buffer.compare(bytes,before),0)
  // The GLB baker projects vertices without asking Wasm to rasterize triangles.
  r.draw({...mesh,length:0,indices:scratch},new Float32Array(transform()),500)
  assert.equal(r.finish(),0)
  assert.equal(new Float32Array(bytes.buffer,mesh.vertices,1)[0],114.5)
})

test('transient snapshot drawing failures restore the canvas and retry with the original crop',()=>{
  let stack=0,attempts=0,tiles=0,clears=0,flushes=0
  const ctx={
    save(){stack++},restore(){stack--},clearRect(){clears++},flush(){flushes++},
    createPattern(){return {}},setTransform(){},fillRect(){if(++attempts===2)throw Error('snapshot lost')},
    transform(){},drawImage(){tiles++}
  }
  const layer=createSpatialLayer(ctx,{x:140,y:35,width:200,height:256},{
    view:()=>transform(0,0,0,0,.04),surface:()=>({getContext:()=>({putImageData(){}})})
  })
  layer.upload({});layer.compose()
  assert.equal(stack,0)
  assert.equal(clears,2)
  assert.equal(flushes,1)
  assert.equal(tiles,4)
  assert.equal(layer.canPrepare,false)
  layer.upload({});layer.compose()
  assert.equal(attempts,2)
  assert.equal(tiles,8)
  ctx.drawImage=()=>{throw Error('draw failed')}
  assert.throws(()=>reproject(ctx,{surface:{},cx:24,cy:22,width:48,height:44,l:500},
    transform(0,0,0,0,.02),500),/draw failed/)
  assert.equal(stack,0)
})
