// Compare identical source rows and fixed cameras. Time the existing CPU
// raster only, alternating call order. All copying and checks are outside.
import assert from 'node:assert/strict'
import {loadCharacter} from '../../lib/character.js'
import {SceneCamera} from '../../lib/camera.js'
import {groups} from '../../examples/characters/misa-eye-v3/model.mjs'
import {digest,packCharacter} from '../character.mjs'
import {wave} from './wave.mjs'
import {bakeMotion} from './bake.mjs'

const {source,baked}=wave(),base=bakeMotion(source)
const raw=[base,baked].map(t=>new Float32Array(t.bytes.buffer,t.bytes.byteOffset,t.bytes.length/4))
const keys=raw.map(track=>Array.from({length:source.count},(_,i)=>track.subarray(336*i,336*(i+1))))
const wrist=m=>[3,7,11].map(i=>m[7*12+i])
const report={node:process.version,samples:source.count,wrist37:keys.map(k=>wrist(k[37])),
  bytes:raw.map(t=>t.byteLength),sha256:[base,baked].map(t=>digest(t.bytes)),views:[]}
const camera=new SceneCamera()
for(const scale of [1,2]){
  const {descriptor,bytes}=packCharacter('original',groups,{scale})
  const actor=await loadCharacter(descriptor,bytes)
  for(const yaw of [0,45,90,180]){
    camera.rotate(yaw)
    const view=camera.view(),ms=[[],[]]
    let changed=0,delta37=0
    for(let i=-20;i<source.count;i++){
      const pair=[]
      for(const j of (i&1)?[1,0]:[0,1]){
        const key=keys[j][Math.max(0,i)],start=performance.now()
        const pixels=actor.frame(key,view)
        const duration=performance.now()-start
        if(i<0)continue
        ms[j].push(duration)
        pair[j]=Buffer.from(pixels)
      }
      if(i<0)continue
      if(!pair[0].equals(pair[1])){
        assert(i>22&&i<52)
        changed++
      }
      if(i===37){
        const [a,b]=pair.map(p=>new Uint32Array(p.buffer,p.byteOffset,p.length/4))
        for(let k=0;k<a.length;k++)if(a[k]!==b[k])delta37++
      }
    }
    assert(delta37)
    const timings=ms.map(values=>{
      values.sort((a,b)=>a-b)
      const q=p=>+values[Math.ceil(p*values.length)-1].toFixed(4)
      return {median:q(.5),p95:q(.95)}
    })
    report.views.push({scale,yaw,changed,delta37,baseMs:timings[0],bakedMs:timings[1]})
  }
  actor.dispose()
}
camera.dispose()
console.log(JSON.stringify(report,null,2))
