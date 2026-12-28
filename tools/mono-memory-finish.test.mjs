import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadMono3D,pixelBytes,workBytes} from '../lib/mono3d.js'
import {transform} from '../lib/matrix.js'
import {RasterCache} from '../lib/raster-cache.js'

const bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
const scratch=65536,out=scratch+workBytes(2)
const mesh={vertices:4096,indices:8192,count:3,length:3}
function draw(r){
  new Uint16Array(r.memory.buffer,mesh.indices,3).set([0,1,2])
  new Float32Array(r.memory.buffer,mesh.vertices,12).set([-.5,-.25,-2,211,.5,-.25,-2,211,0,.35,-2,211])
  r.draw(mesh,transform(),500)
}

for(const scale of [1,2])test(scale+'x resolve publishes the current output when memory changes after begin',async()=>{
  const memory=new WebAssembly.Memory({initial:70,maximum:72})
  const r=await loadMono3D(bytes,memory,scratch,out)
  r.begin(scale);draw(r);r.finish()
  const rgba=Buffer.from(r.pixels)
  const depth=()=>Buffer.from(memory.buffer,scratch,pixelBytes*scale*scale)
  const expected=Buffer.from(depth())
  assert(rgba.some(Boolean)&&expected.some(Boolean))
  for(const pages of [0,1]){
    const previous=r.pixels
    r.begin(scale);draw(r);memory.grow(pages);r.finish()
    assert.equal(previous.byteLength,0)
    assert(r.pixels.buffer===memory.buffer)
    assert(rgba.equals(r.pixels))
    assert(depth().equals(expected))
    const fresh=r.pixels
    r.renderPose(null,null,null,renderer=>{draw(renderer);memory.grow(pages)},{scale})
    assert.equal(fresh.byteLength,0)
    assert(r.pixels.buffer===memory.buffer)
    assert(rgba.equals(r.pixels))
    assert(depth().equals(expected))
  }
  // A cache may not publish the borrowed, detached input views. A new
  // draw establishes the new domain and only then can it be a hit.
  const c=new RasterCache()
  const state={camera:[0],geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const frame={serial:0,poseKey:Uint8Array.of(1)},settings={scale,cacheSamples:true}
  assert.throws(()=>r.renderPose(c,frame,state,renderer=>{draw(renderer);memory.grow(0)},settings),/changed|detached/)
  assert.equal(c.bytes,0)
  assert(r.pixels.buffer===memory.buffer)
  assert(!r.renderPose(c,frame,state,draw,settings).hit)
  r.pixels.fill(99);depth().fill(21)
  assert(r.renderPose(c,frame,state,assert.fail,settings).hit)
  assert(rgba.equals(r.pixels))
  assert(depth().equals(expected))
  c.dispose()
  r.begin(scale)
  memory.grow(0)
  r.out=scratch
  assert.throws(()=>r.finish(),/storage/)
})
