import test from 'node:test'
import assert from 'node:assert/strict'
import {RasterCache} from '../../lib/raster-cache.js'
import {effects,views} from '../../examples/shading-lab/scene.js'
import {camera,setup} from './horse.mjs'
import {reference} from './reference.mjs'
import {samples} from './fixture.mjs'

function equalBytes(a,b,field){
  const bytes=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength)
  const left=bytes(a),right=bytes(b)
  if(!left.equals(right))assert.fail(field+' mismatch at byte '+left.findIndex((x,i)=>x!==right[i]))
}

test('stock and all effects against separate CPU runs, four camera paths, two poses and both scales',async t=>{
  const study=await setup(),oracle=await setup(),r=study.room.renderer
  let pixels=0,samplesChecked=0
  for(let view=0;view<4;view++){
    let abs=0,union=0,intersection=0
    for(const time of [.8,2.4]){
      const c=camera(view,time),offset=time===.8?0:.035
      let first
      for(const s of [1,2]){
        const stock=oracle.room.frame(c,views[view],time,s)
        const raw=oracle.room.renderer.pixels.slice()
        const z=samples(oracle.room.renderer).depth.slice()
        const expected=reference(oracle,c,view,time,s,offset)
        const count=study.frame(c,view,time,s,{...effects,offset})
        assert.equal(count,expected.lit)
        equalBytes(r.pixels,expected.pixels,'RGBA')
        equalBytes(samples(r).depth,expected.depth,'inverse depth')
        assert(!Buffer.from(raw).equals(r.pixels))
        pixels+=480*352;samplesChecked+=480*352*s*s
        if(s===1)first=r.pixels.slice()
        else for(let i=0;i<first.length;i+=4){
          abs+=Math.abs(first[i+1]-r.pixels[i+1])
          if(first[i+3]||r.pixels[i+3])union++
          if(first[i+3]&&r.pixels[i+3])intersection++
        }
        for(const off of [{},null]){
          assert.equal(study.frame(c,view,time,s,off),stock)
          equalBytes(r.pixels,raw,'back to stock')
          equalBytes(samples(r).depth,z,'stock depth')
        }
      }
      study.frame(c,view,time,1,{...effects,offset})
      equalBytes(first,r.pixels,'1x after 2x')
    }
    t.diagnostic(['body','shoulder','head','hoof'][view]+' 1x vs 2x, green MAE '+
      (abs/(2*480*352)).toFixed(3)+', alpha IoU '+(intersection/union).toFixed(5))
  }
  t.diagnostic(pixels+' pixels and '+samplesChecked+' depth samples checked per path')
})

test('renderPose keeps complete 1x frames and bypasses 2x without reusing stale light or depth',async()=>{
  const study=await setup(),r=study.room.renderer,cache=new RasterCache()
  const time=.8,c=camera(0,time),pose={serial:0,poseKey:new Float64Array([time])}
  const state={camera:c,geometry:1,material:1,lighting:1,depthState:1,generation:1}
  const run=(scale,options=effects)=>r.renderPose(cache,pose,state,
    ()=>study.draw(c,0,time,options),{scale})
  assert(!run(1).hit)
  const pixels=r.pixels.slice(),depth=samples(r,1).depth.slice()
  r.pixels.fill(0);samples(r,1).depth.fill(0)
  assert(run(1).hit)
  equalBytes(r.pixels,pixels,'1x cached')
  equalBytes(samples(r,1).depth,depth,'cached depth')
  state.lighting++
  assert(!run(1,{...effects,key:false}).hit)
  assert(!Buffer.from(pixels).equals(r.pixels))
  state.depthState++
  assert(!run(1,{...effects,key:false,offset:.24}).hit)
  for(let i=0;i<2;i++){
    assert(!run(2).hit)
    assert.equal(cache.stats().bytes,0)
    const rgba=r.pixels.slice(),z=samples(r,2).depth.slice()
    study.frame(c,0,time,2,effects)
    equalBytes(r.pixels,rgba,'2x live')
    equalBytes(samples(r).depth,z,'2x depth')
    assert(!run(1).hit)
    equalBytes(r.pixels,pixels,'1x reset')
  }
  assert.equal(cache.stats().scale2Clears,2)
})
