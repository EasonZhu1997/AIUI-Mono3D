import test from 'node:test'
import assert from 'node:assert/strict'
import {createMeshStage} from 'aiui-mono3d/stage/mesh'
import {createDepthPass} from 'aiui-mono3d/depth-pass'
import {pixelBytes,workBytes} from '../lib/mono3d.js'
import {transform} from '../lib/matrix.js'
import {fixture} from './shading/fixture.mjs'
import {transferStage,view} from './raster-transfer-fixtures.mjs'

const arena={start:4096,end:65536}
function sheet(tone,tilt=0,z=0){
  return {vertices:new Float32Array([-1,-1,z-tilt,tone,1,-1,z+tilt,tone,0,1,z,tone]),
    indices:new Uint16Array([0,1,2])}
}
function actor(mesh,sample){
  return {mesh:{...mesh,slots:new Uint8Array(3)},track:{fps:40,count:32,sample}}
}
const camera=()=>({matrix:transform(0,0,-3),focal:280})
const pose=x=>{const p=new Float32Array(336);p.set(transform(x));return p}

// Compare a separate, unbatched owner on every submission. Keep the 1x
// count, transparent flag and palette in the comparison. At 2x include
// *all* unresolved samples, not only the final RGBA.
async function pair(t,scale,options,prefixCache,depth=false){
  async function open(cached){
    const renderer=await fixture(),ctx=transferStage()
    const pass=depth?createDepthPass(renderer,{capacity:64}):renderer
    const stage=createMeshStage(ctx,{renderer,pass,...arena,...options,scale,
      ...cached&&{batch:true,prefixCache}})
    t.after(()=>{stage.dispose();if(depth)pass.dispose()})
    const planes=Buffer.from(renderer.memory.buffer,renderer.scratch,scale===2?workBytes(2):pixelBytes+1088)
    let lit
    const finish=renderer.finish.bind(renderer)
    renderer.finish=()=>lit=finish()
    return {renderer,ctx,stage,planes,lit:()=>lit}
  }
  const stock=await open(false),next=await open(true)
  function check(i){
    const frame={elapsedMs:25*i}
    assert(stock.stage.draw(frame))
    // A different owner can have overwritten any of these bytes.
    next.planes.fill(231,0,scale===2?workBytes(2):pixelBytes)
    next.renderer.pixels.fill(182)
    assert(next.stage.draw(frame))
    assert(view(stock.ctx.pixels).equals(view(next.ctx.pixels)),'upload '+i)
    assert(view(stock.renderer.pixels).equals(view(next.renderer.pixels)),'RGBA '+i)
    assert(stock.planes.equals(next.planes),'working planes '+i)
    assert.equal(next.lit(),stock.lit())
    assert.deepEqual(next.stage.stats().rows,stock.stage.stats().rows)
    assert.deepEqual(next.ctx.traffic,stock.ctx.traffic)
    return next.stage.stats().prefix
  }
  return {check,...next}
}

for(const scale of [1,2]){
  test('first layers, crossing depth, ties, holes and alternating suffixes '+scale+'x',async t=>{
    const layers=[{mesh:sheet(180,.75)},{mesh:sheet(80,-.75)},
      actor(sheet(230,0,.5),row=>pose(row%2?1.8:-1.8)),{mesh:sheet(95,0,-.8)}]
    const {check,stage,ctx}=await pair(t,scale,{camera:camera(),layers},{layers:2})
    for(let i=0;i<10;i++){
      const stats=check(i)
      assert.equal(stats.hits,Math.max(0,i-2))
      assert.equal(ctx.pixels[4*(176*480+218)+1],80)
      assert.equal(ctx.pixels[4*(176*480+261)+1],180)
    }
    const {batch,prefix}=stage.stats()
    assert.equal(batch.splits.prefix,1)
    assert.equal(batch.draws,13) // two merged runs, then just the suffix
    assert.equal(prefix.restoredBytes,7*prefix.savedBytes)
    assert(prefix.bytes<2*pixelBytes)
    assert.equal(ctx.traffic.putBytes,10*pixelBytes)
    for(const tone of [0,41]){
      const tied=[{mesh:sheet(tone)},{mesh:sheet(255)},
        actor(sheet(120,0,.1),row=>pose(row%2?0:2))]
      const twin=await pair(t,scale,{layers:tied,camera:camera()},{layers:1})
      for(let i=0;i<6;i++){
        twin.check(i)
        assert.equal(twin.ctx.pixels[4*(176*480+240)+1],i%2?120:tone)
      }
      assert.equal(twin.stage.stats().prefix.hits,3)
    }
  })

  test('pose bytes, projection and active light snapshot invalidate independently of row identity '+scale+'x',async t=>{
    const c=camera(),first=pose(0),scratch=pose(0)
    const lighting={space:'eye',ambient:.23,lights:[[0,0,1,.4],[1,.15,.9,.31]]}
    const outline={green:201,clip:[0,0,480,352]}
    const layers=[actor(sheet(185,.25),()=>{scratch.set(first);return scratch}),
      actor(sheet(73,-.25),row=>{scratch.set(pose(row%3*.1));return scratch})]
    const {check,stage,ctx}=await pair(t,scale,{camera:c,lighting,outline,layers},{layers:1},true)
    for(let i=0;i<4;i++)check(i)
    let hits=1
    for(const change of [
      ()=>first[3]=-.24,()=>first[335]=-0,
      ()=>c.matrix[3]=.14,()=>c.focal+=11,
      ()=>lighting.lights[0][0]=.81,()=>lighting.lights.reverse(),
      ()=>lighting.ambient=.4,()=>lighting.space='model'
    ]){
      change()
      for(let i=0;i<3;i++)assert.equal(check(i).hits,hits)
      assert.equal(check(3).hits,++hits)
    }
    const before=Buffer.from(ctx.pixels)
    outline.green=249
    outline.clip[2]=230
    assert.equal(check(3).hits,++hits)
    assert(!view(ctx.pixels).equals(before))
    assert.equal(stage.stats().prefix.evictions,8)
    first[20]=NaN
    assert.throws(()=>stage.draw({elapsedMs:0}),/pose/)
    first[20]=0
    lighting.lights[0][0]=NaN
    assert.throws(()=>stage.draw({elapsedMs:0}),/directional light/)
    assert.equal(stage.stats().prefix.hits,hits)
  })

  test('bounded admission, no snapshot on a moving camera, eviction and permanent pressure fallback '+scale+'x',async t=>{
    const c=camera(),opts={camera:c,layers:[{mesh:sheet(180)},{mesh:sheet(230,.42)}]}
    for(const maxBytes of [0,4096]){
      const {check,stage}=await pair(t,scale,opts,{layers:1,maxBytes})
      for(let i=0;i<7;i++)check(i)
      const {prefix,batch}=stage.stats()
      assert.equal(prefix.hits+prefix.saves,0)
      assert(prefix.budgetSkips>0&&prefix.peak<=maxBytes)
      assert.equal(batch.draws,maxBytes===0?7:14)
    }
    const {check,stage,renderer}=await pair(t,scale,opts,{layers:1})
    for(let i=0;i<8;i++){
      c.matrix[3]=i*.01
      assert.equal(check(i).saves,0)
    }
    for(let i=0;i<3;i++)check(i)
    assert.equal(stage.stats().prefix.hits,1)
    stage.pressure()
    assert.equal(stage.stats().prefix.bytes,0)
    for(let i=0;i<5;i++)assert(stage.draw({elapsedMs:25*i}))
    assert.equal(stage.stats().prefix.hits,1)
    renderer.memory.grow(0)
    assert.throws(()=>stage.draw({elapsedMs:0}),/original live pass/)
    stage.dispose()
    assert.equal(stage.stats().prefix.bytes,0)
  })
}

test('only a known empty pass can restore a prefix, invalid options fail before begin',async()=>{
  const renderer=await fixture(),ctx=transferStage()
  const options={renderer,camera:camera(),...arena,layers:[{mesh:sheet(100)}]}
  for(const prefixCache of [null,{},true,{layers:0},{layers:2},{layers:1,maxBytes:-1},{layers:1,skip:true}]){
    assert.throws(()=>createMeshStage(ctx,{...options,prefixCache}),/prefix cache/)
  }
  assert.equal(ctx.traffic.puts,0)
  const pass={renderPose:renderer.renderPose.bind(renderer)}
  const stage=createMeshStage(ctx,{...options,pass,prefixCache:{layers:1}})
  for(let i=0;i<5;i++)assert(stage.draw({elapsedMs:i}))
  assert.equal(stage.stats().prefix.blocked,'pass')
  assert.equal(stage.stats().batch.draws,5)
  stage.dispose()
})

test('extreme projections keep the stock split and a hot prefix cannot hide an expired arena',async t=>{
  const far=sheet(180)
  for(let k=0;k<12;k+=4)far.vertices[k]+=1e8
  far.vertices[4]=2e8
  const c=camera(),layers=[{mesh:far},{mesh:sheet(55)},{mesh:sheet(144,.8)}]
  const {check,renderer,stage,ctx}=await pair(t,1,{layers,camera:c},{layers:2})
  for(let i=0;i<5;i++)check(i)
  assert.equal(stage.stats().batch.projectionFallbacks,5)
  assert.equal(stage.stats().prefix.hits,2)
  renderer.memory.grow(0)
  assert.throws(()=>stage.draw({elapsedMs:0}),/original live pass/)
  assert.equal(ctx.traffic.puts,5)
})

test('reentrant pressure during sampling drops the snapshot and cancels publication',async()=>{
  const renderer=await fixture(),ctx=transferStage()
  let release=false
  const layers=[{mesh:sheet(80)},actor(sheet(210,-.3),row=>{
    if(release)stage.pressure()
    return pose(row*.1)
  })]
  const stage=createMeshStage(ctx,{...arena,renderer,layers,camera:camera(),prefixCache:{layers:1}})
  for(let i=0;i<5;i++)assert(stage.draw({elapsedMs:i*25}))
  assert.equal(stage.stats().prefix.hits,2)
  release=true
  assert.equal(stage.draw({elapsedMs:125}),false)
  assert.equal(stage.stats().prefix.bytes,0)
  assert.equal(ctx.traffic.flushes,5)
  release=false
  assert(stage.draw({elapsedMs:150}))
  assert.equal(stage.stats().prefix.hits,2)
  assert.equal(ctx.traffic.flushes,6)
  stage.dispose()
})

test('a failed optional snapshot still paints the current suffix and does not retry until rebuilt',async t=>{
  const layers=[{mesh:sheet(70,.4)},{mesh:sheet(240,-.4)}]
  const {check,renderer,stage}=await pair(t,1,{camera:camera(),layers},{layers:1})
  check(0)
  check(1)
  const slice=Uint32Array.prototype.subarray
  let failures=0
  t.mock.method(Uint32Array.prototype,'subarray',function(...args){
    if(this.buffer===renderer.memory.buffer){
      failures++
      throw RangeError('insufficient memory')
    }
    return slice.apply(this,args)
  })
  for(let i=2;i<7;i++)assert.equal(check(i).blocked,'allocation')
  assert.equal(failures,1)
  assert.equal(stage.stats().prefix.bytes,0)
  assert.equal(stage.stats().batch.draws,14)
})
