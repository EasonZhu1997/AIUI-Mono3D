import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {loadMono3D,workBytes,pixelBytes,focalFor} from '../lib/mono3d.js'
import {transform} from '../lib/matrix.js'
import {staticMeshes} from '../examples/stage-lab/static-batch.js'
import {hurdle} from '../examples/stage-lab/hurdle.js'

const kernel=new WebAssembly.Module(readFileSync(new URL('../assets/mono3d.wasm',import.meta.url)))
const scratch=65536,out=scratch+workBytes(1),lens=focalFor(),view=transform(0,0,-3)
const area={start:4096,end:8192},merged={...area,batch:true}
async function fixture(){
  const pages=Math.ceil((out+pixelBytes)/65536)
  return loadMono3D(kernel,new WebAssembly.Memory({initial:pages,maximum:pages}),scratch,out)
}
function frame(r,draw){
  r.begin()
  draw()
  const visible=r.finish()
  return {visible,rgba:Buffer.from(r.pixels),
    depth:Buffer.from(new Uint8Array(r.memory.buffer,scratch,pixelBytes))}
}
// Deliberately use one scratch vertex slab for independent native draws.
// The reference does not use the planner or its index rebasing.
function reference(r,parts,matrix){
  return frame(r,()=>{
    for(const {vertices,indices,offset=[0,0,0],solid=0} of parts){
      const copy=vertices.slice()
      for(let i=0;i<copy.length;i++)if(i%4!==3)copy[i]+=offset[i%4]
      new Float32Array(r.memory.buffer,12288,copy.length).set(copy)
      new Uint16Array(r.memory.buffer,16384,indices.length).set(indices)
      r.draw({vertices:12288,count:copy.length/4,indices:16384,solid,length:indices.length},matrix,lens)
    }
  })
}
function same(a,b){
  assert(a.rgba.equals(b.rgba),'RGBA mismatch')
  assert(a.depth.equals(b.depth),'depth mismatch')
  assert.equal(a.visible,b.visible)
  assert(a.visible>0)
}

test('five training-hurdle meshes share one draw with separate writable positions',async t=>{
  const r=await fixture(),parts=hurdle()
  assert.equal(parts[0].vertices,parts[1].vertices)
  const solo=staticMeshes(r,parts,{start:8192,end:12288})
  const group=staticMeshes(r,parts,merged)
  assert.equal(solo.draws,5)
  assert.equal(group.draws,1)
  assert.equal(group.bytes,1000)
  let calls=0
  const native=r.draw.bind(r)
  r.draw=(...args)=>{calls++;native(...args)}
  const copy=structuredClone(parts)
  for(const matrix of [view,transform(.03,0,-3,.24,.4,.1),view]){
    const control=reference(r,copy,matrix)
    calls=0
    same(control,frame(r,()=>solo.draw(matrix,lens)))
    assert.equal(calls,5)
    calls=0
    same(control,frame(r,()=>group.draw(matrix,lens)))
    assert.equal(calls,1)
  }
  assert.deepEqual(parts,copy)
  parts[0].vertices.fill(NaN)
  parts[1].indices.fill(65535)
  same(reference(r,copy,view),frame(r,()=>group.draw(view,lens)))
  t.diagnostic(JSON.stringify({parts:5,triangles:60,points:40,draws:[5,1],scale:1,
    geometryBytes:group.bytes,sourceBytes:group.sourceBytes}))
})

function sheet(g,z=0){
  return {vertices:new Float32Array([-.1,-.1,z,g,.1,-.1,z,g,0,.1,z,g]),indices:new Uint16Array([0,1,2])}
}
test('depth ties keep input order, nearer sheets win and a new solid starts its own draw',async()=>{
  const r=await fixture()
  for(const parts of [[sheet(60),sheet(220)],[sheet(220),sheet(60)],[sheet(60),sheet(220,.5)]]){
    const plan=staticMeshes(r,parts,merged)
    const a=frame(r,()=>plan.draw(view,lens))
    same(a,reference(r,parts,view))
    assert.equal(plan.draws,1)
    assert.equal(a.rgba[4*(176*480+240)+1],parts[1].vertices[2]?220:parts[0].vertices[3])
  }
  const parts=[sheet(90),...hurdle(),sheet(120,.1)]
  const mixed=staticMeshes(r,parts,merged)
  assert.equal(mixed.draws,2)
  same(reference(r,parts,view),frame(r,()=>mixed.draw(view,lens)))
})

test('folding an independent matrix into vertex positions is not bit exact',async t=>{
  const r=await fixture(),triangle=sheet(90,.1),center=4*(176*480+240)
  const local=reference(r,[triangle],transform(0,0,-3+.03))
  const placed=reference(r,[{...triangle,offset:[0,0,.03]}],view)
  const original=local.depth.readFloatLE(center),baked=placed.depth.readFloatLE(center)
  assert(original>0&&baked>0&&original!==baked)
  t.diagnostic(JSON.stringify({original,baked}))
})

test('a bad part, foreign material, alias or short allocation cannot overwrite a live group',async()=>{
  const r=await fixture(),parts=hurdle(),plan=staticMeshes(r,parts,merged)
  const before=frame(r,()=>plan.draw(view,lens))
  const arena=new Uint8Array(r.memory.buffer,area.start,area.end-area.start),saved=arena.slice()
  for(const bad of [{indices:new Uint16Array([0,1,3])},{solid:1},{solid:6},{offset:[0,NaN,0]},
    {vertices:sheet(-1).vertices},{vertices:sheet(256).vertices},
    {offset:[1e40,0,0]},{matrix:view},{camera:view},{palette:'x'},{depthRange:[1,2]},{material:'x'},
    {vertices:new Float32Array(r.memory.buffer,area.start,12)}]){
    assert.throws(()=>staticMeshes(r,[parts[0],{...sheet(90),...bad}],merged))
  }
  for(const bad of [{start:1},{end:area.start+999},{end:scratch+4},{batch:'always'}]){
    assert.throws(()=>staticMeshes(r,parts,{...merged,...bad}))
  }
  assert.deepEqual(arena,saved)
  same(before,frame(r,()=>plan.draw(view,lens)))
  r.memory.grow(0)
  r.begin()
  assert.throws(()=>plan.draw(view,lens),/original/)
})
