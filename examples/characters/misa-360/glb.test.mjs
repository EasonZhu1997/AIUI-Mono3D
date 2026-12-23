import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {loadModel} from '../../../tools/glb/scene.mjs'
import {motions360,Misa360} from './misa.js'
import * as original from './model.mjs'
import * as eye from '../misa-eye-v3/model.mjs'
const {AnimationMixer,Vector3,LoopOnce}=createRequire(new URL('../../../tools/glb/package.json',import.meta.url))('three')
const read=f=>readFileSync(new URL(f,import.meta.url))

const models=[
  ['Misa 360','Misa.glb','misa360.wasm',original],
  ['Misa eye-v3','../misa-eye-v3/Misa-eye-v3.glb','../misa-eye-v3/misa-eye-v3.wasm',eye]
]
for(const [name,file,kernel,source] of models){
  test(name+' GLB • all 8 clips agree with the actual 27 Wasm joints',
    t=>compare(t,file,kernel,source))
}

async function compare(t,file,kernel,{vertices,idx}){
  const {scene,animations}=await loadModel(read(file))
  const mesh=scene.getObjectByName('Misa')
  assert.equal(mesh.geometry.index.count,3000)
  assert.deepEqual(Array.from(mesh.geometry.index.array),idx)
  assert.equal(mesh.geometry.attributes.position.count,vertices.length)
  assert.deepEqual(vertices.map((_,i)=>mesh.geometry.attributes.skinIndex.getX(i)),vertices.map(v=>v.bone))
  assert.equal(mesh.skeleton.bones.length,27)
  assert.deepEqual(animations.map(a=>a.name),motions360)
  const wasm=new WebAssembly.Instance(new WebAssembly.Module(read(kernel)),{}).exports
  const actor=new Misa360(wasm)
  const vec=new Vector3()
  let peak=0,checks=0
  for(const [i,clip] of animations.entries()){
    const mixer=new AnimationMixer(scene)
    const action=mixer.clipAction(clip).setLoop(LoopOnce,1)
    action.clampWhenFinished=true;action.play()
    const n=i===7?300:150
    for(let j=0;j<n;j++){
      const s=j/60
      mixer.setTime(s)
      scene.updateMatrixWorld(true)
      actor.frame(i,s)
      const rig=new Float32Array(wasm.memory.buffer,4096,324+40)
      for(const [k,{p:[x,y,z],bone}] of vertices.entries()){
        const b=bone===26?(5504-4096)/4:bone*12
        mesh.getVertexPosition(k,vec)
        const apply=a=>rig[a]*x+rig[a+1]*y+rig[a+2]*z+rig[a+3]
        const diff=Math.hypot(vec.x-apply(b),vec.y-(apply(b+4)+1.078),vec.z-apply(b+8))
        peak=Math.max(diff,peak)
        checks++
      }
    }
    mixer.stopAllAction()
  }
  t.diagnostic(checks+' vertex samples, maximum difference '+(peak*1000).toFixed(4)+' mm')
  assert(peak<.0001)
}
