// Explicit build test. Requires the pinned compiler in examples/characters/misa-live.
// Does not write to the checked-in kernels or the visibility masks.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {optimized} from '../examples/characters/misa-360/compile.mjs'
import {model,clips} from '../examples/characters/misa-eye-v3/model.mjs'
import {eyeLayout} from '../examples/characters/misa-360/direct.js'
import {color,depth,turnInputs} from './raster-transfer-fixtures.mjs'
import {eyeKernel} from './playback-fixtures.mjs'

const mesh=model(),rows=clips(),full=process.env.MONO3D_ALL==='1'
const original=name=>readFileSync(new URL('../examples/characters/misa-eye-v3/'+name+'.wasm',import.meta.url))
const open=bytes=>new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports
const output=(w,ptr)=>{
  if(ptr===0)return Buffer.alloc(0)
  const {box,packed,bandWidth,height}=eyeLayout
  if(ptr===packed)return Buffer.from(w.memory.buffer,packed,bandWidth*height*4)
  assert.equal(ptr,box)
  const [, ,width,h]=new Int32Array(w.memory.buffer,ptr,4)
  return Buffer.concat([Buffer.from(w.memory.buffer,ptr,16),Buffer.from(w.memory.buffer,packed,width*h*4)])
}

test('biased conversion is only an explicit R2 or B build',()=>{
  for(const profile of ['buffered','ids'])assert.throws(()=>optimized(mesh,rows,profile,{biasedConversion:true}),/conversion/)
  assert.throws(()=>optimized(mesh,rows,'r2',{biasedConversion:1}),/conversion/)
})

for(const profile of ['r2','b'])test(profile+' exact scan conversions preserve the default binary, camera, packed rectangles and both planes',t=>{
  const bytes=original(profile)
  assert(optimized(mesh,rows,profile).equals(bytes))
  const fast=optimized(mesh,rows,profile,{biasedConversion:true})
  assert(!fast.equals(bytes))
  const a=open(bytes),b=open(fast),ref=eyeKernel('misa-eye-v3')
  for(const w of [a,b,ref])w.init()
  assert.equal(b.memory.buffer.byteLength,a.memory.buffer.byteLength)
  assert.deepEqual(Object.keys(b),Object.keys(a))
  let n=0
  function compare(k,yaw,pitch,z,save){
    const args=[k,Math.cos(yaw),Math.sin(yaw),Math.cos(pitch),Math.sin(pitch),z]
    ref.render(...args,480,352)
    const pa=a.present(...args,save),pb=b.present(...args,save)
    assert.equal(pa,pb)
    assert(output(a,pa).equals(output(b,pb)))
    assert(color(a).equals(color(b))&&color(b).equals(color(ref)),profile+' color '+args)
    assert(depth(a).equals(depth(b))&&depth(b).equals(depth(ref)),profile+' depth '+args)
    n++
  }
  for(const zoom of [.95,1.025]){
    for(const [id,s,yaw,p] of turnInputs({zoom,count:full?720:96})){
      const k=id*150+Math.floor(s%2.5*60+1e-6)
      compare(k,yaw,p,zoom,false)
      compare(k,Math.PI/2,0,zoom,true)
    }
  }
  for(let k=0;k<1350;k+=full?1:43){
    compare(k,k*.031,Math.sin(k*.017),[.01,.95,1.025,1.25,1.75,4][k%6],true)
    if(full)for(const z of [.95,1.025]){
      compare(k,(k%8)*Math.PI/4,0,z,false)
      compare(k,k*.0037,0,z,true)
    }
  }
  for(let k=900;k<1050;k+=full?1:11)
    for(const a of [-.210001,-.21,-.209999,-.098017,0,.098017,.209999,.21,.210001])
      compare(k,Math.acos(a),0,1.025,true)
  for(const size of [[1,1],[79,189],[479,351]]){
    const args=[1349,1,0,1,0,4,...size],n=size[0]*size[1]*4
    assert.equal(a.render(...args),b.render(...args))
    assert(color(a).subarray(0,n).equals(color(b).subarray(0,n)))
    assert(depth(a).subarray(0,n).equals(depth(b).subarray(0,n)))
  }
  t.diagnostic(JSON.stringify({profile,frames:n,sha256:createHash('sha256').update(fast).digest('hex'),bytes:fast.length}))
})
