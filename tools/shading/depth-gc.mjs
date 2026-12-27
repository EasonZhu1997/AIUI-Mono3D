import assert from 'node:assert/strict'
import {setImmediate as next} from 'node:timers/promises'
import {createDepthPass} from '../../lib/depth-pass.js'
import {createDepthStudy,depthEffects} from '../../examples/shading-lab/depth-scene.js'
import {RasterCache} from '../../lib/raster-cache.js'
import {camera,setup} from './horse.mjs'
import {fixture,identity} from './fixture.mjs'

if(!global.gc)throw Error('Run with node --expose-gc')
const handles=[],watch=[]
function track(...items){for(const item of items)watch.push(new WeakRef(item))}
async function run(){
  const renderer=await fixture(),cache=new RasterCache()
  const pass=createDepthPass(renderer,{capacity:256})
  const frame={serial:0,poseKey:new Uint8Array([1,2,3])}
  const state={camera:identity,geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const draw=p=>p.tube({vertices:12000,from:[0,0,-2],to:[.5,0,-2],width:.125},identity)
  for(const scale of [1,2,1]){
    const render=()=>pass.renderPose(cache,frame,state,draw,{scale,outline:true})
    assert(!render().hit)
    assert(render().hit)
    track(renderer.pixels,cache.front.rgba.buffer)
    renderer.memory.grow(scale===2?1:0)
  }
  track(renderer,renderer.memory,renderer.memory.buffer)
  pass.dispose()
  cache.dispose()
  assert.equal(pass.stats().normalBytes+cache.bytes,0)
  // Keep the public handles alive. GC should still release all borrowed
  // renderer storage, detached views and cached color/depth backing stores.
  handles.push({pass,cache})
}
async function lab(){
  const model=await setup(),cache=new RasterCache()
  const study=createDepthStudy(model.scene,model.room)
  study.frame(camera(2,.8),2,.8,2,depthEffects,cache)
  track(model.scene.memory,model.room.renderer,cache.front.depth.buffer)
  study.dispose()
  cache.dispose()
  handles.push({study,cache})
}
for(let i=0;i<8;i++)await run()
await lab()
for(let i=0;i<6;i++){await next();global.gc()}
const retained=watch.filter(ref=>ref.deref()).length
console.log(JSON.stringify({owners:handles.length,tracked:watch.length,retained}))
assert.equal(retained,0)
