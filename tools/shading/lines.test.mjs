import test from 'node:test'
import assert from 'node:assert/strict'
import {drawDepthSegment,segmentBytes} from '../../lib/lighting-lines.js'
import {transform} from '../../lib/matrix.js'
import {fixture,identity,rect,samples} from './fixture.mjs'

const segment={vertices:12000,from:[-.5,0,-1],to:[2,0,-4],width:.25,green:213}
const line=(r,options={},m=identity)=>drawDepthSegment(r,{...segment,...options},m,256)
const pixel=(r,x,y=176)=>r.pixels[4*(x+y*480)+1]

for(const s of [1,2]){
  test('ribbon endpoints match projected mesh vertices under pitch, yaw and roll at '+s+'x',async()=>{
    const r=await fixture(),m=transform(0,0,0,.032,-.073,.119)
    r.begin(s)
    const v=new Float32Array(r.memory.buffer,4096,8)
    v.set([...segment.from,0,...segment.to,0])
    r.draw({vertices:4096,count:2,length:0},m,256)
    line(r,{},m)
    const ribbon=new Float32Array(r.memory.buffer,segment.vertices,16)
    for(const i of [0,4]){
      const k=2*i
      for(const j of [0,1])assert(Math.abs((ribbon[k+j]+ribbon[k+4+j])/2-v[i+j])<.00005)
      assert.equal(ribbon[k+2],v[i+2])
      assert.equal(ribbon[k+6],v[i+2])
    }
    assert(r.finish()>0)
  })

  test('reciprocal depth crosses a mesh at x=282.67 in either submission order at '+s+'x',async()=>{
    const r=await fixture()
    let prior
    for(const first of [false,true]){
      r.begin(s)
      if(first)line(r)
      rect(r,40,80,400,200,2,79)
      if(!first)line(r)
      assert.equal(r.finish(),400*200)
      const {depth,green}=samples(r)
      for(let i=0;i<480*s;i++){
        const x=(i+.5)/s,inMesh=x>=40&&x<440,inLine=x>=112&&x<368
        const z=inLine?1-.75*(x-112)/256:0
        const k=i+480*s*176*s
        assert.equal(green[k],z>.5?213:inMesh?79:0)
        assert(Math.abs(depth[k]-Math.max(z,inMesh?.5:0))<1e-5)
      }
      assert.equal(pixel(r,281),213)
      assert.equal(pixel(r,283),79)
      if(prior)assert.deepEqual(r.pixels,prior)
      prior=r.pixels.slice()
    }
  })

  test('segment/segment, equal depth, transparent occluders and memory rebinding at '+s+'x',async()=>{
    const r=await fixture()
    r.begin(s)
    line(r,{from:[-1,0,-2],to:[1,0,-2],green:61})
    r.memory.grow(0)
    line(r,{from:[-1,0,-2],to:[1,0,-2]}) // ties keep the first surface
    line(r,{from:[0,-.4,-1],to:[0,.4,-1],green:247})
    line(r,{from:[-.1,0,-.5],to:[.1,0,-.5],width:.05,green:0})
    rect(r,0,0,480,352,4,19)
    const count=r.finish()
    assert.equal(pixel(r,120),61)
    assert.equal(pixel(r,240,100),247)
    assert.equal(pixel(r,240),0)
    assert.equal(pixel(r,0),19)
    assert.equal(count,r.pixels.reduce((n,g,i)=>n+(i%4===3&&g>0),0))
    assert.equal(samples(r).depth[176*s*480*s+240*s],2)
  })

  test('near clipping, right/left boundary, and end-on geometry at '+s+'x',async()=>{
    const r=await fixture()
    r.begin(s)
    assert(!line(r,{from:[0,0,.1],to:[0,0,-.12]}))
    assert.equal(r.finish(),0)
    for(const reverse of [false,true]){
      r.begin(s)
      const a=[-.1,0,0],b=[.6,0,-1]
      assert(line(r,{from:reverse?b:a,to:reverse?a:b,width:.02}))
      assert(r.finish()>0)
      // Intersection at (-.002,0,-.14) projects to x=236.34.
      assert.equal(pixel(r,235),0)
      assert.equal(pixel(r,237),213)
      assert.equal(pixel(r,392),213)
      assert.equal(pixel(r,395),0)
    }
    r.begin(s)
    line(r,{from:[-4,0,0],to:[4,0,0]},transform(0,0,-2))
    line(r,{from:[0,0,-3],to:[0,0,-1],green:110})
    r.finish()
    assert.equal(pixel(r,0),213)
    assert.equal(pixel(r,479),213)
    assert.equal(pixel(r,240),110)
    assert.equal(pixel(r,240,143),0)
  })
}

test('invalid projection or aliased workspace fails before writes',async()=>{
  const r=await fixture()
  assert.throws(()=>line(r),/begin/)
  r.begin(2)
  const bytes=new Uint8Array(r.memory.buffer),before=bytes.slice()
  for(const vertices of [-1,1,r.scratch,r.out,r.scratch-segmentBytes+4,bytes.length])
    assert.throws(()=>line(r,{vertices}),RangeError)
  for(const opt of [{from:[NaN,0,0]},{to:[0,0]},{width:-1},{width:1e32},{green:256},{to:[1e29,0,-1]}])
    assert.throws(()=>line(r,opt),RangeError)
  assert.throws(()=>line(r,{},transform(Infinity)),RangeError)
  assert.deepEqual(bytes,before)
})
