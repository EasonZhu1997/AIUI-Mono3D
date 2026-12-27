import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache} from '../../lib/raster-cache.js'
import {pixelBytes,workBytes} from '../../lib/mono3d.js'
import {renderSamplePose2x} from '../../lib/lighting-cache.js'
import {fixture,rect} from './fixture.mjs'

const state=()=>({camera:[0,0,1],geometry:1,material:1,lighting:1,depthState:1,generation:1})
const pose=()=>({serial:0,poseKey:new Uint8Array([1,2,3])})
function paint(r){
  rect(r,0,0,480,352,4,87)
  rect(r,111.5,35.5,200,151,2,230)
  rect(r,239,175.5,241,176.5,1,0)
}

test('stock renderPose admits opt-in 2x only, restoring all samples and resolving on each hit',async()=>{
  const r=await fixture(),s=state(),f=pose(),c=new RasterCache()
  const live={scale:2},on={scale:2,cacheSamples:true}
  const run=(options,draw=paint)=>r.renderPose(c,f,s,draw,options)
  const samples=()=>new Uint8Array(r.memory.buffer,r.scratch,workBytes(2))
  assert(!run(live).hit)
  const want=r.pixels.slice(),raw=samples().slice()
  const check=()=>{
    assert.equal(Buffer.compare(want,r.pixels),0)
    assert.equal(Buffer.compare(raw,samples()),0)
    assert.equal(r.scale,0)
  }
  assert(!run(on).hit)
  check()
  assert.equal(c.bytes,workBytes(2)+259)
  for(const fn of [()=>run(on,assert.fail),()=>renderSamplePose2x(r,c,f,s,assert.fail)]){
    r.pixels.fill(170)
    samples().fill(255)
    assert(fn().hit)
    check()
  }
  assert(!run({...on,warm:true},assert.fail))
  check()
  for(const pages of [0,1]){
    const prev=r.pixels
    r.memory.grow(pages)
    assert.equal(prev.byteLength,0)
    assert(!run(on).hit)
    assert(run(on,assert.fail).hit)
    check()
  }
  assert(!run({scale:1}).hit)
  assert.equal(c.bytes,2*pixelBytes+259)
  assert(!run(on).hit)
  check()
  assert(!run({...live,cacheSamples:1}).hit)
  assert.equal(c.bytes,0)
  assert.equal(c.scale2Clears,2)
  assert(!run(on).hit)
  f.from={}
  assert(!run(on).hit)
  assert.equal(c.bytes,0)
  check()
})

test('sample pass rejects a moving key or detached plane, never commits partial work',async()=>{
  const r=await fixture(),s=state(),f=pose(),c=new RasterCache()
  const run=draw=>r.renderPose(c,f,s,draw,{scale:2,cacheSamples:true})
  for(const fn of [()=>f.poseKey[1]++,()=>s.camera[0]++,()=>r.memory.grow(0)]){
    assert.throws(()=>run(active=>{paint(active);fn()}),/changed during render/)
    assert.equal(c.bytes,0)
    assert.equal(r.scale,0)
  }
  assert.throws(()=>run(()=>run(paint)),/Nested/)
  assert.throws(()=>run(()=>Promise.resolve()),/Synchronous/)
  assert.throws(()=>run(()=>{throw Error('cancel')}),/cancel/)
  assert.equal(c.bytes,0)
  assert(!run(active=>{paint(active);c.pressure()}).hit)
  assert(c.blocked)
  assert.equal(c.bytes,0)
  assert(!run(paint).hit)
  assert(c.resume())
  assert(!run(paint).hit)
  assert(run(assert.fail).hit)
  c.dispose()
  assert.equal(c.bytes,0)
  assert.equal(c.state,null)
  assert.throws(()=>run(paint),/Disposed/)
})
