import test from 'node:test'
import assert from 'node:assert/strict'
import {depthOutline} from '../../lib/outline.js'
import {fixture,identity,rect,samples} from './fixture.mjs'

for(const scale of [1,2])test('foreground edges, empty depth masks, clip and viewport at '+scale+'x',async()=>{
  const r=await fixture()
  r.begin(scale)
  rect(r,0,0,480,352,4,75)
  rect(r,0,0,7,8,2,110)
  rect(r,4,0,1,1,1,0) // transparent color, positive depth
  const before=samples(r).depth.slice(),old=r.pixels
  r.memory.grow(0)
  assert.equal(old.byteLength,0)
  // Equal depth across the left screen edge is not a neighbor on the right.
  assert.equal(depthOutline(r,{clip:[479,0,1,352]}),0)
  assert.equal(depthOutline(r,{clip:[5,1,2,3],green:130}),3*scale*scale)
  const {green}=samples(r)
  assert.equal(green[(2*480*scale+5)*scale],110)
  assert.equal(green[(2*480*scale+6)*scale],130)
  assert.equal(green[6*scale],110)
  assert.equal(depthOutline(r,{jump:1}),3*scale*scale) // exact ratio, only the hole
  assert.equal(depthOutline(r,{green:255}),17*scale*scale)
  assert.deepEqual(samples(r).depth,before)
  assert.equal(r.finish(),480*352-1)
  const pixel=(x,y)=>[...r.pixels.slice((y*480+x)*4,(y*480+x+1)*4)]
  assert.deepEqual(pixel(0,0),[28,110,41,255])
  assert.deepEqual(pixel(4,0),[0,0,0,0])
  for(const [x,y] of [[3,0],[5,0],[4,1],[6,1],[0,7]])assert.deepEqual(pixel(x,y),[64,255,94,255])
  assert.equal(pixel(7,0)[1],75)
  r.begin(scale)
  assert.equal(depthOutline(r),0)
  assert.equal(r.finish(),0)
})

test('2x full-pass outline matches the general mask at viewport edges, holes and exact depth ties',async()=>{
  const r=await fixture()
  r.begin(2)
  rect(r,0,0,480,352,4,70)
  rect(r,0,0,9.5,352,2,155)
  rect(r,469,1,11,351,1,140)
  rect(r,478.5,350,1,1.5,.5,0)
  rect(r,230,0,4,.5,1,0)
  rect(r,240.5,175,2,2,2,0)
  rect(r,0,24,480,8,.25,0)
  const {green,depth}=samples(r),base=green.slice(),z=depth.slice()
  r.memory.grow(0)
  for(const jump of [0,.025,1-2*Number.EPSILON,1,Number.MAX_VALUE]){
    const plane=samples(r).green
    plane.set(base)
    const count=depthOutline(r,{jump}),expected=plane.slice()
    plane.set(base)
    assert.equal(depthOutline(r,{jump,rasterOnly:true}),count)
    assert.equal(Buffer.compare(plane,expected),0)
    assert.deepEqual(samples(r).depth,z)
  }
})

test('invalid outline settings are rejected before writes',async()=>{
  const r=await fixture()
  assert.throws(()=>depthOutline(r),/begin/)
  r.begin()
  rect(r,32,16,100,100,2,50)
  const before=r.pixels.slice()
  for(const opt of [{green:0},{green:256},{jump:NaN},{jump:-1},{clip:[0,0,481,352]},{clip:[-1,0,1,1]}])
    assert.throws(()=>depthOutline(r,opt),RangeError)
  assert.deepEqual(r.pixels,before)
})

test('native 1x coverage agrees with the mask across clips, thresholds and new frames',async()=>{
  const r=await fixture()
  const options={clip:[0,0,480,352],jump:0}
  function pass(rasterOnly){
    r.begin()
    rect(r,0,0,4,5,4,110)
    rect(r,1,0,2,2,2,27)
    rect(r,478,348,2,4,1,84)
    const edges=depthOutline(r,{...options,rasterOnly})
    return {edges,lit:r.finish(),pixels:r.pixels.slice()}
  }
  for(const [jump,clip] of [[0,[0,0,480,352]],[1,[1,0,3,4]],[Number.MAX_VALUE,[479,349,1,3]]]){
    options.jump=jump
    options.clip.splice(0,4,...clip)
    const expected=pass(false)
    assert.deepEqual(pass(true),expected)
  }
})

test('opaque row trimming retains isolated pixels, gaps and neighbors outside the clip',async()=>{
  const r=await fixture()
  r.begin()
  for(let i=0;i<4;i++){
    rect(r,16+i,0,1,4,2,71)
    rect(r,467-i,348,1,4,2,83)
    rect(r,128+i,10+i,1,1,4,120)
    rect(r,300-i,10+i,1,1,1,132)
  }
  rect(r,0,0,1,1,2,61)
  rect(r,479,351,1,1,2,62)
  rect(r,39,20,80,20,2,94)
  rect(r,52,28,50,4,1,136)
  const original=r.pixels.slice(),depth=samples(r).depth.slice()
  for(const [clip,jump] of [
    [[0,0,480,352],.025],[[3,3,474,348],Number.MAX_VALUE],
    [[127,10,175,4],0],[[480,351,0,1],0],
    [[52,29,1,1],1],[[52,29,1,1],1-2*Number.EPSILON],
    [[98,28,5,4],.125],[[479,351,1,1],0]
  ]){
    r.pixels.set(original)
    const count=depthOutline(r,{jump,clip}),expected=r.pixels.slice()
    if(clip[0]===52)assert.equal(count,jump===1?0:1)
    r.pixels.set(original)
    assert.equal(depthOutline(r,{jump,clip,rasterOnly:true}),count)
    assert.equal(Buffer.compare(r.pixels,expected),0)
  }
  assert.deepEqual(samples(r).depth,depth)
})

test('transparent draws, external writes and a nested call cannot poison 1x coverage',async()=>{
  const r=await fixture(),other=await fixture(),hole=4*(480*7+7)
  const start=()=>{
    r.begin()
    rect(r,5,5,5,5,2,70)
  }
  start()
  rect(r,7,7,1,1,1,0)
  assert.equal(depthOutline(r,{rasterOnly:true}),20)
  assert.equal(r.pixels[hole+1],0)
  start()
  r.pixels.fill(0,hole,hole+4) // outside the rasterizer, no header flag
  assert.equal(depthOutline(r),20)
  assert.equal(r.pixels[hole+1],0)
  start()
  other.begin()
  rect(other,0,0,1,1,1,95)
  const old=r.pixels
  assert.equal(depthOutline(r,{rasterOnly:true,get jump(){
    assert.equal(depthOutline(other,{rasterOnly:true,green:222}),1)
    r.memory.grow(1)
    return .04
  }}),16)
  assert.equal(old.byteLength,0)
  assert.equal(r.pixels[hole+1],70)
  assert.equal(other.pixels[1],222)
})

test('opaque coverage tracks changed indices at the same or a new address',async()=>{
  const r=await fixture(),b=r.memory.buffer
  const vertices=new Float32Array(b,4096,16)
  const mesh={vertices:4096,count:4,indices:8192,length:3}
  function render(desc,rasterOnly){
    r.begin()
    vertices.set([-.2,.2,-2,122, .2,.2,-2,122, .2,-.2,-2,122, -.2,-.2,-2,122])
    r.draw(desc,identity,256)
    depthOutline(r,{rasterOnly})
    r.finish()
    return r.pixels.slice()
  }
  let previous
  for(const [desc,tri] of [[mesh,[0,1,2]],[mesh,[0,2,3]],[{...mesh,indices:8200},[1,2,3]]]){
    new Uint16Array(b,desc.indices,3).set(tri)
    const pixels=render(desc,true)
    assert.deepEqual(pixels,render(desc,false))
    if(previous)assert.notEqual(Buffer.compare(previous,pixels),0)
    previous=pixels
  }
})
