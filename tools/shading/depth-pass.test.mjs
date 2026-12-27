import test from 'node:test'
import assert from 'node:assert/strict'
import {transform} from '../../lib/matrix.js'
import {RasterCache} from '../../lib/raster-cache.js'
import {createDepthPass,tubeBytes} from '../../lib/depth-pass.js'
import {createTubes} from '../../lib/tubes.js'
import {fixture,identity,samples} from './fixture.mjs'
import {staticMeshes} from '../../examples/stage-lab/static-batch.js'
import {hurdle} from '../../examples/stage-lab/hurdle.js'

function shot(r,scale){
  const {green,depth}=samples(r,scale)
  return [Buffer.from(r.pixels),Buffer.from(green),Buffer.from(new Uint8Array(depth.buffer,depth.byteOffset,depth.byteLength))]
}

const mesh={vertices:4096,count:4,indices:8192,length:6}
function fill(r,tone){
  new Float32Array(r.memory.buffer,mesh.vertices,16).set([
    -.65,-.45,0,tone,.65,-.45,0,tone,.65,.45,0,tone,-.65,.45,0,tone])
  new Uint16Array(r.memory.buffer,mesh.indices,6).set([0,1,2,0,2,3])
}

for(const scale of [1,2]){
  test('entire pass restores every plane after a move, light edit, crop, scale or camera change at '+scale+'x',async()=>{
    const r=await fixture(),pass=createDepthPass(r,{capacity:4}),cache=new RasterCache()
    assert.equal(pass.capacity,4)
    assert.throws(()=>{pass.capacity=8},TypeError)
    const f={serial:0,poseKey:new Float64Array([.8])}
    const s={camera:transform(0,0,-2),geometry:1,material:1,lighting:1,depthState:1,generation:1}
    const options={scale,focal:256,lighting:{ambient:.25,lights:[[0,0,1,.5],[0,4,3,.5]]},
      outline:{green:247,jump:.025,clip:[0,0,480,352]}}
    const draw=p=>{
      fill(r,80+10*s.material)
      p.draw(mesh,s.camera,options.focal)
      p.segment({vertices:12000,from:[-.8,-.15,-1],to:[1,.16,-3],green:153,width:.08},identity)
      const tubes=createTubes(1,options.focal,{depth:p,vertices:12000})
      tubes.path([-.55,.45,-2,.7,-.55,-2.25],identity,.1,202)
      tubes.draw()
    }
    const render=(fn=draw,owner=cache)=>pass.renderPose(owner,f,s,fn,options)
    for(const update of [
      ()=>{},()=>options.lighting.lights[0][0]=.75,()=>options.lighting.lights.reverse(),
      ()=>options.lighting.ambient=.36,()=>options.lighting.space='eye',
      ()=>options.outline.green=241,()=>options.outline.jump=.5,
      ()=>options.outline.clip[2]=240,()=>options.outline=false,()=>options.lighting=null,
      ()=>s.camera.splice(0,12,...transform(.12,.09,-2,.08,.11,-.04)),
      ()=>options.focal=227,()=>s.camera[0]+=1e-12,()=>s.geometry++,()=>s.material++,()=>s.lighting++,
      ()=>s.depthState++,()=>s.generation++,()=>f.poseKey[0]=.9,()=>f.serial+=4,
      ()=>options.scale=3-scale,()=>options.scale=scale,()=>r.memory.grow(1),()=>r.memory.grow(0)
    ]){
      update()
      const k=options.scale
      assert(!render().hit,String(update))
      const expected=shot(r,k)
      r.pixels.fill(13)
      samples(r,k).depth.fill(1)
      samples(r,k).green.fill(0)
      assert(render(assert.fail).hit)
      assert.deepEqual(shot(r,k),expected)
      assert(!render(draw,null).hit)
      assert.deepEqual(shot(r,k),expected)
    }
    f.from={}
    assert(!render().hit)
    assert.equal(cache.bytes,0)
    delete f.from
    assert(!render().hit)
    assert(render(assert.fail).hit)
    assert.equal(pass.stats().normalBytes,96)
    pass.dispose()
    pass.dispose()
    cache.dispose()
    assert.deepEqual(pass.stats(),{disposed:true,normalBytes:0})
    assert.throws(()=>render(),/Disposed/)
    assert.throws(()=>pass.draw(mesh,identity),/inside/)
  })

  test('the existing Stage static plan and a near tube share one native pass at '+scale+'x',async()=>{
    const r=await fixture(),pass=createDepthPass(r),options={scale,focal:300,outline:true}
    const matrix=transform(0,0,-2,.07,.1,.15)
    let previous
    for(const batch of [false,true]){
      const plan=staticMeshes(r,hurdle(),{start:4096,end:8192,batch})
      pass.renderPose(null,null,null,p=>{
        plan.draw(matrix,300)
        p.tube({vertices:8192,from:[-.7,0,-1],to:[.7,0,-3],green:221,width:.05},identity)
      },options)
      const data=shot(r,scale)
      assert(data[0].some(Boolean))
      if(previous)assert.deepEqual(data,previous)
      previous=data
    }
    assert.equal(tubeBytes,7520)
  })
}

test('guard dimensions, projection, nested calls and disposal before any cache can be committed',async()=>{
  const r=await fixture(),pass=createDepthPass(r)
  assert.equal(pass.capacity,0)
  const run=(opts,draw=assert.fail)=>pass.renderPose(null,null,null,draw,opts)
  const data=new Uint8Array(r.memory.buffer),before=data.slice()
  for(const opts of [{width:960},{height:351},{width:'480'},{scale:0},{scale:3},{scale:null},
    {focal:NaN},{focal:-1},{focal:1e42},{lighting:{ambient:.4,lights:[]}}])
    assert.throws(()=>run(opts),RangeError)
  assert.deepEqual(data,before)
  assert.throws(()=>run({focal:250},p=>p.draw(mesh,identity,251)),/mismatch/)
  assert.throws(()=>run({},p=>p.dispose()),/Active/)
  assert.throws(()=>run({},()=>run({})),/Nested/)
  assert.throws(()=>run({},()=>Promise.resolve()),/Synchronous/)
  assert.equal(r.scale,0)
  assert.equal(pass.stats().disposed,false)
  assert.throws(()=>pass.tube({},identity),/inside/)
  assert.throws(()=>pass.segment({},identity),/inside/)
  assert(!run({},()=>{}).hit)
})
