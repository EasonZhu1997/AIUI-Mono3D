import test from 'node:test'
import assert from 'node:assert/strict'
import {renderSamplePose2x} from '../../lib/lighting-cache.js'
import {workBytes} from '../../lib/mono3d.js'
import {RasterCache} from '../../lib/raster-cache.js'
import {effects} from '../../examples/shading-lab/scene.js'
import {camera,setup} from './horse.mjs'

test('explicit 2x cache restores every sample, reruns resolve and fences domain changes',async()=>{
  const study=await setup(),r=study.room.renderer,cache=new RasterCache()
  const t=.8,c=camera(2,t),f={serial:0,poseKey:new Float64Array([t])}
  const state={camera:c,geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const samples=()=>new Uint8Array(r.memory.buffer,r.scratch,workBytes(2))
  const draw=()=>study.draw(c,2,t,effects)
  const run=(fn=draw,owner=cache)=>renderSamplePose2x(r,owner,f,state,fn)
  study.frame(c,2,t,2,effects)
  const expected=r.pixels.slice(),raw=samples().slice()
  assert(!run().hit)
  assert.equal(cache.bytes,workBytes(2)+f.poseKey.byteLength+256)
  samples().fill(127);r.pixels.fill(127)
  assert(run(()=>assert.fail()).hit)
  assert.deepEqual(samples(),raw)
  assert.deepEqual(r.pixels,expected)
  assert.throws(()=>r.finish(),/begin/)
  for(const key of ['lighting','depthState','generation']){
    state[key]++
    assert(!run().hit)
    assert(run().hit)
  }
  c[0]+=1e-12
  assert(!run().hit)
  r.memory.grow(0)
  assert(!run().hit)
  assert(run().hit)
  assert(!r.renderPose(cache,f,state,draw).hit)
  assert(!run().hit)
  assert(run().hit)
  f.from={}
  assert(!run().hit)
  assert.equal(cache.bytes,0)
  delete f.from
  const tiny=new RasterCache({limit:workBytes(2)})
  assert(!run(draw,tiny).hit)
  assert.equal(tiny.bytes,0)
  assert.equal(tiny.stats().budgetSkips,1)
  assert.throws(()=>run(()=>Promise.resolve()),/Synchronous/)
  assert.throws(()=>run(()=>{throw Error('interrupted')}),/interrupted/)
  assert(!run().hit)
  assert.deepEqual(r.pixels,expected)
  cache.pressure()
  assert(!run().hit)
  assert.equal(cache.bytes,0)
  assert(!run(draw,null).hit)
  assert.deepEqual(r.pixels,expected)
})
