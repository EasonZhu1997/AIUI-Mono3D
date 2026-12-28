import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadMono3D,pixelBytes,workBytes} from '../lib/mono3d.js'
import {RasterCache} from '../lib/raster-cache.js'
import {transform} from '../lib/matrix.js'
import {createSpatialLayer} from '../lib/spatial.js'
import {SceneCamera} from '../lib/camera.js'

async function renderer(){
  const memory=new WebAssembly.Memory({initial:70,maximum:72})
  const bytes=readFileSync(new URL('../assets/mono3d.wasm',import.meta.url))
  const scratch=65536
  return loadMono3D(bytes,memory,scratch,scratch+workBytes(2))
}
const frame={serial:0,poseKey:Uint8Array.of(42)}
const state={camera:[0,1,2],geometry:1,material:1,lighting:1,depthState:1,generation:1}
function triangle(r){
  const heap=r.memory.buffer
  new Uint16Array(heap,8192,3).set([0,1,2])
  new Float32Array(heap,4096,12).set([-.5,-.25,-2,211,.5,-.25,-2,211,0,.35,-2,211])
  r.draw({vertices:4096,indices:8192,count:3,length:3},transform(),500)
}
const depth=(r,scale)=>Buffer.from(r.memory.buffer,r.scratch,pixelBytes*scale*scale)
function reference(r,scale){
  r.begin(scale)
  triangle(r)
  r.finish()
  const rgba=Buffer.from(r.pixels),z=Buffer.from(depth(r,scale))
  assert(rgba.some(Boolean)&&z.some(Boolean))
  return ()=>{assert(rgba.equals(r.pixels));assert(z.equals(depth(r,scale)))}
}

test('default 2x evicts a populated 1x cache on every transition without heap replacement',async()=>{
  const r=await renderer(),cache=new RasterCache(),heap=r.memory.buffer
  const check1=reference(r,1),check2=reference(r,2)
  for(let cycle=1;cycle<=3;cycle++){
    assert(!r.renderPose(cache,frame,state,triangle).hit)
    check1()
    assert(cache.bytes>0)
    assert(r.renderPose(cache,frame,state,assert.fail).hit)
    check1()
    const before=cache.bytes
    assert(!r.renderPose(cache,frame,state,assert.fail,{scale:2,warm:true}))
    assert.equal(cache.bytes,before)
    assert(!r.renderPose(cache,frame,state,triangle,{scale:2}).hit)
    check2()
    assert.equal(cache.bytes,0)
    assert.equal(cache.hits,cycle)
    assert.equal(cache.misses,cycle)
    assert(r.memory.buffer===heap)
  }
})

test('the default scale2 counter records one clear per bypass and no clears for warm probes',async()=>{
  const r=await renderer(),cache=new RasterCache()
  for(let i=0;i<3;i++){
    r.renderPose(cache,frame,state,triangle)
    assert(!r.renderPose(cache,frame,state,assert.fail,{scale:2,warm:true}))
    assert.equal(cache.scale2Clears,i)
    r.renderPose(cache,frame,state,triangle,{scale:2})
    assert.equal(cache.scale2Clears,i+1)
  }
})

test('explicit 2x samples remain distinct from 1x on a stable heap and restore a damaged output',async()=>{
  const r=await renderer(),cache=new RasterCache(),heap=r.memory.buffer
  const verify=[null,reference(r,1),reference(r,2)]
  for(const scale of [1,2,1,2]){
    const options={scale,cacheSamples:true}
    assert(!r.renderPose(cache,frame,state,triangle,options).hit)
    verify[scale]()
    assert(cache.bytes>0)
    r.pixels.fill(7);depth(r,scale).fill(13)
    assert(r.renderPose(cache,frame,state,assert.fail,options).hit)
    verify[scale]()
  }
  assert.deepEqual([cache.hits,cache.misses,cache.scale2Clears],[4,4,0])
  assert(r.memory.buffer===heap)
})

test('grow before begin replaces the detached view without touching the original output offset',async()=>{
  const r=await renderer(),offset=r.pixels.byteOffset
  const check=reference(r,1)
  for(const pages of [0,1]){
    const old=r.pixels
    r.memory.grow(pages)
    assert.equal(old.byteLength,0)
    r.begin()
    assert(r.pixels.buffer===r.memory.buffer)
    assert.equal(r.pixels.byteOffset,offset)
    triangle(r)
    r.finish()
    check()
  }
})

test('pressure and resume preserve the snapshot and two-tile budget restrictions',()=>{
  const tileBytes=200*256*4
  for(const mode of ['missing','one','two']){
    let allocations=0,shown=0
    const screen={save(){},restore(){},clearRect(){},transform(){},setTransform(){},
      fillRect(){},drawImage(){},flush(){shown++}}
    if(mode!=='missing')screen.createPattern=()=>({})
    const layer=createSpatialLayer(screen,{x:20,y:20,width:200,height:256},{
      limitBytes:tileBytes*(mode==='one'?1:2),
      view:()=>transform(0,0,0,0,.12),
      surface(){
        allocations++
        return {getContext:()=>({putImageData(){},flush(){}})}
      }
    })
    const allowed=mode==='two'
    assert.equal(layer.canPrepare,allowed)
    layer.upload({});layer.compose()
    layer.prepare({},5)
    layer.pressure()
    assert(!layer.canPrepare&&!layer.use(5))
    assert.equal(layer.stats().bytes,0)
    assert(layer.resume())
    assert.equal(layer.canPrepare,allowed)
    assert(!layer.use(5))
    layer.prepare({},6)
    assert.equal(layer.use(6),allowed)
    if(!allowed)layer.upload({})
    layer.compose()
    assert.equal(shown,2)
    assert.equal(allocations,allowed?3:1)
    assert(layer.stats().peak<=layer.stats().limit)
    layer.dispose()
    assert(!layer.resume())
  }
})

test('missing or denied orientation remains unavailable without constructing on mount',()=>{
  for(const denied of [false,true]){
    let calls=0
    const c=new SceneCamera({clock:()=>42,sensor(){
      calls++
      if(denied)throw Error('denied')
      return null
    }})
    c.setMode('head')
    assert.equal(calls,0)
    c.show()
    assert.equal(calls,1)
    assert.equal(c.view().state,'unavailable')
    c.setMode('fixed')
    assert.equal(c.view().state,'fixed')
    c.dispose()
  }
})
