import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {loadMono3D,pixelBytes,workBytes} from '../lib/mono3d.js'
import {createMeshStage,createMeshBatch,characterMesh} from '../lib/stage-mesh.js'
import {transform} from '../lib/matrix.js'
import {createPlayback} from '../lib/playback.js'
import {groups} from '../examples/characters/misa-eye-v3/model.mjs'
import {trainingPair} from '../examples/stage-mesh/scene.js'
import {eyeWorldPoses} from './character-lod-preview.mjs'
import {plane,Clock} from './playback-fixtures.mjs'

const module=new WebAssembly.Module(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url)))
const start=4096,end=65536,arena={start,end},merged={...arena,batch:true}
const camera={matrix:transform(0,0,-3),focal:280}
const motion=i=>{const b=eyeWorldPoses(i);return new Float32Array(b.buffer,b.byteOffset,b.length/4)}
const hello=motion(0),jog=motion(900)

async function fixture(scratch=end){
  const out=scratch+workBytes(2),pages=Math.ceil((out+pixelBytes)/65536)
  return loadMono3D(module,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
}

function sheet(g,z=0,tilt=0,x=0){
  return {vertices:new Float32Array([x-1,-1,z-tilt,g,x+1,-1,z+tilt,g,x,1,z,g]),
    indices:new Uint16Array([0,1,2])}
}

function shot(r,scale){
  // At 2x compare the intensity plane as well as all four inverse depths.
  const bytes=scale===1?pixelBytes:workBytes(scale)
  return Buffer.concat([r.pixels,new Uint8Array(r.memory.buffer,r.scratch,bytes)])
}
function reference(r,entries,scale,matrix=camera.matrix){
  // No planner, no shared input stream, no index rebasing.
  r.begin(scale)
  for(const {mesh,material,matrix:local} of entries){
    const {vertices,indices,solid}=mesh
    const copy=vertices.slice()
    if(material)for(let i=3;i<copy.length;i+=4)copy[i]=material[copy[i]]
    new Float32Array(r.memory.buffer,start,copy.length).set(copy)
    new Uint16Array(r.memory.buffer,start+copy.byteLength,indices.length).set(indices)
    r.draw({vertices:start,indices:start+copy.byteLength,count:copy.length/4,
      length:indices.length,solid},local??matrix,camera.focal)
  }
  r.finish()
  return shot(r,scale)
}
function render(r,group,scale,matrix=camera.matrix,poses){
  r.renderPose(null,null,null,pass=>group.draw(matrix,camera.focal,pass,poses),{scale})
  return shot(r,scale)
}

for(const scale of [1,2]){
  test('intersections, order, near plane and frustum at '+scale+'x',async()=>{
    const r=await fixture()
    const first=sheet(180,0,.75),second=sheet(80,0,-.75)
    for(const pair of [[first,second],[second,first],[sheet(50),sheet(190)],[sheet(190),sheet(50)],
        [sheet(70,0,0,-14),sheet(215)],[sheet(155,2.9,.2),sheet(95)],
        [sheet(210,.2),sheet(70)],[sheet(70),sheet(210,.2)]]){
      const entries=pair.map(mesh=>({mesh}))
      const plan=createMeshBatch(r,entries,merged)
      for(const m of [camera.matrix,transform(.7,.1,-2.4,.03,.52,-.1),transform(-9,0,-3)]){
        const expected=reference(r,entries,scale,m)
        assert(render(r,plan,scale,m).equals(expected))
      }
      assert.equal(plan.stats().draws,3)
      render(r,plan,scale)
      const green=x=>r.pixels[4*(176*480+x)+1]
      if(pair.includes(first)){
        assert.equal(green(218),80)
        assert.equal(green(261),180)
      }else if(pair[0].vertices[3]===50||pair[0].vertices[3]===190){
        assert.equal(green(240),pair[0].vertices[3])
      }
      plan.dispose()
    }
  })

  test('real shared rig, independent actions and moving camera match unbatched planes at '+scale+'x',async()=>{
    const r=await fixture(),ctx=plane()
    const calls={begin:0,draw:0,finish:0}
    for(const key of Object.keys(calls)){
      const original=r[key].bind(r)
      r[key]=(...args)=>{calls[key]++;return original(...args)}
    }
    const scene=trainingPair(groups,hello,jog,{distance:.08})
    scene.layers[1].offsetMs=1000/60*35
    const opts={...arena,...scene,renderer:r,scale}
    const plain=createMeshStage(ctx,opts),batch=createMeshStage(ctx,{...opts,batch:true})
    const bytes=characterMesh(groups)
    assert.equal(bytes.indices.length,3000)
    assert.equal(bytes.vertices.length,869*4)
    let before
    for(const [i,angle] of [0,.7,-.7,Math.PI/2,Math.PI,.25].entries()){
      scene.camera.matrix=transform(0,-1,-5.6,0,angle)
      const frame={elapsedMs:i*1000/60}
      assert(plain.draw(frame))
      const truth=shot(r,scale)
      assert(batch.draw(frame))
      assert(shot(r,scale).equals(truth))
      assert(Buffer.from(ctx.bytes.buffer).equals(r.pixels))
      assert.deepEqual(batch.stats().rows,[i,35+i])
      assert(ctx.bytes.some(Boolean))
      if(before)assert(!truth.equals(before))
      before=truth
    }
    const stats=batch.stats()
    assert.equal(stats.batch.draws,6)
    assert.equal(stats.batch.shared,1)
    assert.equal(stats.batch.materials,1)
    assert.equal(plain.stats().batch.draws,12)
    assert.deepEqual(calls,{begin:12,draw:18,finish:12})
    assert.equal(ctx.flushes,12)
    batch.pressure()
    assert.equal(batch.stats().batch.indexBytes,0)
    assert.equal(batch.stats().poseBytes,0)
    assert.equal(batch.stats().imageBytes,0)
    assert.equal(batch.stats().batch.drops,1)
    assert(batch.draw({elapsedMs:5*1000/60}))
    assert(shot(r,scale).equals(before))
    assert.equal(batch.stats().batch.draws,8)
    batch.dispose()
    plain.dispose()
    assert.equal(batch.stats().wasmBytes,0)
  })
}

test('compact rig slots 26 and 27 match independently placed and shaded world triangles',async()=>{
  const r=await fixture()
  // Local half-width and half-height are 0.25. Backward normals give
  // exactly the ambient term for both a quarter turn and the identity.
  const raw=[-4000,0,-4000,0,0,-16384,4000,0,-4000,0,0,-16384,0,0,4000,0,0,-16384]
  const mesh=characterMesh([[26,100,raw,[0,1,2]],[27,200,raw,[0,1,2]]])
  const poses=[],expected=[]
  for(const [y,z] of [[-.5,0],[.5,.25]]){
    const pose=new Float32Array(336)
    pose.set([0,-1,0,-.5,1,0,0,y,0,0,1,z],26*12)
    pose.set([1,0,0,.5,0,1,0,y,0,0,1,z],27*12)
    poses.push(pose)
    expected.push({mesh:{indices:new Uint16Array([0,1,2,3,4,5]),vertices:new Float32Array([
      -.25,y-.25,z,49, -.25,y+.25,z,49, -.75,y,z,49,
       .25,y-.25,z,98,  .75,y-.25,z,98,  .5,y+.25,z,98
    ])}})
  }
  const group=createMeshBatch(r,[{mesh},{mesh}],merged)
  for(const scale of [1,2]){
    const known=reference(r,expected,scale)
    assert(render(r,group,scale,camera.matrix,poses).equals(known))
  }
  group.dispose()
})

test('material, matrix, solid-prefix and arena limits stream in order, preserving independent projection',async()=>{
  const r=await fixture()
  const material=Uint8Array.from({length:256},(_,i)=>i===60?123:i)
  const mesh=sheet(60,.1)
  for(const [reason,second] of [['material',{mesh,material}],['solid',{mesh:{...mesh,solid:3}}],
      ['matrix',{mesh,matrix:transform(0,0,-2.97)}],['budget',{mesh}]]){
    const entries=[{mesh:sheet(90)},second]
    const plan=createMeshBatch(r,entries,{...merged,maxBatchBytes:reason==='budget'?0:end-start})
    assert.equal(plan.stats().splits[reason],1)
    assert.equal(plan.stats().drawsPerFrame,2)
    assert(render(r,plan,1).equals(reference(r,entries,1)))
    if(reason==='material')assert.equal(r.pixels[4*(176*480+240)+1],123)
  }
  const entries=[{mesh},{mesh}]
  const tiny=createMeshBatch(r,entries,{...merged,end:start+54})
  assert.equal(tiny.stats().splits.budget,1)
  assert(render(r,tiny,1).equals(reference(r,entries,1)))
  const independent=reference(r,[{mesh,matrix:transform(0,0,-2.97)}],1)
  const baked=reference(r,[{mesh:sheet(60,.13)}],1)
  assert.notEqual(independent.readFloatLE(pixelBytes+4*(176*480+240)),baked.readFloatLE(pixelBytes+4*(176*480+240)))
})

test('index rebasing stops at 65536 vertices',async()=>{
  const r=await fixture(2*1024*1024)
  const huge=sheet(21)
  const positions=new Float32Array(65536*4)
  positions.set(huge.vertices)
  const entries=[{mesh:{...huge,vertices:positions}},{mesh:sheet(50,.5)}]
  const plan=createMeshBatch(r,entries,{...merged,end:r.scratch})
  assert.equal(plan.stats().splits.indices,1)
  assert(render(r,plan,1).equals(reference(r,entries,1)))
})

test('merged index storage counts across runs and release retains no merged index bytes',async()=>{
  const r=await fixture()
  const mesh=sheet(20),palette=Uint8Array.from({length:256},(_,i)=>i+1&255)
  palette[0]=0
  const entries=[{mesh},{mesh},{mesh,material:palette},{mesh,material:palette}]
  const plan=createMeshBatch(r,entries,{...merged,maxBatchBytes:120})
  const stats=plan.stats()
  assert.equal(stats.drawsPerFrame,3)
  assert.equal(stats.workBytes+stats.indexBytes,120)
  assert.equal(stats.splits.material,1)
  assert.equal(stats.splits.budget,1)
  assert(render(r,plan,1).equals(reference(r,entries,1)))
  assert(plan.pressure())
  assert.equal(plan.stats().indexBytes,0)
  assert(render(r,plan,1).equals(reference(r,entries,1)))
  plan.dispose()
  assert.equal(plan.stats().sourceBytes+plan.stats().workBytes,0)
})

test('a bound canvas owns flush even when it explicitly disables submission',async()=>{
  const renderer=await fixture(),ctx=plane()
  let bound=0
  for(const submit of [()=>bound++,null]){
    const host={bindContext:()=>({submit})}
    const stage=createMeshStage(ctx,{renderer,camera,...arena,host,layers:[{mesh:sheet(200)}]})
    assert(stage.draw({elapsedMs:0}))
    assert.equal(stage.stats().puts,1)
    stage.dispose()
  }
  assert.equal(bound,1)
  assert.equal(ctx.flushes,0)
})

test('an extreme off-screen mesh must keep its own outcode to avoid a Wasm i32 trap',async()=>{
  const r=await fixture(),far=sheet(100,0,0,1e8)
  far.vertices[4]=2e8
  const entries=[{mesh:far},{mesh:sheet(190)}]
  const plan=createMeshBatch(r,entries,merged)
  assert(render(r,plan,1).equals(reference(r,entries,1)))
  assert.equal(plan.stats().draws,2)
  assert.equal(plan.stats().projectionFallbacks,1)
})

test('mixed cameras, crops and ABI 1 pixels delegate a complete frame before touching the renderer',async()=>{
  const renderer=await fixture(),ctx=plane(),base={mesh:sheet(50)}
  renderer.begin=assert.fail
  for(const [reason,other] of [['camera',{...base,camera:{...camera}}],['camera',{...base,focal:500}],
      ['screen-layer',{...base,crop:{x:0,y:0,width:240,height:352}}],['pixel-layer',{actor:{frame:assert.fail}}],
      ['pixel-layer',{asset:'original',clip:'jog'}],['pixel-layer',{mesh:{abi:1}}],
      ['material',{...base,material:'other'}],['arena',{mesh:{...sheet(20),vertices:new Float32Array(20000)}}]]){
    const opts={renderer,...merged,camera,layers:[base,other]}
    assert.throws(()=>createMeshStage(ctx,opts),/fallback/)
    const previous={draw(){}}
    assert.equal(createMeshStage(ctx,{...opts,fallback:r=>{assert.equal(r,reason);return previous}}),previous)
  }
  assert.equal(ctx.flushes,0)
})

test('pose buffers are copied before another layer reuses the same decoder scratch',async()=>{
  const renderer=await fixture(),ctx=plane(),host=new Clock()
  const mesh={...sheet(200),slots:new Uint8Array(3)},scratch=new Float32Array(336)
  const track={count:150,fps:60,sample(row){scratch.set(transform(row===0?-.94:.94));return scratch}}
  const stage=createMeshStage(ctx,{renderer,...merged,camera,layers:[{mesh,track},{mesh,track,offsetMs:100}]})
  const errors=[]
  const loop=createPlayback({host,hz:40,continuous:true,draw:stage.draw,onError:(e,d)=>errors.push([e.message,d.phase])})
  loop.play({fps:60,count:150})
  for(const x of [150,330])assert.equal(ctx.bytes[(176*480+x)*4+1],200)
  const flush=ctx.flush.bind(ctx)
  ctx.flush=()=>{ctx.flush=flush;throw Error('lost upload')}
  host.wake(25)
  assert.equal(stage.stats().frames,1)
  host.wake(50)
  assert.deepEqual(stage.stats().rows,[3,9])
  assert.deepEqual(errors,[['lost upload','draw']])
  assert.equal(loop.stats().submissions,2)
  loop.dispose()
  stage.dispose()
})

test('reentrant release cancels upload/flush and stale frame accounting',async()=>{
  const renderer=await fixture()
  for(const point of ['sample','createImageData','putImageData','flush']){
    const ctx=plane()
    let stage
    const track={count:1,fps:60,sample(){
      if(point==='sample')stage.dispose()
      return hello.subarray(0,336)
    }}
    const mesh={...sheet(200),slots:new Uint8Array(3)}
    const call=ctx[point]?.bind(ctx)
    ctx[point]=(...args)=>{stage.dispose();return call(...args)}
    stage=createMeshStage(ctx,{renderer,camera,...merged,layers:[{mesh,track}]})
    assert.equal(stage.draw({elapsedMs:0}),false)
    assert.equal(stage.stats().frames,0)
    assert.equal(stage.stats().poseBytes,0)
    assert.equal(stage.stats().imageBytes,0)
    assert.equal(ctx.flushes,point==='flush'?1:0)
    assert.equal(stage.draw({elapsedMs:0}),false)
    stage.dispose()
  }
})

test('rejects invalid or aliased geometry, non-finite motion, nested calls and detached plans',async()=>{
  const r=await fixture(),mesh=sheet(80)
  const arenaView=new Uint8Array(r.memory.buffer,start,end-start)
  arenaView.fill(91)
  for(const bad of [{solid:1},{indices:new Uint16Array([0,1,3])},{vertices:new Float32Array(r.memory.buffer,start,12)},
      {slots:new Uint8Array([1,2,28])},{vertices:sheet(256).vertices},{vertices:sheet(12,NaN).vertices},
      {abi:1},{camera},{crop:{}}]){
    assert.throws(()=>createMeshBatch(r,[{mesh},{mesh:{...mesh,...bad}}],merged))
  }
  assert(arenaView.every(x=>x===91))
  const live=createMeshBatch(r,[{mesh:{...mesh,slots:new Uint8Array(3)}}],merged)
  assert.throws(()=>render(r,live,1,camera.matrix,[new Float32Array(336).fill(NaN)]),/pose/)
  const group=createMeshBatch(r,[{mesh},{mesh}],merged)
  const expected=reference(r,[{mesh}],1)
  mesh.vertices.fill(NaN)
  mesh.indices.fill(65535)
  assert(render(r,group,1).equals(expected))
  r.renderPose(null,null,null,()=>{
    assert.throws(()=>group.draw(camera.matrix,280,{draw:()=>group.draw(camera.matrix,280)}),/Nested/)
    assert.throws(()=>group.draw(camera.matrix,280,{draw:group.dispose}),/Released/)
  })
  r.memory.grow(0)
  assert.throws(()=>render(r,live,1),/original/)
  assert.equal(r.scale,0)
})
