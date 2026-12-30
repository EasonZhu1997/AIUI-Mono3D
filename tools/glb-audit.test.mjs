import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {auditGlb,parseGlb} from './glb-audit.mjs'
import {projectFiles} from '../examples/native-3d/build.mjs'

function glb(json,bin=Buffer.alloc(0)){
  const pad=(b,c)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4,c)])
  const j=pad(Buffer.from(JSON.stringify(json)),0x20),b=pad(bin,0)
  const head=Buffer.alloc(12),ch=(n,t)=>{const h=Buffer.alloc(8);h.writeUInt32LE(n,0);h.writeUInt32LE(t,4);return h}
  const out=Buffer.concat([head,ch(j.length,0x4e4f534a),j,...(b.length?[ch(b.length,0x004e4942),b]:[])])
  out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8)
  return out
}
const base=()=>({asset:{version:'2.0'},accessors:[{count:3,componentType:5126,type:'VEC3'},{count:2,componentType:5126,type:'SCALAR',max:[1]}],
  meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:0}]})

test('real Misa 360 follows the documented 0.22 rules, with its extras listed',()=>{
  const r=auditGlb(readFileSync(new URL('../examples/characters/misa-360/Misa.glb',import.meta.url)),'Misa.glb')
  assert.equal(r.ok,true)
  assert.equal(r.info.triangles,1000)
  assert.equal(r.info.skins,1)
  assert.deepEqual(r.info.interpolationTotals,{LINEAR:444})
  assert.equal(r.info.clips.length,8)
  assert(r.info.attributes.includes('COLOR_0'))
})

test('morph targets, cubic spline, external uri and required extensions fail',()=>{
  const g=base()
  g.meshes[0].primitives[0].targets=[{POSITION:0}]
  g.buffers=[{uri:'a.bin',byteLength:4}]
  g.extensionsRequired=['KHR_draco_mesh_compression']
  g.animations=[{name:'A',samplers:[{input:1,output:0,interpolation:'CUBICSPLINE'}],channels:[{sampler:0,target:{node:0,path:'weights'}}]}]
  const r=auditGlb(glb(g),'bad.glb')
  assert.equal(r.ok,false)
  assert.deepEqual(r.fail.map(x=>x.id).sort(),['cubicspline','extensions-required','external-uri','morph-targets','weights-channel'])
})

test('unverified features are warnings, STEP and LINEAR pass',()=>{
  const g=base()
  g.materials=[{name:'glass',alphaMode:'BLEND'}]
  g.extensionsUsed=['KHR_materials_emissive_strength']
  g.animations=[{samplers:[{input:1,output:0,interpolation:'STEP'},{input:1,output:0}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}]
  const r=auditGlb(glb(g,Buffer.alloc(4)),'warn.glb')
  assert.equal(r.ok,true)
  assert.deepEqual(r.warn.map(x=>x.id).sort(),['alpha-blend','clip-name','default-material','extensions-used'])
  assert.deepEqual(r.info.interpolationTotals,{STEP:1,LINEAR:1})
})

test('container errors are rejected',()=>{
  assert.throws(()=>parseGlb(Buffer.from('nope nope nope nope nope')),/magic/)
  const ok=glb(base())
  assert.throws(()=>parseGlb(ok.subarray(0,ok.length-4)),/length/)
})

test('native 3D project pins engine 0.22 and ships the audited GLB unchanged',()=>{
  for(const lang of ['zh','en']){
    const f=projectFiles(lang,'x')
    assert.equal(JSON.parse(f['app.json']).engine,'>=0.22.0')
    assert(Buffer.from(f['assets/Misa.glb']).equals(readFileSync(new URL('../examples/characters/misa-360/Misa.glb',import.meta.url))))
    assert.match(f['pages/index/index.ink'],/<box [^>]*geometry-width/)
    assert.match(f['pages/index/index.ink'],/<model [^>]*src="\/assets\/Misa\.glb"/)
  }
})
