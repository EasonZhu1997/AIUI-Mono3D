// Real Misa bytes, changing only one JSON reference or range per case.
import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {buildInkProject} from 'aiui-mono3d/ink/build'
import {inkHost} from 'aiui-mono3d/ink'

const glb=readFileSync(new URL('../examples/characters/misa-360/Misa.glb',import.meta.url))
function mutate(edit){
  const end=20+glb.readUInt32LE(12)
  const doc=JSON.parse(glb.subarray(20,end))
  const pos=doc.accessors[doc.meshes[0].primitives[0].attributes.POSITION]
  edit(doc,pos)
  const text=Buffer.from(JSON.stringify(doc)),chunk=Buffer.alloc(Math.ceil(text.length/4)*4,32)
  text.copy(chunk)
  const result=Buffer.concat([glb.subarray(0,20),chunk,glb.subarray(end)])
  result.writeUInt32LE(result.length,8)
  result.writeUInt32LE(chunk.length,12)
  return result
}
function destination(t){
  const dir=mkdtempSync(join(tmpdir(),'ink-project-check-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return join(dir,'app')
}
test('valid Misa GLB still builds a native project',async t=>{
  const dir=destination(t)
  assert.equal((await buildInkProject(dir,{scene:'model',glb})).renderer,'native')
  assert(readFileSync(join(dir,'assets/actor.glb')).equals(glb))
})
for(const [label,edit] of [
  ['missing buffer view',(d,a)=>a.bufferView=d.bufferViews.length],
  ['short position view',(d,a)=>d.bufferViews[a.bufferView].byteLength=12],
  ['short declared buffer',d=>d.buffers[0].byteLength=64],
  ['missing sampler',d=>d.animations[0].channels[0].sampler=d.animations[0].samplers.length],
  ['missing node',d=>d.animations[0].channels[0].target.node=d.nodes.length]
])test('model project rejects '+label+' before writing',async t=>{
  const dir=destination(t)
  await assert.rejects(buildInkProject(dir,{scene:'model',glb:mutate(edit)}),/Ink GLB/)
  assert(!existsSync(dir))
})
test('a failed asset selects the real Wasm build',async t=>{
  const dir=destination(t)
  const result=await buildInkProject(dir,{scene:'eye',assetReady:false})
  assert.deepEqual([result.renderer,result.reason],['wasm','asset-unavailable'])
  assert(WebAssembly.validate(readFileSync(join(dir,'assets/misa360.wasm'))))
  assert(!existsSync(join(dir,'assets/actor.glb')))
})
for(const renderer of ['auto','native','wasm'])test('rendering disabled blocks '+renderer,async t=>{
  const dir=destination(t)
  const opts={scene:'eye',renderer,renderingEnabled:false}
  await assert.rejects(buildInkProject(dir,opts),/rendering-disabled/)
  assert(!existsSync(dir))
  assert.equal(inkHost(opts,{versions:{ink:'0.22.1'},renderingEnabled:true}).renderer,'unavailable')
})
