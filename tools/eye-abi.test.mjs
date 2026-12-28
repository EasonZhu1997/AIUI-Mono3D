import test from 'node:test'
import assert from 'node:assert/strict'
import * as character from '../lib/character.js'
import {Misa360} from '../examples/characters/misa-360/misa.js'
import {DirectMisa,EyeRaster,eyeLayout} from '../examples/characters/misa-360/direct.js'
import {createEyePlayback} from '../examples/characters/misa-eye-v3/playback.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {RasterCache} from '../lib/raster-cache.js'
import {Clock,eyeKernel} from './playback-fixtures.mjs'
import {depth,planeBytes,transferStage,view} from './raster-transfer-fixtures.mjs'
import {packCharacter} from './character.mjs'
import {eyeWorldPoses} from './character-lod-preview.mjs'

const camera={yaw:0,matrix:[1,0,0,0,0,1,0,0,0,0,1,0]}
const scene=Float32Array.of(-1,1,1,1,1,1,200)
const track=eyeWorldPoses(900,6)
const pose=i=>new Float32Array(track.buffer,track.byteOffset+1344*i,336)

for(const scale of [1,2])test('character '+scale+'x validates actual planes, renewed bindings and nested frame access',async t=>{
  const {bytes,descriptor}=packCharacter('original',groups,{scale})
  const oracle=await character.loadCharacter(descriptor,bytes)
  const instantiate=WebAssembly.instantiate
  let raw,hook
  t.mock.method(WebAssembly,'instantiate',async (...a)=>{
    raw=(await instantiate(...a)).instance.exports
    return {exports:{...raw,render(...args){hook?.();return raw.render(...args)}}}
  })
  const actor=await character.loadCharacter(descriptor,bytes),n=planeBytes*scale*scale
  t.after(()=>{actor.dispose();oracle.dispose()})
  const expected=oracle.frame(pose(0),camera,{scene})
  const render=()=>actor.frame(pose(0),camera,{scene})
  const first=render()
  assert.equal(first.byteLength,n)
  assert.equal(first.byteOffset,scale===2?3000000:960000)
  assert(view(first).equals(view(expected)))
  assert.throws(()=>raw.memory.grow(1),RangeError)
  raw.memory.grow(0)
  assert.equal(first.byteLength,0)
  new Float32Array(raw.memory.buffer,269336,7).fill(0)
  for(let i=0;i<6;i++){
    if(i===3)raw.memory.grow(0)
    const actual=actor.frame(pose(i),camera,{scene}),ref=oracle.frame(pose(i),camera,{scene})
    assert(view(actual).equals(view(ref)))
    assert(Buffer.from(actual.buffer,280000,n).equals(Buffer.from(ref.buffer,280000,n)))
  }
  hook=()=>{
    hook=null
    assert.throws(()=>actor.frame(pose(3),camera,{scene}),/Nested/)
  }
  assert(view(render()).equals(view(oracle.frame(pose(0),camera,{scene}))))
  for(const bad of [Array(336),Array(336).fill(1e80)]){
    assert.throws(()=>actor.frame(bad,camera),/pose/)
  }
  assert.throws(()=>actor.frame(pose(1),camera,{scene:Array(7)}),/Scene/)
  assert.throws(()=>actor.frame(pose(1),camera,{rope:1e80}),/pose/)
  const layout=character.characterLayout
  assert(Object.isFrozen(layout))
  assert.equal(layout.rgba,eyeLayout.rgba)
  assert.equal(layout.depth,eyeLayout.depth)
  assert.equal(layout.lines+layout.lineCount*7*4<=layout.depth,true)
})

test('wrong stock pixels and pose addresses fail before a mixed row or host surface is touched',()=>{
  const w=eyeKernel('misa-eye-v3'),ctx=transferStage()
  for(const value of [0,1,-1,null,Infinity,NaN,eyeLayout.rgba+.25,eyeLayout.packed]){
    assert.throws(()=>new Misa360({...w,render:()=>value}).paint(ctx,0,0),/address/)
  }
  assert.equal(ctx.traffic.puts,0)
  assert.throws(()=>createEyePlayback(ctx,eyeKernel(),{host:new Clock(),blendWasm:{...w,pose:()=>0}}),/pose address/)
})

test('present results reject impossible descriptors, detached boxes, short heaps and invalid cameras before upload',()=>{
  const w=eyeKernel(),ctx=transferStage(),ref=new Misa360(eyeKernel('misa-eye-v3'))
  w.init()
  const cache=new RasterCache()
  const actor={...w,present(...args){const ptr=w.present(...args);w.memory.grow(0);return ptr}}
  const eye=new EyeRaster(ctx,actor,cache)
  const frame=()=>({clip:{id:6},row:0,serial:0,poseKey:new Int16Array(w.memory.buffer,w.pose(900),324)})
  assert.throws(()=>eye.draw(frame(),0,0,.95),/detached|changed|renewed/)
  assert.equal(ctx.traffic.puts,0)
  assert.equal(cache.bytes,0)
  actor.present=w.present
  assert(!eye.draw(frame(),0,0,.95).hit)
  assert(view(ctx.pixels).equals(view(ref.frame(6,0,0,0,.95))))
  assert(depth(w).equals(depth(ref.wasm)))
  for(const bad of [NaN,Infinity]){
    assert(!eye.set(frame(),bad,0,.95))
    assert(!eye.set(frame(),0,bad,.95))
  }
  for(const ptr of [null,undefined,-1,1,NaN,Infinity,eyeLayout.box,eyeLayout.packed+.5]){
    const direct=new DirectMisa({...w,present:()=>ptr})
    assert.throws(()=>direct.paint(ctx,0,0),/address/)
  }
  const short=new DirectMisa({...w,memory:{buffer:new ArrayBuffer(eyeLayout.rgba+planeBytes)},present:()=>eyeLayout.packed})
  assert.throws(()=>short.paint(ctx,0,0),/storage/)
  assert.equal(ctx.traffic.puts,1)
  eye.dispose()
})

test('nested presentation cannot overwrite the active owner or a newer camera',()=>{
  for(const direct of [false,true]){
    const ctx=transferStage(),raw=eyeKernel(direct?'r2':'misa-eye-v3'),ref=new Misa360(eyeKernel('misa-eye-v3'))
    const method=direct?'present':'render',C=direct?DirectMisa:Misa360
    let armed=true
    const actor=new C({...raw,[method](...args){
      const ptr=raw[method](...args)
      if(armed){armed=false;actor.paint(ctx,6,.5,1,0,.95)}
      return ptr
    }})
    actor.paint(ctx,0,0)
    assert.equal(ctx.traffic.puts,1)
    assert(view(ctx.pixels).equals(view(ref.frame(6,.5,1,0,.95))))
    assert(depth(raw).equals(depth(ref.wasm)))
  }
})
