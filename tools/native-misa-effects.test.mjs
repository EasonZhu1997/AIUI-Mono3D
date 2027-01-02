import test from 'node:test'
import assert from 'node:assert/strict'
import {parseGlb,auditGlb} from './glb-audit.mjs'
import {buildNativeMisaGlb} from './native-misa-glb.mjs'
import {bakeNativeAccents} from './native-misa-effects.mjs'
import {misaLight} from '../lib/misa-light.js'

const rope=()=>buildNativeMisaGlb({scene:'gym',turn:false,actions:['rope']}).glb
function values({json:g,bin},a,name,path){
  const c=a.channels.find(c=>g.nodes[c.target.node].name===name&&c.target.path===path)
  const {output}=a.samplers[c.sampler]
  const v=g.bufferViews[g.accessors[output].bufferView]
  return new Float32Array(bin.buffer,bin.byteOffset+v.byteOffset,v.byteLength/4)
}

test('rope adds only in-place sole tracks and a shared gradient, preserving actor and rope data',async()=>{
  const glb=rope(),copy=Buffer.from(glb)
  const out=await bakeNativeAccents(glb,misaLight('dual,contact'))
  assert(glb.equals(copy))
  const base=parseGlb(glb),r=parseGlb(out),g=r.json,a=g.animations[0]
  assert(r.bin.subarray(0,base.bin.length).equals(base.bin))
  assert.deepEqual(g.skins,base.json.skins)
  assert.deepEqual(g.nodes.slice(0,-2),base.json.nodes)
  assert.deepEqual(g.meshes.slice(0,-1),base.json.meshes)
  assert.deepEqual(a.channels.slice(0,-4),base.json.animations[0].channels)
  assert.deepEqual(a.samplers.slice(0,-4),base.json.animations[0].samplers)
  assert.equal(g.nodes.at(-1).mesh,g.nodes.at(-2).mesh)
  assert.equal(g.accessors[g.meshes.at(-1).primitives[0].indices].count,36)
  assert.deepEqual(auditGlb(out).fail,[])
  assert(out.length-glb.length<5000)
  for(const id of ['Contact.R','Contact.L']){
    const scale=values(r,a,id,'scale'),pos=values(r,a,id,'translation')
    assert.equal(scale.length,31*3)
    assert(scale[0]<.0001&&scale[24]>.01&&scale[24]<scale[45]&&scale[75]<.0001)
    assert(Math.abs(pos[45])>.1)
    assert.deepEqual(scale.slice(-3),scale.slice(0,3))
  }
})

test('lifting both shoes removes contact at the same timestamps',async()=>{
  const glb=rope(),d=parseGlb(glb),hips=values(d,d.json.animations[0],'Hips','translation')
  for(let i=1;i<hips.length;i+=3)hips[i]+=.12
  const r=parseGlb(await bakeNativeAccents(glb))
  for(const name of ['Contact.R','Contact.L']){
    const scale=values(r,r.json.animations[0],name,'scale')
    assert(scale.every((v,i)=>i%3===2||v<.0001))
  }
})

test('baked turns change the footprint while the same Jog raises the same shoe',async()=>{
  const {glb}=buildNativeMisaGlb({scene:'eye',actions:['Jog'],turn:true})
  const r=parseGlb(await bakeNativeAccents(glb)),[jog,turn]=r.json.animations
  const track=(a,path)=>values(r,a,'Contact.R',path)
  assert.notDeepEqual(track(jog,'translation'),track(turn,'translation'))
  const air=a=>track(a,'scale').filter((_,i)=>i%3===0).map(x=>Number(x<.0001))
  assert(air(jog).includes(0)&&air(jog).includes(1))
  assert.deepEqual(air(jog),air(turn))
})

test('simplified clips get increasing source-time keys through the final frame',async()=>{
  const {glb}=buildNativeMisaGlb({scene:'taichi',actions:['q01']})
  const {json:g,bin}=parseGlb(await bakeNativeAccents(glb))
  const a=g.animations[0],{fps,frames}=a.extras
  for(const {input,output,interpolation} of a.samplers.slice(-4)){
    assert.equal(interpolation,'STEP')
    const t=g.accessors[input],v=g.bufferViews[t.bufferView]
    assert.equal(t.count,g.accessors[output].count)
    const keys=new Float32Array(bin.buffer,bin.byteOffset+v.byteOffset,t.count)
    assert.equal(keys[0],0)
    assert.equal(keys.at(-1),Math.fround(frames/fps))
    assert(keys.every((x,i)=>i===0||x>keys[i-1]))
  }
})

test('no-op, invalid modes, duplicate effects and unsupported outlines',async()=>{
  const glb=rope()
  assert.equal(await bakeNativeAccents(glb,misaLight('dual')),glb)
  for(const mode of [-1,1.2,1024,4096,'contact'])await assert.rejects(bakeNativeAccents(glb,mode),RangeError)
  await assert.rejects(bakeNativeAccents(glb,misaLight('enhanced')),/outline/)
  await assert.rejects(bakeNativeAccents(await bakeNativeAccents(glb)),/unmodified/)
  await assert.rejects(bakeNativeAccents(Buffer.alloc(5)),/GLB/)
})
