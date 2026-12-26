import test from 'node:test'
import assert from 'node:assert/strict'
import {createTimeline} from '../../lib/playback.js'
import {blendRigidPose} from '../../lib/rigid-blend.js'
import {transform} from '../../lib/matrix.js'
import {createLighting} from '../../lib/lighting.js'
import {drawDepthSegment} from '../../lib/lighting-lines.js'
import {depthOutline} from '../../lib/outline.js'
import {fixture,identity,rect,samples} from './fixture.mjs'

test('a blended action and world lines share the stock renderPose pass',async t=>{
  const renderer=await fixture(),expected=await fixture(),light=createLighting(4)
  const mesh={vertices:4096,count:4,indices:8192,length:6,solid:6}
  const source=new Float32Array([-.5,-.5,0,100, .5,-.5,0,100, .5,.5,0,100, -.5,.5,0,100])
  const setup={ambient:.25,lights:[[0,0,1,.5],[0,3,4,.625]]}
  const timeline=createTimeline([
    {count:1,fps:1,matrix:transform(-.5,0,-2)},
    {count:1,fps:1,matrix:transform(.5,0,-2),blendMs:500}
  ])
  // World-space [ax,ay,az,bx,by,bz,green]. Borrow a separate 76 bytes
  // at 12000 for all segments. The four mesh vertices alone are too small.
  const lines=new Float32Array([
    -2.5,.5,-4,2.5,.5,-4,61, -.625,0,-1,.625,0,-1,201,
    -.625,-.125,-1,.625,-.125,-1,0
  ])
  function render(frame,scale,scene){
    const target=frame.clip.matrix
    const m=frame.from?blendRigidPose(frame.from.clip.matrix,target,frame.weight):target
    renderer.renderPose(null,frame,null,r=>{
      const b=r.memory.buffer
      const v=new Float32Array(b,mesh.vertices,4*mesh.count),ix=new Uint16Array(b,mesh.indices,mesh.length)
      v.set(source)
      ix.set([0,1,2,0,2,3])
      light.apply(v,ix,setup)
      r.draw(mesh,m,256)
      for(let i=0;i<scene.length;i+=7){
        drawDepthSegment(r,{vertices:12000,from:scene.subarray(i,i+3),
          to:scene.subarray(i+3,i+6),width:1/16,green:scene[i+6]},identity,256)
      }
      depthOutline(r,{rasterOnly:true})
    },{scale})
  }

  // Independent projected rectangles, far line first. At focal 256 the
  // moving square spans 128 px, green = 100 * (.25 + .5 + .625 * 4/5).
  let pixels=0,checked=0
  for(const scale of [1,2])for(const [ms,left] of [[0,112],[1250,176],[1500,240]]){
    const frame=timeline.sample(ms),cut=ms===1250
    assert.equal(!!frame.from,cut)
    if(cut)renderer.memory.grow(0)
    render(frame,scale,cut?lines:lines.subarray(0,14))
    expected.begin(scale)
    rect(expected,80,142,320,4,4,61)
    rect(expected,left,112,128,128,2,125)
    rect(expected,80,168,320,16,1,201)
    if(cut)rect(expected,80,200,320,16,1,0)
    depthOutline(expected)
    assert(expected.finish()>0)
    const a=samples(renderer,scale),b=samples(expected)
    const green=(x,y)=>renderer.pixels[(y*480+x)*4+1]
    assert.equal(green(left-16,144),61) // far line outside the square
    assert.equal(green(left+64,144),125)
    assert.equal(green(left+64,176),201) // near line crosses the square
    assert.equal(green(left+64,208),cut?0:125)
    assert.equal(Buffer.compare(renderer.pixels,expected.pixels),0)
    assert.equal(Buffer.compare(a.green,b.green),0)
    const bytes=z=>new Uint8Array(z.buffer,z.byteOffset,z.byteLength)
    assert.equal(Buffer.compare(bytes(a.depth),bytes(b.depth)),0)
    pixels+=480*352
    checked+=a.depth.length
  }
  t.diagnostic(pixels+' RGBA pixels and '+checked+' depth/intensity samples')
})
