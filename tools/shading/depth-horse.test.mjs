import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache} from '../../lib/raster-cache.js'
import {createDepthStudy,depthEffects} from '../../examples/shading-lab/depth-scene.js'
import {camera,setup} from './horse.mjs'
import {samples} from './fixture.mjs'
import {reference} from './reference.mjs'

test('four real camera paths and changing light, pose and rod depth match a separate CPU reference',async t=>{
  const data=await setup(),oracle=await setup(),renderer=data.room.renderer
  const study=createDepthStudy(data.scene,data.room),cache=new RasterCache({limit:4*1024*1024})
  let pixels=0,n=0
  for(const view of [0,1,2,3])for(const time of [.8,2.4]){
    const opt={...depthEffects,offset:time===.8?0:.035,direction:time===.8?0:-55}
    const c=camera(view,time)
    for(const scale of [1,2,1]){
      const expected=reference(oracle,c,view,time,scale,opt.offset,opt)
      for(const hit of [false,true]){
        if(hit){
          renderer.pixels.fill(0x5c)
          samples(renderer,scale).depth.fill(17)
          if(scale===2)samples(renderer,scale).green.fill(0)
        }
        assert.equal(study.frame(c,view,time,scale,opt,cache).hit,hit)
        const {green,depth}=samples(renderer,scale)
        assert.equal(Buffer.compare(renderer.pixels,expected.pixels),0)
        assert.equal(Buffer.compare(green,expected.intensity),0)
        const bytes=z=>new Uint8Array(z.buffer,z.byteOffset,z.byteLength)
        assert.equal(Buffer.compare(bytes(depth),bytes(expected.depth)),0)
        pixels+=480*352
        n+=green.length
      }
    }
    data.scene.memory.grow(0)
  }
  cache.dispose()
  study.dispose()
  assert.equal(cache.bytes+study.stats().normalBytes,0)
  t.diagnostic(pixels+' pixels and '+n+' intensity and depth samples')
})
